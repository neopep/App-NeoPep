import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const [baseline,observed]=await Promise.all(process.argv.slice(2,4).map(async path=>JSON.parse(await readFile(path,'utf8'))));
assert.ok(baseline&&observed,'Informe baseline revisada e inventário observado em JSON.');
const signatures=new Set(baseline.functions.map(row=>row.signature));
assert.ok(signatures.size>=9&&signatures.size===baseline.functions.length,'Baseline incompleta ou duplicada.');
const rows=new Map(observed.functions.map(row=>[row.signature,row]));
assert.equal(rows.size,observed.functions.length,'Inventário contém duplicatas.');
for(const row of baseline.functions){
 assert.match(row.fingerprint,/^[a-f0-9]{32}$/);
 const actual=rows.get(row.signature);
 assert.ok(actual?.present,row.signature);
 for(const field of ['fingerprint','mentions_0237','mentions_0238','mentions_album'])
  assert.equal(actual[field],row[field],row.signature+' '+field);
}
assert.deepEqual([...rows.keys()].sort(),[...signatures].sort(),'Inventário mudou.');
for(const key of ['mediaOriginals','album']){
 assert.equal(typeof baseline.gates[key],'boolean');
 assert.equal(observed.gates[key],baseline.gates[key],key);
}
console.log('Fingerprints e estados observados coincidem com a baseline revisada.');
