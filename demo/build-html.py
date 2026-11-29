import re, base64, os, sys
web='/tmp/bk-demo-web'
html=open(f'{web}/index.html').read()
scripts=re.findall(r'<script src="([^"]+)" defer></script>', html)
bundle=''
for s in scripts:
    js=open(web+s).read()
    # inline expo-router assets as data URIs
    def rep(m):
        p=m.group(0)
        f=web+p
        if os.path.exists(f):
            return 'data:image/png;base64,'+base64.b64encode(open(f,'rb').read()).decode()
        return p
    js=re.sub(r'/assets/node_modules/[A-Za-z0-9_@./\-]+\.png', rep, js)
    bundle+=js+'\n'
backend=open('dist/backend.js').read()
esc=lambda j: j.replace('</script','<\\/script')
boot = "<script>window.__BK_HREF=location.href;try{history.replaceState(null,'','/')}catch(e){}</script>"
out = html.split('<script src=')[0]
out = out.replace('<link rel="icon" href="/favicon.ico"/>','')
out = out.replace('<title>BoloKhata</title>','<title>BoloKhata – voice bookkeeping demo</title>')
out += boot + '\n<script>' + esc(backend) + '</script>\n<script>' + esc(bundle) + '</script>\n</body>\n</html>\n'
os.makedirs('site',exist_ok=True)
open('site/index.html','w').write(out)
print(len(out)/1e6,'MB', 'assets left:', len(re.findall(r'"/assets/', bundle)))
