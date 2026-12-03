import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {convertCampaignImage} from '../image-to-jpeg.mjs';

const executable=process.env.NEO_IMAGE_MAGICK;
test('rejeita formato desconhecido e limites inválidos antes de executar',async()=>{
 await assert.rejects(convertCampaignImage(Buffer.alloc(32),{executable:'/unused'}),/IMAGE_FORMAT_UNSUPPORTED/);
 await assert.rejects(convertCampaignImage(Buffer.alloc(32),{executable:'/unused',maxEdge:3000}),/IMAGE_INPUT_INVALID/);
});
test('converte PNG e WebP reais preservando proporção, com saída limitada',{skip:!executable},async()=>{
 const run=(args,input)=>{
  const result=spawnSync(executable,args,{input,timeout:5000});
  assert.equal(result.status,0,result.stderr.toString());
  return result.stdout;
 };
 for(const format of ['PNG','WEBP']){
  const bytes=run(['-size','48x24','xc:none','-fill','blue','-draw','rectangle 0,0 20,20',format+':-']);
  const jpg=await convertCampaignImage(bytes,{executable,maxEdge:24});
  assert.equal(run(['identify','-format','%m %wx%h','JPEG:-'],jpg).toString(),'JPEG 24x12');
  await assert.rejects(convertCampaignImage(bytes,{executable,maxBytes:1}),/IMAGE_OUTPUT_TOO_LARGE/);
 }
});
