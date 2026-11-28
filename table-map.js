/* The hall, drawn. One drawing for the couple's Tables page (where they build the room and seat their
   guests) and for a guest's own invitation on the wedding morning, where it shows their table in gold
   with a dotted line to it from the entrance. The guest sees it only once the couple have said the room
   matches the hall; until then the invitation gives them their table number and how to find it.

   Everything is in the plan's own units, 900 wide and 1040 tall: the walls, the floor inside them,
   and each piece placed on it. A room is {size, tables, items}: size is how far apart the round tables
   are set, tables are {key, n, seats, shape, x, y, rot, couple}, items are {key, kind, x, y, k, rot}. */
(() => {
  'use strict';
  const Z = '‍';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const WALL = {x0: 16, y0: 16, x1: 884, y1: 1024};
  const ROOM = {x0: 36, y0: 36, x1: 864, y1: 1004};
  // The pieces that are not tables: their size on the plan, their name in each language, and what the
  // couple can do with them while building.
  const FEAT = {
    stage: {w: 320, h: 70, en: 'STAGE & PORUWA', si: 'වේදිකාව සහ පෝරුව', name: 'Stage & Poruwa', icon: 'i-stage', sizes: true, turn: true},
    dance: {w: 230, h: 130, en: 'DANCE FLOOR', si: 'නැටුම් බිම', name: 'Dance floor', icon: 'i-dance', sizes: true, turn: true},
    bar: {w: 170, h: 46, en: 'BAR', si: 'බාර් එක', name: 'Bar', icon: 'i-bar', sizes: true, turn: true},
    entrance: {w: 120, h: 66, en: 'ENTRANCE', si: 'ප්' + Z + 'රවේශය', name: 'Entrance', icon: 'i-door', sizes: false, turn: false}
  };
  const LABELS = {
    en: {couple: 'Naveen & Dulanjani', table: n => `Table ${n}`, yours: 'Your table'},
    si: {couple: 'නවීන් සහ දුලංජනී', table: n => `මේස අංක ${n}`, yours: 'ඔබගේ මේසය'}
  };

  // A round table's drawn size follows from how far apart the tables are set.
  const geo = size => {
    const s = size || 154, r = Math.min(50, s * 0.3);
    return {s, r, ring: r * 1.36, dot: clamp(r * 0.16, 3.2, 8), num: r * 0.68, cnt: r * 0.28};
  };
  // A long table grows with its seats, half down each side.
  const longGeo = (t, count) => {
    const total = Math.max(t.seats, count || 0), per = Math.max(2, Math.ceil(total / 2)), len = per * 24 + 14, dep = 34;
    return {total, per, len, dep, w: t.rot ? dep : len, h: t.rot ? len : dep};
  };
  const boxAt = (x, y, w, h) => ({x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2});
  // The space a piece keeps clear. The entrance keeps its doorway clear too: the door, the swing of its
  // leaves and its name.
  const featBox = f => {
    if (f.kind === 'entrance') return [
      {x0: f.x - 90, y0: f.y - 78, x1: f.x + 90, y1: f.y + 33}, {x0: f.x - 33, y0: f.y - 90, x1: f.x + 80, y1: f.y + 90},
      {x0: f.x - 90, y0: f.y - 33, x1: f.x + 90, y1: f.y + 78}, {x0: f.x - 80, y0: f.y - 90, x1: f.x + 33, y1: f.y + 90}][(f.rot || 0) / 90];
    const d = FEAT[f.kind], k = f.k || 1, turned = (f.rot || 0) % 180 !== 0;
    return boxAt(f.x, f.y, (turned ? d.h : d.w) * k, (turned ? d.w : d.h) * k);
  };
  // Where a guest walks in: just inside the doors, whichever wall they are on.
  const doorPoint = f => { const a = (f.rot || 0) * Math.PI / 180; return [Math.round(f.x + 14 * Math.sin(a)), Math.round(f.y - 14 * Math.cos(a))]; };
  // How far from a table's centre the dotted line stops, so it ends at the table's edge.
  const reach = (t, size) => {
    if (t.couple) return 64;
    if (t.shape === 'long') { const L = longGeo(t); return Math.max(L.w, L.h) / 2 + 16; }
    return Math.max(geo(size).r * 1.15, 40) * 1.38 + 12;
  };

  // The walls and floor. While building, the hotel's own floor plan can lie faintly under everything, to
  // trace over, and the floor is dotted to show it is a canvas.
  function roomSVG(pid, opts = {}) {
    const {building = false, bg = null, fade = 0.35} = opts;
    const plan = building && bg ? `<image href="${esc(bg)}" x="16" y="16" width="868" height="1008" preserveAspectRatio="xMidYMid meet" opacity="${fade}"/>` : '';
    return `<defs><pattern id="parq-${pid}" width="26" height="26" patternUnits="userSpaceOnUse"><rect class="pq-a" width="26" height="26"/><path class="pq-b" d="M0 0h13v13H0zM13 13h13v13H13z"/></pattern>${building ? `<pattern id="dots-${pid}" width="20" height="20" patternUnits="userSpaceOnUse"><circle class="p-dot" cx="10" cy="10" r="1.5"/></pattern>` : ''}</defs>
  <rect class="p-room" x="16" y="16" width="868" height="1008" rx="22"/><rect class="p-inner" x="28" y="28" width="844" height="984" rx="14"/>${plan}${building && !bg ? `<rect x="28" y="28" width="844" height="984" rx="14" fill="url(#dots-${pid})"/>` : ''}`;
  }

  // A stage, dance floor, bar or entrance. On a guest's map it is plain; on the Tables page it can be
  // focused, chosen and dragged, and turns red while it sits on top of something else.
  function featureSVG(f, opts = {}) {
    const {guest = false, lang = 'en', pid = 'plan', selected = false, clash = false, building = false} = opts;
    const d = FEAT[f.kind], k = f.kind === 'entrance' ? 1 : (f.k || 1), rot = f.rot || 0, lc = guest ? 'gp-label' : 'p-label', label = esc(lang === 'si' ? d.si : d.en);
    const fs = (guest ? 26 : 15) * Math.min(1, k), cls = `${selected ? ' is-sel' : ''}${clash ? ' is-clash' : ''}`;
    const attrs = guest ? '' : ` data-item="${esc(f.key != null ? f.key : f.id)}" tabindex="${building ? 0 : -1}" role="button" aria-label="${esc(d.name)}${building ? '. Drag to move it, or press Enter to change it.' : ''}"`;
    if (f.kind === 'entrance') {
      // Its name sits just inside the door: above or below it on the top and bottom walls, running
      // along the wall on the sides, so it never reaches across the room into a table.
      const b = featBox(f), place = [`x="0" y="-44"`, `transform="translate(62 0) rotate(-90)" y="${(fs * 0.35).toFixed(1)}"`, `x="0" y="${(44 + fs * 0.72).toFixed(1)}"`, `transform="translate(-62 0) rotate(90)" y="${(fs * 0.35).toFixed(1)}"`][rot / 90];
      return `<g class="feat f-entrance${cls}"${attrs} transform="translate(${f.x} ${f.y})"><rect class="f-hit" x="${b.x0 - f.x}" y="${b.y0 - f.y}" width="${b.x1 - b.x0}" height="${b.y1 - b.y0}" rx="8"/><g transform="rotate(${rot})"><rect class="p-gap" x="-56" y="10" width="112" height="24"/><path class="p-door" d="M-50 26V-22A48 48 0 0 1 -2 26M50 26V-22A48 48 0 0 0 2 26"/></g><text class="${lc}" ${place} style="font-size:${fs}px">${label}</text></g>`;
    }
    const turned = rot % 180 !== 0, w = (turned ? d.h : d.w) * k, h = (turned ? d.w : d.h) * k;
    return `<g class="feat f-${f.kind}${cls}"${attrs} transform="translate(${f.x} ${f.y})"><rect class="${f.kind === 'dance' ? 'p-dance' : 'p-stage'}" x="${(-w / 2).toFixed(1)}" y="${(-h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${f.kind === 'dance' ? 8 : 10}"${f.kind === 'dance' ? ` style="fill:url(#parq-${pid})"` : ''}/><text class="${lc}" y="${(fs * 0.35).toFixed(1)}"${turned ? ' transform="rotate(-90)"' : ''} style="font-size:${fs.toFixed(1)}px">${label}</text></g>`;
  }

  // The room as a guest sees it: every table by number, the couple's with their names, their own table
  // lit in gold with their seats marked, and a dotted line to it from the entrance. With no table of
  // their own (mine empty) it is the plain plan with every number, as the hotel gets it.
  function plan(room, opts = {}) {
    const {lang = 'en', mine = null, people = 0, pid = 'guest'} = opts;
    const L = LABELS[lang] || LABELS.en, tables = (room.tables || []).filter(t => t.x != null), items = room.items || [];
    const me = tables.find(t => t.key === mine) || null, door = items.find(f => f.kind === 'entrance'), m = geo(room.size);
    let s = roomSVG(pid) + items.map(f => featureSVG(f, {guest: true, lang, pid})).join('');
    // The dotted line from the doors to their table, drawn under the tables.
    if (me && door) {
      const [dx, dy] = doorPoint(door), vx = me.x - dx, vy = me.y - dy, len = Math.hypot(vx, vy) || 1, r = Math.min(reach(me, room.size), len - 1);
      s += `<line class="gp-path" x1="${dx}" y1="${dy}" x2="${(me.x - vx / len * r).toFixed(1)}" y2="${(me.y - vy / len * r).toFixed(1)}"/>`;
    }
    tables.forEach(t => {
      const mineHere = me && me.key === t.key, key = esc(t.key);
      if (t.couple) {
        s += `<g class="gp-couple${mineHere ? ' gp-me' : ''}" data-gt="${key}" transform="translate(${t.x} ${t.y})"><rect class="gp-bar" x="-134" y="-24" width="268" height="48" rx="24"/><text class="gp-names" y="9">${esc(L.couple)}</text></g>`;
        return;
      }
      if (t.shape === 'long') {
        const LG = longGeo(t), fs = mineHere ? 30 : 22;
        s += `<g class="gp-tbl gp-long${mineHere ? ' gp-me' : ''}" data-gt="${key}" transform="translate(${t.x} ${t.y})">${mineHere ? `<rect class="gp-pulse" x="${-LG.w / 2}" y="${-LG.h / 2}" width="${LG.w}" height="${LG.h}" rx="10"/>` : ''}<rect class="disc" x="${-LG.w / 2}" y="${-LG.h / 2}" width="${LG.w}" height="${LG.h}" rx="8"/><text class="num" y="${(fs * 0.36).toFixed(1)}" style="font-size:${fs}px">${t.n}</text></g>`;
        return;
      }
      // Their own table is drawn a little larger, however many tables there are, so it reads on a phone.
      const rr = mineHere ? Math.max(m.r * 1.15, 40) : m.r, fs = mineHere ? Math.max(m.r * 0.95, 40) : m.r * 0.78;
      let seats = '';
      if (mineHere) {
        const total = Math.max(t.seats, people);
        for (let k = 0; k < total; k++) {
          const a = -Math.PI / 2 + k * 2 * Math.PI / total;
          seats += `<circle class="${k < people ? 'gp-myseat' : 'gp-otherseat'}" cx="${(Math.cos(a) * rr * 1.38).toFixed(1)}" cy="${(Math.sin(a) * rr * 1.38).toFixed(1)}" r="${clamp(rr * 0.18, 5, 9).toFixed(1)}"/>`;
        }
      }
      s += `<g class="gp-tbl${mineHere ? ' gp-me' : ''}" data-gt="${key}" transform="translate(${t.x} ${t.y})">${mineHere ? `<circle class="gp-pulse" r="${(rr + 2).toFixed(1)}"/>` : ''}${seats}<circle class="disc" r="${rr.toFixed(1)}"/><text class="num" y="${(fs * 0.36).toFixed(1)}" style="font-size:${fs.toFixed(1)}px">${t.n}</text></g>`;
    });
    return s + '<g class="gp-tip" style="display:none"></g>';
  }

  // A tap on a table of the guest's map names it in a small label above it.
  function tip(svg, room, key, opts = {}) {
    const {lang = 'en', mine = null} = opts, L = LABELS[lang] || LABELS.en, t = (room.tables || []).find(x => x.key === key), label = svg.querySelector('.gp-tip');
    if (!t || !label) return;
    const text = t.couple ? L.couple : (t.key === mine ? `${L.yours} · ${t.n}` : L.table(t.n));
    label.innerHTML = `<rect x="-100" y="-38" width="200" height="54" rx="14"/><text y="0">${esc(text)}</text>`;
    label.style.display = '';
    const w = Math.ceil(label.querySelector('text').getComputedTextLength()) + 44, r = label.querySelector('rect');
    r.setAttribute('x', -w / 2); r.setAttribute('width', w);
    const m = geo(room.size), lift = t.couple ? 44 : t.shape === 'long' ? longGeo(t).h / 2 + 30 : (t.key === mine ? Math.max(m.r * 1.15, 40) * 1.38 + 30 : m.r + 24);
    label.setAttribute('transform', `translate(${clamp(t.x, w / 2 + 20, 880 - w / 2)} ${Math.max(60, t.y - lift)})`);
  }

  window.TableMap = {Z, esc, clamp, WALL, ROOM, FEAT, LABELS, geo, longGeo, boxAt, featBox, doorPoint, reach, roomSVG, featureSVG, plan, tip};
})();
