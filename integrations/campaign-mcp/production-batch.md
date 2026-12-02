# Production batch and recurrence candidate

`src/production-batch.mjs` exposes a candidate MCP integration for coordinators that already authenticate Production principals. Instantiate `createProductionBatch` with the existing Production guide version and receipt verifier, the Production publishable key, an authenticated session provider, and the current authorization callback. Both batch and recurrence default to disabled.

For the Production v27 composition, `src/production-batch-patch.mjs` provides an exact-anchor source transform. It wires authenticated discovery, dispatch, guide and capabilities, broker gate reads and the existing session inspection flow. Include the runtime module and its imports with the patched artifact. The candidate checks `NEO_CONNECT_AI_TEXT_BATCH=1` and `NEO_CONNECT_AI_RECURRENCE_PREVIEW=1` independently. Plan tools also require a stable, high-entropy `NEO_CONNECT_AI_BATCH_CHECKPOINT_KEY` of at least 32 UTF-8 bytes.

- Append `await runtime.listTools(principal)` to authenticated `tools/list`. Use the descriptors' OAuth scopes and include the available operations in the publication guide and capabilities.
- Match candidate calls using `runtime.handles(name)`, then dispatch through `await runtime.callTool(principal, name, args)`. Use the result as structured content. Return candidate error codes as tool errors, and mask unexpected exceptions in the host.
- `authorizeCurrent(principal, {feature, channel, scopes})` should recheck Production resource, ownership, admin role, current connection, scopes and broker gates. `sessionFor(connectionId, ownerId, {feature, channel, scopes})` must obtain a fresh owner-bound Supabase Auth session. The batch RPC also checks its database gates and channel scopes. Never pass a service-role credential.
- Feed the runtime feature flags from the Production release configuration. For discovery, the broker must check `text_batch_enabled` with `drafts_enabled` for batch and `recurrence_preview_enabled` for preview. App additionally needs `app_read_enabled` and, for batch, `app_drafts_enabled`. Batch discovery also requires a Production guide verifier. Plan tools require a persistent HMAC-SHA-256 CryptoKey with sign and verify usages.
- The coordinated SQL candidate precedes `media-consent.production.candidate.sql` and `app-consent-copy.production.candidate.sql`. Its preflight pins the pre-upgrade App writer. Use the coordinated batch SQL as the sole batch/preview migration in that sequence.

Each tool has an `_app` and `_whatsapp` variant. A text batch saves up to six new revision-zero publications to an existing campaign and confirms each revision-one receipt. Preview accepts a source revision and the native daily or weekly rule, including weekly `day_times`. Its result contains up to 24 dates within the 89-day horizon in America/Sao_Paulo. App reports `repeat_drafts` as the native action and WhatsApp reports `schedule`. Both identify the result as preview-only with unverified destinations.

## Preparing and resuming a plan

1. Assign stable UUIDs for every publication, request and text block. Give each publication a local editorial date within today through today plus 29 days in São Paulo.
2. Call `prepare_text_plan_chunk_<channel>` with each ordered group of one to six items, or compute the same manifest using `productionBatchContentDigest`. Keep each serialized call under the host's request limit. The repository Worker source uses 16 KiB, so smaller chunks may be necessary for long or multibyte text.
3. Pass the ordered chunk manifests to `start_text_plan_<channel>` with the current guide receipt. Keep the original items and returned checkpoint together in caller-side storage. The manifest caps the plan at 60 items and binds its content and dates.
4. Invoke `resume_text_plan_<channel>` with the checkpoint and exact next chunk. Store the new checkpoint after a confirmed response. A null checkpoint means every chunk was confirmed. Each successful call commits one draft transaction. Editorial dates stay in the manifest and never become scheduled times.

Checkpoints bind the connection, owner, campaign and channel and can survive runtime replacement with the same key. The runtime performs a fresh permission and guide check on every invocation. HMAC key replacement invalidates saved checkpoints. The client owns checkpoint persistence and can retain the last confirmed checkpoint during interrupted calls. On a timeout or malformed receipt the runtime returns `BATCH_RESULT_UNCERTAIN` without advancing or retrying. Retrying explicitly with the exact same checkpoint and payload uses the same native request IDs. If a publication changed in the meantime, native revision checks can require reconciliation. Earlier confirmed transactions remain committed if a later chunk fails.

## Validation

Run `node --test integrations/campaign-mcp/tests/production-batch.test.mjs` from the root. These tests use synthetic principals and stubbed session and RPC transports. The patch test composes a synthetic bundle using v27 anchors. The exact v27 artifact and end-to-end behavior with the coordinated SQL remain unverified.
