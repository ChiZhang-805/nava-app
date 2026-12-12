import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, FileUp, History, Plus, Save, Trash2, X } from 'lucide-react';
import SectionCard from '../../components/SectionCard';
import { CLINICAL_FIELDS, clinicalLocalTime, clinicalMeasurementTime, parseClinicalImport, validateClinicalValues, type ClinicalInput } from '../../services/clinicalFields';
import { clinicalHistory, deleteClinicalRecord, listClinicalRecords, saveClinicalRecord, type ClinicalRow } from '../../services/clinicalRecords';
import type { RecordRevision } from '../../services/recordObservation';
import './clinical-records.css';

type Props = { userId: string; locale: 'zh' | 'en'; onChanged: () => void };
type Draft = { id: string; measured: string; source: string; values: Record<string, string>; original?: ClinicalRow; imported?: Omit<ClinicalInput, 'id' | 'mutationId'> };
const fieldDraft = (values: ClinicalRow['values'] = {}) => Object.fromEntries(CLINICAL_FIELDS.map(field => [field.key, values[field.key] == null ? '' : String(values[field.key])]));

/** Optional clinical observations remain separate from face analysis and daily completion. */
export default function ClinicalRecords({ userId, locale, onChanged }: Props) {
  const zh = locale === 'zh';
  const [records, setRecords] = useState<ClinicalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [history, setHistory] = useState<{ id: string; rows: RecordRevision<ClinicalRow>[] } | null>(null);
  const [historyLoading, setHistoryLoading] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLFormElement>(null);
  const alive = useRef(false);
  const retry = useRef<{ fingerprint: string; mutationId: string } | null>(null);
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timestamp = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString(zh ? 'zh-CN' : 'en-GB', { hour12: false }) : '—';

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    listClinicalRecords(userId).then(rows => { if (active) setRecords(rows); }).catch(() => {
      if (active) setError(zh ? '记录未能加载，请重试。' : 'Records could not be loaded. Please retry.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, reload, zh]);

  function openDraft(row?: ClinicalRow) {
    retry.current = null;
    setError(''); setSaved(false); setDeleteId(null);
    setDraft({ id: row?.id ?? crypto.randomUUID(), measured: row ? clinicalLocalTime(row.observation.observedAt ?? '') : '', source: row?.source_label ?? '', values: fieldDraft(row?.values), original: row });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    setError(''); setSaved(false);
    let record: ClinicalInput;
    try {
      const values = validateClinicalValues(draft.values);
      const measuredAt = clinicalMeasurementTime(draft.measured);
      if (!draft.source.trim() || draft.source.trim().length > 120) throw Error('clinical_source_required');
      const previous = draft.original?.observation ?? draft.imported?.observation;
      const sameTime = previous?.observedAt && clinicalLocalTime(previous.observedAt) === draft.measured;
      const instant = sameTime ? previous.observedAt! : measuredAt;
      record = { id: draft.id, recordDate: sameTime ? (draft.original?.record_date ?? draft.imported?.recordDate ?? draft.measured.slice(0, 10)) : draft.measured.slice(0, 10),
        values, sourceLabel: draft.source.trim(), observation: sameTime ? previous : {
          observedAt: instant, periodStartAt: instant, periodEndAt: instant, timeZone: localZone,
          timeStepMin: null, coverage: 'event', provenance: draft.imported ? 'imported' : 'clinical_record',
        } };
      const fingerprint = JSON.stringify(record);
      if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, mutationId: crypto.randomUUID() };
      record.mutationId = retry.current.mutationId;
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      setError(code === 'clinical_source_required'
        ? (zh ? '请填写测量设备或报告来源。' : 'Enter the measurement device or report source.')
        : code === 'clinical_measurement_time_required'
          ? (zh ? '请填写实际测量时间，不能晚于现在。' : 'Enter the actual measurement time, no later than now.')
          : (zh ? '至少填写一项有效数值，并核对单位；不清楚的项请留空。' : 'Enter at least one valid value and check its unit. Leave unknown values blank.'));
      return;
    }
    setBusy(true);
    try {
      const result = await saveClinicalRecord(userId, record, draft.original?.version ?? null);
      if (!alive.current) return;
      setRecords(current => [result, ...current.filter(row => row.id !== result.id)].sort((a, b) => b.record_date.localeCompare(a.record_date)));
      setDraft(null); retry.current = null; setHistory(null); setSaved(true); onChanged();
    } catch (cause) {
      if (alive.current) {
        const message = cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? '');
        setError(/changed|version|conflict|reopen/i.test(message)
          ? (zh ? '这条记录已在其他地方更新。请保留本页填写内容，刷新记录后核对再修改。' : 'This record changed elsewhere. Keep your draft and reload the records before editing again.')
          : (zh ? '保存未确认，填写内容已保留。请重试。' : 'Save was not confirmed. Your draft is still here; please retry.'));
      }
    } finally { if (alive.current) setBusy(false); }
  }

  async function importFile(file?: File) {
    if (!file || busy) return;
    setError(''); setSaved(false);
    try {
      if (file.size > 64000) throw Error('size');
      const imported = parseClinicalImport(await file.text());
      if (!alive.current) return;
      retry.current = null;
      setDraft({ id: crypto.randomUUID(), measured: clinicalLocalTime(imported.observation.observedAt!), source: imported.sourceLabel, values: fieldDraft(imported.values), imported });
    } catch { if (alive.current) setError(zh ? '无法读取这份 JSON。请核对字段、单位、测量时间和来源；也可以直接填写。' : 'Could not read this JSON. Check fields, units, measurement time and source, or enter the values manually.'); }
  }

  async function showHistory(id: string) {
    setHistoryLoading(id); setError('');
    try { const rows = await clinicalHistory(userId, id); if (alive.current) setHistory({ id, rows }); }
    catch { if (alive.current) setError(zh ? '修改记录未能加载，请重试。' : 'Could not load revision history. Please retry.'); }
    finally { if (alive.current) setHistoryLoading(null); }
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      await deleteClinicalRecord(userId, id);
      if (alive.current) { setRecords(current => current.filter(row => row.id !== id)); setDeleteId(null); setHistory(null); onChanged(); }
    } catch { if (alive.current) setError(zh ? '删除未确认，请刷新记录后重试。' : 'Deletion was not confirmed. Reload the records and retry.'); }
    finally { if (alive.current) setBusy(false); }
  }

  return <div className="stack profile-stack profile-subpage clinical-records" data-profile-view="clinical">
    <SectionCard title={zh ? '测量与检验' : 'Measurements & lab results'}>
      <p>{zh ? '按设备或检验报告上的原始结果记录。不清楚的项留空，不需要每天填写。' : 'Record the original result from your device or lab report. Leave unknown values blank; daily entry is not required.'}</p>
      {!draft && <div className="clinical-actions"><button type="button" onClick={() => openDraft()}><Plus size={18} />{zh ? '新增记录' : 'Add record'}</button><button type="button" onClick={() => fileInput.current?.click()}><FileUp size={18} />{zh ? '导入 JSON' : 'Import JSON'}</button></div>}
      <input ref={fileInput} className="clinical-file" type="file" accept="application/json,.json" aria-label={zh ? '选择检验记录 JSON' : 'Choose a clinical record JSON'} onChange={event => { void importFile(event.target.files?.[0]); event.target.value = ''; }} />
      <p className="clinical-feedback" role={error ? 'alert' : 'status'}>{error || (saved ? (zh ? '已保存并同步' : 'Saved and synced') : '')}</p>
      {draft && <form ref={editor} className="clinical-editor" onSubmit={event => void submit(event)}>
        <div className="clinical-editor-heading"><h3>{draft.original ? (zh ? '更正记录' : 'Correct record') : (zh ? '核对记录' : 'Review record')}</h3><button type="button" disabled={busy} onClick={() => setDraft(null)} aria-label={zh ? '关闭编辑' : 'Close editor'}><X size={20} /></button></div>
        <label><span>{zh ? '实际测量时间' : 'Measured at'}</span><input type="datetime-local" disabled={busy} required value={draft.measured} step="60" onChange={event => setDraft({ ...draft, measured: event.target.value })} /><small>{localZone}</small></label>
        <label><span>{zh ? '设备或报告来源' : 'Device or report source'}</span><input disabled={busy} required value={draft.source} maxLength={120} placeholder={zh ? '例如：家用血压计／医院检验报告' : 'E.g. home BP monitor / laboratory report'} onChange={event => setDraft({ ...draft, source: event.target.value })} /></label>
        {(['vitals', 'lab'] as const).map(group => <fieldset key={group}><legend>{group === 'vitals' ? (zh ? '基础测量' : 'Vital measurements') : (zh ? '检验结果' : 'Laboratory results')}</legend><div className="clinical-grid">{CLINICAL_FIELDS.filter(field => field.group === group).map(field => <label key={field.key}><span>{zh ? field.zh : field.en}</span><div className="clinical-number"><input disabled={busy} type="number" inputMode="decimal" min="0" max={field.max} step="any" placeholder="—" value={draft.values[field.key]} onChange={event => setDraft({ ...draft, values: { ...draft.values, [field.key]: event.target.value } })} /><small>{field.unit}</small></div></label>)}</div></fieldset>)}
        <p className="clinical-help">{zh ? '填写的是测量结果，不是诊断。请按显示单位填写，不自动换算报告单位。' : 'These are measurements, not diagnoses. Use the displayed units; report units are not automatically converted.'}</p>
        <button className="clinical-save" type="submit" disabled={busy}><Save size={18} />{busy ? (zh ? '正在保存…' : 'Saving…') : (zh ? '确认保存' : 'Confirm & save')}</button>
      </form>}
      {!draft && <details className="clinical-import-help"><summary>{zh ? 'JSON 导入格式' : 'JSON import format'}<ChevronDown size={16} /></summary><p>{zh ? '每次导入一份记录，核对后才保存。数值键包含单位，不接受图片推断或研究标签。' : 'Import one record at a time and review before saving. Value keys include units; image inferences and research labels are not accepted.'}</p><pre>{'{\n  "recordDate": "YYYY-MM-DD",\n  "sourceLabel": "Report source",\n  "observation": {\n    "observedAt": "YYYY-MM-DDTHH:mm:ss+08:00",\n    "timeZone": "Asia/Shanghai"\n  },\n  "values": { "glucose_mmol_l": null }\n}'}</pre><small>{CLINICAL_FIELDS.map(field => `${field.key} (${field.unit})`).join(' · ')}</small></details>}
    </SectionCard>
    <SectionCard title={zh ? '已保存记录' : 'Saved records'}>
      <div className="clinical-list-tools"><button type="button" disabled={loading || busy} onClick={() => { setError(''); setReload(value => value + 1); }}>{zh ? '刷新记录' : 'Reload records'}</button></div>
      {loading ? <p role="status">{zh ? '正在读取…' : 'Loading…'}</p> : !records.length && !error ? <p>{zh ? '还没有测量或检验记录。' : 'No measurements or lab results yet.'}</p> : null}
      {records.map(row => <article className="clinical-entry" key={row.id}><h3>{timestamp(row.observation.observedAt)}</h3><p>{row.source_label}</p><dl>{CLINICAL_FIELDS.filter(field => row.values[field.key] != null).map(field => <div key={field.key}><dt>{zh ? field.zh : field.en}</dt><dd>{row.values[field.key]} {field.unit}</dd></div>)}</dl><small>{zh ? '同步于' : 'Synced'} {timestamp(row.available_at)} · {zh ? '版本' : 'Revision'} {row.version}</small><div className="clinical-actions"><button type="button" disabled={busy} onClick={() => { openDraft(row); requestAnimationFrame(() => editor.current?.querySelector<HTMLInputElement>('input')?.focus()); }}>{zh ? '更正' : 'Correct'}</button><button type="button" disabled={Boolean(historyLoading) || busy} onClick={() => void showHistory(row.id)}><History size={17} />{zh ? '修改记录' : 'History'}</button><button type="button" disabled={busy} onClick={() => setDeleteId(row.id)} aria-label={zh ? '删除这条记录' : 'Delete this record'}><Trash2 size={17} /></button></div>
        {deleteId === row.id && <div className="clinical-delete-confirm"><p>{zh ? '从当前记录移除？历史版本会保留在账号数据中。' : 'Remove from current records? Prior revisions remain in your account data.'}</p><button type="button" disabled={busy} onClick={() => setDeleteId(null)}>{zh ? '取消' : 'Cancel'}</button><button type="button" disabled={busy} onClick={() => void remove(row.id)}>{zh ? '确认删除' : 'Confirm deletion'}</button></div>}
        {history?.id === row.id && <div className="clinical-history">{history.rows.map(revision => <details key={revision.id}><summary>{zh ? '版本' : 'Revision'} {revision.version} · {timestamp(revision.available_at)}</summary><p>{zh ? '测量于' : 'Measured'} {timestamp(revision.snapshot.observation?.observedAt)}</p><dl>{CLINICAL_FIELDS.filter(field => revision.snapshot.values?.[field.key] != null).map(field => <div key={field.key}><dt>{zh ? field.zh : field.en}</dt><dd>{revision.snapshot.values[field.key]} {field.unit}</dd></div>)}</dl></details>)}</div>}
      </article>)}
    </SectionCard>
  </div>;
}
