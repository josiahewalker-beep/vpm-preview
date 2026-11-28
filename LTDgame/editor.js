/* Hotspot editor (dev tool). Press E (or click EDIT, top-left) to open; Esc or EXIT to close.
   Edits change the live game immediately, are kept in this browser, and — on the published page — are saved to
   the page's database so Claude can read them and bake them into hotspots.js.
   Disabled automatically when config.devTools is false (ship build).

   Shapes: a plain rectangle [x, y, w, h]; an angled shape {p: ring}; or a multi-part shape / shape with holes
   {rings: [ring, ring, ...]} (even-odd fill). A ring is a list of [x, y] corners. "deleted" removes the hotspot. */
(function () {
  'use strict';
  const E = window.__engine;
  if (!E || !E.CFG.devTools) return;
  const $ = id => document.getElementById(id);

  const VIEWS = [
    ['day', 'Day street'], ['pebbles', 'Pebbles close-up'], ['fusebox', 'Fuse box'], ['ext', 'Hardware store: outside'],
    ['int', 'Hardware store: inside'], ['boombox', 'Boombox'], ['spray', 'Spray cans'], ['trash', 'Trash can'],
    ['night', 'Night street'], ['copext', 'Police car: outside'], ['copint', 'Police car: inside']
  ];
  // the states of each scene that change which hotspots exist (name, flag patch)
  const STATES = {
    day:     [['Start', {}], ['Pebbles taken', { pebblesCollected: true }]],
    pebbles: [['Start', {}], ['Pebbles taken', { pebblesCollected: true }]],
    fusebox: [['Closed', {}], ['Opened', { fuseBoxOpened: true }], ['Fuse installed', { fuseBoxOpened: true, fuseInstalled: true }]],
    ext:     [['Start', {}]],
    int:     [['Grabber on wall', {}], ['Grabber taken', { grabberCollected: true }]],
    boombox: [['Start', {}]],
    spray:   [['Start', {}]],
    trash:   [['Wine bottle in', {}], ['Wine out, fuse showing', { wineOut: true }]],
    night:   [['Both officers', {}],
              ['Flashlight officer gone, keys down', { officerStartled: true, keysDropped: true }],
              ['Door officer gone', { officerStartled: true, keysDropped: true, keysCollected: true, officerLeft: true }]],
    copext:  [['Start', {}]],
    copint:  [['Uniform on seat', {}], ['Uniform taken', { uniformWorn: true }]]
  };

  let active = false, snap = null, curView = 'day', curState = 0, sel = null, drag = null;
  let selV = null;                                   // selected corner: {r: ring index, i: point index}
  const undo = [];

  // ---------------------------------------------------------------- UI
  const root = document.createElement('div');
  root.id = 'editor';
  root.innerHTML =
    '<div id="ed-top">' +
      '<div class="ed-row"><b class="ed-title">HOTSPOT EDITOR</b>' +
        '<label>Scene <select id="ed-view"></select></label>' +
        '<span id="ed-states"></span>' +
        '<button id="ed-exit" class="ed-btn ed-warn">EXIT (Esc)</button></div>' +
      '<div class="ed-row"><label>Hotspot <select id="ed-pick"></select></label>' +
        '<button id="ed-prev" class="ed-btn">◀</button><button id="ed-next" class="ed-btn">▶</button>' +
        '<button id="ed-shape" class="ed-btn">Make angled shape</button>' +
        '<button id="ed-addpt" class="ed-btn">+ Point</button><button id="ed-rmpt" class="ed-btn">− Point</button>' +
        '<span class="ed-help">Drag a box/shape to move · yellow handles resize (angled: drag each corner) · arrows nudge (Shift = 10) · ⌘Z undo</span></div>' +
    '</div>' +
    '<div id="ed-art"></div>' +
    '<div id="ed-bottom">' +
      '<div class="ed-row"><b id="ed-name">Select a hotspot</b><span id="ed-key"></span></div>' +
      '<div class="ed-row">' +
        '<label>X <input id="ed-x" type="number" step="1"></label><label>Y <input id="ed-y" type="number" step="1"></label>' +
        '<label>W <input id="ed-w" type="number" step="1"></label><label>H <input id="ed-h" type="number" step="1"></label>' +
        '<button id="ed-delete" class="ed-btn ed-warn2">Delete hotspot</button><button id="ed-reset" class="ed-btn">Reset this</button><button id="ed-resetview" class="ed-btn">Reset whole scene</button>' +
        '<button id="ed-undo" class="ed-btn">Undo</button><button id="ed-copy" class="ed-btn">Copy all edits</button></div>' +
      '<div class="ed-row"><span id="ed-status">…</span></div>' +
      '<textarea id="ed-json" readonly></textarea>' +
    '</div>';
  $('game').appendChild(root);

  const btn = document.createElement('button');
  btn.id = 'edit-btn'; btn.textContent = '✎ EDIT'; btn.title = 'Hotspot editor (E)';
  const wanted = location.hash === '#edit';                 // the editor is not part of dev mode: its button and key are there only when the page was opened with #edit
  if (!wanted) btn.style.display = 'none';
  $('game').appendChild(btn);

  VIEWS.forEach(([id, name]) => { const o = document.createElement('option'); o.value = id; o.textContent = name; $('ed-view').appendChild(o); });

  E.hooks.status = t => { const el = $('ed-status'); if (el) el.textContent = t; };

  // ---------------------------------------------------------------- geometry helpers
  const NS = 'http://www.w3.org/2000/svg';
  const cloneR = rs => rs.map(r => r.map(p => p.slice()));
  function bboxOf(rings) {
    const flat = [].concat.apply([], rings);
    const xs = flat.map(p => p[0]), ys = flat.map(p => p[1]);
    const x = Math.min.apply(null, xs), y = Math.min.apply(null, ys);
    return { x, y, w: Math.max.apply(null, xs) - x, h: Math.max.apply(null, ys) - y };
  }
  const countPts = rings => rings.reduce((n, r) => n + r.length, 0);
  // saved form of a hotspot's current shape (for undo): null = coded default
  const savedRings = rings => rings.length === 1 ? { p: rings[0].map(p => p.slice()) } : { rings: cloneR(rings) };
  const val = h => h.deleted ? 'deleted' : (h.isDefault ? null : (h.rings ? savedRings(h.rings) : [h.x, h.y, h.w, h.h]));
  const cornersOf = h => [[[h.x, h.y], [h.x + h.w, h.y], [h.x + h.w, h.y + h.h], [h.x, h.y + h.h]]];
  const hue = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };
  function find(key) { return E.lastHotspots().find(h => h.key === key); }

  // ---------------------------------------------------------------- open / close
  function open() {
    if (active) return;
    active = true;
    snap = E.snapshot();
    E.setEditing(true);
    root.classList.add('on');
    const start = (snap.stack && snap.stack[snap.stack.length - 1]);
    curView = VIEWS.some(v => v[0] === start) ? start : curView;
    load(curView, 0);
  }
  function close() {
    if (!active) return;
    active = false;
    E.setEditing(false);
    root.classList.remove('on');
    $('ed-json').style.display = 'none';
    E.restore(snap);
  }
  function toggle() { active ? close() : open(); }

  function load(view, stateIdx) {
    curView = view; curState = stateIdx; sel = null; selV = null;
    $('ed-view').value = view;
    const st = STATES[view] || [['Start', {}]];
    const box = $('ed-states'); box.innerHTML = '';
    st.forEach(([name], i) => {
      const b = document.createElement('button');
      b.className = 'ed-chip' + (i === stateIdx ? ' on' : '');
      b.textContent = name;
      b.addEventListener('click', () => load(view, i));
      box.appendChild(b);
    });
    E.showEditView(view, st[stateIdx][1]).then(rebuild);
  }
  const reload = () => E.showEditView(curView, (STATES[curView] || [['', {}]])[curState][1]).then(rebuild);

  // ---------------------------------------------------------------- boxes
  function rebuild() {
    if (!active) return;
    const art = $('ed-art'); art.innerHTML = '';
    const list = E.lastHotspots();
    const pick = $('ed-pick'); pick.innerHTML = '';
    list.forEach(h => {
      const o = document.createElement('option'); o.value = h.key;
      o.textContent = (h.deleted ? '✕ ' : '') + h.label + (h.deleted ? '  (deleted)' : (h.isDefault ? '' : '  ✎')); pick.appendChild(o);
    });
    list.forEach(h => art.appendChild(makeBox(h)));
    if (sel && !find(sel)) sel = null;
    if (!sel && list.length) sel = list[list.length - 1].key;   // smallest = on top
    refreshSel();
  }

  function makeBox(h) {
    if (h.rings && !h.deleted) return makeShape(h);
    const b = document.createElement('div');
    b.className = 'ed-box' + (h.deleted ? ' gone' : '');
    b.dataset.key = h.key;
    const c = hue(h.label);
    b.style.borderColor = 'hsl(' + c + ',90%,62%)';
    b.style.background = 'hsla(' + c + ',90%,55%,.18)';
    place(b, h);
    const sp = document.createElement('span'); sp.textContent = (h.deleted ? '✕ DELETED: ' : '') + h.label; b.appendChild(sp);
    if (h.deleted) { b.addEventListener('pointerdown', ev => { ev.preventDefault(); sel = h.key; refreshSel(); }); return b; }
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(d => {
      const hd = document.createElement('i'); hd.className = 'ed-h ed-h-' + d; hd.dataset.d = d;
      hd.addEventListener('pointerdown', e => startDrag(e, h.key, d));
      b.appendChild(hd);
    });
    b.addEventListener('pointerdown', e => { if (e.target.classList.contains('ed-h')) return; startDrag(e, h.key, 'move'); });
    return b;
  }
  function place(b, r) { b.style.left = r.x + 'px'; b.style.top = r.y + 'px'; b.style.width = r.w + 'px'; b.style.height = r.h + 'px'; }

  // angled / multi-part shape: one SVG path (even-odd) plus a draggable handle per corner
  function makeShape(h) {
    const w = document.createElement('div');
    w.className = 'ed-polywrap'; w.dataset.key = h.key;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', 1280); svg.setAttribute('height', 720); svg.setAttribute('viewBox', '0 0 1280 720');
    const c = hue(h.label);
    const pg = document.createElementNS(NS, 'path');
    pg.setAttribute('class', 'ed-pg'); pg.setAttribute('fill-rule', 'evenodd');
    pg.style.stroke = 'hsl(' + c + ',90%,62%)'; pg.style.fill = 'hsla(' + c + ',90%,55%,.18)';
    pg.addEventListener('pointerdown', ev => startDrag(ev, h.key, 'move'));
    svg.appendChild(pg);
    const tx = document.createElementNS(NS, 'text'); tx.setAttribute('class', 'ed-pt'); tx.textContent = h.label; svg.appendChild(tx);
    h.rings.forEach((ring, ri) => ring.forEach((p, i) => {
      const cr = document.createElementNS(NS, 'circle');
      cr.setAttribute('class', 'ed-vx'); cr.setAttribute('r', 8); cr.dataset.r = ri; cr.dataset.i = i;
      cr.addEventListener('pointerdown', ev => { selV = { r: ri, i }; startDrag(ev, h.key, 'v' + ri + '_' + i); });
      svg.appendChild(cr);
    }));
    w.appendChild(svg);
    fillShape(w, h);
    return w;
  }
  function fillShape(w, h) {
    w.querySelector('path').setAttribute('d', h.rings.map(r => 'M' + r.map(p => p[0] + ' ' + p[1]).join(' L') + ' Z').join(' '));
    const t = w.querySelector('text'); t.setAttribute('x', Math.round(h.x) + 4); t.setAttribute('y', Math.round(h.y) + 14);
    w.querySelectorAll('circle').forEach(cr => {
      const p = h.rings[+cr.dataset.r] && h.rings[+cr.dataset.r][+cr.dataset.i];
      if (p) { cr.setAttribute('cx', p[0]); cr.setAttribute('cy', p[1]); }
      cr.classList.toggle('selv', !!selV && +cr.dataset.r === selV.r && +cr.dataset.i === selV.i);
    });
  }

  const canRemovePoint = h => h.rings.some(r => r.length > 3);
  function refreshSel() {
    if (armKey && armKey.indexOf('del:') === 0 && armKey !== 'del:' + sel) { armKey = null; $('ed-delete').classList.remove('armed'); }
    document.querySelectorAll('.ed-box, .ed-polywrap').forEach(b => b.classList.toggle('sel', b.dataset.key === sel));
    const h = sel && find(sel);
    if (!h || !h.rings) selV = null;
    document.querySelectorAll('.ed-polywrap').forEach(w => { const hh = find(w.dataset.key); if (hh && hh.rings) fillShape(w, hh); });
    $('ed-shape').textContent = h && h.rings ? 'Make rectangle' : 'Make angled shape';
    $('ed-shape').disabled = !h || h.deleted;
    $('ed-addpt').disabled = !h || !h.rings;
    $('ed-rmpt').disabled = !h || !h.rings || !canRemovePoint(h);
    $('ed-name').textContent = h ? h.label : 'Select a hotspot';
    let kind = '';
    if (h) {
      if (h.deleted) kind = '  · DELETED (not in the game)';
      else if (h.rings) kind = h.rings.length === 1 ? '  · angled shape, ' + h.rings[0].length + ' points' : '  · multi-part shape (' + h.rings.length + ' outlines, ' + countPts(h.rings) + ' points)';
      else kind = h.isDefault ? '  · default size' : '  · edited';
    }
    $('ed-key').textContent = h ? '  (' + h.key + ')' + kind : '';
    if (!(armKey && armKey.indexOf('del:') === 0)) $('ed-delete').textContent = h && h.deleted ? 'Restore hotspot' : 'Delete hotspot';
    $('ed-delete').disabled = !h;
    if (h) { $('ed-pick').value = sel; fillInputs(h); }
    ['ed-x', 'ed-y', 'ed-w', 'ed-h'].forEach(id => { $(id).disabled = !h || h.deleted; });
  }
  function fillInputs(h) {
    $('ed-x').value = Math.round(h.x); $('ed-y').value = Math.round(h.y); $('ed-w').value = Math.round(h.w); $('ed-h').value = Math.round(h.h);
  }

  // ---------------------------------------------------------------- editing
  function artPoint(e) {
    const r = $('game').getBoundingClientRect(), k = E.scale();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k - 152 };
  }
  function clamp(r) {
    let { x, y, w, h } = r;
    w = Math.max(8, Math.min(1280, w)); h = Math.max(8, Math.min(720, h));
    x = Math.max(0, Math.min(1280 - w, x)); y = Math.max(0, Math.min(720 - h, y));
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }
  function commitRect(key, r) {
    const c = clamp(r);
    E.setRect(key, [c.x, c.y, c.w, c.h]);
    const h = find(key);
    if (h) { Object.assign(h, c, { isDefault: false, rings: null }); }
    const b = document.querySelector('.ed-box[data-key="' + CSS.escape(key) + '"]');
    if (b) place(b, c);
    return c;
  }
  function commitShape(key, rings) {
    const cl = rings.map(r => r.map(p => [Math.round(Math.max(0, Math.min(1280, p[0]))), Math.round(Math.max(0, Math.min(720, p[1])))]));
    E.setRect(key, savedRings(cl));
    const h = find(key);
    if (h) Object.assign(h, bboxOf(cl), { rings: cl, isDefault: false });
    const w = document.querySelector('.ed-polywrap[data-key="' + CSS.escape(key) + '"]');
    if (w && h) fillShape(w, h);
    return h;
  }

  function startDrag(e, key, mode) {
    e.preventDefault(); e.stopPropagation();
    sel = key; refreshSel();
    const h = find(key);
    drag = { key, mode, start: artPoint(e), orig: { x: h.x, y: h.y, w: h.w, h: h.h, rings: h.rings ? cloneR(h.rings) : null }, prev: val(h), moved: false };
    try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* window-level listeners below keep the drag going anyway */ }
    const move = ev => {
      const p = artPoint(ev), dx = p.x - drag.start.x, dy = p.y - drag.start.y, o = drag.orig;
      if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
      if (o.rings) {                                            // angled / multi-part shape
        let rs;
        if (drag.mode === 'move') {
          const sx = Math.max(-o.x, Math.min(1280 - (o.x + o.w), dx)), sy = Math.max(-o.y, Math.min(720 - (o.y + o.h), dy));
          rs = o.rings.map(r => r.map(q => [q[0] + sx, q[1] + sy]));
        } else {
          const m = /^v(\d+)_(\d+)$/.exec(drag.mode), ri = +m[1], i = +m[2];
          rs = cloneR(o.rings); rs[ri][i] = [o.rings[ri][i][0] + dx, o.rings[ri][i][1] + dy];
        }
        fillInputs(commitShape(drag.key, rs));
        return;
      }
      let r = { x: o.x, y: o.y, w: o.w, h: o.h };
      if (drag.mode === 'move') { r.x = o.x + dx; r.y = o.y + dy; }
      else {
        const d = drag.mode;
        if (d.includes('e')) r.w = o.w + dx;
        if (d.includes('s')) r.h = o.h + dy;
        if (d.includes('w')) { r.x = o.x + dx; r.w = o.w - dx; }
        if (d.includes('n')) { r.y = o.y + dy; r.h = o.h - dy; }
      }
      fillInputs(commitRect(drag.key, r));
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (drag && drag.moved) { undo.push({ key: drag.key, prev: drag.prev }); E.saveEdits(); }
      drag = null;
      refreshSel();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function nudge(dx, dy) {
    const h = sel && find(sel); if (!h || h.deleted) return;
    undo.push({ key: sel, prev: val(h) });
    if (h.rings) {
      const sx = Math.max(-h.x, Math.min(1280 - (h.x + h.w), dx)), sy = Math.max(-h.y, Math.min(720 - (h.y + h.h), dy));
      commitShape(sel, h.rings.map(r => r.map(q => [q[0] + sx, q[1] + sy])));
    } else commitRect(sel, { x: h.x + dx, y: h.y + dy, w: h.w, h: h.h });
    fillInputs(find(sel)); E.saveEdits(); refreshSel();
  }
  function fromInputs() {
    const h = sel && find(sel); if (!h || h.deleted) return;
    undo.push({ key: sel, prev: val(h) });
    const nx = +$('ed-x').value, ny = +$('ed-y').value, nw = Math.max(8, +$('ed-w').value), nh = Math.max(8, +$('ed-h').value);
    if (h.rings) {                                             // scale/move the whole shape into the typed box
      const ow = h.w || 1, oh = h.h || 1;
      commitShape(sel, h.rings.map(r => r.map(q => [nx + (q[0] - h.x) / ow * nw, ny + (q[1] - h.y) / oh * nh])));
    } else commitRect(sel, { x: nx, y: ny, w: nw, h: nh });
    E.saveEdits(); refreshSel();
  }

  // rectangle <-> angled shape, and corner points
  function toggleShape() {
    const h = sel && find(sel); if (!h || h.deleted) return;
    undo.push({ key: sel, prev: val(h) });
    const wasShape = !!h.rings;
    if (wasShape) commitRect(sel, { x: h.x, y: h.y, w: h.w, h: h.h });
    else commitShape(sel, cornersOf(h));
    E.saveEdits(); selV = null;
    E.hooks.status(wasShape ? 'Back to a rectangle.' : 'Angled shape: drag each yellow corner. Use + Point to add more corners.');
    rebuild();
  }
  function addPoint() {
    const h = sel && find(sel); if (!h || !h.rings) return;
    const ri = selV ? selV.r : 0;
    let i = selV ? selV.i : null;
    const ring = h.rings[ri], n = ring.length;
    if (i == null) {                                           // no corner selected: split the longest edge
      let best = -1; i = 0;
      ring.forEach((p, k) => { const q = ring[(k + 1) % n], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > best) { best = d; i = k; } });
    }
    const a = ring[i], b = ring[(i + 1) % n];
    undo.push({ key: sel, prev: val(h) });
    const rs = cloneR(h.rings); rs[ri].splice(i + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    commitShape(sel, rs); selV = { r: ri, i: i + 1 }; E.saveEdits(); rebuild();
  }
  function removePoint() {
    const h = sel && find(sel); if (!h || !h.rings || !canRemovePoint(h)) return;
    const ri = selV ? selV.r : h.rings.findIndex(r => r.length > 3);
    if (h.rings[ri].length <= 3) return;
    const i = selV ? selV.i : h.rings[ri].length - 1;
    undo.push({ key: sel, prev: val(h) });
    const rs = cloneR(h.rings); rs[ri].splice(i, 1);
    commitShape(sel, rs); selV = null; E.saveEdits(); rebuild();
  }

  function resetKey(key) {
    const h = find(key);
    if (h && !h.isDefault) undo.push({ key, prev: val(h) });
    E.clearRect(key);
  }
  // two-step confirm: first call arms the button for 3 s and returns false; a second call within that time returns true
  let armKey = null, armTimer = null;
  function armed(key, button, armedText, normalText) {
    if (armKey === key) { disarm(button, normalText); return true; }
    armKey = key;
    button.textContent = armedText; button.classList.add('armed');
    clearTimeout(armTimer);
    armTimer = setTimeout(() => disarm(button, normalText), 3000);
    return false;
  }
  function disarm(button, normalText) {
    armKey = null; clearTimeout(armTimer);
    button.classList.remove('armed'); button.textContent = normalText;
    refreshSel();
  }
  function toggleDelete() {
    const h = sel && find(sel); if (!h) return;
    if (h.deleted) { undo.push({ key: sel, prev: 'deleted' }); E.clearRect(sel); }
    else {
      // browser pop-ups (confirm) are blocked inside the published page, so confirm with a second click instead
      if (!armed('del:' + sel, $('ed-delete'), 'Click again to delete', 'Delete hotspot')) return;
      undo.push({ key: sel, prev: val(h) });
      E.setRect(sel, 'deleted');
    }
    afterReset();
  }
  function afterReset() { E.saveEdits(); reload(); }
  function doUndo() {
    const u = undo.pop(); if (!u) return;
    if (u.prev) E.setRect(u.key, u.prev); else E.clearRect(u.key);
    E.saveEdits();
    reload();
  }

  // ---------------------------------------------------------------- wiring
  $('ed-view').addEventListener('change', e => load(e.target.value, 0));
  $('ed-exit').addEventListener('click', close);
  btn.addEventListener('click', toggle);
  $('ed-pick').addEventListener('change', e => { sel = e.target.value; selV = null; refreshSel(); });
  const cycle = d => { const l = E.lastHotspots(); if (!l.length) return; const i = Math.max(0, l.findIndex(h => h.key === sel)); sel = l[(i + d + l.length) % l.length].key; selV = null; refreshSel(); };
  $('ed-prev').addEventListener('click', () => cycle(-1));
  $('ed-next').addEventListener('click', () => cycle(1));
  ['ed-x', 'ed-y', 'ed-w', 'ed-h'].forEach(id => $(id).addEventListener('change', fromInputs));
  $('ed-delete').addEventListener('click', toggleDelete);
  $('ed-shape').addEventListener('click', toggleShape);
  $('ed-addpt').addEventListener('click', addPoint);
  $('ed-rmpt').addEventListener('click', removePoint);
  $('ed-reset').addEventListener('click', () => { if (sel) { resetKey(sel); afterReset(); } });
  $('ed-resetview').addEventListener('click', () => {
    if (!armed('resetview:' + curView, $('ed-resetview'), 'Click again to reset the whole scene', 'Reset whole scene')) return;
    Object.keys(E.getRects()).filter(k => k.indexOf(curView + ':') === 0).forEach(k => E.clearRect(k));
    afterReset();
  });
  $('ed-undo').addEventListener('click', doUndo);
  $('ed-copy').addEventListener('click', () => {
    const txt = JSON.stringify(E.exportRects(), null, 1);
    const ta = $('ed-json'); ta.value = txt; ta.style.display = 'block'; ta.select();
    try { navigator.clipboard.writeText(txt).then(() => E.hooks.status('Copied to the clipboard'), () => E.hooks.status('Select the text below and copy it')); }
    catch (e) { E.hooks.status('Select the text below and copy it'); }
  });

  window.addEventListener('keydown', e => {
    const typing = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (!active) { if (wanted && !typing && (e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey) toggle(); return; }
    if (e.key === 'Escape') { close(); return; }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); doUndo(); return; }
    if (typing) return;
    const n = e.shiftKey ? 10 : 1;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); toggleDelete(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-n, 0); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(n, 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -n); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, n); }
    else if (e.key === 'Tab') { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
  });

  E.hooks.onDraw = () => { if (active) rebuild(); };
  window.__editor = { toggle, open, close };
  if (location.hash === '#edit') setTimeout(open, 600);
})();
