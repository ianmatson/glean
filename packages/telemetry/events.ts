// Only fixed names and measurements cross the library boundary. Keep the
// browser and the Worker on the same vocabulary, including old cached apps.
export const screens = [
  'marketing', 'home', 'new', 'library', 'settings', 'connections', 'connect', 'draft',
  'import', 'lesson', 'sample', 'table', 'record', 'check', 'practice', 'review', 'quiz', 'compare', 'listen', 'api',
] as const;

export const events = [
  '$pageview', 'app_link_clicked', 'sample_link_clicked', 'connections_link_clicked',
  'immerse_preview_started', 'immerse_preview_ready', 'immerse_import_started', 'immerse_import_progress',
  'immerse_import_interrupted', 'immerse_import_resumed',
  'immerse_import_cancelled', 'immerse_import_failed', 'immerse_import_completed',
  'lesson_created', 'recording_started', 'recording_saved', 'practice_started',
  'sync_failed', 'sync_recovered', '$exception', 'telemetry_check',
] as const;

export const importStages = ['prepare', 'save', 'commit'] as const;
export const importOperations = ['prepare', 'read', 'decode', 'stage', 'verify', 'commit'] as const;
export const importMedia = ['image', 'audio'] as const;
export const stages = [
  'preview', ...importStages, 'record', 'sync', 'action', 'window', 'promise', 'api',
] as const;
export const errors = [
  'Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'AggregateError',
  'AbortError', 'NotFoundError', 'NotReadableError', 'NotAllowedError', 'InvalidStateError',
  'InvalidAccessError', 'QuotaExceededError', 'DataError', 'DataCloneError', 'NotSupportedError',
  'UnknownError', 'TransactionInactiveError', 'TimeoutError', 'NetworkError', 'SecurityError',
  'ConstraintError', 'VersionError', 'OperationError', 'EncodingError', 'Changed', 'SyncError',
] as const;
export const browsers = ['Chrome', 'Safari', 'Firefox', 'Edge', 'Other'] as const;
export type Stage = typeof stages[number];
export type Screen = typeof screens[number];

export function errorKind(error: unknown) {
  if (error instanceof Error || error instanceof DOMException) {
    const name = error.name;
    return errors.find(kind => kind === name) ?? 'Error';
  }
  return 'Error';
}
