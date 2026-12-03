'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const source=readFileSync('connect/windows/WhatsApp.cs','utf8');
const profile=readFileSync('connect/windows/ConnectProfile.cs','utf8');

test('diagnóstico diferencia leitura DPAPI, credencial e processamento de eventos sem apagar cofre',()=>{
 assert.match(source,/string phase="LEITURA";[\s\S]*?string existing=OpenVault\(\);[\s\S]*?phase="INICIALIZACAO"/);
 assert.match(source,/string phase="IPC-CONTEUDO";[\s\S]*?phase="CREDENCIAL";/);
 assert.match(source,/phase="ESTADO";/);
 assert.match(source,/phase="GRUPOS";/);
 assert.match(source,/RecordSafeDiagnostic\(phase,error\)/);
 assert.match(source,/ShowSafeFailure\(code\)/);
 assert.match(source,/O diagnóstico não apaga o cofre/);
 assert.doesNotMatch(source,/error\.Message|error\.StackTrace|error\.ToString\(\)/);
});

test('diagnóstico armazena apenas fase e classe controladas, sem conteúdo da sessão',()=>{
 const fn=source.split('static string SafeDiagnosticKind(Exception error)')[1].split('    DateTime? groupReadAt;')[0];
 assert.match(fn,/error is CryptographicException/);
 assert.match(fn,/error is UnauthorizedAccessException/);
 assert.match(fn,/error is IOException/);
 assert.match(fn,/DateTime\.UtcNow\.ToString\("u"\)\+" "\+code/);
 assert.match(fn,/whatsapp-diagnostico\.log/);
 assert.doesNotMatch(fn,/json\.Serialize|localVault|vault\+|group_jid|sendStatus|File\.Delete|WriteVault\(/);
});

test('cofres isolados; envio manual oficial bloqueado, mas heartbeat seguro permitido',()=>{
 assert.match(profile,/IsProduction\?Path\.Combine\(InstallFolder,"profiles","production"\):InstallFolder/);
 assert.match(profile,/IsProduction\?Encoding\.UTF8\.GetBytes\("NeoPepConnect\/production\/v1"\):null/);
 assert.match(source,/if\(environment\.IsProduction\)sendStatus\.Text="Produção: envio manual bloqueado/);
 assert.match(source,/!environment\.IsProduction&&ready&&!sendingText/);
 assert.match(source,/if\(environment\.IsProduction\|\|!ready/);
 assert.match(source,/get \{ return !closing&&!forgetting&&ready/);
});



test('envelope inválido é isolado e não reinicia o processo nem altera o cofre',()=>{
 const ipc=source.split('void NoteInvalidEnvelope()')[1].split('string phase="IPC-CONTEUDO"')[0];
 assert.match(ipc,/ipcDiagnosticRecorded/);
 assert.match(ipc,/WA-|IPC-ENVELOPE/);
 assert.match(ipc,/TryGetValue\("type"/);
 assert.doesNotMatch(ipc,/StopBridge\(|RecoverBridge\(|WriteVault\(|ShowSafeFailure\(/);
});

test('recuperação persistente tem backoff e preserva os bloqueios da sessão',()=>{
 assert.match(source,/delays=\{5,15,30,60,120,240,300\}/);
 assert.match(source,/restartPending&&!forgetting&&DateTime\.UtcNow>=nextBridgeStart&&!HasActiveSend/);
 assert.match(source,/recoveryBlocked\|\|accountRevoked\|\|!File\.Exists\(vault\)/);
 assert.match(source,/localVault\["neo_reconnect_blocked"\]=recoveryBlocked/);
 assert.match(source,/case "sessao_substituida": BlockRecovery\(\);StopBridge\(\)/);
 assert.match(source,/automatedSend\.TrySetResult\(Tuple\.Create\("uncertain"/);
});

test('falha de rede agenda recuperação sem depender da existência do processo',()=>{
 assert.match(source,/case "rede_indisponivel": RecoverBridge\("REDE-INDISPONIVEL"\)/);
 assert.match(source,/if\(restartPending&&!forgetting&&DateTime.UtcNow>=nextBridgeStart&&!HasActiveSend\)/);
 assert.match(source,/RECUPERACAO-"\+cause/);
 assert.match(source,/recoveryJitter\.NextDouble\(\)/);
 assert.match(source,/ClearQr\(\);ClearGroups\(true\);/);
});

test('pong não confirma conta nem renova o prazo de conexão',()=>{
 assert.match(source,/if\(type=="pong"\)\{lastBridgeResponse=DateTime.UtcNow;return;\}/);
 assert.match(source,/!accountConfirmed&&DateTime.UtcNow>=connectionDeadline/);
 assert.match(source,/case "aguardando_qr": connectionDeadline=DateTime.MaxValue/);
 assert.match(source,/case "sessao_substituida": BlockRecovery\(\);StopBridge\(\)/);
 assert.match(source,/case "sessao_expirada": BlockRecovery\(\);StopBridge\(\)/);
});
