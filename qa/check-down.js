/* The fallen body.
   A fighter on the floor has to read as a body at 360 px, not as a head next to a shoe. That is a
   property of the ink the drawing lays down, so this measures the ink: one downed fighter is drawn
   into a recording context, every fill and stroke is rasterised into a pixel grid, and the shape is
   measured - bounding box aspect, and the ink each slice along the body's length carries.

   The numbers come from the drawing itself (the transform stack it used), never from a list of
   constants, so the check follows the drawing when the drawing moves.

   Run: node check-down.js            (exit 0 = the body reads as a body)
        node check-down.js --control (the capsule is removed; this MUST fail) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const CONTROL = process.argv.includes('--control');
if (CONTROL) FM.SKIP_FALLEN = true;   // the assembled body: the check must fail on it

/* ---------- a 2d context that records geometry instead of painting ------------------------- */
function makeRec() {
  const prims = [];            // {poly:[[x,y]...], m:[a,b,c,d,e,f], kind:'fill'|'stroke', lw}
  const stack = [];
  let m = [1, 0, 0, 1, 0, 0];
  let lw = 1, alpha = 1;
  let path = [], cur = null;
  const mul = (a, b) => [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]
  ];
  const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const push = (kind) => { if (path.length > 1) prims.push({ poly: path.slice(), m: m.slice(), kind, lw }); };

  const api = {
    prims,
    save() { stack.push([m.slice(), lw, alpha]); },
    restore() { const s = stack.pop(); if (s) { m = s[0]; lw = s[1]; alpha = s[2]; } },
    translate(x, y) { m = mul(m, [1, 0, 0, 1, x, y]); },
    scale(x, y) { m = mul(m, [x, 0, 0, y, 0, 0]); },
    rotate(a) { m = mul(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    setTransform() {}, resetTransform() {},
    beginPath() { path = []; cur = null; },
    closePath() { if (path.length) path.push(path[0].slice()); },
    moveTo(x, y) { cur = [x, y]; path.push([x, y]); },
    lineTo(x, y) { cur = [x, y]; path.push([x, y]); },
    quadraticCurveTo(cx, cy, x, y) {
      const p0 = cur || [x, y];
      for (let i = 1; i <= 6; i++) {
        const t = i / 6, u = 1 - t;
        path.push([u * u * p0[0] + 2 * u * t * cx + t * t * x, u * u * p0[1] + 2 * u * t * cy + t * t * y]);
      }
      cur = [x, y];
    },
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      const p0 = cur || [x, y];
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        path.push([
          u * u * u * p0[0] + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x,
          u * u * u * p0[1] + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y
        ]);
      }
      cur = [x, y];
    },
    arc(x, y, r, a0, a1) { api.ellipse(x, y, r, r, 0, a0, a1); },
    ellipse(x, y, rx, ry, rot, a0, a1) {
      const n = 24;
      for (let i = 0; i <= n; i++) {
        const a = a0 + (a1 - a0) * (i / n);
        const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
        path.push([x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot)]);
      }
      cur = path[path.length - 1];
    },
    rect(x, y, w, h) { api.moveTo(x, y); api.lineTo(x + w, y); api.lineTo(x + w, y + h); api.lineTo(x, y + h); api.closePath(); },
    fillRect(x, y, w, h) { api.beginPath(); api.rect(x, y, w, h); api.fill(); },
    strokeRect(x, y, w, h) { api.beginPath(); api.rect(x, y, w, h); api.stroke(); },
    fill() { push('fill'); },
    stroke() { push('stroke'); },
    fillText() {}, strokeText() {}, measureText: () => ({ width: 0 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    clip() {}, setLineDash() {}, getLineDash: () => [], clearRect() {},
    drawImage() {}, putImageData() {}, getImageData: () => ({ data: [] }), arcTo() {}
  };
  return new Proxy(api, {
    get(o, k) { return k in o ? o[k] : () => {}; },
    set(o, k, v) {
      if (k === 'lineWidth') lw = Number(v) || 1;      // a stroke's width is a property, not a call:
      o[k] = v;                                        // miss it and every stroke rasterises 1 px thin
      return true;
    }
  });
}
const rec = makeRec();

function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => rec }; }
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());

/* ---------- rasterise what was recorded ---------------------------------------------------- */
const W = 360, H = 800;
function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return null;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c;
  }
  return c;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return Math.hypot(qx, qy);
}
function raster(prims) {
  const ink = new Uint8Array(W * H);
  for (const p of prims) {
    const dev = p.poly.map(([x, y]) => [p.m[0] * x + p.m[2] * y + p.m[4], p.m[1] * x + p.m[3] * y + p.m[5]]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of dev) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = p.kind === 'stroke' ? p.lw + 2 : 2;
    const inv = invert(p.m);
    for (let y = Math.max(0, Math.floor(y0 - pad)); y <= Math.min(H - 1, Math.ceil(y1 + pad)); y++) {
      for (let x = Math.max(0, Math.floor(x0 - pad)); x <= Math.min(W - 1, Math.ceil(x1 + pad)); x++) {
        const px = x + 0.5, py = y + 0.5;
        let hit = false;
        if (p.kind === 'fill') {
          const lx = inv[0] * px + inv[2] * py + inv[4], ly = inv[1] * px + inv[3] * py + inv[5];
          hit = inside(p.poly, lx, ly);
        } else {
          for (let i = 1; i < p.poly.length && !hit; i++) {
            if (segDist(px, py, dev[i - 1][0], dev[i - 1][1], dev[i][0], dev[i][1]) <= p.lw * 0.5) hit = true;
          }
        }
        if (hit) ink[y * W + x] = 1;
      }
    }
  }
  return ink;
}
function measure(ink) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink[y * W + x]) {
    n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!n) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const slices = [], gaps = [];
  for (let i = 0; i < 10; i++) {
    const sx0 = x0 + Math.floor(w * i / 10), sx1 = x0 + Math.floor(w * (i + 1) / 10) - 1;
    // count the ink, do not measure its extent: a slice that holds a shoe at the top and a head at
    // the bottom has a big extent and almost nothing in between, which is exactly the defect this
    // check exists to catch. Also record the largest empty run inside the slice.
    let cnt = 0, top = Infinity, bot = -Infinity, gap = 0, run = 0;
    for (let x = sx0; x <= sx1; x++) for (let y = y0; y <= y1; y++) {
      if (ink[y * W + x]) { cnt++; if (y < top) top = y; if (y > bot) bot = y; }
    }
    for (let y = top; y <= bot; y++) {
      let any = false;
      for (let x = sx0; x <= sx1; x++) if (ink[y * W + x]) { any = true; break; }
      if (any) run = 0; else { run++; if (run > gap) gap = run; }
    }
    slices.push(cnt);
    gaps.push(top <= bot ? gap : 0);
  }
  return { x0, y0, w, h, ratio: w / h, slices, gaps, ink: n };
}

/* ---------- draw one downed fighter and measure -------------------------------------------- */
function downed(type, z) {
  const g = new FM.Engine({ seed: 7, bot: false });
  g.start(); g.state = 'play';
  for (let i = 0; i < 240 && !g.enemies.length; i++) g.step(1 / 60);
  const e = g.enemies[0] || null;
  if (!e) return null;
  e.type = type; e.def = FM.ENEMY[type]; e.x = 180; e.z = z; e.face = 1;
  e.state = 'down'; e.t = 0; e.token = false; e.dead = false; e.dying = 0; e.flash = 0;
  rec.prims.length = 0;
  FM.SKIP_SHADOW = true;      // the body's shape is what is being measured, not its shadow
  FM.drawHuman(rec, e, 0);
  FM.SKIP_SHADOW = false;
  return measure(raster(rec.prims));
}

if (process.argv.includes('--ascii')) {
  const g = new FM.Engine({ seed: 7, bot: false }); g.start(); g.state='play';
  for (let i = 0; i < 240 && !g.enemies.length; i++) g.step(1/60);
  const e = g.enemies[0]; e.type='thug'; e.def=FM.ENEMY.thug; e.x=180; e.z=0.30; e.face=1;
  e.state='down'; e.t=0; e.token=false; e.dead=false; e.dying=0; e.flash=0;
  rec.prims.length = 0; FM.SKIP_SHADOW = true; FM.drawHuman(rec, e, 0); FM.SKIP_SHADOW = false;
  const ink = raster(rec.prims), m = measure(ink);
  const cols = 60, rows = 24;
  let out = '';
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const x = m.x0 + Math.floor((c / cols) * m.w), y = m.y0 + Math.floor((r / rows) * m.h);
      line += ink[y * W + x] ? '#' : '.';
    }
    out += line + '\n';
  }
  console.log('box ' + m.w + 'x' + m.h + ' at ' + m.x0 + ',' + m.y0);
  console.log(out);
  process.exit(0);
}
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

// DBG: dump the primitives whose device extent is far outside the body, to find the extra ink
if (process.argv.includes('--dbg')) {
  const g = new FM.Engine({ seed: 7, bot: false }); g.start(); g.state='play';
  for (let i = 0; i < 240 && !g.enemies.length; i++) g.step(1/60);
  const e = g.enemies[0]; e.type='thug'; e.def=FM.ENEMY.thug; e.x=180; e.z=0.30; e.face=1;
  e.state='down'; e.t=0; e.token=false; e.dead=false; e.dying=0; e.flash=0;
  rec.prims.length = 0; FM.drawHuman(rec, e, 0);
  const rows = rec.prims.map((p, i) => {
    const dev = p.poly.map(([x, y]) => [p.m[0]*x + p.m[2]*y + p.m[4], p.m[1]*x + p.m[3]*y + p.m[5]]);
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for (const [x,y] of dev){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
    return { i, kind:p.kind, lw:p.lw, w:Math.round(x1-x0), h:Math.round(y1-y0), x0:Math.round(x0), y0:Math.round(y0), n:p.poly.length };
  }).sort((a,b)=> (b.w*b.h) - (a.w*a.h));
  console.log('prims', rec.prims.length);
  console.log(JSON.stringify(rows.slice(0,8)));
  process.exit(0);
}
const d = downed('thug', 0.30);
if (!d) { console.log('FAIL: could not build a downed fighter'); process.exit(1); }
console.log('downed thug, z=0.30: box ' + d.w + ' x ' + d.h + ' px, aspect ' + d.ratio.toFixed(2) + ':1, ink ' + d.ink + ' px');
console.log('ink count per slice along the body: ' + d.slices.join(' '));
console.log('largest empty run inside each slice: ' + d.gaps.join(' '));

// the shape is what reads, so the acceptance is the ratio and the slices, which do not depend on the
// depth the man fell at. Absolute pixels do: a standing fighter is about 100 px tall on a 360 wide
// screen, so a body lying flat is about 110-125 px long at that same depth. 34 px would be a third of
// the fighter's own height, which is a different drawing, not a flatter one.
// and the length in the fighter's own units, so the answer does not depend on the depth he fell at:
// a body on the ground is about three heads long, and the head is drawn at the fallen size
const sAt = FM.depthScale(0.30) * (FM.ENEMY.thug.h / 100);
const localLen = d.w / sAt;
console.log('length in the fighter\'s own units: ' + localLen.toFixed(1) + ' (head is 17)');
ok(localLen >= 44 && localLen <= 62, 'a fallen body is about three heads long, got ' + localLen.toFixed(1) + ' units for a 17-unit head');
ok(d.ratio >= 2.3 && d.ratio <= 3.0, 'the box must read as a body lying down, length:height near 2.6:1, got ' + d.ratio.toFixed(2) + ':1');
const thin = d.slices.filter(s => s < 8).length;
ok(thin === 0, 'every slice along the body must carry at least 8 px of ink, ' + thin + ' slice(s) carry less: ' + d.slices.join(' '));
const holed = d.gaps.filter(g => g > 2).length;
ok(holed === 0, 'the body must be continuous: ' + holed + ' slice(s) have a gap of more than 2 px inside them: ' + d.gaps.join(' '));

/* the transition, not just the settled pose: the fall and the get-up, sampled frame by frame */
function poseAt(kind, v) {
  const g = new FM.Engine({ seed: 7, bot: false });
  g.start(); g.state = 'play';
  for (let i = 0; i < 240 && !g.enemies.length; i++) g.step(1 / 60);
  const e = g.enemies[0];
  e.type = 'thug'; e.def = FM.ENEMY.thug; e.x = 180; e.z = 0.30; e.face = 1;
  e.dead = false; e.flash = 0; e.token = false; e.atk = null;
  if (kind === 'rise') { e.state = 'down'; e.t = v; e.dying = 0; }
  else { e.state = 'dying'; e.dying = v; e.t = 0; }
  rec.prims.length = 0; FM.SKIP_SHADOW = true; FM.drawHuman(rec, e, 0); FM.SKIP_SHADOW = false;
  return measure(raster(rec.prims));
}
for (let t = 0.30; t <= 0.601; t += 0.05) {
  const p = poseAt('rise', t);
  if (!p) { fails.push('getting up at t=' + t.toFixed(2) + ': nothing drawn'); continue; }
  const hole = Math.max.apply(null, p.gaps), thin = Math.min.apply(null, p.slices);
  console.log('get-up t=' + t.toFixed(2) + ': box ' + p.w + 'x' + p.h + ', aspect ' + p.ratio.toFixed(2) + ', thinnest slice ' + thin + ', biggest hole ' + hole);
  ok(hole <= 2, 'get-up at t=' + t.toFixed(2) + ': a gap of ' + hole + ' px inside the body');
  ok(thin >= 8, 'get-up at t=' + t.toFixed(2) + ': a slice with only ' + thin + ' px of ink');
}
for (let k = 0.1; k <= 0.401; k += 0.1) {
  const p = poseAt('fall', k);
  if (!p) { fails.push('falling at k=' + k.toFixed(2) + ': nothing drawn'); continue; }
  const hole = Math.max.apply(null, p.gaps), thin = Math.min.apply(null, p.slices);
  console.log('fall k=' + k.toFixed(2) + ': box ' + p.w + 'x' + p.h + ', aspect ' + p.ratio.toFixed(2) + ', thinnest slice ' + thin + ', biggest hole ' + hole);
  ok(hole <= 2, 'fall at k=' + k.toFixed(2) + ': a gap of ' + hole + ' px inside the body');
  ok(thin >= 8, 'fall at k=' + k.toFixed(2) + ': a slice with only ' + thin + ' px of ink');
}

if (fails.length) {
  console.log((CONTROL ? 'CONTROL ' : '') + 'DOWNED FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log((CONTROL ? 'CONTROL ' : '') + 'DOWNED OK');
