import type { RecordObservation } from './recordObservation';

export const CLINICAL_FIELDS = [
  { key: 'systolic_mmhg', zh: '收缩压', en: 'Systolic pressure', unit: 'mmHg', max: 400, step: 1, group: 'vitals' },
  { key: 'diastolic_mmhg', zh: '舒张压', en: 'Diastolic pressure', unit: 'mmHg', max: 300, step: 1, group: 'vitals' },
  { key: 'oral_temp_c', zh: '口腔温度', en: 'Oral temperature', unit: '°C', max: 50, step: 0.1, group: 'vitals' },
  { key: 'glucose_mmol_l', zh: '血糖', en: 'Glucose', unit: 'mmol/L', max: 100, step: 0.01, group: 'lab' },
  { key: 'insulin_uiu_ml', zh: '胰岛素', en: 'Insulin', unit: 'µIU/mL', max: 10000, step: 0.1, group: 'lab' },
  { key: 'triglycerides_mmol_l', zh: '甘油三酯', en: 'Triglycerides', unit: 'mmol/L', max: 100, step: 0.01, group: 'lab' },
  { key: 'hdl_mmol_l', zh: '高密度脂蛋白胆固醇', en: 'HDL cholesterol', unit: 'mmol/L', max: 50, step: 0.01, group: 'lab' },
  { key: 'hscrp_mg_l', zh: '超敏 C 反应蛋白', en: 'High-sensitivity CRP', unit: 'mg/L', max: 1000, step: 0.01, group: 'lab' },
  { key: 'creatinine_umol_l', zh: '肌酐', en: 'Creatinine', unit: 'µmol/L', max: 10000, step: 1, group: 'lab' },
] as const;
export type ClinicalField = typeof CLINICAL_FIELDS[number]['key'];
export type ClinicalValues = Partial<Record<ClinicalField, number | null>>;
export interface ClinicalInput {
  id: string;
  recordDate: string;
  values: ClinicalValues;
  observation: RecordObservation;
  sourceLabel: string;
  mutationId?: string;
}

/** Bounds reject malformed transport data; they are not clinical reference ranges. */
export function validateClinicalValues(raw: Record<string, unknown>): ClinicalValues {
  const result: ClinicalValues = {};
  if (Object.keys(raw).some(key => !CLINICAL_FIELDS.some(field => field.key === key))) throw Error('clinical_unknown_field');
  for (const field of CLINICAL_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(raw, field.key)) continue;
    const value = raw[field.key];
    if (value === null || value === '') { result[field.key] = null; continue; }
    if ((typeof value !== 'string' && typeof value !== 'number') || !String(value).trim()) throw Error('clinical_invalid_value');
    if (typeof value === 'string' && !/^\d+(?:\.\d+)?$/.test(value.trim())) throw Error('clinical_invalid_value');
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > field.max) throw Error('clinical_invalid_value');
    result[field.key] = parsed;
  }
  if (!Object.values(result).some(value => value !== null)) throw Error('clinical_empty_values');
  return result;
}

export function clinicalLocalTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function clinicalMeasurementTime(local: string, now = Date.now()): string {
  const date = new Date(local);
  if (!local || !Number.isFinite(date.getTime()) || date.getTime() > now || clinicalLocalTime(date.toISOString()) !== local) throw Error('clinical_measurement_time_required');
  return date.toISOString();
}

/** Imports create a reviewed draft; neither imported IDs nor claimed receipt times are trusted. */
export function parseClinicalImport(text: string): Omit<ClinicalInput, 'id' | 'mutationId'> {
  if (text.length > 64000) throw Error('clinical_import_too_large');
  const raw: unknown = JSON.parse(text);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('clinical_import_format');
  const row = raw as Record<string, unknown>;
  if (['labels', 'researchLabels', 'assessment', 'diagnosis', 'inference'].some(key => key in row)) throw Error('clinical_import_labels');
  if (!row.values || typeof row.values !== 'object' || Array.isArray(row.values)) throw Error('clinical_import_format');
  const values = validateClinicalValues(row.values as Record<string, unknown>);
  const observation = row.observation as Partial<RecordObservation> | undefined;
  const instant = observation?.observedAt;
  if (typeof instant !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(instant) || !Number.isFinite(Date.parse(instant))) throw Error('clinical_measurement_time_required');
  if (new Date(`${instant.slice(0,10)}T12:00:00Z`).toISOString().slice(0,10) !== instant.slice(0,10) || Number(instant.slice(11,13)) > 23 || Number(instant.slice(14,16)) > 59 || Number(instant.slice(17,19)) > 59) throw Error('clinical_measurement_time_required');
  if (Date.parse(instant) > Date.now()) throw Error('clinical_future_measurement');
  if (typeof observation?.timeZone !== 'string') throw Error('clinical_timezone_required');
  try { new Intl.DateTimeFormat('en', { timeZone: observation.timeZone }).format(); } catch { throw Error('clinical_timezone_required'); }
  if (typeof row.recordDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.recordDate) || new Date(`${row.recordDate}T12:00:00Z`).toISOString().slice(0, 10) !== row.recordDate) throw Error('clinical_date_required');
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: observation.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant));
  const part = (name: string) => parts.find(value => value.type === name)?.value;
  if (`${part('year')}-${part('month')}-${part('day')}` !== row.recordDate) throw Error('clinical_date_mismatch');
  if (typeof row.sourceLabel !== 'string' || !row.sourceLabel.trim() || row.sourceLabel.trim().length > 120) throw Error('clinical_source_required');
  const time = instant;
  return { recordDate: row.recordDate, values, sourceLabel: row.sourceLabel.trim(), observation: {
    observedAt: time, periodStartAt: time, periodEndAt: time, timeZone: observation.timeZone,
    timeStepMin: null, coverage: 'event', provenance: 'imported',
  } };
}
