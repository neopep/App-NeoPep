import {readFileSync} from 'node:fs';
import {crc32} from 'node:zlib';
import {convertCampaignImage} from '../../../connect/whatsapp-lab/image-to-jpeg.mjs';

const maxInput=12*1024*1024;
const mime=process.argv[2];
const allowed={ 'image/png':'PNG','image/webp':'WEBP' };

function checkContainer(data,format){
 if(format==='PNG'){
  if(!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error();
  for(let at=8;at+12<=data.length;){
   const size=data.readUInt32BE(at),kind=data.toString('ascii',at+4,at+8);
   const end=at+12+size;
   if(end>data.length||['acTL','fcTL','fdAT'].includes(kind)||
    crc32(data.subarray(at+4,end-4))!==data.readUInt32BE(end-4))throw Error();
   if(kind==='IEND'&&size===0&&end===data.length)return;
   at=end;
  }
 }else if(format==='WEBP'){
  if(data.length<12||data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP'||
   data.readUInt32LE(4)!==data.length-8)throw Error();
  let at=12,frames=0;
  for(;at+8<=data.length;){
   const kind=data.toString('ascii',at,at+4),size=data.readUInt32LE(at+4);
   if(['ANIM','ANMF'].includes(kind)||(kind==='VP8X'&&(data[at+8]&2)))throw Error();
   if(kind==='VP8 '||kind==='VP8L')frames++;
   at+=8+size+(size&1);
  }
  if(at===data.length&&frames===1)return;
 }
 throw Error();
}

function requireResourceLimits(){
 const read=file=>readFileSync('/sys/fs/cgroup/'+file,'utf8').trim();
 const positive=value=>/^\d+$/.test(value)&&Number.isSafeInteger(Number(value))&&Number(value)>0;
 const memory=read('memory.max'),pids=read('pids.max'),swap=read('memory.swap.max');
 const [cpu,period]=read('cpu.max').split(/\s+/);
 if(process.getuid?.()!==65532||!positive(memory)||Number(memory)>256*1024*1024||
  !positive(pids)||Number(pids)>32||swap!=='0'||
  !positive(cpu)||!positive(period)||Number(cpu)>Number(period))throw Error();
}

try{
 if(process.env.NEO_REQUIRE_CGROUP_LIMITS==='1')requireResourceLimits();
 if(!Object.hasOwn(allowed,mime))throw Error();
 const chunks=[];
 let size=0;
 for await(const chunk of process.stdin){
  size+=chunk.length;
  if(size>maxInput)throw Error();
  chunks.push(chunk);
 }
 const image=Buffer.concat(chunks,size);
 checkContainer(image,allowed[mime]);
 const jpeg=await convertCampaignImage(image,{executable:process.env.NEO_MAGICK_EXECUTABLE||'/usr/bin/magick'});
 process.stdout.write(jpeg);
}catch{
 process.exitCode=1;
}
