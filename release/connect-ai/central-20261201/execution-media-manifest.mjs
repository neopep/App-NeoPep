// Offline candidate for a single approved publication revision.
import {approvedMediaBuffer, verifyNativeMediaSequence} from './media-buffer-proof.mjs';

const receiptFields = [
  'publicationId', 'revision', 'blockId', 'ordinal', 'storageVersion',
  'mime', 'size', 'sha256'
];

function requireIntegrity(condition) {
  if (!condition) throw Error('MEDIA_INTEGRITY_UNVERIFIED');
}

function isIdentifier(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function createExecutionMediaManifest(approvedReceipts) {
  requireIntegrity(Array.isArray(approvedReceipts) && approvedReceipts.length > 0);
  const {publicationId, revision} = approvedReceipts[0] ?? {};
  requireIntegrity(isIdentifier(publicationId) && Number.isSafeInteger(revision) && revision > 0);

  const entries = [];
  const blockIds = new Set();
  let previousOrdinal = 0;
  for (const receipt of approvedReceipts) {
    requireIntegrity(receipt && receipt.publicationId === publicationId && receipt.revision === revision);
    const {blockId, ordinal, storageVersion, mime, size, sha256} = receipt;
    requireIntegrity(
      isIdentifier(blockId) && !blockIds.has(blockId) &&
      Number.isSafeInteger(ordinal) && ordinal > previousOrdinal &&
      isIdentifier(storageVersion) && isIdentifier(mime) &&
      Number.isSafeInteger(size) && size > 0 &&
      typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256)
    );

    entries.push(Object.freeze({publicationId, revision, blockId, ordinal, storageVersion, mime, size, sha256}));
    blockIds.add(blockId);
    previousOrdinal = ordinal;
  }

  return Object.freeze({version: 1, publicationId, revision, entries: Object.freeze(entries)});
}

// The manifest must come from the approval snapshot. The callback reports the
// version actually read and supplies bytes from that same read. The proof owns
// MIME limits and byte validation and returns owned buffers in manifest order.
export async function verifyExecutionMediaManifest(manifest, queued, download) {
  requireIntegrity(manifest?.version === 1 && typeof download === 'function');
  const approved = createExecutionMediaManifest(manifest.entries);
  requireIntegrity(manifest.publicationId === approved.publicationId && manifest.revision === approved.revision);
  requireIntegrity(Array.isArray(queued) && queued.length === approved.entries.length);

  const queueSnapshot = approved.entries.map((receipt, index) => {
    requireIntegrity(queued[index]);
    const row = Object.freeze({...queued[index]});
    requireIntegrity(receiptFields.every(field => receipt[field] === row[field]));
    return row;
  });

  return verifyNativeMediaSequence(approved.entries, queueSnapshot, download);
}

// Candidate seam after the existing converter. The output receipt belongs to a
// trusted conversion record and binds the exact approved source and revision.
export function verifyConvertedExecutionVideo(source, outputReceipt, transportBytes) {
  requireIntegrity(source?.mime === 'video/mp4' && outputReceipt?.mime === 'video/mp4');
  requireIntegrity(receiptFields.every(field => outputReceipt.source?.[field] === source[field]));
  createExecutionMediaManifest([source]);
  return approvedMediaBuffer(outputReceipt, transportBytes);
}
