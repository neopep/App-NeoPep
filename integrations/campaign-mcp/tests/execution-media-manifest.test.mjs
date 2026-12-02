import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {
  createExecutionMediaManifest, verifyExecutionMediaManifest
} from '../../../release/connect-ai/central-20261201/execution-media-manifest.mjs';

const integrityError = {message: 'MEDIA_INTEGRITY_UNVERIFIED'};

function fixture() {
  const payloads = ['synthetic jpeg', 'synthetic pdf', 'synthetic mp4'].map(value => Buffer.from(value));
  const receipts = payloads.map((bytes, index) => ({
    publicationId: 'publication', revision: 3, ordinal: index * 2 + 1,
    blockId: `block-${index}`, storageVersion: `version-${index}`,
    mime: ['image/jpeg', 'application/pdf', 'video/mp4'][index],
    size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')
  }));
  const queue = receipts.map((receipt, index) => ({...receipt, locator: index}));
  const download = async row => ({storageVersion: row.storageVersion, bytes: payloads[row.locator]});
  return {payloads, receipts, queue, download};
}

test('serializes an ordered approval snapshot and returns owned buffers after verification', async () => {
  const {receipts, queue, payloads, download} = fixture();
  const manifest = createExecutionMediaManifest(receipts.map(row => ({...row, locator: 'internal'})));
  const serialized = JSON.parse(JSON.stringify(manifest));
  assert.deepEqual(serialized, {version: 1, publicationId: 'publication', revision: 3, entries: receipts});
  assert.ok(Object.isFrozen(manifest.entries[0]));
  const expected = payloads.map(bytes => Buffer.from(bytes));
  const calls = [];
  const verified = await verifyExecutionMediaManifest(serialized, queue, async row => {
    calls.push(row.ordinal);
    if (row.ordinal === 1) queue[1].storageVersion = 'changed after preflight';
    return download(row);
  });
  payloads.forEach(bytes => bytes.fill(0));
  assert.deepEqual(calls, [1, 3, 5]);
  assert.deepEqual(verified, expected);
});

test('rejects empty, malformed, mixed-revision and unordered approvals', () => {
  const {receipts} = fixture();
  const [first, second] = receipts;
  for (const invalid of [
    [], Array(1), [first, {...second, publicationId: 'another'}],
    [first, {...second, revision: 4}], [first, {...second, blockId: first.blockId}],
    [second, first], [first, {...second, ordinal: first.ordinal}],
    [{...first, sha256: first.sha256.toUpperCase()}], [{...first, size: 0}],
    [{...first, storageVersion: ''}]
  ]) {
    assert.throws(() => createExecutionMediaManifest(invalid), integrityError);
  }
});

test('rejects manifest and queue drift before downloading any media', async () => {
  const {receipts, queue} = fixture();
  const manifest = createExecutionMediaManifest(receipts);
  const download = test.mock.fn();
  for (const invalid of [{...manifest, version: 2}, {...manifest, revision: 4}]) {
    await assert.rejects(verifyExecutionMediaManifest(invalid, queue, download), integrityError);
  }
  const [first, second, third] = queue;
  for (const invalid of [
    queue.slice(1), [first, third, second], [first, second, second],
    ...Object.keys(receipts[2]).map(field => [first, second, {...third, [field]: 'changed'}])
  ]) {
    await assert.rejects(verifyExecutionMediaManifest(manifest, invalid, download), integrityError);
  }
  assert.equal(download.mock.callCount(), 0);
});

test('fails the whole sequence when the final media read fails its proof', async () => {
  const {receipts, queue, download} = fixture();
  const manifest = createExecutionMediaManifest(receipts);
  for (const replace of [
    () => null,
    result => ({...result, storageVersion: 'recreated'}),
    result => ({...result, bytes: result.bytes.subarray(1)}),
    result => ({...result, bytes: Buffer.alloc(result.bytes.length)})
  ]) {
    await assert.rejects(verifyExecutionMediaManifest(manifest, queue, async row => {
      const result = await download(row);
      return row.ordinal === 5 ? replace(result) : result;
    }), integrityError);
  }
});
