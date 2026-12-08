import { supabase } from './supabaseClient';
import type { ClinicalInput, ClinicalValues } from './clinicalFields';
import type { RecordObservation, RecordRevision } from './recordObservation';
import { isDemoMode } from './demo';

export interface ClinicalRow {
  id: string;
  user_id: string;
  record_date: string;
  values: ClinicalValues;
  observation: RecordObservation;
  source_label: string;
  version: number;
  created_at: string;
  updated_at: string;
  available_at: string;
}

export async function listClinicalRecords(userId: string) {
  if (isDemoMode()) return [] as ClinicalRow[];
  const rows: ClinicalRow[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.from('clinical_records').select('*').eq('user_id', userId)
      .order('record_date', { ascending: false }).order('id').range(offset, offset + 99);
    if (error) throw error;
    rows.push(...data as ClinicalRow[]);
    if (data.length < 100) return rows;
  }
}

export async function saveClinicalRecord(userId: string, record: ClinicalInput, expectedVersion: number | null) {
  if (isDemoMode()) throw Error('clinical_preview_read_only');
  const { data, error } = await supabase.rpc('save_clinical_record', { p_record: record, p_expected_version: expectedVersion });
  if (error) throw error;
  const saved = data as ClinicalRow | null;
  if (!saved || saved.id !== record.id || saved.user_id !== userId || !saved.available_at || saved.version < 1) throw Error('clinical_receipt_invalid');
  return saved;
}

export async function clinicalHistory(userId: string, id: string) {
  const rows: RecordRevision<ClinicalRow>[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.from('clinical_record_revisions').select('*').eq('user_id', userId).eq('entry_id', id)
      .order('version', { ascending: false }).range(offset, offset + 99);
    if (error) throw error;
    rows.push(...data as RecordRevision<ClinicalRow>[]);
    if (data.length < 100) return rows;
  }
}

export async function deleteClinicalRecord(userId: string, id: string) {
  if (isDemoMode()) throw Error('clinical_preview_read_only');
  const { data, error } = await supabase.from('clinical_records').delete().eq('user_id', userId).eq('id', id).select('id');
  if (error) throw error;
  if (data.length !== 1) throw Error('clinical_record_missing');
}
