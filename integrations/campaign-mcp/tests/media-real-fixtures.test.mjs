import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync, spawnSync} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {mkdtemp, open, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {verifyMediaRanges, verifyMediaStream} from '../../../release/connect-ai/central-20261201/media-stream-proof.mjs';

import {collectCampaignMediaDigest} from '../../../release/connect-ai/central-20261201/certify-campaign-media.mjs';

const enabled = process.env.NEO_REAL_MEDIA_FIXTURES === '1';
const tools = ['ffmpeg','magick','python3','pdfinfo'];

test('decodes six real formats and verifies bounded interrupted and resumed reads', {skip:!enabled}, async()=>{
 for(const tool of tools) assert.equal(spawnSync('which',[tool]).status,0,tool);
 const dir=await mkdtemp(join(tmpdir(),'neo-media-fixtures-'));
 const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'pipe',timeout:30000});
 const fixtures=[['jpg','image/jpeg'],['png','image/png'],['webp','image/webp'],
  ['pdf','application/pdf'],['mp4','video/mp4'],['mov','video/quicktime']];
 try {
  for(const ext of ['jpg','png','webp']){
   const file=join(dir,'fixture.'+ext);
   run('magick',['-size','96x64','gradient:blue-white',file]);
   assert.equal(run('magick',[file,'-format','%wx%h','info:']).toString(),'96x64');
  }
  const pdf=join(dir,'fixture.pdf');
  run('python3',['-c',`import sys
parts=[b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Count 1 /Kids [3 0 R] >>', b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>']
doc=b'%PDF-1.4\\n'
offsets=[]
for index, part in enumerate(parts, 1):
 offsets.append(len(doc))
 doc+=f'{index} 0 obj\\n'.encode()+part+b'\\nendobj\\n'
xref=len(doc)
doc+=b'xref\\n0 4\\n0000000000 65535 f \\n'
for offset in offsets: doc+=f'{offset:010} 00000 n \\n'.encode()
doc+=f'trailer\\n<< /Size 4 /Root 1 0 R >>\\nstartxref\\n{xref}\\n%%EOF\\n'.encode()
open(sys.argv[1],'wb').write(doc)`,pdf]);
  assert.match(run('pdfinfo',[pdf]).toString(),/Pages:\s+1/);
  for(const ext of ['mp4','mov']){
   const file=join(dir,'fixture.'+ext);
   run('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','testsrc2=size=1280x720:rate=24',
    '-t','3','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-crf','0',file]);
   run('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-i',file,'-f','null','-']);
  }
  for(const [ext,mime] of fixtures){
   const file=join(dir,'fixture.'+ext);
   const bytes=await readFile(file);
   if(ext==='mov'||ext==='mp4')assert.ok(bytes.length>1024*1024);
   const expected={mime,storageVersion:'local-fixture-v1',size:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex')};
   const policy=new Map([[mime,bytes.length]]);
   const queued={...expected,publicationId:'fixture-publication',revision:1,blockId:ext,ordinal:1};
   assert.deepEqual(await collectCampaignMediaDigest(queued,queued,createReadStream(file),policy),queued);
   await assert.rejects(collectCampaignMediaDigest(queued,{...queued,ordinal:2},null,policy),
    /MEDIA_EXECUTOR_BINDING_CHANGED/);
   const split=Math.floor(bytes.length/2);
   async function* interrupted(){
    yield* createReadStream(file,{end:split-1});
    throw Error('read interrupted');
   }
   await assert.rejects(verifyMediaStream(expected,expected,interrupted(),policy),/read interrupted/);
   async function* resumed(){
    yield* createReadStream(file,{end:split-1});
    yield* createReadStream(file,{start:split});
   }
   assert.deepEqual(await verifyMediaStream(expected,expected,resumed(),policy),expected);
   const source=await open(file,'r');
   try {
    const read=async ({start,end,storageVersion})=>{
     const buffer=new Uint8Array(end-start);
     const {bytesRead}=await source.read(buffer,0,buffer.length,start);
     return {start,end,total:bytes.length,storageVersion,mime,bytes:buffer.subarray(0,bytesRead)};
    };
    assert.deepEqual(await verifyMediaRanges(expected,read,policy,64*1024),expected);
    await assert.rejects(verifyMediaRanges(expected,async range=>({
     ...await read(range),storageVersion:'other-version'
    }),policy),/MEDIA_INTEGRITY_UNVERIFIED/);
   } finally {await source.close();}
   await assert.rejects(verifyMediaStream(expected,expected,createReadStream(file),
    new Map([[mime,bytes.length-1]])),/MEDIA_INTEGRITY_UNVERIFIED/);
  }
 } finally {
  await rm(dir,{recursive:true,force:true});
 }
});
