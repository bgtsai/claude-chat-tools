# v0.9.0 自動觸發總閘：暫停開關、(old) 已交接、超過 14 天、兩個分頁的鎖、選單。用法：python3 test_gate.py ../ClaudeChatTools.user.js [chromium firefox]
import json,sys,urllib.request,datetime
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1]).read()
ENG=sys.argv[2:] or ['chromium','firefox']
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
CTX=lambda tot,msg:'## Context Usage\n\n**Model:** x  \n**Tokens:** %s / 1m (40%%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | %s | 26.9%% |\n'%(tot,msg)
def T(*ms,age=None):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt) in enumerate(ms):
        m={"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[]}
        if age is not None: m["created_at"]=(datetime.datetime.utcnow()-datetime.timedelta(days=age)).isoformat()+"Z"
        out.append(m);prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=body.encode(),method='POST')).read()
put=lambda t:post('/x',json.dumps(t))
CONT='第③批好了。\n〔續做〕下一批：第④批；預估 1 萬；剩 2 批（含這批）'
def tree(age=None): return T(('human','開始做'+'a'*350000),('human','/context'),('assistant',CTX('300k','150k')),('assistant',CONT),age=age)
TITLE=lambda t:"document.addEventListener('DOMContentLoaded',()=>{document.querySelector('[data-testid=session-title-split] h2 button').textContent=%s})"%json.dumps(t)
MENU="window.__menu=[];window.GM_registerMenuCommand=(n,f)=>{window.__menu.push([n,f]);return window.__menu.length};window.GM_unregisterMenuCommand=()=>{};"
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
sent=lambda pg:pg.evaluate('window.__sent||[]')
poke=lambda pg:(pg.evaluate("fetch('/v1/code/sessions/cse_TEST')"),pg.wait_for_timeout(3500))
def open_(b,t,pre='',ctx=None,wait=4000):
    put(t);ctx=ctx or b.new_context();pg=ctx.new_page();pg.goto(BASE+'/mode/x');put(t)
    if pre: pg.add_init_script(pre)
    pg.add_init_script(SRC)
    pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(wait);return pg,ctx
with sync_playwright() as p:
  for name in ENG:
    print(name);b=getattr(p,name).launch()
    post('/usage',json.dumps({"five_hour":{"resets_at":"2020-01-01T00:00:00Z","utilization":5},"seven_day":{"resets_at":"2020-01-02T00:00:00Z","utilization":5}}))  # 別的測試留下的 100% 會讓補送自己擋掉，測不到總閘
    # 1 暫停：不續做；恢復後堆著的照做（當作網頁一直開著）
    pg,c=open_(b,tree(),"localStorage.setItem('ccm:paused','true')")
    chk('暫停時不送',sent(pg)==[],sent(pg))
    chk('標籤提示寫自動暫停（v0.15.1 補充字移到提示）','暫停' in pg.get_attribute('#ccm-badge','title'),pg.get_attribute('#ccm-badge','title'))
    pg.evaluate('window.__ccmPause(false)');pg.wait_for_timeout(3500)
    s=sent(pg);chk('恢復後照做',len(s)==1 and s[0].startswith('〔自動〕繼續'),s);c.close()
    # 2 暫停時待補送不補送
    pg,c=open_(b,tree(),"localStorage.setItem('ccm:paused','true');localStorage.setItem('ccm:pend:%s',JSON.stringify({text:'〔自動〕繼續（第 1 次）。',who:'x',after:'u3',t:1,next:0}))"%CID)
    pg.evaluate('window.__ccmRetry(true)');pg.wait_for_timeout(2500)
    chk('暫停時不補送',sent(pg)==[] and pg.evaluate("!!localStorage.getItem('ccm:pend:%s')"%CID),sent(pg));c.close()
    # 3 (old)：不送、丟掉待補送、不附標記、交接鈕不顯示、標籤「已交接」、沒有燈帶
    pg,c=open_(b,tree(),TITLE('(old)小程式集合_V3')+";localStorage.setItem('ccm:pend:%s',JSON.stringify({text:'x',who:'x',after:'u3',t:1,next:0}))"%CID)
    chk('(old) 不送',sent(pg)==[],sent(pg))
    chk('(old) 丟掉待補送',pg.evaluate("localStorage.getItem('ccm:pend:%s')"%CID) is None)
    chk('(old) 交接鈕不顯示',pg.evaluate("getComputedStyle(document.querySelector('.cho-btn')).display")=='none')
    chk('(old) 標籤已交接',pg.inner_text('#ccm-badge').strip()=='已交接',pg.inner_text('#ccm-badge'))
    chk('(old) 沒有燈帶',pg.evaluate("!document.querySelector('.ccm-strip')||document.querySelector('.ccm-strip').style.opacity==='0'"))
    pg.click('[data-testid=chat-input]');pg.keyboard.type('hi');pg.keyboard.press('Enter');pg.wait_for_timeout(500)
    chk('(old) 自己送不附標記',sent(pg)==['hi'],sent(pg))
    # 改回原名 → 恢復（交接失敗改回原名）
    pg.evaluate("document.querySelector('[data-testid=session-title-split] h2 button').textContent='小程式集合_V3'");poke(pg)
    s=sent(pg);chk('改回原名就恢復',len(s)==2 and s[1].startswith('〔自動〕繼續'),s);c.close()
    # 4 超過 14 天不自動；10 天照常
    pg,c=open_(b,tree(age=20));chk('20 天前不送',sent(pg)==[],sent(pg))
    chk('標籤註明超過 14 天','不自動（超過 14 天）' in pg.get_attribute('#ccm-badge','title'),pg.get_attribute('#ccm-badge','title'));c.close()
    pg,c=open_(b,tree(age=10));s=sent(pg);chk('10 天前照送',len(s)==1,s);c.close()
    # 5 同一串兩個分頁：只有一邊送
    ctx=b.new_context();put(tree())
    pa,_=open_(b,tree(),ctx=ctx,wait=0);pb,_=open_(b,tree(),ctx=ctx,wait=0);pa.wait_for_timeout(5000)
    n=len(sent(pa))+len(sent(pb));chk('兩個分頁只送一次',n==1,[sent(pa),sent(pb)]);ctx.close()
    # 5b 別的分頁拿著鎖（還沒過期）：這邊不送
    pg,c=open_(b,tree(),"localStorage.setItem('ccm:lock:%s',JSON.stringify({tab:'other',t:Date.now()}))"%CID)
    chk('別的分頁拿著鎖不送',sent(pg)==[],sent(pg));c.close()
    # 6 選單：顯示狀態、按了切換、其他分頁同步
    ctx=b.new_context()
    pa,_=open_(b,tree(),MENU+"localStorage.setItem('ccm:paused','true')",ctx=ctx);pb,_=open_(b,tree(),MENU,ctx=ctx)
    chk('選單顯示暫停中',pa.evaluate('window.__menu[window.__menu.length-1][0]')=='恢復自動觸發（目前暫停中）',pa.evaluate('window.__menu.map(x=>x[0])'))
    pa.evaluate('window.__menu[window.__menu.length-1][1]()');pa.wait_for_timeout(800)
    chk('選單切換',pa.evaluate("localStorage.getItem('ccm:paused')")=='false' and pa.evaluate('window.__menu[window.__menu.length-1][0]')=='暫停自動觸發')
    chk('另一個分頁同步（恢復）',pb.evaluate('window.__menu[window.__menu.length-1][0]')=='暫停自動觸發' and '暫停' not in pb.get_attribute('#ccm-badge','title'),pb.evaluate('window.__menu.map(x=>x[0])'))
    pa.evaluate('window.__menu[window.__menu.length-1][1]()');pa.wait_for_timeout(800)
    chk('另一個分頁同步',pb.evaluate('window.__menu[window.__menu.length-1][0]')=='恢復自動觸發（目前暫停中）' and '暫停' in pb.get_attribute('#ccm-badge','title'),pb.evaluate('window.__menu.map(x=>x[0])'));ctx.close()
    b.close()
bad=[k for k,v in res.items() if not v]
print('ALL PASS' if not bad else 'FAILED: '+', '.join(bad))
sys.exit(1 if bad else 0)
