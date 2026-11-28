/* Love to Death - "she turns and runs" (v7)
   Plain JavaScript, no dependencies, no network: plays the cutscene on a 1280x720 canvas from the
   image layers in this folder.

     const anim = await RunAnimation.load('assets/run_animation/');  // preloads and decodes every image
     anim.drawStill(canvas);                 // the scene before she moves (her recolored illustration)
     const run = anim.play(canvas, {
       onIntroEnd() {},                      // 2.0 s in: she is at full speed and the cabinet has left the frame
       onLoop(count) {}                      // after each 0.75 s run cycle; call run.stop() when the scene should end
     });
     run.stop();                             // stop drawing
     anim.release();                         // drop the images when the scene is over

   Timing comes from the clock, not from counting refreshes, so it runs at the same speed on any monitor.
   Her drawings change 8 times a second (anime "on threes"). With smooth: true (the default) the cabinet
   slides at the monitor's own refresh rate, which removes the stutter a 24 fps slide shows on a 60 or 75 Hz
   screen. smooth: false reproduces the 24 fps video frame for frame. */
(function (global) {
  'use strict';

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () {
        if (im.decode) { im.decode().then(function () { resolve(im); }, function () { resolve(im); }); } else { resolve(im); }
      };
      im.onerror = function () { reject(new Error('run animation: missing image ' + url)); };
      im.src = url;
    });
  }

  function uniq(list) {
    var seen = {}, out = [];
    list.forEach(function (n) { if (n && !seen[n]) { seen[n] = true; out.push(n); } });
    return out;
  }

  function Anim(man, img) {
    this.manifest = man;
    this.images = img;
    this.fps = man.fps;
    this.introFrames = man.intro.frames;
    this.loopFrames = man.loop.frames;
    this.introSeconds = man.intro.frames / man.fps;
    this.loopSeconds = man.loop.frames / man.fps;
    this.still = img.still;
  }

  Anim.prototype._prepare = function (canvas) {
    var size = this.manifest.size;
    if (canvas.width !== size[0] || canvas.height !== size[1]) { canvas.width = size[0]; canvas.height = size[1]; }
    return canvas.getContext('2d', { alpha: false });
  };

  Anim.prototype.drawStill = function (canvas) {
    var ctx = this._prepare(canvas);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.images.still, 0, 0);
  };

  /* frame: whole frames since the start (it runs on from the intro into the loop).
     part: 0..1 of the way to the next frame, used only to place the cabinet between frames. */
  Anim.prototype.drawFrame = function (ctx, frame, part) {
    var man = this.manifest, img = this.images;
    var inIntro = frame < man.intro.frames;
    var clip = inIntro ? man.intro : man.loop;
    var f = inIntro ? frame : (frame - man.intro.frames) % man.loop.frames;
    var d = Math.floor(f / man.hold_frames);
    part = part || 0;
    ctx.globalAlpha = 1;
    ctx.drawImage(img.background, 0, 0);
    var op = clip.floor_opacity[f];
    if (op > 0) {
      ctx.globalAlpha = op;
      ctx.drawImage(img.floor[clip.floor_index[f]], man.floor_xy[0], man.floor_xy[1]);
      ctx.globalAlpha = 1;
    }
    if (inIntro) {
      var s = clip.arcade_shift_left_px, a = s[f];
      if (part > 0) {
        var b = f + 1 < s.length ? s[f + 1] : a + (a - s[f - 1]);
        a = a + (b - a) * part;
      }
      var x = man.arcade_xy[0] - a;
      if (x + img.arcade.width > 0) { ctx.drawImage(img.arcade, x, man.arcade_xy[1]); }
    }
    var sh = clip.shadow_per_drawing[d];
    if (sh) { ctx.drawImage(img.shadows[sh], man.shadow_xy[0], man.shadow_xy[1]); }
    ctx.drawImage(img.sprites[clip.sprite_per_drawing[d]], man.sprite_xy[0], man.sprite_xy[1]);
  };

  Anim.prototype.play = function (canvas, options) {
    options = options || {};
    var self = this, ctx = this._prepare(canvas);
    var smooth = options.smooth !== false;
    var raf = global.requestAnimationFrame.bind(global), caf = global.cancelAnimationFrame.bind(global);
    var start = null, last = -1, loops = 0, introDone = false, running = true, handle = 0;
    function tick(now) {
      if (!running) { return; }
      if (start === null) { start = now; }
      var t = (now - start) * self.fps / 1000;
      var frame = Math.floor(t + 1e-6);
      var inIntro = frame < self.introFrames;
      if (frame !== last || (smooth && inIntro)) {
        self.drawFrame(ctx, frame, smooth && inIntro ? t - frame : 0);
        last = frame;
      }
      if (!inIntro) {
        if (!introDone) { introDone = true; if (options.onIntroEnd) { options.onIntroEnd(); } }
        var n = Math.floor((frame - self.introFrames) / self.loopFrames);
        while (running && loops < n) { loops += 1; if (options.onLoop) { options.onLoop(loops); } }
      }
      if (running) { handle = raf(tick); }
    }
    handle = raf(tick);
    return { stop: function () { running = false; caf(handle); } };
  };

  Anim.prototype.release = function () {
    this.images = null;
    this.still = null;
  };

  var RunAnimation = {
    load: function (base, manifest) {
      base = base || '';
      if (base && base.charAt(base.length - 1) !== '/') { base += '/'; }
      var getManifest = manifest ? Promise.resolve(manifest)
        : global.RUN_ANIMATION_MANIFEST ? Promise.resolve(global.RUN_ANIMATION_MANIFEST)
        : fetch(base + 'manifest.json').then(function (r) { return r.json(); });
      return getManifest.then(function (man) {
        var sprites = uniq(man.intro.sprite_per_drawing.concat(man.loop.sprite_per_drawing));
        var shadows = uniq(man.intro.shadow_per_drawing.concat(man.loop.shadow_per_drawing));
        var floorCount = 1 + Math.max.apply(null, man.intro.floor_index.concat(man.loop.floor_index));
        var img = { sprites: {}, shadows: {}, floor: [] }, jobs = [];
        jobs.push(loadImage(base + 'layers/background_empty.webp').then(function (im) { img.background = im; }));
        jobs.push(loadImage(base + 'layers/arcade.webp').then(function (im) { img.arcade = im; }));
        jobs.push(loadImage(base + man.still).then(function (im) { img.still = im; }));
        sprites.forEach(function (n) { jobs.push(loadImage(base + 'sprites/' + n + '.webp').then(function (im) { img.sprites[n] = im; })); });
        shadows.forEach(function (n) { jobs.push(loadImage(base + 'shadows/' + n + '.webp').then(function (im) { img.shadows[n] = im; })); });
        for (var j = 0; j < floorCount; j++) {
          (function (k) {
            jobs.push(loadImage(base + 'floor/floor_' + (k < 10 ? '0' : '') + k + '.webp').then(function (im) { img.floor[k] = im; }));
          })(j);
        }
        return Promise.all(jobs).then(function () { return new Anim(man, img); });
      });
    }
  };

  global.RunAnimation = RunAnimation;
})(typeof window !== 'undefined' ? window : this);
