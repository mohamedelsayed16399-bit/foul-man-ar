#!/usr/bin/env python3
"""Browser-side determinism check: the same seed must draw the same frame, twice, in a real browser.

Why this exists. The camera shake used Math.random inside render(). A headless harness with no
renderer never called it, so the harness and the browser were measuring two different worlds, and
nothing said so. check-det.js catches that from the inside (it fails if anything on the drawing path
touches Math.random). This catches it from the outside: it runs the real page in the real browser
twice, hashes the canvas at a frozen frame, and requires the two hashes to match.

    python3 check-hash.py            # exit 0 = the browser reproduces itself, exit 1 = it does not
    python3 check-hash.py --control  # also re-run with the shake put back on Math.random and require
                                     # the hashes to differ, proving this check can fail

Needs google-chrome on PATH. Runs offline against dist/index.html.
"""
import argparse, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')

INJECT = """<script>
(function(){
  function put(s){ var o=document.createElement('div'); o.id='hashout'; o.textContent=s; document.body.appendChild(o); }
  function go(){
    try{
      var f=window.__fm;
      if(!f||!f.g||!f.R||!window.FM){ put('ERR notready'); setTimeout(go,100); return; }
      f.g.step=function(){};                       // the live game stops: this harness runs its own
      var E=new FM.Engine({seed:SEED,bot:false});
      E.endless=false; E.btns={punch:null,heavy:null,block:null}; E.joy=null; E.start();
      var acc=0;
      for(var i=0;i<STEPS;i++){
        if(E.state==='upgrade'){ E.chooseUpgrade(0); }
        acc+=1/60; if(acc>=0.35){acc=0;E.pressStart();}
        E.step(1/60); E.shake=6;                   // the shake is live for the whole run
      }
      var cv=document.querySelector('canvas');
      var RR=new FM.Renderer(cv);
      RR.render(E,0);                              // one frame, frozen clock
      var c2=cv.getContext('2d');
      var d=c2.getImageData(0,0,cv.width,cv.height).data;
      var h=2166136261;
      for(var k=0;k<d.length;k+=4){ h^=d[k]; h=Math.imul(h,16777619); h^=d[k+1]; h=Math.imul(h,16777619); h^=d[k+2]; h=Math.imul(h,16777619); }
      put('HASH '+(h>>>0).toString(16)+' T '+E.time.toFixed(3)+' SCORE '+E.score+' HP '+E.player.hp);
    }catch(e){ put('ERR '+e.message); }
  }
  setTimeout(go,600);
})();
</script>
"""


def build_page(html, seed, steps, path):
    inj = INJECT.replace('SEED', str(seed)).replace('STEPS', str(steps))
    i = html.index('<head>') + len('<head>')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(html[:i] + inj + html[i:])


def run_once(page, seed, timeout=45):
    profile = tempfile.mkdtemp(prefix='hashchk')
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--window-size=360,800', '--force-device-scale-factor=2',
           '--user-data-dir=' + profile, '--virtual-time-budget=8000', '--dump-dom',
           'file://%s?demo=1&seed=%d' % (page, seed)]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    m = re.search(r'HASH ([0-9a-f]+) T ([0-9.]+) SCORE (\d+) HP (-?\d+)', out)
    if not m:
        e = re.search(r'ERR ([^<]*)', out)
        raise RuntimeError('no hash from the page' + (': ' + e.group(1) if e else ''))
    return {'hash': m.group(1), 't': m.group(2), 'score': int(m.group(3)), 'hp': int(m.group(4))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--seed', type=int, default=26)
    ap.add_argument('--steps', type=int, default=900)
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()

    html = open(DIST, encoding='utf-8').read()
    tmp = tempfile.mkdtemp(prefix='hashpages')
    page = os.path.join(tmp, 'fixed.html')
    build_page(html, a.seed, a.steps, page)

    a1 = run_once(page, a.seed)
    a2 = run_once(page, a.seed)
    print('run 1:', json.dumps(a1))
    print('run 2:', json.dumps(a2))

    fails = []
    if a1['hash'] != a2['hash']:
        fails.append('the same seed drew two different frames in the browser (' + a1['hash'] + ' vs ' + a2['hash'] + ')')
    if (a1['t'], a1['score'], a1['hp']) != (a2['t'], a2['score'], a2['hp']):
        fails.append('the same seed produced different game state twice')

    if a.control:
        ctl = html.replace('(shakeNoise(g.time) - 0.5) * sh, (shakeNoise(g.time + 0.37) - 0.5) * sh',
                           '(Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh')
        if ctl == html:
            fails.append('the control could not be built: the shake line was not found')
        else:
            cpage = os.path.join(tmp, 'control.html')
            build_page(ctl, a.seed, a.steps, cpage)
            c1 = run_once(cpage, a.seed)
            c2 = run_once(cpage, a.seed)
            print('control 1:', json.dumps(c1))
            print('control 2:', json.dumps(c2))
            if c1['hash'] == c2['hash']:
                fails.append('with Math.random back in the shake the two runs still matched, so this check cannot see the defect')
            elif (c1['score'], c1['hp']) != (c2['score'], c2['hp']):
                fails.append('the control changed the game state, not just the picture: the test is not isolating the drawing')

    if fails:
        print('browser determinism: ' + str(len(fails)) + ' problem(s)')
        for f in fails:
            print('  - ' + f)
        return 1
    print('browser determinism: ok (seed %d draws one frame %s twice%s)' % (
        a.seed, a1['hash'],
        ', and the same check fails when the shake is put back on Math.random' if a.control else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main())
