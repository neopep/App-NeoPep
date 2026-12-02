import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  createExecutionMediaManifest,
  verifyConvertedExecutionVideo,
  verifyExecutionMediaManifest
} from './execution-media-manifest.mjs';

const executable = process.env.NEO_TEST_FFMPEG || 'ffmpeg';
const temporary = mkdtempSync(join(tmpdir(), 'neopep-video-proof-'));
const sourcePath = join(temporary, 'source.mp4');
const verifiedPath = join(temporary, 'verified.mp4');
const convertedPath = join(temporary, 'converted.mp4');
const ffmpeg = (...args) => execFileSync(executable, ['-nostdin', '-hide_banner', '-loglevel', 'error', ...args], {timeout: 30_000});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const integrityError = {message: 'MEDIA_INTEGRITY_UNVERIFIED'};

try {
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=96x64:r=10:d=1', '-an', '-c:v', 'mpeg4', sourcePath);
  const original = readFileSync(sourcePath);
  const source = {
    publicationId: 'synthetic', revision: 1, blockId: 'video', ordinal: 1,
    storageVersion: 'synthetic-v1', mime: 'video/mp4', size: original.length, sha256: digest(original)
  };
  const manifest = createExecutionMediaManifest([source]);
  const [verified] = await verifyExecutionMediaManifest(manifest, [source], async () => ({
    storageVersion: source.storageVersion, bytes: original
  }));
  writeFileSync(verifiedPath, verified);
  ffmpeg('-i', verifiedPath, '-vf', 'scale=64:48', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', convertedPath);
  ffmpeg('-v', 'error', '-xerror', '-i', convertedPath, '-f', 'null', '-');
  const converted = readFileSync(convertedPath);
  assert.notEqual(digest(original), digest(converted));

  // Simulate the private receipt persisted at preparation, before transport.
  const output = {source: {...source}, mime: source.mime, size: converted.length, sha256: digest(converted)};
  const verifiedOutput = verifyConvertedExecutionVideo(source, output, converted);
  const corrupted = Buffer.from(converted);
  corrupted[corrupted.length - 1] ^= 1;
  assert.throws(() => verifyConvertedExecutionVideo(source, output, corrupted), integrityError);
  assert.throws(() => verifyConvertedExecutionVideo(source, output, converted.subarray(1)), integrityError);
  assert.throws(() => verifyConvertedExecutionVideo({...source, revision: 2}, output, converted), integrityError);
  assert.throws(() => verifyConvertedExecutionVideo({...source, storageVersion: 'replaced'}, output, converted), integrityError);
  converted.fill(0);
  assert.equal(digest(verifiedOutput), output.sha256);
  console.log('MP4 sintético convertido e decodificado. Integridade da saída e rejeição de corrupção verificadas.');
} finally {
  rmSync(temporary, {force: true, recursive: true});
}
