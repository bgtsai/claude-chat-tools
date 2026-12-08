# v0.10.7：新版頁面點標題後的改名框沒有 data-testid="name-session"（實機「卡在 1/4 舊對話串改名」）。
# 用法：python3 test_rename.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &）
import os,sys
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={'testid_only':[("    const f = document.activeElement;","    return null; const f = document.activeElement;")]}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
BASE='http://127.0.0.1:8767';CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';bad=[]
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    b=getattr(p,name).launch();pg=b.new_page();pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID+'?hdr=ren');pg.wait_for_timeout(1500)
    err=pg.evaluate("window.__cho.rename('(old)標題').then(()=>'',e=>String(e&&e.message||e))")
    t=pg.evaluate("(document.querySelector('main button[aria-label$=\"重新命名工作階段\"]')||{}).textContent")
    ok=not err and t=='(old)標題'; print(name,'PASS' if ok else 'FAIL',repr(err),repr(t))
    if not ok: bad.append(name)
    b.close()
print('FAIL' if bad else 'ALL PASS',bad);sys.exit(1 if bad else 0)
