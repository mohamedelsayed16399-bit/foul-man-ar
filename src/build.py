import io, os, re, sys, time
ROUND = 'r144'
out = 'dist/index.html'
args = sys.argv[1:]
if '--round' in args: ROUND = args[args.index('--round') + 1]
if '--out' in args: out = args[args.index('--out') + 1]
stamp = '%s · %s' % (ROUND, time.strftime('%H:%M'))
src = open('index.html', encoding='utf-8').read()
for f in ['game.js', 'render.js', 'boot.js']:
    code = open(f, encoding='utf-8').read()
    if f == 'boot.js':
        code = re.sub(r"const BUILD = '[^']*';", "const BUILD = '%s';" % stamp, code, count=1)
    tag = '<script src="%s"></script>' % f
    assert tag in src, tag
    src = src.replace(tag, '<script>\n%s\n</script>' % code)
d = os.path.dirname(out)
if d: os.makedirs(d, exist_ok=True)
open(out, 'w', encoding='utf-8').write(src)
print('built', len(src), 'chars', 'build stamp:', stamp)
