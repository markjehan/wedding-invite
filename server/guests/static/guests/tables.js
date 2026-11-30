// The Tables page (couple/tables.html), in tabs: seating everyone who said yes, sending each guest their
// table number on the wedding morning, and a map of the hall. The map is off until the couple switch it on
// in Settings; it then starts empty, and guests only see it once the couple say it matches the hall.
//
// Seating is a seating chart, like the board at a wedding's entrance: every table, with the names at it and
// whose side it's for. Tap a name, then a table (with a mouse, a name can be dragged too). Where a table
// stands in the hall plays no part in seating, and seating puts nothing on the map: a table goes on the map
// only when the couple put it there, so nobody has to make sense of a made-up room to give a guest a seat.
//
// The plan lives here while the page is open: every change shows at once and is then sent to the server
// as the whole plan (persist). Each save carries the version it was made on; if the other phone saved
// first, the server turns it back and this page loads the newer plan instead, so nobody's change is
// quietly undone. Every 15 seconds the page asks whether anything changed (new replies, the other phone),
// and pauses while something is being dragged. The hall is drawn by /table-map.js, the same drawing a
// guest's invitation uses for their map.
(() => {
'use strict';
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const M=window.TableMap,root=$('#tp'),bootEl=$('#tables-boot');
if(!M||!root||!bootEl)return;
const {esc,clamp,WALL,ROOM,FEAT,longGeo,boxAt,featBox}=M;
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
  // The hall map
  selected:null,selFeat:null,clearing:false,mapAsk:false,bg:null,bgSample:false,floorV:0,
  undo:null,refocus:null,s:154,per:10,hidden:new Set(),keyboard:false};
const guest=id=>G.find(g=>g.id===id);
const tableOf=id=>T.find(t=>t.id===id);
const featOf=id=>R.find(f=>f.id===id);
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
const geo=()=>M.geo(ui.s);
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
  if(ui.selected&&!tableOf(ui.selected))ui.selected=null;
  if(ui.selFeat&&!featOf(ui.selFeat))ui.selFeat=null;
  if(ui.picked!=null&&!guest(ui.picked))ui.picked=null;
  if(ui.editing&&!tableOf(ui.editing))ui.editing=null;
  if(ui.confirm&&!tableOf(ui.confirm))ui.confirm=null;
  floorPicture();fitView();
}
// The Hall map tab is only there while the map is switched on in Settings (here, or on the other phone).
function fitView(){
  if(ui.view!=='hall'||S.mapOn)return;
  ui.view='seat';ui.selected=null;ui.selFeat=null;ui.clearing=false;ui.mapAsk=false;
  history.replaceState(null,'',location.pathname.replace(/(send|hall)\/$/,''));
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
    if(!dirty&&gen===mine&&!drag&&!building){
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
  fitView();renderAll();refreshSettings();
  try{
    const answer=await call(URLS.settings,change);
    if(!answer.ok)throw new Error(answer.status);
    const st=await answer.json();S=st.settings;fitView();renderAll();refreshSettings();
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
  if(document.hidden||saving||dirty||drag||building||signedOut)return;
  const mine=gen,was=version;
  try{
    const answer=await fetch(`${URLS.state}?stamp=${encodeURIComponent(stamp)}`,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
    if(answer.redirected||!(answer.headers.get('Content-Type')||'').includes('json')){signedOut=true;signedOutNow();return;}
    const st=await answer.json();
    if(st.same||gen!==mine||saving||dirty||drag||building||st.version<version)return;
    const theirs=st.version!==was;
    load(st);if(theirs)ui.undo=null;renderAll();
    if(theirs)toast('The plan was just changed on another phone. You’re seeing the latest.',false);
  }catch(error){}
}
setInterval(poll,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});

/* ---------- The hotel's floor plan, fetched once and kept as a picture on this device ---------- */
async function floorPicture(){
  const want=S.floor||0;
  if(want===ui.floorV)return;
  if(!want){if(!ui.bgSample){ui.bg=null;}ui.floorV=0;return;}
  try{
    const answer=await fetch(`${URLS.floor}?v=${want}`,{credentials:'same-origin'});
    if(!answer.ok||!(answer.headers.get('Content-Type')||'').startsWith('image/'))return;
    const blob=await answer.blob();
    if(ui.bg&&ui.bg.startsWith('blob:'))URL.revokeObjectURL(ui.bg);
    ui.bg=URL.createObjectURL(blob);ui.bgSample=false;ui.floorV=want;renderPlan();
  }catch(error){}
}

/* ---------- The hall: where each table stands, for the map guests may see. A table is on the map only once
   the couple put it there (x is empty until then): adding tables to seat guests puts nothing on the map, and
   seating never looks at it. ---------- */
// Where each piece usually goes: the stage and Poruwa at the head of the hall, your own table just in
// front of it, the dance floor below that, the entrance on the far wall.
const PREFER={stage:[[450,71,0]],dance:[[450,345,0]],bar:[[836,560,90],[64,560,90]],entrance:[[450,998,0],[42,520,90],[858,520,270],[450,42,180]]};
const grow=(b,m)=>({x0:b.x0-m,y0:b.y0-m,x1:b.x1+m,y1:b.y1+m});
const overlap=(a,b)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1;
function tableBox(t){
  if(t.couple)return {x0:t.x-152,y0:t.y-56,x1:t.x+152,y1:t.y+52};
  if(t.shape==='long'){const L=longGeo(t,used(t));return boxAt(t.x,t.y,L.w+(t.rot?40:10),L.h+(t.rot?10:40));}
  return boxAt(t.x,t.y,ui.s,ui.s);
}
// Everything a round table must keep clear of when tables are set out: the hall's features, your table and long tables.
const fixedBoxes=()=>[...R.map(featBox),...T.filter(t=>(t.couple||t.shape==='long')&&t.x!=null).map(tableBox)].map(b=>grow(b,10));
function cells(s,boxes){
  const W=ROOM.x1-ROOM.x0,H=ROOM.y1-ROOM.y0,cols=Math.floor(W/s),rows=Math.floor(H/s),x0=ROOM.x0+(W-cols*s)/2,y0=ROOM.y0+(H-rows*s)/2,out=[];
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const x=x0+c*s+s/2,y=y0+r*s+s/2;
    if(!boxes.some(o=>overlap(boxAt(x,y,s,s),o)))out.push([Math.round(x),Math.round(y)]);
  }
  return out;
}
// Round tables in rows, front to back, as large as the hall allows around everything else.
function arrangeRound(){
  const list=roundTables();if(!list.length)return true;
  const boxes=fixedBoxes();
  for(let s=190;s>=50;s-=2){const c=cells(s,boxes);if(c.length>=list.length){ui.s=s;list.forEach((t,i)=>{[t.x,t.y]=c[i];});return true;}}
  return false;
}
// One new round table into the first free spot, at the size the others are.
function placeRound(t){
  const c=cells(ui.s,[...fixedBoxes(),...roundTables().filter(x=>x!==t&&x.x!=null).map(tableBox)]);
  if(!c.length)return false;
  [t.x,t.y]=c[0];return true;
}
// Anything else into its usual place if that's free, otherwise the first free place.
function placeFree(obj,boxOf,prefer){
  const others=[...R.filter(f=>f!==obj).map(featBox),...T.filter(t=>t!==obj&&t.x!=null).map(tableBox)].map(b=>grow(b,8));
  const wallOk=b=>obj.kind==='entrance'||(b.x0>=WALL.x0+4&&b.y0>=WALL.y0+4&&b.x1<=WALL.x1-4&&b.y1<=WALL.y1-4);
  const fits=(x,y,rot)=>{obj.x=x;obj.y=y;if(rot!=null&&obj.kind)obj.rot=rot;const b=boxOf(obj);return wallOk(b)&&!others.some(o=>overlap(b,o));};
  for(const [x,y,rot] of prefer||[])if(fits(x,y,rot))return true;
  if(obj.kind==='entrance'){obj.x=450;obj.y=998;obj.rot=0;return false;}
  for(let y=ROOM.y0+30;y<=ROOM.y1-30;y+=20)for(let x=ROOM.x0+30;x<=ROOM.x1-30;x+=20)if(fits(x,y))return true;
  obj.x=450;obj.y=520;return false;
}
// The entrance sits on the nearest wall and opens into the hall.
function snapEntrance(f){
  const d=[ROOM.y1-f.y,f.x-ROOM.x0,f.y-ROOM.y0,ROOM.x1-f.x],k=d.indexOf(Math.min(...d));
  f.rot=k*90;
  if(k===0){f.y=WALL.y1-26;f.x=clamp(f.x,WALL.x0+72,WALL.x1-72);}
  else if(k===1){f.x=WALL.x0+26;f.y=clamp(f.y,WALL.y0+72,WALL.y1-72);}
  else if(k===2){f.y=WALL.y0+26;f.x=clamp(f.x,WALL.x0+72,WALL.x1-72);}
  else{f.x=WALL.x1-26;f.y=clamp(f.y,WALL.y0+72,WALL.y1-72);}
}
// Which pieces sit on top of each other, by their drawn shapes (round tables as circles).
function shapeBox(o){
  // The entrance counts its doorway and its name, which have to stay clear of tables.
  if(o.kind){const turned=o.rot%180!==0;if(o.kind==='entrance')return featBox(o);const d=FEAT[o.kind],k=o.k||1;return boxAt(o.x,o.y,(turned?d.h:d.w)*k,(turned?d.w:d.h)*k);}
  if(o.couple)return {x0:o.x-130,y0:o.y-44,x1:o.x+130,y1:o.y+22};
  if(o.shape==='long'){const L=longGeo(o,used(o));return boxAt(o.x,o.y,L.w+(o.rot?36:0),L.h+(o.rot?0:36));}
  const m=geo(),r=m.ring+m.dot;return boxAt(o.x,o.y,2*r,2*r);
}
function touching(a,b){
  const m=geo(),r=m.ring+m.dot,ca=a.shape==='round'&&!a.couple,cb=b.shape==='round'&&!b.couple;
  if(ca&&cb)return Math.hypot(a.x-b.x,a.y-b.y)<2*r-2;
  if(ca||cb){const c=ca?a:b,box=shapeBox(ca?b:a);return Math.hypot(c.x-clamp(c.x,box.x0,box.x1),c.y-clamp(c.y,box.y0,box.y1))<r-2;}
  return overlap(shapeBox(a),shapeBox(b));
}
function clashes(){
  const all=[...R,...T].filter(o=>o.x!=null),ids=new Set();
  for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++)if(touching(all[i],all[j])){ids.add(all[i].id);ids.add(all[j].id);}
  return ids;
}
let CLASH=new Set();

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
  if(ui.selected&&!tableOf(ui.selected))ui.selected=null;
  if(ui.selFeat&&!featOf(ui.selFeat))ui.selFeat=null;
  if(ui.editing&&!tableOf(ui.editing))ui.editing=null;
  ui.pending=null;ui.confirm=null;ui.clearing=false;ui.picked=null;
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

/* ---------- The hall map ---------- */
// A made-up hotel plan, drawn the way banquet teams send them, to try the tracing with. It is not the hall.
function samplePlan(){
  const ink='#3d5b78',t=[];
  const spots=[[300,170],[430,170],[560,170],[690,170],[300,310],[690,310],[230,450],[690,450],[230,590],[690,590],[300,730],[430,730],[560,730],[690,730],[300,870],[430,870],[560,870],[690,870]];
  spots.forEach(([x,y],i)=>{let chairs='';for(let k=0;k<10;k++){const a=k*Math.PI/5;chairs+=`<rect x="${(x+Math.cos(a)*50-6).toFixed(1)}" y="${(y+Math.sin(a)*50-6).toFixed(1)}" width="12" height="12" fill="none" stroke="${ink}" stroke-width="1.5"/>`;}
    t.push(`<circle cx="${x}" cy="${y}" r="36" fill="none" stroke="${ink}" stroke-width="2.5"/>${chairs}<text x="${x}" y="${y+7}" font-size="20" text-anchor="middle" fill="${ink}" font-family="Arial,sans-serif">T${i+1}</text>`);});
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1040"><rect width="900" height="1040" fill="#f3f6f9"/><rect x="20" y="20" width="860" height="1000" fill="none" stroke="${ink}" stroke-width="8"/>
    <rect x="28" y="380" width="96" height="280" fill="#dfe7ef" stroke="${ink}" stroke-width="2"/><text x="76" y="520" font-size="24" fill="${ink}" font-family="Arial,sans-serif" text-anchor="middle" transform="rotate(-90 76 520)">STAGE</text>
    <rect x="360" y="400" width="200" height="240" fill="none" stroke="${ink}" stroke-width="2" stroke-dasharray="10 6"/><text x="460" y="528" font-size="20" fill="${ink}" font-family="Arial,sans-serif" text-anchor="middle">DANCE FLOOR</text>
    <rect x="250" y="34" width="420" height="44" fill="#dfe7ef" stroke="${ink}" stroke-width="2"/><text x="460" y="63" font-size="20" fill="${ink}" font-family="Arial,sans-serif" text-anchor="middle">BUFFET</text>
    ${[[190,300],[600,300],[190,740],[600,740]].map(([x,y])=>`<rect x="${x}" y="${y}" width="26" height="26" fill="${ink}"/>`).join('')}
    <rect x="872" y="470" width="16" height="100" fill="#f3f6f9"/><path d="M880 470a50 50 0 0 0-50 50M880 570a50 50 0 0 1-50-50" fill="none" stroke="${ink}" stroke-width="2"/><text x="800" y="526" font-size="18" fill="${ink}" font-family="Arial,sans-serif" text-anchor="end">ENTRANCE</text>
    ${t.join('')}<text x="460" y="1006" font-size="17" fill="${ink}" font-family="Arial,sans-serif" text-anchor="middle">SAMPLE BANQUET LAYOUT · MADE UP FOR TRYING THIS · NOT THE CENTRIUM BALLROOM</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
// On the map a table is only where it stands and its number: who sits there is the chart's business.
function tableSVG(t){
  const c=cap(t),tab=` tabindex="0" role="button"`,cls=`${ui.selected===t.id?' is-selected':''}${CLASH.has(t.id)?' is-clash':''}`;
  if(t.couple){
    const seats=[];
    for(let k=0;k<c;k++){const x=(k%2?1:-1)*(56+Math.floor(k/2)*36);seats.push(`<circle class="seat is-free" cx="${x}" cy="-34" r="8"/>`);}
    return `<g class="tbl couple${cls}" data-table="${esc(t.id)}" transform="translate(${t.x} ${t.y})"${tab} aria-label="Your table, Naveen and Dulanjani${c?`, with ${plural(c,'seat','seats')} for family`:''}">
      <rect class="halo" x="-152" y="-58" width="304" height="110" rx="32"/>
      <circle class="seat is-couple" cx="-17" cy="-34" r="9"/><circle class="seat is-couple" cx="17" cy="-34" r="9"/>${seats.join('')}
      <rect class="disc bar-t" x="-130" y="-20" width="260" height="42" rx="21"/>
      <text class="names" y="8">Naveen &amp; Dulanjani</text><text class="lock" y="45">ALWAYS TOGETHER</text></g>`;
  }
  const aria=` aria-label="${t.shape==='long'?'Long table':'Table'} ${t.n}"`;
  if(t.shape==='long'){
    const L=longGeo(t,used(t)),seats=[];
    for(let k=0;k<L.total;k++){
      const top=k<L.per,i=top?k:k-L.per,along=-L.len/2+19+24*i,across=(top?-1:1)*(L.dep/2+11);
      const [x,y]=t.rot?[across,along]:[along,across];
      seats.push(`<circle class="seat is-free" cx="${x}" cy="${y}" r="7"/>`);
    }
    return `<g class="tbl long${cls}" data-table="${esc(t.id)}" transform="translate(${t.x} ${t.y})"${tab}${aria}><rect class="halo" x="${-L.w/2-26}" y="${-L.h/2-26}" width="${L.w+52}" height="${L.h+52}" rx="20"/>${seats.join('')}<rect class="disc" x="${-L.w/2}" y="${-L.h/2}" width="${L.w}" height="${L.h}" rx="8"/><text class="num" y="7" style="font-size:20px">${t.n}</text></g>`;
  }
  const m=geo(),seats=[];
  for(let k=0;k<c;k++){const a=-Math.PI/2+k*2*Math.PI/c;
    seats.push(`<circle class="seat is-free" cx="${(Math.cos(a)*m.ring).toFixed(1)}" cy="${(Math.sin(a)*m.ring).toFixed(1)}" r="${m.dot.toFixed(1)}"/>`);}
  return `<g class="tbl${cls}" data-table="${esc(t.id)}" transform="translate(${t.x} ${t.y})"${tab}${aria}>
    <circle class="halo" r="${(m.ring+m.dot+10).toFixed(1)}"/>${seats.join('')}<circle class="disc" r="${m.r.toFixed(1)}"/><text class="num" y="${(m.num*0.36).toFixed(1)}" style="font-size:${m.num.toFixed(1)}px">${t.n}</text></g>`;
}
function emptySVG(){
  if(R.length||T.some(t=>t.x!=null))return '';
  return `<text class="p-empty-title" x="450" y="490">An empty hall</text><text class="p-empty-text" x="450" y="532">Put your tables on it, and add the stage and the entrance, with the buttons above.</text>`;
}
function renderPlan(){
  const svg=$('#floor');
  $('.plan-wrap').classList.toggle('is-dense',guestTables().length>24);
  CLASH=clashes();
  svg.innerHTML=M.roomSVG('plan',{building:true,bg:ui.bg,fade:S.fade||0.35})
    +R.map(f=>M.featureSVG(f,{pid:'plan',building:true,selected:ui.selFeat===f.id,clash:CLASH.has(f.id)})).join('')
    +T.filter(t=>t.x!=null).map(tableSVG).join('')+emptySVG();
  // The tables made on Seat guests that aren't on the map yet: a tap puts one on, nothing goes on by itself.
  const off=T.filter(t=>t.x==null).sort((a,b)=>(b.couple?1:0)-(a.couple?1:0)||a.n-b.n);
  $('#build-tables').innerHTML=!T.length
    ?`<p class="build-title">Your tables</p><p class="help">They appear here once you set out your tables on Seat guests.</p>`
    :off.length
      ?`<p class="build-title">Put your tables on the map</p><div class="tray" role="group" aria-label="Tables not on the map yet">${off.map(t=>`<button type="button" class="tray-t${t.couple?' is-couple':''}" data-act="place" data-table="${esc(t.id)}" aria-label="Put ${esc(nameOf(t))} on the map">${t.couple?`${icon('i-rings')}<span>Your table</span>`:t.n}</button>`).join('')}</div><p class="help">Tap one to put it on the map, then drag it to where it stands.</p>`
      :`<p class="build-title">Your tables</p><p class="help tray-done">${icon('i-check')}<span>Every table is on the map.</span></p>`;
  const c=$('#clear-confirm');
  if(ui.clearing){c.innerHTML=`<p>Clear the map? Everything comes off it: the stage, dance floor, bar, entrance and every table. Who sits where doesn’t change. Undo brings it back.</p><div><button type="button" class="button is-danger is-small" data-act="clear-yes">Clear the map</button><button type="button" class="button is-quiet is-small" data-act="clear-no">Keep it</button></div>`;c.hidden=false;}
  else c.hidden=true;
  const hint=$('#r-hint'),placed=R.length||T.some(t=>t.x!=null);
  hint.textContent=CLASH.size?'Some pieces are on top of each other, shown in red. Drag them apart, or press Put every round table on, in rows.'
    :placed?'Drag anything to where it stands in the hall. Tap it to turn it, or take it off.':'The map is empty. Put your tables on it, and add the stage and the entrance.';
  hint.classList.toggle('is-clash',CLASH.size>0);
  // Whether guests see this map: hidden until the couple say it matches the hall.
  const ms=$('#map-strip');ms.className='map-strip '+(S.map?'is-on':'is-off');
  ms.innerHTML=S.map
    ?`${icon('i-eye')}<p><b>Guests see this map</b>, with their own table in gold.</p><button type="button" class="button is-quiet is-small" data-act="map-off">Hide it from guests</button>`
    :ui.mapAsk
      ?`${icon('i-eye-off')}<p><b>Does this map match the hall?</b> Check it against the hotel’s plan, or against the hall once it’s set up.</p><span class="strip-acts"><button type="button" class="button is-small" data-act="map-yes">Yes, show guests</button><button type="button" class="button is-quiet is-small" data-act="map-no">Not yet</button></span>`
      :`${icon('i-eye-off')}<p><b>Guests don’t see this map.</b> They get their table number, and the number stands and the hotel staff show them the way.</p><button type="button" class="button is-quiet is-small" data-act="map-on">Show guests the map</button>`;
  // The hotel's own plan, to trace over.
  $('#build-bg').innerHTML=ui.bg
    ?`<p class="build-title">The hotel’s floor plan</p><div class="build-bg-row"><span>${ui.bgSample?'A made-up sample plan is behind the hall, only on this screen.':'It’s behind the hall now. Drag your pieces on top of theirs.'}</span><button type="button" class="text-button" data-act="bg-fade" data-d="-1">Fainter</button><button type="button" class="text-button" data-act="bg-fade" data-d="1">Stronger</button><button type="button" class="text-button is-danger" data-act="bg-remove">Take it away</button></div>`
    :`<p class="build-title">The hotel’s floor plan</p><div class="build-bg-row"><label class="button is-quiet is-small file-btn" for="bg-file" role="button" tabindex="0">${icon('i-upload')}<span>Put the hotel’s plan behind the hall</span></label><button type="button" class="text-button" data-act="bg-sample">Try it with a sample plan</button></div><p class="help">A photo or screenshot of their plan is enough. Drag your tables over theirs, and the map guests see will match the hall.</p>`;
  if(ui.refocus&&ui.view==='hall'){const [k,id]=ui.refocus,el=svg.querySelector(k==='item'?`[data-item="${id}"]`:`[data-table="${id}"]`);el&&el.focus({preventScroll:true});ui.refocus=null;}
}
const BUILD_HOWTO=`<h3>Making the map</h3>
  <ol class="howto">
    <li><span class="howto-n">1</span><span>If the hotel has sent their floor plan, <b>put it behind the hall</b>. A photo or screenshot is fine.</span></li>
    <li><span class="howto-n">2</span><span><b>Add</b> the stage, the dance floor and the entrance with the buttons, and drag each where it is.</span></li>
    <li><span class="howto-n">3</span><span><b>Put your tables on</b>, one tap each, and drag each to its place. Tap anything to turn it or take it off.</span></li>
    <li><span class="howto-n">4</span><span>When it matches the hall, press <b>Show guests the map</b>. They see it with their own table in gold.</span></li>
  </ol>
  <p class="help">Nothing here changes who sits where. Undo puts back the last change.</p>`;
// On the map, a table is only where it stands: its chairs and who sits there are changed on Seat guests.
function tablePanel(t){
  const long=t.shape==='long',c=cap(t),u=used(t),side=t.couple?'':sideOf(t);
  let h=`<div class="p-head"><div class="p-title"><span class="p-num${long?' is-long':''}">${t.couple?icon('i-rings'):t.n}</span><div><h3>${esc(NameOf(t))}</h3><p class="help">${t.couple?'Naveen &amp; Dulanjani, always together':`${u} of ${c} seats taken${side?` · ${SIDE_WORDS[side]}`:''}`}</p></div></div><button type="button" class="button is-quiet is-small" data-act="close">Done</button></div>`;
  h+=`<p class="help">Drag it to where it stands in the hall.${long?' Turn it to run the other way.':''} Its chairs and guests are changed on Seat guests.</p>`;
  if(long)h+=`<div class="p-acts"><button type="button" class="button is-quiet is-small" data-act="turn">${icon('i-turn')}<span>Turn it</span></button></div>`;
  h+=`<button type="button" class="text-button" data-act="unplace">${icon('i-x')}Take ${esc(nameOf(t))} off the map</button>`;
  return h;
}
function featPanel(f){
  const d=FEAT[f.kind];
  let h=`<div class="p-head"><div class="p-title"><span class="p-num">${icon(d.icon.replace('#',''))}</span><div><h3>${d.name}</h3><p class="help">${f.kind==='entrance'?'Guests’ dotted line starts here':'Part of the hall'}</p></div></div><button type="button" class="button is-quiet is-small" data-act="close">Done</button></div>`;
  if(f.kind==='entrance')h+=`<p class="help">Drag it to any wall. It turns to face into the hall by itself.</p>`;
  if(d.sizes)h+=`<div class="stepper"><span>Size</span><span class="ctrl"><button type="button" data-act="feat-size" data-d="-1" aria-label="Smaller">${icon('i-minus')}</button><output aria-live="polite">${Math.round((f.k||1)*100)}%</output><button type="button" data-act="feat-size" data-d="1" aria-label="Bigger">${icon('i-plus')}</button></span></div>`;
  if(d.turn)h+=`<div class="p-acts"><button type="button" class="button is-quiet is-small" data-act="turn">${icon('i-turn')}<span>Turn it</span></button></div>`;
  h+=`<button type="button" class="text-button is-danger" data-act="feat-remove">${icon('i-trash')}Remove the ${d.name.toLowerCase()}</button>`;
  return h;
}
function renderPanel(){
  const t=ui.selected?tableOf(ui.selected):null,f=ui.selFeat?featOf(ui.selFeat):null;
  $('#panel').innerHTML=f?featPanel(f):t?tablePanel(t):BUILD_HOWTO;
}
function scrollToPanel(){
  if(root.offsetWidth>=900)return;
  const p=$('#panel'),r=p.getBoundingClientRect();
  if(r.top>innerHeight-120||r.bottom<0)p.scrollIntoView({block:'nearest',behavior:smooth()});
}
function select(kind,id){
  if(kind==='item'){ui.selFeat=id;ui.selected=null;}else{ui.selected=id;ui.selFeat=null;}
  ui.confirm=null;renderAll();scrollToPanel();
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
}

/* ---------- Settings: when guests see their table, whether they see who they sit with, and the map ---------- */
function mapHelp(){
  if(!S.mapOn)return 'Off. There’s no Hall map tab, and guests never see a map. They get their table number, and the number stands and the hotel staff show them the way.';
  return S.map?'On. Guests see the map, with their own table in gold.'
    :'On. The Hall map tab is beside Send table numbers. Its map starts empty, and guests don’t see it until you say it matches the hall.';
}
function settingsHTML(){
  const opts=boot.reveals.map(r=>`<option value="${r.key}"${r.key===S.reveal?' selected':''}>From ${esc(revealOption(r.words))}</option>`);
  if(!S.reveal)opts.push(`<option value="" selected>From ${esc(revealOption(S.revealWords))}</option>`);
  return `<div class="modal-head"><h3>Settings</h3><button type="button" class="button is-quiet is-small" data-act="modal-close">Close</button></div>
    <div class="set-list" id="settings">
      <div class="set-row"><label class="set-q" for="set-reveal">When guests see their table</label><select class="pick" id="set-reveal">${opts.join('')}</select><p class="help">Until then, their invitation looks just as it does today.</p></div>
      <div class="set-row"><label class="switch" for="set-mates"><input type="checkbox" id="set-mates"${S.mates?' checked':''}><span>Show guests who else is at their table (names only)</span></label></div>
      <div class="set-row"><label class="switch" for="set-map"><input type="checkbox" id="set-map"${S.mapOn?' checked':''}><span>Use a map of the hall</span></label><p class="help" id="set-map-help">${esc(mapHelp())}</p></div>
    </div>`;
}
function openSettings(){openModal(settingsHTML());}
// While Settings is open, its switches follow what is saved (after a save, or if one couldn't be saved).
function refreshSettings(force){
  if($('#modal').hidden||!$('#settings'))return;
  if(force){$('#modal-card').innerHTML=settingsHTML();return;}
  const mates=$('#set-mates'),map=$('#set-map');
  if(document.activeElement!==mates)mates.checked=!!S.mates;
  if(document.activeElement!==map)map.checked=!!S.mapOn;
  $('#set-map-help').textContent=mapHelp();
}
async function setMap(on){
  const done=await saveSettings({mapOn:on});
  if(done)toast(on?'The map is on. The Hall map tab is beside Send table numbers, with an empty map.':'The map is off. Guests won’t see a map: they get their table number.',false);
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
function renderSend(){
  renderReveal();
  const side=ui.sendSide,all=coming().filter(g=>!side||g.side===side);
  $$('[data-act="send-side"]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===side));
  const ready=all.filter(g=>g.table&&g.phone);
  const moved=ready.filter(isMoved).sort(byTable),toSend=ready.filter(g=>!g.sentAt).sort(byTable);
  const sent=ready.filter(g=>g.sentAt&&!isMoved(g)).sort(byTable),cant=all.filter(g=>!g.table||!g.phone).sort((a,b)=>a.name.localeCompare(b.name));
  const left=moved.length+toSend.length,next=moved[0]||toSend[0],mins=Math.max(1,Math.round(left*12/60));
  let top=`<div class="sp-top"><p class="sp-lead"><b>${sent.length}</b> of ${plural(ready.length,'guest','guests')} sent</p><p class="help">${left?`${left} to go: about ${plural(mins,'minute','minutes')}`:ready.length?'Everyone with a table and a WhatsApp number has theirs.':'Nobody has a table yet.'}</p></div>
    <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${ready.length?sent.length/ready.length*100:0}%"></div></div>`;
  if(next){
    const t=tableOf(next.table),mv=isMoved(next);
    top+=`<div class="next-up"><div class="next-who"><p class="next-name"><span>${mv?'Send the change to':'Next:'}</span> ${esc(next.name)}</p><p class="next-meta"><b>${esc(NameOf(t))}</b>${mv?` (was ${next.sentTable?`Table ${next.sentTable}`:'your table'})`:''} · ${esc(next.phone)}</p></div>
      <div class="next-acts"><button type="button" class="button ${mv?'is-change':'is-whatsapp'}" data-act="send" data-kind="${mv?'change':'table'}" data-guest="${next.id}">${icon('i-send')}<span>${mv?'Send the change':'Send on WhatsApp'}</span></button><button type="button" class="text-button" data-act="preview-message" data-guest="${next.id}">See the message first</button></div></div>
      <p class="help">WhatsApp opens on their chat with the message written. Press send there, come back, and the next guest is here.</p>`;
  }
  $('#send-top').innerHTML=top;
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
async function previewMessage(id){
  const g=(id!=null&&guest(id))||G.find(x=>x.table&&x.phone&&(!x.sentAt||isMoved(x)))||G.find(x=>x.table);
  if(!g){toast('Seat someone first, and their message can be shown here.',false);return;}
  try{
    const answer=await fetch(`${urlFor(URLS.message,g.id)}${isMoved(g)?'?kind=change':''}`,{credentials:'same-origin',headers:{Accept:'application/json'}});
    if(!answer.ok)throw new Error(answer.status);
    const {text,phone}=await answer.json();
    openModal(`<div class="modal-head"><h3>The message for ${esc(g.name)}</h3><button type="button" class="button is-quiet is-small" data-act="modal-close">Close</button></div>
      <p class="help">Send opens WhatsApp on a chat with ${esc(phone||'them')}, with this already written. Each guest’s has their own name, table and link.</p>
      <div class="wa-preview"><div class="bubble">${esc(text).replace(/(https?:\/\/\S+)/g,'<span class="lnk">$1</span>')}</div></div>`);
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
// The hall map as a picture file, drawn with its own colours and type so it reads anywhere.
const PLAN_STYLE=`.p-room{fill:#fffcf5;stroke:#cab991;stroke-width:2}.p-inner{fill:none;stroke:#e6dbc4}.p-stage{fill:#f2eadb;stroke:#cab991;stroke-width:1.5}.p-dance{stroke:#cab991;stroke-width:1.2}.pq-a{fill:#f6eee0}.pq-b{fill:#efe4cf}.p-gap{fill:#fffcf5}.p-door{fill:none;stroke:#cab991;stroke-width:1.5;stroke-dasharray:3 4}.f-hit{fill:none}.gp-label{font:600 26px Arial,sans-serif;letter-spacing:3px;fill:#8a765a;text-anchor:middle}.gp-tbl .disc{fill:#fffcf5;stroke:#ac8b51;stroke-width:2.5}.gp-tbl .num{font:400 38px Georgia,serif;fill:#4a3a24;text-anchor:middle}.gp-bar{fill:#fffcf5;stroke:#ac8b51;stroke-width:3}.gp-names{font:400 26px Georgia,serif;fill:#796035;text-anchor:middle}.gp-tip{display:none}`;
async function planPicture(){
  const room={size:ui.s,tables:T.filter(t=>t.x!=null).map(t=>({key:t.id,n:t.n,seats:t.seats,shape:t.shape,x:t.x,y:t.y,rot:t.rot,couple:t.couple})),items:R.map(f=>({key:f.id,kind:f.kind,x:f.x,y:f.y,k:f.k,rot:f.rot}))};
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1040" width="1800" height="2080"><style>${PLAN_STYLE}</style><rect width="900" height="1040" fill="#ffffff"/>${M.plan(room,{lang:'en',pid:'png'})}</svg>`;
  const img=new Image();
  img.onload=()=>{
    const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=2080;
    canvas.getContext('2d').drawImage(img,0,0,1800,2080);
    canvas.toBlob(blob=>{
      if(!blob){toast('The picture couldn’t be made on this device. Try on a computer instead.',false);return;}
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='centrium-ballroom-hall-map.png';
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
    if(ui.selected&&!tableOf(ui.selected))ui.selected=null;
    if(ui.editing&&!tableOf(ui.editing))ui.editing=null;
    ui.confirm=null;renderAll();persist();
    toast(`${plural(n,'table','tables')} now.${sitting.length?` ${plural(sitting.length,'invitation','invitations')} went back to Still to seat.`:''}`);
    return;
  }
  // New round tables take the lowest free numbers and the usual chairs. They go on the map only if the
  // couple put them there.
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
  $('#tab-hall').hidden=!S.mapOn;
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
function renderAll(){steady(()=>{renderTabs();renderNotes();renderStatus();renderSetup();renderList();renderHint();renderChart();renderPicked();renderSend();renderPlan();renderPanel();});}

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
function addFeature(kind){
  snapshot();
  const f={id:newKey('f'),kind,x:0,y:0,k:1,rot:0};R.push(f);
  const ok=placeFree(f,featBox,PREFER[kind]);
  ui.selFeat=f.id;ui.selected=null;ui.confirm=null;renderAll();persist();
  toast(`${FEAT[kind].name} added${ok?'':' in the middle of the hall: drag it into place'}.`);
}
// The couple's own table, back on the chart (not on the map: that is the couple's to do, if they use one).
function addCouple(){T.push({id:'couple',n:0,seats:2,shape:'round',rot:0,x:null,y:null,couple:true});}
// A table onto the map where it fits: your own table in front of the stage, a round table in the rows.
function placeOnMap(t){
  if(t.couple)return placeFree(t,tableBox,[[450,200],[450,260],[450,140]]);
  if(t.shape==='long')return placeFree(t,tableBox,[]);
  if(placeRound(t))return true;
  t.x=450;t.y=520;return false;
}
const tableFrom=el=>tableOf(el.dataset.table||ui.selected);
const ACT={
  view:el=>{
    ui.view=el.dataset.view;ui.picked=null;ui.editing=null;ui.confirm=null;ui.selected=null;ui.selFeat=null;ui.clearing=false;ui.mapAsk=false;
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
    ui.picked=null;ui.editing=null;ui.confirm=null;ui.selected=null;ui.pending=null;ui.showAll=false;
    renderAll();persist();
    toast(all?'Started again: no tables yet, and everyone is under Still to seat.':'Everyone is back under Still to seat. The tables are as they were.');
  },
  'show-all':()=>{ui.showAll=true;steady(renderList);},
  'edit-table':el=>{const id=el.dataset.table;ui.editing=ui.editing===id?null:id;ui.confirm=null;steady(renderChart);},
  close:()=>{ui.selected=null;ui.selFeat=null;ui.confirm=null;renderAll();},
  seats:el=>{const t=tableFrom(el);if(!t)return;const v=clamp(t.seats+(+el.dataset.d),t.couple?2:1,t.couple?12:t.shape==='long'?30:16);if(v===t.seats)return;snapshot();t.seats=v;renderAll();persist();},
  unseat:el=>unseat(+el.dataset.guest),
  'seat-here':el=>{const id=ui.picked;if(id!=null)seat(id,el.dataset.table);},
  'remove-table':el=>{ui.confirm=el.dataset.table||ui.selected;renderAll();},
  'remove-no':()=>{ui.confirm=null;renderAll();},
  'remove-yes':el=>{
    const t=tableOf(el.dataset.table||ui.confirm);if(!t)return;
    const had=at(t);
    snapshot();had.forEach(g=>{g.table=null;});T=T.filter(x=>x.id!==t.id);
    ui.selected=null;ui.editing=null;ui.confirm=null;renderAll();persist();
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
  // The map: a table goes on only when it is put there, and comes off without leaving the seating chart.
  place:el=>{
    const t=tableOf(el.dataset.table);if(!t||t.x!=null)return;
    snapshot();const ok=placeOnMap(t);
    ui.selected=t.id;ui.selFeat=null;ui.confirm=null;renderAll();persist();
    toast(`${esc(NameOf(t))} is on the map${ok?'':', in the middle'}. Drag it to where it stands in the hall.`);
  },
  unplace:()=>{
    const t=tableOf(ui.selected);if(!t||t.x==null)return;
    snapshot();t.x=null;t.y=null;t.rot=0;
    ui.selected=null;ui.confirm=null;renderAll();persist();
    toast(`${esc(NameOf(t))} is off the map. Who sits there hasn’t changed.`);
  },
  'add-feat':el=>addFeature(el.dataset.kind),
  'arrange-rows':()=>{
    if(!roundTables().length){toast('There are no round tables yet. Set them out on Seat guests first.',false);return;}
    snapshot();const ok=arrangeRound();renderAll();persist();
    toast(ok?'Every round table is on the map, in rows around everything else.':'There isn’t room for all the round tables. Make the stage or dance floor smaller, or use fewer tables.');
  },
  'clear-room':()=>{ui.clearing=true;renderPlan();},
  'clear-no':()=>{ui.clearing=false;renderPlan();},
  'clear-yes':()=>{
    snapshot();R=[];T.forEach(t=>{t.x=null;t.y=null;t.rot=0;});
    ui.selected=null;ui.selFeat=null;ui.confirm=null;ui.clearing=false;renderAll();persist();
    toast('The map is empty again. Who sits where hasn’t changed.');
  },
  'feat-size':el=>{const f=featOf(ui.selFeat);if(!f)return;const k=clamp(Math.round(((f.k||1)+(+el.dataset.d)*0.1)*10)/10,0.6,1.6);if(k===f.k)return;snapshot();f.k=k;renderAll();persist();},
  turn:()=>{
    const f=ui.selFeat?featOf(ui.selFeat):null,t=ui.selected?tableOf(ui.selected):null;
    if(f&&FEAT[f.kind].turn){snapshot();f.rot=f.rot?0:90;renderAll();persist();}
    else if(t&&t.shape==='long'){snapshot();t.rot=t.rot?0:90;renderAll();persist();}
  },
  'map-on':()=>{ui.mapAsk=true;renderPlan();},
  'map-no':()=>{ui.mapAsk=false;renderPlan();},
  'map-yes':()=>{ui.mapAsk=false;saveSettings({map:true});toast('Guests will see the map of the hall, with their own table in gold.',false);},
  'map-off':()=>{ui.mapAsk=false;saveSettings({map:false});toast('The map is hidden from guests. They still get their table number.',false);},
  'bg-sample':()=>{ui.bg=samplePlan();ui.bgSample=true;renderAll();toast('A made-up hotel plan is behind the hall, only on this screen. Drag your pieces on top of it.',false);},
  'bg-fade':el=>saveSettings({fade:clamp(Math.round(((S.fade||0.35)+(+el.dataset.d)*0.1)*100)/100,0.1,0.8)}),
  'bg-remove':()=>{
    if(ui.bgSample){ui.bg=null;ui.bgSample=false;renderPlan();return;}
    sendFloor(null);
  },
  'feat-remove':()=>{const f=featOf(ui.selFeat);if(!f)return;snapshot();R=R.filter(x=>x!==f);ui.selFeat=null;renderAll();persist();toast(`${FEAT[f.kind].name} removed.`);},
  settings:()=>openSettings(),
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

let drag=null,building=false,justDragged=false;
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
  if(e.target.closest('#floor')&&!e.target.closest('[data-item],[data-table]')&&(ui.selected||ui.selFeat)){ui.selected=null;ui.selFeat=null;ui.confirm=null;renderAll();}
});
$('#floor').addEventListener('keydown',e=>{
  const el=e.target.closest('[data-table],[data-item]');if(!el)return;
  const kind=el.dataset.table?'table':'item',id=el.dataset.table||el.dataset.item;
  if(e.key.startsWith('Arrow')){
    e.preventDefault();
    const o=kind==='table'?tableOf(id):featOf(id),d=e.shiftKey?40:10;
    snapshot();
    o.x=clamp(o.x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),ROOM.x0,ROOM.x1);
    o.y=clamp(o.y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0),ROOM.y0,ROOM.y1);
    if(o.kind==='entrance')snapEntrance(o);
    ui.refocus=[kind,id];renderAll();persist();return;
  }
  if(e.key!=='Enter'&&e.key!==' ')return;
  e.preventDefault();ui.refocus=[kind,id];select(kind,id);
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!$('#modal').hidden){closeModal();return;}
  if(ui.picked!=null){ui.picked=null;renderAll();return;}
  if(ui.editing){ui.editing=null;ui.confirm=null;steady(renderChart);return;}
  if(ui.setup&&guestTables().length){ui.setup=false;ui.pending=null;renderStatus();renderSetup();return;}
  if(ui.selected||ui.selFeat){ui.selected=null;ui.selFeat=null;ui.confirm=null;renderAll();}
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

/* The hall map: press and drag anything to move it; a press without moving picks it. */
function svgPoint(svg,e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());}
$('#floor').addEventListener('pointerdown',e=>{
  if(e.button>0)return;
  const el=e.target.closest('[data-table],[data-item]');if(!el)return;
  e.preventDefault();
  const kind=el.dataset.table?'table':'item',id=el.dataset.table||el.dataset.item,o=kind==='table'?tableOf(id):featOf(id);
  if(!o)return;
  const svg=$('#floor'),p0=svgPoint(svg,e),off={x:o.x-p0.x,y:o.y-p0.y},start={x:o.x,y:o.y};let moved=false;
  building=true;
  el.setPointerCapture(e.pointerId);
  const move=ev=>{
    const p=svgPoint(svg,ev),nx=p.x+off.x,ny=p.y+off.y;
    if(!moved){if(Math.hypot(nx-start.x,ny-start.y)<5)return;moved=true;snapshot();el.classList.add('is-moving');}
    o.x=Math.round(clamp(nx,ROOM.x0,ROOM.x1));o.y=Math.round(clamp(ny,ROOM.y0,ROOM.y1));
    el.setAttribute('transform',`translate(${o.x} ${o.y})`);
  };
  const up=()=>{
    el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);
    building=false;
    if(!moved){select(kind,id);return;}
    // Dropped: tidy to the grid, the entrance onto its wall, and keep it picked without jumping the page.
    o.x=Math.round(o.x/10)*10;o.y=Math.round(o.y/10)*10;if(o.kind==='entrance')snapEntrance(o);
    justDragged=true;setTimeout(()=>{justDragged=false;},0);
    if(kind==='item'){ui.selFeat=id;ui.selected=null;}else{ui.selected=id;ui.selFeat=null;}
    ui.confirm=null;renderAll();persist();
  };
  el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
});
// On a touch screen a finger on the empty floor still scrolls the page; one on a piece moves the piece.
$('#floor').addEventListener('touchmove',e=>{if(building)e.preventDefault();},{passive:false});

$('#q').addEventListener('input',e=>{ui.q=e.target.value.trim().toLowerCase();ui.editing=null;steady(()=>{renderList();renderHint();renderChart();});});
// The hotel's plan: a photo or screenshot, made smaller on this device, then kept with the plan so the
// other phone sees it too.
async function sendFloor(picture){
  try{
    const answer=await call(URLS.floor,{picture});
    if(!answer.ok)throw new Error(answer.status);
    const st=await answer.json();S=st.settings;
    if(picture){ui.bg=picture;ui.bgSample=false;ui.floorV=S.floor;}else{ui.bg=null;ui.floorV=0;}
    renderPlan();
    toast(picture?'The hotel’s plan is behind the hall. Drag your pieces on top of theirs.':'The hotel’s plan is taken away.',false);
  }catch(error){
    if(signedOut)signedOutNow();else toast('The plan couldn’t be saved just now. Please try again in a moment.',false);
  }
}
$('#bg-file').addEventListener('change',e=>{
  const input=e.target,file=input.files&&input.files[0];
  if(!file)return;
  input.value='';
  if(!/^image\//.test(file.type)){toast('Please choose a photo or a screenshot of the plan. For a PDF, take a screenshot of it first.',false);return;}
  const img=new Image(),url=URL.createObjectURL(file);
  img.onload=()=>{
    // Made smaller here first: a phone's photo is many megabytes, and the server keeps no more than about 2.
    const draw=(side,quality)=>{
      const longest=Math.max(img.naturalWidth,img.naturalHeight)||1,scale=Math.min(1,side/longest);
      const canvas=document.createElement('canvas');canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale);
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/jpeg',quality);
    };
    let picture=draw(1800,0.82);
    if(picture.length>2200000)picture=draw(1800,0.6);
    if(picture.length>2200000)picture=draw(1200,0.6);
    URL.revokeObjectURL(url);
    sendFloor(picture);
  };
  img.onerror=()=>{URL.revokeObjectURL(url);toast('That picture couldn’t be opened. Try a screenshot of it instead.',false);};
  img.src=url;
});
$('#build-bg').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest('.file-btn')){e.preventDefault();$('#bg-file').click();}});
$('#n-tables').addEventListener('change',e=>setTableCount(e.target.value));
$('#n-seats').addEventListener('change',e=>setPerTable(e.target.value));
['#n-tables','#n-seats'].forEach(q=>$(q).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}}));
// Settings, in the box that opens over the page.
$('#modal').addEventListener('change',e=>{
  const el=e.target;
  if(el.id==='set-reveal'){if(el.value)saveSettings({reveal:el.value});}
  else if(el.id==='set-mates')saveSettings({mates:el.checked});
  else if(el.id==='set-map')setMap(el.checked);
});

/* ---------- Start ---------- */
// What stays in view while scrolling sits just under the menu bar, whatever height the bar has.
const barHeight=()=>{const bar=$('.bar');if(bar)document.documentElement.style.setProperty('--bar-h',bar.offsetHeight+'px');};
barHeight();addEventListener('resize',barHeight);
// Turning a phone, or narrowing a window past a phone's width, swaps the two ways of picking a table.
if(PHONE.addEventListener)PHONE.addEventListener('change',()=>renderAll());else if(PHONE.addListener)PHONE.addListener(()=>renderAll());
load(boot.state);
// A link to the Hall map while the map is off opens the seating chart, under the seating chart's address.
if(ui.view==='seat'&&/hall\/$/.test(location.pathname))history.replaceState(null,'',location.pathname.replace(/hall\/$/,''));
// The first visit starts with the two of you, side by side, always together.
if(version===0&&!T.length&&!R.length){addCouple();persist();}
// Until there are tables, the box that sets them out is open.
ui.setup=!guestTables().length;
renderAll();
showSave(version?'saved':'');
})();
