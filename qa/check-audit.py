#!/usr/bin/env python3
"""Every screen at 360x800: is anything cut off, is the smallest text at least 12px,
   is every line at 4.5:1 or better, and are the numbers Western digits?

The game draws on a canvas, so there are no DOM boxes to ask about. This hooks fillText
on the real canvas context in a real browser, records each line with its real measured
box in device pixels, samples the pixels inside that box for the background, and reports.

    python3 check-audit.py              # exit 0 = every screen passes
    python3 check-audit.py --control    # positive control: the old 9/9.5/10.5/11px HUD labels are
                                        # put back and the audit must fail
    python3 check-audit.py --json       # the raw rows
"""
import argparse, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, '..', 'src', 'dist', 'index.html')
if not os.path.exists(DIST):  # the repo keeps the built page at the root; a working copy keeps it in src/
    # the repo ships the built page at the root (index.html); src/dist is a working-copy artefact,
    # so a clean clone has no dist/ and every gate died on it. Fall back to the shipped page.
    DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'index.html')

INJECT = r"""<script>
(function(){
  try{ Object.defineProperty(window,'innerWidth',{get:function(){return 360;}}); Object.defineProperty(window,'innerHeight',{get:function(){return 800;}}); }catch(e){}
  function put(s){ var o=document.getElementById('auditout'); if(!o){o=document.createElement('div');o.id='auditout';document.body.appendChild(o);} o.textContent=s; }
  function go(){
    try{
      var P=CanvasRenderingContext2D.prototype, orig=P.fillText, recs=[];
      var cur=null;
      // Paint order. fillText calls happen in draw order, so the call index IS the paint order for
      // text; for the plates behind them the same index is taken at fill(). Without it the audit can
      // see that two boxes share space but not which one is on top - which is the difference between
      // a line hidden under a panel (fine) and a line drawn over one (a bug).
      var seq=0, shapes=[], pb=null;
      function mapPt(ctx,x,y){ var m=ctx.getTransform(); return [m.a*x+m.c*y+m.e, m.b*x+m.d*y+m.f]; }
      function addPt(ctx,x,y){ var p=mapPt(ctx,x,y);
        if(!pb) pb={x0:p[0],y0:p[1],x1:p[0],y1:p[1]};
        else { pb.x0=Math.min(pb.x0,p[0]); pb.y0=Math.min(pb.y0,p[1]); pb.x1=Math.max(pb.x1,p[0]); pb.y1=Math.max(pb.y1,p[1]); } }
      ['moveTo','lineTo','rect','arc','arcTo','ellipse','quadraticCurveTo','bezierCurveTo'].forEach(function(nm){
        var o=P[nm];
        P[nm]=function(){
          try{
            if(nm==='rect'){ addPt(this,arguments[0],arguments[1]); addPt(this,arguments[0]+arguments[2],arguments[1]+arguments[3]); }
            else if(nm==='arc'){ addPt(this,arguments[0]-arguments[2],arguments[1]-arguments[2]); addPt(this,arguments[0]+arguments[2],arguments[1]+arguments[2]); }
            else if(nm==='ellipse'){ addPt(this,arguments[0]-arguments[2],arguments[1]-arguments[3]); addPt(this,arguments[0]+arguments[2],arguments[1]+arguments[3]); }
            else { addPt(this,arguments[0],arguments[1]); if(arguments.length>=4) addPt(this,arguments[arguments.length-2],arguments[arguments.length-1]); }
          }catch(e){}
          return o.apply(this,arguments);
        };
      });
      // an outline is only an outline when the same string was stroked at the same spot just before
      // it was filled. lineWidth and strokeStyle survive between calls, so reading them alone made
      // every line after the logo look like it had a 6px rim it never had.
      var ostroke=P.strokeText, lastStroke=null;
      P.strokeText=function(t,x,y,mw){
        try{ lastStroke={t:String(t), x:x, y:y, lw:(typeof this.lineWidth==='number'?this.lineWidth:0),
                         col:(typeof this.strokeStyle==='string'?this.strokeStyle:null)}; }catch(e){}
        return ostroke.apply(this,arguments);
      };
      var obegin=P.beginPath;
      P.beginPath=function(){ pb=null; return obegin.apply(this,arguments); };
      var ofill=P.fill;
      P.fill=function(){
        try{
          if(pb && this.globalAlpha>=0.9){
            var c=(typeof this.fillStyle==='string')?parse(this.fillStyle):null;
            shapes.push({i:seq++, x:pb.x0, y:pb.y0, w:pb.x1-pb.x0, h:pb.y1-pb.y0, col:c, a:this.globalAlpha});
          }
        }catch(e){}
        return ofill.apply(this,arguments);
      };
      P.fillText=function(t,x,y,mw){
        try{
          var m=this.getTransform();
          var w=this.measureText(String(t)).width;
          var size=parseFloat((/([0-9.]+)px/.exec(this.font)||[0,12])[1]);
          var ax=0, ay=0;
          if(this.textAlign==='center') ax=-w/2; else if(this.textAlign==='right'||this.textAlign==='end') ax=-w;
          if(this.textBaseline==='middle') ay=-size/2; else if(this.textBaseline==='top') ay=0; else ay=-size*0.8;
          var x0=(m.a*(x+ax)+m.c*(y+ay)+m.e), y0=(m.b*(x+ax)+m.d*(y+ay)+m.f);
          var wd=Math.abs(m.a)*w, ht=Math.abs(m.d)*size;
          var cssPx=size*Math.abs(m.d)/DPR;
          var rim = (lastStroke && lastStroke.t===String(t) && lastStroke.x===x && lastStroke.y===y && lastStroke.lw>=3) ? lastStroke : null;
          if(cur) cur.push({t:String(t), x:x0, y:y0, w:wd, h:ht, px:cssPx, col:(typeof this.fillStyle==='string'?this.fillStyle:null),
                            alpha:this.globalAlpha, i:seq++,
                            ow: rim ? rim.lw : 0,
                            stroke: rim ? rim.col : null});
        }catch(e){}
        return orig.apply(this,arguments);
      };
      var cv=document.querySelector('canvas'), ctx=cv.getContext('2d');
      var DPR=cv.width/Math.max(1,window.innerWidth);
      var F=window.__fm, g=F.g, R=F.R;
      function lum(c){var f=function(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]);}
      function ratio(a,b){var x=lum(a),y=lum(b);if(x<y){var t=x;x=y;y=t;}return (x+0.05)/(y+0.05);}
      function parse(s){
        var m=/^#([0-9a-f]{6})$/i.exec(s); if(m){var n=parseInt(m[1],16);return [(n>>16)&255,(n>>8)&255,n&255];}
        m=/^#([0-9a-f]{3})$/i.exec(s); if(m){var q=m[1];return [parseInt(q[0]+q[0],16),parseInt(q[1]+q[1],16),parseInt(q[2]+q[2],16)];}
        m=/^rgba?\(([^)]+)\)$/i.exec(s); if(m){var p=m[1].split(',').map(parseFloat);return [p[0],p[1],p[2]];}
        return null;
      }
      // the background is read from a ring OUTSIDE the box: reading it from inside meant the
      // brighter the text got, the brighter its own "background" got, and the ratio moved the
      // wrong way - a number that cannot be trusted is worse than no number
      var RING=5;
      function contrast(r){
        // outlined text is read against its rim, not against the plate behind the rim: the glyph has
        // a 6px stroke of its own colour around it, and sampling past that measured the plate. Only
        // a stroke wide enough to actually surround the letters counts (3px and up).
        if(r.ow>=3 && r.stroke){
          var sc=parse(r.stroke), fg0=parse(r.col);
          // a rim only counts when it contrasts with the letters: an outline the same colour as the
          // fill is a fatter glyph, and reading the text against it measures nothing
          if(sc && fg0 && ratio(fg0,sc)>=3){
            var aa=(r.alpha==null?1:r.alpha);
            var m0=[fg0[0]*aa+sc[0]*(1-aa), fg0[1]*aa+sc[1]*(1-aa), fg0[2]*aa+sc[2]*(1-aa)];
            return +ratio(m0,sc).toFixed(2);
          }
        }
        var bx=Math.max(0,Math.floor(r.x)), by=Math.max(0,Math.floor(r.y));
        var bw=Math.max(1,Math.ceil(r.w)), bh=Math.max(1,Math.ceil(r.h));
        var x=Math.max(0,bx-RING), y=Math.max(0,by-RING);
        var w=Math.min(cv.width-x, bw+RING*2), h=Math.min(cv.height-y, bh+RING*2);
        if(w<2||h<2) return null;
        var d=ctx.getImageData(x,y,w,h).data, bins={}, fg=parse(r.col);
        if(!fg) return null;
        for(var i=0;i<d.length;i+=4){
          var px=x+((i/4)%w), py=y+Math.floor((i/4)/w);
          if(px>=bx && px<bx+bw && py>=by && py<by+bh) continue;   // inside the glyph box
          if(py>=by+bh) continue;   // not below: a line of text often sits right on top of a button
          var k=(d[i]>>4)+','+(d[i+1]>>4)+','+(d[i+2]>>4);
          bins[k]=bins[k]||{n:0,s:[0,0,0]}; bins[k].n++; bins[k].s[0]+=d[i]; bins[k].s[1]+=d[i+1]; bins[k].s[2]+=d[i+2];
        }
        var best=null;
        for(var k2 in bins){ var b=bins[k2]; if(!best||b.n>best.n) best=b; }
        if(!best) return null;
        var bg=[best.s[0]/best.n,best.s[1]/best.n,best.s[2]/best.n];
        if(!fg) return null;
        var a=(r.alpha==null?1:r.alpha);
        var mix=[fg[0]*a+bg[0]*(1-a), fg[1]*a+bg[1]*(1-a), fg[2]*a+bg[2]*(1-a)];
        return +ratio(mix,bg).toFixed(2);
      }
      function grab(name){
        var rows=(cur||[]).map(function(r){
          var cut = r.x < -1 || r.y < -1 || r.x+r.w > cv.width+1 || r.y+r.h > cv.height+1;
          var arabic = /[\u0660-\u0669\u06F0-\u06F9]/.test(r.t);
          return {screen:name, text:r.t.slice(0,42), px:+(r.px).toFixed(1), cut:cut, contrast:contrast(r), arabic:arabic,
                  box:[r.x,r.y,r.w,r.h], i:r.i, ow:r.ow};
        });
        recs=recs.concat(rows);
      }
      function frame(name, setup){
        cur=[]; try { setup(); } catch(e) { put('ERR '+name+': '+e.message); throw e; }
        grab(name);
      }
      // 1 the title, with a record on it
      frame('title', function(){ g.state='title'; g.best=23250; g.bestWave=6; R.render(g,0); });
      // 2 a fight, mid wave, with the banner up
      frame('fight', function(){ g.state='play'; g.wave=2; g.banner={text:'الموجة 2', color:'#ffd166'}; g.bannerT=1.5; g.score=3120; g.combo=3; R.render(g,0); });
      // 3 the wave banner over a boss wave
      frame('boss', function(){ g.wave=6; g.nextWave(); g.state='play'; g.bannerT=1.5; R.render(g,0); });
      // 4 paused
      frame('pause', function(){ g.state='paused'; R.render(g,0); });
      // 5 the upgrade cards
      frame('upgrade', function(){ g.offerUpgrades(); R.render(g,0); });
      // 6 the death panel
      frame('death', function(){ g.state='gameover'; g.player.hp=0; g.score=4180; R.render(g,0); });
      // 7 the victory panel
      frame('victory', function(){ g.state='victory'; g.score=9100; g.best=9100; R.render(g,0); });
      // the canvas is only half the screen: the build stamp and anything else laid out in the DOM
      // was invisible to this audit, which is how a stamp sitting on the bottom edge survived
      var domRows=[];
      (function(){
        var walk=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
        var n;
        while((n=walk.nextNode())){
          var t=(n.textContent||'').trim();
          if(!t) continue;
          var el=n.parentElement; if(!el) continue;
          var r=el.getBoundingClientRect(), cs=getComputedStyle(el);
          if(r.width<1||r.height<1) continue;
          var px=parseFloat(cs.fontSize)||0;
          var cut = r.left<-1 || r.top<-1 || r.right>window.innerWidth+1 || r.bottom>window.innerHeight+1;
          var arabic=/[\u0660-\u0669\u06F0-\u06F9]/.test(t);
          domRows.push({screen:'dom', text:t.slice(0,42), px:+px.toFixed(1), cut:cut, contrast:null, arabic:arabic,
            box:[r.left, r.top, r.width, r.height],
            rect:[Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)],
            viewport:[window.innerWidth,window.innerHeight]});
        }
      })();
      P.fillText=orig;
      put(JSON.stringify({w:cv.width,h:cv.height,rows:recs.concat(domRows),shapes:shapes}));
    }catch(e){ if(!/^ERR /.test((document.getElementById('auditout')||{}).textContent||'')) put('ERR '+e.message); }
  }
  setTimeout(go,900);
})();
</script>
"""


def build(html, path):
    i = html.index('<head>') + len('<head>')
    open(path, 'w', encoding='utf-8').write(html[:i] + INJECT + html[i:])


def run(page):
    profile = tempfile.mkdtemp(prefix='audit')
    cmd = ['google-chrome', '--headless=new', '--disable-gpu', '--no-sandbox',
           '--window-size=360,800', '--user-data-dir=' + profile,
           '--virtual-time-budget=9000', '--dump-dom', 'file://%s' % page]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout
    m = re.search(r'<div id="auditout">(.*?)</div>', out, re.S)
    if not m:
        e = re.search(r'ERR ([^<]*)', out)
        raise RuntimeError('no audit output' + (': ' + e.group(1) if e else ''))
    return json.loads(m.group(1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--control', action='store_true')
    a = ap.parse_args()
    html = open(DIST, encoding='utf-8').read()
    if a.control:
        OLD = [
            ("txt(ctx, 'نقاط', 300, 25, { size: 13, weight: 700, color: 'rgba(255,226,190,0.94)'",
             "txt(ctx, 'نقاط', 300, 25, { size: 9.5, weight: 700, color: 'rgba(255,220,180,0.62)'"),
            ("txt(ctx, 'أفضل', 300, 45, { size: 13, weight: 700, color: 'rgba(255,226,190,0.9)'",
             "txt(ctx, 'أفضل', 300, 45, { size: 9, weight: 700, color: 'rgba(255,220,180,0.5)'"),
            ("txt(ctx, 'فاضل ' + alive, 207, 68, { size: 13,",
             "txt(ctx, 'فاضل ' + alive, 207, 68, { size: 10.5,"),
            ("'مجاني · من غير إعلانات · بيشتغل من غير نت', 180, 770, { size: 13",
             "'مجاني · من غير إعلانات · بيشتغل من غير نت', 180, 770, { size: 11"),
        ]
        for new, old in OLD:
            if new not in html:
                print('control could not be built: ' + new[:40])
                return 1
            html = html.replace(new, old, 1)
    tmp = tempfile.mkdtemp(prefix='auditpage')
    page = os.path.join(tmp, 'audit.html')
    build(html, page)
    data = run(page)
    rows = data['rows']
    screens = []
    for r in rows:
        if r['screen'] not in screens:
            screens.append(r['screen'])
    print('viewport %dx%d device px' % (data['w'], data['h']))
    print('screen  | lines | cut | smallest px (floor 13) | worst contrast (floor 4.5) | arabic digits')
    fails = []
    warn = []
    for s in screens:
        rs = [r for r in rows if r['screen'] == s]
        if not rs:
            continue
        cut = [r for r in rs if r['cut']]
        small = min(r['px'] for r in rs)
        cons = [r['contrast'] for r in rs if r['contrast'] is not None]
        worst = min(cons) if cons else None
        arab = [r for r in rs if r['arabic']]
        print('%-7s | %5d | %3d | %11.1f | %14s | %d' % (s, len(rs), len(cut), small, worst, len(arab)))
        for r in cut:
            fails.append('%s: "%s" runs off the canvas' % (s, r['text']))
        for r in rs:
            if r['px'] < 13:
                # the floor is 13, not 12: a label sitting exactly on the minimum is not comfortable
                # to read, and every one of them had room to grow by one pixel
                fails.append('%s: "%s" is %.1f css px (under 13)' % (s, r['text'], r['px']))
            if r['contrast'] is not None and r['contrast'] < 4.5:
                # enforced. it was measured-but-not-enforced for eight rounds, and in that time the
                # combo pill - the one number a player reads in the middle of a fight - sat at 2.2:1
                fails.append('%s: "%s" is %.2f:1 (under 4.5)' % (s, r['text'], r['contrast']))
            if r['arabic']:
                fails.append('%s: "%s" uses Arabic-Indic digits' % (s, r['text']))
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
    # two lines of text sharing space is a layout bug the size and clipping tests cannot see:
    # it is how a build stamp ended up printed across the footer line
    ov = []
    covered = []
    shapes = data.get('shapes') or []

    def hidden(box, i_lo, i_hi):
        """Was the earlier line painted over by an opaque plate before the later line was drawn?"""
        x, y, w, h = box
        for sh in shapes:
            if sh.get('a', 1) < 0.9 or sh.get('i') is None:
                continue
            if not (i_lo < sh['i'] < i_hi):
                continue
            if sh['x'] <= x + 1 and sh['y'] <= y + 1 and sh['x'] + sh['w'] >= x + w - 1 and sh['y'] + sh['h'] >= y + h - 1:
                return True
        return False

    # only lines drawn on the SAME screen can collide; the DOM lines are on every screen
    allrows = []
    for scr in screens:
        if scr == 'dom':
            continue
        allrows.append((scr, [r for r in rows if r['screen'] == scr and r.get('box')] + [r for r in rows if r['screen'] == 'dom' and r.get('box')]))
    for scr, group in allrows:
      for i in range(len(group)):
        for j in range(i + 1, len(group)):
            ra, rb = group[i], group[j]
            ax, ay, aw, ah = ra['box']; bx, by, bw, bh = rb['box']
            ox = min(ax + aw, bx + bw) - max(ax, bx)
            oy = min(ay + ah, by + bh) - max(ay, by)
            if ox > 2 and oy > 2:
                # which one is on top: the later fillText wins. A canvas line under an opaque plate
                # drawn later is not a collision, it is a line nobody can see - the panel owns that
                # space. A DOM line always wins over the canvas, so it is never excused this way.
                ia, ib = ra.get('i'), rb.get('i')
                if ia is None or ib is None:
                    ov.append('%s: "%s" and %s: "%s" overlap %dx%dpx (dom over canvas)' % (ra['screen'], ra['text'], rb['screen'], rb['text'], ox, oy))
                    continue
                lo, hi, low_row = (ra, rb, ra) if ia < ib else (rb, ra, rb)
                if hidden(low_row['box'], lo['i'], hi['i']):
                    covered.append('%s: "%s" under %s: "%s"' % (low_row['screen'], low_row['text'], hi['screen'], hi['text']))
                else:
                    ov.append('%s: "%s" and %s: "%s" overlap %dx%dpx, both visible' % (ra['screen'], ra['text'], rb['screen'], rb['text'], ox, oy))
    print('overlaps (%d visible, %d painted over by a later plate)' % (len(ov), len(covered)))
    for o in ov[:8]:
        print('  x ' + o)
    for c in covered[:6]:
        print('  . ' + c + '  (hidden, not a defect)')
    for o in ov:
        fails.append(o)
    if warn:
        print('\ncontrast under 4.5 (%d):' % len(warn))
        for w in sorted(set(warn)):
            print('  x ' + w)
    if a.control:
        if not fails:
            print('\nAUDIT CONTROL DID NOT FAIL: the audit cannot see a 9px label')
            return 1
        print('\nAUDIT CONTROL OK (%d problems come back with the old sizes)' % len(fails))
        return 0
    if fails:
        print('\nAUDIT FAIL (%d)' % len(fails))
        seen = set()
        for f in fails:
            if f in seen:
                continue
            seen.add(f)
            print('  - ' + f)
        return 1
    print('\nAUDIT OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
