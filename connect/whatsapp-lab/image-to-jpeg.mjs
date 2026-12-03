// Local opt-in adapter. The caller supplies a trusted ImageMagick executable.
import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';

const MiB=1024*1024;
const limits=['-limit','memory','128MiB','-limit','map','0','-limit','disk','0',
 '-limit','thread','1','-limit','width','8192','-limit','height','8192','-limit','list-length','2'];
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
const latin=(bytes,start,end)=>bytes.toString('latin1',start,end);

function inputFormat(bytes){
 if(bytes.subarray(0,8).equals(pngSignature))return 'PNG';
 if(latin(bytes,0,4)==='RIFF'&&latin(bytes,8,12)==='WEBP')return 'WEBP';
 throw Error('IMAGE_FORMAT_UNSUPPORTED');
}

let converting=false;
export async function convertCampaignImage(bytes,{executable,quality=88,maxEdge=2048,maxBytes=MiB}={}){
 if(!Buffer.isBuffer(bytes)||bytes.length<16||bytes.length>12*MiB||
  typeof executable!=='string'||!isAbsolute(executable)||
  !Number.isSafeInteger(quality)||quality<70||quality>95||
  !Number.isSafeInteger(maxEdge)||maxEdge<1||maxEdge>2048||
  !Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>MiB)throw Error('IMAGE_INPUT_INVALID');
 if(converting)throw Error('IMAGE_CONVERTER_BUSY');
 const format=inputFormat(bytes);
 // Explicit coder prevents format autodetection and treats input strictly as bytes.
 const input=format+':-';
 const source=Buffer.from(bytes);
 const run=(args,maxBuffer)=>new Promise((resolve,reject)=>{
  const child=execFile(executable,args,{encoding:'buffer',timeout:12000,maxBuffer,windowsHide:true},
   (error,output)=>error?reject(Error('IMAGE_CONVERSION_FAILED')):resolve(output));
  child.stdin.on('error',()=>{});
  child.stdin.end(source);
 });
 converting=true;
 try{
  const info=(await run(['identify',...limits,'-ping','-format','%w %h\\n',input],1024)).toString().trim();
  if(!/^\d+ \d+$/.test(info))throw Error('IMAGE_DIMENSIONS_INVALID');
  const [width,height]=info.split(' ').map(Number);
  if(width<1||height<1||width>8192||height>8192||width*height>16000000)throw Error('IMAGE_DIMENSIONS_INVALID');
  const jpeg=await run([...limits,input,'-auto-orient','-resize',maxEdge+'x'+maxEdge+'>',
   '-background','white','-alpha','remove','-alpha','off','-strip','-quality',String(quality),'JPEG:-'],2*MiB);
  if(jpeg.length>maxBytes)throw Error('IMAGE_OUTPUT_TOO_LARGE');
  if(jpeg[0]!==255||jpeg[1]!==216||jpeg.at(-2)!==255||jpeg.at(-1)!==217)throw Error('IMAGE_CONVERSION_FAILED');
  return jpeg;
 }finally{converting=false;}
}
