/* Undervisningstavle 2.0 – Elevkalender. Fælles opslag via Firestore.
   Kun lærer-konti med teachers/{uid} kan skrive (sikres af firestore.rules).
   Lokale filer, lærernoter og gruppe-/fraværsdata publiceres aldrig automatisk. */
import { firebaseConfig } from './elevkalender-config.js';

const DEMO_STORE='utElevCalendarDemoEntriesV1';
const demoEntries=()=>{try{return JSON.parse(localStorage.getItem(DEMO_STORE)||'[]')}catch{return []}};
const saveDemoEntry=e=>{const es=demoEntries().filter(x=>x.id!==e.id);es.push(e);localStorage.setItem(DEMO_STORE,JSON.stringify(es))};
const deleteDemoEntry=id=>localStorage.setItem(DEMO_STORE,JSON.stringify(demoEntries().filter(x=>x.id!==id)));
const ready = Boolean(firebaseConfig?.apiKey && firebaseConfig?.projectId && firebaseConfig?.appId && firebaseConfig?.authDomain);
let sdkPromise;
async function services() {
  if (!ready) throw new Error('Elevkalenderens fælles lagring er endnu ikke sat op.');
  if (!sdkPromise) sdkPromise = Promise.all([
    import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')
  ]).then(([app, authSdk, dbSdk]) => {
    const application = app.getApps().length ? app.getApp() : app.initializeApp(firebaseConfig);
    return { auth:authSdk.getAuth(application), db:dbSdk.getFirestore(application), authSdk, dbSdk };
  });
  return sdkPromise;
}
const $ = (root, sel) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plain = html => {const e=document.createElement('div');e.innerHTML=String(html??'');return(e.innerText||e.textContent||'').trim()};
const url = value => { try {const u=new URL(String(value));return ['https:','http:'].includes(u.protocol)?u.href:''}catch {return ''} };
const slidesInfo = value => { try { const u=new URL(String(value||'')); if(u.hostname!=='docs.google.com')return null; const m=u.pathname.match(/^\/presentation\/d\/([A-Za-z0-9_-]+)/); return m?{id:m[1],url:u}:null }catch{return null} };
// Use ordinary Google Slides viewing. A numeric start slide is not a stable
// Google Slides object ID, so never guess the fragment from its position.
// A real #slide=id.OBJECT_ID fragment, when supplied, can be preserved.
const studentMaterial = attachment => {
 const source=url(attachment?.url||''); if(!source)return null;
 const info=slidesInfo(source);
 if(!info)return {name:String(attachment?.displayName||attachment?.name||attachment?.fileName||'Materiale'),url:source};
 const explicit=Math.floor(Number(attachment?.slideStart)||0);
 const fromUrl=Math.floor(Number(info.url.searchParams.get('slide'))||0);
 const start=explicit>0?explicit:fromUrl>0?fromUrl:0;
 const destination=new URL(`https://docs.google.com/presentation/d/${info.id}/edit`);
 const slideId=info.url.hash.match(/(?:^#|[&#])slide=id\.([A-Za-z0-9_-]+)/);
 if(slideId)destination.hash=`slide=id.${slideId[1]}`;
 const base=String(attachment?.displayName||attachment?.name||attachment?.fileName||'Google Slides');
 const named=start>0&&!/\bdias\s*\d+/i.test(base)?`${base} (dias ${start})`:base;
 return {name:named,url:destination.href,...(start?{slideStart:start}:{})};
};
const dateString = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value||'')) ? String(value) : '';
const formatDate = str => str && dateString(str) ? new Intl.DateTimeFormat('da-DK',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(str+'T12:00:00Z')) : (str || 'Uden dato');
const yearOf = iso => {const y=Number(iso.slice(0,4)),m=Number(iso.slice(5,7));return `${m>=8?y:y-1}/${String((m>=8?y:y-1)+1).slice(-2)}`};
const classKey = (name,iso) => `${yearOf(iso)} · ${String(name||'').trim().toLowerCase().replace(/\s+/g,' ')}`;
const label = (name,iso) => `${String(name||'').trim()} · ${yearOf(iso)}`;
// An individual teacher may name a class differently on their own board.
// Shared calendar class IDs come from previously published calendar posts.
const classChoiceStore = (uid,sourceClassId,iso) => `utElevClassChoice:${uid}:${sourceClassId}:${yearOf(iso)}`;

// Mine forløb / materialebanker on the current Undervisningstavle browser.
// Local PDFs/files have no public URL and must never be shown as pupil links.
function sharedMaterialBankLinks(){
  let courses=[];
  try{const parsed=JSON.parse(localStorage.getItem('undervisningstavle.forloeb.v1')||'[]');if(Array.isArray(parsed))courses=parsed}catch{}
  const result=[];
  for(const course of courses){
    for(const material of (Array.isArray(course?.materials)?course.materials:[])){
      if(material?.type!=='link')continue;
      const address=url(material.url);
      if(!address||!address.startsWith('https:'))continue;
      const normalized=studentMaterial({name:material.name||material.fileName||'Link',url:address,slideStart:material.slideStart});
      if(normalized)result.push({...normalized,courseName:String(course.name||'Uden forløb')});
    }
  }
  return result;
}

const similarClassName = str => String(str||'').normalize('NFKC').toLocaleLowerCase('da-DK').replace(/[^\p{L}\p{N}]/gu,'');
const uidSafe = str => String(str||'').replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,160);
// Independent notices use the existing validated calendarEntries schema.
// A reserved boardId identifies the notice group, type and optional end date.
const noticeMeta = e => {const m=String(e?.boardId||'').match(/^notice-v1_(deadline|info|event)_(\d{4}-\d{2}-\d{2}|none)_([a-z0-9-]+)$/);return m?{type:m[1],end:m[2]==='none'?'':m[2],group:m[3]}:null};
const calendarToday = () => {const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Copenhagen',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const part=k=>parts.find(p=>p.type===k).value;return `${part('year')}-${part('month')}-${part('day')}`};
const daysUntil = (date,today) => Math.round((Date.parse(date+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000);
const noticeTypes={deadline:'📌 Deadline',info:'📢 Information',event:'📅 Begivenhed'};
function noteMessage(err) { return ({'auth/invalid-credential':'Ugyldig mail eller adgangskode.','auth/invalid-email':'Ugyldig mailadresse.','permission-denied':'Du har ikke læreradgang til at offentliggøre.','auth/too-many-requests':'For mange forsøg. Prøv senere.'})[err?.code] || err?.message || String(err) }

function baseStyle(){if(document.getElementById('elevcal-teacher-style'))return; const css=document.createElement('style');css.id='elevcal-teacher-style';css.textContent=`
.elevcal-backdrop{position:fixed;inset:0;z-index:30000;background:#15231cb0;display:grid;place-items:center;padding:12px}
.elevcal-editor{font:15px Arial,sans-serif;background:#fff;color:#23372b;width:min(760px,100%);max-height:95vh;overflow-y:auto;border-radius:16px;padding:22px;box-shadow:0 12px 50px #12241d70}
.elevcal-editor h2{margin:0 0 6px;font-size:23px}.elevcal-editor .muted{color:#617568;font-size:13px;line-height:1.55}.elevcal-editor label.field{display:block;font-weight:650;margin-top:15px}
.elevcal-editor textarea,.elevcal-editor input:not([type=checkbox]){width:100%;margin-top:5px;border:1px solid #becdc3;border-radius:8px;padding:10px;font:inherit;color:#223429;background:#fff}
.elevcal-editor textarea{min-height:110px;resize:vertical}.elevcal-editor .choose{display:flex;align-items:flex-start;gap:9px;padding:7px 0;border-bottom:1px solid #e8eee8}.elevcal-editor .choose input{margin-top:4px}
.elevcal-editor .row-buttons{display:flex;flex-wrap:wrap;gap:8px;margin-top:17px}.elevcal-editor .info{background:#edf5ee;border-radius:8px;padding:10px;margin:9px 0}.elevcal-editor .error{background:#fff0eb;color:#793b2b;border-radius:8px;padding:10px;margin:9px 0}
.elevcal-editor .ec-class-choice{padding:12px 14px;border:1px solid #d6e5da;background:#f4f8f3;border-radius:10px;margin:16px 0 10px}.elevcal-editor .ec-class-choice select{display:block;width:100%;margin-top:7px;padding:10px;border:1px solid #becdc3;border-radius:8px;font:inherit;background:#fff;color:#223429}.elevcal-editor .ec-class-choice .muted{margin:6px 0 0}.elevcal-editor .ec-class-choice input{margin-top:8px}
.elevcal-editor .ec-homework-materials{margin-top:16px;border-top:1px solid #e3e9e3;padding-top:3px}.elevcal-editor .ec-choose-material{display:flex;align-items:end;gap:8px;margin:9px 0}.elevcal-editor .ec-choose-material select{min-width:0;flex:1;padding:10px;border:1px solid #becdc3;border-radius:8px;background:#fff;color:#223429;font:inherit}.elevcal-editor .ec-choose-material button{flex-shrink:0}@media(max-width:600px){.elevcal-editor .ec-choose-material{flex-wrap:wrap}.elevcal-editor .ec-choose-material select{flex-basis:100%}}
.elevcal-editor .ec-bank-picker{border:1px solid #d5e0d8;border-radius:10px;padding:12px;margin:12px 0;background:#f9fbf9}.elevcal-editor .ec-bank-picker input{margin:4px 0 10px}.elevcal-editor .ec-bank-results{max-height:250px;overflow:auto;display:grid;gap:6px}.elevcal-editor .ec-bank-result{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px;border:1px solid #e1e9e3;border-radius:8px;background:#fff}.elevcal-editor .ec-bank-result small{display:block;color:#637366}.elevcal-editor .ec-bank-result .btn{flex-shrink:0}.elevcal-editor .ec-bank-toggle{margin-left:8px}.elevcal-editor .ec-delete{margin-left:auto;border:1px solid #dcb4b4;background:#fff7f7;color:#9b3030;font-weight:600}.elevcal-editor .ec-delete:hover{background:#ffeded}
.elevcal-editor .checklist{border:1px solid #e3e9e3;border-radius:9px;max-height:220px;overflow:auto;padding:6px 12px}.elevcal-editor .linkline{display:grid;grid-template-columns:1fr 2fr auto;gap:8px;align-items:end;margin:8px 0}
@media(max-width:600px){.elevcal-editor{padding:14px}.elevcal-editor .linkline{grid-template-columns:1fr}.elevcal-editor .row-buttons button{width:100%}}
`;document.head.append(css)}

export async function openTeacherCalendar(){
 baseStyle();const context=typeof window.utElevCalendarContext==='function'?window.utElevCalendarContext():null;const b=context?.board;
 if(!b){alert('Åbn en tavle først.');return}
 const demo=!ready;
 const cls=context?.classes?.find(c=>c.id===b.classId);
 const className=String(cls?.name||'').trim();const date=dateString(b.date);
 const overlay=document.createElement('div');overlay.className='elevcal-backdrop';const d=document.createElement('div');d.className='elevcal-editor';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');overlay.append(d);document.body.append(overlay);
 let selected=new Set(), links=[], homeworkLinks=[], current=null, serverPublished=false, servicesRef=null, account=null, authValidated=false, sharedClasses=[];
 const close=()=>overlay.remove();overlay.onclick=e=>{if(e.target===overlay)close()};
 function header(){return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><h2>📅 Til elevkalender</h2><button class="btn" id="ec-close">✕ Luk</button></div><div class="muted">${esc(className||'Klasse mangler')} · ${esc(b.subject||'Fag')} · ${esc(formatDate(date))}</div>`}
 function error(message){const el=$ (d,'#ec-message');if(el){el.className='error';el.textContent=message}else alert(message)}
 function status(message){const el=$(d,'#ec-message');if(el){el.className='info';el.textContent=message}}
 function wireClose(){$(d,'#ec-close').onclick=close}
 if(!className||!date){d.innerHTML=header()+'<div class="error">Tavlen skal have klasse og en gyldig dato, før den kan offentliggøres.</div>';wireClose();return}
 let auth,db,authSdk,dbSdk;
 if(demo){account={uid:'demo'};authValidated=true}
 else{
 d.innerHTML=header()+'<div id="ec-message" class="info">Forbinder til elevkalenderen …</div>';wireClose();
 try{servicesRef=await services()}catch(e){error('Forbindelsen kunne ikke åbnes: '+noteMessage(e));return}
 ({auth,db,authSdk,dbSdk}=servicesRef);
 }
 function authScreen(){d.innerHTML=header()+`<p class="muted">Log ind som lærer for at offentliggøre. Dette er ikke skolens Google-login. Der oprettes kun konti til godkendte lærere.</p><form id="ec-login"><label class="field">Mailadresse<input type="email" id="ec-mail" autocomplete="username" required></label><label class="field">Adgangskode<input type="password" id="ec-password" autocomplete="current-password" required></label><div id="ec-message"></div><div class="row-buttons"><button type="submit" class="btn primary">Log ind og fortsæt</button></div></form>`;wireClose();$(d,'#ec-login').onsubmit=async ev=>{ev.preventDefault();try{status('Logger ind …');await authSdk.signInWithEmailAndPassword(auth,$(d,'#ec-mail').value,$(d,'#ec-password').value);await verify()}catch(e){error(noteMessage(e))}}}
 async function verify(){account=auth.currentUser;if(!account){authScreen();return}try{const doc=await dbSdk.getDoc(dbSdk.doc(db,'teachers',account.uid));if(!doc.exists()||doc.data().active!==true){authValidated=false;d.innerHTML=header()+`<div class="error">Din konto er ikke godkendt som lærer i elevkalenderen.</div><div class="row-buttons"><button class="btn" id="ec-logout">Log ud</button></div>`;wireClose();$(d,'#ec-logout').onclick=async()=>{await authSdk.signOut(auth);authScreen()};return}authValidated=true;await editor()}catch(e){error(noteMessage(e))}}
 const items=(b.items||[]).filter(x=>x&&x.type!=='pause');
 const texts=items.map(x=>({id:String(x.id),title:String(x.title||'Uden overskrift'),text:plain(x.desc||'')}));
 const originalAttachments=items.flatMap(item=>{
  const data=context?.attachmentList?.(item)||(item.attachments||[]);
  return data.map(a=>studentMaterial({...a,name:a.displayName||a.name||a.fileName||item.title||'Materiale'})).filter(Boolean);
 }).filter((x,i,arr)=>arr.findIndex(y=>y.url===x.url)===i);
 function composeText(ids){return texts.filter(x=>ids.has(x.id)).map(x=>x.title+(x.text?' – '+x.text:'')).join('\n')}
 async function editor(){
   const key=uidSafe(account.uid+'_'+b.id);
   try{if(demo){current=demoEntries().find(x=>x.id===key)||null;serverPublished=Boolean(current)}else{const doc=await dbSdk.getDoc(dbSdk.doc(db,'calendarEntries',key));serverPublished=doc.exists();current=serverPublished?doc.data():null;const draft=localStorage.getItem('utElevDraft:'+key);if(draft)current=JSON.parse(draft)}}catch(e){error(noteMessage(e));return}
    // Read shared classes from all published posts, without requiring any new Firestore collections.
    // Legacy posts retain their existing classKey and className unchanged.
    try{
      const entries=demo?demoEntries():(await dbSdk.getDocs(dbSdk.collection(db,'calendarEntries'))).docs.map(x=>x.data());
      const classMap=new Map();
      for(const post of entries){
        if(post.published!==true||post.schoolYear!==yearOf(date)||!post.classKey||!post.className)continue;
        if(!classMap.has(post.classKey))classMap.set(post.classKey,{key:post.classKey,name:post.className});
      }
      sharedClasses=[...classMap.values()].sort((a,b)=>a.name.localeCompare(b.name,'da'));
    }catch(e){error('Kunne ikke hente klasselisten: '+noteMessage(e));return}
   selected=new Set(current?.selectedItemIds??texts.map(x=>x.id));links=(current?.materials||[]).map(x=>{const normalized=studentMaterial(x);return normalized?{...x,...normalized}:{...x}});homeworkLinks=(current?.homeworkMaterials||[]).map(x=>{const normalized=studentMaterial(x);return normalized?{...x,...normalized}:{...x}});
   // Upgrade an existing saved Slides material using the board's start slide;
   // do not add back materials which the teacher deliberately removed.
   for(const link of links){
     const id=slidesInfo(link.url)?.id;
     if(!id)continue;
     const source=originalAttachments.find(a=>slidesInfo(a.url)?.id===id && a.slideStart>0);
     if(source && !link.slideStart && !Number(slidesInfo(link.url)?.url.searchParams.get('slide'))){
       link.slideStart=source.slideStart;
       link.url=studentMaterial({...link,slideStart:source.slideStart}).url;
     }
   }
   // Reuse links only when they were saved; otherwise suggest board materials.
   if(!current)links=originalAttachments.map(x=>({...x}));
   else if(!current.slidesSuggested) {
     // Suggest slides once for entries saved before this update; afterwards teacher removals persist.
     const existingSlides=new Set(links.map(l=>slidesInfo(l.url)?.id).filter(Boolean));
     for(const a of originalAttachments){const info=slidesInfo(a.url);if(info&&!existingSlides.has(info.id)){links.push({...a});existingSlides.add(info.id)}}
   }
   d.innerHTML=header()+`${demo?'<div class="info">🧪 Prøvevisning: Opslagene gemmes kun i denne browser. De er ikke offentlige og kan ikke ses på andre enheder endnu.</div>':''}<div class="muted">Gennemse og ret teksten. Du bestemmer, hvad der vises for eleverne. Faste grupper, fravær og lærernoter overføres ikke.</div><div class="ec-class-choice"><label class="field" for="ec-class" style="margin-top:0">Klasse i elevkalenderen</label><p class="muted">Vælg den fælles klasse – den behøver ikke hedde det samme som på din tavle. Valget huskes for din klasse på denne computer.</p><select id="ec-class"></select><div id="ec-class-new" style="display:none"><label class="field" for="ec-class-name">Navn på ny klasse</label><input id="ec-class-name" maxlength="100" placeholder="Fx 7.A"></div></div><label class="field">Hentet fra dagsordenen</label><div class="checklist" id="ec-items"></div><label class="field" for="ec-text">Indhold til eleverne</label><textarea id="ec-text"></textarea><label class="field">Materialer og links</label><div class="checklist" id="ec-links"></div><button class="btn" type="button" id="ec-addlink" style="margin-top:8px">+ Tilføj link</button><button class="btn ec-bank-toggle" type="button" id="ec-bank-lesson">📁 Hent fra materialebanken</button><label class="field" for="ec-homework">Lektier (valgfrit)</label><textarea id="ec-homework" style="min-height:70px" placeholder="Fx Læs side 12–18"></textarea><label class="field" for="ec-due">Lektier til dato</label><input id="ec-due" type="date"><div class="ec-homework-materials"><label class="field">Materialer til lektien (valgfrit)</label><div class="muted">Vælg et materiale fra tavlen, eller indsæt et andet link. De følger kun lektien, ikke undervisningens materialeliste.</div><div class="ec-choose-material"><select id="ec-hw-from-board" aria-label="Vælg materiale fra tavlen"></select><button class="btn" type="button" id="ec-hw-add-board">Tilføj valgt</button></div><div id="ec-homework-links"></div><button class="btn" type="button" id="ec-hw-addlink">+ Tilføj andet link</button><button class="btn ec-bank-toggle" type="button" id="ec-bank-homework">📁 Hent fra materialebanken</button></div><div class="muted" style="margin-top:12px">I kalenderen vises lektien på dagen, den gives. Under »Kun lektier« vises den på datoen, den skal være lavet til. Lokale filer kan ikke overføres automatisk; indsæt et link, som eleverne må åbne.</div><div id="ec-message"></div><div class="row-buttons"><button class="btn primary" id="ec-publish">${demo?'Gem i prøvekalender':current?'Opdater elevopslag':'Offentliggør'}</button>${demo?'': '<button class="btn" id="ec-draft">Gem kladde</button>'}<button class="btn" id="ec-preview">👁 Vis for klassen</button>${serverPublished?'<button class="btn ec-delete" type="button" id="ec-delete">Slet fra elevkalender</button>':''}${demo?'':'<button class="btn" id="ec-logout">Log ud</button>'}</div>`;
    wireClose();
    const classSelector=$(d,'#ec-class'),classNew=$(d,'#ec-class-new'),classNameInput=$(d,'#ec-class-name');
    const mapStorageKey=classChoiceStore(account.uid,b.classId||b.id,date);
    let remembered='';try{remembered=localStorage.getItem(mapStorageKey)||''}catch{}
    const currentClassKey=current?.classKey||'';
    const suggested=sharedClasses.find(x=>x.key===(currentClassKey||remembered||classKey(className,date)))?.key||'';
    classSelector.innerHTML=`<option value="">Vælg klasse …</option>`+sharedClasses.map(x=>`<option value="${esc(x.key)}">${esc(x.name)} · ${esc(yearOf(date))}</option>`).join('')+`<option value="__new__">+ Opret ny klasse</option>`;
    classSelector.value=suggested||(sharedClasses.length?'':'__new__');
    classNameInput.value=className;
    function drawClassFields(){classNew.style.display=classSelector.value==='__new__'?'block':'none'}
    classSelector.onchange=drawClassFields;drawClassFields();
    function calendarClassChoice(){
      const choice=classSelector.value;
      if(!choice)throw new Error('Vælg først den klasse, opslaget skal vises under.');
      if(choice!=='__new__'){
        const found=sharedClasses.find(x=>x.key===choice);
        if(!found)throw new Error('Den valgte klasse findes ikke længere. Åbn vinduet igen.');
        return found;
      }
      const name=classNameInput.value.trim();
      if(!name||name.length>100)throw new Error('Skriv et klassenavn på højst 100 tegn.');
      const lookalike=sharedClasses.find(x=>similarClassName(x.name)===similarClassName(name));
      if(lookalike)throw new Error(`Klassen »${lookalike.name}« findes allerede. Vælg den i listen i stedet.`);
      return {key:classKey(name,date),name};
    }
    function rememberCalendarClass(value){
      try{localStorage.setItem(mapStorageKey,value)}catch{}
      if(classSelector.value==='__new__'){
        const found=sharedClasses.find(x=>x.key===value);
        if(found){const opt=document.createElement('option');opt.value=found.key;opt.textContent=`${found.name} · ${yearOf(date)}`;classSelector.insertBefore(opt,classSelector.lastElementChild);classSelector.value=value;drawClassFields()}
      }
    }
    const field=$(d,'#ec-text');field.value=current?.text??composeText(selected);$(d,'#ec-homework').value=current?.homework||'';$(d,'#ec-due').value=current?.dueDate||'';
   const list=$(d,'#ec-items');for(const it of texts){const lab=document.createElement('label');lab.className='choose';const ch=document.createElement('input');ch.type='checkbox';ch.checked=selected.has(it.id);lab.append(ch,document.createTextNode(it.title));list.append(lab);ch.onchange=()=>{const before=composeText(selected);if(ch.checked)selected.add(it.id);else selected.delete(it.id);if(!field.value.trim()||field.value.trim()===before)field.value=composeText(selected)}}
   function redrawLinks(){const host=$(d,'#ec-links');host.replaceChildren();if(!links.length){host.textContent='Ingen links endnu.';return}links.forEach((l,i)=>{const row=document.createElement('div');row.className='linkline';const name=document.createElement('input');name.placeholder='Navn på materiale';name.value=l.name||'';const input=document.createElement('input');input.type='url';input.placeholder='https://…';input.value=l.url||'';const del=document.createElement('button');del.className='btn';del.type='button';del.textContent='Fjern';name.oninput=()=>{l.name=name.value};input.oninput=()=>{l.url=input.value};del.onclick=()=>{links.splice(i,1);redrawLinks()};row.append(name,input,del);host.append(row)})}
   $(d,'#ec-addlink').onclick=()=>{links.push({name:'',url:''});redrawLinks()};redrawLinks();
   // Homework materials are deliberately independent of the lesson's material list.
   const fromBoard=$(d,'#ec-hw-from-board');
   const boardChoices=[...originalAttachments];
   fromBoard.replaceChildren();
   for(const a of boardChoices){const opt=document.createElement('option');opt.value=a.url;opt.textContent=a.name||'Materiale';fromBoard.append(opt)}
   if(!boardChoices.length){const opt=document.createElement('option');opt.textContent='Ingen materialer på tavlen';fromBoard.append(opt);fromBoard.disabled=true;$(d,'#ec-hw-add-board').disabled=true}
   function redrawHomeworkLinks(){
     const host=$(d,'#ec-homework-links');host.replaceChildren();
     homeworkLinks.forEach((l,i)=>{const row=document.createElement('div');row.className='linkline';
       const name=document.createElement('input');name.placeholder='Navn på materiale';name.setAttribute('aria-label','Navn på lektiemateriale');name.value=l.name||'';
       const address=document.createElement('input');address.type='url';address.placeholder='https://…';address.setAttribute('aria-label','Link til lektiemateriale');address.value=l.url||'';
       const del=document.createElement('button');del.className='btn';del.type='button';del.textContent='Fjern';
       name.oninput=()=>{l.name=name.value};address.oninput=()=>{l.url=address.value};
       del.onclick=()=>{homeworkLinks.splice(i,1);redrawHomeworkLinks()};row.append(name,address,del);host.append(row)
     });
   }
   $(d,'#ec-hw-add-board').onclick=()=>{
     const chosen=boardChoices.find(a=>a.url===fromBoard.value);if(!chosen)return;
     if(homeworkLinks.some(a=>a.url===chosen.url))return status('Dette materiale er allerede tilføjet til lektien.');
     homeworkLinks.push({...chosen});redrawHomeworkLinks();
   };
   $(d,'#ec-hw-addlink').onclick=()=>{homeworkLinks.push({name:'',url:''});redrawHomeworkLinks()};
   redrawHomeworkLinks();
   // Reuse existing links in Mine forløb; do not modify the source materials.
   // Each button opens a separate picker for lesson links or homework links.
   function openMaterialBankPicker(target){
     d.querySelector('#ec-bank-picker')?.remove();
     const bank=sharedMaterialBankLinks();
     const picker=document.createElement('div');picker.id='ec-bank-picker';picker.className='ec-bank-picker';
     const heading=document.createElement('div');heading.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:10px';
     const title=document.createElement('strong');title.textContent=target==='lesson'?'Vælg undervisningsmateriale':'Vælg lektiemateriale';
     const closeButton=document.createElement('button');closeButton.type='button';closeButton.className='btn';closeButton.textContent='✕ Luk';closeButton.onclick=()=>picker.remove();heading.append(title,closeButton);
     picker.append(heading);
     const caption=document.createElement('p');caption.className='muted';caption.textContent='Links fra Mine forløb/materialebanken på denne computer. Lokalt gemte PDF-filer kan ikke deles automatisk med elever.';picker.append(caption);
     const search=document.createElement('input');search.type='search';search.placeholder='Søg efter forløb eller materiale …';search.setAttribute('aria-label','Søg i materialebanken');picker.append(search);
     const results=document.createElement('div');results.className='ec-bank-results';picker.append(results);
     const addLink=item=>{
       const dest=target==='lesson'?links:homeworkLinks;
       if(dest.some(x=>x.url===item.url)){status('Dette materiale er allerede tilføjet.');return}
       dest.push({name:item.name,url:item.url,...(item.slideStart?{slideStart:item.slideStart}:{})});
       if(target==='lesson')redrawLinks();else redrawHomeworkLinks();
       picker.remove();status('Materialet er tilføjet. Husk at gemme/opdatere opslaget.');
     };
     const renderResults=()=>{
       results.replaceChildren();const q=search.value.trim().toLocaleLowerCase('da-DK');
       const matches=bank.filter(x=>!q||`${x.courseName} ${x.name} ${x.url}`.toLocaleLowerCase('da-DK').includes(q)).slice(0,100);
       if(!matches.length){const empty=document.createElement('p');empty.className='muted';empty.textContent=bank.length?'Ingen materialer matcher søgningen.':'Ingen delbare links i materialebanken på denne computer.';results.append(empty);return}
       for(const item of matches){
         const row=document.createElement('div');row.className='ec-bank-result';
         const info=document.createElement('div');const name=document.createElement('strong');name.textContent=item.name;const course=document.createElement('small');course.textContent=item.courseName;info.append(name,course);
         const button=document.createElement('button');button.type='button';button.className='btn';button.textContent='Tilføj';button.onclick=()=>addLink(item);row.append(info,button);results.append(row);
       }
     };
     search.oninput=renderResults;renderResults();
     const anchor=$(d,target==='lesson'?'#ec-bank-lesson':'#ec-bank-homework');anchor.after(picker);search.focus();
   }
   $(d,'#ec-bank-lesson').onclick=()=>openMaterialBankPicker('lesson');
   $(d,'#ec-bank-homework').onclick=()=>openMaterialBankPicker('homework');
   async function save(published){
     if(!demo&&(!authValidated||!auth.currentUser))return error('Log ind som godkendt lærer først.');
     const hw=$(d,'#ec-homework').value.trim(),due=$(d,'#ec-due').value;
     if(hw&&!dateString(due))return error('Vælg en dato, som lektierne skal være lavet til.');
     const attachments=[];for(const link of links){if(!link.name&&!link.url)continue;const safe=url(link.url);if(!safe||!/^https:/.test(safe))return error('Materialelinks skal være gyldige https-adresser.');attachments.push({name:String(link.name||'Materiale').trim().slice(0,150),url:safe,...(link.slideStart>0&&slidesInfo(safe)?{slideStart:Math.floor(Number(link.slideStart))}:{})})}
     const homeworkAttachments=[];
     if(hw){for(const link of homeworkLinks){if(!link.name&&!link.url)continue;const safe=url(link.url);if(!safe||!/^https:/.test(safe))return error('Links til lektiematerialer skal være gyldige https-adresser.');homeworkAttachments.push({name:String(link.name||'Materiale').trim().slice(0,150),url:safe,...(link.slideStart>0&&slidesInfo(safe)?{slideStart:Math.floor(Number(link.slideStart))}:{})})}}
     if(attachments.length>30||homeworkAttachments.length>30)return error('Du kan højst tilføje 30 materialer i hver kategori.');
     let chosenClass;try{chosenClass=calendarClassChoice()}catch(e){return error(e.message)}
     const entry={id:key,ownerUid:account.uid,classKey:chosenClass.key,className:chosenClass.name,schoolYear:yearOf(date),subject:String(b.subject||'Fag'),date,boardId:String(b.id),text:field.value.trim(),materials:attachments,homework:hw,dueDate:hw?due:'',homeworkMaterials:homeworkAttachments,selectedItemIds:[...selected],slidesSuggested:true,published:true,updatedAt:demo?new Date().toISOString():dbSdk.serverTimestamp()};
     try{
       if(demo){saveDemoEntry(entry);current={...entry};serverPublished=true;rememberCalendarClass(chosenClass.key);status('Gemt i prøvekalenderen på denne computer. Tryk »Vis for klassen« for at kontrollere visningen.');return}
       if(!published){const local={...entry,updatedAt:null};localStorage.setItem('utElevDraft:'+key,JSON.stringify(local));current=local;status('Kladde gemt på denne computer. Kun du kan se den her.');return}
       status('Offentliggør …');await dbSdk.setDoc(dbSdk.doc(db,'calendarEntries',key),entry);localStorage.removeItem('utElevDraft:'+key);current={...entry};serverPublished=true;if(!sharedClasses.some(x=>x.key===chosenClass.key))sharedClasses.push(chosenClass);rememberCalendarClass(chosenClass.key);status('Offentliggjort! Eleverne kan nu se opslaget på elevsiden.')
     }catch(e){error('Kunne ikke gemme: '+noteMessage(e))}
   }
   $(d,'#ec-publish').onclick=()=>save(true);if(!demo)$(d,'#ec-draft').onclick=()=>save(false);
   // Delete only the published calendar entry for this specific board, never the teaching board.
   const deleteButton=$(d,'#ec-delete');
   if(deleteButton)deleteButton.onclick=async()=>{
     if(!window.confirm('Vil du slette dette opslag fra elevkalenderen? Lektien fjernes også fra lektieoversigten. Dagsordenen på Undervisningstavlen ændres ikke. Sletningen kan ikke fortrydes.'))return;
     deleteButton.disabled=true;
     status('Sletter fra elevkalenderen …');
     try{
       if(demo)deleteDemoEntry(key);
       else{
         if(!authValidated||!auth.currentUser)throw new Error('Du skal være logget ind som lærer.');
         await dbSdk.deleteDoc(dbSdk.doc(db,'calendarEntries',key));
         localStorage.removeItem('utElevDraft:'+key);
       }
       current=null;serverPublished=false;
       d.innerHTML=header()+'<div class="info">Opslaget er slettet fra elevkalenderen. Lektier fra opslaget er også fjernet. Din oprindelige dagsorden er uændret.</div><div class="row-buttons"><button type="button" class="btn primary" id="ec-done">Luk</button></div>';
       wireClose();$(d,'#ec-done').onclick=close;
     }catch(e){deleteButton.disabled=false;error('Kunne ikke slette: '+noteMessage(e))}
   };
   $(d,'#ec-preview').onclick=async()=>{if(demo){await save(true);if(!current)return;window.open('./elevkalender.html?preview=1&klasse='+encodeURIComponent(current.classKey),'_blank')}else{if(!serverPublished)return error('Offentliggør først opslaget, før du åbner klassen.');window.open('./elevkalender.html?klasse='+encodeURIComponent(current.classKey),'_blank','noopener')}};
   if(!demo)$(d,'#ec-logout').onclick=async()=>{await authSdk.signOut(auth);authScreen()};
 }
 if(demo)await editor();else if(auth.currentUser)await verify();else authScreen();
}

export async function studentCalendar(){
 const root=document.getElementById('studentApp');if(!root)return;
 const state={entries:[],classKey:'',subject:'',onlyHomework:false,month:'',classes:[],teacher:null,teacherVerified:false,teacherBusy:false};
 let today=calendarToday();
 const qs=new URLSearchParams(location.search);const demo=qs.get('preview')==='1';const teacherPage=qs.get('laerer')==='1'&&!demo;const requested=qs.get('klasse')||'';
 const existingClass=(()=>{try{return localStorage.getItem('elevkalender.sidsteKlasse')||''}catch{return ''}})();
 function showError(msg){root.innerHTML=`<div class="notice">${esc(msg)}</div>`}
 if(!demo&&!ready){showError('Elevkalenderen er endnu ikke tilsluttet skolens fælles opslag. Åbn prøvevisningen fra Undervisningstavlen via »Vis for klassen«.');return}
 if(demo){state.entries=demoEntries().filter(x=>x.published===true&&dateString(x.date))}else{
 const {db,dbSdk}=await services().catch(e=>{showError(noteMessage(e));return {}});if(!db)return;
 let snap;try{snap=await dbSdk.getDocs(dbSdk.collection(db,'calendarEntries'))}catch(e){showError('Kunne ikke hente elevkalenderen: '+noteMessage(e));return}
 state.entries=snap.docs.map(d=>({id:d.id,...d.data()})).filter(x=>x.published===true&&dateString(x.date));}
 const classes=new Map();for(const e of state.entries){if(!classes.has(e.classKey))classes.set(e.classKey,label(e.className,e.date))}
 state.classes=[...classes.entries()].sort((a,b)=>a[1].localeCompare(b[1],'da'));
 state.classKey=state.classes.find(([k])=>k===requested)?.[0]||state.classes.find(([k])=>k===existingClass)?.[0]||state.classes[0]?.[0]||'';
 // The same subject always gets the same color, regardless of which classes have posts.
 const familiarSubjects={
  'dansk':['#dce9fb','#28598f'], 'engelsk':['#eee3fa','#69408d'],
  'historie':['#f8e9d8','#80562a'], 'matematik':['#d9eee4','#28614e'],
  'samfundsfag':['#f8dfe2','#8a3743'], 'kristendom':['#e6e5fa','#514b93'],
  'fysik/kemi':['#d9ecf0','#27616d'], 'biologi':['#e2efcf','#4c6a2a'],
  'geografi':['#e7e3d8','#69573c'], 'idræt':['#f6dfd6','#884e33'],
  'tysk':['#f7e5cd','#81541b'], 'fransk':['#f5e1ef','#864d72']
 };
 function subjectColors(subject){const normalized=String(subject||'').trim().toLocaleLowerCase('da-DK');if(familiarSubjects[normalized])return familiarSubjects[normalized];const palette=[['#dce9fb','#28598f'],['#ede3f8','#64418d'],['#f5e8d5','#795628'],['#def0e8','#285c4b'],['#f6dfdf','#853a42'],['#e3eaee','#425c69']];let hash=0;for(const c of normalized)hash=(hash*31+c.charCodeAt(0))>>>0;return palette[hash%palette.length]}
 function badge(subject){const [bg,ink]=subjectColors(subject);return `<span class="subject" style="background:${bg};color:${ink}">${esc(subject)}</span>`}
 function matLinks(e,homeworkOnly=false){return (homeworkOnly?(e.homeworkMaterials||[]):(e.materials||[])).map(studentMaterial).filter(Boolean).map(m=>`<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer" class="material">${slidesInfo(m.url)?'🎞️':'📄'} ${esc(m.name||'Materiale')}</a>`).join('')}
 function card(e,context){let content='';if(context==='due'){content=`<div class="homework"><strong>Lektier til i dag:</strong> ${esc(e.homework)}</div>`;if(matLinks(e,true))content+=`<div class="materials">${matLinks(e,true)}</div>`}else{if(e.text)content+=`<div class="bodytext">${esc(e.text)}</div>`;if(matLinks(e))content+=`<div class="materials">${matLinks(e)}</div>`;if(e.homework)content+=`<div class="homework"><strong>Lektier til ${esc(formatDate(e.dueDate))}:</strong> ${esc(e.homework)}</div>`}const [bg,ink]=subjectColors(e.subject);return `<article class="entry" style="--subject-bg:${bg};--subject-color:${ink}">${badge(e.subject)}${content}${teacherPage&&state.teacherVerified&&state.teacher?.uid===e.ownerUid?`<div class="teacher-actions"><button type="button" data-edit="${esc(e.id)}">✎ Rediger</button><button type="button" class="danger" data-delete="${esc(e.id)}">Slet opslag</button></div>`:''}</article>`}
 function group(entries,filter){
   const days=new Map();for(const e of entries){const date=e.displayDate;if(filter&&date!==filter)continue;if(!days.has(date))days.set(date,[]);days.get(date).push(e)}
   // Today first, then future dates ascending; past dates descending.
   // The current day's cards automatically move into the past at midnight on next load.
   return [...days].sort((a,b)=>{
     const aPast=a[0]<today,bPast=b[0]<today;
     if(aPast!==bPast)return aPast?1:-1;
     return aPast?b[0].localeCompare(a[0]):a[0].localeCompare(b[0]);
   });
 }
 function current(){return state.entries.filter(x=>x.classKey===state.classKey)}
 function noticeCard(e,archived=false){
  const n=noticeMeta(e);const remaining=n.end?daysUntil(n.end,today):null;
  const countdown=n.type==='deadline'&&!archived&&remaining!==null?`<span class="ec-countdown ${remaining<=1?'urgent':remaining<=3?'soon':'relaxed'}">${remaining===0?'I dag':remaining===1?'I morgen':remaining+' dage tilbage'}</span>`:'';
  const own=teacherPage&&state.teacherVerified&&state.teacher?.uid===e.ownerUid;
  return `<article class="ec-important-card"><div class="ec-important-top"><span class="ec-important-type">${esc(noticeTypes[n.type])}${n.type==='deadline'&&n.end?`<span class="ec-important-deadline" style="font-size:15px;font-weight:750;text-transform:none;letter-spacing:normal;color:#473b24"> · ${esc(formatDate(n.end))}</span>`:''}</span>${countdown}</div><h3>${esc(e.subject)}</h3>${e.text?`<div class="bodytext">${esc(e.text)}</div>`:''}${n.end&&n.type!=='deadline'?`<div class="ec-important-date">${n.type==='event'?'Dato':'Synligt til og med'} ${esc(formatDate(n.end))}</div>`:''}${own?`<div class="teacher-actions"><button type="button" data-notice-edit="${esc(e.id)}">✎ Rediger</button><button type="button" data-notice-delete="${esc(e.id)}" class="danger">Slet opslag</button></div>`:''}</article>`;
 }
 function noticeSection(){
  const active=current().filter(e=>{const n=noticeMeta(e);return n&&e.date<=today&&(!n.end||n.end>=today)}).sort((a,b)=>{const x=noticeMeta(a),y=noticeMeta(b);return (x.type==='deadline'?0:1)-(y.type==='deadline'?0:1)||(x.end||'9999').localeCompare(y.end||'9999')||b.date.localeCompare(a.date)||a.subject.localeCompare(b.subject,'da')});
  const archived=teacherPage&&state.teacherVerified?current().filter(e=>{const n=noticeMeta(e);return n&&n.end&&n.end<today&&e.ownerUid===state.teacher?.uid}).sort((a,b)=>noticeMeta(b).end.localeCompare(noticeMeta(a).end)):[];
  return (active.length?`<section class="ec-important" aria-label="Vigtige opslag"><h2>📌 Vigtige opslag</h2><div class="ec-important-grid">${active.map(e=>noticeCard(e)).join('')}</div></section>`:'')+(archived.length?`<details class="ec-important-archive"><summary>Arkiverede opslag (${archived.length})</summary><div class="ec-important-grid">${archived.map(e=>noticeCard(e,true)).join('')}</div></details>`:'');
 }
 function render(){
  today=calendarToday();
  const published=current().filter(e=>!noticeMeta(e));
  const subjects=[...new Set(published.map(e=>String(e.subject||'Fag').trim()))].sort((a,b)=>a.localeCompare(b,'da'));
  if(state.subject&&!subjects.includes(state.subject))state.subject='';
  const filtered=published.filter(e=>!state.subject||String(e.subject||'Fag').trim()===state.subject);
  const lessons=filtered.map(e=>({...e,displayDate:e.date,kind:'lesson'}));
  const homeworks=filtered.filter(e=>e.homework&&dateString(e.dueDate));
  const due=homeworks.map(e=>({...e,displayDate:e.dueDate,kind:'due'}));
  // Calendar: only posts on their teaching date. Homework tab: only homework on its due date.
  const all=state.onlyHomework ? due : lessons;
  const classOptions=state.classes.map(([k,n])=>`<option value="${esc(k)}" ${k===state.classKey?'selected':''}>${esc(n)}</option>`).join('');
  const subjectOptions=`<option value="">Alle fag</option>`+subjects.map(subject=>`<option value="${esc(subject)}" ${subject===state.subject?'selected':''}>${esc(subject)}</option>`).join('');
  const groups=group(all);
  const upcomingHomeworkCount=new Set(homeworks.filter(e=>e.dueDate>=today).map(e=>e.id||`${e.classKey}|${e.subject}|${e.date}|${e.dueDate}|${e.homework}`)).size;
  const homeworkHint=upcomingHomeworkCount?`<span class="homework-hint">Du har ${upcomingHomeworkCount} kommende ${upcomingHomeworkCount===1?'lektie':'lektier'}</span>`:'';
  root.innerHTML=`${demo?'<div class="notice" style="margin:0 0 16px;background:#fff8e9;border-color:#e4d4ad">🧪 <strong>Prøvevisning</strong> – kun opslag gemt i denne browser. Dette er ikke offentliggjort til eleverne.</div>':''}<header><div><h1>Klassens kalender</h1><p>Undervisning · Materialer · Lektier · Vigtige opslag</p></div>${teacherPage?`<div class="teacher-header">${state.teacherVerified?`<span class="teacher-ready">✓ Læreradministration</span><button type="button" id="teacherNotice" class="ec-new-notice">+ Opret opslag</button><button type="button" id="teacherLogout">Log ud</button>`:`<button type="button" id="teacherLogin">🔐 Log ind som lærer</button>`}</div>`:'<span class="cal-icon">📅</span>'}</header><div class="filters"><label>Klasse<select id="classSelect">${classOptions}</select></label><label>Fag<select id="subjectSelect">${subjectOptions}</select></label><div class="tabs"><button id="tabAll" class="${state.onlyHomework?'':'active'}">Kalender</button><button id="tabHw" class="${state.onlyHomework?'active':''}">Kun lektier${homeworkHint}</button></div></div>${noticeSection()}<div id="timeline">${groups.length?groups.map(([day,items])=>`<section class="day${state.onlyHomework&&day<today?' past-due':''}" data-day="${esc(day)}"><h2>${day===today?'<span style="display:inline-block;background:#d9ece0;color:#265942;padding:2px 9px;border-radius:8px;font-size:13px;margin-right:6px">I dag</span> ':''}${esc(formatDate(day))}</h2><div class="day-entries">${items.map(e=>card(e,e.kind==='due'?'due':'lesson')).join('')}</div></section>`).join(''):'<div class="notice">Ingen opslag i denne visning endnu.</div>'}</div><footer>Opslagene opdateres af klassens lærere. I »Kun lektier« vises lektier på datoen, de skal være lavet til.</footer>`;
  if(teacherPage){
    const login=$(root,'#teacherLogin');if(login)login.onclick=()=>teacherLogin();
    const notice=$(root,'#teacherNotice');if(notice)notice.onclick=()=>teacherNoticeEdit();
    for(const btn of root.querySelectorAll('[data-notice-edit]'))btn.onclick=()=>teacherNoticeEdit(state.entries.find(e=>e.id===btn.dataset.noticeEdit));
    for(const btn of root.querySelectorAll('[data-notice-delete]'))btn.onclick=()=>teacherNoticeDelete(state.entries.find(e=>e.id===btn.dataset.noticeDelete));
    const logout=$(root,'#teacherLogout');if(logout)logout.onclick=async()=>{if(!teacherServices)return;await teacherServices.authSdk.signOut(teacherServices.auth);state.teacher=null;state.teacherVerified=false;render()};
    for(const btn of root.querySelectorAll('[data-edit]'))btn.onclick=()=>teacherEdit(state.entries.find(e=>e.id===btn.dataset.edit));
    for(const btn of root.querySelectorAll('[data-delete]'))btn.onclick=()=>teacherDelete(state.entries.find(e=>e.id===btn.dataset.delete));
  }
  $(root,'#classSelect').onchange=e=>{state.classKey=e.target.value;state.subject='';try{localStorage.setItem('elevkalender.sidsteKlasse',state.classKey)}catch{};render()};
  $(root,'#subjectSelect').onchange=e=>{state.subject=e.target.value;render()};
  $(root,'#tabAll').onclick=()=>{state.onlyHomework=false;render()};
  $(root,'#tabHw').onclick=()=>{state.onlyHomework=true;render()};

 }
  let teacherServices=null;
  function teacherOverlay(title,inner){
    document.getElementById('elevcal-teacher-overlay')?.remove();
    const backdrop=document.createElement('div');backdrop.className='elevcal-teacher-backdrop';backdrop.id='elevcal-teacher-overlay';
    backdrop.innerHTML=`<section class="elevcal-teacher-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="elevcal-dialog-head"><h2>${esc(title)}</h2><button type="button" class="ec-secondary" id="ec-modal-close">✕ Luk</button></div>${inner}</section>`;
    document.body.append(backdrop);
    const close=()=>backdrop.remove();backdrop.querySelector('#ec-modal-close').onclick=close;
    backdrop.addEventListener('click',ev=>{if(ev.target===backdrop)close()});
    return {element:backdrop,close};
  }
  async function checkTeacher(){
    teacherServices=await services();const {auth,authSdk,db,dbSdk}=teacherServices;
    if(typeof auth.authStateReady==='function')await auth.authStateReady();
    if(!auth.currentUser)return false;
    const teacherDoc=await dbSdk.getDoc(dbSdk.doc(db,'teachers',auth.currentUser.uid));
    state.teacherVerified=teacherDoc.exists()&&teacherDoc.data().active===true;
    state.teacher=state.teacherVerified?auth.currentUser:null;
    render();return state.teacherVerified;
  }
  async function teacherLogin(){
    const {element,close}=teacherOverlay('Log ind som lærer',`<p class="ec-muted">Brug din eksisterende lærerlogin til elevkalenderen.</p><form id="ec-admin-login" class="ec-admin-form"><label>Mailadresse<input type="email" name="email" autocomplete="username" required></label><label>Adgangskode<input type="password" name="password" autocomplete="current-password" required></label><p class="ec-admin-msg" role="status"></p><button type="submit" class="ec-primary">Log ind</button></form>`);
    const form=element.querySelector('form'),status=element.querySelector('.ec-admin-msg');
    form.onsubmit=async ev=>{
      ev.preventDefault();const button=form.querySelector('button[type=submit]');button.disabled=true;status.textContent='Logger ind …';
      try{teacherServices=await services();await teacherServices.authSdk.signInWithEmailAndPassword(teacherServices.auth,form.elements.email.value,form.elements.password.value);
        if(!await checkTeacher()){status.textContent='Kontoen er ikke godkendt som lærer.';return}
        close();
      }catch(err){status.textContent='Login mislykkedes: '+noteMessage(err)}finally{button.disabled=false}
    };
  }
  function noticeGroup(entry){const n=noticeMeta(entry);return n?state.entries.filter(e=>e.ownerUid===entry.ownerUid&&noticeMeta(e)?.group===n.group):[]}
  function updateClassChoices(preferred){const known=new Map();for(const e of state.entries){if(!known.has(e.classKey))known.set(e.classKey,label(e.className,e.date))}state.classes=[...known.entries()].sort((a,b)=>a[1].localeCompare(b[1],'da'));state.classKey=known.has(preferred)?preferred:known.has(state.classKey)?state.classKey:state.classes[0]?.[0]||'';}
  function teacherNoticeEdit(entry){
    if(!state.teacherVerified||!state.teacher||entry&&entry.ownerUid!==state.teacher.uid)return;
    const n=noticeMeta(entry),siblings=noticeGroup(entry),uid=state.teacher.uid;
    const date=entry?.date||calendarToday(),sy=yearOf(date);
    const available=new Map();for(const e of state.entries){if(e.schoolYear===sy&&e.classKey&&e.className)available.set(e.classKey,e.className)}
    const choices=[...available].sort((a,b)=>a[1].localeCompare(b[1],'da'));
    const mine=new Set(state.entries.filter(e=>e.schoolYear===sy&&e.ownerUid===uid).map(e=>e.classKey));
    const selected=new Set(entry?siblings.map(e=>e.classKey):available.has(state.classKey)?[state.classKey]:[]);
    const {element,close}=teacherOverlay(entry?'Rediger vigtigt opslag':'Opret vigtigt opslag',`<p class="ec-muted">Opslaget vises i sin egen sektion øverst i Elevkalenderen fra offentliggørelsen. Det er ikke knyttet til en undervisningstavle.</p><form class="ec-admin-form" id="ec-notice-form"><div class="ec-section"><h3>Klasser · ${esc(sy)}</h3><div class="ec-actions"><button type="button" class="ec-secondary" id="ec-notice-all">Vælg alle mine klasser</button><button type="button" class="ec-secondary" id="ec-notice-none">Fravælg alle</button></div><div class="ec-notice-classes">${choices.map(([k,name])=>`<label class="ec-notice-class"><input type="checkbox" name="classes" value="${esc(k)}" ${selected.has(k)?'checked':''}> ${esc(name)}</label>`).join('')||'<p class="ec-muted">Ingen klasser er oprettet i dette skoleår endnu. Du kan tilføje en nedenfor.</p>'}</div><label>Tilføj en ny klasse (valgfrit)<input name="newClass" maxlength="100" placeholder="Fx 7.B"></label><p class="ec-muted">Brug en eksisterende klasse, hvis den allerede findes. Ved redigering gælder ændringerne alle valgte klasser.</p></div><label>Opslagstype<select name="kind"><option value="info">📢 Information</option><option value="deadline">📌 Deadline</option><option value="event">📅 Begivenhed</option></select></label><label>Overskrift<input name="heading" maxlength="100" required></label><label>Beskrivelse<textarea name="description" rows="4" maxlength="15000"></textarea></label><label><span id="ec-notice-date-label">Synligt til og med (valgfrit)</span><input name="end" type="date"></label><p class="ec-muted" id="ec-notice-hint"></p><p class="ec-admin-msg" role="status"></p><div class="ec-actions"><button type="submit" class="ec-primary">${entry?'Gem ændringer':'Offentliggør opslag'}</button><button type="button" class="ec-secondary" id="ec-notice-cancel">Annuller</button></div></form>`);
    const form=element.querySelector('form'),status=element.querySelector('.ec-admin-msg');
    form.elements.kind.value=n?.type||'deadline';form.elements.heading.value=entry?.subject||'';form.elements.description.value=entry?.text||'';form.elements.end.value=n?.end||'';
    const boxes=()=>[...form.querySelectorAll('input[name=classes]')];
    element.querySelector('#ec-notice-all').onclick=()=>boxes().forEach(b=>b.checked=mine.has(b.value));
    element.querySelector('#ec-notice-none').onclick=()=>boxes().forEach(b=>b.checked=false);
    element.querySelector('#ec-notice-cancel').onclick=close;
    function updateKind(){const k=form.elements.kind.value;form.elements.end.required=k!=='info';element.querySelector('#ec-notice-date-label').textContent=k==='deadline'?'Deadline':k==='event'?'Dato for begivenheden':'Synligt til og med (valgfrit)';element.querySelector('#ec-notice-hint').textContent=k==='deadline'?'Eleverne ser automatisk antal dage tilbage. Opslaget arkiveres dagen efter fristen.':k==='event'?'Opslaget er synligt frem til og med datoen.':'Uden udløbsdato er opslaget synligt, indtil du sletter det.';}
    form.elements.kind.onchange=updateKind;updateKind();
    form.onsubmit=async ev=>{
      ev.preventDefault();if(!state.teacherVerified||uid!==teacherServices?.auth.currentUser?.uid)return;
      const button=form.querySelector('[type=submit]'),kind=form.elements.kind.value,end=form.elements.end.value,heading=form.elements.heading.value.trim(),description=form.elements.description.value.trim();
      const chosen=new Map(boxes().filter(b=>b.checked).map(b=>[b.value,available.get(b.value)]));
      const newName=form.elements.newClass.value.trim();if(newName){const existing=choices.find(([,v])=>similarClassName(v)===similarClassName(newName));if(existing)chosen.set(existing[0],existing[1]);else chosen.set(classKey(newName,date),newName)}
      if(!chosen.size){status.textContent='Vælg mindst én klasse.';return}if(!heading||heading.length>100||description.length>15000){status.textContent='Angiv en gyldig overskrift og beskrivelse.';return}if(!Object.hasOwn(noticeTypes,kind)||kind!=='info'&&!dateString(end)||end&&(!dateString(end)||end<date)){status.textContent='Vælg en dato fra offentliggørelsesdagen eller senere.';return}if([...chosen].some(([k,v])=>k.length>150||!v||v.length>100)){status.textContent='Klassenavnet er for langt.';return}
      if(chosen.size+siblings.length>450){status.textContent='Vælg færre klasser.';return}
      const group=n?.group||crypto.randomUUID(),boardId=`notice-v1_${kind}_${end||'none'}_${group}`;
      const {db,dbSdk}=teacherServices,batch=dbSdk.writeBatch(db),next=[];
      for(const [key,name] of chosen){const prev=siblings.find(e=>e.classKey===key),id=prev?.id||uidSafe(uid+'_notice_'+crypto.randomUUID());const post={id,ownerUid:uid,classKey:key,className:name,schoolYear:sy,subject:heading,date,boardId,text:description,materials:[],homework:'',dueDate:'',homeworkMaterials:[],selectedItemIds:[],slidesSuggested:true,published:true,updatedAt:dbSdk.serverTimestamp()};batch.set(dbSdk.doc(db,'calendarEntries',id),post);next.push(post)}
      for(const old of siblings){if(!chosen.has(old.classKey))batch.delete(dbSdk.doc(db,'calendarEntries',old.id))}
      button.disabled=true;status.textContent='Gemmer …';
      try{await batch.commit();const oldIds=new Set(siblings.map(e=>e.id));state.entries=state.entries.filter(e=>!oldIds.has(e.id)).concat(next);updateClassChoices(chosen.has(state.classKey)?state.classKey:chosen.keys().next().value);close();render()}catch(err){status.textContent=err?.code==='permission-denied'?'Firebase afviste opslaget. Din lærerkonto er godkendt, men databasens regler tillod ikke gemningen. Teksten er stadig her, så du kan prøve igen.': 'Kunne ikke gemme opslaget: '+noteMessage(err)}finally{button.disabled=false}
    };
  }
  async function teacherNoticeDelete(entry){
    if(!entry||!state.teacherVerified||entry.ownerUid!==state.teacher?.uid||entry.ownerUid!==teacherServices?.auth.currentUser?.uid)return;
    const group=noticeGroup(entry);if(!confirm(`Vil du slette »${entry.subject}« fra ${group.length===1?'klassen':'alle '+group.length+' valgte klasser'}? Handlingen kan ikke fortrydes.`))return;
    try{const {db,dbSdk}=teacherServices,batch=dbSdk.writeBatch(db);for(const e of group)batch.delete(dbSdk.doc(db,'calendarEntries',e.id));await batch.commit();const ids=new Set(group.map(e=>e.id));state.entries=state.entries.filter(e=>!ids.has(e.id));updateClassChoices(state.classKey);render()}catch(err){alert('Kunne ikke slette opslaget: '+noteMessage(err))}
  }
  function teacherMaterialsEditor(container,items,name){
    let links=(items||[]).map(x=>({...x}));
    const host=container.querySelector(`[data-material-list="${name}"]`);
    const redraw=()=>{
      host.replaceChildren();
      for(const [i,link] of links.entries()){
        const row=document.createElement('div');row.className='ec-material-row';
        const title=document.createElement('input');title.placeholder='Navn på materialet';title.value=link.name||'';
        const address=document.createElement('input');address.placeholder='https://…';address.type='url';address.value=link.url||'';
        const remove=document.createElement('button');remove.type='button';remove.className='ec-secondary';remove.textContent='Fjern';
        title.oninput=()=>{link.name=title.value};address.oninput=()=>{link.url=address.value};remove.onclick=()=>{links.splice(i,1);redraw()};
        row.append(title,address,remove);host.append(row);
      }
    };
    container.querySelector(`[data-add-material="${name}"]`).onclick=()=>{if(links.length>=30)return;links.push({name:'',url:''});redraw()};redraw();
    return ()=>{const result=[];for(const link of links){if(!link.name&&!link.url)continue;const safe=url(link.url);if(!safe||!safe.startsWith('https:'))throw new Error('Alle materialelinks skal være gyldige https-adresser.');result.push({name:String(link.name||'Materiale').trim().slice(0,150),url:safe,...(link.slideStart>0?{slideStart:link.slideStart}:{})})}return result};
  }
  function teacherEdit(entry){
    if(!entry||!state.teacherVerified||entry.ownerUid!==state.teacher?.uid)return;
    const {element,close}=teacherOverlay('Rediger opslag',`<p class="ec-muted">${esc(entry.subject)} · ${esc(formatDate(entry.date))} · ${esc(entry.className)}</p>
      <form class="ec-admin-form" id="ec-admin-edit"><label>Indhold til eleverne<textarea name="lesson" rows="5"></textarea></label>
      <div class="ec-section"><h3>Materialer til undervisningen</h3><div data-material-list="lesson"></div><button type="button" class="ec-secondary" data-add-material="lesson">+ Tilføj link</button></div>
      <label>Lektier (valgfrit)<textarea name="homework" rows="3"></textarea></label><label>Lektier til dato<input name="due" type="date"></label>
      <div class="ec-section"><h3>Materialer til lektien</h3><p class="ec-muted">Disse links vises kun i lektieoversigten.</p><div data-material-list="homework"></div><button type="button" class="ec-secondary" data-add-material="homework">+ Tilføj link</button></div>
      <p class="ec-admin-msg" role="status"></p><div class="ec-actions"><button type="submit" class="ec-primary">Gem ændringer</button><button type="button" class="ec-secondary" id="ec-admin-cancel">Annuller</button></div></form>`);
    const form=element.querySelector('form');
    form.elements.lesson.value=entry.text||'';form.elements.homework.value=entry.homework||'';form.elements.due.value=entry.dueDate||'';
    const lessonLinks=teacherMaterialsEditor(element,entry.materials,'lesson');
    const homeworkLinks=teacherMaterialsEditor(element,entry.homeworkMaterials,'homework');
    element.querySelector('#ec-admin-cancel').onclick=close;
    form.onsubmit=async ev=>{
      ev.preventDefault();const status=element.querySelector('.ec-admin-msg'),button=form.querySelector('[type=submit]');
      if(!state.teacherVerified||entry.ownerUid!==teacherServices?.auth.currentUser?.uid)return;
      const hw=form.elements.homework.value.trim(),due=form.elements.due.value;
      if(hw&&!dateString(due)){status.textContent='Vælg en dato for lektien.';return}
      let materials,homeworkMaterials;
      try{materials=lessonLinks();homeworkMaterials=hw?homeworkLinks():[]}catch(err){status.textContent=err.message;return}
      const update={id:entry.id,ownerUid:entry.ownerUid,classKey:entry.classKey,className:entry.className,schoolYear:entry.schoolYear,subject:entry.subject,date:entry.date,boardId:entry.boardId,
        selectedItemIds:Array.isArray(entry.selectedItemIds)?entry.selectedItemIds:[],text:form.elements.lesson.value.trim(),materials,homework:hw,dueDate:hw?due:'',homeworkMaterials,
        slidesSuggested:true,published:true,updatedAt:teacherServices.dbSdk.serverTimestamp()};
      button.disabled=true;status.textContent='Gemmer …';
      try{await teacherServices.dbSdk.setDoc(teacherServices.dbSdk.doc(teacherServices.db,'calendarEntries',entry.id),update);
        state.entries=state.entries.map(e=>e.id===entry.id?{...update,updatedAt:null}:e);close();render();
      }catch(err){status.textContent='Kunne ikke gemme: '+noteMessage(err)}finally{button.disabled=false}
    };
  }
  async function teacherDelete(entry){
    if(!entry||!state.teacherVerified||entry.ownerUid!==state.teacher?.uid)return;
    if(!window.confirm(`Vil du slette opslaget fra ${entry.subject} den ${formatDate(entry.date)}?\n\nTilknyttede lektier slettes også. Undervisningstavlen ændres ikke. Dette kan ikke fortrydes.`))return;
    try{await teacherServices.dbSdk.deleteDoc(teacherServices.dbSdk.doc(teacherServices.db,'calendarEntries',entry.id));
      state.entries=state.entries.filter(e=>e.id!==entry.id);render();
    }catch(err){window.alert('Kunne ikke slette opslaget: '+noteMessage(err))}
  }
  render();
  setInterval(()=>{if(calendarToday()!==today)render()},30000);
  if(teacherPage){
    try{await checkTeacher()}catch(err){console.warn('Lærergodkendelse kunne ikke hentes',err)}
  }
}
