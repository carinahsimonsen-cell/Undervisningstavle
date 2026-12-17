/* Jeopardy – originale quizzer, lokal quizbank og spilregler. */
(function(root){'use strict';
const KEY='undervisningstavle.brainbreak.pointduel.v1';
const clone=v=>JSON.parse(JSON.stringify(v));
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const str=(v,max,label)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw Error(label+' skal udfyldes (maks. '+max+' tegn).');return v.trim()};
function cleanQuiz(raw){
 if(!raw||!Array.isArray(raw.categories)||raw.categories.length<1||raw.categories.length>6)throw Error('Vælg 1–6 kategorier.');
 const title=str(raw.title,100,'Quiznavn'),names=new Set(),categories=raw.categories.map((cat,i)=>{
  const name=str(cat?.name,60,'Kategori '+(i+1));if(names.has(name.toLocaleLowerCase('da')))throw Error('Kategorierne skal have forskellige navne.');names.add(name.toLocaleLowerCase('da'));
  if(!Array.isArray(cat.clues)||cat.clues.length<1||cat.clues.length>5)throw Error(name+': vælg 1–5 felter.');
  const used=new Set(),clues=cat.clues.map((x,j)=>{const points=Number(x?.points);if(!Number.isInteger(points)||points<1||points>100000||used.has(points))throw Error(name+': pointværdier skal være positive, hele og forskellige.');used.add(points);return {points,answer:str(x?.answer,1200,name+' '+points+' – svar'),question:str(x?.question,600,name+' '+points+' – korrekt spørgsmål')}});
  clues.sort((a,b)=>a.points-b.points);return {name,clues};
 });
 const tiers=JSON.stringify(categories[0].clues.map(x=>x.points));if(categories.some(c=>JSON.stringify(c.clues.map(x=>x.points))!==tiers))throw Error('Alle kategorier skal have de samme pointværdier.');
 return {id:typeof raw.id==='string'&&raw.id?raw.id:uid(),title,categories};
}
function parseImport(value){
 const input=String(value||'').trim().replace(/^\x60{3}(?:json|tsv|text)?\s*/i,'').replace(/\s*\x60{3}$/,'');
 if(!input)throw Error('Indsæt en quiz først.');
 if(input.startsWith('{')){let raw;try{raw=JSON.parse(input)}catch{throw Error('JSON kunne ikke læses. Kontrollér formatet.')}return cleanQuiz({...raw,id:uid()})}
 const lines=input.split(/\r?\n/).filter(x=>x.trim());let title='Importeret quiz';
 if(lines[0]?.startsWith('Titel:'))title=lines.shift().slice(6).trim();
 if(/^kategori\s*\t/i.test(lines[0]||''))lines.shift();
 const cats=new Map();
 for(const [i,line] of lines.entries()){const parts=line.split('\t');if(parts.length!==4)throw Error('Linje '+(i+1)+': brug fire tabulatoradskilte felter: kategori, point, svar, korrekt spørgsmål.');const [name,points,answer,question]=parts.map(x=>x.trim());if(!cats.has(name))cats.set(name,{name,clues:[]});cats.get(name).clues.push({points,answer,question})}
 return cleanQuiz({title,categories:[...cats.values()]});
}
function readLibrary(storage){const raw=storage.getItem(KEY);if(raw===null)return [];let data;try{data=JSON.parse(raw)}catch{throw Error('Quizbanken kunne ikke læses. Dine data er ikke ændret.')}if(!Array.isArray(data)||data.some(x=>typeof x?.id!=='string'||!x.id)||new Set(data.map(x=>x.id)).size!==data.length)throw Error('Quizbanken indeholder ugyldige data.');return data.map(cleanQuiz)}
function writeQuiz(storage,raw){const quiz=cleanQuiz(raw),old=readLibrary(storage),next=old.filter(x=>x.id!==quiz.id).concat(quiz);storage.setItem(KEY,JSON.stringify(next));return next}
function removeQuiz(storage,id){const next=readLibrary(storage).filter(x=>x.id!==id);storage.setItem(KEY,JSON.stringify(next));return next}
function createGame(quiz,names,negative=true){const q=cleanQuiz(quiz);if(!Array.isArray(names)||names.length<2||names.length>12)throw Error('Vælg 2–12 hold.');const teams=names.map((n,i)=>({name:str(n,40,'Hold '+(i+1)),score:0}));if(new Set(teams.map(t=>t.name.toLowerCase())).size!==teams.length)throw Error('Holdene skal have forskellige navne.');return {quiz:q,teams,negative:!!negative,active:0,used:[],current:null,finished:false}}
const tileKey=(c,r)=>c+':'+r;
function clue(g){return g.current?g.quiz.categories[g.current.c]?.clues[g.current.r]:null}
function total(g){return g.quiz.categories.reduce((n,c)=>n+c.clues.length,0)}
function winners(g){const max=Math.max(...g.teams.map(t=>t.score));return g.teams.filter(t=>t.score===max)}
function transition(g,a){
 const next=clone(g);if(next.finished)return g;
 if(a.type==='team'){if(!Number.isInteger(a.index)||!next.teams[a.index]||next.current?.resolved)return g;next.active=a.index;return next}
 if(a.type==='open'){if(next.current||!next.quiz.categories[a.c]?.clues[a.r]||next.used.includes(tileKey(a.c,a.r)))return g;next.current={c:a.c,r:a.r,attempted:[],revealed:false,resolved:false,result:''};return next}
 if(a.type==='finish'){next.finished=true;next.current=null;return next}
 const cur=next.current,x=clue(next);if(!cur||!x)return g;
 if(a.type==='reveal'){if(cur.revealed)return g;cur.revealed=true;return next}
 if(a.type==='back'){if(cur.attempted.length||cur.revealed||cur.resolved)return g;next.current=null;return next}
 if(a.type==='next'){if(!cur.resolved)return g;next.used.push(tileKey(cur.c,cur.r));next.current=null;if(next.used.length===total(next))next.finished=true;return next}
 if(cur.resolved)return g;
 if(a.type==='correct'||a.type==='wrong'){
  if(cur.attempted.includes(next.active))return g;
  if(a.type==='correct'){next.teams[next.active].score+=x.points;cur.revealed=true;cur.resolved=true;cur.result='correct';return next}
  if(next.negative)next.teams[next.active].score-=x.points;cur.attempted.push(next.active);
  if(cur.revealed||cur.attempted.length===next.teams.length){cur.revealed=true;cur.resolved=true;cur.result='none'}return next
 }
 if(a.type==='pass'){cur.revealed=true;cur.resolved=true;cur.result='none';return next}
 return g;
}
const sample={title:'Hurtig blanding',categories:[
 {name:'Danmark',clues:[{points:100,answer:'Denne by er Danmarks hovedstad.',question:'Hvad er København?'},{points:200,answer:'Denne ø ligger mellem Jylland og Sjælland.',question:'Hvad er Fyn?'},{points:300,answer:'Denne forfatter skrev eventyret Den grimme ælling.',question:'Hvem er H.C. Andersen?'}]},
 {name:'Natur',clues:[{points:100,answer:'Denne planet kaldes den røde planet.',question:'Hvad er Mars?'},{points:200,answer:'Dette stof har den kemiske formel H₂O.',question:'Hvad er vand?'},{points:300,answer:'Denne proces bruger planter til at omdanne lysenergi til kemisk energi.',question:'Hvad er fotosyntese?'}]},
 {name:'Sprog',clues:[{points:100,answer:'Dette engelske ord betyder hund.',question:'Hvad er dog?'},{points:200,answer:'Denne ordklasse beskriver typisk en handling.',question:'Hvad er udsagnsord (verber)?'},{points:300,answer:'Dette er flertalsformen af det engelske ord child.',question:'Hvad er children?'}]},
 {name:'Matematik',clues:[{points:100,answer:'Dette er 7 gange 8.',question:'Hvad er 56?'},{points:200,answer:'Denne geometriske figur har tre sider.',question:'Hvad er en trekant?'},{points:300,answer:'Dette tal er kvadratroden af 144.',question:'Hvad er 12?'}]}
]};
const api={KEY,uid,clone,cleanQuiz,parseImport,readLibrary,writeQuiz,removeQuiz,createGame,tileKey,clue,total,winners,transition,sample};
if(typeof module==='object'&&module.exports)module.exports=api;else root.UTPointDuel=api;
})(typeof globalThis==='object'?globalThis:this);
