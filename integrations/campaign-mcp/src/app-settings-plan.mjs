const flags=['popup_enabled','push_requested'];
const ranges={priority:[0,100],frequency_hours:[1,8760],max_views:[1,100]};
const time=/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
const localDate=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// Draft-only: authorizedTargets must come from the native resolver, not the MCP request.
export function reviewAppSettings(settings,authorizedTargets){
 const {audience,targets=[],weekdays=[],opens_at,closes_at,ends_local}=settings||{};
 if(!['all','plan','segment','users'].includes(audience)||!Array.isArray(targets)||
  new Set(targets).size!==targets.length||(audience==='all'?targets.length!==0:targets.length===0)||
  targets.some(id=>typeof id!=='string'||!authorizedTargets?.has(id))||
  !Array.isArray(weekdays)||new Set(weekdays).size!==weekdays.length||
  weekdays.some(day=>!Number.isInteger(day)||day<0||day>6))throw Error('INVALID_APP_SETTINGS');
 if(opens_at!==undefined||closes_at!==undefined){
  if(!time.test(opens_at)||!(time.test(closes_at)||closes_at==='24:00')||opens_at>=closes_at)
   throw Error('INVALID_APP_SETTINGS');
 }
 if(ends_local){
  const stamped=ends_local+':00Z';
  if(!localDate.test(ends_local)||!Number.isFinite(Date.parse(stamped))||
   new Date(stamped).toISOString().slice(0,16)!==ends_local)throw Error('INVALID_APP_SETTINGS');
 }
 for(const field of flags)if(typeof settings[field]!=='boolean')throw Error('INVALID_APP_SETTINGS');
 for(const [field,[min,max]] of Object.entries(ranges)){
  const value=settings[field];
  if(!Number.isSafeInteger(value)||value<min||value>max)throw Error('INVALID_APP_SETTINGS');
 }
 return {audience,target_count:targets.length,weekdays:[...weekdays].sort(),opens_at,closes_at,ends_local,
  ...Object.fromEntries([...flags,...Object.keys(ranges)].map(field=>[field,settings[field]]))};
}
