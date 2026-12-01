// Aggregate-only projection of the existing 014 report. Never return rows or timeline.
export function projectAppReport(raw,environment,campaignId,publicationId=null){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||!['test','production'].includes(environment))throw Error('UPSTREAM_UNAVAILABLE');
 const read=key=>{const v=raw[key];if(!Number.isSafeInteger(v)||v<0)throw Error('UPSTREAM_UNAVAILABLE');return v;};
 const production=environment==='production';
 return {environment,campaign_id:campaignId,publication_id:publicationId,
  eligible:read('eligible'),not_viewed:read('not_viewed'),views:read('views'),viewers:read('viewers'),eligible_viewers:read('eligible_viewers'),
  clickers:production?read('clickers'):null,
  push:production?{accepted:read('push_accepted'),failed:read('push_failed'),unavailable:read('push_unavailable'),unauthorized:read('push_unauthorized'),pending:read('push_pending')}:null,
  report_scope:production?'official':'test_popup_only'};
}
