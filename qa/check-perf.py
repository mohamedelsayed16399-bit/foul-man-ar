"""What a frame costs on the phone it was built for.

The game is 360x800 CSS on a phone and the renderer caps the backing store at dpr 2, so one frame
paints 720x1600 pixels. At 60 fps there are 16.7 ms for the step and the draw together. This
measures the draw on its own, in the browser, at that exact geometry.

Two things about the instrument, both learned the hard way. It runs without `--virtual-time-budget`:
under virtual time `performance.now()` only moves when a timer fires, so every synchronous render
measured 0.00 ms and the first version of this check passed while measuring nothing. And it runs
synchronously at the end of <body>, where `window.__fm` already exists, so the dump happens after
the work instead of before it.

The control is the same page, the same fight and the same drawing code at twice the CSS size: four
times the pixels. A stopwatch that reports the same number there is not looking at the canvas.

    python3 check-perf.py          exit 0 = median draw inside budget, and the control costs more
"""
import argparse, os, re, subprocess, sys, tempfile

DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')

INJ = r'''
<script>
(function () {
  var CW = %(cw)d, CH = %(ch)d, DPR = %(dpr)d;
  try {
    var g = window.__fm.g, R = window.__fm.R;
    // the geometry is set explicitly: headless opens whatever window it likes, and a frame measured
    // on the wrong canvas is a frame measured on the wrong game
    R.cssW = CW; R.cssH = CH; R.dpr = DPR;
    R.canvas.width = CW * DPR; R.canvas.height = CH * DPR;
    R.scale = Math.min(CW / 360, CH / 800);
    R.ox = (CW - 360 * R.scale) / 2; R.oy = (CH - 800 * R.scale) / 2;
    R.titleCache = null;
    g.start(); g.state = 'play';
    // twelve seconds of a real fight, so the measured frame has enemies, particles and text on it
    for (var i = 0; i < 60 * 12; i++) {
      g.script.punch = 1;
      g.script.steer = Math.sin(i / 40);
      g.step(1 / 60);
      if (g.state === 'upgrade') g.chooseUpgrade(0);
      if (g.state === 'gameover' || g.state === 'victory') break;
    }
    R.render(g, 1 / 60);   // one warm frame: the first draw compiles and is not what we measure
    var t = [];
    for (var k = 0; k < 300; k++) {
      var a = performance.now();
      R.render(g, 1 / 60);
      R.ctx.getImageData(0, 0, 1, 1);   // forces the raster; without it canvas2d only records commands
      t.push(performance.now() - a);
    }
    t.sort(function (x, y) { return x - y; });
    var live = g.enemies.filter(function (e) { return !e.dead; }).length;
    document.title = 'PERF med=' + t[150].toFixed(2) + ' p95=' + t[285].toFixed(2) + ' max=' + t[299].toFixed(2) +
      ' canvas=' + R.canvas.width + 'x' + R.canvas.height + ' wave=' + g.wave + ' live=' + live + ' state=' + g.state;
  } catch (e) {
    document.title = 'ERR ' + e.message;
  }
})();
</script>
'''


def measure(html, cw, ch, dpr, timeout=90):
    tmp = tempfile.mkdtemp(prefix='perfpage')
    page = os.path.join(tmp, 'perf.html')
    with open(page, 'w', encoding='utf-8') as fh:
        fh.write(html + (INJ % {'cw': cw, 'ch': ch, 'dpr': dpr}))
    profile = tempfile.mkdtemp(prefix='perfchk')
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--window-size=%d,%d' % (cw, ch), '--force-device-scale-factor=%d' % dpr,
           '--user-data-dir=' + profile, '--dump-dom', 'file://%s' % page]
    dom = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    m = re.search(r'PERF med=([0-9.]+) p95=([0-9.]+) max=([0-9.]+) canvas=(\d+x\d+) wave=(\d+) live=(\d+) state=(\w+)', dom)
    if not m:
        e = re.search(r'ERR ([^<]*)', dom)
        raise RuntimeError('no PERF line' + (': ' + e.group(1) if e else ''))
    return {'med': float(m.group(1)), 'p95': float(m.group(2)), 'max': float(m.group(3)),
            'canvas': m.group(4), 'wave': int(m.group(5)), 'live': int(m.group(6)), 'state': m.group(7)}


def main():
    ap = argparse.ArgumentParser()
    # the budget is the frame itself: 16.7 ms for step plus draw at 60 fps. Measured on this box the
    # median sits at 11-13 ms, so the ceiling has room for a slow machine and still catches a draw
    # that doubles. p95 gets the same slack (20 ms) because a single scheduling hiccup on a shared
    # box should not fail a build.
    ap.add_argument('--budget', type=float, default=16.7, help='median draw+raster budget in ms')
    a = ap.parse_args()

    html = open(DIST, encoding='utf-8').read()
    # A wall-clock measurement on a shared machine is not a fact about the game until it repeats:
    # under load this check went red in a full gate run and green on its own twenty seconds later,
    # with the build untouched. One over-budget sample is a busy machine; two in a row is a
    # regression. The retry is a second measurement of the same build, never a smaller budget.
    base = measure(html, 360, 800, 2)
    if base['med'] > a.budget or base['p95'] > 20.0:
        print('first sample over budget (median %.2f ms, p95 %.2f ms) - the machine may be busy, '
              'measuring again on the same build' % (base['med'], base['p95']))
        base = measure(html, 360, 800, 2)
    ctl = measure(html, 720, 1600, 2)

    print('phone   %s px, wave %d, %d alive, state %s' % (base['canvas'], base['wave'], base['live'], base['state']))
    print('draw    median %.2f ms, p95 %.2f ms, worst %.2f ms (16.7 ms for step + draw)' % (base['med'], base['p95'], base['max']))
    print('note    software raster (--disable-gpu): a ceiling on cost, not a phone frame time')
    print('control %s px (4x the pixels): median %.2f ms, p95 %.2f ms' % (ctl['canvas'], ctl['med'], ctl['p95']))

    fails = []
    if base['state'] != 'play' or base['live'] == 0:
        fails.append('the measured frame was not a fight (state %s, %d alive)' % (base['state'], base['live']))
    if base['med'] > a.budget:
        fails.append('median draw %.2f ms is over the %.1f ms budget' % (base['med'], a.budget))
    if base['p95'] > 20.0:
        fails.append('p95 draw %.2f ms is over 20 ms' % base['p95'])
    if ctl['med'] < base['med'] * 2:
        fails.append('the control (4x the pixels) drew in %.2f ms against %.2f - the stopwatch is not seeing the canvas' % (ctl['med'], base['med']))
    if fails:
        print('PERF FAIL')
        for f in fails:
            print('  - ' + f)
        return 1
    print('PERF OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
