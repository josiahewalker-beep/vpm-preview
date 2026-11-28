/* The end credits: they appear as she runs, starting on the song's keyboard melody (config.js finale.credits).
   The build: "THE END" strikes on over her head, a beat, the handwriting writes itself on under it. Then, in the layout of config finale.credits.look (Josiah's pick, B), the title rises and
   shrinks with the handwriting still under it while she shrinks and glides to the bottom, and the credits gather between them (art and music on the left, the cast on the right,
   'written and created by' centred below), ending with everything on screen together. All of it stays inside the picture. (With no look: one title row along the top, all above her head.)
   "THE END" is a picture in the title's blue lettering (assets/credits-theend.webp, tools/credits/make_the_end.py), the line under it is the letter's handwriting (assets/credits-font.js)
   and the credits are in the Clue card's type (assets/instr-font.js).
   Everything on screen is worked out from one number, t = song time - cue, so the credits follow the song's own clock and can be replayed from anywhere. */
(function () {
  'use strict';
  let run = null;                                            // { raf, host }
  const END = { w: 325, h: 120, lettersX: 33.5, lettersY: 33.8, lettersW: 258, lettersH: 44 };      // the "THE END" picture in css px: the image, and where its letters are inside it (the rest is glow)
  const clamp = (v, a, b) => Math.max(a == null ? 0 : a, Math.min(b == null ? 1 : b, v));
  const ease = u => u * u * (3 - 2 * u);
  const mix = (a, b, u) => a + (b - a) * u;
  const mk = (cls, text, parent) => { const d = document.createElement('div'); d.className = cls; if (text != null) d.textContent = text; if (parent) parent.appendChild(d); return d; };
  // the sign strikes on like the title's tubes: a flash, a drop-out, then it holds
  const strike = t => t < 0 ? 0 : t < .12 ? .7 : t < .22 ? .08 : t < .34 ? .9 : t < .44 ? .28 : clamp(.62 + (t - .44) * 1.3);
  const END_S = 16;                                          // everything has arrived by this many seconds after the cue
  const smoother = u => u * u * u * (u * (u * 6 - 15) + 10); // starts and lands softer than ease: for the one big move
  // where she stands and runs before the credits (stage px): her centre, and the ground under her feet. A look's `girl` says where that point goes and how big she becomes.
  const GIRL = { x: 912, y: 752 };
  // a look (config finale.credits.looks[C.look]) = a balanced arrangement: THE END with the handwriting UNDER it at the top, the girl shrunk and moved while it rises, the credits placed round her.
  // No look = the first layout (one title row along the top, everything above her head).
  const lookOf = C => (C.look && C.looks && C.looks[C.look]) || null;

  function build(C, host, A, girl) {
    const L = lookOf(C);
    const end = document.createElement('img'); end.className = 'cr-end'; end.alt = 'THE END'; end.src = C.theEnd || 'assets/credits-theend.webp'; host.appendChild(end);
    const line = mk('cr-script', null, host), ink = document.createElement('span'), base = document.createElement('i'); ink.textContent = C.lastLine; line.appendChild(ink); line.appendChild(base);
    const board = mk('cr-board', null, host), left = mk('cr-col cr-left', null, board), right = mk('cr-col cr-right', null, board);
    const block = p => mk('cr-block', null, p);
    const art = block(left); mk('cr-label', C.art[0], art); mk('cr-name', C.art[1], art);
    const music = block(left); mk('cr-label', C.music[0], music); mk('cr-name', C.music[1], music); if (C.music[2]) mk('cr-note', C.music[2], music);
    const cast = block(right), head = mk('cr-label cr-casthead', C.castHead, cast), grid = mk('cr-grid', null, cast);
    const rows = C.cast.map(r => [mk('cr-role', r[0], grid), mk('cr-actor', r[1], grid)]);
    const by = mk('cr-block cr-by', null, host); mk('cr-label', C.by[0], by); mk('cr-name', C.by[1], by);      // centred under both columns

    let big = null, small = null;                            // where "THE END" and the handwriting are at the start (big, stacked, in the middle) and once they have settled (one row at the top)
    const layout = () => {
      const w = line.offsetWidth, baseline = base.offsetTop;                      // the handwriting's natural size (config's font size, where its capitals match THE END's)
      const mid2 = (A.top + A.bottom) / 2;
      // big: THE END over the handwriting, the pair centred in the space; the handwriting no wider than the space
      const kl = Math.min(1, A.width / w), lineTop = END.lettersY + END.lettersH + 4, tall = lineTop + line.offsetHeight * kl, y = Math.max(A.top, mid2 - tall / 2);
      big = { end: [A.cx - END.w / 2, y, 1], line: [A.cx - w * kl / 2, y + lineTop, kl] };
      if (L) {                                                                    // a look: the title rises and shrinks, the handwriting stays centred under it
        const ke = L.endScale, ks = L.lineScale, lettersTop = L.endTop;
        small = { end: [L.cx - END.w / 2 * ke, lettersTop - END.lettersY * ke, ke], line: [L.cx - w * ks / 2, lettersTop + END.lettersH * ke + (L.lineGap != null ? L.lineGap : 2), ks] };
        [board, by].forEach(el => { el.style.left = (L.cx - L.boardW / 2) + 'px'; el.style.width = L.boardW + 'px'; });
        board.style.top = L.boardTop + 'px';
        by.style.top = (L.byTop != null ? L.byTop : L.boardTop + board.offsetHeight + (L.byGap != null ? L.byGap : 10)) + 'px';
        return;
      }
      // small: side by side, both at one scale (so their capitals still match), filling the width; the handwriting sits on THE END's baseline
      const gap = 14, k = Math.min(.66, (A.width - gap) / (END.lettersW + w)), total = END.lettersW * k + gap + w * k, x = A.cx - total / 2, lettersTop = A.top + 18,      // (the sign's glow stays inside the picture too)
            foot = lettersTop + END.lettersH * k;
      small = { end: [x - END.lettersX * k, lettersTop - END.lettersY * k, k], line: [x + END.lettersW * k + gap, foot - baseline * k, k] };
      board.style.top = (foot + (C.boardGapPx != null ? C.boardGapPx : 12)) + 'px';
      by.style.top = (foot + (C.boardGapPx != null ? C.boardGapPx : 12) + board.offsetHeight + (C.byGapPx != null ? C.byGapPx : 5)) + 'px';
    };
    const place = (el, a, b, u) => { el.style.transform = 'translate(' + mix(a[0], b[0], u).toFixed(2) + 'px,' + mix(a[1], b[1], u).toFixed(2) + 'px) scale(' + mix(a[2], b[2], u).toFixed(4) + ')'; };
    const show = (el, t, at) => { const u = ease(clamp((t - at) / .8)); el.style.opacity = u; el.style.transform = 'translateY(' + ((1 - u) * 7).toFixed(2) + 'px)'; };
    return { layout, render(t) {
      const m = L ? smoother(clamp((t - 5.3) / 2.0)) : ease(clamp((t - 5.6) / 1.3));
      place(end, big.end, small.end, m); place(line, big.line, small.line, m);
      if (girl) girl(L && L.girl && m > 0 ? { k: mix(1, L.girl.k, m), x: mix(GIRL.x, L.girl.x, m), y: mix(GIRL.y, L.girl.y, m), from: GIRL } : null);     // she makes way in the same movement
      end.style.opacity = strike(t);
      const w = clamp((t - 2.4) / 2.0);                      // after a beat the handwriting is written on from left to right
      ink.style.clipPath = w >= 1 ? 'none' : 'inset(-30% ' + ((1 - w) * 101).toFixed(2) + '% -30% -4%)'; line.style.opacity = w <= 0 ? 0 : 1;
      show(art, t, L ? 7.3 : 7.0); show(music, t, 9.0);
      show(head, t, 11.0); rows.forEach((r, i) => { const u = ease(clamp((t - 11.5 - i * .5) / .6)); r[0].style.opacity = u; r[1].style.opacity = u; });
      show(by, t, 14.4);
    } };
  }

  function stop() { if (!run) return; cancelAnimationFrame(run.raf); run.host.innerHTML = ''; run.host.style.cssText = ''; run.host.className = ''; if (run.o.girl) run.o.girl(null); run = null; }
  /* start({ cfg: config.finale.credits, clock: () => seconds into the song, cue: seconds, host, girl: place => {} (moves the running girl: {k, x, y, from} or null = where she was) }) */
  function start(o) {
    stop();
    const C = o.cfg || {}, host = o.host || document.getElementById('credits'); if (!host) return;
    const A = Object.assign({ cx: 982, top: 158, bottom: 336, width: 576 }, C.area || {});
    const L = lookOf(C);
    host.innerHTML = ''; host.style.cssText = '--cr-cx:' + A.cx + 'px; --cr-w:' + A.width + 'px' + (L && L.font ? '; font-size:' + L.font + 'px' : ''); host.className = L ? 'look look-' + C.look : '';
    const view = build(C, host, A, o.girl), cue = o.cue != null ? o.cue : (C.cueSec || 0), me = run = { raf: 0, host, o, cue, last: -1e9 };
    const fit = () => { if (run !== me) return; view.layout(); me.last = -1e9; };      // (again once the fonts and the picture have loaded)
    fit();
    try { Promise.all([document.fonts.load('40px "LTD Script"'), document.fonts.load('500 16px "LTD Instr"'), document.fonts.load('700 16px "LTD Instr"')]).then(fit, () => {}); } catch (e) {}
    const frame = () => {
      if (run !== me) return;
      const t = o.clock() - cue;
      host.style.visibility = t < 0 ? 'hidden' : '';
      const k = Math.min(t, END_S + 1);                      // once everything has arrived nothing changes: leave the page alone
      if (Math.abs(k - me.last) > .001) { view.render(k); me.last = k; }
      me.raf = requestAnimationFrame(frame);
    };
    frame();
  }
  // true from the start until a while after everything has arrived: the idle reset waits for it
  const running = () => !!run && run.o.clock() - run.cue < END_S + ((run.o.cfg && run.o.cfg.holdSec != null) ? run.o.cfg.holdSec : 45);
  window.CreditsFx = { start, stop, running };
})();
