import {questionTitle} from './question-title.js';
import {FIREBASE_CONFIG,ONLINE_API_URL} from './config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth,signInWithEmailAndPassword,createUserWithEmailAndPassword,signOut,sendEmailVerification,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {pushPanel,savePush,removePush,refreshPush} from './push-client.js';
let auth, firebaseApp, pushRefreshedUid=null;

const root=document.querySelector('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let session=null,profile=null,screen='home',active=null,questionIndex=0,answers=[],busy=false,notice='';
let friendsData={friends:[],incoming:[],outgoing:[]},friendResults=[];
const INVITE_KEY='quizhub-pending-challenge-invite';
function getPendingInvite(){
 const code=new URL(window.location.href).searchParams.get('join');
 if(code && /^[A-Z2-9]{6,12}$/i.test(code)){
  try{localStorage.setItem(INVITE_KEY,code.toUpperCase());}catch{}
  return code.toUpperCase();
 }
 try{return localStorage.getItem(INVITE_KEY)||'';}catch{return '';}
}
function clearPendingInvite(){
 try{localStorage.removeItem(INVITE_KEY);}catch{}
 const url=new URL(window.location.href);
 url.searchParams.delete('join');url.searchParams.delete('online');
 history.replaceState(null,'',url.pathname+url.search+url.hash);
}
async function shareInvite(url,text){
 try{
  if(navigator.share){await navigator.share({title:'QuizHub',text,url});return 'Delt';}
  if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);return 'Lenken er kopiert!';}
 }catch(e){if(e?.name==='AbortError')return 'Deling avbrutt';}
 window.prompt('Kopier lenken og send den til en venn:',url);
 return 'Kopier lenken fra vinduet.';
}
async function copyInvite(url){
 try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);return 'Invitasjonslenken er kopiert!';}}
 catch{}
 window.prompt('Kopier invitasjonslenken:',url);
 return 'Kopier lenken fra vinduet.';
}
function generalInviteUrl(){const url=new URL(window.location.pathname,window.location.origin);url.searchParams.set('online','1');return url.toString();}
function challengeInviteUrl(){const url=new URL(window.location.pathname,window.location.origin);url.searchParams.set('join',active.code);return url.toString();}
function shell(content){root.innerHTML=`<header class="top"><div class="logo">QUIZ<b>HUB</b><div class="tag">Utfordre venner – spill når det passer</div></div><button class="btn ghost" data-ol="exit">Hjem</button></header><main class="online-layout">${notice?`<div class="notice" role="status">${esc(notice)}</div>`:''}${content}</main>`;}
function button(text,act,props=''){return `<button type="button" class="btn" data-ol="${act}" ${props}>${text}</button>`;}
function err(e){
 const t=String(e?.message||e||'Ukjent feil');
 if(/auth\/(invalid-credential|wrong-password|user-not-found|invalid-email)/i.test(t))return 'Feil e-post eller passord. Kontroller opplysningene og prøv igjen.';
 if(/auth\/too-many-requests/i.test(t))return 'For mange forsøk. Vent litt før du prøver igjen.';
 if(/auth\/(network-request-failed|timeout)/i.test(t))return 'Får ikke kontakt med Firebase. Kontroller internettforbindelsen.';
 if(/failed to fetch|networkerror|load failed|aborterror|timeout/i.test(t))return 'Får ikke kontakt med QuizHub-serveren. Kontroller internettforbindelsen og prøv igjen.';
 return t.replace(/duplicate key[^.]+/i,'Brukernavnet er allerede opptatt.').replace('Invalid login credentials','Feil e-post eller passord.').replace('Email not confirmed','Bekreft e-postadressen før du logger inn.');
}
function connectionIssueView(message){
 screen='connection';
 const user=auth?.currentUser;
 shell(`<h1 class="heading">Pålogget – serveren svarer ikke</h1><div class="panel"><p>Du er logget inn${user?.email?' som <strong>'+esc(user.email)+'</strong>':''}, men QuizHub får ikke hentet spillerprofilen eller utfordringene akkurat nå.</p><p class="notice" role="alert">${esc(message)}</p><p>Dine innloggingsopplysninger er ikke slettet. Prøv å koble til igjen.</p><div class="actions">${button('Prøv servertilkoblingen igjen','retryconnection')}${button('Logg ut','logout','class="btn secondary"')}</div></div>`);
}
function note(text){notice=text;console.warn(text);}
function configured(){return Boolean(FIREBASE_CONFIG.apiKey&&FIREBASE_CONFIG.projectId&&FIREBASE_CONFIG.authDomain&&FIREBASE_CONFIG.appId&&/^https:\/\/[^/]+\.workers\.dev\/?$/.test(ONLINE_API_URL));}
async function rpc(name,params={}){
 const user=auth?.currentUser;if(!user)throw new Error('Du må logge inn.');
 const actions={qh_list:'list',qh_set_username:'set_username',qh_create:'create',qh_join:'join',qh_detail:'detail',qh_submit:'submit',qh_review:'review',qh_friends_list:'friends_list',qh_friends_search:'friends_search',qh_friends_request:'friends_request',qh_friends_respond:'friends_respond',qh_friends_remove:'friends_remove'};
 const map={p_username:'username',p_mode:'mode',p_count:'count',p_hours:'hours',p_invitees:'invitees',p_code:'code',p_id:'id',p_answers:'answers',p_position:'position',p_accept:'accept',p_undo:'undo',p_username_review:'username',p_query:'query',p_uid:'uid'};
 const mapped={};for(const [k,v] of Object.entries(params))mapped[map[k]||k]=v;
 const response=await fetch(ONLINE_API_URL.replace(/\/$/,'')+'/api',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+await user.getIdToken()},body:JSON.stringify({action:actions[name]||name,params:mapped})});
 const body=await response.json().catch(()=>({error:'Ugyldig serversvar'}));if(!response.ok)throw new Error(body.error||'Serverfeil');return body.data;
}
async function getProfile(){if(!auth?.currentUser){profile=null;return;}profile=await rpc('profile');}
async function init(){
 if(!configured()){shell(`<h1 class="heading">Online-utfordringer</h1><div class="panel"><h2>Firebase-oppsett mangler</h2><p>Fyll ut Firebase-verdiene og Cloudflare Worker-adressen i <code>config.js</code>.</p><p>Se <code>README.md</code> i v26-pakken for stegvis oppsett av Firebase Authentication og Cloudflare D1.</p>${button('Tilbake til QuizHub','exit')}</div>`);return;}
 try{
  firebaseApp=initializeApp(FIREBASE_CONFIG);auth=getAuth(firebaseApp);
  await new Promise(resolve=>onAuthStateChanged(auth,()=>resolve(),()=>resolve()));
  if(auth.currentUser){await auth.currentUser.reload();if(!auth.currentUser.emailVerified){await signOut(auth);note('Bekreft e-posten din før du logger inn.');}}
  session=auth.currentUser?{user:{id:auth.currentUser.uid}}:null;
  try{await getProfile();await showHome();}catch(e){note(err(e));connectionIssueView(err(e));}
 }catch(e){note('Kunne ikke starte Firebase: '+err(e));shell(`${button('Prøv igjen','refresh')} ${button('Hjem','exit')}`);}
}
function authView(){shell(`<h1 class="heading">Utfordre venner</h1><p class="sub">Opprett konto én gang, og spill mot venner på hver deres mobil – når det passer.</p><div class="panel"><h2>Logg inn</h2><form id="ol-login" class="ol-form"><label>E-post<input name="email" type="email" autocomplete="email" required></label><label>Passord<input name="password" type="password" autocomplete="current-password" minlength="6" required></label><button class="btn" type="submit">Logg inn</button></form><div class="ol-divider">Ny spiller?</div><h3>Opprett konto</h3><form id="ol-signup" class="ol-form"><label>E-post<input name="email" type="email" autocomplete="email" required></label><label>Passord (minst 6 tegn)<input name="password" type="password" autocomplete="new-password" minlength="6" required></label><button class="btn secondary" type="submit">Registrer konto</button></form><div class="panel" style="background:#25344b;border:1px solid #90a8c9;margin-top:1rem;color:#fff"><strong style="color:#fff">📧 Viktig: Du må bekrefte e-posten din!</strong><p style="color:#fff">Etter registrering sender vi en e-post med en bekreftelseslenke. Åpne e-posten og trykk på lenken <b>før du logger inn</b>.</p><p style="color:#fff">Finner du ikke e-posten? Sjekk <strong>søppelpost/spam</strong> og eventuelt fanen Kampanjer.</p></div><details style="margin-top:1rem"><summary>Ikke mottatt bekreftelsesmail? Send på nytt</summary><form id="ol-resend" class="ol-form" style="margin-top:1rem"><label>E-post<input name="email" type="email" autocomplete="email" required></label><label>Passord<input name="password" type="password" autocomplete="current-password" required></label><button class="btn secondary" type="submit">Send bekreftelsesmail på nytt</button></form></details></div>`);}
function verificationView(email){shell(`<h1 class="heading">📧 Sjekk e-posten din</h1><div class="panel"><h2>Kontoen er opprettet!</h2><p>Vi har sendt en <strong>bekreftelseslenke</strong> til <strong>${esc(email)}</strong>.</p><p>Åpne e-posten og trykk på lenken for å aktivere kontoen. <strong>Du må gjøre dette før du kan spille.</strong></p><p>Finner du ikke meldingen? Sjekk <strong>søppelpost / spam</strong> (og Kampanjer).</p><details><summary>Send bekreftelsesmail på nytt</summary><form id="ol-resend" class="ol-form"><label>E-post<input type="email" name="email" value="${esc(email)}" required></label><label>Passord<input type="password" name="password" autocomplete="current-password" required></label><button class="btn secondary" type="submit">Send på nytt</button></form></details><div class="actions">${button('Jeg har bekreftet – logg inn','loginview')}</div></div>`);}

function usernameView(value=''){
 screen='username';
 shell(`<h1 class="heading">Velg brukernavn</h1><p class="sub">Vennene dine kan invitere deg med dette navnet.</p>
 <div class="panel"><form id="ol-username" class="ol-form"><label>Brukernavn (3–24 bokstaver a–z, tall eller understrek)
 <input name="username" value="${esc(value)}" pattern="[a-zA-Z0-9_]{3,24}" minlength="3" maxlength="24" autocapitalize="none" spellcheck="false" required></label>
 <button class="btn" type="submit">Lagre brukernavn</button></form></div>${button('Logg ut','logout')}`);
}
const olIcons={"swords":"M3 3l7 2 11 11-5 5L5 10z M21 3l-7 2-11 11 5 5 11-11 M3 21l4-4 M21 21l-4-4","hash":"M5 9h14 M4 15h14 M11 3L7 21 M17 3l-4 18","users":"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4","share":"M12 16V3 M7 8l5-5 5 5 M5 13v8h14v-8","refresh":"M20 7v5h-5 M4 17v-5h5 M5 7a8 8 0 0 1 14-1l1 6 M4 12l1 6a8 8 0 0 0 14-1","bell":"M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9 M10 21h4"};
const olIcon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${olIcons[name]}"/></svg>`;
const homeAction=(title,action,icon,primary=false)=>`<button type="button" class="ol-home-action ${primary?'ol-home-primary':''}" data-ol="${action}">${olIcon(icon)}<span>${title}</span></button>`;

const generatorAllowed=()=>Boolean(auth?.currentUser&&profile?.username==='kristian');
let generatorDraft=null, generatorConfig=null;
const generatorLevels=['easy','medium','hard'];
const generatorNames={easy:'Enkel',medium:'Middels',hard:'Vanskelig'};
let generatorPool=null;
let generatorModule=null;
async function generatorInit(){
 if(!generatorAllowed())throw new Error('Ingen tilgang.');
 const m=await import('./data.js?v=64');
 generatorModule=m;
 if(!await m.refreshClassifications())note('Klassifiseringer kunne ikke synkroniseres. Kontroller serveroppdateringen.');
 generatorPool=m.questions.general.filter(q=>q.id&&q.question&&q.answer&&q.category);
 const cats=[...new Set(generatorPool.map(q=>q.category))].sort((a,b)=>a.localeCompare(b,'nb'));
 const initial=Object.fromEntries(cats.map(c=>[c,1]));
 for(const c of ['Geografi','Sport'])if(c in initial)initial[c]=2;
 const n=Object.values(initial).reduce((a,b)=>a+b,0);
 if(!generatorConfig){let saved;try{saved=JSON.parse(localStorage.getItem('qh-generator-template-'+session.user.id));}catch{}
 generatorConfig={counts:Object.fromEntries(cats.map(c=>[c,Math.max(0,Math.min(20,Number(saved?.counts?.[c]??initial[c])||0))])),levels:saved?.levels||{easy:Math.round(n*.6),medium:n-Math.round(n*.6)-1,hard:1},fresh:saved?.fresh!==false,mix:saved?.mix!==false};}
 generatorView();
}
const genHistoryKey=()=> 'qh-generator-history-'+session.user.id;
function genHistory(){try{return JSON.parse(localStorage.getItem(genHistoryKey())||'{}')||{}}catch{return {}}}
function genDifficulty(q){return generatorLevels.includes(q.difficulty)?q.difficulty:'medium'}
function generatorView(){
 if(!generatorAllowed())throw new Error('Ingen tilgang.');
 screen='generator';const cfg=generatorConfig;
 const total=Object.values(cfg.counts).reduce((a,b)=>a+b,0);
 const levelTotal=generatorLevels.reduce((a,k)=>a+Number(cfg.levels[k]||0),0);
 shell(`${button('← Tilbake','home')}<div class="eyebrow">Privat verktøy</div><h1 class="heading">Quizgenerator</h1><p class="sub">Sett sammen din egen allmennquiz.</p><form id="ol-generator" class="panel ol-form"><h2>Kategorier</h2><div class="gen-grid">${Object.entries(cfg.counts).map(([c,n],i)=>`<label class="gen-count"><span>${esc(c)}</span><input type="number" min="0" max="20" step="1" name="cat-${i}" value="${n}" required></label>`).join('')}</div><h2>Vanskelighetsgrad</h2><div class="gen-levels">${generatorLevels.map(k=>`<label>${generatorNames[k]}<input type="number" min="0" max="100" step="1" name="${k}" value="${Number(cfg.levels[k])||0}" required></label>`).join('')}</div><p id="gen-total" aria-live="polite">Kategorier: ${total} · Nivåer: ${levelTotal}</p><button type="button" class="btn secondary" data-ol="genbalance">Fordel nivåer 60 / 35 / 5 %</button><label class="check"><input type="checkbox" name="fresh" ${cfg.fresh?'checked':''}> Unngå tidligere brukte spørsmål</label><label class="check"><input type="checkbox" name="mix" ${cfg.mix?'checked':''}> Bland rekkefølgen</label><div class="actions"><button class="btn" type="submit">Generer quiz</button><button type="button" class="btn secondary" data-ol="gensave">Lagre mal</button></div></form>${generatorDraft?generatorPreview():''}`);
}
function genRead(){
 const f=document.querySelector('#ol-generator');if(!f)return;
 const fd=new FormData(f);const counts=Object.fromEntries(Object.keys(generatorConfig.counts).map((c,i)=>[c,Number(fd.get('cat-'+i))]));
 const levels=Object.fromEntries(generatorLevels.map(k=>[k,Number(fd.get(k))]));
 if(Object.values(counts).some(n=>!Number.isInteger(n)||n<0||n>20)||Object.values(levels).some(n=>!Number.isInteger(n)||n<0||n>100))throw new Error('Bruk hele, gyldige antall.');
 generatorConfig={counts,levels,fresh:fd.has('fresh'),mix:fd.has('mix')};
}
function genOrder(items,hist,fresh){return items.map(q=>({q,r:Math.random()})).sort((a,b)=>(fresh?(Number(hist[a.q.id]||0)-Number(hist[b.q.id]||0)):0)||a.r-b.r).map(x=>x.q)}
// Integral max flow guarantees exact category AND difficulty counts, or reports impossibility.
function genBuild(){
 genRead();const cfg=generatorConfig,cats=Object.keys(cfg.counts),n=Object.values(cfg.counts).reduce((a,b)=>a+b,0);
 if(n<1||n>100||n!==Object.values(cfg.levels).reduce((a,b)=>a+b,0))throw new Error('Velg 1–100 spørsmål og samme total for kategorier og vanskelighetsgrader.');
 const hist=genHistory(),unique=[...new Map(generatorPool.map(q=>[q.id,q])).values()];
 const pools=cats.map(c=>generatorLevels.map(k=>genOrder(unique.filter(q=>q.category===c&&genDifficulty(q)===k),hist,cfg.fresh)));
 function flow(onlyFresh){
  const sink=cats.length+4,N=sink+1,edges=Array.from({length:N},()=>[]);
  const edge=(u,v,cap)=>{const a={v,cap,rev:edges[v].length,original:cap};edges[u].push(a);edges[v].push({v:u,cap:0,rev:edges[u].length-1,original:0});return a;};
  const links=cats.map((c,i)=>{edge(0,i+1,cfg.counts[c]);return generatorLevels.map((k,j)=>edge(i+1,cats.length+1+j,onlyFresh?pools[i][j].filter(q=>!hist[q.id]).length:pools[i][j].length));});
  generatorLevels.forEach((k,j)=>edge(cats.length+1+j,sink,cfg.levels[k]));
  let f=0;while(true){const parent=Array(N).fill(null),queue=[0];parent[0]=[-1,-1];for(let i=0;i<queue.length&&!parent[sink];i++){const u=queue[i];edges[u].forEach((e,j)=>{if(e.cap>0&&!parent[e.v]){parent[e.v]=[u,j];queue.push(e.v);}});}if(!parent[sink])break;let inc=Infinity;for(let v=sink;v!==0;){const [u,j]=parent[v];inc=Math.min(inc,edges[u][j].cap);v=u;}for(let v=sink;v!==0;){const [u,j]=parent[v],e=edges[u][j];e.cap-=inc;edges[v][e.rev].cap+=inc;v=u;}f+=inc;}
  if(f!==n)return null;
  return links.flatMap((row,i)=>row.flatMap((e,j)=>(onlyFresh?pools[i][j].filter(q=>!hist[q.id]):pools[i][j]).slice(0,e.original-e.cap)));
 }
 let selected=cfg.fresh?flow(true):null;
 if(!selected)selected=flow(false);
 if(!selected)throw new Error('Ikke nok spørsmål i banken til å oppfylle nøyaktig denne fordelingen. Endre kategorier eller nivåer.');
 generatorDraft=cfg.mix?genOrder(selected,{},false):selected;
 generatorView();
}
function generatorPreview(){
 const hist=genHistory();
 return `<section class="panel"><h2>Forhåndsvisning · ${generatorDraft.length} spørsmål</h2><p class="tiny">Tidligere brukte: ${generatorDraft.filter(q=>hist[q.id]).length}. Bytt spørsmål uten å endre kategori eller nivå.</p>${generatorDraft.map((q,i)=>`<div class="gen-preview" id="gen-question-${i}"><small>${esc(q.category)} · ${generatorNames[genDifficulty(q)]}</small><strong>${i+1}. ${esc(questionTitle(q))}</strong>${q.yearClues?.length?`<ol>${q.yearClues.map(c=>`<li>${esc(c)}</li>`).join('')}</ol>`:''}<div class="ol-key">${esc(q.answer)}</div>${button('Bytt spørsmål','genreplace',`data-index="${i}"`)}${genClassEditor(q,i)}</div>`).join('')}<div class="actions">${button('Start quiz','genstart')}${button('Kopier spørsmål og fasit','gencopy')}${button('Marker som brukt','genused')}</div></section>`;
}
function genClassEditor(q,i){
 const cats=[...new Set(generatorPool.map(x=>x.category))].sort((a,b)=>a.localeCompare(b,'nb'));
 return `<details class="gen-classification"><summary>✎ Klassifisering</summary><label>Kategori<select data-gen-category>${cats.map(c=>`<option value="${esc(c)}" ${c===q.category?'selected':''}>${esc(c)}</option>`).join('')}</select></label><label>Vanskelighetsgrad<select data-gen-difficulty>${generatorLevels.map(k=>`<option value="${k}" ${k===genDifficulty(q)?'selected':''}>${generatorNames[k]}</option>`).join('')}</select></label><p class="tiny">Endringen gjelder fremtidige quizer. Spørsmålet byttes om nødvendig for å bevare fordelingen.</p>${button('Lagre klassifisering','genclasssave',`data-index="${i}"`)}</details>`;
}
async function genClassSave(el){
 const i=Number(el.dataset.index),q=generatorDraft?.[i],editor=el.closest('.gen-classification');if(!q||!editor)return;
 genRead();
 const category=editor.querySelector('[data-gen-category]').value,difficulty=editor.querySelector('[data-gen-difficulty]').value;
 const oldCategory=q.category,oldDifficulty=genDifficulty(q);
 if(category===oldCategory&&difficulty===oldDifficulty){editor.open=false;return;}
 busy=true;el.disabled=true;
 try{
  const saved=await rpc('classification_save',{id:q.id,category,difficulty});
  if(saved?.question_id!==q.id||saved.category!==category||saved.difficulty!==difficulty)throw new Error('Serveren bekreftet ikke klassifiseringen.');
  generatorModule.applyClassifications([saved]);
  const used=new Set(generatorDraft.map(x=>x.id));
  const candidates=genOrder(generatorPool.filter(x=>x.category===oldCategory&&genDifficulty(x)===oldDifficulty&&!used.has(x.id)),genHistory(),generatorConfig.fresh);
  if(candidates.length){generatorDraft[i]=candidates[0];note('Klassifisering lagret permanent. Spørsmålet er erstattet for å bevare fordelingen.');}
  else note('Klassifisering lagret permanent. Ingen erstatning i samme kategori og nivå; generer på nytt hvis du vil beholde nøyaktig fordeling.');
  generatorView();document.getElementById('gen-question-'+i)?.scrollIntoView({block:'center'});
 }catch(e){note(err(e));generatorView();document.getElementById('gen-question-'+i)?.scrollIntoView({block:'center'});}
 finally{busy=false;el.disabled=false;}
}
function genMark(){const h=genHistory();for(const q of generatorDraft)h[q.id]=Date.now();localStorage.setItem(genHistoryKey(),JSON.stringify(h))}
function genReplace(i){genRead();const q=generatorDraft?.[i];if(!q)return;const used=new Set(generatorDraft.map(x=>x.id));const options=genOrder(generatorPool.filter(x=>x.category===q.category&&genDifficulty(x)===genDifficulty(q)&&!used.has(x.id)),genHistory(),generatorConfig.fresh);if(!options.length)throw new Error('Ingen andre spørsmål i denne kategorien og vanskelighetsgraden.');generatorDraft[i]=options[0];generatorView();}
async function genAction(a,el){
 if(!generatorAllowed())throw new Error('Ingen tilgang.');
 if(a==='generator'){await generatorInit();return;}
 if(a==='genbalance'){genRead();const n=Object.values(generatorConfig.counts).reduce((a,b)=>a+b,0);const easy=Math.round(n*.6),hard=Math.round(n*.05);generatorConfig.levels={easy,medium:n-easy-hard,hard};generatorView();return;}
 if(a==='gensave'){genRead();localStorage.setItem('qh-generator-template-'+session.user.id,JSON.stringify(generatorConfig));note('Mal lagret på denne enheten.');generatorView();return;}
 if(a==='genreplace'){genReplace(Number(el.dataset.index));return;}
 if(a==='genclasssave'){await genClassSave(el);return;}
 if(!generatorDraft?.length)return;
 if(a==='genused'){genMark();note('Spørsmålene er registrert som brukt.');generatorView();return;}
 if(a==='gencopy'){const t=generatorDraft.map((q,i)=>[i+1+'. '+questionTitle(q),...(q.yearClues||[]),'Fasit: '+q.answer].join('\n')).join('\n\n');if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(t);else window.prompt('Kopier quizen:',t);note('Quiz klar til kopiering.');generatorView();return;}
 if(a==='genstart'){if(!confirm('Start denne quizen som enkeltquiz? En eventuell pågående lokal quiz erstattes.'))return;const ids=generatorDraft.map(q=>q.id);genMark();window.dispatchEvent(new CustomEvent('qh-generator-start',{detail:{ids}}));return;}
}

async function showHome(){screen='home';active=null;questionIndex=0;if(!session){authView();return;}if(!profile){usernameView();return;}if(pushRefreshedUid!==session.user.id){pushRefreshedUid=session.user.id;refreshPush(firebaseApp,session.user.id,rpc).catch(()=>{});}const [listing,fd]=await Promise.all([rpc('qh_list'),rpc('qh_friends_list')]);friendsData=fd||{friends:[],incoming:[],outgoing:[]};const current=Array.isArray(listing)?listing:[];
 const finished=await Promise.all(current.filter(c=>c.closed).slice(0,35).map(async c=>{try{return {id:c.id,detail:await rpc('qh_detail',{p_id:c.id})};}catch{return null;}}));
 const winnerLabels={},stats=new Map();
 for(const item of finished.filter(Boolean)){
   const d=item.detail,ps=(d.players||[]).filter(p=>p.submitted&&typeof p.score==='number');
   if(ps.length){const best=Math.max(...ps.map(p=>p.score));const winners=ps.filter(p=>p.score===best).map(p=>p.username);winnerLabels[item.id]=winners.length>1?'Uavgjort':winners.length===1?'🏆 '+winners[0]:'';}
   const me=ps.find(p=>p.username===profile.username);if(!me)continue;
   for(const p of ps.filter(p=>p.username!==profile.username)){
     const s=stats.get(p.username)||{name:p.username,played:0,won:0,lost:0,tied:0,own:0,their:0,max:0};
     s.played++;if(me.score>p.score)s.won++;else if(me.score<p.score)s.lost++;else s.tied++;
     s.own+=me.score;s.their+=p.score;s.max+=(d.questions||[]).length;stats.set(p.username,s);
   }
 }
 const statsHtml=[...stats.values()].sort((a,b)=>b.played-a.played).map(s=>`<div class="friend-row" style="display:block"><strong>${esc(s.name)}</strong><p>${s.played} utfordringer · ${s.won} seire · ${s.tied} uavgjort · ${s.lost} tap</p><small>Riktige svar: deg ${s.max?Math.round(100*s.own/s.max):0}% · ${esc(s.name)} ${s.max?Math.round(100*s.their/s.max):0}%</small></div>`).join('');
 shell(`<div class="eyebrow">Pålogget som ${esc(profile.username)}</div><h1 class="heading">Spill med venner</h1><p class="sub">Utfordre venner – svar når det passer.</p><div class="ol-home-actions">${homeAction('Ny utfordring','new','swords',true)}${homeAction('Bli med med kode','join','hash')}${homeAction('Mine venner'+(friendsData.incoming.length?' ('+friendsData.incoming.length+')':''),'friends','users')}${homeAction('Inviter venner','sharegeneral','share')}${homeAction('Oppdater','refresh','refresh')}</div>${generatorAllowed()?`<div class="actions">${button("Quizgenerator · privat","generator")}</div>`:""}<h2>Mine utfordringer</h2>${current.length?current.map(c=>`<button class="ol-challenge" data-ol="open" data-id="${esc(c.id)}"><span><strong>${c.mode==='sports'?'🏆 Sport':c.mode==='geography'?'🌍 Geografi':'🧠 Allmenn'}</strong><small>Fra ${esc(c.owner)} · ${c.player_count} spillere · ${new Date(c.expires_at).toLocaleString('nb-NO')}</small></span><span class="pill ol-status ${c.closed?'ol-status--done':c.submitted?'ol-status--sent':'ol-status--open'}">${c.closed?('Ferdig'+(winnerLabels[c.id]?' · '+winnerLabels[c.id]:'')):c.submitted?'Levert':'Svar nå'}</span></button>`).join(''):'<div class="panel"><p class="muted">Ingen utfordringer ennå. Opprett en eller bli invitert av en venn.</p></div>'}<details class="ol-settings"><summary>${olIcon('bell')} Varslingsinnstillinger</summary>${pushPanel(session.user.id)}</details><div class="panel"><h2>Statistikk mot venner</h2><p class="tiny">Basert på inntil 35 nylige, ferdige utfordringer. Poengandel gjør at runder med ulikt antall spørsmål kan sammenlignes.</p>${statsHtml||'<p class="muted">Ingen fullførte dueller å sammenligne ennå.</p>'}</div><div class="actions">${button('Logg ut','logout','class="btn ghost"')}</div>`);
 const target=new URL(window.location.href);const challenge=target.searchParams.get('challenge'),friends=target.searchParams.get('friends');
 if(challenge||friends){target.searchParams.delete('challenge');target.searchParams.delete('friends');history.replaceState(null,'',target.pathname+target.search+target.hash);try{if(challenge)await openChallenge(challenge);else await friendsView();}catch(e){note(err(e));await showHome();}return;}
 const pending=getPendingInvite();
 if(pending){
  try{const id=await rpc('qh_join',{p_code:pending});clearPendingInvite();await openChallenge(id);}
  catch(e){clearPendingInvite();note('Invitasjonen kunne ikke brukes: '+err(e));joinView(pending);}
 }

}
async function friendsView(){
 screen='friends';friendsData=await rpc('qh_friends_list');
 const d=friendsData;
 shell(`${button('← Tilbake','home','class="btn ghost"')}<h1 class="heading">Mine venner</h1><p class="sub">Finn registrerte spillere, send en forespørsel, og velg enkelt hvem du vil utfordre senere.</p>
 <div class="panel"><h2>Finn venner</h2><form id="ol-friend-search" class="ol-form"><label>Søk etter brukernavn (minst 3 tegn)<input type="search" name="query" minlength="3" maxlength="24" pattern="[a-zA-Z0-9_]{3,24}" autocomplete="off" required placeholder="Skriv brukernavn …"></label><button class="btn secondary" type="submit">Søk</button></form>
 ${friendResults.length?`<div class="friend-rows">${friendResults.map(p=>`<div class="friend-row"><strong>${esc(p.username)}</strong>${d.friends.some(f=>f.uid===p.uid)?'<span class="pill">Venn</span>':d.incoming.some(f=>f.uid===p.uid)?'<span class="pill">Har invitert deg</span>':d.outgoing.some(f=>f.uid===p.uid)?'<span class="pill">Forespørsel sendt</span>':button('Legg til venn','friendrequest',`data-name="${esc(p.username)}"`)}</div>`).join('')}</div>`:''}</div>
 <div class="panel"><h2>Venneforespørsler ${d.incoming.length?`(${d.incoming.length})`:''}</h2>${d.incoming.length?d.incoming.map(p=>`<div class="friend-row"><strong>${esc(p.username)}</strong><span class="actions">${button('Godta','friendaccept',`data-uid="${esc(p.uid)}"`)}${button('Avslå','frienddecline',`class="btn ghost" data-uid="${esc(p.uid)}"`)}</span></div>`).join(''):'<p class="muted">Ingen nye venneforespørsler.</p>'}</div>
 <div class="panel"><h2>Venner (${d.friends.length})</h2>${d.friends.length?d.friends.map(p=>`<div class="friend-row"><strong>${esc(p.username)}</strong>${button('Fjern','friendremove',`class="btn ghost" data-uid="${esc(p.uid)}"`)}</div>`).join(''):'<p class="muted">Ingen venner ennå. Søk etter en spiller eller del en invitasjonslenke.</p>'}<div class="actions">${button('Inviter noen til QuizHub','sharegeneral','class="btn secondary"')}${button('Opprett utfordring','new')}</div></div>
 ${d.outgoing.length?`<div class="panel"><h2>Sendte forespørsler</h2>${d.outgoing.map(p=>`<div class="friend-row"><span>${esc(p.username)} · venter på svar</span>${button('Trekk tilbake','friendremove',`class="btn ghost" data-uid="${esc(p.uid)}"`)}</div>`).join('')}</div>`:''}`);
}
async function createView(){screen='new';friendsData=await rpc('qh_friends_list');const friends=friendsData.friends||[];
 shell(`${button('← Tilbake','home','class="btn ghost"')}<h1 class="heading">Ny utfordring</h1><div class="panel"><form id="ol-create" class="ol-form"><label>Quiztype<select name="mode"><option value="general">Allmennquiz – blandede kategorier</option><option value="sports">Sportsquiz</option><option value="geography">Geografiquiz</option></select></label><label>Antall spørsmål<select name="count"><option value="20">20</option><option value="15">15</option><option value="10">10</option><option value="5">5</option></select></label><label>Svarfrist<select name="hours"><option value="24">24 timer</option><option value="48">48 timer</option><option value="72">3 døgn</option></select></label>
 <fieldset class="friend-pick"><legend>Velg venner du vil utfordre</legend>${friends.length?friends.map(p=>`<label class="friend-choice"><input type="checkbox" name="friend" value="${esc(p.username)}"><span>${esc(p.username)}</span></label>`).join(''):'<p class="muted">Du har ingen venner på listen ennå. Bruk søk, skriv inn et registrert brukernavn, eller del lenken etter at du har opprettet en utfordring.</p>'}</fieldset>
 <label>Andre registrerte brukernavn (valgfritt)<input name="invitees" placeholder="ola, thomas" autocomplete="off"><small>Skill flere brukernavn med komma. Du kan også dele en lenke med venner som ikke er registrert ennå.</small></label><div class="actions">${button('Finn / legg til venner','friends','class="btn ghost"')}</div><p class="tiny">Blandet quiz fordeles på flere emner med omtrent 60 % enkle, 35 % middels og 5–10 % vanskelige spørsmål.</p><button class="btn" type="submit">Opprett utfordring</button></form><p class="tiny">Alle får samme spørsmål. Fasit og poeng skjules til alle har svart eller fristen er ute. Du deltar selv.</p></div>`);
}
function joinView(prefill=""){screen='join';shell(`${button('← Tilbake','home','class="btn ghost"')}<h1 class="heading">Bli med</h1><div class="panel"><form id="ol-join" class="ol-form"><label>Invitasjonskode<input name="code" maxlength="12" placeholder="A1B2C3D4" value="${esc(prefill)}" required></label><button class="btn" type="submit">Bli med i utfordringen</button></form></div>`);}
async function joinCode(code){try{const id=await rpc('qh_join',{p_code:code});await openChallenge(id);}catch(e){note(err(e));joinView();}}
function draftKey(id){return `quizhub-online-draft-${session?.user?.id}-${id}`;}
function loadDraft(detail){try{const x=JSON.parse(localStorage.getItem(draftKey(detail.id)));return Array.isArray(x)&&x.length===detail.questions.length?x:Array(detail.questions.length).fill('');}catch{return Array(detail.questions.length).fill('');}}
async function openChallenge(id){const data=await rpc('qh_detail',{p_id:id});active=data;screen='challenge';answers=loadDraft(data);questionIndex=0;challengeView();}
function challengeView(){const d=active;if(!d){showHome();return;}const dt=new Date(d.expires_at).toLocaleString('nb-NO');const players=d.players||[],q=d.questions[questionIndex];let html=`${button('← Mine utfordringer','home','class="btn ghost"')}<h1 class="heading">${d.mode==='sports'?'🏆 Sportsquiz':d.mode==='geography'?'🌍 Geografi':'🧠 Allmennquiz'}</h1><p class="sub">${d.questions.length} spørsmål · Frist: ${esc(dt)}</p><div class="panel"><strong>Invitasjonskode: <span class="ol-code">${esc(d.code)}</span></strong><div class="actions">${button('📤 Del utfordring','sharechallenge','class="btn secondary"')}${button('Kopier invitasjonslenke','copy','class="btn ghost"')}</div><p class="tiny">Del invitasjonslenken med venner, også før de er registrert. De oppretter konto, bekrefter e-post og blir med i utfordringen. Del lenken før noen leverer svar.</p><h3>Deltagere</h3>${players.map(p=>`<span class="pill">${esc(p.username)} · ${p.submitted?'Levert':'Venter'}</span>`).join(' ')}</div>`;
 if(d.closed){const ranking=[...players].sort((a,b)=>(b.score??-1)-(a.score??-1));html+=`<div class="panel"><h2>Resultater</h2><table class="board"><thead><tr><th>Spiller</th><th>Poeng</th></tr></thead><tbody>${ranking.map((p,i)=>`<tr><td>${i+1}. ${esc(p.username)}</td><td>${p.submitted?`${p.score}/${d.questions.length}`:'Ikke levert'}</td></tr>`).join('')}</tbody></table><h3>Spørsmål og svar</h3>${d.questions.map((item,i)=>`<div class="ol-review"><strong>${i+1}. ${esc(questionTitle(item))}</strong>${Array.isArray(item.yearClues)&&item.yearClues.length?`<ol class="ol-year-review">${item.yearClues.map(clue=>`<li>${esc(clue)}</li>`).join('')}</ol>`:''}<div class="ol-key">Fasit: ${esc(item.answer)}</div>${players.map(p=>{const ans=(p.responses||[]).find(a=>a.position===item.position);return `<div class="ol-answer"><span>${esc(p.username)}: ${esc(ans?.response||'–')} · ${ans?.verdict==='correct'?'✓ Riktig':ans?.verdict==='review'?'? Trenger vurdering':ans?.verdict==='incorrect'?'✗ Feil':'Ikke levert'}</span>${ans&&d.submitted?`<span class="ol-manual">${ans.verdict!=='correct'?button('Godkjenn','approve',`data-username="${esc(p.username)}" data-pos="${item.position}"`):''} ${ans.verdict!=='incorrect'?button('Avvis','reject',`class="btn secondary" data-username="${esc(p.username)}" data-pos="${item.position}"`):''} ${ans.manualOverride?button('Angre','undo',`class="btn secondary" data-username="${esc(p.username)}" data-pos="${item.position}"`):''}</span>`:''}</div>`}).join('')}</div>`).join('')}</div>`;
 }else if(d.submitted){html+=`<div class="panel"><h2>Du har levert ✓</h2><p>Resultatene blir tilgjengelige når alle har levert, eller når svarfristen går ut.</p>${button('Oppdater status','reload','class="btn secondary"')}</div>`;
 }else {if(q){html+=`<div class="panel"><div class="eyebrow">Spørsmål ${questionIndex+1} av ${d.questions.length}</div><div class="ol-progress"><div style="width:${((questionIndex+1)/d.questions.length)*100}%"></div></div><h2>${esc(questionTitle(q))}</h2>${Array.isArray(q.yearClues)&&q.yearClues.length?`<div class="ol-year-clues" aria-label="Alle hendelsene">${q.yearClues.map((clue,i)=>`<div class="clue"><strong>Hendelse ${i+1}</strong><p>${esc(clue)}</p></div>`).join('')}</div>`:''}<label class="ol-answer-label">Ditt svar<textarea id="ol-answer" rows="3" maxlength="500" placeholder="Skriv et åpent svar…">${esc(answers[questionIndex])}</textarea></label><p class="tiny">Du kan skrive bare etternavn ved personspørsmål. Små skrivefeil kan godkjennes. Ikke skriv flere alternative svar.</p><div class="actions">${button('← Forrige','prev',questionIndex===0?'disabled':'')}${button(questionIndex===d.questions.length-1?'Se gjennom svar →':'Neste →','next')}</div></div>`;
 }
 if(questionIndex===d.questions.length){html+=`<div class="panel"><h2>Se gjennom svarene</h2><p>Du har fylt ut ${answers.filter(x=>x.trim()).length} av ${answers.length} svarfelt.</p>${answers.map((a,i)=>`<button class="ol-challenge" data-ol="goto" data-index="${i}"><span>${i+1}. ${esc(questionTitle(d.questions[i]))}</span><strong>${esc(a||'Ikke besvart')}</strong></button>`).join('')}<div class="actions">${button('← Tilbake','prev')}${button('Lever endelige svar','submit')}</div><p class="tiny">Innleveringen er endelig. Du kan ikke endre svar etterpå.</p></div>`;}
 }
 shell(html);
}
function saveAnswer(){if(!active||active.submitted||active.closed)return;const el=document.getElementById('ol-answer');if(el&&questionIndex<answers.length){answers[questionIndex]=el.value;localStorage.setItem(draftKey(active.id),JSON.stringify(answers));}}
async function doAction(el){if(busy)return;const a=el.dataset.ol;notice='';try{
 if(a==='generator'||a.startsWith('gen')){await genAction(a,el);return;}
 if(a==='exit'){window.location.assign('/');return;}
 if(a==='refresh'){await showHome();return;}
 if(a==='retryconnection'){busy=true;try{await auth.currentUser?.getIdToken(true);session=auth.currentUser?{user:{id:auth.currentUser.uid}}:null;await getProfile();busy=false;await showHome();}catch(e){busy=false;note(err(e));connectionIssueView(err(e));}return;}
 if(a==='home'){await showHome();return;}
 if(a==='new'){await createView();return;}
 if(a==='friends'){friendResults=[];await friendsView();return;}
 if(a==='friendrequest'){busy=true;await rpc('qh_friends_request',{p_username:el.dataset.name});busy=false;note('Venneforespørsel sendt til '+el.dataset.name+'.');await friendsView();return;}
 if(a==='friendaccept'||a==='frienddecline'){busy=true;await rpc('qh_friends_respond',{p_uid:el.dataset.uid,p_accept:a==='friendaccept'});busy=false;await friendsView();return;}
 if(a==='friendremove'){if(!confirm('Fjerne denne vennen eller forespørselen?'))return;busy=true;await rpc('qh_friends_remove',{p_uid:el.dataset.uid});busy=false;await friendsView();return;}
 if(a==='join'){joinView();return;}
 if(a==='open'){await openChallenge(el.dataset.id);return;}
 if(a==='reload'){await openChallenge(active.id);return;}
 if(a==='goto'){saveAnswer();questionIndex=Number(el.dataset.index);challengeView();return;}
 if(a==='next'){saveAnswer();questionIndex=Math.min(answers.length,questionIndex+1);challengeView();return;}
 if(a==='prev'){saveAnswer();questionIndex=Math.max(0,questionIndex-1);challengeView();return;}
 if(a==='copy'){note(await copyInvite(challengeInviteUrl()));challengeView();return;}
 if(a==='sharechallenge'){note(await shareInvite(challengeInviteUrl(),'Jeg utfordrer deg i QuizHub! Åpne lenken for å bli med.'));challengeView();return;}
 if(a==='sharegeneral'){note(await shareInvite(generalInviteUrl(),'Bli med på QuizHub! Registrer deg og utfordre venner til quiz.'));if(screen==='home')await showHome();return;}
 if(a==='loginview'){authView();return;}
 if(a==='pushsave'||a==='pushremove'){busy=true;try{if(a==='pushsave')await savePush(firebaseApp,session.user.id,rpc);else await removePush(firebaseApp,session.user.id,rpc);note(a==='pushsave'?'Varslingsvalg lagret.':'Varsler deaktivert.');}catch(e){note(err(e));}busy=false;await showHome();return;}
 if(a==='logout'){await removePush(firebaseApp,session.user.id,rpc);pushRefreshedUid=null;await signOut(auth);session=null;profile=null;await showHome();return;}
 if(a==='submit'){saveAnswer();const blank=answers.filter(x=>!x.trim()).length;if(!confirm(`Levere ${answers.length} svar nå${blank?` (${blank} tomme svar)`:''}? Du kan ikke endre dem senere.`))return;busy=true;await rpc('qh_submit',{p_id:active.id,p_answers:answers});localStorage.removeItem(draftKey(active.id));busy=false;await openChallenge(active.id);return;}
 if(a==='approve'||a==='reject'||a==='undo'){busy=true;await rpc('qh_review',{p_id:active.id,username:el.dataset.username,p_position:Number(el.dataset.pos),p_accept:a==='approve',p_undo:a==='undo'});busy=false;await openChallenge(active.id);return;}
 }catch(e){busy=false;note(err(e));if(active&&screen==='challenge')challengeView();else if(screen==='generator')generatorView();else if(screen==='new')await createView();else if(screen==='friends')await friendsView();else if(screen==='join')joinView();else await showHome();}}
async function doForm(form){if(busy)return;busy=true;notice='';const data=Object.fromEntries(new FormData(form));try{
 if(form.id==='ol-generator'){if(!generatorAllowed())throw new Error('Ingen tilgang.');genBuild();busy=false;return;}
 if(form.id==='ol-login'||form.id==='ol-signup'){
  if(form.id==='ol-signup'){
    const cred=await createUserWithEmailAndPassword(auth,data.email,data.password);
    await sendEmailVerification(cred.user);
    await signOut(auth);session=null;profile=null;note('Konto opprettet. Bekreft e-posten din og logg deretter inn.');
    busy=false;verificationView(data.email);return;
  }
  const cred=await signInWithEmailAndPassword(auth,data.email,data.password);
  await cred.user.reload();
  if(!cred.user.emailVerified){await sendEmailVerification(cred.user).catch(()=>{});await signOut(auth);throw new Error('E-post må bekreftes. Vi har sendt en ny bekreftelseslenke.');}
  session={user:{id:cred.user.uid}};
  try{
   await cred.user.getIdToken(true);
   await getProfile();busy=false;await showHome();
  }catch(e){busy=false;note(err(e));connectionIssueView(err(e));}
  return;
 }
 if(form.id==='ol-resend'){
   const cred=await signInWithEmailAndPassword(auth,data.email,data.password);
   if(cred.user.emailVerified){await signOut(auth);busy=false;note('E-postadressen er allerede bekreftet. Logg inn.');authView();return;}
   await sendEmailVerification(cred.user);
   await signOut(auth);session=null;profile=null;busy=false;note('Ny bekreftelsesmail sendt. Sjekk også søppelpost/spam.');verificationView(data.email);return;
 }
 if(form.id==='ol-username'){await rpc('qh_set_username',{p_username:data.username});await getProfile();busy=false;await showHome();return;}
 if(form.id==='ol-friend-search'){friendResults=await rpc('qh_friends_search',{p_query:data.query});busy=false;await friendsView();return;}
 if(form.id==='ol-create'){
   const selectedFriends=[...form.querySelectorAll('input[name="friend"]:checked')]
     .map(el=>el.value.trim().toLowerCase());
   const typedNames=String(data.invitees||'').split(',')
     .map(name=>name.trim().toLowerCase());
   const invitees=[...new Set([...selectedFriends,...typedNames].filter(Boolean))];
   const id=await rpc('qh_create',{
     p_mode:data.mode,
     p_count:Number(data.count),
     p_hours:Number(data.hours),
     p_invitees:invitees
   });
   busy=false;
   await openChallenge(id);
   return;
 }
 if(form.id==='ol-join'){const id=await rpc('qh_join',{p_code:data.code});busy=false;await openChallenge(id);return;}
 }catch(e){busy=false;note(err(e));if(form.id==='ol-generator')generatorView();else if(form.id==='ol-username')usernameView(data.username);else if(form.id==='ol-create')await createView();else if(form.id==='ol-friend-search')await friendsView();else if(form.id==='ol-join')joinView();else authView();}}
root.addEventListener('click',e=>{const el=e.target.closest('[data-ol]');if(el){e.preventDefault();doAction(el);}});
root.addEventListener('submit',e=>{if(e.target.id.startsWith('ol-')){e.preventDefault();doForm(e.target);}});
root.addEventListener('input',e=>{if(e.target.id==='ol-answer')saveAnswer();if(e.target.closest('#ol-generator')){const f=new FormData(e.target.closest('form'));let a=0,b=0;for(const [k,v] of f){if(k.startsWith('cat-'))a+=Number(v)||0;else if(generatorLevels.includes(k))b+=Number(v)||0;}const t=document.querySelector('#gen-total');if(t)t.textContent='Kategorier: '+a+' · Nivåer: '+b;}});
export function startOnline(){return init();}
