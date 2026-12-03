const fs=require('node:fs');

const contracts=Object.freeze({
 'neo_private.campaign_product_wa_plan_v1(uuid,integer,boolean,boolean)':1,
 'neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)':1,
 'neo_private.campaign_wa_prepare_01429()':1,
 'neo_private.connect_wa_reconnect_admin(text,jsonb)':1,
 'neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb)':1,
 'public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)':1,
 'public.neo_campaign_rich_admin_v1(text,jsonb)':7,
 'public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)':14,
 'public.neo_connect_ai_windows_v1(uuid,text,jsonb)':2
});

function checkCompatibility(version,snapshot){
 if(typeof version!=='string'||!/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(version))
  throw Error('Versão inválida.');
 const errors=[];
 for(const [signature,count] of Object.entries(contracts)){
  const definition=snapshot?.definitions?.[signature];
  const lists=typeof definition==='string'?
   [...definition.matchAll(/\bin\s*\(\s*'\d+\.\d+\.\d+'(?:\s*,\s*'\d+\.\d+\.\d+')*\s*\)/gi)]
    .filter(([list])=>list.includes("'0.2.36'")):[];
  if(lists.length!==count)errors.push({signature,reason:'inventário divergente'});
  else if(lists.some(([list])=>!list.includes("'"+version+"'")))
   errors.push({signature,reason:'versão ausente na lista explícita'});
 }
 if(snapshot?.album?.version!==version||snapshot.album.allowed!==true)
  errors.push({signature:'album',reason:'gate de álbum sem evidência de compatibilidade'});
 return errors;
}

function snapshotQuery(version){
 if(typeof version!=='string'||!/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(version))
  throw Error('Versão inválida.');
 const signatures=Object.keys(contracts).map(signature=>"'"+signature+"'").join(',\n  ');
 return `begin read only;
select jsonb_build_object(
 'definitions',(select jsonb_object_agg(signature,pg_get_functiondef(to_regprocedure(signature)))
  from unnest(array[
  ${signatures}
  ]) as target(signature)),
 'album',jsonb_build_object('version','${version}',
  'allowed',neo_private.campaign_album_device_ok_v1('${version}'::text)));
rollback;`;
}

module.exports={contracts,checkCompatibility,snapshotQuery};

if(require.main===module){
 try{
  const [version,path]=process.argv.slice(2);
  if(path==='--snapshot-sql'){
   console.log(snapshotQuery(version));
  }else{
   const errors=checkCompatibility(version,JSON.parse(fs.readFileSync(path,'utf8')));
   console.log(JSON.stringify({version,compatible:errors.length===0,errors},null,2));
   if(errors.length)process.exitCode=1;
  }
 }catch(error){
  console.error(error.message);
  process.exitCode=1;
 }
}
