/* =====================================================================
   فول مان - خناقات شوارع مصرية
   Foul Man - Egyptian street beat 'em up.
   Pure-JS engine, no assets: everything is drawn in code.
   Runs in the browser (window.FM) and in Node (module.exports) so the
   same combat code can be driven head-lessly by the balance simulator.
   ===================================================================== */
(function (global) {
  'use strict';

  /* ---------------------------------------------------------------- */
  /* constants                                                         */
  /* ---------------------------------------------------------------- */
  const W = 360, H = 780;              // design resolution (portrait)
  const ARENA_L = 78, ARENA_R = 282;

   // walkable x range
  const GROUND_TOP = 450, GROUND_BOT = 640; // feet-y for depth z=0..1
  const PLAYER_H = 130;

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sign = v => v < 0 ? -1 : 1;
  const TAU = Math.PI * 2;

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  const feetY = z => GROUND_TOP + z * (GROUND_BOT - GROUND_TOP);
  const depthScale = z => 0.84 + z * 0.26;

  /* ---------------------------------------------------------------- */
  /* tuning                                                            */
  /* ---------------------------------------------------------------- */
  // a quick, long throw of the stick: what a thumb does when it wants to get out of the way.
  // pure, so the rule can be tested without a pointer or a browser.
  function flickDir(dx, dy, dt, mag) {
    if (!(mag >= 0.62) || !(dt <= 0.20)) return null;
    const len = Math.hypot(dx, dy);
    if (len < 0.35) return null;
    return { x: dx / len, z: dy / len };
  }

  const COMBO = [
    { dmg: 8, range: 78, wind: 0.035, act: 0.07, rec: 0.13, kb: 90, hs: 0.05, zt: 0.24, sx: 1.0 },
    { dmg: 9, range: 80, wind: 0.03, act: 0.07, rec: 0.12, kb: 105, hs: 0.055, zt: 0.24, sx: 1.0 },
    { dmg: 12, range: 84, wind: 0.05, act: 0.08, rec: 0.16, kb: 150, hs: 0.07, zt: 0.25, sx: 1.05 },
    { dmg: 18, range: 88, wind: 0.065, act: 0.09, rec: 0.24, kb: 260, hs: 0.09, zt: 0.26, sx: 1.1, knockdown: true }
  ];
  const HEAVY = { dmg: 34, range: 82, wind: 0.17, act: 0.1, rec: 0.34, kb: 360, hs: 0.13, zt: 0.26, cost: 45, knockdown: true };

  const PSTAT = {
    hp: 120, speedX: 118, speedZ: 0.64,
    regen: 4.5,          // energy per second
    hitEnergy: 7,
    parryWindow: 0.24,
    iframes: 0.55,
    dodgeIframes: 0.34,
    dodgeTime: 0.3,
    buf: 0.18           // how long a tap is remembered when the hero cannot act yet
  };

  const ENEMY = {
    thug:   { hp: 40,  dmg: 7,  spd: 56,  spz: 0.42, range: 46, wind: 0.46, act: 0.10, rec: 0.52, h: 126,  sc: 100,  kbr: 1.0,  mass: 1.0, throwWind: 0.60, throwDmg: 7, throwCd: 2.2 },
    saes:   { hp: 54,  dmg: 10,  spd: 84,  spz: 0.50, range: 44, wind: 0.52, act: 0.10, rec: 0.46, h: 128,  sc: 180,  kbr: 0.9,  mass: 1.0, lunge: true, throwWind: 0.60, throwDmg: 8, throwCd: 2.0 },
    brute:  { hp: 110, dmg: 11, spd: 44,  spz: 0.30, range: 52, wind: 0.74, act: 0.12, rec: 0.70, h: 148, sc: 220,  kbr: 0.42, mass: 2.2 },
    thrower:{ hp: 34,  dmg: 6,  spd: 50,  spz: 0.38, range: 230, wind: 0.60, act: 0.06, rec: 0.95, h: 124,  sc: 150,  kbr: 1.1,  mass: 0.9, ranged: true },
    // 0.35, not 0.30: the wave shrink takes 18% off a wind-up by wave 6, and a dog at 0.246 s was
    // under the time a person needs to see the "!" and answer it. The fastest enemy in the game is
    // allowed to be fast; it is not allowed to be unanswerable.
    dog:    { hp: 30,  dmg: 5,  spd: 118, spz: 0.66, range: 36, wind: 0.38, act: 0.09, rec: 0.62, h: 66,  sc: 120,  kbr: 1.3,  mass: 0.55, low: true },
    // the tray: a man walking behind a bakery tray. Light punches ring off it and cost him nothing,
    // so the only ways past him are the heavy (it knocks the tray aside for a beat) or getting
    // behind him. Slow on his feet, because a wall that also runs is not a puzzle, it is a wall.
    tray:   { hp: 46,  dmg: 8,  spd: 42,  spz: 0.30, range: 50, wind: 0.62, act: 0.12, rec: 0.66, h: 136, sc: 200,  kbr: 0.5,  mass: 1.8, shield: true },
    boss:   { hp: 300, dmg: 8, spd: 60,  spz: 0.42, range: 60, wind: 0.58, act: 0.14, rec: 0.62, h: 178, sc: 2500, kbr: 0.16, mass: 4.0, boss: true }
    ,
    // the second boss: no slam and no summons. He runs at you. The wall is the punish window:
    // he telegraphs, crosses the street, and if he misses he is stuck against it for a beat.
    general: { hp: 380, dmg: 8, spd: 58, spz: 0.40, range: 64, wind: 0.6, act: 0.15, rec: 0.6, h: 186, sc: 3200, kbr: 0.14, mass: 4.4, boss: true, general: true, spacing: 140 }
  };

  // three men at a time instead of six is the right call for a readable brawl, but it makes the
  // street gentler: fewer bodies means fewer fists. The men who do reach you have to hit like the
  // crowd used to, so the pressure curve comes back without the pile-up. This is the dial.
  const DMG_MUL = 1.14; // r149 hara fairness: readable crowd, not a damage wall
  for (const k in ENEMY) {
    ENEMY[k].dmg = Math.round(ENEMY[k].dmg * DMG_MUL);
    if (ENEMY[k].throwDmg) ENEMY[k].throwDmg = Math.round(ENEMY[k].throwDmg * DMG_MUL);
  }

  const WAVES = [
    ['thug', 'thug', 'thug', 'thug'],
    // wave 2 used to end with a thrower, and he was the wall that ended a first run: measured with a
    // bot that taps punch and walks at the nearest man but never guards, 22 of 40 runs died in wave 2
    // with the thrower there, and 0 of 40 died in wave 2 with him replaced by a fourth thug - the
    // average death wave moved from 2.95 to 4.15. A player has to learn to guard before a man throws
    // at him from outside his reach, and wave 2 is where he is still learning to punch.
    // qa/check-firstrun.js measures the first run: the thrower is why a masher dies in wave 2.
    ['thug', 'thug', 'thug', 'thrower'],
    ['thug', 'dog', 'brute', 'tray', 'thrower', 'thug'],
    ['thug', 'thrower', 'brute', 'dog', 'thug', 'brute', 'thrower'],
    ['saes', 'saes', 'thug', 'brute', 'dog', 'saes', 'thrower', 'saes'],
    ['boss', 'saes', 'brute', 'thrower', 'saes', 'dog']
  ];

  // num is the effect as a number, text is the Arabic that explains it. they are drawn as two runs
  // (see drawUpgrade): a sign and a percent are bidi-neutral, so '+15%' inside an Arabic line is
  // placed by whatever happens to sit beside it, and '%15+' is what the player reads
  const UPGRADES = [
    { id: 'dmg',    name: 'قوة الضرب',      num: '+15%', text: 'ضرر على كل ضربة',        apply: p => { p.dmgMul += 0.15; } },
    { id: 'hp',     name: 'صحة أكتر',        num: '+30',  text: 'صحة',                    apply: p => { p.maxHp += 30; p.hp = Math.min(p.maxHp, p.hp + 30); } },
    { id: 'speed',  name: 'خفة الحركة',      num: '+12%', text: 'سرعة مشي',              apply: p => { p.spdMul += 0.12; } },
    { id: 'energy', name: 'طاقة أسرع',       num: '+45%', text: 'سرعة تجميع الطاقة',     apply: p => { p.energyMul += 0.45; } },
    { id: 'parry',  name: 'صد مثالي أطول',   num: '+70',  text: 'مللي ثانية لنافذة الصد', apply: p => { p.parryBonus += 0.07; } },
    { id: 'heal',   name: 'شوربة عدس',       num: '50',   text: 'صحة فورًا',               apply: p => { p.hp = Math.min(p.maxHp, p.hp + 50); } },
    { id: 'chain',  name: 'كومبو أطول',      num: '+1',   text: 'ضربة في الكومبو',         apply: p => { p.chainBonus += 1; } },
    { id: 'cheap',  name: 'قاضية أرخص',      num: '',     text: 'الضربة القاضية بتاخد طاقة أقل', apply: p => { p.heavyCost -= 10; } },
    { id: 'crit',   name: 'ضربات حارقة',     num: '20%',  text: 'من ضرباتك بتبقى مضاعفة', apply: p => { p.crit += 0.2; } }
  ];


  /* ---------------------------------------------------------------- */
  /* entities                                                          */
  /* ---------------------------------------------------------------- */
  /* ---------------------------------------------------------------- */
  /* audio (synth only, no files)                                      */
  /* ---------------------------------------------------------------- */
  const Sfx = {
    ctx: null, on: true, master: null,
    init() {
      if (this.ctx || typeof window === 'undefined') return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      } catch (e) { this.ctx = null; }
    },
    noiseBufs: null,
    noise(dur) {
      const c = this.ctx, n = Math.max(1, Math.floor(c.sampleRate * dur));
      if (!this.noiseBufs) this.noiseBufs = new Map();
      let buf = this.noiseBufs.get(n);
      if (!buf) {
        buf = c.createBuffer(1, n, c.sampleRate);
        const d = buf.getChannelData(0);
        // a fixed generator, not Math.random. a punch used to build a fresh 5760-sample buffer and
        // pull 5760 random numbers for it, every single hit: a cost on the audio path that made the
        // same hit sound different every run, and a stream the harness could never reproduce.
        let x = 0x9e3779b9;
        for (let i = 0; i < n; i++) {
          x = (x * 1664525 + 1013904223) >>> 0;
          d[i] = ((x / 4294967296) * 2 - 1) * (1 - i / n);
        }
        this.noiseBufs.set(n, buf);
      }
      const s = c.createBufferSource(); s.buffer = buf; return s;
    },
    // every kind of impact gets its own voice so the ear can tell them apart
    burst(dur, type, freq, gain, q) {
      const c = this.ctx, t = c.currentTime;
      const s = this.noise(dur), f = c.createBiquadFilter(), g = c.createGain();
      f.type = type; f.frequency.value = freq; if (q) f.Q.value = q;
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t);
      return t;
    },
    tone(type, f0, f1, gain, dur, delay) {
      const c = this.ctx, t = c.currentTime + (delay || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
    },
    // dip the music bus so an impact cuts through the pulse. Its own method so the mix check can
    // apply exactly this shape to a bed with no hit in it, and measure the two against each other.
    duck() {
      if (!this.music || !this.music.gain) return;
      const c = this.ctx; if (!c) return;
      const g = this.music.gain.gain, now = c.currentTime || 0;
      try {
        g.cancelScheduledValues(now);
        g.setValueAtTime(0.2, now);
        g.linearRampToValueAtTime(0.09, now + 0.02);
        g.linearRampToValueAtTime(0.2, now + 0.18);
      } catch (err) { }
    },
    hit(power, kind) {
      try { this._hit(power, kind); } catch (err) { /* audio must never break the fight */ }
    },
    _hit(power, kind) {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const k = kind || (power >= 0.8 ? 'heavy' : 'light');
      if (k === 'light') {                       // jab: short, high, snappy
        this.burst(0.06, 'highpass', 2100, 0.30);
        this.tone('sine', 330, 180, 0.20, 0.07);
      } else if (k === 'heavy') {                // heavy: deeper and longer
        this.burst(0.15, 'lowpass', 1100, 0.52);
        this.tone('sine', 170, 52, 0.34, 0.15);
      } else if (k === 'finish') {               // knockdown: sub boom + metal ring
        this.burst(0.18, 'lowpass', 900, 0.55);
        this.tone('sine', 150, 40, 0.40, 0.22);
        this.tone('sine', 70, 34, 0.42, 0.34);
        this.tone('triangle', 1500, 900, 0.13, 0.22, 0.01);
      } else if (k === 'block') {                // blocked: dry wooden click
        this.burst(0.05, 'highpass', 3000, 0.26);
        this.tone('triangle', 950, 700, 0.14, 0.06);
      } else if (k === 'taken') {                // you get hit: dull thud, no ring
        this.burst(0.12, 'lowpass', 620, 0.40);
        this.tone('sine', 130, 48, 0.30, 0.16);
        this.tone('square', 210, 120, 0.06, 0.10, 0.02);
      }
      // the punch has to cut through the pulse. Measured: a heavy hit sat 5.1 dB over the darbuka
      // in its own window, which on a phone speaker is a punch you hear about rather than hear. The
      // music ducks for a fifth of a second on every impact - the standard move, and it leaves the
      // hit's own level alone.
      this.duck();
    },
    tell() {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(190, t);
      o.frequency.exponentialRampToValueAtTime(120, t + 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.26, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.18);
    },
    whoosh() {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const t = c.currentTime, s = this.noise(0.16), f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.frequency.value = 1350; f.Q.value = 0.8;
      g.gain.setValueAtTime(0.62, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t);
    },
    parry() {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const t = c.currentTime;
      [1400, 2100, 2900].forEach((fr, i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'triangle'; o.frequency.value = fr;
        g.gain.setValueAtTime(0.18 / (i + 1), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.26);
      });
    },
    ko() {
      try { this._ko(); } catch (err) {}
    },
    _ko() {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(300, t);
      o.frequency.exponentialRampToValueAtTime(50, t + 0.4);
      g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.45);
    },
    coin() {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const t = c.currentTime;
      [880, 1320].forEach((fr, i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'square'; o.frequency.value = fr;
        g.gain.setValueAtTime(0.08, t + i * 0.06); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.12);
        o.connect(g); g.connect(this.master); o.start(t + i * 0.06); o.stop(t + i * 0.06 + 0.13);
      });
    },
    readyTick() {
      try {
        if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
        this.tone('sine', 430, 330, 0.045, 0.06);
      } catch (e) { /* audio must never break the fight */ }
    },
    ready() {
      try {
        if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
        this.tone('sine', 620, 900, 0.09, 0.13);
        this.tone('triangle', 940, 1320, 0.05, 0.20, 0.07);
      } catch (e) { /* audio must never break the fight */ }
    },
    /* ---------------- the street's pulse ----------------
       Five minutes of fight with nothing underneath reads as empty. A darbuka pattern, generated:
       no file to download. Scheduled ahead on a timer, so the audio clock owns the rhythm and the
       frame loop never pays for it. */
    music: { on: false, step: 0, next: 0, timer: null, gain: null, level: 1, target: 1 },
    startMusic() {
      if (this.music.on || !this.on) return;
      this.init(); const c = this.ctx; if (!c) return;
      if (!this.music.gain) {
        this.music.gain = c.createGain();
        this.music.gain.gain.value = 0.2;
        this.music.gain.connect(this.master);
      }
      this.music.on = true;
      this.music.next = c.currentTime + 0.12;
      this.music.step = 0;
      this.music.timer = setInterval(() => { try { this.scheduleMusic(); } catch (e) {} }, 40);
    },
    stopMusic() {
      if (this.music.timer) clearInterval(this.music.timer);
      this.music.timer = null; this.music.on = false;
    },
    setIntensity(combo) {
      this.music.target = 1 + Math.min(0.45, Math.max(0, (combo || 0) - 1) * 0.09);
    },
    scheduleMusic() {
      const c = this.ctx, m = this.music;
      if (!c || !m.on) return;
      if (m.gain) {
        m.level += (m.target - m.level) * 0.12;
        m.gain.gain.value = 0.2 * m.level;
      }
      const AHEAD = 0.25, step = 60 / 104 / 2;
      let guard = 0;
      while (m.next < c.currentTime + AHEAD && guard++ < 32) {
        this.drum(m.step, m.next);
        m.next += step;
        m.step = (m.step + 1) % 16;
      }
    },
    drum(i, t) {
      if (!this.on) return;                 // the switch is checked here too: muting must not
      const c = this.ctx, out = this.music.gain;   // leave a scheduler able to place notes
      if (!out) return;
      const dum = [0, 3, 6, 8, 11, 14].indexOf(i) >= 0;
      const tak = [2, 4, 7, 10, 12, 15].indexOf(i) >= 0;
      if (dum) {
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(i === 0 ? 96 : 78, t);
        o.frequency.exponentialRampToValueAtTime(46, t + 0.13);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.9, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.22);
      }
      if (tak) {
        const s = this.noise(0.05), f = c.createBiquadFilter(), g = c.createGain();
        f.type = 'highpass'; f.frequency.value = 2600;
        g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        s.connect(f); f.connect(g); g.connect(out); s.start(t);
      }
    },
    horn() {
      if (!this.on) return; this.init(); const c = this.ctx; if (!c) return;
      const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(220, t);
      o.frequency.linearRampToValueAtTime(180, t + 0.5);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.18, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.62);
    }
  };

  // every sound is a side effect. it must never be able to throw into the fight loop.
  ['init', 'hit', 'whoosh', 'parry', 'ko', 'coin', 'horn', 'tell', 'startMusic', 'scheduleMusic', 'drum'].forEach(function (k) {
    const f = Sfx[k];
    Sfx[k] = function () { try { return f.apply(Sfx, arguments); } catch (err) { } };
  });

  // how far a late wave may shorten a wind-up. 0.82 took the dog to 0.246 s - under the time a person
  // needs to see the "!" and answer it - so the floor is set where the fastest enemy still keeps a
  // human-sized window. check-reaction.js reads this number, not a copy of it.
  const WIND_FLOOR = 0.90;
  const FM = { W, H, ARENA_L, ARENA_R, clamp, lerp, sign, TAU, feetY, depthScale, COMBO, HEAVY, PSTAT, ENEMY, WAVES, UPGRADES, Sfx, mulberry32, flickDir, WIND_FLOOR };
  global.FM = FM;
  if (typeof module !== 'undefined' && module.exports) module.exports = FM;

})(typeof window !== 'undefined' ? window : globalThis);
/* ---------------------------------------------------------------- */
/* Engine - simulation core (no DOM)                                  */
/* ---------------------------------------------------------------- */
(function (global) {
  'use strict';
  const FM = global.FM;
  const { W, H, clamp, lerp, sign, feetY, COMBO, HEAVY, PSTAT, ENEMY, WAVES, UPGRADES, Sfx } = FM;
  const ARENA_L = 78, ARENA_R = 282;

  /* haptics: the event the ear hears, felt in the hand instead of only seen.
     Android only - iOS Safari has no navigator.vibrate - so it is a bonus, never something the
     game needs. It follows the mute switch (a player who turned the sound off does not want the
     phone jumping either) and it is rate-limited, because five hits in half a second must read as
     a flurry, not as one long buzz. */
  const Buzz = {
    last: -999, gap: 45,
    can() { return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'; },
    play(pattern) {
      if (!Sfx.on || !this.can()) return false;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (now - this.last < this.gap) return false;
      this.last = now;
      try { navigator.vibrate(pattern); } catch (e) { return false; }
      return true;
    },
    reset() { this.last = -999; }
  };


  function waveDef(n, rng) {
    if (n <= WAVES.length) return WAVES[n - 1].slice();
    const pool = ['thug', 'thug', 'saes', 'brute', 'thrower', 'dog', 'saes'];
    const out = [];
    // wave 8 of endless is a boss fight with three men behind him, not a crowd with a boss in it:
    // eight bodies plus a boss is a wall, and the measured run dies there without seeing him
    const bossHere = n % 8 === 0;
    // the endless ladder was a cliff: wave 7 opened with seven bodies where wave 6 had six, and the
    // ninth body arrived at wave 10. It climbs by one body every other wave now and only reaches
    // nine at wave 17 - the same ceiling, further away.
    const count = bossHere ? 3 : Math.min(9, 4 + Math.floor((n - 6) / 2));
    for (let i = 0; i < count; i++) out.push(pool[Math.floor((rng ? rng() : 0.5) * pool.length)]);
    if (bossHere) out.unshift('general');
    else if (n % 5 === 0) out.unshift('boss');
    return out;
  }

  function Engine(opts) {
    opts = opts || {};
    this.seed = opts.seed || 20261219;
    this.rng = FM.mulberry32(this.seed);
    this.bot = !!opts.bot;
    // a bot that reacts on the frame it sees is not a player: its eyes are 250ms behind its hands
    this.botLag = opts.botLag == null ? 0.25 : opts.botLag;
    this.botHist = [];
    this.botSeen = null;
    // 'perfect' guards on the last 260ms of every wind-up and parries almost all of it.
    // 'mid' is the player in the middle: he sees the same 250ms late, guards half the attacks,
    // and guards early instead of timing it, so he eats chip instead of parrying.
    this.botSkill = opts.botSkill || 'perfect';
    this.botGuard = opts.botGuard == null ? 1 : opts.botGuard;   // share of attacks a 'mid' bot guards
    // a player who never raises his guard still steps out of the way: the no-guard harness was
    // walking into every punch and calling it balance. this is the share of attacks he dodges.
    this.botDodge = opts.botDodge == null ? 0 : opts.botDodge;
    // seconds before the blow lands that this player raises his guard; null = the parry timing
    this.botGuardLead = opts.botGuardLead == null ? null : opts.botGuardLead;
    // the bot's own coin, on its own stream: a skill setting must not reshuffle the street,
    // or every guard rate is a different game and the sweep measures the seed, not the player
    this.botRng = FM.mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
    this.botFlip = {};
    this.botFlipD = {};
    this.botLast = {};
    this.botGuardHold = 0;
    this.botHold = 0;      // how long he has been defending without throwing anything
    this.state = 'title';
    this.time = 0;
    this.hitstop = 0;
    this.dodgeCd = 0;
    this.script = null;      // set by a script, or by the page as window.__fm.input
    this.hintDodge = opts.hintDodge !== false;   // the page passes false once the player has dodged
    this.dodgeDone = false;
    this.shake = 0;
    this.punch = 0;
    this.slowmo = 0;
    this.flashScreen = 0;
    this.input = { x: 0, z: 0, punch: false, heavy: false, block: false, tapPunch: false, tapHeavy: false };
    this.prev = { punch: false, heavy: false, block: false };
    this.player = makePlayer();
    this.enemies = [];
    this.projectiles = [];
    this.particles = [];
    this.texts = [];
    this.rings = [];
    this.sparks = [];
    this.pickups = [];
    this.props = [];
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.best = 0;
    this.bestAtStart = 0;   // the record this run started from: the panel compares against it, not against the live best
    this.bestWave = 0;      // the deepest wave ever reached, across runs (the page persists it)
    this.wave = 0;
    this.permits = 1;
    this.attackGap = 0;
    this.endless = false;
    this.waveQueue = [];
    this.waveTimer = 0;
    this.wavePhase = 'idle';
    this.upgradeChoices = [];
    this.upgradePicked = null;
    this.upgradeCounts = {};
    this.recordBeat = false;   // the run has already announced passing the record it started from
    this.banner = null;
    this.bannerT = 0;
    this.stats = {
      hits: 0, hitsTaken: 0, kills: 0, dmgDealt: 0, dmgTaken: 0,
      parries: 0, finishers: 0, waves: [], startTime: 0, crates: 0, pickups: 0
    };
    this.log = [];
  }

  function makePlayer() {
    return {
      kind: 'player', x: 180, z: 0.50, face: 1,
      hp: PSTAT.hp, maxHp: PSTAT.hp,
      state: 'idle', t: 0, animT: 0, walkPhase: 0,
      atk: null, chain: 0, bufPunch: 0, bufHeavy: 0,
      blockHold: false, blockT: 0, parry: 0, guardDelay: 0, hurtLen: 0.3, counterReady: false,
      weaponT: 0,
      energy: 40, maxEnergy: 100, chargeReady: false, chargeFlash: 0,
      iframes: 0, flash: 0, hurtT: 0,
      dmgMul: 1, spdMul: 1, energyMul: 1, parryBonus: 0, chainBonus: 0,
      heavyCost: HEAVY.cost, crit: 0,
      dead: false, bob: 0, moving: false
    };
  }
  // the wave ramp lives here and is exported: a check that keeps its own copy of these numbers
  // goes green on a build nobody ships
  const ROCK_HURT = 0.70;   // past the 0.55 iframes: he is still folded up when the next blow comes   // how long a thrown rock folds the player up
  const WAVE_RAMP = { 4: 1.15, 5: 1.75, 6: 1.90 };
  const CLEAR_HEAL = 12;   // health handed back when a wave falls, in place of the walk that used to be there
  const WIND_FLOOR = 0.90;   // how far a late wave may shorten a wind-up (see the note by FM)
  FM.WAVE_RAMP = WAVE_RAMP;
  FM.windFor = windFor;   // one source of truth: the check asks the engine, it does not copy the rule

  // The window a player gets to answer a blow. Late waves shorten it, except for the dog: it is
  // already the fastest thing on the street, and 0.30 s cut by the wave shrink came to 0.246 s -
  // shorter than a person needs to see the "!" and choose block, dodge or step. The dog is allowed
  // to be fast; it is not allowed to be unanswerable.
  function windFor(type, wave) {
    const base = ENEMY[type].wind;
    if (type === 'dog') return +base.toFixed(3);
    return +(base * (wave >= 3 ? Math.max(WIND_FLOOR, 1 - (wave - 3) * 0.06) : 1)).toFixed(3);
  }

  function makeEnemy(type, wave, rng) {
    const base = ENEMY[type];
    // gradual ramp for 1-3, a real step up for 4-6: the player learns first, then fights
    // waves 1-3 are untouched on purpose; only 4-6 get steeper
    const late = WAVE_RAMP[wave] || (wave > 6 ? WAVE_RAMP[6] : 1);   // the wave-6 boost is a floor, not a spike
    // endless only: past wave 6 the health ramp was the only thing growing, so a competent player
    // could stand in the street forever - the enemies took longer to kill and never hit harder.
    // waves 1-6 keep deep = 0 and are untouched.
    const deep = Math.max(0, wave - 9);
    const deepDmg = Math.min(2.0, 1 + deep * 0.05);
    const deepSpd = Math.min(1.25, 1 + deep * 0.015);
    const d = Object.assign({}, base, {
      dmg: Math.max(1, Math.round(base.dmg * late * deepDmg)),
      spd: base.spd * deepSpd,
      wind: windFor(type, wave)
    });
    const scaleHp = 1 + Math.max(0, wave - 4) * 0.12;
    const fromLeft = rng() < 0.5;
    return {
      kind: 'enemy', type, def: d,
      x: fromLeft ? -40 : W + 40,
      z: 0.22 + rng() * 0.26,
      face: fromLeft ? 1 : -1,
      hp: Math.round(d.hp * scaleHp), maxHp: Math.round(d.hp * scaleHp),
      state: 'enter', t: 0, animT: 0, walkPhase: 0,
      atk: null, stun: 0, flash: 0,
      kbx: 0, dead: false, dying: 0, deathT: 0,
      side: rng() < 0.5 ? -1 : 1, zOff: (rng() - 0.5) * 0.26,
      token: false, think: 0, bob: 0,
      specialCd: 2.5, throwCd: 1.6 + rng() * 1.4, phase: 0, roar: 0, shieldDown: 0, blockT: 0
    };
  }
  FM.Engine = Engine;
  FM.Buzz = Buzz;
  FM.makePlayer = makePlayer;
  FM.makeEnemy = makeEnemy;

  /* ---------------- run / wave flow ---------------- */
  Engine.prototype.start = function () {
    this.player = makePlayer();
    this.enemies = []; this.projectiles = []; this.particles = []; this.texts = []; this.rings = []; this.sparks = [];
    this.punch = 0;
    this.pickups = []; this.props = [];
    this.score = 0; this.combo = 0; this.maxCombo = 0; this.comboTimer = 0;
    this.time = 0; this.state = 'play'; this.wave = 0;
    this.stats = { hits: 0, hitsTaken: 0, kills: 0, dmgDealt: 0, dmgTaken: 0, parries: 0, finishers: 0, waves: [], startTime: 0, crates: 0, pickups: 0 };
    this.hintTray = 0; this.trayHintShown = false;
    // the second man is the reason to block, and the game says so once, the first time two men are
    // on the street at the same time. Wave 1 teaches punching by letting the player win the opening;
    // wave 2 is where a second body makes guarding the answer, so that is the moment to name it.
    this.hintSecond = 0; this.secondHintShown = false;
    this.buildProps();
    this.nextWave();
  };

  Engine.prototype.buildProps = function () {
    this.props = [];
    const crateSpots = [[62, 0.86], [300, 0.9], [42, 0.35], [318, 0.42]];
    for (const [x, z] of crateSpots) {
      this.props.push({ kind: 'crate', x, z, hp: 1, broken: false, rot: (this.rng() - 0.5) * 0.2, wob: 0 });
    }
  };

  Engine.prototype.nextWave = function () {
    this.wave++;
    // both numbers are fields, not literals: check-opening.js flips them back to the old
    // 1.1 s / 0.35 s and the check must fail. A check that cannot be made to fail proves nothing.
    // 0.35, not 0.55: with a working punch button a player clears a wave faster, and the 0.55 s
    // clear plus the next wave's 0.35 s lead is 0.90 s of empty street he now sees more often.
    // qa/check-opening.js went red on the share of the first 30 s with no live enemy (12.1% over an
    // 11% ceiling) with maxGap still inside its bound - the player was waiting, not idle.
    if (this.clearDelay === undefined) this.clearDelay = 0.35;
    if (this.spawnLead === undefined) this.spawnLead = 0.12;
    if (this.wave > this.bestWave) this.bestWave = this.wave;
    this.spawnN = 0;
    let def = waveDef(this.wave, this.rng);
    // endless has its own ladder. The campaign's boss is the campaign's finale, not a gate inside
    // the mode that goes on forever: 39 of 60 mid runs died on him in endless and never saw the
    // second half of the mode. Wave 6 of endless is a street wave now; the bosses live at 8, 10, 15.
    // The line-up is fixed, not rolled, so the rng stream of every later wave stays where it was.
    if (this.endless && this.wave === 6 && this.endlessStreet6 !== false) def = ['thug', 'saes', 'brute', 'dog', 'thrower', 'saes'];
    // the street sits empty while the banner talks: measured on the live build, 1.45 s of dead air
    // after every wave (1.1 s of clear phase plus the first spawn's 0.35 s delay). The opening beat of
    // a wave is now 0.12 s after the banner, and wave 1 keeps the longer 0.35 s so the run does not
    // start mid-swing. The delay lives here so the whole line-up still walks in on one schedule.
    const lead = this.wave === 1 ? 0.35 : this.spawnLead;
    this.waveQueue = def.map((type, i) => ({ type, delay: (this.wave >= 6 ? 8.0 : lead) + i * (this.wave >= 5 ? 1.05 : 0.85) }));
    this.waveTimer = 0;
    this.wavePhase = 'spawn';
    this.hurtT = 0; this.hurtDir = 1;
    // the cap on simultaneous attackers climbs with the wave: three is where a good player stops
    // being able to block everything, and a flat three through the campaign meant the last wave
    // before the boss hit no harder than the third
    // three men in your face at once is a brawl; six is a wall of backs with nothing readable in it.
    // The crowd beyond the three holds off-screen and steps in as the front falls, so every wave is
    // still the same number of men to beat - they just arrive two and three at a time.
    this.permits = Math.min(3, this.wave);
    this.quitConfirm = 0;   // armed by the first tap on restart, spent or expired
    // fewer men at once means the men in front must be busier: the gap between their openings
    // shortens with the wave so the pressure curve stays where the ladder had it
    this.gapBase = Math.max(0.34, 0.93 - (this.wave - 1) * 0.11);
    this.waveStart = this.time;
    this.stats.waves.push({ wave: this.wave, start: this.time, enemies: def.length });
    // the warning follows the wave's actual line-up, not the wave number: the boss sits in wave 6
    // of the campaign, and a player told 'الزعيم' on 5 and nothing on 6 was warned about the wrong
    // wave in both directions
    const bossWave = def.some(t => ENEMY[t] && ENEMY[t].boss);
    // the separator is Latin-1, not an em dash: drawn text stays inside Arabic + ASCII + Latin-1
    this.showBanner('الموجة ' + this.wave + (bossWave ? ' · الزعيم' : ''), bossWave ? '#ff6b57' : '#ffd166');
    if (bossWave) Sfx.horn();
  };

  Engine.prototype.showBanner = function (text, color, dur) {
    const d = dur || 1.9;
    // banners queue instead of cutting each other off: "wave cleared" then "wave 4"
    if (this.bannerT > 0.3 && this.banner && this.banner.text !== text) {
      this.bannerQueue = this.bannerQueue || [];
      if (this.bannerQueue.length < 3) this.bannerQueue.push({ text, color: color || '#fff', dur: d });
      return;
    }
    this.banner = { text, color: color || '#fff' };
    this.bannerT = d;
    this.bannerMax = d;   // the fade normalises against this banner's own length, not a fixed 1.9 s
  };

  Engine.prototype.tickBanner = function (dt) {
    if (this.bannerT > 0) { this.bannerT -= dt; return; }
    if (this.bannerQueue && this.bannerQueue.length) {
      const nx = this.bannerQueue.shift();
      this.banner = { text: nx.text, color: nx.color };
      this.bannerT = nx.dur || 1.9;
      this.bannerMax = nx.dur || 1.9;
    }
  };

  Engine.prototype.waveCleared = function () {
    const w = this.stats.waves[this.stats.waves.length - 1];
    if (w) { w.end = this.time; w.clear = true; }
    this.wavePhase = 'clear';
    this.waveTimer = 0;
    const bonus = 250 * this.wave;
    this.score += bonus;
    // the score jumped by a number nobody saw arrive: say the number where the player is looking
    this.addText(this.player.x, feetY(this.player.z) - 58, '+' + bonus, '#ffe27a', 20);
    const bonusText = this.texts[this.texts.length - 1];
    if (bonusText) { bonusText.life = 1.6; bonusText.max = 1.6; bonusText.vy = -16; }   // a reward lingers longer than a hit number
    // the clear banner is a beat, not a scene: it used to hold 1.9 s over an empty street
    // the breather between waves used to be 1.45 s of walking, and a mid player spent it crossing the
    // street to a pickup. The gap is 0.70 s now, so the recovery is handed over instead of walked to:
    // without this the middle rung ended campaigns at 9% health and lost six of them in twenty.
    const heal = Math.min(CLEAR_HEAL, this.player.maxHp - this.player.hp);
    if (heal > 0) {
      this.player.hp += heal;
      this.addText(this.player.x, feetY(this.player.z) - 76, '+' + heal + ' صحة', '#8ef0a4', 15);
      const t = this.texts[this.texts.length - 1];
      if (t) { t.life = 1.5; t.max = 1.5; }
    }
    this.showBanner('خلصت الموجة ' + this.wave, '#8ef0a4', 0.85);
  };

  Engine.prototype.offerUpgrades = function () {
    const pool = UPGRADES.slice();
    const picks = [];
    for (let i = 0; i < 3 && pool.length; i++) {
      const k = Math.floor(this.rng() * pool.length);
      picks.push(pool.splice(k, 1)[0]);
    }
    this.upgradeChoices = picks;
    this.state = 'upgrade';
  };

  Engine.prototype.chooseUpgrade = function (i) {
    const u = this.upgradeChoices[i];
    if (u) {
      u.apply(this.player); this.upgradePicked = u.name;
      // how many times each upgrade has been taken, so the card can say so: five waves in,
      // nobody remembers whether the +15% damage was already taken
      this.upgradeCounts[u.id] = (this.upgradeCounts[u.id] || 0) + 1;
    }
    this.state = 'play';
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + 30);
    this.nextWave();
  };

  /* ---------------- damage ---------------- */
  Engine.prototype.addParticles = function (x, y, n, color, power, spread) {
    for (let i = 0; i < n; i++) {
      const a = (this.rng() - 0.5) * (spread || 2.4);
      const sp = (0.4 + this.rng()) * (power || 1);
      this.particles.push({
        x, y, vx: Math.sin(a) * 220 * sp, vy: -Math.cos(a) * 220 * sp - 60,
        life: 0.3 + this.rng() * 0.4, max: 0.7, color, r: 1.6 + this.rng() * 2.6, g: 900
      });
    }
  };

  Engine.prototype.addText = function (x, y, txt, color, size, follow) {
    if (this.texts.length > 14) this.texts.shift();
    // hits that land on the same beat stack in a column instead of piling on one spot
    const sameBeat = this.time - (this._beatT || -9) < 0.07;
    this._beatN = sameBeat ? (this._beatN || 0) + 1 : 0;
    this._beatT = this.time;
    const line = Math.min(this._beatN, 4);
    this.texts.push({
      x, y: y - line * 18,
      vx: 0, vy: -26,
      txt, color: color || '#fff', size: (size || 15) * 0.86,
      life: 0.62, max: 0.62,
      follow: follow || null, line
    });
  };

  Engine.prototype.hitEnemy = function (e, baseDmg, opts) {
    if (e.dead) return 0;
    const p = this.player;
    // the tray: a light hit that arrives on the side he is facing rings off the metal and costs him
    // nothing at all. The way through is the heavy - it knocks the tray aside for a beat - or the
    // player walking round him. Everything else in the game can be mashed; this one cannot.
    if (e.def && e.def.shield && !e.shieldDown && e.state !== 'down' && !opts.knockdown) {
      const fromFront = sign(p.x - e.x) === (e.face || 1);
      const heavy = (opts.hs || 0) >= 0.075;
      if (fromFront && !heavy) {
        e.blockT = 0.18;
        // pressure counts: three punches on the same tray knock it aside for a beat even without a
        // heavy. Without this a player with no heavy energy could stand there forever, and a fight
        // with no way through is not a puzzle, it is a wall.
        e.guardHits = (e.guardHits || 0) + 1;
        // the first time a punch rings off the tray, say the way through once. a mechanic the player
        // cannot discover is a mechanic that does not exist, and this one is the only enemy in the
        // game that refuses a plain punch.
        if (!this.trayHintShown) { this.trayHintShown = true; this.hintTray = 3.4; }
        if (e.guardHits >= 3) { e.guardHits = 0; e.shieldDown = 1.1; }
        this.addText(e.x, feetY(e.z) - e.def.h - 4, 'صاج', '#cfe0ea', 13);
        this.sparks.push({ x: e.x + p.face * 7, y: feetY(e.z) - e.def.h * 0.52, a: (p.face > 0 ? 0.2 : Math.PI - 0.2), life: 0.16, max: 0.16, len: 12, w: 2 });
        Sfx.hit(0.3, 'block');
        Buzz.play(6);
        p.kbx = -p.face * 26;
        this.shake = Math.max(this.shake, 2);
        return 0;
      }
      // the heavy knocks it out of his hands for good: one good hit solves him, and the rest of
      // the fight with him is a normal fight. A tray that comes back every second is a tax, not a puzzle.
      if (fromFront && heavy) { e.shieldDown = 1.1; e.guardHits = 0; }
    }
    let dmg = baseDmg * p.dmgMul;
    let crit = false;
    if (p.crit > 0 && this.rng() < p.crit) { dmg *= 2; crit = true; }
    dmg = Math.max(1, Math.round(dmg));
    e.hp -= dmg;
    e.flash = 0.16;
    this.stats.hits++;
    this.stats.dmgDealt += dmg;
    this.combo++;
    this.comboTimer = 1.8;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.score += Math.round(6 * Math.min(this.combo, 12) + dmg);
    p.energy = Math.min(p.maxEnergy, p.energy + PSTAT.hitEnergy);

    let knock = !!opts.knockdown;
    if (knock && e.def.boss && this.rng() < 0.62) knock = false;   // the boss shrugs most knockdowns off
    opts = Object.assign({}, opts, { knockdown: knock });
    const kbf = (opts.kb || 90) * (e.def.kbr) * p.face;
    e.kbx = kbf * 2.2;
    if (opts.knockdown) { e.state = 'down'; e.t = 0; e.atk = null; e.token = false; }
    else if (e.state !== 'down') { e.state = 'hurt'; e.t = 0; e.atk = null; }

    this.hitstop = Math.max(this.hitstop, opts.hs || 0.05);
    const cy = feetY(e.z) - (e.def.h || 126) * 0.52;
    this.rings.push({ x: e.x + p.face * 9, y: cy, r0: 5, r1: opts.knockdown ? 46 : 30, life: 0.24, max: 0.24, w: opts.knockdown ? 4 : 2.6 });
    for (let i = 0; i < (opts.knockdown ? 7 : 4); i++) {
      this.sparks.push({ x: e.x + p.face * 8, y: cy, a: (this.rng() - 0.5) * 2.2 + (p.face > 0 ? 0 : Math.PI), life: 0.16, max: 0.16, len: 9 + this.rng() * 11, w: 1.8 });
    }
    if (opts.knockdown) this.slowmo = Math.max(this.slowmo, 0.16);
    this.shake = Math.max(this.shake, opts.knockdown ? 7 : 3.4);
    this.punch = Math.max(this.punch, opts.knockdown ? 0.10 : 0.045);
    const fy = feetY(e.z) - e.def.h * 0.55;
    this.addParticles(e.x + p.face * -6, fy, opts.knockdown ? 9 : 5, crit ? '#ffc61a' : '#ff9f2e', opts.knockdown ? 1.3 : 1, 1.5);
    const topY = feetY(e.z) - (e.def.h || 126);
    // rapid hits on the same target fold into one number that counts up,
    // so a combo reads as a total instead of three numbers piling on one spot
    const prevNum = this.texts.find(t => t.follow === e && t.acc && t.life > 0.18);
    if (prevNum) {
      prevNum.acc += dmg;
      prevNum.txt = (crit ? 'x2 ' : '') + prevNum.acc;
      prevNum.life = 0.62; prevNum.max = 0.62;
      prevNum.size = Math.min(prevNum.size + 1.2, 26);
      if (opts.knockdown) { prevNum.color = '#ffd23f'; prevNum.size = Math.max(prevNum.size, 20); }
    } else if (opts.knockdown) {
      this.addText(e.x, topY - 56, (crit ? 'x2 ' : '') + dmg, '#ffd23f', 24, e);
      this.texts[this.texts.length - 1].acc = dmg;
    } else {
      this.addText(e.x, topY - 40, (crit ? 'x2 ' : '') + dmg, crit ? '#ffe066' : '#ffffff', crit ? 19 : 15, e);
      this.texts[this.texts.length - 1].acc = dmg;
    }
    if (e.hp <= 0) this.killEnemy(e);
    Sfx.hit(opts.knockdown ? 1 : 0.6, opts.knockdown ? 'finish' : ((opts.hs || 0) >= 0.075 ? 'heavy' : 'light'));
    // the hand gets the same three-way split the ear does: tick, thump, or a three-beat knockdown
    Buzz.play(opts.knockdown ? [24, 16, 40] : ((opts.hs || 0) >= 0.075 ? 18 : 9));
    return dmg;
  };

  // the hit flash is authored in wall-clock milliseconds: 160ms is 160ms,
  // whatever the hitstop or the slow-motion is doing to the world clock
  Engine.prototype.tickFlash = function (dt) {
    for (const e of this.enemies) if (e.flash > 0) { e.flash -= dt; if (e.flash < 0) e.flash = 0; }
    for (const e of this.enemies) { if (e.shieldDown > 0) e.shieldDown = Math.max(0, e.shieldDown - dt); if (e.blockT > 0) e.blockT = Math.max(0, e.blockT - dt); }
    const p = this.player;
    if (p && p.flash > 0) { p.flash -= dt; if (p.flash < 0) p.flash = 0; }
    if (this.hintTray > 0) this.hintTray = Math.max(0, this.hintTray - dt);
    if (this.hintSecond > 0) this.hintSecond = Math.max(0, this.hintSecond - dt);
    if (!this.secondHintShown && !FM.NO_SECOND_HINT && this.wave >= 2 &&
        this.enemies.filter(e => !e.dead).length >= 2) { this.secondHintShown = true; this.hintSecond = 3.4; }
    if (p && p.weaponT > 0) {
      p.weaponT = Math.max(0, p.weaponT - dt);
      if (p.weaponT === 0) this.addText(p.x, feetY(p.z) - 150, 'خلصت', '#c9c2b0', 13);
    }
  };

  Engine.prototype.killEnemy = function (e) {
    e.dead = true; e.dying = 0.001; e.state = 'dying'; e.token = false;
    e.atk = null;
    this.stats.kills++;
    const gain = Math.round(e.def.sc * (1 + this.wave * 0.08));
    this.score += gain;
    this.addText(e.x, feetY(e.z) - e.def.h - 6, '+' + gain, '#ffd166', 16);
    this.shake = Math.max(this.shake, 6);
    this.punch = Math.max(this.punch, 0.115);
    this.rings.push({ x: e.x, y: feetY(e.z) - (e.def.h || 126) * 0.5, r0: 8, r1: 54, life: 0.3, max: 0.3, w: 3.4 });
    Sfx.ko();
    if (this.rng() < 0.28) this.dropPickup(e.x, e.z);
  };

  Engine.prototype.dropPickup = function (x, z, kind) {
    // an enemy drops food or tea; a broken crate can drop the shouma, the one thing in the street
    // that changes what your hands can do
    if (!kind) kind = this.rng() < 0.55 ? 'foul' : 'tameya';
    this.pickups.push({ x: clamp(x, ARENA_L + 10, ARENA_R - 10), z, kind, t: 0, life: 16 });
  };

  // the blow comes back: a perfect parry damages the attacker it just stopped. Deliberately not
  // routed through hitEnemy - a parry is not a combo hit, and it must not feed the chain or the
  // energy economy, or guarding becomes the best way to build a finisher.
  Engine.prototype.parryCounter = function (src, dmg) {
    if (!src || src.dead) return 0;
    const d = Math.max(6, Math.round(dmg * (FM.COUNTER_DMG || 3.5)));
    src.hp -= d;
    src.flash = 0.16;
    this.stats.dmgDealt += d;
    this.score += d * 3;
    const topY = feetY(src.z) - (src.def.h || 126);
    this.addText(src.x, topY - 44, 'رد ' + d, '#9ef7c4', 16, src);
    this.addParticles(src.x, topY + 34, 6, '#9ef7c4', 1.1, 1.6);
    this.rings.push({ x: src.x, y: topY + 40, r0: 4, r1: 22, life: 0.2, max: 0.2, w: 2.2 });
    if (src.hp <= 0) this.killEnemy(src);
    return d;
  };

  Engine.prototype.hitPlayer = function (dmg, fromX, opts) {
    const p = this.player;
    opts = opts || {};
    if (p.dead || p.iframes > 0) return;
    // Waves 1 and 2 now let a player who has never guarded reach his first upgrade, which made every
    // player who does guard win more often too: measured on r137 the ladder ran 3/38/53/90 against a
    // design of 2/37/43/75. The compensation is paid from wave 3 up, where the fight is meant to
    // bite, and waves 1 and 2 are untouched so the first run stays teachable.
    if (this.wave >= 3) dmg *= (FM.HARD_W3 || 1);
    // and waves 1 and 2 cost less of it. Measured on r146: a first-time player tapping punch died in
    // wave 1 after 16 s with one kill and 466 points, and the masher rung reached wave 3 in fewer
    // than half its attempts. The first two waves are where a player learns that the button works;
    // the health stays where it is so a punch still lands like a punch, and the price of being hit
    // goes down instead. FM.SOFT_W12 = 1 restores the old street.
    else dmg *= (FM.SOFT_W12 == null ? 0.6 : FM.SOFT_W12);
    const facingAttacker = (fromX - p.x) * p.face > 0;

    if (p.state === 'block' && facingAttacker && p.guardDelay <= 0) {
      if (p.blockT < PSTAT.parryWindow + p.parryBonus) {
        // perfect parry
        p.energy = Math.min(p.maxEnergy, p.energy + 22);
        p.hp = Math.min(p.maxHp, p.hp + 6);   // a perfect parry gives a little back
        this.stats.parries++;
        this.score += 60;
        this.hitstop = Math.max(this.hitstop, 0.11);
        this.shake = Math.max(this.shake, 5);
        this.addText(p.x, feetY(p.z) - 158, 'صد مثالي!', '#8ef0a4', 17);
        this.addParticles(p.x + p.face * 16, feetY(p.z) - 60, 14, '#9ef7c4', 1.3, 2.8);
        Sfx.parry();
        if (opts.source) {
          const wasSlam = !!(opts.source.atk && opts.source.atk.spec && opts.source.atk.spec.slam);
          // a parried man goes down, he does not merely stop. Measured on r143: the parry tier won
          // 47 of 120 campaigns, the same as the tier that guards early and eats chip, because a
          // stun buys the player a second of safety and costs him the punch he would have thrown -
          // the wave got no shorter. A parry has to take something off the street: he is on the
          // floor, out of the fight for the get-up, and open to the counter below.
          opts.source.state = 'down'; opts.source.t = wasSlam ? -0.9 : 0;   // a parried slam is the opening
          opts.source.atk = null; opts.source.token = false;
          // the parry throws the blow back. Without this a perfect parry only *delays* the attacker:
          // it stuns him for a second, he gets up, and the wave is no shorter than before - so the
          // best play against the fastest enemy was to not parry him at all. A parry has to resolve
          // the attacker, not queue him.
          this.parryCounter(opts.source, dmg);
        }
        p.punishT = 0.9;   // the parry is not a reward, it is a window: hit him while he is stopped
        p.counterReady = true;   // and the first blow inside it lands materially harder
        // and the window is taken, not offered: the man who parried swings at the man he stopped.
        // Measured on r143, the parry tier won the same 47 of 120 as the tier that guards early and
        // eats chip, because every parry cost the player the punch he would have thrown. A parry
        // that leaves the initiative with the player is a parry worth learning; one that only stops
        // a blow is a longer way of losing.
        if (!FM.NO_PARRY_SWING && opts.source) { p.face = sign(opts.source.x - p.x) || p.face; p.bufPunch = PSTAT.buf; }
        return;
      }
      // Chip is the price of guarding, and it is priced by timing: a guard raised just outside the
      // parry window costs a sliver, a guard held for a second costs half the blow. Flat chip was a
      // constant that could not tell a player who times his guard from one who holds the button, and
      // it was small enough that a player on low health could hold block for ever - measured, a bot
      // at 22 hp blocked a thrower for 125 s and the wave could neither end nor be lost.
      // FM.LEGACY_CHIP restores the flat 6% for qa/hunt-stall.js's control.
      const early = Math.max(0, p.blockT - (PSTAT.parryWindow + p.parryBonus));
      const chipFrac = FM.LEGACY_CHIP ? 0.06 : clamp(0.06 + early * (FM.CHIP_RATE || 1.00), 0.06, 0.55);
      const chip = Math.max(1, Math.round(dmg * chipFrac));
      // guarding never kills outright - but a player already down to his last point does not become
      // immortal by holding the button. At 1 hp the next guarded blow finishes him: otherwise a
      // player can stand at the wall with block held forever, and the wave can neither end nor be
      // lost. Measured on the live build: a bot at 1 hp held guard for five minutes straight.
      p.hp = (p.hp <= 1 && !FM.guardNeverKills) ? 0 : Math.max(1, p.hp - chip);
      // a guarded blow staggers him: without this, holding guard only stops 85% of the damage and
      // costs the player his own attacks, so nobody would ever press it
      if (opts.source && !opts.source.def.boss) { opts.source.state = 'stun'; opts.source.t = 0.65; opts.source.atk = null; opts.source.token = false; }
      this.stats.dmgTaken += chip;
      p.kbx = sign(p.x - fromX) * 30;
      this.addText(p.x, feetY(p.z) - 152, '-' + chip, '#9ad4ff', 13);
      Sfx.hit(0.3, 'block');
      if (p.hp <= 0) this.playerDies();
      return;
    }
    if (opts.source && opts.source.atk && opts.source.atk.spec && opts.source.atk.spec.slam) this.stats.slamHits = (this.stats.slamHits || 0) + 1;
    p.hp -= dmg;
    if (this.log) this.log.push({ t: +this.time.toFixed(2), dmg, src: opts.source ? opts.source.type : 'proj', pst: p.state, face: p.face, fromX: Math.round(fromX), px: Math.round(p.x), pz: +p.z.toFixed(2), bT: +(p.blockT || 0).toFixed(2) });
    this.stats.dmgTaken += dmg;
    this.stats.hitsTaken++;
    this.combo = 0;
    p.flash = 0.2;
    p.iframes = PSTAT.iframes;
    // a rock does not just cost health, it costs the next exchange: the hit that comes while he
    // is still folded up lands on a player who cannot guard, punch or walk out of it
    p.hurtLen = opts.proj ? ROCK_HURT : 0.3;
    p.state = 'hurt'; p.t = 0; p.atk = null;
    p.kbx = sign(p.x - fromX) * 130;
    this.hurtDir = sign(p.x - fromX) || 1;
    this.hurtT = 0.42;
    this.hitstop = Math.max(this.hitstop, 0.07);
    this.shake = Math.max(this.shake, 6);
    Buzz.play(opts.proj ? 26 : 34);   // taking one is a longer buzz than landing one
    this.punch = Math.max(this.punch, 0.055);
    this.flashScreen = Math.max(this.flashScreen, 0.35);
    this.addParticles(p.x, feetY(p.z) - 58, 10, '#ff7a5c', 1.1, 2.6);
    this.addText(p.x, feetY(p.z) - 154, '-' + dmg, '#ff8f7a', 16);
    Sfx.hit(0.85, 'taken');
    if (p.hp <= 0) this.playerDies();
  };

  Engine.prototype.playerDies = function () {
    const p = this.player;
    p.hp = 0; p.dead = true; p.state = 'dying'; p.dying = 0.001; p.t = 0;
    this.state = 'dying';
    this.dyingT = 1.15;          // the fall, then the panel: never the panel on the killing frame
    this.best = Math.max(this.best, this.score);
    Sfx.ko();
  };

  /* ---------------- player ---------------- */
  /* The scripted input channel.

     A run that cannot be repeated is not a measurement, and a synthetic DOM event is a poor way to
     hold a button: it is untrusted, and a held button is exactly what a real run needs. So the game
     reads an explicit channel every frame, next to the keyboard and the thumb.

     What it covers: steer (-1..1 across), throttle (-1..1 in depth), punch, heavy, block (held while
     the number is above zero), and dodge (a one-shot request, cleared when it fires).
     What it does NOT cover: it cannot set the score, the health or the wave, cannot start a run,
     cannot pick an upgrade, and cannot skip a stage. It writes the four play inputs and nothing
     else. It is an input, not a back door. */
  Engine.prototype.applyScript = function () {
    const s = this.script;
    if (!s) return;
    if (s.steer) this.input.x = clamp(s.steer, -1, 1);
    if (s.throttle) this.input.z = clamp(s.throttle, -1, 1);
    if (s.punch > 0) this.input.punch = true;
    if (s.heavy > 0) this.input.heavy = true;
    if (s.block > 0) this.input.block = true;
    if (s.dodge > 0) {
      s.dodge = 0;
      this.tryDodge(this.input.x || (this.player.face || 1), this.input.z || 0);
    }
  };

  Engine.prototype.pressStart = function () {
    const p = this.player;
    if (p.dead) return;
    // turn to the nearest enemy in reach so a punch never sails off in the wrong direction
    let best = null, bd = 1e9;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - p.x, dz = (e.z - p.z) * 220;
      if (Math.abs(dz) > 58) continue;
      const d = Math.abs(dx);
      if (d < bd && d < 106) { bd = d; best = e; }
    }
    if (best) p.face = best.x >= p.x ? 1 : -1;
    if (p.state === 'idle' || p.state === 'walk' || (p.state === 'attack' && p.chain >= 1 && p.atk && p.atk.phase === 'rec' && p.atk.t > p.atk.spec.rec * 0.4)) {
      const maxChain = COMBO.length + p.chainBonus;
      if (p.state === 'attack' && p.chain < maxChain) { p.bufPunch = PSTAT.buf; return; }
      p.state = 'attack';
      p.chain = 0;
      p.atk = { spec: COMBO[0], phase: 'wind', t: 0, hit: false, idx: 0 };
      p.x = clamp(p.x + p.face * (best && bd > 56 ? 12 : 8), ARENA_L, ARENA_R); // step-in aim assist
      Sfx.whoosh();
    }
  };

  /* Pause. The UI table has carried a pause slot since the first build, with a radius of zero:
     it was never drawn and never hit, and there was no way to stop a fight on a phone. */
  Engine.prototype.pause = function () {
    if (this.state !== 'play' && this.state !== 'dying') return false;
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.input.punch = false; this.input.heavy = false; this.input.block = false;
    this.input.x = 0; this.input.z = 0;
    return true;
  };
  Engine.prototype.resume = function () {
    if (this.state !== 'paused') return false;
    this.state = this.pausedFrom || 'play';
    this.input.punch = false; this.input.heavy = false; this.input.block = false;
    return true;
  };

  /* the dodge. the engine has had a dodge state, dodge iframes and a dodge timer since the first
     build, and nothing ever set the state: a dead branch, with a comment saying the input layer
     handled it. the input layer never did. this is the missing write path. */
  Engine.prototype.tryDodge = function (dx, dz) {
    const p = this.player;
    if (p.dead || this.dodgeCd > 0) return false;
    if (p.state !== 'idle' && p.state !== 'walk' && p.state !== 'block') return false;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    p.state = 'dodge'; p.t = 0;
    p.dodgeVx = ux * 430; p.dodgeVz = uz * 1.9;
    if (ux) p.face = sign(ux);
    p.iframes = Math.max(p.iframes, PSTAT.dodgeIframes);
    this.dodgeCd = 0.45;
    this.rings.push({ x: p.x, y: feetY(p.z) - 8, r0: 8, r1: 30, life: 0.28, max: 0.28, w: 2.4, dodge: true });
    for (let i = 0; i < 6; i++) {
      this.sparks.push({ x: p.x - ux * 8, y: feetY(p.z) - 24 - (i % 3) * 14,
        a: Math.PI + (i - 2.5) * 0.2, life: 0.22, max: 0.22, len: 11, w: 1.6 });
    }
    Sfx.whoosh();
    this.dodgeDone = true;    // the hint has done its job
    return true;
  };

  Engine.prototype.pressHeavy = function () {
    const p = this.player;
    if (p.dead) return;
    if (p.energy < p.heavyCost) return;
    if (p.state === 'idle' || p.state === 'walk' || p.state === 'block') {
      p.energy -= p.heavyCost;
      p.state = 'heavy';
      p.atk = { spec: HEAVY, phase: 'wind', t: 0, hit: false, idx: 99 };
      this.stats.finishers++;
      Sfx.whoosh();
    }
  };

  /* the hero stands at arm's length: never inside an enemy's body */
  Engine.prototype.separatePlayer = function () {
    const p = this.player;
    if (p.dead) return;
    for (const e of this.enemies) {
      if (e.dead || e.state === 'down') continue;
      if (Math.abs(e.z - p.z) > 0.24) continue;
      const minX = e.def.boss ? 58 : 46;
      const dx = p.x - e.x;
      const d = Math.abs(dx);
      if (d < minX) {
        const dir = d > 1 ? sign(dx) : -(e.face || 1);
        p.x += dir * (minX - d) * 0.6;
      }
    }
    p.x = clamp(p.x, ARENA_L, ARENA_R);
  };

  // the charge has a state (on the button) and an event (on the character). this is the event:
  // one transition, in the middle of the screen, for a fraction of a second
  Engine.prototype.tickCharge = function (dt) {
    const p = this.player;
    if (p.chargeFlash > 0) p.chargeFlash = Math.max(0, p.chargeFlash - dt);
    const ready = p.energy >= p.heavyCost;
    if (ready && !p.chargeReady) {
      p.chargeReady = true;
      p.chargeFlash = 0.45;
      const gy = feetY(p.z) - 58 * FM.depthScale(p.z);
      this.rings.push({ x: p.x, y: gy, r0: 12, r1: 44, life: 0.45, max: 0.45, w: 3.2, ready: true });
      // deterministic: the charge event must not consume the rng, or a purely visual change
      // would move the balance numbers by reshuffling every later spawn
      for (let i = 0; i < 5; i++) {
        this.sparks.push({ x: p.x + (i - 2) * 6.5, y: gy + ((i % 2) ? 7 : -6),
          a: -Math.PI / 2 + (i - 2) * 0.26, life: 0.26, max: 0.26, len: 9 + i * 1.6, w: 1.6 });
      }
      const gap = this.time - (this.lastReadyAt || -99);
      this.lastReadyAt = this.time;
      const urgent = p.hp <= p.maxHp * 0.35;    // low health: the finisher matters most
      if (gap >= 5 || urgent) Sfx.ready(); else Sfx.readyTick();
    } else if (!ready) {
      p.chargeReady = false;
    }
  };

  Engine.prototype.updatePlayer = function (dt) {
    const p = this.player;
    p.animT += dt;
    if (p.iframes > 0) p.iframes -= dt;
    if (p.kbx) { p.x += p.kbx * dt; p.kbx *= 0.86; if (Math.abs(p.kbx) < 2) p.kbx = 0; }
    if (p.dead) { p.t += dt; return; }

    p.energy = Math.min(p.maxEnergy, p.energy + PSTAT.regen * p.energyMul * dt);
    this.tickCharge(dt);

    const inp = this.input;
    let ix = inp.x, iz = inp.z;
    // a tap that lands between two frames (or during a hitstop) is still a tap: the pointer layer
    // latches it, and the latch is spent here on the first frame that can act on it
    const punchPressed = (inp.punch && !this.prev.punch) || !!inp.tapPunch;
    const heavyPressed = (inp.heavy && !this.prev.heavy) || !!inp.tapHeavy;
    inp.tapPunch = false; inp.tapHeavy = false;

    // input memory: a punch tapped mid-swing used to be thrown away unless the finger was still
    // down at the exact recovery frame, which reads as the game ignoring you. keep it for a moment.
    if (p.bufPunch > 0) p.bufPunch = Math.max(0, p.bufPunch - dt);
    if (p.bufHeavy > 0) p.bufHeavy = Math.max(0, p.bufHeavy - dt);
    if (punchPressed) p.bufPunch = PSTAT.buf;
    if (heavyPressed) p.bufHeavy = PSTAT.buf;
    // a button that is still down is a button that still wants to hit. without this a held punch
    // died at the first interruption - a hurt, a block, the end of a chain - and never came back
    // until the player lifted and pressed again: the light stayed on and the man stood still.
    if (inp.punch && (p.state === 'idle' || p.state === 'walk')) p.bufPunch = PSTAT.buf;

    if (p.state === 'hurt') {
      p.t += dt;
      if (p.t > (p.hurtLen || 0.3)) { p.state = 'idle'; p.t = 0; p.hurtLen = 0.3; }
      return;
    }
    if (p.state === 'dodge') {
      p.t += dt;
      p.x += p.dodgeVx * dt;
      p.z = clamp(p.z + p.dodgeVz * dt, 0.05, 0.52);
      if (p.t > PSTAT.dodgeTime) { p.state = 'idle'; p.t = 0; }
      return;
    }

    // block. you may take back a punch that has not landed yet - and only that one: once the
    // blow is out the commitment stands. the guard also costs CANCEL_COST to come up after a
    // cancel, so a player cannot punch and guard on the same frame and never be hit
    const cancelling = (p.state === 'attack' || p.state === 'heavy') && p.atk && p.t < p.atk.spec.wind;
    const wantBlock = inp.block && (p.state === 'idle' || p.state === 'walk' || p.state === 'block' || cancelling);
    if (p.guardDelay > 0) p.guardDelay = Math.max(0, p.guardDelay - dt);
    if (wantBlock) {
      if (p.state !== 'block') { p.state = 'block'; p.blockT = 0; p.guardDelay = cancelling ? 0.12 : 0; }
      p.blockT += dt;
      // guard snaps toward whoever is swinging, so a phone player never eats a
      // hit because the thumb was pointing the wrong way
      let best = null, bd = 1e9;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (e.state !== 'wind' && e.state !== 'act') continue;
        const d = Math.abs(e.x - p.x);
        if (d < bd) { bd = d; best = e; }
      }
      if (best && bd < 120) p.face = sign(best.x - p.x) || p.face;
      p.vx = 0;
      if (heavyPressed || p.bufHeavy > 0) { p.bufHeavy = 0; this.pressHeavy(); }
      else if (punchPressed) { /* blocked */ }
      this.prev.punch = inp.punch; this.prev.heavy = inp.heavy; this.prev.block = inp.block;
      return;
    } else if (p.state === 'block') {
      p.state = 'idle'; p.blockT = 0;
    }

    // dodge (block pressed while moving, handled in input layer as double tap) -> skip; keep block only

    if (p.state === 'attack' || p.state === 'heavy') {
      const a = p.atk;
      if (!a) { p.state = 'idle'; return; }
      a.t += dt;
      if (a.phase === 'wind' && a.t >= a.spec.wind) { a.phase = 'act'; a.t = 0; }
      else if (a.phase === 'act') {
        if (!a.hit && a.t >= a.spec.act * 0.3) { this.resolvePlayerHit(a); a.hit = true; }
        if (a.t >= a.spec.act) { a.phase = 'rec'; a.t = 0; }
      } else if (a.phase === 'rec') {
        if ((inp.punch || p.bufPunch > 0) && p.state === 'attack' && a.t > a.spec.rec * 0.35) {
          const maxChain = COMBO.length + p.chainBonus;
          if (p.chain + 1 < maxChain) {
            p.chain++;
            const spec = COMBO[Math.min(p.chain, COMBO.length - 1)];
            p.atk = { spec, phase: 'wind', t: 0, hit: false, idx: p.chain };
            p.bufPunch = 0;
            Sfx.whoosh();
            this.prev.punch = inp.punch; this.prev.heavy = inp.heavy; this.prev.block = inp.block;
            return;
          }
        }
        if (a.t >= a.spec.rec) {
          p.state = 'idle'; p.chain = 0; p.atk = null;
          // a held punch keeps swinging. the chain above already continues while the button is
          // down, but it stops at the last link: the player holds the button, watches one full
          // four-hit chain land, and then stands there with the button lit and nothing happening.
          // measured on the touch path (boot.js sets punch and a single tap on pointerdown): holding
          // the button gave 3 hits and 0 kills across ten 60 s runs, tapping gave 1640 hits and 379
          // kills across twenty. The button is the only punch control a phone player has, and it
          // cannot be dead while it is held. The cadence is the chain's own recovery, so a tapper
          // and a holder throw at the same rate.
          if (inp.punch) p.bufPunch = PSTAT.buf;
        }
      }
      this.prev.punch = inp.punch; this.prev.heavy = inp.heavy; this.prev.block = inp.block;
      return;
    }

    // movement
    const spd = PSTAT.speedX * p.spdMul;
    const spz = PSTAT.speedZ * p.spdMul;
    let moved = false;
    if (ix || iz) {
      const len = Math.hypot(ix, iz) || 1;
      p.x += (ix / len) * spd * dt;
      p.z = clamp(p.z + (iz / len) * spz * dt, 0.04, 0.52);
      if (ix) p.face = sign(ix);
      moved = true;
      p.walkPhase += dt * 11;
    }
    p.x = clamp(p.x, ARENA_L, ARENA_R);
    p.moving = moved;
    p.state = moved ? 'walk' : 'idle';
    p.bob = moved ? Math.sin(p.walkPhase) * 2.2 : Math.sin(p.animT * 2) * 1.1;

    if (punchPressed || p.bufPunch > 0) { p.bufPunch = 0; this.pressStart(); }
    if (heavyPressed || p.bufHeavy > 0) { p.bufHeavy = 0; this.pressHeavy(); }

    this.prev.punch = inp.punch; this.prev.heavy = inp.heavy; this.prev.block = inp.block;
  };

  Engine.prototype.resolvePlayerHit = function (a) {
    const p = this.player;
    const spec = a.spec;
    const hitY = feetY(p.z) - 58;
    let any = false;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = (e.x - p.x) * p.face;
      const dz = Math.abs(e.z - p.z);
      // a shouma in his hand is longer and heavier than his fist, and it is on a clock
      const wReach = p.weaponT > 0 ? 16 : 0;
      const wDmg = p.weaponT > 0 ? 1.5 : 1;
      if (dx > -16 && dx < spec.range + wReach + (e.def.low ? 8 : 0) && dz < spec.zt) {
        // A parry opens the man: the next blow inside that window lands materially harder, once.
        // This is what makes the risky play the rewarding one - a held block is safe and slow, a
        // timed parry turns the fight. It is gated on punishT, which only a parry sets; a block
        // never touches it, so a guarded hit can never become a counter.
        const counter = p.counterReady && !FM.NO_COUNTER;
        const mul = counter ? (FM.COUNTER_MUL || 2.8) : 1;
        this.hitEnemy(e, spec.dmg * wDmg * mul, { kb: spec.kb, knockdown: !!spec.knockdown, hs: spec.hs });
        if (counter) {
          p.counterReady = false;         // one counter per parry: it is a window, not a stance
          this.stats.counters = (this.stats.counters || 0) + 1;
          this.addText(e.x, feetY(e.z) - (e.def.h || 126) - 20, 'رد', '#9ef7c4', 15, e);
        }
        any = true;
      }
    }
    // break crates
    for (const c of this.props) {
      if (c.broken || c.kind !== 'crate') continue;
      const dx = (c.x - p.x) * p.face;
      if (dx > -14 && dx < spec.range + 6 && Math.abs(c.z - p.z) < 0.16) {
        c.broken = true;
        this.stats.crates++;
        this.addParticles(c.x, feetY(c.z) - 20, 12, '#c98b4b', 1.2, 2.8);
        this.hitstop = Math.max(this.hitstop, 0.06);
        Sfx.hit(0.5, 'heavy');
        const drop = this.rng();
        if (drop < 0.75) this.dropPickup(c.x, c.z, drop < 0.34 ? 'shouma' : null);
        any = true;
      }
    }
    if (!any) {
      // whiff: small air puff
      this.addParticles(p.x + p.face * 40, hitY, 3, 'rgba(255,255,255,0.5)', 0.5, 2);
    }
  };

  /* ---------------- enemies ---------------- */
  Engine.prototype.updateEnemies = function (dt) {
    const p = this.player;
    // fairness: only a limited number of enemies may swing at once
    let activeAttackers = 0;
    for (const e of this.enemies) if (!e.dead && (e.state === 'wind' || e.state === 'act')) activeAttackers++;
    for (const e of this.enemies) {
      e.animT += dt;
      if (e.dead) { e.dying += dt; continue; }
      if (e.specialCd > 0) e.specialCd -= dt;
      if (e.stun > 0) { e.stun -= dt; if (e.stun <= 0 && e.state === 'stun') { e.state = 'chase'; e.t = 0; } }

      // knockback
      if (e.kbx) { e.x += e.kbx * dt; e.kbx *= 0.85; if (Math.abs(e.kbx) < 2) e.kbx = 0; }

      const dxp = p.x - e.x;
      const dist = Math.abs(dxp);
      const dz = p.z - e.z;

      if ((e.state === 'wind' || e.state === 'act' || e.state === 'rec') && !e.atk) { e.state = 'chase'; e.t = 0; }

      switch (e.state) {
        case 'enter': {
          e.t += dt;
          const target = dxp > 0 ? ARENA_L + 40 : ARENA_R - 40;
          const dir = sign(target - e.x);
          e.x += dir * e.def.spd * 1.15 * dt;
          e.face = dir;
          e.walkPhase += dt * 9;
          // and a man who cannot reach the mark - blocked, shoved, or spawned past it - joins the
          // fight anyway rather than walking at it forever. A wave may never depend on a walk-in
          // arriving somewhere exact.
          const arrived = (dir > 0 && e.x >= target) || (dir < 0 && e.x <= target);
          if (arrived || (e.t > 2.5 && !FM.LEGACY_ENTER)) { e.state = 'chase'; e.t = 0; }
          break;
        }
        case 'chase': {
          if (p.dead) break;
          e.t += dt;
          if (e.throwCd > 0) e.throwCd -= dt;
          e.face = sign(dxp) || e.face;
          const wantRange = e.def.spacing || (e.def.ranged ? 150 : e.def.range * 0.78);
          const speed = e.def.spd * (e.enraged ? 1.25 : 1);
          let mvx = 0, mvz = 0;
          const wantX = p.x + e.side * wantRange;
          const dWant = wantX - e.x;
          if (Math.abs(dWant) > 8) mvx = sign(dWant);
          if ((e.def.ranged && dist < 90) || (e.def.spacing && dist < 78)) mvx = -sign(dxp);
          // close to the player's lane once close in x: an enemy that hovers
          // one lane away can never reach, and the wave would never end
          // the near edge of the street is where the thumbs are: a man who walks past z=0.52 stands
          // behind the dodge pill and the button cluster, and his body disappears while his head
          // stays visible - a floating head over a button. The floor the fight uses stops there.
          const wantZ = clamp(Math.abs(dxp) < e.def.range + 30 ? p.z : p.z + e.zOff, 0.06, 0.52);
          if (Math.abs(wantZ - e.z) > 0.04) mvz = sign(wantZ - e.z);
          // separation from other enemies (a boss is not shoved around by his own men)
          for (const o of this.enemies) {
            if (o === e || o.dead) continue;
            const d = Math.abs(o.x - e.x);
            if (d < 34 && Math.abs(o.z - e.z) < 0.16) mvx -= sign(o.x - e.x) * (d < 18 ? 1.6 : 0.9);
          }
          e.x += mvx * speed * dt;
          e.z = clamp(e.z + mvz * e.def.spz * dt, 0.05, 0.52);
          e.x = clamp(e.x, ARENA_L + 14, ARENA_R - 14);
          if (mvx || mvz) e.walkPhase += dt * 8;
          // attack decision
          const canAttack = e.x > ARENA_L - 4 && e.x < ARENA_R + 4;
          const inRange = dist < e.def.range + 12 && Math.abs(dz) < 0.24;
          const rangedReady = e.def.ranged && dist > 80 && dist < e.def.range && Math.abs(dz) < 0.3 && e.specialCd <= 0;
          // backing off used to be a free answer to everything on the street. a rock reaches, and
          // the throw is telegraphed for 0.6s, so the answer is guard or dodge, not distance
          const throwReady = e.def.throwWind && dist > 105 && Math.abs(dz) < 0.3 && e.throwCd <= 0;
          const chargeLoaded = e.def.general && e.chargeCd <= 0;
          // FM.NO_SWING / FM.SWING_NOW exist for qa/check-opening.js: the gate on the first blow
          // has to be provable in both directions - a street where nobody swings, and a street
          // where everybody swings the instant he exists - and neither can be produced by tuning.
          if (!FM.NO_SWING && canAttack && !chargeLoaded && (inRange || rangedReady || throwReady)) {
            if (activeAttackers < this.permits && this.attackGap <= 0) {
              activeAttackers++;
              e.token = true;
              e.state = 'wind'; e.t = 0;
              Sfx.tell();
              e.atk = { spec: throwReady
                ? { wind: e.def.throwWind, act: 0.06, rec: 0.5, dmg: e.def.throwDmg, range: 240, throwIt: true }
                : { wind: e.def.wind, act: e.def.act, rec: e.def.rec, dmg: e.def.dmg, range: e.def.range }, hit: false };
              if (e.def.ranged) e.specialCd = 2.4;
              if (throwReady) e.throwCd = e.def.throwCd;
              this.attackGap = this.gapBase || 0.8;
            }
          }
          break;
        }
        case 'wind': {
          e.t += dt;
          e.face = sign(dxp) || e.face;
          if (e.def.lunge) {
            const lk = clamp(e.t / e.atk.spec.wind, 0, 1);
            e.x += e.face * 200 * lk * dt;
            e.x = clamp(e.x, ARENA_L + 12, ARENA_R - 12);
            e.walkPhase += dt * 10;
          }
          if (e.t >= e.atk.spec.wind) {
            if (e.atk.spec.charge) { e.state = 'charge'; e.t = 0; }
            else { e.state = 'act'; e.t = 0; }
          }
          break;
        }
        case 'act': {
          e.t += dt;
          if (!e.atk.hit && e.t >= 0.02) {
            e.atk.hit = true;
            if (e.def.ranged || (e.atk.spec && e.atk.spec.throwIt)) {
              this.spawnProjectile(e, e.atk.spec && e.atk.spec.throwIt ? e.atk.spec.dmg : null);
            } else {
              const inFront = (p.x - e.x) * e.face > -20;
              if (inFront && Math.abs(p.x - e.x) < e.atk.spec.range + 10 && Math.abs(p.z - e.z) < 0.22) {
                this.hitPlayer(e.def.dmg, e.x, { source: e });
              }
            }
          }
          if (!e.atk) { e.t = 0; break; }
          if (e.t >= e.atk.spec.act) { e.state = 'rec'; e.t = 0; }
          break;
        }
        case 'rec': {
          e.t += dt;
          if (e.t >= e.atk.spec.rec) {
            e.state = 'chase'; e.t = 0; e.atk = null; e.token = false;
          }
          break;
        }
        case 'charge': {
          e.t += dt;
          e.x += e.face * 430 * dt;
          e.walkPhase += dt * 16;
          // The charge is the one blow the street tells you about, and stepping out of its lane is
          // the dodge it advertises - so its lane has to be narrower than the room the player has.
          // At 0.2 a general who squared up anywhere past the middle of the street could not be
          // stepped out of at all: the player's depth tops out at 0.52, leaving 0.12 of daylight.
          if (!e.atk.hit && !p.dead && Math.abs(p.x - e.x) < 28 && Math.abs(p.z - e.z) < 0.10) {
            e.atk.hit = true;
            this.hitPlayer(e.atk.spec.dmg, e.x, { source: e });
          }
          const wall = e.x <= ARENA_L + 18 || e.x >= ARENA_R - 18;
          if (wall || e.t > 1.1) {
            e.x = clamp(e.x, ARENA_L + 18, ARENA_R - 18);
            if (wall) {
              e.state = 'stun'; e.t = 0; e.stun = 1.25;
              this.shake = Math.max(this.shake, 4);
              Sfx.hit();
              this.addText(e.x, feetY(e.z) - e.def.h - 8, 'اتخبط في الحيطة', '#ffd166', 13);
            } else { e.state = 'chase'; e.t = 0; }
            e.atk = null; e.token = false;
          }
          break;
        }
        case 'hurt': {
          e.t += dt;
          if (e.t > 0.26) { e.state = 'chase'; e.t = 0; e.token = false; }
          break;
        }
        case 'down': {
          e.t += dt;
          // he stays on the floor long enough to be seen getting up: the rise is drawn, not popped
          if (e.t > 0.62) { e.state = 'chase'; e.t = 0; e.token = false; }
          break;
        }
        case 'stun': {
          e.t += dt;
          if (e.t > 1.0) { e.state = 'chase'; e.t = 0; }
          break;
        }
      }
      // FM.SWING_NOW (qa/check-opening.js --burst): every man commits to a blow on his first frame,
      // from whatever state he is in. The gate on the first swing must be able to go red in this
      // direction as well as in the silent one, or it is only half a gate.
      if (FM.SWING_NOW && !e.atk && e.state !== 'wind' && e.state !== 'act' && e.state !== 'charge' && e.state !== 'stun' && e.state !== 'down') {
        e.state = 'wind'; e.t = 0;
        e.atk = { spec: { wind: e.def.wind, act: e.def.act, rec: e.def.rec, dmg: e.def.dmg, range: e.def.range }, hit: false };
      }
      e.x = clamp(e.x, ARENA_L + 2, ARENA_R - 2);

      // boss specials
      if (e.def.boss && !p.dead && e.def.general) {
        // a different fight, not a bigger one: the charge is his only attack that matters, and the
        // answer is to step out of the lane, not to trade. Parrying it works too, and pays more.
        e.chargeCd = (e.chargeCd == null ? 4.2 : e.chargeCd) - dt;
        if (!FM.NO_SWING && e.chargeCd <= 0 && e.state !== 'charge' && e.state !== 'wind' && e.state !== 'act' && e.state !== 'stun') {
          // a charge with the wall at his back is a charge into the wall: he waits for room instead
          const dir = sign(p.x - e.x) || e.face;
          const room = dir < 0 ? (e.x - (ARENA_L + 18)) : ((ARENA_R - 18) - e.x);
          if (room > 70) { this.generalCharge(e); e.chargeCd = 5.6; }
          else { e.chargeCd = 0.8; }
        }
        const ghf = e.hp / e.maxHp;
        if (ghf < 0.5 && e.phase === 0) { e.phase = 1; e.enraged = true; }
      } else if (e.def.boss && !p.dead) {
        e.specialCd -= dt;
        // a boss you can only out-damage is a war of attrition: he shows the same telegraphed
        // slam on a clock, and parrying it is the punish window
        e.slamCd = (e.slamCd == null ? 4.5 : e.slamCd) - dt;
        if (e.slamCd <= 0 && e.state !== 'wind' && e.state !== 'act') { this.bossSlam(e); e.slamCd = 4.5; }
        const hpFrac = e.hp / e.maxHp;
        if (hpFrac < 0.6 && e.phase === 0) { e.phase = 1; this.bossSlam(e); }
        if (hpFrac < 0.3 && e.phase === 1) { e.phase = 2; this.bossSlam(e); this.summonAdds(e); }
      }
    }
    // bodies do not merge: every fighter keeps a minimum gap from every other, resolved after they
    // have all moved, so a crowd reads as men standing next to each other instead of one creature
    // with several heads. The gap is about a body's width, so shoulders can touch and silhouettes
    // cannot merge. A man mid-swing, stunned or on the floor is left alone: shoving him would move
    // the hitbox his swing was aimed with, and his punch would whiff for no visible reason.
    // 'enter' is in this list because two men walking to the same point push each other apart by
    // exactly the amount they walk, which is a deadlock, not a crowd: measured on seed 4242 with two
    // thugs entering from the left, they sat 44 px apart - one body width - for 130 s, never reached
    // the target, never left 'enter', and the wave could not end. A man walking in is not a man to
    // be shoved; the separation picks them up again the moment they are chasing.
    const STUCK = f => f.dead || f.state === 'dying' || f.state === 'down' || f.state === 'wind'
      || f.state === 'act' || f.state === 'stun' || (f.state === 'enter' && !FM.LEGACY_ENTER);
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (STUCK(a)) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (STUCK(b)) continue;
        if (Math.abs(a.z - b.z) > 0.2) continue;
        const need = 44 + (a.def && a.def.low ? 18 : 0) + (b.def && b.def.low ? 18 : 0) - Math.abs(b.x - a.x);
        if (need > 0) {
          const dir = b.x >= a.x ? 1 : -1;
          a.x = clamp(a.x - dir * need * 0.5, ARENA_L + 2, ARENA_R - 2);
          b.x = clamp(b.x + dir * need * 0.5, ARENA_L + 2, ARENA_R - 2);
        }
      }
    }
    // the near edge of the street is where the thumbs are. One clamp, applied every frame after all
    // movement, is the whole rule: nobody - player included - stands deep enough for the dodge pill or
    // the button cluster to cover his body. Clamping only the walking path was not enough: spawn and
    // knockback set depth too, which is how a head ended up floating above a button.
    for (const e of this.enemies) if (e.z > 0.52) e.z = 0.52;
    if (this.player.z > 0.52) this.player.z = 0.52;
    // cleanup
    this.enemies = this.enemies.filter(e => !(e.dead && e.dying > 1.6));
  };

  // Restart takes two taps. The first arms it for 2.2 s and the panel says so; the second spends
  // it. A thumb that lands on the wrong button at the end of a run cannot throw the run away.
  Engine.prototype.tapRestart = function () {
    if (this.quitConfirm > 0) { this.quitConfirm = 0; return true; }
    this.quitConfirm = 2.2;
    return false;
  };

  Engine.prototype.bossSlam = function (e) {
    const p = this.player;
    e.state = 'wind'; e.t = 0; e.token = false;
    Sfx.tell();
    e.atk = { spec: { wind: 0.85, act: 0.2, rec: 0.7, dmg: 30, range: 120, slam: true }, hit: false };
    this.addText(e.x, feetY(e.z) - e.def.h - 20, 'قصف!', '#ff9f43', 18);
    this.shake = Math.max(this.shake, 4);
    Sfx.horn();
  };

  Engine.prototype.generalCharge = function (e) {
    const p = this.player;
    // 0.62 s of wind-up, the same tell the street already uses for every other blow, and then the
    // dash: long enough that a player who moves out of the lane is out of it, not lucky
    e.state = 'wind'; e.t = 0; e.token = true;
    // he squares up on the player's lane, but never so near the near edge that the step out of it
    // has nowhere to go: from 0.40 the player still has 0.12 of street to step into, and the
    // 0.62 s tell is the time to do it
    e.z = clamp(p.z, 0.16, 0.40);
    e.face = sign(p.x - e.x) || e.face;
    e.atk = { spec: { wind: 0.62, act: 1.1, rec: 0.4, dmg: e.def.dmg + 3, range: 999, charge: true }, hit: false, t: 0 };
    Sfx.tell();
    this.addText(e.x, feetY(e.z) - e.def.h - 20, 'هجم!', '#ff9f43', 18);
    this.shake = Math.max(this.shake, 3);
  };

  Engine.prototype.summonAdds = function (e) {
    for (let i = 0; i < 2; i++) {
      const n = makeEnemy('thug', this.wave, this.rng);
      n.x = e.x + (i ? 50 : -50);
      n.z = 0.2 + this.rng() * 0.3;
      n.state = 'chase';
      this.enemies.push(n);
    }
    this.addText(e.x, feetY(e.z) - e.def.h - 40, 'نادي أصحابه!', '#ffd166', 15);
  };

  Engine.prototype.spawnProjectile = function (e, dmg) {
    const p = this.player;
    this.projectiles.push({
      x: e.x + e.face * 20, z: clamp((dmg === null ? p.z : p.z), 0.05, 0.74), face: e.face, live: true,
      vx: e.face * 430, t: 0, dmg: dmg || e.def.dmg, spin: 0
    });
    Sfx.whoosh();
  };

  Engine.prototype.updateProjectiles = function (dt) {
    const p = this.player;
    for (const pr of this.projectiles) {
      if (!pr.live) continue;
      pr.t += dt; pr.x += pr.vx * dt; pr.spin += dt * 22;
      if (pr.x < -30 || pr.x > W + 30) pr.live = false;
      const hit = Math.abs(pr.x - p.x) < 20 && Math.abs(pr.z - p.z) < 0.2;
      if (hit && !p.dead) {
        pr.live = false;
        if (p.iframes > 0) continue;
        this.hitPlayer(pr.dmg, pr.x - pr.face * 30, { proj: true });
      }
    }
    this.projectiles = this.projectiles.filter(pr => pr.live);
  };

  Engine.prototype.updatePickups = function (dt) {
    const p = this.player;
    for (const k of this.pickups) {
      k.t += dt; k.life -= dt;
      if (Math.abs(k.x - p.x) < 24 && Math.abs(k.z - p.z) < 0.2 && !p.dead) {
        if (k.kind === 'foul') { p.hp = Math.min(p.maxHp, p.hp + 18); this.addText(k.x, feetY(k.z) - 40, '+18 صحة', '#8ef0a4', 14); }
        else if (k.kind === 'shouma') {
          p.weaponT = 25;
          this.addText(k.x, feetY(k.z) - 40, 'شومة!', '#ffd166', 16);
        }
        else { p.energy = Math.min(p.maxEnergy, p.energy + 34); this.addText(k.x, feetY(k.z) - 40, '+34 طاقة', '#9ad4ff', 14); }
        k.life = 0; this.stats.pickups++; Sfx.coin();
      }
    }
    this.pickups = this.pickups.filter(k => k.life > 0);
  };

  Engine.prototype.updateParticles = function (dt) {
    for (const q of this.particles) {
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += q.g * dt; q.vx *= 0.97;
    }
    this.particles = this.particles.filter(q => q.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter(r => r.life > 0);
    for (const sp of this.sparks) sp.life -= dt;
    this.sparks = this.sparks.filter(sp => sp.life > 0);
    for (const t of this.texts) {
      t.life -= dt;
      if (t.follow && !t.follow.dead) {
        // ride with the body it belongs to, so a number never hangs in the air
        t.x = t.follow.x;
        const fh = (t.follow.state === 'down' || t.follow.state === 'dying') ? 46 : (t.follow.def.h || 126);
        t.y = feetY(t.follow.z) - fh - 22 - t.line * 18 - (0.62 - t.life) * 20;
      } else {
        t.y += t.vy * dt; t.vy *= 0.90;
      }
    }
    // no two damage numbers ever share a spot: the newer one steps up a line
    const dmgT = this.texts.filter(t => t.follow);
    for (let i = 0; i < dmgT.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = dmgT[i], b = dmgT[j];
        if (Math.abs(a.x - b.x) < 22 && Math.abs(a.y - b.y) < 15) a.y = b.y - 17;
      }
    }
    this.texts = this.texts.filter(t => t.life > 0);
  };

  /* ---------------- main step ---------------- */
  Engine.prototype.step = function (dt) {
    if (this.quitConfirm > 0) this.quitConfirm = Math.max(0, this.quitConfirm - dt);
    if (this.state === 'dying') {
      const p = this.player;
      this.dyingT -= dt;
      p.dying = Math.min(1, p.dying + dt / 0.62);
      p.t += dt;
      this.time += dt;
      this.updateEnemies(dt * 0.22);        // the street does not stop the instant he does
      this.updateProjectiles(dt * 0.22);
      this.updateParticles(dt * 0.45);
      this.tickFlash(dt);
      this.tickBanner(dt);
      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
      if (this.dyingT <= 0) { this.state = 'gameover'; this.wavePhase = 'idle'; }
      return;
    }
    if (this.state === 'title' || this.state === 'upgrade' || this.state === 'gameover' || this.state === 'victory' || this.state === 'paused') {
      this.tickBanner(dt);
      this.time += 0;
      if (this.state === 'upgrade' && this.bot) this.chooseUpgrade(0);
      return;
    }
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      this.updateParticles(dt * 0.25);
      this.tickFlash(dt);          // wall-clock: a frozen or slowed world never stretches the flash
      return;
    }

    const scale = (this.slowmo > 0 ? 0.4 : 1) * (this.debugScale || 1);
    if (this.slowmo > 0) this.slowmo -= dt;
    const d = dt * scale;
    this.time += d;
    if (this.comboTimer > 0) { this.comboTimer -= d; if (this.comboTimer <= 0) this.combo = 0; }
    if (this.combo !== this._comboHeard) { this._comboHeard = this.combo; Sfx.setIntensity(this.combo); }
    if (this.shake > 0) this.shake *= 0.88;
    if (this.punch > 0) this.punch = Math.max(0, this.punch - dt * 0.42);
    if (this.flashScreen > 0) this.flashScreen -= dt * 2.4;
    this.tickFlash(dt);
    if (this.hurtT > 0) this.hurtT -= dt;
    if (this.attackGap > 0) this.attackGap -= d;
    if (this.dodgeCd > 0) this.dodgeCd -= dt;
    this.tickBanner(dt);

    if (this.script) this.applyScript();       // the scripted channel is read like any other input
    if (this.bot) { this.botPerceive(); this.applyBot(d); }

    this.updatePlayer(d);
    this.updateEnemies(d);
    this.separatePlayer();
    this.updateProjectiles(d);
    this.updatePickups(d);
    this.updateParticles(d);
    this.updateWave(d);
    // the moment the run passes the record it started from. once per run, said where the player is
    // looking, because the two numbers that prove it live in opposite corners of the screen
    if (!this.recordBeat && this.bestAtStart > 0 && this.score > this.bestAtStart) {
      this.recordBeat = true;
      this.addText(this.player.x, feetY(this.player.z) - 74, 'رقم جديد', '#ffe27a', 19);
      const t = this.texts[this.texts.length - 1];
      if (t) { t.life = 1.5; t.max = 1.5; t.vy = -14; }
    }
  };

  // one number for "how many are left in this wave": enemies on their feet plus the ones still queued
  Engine.prototype.remaining = function () {
    let n = 0;
    for (const e of this.enemies) if (!e.dead) n++;
    if (this.wavePhase === 'spawn' && this.waveQueue) for (const q of this.waveQueue) if (!q.done) n++;
    return n;
  };

  Engine.prototype.updateWave = function (dt) {
    if (this.wavePhase === 'spawn') {
      this.waveTimer += dt;
      for (const q of this.waveQueue) {
        if (!q.done && this.waveTimer >= q.delay) {
          q.done = true;
          const en = makeEnemy(q.type, this.wave, this.rng);
          // The thrower's slipper is what ends a first run: measured on r133, a player who taps punch
          // and walks at the nearest man but never guards loses his last 8 hp to the slipper in wave 2
          // and never sees a second upgrade. He stands outside the player's reach, and no number
          // reaches that - halving his damage and lengthening his tell changed nothing. So in wave 2
          // he does not throw at all: he closes and fights with his hands, and the throw arrives in
          // wave 3, after the line about the second man has taught the player to guard.
          // FM.LEGACY_WAVE2 gives the r133 thrower back for qa/check-firstrun.js's control.
          if (this.wave === 2 && !this.endless && q.type === 'thrower' && !FM.LEGACY_WAVE2) {
            en.def = Object.assign({}, en.def, { ranged: false, throwCd: 1e9, range: 36 });
          }
          // Measured on r142, same 40 seeds: 0 of 40 die in wave 2 and the average death wave is
          // 3.83. What is NOT true is that softening his numbers did anything - halving his damage
          // and lengthening his tell left the deaths byte-identical, because his danger is where he
          // stands, not how hard he hits. qa/check-firstrun.js holds both halves.
          this.spawnN = (this.spawnN || 0) + 1;
          en.side = (this.spawnN % 2 === 1) ? -1 : 1;
          // a shirt off the same rack: four thugs in identical clothes read as one man copied, and
          // the number is taken from the spawn counter, not from rng, so the balance stream is
          // untouched. (Two of them used to be the same colour as the player's attacker in a pile.)
          en.variant = this.spawnN % 4;
          en.zOff = ((this.spawnN >> 1) % 2 === 1 ? 0.13 : -0.13);
          this.enemies.push(en);
        }
      }
      const alive = this.enemies.some(e => !e.dead);
      const pending = this.waveQueue.some(q => !q.done);
      if (!pending && !alive) this.waveCleared();
    } else if (this.wavePhase === 'clear') {
      this.waveTimer += dt;
      if (this.waveTimer > this.clearDelay) {
        this.wavePhase = 'idle';
        if (this.wave >= WAVES.length && !this.endless) { this.state = 'victory'; this.best = Math.max(this.best, this.score); return; }
        this.offerUpgrades();
      }
    }
  };

  /* ---------------- bot (drives the automated balance run) ---------------- */
  // what the bot is allowed to know: a snapshot of the street, kept 250ms behind.
  // it still acts on the current frame, so a decision made on stale news lands late.
  Engine.prototype.botPerceive = function () {
    const snap = { t: this.time, e: [], pr: [] };
    for (const e of this.enemies) {
      snap.e.push({ dead: e.dead, x: e.x, z: e.z, state: e.state, t: e.t,
        range: e.def.range, wind: (e.atk && e.atk.spec) ? e.atk.spec.wind : 0,
        throwIt: !!(e.atk && e.atk.spec && e.atk.spec.throwIt), isEnemy: true });
    }
    for (const pr of this.projectiles) snap.pr.push({ x: pr.x, z: pr.z });
    this.botHist.push(snap);
    const cutoff = this.time - this.botLag;
    while (this.botHist.length && this.botHist[0].t <= cutoff) this.botSeen = this.botHist.shift();
    if (!this.botSeen) this.botSeen = snap;
  };

  Engine.prototype.applyBot = function (dt) {
    const p = this.player;
    const inp = this.input;
    inp.x = 0; inp.z = 0; inp.punch = false; inp.heavy = false; inp.block = false;
    if (p.dead) return;
    const seen = this.botSeen || { e: [], pr: [] };

    // 1) nearest live enemy that is actually inside the arena, as he saw it
    let tgt = null, bd = 1e9;
    for (const e of seen.e) {
      if (e.dead) continue;
      if (e.x < ARENA_L - 12 || e.x > ARENA_R + 12) continue;
      const d = Math.abs(e.x - p.x) + Math.abs(e.z - p.z) * 140;
      if (d < bd) { bd = d; tgt = e; }
    }

    // 2) is something about to land, judged on the delayed picture
    const mid = this.botSkill === 'mid';
    let danger = null, incoming = false, dodgeAt = null, soonest = 9;
    if (this.botGuardHold > 0) this.botGuardHold -= dt;
    for (let i = 0; i < seen.e.length; i++) {
      const e = seen.e[i];
      if (mid) {
        // one coin per attack, not per frame: he commits before he knows how it lands
        if (e.state === 'wind' && this.botLast[i] !== 'wind') {
          this.botFlip[i] = this.botRng() < this.botGuard;
          this.botFlipD[i] = this.botDodge > 0 && this.botRng() < this.botDodge;
        }
        this.botLast[i] = e.state;
      }
      if (e.dead) continue;
      // a rock is in the air the moment the wind-up starts, and it arrives long after the guard
      // would have come down: hold it through the flight
      if (e.throwIt) this.botGuardHold = Math.max(this.botGuardHold, 0.9);
      const dx = Math.abs(e.x - p.x), dz = Math.abs(e.z - p.z);
      if (dz > 0.22 || dx > e.range + 34) continue;
      if (mid) {
        if (!this.botFlip[i]) {
          // he is not guarding this one; if he chose to move, that is a dodge, not a free hit
          const soon = e.state === 'act' || (e.state === 'wind' && e.wind && (e.wind - e.t) < PSTAT.dodgeTime + 0.04 + this.botLag);
          if (this.botFlipD[i] && soon && dx < e.range + 26 && dz < 0.22) { dodgeAt = e; break; }
          continue;                                     // this one he decided to eat
        }
        if (e.state === 'wind' || e.state === 'act') { danger = e; break; }   // guard up early, no timing
        continue;
      }
      if (!mid && (e.state === 'wind' || e.state === 'act')) {
        incoming = true;
        // how long until this blow actually lands. "incoming" was a yes/no, so with four men on
        // the street the perfect bot saw an incoming blow on nearly every frame and spent the
        // fight waiting: measured on r144 it threw 10.4 hits a campaign against 18.1 for the rung
        // that never guards. A good player punches into a wind-up that cannot reach him in time.
        const left = e.state === 'act' ? 0 : Math.max(0, (e.wind || 0) - e.t);
        if (left < soonest) soonest = left;
      }
      if (e.state === 'act') { danger = e; break; }
      if (e.state === 'wind' && e.wind) {
        // he presses guard so the block has been up for just under a parry window when the blow
        // lands. the picture is botLag old, so the threshold carries that delay: without it the
        // guard goes up a frame before the hit and parries by luck, not by timing
        const left = e.wind - e.t;
        // how far ahead of the blow the guard goes up. The default is just inside the parry window,
        // which is the player who times it. A player who guards correctly but does not parry raises
        // it a little earlier - a real reaction, not a guess - and eats a small chip instead of a
        // parry. That is the arm this parameter exists to measure.
        const lead = this.botGuardLead == null ? PSTAT.parryWindow + p.parryBonus - 0.01 : this.botGuardLead;
        if (left < lead + this.botLag) { danger = e; break; }
      }
    }
    if (!danger) {
      for (const pr of seen.pr) {
        if (Math.abs(pr.x - p.x) < 64 && Math.abs(pr.z - p.z) < 0.2) { danger = pr; break; }
      }
    }
    // the no-guard player steps out of what he decided not to block
    if (dodgeAt) { if (this.tryDodge(sign(p.x - dodgeAt.x) || 1, 0)) return; }
    // the slam is telegraphed for 0.85s and hits for 20: a good player steps out of it, he does
    // not guard it. the dodge is the same call the scripted input channel makes
    if (!mid && danger && danger.isEnemy && danger.wind >= 0.7 && (danger.wind - danger.t) < 0.34) {
      if (this.tryDodge(sign(p.x - danger.x) || 1, 0)) return;
    }
    // A human does not hold guard forever: with four men swinging there is always one inside the
    // parry window, and a bot that guards every time stands there parrying until the clock runs out.
    // Measured: a wave that never ended, 100 s of guard with the player on 27 hp and not one punch
    // thrown. After a beat of pure defence he commits to a trade instead.
    const mustAttack = !FM.botNeverCommits && this.botHold > 1.1;
    // a man on the floor, or a parry's punish window, is a free hit: take it instead of guarding,
    // whatever else is winding. This is the whole point of timing a parry, and a bot that blocks
    // through its own opening is not measuring the design.
    const openMan = tgt && (seen.e.some(e => !e.dead && e.state === 'down') || p.punishT > 0);
    if (openMan && !mid && Math.abs(tgt.x - p.x) < COMBO[0].range + 6 && Math.abs(tgt.z - p.z) < 0.18) {
      p.face = sign(tgt.x - p.x) || p.face;
      this.botHold = 0;
      if (p.energy >= p.heavyCost && this.rng() < 0.5) inp.heavy = true; else inp.punch = true;
      return;
    }
    if (!mid && this.botGuardHold > 0 && !mustAttack) { inp.block = true; this.botHold += dt; return; }
    if (danger && !mustAttack) {
      if (danger.isEnemy) p.face = sign(danger.x - p.x) || p.face;
      inp.block = true;
      this.botHold += dt;
      return;
    }

    if (!tgt) { if (Math.abs(p.x - 180) > 10) inp.x = sign(180 - p.x); return; }

    // a punch that is already out cannot be turned into a guard, so the good player does not
    // start one into a wind-up he can see: he waits the quarter second and hits after it
    if (p.punishT > 0) p.punishT -= dt;
    // he waits only for a blow that can actually arrive before his own punch does. The punch's
    // wind-up is COMBO[0].wind and the act is 0.07 s, so anything further out than that is a free
    // hit; a downed man is a free hit whatever else is winding, and a parry's punish window is
    // exactly the moment this rung exists to take.
    const freeHit = (seen.e.some(e => !e.dead && e.state === 'down')) || p.punishT > 0;
    const tooLate = soonest < COMBO[0].wind + COMBO[0].act + this.botLag;
    if (incoming && !mustAttack && !freeHit && tooLate) { if (tgt) p.face = sign(tgt.x - p.x) || p.face; return; }

    const dx = tgt.x - p.x, dz = tgt.z - p.z;
    const reach = COMBO[0].range - 6;
    if (Math.abs(dx) < reach && Math.abs(dz) < 0.13) {
      p.face = sign(dx) || p.face;
      this.botHold = 0;
      if (p.energy >= p.heavyCost && this.rng() < 0.5) inp.heavy = true;
      else inp.punch = true;
      return;
    }
    if (Math.abs(dx) > 4) inp.x = sign(dx);
    if (Math.abs(dz) > 0.04) inp.z = sign(dz);
  };

  global.FM = FM;
  if (typeof module !== 'undefined' && module.exports) module.exports = FM;
})(typeof window !== 'undefined' ? window : globalThis);
