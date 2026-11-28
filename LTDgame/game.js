/* Love to Death — a Secret Detective Story
   Static point-and-click engine. No build step, no network, no dependencies.
   Layout: fixed 1280x1024 stage = 152px inventory bar + 1280x720 art + 152px dialogue bar, scaled to fit the window.
   Config (timings, volumes, idle timeout, real audio files): config.js.  Art + layer positions: assets/ (tools/build_assets.py). */
(function () {
  'use strict';

  // ---------------------------------------------------------------- iPhone / iPad sound: the page cannot change an audio element's volume there
  // On iOS (Safari and every browser on it) HTMLMediaElement.volume is read-only: it always reads 1 and setting it does nothing, so every level, fade and duck in this file would be
  // ignored and the raw files would play at full level. Levels are baked into the files (tools/audio/mix.py) so the mix is right regardless, and on such a device each element is
  // routed through a Web Audio gain node, so fades and ducks work too, with a limiter on the master. Where volume works (desktop, Android, the Pi kiosk) none of this runs.
  // Add ?forcevol=1 to the address to run it anywhere (for testing).
  (function volumeShim() {
    const proto = window.HTMLMediaElement && window.HTMLMediaElement.prototype; if (!proto) return;
    let locked = /[?&]forcevol=1/.test(location.search);
    if (!locked) { try { const p = new Audio(); p.volume = 0.5; locked = Math.abs(p.volume - 0.5) > 0.01; } catch (e) {} }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!locked || !AC || location.protocol === 'file:') return;
    let ctx = null, bus = null;
    function context() {
      if (ctx) return ctx;
      try {
        ctx = new AC();
        const lim = ctx.createDynamicsCompressor();             // a safety limiter on everything: the files already leave headroom, this only catches a pile-up of layers
        lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .003; lim.release.value = .15;
        lim.connect(ctx.destination); bus = lim;
      } catch (e) { ctx = null; }
      return ctx;
    }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}      // Web Audio would otherwise obey the silent switch; the game's sound is meant to play
    let silent = null;                                          // older iOS: a silent <audio> loop makes the page a "playback" app, so the silent switch does not mute Web Audio
    function unmute() {
      if (silent || (navigator.audioSession)) return;
      try { silent = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'); silent.__vg = null; silent.loop = true; silent.play().catch(() => {}); } catch (e) {}
    }
    const unlock = () => { const c = context(); if (!c) return; unmute(); if (c.state !== 'running') c.resume().catch(() => {}); };
    ['touchend', 'pointerup', 'click', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); });
    function wire(el) {
      if (el.__vg !== undefined) return el.__vg;
      el.__vg = null;
      try {
        const c = context(); if (!c) return null;
        if (new URL(el.currentSrc || el.src || '', location.href).origin !== location.origin) return null;     // a cross-origin file would come out silent through Web Audio: leave it as it is
        const src = c.createMediaElementSource(el), g = c.createGain();
        g.gain.value = el.__v == null ? 1 : el.__v; src.connect(g); g.connect(bus); el.__vg = g;
      } catch (e) { el.__vg = null; }
      return el.__vg;
    }
    Object.defineProperty(proto, 'volume', {
      configurable: true, enumerable: true,
      get() { return this.__v == null ? 1 : this.__v; },
      set(v) { v = Math.max(0, Math.min(1, +v || 0)); this.__v = v; const g = this.__vg; if (g && ctx) g.gain.setTargetAtTime(v, ctx.currentTime, .015); }
    });
    const nativePlay = proto.play;
    proto.play = function () { wire(this); return nativePlay.apply(this, arguments); };
    window.__soundBus = { context: () => ctx, bus: () => bus, locked: true };       // (dev aid: a meter can be connected to the bus)
  })();

  const CFG = window.GAME_CONFIG;
  const LAYERS = window.LAYERS;
  const ICONS = window.ICONS;
  const A = p => 'assets/' + p;
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // ---- dev: stepping through the ending (config devTools). The SKIP button, or a click on the picture, skips the part of the ending that is on and the next part starts at once. The part being skipped
  // still runs through its own code, only without any pacing (its waits, lines, fades and voice are cut short), so the sounds and the state are exactly right when the next part begins.
  // FIN.stage = the part now playing (-1 = not in the ending), FIN.ff = the part being fast-forwarded to; fwait is wait, but it ends at once while fast-forwarding and when skipped.
  const FIN = { stage: -1, ff: -1, pend: [], names: ['going in', 'fade to black', 'her thoughts', 'the arcade and the letter', 'reading the letter', 'the song build-up', 'the instructions'] };
  const ffOn = () => FIN.ff > FIN.stage;
  const fwait = ms => ffOn() ? Promise.resolve() : new Promise(r => { let t; const rec = () => { clearTimeout(t); const i = FIN.pend.indexOf(rec); if (i >= 0) FIN.pend.splice(i, 1); r(); }; t = setTimeout(rec, ms); FIN.pend.push(rec); });
  function finStage(n) { FIN.stage = n; if (FIN.ff <= n) FIN.ff = -1; }
  function finReset() { FIN.stage = -1; FIN.ff = -1; FIN.pend.splice(0).forEach(f => f()); }
  function finSkip() {                                         // skip the part that is playing; on the end screen (or outside the ending) go back to the title
    if (FIN.stage < 0 || FIN.stage >= FIN.names.length) { toTitle(); return; }
    FIN.ff = FIN.stage + 1;
    hideSay(true);                                             // the line on screen and its voice
    FadeFx.finish();                                           // a fade to black in progress ends now
    FIN.pend.splice(0).forEach(f => f());                      // every wait of this part ends now
  }
  // native 3840x2160 artist coordinates -> 1280x720 art px
  const N = (x, y, w, h) => [x / 3, y / 3, w / 3, h / 3];

  const ITEMS = {
    money:   { label: 'Cash' },
    grabber: { label: 'Grabber' },
    fuse:    { label: 'Fuse' },
    rocks:   { label: 'Pebbles', anywhere: true },       // anywhere: she can try them on every hotspot, doors and pickups included
    keys:    { label: 'Keys' },
    uniform: { label: 'Police uniform' }
  };

  // placeholder finale copy (bottom-bar subtitles) — replace with final wording

  // sprites that reuse icon art or a second background as a layer
  const SPRITES = {
    keys:       { f: ICONS.keys,  x: 1022, y: 537, w: 20, h: 20 },   // real size: a small ring on the ground, behind the officer, left of the trash cans
    // bills lying flat on the counter top (a ~15 px strip, seen almost edge-on); baked by tools/make_money_counter.py
    money:      { f: 'money-counter.webp', x: 671, y: 328, w: 106, h: 45 }
  };
  // title glow layers (tools/titlefx/make_title_layers.py): per word a near-black dim layer, a coloured halo and a hot rim, all in one 906x437 crop
  const TITLE_WORDS = ['love', 'to', 'death'];
  TITLE_WORDS.forEach(w => ['text', 'dim', 'glow', 'edge'].forEach(k => { SPRITES['tfx-' + k + '-' + w] = { f: 'title-' + k + '-' + w + '.webp', x: 174, y: 105, w: 906, h: 437 }; }));
  SPRITES['tfx-sub'] = { f: 'title-sub.webp', x: 174, y: 105, w: 906, h: 437 };       // the subtitle on its own, so it can fade in after the title
  const lay = id => LAYERS[id] || SPRITES[id];

  const TRACKS = [
    { title: 'I Need A Kiss, Now!', file: A('track-garagebeat.mp3') + '?mix=3' },     // Nancy Wilson, "Garage Beat"
    { title: 'Mi Amor, Mi Amor!',   file: A('track-miamor.mp3') + '?mix=3' },
    { title: 'My Love My Love!',    file: A('track-mylove.mp3') + '?mix=3' },
    { title: 'Please...',           file: A('track-ineedakiss.mp3') + '?mix=3' },     // (names swapped: the recording that used to be "I Need A Kiss, Now!")
    { title: "I'll Die w/o You!",   file: A('track-illdie.mp3') + '?mix=3' }
  ];

  // ---------------------------------------------------------------- state
  const freshState = () => ({
    phase: 'title',            // title | play | intro | finale
    stack: ['day'],
    held: null,
    inventory: [{ id: 'money' }],
    invOffset: 0,
    flags: {
      fuseBoxOpened: false, fuseInstalled: false, switchOn: false,
      grabberCollected: false, moneyPaid: false, wineOut: false, fuseCollected: false,
      pebblesCollected: false,
      officerStartled: false, keysDropped: false, keysCollected: false,
      carUnlocked: false, uniformWorn: false, officerBack: false, officerGone: false, storeEntered: false
    },
    vis: null,                 // per-layer opacity override (night reveal)
    track: 0,
    hintIdx: {},
    dlgN: {}                    // how many times each dialogue entry has been clicked (for click 1, click 2, ...)
  });
  let state = freshState();
  let runId = 0;               // bumped on reset so stale async sequences bail out
  let scale = 1;
  let lastInput = Date.now();

  // ---------------------------------------------------------------- sound
  // Only real recordings play: paths are set in config.js (audioFiles). A cue whose path is null is silent
  // (there are no built-in synthesized placeholder sounds any more).
  const Sound = (() => {
    const V = CFG.volumes, F = CFG.audioFiles;
    const fileLoops = {};
    function fileLoop(name, vol) {
      if (!F[name]) return false;
      if (fileLoops[name]) return true;
      const a = new Audio(F[name]); a.loop = true; a.volume = Math.min(1, vol); a.play().catch(() => {});
      fileLoops[name] = a; return true;
    }
    function stopFileLoop(name, sec) {
      const a = fileLoops[name]; if (!a) return;
      delete fileLoops[name];
      const v0 = a.volume; let i = 0;
      const t = setInterval(() => { i++; a.volume = Math.max(0, v0 * (1 - i / 10)); if (i >= 10) { clearInterval(t); a.pause(); } }, Math.max(20, sec * 100));
    }
    // every short cue is fetched ahead of time, so nothing waits on a download when its moment comes
    const warmed = {};
    const WARM = ['siren', 'carPullUp', 'carDoor', 'copSteps', 'keys', 'keysPickup', 'throwRocks', 'uniform', 'scoopRocks', 'catScream', 'fuseHatch', 'fuseSwitchOn', 'fuseSwitchOff', 'unlock', 'powerOn', 'powerStinger', 'toggle', 'wineBottle', 'fusePickup', 'tapeApplied', 'carLocked', 'carDoorOpen', 'carDoorClose', 'serviceBell', 'womanCrying', 'letterOpen'];
    function warm() {
      WARM.forEach(n => { if (F[n] && !warmed[n]) { const a = new Audio(F[n]); a.preload = 'auto'; a.load(); warmed[n] = a; } });
    }
    function fileAudio(name) {
      if (!F[name]) return null;
      const base = warmed[name], a = base ? base.cloneNode(true) : new Audio(F[name]);
      a.volume = Math.min(1, V.cues * ((CFG.cueGain && CFG.cueGain[name] != null) ? CFG.cueGain[name] : 1));
      return a;
    }
    function fileOnce(name) {
      const a = fileAudio(name); if (!a) return false;
      a.play().catch(() => {}); return true;
    }
    // play a cue and report when it really starts and when its sound is over, so a sequence can follow the audio
    // instead of guessing: ended = contentMs after the sound actually began (a silent tail does not count).
    function track(name, contentMs) {
      const a = fileAudio(name);
      let started;
      if (!a) started = Promise.resolve();
      else started = new Promise(res => {
        a.addEventListener('playing', res, { once: true });
        setTimeout(res, 3000);                                    // never hang if the browser refuses to play
        a.play().catch(res);
      });
      const ended = started.then(() => new Promise(r => setTimeout(r, contentMs)));
      return { started, ended };
    }
    const cue = name => () => { fileOnce(name); };
    // two long tracks for the arcade transition and the finale: started from the top of their file, faded in, faded out. (One handle each; stopAll stops both.)
    // arcadeDrone = the morphing drone under the thoughts in the black (its file is already cut to begin at the swell, 13 s into the original: seeking into an mp3 is
    // unreliable when a server has no byte ranges); finaleSong = the ending song, which comes in 3 s after the click on the arcade door.
    const longRef = {};
    function rampVol(a, to, ms, done) {
      const v0 = a.volume, t0 = performance.now(), t = setInterval(() => {
        const k = ms > 0 ? Math.min(1, (performance.now() - t0) / ms) : 1; a.volume = Math.max(0, Math.min(1, v0 + (to - v0) * k));
        if (k >= 1) { clearInterval(t); if (done) done(); }
      }, 40);
      return t;
    }
    function longPrep(slot, file) {                       // get the file buffering early so its start is instant
      if (longRef[slot] && longRef[slot].file === file) return longRef[slot];
      stopLong(slot, 0);
      const a = new Audio(file); a.preload = 'auto'; a.volume = 0; try { a.load(); } catch (e) {}
      return (longRef[slot] = { a, file, t: null });
    }
    function longStart(slot, file, vol, fadeInMs) {
      if (!file) return;
      const r = longPrep(slot, file), a = r.a;
      clearInterval(r.t); a.volume = 0;
      a.play().catch(() => {});
      r.t = rampVol(a, vol, fadeInMs);
    }
    function stopLong(slot, ms) {
      const r = longRef[slot]; if (!r) return; delete longRef[slot]; clearInterval(r.t);
      if (!ms) { try { r.a.pause(); } catch (e) {} return; }
      rampVol(r.a, 0, ms, () => { try { r.a.pause(); } catch (e) {} });
    }
    // the woman crying (soft): plays when you click the officer comforting her. A second click while it is still sounding lets it finish rather than stuttering a restart;
    // the last half second fades out so the clip, which ends mid-sob, does not cut off.
    let cryRef = null;
    function stopCry() { if (!cryRef) return; try { cryRef.a.pause(); } catch (e) {} clearInterval(cryRef.t); cryRef = null; }
    function womanCry() {
      if (cryRef && !cryRef.a.ended && !cryRef.a.paused) return;
      stopCry();
      const a = fileAudio('womanCrying'); if (!a) return;
      const v0 = a.volume, t = setInterval(() => {
        const d = a.duration; if (a.ended || a.paused && a.currentTime > 0) { clearInterval(t); return; }
        if (d && isFinite(d) && d - a.currentTime < .5) a.volume = Math.max(0, v0 * (d - a.currentTime) / .5);
      }, 40);
      cryRef = { a, t };
      a.addEventListener('ended', () => { clearInterval(t); }, { once: true });
      a.play().catch(() => { clearInterval(t); });
    }
    // the score stinger after the fuse box switch: plays in full, no fade, and the returned promise resolves when it has finished (or cannot play), so the night scene can start then
    let stingerRef = null;
    function stopStinger() { const r = stingerRef; stingerRef = null; if (!r) return; try { r.a.pause(); } catch (e) {} r.done(); }
    function stinger() {
      stopStinger();
      return new Promise(resolve => {
        const a = fileAudio('powerStinger'); if (!a) { resolve(); return; }
        a.volume = Math.min(1, CFG.volumes.powerStinger != null ? CFG.volumes.powerStinger : .5);
        let fin = false; const done = () => { if (fin) return; fin = true; clearTimeout(guard); if (stingerRef && stingerRef.a === a) stingerRef = null; resolve(); };
        const guard = setTimeout(done, (CFG.night.stingerMs || 14600) + 4000);       // never hang if the browser stalls
        stingerRef = { a, done };
        a.addEventListener('ended', done, { once: true });
        a.addEventListener('error', done, { once: true });
        a.play().catch(done);                                                          // blocked or unplayable: do not wait for a sound that will not come
      });
    }
    // optional: while the letter is read the ending song can sit lower (config finale.songDuckDb, OFF at 0: the song plays steadily), and returns over songUnduckMs once she has finished
    function duckSong(on) {
      const s = longRef.song; const C = CFG.finale || {}; if (!s || !C.songDuckDb) return; const base = V.finaleSong != null ? V.finaleSong : .5;       // songDuckDb 0 (the default now) = the song does not move while she speaks
      clearInterval(s.t); s.t = rampVol(s.a, on ? base * Math.pow(10, C.songDuckDb / 20) : base, on ? (C.songDuckMs || 700) : (C.songUnduckMs || 3000));
    }
    return {
      ensure() { return true; },
      warm,
      track,
      startNightMusic() { fileLoop('nightMusic', V.nightMusic); },
      stopNightMusic(sec) { stopFileLoop('nightMusic', sec || 2.5); },
      startWeird() { fileLoop('finaleMusic', V.finaleMusic); },                      // finale music
      stopWeird(sec) { stopFileLoop('finaleMusic', sec || 2); },
      siren: cue('siren'),                                                           // the police car arriving
      carPullUp: cue('carPullUp'),                                                   // the police car pulling up
      carOpen: cue('carDoorOpen'),                                                   // getting into the patrol car
      carClose: cue('carDoorClose'),                                                 // getting out of it
      carDoor: cue('carDoor'),                                                       // the car door opening, then closing
      copSteps: cue('copSteps'),                                                     // the cop walking to the door
      tapeApplied: cue('tapeApplied'),                                               // the yellow tape going up
      bell: cue('serviceBell'),                                                      // tapping the service bell on the counter
      carLocked: cue('carLocked'),                                                   // trying the locked patrol car door
      scoop: cue('scoopRocks'),                                                      // scooping up the pebbles
      hatch: cue('fuseHatch'),                                                       // fuse box hatch opens
      switchOn: cue('fuseSwitchOn'),                                                 // switch flipped with power
      switchOff: cue('fuseSwitchOff'),                                               // switch tried with no power
      uniform: cue('uniform'),                                                       // grabbing the police uniform
      keysPickup: cue('keysPickup'),                                                 // picking the keys up
      keys: cue('keys'),                                                             // the keys falling
      throwRocks: cue('throwRocks'),                                                 // pebbles hitting the trash cans
      catScream: cue('catScream'),                                                   // the cat that bolts out of the trash cans
      toggle: cue('toggle'),
      wineBottle: cue('wineBottle'),                                                 // pulling the wine bottle out of the trash
      fusePickup: cue('fusePickup'),                                                 // picking up the fuse
      unlock: cue('unlock'),                                                         // unlocking the patrol car
      dronePrep() { if (F.arcadeTransition) longPrep('drone', F.arcadeTransition); },
      droneStart(fadeMs) { const C = CFG.finale || {}; longStart('drone', F.arcadeTransition, V.arcadeDrone != null ? V.arcadeDrone : .4, fadeMs || C.droneFadeInMs || 1500); },   // the drone as the screen fades to black (going into the arcade, and at the start of the game)
      droneStop(ms) { stopLong('drone', ms); },
      songPrep() { if (F.finaleSong) longPrep('song', F.finaleSong); },
      voPrep() { if (F.endLetterVO) return longPrep('vo', F.endLetterVO).a; return null; },                                      // the letter's voice-over: buffer it early
      voStart() {
        if (!F.endLetterVO) return null; const r = longPrep('vo', F.endLetterVO); clearInterval(r.t); r.a.volume = V.endLetterVO != null ? V.endLetterVO : 1; r.a.play().catch(() => {});
        duckSong(true); r.a.addEventListener('ended', () => duckSong(false), { once: true });                   // the ending song dips under the voice and comes back when she has finished
        return r.a;
      },
      voStop(ms) { stopLong('vo', ms); duckSong(false); },
      songStart() { const C = CFG.finale || {}; longStart('song', F.finaleSong, V.finaleSong != null ? V.finaleSong : .5, C.songFadeInMs || 1200); },   // the ending song (comes in at finale.thoughts.songAtSec into her thoughts)
      thoughtsPrep() { if (F.arcadeThoughts) longPrep('thoughts', F.arcadeThoughts); },                          // her thoughts at the arcade door: one recording
      thoughtsStart() {
        if (!F.arcadeThoughts) return null; const r = longPrep('thoughts', F.arcadeThoughts); clearInterval(r.t); r.a.volume = V.arcadeThoughts != null ? V.arcadeThoughts : 1; r.a.play().catch(() => {});
        return r.a;
      },
      thoughtsStop(ms) { stopLong('thoughts', ms); },
      songStop(ms) { stopLong('song', ms); },                                       // the ending song fades out (the song under the instructions takes over)
      song2Prep() { if (F.finaleSong2) longPrep('song2', F.finaleSong2); },
      song2Start(fadeMs) { longStart('song2', F.finaleSong2, V.finaleSong2 != null ? V.finaleSong2 : 1, fadeMs || 1500); return longRef.song2 ? longRef.song2.a : null; },   // the song the instructions arrive on
      song2Jump(sec, ms) { const r = longRef.song2; if (!r) return; try { r.a.currentTime = sec; } catch (e) {} clearInterval(r.t); r.t = rampVol(r.a, V.finaleSong2 != null ? V.finaleSong2 : 1, ms || 400); },   // dev stepping through the ending: straight to just before the drop, up to full level
      womanCrying: womanCry,                                                         // the woman crying, softly, when you click the officer comforting her
      letterOpen: cue('letterOpen'),                                                 // the letter unfolding (paper handled and shaken out), as it fades in on the arcade
      powerOn: cue('powerOn'),                                                       // the neon buzz when the fuse box switch is flipped
      stinger,                                                                       // the score stinger that starts with it
      stopAll() { ['nightMusic', 'finaleMusic'].forEach(n => stopFileLoop(n, .3)); stopStinger(); stopCry(); stopLong('drone', 300); stopLong('thoughts', 300); stopLong('song', 300); stopLong('song2', 300); stopLong('vo', 300); }
    };
  })();

  // outdoor ambience beds. Day: the city ambience with the traffic loop layered on top (traffic = dayTrafficRatio of the ambience level).
  // Night: the rain bed with the city ambience quietly under it; the layers are different lengths, so whenever the SHORTEST one
  // reaches its end every layer restarts from the beginning together (so they never drift out of step).
  // Each bed fades in/out; the day bed stops from the night on, the night bed stops for the arcade / finale.
  const Ambience = (() => {
    let layers = [], current = null, syncTimer = null;
    const EXTRA = { close: { file: 'nightRainClose', vol: 'nightRainClose' }, ext: { file: 'carRainExt', vol: 'carRainExt' } }, extras = {};
    function specs(set) {
      const F = CFG.audioFiles, V = CFG.volumes, out = [];
      if (set === 'carint') {                                 // inside the patrol car: just the rain on the car (music carries on separately)
        if (F.carRainInt) out.push({ file: F.carRainInt, vol: V.carRainInt });
      } else if (set === 'night') {
        if (F.nightRain) out.push({ file: F.nightRain, vol: V.nightRain });
        if (F.nightCity) out.push({ file: F.nightCity, vol: V.nightCity });
      } else {
        if (F.dayAmbience) out.push({ file: F.dayAmbience, vol: V.dayAmbience });
        if (F.dayTraffic) out.push({ file: F.dayTraffic, vol: V.dayAmbience * V.dayTrafficRatio });
      }
      return out;
    }
    function fadeTo(L, vol, ms, done) {
      clearInterval(L.timer);
      const from = L.a.volume, steps = Math.max(1, Math.round(ms / 50)); let i = 0;
      L.timer = setInterval(() => {
        i++; L.a.volume = Math.max(0, Math.min(1, from + (vol - from) * i / steps));
        if (i >= steps) { clearInterval(L.timer); if (done) done(); }
      }, 50);
    }
    function watchShortest() {                           // night bed only: restart every layer together at the shortest one's end
      clearInterval(syncTimer);
      syncTimer = setInterval(() => {
        const live = layers.filter(L => !L.a.paused && isFinite(L.a.duration) && L.a.duration > 0);
        if (live.length < 2) return;
        const min = Math.min.apply(null, live.map(L => L.a.duration));
        if (live.some(L => L.a.currentTime >= min - .12)) layers.forEach(L => { try { L.a.currentTime = 0; } catch (e) {} });
      }, 80);
    }
    return {
      start(set, fadeMs, level) {                           // level (0..1, optional): fade only up to this share of the bed's volume; a later start() carries on from there to full
        set = set || 'day';
        if (current && current !== set) { layers.forEach(L => { clearInterval(L.timer); const a = L.a; fadeTo(L, 0, CFG.ambienceFadeMs, () => a.pause()); }); layers = []; clearInterval(syncTimer); }
        current = set;
        specs(set).forEach((s, i) => {
          if (!layers[i]) { const a = new Audio(s.file); a.loop = set !== 'night'; a.volume = 0; layers[i] = { a, timer: null }; }
          const L = layers[i];
          if (L.a.paused) L.a.play().catch(() => {});
          fadeTo(L, s.vol * (level == null ? 1 : level), fadeMs == null ? CFG.ambienceFadeMs : fadeMs);
        });
        if (set === 'night') watchShortest();
      },
      stop(ms) {
        clearInterval(syncTimer);
        layers.forEach(L => { if (!L.a.paused) fadeTo(L, 0, ms == null ? CFG.ambienceFadeMs : ms, () => { L.a.pause(); }); });
        Object.keys(EXTRA).forEach(k => this.extra(k, false, ms));
      },
      extra(key, on, ms) {                                  // single extra layers over the night bed: 'close' (pebbles close-up), 'ext' (outside the patrol car)
        const X = EXTRA[key], file = CFG.audioFiles[X.file]; if (!file) return;
        const t = ms == null ? CFG.ambienceFadeMs : ms; let L = extras[key];
        if (on) {
          if (!L) { const a = new Audio(file); a.loop = true; a.volume = 0; L = extras[key] = { a, timer: null }; }
          if (L.a.paused) L.a.play().catch(() => {});
          fadeTo(L, CFG.volumes[X.vol], t);
        } else if (L && !L.a.paused) fadeTo(L, 0, t, () => { L.a.pause(); });
      },
      isOn() { return layers.some(L => !L.a.paused); },
      info() { return layers.concat(Object.keys(extras).map(k => extras[k])).map(L => ({ file: L.a.src.split('/').pop(), volume: +L.a.volume.toFixed(3), playing: !L.a.paused, t: +L.a.currentTime.toFixed(1), dur: +(L.a.duration || 0).toFixed(1) })); }
    };
  })();
  let ambienceOnce = null;                                  // the next day-bed start fades in over this long (the start of the game crossfades the drone into the city)
  let holdAmbience = false;                                 // true through the opening black and the wake-up: the city ambience only comes in as far as the blink level until the scene settles (see startGame)
  const AMBIENT_VIEWS = ['day', 'pebbles', 'fusebox', 'ext', 'trash'];
  function ambientHere(viewId) {
    if (viewId === 'spray') return state.stack[state.stack.length - 2] !== 'int';   // reached from the street = outdoors, from the store = indoors
    return AMBIENT_VIEWS.indexOf(viewId) !== -1;
  }
  const NIGHT_VIEWS = ['night', 'pebbles', 'copext', 'copint'];
  function syncAmbience(viewId) {
    if (editing) { Ambience.stop(); return; }
    if (state.nightStarted) {
      if ((state.phase === 'play' || state.phase === 'intro') && NIGHT_VIEWS.indexOf(viewId) !== -1) {
        if (viewId === 'copint') { Ambience.start('carint'); Ambience.extra('close', false); Ambience.extra('ext', false); }      // inside the car: only the rain on the car; the city and the street rain go
        else { Ambience.start('night'); Ambience.extra('close', viewId === 'pebbles'); Ambience.extra('ext', viewId === 'copext'); }
      } else Ambience.stop();
      return;
    }
    if (state.phase === 'play' && ambientHere(viewId)) { if (!holdAmbience) { const ms = ambienceOnce; ambienceOnce = null; Ambience.start('day', ms); } } else Ambience.stop();
  }

  // hardware-store boombox + door / grabber effects (real recordings)
  const storeMusic = new Audio();
  storeMusic.loop = true;
  let boomLevel = CFG.volumes.boombox;                 // the tuner's level (0..1); storeMusic.volume is ramped away from it when leaving
  storeMusic.volume = boomLevel;
  function playSfx(src) { const a = new Audio(src); a.volume = Math.min(1, CFG.volumes.sfx); a.play().catch(() => {}); }
  function playTrack(i) {
    state.track = ((i % TRACKS.length) + TRACKS.length) % TRACKS.length;
    storeMusic.src = TRACKS[state.track].file;
    storeMusic.volume = boomLevel;
    storeMusic.currentTime = 0;
    storeMusic.play().catch(() => {});
  }
  function stopStoreMusic() { storeMusic.pause(); storeMusic.currentTime = 0; }
  function fadeStoreMusic(ms) {                         // fade the store music out (leaving the store), then stop it
    const v0 = storeMusic.volume, steps = Math.max(1, Math.round(ms / 50)); let i = 0;
    const t = setInterval(() => {
      i++; storeMusic.volume = Math.max(0, v0 * (1 - i / steps));
      if (i >= steps) { clearInterval(t); stopStoreMusic(); storeMusic.volume = boomLevel; }
    }, 50);
  }

  // ---------------------------------------------------------------- assets (loaded per view, previous view released)
  const cache = new Map();                                  // file -> {img, p}
  const persistent = new Set([A('ui-hint.webp'), A('ui-bar.webp'), A('ui-fingerprint.webp')].concat(Object.values(ICONS).map(A)));
  // A picture that fails to arrive (a dropped or aborted request, a busy connection) is asked for again, a few times, with a cache-buster, so skipping quickly through the
  // game can never leave a view without its images; one that still fails is NOT remembered as loaded, so the next visit tries afresh.
  const bust = (file, n) => n ? file + (file.indexOf('?') < 0 ? '?' : '&') + 'r=' + n + '-' + Date.now() : file;
  function tryLoad(file, n) {
    return new Promise(res => {
      const img = new Image();
      img.src = bust(file, n);
      img.decode().then(() => res(img), () => { if (n < 3) setTimeout(() => tryLoad(file, n + 1).then(res), 180 * (n + 1)); else res(null); });
    });
  }
  const warmImgs = new Map();                               // file -> Image kept loaded in the background (encoded data only, ~6 MB for the whole game): see warmAll
  function loadImg(file) {
    const hit = cache.get(file);
    if (hit) return hit.p;
    const w = warmImgs.get(file), c = w && w.complete && w.naturalWidth > 0 ? Object.assign(new Image(), { src: w.src }) : null, first = c ? c.decode().then(() => c, () => null) : Promise.resolve(null);   // already fetched: decoding it is all that is left
    const p = first.then(img => img || tryLoad(file, 0)).then(img => { if (!img) { cache.delete(file); return new Image(); } return img; });     // never rejects: a missing file must not hang navigation
    cache.set(file, { img: new Image(), p });
    p.then(img => { const e = cache.get(file); if (e && e.p === p) e.img = img; });
    return p;
  }
  function ensureAssets(files) { return Promise.all(files.map(loadImg)); }
  function releaseExcept(keep) {
    for (const [f, e] of cache) {
      if (!keep.has(f) && !persistent.has(f)) { e.img.removeAttribute('src'); cache.delete(f); }
    }
  }
  function cloneImg(file) {
    const im = new Image();
    im.decoding = 'sync';
    let tries = 0;
    im.onerror = () => { if (tries < 3) { tries++; setTimeout(() => { im.src = bust(file, tries); }, 200 * tries); } };       // a picture that did not arrive is asked for again
    im.src = file;
    im.draggable = false;
    return im;
  }
  // After the title is up, every picture the game uses is fetched in the background (a few at a time, night first), so a view never waits on the network when the player gets to it,
  // and jumping ahead (the developer skip) keeps up. Only the encoded files are held; they are decoded when a view needs them.
  function warmAll() {
    const files = [];
    const add = f => { if (f && files.indexOf(f) < 0 && !warmImgs.has(f)) files.push(f); };
    ['night', 'copext', 'copint', 'pebbles', 'day', 'fusebox', 'ext', 'int', 'trash', 'spray', 'finale'].forEach(id => { try { const v = getView(id); add(A(v.bg)); (v.alsoBg || []).forEach(f => add(A(f))); } catch (e) {} });
    ['night', 'copext', 'copint', 'pebbles', 'day', 'fusebox', 'ext', 'int', 'trash', 'spray'].forEach(id => { try { getView(id).layers.forEach(l => { const d = l && lay(l.id); if (d && d.f) add(A(d.f)); }); } catch (e) {} });
    Object.keys(LAYERS).forEach(k => add(A(LAYERS[k].f)));
    ['keys', 'money', 'uniform'].forEach(k => { if (SPRITES[k]) add(A(SPRITES[k].f)); });
    ['bg-night-blur.jpg', 'bg-day-blur.jpg', 'fx-arcade.jpg', 'fx-fuse.jpg', 'fx-fuse-b1.jpg', 'fx-fuse-b2.jpg', 'fx-fuse-b3.jpg', 'fx-arcade-b1.jpg', 'fx-arcade-b2.jpg', 'fx-arcade-b3.jpg', 'bg-fuse-full.jpg'].forEach(f => add(A(f)));
    RunFx.files().forEach(add);                                  // her run for the ending (about 2 MB): last, so it never holds up the pictures the player reaches sooner
    let next = 0;
    const worker = () => {
      if (next >= files.length) return;
      const f = files[next++], im = new Image(); let n = 0;
      const done = () => { warmImgs.set(f, im); worker(); };
      im.onload = done;
      im.onerror = () => { if (n < 3) { n++; setTimeout(() => { im.src = bust(f, n); }, 250 * n); } else worker(); };
      im.src = f;
    };
    for (let i = 0; i < 3; i++) worker();
  }

  // ---------------------------------------------------------------- views
  function topView() { return state.stack[state.stack.length - 1]; }

  function getView(id) {
    const f = state.flags;
    const held = () => state.held;
    switch (id) {

      // the title starts empty (only the plate and the subtitle); TitleFx fades LOVE, TO and DEATH in and lights them one word at a time
      case 'title': return {
        bg: 'bg-title-plate.jpg',                       // the title art with the words, the TM and the subtitle taken out
        layers: [].concat.apply([], TITLE_WORDS.map(w => ['text', 'dim', 'glow', 'edge'].map(k => ({ id: 'tfx-' + k + '-' + w, cls: 'tfx', op: 0 })))).concat([{ id: 'tfx-sub', cls: 'tfx', op: 0 }]),
        hotspots: []
      };

      // ----- day: street -----
      case 'day': return {
        bg: 'bg-day-nopebbles.jpg',     // the pebbles are painted into the original street art (bg-day.jpg); this copy has them retouched out: there are no pebbles by day, they only appear at night
        layers: [{ id: 'couple' }, f.switchOn ? null : { id: 'lamp-off' }],   // the lamp stays dark until the power is on
        hotspots: [
          { rect: N(164, 1268, 372, 532), label: 'Couple on the bench', onClick: () => talk('day:Couple on the bench') },
          { rect: N(450, 690, 390, 720), free: true, nav: true, label: 'Hardware store', onClick: () => go('ext') },
          { rect: N(2325, 1290, 140, 240), free: true, nav: true, label: 'Fuse box', onClick: () => go('fusebox') },
          { rect: [385, 545, 90, 70], free: true, nav: true, label: 'Spray paint cans', onClick: () => go('spray') },   // position is a placeholder: drag it onto the cans in the editor
          { rect: N(3200, 1290, 500, 350), label: 'Trash cans', onClick: () => talk('day:Trash cans') },
          { rect: N(2060, 0, 960, 640), label: 'Arcade sign', onClick: () => talk('day:Arcade sign') },
          { rect: N(2330, 760, 640, 650), label: 'Arcade screens', onClick: () => talk('day:Arcade screens') },
          { rect: N(1780, 680, 500, 700), label: 'Corner shop', onClick: () => talk('day:Corner shop') },
          { rect: N(1130, 1230, 440, 130), label: 'Taxis', onClick: () => talk('day:Taxis') },
          { rect: N(610, 1550, 340, 610), label: 'Fire hydrant', onClick: () => talk('day:Fire hydrant') }
        ]
      };

      case 'pebbles': return {
        bg: 'bg-pebbles-night.jpg',                                  // the pebbles close-up only exists at night
        layers: (f.pebblesCollected ? [] : [{ id: 'pebbles-night' }]).concat([{ id: 'rain-pebbles', cls: 'rain' }]),
        hotspots: [
          f.pebblesCollected ? null : { rect: N(1208, 1070, 1563, 647), label: 'Pebbles', onClick: onPebblesBare, wrong: onPebblesBare, use: { grabber: onPebblesClick } },     // only the grabber picks them up
          { rect: N(2970, 1830, 380, 320), label: 'Scrap of paper', onClick: () => talk('pebbles:Scrap of paper') }
        ]
      };

      case 'fusebox': {
        const bg = !f.fuseBoxOpened ? 'bg-fuse-closed.jpg' : (f.fuseInstalled ? 'bg-fuse-full.jpg' : 'bg-fuse-open.jpg');
        const sw = { rect: [422, 190, 90, 120], free: true, label: 'Switch', onClick: onSwitchClick };
        const hs = [sw];
        if (!f.fuseBoxOpened) hs.push({ rect: [540, 330, 60, 80], free: true, label: 'Latch', onClick: onOpenFusebox });
        else if (!f.fuseInstalled) hs.push({ rect: [585, 372, 235, 105], label: 'Empty fuse socket', onClick: () => talk('fusebox:Empty fuse socket'), use: { fuse: onFuseSocketUse } });
        else hs.push({ rect: [585, 372, 235, 105], label: 'Fuse socket', onClick: () => talk('fusebox:Fuse socket') });
        return { bg, layers: [{ id: f.switchOn ? 'switch-on' : 'switch-off' }], hotspots: hs };
      }

      // ----- hardware store -----
      case 'ext': return {
        bg: 'bg-ext.jpg',
        layers: [{ id: 'guard' }],
        hotspots: [
          { rect: N(1114, 1351, 221, 541), label: 'Security guard', onClick: () => talk('ext:Security guard') },
          { rect: N(2300, 1120, 330, 640), free: true, nav: true, label: 'Hardware store door', onClick: onEnterHardware },
          { rect: N(2985, 1600, 190, 290), free: true, nav: true, label: 'Trash can', onClick: () => go('trash') },
          { rect: N(2000, 100, 900, 700), label: 'Hardware store sign', onClick: () => talk('ext:Hardware store sign') },
          { rect: N(370, 280, 480, 580), label: 'Pizza sign', onClick: () => talk('ext:Pizza sign') },
          { rect: N(150, 860, 720, 880), label: 'Pizzeria', onClick: () => talk('ext:Pizzeria') },
          { rect: N(0, 1485, 900, 560), label: 'Parked car', onClick: () => talk('ext:Parked car') },
          { rect: N(3570, 1665, 80, 170), label: 'Fire hydrant', onClick: () => talk('ext:Fire hydrant') }
        ]
      };

      case 'int': {
        const hs = [
          f.grabberCollected ? null : { rect: N(2244, 332, 148, 624), free: true, label: 'Grabber tool', onClick: onGrabberClick },
          { rect: N(1890, 965, 115, 100), label: 'Bell', onClick: () => { Sound.bell(); talk('int:Bell'); } },
          { rect: N(960, 840, 525, 225), free: true, nav: true, label: 'Boombox', onClick: () => go('boombox') },
          { rect: N(2340, 870, 460, 200), free: true, label: 'Cash register', onClick: () => talk('int:Cash register'), use: payUse() },
          { rect: N(375, 1080, 2450, 540), label: 'Counter', onClick: () => talk('int:Counter'), use: payUse() },
          { rect: N(180, 1320, 780, 500), label: 'Cardboard boxes', onClick: () => talk('int:Cardboard boxes') },
          { rect: N(0, 0, 330, 1150), label: 'Paint poster', onClick: () => talk('int:Paint poster') },
          { rect: N(660, 0, 1500, 900), label: 'Tools', onClick: () => talk('int:Tools') },
          { rect: N(2900, 0, 940, 1700), label: 'Shelves', onClick: () => talk('int:Shelves') },
          { rect: N(2680, 1100, 520, 550), label: 'Office chair', onClick: () => talk('int:Office chair') },
          { rect: N(3100, 1480, 600, 470), label: 'Paint tins', onClick: () => talk('int:Paint tins') }
        ];
        return {
          bg: 'bg-int.jpg',
          layers: [f.grabberCollected ? null : { id: 'grabber' }, f.moneyPaid ? { id: 'money' } : null],
          hotspots: hs
        };
      }

      case 'boombox': {
        const k = knobPos(boomLevel);
        return {
          bg: 'bg-boombox.jpg',
          layers: [{ id: 'disp-' + state.track }, { id: 'tuner' }, { id: 'knob', x: k.x - lay('knob').w / 2, y: k.y - lay('knob').h / 2 }],
          also: ['disp-0', 'disp-1', 'disp-2', 'disp-3', 'disp-4'],
          hotspots: [
            { rect: N(790, 1560, 420, 380), free: true, label: 'Previous track', onClick: () => { playTrack(state.track - 1); refresh(); } },
            { rect: N(2310, 1560, 410, 380), free: true, label: 'Next track', onClick: () => { playTrack(state.track + 1); refresh(); } },
            { rect: N(1515, 1665, 555, 235), free: true, key: 'playpause', label: storeMusic.paused ? 'Play' : 'Pause', onClick: () => { if (storeMusic.paused) storeMusic.play().catch(() => {}); else storeMusic.pause(); refresh(); } },
            { rect: N(555, 1090, 200, 200), label: 'CD', onClick: () => talk('boombox:CD') },
            { rect: N(615, 1320, 200, 190), label: 'Tape', onClick: () => talk('boombox:Tape') },
            { rect: N(2920, 1690, 200, 200), label: 'Tuna', onClick: () => talk('boombox:Tuna') },
            { rect: N(2960, 880, 330, 760), label: 'Volume', slider: true }
          ]
        };
      }

      case 'spray': return {
        bg: 'bg-spray.jpg', layers: [],
        hotspots: [{ rect: N(1590, 420, 1020, 1200), label: 'Spray paint cans', onClick: () => talk('spray:Spray paint cans') }]
      };

      case 'trash': {
        const hs = [];
        if (f.wineOut && !f.fuseCollected) hs.push({ rect: N(1830, 1000, 339, 269), free: true, label: 'Fuse', onClick: onFuseClick });
        if (!f.wineOut) hs.push({ rect: N(1540, 320, 942, 1257), label: 'Wine bottle', onClick: () => talk('trash:Wine bottle'), use: { grabber: onTrashGrab } });
        return {
          bg: 'bg-trash.jpg',
          layers: [f.wineOut ? null : { id: 'wine' }, (f.wineOut && !f.fuseCollected) ? { id: 'fuse' } : null],
          also: ['fuse', 'wine'],
          hotspots: hs
        };
      }

      // ----- night -----
      case 'night': {
        const v = state.vis;
        const op = id => (v && id in v) ? v[id] : 1;
        const hs = [
          { rect: N(408, 1012, 448, 592), label: 'Officer and woman', onClick: () => { Sound.womanCrying(); talk('night:Officer and woman'); } },
          { rect: N(2060, 0, 940, 640), label: 'Arcade sign', onClick: () => talk('night:Arcade sign') },
          { rect: N(1100, 1100, 920, 420), free: true, nav: true, label: 'Police car', onClick: () => go('copext') },
          f.rocksThrown || f.officerStartled ? null : { rect: N(3200, 1290, 490, 360), label: 'Trash cans', onClick: () => talk('night:Trash cans'), use: { rocks: onThrowRocks } },     // once the pebbles have hit them the cans are done with
          { rect: N(0, 1330, 330, 550), label: 'Bench', onClick: () => talk('night:Bench') },
          f.pebblesCollected || state.inventory.some(i => i.id === 'rocks') ? null : { rect: N(3110, 1700, 250, 70), free: true, nav: true, label: 'Pebbles', onClick: () => go('pebbles') }
        ];
        // one hotspot for the doorway. The officer stands in front of the yellow tape until the pebbles draw him over to the trash cans
        // (he is the same man as the one with the flashlight); the tape stays on the door. Once the player wears the uniform he is back at the door.
        const atDoor = (!f.officerStartled || f.officerBack) && !f.officerGone;
        hs.push({ rect: N(2484, 996, 236, 572), free: true, key: 'Officer at the door',
          label: atDoor ? 'Officer at the door' : 'Arcade door',
          onClick: f.officerGone ? enterArcade : atDoor ? onDoorOfficerClick : onTapedDoorClick,   // once he has stepped aside, the door itself is the way in
          use: (atDoor && f.officerBack) ? { uniform: onUniformOnOfficer } : undefined });          // select the uniform in the inventory, then click him
        if (f.officerStartled && !f.officerBack) hs.push({ rect: N(3280, 976, 552, 732), label: 'Officer with flashlight', onClick: () => talk('night:Officer with flashlight') });
        if (f.keysDropped && !f.keysCollected) hs.push({ rect: [1006, 520, 52, 46], free: true, label: 'Keys', onClick: onKeysClick });
        return {
          bg: 'bg-night.jpg',
          layers: [
            { id: 'woman', op: op('woman') },
            { id: 'copcar', op: op('copcar') },
            f.officerGone ? null : { id: 'tape', op: op('tape') },                      // the yellow tape stays on the door until the officer steps aside
            ((!f.officerStartled || f.officerBack) && !f.officerGone) ? { id: 'door', op: op('door') } : null,
            (f.officerStartled && !f.officerBack) ? { id: 'invest', op: op('invest') } : null,
            (f.pebblesCollected || state.inventory.some(i => i.id === 'rocks')) ? null : { id: 'pebbles-street-night' },
            (f.keysDropped && !f.keysCollected) ? { id: 'keys' } : null,
            CFG.nightLights && CFG.nightLights.enabled ? { id: 'lights-night', cls: 'lights' } : null,
            { id: 'rain-night', cls: 'rain' }
          ],
          also: ['rain-night'],
          hotspots: state.phase === 'intro' ? [] : hs
        };
      }

      case 'copext': return {
        bg: 'bg-copext.jpg',
        layers: [{ id: 'rain-copext', cls: 'rain' }],
        also: ['uniform'], alsoBg: ['bg-copint.jpg'],            // the inside of the car is loaded while you stand outside it
        hotspots: [
          { rect: N(1657, 1627, 523, 180), free: true, nav: !!f.carUnlocked, label: 'Door handle', onClick: onCarHandle, use: { keys: onCarUnlock } },
          { rect: N(1490, 450, 1200, 860), label: 'Car window', onClick: () => talk('copext:Car window') },
          { rect: N(700, 740, 320, 340), label: 'Side mirror', onClick: () => talk('copext:Side mirror') }
        ]
      };

      case 'copint': return {
        bg: 'bg-copint.jpg',
        layers: [f.uniformWorn ? null : { id: 'uniform' }, { id: 'rain-copint', cls: 'rain' }],
        hotspots: [
          f.uniformWorn ? null : { rect: N(1776, 1132, 796, 504), free: true, label: 'Police uniform', onClick: onUniformClick },
          { rect: N(270, 300, 1230, 1320), label: 'Steering wheel', onClick: () => talk('copint:Steering wheel') }
        ]
      };

      case 'finale': return {
        bg: (CFG.finale && CFG.finale.ending === 'paragraph') ? 'bg-finale.jpg' : 'run_animation/layers/still_recolored.webp',   // the arcade is framed on the right for the letter ending: the same pink/blue picture as bg-finale-right.jpg, with her recoloured hair and skin (it is also the first picture of her run, see RunFx)
        layers: [],                                  // the picture stays the pink one; the ending text is laid over it (#finale-text)
        hotspots: []
      };
    }
  }

  function payUse() {
    return state.flags.grabberCollected && !state.flags.moneyPaid ? { money: onPay } : {};
  }

  function viewFiles(v) {
    const files = [A(v.bg)];
    const add = id => { const l = lay(id); if (l) files.push(A(l.f)); };
    v.layers.forEach(l => { if (l) add(l.id); });
    (v.also || []).forEach(add);
    (v.alsoBg || []).forEach(f => files.push(A(f)));          // backgrounds of views reachable from here, loaded ahead so the next view appears at once
    return files;
  }

  // ---------------------------------------------------------------- rendering
  let navSeq = 0;
  async function showView(id) {
    if (id === 'title' && TitleFx.running()) return;      // already on the title and it is playing: do not restart it
    const seq = ++navSeq;
    const v = getView(id);
    v.id = id;
    const files = viewFiles(v);
    await ensureAssets(files);
    if (seq !== navSeq) return;
    draw(v);
    TitleFx.sync(id === 'title');
    releaseExcept(new Set(files));
    syncAmbience(id);
  }

  // ---------------------------------------------------------------- title: the art fades in, then LOVE / TO / DEATH push in from a little further back and light up word by word like neon tubes
  // The letters, the TM and the subtitle are their own sprites over a plate with them removed, so they can fade in and move on their own. Per word: the letters,
  // a near-black dim layer, a coloured halo and a hot rim; only opacity (and one group transform) changes, so it is cheap on the Pi. Dark rain falls over the art
  // behind the letters. Nothing repeats: every flicker is drawn fresh, with its own length, depth and mix of glow / rim / darkening, and each word has its own hum.
  // Sound: the supplied tube-light recording (strike -> LOVE, second hit -> TO, then the hum loops) through Web Audio, and the night music; both fade out with the
  // screen when the game starts. Tune in config.js -> titleFx / titleRain.
  function buildTitleRain() {
    const R = Object.assign({ count: 230, angleDeg: 67, color: 'rgb(108,130,124)', darkColor: 'rgb(8,2,2)', darkShare: .3, bias: 1.4,
      aNear: .34, aFar: .09, wNear: 1.9, wFar: .7, lenNear: 58, lenFar: 12, spNear: 1150, spFar: 300 }, CFG.titleRain || {});
    const cvs = document.createElement('canvas');
    cvs.width = 1280; cvs.height = 720; cvs.className = 'raincanvas';
    cvs.style.cssText = 'position:absolute;left:0;top:0;width:1280px;height:720px;pointer-events:none;opacity:0';
    const g = cvs.getContext('2d');
    const rnd = (a, b) => a + Math.random() * (b - a), lerp = (a, b, t) => a + (b - a) * t;
    const th = R.angleDeg * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th);          // direction of fall on screen (y down), like the painted streaks
    const spawn = first => {
      const q = Math.pow(Math.random(), R.bias), len = lerp(R.lenFar, R.lenNear, q) * rnd(.8, 1.2);       // q: 0 far .. 1 near
      const y = first ? rnd(-100, 720) : -len - rnd(0, 60);
      return { x: rnd(-380, 1300), y, len, w: lerp(R.wFar, R.wNear, q), a: lerp(R.aFar, R.aNear, q), v: lerp(R.spFar, R.spNear, q) * rnd(.9, 1.1), dark: Math.random() < R.darkShare };
    };
    const drops = []; for (let i = 0; i < R.count; i++) drops.push(spawn(true));
    let last = performance.now();
    function frame(now) {
      if (!cvs.isConnected) return;
      requestAnimationFrame(frame);
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      if (document.hidden) return;
      g.clearRect(0, 0, 1280, 720); g.lineCap = 'round';
      for (let i = 0; i < drops.length; i++) {
        const o = drops[i];
        o.x += dx * o.v * dt; o.y += dy * o.v * dt;
        if (o.y - o.len * dy > 720 || o.x - o.len * dx > 1300) { drops[i] = spawn(false); continue; }
        const hx = o.x, hy = o.y, mx = hx - dx * o.len * .5, my = hy - dy * o.len * .5, tx = hx - dx * o.len, ty = hy - dy * o.len;
        g.strokeStyle = o.dark ? R.darkColor : R.color;
        const al = o.dark ? Math.min(1, o.a * 1.5) : o.a;
        g.globalAlpha = al * .35; g.lineWidth = o.w * .7; g.beginPath(); g.moveTo(tx, ty); g.lineTo(mx, my); g.stroke();      // faint tail
        g.globalAlpha = al; g.lineWidth = o.w; g.beginPath(); g.moveTo(mx, my); g.lineTo(hx, hy); g.stroke();                   // brighter head
      }
    }
    requestAnimationFrame(frame);
    return cvs;
  }

  const TitleFx = (() => {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
    const smooth = x => { x = clamp01(x); return x * x * (3 - 2 * x); };
    const cfg = () => Object.assign({ startMs: 600, wordGapMs: [650, 950], idleMs: [2400, 7000], dimMax: 0.6, hum: 0.07, fadeInMs: 700, pushMs: 4200, pushFrom: 0.88, outMs: 1300, bgFadeMs: 1800, rainDelayMs: 400, subFadeMs: 1500, subLeadMs: -200 }, CFG.titleFx || {});
    // A flicker is a list of steps [holdMs, level, rampMs]: the tube heads for `level` (0 dark .. 1 fully lit) over rampMs, then holds it.
    function levelAt(steps, e, from) {
      let t = 0, prev = from;
      for (const [hold, lv, ramp] of steps) {
        if (e < t + hold) { const r = Math.min(ramp, hold); return prev + (lv - prev) * (r > 0 ? Math.min(1, (e - t) / r) : 1); }
        t += hold; prev = lv;
      }
      return prev;
    }
    const total = steps => steps.reduce((a, s) => a + s[0], 0);
    const firstFlash = steps => { let t = 0; for (const s of steps) { if (s[1] >= .45) return t; t += s[0]; } return 0; };   // when the first real flash lands

    // how a word first lights up: three different characters
    const IGNITE = {
      nervous() {
        const s = [[rnd(90, 240), rnd(0, .1), 0]], n = 3 + (Math.random() * 3 | 0);
        for (let i = 0; i < n; i++) { s.push([rnd(28, 75), rnd(.45, 1), rnd(6, 16)]); s.push([rnd(35, 130), rnd(0, .35), rnd(6, 16)]); }
        s.push([rnd(80, 170), rnd(.75, .95), rnd(15, 30)], [60, 1, 40]); return s;
      },
      hard() { return [[rnd(220, 420), 0, 0], [rnd(55, 95), 1, 10], [rnd(140, 300), rnd(.05, .28), 10], [rnd(60, 110), rnd(.7, .9), 16], [rnd(70, 130), rnd(.2, .5), 10], [60, 1, 30]]; },
      lazy() {
        const s = [[rnd(100, 220), 0, 0]];
        [.12, .28, .16, .46, .3, .72, .55, .92].forEach(l => s.push([rnd(55, 170), Math.min(1, Math.max(0, l + rnd(-.05, .05))), rnd(30, 80)]));
        s.push([60, 1, 40]); return s;
      }
    };
    // glitches once lit: from barely noticeable to a full drop-out. Each carries how much it takes from the glow (gExp), the rim (rimK) and the letters (dimK).
    const GLITCH = [
      [.40, () => { const lo = rnd(.62, .9), s = []; for (let i = 0, n = 4 + (Math.random() * 6 | 0); i < n; i++) s.push([rnd(28, 75), rnd(lo, 1), rnd(8, 20)]); s.push([40, 1, 20]); return { steps: s, rimK: rnd(.2, .5), dimK: rnd(.2, .5), gExp: rnd(1.2, 1.8) }; }],   // buzz: a faint shiver
      [.25, () => { const s = []; for (let i = 0, n = 2 + (Math.random() * 3 | 0); i < n; i++) { s.push([rnd(35, 110), rnd(.04, .5), rnd(6, 18)]); s.push([rnd(40, 130), rnd(.65, 1), rnd(8, 22)]); } s.push([40, 1, 20]); return { steps: s, rimK: rnd(.45, .95), dimK: rnd(.5, 1), gExp: rnd(1.4, 2.2) }; }],   // stutter
      [.15, () => ({ steps: [[rnd(90, 320), rnd(0, .12), rnd(8, 16)], [rnd(40, 75), rnd(.35, .7), rnd(8, 16)], [rnd(30, 70), rnd(.04, .3), rnd(8, 16)], [rnd(45, 100), rnd(.75, 1), rnd(10, 22)], [40, 1, 20]], rimK: rnd(.7, 1), dimK: rnd(.8, 1), gExp: rnd(1.6, 2.2) })],   // drop-out and relight
      [.20, () => { const lo = rnd(.45, .72), a = rnd(220, 420); return { steps: [[a, lo, a * rnd(.6, 1)], [rnd(120, 380), lo, 0], [rnd(280, 520), 1, rnd(260, 500)]], rimK: rnd(.2, .5), dimK: rnd(.15, .4), gExp: rnd(1.2, 1.6) }; }]    // sag: slowly dims and comes back
    ];
    function pickGlitch() { let r = Math.random(); for (const [w, f] of GLITCH) { if ((r -= w) <= 0) return f(); } return GLITCH[0][1](); }

    // ---- sound. The tubes go through Web Audio: a sample-accurate start, a loop with no gap, and gain ramps with no stepping (an <audio> element loop leaves a
    // gap and a volume ramp done in steps clicks). The recording is cut so the hum loop picks up exactly where the intro stops (tools/titlefx/make_title_audio.py)
    // and is embedded in assets/title-audio.js: a page opened from file:// (the Pi kiosk) cannot fetch() files to decode. The night music is a plain <audio>.
    let ctx = null, bufs = null, loading = null, au = null, blocked = false, unlocked = false;
    function audioInit() {
      if (loading) return loading;
      const AC = window.AudioContext || window.webkitAudioContext, T = window.TITLE_AUDIO;
      if (!AC || !T) return (loading = Promise.resolve(null));
      if (!((CFG.volumes || {}).titleTubes > 0)) return (loading = Promise.resolve(null));          // volumes.titleTubes 0 = the tube-light sound is off: no audio context, nothing decoded, the picture never waits for it
      try { ctx = new AC(); } catch (e) { return (loading = Promise.resolve(null)); }
      const dec = b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Promise((res, rej) => { const p = ctx.decodeAudioData(u.buffer, res, rej); if (p && p.catch) p.catch(rej); }); };
      loading = Promise.all([dec(T.intro), dec(T.hum)]).then(r => (bufs = { intro: r[0], hum: r[1] }), () => null);
      return loading;
    }
    function stopAudio(ms) {
      const cur = au; au = null; if (!cur) return;
      cur.timers.forEach(clearTimeout);
      if (cur.tubes && ctx) {
        const { master, si, sh } = cur.tubes, t = ctx.currentTime;
        master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0.0001, t + Math.max(.03, (ms || 0) / 1000));
        setTimeout(() => { try { si.stop(); sh.stop(); } catch (e) {} try { master.disconnect(); } catch (e) {} }, (ms || 0) + 120);
      }
      const m = cur.music; if (!m) return;
      const v0 = m.volume; let i = 0; const n = Math.max(1, Math.round((ms || 0) / 40));
      const t = setInterval(() => { i++; m.volume = Math.max(0, v0 * (1 - i / n)); if (i >= n) { clearInterval(t); m.pause(); } }, 40);
    }
    // eA: when (ms after the title appears) the recording should start; elapsed(): ms since the title appeared; shift(ms): move the picture later if the sound is not ready in time
    function startAudio(eA, elapsed, shift) {
      const F = CFG.audioFiles || {}, V = CFG.volumes || {};
      const cur = au = { music: null, tubes: null, timers: [] };
      const TM = F.titleMusic || F.nightMusic;                      // the title menu song (falls back to the night music if no title song is set)
      if (TM) {
        const m = cur.music = new Audio(TM); m.loop = true; m.volume = 0; m.preload = 'auto';
        try { const p = m.play(); if (p && p.catch) p.catch(err => { if (err && err.name === 'NotAllowedError') blocked = true; }); } catch (e) {}
        const to = V.titleMusic != null ? V.titleMusic : (V.nightMusic || .3); let i = 0;           // the music eases in
        const t = setInterval(() => { if (au !== cur) { clearInterval(t); return; } i++; m.volume = to * Math.sin(Math.min(1, i / 38) * Math.PI / 2); if (i >= 38) clearInterval(t); }, 40);
      }
      audioInit().then(() => {
        if (au !== cur || !bufs) return;
        const go = () => {
          if (au !== cur) return;
          if (ctx.state !== 'running') { blocked = true; return; }
          const lat = (ctx.outputLatency || ctx.baseLatency || 0) * 1000;
          let need = eA - elapsed();
          if (need < 80 + lat) { shift(80 + lat - need); need = 80 + lat; }                 // not ready in time: the picture waits for the sound
          const at = ctx.currentTime + (need - lat) / 1000;
          const master = ctx.createGain(); master.gain.value = V.titleTubes != null ? V.titleTubes : 1; master.connect(ctx.destination);
          const si = ctx.createBufferSource(); si.buffer = bufs.intro; si.connect(master); si.start(at);
          const sh = ctx.createBufferSource(); sh.buffer = bufs.hum; sh.loop = true; sh.connect(master); sh.start(at + bufs.intro.duration);   // picks up where the intro stops
          cur.tubes = { master, si, sh };
        };
        const r = ctx.resume(); if (r && r.then) r.then(go, () => { blocked = true; }); else go();
      });
    }

    let raf = 0, token = 0, running = false;
    function sync(on) { cancelAnimationFrame(raf); raf = 0; token++; running = false; if (on) start(); else stopAudio(200); }
    function start() {
      const C = cfg(), my = token;
      const scene = $('scene');
      const q = k => scene.querySelector('.layer[data-id="tfx-' + k + '"]');
      const els = TITLE_WORDS.map(w => ['text', 'dim', 'glow', 'edge'].map(k => q(k + '-' + w)));
      const subEl = q('sub'), bg = scene.querySelector('.bg');
      if (els.some(r => r.some(e => !e)) || !subEl || !bg) return;
      // one wrapper so the whole title can be pushed in with a single transform
      let wrap = els[0][0].parentNode !== scene ? els[0][0].parentNode : null;          // a replay reuses the wrapper (and the rain) from the first run
      let rain = scene.querySelector('.raincanvas');
      if (!rain) { rain = buildTitleRain(); scene.insertBefore(rain, els[0][0]); }       // dark rain: over the art, behind the letters
      if (!wrap) { wrap = document.createElement('div'); scene.appendChild(wrap); }
      wrap.style.cssText = 'position:absolute;left:0;top:0;width:1280px;height:720px;transform-origin:627px 323px;will-change:transform;pointer-events:none;transform:scale(' + C.pushFrom + ')';
      els.forEach(r => r.forEach(e => { wrap.appendChild(e); e._o = parseFloat(e.style.opacity); }));
      wrap.appendChild(subEl); subEl.style.opacity = 0; subEl._o = 0;
      const set = (el, v) => { v = clamp01(v); if (Math.abs(v - el._o) > 0.004) { el._o = v; el.style.opacity = v.toFixed(3); } };
      bg.style.opacity = 0; bg._o = 0; rain.style.opacity = 0; rain._o = 0;

      // light-up schedule: LOVE and TO flash with the recording's strike (0.24 s) and second hit (1.12 s); DEATH builds under the decaying buzz
      const pair = Math.random() < .5 ? ['nervous', 'hard'] : ['hard', 'nervous'], all = Object.keys(IGNITE);
      const seqs = [IGNITE[pair[0]](), IGNITE[pair[1]](), IGNITE[all[Math.random() * all.length | 0]]()];
      const off = seqs.map(firstFlash);
      const F0 = C.startMs + off[0], F1 = F0 + 880, F2 = F1 + rnd(C.wordGapMs[0], C.wordGapMs[1]);
      const ign = [F0, F1, F2].map((F, i) => ({ t0: F - off[i], steps: seqs[i], end: F - off[i] + total(seqs[i]) }));
      const eA = F0 - 240;                                      // when the recording starts, so its first strike lands on LOVE's first flash
      const lit = Math.max.apply(null, ign.map(o => o.end));
      const subT = lit + C.subLeadMs;                            // the subtitle comes in as the last word settles
      const hum = TITLE_WORDS.map(() => ({ f1: rnd(1.5, 2.6), p1: rnd(0, 6.3), f2: rnd(7, 13), p2: rnd(0, 6.3) }));
      let events = [], nextIdle = lit + rnd(C.idleMs[0], C.idleMs[1]) * .6;
      let t0 = performance.now();
      startAudio(eA, () => performance.now() - t0, d => { t0 += d; });
      running = true;

      function spawn(e) {
        const r = Math.random(), first = Math.floor(Math.random() * 3);
        const words = r < .6 ? [[first, 0, 1]]
          : r < .85 ? (first === 2 ? [[1, 0, 1], [2, rnd(30, 90), rnd(.4, .8)]] : [[first, 0, 1], [first + 1, rnd(30, 90), rnd(.4, .8)]])
          : [[0, 0, rnd(.6, 1)], [1, rnd(40, 110), rnd(.5, 1)], [2, rnd(80, 200), rnd(.5, 1)]];       // a power surge: all three, one after another
        words.forEach(([w, delay, depth]) => { const g = pickGlitch(); events.push(Object.assign(g, { w, t0: e + delay, dur: total(g.steps), depth })); });
      }
      function frame(now) {
        if (my !== token || !wrap.isConnected) return;
        const e = now - t0;
        set(bg, smooth(e / C.bgFadeMs));                                              // the art fades in from black
        set(rain, smooth((e - C.rainDelayMs) / C.bgFadeMs));                          // and the rain with it
        set(subEl, smooth((e - subT) / C.subFadeMs));                                 // then the subtitle
        const x = clamp01(e / C.pushMs); wrap.style.transform = 'scale(' + (C.pushFrom + (1 - C.pushFrom) * smooth(x)).toFixed(4) + ')';   // a gentle push in: eases in, eases out
        if (!events.length && e >= nextIdle) { spawn(e); nextIdle = Infinity; }
        for (let i = 0; i < 3; i++) {
          const u = clamp01((e - ign[i].t0) / C.fadeInMs), f = 1 - (1 - u) * (1 - u);          // the letters fade in as their tube starts to flicker
          let lvl = e < ign[i].t0 ? 0 : e < ign[i].end ? levelAt(ign[i].steps, e - ign[i].t0, 0) : 1;
          let rimK = 1, dimK = 1, gExp = 1.6;
          for (const ev of events) if (ev.w === i && e >= ev.t0 && e < ev.t0 + ev.dur) {
            const L = 1 - (1 - levelAt(ev.steps, e - ev.t0, 1)) * ev.depth;
            if (L < lvl) lvl = L;
            rimK = ev.rimK; dimK = ev.dimK; gExp = ev.gExp;
          }
          const s = e / 1000, h = hum[i], h1 = .5 + .5 * Math.sin(s * h.f1 + h.p1), h2 = .5 + .5 * Math.sin(s * h.f2 + h.p2);
          const glow = Math.pow(Math.max(lvl, 0), gExp) * (1 - C.hum * (1 - h1) - C.hum * .45 * h2);
          set(els[i][0], f);
          set(els[i][1], (1 - lvl) * C.dimMax * dimK * f);
          set(els[i][2], glow * f);
          set(els[i][3], (1 - (1 - lvl) * rimK) * f);
        }
        if (events.length) {
          events = events.filter(ev => e < ev.t0 + ev.dur);
          if (!events.length) nextIdle = e + (Math.random() < .12 ? rnd(150, 600) : rnd(C.idleMs[0], C.idleMs[1]));     // now and then two in quick succession
        }
        raf = requestAnimationFrame(frame);
      }
      raf = requestAnimationFrame(frame);
    }
    // the player pressed start: the title, its sounds and the screen fade to black together (the wake-up then starts from black)
    function leave(visual) {                          // visual(ms): what the picture does while the sound goes (the sinking fade); default: a plain fade to black
      const ms = cfg().outMs;
      stopAudio(ms);
      return (visual ? visual(ms) : veilTo(1, ms)).then(() => { cancelAnimationFrame(raf); raf = 0; token++; running = false; });
    }
    // browsers may refuse sound before the first click: then the first click replays the title with sound, and the next one starts the game (the Pi kiosk allows autoplay, so it never needs this)
    return {
      sync, leave, running: () => running,
      warm: audioInit,
      needsUnlock: () => blocked && !unlocked,
      unlock() { unlocked = true; blocked = false; if (ctx && ctx.resume) ctx.resume(); sync(false); sync(true); },
      replay() { sync(false); sync(true); }
    };
  })();
  function refresh() { showView(state.phase === 'title' ? 'title' : topView()); }

  function draw(v) {
    const scene = $('scene');
    scene.innerHTML = '';
    const bg = cloneImg(A(v.bg));
    bg.className = 'bg';
    scene.appendChild(bg);

    v.layers.forEach(l => {
      if (!l) return;
      if (l.cls === 'rain') { scene.appendChild(buildRain(l.id)); return; }
      if (l.cls === 'lights') { scene.appendChild(buildNightLights()); return; }
      const d = lay(l.id);
      const el = cloneImg(A(d.f));
      el.className = 'layer' + (l.cls ? ' ' + l.cls : '');
      el.dataset.id = l.id;
      el.style.left = (l.x != null ? l.x : d.x) + 'px';
      el.style.top = (l.y != null ? l.y : d.y) + 'px';
      el.style.width = d.w + 'px';
      el.style.height = d.h + 'px';
      if (l.op != null && l.op !== 1) el.style.opacity = l.op;
      scene.appendChild(el);
    });

    // Effective click area per hotspot: an edited rect (hotspot editor) is used exactly as drawn there;
    // otherwise the coded rect grown by hotspotPadPx. Largest first so small hotspots sit on top.
    const pad = CFG.hotspotPadPx;
    const items = v.hotspots.filter(Boolean).map(h => {
      const key = hsKey(v.id, h);
      const ov = rectOverrides[key];
      const gone = ov === 'deleted';
      const rings = (ov && !gone && !Array.isArray(ov)) ? (ov.rings || (ov.p ? [ov.p] : null)) : null;
      let r;
      if (rings) {
        const flat = [].concat.apply([], rings);
        const xs = flat.map(p => p[0]), ys = flat.map(p => p[1]);
        const x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
        r = [x0, y0, Math.max.apply(null, xs) - x0, Math.max.apply(null, ys) - y0];
      }
      else if (ov && !gone) r = ov.slice();
      else {
        const [x, y, w, hh] = h.rect;
        const x0 = Math.max(0, x - pad), y0 = Math.max(0, y - pad);
        r = [x0, y0, Math.min(1280, x + w + pad) - x0, Math.min(720, y + hh + pad) - y0];
      }
      let area = r[2] * r[3];                                    // multi-part shapes sort by their bounding box (they sit underneath)
      if (rings && rings.length === 1) { const poly = rings[0]; area = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; } area = Math.abs(area) / 2; }
      return { h, key, r, isDefault: !ov, deleted: gone, rings, area };
    }).sort((a, b) => b.area - a.area);
    lastHotspots = items.map(i => ({ key: i.key, label: i.h.label, x: i.r[0], y: i.r[1], w: i.r[2], h: i.r[3], isDefault: i.isDefault, deleted: i.deleted, rings: i.rings || null }));
    if (!editing) items.filter(i => !i.deleted).forEach(({ h, r, rings }) => {
      const b = document.createElement('button');
      b.className = 'hotspot';
      b.style.left = r[0] + 'px'; b.style.top = r[1] + 'px'; b.style.width = r[2] + 'px'; b.style.height = r[3] + 'px';
      // angled shape: clip the button to the polygon (the browser only registers clicks inside the clip)
      if (rings && rings.length === 1) b.style.clipPath = 'polygon(' + rings[0].map(p => (((p[0] - r[0]) / (r[2] || 1)) * 100).toFixed(2) + '% ' + (((p[1] - r[1]) / (r[3] || 1)) * 100).toFixed(2) + '%').join(',') + ')';
      else if (rings) b.style.clipPath = 'path(evenodd, "' + rings.map(ring => 'M ' + ring.map(p => (p[0] - r[0]).toFixed(1) + ' ' + (p[1] - r[1]).toFixed(1)).join(' L ') + ' Z').join(' ') + '")';
      b._h = h;
      b.addEventListener('pointerenter', () => setHover(h.label, h));
      b.addEventListener('pointerleave', () => setHover(null));
      if (h.slider) mountVolumeSlider(b);
      else b.addEventListener('click', () => activate(h));
      scene.appendChild(b);
    });

    $('back').disabled = !(state.phase === 'play' && state.stack.length > 1);
    setHover(null);
    rehover();
    if (hooks.onDraw) hooks.onDraw(v);
  }

  // live rain: drops fall through real depth (a pinhole camera looking down the street), so far rain is tiny, dim and slow and
  // near rain is long and bright; ripples on the pavement scale by row. Settings live in config.js (rain), tuned in the Rain tuner.
  // The street view gets the full treatment; the car close-up gets drops only (no ripples, no coloured light).
  const inPolyPts = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const RAIN_LIGHTS = [{x:480,y:60,r:210,c:[255,245,225]},{x:445,y:300,r:170,c:[120,240,225]},{x:860,y:150,r:280,c:[255,110,190]},{x:1060,y:340,r:230,c:[110,225,225]}];
  function buildRain(id) {
    if (id === 'rain-copext' || id === 'rain-copint' || id === 'rain-pebbles') return buildCarRain(id === 'rain-copext' ? 'ext' : id === 'rain-pebbles' ? 'ground' : 'int');
    const R = JSON.parse(JSON.stringify(CFG.rain));
    const street = id === 'rain-night';
    if (!street) { R.splash.rate = 0; R.light.strength = 0; }
    const cvs = document.createElement('canvas');
    cvs.width = 1280; cvs.height = 720; cvs.className = 'raincanvas';
    cvs.style.cssText = 'position:absolute;left:0;top:0;width:1280px;height:720px;pointer-events:none';
    const g = cvs.getContext('2d');
    const C = R.cam, D = R.drops, S = R.splash;
    const rnd = (a, b) => a + Math.random() * (b - a), lerp = (a, b, t) => a + (b - a) * t;
    const topY = Z => C.h + (C.hy + 160) / C.f * Z;
    let camX = 0, camT = 0;
    const spawn = top => { const Z = D.zMin + (D.zMax - D.zMin) * Math.pow(Math.random(), D.bias); return { X: rnd(-.85, 1.2) * Z + camX, Y: top ? topY(Z) + rnd(0, 2) : rnd(0, topY(Z)), Z, v: rnd(8, 11) }; };
    const drops = []; for (let i = 0; i < D.count; i++) drops.push(spawn(false));
    const pj = (X, Y, Z) => [C.cx + C.f * (X - camX) / Z, C.hy + C.f * (C.h - Y) / Z];
    const tOf = Z => { const n = 1 / D.zNear, f = 1 / D.zFar; return Math.max(0, Math.min(1.25, (1 / Z - f) / (n - f))); };
    const glow = (x, y) => { let r = 0, gc = 0, b = 0, a = 0; for (const L of RAIN_LIGHTS) { const dx = x - L.x, dy = y - L.y, d2 = (dx * dx + dy * dy) / (L.r * L.r); if (d2 < 2.5) { const w = Math.exp(-d2 * 1.6); r += L.c[0] * w; gc += L.c[1] * w; b += L.c[2] * w; a += w; } } return a > .02 ? [r, gc, b, Math.min(1, a)] : null; };
    const inZone = (x, y) => { const z = S.zone; let c = false; for (let i = 0, j = z.length - 1; i < z.length; j = i++) { const xi = z[i][0], yi = z[i][1], xj = z[j][0], yj = z[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const splashR = y => { const df = S.yFar - C.hy, dn = S.yNear - C.hy; if (dn <= df + 1) return S.rNear; return Math.max(.5, S.rFar + (S.rNear - S.rFar) / (dn - df) * ((y - C.hy) - df)); };
    // objects standing in the street (the hydrant, the green box, the police car, the officers' feet): a ripple never lands on them. Silhouettes in config rain.splash.avoid (1280x720 art px);
    // a ripple is refused if its centre or any of its edges (it grows to splashR wide) would be inside one, so none ever overlaps an object
    const AVOID = S.avoid || [];
    const insideAny = (x, y) => { for (let i = 0; i < AVOID.length; i++) if (inPolyPts(AVOID[i], x, y)) return true; return false; };
    const blockedRipple = (x, y) => {
      if (!AVOID.length) return false;
      const rx = splashR(y) + 1, ry = splashR(y) * S.flat + 1;
      if (insideAny(x, y) || insideAny(x - rx * .5, y) || insideAny(x + rx * .5, y)) return true;
      for (let a = 0; a < 6.2832; a += .3927) if (insideAny(x + Math.cos(a) * rx, y + Math.sin(a) * ry)) return true;      // 16 points round the full-size ripple
      return false;
    };
    const rip = []; let acc = 0, last = performance.now(), t = 0;
    function frame(now) {
      if (!cvs.isConnected) return;
      requestAnimationFrame(frame);
      const dt = Math.min(.05, (now - last) / 1000); last = now; t += dt;
      if (document.hidden) return;
      camT += (((cx / 1280) - .5) * 1.8 * .5 + Math.sin(t * .35) * .25 - camT) * Math.min(1, dt * 3); camX = camT;   // slight parallax from the cursor, plus a slow drift
      g.clearRect(0, 0, 1280, 720); g.lineCap = 'round';
      for (let i = 0; i < drops.length; i++) {
        const o = drops[i];
        o.Y -= o.v * D.speed * dt; o.X += D.wind * dt;
        if (o.Y <= 0) { drops[i] = spawn(true); continue; }
        const h = pj(o.X, o.Y, o.Z); if (h[0] > 1500 || h[0] < -260) continue;
        const tl = pj(o.X - D.wind * D.tail, o.Y + o.v * D.speed * D.tail, o.Z);
        let vx = tl[0] - h[0], vy = tl[1] - h[1]; const L = Math.hypot(vx, vy) || 1;
        const q = tOf(o.Z), want = Math.min(D.maxLen, Math.max(2, lerp(D.lFar, D.lNear, q))), k = want / L; vx *= k; vy *= k;
        const w = Math.max(.5, lerp(D.wFar, D.wNear, q)), a = Math.max(0, Math.min(1, lerp(D.aFar, D.aNear, q)));
        let col = 'rgb(235,240,254)', boost = 0;
        if (R.light.strength > 0) { const gl = glow(h[0], h[1]); if (gl) { const m = R.light.strength; col = 'rgb(' + ((235 * (1 - gl[3] * m) + gl[0] * m) | 0) + ',' + ((240 * (1 - gl[3] * m) + gl[1] * m) | 0) + ',' + ((254 * (1 - gl[3] * m) + gl[2] * m) | 0) + ')'; boost = gl[3] * .35 * m; } }
        g.strokeStyle = col;
        const mx = h[0] + vx * .45, my = h[1] + vy * .45;
        g.globalAlpha = Math.min(1, (a + boost) * .35); g.lineWidth = w * .7; g.beginPath(); g.moveTo(h[0] + vx, h[1] + vy); g.lineTo(mx, my); g.stroke();
        g.globalAlpha = Math.min(1, a + boost); g.lineWidth = w; g.beginPath(); g.moveTo(mx, my); g.lineTo(h[0], h[1]); g.stroke();
      }
      if (S.rate > 0) {
        acc += dt * S.rate; let tries = 0;
        while (acc > 1 && tries++ < 40) { const x = rnd(0, 1280), y = rnd(C.hy + 4, 720); if (Math.random() < Math.pow((y - C.hy) / (720 - C.hy), S.bias) && inZone(x, y) && !blockedRipple(x, y)) { rip.push({ x, y, t: 0 }); acc--; } }
        if (acc > 3) acc = 0;
        g.strokeStyle = 'rgb(235,240,254)'; g.lineWidth = 1.1;
        for (let s = rip.length - 1; s >= 0; s--) { const p = rip[s]; p.t += dt; if (p.t > S.dur) { rip.splice(s, 1); continue; } const u = p.t / S.dur, rx = splashR(p.y) * (.25 + .75 * u); g.globalAlpha = S.alpha * (1 - u); g.beginPath(); g.ellipse(p.x, p.y, rx, rx * S.flat, 0, 0, 6.283); g.stroke(); }
      }
    }
    requestAnimationFrame(frame);
    return cvs;
  }

  // Night street lights, live on a canvas over the art (config.js -> nightLights): street lamps that breathe, the police car's headlamps, brake light, light bar and exhaust,
  // and the arcade neon. All additive glows in the muted tones of the art. The car's lights follow the car: they fade in with it during the night intro.
  function buildNightLights() {
    const NL = CFG.nightLights || {}, GAIN = NL.gain != null ? NL.gain : .5, ON = Object.assign({ lamps: 1, car: 1, brake: 1, exhaust: 1, bar: 1, arcade: 1, flash: 1 }, NL.groups || {});
    const cvs = document.createElement('canvas');
    cvs.width = 1280; cvs.height = 720; cvs.className = 'lightscanvas';
    cvs.style.cssText = 'position:absolute;left:0;top:0;width:1280px;height:720px;pointer-events:none';
    const g = cvs.getContext('2d');
    const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, rnd = (a, b) => a + Math.random() * (b - a);
    const SP = {};
    const sprite = rgb => {
      if (SP[rgb]) return SP[rgb];
      const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
      const x = c.getContext('2d'), gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(' + rgb + ',1)'); gr.addColorStop(.22, 'rgba(' + rgb + ',.6)'); gr.addColorStop(.55, 'rgba(' + rgb + ',.16)'); gr.addColorStop(1, 'rgba(' + rgb + ',0)');
      x.fillStyle = gr; x.fillRect(0, 0, s, s); return (SP[rgb] = c);
    };
    const glow = (rgb, x, y, rx, ry, a) => { if (a <= .002) return; g.globalAlpha = clamp(a * GAIN, 0, 1); g.drawImage(sprite(rgb), x - rx, y - (ry || rx), rx * 2, (ry || rx) * 2); };
    // a wet-street reflection: stacked thin slices that ripple sideways and fade with distance
    const reflect = (rgb, x, y0, y1, w0, w1, a, t, amp) => {
      const n = Math.round((y1 - y0) / 4);
      for (let i = 0; i < n; i++) { const k = i / n, off = Math.sin(t * 1.9 + i * .8) * amp * (.3 + k) + Math.sin(t * 3.1 + i * 1.9) * amp * .3; glow(rgb, x + off, y0 + i * 4, lerp(w0, w1, k), 3, a * Math.pow(1 - k, 1.4)); }
    };
    const car = $('scene').querySelector('[data-id="copcar"]');          // may be mid-fade during the intro: the car's lights follow it
    let carVis = 1, carCheck = 0;
    const tired = { next: 5, t0: -9 }, dip = { next: 4, t0: -9 }, puffs = []; let nextPuff = 0;
    const lv = { r: 0, b: 0 };
    const LAMPS = [
      { x: 480, y: 48, r: 64, rgb: '150,185,205', a: .5, per: 4.3, ph: 0, tired: true },
      { x: 440, y: 247, r: 42, rgb: '110,200,215', a: .5, per: 3.7, ph: 1.7 },
      { x: 448, y: 285, r: 26, rgb: '120,200,215', a: .4, per: 5.1, ph: 3.1 },
      { x: 500, y: 203, r: 24, rgb: '170,190,210', a: .4, per: 4.8, ph: 2.2 }
    ];
    const pattern = (pat, e) => { for (const p of pat) { if (e < p[0]) return p[1]; e -= p[0]; } return 1; };
    function lamps(t) {
      LAMPS.forEach(L => {
        let b = .8 + .12 * Math.sin(t * 2 * Math.PI / L.per + L.ph) + .035 * Math.sin(t * 11 + L.ph * 3) + .025 * Math.sin(t * 17.3 + L.ph);
        if (L.tired) { if (t > tired.next) { tired.t0 = t; tired.next = t + rnd(6, 13); } const e = (t - tired.t0) * 1000; if (e < 300) b *= pattern([[60, .45], [60, .95], [70, .35], [110, 1]], e); }   // dips now and then, like a tired lamp
        const r = L.r * (1 + .05 * Math.sin(t * 2 * Math.PI / L.per + L.ph + 1));
        glow(L.rgb, L.x, L.y, r, r, L.a * b); glow(L.rgb, L.x, L.y, r * .35, r * .35, L.a * .8 * b);
      });
    }
    function headlamps(t, v) {
      const b = (.82 + .18 * Math.sin(t * 2 * Math.PI / 3.6) + .04 * Math.sin(t * 13) + .03 * Math.sin(t * 21.7)) * v;
      glow('140,185,210', 388, 450, 36, 30, .55 * b); glow('150,190,215', 388, 450, 12, 10, .6 * b);
      glow('110,150,175', 300, 480, 120, 15, .12 * (.8 + .2 * Math.sin(t * 1.7)) * v);           // spill on the road ahead of the car
      reflect('120,170,195', 388, 468, 575, 12, 34, .2 * b, t, 7);
    }
    function brake(t, v) {
      const b = (.62 + .38 * (.5 + .5 * Math.sin(t * 2 * Math.PI / 3.2)) + .04 * Math.sin(t * 14) + .03 * Math.sin(t * 23)) * v;
      glow('190,28,42', 731, 442, 30, 30, .7 * b); glow('215,50,60', 731, 442, 9, 11, .8 * b); glow('170,20,40', 731, 445, 78, 62, .2 * b);
      reflect('175,22,40', 731, 500, 625, 14, 40, .3 * b, t, 8);
    }
    function exhaust(t, dt, v) {
      if (v > .5 && t > nextPuff) { puffs.push({ x: 738 + rnd(-2, 2), y: 466, vx: rnd(8, 18), vy: rnd(-30, -22), r: rnd(6, 9), age: 0, life: rnd(2.8, 3.8), ph: rnd(0, 6.3), a: rnd(.7, 1) }); nextPuff = t + rnd(.28, .6); }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i]; p.age += dt; if (p.age > p.life) { puffs.splice(i, 1); continue; }
        const k = p.age / p.life; p.x += (p.vx + Math.sin(p.age * 2.2 + p.ph) * 10) * dt; p.y += p.vy * dt * (1 - .35 * k);
        const r = lerp(p.r, p.r * 5.5, Math.pow(k, .7)), a = .5 * p.a * Math.sin(Math.PI * Math.min(1, k * 1.12)) * (1 - k * .35) * v;
        glow(k < .3 ? '185,85,100' : k < .6 ? '150,95,135' : '110,100,150', p.x, p.y, r, r, a);   // red from the brake light, then violet
      }
    }
    function bar(t, dt, v) {
      const on = ph => { const c = ((t / 1.5) + ph) % 1; return c < .1 || (c >= .2 && c < .3) ? 1 : 0; };      // a double flash, red then blue
      const tr = on(0), tb = on(.5);
      lv.r += (tr - lv.r) * clamp(dt * (tr > lv.r ? 40 : 12), 0, 1); lv.b += (tb - lv.b) * clamp(dt * (tb > lv.b ? 40 : 12), 0, 1);
      const r = lv.r * v, b = lv.b * v;
      glow('200,25,40', 560, 389, 46, 40, .85 * r); glow('230,70,70', 560, 389, 14, 12, .9 * r); glow('190,25,45', 545, 420, 170, 120, .12 * r); glow('190,30,45', 495, 540, 80, 34, .42 * r);
      glow('45,55,215', 588, 388, 46, 40, .85 * b); glow('90,100,240', 588, 388, 14, 12, .9 * b); glow('50,55,200', 610, 420, 170, 120, .12 * b); glow('55,60,210', 572, 532, 80, 34, .42 * b);
    }
    function arcade(t) {
      let s = .85 + .15 * Math.sin(t * 1.25) + .03 * Math.sin(t * 9.1);
      if (t > dip.next) { dip.t0 = t; dip.next = t + rnd(5, 11); } const e = (t - dip.t0) * 1000; if (e < 260) s *= pattern([[50, .55], [60, 1], [60, .4], [90, 1]], e);
      glow('205,80,140', 850, 95, 240, 115, .17 * s); glow('220,110,160', 850, 100, 120, 60, .1 * s);                         // the sign
      glow('90,205,120', 880, 245, 95, 45, .16 * (.82 + .18 * Math.sin(t * 1.9 + 1)));                                          // the green awning
      const sc = .8 + .2 * Math.sin(t * 2 * Math.PI / 2.6) + .05 * Math.sin(t * 15) + .03 * Math.sin(t * 27);                    // the two screens
      glow('70,200,205', 1065, 338, 170, 150, .15 * sc); glow('70,200,205', 825, 355, 110, 100, .13 * sc);
      reflect('70,195,200', 1065, 520, 640, 18, 60, .11 * sc, t, 8); reflect('70,195,200', 825, 520, 620, 12, 40, .09 * sc, t, 6);
      [[980, 235, 170, 205], [775, 290, 100, 130]].forEach((R, i) => {                                                          // a slow refresh band over each screen
        g.save(); g.beginPath(); g.rect(R[0], R[1], R[2], R[3]); g.clip();
        const y = R[1] + ((t * 60 + i * 70) % (R[3] + 60)) - 30, gr = g.createLinearGradient(0, y - 18, 0, y + 18);
        gr.addColorStop(0, 'rgba(120,225,225,0)'); gr.addColorStop(.5, 'rgba(120,225,225,.9)'); gr.addColorStop(1, 'rgba(120,225,225,0)');
        g.globalAlpha = .08 * GAIN; g.fillStyle = gr; g.fillRect(R[0], y - 18, R[2], 36); g.restore();
      });
    }
    // the officer's flashlight: the beam stays exactly as painted in his sprite (same angle, same shape, it never moves). This only adds a soft glow on top of it:
    // a bloom at the lens and a faint brightening inside the painted wedge that breathes slowly. It follows his sprite (only shows while he is there, fades in with him).
    const inv = $('scene').querySelector('[data-id="invest"]');
    let invVis = 0, invN = 0;
    const FP = { x: 1224, y: 389 }, WEDGE = [3, 57];                                         // lens position and the painted wedge's two edges, degrees below horizontal (kept a little inside)
    function flashGlow(t, v) {
      if (v <= .002) return;
      const b = .88 + .12 * Math.sin(t * 2 * Math.PI / 3.4) + .03 * Math.sin(t * 11.3) + .02 * Math.sin(t * 19);
      glow('110,205,255', FP.x, FP.y, 30, 24, .5 * v * b); glow('120,210,255', FP.x, FP.y, 14, 12, .6 * v * b); glow('220,244,255', FP.x, FP.y, 5, 4.5, .75 * v * b);
      const a0 = WEDGE[0] * Math.PI / 180, a1 = WEDGE[1] * Math.PI / 180, am = (a0 + a1) / 2, R = 330;
      const gr = g.createLinearGradient(FP.x, FP.y, FP.x + Math.cos(am) * R, FP.y + Math.sin(am) * R);
      gr.addColorStop(0, 'rgba(110,200,255,.5)'); gr.addColorStop(.25, 'rgba(60,150,255,.24)'); gr.addColorStop(.7, 'rgba(30,110,235,.08)'); gr.addColorStop(1, 'rgba(30,100,230,0)');
      g.globalAlpha = clamp(.55 * v * b * GAIN * 2, 0, 1); g.fillStyle = gr; g.beginPath(); g.moveTo(FP.x, FP.y);
      g.lineTo(FP.x + Math.cos(a0) * R * 1.1, FP.y + Math.sin(a0) * R * 1.1); g.lineTo(FP.x + Math.cos(am) * R * 1.25, FP.y + Math.sin(am) * R * 1.25); g.lineTo(FP.x + Math.cos(a1) * R * 1.1, FP.y + Math.sin(a1) * R * 1.1); g.closePath(); g.fill();
    }
    const t0 = performance.now(); let last = t0, lastDraw = 0, n = 0;
    function frame(now) {
      if (!cvs.isConnected) return;
      requestAnimationFrame(frame);
      if (document.hidden || now - lastDraw < 30) return;                      // about 30 frames a second is plenty for slow light
      const dt = Math.min(.08, (now - last) / 1000); last = now; lastDraw = now; const t = (now - t0) / 1000;
      if (car && n++ % 6 === 0) carVis = parseFloat(getComputedStyle(car).opacity); if (!car) carVis = 1;
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, 1280, 720);
      if (n % 6 === 0 || invN++ % 6 === 0) invVis = inv ? parseFloat(getComputedStyle(inv).opacity) : 0;
      g.globalCompositeOperation = 'lighter';
      if (ON.flash) flashGlow(t, invVis);
      if (ON.arcade) arcade(t);
      if (ON.lamps) lamps(t);
      if (ON.car) headlamps(t, carVis);
      if (ON.brake) brake(t, carVis);
      if (ON.exhaust) exhaust(t, dt, carVis);
      if (ON.bar) bar(t, dt, carVis);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    requestAnimationFrame(frame);
    return cvs;
  }

  // cop car close-ups. Exterior: rain in depth (far rain only shows in the open air behind the car, near rain passes in front of it),
  // little splashes where drops hit the paint and glass, and beads that hold, then slide down with a trail. Interior: beads and
  // rivulets running down the windows. Regions (polygons in 1280x720 stage px) and counts live in config.js (carRain).
  // ---------------------------------------------------------------- water on the patrol car glass and paint (config.js -> carWater; tools/carrain/analyze.py makes the masks and flow)
  // Drops live only on the water-bearing surfaces found in the painting (masks), run in the direction fitted to the arrows Josiah drew, are drawn into the gutters
  // (roof rail -> A-pillar, door seam, pillar edges), pause at the door crease, are absorbed at the window sill, and are real-sized (a drop is 1-4 px, not 10).
  // Inside, a drop that runs behind the steering wheel, the stalk or the air freshener keeps going but is hidden there, and comes out below.
  const carMaskCache = {};
  function loadMaskImg(uri) {
    return new Promise(res => {
      if (!uri) { res(null); return; }
      const im = new Image();
      im.onload = () => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, 1280, 720).data, a = new Uint8Array(1280 * 720); for (let i = 0; i < a.length; i++) a[i] = d[i * 4]; res(a); };
      im.onerror = () => res(null); im.src = uri;
    });
  }
  function carMasks(kind) {
    if (!carMaskCache[kind]) { const M = window.CARRAIN_MASKS || {}; carMaskCache[kind] = kind === 'ext' ? loadMaskImg(M.ext).then(a => a && { surf: a }) : Promise.all([loadMaskImg(M.int), loadMaskImg(M.intTravel)]).then(r => r[0] && r[1] && { vis: r[0], travel: r[1] }); }
    return carMaskCache[kind];
  }
  function makeWater(kind, M) {
    const C = (CFG.carWater || {})[kind], R = window.CARRAIN; if (!C || !R) return null;
    const FL = R.flow, gutters = (R[kind].gutters || []).map(G => ({ pull: G.pull, speed: G.speed, pts: G.pts, on: G.on || null })), catches = R[kind].catches || [];
    const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
    const N = 1280 * 720;
    const surfAt = kind === 'ext' ? (x, y) => { x |= 0; y |= 0; return (x < 0 || y < 0 || x >= 1280 || y >= 720) ? 0 : M.surf[y * 1280 + x]; }
                                  : (x, y) => { x |= 0; y |= 0; return (x < 0 || y < 0 || x >= 1280 || y >= 720) ? 0 : (M.travel[y * 1280 + x] ? 1 : 0); };
    const visAt = kind === 'ext' ? (x, y) => surfAt(x, y) !== 0 : (x, y) => { x |= 0; y |= 0; return x >= 0 && y >= 0 && x < 1280 && y < 720 && M.vis[y * 1280 + x] > 0; };
    const NAME = { 60: 'glass', 120: 'body', 180: 'pillar', 240: 'roof', 1: 'glass' };
    const keyOf = (sf, y) => sf === 120 ? (y < FL.upperBelowY ? 'bodyU' : 'bodyL') : NAME[sf];
    // spots where a drop can be seen, by surface
    const spots = {};
    for (let y = 2; y < 718; y += 3) for (let x = 2; x < 1278; x += 3) {
      if (!visAt(x, y)) continue;
      const k = kind === 'ext' ? keyOf(M.surf[y * 1280 + x], y) : 'glass'; (spots[k] = spots[k] || []).push(x, y);
    }
    const spot = k => { const a = spots[k]; if (!a || !a.length) return null; const i = ((Math.random() * a.length / 2) | 0) * 2; for (let t = 0; t < 4; t++) { const x = a[i] + rnd(-1.4, 1.4), y = a[i + 1] + rnd(-1.4, 1.4); if (visAt(x, y)) return [x, y]; } return [a[i], a[i + 1]]; };
    const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const flowAt = (sf, x, y) => {
      if (kind === 'int') { const d = FL.intDeg * Math.PI / 180; return [Math.sin(d), Math.cos(d)]; }
      if (sf === 180) return norm(FL.pillar[0], FL.pillar[1]);
      if (sf === 120 && y < FL.upperBelowY) { const u = FL.upperDeg, d = (u[0] + (u[1] - u[0]) * clamp((x - u[2]) / (u[3] - u[2]), 0, 1)) * Math.PI / 180; return [Math.sin(d), Math.cos(d)]; }
      return norm(x - FL.vp[0], y - FL.vp[1]);                                           // glass, lower door, roof edge: toward the vanishing point of "down"
    };
    const nearest = (G, x, y) => {                                                        // closest point on a gutter line and its direction
      let best = 1e9, bx = 0, by = 0, tx = 0, ty = 1;
      for (let i = 0; i < G.pts.length - 1; i++) {
        const a = G.pts[i], b = G.pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1, t = clamp(((x - a[0]) * vx + (y - a[1]) * vy) / L, 0, 1), px = a[0] + vx * t, py = a[1] + vy * t, d = Math.hypot(x - px, y - py);
        if (d < best) { best = d; bx = px; by = py; const l = Math.sqrt(L); tx = vx / l; ty = vy / l; }
      }
      return { d: best, px: bx, py: by, tx, ty };
    };
    const segHit = (ax, ay, bx, by, cx, cy, dx, dy) => { const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx); if (!d) return false; const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d; return t >= 0 && t <= 1 && u >= 0 && u <= 1; };
    const crossing = (ax, ay, bx, by) => { for (const c of catches) for (let i = 0; i < c.pts.length - 1; i++) if (segHit(ax, ay, bx, by, c.pts[i][0], c.pts[i][1], c.pts[i + 1][0], c.pts[i + 1][1])) return c; return null; };
    const canEnter = (from, to) => to !== 0 && (from === to || (from === 240 && to === 180) || (from === 180 && to === 240));   // surface changes are walls, except the roof edge runs into the pillar
    const beads = [], runs = [];
    const rb = C.rBead, rr = C.rRun;
    function newBead(k) {
      const p = spot(k); if (!p) return null;
      const primed = Math.random() < (C.primed != null ? C.primed : .15);
      return { x: p[0], y: p[1], r: rnd(rb[0], rb[1]), g: primed ? rnd(.25, .55) : rnd(.01, .09), slide: rnd(1.9, 2.5), age: 0, life: rnd(C.life[0], C.life[1]), k, a: 0 };
    }
    const counts = {}; Object.keys(C.beads).forEach(k => { counts[k] = 0; });
    function fillBeads(initial) {
      Object.keys(C.beads).forEach(k => { while (counts[k] < C.beads[k]) { const b = newBead(k); if (!b) break; if (initial) { b.age = rnd(0, b.life * .8); b.a = 1; } beads.push(b); counts[k]++; } });
    }
    function makeRun(x, y, r, k) {
      const big = Math.random() < C.bigRun; r = big ? rnd(C.bigR[0], C.bigR[1]) : (r || rnd(rr[0], rr[1]));
      return { age: 0, life: rnd(14, 34), chk: 0, cx: x, cy: y, x, y, r, k, v: 0, vBase: rnd(C.speed[0], C.speed[1]) * (k === 'glass' || k === 'roof' ? 1 : .7) * (.65 + .35 * r / 2.2), moving: Math.random() < .7, t: rnd(.2, 1.4), ph: rnd(0, 6.3), pause: 0, jog: 0, tr: [[x, y]], dead: 0, a: 0 };
    }
    function spawnRun(k) {
      const p = spot(k); if (!p) return;
      if (kind === 'ext' && k === 'glass' && p[1] > 330) return;                          // glass drops start in the upper part, so they have a way to run
      if (kind === 'int' && p[1] > 150) return;
      runs.push(makeRun(p[0], p[1], 0, k));
    }
    let acc = {}; fillBeads(true);
    for (let i = 0; i < Math.round(C.runnersMax * .6); i++) { const ks = Object.keys(C.spawn), k = ks[(Math.random() * ks.length) | 0]; spawnRun(k); }

    function stepRun(o, dt) {
      if (o.dead) { o.dead += dt; return; }
      o.a = Math.min(1, o.a + dt * 4);
      o.age += dt; if (o.age > o.life) { o.dead = .0001; return; }                        // every drop dries or runs off in the end
      o.chk += dt; if (o.chk > 1.6) { if (o.pause <= 0 && Math.hypot(o.x - o.cx, o.y - o.cy) < 3) { o.dead = .0001; return; } o.cx = o.x; o.cy = o.y; o.chk = 0; }   // a drop that is not getting anywhere is gone
      o.t -= dt;
      if (o.t <= 0) { o.moving = !o.moving; o.t = o.moving ? rnd(.7, 2.6) : rnd(.12, .7); }
      if (o.pause > 0) { o.pause -= dt; o.x += o.jog * dt; o.v *= .6; if (o.pause <= 0) o.moving = true; }
      else o.v += ((o.moving ? o.vBase : 0) - o.v) * Math.min(1, dt * (o.moving ? 5 : 9));
      const sf = surfAt(o.x, o.y); let d = flowAt(sf, o.x, o.y), sp = 1;
      for (const G of gutters) {
        if (G.on && G.on.indexOf(sf) < 0) continue;                                       // a gutter only draws in water on its own kind of surface
        const n = nearest(G, o.x, o.y);
        if (n.d < G.pull) { const w = 1 - n.d / G.pull; d = norm(d[0] * (1 - w) + n.tx * w, d[1] * (1 - w) + n.ty * w); sp = Math.max(sp, 1 + (G.speed - 1) * w); o.x += (n.px - o.x) * Math.min(1, dt * 2.5 * w); o.y += (n.py - o.y) * Math.min(1, dt * 2.5 * w); }
      }
      o.ph += dt * 2.3; const wig = Math.sin(o.ph) * 3 * (o.v > 4 ? 1 : 0);
      let step = o.v * sp * dt, nx = o.x + d[0] * step - d[1] * wig * dt, ny = o.y + d[1] * step + d[0] * wig * dt;
      if (sf === 0) { o.dead = .0001; return; }                                          // somehow off every surface
      if (kind === 'ext' && sf === 60 && surfAt(nx, ny) === 120) {                        // the bottom of the window: the drop joins the bead line on the sill and is gone
        beads.push({ x: o.x, y: o.y, r: 1.3, g: 0, slide: 9, age: 0, life: rnd(3, 6), k: 'sill', a: 0 }); o.dead = .0001; return;
      }
      if (kind === 'int' && !canEnter(sf, surfAt(nx, ny))) { o.dead = .0001; return; }     // inside: at the edge of the glass a drop simply goes, it does not turn
      if (!canEnter(sf, surfAt(nx, ny))) {                                              // a wall (frame, handle, mirror, another surface): slide along it, or give up
        let ok = false;
        for (const a of [.45, -.45, .9, -.9, 1.35, -1.35]) { const c = Math.cos(a), s2 = Math.sin(a), dx = d[0] * c - d[1] * s2, dy = d[0] * s2 + d[1] * c, tx = o.x + dx * step, ty = o.y + dy * step; if (canEnter(sf, surfAt(tx, ty)) && dy > -.2) { nx = tx; ny = ty; ok = true; break; } }
        if (!ok) { if (kind === 'int' || sf === 60) { if (kind === 'ext' && o.k === 'glass') beads.push({ x: o.x, y: o.y, r: 1.3, g: 0, slide: 9, age: 0, life: rnd(3, 6), k: 'sill', a: 0 }); o.dead = .0001; return; } nx = o.x; ny = o.y; o.v *= .5; }
      }
      const cr = crossing(o.x, o.y, nx, ny);
      if (cr) {
        if (cr.mode === 'absorb') { if (kind === 'ext' && o.k === 'glass') { const b = { x: nx, y: ny, r: 1.3, g: 0, slide: 9, age: 0, life: rnd(3, 6), k: 'sill', a: 0 }; beads.push(b); } o.dead = .0001; return; }
        if (cr.mode === 'pause' && o.pause <= 0 && !o.crossed) { o.pause = rnd(.5, 1.4); o.moving = false; o.jog = (Math.random() < .5 ? -1 : 1) * rnd(4, 9); o.crossed = true; }
      } else if (o.crossed && surfAt(nx, ny)) o.crossed = o.crossed && o.pause > 0;
      o.x = nx; o.y = ny;
      const l = o.tr[o.tr.length - 1]; if (Math.hypot(o.x - l[0], o.y - l[1]) > 2.5) { o.tr.push([o.x, o.y]); if (o.tr.length > C.trail / 2.5) o.tr.shift(); }
      for (let i = beads.length - 1; i >= 0; i--) {                                      // swallow beads in its path: it grows a little and speeds up
        const b = beads[i]; if (b.k === 'sill') continue;
        if (Math.abs(b.x - o.x) < o.r + b.r + .8 && Math.abs(b.y - o.y) < o.r + b.r + .8 && Math.hypot(b.x - o.x, b.y - o.y) < o.r + b.r) { o.r = Math.min(3.4, Math.sqrt(o.r * o.r + .45 * b.r * b.r)); o.vBase *= 1.04; counts[b.k] = Math.max(0, (counts[b.k] || 1) - 1); beads.splice(i, 1); }
      }
    }
    const FADE = kind === 'int' ? .2 : .35;                                            // how quickly a drop that has run out of surface fades (inside it just goes)
    function step(dt) {
      for (let i = beads.length - 1; i >= 0; i--) {
        const b = beads[i]; b.age += dt;
        if (b.age > b.life + .8) { beads.splice(i, 1); if (counts[b.k] != null) counts[b.k]--; continue; }       // faded out: a new one will land somewhere else
        if (b.age < b.life && b.k !== 'sill') {
          if (b.r < b.slide - .05) b.r = Math.min(b.slide - .05, b.r + b.g * dt);                                 // gathers water, but never grows without limit
          else if (b.g > .2 && runs.length < C.runnersMax) { runs.push(makeRun(b.x, b.y, b.r, b.k)); beads.splice(i, 1); counts[b.k]--; }   // a heavy bead lets go and runs
        }
      }
      fillBeads(false);
      Object.keys(C.spawn).forEach(k => { acc[k] = (acc[k] || 0) + dt * C.spawn[k]; while (acc[k] > 1) { acc[k]--; if (runs.length < C.runnersMax) spawnRun(k); } });
      for (let i = runs.length - 1; i >= 0; i--) { const o = runs[i]; stepRun(o, dt); if (o.dead > FADE) { runs.splice(i, 1); continue; } if (o.v < 3 && o.tr.length > 1 && !o.dead) { /* a stopped drop's trail dries off */ if (Math.random() < dt * 6) o.tr.shift(); } }
    }
    const TINT = kind === 'ext' ? '236,226,255' : '226,220,255';
    // outside the glass is dark, so a drop there shows mostly as light; inside the glass is bright, so a drop shows mostly as a dark rim
    const LOOK = kind === 'ext' ? { rim: .16, fill: .3, edge: .65, hi: .95, trail: 2 } : { rim: .38, fill: .17, edge: .38, hi: .7, trail: 1 };
    function bead(g, x, y, r, a, sx, ang) {
      if (a <= .01) return;
      if (r < 1.15) { g.globalAlpha = a * Math.min(1, .55 * (kind === 'ext' ? 1.5 : 1)); g.fillStyle = 'rgb(' + TINT + ')'; g.beginPath(); g.arc(x - r * .2, y - r * .25, Math.max(.5, r * .55), 0, 6.283); g.fill(); g.globalAlpha = a * LOOK.rim * .8; g.fillStyle = 'rgb(8,10,18)'; g.beginPath(); g.arc(x + r * .25, y + r * .35, r * .9, 0, 6.283); g.fill(); return; }
      g.save(); g.translate(x, y); if (ang) g.rotate(ang);
      g.globalAlpha = a * LOOK.rim; g.fillStyle = 'rgb(8,10,18)'; g.beginPath(); g.ellipse(0, .35, r + .45, r * sx + .45, 0, 0, 6.283); g.fill();                  // the dark rim: the drop bends the light
      g.globalAlpha = a * LOOK.fill; g.fillStyle = 'rgb(' + TINT + ')'; g.beginPath(); g.ellipse(0, 0, r, r * sx, 0, 0, 6.283); g.fill();                         // a faint body
      g.globalAlpha = a * LOOK.edge; g.strokeStyle = 'rgb(' + TINT + ')'; g.lineWidth = .8; g.beginPath(); g.ellipse(0, 0, r, r * sx, 0, .3, 2.6); g.stroke();      // light caught along the lower edge
      g.globalAlpha = a * LOOK.hi; g.fillStyle = 'rgb(250,248,255)'; g.beginPath(); g.ellipse(-r * .3, -r * sx * .38, Math.max(.5, r * .28), Math.max(.6, r * sx * .32), 0, 0, 6.283); g.fill();   // the highlight
      g.restore();
    }
    function draw(g) {
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (const o of runs) {                                                              // wet trails
        if (o.tr.length < 2) continue; const al = (o.dead ? Math.max(0, 1 - o.dead / FADE) : o.a) * LOOK.trail;
        const n = o.tr.length, parts = [[0, Math.floor(n * .4), .05], [Math.floor(n * .4) - 1, Math.floor(n * .75), .1], [Math.floor(n * .75) - 1, n - 1, .17]];
        g.strokeStyle = 'rgb(' + TINT + ')'; g.lineWidth = Math.max(.7, o.r * .55);
        for (const [a0, a1, al0] of parts) {
          if (a1 <= a0) continue; g.globalAlpha = al0 * al; g.beginPath(); let pen = false;
          for (let i = Math.max(0, a0); i <= a1; i++) { const q = (a1 === n - 1 && i === n) ? [o.x, o.y] : o.tr[i], ok = visAt(q[0], q[1]); if (ok) { if (pen) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); pen = true; } } else pen = false; }
          if (a1 === n - 1 && visAt(o.x, o.y)) { if (pen) g.lineTo(o.x, o.y); }
          g.stroke();
        }
      }
      for (const b of beads) { if (!visAt(b.x, b.y)) continue; bead(g, b.x, b.y, b.r, Math.min(1, b.age * 3) * (b.age > b.life ? Math.max(0, 1 - (b.age - b.life) / .8) : 1), 1.08, 0); }
      for (const o of runs) { if (!visAt(o.x, o.y)) continue; const al = o.dead ? Math.max(0, 1 - o.dead / FADE) : o.a; bead(g, o.x, o.y, o.r, al, 1.25, 0); }
      g.globalAlpha = 1;
    }
    window.__carWater = window.__carWater || {}; window.__carWater[kind] = { beads, runs, surfAt, visAt, step };       // for testing
    return { step, draw, spot, surfAt, visAt };
  }

  function buildCarRain(kind) {
    const K = CFG.carRain, cvs = document.createElement('canvas');
    cvs.width = 1280; cvs.height = 720; cvs.className = 'raincanvas';
    cvs.style.cssText = 'position:absolute;left:0;top:0;width:1280px;height:720px;pointer-events:none';
    const g = cvs.getContext('2d');
    const rnd = (a, b) => a + Math.random() * (b - a);
    const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const bbox = poly => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; poly.forEach(p => { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); }); return [a, b, c, d]; };
    const randIn = poly => { const bb = bbox(poly); for (let i = 0; i < 60; i++) { const x = rnd(bb[0], bb[2]), y = rnd(bb[1], bb[3]); if (inPoly(poly, x, y)) return [x, y]; } return [poly[0][0], poly[0][1]]; };
    const pathOf = polys => { g.beginPath(); polys.forEach(p => { g.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]); g.closePath(); }); };

    // beads that hold, then slide
    function mkBeads(poly, n, o) {
      const arr = [];
      const mk = fresh => { const p = randIn(poly), sm = Math.random(); return { poly, x: p[0], y: fresh ? rnd(poly === undefined ? 0 : bbox(poly)[1], bbox(poly)[3]) : p[1], r: o.rMin + sm * (o.rMax - o.rMin), hold: rnd(.2, 3.5), vy: 0, vmax: o.vMin + sm * (o.vMax - o.vMin), tr: [], ph: rnd(0, 6.28), life: 0 }; };
      for (let i = 0; i < n; i++) { const b = mk(false); if (!inPoly(poly, b.x, b.y)) { const p = randIn(poly); b.x = p[0]; b.y = p[1]; } arr.push(b); }
      return { arr, mk, o };
    }
    function stepBeads(S, dt) {
      const o = S.o;
      for (let i = 0; i < S.arr.length; i++) {
        let b = S.arr[i];
        if (b.hold > 0) { b.hold -= dt; b.r += dt * .12; if (b.hold <= 0) b.vy = 20; }
        else {
          b.vy = Math.min(b.vmax, b.vy + (260 + b.r * 60) * dt);
          if (Math.random() < dt * o.stop) { b.hold = rnd(.15, .9); b.vy = 0; }       // stop, wait for more water, go again
          b.ph += dt * 5; b.x += Math.sin(b.ph) * dt * 7 * o.wobble; b.y += b.vy * dt;
          const last = b.tr[b.tr.length - 1];
          if (!last || Math.hypot(b.x - last[0], b.y - last[1]) > 4) { b.tr.push([b.x, b.y]); if (b.tr.length > o.trail) b.tr.shift(); }
          if (!inPoly(b.poly, b.x, b.y)) { S.arr[i] = S.mk(false); S.arr[i].life = 0; continue; }
        }
        if (b.hold > 0 && b.tr.length) { b.tr.shift(); }                                 // an idle bead's trail dries off
      }
    }
    function drawBeads(S, tint) {
      S.arr.forEach(b => {
        if (b.tr.length > 1) { g.beginPath(); g.moveTo(b.tr[0][0], b.tr[0][1]); for (let i = 1; i < b.tr.length; i++) g.lineTo(b.tr[i][0], b.tr[i][1]); g.lineTo(b.x, b.y);
          g.strokeStyle = tint; g.globalAlpha = S.o.trailAlpha; g.lineWidth = Math.max(1, b.r * .75); g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); }
        g.globalAlpha = 1; g.beginPath(); g.ellipse(b.x, b.y, b.r, b.r * 1.22, 0, 0, 6.283);
        g.fillStyle = 'rgba(200,225,255,' + S.o.fill + ')'; g.fill(); g.strokeStyle = 'rgba(240,248,255,' + S.o.edge + ')'; g.lineWidth = 1; g.stroke();
        g.fillStyle = 'rgba(255,255,255,' + S.o.shine + ')'; g.beginPath(); g.ellipse(b.x - b.r * .3, b.y - b.r * .45, Math.max(.7, b.r * .28), Math.max(.9, b.r * .4), 0, 0, 6.283); g.fill();
      });
    }

    let last = performance.now(), t = 0;
    const loop = fn => { const frame = now => { if (!cvs.isConnected) return; requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); last = now; t += dt; if (document.hidden) return; g.clearRect(0, 0, 1280, 720); g.lineCap = 'round'; fn(dt); }; requestAnimationFrame(frame); };

    if (kind === 'ground') {                               // night pebbles close-up: rain coming down at the camera and splashing on the paving
      const G = K.ground, streaks = [], rings = [];
      const blocked = (x, y) => (!state.flags.pebblesCollected && (G.avoidRocks || []).some(p => inPoly(p, x, y))) || (G.avoidPaper || []).some(p => inPoly(p, x, y));     // splashes keep off the pebbles and the paper
      const mkS = top => ({ x: rnd(-200, 1400), y: top ? rnd(-300, -20) : rnd(0, 720), len: rnd(G.lenMin, G.lenMax), sp: rnd(G.spMin, G.spMax), a: rnd(G.aMin, G.aMax), w: rnd(G.wMin, G.wMax) });
      for (let i = 0; i < G.count; i++) streaks.push(mkS(false));
      let acc = 0;
      loop(dt => {
        g.strokeStyle = 'rgb(235,240,254)';
        const n = Math.sqrt(1 + G.slope * G.slope), dx = G.slope / n, dy = 1 / n;
        for (let i = 0; i < streaks.length; i++) { const d = streaks[i]; d.y += d.sp * dt; d.x += d.sp * G.slope * dt; if (d.y > 780 || d.x > 1500) { streaks[i] = mkS(true); continue; }
          g.globalAlpha = d.a * .35; g.lineWidth = d.w * .7; g.beginPath(); g.moveTo(d.x - d.len * dx, d.y - d.len * dy); g.lineTo(d.x - d.len * .45 * dx, d.y - d.len * .45 * dy); g.stroke();
          g.globalAlpha = d.a; g.lineWidth = d.w; g.beginPath(); g.moveTo(d.x - d.len * .45 * dx, d.y - d.len * .45 * dy); g.lineTo(d.x, d.y); g.stroke(); }
        acc += dt * G.hitRate; let tries = 0;
        while (acc > 1 && tries++ < 20) {
          let x = 0, y = 0, k = 0;
          for (let n = 0; n < 8; n++) { y = rnd(G.yMin, 715); k = (y - G.yMin) / (720 - G.yMin); x = rnd(0, 1280); if (!blocked(x, y)) break; }     // pick again if it landed on the pebbles or the paper
          if (!blocked(x, y)) rings.push({ x, y, t: 0, r: G.rMin + k * (G.rMax - G.rMin) });
          acc--;
        }
        if (acc > 3) acc = 0;
        g.lineWidth = 1.2;
        for (let i = rings.length - 1; i >= 0; i--) { const p = rings[i]; p.t += dt; if (p.t > G.life) { rings.splice(i, 1); continue; }
          const u = p.t / G.life; g.globalAlpha = G.alpha * (1 - u); const r = p.r * (.2 + .8 * u);
          g.beginPath(); g.ellipse(p.x, p.y, r, r * G.flat, 0, 0, 6.283); g.stroke();
          if (u < .5) { g.globalAlpha = G.alpha * (1 - u * 2) * .9; for (let a = -1; a <= 1; a++) { g.beginPath(); g.moveTo(p.x + a * r * .25, p.y); g.lineTo(p.x + a * r * .5, p.y - (6 + p.r * .35) * (1 - u)); g.stroke(); } } }
      });
      return cvs;
    }

    if (kind === 'int') {
      let W = null; carMasks('int').then(m => { if (m) W = makeWater('int', m); });
      loop(dt => { if (W) { W.step(dt); W.draw(g); } });
      return cvs;
    }

    // ---- exterior ----
    const E = K.ext, D = E.depth;
    let W = null; carMasks('ext').then(m => { if (m) W = makeWater('ext', m); });
    const drops = []; const topY = Z => 1.6 + (D.hy + 160) / D.f * Z;
    let camX = 0, camT = 0;
    const spawn = top => { const Z = D.zMin + (D.zMax - D.zMin) * Math.pow(Math.random(), D.bias); return { X: rnd(-.85, 1.2) * Z + camX - D.cx / D.f * Z * .0, Y: top ? topY(Z) + rnd(0, 2) : rnd(0, topY(Z)), Z, v: rnd(8, 11) }; };
    for (let i = 0; i < D.count; i++) drops.push(spawn(false));
    const lerp = (a, b, q) => a + (b - a) * q;
    const hits = []; let acc = 0;
    const hitKeys = ['glass', 'glass', 'bodyU', 'bodyL', 'bodyL', 'roof'];
    function drawDrop(o) {
      const h = [D.cx + D.f * (o.X - camX) / o.Z, D.hy + D.f * (1.6 - o.Y) / o.Z]; if (h[0] > 1500 || h[0] < -260) return;
      const tl = [D.cx + D.f * (o.X - D.wind * .09 - camX) / o.Z, D.hy + D.f * (1.6 - o.Y - o.v * D.speed * .09) / o.Z];
      let vx = tl[0] - h[0], vy = tl[1] - h[1]; const L = Math.hypot(vx, vy) || 1;
      const n = 1 / D.zNear, f = 1 / D.zFar, q = Math.max(0, Math.min(1.25, (1 / o.Z - f) / (n - f)));
      const want = Math.min(D.maxLen, Math.max(2, lerp(D.lFar, D.lNear, q))), k = want / L; vx *= k; vy *= k;
      const w = Math.max(.5, lerp(D.wFar, D.wNear, q)), a = Math.max(0, Math.min(1, lerp(D.aFar, D.aNear, q)));
      const mx = h[0] + vx * .45, my = h[1] + vy * .45;
      g.globalAlpha = a * .35; g.lineWidth = w * .7; g.beginPath(); g.moveTo(h[0] + vx, h[1] + vy); g.lineTo(mx, my); g.stroke();
      g.globalAlpha = a; g.lineWidth = w; g.beginPath(); g.moveTo(mx, my); g.lineTo(h[0], h[1]); g.stroke();
    }
    loop(dt => {
      camT += (((cx / 1280) - .5) * .9 + Math.sin(t * .35) * .2 - camT) * Math.min(1, dt * 3); camX = camT;
      for (let i = 0; i < drops.length; i++) { const o = drops[i]; o.Y -= o.v * D.speed * dt; o.X += D.wind * dt; if (o.Y <= 0) drops[i] = spawn(true); }
      g.strokeStyle = 'rgb(235,240,254)';
      g.save(); pathOf([E.open]); g.clip();                                                  // far rain: only the open air behind the car
      drops.forEach(o => { if (o.Z >= D.zCar) drawDrop(o); }); g.restore();
      // splashes where drops hit the paint and glass
      acc += dt * E.hitRate; let tries = 0;
      while (acc > 1 && tries++ < 20) { const p = W && W.spot(hitKeys[(Math.random() * hitKeys.length) | 0]); if (p) hits.push({ x: p[0], y: p[1], t: 0, s: rnd(.25, .5) }); acc--; }
      if (acc > 3) acc = 0;
      g.strokeStyle = 'rgb(235,245,255)';
      for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; h.t += dt; if (h.t > E.hitLife) { hits.splice(i, 1); continue; }
        const u = h.t / E.hitLife; g.globalAlpha = (1 - u) * .8; g.lineWidth = 1.1;
        for (let a = 0; a < 5; a++) { const ang = -Math.PI / 2 + (a - 2) * .55, r0 = 2 + u * 3 * h.s, r1 = r0 + (3 + u * 7) * h.s; g.beginPath(); g.moveTo(h.x + Math.cos(ang) * r0, h.y + Math.sin(ang) * r0 * .9 + u * u * 6); g.lineTo(h.x + Math.cos(ang) * r1, h.y + Math.sin(ang) * r1 * .9 + u * u * 6); g.stroke(); }
        g.globalAlpha = (1 - u) * .45; g.beginPath(); g.ellipse(h.x, h.y + 1, 2 + u * 7 * h.s, (2 + u * 7 * h.s) * .35, 0, 0, 6.283); g.stroke(); }
      if (W) { W.step(dt); W.draw(g); }
      g.strokeStyle = 'rgb(235,240,254)';
      drops.forEach(o => { if (o.Z < D.zCar) drawDrop(o); });                                 // near rain: passes in front of the car
    });
    return cvs;
  }

  // ---------------------------------------------------------------- interaction core
  function activate(h) {
    if (state.phase !== 'play' || busy) return;
    if (state.held) {
      const fn = h.use && h.use[state.held];
      if (fn) { fn(); clearHeld(); return; }                 // an item that has been used (grabber on the bottle, fuse, keys, pebbles...) is deselected in the menu
      if (h.free && !ITEMS[state.held].anywhere) { if (h.onClick) h.onClick(); return; }   // navigation / pickups ignore the held item (not the pebbles: they can be tried on anything)
      if (h.wrong) { h.wrong(); clearHeld(); return; }       // a thing with its own words for the wrong tool
      talk('system:wrongItem');
      clearHeld();                                           // "Use X with Y" on something it does not work on: the item deselects itself, same as after a use that works
      return;
    }
    if (h.onClick) h.onClick();
  }

  // ---- scene transitions ----
  // The art (not the menu or the dialogue bar) fades to black and back. Walking between views plays footsteps;
  // the store door plays the doorbell chime as it fades out and starts the music as it fades back in.
  let busy = false;
  function fadeArt(to, ms) {
    const v = $('artveil');
    v.style.transition = ms ? ('opacity ' + ms + 'ms linear') : 'none';
    void v.offsetWidth;
    v.style.opacity = to;
    return wait(ms || 0);
  }
  const isStoreDoor = (a, b) => (a === 'ext' && b === 'int') || (a === 'int' && b === 'ext');
  const needsWalk = (a, b) => !isStoreDoor(a, b) && a !== 'copint' && b !== 'copint' &&   // getting into the car is not a walk
     ((CFG.walkViews || []).indexOf(a) !== -1 || (CFG.walkViews || []).indexOf(b) !== -1);
  // Footsteps: every route ("from>to") has its own clip of the long walking recording, with a different number of
  // steps from a different part of it (CFG.walkClips). The fade lasts as long as the clip.
  let walkAudio = null, walkTimer = null;
  function prepareWalk() {
    if (walkAudio || !CFG.audioFiles.walk) return;
    walkAudio = new Audio(CFG.audioFiles.walk); walkAudio.preload = 'auto';
  }
  function playWalk(key) {
    const clip = CFG.walkClips[key] || CFG.walkClips.default;
    prepareWalk();
    if (walkAudio) {
      const peak = Math.min(1, CFG.volumes.cues * ((CFG.cueGain && CFG.cueGain.walk != null) ? CFG.cueGain.walk : 1));
      clearTimeout(walkTimer);
      walkAudio.volume = 0; walkAudio.currentTime = clip.start;
      walkAudio.play().catch(() => {});
      let v = 0; const up = setInterval(() => { v = Math.min(peak, v + peak / 3); walkAudio.volume = v; if (v >= peak) clearInterval(up); }, 10);   // 30 ms ramp-in
      const len = (clip.end - clip.start) * 1000;
      walkTimer = setTimeout(() => {                                                                                              // 120 ms ramp-out, then stop
        let w = peak; const down = setInterval(() => { w = Math.max(0, w - peak / 12); walkAudio.volume = w; if (w <= 0) { clearInterval(down); walkAudio.pause(); } }, 10);
      }, Math.max(0, len - 120));
    }
    const F = CFG.walkFade, len = (clip.end - clip.start) * 1000;
    return { fadeOutMs: Math.max(F.minMs, len * F.outFrac), holdMs: Math.max(F.minMs * 0.6, len * F.holdFrac), fadeInMs: Math.max(F.minMs, len * F.inFrac) };
  }
  async function transition(kind, apply, hooks) {
    const my = runId;
    hooks = hooks || {};
    busy = true;
    let T;
    if (kind === 'door') { T = CFG.storeDoor; playSfx(A('sfx-door.mp3')); } else T = playWalk(hooks.key);
    if (hooks.onStart) hooks.onStart();
    await fadeArt(1, T.fadeOutMs);
    if (my !== runId) return;
    await apply();
    await wait(T.holdMs);
    if (my !== runId) return;
    if (hooks.onFadeIn) hooks.onFadeIn();
    await fadeArt(0, T.fadeInMs);
    if (my === runId) busy = false;
  }

  function go(id) {
    if (busy) return;
    if (needsWalk(topView(), id)) { const key = topView() + '>' + id; transition('walk', async () => { state.stack.push(id); await showView(id); }, { key }); return; }
    state.stack.push(id);
    showView(id);
  }
  function popView(after) {
    const prev = state.stack[state.stack.length - 2];
    const apply = async () => { state.stack.pop(); await showView(topView()); if (after) after(); };
    if (needsWalk(topView(), prev)) transition('walk', apply, { key: topView() + '>' + prev }); else apply();
  }
  function onBack() {
    if (busy || state.phase !== 'play' || state.stack.length < 2) return;
    const after = () => {};
    if (topView() === 'int') {
      if (state.flags.grabberCollected && !state.flags.moneyPaid) { talk('event:steal'); return; }
      transition('door', async () => { state.stack.pop(); await showView(topView()); after(); },
        { onStart: () => fadeStoreMusic(CFG.storeDoor.fadeOutMs) });
      return;
    }
    if (topView() === 'copint') Sound.carClose();            // getting out of the patrol car
    popView(after);
  }

  // ---------------------------------------------------------------- dialogue + hover labels
  let sayTimer = null, sayFor = 0, sticky = false, hoverLabel = null, hoverH = null;
  let openingLock = false;                                  // true while the opening plays: no hover labels (it also needs busy, so anything that frees the game frees this)
  // ---- recorded lines (assets/vo.js, made by tools/audio/cut_vo.py): a line whose text has a recording plays it the moment the text is shown, and the text stays up exactly as long as the audio
  // (plus config vo.tailMs) instead of the reading-time guess. Clips are found by the text at dialogue.js[key].clicks[click][line]; a line without a clip behaves as before.
  const voByText = {}, voEls = {};
  let voCur = null;
  function voIndex() { (window.VO_LINES || []).forEach(v => { const e = (window.DIALOGUE || {})[v.key], t = e && e.clicks && e.clicks[v.click] && e.clicks[v.click][v.line]; if (t) voByText[t] = v; }); }
  const voOn = () => !(CFG.vo && CFG.vo.enabled === false);
  const voFor = text => (voOn() && voByText[text]) || null;
  const voTail = () => (CFG.vo && CFG.vo.tailMs != null ? CFG.vo.tailMs : 450);
  function voAudio(file) {
    let a = voEls[file];
    if (!a) { a = voEls[file] = new Audio(file); a.preload = 'auto'; }
    return a;
  }
  function warmVO() { (window.VO_LINES || []).forEach(v => { try { voAudio(v.file).load(); } catch (e) {} }); }
  function stopLineVO(ms) {
    const a = voCur; if (!a) return; voCur = null;
    if (a.ended || (isFinite(a.duration) && a.duration > 0 && a.currentTime >= a.duration - .02)) return;     // already played to its end (a line that runs on into the next one starts it right at the end): leave it be
    if (!ms) { try { a.pause(); } catch (e) {} return; }
    let i = 0; const n = Math.max(1, Math.round(ms / 20)), v0 = a.volume;
    const t = setInterval(() => { i++; a.volume = Math.max(0, v0 * (1 - i / n)); if (i >= n) { clearInterval(t); try { a.pause(); } catch (e) {} } }, 20);
  }
  function playLineVO(text) {
    const v = voFor(text); if (!v) return null;
    const a = voAudio(v.file); try { a.pause(); a.currentTime = 0; } catch (e) {}
    a.volume = CFG.vo && CFG.vo.volume != null ? CFG.vo.volume : 1; voCur = a; a.play().catch(() => {});
    return v;
  }
  // how long a line stays up: the length of its recording (+ a short tail), else the reading-time estimate of the opening settings
  // a line that runs on into the next one (vo.js joinTo / joinNext: a sentence said across two lines; the guard's and the officer's lines one right after the other): the next line starts joinNext ms
  // after this clip ends, with no tail, no quiet beat and no flicker of the text (it just changes). Returns the wait in ms from the start of this line, or null for the usual spacing.
  function joinMs(line, next) {
    const v = voFor(line), w = next != null ? voFor(next) : null;
    if (!(v && w && v.joinTo === w.id && v.joinNext != null)) return null;
    const a = voCur, d = a && isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : v.ms;      // called right after say(line): voCur is this line's clip. Its real length (the browser plays about 50 ms more than the decoded length in vo.js: mp3 padding)
    const V = CFG.vo || {}, keep = V.joinKeepMs != null ? V.joinKeepMs : 1e9, pause = v.joinNext > keep ? keep + (v.joinNext - keep) * (V.joinShrink != null ? V.joinShrink : 1) : v.joinNext;     // the actor's own pause between the two lines; the part of it past joinKeepMs is shortened (joinShrink 1 = as recorded) so the long gaps in the officer's lines flow faster
    return Math.max(0, d + pause - (V.joinLeadMs != null ? V.joinLeadMs : 0));
  }
  function lineMs(line) {
    const v = voFor(line); if (v) return v.ms + voTail();
    const O = CFG.opening || { minMs: 2600, baseMs: 1400, perCharMs: 55 };
    return Math.max(O.minMs, O.baseMs + line.length * O.perCharMs);
  }
  // ---- one sentence at a time: a recorded line of two or more sentences (vo.js parts: each sentence and when it starts in the clip) shows them one after another, following the voice
  let shownLine = null, parts = null;                        // shownLine = the whole line that is up (the text on screen may be one of its sentences)
  function endParts() { if (parts) { clearInterval(parts.iv); parts = null; } }
  // ---- her thoughts over the black at the arcade door sit in the middle of the screen in the title's blue neon lettering (Josiah's pick; config finale.thoughtStyle null = the bar
  // at the bottom). Each sentence fades in and out (fadeThought, timed by playThoughts); the last ("Madelaine.") holds, then flickers out before the arcade fades in.
  function setThoughts(on) {
    $('bottombar').classList.toggle('th', !!on);
    const el = $('bb-text'); el.classList.remove('out'); el.getAnimations().forEach(a => a.cancel());      // (a fade must not stay on the element: the bar uses it for all dialogue)
    if (on) el.textContent = '';
  }
  // a smooth fade of the words: to 1 = in (from nothing), 0 = out (from wherever they are)
  function fadeThought(to, ms) {
    const el = $('bb-text'), from = to ? 0 : +getComputedStyle(el).opacity;
    el.getAnimations().forEach(a => a.cancel());
    el.animate([{ opacity: from }, { opacity: to }], { duration: Math.max(1, ms), easing: 'ease-in-out', fill: 'forwards' });
  }
  function setLineText(t) {
    const el = $('bb-text');
    if (!$('bottombar').classList.contains('th')) { el.textContent = t; return; }
    const pic = window.NEON_TEXT && window.NEON_TEXT.lines[t];     // the title's blue lettering, rendered (tools/neon/make_neon_text.py); a line re-worded since shows as plain blue text
    if (pic) { const im = document.createElement('img'); im.src = pic.src; im.alt = t; im.width = Math.round(pic.w); im.height = Math.round(pic.h); el.textContent = ''; el.appendChild(im); }
    else el.textContent = t;
  }
  // "Madelaine." flickers out like a failing tube, and the dialogue goes back to its bar
  async function thoughtsOut(ms) {
    if (!$('bottombar').classList.contains('th')) return;
    const el = $('bb-text'); el.getAnimations().forEach(a => a.cancel()); el.style.animationDuration = ms + 'ms'; void el.offsetWidth; el.classList.add('out');
    await fwait(ms);
    el.style.animationDuration = ''; setThoughts(false);
  }
  function startParts(msg, v) {
    const ps = v && v.parts;
    if (!ps || ps.length < 2 || ps.map(p => p.t).join(' ').replace(/\s+/g, ' ') !== msg.replace(/\s+/g, ' ')) return;     // (a line re-worded since it was recorded shows whole)
    const a = voCur, t0 = performance.now(), me = parts = { ps, i: 0, a, v };
    setLineText(ps[0].t);
    me.iv = setInterval(() => {
      const at = a && a.currentTime > 0 ? a.currentTime * 1000 : performance.now() - t0;
      let i = me.i; while (i + 1 < ps.length && at >= ps[i + 1].at) i++;
      if (i !== me.i) { me.i = i; setLineText(ps[i].t); }
    }, 40);
  }
  // a click during a line with more sentences to come goes to the next one (the voice jumps with it); returns where in the clip it went (ms), or null when the last sentence is up
  function nextPart() {
    if (!parts || parts.i + 1 >= parts.ps.length) return null;
    const p = parts.ps[++parts.i];
    setLineText(p.t);
    try { parts.a.currentTime = p.at / 1000; } catch (e) {}
    return p.at;
  }
  function say(msg, opts) {
    sticky = !!(opts && opts.sticky);
    shownLine = msg; endParts();
    setLineText(msg);
    $('bottombar').classList.add('talking');
    if (sayTimer) clearTimeout(sayTimer);
    stopLineVO(60);
    const v = playLineVO(msg);
    startParts(msg, v);
    sayTimer = sticky ? null : setTimeout(hideSay, v ? v.ms + voTail() : CFG.captionMs);
    sayFor = v ? v.ms + voTail() : CFG.captionMs;
    updateLabelUI();
  }
  function hideSay(force) {
    if (sticky && !force) return;
    endParts();
    stopLineVO(90);                                         // dismissing a line (a click, or leaving) ends its voice too
    if (sayTimer) { clearTimeout(sayTimer); sayTimer = null; }
    sticky = false;
    $('bottombar').classList.remove('talking');
    updateLabelUI();
  }
  function setHover(label, h) { hoverLabel = label; hoverH = label ? (h || null) : null; updateLabelUI(); }
  // Hover labels follow the cursor (centred just under it). The bottom bar is only for dialogue/subtitles.
  function updateLabelUI() {
    const tag = $('tag');
    let text = hoverLabel;
    if (state.held) {
      const nm = ITEMS[state.held].label;
      const h = hoverH;
      text = (h && hoverLabel && (!h.free || ITEMS[state.held].anywhere || (h.use && h.use[state.held]))) ? 'Use ' + nm + ' with ' + hoverLabel : (hoverLabel || 'Use ' + nm);
    }
    if (!!text && state.phase === 'play' && !editing && !(openingLock && busy)) { tag.textContent = text; tag.style.display = 'block'; placeTag(); }
    else tag.style.display = 'none';
  }
  function setTitleHint(on) {
    const bar = $('bottombar');
    bar.classList.toggle('hint', on);
    $('credit').classList.toggle('on', on);                 // the credits (Gabo Duran's art, Nancy Wilson's music) show on the title screen only
    if (on) { $('bb-label').textContent = 'CLICK TO START'; }
    else $('bb-label').textContent = '';
  }

  // ---------------------------------------------------------------- cursor
  let cx = 640, cy = 512;
  function toStage(e) {
    const r = $('game').getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }
  function moveCursor(e) {
    const p = toStage(e); cx = p.x; cy = p.y;
    if (CFG.customCursor && !editing) { const c = $('cursor'); c.style.display = 'block'; c.style.transform = 'translate(' + cx + 'px,' + cy + 'px)'; }
    if ($('tag').style.display === 'block') placeTag();
  }
  function placeTag() {
    const t = $('tag');
    const w = t.offsetWidth || 120, h = t.offsetHeight || 30;
    const gap = state.held ? 50 : 30;                                  // clear of the crosshair (and of a held item)
    const x = Math.max(w / 2 + 4, Math.min(1280 - w / 2 - 4, cx));
    const y = (cy + gap + h > 1020) ? cy - gap - h : cy + gap;         // flip above the cursor near the bottom edge
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
  function rehover() {
    const el = document.elementFromPoint(lastClientX, lastClientY);
    if (el && el._h) setHover(el._h.label, el._h);
  }
  let lastClientX = -1, lastClientY = -1;

  function updateHeldCursor() {
    const c = $('cursor');
    if (state.held) { c.querySelector('img').src = A(ICONS[state.held]); c.classList.add('holding'); }
    else c.classList.remove('holding');
    updateLabelUI();
  }
  function holdItem(id) {
    if (busy) return;
    state.held = (state.held === id) ? null : id;
    updateHeldCursor();
    renderInv();
  }
  function clearHeld() { state.held = null; updateHeldCursor(); renderInv(); }

  // ---------------------------------------------------------------- inventory (top bar)
  let SLOT = 130, VISIBLE = 6;                              // plain bar; the art bar has 4 slots at a 74.2 px pitch
  let barStyle = 'plain';
  function setBarStyle(s) {
    barStyle = s === 'plain' ? 'plain' : 'art';
    $('topbar').classList.toggle('style-art', barStyle === 'art');
    // art bar: the item row lives inside the (scaled) menu so slots scale with it; plain bar: back in the flex row
    if (barStyle === 'art') { $('menubar').appendChild($('inv-view')); $('menubar').style.transform = 'scale(' + (CFG.menuScale || 1) + ')'; }
    else $('topbar').insertBefore($('inv-view'), $('inv-right'));
    SLOT = barStyle === 'art' ? 74.2 : 130; VISIBLE = barStyle === 'art' ? 4 : 6;
    renderInv();
  }
  function renderInv() {
    const row = $('inv-row');
    row.innerHTML = '';
    state.inventory.forEach(it => {
      const s = document.createElement('div');
      s.className = 'slot' + (it.pending ? ' pending' : '') + (state.held === it.id ? ' held' : '');
      const im = new Image(); im.src = A(ICONS[it.id]); im.draggable = false; im.alt = ITEMS[it.id].label; im.className = 'ic-' + it.id;
      s.appendChild(im);
      s.addEventListener('pointerenter', () => { if (!it.pending) setHover(ITEMS[it.id].label); });
      s.addEventListener('pointerleave', () => setHover(null));
      s.addEventListener('click', () => { if (!it.pending && state.phase === 'play') holdItem(it.id); });
      row.appendChild(s);
    });
    const n = state.inventory.length, max = Math.max(0, n - VISIBLE);
    state.invOffset = Math.min(state.invOffset, max);
    row.style.transform = 'translateX(' + (-state.invOffset * SLOT) + 'px)';
    $('inv-left').classList.toggle('hidden', state.invOffset <= 0);
    $('inv-right').classList.toggle('hidden', state.invOffset >= max);
    $('mb-left').classList.toggle('off', state.invOffset <= 0);
    $('mb-right').classList.toggle('off', state.invOffset >= max);
  }
  function consume(id) {
    const i = state.inventory.findIndex(s => s.id === id);
    if (i !== -1) state.inventory.splice(i, 1);
    if (state.held === id) { state.held = null; updateHeldCursor(); }
    renderInv();
  }
  function setHud(on) {
    $('topbar').classList.toggle('on', !!on);
    if (!on) $('back').disabled = true;
  }

  function collectItem(id, onDone) {
    const my = runId;
    const it = { id, pending: true };
    state.inventory.push(it);
    state.invOffset = Math.max(0, state.inventory.length - VISIBLE);
    renderInv();
    const slot = () => $('inv-row').children[state.inventory.indexOf(it)] || null;      // looked up afresh: the bar is redrawn whenever anything in it changes
    flyToSlot(A(ICONS[id]), slot, () => {
      it.pending = false;
      renderInv();
      if (my === runId && onDone) onDone();
    });
  }

  // Item pickup, "Glide": the item eases in large and centred (a soft overshoot), floats gently while you look at it, then leaves on a curved path that starts
  // slowly, is fastest through the middle and settles into its slot, shrinking on its own curve so it is already small when it lands. It lands exactly on the slot's own
  // icon (same place, same size), so the hand-off has no pop or jump. Transform and opacity only. Timings and size: config.js -> pickup.
  const pEase = {
    outCubic: t => 1 - Math.pow(1 - t, 3),
    inOutQuad: t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
    outBack: (t, k) => 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2)
  };
  function cubicBezierEase(x1, y1, x2, y2) {                    // same as CSS cubic-bezier(x1, y1, x2, y2)
    const B = (t, a, b) => { const m = 1 - t; return 3 * m * m * t * a + 3 * m * t * t * b + t * t * t; };
    return x => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let t = x; for (let i = 0; i < 8; i++) { const xx = B(t, x1, x2) - x, d = (B(t + 1e-4, x1, x2) - B(t - 1e-4, x1, x2)) / 2e-4; if (Math.abs(xx) < 1e-5 || !d) break; t -= xx / d; }
      return B(Math.max(0, Math.min(1, t)), y1, y2);
    };
  }
  const glideEase = cubicBezierEase(.6, 0, .2, 1);
  function flyToSlot(src, slotNow, done) {                  // slotNow(): the item's slot as it is at this moment (null if it has gone)
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setTimeout(done, 300); return; }
    const P = CFG.pickup, r = $('game').getBoundingClientRect();
    const hf = P.heightFrac || 0.385;                           // how tall the item appears, as a share of the art height
    const img = new Image(); img.src = src; img.draggable = false;
    const h0 = 720 * scale * hf;
    img.style.cssText = 'position:fixed;z-index:999;pointer-events:none;left:0;top:0;height:' + h0 + 'px;width:auto;max-width:' + (1280 * scale * hf * 1.09) + 'px;opacity:0;will-change:transform;transform-origin:50% 50%;';
    document.body.appendChild(img);
    const from = { x: r.left + 640 * scale, y: r.top + (152 + 360) * scale };
    const go = () => {
      const w0 = img.getBoundingClientRect().width || h0;
      // land exactly where the slot's own icon is drawn (it is hidden until we arrive), so the hand-off is seamless. Aimed again on every frame of the flight.
      let dest = from, sEnd = .2, C = from;
      const aim = () => {
        const s = slotNow(), tgt = s && (s.querySelector('img') || s).getBoundingClientRect();
        if (!tgt || !tgt.width) return;
        dest = { x: tgt.left + tgt.width / 2, y: tgt.top + tgt.height / 2 };
        sEnd = Math.min(tgt.width / w0, tgt.height / h0);
        const D = Math.hypot(dest.x - from.x, dest.y - from.y) || 1, ux = (dest.x - from.x) / D, uy = (dest.y - from.y) / D;
        let nx = uy, ny = -ux; if (ny > 0) { nx = -nx; ny = -ny; }        // bulge upward
        C = { x: (from.x + dest.x) / 2 + nx * D * .2, y: (from.y + dest.y) / 2 + ny * D * .2 };
      };
      const enter = P.enterMs, hold = P.holdMs, fly = P.flyMs;
      const put = (x, y, rot, s, op) => { img.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-50%) rotate(' + rot.toFixed(2) + 'deg) scale(' + s.toFixed(4) + ')'; img.style.opacity = op.toFixed(3); };
      const t0 = performance.now(); let finished = false;
      const end = () => { if (finished) return; finished = true; img.remove(); done(); };
      const frame = now => {
        if (finished) return;
        const t = now - t0;
        if (t < enter) { const p = t / enter; put(from.x, from.y + 14 * scale * (1 - pEase.outCubic(p)), 0, .82 + .18 * pEase.outBack(p, 1.1), Math.min(1, t / 260)); }
        else if (t < enter + hold) { const q = (t - enter) / hold; put(from.x, from.y + 3 * scale * Math.sin(q * 2 * Math.PI), 0, 1, 1); }
        else if (t < enter + hold + fly) {
          aim();
          const u = (t - enter - hold) / fly, pe = glideEase(u), m = 1 - pe;
          put(m * m * from.x + 2 * m * pe * C.x + pe * pe * dest.x, m * m * from.y + 2 * m * pe * C.y + pe * pe * dest.y,
              -4 * Math.sin(Math.PI * u), 1 + (sEnd - 1) * pEase.inOutQuad(Math.min(1, u * 1.08)), 1);
        } else { end(); return; }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      setTimeout(end, enter + hold + fly + 1500);               // never leave an item stuck on screen
    };
    (img.decode ? img.decode() : Promise.resolve()).then(go, go);
  }

  // ---------------------------------------------------------------- boombox volume slider (tuner)
  const VOL_TOP = { x: 1062, y: 330 }, VOL_BOT = { x: 1023, y: 500 };   // knob centre at full / zero volume (art px)
  function knobPos(vol) { return { x: VOL_BOT.x + (VOL_TOP.x - VOL_BOT.x) * vol, y: VOL_BOT.y + (VOL_TOP.y - VOL_BOT.y) * vol }; }
  function mountVolumeSlider(btn) {
    function setFrom(e) {
      const r = $('art').getBoundingClientRect();
      const px = (e.clientX - r.left) / scale, py = (e.clientY - r.top) / scale;
      const dx = VOL_TOP.x - VOL_BOT.x, dy = VOL_TOP.y - VOL_BOT.y;
      let t = ((px - VOL_BOT.x) * dx + (py - VOL_BOT.y) * dy) / (dx * dx + dy * dy);
      t = Math.max(0, Math.min(1, t));
      storeMusic.volume = t; boomLevel = t;
      const knob = $('scene').querySelector('[data-id="knob"]');
      if (knob) { const k = knobPos(t), d = lay('knob'); knob.style.left = (k.x - d.w / 2) + 'px'; knob.style.top = (k.y - d.h / 2) + 'px'; }
    }
    let down = false;
    btn.addEventListener('pointerdown', e => { if (state.phase !== 'play' || isTalking()) return; down = true; btn.setPointerCapture(e.pointerId); setFrom(e); });
    btn.addEventListener('pointermove', e => { if (down) setFrom(e); });
    btn.addEventListener('pointerup', () => { down = false; });
    btn.addEventListener('pointercancel', () => { down = false; });
  }

  // ---------------------------------------------------------------- puzzle handlers
  function onEnterHardware() {
    if (busy) return;
    transition('door', async () => { state.stack.push('int'); await showView('int'); }, { onFadeIn: () => playTrack(0) }).then(async () => {
      const my = runId, due = () => my === runId && !state.flags.storeEntered && (topView() === 'int' || topView() === 'boombox') && state.phase === 'play';      // (still in the store: she may already be at the boombox)
      const at = performance.now() + (CFG.storeLineDelayMs != null ? CFG.storeLineDelayMs : 3000);
      while (due() && (performance.now() < at || isTalking())) await wait(100);                  // the music has a moment to itself; and she finishes anything she is saying
      if (due()) {                                                                              // the first time inside, the player's reaction to the music
        state.flags.storeEntered = true;
        sayLines(dlgLines('opening:storeFirst'));
      }
    });
  }
  // ---------------------------------------------------------------- dialogue (all text lives in dialogue.js)
  const DLG = window.DIALOGUE || {};
  const dlgSets = key => { const e = DLG[key]; return e && e.clicks && e.clicks.length ? e.clicks : null; };
  const dlgLines = key => { const s = dlgSets(key); return s ? s[0].filter(l => l !== '') : []; };       // the first group, as a list of lines
  const hintList = (key, fallback) => { const s = dlgSets('hint:' + key); return s ? s.map(g => g.join(' ')) : fallback; };
  // say the next group of lines for this entry: click 1 the first group, click 2 the second, ... (see dialogue.js for `loop`)
  function talk(key) {
    const e = DLG[key]; if (!e || !e.clicks || !e.clicks.length) return;
    state.dlgN = state.dlgN || {};
    const n = state.dlgN[key] || 0; state.dlgN[key] = n + 1;
    const idx = e.loop ? n % e.clicks.length : Math.min(n, e.clicks.length - 1);
    const lines = (e.clicks[idx] || []).filter(l => l !== '');
    if (!lines.length) return;
    if (lines.length > 1) sayLines(lines);
    else {
      const v = voFor(lines[0]), t = ++lineSeq;
      if (v && v.delayMs) {                                  // e.g. "Locked." comes just after the rattle of the door
        const show = () => { if (pendingLine && pendingLine.t === t) pendingLine = null; if (t === lineSeq) say(lines[0]); };
        pendingLine = { t, line: lines[0], show, timer: setTimeout(show, v.delayMs) };
      } else say(lines[0]);
    }
  }
  // several lines said one after another (each stays up long enough to read). Starting another sequence cancels the old one (and so does leaving the view, for a talk with someone in the street).
  let lineSeq = 0, talkRun = null, pendingLine = null;
  async function sayLines(lines) {
    const my = ++lineSeq, view = topView(), O = CFG.opening || { minMs: 2600, baseMs: 1400, perCharMs: 55, gapMs: 450 };
    let cut = null, retime = null, hurried = false;            // a click cuts the wait that is running short, or moves it along with a jump inside the line (see hurryDialogue)
    const pause = ms => new Promise(res => { let timer = 0; const done = () => { clearTimeout(timer); cut = retime = null; res(); }; timer = setTimeout(done, ms); cut = done; retime = at => { clearTimeout(timer); timer = setTimeout(done, Math.max(0, ms - at)); }; });
    const street = lines.some(streetVoice);                    // a talk with someone in the street stays where it happens; her own words go with her
    talkRun = { my, street, next() { hurried = true; if (cut) cut(); }, jumped(at) { if (retime) retime(at); } };
    try {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (my !== lineSeq || (street && topView() !== view) || state.phase !== 'play') { stopLineVO(120); return; }
        say(line, { sticky: true });
        hurried = false;
        const j = joinMs(line, lines[i + 1]);
        await pause(j != null ? j : lineMs(line));
        if (my !== lineSeq) return;
        if (j != null && !hurried) continue;                   // runs on into the next line: no beat, the text just changes
        if (shownLine === line) hideSay(true);
        if (!hurried) await pause(O.gapMs);                    // (clicked: straight on to the next line)
      }
    } finally { if (talkRun && talkRun.my === my) talkRun = null; }
  }
  // ---- while someone is talking in play, a click (other than a walk during her own words, below) only hurries the talk along: on to the next line, and the click after the last line is the first one that reaches the picture again.
  // Talk that has to be heard (the opening, the night intro, everything from the arcade door on) runs with openingLock or outside the 'play' phase, and none of this touches it.
  const isTalking = () => state.phase === 'play' && !openingLock && !editing &&
    !!((pendingLine && pendingLine.t === lineSeq) || (talkRun && talkRun.my === lineSeq) || $('bottombar').classList.contains('talking'));
  function hurryDialogue() {
    if (!isTalking()) return false;
    if (pendingLine && pendingLine.t === lineSeq) { clearTimeout(pendingLine.timer); pendingLine.show(); return true; }
    const at = nextPart();                                     // more of this line to come: on to its next sentence
    if (at != null) {
      if (talkRun && talkRun.my === lineSeq) talkRun.jumped(at);
      else if (sayTimer) { clearTimeout(sayTimer); sayTimer = setTimeout(hideSay, Math.max(0, sayFor - at)); }
    } else if (talkRun && talkRun.my === lineSeq) talkRun.next();
    else hideSay(true);
    return true;
  }
  // ---- she can walk on while she is talking: BACK, and anything that only takes her somewhere (hotspots marked nav), works straight away and her voice carries on with her.
  // Not while one of the people in the street is talking (the guard, the officers: any clip that is not hers, and the whole exchange it belongs to): then such a click only hurries the talk too.
  const streetVoice = line => { const v = voByText[line]; return !!v && !/^M-/.test(v.id); };
  const streetTalk = () => (talkRun && talkRun.my === lineSeq) ? talkRun.street : streetVoice(pendingLine && pendingLine.t === lineSeq ? pendingLine.line : shownLine);
  const herTalk = () => isTalking() && !streetTalk();
  const movesOn = el => {
    if (el.closest('#back')) return true;
    const b = el.closest('.hotspot'), h = b && b._h;
    return !!(h && h.nav && !(state.held && (ITEMS[state.held].anywhere || (h.use && h.use[state.held]))));       // (with something in hand that has its own use here, the click is not a walk)
  };
  // resolves when the line that is up has gone (it ran out, or was clicked away), or after maxMs at the latest
  const lineGone = maxMs => new Promise(res => { const t0 = performance.now(), iv = setInterval(() => { if (!$('bottombar').classList.contains('talking') || performance.now() - t0 >= maxMs) { clearInterval(iv); res(); } }, 50); });
  function onGrabberClick() {
    playSfx(A('sfx-grabber.mp3'));
    state.flags.grabberCollected = true;
    collectItem('grabber');
    refresh();
    talk('event:grabberPickup');
  }
  function onPay() {
    consume('money');
    state.flags.moneyPaid = true;
    refresh();
    talk('event:pay');
  }
  function onTrashGrab() {
    if (state.flags.wineOut) return;                         // (the grabber stays with her until it has picked up the pebbles)
    Sound.wineBottle();
    state.flags.wineOut = true;
    refresh();
    talk('event:wineOut');
  }
  function onFuseClick() {
    Sound.fusePickup();
    state.flags.fuseCollected = true;
    collectItem('fuse');
    refresh();
  }
  function onOpenFusebox() {
    Sound.hatch();
    state.flags.fuseBoxOpened = true;
    refresh();
  }
  function onFuseSocketUse() {
    consume('fuse');
    state.flags.fuseInstalled = true;
    Sound.unlock();
    refresh();
    talk('event:fuseInstalled');
  }
  function onSwitchClick() {
    if (!state.flags.fuseInstalled) {
      Sound.switchOff();
      talk('event:switchOff');
      return;
    }
    state.flags.switchOn = true;
    Sound.switchOn();
    refresh();
    startNight({ power: true });
  }
  function onPebblesBare() { talk('pebbles:Pebbles'); }       // no grabber: "Not like that..." / "Nope." turn and turn about
  function onPebblesClick() {
    Sound.scoop();
    state.flags.pebblesCollected = true;
    let landed = 0;
    collectItem('rocks', () => { landed = performance.now(); });          // stay in the close-up; BACK walks out
    refresh();
    talk('event:pebblesCollected');                          // "A handful of good throwing pebbles." and straight on to tossing the grabber...
    const my = runId, toss = dlgLines('event:pebblesCollected')[1];
    const iv = setInterval(() => {                           // ...which leaves the inventory as she says so (or at once if the talk is over or cut off), once the pebbles have landed and settled
      if (my !== runId) { clearInterval(iv); return; }
      if (!landed || performance.now() - landed < 500) return;
      if (!toss || shownLine === toss || !isTalking()) { clearInterval(iv); if (state.inventory.some(i => i.id === 'grabber')) consume('grabber'); }
    }, 50);
  }

  // ---- night
  function onDoorOfficerClick() {
    // Without the uniform selected he does not buy it. Once the street is back (uniform taken), the first-meeting lines have no place any more:
    // he always says the repeat line, "You don't look like an officer of the law to me."
    if (state.flags.officerBack) { state.dlgN = state.dlgN || {}; if (!(state.dlgN['night:Officer at the door'] >= 1)) state.dlgN['night:Officer at the door'] = 1; }
    talk('night:Officer at the door');
  }
  // the uniform used on him: he steps aside, and the tape comes down with him
  function onUniformOnOfficer() {
    if (state.officerLeaving) return;
    state.officerLeaving = true;
    consume('uniform');
    const my = runId;
    talk('event:officerStepsAside');
    lineGone(CFG.captionMs + 200).then(async () => {       // after he has been speaking a while, or at once when his line is clicked away
      if (my !== runId || state.phase !== 'play') return;
      ['door', 'tape'].forEach(id => {
        const el = $('scene').querySelector('[data-id="' + id + '"]');
        if (el) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CFG.officerLeaveMs / 2, fill: 'forwards' });
      });
      await wait(CFG.officerLeaveMs / 2);
      if (my !== runId) return;
      state.flags.officerGone = true;                      // the doorway is clear: click the arcade door to go in
      state.officerLeaving = false;
      refresh();
    });
  }
  function onTapedDoorClick() {
    talk('event:tapedDoor');
  }
  async function onThrowRocks() {
    if (state.flags.officerStartled) { talk('event:nothingLeftToThrow'); return; }
    const my = runId, S = CFG.startle;
    consume('rocks');
    state.flags.rocksThrown = true;
    refresh();                                                     // the trash cans stop being clickable the moment the pebbles are thrown
    Sound.throwRocks();
    wait(S.catScreamMs).then(() => { if (my === runId) Sound.catScream(); });      // the cat yowls just after the clatter starts
    await wait(S.throwDelayMs);
    if (my !== runId) return;
    talk('event:officerStartle');
    // the officer at the door is the same man as the one with the flashlight: he fades out at the door, then fades in by the trash cans
    const el = $('scene').querySelector('[data-id="door"]');
    if (el) {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: S.runOffMs, fill: 'forwards' });
      await wait(S.runOffMs);
    }
    if (my !== runId) return;
    state.flags.officerStartled = true;
    await showView('night');
    const inv = $('scene').querySelector('[data-id="invest"]');
    if (inv) inv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: S.runOffMs, easing: 'ease-out' });
    await wait(S.runOffMs);
    if (my !== runId) return;
    await wait(S.keysDelayMs);
    if (my !== runId) return;
    state.flags.keysDropped = true;                        // he fumbles his keys in the fright (the patrol car is optional now)
    await showView('night');
    Sound.keys();
    const k = $('scene').querySelector('[data-id="keys"]');
    if (k) k.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 400 });
  }
  function onKeysClick() {
    Sound.keysPickup();
    state.flags.keysCollected = true;
    collectItem('keys');
    refresh();
    talk('event:keysPickup');
  }
  let carBusy = false;
  async function enterCar(unlocking) {                       // (keys turn) -> door opens -> inside the car
    if (carBusy) return;
    carBusy = true;
    const my = runId;
    if (unlocking) {
      consume('keys');
      state.flags.carUnlocked = true;
      Sound.unlock();
      talk('event:keysTurn');
      await wait(900);
      if (my !== runId) { carBusy = false; return; }
    }
    Sound.carOpen();
    await wait(650);
    try {
      if (my !== runId) return;
      for (let i = 0; busy && i < 30; i++) await wait(100);       // never drop the move because a fade is still finishing
      if (my === runId && topView() === 'copext') go('copint');
    } finally { carBusy = false; }
  }
  function onCarHandle() {
    if (state.flags.carUnlocked) { enterCar(false); return; }
    Sound.carLocked();
    talk('event:carLocked');
  }
  function onCarUnlock() { enterCar(true); }
  function onUniformClick() {
    Sound.uniform();
    state.flags.uniformWorn = true;
    state.flags.officerBack = true;                          // he is already back at his post in front of the tape when the street comes into view
    collectItem('uniform');
    refresh();                                               // (no line is said: the uniform is just taken; it has to be selected and used on the officer)
  }
  // ---------------------------------------------------------------- scene transitions
  function veilTo(opacity, ms) {
    if (ffOn()) ms = 0;                                       // (dev stepping through the ending: no fades)
    const v = $('veil');
    v.style.transition = ms ? ('opacity ' + ms + 'ms linear') : 'none';
    void v.offsetWidth;
    v.style.opacity = opacity;
    return fwait(ms || 0);
  }

  // ---------------------------------------------------------------- first-person fades to black (config.js fade)
  // The three big cuts are not a plain fade: they happen TO her. Everything is drawn on one canvas laid over the art from pre-blurred stills (assets/fx-*.jpg),
  // so the Pi does no live blur or filter, only drawImage and gradients:
  //   'lids'   (fuse box switch): heavy eyelids droop, snap back, droop lower and close for good, smoothly, while the picture blurs, dims and loses colour
  //   'tunnel' (start of the game, on the title; and the arcade door): vision goes from the edges, closing in on the point of attention; the dark and the blur surge with an irregular heartbeat (never the same twice) on a speed ramp
  // Each one ends on full black and leaves the black veil up, so the code after it carries on exactly as it did after the old fade.
  const FadeFx = (() => {
    const W = 1280, H = 720, TAU = Math.PI * 2;
    const SETS = {
      title:  { img: 'fx-title.jpg',     b: ['fx-title-b1.jpg', 'fx-title-b2.jpg', 'fx-title-b3.jpg'],       f: [640, 340] },     // the title AS ON SCREEN, lit (tools/titlefx/make_title_fx.py: plate + glowing letters + subtitle; bg-title.jpg is the original flat lettering). Focus: the middle of the lettering
      fuse:   { img: 'fx-fuse.jpg', b: ['fx-fuse-b1.jpg', 'fx-fuse-b2.jpg', 'fx-fuse-b3.jpg'],         f: [467, 250] },     // the fuse box with the fuse in
      arcade: { img: 'fx-arcade.jpg',    b: ['fx-arcade-b1.jpg', 'fx-arcade-b2.jpg', 'fx-arcade-b3.jpg'],   f: [868, 427] }      // the night street as it is when she goes in (focus: the arcade door)
    };
    const imgs = {};
    const clamp = (x, a, b) => Math.max(a == null ? 0 : a, Math.min(b == null ? 1 : b, x)), lerp = (a, b, t) => a + (b - a) * t;
    const load = f => (imgs[f] || (imgs[f] = Object.assign(new Image(), { src: A(f) })));
    const ready = S => [S.img].concat(S.b).every(f => { const im = load(f); return im.complete && im.naturalWidth > 0; });
    function warm() { Object.keys(SETS).forEach(k => [SETS[k].img].concat(SETS[k].b).forEach(load)); }
    // CSS-style cubic-bezier easing, for the speed ramps
    function bez(x1, y1, x2, y2) {
      const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
      const X = t => ((ax * t + bx) * t + cx) * t, Y = t => ((ay * t + by) * t + cy) * t, dX = t => (3 * ax * t + 2 * bx) * t + cx;
      return x => { let t = x; for (let i = 0; i < 6; i++) { const e = X(t) - x; if (Math.abs(e) < 1e-5) break; const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= e / d; } return Y(clamp(t)); };
    }
    // smooth path through (p, value) keys: cubic Hermite with Catmull-Rom slopes, at rest at both ends (no sudden stops or starts in the middle)
    function path(K, k) {
      k = k == null ? .9 : k; const n = K.length, m = K.map((q, i) => (i === 0 || i === n - 1) ? 0 : k * (K[i + 1][1] - K[i - 1][1]) / (K[i + 1][0] - K[i - 1][0]));
      return p => { if (p <= K[0][0]) return K[0][1]; if (p >= K[n - 1][0]) return K[n - 1][1]; let i = 1; while (p > K[i][0]) i++; const a = K[i - 1], b = K[i], h = b[0] - a[0], t = (p - a[0]) / h, t2 = t * t, t3 = t2 * t;
        return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * h * m[i]; };
    }
    const farthest = f => Math.max(Math.hypot(f[0], f[1]), Math.hypot(W - f[0], f[1]), Math.hypot(f[0], H - f[1]), Math.hypot(W - f[0], H - f[1]));
    function blurDraw(g, lv, amt) { const a = clamp(amt, 0, 2.999), i = Math.floor(a), f = a - i; g.globalAlpha = 1; g.drawImage(lv[i], 0, 0, W, H); if (f > .003) { g.globalAlpha = f; g.drawImage(lv[i + 1], 0, 0, W, H); g.globalAlpha = 1; } }
    function tint(g, rgb, a) { if (a <= .002) return; g.globalCompositeOperation = 'multiply'; g.globalAlpha = clamp(a); g.fillStyle = rgb; g.fillRect(0, 0, W, H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    function desat(g, a) { if (a <= .002) return; g.globalCompositeOperation = 'saturation'; g.globalAlpha = clamp(a); g.fillStyle = '#808080'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    function black(g, a) { if (a <= .002) return; g.globalAlpha = clamp(a); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
    function vignette(g, f, R0, R1, a) { const gr = g.createRadialGradient(f[0], f[1], Math.max(0, R0), f[0], f[1], Math.max(R0 + 1, R1)); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,' + clamp(a).toFixed(3) + ')'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }

    // ---- heavy lids
    function lids(g, lv) {
      const eye = EyeLids.canvas(), eg = eye.getContext('2d');                                 // the same almond eye as the wake-up, closing (EyeLids.closing: the flutter, shut on p = 1)
      return p => {
        blurDraw(g, lv, Math.pow(p, .9) * 3.2 - .2); tint(g, 'rgb(150,140,190)', p * .55); desat(g, p * .5); vignette(g, [W / 2, H / 2], W * .45 * (1 - p * .5), W * .85, p * .8);
        const o = EyeLids.closing(p);
        if (o < .999) { EyeLids.draw(eg, o); g.drawImage(eye, -6, -6, W + 12, H + 12); }
        if (p >= .995) { g.fillStyle = '#000'; g.fillRect(-6, -6, W + 12, H + 12); }
      };
    }

    // ---- tunnel vision with an irregular heartbeat
    function tunnel(g, lv, S, ms, cv) {
      const f = S.f, far = farthest(f), ramp = bez(.3, 0, .7, 1), rnd = Math.random, sec = ms / 1000, beats = [], FC = CFG.fade || {}, lead = FC.tunnelLead != null ? FC.tunnelLead : .45;     // lead: the first share of the time is all stutter, the iris hardly moves; then it closes on its own, steadily
      // a heart that is failing: beats come further apart as it goes, none is the same size or the same distance from the last, now and then one is weak or late, and each has a second, softer knock
      let t = .2 + rnd() * .15, gap = .5 + rnd() * .12;
      while (t < sec + .3) { const weak = rnd() < .18, late = rnd() < .15; beats.push({ t: t + (late ? .12 : 0), a: weak ? .25 + rnd() * .2 : .6 + rnd() * .4, d: .22 + rnd() * .14, da: .3 + rnd() * .35 }); gap = Math.min(1.1, gap * (1.03 + rnd() * .08)); t += gap * (.85 + rnd() * .3); }
      const knock = d => d < 0 ? 0 : (1 - Math.exp(-d / .035)) * Math.exp(-d / .2);
      const pulse = ts => { let v = 0; for (let i = 0; i < beats.length; i++) { const b = beats[i], d = ts - b.t; if (d < -.05 || d > 1) continue; v += b.a * knock(d) + b.a * b.da * knock(d - b.d); } return Math.min(1.25, v); };
      const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; const t2 = tmp.getContext('2d');
      return (p, ts) => {
        const q = clamp((p - lead) / (1 - lead)), e = ramp(q), pu = pulse(ts) * clamp(p * 8), zoom = 1 + .026 * pu, R = far * .82 * (1 - e) * (1 - .1 * pu * (1 - e * .5));
        g.save(); g.translate(f[0], f[1]); g.scale(zoom, zoom); g.translate(-f[0], -f[1]);
        blurDraw(g, lv, e * 1.5 + pu * (1.05 + e * .6));                                          // the world goes in and out of focus with each beat, and a little further out each time
        g.restore();
        t2.globalCompositeOperation = 'source-over'; t2.globalAlpha = 1; t2.clearRect(0, 0, W, H); t2.drawImage(lv[2], 0, 0, W, H);       // a smeared, colourless copy outside the shrinking circle
        t2.globalCompositeOperation = 'saturation'; t2.globalAlpha = .75; t2.fillStyle = '#808080'; t2.fillRect(0, 0, W, H); t2.globalAlpha = 1;
        t2.globalCompositeOperation = 'destination-in'; const m = t2.createRadialGradient(f[0], f[1], Math.max(0, R * .35), f[0], f[1], Math.max(R * .35 + 1, R * 1.05)); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(1, 'rgba(0,0,0,1)'); t2.fillStyle = m; t2.fillRect(0, 0, W, H); t2.globalCompositeOperation = 'source-over';
        g.globalAlpha = clamp(p * 3) * (.35 + .65 * e); g.drawImage(tmp, 0, 0, W, H); g.globalAlpha = 1;
        vignette(g, f, R * (.5 - .06 * pu), R * 1.08, 1);
        if (R < 2 || p >= .985) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
      };
    }

    function stage(name, kind, ms) {
      const S = SETS[name], art = $('art'), cv = document.createElement('canvas'), B = 6; cv.width = W + 2 * B; cv.height = H + 2 * B;       // the canvas runs 6 px past the art on every side (black margin), so no sliver of the scene shows at the edges
      cv.style.cssText = 'position:absolute;left:-' + B + 'px;top:-' + B + 'px;width:' + (W + 2 * B) + 'px;height:' + (H + 2 * B) + 'px;z-index:5;pointer-events:none;opacity:0';
      art.appendChild(cv); const g = cv.getContext('2d'), lv = [load(S.img)].concat(S.b.map(load)), draw = { lids, tunnel }[kind](g, lv, S, ms, cv);
      // The effects only ever treat the picture area (0,0,W,H): the tunnel's zoom pulses push the still out into the margin and the lids' red glow runs on into it, and none of the dimming, vignette or lids reaches there.
      // So the margin is repainted solid black after every frame: whatever sits at the art's edge is the effect, never an untreated strip of the picture (this was the "sliver" along the top and right).
      const ring = () => { g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(-B, -B, W + 2 * B, B); g.fillRect(-B, H, W + 2 * B, B); g.fillRect(-B, 0, B, H); g.fillRect(W, 0, B, H); };
      return { cv, draw: (p, ts) => { g.setTransform(1, 0, 0, 1, B, B); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(-B, -B, W + 2 * B, H + 2 * B); draw(p, ts); ring(); } };
    }
    let fin = false;                                            // dev stepping through the ending: finish() runs the fade in progress to its end on the next frame
    function run(name, kind, ms) {
      const S = SETS[name];
      if (!ms || (CFG.fade && CFG.fade.enabled === false) || !ready(S) || ffOn() || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return veilTo(1, ms);     // no pictures yet or motion off: the plain fade
      const my = runId, st = stage(name, kind, ms), sc = $('scene');
      fin = false;
      return new Promise(res => {
        const t0 = performance.now();
        const frame = now => {
          const el = now - t0, p = fin ? 1 : clamp(el / ms);
          if (my !== runId) { st.cv.remove(); sc.style.visibility = ''; res(); return; }
          st.cv.style.opacity = clamp(p / .1);                                                   // the still takes over from the live scene over the first tenth, so there is no jump
          if (p >= .14) sc.style.visibility = 'hidden';                                          // once the still is fully over it the live picture is switched off: nothing of it can show at any edge, and the Pi has less to paint
          st.draw(p, el / 1000);
          if (p >= 1) { const v = $('veil'); v.style.transition = 'none'; v.style.opacity = 1; st.cv.remove(); sc.style.visibility = ''; res(); return; }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    }
    // developer aid: one frame at progress p, left on screen (FadeFx.clear() removes it)
    function preview(name, kind, p, ts, ms) { clear(); ms = ms || 3500; const st = stage(name, kind, ms); st.cv.id = 'fxpreview'; st.cv.style.opacity = 1; st.draw(p, ts == null ? p * ms / 1000 : ts); return st; }
    function clear() { const c = $('art').querySelector('#fxpreview'); if (c) c.remove(); }
    return { run, warm, preview, clear, finish() { fin = true; } };
  })();

  function fadeLayer(id, to, ms, extra) {
    const el = $('scene').querySelector('[data-id="' + id + '"]');
    if (!el) return;
    el.style.transition = 'opacity ' + ms + 'ms linear' + (extra ? ',' + extra : '');
    void el.offsetWidth;
    el.style.opacity = to;
    if (state.vis) state.vis[id] = to;
  }

  // day -> night: cut to black, then watch the scene unfold (timings in config.js, ~9 s by default)
  async function startNight(opts) {
    const my = runId, T = CFG.night, power = !!(opts && opts.power);
    state.phase = 'intro';
    state.nightStarted = true;
    clearHeld();
    hideSay(true);
    setHud(false);
    if (power) {
      await wait(T.switchGapMs);                                  // the switch click is heard on its own first...
      if (my !== runId) return;
      Ambience.stop(T.powerFadeMs);                               // ...then the street sound goes down with the screen
      Sound.powerOn();                                            // the neon buzz swells and dies away...
      // the score stinger (a riser, then an impact at about 1.83 s) is started late enough that its impact lands exactly as the eyelids finish closing; it plays in full, over black
      const stingerDone = wait(Math.max(0, T.powerFadeMs - T.stingerImpactMs)).then(() => (my === runId ? Sound.stinger() : null));
      await FadeFx.run('fuse', 'lids', T.powerFadeMs);            // heavy eyelids close over the fuse box and the picture blurs and dims to black (clicks are ignored: phase is 'intro'); no thought is said over it
      if (my !== runId) return;
      await stingerDone;                                          // the night scene starts when the stinger has finished
      if (my !== runId) return;
    } else {                                                      // dev jump: straight to black, no stinger
      Ambience.stop(T.blackMs + 400);
      await veilTo(1, 0);
    }
    state.stack = ['night'];
    state.vis = { woman: 1, copcar: 0, tape: 0, door: 0, invest: 0 };
    const wake = prepareWake({ blur: 'bg-night-blur.jpg' });      // the same waking-up blink as the start of the game, built behind the black (a blurred copy of the night street + two lids)
    await showView('night');
    if (my !== runId) return;
    Sound.startNightMusic();
    await wait(T.blackMs);
    if (my !== runId) return;
    $('bottombar').style.zIndex = 61;
    const nightLines = dlgLines('event:nightFadeIn');              // three thoughts, each at its own moment: [0] as her eyelids start to flicker open, [1] once the siren has finished, [2] once the tape is up
    if (wake) {
      // the eyes start to open over the black street (the veil is up, the lids are shut), and a beat into the first flicker (night.wakeLineMs) she says "Wait, it's night?!..."; the wake-up carries on meanwhile
      await veilTo(0, 0);
      const wakeRun = runWake(wake, my, { hud: false });
      const first = wait(T.wakeLineMs || 0).then(() => (my === runId ? speakSeq(nightLines.slice(0, 1), my) : null));
      await Promise.all([wakeRun, first]);
      if (my !== runId) return;
      $('bottombar').style.zIndex = '';
    } else {
      speakSeq(nightLines.slice(0, 1), my).then(() => { if (my === runId) $('bottombar').style.zIndex = ''; });   // wake-up off: "Wait, it's night?!..." as the scene fades in
      await veilTo(0, T.fadeInMs);                                // only the officer comforting the woman
    }
    if (my !== runId) return;
    await wait(T.holdFirstMs);
    if (my !== runId) return;
    const siren = Sound.track('siren', T.sirenMs);                 // the siren is heard first...
    siren.ended.then(() => { if (my === runId) speakSeq(nightLines.slice(1, 2), my); });     // "Well this doesn't look good." the moment the siren has finished (the car is still pulling up)
    await siren.started; await wait(T.sirenLeadMs);
    if (my !== runId) return;
    const pull = Sound.track('carPullUp', T.pullMs);               // ...then the police car pulls up and fades in
    fadeLayer('copcar', 1, T.carFadeMs);
    await Promise.all([siren.ended, pull.ended]);                  // the door waits until the siren and the pulling-up have both stopped
    if (my !== runId) return;
    await wait(T.afterArrivalMs);
    const door = Sound.track('carDoor', T.doorMs);                 // the car door opens and closes
    await door.ended;
    if (my !== runId) return;
    await wait(T.afterDoorMs);
    const steps = Sound.track('copSteps', T.stepsMs);              // the cop's footsteps
    await steps.ended;
    if (my !== runId) return;
    Sound.tapeApplied();                                           // then the yellow tape goes up...
    fadeLayer('tape', 1, T.tapeFadeMs);
    await wait(T.tapeToDoorMs);
    if (my !== runId) return;
    const lastThought = speakSeq(nightLines.slice(2, 3), my);      // "I better ask them what's going on." once the tape is up
    fadeLayer('door', 1, T.doorFadeMs);                            // ...and right after it, the officer standing at the door
    await Promise.all([wait(T.doorToPlayMs), lastThought]);        // (she finishes her thought before the scene can be clicked)
    if (my !== runId) return;
    state.vis = null;
    state.phase = 'play';
    refresh();
    setHud(true);
  }

  // ---- finale
  // her thoughts at the arcade door are ONE recording (Josiah's edit: his pauses and gaps), never cut up. Each sentence of dialogue.js 'event:arcadeEnter' comes up at its own time in it
  // (config finale.thoughts.cues) and the ending song comes in at songAtSec, all on the recording's own clock (the wall clock if it cannot play). Sentences before the screen is black show in the
  // bar at the bottom, the rest in the middle of the black (thoughtStyle). Each fades in as she starts it (leadMs early) and holds until it fades out just ahead of the next (fadeMs both ways);
  // the one before "Madelaine." leaves slowly (slowOut), there is black, and the name fades in (lastInMs). "Madelaine." brings the drone down. onBlack runs when the warp reaches black.
  // Resolves when she has finished (plus the usual tail after a line). Dev stepping jumps the recording ahead: to just before the first line over black, then to just before "Madelaine."
  function playThoughts(my, F, warp, onBlack) {
    const T = F.thoughts || {}, cues = T.cues || [], black = (F.fadeToBlackMs || 0) / 1000, tail = (voTail() + ((CFG.opening || {}).gapMs || 0)) / 1000;
    const list = [];                                              // [{t: seconds into the recording, line: the sentence}]
    dlgLines('event:arcadeEnter').forEach((line, i) => {
      const at = [].concat(cues[i] != null ? cues[i] : []); if (!at.length) return;
      const ss = at.length > 1 ? line.split(/(?<=[.!?…])\s+(?=\S)/) : [line];
      if (ss.length === at.length) ss.forEach((l, k) => list.push({ t: at[k], line: l })); else list.push({ t: at[0], line });
    });
    const last = list.length - 1, end = (T.endSec || (list[last] ? list[last].t + 1 : 0)) + tail;
    const or = (v, d) => v != null ? v : d, fade = or(T.fadeMs, 300), lead = or(T.leadMs, 100) / 1000;
    list.forEach((c, k) => {                                      // when each sentence comes (on) and goes (off), seconds into the recording
      const next = list[k + 1];
      c.on = c.t - lead; c.inMs = next ? fade : or(T.lastInMs, fade);
      if (!next) return;                                          // the last one stays (it flickers out afterwards)
      const slow = k === last - 1 ? T.slowOut : null;
      c.outMs = slow ? slow.ms : fade;
      c.off = slow ? slow.at : next.t - lead - fade / 1000;                                  // gone just as the next one starts to come
      if (c.t < black && next.t >= black) c.off = Math.min(c.off, black - fade / 1000);      // the last one in the bar is gone as the screen goes black
    });
    const a = Sound.thoughtsStart();
    let t0 = performance.now(), n = -1, gone = true, dark = false, isDark = false, song = false, jumped = 0;
    warp.then(() => { isDark = true; });
    const now = () => (a && !a.paused && a.currentTime > 0) ? a.currentTime : (performance.now() - t0) / 1000;
    const jump = s => { if (now() >= s) return; t0 = performance.now() - s * 1000; if (a) { try { a.currentTime = s; } catch (e) {} } };
    return new Promise(res => {
      const frame = () => {
        if (my !== runId) { res(); return; }
        if (isDark && !dark) {                                    // black: her thoughts move to the middle of the screen
          dark = true; hideSay(true); setThoughts(F.thoughtStyle);
          const first = list.find(c => c.t >= black);
          if (ffOn() && first) jump(first.t - .4);                // (dev stepping past the fade: on to the first line over black)
          finStage(2);
          onBlack();
        } else if (ffOn() && dark && FIN.stage === 2 && !jumped && list[last]) { jumped = 1; jump(list[last].t - .3); }   // (dev stepping past her thoughts: on to "Madelaine.")
        const t = now();
        if (!song && t >= (T.songAtSec != null ? T.songAtSec : black)) { song = true; Sound.songStart(); }
        let i = n; while (i + 1 <= last && t >= list[i + 1].on) i++;
        if (i !== n && (dark ? list[i].t >= black : list[i].t < black)) {          // (a sentence belongs to the bar or to the black: one that was passed over does not turn up late)
          n = i;
          if (i === last) { finStage(3); Sound.droneStop(F.droneFadeOutMs); }          // "Madelaine." lands: the drone fades out (the ending song plays on)
          say(list[i].line, { sticky: true });
          gone = false; fadeThought(1, list[i].inMs);
        }
        if (!gone && list[n].off != null && t >= list[n].off) { gone = true; fadeThought(0, list[n].outMs); }
        if (dark && n === last && t >= end) { hideSay(true); res(); return; }     // (in the middle of the black "Madelaine." holds on screen until it flickers out)
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }
  async function enterArcade() {
    if (state.phase !== 'play') return;
    const my = runId, F = CFG.finale;
    state.phase = 'finale';                                       // nothing else can be clicked from here on
    finReset(); FIN.stage = 0;                                    // (dev: part 0 of the ending; the SKIP button steps through the parts, see FIN)
    clearHeld();
    hideSay(true);
    // 1. she says she is going in, over the live street: nothing fades yet
    ['assets/letter-paper.webp', 'assets/letter-ink.webp', 'assets/letter-neon-love.webp', 'assets/letter-neon-to.webp', 'assets/letter-neon-death.webp'].concat(Object.values((window.NEON_TEXT || {}).lines || {}).map(l => l.src)).forEach(f => { const im = new Image(); im.src = f; });     // start fetching the letter's art
    Sound.dronePrep(); Sound.thoughtsPrep(); Sound.songPrep(); Sound.voPrep(); Sound.song2Prep();     // start buffering the drone, her thoughts, the ending song, the letter's voice-over and the song for the instructions
    Sound.stopNightMusic(F.nightMusicFadeMs / 1000);              // the city night music fades out from the click
    await speakSeq(dlgLines('event:arcadeGoIn'), my);              // click -> "Okay, I'm going in now..."
    if (my !== runId) return;
    // 2. then the ambient drone comes in and the picture warps and fades to black over fadeToBlackMs, all sound going down with it. As it starts to warp her thoughts begin: one recording (playThoughts),
    // with the first two over the warping picture, the ending song coming in as the screen reaches black, and the rest over the black
    finStage(1);
    setHud(false);
    $('bottombar').style.zIndex = 61;                             // the dialogue bar sits above the black veil, so the thoughts show over the black
    Sound.droneStart();                                           // the drone comes in as the picture warps
    Ambience.stop(F.fadeToBlackMs);
    const warp = FadeFx.run('arcade', 'tunnel', F.fadeToBlackMs); // tunnel vision closes in on the door, surging with an irregular heartbeat, to black
    let swapped = null;
    await playThoughts(my, F, warp, () => {                       // (the moment the screen is black)
      Sound.startWeird();
      state.stack = ['finale'];
      state.vis = null;
      RunFx.preload();                                            // her run (about 2 MB of pictures) is fetched and decoded now, in the black, long before the instructions need it
      swapped = showView('finale');                               // the picture is changed over to the arcade UNDER the black while she speaks
    });
    if (my !== runId) return;
    await swapped;
    if (my !== runId) return;
    if (F.ending !== 'paragraph') { await letterEnding(my, F); return; }    // the letter ending (config finale.ending: 'letter'); 'paragraph' is the older centred text below
    await thoughtsOut(F.thoughtOutMs || 1100);
    if (my !== runId) return;
    $('bottombar').style.zIndex = '';
    await veilTo(0, F.fadeUpMs);
    if (my !== runId) return;
    await wait(F.holdBeforeTextMs);
    // The ending text fades in over the picture, sentence by sentence, building into a small paragraph. The last two lines are special: the second-to-last
    // ("This game will self destruct in") gets a 5-4-3-2-1 countdown centred below it, then the last ("Just kidding.") replaces it, and the screen holds.
    const FL = dlgLines('finale:ending'), body = FL.slice(0, -2), lead = FL.length > 1 ? FL[FL.length - 2] : '', kid = FL.length > 1 ? FL[FL.length - 1] : '';
    const ft = $('finale-text'), para = $('ft-para'), leadEl = $('ft-lead'), kidEl = $('ft-kid'), countEl = $('ft-count');
    try { await document.fonts.load('italic 36px "LTD Ending"'); } catch (e) {}                 // the title-art italic is embedded; wait for it so no sentence shows in a fallback face
    para.innerHTML = ''; countEl.textContent = ''; countEl.classList.remove('on'); leadEl.classList.remove('on'); kidEl.classList.remove('on');
    leadEl.textContent = lead; kidEl.textContent = kid;
    const spans = (FL.length > 1 ? body : FL).map(t => { const sp = document.createElement('span'); sp.className = 'ft-s'; sp.textContent = t; para.appendChild(sp); para.appendChild(document.createTextNode(' ')); return sp; });
    ft.classList.add('on');                                                                      // everything is laid out up front (invisible) so nothing moves as sentences arrive
    const fadeMs = F.textFadeMs;
    para.querySelectorAll('.ft-s').forEach(sp => { sp.style.transitionDuration = fadeMs + 'ms'; });
    const show = (el, ms) => { if (ms != null) el.style.transitionDuration = ms + 'ms'; void el.offsetWidth; el.classList.add('on'); };
    const reading = t => Math.max(F.readMinMs, F.readBaseMs + t.length * F.readPerCharMs);
    for (let i = 0; i < spans.length; i++) {
      if (my !== runId) return;
      show(spans[i]);
      await wait(reading((FL.length > 1 ? body : FL)[i]));
    }
    if (FL.length > 1) {
      if (my !== runId) return;
      show(leadEl, fadeMs);                                                                      // "This game will self destruct in"
      await wait(reading(lead));
      for (let n = F.countFrom; n >= 1; n--) {                                                   // 5 ... 1, centred below, one a second
        if (my !== runId) return;
        countEl.classList.remove('on'); countEl.textContent = n; void countEl.offsetWidth; countEl.classList.add('on');
        await wait(F.countStepMs - 240);
        countEl.classList.remove('on');
        await wait(240);
      }
      if (my !== runId) return;
      await wait(F.afterCountMs);
      if (my !== runId) return;
      leadEl.style.transitionDuration = F.kidFadeMs + 'ms'; leadEl.classList.remove('on');      // "Just kidding." takes the last sentence's place
      show(kidEl, F.kidFadeMs);
      await wait(F.kidFadeMs + F.kidHoldMs);                                                     // "Just kidding." stays for 2 s ...
      if (my !== runId) return;
      kidEl.style.transitionDuration = F.kidOutMs + 'ms'; kidEl.classList.remove('on');           // ... then fades out; the paragraph stays
      await wait(F.kidOutMs);
    }
    if (my !== runId) return;
    // the end: hold on the paragraph and the picture. A click (after a short delay) or the idle reset fades back to the title.
    await wait(F.endClickDelayMs);
    if (my !== runId) return;
    await new Promise(res => $('game').addEventListener('click', res, { once: true }));
    if (my !== runId) return;
    ft.style.transition = 'opacity ' + F.endFadeMs + 'ms linear'; ft.style.opacity = 0;
    await veilTo(1, F.endFadeMs);
    if (my !== runId) return;
    toTitle(true);
  }

  // ---- the letter on the arcade (finale.ending 'letter'). After "Madelaine." the arcade and the girl fade in, framed on the right, while she says "Oh, what's this?...";
  // a tri-folded letter opens out on the left (with the sound of the paper); its handwriting fades in word by word AT THE SAME TIME as each word is spoken (config finale.letter.leadSec;
  // assets/letter.js has the time each word is spoken). The last three words, "Love To Death.", are the title's small LOVE TO lettering in glowing type and light up as they are spoken.
  // When the voice-over ends the instructions come in line by line.
  // The letter is built from images (assets/letter.js, made by tools/letter/make_letter_a.py): the painted sheet, one atlas holding every handwritten word and
  // instruction line, and the three glowing words. Each word is a div showing its piece of the atlas at its place on the sheet.
  function buildLetter() {
    const LD = window.LETTER, root = $('lt-text'), sheet = $('lt-sheet'), paper = $('lt-paper'); root.innerHTML = '';
    sheet.style.left = (LD.sheet.left || 0) + 'px'; sheet.style.top = (LD.sheet.top || 0) + 'px';
    sheet.style.width = LD.sheet.w + 'px'; sheet.style.height = LD.sheet.h + 'px'; paper.style.width = LD.sheet.w + 'px'; paper.style.height = LD.sheet.h + 'px'; if (!paper.getAttribute('src')) paper.src = LD.sheet.src;
    const piece = (cls, d, parent) => {
      const el = document.createElement('div'); el.className = cls; el.style.cssText = 'left:' + d.x + 'px;top:' + d.y + 'px;width:' + d.w + 'px;height:' + d.h + 'px;background:url(' + LD.atlas.src + ') -' + d.ax + 'px -' + d.ay + 'px/' + LD.atlas.w + 'px ' + LD.atlas.h + 'px no-repeat';
      (parent || root).appendChild(el); return el;
    };
    const glow = d => { const im = document.createElement('img'); im.className = 'gw'; im.alt = ''; im.src = d.src; im.style.cssText = 'left:' + d.x + 'px;top:' + d.y + 'px;width:' + d.w + 'px;height:' + d.h + 'px'; root.appendChild(im); return im; };
    const words = LD.words.map(d => ({ el: d.src ? glow(d) : piece('wd', d), t: d.t, glow: !!d.src }));
    // the instructions are not on the sheet: they are laid out in their own window (#instr), at the spot where they used to be on the paper, ready to lift off and move to the middle of the bottom (see openInstructions)
    const IN = (CFG.finale && CFG.finale.letter && CFG.finale.letter.instr) || {}, ink = IN.ink || [81.5, 503.5, 485, 691], pad = IN.pad != null ? IN.pad : 12;
    const inEl = $('instr'), inText = $('in-text'); inText.innerHTML = '';
    const cw = IN.size ? IN.size[0] : ink[2] - ink[0] + 2 * pad, ch = IN.size ? IN.size[1] : ink[3] - ink[1] + 2 * pad;     // the card, in sheet coordinates: its own size (config instr.size), centred on where the writing was
    const cx0 = (ink[0] + ink[2] - cw) / 2, cy0 = (ink[1] + ink[3] - ch) / 2;
    inEl.style.width = cw + 'px'; inEl.style.height = ch + 'px';
    inEl.style.left = (LD.sheet.left + cx0) + 'px'; inEl.style.top = (152 + LD.sheet.top + cy0) + 'px';                         // where it sits on the letter (the stage's art starts 152 px down)
    const pp = IN.paper || [cx0, cy0];                                                                                         // which piece of the sheet's blank paper the window shows (sheet coordinates): a clean stretch between the two folds, so the writing is easy to read
    $('in-card').style.cssText = 'background:url(' + LD.sheet.src + ') -' + pp[0] + 'px -' + pp[1] + 'px/' + LD.sheet.w + 'px ' + LD.sheet.h + 'px no-repeat';
    // the instructions are real text now (vector, so they stay sharp at any size) in a clear upright slab serif (assets/instr-font.js), the heading centred; not the cursive handwriting
    const head = document.createElement('div'); head.className = 'ln in-head'; head.textContent = IN.heading || 'Instructions';
    const ul = document.createElement('ul'); ul.className = 'in-list';
    const lis = (IN.lines || []).map(t => { const li = document.createElement('li'); li.className = 'ln'; li.textContent = t; ul.appendChild(li); return li; });
    inText.appendChild(head); inText.appendChild(ul);
    const fit = () => {                                                          // the biggest type that fits the window (a fallback font may be showing until the real one has loaded)
      let fs = IN.fontPx || 16; inText.style.fontSize = fs + 'px';
      for (let i = 0; i < 60 && (inText.scrollHeight > inText.clientHeight + .5 || ul.scrollWidth > inText.clientWidth - 2 * pad + .5); i++) { fs -= .25; inText.style.fontSize = fs + 'px'; }
    };
    inText.style.padding = pad + 'px'; fit();
    try { Promise.all([document.fonts.load('500 16px "LTD Instr"'), document.fonts.load('700 16px "LTD Instr"')]).then(fit, () => {}); } catch (e) {}
    const items = [head].concat(lis).map(el => ({ el }));
    return { words, items, voEnd: LD.voEnd, card: { w: cw, h: ch, left: LD.sheet.left + cx0, top: 152 + LD.sheet.top + cy0 } };
  }
  // ---- the ending: she turns and runs. The cutscene from its own chat (assets/run_animation/, see NOTES.md there), played from its layers on a 1280x720 canvas (#runcv) laid exactly over the
  // picture: the room, the floor under her, the cabinet that slides off to the left, her shadow and her drawings. Before it starts the canvas is hidden and the scene's own picture
  // (the same file as the cutscene's still) shows; the canvas is drawn with that still first and only then shown, so nothing flickers and nothing moves but her.
  const RunFx = (() => {
    const BASE = 'assets/run_animation/';
    let anim = null, loading = null, run = null;
    const cfg = () => ((CFG.finale || {}).letter || {}).run || {};
    const usable = () => !!(window.RunAnimation && window.RUN_ANIMATION_MANIFEST) && cfg().enabled !== false;
    const files = () => {                                         // every picture of the cutscene (to warm the cache with the rest of the game's pictures)
      const m = window.RUN_ANIMATION_MANIFEST; if (!m) return [];
      const f = [m.still, 'layers/background_empty.webp', 'layers/arcade.webp'], seen = {}, pad = n => (n < 10 ? '0' : '') + n;
      [m.intro, m.loop].forEach(c => { c.sprite_per_drawing.forEach(n => f.push('sprites/' + n + '.webp')); c.shadow_per_drawing.forEach(n => { if (n) f.push('shadows/' + n + '.webp'); }); });
      for (let i = 0; i <= Math.max.apply(null, m.intro.floor_index.concat(m.loop.floor_index)); i++) f.push('floor/floor_' + pad(i) + '.webp');
      return f.filter(n => !seen[n] && (seen[n] = 1)).map(n => BASE + n);
    };
    function preload() {                                          // decodes every picture once (about 33 MB); never rejects: without it she simply stands there
      if (!usable()) return Promise.resolve(null);
      if (!loading) loading = RunAnimation.load(BASE).then(a => (anim = a), () => { loading = null; return null; });
      return loading;
    }
    // the end credits move her: p = { k: size, x, y: where the point `from` (stage px: her centre, on the ground) goes, from } or null = as the cutscene has her. The room stays put; she, her
    // shadow and the pool of light under her move together. Redrawn at once, so the glide is as smooth as the screen, whatever the 8 drawings a second do.
    let where = null, lastDraw = null;
    function drawPlaced(a, plain, ctx, frame, part) {
      lastDraw = { ctx, frame, part };
      if (!where) { plain.call(a, ctx, frame, part); return; }
      const man = a.manifest, img = a.images; if (!img) return;
      const intro = frame < man.intro.frames, clip = intro ? man.intro : man.loop, f = intro ? frame : (frame - man.intro.frames) % man.loop.frames, d = Math.floor(f / man.hold_frames);
      const k = where.k, top = 152, fx = where.from.x, fy = where.from.y - top;                  // (the picture starts 152 px down the stage)
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(img.background, 0, 0);
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.setTransform(k, 0, 0, k, where.x - fx * k, where.y - top - fy * k);
      const op = clip.floor_opacity[f];
      if (op > 0) { ctx.globalAlpha = op; ctx.drawImage(img.floor[clip.floor_index[f]], man.floor_xy[0], man.floor_xy[1]); ctx.globalAlpha = 1; }
      if (intro) { const x = man.arcade_xy[0] - clip.arcade_shift_left_px[f]; if (x + img.arcade.width > 0) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(img.arcade, x, man.arcade_xy[1]); ctx.restore(); } }   // (the cabinet is part of the room)
      const sh = clip.shadow_per_drawing[d]; if (sh) ctx.drawImage(img.shadows[sh], man.shadow_xy[0], man.shadow_xy[1]);
      ctx.drawImage(img.sprites[clip.sprite_per_drawing[d]], man.sprite_xy[0], man.sprite_xy[1]);
      ctx.restore();
    }
    function place(p) {
      const same = (!p && !where) || (p && where && p.k === where.k && p.x === where.x && p.y === where.y);
      where = p; if (!same && run && lastDraw && playing) playing.drawFrame(lastDraw.ctx, lastDraw.frame, lastDraw.part);
    }
    let playing = null;
    function stop() {
      lastDraw = null; playing = null;
      if (run) { run.stop(); run = null; }
      const c = $('runcv'); if (!c) return;
      c.style.display = 'none'; c.style.transition = ''; c.style.opacity = ''; c.classList.remove('front');
      $('scene').style.visibility = '';
    }
    // loopOnly: start already running (the dev placer shows the end of the ending: the cabinet gone, her running)
    function start(opts) {
      opts = opts || {};
      return preload().then(a => {
        if (!a || (opts.cancelled && opts.cancelled())) return false;
        stop();
        const c = $('runcv'); a.drawStill(c); c.style.display = 'block';
        c.classList.toggle('front', cfg().inFront !== false);   // in front of the instructions card (z-index above it) so her legs are never hidden; the scene underneath is switched off (the canvas covers all of it, and when the ending fades the canvas fades to the black behind it)
        $('scene').style.visibility = 'hidden';
        let src = a;
        if (opts.loopOnly) { src = Object.create(a); src.introFrames = 0; src.manifest = Object.assign({}, a.manifest, { intro: Object.assign({}, a.manifest.intro, { frames: 0 }) }); }
        const shown = Object.create(src), plain = src.drawFrame;
        shown.drawFrame = function (ctx, frame, part) { drawPlaced(this, plain, ctx, frame, part); };
        playing = shown;
        run = shown.play(c, { smooth: cfg().smooth !== false });
        return true;
      });
    }
    function reset() { stop(); where = null; if (anim) anim.release(); anim = null; loading = null; }
    return { files, preload, start, stop, reset, place };
  })();
  function resetLetter() {
    RunFx.reset(); finReset(); endCreditsAudition(); if (window.CreditsFx) CreditsFx.stop();
    const l = $('letter'); l.style.transition = ''; l.style.opacity = ''; $('lt-text').innerHTML = '';
    const w = $('instr'); w.getAnimations().forEach(a => a.cancel()); w.style.transition = ''; w.style.opacity = ''; w.style.transform = ''; $('in-text').innerHTML = '';
  }
  async function letterEnding(my, F) {                              // (enterArcade has just let her finish "Madelaine.", the last of her thoughts)
    const L = F.letter || {}, V = CFG.volumes || {};
    if (!window.LETTER) { hideSay(true); setThoughts(false); await veilTo(0, F.fadeUpMs); return; }
    const built = buildLetter(), { words, items } = built;
    // 1. a beat after "Madelaine.", then the arcade and the girl fade in (framed on the right) as she finds the letter
    finStage(3);
    await fwait(Math.max(0, F.madelaineBeatMs - voTail() - ((CFG.opening || {}).gapMs || 0)));      // "Madelaine." ... then silence: madelaineBeatMs in all from the end of her voice (the line's own tail and the usual beat after a line are part of it)...
    if (my !== runId) return;
    await thoughtsOut(F.thoughtOutMs || 1100);                      // "Madelaine." has held; it flickers out...
    if (my !== runId) return;
    await veilTo(0, F.fadeUpMs);                                     // ...then the arcade and the girl fade in, slowly (fadeUpMs)
    if (my !== runId) return;
    const found = speakSeq(dlgLines('event:letterFound'), my);      // and only then her next thought: "What's this? A letter is on this Arcade game. It's addressed to me."
    found.then(() => { if (my === runId) $('bottombar').style.zIndex = ''; });
    // 2. the letter opens out on the left, with the sound of the paper, as she says "It's addressed to me." (the end of that line, L.openAfterLineMs either side)
    const fl = dlgLines('event:letterFound')[0], fv = fl ? voFor(fl) : null;
    await fwait(Math.max(0, (fv ? fv.ms : fl ? lineMs(fl) : 0) + (L.openAfterLineMs || 0)));
    if (my !== runId) return;
    const letter = $('letter'); letter.style.transition = 'opacity ' + (ffOn() ? 300 : L.paperFadeMs) + 'ms ease-out'; letter.style.opacity = 1; Sound.letterOpen();
    const tOpen = performance.now();
    await Promise.all([found, fwait(L.paperFadeMs)]);
    if (my !== runId) return;
    await fwait(Math.max(0, tOpen + (L.openSfxMs || 0) + (L.voGapMs || 0) - performance.now()));       // the opening sound plays out (openSfxMs), THEN a beat (voGapMs), then the reading starts
    if (my !== runId) return;
    // 3. the voice-over, and the handwriting word for word with it (leadSec 0); the glowing words ("Love To Death.") light up as they are spoken
    finStage(4);
    words.forEach(w => { w.el.style.transitionDuration = (w.glow ? L.glowFadeMs : L.wordFadeMs) + 'ms'; });
    const lead = L.leadSec, tBegin = performance.now(), tVo = tBegin + lead * 1000;
    let vo = null, voStarted = false, wi = 0;
    await new Promise(res => {
      const frame = () => {
        if (my !== runId) { res(); return; }
        if (ffOn()) { Sound.voStop(250); res(); return; }          // (dev stepping: the rest of the letter is skipped, voice and all)
        const now = performance.now();
        if (!voStarted && now >= tVo) { voStarted = true; vo = Sound.voStart(); }
        const vt = (voStarted && vo && !vo.paused && vo.currentTime > 0) ? vo.currentTime : (now - tVo) / 1000;      // follows the audio once it is playing
        while (wi < words.length && words[wi].t - lead <= vt) { void words[wi].el.offsetWidth; words[wi].el.classList.add('on'); wi++; }
        if (wi >= words.length && vt >= built.voEnd + .3) { res(); return; }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    if (my !== runId) return;
    words.forEach(w => w.el.classList.add('on'));                    // (any word the loop did not reach)
    // 4. when the voice-over ends: a pause, then the ending song crossfades into the next song; when that song hits, the instructions load, in a window of their own
    finStage(5);
    const hitSec = L.hitSec != null ? L.hitSec : 5.5;
    await fwait(L.pauseAfterVoMs != null ? L.pauseAfterVoMs : (L.afterVoMs || 800));
    if (my !== runId) return;
    Sound.songStop(ffOn() ? 400 : (L.songOutMs || 5000));                  // the ending song goes out...
    const s2 = Sound.song2Start(ffOn() ? 400 : (L.songInMs || 3600));      // ...as the new one comes in (it is cut to start 5.5 s before its first hit)
    await new Promise(res => {                                             // wait for the hit itself, following the audio's own clock once it runs
      const t0 = performance.now();
      let jumped = false;
      const poll = () => {
        if (my !== runId) { res(); return; }
        if (ffOn() && !jumped) { jumped = true; Sound.song2Jump(Math.max(0, hitSec - (L.hitLeadMs || 0) / 1000 - .05), 400); }     // (dev stepping: the song goes straight to just before the drop; a server that cannot seek in the mp3 just plays on to the drop)
        const t = (s2 && !s2.paused && s2.currentTime > 0) ? s2.currentTime : (performance.now() - t0) / 1000;
        if (t >= hitSec - (L.hitLeadMs || 0) / 1000 || performance.now() - t0 > (hitSec + 3) * 1000) { res(); return; }
        requestAnimationFrame(poll);
      };
      poll();
    });
    if (my !== runId) return;
    // ...and as they start to appear she turns and runs: the cabinet slides off to the left and she runs on, on a loop, until the ending is closed (see RunFx; config finale.letter.run)
    finStage(6);
    // she turns on the KICK DRUM, not when the card starts to lift or the song's first big hit lands (5.5 s): run.songSec = the kick's time in the song file (21.5 s, measured: the first real kick
    // punch, then one every half second), followed on the song's own clock. (fwait: the dev SKIP button starts her at once.)
    const kickSec = L.run && L.run.songSec != null ? L.run.songSec : hitSec;
    const songNow = (s2 && !s2.paused && s2.currentTime > 0) ? s2.currentTime : hitSec - (L.hitLeadMs || 0) / 1000;
    fwait(Math.max(0, (kickSec - songNow) * 1000) + ((L.run && L.run.atMs) || 0)).then(() => { if (my === runId) RunFx.start({ cancelled: () => my !== runId }); });
    const CR = F.credits || {};
    if (CR.enabled && window.CreditsFx) {                                  // the end credits wait for the melody on the song's own clock (the wall clock if the song cannot play)
      const w0 = performance.now(), s0 = songNow;
      CreditsFx.start({ cfg: CR, cue: CR.cueSec, girl: RunFx.place, clock: () => (s2 && !s2.paused && s2.currentTime > 0) ? s2.currentTime : s0 + (performance.now() - w0) / 1000 });
    }
    await openInstructions(my, built, L);
    if (my !== runId) return;
    finStage(7);                                                           // the end screen: the SKIP button now goes back to the title
    await endHold(my, F, [letter, $('instr'), $('runcv'), $('credits')]);
  }
  // the instructions lift off the letter into a window of their own: it shows the same paper, so it starts invisible where the instructions used to be, then grows and glides to the middle
  // of the bottom of the screen (under all the letter's writing, clear of the arcade and the girl) while the lines load in one by one.
  // where the window lands: Josiah's own placement if there is one (the placer below saves it; config finale.letter.instr.place bakes it), else as big as fits under the letter, centred
  const INSTR_LS = 'ltd.instr.v1';
  let instrPlace = null, instrDoc = null;
  function instrFinal(card, L) {
    const IN = (L && L.instr) || {}, P = instrPlace || IN.place;
    if (P && isFinite(P.left) && isFinite(P.top) && P.scale > 0) return { left: P.left, top: P.top, S: P.scale };
    const bottom = IN.bottomY != null ? IN.bottomY : 1016, topMin = IN.topMinY != null ? IN.topMinY : 752;       // stage y: where the window may sit (below the girl's feet, above the screen's edge)
    const S = Math.min(IN.maxScale || 1.3, (bottom - topMin) / card.h);
    return { left: 640 - card.w * S / 2, top: bottom - card.h * S, S };
  }
  async function openInstructions(my, built, L) {
    const w = $('instr'), card = built.card, IN = L.instr || {};
    const F = instrFinal(card, L), S = F.S, endLeft = F.left, endTop = F.top;
    const dx = endLeft - card.left, dy = endTop - card.top, ms = IN.moveMs || 1400;
    w.style.transformOrigin = '0 0'; w.style.transition = 'opacity ' + (IN.liftFadeMs || 300) + 'ms ease-out'; void w.offsetWidth; w.style.opacity = 1;
    const move = w.animate([{ transform: 'translate(0px,0px) scale(1)' }, { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + S + ')' }], { duration: ms, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' });
    await fwait(IN.linesAfterMs != null ? IN.linesAfterMs : 500);
    for (const it of built.items) {
      if (my !== runId) return;
      it.el.style.transitionDuration = (ffOn() ? 0 : L.instrFadeMs) + 'ms'; void it.el.offsetWidth; it.el.classList.add('on');
      await fwait(L.instrLineMs);
    }
    if (ffOn()) { try { move.finish(); } catch (e) {} }                    // (dev stepping: the window is at its place at once)
    await move.finished.catch(() => {});
    if (my === runId) { w.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + S + ')'; move.cancel(); }       // at rest as plain styles (no animation left running), so the text is drawn sharp at its final size
  }
  // ---- dev: the credits on their own (config devTools; the CREDITS button, or #credits on the address). The ending's last screen with her running and the song from a few seconds before the cue.
  // "Melody starts here" moves the cue to the moment you press it; the cue is saved (this browser + the page's db doc edits/credits).
  const CRED_LS = 'ltd.credits.v1';
  let credAud = null, credDoc = null, credBar = null, credTick = null;
  function endCreditsAudition() {
    if (!credBar) return;
    clearInterval(credTick); credBar.remove(); credBar = null;
    if (credAud) { try { credAud.pause(); } catch (e) {} credAud = null; }
    $('game').classList.remove('auditioning'); if (CFG.customCursor) $('game').classList.add('nocursor');
  }
  async function openCreditsAudition() {
    if (!window.LETTER || !window.CreditsFx || credBar) return;
    if (placer) return;
    runId++; busy = false; clearHeld(); hideSay(true);
    const my = runId;
    ['artveil', 'veil'].forEach(id => { const e = $(id); e.style.transition = 'none'; e.style.opacity = 0; });
    document.querySelectorAll('#art .wake').forEach(e => e.remove());
    Sound.stopAll(); Ambience.stop(0); stopStoreMusic(); setHud(false); setTitleHint(false);
    state.phase = 'finale'; state.stack = ['finale']; state.vis = null; $('bottombar').style.zIndex = '';
    resetFinaleText(); resetLetter();
    const bar = credBar = document.createElement('div'); bar.id = 'cred-bar';
    bar.innerHTML = '<div id="cb-read">Loading the ending…</div>' +
      '<div class="cb-row"><button data-a="play">▶ Play credits</button><button data-a="stop">■ Stop</button><button data-a="close">Close</button></div>' +
      '<div class="cb-row"><button data-a="listen">♪ Play song from 20 s</button><button data-a="here">Melody starts HERE</button><button data-a="earlier">cue −0.5 s</button><button data-a="later">cue +0.5 s</button><span id="cb-status"></span></div>';
    $('game').appendChild(bar); $('game').classList.add('auditioning'); $('game').classList.remove('nocursor');
    await showView('finale');
    if (my !== runId) return;
    const F = CFG.finale || {}, L = F.letter || {}, CR = F.credits || {}, built = buildLetter();
    built.words.forEach(w => w.el.classList.add('on'));
    built.items.forEach(it => { it.el.style.transitionDuration = '0ms'; it.el.classList.add('on'); });
    const letter = $('letter'); letter.style.transition = 'none'; letter.style.opacity = 1;
    const P = instrFinal(built.card, L), w = $('instr');
    w.style.transition = 'none'; w.style.transformOrigin = '0 0'; w.style.opacity = 1; w.style.transform = 'translate(' + (P.left - built.card.left) + 'px,' + (P.top - built.card.top) + 'px) scale(' + P.S + ')';
    RunFx.start({ loopOnly: true, cancelled: () => my !== runId });
    let cue = CR.cueSec != null ? CR.cueSec : 53.5, playing = false;
    try { const j = JSON.parse(localStorage.getItem(CRED_LS) || 'null'); if (j && j.cue > 0) cue = j.cue; } catch (e) {}
    const aud = credAud = new Audio(), url = CFG.audioFiles.finaleSong2; aud.preload = 'auto';
    const ready = fetch(url).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => URL.createObjectURL(b), () => url)      // the whole file in memory, so it can start anywhere
      .then(src => new Promise(res => { aud.addEventListener('loadedmetadata', res, { once: true }); aud.src = src; aud.load(); }));
    if (my !== runId) return;
    const fmt = s => Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60).toFixed(1);
    credTick = setInterval(() => { $('cb-read').textContent = 'song ' + fmt(aud.currentTime || 0) + '   ·   credits start at ' + fmt(cue); }, 100);
    const status = t => { $('cb-status').textContent = t; };
    let loaded = false; ready.then(() => { loaded = true; });
    const startCredits = () => CreditsFx.start({ cfg: CR, cue, girl: RunFx.place, clock: () => aud.currentTime });
    const playFrom = (s, withCredits) => (loaded || status('Loading the song…'), ready.then(() => {
      if (credAud !== aud) return;
      status(''); CreditsFx.stop(); playing = withCredits;
      aud.currentTime = Math.max(0, s); aud.play().catch(() => status('Click again to allow sound'));
      if (withCredits) startCredits();
    }));
    const setCue = c => {
      cue = Math.round(Math.max(0, c) * 10) / 10;
      try { localStorage.setItem(CRED_LS, JSON.stringify({ cue })); } catch (e) {}
      if (!credDoc) { status('Cue saved in this browser'); return; }
      credDoc.set({ cue, updated: new Date().toISOString() }).then(() => status('Cue saved to the page ✓'), () => status('Cue saved in this browser'));
    };
    bar.addEventListener('click', e => {
      e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'play') playFrom(cue - 2, true);
      else if (a === 'stop') { aud.pause(); CreditsFx.stop(); playing = false; }
      else if (a === 'listen') playFrom(20, false);
      else if (a === 'here') { setCue(aud.currentTime); ready.then(() => { startCredits(); playing = true; }); }
      else if (a === 'earlier' || a === 'later') { setCue(cue + (a === 'later' ? .5 : -.5)); if (playing) playFrom(cue - 2, true); }
      else if (a === 'close') toTitle();
    });
  }
  // ---- dev: the instructions placer (config devTools). The ending's last screen with the instructions window on it, to drag where you want it and resize from its corners (arrow keys nudge,
  // + / - resize, Shift = bigger steps). Save keeps the placement (this browser + the page's db doc edits/instr, which is what gets baked into config finale.letter.instr.place); Replay plays the real
  // lift-and-glide to it; Reset goes back to the default. Open it with the INSTR button, or add #instr to the address.
  let placer = null;
  const roundP = r => ({ left: Math.round(r.left * 2) / 2, top: Math.round(r.top * 2) / 2, scale: Math.round(r.S * 1000) / 1000 });
  function placerStatus(t) { const s = $('pl-status'); if (s) s.textContent = t || ''; }
  function applyPlacer() {
    if (!placer) return;
    const r = placer.rect, c = placer.card, w = $('instr'), wp = c.w * r.S, hp = c.h * r.S;
    w.getAnimations().forEach(a => a.cancel());
    w.style.transition = 'none'; w.style.transformOrigin = '0 0'; w.style.opacity = 1;
    w.style.transform = 'translate(' + (r.left - c.left) + 'px,' + (r.top - c.top) + 'px) scale(' + r.S + ')';
    const out = $('pl-outline'); out.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + wp + 'px;height:' + hp + 'px';
    document.querySelectorAll('.pl-handle').forEach(h => { const k = h.dataset.c; h.style.left = (r.left + (k[1] === 'e' ? wp : 0) - 7) + 'px'; h.style.top = (r.top + (k[0] === 's' ? hp : 0) - 7) + 'px'; });
    $('pl-read').textContent = 'x ' + Math.round(r.left) + '  y ' + Math.round(r.top) + '  w ' + Math.round(wp) + '  h ' + Math.round(hp) + '  (x' + r.S.toFixed(2) + ')   right ' + Math.round(r.left + wp) + '  bottom ' + Math.round(r.top + hp);
    const g = $('pl-guide'); g.style.display = Math.abs(r.left + wp / 2 - 640) < .6 ? 'block' : 'none';
  }
  function saveInstr(place) {
    instrPlace = place;
    try { if (place) localStorage.setItem(INSTR_LS, JSON.stringify(place)); else localStorage.removeItem(INSTR_LS); } catch (e) {}
    if (!instrDoc) { placerStatus('Saved in this browser only (not connected to the page)'); return; }
    placerStatus('Saving…');
    instrDoc.set({ place, updated: new Date().toISOString() }).then(() => placerStatus('Saved to the page ✓'), err => placerStatus('Could not save to the page (' + ((err && err.code) || 'error') + '); saved in this browser'));
  }
  async function openInstrPlacer() {
    if (!window.LETTER || placer) return;
    runId++; busy = false; clearHeld(); hideSay(true);
    ['artveil', 'veil'].forEach(id => { const e = $(id); e.style.transition = 'none'; e.style.opacity = 0; });
    document.querySelectorAll('#art .wake').forEach(e => e.remove());
    Sound.stopAll(); Ambience.stop(0); stopStoreMusic(); setHud(false); setTitleHint(false);
    state.phase = 'finale'; state.stack = ['finale']; state.vis = null; $('bottombar').style.zIndex = '';
    resetFinaleText(); resetLetter();
    await showView('finale');
    const L = (CFG.finale || {}).letter || {}, built = buildLetter();
    built.words.forEach(w => w.el.classList.add('on'));
    built.items.forEach(it => { it.el.style.transitionDuration = '0ms'; it.el.classList.add('on'); });
    const letter = $('letter'); letter.style.transition = 'none'; letter.style.opacity = 1;
    RunFx.start({ loopOnly: true, cancelled: () => !placer });          // she is running behind the window, the cabinet gone, so it can be placed clear of her
    const F = instrFinal(built.card, L);
    placer = { built, L, card: built.card, rect: { left: F.left, top: F.top, S: F.S }, busy: false, drag: null };
    $('game').classList.add('placing'); $('game').classList.remove('nocursor');      // the real mouse pointer while placing
    const game = $('game'), bar = document.createElement('div'); bar.id = 'placer-bar';
    bar.innerHTML = '<div id="pl-read"></div><div class="pl-row"><button data-a="replay">▶ Replay</button><button data-a="save">Save</button><button data-a="reset">Reset</button><button data-a="close">Close</button><span id="pl-status"></span></div>' +
      '<div id="pl-help">Drag the window to move it, drag a corner to resize. Arrow keys nudge (Shift = 10 px), + and - resize. Replay shows the real move.</div>';
    game.appendChild(bar);
    ['pl-outline', 'pl-guide'].forEach(id => { const d = document.createElement('div'); d.id = id; game.appendChild(d); });
    ['nw', 'ne', 'sw', 'se'].forEach(k => { const h = document.createElement('div'); h.className = 'pl-handle'; h.dataset.c = k; game.appendChild(h); });
    placer.onDown = e => {
      if (!placer || placer.busy || e.target.closest('#placer-bar')) return;
      const p = toStage(e), r = placer.rect, c = placer.card, wp = c.w * r.S, hp = c.h * r.S, h = e.target.closest('.pl-handle');
      if (h) { const k = h.dataset.c, sx = k[1] === 'e' ? 1 : -1, sy = k[0] === 's' ? 1 : -1; placer.drag = { type: 'size', sx, sy, ax: sx > 0 ? r.left : r.left + wp, ay: sy > 0 ? r.top : r.top + hp }; }
      else if (p.x >= r.left && p.x <= r.left + wp && p.y >= r.top && p.y <= r.top + hp) placer.drag = { type: 'move', dx: p.x - r.left, dy: p.y - r.top };
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    placer.onMove = e => {
      const d = placer && placer.drag; if (!d) return;
      const p = toStage(e), r = placer.rect, c = placer.card;
      if (d.type === 'move') { r.left = p.x - d.dx; r.top = p.y - d.dy; const cx = r.left + c.w * r.S / 2; if (Math.abs(cx - 640) < 6) r.left = 640 - c.w * r.S / 2; }       // it clicks onto the middle of the screen
      else { const S = Math.max(.4, Math.min(5, ((p.x - d.ax) * d.sx * c.w + (p.y - d.ay) * d.sy * c.h) / (c.w * c.w + c.h * c.h))); r.S = S; r.left = d.sx > 0 ? d.ax : d.ax - c.w * S; r.top = d.sy > 0 ? d.ay : d.ay - c.h * S; }
      applyPlacer(); e.preventDefault();
    };
    placer.onUp = () => { if (placer) placer.drag = null; };
    placer.onKey = e => {
      if (!placer || placer.busy || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
      const r = placer.rect, c = placer.card, step = e.shiftKey ? 10 : 1; let hit = true;
      if (e.key === 'ArrowLeft') r.left -= step; else if (e.key === 'ArrowRight') r.left += step; else if (e.key === 'ArrowUp') r.top -= step; else if (e.key === 'ArrowDown') r.top += step;
      else if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
        const f = (e.key === '+' || e.key === '=') ? 1 + (e.shiftKey ? .05 : .01) : 1 / (1 + (e.shiftKey ? .05 : .01)), cx = r.left + c.w * r.S / 2, cy = r.top + c.h * r.S / 2;
        r.S = Math.max(.4, Math.min(5, r.S * f)); r.left = cx - c.w * r.S / 2; r.top = cy - c.h * r.S / 2;
      } else hit = false;
      if (hit) { applyPlacer(); e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('pointerdown', placer.onDown, true); window.addEventListener('pointermove', placer.onMove, true); window.addEventListener('pointerup', placer.onUp, true); window.addEventListener('keydown', placer.onKey, true);
    bar.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !placer) return; e.stopPropagation();
      const a = b.dataset.a;
      if (a === 'save') saveInstr(roundP(placer.rect));
      else if (a === 'reset') { saveInstr(null); const F2 = instrFinal(placer.card, placer.L); placer.rect = { left: F2.left, top: F2.top, S: F2.S }; applyPlacer(); }
      else if (a === 'close') closeInstrPlacer();
      else if (a === 'replay') replayInstr();
    });
    applyPlacer();
    placerStatus(instrDoc ? 'Connected to the page: Save keeps it for everyone' : 'Not connected to the page: Save keeps it in this browser');
  }
  async function replayInstr() {
    if (!placer || placer.busy) return;
    placer.busy = true; placerStatus('Replaying…');
    const keep = instrPlace, rect = Object.assign({}, placer.rect);
    instrPlace = { left: rect.left, top: rect.top, scale: rect.S };                   // the replay lands where the window is now (not saved)
    const w = $('instr'); w.getAnimations().forEach(a => a.cancel()); w.style.transition = 'none'; w.style.opacity = 0; w.style.transform = '';
    placer.built.items.forEach(it => { it.el.style.transitionDuration = '0ms'; it.el.classList.remove('on'); });
    $('pl-outline').style.display = 'none'; document.querySelectorAll('.pl-handle').forEach(h => { h.style.display = 'none'; });
    await wait(400);
    await openInstructions(runId, placer.built, placer.L);
    instrPlace = keep;
    if (!placer) return;
    $('pl-outline').style.display = ''; document.querySelectorAll('.pl-handle').forEach(h => { h.style.display = ''; });
    placer.rect = rect; placer.busy = false; applyPlacer(); placerStatus('');
  }
  function closeInstrPlacer() {
    const p = placer; if (!p) return; placer = null;
    window.removeEventListener('pointerdown', p.onDown, true); window.removeEventListener('pointermove', p.onMove, true); window.removeEventListener('pointerup', p.onUp, true); window.removeEventListener('keydown', p.onKey, true);
    ['placer-bar', 'pl-outline', 'pl-guide'].forEach(id => { const e = $(id); if (e) e.remove(); });
    document.querySelectorAll('.pl-handle').forEach(h => h.remove());
    $('game').classList.remove('placing'); if (CFG.customCursor) $('game').classList.add('nocursor');
    toTitle();
  }

  // the end: hold on the final picture. A click (after a short delay) or the idle reset fades back to the title.
  async function endHold(my, F, fades) {
    await wait(F.endClickDelayMs);
    if (my !== runId) return;
    await new Promise(res => $('game').addEventListener('click', res, { once: true }));
    if (my !== runId) return;
    fades.forEach(el => { el.style.transition = 'opacity ' + F.endFadeMs + 'ms linear'; el.style.opacity = 0; });
    await veilTo(1, F.endFadeMs);
    if (my !== runId) return;
    toTitle(true);
  }

  // ---------------------------------------------------------------- hints (one HINT button; warmer nudges on repeat)
  function hintSet() {
    const f = state.flags, has = id => state.inventory.some(i => i.id === id);
    if (state.phase !== 'play') return null;
    if (!state.nightStarted) {
      if (f.fuseInstalled) return ['flip', ['The fuse box has a switch on its side. Time to see if this worked.']];
      if (f.fuseCollected) return ['install', ['That fuse belongs back in the fuse box by the arcade.', 'Open the latch, select the fuse, then click the empty socket.']];
      if (f.wineOut) return ['grabfuse', ['There is something green and shiny where the bottle was.']];
      if (f.moneyPaid) return ['trash', ['Something is buried in the trash can by the hardware store, and you now have a tool for it.', 'Select the grabber, then click the wine bottle.']];
      if (f.grabberCollected) return ['pay', ["You can't just walk out with it.", 'Select your cash and click the counter.']];
      return ['start', [
        'The fuse box by the arcade is missing a fuse. Someone has been messing with the lamp posts.',
        'The guard outside the hardware store saw who did it.',
        'There is a tool inside the hardware store that could reach things you can\'t.'
      ]];
    }
    if (f.officerGone) return ['enter', ['The way is clear. Go in through the arcade door.']];
    if (f.officerBack) return ['enterBack', ['']];
    if (f.uniformWorn) return ['wait', ['You look the part now. Head back to the street.']];
    if (f.carUnlocked) return ['uniform', ['Nobody goes in unless they\'re police. Something in that car might help.']];
    if (f.keysCollected) return ['car', ['Those keys have a police badge on them. What could they open?', 'Select the keys, then try the patrol car\'s door handle.']];
    if (f.keysDropped) return ['keys', ['Something small glinted on the ground behind him, to the left of the trash cans.']];
    if (!f.pebblesCollected && !has('rocks')) return ['rocks', ['You will need something to throw. Look on the ground by the trash cans.']];
    return ['startle', ['The officer at the door will not leave. Something loud over by the trash cans might draw him away.', 'Select the pebbles, then click the trash cans.']];
  }
  // hint cards that continue into another card: after the "officer is back" presses run out, the same situation goes on with the "wait" card's presses
  const HINT_NEXT = { enterBack: 'wait' };
  function onHint() {
    if (busy) return;
    const h = hintSet();
    if (!h) return;
    const key = h[0];
    let list = hintList(key, h[1]);
    if (HINT_NEXT[key]) list = list.concat(hintList(HINT_NEXT[key], []));     // a hint that carries on into the next card's presses (see HINT_NEXT)
    const i = Math.min(state.hintIdx[key] || 0, list.length - 1);
    state.hintIdx[key] = i + 1;
    say(list[i]);
  }

  // ---------------------------------------------------------------- title / reset / idle
  // Waking up: the first view of the game is the player coming to. Two soft eyelids open in a couple of heavy blinks while a blurred copy of
  // the street fades away to the sharp one (transform + opacity only, so it is cheap). Settings: config.js wakeUp.
  // ---- eyelids: one almond-shaped eye (Josiah's pick), used when she wakes up (the start of the game and the night street) and when her eyes close on the fuse box switch.
  // Two curved lid margins around a seam that sags a little; "openness" runs from 0 (shut) to 1 (nothing left of the lids). Drawn into a small canvas that is stretched over the
  // art, which keeps the edges soft and costs the Pi little.
  const EyeLids = (() => {
    const CW = 480, CH = 270, PAD = 6, K = CW / 1292;                    // canvas px per art px (the canvas covers the art plus 6 px all round)
    const L = { y0: 392, sag: 44, au: 430, al: 250, eu: 560, el: 470, feather: 74 };
    const smooth = K2 => { const n = K2.length, m = K2.map((q, i) => (i === 0 || i === n - 1) ? 0 : (((K2[i + 1][1] - q[1]) * (q[1] - K2[i - 1][1]) <= 0) ? 0 : .8 * (K2[i + 1][1] - K2[i - 1][1]) / (K2[i + 1][0] - K2[i - 1][0])));
      return p => { if (p <= K2[0][0]) return K2[0][1]; if (p >= K2[n - 1][0]) return K2[n - 1][1]; let i = 1; while (p > K2[i][0]) i++; const a = K2[i - 1], b = K2[i], h = b[0] - a[0], t = (p - a[0]) / h, t2 = t * t, t3 = t2 * t;
        return Math.max(0, Math.min(1, (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * h * m[i])); }; };
    // waking: a first slit, a heavy blink, wider, another blink, then one smooth opening to the whole screen
    const opening = smooth([[0, 0], [.09, 0], [.15, .17], [.18, .06], [.235, .38], [.32, .08], [.40, .31], [.43, .22], [.50, .55], [.60, .26], [.655, .40], [.68, .35], [1, 1]]);
    // the switch: the same flutter going shut: heavy droops and little catches, then the last close gathers speed and meets on the end of the fade (the stinger's hit)
    const droop = smooth([[0, 1], [.15, .84], [.20, .90], [.27, .95], [.36, .74], [.47, .46], [.505, .54], [.535, .49], [.60, .78], [.70, .42], [.78, .13], [.815, .23], [.84, .18], [.88, .38], [.90, .31]]);
    const closing = p => p < .9 ? droop(p) : droop(.9) * (1 - Math.pow(Math.min(1, (p - .9) / .1), 2));
    // the two lid margins (art px) at openness o
    function margins(o) {
      const top = [], bot = [], over = 16 * Math.max(0, 1 - o * 9), late = o * o * o * o;
      for (let x = -40; x <= 1320; x += 40) {
        const t = (x - 640) / 700, seam = L.y0 + L.sag * (1 - t * t), arch = Math.max(0, 1 - t * t);
        top.push([x, seam + over - o * (L.au * arch + L.eu * late)]);
        bot.push([x, seam - over + o * (L.al * arch + L.el * late)]);
      }
      return { top, bot };
    }
    function lid(g, pts, upper, dy) {
      const P = i => [(pts[i][0] + PAD) * K, (pts[i][1] + dy + PAD) * K], edge = upper ? -40 * K : CH + 40 * K;
      g.beginPath(); g.moveTo(-40 * K, edge); let a = P(0); g.lineTo(a[0], a[1]);
      for (let i = 1; i < pts.length - 1; i++) { const p = P(i), q = P(i + 1); g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
      a = P(pts.length - 1); g.lineTo(a[0], a[1]); g.lineTo(CW + 40 * K, edge); g.closePath(); g.fill();
    }
    function draw(g, o) {
      const M = margins(o), N = 14;
      g.clearRect(0, 0, CW, CH);
      if (o >= .999) return;
      const feather = L.feather * (.55 + .45 * Math.min(1, o * 3));
      [[M.top, 1], [M.bot, -1]].forEach(([pts, dir]) => {
        for (let i = 0; i < N; i++) {                                      // the soft edge: translucent copies of the lid reaching less and less far into the opening
          const u = i / (N - 1);
          g.fillStyle = 'rgba(0,0,0,' + (i === N - 1 ? 1 : .07 + u * .22).toFixed(3) + ')';
          lid(g, pts, dir > 0, feather * (1 - u) * dir);
        }
      });
      if (o < .05) { g.fillStyle = 'rgba(0,0,0,' + (1 - o / .05).toFixed(3) + ')'; g.fillRect(0, 0, CW, CH); }     // shut = nothing but black
    }
    const canvas = () => { const c = document.createElement('canvas'); c.width = CW; c.height = CH; return c; };
    return { draw, canvas, opening, closing };
  })();
  function prepareWake(opts) {
    const W = CFG.wakeUp;
    if (!W || !W.enabled || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return null;
    const art = $('art'), els = [];
    const blur = document.createElement('div'); blur.className = 'wake';
    blur.style.cssText = 'position:absolute;left:-6px;top:-6px;width:1292px;height:732px;z-index:7;pointer-events:none;background:#000 url(' + A((opts && opts.blur) || 'bg-day-blur.jpg') + ') 6px 6px/1280px 720px no-repeat;will-change:opacity;';     // 6 px of black margin around the picture, like the lids and the fade canvas
    const cv = EyeLids.canvas(); cv.className = 'wake'; cv.style.cssText = 'position:absolute;left:-6px;top:-6px;width:1292px;height:732px;z-index:8;pointer-events:none;';
    art.appendChild(blur); art.appendChild(cv); els.push(blur, cv);
    const g = cv.getContext('2d'); EyeLids.draw(g, 0);
    return { blur, g, els, ms: W.ms || 3000 };
  }
  async function runWake(w, my, opts) {
    const { blur, g, els, ms } = w;
    const fade = blur.animate([{ opacity: 1, offset: 0 }, { opacity: .95, offset: .45 }, { opacity: .5, offset: .72 }, { opacity: 0, offset: 1 }], { duration: ms, fill: 'forwards', easing: 'linear' });
    if (!opts || opts.hud !== false) setTimeout(() => { if (my === runId) setHud(true); }, ms * .6);            // the inventory bar comes in as the eyes settle (not at the start or at night: there it comes in later)
    await new Promise(res => {                                       // the lids follow the flutter frame by frame (the timer is a backstop for a page that is not painting)
      const t0 = performance.now(); let done = false; const end = () => { if (!done) { done = true; res(); } };
      const frame = () => { if (done) return; const p = Math.min(1, (performance.now() - t0) / ms); EyeLids.draw(g, EyeLids.opening(p)); if (p >= 1 || !g.canvas.isConnected) end(); else requestAnimationFrame(frame); };
      requestAnimationFrame(frame); setTimeout(end, ms + 600);
    });
    await Promise.race([fade.finished.catch(() => {}), wait(200)]);
    els.forEach(e => e.remove());
  }
  async function startGame(opts) {
    Sound.ensure();                                   // audio only ever starts after this first click
    prepareWalk();
    const my = runId, fast = opts && opts.fast, OP = CFG.opening || {};
    state.phase = 'play';
    setTitleHint(false);
    holdAmbience = false;
    if (fast) TitleFx.sync(false);                    // dev skip: straight in
    else {
      busy = true; openingLock = true; setHud(false); // nothing can be clicked while the title goes
      holdAmbience = true;                            // the city ambience stays out through the black, starts with the first blink at a low level, and is only full once the scene has settled
      Sound.droneStart(OP.droneFadeInMs);             // the drone (from its 13 s mark) comes in as the title and the screen fade to black, and keeps rolling...
      Sound.powerOn();                                // the neon buzz (assets/audio/power-buzz.mp3, 2.25 s: swells and dies away) is layered in as the effect happens
      await TitleFx.leave(ms => FadeFx.run('title', 'tunnel', ms));   // the title, its sounds and the picture go together: tunnel vision closes in on the title, surging with an irregular heartbeat, into black
      if (my !== runId) return;
    }
    const wake = fast ? null : prepareWake();         // built before the street appears, so it never shows un-blurred
    if (!wake) { holdAmbience = false; busy = false; openingLock = false; setHud(true); }
    renderInv();
    await showView('day');
    if (!fast) await veilTo(0, 0);                    // from black straight into the (black) wake-up, or the street when the wake-up is off
    if (wake) {
      // ...over a beat of black (blackHoldMs), then her first line over the black, and only then do the eyes start to open; the other lines carry on over the wake-up.
      await wait(OP.blackHoldMs || 0);
      if (my !== runId) return;
      let firstLineDone; const afterFirst = new Promise(r => { firstLineDone = r; });
      const lines = openingMonologue(my, firstLineDone);
      let cued = false;                                // the city ambience starts fading in while she says "...how did I--" (opening.ambienceCueMs after the line starts), not later at the first blink
      if (OP.ambienceCueMs != null && OP.ambienceBlinkLevel > 0) wait((OP.startMs || 0) + OP.ambienceCueMs).then(() => { if (my === runId && topView() === 'day') { cued = true; Ambience.start('day', OP.ambienceCueFadeMs || OP.ambienceBlinkMs || wake.ms, OP.ambienceBlinkLevel); } });
      await afterFirst;
      if (my !== runId) return;
      // once the eyes are fully open and the scene has settled: the drone fades out while the city ambience fades in, slowly
      // the city starts to come in with the first blink, quietly, and only reaches part of its level by the time the eyes are open; it is not full until the scene has settled (below)
      if (OP.ambienceBlinkLevel > 0 && topView() === 'day' && !cued) Ambience.start('day', OP.ambienceBlinkMs || wake.ms, OP.ambienceBlinkLevel);
      const wakeRun = runWake(wake, my, { hud: false }).then(() => {
        if (my !== runId) return;
        Sound.droneStop(OP.droneFadeOutMs);
        ambienceOnce = OP.ambienceFadeInMs != null ? OP.ambienceFadeInMs : null;
        holdAmbience = false; syncAmbience(topView());
      });
      await Promise.all([wakeRun, lines]);            // nothing can be clicked until the wake-up and every line are done
      if (my === runId) setHud(true);                 // and only now, after "I need to figure out who I am and what is going on.", the inventory bar fades in
      openingLock = false;
      if (my === runId) { busy = false; updateLabelUI(); rehover(); }       // labels come back, including for whatever the cursor is already over
    }
  }
  // the player's first thoughts, one line at a time; a line stays up long enough to read. A line someone else said is never cut off.
  // afterFirst (optional) is called once the first line has been said and has gone (the game starts the eyes opening then), and on any early exit so nothing waits for it
  async function openingMonologue(my, afterFirst) {
    const O = CFG.opening, lines = dlgLines('opening:monologue');
    try {
      if (!O || !lines.length) return;
      await wait(O.startMs);
      let first = true;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (my !== runId || state.phase !== 'play') return;
        say(line, { sticky: true });
        const j = joinMs(line, lines[i + 1]);
        await wait(j != null ? j : lineMs(line));
        if (my !== runId) return;
        if (j != null) continue;
        if (shownLine === line) hideSay(true);
        await wait(O.gapMs);
        if (first) { first = false; if (afterFirst) { const f = afterFirst; afterFirst = null; f(); } }
      }
    } finally { if (afterFirst) afterFirst(); }
  }
  // lines that play by themselves, one after another, at the same pace as the opening (config opening.*): used around the night transition
  // afterFirst (optional): called once the first line has been said and has gone, and on any early exit (the night wake-up starts the eyes opening then)
  async function speakSeq(lines, my, afterFirst) {
    const O = CFG.opening;
    try {
      if (!O) return;
      let first = true;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (my !== runId) return;
        if (ffOn()) break;                                     // (dev stepping through the ending: the rest of these lines are skipped)
        say(line, { sticky: true });
        const j = joinMs(line, lines[i + 1]);
        await fwait(j != null ? j : lineMs(line));
        if (my !== runId) return;
        if (j != null) continue;
        if (shownLine === line) hideSay(true);
        await fwait(O.gapMs);
        if (first) { first = false; if (afterFirst) { const f = afterFirst; afterFirst = null; f(); } }
      }
    } finally { if (afterFirst) afterFirst(); }
  }
  function resetFinaleText() {
    setThoughts(false);
    const ft = $('finale-text'); ft.classList.remove('on'); ft.style.transition = ''; ft.style.opacity = '';
    $('ft-para').innerHTML = ''; $('ft-count').textContent = ''; $('ft-count').classList.remove('on');
    ['ft-lead', 'ft-kid'].forEach(id => { $(id).classList.remove('on'); $(id).textContent = ''; $(id).style.transitionDuration = ''; });
  }
  // ---- the disclaimer page that comes before the title (config notice): black, the title's blue lettering with a whole word flickering now and then, like its tubes, the title's tube-light
  // recording behind it (its two strikes, then the hum: assets/title-audio.js through Web Audio, so the loop has no gap), and ENTER MENU at the bottom. A click goes to the title.
  const NoticeFx = (() => {
    let ctx = null, bufs = null, snd = null, timers = [], built = false, words = [], blocked = false, unlocked = false, shown = false;
    let ft = 0, flickers = 0, lastKind = 0, lastWord = null;     // the flicker chain
    const C = () => CFG.notice || {};
    function load() {
      const AC = window.AudioContext || window.webkitAudioContext, T = window.TITLE_AUDIO;
      if (!AC || !T || !(C().volume > 0)) return Promise.resolve(null);
      if (!ctx) { try { ctx = new AC(); } catch (e) { return Promise.resolve(null); } }
      if (bufs) return Promise.resolve(bufs);
      const dec = b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Promise((res, rej) => { const p = ctx.decodeAudioData(u.buffer, res, rej); if (p && p.catch) p.catch(() => {}); }); };
      return Promise.all([dec(T.intro), dec(T.hum)]).then(r => (bufs = { intro: r[0], hum: r[1] }), () => null);
    }
    function stopSound(ms) {
      const s = snd; snd = null; if (!s) return;
      const t = ctx.currentTime, g = s.master.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(.0001, t + Math.max(.03, (ms || 0) / 1000));
      setTimeout(() => { try { s.a.stop(); s.b.stop(); } catch (e) {} try { s.master.disconnect(); } catch (e) {} }, (ms || 0) + 120);
    }
    function startSound() {
      load().then(() => {
        if (!shown || !bufs || snd) return;
        const go = () => {
          if (!shown || snd) return;
          if (ctx.state !== 'running') { blocked = true; return; }
          blocked = false;
          const at = ctx.currentTime + .05, v = C().volume, master = ctx.createGain(), join = at + bufs.intro.duration;
          master.gain.setValueAtTime(v, at); master.gain.setValueAtTime(v, join - 1); master.gain.linearRampToValueAtTime(v * (C().humGain || 1), join);     // the strikes as recorded; the quiet hum a little louder
          master.connect(ctx.destination);
          const a = ctx.createBufferSource(); a.buffer = bufs.intro; a.connect(master); a.start(at);
          const b = ctx.createBufferSource(); b.buffer = bufs.hum; b.loop = true; b.connect(master); b.start(join);
          snd = { a, b, master };
          if (!flickers) next(1170);                          // the first flicker lands on the recording's second strike
        };
        const r = ctx.resume(); if (r && r.then) r.then(go, () => { blocked = true; }); else go();
        timers.push(setTimeout(() => { if (shown && !snd && ctx.state !== 'running') blocked = true; }, 300));
      });
    }
    function build() {
      const N = window.NEON_TEXT && window.NEON_TEXT.notice, host = $('nt-letters'); if (built || !N) return;
      built = true; host.setAttribute('aria-label', N.text);
      // one box per word, its letters inside (they come in reading order), so a word flickers as one
      let n = 0;
      words = N.text.split(/\s+/).filter(Boolean).map(word => {
        const box = document.createElement('div'); box.className = 'nt-word';
        N.letters.slice(n, n += word.length).forEach(([x, y, w, h, ax, ay]) => { const d = document.createElement('div'); d.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px;background:url(' + N.src + ') -' + ax + 'px -' + ay + 'px/' + N.w + 'px ' + N.h + 'px no-repeat'; box.appendChild(d); });
        host.appendChild(box); return box;
      });
    }
    // Every flicker is drawn fresh, so no two are alike: one of four characters (never the same one twice running), each with its own number of dips, depths and timing.
    function pattern() {
      const r = (a, b) => a + Math.random() * (b - a), k = [[0, 1]]; let t = 0;
      const to = (ms, level) => { t += ms; k.push([t, level]); };
      lastKind = (lastKind + 1 + (Math.random() * 3 | 0)) % 4;
      if (lastKind === 0) {                                    // one soft dip
        to(r(40, 120), r(.35, .6)); to(r(50, 190), r(.4, .68)); to(r(130, 340), 1);
      } else if (lastKind === 1) {                             // a stutter: a few quick, uneven dips
        for (let i = 2 + (Math.random() * 3 | 0); i > 0; i--) { to(r(22, 70), r(.22, .62)); to(r(30, 95), r(.78, 1)); if (Math.random() < .35) to(r(70, 210), r(.85, 1)); }
        to(r(50, 180), 1);
      } else if (lastKind === 2) {                             // a sag: it dims slowly, trembles, comes back
        to(r(170, 420), r(.4, .6));
        for (let i = 1 + (Math.random() * 3 | 0); i > 0; i--) { to(r(50, 130), r(.58, .76)); to(r(50, 140), r(.36, .56)); }
        to(r(240, 520), 1);
      } else {                                                 // a sharp blink, sometimes with a weaker second one
        to(r(14, 36), r(.14, .34)); to(r(35, 100), r(.18, .4)); to(r(18, 55), 1);
        if (Math.random() < .55) { to(r(90, 260), 1); to(r(15, 40), r(.4, .68)); to(r(60, 170), 1); }
      }
      return { ms: t, frames: k.map(([at, level]) => ({ offset: at / t, opacity: level })) };
    }
    function flick() {                                         // one word (not the one just before) flickers; returns how long it takes
      let w = lastWord; for (let i = 0; i < 6 && w === lastWord; i++) w = words[Math.random() * words.length | 0];
      if (!w) return 0;
      lastWord = w; flickers++;
      const p = pattern(); w.animate(p.frames, { duration: p.ms, easing: 'linear' }); return p.ms;
    }
    const gap = () => { const [lo, hi] = C().flickerMs || [2000, 4000]; return lo + Math.random() * (hi - lo); };      // the quiet between two flickers (config notice.flickerMs)
    function next(ms) { clearTimeout(ft); ft = setTimeout(() => { if (shown) next(flick() + gap()); }, ms); }
    return {
      show() {
        build(); shown = true;
        const el = $('notice'), host = $('nt-letters'); el.classList.add('on'); $('nt-enter').textContent = C().enter || 'ENTER MENU';
        host.classList.remove('in'); void host.offsetWidth; host.classList.add('in');
        timers.forEach(clearTimeout); timers = [];
        flickers = 0; next(gap());
        startSound();
      },
      // fades the page and its sound out, then puts it away
      hide(ms) {
        shown = false; clearTimeout(ft); timers.forEach(clearTimeout); timers = []; stopSound(ms);
        $('notice').classList.add('leaving');
        return wait(ms || 0).then(() => { $('notice').classList.remove('on', 'leaving'); });
      },
      drop() { shown = false; clearTimeout(ft); timers.forEach(clearTimeout); timers = []; stopSound(0); $('notice').classList.remove('on', 'leaving'); },
      needsUnlock: () => blocked && !unlocked,                   // a browser that refuses sound before a click: the first click starts it, the next one enters (the Pi kiosk allows autoplay)
      unlock() { unlocked = true; blocked = false; if (ctx && ctx.resume) ctx.resume(); startSound(); }
    };
  })();
  function showNotice() {
    if (!(CFG.notice && CFG.notice.enabled && window.NEON_TEXT)) return false;
    state.phase = 'notice'; setTitleHint(false); NoticeFx.show();
    navSeq++; TitleFx.sync(false); $('scene').innerHTML = '';          // nothing runs on behind the page (after the ending or a reset, the last scene is still drawn)
    ensureAssets(viewFiles(getView('title'))).catch(() => {});         // the title is ready when the player enters
    return true;
  }
  async function enterMenu() {
    if (state.phase !== 'notice') return;
    if (NoticeFx.needsUnlock()) { NoticeFx.unlock(); return; }
    Sound.ensure();
    const my = ++runId, ms = CFG.notice && CFG.notice.fadeOutMs != null ? CFG.notice.fadeOutMs : 700;
    state.phase = 'leaving';
    await veilTo(1, 0);                              // (the veil goes down behind the page, which then fades to it)
    await NoticeFx.hide(ms);
    if (my !== runId) return;
    state.phase = 'title';
    await showView('title');
    setTitleHint(state.phase === 'title');
    await veilTo(0, 900);
  }
  async function toTitle(fromEnd) {
    runId++;
    $('bottombar').style.zIndex = '';
    document.querySelectorAll('#art .wake').forEach(e => e.remove());   // a wake-up (day or night) that was cut short leaves its lids behind
    busy = false; $('artveil').style.transition = 'none'; $('artveil').style.opacity = 0;
    Sound.stopAll();
    Ambience.stop(300);
    stopStoreMusic();
    hideSay(true);
    resetFinaleText(); resetLetter();
    state = freshState();
    updateHeldCursor();
    setHud(false);
    renderInv();
    await veilTo(1, 0);
    if (showNotice()) return;                       // back to the very start: the disclaimer, then the title
    await showView('title');
    setTitleHint(state.phase === 'title');
    await veilTo(0, 900);
  }
  async function idleReset() {
    lastInput = Date.now();
    const my = runId;
    if (state.phase === 'finale') ['letter', 'instr', 'runcv', 'credits'].forEach(id => { const e = $(id); e.style.transition = 'opacity ' + CFG.idleFadeMs + 'ms linear'; e.style.opacity = 0; });   // the ending's own layers sit above the black veil: they fade with it
    await veilTo(1, CFG.idleFadeMs);
    if (my !== runId) { await veilTo(0, 0); return; }
    await toTitle();
  }

  // ---------------------------------------------------------------- hotspot edits (made in editor.js, shared via the page db)
  // key = "<view>:<hotspot>" -> [x, y, w, h] = the exact click area in 1280x720 art px.
  // Layers: baked (hotspots.js, written by Claude) < this browser's saved edits < the page's shared db doc.
  // A value of null in a saved set means "back to the coded default" for a baked key.
  const baked = window.HOTSPOT_RECTS || {};
  const EDIT_LS = 'ltd.hotspots.v1';
  let rectOverrides = Object.assign({}, baked);
  let lastHotspots = [];
  let editing = false;
  const hooks = { onDraw: null, status: null };
  const hsKey = (viewId, h) => viewId + ':' + (h.key || h.label);

  function applyRects(saved) {
    const m = Object.assign({}, baked);
    Object.keys(saved || {}).forEach(k => {
      const v = saved[k];
      if (v === null) delete m[k];                                         // back to the coded default
      else if (v === 'deleted') m[k] = 'deleted';                          // removed from the game
      else if (Array.isArray(v) && v.length === 4) m[k] = v;               // edited click area (rectangle)
      else if (v && Array.isArray(v.p) && v.p.length >= 3) m[k] = v;      // angled shape: {p: [[x, y], ...]}
      else if (v && Array.isArray(v.rings) && v.rings.length && v.rings.every(r => Array.isArray(r) && r.length >= 3)) m[k] = v;   // multi-part / holes (even-odd): {rings: [ring, ring, ...]}
    });
    rectOverrides = m;
  }
  function exportRects() {                              // everything that differs from the coded defaults, nulls for reset baked keys
    const out = {};
    Object.keys(rectOverrides).forEach(k => { out[k] = rectOverrides[k]; });
    Object.keys(baked).forEach(k => { if (!(k in rectOverrides)) out[k] = null; });
    return out;
  }
  function loadLocalEdits() {
    try { const j = JSON.parse(localStorage.getItem(EDIT_LS) || 'null'); if (j && j.rects) applyRects(j.rects); } catch (e) {}
  }
  let editDoc = null, saveTimer = null, saving = false, dirty = false;
  async function connectSharedEdits() {
    if (!window.claude || !window.claude.use) return;
    let db = null;
    try { db = await window.claude.use('db'); } catch (e) {}
    if (!db) return;
    credDoc = db.doc('edits/credits');                                     // the credits audition's cue
    instrDoc = db.doc('edits/instr');                                       // the instructions window's placement
    instrDoc.onSnapshot(snap => {
      if ((snap.metadata && snap.metadata.hasPendingWrites) || placer) return;
      const d = snap.exists ? snap.data() : null;
      if (d && 'place' in d) { instrPlace = d.place && d.place.scale > 0 ? d.place : null; try { if (instrPlace) localStorage.setItem(INSTR_LS, JSON.stringify(instrPlace)); else localStorage.removeItem(INSTR_LS); } catch (e) {} }
    }, () => {});
    editDoc = db.doc('edits/hotspots');
    editDoc.onSnapshot(snap => {
      if (snap.metadata && snap.metadata.hasPendingWrites) return;
      if (editing || saving || dirty) return;
      const d = snap.exists ? snap.data() : null;
      if (d && d.rects) { applyRects(d.rects); if (state.phase === 'play') refresh(); }
      if (hooks.status) hooks.status('Connected to the page: edits save for everyone');
    }, () => {});
  }
  function saveEdits() {
    try { localStorage.setItem(EDIT_LS, JSON.stringify({ rects: exportRects() })); } catch (e) {}
    dirty = true;
    if (hooks.status) hooks.status(editDoc ? 'Saving…' : 'Saved in this browser only (not connected to the page)');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushEdits, 700);
  }
  async function flushEdits() {
    if (!editDoc || saving || !dirty) return;
    saving = true; dirty = false;
    try {
      await editDoc.set({ rects: exportRects(), updated: new Date().toISOString() });
      if (hooks.status) hooks.status('Saved to the page ✓');
    } catch (err) {
      if (hooks.status) hooks.status('Could not save to the page (' + ((err && err.code) || 'error') + '). Still saved in this browser.');
    }
    saving = false;
    if (dirty) flushEdits();
  }

  // state helpers for the editor
  const cloneState = () => JSON.parse(JSON.stringify(state));
  function restoreState(snap) {
    state = Object.assign(freshState(), snap);
    updateHeldCursor(); renderInv();
    setHud(state.phase === 'play');
    return showView(state.phase === 'title' ? 'title' : topView());
  }
  function showEditView(id, patch) {
    state.flags = Object.assign(freshState().flags, patch || {});
    state.phase = 'play'; state.stack = [id]; state.vis = null; state.held = null;
    state.inventory = [{ id: 'money' }];
    clearTimeoutSafe();
    renderInv(); setHud(false); hideSay(true);
    return showView(id);
  }
  function clearTimeoutSafe() { lastInput = Date.now(); }

  window.__engine = {
    CFG,
    getRects: () => rectOverrides,
    setRect(key, r) { rectOverrides[key] = r; },
    clearRect(key) { delete rectOverrides[key]; },
    hasBaked: key => key in baked,
    exportRects, saveEdits,
    lastHotspots: () => lastHotspots,
    setEditing(on) {
      editing = !!on;
      // the editor's panels sit above the drawn cursor, so inside the editor use the normal system cursors
      $('game').classList.toggle('nocursor', CFG.customCursor && !editing);
      if (editing) $('cursor').style.display = 'none';
    },
    snapshot: cloneState, restore: restoreState, showEditView,
    scale: () => scale,
    hooks
  };

  // ---------------------------------------------------------------- boot
  // The stage is scaled to fit the window, usually to a fractional size. Every edge that clips the picture (the stage's, and the art area's) is put on a whole device pixel:
  // a clip on a fractional edge is anti-aliased once per stacked layer, and with the lids, the fade canvas or the veil over the picture that leaves a 1 px sliver of picture along the edge.
  // (The scale only shrinks by under a pixel per 1280, and the art area moves by under half a pixel.)
  function fit() {
    const W = CFG.stage.w, H = CFG.stage.h, dpr = window.devicePixelRatio || 1;
    let s = Math.min(window.innerWidth / W, window.innerHeight / H);
    s = Math.max(1, Math.floor(W * s * dpr)) / (W * dpr);                                  // the stage is a whole number of device pixels wide
    scale = s;
    const left = Math.round((window.innerWidth - W * s) * dpr / 2) / dpr, top = Math.round((window.innerHeight - H * s) * dpr / 2) / dpr;
    $('game').style.transform = 'translate(' + left + 'px,' + top + 'px) scale(' + s + ')';
    const a = $('art'), T = 152, A = 720, k = s * dpr, y0 = Math.round(top * dpr + T * k), y1 = Math.round(top * dpr + (T + A) * k);     // the art area's top and bottom edges, on whole device pixels
    a.style.top = ((y0 - top * dpr) / k) + 'px'; a.style.height = ((y1 - y0) / k) + 'px';
  }

  function boot() {
    fit();
    TitleFx.warm();                                   // decode the title's tube sound while the art loads
    Sound.dronePrep();                                // buffer the drone now, so it starts the instant the game does
    FadeFx.warm();                                    // fetch the stills the fades start from
    window.addEventListener('resize', fit);
    if (CFG.customCursor) $('game').classList.add('nocursor');

    const touchIdle = () => { lastInput = Date.now(); };
    window.addEventListener('pointermove', e => { lastClientX = e.clientX; lastClientY = e.clientY; moveCursor(e); touchIdle(); });
    window.addEventListener('pointerdown', touchIdle);
    window.addEventListener('keydown', touchIdle);
    document.documentElement.addEventListener('mouseleave', () => { $('cursor').style.display = 'none'; });

    // any click dismisses open dialogue (capture phase, so it clears before the click's own handler may say something new)
    $('game').addEventListener('click', e => {
      if (e.target.closest('#menu-btn, #menu-drop, #controls, .dev-btn, #edit-btn')) return;                   // the menu and the dev buttons work on the title too, and are not clicks on the game
      if (Menu.dropOpen()) { Menu.close(); e.stopPropagation(); e.preventDefault(); return; }          // the menu's item is showing: a click elsewhere only puts it away
      if (state.phase === 'notice' || state.phase === 'leaving') { enterMenu(); e.stopPropagation(); e.preventDefault(); return; }
      if (state.phase === 'title') { if (TitleFx.needsUnlock()) TitleFx.unlock(); else startGame(); e.stopPropagation(); return; }
      if (herTalk() && movesOn(e.target)) return;                                     // she walks on and keeps talking: the click goes through, the line stays up
      if (hurryDialogue()) { e.stopPropagation(); e.preventDefault(); return; }       // someone is talking: this click moves the talk on and does nothing else
      // (from the arcade door on, a click on the picture skips nothing: she has to be heard out. The dev SKIP button still steps through the ending.)
      hideSay();
    }, true);
    $('game').addEventListener('contextmenu', e => { e.preventDefault(); if (state.held) clearHeld(); });
    window.addEventListener('keydown', e => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { if (Menu.open()) Menu.close(); else if (state.held) clearHeld(); }
    });

    $('back').addEventListener('click', onBack);
    // the hint button asks first: the label under the cursor changes to a question; a second click gives the hint
    let hintArmed = false;
    function hintClick() {
      if (busy || state.phase !== 'play') return;
      if (!hintArmed) { hintArmed = true; setHover('Are you sure you want a hint?'); return; }
      hintArmed = false; setHover('Hint'); onHint();
    }
    ['hint-btn', 'mb-hint'].forEach(id => {
      $(id).addEventListener('click', hintClick);
      $(id).addEventListener('pointerenter', () => { hintArmed = false; setHover('Hint'); });
      $(id).addEventListener('pointerleave', () => { hintArmed = false; setHover(null); });
    });
    $('mb-left').addEventListener('click', () => { state.invOffset = Math.max(0, state.invOffset - 1); renderInv(); });
    $('mb-right').addEventListener('click', () => { state.invOffset += 1; renderInv(); });
    // the top bar is always the one in config (the artist's menu bar). It is no longer switchable or remembered: a stray B key press used to flip it to the
    // plain placeholder bar and the browser kept that choice, so the wrong inventory kept coming back.
    const want = CFG.topBarStyle;
    try { localStorage.removeItem('ltd.bar'); } catch (e) {}
    // dev mode's buttons: skip ahead only (hidden until dev mode is switched on from the menu: Controls > DEV MODE). The hotspot editor, the instructions placer
    // and the credits preview are not part of it: they open from their own links (#edit, #instr, #credits) while config devTools is on.
    const devButton = (id, text, title, fn) => { const x = document.createElement('button'); x.id = id; x.className = 'dev-btn'; x.textContent = text; x.title = title; x.addEventListener('click', e => { e.stopPropagation(); fn(e, x); }); $('game').appendChild(x); return x; };
    devButton('night-btn', '⏭ NIGHT', 'Play the night intro (dev). Shift-click skips the intro too.', e => jumpTo('night', e.shiftKey));
    devButton('devoff-btn', 'TURN OFF DEV MODE', 'Hide the dev buttons', () => Menu.setDev(false));
    const sb = devButton('skip-btn', '', 'Dev: advance the game one step (skips the night intro, pebbles, keys, ...)', () => { devAdvance(); sb.textContent = devSkipLabel(); });
    setInterval(() => { sb.textContent = devSkipLabel(); }, 300);
    sb.textContent = devSkipLabel();
    Menu.init();
    setBarStyle(want);
    $('inv-left').addEventListener('click', () => { state.invOffset = Math.max(0, state.invOffset - 1); renderInv(); });
    $('inv-right').addEventListener('click', () => { state.invOffset += 1; renderInv(); });

    setInterval(() => {
      if (state.phase !== 'title' && state.phase !== 'notice' && state.phase !== 'leaving' && Date.now() - lastInput > CFG.idleTimeoutMs && !(window.CreditsFx && CreditsFx.running())) idleReset();     // (the end credits are watched without touching anything)
    }, 1000);

    renderInv();
    Sound.warm();
    ensureAssets(Array.from(persistent));
    // saved/shared hotspot edits only exist in a developer build. The ship/tester build (devTools false) uses hotspots.js alone, so an old browser copy or an old
    // shared snapshot can never override the baked click areas (the published page's db doc `edits/hotspots` was an old snapshot that did exactly that).
    if (CFG.devTools) { loadLocalEdits(); try { const j = JSON.parse(localStorage.getItem(INSTR_LS) || 'null'); if (j && j.scale > 0) instrPlace = j; } catch (e) {} connectSharedEdits(); }
    devJump();
    if (!state.devJumped && !showNotice()) { showView('title').then(() => setTitleHint(state.phase === 'title')); }
    voIndex();                                        // which lines have a recording
    setTimeout(() => { warmAll(); warmVO(); }, 1200);   // then the rest of the pictures and the recorded lines arrive in the background
  }

  // ---------------------------------------------------------------- the menu (three lines, top right) and the dev mode switch
  // The lines drop down one item, Controls: a page made to look like keyboard settings, all greyed out and marked NOT OPTIMIZED. At its foot: BACK, and DEV MODE
  // (TURN OFF DEV MODE while it is on). Dev mode lasts until it is switched off or the page is reloaded. The lines show on the title and while the game can be
  // played; not on the disclaimer page, during the opening, the night intro or the ending (and not over the dev editors). The game carries on underneath.
  const Menu = (() => {
    let dev = false;
    const dropOpen = () => $('menu-drop').classList.contains('on'), pageOpen = () => $('controls').classList.contains('on');
    function drop(on) { $('menu-drop').classList.toggle('on', on); $('menu-btn').setAttribute('aria-expanded', on ? 'true' : 'false'); }
    function page(on) { $('controls').classList.toggle('on', on); if (on) { drop(false); setHover(null); } }
    function close() { drop(false); page(false); }
    function setDev(on) { dev = !!on; $('game').classList.toggle('devmode', dev); $('ct-dev').textContent = dev ? 'TURN OFF DEV MODE' : 'DEV MODE'; }
    const allowed = () => (state.phase === 'title' || (state.phase === 'play' && !openingLock)) && !placer && !credBar && !$('game').querySelector('#editor.on');
    function sync() { const on = allowed(); $('game').classList.toggle('menu-on', on); if (!on && (dropOpen() || pageOpen())) close(); }
    function init() {
      const on = (id, fn) => $(id).addEventListener('click', e => { e.stopPropagation(); fn(); });
      on('menu-btn', () => { if (state.held) clearHeld(); drop(!dropOpen()); });
      on('menu-controls', () => page(true));
      on('ct-back', () => page(false));
      on('ct-dev', () => { setDev(!dev); close(); });
      $('controls').addEventListener('click', e => e.stopPropagation());
      setInterval(sync, 150); sync();
    }
    return { init, close, setDev, dropOpen, open: () => dropOpen() || pageOpen(), get dev() { return dev; } };
  })();

  // ---------------------------------------------------------------- dev: SKIP button (dev mode): each click advances the game one step
  // Applies the same state changes the real handlers make, instantly (no fly-ins, walks or night intro), so any step can be reached quickly.
  function devStages() {
    const f = state.flags, has = id => state.inventory.some(i => i.id === id);
    const give = id => { if (!has(id)) state.inventory.push({ id }); };
    const nightFlags = () => { f.fuseBoxOpened = f.fuseInstalled = f.grabberCollected = f.moneyPaid = f.wineOut = f.fuseCollected = f.switchOn = true; };
    return [
      { name: 'grab the grabber', done: () => f.grabberCollected, run: () => { f.grabberCollected = true; give('grabber'); } },
      { name: 'pay for it', done: () => f.moneyPaid, run: () => { f.moneyPaid = true; consume('money'); } },
      { name: 'wine bottle out', done: () => f.wineOut, run: () => { f.wineOut = true; } },
      { name: 'take the fuse', done: () => f.fuseCollected, run: () => { f.fuseCollected = true; give('fuse'); } },
      { name: 'install the fuse', done: () => f.fuseInstalled, run: () => { f.fuseBoxOpened = f.fuseInstalled = true; consume('fuse'); } },
      { name: 'night street', done: () => state.nightStarted && state.phase !== 'intro', run: carry => devEnterNight(nightFlags, carry) },
      { name: 'collect the pebbles', done: () => f.pebblesCollected, run: () => { f.pebblesCollected = true; give('rocks'); } },
      { name: 'throw the pebbles', done: () => f.officerStartled, run: () => { consume('rocks'); f.pebblesCollected = true; f.officerStartled = true; f.keysDropped = true; } },
      { name: 'pick up the keys', done: () => f.keysCollected, run: () => { f.keysCollected = true; give('keys'); } },
      { name: 'unlock the car', done: () => f.carUnlocked, run: () => { consume('keys'); f.carUnlocked = true; } },
      { name: 'get the uniform', done: () => f.uniformWorn && f.officerBack, run: () => { f.uniformWorn = f.officerBack = true; give('uniform'); } },
      { name: 'officer steps aside', done: () => f.officerGone, run: () => { f.officerBack = f.uniformWorn = f.officerGone = true; consume('uniform'); if (topView() !== 'night') state.stack = ['night']; } },
      { name: 'enter the arcade', done: () => state.phase === 'finale' || state.phase === 'title', run: () => { if (topView() !== 'night') state.stack = ['night']; enterArcade(); } }
    ];
  }
  function devEnterNight(setFlags, carry) {
    runId++; busy = false; $('artveil').style.transition = 'none'; $('artveil').style.opacity = 0;
    setFlags();
    if (!state.flags.pebblesCollected && !state.inventory.some(i => i.id === 'grabber')) state.inventory.push({ id: 'grabber' });     // (the night needs the grabber for the pebbles)
    state.nightStarted = true; state.vis = null; state.phase = 'play'; state.stack = ['night'];
    setHud(true); if (!carry) hideSay(true); clearHeld();
    Ambience.stop(300); Sound.startNightMusic();
  }
  // a skip or a jump taken during the opening leaves nothing of it behind (the opening only tidies up after itself when it runs to its end: without this its
  // drone played on, the city sound stayed held out, hover labels stayed off and the menu never came back). Call after runId has moved on. true = it was the opening.
  function devCutOpening() {
    if (!openingLock && !holdAmbience) return false;
    openingLock = false; holdAmbience = false; ambienceOnce = null;
    Sound.droneStop(400);
    document.querySelectorAll('#art .wake').forEach(e => e.remove());
    veilTo(0, 0); $('bottombar').style.zIndex = '';
    lineSeq++; hideSay(true); setHud(true);
    return true;
  }
  function devAdvance() {
    if (state.phase === 'notice') { NoticeFx.unlock(); enterMenu(); return; }
    if (state.phase === 'leaving') return;
    if (state.phase === 'title') { startGame({ fast: true }); return; }
    if (state.phase === 'intro') {                           // skip the night intro
      devEnterNight(() => { const f = state.flags; f.fuseBoxOpened = f.fuseInstalled = f.grabberCollected = f.moneyPaid = f.wineOut = f.fuseCollected = f.switchOn = true; });
      showView('night'); renderInv(); return;
    }
    if (state.phase === 'finale') { finSkip(); return; }     // the ending: skips the part that is playing (see FIN); on its last screen, back to the title
    if (state.phase !== 'play') return;
    if (openingLock) { runId++; busy = false; $('artveil').style.transition = 'none'; $('artveil').style.opacity = 0; devCutOpening(); renderInv(); showView('day'); return; }     // the opening: straight to the street
    const next = devStages().find(s => !s.done());
    if (!next) { toTitle(); return; }
    const carry = herTalk();                                  // her own words carry on over the step, as with BACK
    runId++; busy = false; $('artveil').style.transition = 'none'; $('artveil').style.opacity = 0;   // cancel whatever sequence is running
    devCutOpening();                                          // (the last moments of the opening, after its lock has gone)
    clearHeld();
    if (!carry) { lineSeq++; hideSay(true); }
    next.run(carry);
    renderInv();
    if (next.name === 'night street') showView('night'); else if (next.name !== 'enter the arcade') refresh();
  }
  function devSkipLabel() {
    if (state.phase === 'notice' || state.phase === 'leaving') return '⏭ ENTER MENU';
    if (state.phase === 'title') return '⏭ START';
    if (state.phase === 'intro') return '⏭ SKIP INTRO';
    if (state.phase === 'play' && openingLock) return '⏭ SKIP OPENING';
    if (state.phase === 'finale') return FIN.stage >= 0 && FIN.stage < FIN.names.length ? '⏭ SKIP: ' + FIN.names[FIN.stage] : '⏭ BACK TO TITLE';
    const n = devStages().find(s => !s.done());
    return '⏭ SKIP: ' + (n ? n.name : 'restart');
  }

  // developer shortcuts: index.html#fuse | #night | #keys | #uniform (config devTools), or dev mode's NIGHT button
  // #night / the button: the night street as the player first sees it (pebbles still on the sidewalk, officer at the door).
  function devJump() {
    const h = (location.hash || '').replace('#', '');
    if (!CFG.devTools || !['fuse', 'night', 'keys', 'uniform', 'instr', 'credits'].includes(h)) return;
    if (h === 'instr') { state.devJumped = true; Sound.ensure(); openInstrPlacer(); return; }
    if (h === 'credits') { state.devJumped = true; openCreditsAudition(); return; }
    jumpTo(h);
  }
  function jumpTo(h, fast) {
    NoticeFx.drop(); Sound.ensure(); prepareWalk();                        // a click, so audio may start
    runId++;                                              // cancel any sequence still running
    devCutOpening(); stopStoreMusic();                    // nothing of the scene being left comes along: an opening, the jukebox, the ending
    if (state.phase === 'finale') { Sound.stopAll(); resetFinaleText(); resetLetter(); veilTo(0, 0); $('bottombar').style.zIndex = ''; }
    const f = state.flags;
    f.fuseBoxOpened = f.fuseInstalled = f.grabberCollected = f.moneyPaid = f.wineOut = f.fuseCollected = true;
    f.pebblesCollected = h !== 'night' && h !== 'fuse';
    f.officerStartled = f.officerBack = f.officerGone = f.keysDropped = f.keysCollected = f.carUnlocked = f.uniformWorn = false;
    state.inventory = [{ id: 'grabber' }];
    state.devJumped = true;
    clearHeld(); hideSay(true);
    state.phase = 'play'; setHud(true);
    setTitleHint(false);
    if (h === 'fuse') { state.nightStarted = false; state.stack = ['day']; renderInv(); showView('day'); return; }
    f.switchOn = true;
    state.nightStarted = true; state.vis = null;
    state.stack = ['night'];
    if (h !== 'night') state.inventory.push({ id: 'rocks' });
    if (h === 'keys' || h === 'uniform') { f.officerStartled = f.keysDropped = f.keysCollected = true; state.inventory[1] = { id: 'keys' }; }
    if (h === 'uniform') { f.carUnlocked = f.uniformWorn = f.officerBack = true; state.inventory[1] = { id: 'uniform' }; }
    renderInv();
    if (h === 'night' && !fast) { startNight(); return; }             // the real night intro (officer + woman, then car, tape, door officer)
    Ambience.stop(300);
    Sound.startNightMusic();
    showView('night');
  }

  window.__game = { Menu, voByText, say, renderInv, FadeFx, get state() { return state; }, go, showView, startNight, enterArcade, collectItem, idleReset, Sound, Ambience, TitleFx, buildLetter, RunFx, FIN, finSkip, talk };
  boot();
})();
