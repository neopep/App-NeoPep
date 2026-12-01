// Composition only. Never activate in Production. Keep the MCP handler unchanged.
import {createMediaHttpCandidate} from './media-http-candidate.mjs';
const mediaPath=path=>path==='/mcp/media/tickets'||path.startsWith('/mcp/media/tickets/');
export function withMediaTransport(handler,{environment,enabled=false,authorize,transfer,guideReceipts,guideVersion,authorizeCurrent}={}){
 if(typeof handler!=='function')throw Error('INVALID_CONFIGURATION');
 if(environment!=='test'||enabled!==true||typeof authorizeCurrent!=='function'||!transfer||!guideReceipts)return handler;
 const media=createMediaHttpCandidate({environment,enabled:true,authorize:async token=>{
  const principal=await authorize(token);
  return principal&&await authorizeCurrent(principal)===true?principal:null;
 },transfer,guideReceipts,guideVersion,channels:['whatsapp']});
 return request=>mediaPath(new URL(request.url).pathname)?media(request):handler(request);
}
