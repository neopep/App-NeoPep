import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createBaileysProvider} from './whatsapp-provider.mjs';
import {createBridge} from './windows-bridge.mjs';

const jpeg=Buffer.from([255,216,255,217]);
const jid='123@g.us';
const req='11111111-1111-4111-8111-111111111111';
const items=[{image:jpeg,text:'primeira'},{image:jpeg,text:'última\n\ngeral'}];
async function provider(fail){
 const sent=[],ev=new EventEmitter();
 const socket={ev,groupFetchAllParticipating:async()=>({[jid]:{id:jid}}),sendMessage:async(to,payload)=>{
  sent.push({to,payload});if(sent.length===fail)throw Error('uncertain');
  return {key:{id:'msg'+sent.length,remoteJid:jid,fromMe:true}};
 },end(){}};
 const p=await createBaileysProvider({onState(){},onQr(){}},{load:async()=>[{default:()=>socket,initAuthCreds:()=>({registered:true}),DisconnectReason:{}},{default:()=>({})}]});
 p.start();ev.emit('connection.update',{connection:'open'});return {p,sent};
}
test('native parent, ordered child captions and complete receipt',async()=>{
 const {p,sent}=await provider();const r=await p.sendAlbum(jid,items);
 assert.deepEqual(sent[0].payload,{album:{expectedImageCount:2,expectedVideoCount:0}});
 assert.deepEqual(sent.slice(1).map(x=>x.payload.caption),items.map(x=>x.text));
 assert.equal(sent[1].payload.albumParentKey.id,'msg1');assert.equal(sent[2].payload.albumParentKey.id,'msg1');
 assert.deepEqual(r,{messageId:'msg1',media:[{index:0,messageId:'msg2'},{index:1,messageId:'msg3'}],complete:true});p.close();
});
test('partial album is uncertain, known prefix retained',async()=>{
 const {p,sent}=await provider(3);const r=await p.sendAlbum(jid,items);
 assert.deepEqual(r,{messageId:'msg1',media:[{index:0,messageId:'msg2'}],complete:false});assert.equal(sent.length,3);p.close();
});
test('bridge correlates child receipts and blocks replay',async()=>{
 const out=[];let calls=0;const bridge=createBridge({emit:x=>out.push(x),providerFactory:async opts=>({
 start(){opts.onState('conectado')},close(){},async sendAlbum(){calls++;opts.onReceipt({group_jid:jid,message_id:'child1',status:'delivery_ack'});return {messageId:'parent',media:[{index:0,messageId:'child1'},{index:1,messageId:'child2'}],complete:true}}
 })});
 await bridge.receive({action:'connect'});const cmd={action:'send_album',request_id:req,group_jid:jid,track_delivery:true,items:items.map(x=>({...x,image:x.image.toString('base64')}))};
 await bridge.receive(cmd);await bridge.receive(cmd);
 assert.equal(calls,1);assert.equal(out.filter(x=>x.type==='send_result')[0].value.status,'accepted');assert.equal(out.filter(x=>x.type==='send_result')[1].value.status,'uncertain');
 assert.equal(out.filter(x=>x.type==='delivery_receipt')[0].value.message_id,'child1');await bridge.close();
});

test('5 MiB single JPEG reaches the mocked provider, while overflow and larger album items are refused',async()=>{
 const out=[],{p,sent}=await provider();
 const bridge=createBridge({emit:x=>out.push(x),providerFactory:async opts=>({
  start(){opts.onState('conectado');},close(){},sendImage:p.sendImage,sendAlbum:p.sendAlbum
 })});
 const jpegBytes=size=>{const bytes=Buffer.alloc(size);bytes.set([255,216,255]);bytes.set([255,217],size-2);return bytes.toString('base64');};
 const max=5*1024*1024, image=jpegBytes(max);
 const command={action:'send_image',request_id:req,group_jid:jid,text:'legenda',image};
 await bridge.receive({action:'connect'});
 await bridge.receive(command);
 await bridge.receive({...command,request_id:req.replace(/1$/,'2'),image:jpegBytes(max+1)});
 await bridge.receive({...command,request_id:req.replace(/1$/,'3'),action:'send_album',items:[{image,text:'primeira'},{image,text:'segunda'}]});
 assert.equal(sent.length,1);
 assert.equal(sent[0].payload.image.length,max);
 assert.equal(sent[0].payload.caption,'legenda');
 assert.deepEqual(out.filter(x=>x.type==='send_result').map(x=>x.value.status),['accepted','rejected','rejected']);
 await bridge.close();p.close();
});
