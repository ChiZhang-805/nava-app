/** Observation time is supplied by the recorder; availability is assigned by the server. */
export interface RecordObservation {
  observedAt: string | null;
  periodStartAt: string | null;
  periodEndAt: string | null;
  timeZone: string;
  timeStepMin: 1 | 5 | 10 | 15 | 30 | null;
  coverage: 'event' | 'interval' | 'day';
  provenance: 'manual' | 'estimated' | 'device' | 'imported' | 'clinical_record';
}

export interface RecordRevision<T> {
  id: string;
  entry_id: string;
  user_id: string;
  version: number;
  operation: 'create' | 'update' | 'delete' | 'baseline';
  entry_type: 'first' | 'backfill' | 'correction' | 'delete' | 'baseline';
  snapshot: T;
  available_at: string;
  period_end_at: string | null;
}
