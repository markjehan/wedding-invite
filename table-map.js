/* The Centrium Ballroom, drawn from Avenra Gardens' own floor plan for 7 December (220 guests). One drawing
   for the couple's Tables page (every table showing whose side it is for and how full it is, and who sits
   there when it is tapped), a guest's invitation on the wedding morning (their own table found and lit up
   in gold), the list printed for the hotel, and the picture the couple can send.

   It is the hotel's hall and nothing else, so nobody places anything: Table 5 on the couple's seating
   chart is the hotel's Table 5, and the couple's own table is the hotel's curved head table. Everything is
   in the units of the hotel's plan as it was scanned: the walls run from (40, 197) to (892, 1137), and the
   doors at the foot open from the corridor. The drawing brings its own look (STYLE, put in the page once),
   so every page shows the same hall. */
(() => {
  'use strict';
  const Z = '‍';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r1 = v => Math.round(v * 10) / 10;
  const at = (cx, cy, r, deg) => [r1(cx + r * Math.cos(deg * Math.PI / 180)), r1(cy + r * Math.sin(deg * Math.PI / 180))];
  const VIEWBOX = '16 150 900 1060';
  const WALL = {x0: 40, y0: 197, x1: 892, y1: 1137};
  // The doors from the corridor: the tables appear one after another from here, the nearest first.
  const DOOR = {x: 466.5, y: 1137};
  const LABELS = {
    en: {couple: 'Naveen & Dulanjani', table: n => `Table ${n}`, yours: 'Your table', corridor: 'CORRIDOR', band: 'band'},
    si: {couple: 'නවීන් සහ දුලංජනී', table: n => `මේස අංක ${n}`, yours: 'ඔබගේ මේසය', corridor: 'කොරිඩෝව', band: 'සංගීත කණ්ඩායම'}
  };

  /* ---------- The tables' shapes, each drawn around its own middle and starting at its top, so the line
     that fills as guests are seated starts at the top of every table and runs clockwise. ---------- */
  function rectPath(w, h, r = 6) {
    const x = w / 2, y = h / 2;
    return `M0 ${-y}H${r1(x - r)}A${r} ${r} 0 0 1 ${x} ${r1(r - y)}V${r1(y - r)}A${r} ${r} 0 0 1 ${r1(x - r)} ${y}H${r1(r - x)}A${r} ${r} 0 0 1 ${-x} ${r1(y - r)}V${r1(r - y)}A${r} ${r} 0 0 1 ${r1(r - x)} ${-y}Z`;
  }
  const ovalPath = (rx, ry) => `M0 ${-ry}A${rx} ${ry} 0 0 1 0 ${ry}A${rx} ${ry} 0 0 1 0 ${-ry}Z`;
  // The head table: a curve, open towards the wall behind it.
  function headPath() {
    const [ri, ro] = [30, 62], c = [0, -37];
    const p = (r, a) => at(c[0], c[1], r, a).join(' ');
    return `M${p(ro, 25)}A${ro} ${ro} 0 0 1 ${p(ro, 155)}L${p(ri, 155)}A${ri} ${ri} 0 0 0 ${p(ri, 25)}Z`;
  }
  // Tables 6 and 7: two curved pieces joined into an S, as the hotel sets them (7 is 6 the other way round).
  const U = [Math.cos(52 * Math.PI / 180), Math.sin(52 * Math.PI / 180)];
  const A = [-44.5 * U[0], -44.5 * U[1]], B = [44.5 * U[0], 44.5 * U[1]];
  const sp = (c, r, a) => at(c[0], c[1], r, a).join(' ');
  const curvePath = () => `M${sp(A, 60, -80)}A60 60 0 0 1 ${sp(A, 60, 52)}A29 29 0 0 0 ${sp(B, 29, 95)}L${sp(B, 60, 95)}A60 60 0 0 1 ${sp(B, 60, 232)}A29 29 0 0 0 ${sp(A, 29, -80)}Z`;
  const curveSeam = () => `M${sp(A, 29, 52)}L${sp(A, 60, 52)}`;

  // Every table in the hall, where the hotel drew it: x, y is its middle, hw and hh how far it reaches each way.
  const TABLES = [
    {n: 0, kind: 'head', x: 470, y: 264, hw: 56, hh: 25},
    {n: 1, kind: 'oval', x: 101, y: 1040, rx: 20, ry: 55},
    {n: 2, kind: 'rect', x: 104.5, y: 902.5, w: 53, h: 109},
    {n: 3, kind: 'round', x: 185, y: 977, r: 35},
    {n: 4, kind: 'oval', x: 271, y: 903, rx: 20, ry: 54},
    {n: 5, kind: 'rect', x: 271, y: 1039.5, w: 52, h: 111},
    {n: 6, kind: 'curve', x: 372.4, y: 973.1, hw: 33, hh: 95, lx: 14.4, ly: -19.9},
    {n: 7, kind: 'curve', x: 557.6, y: 973.1, hw: 33, hh: 95, lx: -14.4, ly: -19.9, flip: true},
    {n: 8, kind: 'rect', x: 664, y: 907, w: 52, h: 110},
    {n: 9, kind: 'oval', x: 670, y: 1046, rx: 20, ry: 55},
    {n: 10, kind: 'round', x: 748, y: 977, r: 35},
    {n: 11, kind: 'rect', x: 824.5, y: 1046, w: 53, h: 112},
    {n: 12, kind: 'oval', x: 824, y: 908, rx: 21, ry: 56},
    {n: 13, kind: 'oval', x: 831, y: 440, rx: 20, ry: 55},
    {n: 14, kind: 'rect', x: 832, y: 300.5, w: 52, h: 111},
    {n: 15, kind: 'rect', x: 711.5, y: 277.5, w: 111, h: 55},
    {n: 16, kind: 'oval', x: 710, y: 373, rx: 55, ry: 19},
    {n: 17, kind: 'rect', x: 709, y: 466.5, w: 110, h: 53},
    {n: 18, kind: 'rect', x: 499, y: 400.5, w: 52, h: 111},
    {n: 19, kind: 'oval', x: 398, y: 401, rx: 21, ry: 55},
    {n: 20, kind: 'round', x: 427, y: 575, r: 34},
    {n: 21, kind: 'round', x: 275, y: 461, r: 34},
    {n: 22, kind: 'rect', x: 273.5, y: 326.5, w: 51, h: 111}
  ].map(t => {
    const d = t.kind === 'rect' ? rectPath(t.w, t.h) : t.kind === 'oval' ? ovalPath(t.rx, t.ry) : t.kind === 'round' ? ovalPath(t.r, t.r) : t.kind === 'head' ? headPath() : curvePath();
    const hw = t.hw || (t.kind === 'rect' ? t.w / 2 : t.kind === 'round' ? t.r : t.rx), hh = t.hh || (t.kind === 'rect' ? t.h / 2 : t.kind === 'round' ? t.r : t.ry);
    // Nearest the corridor doors first, so the tables fill the hall from the doors inwards.
    return {lx: 0, ly: 0, ...t, d, hw, hh, delay: Math.round(Math.hypot(t.x - DOOR.x, t.y - DOOR.y) * 0.75)};
  });
  const NUMBERS = TABLES.filter(t => t.n).map(t => t.n);
  const find = n => TABLES.find(t => t.n === +n) || null;

  // Everything else the hotel drew, with its name on it in each language.
  const FEATS = [
    {kind: 'bar', x0: 64, y0: 217, x1: 137, y1: 400, turn: -90, en: 'BAR', si: 'බාර් එක'},
    {kind: 'photo', x0: 84, y0: 441, x1: 127, y1: 513, en: 'Photographers', si: 'ඡායාරූප'},
    {kind: 'settee', x0: 73, y0: 551, x1: 161, y1: 795, turn: -90, en: 'SETTEE BACK', si: 'සෙටී බැක්'},
    {kind: 'dance', x0: 490, y0: 533, x1: 751, y1: 806, turn: 0, en: 'DANCE FLOOR', si: 'නැටුම් බිම'},
    {kind: 'band', x0: 764, y0: 548, x1: 859, y1: 781, turn: 90, en: 'BAND STAND', si: 'සංගීත වේදිකාව'}
  ];
  const STOOLS = [[177, 266], [177, 326], [177, 388]];  // the three high tables by the bar
  // The walls, with gaps for the doors: three at the top of the hall, the double doors from the corridor below.
  const WALLS = ['M423 1137H40V197H167', 'M198 197H321', 'M367 197H561', 'M607 197H892V1137H510'];
  const LEAVES = 'M167 197V167M321 197V174M367 197V174M561 197V174M607 197V174M423 1137V1093.5M510 1137V1093.5';
  const SWINGS = 'M167 167A30 30 0 0 1 197 197M321 174A23 23 0 0 1 344 197M367 174A23 23 0 0 0 344 197M561 174A23 23 0 0 1 584 197M607 174A23 23 0 0 0 584 197M423 1093.5A43.5 43.5 0 0 1 466.5 1137M510 1093.5A43.5 43.5 0 0 0 466.5 1137';

  function featureSVG(f, lang, pid, i) {
    const w = f.x1 - f.x0, h = f.y1 - f.y0, cx = r1(f.x0 + w / 2), cy = r1(f.y0 + h / 2), name = esc(lang === 'si' ? f.si : f.en);
    const box = `<rect x="${f.x0}" y="${f.y0}" width="${w}" height="${h}" rx="${f.kind === 'dance' ? 4 : 6}"${f.kind === 'dance' ? ` style="fill:url(#hm-parq-${pid})"` : ''}/>`;
    // The photographers' table is too small for its name, which goes just under it; everything else's inside.
    const label = f.kind === 'photo' ? `<text class="hm-label is-side" x="${cx}" y="${f.y1 + 20}">${name}</text>`
      : `<text class="hm-label${f.kind === 'dance' ? ' is-big' : ''}" x="${cx}" y="${cy}" dy="7"${f.turn ? ` transform="rotate(${f.turn} ${cx} ${cy})"` : ''}>${name}</text>`;
    const stools = f.kind === 'bar' ? STOOLS.map(([x, y]) => `<circle class="hm-stool" cx="${x}" cy="${y}" r="11"/>`).join('') : '';
    return `<g class="hm-feat hm-f-${f.kind}" style="--d:${120 + i * 90}ms">${box}${stools}${label}</g>`;
  }

  // One table. In it, from the back: rings that spread out from a guest's own table, the table itself, the
  // line that fills as the couple seat people at it, and its number.
  function tableSVG(t, o = {}) {
    const {cls = '', ring = null, mine = false, attrs = ''} = o;
    const inner = (mine ? [0, 1, 2].map(() => `<path class="hm-ripple" d="${t.d}"/>`).join('') : '')
      + `<path class="hm-body" d="${t.d}"${o.both ? ` style="fill:url(#hm-both-${o.pid})"` : ''}/>`
      + (ring && ring.p > 0 ? `<path class="hm-ring" pathLength="100" d="${t.d}" style="--p:${ring.p};--from:${ring.from == null ? ring.p : ring.from}"/>` : '')
      + (t.kind === 'curve' ? `<path class="hm-seam" d="${curveSeam()}"/>` : '');
    const shape = t.flip ? `<g transform="scale(-1 1)">${inner}</g>` : inner;
    const num = t.n ? `<text class="hm-num" x="${t.lx}" y="${r1(t.ly + 10.5)}">${t.n}</text>` : '';
    return `<g class="hm-t${t.n ? '' : ' hm-head'}${mine ? ' hm-me' : ''}${cls}" data-n="${t.n}" transform="translate(${t.x} ${t.y})" style="--d:${t.delay}ms"${attrs}><g class="hm-pop">${shape}${num}</g></g>`;
  }

  // The label that drops onto a guest's own table: above it, or below it when the wall is in the way.
  function pinPlace(t, w) {
    const h = 60, above = t.y - t.hh - 30 - h > WALL.y0 + 6;
    const tipY = above ? t.y - t.hh - 16 : t.y + t.hh + 16, px = clamp(t.x, WALL.x0 + w / 2 + 10, WALL.x1 - w / 2 - 10);
    const tx = clamp(t.x - px, -w / 2 + 30, w / 2 - 30), top = above ? -h - 14 : 14, edge = above ? -15 : 15;
    return {above, x: r1(px), y: r1(tipY), rect: {x: r1(-w / 2), y: top, w: r1(w), h}, text: top + h / 2 + 11,
      tail: `M${r1(tx - 14)} ${edge}L${r1(tx)} 0L${r1(tx + 14)} ${edge}Z`};
  }
  function pinSVG(t, L) {
    const g = pinPlace(t, Math.max(170, L.yours.length * 19 + 52));
    return `<g class="hm-pin${g.above ? '' : ' is-below'}" data-n="${t.n}" transform="translate(${g.x} ${g.y})"><g class="hm-pin-in"><path class="hm-pin-tail" d="${g.tail}"/><rect x="${g.rect.x}" y="${g.rect.y}" width="${g.rect.w}" height="${g.rect.h}" rx="30"/><text y="${g.text}">${esc(L.yours)}</text></g></g>`;
  }

  /* The hall.
       lang   'en' or 'si', for its words.
       mine   a guest's own table (0 for the couple's), drawn above a dimmed hall with a label on it;
              reveal() finds it with a light that closes in on it. Left out, every table is alike.
       info   on the couple's page: for a table number, {side, p (how full, 0-100), from (how full it was),
              state ('off' for a table they don't use, 'empty'), over, changed, aria}.
       picked the table the couple tapped, raised above the rest.
       pid    a name for this drawing's patterns, unique on the page. */
  function hall(opts = {}) {
    const {lang = 'en', mine = null, info = null, picked = null, pid = 'hall'} = opts;
    const L = LABELS[lang] || LABELS.en, me = mine == null ? null : find(mine);
    let s = `<defs><pattern id="hm-parq-${pid}" width="26" height="26" patternUnits="userSpaceOnUse"><rect class="hm-pq-a" width="26" height="26"/><path class="hm-pq-b" d="M0 0h13v13H0zM13 13h13v13H13z"/></pattern>`
      + `<linearGradient id="hm-both-${pid}" x1="0" x2="1"><stop offset=".5" class="hm-stop-bride"/><stop offset=".5" class="hm-stop-groom"/></linearGradient>`
      + (me ? `<radialGradient id="hm-spotg-${pid}"><stop offset=".42" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient><mask id="hm-spot-${pid}" maskUnits="userSpaceOnUse" x="16" y="150" width="900" height="1060"><rect x="16" y="150" width="900" height="1060" fill="#fff"/><circle class="hm-hole" cx="${me.x}" cy="${me.y}" r="${Math.max(me.hw, me.hh) * 1.4 + 120}" fill="url(#hm-spotg-${pid})"/></mask>` : '')
      + '</defs>';
    s += `<rect class="hm-paper" x="${WALL.x0}" y="${WALL.y0}" width="${WALL.x1 - WALL.x0}" height="${WALL.y1 - WALL.y0}"/>`;
    s += FEATS.map((f, i) => featureSVG(f, lang, pid, i)).join('');
    s += WALLS.map(d => `<path class="hm-wall" pathLength="1" d="${d}"/>`).join('');
    s += `<g class="hm-doors"><path class="hm-swing" d="${SWINGS}"/><path class="hm-leaf" d="${LEAVES}"/></g>`;
    s += `<text class="hm-corridor" x="${DOOR.x}" y="1184">${esc(L.corridor)}</text>`;
    s += TABLES.filter(t => t !== me).map(t => {
      const i = info ? info(t.n) || {} : {}, n = t.n;
      const cls = (i.side ? ` is-${i.side}` : '') + (i.state ? ` is-${i.state}` : '') + (i.over ? ' is-over' : '') + (i.changed ? ' is-changed' : '') + (picked === n ? ' is-picked' : '');
      const attrs = info ? ` tabindex="0" role="button" aria-label="${esc(i.aria || (n ? L.table(n) : L.couple))}"` : '';
      return tableSVG(t, {cls, attrs, pid, both: i.side === 'both', ring: i.p != null ? {p: i.p, from: i.from} : null});
    }).join('');
    if (!me || me.n !== 0) s += `<text class="hm-names" x="470" y="326">${esc(L.couple)}</text>`;
    // The hotel's own note on its plan: the band sits at Table 13.
    if (info) s += `<text class="hm-note" x="831" y="526">${esc(L.band)}</text>`;
    if (me) s += `<rect class="hm-dim" x="16" y="150" width="900" height="1060" mask="url(#hm-spot-${pid})"/>` + tableSVG(me, {mine: true, pid}) + pinSVG(me, L);
    return s + '<g class="hm-tip" style="display:none"></g>';
  }

  // The label on a guest's table, made to fit its words once the page has drawn them.
  function fit(svg) {
    svg.querySelectorAll('.hm-pin').forEach(pin => {
      const text = pin.querySelector('text'), t = find(pin.dataset.n);
      let w = 0;
      try { w = text.getComputedTextLength(); } catch (error) { w = 0; }
      if (!w || !t) return;
      const g = pinPlace(t, w + 56), rect = pin.querySelector('rect');
      pin.setAttribute('transform', `translate(${g.x} ${g.y})`);
      rect.setAttribute('x', g.rect.x); rect.setAttribute('width', g.rect.w);
      pin.querySelector('.hm-pin-tail').setAttribute('d', g.tail);
    });
  }

  /* A guest's table, found: the hall draws itself, its tables appear from the corridor doors inwards, the
     room dims while a light closes in on their table, and their table turns gold, with rings spreading out
     from it and their label dropping onto it. With wait, it starts once half the map is on the screen and
     ready() (if given) says the page is ready to be looked at, so it never plays behind something. Returns
     a function that plays it again. With less motion asked for (or instant), it shows how it ends. */
  function reveal(svg, opts = {}) {
    fit(svg);
    const me = svg.querySelector('.hm-me'), hole = svg.querySelector('.hm-hole');
    if (!me || !hole) return () => {};
    const t = find(me.dataset.n), still = opts.instant || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const to = {x: t.x, y: t.y, r: Math.max(t.hw, t.hh) * 1.4 + 120}, from = {x: 466, y: 667, r: 1150};
    let timers = [], raf = 0, io = null, waiting = null;
    const put = p => { hole.setAttribute('cx', r1(p.x)); hole.setAttribute('cy', r1(p.y)); hole.setAttribute('r', r1(p.r)); };
    const stop = () => { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); clearInterval(waiting); waiting = null; if (io) { io.disconnect(); io = null; } };
    const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const play = () => {
      stop();
      if (opts.onPlay) opts.onPlay();
      svg.classList.remove('is-playing', 'is-lit', 'is-found');
      if (still) { svg.classList.remove('is-armed'); put(to); svg.classList.add('is-lit', 'is-found'); return; }
      put(from); svg.classList.add('is-armed');
      void svg.getBoundingClientRect();
      svg.classList.add('is-playing');
      timers.push(setTimeout(() => {
        svg.classList.add('is-lit');
        const t0 = performance.now();
        const step = now => {
          const k = Math.min(1, (now - t0) / 1250), e = ease(k);
          put({x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, r: from.r + (to.r - from.r) * e});
          if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      }, 1500));
      timers.push(setTimeout(() => svg.classList.add('is-found'), 2600));
    };
    if (opts.wait && !still && 'IntersectionObserver' in window) {
      svg.classList.add('is-armed');
      // In view but the page not ready (the invitation's doors still shut): look again until it is.
      let seen = false;
      const go = () => { if (seen && (!opts.ready || opts.ready())) play(); };
      io = new IntersectionObserver(entries => {
        seen = entries.some(e => e.isIntersecting);
        clearInterval(waiting); waiting = seen ? setInterval(go, 300) : null;
        go();
      }, {threshold: 0.5});
      io.observe(svg);
    } else play();
    return play;
  }

  // A tap on a table names it in a small label above it; tip(svg, null) takes the label away.
  function tip(svg, n, opts = {}) {
    const {lang = 'en', mine = null, text = null} = opts, L = LABELS[lang] || LABELS.en, label = svg.querySelector('.hm-tip'), t = n == null ? null : find(n);
    if (!label) return;
    if (!t) { label.style.display = 'none'; return; }
    const words = text || (t.n === mine ? L.yours : t.n ? L.table(t.n) : L.couple);
    label.innerHTML = `<rect x="-100" y="-40" width="200" height="54" rx="27"/><text y="-4">${esc(words)}</text>`;
    label.style.display = '';
    let w = 0;
    try { w = label.querySelector('text').getComputedTextLength(); } catch (error) { w = 0; }
    w = (w || words.length * 15) + 44;
    const r = label.querySelector('rect');
    r.setAttribute('x', -w / 2); r.setAttribute('width', w);
    label.setAttribute('transform', `translate(${r1(clamp(t.x, WALL.x0 + w / 2 + 6, WALL.x1 - w / 2 - 6))} ${r1(Math.max(WALL.y0 + 50, t.y - t.hh - 18))})`);
  }

  /* How the hall looks, the same wherever it is drawn. A page can change the colours with the --hm- names. */
  const STYLE = `
.hall-map{--hm-floor:#fffcf5;--hm-wall:#5b4a33;--hm-line:#cab991;--hm-ink:#4a3a24;--hm-soft:#8a765a;--hm-gold:#ac8b51;--hm-deep:#796035;--hm-feat:#f3ebdc;--hm-table:#fffdf8;
  --hm-bride:#985347;--hm-bride-wash:#f6e2db;--hm-groom:#6f5626;--hm-groom-wash:#eee0c3;--hm-over:#953f2a;--hm-dim:#46301a;--hm-found:#dcb563;
  --hm-ease:cubic-bezier(.23,1,.32,1);--hm-back:cubic-bezier(.34,1.56,.64,1);
  display:block;width:100%;height:auto;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
.hall-map text{font-family:Manrope,system-ui,sans-serif;font-weight:400}
.hall-map .hm-paper{fill:var(--hm-floor)}
.hall-map .hm-wall{fill:none;stroke:var(--hm-wall);stroke-width:9}
.hall-map .hm-leaf{fill:none;stroke:var(--hm-soft);stroke-width:2}
.hall-map .hm-swing{fill:none;stroke:var(--hm-line);stroke-width:2;stroke-dasharray:4 5}
.hall-map .hm-corridor{font-size:21px;letter-spacing:.42em;fill:var(--hm-soft);text-anchor:middle}
.hall-map .hm-feat rect{fill:var(--hm-feat);stroke:var(--hm-line);stroke-width:2}
.hall-map .hm-label{font-size:21px;letter-spacing:.2em;fill:var(--hm-soft);text-anchor:middle}
.hall-map .hm-label.is-big{font-size:25px}
.hall-map .hm-label.is-side{font-size:16px;letter-spacing:.03em}
.hall-map .hm-pq-a{fill:#f6eee0}.hall-map .hm-pq-b{fill:#efe4cf}
.hall-map .hm-stool{fill:#e6dece;stroke:var(--hm-line);stroke-width:2}
.hall-map .hm-stop-bride{stop-color:var(--hm-bride-wash)}.hall-map .hm-stop-groom{stop-color:var(--hm-groom-wash)}
.hall-map .hm-body{fill:var(--hm-table);stroke:var(--hm-ink);stroke-width:3.5;stroke-linejoin:round}
.hall-map .hm-seam{fill:none;stroke:var(--hm-ink);stroke-width:2.5}
.hall-map .hm-num{font-family:Figures,Georgia,serif;font-size:30px;fill:var(--hm-ink);text-anchor:middle}
.hall-map .hm-head .hm-body{fill:#f8ecd2;stroke:var(--hm-gold);stroke-width:4}
.hall-map .hm-names{font-family:Italiana,Georgia,serif;font-size:26px;fill:var(--hm-deep);text-anchor:middle;letter-spacing:.02em}
.hall-map .hm-note{font-size:16px;letter-spacing:.08em;fill:var(--hm-soft);text-anchor:middle}
/* The couple's page: whose side each table is for, and a line round it that fills as people sit there. */
.hall-map .hm-t.is-bride .hm-body{fill:var(--hm-bride-wash);stroke:var(--hm-bride)}
.hall-map .hm-t.is-groom .hm-body{fill:var(--hm-groom-wash);stroke:var(--hm-groom)}
.hall-map .hm-t.is-empty .hm-body{stroke:var(--hm-soft);stroke-width:2.5;stroke-dasharray:7 6}
.hall-map .hm-t.is-off .hm-body{fill:none;stroke:var(--hm-line);stroke-width:2;stroke-dasharray:3 6}
.hall-map .hm-t.is-off .hm-num{fill:var(--hm-line)}
.hall-map .hm-ring{fill:none;stroke:var(--hm-gold);stroke-width:8;stroke-linecap:round;stroke-dasharray:var(--p) 100;pointer-events:none}
.hall-map .hm-t.is-bride .hm-ring{stroke:var(--hm-bride)}
.hall-map .hm-t.is-groom .hm-ring{stroke:var(--hm-groom)}
.hall-map .hm-t.is-over .hm-ring{stroke:var(--hm-over)}
.hall-map .hm-t,.hall-map .hm-feat,.hall-map .hm-names,.hall-map .hm-note{transition:opacity .35s ease}
.hall-map .hm-pop{transform-box:fill-box;transform-origin:center;transition:transform .5s var(--hm-back)}
.hall-map.is-live .hm-t{cursor:pointer;outline:none}
@media (hover:hover){.hall-map.is-live .hm-t:hover .hm-pop{transform:scale(1.08)}}
.hall-map.is-live .hm-t:focus-visible .hm-body{stroke:var(--hm-gold);stroke-width:5}
.hall-map.has-pick .hm-t:not(.is-picked),.hall-map.has-pick .hm-feat,.hall-map.has-pick .hm-names,.hall-map.has-pick .hm-note{opacity:.28}
.hall-map .hm-t.is-near .hm-pop{transform:scale(1.1)}
.hall-map .hm-t.is-picked .hm-pop{transform:scale(1.16)}
.hall-map .hm-t.is-picked .hm-body{stroke-width:5;filter:drop-shadow(0 8px 10px rgba(46,36,23,.32))}
.hall-map .hm-t.is-changed .hm-ring{animation:hm-ring-move 1s var(--hm-ease) both}
.hall-map .hm-t.is-changed .hm-pop{animation:hm-bump .8s var(--hm-back)}
@keyframes hm-ring-move{from{stroke-dasharray:var(--from) 100}to{stroke-dasharray:var(--p) 100}}
@keyframes hm-bump{0%{transform:scale(1)}35%{transform:scale(1.22)}100%{transform:scale(1)}}
/* Drawn in: the walls, then the hall, then the tables from the corridor doors inwards. */
.hall-map.is-armed .hm-wall{stroke-dasharray:1 1;stroke-dashoffset:1}
.hall-map.is-armed .hm-feat,.hall-map.is-armed .hm-doors,.hall-map.is-armed .hm-corridor,.hall-map.is-armed .hm-t,.hall-map.is-armed .hm-names,.hall-map.is-armed .hm-note{opacity:0}
.hall-map.is-playing .hm-wall{animation:hm-draw 1.2s cubic-bezier(.65,0,.35,1) forwards}
.hall-map.is-playing .hm-feat{animation:hm-rise .8s var(--hm-ease) calc(.3s + var(--d,0ms)) both}
.hall-map.is-playing .hm-doors,.hall-map.is-playing .hm-corridor{animation:hm-fade .6s ease .7s both}
.hall-map.is-playing .hm-t{animation:hm-fade .35s ease calc(.55s + var(--d,0ms)) both}
.hall-map.is-playing .hm-t .hm-pop{animation:hm-pop .7s var(--hm-back) calc(.55s + var(--d,0ms)) both}
.hall-map.is-playing .hm-t .hm-ring{animation:hm-ring-in 1.2s var(--hm-ease) calc(1.05s + var(--d,0ms)) both}
.hall-map.is-playing .hm-names,.hall-map.is-playing .hm-note{animation:hm-fade .9s ease 1.2s both}
@keyframes hm-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes hm-fade{from{opacity:0}to{opacity:1}}
@keyframes hm-rise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@keyframes hm-pop{from{transform:scale(.3)}}
@keyframes hm-ring-in{from{stroke-dasharray:0 100}to{stroke-dasharray:var(--p) 100}}
/* A guest's own table: the hall dims around it, it turns gold, rings spread from it and its label drops on. */
.hall-map .hm-dim{fill:var(--hm-dim);opacity:0;transition:opacity 1.2s ease;pointer-events:none}
.hall-map.is-lit .hm-dim{opacity:.3}
.hall-map .hm-me .hm-body{transition:fill .6s ease,stroke .6s ease}
.hall-map.is-found .hm-me .hm-body{fill:var(--hm-found);stroke:#fff6e2;stroke-width:4.5;filter:drop-shadow(0 0 14px rgba(255,214,128,.85))}
.hall-map.is-found .hm-me .hm-seam{stroke:#fff4dc}
.hall-map.is-found .hm-me .hm-num{fill:#3b2a10;font-size:34px}
.hall-map.is-found .hm-me .hm-pop{transform:scale(1.12);animation:hm-found 1.1s var(--hm-back) both}
@keyframes hm-found{0%{transform:scale(1)}45%{transform:scale(1.34)}100%{transform:scale(1.12)}}
.hall-map .hm-ripple{fill:none;stroke:#f3d9a0;stroke-width:3;vector-effect:non-scaling-stroke;opacity:0;transform-box:fill-box;transform-origin:center;pointer-events:none}
.hall-map.is-found .hm-ripple{animation:hm-ripple 2.7s cubic-bezier(.22,.61,.36,1) .5s infinite}
.hall-map.is-found .hm-ripple:nth-child(2){animation-delay:1.4s}
.hall-map.is-found .hm-ripple:nth-child(3){animation-delay:2.3s}
@keyframes hm-ripple{0%{opacity:.95;transform:scale(1)}100%{opacity:0;transform:scale(2.4)}}
.hall-map .hm-pin{pointer-events:none}
.hall-map .hm-pin-in{opacity:0}
.hall-map.is-found .hm-pin-in{opacity:1;animation:hm-drop .9s var(--hm-back) .45s both,hm-bob 3.2s ease-in-out 1.4s infinite}
.hall-map .hm-pin.is-below .hm-pin-in{animation-name:hm-lift,hm-bob}
.hall-map .hm-pin rect,.hall-map .hm-pin-tail{fill:#fffaf2;stroke:none}
.hall-map .hm-pin rect{filter:drop-shadow(0 6px 12px rgba(20,14,6,.35))}
.hall-map .hm-pin text{font-size:32px;fill:var(--hm-deep);text-anchor:middle;letter-spacing:.03em}
@keyframes hm-drop{from{opacity:0;transform:translateY(-46px) scale(.8)}to{opacity:1;transform:none}}
@keyframes hm-lift{from{opacity:0;transform:translateY(46px) scale(.8)}to{opacity:1;transform:none}}
@keyframes hm-bob{0%,100%{transform:none}50%{transform:translateY(-6px)}}
.hall-map .hm-tip{pointer-events:none}
.hall-map .hm-tip rect{fill:var(--hm-ink)}
.hall-map .hm-tip text{font-size:28px;fill:#fffaf2;text-anchor:middle}
html:lang(si) .hall-map .hm-label,html:lang(si) .hall-map .hm-corridor,html:lang(si) .hall-map .hm-note,html:lang(si) .hall-map .hm-pin text,html:lang(si) .hall-map .hm-tip text{font-family:NotoSinhala,Manrope,sans-serif;letter-spacing:0}
html:lang(si) .hall-map .hm-names{font-family:SinhalaSerif,Georgia,serif}
@media (prefers-reduced-motion:reduce){.hall-map,.hall-map *{animation:none!important;transition:none!important}}`;
  // Put once into the page that draws the hall.
  function addStyle() {
    if (document.getElementById('hall-map-style')) return;
    const el = document.createElement('style');
    el.id = 'hall-map-style'; el.textContent = STYLE;
    (document.head || document.documentElement).appendChild(el);
  }
  addStyle();

  window.TableMap = {Z, esc, clamp, VIEWBOX, WALL, DOOR, LABELS, TABLES, NUMBERS, STYLE, find, hall, fit, reveal, tip};
})();
