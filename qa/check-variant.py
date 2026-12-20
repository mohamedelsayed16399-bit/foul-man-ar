"""Four men around the player were the same man copied four times.

The fix is a per-spawn shirt pair, chosen from a counter (not the rng, so the fight maths does not
move). A colour that only exists in a variable is not a change the player sees, so this measures the
pixels: one thug is drawn on an empty street, the pixels that the body actually changed are collected,
and four spawns have to land on four different bodies.

    python3 check-variant.py            exit 0 = four spawns, four different bodies
    python3 check-variant.py --control  positive control: every spawn is handed variant 0 (the fix
                                        removed), and the four bodies must then be identical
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
  function put(s){ var o=document.getElementById('varout'); if(!o){o=document.createElement('div');o.id='varout';document.body.appendChild(o);} o.textContent=s; }
  function go(){
    try{
      var F=window.__fm, g=F.g, R=F.R;
      var ctl = new URLSearchParams(location.search).get('control')==='1';
      g.start(); g.state = 'play';
      // the page only exposes {g, R, input}: take a real spawned thug as the template
      var tpl = null;
      for (var f2 = 0; f2 < 400 && !tpl; f2++){
        g.step(1/60);
        for (var q = 0; q < g.enemies.length; q++) if (g.enemies[q].type === 'thug') { tpl = g.enemies[q]; break; }
      }
      if (!tpl) { put('ERR no thug in wave 1'); return; }
      var seedObj = JSON.parse(JSON.stringify(tpl));
      g.enemies.length = 0;
      g.player.x = -400;
      var cv = R.canvas, cx = R.ctx, cw = cv.width, ch = cv.height;
      R.render(g, 0);
      var base = cx.getImageData(0, 0, cw, ch).data;
      var out = [];
      for (var i = 0; i < 4; i++){
        var en = JSON.parse(JSON.stringify(seedObj));
        en.x = 180; en.z = 0.4; en.face = 1; en.state = 'chase'; en.t = 0;
        en.variant = ctl ? 0 : (i % 4);
        g.enemies.length = 0; g.enemies.push(en);
        R.render(g, 0);
        var cur = cx.getImageData(0, 0, cw, ch).data;
        var hist = {}, n = 0, hh = 2166136261;
        for (var p = 0; p < cur.length; p += 4){
          var d = Math.abs(cur[p]-base[p]) + Math.abs(cur[p+1]-base[p+1]) + Math.abs(cur[p+2]-base[p+2]);
          if (d > 24){
            n++;
            hh ^= cur[p];   hh = (hh * 16777619) >>> 0;
            hh ^= cur[p+1]; hh = (hh * 16777619) >>> 0;
            hh ^= cur[p+2]; hh = (hh * 16777619) >>> 0;
            var k = cur[p] + ',' + cur[p+1] + ',' + cur[p+2];
            hist[k] = (hist[k] || 0) + 1;
          }
        }
        var top = Object.keys(hist).sort(function(a,b){ return hist[b]-hist[a]; }).slice(0,4)
                    .map(function(k){ return k + ':' + hist[k]; });
        out.push({ body: hh.toString(16), px: n, top: top });
      }
      put(JSON.stringify(out));
    }catch(e){ put('ERR ' + e.message); }
  }
  (function wait(n){ if (window.__fm && window.__fm.R) { go(); return; } if (n > 60){ put('ERR no engine'); return; } setTimeout(function(){ wait(n+1); }, 100); })(0);
})();
</script>
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    i = html.index('<head>') + len('<head>')
    tmp = tempfile.mkdtemp(prefix='varpage')
    page = os.path.join(tmp, 'variant.html')
    open(page, 'w', encoding='utf-8').write(html[:i] + PROBE + html[i:])
    out = None
    for _ in range(3):
        profile = tempfile.mkdtemp(prefix='varchk')
        cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
               '--window-size=360,800', '--user-data-dir=' + profile,
               '--virtual-time-budget=9000', '--dump-dom',
               'file://%s?control=%d' % (page, 1 if a.control else 0)]
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=90).stdout
        if re.search(r'<div id="varout">', out):
            break
    m = re.search(r'<div id="varout">(.*?)</div>', out or '', re.S)
    if not m:
        print('no variant output')
        return 1
    rows = json.loads(m.group(1))
    bodies = [r['body'] for r in rows]
    uniq = len(set(bodies))
    for n, r in enumerate(rows):
        print('spawn %d: body %s, %5d px changed, most common %s' % (n, r['body'], r['px'], ' | '.join(r['top'][:3])))
    print('distinct bodies: %d of 4' % uniq)
    if a.control:
        if uniq != 1:
            print('VARIANT CONTROL DID NOT FAIL: with every spawn on variant 0 the bodies still differed')
            return 1
        print('VARIANT CONTROL OK (fix removed -> four identical men, and the check sees it)')
        return 0
    if uniq < 4:
        print('VARIANT FAIL: two spawns draw the same body')
        return 1
    print('VARIANT OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
