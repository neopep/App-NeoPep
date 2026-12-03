// Create one tracer per request. Never include an argument, error or result in telemetry.
const stages = new Set([
  'upload_chat_jpeg', 'inspect_ticket', 'verified_plan', 'inspect_upload',
  'validate_full', 'authorize_current', 'broker_session', 'broker_claim', 'storage_put'
]);

export function createMediaStageTrace(emit) {
  const report = (stage, outcome) => {
    try { emit({ event: 'MEDIA_UPLOAD_STAGE', stage, outcome }); } catch { /* telemetry is optional */ }
  };
  return async (stage, operation, accepts = () => true) => {
    if (!stages.has(stage)) throw new TypeError('Unknown media diagnostic stage');
    report(stage, 'started');
    try {
      const value = await operation();
      report(stage, accepts(value) ? 'completed' : 'rejected');
      return value;
    } catch (error) {
      report(stage, 'failed');
      throw error;
    }
  };
}
