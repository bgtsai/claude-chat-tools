# v0.10.3：2026-12-08 claude.ai 改版後的頁首也要掛得上用量標籤與交接鈕。用法：python3 test_header2.py ../ClaudeChatTools.user.js
import sys,os
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read();CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
fails=0
def check(n,c,d=''):
    global fails; print(('  PASS ' if c else '  FAIL ')+n,d); fails+=(not c)
with sync_playwright() as p:
  for name in os.environ.get('ENGINES','chromium,firefox').split(','):
   for hv in ['new','banner']:
    print(name,hv); b=getattr(p,name).launch();pg=b.new_page()
    pg.goto(BASE+'/mode/calib');pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID+'?hdr='+hv);pg.wait_for_timeout(4000)
    order=pg.evaluate("""()=>{const t=document.querySelector('main [role=toolbar], main [role=banner]');return [...t.children].map(e=>e.id||e.className&&String(e.className).includes('cho-btn')&&'cho'||e.getAttribute('aria-label')||e.tagName)}""")
    check('新頁首：⋯ → 用量 → 交接',order[:5]==['A','SPAN','標題 的更多選項','ccm-badge','cho'] or order[2:5]==['標題 的更多選項','ccm-badge','cho'],order)
    check('用量標籤看得到',pg.evaluate("(()=>{const e=document.querySelector('#ccm-badge');return !!e&&e.getClientRects().length>0&&/%/.test(e.textContent)})()"),pg.evaluate("(document.querySelector('#ccm-badge')||{}).textContent"))
    check('訊息底下的 toolbar 沒被掛',pg.evaluate("!document.querySelector('article #ccm-badge, article .cho-btn')"))
    check('交接鈕文字',pg.evaluate("(document.querySelector('.cho-btn')||{}).textContent") in ('交接對話串','建議交接'),pg.evaluate("(document.querySelector('.cho-btn')||{}).textContent"))
    b.close()
print('全部通過' if not fails else f'{fails} 項失敗')
