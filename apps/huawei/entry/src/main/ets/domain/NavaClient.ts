import { ApiErrorBody, AuthStatusRequest, CATEGORIES, CategoryDefinition, ClientError, JournalDraft, JournalRow, PasswordRequest, ProfileInsertRequest, PublicConfiguration, RefreshRequest, SaveArguments, Session, Transport, User, WireRequest, WireResponse } from './Models';

export class NavaClient {
  private configuration: PublicConfiguration;
  private transport: Transport;
  private session: Session | null = null;
  private expiresAt: number = 0;
  private epoch: number = 0;
  private refreshTask: Promise<void> | null = null;
  constructor(configuration: PublicConfiguration, transport: Transport) {
    this.configuration = configuration; this.transport = transport;
    if (configuration.url !== 'https://wxteapvwagvhhtrjrbim.supabase.co' || !configuration.anonKey) throw new ClientError('configuration', 0, '服务配置不可用');
  }
  currentUser(): User | null { return this.session ? this.session.user : null; }
  private assertEpoch(expected: number): void {
    if (expected !== this.epoch) throw new ClientError('cancelled', 0, '操作已取消');
  }
  private parse<T>(text: string): T {
    try { return JSON.parse(text) as T; }
    catch { throw new ClientError('invalid_response', 0, '服务返回内容无效，请重试'); }
  }
  private async request(path: string, method: string, body: string, token: string = ''): Promise<string> {
    const headers: Record<string, string> = { 'apikey': this.configuration.anonKey, 'Content-Type': 'application/json', 'Accept': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const request: WireRequest = { path: path, method: method, headers: headers, body: body };
    let response: WireResponse;
    try { response = await this.transport.send(request); }
    catch { throw new ClientError('network', 0, '连接暂时不可用，请检查网络后重试'); }
    if (response.text.length > 4 * 1024 * 1024) throw new ClientError('invalid_response', response.status, '服务返回内容过大');
    if (response.status < 200 || response.status >= 300) {
      let details: ApiErrorBody = {};
      try { details = JSON.parse(response.text) as ApiErrorBody; } catch { /* only safe local copy below */ }
      if (!details) details = {};
      const code = details.code || details.error_code || '';
      let message = '暂时无法完成，请稍后重试';
      if (response.status === 429) message = '操作频繁，请稍后再试';
      else if (response.status === 401 || code === 'invalid_credentials') message = '账号或密码不正确，请重新登录';
      else if (response.status === 403) message = '没有访问权限，请检查账号';
      else if (code === '23514' || response.status === 422) message = '记录内容不符合要求，请检查后重试';
      else if (code === 'P0001' || response.status === 409) message = '记录已变化，请刷新后再试';
      else if (code === 'ACCOUNT_NOT_FOUND') message = '账号尚未注册';
      throw new ClientError(code || `http_${response.status}`, response.status, message);
    }
    return response.text;
  }
  private async passwordSession(body: string): Promise<Session> {
    return this.parse<Session>(await this.request('/auth/v1/token?grant_type=password', 'POST', body));
  }
  async signIn(account: string, password: string): Promise<void> {
    const identity = account.trim();
    const phone = /^1[3-9]\d{9}$/.test(identity);
    if ((!phone && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)) || !password) throw new ClientError('validation', 0, '请输入有效邮箱或中国大陆手机号及密码');
    this.clearSession(); const attempt = this.epoch;
    await this.request('/functions/v1/auth-account-status', 'POST', JSON.stringify({ account: identity, purpose: 'login' } as AuthStatusRequest));
    this.assertEpoch(attempt);
    let session: Session;
    if (phone) {
      try { session = await this.passwordSession(JSON.stringify({ phone: `+86${identity}`, password: password } as PasswordRequest)); }
      catch (error) {
        const failure = error as ClientError;
        if (failure.code !== 'invalid_credentials') throw error;
        this.assertEpoch(attempt);
        session = await this.passwordSession(JSON.stringify({ email: `${identity}@phone.nava.app`, password: password } as PasswordRequest));
      }
    } else session = await this.passwordSession(JSON.stringify({ email: identity, password: password } as PasswordRequest));
    this.assertEpoch(attempt);
    if (!session || !session.access_token || !session.refresh_token || !session.user?.id || !Number.isFinite(session.expires_in)) throw new ClientError('invalid_response', 0, '登录响应无效，请重试');
    // Match Web ensureProfile without exposing credentials or storing them on disk.
    const existing = this.parse<User[]>(await this.request(`/rest/v1/profiles?select=id&id=eq.${encodeURIComponent(session.user.id)}`, 'GET', '', session.access_token));
    this.assertEpoch(attempt);
    if (!Array.isArray(existing)) throw new ClientError('invalid_response', 0, '账号响应无效');
    if (!existing.length) {
      try { await this.request('/rest/v1/profiles', 'POST', JSON.stringify({ id: session.user.id, username: identity } as ProfileInsertRequest), session.access_token); }
      catch (error) { if ((error as ClientError).code !== '23505') throw error; }
    }
    this.assertEpoch(attempt);
    this.session = session; this.expiresAt = Date.now() + session.expires_in * 1000;
  }
  clearSession(): void { this.epoch += 1; this.session = null; this.expiresAt = 0; this.refreshTask = null; }
  async signOut(): Promise<void> {
    const token = this.session?.access_token || '';
    this.clearSession();
    if (token) await this.request('/auth/v1/logout?scope=local', 'POST', '', token);
  }
  private async refresh(): Promise<void> {
    if (!this.session) throw new ClientError('session_expired', 401, '请先登录');
    const attempt = this.epoch;
    const text = await this.request('/auth/v1/token?grant_type=refresh_token', 'POST', JSON.stringify({ refresh_token: this.session.refresh_token } as RefreshRequest));
    this.assertEpoch(attempt);
    const refreshed = this.parse<Session>(text);
    if (!refreshed || !refreshed.access_token || !refreshed.refresh_token || refreshed.user?.id !== this.session?.user.id || !Number.isFinite(refreshed.expires_in)) throw new ClientError('invalid_response', 0, '会话刷新失败，请重新登录');
    this.session = refreshed; this.expiresAt = Date.now() + refreshed.expires_in * 1000;
  }
  private async refreshOnce(attempt: number): Promise<void> {
      if (!this.refreshTask) this.refreshTask = this.refresh();
      const task = this.refreshTask;
      try { await task; }
      catch (error) { if (this.epoch === attempt && [400, 401].includes((error as ClientError).status)) this.clearSession(); throw error; }
      finally { if (this.refreshTask === task) this.refreshTask = null; }
  }
  private async authenticated(path: string, method: string = 'GET', body: string = ''): Promise<string> {
    const attempt = this.epoch;
    if (!this.session) throw new ClientError('session_expired', 401, '请先登录');
    if (Date.now() + 30000 >= this.expiresAt) await this.refreshOnce(attempt);
    this.assertEpoch(attempt);
    if (!this.session) throw new ClientError('session_expired', 401, '请重新登录');
    const firstToken = this.session.access_token;
    try {
      const text = await this.request(path, method, body, firstToken);
      this.assertEpoch(attempt); return text;
    } catch (error) {
      this.assertEpoch(attempt);
      if ((error as ClientError).status !== 401) throw error;
      if (this.session?.access_token === firstToken) await this.refreshOnce(attempt);
      this.assertEpoch(attempt);
      if (!this.session) throw new ClientError('session_expired', 401, '请重新登录');
      try {
        const text = await this.request(path, method, body, this.session.access_token);
        this.assertEpoch(attempt); return text;
      } catch (retryError) {
        if (this.epoch === attempt && (retryError as ClientError).status === 401) this.clearSession();
        throw retryError;
      }
    }
  }
  async journalPage(offset: number = 0): Promise<JournalRow[]> {
    const owner = this.currentUser()?.id;
    if (!owner) throw new ClientError('session_expired', 401, '请先登录');
    if (!Number.isInteger(offset) || offset < 0) throw new ClientError('validation', 0, '分页参数无效');
    const rows = this.parse<JournalRow[]>(await this.authenticated(`/rest/v1/journal_entries?select=*&user_id=eq.${encodeURIComponent(owner)}&order=record_date.desc,created_at.desc,id.asc&limit=50&offset=${offset}`));
    if (!Array.isArray(rows) || rows.some((row: JournalRow) => !row || row.user_id !== owner || !row.id || !row.fields || !CATEGORIES.some((item: CategoryDefinition) => item.id === row.category))) throw new ClientError('invalid_response', 0, '记录响应无效');
    return rows;
  }
  async saveJournal(draft: JournalDraft, expectedVersion: number | null, timezone: string): Promise<JournalRow> {
    const owner = this.currentUser()?.id;
    if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) throw new ClientError('validation', 0, '记录版本无效');
    const args: SaveArguments = { p_record: draft, p_expected_version: expectedVersion, p_timezone: timezone };
    let text: string;
    try { text = await this.authenticated('/rest/v1/rpc/nava_save_journal_entry_v2', 'POST', JSON.stringify(args)); }
    catch (error) {
      // Only missing-function rolling compatibility. Never replay auth/network/constraint failures.
      if ((error as ClientError).code !== 'PGRST202') throw error;
      const legacy: SaveArguments = { p_record: draft, p_expected_version: expectedVersion };
      text = await this.authenticated('/rest/v1/rpc/save_journal_entry', 'POST', JSON.stringify(legacy));
    }
    const saved = this.parse<JournalRow>(text);
    if (!saved || saved.id !== draft.id || saved.user_id !== owner || saved.category !== draft.category || saved.record_date !== draft.recordDate || !Number.isFinite(Date.parse(saved.created_at)) || !Number.isInteger(saved.version) || saved.version < 1 || (expectedVersion !== null && saved.version !== expectedVersion + 1)) throw new ClientError('invalid_response', 0, '保存结果尚未确认，请刷新记录');
    return saved;
  }
}
