"""What happens to the fight when the player leaves.

A call, a notification, a locked phone. The page hides, or the window loses focus while staying
visible. Before this check the fight simply kept running: no pause, no blur handler, and the player
came back to a body they never saw die.

    python3 check-blur.py            exit 0 = leaving pauses the fight and nothing moves while away
    python3 check-blur.py --control  positive control: the wiring is stripped out of the page and
                                     the check must fail
"""
import argparse, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')

PROBE = r'''
<script>
(function(){
  function put(s){ var o=document.getElementById('blurout'); if(!o){o=document.createElement('div');o.id='blurout';document.body.appendChild(o);} o.textContent=s; }
  function go(){
    try{
      var F=window.__fm, g=F.g;
      g.start(); g.state='play';
      for (var i=0;i<90;i++) g.step(1/60);          // a second and a half of real fight
      var t0=g.time, hp0=g.player.hp, wave0=g.wave;
      window.dispatchEvent(new Event('blur'));
      var paused = (g.state==='paused');
      // seven seconds of a phone call: the clock keeps running, the game must not
      for (var k=0;k<420;k++) g.step(1/60);
      var moved = +(g.time-t0).toFixed(3);
      var hurt = hp0 - g.player.hp;
      put(JSON.stringify({paused:paused, state:g.state, moved:moved, hurt:+hurt.toFixed(1), wave:g.wave, wave0:wave0}));
    }catch(e){ put('ERR '+e.message); }
  }
  setTimeout(go, 900);
})();
</script>
'''


def run(html, control):
    if control:
        # strip the wiring the fix added, and only that: the pause screen itself stays
        html = html.replace("window.addEventListener('blur', leaveGame);", "", 1)
        html = html.replace("if (document.hidden) g.pause();", "", 1)
    i = html.index('<head>') + len('<head>')
    tmp = tempfile.mkdtemp(prefix='blurpage')
    page = os.path.join(tmp, 'blur.html')
    open(page, 'w', encoding='utf-8').write(html[:i] + PROBE + html[i:])
    profile = tempfile.mkdtemp(prefix='blurchk')
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--window-size=360,800', '--user-data-dir=' + profile,
           '--virtual-time-budget=9000', '--dump-dom', 'file://%s' % page]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=90).stdout
    m = re.search(r'<div id="blurout">(.*?)</div>', out, re.S)
    if not m:
        e = re.search(r'ERR ([^<]*)', out)
        raise RuntimeError('no probe output' + (': ' + e.group(1) if e else ''))
    import json
    return json.loads(m.group(1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    r = run(html, a.control)
    print('after blur: state %s, game time moved %.3f s, hp lost %.1f, wave %d -> %d'
          % (r['state'], r['moved'], r['hurt'], r['wave0'], r['wave']))

    fails = []
    if not r['paused']:
        fails.append('losing focus must pause the fight, state stayed ' + r['state'])
    if r['moved'] > 0.01:
        fails.append('seven seconds away moved the game clock by %.2f s' % r['moved'])
    if r['hurt'] > 0:
        fails.append('the player lost %.1f hp while away' % r['hurt'])
    if r['wave'] != r['wave0']:
        fails.append('the wave advanced while away')

    if a.control:
        if not fails:
            print('BLUR CONTROL DID NOT FAIL: the probe cannot see the wiring')
            return 1
        print('BLUR CONTROL OK (%d checks fail without the wiring)' % len(fails))
        return 0
    if fails:
        print('BLUR FAIL')
        for f in fails:
            print('  - ' + f)
        return 1
    print('BLUR OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
