// Isolated runtime integration fixture: mock transfer/HTTP boundary, no real network.
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createProductionNativeRetainedCopy} from '../src/production-copy-retention.mjs';
const source=readFileSync(new URL('../src/production-media-runtime.mjs',import.meta.url),'utf8');
const code=source.replace("import {createPrivateMediaTransfer} from './media-validator.mjs';\n","").replace("import {createProductionMediaHttp} from './production-media-http.mjs';\n","").replace("import {createProductionNativeRetainedCopy} from './production-copy-retention.mjs';\n","").replaceAll("export function ","function ").replaceAll("export async function ","async function ");
const compile=new Function("createPrivateMediaTransfer","createProductionMediaHttp","createProductionNativeRetainedCopy",code+"\nreturn {createProductionMediaRuntime,productionMediaTicketTools,dispatchProductionMediaTicket};");
async function acceptance(compile){
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const eq=(a,b)=>check(JSON.stringify(a)===JSON.stringify(b),JSON.stringify([a,b]));
 const rejected=async(fn,message)=>{try{await fn();}catch(e){eq(e.message,message);return;}throw Error("expected "+message)};
 let hooks,reads=0,issues=0,lookups=0,gate=true,token=true;
 const id='00000000-0000-0000-0000-000000000001',ownerId='00000000-0000-0000-0000-000000000002',scope=['campaigns:read','campaigns:drafts','campaigns:media'];
 const p={id,ownerId,environment:'production',campaignAdmin:true,expiresAt:Date.now()+60000,scopes:scope};
 const profile={name:'production',resource:'https://connect.neopep.com.br/mcp'};
 let conn={id,ownerId,environment:'production',resource:profile.resource,expiresAt:Date.now()+60000,scopes:scope};
 let v={ownerId,data:{id,scopes:scope}};
 const {createProductionMediaRuntime:make,productionMediaTicketTools:catalog,dispatchProductionMediaTicket:dispatch}=compile(options=>{hooks=options;return {issue:async(p,args)=>{issues++;check(await options.authorizeCurrent(p),"unauthorized");return args},status:async(p,id)=>{lookups++;check(await options.authorizeCurrent(p),"unauthorized");return {ticketId:id}}};},options=>options,createProductionNativeRetainedCopy);
 const config={profile,env:{NEO_CONNECT_AI_PRODUCTION_ORIGINALS:'0'},enabled:true,call:async(path)=>{if(path==='environment/media')return gate;if(path==='connection/read'){reads++;return conn;}if(path==='session/read')return token?'fixture':null;throw Error('unknown path')},verify:async()=>v,authorize:async()=>p,request:()=>{throw Error('unexpected network')}};
 const results=[];
 async function test(name,fn){await fn();results.push(name)}
 await test('gate closed / test environment',async()=>{eq(make({...config,enabled:false}),undefined);eq(make({...config,profile:{name:'test'}}),undefined)});
 const runtime=make(config);
 await test('valid media connection rechecked on every operation',async()=>{eq(await hooks.authorizeCurrent(p),true);eq(await hooks.authorizeCurrent(p),true);eq(reads,2)});
 await test('old scope and expired token rejected',async()=>{eq(await hooks.authorizeCurrent({...p,scopes:scope.slice(0,2)}),false);eq(await hooks.authorizeCurrent({...p,expiresAt:0}),false)});
 await test('revocation, wrong owner and wrong session denied',async()=>{conn={...conn,revokedAt:Date.now()};eq(await hooks.authorizeCurrent(p),false);delete conn.revokedAt;conn.ownerId=id;eq(await hooks.authorizeCurrent(p),false);conn.ownerId=ownerId;token=false;eq(await hooks.authorizeCurrent(p),false);token=true;v.data.scopes=scope.slice(0,2);eq(await hooks.authorizeCurrent(p),false);v.data.scopes=scope});
 await test('database gate off denies even valid token',async()=>{gate=false;eq(await hooks.authorizeCurrent(p),false);gate=true});
 await test('catalog JPEG default and originals explicit',async()=>{eq(catalog()[0].inputSchema.properties.mime.enum,['image/jpeg']);eq(catalog(true)[0].inputSchema.properties.mime.enum,['image/jpeg','application/pdf','video/mp4'])});
 const args={channel:'whatsapp',campaignId:id,publicationId:id,blockId:id,requestId:id,revision:0,mime:'image/jpeg',size:3,name:'fixture.jpg',guideVersion:'v',guideReceipt:'r'};
 const receipts={verify:async(_p,r)=>r==='r'};
 await test('ticket requires explicit scope, exact keys and current guide',async()=>{await rejected(()=>dispatch(runtime,{...p,scopes:scope.slice(0,2)},'create_upload_ticket',args,'v',receipts),'FORBIDDEN');await rejected(()=>dispatch(runtime,p,'create_upload_ticket',{...args,extra:true},'v',receipts),'INVALID_MEDIA');await rejected(()=>dispatch(runtime,p,'create_upload_ticket',{...args,guideReceipt:'x'},'v',receipts),'GUIDE_REFRESH_REQUIRED');eq(issues,0)});
 await test('authorized issue and status use existing transfer',async()=>{const result=await dispatch(runtime,p,'create_upload_ticket',args,'v',receipts);check(!('guideReceipt'in result)&&!('guideVersion'in result),'guide leaked');eq(await dispatch(runtime,p,'get_upload_ticket',{ticketId:id},'v',receipts),{ticketId:id});eq([issues,lookups],[1,1])});
 return results;
}
test('Production media runtime: eight isolated acceptance scenarios',async()=>{const results=await acceptance(compile);if(results.length!==8)throw Error('incomplete test');});
