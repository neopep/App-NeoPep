// Use the gateway's authenticated readiness probe. No conversion or mutation
// is retried. The next probe can restore eligibility after the service returns.
export function createConverterReadiness({probe,timeoutMs=2000,retryAfterMs=15000,now=Date.now}) {
 if(typeof probe!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||
    !Number.isSafeInteger(retryAfterMs)||retryAfterMs<1)throw Error('INVALID_PROBE_CONFIG');
 let retryAt=0, running;
 return function check() {
  if(running)return running;
  if(now()<retryAt)return Promise.resolve(false);
  running=(async()=>{
   let timer;
   const controller=new AbortController();
   try {
    const timeout=new Promise(resolve=>{
     timer=setTimeout(()=>{resolve(false);controller.abort();},timeoutMs);
    });
    return await Promise.race([Promise.resolve().then(()=>probe(controller.signal)),timeout])===true;
   } catch {return false;}
   finally {clearTimeout(timer);}
  })().then(ready=>{
   if(!ready)retryAt=now()+retryAfterMs;
   return ready;
  }).finally(()=>{running=undefined;});
  return running;
 };
}
