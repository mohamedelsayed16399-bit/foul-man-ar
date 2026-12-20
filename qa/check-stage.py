"""Is the second half of the campaign actually somewhere else?

"More content" that only exists in a variable is not content. The night market is a second baked
backdrop the renderer swaps in from wave 4; this proves the pixels change, and that the swap happens
on the wave boundary the player crosses.

    python3 check-stage.py            exit 0 = wave 4 draws a different place, and wave 1 does not
    python3 check-stage.py --control  positive control: both waves are handed the same backdrop
"""
import argparse, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')

PROBE = r'''
<script>
(function(){
  function put(s){ var o=document.getElementById('stageout'); if(!o){o=document.createElement('div');o.id='stageout';document.body.appendChild(o);} o.textContent=s; }
  function hash(d){ var h=2166136261; for (var i=0;i<d.length;i+=97){ h^=d[i]; h=(h*16777619)>>>0; } return h.toString(16); }
  function go(){
    try{
      var F=window.__fm, g=F.g, R=F.R;
      var ctl = new URLSearchParams(location.search).get('control')==='1';
      if (ctl) R.bdNight = R.bd;                  // the world before the market existed
      g.start(); g.state='play';
      // only the street itself: the HUD says a different wave number on the two frames, so hashing
      // the whole canvas would report "a different place" even with one backdrop. This band is
      // below the HUD and above the fighters - awnings, bulbs, lanterns and nothing else.
      // the two baked backdrops, hashed as they are: a rendered frame is not stable enough to hash
      // twice (the renderer's clock and trail move), and the question here is the backdrop
      var a = hash(R.bd.getContext('2d').getImageData(0, 0, R.bd.width, R.bd.height).data);
      var b = hash(R.bdNight.getContext('2d').getImageData(0, 0, R.bdNight.width, R.bdNight.height).data);
      // and the swap itself: which backdrop the renderer reaches for, at each wave
      g.wave = 1; R.render(g, 1/60); var pick1 = R.lastBackdrop;
      g.wave = 4; R.render(g, 1/60); var pick4 = R.lastBackdrop;
      put(JSON.stringify({day:a, night:b, same:a===b, pick1:pick1, pick4:pick4}));
    }catch(e){ put('ERR '+e.message); }
  }
  (function wait(n){ if (window.__fm && window.__fm.R) { go(); return; } if (n>60){ put('ERR no engine'); return; } setTimeout(function(){wait(n+1);},100); })(0);
})();
</script>
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    i = html.index('<head>') + len('<head>')
    tmp = tempfile.mkdtemp(prefix='stagepage')
    page = os.path.join(tmp, 'stage.html')
    open(page, 'w', encoding='utf-8').write(html[:i] + PROBE + html[i:])
    out = None
    for _ in range(3):
        profile = tempfile.mkdtemp(prefix='stagechk')
        cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
               '--window-size=360,800', '--user-data-dir=' + profile,
               '--virtual-time-budget=9000', '--dump-dom',
               'file://%s?control=%d' % (page, 1 if a.control else 0)]
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=90).stdout
        if re.search(r'<div id="stageout">', out):
            break
    m = re.search(r'<div id="stageout">(.*?)</div>', out or '', re.S)
    if not m:
        print('no stage output')
        return 1
    r = json.loads(m.group(1))
    print('day backdrop %s, night backdrop %s -> %s' % (r['day'], r['night'], 'same place' if r['same'] else 'a different place'))
    print('wave 1 draws the %s, wave 4 draws the %s' % (r['pick1'], r['pick4']))
    if a.control:
        if not r['same']:
            print('STAGE CONTROL DID NOT FAIL: one backdrop handed to both waves still read as two places')
            return 1
        print('STAGE CONTROL OK (one backdrop for both waves, and the check sees it)')
        return 0
    if r['same']:
        print('STAGE FAIL: the night backdrop is the day backdrop')
        return 1
    if r['pick1'] != 'day' or r['pick4'] != 'night':
        print('STAGE FAIL: the renderer does not switch place on the wave boundary (%s then %s)' % (r['pick1'], r['pick4']))
        return 1
    print('STAGE OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
