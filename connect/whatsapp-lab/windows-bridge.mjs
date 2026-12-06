// Protocolo privado por pipes herdados. Nenhuma porta HTTP é aberta.
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {createBaileysProvider,validCampaignFile,CAMPAIGN_FILE_MAX} from './whatsapp-provider.mjs';

export function createBridge({emit,providerFactory=createBaileysProvider,renderQr}){
 let current,generation=0,qrVersion=0,state='desconectado',checking=false,sending=false,closed=false;
 // Refuse replay of original-file request IDs during the runtime session, including uncertain sends.
 const fileAttempts=new Set(),tracked=new Map(),earlyReceipts=new Map();
 const output=(type,value)=>{if(!closed)emit({type,value});};
 function update(next){state=next;++qrVersion;output('state',next);}
 const receiptKey=r=>r.group_jid+':'+r.message_id;
 function remember(map,key,value){if(map.size>=4096&&!map.has(key))map.delete(map.keys().next().value);map.set(key,value);}
 function reportReceipt(r){
  if(!r||!['server_ack','delivery_ack','send_error'].includes(r.status)||typeof r.message_id!=='string'||!r.message_id||r.message_id.length>160||!/^[0-9-]{1,64}@g\.us$/.test(r.group_jid||''))return;
  const safe={group_jid:r.group_jid,message_id:r.message_id,status:r.status,...(r.status==='send_error'?{error_code:/^[0-9]{1,5}$/.test(r.error_code||'')?r.error_code:'unknown'}:{})},key=receiptKey(safe),entry=tracked.get(key);
  if(entry&&Date.now()-entry.at<86400000){
   if(entry.status==='delivery_ack'||entry.status===safe.status||(entry.status==='send_error'&&safe.status==='server_ack'))return;
   entry.status=safe.status;output('delivery_receipt',safe);
  }else if(sending){
   const old=earlyReceipts.get(key);if(old?.receipt.status==='delivery_ack'||(old?.receipt.status==='send_error'&&safe.status==='server_ack'))return;
   remember(earlyReceipts,key,{receipt:safe,at:Date.now()});
  }
 }
 return {
  async receive(message){
   if(closed)return;
   try{
    if(message.action==='ping'){output('pong',null);return;}
    if(message.action==='connect'){
     const revision=++generation;tracked.clear();earlyReceipts.clear();
     await current?.close();current=null;update('conectando');
     const candidate=await providerFactory({
      serialized:typeof message.vault==='string'?message.vault:null,
      onCredentials:value=>{if(revision===generation)output('vault',value);},
      onReceipt:value=>{if(revision===generation)reportReceipt(value);},
      onState:value=>{
       if(revision!==generation)return;
       update(value);
       if(value==='conectado'){
        const account=current?.account?.();
        output('account',{name:String(account?.name??'').slice(0,120),
         number:/^[0-9]{6,15}$/.test(account?.number??'')?account.number:''});
       }
      },
      onQr:async raw=>{
       const version=++qrVersion;
       const renderer=renderQr||(async value=>{
        const {default:qr}=await import('qrcode');
        return (await qr.toBuffer(value,{type:'png',width:264,margin:2})).toString('base64');
       });
       const image=await renderer(raw);
       if(revision===generation&&version===qrVersion&&state!=='conectado'){
        state='aguardando_qr';output('state',state);output('qr',image);
       }
      }
     });
     if(closed||revision!==generation){await candidate.close();return;}
     current=candidate;await current.start();
    }else if(message.action==='groups'||message.action==='refresh_groups'){
     const remote=message.action==='refresh_groups';
     const request=message.request_id;
     if(remote&&!/^[a-f0-9-]{36}$/i.test(request||''))return;
     if(state!=='conectado'||!current||checking||sending){
      if(remote)output('groups_refresh_result',{request_id:request,rows:null});
      return;
     }
     checking=true;
     if(!remote)output('groups_loading',null);
     const revision=generation;
     try{
      const rows=await current.listGroups();
      const safe=rows.filter(row=>/^[0-9-]+@g\.us$/.test(row?.id))
       .map(row=>({id:row.id,name:String(row.name||'Sem nome').slice(0,120),members:Number.isSafeInteger(row.members)&&row.members>=0?row.members:null,
        addressing_mode:['pn','lid'].includes(row.addressing_mode)?row.addressing_mode:'unknown',
        role:['admin','superadmin','member'].includes(row.role)?row.role:'unknown',
        posting:['admins','all'].includes(row.posting)?row.posting:'unknown',
        settings:['admins','all'].includes(row.settings)?row.settings:'unknown'}));
      if(revision===generation&&state==='conectado'){
       if(remote)output('groups_refresh_result',{request_id:request,rows:safe});
       else output('groups',safe);
      }
     }catch{
      if(remote)output('groups_refresh_result',{request_id:request,rows:null});
      else output('error','grupos_indisponiveis');
     }finally{checking=false;}
    }else if(message.action==='send_album'){
     const requestId=message.request_id,jid=message.group_jid;
     if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId))return;
     const reject=reason=>output('send_result',{request_id:requestId,status:'rejected',reason});
     if(sending||checking||state!=='conectado'||!current)return reject('Envio indisponível.');
     if(typeof jid!=='string'||!/^[0-9-]{1,64}@g\.us$/.test(jid)||message.track_delivery!==true||
       typeof current.sendAlbum!=='function'||!Array.isArray(message.items)||message.items.length<2||message.items.length>4)return reject('Álbum inválido.');
     const items=[];
     for(const item of message.items){
      const raw=item?.image;
      if(typeof item?.text!=='string'||item.text.length>1000||typeof raw!=='string'||raw.length>1398104||raw.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw))return reject('Foto ou legenda inválida.');
      const bytes=Buffer.from(raw,'base64');
      if(bytes.toString('base64')!==raw||bytes.length<4||bytes.length>1048576||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return reject('Foto inválida.');
      items.push({image:bytes,text:item.text});
     }
     if(fileAttempts.has(requestId)||fileAttempts.size>=4096){
      output('send_result',{request_id:requestId,status:'uncertain',reason:'Solicitação já processada. Confira o histórico.'});return;
     }
     fileAttempts.add(requestId);sending=true;
     const revision=generation,provider=current;
     try{
      const result=await provider.sendAlbum(jid,items);
      const validId=id=>typeof id==='string'&&id.length>0&&id.length<=160;
      const parent=validId(result?.messageId)?result.messageId:null,media=[];
      if(parent&&Array.isArray(result?.media))for(const item of result.media.slice(0,items.length)){
       if(item?.index!==media.length||!validId(item.messageId)||item.messageId===parent||media.some(x=>x.messageId===item.messageId))break;
       media.push({index:item.index,messageId:item.messageId});
      }
      const accepted=revision===generation&&state==='conectado'&&result?.complete===true&&parent&&media.length===items.length&&result.media.length===items.length;
      output('send_result',{request_id:requestId,status:accepted?'accepted':'uncertain',message_id:parent||'',album_receipt:{message_id:parent,media}});
      if(revision===generation)for(const item of media){
       const key=receiptKey({group_jid:jid,message_id:item.messageId});
       remember(tracked,key,{at:Date.now(),status:null});
       const early=earlyReceipts.get(key);earlyReceipts.delete(key);
       if(early&&Date.now()-early.at<120000)reportReceipt(early.receipt);
      }
     }catch{
      output('send_result',{request_id:requestId,status:'uncertain',reason:'Álbum sem confirmação. Não reenviar automaticamente.'});
     }finally{sending=false;}
    }else if((message.action==='send_text'||message.action==='send_image'||message.action==='send_file')){
     const requestId=typeof message.request_id==='string'&&/^[a-f0-9-]{36}$/i.test(message.request_id)?message.request_id:null;
     if(!requestId)return;
     if(sending||state!=='conectado'||!current){
      output('send_result',{request_id:requestId,status:'rejected',reason:'Envio indisponível ou em andamento.'});return;
     }
     const jid=message.group_jid,text=message.text;
     const isImage=message.action==='send_image';
     const isFile=message.action==='send_file';
     const base64=message.image;
     let image;
     if(isImage&&typeof base64==='string'&&base64.length<=Math.ceil((5*1024*1024)/3)*4&&base64.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(base64)){
      const bytes=Buffer.from(base64,'base64');
      if(bytes.toString('base64')===base64&&bytes.length>=4&&bytes.length<=5*1024*1024&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217)image=bytes;
     }
     let file;
     if(isFile&&typeof message.file==='string'&&message.file.length<=Math.ceil(CAMPAIGN_FILE_MAX/3)*4&&message.file.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(message.file)){
      const bytes=Buffer.from(message.file,'base64');
      if(bytes.toString('base64')===message.file&&validCampaignFile(bytes,message.mime,message.name))file=bytes;
     }
     if(typeof jid!=='string'||!/^[0-9-]{1,64}@g\.us$/.test(jid)
       ||typeof text!=='string'||text.length>2000||(isImage?!image:isFile?(!file||text.length>1000||typeof current.sendFile!=='function'):!text.trim())){
      output('send_result',{request_id:requestId,status:'rejected',reason:'Grupo ou texto inválido.'});return;
     }
     if(isFile&&(fileAttempts.has(requestId)||fileAttempts.size>=4096)){
      output('send_result',{request_id:requestId,status:'uncertain',reason:'Solicitação já processada ou limite da sessão. Confira o histórico antes de continuar.'});return;
     }
     if(isFile)fileAttempts.add(requestId);
     sending=true;const revision=generation,provider=current;
     try{
      const receipt=isImage?await provider.sendImage(jid,text,image):isFile?await provider.sendFile(jid,text,file,message.mime,message.name):await provider.sendText(jid,text);
      const confirmed=revision===generation&&state==='conectado';
      const status=confirmed&&receipt?.state==='refused'?'rejected':confirmed&&receipt?.messageId?'accepted':'uncertain';
      output('send_result',{request_id:requestId,status,
       message_id:String(receipt?.messageId??'').slice(0,160)});
      if(message.track_delivery===true&&revision===generation&&state==='conectado'&&receipt?.messageId){
       const key=receiptKey({group_jid:jid,message_id:receipt.messageId});
       remember(tracked,key,{at:Date.now(),status:null});
       const early=earlyReceipts.get(key);earlyReceipts.delete(key);
       if(early&&Date.now()-early.at<120000)reportReceipt(early.receipt);
      }
     }catch{
      output('send_result',{request_id:requestId,status:'uncertain',reason:'O envio não pôde ser confirmado. Confira no WhatsApp antes de tentar novamente.'});
     }finally{sending=false;}
    }else if(message.action==='disconnect'){
     ++generation;tracked.clear();earlyReceipts.clear();const previous=current;current=null;update('desconectando');output('vault',null);
     const revoked=previous?await previous.forget():false;
     update(revoked?'desconectado':'limpeza_local');
    }
   }catch{
    output('error',message.action==='groups'?'grupos_indisponiveis':'operacao_indisponivel');
    if(message.action!=='groups')update('erro');
   }
  },
  async close(){closed=true;++generation;await current?.close();}
 };
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const bridge=createBridge({emit:message=>process.stdout.write(JSON.stringify(message)+'\n')});
 const lines=createInterface({input:process.stdin,terminal:false});
 const stop=async()=>{try{await bridge.close()}finally{process.exit(0)}};
 lines.on('close',()=>{void stop()});
 process.on('uncaughtException',()=>{void stop()});
 process.on('unhandledRejection',()=>{void stop()});
 let pending=Promise.resolve();
 lines.on('line',line=>{
  if(line.length>Math.ceil(CAMPAIGN_FILE_MAX/3)*4+16384)return;
  let message;try{message=JSON.parse(line);}catch{return;}
  if(message?.action==='ping'){void bridge.receive(message);return;}
  pending=pending.then(()=>bridge.receive(message)).catch(()=>{});
 });
}
