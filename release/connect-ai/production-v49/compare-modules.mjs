// Compare a local module tree with the verified Production manifest.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const directory = process.argv[2];
if (!directory) throw Error('Informe o diretório dos módulos do Worker.');
const {id,modules} = JSON.parse(await readFile(new URL('./modules.sha256.json', import.meta.url), 'utf8'));
const matches = [];
const changed = [];
const missing = [];
for (const {name,sha256} of modules) {
 const bytes = await readFile(resolve(directory,name)).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
 });
 if (bytes === null) missing.push(name);
 else if (createHash('sha256').update(bytes).digest('hex') === sha256) matches.push(name);
 else changed.push(name);
}
console.log(JSON.stringify({id,matches,changed,missing},null,2));
if (changed.length || missing.length) process.exitCode = 1;
