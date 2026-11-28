/* Love to Death — single config file for timings, volumes and arcade behaviour.
   Everything is in milliseconds unless the name says otherwise. Edit freely; no build step. */
window.GAME_CONFIG = {

  /* ---- arcade behaviour ---- */
  idleTimeoutMs: 180000,        // no input for this long -> fade to the title screen and reset the game
  idleFadeMs: 1500,             // length of that fade

  devTools: false,              // web build: no developer links (#edit, #instr, #credits ...) and no saved hotspot edits. Dev mode (the skip buttons) is still in the menu > Controls.

  /* ---- display (fixed layout, scaled to fit the window) ---- */
  stage: { w: 1280, h: 1024, artTop: 152, artW: 1280, artH: 720 },
  topBarStyle: 'art',           // 'art' = the artist's menu bar (ui-bar.webp: 4 slots + HINT square with the fingerprint) = THE inventory. 'plain' is only an old placeholder; nothing switches to it any more (the B key and BAR button were removed).
  menuScale: 1,                 // size of the artist's menu bar. 1 = it fills the 152 px strip above the game art exactly, its bottom edge sitting on the art's top edge with no overlap (was 1.11, which hung 17 px over the art)
  customCursor: true,           // draw our own cursor (needed so a held item can follow it); false = system cursor
  hotspotPadPx: 22,             // every click area is grown by this much on each side (art is shown at 1/3 size)

  /* ---- title screen: the title pushes in from a little further back while LOVE, TO and DEATH fade in and light up word by word like neon tubes,
          then glitches now and then. Every flicker is drawn fresh (its own length, depth and mix of glow / rim / darkening), so none repeat.
          The title menu song (volumes.titleMusic; the tube-light recording too if volumes.titleTubes is above 0) plays here and fades out with the screen when the game starts. ---- */
  titleFx: {
    startMs: 600,               // the empty plate for this long, then LOVE begins to flicker on (the tube sound's first strike lands on LOVE's first flash)
    wordGapMs: [650, 950],      // between TO's flash and DEATH's (random in this range); LOVE to TO is fixed by the recording's second hit
    fadeInMs: 700,              // each word's letters fade in over this long, starting as its tube begins to flicker
    pushMs: 4200,               // the gentle push in: how long it takes to settle at full size (it eases in and eases out)
    pushFrom: 0.88,             // ...starting this size (1 = full size), so the title begins a little further back
    outMs: 3000,                // pressing start: the title, the sounds and the screen fade to black over this long (1300 before the drone was added; 2000 until the stutter was lengthened)
    bgFadeMs: 1800,             // the background art fades in from black over this long (the rain follows rainDelayMs later)
    rainDelayMs: 400,
    subFadeMs: 1500,            // "a Secret Detective Story" fades in over this long...
    subLeadMs: -200,            // ...starting this long after the last word has lit (negative = a little before)
    idleMs: [2400, 7000],       // once lit: a glitch on one word (sometimes two, rarely all three) every so often, random in this range
    dimMax: 0.6,                // how dark a word goes when its tube is fully out (0..1)
    hum: 0.07                   // how much each word's glow slowly breathes (each word at its own rhythm)
  },

  /* ---- rain on the title screen: dark rain over the art, behind the letters. The art already has painted streaks (steep, falling down to the right,
          muted grey-teal and low contrast); these match them: same angle, same muted colour, plus some dark streaks, never white. ---- */
  titleRain: {
    count: 230,                 // lower this if the Pi struggles
    angleDeg: 67,               // direction of fall, degrees from horizontal (90 = straight down; the painted rain is about 65-70)
    color: 'rgb(108,130,124)',  // the light streaks: a muted grey-teal like the painted ones (kept dim on purpose)
    darkColor: 'rgb(8,2,2)',    // the dark streaks
    darkShare: 0.3,             // share of streaks that are dark
    aNear: 0.34, aFar: 0.09,    // opacity of the nearest / furthest streaks
    wNear: 1.9, wFar: 0.7,      // width in px
    lenNear: 58, lenFar: 12,    // length in px
    spNear: 1150, spFar: 300,   // speed in px per second (near rain falls faster)
    bias: 1.4                   // above 1 = more far rain than near
  },

  /* ---- the disclaimer page before the title (black, blue lettering, a word flickering now and then). Its words are in tools/neon/notice.json (re-run tools/neon/make_neon_text.py after changing them). ---- */
  notice: { enabled: true, enter: 'ENTER MENU', flickerMs: [2000, 4000], volume: 0.7, humGain: 2, fadeOutMs: 700 },     // flickerMs: the quiet between two word flickers (shortest, longest); volume: the tube-light recording behind it (0 = silent); humGain: how much louder its quiet hum is than recorded

  /* ---- interaction timings ---- */
  captionMs: 5000,              // dialogue stays this long unless a click dismisses it
  pickup: {                      // item pickup, "Glide": eases in and floats, then flies to its slot on a curve (slow start, fast middle, soft landing); it lands exactly on the slot's own icon: no pop, no ring
    enterMs: 450, holdMs: 1200, flyMs: 950,
    heightFrac: 0.385            // how tall a picked-up item appears, as a share of the art height (0.55 before the item art was upscaled; 0.385 is 30% smaller)
  },
  sceneFadeMs: 0,
  /* first-person fades to black (game.js FadeFx): start of the game = tunnel vision on the title (titleFx.outMs), fuse box switch = heavy lids (night.powerFadeMs), arcade door = tunnel vision (finale.fadeToBlackMs). enabled:false = the plain fade. */
  fade: { enabled: true, tunnelLead: 0.5 },   // tunnelLead: the tunnel fades (start of the game, arcade door) spend this first share of their time stuttering (heartbeat pulses, blur in and out) with the iris barely closing; it then closes steadily over the rest
  wakeUp: { enabled: true, ms: 6000 },   // the opening and the night street: one almond-shaped eye flutters open while the street comes into focus (ms = how long; 3000 originally, 4200, now 6000). The shape and flutter are in game.js, EyeLids
  opening: {                    // the player's first thoughts as they wake up (shown one after another)
    // (what she says is in dialogue.js, 'opening:monologue'; an old unused copy of those lines used to sit here)
    droneFadeInMs: 1200,        // the start of the game: the drone (assets/audio/arcade-drone.mp3, the cut from its 13 s mark) fades in over this long as the title fades to black, and keeps rolling...
    blackHoldMs: 2000,          // ...over this much more black after the fade (nothing yet); then her first line is said over the black, and only after it do the eyes begin to open
    droneFadeOutMs: 7000,       // once the eyes are open and the scene has settled the drone fades out over this long while the city ambience fades in the rest of the way over ambienceFadeInMs (a slow crossfade); until the scene has settled the drone does not move
    ambienceFadeInMs: 7000,
    ambienceBlinkLevel: 0.3,    // ...but the city ambience is not held out until then: it starts fading in with the first blink, over the whole wake-up (ambienceBlinkMs, default = wakeUp.ms), up to this share of its volume; then, once the scene has settled, it carries on from there to full over ambienceFadeInMs. 0 = silent until settled
    ambienceBlinkMs: 0,
    ambienceCueMs: 1550,        // the city ambience starts fading in this long after her first line starts (M-001 'What the... how did I--': 'how' begins at about 1.55 s of the 2.7 s clip), not at the first blink; null = at the first blink as before
    ambienceCueFadeMs: 5000,    // ...rising to ambienceBlinkLevel over this long (so it is audible as the eyes start to open, about 1.6 s after the cue); it holds there until the scene has settled, then rises to full over ambienceFadeInMs
    startMs: 0,                 // extra wait before the first line (after blackHoldMs)
    minMs: 2600, baseMs: 1400, perCharMs: 55,   // how long a line stays up: at least minMs, else baseMs + perCharMs per letter
    gapMs: 200                  // quiet beat between lines (was 450; with vo.tailMs the silence between two spoken lines is about 450 ms, was about 900)
  },
  walkViews: ['pebbles', 'spray', 'ext', 'trash', 'fusebox', 'copext'],   // walking to or from these views fades the art with footsteps
  // each route "from>to" (view ids; back-walks are the reverse) has its own clip of the 23 s walking recording: a different
  // number of steps from a different part of it. start/end are seconds into assets/audio/walking.mp3 (steps are ~0.43 s apart).
  walkClips: {
    'day>ext':      { start:  3.64, end:  6.26 },   // 6 steps — the store is the long way down the street
    'ext>day':      { start: 15.01, end: 17.32 },   // 5 steps
    'ext>trash':    { start:  6.22, end:  7.56 },   // 3 steps
    'trash>ext':    { start: 13.68, end: 14.59 },   // 2 steps
    'day>pebbles':  { start: 10.03, end: 11.69 },   // 4 steps
    'pebbles>day':  { start: 17.70, end: 19.07 },   // 3 steps
    'day>spray':    { start:  2.35, end:  3.25 },   // 2 steps
    'spray>day':    { start:  7.97, end:  9.67 },   // 4 steps
    'day>fusebox':  { start: 10.83, end: 12.09 },   // 3 steps — a short walk to the fuse box
    'fusebox>day':  { start: 14.56, end: 15.49 },   // 2 steps
    'night>pebbles':{ start: 10.03, end: 11.69 },   // 4 steps
    'pebbles>night':{ start: 17.70, end: 19.07 },   // 3 steps
    'night>copext': { start: 11.24, end: 13.72 },   // 6 steps — out to the police car in the middle of the street
    'copext>night': { start:  0.58, end:  2.83 },   // 5 steps — back again
    default:        { start: 12.84, end: 14.15 }    // 3 steps
  },
  walkFade: { outFrac: 0.35, holdFrac: 0.2, inFrac: 0.45, minMs: 250 },   // fade out / black / fade in as shares of the clip length
  storeDoor: { fadeOutMs: 900, holdMs: 300, fadeInMs: 1000 }, // entering/leaving the hardware store: chime on the way out, music on the way in               // 0 = instant swap between views (cheapest on the Pi)
  storeLineDelayMs: 3000,     // the first time inside the store she says "Maybe I can turn it down." this long after the store has faded in (the music starts as it begins to)

  /* ---- night reveal: cut to night, then watch it unfold (~9 s with these defaults) ---- */
  night: {
    stingerImpactMs: 1830,      // where the impact is in the stinger (assets/audio/power-stinger.mp3: a riser, then the hit at about 1.83 s). The stinger is started powerFadeMs - this after the eyelids start to close, so the hit lands as they finish closing
    stingerMs: 9300,            // length of the stinger (assets/audio/power-stinger.mp3, 9.27 s: a riser, an impact at ~1.75 s, then a long decay). It plays in full over black, and the night scene starts when it ends
    switchGapMs: 300,           // the neon buzz and the fade start this long after the switch click (the click is over by about 0.3 s)
    powerFadeMs: 3000,          // flipping the fuse box switch: heavy eyelids close over the picture (FadeFx 'lids') over this long, with the neon buzz (assets/audio/power-buzz.mp3, 2.25 s) and the day sound fading with it (2200 before the lids; a little longer so they can move smoothly)
    blackMs: 1000,              // hold on black after that
    wakeLineMs: 700,            // the night wake-up: her eyelids start to flicker open (the first slit at about 0.5 s of wakeUp.ms), and this long after they start she says "Wait, it's night?! Did I fall asleep?"
    fadeInMs: 1200,             // the night scene fades up: only the officer comforting the woman
    holdFirstMs: 1000,          // ...then the siren starts
    sirenLeadMs: 1000,          // the siren is heard this long before the police car fades in (and the pulling-up sound starts)
    carFadeMs: 1600,            // the police car fades in
    sirenMs: 4100,              // lengths of the recordings (the sequence waits for the siren and the pulling-up sound to finish)
    pullMs: 4100,
    doorMs: 2200,               // the car door opening + closing recording (the long gap between open and close was cut down)
    stepsMs: 1550,              // the cop's footsteps (first five steps of the recording)
    afterArrivalMs: 0,          // the door opens the moment the siren and the pulling-up have stopped
    afterDoorMs: 0,             // footsteps start as the door closes
    tapeFadeMs: 1400,           // after the footsteps: the yellow tape fades in (with its sound)...
    tapeToDoorMs: 1400,         // ...and the officer at the door fades in the moment the tape is done
    doorFadeMs: 1000,
    doorToPlayMs: 1000,         // ...and the scene is playable when he is in (about 14 s after the fade-in starts)
    hudFadeMs: 1400             // inventory bar fades in; the player can click again
  },
  startle: { throwDelayMs: 600, runOffMs: 800, keysDelayMs: 500, catScreamMs: 150 },     // catScreamMs: the cat screams this long after the pebbles hit (the clip has its own ~0.15 s lead-in)
  officerLeaveMs: 1800,
  finale: {
    // going into the arcade: she says "Okay, I'm going in now...", then the picture fades to black over fadeToBlackMs while all sound fades out with it. As it starts to warp her thoughts begin: ONE recording (thoughts, below).
    thoughtStyle: 'neon',       // her thoughts over the black sit in the middle of the screen in the title's blue neon lettering; null = the bar at the bottom
    thoughtOutMs: 1100,         // "Madelaine." holds (madelaineBeatMs), then flickers out over this long; then the arcade fades in
    // her thoughts at the arcade door: Josiah's edited recording (audioFiles.arcadeThoughts), played whole from the moment the picture starts to warp. All times are seconds into that recording and the game follows its clock.
    //   cues: when each line of dialogue.js 'event:arcadeEnter' comes up (a line of two sentences has one time per sentence; the sentences show one at a time)
    //   the words: each fades in as she starts it (leadMs early) and out just before the next, fadeMs each way. slowOut: the line before "Madelaine." leaves slowly (at = when it starts to go, ms = how long),
    //   then black until the name fades in over lastInMs
    //   endSec: where her last word ("Madelaine.") ends      songAtSec: when the song is told to start. It sounds about 50 ms later, so 4.74 puts it at 4.79 as in Josiah's timing example (as the screen goes black)
    thoughts: { cues: [[1.18, 2.91], 8.16, 10.21, 12.30, 14.66, 17.68, 20.61, 24.72, 27.63, 31.02], endSec: 31.65, songAtSec: 4.74,
                fadeMs: 300, leadMs: 100, slowOut: { at: 28.4, ms: 1500 }, lastInMs: 700 },
    fadeToBlackMs: 4800, fadeUpMs: 4500, holdBeforeTextMs: 3000,     // fadeUpMs: the arcade and the girl fade in from black this slowly (was 2500)
    ending: 'letter',           // 'letter' = the letter on the arcade (below); 'paragraph' = the older centred text with the 5-4-3-2-1 and "Just kidding." (uses the dialogue entry finale:ending)
    madelaineBeatMs: 1500,      // silence after "Madelaine.", from the end of her voice to the start of the slow fade-in of the arcade and the girl (1.5 s)
    letter: {                   // the letter on the arcade: the picture is framed on the right (bg-finale-right.jpg), the tri-folded letter opens on the left
      openAfterLineMs: 0, paperFadeMs: 1400,    // after the arcade has faded in she says "What's this? A letter is on this Arcade game. It's addressed to me."; the letter opens (with its paper sound) as that line ends: openAfterLineMs after the end of the recording (negative = earlier, during "It's addressed to me"); the paper fades in over paperFadeMs
      openSfxMs: 2900, voGapMs: 1500,   // the letter's opening sound (assets/audio/letter-open.mp3, 2.9 s) plays out in full, THEN a beat of voGapMs of quiet (1.5 s), then the writing starts and, leadSec later, the voice-over. (Timed from the start of the sound: the paper's fade is only 1.4 s of it.)
      leadSec: 0,               // each word appears this long BEFORE it is spoken: 0 = the moment it is spoken, word for word (assets/letter.js has the time each word is spoken)
      wordFadeMs: 250,          // a word's fade-in
      pauseAfterVoMs: 2600,     // after the voice-over ends ("...Your Love To Death."): a pause, with the ending song still playing alone...
      songOutMs: 5200, songInMs: 3800,   // ...then the ending song fades out over songOutMs while the next song (assets/audio/finale-instructions-song.mp3) fades in over songInMs. That file is cut to start 10 beats before the song's first drop
      hitSec: 5.55, hitLeadMs: 350,   // ...and the drop lands this far into that file (measured): the instructions window starts to lift hitLeadMs before it (its fade-in is about that long) so it is fully there as the drop lands, and the first line loads on the drop
      instrLineMs: 2200, instrFadeMs: 600,   // the instructions load one line at a time, a new line every instrLineMs, each fading in over instrFadeMs
      instr: {                  // the instructions' own window: it starts where they were on the letter (it is the same paper, so it is invisible there), then lifts, grows and glides to the middle of the bottom of the screen
        ink: [81.5, 503.5, 485, 691],   // the handwriting's box on the sheet (x0, y0, x1, y1; measured from assets/letter-ink.webp), padding pad around it is the window
        size: [440, 184],               // the window's size, sheet px (x place.scale on screen = about 642 x 268; was 624 x 309 with smaller type): cut close around the two short paragraphs (null = the old way, the handwriting's box plus pad, 427 x 211)
        paper: [97, 355],               // the window shows this piece of the blank sheet (top-left, sheet coords): clean paper between the two folds (the fold's dotted band cut through the writing)
        heading: 'The Clue:',           // (centred)
        lines: ['There is a physical letter taped to\nthe backside of this arcade game.', 'Reach over the top, feel it, pull it off.\nOpen it and follow the instructions.'],   // two short paragraphs, each fades in on its own (\n = where the line breaks)
        fontPx: 23,                     // the type is real text now (clear upright slab serif, assets/instr-font.js), as big as fits the window: this is the most it will use (x place.scale = about 34 px on screen, the heading 1.3 x that; was 21, then 25: a touch too big in the same window)
        pad: 6, maxScale: 1.3,         // it grows as far as maxScale, or as far as fits between topMinY and bottomY (stage px: below the girl's feet at 747, above the screen edge at 1024)
        place: { left: 133.5, top: 652, scale: 1.459 },   // WHERE IT LANDS (window top-left on the stage, how much it grows): Josiah's own placement from the INSTR placer, saved to the page on 2026-11-25. Also in the page db doc edits/instr, which overrides this: keep both the same
        topMinY: 752, bottomY: 1016,    // (so it never covers any of the letter's writing: that all ends at about y 625)
        moveMs: 1500, liftFadeMs: 300, linesAfterMs: 500   // the glide takes moveMs; the shadow fades in over liftFadeMs; the first line starts linesAfterMs after the lift begins (= on the drop)
      },
      run: {                    // the girl at the arcade turns and runs when the instructions start to appear (assets/run_animation/: the cutscene from its own chat, laid on the ending's pink/blue picture; see assets/run_animation/NOTES.md)
        enabled: true,          // false = she just stands there (the ending's picture is the same either way: assets/run_animation/layers/still_recolored.webp)
        songSec: 21.5,          // she turns and runs on the song's KICK DRUM: this many seconds into the song file (assets/audio/finale-instructions-song.mp3). Measured: the first real kick punch (beater click at 21.50 s, thump at 21.55 s), then one every 0.5 s (120 bpm). That is about 6.2 s after the last instruction ("Ponder... wait...", at 15.3 s of the song) fades in; the song's earlier big hit (5.5 s, a sub-bass swell) and the bass change at 17.5 s are not the kick
        atMs: 0,                // plus this many ms after the kick (0 = exactly on it). The turn takes 0.25 s, she is at full speed at 1.6 s, and the cabinet has slid off the left side by 2.2 s; then she runs on, forever (until the ending is closed)
        inFront: false,         // true = she runs in front of the instructions card (z-index above it: her legs are never hidden if the card is placed over her); false = behind it. The card is placed clear of her now (x 151-775, she runs at about x 840-1020), so it makes no difference
        smooth: true            // the cabinet slides at the screen's own refresh rate (false = the cutscene's 24 frames a second)
      },
      glowFadeMs: 700           // the sign-off's glowing words (LOVE, TO, DEATH, in the title's small LOVE TO lettering) fade in word for word as "Your Love To Death." is spoken; this is each one's fade
    },
    /* the end credits (credits.js): they appear above her as she runs, on the song's keyboard melody. Josiah's pick of the three auditions: the build (everything ends up on screen together).
       To watch them on their own: the CREDITS button, or #credits on the address. */
    credits: {
      enabled: true,
      cueSec: 53.5,           // seconds into the song under the instructions (assets/audio/finale-instructions-song.mp3) where the melody comes in: measured, the first new layer after the kick (21.5 s) is at 53.5 s; adjust with the CREDITS view
      area: { cx: 982, top: 158, bottom: 336, width: 576 },  // stage px: inside the picture (it starts at y 152; the black above it stays empty), right of the letter, above her head (it tops out at about y 345)
      boardGapPx: 10,         // between the title row and the two columns (art + music left, cast right)
      byGapPx: 8,             // between the columns and the centred 'Written and created...' line
      holdSec: 45,            // the idle reset waits until this long after everything has arrived
      // The layout (Josiah's pick, B): "THE END" rises and shrinks with the handwriting under it, and in the same movement the girl shrinks and glides to girl {k size, x, y: where her feet go};
      // the credits sit between the title and her. All stage px. cx = the column everything is centred on; endTop = top of THE END's letters; boardTop/boardW = the two credit columns.
      // (look: null = the first layout, one title row with everything above her head. The other two auditions, A and C, are in git: commit 15cf976.)
      look: 'B',
      looks: {
        B: { name: 'Girl at the bottom', cx: 992, endTop: 188, endScale: .96, lineScale: .735, boardTop: 340, boardW: 520, byGap: 16, font: 17, girl: { k: .74, x: 1002, y: 826 } }
      },
      lastLine: '...or perhaps just the beginning?',         // after the blue "THE END"
      art: ['Game art by', 'Gabo Duran'],
      music: ['Music composed by', 'Nancy Wilson', 'borrowed from the Vanilla Sky soundtrack'],
      castHead: 'Cast:',
      cast: [['Covert Maddie', 'D Casellian'], ['Security guard', 'Nicolas Greco'], ['Officer #1', 'Nicolas Greco'], ['Officer #2', 'Travis Carey']],
      by: ['Written and created for his lover by', 'Josiah Walker']
    },
    nightMusicFadeMs: 2700,     // clicking the arcade door: the city night music fades out over this long from the click (the ending song's cue comes in later, when the screen has warped to black)
    droneFadeInMs: 1800, droneFadeOutMs: 1600, songFadeInMs: 20, songDuckDb: 0, songDuckMs: 700, songUnduckMs: 3000,   // songDuckDb: 0 = the ending song plays steadily under the letter (Josiah did not want it to duck); a negative number (e.g. -6) dips it that many dB while the letter is read and brings it back over songUnduckMs,   // the drone fades in as the screen fades to black (its file is the original cut from 13 s, where it swells, to 73 s); at "Madelaine." it fades out (the ending song, which came in songDelayMs after the click, plays on). The song starts with a hit, so it has no fade-in to speak of (20 ms)
    // the ending text fades in sentence by sentence over the picture and builds into a paragraph (see #finale-text in style.css)
    textFadeMs: 1600,           // each sentence's fade-in
    readMinMs: 1900, readBaseMs: 500, readPerCharMs: 38,    // time before the next sentence starts: at least readMinMs, else readBaseMs + readPerCharMs per letter
    countFrom: 5, countStepMs: 1000,                         // "This game will self destruct in" ... 5, 4, 3, 2, 1 centred below it, one number a second
    afterCountMs: 700, kidFadeMs: 1200,                      // a beat after "1", then "Just kidding." replaces the last sentence
    kidHoldMs: 2000, kidOutMs: 1200,                         // "Just kidding." stays 2 s, then fades out; the paragraph stays on the (unchanged, pink) picture
    endClickDelayMs: 2500, endFadeMs: 1500                   // then the screen holds; a click (after this delay) fades back to the title, as does the idle reset
  },

  /* ---- rain: live drops drawn in 3D depth on a canvas (tuned in the Rain tuner; values are 1280x720 stage px) ----
     cam.hy/cx = horizon and vanishing point; drops.*Near/*Far = size at the closest and the furthest rain;
     splash.yFar/yNear + rFar/rNear = ripple radius at two pavement rows (perspective fills in between);
     splash.zone = polygon where ripples may appear; splash.avoid = silhouettes of things standing in the street (hydrant, green box, police car, officers) that ripples keep off. Lower drops.count if the Pi struggles. */
  rain: {"cam":{"cx":440,"f":900,"h":1.6,"hy":435},"drops":{"aFar":0.26,"aNear":0.48,"bias":0.8,"count":390,"lFar":5,"lNear":165,"maxLen":60,"speed":1.72,"tail":0.09,"wFar":0.8,"wNear":2.2,"wind":3,"zFar":90,"zMax":67,"zMin":5,"zNear":5},"light":{"strength":0.34},"splash":{"alpha":0.34,"bias":0.95,"dur":0.4,"flat":0.19,"rFar":7,"rNear":21,"rate":26,"yFar":459,"yNear":690,"zone":[[300,470],[760,470],[1240,570],[1280,640],[1280,720],[300,720],[285,560]],"avoid":[[[279,519],[292,522],[306,536],[314,557],[314,580],[324,584],[318,596],[307,606],[306,640],[306,680],[308,720],[221,720],[220,691],[199,686],[196,660],[212,644],[232,640],[239,607],[230,599],[228,586],[236,580],[255,556],[268,533]],[[774,428],[821,428],[824,512],[776,514]],[[621,524],[611,529],[606,538],[606,544],[609,552],[614,557],[628,559],[639,552],[641,538],[636,528]],[[363,475],[387,483],[411,485],[410,489],[401,491],[404,519],[408,532],[412,534],[455,533],[462,539],[475,560],[486,571],[494,575],[511,574],[520,566],[523,558],[522,535],[525,529],[531,525],[535,525],[539,529],[538,550],[543,560],[556,570],[577,572],[590,565],[603,544],[603,525],[607,520],[661,508],[661,502],[655,492],[664,487],[674,474],[715,469],[728,471],[739,462],[739,454],[366,453],[363,463]],[[867,468],[871,481],[871,499],[876,511],[873,524],[890,524],[892,509],[890,472],[887,468]],[[844,468],[844,499],[847,505],[846,511],[836,517],[836,524],[863,524],[864,468]],[[1158,528],[1158,565],[1196,567],[1200,565],[1199,556],[1187,552],[1182,546],[1183,528]],[[1096,528],[1093,536],[1091,561],[1103,570],[1121,569],[1121,560],[1114,552],[1122,528]]]}},
  /* ---- night street lights (live glow over the art): street lamps, the police car's headlamps / brake light / light bar / exhaust, the arcade neon ----
     gain = overall glow strength (0.5 is what was picked on the lighting test page; 1 is full); groups switch each set on or off. The car's lights fade in with the car. */
  nightLights: {
    enabled: true,
    gain: 0.5,
    groups: { lamps: true, car: true, brake: true, exhaust: true, bar: true, arcade: true, flash: true }
  },

  /* ---- rain on the cop car close-ups (polygons are 1280x720 stage px, estimated from the art; edit freely) ---- */
  carRain: {
    ext: {
      depth: {cx:640,hy:360,f:900,count:300,zMin:3,zMax:42,bias:1.1,speed:1.5,wind:2,zNear:3,zFar:42,zCar:9,wNear:3.4,wFar:.7,lNear:190,lFar:5,aNear:.4,aFar:.22,maxLen:150},
      open: [[0,0],[1280,0],[1280,14],[960,72],[565,126],[480,190],[330,330],[190,430],[0,410]],     // open air behind the car (far rain only shows here)
      roof: [[565,126],[960,72],[1280,14],[1280,60],[955,100],[590,155]],
      glass: [
        {poly:[[590,155],[915,108],[812,440],[447,440]],beads:14},                                   // front door window
        {poly:[[950,96],[1280,52],[1280,425],[872,436]],beads:12}                                    // rear door window
      ],
      body: [[185,446],[1280,432],[1280,720],[65,720]], bodyBeads:9,
      hitRate: 36, hitLife: .26,
      glassBead: {rMin:2,rMax:5.5,vMin:45,vMax:190,stop:.7,wobble:1,trail:22,trailAlpha:.22,fill:.12,edge:.5,shine:.75},
      bodyBead:  {rMin:1.8,rMax:4,vMin:25,vMax:90,stop:.9,wobble:.6,trail:14,trailAlpha:.16,fill:.1,edge:.4,shine:.65}
    },
    ground: {                                              // night pebbles close-up
      count:70, slope:.55, lenMin:60, lenMax:170, spMin:1500, spMax:2300, aMin:.25, aMax:.6, wMin:1.4, wMax:2.8,
      hitRate:34, yMin:140, rMin:10, rMax:34, flat:.3, life:.5, alpha:.5,
      // no splashes on the pebbles or on the scrap of paper: a splash will not start inside these outlines (1280x720 stage px). Each is the object's silhouette grown by a splash's reach
      // (about 27 px sideways, 14 up and down), made from the pebbles layer's alpha and from the scrap's corners. The pebbles' outlines only count while the pebbles are still on the ground.
      avoidRocks: [[[376,521],[390,544],[405,555],[447,575],[471,576],[496,569],[532,552],[545,540],[547,533],[560,529],[567,522],[572,499],[562,490],[534,482],[467,479],[447,474],[401,478],[392,485]],[[441,409],[443,428],[456,441],[492,452],[528,454],[544,451],[545,468],[553,476],[571,484],[601,485],[647,478],[668,471],[677,485],[691,491],[706,505],[724,511],[706,527],[700,553],[726,580],[750,586],[783,583],[806,575],[812,569],[822,544],[822,533],[811,522],[789,513],[767,514],[754,507],[785,495],[817,466],[837,475],[877,472],[925,453],[935,445],[949,424],[948,416],[931,404],[842,395],[825,398],[808,410],[804,421],[804,440],[766,433],[721,431],[679,441],[664,434],[602,430],[607,418],[591,404],[554,388],[506,380],[462,387]],[[628,400],[631,410],[642,423],[657,428],[682,428],[728,421],[770,401],[778,392],[779,384],[768,362],[757,354],[702,344],[679,344],[645,359],[631,379]]],
      avoidPaper: [[[1140,609],[1131,602],[1111,599],[999,613],[984,618],[976,632],[962,709],[974,717],[993,719],[1108,708],[1125,703],[1132,691]]]
    },
    int: {
      windows: [
        {poly:[[0,0],[655,0],[662,38],[545,212],[0,214]],beads:26},                                  // windshield
        {poly:[[705,48],[1005,0],[935,226],[664,252]],beads:16},                                     // side window
        {poly:[[1105,0],[1280,0],[1280,188],[1055,190]],beads:9}                                     // rear window
      ],
      bead: {rMin:2.2,rMax:6.5,vMin:50,vMax:230,stop:.6,wobble:1.2,trail:34,trailAlpha:.25,fill:.1,edge:.55,shine:.8}
    }
  },

  /* ---- water on the patrol car glass and paint (the drops themselves; the surfaces and flow come from assets/carrain.js + masks, tools/carrain/analyze.py) ----
     Sizes are real: the door window is about 530 px per metre, so a 4 mm bead is about 2 px across. rBead/rRun are RADII in px. */
  carWater: {
    ext: {
      beads:  { glass: 90, bodyU: 36, bodyL: 56, pillar: 8, roof: 14 },      // standing beads on each surface
      spawn:  { glass: 0.9, bodyU: 0.35, bodyL: 0.5, pillar: 0.25, roof: 0.5 },   // new running drops per second
      runnersMax: 20, rBead: [0.8, 1.8], rRun: [1.5, 2.4], bigRun: 0.07, bigR: [2.8, 3.5],
      speed: [24, 110], life: [10, 24], trail: 80, primed: 0.05
    },
    int: {
      beads:  { glass: 150 },
      spawn:  { glass: 2.2 },
      runnersMax: 14, rBead: [0.8, 1.8], rRun: [1.5, 2.4], bigRun: 0.07, bigR: [2.8, 3.5],
      speed: [24, 105], life: [10, 24], trail: 80, primed: 0.05
    }
  },

  /* ---- volumes (0..1) ---- */
  volumes: {
    // THE MIX LIVES IN THE FILES (tools/audio/mix.py builds assets/ from audio-originals/; targets are in its TABLE). iPhones and iPads ignore a page's volume setting, so levels set here
    // would not exist there: every sound is baked at the level it should be heard, and these are 1.0 = "as the file is". Treat a number below as a trim on top of the mix, not the mix.
    // Hierarchy as baked (integrated LUFS): voice-over -21 | title song -24, boombox -24.7 at full | night music -27, drone -27, ending song -24.5 (steady) | beds -33..-39 | cues as before.
    master: 0.9,                // (unused: the synthesized placeholder cues were removed)
    boombox: 0.8,               // starting volume of the hardware-store boombox (player can change with the tuner); the tracks are baked at -24.7 LUFS for full volume, so 0.8 is about -26.7
    sfx: 1.0,                   // one-shot sound effects (door, grabber)
    nightMusic: 1.0,            // the night music cue (assets/audio/night-music.mp3, baked at -27 LUFS)
    powerStinger: 1.0,          // the stinger after the fuse box switch (baked at the 0.7 it used to be played at, with upper harmonics so it still reads on a phone)
    nightRain: 1.0,             // the night rain bed (baked at the old 0.40)
    nightRainClose: 1.0,        // extra hard-drip rain on the night pebbles close-up (baked at the old 0.25)
    carRainExt: 1.0,            // rain on the patrol car, outside (baked at the old 0.4225)
    carRainInt: 1.0,            // inside the patrol car: the only rain heard (baked at the old 0.245)
    nightCity: 1.0,             // the city ambience quietly under the rain (assets/audio/night-city.mp3: the day ambience baked at the old 0.18)
    titleMusic: 1.0,            // the title menu song (assets/audio/title-music.mp3, baked at -24 LUFS)
    titleTubes: 0,              // the tube-light recording on the title screen: OFF (0). Was 1.0 (its hum is very quiet in the file); set back to 1.0 to hear it. The night music (titleMusic) still plays.
    finaleMusic: 0.30,
    arcadeDrone: 1.0,           // the drone under her thoughts in the black (baked at -27 LUFS, with upper harmonics)
    arcadeThoughts: 1.0,        // her thoughts at the arcade door (assets/audio/ending-thoughts.mp3, baked to the level of the other lines)
    endLetterVO: 1.0,           // the letter's voice-over (assets/audio/end-letter.mp3): lifted ~2 dB to -21 LUFS (NOT compressed: that raised the hiss), peaks -2 dBTP. It is the loudest thing in the game
    finaleSong: 1.0,            // the ending song (baked at -24.5 LUFS); it plays steadily (finale.songDuckDb 0)
    finaleSong2: 1.0,           // the song under the instructions (baked at -14 LUFS (was -20, then -17, then Josiah asked for louder again): the payoff, well above the ending song)
    siren: 0.16,
    dayAmbience: 1.0,           // the day city ambience loop under the outdoor day scenes (baked at the old 0.35)
    dayTrafficRatio: 1.0,       // the traffic loop layered on top (baked at the old 0.35 x 0.8)
    cues: 1.0                   // multiplier for the short sound cues (keys, rocks, car door, unlock...)
  },

  /* ---- recorded dialogue (assets/vo.js; tools/audio/cut_vo.py cuts a take file into one clip per line). A line with a clip plays it as its text appears, and the text stays up for the clip (+ tailMs). enabled:false = text only again. */
  vo: { enabled: true, volume: 1.0, tailMs: 250, joinLeadMs: 0, joinKeepMs: 500, joinShrink: .5 },     // joinKeepMs / joinShrink: the actor's own pause between two joined lines (vo.js joinNext) is kept up to joinKeepMs; what is longer is cut to joinShrink of the excess (1 = as recorded). joinLeadMs: lines that run on into the next one (vo.js joinNext) start the next clip this many ms early, to cover the browser's delay in starting a sound (measured: see tools/vo/measure_joins.py)

  ambienceFadeMs: 800,          // fade in/out of the day ambience when you walk in/out of the store
  cueGain: {                    // per-sound trim on top of volumes.cues (0..1)
    fuseSwitchOn: 1, fuseSwitchOff: 1, powerOn: 1,   // (the 0.8s are baked into the files now)
    womanCrying: 1              // (baked: about 9 dB under the clip's full level, soft)
  },

  /* ---- real sound design goes here ----
     Put files in assets/audio/ and set the path; any cue left null is silent (there are no synthesized placeholder sounds).
     loop cues (nightMusic, finaleMusic) loop; the rest play once. */
  audioFiles: {   // (every file ends ?mix=2: the sounds were re-mixed under the same names, and the tag makes a browser that cached the old ones fetch the new; bump it when a file changes)
    nightMusic: 'assets/audio/night-music.mp3?mix=2',        // the night music cue (loops)
    titleMusic: 'assets/audio/title-music.mp3?mix=2',        // the title menu song (loops while the title is up; fades out when the game starts). Josiah's "Title menu song.mp3", trimmed of its 5 s of silent tail
    nightRain: 'assets/audio/night-rain.mp3?mix=2',          // night rain bed
    nightRainClose: 'assets/audio/rain-close.mp3?mix=2',     // close hard drips, layered on in the night pebbles close-up
    carRainExt: 'assets/audio/car-rain-exterior.mp3?mix=2',  // rain on the patrol car (outside), layered over the night bed
    carRainInt: 'assets/audio/car-rain-interior.mp3?mix=2',  // rain heard from inside the patrol car (replaces the city + street rain)
    nightCity: 'assets/audio/night-city.mp3?mix=2',          // city ambience under the rain (the day ambience baked quieter); the rain + city layers restart together at the shorter one
    finaleMusic: null,
    siren: 'assets/audio/siren.wav?mix=2',                   // the siren (the 3rd siren moment of the supplied recording)
    carPullUp: 'assets/audio/car-pull-up.wav?mix=2',         // the police car pulling up
    carDoor: 'assets/audio/car-door.wav?mix=2',              // the car door opening, then closing
    copSteps: 'assets/audio/cop-footsteps.wav?mix=2',        // the cop walking to the arcade door
    serviceBell: 'assets/audio/service-bell.wav?mix=2',      // tapping the service bell in the hardware store (first ring of the recording)
    tapeApplied: 'assets/audio/tape-applied.mp3?mix=2',      // the yellow tape fading in across the door
    carLocked: 'assets/audio/car-locked.wav?mix=2',          // trying the locked patrol car door (first third of the recording)
    fuseHatch: 'assets/audio/fuse-hatch.mp3?mix=2',          // opening the fuse box hatch
    fuseSwitchOn: 'assets/audio/fuse-switch-on.wav?mix=2',   // flipping the switch with the fuse in
    fuseSwitchOff: 'assets/audio/fuse-switch-off.wav?mix=2', // trying the switch with no power
    walk: 'assets/audio/walking.mp3?mix=2',                  // the long walking recording; walkClips picks the steps
    scoopRocks: 'assets/audio/scoop-rocks.mp3?mix=2',        // scooping up the pebbles
    dayAmbience: 'assets/audio/day-ambience.mp3?mix=2',      // loops under the outdoor day scenes (stops at night)
    dayTraffic: 'assets/audio/day-traffic.mp3?mix=2',        // heavy city traffic, layered on the ambience (seamless 80 s loop)
    keys: 'assets/audio/keys-fall.wav?mix=2',                // the keys falling (second moment of the supplied recording)
    keysPickup: 'assets/audio/keys-pickup.mp3?mix=2',        // picking the keys up off the ground
    throwRocks: 'assets/audio/pebbles-hit-trashcans.wav?mix=2',   // pebbles hitting the trash cans
    catScream: 'assets/audio/cat-scream.wav?mix=2',               // the cat that screams when the rocks hit the trash cans (supplied clip, lifted ~14 dB: it was much quieter than the clatter)
    unlock: 'assets/audio/car-unlock.wav?mix=2',             // the keys turning in the patrol car door (first sound of the recording)
    carDoorOpen: 'assets/audio/car-door-open.wav?mix=2',     // opening the patrol car door to get in
    carDoorClose: 'assets/audio/car-door-close.wav?mix=2',   // closing it again when you get out
    // (the title's tube-light sound is embedded in assets/title-audio.js: an intro and a gapless hum loop cut from the supplied recording)
    powerStinger: 'assets/audio/power-stinger.mp3?mix=2',    // the stinger that starts with the buzz when the fuse box switch is flipped (Epidemic Sound "Designed, Stinger, Impact, Sub Hit")
    arcadeTransition: 'assets/audio/arcade-drone.mp3?mix=2', // the morphing drone (Epidemic Sound "Designed, Drone, Abstract, Morphing, Evolving") that comes in as the screen fades to black going into the arcade; its file is the original cut from 13 s (where it swells) to 73 s
    arcadeThoughts: 'assets/audio/ending-thoughts.mp3?mix=1',   // her thoughts at the arcade door, one recording (Josiah's "ending v2 audio.wav", 34 s, pauses as edited); timing: finale.thoughts
    endLetterVO: 'assets/audio/end-letter.mp3?mix=2',        // the voice-over reading the letter (Josiah's "end letter v3.wav", mono, +8 dB). Word timing: assets/letter.js (tools/letter/align_letter.py, make_letter_a.py)
    finaleSong: 'assets/audio/ending-song.mp3?mix=2',
    finaleSong2: 'assets/audio/finale-instructions-song.mp3?mix=3',   // the song the instructions arrive on (Epidemic Sound "We Lift This - Imprismed"), crossfaded in after the letter; its first drop is at finale.letter.hitSec        // the ending song (Josiah's "ending song.mp3", cut to start where its sound starts, 13.2 s in): comes in finale.songDelayMs after the click on the arcade door and plays on through the ending. (It replaced "Mi Amor, Mi Amor!", which was cued at "Madelaine.")
    womanCrying: 'assets/audio/woman-crying.mp3?mix=2',      // the woman crying when you click the officer comforting her (Epidemic Sound "Voices, Crying, Female 04"), played softly
    letterOpen: 'assets/audio/letter-open.mp3?mix=3',        // the letter unfolding on the arcade, the moment the paper starts to fade in (Epidemic Sound "Paper, Handle, Paper Sheet, Thick, Fold 01", 2.9 s; baked 60% quieter on 2026-11-24 in tools/audio/mix.py: gain .40, -34.8 LUFS)
    powerOn: 'assets/audio/power-buzz.mp3?mix=2',            // flipping the fuse box switch: the neon buzz swells and fades while the screen fades to black (2.25 s)
    toggle: null,
    wineBottle: 'assets/audio/wine-bottle-pickup.wav?mix=2',  // pulling the wine bottle out of the trash (first second of the recording)
    fusePickup: 'assets/audio/fuse-pickup.mp3?mix=2',         // picking the fuse up from where the bottle was
    uniform: 'assets/audio/uniform-grab.wav?mix=2'            // grabbing the police uniform
  }
};
