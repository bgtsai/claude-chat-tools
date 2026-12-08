# v0.10.5：頁面不再 GET /v1/code/sessions/cse_… 時，靠畫面字數變化（一輪寫完）重算；工作階段網址前綴放寬。
# 用法：python3 test_watch.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={'no_watch':[('    setInterval(watchTick, CFG.WATCH_MS);\n','')],
     'old_re':[('/\\/v1\\/(?:code\\/)?sessions\\/[a-z]+_[A-Za-z0-9]+/','/\\/v1\\/code\\/sessions\\/cse_[A-Za-z0-9]+/')],
     'first_main':[("const n = ((document.body || {}).textContent || '').length;","const n = ((document.querySelector('main') || document.body || {}).textContent || '').length;")],
     'no_list':[('    setInterval(listTick, CFG.LIST_MS);','')],
     'eager':[('if (n !== wdSeen) { wdSeen = n; wdStable = 0; return; }','if (n !== wdSeen) { wdSeen = n; wdDone = n; scheduleRefresh(); return; }')]}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[]});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def put(t): urllib.request.urlopen(urllib.request.Request(BASE+'/x',data=json.dumps(t).encode(),method='POST')).read()
X=lambda n:'a'*int(n*3.5)
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
last=lambda pg:pg.evaluate('window.__ccm.last')
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    put(T(('human',X(10000))))
    b=getattr(p,name).launch();pg=b.new_context().new_page()
    pg.goto(BASE+'/mode/x');put(T(('human',X(10000))));pg.add_init_script(SRC)
    pg.goto(BASE+'/chat/'+CID+'?nosess=1')
    # v0.10.6：頁面上另外有個不會變的 main（實機新版頁面），對話內容長在 main 外面也要看得到
    pg.evaluate("document.body.prepend(Object.assign(document.createElement('main'),{textContent:'側欄'}))")
    pg.wait_for_timeout(14000)
    L=last(pg);c1=L and L['C']
    chk('沒有工作階段 GET 也會算（畫面穩定後）',bool(L) and L['estNow']>=9000,c1)
    # 一輪：對話樹長大、畫面字數變了 → 穩定後重算
    put(T(('human',X(10000)),('assistant',X(50000))))
    # 模擬回覆一段一段出來：每 2 秒加一段、共 14 秒，中間不能重算（字數一直在變）
    pg.evaluate("window.__n=0;window.__iv=setInterval(()=>{document.body.appendChild(Object.assign(document.createElement('div'),{textContent:'新的回覆'.repeat(50)}));if(++window.__n>=7)clearInterval(window.__iv)},2000)")
    pg.wait_for_timeout(13000)
    chk('還在變的時候先不重算',last(pg)['C']==c1,last(pg)['C'])
    pg.wait_for_timeout(16000)
    c2=last(pg)['C']
    chk('一輪寫完（字數穩定）就重算',c2>c1+50000,[c1,c2])
    # 字數沒變就不一直重算
    put(T(('human',X(10000)),('assistant',X(90000))))
    pg.wait_for_timeout(10000)
    chk('畫面沒變不重算',last(pg)['C']==c2,last(pg)['C'])
    # v0.10.6：畫面不動、只有對話清單的狀態從 running 變成結束 → 也重算
    lst=lambda st,u:urllib.request.urlopen(urllib.request.Request(BASE+'/list',data=json.dumps([{"uuid":CID,"updated_at":u,"live_status":st,"current_leaf_message_uuid":"x"}]).encode(),method='POST')).read()
    c2=last(pg)['C']
    lst('running','t1');pg.wait_for_timeout(11000)
    put(T(('human',X(10000)),('assistant',X(120000))))
    lst('running','t2');pg.wait_for_timeout(11000)
    chk('還在 running 不重算',last(pg)['C']==c2,last(pg)['C'])
    lst('','t3');pg.wait_for_timeout(12000)
    chk('清單狀態結束就重算（畫面沒動）',last(pg)['C']>c2,[c2,last(pg)['C']])
    c2=last(pg)['C']
    # 工作階段網址前綴放寬：/v1/sessions/session_… 也觸發
    put(T(('human',X(10000)),('assistant',X(160000))))
    pg.evaluate("fetch('/v1/sessions/session_ABC123')");pg.wait_for_timeout(3500)
    chk('新網址格式也觸發重算',last(pg)['C']>c2,[c2,last(pg)['C']])
    b.close()
bad=[k for k,v in res.items() if not v]
print('FAIL' if bad else 'ALL PASS',bad);sys.exit(1 if bad else 0)
