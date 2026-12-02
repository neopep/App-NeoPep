import assert from 'node:assert/strict';
import {test} from 'node:test';
import {adaptRichCopyBlocks, createProductionRetainedCopy} from '../src/production-copy-retention.mjs';

test('cross-channel adaptations require explicit album and caption choices',()=>{
 const blocks=[
  {id:'image-1',type:'image',album_id:'set',text:'Primeira'},
  {id:'image-2',type:'image',album_id:'set',text:'Segunda'},
  {id:'01432001-caption',type:'text',text:'Geral'},
  {id:'01421000-caption',type:'text',text:'Separada'}
 ];
 assert.throws(()=>adaptRichCopyBlocks(blocks),/COPY_CAPTION_APPROVAL_REQUIRED/);
 assert.throws(()=>adaptRichCopyBlocks(blocks,{foldCaptions:true}),/COPY_ALBUM_APPROVAL_REQUIRED/);
 assert.deepEqual(adaptRichCopyBlocks(blocks,{foldCaptions:true,sequentialAlbum:true}),[
  {id:'image-1',type:'image',text:'Primeira\n\nGeral',layout:'caption'},
  {id:'image-2',type:'image',text:'Segunda'},
  blocks[3]
 ]);
 assert.equal(blocks[0].album_id,'set');
 assert.throws(()=>adaptRichCopyBlocks([{id:'library',type:'document',media_path:'private'}]),/COPY_NATIVE_REFERENCE_UNAVAILABLE/);
});

test('retained copy resumes stable tickets, rechecks authority, and finalizes only complete copies',async()=>{
 const principal={id:'conn',ownerId:'owner',environment:'production',campaignAdmin:true,
  scopes:['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']};
 const request={requestId:'copy',fingerprint:'approved'};
 const media=['first','second'].map(id=>({sourceTicketId:id,source:{channel:'app'},destination:{channel:'whatsapp',requestId:id+'-target'}}));
 let failed=true, current=true, committed=0, mismatched=false;
 const writes=new Set();
 const adapter=createProductionRetainedCopy({enabled:true,authorizeCurrent:async()=>current,
  reserve:async()=>({...request,fingerprint:mismatched?'other':request.fingerprint,ownerId:principal.ownerId,connectionId:principal.id,media}),
  transfer:{async copyBoundMedia(_principal,source,_binding,destination){
   if(source==='second'&&failed)throw Error('UPLOAD_UNCERTAIN');
   writes.add(destination.requestId);
   return {storageVersion:'target-version',sha256:'target-hash'};
  }},
  finalize:async(_p,result)=>{committed++;return result;}
 });
 await assert.rejects(adapter(principal,request),/UPLOAD_UNCERTAIN/);
 assert.equal(committed,0);
 failed=false;
 assert.equal((await adapter(principal,request)).receipts.length,2);
 assert.equal(writes.size,2);
 assert.equal(committed,1);
 mismatched=true;
 await assert.rejects(adapter(principal,request),/COPY_RESERVATION_MISMATCH/);
 current=false;
 await assert.rejects(adapter(principal,request),/FORBIDDEN/);
});
