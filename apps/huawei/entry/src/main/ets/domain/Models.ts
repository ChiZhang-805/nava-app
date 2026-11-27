export type JournalCategory = 'mood' | 'food' | 'focus' | 'sport' | 'sleep' | 'face';
export type JournalFields = Record<string, string | number | boolean | null>;

export interface PublicConfiguration { url: string; anonKey: string }
export interface WireRequest { path: string; method: string; headers: Record<string, string>; body: string }
export interface WireResponse { status: number; text: string }
export interface Transport { send(request: WireRequest): Promise<WireResponse> }
export interface User { id: string; email?: string; phone?: string }
export interface Session { access_token: string; refresh_token: string; expires_in: number; user: User }
export interface ApiErrorBody { code?: string; error_code?: string; message?: string; error?: string }
export interface AuthStatusRequest { account: string; purpose: string }
export interface PasswordRequest { email?: string; phone?: string; password: string }
export interface RefreshRequest { refresh_token: string }
export interface ProfileInsertRequest { id: string; username: string }
export interface JournalRow {
  id: string; user_id: string; category: JournalCategory; record_date: string;
  fields: JournalFields; created_at: string; updated_at: string; version: number;
  source: string; estimated: boolean; media_path?: string | null;
}
export interface JournalDraft {
  id: string; category: JournalCategory; recordDate: string; data: JournalFields;
  source: string; estimated: boolean; focus?: FocusMetadata;
}
export interface FocusMetadata {
  elapsedMs: number; restMs: number; plannedMs: number | null;
  taskCompleted: boolean; reachedTarget: boolean; provenance: string;
}
export interface SaveArguments { p_record: JournalDraft; p_expected_version: number | null; p_timezone?: string }
export interface CategoryDefinition { id: JournalCategory; title: string; primaryKey: string; prompt: string; maxLength: number }
export const CATEGORIES: CategoryDefinition[] = [
  { id: 'mood', title: '情绪', primaryKey: 'mood', prompt: '现在的心情', maxLength: 60 },
  { id: 'face', title: '面部', primaryKey: 'feeling', prompt: '自己的面部感受', maxLength: 40 },
  { id: 'focus', title: '专注', primaryKey: 'task', prompt: '专注的事情', maxLength: 60 },
  { id: 'sleep', title: '睡眠', primaryKey: 'bedtime', prompt: '入睡时间 HH:mm', maxLength: 5 },
  { id: 'sport', title: '运动', primaryKey: 'activity', prompt: '活动名称', maxLength: 40 },
  { id: 'food', title: '饮食', primaryKey: 'foods', prompt: '吃了什么', maxLength: 60 }
];

export class ClientError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number, message: string) {
    super(message); this.name = 'ClientError'; this.code = code; this.status = status;
  }
}
