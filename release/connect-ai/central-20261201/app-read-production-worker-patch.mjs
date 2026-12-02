// Reproducible isolated patch for verified live Production Worker version 4dd23927-f384-4a8c-9393-38d9f53adf35.
// Do not apply to arbitrary future bundles. App read only, existing WhatsApp write unchanged.
export const appReadProductionReplacements = [
  [
    "      channel: { enum: readChannels.filter((value) => tool.inputSchema.properties.channel.enum.includes(value)) }",
    "      channel: { enum: readChannels.filter((value) => tool.inputSchema.properties.channel.enum.includes(value) && (value !== \"app\" || [\"list_campaigns\", \"get_campaign\", \"get_publication_content\"].includes(tool.name))) }"
  ],
  [
    "    if (assets || destinations) {\n      const endpoint = assets ? \"neo_campaign_editor_v1\" : \"neo_campaign_wa_sync\";",
    "    if (assets || destinations) {\n      if (channel4 === \"app\") throw Error(\"CAPABILITY_UNAVAILABLE\");\n      const endpoint = assets ? \"neo_campaign_editor_v1\" : \"neo_campaign_wa_sync\";"
  ],
  [
    "    const rpc = /* @__PURE__ */ __name2(async (action, p_data, weekly = false) => {\n      const result2 = await request(profile2.supabaseOrigin + \"/rest/v1/rpc/\" + (weekly ? \"neo_campaign_weekly_v1\" : \"neo_campaign_central_v1\"), {",
    "    const rpc = /* @__PURE__ */ __name2(async (action, p_data, weekly = false) => {\n      const appRead = channel4 === \"app\";\n      if (appRead && (weekly || ![\"app_list\", \"app_get\", \"app_load\"].includes(action))) throw Error(\"CAPABILITY_UNAVAILABLE\");\n      const result2 = await request(profile2.supabaseOrigin + \"/rest/v1/rpc/\" + (appRead ? \"neo_connect_ai_app_read_v1\" : weekly ? \"neo_campaign_weekly_v1\" : \"neo_campaign_central_v1\"), {"
  ],
  [
    "        body: JSON.stringify({ p_action: action, p_data })\n      });\n      if (result2.status === 403 || result2.status === 404) throw Error(\"NOT_FOUND_OR_FORBIDDEN\");",
    "        body: JSON.stringify(appRead ? { p_connection_id: principal.id, p_action: action.slice(4), p_data } : { p_action: action, p_data })\n      });\n      if (result2.status === 403 || result2.status === 404) throw Error(\"NOT_FOUND_OR_FORBIDDEN\");"
  ],
  [
    "      } else if (p === \"/consent/claim\") {\n        const digest2 =",
    "      } else if (p === \"/environment/app-read\") {\n        const [row] = await sql`select app_read_enabled from neo_private.connect_ai_environment where project_ref=${profile2.project}`;\n        result2 = profile2.name === \"production\" && row?.app_read_enabled === true;\n      } else if (p === \"/consent/claim\") {\n        const digest2 ="
  ],
  [
    "  const readChannels = env22.NEO_CONNECT_AI_READ_APP === \"1\" ? [\"whatsapp\", \"app\"] : [\"whatsapp\"];",
    "  const enableAppRead = profile2.name === \"production\" && env22.NEO_CONNECT_AI_READ_APP === \"1\" && await call(\"environment/app-read\", {}).catch(() => false) === true;\n  const readChannels = enableAppRead ? [\"whatsapp\", \"app\"] : [\"whatsapp\"];"
  ],
  [
    "    appRecurrences: readChannels.includes(\"app\")",
    "    appRecurrences: false"
  ],
  [
    "\"Produção: leitura e cria\\xE7\\xE3o/edi\\xE7\\xE3o de rascunhos textuais.\", \"Sem envio, agendamento, destinos ou exclus\\xE3o.\"",
    "\"Produção: leitura nos canais habilitados: \" + readChannels.join(\", \") + \"; escrita somente rascunhos textuais WhatsApp.\", \"App sem escrita, recorrência ou catálogo de ativos. Sem envio, agendamento, seleção de destinos ou exclusão.\""
  ]
];
export function patchAppReadProduction(code) {
 if (typeof code !== 'string' || !code.includes('var production_entry_default = environmentWorker(productionProfile);') || !code.includes('neo_connect_ai_text_draft_v1')) throw Error('WRONG_BASE');
 for (const [before, after] of appReadProductionReplacements) {
  if (code.split(before).length !== 2) throw Error('ANCHOR_CHANGED: '+before.slice(0,100));
  code=code.replace(before,after);
 }
 return code;
}
