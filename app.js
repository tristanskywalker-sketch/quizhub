import {questionTitle, previousYearTitle, yearTitle} from './question-title.js';
import {quizzes,questions,getDifficulty,refreshClassifications} from './data.js?v=65';
import {editQuestionButton,questionAdminButton,checkQuestionAdmin,isQuestionAdmin} from './question-editor.js?v=65';
const KEY='quizhub-save-v1'; // Behold gamle spillere og lagrede poeng ved oppdatering
// Separat historikk: beholdes også når spillere og poengtavle nullstilles.
const HISTORY_KEY='quizhub-question-history-v1';
let history={};
try { const loaded=JSON.parse(localStorage.getItem(HISTORY_KEY)||'{}'); if(loaded&&typeof loaded==='object'&&!Array.isArray(loaded))history=loaded; } catch {}
function questionKey(type,q){
 // Identisk spørsmål i Allmennquiz, Geografi og Sport får felles identitet.
 const shared=['general','geography','sports'].includes(type)&&q.category&&q.question;
 const identity=[shared?'knowledge':type,(q.yearClues && q.question === yearTitle ? previousYearTitle : q.question)||'',q.answer||'',q.spotify||'',...(q.clues||[])].join('\u001f');
 let a=2166136261,b=5381;
 for(let i=0;i<identity.length;i++){const c=identity.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;}
 return (shared?'knowledge':type)+':'+(a>>>0).toString(36)+':'+(b>>>0).toString(36);
}
function legacyQuestionKey(type,q){
 const identity=[type,(q.yearClues && q.question === yearTitle ? previousYearTitle : q.question)||'',q.answer||'',q.spotify||'',...(q.clues||[])].join('\u001f');
 let a=2166136261,b=5381;
 for(let i=0;i<identity.length;i++){const c=identity.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;}
 return type+':'+(a>>>0).toString(36)+':'+(b>>>0).toString(36);
}
function stableHistoryKey(type,q){return q?.id?'question-id:'+q.id:questionKey(type,q);}
function seenValue(type,q){return Number(history[stableHistoryKey(type,q)]||history[questionKey(type,q)]||history[legacyQuestionKey(type,q)]||0);}
function markSeen(type,q){
 if(!q)return;
 history[stableHistoryKey(type,q)]=Date.now();
 history[questionKey(type,q)]=Date.now();
 try{localStorage.setItem(HISTORY_KEY,JSON.stringify(history));}catch(e){console.warn('Kunne ikke lagre spørsmålhistorikk',e);}
}
function freshFirst(type,pool,indices){
 const shuffled=shuffle(indices);
 // Nye spørsmål først; hvis vi må gjenbruke, prioriter dem som ble spilt lengst tilbake.
 return shuffled.sort((a,b)=>{const av=seenValue(type,pool[a]),bv=seenValue(type,pool[b]);return (!av?-1:!bv?1:av-bv);});
}

const blank=()=>({mode:null,players:[],scores:{},rounds:[],quiz:null,index:0,revealed:false,clue:0,selected:null,awarded:{},category:'',locks:{},complete:false,deck:null,deckSnapshot:null,reviewed:[],roundSize:10,level:'',filmFormat:''});
let state;
try{state={...blank(),...JSON.parse(localStorage.getItem(KEY)||'{}')}}catch{state=blank()}
// Gamle økter i fjernet quiztype skal ikke stoppe den oppdaterte appen.
if(state.quiz==='career'){state.category='';state.deck=null;state.index=0;state.revealed=false;state.clue=0;}
if(state.quiz==='country'){state.quiz=null;state.category='';state.started=true;}
// Pågående økter fra tidligere versjoner kan spilles ferdig med gammel rekkefølge.
if(state.quiz&&state.category!==undefined&&state.index>0&&!Array.isArray(state.deck)){const old=(questions[state.quiz]||[]).filter(q=>!['fiveone','career'].includes(state.quiz)||state.category==='Blandet'||q.category===state.category);state.deck=old.map((_,i)=>i);}
// Migrering til én felles faktabank: gamle indeksbaserte kortstokker er ikke kompatible.
if(['general','geography','sports'].includes(state.quiz) && state.bankSchema!==24){state.deck=null;state.index=0;state.revealed=false;state.level='';}
state.bankSchema=24;
try{localStorage.setItem(KEY,JSON.stringify(state));}catch{}
const app=document.querySelector('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function save(){try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){console.warn('Kunne ikke lagre lokal quiz',e);}}
function update(obj){Object.assign(state,obj);save();render();}
const filmMeta={id:'film',name:'Filmquiz',emoji:'🎬',subtitle:'Filmsitater og skjulte filmroller'};
const quiz=id=>id==='film'?filmMeta:quizzes.find(x=>x.id===id);
const leveled=['general','geography','sports'];
const difficultyNames={easy:'Enkel',medium:'Middels',hard:'Vanskelig'};
const configs={family:{name:'Familiequiz',description:'80 % enkle og 20 % middels spørsmål',weights:{easy:8,medium:2,hard:0}},normal:{name:'Vanlig quiz',description:'60 % enkle, 35 % middels og 5 % vanskelige',weights:{easy:6,medium:3.5,hard:0.5}},expert:{name:'Ekspertquiz',description:'30 % middels og 70 % vanskelige',weights:{easy:0,medium:3,hard:7}}};
const list=()=>state.quiz==='general'&&Array.isArray(state.generatedIds)?state.generatedIds.map(id=>questions.general.find(q=>q.id===id)).filter(Boolean):state.quiz==='film'?questions.film.filter(q=>!state.filmFormat||state.filmFormat==='all'||q.format===state.filmFormat):state.quiz==='fiveone'?(questions.fiveone||[]).filter(q=>state.category==='Blandet'||q.category===state.category):(questions[state.quiz]||[]);
const active=()=>Array.isArray(state.deck)&&Array.isArray(state.deckSnapshot)?state.deckSnapshot[state.index]:list()[Array.isArray(state.deck)?state.deck[state.index]:state.index];
const count=()=>Array.isArray(state.deck)?(state.deckSnapshot?.length??state.deck.length):list().length;
function snapshotDeck(pool){state.deckSnapshot=state.deck.map(i=>pool[i]).filter(Boolean).map(q=>JSON.parse(JSON.stringify(q)));}
if(!Array.isArray(state.reviewed))state.reviewed=[];
if(state.quiz&&Array.isArray(state.deck)&&!Array.isArray(state.deckSnapshot))snapshotDeck(list());
function shuffle(items){const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function makeDeck(type,pool,requested){const length=pool.length;return freshFirst(type,pool,Array.from({length},(_,i)=>i)).slice(0,requested==='all'?length:Math.min(length,Number(requested)||10));}
// Trekk en blanding uten gjentakelser. Bruk nærmeste tilgjengelige nivå hvis et nivå går tomt.
function makeLeveledDeck(type,requested,level){
 const pool=list();const countRequested=requested==='all'?pool.length:Math.min(pool.length,Number(requested)||10);
 const bands={easy:[],medium:[],hard:[]};pool.forEach((q,i)=>bands[getDifficulty(type,q,i)]?.push(i));
 for(const k in bands)bands[k]=freshFirst(type,pool,bands[k]);
 const weights=configs[level]?.weights||configs.normal.weights;
 const desired={};let rem=countRequested;
 for(const k of ['easy','medium','hard']){desired[k]=Math.floor(countRequested*weights[k]/10);rem-=desired[k];}
 // Fordel avrundingsrest etter største brøkrest.
 const rank=['easy','medium','hard'].sort((a,b)=>(countRequested*weights[b]/10%1)-(countRequested*weights[a]/10%1));
 for(let i=0;i<rem;i++)desired[rank[i%rank.length]]++;
 let chosen=[];
 // Bruk ønsket nivåblanding, men prioriter ferske spørsmål fremfor tidligere spilte
 // innenfor nivåene som er tillatt for den valgte modusen.
 const allowed=level==='family'?['easy','medium']:level==='expert'?['hard','medium']:['easy','medium','hard'];
 for(const k of ['easy','medium','hard']){
   if(!allowed.includes(k))continue;
   const fresh=bands[k].filter(i=>!seenValue(type,pool[i]));
   const picked=fresh.slice(0,desired[k]);
   chosen.push(...picked);
   bands[k]=bands[k].filter(i=>!picked.includes(i));
 }
 let remaining=countRequested-chosen.length;
 // Fyll først på med ennå uprøvde spørsmål fra de andre passende nivåene.
 for(const k of allowed){if(!remaining)break;const fresh=bands[k].filter(i=>!seenValue(type,pool[i])).slice(0,remaining);chosen.push(...fresh);bands[k]=bands[k].filter(i=>!fresh.includes(i));remaining-=fresh.length;}
 // Deretter de eldste tidligere viste spørsmålene, fortsatt uten duplikater.
 const repeated=allowed.flatMap(k=>bands[k]).sort((a,b)=>seenValue(type,pool[a])-seenValue(type,pool[b]));
 chosen.push(...repeated.slice(0,remaining));remaining=countRequested-chosen.length;
 // Ved «Alle» kan vi også ta med nivåer utenfor profilen til slutt.
 if(remaining){const other=['easy','medium','hard'].filter(k=>!allowed.includes(k)).flatMap(k=>bands[k]);chosen.push(...other.slice(0,remaining));}
 // Behold bare ett spørsmål fra samme gjenkjennelige band, artist eller filmserie.
 if(requested!=='all'){
  const subject=q=>{
   if(q.topic)return String(q.topic).toLowerCase();
   const s=(q.question||'')+' '+(q.answer||'');
   const groups=[
    ['beatles',/\\bbeatles\\b|\\bringo starr\\b|\\bjohn lennon\\b|\\bpaul mccartney\\b/i],
    ['harry potter',/harry potter|galtvort|hogwarts|dobby|noldus|j\\.k\\. rowling/i],
    ['star wars',/star wars|darth vader|luke skywalker|obi-wan|yoda/i],
    ['ringenes herre',/ringenes herre|lord of the rings|aragorn|gandalf|frodo/i],
    ['marvel',/marvel|avengers|iron man|spider-man/i],
    ['pokemon',/pok[eé]mon|pikachu/i],
    ['minecraft',/minecraft/i],
    ['game of thrones',/game of thrones|westeros/i],
    ['a-ha',/a-ha|morten harket/i],
    ['abba',/\\babba\\b/i],
    ['queen',/\\bqueen\\b|freddie mercury/i],
    ['rolling stones',/rolling stones|mick jagger/i],
    ['guns n roses',/guns n.? roses/i],
    ['coldplay',/coldplay|chris martin/i],
    ['karpe',/karpe diem|\\bkarpe\\b/i],
    ['metallica',/metallica/i],
    ['taylor swift',/taylor swift/i],
    ['michael jackson',/michael jackson/i],
    ['elvis presley',/elvis presley/i]
   ];
   const hit=groups.find(([name,rx])=>rx.test(s));return hit?hit[0]:null;
  };
  const used=new Set(),picked=[],dupes=[];
  for(const i of chosen){const tag=subject(pool[i]);if(tag&&used.has(tag)){dupes.push(i);continue;}picked.push(i);if(tag)used.add(tag);}
  const alternatives=freshFirst(type,pool,Array.from({length:pool.length},(_,i)=>i)).filter(i=>!picked.includes(i)&&!dupes.includes(i)&&allowed.includes(getDifficulty(type,pool[i],i)));
  for(const i of alternatives){if(picked.length>=countRequested)break;const tag=subject(pool[i]);if(tag&&used.has(tag))continue;picked.push(i);if(tag)used.add(tag);}
  if(picked.length<countRequested)for(const i of [...dupes,...alternatives]){if(picked.length>=countRequested)break;if(!picked.includes(i))picked.push(i);}
  chosen=picked;
 }
 return shuffle(chosen);
}
const safeColor=(s)=>{const n=String(s).toLowerCase().replace(/\s*\(.*?\)/g,'');const palettes=[['#e12842','#ffffff','stripes'],['#245dba','#ffffff','solid'],['#e7c03a','#141b37','solid'],['#ffffff','#202b3c','solid'],['#1a9c79','#ffffff','stripes'],['#a12f57','#ffffff','solid'],['#111a28','#ffffff','stripes'],['#f38b35','#19213c','solid']];
 const named=[[/arsenal|manchester united|liverpool|bayern|salzburg|benfica|ajax|sevilla|monaco|molde|bryne|psv|feyenoord|az alkmaar/,['#d32a42','#ffffff','solid']],[/real madrid|tottenham|leeds|fulham|valencia|swansea|derby county/,['#f8f8f8','#252d42','solid']],[/barcelona|basel/,['#8d244f','#204e9c','stripes']],[/manchester city|napoli|lazio|melbourne city/,['#8ec8ef','#ffffff','solid']],[/chelsea|everton|leicester|schalke|inter/,['#1d4da3','#ffffff','solid']],[/juventus|newcastle|udinese/,['#ffffff','#151515','stripes']],[/borussia dortmund/,['#f1d22d','#121212','solid']],[/milan|flamengo|atletico madrid/,['#d92b3b','#161922','stripes']],[/celtic|sporting cp/,['#f8f8f8','#21875c','hoops']],[/norwich/,['#e8d238','#1d9156','solid']],[/wolverhampton/,['#ebae2b','#161922','solid']]];
 for(const [rx,colors] of named)if(rx.test(n))return colors;
 let h=0;for(const ch of n)h=(h*31+ch.charCodeAt(0))|0;return palettes[Math.abs(h)%palettes.length];};
function jersey(club,i){const [primary,secondary,kind]=safeColor(club);const id='kit'+i;let pattern=kind==='stripes'?`<path d="M30 23h10v54H30zm20 0h10v54H50z" fill="${secondary}" opacity=".9"/>`:kind==='hoops'?`<path d="M20 38h50v10H20zm0 20h50v10H20z" fill="${secondary}"/>`:'';
 return `<div class="kit-item"><div class="kit-number">${i+1}</div><svg class="kit-icon" viewBox="0 0 92 91" role="img" aria-label="Drakt til ${esc(club)}"><defs><clipPath id="${id}"><path d="M29 10 14 18 4 36 20 44 25 34 25 80 67 80 67 34 72 44 88 36 78 18 63 10 57 18 35 18Z"/></clipPath></defs><path d="M29 10 14 18 4 36 20 44 25 34 25 80 67 80 67 34 72 44 88 36 78 18 63 10 57 18 35 18Z" fill="${primary}" stroke="#ffffff" stroke-width="2.1" stroke-opacity=".55"/><g clip-path="url(#${id})">${pattern}</g><path d="M35 18Q46 33 57 18" fill="none" stroke="${secondary}" stroke-width="5"/><path d="M25 74h42" stroke="${secondary}" stroke-width="3"/></svg><span class="kit-name">${esc(club)}</span></div>`;}

const header=()=>`<header class="top"><div class="logo">QUIZ<b>HUB</b><div class="tag">Én app. Uendelig med quizglede.</div></div>${questionAdminButton()}<button class="btn ghost" data-action="home">Hjem</button></header>`;
const back=(action='home')=>`<button class="back" data-action="${action}">← Tilbake</button>`;
const quizzTiles=()=>`<div class="grid qh-quiz-grid">${[...quizzes,filmMeta].map(q=>`<button class="tile" data-action="choose" data-id="${q.id}"><div class="em">${q.emoji}</div><strong>${esc(q.name)}</strong><small>${esc(q.subtitle)}</small></button>`).join('')}</div>`;
const board=()=>`<table class="board"><thead><tr><th>Spiller</th><th>Poeng</th></tr></thead><tbody>${[...state.players].sort((a,b)=>(state.scores[b]||0)-(state.scores[a]||0)).map((p,i)=>`<tr><td>${i+1}. ${esc(p)}</td><td><strong>${state.scores[p]||0}</strong></td></tr>`).join('')}</tbody></table>`;
const homeIcons={"swords":"M3 3l7 2 11 11-5 5L5 10z M21 3l-7 2-11 11 5 5 11-11 M3 21l4-4 M21 21l-4-4","users":"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4","target":"M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12 M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4","trophy":"M8 3h8v8a4 4 0 0 1-8 0z M8 5H3v3a4 4 0 0 0 5 4 M16 5h5v3a4 4 0 0 1-5 4 M12 15v6 M7 21h10","arrow":"M5 12h14 M13 6l6 6-6 6","share":"M12 16V3 M7 8l5-5 5 5 M5 13v8h14v-8"};
const homeIcon=(name)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${homeIcons[name]}"/></svg>`;
function home(){return `<section class="qh-hero"><div class="qh-hero-copy"><div class="eyebrow">SPILL SAMMEN</div><h1>Utfordre venner</h1><p>Hvem kan mest? Spill når det passer.</p></div><div class="qh-hero-art">${homeIcon('swords')}</div><button class="btn qh-hero-cta" data-action="online">Spill med venner ${homeIcon('arrow')}</button></section><h2 class="qh-section-title">Andre måter å spille på</h2><div class="qh-home-modes"><button class="qh-home-card qh-live" data-action="live"><span class="qh-icon mint">${homeIcon('users')}</span><span><strong>Live flerspiller</strong><small>Spill sammen i sanntid</small></span></button><button class="qh-home-card" data-action="setmode" data-mode="single"><span class="qh-icon purple">${homeIcon('target')}</span><span><strong>Enkeltquiz</strong><small>Én quizrunde</small></span></button><button class="qh-home-card" data-action="setmode" data-mode="night"><span class="qh-icon gold">${homeIcon('trophy')}</span><span><strong>Quizkveld</strong><small>Felles poengtavle</small></span></button></div><div class="actions qh-home-footer"><button class="btn ghost" data-action="sharehub">${homeIcon('share')} Inviter en venn</button>${state.mode?`<button class="btn secondary" data-action="resume">Fortsett forrige spill</button>`:''}</div>`;}
function setup(){return `${back()}<div class="eyebrow">${state.mode==='night'?'Quizkveld':'Enkeltquiz'}</div><h1 class="heading">Hvem er med?</h1><p class="sub">Registrer spillerne. Quizmaster kan også delta, og fasiten forblir skjult til dere åpner den.</p><div class="panel"><h2>Spillere</h2><form id="addplayer" class="field"><input id="playername" placeholder="Skriv navn" maxlength="30" autocomplete="off" aria-label="Spillernavn" required><button class="btn" type="submit">Legg til</button></form><div>${state.players.map(p=>`<span class="pill">${esc(p)} <button data-action="remove" data-id="${encodeURIComponent(p)}" aria-label="Fjern ${esc(p)}">×</button></span>`).join('')||'<p class="empty">Ingen spillere lagt til ennå.</p>'}</div></div><div class="actions"><button class="btn" data-action="start" ${!state.players.length?'disabled':''}>Velg quiz →</button></div><p class="notice">Poeng lagres på denne enheten. Dette er laget for én felles skjerm, ikke direkte synkronisering mellom ulike telefoner.</p>`;}
function selection(){return `${back('setup')}<div class="eyebrow">${state.mode==='night'?'Quizkveld':'Enkeltquiz'}</div><h1 class="heading">Velg quiz</h1>${state.mode==='night'?`<div class="panel"><div class="roundhead"><h2>🏆 Samlet poengtavle</h2><span class="tiny">${state.rounds.length} fullførte runder</span></div>${board()}<button class="btn ghost" data-action="finish">Avslutt quizkvelden</button></div>`:''}${quizzTiles()}`;}
function categorySelection(){
 const cats=[...new Set(['Kjendiser','Geografi','Fotball',...questions.fiveone.map(q=>q.category).filter(Boolean)])].filter(c=>c!=='Blandet');cats.push('Blandet');
 const icons={'Kjendiser':'🌟','Geografi':'🌍','Fotball':'⚽','Blandet':'🎲'};
 return `${back('selection')}<div class="eyebrow">${esc(quiz(state.quiz).name)}</div><h1 class="heading">Velg kategori</h1><p class="sub">Fem ledetråder per spørsmål. Lås svar på ønsket poengnivå.</p><div class="grid">${cats.map((c,i)=>`<button class="tile" data-action="category" data-id="${esc(c)}"><div class="em">${icons[c]||"🔎"}</div><strong>${esc(c)}</strong><small>${c==='Blandet'?'Alle spørsmål':questions.fiveone.filter(q=>q.category===c).length+' spørsmål'}</small></button>`).join('')}</div>`;
}
function filmSelection(){
 const quotes=questions.film.filter(q=>q.format==='quote').length;
 const roles=questions.film.filter(q=>q.format==='roles').length;
 return `${back('selection')}<div class="eyebrow">🎬 Filmquiz · egen forsøksbank</div><h1 class="heading">Hvordan vil du gjette filmen?</h1><p class="sub">Filmspørsmålene er helt atskilt fra de ${questions.general.length} vanlige faktaspørsmålene. Ingen av dem går inn i Allmennquiz eller Sportsquiz.</p><div class="grid"><button class="tile" data-action="filmformat" data-id="quote"><div class="em">💬</div><strong>Hvilken film er sitatet fra?</strong><small>${quotes} filmsitater</small></button><button class="tile" data-action="filmformat" data-id="roles"><div class="em">🎭</div><strong>Gjett filmen via andre roller</strong><small>${roles} omskrevne filmplott</small></button><button class="tile" data-action="filmformat" data-id="all"><div class="em">🎬</div><strong>Blandet filmquiz</strong><small>Begge formatene, tilfeldig blandet</small></button></div><p class="notice">Foreløpig i Enkeltquiz og Quizkveld på én skjerm. Denne separate banken inngår ikke i online-utfordringene.</p>`;
}
function levelSelection(){return `${back('selection')}<div class="eyebrow">${esc(quiz(state.quiz).name)}</div><h1 class="heading">Velg vanskelighetsgrad</h1><p class="sub">Spørsmålene er sortert etter forventet vanskelighetsgrad. Trekningen blir tilfeldig innenfor nivåene.</p><div class="level-grid">${Object.entries(configs).map(([key,v])=>`<button class="level-tile" data-action="setlevel" data-id="${key}"><strong>${key==='family'?'👨‍👩‍👧‍👦':key==='normal'?'🧠':'🎓'} ${v.name}</strong><span>${v.description}</span></button>`).join('')}</div><p class="notice">Vanskelighetsgrad er et anslag. For små spørsmålsutvalg kan fordelingen avvike hvis det ikke finnes nok spørsmål på et nivå.</p>`;}
function roundSetup(){const pool=list(),n=pool.length,seen=pool.filter(q=>seenValue(state.quiz,q)).length;const opts=[5,10,15,20].filter(v=>v<=n);opts.push('all');return `${back(state.quiz==='fiveone'?'categories':state.quiz==='film'?'filmformats':leveled.includes(state.quiz)?'levels':'selection')}<div class="eyebrow">${esc(quiz(state.quiz).name)}</div><h1 class="heading">Hvor mange spørsmål?</h1><p class="sub">Vi trekker tilfeldig fra ${n} tilgjengelige spørsmål${leveled.includes(state.quiz)?' · '+esc((state.level==='custom'?'Egendefinert quiz':configs[state.level]?.name)||'Vanlig quiz'):''}${state.category&&state.category!=='Blandet'?' i '+esc(state.category):''}. Hvert spørsmål kommer bare én gang per runde.</p><div class="panel"><strong>🆕 ${n-seen} uprøvde spørsmål av ${n}</strong><p class="muted">Vi prioriterer spørsmål du ikke har spilt før på denne enheten. Når det er for få nye, bruker vi de eldste tidligere spilte spørsmålene igjen.</p><button class="btn ghost" data-action="clearhistory">Nullstill spørsmålhistorikk</button></div><div class="roundchoices">${opts.map(v=>`<button class="btn ${v===10||v==='all'&&n<10?'':'secondary'}" data-action="beginround" data-size="${v}">${v==='all'?'Alle '+n:v+' spørsmål'}</button>`).join('')}</div><p class="notice">En ny runde gir et nytt tilfeldig utvalg og en ny rekkefølge. Poengene fortsetter å telle i quizkveld-modus. Historikken lagres bare i denne nettleseren.</p>`;}
function play(){let q=active();if(!q)return `<h2>Ingen flere spørsmål</h2><button class="btn" data-action="done">Se resultat</button>`;
 const type=state.quiz, total=count();
 let content='';
 if(type==='fiveone'){
  const visible=Math.min(state.clue+1,5);
  content+=`<span class="pill">${esc(q.category)}</span><h2>${esc(q.question||"Hvem eller hva er svaret?")}</h2><p class="muted">Avgi svar skriftlig utenfor skjermen. Lås poengnivået for hver spiller når de vil svare.</p>`;
  content+=q.clues.slice(0,visible).map((c,i)=>`<div class="clue"><strong>${5-i} poeng</strong><p style="margin:6px 0 0">${esc(c)}</p></div>`).join('');
  if(!state.revealed&&state.clue<4)content+=`<button class="btn secondary" data-action="clue">Vis neste ledetråd (${4-state.clue} poeng)</button>`;
  content+=`<h3>Låste svar</h3>${state.players.map(p=>{const lock=state.locks[p];return `<div class="scoreops"><strong class="player-label">${esc(p)}</strong>${lock?`<span class="pill">🔒 ${lock.points} poeng</span>`:`<button class="btn secondary" data-action="lock" data-id="${encodeURIComponent(p)}" ${state.revealed?'disabled':''}>Lås svar (${5-state.clue} p)</button>`}</div>`}).join('')}`;
 }else if(type==='film'){
  content+=`<span class="pill">${q.format==='quote'?'💬 Filmsitat':'🎭 Andre roller'}</span>`;
  if(q.format==='quote'){content+=`<p class="muted">${esc(q.question||"Hvilken film kommer denne replikken fra?")}</p><blockquote class="film-quote">«${esc(q.quote)}»</blockquote>`;}
  else {content+=`<h2 class="open-question">${esc(questionTitle(q))}</h2><p class="muted">Navnene tilhører roller skuespillerne har spilt i andre filmer. Hvilken film beskrives?</p>`;}
  content+=`<p class="tiny">Skriv svaret på papir. Fasit og rollekoblinger kommer når du trykker «Vis fasit».</p>`;
 }else if(type==='career'){
  content+=`<p class="muted">${esc(q.question||"Hvilken spiller har denne karrieren?")}</p>`;
  content+=`<div class="career-kits">${q.clues.map((club,i)=>jersey(club,i)).join('<span class="kit-arrow" aria-hidden="true">→</span>')}</div>`;
 }else if(['general','geography','sports'].includes(type)){
  content+=`<h2 class="open-question">${esc(questionTitle(q))}</h2>`;
  if(q.yearClues){
    content+=`<p class="muted">Alle fem hendelsene vises med en gang. Fasit er skjult til alle har svart.</p>`;
    content+=q.yearClues.map((c,i)=>`<div class="clue"><strong>Hendelse ${i+1}</strong><p style="margin:6px 0 0">${esc(c)}</p></div>`).join('');
  }else{
    content+=`<p class="muted">Spillerne skriver ned svaret før fasit vises. Ingen svaralternativer.</p>`;
    if(q.yearRange)content+=`<p class="tiny">Alle hele årstall innenfor personens levetid er riktige.</p>`;
  }
 }else{
 content+=`<p class="sub">Spill låten uten å vise tittelen til deltakerne. Fasit ligger bak knappen.</p><a class="btn secondary" href="${esc(q.spotify)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;text-decoration:none">🎵 Åpne låten i Spotify</a><h2>Bonusspørsmål (1 poeng)</h2><p>${esc(questionTitle(q))}</p><p class="tiny">1 poeng for riktig artist og låt, og 1 poeng for bonusspørsmålet (maks 2). Skriv svarene på papir før du viser fasit.</p>`;
 }
 content+=`<div class="actions"><button class="btn ${state.revealed?'good':''}" data-action="reveal">${state.revealed?'✓ Fasit vises':'👁 Vis fasit'}</button></div>`;
 if(state.revealed){
 content+=`<div class="answer">${esc(q.answer)}</div>`;
 if(type==='music')content+=`<p class="muted">Bonusfasit: <strong>${esc(q.bonusAnswer)}</strong></p>`;
 if(q.fact)content+=`<p class="muted">💡 ${esc(q.fact)}</p>`;
 content+=editQuestionButton(q);
 if(type==='film'&&q.hint)content+=`<p class="muted">💡 ${esc(q.hint)}</p>`;
 content+=`<h3>Gi poeng</h3><p class="tiny">Quizmaster registrerer poeng manuelt etter at alle har svart.</p>`;
 for(const p of state.players){const max=type==='fiveone'?(state.locks[p]?.points||0):type==='music'?2:1;
 content+=`<div class="scoreops"><strong class="player-label">${esc(p)}</strong>${type==='fiveone'?`<span class="tiny">${state.locks[p]?'Låst på '+max+' poeng':'Ikke låst'}</span>`:''}<select data-award-player="${encodeURIComponent(p)}" aria-label="Poeng til ${esc(p)}">${Array.from({length:max+1},(_,v)=>`<option value="${v}" ${(state.awarded[p]||0)===v?'selected':''}>${v} poeng</option>`).join('')}</select></div>`;
 }
 }
 return `${back('selection')}<div class="roundhead"><div><div class="eyebrow">${esc(quiz(type).name)}${leveled.includes(type)?' · '+esc(configs[state.level]?.name||'Vanlig quiz'):''}</div><h2>Spørsmål ${state.index+1} av ${total}</h2></div><span class="pill">${state.mode==='night'?'🏆 Quizkveld':'🎯 Enkeltquiz'}</span></div><div class="panel">${content}</div><div class="actions"><button class="btn" data-action="next" ${!state.revealed?'disabled':''}>${state.index===total-1?'Fullfør quiz':'Lagre poeng og neste →'}</button><button class="btn ghost" data-action="selection">Til quizoversikt</button></div>`;
}
function reviewPanel(){const rows=state.reviewed||[];if(!isQuestionAdmin()||!rows.length)return '';return `<section class="panel"><h3>Spørsmål og fasit</h3>${rows.map((q,i)=>`<div class="ol-review"><strong>${i+1}. ${esc(q.question||q.quote||q.clues?.join(' · ')||'Spørsmål')}</strong><div class="ol-key">${esc(q.answer)}</div>${editQuestionButton(q)}</div>`).join('')}</section>`;}
function results(){return `${back('selection')}<div class="eyebrow">${state.mode==='night'?'Quizkveld':'Enkeltquiz'}</div><h1 class="heading">${state.mode==='night'?'Quizkveldens resultat':'Resultat'}</h1><div class="panel">${board()}${state.mode==='night'?`<h3>Fullførte runder</h3>${state.rounds.map((r,i)=>`<p>${i+1}. ${esc(quiz(r)?.name||r)}</p>`).join('')||'<p class="muted">Ingen fullførte runder.</p>'}`:''}</div>${reviewPanel()}<div class="actions">${state.mode==='night'?'<button class="btn" data-action="selection">Spill en ny runde</button>':'<button class="btn" data-action="new">Ny enkeltquiz</button>'}<button class="btn secondary" data-action="reset">Start helt på nytt</button></div>`;}
let localView=true,preparingRound=false;
function render(){localView=true;app.innerHTML=header()+(state.complete?results():!state.mode?home():state.quiz?(state.quiz==='fiveone'&&!state.category?categorySelection():state.quiz==='film'&&!state.filmFormat?filmSelection():leveled.includes(state.quiz)&&!state.level?levelSelection():!Array.isArray(state.deck)?roundSetup():play()):state.players.length&&state.started?selection():setup());}
function resetQuestion(){state.index=0;state.revealed=false;state.clue=0;state.selected=null;state.awarded={};state.locks={};state.category='';state.deck=null;state.deckSnapshot=null;state.level='';state.filmFormat='';state.complete=false;}
async function dispatch(action,el){switch(action){
 case 'live': {
  localView=false;app.innerHTML=header()+'<main class="online-layout"><h1 class="heading">Live flerspiller</h1><p>Åpner flerspillermodusen …</p></main>';
  import('./live.js?v=65').then(m=>m.startLive()).catch(e=>{
    console.error(e);app.innerHTML=header()+'<main class="online-layout"><h1>Kunne ikke åpne live quiz</h1><div class="panel"><p>'+esc(e.message)+'</p><button class="btn" data-action="home">Tilbake</button></div></main>';
  });
  break;
 }
 case 'online': {
  localView=false;
  // Vis respons med én gang. Også nettverks-/importfeil må være synlige.
  app.innerHTML = header() + `<main class="online-layout"><h1 class="heading">Utfordre venner</h1><div class="panel"><p role="status">Åpner online-utfordringer …</p></div></main>`;
  import('./online.js?v=65').then(module=>module.startOnline()).catch(error=>{
    console.error('QuizHub: kunne ikke starte online-modus',error);
    const message=esc(error?.message||'Ukjent feil');
    app.innerHTML=header()+`<main class="online-layout"><h1 class="heading">Online-utfordringer kunne ikke åpnes</h1><div class="panel"><p>Nettsiden klarte ikke å laste inn online-delen.</p><p class="notice" role="alert">Feil: ${message}</p><p>Kontroller at <code>online.js</code> og <code>config.js</code> ligger på GitHub og at Firebase er tilgjengelig.</p><div class="actions"><button class="btn" data-action="online">Prøv igjen</button><button class="btn secondary" data-action="home">Tilbake</button></div></div></main>`;
  });
  break;
 }
 case 'sharehub': {
  const url=new URL(window.location.pathname,window.location.origin);url.searchParams.set('online','1');
  const text='Bli med på QuizHub! Registrer deg gratis, så kan vi utfordre hverandre i quiz.';
  (async()=>{try{
   if(navigator.share){await navigator.share({title:'QuizHub',text,url:url.toString()});return;}
   if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url.toString());alert('Lenke til QuizHub kopiert. Del den med venner!');return;}
   window.prompt('Kopier invitasjonslenken:',url.toString());
  }catch(e){if(e?.name!=='AbortError')window.prompt('Kopier invitasjonslenken:',url.toString());}})();break;
 }
 case 'home':delete state.generatedIds;update({mode:null,quiz:null,complete:false});break;
 case 'setmode':state=blank();update({mode:el.dataset.mode});break;
 case 'resume':render();break;
 case 'setup':update({started:false,quiz:null,complete:false});break;
 case 'start':if(Array.isArray(state.generatedIds)&&state.generatedIds.length){if(preparingRound)break;preparingRound=true;const previous=state;try{await refreshClassifications();if(previous!==state||!localView)break;state.quiz='general';state.level='custom';const pool=list();if(pool.length!==state.generatedIds.length){alert('Spørsmålsbanken er endret. Generer quizen på nytt.');delete state.generatedIds;state.quiz=null;state.deck=null;state.deckSnapshot=null;update({started:true});break;}state.deck=pool.map((_,i)=>i);snapshotDeck(pool);state.reviewed=[];state.index=0;update({started:true});}finally{preparingRound=false;}}else update({started:true});break;
 case 'choose':delete state.generatedIds;resetQuestion();state.quiz=el.dataset.id;save();render();break;
 case 'filmformats':state.deck=null;state.filmFormat='';save();render();break;
 case 'filmformat':state.filmFormat=el.dataset.id;state.deck=null;state.index=0;save();render();break;
 case 'levels':state.deck=null;state.level='';save();render();break;
 case 'categories':state.deck=null;state.category='';save();render();break;
 case 'clearhistory':if(confirm('Nullstille oversikten over tidligere spilte spørsmål på denne enheten? Poeng og spillere beholdes.')){history={};try{localStorage.removeItem(HISTORY_KEY);}catch{}render();}break;
 case 'beginround':{if(preparingRound)break;preparingRound=true;el.disabled=true;const previous=state,type=state.quiz,category=state.category,level=state.level,format=state.filmFormat;try{await refreshClassifications();if(previous!==state||!localView||type!==state.quiz||category!==state.category||level!==state.level||format!==state.filmFormat)break;const pool=list();if(!pool.length){alert('Ingen spørsmål i denne kategorien ennå.');render();break;}state.deck=leveled.includes(state.quiz)?makeLeveledDeck(state.quiz,el.dataset.size,state.level):makeDeck(state.quiz,pool,el.dataset.size);snapshotDeck(pool);if(state.mode==='single')state.reviewed=[];state.roundSize=el.dataset.size;state.index=0;state.clue=0;state.revealed=false;state.locks={};state.awarded={};save();render();}finally{preparingRound=false;el.disabled=false;}break;}
 case 'setlevel':state.level=el.dataset.id;state.deck=null;state.index=0;state.revealed=false;save();render();break;
 case 'category':state.category=el.dataset.id;state.deck=null;state.index=0;state.clue=0;state.locks={};state.awarded={};state.revealed=false;save();render();break;
 case 'lock':{if(state.revealed||state.quiz!=='fiveone')break;const p=decodeURIComponent(el.dataset.id);if(!state.players.includes(p)||state.locks[p])break;state.locks[p]={points:5-state.clue};save();render();break;}
 case 'selection':delete state.generatedIds;update({quiz:null,complete:false,started:true});break;
 case 'remove':{const p=decodeURIComponent(el.dataset.id);state.players=state.players.filter(x=>x!==p);delete state.scores[p];save();render();break;}
 case 'clue':if(!state.revealed)update({clue:Math.min(state.clue+1,(active().yearClues||active().clues||[]).length-1)});break;
 case 'option':update({selected:Number(el.dataset.id)});break;
 case 'reveal':update({revealed:!state.revealed});break;
 case 'next':{
   if(!state.revealed)return;
   const played=active();if(played){markSeen(state.quiz,played);state.reviewed.push(played);}
   state.players.forEach(p=>state.scores[p]=(state.scores[p]||0)+Number(state.awarded[p]||0));
   state.index++;state.revealed=false;state.clue=0;state.selected=null;state.awarded={};state.locks={};
   if(state.index>=count()){if(state.mode==='night'){state.rounds.push(state.quiz);state.quiz=null;state.started=true}else{state.complete=true;state.quiz=null;}}
   save();render();break;
 }
 case 'finish':update({complete:true});break;
 case 'done':update({complete:true,quiz:null});break;
 case 'new':state=blank();update({mode:'single'});break;
 case 'reset':if(confirm('Slette denne quizkvelden og alle poeng på denne enheten?')){state=blank();save();render();}break;
 }}
window.addEventListener('qh-generator-start',e=>{
 const ids=e.detail?.ids;if(!Array.isArray(ids)||!ids.length||ids.some(id=>!questions.general.some(q=>q.id===id)))return;
 state={...blank(),mode:'single',generatedIds:[...new Set(ids)],bankSchema:24};save();render();
});
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)dispatch(el.dataset.action,el);});
document.addEventListener('submit',e=>{if(e.target.id!=='addplayer')return;e.preventDefault();const input=document.querySelector('#playername');const p=input.value.trim();if(!p)return;if(state.players.some(x=>x.toLocaleLowerCase('nb')===p.toLocaleLowerCase('nb'))){alert('Navnet finnes allerede');return;}state.players.push(p);state.scores[p]=0;save();render();document.querySelector('#playername')?.focus();});
document.addEventListener('change',e=>{if(e.target.matches('[data-award-player]')){state.awarded[decodeURIComponent(e.target.dataset.awardPlayer)]=Number(e.target.value);save();}});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{})); 
await refreshClassifications();
render();
checkQuestionAdmin().then(ok=>{if(ok&&localView&&(!state.mode||state.revealed||state.complete||!document.querySelector('#playername')?.value))render();});
// Åpne online-delen automatisk ved lenke fra en venn, også før registrering.
const startupParams=new URL(window.location.href).searchParams;
if(startupParams.has('live')){dispatch('live',null);}
else if(startupParams.has('join')||startupParams.get('online')==='1'){
 dispatch('online',null);
}
