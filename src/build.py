import io, re, time
ROUND = 'r134'
stamp = '%s · %s' % (ROUND, time.strftime('%H:%M'))
src = open('index.html', encoding='utf-8').read()
for f in ['game.js', 'render.js', 'boot.js']:
    code = open(f, encoding='utf-8').read()
    if f == 'boot.js':
        code = re.sub(r"const BUILD = '[^']*';", "const BUILD = '%s';" % stamp, code, count=1)
    tag = '<script src="%s"></script>' % f
    assert tag in src, tag
    src = src.replace(tag, '<script>\n%s\n</script>' % code)
open('dist/index.html', 'w', encoding='utf-8').write(src)
print('built', len(src), 'chars', 'build stamp:', stamp)
