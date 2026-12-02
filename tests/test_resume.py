# v0.9.0 額度重置後自動接著做＋手動強制換串。用法：python3 test_resume.py ../ClaudeChatTools.user.js [chromium firefox]
import json,sys,urllib.request,datetime
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1]).read().replace('INPUT_STABLE_MS: 60000','INPUT_STABLE_MS: 3000')  # 測試用短一點
ENG=sys.argv[2:] or ['chromium','firefox']
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
CTX=lambda tot,msg:'## Context Usage\n\n**Model:** x  \n**Tokens:** %s / 1m (40%%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | %s | 26.9%% |\n'%(tot,msg)
ISO=lambda sec:(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(seconds=sec)).isoformat()
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,m0 in enumerate(ms):
        snd,txt=m0[0],m0[1];ex=m0[2] if len(m0)>2 else {}
        m={"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[],"created_at":ISO(-600)};m.update(ex)
        out.append(m);prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=body.encode(),method='POST')).read()
put=lambda t:post('/x',json.dumps(t))
USE=lambda u:post('/usage',json.dumps({"five_hour":{"resets_at":"2020-01-01T00:00:00Z","utilization":u},"seven_day":{"resets_at":"2020-01-02T00:00:00Z","utilization":10}}))
HEAD=(('human','開始做'+'a'*350000),('human','/context'),('assistant',CTX('300k','150k')))
RESET="localStorage.setItem('ccm:cfc:reset',String(Math.floor(Date.now()/1000)-60));"
TITLE=lambda t:"document.addEventListener('DOMContentLoaded',()=>{document.querySelector('[data-testid=session-title-split] h2 button').textContent=%s})"%json.dumps(t)
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
sent=lambda pg:pg.evaluate('window.__sent||[]')
def go(b,tree,pre=''):
    put(tree);pg=b.new_context().new_page();pg.goto(BASE+'/mode/x');put(tree)
    pg.add_init_script(RESET+pre);pg.add_init_script(SRC)
    pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(4000);return pg
def resume(pg,w=2500): pg.evaluate('window.__ccmResume()');pg.wait_for_timeout(w)
with sync_playwright() as p:
  for name in ENG:
    print(name);b=getattr(p,name).launch();USE(5)
    pg=go(b,T(*HEAD,('human','幫我做第③批')));resume(pg)
    s=sent(pg);chk('使用者訊息沒回覆 → 送繼續',len(s)==1 and s[0].startswith('〔自動〕額度已重置，繼續。') and '[ctx ' in s[0],s)
    resume(pg);chk('同一次重置只送一次',len(sent(pg))==1,sent(pg));pg.context.close()
    pg=go(b,T(*HEAD,('human','做'),('assistant','做完了。',{'stop_reason':'end_turn'})));resume(pg)
    chk('上一輪正常做完不送',sent(pg)==[],sent(pg));pg.context.close()
    pg=go(b,T(*HEAD,('human','做'),('assistant','做到一半',{'stop_reason':'max_tokens'})));resume(pg)
    chk('回覆不是正常結束 → 送繼續',len(sent(pg))==1,sent(pg));pg.context.close()
    pg=go(b,T(*HEAD,('human','做'),('assistant','做完了。')));resume(pg)
    chk('沒有 stop_reason 的 Claude 回覆不送',sent(pg)==[],sent(pg));pg.context.close()
    # 輸入框有字：沒變 INPUT_STABLE_MS 才送，照使用者送出（附標記）
    pg=go(b,T(*HEAD,('human','做'),('assistant','做完了。',{'stop_reason':'end_turn'})))
    pg.evaluate("document.querySelector('[data-testid=chat-input]').innerText='剛剛被擋的訊息'");pg.wait_for_timeout(700);resume(pg,1000)
    chk('字剛打不送',sent(pg)==[],sent(pg))
    pg.wait_for_timeout(3500);resume(pg,2500);s=sent(pg)
    chk('字沒變就送出輸入框（附標記）',len(s)==1 and s[0].startswith('剛剛被擋的訊息') and '[ctx ' in s[0],s);pg.context.close()
    # v0.10.2：送出後被額度擋住的那則不會是對話樹最後一則 → 靠 cut 記號
    pg=go(b,T(*HEAD,('human','做'),('assistant','做完了。',{'stop_reason':'end_turn'})),"localStorage.setItem('ccm:cut:%s',String(Date.now()-120000));"%CID);resume(pg)
    s=sent(pg);chk('送出後被擋（cut 記號）→ 送繼續',len(s)==1 and s[0].startswith('〔自動〕額度已重置，繼續。'),s)
    chk('送完清掉 cut 記號',pg.evaluate("localStorage.getItem('ccm:cut:%s')"%CID) is None);pg.context.close()
    pg=go(b,T(*HEAD,('assistant','好',{'stop_reason':'end_turn'})),"localStorage.setItem('ccm:sentAt:%s',String(Date.now()-30000));"%CID)
    pg.evaluate("const d=document.createElement('div');d.className='min-w-0 break-words';d.innerHTML='<div class=\"text-sm\">limit</div>';document.body.append(d)");pg.wait_for_timeout(1200)
    chk('送出後 5 分鐘內被擋 → 記 cut',pg.evaluate("+localStorage.getItem('ccm:cut:%s')>0"%CID));pg.context.close()
    pg=go(b,T(*HEAD,('assistant','好',{'stop_reason':'end_turn'})),"localStorage.setItem('ccm:sentAt:%s',String(Date.now()-900000));"%CID)
    pg.evaluate("const d=document.createElement('div');d.className='min-w-0 break-words';d.innerHTML='<div class=\"text-sm\">limit</div>';document.body.append(d)");pg.wait_for_timeout(1200)
    chk('送出很久之後才看到擋住 → 不記 cut',pg.evaluate("localStorage.getItem('ccm:cut:%s')"%CID) is None);pg.context.close()
    pg=go(b,T(*HEAD,('human','重置後才送的',{'created_at':ISO(0)})));resume(pg)
    chk('重置後有新訊息不插手',sent(pg)==[],sent(pg));pg.context.close()
    pg=go(b,T(*HEAD,('human','做')),"localStorage.setItem('ccm:paused','true');");resume(pg)
    chk('暫停時不送',sent(pg)==[],sent(pg));pg.context.close()
    pg=go(b,T(*HEAD,('human','做')),TITLE('(old)X_V2'));resume(pg)
    chk('(old) 不送',sent(pg)==[],sent(pg));pg.context.close()
    USE(100);pg=go(b,T(*HEAD,('human','做')));resume(pg)
    chk('用量還沒恢復不送',sent(pg)==[],sent(pg));pg.context.close();USE(5)
    pg=go(b,T(*HEAD,('human','做')),"localStorage.setItem('ccm:pend:%s',JSON.stringify({text:'〔自動〕x',who:'x',after:'zz',t:1,next:Date.now()+9e6}));"%CID);resume(pg)
    chk('有待補送時交給補送',sent(pg)==[],sent(pg));pg.context.close()
    # 強制換串：讀剪貼簿 → 跳交接確認框
    op='讀完 01 之後：接續 Z。'
    PROJ="document.addEventListener('DOMContentLoaded',()=>{const a=document.createElement('a');a.href='/project/p1';a.textContent='小程式集合';document.querySelector('[data-testid=chat-header]').prepend(a)});"
    pg=go(b,T(*HEAD,('assistant','好')),"Object.defineProperty(navigator,'clipboard',{value:{readText:async()=>%s}});"%json.dumps(op+'\n')+PROJ)
    pg.evaluate('window.__ccmForce()');pg.wait_for_timeout(1000)
    chk('強制換串跳確認框',pg.evaluate("!!document.querySelector('.cho-dialog')&&document.querySelector('.cho-dialog').innerText.includes('接續 Z')"),pg.evaluate("document.querySelector('.cho-dialog')&&document.querySelector('.cho-dialog').innerText"));pg.context.close()
    pg=go(b,T(*HEAD,('assistant','好')),"Object.defineProperty(navigator,'clipboard',{value:{readText:async()=>'  '}});")
    pg.evaluate('window.__ccmForce()');pg.wait_for_timeout(800)
    chk('剪貼簿空的不動作',pg.evaluate("!document.querySelector('.cho-dialog')&&window.__ccm.forceMsg.includes('剪貼簿是空的')"));pg.context.close()
    b.close()
bad=[k for k,v in res.items() if not v]
print('ALL PASS' if not bad else 'FAILED: '+', '.join(bad))
sys.exit(1 if bad else 0)
