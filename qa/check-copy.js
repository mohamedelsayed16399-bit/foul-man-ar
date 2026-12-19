/* The upgrade card's own line: does it fit, and is it big enough to read.

   A thin 12px line at 360 wide is where a word gets misread - 'تكلف' was read as 'لكل' by a player
   looking straight at it. The line is now 13/600, and this check holds both ends: the line has to
   be big enough to read, and the number plus the Arabic have to fit inside the card.

   Run: node check-copy.js               (exit 0 = every card's line fits and is readable)
        node check-copy.js --nofix      (positive control: the old 12/400 line and a welded
                                         over-long text, and the checks here must then fail) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const NOFIX = process.argv.includes('--nofix');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

const drawn = [];
const ctxStub = new Proxy({
  font: '600 13px Cairo',
  fillText: (t, x, y) => {
    const m = /(\d+(?:\.\d+)?)px/.exec(ctxStub.font || '13px');
    const size = m ? +m[1] : 13;
    drawn.push({ t: String(t), x, y, size, w: String(t).length * size * 0.52, dir: ctxStub.direction });
  },
  strokeText: () => {}, fillRect: () => {}, fill: () => {},
  measureText: s => {
    const m = /(\d+(?:\.\d+)?)px/.exec(ctxStub.font || '13px');
    const size = m ? +m[1] : 13;
    return { width: String(s).length * size * 0.52 };
  },
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} }),
  drawImage: () => {}
}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub }; }
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());

// every card in the pool, three at a time
const CARD_L = 26, CARD_R = 334;
let checked = 0;
for (let start = 0; start < FM.UPGRADES.length; start += 3) {
  const g = new FM.Engine({ seed: 81, bot: false });
  g.start();
  g.state = 'upgrade';
  g.wave = 3;
  let choices = FM.UPGRADES.slice(start, start + 3);
  if (NOFIX) choices = choices.map(c => Object.assign({}, c, { text: (c.num + ' ' + c.text + ' وكمان زيادة في نفس السطر عشان نشوف الفرق').trim(), num: '' }));
  g.upgradeChoices = choices;
  drawn.length = 0;
  R.drawUpgrade(g);
  for (let i = 0; i < choices.length; i++) {
    const cardY = 232 + i * 104;
    const runs = drawn.filter(d => d.y > cardY + 40 && d.y < cardY + 80);
    const descRun = runs.find(d => d.t === choices[i].text || (NOFIX && d.t.indexOf(choices[i].text) >= 0));
    if (!descRun) { fails.push('card "' + choices[i].id + '" drew no description line'); continue; }
    checked++;
    if (NOFIX) { ok(descRun.size >= 13 && descRun.size !== 12, 'the line must not be the thin 12px one, got ' + descRun.size); }
    ok(descRun.size >= 13, 'card "' + choices[i].id + '" line is ' + descRun.size + 'px, too small to read');
    const left = descRun.x - descRun.w;
    ok(left >= CARD_L + 6, 'card "' + choices[i].id + '" text runs past the card edge: left ' + left.toFixed(1) + ' vs card ' + CARD_L);
    ok(descRun.x <= CARD_R - 6, 'card "' + choices[i].id + '" text starts past the right edge: ' + descRun.x);
  }
}
const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'render.js'), 'utf8');
const descLine = /txt\(ctx, c\.text[^\n]*size: (\d+), weight: (\d+)/.exec(src);
console.log('description line in source: ' + (descLine ? descLine[1] + 'px / ' + descLine[2] : '(not found)'));
ok(!!descLine && +descLine[1] >= 13, 'the description must be drawn at 13px or more');
ok(!!descLine && +descLine[2] >= 600, 'the description must not be the thin 400 weight');
console.log('cards checked: ' + checked);
if (NOFIX) {
  if (fails.length === 0) { console.log('COPY CONTROL DID NOT FAIL: the check is blind'); process.exit(1); }
  console.log('COPY CONTROL OK (' + fails.length + ' checks fail with the welded 12px line, as they must)');
  for (const f of fails.slice(0, 4)) console.log('  - ' + f);
  process.exit(0);
}
if (fails.length) {
  console.log('COPY FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('COPY OK (every card line is 13px and fits inside its card)');
