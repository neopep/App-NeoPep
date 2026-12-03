import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

test('bridge mantém framing JSON e heartbeat após receber linha inválida', {timeout:5000}, async t=>{
 const script=fileURLToPath(new URL('../windows-bridge.mjs',import.meta.url));
 const child=spawn(process.execPath,[script],{stdio:['pipe','pipe','pipe']});
 t.after(()=>{if(child.exitCode===null)child.kill();});
 let stdout='';
 child.stdout.setEncoding('utf8');
 child.stdout.on('data',chunk=>{stdout+=chunk;});
 child.stdin.write('linha incompleta\n{"action":"ping"}\n');
 child.stdin.end('{"action":"ping"}\n');
 const [code]=await once(child,'close');
 assert.equal(code,0);
 assert.deepEqual(stdout.trim().split('\n').map(JSON.parse),[
  {type:'pong',value:null},{type:'pong',value:null}
 ]);
});
