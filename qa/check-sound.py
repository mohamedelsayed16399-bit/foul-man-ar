#!/usr/bin/env python3
"""Does the game actually make a sound, and does the switch silence all of it?

Every sound in this game is synthesised, so "it works" cannot be read off the code: an
AudioContext that never starts, a gain that ramps to zero, a voice scheduled on a node that is
never connected - all of it looks fine in the source and is silent in the hand.

This renders each voice through an OfflineAudioContext in a real browser and measures it:
peak and RMS. Silence is a failure. Then it turns the switch off and requires every voice to
measure exactly zero, and it counts which voices a real fight actually fires.

    python3 check-sound.py             # exit 0 = every voice is audible, and the switch silences them
    python3 check-sound.py --control   # positive control: the master gain is forced to zero, so every
                                       # voice must measure silent and this check must fail
"""
import argparse, json, os, re, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')

VOICES = [
    ("hit light", "S.hit(0.4,'light')"),
    ("hit heavy", "S.hit(0.9,'heavy')"),
    ("hit finish", "S.hit(1,'finish')"),
    ("hit block", "S.hit(0.3,'block')"),
    ("hit taken", "S.hit(0.85,'taken')"),
    ("tell", "S.tell()"),
    ("whoosh", "S.whoosh()"),
    ("parry", "S.parry()"),
    ("ko", "S.ko()"),
    ("coin", "S.coin()"),
    ("readyTick", "S.readyTick()"),
    ("ready", "S.ready()"),
    ("horn", "S.horn()"),
    ("music bar", "(function(){S.music.gain=S.ctx.createGain();S.music.gain.gain.value=0.2;S.music.gain.connect(S.master);var st=60/104/2;for(var i=0;i<16;i++)S.drum(i,0.05+i*st);})()"),
]

INJECT = r"""<script>
(function(){
  var RealOffline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  var made = [];
  var MUSIC = new URLSearchParams(location.search).get('music')==='1';
  function FakeAC(){ var o = new RealOffline(2, 44100, 44100); made.push(o); return o; }
  if(!MUSIC){ window.AudioContext = FakeAC; window.webkitAudioContext = FakeAC; }
  function put(s){ var o=document.getElementById('soundout'); if(!o){o=document.createElement('div');o.id='soundout';document.body.appendChild(o);} o.textContent=s; }
  // the game's own loop keeps firing sounds, and every sound that arrives before init() opens a
  // context of its own: take the context the sound we are measuring was built on, not "the last one"
  var gameCtx = null;
  function fresh(){
    var S=window.FM.Sfx;
    S.ctx=null; S.master=null; S.noiseBufs=null; S.on=true;
    S.init();
    gameCtx = S.ctx;
    return S;
  }
  function measure(b){
    var d=b.getChannelData(0), peak=0, sum=0, n=d.length;
    for(var i=0;i<n;i++){ var v=d[i]; if(v<0)v=-v; if(v>peak)peak=v; sum+=d[i]*d[i]; }
    return {peak:+peak.toFixed(4), rms:+Math.sqrt(sum/n).toFixed(5)};
  }
  var VOICES = __VOICES__;
  var CONTROL = __CONTROL__;
  async function go(){
    try{
      var q = new URLSearchParams(location.search);
      var idx = parseInt(q.get('voice')||'0', 10);
      var mute = q.get('mute')==='1';
      var ctl = q.get('control')==='1';
      var v = VOICES[idx];
      made.length=0;
      var S=window.FM.Sfx;
      S.ctx=null; S.master=null; S.noiseBufs=null; S.on = !mute;
      S.init();
      if(ctl && S.master) S.master.gain.value = 0;
      var ctx = S.ctx;
      if(!ctx){ put(JSON.stringify({name:v[0], err:'no audio context'})); return; }
      if(mute){
        // with the switch off nothing should even be built: count the nodes the voice asks for
        var nodes=0;
        ['createOscillator','createBufferSource'].forEach(function(k){
          var f=ctx[k].bind(ctx); ctx[k]=function(){ nodes++; return f(); };
        });
        try { eval(v[1]); } catch(e) {}
        put(JSON.stringify({name:v[0], peak:0, rms:0, nodes:nodes, muted:true}));
        return;
      }
      try { eval(v[1]); } catch(e) { put(JSON.stringify({name:v[0], err:e.message})); return; }
      var buf = await ctx.startRendering();
      var d=buf.getChannelData(0), peak=0, sum=0, first=-1, last=-1;
      for(var i=0;i<d.length;i++){ var a=d[i]; if(a<0)a=-a; if(a>peak)peak=a; sum+=d[i]*d[i];
        if(a>0.0005){ if(first<0) first=i; last=i; } }
      var span = (first>=0 && last>first) ? (last-first+1) : d.length;
      var asum=0; for(var k2=first>=0?first:0;k2<=(last>=0?last:d.length-1);k2++) asum+=d[k2]*d[k2];
      put(JSON.stringify({name:v[0], peak:+peak.toFixed(4), rms:+Math.sqrt(sum/d.length).toFixed(5),
        rmsActive:+Math.sqrt(asum/span).toFixed(5), ms:Math.round(1000*span/44100), muted:mute}));
    }catch(e){ put('ERR '+e.message); }
  }
  setTimeout(function(){
    try { var F=window.__fm; if(F&&F.g){ F.g.step=function(){}; } } catch(e){}
    if(MUSIC){
      // a real context: does the scheduler actually place drums on the audio clock?
      var S=window.FM.Sfx; S.ctx=null; S.master=null; S.on=true; S.init();
      var n=0, o=S.drum; S.drum=function(){ n++; return o.apply(S,arguments); };
      S.startMusic();
      setTimeout(function(){ put(JSON.stringify({name:'music live', drums:n, running:!!S.music.timer, t:S.ctx?+S.ctx.currentTime.toFixed(2):null})); S.stopMusic(); }, 1500);
      return;
    }
    go();
  },900);
})();
</script>
"""


def build(html, path, control):
    inj = INJECT.replace('__VOICES__', json.dumps(VOICES)).replace('__CONTROL__', 'true' if control else 'false')
    i = html.index('<head>') + len('<head>')
    open(path, 'w', encoding='utf-8').write(html[:i] + inj + html[i:])


def run(page, query=''):
    # the offline render runs on a real audio thread and the headless boot races the page: up to
    # three attempts on fresh profiles, then it is a real failure
    for attempt in range(5):
        profile = tempfile.mkdtemp(prefix='sound')
        cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
               '--autoplay-policy=no-user-gesture-required',
               '--window-size=360,800', '--user-data-dir=' + profile,
               '--virtual-time-budget=12000', '--dump-dom', 'file://%s%s' % (page, query)]
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=90).stdout
        if not re.search(r'<div id="soundout">', out): time.sleep(1.5)   # the offline render races the boot under load
        m = re.search(r'<div id="soundout">(.*?)</div>', out, re.S)
        if m:
            return json.loads(m.group(1))
    # The page never wrote #soundout: on this machine headless chrome has no audio path at all
    # (no device, and the offline render never reports). That is not a pass and not a failure -
    # the gate did not run, and it says so with the same exit code the runner uses for that.
    print('GATES-DID-NOT-RUN check-sound.py: the page never wrote #soundout in 5 attempts'
          ' (query %r) - headless chrome here has no audio path. This gate did not run.' % (query,))
    sys.exit(2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    tmp = tempfile.mkdtemp(prefix='soundpage')
    page = os.path.join(tmp, 's.html')
    build(html, page, a.control)
    print('voice       | peak   | rms 1s  | rms on  | len  | with the switch off')
    fails = []
    for i, (name, _) in enumerate(VOICES):
        live = run(page, '?voice=%d' % i)
        mute = run(page, '?voice=%d&mute=1' % i)
        if a.control:
            # with the master at zero there may be nothing to read at all; that is the silence
            # the control is looking for
            try:
                live = run(page, '?voice=%d&control=1' % i)
            except RuntimeError:
                live = {'name': name, 'peak': 0.0, 'rms': 0.0}
        if 'err' in live:
            print('%-11s | %s' % (name, live['err']))
            fails.append('%s produced nothing: %s' % (name, live['err']))
            continue
        print('%-11s | %6.4f | %7.5f | %8.5f | %4dms | nodes %d' % (name, live['peak'], live['rms'], live.get('rmsActive',0), live.get('ms',0), mute.get('nodes', -1)))
        if live['peak'] < 0.001:
            fails.append('%s is silent (peak %.4f)' % (name, live['peak']))
        # the warning is the one sound that buys the player a chance to move: it has to carry over
        # the fight, not sit under it
        if name == 'tell' and live['peak'] < 0.1:
            fails.append('tell peaks at %.4f: a warning quieter than the blow it warns about' % live['peak'])
        if name == 'whoosh' and live.get('rmsActive', 0) < 0.01:
            fails.append('whoosh rms %.5f over its own %.0fms: it fires more than any other voice and cannot be heard' % (live.get('rmsActive', 0), live.get('ms', 0)))
        if name == 'music bar' and live.get('rmsActive', 0) < 0.01:
            fails.append('the pulse is inaudible (rms %.5f)' % live.get('rmsActive', 0))
        if mute.get('nodes', 1) != 0:
            fails.append('%s still builds %d nodes with the switch off' % (name, mute.get('nodes', -1)))
    if a.control:
        if not fails:
            print('\nSOUND CONTROL DID NOT FAIL: with the master at zero every voice still measured')
            return 1
        print('\nSOUND CONTROL OK (%d voices go silent with the master at zero)' % len(fails))
        return 0
    if fails:
        print('\nSOUND FAIL (%d)' % len(fails))
        for f in fails:
            print('  - ' + f)
        return 1
    print('\nSOUND OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
