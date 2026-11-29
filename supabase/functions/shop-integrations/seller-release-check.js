// Read-only: corroborate verified payment evidence with existing release CSV. No account settings changes.
export function moneyCents(v){
 if(typeof v!=='string'&&typeof v!=='number')return null;
 const s=String(v);if(!/^\d{1,12}(\.\d{1,2})?$/.test(s))return null;
 const [a,b='']=s.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));return Number.isSafeInteger(n)?n:null;
}

export function verifyReleaseCsv(csv,orders){
 if(typeof csv!=='string'||csv.length>8_000_000)throw Error('report_size');
 csv=csv.replace(/^\uFEFF/,'');const sep=csv.split(/\r?\n/,1)[0].includes(';')?';':',';
 const rows=[];let row=[],field='',quoted=false,closed=false;
 for(let i=0;i<csv.length;i++){
  const c=csv[i];if(quoted){if(c==='"'){if(csv[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(c==='"'&&!field&&!closed){quoted=true;continue;}
  if(c===sep||c==='\n'||c==='\r'){row.push(field);field='';closed=false;if(c!==sep){if(c==='\r'&&csv[i+1]==='\n')i++;if(row.some(v=>v!==''))rows.push(row);row=[];}continue;}
  if(c==='"'||closed)throw Error('report_csv');field+=c;
 }
 if(quoted)throw Error('report_csv');if(field||row.length){row.push(field);rows.push(row);}
 const header=(rows.shift()||[]).map(x=>x.replace(/^\uFEFF/,'').trim());
 const required=['SOURCE_ID','EXTERNAL_REFERENCE','RECORD_TYPE','DESCRIPTION','GROSS_AMOUNT','NET_CREDIT_AMOUNT','NET_DEBIT_AMOUNT','MP_FEE_AMOUNT','FINANCING_FEE_AMOUNT','INSTALLMENTS','PAYMENT_METHOD','SHIPPING_FEE_AMOUNT','TAXES_AMOUNT','COUPON_AMOUNT'];
 if(new Set(header).size!==header.length||required.some(k=>!header.includes(k)))throw Error('report_columns');
 const eligible=new Map(orders.map(o=>[o.payment_id,o])),found=new Map(),ambiguous=new Set();
 const debit=v=>v.startsWith('-')?moneyCents(v.slice(1)):moneyCents(v)===0?0:null;
 for(const values of rows){
  if(values.length!==header.length)throw Error('report_csv');
  const r=Object.fromEntries(header.map((k,i)=>[k,values[i]]));
  const byId=eligible.get(r.SOURCE_ID),byOrder=orders.find(o=>o.order_id===r.EXTERNAL_REFERENCE);const o=byId||byOrder;if(!o)continue;if(r.EXTERNAL_REFERENCE!==o.order_id||r.SOURCE_ID!==o.payment_id){ambiguous.add(o.payment_id);if(byOrder)ambiguous.add(byOrder.payment_id);continue;}
  if(r.RECORD_TYPE!=='release'||r.DESCRIPTION!=='payment'){ambiguous.add(o.payment_id);continue;}
  if(found.has(o.payment_id)){ambiguous.add(o.payment_id);continue;}
  const gross=moneyCents(r.GROSS_AMOUNT),net=moneyCents(r.NET_CREDIT_AMOUNT),mp=debit(r.MP_FEE_AMOUNT),financing=debit(r.FINANCING_FEE_AMOUNT),installments=Number(r.INSTALLMENTS);
  if(gross!==o.gross_cents||net!==o.net_cents||moneyCents(r.NET_DEBIT_AMOUNT)!==0||r.PAYMENT_METHOD!==o.method||installments!==o.installments||mp===null||financing===null||mp+financing!==gross-net||mp!==o.processing_cents||financing!==o.financing_cents||[r.SHIPPING_FEE_AMOUNT,r.TAXES_AMOUNT,r.COUPON_AMOUNT].some(v=>moneyCents(v)!==0)){ambiguous.add(o.payment_id);continue;}
  found.set(o.payment_id,{payment_id:o.payment_id,order_id:o.order_id,mp_fee_cents:mp,financing_fee_cents:financing});
 }
 return [...found.values()].filter(x=>!ambiguous.has(x.payment_id));
}
async function boundedText(res){
 const limit=4_000_000;if(Number(res.headers.get('content-length')||0)>limit||!res.body)throw Error('report_size');
 const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,s='';
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit)throw Error('report_size');s+=decoder.decode(r.value,{stream:true});}return s+decoder.decode();}finally{await reader.cancel().catch(()=>{});}
}
function reportConfigurationFailure(stage,response){
 // Provider bodies and headers can contain account data. Keep the log to fixed labels and HTTP status.
 console.warn('mercadopago_release_configuration',stage,response.status);
 return {status:response.status===429?'rate_limited':'configuration_unavailable',reports:0,matched:0};
}
export async function readReleaseConfiguration(config,fetcher=fetch){
 if(config?.mode!=='production'||!config.access||typeof config.collector!=='string')return {status:'account_unavailable'};
 const get=path=>fetcher('https://api.mercadopago.com'+path,{method:'GET',
  headers:{Authorization:'Bearer '+config.access},redirect:'error',signal:AbortSignal.timeout(10000)});
 try{
  const account=await get('/users/me');
  if(!account.ok||String(JSON.parse(await boundedText(account)).id)!==config.collector)
   return {status:'account_unverified',http_status:account.status};
  const response=await get('/v1/account/release_report/config');
  return {status:response.ok?'configured':'configuration_unavailable',http_status:response.status};
 }catch{return {status:'provider_unreachable'};}
}
export async function checkReleaseReports(config,evidence,fetcher=fetch,reserveGeneration=null,reserveConfiguration=null){
 if(config?.mode!=='production'||!Array.isArray(evidence)||!evidence.length)return {status:'no_evidence',reports:0,matched:0};
 if(evidence.length>10||typeof config.collector!=='string'||!config.access)throw Error('report_contract');
 const get=path=>fetcher('https://api.mercadopago.com'+path,{method:'GET',headers:{Authorization:'Bearer '+config.access},redirect:'error',signal:AbortSignal.timeout(10000)});
 const account=await get('/users/me');if(account.status===429)throw Error('rate_limited');if(!account.ok||String((await account.json()).id)!==config.collector)throw Error('report_account');
 const list=await get('/v1/account/release_report/list');if(!list.ok)throw Error(list.status===429?'rate_limited':'report_list');
 const reports=JSON.parse(await boundedText(list));if(!Array.isArray(reports))throw Error('report_list');
 const eligible=reports.filter(r=>String(r.user_id)===config.collector&&r.currency_id==='BRL'&&r.is_test===false&&r.is_reserve===false&&r.status==='processed'&&r.sub_type==='release'&&r.format==='CSV'&&typeof r.file_name==='string'&&/^[a-zA-Z0-9_.-]{1,180}\.csv$/.test(r.file_name)&&!r.file_name.includes('..')&&Number.isFinite(Date.parse(r.end_date))&&Date.parse(r.end_date)>Date.now()-90*86400000).sort((a,b)=>Date.parse(b.end_date)-Date.parse(a.end_date));
 if(!eligible.length){
  const empty=status=>({status,reports:0,matched:0});
  const pending=reports.some(r=>String(r.user_id)===config.collector&&r.currency_id==='BRL'&&r.is_test===false&&r.is_reserve===false&&r.sub_type==='release'&&['pending','processing','created','in_process'].includes(r.status));
  if(pending)return empty('report_pending');
  if(!reserveGeneration)return empty('no_reports');
  let cfg=await get('/v1/account/release_report/config');
  if(cfg.status===404){
   if(!reserveConfiguration||(await reserveConfiguration()).status!=='reserved')return empty('configuration_missing');
   const body={file_name_prefix:'neopep-release-report',columns:["DATE","SOURCE_ID","EXTERNAL_REFERENCE","RECORD_TYPE","DESCRIPTION","GROSS_AMOUNT","NET_CREDIT_AMOUNT","NET_DEBIT_AMOUNT","MP_FEE_AMOUNT","FINANCING_FEE_AMOUNT","INSTALLMENTS","PAYMENT_METHOD","SHIPPING_FEE_AMOUNT","TAXES_AMOUNT","COUPON_AMOUNT"].map(key=>({key})),frequency:{type:'daily',hour:0,value:1},display_timezone:'GMT-03',include_withdrawal_at_end:false,execute_after_withdrawal:false,separator:','};
   const created=await fetcher('https://api.mercadopago.com/v1/account/release_report/config',{method:'POST',headers:{Authorization:'Bearer '+config.access,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!created.ok)return reportConfigurationFailure('create',created);
   cfg=await get('/v1/account/release_report/config');
   if(!cfg.ok)return reportConfigurationFailure('read_after_create',cfg);
  }
  if(!cfg.ok)return reportConfigurationFailure('read',cfg);
  const settings=JSON.parse(await boundedText(cfg)),keys=new Set((Array.isArray(settings.columns)?settings.columns:[]).map(x=>x?.key));
  const required=['SOURCE_ID','EXTERNAL_REFERENCE','RECORD_TYPE','DESCRIPTION','GROSS_AMOUNT','NET_CREDIT_AMOUNT','NET_DEBIT_AMOUNT','MP_FEE_AMOUNT','FINANCING_FEE_AMOUNT','INSTALLMENTS','PAYMENT_METHOD','SHIPPING_FEE_AMOUNT','TAXES_AMOUNT','COUPON_AMOUNT'];
  if(!required.every(k=>keys.has(k)))return empty('report_columns');
  const reservation=await reserveGeneration();
  if(reservation.status!=='reserved')return empty(reservation.status==='already_requested'?'report_pending':'generation_unavailable');
  const start=Date.parse(reservation.begin_date),end=Date.parse(reservation.end_date);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>30*86400000)return empty('generation_unavailable');
  // One request only, with existing report configuration. No payment, config, or schedule mutation.
  const request=await fetcher('https://api.mercadopago.com/v1/account/release_report',{method:'POST',headers:{Authorization:'Bearer '+config.access,'Content-Type':'application/json'},body:JSON.stringify({begin_date:reservation.begin_date,end_date:reservation.end_date}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(request.status===202||request.status===200||request.status===201)return empty('report_requested');
  return empty(request.status===429?'rate_limited':'generation_unavailable');
 }
 const res=await get('/v1/account/release_report/'+encodeURIComponent(eligible[0].file_name));if(!res.ok)throw Error(res.status===429?'rate_limited':'report_download');
 const matched=verifyReleaseCsv(await boundedText(res),evidence).length;
 return {status:matched===evidence.length?'matched':matched?'partial':'no_evidence',reports:1,matched};
}
export async function syncReleaseChecks(admin,getConfig,fetcher=fetch){
 const call=async(action,payload={})=>{const r=await admin.rpc('neo_shop_release_check_v1',{p_action:action,p_payload:payload});if(r.error)throw Error('release_database');return r.data;};
 const claim=await call('claim');if(claim.status!=='claimed')return claim;
 let result;try{result=await checkReleaseReports(await getConfig(),claim.evidence,fetcher,()=>call('reserve_generation',{lease:claim.lease}),()=>call('reserve_configuration',{lease:claim.lease}));}catch(e){result={status:['rate_limited','report_columns'].includes(e?.message)?e.message:'unavailable',reports:0,matched:0};}
 return await call('finish',{lease:claim.lease,...result});
}
