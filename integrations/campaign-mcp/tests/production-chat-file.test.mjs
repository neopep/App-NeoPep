import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {webcrypto} from 'node:crypto';
const src=readFileSync(new URL('../src/production-chat-file.mjs',import.meta.url),'utf8');
const compile=new Function("URL","crypto","AbortSignal","setTimeout","clearTimeout",src.replaceAll("export const ","const ").replaceAll("export function ","function ")+"\nreturn {createProductionChatFileUpload,productionChatFileTool};");
async function acceptance(compile,URL,crypto,AbortSignal,setTimeout,clearTimeout){
 const {createProductionChatFileUpload:make,productionChatFileTool:tool}=compile(URL,crypto,AbortSignal,setTimeout,clearTimeout);
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const eq=(a,b)=>check(JSON.stringify(a)===JSON.stringify(b),'mismatch '+JSON.stringify([a,b]));
 const rejected=async(fn,msg)=>{try{await fn()}catch(e){eq(e.message,msg);return}throw Error('expected '+msg)};
 const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
 const p={id:id(1),ownerId:id(2),environment:'production',campaignAdmin:true,expiresAt:Date.now()+60000,scopes:['campaigns:read','campaigns:drafts','campaigns:media']};
 const args={campaignId:id(3),publicationId:id(4),blockId:id(5),requestId:id(6),revision:0,mime:'image/jpeg',name:'fixture.jpg',guideVersion:'v',guideReceipt:'r',file:{download_url:'https://files.example.com/object?key=fixture',file_id:'file_fixture'}};
 let downloads=0,issues=0,uploads=0,gate=true,body=new Uint8Array([1,2,3]),state='issued',storedHash='',declared=null,redirected=false;
 const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const runtime={authorizeCurrent:async()=>gate,transfer:{status:async()=>null,issue:async(_p,v)=>{issues++;return {ticketId:v.requestId,mime:v.mime,size:v.size,state,sha256:storedHash}},upload:async(_p,id,bytes,mime)=>{uploads++;return {ticketId:id,state:'stored',sha256:await hash(bytes),mime,size:bytes.length}}}};
 const config={enabled:true,approvedOrigins:['https://files.example.com'],approvedPaths:{'https://files.example.com':['/object']},runtime,request:async(url,opts)=>{downloads++;eq(opts.redirect,'error');eq(opts.credentials,'omit');let read=0;return {ok:true,redirected,url,headers:{get:k=>k==='content-type'?'image/jpeg':declared},body:{cancel:async()=>{},getReader:()=>({read:async()=>read++?{done:true}:{done:false,value:body},cancel:async()=>{}})}}}};
 const f=make(config),receipts={verify:async(_p,v)=>v==='r'},go=(a=args,principal=p)=>f(principal,a,'v',receipts);
 const results=[];async function test(name,fn){await fn();results.push(name);}
 await test('closed feature gate and missing or wildcard origins',async()=>{eq(make({...config,enabled:false}),undefined);eq(make({...config,approvedOrigins:[]}),undefined);eq(make({...config,approvedOrigins:['https://*.example.com']}),undefined)});
 await test('native file metadata schema',async()=>{eq(tool._meta['openai/fileParams'],['file']);eq(tool.inputSchema.properties.file.required,['download_url','file_id'])});
 await test('old scope and invalid guide denied before fetch',async()=>{await rejected(()=>go(args,{...p,scopes:p.scopes.slice(0,2)}),'FORBIDDEN');await rejected(()=>go({...args,guideReceipt:'bad'}),'GUIDE_REFRESH_REQUIRED');eq(downloads,0)});
 await test('unapproved origin and disabled format denied',async()=>{await rejected(()=>go({...args,file:{...args.file,download_url:'https://other.example.com/object'}}),'FILE_SOURCE_NOT_APPROVED');await rejected(()=>go({...args,mime:'application/pdf'}),'INVALID_MEDIA');eq(downloads,0)});
 await test('the approved origin must also match an explicit path before fetching',async()=>{
  eq(make({...config,approvedPaths:undefined}),undefined);
  for(const path of ['/different','/unused/../object','/%6fbject','/object/else']){
   await rejected(()=>go({...args,file:{...args.file,download_url:'https://files.example.com'+path+'?key=fixture'}}),'FILE_SOURCE_NOT_APPROVED');
  }
  eq(downloads,0);
 });
 await test('redirect and oversize rejected before ticket',async()=>{redirected=true;await rejected(()=>go(),'FILE_UNAVAILABLE');redirected=false;declared='1048577';await rejected(()=>go(),'INVALID_MEDIA');declared=null;eq(issues,0)});
 await test('measured size uploaded without content length',async()=>{const result=await go();eq(result.size,3);eq(result.state,'stored');eq(uploads,1)});
 await test('stored retry checks actual hash',async()=>{state='stored';storedHash=await hash(body);await go();eq(uploads,1);body=new Uint8Array([3,2,1]);await rejected(()=>go(),'MEDIA_NOT_VERIFIED');eq(uploads,1)});
 await test('revoked gate prevents access',async()=>{gate=false;const before=downloads;await rejected(()=>go(),'FORBIDDEN');eq(downloads,before)});
 return results;
}
test('native file intake: nine acceptance scenarios',async()=>{if((await acceptance(compile,URL,webcrypto,AbortSignal,setTimeout,clearTimeout)).length!==9)throw Error('incomplete');});
