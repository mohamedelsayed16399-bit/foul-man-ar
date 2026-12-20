#!/usr/bin/env python3
"""The title screen is the first thing a player sees: every line of it has to be on the screen,
   and the build stamp has to stay out of the footer's way.

Why this exists (r144): at 360x800 the fourth control card ended 7 px above the footer line, and
the footer - drawn inside the canvas at design y 770 - sat on top of the build stamp, which is a
fixed DOM element at bottom:6px. Two independent layouts sharing one band, so no number in the
canvas could keep them apart. The footer stayed in the canvas and the stamp moved to the top-right,
where the canvas has sky.

What it measures, at 360x800 and at 390x844: every text line the title paints, in viewport pixels,
and the stamp's own DOM box. It fails if a line is off the screen, if the lowest control card's
text does not clear the footer line by GAP, or if the footer and the stamp share any pixel.

    python3 qa/check-title.py             exit 0 = the title fits and nothing overlaps
    python3 qa/check-title.py --control   puts the stamp back at bottom:6px; must fail
"""
import json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):
    DIST = os.path.join(HERE, '..', 'index.html')
GAP = 10          # design pixels of daylight between the last card's text and the footer line
FOOTER = 'مجاني'

INJECT = r"""<script>
(function(){
  // the headless window is whatever chrome decides; the two sizes we care about are forced here,
  // the same way qa/check-audit.py does it, and the renderer is asked to lay out for them
  try{
    Object.defineProperty(window,'innerWidth',{get:function(){return __W__;}});
    Object.defineProperty(window,'innerHeight',{get:function(){return __H__;}});
  }catch(e){}
  function put(s){ var o=document.getElementById('tout'); if(!o){o=document.createElement('div');o.id='tout';document.body.appendChild(o);} o.textContent=s; }
  function go(){
    try{
      var P=CanvasRenderingContext2D.prototype, orig=P.fillText, recs=[];
      // design coordinates, not the transform: the title is painted once into a cached canvas and
      // blitted, so the transform inside the cache is not the one on screen. The cache is drawn at
      // the renderer's own scale and offset, and those are read below and applied here.
      P.fillText=function(t,x,y){
        try{
          var s=String(t);
          var w=this.measureText(s).width;
          var px=(function(f){ var q=/([0-9.]+)px/.exec(f||''); return q?parseFloat(q[1]):0; })(this.font);
          var align=this.textAlign||'start';
          var m=this.getTransform();                 // the cache context carries the screen mapping
          var sc=m.a||1;
          var ax=m.a*x+m.c*y+m.e, ay=m.b*x+m.d*y+m.f;
          var x0 = align==='right'? ax-w*sc : align==='center'? ax-w*sc/2 : ax;
          recs.push({t:s, px:+px.toFixed(1), d:[x0, ay-px*0.95*sc, w*sc, px*1.3*sc]});
        }catch(e){}
        return orig.apply(this,arguments);
      };
      var g=window.__fm.g, R=window.__fm.R;
      R.resize();
      g.state='title'; g.best=0; g.bestWave=0; R.titleCache=null; R.render(g,0);
      var stamp=null;
      var walk=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n;
      while((n=walk.nextNode())){
        var t=(n.textContent||'').trim();
        if(!t || !/\d/.test(t)) continue;
        var el=n.parentElement; if(!el) continue;
        var r=el.getBoundingClientRect();
        var pos=getComputedStyle(el).position;
        if(r.width>0 && r.height>0 && (pos==='fixed'||pos==='absolute')){
          stamp={t:t, box:[r.left,r.top,r.width,r.height]};
        }
      }
      P.fillText=orig;
      recs.forEach(function(r){ r.box=r.d; });
      put(JSON.stringify({vw:window.innerWidth, vh:window.innerHeight, scale:R.scale, ox:R.ox, oy:R.oy, rows:recs, stamp:stamp}));
    }catch(e){ put('ERR '+e.message); }
  }
  setTimeout(go,900);
})();
</script>
"""


def build(html, path, w=360, h=800):
    i = html.index('<head>') + len('<head>')
    inject = INJECT.replace('__W__', str(w)).replace('__H__', str(h))
    open(path, 'w', encoding='utf-8').write(html[:i] + inject + html[i:])


def run(page, w, h):
    profile = tempfile.mkdtemp(prefix='title')
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--window-size=%d,%d' % (w, h), '--force-device-scale-factor=1',
           '--user-data-dir=' + profile, '--virtual-time-budget=9000', '--dump-dom',
           'file://%s' % page]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=90).stdout
    m = re.search(r'<div id="tout">(.*?)</div>', out, re.S)
    if not m:
        e = re.search(r'ERR ([^<]*)', out)
        raise RuntimeError('no output' + (': ' + e.group(1) if e else ''))
    return json.loads(m.group(1))


def overlap(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    return not (ax + aw <= bx or bx + bw <= ax or ay + ah <= by or by + bh <= ay)


def check(html, control):
    if control:
        # the old geometry: the stamp painted in the canvas's own footer band, which is where the
        # DOM stamp used to land. One layout, two lines, same 10px of paper.
        old = "window.BUILD, 346, 20,"
        new = "window.BUILD, 346, 770,"
        if old not in html:
            print('CONTROL BROKEN: the stamp is not where this control expects it')
            return 1
        html = html.replace(old, new, 1)
    fails = []
    for (w, h) in [(360, 800), (390, 844)]:
        tmp = tempfile.mkdtemp(prefix='titlepage')
        page = os.path.join(tmp, 'title.html')
        build(html, page, w, h)
        d = run(page, w, h)
        rows = d['rows']
        cards = [r for r in rows if r['t'].startswith(('عصاية', 'قاضية')) or r['t']=='ضرب' or r['t']=='صد']
        foot = [r for r in rows if FOOTER in r['t']]
        off = [r for r in rows if r['box'][0] < -1 or r['box'][1] < -1
               or r['box'][0] + r['box'][2] > w + 1 or r['box'][1] + r['box'][3] > h + 1]
        print('%dx%d: %d lines, %d control cards, footer %s, stamp %s'
              % (w, h, len(rows), len(cards),
                 'yes' if foot else 'MISSING', 'yes' if any(re.match(r'^r\d+ · ', r['t']) for r in rows) else 'MISSING'))
        for r in off:
            fails.append('%dx%d: line off screen: %s' % (w, h, r['t'][:30]))
        if len(cards) < 4:
            fails.append('%dx%d: %d control cards painted, wanted 4' % (w, h, len(cards)))
        if not foot:
            fails.append('%dx%d: the footer line is not painted' % (w, h))
        stampRow = [r for r in rows if re.match(r'^r\d+ · ', r['t'])]
        if not stampRow:
            fails.append('%dx%d: no build stamp painted' % (w, h))
        if cards and foot:
            low = max(cards, key=lambda r: r['box'][1])
            lowBottom = low['box'][1] + low['box'][3]
            gap = foot[0]['box'][1] - lowBottom
            print('   lowest card bottom %.1f, footer top %.1f, gap %.1f (floor %d)'
                  % (lowBottom, foot[0]['box'][1], gap, GAP))
            if gap < GAP:
                fails.append('%dx%d: gap between the last card and the footer is %.1f, wanted %d'
                             % (w, h, gap, GAP))
        if foot and stampRow and overlap(foot[0]['box'], stampRow[0]['box']):
            fails.append('%dx%d: the footer and the build stamp overlap' % (w, h))
            print('   footer %s' % [round(v) for v in foot[0]['box']])
            print('   stamp  %s' % [round(v) for v in stampRow[0]['box']])
    if control:
        if not fails:
            print('CONTROL DID NOT FAIL: the old bottom-left stamp was not seen on the footer')
            return 1
        print('CONTROL OK (' + fails[0] + ')')
        return 0
    if fails:
        print('TITLE FAIL')
        for f in fails:
            print('  - ' + f)
        return 1
    print('TITLE OK (four cards on screen, footer clear, stamp out of its band, both sizes)')
    return 0


if __name__ == '__main__':
    sys.exit(check(open(DIST, encoding='utf-8').read(), '--control' in sys.argv[1:]))
