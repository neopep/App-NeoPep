'use strict';
(() => {
 const core = window.NeoCore;
 const cloud = window.NeoCloud;
 const esc = core.escape;
 const labels = {meal:'Diário',water:'Hidratação',history:'Histórico',plan:'Planejamento',recipe:'Receitas',shop:'Compras',food:'Alimentos',prefs:'Preferências'};
 const mealTypes = ['Café da manhã','Almoço','Lanche','Jantar','Outros'];
 let account, records, revision, generation, pending, error, editing;
 let tab, day, encodePhoto, closePhoto, recentWater;

 function session(id) {
  if (id === account) return;
  closePhoto?.();
  shoppingList = '';
  listEditing = null;
  portions.clear();
  recovery = null;
  account = id;
  records = null;
  revision = 0;
  generation = null;
  pending = null;
  error = '';
  editing = '';
  recentWater = '';
  tab = 'meal';
  day = core.today();
 }

 function home() {
  return `<section class="card nutrition-home" aria-labelledby="homeNutritionTitle">
   <div class="nutrition-home-content">
    <h2 id="homeNutritionTitle">Minha alimentação</h2>
    <p class="sub">Seu diário de refeições e hidratação.</p>
    <dl class="nutrition-home-summary" data-n-home-summary>${summary()}</dl>
   </div>
   <div class="nutrition-home-art" aria-hidden="true">
    <svg class="nutrition-home-plate" viewBox="0 0 96 96" focusable="false">
     <circle cx="48" cy="48" r="43" fill="currentColor" fill-opacity=".07" stroke="currentColor" stroke-opacity=".33"/>
     <circle cx="48" cy="48" r="34" fill="none" stroke="currentColor" stroke-opacity=".24"/>
     <path d="M18 39a32 32 0 0 1 25-22" fill="none" stroke="currentColor" stroke-opacity=".28" stroke-linecap="round"/>
    </svg>
    ${glass('nutrition-home-glass',.77)}
   </div>
   <button class="primary nutrition-home-cta" data-go="alimentacao">Acessar minha alimentação <span aria-hidden="true">→</span></button>
  </section>`;
 }

 function summary() {
  const today = records?.filter(row => row.day === core.today());
  const meals = today?.filter(row => row.kind === 'meal').length;
  const water = today?.filter(row => row.kind === 'water').reduce((sum, row) => sum + row.volume, 0);
  const format = value => value === undefined ? '—' : value.toLocaleString('pt-BR');
  return `<div><dt>Refeições</dt><dd>${format(meals)}</dd></div>
   <div><dt>Hidratação</dt><dd>${water === undefined ? '—' : format(water)+' mL'}</dd></div>`;
 }

 function view() {
  return '<section id="nutrition" class="nutrition" aria-labelledby="nutrition-title"></section>';
 }

 function moveDate(value, offset) {
  const date = new Date(value + 'T12:00:00');
  date.setDate(date.getDate() + offset);
  return core.today(date);
 }

 function week(value) {
  const weekday = new Date(value + 'T12:00:00').getDay();
  return Array.from({length:7}, (_, index) => moveDate(value, index - (weekday + 6) % 7));
 }

 function selectDays(days) {
  return `<div class="nutrition-week">${days.map(date => `<button class="secondary" data-n-day="${date}" aria-pressed="${date === day}">${date.slice(8)}/${date.slice(5,7)}</button>`).join('')}</div>`;
 }

 function glass(id, fill, {small=false,animate=false}={}) {
  const level = (1 - Math.max(0,Math.min(1,fill))) * 77 + 22;
  return `<svg class="nutrition-glass ${small ? 'nutrition-glass-small' : ''}" aria-hidden="true" viewBox="0 0 96 132" focusable="false">
   <defs>
    <clipPath id="${id}-clip"><path d="M10 14h76l-10 106q-28 14-56 0Z"/></clipPath>
    <linearGradient id="${id}-water" x2=".8" y2="1" gradientUnits="objectBoundingBox">
     <stop stop-color="#79d4f8"/><stop offset=".62" stop-color="#37afd9"/><stop offset="1" stop-color="#1682b5"/>
    </linearGradient>
    <linearGradient id="${id}-glass">
     <stop stop-color="#b5e2fc" stop-opacity=".2"/><stop offset=".53" stop-color="#d5f2ff" stop-opacity=".09"/>
     <stop offset="1" stop-color="#8ecbea" stop-opacity=".22"/>
    </linearGradient>
   </defs>
   <path d="M8 13h80L77 121q-29 15-58 0Z" fill="url(#${id}-glass)"/>
   ${fill > 0 ? `<g clip-path="url(#${id}-clip)">
    <g class="nutrition-liquid ${animate ? 'nutrition-liquid-rise' : ''}" style="--liquid-level:${level}px">
     <path d="M5 11c14-8 25-8 43 0s29 8 43-1v117H5Z" fill="url(#${id}-water)"/>
     <path d="M5 11c14-8 25-8 43 0s29 8 43-1" fill="none" stroke="#66cef2" stroke-width="1.8"/>
     <circle cx="65" cy="46" r="2.2" fill="#d7f5ff" opacity=".59"/>
     <circle cx="58" cy="62" r="3.4" fill="#d7f5ff" opacity=".4"/>
    </g>
   </g>` : ''}
   <path class="nutrition-glass-outline" d="M8 13l11 108q29 15 58 0L88 13" fill="none" stroke="currentColor" stroke-width="2.1"/>
   <ellipse cx="48" cy="13" rx="40" ry="7.5" fill="none" stroke="currentColor" stroke-width="2.1"/>
   <path d="m17 33 7 66" stroke="#f5fbff" stroke-linecap="round" stroke-width="4.4" opacity=".69"/>
   <path d="m78 30-6 58" stroke="#a9e3fc" stroke-linecap="round" stroke-width="2" opacity=".64"/>
  </svg>`;
 }

 function hydration(items) {
  const prefs = records.find(item => item.kind === 'prefs');
  const capacity = prefs?.volume || 250;
  const volume = items.reduce((sum,row) => sum+row.volume,0);
  const cups = items.filter(row => row.container === 'glass');
  const selected = items.find(row => row.id === recentWater) || items.at(-1);
  const fill = selected ? Math.min(1,selected.volume / capacity) : 0;
  const animate = Boolean(recentWater && selected?.id === recentWater);
  recentWater = '';
  return `<section class="card nutrition-water" aria-labelledby="nutrition-water-title">
   <div class="nutrition-water-title"><h3 id="nutrition-water-title">Minha hidratação</h3>
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M13 3c3 4 7 8 7 12a6 6 0 0 1-11 3M6 6c1.5 2 4 4.5 4 7a4 4 0 0 1-8 0c0-2.5 2.5-5 4-7Z"/></svg>
   </div>
   <div class="nutrition-water-total" role="status"><strong>${volume.toLocaleString('pt-BR')} mL</strong><span>${day === core.today() ? 'Volume registrado hoje' : 'Volume registrado neste dia'}</span></div>
   <div class="nutrition-water-illustration">${glass('nutrition-featured-glass',fill,{animate})}</div>
   ${cups.length ? `<div class="nutrition-water-cups" aria-hidden="true">${cups.slice(-12).map((cup,index) => glass('nutrition-cup-'+index,Math.min(1,cup.volume/capacity),{small:true,animate:animate && cup.id === selected.id})).join('')}</div>` : ''}
   <div class="nutrition-water-stepper">
    <button type="button" class="secondary" data-n-action="last-glass" aria-label="Excluir o último copo registrado" ${cups.length ? '' : 'disabled'}>−</button>
    <p class="nutrition-water-count">${cups.length} ${cups.length === 1 ? 'copo registrado' : 'copos registrados'}</p>
    <button type="button" class="secondary" data-n-action="glass" aria-label="Registrar um copo de ${capacity} mL">+</button>
   </div>
   <button type="button" class="primary full" data-n-action="glass">+ Registrar um copo de ${capacity} mL</button>
   ${button('bottle','Registrar uma garrafa de '+(prefs?.bottle || 500)+' mL')}
  </section>`;
 }

 const button = (id, label, style='secondary') => `<button type="button" class="${style}" data-n-action="${id}">${label}</button>`;
 const field = (name,label,value='',type='text',extra='') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
 const notes = (name,label,value='') => `<label>${label}<textarea name="${name}" maxlength="2000">${esc(value)}</textarea></label>`;

 let shoppingList = '', listEditing = null, recovery = null;
 const portions = new Map();
 function activeList() {
  const lists = records.filter(row => row.kind === 'list');
  return lists.find(row => row.id === shoppingList);
 }

 function listControls() {
  const lists = records.filter(row => row.kind === 'list');
  const list = activeList();
  return `<section class="card nutrition-form"><h3>Listas de compras</h3>
   <label>Lista atual<select data-n-lists><option value="">Lista original</option>
   ${lists.map(row => `<option value="${esc(row.id)}" ${row === list ? 'selected' : ''}>${esc(row.title)}${row.flag ? ' (arquivada)' : ''}</option>`).join('')}</select></label>
   <div class="nutrition-actions">${button('list-new','Nova lista')}${list ? button('list-edit','Renomear')+button('list-copy','Duplicar lista')+button('list-archive',list.flag ? 'Restaurar' : 'Arquivar') : ''}</div>
   ${listEditing !== null ? `<form class="nutrition-list-form">${field('title','Nome da lista',listEditing === 'new' ? '' : list?.title,'text','maxlength="160" required')}<button class="primary">Salvar lista</button></form>` : ''}</section>`;
 }

 function scaledIngredients(row) {
  const target = portions.get(row.id);
  if (!target || !row.servings || target === row.servings) return row.ingredients;
  return (row.ingredients || '').split('\n').map(line => {
   const match = line.match(/^(\s*)(\d+(?:[.,]\d+)?(?:\s+\d+\/\d+|\/\d+)?)(?=\s|$)/);
   if (!match) return line;
   const parts = match[2].split(/\s+/);
   const value = parts.reduce((sum,part) => {
    const [number,denominator] = part.replace(',','.').split('/').map(Number);
    return sum+(denominator === undefined ? number : number/denominator);
   },0);
   if (!Number.isFinite(value)) return line;
   const scaled = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3}).format(value*target/row.servings);
   return match[1]+scaled+line.slice(match[0].length);
  }).join('\n');
 }

 function form(row) {
  const prefs = records.find(item => item.kind === 'prefs') || {};
  const type = row.type || prefs.type || mealTypes[0];
  const common = ['plan','meal','water'].includes(tab) ? field('date','Data',row.day || day,'date','required') : '';
  const title = tab === 'water' || tab === 'prefs' ? '' : field('title',tab === 'meal' ? 'O que você comeu?' : 'Nome',row.title,'text','required maxlength="160"');
  const details = {
   meal: field('type','Tipo de refeição',type,'text','list="nutrition-meals" maxlength="60"') +
    `<datalist id="nutrition-meals">${mealTypes.map(name => `<option value="${name}"></option>`).join('')}</datalist>` +
    field('time','Horário',row.time,'time') + notes('ingredients','Alimentos e porções (opcional)',row.ingredients) + notes('detail','Observações',row.detail),
   water: field('volume','Volume (mL)',row.volume || prefs.volume || 250,'number','min="1" max="5000" required') + field('time','Horário',row.time,'time'),
   plan: field('type','Tipo de refeição',type,'text','maxlength="60"') + notes('ingredients','Ingredientes (um por linha)',row.ingredients) + notes('detail','Observações',row.detail),
   recipe: field('category','Categoria',row.category,'text','maxlength="80"') +
    field('servings','Porções',row.servings,'number','min="1" max="999"') + field('minutes','Tempo de preparo (min)',row.minutes,'number','min="1" max="999"') +
    notes('ingredients','Ingredientes (um por linha, com quantidade no início)',row.ingredients) + notes('detail','Modo de preparo e observações',row.detail) + field('allergens','Alergênicos informados',row.allergens,'text','maxlength="160"'),
   shop: field('category','Categoria',row.category,'text','maxlength="80"') + field('quantity','Quantidade e unidade',row.quantity,'text','maxlength="80"'),
   food: field('category','Categoria',row.category,'text','maxlength="80"') + field('aliases','Outros nomes',row.aliases,'text','maxlength="160"') + field('quantity','Porção usual',row.quantity,'text','maxlength="80"'),
   prefs: field('type','Tipo de refeição preferido',row.type,'text','maxlength="60"') + field('volume','Copo padrão (mL)',row.volume || 250,'number','min="1" max="5000" required') +
    field('bottle','Garrafa padrão (mL)',row.bottle || 500,'number','min="1" max="5000" required') + notes('detail','Preferências alimentares',row.detail)
  };
  const photo = ['meal','recipe'].includes(tab) && cloud.hasConsent('photos')
   ? `<label>Fotografia privada<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <img data-n-preview alt="Prévia da foto" hidden>
      ${row.photo ? '<label><input type="checkbox" name="removePhoto"> Remover fotografia</label>' : ''}`
   : '';
  return `<form class="card nutrition-form"><h3>${row.id ? 'Editar registro' : 'Adicionar registro'}</h3>
   ${common}${title}${details[tab]}${photo}<div class="nutrition-actions"><button class="primary" type="submit">Salvar</button>${button('cancel','Cancelar')}</div></form>`;
 }

 function listing(row) {
  const id = esc(row.id);
  const info = [row.type,row.time,row.category,row.quantity,row.servings && row.servings+' porções',row.minutes && row.minutes+' min',row.allergens && 'Alergênicos: '+row.allergens].filter(Boolean);
  return `<article class="card nutrition-entry"><h3>${esc(row.kind === 'water' ? row.volume+' mL' : row.title)}</h3>
   <p class="sub">${esc(info.join(' · '))}</p>${row.servings && row.kind === 'recipe' ? `<label>Ajustar porções<input type="number" min="1" max="999" value="${portions.get(row.id) || row.servings}" data-n-portions="${id}"></label>` : ''}${row.ingredients ? `<p data-n-ingredients>${esc(scaledIngredients(row))}</p>` : ''}
   ${row.detail ? `<p>${esc(row.detail)}</p>` : ''}<div class="nutrition-actions">
   ${row.photo && cloud.hasConsent('photos') ? button('photo:'+id,'Abrir foto') : ''}
   ${button('edit:'+id,'Editar')}${button('delete:'+id,'Excluir')}
   ${['meal','plan','recipe'].includes(row.kind) ? button('copy:'+id,'Duplicar') : ''}
   ${row.kind === 'shop' ? button('flag:'+id,row.flag ? 'Desmarcar comprado' : 'Marcar comprado') : ''}
   ${['food','recipe'].includes(row.kind) ? button('flag:'+id,row.flag ? 'Remover favorito' : 'Favoritar') : ''}
   ${['plan','recipe'].includes(row.kind) ? button('meal:'+id,'Copiar para diário') : ''}
   ${row.kind === 'recipe' ? button('plan:'+id,'Adicionar ao plano')+button('ingredients:'+id,'Enviar para compras') : ''}
   </div></article>`;
 }

 function history() {
  const rows = week(day).map(date => {
   const matching = records.filter(row => row.day === date);
   const meals = matching.filter(row => row.kind === 'meal').length;
   const water = matching.filter(row => row.kind === 'water').reduce((sum,row) => sum+row.volume,0);
   return {date,meals,water};
  });
  const maxMeals = Math.max(1,...rows.map(row => row.meals));
  const maxWater = Math.max(1,...rows.map(row => row.water));
  return `<section class="card"><h3>Registros da semana</h3>${rows.map(({date,meals,water}) =>
   `<div class="nutrition-history"><b>${date.slice(8)}/${date.slice(5,7)}</b>
   <label>${meals} refeições <meter min="0" max="${maxMeals}" value="${meals}"></meter></label>
   <label>${water} mL <meter min="0" max="${maxWater}" value="${water}"></meter></label></div>`).join('')}</section>`;
 }

 function daySummary() {
  const rows = records.filter(row => row.day === day);
  const meals = rows.filter(row => row.kind === 'meal').length;
  const plans = rows.filter(row => row.kind === 'plan').length;
  const water = rows.filter(row => row.kind === 'water').reduce((sum,row) => sum+row.volume,0);
  return `<section class="card nutrition-day" aria-label="Resumo do dia">
   <div><strong>${meals}</strong><span>Refeições</span></div>
   <div><strong>${water.toLocaleString('pt-BR')} mL</strong><span>Água</span></div>
   <div><strong>${plans}</strong><span>Planejadas</span></div>
  </section>`;
 }

 function render(root) {
  if (!root || !account) return;
  closePhoto?.();
  const heading = '<header class="nutrition-heading"><button class="text-btn" data-go="inicio" aria-label="Voltar ao início">←</button><h1 id="nutrition-title">Minha alimentação</h1></header>';
  const status = error ? `<p role="alert">${esc(error)}</p>${button('reload','Atualizar registros')}` : '';
  if (!records) {
   root.innerHTML = heading + (status || '<p role="status">Carregando registros…</p>');
   return;
  }
  const allowed = cloud.hasConsent('health') && cloud.hasConsent('terms');
  const days = week(day);
  const items = records.filter(row => row.kind === tab && (!['plan','meal','water'].includes(tab) || row.day === day));
  if (tab === 'shop') {
   items.splice(0,items.length,...items.filter(row => (row.listId || '') === shoppingList));
   items.sort((a,b) => (a.category || '').localeCompare(b.category || '','pt-BR'));
  }
  if (['food','recipe'].includes(tab)) items.sort((a,b) => Number(Boolean(b.flag))-Number(Boolean(a.flag)));
  const bought = items.filter(row => row.flag).length;
  const filter = ['food','recipe'].includes(tab) ? '<label>Buscar<input type="search" data-n-search></label>' : '';
  root.innerHTML = heading + `<nav class="nutrition-actions" aria-label="Áreas de alimentação">${Object.entries(labels).map(([key,title]) =>
   `<button class="${tab === key ? 'primary' : 'secondary'}" data-n-tab="${key}" aria-pressed="${tab === key}">${title}</button>`).join('')}</nav>`
   + status + (navigator.onLine ? '' : '<p role="status">Sem conexão. Alterações estão indisponíveis.</p>')
   + (!allowed ? '<p role="status">Para gravar, revise seus consentimentos em <button class="text-btn" data-go="permissoes">Permissões</button>.</p>' : '')
   + `<section aria-label="${labels[tab]}" ${pending ? 'aria-busy="true"' : ''}><fieldset ${pending ? 'disabled' : ''}>`
   + (['meal','water','plan','history'].includes(tab) ? `<div class="nutrition-actions">${button('prev','Semana anterior')}${field('day','Dia',day,'date')}${button('next','Próxima semana')}${button('today','Hoje')}</div>${selectDays(days)}` : '')
   + (tab === 'meal' ? daySummary() + hydration(records.filter(row => row.kind === 'water' && row.day === day)) : '')
   + (tab === 'water' ? hydration(items) : '')
   + (tab === 'shop' ? listControls() : '')
   + (tab === 'history' ? history() : (editing ? form(records.find(row => row.id === editing) || {}) : tab === 'shop' && activeList()?.flag ? '' : button('add',tab === 'prefs' ? 'Editar preferências' : 'Adicionar'))
      + (tab === 'plan' ? button('week-shop','Gerar lista de compras') + button('copy-day','Copiar dia para amanhã') + button('copy-week','Copiar para próxima semana') : '')
      + (tab === 'shop' ? `<p>${bought} de ${items.length} itens comprados</p><progress max="${Math.max(1,items.length)}" value="${bought}"></progress>` : '')
      + filter + (tab === 'prefs' ? '' : `<div data-n-list>${items.map(listing).join('') || '<p class="sub">Nenhum registro nesta seção.</p>'}</div>`))
   + '</fieldset></section>'
   + `<details><summary>Meus dados de alimentação</summary><div class="nutrition-actions">${button('export','Exportar registros')}${photoExportButtons()}${button('clean-photos','Limpar fotos sem registro')}${recovery ? button('retry-photo','Retomar envio da foto') : ''}${button('erase','Excluir todos os registros')}</div></details>`;
 }

 async function run(action, next, media = {}) {
  if (!account || pending) return;
  if (action !== 'read' && !navigator.onLine) return;
  const owner = account;
  const lock = {};
  pending = lock;
  error = '';
  render(document.querySelector('#nutrition'));
  try {
   if (media.file || media.blob) {
    const blob = media.blob || await encodePhoto(media.file,{maxBytes:8*1024*1024,edge:1024,quality:.78});
    if (owner !== account || pending !== lock) return;
    recovery = {next,media:{...media,file:null,blob},revision,generation};
    await cloud.nutritionPhoto('upload',media.id,blob);
    if (owner !== account || pending !== lock) return;
   }
   let result;
   try {
    result = await cloud.nutrition(action,next,revision,generation);
   } catch (failure) {
    if (!media.blob && !media.file) throw failure;
    const checked = await cloud.nutrition('read');
    if (!checked?.records?.some(item => item.photo === media.id)) throw failure;
    next = checked.records;
    result = checked;
   }
   if (owner !== account || pending !== lock) return;
   if (action === 'read') {
    records = result?.records || [];
    if (shoppingList && !activeList()) shoppingList = '';
    editing = '';
    revision = result?.revision || 0;
    generation = result?.generation || null;
   } else if (action === 'save') {
    records = next;
    recovery = null;
    listEditing = null;
    if (shoppingList && !activeList()) shoppingList = '';
    recentWater = media.waterId || '';
    revision = result.revision;
    generation = result.generation;
    editing = '';
   } else {
    records = [];
    revision = 0;
    generation = null;
    editing = '';
   }
  } catch (failure) {
   if (owner === account && pending === lock && /^Os dados mudaram/.test(failure.message)) recovery = null;
   if (owner === account && pending === lock)
    error = /^Os dados mudaram/.test(failure.message) ? failure.message : 'Não foi possível confirmar a operação. Confira a conexão e atualize os registros.';
  } finally {
   if (owner === account && pending === lock) {
    pending = null;
    render(document.querySelector('#nutrition'));
    const homeSummary = document.querySelector('[data-n-home-summary]');
    if (homeSummary && records) {
     homeSummary.innerHTML = summary();
    }
   }
  }
 }

 function change(root) {
  render(root);
  root.querySelector('form input, form textarea, [aria-pressed="true"]')?.focus();
 }

 function newRow(kind, fields) {
  return {id:crypto.randomUUID(),kind,day,...fields};
 }

 function ingredients(rows) {
  const existing = new Set(records.filter(row => row.kind === 'shop' && (row.listId || '') === shoppingList).map(row => row.title.toLocaleLowerCase('pt-BR')));
  const additions = [];
  for (const row of rows) {
   for (const line of (scaledIngredients(row) || '').split('\n')) {
    const title = line.trim().slice(0,160);
    const key = title.toLocaleLowerCase('pt-BR');
    if (title && !existing.has(key)) {
     existing.add(key);
     additions.push(newRow('shop',{title,source:row.id,listId:shoppingList}));
    }
   }
  }
  return additions;
 }

 const photoBatchSize = 20;
 function photoExportButtons() {
  const count = records.filter(row => row.photo).length;
  return Array.from({length:Math.ceil(count/photoBatchSize)},(_,index) =>
   button('export-photos:'+index, count <= photoBatchSize ? 'Exportar com fotos' : 'Fotos • lote '+(index+1))).join('');
 }

 function downloadExport(data, suffix='') {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.href = url;
  link.download = 'neopep-alimentacao'+suffix+'.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
 }

 async function exportRecords(includePhotos,batch=0) {
  if (pending || !records) return;
  const grouped = Object.fromEntries([...Object.keys(labels).filter(kind => kind !== 'history'),'list']
   .map(kind => [kind,records.filter(row => row.kind === kind)]));
  const data = {version:2,exportedAt:new Date().toISOString(),records:grouped};
  if (!includePhotos) return downloadExport(data);
  const owner = account;
  const lock = {};
  pending = lock;
  render(document.querySelector('#nutrition'));
  try {
   const photos = records.filter(item => item.photo);
   data.batch = {number:batch+1,total:Math.ceil(photos.length/photoBatchSize)};
   data.photos = {};
   data.unavailablePhotos = [];
   for (const row of photos.slice(batch*photoBatchSize,(batch+1)*photoBatchSize)) {
    try {
     const blob = await cloud.nutritionPhoto('open',row.photo);
     if (owner !== account || pending !== lock) return;
     const bytes = new Uint8Array(await blob.arrayBuffer());
     let binary = '';
     for (let offset=0; offset<bytes.length; offset+=8192)
      binary += String.fromCharCode(...bytes.subarray(offset,offset+8192));
     data.photos[row.photo] = {mime:'image/jpeg',base64:btoa(binary)};
    } catch {
     data.unavailablePhotos.push(row.photo);
    }
    if (owner !== account || pending !== lock) return;
   }
   downloadExport(data,'-fotos-lote-'+(batch+1));
  } finally {
   if (owner === account && pending === lock) {
    pending = null;
    render(document.querySelector('#nutrition'));
   }
  }
 }

 async function cleanPhotos(root) {
  const owner = account;
  const lock = {};
  pending = lock;
  render(root);
  try {
   const count = await cloud.nutritionCleanPhotos();
   if (owner === account && pending === lock) error = count
    ? 'Limpeza solicitada para '+count+' fotografias sem registro.'
    : 'Nenhuma fotografia sem registro apta para limpeza.';
  } catch {
   if (owner === account && pending === lock) error = 'Não foi possível confirmar a limpeza.';
  } finally {
   if (owner === account && pending === lock) {
    pending = null;
    render(document.querySelector('#nutrition'));
   }
  }
 }

 async function openPhoto(row, root) {
  const owner = account;
  try {
   const blob = await cloud.nutritionPhoto('open',row.photo);
   if (owner !== account || !root.isConnected) return;
   closePhoto?.();
   const dialog = document.createElement('dialog');
   const url = URL.createObjectURL(blob);
   dialog.innerHTML = '<form method="dialog"><button class="secondary">Fechar</button></form><img alt="Fotografia do registro">';
   dialog.querySelector('img').src = url;
   const close = () => { URL.revokeObjectURL(url); dialog.remove(); closePhoto = null; };
   closePhoto = close;
   dialog.addEventListener('close',close,{once:true});
   root.append(dialog);
   dialog.showModal();
  } catch {
   if (owner === account && root.isConnected) {
    error = 'Não foi possível abrir a fotografia.';
    render(root);
   }
  }
 }

 function act(command, root) {
  if (pending) return;
  const [action,id] = command.split(':');
  if (!navigator.onLine && !['add','cancel','edit','export','prev','next'].includes(action)) return;
  const row = records?.find(item => item.id === id);
  if (action === 'reload') return run('read');
  if (action === 'export' || action === 'export-photos') return exportRecords(action === 'export-photos',Number(id)||0);
  if (action === 'clean-photos') return cleanPhotos(root);
  if (action === 'retry-photo' && recovery) {
   if (revision === recovery.revision && generation === recovery.generation)
    return run('save',recovery.next,recovery.media);
   recovery = null;
   error = 'Os registros mudaram. Selecione novamente a fotografia.';
   return render(root);
  }
  if (action === 'erase' && confirm('Excluir todos os seus registros de alimentação?')) return run('erase');
  const list = activeList();
  if (action === 'list-new' || action === 'list-edit') {
   editing = '';
   listEditing = action === 'list-new' ? 'new' : list?.id || null;
   return change(root);
  }
  if (action === 'list-archive' && list) {
   editing = '';
   return run('save',records.map(item => item === list ? {...list,flag:!list.flag} : item));
  }
  if (action === 'list-copy' && list) {
   const copy = newRow('list',{title:('Cópia de '+list.title).slice(0,160)});
   const items = records.filter(item => item.kind === 'shop' && item.listId === list.id)
    .map(item => ({...item,id:crypto.randomUUID(),listId:copy.id,flag:false}));
   return run('save',[...records,copy,...items]);
  }
  if (tab === 'shop' && list?.flag && ['add','edit','delete','flag'].includes(action)) return;
  if (action === 'add') editing = records.find(row => tab === 'prefs' && row.kind === tab)?.id || 'new';
  if (action === 'cancel') editing = '';
  if (action === 'edit' && row) editing = row.id;
  if (action === 'today') day = core.today();
  if (action === 'next' || action === 'prev') day = moveDate(day, action === 'next' ? 7 : -7);
  if (action === 'delete' && row && confirm('Excluir este registro?')) return run('save',records.filter(item => item !== row));
  if (action === 'photo' && row?.photo) return openPhoto(row,root);
  if (action === 'flag' && row) return run('save',records.map(item => item === row ? {...row,flag:!row.flag} : item));
  if (action === 'copy' && row) return run('save',[...records,{...row,id:crypto.randomUUID(),day,source:'',photo:undefined}]);
  if (action === 'meal' && row && confirm('Copiar para o diário no dia selecionado?')) {
   if (records.some(item => item.kind === 'meal' && item.source === id && item.day === day)) return;
   return run('save',[...records,newRow('meal',{title:row.title,ingredients:scaledIngredients(row),type:row.type,source:id})]);
  }
  if (action === 'plan' && row) return run('save',[...records,newRow('plan',{title:row.title,ingredients:scaledIngredients(row),source:id})]);
  if (action === 'copy-day' || action === 'copy-week') {
   const dates = action === 'copy-day' ? [day] : week(day);
   const offset = action === 'copy-day' ? 1 : 7;
   const additions = records.filter(item => item.kind === 'plan' && dates.includes(item.day))
    .filter(item => !records.some(other => other.kind === 'plan' && other.source === item.id && other.day === moveDate(item.day,offset)))
    .map(item => newRow('plan',{...item,id:crypto.randomUUID(),day:moveDate(item.day,offset),source:item.id}));
   if (additions.length) return run('save',[...records,...additions]);
  }
  if (action === 'week-shop' || (action === 'ingredients' && row)) {
   if (activeList()?.flag) {
    error = 'Selecione uma lista ativa em Compras.';
    return render(root);
   }
   const dates = week(day);
   const items = ingredients(row ? [row] : records.filter(item => item.kind === 'plan' && dates.includes(item.day)));
   if (items.length) return run('save',[...records,...items]);
  }
  if (action === 'last-glass') {
   const last = records.findLast(item => item.kind === 'water' && item.day === day && item.container === 'glass');
   if (last && confirm('Excluir o último copo registrado neste dia?')) return run('save',records.filter(item => item !== last));
  }
  if (action === 'glass' || action === 'bottle') {
   const prefs = records.find(item => item.kind === 'prefs');
   const volume = action === 'glass' ? prefs?.volume || 250 : prefs?.bottle || 500;
   const time = new Date().toTimeString().slice(0,5);
   const row = newRow('water',{volume,container:action,time});
   return run('save',[...records,row],{waterId:row.id});
  }
  change(root);
 }

 function mount(encoder) {
  encodePhoto = encoder;
  if (!api.enabled || !account) return;
  const root = document.querySelector('#nutrition');
  if (!root) {
   closePhoto?.();
   if (document.querySelector('[data-n-home-summary]') && !records && !pending && !error && navigator.onLine) void run('read');
   return;
  }
  render(root);
  root.onclick = event => {
   const control = event.target.closest('button');
   if (!control) return;
   if (control.dataset.nTab) {
    tab = control.dataset.nTab;
    editing = '';
    change(root);
   } else if (control.dataset.nDay) {
    day = control.dataset.nDay;
    editing = '';
    change(root);
   } else if (control.dataset.nAction) act(control.dataset.nAction,root);
  };
  root.onchange = event => {
   if (event.target.matches('[data-n-lists]')) {
    shoppingList = event.target.value;
    editing = '';
    listEditing = null;
    return change(root);
   }
   if (event.target.matches('[data-n-portions]') && event.target.validity.valid && event.target.value) {
    const row = records.find(item => item.id === event.target.dataset.nPortions);
    if (!row) return;
    portions.set(row.id,Number(event.target.value));
    const ingredients = event.target.closest('article').querySelector('[data-n-ingredients]');
    if (ingredients) ingredients.textContent = scaledIngredients(row);
    return;
   }
   if (event.target.name === 'photo') {
    const file = event.target.files[0], preview = root.querySelector('[data-n-preview]');
    preview.hidden = true;
    preview.removeAttribute('src');
    if (file && file.size <= 8*1024*1024 && ['image/jpeg','image/png','image/webp'].includes(file.type)) {
     const url = URL.createObjectURL(file);
     preview.onload = preview.onerror = () => URL.revokeObjectURL(url);
     preview.src = url;
     preview.hidden = false;
    }
   }
   if (event.target.name === 'day' && event.target.value) {
    day = event.target.value;
    editing = '';
    change(root);
   }
  };
  root.oninput = event => {
   if (!event.target.matches('[data-n-search]')) return;
   const query = event.target.value.trim().toLocaleLowerCase('pt-BR');
   const items = records.filter(row => row.kind === tab && [row.title,row.aliases,row.category].some(value => value?.toLocaleLowerCase('pt-BR').includes(query)));
   root.querySelector('[data-n-list]').innerHTML = items.map(listing).join('') || '<p>Nenhum resultado.</p>';
  };
  root.onsubmit = event => {
   if (event.target.matches('.nutrition-list-form')) {
    event.preventDefault();
    if (pending) return;
    const title = String(new FormData(event.target).get('title') || '').trim();
    if (!title) return;
    const list = activeList();
    return run('save',listEditing === 'new'
     ? [...records,newRow('list',{title})]
     : records.map(item => item === list ? {...list,title} : item));
   }
   if (!event.target.matches('.nutrition-form')) return;
   event.preventDefault();
   if (pending) return;
   const current = records.find(item => item.id === editing);
   const fields = new FormData(event.target);
   const photo = fields.get('photo');
   const removePhoto = fields.has('removePhoto');
   fields.delete('photo');
   fields.delete('removePhoto');
   const data = Object.fromEntries([...fields].map(([key,value]) => [key,value.trim()]));
   if (photo?.size && !['image/jpeg','image/png','image/webp'].includes(photo.type)) {
    error = 'Selecione uma fotografia JPEG, PNG ou WebP.';
    render(root);
    return;
   }
   if ('title' in data && !data.title) return;
   if (data.date) {
    day = data.date;
    delete data.date;
   }
   for (const key of ['volume','bottle','minutes','servings']) if (data[key]) data[key] = Number(data[key]);
   const row = current ? {...current,...data,day} : newRow(tab,data);
   if (tab === 'shop') row.listId = shoppingList;
   if (photo?.size) row.photo = crypto.randomUUID();
   else if (removePhoto) delete row.photo;
   void run('save',current ? records.map(item => item === current ? row : item) : [...records,row],
    {file:photo?.size ? photo : null,id:row.photo,waterId:tab === 'water' ? row.id : ''});
  };
  if (!records && !pending && !error) void run('read');
 }

 const api = {
  get enabled(){
   const config = window.NEO_CONFIG;
   return Boolean(config?.nutritionProductionEnabled === true &&
    config.supabaseUrl === 'https://cpslafpzjtbpmoxxysaa.supabase.co' &&
    window.location?.origin === 'https://app.neopep.com.br');
  },
  session,home,view,mount
 };
 window.NeoNutrition = api;
})();
