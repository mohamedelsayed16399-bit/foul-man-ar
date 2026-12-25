/* =====================================================================
   Rendering: everything is drawn with paths. No image assets.
   ===================================================================== */
(function (global) {
  'use strict';
  const FM = global.FM;
  const { W, H, clamp, lerp, sign, feetY, depthScale } = FM;

  // The camera shake used Math.random: two calls per frame in the browser, none in a headless harness
  // with no renderer, so the same seed drew two different worlds. It is now a pure function of the
  // game clock - the same instant always gives the same offset, whatever order the frames arrived in,
  // so a picture is a function of the state rather than of how many frames have gone by.
  function shakeNoise(t) {
    const v = Math.sin(t * 91.7 + 12.9898) * 43758.5453;
    return v - Math.floor(v);
  }
  FM.shakeNoise = shakeNoise;
  const TAU = Math.PI * 2;

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  const mixCache = new Map();
  function mixWhite(hex, k) {
    const key = hex + '|' + (k * 10 | 0);
    let v = mixCache.get(key);
    if (v) return v;
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const m = (c) => Math.round(c + (255 - c) * k);
    v = 'rgb(' + m(r) + ',' + m(g) + ',' + m(b) + ')';
    if (mixCache.size < 400) mixCache.set(key, v);
    return v;
  }

  function mixHex(a, b, k) {
    const key = 'm' + a + b + ((k * 20) | 0);
    let v = mixCache.get(key);
    if (v) return v;
    const na = parseInt(a.slice(1), 16), nb = parseInt(b.slice(1), 16);
    const ch = sh => Math.round(((na >> sh) & 255) + (((nb >> sh) & 255) - ((na >> sh) & 255)) * k);
    v = 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')';
    if (mixCache.size < 400) mixCache.set(key, v);
    return v;
  }

  const PAL = {
    player: { skin: '#c98b5e', skin2: '#a76f45', shirt: '#f6f1e6', shirt2: '#d8d0bd', pants: '#3a4a66', pants2: '#2b3750', shoe: '#efefe9', accent: '#d33a3a', hair: '#3a2820', dark: '#1a1113' },
    thug: { skin: '#b57b4f', skin2: '#8e5c37', shirt: '#a03844', shirt2: '#7a2733', pants: '#38425c', pants2: '#28303f', shoe: '#4a4a4a', accent: '#e8c27a', hair: '#2c2019', dark: '#160f10' },
    brute: { skin: '#c08a5a', skin2: '#96673d', shirt: '#5d3f7a', shirt2: '#452c5c', pants: '#4b3162', pants2: '#392449', shoe: '#332a24', accent: '#c9a227', hair: '#141010', dark: '#150f12' },
    saes:  { skin: '#a8763f', skin2: '#84552a', shirt: '#2e6fa8', shirt2: '#1f527f', pants: '#33323c', pants2: '#24232b', shoe: '#c9c3b4', accent: '#e8e2d2', hair: '#1b1512', dark: '#131013' },
    thrower: { skin: '#a97449', skin2: '#845430', shirt: '#2f6b52', shirt2: '#23503d', pants: '#3b3b46', pants2: '#2a2a33', shoe: '#d8d3c6', accent: '#f2b544', hair: '#1a1410', dark: '#141013' },
    boss: { skin: '#bb7f4e', skin2: '#925c33', shirt: '#a3242f', shirt2: '#7c1721', pants: '#3c3446', pants2: '#2b2533', shoe: '#242430', accent: '#f5c542', hair: '#12100f', dark: '#140e10' },
    // the second boss wears the dark olive of the men who own the street, with the same gold on him
    general: { skin: '#a9743f', skin2: '#82552b', shirt: '#3d4a2a', shirt2: '#2a341c', pants: '#2e3038', pants2: '#20222a', shoe: '#1d1d24', accent: '#e8c27a', hair: '#191410', dark: '#120d0c' }
  };
  // A few shirts per type, picked per enemy at spawn: four identical men around the player read as
  // one man copied four times. Same muted palette family, so a street still reads as one gang.
  // thug gets four so the four men a wave can put around you are four different shirts.
  const VARIANTS = {
    thug:    [['#a03844', '#7a2733'], ['#8f4a2a', '#6b341c'], ['#5c3a52', '#44293c'], ['#2f5f52', '#234a3f']],
    saes:    [['#2e6fa8', '#1f527f'], ['#2f6f6a', '#20514d'], ['#4a4a86', '#353564']],
    brute:   [['#5d3f7a', '#452c5c'], ['#6a3a3a', '#4d2828'], ['#3f5d3a', '#2c4429']],
    thrower: [['#2f6b52', '#23503d'], ['#6a5330', '#4d3c22'], ['#3a5a7a', '#294158']],
    dog:     [['#6b4a2a', '#523620'], ['#5a4a2a', '#43371f'], ['#4a3a2a', '#372b1f']],
    boss:    [['#a3242f', '#7c1721']],
    general: [['#3d4a2a', '#2a341c']],
    player:  [['#f6f1e6', '#d8d0bd']]
  };
  // every fighter already had a shadow tone per limb (skin2, pants2); it sat so close to the base
  // that an arm read as one flat bar. Deepen the shadow side once, here, for every type at once.
  for (const k in PAL) {
    const p = PAL[k];
    if (p && p.skin) p.skin2 = mixHex(p.skin, p.dark, 0.34);
    if (p && p.pants) p.pants2 = mixHex(p.pants, p.dark, 0.38);
  }

  function withVariant(pal, type, variant) {
    const set = VARIANTS[type];
    if (!set || variant == null) return pal;
    const pair = set[variant % set.length];
    return Object.assign({}, pal, { shirt: pair[0], shirt2: pair[1] });
  }

  /* ---------------- pose ----------------
     angle convention: 0 = pointing straight down, PI/2 = forward (+x), PI = up.
     arms: [upper-arm angle, forearm angle] ; legs: [thigh angle, shin angle]  */
  const GUARD = { aB: [0.38, 2.30], aF: [0.26, 2.16], lB: [-0.26, -0.14], lF: [0.26, 0.16] };

  function blendPose(a, b, k) {
    const out = { lean: lerp(a.lean, b.lean, k), bob: lerp(a.bob || 0, b.bob || 0, k), head: lerp(a.head || 0, b.head || 0, k) };
    out.aB = [lerp(a.aB[0], b.aB[0], k), lerp(a.aB[1], b.aB[1], k)];
    out.aF = [lerp(a.aF[0], b.aF[0], k), lerp(a.aF[1], b.aF[1], k)];
    out.lB = [lerp(a.lB[0], b.lB[0], k), lerp(a.lB[1], b.lB[1], k)];
    out.lF = [lerp(a.lF[0], b.lF[0], k), lerp(a.lF[1], b.lF[1], k)];
    return out;
  }
  function P(o) {
    const base = { lean: 0, bob: 0, head: 0, aB: GUARD.aB.slice(), aF: GUARD.aF.slice(), lB: GUARD.lB.slice(), lF: GUARD.lF.slice() };
    return Object.assign(base, o || {});
  }

  const POSE = {
    idle: P({}),
    walk: P({}),
    block: P({ lean: -0.05, aB: [0.95, 2.75], aF: [0.85, 2.65], lB: [-0.3, -0.16], lF: [0.3, 0.2] }),
    hurt: P({ lean: -0.36, head: -0.25, aB: [-0.55, -0.9], aF: [-0.75, -1.1], lB: [-0.45, -0.6], lF: [0.4, 0.55] }),
    dodge: P({ lean: -0.3, head: -0.08, aB: [-0.45, -0.85], aF: [0.55, 1.15], lB: [-0.75, -0.55], lF: [0.65, 0.85] })
  };

  function attackPose(f) {
    const a = f.atk; if (!a) return POSE.idle;
    const spec = a.spec, step = a.idx || 0, t = a.t;
    const wind = clamp(t / Math.max(0.001, spec.wind), 0, 1);
    const act = clamp(t / Math.max(0.001, spec.act), 0, 1);
    const rec = clamp(t / Math.max(0.001, spec.rec), 0, 1);
    if (f.state === 'heavy') {
      const up = P({ lean: -0.24, aB: [-1.3, -2.5], aF: [-1.15, -2.35], lB: [-0.4, -0.3], lF: [0.42, 0.3] });
      const slam = P({ lean: 0.36, aB: [1.5, 1.62], aF: [1.35, 1.5], lB: [-0.55, -0.7], lF: [0.6, 0.5] });
      if (a.phase === 'wind') return blendPose(POSE.idle, up, wind);
      if (a.phase === 'act') return blendPose(up, slam, act);
      return blendPose(slam, POSE.idle, rec);
    }
    if (step === 0) {
      const w = P({ lean: -0.1, aF: [0.1, 1.7], aB: [0.4, 2.35] });
      const hit = P({ lean: 0.13, aF: [1.46, 1.52], aB: [0.3, 2.2], lF: [0.36, 0.24], lB: [-0.32, -0.2] });
      if (a.phase === 'wind') return blendPose(POSE.idle, w, wind);
      if (a.phase === 'act') return blendPose(w, hit, act);
      return blendPose(hit, POSE.idle, rec);
    }
    if (step === 1) {
      const w = P({ lean: -0.15, aB: [-0.15, 1.9], aF: [0.4, 2.25] });
      const hit = P({ lean: 0.2, aB: [1.42, 1.5], aF: [0.2, 2.1], lF: [0.4, 0.28], lB: [-0.36, -0.22] });
      if (a.phase === 'wind') return blendPose(POSE.idle, w, wind);
      if (a.phase === 'act') return blendPose(w, hit, act);
      return blendPose(hit, POSE.idle, rec);
    }
    if (step === 2) {
      const w = P({ lean: -0.2, aF: [0.0, 2.7], aB: [0.5, 2.3] });
      const hit = P({ lean: 0.26, aF: [1.15, 2.55], aB: [0.15, 2.0], lF: [0.42, 0.3], lB: [-0.38, -0.24] });
      if (a.phase === 'wind') return blendPose(POSE.idle, w, wind);
      if (a.phase === 'act') return blendPose(w, hit, act);
      return blendPose(hit, POSE.idle, rec);
    }
    const w = P({ lean: -0.28, lF: [-0.25, -0.1], aB: [0.9, 2.6], aF: [0.75, 2.4] });
    const hit = P({ lean: -0.34, lF: [1.35, 1.5], lB: [-0.1, -0.04], aB: [1.25, 2.7], aF: [0.95, 2.5] });
    if (a.phase === 'wind') return blendPose(POSE.idle, w, wind);
    if (a.phase === 'act') return blendPose(w, hit, act);
    return blendPose(hit, POSE.idle, rec);
  }

  /* the player's own gait (r150): walk used to draw POSE.idle, so he slid across the street
     with frozen legs and only a bob. Legs swing in opposite phase, the shin folds back while
     its leg swings through and straightens for the plant, arms counter-swing in guard. */
  function playerWalkPose(f) {
    const ph = f.walkPhase || 0;
    const sw = Math.sin(ph), cw = Math.cos(ph);
    const liftF = Math.max(0, cw) * 0.85;        // front leg folding as it swings through
    const liftB = Math.max(0, -cw) * 0.85;
    return P({
      lean: 0.10 + Math.abs(sw) * 0.03,
      bob: -Math.abs(cw) * 2.0,
      head: Math.sin(ph * 2) * 0.02,
      lF: [sw * 0.62, sw * 0.62 - liftF],
      lB: [-sw * 0.62, -sw * 0.62 - liftB],
      aF: [0.26 - sw * 0.34, 2.16 - sw * 0.18],
      aB: [0.38 + sw * 0.34, 2.30 + sw * 0.18]
    });
  }
  function playerIdlePose(f, t) {
    const br = Math.sin((t || 0) * 2.1 + (f.animT || 0) * 0.0);
    return P({
      lean: 0.015 * br, bob: br * 0.9,
      aF: [0.26 + br * 0.035, 2.16 + br * 0.05],
      aB: [0.38 - br * 0.035, 2.30 - br * 0.05],
      lB: [-0.26, -0.14], lF: [0.26, 0.16]
    });
  }

  function enemyPose(f) {
    const st = f.state, ph = f.walkPhase || 0;
    if (st === 'wind' || st === 'act' || st === 'rec') {
      const a = f.atk; if (!a) return POSE.idle;
      const w = clamp(a.t / Math.max(0.001, a.spec.wind), 0, 1);
      const act = clamp(a.t / Math.max(0.001, a.spec.act), 0, 1);
      const rec = clamp(a.t / Math.max(0.001, a.spec.rec), 0, 1);
      const wind = P({ lean: -0.26, aB: [-0.6, 1.4], aF: [-0.5, 1.6], lB: [-0.34, -0.2], lF: [0.38, 0.26] });
      const hit = P({ lean: 0.32, aB: [1.35, 1.45], aF: [1.15, 1.35], lB: [-0.45, -0.6], lF: [0.55, 0.45] });
      if (st === 'wind') return blendPose(POSE.idle, wind, w);
      if (st === 'act') return blendPose(wind, hit, act);
      return blendPose(hit, POSE.idle, rec);
    }
    if (st === 'charge') return P({ lean: 0.34, aB: [1.15, 1.25], aF: [0.95, 1.15], lB: [-0.52, -0.62], lF: [0.62, 0.5] });
    if (st === 'hurt') return blendPose(POSE.idle, POSE.hurt, clamp(f.t / 0.12, 0, 1));
    if (st === 'stun') return P({ lean: -0.22, aB: [0.1, 1.2], aF: [-0.15, 0.9], head: -0.25 });
    if (st === 'enter' || st === 'chase') {
      const sw = Math.sin(ph) * 0.6;
      return P({
        lean: 0.07, aB: [0.38 - sw * 0.5, 2.2], aF: [0.26 + sw * 0.5, 2.05],
        lB: [-sw, -sw - Math.max(0, -Math.cos(ph)) * 0.7], lF: [sw, sw - Math.max(0, Math.cos(ph)) * 0.7],
        bob: -Math.abs(Math.sin(ph)) * 1.8
      });
    }
    return POSE.idle;
  }

  /* ---------------- body drawing ---------------- */
  function limb(ctx, x0, y0, a1, l1, a2, l2, w1, w2, col, dark, tint) {
    const x1 = x0 + Math.sin(a1) * l1, y1 = y0 + Math.cos(a1) * l1;
    const x2 = x1 + Math.sin(a2) * l2, y2 = y1 + Math.cos(a2) * l2;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = tint ? '#ffffff' : dark; ctx.lineWidth = w1 + 2.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    ctx.strokeStyle = tint ? '#ffffff' : col; ctx.lineWidth = w1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = tint ? '#ffffff' : col; ctx.lineWidth = w2; ctx.stroke();
    // the lit edge: the same limb carries two values, and the light is from the top-left for every
    // one of them
    if (!tint) {
      ctx.strokeStyle = 'rgba(255,244,214,0.20)';
      ctx.lineWidth = Math.max(1, w1 * 0.30);
      ctx.beginPath();
      ctx.moveTo(x0 - w1 * 0.26, y0);
      ctx.lineTo(x1 - w2 * 0.24, y1);
      ctx.lineTo(x2 - w2 * 0.22, y2);
      ctx.stroke();
    }
    return [x2, y2];
  }

  /* ---------------- fighter drawing ---------------- */
  function poly2(ctx, x0, y0, a1, l1, w1, a2, l2, w2, col, dark) {
    const x1 = x0 + Math.sin(a1) * l1, y1 = y0 + Math.cos(a1) * l1;
    const x2 = x1 + Math.sin(a2) * l2, y2 = y1 + Math.cos(a2) * l2;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // outline each segment at its own width, so a thin shin never looks swollen
    ctx.strokeStyle = dark;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineWidth = w1 + 2.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineWidth = w2 + 2.6; ctx.stroke();
    // the limb itself
    ctx.strokeStyle = col;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineWidth = w1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineWidth = w2; ctx.stroke();
    // knee / elbow joint so the two segments read as one limb
    ctx.beginPath(); ctx.arc(x1, y1, w2 * 0.64, 0, TAU);
    ctx.fillStyle = col; ctx.fill();
    // cylinder volume (r150): a shadow belly under each segment and a lit ridge on top,
    // so a leg is a leg with a front and a back, not a flat tube of one value
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(10,5,8,0.26)'; ctx.lineWidth = Math.max(1.1, w2 * 0.36);
    ctx.beginPath(); ctx.moveTo(x0 + w1 * 0.22, y0 + 1); ctx.lineTo(x1 + w2 * 0.22, y1); ctx.lineTo(x2 + w2 * 0.18, y2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,0.20)'; ctx.lineWidth = Math.max(0.9, w2 * 0.28);
    ctx.beginPath(); ctx.moveTo(x0 - w1 * 0.24, y0); ctx.lineTo(x1 - w2 * 0.22, y1); ctx.lineTo(x2 - w2 * 0.20, y2); ctx.stroke();
    // joint crease where the limb folds
    ctx.strokeStyle = 'rgba(10,5,8,0.30)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(x1, y1, w2 * 0.46, 0.4, 2.4); ctx.stroke();
    return { x1: x1, y1: y1, x2: x2, y2: y2 };
  }
  function taper(ctx, x0, y0, x1, y1, x2, y2, w1, w2, col) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    ctx.strokeStyle = col; ctx.lineWidth = w1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = col; ctx.lineWidth = w2; ctx.stroke();
  }

  function drawShoe(ctx, ax, ay, ang, col, dark, back) {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(-ang * 0.65);
    ctx.fillStyle = col;
    rr(ctx, -5, -5, 16, 9, 4); ctx.fill();
    ctx.strokeStyle = dark; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = back ? 'rgba(0,0,0,0.34)' : 'rgba(0,0,0,0.4)';
    rr(ctx, -4.4, 1.6, 14.4, 2.2, 1.1); ctx.fill();
    if (!back) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      rr(ctx, -3, -4, 9, 2.6, 1.3); ctx.fill();
      // toe cap + laces (r150)
      ctx.strokeStyle = 'rgba(20,12,10,0.45)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(6.4, -4.6); ctx.quadraticCurveTo(8.2, -1, 6.6, 2.2); ctx.stroke();
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.moveTo(-1.5 + i * 2.6, -4.4); ctx.lineTo(0.2 + i * 2.6, -1.8); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawFist(ctx, x, y, ang, col, dark) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(ang * 0.35);
    ctx.fillStyle = col; rr(ctx, -4.2, -3.9, 8.8, 7.8, 3.7); ctx.fill();
    ctx.strokeStyle = dark || '#241a16'; ctx.lineWidth = 2.0; ctx.stroke();
    // underside shade: keeps the fist the same value as the face instead of a flat tan blob
    // one knuckle crease along the top edge of the fist: never a band across it
    ctx.strokeStyle = 'rgba(38,18,12,0.55)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1.9, -2.1); ctx.lineTo(2.3, -2.1); ctx.stroke();
    // knuckle bumps + thumb wrap + top light (r150): a fist, not a rounded square
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(-2.2 + i * 2.5, -2.6, 1.25, Math.PI * 0.95, Math.PI * 1.95); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-3.6, 2.6); ctx.quadraticCurveTo(0.4, 0.6, 3.9, 2.2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,0.35)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-3.2, -3.4); ctx.quadraticCurveTo(0, -4.4, 3.4, -3.2); ctx.stroke();
    ctx.restore();
  }

  /* the pose of a man on the floor. The whole body has to read as one long horizontal mass at 360 px,
     so the legs lie along the body instead of folding under it and the arms rest beside it: a fallen
     fighter drawn with bent legs reads as a head and a pair of shoes, which is exactly the report
     that came back from the phone-sized frame. */
  const DOWN_POSE = { lean: 0, head: 0.14, aB: [-0.42, -0.14], aF: [0.52, 0.30], lB: [-0.16, 0.05], lF: [0.20, 0.11] };
  // the pose before this round, kept only as the negative control for qa/check-down.js: legs folded
  // under the body, which is the shape that read as a head next to a shoe
  const DOWN_POSE_OLD = { lean: 0, head: 0.2, aB: [-1.35, -2.4], aF: [1.0, 0.35], lB: [-0.5, 0.1], lF: [1.05, 0.65] };

  // how far through the fall a fighter is: 0 = still standing (the beat where the X eyes are read)
  const DEATH_HOLD = 0.72;         // player stays upright for this share of the 0.62s dying ramp
  function dyingK(f, isPlayer) {
    if (f.state !== 'dying') return 1;
    return isPlayer ? clamp((f.dying - DEATH_HOLD) / (1 - DEATH_HOLD), 0, 1) : clamp(f.dying / 0.4, 0, 1);
  }
  FM.dyingK = dyingK;

  // Low health has to be felt before it is read: below a quarter the bar gets a rim and the frame
  // edges close in, both on a slow pulse so the eye catches it without the screen flashing.
  const LOW_HP = 0.25;
  function lowHpPulse(hpk, t) {
    if (!(hpk <= LOW_HP) || hpk <= 0) return 0;
    const near = clamp((LOW_HP - hpk) / LOW_HP, 0, 1);        // deeper in, stronger
    return clamp((0.45 + 0.55 * Math.sin(t * 6)) * (0.55 + 0.45 * near), 0, 1);
  }
  FM.lowHpPulse = lowHpPulse; FM.LOW_HP = LOW_HP;

  // A body that goes down at the wall used to be drawn through the frame edge. The fix is in the drawing:
  // the fighter stays where the fight put him, the sprite picks a fall direction that fits the frame.
  const DOWN_HALF = 34, DOWN_REACH = 112, DOWN_ANGLE = 1.52;
  const downBody = (x, face, s, rot) => {
    const h = DOWN_REACH * Math.sin(rot) * s * face;
    return { lo: Math.min(x, x + h) - DOWN_HALF * s, hi: Math.max(x, x + h) + DOWN_HALF * s };
  };
  // Which way he falls, decided for the fully fallen body so the direction never flips mid-fall.
  // Backward is the natural fall; he only falls the other way when the wall is behind him.
  function downDir(x, face, s) {
    const fits = rot => { const b = downBody(x, face, s, rot); return b.lo >= 4 && b.hi <= W - 4; };
    if (fits(-DOWN_ANGLE)) return -DOWN_ANGLE;
    if (fits(DOWN_ANGLE)) return DOWN_ANGLE;
    return -DOWN_ANGLE;
  }
  // Any residual overflow left after the direction choice: the smallest shift that puts the body inside.
  function downShift(x, face, s, k, dir) {
    const rot = (dir === undefined ? -DOWN_ANGLE : dir) * k;
    const b = downBody(x, face, s, rot);
    let d = 0;
    const needR = 4 - b.lo, needL = W - 4 - b.hi;
    if (d < needR) d = needR;
    if (d > needL) d = needL;
    return d;
  }
  FM.downShift = downShift; FM.downDir = downDir;
  FM.DOWN_HALF = DOWN_HALF; FM.DOWN_REACH = DOWN_REACH; FM.DOWN_ANGLE = DOWN_ANGLE;

  /* A body on the ground, drawn as one shape.
     The standing figure is built from parts placed next to each other - that is right when it is
     upright, because the parts move. Flat on the street the parts separate: a head here, a shoe
     there, and the torso between them does not read at 360 px. So the fallen body is drawn as a
     single silhouette - feet, legs, hips, torso and head in one path - filled in the fighter's own
     colours and outlined once, around the whole union. The head is drawn smaller than the standing
     head for the same reason: seen lying on the ground, a head is not the width of a torso. */
  function drawFallen(ctx, f, pal, C, rise) {
    const face = f.face || 1;
    rise = clamp(rise || 0, 0, 1);
    const HEAD_R = 8.5, TORSO_TOP = -44, HIPS = -22, FEET = 0;
    ctx.save();
    ctx.scale(face, 1);
    // getting up is a pose, not a rotation of the standing body: the shape stays the same silhouette
    // and tips up on one arm, the legs shortening under it as the weight comes off the ground
    ctx.translate(0, -rise * 3);
    ctx.rotate(-rise * 0.95);
    ctx.scale(1 - rise * 0.30, 1);
    // one silhouette: the outline goes round the union, so no seam can open between the parts
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(-7, FEET);
      ctx.lineTo(-8.5, HIPS + 4);
      ctx.lineTo(-9, TORSO_TOP + 2);
      ctx.arc(0, TORSO_TOP - 4, HEAD_R, Math.PI * 0.86, Math.PI * 0.14, true);
      ctx.lineTo(9, TORSO_TOP + 2);
      ctx.lineTo(8.5, HIPS + 4);
      ctx.lineTo(7, FEET);
      ctx.closePath();
    };
    path();
    ctx.fillStyle = pal.pants; ctx.fill();             // legs in full colour: pants2 vanished into the road (r149)
    // the torso, filled inside the same outline
    ctx.save();
    path(); ctx.clip();
    ctx.fillStyle = pal.shirt;
    ctx.fillRect(-10, TORSO_TOP, 20, HIPS - TORSO_TOP);
    ctx.fillStyle = pal.shirt2;
    ctx.fillRect(-10, TORSO_TOP + 6, 20, 3);
    ctx.fillStyle = 'rgba(255,236,200,0.28)';          // lamp rim along the body's top edge
    ctx.fillRect(-10, TORSO_TOP, 3, FEET - TORSO_TOP);
    ctx.fillStyle = pal.accent;                        // belt stripe: hips read at a glance
    ctx.fillRect(-10, HIPS - 2, 20, 3);
    // shoes at the near end
    ctx.fillStyle = pal.shoe;
    ctx.fillRect(-9, FEET - 5, 18, 5.5);
    // two legs, not one plank (r150): centre seam, creases, sole line, shirt folds
    ctx.strokeStyle = 'rgba(8,4,8,0.45)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, HIPS + 2); ctx.lineTo(0, FEET - 5); ctx.stroke();
    ctx.strokeStyle = 'rgba(8,4,8,0.28)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-6, HIPS + 9); ctx.lineTo(-1, HIPS + 11); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1, HIPS + 13); ctx.lineTo(6, HIPS + 11); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,0.16)';
    ctx.beginPath(); ctx.moveTo(-7, HIPS + 3); ctx.lineTo(-7, FEET - 6); ctx.stroke();
    ctx.fillStyle = 'rgba(8,4,8,0.4)'; ctx.fillRect(-9, FEET - 1.6, 18, 1.6);
    ctx.strokeStyle = 'rgba(8,4,8,0.24)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(-5, TORSO_TOP + 4); ctx.quadraticCurveTo(-4, TORSO_TOP + 14, -5, HIPS - 3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3, TORSO_TOP + 4); ctx.quadraticCurveTo(4.5, TORSO_TOP + 14, 3.5, HIPS - 3); ctx.stroke();
    // a resting arm, on the side away from the camera
    ctx.fillStyle = pal.skin2;
    ctx.beginPath(); ctx.ellipse(6, TORSO_TOP + 10, 4, 8, 0.12, 0, TAU); ctx.fill();
    ctx.restore();
    // the head: skin over the top of the union, smaller than the standing head
    ctx.beginPath(); ctx.arc(0, TORSO_TOP - 4, HEAD_R, 0, TAU);
    ctx.fillStyle = pal.skin; ctx.fill();
    // hair on the far side of it
    ctx.beginPath();
    ctx.arc(0, TORSO_TOP - 4, HEAD_R, Math.PI * 0.95, Math.PI * 1.75);
    ctx.lineTo(0, TORSO_TOP - 4);
    ctx.closePath();
    ctx.fillStyle = pal.hair; ctx.fill();
    if (rise > 0.15) {
      // the arm he is pushing up on, from the shoulder down to the street
      ctx.strokeStyle = pal.skin2; ctx.lineWidth = 5.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(4, TORSO_TOP + 6); ctx.lineTo(9, FEET - 1); ctx.stroke();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(4, TORSO_TOP + 6); ctx.lineTo(9, FEET - 1); ctx.stroke();
    }
    // one outline around the whole body
    path();
    ctx.strokeStyle = pal.dark; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, TORSO_TOP - 4, HEAD_R, 0, TAU);
    ctx.stroke();
    // an eye, because a face is what tells you which end is the head: X'd, with the moustache
    ctx.fillStyle = '#f4efe2';
    ctx.beginPath(); ctx.arc(4.2, TORSO_TOP - 5, 2.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1a1113'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(3.1, TORSO_TOP - 6.1); ctx.lineTo(5.3, TORSO_TOP - 3.9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3.1, TORSO_TOP - 3.9); ctx.lineTo(5.3, TORSO_TOP - 6.1); ctx.stroke();
    ctx.fillStyle = pal.hair;
    ctx.beginPath(); ctx.ellipse(4.6, TORSO_TOP - 1.2, 2.9, 1.1, -0.08, 0, TAU); ctx.fill();
    ctx.restore();
  }
  FM.drawFallen = drawFallen;

  /* the tray: the man who fights behind a bakery tray. It has to be readable in one look - a sheet
     of steel held across his chest - because the whole fight with him is "hit it and nothing
     happens, so do something else". When the heavy knocks it aside it hangs down and away, which
     is the player's one-beat window. */
  /* the shouma: a length of cane in the player's front hand while the pickup lasts.

     It is drawn the way everything else in this street is drawn - a heavy dark outline, a wood that
     is warmer and darker than the crates so it never merges with them, and a pale band at the
     striking end so the stick has a readable tip. And it is held OUT, ahead of his body with the
     tip where the blow lands: the whole point of the weapon is that it reaches further than his
     arm, so a stick lying across his chest would be a drawing that argues against the mechanic. */
  function drawShouma(ctx, f, t) {
    // the grip is the hand the body was just drawn with: drawHuman records the front fist's world
    // position in f.fistW, so the shaft comes out of the fist and not out of his hip
    const s0 = depthScale(f.z) * ((f.def && f.def.h ? f.def.h : 130) / 100);
    const sw = f.state === 'punch' ? Math.sin(clamp((f.t || 0) / 0.16, 0, 1) * Math.PI) : 0;
    const hand = f.fistW || { x: f.x + f.face * 12 * s0, y: feetY(f.z) - 74 * s0 };
    const hx = hand.x, hy = hand.y;
    const len = 42 * s0;                      // the same length it had before the grip moved
    const ang = -0.34 - sw * 0.30;            // forward and up; the swing lifts the tip
    const tipX = hx + f.face * Math.cos(ang) * len;
    const tipY = hy + Math.sin(ang) * len;
    const bx = hx + f.face * Math.cos(ang) * len * 0.74;
    const by = hy + Math.sin(ang) * len * 0.74;
    ctx.save();
    ctx.lineCap = 'round';
    // the outline every other object in the frame has, at the character's own weight
    ctx.strokeStyle = '#3a2214'; ctx.lineWidth = 9.6 * s0;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tipX, tipY); ctx.stroke();
    // the cane itself: dark at the grip, warmer toward the end
    const g = ctx.createLinearGradient(hx, hy, tipX, tipY);
    g.addColorStop(0, '#5f3714');
    g.addColorStop(0.55, '#8a5524');
    g.addColorStop(1, '#a9702f');
    ctx.strokeStyle = g; ctx.lineWidth = 6.2 * s0; ctx.stroke();
    // a pale band at the striking end, so the tip is a thing you can see
    ctx.strokeStyle = 'rgba(255,232,180,0.9)'; ctx.lineWidth = 4.6 * s0;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipX, tipY); ctx.stroke();
    ctx.strokeStyle = '#3a2214'; ctx.lineWidth = 1.6 * s0;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tipX, tipY); ctx.stroke();
    // the fist closes on the shaft: drawn on top of it, so the stick is in the hand
    ctx.fillStyle = '#8a5a3c';
    ctx.beginPath(); ctx.arc(hx, hy, 5.4 * s0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#3a2214'; ctx.lineWidth = 2.4 * s0; ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  function drawTray(ctx, f, t) {
    const s = depthScale(f.z);
    const down = f.shieldDown > 0;
    const hit = (f.blockT || 0) > 0;
    ctx.save();
    ctx.translate(f.x + f.face * (down ? 21 : 11) * s, feetY(f.z) - f.def.h * (down ? 0.32 : 0.56) * s);
    ctx.scale(s, s);
    ctx.rotate(f.face * (down ? 0.62 : 0.05));
    const g = ctx.createLinearGradient(-9, -13, 10, 13);
    g.addColorStop(0, hit ? '#ffffff' : '#d9e1e6');
    g.addColorStop(0.45, hit ? '#eaf1f5' : '#aeb9c0');
    g.addColorStop(1, hit ? '#cdd7dd' : '#78838b');
    // a bakery tray, read as a sheet of steel: a wide slab with a hard rim, two ribs across it and
    // a specular streak. At 360 px wide it has to be a shape, not a smudge on his chest.
    rr(ctx, -11, -14, 22, 28, 4);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#4e5a62'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.42)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-8, -10.5); ctx.lineTo(8, -10.5); ctx.moveTo(-8, 10.5); ctx.lineTo(8, 10.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(7, -6); ctx.moveTo(-7, 6); ctx.lineTo(7, 6); ctx.stroke();
    // the hand that holds it, so it is attached to a man and not floating
    ctx.fillStyle = '#8a5a3c';
    ctx.beginPath(); ctx.arc(-9, 12, 3.4, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,14,10,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
    if (hit) {
      ctx.strokeStyle = 'rgba(255,246,214,0.85)'; ctx.lineWidth = 1.6;
      rr(ctx, -13.5, -17, 27, 34, 6); ctx.stroke();
    }
    ctx.restore();
  }

  /* the street's own light, per fighter. The lamps hang over the middle of the street, so a man
     standing left of centre is lit from his right and a man right of centre from his left. This is
     the difference between men standing in an alley and cutouts pasted on a background: the rim on
     each body follows the light that is actually in the room, not the camera. */
  const LAMP_X = 200;
  function lampSideOf(f) { return (f.x < LAMP_X ? 1 : -1) * (f.face || 1); }

  function drawHuman(ctx, f, t, opts) {
    opts = opts || {};
    const type = f.type || 'player';
    const pal = withVariant(PAL[type] || PAL.thug, type, f.variant);
    const baseH = f.def ? f.def.h : 130;
    const s = depthScale(f.z) * (baseH / 100);
    let px = f.x;
    const py = feetY(f.z);
    const isPlayer = f.kind === 'player' || type === 'player';
    let pose = opts.pose;
    const down = f.state === 'down' || f.state === 'dying';
    let fallDir = 0;
    if (down) {
      // A body that goes down at the wall must still be drawn whole: the drawing moves, never the fighter.
      const k = dyingK(f, isPlayer);
      fallDir = downDir(f.x, f.face, s);
      px = f.x + downShift(f.x, f.face, s, k, fallDir);
    }
    if (!pose) {
      if (down) pose = FM.OLD_DOWN_POSE ? DOWN_POSE_OLD : DOWN_POSE;
      else if (isPlayer) pose = (f.state === 'attack' || f.state === 'heavy') ? attackPose(f) : (f.state === 'walk' ? playerWalkPose(f) : (f.state === 'idle' ? playerIdlePose(f, t) : (POSE[f.state] || POSE.idle)));
      else pose = enemyPose(f);
    }
    const flashK = f.flash > 0 ? Math.min(0.5, f.flash * 5) : 0;
    const tint = flashK > 0.05;
    const C = c => flashK > 0.05 ? mixWhite(c, flashK) : c;

    // shadow: darkest where the shoes meet the street, thinning away from the light
    if (!FM.SKIP_SHADOW) contactShadow(ctx, px, py + 1.5, 22 * s, 7 * s, 0.52);   // SKIP_SHADOW: qa/check-down.js measures the body alone
    if (isPlayer && !down && !FM.SKIP_SHADOW) { // hero ring: never lose him in the crowd
      ctx.save(); ctx.strokeStyle = 'rgba(255,205,80,0.75)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.ellipse(px, py + 2, 24 * s, 7.5 * s, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,200,0.35)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(px, py + 2, 28 * s, 9 * s, 0, 0, TAU); ctx.stroke(); ctx.restore();
    }
    if (!down && (f.state === 'walk' || f.state === 'chase' || f.state === 'enter') && Math.sin(f.walkPhase || 0) > 0.86 && !FM.SKIP_SHADOW) {
      ctx.save(); ctx.fillStyle = 'rgba(216,186,150,0.30)';
      ctx.beginPath(); ctx.ellipse(px - f.face * 14 * s, py - 1, 9 * s, 3.2 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(216,186,150,0.18)';
      ctx.beginPath(); ctx.ellipse(px - f.face * 22 * s, py - 3, 6 * s, 2.4 * s, 0, 0, TAU); ctx.fill(); ctx.restore();
    }
    // a man on the floor casts a man-shaped shadow, lying along the street. Without it, a body half
    // hidden behind the crowd reads as a head on the ground with nothing attached to it.
    if (down && !FM.SKIP_SHADOW) {
      const kd = dyingK(f, isPlayer);
      const ang = (fallDir || -DOWN_ANGLE) * kd;
      const reach = DOWN_REACH * s * Math.abs(Math.sin(ang));
      if (kd > 0.25 && reach > 12) {
        ctx.save();
        ctx.globalAlpha = 0.34 * kd;
        ctx.fillStyle = '#0d0806';
        ctx.beginPath();
        ctx.ellipse(px + f.face * reach * 0.5, py + 2.5, reach * 0.62 + 18 * s, 9 * s, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(px, py + (pose.bob || 0));
    ctx.scale(f.face * s, s);
    if (down) {
      // the player holds upright for a beat with the X eyes showing before he goes down
      const k = dyingK(f, isPlayer);
      ctx.rotate((fallDir || -DOWN_ANGLE) * k);
      ctx.translate(0, -3 * k);
    }

    // flat on the street the assembled body does not read: draw it as one shape instead
    if (down && !FM.SKIP_FALLEN) {   // SKIP_FALLEN is the negative control for qa/check-down.js
      const kf = dyingK(f, isPlayer);
      // going down: the same silhouette tips from a crouch to flat as the fall completes
      // getting up: it tips back up on one arm. No frame in between is the assembled standing body
      // rotated through an angle, which is what used to read as a head and a shoe.
      const rise = f.state === 'down' ? clamp((f.t - 0.30) / 0.28, 0, 1) : (1 - kf);
      if (kf > 0.30 || rise > 0) {
        ctx.globalAlpha = 1;
        drawFallen(ctx, f, pal, C, rise);
        ctx.restore();
        return;
      }
    }
    const hipY = -43, shoulderY = -78;
    const lean = (Number.isFinite(pose.lean) ? pose.lean : 0) + (f.state === 'walk' ? Math.sin(f.walkPhase || 0) * 0.03 : 0); // r150: a NaN lean used to draw nothing silently; gradients throw on it
    const shX = Math.sin(lean) * (hipY - shoulderY), shY = hipY - Math.cos(lean) * (hipY - shoulderY);
    const neckX = shX + Math.sin(lean * 1.2) * 3, neckY = shY - 5;
    const headX = neckX + Math.sin(lean * 1.4) * 4 + (pose.head || 0) * 5;
    const headY = neckY - 10;

    /* back leg */
    const bulk = (type === 'brute' || type === 'boss' || type === 'general') ? 1.22 : 1;
    const bl = poly2(ctx, -4, hipY, pose.lB[0], 20, 11.5 * bulk, pose.lB[1], 18, 8.6 * bulk, C(pal.pants2), pal.dark);
    drawShoe(ctx, bl.x2, bl.y2, pose.lB[1], C(mixHex(pal.shoe, pal.pants, 0.34)), pal.dark, true);

    /* back arm */
    const ba = poly2(ctx, shX - 6, shY + 4, pose.aB[0], 13, 8 * bulk, pose.aB[1], 11.5, 6.2 * bulk, C(pal.skin2), pal.dark);
    drawFist(ctx, ba.x2, ba.y2, pose.aB[1], C(pal.skin2), pal.dark);

    /* neck */
    ctx.strokeStyle = C(pal.skin2); ctx.lineWidth = 6.4; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(shX, shY + 1); ctx.lineTo(neckX, neckY); ctx.stroke();

    /* torso */
    const SW = type === 'brute' || type === 'boss' || type === 'general' ? 17 : 15.4;
    const WW = type === 'brute' || type === 'boss' || type === 'general' ? 14 : 11.2;
    const HW = type === 'brute' || type === 'boss' || type === 'general' ? 14.5 : 12;
    ctx.beginPath();
    ctx.moveTo(-HW, hipY + 3);
    ctx.quadraticCurveTo(-SW - 1, shoulderY + 12, shX - SW, shY + 3);
    ctx.quadraticCurveTo(shX - SW * 0.4, shY - 3, shX, shY - 2);
    ctx.quadraticCurveTo(shX + SW * 0.4, shY - 3, shX + SW, shY + 3);
    ctx.quadraticCurveTo(SW + 1, shoulderY + 12, HW, hipY + 3);
    ctx.quadraticCurveTo(0, hipY + 8, -HW, hipY + 3);
    ctx.closePath();
    ctx.fillStyle = C(pal.shirt); ctx.fill();
    ctx.strokeStyle = pal.dark; ctx.lineWidth = 2.3; ctx.stroke();

    if (!tint) {
      ctx.save(); ctx.clip();
      // side shading
      ctx.fillStyle = pal.shirt2;
      ctx.beginPath();
      ctx.moveTo(-24, shY - 6); ctx.lineTo(-3, shY - 6); ctx.lineTo(-2, hipY + 10); ctx.lineTo(-24, hipY + 10);
      ctx.closePath(); ctx.fill();
      // rim light on the lit edge, on whichever side the lamps are
      const tl = lampSideOf(f);
      ctx.strokeStyle = 'rgba(255,235,200,0.55)'; ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(shX + tl * (SW - 1.5), shY + 5);
      ctx.quadraticCurveTo(tl * (SW - 1), shoulderY + 14, tl * (HW - 1.5), hipY + 4);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(60,68,104,0.38)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(shX - tl * (SW - 1.5), shY + 6);
      ctx.quadraticCurveTo(-tl * (SW - 1), shoulderY + 15, -tl * (HW - 1.5), hipY + 5);
      ctx.stroke();
      // collar
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(shX, shY + 0.5, 5.4, 2.4, 0, 0, TAU); ctx.fill();
      // cloth volume (r150): light falls off down the shirt, folds run with the lean,
      // and the hem sits in its own shadow instead of ending on a flat fill
      // flat bands, not a gradient: this runs per fighter per frame on a phone GPU-less canvas
      ctx.fillStyle = 'rgba(255,244,218,0.13)'; ctx.fillRect(-26, shY - 6, 52, 12);
      ctx.fillStyle = 'rgba(8,4,8,0.16)'; ctx.fillRect(-26, hipY - 12, 52, 12);
      ctx.fillStyle = 'rgba(8,4,8,0.22)'; ctx.fillRect(-26, hipY - 5, 52, 7);
      ctx.strokeStyle = 'rgba(10,5,8,0.13)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath();
      for (const fx of [-8.5, -3.5, 4.5, 9]) {
        ctx.moveTo(shX + fx * 0.8, shY + 9);
        ctx.quadraticCurveTo(fx * 0.92 + lean * 6, (shY + hipY) / 2, fx, hipY + 2);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,244,218,0.14)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const fx of [-6, 1.5, 7]) {
        ctx.moveTo(shX + fx * 0.8 + 1.4, shY + 10);
        ctx.quadraticCurveTo(fx * 0.92 + lean * 6 + 1.4, (shY + hipY) / 2, fx + 1.4, hipY + 1);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(8,4,8,0.26)'; ctx.fillRect(-26, hipY - 1, 52, 4);
      ctx.restore();
      if ((type === 'brute' || type === 'boss' || type === 'general') && !down) {
        ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(2, hipY - 10, 8, 0.5, 2.2); ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(-3, hipY - 24); ctx.lineTo(1, hipY - 6); ctx.stroke();
      }
    }

    /* shoulder socket: the back arm grows out of the shirt instead of floating */
    const capR = (type === 'brute' || type === 'boss' || type === 'general') ? 5.2 : 4.4;
    ctx.beginPath(); ctx.arc(shX - 5.4, shY + 4.4, capR, 0, TAU);
    ctx.fillStyle = C(pal.shirt2); ctx.fill();

    if ((type === 'brute' || type === 'boss' || type === 'general') && !down) {
      ctx.beginPath();
      ctx.moveTo(-HW + 1, hipY - 2);
      ctx.quadraticCurveTo(-HW - 2, hipY + 14, -HW + 1, hipY + 22);
      ctx.lineTo(HW - 1, hipY + 22);
      ctx.quadraticCurveTo(HW + 2, hipY + 14, HW - 1, hipY - 2);
      ctx.closePath();
      ctx.fillStyle = C(pal.shirt); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 2.2; ctx.stroke();
      if (!tint) {
        ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(-4, hipY + 2); ctx.lineTo(-5, hipY + 20); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(4, hipY + 2); ctx.lineTo(5, hipY + 20); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-HW + 3, hipY + 4); ctx.lineTo(-HW + 2, hipY + 20); ctx.stroke();
      }
    }
    if (isPlayer) {
      // apron straps first, so the cloth sits on top of them where they meet
      if (!tint) {
        const strap = (x0, x1) => {
          ctx.beginPath();
          ctx.moveTo(x0 - 1.6, hipY - 23);
          ctx.lineTo(x0 + 1.6, hipY - 23);
          ctx.lineTo(x1 + 1.9, shY + 0.8);
          ctx.lineTo(x1 - 1.9, shY + 0.8);
          ctx.closePath();
          ctx.fillStyle = C('#6d3a1c'); ctx.fill();
          ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.1; ctx.stroke();
        };
        strap(-4.2, -5.4);
        strap(4.2, 5.4);
      }
      // cloth apron over the galabeya: soft edges, a fold, a neck strap and a waist tie
      ctx.beginPath();
      ctx.moveTo(-7.2, hipY - 26);
      ctx.quadraticCurveTo(0, hipY - 29.5, 7.2, hipY - 26);
      ctx.lineTo(8.6, hipY + 2);
      ctx.quadraticCurveTo(9.4, hipY + 9.5, 6.2, hipY + 9.5);
      ctx.quadraticCurveTo(0, hipY + 12, -6.2, hipY + 9.5);
      ctx.quadraticCurveTo(-9.4, hipY + 9.5, -8.6, hipY + 2);
      ctx.closePath();
      ctx.fillStyle = C('#8a4a28'); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.9; ctx.stroke();
      if (!tint) {
        ctx.save(); ctx.clip();
        ctx.fillStyle = 'rgba(58,26,12,0.34)';
        ctx.beginPath();
        ctx.moveTo(-10, hipY - 30); ctx.lineTo(-2.2, hipY - 30); ctx.lineTo(-4.2, hipY + 14); ctx.lineTo(-10, hipY + 14);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,222,182,0.20)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.moveTo(2.8, hipY - 24); ctx.quadraticCurveTo(3.9, hipY - 8, 3.1, hipY + 8); ctx.stroke();
        // a working apron (r150): stitching round the edge, a pocket, and the day's stains
        ctx.strokeStyle = 'rgba(255,226,190,0.5)'; ctx.lineWidth = 0.9; ctx.setLineDash([2.2, 1.8]);
        ctx.beginPath();
        ctx.moveTo(-6.2, hipY - 24.5); ctx.lineTo(-7.4, hipY + 1);
        ctx.quadraticCurveTo(-7.8, hipY + 8, -5.4, hipY + 8);
        ctx.lineTo(5.4, hipY + 8); ctx.quadraticCurveTo(7.8, hipY + 8, 7.4, hipY + 1);
        ctx.lineTo(6.2, hipY - 24.5);
        ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(58,26,12,0.4)';
        ctx.beginPath(); ctx.ellipse(-3.4, hipY - 12, 2.6, 3.6, 0.3, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(4.6, hipY - 4, 1.8, 2.4, -0.2, 0, TAU); ctx.fill();
        ctx.restore();
      }
      // apron pocket with the spoon handle sticking out of it
      ctx.fillStyle = C('#7c4022');
      rr(ctx, -5.6, hipY - 9, 11.2, 10, 1.6); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,190,0.45)'; ctx.lineWidth = 0.9; ctx.setLineDash([2, 1.7]);
      rr(ctx, -4.7, hipY - 8.1, 9.4, 8.2, 1.2); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#c9c2b0'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(3.4, hipY - 8.6); ctx.lineTo(5.2, hipY - 15); ctx.stroke();
      ctx.fillStyle = '#d8d2c2';
      ctx.beginPath(); ctx.ellipse(5.6, hipY - 16.2, 1.7, 2.3, 0.35, 0, TAU); ctx.fill();
      // waist tie: a band that goes round, with the loose ends hanging
      ctx.fillStyle = C('#6d3a1c');
      rr(ctx, -12.9, hipY + 0.6, 25.8, 5.4, 2.6); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.5; ctx.stroke();
      rr(ctx, -11.4, hipY + 1.8, 22.8, 1.3, 0.6); ctx.fillStyle = 'rgba(255,224,180,0.16)'; ctx.fill();
      // knot and the end that hangs
      ctx.fillStyle = C('#6d3a1c');
      rr(ctx, -13.6, hipY + 1.6, 4.6, 6.4, 2.0); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.2; ctx.stroke();
      rr(ctx, -14.2, hipY + 6.4, 4.2, 9.6, 1.8); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = 'rgba(255,224,180,0.14)';
      rr(ctx, -13.6, hipY + 7.4, 1.3, 7.4, 0.6); ctx.fill();
    }
    if (type === 'boss' && !tint) {
      ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.arc(shX + 1, shY + 9, 9.5, 0.12, Math.PI - 0.12); ctx.stroke();
      ctx.fillStyle = '#ffe680';
      ctx.beginPath(); ctx.arc(shX + 1, shY + 19, 3.8, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#8a6a10'; ctx.lineWidth = 1; ctx.stroke();
    }

    /* front leg */
    const fl = poly2(ctx, 2.5, hipY, pose.lF[0], 20, 12 * bulk, pose.lF[1], 18, 9 * bulk, C(pal.pants), pal.dark);
    drawShoe(ctx, fl.x2, fl.y2, pose.lF[1], C(pal.shoe), pal.dark, false);

    /* waistband: covers where the thighs meet the body */
    if (!isPlayer) {
      ctx.beginPath();
      rr(ctx, -HW + 0.5, hipY - 2.0, (HW - 0.5) * 2, 6.0, 2.8);
      ctx.fillStyle = C(pal.pants); ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 2.2; ctx.stroke();
    }

    /* front arm: sleeve over the upper half, skin below */
    const shx = shX + 4, shy = shY + 4;
    const ex = shx + Math.sin(pose.aF[0]) * 13, ey = shy + Math.cos(pose.aF[0]) * 13;
    const hx = ex + Math.sin(pose.aF[1]) * 11.5, hy = ey + Math.cos(pose.aF[1]) * 11.5;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(shx, shy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy);
    ctx.strokeStyle = pal.dark; ctx.lineWidth = 10.4 * bulk; ctx.stroke();
    ctx.strokeStyle = C(pal.skin); ctx.lineWidth = 7.8 * bulk; ctx.stroke();
    // sleeve
    const sx = shx + Math.sin(pose.aF[0]) * 7.4, sy = shy + Math.cos(pose.aF[0]) * 7.4;
    ctx.beginPath(); ctx.moveTo(shx, shy); ctx.lineTo(sx, sy);
    ctx.strokeStyle = C(pal.shirt); ctx.lineWidth = 8.4; ctx.stroke();
    if (!tint) {
      ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(sx, sy, 4.4, 0, TAU); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(shx, shy, capR + 0.3, 0, TAU);
    ctx.fillStyle = C(pal.shirt); ctx.fill();
    drawFist(ctx, hx, hy, pose.aF[1], C(pal.skin), pal.dark);
    if (!tint && !down) { // r149 identity kit: read the man before he swings
      if (type === 'thug' || type === 'saes') { // chain
        ctx.strokeStyle = type === 'saes' ? '#e8e2d2' : '#e8c27a'; ctx.lineWidth = 1.7;
        ctx.beginPath(); ctx.arc(shX + 1, shY + 4.5, 6.2, 0.35, Math.PI - 0.35); ctx.stroke();
      }
      if (type === 'brute' || type === 'general') { // armband + forearm ink
        ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(shx + Math.sin(pose.aF[0]) * 9, shy + Math.cos(pose.aF[0]) * 9);
        ctx.lineTo(shx + Math.sin(pose.aF[0]) * 12, shy + Math.cos(pose.aF[0]) * 12); ctx.stroke();
        ctx.strokeStyle = 'rgba(30,40,70,0.75)'; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(ex + 1, ey + 1); ctx.lineTo(hx - 2, hy - 1); ctx.stroke();
      }
      if (type === 'thrower') { // the slipper he is about to throw, in the back hand
        ctx.save(); ctx.translate(ba.x2, ba.y2); ctx.rotate(0.7);
        ctx.fillStyle = '#e8c27a'; ctx.beginPath(); ctx.ellipse(3, 0, 7, 3, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.1; ctx.stroke(); ctx.restore();
      }
      if (type === 'saes') { // wristband on the punching arm
        ctx.strokeStyle = '#d33a3a'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(ex + Math.sin(pose.aF[1]) * 7, ey + Math.cos(pose.aF[1]) * 7);
        ctx.lineTo(ex + Math.sin(pose.aF[1]) * 9.5, ey + Math.cos(pose.aF[1]) * 9.5); ctx.stroke();
      }
    }
    if (!down && f.atk && f.atk.phase === 'act' && (f.state === 'attack' || f.state === 'heavy' || f.state === 'act')) {
      // punch swoosh: the swing reads at phone size, direction included
      ctx.save(); ctx.strokeStyle = isPlayer ? 'rgba(255,224,150,0.85)' : 'rgba(255,170,140,0.65)';
      ctx.lineWidth = f.state === 'heavy' ? 5 : 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(shx, shy, 27, -0.9, 0.55); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(shx, shy, 31, -0.75, 0.4); ctx.stroke(); ctx.restore();
    }
    if (isPlayer) {
      f.fistW = { x: px + hx * f.face * s, y: py + (pose.bob || 0) + hy * s };
    }

    /* head */
    ctx.save();
    ctx.translate(headX, headY);
    ctx.rotate((pose.head || 0) * 0.6);
    // skull + jaw
    ctx.beginPath();
    ctx.moveTo(-11, -2);
    ctx.quadraticCurveTo(-11.4, -12.6, 0, -12.8);
    ctx.quadraticCurveTo(11.4, -12.6, 11, -2);
    ctx.quadraticCurveTo(10, 7.4, 5.2, 10.2);
    ctx.quadraticCurveTo(0, 12.2, -5.2, 10.2);
    ctx.quadraticCurveTo(-10, 7.4, -11, -2);
    ctx.closePath();
    ctx.fillStyle = C(pal.skin); ctx.fill();
    ctx.strokeStyle = pal.dark; ctx.lineWidth = 2.2; ctx.stroke();
    if (!tint) {
      // rim light on the side the lamps are, and a cool edge on the side they are not
      const lx = lampSideOf(f);
      ctx.strokeStyle = 'rgba(255,236,196,0.60)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(1, -1, 10.4, lx > 0 ? -1.15 : Math.PI - 0.35, lx > 0 ? 0.35 : Math.PI + 1.15);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(74,84,126,0.42)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(1, -1, 10.1, lx > 0 ? Math.PI - 0.45 : -1.25, lx > 0 ? Math.PI + 1.25 : 0.45);
      ctx.stroke();
      // ear
      ctx.beginPath(); ctx.ellipse(-8.6, 1.2, 2.8, 3.4, 0.1, 0, TAU);
      ctx.fillStyle = pal.skin2; ctx.fill();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.5; ctx.stroke();
      // hair
      if (type === 'brute' || type === 'boss' || type === 'general') {
        ctx.beginPath(); ctx.ellipse(-1.4, -5.6, 6.6, 3.2, -0.35, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(-10.8, -3.2);
        ctx.quadraticCurveTo(-11.6, -13.4, 0.4, -13.6);
        ctx.quadraticCurveTo(11.6, -13.4, 11.2, -4.2);
        ctx.quadraticCurveTo(9.6, -8.4, 3.4, -8.6);
        ctx.quadraticCurveTo(6.2, -10.6, 4.2, -11.8);
        ctx.quadraticCurveTo(-3.4, -10.4, -7.6, -6.4);
        ctx.quadraticCurveTo(-9.8, -5, -10.8, -3.2);
        ctx.closePath();
        ctx.fillStyle = pal.hair; ctx.fill();
      }
      if (isPlayer || type === 'saes') {
        ctx.fillStyle = type === 'saes' ? '#efe9da' : pal.accent;
        ctx.beginPath();
        ctx.moveTo(-11.6, -8.0);
        ctx.quadraticCurveTo(0, -12.6, 11.8, -7.6);
        ctx.lineTo(11.6, -4.6);
        ctx.quadraticCurveTo(0, -8.8, -11.6, -4.8);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.2; ctx.stroke();
        if (isPlayer) {
          // the band's two tails, well outside the head silhouette. with three bodies on one depth
          // line the only other difference is shirt colour, and colour is the first thing crowding
          // takes away: a shape that leaves the outline survives two shirts overlapping. the saes
          // keeps the band and loses the stub, so the two are not the same mark in two colours.
          const flapA = Math.sin((t || 0) * 7.4) * 1.7;
          const flapB = Math.sin((t || 0) * 7.4 + 1.15) * 1.7;
          const tail = (y0, y1, y2, fill) => {
            ctx.beginPath();
            ctx.moveTo(-11.0, y0);
            ctx.quadraticCurveTo(-17.6, y1, -23.5, y2);
            ctx.quadraticCurveTo(-17.0, y2 + 3.2, -10.8, y0 + 2.0);
            ctx.closePath();
            ctx.fillStyle = fill; ctx.fill();
            ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.1; ctx.stroke();
          };
          tail(-7.4, -12.2 - flapA, -10.5 - flapA, pal.accent);
          tail(-5.0, -7.6 - flapB, -2.6 - flapB, '#a82a2a');
          if (FM.tag) FM.tag('hero-tail', { x: -23.5, y: -10.5 - flapA, colour: pal.accent });
        }
      }
      if (type === 'thug' || type === 'thrower') {
        ctx.fillStyle = '#1b1b22';
        ctx.beginPath();
        ctx.moveTo(-11.4, -6.4);
        ctx.quadraticCurveTo(0.6, -16.4, 12, -6.2);
        ctx.lineTo(13.4, -3.4);
        ctx.quadraticCurveTo(14.6, -2.8, 14.2, -1.4);
        ctx.lineTo(4.6, -3.8);
        ctx.quadraticCurveTo(-1, -5.4, -11.4, -3.4);
        ctx.closePath(); ctx.fill();
      }
      if (type === 'thrower') {
        ctx.fillStyle = '#f2b544';
        ctx.beginPath(); ctx.moveTo(-11, -5.6); ctx.quadraticCurveTo(0, -9.6, 11.2, -5.2);
        ctx.lineTo(11, -3); ctx.quadraticCurveTo(0, -7.2, -11, -3.2); ctx.closePath(); ctx.fill();
      }
      if (type === 'general') {
        // a red cap pulled low: the silhouette of the head is what tells the two bosses apart at
        // a glance, before either of them moves
        ctx.fillStyle = '#a8232c';
        ctx.beginPath(); ctx.ellipse(0, -13.4, 12.4, 7.6, 0, Math.PI, TAU); ctx.fill();
        ctx.strokeStyle = '#6d1419'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.fillStyle = '#8c1c24'; rr(ctx, 6.5, -11.6, 9.4, 2.6, 1.2); ctx.fill();
        ctx.fillStyle = '#e8c27a'; rr(ctx, -11.6, -9.6, 23.2, 2.2, 1.1); ctx.fill();
      }
      if (type === 'boss') {
        ctx.fillStyle = '#141018'; rr(ctx, 1.8, -3.8, 11.6, 4.2, 1.8); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath(); ctx.moveTo(3, -3.2); ctx.lineTo(6.2, -3.2); ctx.lineTo(4.2, -1); ctx.closePath(); ctx.fill();
      }
    }
    if (!tint) {
      // face volume (r150): cheek plane, jaw shadow under the cheekbone, hair strands
      ctx.fillStyle = 'rgba(90,45,25,0.20)';
      ctx.beginPath(); ctx.ellipse(-3.5, 4.5, 5.5, 6.5, 0.25, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,236,205,0.16)';
      ctx.beginPath(); ctx.ellipse(5.5, -2.5, 4.6, 5.2, 0.2, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(60,30,18,0.35)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6.5, 7.5); ctx.quadraticCurveTo(0, 11.6, 6.5, 9.8); ctx.stroke();
      if (!(type === 'brute' || type === 'boss' || type === 'general')) {
        ctx.strokeStyle = 'rgba(255,230,200,0.20)'; ctx.lineWidth = 0.9;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          ctx.moveTo(-7 + i * 4.4, -11.6 + Math.abs(i - 1.5) * 0.7);
          ctx.quadraticCurveTo(-5.4 + i * 4.4, -8.6, -3.6 + i * 4.2, -7.4);
        }
        ctx.stroke();
      }
    }
    // ---- one shared face for every type, in three states -------------------
    // calm: sclera + pupil (never a solid hole). hurt: eyes screwed shut, brows down, mouth open.
    // dead: X eyes, held still before the body starts to fall.
    const ink = tint ? '#20120f' : '#20140f';
    const hurtFace = f.state === 'hurt';
    const deadFace = f.state === 'dying';
    if (deadFace) {
      // X eyes: two strokes over each eye, thick enough to read at 360
      // a pale socket behind the X: dark-on-white reads at 360, dark-on-tan does not
      ctx.beginPath(); ctx.ellipse(5.0, 0.5, 3.3, 3.5, 0, 0, TAU);
      ctx.fillStyle = tint ? '#f6ece0' : '#fdf7ee'; ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = 2.0; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(2.9, -1.6); ctx.lineTo(7.2, 2.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(2.9, 2.6); ctx.lineTo(7.2, -1.6); ctx.stroke();
      ctx.strokeStyle = tint ? '#20120f' : pal.hair; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(0.8, -4.8); ctx.lineTo(9.4, -3.9); ctx.stroke();
      ctx.fillStyle = tint ? 'rgba(70,40,32,0.85)' : pal.skin2;
      ctx.beginPath(); ctx.moveTo(9.6, 0.4); ctx.lineTo(12.4, 2.8); ctx.lineTo(9.2, 3.3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = tint ? 'rgba(36,20,16,0.85)' : pal.hair;
      ctx.beginPath(); ctx.ellipse(6.4, 4.9, 4.3, 1.5, -0.06, 0, TAU); ctx.fill();
      // slack, half-open mouth
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.ellipse(6.2, 8.4, 2.0, 1.3, 0, 0, TAU); ctx.fill();
    } else if (hurtFace) {
      // eyes screwed shut: the lid closes into a hard downward arc
      ctx.strokeStyle = ink; ctx.lineWidth = 2.0; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(2.4, 1.5); ctx.quadraticCurveTo(5.1, -2.0, 7.7, 1.3); ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(3.4, 2.6); ctx.quadraticCurveTo(5.2, 0.6, 7.0, 2.5); ctx.stroke();
      // brows driven down toward the nose
      ctx.strokeStyle = tint ? '#20120f' : pal.hair; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(0.4, -5.8); ctx.lineTo(9.2, -2.4); ctx.stroke();
      ctx.fillStyle = tint ? 'rgba(70,40,32,0.85)' : pal.skin2;
      ctx.beginPath(); ctx.moveTo(9.6, 0.4); ctx.lineTo(12.4, 2.8); ctx.lineTo(9.2, 3.3); ctx.closePath(); ctx.fill();
      // moustache rides up over an open mouth
      ctx.fillStyle = tint ? 'rgba(36,20,16,0.85)' : pal.hair;
      ctx.beginPath(); ctx.ellipse(6.4, 4.4, 4.3, 1.4, -0.10, 0, TAU); ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.ellipse(6.1, 7.9, 2.5, 2.0, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = tint ? 'rgba(120,40,36,0.9)' : '#7d2b26';
      ctx.beginPath(); ctx.ellipse(6.1, 8.5, 1.5, 1.0, 0, 0, TAU); ctx.fill();
    } else {
      ctx.beginPath(); ctx.ellipse(5.0, 0.6, 3.0, 3.3, 0, 0, TAU);
      ctx.fillStyle = '#fdf7ee'; ctx.fill();
      ctx.strokeStyle = 'rgba(30,16,12,0.65)'; ctx.lineWidth = 1.0; ctx.stroke();
      ctx.beginPath(); ctx.arc(5.9, 0.7, 1.5, 0, TAU); ctx.fillStyle = ink; ctx.fill();
      ctx.beginPath(); ctx.arc(6.5, -0.1, 0.55, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
      // brow: same weight and ink as the mouth so neither can fade out alone
      ctx.strokeStyle = tint ? '#20120f' : pal.hair; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0.8, -4.8); ctx.lineTo(9.4, -3.9); ctx.stroke();
      // nose
      ctx.fillStyle = tint ? 'rgba(70,40,32,0.85)' : pal.skin2;
      ctx.beginPath(); ctx.moveTo(9.6, 0.4); ctx.lineTo(12.4, 2.8); ctx.lineTo(9.2, 3.3); ctx.closePath(); ctx.fill();
      // moustache + mouth, spread across the lower face
      ctx.fillStyle = tint ? 'rgba(36,20,16,0.85)' : pal.hair;
      ctx.beginPath(); ctx.ellipse(6.4, 4.9, 4.3, 1.5, -0.06, 0, TAU); ctx.fill();
      ctx.strokeStyle = tint ? '#20120f' : 'rgba(60,20,16,0.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(3.4, 9.2); ctx.lineTo(9.6, 8.9); ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }

  function drawDog(ctx, f, t) {
    const s = depthScale(f.z) * 1.22;
    const px = f.x, py = feetY(f.z);
    const down = f.state === 'down' || f.state === 'dying';
    const flashK = f.flash > 0 ? Math.min(0.5, f.flash * 5) : 0;
    const C = c => flashK > 0.05 ? mixWhite(c, flashK) : c;
    ctx.save();
    ctx.globalAlpha = 0.32; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(px, py + 1, 19 * s, 5 * s, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(px, py); ctx.scale(f.face * s, s);
    if (down) { ctx.translate(0, 4); ctx.scale(1.12, 0.5); }
    const gait = Math.sin(f.walkPhase || 0) * 0.55;
    const fur = C('#6f4f30'), furD = C('#523a22'), dark = '#241608';
    // legs (short)
    const legs = [[-11, gait], [-7, -gait], [8, -gait], [12, gait]];
    for (const L of legs) {
      ctx.lineCap = 'round';
      ctx.strokeStyle = dark; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(L[0], -15); ctx.lineTo(L[0] + L[1] * 4, -1); ctx.stroke();
      ctx.strokeStyle = furD; ctx.lineWidth = 3.8;
      ctx.beginPath(); ctx.moveTo(L[0], -15); ctx.lineTo(L[0] + L[1] * 4, -1); ctx.stroke();
    }
    // body
    ctx.beginPath(); ctx.ellipse(-1, -20, 16, 8.5, 0.02, 0, TAU);
    ctx.fillStyle = fur; ctx.fill(); ctx.strokeStyle = dark; ctx.lineWidth = 2.3; ctx.stroke();
    // tail
    ctx.beginPath(); ctx.moveTo(-15, -24);
    ctx.quadraticCurveTo(-24, -34 - Math.sin(t * 14) * 3, -22, -20);
    ctx.strokeStyle = dark; ctx.lineWidth = 5.2; ctx.stroke();
    ctx.strokeStyle = furD; ctx.lineWidth = 3; ctx.stroke();
    // head
    ctx.beginPath(); ctx.ellipse(13, -25, 8.5, 7.5, -0.18, 0, TAU);
    ctx.fillStyle = fur; ctx.fill(); ctx.strokeStyle = dark; ctx.lineWidth = 2.3; ctx.stroke();
    // ear
    ctx.beginPath(); ctx.moveTo(9.5, -31); ctx.lineTo(11, -39); ctx.lineTo(15.5, -30.5); ctx.closePath();
    ctx.fillStyle = furD; ctx.fill(); ctx.strokeStyle = dark; ctx.lineWidth = 1.7; ctx.stroke();
    // snout
    ctx.beginPath(); ctx.ellipse(20.5, -22.5, 4.6, 3.2, 0.12, 0, TAU);
    ctx.fillStyle = furD; ctx.fill(); ctx.strokeStyle = dark; ctx.lineWidth = 1.6; ctx.stroke();
    if (flashK < 0.05) {
      ctx.beginPath(); ctx.arc(23.2, -23.2, 1.7, 0, TAU); ctx.fillStyle = '#140d09'; ctx.fill();
      ctx.beginPath(); ctx.arc(15.5, -27, 1.8, 0, TAU); ctx.fillStyle = '#140d09'; ctx.fill();
      ctx.beginPath(); ctx.arc(16.2, -27.4, 0.6, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill();
      if (f.state === 'wind' || f.state === 'act') {
        ctx.fillStyle = '#d95b6a';
        ctx.beginPath(); ctx.ellipse(20, -18.5, 2.2, 3.2, 0.3, 0, TAU); ctx.fill();
      }
      // collar
      ctx.strokeStyle = '#d33a3a'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(7.5, -28); ctx.lineTo(8.5, -21); ctx.stroke();
    }
    ctx.restore();
  }

  function drawPortrait(ctx, cx, cy, r, type) {
    const pal = PAL[type] || PAL.player;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
    const bg = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    bg.addColorStop(0, '#8a4a34'); bg.addColorStop(1, '#2e1620');
    ctx.fillStyle = bg; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.translate(cx, cy + r * 0.35);
    const k = r / 15;
    ctx.scale(k, k);
    // shoulders
    ctx.fillStyle = pal.shirt;
    ctx.beginPath(); ctx.ellipse(0, 6, 15, 10, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = pal.dark; ctx.lineWidth = 2; ctx.stroke();
    // head
    ctx.beginPath(); ctx.ellipse(0, -4, 11, 11.5, 0, 0, TAU);
    ctx.fillStyle = pal.skin; ctx.fill();
    ctx.strokeStyle = pal.dark; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.moveTo(-10.4, -6); ctx.quadraticCurveTo(-10, -16, 0, -16);
    ctx.quadraticCurveTo(10.4, -16, 10.2, -6);
    ctx.quadraticCurveTo(4, -10, -10.4, -6); ctx.closePath(); ctx.fill();
    if (type === 'player') {
      ctx.fillStyle = pal.accent;
      ctx.beginPath(); ctx.moveTo(-11, -8.4); ctx.quadraticCurveTo(0, -12, 11, -8);
      ctx.lineTo(11, -5.4); ctx.quadraticCurveTo(0, -9, -11, -5.6); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fdf7ee';
    ctx.beginPath(); ctx.ellipse(-4, -2, 2.6, 3, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(4.2, -2, 2.6, 3, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#20140f';
    ctx.beginPath(); ctx.arc(-3.4, -1.6, 1.3, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(4.8, -1.6, 1.3, 0, TAU); ctx.fill();
    ctx.fillStyle = pal.hair;
    ctx.beginPath(); ctx.ellipse(0, 5.4, 5, 2, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  FM.drawHuman = drawHuman;
  FM.drawDog = drawDog;
  FM.PAL = PAL;
  FM.rr = rr;
  FM._pose = { attackPose, enemyPose, POSE, P };

  /* ---------------- static street backdrop ---------------- */
  // The second half of the campaign happens in a night market: same street, dressed. Drawn as an
  // overlay on the baked street rather than a second scene, so the geometry the fights were tuned on
  // does not move - only what is behind it.
  /* ---------------- surface, light and depth ----------------
     One light for the whole street, from the top-left, and it is the same angle on the walls, the
     awnings, the men and their shadows. The textures are small tiles painted once at load and
     repeated: no per-frame cost, and the same call on a phone that has nothing to spare. */
  const LIGHT = { x: -0.55, y: -0.83 };
  FM.LIGHT = LIGHT;

  function hash01(i, j) {
    let h = (i * 374761393 + j * 668265263) | 0;
    h = (h ^ (h >> 13)) * 1274126177 | 0;
    return ((h ^ (h >> 16)) >>> 0) / 4294967296;
  }

  const TEX = {};
  function tile(name, w, h, paint) {
    if (TEX[name]) return TEX[name];
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (g) paint(g, w, h);
    TEX[name] = c;
    return c;
  }
  // brick, at the size a brick is next to a man 130 units tall: a course every 8 units, two bricks
  // across the tile with the rows offset, so the seam never lines up with itself
  function texBrick() {
    return tile('brick', 64, 30, function (g) {
      g.fillStyle = '#2b2028'; g.fillRect(0, 0, 64, 30);          // mortar, lighter than the brick
      for (let r = 0; r < 6; r++) {
        const off = (r % 2) ? -8 : 0;
        for (let i = -1; i < 5; i++) {
          const x = off + i * 16, y = r * 5;
          const k = hash01(i + r * 7, r * 3 + 1);
          const v = 0.70 + k * 0.66;
          g.fillStyle = 'rgb(' + Math.round(112 * v) + ',' + Math.round(74 * v) + ',' + Math.round(66 * v) + ')';
          g.fillRect(x + 0.5, y + 0.5, 15, 4);
          g.fillStyle = 'rgba(255,226,190,0.14)';
          g.fillRect(x + 0.5, y + 0.5, 15, 0.7);
          g.fillStyle = 'rgba(0,0,0,0.22)';
          g.fillRect(x + 0.5, y + 3.9, 15, 0.7);
          // the odd brick has been knocked out and patched with something darker
          if (hash01(i * 3 + r, r * 5 + 2) > 0.9) {
            g.fillStyle = 'rgba(0,0,0,0.30)';
            g.fillRect(x + 1.4, y + 1.1, 12.4, 2.6);
          }
        }
      }
    });
  }

  // plaster for the alley: a wash of speckle, no pattern you can name
  function texPlaster() {
    return tile('plaster', 32, 32, function (g) {
      g.fillStyle = '#3a3038'; g.fillRect(0, 0, 32, 32);
      for (let i = 0; i < 90; i++) {
        const x = hash01(i, 1) * 32, y = hash01(i, 2) * 32, a = 0.05 + hash01(i, 3) * 0.16;
        g.fillStyle = hash01(i, 4) > 0.5 ? 'rgba(255,240,215,' + a + ')' : 'rgba(0,0,0,' + a + ')';
        g.fillRect(x, y, 1 + hash01(i, 5) * 2, 1 + hash01(i, 6) * 2);
      }
    });
  }
  // asphalt: grain, and the grain is what makes a road a road instead of a brown rectangle
  function texAsphalt() {
    return tile('asphalt', 32, 32, function (g) {
      g.fillStyle = '#4a4240'; g.fillRect(0, 0, 32, 32);
      for (let i = 0; i < 140; i++) {
        const x = hash01(i, 11) * 32, y = hash01(i, 12) * 32, k = hash01(i, 13);
        g.fillStyle = k > 0.62 ? 'rgba(255,244,224,' + (0.04 + k * 0.10) + ')' : 'rgba(0,0,0,' + (0.06 + k * 0.16) + ')';
        g.fillRect(x, y, 1 + k, 1 + k);
      }
    });
  }

  function fillTex(ctx, t, x, y, w, h, alpha, op) {
    if (!ctx.createPattern) return;
    const pat = ctx.createPattern(t, 'repeat');
    if (!pat) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = op || 'overlay';
    ctx.fillStyle = pat;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // the shadow every object stands in: darkest where it touches the ground, and it leans away from
  // the light instead of sitting under the feet like a coin
  function contactShadow(ctx, x, y, rx, ry, alpha) {
    if (!ctx.createRadialGradient) return;
    const g = ctx.createRadialGradient(x + rx * 0.18, y, 1, x + rx * 0.18, y, rx * 1.15);
    g.addColorStop(0, 'rgba(0,0,0,' + (alpha || 0.5) + ')');
    g.addColorStop(0.5, 'rgba(0,0,0,' + (alpha || 0.5) * 0.45 + ')');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x + rx * 0.18, y, rx * 1.15, ry, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // one pass over the finished street: textures on the surfaces, one light over all of it, and the
  // far half pushed back. Called for the day bake and the night bake both - the market is the street
  // the player sees most of the run, and a treated day street next to a flat night one reads as two
  // different games.
  // a window is a hole in a wall: the reveal above it is in shade, the frame stands proud of the
  // face, and the sill throws a shadow down the brick under it
  function window1(ctx, x, y, w, h, glass, lit) {
    // the reveal: dark on the side the light comes from, lit on the opposite edge
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(x - 2.5, y - 2.5, w + 5, 3.2);
    ctx.fillStyle = 'rgba(255,236,206,0.16)';
    ctx.fillRect(x - 2.5, y + h + 0.7, w + 5, 1.8);
    // the glass, sunk behind the frame
    ctx.fillStyle = glass;
    rr(ctx, x, y, w, h, 2.5); ctx.fill();
    const gg = ctx.createLinearGradient(x, y, x + w * 0.7, y + h);
    gg.addColorStop(0, lit ? 'rgba(255,214,150,0.55)' : 'rgba(120,140,190,0.20)');
    gg.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = gg;
    rr(ctx, x, y, w, h, 2.5); ctx.fill();
    // the frame's inner shadow, deepest at the top-left where the reveal covers it
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x, y, w, 2.2);
    ctx.fillRect(x, y, 2.0, h);
    ctx.strokeStyle = lit ? '#f6d79a' : '#120c12'; ctx.lineWidth = 1.8;
    rr(ctx, x, y, w, h, 2.5); ctx.stroke();
    // the sill: proud of the wall, catching the light on top, throwing a shadow underneath
    ctx.fillStyle = lit ? '#8a6a4a' : '#5a4048';
    rr(ctx, x - 3.5, y + h + 1.5, w + 7, 3.6, 1.4); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,210,0.30)';
    ctx.fillRect(x - 3.5, y + h + 1.5, w + 7, 1.1);
    ctx.fillStyle = 'rgba(0,0,0,0.40)';
    ctx.fillRect(x - 3.5, y + h + 5.1, w + 7, 2.6);
  }

  // one wall, textured before anything is painted on it: a window frame is not made of brick
  function wallTex(ctx, x, y, w, h, brickAlpha) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    fillTex(ctx, texBrick(), x, y, w, h, brickAlpha, 'soft-light');
    fillTex(ctx, texPlaster(), x, y, w, h, 0.16, 'soft-light');
    // a wall is not a pattern: a patch where the render fell off, a course of newer brick, and
    // water that has been running down it from the gutter for years
    const seed = Math.round(x + y * 3);
    for (let i = 0; i < 3; i++) {
      const px = x + hash01(seed + i, 7) * (w - 40), py = y + hash01(seed + i, 8) * (h - 30);
      const pw = 18 + hash01(seed + i, 9) * 34, ph = 12 + hash01(seed + i, 10) * 26;
      ctx.fillStyle = 'rgba(196,168,146,' + (0.10 + hash01(seed + i, 11) * 0.12) + ')';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + pw, py + 3);
      ctx.lineTo(px + pw - 4, py + ph);
      ctx.lineTo(px + 3, py + ph - 2);
      ctx.closePath(); ctx.fill();
    }
    for (let i = 0; i < 2; i++) {
      const sx = x + 10 + hash01(seed + i, 21) * (w - 20);
      const wg = ctx.createLinearGradient(0, y, 0, y + h * 0.8);
      wg.addColorStop(0, 'rgba(20,12,16,0.34)');
      wg.addColorStop(1, 'rgba(20,12,16,0)');
      ctx.fillStyle = wg;
      ctx.fillRect(sx, y, 5 + hash01(seed + i, 22) * 7, h * 0.8);
    }
    ctx.restore();
  }

  function paintSurfaces(ctx) {
    // the road: grain that thins with distance, banded so the near kerb is not the far kerb
    const BANDS = 9, top = 404, bot = H;
    for (let i = 0; i < BANDS; i++) {
      const y0 = top + (bot - top) * (i / BANDS), y1 = top + (bot - top) * ((i + 1) / BANDS);
      fillTex(ctx, texAsphalt(), 0, y0, W, y1 - y0 + 1, 0.07 + 0.30 * Math.pow(i / (BANDS - 1), 1.4), 'overlay');
    }

    // use marks: a road that has carried carts and cars, not a clean slab
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 404, W, H - 404); ctx.clip();
    ctx.strokeStyle = 'rgba(12,8,10,0.30)'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-20, 470); ctx.bezierCurveTo(120, 460, 240, 486, 380, 468); ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(-20, 512); ctx.bezierCurveTo(140, 498, 250, 526, 380, 506); ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const sx = hash01(i, 31) * W, sy = 430 + hash01(i, 32) * (H - 440);
      const r = 14 + hash01(i, 33) * 34;
      const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, r);
      sg.addColorStop(0, 'rgba(10,6,8,' + (0.10 + hash01(i, 34) * 0.16) + ')');
      sg.addColorStop(1, 'rgba(10,6,8,0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.ellipse(sx, sy, r, r * 0.42, 0, 0, TAU); ctx.fill();
    }
    const dust = ctx.createLinearGradient(0, 404, 0, 448);
    dust.addColorStop(0, 'rgba(214,186,150,0.22)');
    dust.addColorStop(1, 'rgba(214,186,150,0)');
    ctx.fillStyle = dust; ctx.fillRect(0, 404, W, 44);
    ctx.restore();

    // the light itself: bright at the top-left corner, and the bottom-right of the street in shade
    const lg = ctx.createLinearGradient(0, 0, W * 0.9, H * 0.85);
    lg.addColorStop(0, 'rgba(255,240,205,0.32)');
    lg.addColorStop(0.45, 'rgba(255,238,200,0.04)');
    lg.addColorStop(1, 'rgba(10,6,16,0.14)');
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // depth: the far end of the street loses contrast and goes cool, the near end keeps its warmth
    const dg = ctx.createLinearGradient(0, 60, 0, 470);
    dg.addColorStop(0, 'rgba(104,118,170,0.26)');
    dg.addColorStop(0.5, 'rgba(96,104,150,0.10)');
    dg.addColorStop(1, 'rgba(90,96,130,0)');
    ctx.fillStyle = dg; ctx.fillRect(0, 60, W, 400);
  }


  // r149 hara dressing: shops that glow, laundry, posters, foreground props at the frame edges.
  // Baked with the backdrop (zero per-frame cost); edges/top only, never over the fighting lane.
  function paintHaraPlus(ctx) {
    // warm shop glow spilling from both sides onto the lane
    for (const L of [[36, 356, 120, '255,190,110'], [324, 350, 120, '255,170,100'], [180, 300, 90, '140,240,200']]) {
      const g = ctx.createRadialGradient(L[0], L[1], 4, L[0], L[1], L[2]);
      g.addColorStop(0, 'rgba(' + L[3] + ',0.30)'); g.addColorStop(1, 'rgba(' + L[3] + ',0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(L[0], L[1], L[2], L[2] * 0.72, 0, 0, TAU); ctx.fill();
    }
    // second, lower string of festoon lights across the alley mouth
    ctx.strokeStyle = 'rgba(16,10,14,0.9)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-6, 214); ctx.quadraticCurveTo(180, 252, 366, 210); ctx.stroke();
    const cols = ['#ffd98a', '#ff9d7a', '#9fe8c8', '#ffd98a', '#a8c8ff'];
    for (let i = 0; i < 13; i++) {
      const p = i / 12, x = -6 + 372 * p, y = 214 + Math.sin(p * Math.PI) * 34 - p * 4;
      const gl = ctx.createRadialGradient(x, y + 7, 0, x, y + 7, 12);
      gl.addColorStop(0, 'rgba(255,220,160,0.75)'); gl.addColorStop(1, 'rgba(255,210,140,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y + 7, 12, 0, TAU); ctx.fill();
      ctx.fillStyle = cols[i % cols.length]; ctx.beginPath(); ctx.arc(x, y + 7, 2.7, 0, TAU); ctx.fill();
    }
    // laundry line upper-left, AC unit + poster upper-right
    ctx.strokeStyle = 'rgba(20,14,18,0.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(4, 128); ctx.quadraticCurveTo(64, 140, 124, 126); ctx.stroke();
    const cloth = [['#e8e2d2', 14, 20], ['#7ab8d8', 40, 16], ['#e8a8b8', 64, 22], ['#f2d98a', 92, 15]];
    for (const c of cloth) { ctx.fillStyle = c[0]; ctx.globalAlpha = 0.92;
      ctx.beginPath(); ctx.moveTo(c[1], 130); ctx.lineTo(c[1] + c[2], 129); ctx.lineTo(c[1] + c[2] - 2, 152); ctx.lineTo(c[1] + 2, 153); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#8a8f96'; rr(ctx, 292, 150, 34, 24, 3); ctx.fill();
    ctx.strokeStyle = '#3a3e44'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath(); ctx.arc(309, 162, 8, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(301, 162); ctx.lineTo(317, 162); ctx.moveTo(309, 154); ctx.lineTo(309, 170); ctx.stroke();
    ctx.save(); ctx.translate(250, 196); ctx.rotate(-0.05);
    ctx.fillStyle = '#e8dcc0'; rr(ctx, -13, -17, 26, 34, 2); ctx.fill();
    ctx.fillStyle = '#b8342f'; ctx.fillRect(-13, -17, 26, 9);
    ctx.fillStyle = '#3a2a1a'; ctx.font = '900 8px Cairo, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('ماتش', 0, -10); ctx.font = '700 7px Cairo, sans-serif'; ctx.fillText('الجمعة', 0, 4);
    ctx.fillStyle = '#8a6a4a'; ctx.fillRect(-9, 9, 18, 2); ctx.fillRect(-9, 13, 14, 2); ctx.restore();
    // hanging alley sign
    ctx.strokeStyle = '#1a1017'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(126, 238); ctx.lineTo(126, 252); ctx.stroke();
    ctx.fillStyle = '#5a2a1a'; rr(ctx, 96, 252, 60, 20, 4); ctx.fill();
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#ffe6ae'; ctx.font = '900 10px Cairo, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('حارة الفول', 126, 263);
    // kerb paint stripes + a puddle catching the lamps
    for (let i = 0; i < 9; i++) { ctx.fillStyle = i % 2 ? 'rgba(232,226,210,0.5)' : 'rgba(24,16,18,0.55)';
      ctx.beginPath(); ctx.moveTo(i * 42, 404); ctx.lineTo(i * 42 + 22, 404); ctx.lineTo(i * 42 + 18, 411); ctx.lineTo(i * 42 - 4, 411); ctx.closePath(); ctx.fill(); }
    const pd = ctx.createRadialGradient(252, 566, 2, 252, 566, 46);
    pd.addColorStop(0, 'rgba(255,214,150,0.34)'); pd.addColorStop(0.6, 'rgba(150,170,220,0.16)'); pd.addColorStop(1, 'rgba(150,170,220,0)');
    ctx.fillStyle = pd; ctx.beginPath(); ctx.ellipse(252, 566, 46, 13, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,236,200,0.4)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(252, 566, 34, 9, 0, 0.3, 2.6); ctx.stroke();
    // foreground props hugging the edges: barrel left, tea stools right
    ctx.fillStyle = '#2e5a6a'; rr(ctx, -8, 548, 30, 52, 6); ctx.fill();
    ctx.strokeStyle = '#16303a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,236,200,0.20)'; ctx.fillRect(-8, 560, 30, 4); ctx.fillRect(-8, 584, 30, 4);
    ctx.fillStyle = '#7a4a2a'; rr(ctx, 330, 572, 34, 8, 3); ctx.fill();
    ctx.fillStyle = '#5a3418'; ctx.fillRect(334, 580, 5, 22); ctx.fillRect(354, 580, 5, 22);
    ctx.fillStyle = '#c9a227'; ctx.beginPath(); ctx.ellipse(347, 570, 9, 3, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e8e2d2'; rr(ctx, 342, 562, 5, 7, 1.5); ctx.fill(); rr(ctx, 350, 562, 5, 7, 1.5); ctx.fill();
    // centre-lane warm pool so fighters stand in light, not in a brown slab
    const pool = ctx.createRadialGradient(180, 520, 8, 180, 520, 190);
    pool.addColorStop(0, 'rgba(255,205,140,0.20)'); pool.addColorStop(1, 'rgba(255,205,140,0)');
    ctx.fillStyle = pool; ctx.beginPath(); ctx.ellipse(180, 520, 190, 96, 0, 0, TAU); ctx.fill();
  }

  function paintMarket(ctx) {
    // the light drops and warms: a wash over the sky, not a new sky
    const night = ctx.createLinearGradient(0, 0, 0, 470);
    night.addColorStop(0, 'rgba(18,10,34,0.86)');
    night.addColorStop(0.55, 'rgba(40,14,40,0.55)');
    night.addColorStop(1, 'rgba(120,40,30,0.18)');
    ctx.fillStyle = night; ctx.fillRect(0, 0, W, 470);

    // the alley has a street behind it, not a painted wall: a second row of buildings, further off,
    // lower contrast and slightly desaturated, so the awnings hang in front of something
    ctx.save();
    for (let i = 0; i < 8; i++) {
      const bx = -14 + i * 50, bw = 40 + hash01(i, 61) * 22;
      const by = 198 + hash01(i, 62) * 40;
      ctx.fillStyle = i % 2 ? 'rgba(58,50,80,0.62)' : 'rgba(48,42,68,0.66)';
      ctx.fillRect(bx, by, bw, 302 - by);
      ctx.fillStyle = 'rgba(30,26,44,0.55)';
      ctx.fillRect(bx - 2, by - 5, bw + 4, 6);
      // far windows: a few dim lights, no detail
      for (let wy = by + 12; wy < 288; wy += 17) {
        for (let wx = bx + 6; wx < bx + bw - 8; wx += 14) {
          const lit = hash01(i * 13 + wx, wy);
          if (lit > 0.72) {
            ctx.fillStyle = 'rgba(255,206,140,' + (0.14 + lit * 0.16).toFixed(3) + ')';
            ctx.fillRect(wx, wy, 6, 8);
          } else {
            ctx.fillStyle = 'rgba(20,16,30,0.35)';
            ctx.fillRect(wx, wy, 6, 8);
          }
        }
      }
    }
    // haze sits between that row and the awnings: distance, not fog
    const hz = ctx.createLinearGradient(0, 190, 0, 330);
    hz.addColorStop(0, 'rgba(126,116,158,0.04)');
    hz.addColorStop(0.65, 'rgba(126,116,158,0.30)');
    hz.addColorStop(1, 'rgba(120,110,152,0.10)');
    ctx.fillStyle = hz; ctx.fillRect(0, 190, W, 140);
    ctx.restore();

    // awnings: striped canvas over the shopfronts, alternating so the row reads as a market
    const awn = [[4, 300, 74], [86, 306, 62], [156, 298, 70], [234, 304, 58], [300, 300, 62]];
    for (let i = 0; i < awn.length; i++) {
      const [x, y, w] = awn[i];
      ctx.fillStyle = i % 2 ? '#e8d6b0' : '#c8402f';
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 5, y + 26); ctx.lineTo(x + 5, y + 26);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = i % 2 ? '#c8402f' : '#e8d6b0';
      for (let k = 0; k < 4; k++) ctx.fillRect(x + 6 + k * (w - 12) / 4, y + 4, (w - 12) / 8, 22);
      ctx.fillStyle = 'rgba(30,12,16,0.35)';
      ctx.fillRect(x + 2, y + 26, w - 4, 4);
    }

    // bulbs on a slack wire: the thing that says "night market" faster than anything else
    ctx.strokeStyle = 'rgba(20,12,20,0.55)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 4) {
      const y = 236 + Math.sin((x / W) * Math.PI * 2.4) * 12;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 0; i <= 11; i++) {
      const x = 8 + i * 32, y = 236 + Math.sin((x / W) * Math.PI * 2.4) * 12 + 5;
      const gl = ctx.createRadialGradient(x, y, 1, x, y, 14);
      gl.addColorStop(0, 'rgba(255,214,140,0.85)');
      gl.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, 14, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe6b0'; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, TAU); ctx.fill();
    }

    // a fruit stall at the left curb and a cart at the right: silhouettes the fighters pass in front of
    ctx.fillStyle = '#2a1a2a';
    ctx.fillRect(6, 392, 78, 46);
    ctx.fillStyle = '#3a2436';
    ctx.fillRect(0, 384, 92, 10);
    const fruit = ['#d9482f', '#e0a12f', '#8fbf3f', '#c33a5a'];
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = fruit[i % fruit.length];
      ctx.beginPath(); ctx.arc(12 + (i % 6) * 12, 388 - Math.floor(i / 6) * 9, 4.6, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#241626';
    ctx.fillRect(296, 396, 58, 42);
    ctx.fillStyle = '#3a2436';
    ctx.fillRect(292, 388, 66, 9);
    ctx.fillStyle = 'rgba(255,206,130,0.9)';
    ctx.beginPath(); ctx.arc(325, 384, 3.2, 0, TAU); ctx.fill();

    // the stalls stand on the ground: without this they read as pictures pasted on the road
    contactShadow(ctx, 46, 440, 44, 11, 0.5);
    contactShadow(ctx, 326, 440, 36, 10, 0.5);

    // lanterns on the wall behind, each with its own small glow
    for (const [lx, ly] of [[44, 336], [140, 344], [262, 340], [330, 348]]) {
      const g2 = ctx.createRadialGradient(lx, ly, 1, lx, ly, 18);
      g2.addColorStop(0, 'rgba(255,190,120,0.55)');
      g2.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(lx, ly, 18, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffcf8a'; ctx.fillRect(lx - 3, ly - 6, 6, 10);
    }
  }

  function paintBackdrop(ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, 430);
    sky.addColorStop(0, '#1d1330');
    sky.addColorStop(0.34, '#5a2749');
    sky.addColorStop(0.58, '#a8463c');
    sky.addColorStop(0.78, '#e07f45');
    sky.addColorStop(1, '#ffc27a');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 430);

    const sunG = ctx.createRadialGradient(262, 330, 4, 262, 330, 120);
    sunG.addColorStop(0, 'rgba(255,225,160,0.95)');
    sunG.addColorStop(0.25, 'rgba(255,180,110,0.45)');
    sunG.addColorStop(1, 'rgba(255,150,90,0)');
    ctx.fillStyle = sunG; ctx.fillRect(100, 180, 340, 340);
    ctx.beginPath(); ctx.arc(262, 330, 30, 0, TAU); ctx.fillStyle = '#ffe9b0'; ctx.fill();

    const hz = ctx.createLinearGradient(0, 250, 0, 404);
    hz.addColorStop(0, 'rgba(255,170,120,0)');
    hz.addColorStop(1, 'rgba(255,190,140,0.5)');
    ctx.fillStyle = hz; ctx.fillRect(0, 250, W, 160);

    ctx.fillStyle = '#3a2338';
    const far = [[0, 318, 40, 90], [34, 300, 34, 108], [66, 322, 46, 86], [150, 308, 40, 100], [188, 296, 30, 112], [214, 316, 40, 92], [300, 306, 44, 102], [340, 320, 30, 88]];
    for (const b of far) ctx.fillRect(b[0], b[1], b[2], b[3]);
    ctx.fillRect(120, 250, 12, 160);
    ctx.beginPath(); ctx.moveTo(116, 252); ctx.lineTo(126, 232); ctx.lineTo(136, 252); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(126, 244, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#31202f';
    ctx.fillRect(196, 284, 14, 12); ctx.fillRect(206, 274, 2, 12);
    ctx.fillRect(310, 294, 16, 12);

    /* left building */
    ctx.fillStyle = '#4a2b3c';
    ctx.fillRect(-10, 112, 140, 292);
    wallTex(ctx, -10, 112, 140, 292, 0.95);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(-10, 112, 140, 10);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const x = 4 + col * 42, y = 138 + row * 62;
        window1(ctx, x, y, 26, 32, (row === 1 && col === 2) ? '#ffcf7a' : '#2b1a28', row === 1 && col === 2);
        if (row === 1 && col === 2) {
          ctx.fillStyle = 'rgba(255,207,122,0.18)';
          ctx.beginPath(); ctx.moveTo(x, y + 32); ctx.lineTo(x + 26, y + 32); ctx.lineTo(x + 40, y + 92); ctx.lineTo(x - 14, y + 92); ctx.closePath(); ctx.fill();
        }
      }
    }
    ctx.fillStyle = '#33202e';
    ctx.fillRect(-6, 246, 128, 8);
    ctx.strokeStyle = '#241722'; ctx.lineWidth = 2;
    for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.moveTo(-2 + i * 14, 254); ctx.lineTo(-2 + i * 14, 274); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-6, 274); ctx.lineTo(122, 274); ctx.stroke();
    ctx.strokeStyle = 'rgba(230,220,200,0.5)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(2, 232); ctx.quadraticCurveTo(58, 242, 116, 230); ctx.stroke();
    const clothes = [['#d96a6a', 14, 18], ['#e8dcc0', 38, 22], ['#6fa8c9', 62, 16], ['#e0c060', 84, 20], ['#c96fa0', 102, 14]];
    for (const cl of clothes) {
      const c = cl[0], x = cl[1], h = cl[2];
      ctx.fillStyle = c; ctx.beginPath();
      ctx.moveTo(x, 234); ctx.lineTo(x + 14, 236); ctx.lineTo(x + 13, 236 + h); ctx.lineTo(x + 1, 234 + h); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#8f8a80'; rr(ctx, 96, 196, 30, 20, 3); ctx.fill();
    ctx.strokeStyle = '#5c5850'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(99, 200 + i * 4); ctx.lineTo(123, 200 + i * 4); ctx.stroke(); }
    ctx.fillStyle = '#cfc6b6'; ctx.beginPath(); ctx.ellipse(26, 118, 14, 9, -0.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#6d665c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(26, 122); ctx.lineTo(30, 134); ctx.stroke();

    /* right building */
    ctx.fillStyle = '#3c2233';
    ctx.fillRect(232, 92, 138, 312);
    wallTex(ctx, 232, 92, 138, 312, 0.95);
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(232, 92, 138, 10);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const x = 246 + col * 56, y = 116 + row * 58;
        window1(ctx, x, y, 30, 34, (row === 2 && col === 0) ? '#e8b463' : '#241622', row === 2 && col === 0);
      }
    }
    ctx.fillStyle = '#75161f';
    rr(ctx, 236, 288, 72, 34, 5); ctx.fill();
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#e9c98f';
    ctx.font = '900 11px Cairo, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('فول و طعمية', 272, 302);
    ctx.font = '700 8px Cairo, system-ui, sans-serif';
    ctx.fillStyle = '#c9a97e';
    ctx.fillText('الحاج سيد', 272, 314);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#e9dcc3' : '#b8342f';
      ctx.beginPath();
      ctx.moveTo(234 + i * 17, 330); ctx.lineTo(251 + i * 17, 330);
      ctx.lineTo(248 + i * 17, 350); ctx.lineTo(237 + i * 17, 350); ctx.closePath(); ctx.fill();
    }

    /* centre alley */
    ctx.fillStyle = '#2a1a26';
    ctx.fillRect(128, 236, 106, 172);
    wallTex(ctx, 128, 236, 106, 172, 0.7);
    // grime where the walls meet the street: every wall in the world is dirty at the bottom
    ctx.save();
    ctx.beginPath();
    ctx.rect(-10, 100, 148, 306); ctx.rect(232, 92, 140, 314); ctx.rect(128, 236, 106, 172);
    ctx.clip();
    const ao = ctx.createLinearGradient(0, 296, 0, 408);
    ao.addColorStop(0, 'rgba(0,0,0,0)');
    ao.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = ao; ctx.fillRect(-10, 296, 382, 112);
    ctx.restore();
    const alleyG = ctx.createLinearGradient(0, 236, 0, 408);
    alleyG.addColorStop(0, 'rgba(255,170,110,0.10)');
    alleyG.addColorStop(1, 'rgba(255,170,110,0)');
    ctx.fillStyle = alleyG; ctx.fillRect(128, 236, 106, 172);
    ctx.fillStyle = '#1c1119'; rr(ctx, 150, 330, 26, 78, 2); ctx.fill();
    ctx.fillStyle = '#3a2431';
    for (let i = 0; i < 5; i++) ctx.fillRect(196, 372 - i * 9, 30 - i * 2, 5);
    ctx.strokeStyle = '#4d3040'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(140, 240); ctx.lineTo(140, 404); ctx.stroke();
    ctx.strokeStyle = '#1a1017'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(176, 236); ctx.lineTo(176, 262); ctx.stroke();
    ctx.fillStyle = '#1f5a4a'; rr(ctx, 152, 262, 52, 22, 3); ctx.fill();
    ctx.strokeStyle = '#8fd6b6'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#d8f5e6'; ctx.font = '700 10px Cairo, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('ورشة كهربا', 178, 274);

    /* street */
    const gnd = ctx.createLinearGradient(0, 404, 0, H);
    gnd.addColorStop(0, '#4b3630');
    gnd.addColorStop(0.22, '#3a2a28');
    gnd.addColorStop(0.7, '#241a1e');
    gnd.addColorStop(1, '#171013');
    ctx.fillStyle = gnd; ctx.fillRect(0, 404, W, H - 404);

    ctx.fillStyle = '#5d443a'; ctx.fillRect(0, 402, W, 7);
    ctx.fillStyle = 'rgba(255,190,130,0.16)'; ctx.fillRect(0, 402, W, 2);
    // paving, in perspective: rows get further apart as they come at the camera, the side joints
    // converge on the vanishing point at x=180, and every slab is toned on its own so the road is
    // never one flat brown. Each joint is a dark line with a lit lip on its upper side - the light
    // is from the top-left here too, so a seam in the road reads like a seam in the wall.
    const PAVE_ROWS = 13, PAVE_TOP = 412;
    const PAVE_Y = [];
    for (let i = 0; i <= PAVE_ROWS; i++) PAVE_Y.push(PAVE_TOP + Math.pow(i / PAVE_ROWS, 1.85) * (H - PAVE_TOP));
    const paveColAt = function (x0, y) {
      const u = (y - PAVE_TOP) / (H - PAVE_TOP);
      return 180 + (x0 - 180) * (1 + 1.45 * u);
    };
    const PAVE_COLS = [-140, -30, 88, 205, 320, 432, 560];
    for (let i = 0; i < PAVE_ROWS; i++) {
      const y0 = PAVE_Y[i], y1 = PAVE_Y[i + 1], t = i / PAVE_ROWS;
      for (let j = 0; j < PAVE_COLS.length - 1; j++) {
        const n = hash01(i * 17 + j * 5, 71);
        const a = (0.035 + n * 0.075) * (0.55 + t * 0.8);
        ctx.fillStyle = n > 0.52
          ? 'rgba(198,163,128,' + a.toFixed(3) + ')'
          : 'rgba(12,7,10,' + a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(paveColAt(PAVE_COLS[j], y0), y0);
        ctx.lineTo(paveColAt(PAVE_COLS[j + 1], y0), y0);
        ctx.lineTo(paveColAt(PAVE_COLS[j + 1], y1), y1);
        ctx.lineTo(paveColAt(PAVE_COLS[j], y1), y1);
        ctx.closePath(); ctx.fill();
      }
    }
    for (let i = 1; i < PAVE_ROWS; i++) {
      const y = PAVE_Y[i], t = i / PAVE_ROWS;
      const gap = 1.1 + t * 2.4;
      ctx.strokeStyle = 'rgba(0,0,0,' + (0.24 + t * 0.16).toFixed(3) + ')';
      ctx.lineWidth = gap;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y - 2.5 * t); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,190,' + (0.09 + t * 0.05).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y - gap); ctx.lineTo(W, y - 2.5 * t - gap); ctx.stroke();
    }
    for (let j = 0; j < PAVE_COLS.length; j++) {
      ctx.strokeStyle = 'rgba(0,0,0,0.20)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(paveColAt(PAVE_COLS[j], PAVE_TOP), PAVE_TOP); ctx.lineTo(paveColAt(PAVE_COLS[j], H), H); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,190,0.06)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(paveColAt(PAVE_COLS[j], PAVE_TOP) - 1.5, PAVE_TOP); ctx.lineTo(paveColAt(PAVE_COLS[j], H) - 1.5, H); ctx.stroke();
    }
    // cracks: the near slabs have taken the weight of the street
    for (let c = 0; c < 3; c++) {
      let px = 24 + hash01(c, 91) * (W - 48), py = 516 + hash01(c, 92) * (H - 552);
      const pts = [[px, py]];
      const segs = 5 + Math.floor(hash01(c, 93) * 3);
      for (let k = 0; k < segs; k++) {
        px += (hash01(c * 7 + k, 94) - 0.42) * 24;
        py += 7 + hash01(c * 7 + k, 95) * 15;
        pts.push([px, py]);
      }
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.strokeStyle = 'rgba(8,4,6,0.40)'; ctx.lineWidth = 1.7; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pts[0][0] - 1, pts[0][1] - 1.3);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0] - 1, pts[k][1] - 1.3);
      ctx.strokeStyle = 'rgba(255,226,190,0.13)'; ctx.lineWidth = 1; ctx.stroke();
    }
    // one slab that has been broken and not replaced
    ctx.beginPath();
    ctx.moveTo(96, 560); ctx.lineTo(150, 552); ctx.lineTo(163, 604); ctx.lineTo(120, 620); ctx.lineTo(88, 596);
    ctx.closePath();
    ctx.fillStyle = 'rgba(16,10,12,0.20)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,226,190,0.14)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(96, 560); ctx.lineTo(88, 596); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.30)'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(150, 552); ctx.lineTo(163, 604); ctx.stroke();
    // the kerb stands proud of the road, so it throws a shadow across it: a soft band that leans
    // away from the light instead of a line under the edge
    const kerbShade = ctx.createLinearGradient(0, 404, 0, 452);
    kerbShade.addColorStop(0, 'rgba(0,0,0,0.42)');
    kerbShade.addColorStop(0.45, 'rgba(0,0,0,0.16)');
    kerbShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = kerbShade; ctx.fillRect(0, 404, W, 48);
    // and the crates on the kerb: each one darkens the road on its own side
    for (const b of [[300, 40, 22], [268, 26, 16], [336, 30, 14]]) {
      const cg = ctx.createRadialGradient(b[0] + b[1] * 0.3, 410, 2, b[0] + b[1] * 0.3, 410, b[1]);
      cg.addColorStop(0, 'rgba(0,0,0,0.34)');
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(b[0] + b[1] * 0.3, 412, b[1], b[2], 0, 0, TAU); ctx.fill();
    }
    // the lamps over the street put their light on the ground, not only in the air: three warm
    // pools with a real falloff, so the road under a lamp is not the same value as the road under
    // an awning. baked once, so the cost is at load and not on the frame.
    for (const L of [[104, 0.34], [212, 0.24], [296, 0.17]]) {
      const pg = ctx.createRadialGradient(L[0], 470, 4, L[0], 470, 124);
      pg.addColorStop(0, 'rgba(255,198,122,' + L[1].toFixed(2) + ')');
      pg.addColorStop(0.45, 'rgba(255,182,112,' + (L[1] * 0.42).toFixed(3) + ')');
      pg.addColorStop(1, 'rgba(255,170,100,0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.ellipse(L[0], 470, 124, 60, 0, 0, TAU); ctx.fill();
    }
    // the workshop sign is lit, so it spills onto the wall it hangs on and the boxes under it
    const signGlow = ctx.createRadialGradient(178, 278, 6, 178, 278, 96);
    signGlow.addColorStop(0, 'rgba(120,240,190,0.30)');
    signGlow.addColorStop(0.45, 'rgba(92,212,172,0.12)');
    signGlow.addColorStop(1, 'rgba(80,200,160,0)');
    ctx.fillStyle = signGlow;
    ctx.beginPath(); ctx.ellipse(178, 292, 96, 80, 0, 0, TAU); ctx.fill();

    const pool = ctx.createRadialGradient(300, 430, 10, 300, 430, 160);
    pool.addColorStop(0, 'rgba(255,190,120,0.22)');
    pool.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = pool; ctx.fillRect(150, 330, 300, 260);
    const pool2 = ctx.createRadialGradient(60, 440, 10, 60, 440, 130);
    pool2.addColorStop(0, 'rgba(255,170,110,0.14)');
    pool2.addColorStop(1, 'rgba(255,170,110,0)');
    ctx.fillStyle = pool2; ctx.fillRect(0, 340, 220, 240);

    /* street wear (r150): the arena band was the flattest surface on screen. Wet sheen
       streaks drag the sign/lamp colours down the stone, grit and debris collect in the
       joints, a drain grate and a worn painted line give the eye scale. All baked. */
    for (const R of [[178, '120,240,190', 46], [104, '255,198,122', 34], [296, '255,170,110', 30], [52, '255,190,130', 22]]) {
      for (let i = 0; i < 9; i++) {
        const rx = R[0] + (hash01(i, R[0]) - 0.5) * R[2] * 1.7;
        const ry = 424 + hash01(i, R[0] + 7) * 150;
        const rl = 12 + hash01(i, R[0] + 13) * 34;
        const rg = ctx.createLinearGradient(0, ry, 0, ry + rl);
        rg.addColorStop(0, 'rgba(' + R[1] + ',' + (0.10 + hash01(i, 3) * 0.10).toFixed(3) + ')');
        rg.addColorStop(1, 'rgba(' + R[1] + ',0)');
        ctx.fillStyle = rg;
        ctx.fillRect(rx, ry, 2.2 + hash01(i, 5) * 2.6, rl);
      }
    }
    // grit, pebbles and scraps across the fighting band
    for (let i = 0; i < 90; i++) {
      const gx = hash01(i, 201) * W, gy = 414 + Math.pow(hash01(i, 202), 1.4) * 186;
      const gs = 0.8 + hash01(i, 203) * (1 + (gy - 414) / 90);
      ctx.fillStyle = hash01(i, 204) > 0.5 ? 'rgba(226,196,158,0.20)' : 'rgba(8,4,8,0.30)';
      ctx.beginPath(); ctx.ellipse(gx, gy, gs, gs * 0.55, hash01(i, 205) * 3, 0, TAU); ctx.fill();
    }
    for (const D of [[64, 468, 7, 0.4], [252, 540, 9, -0.3], [318, 470, 6, 0.9], [140, 578, 8, 0.2], [28, 548, 6, -0.6]]) {
      ctx.save(); ctx.translate(D[0], D[1]); ctx.rotate(D[3]);
      ctx.fillStyle = 'rgba(232,220,196,0.30)';
      ctx.beginPath(); ctx.moveTo(-D[2], 0); ctx.lineTo(-D[2] * 0.2, -D[2] * 0.55);
      ctx.lineTo(D[2], -D[2] * 0.2); ctx.lineTo(D[2] * 0.4, D[2] * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(8,4,8,0.35)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.restore();
    }
    // drain grate against the kerb
    ctx.save(); ctx.translate(238, 416);
    ctx.fillStyle = '#1d1519'; rr(ctx, -26, -3, 52, 11, 2); ctx.fill();
    ctx.strokeStyle = 'rgba(150,124,100,0.5)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    for (let i = 0; i < 6; i++) { rr(ctx, -22 + i * 8.4, -0.5, 4.6, 6, 1.6); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,220,180,0.14)'; ctx.fillRect(-26, -3, 52, 1.6);
    ctx.restore();
    // a painted line the street has mostly worn away, in perspective
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(18, 452); ctx.lineTo(342, 446); ctx.lineTo(348, 458); ctx.lineTo(10, 466);
    ctx.closePath(); ctx.clip();
    for (let i = 0; i < 26; i++) {
      if (hash01(i, 301) < 0.34) continue;
      ctx.fillStyle = 'rgba(238,226,200,' + (0.05 + hash01(i, 302) * 0.10).toFixed(3) + ')';
      ctx.fillRect(8 + i * 13.4, 444, 11, 24);
    }
    ctx.restore();
    // oil stains where the carts stand
    for (const O of [[52, 430, 30], [316, 428, 26], [196, 560, 38]]) {
      const og = ctx.createRadialGradient(O[0], O[1], 2, O[0], O[1], O[2]);
      og.addColorStop(0, 'rgba(6,4,10,0.42)');
      og.addColorStop(0.7, 'rgba(6,4,10,0.20)');
      og.addColorStop(1, 'rgba(6,4,10,0)');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.ellipse(O[0], O[1], O[2], O[2] * 0.34, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(140,170,220,0.10)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(O[0], O[1], O[2] * 0.72, O[2] * 0.24, 0, 3.4, 5.6); ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2;
    // manhole cover: filled iron with a rim, not an empty outline on the road
    ctx.fillStyle = '#241b1e';
    ctx.beginPath(); ctx.ellipse(96, 520, 22, 9, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(96, 520, 22, 9, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,96,80,0.45)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(96, 520, 18, 7, 0, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(80, 520); ctx.lineTo(112, 520); ctx.stroke();
    // hairline road crack: jagged and tapering, so it never reads as an empty frame
    ctx.strokeStyle = 'rgba(0,0,0,0.26)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(194, 497); ctx.lineTo(208, 504); ctx.lineTo(218, 501); ctx.lineTo(230, 511);
    ctx.lineTo(227, 520); ctx.lineTo(235, 528);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(218, 501); ctx.lineTo(213, 511); ctx.lineTo(216, 518); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(60, 596); ctx.lineTo(96, 604); ctx.stroke();

    /* foul cart */
    (function () {
      ctx.save(); ctx.translate(10, 392);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(34, 12, 40, 9, 0, 0, TAU); ctx.fill();
      [8, 58].forEach(function (wx) {
        ctx.fillStyle = '#1d1418'; ctx.beginPath(); ctx.arc(wx, 4, 11, 0, TAU); ctx.fill();
        ctx.fillStyle = '#6b5a4a'; ctx.beginPath(); ctx.arc(wx, 4, 5, 0, TAU); ctx.fill();
      });
      ctx.fillStyle = '#8a5a34'; rr(ctx, 0, -18, 70, 24, 4); ctx.fill();
      ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#b9b3a4'; rr(ctx, 12, -44, 46, 28, 8); ctx.fill();
      ctx.strokeStyle = '#4a453c'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#7c5a2a'; rr(ctx, 14, -42, 42, 8, 4); ctx.fill();
      ctx.strokeStyle = '#4a453c'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(8, -40); ctx.lineTo(8, -34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(62, -40); ctx.lineTo(62, -34); ctx.stroke();
      ctx.strokeStyle = '#c9c2b0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(56, -46); ctx.lineTo(66, -58); ctx.stroke();
      ctx.fillStyle = '#f2c14e'; rr(ctx, 6, -16, 58, 10, 3); ctx.fill();
      ctx.fillStyle = '#5a2a1a'; ctx.font = '700 8px Cairo, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('فول', 35, -8);
      ctx.restore();
    })();

    /* ta'meya cart */
    (function () {
      ctx.save(); ctx.translate(286, 392);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(32, 12, 36, 8, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1d1418';
      [10, 54].forEach(function (wx) { ctx.beginPath(); ctx.arc(wx, 4, 10, 0, TAU); ctx.fill(); });
      ctx.fillStyle = '#2f6b52'; rr(ctx, 0, -20, 64, 26, 4); ctx.fill();
      ctx.strokeStyle = '#173b2c'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#c9c2b0'; rr(ctx, 10, -42, 44, 24, 6); ctx.fill();
      ctx.strokeStyle = '#4a453c'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#c9a227'; rr(ctx, 4, -18, 56, 9, 3); ctx.fill();
      ctx.fillStyle = '#3a2a10'; ctx.font = '700 8px Cairo, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('طعمية', 32, -10);
      ctx.restore();
    })();

    function crate(x, y, s, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale(s, s);
      // it sits on the kerb, so it presses a shadow into it
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath(); ctx.ellipse(15, 31, 20, 5.5, 0, 0, TAU); ctx.fill();
      // the shaded side, turned away from the light
      ctx.fillStyle = '#7b5527';
      ctx.beginPath(); ctx.moveTo(28, 0); ctx.lineTo(35, -4.5); ctx.lineTo(35, 24); ctx.lineTo(28, 30); ctx.closePath(); ctx.fill();
      // the face the light lands on
      const cf = ctx.createLinearGradient(0, 0, 26, 30);
      cf.addColorStop(0, '#c58f50');
      cf.addColorStop(1, '#996b35');
      ctx.fillStyle = cf; rr(ctx, 0, 0, 28, 30, 2); ctx.fill();
      // the lid, catching the top-left
      ctx.fillStyle = '#d9a765';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(7, -4.5); ctx.lineTo(35, -4.5); ctx.lineTo(28, 0); ctx.closePath(); ctx.fill();
      // planks
      ctx.strokeStyle = 'rgba(70,44,18,0.85)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(0, 10.5); ctx.lineTo(28, 10.5); ctx.moveTo(0, 20.5); ctx.lineTo(28, 20.5); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,180,0.14)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(28, 9); ctx.moveTo(0, 19); ctx.lineTo(28, 19); ctx.stroke();
      // edges: dark where the face turns away, lit along the top rail
      ctx.strokeStyle = 'rgba(52,30,10,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 30); ctx.lineTo(28, 30); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,180,0.22)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(28, 0); ctx.stroke();
      // a crate in a street this loud has been stencilled by somebody
      ctx.save();
      ctx.translate(14, 15.5); ctx.rotate(-0.05);
      ctx.fillStyle = 'rgba(44,28,12,0.55)';
      ctx.font = '700 8px Cairo, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('فول', 0, 0);
      ctx.restore();
      ctx.restore();
    }
    crate(130, 372, 1.0, -0.05);
    crate(152, 376, 0.85, 0.08);
    crate(330, 366, 0.9, 0.04);

    ctx.fillStyle = '#6f6a5e'; rr(ctx, 214, 344, 22, 30, 2); ctx.fill();
    ctx.strokeStyle = '#3d3a32'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#e8c14a'; ctx.beginPath(); ctx.moveTo(226, 350); ctx.lineTo(220, 362); ctx.lineTo(225, 362); ctx.lineTo(222, 372); ctx.lineTo(230, 358); ctx.lineTo(225, 358); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#1c1a20';
    [[40, 400, 14], [56, 402, 11], [24, 404, 9]].forEach(function (b) {
      ctx.beginPath(); ctx.ellipse(b[0], b[1], b[2], b[2] * 0.8, 0, 0, TAU); ctx.fill();
    });
    ctx.fillStyle = '#2a2a30';
    [[318, 400, 10], [332, 402, 8]].forEach(function (b) { ctx.beginPath(); ctx.ellipse(b[0], b[1], b[2], b[2] * 0.8, 0, 0, TAU); ctx.fill(); });

    ctx.strokeStyle = 'rgba(20,14,18,0.9)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-10, 152); ctx.quadraticCurveTo(180, 208, 370, 150); ctx.stroke();
    for (let i = 0; i < 11; i++) {
      const p = i / 10;
      const x = -10 + 380 * p;
      const y = 152 + Math.sin(p * Math.PI) * 52;
      ctx.strokeStyle = 'rgba(20,14,18,0.9)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 6); ctx.stroke();
      const gl = ctx.createRadialGradient(x, y + 9, 0, x, y + 9, 11);
      gl.addColorStop(0, 'rgba(255,220,150,0.9)');
      gl.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y + 9, 11, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe6ae'; ctx.beginPath(); ctx.arc(x, y + 9, 2.6, 0, TAU); ctx.fill();
    }

    const fg = ctx.createLinearGradient(0, 600, 0, H);
    fg.addColorStop(0, 'rgba(10,6,10,0)');
    fg.addColorStop(1, 'rgba(8,4,8,0.85)');
    ctx.fillStyle = fg; ctx.fillRect(0, 600, W, H - 600);

    /* ---- near pavement below the stage (frames the touch controls) ---- */
    ctx.fillStyle = '#2a1e21'; ctx.fillRect(0, 606, W, H - 606);
    // the near walk is the same stone as the road, seen closer: bigger slabs, toned one by one,
    // so the strip under the stage is paving and not a flat brown band
    (function nearSlabs() {
      const NW = 606, nrows = [0, 18, 42, 72, 108, 150, H - NW];
      const ncols = [-140, -30, 96, 214, 330, 448];
      const nx = function (x, y) { const u = (y - NW) / (H - NW); return 180 + (x - 180) * (1 + 0.95 * u); };
      for (let i = 0; i < nrows.length - 1; i++) {
        const a0 = NW + nrows[i], a1 = NW + nrows[i + 1];
        for (let j = 0; j < ncols.length - 1; j++) {
          const n = hash01(i * 11 + j * 3, 77);
          const al = (0.07 + n * 0.12) * (0.7 + i * 0.10);
          ctx.fillStyle = n > 0.5
            ? 'rgba(214,178,142,' + al.toFixed(3) + ')'
            : 'rgba(10,6,9,' + al.toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(nx(ncols[j], a0), a0); ctx.lineTo(nx(ncols[j + 1], a0), a0);
          ctx.lineTo(nx(ncols[j + 1], a1), a1); ctx.lineTo(nx(ncols[j], a1), a1);
          ctx.closePath(); ctx.fill();
        }
      }
      for (let i = 1; i < nrows.length - 1; i++) {
        const y = NW + nrows[i];
        ctx.strokeStyle = 'rgba(0,0,0,0.34)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y - 2.5); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,214,176,0.17)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(0, y - 2); ctx.lineTo(W, y - 4.5); ctx.stroke();
      }
      for (let j = 1; j < ncols.length - 1; j++) {
        ctx.strokeStyle = 'rgba(0,0,0,0.26)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(nx(ncols[j], NW), NW); ctx.lineTo(nx(ncols[j], H), H); ctx.stroke();
      }
      // the light reaches the near walk too, so the stone is not the same value all the way down
      const nearDust = ctx.createLinearGradient(0, NW, 0, H);
      nearDust.addColorStop(0, 'rgba(214,186,150,0.10)');
      nearDust.addColorStop(0.6, 'rgba(214,186,150,0.04)');
      nearDust.addColorStop(1, 'rgba(214,186,150,0.02)');
      ctx.fillStyle = nearDust; ctx.fillRect(0, NW, W, H - NW);
      // one slab cracked across, and the grit that collects in the break
      ctx.strokeStyle = 'rgba(8,4,6,0.44)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(252, 690); ctx.lineTo(266, 704); ctx.lineTo(258, 720); ctx.lineTo(272, 738); ctx.lineTo(268, 760); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,176,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(251, 689); ctx.lineTo(265, 703); ctx.lineTo(257, 719); ctx.stroke();
    })();
    const kerb = ctx.createLinearGradient(0, 606, 0, 640);
    kerb.addColorStop(0, 'rgba(120,88,66,0.9)');
    kerb.addColorStop(1, 'rgba(60,44,40,0.0)');
    ctx.fillStyle = kerb; ctx.fillRect(0, 606, W, 34);
    ctx.fillStyle = 'rgba(255,205,150,0.22)'; ctx.fillRect(0, 606, W, 2.5);
    ctx.fillStyle = 'rgba(0,0,0,0.30)'; ctx.fillRect(0, 608.5, W, 3);
    // litter + small stones
    const litter = [[24, 660, 6], [58, 690, 4], [120, 712, 5], [190, 690, 3.5], [232, 660, 5], [300, 676, 4], [334, 700, 6], [150, 660, 3], [270, 724, 4]];
    for (const L of litter) {
      ctx.fillStyle = 'rgba(255,220,180,0.10)';
      ctx.beginPath(); ctx.ellipse(L[0], L[1], L[2], L[2] * 0.6, 0.4, 0, TAU); ctx.fill();
    }
    // props that make the near pavement part of the street
    (function nearProps() {
      // r150: tops, side shade and contact shadows, so the foreground blocks read as
      // crates and bricks standing on the near pavement instead of flat clipped rectangles
      const propShadow = (x, y, rx) => {
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.24, 0, 0, TAU); ctx.fill();
      };
      propShadow(154, 636, 26); propShadow(72, 622, 30); propShadow(18, 688, 24);
      ctx.save(); ctx.translate(152, 620); ctx.rotate(-0.10);
      ctx.fillStyle = '#a87c44';
      ctx.beginPath(); ctx.moveTo(-17, -13); ctx.lineTo(-11, -19); ctx.lineTo(23, -19); ctx.lineTo(17, -13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5d3f20';
      ctx.beginPath(); ctx.moveTo(17, -13); ctx.lineTo(23, -19); ctx.lineTo(23, 7); ctx.lineTo(17, 13); ctx.closePath(); ctx.fill();
      const cg2 = ctx.createLinearGradient(-17, -13, 17, 13);
      cg2.addColorStop(0, '#8a6236'); cg2.addColorStop(1, '#6b4826');
      ctx.fillStyle = cg2; ctx.fillRect(-17, -13, 34, 26);
      ctx.strokeStyle = 'rgba(40,22,12,0.8)'; ctx.lineWidth = 1.8; ctx.strokeRect(-17, -13, 34, 26);
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(0, 13); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,180,0.20)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(-16, -12); ctx.lineTo(16, -12); ctx.stroke();
      ctx.fillStyle = 'rgba(44,28,12,0.6)'; ctx.font = '700 9px Cairo, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('فول', 0, 1);
      ctx.restore();
      ctx.save(); ctx.translate(70, 610); ctx.rotate(0.06);
      ctx.fillStyle = '#cf9c5c';
      ctx.beginPath(); ctx.moveTo(-22, -9); ctx.lineTo(-16, -15); ctx.lineTo(28, -15); ctx.lineTo(22, -9); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#7c5527';
      ctx.beginPath(); ctx.moveTo(22, -9); ctx.lineTo(28, -15); ctx.lineTo(28, 3); ctx.lineTo(22, 9); ctx.closePath(); ctx.fill();
      const cg3 = ctx.createLinearGradient(-22, -9, 22, 9);
      cg3.addColorStop(0, '#bd8a4e'); cg3.addColorStop(1, '#96682f');
      ctx.fillStyle = cg3; ctx.fillRect(-22, -9, 44, 18);
      ctx.strokeStyle = 'rgba(50,28,12,0.85)'; ctx.lineWidth = 2; ctx.strokeRect(-22, -9, 44, 18);
      ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(22, 0); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,226,180,0.22)'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(-21, -8); ctx.lineTo(21, -8); ctx.stroke();
      ctx.restore();
      [[4, 646], [16, 660], [6, 674]].forEach(function (p, bi) {
        ctx.fillStyle = '#a84a36';
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0] + 4, p[1] - 4);
        ctx.lineTo(p[0] + 28, p[1] - 4); ctx.lineTo(p[0] + 24, p[1]); ctx.closePath(); ctx.fill();
        const bg2 = ctx.createLinearGradient(p[0], p[1], p[0], p[1] + 11);
        bg2.addColorStop(0, '#96402e'); bg2.addColorStop(1, '#74301f');
        ctx.fillStyle = bg2; ctx.fillRect(p[0], p[1], 24, 11);
        ctx.strokeStyle = 'rgba(40,14,10,0.75)'; ctx.lineWidth = 1.5; ctx.strokeRect(p[0], p[1], 24, 11);
        ctx.strokeStyle = 'rgba(255,214,190,0.18)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p[0] + 1, p[1] + 1.2); ctx.lineTo(p[0] + 23, p[1] + 1.2); ctx.stroke();
        ctx.fillStyle = 'rgba(30,10,8,0.35)';
        ctx.beginPath(); ctx.ellipse(p[0] + 6 + bi * 6, p[1] + 6, 2.2, 1.2, 0, 0, TAU); ctx.fill();
      });
      ctx.strokeStyle = '#7f8a86'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(348, 640); ctx.lineTo(348, 610); ctx.lineTo(334, 604); ctx.stroke();
      ctx.fillStyle = '#3f4a46'; ctx.beginPath(); ctx.arc(348, 606, 4.5, 0, TAU); ctx.fill();
      ctx.lineCap = 'butt';
    })();

    // a puddle catching the shop light
    const pud = ctx.createLinearGradient(180, 700, 240, 760);
    pud.addColorStop(0, 'rgba(255,170,110,0.10)');
    pud.addColorStop(1, 'rgba(255,170,110,0)');
    ctx.fillStyle = pud;
    ctx.beginPath(); ctx.ellipse(210, 730, 60, 22, 0, 0, TAU); ctx.fill();

    const vg = ctx.createRadialGradient(W / 2, H * 0.45, 120, W / 2, H * 0.45, 420);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  /* ---------------- text + ui helpers ---------------- */
  function txt(ctx, s, x, y, o) {
    o = o || {};
    ctx.save();
    ctx.font = (o.weight || 700) + ' ' + (o.size || 14) + 'px Cairo, system-ui, sans-serif';
    ctx.textAlign = o.align || 'center';
    ctx.textBaseline = o.baseline || 'middle';
    ctx.direction = 'rtl';
    if (o.shadow) { ctx.shadowColor = o.shadow; ctx.shadowBlur = o.blur || 10; }
    if (o.outline) { ctx.lineWidth = o.ow || 4; ctx.strokeStyle = o.outline; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
    ctx.fillStyle = o.color || '#fff';
    ctx.fillText(s, x, y);
    ctx.restore();
  }

  // A number that carries a sign or a percent is drawn in its own left-to-right run. Inside an
  // Arabic line the sign and the percent are neutral characters: the line's direction decides where
  // they land, and '+15%' comes out '%15+' on one screen and '+15%' on another. One helper, used by
  // every signed number that sits next to Arabic.
  function txtLtr(ctx, s, x, y, o) {
    // one switch for the audit's control: with it on, every isolated run collapses back into the
    // Arabic line, and check-bidi.js --nosplit must fail on the cards and on the popups alike
    if (FM.noSplit) return txt(ctx, s, x, y, o);
    o = o || {};
    ctx.save();
    ctx.font = (o.weight || 900) + ' ' + (o.size || 14) + 'px Cairo, system-ui, sans-serif';
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'middle';
    ctx.direction = 'ltr';
    if (o.outline) { ctx.lineWidth = o.ow || 4; ctx.strokeStyle = o.outline; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
    ctx.fillStyle = o.color || '#fff';
    ctx.fillText(s, x, y);
    ctx.restore();
  }
  FM.txtLtr = txtLtr;

  // The controls moved out of the phone's danger band (r145). Android reserves a strip at the
  // bottom and about 20 px at each side, and a button there is swallowed by the system gesture.
  // Measured at 360x800 with the old table: the joystick's left edge was 20 px from the side and its
  // bottom 32 px from the bottom, the block button's bottom 42 px, and the pause target was 30x30.
  // The floor is 24 px at the sides, 48 px at the bottom, and a 44x44 touch target.
  const UI = {
    joy: { x: 92, y: 672, r: 58 },
    punch: { x: 288, y: 690, r: 36, label: 'ضرب' },
    heavy: { x: 238, y: 622, r: 36, label: 'قاضية' },
    block: { x: 212, y: 690, r: 36, label: 'صد' },
    pause: { x: 306, y: 196, r: 22 },
    pauseResume: { x: 180, y: 392, r: 26 },   // half of the drawn button, so the hit zones never overlap
    mute: { x: 180, y: 466, r: 22 }
  };
  FM.UI = UI;

  // Every button, in one place, as a rectangle in design pixels. A canvas game has no DOM boxes,
  // so a distance or safe-area gate had nothing to read; this is that list. FM.buttons(screen)
  // returns the buttons on one screen, FM.buttons() returns every screen.
  FM.buttons = function (screen) {
    const r = (id, x, y, w, h) => ({ id: id, x: x, y: y, w: w, h: h });
    const all = {
      title: [r('start', 68, 486, 224, 68)],
      play: [
        r('joy', UI.joy.x - UI.joy.r, UI.joy.y - UI.joy.r, UI.joy.r * 2, UI.joy.r * 2),
        r('punch', UI.punch.x - UI.punch.r, UI.punch.y - UI.punch.r, UI.punch.r * 2, UI.punch.r * 2),
        r('heavy', UI.heavy.x - UI.heavy.r, UI.heavy.y - UI.heavy.r, UI.heavy.r * 2, UI.heavy.r * 2),
        r('block', UI.block.x - UI.block.r, UI.block.y - UI.block.r, UI.block.r * 2, UI.block.r * 2),
        r('pause', UI.pause.x - UI.pause.r, UI.pause.y - UI.pause.r, UI.pause.r * 2, UI.pause.r * 2)
      ],
      upgrade: [0, 1, 2].map(i => r('card' + (i + 1), 32, 232 + i * 104, 296, 92)),
      gameover: [r('restart', 32, 430, 296, 110)],
      victory: [r('endless', 32, 380, 296, 68), r('restart', 32, 450, 296, 55)],
      paused: [
        r('resume', UI.pauseResume.x - UI.pauseResume.r, UI.pauseResume.y - UI.pauseResume.r, UI.pauseResume.r * 2, UI.pauseResume.r * 2),
        r('mute', UI.mute.x - UI.mute.r, UI.mute.y - UI.mute.r, UI.mute.r * 2, UI.mute.r * 2)
      ]
    };
    return screen ? all[screen] : all;
  };

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1; this.scale = 1; this.ox = 0; this.oy = 0;
    this.t = 0;
    this.worldZoom = 1.35;
    this.trail = [];
    this.bd = document.createElement('canvas');
    this.bd.width = W * 2; this.bd.height = H * 2;
    this.bdNight = document.createElement('canvas');
    this.bdNight.width = W * 2; this.bdNight.height = H * 2;
    this.repaintBackdrop();
    this.resize();
  }

  // The backdrop is baked once, and it carries every street label, so it carries whatever font was
  // available at that moment. If Cairo arrives after the first bake, this repaints it. paintBackdrop
  // takes no rng, so repainting cannot move the visual stream: same inputs, same pixels.
  Renderer.prototype.repaintBackdrop = function () {
    const b = this.bd.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, this.bd.width, this.bd.height);
    b.save();
    b.scale(2, 2);
    paintBackdrop(b);
    paintSurfaces(b);
    paintHaraPlus(b);
    b.restore();
    // the night market is the same street with the market painted over it, baked once
    const nb = this.bdNight.getContext('2d');
    nb.setTransform(1, 0, 0, 1, 0, 0);
    nb.clearRect(0, 0, this.bdNight.width, this.bdNight.height);
    nb.save();
    nb.scale(2, 2);
    paintBackdrop(nb);
    paintMarket(nb);
    paintSurfaces(nb);
    paintHaraPlus(nb);
    nb.restore();
    this.backdropPaints = (this.backdropPaints || 0) + 1;
    if (FM.tag) FM.tag('backdrop-painted', { n: this.backdropPaints });
  };

  Renderer.prototype.resize = function () {
    const cssW = window.innerWidth, cssH = window.innerHeight;
    this.cssW = cssW; this.cssH = cssH;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    this.scale = Math.min(cssW / W, cssH / H);
    this.ox = (cssW - W * this.scale) / 2;
    this.oy = (cssH - H * this.scale) / 2;
    this.titleCache = null;
  };

  Renderer.prototype.toDesign = function (cx, cy) {
    return { x: (cx - this.ox) / this.scale, y: (cy - this.oy) / this.scale };
  };

  /* ---------------- world ---------------- */
  Renderer.prototype.drawWorld = function (g) {
    const ctx = this.ctx, t = this.t;
    // steam from the foul pot
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.35 + i * 0.33) % 1;
      ctx.globalAlpha = 0.16 * (1 - ph);
      ctx.fillStyle = '#ffe9c9';
      ctx.beginPath();
      ctx.arc(46 + Math.sin(ph * 6 + i) * 8, 342 - ph * 60, 8 + ph * 12, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // breakable crates
    for (const c of g.props) {
      if (c.broken) continue;
      const s = depthScale(c.z);
      const y = feetY(c.z);
      ctx.save(); ctx.translate(c.x, y); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath(); ctx.ellipse(0, 2, 20, 6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#b07f42'; rr(ctx, -16, -30, 32, 32, 3); ctx.fill();
      ctx.strokeStyle = '#5e3f1f'; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = '#83582a'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-16, -20); ctx.lineTo(16, -20); ctx.moveTo(-16, -9); ctx.lineTo(16, -9); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-6, -30); ctx.lineTo(-6, 2); ctx.moveTo(6, -30); ctx.lineTo(6, 2); ctx.stroke();
      ctx.restore();
    }

    // a stack of crates at the very front of the frame. The camera stands behind it, so it gives
    // the alley a near edge: without something closer than the fighters, everything reads as one
    // flat wall of stuff at the same distance.
    (function frontStack() {
      const bx = 8, by = 620;
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const w = 54 - i * 6, h = 30, x = bx + i * 3, y = by - i * 34;
        ctx.fillStyle = 'rgba(26,16,20,0.96)';
        rr(ctx, x, y, w, h, 3); ctx.fill();
        // the top rail takes the lamp light; the face below it stays almost black
        ctx.strokeStyle = 'rgba(255,190,120,0.30)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x + 2, y + 1.5); ctx.lineTo(x + w - 2, y + 1.5); ctx.stroke();
        ctx.strokeStyle = 'rgba(8,4,8,0.9)'; ctx.lineWidth = 2;
        rr(ctx, x, y, w, h, 3); ctx.stroke();
      }
      ctx.restore();
    })();

    // pickups
    for (const k of g.pickups) {
      const y = feetY(k.z) - 14 + Math.sin(t * 4 + k.x) * 3;
      const s = depthScale(k.z);
      ctx.save(); ctx.translate(k.x, y); ctx.scale(s, s);
      const gl = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      gl.addColorStop(0, k.kind === 'foul' ? 'rgba(255,200,90,0.5)'
        : (k.kind === 'shouma' ? 'rgba(255,235,150,0.55)' : 'rgba(120,220,255,0.45)'));
      gl.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.fill();
      if (k.kind === 'shouma') {
        // a length of cane lying on the stones, angled so it reads as a stick and not a coin
        ctx.save(); ctx.rotate(-0.42);
        ctx.fillStyle = '#c99a55'; rr(ctx, -18, -2.6, 36, 5.2, 2.4); ctx.fill();
        ctx.strokeStyle = '#5e3f1f'; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = '#8a5f2c'; rr(ctx, 12, -3.2, 7, 6.4, 2); ctx.fill();
        ctx.restore();
        ctx.restore();
        continue;
      }
      ctx.fillStyle = k.kind === 'foul' ? '#e8b04b' : '#5fb8d8';
      ctx.beginPath(); ctx.ellipse(0, 0, 11, 9, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = k.kind === 'foul' ? '#8a5a24' : '#2f6b7a';
      ctx.beginPath(); ctx.ellipse(0, -2, 6, 4, 0, 0, TAU); ctx.fill();
      ctx.restore();
      if (k.life < 4) { /* blink out */ }
    }

    // the boss slam: the ground shows the area the blow will cover, for the whole wind-up.
    // a 120 px reach with a depth band cannot be judged from a "!" and a shout, so the player had
    // to eat it or guess. the shape is the engine's own test, not an approximation of it.
    this.drawSlamTell(g);

    // the player always stands on a warm marker so he never gets lost in a crowd
    if (!g.player.dead) {
      const pp = g.player, py = feetY(pp.z);
      ctx.save();
      // cool and thin: the gold in this game belongs to the hits, never to a position marker
      ctx.globalAlpha = 0.42 + Math.sin(this.t * 5) * 0.08;
      ctx.strokeStyle = '#bfe6ff'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.ellipse(pp.x, py - 1, 26, 8, 0, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.10; ctx.fillStyle = '#9fd8ff';
      ctx.beginPath(); ctx.ellipse(pp.x, py - 1, 26, 8, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // entities, far to near; bodies on the floor always go behind the fighters
    const list = [];
    for (const e of g.enemies) list.push(e);
    if (!g.player.dead || g.player.hp > 0 || g.state === 'dying') list.push(g.player);
    const floor = f => (f.dead || f.state === 'down' || f.state === 'dying') ? 0 : (f.type === 'dog' ? 0.6 : 1);
    list.sort((a, b) => (floor(a) - floor(b)) || (a.z - b.z));

    for (const f of list) {
      // telegraph for an incoming swing
      if (f.kind === 'enemy' && (f.state === 'wind') && f.atk) {
        const k = clamp(f.t / f.atk.spec.wind, 0, 1);
        const y = feetY(f.z);
        ctx.save();
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = k > 0.72 ? '#ff4d4d' : '#ffb347';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(f.x, y - 4, 24 - k * 12, -Math.PI * 0.9, -Math.PI * 0.1);
        ctx.stroke();
        // halo around the body, brightening as the swing lands
        const hs = depthScale(f.z) * ((f.def.h || 98) / 100);   // same scale the body is drawn at
        ctx.globalAlpha = 0.16 + k * 0.36;
        ctx.lineWidth = 2 + k * 2.4;
        ctx.beginPath();
        ctx.ellipse(f.x, y - 50 * hs, 26 * hs, 46 * hs, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
        txt(ctx, '!', f.x, y - (f.def.h || 98) - 26, { size: 20, weight: 900, color: k > 0.72 ? '#ff5555' : '#ffd166', outline: '#2a1010', ow: 3 });
      }
      if (f.kind === 'enemy' && f.type === 'dog') drawDog(ctx, f, t);
      else {
        if (FM.tag) FM.tag('fighter', { type: f.type || 'player', z: f.z });
        drawHuman(ctx, f, t);
        if (f.def && f.def.shield) drawTray(ctx, f, t);
        if (f.kind === 'player' && f.weaponT > 0) drawShouma(ctx, f, t);
      }

      // the moment the finisher becomes usable: the character himself lifts for a beat, here in
      // the middle of the screen where the player is already looking, instead of in a corner
      if (f.kind === 'player' && f.chargeFlash > 0 && !f.dead) {
        const kf = clamp(f.chargeFlash / 0.45, 0, 1);
        const hs = depthScale(f.z);
        const gy = feetY(f.z) - 56 * hs;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gr = ctx.createRadialGradient(f.x, gy, 3, f.x, gy, 44 * hs);
        gr.addColorStop(0, 'rgba(255,228,150,' + (0.55 * kf * kf).toFixed(3) + ')');
        gr.addColorStop(0.6, 'rgba(255,196,80,' + (0.22 * kf * kf).toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(255,170,40,0)');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(f.x, gy, 44 * hs, 0, TAU); ctx.fill();
        ctx.restore();
      }

      // enemy health pip
      if (f.kind === 'enemy' && !f.dead && f.hp < f.maxHp) {
        const w = 34, y = feetY(f.z) - (f.def.h || 98) - 14;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        rr(ctx, f.x - w / 2, y, w, 4.5, 2); ctx.fill();
        ctx.fillStyle = f.def.boss ? '#ff6b57' : '#ff9f5a';
        rr(ctx, f.x - w / 2, y, w * clamp(f.hp / f.maxHp, 0, 1), 4.5, 2); ctx.fill();
      }
    }

    this.drawProjectiles(g);

    // punch trail: a short bright streak behind the fist on every swing
    const pl = g.player;
    if (pl && !pl.dead && (pl.state === 'attack' || pl.state === 'heavy') && pl.fistW) {
      this.trail.push({ x: pl.fistW.x, y: pl.fistW.y, t: 1 });
    }
    if (this.trail.length) {
      const hold = this.trailHold || 6;
      for (const p of this.trail) p.t -= 1 / hold;
      this.trail = this.trail.filter(p => p.t > 0);
      if (this.trail.length > (this.trailHold || 6) + 2) this.trail = this.trail.slice(-((this.trailHold || 6) + 2));
      if (this.trail.length > 1) {
        ctx.save();
        ctx.lineCap = 'round';
        for (let i = 1; i < this.trail.length; i++) {
          const a = this.trail[i - 1], b2 = this.trail[i];
          ctx.globalAlpha = Math.max(0, b2.t) * 0.42;
          ctx.strokeStyle = pl.state === 'heavy' ? '#ffd166' : '#fff6d0';
          ctx.lineWidth = 1.6 + b2.t * 3.4;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b2.x, b2.y); ctx.stroke();
        }
        ctx.restore();
      }
    }

    // impact rings + sparks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of g.rings) {
      const k = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * k;
      if (r.ready) {
        ctx.globalAlpha = (1 - k) * 0.85;
        ctx.strokeStyle = '#fff6c9';
        ctx.lineWidth = r.w * (1 - k * 0.55);
        ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, TAU); ctx.stroke();
        ctx.globalAlpha = (1 - k) * 0.4;
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(r.x, r.y, rad + 5, 0, TAU); ctx.stroke();
        continue;
      }
      ctx.globalAlpha = (1 - k) * 0.62;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = r.w * (1 - k * 0.6);
      ctx.beginPath(); ctx.arc(r.x, r.y, rad, 0, TAU); ctx.stroke();
    }
    for (const sp of g.sparks) {
      const k = sp.life / sp.max;
      ctx.globalAlpha = k;
      ctx.strokeStyle = '#ffcf6b';
      ctx.lineWidth = sp.w * k;
      ctx.beginPath();
      ctx.moveTo(sp.x + Math.cos(sp.a) * 8, sp.y + Math.sin(sp.a) * 8);
      ctx.lineTo(sp.x + Math.cos(sp.a) * sp.len * (1.2 - k * 0.4), sp.y + Math.sin(sp.a) * sp.len * (1.2 - k * 0.4));
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // swing arc on the player's active frames
    if (g.player.atk && g.player.atk.phase === 'act' && (g.player.state === 'attack' || g.player.state === 'heavy')) {
      const p = g.player, a = p.atk, k = clamp(a.t / a.spec.act, 0, 1);
      const cy = feetY(p.z) - 52 * depthScale(p.z);
      ctx.save();
      ctx.globalAlpha = 0.34 * (1 - k);
      ctx.strokeStyle = a.spec.knockdown ? '#ffbe3d' : '#ffe9b0';
      ctx.lineWidth = a.spec.knockdown ? 5 : 3.6;
      ctx.beginPath();
      ctx.arc(p.x + p.face * 12, cy, (a.spec.range || 54) * 0.7, p.face > 0 ? -0.9 : Math.PI - 0.5, p.face > 0 ? 0.9 : Math.PI + 0.5);
      ctx.stroke();
      ctx.restore();
    }

    // particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const q of g.particles) {
      const a = clamp(q.life / q.max, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = q.color;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r * (0.4 + a * 0.9), 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // floating damage numbers
    for (const tx of g.texts) {
      const a = clamp(tx.life / tx.max, 0, 1);
      // hold full contrast, then cut out fast: a damage number is never a faint ghost
      ctx.globalAlpha = a > 0.3 ? 1 : clamp(a / 0.3, 0, 1);
      // a signed number is its own left-to-right run: inside an Arabic line the plus is a neutral
      // character, so '+108' was coming out '108+' over the fighter's head on the live build
      const signed = /^[+-]/.test(tx.txt);
      if (signed) txtLtr(ctx, tx.txt, tx.x, tx.y, { size: tx.size, weight: 900, color: tx.color, align: 'center', outline: 'rgba(18,4,8,0.96)', ow: 5.2 });
      else txt(ctx, tx.txt, tx.x, tx.y, { size: tx.size, weight: 900, color: tx.color, outline: 'rgba(18,4,8,0.96)', ow: 5.2 });
    }
    ctx.globalAlpha = 1;
  };

  /* the slam's footprint. the engine hits when |dx| < range + 10 AND dx * face > -20 AND
     |dz| < 0.22, so the area is not a circle round the boss: it reaches further forward than back.
     drawing that shape is the whole point - a symmetric ring would teach the wrong dodge. */
  Renderer.prototype.drawSlamTell = function (g) {
    const ctx = this.ctx;
    const out = [];
    for (const e of g.enemies) {
      if (e.dead || !e.atk || !e.atk.spec || !e.atk.spec.slam) continue;
      if (e.state !== 'wind') continue;
      const reach = e.atk.spec.range + 10;
      const lo = e.face > 0 ? -20 : -reach, hi = e.face > 0 ? reach : 20;
      const cx = e.x + (lo + hi) / 2, rx = (hi - lo) / 2;
      const rz = 0.22, cy = feetY(e.z), ry = feetY(e.z + rz) - feetY(e.z);
      const k = clamp(e.t / e.atk.spec.wind, 0, 1);
      out.push({ x: cx, z: e.z, rx: rx, rz: rz, k: k, lo: lo, hi: hi });
      ctx.save();
      // the shape is fixed from the first frame - it never grows into the truth; only the
      // weight of the paint rises as the blow gets closer, so the clock reads without the area lying
      ctx.globalAlpha = 0.18 + 0.32 * k;
      ctx.fillStyle = '#ff5c3d';
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.55 + 0.35 * k;
      ctx.strokeStyle = k > 0.75 ? '#ffe9a8' : '#ffb04a';
      ctx.lineWidth = 1.8 + 2.6 * k;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.25 + 0.5 * k;
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.45, ry * 0.45, 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    this.telegraphs = out;
  };

  /* the thrown slipper. it was a real 6-damage threat that was never drawn: the thrower wound up,
     the sound played, and then the player lost health to an empty street. drawn after the fighters
     on purpose - a threat you cannot see is worse than one drawn over a body. */
  Renderer.prototype.drawProjectiles = function (g) {
    const ctx = this.ctx;
    const out = [];
    for (const pr of g.projectiles) {
      if (!pr.live) continue;
      const s = depthScale(pr.z);
      const gy = feetY(pr.z);
      const y = gy - 62 * s + Math.sin(pr.spin) * 2.5 * s;   // waist height: it is in the air, not on the floor
      out.push({ x: pr.x, z: pr.z, y: y, r: 10 * s });
      // the shadow is the only cue for which depth line it is travelling on: it decides the hit
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(pr.x, gy, 11 * s, 4 * s, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = '#ffe6b8';
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.ellipse(pr.x - pr.face * i * 8 * s, y + Math.sin(pr.spin - i * 0.5) * 2 * s,
          (9 - i * 1.6) * s, (5 - i * 0.9) * s, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      // the slipper itself
      ctx.save();
      ctx.translate(pr.x, y);
      ctx.rotate(Math.sin(pr.spin) * 0.9);
      ctx.scale(s, s);
      // a bright rim: against a brown street a dark slipper disappears, and this one costs health
      ctx.fillStyle = '#4a2a16';
      rr(ctx, -12, -6, 24, 12, 6); ctx.fill();
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#8a5a2e';
      rr(ctx, -10.5, -5, 21, 7, 3.5); ctx.fill();
      ctx.strokeStyle = '#2a180d'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-7, -1); ctx.lineTo(0, 3); ctx.lineTo(7, -1); ctx.stroke();
      ctx.restore();
    }
    this.projDraws = out;
  };

  /* The dodge had no way to be discovered: it is a flick of the stick, and nothing on screen ever
     said so. One line teaches it - on the first wave only, until the player dodges once, and never
     again after that (the page remembers). It sits above the controls, never on them. */
  /* the tray's one line of teaching: shown once, the first time a punch rings off the sheet, and
     never again in that run. It sits above the buttons where the player's eye already is after a
     hit, not in a corner. */
  Renderer.prototype.drawTrayHint = function (g) {
    this.trayHintDraws = [];
    if (!(g.hintTray > 0) || g.state !== 'play') return;
    const ctx = this.ctx;
    const k = clamp(g.hintTray / 3.4, 0, 1);
    const a = k > 0.85 ? (1 - k) / 0.15 : Math.min(1, k / 0.25);
    const y = 112;   // under the HUD: a teaching line must never sit on top of a button
    this.trayHintDraws.push({ x: 150, y: y, x0: 24, x1: 24 + 252, text: 'الصاج بيتكسر بالتقيلة', alpha: a });
    ctx.save();
    ctx.globalAlpha = 0.86 * a;
    ctx.fillStyle = 'rgba(18,10,14,0.82)';
    rr(ctx, 24, y - 21, 252, 28, 8); ctx.fill();   // stops 6 px short of the pause button's left edge
    ctx.strokeStyle = 'rgba(242,193,78,0.75)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.globalAlpha = a;
    txt(ctx, 'الصاج بيتكسر بالتقيلة', 150, y, { size: 12.5, weight: 700, color: '#ffe9a8', align: 'center' });
    ctx.restore();
  };

  /* The second teaching line, and the only one about guarding: it fires the first time two men are
     on the street together, once per run. One line, first time, never again - a line that repeats is
     a line the player learns to ignore. It sits at y=146, below the tray line, so the two can never
     cover each other or a button. */
  Renderer.prototype.drawSecondHint = function (g) {
    this.secondHintDraws = [];
    if (!(g.hintSecond > 0) || g.state !== 'play') return;
    const ctx = this.ctx;
    const k = clamp(g.hintSecond / 3.4, 0, 1);
    const a = k > 0.85 ? (1 - k) / 0.15 : Math.min(1, k / 0.25);
    const y = 146;
    this.secondHintDraws.push({ x: 156, y: y, x0: 24, x1: 24 + 264, text: 'التاني هو سبب الصد', alpha: a });
    ctx.save();
    ctx.globalAlpha = 0.86 * a;
    ctx.fillStyle = 'rgba(18,10,14,0.82)';
    rr(ctx, 24, y - 21, 264, 28, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.75)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.globalAlpha = a;
    txt(ctx, 'التاني هو سبب الصد', 156, y, { size: 12.5, weight: 700, color: '#ffe9a8', align: 'center' });
    ctx.restore();
  };

  Renderer.prototype.drawDodgeHint = function (g) {
    this.hintDraws = [];
    if (!g.hintDodge || g.dodgeDone) return;
    if (g.state !== 'play' || g.wave !== 1) return;
    const ctx = this.ctx;
    const jx = UI.joy.x, jy = UI.joy.y, jr = UI.joy.r;   // the stick's own home, wherever the table puts it
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3.4);
    this.hintDraws.push({ x: jx, y: jy, text: 'اسحب بسرعة للدودج', pulse: pulse });
    ctx.save();
    // a ring breathing AROUND the stick's own cream ring, thick and deep enough to read against it:
    // a thin amber line on a cream line is two colours of the same stroke, which is no signal at all.
    // the stick sits 78 px from the left edge, so the ring is sized to stay whole at its widest
    // breath: a circle that loses a slice to the screen edge reads as a bug, not as a ring.
    const rMax = jr + 8 + 5;
    ctx.globalAlpha = 0.62 + 0.30 * pulse;
    ctx.strokeStyle = '#ff8f2e'; ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.arc(jx, jy, jr + 8 + pulse * 5, 0, TAU); ctx.stroke();
    // two chevrons INSIDE the ring, pointing out along the gesture
    ctx.globalAlpha = 0.75 + 0.25 * pulse;
    ctx.fillStyle = '#ff8f2e';
    const chev = [];
    for (const dir of [-1, 1]) {
      const bx = jx + dir * (jr - 16);
      chev.push(bx);
      ctx.beginPath();
      ctx.moveTo(bx + dir * 9, jy);
      ctx.lineTo(bx - dir * 5, jy - 8);
      ctx.lineTo(bx - dir * 5, jy + 8);
      ctx.closePath(); ctx.fill();
    }
    this.hintDraws[0].ring = { x: jx, y: jy, rMax: rMax, chev: chev };
    // The line itself, in the teaching slot under the HUD - the same slot the tray hint uses.
    // It used to sit just above the buttons, and that put it exactly on the band where a fallen
    // body lies: the pill covered the mass and left the head showing, which is the floating head
    // that came back from the phone-sized frame. The ring still points at the stick; the words
    // move out of the fight.
    const py = 112, pw = 190;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = 'rgba(10,6,12,0.88)';
    rr(ctx, 180 - pw / 2, py - 14, pw, 28, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,' + (0.45 + 0.35 * pulse).toFixed(2) + ')'; ctx.lineWidth = 1.5;
    ctx.stroke();
    txt(ctx, 'اسحب بسرعة للدودج', 180, py + 1, { size: 13, weight: 800, color: '#ffe9a8' });
    ctx.restore();
  };

  /* the pause button the UI table always had a slot for, with a radius of zero: drawn, and hit */
  Renderer.prototype.drawPauseButton = function (g) {
    const ctx = this.ctx, b = UI.pause;
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = 'rgba(10,6,12,0.82)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(b.x - 5.4, b.y - 6, 3.6, 12);
    ctx.fillRect(b.x + 1.8, b.y - 6, 3.6, 12);
    ctx.restore();
  };

  Renderer.prototype.drawPaused = function (g) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(6,4,10,0.74)'; ctx.fillRect(0, 0, W, H);
    txt(ctx, 'وقفة', 180, 300, { size: 34, weight: 900, color: '#ffe9a8', outline: 'rgba(30,10,10,0.9)', ow: 6 });
    txt(ctx, 'الموجة ' + g.wave + ' · نقاطك ' + g.score, 180, 340, { size: 13, weight: 700, color: 'rgba(255,230,200,0.85)' });
    const b1 = ctx.createLinearGradient(0, 366, 0, 418);
    b1.addColorStop(0, '#ffcf5a'); b1.addColorStop(1, '#d97a1e');
    ctx.fillStyle = b1; rr(ctx, 80, 366, 200, 52, 26); ctx.fill();
    ctx.strokeStyle = '#3a1608'; ctx.lineWidth = 4; ctx.stroke();
    txt(ctx, 'كمّل', 180, 393, { size: 22, weight: 900, color: '#3a1208' });
    // There is no restart on this screen. «كمّل» and «من الأول» used to sit 73 px apart - a thumb
    // width - and the second one throws the run away. A pause screen has one job: get you back into
    // the fight you were in. The only other control is the sound switch, which cannot lose anything.
    const on = !!(FM.Sfx && FM.Sfx.on);
    ctx.fillStyle = '#241821'; rr(ctx, 96, 444, 168, 44, 22); ctx.fill();
    ctx.strokeStyle = on ? 'rgba(242,193,78,0.55)' : 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.6; ctx.stroke();
    txt(ctx, on ? 'الصوت شغال' : 'الصوت مقفول', 196, 466, { size: 14, weight: 900, color: on ? '#ffe9c9' : 'rgba(255,230,200,0.72)' });
    // a tiny speaker, so the state reads without the words
    ctx.save();
    ctx.translate(126, 466);
    ctx.fillStyle = on ? '#ffd166' : 'rgba(255,230,200,0.5)';
    ctx.beginPath(); ctx.moveTo(-8, -4); ctx.lineTo(-3, -4); ctx.lineTo(3, -9); ctx.lineTo(3, 9); ctx.lineTo(-3, 4); ctx.lineTo(-8, 4); ctx.closePath(); ctx.fill();
    if (on) {
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(4, 0, 6, -0.9, 0.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(4, 0, 10, -0.9, 0.9); ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255,120,110,0.9)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(6, -6); ctx.lineTo(14, 6); ctx.moveTo(14, -6); ctx.lineTo(6, 6); ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  };

  /* ---------------- hud ---------------- */
  Renderer.prototype.drawHUD = function (g) {
    const ctx = this.ctx, p = g.player;
    // every element the HUD draws registers the rectangle it occupies and the text runs it drew,
    // with the font size the drawing itself set. the layout test reads this list and nothing else:
    // a rect copied into a test is a rect that can drift away from the drawing while the test stays
    // green, which is a test that documents the code instead of checking it.
    this.hudRects = [];
    const _hudRealFill = ctx.fillText, _hudRealStroke = ctx.strokeText, _hudSelf = this;
    let _hudCur = null;
    const _hudNote = function (s, x, y) {
      if (!_hudCur) return;
      const m = /(\d+(?:\.\d+)?)px/.exec(String(ctx.font || ''));
      _hudCur.texts.push({ s: String(s), x: x, y: y, size: m ? parseFloat(m[1]) : 0 });
    };
    ctx.fillText = function () { _hudNote.apply(null, arguments); return _hudRealFill.apply(ctx, arguments); };
    ctx.strokeText = function () { _hudNote.apply(null, arguments); return _hudRealStroke.apply(ctx, arguments); };
    const hudEl = function (name, x0, y0, x1, y1) {
      _hudCur = { name: name, x0: x0, y0: y0, x1: x1, y1: y1, texts: [] };
      _hudSelf.hudRects.push(_hudCur);
      return _hudCur;
    };
    const hudEnd = function () { _hudCur = null; };
    ctx.save();
    rr(ctx, 6, 6, 348, 84, 16);
    ctx.fillStyle = 'rgba(10,6,12,0.92)'; ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.45)'; ctx.lineWidth = 1.6; ctx.stroke();

    // avatar
    hudEl('avatar', 16.5, 27.5, 57.5, 68.5);
    drawPortrait(ctx, 37, 48, 19, 'player');
    ctx.strokeStyle = 'rgba(242,193,78,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(37, 48, 20.5, 0, TAU); ctx.stroke();
    hudEnd();

    // hp
    const hpW = 162, hpX = 78, hpY = 26;
    hudEl('hp bar', hpX, hpY, hpX + hpW, hpY + 16);
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, hpX, hpY, hpW, 16, 8); ctx.fill();
    const hpk = clamp(p.hp / p.maxHp, 0, 1);
    const hg = ctx.createLinearGradient(hpX, 0, hpX + hpW, 0);
    if (hpk > 0.5) { hg.addColorStop(0, '#4fd07a'); hg.addColorStop(1, '#9be15d'); }
    else if (hpk > 0.25) { hg.addColorStop(0, '#f2b544'); hg.addColorStop(1, '#ffd166'); }
    else { hg.addColorStop(0, '#c0392b'); hg.addColorStop(1, '#ff5c4d'); }
    ctx.fillStyle = hg; rr(ctx, hpX + 2, hpY + 2, (hpW - 4) * hpk, 12, 6); ctx.fill();
    // low health: the bar itself gets a pulse so the eye finds it without reading a number
    const lowA = lowHpPulse(hpk, this.t);
    if (lowA > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,86,70,' + (0.35 + 0.5 * lowA).toFixed(3) + ')';
      ctx.lineWidth = 2.2;
      rr(ctx, hpX - 1, hpY - 1, hpW + 2, 18, 9); ctx.stroke();
      ctx.restore();
    }

    // the shouma's clock, under the health bar: a weapon that runs out with no visible countdown is
    // a weapon the player only notices when it is already gone. the bar is the pickup's own icon
    // plus the seconds it has left, so it reads without a word.
    if (p.weaponT > 0) {
      const wW = 78, wX = hpX, wY = hpY + 20;
      hudEl('weapon bar', wX - 11, wY - 2, wX + wW, wY + 11);
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(ctx, wX, wY, wW, 8, 4); ctx.fill();
      ctx.fillStyle = '#a9702f';
      rr(ctx, wX + 1.5, wY + 1.5, (wW - 3) * clamp(p.weaponT / 25, 0, 1), 5, 2.5); ctx.fill();
      ctx.strokeStyle = 'rgba(58,34,20,0.9)'; ctx.lineWidth = 1.4;
      rr(ctx, wX, wY, wW, 8, 4); ctx.stroke();
      // the stick itself, small, at the left of the bar
      ctx.strokeStyle = '#3a2214'; ctx.lineWidth = 5.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(wX - 9, wY + 9); ctx.lineTo(wX - 3, wY - 1); ctx.stroke();
      ctx.strokeStyle = '#8a5524'; ctx.lineWidth = 3.2; ctx.stroke();
      ctx.lineCap = 'butt';
      hudEnd();
    }

    hudEl('name line', hpX + 2, 60, hpX + 70, 84);
    txt(ctx, 'فول مان', hpX + 2, 72, { size: 13, weight: 900, color: '#ffd166', align: 'left' });
    hudEnd();

    // right: score / best / wave. both numbers carry their own label: a bare number sitting above a
    // smaller number told the player nothing, and this block is the first thing they read.
    const newRec = g.best > 0 && g.score > g.best;
    hudEl('score block', 250, 14, 348, 54);
    const scSize = g.score >= 100000 ? 13 : (g.score >= 10000 ? 16 : 19);
    txt(ctx, 'نقاط', 300, 25, { size: 13, weight: 700, color: 'rgba(255,226,190,0.94)', align: 'right' });
    txt(ctx, String(g.score), 348, 26, { size: scSize, weight: 900, color: '#ffe9a8', align: 'right' });
    txt(ctx, 'أفضل', 300, 45, { size: 13, weight: 700, color: 'rgba(255,226,190,0.9)', align: 'right' });
    // no record yet: a short bar drawn here, not a dash character. every glyph this game shows is
    // either Arabic, ASCII, or a path drawn in this file - a symbol borrowed from the phone's font
    // is a box on the phone that happens to lack it, and a screenshot from this browser never says so
    if (g.best > 0) {
      txt(ctx, String(g.best), 348, 45,
        { size: 13, weight: 800, color: newRec ? '#ffd166' : 'rgba(255,226,190,0.9)', align: 'right' });
    } else {
      ctx.fillStyle = 'rgba(255,220,180,0.45)';
      ctx.fillRect(340, 44, 8, 2);
    }
    if (newRec) {
      // the star is a path: five points, drawn, no font involved
      const sx = 284, sy = 45, r1 = 5.4, r2 = 2.2;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + k * Math.PI / 5;
        const r = k % 2 ? r2 : r1;
        const px = sx + Math.cos(a) * r, py = sy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffd166'; ctx.fill();
      if (FM.tag) FM.tag('record-star', { x: sx, y: sy, r: r1 });
    }
    hudEnd();
    hudEl('wave block', 176, 54, 348, 80);
    ctx.fillStyle = 'rgba(146,28,34,0.96)';
    rr(ctx, 276, 58, 68, 20, 10); ctx.fill();
    txt(ctx, 'الموجة ' + g.wave, 310, 68, { size: 13, weight: 900, color: '#fff3d6' });

    // how many are left in this wave: the player can feel the wave ending
    if (g.state === 'play') {
      const alive = g.remaining ? g.remaining() : g.enemies.filter(e => !e.dead).length;
      if (alive > 0) {
        const last = alive === 1;
        ctx.fillStyle = last ? 'rgba(211,58,58,0.92)' : 'rgba(0,0,0,0.5)';
        rr(ctx, 176, 58, 62, 20, 10); ctx.fill();
        if (last) { ctx.strokeStyle = 'rgba(255,210,120,0.9)'; ctx.lineWidth = 1.4; ctx.stroke(); }
        txt(ctx, 'فاضل ' + alive, 207, 68, { size: 13, weight: 900, color: last ? '#fff3d6' : 'rgba(255,240,214,0.96)' });
      }
    }
    hudEnd();

    // combo
    if (g.combo > 1) {
      const k = clamp(g.comboTimer / 1.8, 0, 1);
      // the chain gets louder as it gets longer: a player should feel the combo growing without
      // reading the number. Tiers only, no randomness, so the picture stays a function of the state.
      const tier = g.combo >= 15 ? 3 : g.combo >= 10 ? 2 : g.combo >= 5 ? 1 : 0;
      const COLOUR = ['#ffd166', '#ffb03d', '#ff7f3d', '#ff5c4d'];
      const pw = 90 + tier * 16, ph = 24 + tier * 5;
      const cx = 8 + pw / 2;            // anchored to the left edge so a wide pill never runs off screen
      hudEl('combo pill', cx - pw / 2 - 5, 126 - ph / 2 - 5, cx + pw / 2 + 5, 126 + ph / 2 + 5);
      ctx.save();
      // the pill used to fade to 45% as the window closed, which put its own number under 3:1 at the
      // exact moment the player looks to see whether the chain is still alive. It fades to 80% now
      // and the shrink carries the "this is leaving" instead of the transparency.
      ctx.globalAlpha = 0.80 + k * 0.20;
      const pop = 1 + Math.max(0, (g.comboTimer - 1.6)) * (1.6 + tier * 0.5);
      ctx.translate(cx, 126);
      ctx.scale(pop, pop);
      if (tier >= 2) {
        // a long chain gets its own ground, so it never reads as one more number on the wall
        ctx.save();
        ctx.globalAlpha = 0.18 + 0.10 * tier;
        ctx.fillStyle = COLOUR[tier];
        rr(ctx, -pw / 2 - 5, -ph / 2 - 5, pw + 10, ph + 10, 16); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(10,6,12,' + (0.97 + tier * 0.01).toFixed(2) + ')';
      rr(ctx, -pw / 2, -ph / 2, pw, ph, ph / 2); ctx.fill();
      ctx.lineWidth = 1.4 + tier * 0.35;
      ctx.strokeStyle = 'rgba(242,193,78,' + (0.45 + tier * 0.16).toFixed(2) + ')';
      ctx.stroke();
      txt(ctx, g.combo + ' كومبو', 0, 1, { size: 13 + tier * 1.6, weight: 900, color: COLOUR[tier] });
      ctx.restore();
    }
    hudEnd();

    // boss bar
    const boss = g.enemies.find(e => e.def && e.def.boss && !e.dead);
    if (boss) {
      // 36..304, not 40..320: the old bar ran into the pause button at x=319, which is a control
      // under a HUD element - exactly what the layout rule forbids, and it only showed up when the
      // bar started registering its own rect instead of the test carrying a copy of the number
      hudEl('boss bar', 36, 92, 304, 112);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, 36, 92, 268, 20, 10); ctx.fill();
      const bk = clamp(boss.hp / boss.maxHp, 0, 1);
      const bg = ctx.createLinearGradient(36, 0, 304, 0);
      bg.addColorStop(0, '#8a1f2a'); bg.addColorStop(1, '#ff5c4d');
      ctx.fillStyle = bg; rr(ctx, 38, 98, 264 * bk, 10, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,120,90,0.8)'; ctx.lineWidth = 1.4; rr(ctx, 36, 92, 268, 20, 10); ctx.stroke();
      txt(ctx, 'المعلم', 170, 103, { size: 13, weight: 900, color: '#ffe0d0', outline: 'rgba(30,6,8,0.9)', ow: 3 });
      hudEnd();
    }
    ctx.restore();
    ctx.fillText = _hudRealFill; ctx.strokeText = _hudRealStroke;
    _hudCur = null;
  };

  Renderer.prototype.drawLastOne = function (g, dt) {
    const ctx = this.ctx;
    const alive = g.remaining ? g.remaining() : g.enemies.filter(e => !e.dead).length;
    if (g.state === 'play' && alive === 1 && this.lastAlive !== 1) this.lastOneT = 1.0;
    if (alive !== 1) this.lastOneT = 0;   // the flourish never outlives the count it announces
    this.lastAlive = alive;
    if (!this.lastOneT || this.lastOneT <= 0) return;
    if (g.bannerT > 0) return;   // never talk over a banner
    this.lastOneT -= (dt > 0 ? dt : 1 / 60);
    const k = clamp(this.lastOneT / 1.0, 0, 1);
    const a = k > 0.8 ? (1 - k) / 0.2 : Math.min(1, k / 0.25);
    const pop = 1 + (1 - k) * 0.25;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(180, 152);
    ctx.scale(pop, pop);
    txt(ctx, 'آخر واحد!', 0, 0, { size: 24, weight: 900, color: '#ffd166', outline: 'rgba(60,10,10,0.95)', ow: 6 });
    ctx.restore();
  };

  Renderer.prototype.drawBanner = function (g) {
    if (!g.bannerT || g.bannerT <= 0) return;
    const ctx = this.ctx;
    const k = clamp(g.bannerT / (g.bannerMax || 1.9), 0, 1);
    const a = k > 0.85 ? (1 - k) / 0.15 : Math.min(1, k / 0.3);
    ctx.save();
    ctx.globalAlpha = clamp(a, 0, 1);
    const y = 246 - (1 - k) * 14;
    ctx.fillStyle = 'rgba(10,5,10,0.68)';   // the banner is read over the street: 0.55 left it at 5.07:1
    rr(ctx, 42, y - 24, 276, 48, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
    txt(ctx, g.banner.text, 180, y + 1, { size: 23, weight: 900, color: g.banner.color, outline: 'rgba(20,6,10,0.9)', ow: 5 });
    ctx.restore();
  };

  /* ---------------- controls ---------------- */
  Renderer.prototype.drawControls = function (g) {
    const ctx = this.ctx;
    const joy = g.joy || { x: UI.joy.x, y: UI.joy.y, active: false, kx: 0, ky: 0 };
    ctx.save();
    ctx.globalAlpha = joy.active ? 0.98 : 0.8;
    // base: a filled disc with a rim, so a thumb has a target
    ctx.fillStyle = 'rgba(18,11,15,0.55)';
    ctx.beginPath(); ctx.arc(joy.x, joy.y, UI.joy.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,232,196,0.72)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(joy.x, joy.y, UI.joy.r - 1.5, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,196,0.20)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(joy.x, joy.y, UI.joy.r - 12, 0, TAU); ctx.stroke();
    const kx = joy.x + clamp(joy.kx || 0, -1, 1) * (UI.joy.r - 18);
    const ky = joy.y + clamp(joy.ky || 0, -1, 1) * (UI.joy.r - 18);
    // knob: solid tan disc with a dark rim, real contrast against the dark base
    ctx.fillStyle = '#c2a077';
    ctx.beginPath(); ctx.arc(kx, ky, 24, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,16,12,0.85)'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.restore();

    // charge === undefined for the buttons that carry no resource; the قاضية button is the only
    // place the finisher charge is shown, so there is one resource and one indicator
    const btn = (b, pressed, color, label, charge) => {
      const lit = charge === undefined ? true : charge >= 1;
      ctx.save();
      ctx.globalAlpha = pressed ? 1 : (lit ? 0.9 : 0.62);
      const r = b.r * (pressed ? 0.93 : 1);
      const gr = ctx.createRadialGradient(b.x, b.y - r * 0.4, 4, b.x, b.y, r);
      gr.addColorStop(0, lit ? color[0] : '#6d5c3c');
      gr.addColorStop(1, lit ? color[1] : '#312717');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = lit ? 'rgba(255,240,210,0.8)' : 'rgba(255,240,210,0.42)';
      ctx.lineWidth = 2.5; ctx.stroke();

      if (charge !== undefined) {
        // the ring is the charge: a dark track, then the gold it has filled
        ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.arc(b.x, b.y, r - 4, 0, TAU); ctx.stroke();
        if (charge > 0.002) {
          ctx.strokeStyle = lit ? '#ffe27a' : '#dfae4a';
          ctx.lineWidth = 4.6; ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(b.x, b.y, r - 4, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, charge));
          ctx.stroke();
          ctx.lineCap = 'butt';
        }
        if (lit) {
          // ready: it glows, so the eye finds it without a second meter anywhere else
          ctx.globalAlpha = 0.3 + Math.sin(this.t * 5) * 0.16;
          ctx.strokeStyle = '#fff2b0'; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(b.x, b.y, r + 4.5, 0, TAU); ctx.stroke();
          ctx.globalAlpha = pressed ? 1 : 0.9;
        }
      }
      txt(ctx, label, b.x, b.y, { size: b.r > 38 ? 17 : 14, weight: 900,
        color: lit ? '#fff8ea' : 'rgba(255,248,234,0.9)', outline: 'rgba(50,14,10,0.7)', ow: 3 });
      ctx.restore();
    };

    btn(UI.punch, g.btns.punch, ['#e04a3c', '#8f1f1a'], 'ضرب');
    btn(UI.heavy, g.btns.heavy, ['#c98a1e', '#7a4a08'], 'قاضية',
      clamp(g.player.energy / g.player.heavyCost, 0, 1));
    btn(UI.block, g.btns.block, ['#2f7ba8', '#164a68'], 'صد');
  };

  /* ---------------- screens ---------------- */
  Renderer.prototype.paintTitleStatic = function (g) {
    const ctx = this.ctx, t = this.t;
    ctx.save();
    const ov = ctx.createLinearGradient(0, 0, 0, H);
    ov.addColorStop(0, 'rgba(10,5,12,0.88)');
    ov.addColorStop(0.35, 'rgba(30,10,16,0.55)');
    ov.addColorStop(0.62, 'rgba(10,5,10,0.35)');
    ov.addColorStop(1, 'rgba(6,3,6,0.92)');
    ctx.fillStyle = ov; ctx.fillRect(0, 0, W, H);

    // ---- logo ----
    ctx.save();
    ctx.translate(180, 132);
    ctx.rotate(-0.025);
    const lg = ctx.createLinearGradient(-100, -44, 100, 44);
    lg.addColorStop(0, '#ffdf7a'); lg.addColorStop(0.45, '#ff8a3d'); lg.addColorStop(1, '#d0302f');
    ctx.fillStyle = lg;
    rr(ctx, -112, -44, 224, 88, 20); ctx.fill();
    ctx.strokeStyle = '#2a0f12'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    rr(ctx, -104, -38, 208, 26, 12); ctx.fill();
    txt(ctx, 'فول مان', 0, -8, { size: 46, weight: 900, color: '#fff8e7', outline: '#5a1410', ow: 6 });
    txt(ctx, 'خناقات شوارع مصرية', 0, 27, { size: 13, weight: 900, color: '#1c0703' });
    ctx.restore();

    // ---- best score badge ----
    // the plate is sized to the line, not the other way round. a fixed 140 was narrower than the
    // words at any score, so the tail of 'أعلى' sat outside the plate, on top of the shop sign
    // behind it, and read as a different word. the plate is opaque for the same reason: the street
    // behind it is busy, and a gold border under a letter is a letter.
    // a first run has no record: 'أعلى رقم 0 · أبعد موجة 0' is two zeros on the screen the player
    // meets first, saying nothing. the badge appears when there is something to report
    const hasRecord = (g.best || 0) > 0 || (g.bestWave || 0) > 0;
    this.badge = null;
    if (hasRecord) {
    // the badge used to shrink itself to 12/11/10px to fit the plate. A label that gets smaller to
    // fit is a label that got worse: the words are shortened instead, and the type stays at 13.
    const badgeFull = 'أعلى رقم  ' + (g.best || 0) + '   ·   أبعد موجة  ' + (g.bestWave || 0);
    const badgeShort = 'أعلى ' + (g.best || 0) + ' · موجة ' + (g.bestWave || 0);
    const badgeSize = 13;
    let badgeText = badgeFull, badgeTextW = 0;
    for (const cand of [badgeFull, badgeShort]) {
      ctx.save();
      ctx.font = '700 ' + badgeSize + 'px Cairo, system-ui, sans-serif';
      const w = ctx.measureText(cand).width;
      ctx.restore();
      badgeText = cand; badgeTextW = w;
      if (w + 30 <= 336) break;
    }
    const plateW = Math.min(340, Math.ceil(badgeTextW) + 30);
    this.badge = { text: badgeText, w: plateW, textW: badgeTextW, size: badgeSize, alpha: 1, y: 203 };
    ctx.fillStyle = '#170d12';
    rr(ctx, 180 - plateW / 2, 190, plateW, 26, 13); ctx.fill();
    ctx.strokeStyle = 'rgba(242,193,78,0.5)'; ctx.lineWidth = 1.4; ctx.stroke();
    txt(ctx, badgeText, 180, 203, { size: badgeSize, weight: 700, color: '#ffd9a8' });
    }

    // ---- poster: hero vs the neighbourhood ----
    const mk = (type, x, z, face, state, extra) => Object.assign({
      kind: 'enemy', type, x, z, face, state, flash: 0, walkPhase: 0, t: 0,
      def: { h: type === 'player' ? 132 : (FM.ENEMY[type] ? FM.ENEMY[type].h : 126) }
    }, extra || {});
    const hero = mk('player', 112, 0.30, 1, 'idle');
    hero.kind = 'player';
    const foe1 = mk('thug', 232, 0.26, -1, 'idle');
    const foe2 = mk('brute', 292, 0.38, -1, 'idle');
    drawHuman(ctx, foe2, t);
    drawHuman(ctx, foe1, t);
    drawHuman(ctx, hero, t, { pose: FM._pose.P({ lean: 0.05, aB: [0.5, 2.5], aF: [0.35, 2.35], lB: [-0.3, -0.16], lF: [0.32, 0.2] }) });

    // ---- controls ----
    const rows = [
      ['عصاية التحكم', 'امشي في الحتة · اسحب بسرعة = دودج'],
      ['ضرب', 'دوس ورا بعض = كومبو لحد 4 ضربات'],   // ascii digits here too: the hud counts in ascii, and two numeral systems on one screen read as two hands
      ['قاضية', 'ضربة تقيلة بتوقّع الخصم - محتاجة طاقة'],
      ['صد', 'امسك زرار الصد قبل الضربة = صد مثالي']   // 'امسك الصد' says the same word twice
    ];
    // the legend is the only thing a new player has to read before the first punch, so it gets a
    // solid plate and a line at 13/600: 11/400 on 5% white over a red wall is decoration, and the
    // player walks into the fight not knowing how to hit. measured in check-legend-contrast.
    // 548, not 560: the fourth card used to end 7px above the footer line, which is inside the
    // noise of the two font boxes and read as a card cut in half. The gap is now 29px of design
    // space, and qa/check-title.py measures it rather than trusting the number in this comment.
    let y = 548;
    for (const r of rows) {
      ctx.fillStyle = '#1a0f14';
      rr(ctx, 22, y, 316, 44, 12); ctx.fill();
      ctx.strokeStyle = 'rgba(242,193,78,0.30)'; ctx.lineWidth = 1; ctx.stroke();
      txt(ctx, r[0], 324, y + 15, { size: 13.5, weight: 900, color: '#ffd166', align: 'right' });
      txt(ctx, r[1], 324, y + 32, { size: 13, weight: 600, color: '#f6e9d6', align: 'right' });
      y += 50;
    }
    txt(ctx, 'مجاني · من غير إعلانات · بيشتغل من غير نت', 180, 770, { size: 13, weight: 700, color: 'rgba(255,226,190,0.86)' });
    // the build stamp is painted here, in the canvas, not laid out by the page. As a fixed DOM
    // element it lived in the viewport's bottom band while the footer lived in the canvas's, and the
    // two collided at 360x800 (footer 771..784, stamp 781..794). One layout cannot collide with
    // itself, and a stamp drawn in design space is inside the canvas at every size by construction.
    if (typeof window !== 'undefined' && window.BUILD) {
      txt(ctx, window.BUILD, 346, 20, { size: 13, weight: 700, color: 'rgba(255,226,190,0.62)', align: 'right' });
    }
    ctx.restore();
  };

  // The menu used to repaint the whole scene every frame for a button pulse. Paint it once into a
  // device-resolution cache and blit that; only the start button is drawn live.
  Renderer.prototype.drawTitle = function (g) {
    const ctx = this.ctx, t = this.t;
    const cw = this.canvas.width, ch = this.canvas.height;
    const best = g.best || 0;
    if (!this.titleCache || this.titleCacheW !== cw || this.titleCacheH !== ch || this.titleCacheBest !== best) {
      if (!this.titleCache) this.titleCache = document.createElement('canvas');
      this.titleCache.width = cw; this.titleCache.height = ch;
      const c2 = this.titleCache.getContext('2d');
      c2.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c2.translate(this.ox, this.oy);
      c2.scale(this.scale, this.scale);
      c2.beginPath(); c2.rect(0, 0, W, H); c2.clip();
      const keep = this.ctx;
      this.ctx = c2;
      this.paintTitleStatic(g);
      this.ctx = keep;
      this.titleCacheW = cw; this.titleCacheH = ch; this.titleCacheBest = best;
    }
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(this.titleCache, 0, 0, this.cssW, this.cssH);
    ctx.restore();

    // ---- start button: the only thing on this screen that moves ----
    const pulse = 1 + Math.sin(t * 3) * 0.018;
    ctx.save();
    ctx.translate(180, 520); ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(255,180,80,0.22)';
    rr(ctx, -112, -34, 224, 68, 34); ctx.fill();
    const bg = ctx.createLinearGradient(0, -30, 0, 30);
    bg.addColorStop(0, '#ffd35f'); bg.addColorStop(1, '#d97a1e');
    ctx.fillStyle = bg; rr(ctx, -104, -28, 208, 56, 28); ctx.fill();
    ctx.strokeStyle = '#3a1608'; ctx.lineWidth = 4; ctx.stroke();
    txt(ctx, 'ابدأ الخناقة', 0, 1, { size: 22, weight: 900, color: '#3a1208' });
    ctx.restore();
  };

  Renderer.prototype.drawUpgrade = function (g) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(8,4,10,0.8)'; ctx.fillRect(0, 0, W, H);
    txt(ctx, 'خلصت الموجة ' + g.wave, 180, 150, { size: 22, weight: 900, color: '#8ef0a4', outline: 'rgba(10,30,16,0.9)', ow: 5 });
    // the wave bonus lands on this panel, not on the street: the panel opens on the same frame the
    // wave clears, so a number drawn on the street is a number under this overlay
    txtLtr(ctx, '+' + (250 * g.wave), 306, 152, { size: 16, weight: 900, color: '#ffe27a', align: 'right' });
    txt(ctx, 'اختار ترقية', 180, 186, { size: 16, weight: 700, color: '#ffd9a8' });
    const cards = g.upgradeChoices;
    let y = 232;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const pressed = g.upgradePress === i;
      ctx.save();
      ctx.translate(0, pressed ? 2 : 0);
      const cg = ctx.createLinearGradient(30, y, 330, y + 96);
      cg.addColorStop(0, pressed ? 'rgba(255,200,110,0.35)' : 'rgba(40,24,32,0.92)');
      cg.addColorStop(1, pressed ? 'rgba(255,150,60,0.25)' : 'rgba(24,14,20,0.92)');
      ctx.fillStyle = cg; rr(ctx, 32, y, 296, 92, 16); ctx.fill();
      ctx.strokeStyle = 'rgba(242,193,78,0.7)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = 'rgba(242,193,78,0.14)';
      ctx.beginPath(); ctx.arc(60, y + 46, 24, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(242,193,78,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
      txt(ctx, '+', 60, y + 44, { size: 24, weight: 900, color: '#ffd166' });
      txt(ctx, c.name, 306, y + 34, { size: 18, weight: 900, color: '#fff3d6', align: 'right' });
      // the effect is two runs: the number in its own ltr run, the Arabic right-aligned beside it
      let descRight = 306;
      if (c.num) {
        ctx.save();
        ctx.font = '900 13px Cairo, system-ui, sans-serif';
        const nw = ctx.measureText(c.num).width;
        ctx.restore();
        txtLtr(ctx, c.num, 306, y + 62, { size: 13, weight: 900, color: '#ffe27a', align: 'right' });
        descRight = 306 - nw - 7;
      }
      // 13/600, not 12/400: at 360 wide the thin weight made 'تكلف' read as 'لكل'
      txt(ctx, c.text, descRight, y + 62, { size: 13, weight: 600, color: 'rgba(255,230,200,0.86)', align: 'right' });
      const owned = (g.upgradeCounts && g.upgradeCounts[c.id]) || 0;
      if (owned > 0) {
        // under the plus: how many of this one you already carry, so the pick is a plan, not a guess
        txt(ctx, 'عندك ' + owned, 60, y + 82, { size: 13, weight: 900, color: '#8ef0a4' });
        if (FM.tag) FM.tag('upgrade-owned', { id: c.id, n: owned, y: y + 82 });
      }
      ctx.restore();
      y += 104;
    }
    txt(ctx, 'صحتك دلوقتي: ' + Math.round(g.player.hp) + ' / ' + g.player.maxHp, 180, y + 26, { size: 13, weight: 700, color: '#8ef0a4' });
    ctx.restore();
  };

  Renderer.prototype.drawGameOver = function (g) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(20,4,8,0.78)'; ctx.fillRect(0, 0, W, H);
    txt(ctx, 'خسرت', 180, 220, { size: 40, weight: 900, color: '#ff6b57', outline: 'rgba(30,4,6,0.9)', ow: 7 });
    txt(ctx, 'فول مان وقع في الموجة ' + g.wave, 180, 268, { size: 16, weight: 700, color: '#ffd9a8' });
    txt(ctx, String(g.score), 180, 330, { size: 52, weight: 900, color: '#ffe9a8', outline: 'rgba(40,10,10,0.9)', ow: 6 });
    txt(ctx, 'نقط', 180, 366, { size: 13, weight: 700, color: 'rgba(255,220,180,0.7)' });
    txt(ctx, 'أعلى كومبو: ' + g.maxCombo + ' ضربة  ·  قتلت ' + g.stats.kills, 180, 400, { size: 13, weight: 700, color: 'rgba(255,220,180,0.75)' });
    // a record that is not announced is a number the player has to compare in his head
    const newRecord = g.score > (g.bestAtStart || 0);
    txt(ctx, (newRecord ? 'رقم جديد · أعلى رقم: ' : 'أعلى رقم: ') + g.best, 180, 424,
        { size: 13, weight: 900, color: newRecord ? '#ffe27a' : '#8ef0a4' });
    txt(ctx, 'أبعد موجة: ' + (g.bestWave || 0), 180, 444, { size: 13, weight: 700, color: 'rgba(255,220,180,0.8)' });
    const bg = ctx.createLinearGradient(0, 460, 0, 512);
    bg.addColorStop(0, '#ffcf5a'); bg.addColorStop(1, '#d97a1e');
    ctx.fillStyle = bg; rr(ctx, 76, 460, 208, 52, 26); ctx.fill();
    ctx.strokeStyle = '#3a1608'; ctx.lineWidth = 4; ctx.stroke();
    txt(ctx, 'تاني', 180, 487, { size: 22, weight: 900, color: '#3a1208' });
    ctx.restore();
  };

  Renderer.prototype.drawVictory = function (g) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(6,14,10,0.82)'; ctx.fillRect(0, 0, W, H);
    // the count comes from the wave table, not from a word typed once: the panel said 'الخمس'
    // over a six-wave run, and the number under it said the furthest wave was 6 - the panel
    // argued with itself in front of the player
    const nWaves = (FM.WAVES || []).length || 1;
    const waveWord = nWaves === 1 ? 'موجة' : (nWaves === 2 ? 'موجتين' : (nWaves <= 10 ? 'موجات' : 'موجة'));
    txt(ctx, 'خلصت ' + nWaves + ' ' + waveWord + '!', 180, 200, { size: 32, weight: 900, color: '#8ef0a4', outline: 'rgba(6,26,14,0.9)', ow: 6 });
    txt(ctx, 'الحتة بقت بتاعتك', 180, 240, { size: 15, weight: 700, color: '#ffd9a8' });
    txt(ctx, String(g.score), 180, 306, { size: 52, weight: 900, color: '#ffe9a8', outline: 'rgba(20,20,10,0.9)', ow: 6 });
    txt(ctx, 'أعلى كومبو: ' + g.maxCombo + ' ضربة', 180, 344, { size: 13, weight: 700, color: 'rgba(255,230,200,0.8)' });
    txt(ctx, 'أبعد موجة: ' + (g.bestWave || 0), 180, 366, { size: 13, weight: 700, color: 'rgba(255,220,180,0.8)' });
    txt(ctx, 'مكافأة آخر موجة', 196, 386, { size: 13, weight: 700, color: 'rgba(255,226,122,0.95)', align: 'right' });
    txtLtr(ctx, '+' + (250 * g.wave), 200, 386, { size: 13, weight: 900, color: 'rgba(255,226,122,0.95)', align: 'left' });
    const b1 = ctx.createLinearGradient(0, 390, 0, 442);
    b1.addColorStop(0, '#ffcf5a'); b1.addColorStop(1, '#d97a1e');
    ctx.fillStyle = b1; rr(ctx, 62, 390, 236, 52, 26); ctx.fill();
    ctx.strokeStyle = '#3a1608'; ctx.lineWidth = 4; ctx.stroke();
    txt(ctx, 'كمّل بلا نهاية', 180, 417, { size: 20, weight: 900, color: '#3a1208' });
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(ctx, 92, 458, 176, 40, 20); ctx.fill();
    // restarting from here takes two taps: the first arms it and says so, the second one does it.
    // This panel is one thumb away from the continue button, and it is the last thing standing
    // between a mis-tap and a thrown-away run.
    const armed = g.quitConfirm > 0;
    if (armed) { ctx.fillStyle = 'rgba(160,40,40,0.55)'; rr(ctx, 92, 458, 176, 40, 20); ctx.fill(); }
    txt(ctx, armed ? 'متأكد؟ اضغط تاني' : 'من الأول', 180, 479, { size: 15, weight: 900, color: armed ? '#ffd9d9' : '#ffe9c9' });
    ctx.restore();
  };

  Renderer.prototype.render = function (g, dt) {
    const ctx = this.ctx;
    this.t += dt;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#0a0609';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    ctx.save();
    ctx.translate(this.ox, this.oy);
    ctx.scale(this.scale, this.scale);
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();

    const sh = g.shake;
    ctx.save();
    // camera punch: a short zoom-in on impact so a hit lands in the hand, not just on the sprite
    const pz = 1 + (g.punch || 0);
    if (pz > 1.0005) {
      ctx.translate(W / 2, H * 0.58);
      ctx.scale(pz, pz);
      ctx.translate(-W / 2, -H * 0.58);
    }
    if (sh > 0.3) ctx.translate((shakeNoise(g.time) - 0.5) * sh, (shakeNoise(g.time + 0.37) - 0.5) * sh);
    const wz = this.worldZoom || 1;
    if (wz !== 1) { ctx.translate(W / 2, H * 0.74); ctx.scale(wz, wz); ctx.translate(-W / 2, -H * 0.74); }
    // waves 4 and up are fought in the night market: the campaign has a second place
    this.lastBackdrop = g.wave >= 4 ? 'night' : 'day';   // named so a check can ask which place drew
    ctx.drawImage(g.wave >= 4 ? this.bdNight : this.bd, 0, 0, W, H);
    if (g.state !== 'title') this.drawWorld(g);
    ctx.restore();
    // the hint points at the joystick, which is a SCREEN control: drawn in screen space, after the
    // camera transform is gone, or it lands 1.35x too big and half off the bottom of the screen

    // white impact flash
    if (g.flashScreen > 0.02) {
      ctx.globalAlpha = clamp(g.flashScreen, 0, 1) * 0.5;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }

    // hit vignette: the side the blow came from lights up
    if (g.hurtT > 0 && g.state === 'play') {
      const a = clamp(g.hurtT / 0.42, 0, 1);
      const left = (g.hurtDir || 1) < 0;
      const gr = ctx.createLinearGradient(left ? 0 : W, 0, left ? W * 0.42 : W * 0.58, 0);
      gr.addColorStop(0, 'rgba(210,40,40,' + (0.42 * a).toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(210,40,40,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
    }

    // low health: the frame edges close in, on the same slow pulse as the bar
    if (g.state === 'play') {
      const lowA = lowHpPulse(clamp(g.player.hp / g.player.maxHp, 0, 1), this.t);
      if (lowA > 0) {
        ctx.save();
        const lg = ctx.createRadialGradient(W / 2, H * 0.54, W * 0.34, W / 2, H * 0.54, W * 0.92);
        lg.addColorStop(0, 'rgba(120,8,12,0)');
        lg.addColorStop(1, 'rgba(120,8,12,' + (0.30 * lowA).toFixed(3) + ')');
        ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
    // The HUD is the live fight's furniture. Under the pause overlay it was the one bright thing on a
    // dimmed screen, floating above the panel as if the fight were still running; the panel already
    // repeats the wave and the score, so the HUD simply steps out while the game is paused.
    if (g.state !== 'title' && (g.state !== 'paused' || FM.SHOW_HUD_WHEN_PAUSED)) this.drawHUD(g);
    if (g.state === 'play' || g.state === 'dying') this.drawPauseButton(g);
    if (g.state === 'paused') this.drawPaused(g);
    if (g.state === 'play') this.drawLastOne(g, dt);
    // the wave banner belongs to a fight. On the death and victory panels it was still up, and its
    // pill ran through the panel's own line: two texts in one space, neither of them readable
    if (g.state === 'play' || g.state === 'paused' || g.state === 'dying' || g.state === 'title') this.drawBanner(g);
    if (g.state === 'dying') {
      const k = clamp(1 - g.dyingT / 1.15, 0, 1);
      ctx.save();
      const vg = ctx.createRadialGradient(W / 2, H * 0.52, 60, W / 2, H * 0.52, W * 0.78);
      vg.addColorStop(0, 'rgba(60,6,10,' + (0.10 * k).toFixed(3) + ')');
      vg.addColorStop(1, 'rgba(26,2,4,' + (0.78 * k).toFixed(3) + ')');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (g.state === 'title') this.drawTitle(g);
    else if (g.state === 'upgrade') this.drawUpgrade(g);
    else if (g.state === 'gameover') this.drawGameOver(g);
    else if (g.state === 'victory') this.drawVictory(g);
    if (g.state === 'play') this.drawControls(g);
    // on top of the controls: the ring is around the stick, and the stick's own pad would paint
    // over its lower half if this went first
    if (g.state !== 'title') { this.drawDodgeHint(g); this.drawTrayHint(g); this.drawSecondHint(g); }
    ctx.restore();
  };

  FM.Renderer = Renderer;
  FM.paintBackdrop = paintBackdrop;
  global.FM = FM;
})(typeof window !== 'undefined' ? window : globalThis);
