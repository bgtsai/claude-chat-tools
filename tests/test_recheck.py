# v0.11.0：中斷恢復／久未動作後重新實測、用量高時每 20 次工具呼叫實測、壓縮紀錄。
# 用法：python3 test_recheck.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'no_gap':[('            || (calib && gapBetween(trunk, calib.idx, trunk.length));','            ;')],
 'no_log':[('        const lastCompact = logCompactions(cid, trunk, cals);','        const lastCompact = null;')],
 'no_resume_word':[("isAutoReset(textOf(m))","false")],
}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
import time;T0=time.time()-7200
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
CTX=lambda tot,msg:'## Context Usage\n\n**Model:** x  \n**Tokens:** %s / 1m (40%%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | %s | 26.9%% |\n'%(tot,msg)
def T(*ms):
    """每則 (sender, text, 分鐘, 工具呼叫數)；分鐘＝建立時間（從 2 小時前起算；寫死日期的話，14 天後會被「太舊不自動」擋住）"""
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,m in enumerate(ms):
        snd,txt=m[0],m[1];mi=m[2] if len(m)>2 else i;k=m[3] if len(m)>3 else 0
        c=[{"type":"text","text":txt}]+[{"type":"tool_use","input":{}} for _ in range(k)]
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":c,"attachments":[],
                    "created_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime(T0+mi*60))});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def put(t): urllib.request.urlopen(urllib.request.Request(BASE+'/x',data=json.dumps(t).encode(),method='POST')).read()
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
def page(p,name,tree):
    put(tree);b=getattr(p,name).launch();pg=b.new_context().new_page()
    pg.goto(BASE+'/mode/x');put(tree);pg.add_init_script(SRC)
    pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(4000);return b,pg
sent=lambda pg:pg.evaluate('window.__sent||[]')
X='a'*350000
def cal(tot,msg,t0): return (('human','/context',t0),('assistant',CTX(tot,msg),t0))
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    # 1. 實測之後兩則訊息隔了 30 分鐘（額度用完或離開）→ 下一輪結束就實測
    b,pg=page(p,name,T(('human',X,0),*cal('300k','150k',1),('human','做',2),('assistant','好',3,5),('human','回來了',40),('assistant','好',41,2)))
    chk('隔 30 分鐘後實測',sent(pg)==['/context'],sent(pg));b.close()
    b,pg=page(p,name,T(('human',X,0),*cal('300k','150k',1),('human','做',2),('assistant','好',3,5),('human','回來了',25),('assistant','好',26,2)))
    chk('隔 22 分鐘不實測',sent(pg)==[],sent(pg));b.close()
    # 2. 腳本代送的「額度已重置，繼續」→ 下一輪結束就實測（時間沒隔很久也算）
    b,pg=page(p,name,T(('human',X,0),*cal('300k','150k',1),('assistant','做到一半',3,5),('human','〔自動〕額度已重置，繼續。',5),('assistant','好',6,2)))
    chk('額度重置繼續後實測',sent(pg)==['/context'],sent(pg));b.close()
    # 3. v0.11.0 拿掉「用量高時每 20 次」：仍是 40 次
    b,pg=page(p,name,T(('human',X,0),*cal('550k','400k',1),('human','做',2),('assistant','好',3,20)))
    chk('用量高 20 次也不實測',sent(pg)==[],sent(pg));b.close()
    # 門檻選項與舊設定改用新預設
    b,pg=page(p,name,T(('human',X,0),*cal('300k','150k',1),('assistant','好',2)))
    pg.evaluate("localStorage.setItem('ccm:opt',JSON.stringify({thr:0.8}))")
    chk('舊的 80% 改用 50%',pg.evaluate("window.__ccmOpts&&window.__ccmOpts().thr")==0.5,pg.evaluate("window.__ccmOpts&&window.__ccmOpts().thr"))
    pg.click('#ccm-badge');pg.wait_for_timeout(300)
    segs=pg.evaluate("[...document.querySelectorAll('.ccm-sec-cont .ccm-seg')[0].querySelectorAll('button')].map(x=>x.textContent)")
    chk('門檻選項 50～65%',segs==['50%','55%','60%','65%'],segs);b.close()
    # 4. 壓縮紀錄：壓縮前 576k，之後 37 次工具呼叫、中間隔 40 分鐘，壓縮後實測 205k
    b,pg=page(p,name,T(('human',X,0),*cal('576k','430k',1),('human','做',2),('assistant','好',3,37),('human','再做',45),('assistant','好',46),*cal('205k','58k',47),('assistant','好',48)))
    lg=pg.evaluate("JSON.parse(localStorage.getItem('ccm:compactLog')||'[]')")
    e=lg[-1] if lg else {}
    chk('壓縮紀錄',len(lg)==1 and e.get('before')==576000 and e.get('after')==205000 and e.get('tools')==37 and e.get('gap') is True,lg)
    pg.click('#ccm-badge');pg.wait_for_timeout(300)
    txt=pg.inner_text('.ccm-panel')
    chk('面板顯示上次壓縮','上次壓縮：壓縮前最後實測 57.6 萬' in txt and '37 次工具呼叫' in txt and '中斷' in txt,txt[-200:])
    pg.evaluate("fetch('/v1/code/sessions/cse_TEST')");pg.wait_for_timeout(3500)
    chk('同一次壓縮只記一筆',len(pg.evaluate("JSON.parse(localStorage.getItem('ccm:compactLog')||'[]')"))==1);b.close()
print('全部通過' if all(res.values()) else '有失敗')
