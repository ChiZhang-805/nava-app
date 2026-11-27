import { util } from '@kit.ArkTS';
import { i18n } from '@kit.LocalizationKit';
import { CATEGORIES, CategoryDefinition, ClientError, JournalCategory, JournalRow, User } from '../domain/Models';
import { categoryDefinition, localDate, makeDraft, recordSummary, recordTime } from '../domain/Journal';
import { NavaClient } from '../domain/NavaClient';
import { HarmonyTransport } from '../network/HarmonyTransport';
import { publicConfiguration } from '../generated/PublicConfiguration';
import { NavaTheme } from '../design/NavaTheme';

@Entry
@Component
struct Index {
  @State user: User | null = null;
  @State account: string = '';
  @State password: string = '';
  @State busy: boolean = false;
  @State error: string = '';
  @State tab: string = 'today';
  @State route: string = '';
  @State rows: JournalRow[] = [];
  @State moreAvailable: boolean = false;
  @State category: JournalCategory = 'mood';
  @State recordDate: string = localDate();
  @State primary: string = '';
  @State secondary: string = '';
  @State notes: string = '';
  @State detail: JournalRow | null = null;
  @State revision: number = 0;
  @State viewportWidth: number = 360;
  private client: NavaClient | null = null;
  private draftId: string = '';
  private history: string[] = [];
  private tabSize(): number { return this.viewportWidth < 360 ? 50 : NavaTheme.tabSize; }
  private assistantSize(): number { return this.viewportWidth < 360 ? 76 : NavaTheme.assistantSize; }

  aboutToAppear(): void {
    try { this.client = new NavaClient(publicConfiguration, new HarmonyTransport(publicConfiguration.url)); }
    catch (error) { this.error = (error as Error).message; }
  }
  aboutToDisappear(): void { this.revision += 1; this.client?.clearSession(); }
  onBackPress(): boolean {
    if (this.busy) return true;
    if (this.route) { this.route = ''; this.error = ''; return true; }
    const previous = this.history.pop();
    if (previous) { this.tab = previous; return true; }
    return false;
  }
  private selectTab(next: string): void {
    if (this.tab === next) return;
    this.history.push(this.tab); this.tab = next; this.route = ''; this.error = '';
  }
  private failure(error: Error): void {
    this.error = error.message;
    if (this.client && !this.client.currentUser()) { this.user = null; this.rows = []; this.route = ''; }
  }
  private async login(): Promise<void> {
    if (this.busy || !this.client) return;
    this.busy = true; this.error = ''; const attempt = ++this.revision;
    try {
      await this.client.signIn(this.account, this.password);
      if (attempt !== this.revision) return;
      this.password = ''; this.user = this.client.currentUser(); this.tab = 'today'; this.rows = [];
    } catch (error) { if (attempt === this.revision) this.failure(error as Error); }
    finally { if (attempt === this.revision) this.busy = false; }
    if (this.user && attempt === this.revision) await this.loadRecords(false);
  }
  private async logout(): Promise<void> {
    const attempt = ++this.revision;
    this.user = null; this.rows = []; this.detail = null; this.route = ''; this.password = ''; this.history = []; this.error = ''; this.busy = true;
    try { await this.client?.signOut(); }
    catch (error) { if (attempt === this.revision) this.error = '已退出本机，网络恢复后可重新登录'; }
    finally { if (attempt === this.revision) this.busy = false; }
  }
  private async loadRecords(append: boolean): Promise<void> {
    if (this.busy || !this.client || !this.user) return;
    this.busy = true; this.error = ''; const attempt = this.revision;
    try {
      const page = await this.client.journalPage(append ? this.rows.length : 0);
      if (attempt !== this.revision) return;
      this.rows = append ? this.rows.concat(page) : page;
      this.moreAvailable = page.length === 50;
    } catch (error) { if (attempt === this.revision) this.failure(error as Error); }
    finally { if (attempt === this.revision) this.busy = false; }
  }
  private openRecord(category: JournalCategory): void {
    this.category = category; this.recordDate = localDate(); this.primary = ''; this.secondary = ''; this.notes = '';
    this.draftId = util.generateRandomUUID(true); this.route = 'editor'; this.error = '';
  }
  private async save(): Promise<void> {
    if (this.busy || !this.client) return;
    this.error = ''; const attempt = this.revision;
    try {
      const draft = makeDraft(this.draftId, this.category, this.recordDate, this.primary, this.secondary, this.notes);
      this.busy = true;
      const saved = await this.client.saveJournal(draft, null, i18n.getTimeZone().getID());
      if (attempt !== this.revision) return;
      // Only a confirmed server row dismisses the editor. The same UUID remains on failure/retry.
      this.rows = [saved].concat(this.rows.filter((row: JournalRow) => row.id !== saved.id));
      this.detail = saved; this.route = 'detail';
    } catch (error) { if (attempt === this.revision) this.failure(error as Error); }
    finally { if (attempt === this.revision) this.busy = false; }
  }
  private title(): string {
    if (this.route === 'editor') return `记录${categoryDefinition(this.category).title}`;
    if (this.route === 'detail') return '记录详情';
    if (this.route === 'records') return '我的记录';
    if (this.route === 'permissions') return '权限管理';
    if (this.tab === 'report') return '健康报告';
    if (this.tab === 'growth') return '成长任务';
    if (this.tab === 'profile') return '我的';
    if (this.tab === 'ai') return '瓦咪儿';
    return 'NAVA';
  }

  @Builder
  header() {
    Row() {
      Button(this.route ? '‹' : '').fontSize(30).fontColor(NavaTheme.accent).backgroundColor(Color.Transparent)
        .width(44).height(44).accessibilityText('返回').enabled(!!this.route && !this.busy)
        .onClick(() => { this.route = ''; this.error = ''; })
      Text(this.title()).fontSize(22).fontWeight(FontWeight.Bold).fontColor(NavaTheme.ink).textAlign(TextAlign.Center).layoutWeight(1)
      Button('···').fontSize(24).fontColor(NavaTheme.accent).backgroundColor(Color.Transparent)
        .width(44).height(44).accessibilityText('设置').onClick(() => { if (!this.busy) this.selectTab('profile'); })
    }.width('100%').height(56).padding({ left: NavaTheme.pageInset, right: NavaTheme.pageInset })
  }
  @Builder
  feedback() {
    if (this.error) {
      Text(this.error).fontSize(16).fontColor('#9d3e45').width('100%').padding(12)
        .backgroundColor(NavaTheme.surfaceStrong).borderRadius(NavaTheme.controlRadius).accessibilityText(this.error)
    }
    if (this.busy) { LoadingProgress().width(28).height(28).color(NavaTheme.accent).accessibilityText('正在处理') }
  }
  @Builder
  signIn() {
    Scroll() {
      Column({ space: 16 }) {
        Text('NAVA').fontFamily('serif').fontSize(68).fontWeight(FontWeight.Bold).fontColor(NavaTheme.ink).margin({ top: 70, bottom: 8 })
        TextInput({ placeholder: '邮箱 / 手机号', text: this.account }).height(50).fontSize(17)
          .backgroundColor(NavaTheme.surface).borderRadius(14).onChange((value: string) => { this.account = value; })
          .enabled(!this.busy).accessibilityText('邮箱或手机号')
        TextInput({ placeholder: '密码', text: this.password }).type(InputType.Password).height(50).fontSize(17)
          .backgroundColor(NavaTheme.surface).borderRadius(14).onChange((value: string) => { this.password = value; })
          .enabled(!this.busy).accessibilityText('密码')
        this.feedback()
        Button('登录').width('100%').height(54).fontSize(18).fontColor(Color.White).backgroundColor(NavaTheme.accent)
          .borderRadius(18).enabled(!this.busy && this.client !== null).onClick(() => { this.login(); })
      }.width('100%').padding(24)
    }.width('100%').height('100%').scrollBar(BarState.Off)
  }
  @Builder
  moduleCard(item: CategoryDefinition) {
    Column({ space: 10 }) {
      Image($rawfile(`modules/${item.id}.svg`)).width(30).height(30).objectFit(ImageFit.Contain)
      Text(item.title).fontSize(17).fontWeight(FontWeight.Bold).fontColor(NavaTheme.ink)
      Text('记录').fontSize(14).fontColor(NavaTheme.muted)
    }.padding(16).width('100%').backgroundColor(NavaTheme.surface).borderRadius(NavaTheme.cardRadius)
      .border({ width: 1, color: NavaTheme.line }).onClick(() => { if (!this.busy) this.openRecord(item.id); })
      .accessibilityText(`记录${item.title}`).focusable(true)
  }
  @Builder
  home() {
    Column({ space: 16 }) {
      GridRow({ columns: 3, gutter: 10 }) {
        ForEach(CATEGORIES, (item: CategoryDefinition) => {
          GridCol() { this.moduleCard(item) }
        }, (item: CategoryDefinition) => item.id)
      }.width('100%')
      Image($r('app.media.mascot')).width('66%').height(240).objectFit(ImageFit.Contain).accessibilityText('瓦咪儿')
      Button('查看我的记录').height(48).width('100%').fontSize(17).backgroundColor(NavaTheme.surface).fontColor(NavaTheme.ink)
        .onClick(() => { this.route = 'records'; })
    }.width('100%')
  }
  @Builder
  records() {
    Column({ space: 14 }) {
      Button('刷新记录').height(44).fontColor(NavaTheme.accent).backgroundColor(Color.Transparent)
        .enabled(!this.busy).onClick(() => { this.loadRecords(false); })
      if (!this.busy && !this.error && this.rows.length === 0) {
        Text('还没有记录').fontSize(19).fontColor(NavaTheme.muted).padding(28)
      }
      ForEach(this.rows, (row: JournalRow) => {
        Column({ space: 8 }) {
          Row() {
            Text(categoryDefinition(row.category).title).fontSize(19).fontWeight(FontWeight.Bold).fontColor(NavaTheme.ink)
            Blank()
            Text(`${row.record_date} ${recordTime(row)}`).fontSize(14).fontColor(NavaTheme.muted)
          }.width('100%')
          Text(recordSummary(row)).fontSize(17).fontColor(NavaTheme.ink).width('100%')
        }.width('100%').padding(18).backgroundColor(NavaTheme.surface).borderRadius(28).border({ width: 1, color: NavaTheme.line })
          .onClick(() => { this.detail = row; this.route = 'detail'; }).accessibilityText(`${categoryDefinition(row.category).title} ${recordSummary(row)}`)
      }, (row: JournalRow) => row.id)
      if (this.moreAvailable) {
        Button('加载更多').height(44).fontColor(NavaTheme.accent).backgroundColor(Color.Transparent)
          .enabled(!this.busy).onClick(() => { this.loadRecords(true); })
      }
    }.width('100%')
  }
  @Builder
  editor() {
    Column({ space: 14 }) {
      Text('记录日期').fontSize(16).fontColor(NavaTheme.muted).width('100%')
      TextInput({ text: this.recordDate, placeholder: 'YYYY-MM-DD' }).height(48).fontSize(17).backgroundColor(NavaTheme.surface)
        .onChange((value: string) => { this.recordDate = value; }).enabled(!this.busy).accessibilityText('记录日期')
      Text(categoryDefinition(this.category).prompt).fontSize(16).fontColor(NavaTheme.muted).width('100%')
      TextInput({ text: this.primary, placeholder: categoryDefinition(this.category).prompt }).height(48).fontSize(17).backgroundColor(NavaTheme.surface)
        .onChange((value: string) => { this.primary = value; }).enabled(!this.busy)
      if (this.category === 'sleep' || this.category === 'focus' || this.category === 'sport' || this.category === 'food') {
        TextInput({ text: this.secondary, placeholder: this.category === 'sleep' ? '起床时间 HH:mm' : this.category === 'food' ? '餐次 可不填' : '时长 分钟' })
          .height(48).fontSize(17).backgroundColor(NavaTheme.surface).enabled(!this.busy)
          .onChange((value: string) => { this.secondary = value; })
      }
      TextArea({ text: this.notes, placeholder: '备注 可不填' }).height(110).fontSize(17).backgroundColor(NavaTheme.surface)
        .onChange((value: string) => { this.notes = value; }).enabled(!this.busy)
      Button('确认保存').width('100%').height(54).fontSize(18).backgroundColor(NavaTheme.accent).fontColor(Color.White)
        .enabled(!this.busy).onClick(() => { this.save(); })
    }.width('100%')
  }
  @Builder
  recordDetail() {
    if (this.detail) {
      Column({ space: 16 }) {
        Text(categoryDefinition(this.detail.category).title).fontSize(24).fontWeight(FontWeight.Bold).fontColor(NavaTheme.ink)
        Text(`${this.detail.record_date} ${recordTime(this.detail)}`).fontSize(16).fontColor(NavaTheme.muted)
        Text(recordSummary(this.detail)).fontSize(20).fontColor(NavaTheme.ink)
        if (this.detail.fields['notes']) { Text(String(this.detail.fields['notes'])).fontSize(17).fontColor(NavaTheme.muted) }
        if (this.detail.estimated) { Text('包含估算值').fontSize(15).fontColor(NavaTheme.muted) }
      }.width('100%').padding(22).backgroundColor(NavaTheme.surface).borderRadius(NavaTheme.cardRadius)
    }
  }
  @Builder
  settings() {
    Column({ space: 16 }) {
      Text(this.user?.email || this.user?.phone || 'NAVA 用户').fontSize(19).fontColor(NavaTheme.ink)
      Button('我的记录').width('100%').height(50).fontColor(NavaTheme.ink).backgroundColor(NavaTheme.surface).onClick(() => { this.route = 'records'; })
      Button('权限管理').width('100%').height(50).fontColor(NavaTheme.ink).backgroundColor(NavaTheme.surface).onClick(() => { this.route = 'permissions'; })
      Button('退出登录').width('100%').height(50).fontColor('#9d3e45').backgroundColor(NavaTheme.surface).enabled(!this.busy).onClick(() => { this.logout(); })
    }.width('100%')
  }
  @Builder
  permissions() {
    Column({ space: 16 }) {
      Text('记录由你确认后保存').fontSize(20).fontWeight(FontWeight.Bold).fontColor(NavaTheme.ink)
      Text('当前使用网络连接同步记录').fontSize(17).fontColor(NavaTheme.muted)
      Text('此版本尚未接入相机 麦克风 健康数据及通知').fontSize(17).fontColor(NavaTheme.muted)
    }.width('100%').padding(22).backgroundColor(NavaTheme.surface).borderRadius(28)
  }
  @Builder
  unavailable() {
    Column({ space: 18 }) {
      Image($r('app.media.mascot')).width(180).height(180).objectFit(ImageFit.Contain)
      Text('此功能尚未接入').fontSize(20).fontColor(NavaTheme.ink)
      Text('已保存的记录可在我的记录中查看').fontSize(17).fontColor(NavaTheme.muted).textAlign(TextAlign.Center)
      Button('查看记录').height(48).fontColor(NavaTheme.accent).backgroundColor(NavaTheme.surface).onClick(() => { this.route = 'records'; })
    }.width('100%').padding(20)
  }
  @Builder
  tabButton(id: string, title: string, icon: Resource) {
    Button({ type: ButtonType.Circle }) {
      Column({ space: NavaTheme.tabGap }) {
        Image(icon).width(NavaTheme.tabIcon).height(NavaTheme.tabIcon).objectFit(ImageFit.Contain)
        Text(title).fontSize(NavaTheme.tabLabel).fontColor(NavaTheme.ink)
      }
    }.width(this.tabSize()).height(this.tabSize())
      .backgroundColor(this.tab === id ? NavaTheme.surfaceStrong : Color.Transparent)
      .accessibilityText(title).onClick(() => { if (!this.busy) this.selectTab(id); })
  }
  @Builder
  bottomBar() {
    Column() {
    Row() {
      this.tabButton('today', '首页', $r('app.media.nav_home'))
      this.tabButton('report', '报告', $r('app.media.nav_report'))
      Button({ type: ButtonType.Circle }) {
        Image($r('app.media.nav_chat')).width('42%').height('42%').objectFit(ImageFit.Contain)
      }.width(this.assistantSize()).height(this.assistantSize()).backgroundColor(NavaTheme.surfaceStrong)
        .border({ width: 1, color: NavaTheme.line }).accessibilityText('瓦咪儿').onClick(() => { if (!this.busy) this.selectTab('ai'); })
      this.tabButton('growth', '成长', $r('app.media.nav_growth'))
      this.tabButton('profile', '我的', $r('app.media.nav_profile'))
    }.width('100%').justifyContent(FlexAlign.SpaceBetween)
      .backgroundColor(NavaTheme.surface).borderRadius(44).border({ width: 1, color: NavaTheme.line })
    }.width('100%').padding({ left: 12, right: 12 })
  }
  build() {
    Stack() {
      Image(this.user && this.tab === 'today' && !this.route ? $r('app.media.home_scene') : $r('app.media.texture'))
        .width('100%').height('100%').objectFit(ImageFit.Cover)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
        .accessibilityLevel('no')
      if (!this.user) { this.signIn() }
      else {
        Column({ space: 12 }) {
          this.header()
          Scroll() {
            Column({ space: 16 }) {
              this.feedback()
              if (this.route === 'editor') { this.editor() }
              else if (this.route === 'records') { this.records() }
              else if (this.route === 'detail') { this.recordDetail() }
              else if (this.route === 'permissions') { this.permissions() }
              else if (this.tab === 'today') { this.home() }
              else if (this.tab === 'profile') { this.settings() }
              else { this.unavailable() }
            }.width('100%').padding({ bottom: 16 })
          }.layoutWeight(1).width('100%').padding({ left: NavaTheme.pageInset, right: NavaTheme.pageInset }).scrollBar(BarState.Off)
          if (!this.route) { this.bottomBar() }
        }.width('100%').height('100%').padding({ bottom: 12 })
      }
    }.width('100%').height('100%').backgroundColor(NavaTheme.background)
      .onAreaChange((_old: Area, area: Area) => { this.viewportWidth = Number(area.width); })
  }
}
