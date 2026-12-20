"""Does the game need the network at all?

The promise on the title screen is "بيشتغل من غير نت" - it works with no internet. That promise is
either structural (one file, nothing external) or it is a lie that shows up the first time somebody
opens it on a metro with no signal. This reads the shipped bytes and fails on any external
reference, then boots the page with the network switched off and checks a frame is drawn.

    python3 check-offline.py            exit 0 = no external reference, and it boots with no network
    python3 check-offline.py --control  positive control: an external font is injected and it must fail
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
  function put(s){ var o=document.getElementById('offout'); if(!o){o=document.createElement('div');o.id='offout';document.body.appendChild(o);} o.textContent=s; }
  setTimeout(function(){
    try{
      var F=window.__fm;
      if(!F){ put('ERR no engine'); return; }
      var g=F.g, R=F.R;
      g.start(); g.state='play';
      for(var i=0;i<120;i++) g.step(1/60);
      R.render(g,1/60);
      var px=R.ctx.getImageData(0,0,1,1).data;
      put(JSON.stringify({build:window.BUILD, wave:g.wave, alive:g.enemies.filter(function(e){return !e.dead;}).length, drew:px[3]>0}));
    }catch(e){ put('ERR '+e.message); }
  }, 1200);
})();
</script>
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    fails = []

    if a.control:
        # an external font, the exact thing this check exists to keep out
        html = html.replace('<head>', '<head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo">', 1)

    # 1. any absolute URL in the file is a thing that has to load from somewhere
    urls = re.findall(r'https?://[^\s"\'<>)]+', html)
    urls = [u for u in urls if 'www.w3.org' not in u]   # svg/xml namespaces are names, not requests
    print('external references: %d' % len(urls))
    for u in sorted(set(urls))[:6]:
        print('  x ' + u)
    if urls:
        fails.append('%d external reference(s) in the shipped file' % len(urls))

    # 2. it has to boot and draw with nothing to fetch
    i = html.index('<head>') + len('<head>')
    tmp = tempfile.mkdtemp(prefix='offpage')
    page = os.path.join(tmp, 'off.html')
    open(page, 'w', encoding='utf-8').write(html[:i] + PROBE + html[i:])
    profile = tempfile.mkdtemp(prefix='offchk')
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--window-size=360,800', '--user-data-dir=' + profile,
           '--virtual-time-budget=9000', '--dump-dom', 'file://%s' % page]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=90).stdout
    m = re.search(r'<div id="offout">(.*?)</div>', out, re.S)
    if not m:
        print('no probe output')
        return 1
    import json
    r = json.loads(m.group(1))
    print('booted offline: build %s, wave %d, %d alive, drew a frame: %s' % (r['build'], r['wave'], r['alive'], r['drew']))
    if not r['drew']:
        fails.append('the page booted but drew nothing')

    if a.control:
        if not fails:
            print('OFFLINE CONTROL DID NOT FAIL: the check cannot see an external reference')
            return 1
        print('OFFLINE CONTROL OK (%d problems with the external font injected)' % len(fails))
        return 0
    if fails:
        print('OFFLINE FAIL')
        for f in fails:
            print('  - ' + f)
        return 1
    print('OFFLINE OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
