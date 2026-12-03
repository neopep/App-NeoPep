import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const {REQUIRED}=createRequire(import.meta.url)('../../scripts/release-check.cjs');

const [sha,environment,url,output,...captures]=process.argv.slice(2);
if(!/^[a-f0-9]{40}$/.test(sha||'')||!['production','isolated'].includes(environment)||!url||!output)
 throw Error('Uso: node run-evidence.mjs SHA production|isolated URL_HTTPS RELATORIO [ITEM=ARQUIVO ...]');
const target=new URL(url);
if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||target.pathname!=='/')
 throw Error('Informe somente a origem HTTPS.');
const report={sha,environment,origin:target.origin,at:new Date().toISOString(),checks:
 Object.fromEntries(REQUIRED.map(id=>[id,{status:'pending'}]))};
try {
 const response=await fetch(target,{redirect:'manual',signal:AbortSignal.timeout(12000)});
 report.checks.public_url_https={status:'observed',httpStatus:response.status,
  success:response.ok,shaBinding:'unverified'};
 await response.body?.cancel();
} catch {
 report.checks.public_url_https={status:'unavailable'};
}
for(const input of captures){
 const idx=input.indexOf('='), id=input.slice(0,idx);
 if(!REQUIRED.includes(id)||report.checks[id].captureSha256)throw Error('Item inválido ou duplicado.');
 const bytes=await readFile(input.slice(idx+1));
 report.checks[id]={...report.checks[id],captureSha256:createHash('sha256').update(bytes).digest('hex'),
  review:'required'};
}
await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log('Relatório gravado. Capturas indexadas para revisão, sem aprovação automática.');
