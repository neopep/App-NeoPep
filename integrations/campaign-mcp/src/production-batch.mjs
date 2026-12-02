import {prepareDraftAddition} from './draft-plan.mjs';
import {READ_SCOPE as read, DRAFT_SCOPE as drafts} from './scopes.mjs';
const appDrafts = 'campaigns:app-drafts';
const timezone = 'America/Sao_Paulo';
const rpcBase = 'https://cpslafpzjtbpmoxxysaa.supabase.co/rest/v1/rpc/';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const encoder = new TextEncoder();
const encode = value => encoder.encode(JSON.stringify(value));
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const digest = async value => hex(await crypto.subtle.digest('SHA-256', encode(value)));
const validId = value => typeof value === 'string' && uuid.test(value);
const validHash = value => typeof value === 'string' && hash.test(value);
const invalid = () => { throw Error('INVALID_BATCH_INPUT'); };
const array = (value, min, max) => Array.isArray(value) && value.length >= min && value.length <= max;
const unique = values => new Set(values).size === values.length;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, required, optional = []) => record(value) &&
  required.every(key => Object.hasOwn(value, key)) &&
  Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const validDate = value => typeof value === 'string' && date.test(value) && !value.startsWith('0000') &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validTime = value => typeof value === 'string' && time.test(value);
const addDays = (day, days) => new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
const localDate = clock => new Intl.DateTimeFormat('sv-SE', {timeZone: timezone}).format(clock);

const idSchema = {type: 'string', pattern: uuid.source};
const dateSchema = {type: 'string', format: 'date'};
const hashSchema = {type: 'string', pattern: hash.source};
const obj = (properties, required = Object.keys(properties)) => ({type: 'object', properties, required, additionalProperties: false});
const list = (items, minItems, maxItems) => ({type: 'array', items, minItems, maxItems});
const locator = {publicationId: idSchema, requestId: idSchema};
const textItem = {
  ...locator, title: {type: 'string', minLength: 1, maxLength: 120},
  blocks: list(obj({id: idSchema, text: {type: 'string', minLength: 1, maxLength: 2000}}), 1, 6)
};
const guide = {guideVersion: {type: 'string'}, guideReceipt: {type: 'string'}};
const ruleSchema = obj({
  start: dateSchema, end: dateSchema, frequency: {enum: ['daily', 'weekly']},
  times: list({type: 'string', pattern: time.source}, 1, 8),
  count: {type: 'integer', minimum: 1, maximum: 24},
  days: list({type: 'integer', minimum: 0, maximum: 6}, 0, 7),
  day_times: {type: 'object', propertyNames: {pattern: '^[0-6]$'}, additionalProperties: {type: 'string', pattern: time.source}}
}, ['start', 'frequency', 'times', 'count', 'days']);

const operations = {
  save_text_batch: {
    feature: 'batch', writes: true, description: 'Salvar até seis publicações textuais novas em uma transação de rascunhos.',
    schema: obj({campaignId: idSchema, items: list(obj(textItem), 1, 6), ...guide})
  },
  preview_recurrence: {
    feature: 'preview', description: 'Consultar datas de recorrência em America/Sao_Paulo para uma revisão específica, sem executar.',
    schema: obj({campaignId: idSchema, publicationId: idSchema, sourceRevision: {type: 'integer', minimum: 1, maximum: 2147483647}, rule: ruleSchema})
  },
  prepare_text_plan_chunk: {
    feature: 'batch', description: 'Validar até seis textos e gerar a parte do manifesto para iniciar um plano.',
    schema: obj({campaignId: idSchema, items: list(obj({...textItem, date: dateSchema}), 1, 6), ...guide})
  },
  start_text_plan: {
    feature: 'batch', description: 'Planejar até 60 rascunhos em 30 dias, com lotes de até seis e datas editoriais.',
    schema: obj({campaignId: idSchema, chunks: list(obj({
      items: list(obj({...locator, date: dateSchema}), 1, 6), contentDigest: hashSchema
    }), 1, 60), ...guide})
  },
  resume_text_plan: {
    feature: 'batch', writes: true, description: 'Salvar um lote do plano e devolver o próximo checkpoint. Cada lote tem sua própria transação.',
    schema: obj({campaignId: idSchema, checkpoint: {type: 'string', maxLength: 4100}, items: list(obj({...textItem, date: dateSchema}), 1, 6), ...guide})
  }
};

const toolEntries = Object.entries(operations).flatMap(([operation, spec]) =>
  ['whatsapp', 'app'].map(channel => {
    const scopes = spec.feature === 'preview' ? [read] : channel === 'app' ? [read, drafts, appDrafts] : [read, drafts];
    const securitySchemes = [{type: 'oauth2', scopes}];
    return {
      operation, channel, scopes, ...spec,
      tool: {
        name: operation + '_' + channel, description: spec.description, inputSchema: spec.schema,
        annotations: {readOnlyHint: !spec.writes, destructiveHint: false, idempotentHint: true, openWorldHint: false},
        securitySchemes, _meta: {securitySchemes}
      }
    };
  })
);

function prepareItems(channel, campaignId, items, planned = false) {
  if (!validId(campaignId) || !array(items, 1, 6)) invalid();
  const required = Object.keys(textItem);
  const normalized = items.map(item => {
    if (!keys(item, planned ? [...required, 'date'] : required) ||
        !array(item.blocks, 1, 6) || !item.blocks.every(block => keys(block, ['id', 'text'])) ||
        (planned && !validDate(item.date))) invalid();
    const {p_data: {campaign_id, ...native}} = prepareDraftAddition({...item, campaignId, channel});
    return native;
  });
  if (!unique(items.map(item => item.publicationId)) || !unique(items.map(item => item.requestId))) invalid();
  return normalized;
}

// Use this when assembling each manifest chunk. Hash the exact normalized draft payload.
export async function productionBatchContentDigest(channel, campaignId, items) {
  return digest(prepareItems(channel, campaignId, items, true));
}

function preparePreview(args, today) {
  const {campaignId, publicationId, sourceRevision, rule} = args;
  if (![campaignId, publicationId].every(validId) || !Number.isInteger(sourceRevision) ||
      sourceRevision < 1 || sourceRevision > 2147483647 ||
      !keys(rule, ruleSchema.required, ['end', 'day_times'])) invalid();
  const {start, end = addDays(today, 89), frequency, times, count, days, day_times} = rule;
  if (!validDate(start) || !validDate(end) || start < today || end < start || end > addDays(today, 89) ||
      !['daily', 'weekly'].includes(frequency) || !Number.isInteger(count) || count < 1 || count > 24 ||
      !array(times, 1, frequency === 'daily' ? 8 : 1) || !times.every(validTime) || !unique(times) ||
      !array(days, frequency === 'daily' ? 0 : 1, 7) || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 6) ||
      !unique(days)) invalid();
  if (Object.hasOwn(rule, 'day_times') && (frequency !== 'weekly' || !keys(day_times, days.map(String)) ||
      !Object.values(day_times).every(validTime))) invalid();
  return {campaign_id: campaignId, publication_id: publicationId, source_revision: sourceRevision, rule: {...rule, end}};
}

const dbErrors = {
  '42501': 'FORBIDDEN', '22023': 'INVALID_BATCH_INPUT', '40001': 'REVISION_CONFLICT',
  '23505': 'REQUEST_CONFLICT', '55000': 'DRAFT_LOCKED'
};

export function createProductionBatch({
  batchEnabled = false, previewEnabled = false, checkpointKey, authorizeCurrent, sessionFor,
  publishableKey, guideVersion, receipts, request = fetch, now = Date.now
} = {}) {
  if ((batchEnabled || previewEnabled) && (typeof authorizeCurrent !== 'function' ||
      typeof sessionFor !== 'function' || !publishableKey)) throw Error('INVALID_CONFIGURATION');

  const guideReady = typeof guideVersion === 'string' && Boolean(guideVersion) && typeof receipts?.verify === 'function';
  const eligible = (p, spec) => p?.environment === 'production' && p.campaignAdmin === true &&
    !p.revoked && !p.revokedAt && validId(p.id) && validId(p.ownerId) &&
    Number.isFinite(p.expiresAt) && p.expiresAt > now() && Array.isArray(p.scopes) &&
    spec.scopes.every(scope => p.scopes.includes(scope)) &&
    (spec.feature === 'preview' ? previewEnabled === true : batchEnabled === true && guideReady);
  const access = spec => ({feature: spec.feature, channel: spec.channel, scopes: [...spec.scopes]});
  const configured = (p, spec) => eligible(p, spec) &&
    (!spec.operation.includes('_text_plan') || Boolean(checkpointKey));
  const available = async (p, spec) => await authorizeCurrent(p, access(spec)) === true;

  async function rpc(p, spec, name, data) {
    const token = await sessionFor(p.id, p.ownerId, access(spec));
    if (typeof token !== 'string' || !token) throw Error('AUTH_REQUIRED');
    const uncertain = spec.writes ? 'BATCH_RESULT_UNCERTAIN' : 'UPSTREAM_UNAVAILABLE';
    let response, body;
    try {
      response = await request(rpcBase + name, {
        method: 'POST', headers: {apikey: publishableKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify({p_connection_id: p.id, p_data: {channel: spec.channel, ...data}}),
        redirect: 'error', signal: AbortSignal.timeout(10000)
      });
      body = await response.json();
    } catch {
      throw Error(uncertain);
    }
    if (!response.ok) throw Error(Object.hasOwn(dbErrors, body?.code) ? dbErrors[body.code] : uncertain);
    return body;
  }

  async function save(p, spec, campaignId, items) {
    const input = {campaign_id: campaignId, items};
    // Leave room for JSONB's whitespace and the channel field under the SQL limit.
    if (encode(input).length > 175000) invalid();
    const result = await rpc(p, spec, 'neo_connect_ai_text_batch_v1', input);
    if (result?.channel !== spec.channel || result.campaign_id !== campaignId ||
        !Array.isArray(result.results) || result.results.length !== items.length ||
        result.results.some((row, i) => row?.publication_id !== items[i].publication_id ||
          row.revision !== 1 || row.status !== 'draft_saved_or_reused')) throw Error('BATCH_RESULT_UNCERTAIN');
    return {
      channel: spec.channel, campaignId,
      results: items.map(({publication_id}) => ({publicationId: publication_id, revision: 1, status: 'draft_saved_or_reused'}))
    };
  }

  const binding = (p, channel, campaignId, state) =>
    encode(['neopep-production-text-plan-v1', p.id, p.ownerId, channel, campaignId, state]);
  async function sign(p, channel, campaignId, state) {
    const signature = await crypto.subtle.sign('HMAC', checkpointKey, binding(p, channel, campaignId, state));
    return state + '.' + hex(signature);
  }
  async function verify(p, channel, campaignId, checkpoint) {
    if (typeof checkpoint !== 'string' || checkpoint.length > 4100 ||
        !/^(?:0|[1-9]\d?):[0-9a-f]{64}(?:,[0-9a-f]{64}){0,59}\.[0-9a-f]{64}$/.test(checkpoint)) invalid();
    const [state, signature] = checkpoint.split('.');
    const bytes = Uint8Array.from(signature.match(/../g), b => parseInt(b, 16));
    if (!await crypto.subtle.verify('HMAC', checkpointKey, bytes, binding(p, channel, campaignId, state))) {
      throw Error('PLAN_CHECKPOINT_INVALID');
    }
    const [position, hashes] = state.split(':');
    const index = Number(position);
    const chunks = hashes.split(',');
    if (index >= chunks.length) invalid();
    return {index, chunks, hashes};
  }

  const metadata = items => items.map(({publicationId, requestId, date}) => [publicationId, requestId, date]);

  return {
    async listTools(p) {
      const candidates = toolEntries.filter(spec => configured(p, spec));
      const checks = new Map();
      for (const spec of candidates) {
        const key = spec.feature + ':' + spec.channel;
        if (!checks.has(key)) checks.set(key, available(p, spec).catch(() => false));
      }
      const visible = await Promise.all(candidates.map(spec => checks.get(spec.feature + ':' + spec.channel)));
      return candidates.filter((_, index) => visible[index]).map(spec => structuredClone(spec.tool));
    },
    handles(name) {
      return toolEntries.some(spec => spec.tool.name === name);
    },
    async callTool(p, name, args) {
      const spec = toolEntries.find(entry => entry.tool.name === name);
      if (!spec || !configured(p, spec) || !await available(p, spec).catch(() => false)) throw Error('FORBIDDEN');
      if (!keys(args, spec.schema.required) || !validId(args.campaignId)) invalid();
      const {campaignId} = args;
      const {channel} = spec;
      if (spec.operation === 'preview_recurrence') {
        const input = preparePreview(args, localDate(now()));
        const result = await rpc(p, spec, 'neo_connect_ai_recurrence_preview_v1', input);
        const action = channel === 'app' ? 'repeat_drafts' : 'schedule';
        if (result?.channel !== channel || result.campaign_id !== campaignId ||
            result.publication_id !== args.publicationId || result.source_revision !== args.sourceRevision ||
            result.timezone !== timezone || result.preview_only !== true || result.destination_verified !== false ||
            result.native_action !== action || !array(result.dates, 1, input.rule.count) ||
            result.count !== result.dates.length || !result.dates.every((value, i) =>
              typeof value === 'string' && value.length === 16 && value[10] === 'T' &&
              validDate(value.slice(0, 10)) && validTime(value.slice(11)) &&
              value.slice(0, 10) >= input.rule.start && value.slice(0, 10) <= input.rule.end &&
              (i === 0 || result.dates[i - 1] < value))) throw Error('PREVIEW_NOT_CONFIRMED');
        return {channel, campaignId, publicationId: args.publicationId, sourceRevision: args.sourceRevision,
          timezone, dates: result.dates, count: result.count, previewOnly: true, destinationVerified: false, nativeAction: action};
      }
      if (args.guideVersion !== guideVersion ||
          typeof args.guideReceipt !== 'string' || !args.guideReceipt ||
          await Promise.resolve().then(() => receipts?.verify(p, args.guideReceipt)).catch(() => false) !== true) {
        throw Error('GUIDE_REFRESH_REQUIRED');
      }
      if (spec.operation === 'save_text_batch') return save(p, spec, campaignId, prepareItems(channel, campaignId, args.items));
      if (spec.operation === 'prepare_text_plan_chunk') {
        const contentDigest = await productionBatchContentDigest(channel, campaignId, args.items);
        return {items: args.items.map(({publicationId, requestId, date}) => ({publicationId, requestId, date})), contentDigest};
      }
      if (spec.operation === 'start_text_plan') {
        const today = localDate(now());
        const last = addDays(today, 29);
        if (!array(args.chunks, 1, 60) || !args.chunks.every(chunk =>
          keys(chunk, ['items', 'contentDigest']) && validHash(chunk.contentDigest) &&
          array(chunk.items, 1, 6) && chunk.items.every(item =>
            keys(item, ['publicationId', 'requestId', 'date']) && validId(item.publicationId) &&
            validId(item.requestId) && validDate(item.date) && item.date >= today && item.date <= last))) invalid();
        const items = args.chunks.flatMap(chunk => chunk.items);
        if (items.length > 60 || !unique(items.map(item => item.publicationId)) ||
            !unique(items.map(item => item.requestId))) invalid();
        const chunks = await Promise.all(args.chunks.map(chunk => digest([metadata(chunk.items), chunk.contentDigest])));
        return {channel, campaignId, timezone, totalItems: items.length, totalChunks: chunks.length, completedChunks: 0,
          checkpoint: await sign(p, channel, campaignId, '0:' + chunks.join(','))};
      }
      const {index, chunks, hashes} = await verify(p, channel, campaignId, args.checkpoint);
      const items = prepareItems(channel, campaignId, args.items, true);
      if (await digest([metadata(args.items), await digest(items)]) !== chunks[index]) throw Error('PLAN_CHUNK_CHANGED');
      const confirmed = await save(p, spec, campaignId, items);
      const completedChunks = index + 1;
      return {...confirmed, completedChunks, totalChunks: chunks.length,
        checkpoint: completedChunks === chunks.length ? null : await sign(p, channel, campaignId, completedChunks + ':' + hashes)};
    }
  };
}
