/* Permanent, fælles ordhistorik. Alle nøgler med undervisningstavle.-præfiks indgår i tavlens backup. */
const UTWordHistory=(()=>{
 'use strict';
 const key='undervisningstavle.brainbreak.wordle.history.v1';
 function read(storage){const raw=storage.getItem(key);if(raw===null)return {};const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([k,v])=>!/^(da|en|de):[4-7]$/.test(k)||!Array.isArray(v)||v.some(w=>typeof w!=='string')))throw Error('Ugyldig ordhistorik.');return value}
 function shuffle(list,random){const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
 function draw(storage,pool,lang,len,n,random=Math.random){const words=[...new Set(pool)],k=lang+':'+len;if(!/^(da|en|de):[4-7]$/.test(k)||!Number.isInteger(n)||n<1||words.length<n)throw Error('For få ord i ordbanken.');const h=read(storage),used=new Set(h[k]||[]),selected=[];
  // Udtøm altid den gamle pulje, før en ny cyklus begynder. Ingen dobbeltord i samme runde.
  const unused=shuffle(words.filter(w=>!used.has(w)),random);while(selected.length<n&&unused.length){const w=unused.pop();selected.push(w);used.add(w)}
  if(selected.length<n){used.clear();const rest=shuffle(words.filter(w=>!selected.includes(w)),random);while(selected.length<n){const w=rest.pop();selected.push(w);used.add(w)}}
  // Ved et cyklusskifte tæller kun ord trukket fra den nye cyklus.
  h[k]=[...used];storage.setItem(key,JSON.stringify(h));return selected;
 }
 function remember(storage,words,lang,len){const h=read(storage),k=lang+':'+len;h[k]=[...new Set([...(h[k]||[]),...words])];storage.setItem(key,JSON.stringify(h))}
 function remaining(storage,pool,lang,len){const h=read(storage),used=new Set(h[lang+':'+len]||[]);return [...new Set(pool)].filter(w=>!used.has(w)).length}
 function reset(storage){storage.removeItem(key)}
 return {key,read,draw,remember,remaining,reset};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=UTWordHistory;
