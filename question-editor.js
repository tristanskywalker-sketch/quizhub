import {ONLINE_API_URL,FIREBASE_CONFIG} from './config.js';

const CACHE='qh-question-edits-v65', OLD='qh-classifications-v64';
const publicBank=new Map(), poolCache=new WeakMap();
let revision=0, pending=null, admin=false, auth=null, adminUid=null;
const read=k=>{try{const r=JSON.parse(localStorage.getItem(k)||'[]');return Array.isArray(r)?r:[];}catch{return [];}};
const toMap=rows=>new Map(rows.filter(r=>r&&typeof r.question_id==='string').map(r=>[r.question_id,r]));
let edits=toMap(read(CACHE)), classifications=toMap(read(OLD));
const saveCache=()=>{try{localStorage.setItem(CACHE,JSON.stringify([...edits.values()]));localStorage.setItem(OLD,JSON.stringify([...classifications.values()]));}catch{}};
export const categories=['Geografi','Sport','Musikk','Historie','Film','TV-serier','TV-spill','Brettspill','Litteratur','Mat og drikke','Naturvitenskap','Dyr og natur','Norge','Språk og ord','Teknologi','Kunst og kultur','Kjendiser','Mytologi og religion','Samfunn og politikk','Spill og underholdning','Fotball','Norske spillere','Utenlandske spillere','Blandet'];
const levelNames={easy:'Enkel',medium:'Middels',hard:'Vanskelig'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const publicFields=['question','answer','category','difficulty','acceptedAnswers','clues','yearClues','yearRange','bonusAnswer','quote','fact','hint','editLearningRevision'];
export function registerPublicQuestions(rows,defaultCategory=''){
 for(const q of rows||[])if(q?.id&&!publicBank.has(q.id))publicBank.set(q.id,{q,defaultCategory});
}
export function publicQuestion(id,includeDeleted=false){
 const entry=publicBank.get(id);if(!entry)return null;
 const e=edits.get(id), c=classifications.get(id);
 if(e?.deleted&&!includeDeleted)return null;
 const result={...entry.q};
 if(c){if(typeof c.category==='string')result.category=c.category;if(levelNames[c.difficulty])result.difficulty=c.difficulty;}
 if(e)for(const k of publicFields)if(Object.hasOwn(e,k))result[k]=e[k];
 return includeDeleted?{...result,deleted:!!e?.deleted}:result;
}
export function editedPool(rows,defaultCategory=''){
 registerPublicQuestions(rows,defaultCategory);
 const cached=poolCache.get(rows);if(cached?.revision===revision)return cached.value;
 const value=rows.flatMap(q=>{const a=q.id?publicQuestion(q.id):q;return a?[a]:[];});
 poolCache.set(rows,{revision,value});return value;
}
export function applyClassifications(rows){
 if(!Array.isArray(rows))return;
 for(const row of rows)if(row?.question_id)classifications.set(row.question_id,row);
 revision++;saveCache();
}
async function api(action,params={},user=null){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),user?12000:3500);
 try{
  const headers={'Content-Type':'application/json'};
  if(user)headers.Authorization='Bearer '+await user.getIdToken();
  const response=await fetch(ONLINE_API_URL.replace(/\/$/,'')+'/api',{method:'POST',headers,body:JSON.stringify({action,params}),signal:ctl.signal});
  const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'Serverfeil '+response.status);
  return body.data;
 }finally{clearTimeout(timer);}
}
export async function refreshQuestionEdits(){
 if(pending)return pending;
 pending=(async()=>{
  const [c,e]=await Promise.allSettled([api('classifications_list'),api('question_edits_list')]);
  let changed=false;
  if(c.status==='fulfilled'&&Array.isArray(c.value)){classifications=toMap(c.value);changed=true;}
  if(e.status==='fulfilled'&&Array.isArray(e.value)){edits=toMap(e.value);changed=true;}
  if(changed){revision++;saveCache();}
  return c.status==='fulfilled'&&Array.isArray(c.value)&&e.status==='fulfilled'&&Array.isArray(e.value);
 })();
 try{return await pending;}finally{pending=null;}
}
export function isQuestionAdmin(){return admin;}
export function setQuestionAdmin(profile,user){
 admin=Boolean(user?.emailVerified&&profile?.username==='kristian');adminUid=admin?user.uid:null;return admin;
}
export async function checkQuestionAdmin(){
 try{
  const [{getApps,getApp,initializeApp},{getAuth}]=await Promise.all([import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js')]);
  auth=getAuth(getApps().length?getApp():initializeApp(FIREBASE_CONFIG));
  await auth.authStateReady();
  const user=auth.currentUser;
  if(!user?.emailVerified){setQuestionAdmin(null,null);return false;}
  const profile=await api('profile',{},user);
  if(auth.currentUser?.uid!==user.uid){setQuestionAdmin(null,null);return false;}
  return setQuestionAdmin(profile,user);
 }catch{setQuestionAdmin(null,null);return false;}
}
async function adminApi(action,params={}){
 if(!await checkQuestionAdmin()||!auth?.currentUser||auth.currentUser.uid!==adminUid)throw new Error('Logg inn som administrator (kristian).');
 return api(action,params,auth.currentUser);
}
export function editQuestionButton(q){
 return admin&&q?.id?'<button type="button" class="btn ghost" data-qh-edit="'+esc(q.id)+'">✎ Rediger spørsmål</button>':'';
}
export function questionAdminButton(){
 return admin?'<button type="button" class="btn ghost" data-qh-admin>Spørsmålsadministrasjon</button>':'';
}
let dialog=null;
function modal(title){
 if(dialog?.open)dialog.close();dialog?.remove();
 dialog=document.createElement('dialog');
 Object.assign(dialog.style,{width:'min(92vw, 680px)',maxHeight:'85vh',overflow:'auto',background:'#18243a',color:'#fff',border:'1px solid #67748e',borderRadius:'16px',padding:'20px'});
 dialog.innerHTML='<div class="roundhead"><h2>'+esc(title)+'</h2><button type="button" class="btn ghost" data-qh-close>Lukk</button></div><div data-qh-body></div>';
 document.body.append(dialog);dialog.querySelector('[data-qh-close]').onclick=()=>dialog.close();const current=dialog;dialog.addEventListener('close',()=>{current.remove();if(dialog===current)dialog=null;},{once:true});dialog.showModal();return dialog.querySelector('[data-qh-body]');
}
function field(key,label,value,lines=1){
 return '<label>'+esc(label)+(lines>1?'<textarea name="'+key+'" rows="'+lines+'">'+esc(value)+'</textarea>':'<input name="'+key+'" value="'+esc(value)+'">')+'</label>';
}
const splitLines=s=>String(s??'').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
function defaultTitle(q){return q.clues?'Hvem eller hva er svaret?':q.quote?'Hvilken film er dette sitatet fra?':'Spørsmål';}
async function openEditor(id){
 const body=modal('Rediger spørsmål');body.textContent='Henter gjeldende spørsmål …';
 try{
  if(!await checkQuestionAdmin())throw new Error('Du har ikke administratortilgang.');
  await refreshQuestionEdits();
  const entry=publicBank.get(id),q=entry?publicQuestion(id,true):await adminApi('question_edit_get',{id});
  if(!q)throw new Error('Spørsmålet finnes ikke.');
  const cat=q.category||entry?.defaultCategory||'Blandet',difficulty=levelNames[q.difficulty]?q.difficulty:'medium';
  const original={question:q.question||defaultTitle(q),answer:q.answer||'',category:cat,difficulty,acceptedAnswers:q.acceptedAnswers||[],...('bonusAnswer'in q?{bonusAnswer:q.bonusAnswer}:{}),...('quote'in q?{quote:q.quote}:{}),...(q.clues?{clues:q.clues}:{}),...(q.yearClues?{yearClues:q.yearClues}:{}),...(q.yearRange?{yearRange:q.yearRange}:{}),...('fact'in q?{fact:q.fact||''}:{}),...('hint'in q?{hint:q.hint||''}:{})};
  const cats=[...new Set([...categories,cat])].sort((a,b)=>a.localeCompare(b,'nb'));
  body.innerHTML='<p class="tiny">'+esc(id)+(q.deleted?' · Slettet':'')+'</p><form class="ol-form" data-qh-form>'+
    field('question','Spørsmål',original.question,3)+field('answer','Fasitsvar',original.answer,2)+field('acceptedAnswers','Alternative godkjente svar (ett per linje)',original.acceptedAnswers.join('\n'),3)+
    '<label>Kategori<select name="category">'+cats.map(v=>'<option value="'+esc(v)+'" '+(v===cat?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>'+
    '<label>Vanskelighetsgrad<select name="difficulty">'+Object.entries(levelNames).map(([v,n])=>'<option value="'+v+'" '+(v===difficulty?'selected':'')+'>'+n+'</option>').join('')+'</select></label>'+
    (Object.hasOwn(original,'clues')?field('clues','Ledetråder / klubber (én per linje)',original.clues.join('\n'),7):'')+
    (Object.hasOwn(original,'yearClues')?field('yearClues','Fem hendelser (én per linje)',original.yearClues.join('\n'),7):'')+
    (Object.hasOwn(original,'yearRange')?field('yearFrom','Godkjent fra år',original.yearRange[0])+field('yearTo','Godkjent til år',original.yearRange[1]):'')+
    (Object.hasOwn(original,'quote')?field('quote','Filmsitat',original.quote,3):'')+
    (Object.hasOwn(original,'bonusAnswer')?field('bonusAnswer','Bonusfasit',original.bonusAnswer,2):'')+
    (Object.hasOwn(original,'fact')?field('fact','Forklaring etter fasit',original.fact,3):'')+
    (Object.hasOwn(original,'hint')?field('hint','Hint etter fasit',original.hint,3):'')+
    '<p class="tiny">Endringer gjelder fremtidige quizer. Kontroller alternative svar og eventuelt årsspenn når du endrer fasiten.</p><div class="actions"><button class="btn" type="submit">Lagre endringer</button></div></form><div class="actions">'+
    '<button type="button" class="btn secondary" data-qh-operation="'+(q.deleted?'restore':'delete')+'">'+(q.deleted?'Gjenopprett spørsmål':'Slett spørsmål')+'</button>'+
    '<button type="button" class="btn ghost" data-qh-operation="reset">Tilbakestill til original</button></div><p role="status" data-qh-status></p>';
  const status=body.querySelector('[data-qh-status]'),form=body.querySelector('form');
  let busy=false;
  async function perform(action,patch={}){
   if(busy)return;busy=true;const buttons=[...body.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);status.textContent='Lagrer …';
   try{
    const saved=await adminApi('question_edit_'+action,{id,publicBank:!!entry,...patch});
    if(saved?.question_id!==id)throw new Error('Serveren bekreftet ikke endringen.');
    if(action==='reset'){edits.delete(id);classifications.delete(id);}
    else if(entry)edits.set(id,saved);
    revision++;saveCache();
    const synced=await refreshQuestionEdits();
    status.textContent=synced?'Lagret permanent.':'Lagret på serveren, men lokal synkronisering må prøves igjen.';
    window.dispatchEvent(new CustomEvent('qh-question-edited',{detail:{id,action,synced}}));
    if(!synced){alert('Endringen er lagret på serveren. Synkroniser igjen før neste quiz.');}const close=body.closest('dialog');if(close?.open)close.close();
   }catch(e){status.textContent=e.message||'Kunne ikke lagre.';buttons.forEach(b=>b.disabled=false);}
   finally{busy=false;}
  }
  form.onsubmit=e=>{
   e.preventDefault();const fd=new FormData(form),patch={};
   for(const k of Object.keys(original)){
    let v;
    if(k==='yearRange'){const a=String(fd.get('yearFrom')).trim(),b=String(fd.get('yearTo')).trim();v=!a&&!b?null:[Number(a),Number(b)];if(v&&(!a||!b||v.some(x=>!Number.isInteger(x))||v[0]>v[1])){status.textContent='Ugyldig årsspenn.';return;}}
    else if(['clues','yearClues','acceptedAnswers'].includes(k))v=splitLines(fd.get(k));
    else v=String(fd.get(k)??'').trim();
    if(JSON.stringify(v)!==JSON.stringify(original[k]))patch[k]=v;
   }
   if(patch.clues&&original.clues.length===5&&patch.clues.length!==5){status.textContent='Behold fem ledetråder i dette formatet.';return;}
   if(!Object.keys(patch).length){status.textContent='Ingen endringer.';return;}
   if(patch.answer&&!confirm('Endre fasiten? Tidligere automatisk innlærte svar for den gamle fasiten brukes ikke med den nye.'))return;
   perform('save',patch);
  };
  body.querySelectorAll('[data-qh-operation]').forEach(b=>b.onclick=()=>{
   const action=b.dataset.qhOperation;
   if(action==='delete'&&!confirm('Fjerne spørsmålet fra alle fremtidige quizer?'))return;
   if(action==='reset'&&!confirm('Tilbakestille alle endringer og gjenopprette originalen?'))return;
   perform(action);
  });
 }catch(e){body.textContent=e.message||'Kunne ikke hente spørsmålet.';}
}
async function openAdmin(){
 const body=modal('Spørsmålsadministrasjon');body.textContent='Henter endrede og slettede spørsmål …';
 try{
  const rows=await adminApi('question_edit_admin_list');
  if(!Array.isArray(rows))throw new Error('Ugyldig serversvar.');
  body.innerHTML='<p class="tiny">Endrede og slettede spørsmål. Åpne et spørsmål for å redigere, gjenopprette eller tilbakestille.</p><label>Søk<input data-qh-search placeholder="Søk i spørsmål, svar eller ID"></label><div data-qh-list></div>';
  const list=body.querySelector('[data-qh-list]');
  function draw(){
   const search=body.querySelector('[data-qh-search]').value.toLowerCase();
   const filtered=rows.map(r=>({...r,...(publicQuestion(r.question_id,true)||{}),question_id:r.question_id,deleted:!!r.deleted})).filter(r=>[r.question_id,r.question,r.answer,r.category].join(' ').toLowerCase().includes(search));
   list.innerHTML=filtered.map(r=>'<div class="panel"><strong>'+esc(r.question||r.answer||r.question_id)+'</strong><p class="tiny">'+esc(r.category||'')+' · '+esc(levelNames[r.difficulty]||'')+(r.deleted?' · Slettet':'')+'</p><button class="btn ghost" type="button" data-qh-edit="'+esc(r.question_id)+'">Åpne</button></div>').join('')||'<p>Ingen treff.</p>';
  }
  body.querySelector('[data-qh-search]').oninput=draw;draw();
 }catch(e){body.textContent=e.message||'Kunne ikke hente endringer.';}
}
if(typeof document!=='undefined')document.addEventListener('click',e=>{
 const el=e.target.closest('[data-qh-edit],[data-qh-admin]');if(!el)return;e.preventDefault();
 if(el.hasAttribute('data-qh-admin'))openAdmin();else openEditor(el.dataset.qhEdit);
});
