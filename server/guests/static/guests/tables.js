// The Tables page (couple/tables.html): seating everyone who said yes, building the room, and sending each
// guest their table number on the wedding morning.
//
// The plan lives here while the page is open: every change shows at once and is then sent to the server
// as the whole plan (persist). Each save carries the version it was made on; if the other phone saved
// first, the server turns it back and this page loads the newer plan instead, so nobody's change is
// quietly undone. Every 15 seconds the page asks whether anything changed (new replies, the other phone),
// and pauses while something is being dragged. The room is drawn by /table-map.js, the same drawing a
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
const boot=JSON.parse(bootEl.textContent),URLS=boot.urls,CSRF=root.dataset.csrf;
const NEW_SINCE=boot.newSince?Date.parse(boot.newSince):null;
const MAX_TABLES=100;
const urlFor=(pattern,id)=>pattern.replace('/0/',`/${id}/`);

/* ---------- What the page holds ---------- */
let G=[],T=[],R=[],S={},WAITING={invitations:0,seats:0},NOTES=[];
let version=0,stamp='';
const ui={selected:null,selFeat:null,picked:null,dragId:null,confirm:null,pending:null,clearing:false,side:'',q:'',
  view:boot.view==='send'?'send':'seat',mode:'seat',sendFilter:'all',undo:null,refocus:null,s:154,per:10,
  mapAsk:false,bg:null,bgSample:false,floorV:0,hidden:new Set(),dl:false};
const guest=id=>G.find(g=>g.id===id);
const tableOf=id=>T.find(t=>t.id===id);
const featOf=id=>R.find(f=>f.id===id);
const guestTables=()=>T.filter(t=>!t.couple).sort((a,b)=>a.n-b.n);
const roundTables=()=>guestTables().filter(t=>t.shape==='round');
const coming=()=>G;
const at=t=>G.filter(g=>g.table===t.id);
const used=t=>at(t).reduce((a,g)=>a+g.people,0);
const cap=t=>t.couple?t.seats-2:t.seats;
const free=t=>cap(t)-used(t);
const tlabel=t=>t.couple?'your table':`Table ${t.n}`;
const people=list=>list.reduce((a,g)=>a+g.people,0);
const nextNumber=()=>{const taken=new Set(guestTables().map(t=>t.n));let n=1;while(taken.has(n))n++;return n;};
// A new piece's name: short, unique, and safe in an address.
const newKey=p=>p+Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);
const geo=()=>M.geo(ui.s);

function load(st){
  version=st.version;if(st.stamp)stamp=st.stamp;
  ui.s=st.size||154;ui.per=st.per||10;
  T=st.tables.map(t=>({id:t.key,n:t.n,seats:t.seats,shape:t.shape,x:t.x,y:t.y,rot:t.rot||0,couple:!!t.couple}));
  R=st.items.map(f=>({id:f.key,kind:f.kind,x:f.x,y:f.y,k:f.k||1,rot:f.rot||0}));
  G=st.guests.map(g=>({...g,isNew:!g.table&&NEW_SINCE!==null&&!!g.repliedAt&&Date.parse(g.repliedAt)>NEW_SINCE}));
  S=st.settings;WAITING=st.waiting;NOTES=st.notes;
  if(ui.selected&&!tableOf(ui.selected))ui.selected=null;
  if(ui.selFeat&&!featOf(ui.selFeat))ui.selFeat=null;
  if(ui.picked&&!guest(ui.picked))ui.picked=null;
  if(ui.confirm&&!tableOf(ui.confirm))ui.confirm=null;
  floorPicture();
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
  saveState.textContent={saving:'Saving…',saved:'Saved',offline:'Not saved yet: no connection. Trying again…',out:'Signed out: changes are not being saved'}[how]||'';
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
  Object.assign(S,change);renderAll();
  try{
    const answer=await call(URLS.settings,change);
    if(!answer.ok)throw new Error(answer.status);
    const st=await answer.json();S=st.settings;renderAll();
  }catch(error){
    if(signedOut)signedOutNow();else toast('That setting couldn’t be saved. Please try again in a moment.',false);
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

/* ---------- The room: a plain floor. Everything on it is put there with the buttons, and can be
   dragged, resized, turned or removed. ---------- */
// Where each piece usually goes: the stage and Poruwa at the head of the room, your own table just in
// front of it, the dance floor below that, the entrance on the far wall.
const PREFER={stage:[[450,71,0]],dance:[[450,345,0]],bar:[[836,560,90],[64,560,90]],entrance:[[450,998,0],[42,520,90],[858,520,270],[450,42,180]]};
const grow=(b,m)=>({x0:b.x0-m,y0:b.y0-m,x1:b.x1+m,y1:b.y1+m});
const overlap=(a,b)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1;
function tableBox(t){
  if(t.couple)return {x0:t.x-152,y0:t.y-56,x1:t.x+152,y1:t.y+52};
  if(t.shape==='long'){const L=longGeo(t,used(t));return boxAt(t.x,t.y,L.w+(t.rot?40:10),L.h+(t.rot?10:40));}
  return boxAt(t.x,t.y,ui.s,ui.s);
}
// Everything a round table must keep clear of when tables are set out: the room's features, your table and long tables.
const fixedBoxes=()=>[...R.map(featBox),...T.filter(t=>t.couple||t.shape==='long').map(tableBox)].map(b=>grow(b,10));
function cells(s,boxes){
  const W=ROOM.x1-ROOM.x0,H=ROOM.y1-ROOM.y0,cols=Math.floor(W/s),rows=Math.floor(H/s),x0=ROOM.x0+(W-cols*s)/2,y0=ROOM.y0+(H-rows*s)/2,out=[];
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const x=x0+c*s+s/2,y=y0+r*s+s/2;
    if(!boxes.some(o=>overlap(boxAt(x,y,s,s),o)))out.push([Math.round(x),Math.round(y)]);
  }
  return out;
}
// Round tables in rows, front to back, as large as the room allows around everything else.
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
// The entrance sits on the nearest wall and opens into the room.
function snapEntrance(f){
  const d=[ROOM.y1-f.y,f.x-ROOM.x0,f.y-ROOM.y0,ROOM.x1-f.x],k=d.indexOf(Math.min(...d));
  f.rot=k*90;
  if(k===0){f.y=WALL.y1-26;f.x=clamp(f.x,WALL.x0+72,WALL.x1-72);}
  else if(k===1){f.x=WALL.x0+26;f.y=clamp(f.y,WALL.y0+72,WALL.y1-72);}
  else if(k===2){f.y=WALL.y0+26;f.x=clamp(f.x,WALL.x0+72,WALL.x1-72);}
  else{f.x=WALL.x1-26;f.y=clamp(f.y,WALL.y0+72,WALL.y1-72);}
}
// While building: which pieces sit on top of each other, by their drawn shapes (round tables as circles).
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

/* Seat everyone: biggest parties first. A party joins a table its own side has started if it fits
   (snuggest fit first), else opens the next empty table, front first. A party never splits, and the
   couple's table is only ever filled by hand. */
function autoSeat(list){
  const placed=[],left=[];
  [...list].sort((a,b)=>b.people-a.people||a.name.localeCompare(b.name)).forEach(g=>{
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
  ui.pending=null;ui.confirm=null;ui.clearing=false;
  renderAll();persist();toast('Put back as it was.',false);
}

/* ---------- Drawing the room ---------- */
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
function fillsOf(t){const f=[];at(t).forEach(g=>{for(let k=0;k<g.people;k++)f.push(g.side);});return f;}
function targetClass(t){
  const id=ui.picked||ui.dragId;if(!id)return '';
  const g=guest(id);if(!g||g.table===t.id)return '';
  return free(t)>=g.people?' is-target':' is-tight';
}
function tableSVG(t){
  const u=used(t),c=cap(t),fills=fillsOf(t),building=ui.mode==='arrange';
  const tab=` tabindex="0" role="button"`,clash=CLASH.has(t.id)?' is-clash':'';
  if(t.couple){
    const n=Math.max(c,fills.length),seats=[];
    for(let k=0;k<n;k++){const x=(k%2?1:-1)*(56+Math.floor(k/2)*36);seats.push(`<circle class="seat ${fills[k]?'is-'+fills[k]:'is-free'}${k>=c?' is-extra':''}" cx="${x}" cy="-34" r="8"/>`);}
    const cls=`tbl couple${ui.selected===t.id?' is-selected':''}${u>c?' is-over':''}${building?'':targetClass(t)}${clash}`;
    return `<g class="${cls}" data-table="${esc(t.id)}" transform="translate(${t.x} ${t.y})"${tab} aria-label="Naveen and Dulanjani's table, always together${c?`, ${u} of ${c} extra seats taken`:''}">
      <rect class="halo" x="-152" y="-58" width="304" height="110" rx="32"/>
      <circle class="seat is-couple" cx="-17" cy="-34" r="9"/><circle class="seat is-couple" cx="17" cy="-34" r="9"/>${seats.join('')}
      <rect class="disc bar-t" x="-130" y="-20" width="260" height="42" rx="21"/>
      <text class="names" y="8">Naveen &amp; Dulanjani</text><text class="lock" y="45">ALWAYS TOGETHER</text></g>`;
  }
  const cls=`tbl${t.shape==='long'?' long':''}${ui.selected===t.id?' is-selected':''}${u>c?' is-over':u===c?' is-full':''}${building?'':targetClass(t)}${clash}`;
  const aria=` aria-label="${t.shape==='long'?'Long table':'Table'} ${t.n}, ${u} of ${c} seats taken${u>c?', too full':''}"`;
  if(t.shape==='long'){
    const L=longGeo(t,u),seats=[];
    for(let k=0;k<L.total;k++){
      const top=k<L.per,i=top?k:k-L.per,along=-L.len/2+19+24*i,across=(top?-1:1)*(L.dep/2+11);
      const [x,y]=t.rot?[across,along]:[along,across];
      seats.push(`<circle class="seat ${fills[k]?'is-'+fills[k]:'is-free'}${k>=c?' is-extra':''}" cx="${x}" cy="${y}" r="7"/>`);
    }
    return `<g class="${cls}" data-table="${esc(t.id)}" transform="translate(${t.x} ${t.y})"${tab}${aria}><rect class="halo" x="${-L.w/2-26}" y="${-L.h/2-26}" width="${L.w+52}" height="${L.h+52}" rx="20"/>${seats.join('')}<rect class="disc" x="${-L.w/2}" y="${-L.h/2}" width="${L.w}" height="${L.h}" rx="8"/><text class="num" y="7" style="font-size:20px">${t.n}</text></g>`;
  }
  const m=geo(),total=Math.max(c,u),seats=[],roomy=m.r>=34;
  for(let k=0;k<total;k++){const a=-Math.PI/2+k*2*Math.PI/total;
    seats.push(`<circle class="seat ${fills[k]?'is-'+fills[k]:'is-free'}${k>=c?' is-extra':''}" cx="${(Math.cos(a)*m.ring).toFixed(1)}" cy="${(Math.sin(a)*m.ring).toFixed(1)}" r="${m.dot.toFixed(1)}"/>`);}
  // Small tables (many of them) show just the number; the seat dots still show how full they are.
  return `<g class="${cls}" data-table="${esc(t.id)}" transform="translate(${t.x} ${t.y})"${tab}${aria}>
    <circle class="halo" r="${(m.ring+m.dot+10).toFixed(1)}"/>${seats.join('')}<circle class="disc" r="${m.r.toFixed(1)}"/><text class="num" y="${(roomy?m.num*0.12:m.num*0.36).toFixed(1)}" style="font-size:${m.num.toFixed(1)}px">${t.n}</text>${roomy?`<text class="cnt" y="${(m.r*0.58).toFixed(1)}" style="font-size:${m.cnt.toFixed(1)}px">${u}/${c}</text>`:''}</g>`;
}
function emptySVG(){
  if(R.length||T.length)return '';
  const building=ui.mode==='arrange';
  return `<text class="p-empty-title" x="450" y="490">${building?'A plain room':'Nothing in the room yet'}</text><text class="p-empty-text" x="450" y="532">${building?'Add your own table first, then the rest, with the buttons above.':'Choose how many tables above, or press Build the room.'}</text>`;
}
function renderPlan(){
  const svg=$('#floor'),building=ui.mode==='arrange';
  svg.classList.toggle('p-arranging',building);
  $('.plan-wrap').classList.toggle('is-dense',guestTables().length>24);
  CLASH=building?clashes():new Set();
  svg.innerHTML=M.roomSVG('plan',{building,bg:ui.bg,fade:S.fade||0.35})
    +R.map(f=>M.featureSVG(f,{pid:'plan',building,selected:building&&ui.selFeat===f.id,clash:CLASH.has(f.id)})).join('')
    +T.filter(t=>t.x!=null).map(tableSVG).join('')+emptySVG();
  $$('[data-act="mode"]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===ui.mode));
  $('#build').hidden=!building;
  const hasCouple=!!T.find(t=>t.couple),ac=$('#add-couple');ac.disabled=hasCouple;ac.querySelector('span').textContent=hasCouple?'Your table is in':'Your table';
  const c=$('#clear-confirm');
  if(ui.clearing){c.innerHTML=`<p>Start from a plain canvas? Everything in the room goes, and everyone goes back to Still to seat. Undo brings it all back.</p><div><button type="button" class="button is-danger is-small" data-act="clear-yes">Clear the room</button><button type="button" class="button is-quiet is-small" data-act="clear-no">Keep it</button></div>`;c.hidden=false;}
  else c.hidden=true;
  const hint=$('#r-hint');hint.classList.toggle('is-arranging',building);
  hint.textContent=building
    ?(CLASH.size?'Some pieces are on top of each other, shown in red. Drag them apart, or press Set out round tables in rows.':'Drag anything to where it is in the hall. Tap it to resize, turn or remove it.')
    :ui.picked?'Now tap a table with room.':'Drag a guest onto a table, or tap a guest and then a table.';
  hint.classList.toggle('is-clash',building&&CLASH.size>0);
  // Whether guests see this map: hidden until the couple say the room matches the hall.
  const ms=$('#map-strip');ms.className='map-strip '+(S.map?'is-on':'is-off');
  ms.innerHTML=S.map
    ?`<svg class="icon" aria-hidden="true"><use href="#i-eye"/></svg><p><b>Guests see this map</b>, with their own table in gold. Hide it if the hall changes and the room here can't be put right in time.</p><button type="button" class="button is-quiet is-small" data-act="map-off">Hide it from guests</button>`
    :ui.mapAsk
      ?`<svg class="icon" aria-hidden="true"><use href="#i-eye-off"/></svg><p><b>Does this room match the hall?</b> Check it against the hotel's plan, or against the hall once it's set up.</p><span class="strip-acts"><button type="button" class="button is-small" data-act="map-yes">Yes, show guests the map</button><button type="button" class="button is-quiet is-small" data-act="map-no">Not yet</button></span>`
      :`<svg class="icon" aria-hidden="true"><use href="#i-eye-off"/></svg><p><b>Guests don't see this map yet.</b> They get their table number, and the number stands, the seating board and the hotel staff show them the way. Once this room matches the hall, show it to them.</p><button type="button" class="button is-quiet is-small" data-act="map-on">Show guests the map</button>`;
  // The hotel's own plan, to trace over.
  $('#build-bg').innerHTML=ui.bg
    ?`<p class="build-title">The hotel's floor plan</p><div class="build-bg-row"><span>${ui.bgSample?'A made-up sample plan is behind the room, only on this screen.':'It’s behind the room now. Drag your pieces on top of theirs.'}</span><button type="button" class="text-button" data-act="bg-fade" data-d="-1">Fainter</button><button type="button" class="text-button" data-act="bg-fade" data-d="1">Stronger</button><button type="button" class="text-button is-danger" data-act="bg-remove">Take it away</button></div>`
    :`<p class="build-title">The hotel's floor plan</p><div class="build-bg-row"><label class="button is-quiet is-small file-btn" for="bg-file" role="button" tabindex="0"><svg class="icon" aria-hidden="true"><use href="#i-upload"/></svg><span>Put the hotel's plan behind the room</span></label><button type="button" class="text-button" data-act="bg-sample">Try it with a sample plan</button></div><p class="help">A photo or screenshot of their plan is enough. Drag your tables over theirs, and the map guests see will match the hall.</p>`;
  if(ui.refocus){const [k,id]=ui.refocus,el=svg.querySelector(k==='item'?`[data-item="${id}"]`:`[data-table="${id}"]`);el&&el.focus({preventScroll:true});ui.refocus=null;}
}
function flash(tid){
  if(reduce.matches)return;
  const el=$(`#floor [data-table="${tid}"]`);if(!el)return;
  el.classList.remove('flash');void el.getBoundingClientRect();el.classList.add('flash');
}

/* ---------- The page around the room ---------- */
function renderNotes(){
  const fresh=G.filter(g=>g.isNew&&!g.table),parts=[];
  if(fresh.length&&!ui.hidden.has('new')){
    const names=fresh.slice(0,4).map(g=>`<b>${esc(g.name)}</b>`),more=fresh.length-names.length;
    parts.push(`<div class="tnote is-good"><svg class="icon" aria-hidden="true"><use href="#i-people"/></svg><p>${names.join(', ')}${more?` and ${plural(more,'other','others')}`:''} said yes since you last looked. They’re waiting in Still to seat, marked New.</p><button type="button" class="icon-button" data-act="dismiss" data-note="new" aria-label="Dismiss"><svg class="icon"><use href="#i-x"/></svg></button></div>`);
  }
  NOTES.filter(n=>!ui.hidden.has(n.id)).forEach(n=>parts.push(`<div class="tnote"><svg class="icon" aria-hidden="true"><use href="#i-bell"/></svg><p>${esc(n.text)}</p><button type="button" class="icon-button" data-act="dismiss" data-note="${n.id}" aria-label="Dismiss"><svg class="icon"><use href="#i-x"/></svg></button></div>`));
  $('#notes').innerHTML=parts.join('');
}
function renderSummary(){
  const all=coming(),total=people(all),seated=all.filter(g=>g.table),sp=people(seated),todo=all.filter(g=>!g.table),tp=total-sp;
  const tables=guestTables(),over=T.filter(t=>used(t)>cap(t));
  const spare=T.reduce((a,t)=>a+Math.max(0,cap(t)-used(t)),0),usedTables=T.filter(t=>at(t).length).length;
  const waiting=WAITING.invitations||0;
  $('#summary').innerHTML=`
    <div class="sum-main"><p class="sum-lead"><span class="sum-fig">${total}</span><span>${total===1?'person':'people'} coming</span></p>
      <p class="sum-sub">From ${plural(all.length,'invitation','invitations')}.${waiting?` ${waiting} more ${waiting===1?'hasn’t':'haven’t'} replied yet; they appear here when they say yes.`:' Every invitation has a reply.'}</p></div>
    <div class="sum-side">
      <ul class="sum-tiles">
        <li class="${tp?'':'is-done'}"><b>${sp}</b><span>seated at ${plural(usedTables,'table','tables')}</span></li>
        <li class="${tp?'is-todo':'is-done'}"><b>${tp}</b><span>${tp?`still to seat, from ${plural(todo.length,'invitation','invitations')}`:'still to seat: everyone has a table'}</span></li>
        ${over.length?`<li class="is-over"><b>${over.length}</b><span>${over.length===1?'table is':'tables are'} too full</span></li>`:`<li><b>${spare}</b><span>free ${spare===1?'seat':'seats'} across ${plural(tables.length+(T.some(t=>t.couple&&cap(t)>0)?1:0),'table','tables')}</span></li>`}
      </ul>
      <div class="ttally" aria-hidden="true"><span class="is-seated" style="flex-grow:${sp}"></span><span class="is-todo" style="flex-grow:${tp}"></span><span class="is-free" style="flex-grow:${Math.max(0,spare-tp)}"></span></div>
      <p class="ttally-key"><span><i style="background:var(--coming)"></i>Seated</span><span><i style="background:var(--gold)"></i>Still to seat</span><span><i class="k-free"></i>Seats to spare</span></p>
      ${tp>spare?`<p class="sum-warn">The tables are ${plural(tp-spare,'seat','seats')} short. Add a table, or add seats.</p>`:''}
    </div>`;
}
const sideClass=g=>g.side==='bride'?' is-bride':g.side==='groom'?'':' is-none';
const chip=g=>`<button type="button" class="gchip${sideClass(g)}${ui.picked===g.id?' is-picked':''}" data-guest="${g.id}" aria-pressed="${ui.picked===g.id}"><span class="side-dot" aria-hidden="true"></span><span class="gname">${esc(g.name)}</span>${g.isNew&&!g.table?'<span class="tag-new">New</span>':''}<span class="ppl" title="${plural(g.people,'person','people')}">${g.people}</span></button>`;
function renderList(){
  const all=coming().filter(g=>!g.table),n=people(all);
  $('#w-count').textContent=all.length;
  $('#w-sub').textContent=all.length?`${plural(all.length,'invitation','invitations')} · ${plural(n,'person','people')}`:(G.length?'Everyone has a table':'Nobody has said yes yet');
  $$('[data-act="side"]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===ui.side));
  const ul=$('#w-list');
  if(!all.length){ul.innerHTML=G.length?`<li class="w-done"><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg><p><b>Everyone who said yes has a table.</b> Anyone who says yes from now on appears here.</p></li>`:`<li class="w-done is-plain"><p>Guests appear here the moment they say yes.</p></li>`;return;}
  const q=ui.q,list=all.filter(g=>(!ui.side||g.side===ui.side)&&(!q||g.name.toLowerCase().includes(q)||(g.si||'').includes(q)));
  if(!list.length){ul.innerHTML=`<li class="w-done is-plain"><p>Nobody waiting matches that. Try part of a name.</p></li>`;return;}
  const groups=[['New since you last looked',list.filter(g=>g.isNew)],["Bride's side",list.filter(g=>!g.isNew&&g.side==='bride')],["Groom's side",list.filter(g=>!g.isNew&&g.side==='groom')],['No side set',list.filter(g=>!g.isNew&&g.side!=='bride'&&g.side!=='groom')]];
  ul.innerHTML=groups.filter(([,l])=>l.length).map(([label,l])=>`<li class="w-group">${label}</li>`+l.sort((a,b)=>a.name.localeCompare(b.name)).map(g=>`<li>${chip(g)}</li>`).join('')).join('');
}
function sideOf(t){const s=new Set(at(t).map(g=>g.side));return !s.size?'Nobody here yet':s.size>1?'Both sides':s.has('bride')?"Bride's side":s.has('groom')?"Groom's side":'No side set';}
const HOWTO=`<h3>How seating works</h3>
  <ul class="howto">
    <li><svg class="icon" aria-hidden="true"><use href="#i-move"/></svg><span><b>Drag</b> a guest from Still to seat onto a table. On a phone, tap the guest, then tap the table.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-table"/></svg><span><b>Tap a table</b> to see who's there, move someone, or add a seat.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-wand"/></svg><span><b>Seat everyone for me</b> fills the tables in one go. Families stay together, and guests from the same side share tables.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-eye"/></svg><span><b>The eye</b> beside a guest on a table opens their own invitation, as they'll see it on the day.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-stage"/></svg><span><b>Build the room</b> places your table, the tables, the stage and the rest on a plain canvas.</span></li>
  </ul>
  <p class="help">Every change saves straight away, and the page refreshes itself, so the two of you can work on it at the same time.</p>`;
const BUILD_HOWTO=`<h3>Building the room</h3>
  <ul class="howto">
    <li><svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg><span><b>Tap a button</b> above to add it. It appears in a free spot.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-move"/></svg><span><b>Drag</b> anything to where it is in the hall. The entrance clicks onto the nearest wall.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-table"/></svg><span><b>Tap</b> anything to change it: seats, size, turn it, or remove it.</span></li>
    <li><svg class="icon" aria-hidden="true"><use href="#i-eye"/></svg><span>Once you show guests the map, they see <b>this same room</b> on their phones, with their own table in gold.</span></li>
  </ul>
  <p class="help">Start from a plain canvas any time. Undo puts back the last change.</p>`;
function tablePanel(t,building){
  const here=at(t),u=used(t),c=cap(t),over=u>c,long=t.shape==='long';
  let h=`<div class="p-head">`+(t.couple
    ?`<div class="p-title"><span class="p-num"><svg class="icon" aria-hidden="true"><use href="#i-rings"/></svg></span><div><h3>Naveen &amp; Dulanjani</h3><p class="help">Always together</p></div></div>`
    :`<div class="p-title"><span class="p-num${long?' is-long':''}">${t.n}</span><div><h3>${long?'Long table':'Table'} ${t.n}</h3><p class="help">${sideOf(t)}</p></div></div>`)
    +`<button type="button" class="icon-button" data-act="close" aria-label="Close"><svg class="icon"><use href="#i-x"/></svg></button></div>`;
  if(t.couple)h+=`<p class="help">You two sit side by side here, and this table can't be split. ${building?'Drag it to where it goes. ':''}Add seats if you'd like family or the wedding party with you.</p>`;
  h+=`<p class="p-state${over?' is-over':''}">${t.couple?`${t.seats} seats: the two of you${c?` and ${c} more`:''}`:`${u} of ${c} seats taken`}${t.couple&&!c?'':` · <b>${over?`${u-c} too many`:`${c-u} free`}</b>`}</p>`;
  h+=`<div class="stepper"><span>${t.couple?'Seats at your table':'Seats at this table'}</span><span class="ctrl"><button type="button" data-act="seats" data-d="-1" aria-label="One seat fewer"><svg class="icon"><use href="#i-minus"/></svg></button><output aria-live="polite">${t.seats}</output><button type="button" data-act="seats" data-d="1" aria-label="One more seat"><svg class="icon"><use href="#i-plus"/></svg></button></span></div>`;
  if(building&&long)h+=`<div class="p-acts"><button type="button" class="button is-quiet is-small" data-act="turn"><svg class="icon" aria-hidden="true"><use href="#i-turn"/></svg><span>Turn it</span></button></div>`;
  if(here.length)h+=`<ul class="t-guests">${here.sort((a,b)=>a.name.localeCompare(b.name)).map(g=>`<li>${chip(g)}<a class="icon-button" href="${esc(g.path)}#table" target="_blank" rel="noopener" title="See what they see" aria-label="See what ${esc(g.name)} sees on the day"><svg class="icon"><use href="#i-eye"/></svg></a><button type="button" class="icon-button" data-act="unseat" data-guest="${g.id}" title="Take off this table" aria-label="Take ${esc(g.name)} off this table"><svg class="icon"><use href="#i-x"/></svg></button></li>`).join('')}</ul>${building?'':'<p class="help">To move someone, tap their name, then tap another table.</p>'}`;
  else if(!t.couple||c>0)h+=`<p class="p-empty">${building?'Nobody here yet.':'Nobody here yet. Drag a guest onto this table, or tap a guest and then the table.'}</p>`;
  const what=t.couple?'your table':`${long?'long table':'table'} ${t.n}`;
  if(!t.couple||building)h+=ui.confirm===t.id
    ?`<div class="confirm"><p>Remove ${what}? ${here.length?`${plural(here.length,'invitation goes','invitations go')} back to Still to seat.`:'Nobody is sitting there.'}${t.couple?' You can add it again with Your table.':''}</p><div><button type="button" class="button is-danger is-small" data-act="remove-yes">Remove it</button><button type="button" class="button is-quiet is-small" data-act="remove-no">Keep it</button></div></div>`
    :`<button type="button" class="text-button is-danger" data-act="remove-table"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg>Remove ${what}</button>`;
  return h;
}
function featPanel(f){
  const d=FEAT[f.kind];
  let h=`<div class="p-head"><div class="p-title"><span class="p-num"><svg class="icon" aria-hidden="true"><use href="#${d.icon}"/></svg></span><div><h3>${d.name}</h3><p class="help">${f.kind==='entrance'?'Guests’ dotted line starts here':'Part of the room'}</p></div></div><button type="button" class="icon-button" data-act="close" aria-label="Close"><svg class="icon"><use href="#i-x"/></svg></button></div>`;
  if(f.kind==='entrance')h+=`<p class="help">Drag it to any wall. It turns to face into the room by itself.</p>`;
  if(d.sizes)h+=`<div class="stepper"><span>Size</span><span class="ctrl"><button type="button" data-act="feat-size" data-d="-1" aria-label="Smaller"><svg class="icon"><use href="#i-minus"/></svg></button><output aria-live="polite">${Math.round((f.k||1)*100)}%</output><button type="button" data-act="feat-size" data-d="1" aria-label="Bigger"><svg class="icon"><use href="#i-plus"/></svg></button></span></div>`;
  if(d.turn)h+=`<div class="p-acts"><button type="button" class="button is-quiet is-small" data-act="turn"><svg class="icon" aria-hidden="true"><use href="#i-turn"/></svg><span>Turn it</span></button></div>`;
  h+=`<button type="button" class="text-button is-danger" data-act="feat-remove"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg>Remove the ${d.name.toLowerCase()}</button>`;
  return h;
}
function renderPanel(){
  const p=$('#panel'),building=ui.mode==='arrange',t=ui.selected?tableOf(ui.selected):null,f=building&&ui.selFeat?featOf(ui.selFeat):null;
  p.innerHTML=f?featPanel(f):t?tablePanel(t,building):building?BUILD_HOWTO:HOWTO;
}
function renderPicked(){
  const el=$('#picked');
  if(!ui.picked){el.hidden=true;return;}
  const g=guest(ui.picked);
  el.innerHTML=`<span><b>${esc(g.name)}</b> (${g.people}) · now tap a table with room</span><button type="button" class="text-button" data-act="unpick">Cancel</button>`;
  el.hidden=false;$('#toast').hidden=true;
}
function renderTabs(){
  $$('.tabs [data-view]').forEach(b=>b.setAttribute('aria-selected',b.dataset.view===ui.view));
  $('#view-seat').hidden=ui.view!=='seat';$('#view-send').hidden=ui.view!=='send';
  $('#send-count').textContent=G.filter(g=>g.table&&g.phone&&(!g.sentAt||isMoved(g))).length;
}

/* ---------- Send table numbers ---------- */
const isMoved=g=>{const t=g.table&&tableOf(g.table);return !!(g.sentAt&&t&&g.sentTable!==t.n);};
const tableNo=g=>{const t=g.table&&tableOf(g.table);return t?t.n:999;};
const sentWhen=iso=>{
  const d=new Date(iso),today=new Date();
  const time=d.toLocaleTimeString('en-GB',{hour:'numeric',minute:'2-digit',hour12:true}).replace(' ',' ');
  return d.toDateString()===today.toDateString()?time:`${d.toLocaleDateString('en-GB',{day:'numeric',month:'short'})}, ${time}`;
};
function renderReveal(){
  const sel=$('#reveal'),opts=boot.reveals.map(r=>`<option value="${r.key}"${r.key===S.reveal?' selected':''}>From ${esc(r.words.replace(/^(\S+ \S+) on (.*)$/,'$2, $1'))}</option>`);
  if(!S.reveal)opts.push(`<option value="" selected>From ${esc(S.revealWords.replace(/^(\S+ \S+) on (.*)$/,'$2, $1'))}</option>`);
  if(document.activeElement!==sel)sel.innerHTML=opts.join('');
  $('#reveal-note').textContent=S.revealed
    ?'Guests can see their table on their link now.'
    :'Until then, their invitation looks exactly as it does today. To check what one guest will see, tap their table, then the eye beside their name.';
  const mates=$('#mates');if(document.activeElement!==mates)mates.checked=!!S.mates;
}
function renderSend(){
  renderReveal();
  const all=coming(),ready=all.filter(g=>g.table&&g.phone),sent=ready.filter(g=>g.sentAt&&!isMoved(g)).length,left=ready.length-sent;
  $('#progress').innerHTML=`<div class="progress-top"><p><b>${sent}</b> of ${ready.length} sent</p><p class="help">${left?`${left} to go, about ${Math.max(1,Math.round(left*12/60))} minutes`:ready.length?'Everyone with a number has their table':'Nobody is seated yet'}</p></div><div class="bar-track"><div class="bar-fill" style="width:${ready.length?sent/ready.length*100:0}%"></div></div>${S.revealed?'':`<p class="help">Sent before ${esc(S.revealWords)}, the message still has their table number, and their link shows it from then.</p>`}`;
  const F={all:()=>true,bride:g=>g.side==='bride',groom:g=>g.side==='groom',moved:isMoved,unseated:g=>!g.table,nophone:g=>!g.phone};
  const tabs=[['all','Everyone'],['bride',"Bride's side"],['groom',"Groom's side"],['moved','Moved since sent'],['unseated','Not seated yet'],['nophone','No WhatsApp number']];
  $('#send-tabs').innerHTML=tabs.map(([k,l])=>`<button type="button" class="chip-tab" data-act="send-filter" data-f="${k}" aria-pressed="${ui.sendFilter===k}">${l}<span class="count">${all.filter(F[k]).length}</span></button>`).join('');
  const rows=all.filter(F[ui.sendFilter]).sort((a,b)=>tableNo(a)-tableNo(b)||a.name.localeCompare(b.name));
  const next=rows.find(g=>g.table&&g.phone&&(!g.sentAt||isMoved(g)));
  $('#send-list').innerHTML=rows.length?rows.map(g=>{
    const t=g.table?tableOf(g.table):null;let status,act;
    if(!t){status='<span class="s-status is-none">Not seated yet</span>';act=`<button type="button" class="button is-quiet is-small" data-act="go-seat" data-guest="${g.id}">Seat them</button>`;}
    else if(!g.phone){status='<span class="s-status is-none">No WhatsApp number</span>';act=`<a class="text-button" href="${esc(urlFor(URLS.guest,g.id))}#id_phone">Add their number</a>`;}
    else if(isMoved(g)){status=`<span class="s-status is-moved">Moved from ${g.sentTable?`Table ${g.sentTable}`:'your table'} since sent</span>`;act=`<button type="button" class="button is-change is-small" data-act="send" data-kind="change" data-guest="${g.id}"><svg class="icon" aria-hidden="true"><use href="#i-send"/></svg><span>Send the change</span></button>`;}
    else if(g.sentAt){status=`<span class="s-status is-sent">Sent ${esc(sentWhen(g.sentAt))}</span>`;act=`<button type="button" class="button is-quiet is-small" data-act="send" data-kind="table" data-guest="${g.id}"><span>Send again</span></button>`;}
    else{status='<span class="s-status">Not sent yet</span>';act=`<button type="button" class="button is-whatsapp is-small" data-act="send" data-kind="table" data-guest="${g.id}"><svg class="icon" aria-hidden="true"><use href="#i-send"/></svg><span>Send</span></button>`;}
    return `<li class="srow${next===g?' is-next':''}"><div class="s-who"><p class="s-name"><i class="side-dot${g.side==='bride'?' is-b':g.side==='groom'?'':' is-n'}" aria-hidden="true"></i><span>${esc(g.name)}</span></p><p class="s-meta">${t?`<span class="s-table">${t.couple?'Your table':`Table ${t.n}`}</span>`:''}<span>${esc(g.phone||'no number')}</span>${status}</p></div><div class="s-act">${act}</div></li>`;
  }).join(''):`<li class="s-empty">${G.length?'Nobody here right now.':'Nobody has said yes yet.'}</li>`;
}
// Send opens WhatsApp in a new tab, as the invitations did; the server notes which table it gave them.
function sendTo(g,kind){
  const t=g.table&&tableOf(g.table);if(!t||!g.phone)return;
  const form=document.createElement('form');
  form.method='post';form.action=urlFor(URLS.send,g.id);form.target='_blank';form.hidden=true;
  form.innerHTML=`<input type="hidden" name="csrfmiddlewaretoken" value="${esc(CSRF)}"><input type="hidden" name="kind" value="${kind==='change'?'change':'table'}">`;
  document.body.append(form);form.submit();form.remove();
  g.sentAt=new Date().toISOString();g.sentTable=t.n;stamp='';
  renderAll();
  toast(`WhatsApp is opening for <b>${esc(g.name)}</b>. Press send there, then come back for the next guest.`,false);
}
async function previewMessage(){
  const g=G.find(x=>x.table&&x.phone&&(!x.sentAt||isMoved(x)))||G.find(x=>x.table);
  if(!g){toast('Seat someone first, and their message can be shown here.',false);return;}
  try{
    const answer=await fetch(`${urlFor(URLS.message,g.id)}${isMoved(g)?'?kind=change':''}`,{credentials:'same-origin',headers:{Accept:'application/json'}});
    if(!answer.ok)throw new Error(answer.status);
    const {text,phone}=await answer.json();
    openModal(`<div class="modal-head"><h3>The message for ${esc(g.name)}</h3><button type="button" class="icon-button" data-act="modal-close" aria-label="Close"><svg class="icon"><use href="#i-x"/></svg></button></div>
      <p class="help">Send opens WhatsApp on a chat with ${esc(phone||'them')} with this already written. Each guest's has their own name, table and link.</p>
      <div class="wa-preview"><div class="bubble">${esc(text).replace(/(https?:\/\/\S+)/g,'<span class="lnk">$1</span>')}</div></div>
      <div class="modal-actions"><button type="button" class="button is-quiet" data-act="modal-close">Close</button></div>`);
  }catch(error){toast('The message couldn’t be shown just now. Please try again.',false);}
}

/* ---------- Downloads: for the hotel, and the board at the entrance ---------- */
function openDownloads(){
  const waiting=G.filter(g=>!g.table).length;
  openModal(`<div class="modal-head"><h3>Downloads</h3><button type="button" class="icon-button" data-act="modal-close" aria-label="Close"><svg class="icon"><use href="#i-x"/></svg></button></div>
    ${waiting?`<p class="sum-warn">${plural(waiting,'invitation is','invitations are')} not seated yet, so ${waiting===1?'it is':'they are'} not on these.</p>`:''}
    <ul class="dl-list">
      <li><a class="button is-quiet" href="${URLS.hotel}" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-table"/></svg><span>For the hotel</span></a><p class="help">Your room plan, then every table and who sits there, with head counts. It opens ready to print, or to save as a PDF and send to Avenra Gardens.</p></li>
      <li><a class="button is-quiet" href="${URLS.hotelSheet}"><svg class="icon" aria-hidden="true"><use href="#i-download"/></svg><span>For the hotel, as Excel</span></a><p class="help">The same list in a spreadsheet: a row for every guest, and each table's head count.</p></li>
      <li><a class="button is-quiet" href="${URLS.board}" target="_blank" rel="noopener"><svg class="icon" aria-hidden="true"><use href="#i-people"/></svg><span>Entrance board</span></a><p class="help">Every guest from A to Z with their table, to print as a board at the entrance for anyone who doesn't look at their phone.</p></li>
      <li><button type="button" class="button is-quiet" data-act="plan-png"><svg class="icon" aria-hidden="true"><use href="#i-download"/></svg><span>The room plan as a picture</span></button><p class="help">Your room with every table's number, to send to the hotel on WhatsApp.</p></li>
    </ul>`,true);
}
// The room plan as a picture file, drawn with its own colours and type so it reads anywhere.
const PLAN_STYLE=`.p-room{fill:#fffcf5;stroke:#cab991;stroke-width:2}.p-inner{fill:none;stroke:#e6dbc4}.p-stage{fill:#f2eadb;stroke:#cab991;stroke-width:1.5}.p-dance{stroke:#cab991;stroke-width:1.2}.pq-a{fill:#f6eee0}.pq-b{fill:#efe4cf}.p-gap{fill:#fffcf5}.p-door{fill:none;stroke:#cab991;stroke-width:1.5;stroke-dasharray:3 4}.f-hit{fill:none}.gp-label{font:600 26px Arial,sans-serif;letter-spacing:3px;fill:#8a765a;text-anchor:middle}.gp-tbl .disc{fill:#fffcf5;stroke:#ac8b51;stroke-width:2.5}.gp-tbl .num{font:400 38px Georgia,serif;fill:#4a3a24;text-anchor:middle}.gp-bar{fill:#fffcf5;stroke:#ac8b51;stroke-width:3}.gp-names{font:400 26px Georgia,serif;fill:#796035;text-anchor:middle}.gp-tip{display:none}`;
async function planPicture(){
  const room={size:ui.s,tables:T.map(t=>({key:t.id,n:t.n,seats:t.seats,shape:t.shape,x:t.x,y:t.y,rot:t.rot,couple:t.couple})),items:R.map(f=>({key:f.id,kind:f.kind,x:f.x,y:f.y,k:f.k,rot:f.rot}))};
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1040" width="1800" height="2080"><style>${PLAN_STYLE}</style><rect width="900" height="1040" fill="#ffffff"/>${M.plan(room,{lang:'en',pid:'png'})}</svg>`;
  const img=new Image();
  img.onload=()=>{
    const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=2080;
    canvas.getContext('2d').drawImage(img,0,0,1800,2080);
    canvas.toBlob(blob=>{
      if(!blob){toast('The picture couldn’t be made on this device. Use For the hotel and save it as a PDF instead.',false);return;}
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='centrium-ballroom-room-plan.png';
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
    },'image/png');
  };
  img.onerror=()=>toast('The picture couldn’t be made on this device. Use For the hotel and save it as a PDF instead.',false);
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}

/* ---------- Your tables: how many, how many seats, and is that enough ---------- */
function modeSeats(){const c=new Map();roundTables().forEach(t=>c.set(t.seats,(c.get(t.seats)||0)+1));let best=ui.per||10,most=0;c.forEach((v,k)=>{if(v>most){most=v;best=k;}});return best;}
function setTableCount(want,confirmed){
  const list=guestTables(),cur=list.length,raw=Math.round(+want),n=clamp(Number.isFinite(raw)?raw:cur,0,MAX_TABLES);
  if(raw>MAX_TABLES)toast(`The room takes up to ${MAX_TABLES} tables.`,false);
  ui.pending=null;
  if(n===cur){renderSetup();return;}
  if(n<cur){
    // The highest numbers go. If anyone sits at them, ask first. Every other table stays where it is.
    const gone=list.slice(n),sitting=gone.flatMap(at);
    if(sitting.length&&!confirmed){ui.pending=n;renderSetup();return;}
    snapshot();sitting.forEach(g=>{g.table=null;});
    T=T.filter(t=>!gone.includes(t));
    if(ui.selected&&!tableOf(ui.selected))ui.selected=null;
    ui.confirm=null;renderAll();persist();
    toast(`${plural(n,'table','tables')} now.${sitting.length?` ${plural(sitting.length,'invitation','invitations')} went back to Still to seat.`:''}`);
    return;
  }
  // New round tables take the lowest free numbers and the usual seats, each in a free spot. When the
  // room is too full for that, every round table is set out again in rows, a little smaller.
  snapshot();
  const per=modeSeats(),added=[];
  for(let i=cur;i<n;i++){const t={id:newKey('t'),n:nextNumber(),seats:per,shape:'round',rot:0,x:null,y:null};T.push(t);added.push(t);}
  let rearranged=false;
  for(const t of added)if(!placeRound(t)){rearranged=true;break;}
  if(rearranged&&!arrangeRound())added.forEach(t=>{if(t.x==null){t.x=450;t.y=520;}});
  if(added.length===1&&!rearranged){ui.selected=added[0].id;ui.selFeat=null;ui.confirm=null;}
  renderAll();persist();
  if(added.length===1)flash(added[0].id);
  toast(added.length===1?`Table ${added[0].n} added${rearranged?'. The round tables were set out again to make room.':'.'}`:`${plural(n,'table','tables')} now: ${plural(added.length,'new one','new ones')} with ${per} seats each.${rearranged?' The round tables were set out again in rows to make room.':''}`);
}
function setPerTable(want){
  const k=clamp(Math.round(+want)||modeSeats(),2,20),list=roundTables();
  if(!list.length){if(ui.per!==k){ui.per=k;persist();}renderSetup();return;}
  if(list.every(t=>t.seats===k)){renderSetup();return;}
  snapshot();list.forEach(t=>{t.seats=k;});ui.per=k;renderAll();persist();
  const over=T.filter(t=>used(t)>cap(t)).length;
  toast(`Every round table now has ${k} seats.${over?` ${plural(over,'table is','tables are')} too full, shown in red.`:''}`);
}
function renderSetup(){
  const list=guestTables(),n=list.length,round=roundTables(),longs=list.filter(t=>t.shape==='long'),per=modeSeats(),odd=round.filter(t=>t.seats!==per);
  const ct=T.find(t=>t.couple),extra=ct?cap(ct):0,seats=list.reduce((a,t)=>a+t.seats,0)+extra;
  const now=people(coming()),waitingSeats=WAITING.seats||0,waiting=WAITING.invitations||0,all=now+waitingSeats;
  const nt=$('#n-tables'),ns=$('#n-seats');
  if(document.activeElement!==nt)nt.value=n;
  if(document.activeElement!==ns)ns.value=per;
  $('[data-act="tables-step"][data-d="-1"]').disabled=n<=0;$('[data-act="tables-step"][data-d="1"]').disabled=n>=MAX_TABLES;
  $('[data-act="seats-step"][data-d="-1"]').disabled=per<=2;$('[data-act="seats-step"][data-d="1"]').disabled=per>=20;
  $$('[data-act="tables-set"]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.n===n));
  $$('[data-act="seats-set"]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.n===per&&!odd.length));
  $('#seats-note').textContent=odd.length
    ?`Most round tables have ${per} seats; ${odd.length===1?`Table ${odd[0].n} has ${odd[0].seats}`:`${odd.length} have a different number`}. Changing this sets every round table again.`
    :round.length?'This sets every round table. To change one table, or a long table, tap it in the room.':'New round tables get this many seats.';
  const pc=$('#setup-confirm');
  if(ui.pending!=null){
    const gone=list.slice(ui.pending),sitting=gone.flatMap(at),which=gone.length===1?`Table ${gone[0].n}`:`Tables ${gone[0].n} to ${gone[gone.length-1].n}`;
    pc.innerHTML=`<p>Going down to ${ui.pending} tables takes away ${which}. ${plural(sitting.length,'invitation','invitations')} sitting there ${sitting.length===1?'goes':'go'} back to Still to seat.</p><div><button type="button" class="button is-danger is-small" data-act="tables-confirm">Take ${gone.length===1?'it':'them'} away</button><button type="button" class="button is-quiet is-small" data-act="tables-cancel">Keep ${n} tables</button></div>`;
    pc.hidden=false;
  }else pc.hidden=true;
  const row=(label,num,diff,sub,whenShort)=>`<div class="sc-row ${diff>=0?'is-ok':whenShort}"><dt>${label}</dt><dd><b>${num}</b><span class="sc-verdict">${diff>0?`${diff} to spare`:diff===0?'Exactly enough':`${-diff} short`}</span></dd>${sub?`<p class="sc-sub">${sub}</p>`:''}</div>`;
  let fix;
  if(now>seats){const add=Math.ceil((now-seats)/per);fix=`<p class="sc-fix is-short">Not enough seats for everyone coming. <button type="button" class="button is-small" data-act="tables-add" data-n="${add}">Add ${plural(add,'table','tables')} of ${per}</button></p>`;}
  else if(all>seats){const add=Math.ceil((all-seats)/per);fix=`<p class="sc-fix">To have a seat for everyone invited, add ${plural(add,'table','tables')} of ${per}. <button type="button" class="text-button" data-act="tables-add" data-n="${add}">Add ${add} now</button></p>`;}
  else fix=`<p class="sc-fix is-ok"><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg><span>There's a seat for everyone invited${waiting?', even if everyone still to reply says yes':''}.</span></p>`;
  const parts=[round.length?`${plural(round.length,'round table','round tables')}${odd.length?`, most with ${per} seats`:` × ${per} seats`}`:'',longs.length?`${plural(longs.length,'long table','long tables')} (${longs.reduce((a,t)=>a+t.seats,0)} seats)`:'',extra?`${extra} more at your own table`:''].filter(Boolean);
  $('#seat-check').innerHTML=`<h3>Seat check</h3><dl class="sc">
    <div class="sc-row is-total"><dt>Seats at your tables</dt><dd><b>${seats}</b></dd><p class="sc-sub">${parts.length?parts.join(', '):'No tables in the room yet'}</p></div>
    ${row('People coming so far',now,seats-now,'','is-short')}
    ${waiting?row(`If all ${waiting} still to reply say yes`,all,seats-all,`${plural(waitingSeats,'seat is','seats are')} kept on those invitations`,'is-warn'):''}
  </dl>${fix}${ct?'':`<p class="sc-note"><svg class="icon" aria-hidden="true"><use href="#i-rings"/></svg><span>Your own table isn't in the room yet. <button type="button" class="text-button" data-act="mode" data-mode="arrange">Build the room</button> to add it.</span></p>`}`;
}

function renderAll(){renderNotes();renderSetup();renderSummary();renderList();renderPlan();renderPanel();renderPicked();renderTabs();renderSend();}

/* ---------- What people do ---------- */
let toastTimer;
function toast(html,withUndo=true,stay=false){
  const el=$('#toast');
  el.innerHTML=`<span>${html}</span>${withUndo&&ui.undo?'<button type="button" class="text-button" data-act="undo"><svg class="icon" aria-hidden="true"><use href="#i-undo"/></svg>Undo</button>':''}`;
  if(!ui.picked)el.hidden=false;
  clearTimeout(toastTimer);if(!stay)toastTimer=setTimeout(()=>{el.hidden=true;},6500);
}
let lastFocus=null;
function openModal(html,wide){
  const card=$('#modal-card');card.classList.toggle('is-wide',!!wide);card.innerHTML=html;
  $('#modal').hidden=false;lastFocus=lastFocus||document.activeElement;
  (card.querySelector('.modal-actions .button:last-child')||card).focus({preventScroll:true});
}
function closeModal(){$('#modal').hidden=true;if(lastFocus&&lastFocus.focus)lastFocus.focus({preventScroll:true});lastFocus=null;}

function seat(gid,tid){
  const g=guest(gid),t=tableOf(tid);if(!g||!t)return;
  ui.picked=null;
  if(g.table===tid){renderAll();return;}
  snapshot();
  const from=g.table?tableOf(g.table):null;
  g.table=tid;g.isNew=false;ui.selected=tid;ui.confirm=null;
  renderAll();flash(tid);persist();
  const over=used(t)-cap(t);
  toast(`${esc(g.name)} → ${esc(tlabel(t))}${from?` (was ${esc(tlabel(from))})`:''}.${over>0?` <b>${t.couple?'Your table':`Table ${t.n}`} is ${over} over.</b>`:''}`);
}
function unseat(gid){
  const g=guest(gid);if(!g||!g.table)return;
  snapshot();g.table=null;ui.picked=null;renderAll();persist();
  toast(`${esc(g.name)} is back in Still to seat.`);
}
function scrollToPanel(){
  if(root.offsetWidth>=1140)return;
  const p=$('#panel'),r=p.getBoundingClientRect();
  if(r.top>innerHeight-120||r.bottom<0)p.scrollIntoView({block:'nearest',behavior:smooth()});
}
function tableClick(tid){
  if(ui.mode==='arrange')return;
  if(ui.picked){seat(ui.picked,tid);return;}
  ui.selected=ui.selected===tid?null:tid;ui.confirm=null;renderAll();
  if(ui.selected)scrollToPanel();
}
function select(kind,id){
  if(kind==='item'){ui.selFeat=id;ui.selected=null;}else{ui.selected=id;ui.selFeat=null;}
  ui.confirm=null;renderAll();scrollToPanel();
}
function addFeature(kind){
  snapshot();
  const f={id:newKey('f'),kind,x:0,y:0,k:1,rot:0};R.push(f);
  const ok=placeFree(f,featBox,PREFER[kind]);
  ui.selFeat=f.id;ui.selected=null;ui.confirm=null;renderAll();persist();
  toast(`${FEAT[kind].name} added${ok?'':' in the middle of the room: drag it into place'}.`);
}
function addCouple(){
  const t={id:'couple',n:0,seats:2,shape:'round',rot:0,x:450,y:200,couple:true};T.push(t);
  return placeFree(t,tableBox,[[450,200],[450,260],[450,140]]);
}
const ACT={
  view:el=>{
    ui.view=el.dataset.view;renderAll();
    // The address follows the tab, so a reload (or a bookmark) opens the same one.
    const base=location.pathname.replace(/send\/$/,'');
    history.replaceState(null,'',ui.view==='send'?`${base}send/`:base);
  },
  side:el=>{ui.side=el.dataset.side;renderList();},
  dismiss:el=>{
    const id=el.dataset.note;
    if(id==='new'){ui.hidden.add('new');renderNotes();return;}
    ui.hidden.add(+id);renderNotes();
    call(urlFor(URLS.note,id),{}).catch(()=>{});
  },
  close:()=>{ui.selected=null;ui.selFeat=null;ui.confirm=null;renderAll();},
  seats:el=>{const t=tableOf(ui.selected);if(!t)return;const v=clamp(t.seats+(+el.dataset.d),t.couple?2:1,t.couple?12:t.shape==='long'?30:16);if(v===t.seats)return;snapshot();t.seats=v;renderAll();persist();},
  unseat:el=>unseat(+el.dataset.guest),
  'remove-table':()=>{ui.confirm=ui.selected;renderPanel();},
  'remove-no':()=>{ui.confirm=null;renderPanel();},
  'remove-yes':()=>{
    const t=tableOf(ui.confirm);if(!t)return;
    const had=at(t);
    snapshot();had.forEach(g=>{g.table=null;});T=T.filter(x=>x.id!==t.id);ui.selected=null;ui.confirm=null;renderAll();persist();
    toast(`${t.couple?'Your table':`Table ${t.n}`} removed.${had.length?` ${plural(had.length,'invitation','invitations')} went back to Still to seat.`:''}`);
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
    if(!list.length){toast(G.length?'Everyone who said yes already has a table.':'Nobody has said yes yet.',false);return;}
    if(!guestTables().length){toast('There are no tables in the room yet. Choose how many under Your tables first.',false);return;}
    snapshot();const {placed,left}=autoSeat(list);placed.forEach(g=>{g.isNew=false;});
    ui.picked=null;ui.selected=null;ui.selFeat=null;ui.confirm=null;ui.view='seat';ui.mode='seat';renderAll();persist();
    new Set(placed.map(g=>g.table)).forEach(flash);
    toast(placed.length?`Seated ${plural(placed.length,'invitation','invitations')}, ${plural(people(placed),'person','people')}.${left.length?` ${plural(left.length,'invitation doesn’t','invitations don’t')} fit: add a table or seats.`:''}`:'Nobody fits at the tables left. Add a table or seats.');
  },
  'add-table':()=>setTableCount(guestTables().length+1),
  mode:el=>{
    ui.mode=el.dataset.mode;ui.picked=null;ui.selFeat=null;ui.confirm=null;ui.clearing=false;renderAll();
    // From the seat check's link, which sits above the room, bring the room into view.
    if(!el.closest('.room'))$('.room').scrollIntoView({behavior:smooth(),block:'start'});
  },
  'add-couple':()=>{
    if(T.find(t=>t.couple))return;
    snapshot();const ok=addCouple();
    ui.selected='couple';ui.selFeat=null;ui.confirm=null;renderAll();flash('couple');persist();
    toast(`Your table is in the room${ok?'':' in the middle: drag it into place'}. Drag it where it goes.`);
  },
  'add-round':()=>{ui.mode='arrange';setTableCount(guestTables().length+1);},
  'add-long':()=>{
    snapshot();const t={id:newKey('t'),n:nextNumber(),seats:12,shape:'long',rot:0,x:null,y:null};T.push(t);
    const ok=placeFree(t,tableBox,[]);
    ui.selected=t.id;ui.selFeat=null;ui.confirm=null;renderAll();flash(t.id);persist();
    toast(`Long table ${t.n} added${ok?'':' in the middle of the room: drag it into place'}.`);
  },
  'add-feat':el=>addFeature(el.dataset.kind),
  'arrange-rows':()=>{
    if(!roundTables().length){toast('There are no round tables to set out yet.',false);return;}
    snapshot();const ok=arrangeRound();renderAll();persist();
    toast(ok?'Round tables set out in rows, around everything else.':'There isn’t room for all the round tables. Make the stage or dance floor smaller, or use fewer tables.');
  },
  'clear-room':()=>{ui.clearing=true;renderPlan();},
  'clear-no':()=>{ui.clearing=false;renderPlan();},
  'clear-yes':()=>{snapshot();G.forEach(g=>{g.table=null;});T=[];R=[];ui.selected=null;ui.selFeat=null;ui.confirm=null;ui.clearing=false;renderAll();persist();toast('A plain canvas. Add your own table first, then the rest.');},
  'feat-size':el=>{const f=featOf(ui.selFeat);if(!f)return;const k=clamp(Math.round(((f.k||1)+(+el.dataset.d)*0.1)*10)/10,0.6,1.6);if(k===f.k)return;snapshot();f.k=k;renderAll();persist();},
  turn:()=>{
    const f=ui.selFeat?featOf(ui.selFeat):null,t=ui.selected?tableOf(ui.selected):null;
    if(f&&FEAT[f.kind].turn){snapshot();f.rot=f.rot?0:90;renderAll();persist();}
    else if(t&&t.shape==='long'){snapshot();t.rot=t.rot?0:90;renderAll();persist();}
  },
  'map-on':()=>{ui.mapAsk=true;renderPlan();},
  'map-no':()=>{ui.mapAsk=false;renderPlan();},
  'map-yes':()=>{ui.mapAsk=false;saveSettings({map:true});toast('Guests will see the room map, with their own table in gold.',false);},
  'map-off':()=>{ui.mapAsk=false;saveSettings({map:false});toast('The map is hidden from guests. They still get their table number.',false);},
  'bg-sample':()=>{ui.bg=samplePlan();ui.bgSample=true;ui.mode='arrange';renderAll();toast('A made-up hotel plan is behind the room, only on this screen. Drag your pieces on top of it.',false);},
  'bg-fade':el=>saveSettings({fade:clamp(Math.round(((S.fade||0.35)+(+el.dataset.d)*0.1)*100)/100,0.1,0.8)}),
  'bg-remove':()=>{
    if(ui.bgSample){ui.bg=null;ui.bgSample=false;renderPlan();return;}
    sendFloor(null);
  },
  'feat-remove':()=>{const f=featOf(ui.selFeat);if(!f)return;snapshot();R=R.filter(x=>x!==f);ui.selFeat=null;renderAll();persist();toast(`${FEAT[f.kind].name} removed.`);},
  downloads:()=>openDownloads(),
  'plan-png':()=>planPicture(),
  'preview-message':()=>previewMessage(),
  undo:()=>undo(),
  unpick:()=>{ui.picked=null;renderAll();},
  'send-filter':el=>{ui.sendFilter=el.dataset.f;renderSend();},
  send:el=>sendTo(guest(+el.dataset.guest),el.dataset.kind),
  'modal-close':()=>closeModal(),
  'go-seat':el=>{ui.view='seat';ui.mode='seat';ui.picked=+el.dataset.guest;ui.selected=null;renderAll();$('.room').scrollIntoView({behavior:smooth(),block:'start'});}
};

let drag=null,building=false,justDragged=false;
document.addEventListener('click',e=>{
  if(justDragged){justDragged=false;return;}
  const act=e.target.closest('[data-act]');
  if(act&&ACT[act.dataset.act]){if(!act.disabled)ACT[act.dataset.act](act,e);return;}
  const c=e.target.closest('.gchip');
  if(c&&c.closest('.tp')&&ui.mode!=='arrange'){const id=+c.dataset.guest;ui.picked=ui.picked===id?null:id;renderAll();return;}
  const t=e.target.closest('#floor [data-table]');
  if(t){tableClick(t.dataset.table);return;}
  if(ui.mode==='arrange'&&e.target.closest('#floor')&&!e.target.closest('[data-item]')&&(ui.selected||ui.selFeat)){ui.selected=null;ui.selFeat=null;ui.confirm=null;renderAll();}
});
$('#floor').addEventListener('keydown',e=>{
  const el=e.target.closest('[data-table],[data-item]');if(!el)return;
  const kind=el.dataset.table?'table':'item',id=el.dataset.table||el.dataset.item;
  if(ui.mode==='arrange'&&e.key.startsWith('Arrow')){
    e.preventDefault();
    const o=kind==='table'?tableOf(id):featOf(id),d=e.shiftKey?40:10;
    snapshot();
    o.x=clamp(o.x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),ROOM.x0,ROOM.x1);
    o.y=clamp(o.y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0),ROOM.y0,ROOM.y1);
    if(o.kind==='entrance')snapEntrance(o);
    ui.refocus=[kind,id];renderAll();persist();return;
  }
  if(e.key!=='Enter'&&e.key!==' ')return;
  e.preventDefault();ui.refocus=[kind,id];
  if(ui.mode==='arrange')select(kind,id);else if(kind==='table')tableClick(id);
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!$('#modal').hidden){closeModal();return;}
  if(ui.picked){ui.picked=null;renderAll();return;}
  if(ui.selected||ui.selFeat){ui.selected=null;ui.selFeat=null;ui.confirm=null;renderAll();}
});
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal();});

/* Dragging a guest, with a mouse or pen. On a touch screen a tap picks the guest instead, so the
   list still scrolls under a finger. */
function endDrag(){
  if(!drag)return;
  drag.ghost&&drag.ghost.remove();drag.chip.classList.remove('is-ghosted');
  document.body.classList.remove('is-dragging');$('.waiting').classList.remove('is-dropping');
  ui.dragId=null;
}
document.addEventListener('pointerdown',e=>{
  const c=e.target.closest('.gchip');
  if(!c||!c.closest('.tp')||e.button!==0||e.pointerType==='touch'||ui.mode==='arrange')return;
  e.preventDefault(); // no text selection while a guest is carried; the click that follows still picks them
  drag={id:+c.dataset.guest,x:e.clientX,y:e.clientY,on:false,chip:c,ghost:null,over:null};
});
document.addEventListener('pointermove',e=>{
  if(!drag)return;
  if(!drag.on){
    if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
    drag.on=true;ui.picked=null;ui.dragId=drag.id;
    renderPlan();renderPicked();
    const gh=drag.chip.cloneNode(true);gh.classList.add('ghost');gh.classList.remove('is-picked');gh.style.width=drag.chip.offsetWidth+'px';
    document.body.appendChild(gh);drag.ghost=gh;drag.chip.classList.add('is-ghosted');document.body.classList.add('is-dragging');
  }
  drag.ghost.style.transform=`translate(${e.clientX+10}px,${e.clientY+8}px) rotate(-2deg)`;
  const hit=document.elementFromPoint(e.clientX,e.clientY),tbl=hit&&hit.closest('#floor [data-table]'),list=hit&&hit.closest('.waiting');
  const over=tbl?tbl.dataset.table:list?'@list':null;
  if(over!==drag.over){
    $$('#floor .is-dropping').forEach(x=>x.classList.remove('is-dropping'));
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

/* Building the room: press and drag anything to move it; a press without moving selects it. */
function svgPoint(svg,e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());}
$('#floor').addEventListener('pointerdown',e=>{
  if(ui.mode!=='arrange'||e.button>0)return;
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
    // Dropped: tidy to the grid, the entrance onto its wall, and keep it selected without jumping the page.
    o.x=Math.round(o.x/10)*10;o.y=Math.round(o.y/10)*10;if(o.kind==='entrance')snapEntrance(o);
    justDragged=true;setTimeout(()=>{justDragged=false;},0);
    if(kind==='item'){ui.selFeat=id;ui.selected=null;}else{ui.selected=id;ui.selFeat=null;}
    ui.confirm=null;renderAll();persist();
  };
  el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
});

$('#w-q').addEventListener('input',e=>{ui.q=e.target.value.trim().toLowerCase();renderList();});
// The hotel's plan: a photo or screenshot, made smaller on this device, then kept with the plan so the
// other phone sees it too.
async function sendFloor(picture){
  try{
    const answer=await call(URLS.floor,{picture});
    if(!answer.ok)throw new Error(answer.status);
    const st=await answer.json();S=st.settings;
    if(picture){ui.bg=picture;ui.bgSample=false;ui.floorV=S.floor;}else{ui.bg=null;ui.floorV=0;}
    renderPlan();
    toast(picture?'The hotel’s plan is behind the room. Drag your pieces on top of theirs.':'The hotel’s plan is taken away.',false);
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
    ui.mode='arrange';sendFloor(picture);
  };
  img.onerror=()=>{URL.revokeObjectURL(url);toast('That picture couldn’t be opened. Try a screenshot of it instead.',false);};
  img.src=url;
});
$('#build-bg').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest('.file-btn')){e.preventDefault();$('#bg-file').click();}});
$('#n-tables').addEventListener('change',e=>setTableCount(e.target.value));
$('#n-seats').addEventListener('change',e=>setPerTable(e.target.value));
['#n-tables','#n-seats'].forEach(q=>$(q).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.target.blur();}}));
$('#reveal').addEventListener('change',e=>{if(e.target.value)saveSettings({reveal:e.target.value});});
$('#mates').addEventListener('change',e=>saveSettings({mates:e.target.checked}));

/* ---------- Start ---------- */
load(boot.state);
// The first visit starts the room with the two of you at the front, always together.
if(version===0&&!T.length&&!R.length){addCouple();persist();}
// A table the room has no place for yet (none should be) is given one.
if(T.some(t=>t.x==null)){T.filter(t=>t.x==null).forEach(t=>{if(t.couple||t.shape==='long')placeFree(t,tableBox,[]);else if(!placeRound(t)){t.x=450;t.y=520;}});persist();}
renderAll();
showSave(version?'saved':'');
})();
