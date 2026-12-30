# v0.19.2：伺服器用量讀數異常（0、沒有壓縮分界卻大減）不採用，壓縮只認 after_boundary。
# 用法：python3 test_usage_guard.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={   # 壞版名稱：(改法, 應該失敗的那一項)
 'zero_ok':("if (!(su.used > 0)) return 'bad';","",'第一次就讀到 0 用估算'),
 'guess30':("if (!su.st && su.b && su.b !== prev.b) { localStorage","if (true) { localStorage",'大減但沒有分界：不算壓縮'),
 'no_branch':("if (!prev || branched || ","if (!prev || ",'換分支照樣採用'),
 'never_accept':("if (trunk.length >= low.n + 2 && ","if (false && ",'走完一輪還是低就採用'),
 'accept_now':("trunk.length >= low.n + 2 && last","trunk.length >= low.n && last",'同一則再讀還是低：不採用'),
 'auto_in_doubt':("if (state.last && state.last.doubt) { trace('doubt'); return; } // v0.19.2","// v0.19.2",'可疑時不自動交接'),
 'no_retry':("        if (doubt) retryUsage(cid, state.leaf);\n","",'畫面不動也會自己重讀回來'),
 'retry_forever':("suTry.n >= CFG.SU_RETRY_MAX","suTry.n >= 99",'最多重讀 3 次'),
 'store_bad':("su && !doubt ? logServerCompaction","su ? logServerCompaction",'異常值不存'),
 'use_bad':("!doubt ? su.used : onTrunk","true ? su.used : onTrunk",'讀到 0 用上次的值＋新增'),
 'no_lag':("const b = lag ? prev.b : su.b;","const b = su.b;",'等過之後才降也算壓縮'),
 'no_label':("doubt ? '估算（伺服器這次的數字異常）' : ","",'面板寫估算'),
}
WANT=None
if len(sys.argv)>2:
    a,b,WANT=MUT[sys.argv[2]]; assert SRC.count(a)==1,(SRC.count(a),a); SRC=SRC.replace(a,b)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
Q=('human','做');A=('assistant','好')
def T(*ms,tag=''):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt) in enumerate(ms):
        u="u%d%s"%(i,tag);m={"uuid":u,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[]}
        if snd=='assistant': m['stop_reason']='end_turn'
        out.append(m);prev=u
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
SESS=lambda used,b='':{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used,**({'after_boundary':b} if b else {})}}}}
res={}
def chk(k,v,info=''):
    res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
    if WANT==k and not v: print('反證抓到'); os._exit(0)
def page(p,name,tree,sess,opt=None):
    b=getattr(p,name).launch();pg=b.new_context().new_page();pg.set_default_timeout(6000)
    pg.goto(BASE+'/mode/x');post('/x',tree);post('/sess',sess)
    if opt: pg.evaluate("o=>localStorage.setItem('ccm:opt',JSON.stringify(o))",opt)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(4500);return b,pg
L=lambda pg:pg.evaluate('window.__ccm.last')
sent=lambda pg:pg.evaluate('window.__sent||[]')
log=lambda pg:pg.evaluate("JSON.parse(localStorage.getItem('ccm:compactLog')||'[]')")
su=lambda pg:pg.evaluate("JSON.parse(localStorage.getItem('ccm:su:%s')||'null')"%CID)
def step(pg,tree,*s): post('/x',tree);post('/sess',SESS(*s));pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')");pg.wait_for_timeout(2500)
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    # 1. 使用者中斷後讀到 0（2026-12-16 的數字）
    b,pg=page(p,name,T(Q,A),SESS(438573));step(pg,T(Q,A,('human','字'*3000)),0);l=L(pg)
    chk('讀到 0 用上次的值＋新增',438573<l['C']<460000 and l['doubt'],l['C'])
    chk('異常值不存',su(pg)['used']==438573 and log(pg)==[],[su(pg),log(pg)])
    pg.click('#ccm-badge');pg.wait_for_timeout(300);t=pg.inner_text('.ccm-panel');chk('面板寫估算','估算（伺服器這次的數字異常）' in t,t[-300:])
    pg.keyboard.press('Escape');pg.click('[data-testid=chat-input]');pg.keyboard.type('hi');pg.keyboard.press('Enter');pg.wait_for_timeout(400);s=sent(pg)
    chk('這時送出的標記是估算值',len(s)==1 and ('[ctx 44%' in s[0] or '[ctx 45%' in s[0]),s)
    post('/sess',SESS(452416));pg.wait_for_timeout(7500);l=L(pg)
    chk('重讀到正常值就換回來',l['C']==452416 and not l['doubt'],l['C']);b.close()
    # 2. 一直是 0：最多重讀 3 次，走完好幾輪也不採用
    b,pg=page(p,name,T(Q,A),SESS(400000));step(pg,T(Q,A,Q),0);n=[];pg.on('request',lambda r:'cse_TEST?' in r.url and n.append(1))
    pg.wait_for_timeout(22000);chk('最多重讀 3 次',1<=len(n)<=4,len(n))
    step(pg,T(Q,A,Q,A,Q,A),0);chk('一直是 0 永遠不採用',L(pg)['C']>=400000 and L(pg)['doubt'],L(pg)['C']);b.close()
    # 畫面不動（動了會順便觸發重算，分不出是不是重讀的功勞）：等它安靜下來才把伺服器改回正常
    b,pg=page(p,name,T(Q,A),SESS(400000));step(pg,T(Q,A,Q),0);pg.wait_for_timeout(6500);d=L(pg)['doubt'];post('/sess',SESS(405000));pg.wait_for_timeout(9000)
    chk('畫面不動也會自己重讀回來',d and L(pg)['C']==405000,[d,L(pg)['C']]);b.close()
    b,pg=page(p,name,T(Q,A),SESS(0));l=L(pg);chk('第一次就讀到 0 用估算',l['C']==l['Cest'] and l['doubt'],l['C']);b.close()
    # 3. 大減但沒有壓縮分界（2026-12-10 的數字）
    b,pg=page(p,name,T(Q,A),SESS(416226));step(pg,T(Q,A,Q,A),267820)
    chk('大減但沒有分界：不算壓縮',log(pg)==[] and L(pg)['C']>=416226,[log(pg),L(pg)['C']])
    step(pg,T(Q,A,Q,A),267900);chk('同一則再讀還是低：不採用',L(pg)['doubt'],L(pg)['C'])
    step(pg,T(Q,A,Q,A,Q,A),270000);chk('走完一輪還是低就採用',L(pg)['C']==270000 and log(pg)==[],[L(pg)['C'],log(pg)]);b.close()
    # 4. 小減照樣採用
    b,pg=page(p,name,T(Q,A),SESS(623000));step(pg,T(Q,A,Q),576000);chk('小減照樣採用',L(pg)['C']==576000 and not L(pg)['doubt'] and log(pg)==[],L(pg)['C']);b.close()
    # 5. 真的壓縮：先換分界、用量慢半拍才降（2026-12-16 的數字）
    b,pg=page(p,name,T(Q,A),SESS(633180));step(pg,T(Q,A,Q),633180,'B1');step(pg,T(Q,A,Q,A),220265,'B1');g=log(pg)
    chk('用量慢半拍也記得到壓縮',L(pg)['C']==220265 and len(g)==1 and g[0]['before']==633180 and g[0]['b']=='B1',[L(pg)['C'],g])
    step(pg,T(Q,A,Q,A,Q),100000,'B1');chk('壓縮過的串：同一個分界再大減算異常',L(pg)['doubt'] and len(log(pg))==1,L(pg)['C'])
    step(pg,T(Q,A,Q,A,Q),90000,'B2');chk('第二次壓縮照樣記',len(log(pg))==2 and L(pg)['C']==90000,log(pg));b.close()
    # 分界換了、走完一輪還是沒降：照讀到的用；之後才降也認得出是壓縮
    b,pg=page(p,name,T(Q,A),SESS(633180));step(pg,T(Q,A,Q),633180,'B1');w=L(pg)['doubt'];step(pg,T(Q,A,Q,A,Q,A),640000,'B1');d=L(pg)
    chk('有記號但沒降：先等，走完一輪照讀到的用',w and d['C']==640000 and not d['doubt'],[w,d['C'],d['doubt']])
    step(pg,T(Q,A,Q,A,Q,A,Q,A),200000,'B1');g=log(pg);chk('等過之後才降也算壓縮',len(g)==1 and g[0]['before']==640000 and L(pg)['C']==200000,[g,L(pg)['C']]);b.close()
    # 6. 換分支：對話變短，直接採用
    b,pg=page(p,name,T(Q,A,Q,A),SESS(480000));step(pg,T(Q,A,tag='b'),200000);chk('換分支照樣採用',L(pg)['C']==200000 and log(pg)==[],L(pg)['C']);b.close()
    # 7. 可疑時不動作，正常後照常
    b,pg=page(p,name,T(Q),SESS(499900),{'autoHandoff':True});t=T(Q,('assistant','字'*9000));step(pg,t,0);l=L(pg)
    chk('可疑時不自動交接',sent(pg)==[] and l['pct']>0.5,[sent(pg),l['pct']])
    step(pg,t,520000);s=sent(pg);chk('讀到正常值後照常交接',len(s)==1 and '歸檔' in s[0],s);b.close()
print('全部通過' if all(res.values()) else '有失敗');sys.exit(0 if all(res.values()) else 1)
