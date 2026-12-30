# v0.18.0 兩個瀏覽器同時開同一串：只有最後送訊息的那個瀏覽器自動動作，停太久才由另一個接手；標記附瀏覽器與暫停。
# 用法：python3 test_browsers.py ../ClaudeChatTools.user.js [壞版名稱]；壞版清單在 MUT，值是（原文, 改壞, 應該失敗的那一項）
import json,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'noowner':("if (!o || o.cid !== cid || !o.br || o.br === BROWSER) return 0;","return 0;",'續做只有 Firefox 送'),
 'phone':("i >= 0 && !br; i--","i >= trunk.length - 2 && !br; i--",'手機送的往回找'),
 'nopause':("if (o.paused) return Infinity;","",'那邊暫停就不接手'),
 'running':("if (state.live === 'running') return CFG.TAKEOVER_MS;","",'還在跑不接手'),
 'notake':("const from = rs","return Infinity; const from = rs",'停太久才接手'),
 'early':("o && o.key === key ? o.seen : now","0",'接手前先等'),
 'manual':("if ((state.pendManual && state.pendManual.cid === cid)","if ((false && state.pendManual.cid === cid)",'在另一邊按校正照樣做完'),
 'justsent':("if (load('sentAt:' + cid, 0) > o.t) return 0;","",'剛從這邊送出就換這邊負責'),
 'seen':("            markSeen(cid, trunk[trunk.length - 1]);\n","",'接手也會代送交接'),
 'reset':("rs && rs <= now ? Math.max(o.seen, rs) : o.seen","o.seen",'額度重置後從重置起算'),
 'retry':("otherHolds(cid) || otherBrowser(cid)) return; // v0.9.0","otherHolds(cid)) return; // v0.9.0",'不負責的不補送'),
 'allow':(" || M.otherBrowser(cm[1])) return;",") return;",'不負責的不按授權'),
 'tag':("isPaused() ? [en ? 'paused' : '暫停'] : []","[]",'暫停寫進標記'),
}
want=None
if len(sys.argv)>2:
    a,b,want=MUT[sys.argv[2]]; assert SRC.count(a)==1,(sys.argv[2],SRC.count(a)); SRC=SRC.replace(a,b)
assert SRC.count('TAKEOVER_MS: 180000')==1                       # 定案 3 分鐘
QUICK=SRC.replace('TAKEOVER_MS: 180000','TAKEOVER_MS: 7000')     # 測接手用的短時間
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
CTX='## Context Usage\n\n**Model:** x  \n**Tokens:** 300k / 1m (40%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | 150k | 26.9% |\n'
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=body.encode(),method='POST')).read()
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt) in enumerate(ms):
        out.append({"uuid":"u%d-%d"%(i,len(ms)),"parent_message_uuid":prev,"sender":snd,"stop_reason":'end_turn' if snd=='assistant' else None,"content":[{"type":"text","text":txt}],"attachments":[]});prev=out[-1]["uuid"]
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
put=lambda t:post('/x',json.dumps(t))
CONT='第③批好了。\n〔續做〕下一批：第④批；預估 1 萬；剩 2 批（含這批）'
FF='[ctx 30%・30.0萬・Firefox]'
HEAD=(('human','開始'+'a'*350000),('human','/context'),('assistant',CTX))
cont=lambda tag,*more:T(*HEAD,('human','做吧\n'+tag),*more,('assistant',CONT))
idle=T(*HEAD,('human','做吧\n'+FF),('assistant','好'))
res={}
class Caught(Exception): pass
def chk(k,v,info=''):
    res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
    if want==k and not v: raise Caught
sent=lambda pg:pg.evaluate('window.__sent||[]')
def op(b,src=SRC,pre=''):
    c=b.new_context();pg=c.new_page();pg.set_default_timeout(6000)
    if pre: pg.add_init_script(pre)
    pg.add_init_script(src);pg.goto(BASE+'/chat/'+CID);return pg
def close(*ps):
    for x in ps: x.context.close()
def typ(pg,t): pg.click('[data-testid=chat-input]');pg.keyboard.type(t);pg.keyboard.press('Enter')
def run(cr,ff):
    def both(t,wait=6000,**k):
        put(t);a=op(cr,**k);f=op(ff,**k);a.wait_for_timeout(wait);return a,f,sent(a),sent(f)
    # 誰負責
    a,f,sa,sf=both(cont(FF));chk('續做只有 Firefox 送',sa==[] and len(sf)==1,[sa,sf])
    chk('代送的訊息帶瀏覽器',bool(sf) and sf[0].rstrip().endswith('萬・Firefox]'),sf)
    chk('待命那邊看得到原因','由 Firefox 自動動作' in a.get_attribute('#ccm-badge','title') and '待命' not in f.get_attribute('#ccm-badge','title'))
    a.click('#ccm-badge');a.wait_for_timeout(400);t=a.inner_text('.ccm-sec-pause');chk('面板寫出原因','3 分鐘沒動才由這邊接手' in t and '待命' in t,t);close(a,f)
    a,f,sa,sf=both(cont(FF.replace('Firefox','Chrome')));chk('反過來只有 Chrome 送',len(sa)==1 and sf==[],[sa,sf]);close(a,f)
    a,f,sa,sf=both(cont('[ctx 30% · 300k · Firefox]'));chk('英文標記也認得',sa==[] and len(sf)==1,[sa,sf]);close(a,f)
    a,f,sa,sf=both(cont(FF,('assistant','好'),('human','手機看一下進度')));chk('手機送的往回找',sa==[] and len(sf)==1,[sa,sf]);close(a,f)
    put(cont('[ctx 30%・30.0萬]'));a=op(cr);a.wait_for_timeout(5000);chk('舊標記不限制',len(sent(a))==1,sent(a));close(a)
    a,f,sa,sf=both(T(('human','a'*350000+'\n'+FF),('assistant','好。\n〔量用量〕測試')));chk('〔量用量〕只有一邊送',sa==[] and [x.strip() for x in sf]==['/context'],[sa,sf]);close(a,f)
    # 接手
    put(cont(FF));a=op(cr,QUICK);a.wait_for_timeout(4500);chk('接手前先等',sent(a)==[],sent(a))
    a.wait_for_timeout(8500);chk('停太久才接手',len(sent(a))==1,sent(a));close(a)
    put(cont(FF));a=op(cr,QUICK);a.wait_for_timeout(4000)
    put(cont(FF,('assistant',CONT),('human','〔自動〕繼續（第 1 次）。\n'+FF),('assistant','做到一半')));a.wait_for_timeout(5000)
    chk('對話往下走就不接手',sent(a)==[],sent(a));close(a)
    put(cont(FF[:-1]+'・暫停]'));a=op(cr,QUICK);a.wait_for_timeout(13000);chk('那邊暫停就不接手',sent(a)==[],sent(a));close(a)
    put(cont(FF));a=op(cr,QUICK);a.wait_for_timeout(2500);a.evaluate("Object.defineProperty(window.__ccm,'live',{get:()=>'running',set(){}})");a.wait_for_timeout(11000)
    chk('還在跑不接手',sent(a)==[],sent(a));close(a)
    # 這邊自己起頭的事要做得完
    put(idle);a=op(cr);a.wait_for_timeout(3500);a.click('#ccm-badge');a.wait_for_timeout(400)
    a.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes('校正')).click()");a.wait_for_timeout(2500)
    put(T(*HEAD,('human','做吧\n'+FF),('assistant','好'),('human','/context'),('assistant',CTX)));a.evaluate("void fetch('/v1/code/sessions/cse_TEST')");a.wait_for_timeout(6000)
    s=sent(a);chk('在另一邊按校正照樣做完',len(s)==2 and s[0].strip()=='/context' and s[1].startswith('〔自動〕已校正用量'),s);close(a)
    # 自動允許授權
    CARD="document.body.insertAdjacentHTML('beforeend','<div id=card>要使用工具<div data-approval-allow><button data-approval-primary>允許一次</button></div><button aria-keyshortcuts=Escape>拒絕</button></div>')"
    ON="localStorage.setItem('ccm:opt',JSON.stringify({autoAllow:true}))"
    logs="Object.keys(localStorage).filter(k=>k.startsWith('ccm:allowlog')).length"
    put(idle);a=op(cr,pre=ON);f=op(ff,pre=ON);a.wait_for_timeout(3500)
    for x in (a,f): x.evaluate(CARD)
    a.wait_for_timeout(12000);la,lf=a.evaluate(logs),f.evaluate(logs);chk('不負責的不按授權',la==0,[la,lf]);chk('負責的照樣按授權',lf==1,[la,lf])
    typ(a,'hi');a.wait_for_timeout(11000);n1=a.evaluate(logs)
    chk('剛從這邊送出就換這邊負責',n1==1 and sent(a)[-1].rstrip().endswith('・Chrome]'),[n1,sent(a)]);close(a,f)
    # 補送與重置
    PEND="localStorage.setItem('ccm:pend:%s',JSON.stringify({text:'補送測試',who:'x',after:'',t:1,next:0}))"%CID
    put(idle);a=op(cr,pre=PEND);f=op(ff,pre=PEND);a.wait_for_timeout(3500)
    for x in (a,f): x.evaluate('void window.__ccmRetry(true)')
    a.wait_for_timeout(4500);chk('不負責的不補送',sent(a)==[],sent(a));chk('負責的照樣補送',[x.strip() for x in sent(f)]==['補送測試'],sent(f));close(a,f)
    put(idle);a=op(cr,QUICK.replace('RESEND_AFTER_RESET_MS: 30000','RESEND_AFTER_RESET_MS: 0'));a.wait_for_timeout(3000)
    a.evaluate("window.__ccm.own.seen=Date.now()-60000")
    w=a.evaluate("window.__ccmOwnerWait('%s',Date.now()/1000-1)"%CID);chk('額度重置後從重置起算',w>3000,w);close(a)
    # 到停止門檻的代送交接：接手的那邊要是親眼看到那一輪做完的
    big=CTX.replace('300k','560k').replace('150k','410k')
    over=lambda *m:T(('human','開始'+'a'*350000),('human','/context'),('assistant',big),('human','做吧\n'+FF),*m)
    put(over());a=op(cr,QUICK,pre="localStorage.setItem('ccm:opt',JSON.stringify({autoHandoff:true}))");a.wait_for_timeout(3000);put(over(('assistant','做完了')));a.evaluate("void fetch('/v1/code/sessions/cse_TEST')");a.wait_for_timeout(13000)
    s=sent(a);chk('接手也會代送交接',len(s)==1 and s[0].startswith('〔自動〕請歸檔'),s);close(a)
    # 標記格式
    put(T(*HEAD))
    for b,n in ((cr,'Chrome'),(ff,'Firefox')):
        a=op(b,pre="localStorage.setItem('ccm:paused','true')");a.wait_for_timeout(3500);typ(a,'hi');a.wait_for_timeout(800)
        chk('暫停寫進標記',bool(sent(a)) and sent(a)[0].rstrip().endswith('萬・%s・暫停]'%n),sent(a));close(a)
with sync_playwright() as p:
    cr=p.chromium.launch();ff=p.firefox.launch()
    urllib.request.urlopen(BASE+'/mode/x').read();post('/list','[]')
    post('/usage',json.dumps({"five_hour":{"resets_at":"2020-01-01T00:00:00Z","utilization":5},"seven_day":{"resets_at":"2020-01-02T00:00:00Z","utilization":5}}))
    caught=False
    try: run(cr,ff)
    except Caught: caught=True
    finally: cr.close();ff.close()
if want: print('CAUGHT' if caught else 'NOT CAUGHT',sys.argv[2],want); sys.exit(0 if caught else 1)
bad=[k for k,v in res.items() if not v]
print('ALL PASS' if not bad else 'FAILED: '+', '.join(bad));sys.exit(1 if bad else 0)
