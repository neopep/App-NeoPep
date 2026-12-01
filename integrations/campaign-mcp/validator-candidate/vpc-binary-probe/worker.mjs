// Development-only binary probe; never deploy this Worker.
import {createMediaValidator} from '../../src/media-validator.mjs';
const limits={'image/jpeg':1048576,'application/pdf':5242880,'video/mp4':5242880};
const out=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.pathname==='/ready'&&!url.search&&req.method==='GET')return out({ready:'neo-vpc-binary-probe-v2'});
 if(url.pathname!=='/probe'||url.search||req.method!=='POST')return out({ok:false},403);
 const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization')||'')?.[1];
 const mime=req.headers.get('content-type'),size=Number(req.headers.get('content-length'));
 if(!token||!Object.hasOwn(limits,mime)||!Number.isSafeInteger(size)||size<1||size>limits[mime]||!req.body)return out({ok:false},400);
 let upstream=null;
 try{
  const bytes=new Uint8Array(size),reader=req.body.getReader();let off=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(off+value.length>size)return out({ok:false},413);bytes.set(value,off);off+=value.length;}}
  finally{void reader.cancel().catch(()=>{});}
  if(off!==size)return out({ok:false},400);
  const validate=createMediaValidator({fetch:async r=>{const destination=new URL(r.url);destination.port='8791';const res=await env.PRIVATE_VALIDATOR.fetch(new Request(destination,r));upstream=res.status;return res;}},token);
  const ok=await validate({environment:'test',mime,size},bytes);
  return out({ok,upstream});
 }catch{return out({ok:false,upstream},502);}
}};
