import test from 'node:test';
import assert from 'node:assert/strict';
import { CLINICAL_FIELDS, clinicalMeasurementTime, parseClinicalImport, validateClinicalValues } from '../src/services/clinicalFields.ts';

const report = () => ({
  recordDate: '2026-11-26', sourceLabel: 'Device report',
  observation: { observedAt: '2026-11-26T00:05:12+08:00', timeZone: 'Asia/Shanghai' },
  values: { glucose_mmol_l: 5.25, hscrp_mg_l: 0, insulin_uiu_ml: null },
});
test('clinical fields preserve measured precision, explicit zero and missing values', () => {
  assert.deepEqual(validateClinicalValues({ glucose_mmol_l: '5.253', hscrp_mg_l: 0, insulin_uiu_ml: '' }), { glucose_mmol_l: 5.253, hscrp_mg_l: 0, insulin_uiu_ml: null });
  assert.equal(CLINICAL_FIELDS.length, 9);
});
test('clinical validation rejects empty, labels, boolean, nonfinite, wrong-unit and malformed values', () => {
  for (const values of [{}, { glucose_mmol_l: null }, { glucose_mmol_l: false }, { glucose_mmol_l: ' ' }, { glucose_mmol_l: '0x10' }, { glucose_mmol_l: Infinity }, { glucose_mmol_l: -1 }, { glucose_mg_dl: 90 }, { n_score: 12 }, { oral_temp_c: 100 }]) assert.throws(() => validateClinicalValues(values));
});
test('import retains actual instrument time and zone but discards claimed server metadata', () => {
  const result = parseClinicalImport(JSON.stringify({ ...report(), id: 'untrusted', available_at: '2000-01-01', version: 99 }));
  assert.deepEqual(result.values, report().values);
  assert.equal(result.observation.observedAt, '2026-11-26T00:05:12+08:00');
  assert.equal(result.observation.periodEndAt, result.observation.observedAt);
  assert.equal(result.observation.timeZone, 'Asia/Shanghai');
  assert.equal(result.observation.timeStepMin, null);
  assert.equal(result.observation.provenance, 'imported');
  assert.equal('id' in result, false);
  assert.equal('available_at' in result, false);
});
test('import rejects ambiguous times, date mismatch, future measurements and labels', () => {
  for (const value of [
    { ...report(), recordDate: '2026-11-25' },
    { ...report(), recordDate: '2026-02-30' },
    { ...report(), sourceLabel: '' },
    { ...report(), labels: { diagnosis: 1 } },
    { ...report(), observation: { ...report().observation, observedAt: '2026-11-26T00:05' } },
    { ...report(), observation: { ...report().observation, timeZone: 'Invalid/Zone' } },
    { ...report(), recordDate: '2999-01-01', observation: { ...report().observation, observedAt: '2999-01-01T00:00:00+08:00' } },
  ]) assert.throws(() => parseClinicalImport(JSON.stringify(value)));
  assert.throws(() => parseClinicalImport(' '.repeat(64001)));
  assert.throws(() => parseClinicalImport('[]'));
});
test('import respects local date across DST offset changes', () => {
  const input = { ...report(), recordDate: '2026-10-25', observation: { observedAt: '2026-10-25T01:30:00+01:00', timeZone: 'Europe/London' } };
  assert.equal(parseClinicalImport(JSON.stringify(input)).observation.observedAt, '2026-10-25T01:30:00+01:00');
});
test('import rejects normalized invalid dates and preserves submillisecond measurement precision', () => {
  assert.throws(() => parseClinicalImport(JSON.stringify({ ...report(), recordDate:'2026-03-02', observation:{ ...report().observation, observedAt:'2026-02-30T01:00:00+08:00' } })));
  const precise={ ...report(), observation:{ ...report().observation, observedAt:'2026-11-26T00:05:12.123456+08:00' } };
  assert.equal(parseClinicalImport(JSON.stringify(precise)).observation.observedAt,precise.observation.observedAt);
});
test('manual clinical input rejects a nonexistent DST clock instead of changing it', () => {
  const previous=process.env.TZ;
  try { process.env.TZ='America/New_York'; assert.throws(()=>clinicalMeasurementTime('2026-03-08T02:30')); assert.equal(clinicalMeasurementTime('2026-03-08T03:30'),'2026-03-08T07:30:00.000Z'); }
  finally { if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous; }
});
