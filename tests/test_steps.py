# v0.25.2：每一步的實際用量、途中回報、壓縮要記號與時間都對。用法同 test_log.py（PORT、ENGINES；最後一個參數是壞版）
import json,os,sys,time,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={'same':[],
 'no_steps':[("if (!ev || !ev.step) return su;","return su;")],
 'sum_one':[("evNum(u.input_tokens) + evNum(u.cache_creation_input_tokens) + evNum(u.cache_read_input_tokens)","evNum(u.cache_read_input_tokens)")],
 'helper_too':[("if (!u || p.parent_tool_use_id) continue;","if (!u) continue;")],
 'refetch':[("let cur = ev.desc ? '' : ev.cur;","let cur = '';"),("(first ? CFG.EV_FIRST : CFG.EV_MORE)","CFG.EV_FIRST")],
 'no_wait':[("if (su.wait) return 'wait';","")],
 'no_time':[("su.cmp && su.cmp.t > (prev.st || prev.t)","su.cmp")],
 'no_exact':[("        for (const c of ev.cmps) if (c.pre > 0","        for (const c of ev.cmps) if (false")],
 'step5':[("LIVE_STEP: 0.10","LIVE_STEP: 0.05")],
 'step15':[("LIVE_STEP: 0.10","LIVE_STEP: 0.15")],
 'no_told':[("if (m) save('told:'","if (false) save('told:'")],
 'live_paused':[("const why = gate() || (ownerWait(cid) > 0 ? 'owner' : '')","const why = (ownerWait(cid) > 0 ? 'owner' : '')"),("await syncFresh();\n        return !gate();","await syncFresh();\n        return true;")],
 'live_owner':[("(ownerWait(cid) > 0 ? 'owner' : '')","''")],
 'live_idle':[("|| state.live !== 'running') return;\n        liveBusy","|| false) return;\n        liveBusy"),("if (state.live !== 'running') return;            // 剛好","// 剛好")],
 'live_typing':[("if (!ed || ed.innerText.trim()) return;                            // 使用者在打字","if (!ed) return; clearEd(ed); // 使用者在打字")],
 'no_over':[("over = L.pct >= thr && told < thr","over = false")],
 'room_div':[("ONE_DIV: 3,","ONE_DIV: 2,")],
 'room_max':[("ONE_MAX: 100000,","ONE_MAX: 150000,")],
 'room_min':[("Math.max(CFG.ONE_MIN, left / CFG.ONE_DIV)","left / CFG.ONE_DIV")],
 'room_fixed':[("roomText(L, thr) + tr(","roomText(L, .5) + tr(")],
 'room_end':[("left < CFG.ONE_MIN ? ''","left < 0 ? ''")]}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,(SRC.count(a),a); SRC=SRC.replace(a,b)
SRC=SRC.replace('LIST_MS: 10000','LIST_MS: 1000')
SRC=SRC.replace('setInterval(liveTick, CFG.LIVE_MS);','')   # 測試自己叫，不等 20 秒
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:%s'%os.environ.get('PORT','8767')
NOW=time.time()
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt,*st) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[],**({"stop_reason":st[0]} if st else {})});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
evq=lambda:json.loads(urllib.request.urlopen(BASE+'/evq').read())
iso=lambda s:time.strftime('%Y-%m-%dT%H:%M:%S',time.gmtime(NOW+s))+'.000000Z'
def E(s,used,**k): return {"created_at":iso(s),"payload":{"type":"assistant","message":{"usage":{"input_tokens":3,"cache_creation_input_tokens":2000,"cache_read_input_tokens":used-2003,"output_tokens":500}},**k}}
def CB(s,pre,i='B1',trig='auto'): return {"created_at":iso(s),"payload":{"type":"system","subtype":"compact_boundary","uuid":i,"compact_metadata":{"trigger":trig,"pre_tokens":pre}}}
X=lambda s:{"created_at":iso(s),"payload":{"type":"user","message":{"content":"x"}}}
def ev(data,**k): post('/events',{"data":data,**k})
def SESS(used,b='',lim=0): return {"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used,**({'after_boundary':b} if b else {})},**({'autocompact_state':{'enabled':True,'threshold':lim}} if lim else {})}}}
def LIVE(st,n=[0]): n[0]+=1;post('/list',[{'uuid':CID,'updated_at':str(n[0]),'current_leaf_message_uuid':'u','live_status':st}])
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
def page(p,name,tree,sess,events,ls={},live='idle',**k):
    b=getattr(p,name).launch();pg=b.new_context().new_page();pg.set_default_timeout(6000)
    pg.goto(BASE+'/mode/x');post('/x',tree);post('/sess',sess);ev(events,**k);LIVE(live)
    pg.evaluate("ls=>{for(const k in ls)localStorage.setItem('ccm:'+k,JSON.stringify(ls[k]))}",ls)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(3500);return b,pg
def step(pg,tree,sess,events,**k): post('/x',tree);post('/sess',sess);ev(events,**k);pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')");pg.wait_for_timeout(3000)
def live(pg,events): ev(events);pg.evaluate('window.__ccmLive()');pg.wait_for_timeout(300)
L=lambda pg:pg.evaluate('window.__ccm.last')
sent=lambda pg:pg.evaluate('window.__sent||[]')
get=lambda pg,k:pg.evaluate("k=>JSON.parse(localStorage.getItem('ccm:'+k)||'null')",k)
opt=lambda pg:pg.evaluate('window.__ccmOpts()')
UA={'chromium':'Chrome','firefox':'Firefox'}
Q=('human','做吧');A=('assistant','好了。','end_turn')
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name);me=UA[name];QT=lambda n:('human','做吧\n[ctx %d%%・%d.0萬・%s]'%(n,n,me))
    # 1. 途中的 context_usage 是舊的：用事件的
    base=[X(-900+i*.01) for i in range(1200)]+[E(-600,500000),E(-590,90000,parent_tool_use_id='h1'),X(-580)]
    for desc in (False,True):
        b,pg=page(p,name,T(Q,A),SESS(170000),base,desc=desc);l=L(pg);w='新的在前' if desc else '舊的在前'
        chk('用每一步的實際用量（%s）'%w,l['C']==500000 and l['source']=='伺服器每一步的實際用量',[l['C'],l['source']])
        ev(base+[E(-5,520000)],desc=desc);pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')");pg.wait_for_timeout(3000);q=evq()
        chk('只抓新的（%s）'%w,L(pg)['C']==520000 and len(q)<=6 and sum(x[0] for x in q)<=600 and all(x[0]==100 for x in q),[L(pg)['C'],q]);b.close()
    b,pg=page(p,name,T(Q,A),SESS(170000),base,more=True);chk('一直給下一頁也停得下來',L(pg)['C']==500000,[L(pg)['C'],evq()]);b.close()
    # 2. 壓縮：記號、時間、用量三個都對才算
    e0=[E(-900,500000),E(-600,780000)]
    b,pg=page(p,name,T(Q,A),SESS(780000,'',784000),e0,{'opt':{'autoHandoff':True}})
    step(pg,T(Q,A,Q,A),SESS(780000,'B1',784000),e0+[CB(-60,785585)]);l=L(pg)
    chk('有記號、還沒走下一步：等，不動作',l['verdict']=='wait' and l['doubt'] and sent(pg)==[],[l['verdict'],l['C'],sent(pg)])
    step(pg,T(Q,A,Q,A,Q,A),SESS(780000,'B1',784000),e0+[CB(-60,785585),E(-30,120000)]);l=L(pg);g=get(pg,'compactLog')
    chk('記號與時間都對才算壓縮',l['verdict']=='compact' and l['C']==120000,[l['verdict'],l['C']])
    chk('壓縮點記事件寫的那個數字',len(g)==1 and g[0]['before']==785585 and g[0]['after']==120000 and g[0]['tools']==0,g);b.close()
    b,pg=page(p,name,T(Q,A),SESS(700000),[CB(-5000,300000,'B0'),E(-900,700000)]);step(pg,T(Q,A,Q),SESS(700000),[CB(-5000,300000,'B0'),E(-900,700000),E(-20,200000)])
    chk('用量變少、只有很久以前的記號：不算壓縮',L(pg)['verdict']=='bad',L(pg)['verdict']);b.close()
    old=[E(-9000,600000),CB(-8990,633180,'B1'),E(-8000,100000),E(-7990,300000),CB(-1000,300100,'B2'),E(-900,90000),CB(-800,90100,'B3','manual'),E(-700,80000)]
    b,pg=page(p,name,T(Q,A),SESS(80000,'B3',784000),old,{'opt':{'thr':.6}});o=opt(pg)
    chk('以前壓縮過不影響門檻：選 60% 就用 60%',o['thr']==.6,o);b.close()
    # 3. 途中回報
    run=lambda **k:page(p,name,T(QT(17)),SESS(170000),[E(-300,175000)],k,'running')
    b,pg=run(**{'told:'+CID:.17})
    live(pg,[E(-300,175000),E(-200,262000)]);chk('不到 10% 不回報',sent(pg)==[],sent(pg));chk('標記跟著變新',L(pg)['C']==262000 and '26%' in pg.inner_text('.ccm-meter'),L(pg)['C'])
    live(pg,[E(-300,175000),E(-100,275000)]);s=sent(pg);chk('多 10% 就回報、寫明不是停',len(s)==1 and s[0].startswith('〔自動〕目前用量') and '不是停' in s[0] and '[ctx 28%' in s[0],s)
    live(pg,[E(-300,175000),E(-90,360000)]);chk('回報過從新的起算',len(sent(pg))==1,sent(pg))
    live(pg,[E(-300,175000),E(-80,505000)]);s=sent(pg);chk('到停止門檻：請它收好就停',len(s)==2 and '已經到停止門檻' in s[1],s)
    live(pg,[E(-300,175000),E(-70,515000)]);chk('越過門檻只說一次',len(sent(pg))==2,sent(pg));b.close()
    b,pg=run(**{'told:'+CID:.45});live(pg,[E(-300,175000),E(-200,505000)]);s=sent(pg);chk('剛越過門檻，不到 10% 也說',len(s)==1 and '已經到停止門檻' in s[0],s);b.close()
    b,pg=run(**{'told:'+CID:.17});pg.click('[data-testid=chat-input]');pg.keyboard.type('hi');live(pg,[E(-300,175000),E(-100,275000)])
    chk('使用者在打字不動他的字',sent(pg)==[] and pg.inner_text('[data-testid=chat-input]').strip()=='hi',sent(pg))
    pg.keyboard.press('Enter');pg.wait_for_timeout(500);live(pg,[E(-300,175000),E(-90,300000)]);s=sent(pg);chk('使用者送的那則也算告訴過',len(s)==1 and '[ctx 28%' in s[0],s);b.close()
    b,pg=run(**{'told:'+CID:.17,'paused':True});live(pg,[E(-300,175000),E(-100,275000)]);chk('暫停時不回報',sent(pg)==[],sent(pg));b.close()
    b,pg=page(p,name,T(QT(17)),SESS(170000),[E(-300,175000)],{'told:'+CID:.17},'idle');live(pg,[E(-300,175000),E(-100,275000)]);chk('沒在工作時不回報',sent(pg)==[],sent(pg));b.close()
    b,pg=page(p,name,T(('human','做吧\n[ctx 17%・17.0萬・Safari]')),SESS(170000),[E(-300,175000)],{'told:'+CID:.17},'running');live(pg,[E(-300,175000),E(-100,275000)]);chk('別的瀏覽器負責時這邊不回報',sent(pg)==[],sent(pg));b.close()
    # v0.25.4：離停止門檻還剩多少、一次動作最多多少（數字寫死成定案的公式）
    for used,opts_,want in ((275000,{},'還剩 22.5 萬，一次動作最多 7.5 萬。'),(275000,{'thr':.55},'還剩 27.5 萬，一次動作最多 9.1 萬。'),
                            (180000,{},'還剩 32 萬，一次動作最多 10 萬。'),(455000,{},'還剩 4.5 萬，一次動作最多 2 萬。')):
        b,pg=page(p,name,T(QT(17)),SESS(70000),[E(-300,75000)],{'told:'+CID:.05,'opt':opts_},'running');live(pg,[E(-300,75000),E(-100,used)]);s=sent(pg)
        chk('剩多少、一次最多：用量 %d、門檻 %s'%(used,'%d%%'%round(opts_.get('thr',.5)*100)),len(s)==1 and want in s[0] and '不是停' in s[0],s);b.close()
    b,pg=run(**{'told:'+CID:.35});live(pg,[E(-300,175000),E(-100,485000)]);s=sent(pg)
    chk('剩不到 2 萬：請它收尾，不叫它接著做',len(s)==1 and '剩不到 2 萬' in s[0] and '接著做手上的事' not in s[0] and '〔建議交接〕' in s[0],s);b.close()
post('/list',[])
bad=[k for k in res if not res[k]];print('全部通過' if not bad else '沒過：'+'、'.join(bad));sys.exit(bool(bad))
