const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const shop=fs.readFileSync('dist/shop.js','utf8'),cloud=fs.readFileSync('src/cloud.js','utf8');
test('produção preserva byte a byte o cliente publicado, fora do adaptador financeiro isolado',()=>{
 const timeout="client.rpc('neo_shop_installments_v1',{p_action:'read',p_payload:payload}).abortSignal(AbortSignal.timeout(6000))";
 assert.ok(cloud.includes(timeout));
 // Os adaptadores auditados são excluídos em trechos delimitados. A comparação
 // byte a byte do cliente anterior e todas as verificações financeiras permanecem.
 const campaignAdapter=" async campaignDraftArt(path,jpeg){\n  const sdk=need(),version=identityVersion,owner=user?.id;\n  if(!owner||!path.startsWith(owner+'/'))throw Error('Arte privada indisponível.');\n  const bucket=sdk.storage.from('neo-campaign-draft-art');\n  let value;\n  if(jpeg){\n   const uploaded=await bucket.upload(path,jpeg,{contentType:'image/jpeg',upsert:false});\n   if(uploaded.error&&String(uploaded.error.statusCode)==='409'){\n    // A previous upload may have succeeded before the editor got its response.\n    const existing=ok(await bucket.download(path));\n    const expected=new Uint8Array(await jpeg.arrayBuffer());\n    const actual=new Uint8Array(await existing.arrayBuffer());\n    if(expected.length!==actual.length||!expected.every((byte,index)=>byte===actual[index]))\n     throw Error('Já existe uma arte diferente nesse caminho.');\n    value=path;\n   }else value=ok(uploaded).path;\n  }else value=ok(await bucket.createSignedUrl(path,120)).signedUrl;\n  if(version!==identityVersion||user?.id!==owner)throw Error('A conta mudou.');\n  return value;\n },\n async campaignProductPublicationCheck(editorId,revision){\n  const version=identityVersion;\n  const result=ok(await need().rpc('neo_campaign_product_publication_check_v1',{p_editor:editorId,p_revision:revision}));\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return result;\n },\n async campaignProductRevision(action,data={}){\n  const version=identityVersion;\n  const result=ok(await need().rpc('neo_campaign_product_revision_v1',{p_action:action,p_data:data}));\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return result;\n },\n async campaignProductDraft(action,data={}){const connection=need(),account=user?.id,version=identityVersion;if(!account)throw Error('Sessão administrativa obrigatória.');const result=await connection.rpc('neo_campaign_product_draft_v1',{p_action:action,p_data:data});if(version!==identityVersion||user?.id!==account)throw Error('A conta mudou.');return ok(result);},\n async campaignAppReport(action,data={}){const connection=need(),version=identityVersion;const result=await connection.rpc('neo_campaign_app_report_014',{p_action:action,p_data:data});if(version!==identityVersion)throw Error('A conta mudou.');return ok(result);},\n async campaignNoticePreferences(data={}){const connection=need(),version=identityVersion;const result=await connection.rpc('neo_campaign_admin_notice_preferences_014',{p_data:data});if(version!==identityVersion)throw Error('A conta mudou.');return ok(result);},\n async campaignPushOpen(id){const connection=need(),version=identityVersion;const result=await connection.rpc('neo_campaign_official_push_open_014',{p_campaign:id});if(version!==identityVersion)throw Error('A conta mudou.');return ok(result);},\n";
 assert.equal(cloud.split(campaignAdapter).length,2,'adaptador de campanhas deve ocorrer exatamente uma vez');
 const deadlineAdapter=" async campaignScheduleWithDeadline(action,data,minutes){\n  const version=identityVersion;\n  const result=ok(await need().rpc('neo_campaign_wa_schedule_with_deadline_v1',{p_action:action,p_data:data,p_minutes:minutes}));\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return result;\n },\n";
 const deadlineStatus="  if(version===identityVersion&&action==='get'&&data.channel!=='app'&&Array.isArray(result?.publications)){\n   const batches=result.publications.flatMap(row=>row.batches||[]);\n   const ids=batches.map(row=>row.id).filter(id=>typeof id==='string');\n   if(ids.length&&ids.length<=100){\n    const [status,preparation]=await Promise.all([\n     need().rpc('neo_campaign_wa_deadline_status_v1',{p_batches:ids}),\n     need().rpc('neo_campaign_wa_preparation_status_v1',{p_batches:ids})\n    ]);\n    if(version!==identityVersion)throw Error('A conta mudou.');\n    for(const batch of batches){\n     if(!status?.error&&status?.data&&Object.hasOwn(status.data,batch.id))batch.deadline_reached=true;\n     if(!preparation?.error&&preparation?.data&&Object.hasOwn(preparation.data,batch.id))\n      batch.preparation_state=preparation.data[batch.id];\n    }\n   }\n  }\n";
 for(const delta of [deadlineAdapter,deadlineStatus])assert.equal(cloud.split(delta).length,2);
 // Exclui somente os três métodos de alimentação revisados nesta integração.
 const nutritionAdapter=cloud.match(/^ async nutritionCleanPhotos\(\)[\s\S]*?(?=^ async community\()/m)?.[0]||'';
 assert.equal(crypto.createHash('sha256').update(nutritionAdapter).digest('hex'),'efaf25f1e91933ee30c1e3ba6d72a9097c172a40d50bee452309d9072a70da4a');
 // Normalize only the exact reviewed Connect AI consent method, preserving every other byte.
 const priorConsent=" async approveConnectAI(query,proof,expires){\n  if(!api.connectAIAvailable)throw Error('Operação indisponível.');\n  const version=identityVersion,account=user?.id;\n  const {session}=ok(await need().auth.getSession());\n  if(version!==identityVersion||session?.user?.id!==account||!session?.access_token)throw Error('Entre novamente no NeoPep.');\n  const target=new URL('/oauth/authorize',connectAIHost());\n  target.search=query;\n  const response=await fetch(target,{method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',\n   headers:{Authorization:'Bearer '+session.access_token,'X-Neo-Consent':'approve','X-Neo-Csrf':proof,'X-Neo-Expires':expires}});\n  if(!response.ok||version!==identityVersion)throw Error('Não foi possível autorizar. Reinicie pelo cliente.');\n  const {redirect}=await response.json();\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return validateConnectAIReturn(target,redirect);\n },\n";
 const reviewedConsent=" get connectAIDedicatedAvailable(){return official&&connectAIHost()==='https://connect.neopep.com.br'&&config.connectAiDedicatedConsent===true},\n async approveConnectAI(query,proof,expires,permission='approve',dedicatedPassword,captchaToken){\n  if(!api.connectAIAvailable)throw Error('Operação indisponível.');\n  const version=identityVersion,account=user?.id;\n  const {session}=ok(await need().auth.getSession());\n  if(version!==identityVersion||session?.user?.id!==account||!session?.access_token)throw Error('Entre novamente no NeoPep.');\n  const target=new URL('/oauth/authorize',connectAIHost());\n  target.search=query;\nconst scope=target.searchParams.get('scope')||'campaigns:read';\nconst parts=scope.split(' '), order=['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts','campaigns:manage','campaigns:publish','connect:control'];\n  const canonical=parts.length===new Set(parts).size&&parts[0]===order[0]&&parts.every(x=>order.includes(x))&&order.filter(x=>parts.includes(x)).join(' ')===scope&&(!(parts.includes(order[2])||parts.includes(order[3]))||parts.includes(order[1]));\n  const critical=parts.some(x=>order.slice(4).includes(x));\n  const productionOnly=critical||parts.includes(order[2])||parts.includes(order[3]);\n  const action=critical?'approve_critical':parts.includes(order[3])?(parts.includes(order[2])?'approve_app_media':'approve_app_drafts'):parts.includes(order[2])?'approve_media':parts.includes(order[1])?'approve_drafts':'approve';\n  if(!canonical||target.searchParams.getAll('scope').length>1||permission!==action||!['https://connect.neopep.com.br','https://connect-teste.neopep.com.br'].includes(target.origin)||(productionOnly&&target.origin!=='https://connect.neopep.com.br'))throw Error('Permissão não autorizada.');\n  let dedicated;\n  if(dedicatedPassword!==undefined){\n   if(!api.connectAIDedicatedAvailable||!user?.email||typeof dedicatedPassword!=='string'||!dedicatedPassword)throw Error('Login dedicado indisponível.');\n   if(config.captchaRequired===true&&(typeof captchaToken!=='string'||!captchaToken))throw Error('Conclua a verificação de segurança.');\n   const credentialClient=createClient(config.supabaseUrl,config.supabasePublishableKey,{auth:{\n    persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'neo-connect-ai-dedicated'\n   }});\n   const {data,error}=await credentialClient.auth.signInWithPassword({email:user.email,password:dedicatedPassword,options:{captchaToken}});\n   dedicatedPassword=undefined;captchaToken=undefined;\n   const credential=data?.session;\n   if(error||version!==identityVersion||user?.id!==account||credential?.user?.id!==account||\n      !credential.access_token||!credential.refresh_token)throw Error('Não foi possível confirmar o login dedicado.');\n   dedicated={accessToken:credential.access_token,refreshToken:credential.refresh_token};\n  }\n    const response=await fetch(target,{...(dedicated?{body:JSON.stringify(dedicated)}:{}),method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',\n   headers:{...(dedicated?{'X-Neo-Session-Mode':'dedicated','Content-Type':'application/json'}:{}),Authorization:'Bearer '+session.access_token,'X-Neo-Consent':permission,'X-Neo-Csrf':proof,'X-Neo-Expires':expires}});\n  if(!response.ok||version!==identityVersion)throw Error('Não foi possível autorizar. Reinicie pelo cliente.');\n  const {redirect}=await response.json();\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return validateConnectAIReturn(target,redirect);\n },\n";
 assert.equal(cloud.split(reviewedConsent).length,2,'adaptador de consentimento revisado deve ocorrer exatamente uma vez');
 // Normaliza somente os trechos exatos de isolamento de sessão revisados.
 const accountFence="async function accountScopedRPC(name, args){\n const sdk=need(),version=identityVersion;\n const result=await sdk.rpc(name,args);\n if(version!==identityVersion)throw Error('A conta mudou.');\n return ok(result);\n}\n\n";
 const scopedMethods=[
  [
    " async connectWaConnections(){if(!connectEnabled)throw Error('Canal Windows indisponível.');return accountScopedRPC('neo_connect_wa_list_connections');},",
    " async connectWaConnections(){if(!connectEnabled)throw Error('Canal Windows indisponível.');return ok(await need().rpc('neo_connect_wa_list_connections'));},"
  ],
  [
    " async connectWaGroups(connection,after=null){if(!connectEnabled)throw Error('Canal Windows indisponível.');return accountScopedRPC('neo_connect_wa_list_groups',{p_connection:connection,p_after:after,p_limit:50});},",
    " async connectWaGroups(connection,after=null){if(!connectEnabled)throw Error('Canal Windows indisponível.');return ok(await need().rpc('neo_connect_wa_list_groups',{p_connection:connection,p_after:after,p_limit:50}));},"
  ],
  [
    " async connectAdmin(action,data={}){if(!connectEnabled)throw Error('Canal Windows indisponível.');return accountScopedRPC('neo_connect_admin',{p_action:action,p_data:data});},",
    " async connectAdmin(action,data={}){if(!connectEnabled)throw Error('Canal Windows indisponível.');return ok(await need().rpc('neo_connect_admin',{p_action:action,p_data:data}));},"
  ],
  [
    " async adminOperations(section,days=30,review=null){return accountScopedRPC('neo_admin_operations',{p_section:section,p_days:days,p_review:review})},",
    " async adminOperations(section,days=30,review=null){need();return ok(await client.rpc('neo_admin_operations',{p_section:section,p_days:days,p_review:review}))},"
  ],
  [
    " async adminSystem(action='snapshot',payload={}){return accountScopedRPC('neo_admin_system',{p_action:action,p_payload:payload})},",
    " async adminSystem(action='snapshot',payload={}){need();return ok(await client.rpc('neo_admin_system',{p_action:action,p_payload:payload}))},"
  ],
  [
    " async adminSummary(){return accountScopedRPC('neo_admin_summary')},",
    " async adminSummary(){need();return ok(await client.rpc('neo_admin_summary'))},"
  ],
  [
    " async adminEngagement(filters){return accountScopedRPC('neo_admin_engagement',filters)},",
    " async adminEngagement(filters){need();return ok(await client.rpc('neo_admin_engagement',filters))},"
  ],
  [
    " async adminAudience(filters={}){return accountScopedRPC('neo_admin_audience',filters)},",
    " async adminAudience(filters={}){need();return ok(await client.rpc('neo_admin_audience',filters))},"
  ],
  [
    " async adminSignupExport(filters={}){return accountScopedRPC('neo_admin_signup_export',filters)},",
    " async adminSignupExport(filters={}){need();return ok(await client.rpc('neo_admin_signup_export',filters))},"
  ],
  [
    " async adminSignups(action,filters={}){return accountScopedRPC('neo_admin_signups',{...filters,p_action:action})},",
    " async adminSignups(action,filters={}){need();return ok(await client.rpc('neo_admin_signups',{...filters,p_action:action}))},"
  ]
];
 assert.equal(cloud.split(accountFence).length,2);
 const beforeAccountFence=scopedMethods.reduce((source,[reviewed,previous])=>{
  assert.equal(source.split(reviewed).length,2);
  return source.replace(reviewed,previous);
 },cloud.replace(accountFence,''));
 const operationAdapter=beforeAccountFence.match(/^ campaignOperationAvailable\(channel\)\{[\s\S]*?(?=^ async campaignEditor\()/m)?.[0]||'';
 assert.equal(crypto.createHash('sha256').update(operationAdapter).digest('hex'),'44e10f36ccc549fceb2b02a71e437ec543af544f7574712f83d3acc2404952ee');
 const preserved=beforeAccountFence.replace(operationAdapter,'').replace(reviewedConsent,priorConsent).replace(nutritionAdapter,'').replace(deadlineAdapter,'').replace(deadlineStatus,'').replace(campaignAdapter,'').replace(timeout,timeout.split('.abortSignal')[0]).replace(/ \/\/ BEGIN isolated installment demand adapter\n[\s\S]*? \/\/ END isolated installment demand adapter\n/,'');
 const blob=crypto.createHash('sha1').update('blob '+Buffer.byteLength(preserved)+'\0').update(preserved).digest('hex');
 assert.equal(blob,'ee5814f0042b77a78d73e0ae2a13676ca27430d2');
 assert.match(shop,/const newFinancialFeatures=false;/);
 assert.match(shop,/policy\?\.enabled&&/);
 for(const name of ['readInstallmentAdmin','changeInstallmentAdmin','installmentPanel','installmentSyncPanel']){
  const i=shop.indexOf('function '+name+'(');assert.ok(i>=0,name);assert.ok(shop.slice(i,i+220).includes('if(!newFinancialFeatures)return'),name);
 }
 assert.match(shop,/if\(renew&&!newFinancialFeatures\)throw Error/);
 assert.match(shop,/window\.NeoCloud\.shopPayment\(id\)/);
 assert.match(shop,/newFinancialFeatures&&manage&&o\.status==='awaiting_payment'/);
 assert.match(shop,/newFinancialFeatures&&!manage&&o\.status==='expired'/);
});
test('adaptador administrativo existente permanece isolado',()=>{const a=cloud.slice(cloud.indexOf('// BEGIN isolated administrative quote adapter'),cloud.indexOf('// END isolated administrative quote adapter'));assert.match(a,/shop-installment-admin/);assert.match(a,/payload.environment!=='production'/);assert.doesNotMatch(a,/mercadopago-create|mercadopago-webhook|shopPaymentIntegration/);});
test('cotação sob demanda e avisos usam apenas endpoints próprios',()=>{const block=cloud.split('// BEGIN isolated installment demand adapter')[1].split('// END isolated installment demand adapter')[0];assert.match(block,/invoke\('shop-integrations'/);assert.match(block,/action:'installment_demand'/);assert.match(block,/neo_shop_customer_notices_v1/);assert.match(block,/neo_shop_product_installments_v1/);assert.doesNotMatch(block,/mercadopago-create|mercadopago-webhook|shopPayment\(/);});
