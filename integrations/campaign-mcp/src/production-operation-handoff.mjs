const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const localTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value);
const publicationIds = value => Array.isArray(value) && value.length >= 2 && value.length <= 30 &&
 value.every(uuid) && new Set(value.map(id => id.toLowerCase())).size === value.length;

const actions = new Map([
 ['publish', ['campaigns:publish', {publication_id: uuid}]],
 ['schedule', ['campaigns:publish', {publication_id: uuid}]],
 ['schedule_batch', ['campaigns:publish', {publication_ids: publicationIds}]],
 ['recurrence', ['campaigns:publish', {publication_id: uuid, weekly_rule: record}]],
 ['replace_schedule', ['campaigns:publish', {publication_id: uuid, batch_id: uuid, new_local: localTime}]],
 ['cancel', ['campaigns:manage', {publication_id: uuid, batch_id: uuid}]],
 ['pause', ['campaigns:manage', {publication_id: uuid, expected_enabled: value => value === true}]],
 ['resume', ['campaigns:publish', {publication_id: uuid, expected_enabled: value => value === false}]],
 ['retry', ['campaigns:publish', {publication_id: uuid, batch_id: uuid,
  destination_selector: value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)}]]
]);

function projectStatus(value) {
 if (!['pending', 'expired', 'registered', 'cancelled', 'paused', 'resumed'].includes(value?.state)) {
  throw Error('UPSTREAM_UNAVAILABLE');
 }

 const result = {state: value.state};
 if (value.state === 'registered' && value.publications !== undefined) {
  const {publications, series_id} = value;
  if (!Array.isArray(publications) || publications.length < (uuid(series_id) ? 1 : 2) ||
   publications.length > (uuid(series_id) ? 24 : 30) ||
   publications.some(item => !uuid(item?.publication_id) || !uuid(item.batch_id) || item.state !== 'registered')) {
   throw Error('UPSTREAM_UNAVAILABLE');
  }
  if (uuid(series_id)) result.series_id = series_id;
  result.publications = publications.map(({publication_id, batch_id, state}) => ({publication_id, batch_id, state}));
 } else if (['registered', 'cancelled'].includes(value.state)) {
  if (!uuid(value.batch_id)) throw Error('UPSTREAM_UNAVAILABLE');
  result.batch_id = value.batch_id;
 }
 return result;
}

// The host must reload the connection and its owner before calling the Production RPC
// with a fresh delegated user JWT. The browser calls review, arm and confirm independently.
export function createProductionOperationHandoff({enabled = false, authorizeCurrent, rpc, appRpc}) {
 if (typeof rpc !== 'function') throw TypeError('Production operation RPC callback required');
 if (enabled === true && typeof authorizeCurrent !== 'function') throw TypeError('Current grant verifier required');
 return async (principal, tool, input) => {
  if (enabled !== true) throw Error('CAPABILITY_UNAVAILABLE');
  if (principal?.environment !== 'production' || principal.campaignAdmin !== true ||
   principal.revoked || !uuid(principal.id) || !uuid(principal.ownerId) || !Array.isArray(principal.scopes) || !principal.scopes.includes('campaigns:read')) {
   throw Error('FORBIDDEN');
  }
  if (!record(input) || !['whatsapp', 'app'].includes(input.channel)) throw Error('INVALID_INPUT');
  const app = input.channel === 'app';
  if (app && typeof appRpc !== 'function') throw Error('INVALID_INPUT');
  const request = app ? appRpc : rpc;

  if (app) {
   const requiredScope = ['campaigns:publish'];
   if (!principal.scopes.includes(requiredScope[0])) throw Error('FORBIDDEN');
   if (tool === 'get_operation_result') {
    if (!uuid(input.preview_id) || Object.keys(input).some(key => !['channel', 'preview_id'].includes(key))) {
     throw Error('INVALID_INPUT');
    }
    if (await authorizeCurrent(principal, requiredScope) !== true) throw Error('FORBIDDEN');
    return projectStatus(await request(principal, 'status', {id: input.preview_id}));
   }
   const {action, campaign_id, publication_id, request_id} = input;
   if (tool !== 'prepare_operation_handoff') throw Error('CAPABILITY_UNAVAILABLE');
   if (!['publish', 'schedule', 'activate'].includes(action) || ![campaign_id, publication_id, request_id].every(uuid) ||
    Object.keys(input).some(key => !['channel', 'action', 'campaign_id', 'publication_id', 'request_id'].includes(key))) {
    throw Error('INVALID_INPUT');
   }
   if (await authorizeCurrent(principal, requiredScope) !== true) throw Error('FORBIDDEN');
   const preview = await request(principal, 'preview', {action: 'app_' + action, campaign_id, publication_id, request_id});
   if (!uuid(preview?.id)) throw Error('UPSTREAM_UNAVAILABLE');
   return {preview_id: preview.id, state: preview.result ? projectStatus(preview.result).state : 'pending',
    instruction: 'Confira a operação App na Central de Campanhas, usando a sessão autenticada e o seu autenticador.'};
  }

  if (tool === 'get_operation_result') {
   if (!principal.scopes.includes('campaigns:publish') && !principal.scopes.includes('campaigns:manage')) {
    throw Error('FORBIDDEN');
   }
   if (!uuid(input.preview_id) || Object.keys(input).some(key => !['channel', 'preview_id'].includes(key))) {
    throw Error('INVALID_INPUT');
   }
   if (await authorizeCurrent(principal, ['campaigns:publish', 'campaigns:manage']) !== true) throw Error('FORBIDDEN');
   return projectStatus(await rpc(principal, 'status', {id: input.preview_id}));
  }

  if (tool !== 'prepare_operation_handoff') throw Error('CAPABILITY_UNAVAILABLE');
  const action = actions.get(input.action);
  if (!action || !uuid(input.campaign_id)) throw Error('INVALID_INPUT');
  const [scope, fields] = action;
  if (!principal.scopes.includes(scope)) throw Error('FORBIDDEN');
  if (Object.keys(input).some(key => !['channel', 'action', 'campaign_id'].includes(key) && !Object.hasOwn(fields, key)) ||
   Object.entries(fields).some(([key, validate]) => !Object.hasOwn(input, key) || !validate(input[key]))) {
   throw Error('INVALID_INPUT');
  }

  const {channel, ...intent} = input;
  if (await authorizeCurrent(principal, [scope]) !== true) throw Error('FORBIDDEN');
  const preview = await rpc(principal, 'preview', intent);
  if (!uuid(preview?.id)) throw Error('UPSTREAM_UNAVAILABLE');
  return {
   preview_id: preview.id,
   state: 'pending',
   instruction: 'Abra o editor WhatsApp em app.neopep.com.br e use Agendar → Revisar código. Confira a prévia e confirme no editor com seu autenticador.'
  };
 };
}
