// The Tables page (couple/tables.html), in tabs: seating everyone who said yes, sending each guest their
// table number on the wedding morning, and the map of the hall: the Centrium Ballroom as Avenra Gardens set
// it, every table under its own number, showing whose side it is for, how full it is, and who sits there.
// Guests see the same hall on their invitation with their own table lit up, while Settings says they do.
//
// Seating is a seating chart, like the board at a wedding's entrance: every table, with the names at it and
// whose side it's for. Tap a name, then a table (with a mouse, a name can be dragged too). Nobody places
// anything on the map: Table 5 on the chart is the hotel's Table 5, and the couple's own table is the hotel's
// head table, so the map follows the seating by itself.
//
// The plan lives here while the page is open: every change shows at once and is then sent to the server
// as the whole plan (persist). Each save carries the version it was made on; if the other phone saved
// first, the server turns it back and this page loads the newer plan instead, so nobody's change is
// quietly undone. Every 15 seconds the page asks whether anything changed (new replies, the other phone),
// and pauses while a name is being dragged. The hall is drawn by /table-map.js, the same drawing a guest's
// invitation uses for their map.
(() => {
'use strict';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const M=window.TableMap,root=$('#tp'),bootEl=$('#tables-boot');
if(!M||!root||!bootEl)return;
const {esc,clamp}=M;
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const smooth=()=>reduce.matches?'auto':'smooth';
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const icon=id=>`<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
const boot=JSON.parse(bootEl.textContent),URLS=boot.urls,CSRF=root.dataset.csrf;
const NEW_SINCE=boot.newSince?Date.parse(boot.newSince):null;
const MAX_TABLES=100,VIEWS=['seat','send','hall'];
const urlFor=(pattern,id)=>pattern.replace('/0/',`/${id}/`);

/* ---------- What the page holds ---------- */
let G=[],T=[],R=[],S={},WAITING={invitations:0,seats:0},NOTES=[];
let version=0,stamp='';
const ui={view:VIEWS.includes(boot.view)?boot.view:'seat',
  // Seating: the guest picked up (a tap) or being dragged, the table being changed, a removal waiting for
  // its yes, the box that says how many tables, and what the lists are narrowed to.
  picked:null,dragId:null,editing:null,confirm:null,setup:false,pending:null,side:'',q:'',reset:null,showAll:false,
  // Sending
  sendSide:'',
  // The hall map: the table tapped (by its number, 0 for the couple's), whether the hall is drawn in, and
  // which guest's table the Send tab last showed on its map.
  hallPick:null,hallIntro:false,nextShown:null,
  undo:null,s:154,per:10,hidden:new Set(),keyboard:false};
const guest=id=>G.find(g=>g.id===id);
const tableOf=id=>T.find(t=>t.id===id);
const guestTables=()=>T.filter(t=>!t.couple).sort((a,b)=>a.n-b.n);
const roundTables=()=>guestTables().filter(t=>t.shape==='round');
const coming=()=>G;
const at=t=>G.filter(g=>g.table===t.id);
const used=t=>at(t).reduce((a,g)=>a+g.people,0);
// Seats for guests: the couple's own two at their table never count as free.
const cap=t=>t.couple?t.seats-2:t.seats;
const free=t=>cap(t)-used(t);
const nameOf=t=>t.couple?'your table':`${t.shape==='long'?'Long table':'Table'} ${t.n}`;
const NameOf=t=>t.couple?'Your table':nameOf(t);
const people=list=>list.reduce((a,g)=>a+g.people,0);
const nextNumber=()=>{const taken=new Set(guestTables().map(t=>t.n));let n=1;while(taken.has(n))n++;return n;};
// A new piece's name: short, unique, and safe in an address.
const newKey=p=>p+Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);
// "12" or "table 12" in the search box finds that table; anything else is looked for in the names.
const tableQuery=()=>{const m=ui.q.match(/^(?:table\s*)?(\d{1,3})$/);return m?+m[1]:null;};
const matches=g=>!ui.q||(tableQuery()==null&&(g.name.toLowerCase().includes(ui.q)||(g.si||'').toLowerCase().includes(ui.q)));
// A phone (or a narrow window): one column, and a bar at the foot of the screen for whoever is picked up.
const PHONE=matchMedia('(max-width:899px)');
const sideName=g=>g.side==='bride'?'Bride’s side':g.side==='groom'?'Groom’s side':'';
// Whose side a table is for, from who sits at it: one side, both, only guests with no side set, or nobody
// yet (''). The hotel's list works it out the same way (seating.table_side).
function sideOf(t){
  const s=new Set(at(t).map(g=>g.side==='bride'||g.side==='groom'?g.side:'none'));
  return s.has('bride')&&s.has('groom')?'both':s.has('bride')?'bride':s.has('groom')?'groom':s.size?'none':'';
}
const SIDE_WORDS={bride:'Bride’s side',groom:'Groom’s side',both:'Both sides',none:'No side set'};
const SIDE_SHORT={bride:'Bride’s',groom:'Groom’s',both:'Both sides',none:'No side'};
// 1, 2, 3, 4, 6, 8, 9 as "Tables 1–4, 6, 8, 9": runs of three or more joined up.
function tablesSaid(nums){
  const s=[...nums].sort((a,b)=>a-b),out=[];
  for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;
    if(j-i>=2){out.push(`${s[i]}–${s[j]}`);i=j+1;}else{out.push(String(s[i]));i++;}}
  return `${s.length===1?'Table':'Tables'} ${out.join(', ')}`;
}

function load(st){
  version=st.version;if(st.stamp)stamp=st.stamp;
  ui.s=st.size||154;ui.per=st.per||10;
  T=st.tables.map(t=>({id:t.key,n:t.n,seats:t.seats,shape:t.shape,x:t.x,y:t.y,rot:t.rot||0,couple:!!t.couple}));
  R=st.items.map(f=>({id:f.key,kind:f.kind,x:f.x,y:f.y,k:f.k||1,rot:f.rot||0}));
  G=st.guests.map(g=>({...g,isNew:!g.table&&NEW_SINCE!==null&&!!g.repliedAt&&Date.parse(g.repliedAt)>NEW_SINCE}));
  S=st.settings;WAITING=st.waiting;NOTES=st.notes;
  if(ui.picked!=null&&!guest(ui.picked))ui.picked=null;
  if(ui.editing&&!tableOf(ui.editing))ui.editing=null;
  if(ui.confirm&&!tableOf(ui.confirm))ui.confirm=null;
}
// What the plan says, in one line, to tell whether the server's copy differs from this one.
const sigOf=(tables,items,seats,size)=>JSON.stringify([size,tables.map(t=>[t.id,t.n,t.seats,t.shape,t.x,t.y,t.rot,t.couple]).sort(),
  items.map(f=>[f.id,f.kind,f.x,f.y,f.k,f.rot]).sort(),seats.sort()]);
const localSig=()=>sigOf(T,R,G.map(g=>[g.id,g.table,g.people]),ui.s);
const serverSig=st=>sigOf(st.tables.map(t=>({id:t.key,n:t.n,seats:t.seats,shape:t.shape,x:t.x,y:t.y,rot:t.rot||0,couple:!!t.couple})),
  st.items.map(f=>({id:f.key,kind:f.kind,x:f.x,y:f.y,k:f.k||1,rot:f.rot||0})),st.guests.map(g=>[g.id,g.table,g.people]),st.size||154);

/* ---------- Saving: the whole plan after every change, one save at a time ---------- */
let saving=false,dirty=false,gen=0,retry=null,signedOut=false;
const saveState=$('#save-state');
function showSave(how){
  saveState.dataset.state=how;
  saveState.textContent={saving:'Saving…',saved:'All changes saved',offline:'Not saved yet: no connection. Trying again…',out:'Signed out: changes are not being saved'}[how]||'';
}
function persist(){gen++;dirty=true;if(!saving)flush();}
async function call(url,body){
  const answer=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRFToken':CSRF,Accept:'application/json'},body:JSON.stringify(body)});
  if(answer.redirected||answer.status===403||!(answer.headers.get('Content-Type')||'').includes('json')){signedOut=true;throw new Error('signed out');}
  return answer;
}
function signedOutNow(){
  showSave('out');
  toast(`You've been signed out, so changes can't be saved. <a href="/accounts/login/?next=${encodeURIComponent(location.pathname)}">Sign in again</a>, then make them once more.`,false,true);
}
async function flush(){
  if(!dirty||signedOut)return;
  dirty=false;saving=true;showSave('saving');
  const mine=gen;
  try{
    const answer=await call(URLS.save,{version,size:ui.s,per:ui.per,
      tables:T.map(t=>({key:t.id,n:t.n,seats:t.seats,shape:t.shape||'round',x:t.x,y:t.y,rot:t.rot||0,couple:!!t.couple})),
      items:R.map(f=>({key:f.id,kind:f.kind,x:f.x,y:f.y,k:f.k||1,rot:f.rot||0})),
      seats:Object.fromEntries(G.map(g=>[g.id,g.table]))});
    const st=await answer.json();
    if(answer.status===409){
      // The other phone saved first: show the newer plan and ask for this change again.
      dirty=false;load(st.state);ui.undo=null;renderAll();showSave('saved');
      toast('That change wasn’t saved: the plan had just been changed on another phone. Here is the latest. Please make your change again.',false);
      return;
    }
    if(!answer.ok){
      dirty=false;showSave('');
      toast('That change couldn’t be saved. The page will reload with the plan as it is saved.',false);
      setTimeout(()=>location.reload(),2500);
      return;
    }
    version=st.version;
    if(!dirty&&gen===mine&&!drag){
      if(serverSig(st)!==localSig()){load(st);renderAll();}else{stamp=st.stamp;S=st.settings;WAITING=st.waiting;NOTES=st.notes;}
    }else stamp='';
    showSave('saved');
  }catch(error){
    if(signedOut){signedOutNow();return;}
    dirty=true;showSave('offline');
    clearTimeout(retry);retry=setTimeout(flush,4000);
  }finally{
    saving=false;
    if(dirty&&!signedOut&&saveState.dataset.state!=='offline')flush();
  }
}
// The page's settings save on their own, apart from the plan.
async function saveSettings(change){
  const was={...S};
  Object.assign(S,change);if(change.mapOn===false)S.map=false;
  renderAll();refreshSettings();
  try{
    const answer=await call(URLS.settings,change);
    if(!answer.ok)throw new Error(answer.status);
    const st=await answer.json();S=st.settings;renderAll();refreshSettings();
    return true;
  }catch(error){
    // Not saved: the page goes back to what is saved.
    S=was;renderAll();refreshSettings(true);
    if(signedOut)signedOutNow();else toast('That setting couldn’t be saved. Please try again in a moment.',false);
    return false;
  }
}
addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue='';}});

/* ---------- Keeping up with the other phone and with replies ---------- */
async function poll(){
  if(document.hidden||saving||dirty||drag||signedOut)return;
  const mine=gen,was=version;
  try{
    const answer=await fetch(`${URLS.state}?stamp=${encodeURIComponent(stamp)}`,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
    if(answer.redirected||!(answer.headers.get('Content-Type')||'').includes('json')){signedOut=true;signedOutNow();return;}
    const st=await answer.json();
    if(st.same||gen!==mine||saving||dirty||drag||st.version<version)return;
    const theirs=st.version!==was;
    load(st);if(theirs)ui.undo=null;renderAll();
    if(theirs)toast('The plan was just changed on another phone. You’re seeing the latest.',false);
  }catch(error){}
}
setInterval(poll,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});

/* Seat everyone: the bride's side first, then the groom's, then anyone with no side set; within each, the
   biggest parties first. A party joins a table its own side has started if it fits (snuggest fit first),
   else opens the next empty table, lowest number first, so each side's tables come together in number
   order (the bride's from Table 1, then the groom's). A party never splits, and the couple's table is only
   ever filled by hand. */
const SIDE_ORDER={bride:0,groom:1};
const sideRank=g=>g.side in SIDE_ORDER?SIDE_ORDER[g.side]:2;
function autoSeat(list){
  const placed=[],left=[];
  [...list].sort((a,b)=>sideRank(a)-sideRank(b)||b.people-a.people||a.name.localeCompare(b.name)).forEach(g=>{
    let best=null,score=-Infinity;
    for(const t of T){
      if(t.couple)continue;
      const f=free(t);if(f<g.people)continue;
      const here=at(t),sides=new Set(here.map(x=>x.side));let s;
      if(here.length&&sides.size===1&&sides.has(g.side))s=3000-(f-g.people)*10;
      else if(here.length&&sides.has(g.side))s=2000-(f-g.people)*10;
      else if(!here.length)s=1500-t.n;
      else s=-1000-(f-g.people)*10;
      if(s>score){score=s;best=t;}
    }
    if(best){g.table=best.id;placed.push(g);}else left.push(g);
  });
  return {placed,left};
}

/* ---------- Undo: one step back ---------- */
function snapshot(){ui.undo={guests:G.map(g=>[g.id,g.table]),tables:T.map(t=>({...t})),feats:R.map(f=>({...f})),s:ui.s,per:ui.per};}
function undo(){
  const u=ui.undo;if(!u)return;ui.undo=null;
  T=u.tables;R=u.feats;ui.s=u.s;ui.per=u.per;const m=new Map(u.guests);G.forEach(g=>{if(m.has(g.id))g.table=m.get(g.id);});
  if(ui.editing&&!tableOf(ui.editing))ui.editing=null;
  ui.pending=null;ui.confirm=null;ui.picked=null;
  renderAll();persist();toast('Put back as it was.',false);
}

/* ---------- The seating chart ---------- */
// A table seen from above, the size of a thumbnail: its number in the middle and a chair for every seat,
// filled in as people sit down, red for anyone more than the chairs. The couple's own two chairs are gold,
// side by side at the top, with any seats for family spread out either side of them.
function glyph(t){
  const u=used(t),c=cap(t),ring=23;
  if(t.shape==='long'&&!t.couple){
    const n=Math.max(c,u,1),per=Math.ceil(n/2),gap=46/per,r=clamp(gap*0.36,1.4,3.4),out=[];
    for(let k=0;k<n;k++){const top=k<per,i=top?k:k-per,x=-23+gap*(i+0.5);
      out.push(`<circle class="ch${k>=c?' is-over':k<u?' is-on':''}" cx="${x.toFixed(1)}" cy="${top?-14:14}" r="${r.toFixed(1)}"/>`);}
    return `<svg class="glyph" viewBox="-30 -30 60 60" aria-hidden="true">${out.join('')}<rect class="top" x="-26" y="-8.5" width="52" height="17" rx="3"/><text class="num is-small" y="4.6">${t.n}</text></svg>`;
  }
  const out=[];
  if(t.couple){
    const extra=Math.max(c,u),step=2*Math.PI/Math.max(extra+2,8),r=clamp(Math.PI*ring/Math.max(extra+2,8)*0.6,1.6,3.8);
    const chair=(a,cls)=>out.push(`<circle class="ch${cls}" cx="${(Math.cos(a)*ring).toFixed(1)}" cy="${(Math.sin(a)*ring).toFixed(1)}" r="${r.toFixed(1)}"/>`);
    chair(-Math.PI/2-step/2,' is-us');chair(-Math.PI/2+step/2,' is-us');
    for(let j=0;j<extra;j++){const side=j%2?-1:1,i=Math.floor(j/2)+1;chair(-Math.PI/2+side*(i+0.5)*step,j>=c?' is-over':j<u?' is-on':'');}
    return `<svg class="glyph is-couple" viewBox="-30 -30 60 60" aria-hidden="true">${out.join('')}<circle class="top" r="15.5"/><use class="rings" href="#i-rings" x="-9.5" y="-11" width="19" height="19"/></svg>`;
  }
  const n=Math.max(c,u,1),r=clamp(Math.PI*ring/n*0.58,1.6,3.8);
  for(let k=0;k<n;k++){const a=-Math.PI/2+k*2*Math.PI/n;
    out.push(`<circle class="ch${k>=c?' is-over':k<u?' is-on':''}" cx="${(Math.cos(a)*ring).toFixed(1)}" cy="${(Math.sin(a)*ring).toFixed(1)}" r="${r.toFixed(1)}"/>`);}
  return `<svg class="glyph" viewBox="-30 -30 60 60" aria-hidden="true">${out.join('')}<circle class="top" r="15.5"/><text class="num${t.n>99?' is-small':''}" y="${t.n>99?4.4:5.6}">${t.n}</text></svg>`;
}
// A guest as a name to tap: how many people the invitation brings, New for a yes since the last visit, and
// whose side they're on wherever the list isn't already sorted by side.
function chip(g,withSide){
  const cls=['gchip'];
  if(ui.picked===g.id)cls.push('is-picked');
  if(ui.dragId===g.id)cls.push('is-ghosted');
  if(ui.q&&matches(g))cls.push('is-match');
  const side=withSide?sideName(g)||'No side set':'';
  return `<button type="button" class="${cls.join(' ')}" data-guest="${g.id}" aria-pressed="${ui.picked===g.id}"><span class="gwho"><span class="gname">${esc(g.name)}</span>${side?`<span class="gside is-${g.side==='bride'||g.side==='groom'?g.side:'none'}">${side}</span>`:''}</span>${g.isNew&&!g.table?'<span class="tag-new">New</span>':''}<span class="ppl">${icon('i-person')}<span>${g.people}</span><span class="visually-hidden"> ${g.people===1?'person':'people'}</span></span></button>`;
}
function block(t,moving){
  const here=at(t).sort((a,b)=>a.name.localeCompare(b.name)),u=used(t),c=cap(t),left=c-u,id=esc(t.id),editing=ui.editing===t.id;
  const state=!moving?'':moving.table===t.id?'home':left>=moving.people?'fits':'tight';
  // Whose side the table is for, said on the card itself, in that side's colour.
  const side=t.couple?'':sideOf(t);
  const cls=['tb',t.couple?'is-couple':'',side?'is-side-'+side:'',u>c?'is-over':!t.couple&&left===0?'is-full':'',state?'is-'+state:'',editing?'is-editing':''].filter(Boolean).join(' ');
  const sub=t.couple?`<p class="tb-sub">${c?`Your table, with ${plural(c,'seat','seats')} for family`:'Your table, always together'}</p>`
    :side?`<p class="tb-side is-${side}">${SIDE_WORDS[side]}</p>`:'';
  let h=`<li class="${cls}" data-table="${id}"><div class="tb-head">${glyph(t)}<div class="tb-title"><h3 class="tb-name">${t.couple?'Naveen <span class="amp">&amp;</span> Dulanjani':esc(NameOf(t))}</h3>${sub}</div></div>`;
  if(here.length)h+=`<ul class="tb-guests" aria-label="At ${esc(nameOf(t))}">${here.map(g=>`<li>${chip(g)}</li>`).join('')}</ul>`;
  h+=foot(t,moving,state,u,c,left);
  if(editing)h+=tools(t);
  return h+'</li>';
}
// Under each table: how many seats are free, and Change; or, while someone is picked up, whether they fit.
function foot(t,moving,state,u,c,left){
  const id=esc(t.id);
  if(state==='fits')return `<div class="tb-foot is-target"><button type="button" class="button is-small tb-here" data-act="seat-here" data-table="${id}" aria-label="Seat ${esc(moving.name)} at ${esc(nameOf(t))}">${icon('i-check')}<span>Seat here</span></button><span>${plural(left,'seat','seats')} free</span></div>`;
  if(state==='tight')return `<div class="tb-foot is-tight"><span>${left>0?`Only ${plural(left,'seat','seats')} free`:'No seats free'}</span><button type="button" class="text-button" data-act="seat-here" data-table="${id}" aria-label="Seat ${esc(moving.name)} at ${esc(nameOf(t))} anyway">Seat here anyway</button></div>`;
  if(state==='home')return `<div class="tb-foot"><span>They’re at this table now.</span></div>`;
  let say,cls='';
  if(u>c){say=`${plural(u-c,'person','people')} more than chairs`;cls=' is-over';}
  else if(t.couple)say=c?(left?`${plural(left,'seat','seats')} free`:'Every seat taken'):'Just the two of you';
  else if(!left){say=`${icon('i-check')}Full`;cls=' is-full';}
  else say=u?`${plural(left,'seat','seats')} free`:`Empty: ${plural(c,'seat','seats')}`;
  return `<div class="tb-foot${cls}"><span class="tb-state">${say}</span><button type="button" class="tb-edit" data-act="edit-table" data-table="${id}" aria-expanded="${ui.editing===t.id}">${ui.editing===t.id?'Done':'Change'}</button></div>`;
}
// Change: the chairs at this table, and taking it away.
function tools(t){
  const id=esc(t.id),min=t.couple?2:1,max=t.couple?12:t.shape==='long'?30:16;
  let h=`<div class="tb-tools"><div class="stepper"><span>${t.couple?'Chairs at your table':'Chairs at this table'}</span><span class="ctrl"><button type="button" data-act="seats" data-table="${id}" data-d="-1" aria-label="One chair fewer"${t.seats<=min?' disabled':''}>${icon('i-minus')}</button><output aria-live="polite">${t.seats}</output><button type="button" data-act="seats" data-table="${id}" data-d="1" aria-label="One more chair"${t.seats>=max?' disabled':''}>${icon('i-plus')}</button></span></div>`;
  if(t.couple)h+=`<p class="help">Two of them are yours. Add more for family or the wedding party.</p>`;
  else h+=ui.confirm===t.id?confirmRemove(t):`<button type="button" class="text-button is-danger" data-act="remove-table" data-table="${id}">${icon('i-trash')}Remove ${esc(nameOf(t))}</button>`;
  return h+'</div>';
}
function confirmRemove(t){
  const here=at(t);
  return `<div class="confirm"><p>Remove ${esc(nameOf(t))}? ${here.length?`${plural(here.length,'invitation goes','invitations go')} back to Still to seat.`:'Nobody sits there.'}${t.couple?' You can put it back with Your table.':''}</p><div><button type="button" class="button is-danger is-small" data-act="remove-yes" data-table="${esc(t.id)}">Remove it</button><button type="button" class="button is-quiet is-small" data-act="remove-no">Keep it</button></div></div>`;
}
function renderChart(){
  const moving=ui.picked!=null?guest(ui.picked):ui.dragId!=null?guest(ui.dragId):null;
  const list=[...T].sort((a,b)=>(b.couple?1:0)-(a.couple?1:0)||a.n-b.n);
  const tq=tableQuery(),shown=tq!=null?list.filter(t=>!t.couple&&t.n===tq):ui.q?list.filter(t=>at(t).some(matches)):list;
  let h='';
  if(!ui.q&&!T.some(t=>t.couple))h+=`<li class="tb is-missing"><p><b>Your own table isn’t here.</b> Put it back, and the two of you sit side by side.</p><button type="button" class="button is-quiet is-small" data-act="add-couple">${icon('i-rings')}<span>Add your table</span></button></li>`;
  h+=shown.map(t=>block(t,moving)).join('');
  if(!ui.q&&!moving&&guestTables().length<MAX_TABLES)h+=`<li class="tb-add"><button type="button" data-act="add-table">${icon('i-plus')}<span>Add a table</span></button></li>`;
  $('#chart').innerHTML=h;
  root.classList.toggle('is-picking',!!moving);
  renderSidesKey();
}
// Above the tables, the whole picture in a line: which tables are the bride's side, which the groom's, any
// shared, and which are still empty. Once anyone is seated; not while searching.
function renderSidesKey(){
  const el=$('#sides-key'),by={bride:[],groom:[],both:[],none:[],'':[]};
  guestTables().forEach(t=>by[sideOf(t)].push(t.n));
  const seated=by.bride.length+by.groom.length+by.both.length+by.none.length;
  el.hidden=!seated||!!ui.q;
  if(el.hidden){el.innerHTML='';return;}
  const part=(k,label)=>by[k].length?`<li class="sk is-${k||'empty'}"><span class="sk-name">${label}</span><span class="sk-tables">${tablesSaid(by[k])}</span></li>`:'';
  el.innerHTML=`<h2 class="sk-title">Whose side each table is for</h2><ul class="sk-list">${part('bride',SIDE_WORDS.bride)}${part('groom',SIDE_WORDS.groom)}${part('both',SIDE_WORDS.both)}${part('none',SIDE_WORDS.none)}${part('','Empty')}</ul>`;
}
// A table that just took someone glows for a moment, and the name settles into it.
function landed(tid,gid){
  const b=$(`#chart .tb[data-table="${tid}"]`);if(!b)return;
  if(!reduce.matches){b.classList.remove('is-landed');void b.offsetWidth;b.classList.add('is-landed');}
  const c=gid!=null&&b.querySelector(`[data-guest="${gid}"]`);
  if(c){if(!reduce.matches)c.classList.add('is-arriving');if(ui.keyboard)c.focus();}
}

/* ---------- Above the chart: where it all stands, and how many tables ---------- */
function modeSeats(){const c=new Map();roundTables().forEach(t=>c.set(t.seats,(c.get(t.seats)||0)+1));let best=ui.per||10,most=0;c.forEach((v,k)=>{if(v>most){most=v;best=k;}});return best;}
function seatCount(){const ct=T.find(t=>t.couple);return guestTables().reduce((a,t)=>a+t.seats,0)+(ct?cap(ct):0);}
function renderStatus(){
  const all=coming(),total=people(all),todo=all.filter(g=>!g.table),tp=people(todo),sp=total-tp;
  const tables=guestTables(),ct=T.find(t=>t.couple),seats=seatCount();
  const spare=T.reduce((a,t)=>a+Math.max(0,cap(t)-used(t)),0),over=T.filter(t=>used(t)>cap(t));
  const usedTables=tables.filter(t=>at(t).length).length,per=modeSeats();
  let lead,sub,acts='';
  if(!all.length){lead=`<p class="st-lead">Nobody has said yes yet</p>`;sub='Everyone who says yes appears here, ready for a table.';}
  else if(!tables.length){lead=`<p class="st-lead"><span class="st-fig">${total}</span> ${total===1?'person is':'people are'} coming</p>`;sub='First say how many tables there will be, just below. Then everyone can be given a seat.';}
  else if(tp){
    lead=`<p class="st-lead is-todo"><span class="st-fig">${tp}</span> ${tp===1?'person still needs':'people still need'} a seat</p>`;
    sub=`${sp} of the ${total} people coming ${sp===1?'has':'have'} a seat.`;
    if(tp>spare){const add=Math.ceil((tp-spare)/per);acts=`<p class="st-warn">The tables are ${plural(tp-spare,'seat','seats')} short.</p><div class="st-acts"><button type="button" class="button" data-act="tables-add" data-n="${add}">${icon('i-plus')}<span>Add ${plural(add,'table','tables')} of ${per}</span></button></div>`;}
    else acts=`<div class="st-acts"><button type="button" class="button" data-act="auto">${icon('i-wand')}<span>${tp===total?'Seat everyone for me':'Seat them for me'}</span></button><p class="help">Families stay together, and each side gets its own tables: the bride’s side from Table 1, then the groom’s. You can move anyone after.</p></div>`;
  }
  else{lead=`<p class="st-lead is-done">${icon('i-check')}Everyone coming has a seat</p>`;sub=`${plural(total,'person','people')} at ${plural(usedTables,'table','tables')}${ct&&at(ct).length?' and yours':''}. ${spare?`${plural(spare,'seat is','seats are')} still free.`:'Every seat is taken.'}`;}
  if(over.length)acts=`<p class="st-warn">${over.length===1?`${esc(NameOf(over[0]))} has`:`${over.length} tables have`} more people than chairs, shown in red below. Press Change on ${over.length===1?'it':'each'} to add chairs, or move someone.</p>`+acts;
  const rule=total&&tables.length?`<div class="st-rule" aria-hidden="true"><span class="is-seated" style="flex-grow:${sp}"></span><span class="is-todo" style="flex-grow:${tp}"></span></div>`:'';
  $('#st-main').innerHTML=`${lead}<p class="st-sub">${sub}</p>${rule}${acts}`;
  // Your tables, and whether there's room for everyone invited if they all say yes.
  const round=tables.filter(t=>t.shape==='round'),longs=tables.length-round.length,same=round.every(t=>t.seats===per);
  const waiting=WAITING.invitations||0,need=total+(WAITING.seats||0);
  const line=!tables.length?'No tables yet'
    :`${plural(tables.length,'table','tables')}${round.length&&same&&!longs?`, ${per} chairs at each`:longs?`, ${longs} of them long`:`, most with ${per} chairs`}`;
  let room='';
  if(tables.length){
    if(total>seats)room=`<p class="st-room is-short">${plural(total-seats,'seat','seats')} short for everyone coming.</p>`;
    else if(need>seats)room=`<p class="st-room is-warn">If all ${waiting} still to reply say yes, you’ll need ${plural(need-seats,'more seat','more seats')}.</p>`;
    else room=`<p class="st-room is-ok">${icon('i-check')}<span>Room for everyone invited${waiting?`, even if all ${waiting} still to reply say yes`:''}.</span></p>`;
  }
  $('#st-tables').innerHTML=`<h2 class="st-line">${line}</h2>${tables.length?`<p class="st-seats">${plural(seats,'seat','seats')} for guests</p>`:''}${room}
    <div class="st-btns"><button type="button" class="button is-quiet is-small" data-act="setup" aria-expanded="${ui.setup}" aria-controls="setup">${ui.setup?'Close':tables.length?'Change how many':'Set out your tables'}</button>${!ui.setup&&(tables.length||all.some(g=>g.table))?`<button type="button" class="text-button" data-act="reset-open">Start again</button>`:''}</div>`;
}
function renderSetup(){
  const box=$('#setup');box.hidden=!ui.setup;
  if(!ui.setup)return;
  const list=guestTables(),n=list.length,round=roundTables(),per=modeSeats(),odd=round.filter(t=>t.seats!==per);
  const now=people(coming()),seats=seatCount();
  const nt=$('#n-tables'),ns=$('#n-seats');
  if(document.activeElement!==nt)nt.value=n;
  if(document.activeElement!==ns)ns.value=per;
  $('[data-act="tables-step"][data-d="-1"]').disabled=n<=0;$('[data-act="tables-step"][data-d="1"]').disabled=n>=MAX_TABLES;
  $('[data-act="seats-step"][data-d="-1"]').disabled=per<=2;$('[data-act="seats-step"][data-d="1"]').disabled=per>=20;
  $$('[data-act="tables-set"]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.n===n));
  $$('[data-act="seats-set"]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.n===per&&!odd.length));
  $('#seats-note').textContent=odd.length
    ?`${odd.length===1?`Table ${odd[0].n} has ${odd[0].seats}`:`${odd.length} tables have a different number`}. Changing this sets every round table again.`
    :'To give one table more or fewer, press Change on that table.';
  const diff=seats-now;
  const sum=$('#setup-sum');sum.className='setup-sum '+(!n?'':diff>=0?'is-ok':'is-short');
  sum.innerHTML=!n?'Choose how many tables the hotel will set, and the tables appear below, ready for names.'
    :`That’s <b>${plural(seats,'seat','seats')}</b> for the ${plural(now,'person','people')} coming so far: ${diff>0?`${diff} to spare.`:diff===0?'exactly enough.':`<b>${-diff} short</b>.`}`;
  const pc=$('#setup-confirm');
  if(ui.pending!=null){
    const gone=list.slice(ui.pending),sitting=gone.flatMap(at),which=gone.length===1?`Table ${gone[0].n}`:`Tables ${gone[0].n} to ${gone[gone.length-1].n}`;
    pc.innerHTML=`<p>Going down to ${ui.pending} takes away ${which}. ${plural(sitting.length,'invitation','invitations')} sitting there ${sitting.length===1?'goes':'go'} back to Still to seat.</p><div><button type="button" class="button is-danger is-small" data-act="tables-confirm">Take ${gone.length===1?'it':'them'} away</button><button type="button" class="button is-quiet is-small" data-act="tables-cancel">Keep ${n} tables</button></div>`;
    pc.hidden=false;
  }else pc.hidden=true;
  // Start again: everyone off their tables (the tables stay), or no tables at all, as on the first day.
  const rs=$('#setup-reset'),seatedN=G.filter(g=>g.table).length,them=seatedN===1?'the 1 invitation':`all ${seatedN} invitations`;
  if(ui.reset){
    const all=ui.reset==='all';
    rs.innerHTML=`<div class="confirm"><p>${all
      ?`Start again with no tables? ${n===1?'The 1 table goes':`All ${n} tables go`}${seatedN?`, and ${them} at them ${seatedN===1?'goes':'go'} back to Still to seat`:''}. Your own table stays.`
      :`Take ${them} off ${seatedN===1?'its table':'their tables'}? The tables stay as they are, and everyone goes back to Still to seat.`} Undo brings it all back.</p><div><button type="button" class="button is-danger is-small" data-act="reset-yes">${all?'Start again':'Take everyone off'}</button><button type="button" class="button is-quiet is-small" data-act="reset-no">Keep everything</button></div></div>`;
  }
  else rs.innerHTML=seatedN||n?`<p class="setup-q">Start again</p><div class="reset-acts">${seatedN?`<button type="button" class="button is-quiet is-small" data-act="reset-ask" data-kind="seats">Take everyone off their tables</button>`:''}${n?`<button type="button" class="button is-quiet is-small" data-act="reset-ask" data-kind="all">Start again with no tables</button>`:''}</div>`:'';
  rs.hidden=!rs.innerHTML;
}

/* ---------- Still to seat ---------- */
function renderList(){
  const all=coming().filter(g=>!g.table),n=people(all);
  $('#w-count').textContent=all.length;
  $('#w-sub').textContent=all.length?`${plural(n,'person','people')}, from ${plural(all.length,'invitation','invitations')}`:'';
  $('#seat-grid').classList.toggle('is-done',!all.length);
  $('#seat-grid').classList.toggle('is-finding-table',tableQuery()!=null);
  // The side buttons only when there's a choice to make: guests from both sides waiting.
  const both=all.some(g=>g.side==='bride')&&all.some(g=>g.side==='groom');
  $('#w-sides').hidden=!both;
  if(!both)ui.side='';
  $$('[data-act="side"]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===ui.side));
  const ul=$('#w-list');
  if(!all.length){ul.innerHTML=G.length?`<li class="w-done">${icon('i-check')}<p><b>Everyone has a seat.</b> Anyone who says yes from now on appears here.</p></li>`:`<li class="w-done is-plain"><p>Guests appear here as soon as they say yes.</p></li>`;return;}
  const list=all.filter(g=>(!ui.side||g.side===ui.side)&&(tableQuery()!=null||matches(g)));
  if(!list.length){ul.innerHTML=`<li class="w-done is-plain"><p>${ui.q?'Nobody still to seat has that name.':'Nobody from this side is waiting.'}</p></li>`;return;}
  // New ones first, each saying whose side they're on; then everyone else under their side.
  const groups=[['New since you last looked',list.filter(g=>g.isNew),true],['Bride’s side',list.filter(g=>!g.isNew&&g.side==='bride')],['Groom’s side',list.filter(g=>!g.isNew&&g.side==='groom')],['No side set',list.filter(g=>!g.isNew&&g.side!=='bride'&&g.side!=='groom')]].filter(([,l])=>l.length);
  // On a phone the list never scrolls inside the page: the first few, then Show all.
  const limit=PHONE.matches&&!ui.showAll?6:Infinity;let shown=0,h='';
  for(const [label,l,withSide] of groups){
    if(shown>=limit)break;
    const part=l.sort((a,b)=>a.name.localeCompare(b.name)).slice(0,limit-shown);shown+=part.length;
    h+=(groups.length>1||withSide?`<li class="w-group">${label}</li>`:'')+part.map(g=>`<li>${chip(g,withSide)}</li>`).join('');
  }
  if(shown<list.length)h+=`<li><button type="button" class="w-more" data-act="show-all">Show all ${list.length}</button></li>`;
  ul.innerHTML=h;
}
// Beside the search: the one instruction; or who is picked up, with what can be done with them (on a phone
// that is the bar at the foot of the screen instead); or, while searching, where each person found sits.
function pickedActs(g){
  return (g.table?`<button type="button" class="button is-quiet is-small" data-act="unseat" data-guest="${g.id}">Back to Still to seat</button><a class="button is-quiet is-small" href="${esc(g.path)}#table" target="_blank" rel="noopener">${icon('i-eye')}<span>See what they’ll see</span></a>`:'')
    +`<button type="button" class="button is-quiet is-small" data-act="unpick">Cancel</button>`;
}
function renderHint(){
  const el=$('#seat-hint'),g=ui.picked!=null?guest(ui.picked):null;
  $('.seat-bar').classList.toggle('is-picking',!!g);
  if(g){
    const t=g.table&&tableOf(g.table),side=sideName(g);
    el.innerHTML=`<span class="hint-text"><b>${esc(g.name)}</b> (${plural(g.people,'person','people')}${side?`, ${side}`:''})${t?`, at ${esc(nameOf(t))} now`:''}: ${PHONE.matches?'choose a table in the bar below.':'tap a table that shows <b>Seat here</b>.'}</span><span class="hint-acts">${pickedActs(g)}</span>`;
    return;
  }
  if(ui.q){
    const tq=tableQuery();
    if(tq!=null){
      const t=guestTables().find(x=>x.n===tq),f=t&&free(t);
      el.innerHTML=`<span class="hint-text">${t?`<b>${esc(NameOf(t))}</b>: ${plural(used(t),'person','people')}, ${f>0?`${plural(f,'seat','seats')} free`:f===0?'full':`${plural(-f,'person','people')} more than chairs`}.`:`There’s no Table ${tq}.`}</span>`;
      return;
    }
    const found=G.filter(matches).sort((a,b)=>a.name.localeCompare(b.name));
    if(!found.length){el.innerHTML=`<span class="hint-text">Nobody coming has that name. They may not have said yes yet: <a href="${URLS.guests}?q=${encodeURIComponent(ui.q)}">look on Guests</a>.</span>`;return;}
    el.innerHTML=`<span class="hint-text">${found.slice(0,3).map(g=>{const t=g.table&&tableOf(g.table);return `<b>${esc(g.name)}</b>: ${t?esc(nameOf(t)):'still to seat'}`;}).join(' · ')}${found.length>3?` · and ${found.length-3} more`:''}</span>`;
    return;
  }
  el.innerHTML='<span class="hint-text"><b>Tap a name, then tap a table.</b><span class="only-mouse"> With a mouse, you can drag names too.</span></span>';
}
// Where someone picked up could go, best first: a table their own side has started, then an empty one,
// then any other with room; the snuggest fit first, then the lowest number. Your own table comes last.
function roomFor(g){
  return T.filter(t=>t.id!==g.table&&free(t)>=g.people).map(t=>{
    const sides=new Set(at(t).map(x=>x.side)),taken=sides.size>0;
    return {t,rank:t.couple?0:taken&&sides.has(g.side)?(sides.size===1?4:3):taken?1:2,spare:free(t)-g.people};
  }).sort((a,b)=>b.rank-a.rank||a.spare-b.spare||a.t.n-b.t.n).map(x=>x.t);
}
// On a phone, the bar at the foot of the screen: who is picked up, and every table with room for them as a
// button, so nobody has to scroll through all the tables to find one.
function renderPicked(){
  const el=$('#picked'),g=ui.picked!=null?guest(ui.picked):null;
  document.body.classList.toggle('has-picked',!!g);
  if(!g){el.hidden=true;return;}
  const fits=roomFor(g),side=sideName(g);
  el.innerHTML=`<div class="picked-main"><p class="picked-who"><b>${esc(g.name)}</b></p><p class="picked-meta">${plural(g.people,'person','people')}${side?` · ${side}`:''}${g.table?` · at ${esc(nameOf(tableOf(g.table)))} now`:''}</p></div>
    <button type="button" class="button is-quiet is-small picked-cancel" data-act="unpick">Cancel</button>
    <p class="picked-do">${fits.length?(g.table?'Move them to:':'Seat them at:'):`No table has ${plural(g.people,'seat','seats')} free for them. Add a table, or add chairs to one.`}</p>
    <div class="picked-tables" role="group" aria-label="Tables with room">${fits.length?fits.map(t=>{const s=t.couple?'':sideOf(t);return `<button type="button" class="pick-table" data-act="seat-here" data-table="${esc(t.id)}"><b>${esc(NameOf(t))}</b>${s?`<i class="pt-side is-${s}">${SIDE_SHORT[s]}</i>`:''}<span>${free(t)===cap(t)?'empty':`${free(t)} free`}</span></button>`;}).join(''):`<button type="button" class="pick-table is-add" data-act="add-table">${icon('i-plus')}<b>Add a table</b></button>`}</div>
    ${g.table?`<span class="picked-acts is-links"><button type="button" class="text-button" data-act="unseat" data-guest="${g.id}">Back to Still to seat</button><a class="text-button" href="${esc(g.path)}#table" target="_blank" rel="noopener">See what they’ll see</a></span>`:''}`;
  el.hidden=false;if(PHONE.matches)$('#toast').hidden=true;
  // A new person picked up starts the row of tables from its beginning.
  const row=el.querySelector('.picked-tables');if(row)row.scrollLeft=0;
}
function renderNotes(){
  const fresh=G.filter(g=>g.isNew&&!g.table),parts=[];
  if(fresh.length&&!ui.hidden.has('new')){
    const names=fresh.slice(0,4).map(g=>`<b>${esc(g.name)}</b>`),more=fresh.length-names.length;
    parts.push(`<div class="tnote is-good">${icon('i-people')}<p>${names.join(', ')}${more?` and ${plural(more,'other','others')}`:''} said yes since you last looked. They’re waiting under Still to seat, marked New.</p><button type="button" class="button is-quiet is-small" data-act="dismiss" data-note="new">OK</button></div>`);
  }
  NOTES.filter(n=>!ui.hidden.has(n.id)).forEach(n=>parts.push(`<div class="tnote">${icon('i-bell')}<p>${esc(n.text)}</p><button type="button" class="button is-quiet is-small" data-act="dismiss" data-note="${n.id}">OK</button></div>`));
  $('#notes').innerHTML=parts.join('');
}

/* ---------- The hall map: the Centrium Ballroom as Avenra Gardens set it (table-map.js draws it) ---------- */
// Each table in the hall is the table with the same number on the seating chart, and the hotel's head table
// is the couple's own. A number the hotel has that isn't on the chart is shown faintly; a table on the chart
// that the hotel's plan doesn't have can't be shown on it, and its guests get their number without a map.
const HALL=new Set(M.NUMBERS);
const hallTable=n=>n===0?T.find(t=>t.couple)||null:guestTables().find(t=>t.n===n)||null;
const onHall=t=>!!t&&(t.couple||HALL.has(t.n));
const mapNumber=t=>t.couple?0:t.n;
const offHall=()=>guestTables().filter(t=>!HALL.has(t.n));
const byName=(a,b)=>a.name.localeCompare(b.name);
// How full a table is, 0 to 100: the line round it on the map fills as far. The couple's own two always
// fill their table, so with no other seats it is full.
const fillOf=t=>{const c=cap(t),u=used(t);return c?Math.round(Math.min(1,u/c)*100):t.couple?100:0;};
// What the map shows of one table, by its number.
function hallState(n){
  const t=hallTable(n);
  if(!t)return {state:'off',aria:`${n?`Table ${n}`:'Your table'}: not on your seating chart`};
  const u=used(t),c=cap(t),side=t.couple?'':sideOf(t);
  return {side:side==='none'?'':side,p:fillOf(t),state:!t.couple&&!u?'empty':'',over:u>c,
    aria:t.couple?`Your table: Naveen and Dulanjani${u?`, and ${u} more`:''}`:`Table ${n}: ${u} of ${c} seats taken${side&&side!=='none'?`, ${SIDE_WORDS[side]}`:''}`};
}
// The same, remembering how full each table was when last drawn, so a table that changes fills (or empties)
// its line from where it was, with a little bounce.
const lastFill=new Map();
function hallInfo(n){
  const i=hallState(n),was=lastFill.get(n);
  if(i.p!=null){lastFill.set(n,i.p);if(was!=null&&was!==i.p){i.from=was;i.changed=true;}}
  else lastFill.delete(n);
  return i;
}
let introTimer=null;
function renderPlan(){
  if(ui.view!=='hall')return;
  const svg=$('#floor');
  if(ui.hallPick!=null&&ui.hallPick!==0&&!HALL.has(ui.hallPick))ui.hallPick=null;
  svg.innerHTML=M.hall({pid:'plan',info:hallInfo,picked:ui.hallPick});
  svg.classList.toggle('has-pick',ui.hallPick!=null);
  // Opened: the walls draw themselves, then the hall, then the tables from the corridor doors inwards, each
  // line filling as far as its table is full.
  if(ui.hallIntro){
    ui.hallIntro=false;clearTimeout(introTimer);
    if(!reduce.matches){
      svg.classList.remove('is-playing');svg.classList.add('is-armed');void svg.getBoundingClientRect();svg.classList.add('is-playing');
      introTimer=setTimeout(()=>svg.classList.remove('is-armed','is-playing'),3400);
    }
  }
  renderMapStrip();renderHallKey();renderPanel();renderHallCard();
}
// Whether guests see this map on their invitation.
function renderMapStrip(){
  const ms=$('#map-strip');ms.className='map-strip '+(S.map?'is-on':'is-off');
  ms.innerHTML=S.map
    ?`${icon('i-eye')}<p><b>Guests see this map</b> on their invitation${S.revealed?'':` from ${esc(S.revealWords)}`}, with their own table lit up in gold.</p><button type="button" class="button is-quiet is-small" data-act="map-hide">Hide it from guests</button>`
    :`${icon('i-eye-off')}<p><b>Guests don’t see this map.</b> They get their table number, and the hotel staff show them the way.</p><button type="button" class="button is-small" data-act="map-show">Show guests the map</button>`;
}
// Above the map: what its colours mean, and any table of theirs the hotel's plan doesn't have.
function renderHallKey(){
  const off=offHall(),missing=M.NUMBERS.filter(n=>!hallTable(n));
  let h=`<ul class="hk-list" aria-label="What the map shows"><li><span class="hk-sw is-bride"></span>Bride’s side</li><li><span class="hk-sw is-groom"></span>Groom’s side</li><li><span class="hk-sw is-both"></span>Both sides</li><li><span class="hk-sw is-empty"></span>Nobody yet</li>${missing.length?'<li><span class="hk-sw is-off"></span>Not on your chart</li>':''}<li><span class="hk-ring"></span>Fills as seats are taken</li></ul>`;
  if(off.length)h+=`<p class="st-warn">${tablesSaid(off.map(t=>t.n))} ${off.length===1?'isn’t':'aren’t'} on the hotel’s plan, so ${off.length===1?'it isn’t':'they aren’t'} on this map. Guests there get their table number without a map.</p>`;
  $('#hall-key').innerHTML=h;
}
// Who sits at one table: its name, whose side, how full, and every invitation at it.
function hallDetails(n){
  const t=hallTable(n),title=n===0?'Naveen &amp; Dulanjani':`Table ${n}`,close=`<button type="button" class="hc-close" data-act="hall-close" aria-label="Close">${icon('i-x')}</button>`;
  const badge=(cls,inner)=>`<span class="hc-num${cls}">${inner}</span>`;
  if(!t)return `<div class="hc-head">${badge(' is-off',n||icon('i-rings'))}<div class="hc-title"><h3>${title}</h3><p class="hc-meta">Not on your seating chart</p></div>${close}</div>
    <p class="hc-text">The hotel has set ${n?`a Table ${n}`:'your head table'} in the hall, but ${n?'it isn’t':'your own table isn’t'} on your seating chart, so nobody sits there.</p>
    <div class="hc-foot"><button type="button" class="button is-quiet is-small" data-act="hall-setup">Change how many tables</button></div>`;
  const here=at(t).sort(byName),u=used(t),c=cap(t),side=t.couple?'':sideOf(t);
  const row=(i,dot,name,ppl)=>`<li style="--i:${i}"><span class="hc-dot is-${dot}"></span><span class="hc-name">${name}</span><span class="hc-ppl" aria-label="${ppl} ${ppl===1?'person':'people'}">${ppl}</span></li>`;
  const rows=(t.couple?[row(0,'us','Naveen &amp; Dulanjani',2)]:[]).concat(here.map((g,i)=>row(i+(t.couple?1:0),g.side==='bride'||g.side==='groom'?g.side:'none',esc(g.name),g.people)));
  const meta=t.couple?(c?`${u+2} of ${t.seats} seats taken`:'Just the two of you'):`${u} of ${plural(c,'seat','seats')} taken`;
  return `<div class="hc-head">${badge(t.couple?' is-us':side&&side!=='none'?` is-${side}`:'',t.couple?icon('i-rings'):n)}<div class="hc-title"><h3>${title}</h3><p class="hc-meta">${side&&side!=='none'?`<span class="tb-side is-${side}">${SIDE_WORDS[side]}</span>`:''}<span>${meta}</span></p></div>${close}</div>
    <div class="hc-bar" aria-hidden="true"><span style="width:${Math.min(100,c?u/c*100:100)}%"${u>c?' class="is-over"':''}></span></div>
    ${u>c?`<p class="st-warn">${plural(u-c,'person','people')} more than chairs.</p>`:''}
    ${rows.length?`<ul class="hc-names" aria-label="At ${t.couple?'your table':`Table ${n}`}">${rows.join('')}</ul>`:'<p class="hc-text">Nobody sits here yet.</p>'}
    <div class="hc-foot"><button type="button" class="button is-quiet is-small" data-act="hall-seat" data-n="${n}">${icon('i-person')}<span>${here.length?'Change who sits here':'Seat someone here'}</span></button></div>`;
}
// Beside the map (below it on a phone): the table tapped, then every table in the hall with who sits there.
let detailShown=null;
function renderPanel(){
  const n=ui.hallPick,wide=!PHONE.matches,fresh=n!==detailShown;detailShown=n;
  const rows=[0,...M.NUMBERS].map(k=>{
    const t=hallTable(k),side=t&&!t.couple?sideOf(t):'';
    const names=t?[...(t.couple?['Naveen & Dulanjani']:[]),...at(t).sort(byName).map(g=>g.name)]:[];
    const count=!t?'':t.couple?`${used(t)+2}`:`${used(t)}/${cap(t)}`;
    return `<li><button type="button" class="hl-row${side&&side!=='none'?` is-${side}`:''}${!t?' is-off':''}${t&&!t.couple&&!used(t)?' is-empty':''}${n===k?' is-on':''}" data-act="hall-pick" data-n="${k}" aria-pressed="${n===k}"><span class="hl-num">${k||icon('i-rings')}</span><span class="hl-text"><b>${k?`Table ${k}`:'Your table'}</b><span>${t?(names.length?esc(names.join(', ')):'Nobody yet'):'Not on your chart'}</span></span><span class="hl-count">${count}</span></button></li>`;
  }).join('');
  $('#panel').innerHTML=(n!=null&&wide?`<div class="hall-detail${fresh&&!reduce.matches?' is-fresh':''}">${hallDetails(n)}</div>`:'')
    +`<h3 class="hl-title">Every table in the hall</h3><ol class="hall-list">${rows}</ol>`;
}
// On a phone, the table tapped opens a card over the map, on the side away from the table.
function renderHallCard(){
  const card=$('#hall-card'),n=ui.hallPick;
  if(n==null||!PHONE.matches){card.hidden=true;card.classList.remove('is-open');return;}
  card.innerHTML=hallDetails(n);card.hidden=false;placeCard();
  if(!card.classList.contains('is-open'))requestAnimationFrame(()=>requestAnimationFrame(()=>card.classList.add('is-open')));
}
function placeCard(){
  const card=$('#hall-card');if(!card||card.hidden||ui.hallPick==null)return;
  const el=$(`#floor .hm-t[data-n="${ui.hallPick}"]`),wrap=$('#plan-wrap');if(!el)return;
  const w=wrap.getBoundingClientRect(),r=el.getBoundingClientRect(),low=(r.top+r.bottom)/2-w.top>w.height/2;
  card.style.top=low?'':`${Math.round(r.bottom-w.top+12)}px`;
  card.style.bottom=low?`${Math.round(w.bottom-r.top+12)}px`:'';
  card.classList.toggle('is-above',low);
}
// A table tapped (again, to put it away): raised above the rest, which fade back, without drawing the hall again.
function pickTable(n){
  ui.hallPick=ui.hallPick===n?null:n;
  const svg=$('#floor');
  svg.classList.toggle('has-pick',ui.hallPick!=null);
  $$('.hm-t',svg).forEach(el=>el.classList.toggle('is-picked',+el.dataset.n===ui.hallPick));
  M.tip(svg,null);
  $('#hall-card').classList.remove('is-open');
  renderPanel();renderHallCard();
}

/* ---------- Send table numbers ---------- */
const isMoved=g=>{const t=g.table&&tableOf(g.table);return !!(g.sentAt&&t&&g.sentTable!==t.n);};
const tableNo=g=>{const t=g.table&&tableOf(g.table);return t?t.n:999;};
const byTable=(a,b)=>tableNo(a)-tableNo(b)||a.name.localeCompare(b.name);
const sentWhen=iso=>{
  const d=new Date(iso),today=new Date();
  const time=d.toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true});
  return d.toDateString()===today.toDateString()?time:`${d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})}, ${time}`;
};
// "6.00 am on Monday 7 December" reads as "Monday 7 December, 6.00 am" in the list.
const revealOption=words=>words.replace(/^(\S+ \S+) on (.*)$/,'$2, $1');
function renderReveal(){
  $('#reveal-line').innerHTML=S.revealed
    ?'Guests can see their table on their invitation <b>now</b>.'
    :`Guests see their table on their invitation from <b>${esc(S.revealWords)}</b>. Until then it looks just as it does today.`;
  renderWhen();
}
// The couple choose when guests see their table, in plain view: straight away (asked twice, as it shows
// every guest at once), or a day and time of their own. Shown already, they can put it back to later.
function renderWhen(){
  const box=$('#reveal-when');if(!box)return;
  // The page redraws itself as things change; an open question, or a time half chosen, is left as it is.
  if(ui.whenAsk&&box.dataset.ask===ui.whenAsk)return;
  box.dataset.ask=ui.whenAsk||'';
  const had=document.activeElement&&box.contains(document.activeElement)?document.activeElement.dataset.act||document.activeElement.id:null;
  const pad=n=>String(n).padStart(2,'0'),c=new Date(Date.now()+5.5*3600e3);
  const nowLocal=`${c.getUTCFullYear()}-${pad(c.getUTCMonth()+1)}-${pad(c.getUTCDate())}T${pad(c.getUTCHours())}:${pad(c.getUTCMinutes())}`;
  let h='';
  if(ui.whenAsk==='now')h=`<div class="when-ask"><p><b>Show every guest their table now?</b> Everyone who said yes will see their table as soon as they open their link.</p><div class="when-row"><button type="button" class="button" data-act="when-now-yes">Yes, show them now</button><button type="button" class="button is-quiet" data-act="when-cancel">Cancel</button></div></div>`;
  else if(ui.whenAsk==='pick')h=`<div class="when-ask"><label class="set-q" for="when-at">Show guests their table from</label><input class="pick when-at" type="datetime-local" id="when-at" min="${nowLocal}" max="2026-12-07T23:59" value="${S.revealed?nowLocal:esc(S.revealLocal||'')}"><p class="help">Sri Lanka time. Until then their invitation looks just as it does today.</p><div class="when-row"><button type="button" class="button" data-act="when-pick-save">Save this time</button><button type="button" class="button is-quiet" data-act="when-cancel">Cancel</button></div></div>`;
  else h=`<div class="when-row">${S.revealed?'':'<button type="button" class="button" data-act="when-now">Show guests their table now</button>'}<button type="button" class="button is-quiet" data-act="when-pick">${S.revealed?'Hide it until a time I choose':'Choose a day and time'}</button></div>`;
  box.innerHTML=h;
  if(had){const el=box.querySelector(`[data-act="${had}"]`)||$('#'+had);el&&el.focus({preventScroll:true});}
  else if(ui.whenAsk){const el=box.querySelector('#when-at,[data-act="when-now-yes"]');el&&el.focus({preventScroll:true});}
}

/* ---------- Settings: when guests see their table, whether they see who they sit with, and the map ---------- */
function mapHelp(){
  return S.map?'On. Each guest’s invitation shows the Centrium Ballroom as the hotel set it, with their own table lit up in gold.'
    :'Off. Guests get their table number, and the hotel staff show them the way. You still have the map on the Hall map tab.';
}
function settingsHTML(){
  const opts=boot.reveals.map(r=>`<option value="${r.key}"${r.key===S.reveal?' selected':''}>From ${esc(revealOption(r.words))}</option>`);
  if(!S.reveal)opts.push(`<option value="" selected>From ${esc(revealOption(S.revealWords))}</option>`);
  return `<div class="modal-head"><h3>Settings</h3><button type="button" class="button is-quiet is-small" data-act="modal-close">Close</button></div>
    <div class="set-list" id="settings">
      <div class="set-row"><label class="set-q" for="set-reveal">When guests see their table</label><select class="pick" id="set-reveal">${opts.join('')}</select><p class="help">Until then, their invitation looks just as it does today.</p></div>
      <div class="set-row"><label class="switch" for="set-mates"><input type="checkbox" id="set-mates"${S.mates?' checked':''}><span>Show guests who else is at their table (names only)</span></label></div>
      <div class="set-row"><label class="switch" for="set-links"><input type="checkbox" id="set-links"${S.links?' checked':''}><span>Put “Check your table” links on guests’ invitations</span></label><p class="help">A small link under the names at the top, and a button just after their reply that opens their table.</p></div>
      <div class="set-row"><label class="switch" for="set-card"><input type="checkbox" id="set-card"${S.card?' checked':''}><span>Show guests their table on the invitation itself (after their reply)</span></label></div>
      <div class="set-row"><label class="switch" for="set-map"><input type="checkbox" id="set-map"${S.map?' checked':''}><span>Show guests the map of the hall</span></label><p class="help" id="set-map-help">${esc(mapHelp())}</p></div>
    </div>`;
}
function openSettings(){openModal(settingsHTML());}
// While Settings is open, its switches follow what is saved (after a save, or if one couldn't be saved).
function refreshSettings(force){
  if($('#modal').hidden||!$('#settings'))return;
  if(force){$('#modal-card').innerHTML=settingsHTML();return;}
  const mates=$('#set-mates'),map=$('#set-map');
  if(document.activeElement!==mates)mates.checked=!!S.mates;
  for(const [id,key] of [['#set-links','links'],['#set-card','card']]){const el=$(id);if(el&&document.activeElement!==el)el.checked=!!S[key];}
  if(document.activeElement!==map)map.checked=!!S.map;
  $('#set-map-help').textContent=mapHelp();
}
async function setMap(on){
  const done=await saveSettings(on?{mapOn:true,map:true}:{mapOn:false});
  if(done)toast(on?'Guests will see the map of the hall on their invitation, with their own table lit up in gold.':'The map is hidden from guests. They still get their table number.',false);
}
async function setLinks(on){
  if(await saveSettings({links:on}))toast(on?'Guests who said yes now see “Check your table” links on their invitation.':'The “Check your table” links are off. Their WhatsApp message still opens their table.',false);
}
async function setCard(on){
  if(await saveSettings({card:on}))toast(on?'Guests now see their table on the invitation, just after their reply.':'Their table is no longer shown on the invitation itself.',false);
}
function sendRow(g,kind,next){
  const t=g.table?tableOf(g.table):null;let status='',act;
  if(kind==='cant'){
    if(!t){status='Not seated yet';act=`<button type="button" class="button is-quiet is-small" data-act="go-seat" data-guest="${g.id}">Give them a seat</button>`;}
    else{status='No WhatsApp number';act=`<a class="button is-quiet is-small" href="${esc(urlFor(URLS.guest,g.id))}#id_phone">Add their number</a>`;}
  }
  else if(kind==='moved'){status=`Moved from ${g.sentTable?`Table ${g.sentTable}`:'your table'}`;act=`<button type="button" class="button is-change is-small" data-act="send" data-kind="change" data-guest="${g.id}">${icon('i-send')}<span>Send the change</span></button>`;}
  else if(kind==='sent'){status=`Sent ${esc(sentWhen(g.sentAt))}`;act=`<button type="button" class="button is-quiet is-small" data-act="send" data-kind="table" data-guest="${g.id}"><span>Send again</span></button>`;}
  else act=`<button type="button" class="button is-whatsapp is-small" data-act="send" data-kind="table" data-guest="${g.id}">${icon('i-send')}<span>Send</span></button>`;
  return `<li class="srow${next?' is-next':''}"><div class="s-who"><p class="s-name">${esc(g.name)}</p><p class="s-meta">${t?`<span class="s-table">${esc(NameOf(t))}</span>`:''}${g.phone?`<span>${esc(g.phone)}</span>`:''}${status?`<span class="s-status is-${kind}">${status}</span>`:''}</p></div><div class="s-act">${act}</div></li>`;
}
// What guests are shown, as two ticks in plain view at the top of Send: who else is at their table (off until
// the couple tick it) and the map of the hall. Settings holds the same two.
function renderTicks(){
  const box=$('#ticks');if(!box)return;
  const had=document.activeElement&&box.contains(document.activeElement)?document.activeElement.id:null;
  const tick=(id,on,title,text)=>`<label class="show-tick${on?' is-on':''}" for="${id}"><input type="checkbox" id="${id}"${on?' checked':''}><span class="show-tick-box" aria-hidden="true">${icon('i-check')}</span><span class="show-tick-text"><b>${title}</b><span>${text}</span></span></label>`;
  box.innerHTML=tick('tick-mates',!!S.mates,'Show guests who else is at their table','Ticked, each guest’s invitation lists the names at their table. Left unticked, they see only their own table.')
    +tick('tick-map',!!S.map,'Show guests the map of the hall','Their table lit up in gold: on their invitation, and as a picture with their WhatsApp message.')
    +tick('tick-links',!!S.links,'Put “Check your table” links on their invitation','One small link under the names at the top, which takes them down to a “Check your table” button just after their reply. The button opens their table.')
    +tick('tick-card',!!S.card,'Show their table on the invitation itself','Their table card, just after their reply. Left unticked, they see it only through the link or their WhatsApp message.');
  if(had&&ui.keyboard){const el=$('#'+had);el&&el.focus({preventScroll:true});}
}
function renderSend(){
  if(ui.view!=='send')return;
  renderReveal();renderTicks();
  const side=ui.sendSide,all=coming().filter(g=>!side||g.side===side);
  $$('[data-act="send-side"]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===side));
  const ready=all.filter(g=>g.table&&g.phone);
  const moved=ready.filter(isMoved).sort(byTable),toSend=ready.filter(g=>!g.sentAt).sort(byTable);
  const sent=ready.filter(g=>g.sentAt&&!isMoved(g)).sort(byTable),cant=all.filter(g=>!g.table||!g.phone).sort((a,b)=>a.name.localeCompare(b.name));
  const left=moved.length+toSend.length,next=moved[0]||toSend[0],mins=Math.max(1,Math.round(left*12/60));
  let top=`<div class="sp-top"><p class="sp-lead"><b>${sent.length}</b> of ${plural(ready.length,'guest','guests')} sent</p><p class="help">${left?`${left} to go: about ${plural(mins,'minute','minutes')}`:ready.length?'Everyone with a table and a WhatsApp number has theirs.':'Nobody has a table yet.'}</p></div>
    <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${ready.length?sent.length/ready.length*100:0}%"></div></div>`;
  let shows=null;
  if(next){
    const t=tableOf(next.table),mv=isMoved(next),where=onHall(t);
    if(where)shows=`${next.id}:${mapNumber(t)}`;
    top+=`<div class="next-up${where?' has-map':''}"><div class="next-who"><p class="next-name"><span>${mv?'Send the change to':'Next:'}</span> ${esc(next.name)}</p><p class="next-meta"><b>${esc(NameOf(t))}</b>${mv?` (was ${next.sentTable?`Table ${next.sentTable}`:'your table'})`:''} · ${esc(next.phone)}</p></div>
      <div class="next-acts"><button type="button" class="button ${mv?'is-change':'is-whatsapp'}" data-act="send" data-kind="${mv?'change':'table'}" data-guest="${next.id}">${icon('i-send')}<span>${mv?'Send the change':'Send on WhatsApp'}</span></button><button type="button" class="text-button" data-act="preview-message" data-guest="${next.id}">See the message first</button></div>${where?`<figure class="next-map"><svg class="hall-map" viewBox="${M.VIEWBOX}" role="img" aria-label="${esc(NameOf(t))} in the hall, lit up in gold">${M.hall({pid:'next',mine:mapNumber(t)})}</svg><figcaption>Where ${esc(next.name)} sits</figcaption></figure>`:''}</div>
      <p class="help">WhatsApp opens on their chat with the message written. Press send there, come back, and the next guest is here.</p>`;
  }
  $('#send-top').innerHTML=top;
  // The next guest's table is found on the hall each time the next guest changes; otherwise it stays lit.
  const nm=$('#send-top .next-map svg');
  if(nm){M.reveal(nm,{instant:ui.nextShown===shows});ui.nextShown=shows;}
  const group=(title,list,kind,note)=>list.length?`<li class="s-group"><h3>${title} <span class="count">${list.length}</span></h3>${note?`<p class="help">${note}</p>`:''}</li>`+list.map(g=>sendRow(g,kind,g===next)).join(''):'';
  const html=group('Moved since you sent',moved,'moved','Their table changed after their number went out. Send them the change.')
    +group('To send',toSend,'send')+group('Can’t send yet',cant,'cant')+group('Sent',sent,'sent');
  $('#send-list').innerHTML=html||`<li class="s-empty">${G.length?'Nobody from this side is coming.':'Nobody has said yes yet.'}</li>`;
}
// Send opens WhatsApp in a new tab, as the invitations did; the server notes which table it gave them.
function sendTo(g,kind){
  const t=g&&g.table&&tableOf(g.table);if(!t||!g.phone)return;
  const form=document.createElement('form');
  form.method='post';form.action=urlFor(URLS.send,g.id);form.target='_blank';form.hidden=true;
  form.innerHTML=`<input type="hidden" name="csrfmiddlewaretoken" value="${esc(CSRF)}"><input type="hidden" name="kind" value="${kind==='change'?'change':'table'}">`;
  document.body.append(form);form.submit();form.remove();
  g.sentAt=new Date().toISOString();g.sentTable=t.n;stamp='';
  renderAll();
  toast(`WhatsApp is opening for <b>${esc(g.name)}</b>. Press send there, then come back for the next guest.`,false);
}
let pvPlay=null;
async function previewMessage(id){
  const g=(id!=null&&guest(id))||G.find(x=>x.table&&x.phone&&(!x.sentAt||isMoved(x)))||G.find(x=>x.table);
  if(!g){toast('Seat someone first, and their message can be shown here.',false);return;}
  try{
    const answer=await fetch(`${urlFor(URLS.message,g.id)}${isMoved(g)?'?kind=change':''}`,{credentials:'same-origin',headers:{Accept:'application/json'}});
    if(!answer.ok)throw new Error(answer.status);
    const {text,phone,card}=await answer.json();
    // The picture WhatsApp shows with the message: the hall, their table lit up, and its number.
    const linkCard=card?`<span class="wa-card"><img src="${esc(card.image)}" alt="" width="1200" height="630"><span class="wa-card-text"><b>${esc(card.title)}</b><span>naveenwedsdulanjani.com</span></span></span>`:'';
    const t=tableOf(g.table),where=onHall(t);
    // Beside the message, the hall as the link shows it to them: their table found and lit up.
    const map=where?`<figure class="pv-map"><svg class="hall-map" viewBox="${M.VIEWBOX}" role="img" aria-label="${esc(NameOf(t))} in the hall, lit up in gold">${M.hall({pid:'pv',mine:mapNumber(t)})}</svg><figcaption>${S.map?`What ${esc(g.name)} sees when they open the link${S.revealed?'':`, from ${esc(S.revealWords)}`}.`:'Where they sit. Guests don’t see the map at the moment: it’s off in Settings.'} <button type="button" class="text-button" data-act="pv-again">Play it again</button></figcaption></figure>`:'';
    openModal(`<div class="modal-head"><h3>The message for ${esc(g.name)}</h3><button type="button" class="button is-quiet is-small" data-act="modal-close">Close</button></div>
      <p class="help">Send opens WhatsApp on a chat with ${esc(phone||'them')}, with this already written. Each guest’s has their own name, table and link${card?', and WhatsApp shows the picture of their table with it':''}.</p>
      <div class="pv-grid${where?' has-map':''}"><div class="wa-preview"><div class="bubble">${linkCard}${esc(text).replace(/(https?:\/\/\S+)/g,'<span class="lnk">$1</span>')}</div></div>${map}</div>`,where);
    const pv=$('#modal-card .pv-map svg');pvPlay=pv?M.reveal(pv):null;
  }catch(error){toast('The message couldn’t be shown just now. Please try again.',false);}
}

/* ---------- Downloads: for the hotel, and the board at the entrance ---------- */
function openDownloads(){
  const waiting=G.filter(g=>!g.table).length;
  openModal(`<div class="modal-head"><h3>Downloads</h3><button type="button" class="button is-quiet is-small" data-act="modal-close">Close</button></div>
    ${waiting?`<p class="st-warn">${plural(waiting,'invitation is','invitations are')} not seated yet, so ${waiting===1?'it isn’t':'they aren’t'} on these.</p>`:''}
    <ul class="dl-list">
      <li><a class="button is-quiet" href="${URLS.hotel}" target="_blank" rel="noopener">${icon('i-table')}<span>List for the hotel</span></a><p class="help">Every table and who sits at it, with head counts${S.map?', and your map of the hall':''}. It opens ready to print, or to save as a PDF and send to Avenra Gardens.</p></li>
      <li><a class="button is-quiet" href="${URLS.hotelSheet}">${icon('i-download')}<span>The same list in Excel</span></a><p class="help">A row for every guest, and each table’s head count.</p></li>
      <li><a class="button is-quiet" href="${URLS.board}" target="_blank" rel="noopener">${icon('i-people')}<span>Board for the entrance</span></a><p class="help">Every guest from A to Z with their table, to print for anyone who doesn’t look at their phone.</p></li>
    </ul>`,true);
}
// The hall map as a picture file: every table's number and whose side it is for, to send on WhatsApp.
async function planPicture(){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" class="hall-map" viewBox="${M.VIEWBOX}" width="1800" height="2120"><style>${M.STYLE}</style><rect x="16" y="150" width="900" height="1060" fill="#ffffff"/>${M.hall({pid:'png',info:hallState})}</svg>`;
  const img=new Image();
  img.onload=()=>{
    const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=2120;
    canvas.getContext('2d').drawImage(img,0,0,1800,2120);
    canvas.toBlob(blob=>{
      if(!blob){toast('The picture couldn’t be made on this device. Try on a computer instead.',false);return;}
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='centrium-ballroom-tables.png';
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
    },'image/png');
  };
  img.onerror=()=>toast('The picture couldn’t be made on this device. Try on a computer instead.',false);
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}

/* ---------- How many tables, and how many chairs at each ---------- */
function setTableCount(want,confirmed){
  const list=guestTables(),cur=list.length,raw=Math.round(+want),n=clamp(Number.isFinite(raw)?raw:cur,0,MAX_TABLES);
  if(raw>MAX_TABLES)toast(`There can be up to ${MAX_TABLES} tables.`,false);
  ui.pending=null;
  if(n===cur){renderSetup();return;}
  if(n<cur){
    // The highest numbers go. If anyone sits at them, ask first. Every other table stays as it is.
    const gone=list.slice(n),sitting=gone.flatMap(at);
    if(sitting.length&&!confirmed){ui.pending=n;renderSetup();return;}
    snapshot();sitting.forEach(g=>{g.table=null;});
    T=T.filter(t=>!gone.includes(t));
    if(ui.editing&&!tableOf(ui.editing))ui.editing=null;
    ui.confirm=null;renderAll();persist();
    toast(`${plural(n,'table','tables')} now.${sitting.length?` ${plural(sitting.length,'invitation','invitations')} went back to Still to seat.`:''}`);
    return;
  }
  // New round tables take the lowest free numbers and the usual chairs, and stand in the hall wherever the
  // hotel has a table with that number.
  snapshot();
  const per=modeSeats(),added=[];
  for(let i=cur;i<n;i++){const t={id:newKey('t'),n:nextNumber(),seats:per,shape:'round',rot:0,x:null,y:null};T.push(t);added.push(t);}
  renderAll();persist();
  if(added.length===1&&ui.view==='seat'){
    landed(added[0].id);
    const b=$(`#chart .tb[data-table="${added[0].id}"]`);b&&b.scrollIntoView({block:'nearest',behavior:smooth()});
  }
  toast(added.length===1?`${NameOf(added[0])} added, with ${per} chairs.`:`${plural(n,'table','tables')} now: ${plural(added.length,'new one','new ones')} with ${per} chairs each.`);
}
function setPerTable(want){
  const k=clamp(Math.round(+want)||modeSeats(),2,20),list=roundTables();
  if(!list.length){if(ui.per!==k){ui.per=k;persist();}renderSetup();return;}
  if(list.every(t=>t.seats===k)){renderSetup();return;}
  snapshot();list.forEach(t=>{t.seats=k;});ui.per=k;renderAll();persist();
  const over=T.filter(t=>used(t)>cap(t)).length;
  toast(`Every round table now has ${k} chairs.${over?` ${plural(over,'table has','tables have')} more people than chairs, shown in red.`:''}`);
}

function renderTabs(){
  $$('.tabs [data-view]').forEach(b=>b.setAttribute('aria-selected',b.dataset.view===ui.view));
  VIEWS.forEach(v=>{$('#view-'+v).hidden=ui.view!==v;});
  const n=G.filter(g=>g.table&&g.phone&&(!g.sentAt||isMoved(g))).length,c=$('#send-count');
  c.textContent=n;c.hidden=!n;
  $('#undo').hidden=!ui.undo;
}
// When the page is drawn again, whatever the person was looking at stays where it was on the screen: the
// first block that starts below the bar at the top (a note, the totals, the search, the list, a table card),
// or else the one running across the top of the screen. At the very top of the page nothing is held, so
// the page opens at its top. Without this Safari moved the page when the list and the tables were
// redrawn together: a tap on a name sent the page up the screen.
const ANCHORS='#notes,.status,.seat-bar,.waiting,#chart .tb[data-table],#chart .tb-add,#view-send,#view-hall';
function steady(draw){
  if(window.scrollY<=0){draw();return;}
  const head=$('.bar'),line=head?head.getBoundingClientRect().bottom:0,y=window.scrollY;
  let held=null,top=0,across=null,acrossTop=0;
  for(const el of $$(ANCHORS)){
    const r=el.getBoundingClientRect();
    if(!r.height||r.bottom<=line||r.top>=innerHeight)continue;
    if(r.top>=line){held=el;top=r.top;break;}
    if(!across){across=el;acrossTop=r.top;}
  }
  if(!held&&across){held=across;top=acrossTop;}
  const table=held&&held.dataset.table,adding=held&&held.classList.contains('tb-add');
  draw();
  // A table card is drawn anew, so it is found again by its table; the other blocks stay the same boxes.
  const now=!held?null:held.isConnected?held:table!=null?$(`#chart .tb[data-table="${CSS.escape(table)}"]`):adding?$('#chart .tb-add'):null;
  const r=now&&now.getBoundingClientRect();
  if(r&&r.height){const d=r.top-top;if(Math.abs(d)>1)window.scrollBy(0,d);}
  else{void document.documentElement.offsetHeight;if(Math.abs(window.scrollY-y)>1)window.scrollTo(0,y);}
}
function renderAll(){steady(()=>{renderTabs();renderNotes();renderStatus();renderSetup();renderList();renderHint();renderChart();renderPicked();renderSend();renderPlan();});}

/* ---------- What people do ---------- */
let toastTimer;
function toast(html,withUndo=true,stay=false){
  const el=$('#toast');
  el.innerHTML=`<span>${html}</span>${withUndo&&ui.undo?`<button type="button" class="text-button" data-act="undo">${icon('i-undo')}Undo</button>`:''}`;
  if(ui.picked==null||!PHONE.matches)el.hidden=false;
  clearTimeout(toastTimer);if(!stay)toastTimer=setTimeout(()=>{el.hidden=true;},6500);
}
let lastFocus=null;
function openModal(html,wide){
  const card=$('#modal-card');card.classList.toggle('is-wide',!!wide);card.innerHTML=html;
  $('#modal').hidden=false;lastFocus=lastFocus||document.activeElement;
  card.focus({preventScroll:true});
}
function closeModal(){$('#modal').hidden=true;if(lastFocus&&lastFocus.focus)lastFocus.focus({preventScroll:true});lastFocus=null;}

function seat(gid,tid){
  const g=guest(gid),t=tableOf(tid);if(!g||!t)return;
  ui.picked=null;
  if(g.table===tid){renderAll();return;}
  snapshot();
  const from=g.table?tableOf(g.table):null;
  g.table=tid;g.isNew=false;ui.editing=null;ui.confirm=null;
  renderAll();persist();landed(tid,gid);
  const over=used(t)-cap(t);
  toast(`<b>${esc(g.name)}</b> ${from?`moved to ${esc(nameOf(t))}`:`is at ${esc(nameOf(t))}`}.${over>0?` ${esc(NameOf(t))} has ${plural(over,'person','people')} more than chairs.`:''}`);
}
function unseat(gid){
  const g=guest(gid);if(!g||!g.table)return;
  snapshot();g.table=null;ui.picked=null;renderAll();persist();
  toast(`<b>${esc(g.name)}</b> is back in Still to seat.`);
}
// The couple's own table, back on the chart (and so at the hotel's head table on the map).
function addCouple(){T.push({id:'couple',n:0,seats:2,shape:'round',rot:0,x:null,y:null,couple:true});}
const tableFrom=el=>tableOf(el.dataset.table);
const ACT={
  view:el=>{
    const was=ui.view;
    ui.view=el.dataset.view;ui.picked=null;ui.editing=null;ui.confirm=null;ui.hallPick=null;
    // Opening the map draws the hall in, and opening Send finds the next guest's table again.
    if(ui.view==='hall'&&was!=='hall')ui.hallIntro=true;
    if(ui.view==='send'&&was!=='send')ui.nextShown=null;
    renderAll();
    // The address follows the tab, so a reload (or a bookmark) opens the same one.
    const base=location.pathname.replace(/(send|hall)\/$/,'');
    history.replaceState(null,'',ui.view==='seat'?base:`${base}${ui.view}/`);
    if(el.closest('.view'))root.scrollIntoView({behavior:smooth(),block:'start'});
  },
  side:el=>{ui.side=el.dataset.side;steady(renderList);},
  'send-side':el=>{ui.sendSide=el.dataset.side;renderSend();},
  dismiss:el=>{
    const id=el.dataset.note;
    if(id==='new'){ui.hidden.add('new');renderNotes();return;}
    ui.hidden.add(+id);renderNotes();
    call(urlFor(URLS.note,id),{}).catch(()=>{});
  },
  setup:()=>{ui.setup=!ui.setup;ui.pending=null;ui.reset=null;renderStatus();renderSetup();if(ui.setup&&!PHONE.matches)$('#n-tables').focus({preventScroll:true});},
  'setup-done':()=>{ui.setup=false;ui.pending=null;ui.reset=null;renderStatus();renderSetup();$('#chart').scrollIntoView({behavior:smooth(),block:'nearest'});},
  'reset-open':()=>{ui.setup=true;ui.pending=null;ui.reset=null;renderStatus();renderSetup();$('#setup-reset').scrollIntoView({behavior:smooth(),block:'center'});},
  'reset-ask':el=>{ui.reset=el.dataset.kind;renderSetup();},
  'reset-no':()=>{ui.reset=null;renderSetup();},
  'reset-yes':()=>{
    if(!ui.reset)return;
    const all=ui.reset==='all';ui.reset=null;
    snapshot();G.forEach(g=>{g.table=null;});
    if(all){T=T.filter(t=>t.couple);if(!T.length)addCouple();}
    ui.picked=null;ui.editing=null;ui.confirm=null;ui.hallPick=null;ui.pending=null;ui.showAll=false;
    renderAll();persist();
    toast(all?'Started again: no tables yet, and everyone is under Still to seat.':'Everyone is back under Still to seat. The tables are as they were.');
  },
  'show-all':()=>{ui.showAll=true;steady(renderList);},
  'edit-table':el=>{const id=el.dataset.table;ui.editing=ui.editing===id?null:id;ui.confirm=null;steady(renderChart);},
  seats:el=>{const t=tableFrom(el);if(!t)return;const v=clamp(t.seats+(+el.dataset.d),t.couple?2:1,t.couple?12:t.shape==='long'?30:16);if(v===t.seats)return;snapshot();t.seats=v;renderAll();persist();},
  unseat:el=>unseat(+el.dataset.guest),
  'seat-here':el=>{const id=ui.picked;if(id!=null)seat(id,el.dataset.table);},
  'remove-table':el=>{ui.confirm=el.dataset.table;renderAll();},
  'remove-no':()=>{ui.confirm=null;renderAll();},
  'remove-yes':el=>{
    const t=tableOf(el.dataset.table||ui.confirm);if(!t)return;
    const had=at(t);
    snapshot();had.forEach(g=>{g.table=null;});T=T.filter(x=>x.id!==t.id);
    ui.editing=null;ui.confirm=null;renderAll();persist();
    toast(`${NameOf(t)} removed.${had.length?` ${plural(had.length,'invitation','invitations')} went back to Still to seat.`:''}`);
  },
  'tables-step':el=>setTableCount(guestTables().length+(+el.dataset.d)),
  'tables-set':el=>setTableCount(+el.dataset.n),
  'tables-add':el=>setTableCount(guestTables().length+(+el.dataset.n)),
  'tables-confirm':()=>{if(ui.pending!=null)setTableCount(ui.pending,true);},
  'tables-cancel':()=>{ui.pending=null;renderSetup();},
  'seats-step':el=>setPerTable(modeSeats()+(+el.dataset.d)),
  'seats-set':el=>setPerTable(+el.dataset.n),
  auto:()=>{
    const list=coming().filter(g=>!g.table);
    if(!list.length){toast(G.length?'Everyone who said yes already has a seat.':'Nobody has said yes yet.',false);return;}
    if(!guestTables().length){ui.setup=true;renderAll();toast('First say how many tables there will be.',false);return;}
    snapshot();const {placed,left}=autoSeat(list);placed.forEach(g=>{g.isNew=false;});
    ui.picked=null;ui.editing=null;ui.confirm=null;renderAll();persist();
    new Set(placed.map(g=>g.table)).forEach(tid=>landed(tid));
    toast(placed.length?`${plural(placed.length,'invitation','invitations')} seated: ${plural(people(placed),'person','people')}.${left.length?` ${plural(left.length,'invitation doesn’t','invitations don’t')} fit anywhere: add a table or chairs.`:''}`:'Nobody fits at the tables left. Add a table or chairs.');
  },
  'add-table':()=>setTableCount(guestTables().length+1),
  'add-couple':()=>{
    if(T.find(t=>t.couple))return;
    snapshot();addCouple();
    ui.confirm=null;renderAll();persist();landed('couple');
    toast('Your table is back: the two of you, side by side.');
  },
  // The map: a table tapped (or picked from the list beside it) shows who sits there.
  'hall-pick':el=>{pickTable(+el.dataset.n);if(PHONE.matches)$('#plan-wrap').scrollIntoView({behavior:smooth(),block:'center'});},
  'hall-close':()=>{if(ui.hallPick!=null)pickTable(ui.hallPick);},
  'hall-seat':el=>{
    const n=+el.dataset.n;
    ui.view='seat';ui.hallPick=null;ui.picked=null;ui.editing=null;ui.q=n?String(n):'';$('#q').value=ui.q;renderAll();
    history.replaceState(null,'',location.pathname.replace(/(send|hall)\/$/,''));
    const b=n?$('#chart .tb[data-table]'):$('#chart .tb.is-couple');(b||$('#chart')).scrollIntoView({behavior:smooth(),block:'start'});
  },
  'hall-setup':()=>{ui.view='seat';ui.hallPick=null;ui.setup=true;renderAll();history.replaceState(null,'',location.pathname.replace(/(send|hall)\/$/,''));$('#setup').scrollIntoView({behavior:smooth(),block:'center'});},
  'map-show':()=>{saveSettings({mapOn:true,map:true});toast('Guests will see the map of the hall on their invitation, with their own table lit up in gold.',false);},
  'map-hide':()=>{saveSettings({mapOn:false});toast('The map is hidden from guests. They still get their table number.',false);},
  'pv-again':()=>{if(pvPlay)pvPlay();},
  settings:()=>openSettings(),
  'when-now':()=>{ui.whenAsk='now';renderWhen();},
  'when-pick':()=>{ui.whenAsk='pick';renderWhen();},
  'when-cancel':()=>{ui.whenAsk=null;renderWhen();},
  'when-now-yes':async()=>{ui.whenAsk=null;if(await saveSettings({reveal:'now'}))toast('Done. Every guest who said yes can now see their table on their link.',false);},
  'when-pick-save':async()=>{
    const v=$('#when-at')?.value;if(!v){$('#when-at')?.focus();return;}
    ui.whenAsk=null;if(await saveSettings({reveal:v}))toast(S.revealed?'Saved. Guests can see their table now.':`Saved. Guests see their table from ${S.revealWords}.`,false);
  },
  downloads:()=>openDownloads(),
  'plan-png':()=>planPicture(),
  'preview-message':el=>previewMessage(el.dataset.guest?+el.dataset.guest:null),
  undo:()=>undo(),
  unpick:()=>{ui.picked=null;renderAll();},
  send:el=>sendTo(guest(+el.dataset.guest),el.dataset.kind),
  'modal-close':()=>closeModal(),
  'go-seat':el=>{
    ui.view='seat';ui.picked=+el.dataset.guest;ui.editing=null;ui.q='';$('#q').value='';renderAll();
    history.replaceState(null,'',location.pathname.replace(/(send|hall)\/$/,''));
    $('#chart').scrollIntoView({behavior:smooth(),block:'start'});
  }
};

let drag=null,justDragged=false;
// Focus follows a change only for someone using the keyboard; a tap never leaves a focus ring behind.
document.addEventListener('keydown',()=>{ui.keyboard=true;},true);
document.addEventListener('pointerdown',()=>{ui.keyboard=false;},true);
document.addEventListener('click',e=>{
  if(justDragged){justDragged=false;return;}
  const act=e.target.closest('[data-act]');
  if(act&&ACT[act.dataset.act]){if(!act.disabled)ACT[act.dataset.act](act,e);return;}
  const c=e.target.closest('.gchip'),b=e.target.closest('#chart .tb[data-table]');
  // With someone picked up, a whole table is the place to put them: a tap anywhere on one with room
  // seats them there, names and all.
  if(ui.picked!=null&&b){
    if(b.classList.contains('is-fits'))seat(ui.picked,b.dataset.table);
    else if(c&&+c.dataset.guest===ui.picked){ui.picked=null;renderAll();}
    return;
  }
  if(c&&c.closest('#view-seat')){
    // A name found by searching: the phone's keyboard goes away, so the bar of tables at the foot shows.
    const typing=document.activeElement;if(typing&&typing.matches('input,select,textarea'))typing.blur();
    const id=+c.dataset.guest;ui.picked=ui.picked===id?null:id;ui.editing=null;ui.confirm=null;renderAll();return;
  }
  // On the map: a table shows who sits there; the floor around them puts it away.
  const ht=e.target.closest('#floor .hm-t');
  if(ht){pickTable(+ht.dataset.n);return;}
  if(e.target.closest('#floor')&&ui.hallPick!=null)pickTable(ui.hallPick);
});
$('#floor').addEventListener('keydown',e=>{
  const el=e.target.closest('.hm-t');if(!el||(e.key!=='Enter'&&e.key!==' '))return;
  e.preventDefault();pickTable(+el.dataset.n);
});
// With a mouse, a table names itself and says how full it is before it is tapped.
$('#floor').addEventListener('pointerover',e=>{
  if(e.pointerType!=='mouse')return;
  const el=e.target.closest('.hm-t'),svg=$('#floor');
  if(!el){M.tip(svg,null);return;}
  const n=+el.dataset.n,t=hallTable(n);
  M.tip(svg,n,{text:!t?`${n?`Table ${n}`:'Your table'}: not on your chart`:t.couple?`Naveen & Dulanjani${used(t)?` and ${used(t)} more`:''}`:`Table ${n} · ${used(t)} of ${cap(t)}`});
});
$('#floor').addEventListener('pointerleave',()=>M.tip($('#floor'),null));
// A table in the list beside the map stands out on the map while the pointer is on it.
$('#panel').addEventListener('pointerover',e=>{
  const row=e.target.closest('.hl-row');
  $$('#floor .hm-t.is-near').forEach(x=>x.classList.remove('is-near'));
  if(row){const el=$(`#floor .hm-t[data-n="${row.dataset.n}"]`);if(el)el.classList.add('is-near');}
});
$('#panel').addEventListener('pointerleave',()=>$$('#floor .hm-t.is-near').forEach(x=>x.classList.remove('is-near')));
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!$('#modal').hidden){closeModal();return;}
  if(ui.picked!=null){ui.picked=null;renderAll();return;}
  if(ui.editing){ui.editing=null;ui.confirm=null;steady(renderChart);return;}
  if(ui.setup&&guestTables().length){ui.setup=false;ui.pending=null;renderStatus();renderSetup();return;}
  if(ui.hallPick!=null)pickTable(ui.hallPick);
});
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal();});

/* Dragging a guest, with a mouse or pen. On a touch screen a tap picks the guest instead, so the page
   still scrolls under a finger. */
function endDrag(){
  if(!drag)return;
  drag.ghost&&drag.ghost.remove();
  document.body.classList.remove('is-dragging');$('.waiting').classList.remove('is-dropping');
  ui.dragId=null;
}
document.addEventListener('pointerdown',e=>{
  const c=e.target.closest('.gchip');
  if(!c||!c.closest('#view-seat')||e.button!==0||e.pointerType==='touch')return;
  e.preventDefault(); // no text selection while a guest is carried; the click that follows still picks them
  drag={id:+c.dataset.guest,x:e.clientX,y:e.clientY,on:false,chip:c,ghost:null,over:null};
});
document.addEventListener('pointermove',e=>{
  if(!drag)return;
  if(!drag.on){
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
    drag.on=true;ui.picked=null;
    const gh=drag.chip.cloneNode(true);gh.classList.add('ghost');gh.classList.remove('is-picked','is-match');gh.style.width=drag.chip.offsetWidth+'px';
    document.body.appendChild(gh);drag.ghost=gh;document.body.classList.add('is-dragging');
    ui.dragId=drag.id;steady(()=>{renderChart();renderList();renderPicked();});
  }
  drag.ghost.style.transform=`translate(${e.clientX+10}px,${e.clientY+8}px) rotate(-2deg)`;
  const hit=document.elementFromPoint(e.clientX,e.clientY),tbl=hit&&hit.closest('#chart .tb[data-table]'),list=hit&&hit.closest('.waiting');
  const over=tbl?tbl.dataset.table:list?'@list':null;
  if(over!==drag.over){
    $$('#chart .is-dropping').forEach(x=>x.classList.remove('is-dropping'));
    $('.waiting').classList.toggle('is-dropping',over==='@list');
    if(tbl)tbl.classList.add('is-dropping');
    drag.over=over;
  }
});
document.addEventListener('pointerup',()=>{
  if(!drag)return;
  const d=drag;
  if(!d.on){drag=null;return;}
  endDrag();drag=null;justDragged=true;setTimeout(()=>{justDragged=false;},0);
  if(d.over==='@list'){const g=guest(d.id);if(g&&g.table)unseat(d.id);else renderAll();}
  else if(d.over)seat(d.id,d.over);
  else renderAll();
});
document.addEventListener('pointercancel',()=>{if(drag&&drag.on){endDrag();renderAll();}drag=null;});

$('#q').addEventListener('input',e=>{ui.q=e.target.value.trim().toLowerCase();ui.editing=null;steady(()=>{renderList();renderHint();renderChart();});});
$('#n-tables').addEventListener('change',e=>setTableCount(e.target.value));
$('#n-seats').addEventListener('change',e=>setPerTable(e.target.value));
['#n-tables','#n-seats'].forEach(q=>$(q).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}}));
// The two ticks at the top of Send.
$('#ticks').addEventListener('change',async e=>{
  const el=e.target;
  if(el.id==='tick-mates'){
    const on=el.checked;
    if(await saveSettings({mates:on}))toast(on?'Guests will see who else is at their table.':'Guests won’t see who else is at their table, only their own table number.',false);
  }
  else if(el.id==='tick-map')setMap(el.checked);
  else if(el.id==='tick-links')setLinks(el.checked);
  else if(el.id==='tick-card')setCard(el.checked);
});
// Settings, in the box that opens over the page.
$('#modal').addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='set-reveal'){if(el.value)saveSettings({reveal:el.value});}
  else if(el.id==='set-mates')saveSettings({mates:el.checked});
  else if(el.id==='set-map')setMap(el.checked);
  else if(el.id==='set-links')setLinks(el.checked);
  else if(el.id==='set-card')setCard(el.checked);
});

/* ---------- Start ---------- */
// What stays in view while scrolling sits just under the menu bar, whatever height the bar has.
const barHeight=()=>{const bar=$('.bar');if(bar)document.documentElement.style.setProperty('--bar-h',bar.offsetHeight+'px');};
barHeight();addEventListener('resize',()=>{barHeight();placeCard();});
// Turning a phone, or narrowing a window past a phone's width, swaps the two ways of picking a table.
if(PHONE.addEventListener)PHONE.addEventListener('change',()=>renderAll());else if(PHONE.addListener)PHONE.addListener(()=>renderAll());
load(boot.state);
// Opened straight onto the map, the hall draws itself in.
if(ui.view==='hall')ui.hallIntro=true;
// The first visit starts with the two of you, side by side, always together.
if(version===0&&!T.length&&!R.length){addCouple();persist();}
// Until there are tables, the box that sets them out is open.
ui.setup=!guestTables().length;
renderAll();
showSave(version?'saved':'');
})();
