// Connect command proposals are explicit, owner-bound and never send messages.
import {createProductionConnectControl} from './production-connect-control.mjs';
const READ='campaigns:read',CONTROL='connect:control';
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const id={type:'string',pattern:uuid.source};
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const defs=[
 ['get_connect_diagnostics','diagnostics','Consulte estado e versão dos dispositivos autorizados.'],
 ['list_connect_groups','groups','Consulte nomes e estados dos grupos autorizados, sem identificadores de WhatsApp.'],
 ['get_connect_command_status','command_status','Consulte o estado dos comandos Windows.'],
 ['request_connect_reconnection','reconnect','Solicite reconexão do dispositivo e vínculo explicitamente selecionados. Não envia campanhas.'],
 ['request_connect_group_sync','sync_groups','Solicite atualização do catálogo de grupos do dispositivo selecionado. Não envia campanhas.']
].map(([name,action,description],i)=>{
 const read=i<3,securitySchemes=[{type:'oauth2',scopes:read?[READ]:[READ,CONTROL]}];
 return {action,read,tool:{name,description,inputSchema:obj(read?{}:{deviceId:id,connectionId:id,requestId:id,confirmed:{const:true}}),
 annotations:{readOnlyHint:read,destructiveHint:false,idempotentHint:true,openWorldHint:false},securitySchemes,_meta:{securitySchemes}}};
});
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&!p.revokedAt&&uuid.test(p.id||'')&&uuid.test(p.ownerId||'')&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&p.scopes?.includes(READ);
export function createProductionConnectControlTools({enabled=false,authorizeCurrent,authorizeControl,rpc}={}){
 if(!enabled)return undefined;
 const allowed=async(p,control=false)=>{
  try{return Boolean(valid(p)&&await authorizeCurrent(p)===true&&(!control||(p.scopes.includes(CONTROL)&&await authorizeControl(p,[CONTROL])===true)))}catch{return false}
 };
 const native=createProductionConnectControl({enabled:true,authorizeCurrent:p=>allowed(p),authorizeControl:p=>allowed(p,true),rpc});
 return {
  handles:name=>defs.some(d=>d.tool.name===name),
  async listTools(p){if(!await allowed(p))return [];const control=await allowed(p,true);return defs.filter(d=>d.read||control).map(d=>structuredClone(d.tool))},
  async callTool(p,name,input={}){
   const d=defs.find(d=>d.tool.name===name);
   if(!d||!await allowed(p,!d.read))throw Error('FORBIDDEN');
   if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==d.tool.inputSchema.required.length||
     d.tool.inputSchema.required.some(k=>!Object.hasOwn(input,k)))throw Error('INVALID_COMMAND');
   if(!d.read&&(input.confirmed!==true||![input.deviceId,input.connectionId,input.requestId].every(v=>typeof v==='string'&&uuid.test(v))))throw Error('INVALID_COMMAND');
   return native(p,d.action,input);
  }
 };
}
