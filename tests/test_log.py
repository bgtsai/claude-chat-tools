# v0.25.0：空白訊息、伺服器的壓縮點、壓縮後不換串、紀錄。用法同 test_await.py（PORT、ENGINES；最後一個參數是壞版）
import zipfile,json,os,sys,time,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={'same':[],
 'keep_hollow':[("vis = raw.filter(m => !hollow(m));","vis = raw;")],
 'hollow_tool':[("(b.type !== 'text' || (b.text || '').trim())","(b.text || '').trim()")],
 'no_limit':[("ac.threshold <= cu.max_tokens ? ac.threshold : 0","false ? 1 : 0")],
 'still_switch':[("if (w && w !== 'manual' && squeezedSince(wAt))","if (false)")],
 'manual_stays':[("if (w && w !== 'manual' && squeezedSince(wAt))","if (w && squeezedSince(wAt))")],
 'hidden_stops':[("            if (!cm || !state.orgId) return;","            if (document.hidden || !cm || !state.orgId) return;"),("            if (!CHAT_RE.test(location.pathname)) return; // v0.25.0","            if (document.hidden || !CHAT_RE.test(location.pathname)) return; // v0.25.0")],
 'no_merge':[("if (l && l.key === key && now - l.e.t < 3600000)","if (false)")],
 'leak':[(".filter(l => FORMATISH.test(l))","")],
 'other_chat':[("(!e.cid || e.cid === cid)","true")],
 'no_purge':[("{ u.delete(); u.continue(); } };\n                c.onsuccess","{ u.continue(); } };\n                c.onsuccess")]}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
SRC=SRC.replace('setTimeout(LOG.purge, 15000)','PAGE.__purge = LOG.purge, PAGE.__log = LOG')
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:%s'%os.environ.get('PORT','8767')
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt,*st) in enumerate(ms):
        c=[] if txt is None else txt if isinstance(txt,list) else [{"type":"text","text":txt}]
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":c,"attachments":[],**({"stop_reason":st[0]} if st else {})});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
def SESS(used,b='',lim=0): return {"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used,**({'after_boundary':b} if b else {})},**({'autocompact_state':{'enabled':True,'threshold':lim}} if lim else {})}}}
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
def page(p,name,tree,sess,ls,wait=4000):
    b=getattr(p,name).launch();pg=b.new_context().new_page()
    pg.goto(BASE+'/mode/x');post('/x',tree);post('/sess',sess)
    pg.evaluate("ls=>{for(const k in ls)localStorage.setItem('ccm:'+k,JSON.stringify(ls[k]))}",ls)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(wait);return b,pg
def step(pg,tree,sess): post('/x',tree);post('/sess',sess);pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')");pg.wait_for_timeout(3500)
sent=lambda pg:pg.evaluate('window.__sent||[]')
opened=lambda pg:pg.evaluate("!!document.querySelector('.cho-toast')&&document.querySelector('.cho-toast').innerText.includes('自動交接沒有執行')")
thr=lambda pg:pg.evaluate('window.__ccmOpts().thr')
log=lambda pg:pg.evaluate('window.__log.text(3)')
Q=('human','做吧');A=('assistant','好了。','end_turn');NIL=('assistant',None);REQ=('human','〔自動〕停：現在 78%。')
op='讀完之後：接續 X。';RDY=('assistant','祕密內文\n〔交接就緒〕開場白 %d 字\n```\n%s\n```'%(len(op),op),'end_turn')
W=lambda k:{'opt':{'autoHandoff':True},'await:'+CID:k,'awaitAt:'+CID:{'t':int(time.time()*1000)-60000,'n':0,'leaf':'u1'}}
su={'su:'+CID:{'used':783000,'t':int(time.time()*1000)-50000,'n':0,'est':10,'h':'u2','b':'A'}}
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    b,pg=page(p,name,T(Q,A,REQ,RDY,NIL),SESS(300000),W('over'));chk('尾端多一則空白：照樣換串',opened(pg));b.close()
    b,pg=page(p,name,T(Q,A,REQ,('assistant',[{'type':'tool_use','name':'x','input':{}}])),SESS(300000),W('over'));chk('只有工具呼叫的不算空白',pg.evaluate('window.__ccm.last.msgs')==4);b.close()
    # 壓縮過、用量低：不換串
    b,pg=page(p,name,T(Q,A,REQ,RDY,NIL),SESS(270000,'B',784000),{**W(1),**su});s=sent(pg);chk('壓縮過又低於門檻：不換串、請它接著做',not opened(pg) and len(s)==1 and '不用換串了' in s[0],[opened(pg),s])
    t=log(pg);chk('紀錄看得出原因',all(x in t for x in ('"hollow":true','"verdict":"compact"','ready:compacted','"used":783000','"threshold":784000')),t[-1500:]);chk('紀錄不含內文','祕密' not in t and '接續 X' not in t and '〔交接就緒〕開場白' in t);b.close()
    b,pg=page(p,name,T(Q,A,REQ,RDY,NIL),SESS(270000,'B',784000),{**W('manual'),**su});chk('使用者自己按交接的照樣換',opened(pg));b.close()
    # 壓縮點與門檻
    R=lambda v:[{'cid':'x','b':'x','before':v,'win':1000000,'tools':0,'src':'伺服器','grow':0}]
    b,pg=page(p,name,T(Q,A),SESS(100000,'',500000),{'opt':{'thr':.65},'compactLog':R(560000)});chk('壓縮點再低也不動使用者選的門檻',thr(pg)==.65,thr(pg));b.close()
    # 合併、別串的不混進來、清舊的
    b,pg=page(p,name,T(Q,A),SESS(100000),{})
    for _ in range(3): step(pg,T(Q,A),SESS(100000))
    t=log(pg);n=sum(1 for l in t.split('\n') if ' check ' in l);chk('一樣的檢查合併（第一次沒有上次的數字，另算一筆）',n<=2 and '×' in t,[n])
    pg.evaluate("""async()=>{const o=indexedDB.open('ccm-log',1);const d=await new Promise(r=>o.onsuccess=()=>r(o.result));const x=d.transaction('log','readwrite');const s=x.objectStore('log');s.put({t:Date.now()-8*864e5,k:'old',cid:'',tab:'x',n:1,d:{}});s.put({t:Date.now(),k:'elsewhere',cid:'99999999',tab:'x',n:1,d:{}});await new Promise(r=>x.oncomplete=r);await window.__purge()}""")
    ks=pg.evaluate("async()=>{const o=indexedDB.open('ccm-log',1);const d=await new Promise(r=>o.onsuccess=()=>r(o.result));const q=d.transaction('log').objectStore('log').getAll();return new Promise(r=>q.onsuccess=()=>r(q.result.map(e=>e.k)))}")
    chk('7 天以前的清掉','old' not in ks and 'elsewhere' in ks,ks);chk('別串的不混進來','elsewhere' not in log(pg))
    # 分頁在背景：頁面自己不要求工作階段，只靠看畫面與對話清單
    B=getattr(p,name).launch();g=B.new_context().new_page();g.goto(BASE+'/mode/x');post('/x',T(Q));post('/sess',SESS(300000))
    LS=lambda st,n:post('/list',[{'uuid':CID,'updated_at':str(n),'current_leaf_message_uuid':'u','live_status':st}])
    post('/slist',{'data':[{'id':'cse_TEST'}]})
    LS('running',1);g.evaluate("ls=>{for(const k in ls)localStorage.setItem('ccm:'+k,JSON.stringify(ls[k]))}",{'opt':{'autoHandoff':True}})
    g.add_init_script("Object.defineProperty(document,'hidden',{get:()=>true});Object.defineProperty(document,'visibilityState',{get:()=>'hidden'});"+SRC);g.goto(BASE+'/chat/'+CID+'?nosess=1');g.wait_for_timeout(12000)
    post('/x',T(Q,('assistant','做完。\n〔續做〕下一批：甲；預估 5 萬；剩 2 批','end_turn')));LS('idle',2);g.wait_for_timeout(14000)
    s=sent(g);chk('分頁在背景也會續做',len(s)==1 and s[0].startswith('〔自動〕繼續'),s);B.close();post('/list',[]);post('/slist',{'data':[]})
    # 面板
    pg.click('.ccm-meter');pg.wait_for_timeout(500);pg.locator('.ccm-log-save').scroll_into_view_if_needed()
    with pg.expect_download() as d: pg.click('.ccm-log-save')
    z=zipfile.ZipFile(d.value.path());bad_=z.testzip();i=z.infolist()[0];body=z.read(i).decode();chk('壓縮檔打得開、有變小',bad_ is None and i.filename.endswith('.txt') and i.compress_size<i.file_size/2 and d.value.suggested_filename.endswith('.zip'),[bad_,i])
    chk('下載得到檔案',d.value.suggested_filename.startswith('claude-chat-tools-log_') and ' check ' in body and '"v":"0.25' in body,d.value.suggested_filename)
    if os.environ.get('SHOT'): pg.screenshot(path=os.environ['SHOT']+'_'+name+'.png')
    b.close()
bad=[k for k in res if not res[k]];print('全部通過' if not bad else '沒過：'+'、'.join(bad));sys.exit(bool(bad))
