// Provision two synthetic objects and a destination pin in disposable Storage first.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const origin=new URL(process.env.NEO_STORAGE_FIXTURE_ORIGIN);
assert.equal(origin.protocol,'http:');
assert.equal(origin.hostname,'127.0.0.1');
assert.ok(origin.port&&origin.href===origin.origin+'/');
const key=process.env.NEO_STORAGE_FIXTURE_KEY;
assert.ok(key,'Use somente uma credencial descartável local.');
const bucket='neo-campaign-images';
const folder='00000000-0000-4000-8000-000000000001';
const path=n=>folder+'/00000000-0000-4000-8000-00000000000'+n+'.jpg';
const [source,target,moved]=[2,3,4].map(path);
const call=(route,options={})=>fetch(origin.origin+'/storage/v1/object/'+route,{
 redirect:'error',signal:AbortSignal.timeout(10000),...options,
 headers:{apikey:key,Authorization:'Bearer '+key,...options.headers}
});
const json=(method,value)=>({method,body:JSON.stringify(value),headers:{'Content-Type':'application/json'}});
const remove=name=>call(bucket,json('DELETE',{prefixes:[name]}));
const get=name=>call('authenticated/'+bucket+'/'+name);
const fixture=await readFile(new URL('../../../../tests/fixtures/campaign-synthetic/fixture.jpg',import.meta.url));
const sha=bytes=>createHash('sha256').update(Buffer.from(bytes)).digest('hex');
const expected=sha(fixture);
const replacement=await readFile(new URL('../../../../tests/fixtures/campaign-synthetic/replacement.jpg',import.meta.url));
assert.notEqual(sha(replacement),expected);
async function verify(name){
 const response=await get(name);
 assert.equal(response.status,200);
 assert.equal(sha(await response.arrayBuffer()),expected);
}
await verify(source);
await verify(target);
assert.ok((await remove(source)).ok);
assert.ok([400,404].includes((await get(source)).status));
await verify(target);
for(const [label,mutate] of [
 ['exclusão',()=>remove(target)],
 ['substituição',()=>call(bucket+'/'+target,{method:'PUT',body:replacement,headers:{'Content-Type':'image/jpeg'}})],
 ['movimentação',()=>call('move',json('POST',{bucketId:bucket,sourceKey:target,destinationKey:moved}))]
]){
 assert.ok(!(await mutate()).ok,'Mutação deveria ser recusada: '+label);
 await verify(target);
}
console.log('API Storage: SHA-256 preservado após remoção da origem e mutações rejeitadas.');
