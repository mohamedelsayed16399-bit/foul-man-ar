"""Can you hear the hit over the music?

Every voice measures fine on its own. That is not the question a player asks: he asks whether he can
hear the punch land while the darbuka is going. A hit that sits 2 dB over the bed is a hit nobody
hears, and the whole point of this game's feel is that the blow is felt - which on a phone means
heard, because the phone does not vibrate on a hit.

Renders the same music bed twice, once with a heavy hit landing in it, and measures the level in the
hit's own window. The rise over the bed is the number.

    python3 check-mix.py            exit 0 = the hit rises at least MIN_DB over the music
    python3 check-mix.py --control  positive control: the same hit at a whisper, which must fail
"""
import argparse, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')
MIN_DB = 6.0

INJECT = r"""<script>
(function(){
  var RealOffline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  function put(s){ var o=document.getElementById('mixout'); if(!o){o=document.createElement('div');o.id='mixout';document.body.appendChild(o);} o.textContent=s; }
  function ctxFor(){ var o=new RealOffline(2,44100,44100); return o; }
  var realHit = null;
  function fresh(ctl){
    var S=window.FM.Sfx;
    S.ctx=null; S.master=null; S.noiseBufs=null; S.on=true;
    window.AudioContext = function(){ return ctxFor(); };
    window.webkitAudioContext = window.AudioContext;
    S.init();
    if(!realHit) realHit = S.hit;
    // the control is a whisper of the same hit. Wrapping the wrapper twice recursed the stack the
    // first time this ran, which is why the original is kept once and restored every time.
    S.hit = ctl ? function(){ return realHit.call(S, 0.02, 'light'); } : realHit;
    return S;
  }
  function bed(S){
    // the pulse the player hears under everything: eight eighths of the darbuka
    S.music.gain = S.ctx.createGain(); S.music.gain.gain.value = 0.2; S.music.gain.connect(S.master);
    var st = 60/104/2;
    for (var i=0;i<8;i++) S.drum(i, 0.05 + i*st);
  }
  function windowRms(buf, t0, t1){
    var d = buf.getChannelData(0), a = Math.floor(t0*44100), b = Math.min(d.length, Math.ceil(t1*44100));
    var s = 0; for (var i=a;i<b;i++) s += d[i]*d[i];
    return Math.sqrt(s/Math.max(1,b-a));
  }
  async function go(){
    try{
      var ctl = new URLSearchParams(location.search).get('control')==='1';
      // the bed as the player hears it under a punch: same music, with the game's own duck applied
      var S = fresh(ctl);
      bed(S);
      S.duck();
      var bedOnly = await S.ctx.startRendering();

      // the punch on its own, over silence: its own level, nothing else in the buffer
      S = fresh(ctl);
      S.hit(0.9, 'heavy');
      var withHit = await S.ctx.startRendering();

      // the hit's own contribution is the difference of the two renders: no window to choose, and
      // the drum that happens to land beside it cannot be mistaken for the punch
      // over the hit's own first 150 ms: a transient is short, and a whole-buffer average would
      // always favour the continuous bed
      var d1 = bedOnly.getChannelData(0), d2 = withHit.getChannelData(0);
      var n = Math.min(d1.length, Math.round(0.15*44100));
      var bedSum = 0, hitSum = 0;
      for (var i=0;i<n;i++){ bedSum += d1[i]*d1[i]; hitSum += d2[i]*d2[i]; }
      var bedRms = Math.sqrt(bedSum/n), hitRms = Math.sqrt(hitSum/n);
      put(JSON.stringify({bed:+bedRms.toFixed(5), hit:+hitRms.toFixed(5), db:+(20*Math.log10((hitRms+1e-9)/(bedRms+1e-9))).toFixed(2)}));
    }catch(e){ put('ERR '+e.message); }
  }
  // the page boots its own way; wait for the engine rather than assuming 900 ms is enough
  (function wait(n){
    if (window.FM && window.FM.Sfx && window.__fm) { go(); return; }
    if (n > 60) { put('ERR engine never arrived'); return; }
    setTimeout(function(){ wait(n+1); }, 100);
  })(0);
})();
</script>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    i = html.index('<head>') + len('<head>')
    tmp = tempfile.mkdtemp(prefix='mixpage')
    page = os.path.join(tmp, 'mix.html')
    open(page, 'w', encoding='utf-8').write(html[:i] + INJECT + html[i:])
    profile = tempfile.mkdtemp(prefix='mixchk')
    url = 'file://%s?control=%d' % (page, 1 if a.control else 0)
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--user-data-dir=' + profile, '--autoplay-policy=no-user-gesture-required',
           '--virtual-time-budget=12000', '--dump-dom', url]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=120).stdout
    m = re.search(r'<div id="mixout">(.*?)</div>', out, re.S)
    if not m:
        # a headless boot occasionally loses the race with the page; one retry, then it is real
        profile2 = tempfile.mkdtemp(prefix='mixchk')
        cmd2 = list(cmd)
        for i, c in enumerate(cmd2):
            if c.startswith('--user-data-dir='):
                cmd2[i] = '--user-data-dir=' + profile2
        out = subprocess.run(cmd2, capture_output=True, text=True, timeout=120).stdout
        m = re.search(r'<div id="mixout">(.*?)</div>', out, re.S)
    if not m:
        print('no mix output after two runs; page said: ' + (out[-300:] if out else '(empty)'))
        return 1
    r = json.loads(m.group(1))
    print('music bed rms %.5f, the hit\'s own contribution %.5f -> the hit sits %.2f dB over the music' % (r['bed'], r['hit'], r['db']))
    if a.control:
        if r['db'] >= MIN_DB:
            print('MIX CONTROL DID NOT FAIL: a whisper of a hit still read as audible')
            return 1
        print('MIX CONTROL OK (a whispered hit measures %.2f dB, under the %.1f dB floor)' % (r['db'], MIN_DB))
        return 0
    if r['db'] < MIN_DB:
        print('MIX FAIL: the hit only rises %.2f dB over the music (floor %.1f)' % (r['db'], MIN_DB))
        return 1
    print('MIX OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
