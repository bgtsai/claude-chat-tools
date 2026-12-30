# v0.19.0 設定跨瀏覽器同步：假的 GitHub（照 sha 回 409／422／401／404）＋兩個真的獨立瀏覽器（Chromium 與 Firefox），不連真的網路。
# 用法：python3 test_sync.py ../ClaudeChatTools.user.js [壞版名稱 [截圖資料夾]]（先 python3 server.py &）；壞版清單在 MUT，值是（原文, 改壞, 應該失敗的那一項）
import base64,json,os,re,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'nofresh':("        await syncFresh();\n        return !gate();","        return !gate();",'自動動作前先抓到暫停'),
 'nogate':("        await syncFresh();\n        return !gate();","        await syncFresh();\n        return true;",'自動動作前先抓到暫停'),
 'openone':("out['open:' + id] = { v: op[id]","out['opening'] = { v: op[id]",'開場白逐個 Project 同步'),
 'opensize':("Array.from(bytes, b => String.fromCharCode(b)).join('')","String.fromCharCode(...bytes)",'很長的開場白也能上傳'),
 'older':("|| local[k].at > R.at)","|| true)",'改一邊另一邊跟著變'),
 'nostamp':("save('opt', o); syncStamp(k);","save('opt', o);",'改一邊另一邊跟著變'),
 'nopausestamp':("save('paused', !!v); syncStamp('paused');","save('paused', !!v);",'暫停也同步'),
 'conflict':("if (r.status === 409 ||","if (false ||",'同時寫入不會互相蓋掉'),
 'unknown':("const out = Object.assign({}, remote);","const out = {};",'看不懂的欄位原樣保留'),
 'badfile':("if (!doc || doc.format !== SYNC.FORMAT ||","if (!doc ||",'看不懂的檔案不覆寫'),
 'public':("if (JSON.parse(r.responseText).private !== true)","if (false)",'公開 repo 擋下'),
 'debounce':("PUSH_MS: 500,","PUSH_MS: 0,",'連改 20 次只傳一兩次'),
 'auth':("!SYNC_TRANSIENT.includes(e)); };","false); };",'權杖失效不追打'),
 'rate':("(e === 'rate' ? Date.now() < until","(e === 'rate' ? false",'限流時不追打'),
 'allow':("thr: v => THR_OPTS.includes(v),","thr: v => THR_OPTS.includes(v), autoAllow: isBool,",'自動允許授權與權杖不上傳'),
 'joinpause':("if (isPaused() && !load('optAt', {}).paused) syncStamp('paused');","",'連上同步不會解除原本的暫停'),
 'again':("if (syncRun) { syncAgain = true; return syncRun; }","if (syncRun) return syncRun;",'上傳中再改也會傳'),
 'lease':("if (v && v.tab !== TAB && now - v.t < SYNC.LEASE_MS) return;","",'定時抓只由一個分頁做'),
 'newpublic':('&visibility=private','','沒連線時說明資料存哪、怎麼準備'),
 'focus':("if (keep && keep[0].isConnected)","if (false)",'重畫面板不打斷輸入'),
}
want=None
if len(sys.argv)>2 and sys.argv[2] not in ('','-'):
    a,b,want=MUT[sys.argv[2]]; assert SRC.count(a)==1,(sys.argv[2],SRC.count(a)); SRC=SRC.replace(a,b)
SHOT=sys.argv[3] if len(sys.argv)>3 else ''
assert re.search(r'@version\s+(\S+)',SRC)[1]==re.search(r"TOOLS_VERSION = '(.+?)'",SRC)[1],'標頭與面板的版本號不一致'
QUICK=SRC.replace('POLL_MS: 30000','POLL_MS: 1500'); assert QUICK!=SRC
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767';TOKEN='github_pat_TESTtoken1234';REPO='me/data'
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=body.encode(),method='POST')).read()
class GH:
    def __init__(s): s.text=None;s.sha=0;s.log=[];s.mode='';s.private=True;s.before=None;s.after=None
    @property
    def items(s): return json.loads(s.text)['items']
    def set(s,items,**k): s.text=json.dumps({'format':'claude-chat-tools-sync','version':1,'items':items,**k});s.sha+=1
    def puts(s): return sum(q['method']=='PUT' for q in s.log)
    def __call__(s,q):
        s.log.append(q);R=lambda st,b,h='':{'status':st,'responseText':json.dumps(b),'responseHeaders':h}
        if s.mode=='offline': return None
        if s.mode=='rate': return R(403,{},'retry-after: 120\r\n')
        if q['auth']!='Bearer '+TOKEN or s.mode=='auth': return R(401,{})
        p=q['url'].split('github.com')[1].split('?')[0]
        if p=='/repos/'+REPO: return R(200,{'private':s.private})
        if p!='/repos/'+REPO+'/contents/claude-chat-tools.json': return R(404,{})
        if q['method']=='GET': return R(404,{}) if s.text is None else R(200,{'sha':'s%d'%s.sha,'content':base64.encodebytes(s.text.encode()).decode()})
        if s.before: f=s.before;s.before=None;f()
        b=json.loads(q['data'])
        if s.text is not None and not b.get('sha'): return R(422,{'message':'sha'})
        if s.text is not None and b['sha']!='s%d'%s.sha: return R(409,{})
        s.text=base64.b64decode(b['content']).decode();s.sha+=1
        if s.after: f=s.after;s.after=None;f()
        return R(200,{})
SHIM='''(()=>{window.GM_getValue=(k,d)=>{const v=localStorage.getItem('gm:'+k);return v==null?d:JSON.parse(v)};window.GM_setValue=(k,v)=>localStorage.setItem('gm:'+k,JSON.stringify(v));
window.GM_registerMenuCommand=()=>1;window.GM_unregisterMenuCommand=()=>{};
window.GM_xmlhttpRequest=q=>{window.__gh({method:q.method,url:q.url,data:q.data||'',auth:q.headers.Authorization}).then(r=>r?q.onload(r):q.onerror({}))}})();'''
res={}
class Caught(Exception): pass
def chk(k,v,info=''):
    res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
    if want==k and not v: raise Caught
def op(b,gh,ls={},cfg=True,src=SRC,dark=False,ctx=None):
    c=ctx or b.new_context(viewport={'width':1200,'height':1400},color_scheme='dark' if dark else 'light')
    if not ctx: c.expose_function('__gh',gh)
    pg=c.new_page();pg.set_default_timeout(5000);pg.goto(BASE+'/mode/x') if not ctx else None
    if not ctx:
        ls={'ccm:'+k:v for k,v in ls.items()}
        if cfg: ls['gm:sync']={'repo':REPO,'token':TOKEN}
        pg.evaluate("o=>{for(const k in o)localStorage.setItem(k,JSON.stringify(o[k]))}",ls)
    pg.add_init_script(SHIM+src);post('/x',TREE);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(1800);return pg
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"stop_reason":'end_turn' if snd=='assistant' else None,"content":[{"type":"text","text":txt}],"attachments":[]});prev="u%d"%i
    return json.dumps({"current_leaf_message_uuid":prev,"chat_messages":out})
CTX='## Context Usage\n\n**Model:** x  \n**Tokens:** 300k / 1m (30%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | 150k | 15% |\n'
IDLE=T(('human','a'*350000),('human','/context'),('assistant',CTX),('human','做吧'),('assistant','好'))
CONT=T(('human','a'*350000),('human','/context'),('assistant',CTX),('human','做吧'),('assistant','好\n〔續做〕下一批：第②批；預估 1 萬；剩 2 批（含這批）'))
TREE=IDLE
opts=lambda p:p.evaluate('window.__ccmOpts()')
paused=lambda p:p.evaluate("localStorage.getItem('ccm:paused')==='true'")
sent=lambda p:p.evaluate('window.__sent||[]')
focus=lambda p:(p.evaluate("()=>{const s=JSON.parse(localStorage.getItem('gm:syncStatus')||'{}')||{};if(s.okAt){s.okAt=1;localStorage.setItem('gm:syncStatus',JSON.stringify(s))}window.dispatchEvent(new Event('focus'))}"),p.wait_for_timeout(1200))
def pick(p,sec,v): p.evaluate("([s,v])=>{if(!document.querySelector('.ccm-panel'))document.querySelector('#ccm-badge').click();document.querySelector('.ccm-sec-'+s+' [data-v=\"'+v+'\"]').click()}",[sec,v])
close=lambda *ps:[p.context.close() for p in ps]
IT=lambda v,at:{'v':v,'at':at}
def run(cr,ff):
    global TREE
    gh=GH();a=op(cr,gh);f=op(ff,gh)
    chk('第一次建立檔案',gh.text is not None and gh.items['thr']['v']==0.5,gh.text)
    pick(a,'cont','0.55');a.wait_for_timeout(1500);focus(f)
    chk('改一邊另一邊跟著變',opts(f)['thr']==0.55 and gh.items['thr']['v']==0.55,[opts(f),gh.text])
    # v0.23.0 開場白：兩邊各改不同的 Project 都留著；清空也會同步、不會被舊內容補回來
    st=lambda p,i,t:p.evaluate("([i,t])=>__ccmOpening.set(i,t)",[i,t]);gt=lambda p,i:p.evaluate("i=>__ccmOpening.get(i)",i)
    st(a,'p1','甲的開場白');st(f,'p2','乙的開場白');a.wait_for_timeout(1500);f.wait_for_timeout(1500);focus(a);focus(f)
    chk('開場白逐個 Project 同步',all(gt(x,'p1')=='甲的開場白' and gt(x,'p2')=='乙的開場白' for x in (a,f)),gh.text)
    st(f,'p1','');f.wait_for_timeout(1500);focus(a);focus(f);chk('清空開場白也同步',gt(a,'p1')=='' and gt(f,'p1')=='' and gt(a,'p2')=='乙的開場白',gh.text)
    [st(a,'L%d'%i,'長'*20000) for i in range(6)];a.wait_for_timeout(2500);chk('很長的開場白也能上傳',len(gh.items.get('open:L5',{}).get('v',''))==20000,a.evaluate("localStorage['gm:syncStatus']"));[st(a,'L%d'%i,'') for i in range(6)];a.wait_for_timeout(1500)
    pick(f,'cont','draft');pick(a,'cont','0.55');a.wait_for_timeout(1500);f.wait_for_timeout(1500);focus(a);focus(f)
    chk('同時改不同項目兩邊都留著',all(opts(x)['thr']==0.55 and opts(x)['onStop']=='draft' for x in (a,f)),[opts(a),opts(f)])
    a.evaluate('__ccmPause(true)');a.wait_for_timeout(1500);focus(f);chk('暫停也同步',paused(f));f.evaluate('__ccmPause(false)');f.wait_for_timeout(1500);focus(a);chk('恢復也同步',not paused(a))
    a.evaluate("()=>{const o=JSON.parse(localStorage.getItem('ccm:opt'));}");a.click('.ccm-sec-allow [role=switch]');a.wait_for_timeout(1500);focus(f)
    chk('自動允許授權與權杖不上傳',opts(a)['autoAllow'] and not opts(f)['autoAllow'] and 'autoAllow' not in gh.items and TOKEN not in gh.text,gh.text)
    n=gh.puts()
    a.evaluate("async()=>{for(let i=0;i<20;i++){document.querySelector('.ccm-sec-cont [data-v=\"'+['0.55','0.5'][i%2]+'\"]').click();await new Promise(z=>setTimeout(z,60))}}");a.wait_for_timeout(1800)
    chk('連改 20 次只傳一兩次',1<=gh.puts()-n<=2 and gh.items['thr']['v']==0.5,gh.puts()-n)
    # 另一個瀏覽器在抓完之後、寫入之前先寫了
    def other(): d=json.loads(gh.text);d['items']['lang']=IT('en',9e12);gh.text=json.dumps(d);gh.sha+=1
    gh.before=other;pick(a,'cont','0.55');a.wait_for_timeout(2500)
    chk('同時寫入不會互相蓋掉',gh.items['thr']['v']==0.55 and gh.items.get('lang',{}).get('v')=='en' and opts(a)['lang']=='en',gh.text)
    # 上傳中再改（PUT 還沒回來時改）：傳完再傳一次
    a.evaluate("localStorage.setItem('ccm:syncPoll',JSON.stringify({tab:'z',t:9e15}))")   # 定時抓先交給別的分頁，免得剛好補上
    a.evaluate("()=>{const g=GM_xmlhttpRequest;let n=0;window.GM_xmlhttpRequest=q=>{if(q.method==='PUT'&&!n++){const l=q.onload;q={...q,onload:r=>{document.querySelector('.ccm-sec-cont [data-v=\"0.55\"]').click();setTimeout(()=>l(r),900)}}}g(q)}}")
    pick(a,'cont','0.5');a.wait_for_timeout(3500);chk('上傳中再改也會傳',gh.items['thr']['v']==0.55,gh.items);close(a,f)
    # 較新版寫的欄位、值
    gh=GH();gh.set({'future':IT('x',5),'thr':IT(0.9,9e12),'onStop':IT('archive',7)},extra=1);a=op(cr,gh);pick(a,'cont','handoff');a.wait_for_timeout(1500);d=json.loads(gh.text)
    chk('看不懂的欄位原樣保留',d['extra']==1 and d['items'].get('future')==IT('x',5) and d['items'].get('thr')==IT(0.9,9e12) and d['items']['onStop']['v']=='handoff' and opts(a)['thr']==0.5,gh.text);close(a)
    gh=GH();gh.text='{"version":1,"items":{}}';a=op(cr,gh);pick(a,'cont','0.55');a.wait_for_timeout(1500);chk('看不懂的檔案不覆寫',gh.text=='{"version":1,"items":{}}',gh.text)
    chk('失敗在面板看得到','沒有覆寫' in a.inner_text('.ccm-sec-sync'),a.inner_text('.ccm-sec-sync'));close(a)
    # 錯誤與補傳
    gh=GH();gh.set({});a=op(cr,gh);gh.mode='offline';pick(a,'cont','0.55');a.wait_for_timeout(1500);chk('斷網時本機照用',opts(a)['thr']==0.55 and '連不上' in a.inner_text('.ccm-sec-sync'))
    gh.mode='';a.evaluate("window.dispatchEvent(new Event('online'))");a.wait_for_timeout(1200);focus(a);chk('恢復連線補傳',gh.items['thr']['v']==0.55,gh.text)
    for m,k in (('auth','權杖失效不追打'),('rate','限流時不追打')):
        gh.mode=m;focus(a);n=len(gh.log);[focus(a) for _ in range(3)];chk(k,len(gh.log)==n and a.evaluate("JSON.parse(localStorage['gm:syncStatus']).error")==m,[len(gh.log)-n]);gh.mode='';a.evaluate("localStorage.setItem('gm:syncStatus','{}')")
    close(a)
    # 自動動作前先抓：別的瀏覽器剛按暫停，這邊還不知道
    late=SRC.replace('whenReady(() => syncNow());','').replace("window.addEventListener('focus', syncBack);",'').replace("document.addEventListener('visibilitychange', syncBack);",'')
    TREE=CONT
    for b in (cr,ff):
        gh=GH();gh.set({'paused':IT(True,9e12)});a=op(b,gh,src=late);a.wait_for_timeout(5000);chk('自動動作前先抓到暫停',sent(a)==[] and paused(a),[sent(a),paused(a)]);close(a)
        gh=GH();gh.set({});a=op(b,gh,src=late);a.wait_for_timeout(5000);chk('沒暫停照常續做',len(sent(a))==1,sent(a));close(a)
    gh=GH();gh.mode='offline';a=op(cr,gh,src=late);a.wait_for_timeout(5000);chk('抓不到不擋自動流程',len(sent(a))==1,sent(a));close(a)
    gh=GH();a=op(cr,gh,cfg=False);a.wait_for_timeout(4000);chk('沒設定就不連線',gh.log==[] and len(sent(a))==1,[gh.log,sent(a)]);close(a)
    TREE=IDLE
    # 定時抓：兩個分頁只由一個做，沒有焦點也會更新
    gh=GH();gh.set({});a=op(cr,gh,src=QUICK);a2=op(cr,gh,src=QUICK,ctx=a.context);gh.set({'thr':IT(0.55,9e12)});n=len(gh.log);a.wait_for_timeout(6200)
    chk('定時抓會更新、同瀏覽器的分頁也跟上',opts(a)['thr']==0.55 and opts(a2)['thr']==0.55,[opts(a),opts(a2)]);chk('定時抓只由一個分頁做',len(gh.log)-n<=5,len(gh.log)-n);close(a)
    # 從面板連線
    for b,dark in ((cr,False),(ff,True)):
        gh=GH();gh.set({'thr':IT(0.55,5),'paused':IT(False,5)});a=op(b,gh,ls={'paused':True},cfg=False,dark=dark);a.click('#ccm-badge');a.wait_for_timeout(300)
        a.click('.ccm-sync-repo');a.keyboard.type('https://github.com/me/da');a.evaluate("__ccmPause(true);localStorage.removeItem('ccm:optAt')");a.keyboard.type('ta')
        chk('重畫面板不打斷輸入',a.input_value('.ccm-sync-repo')=='https://github.com/me/data',a.input_value('.ccm-sync-repo'))
        t=a.inner_text('.ccm-sec-sync');L=a.evaluate("[...document.querySelectorAll('.ccm-sync-step a')].map(x=>x.href+' '+x.target)")
        chk('沒連線時說明資料存哪、怎麼準備','自己的 GitHub 私人 repo' in t and a.locator('.ccm-sync-step').count()==3 and len(L)==2 and 'github.com/new?' in L[0] and 'visibility=private' in L[0] and 'personal-access-tokens/new?' in L[1] and 'contents=write' in L[1] and all(x.endswith('_blank') for x in L),[t,L])
        if SHOT: a.locator('.ccm-sec-sync').scroll_into_view_if_needed();a.screenshot(path=SHOT+'/off-%s.png'%b.browser_type.name)
        a.click('.ccm-sync-go');a.wait_for_timeout(300);chk('沒填權杖會提示','請填' in a.inner_text('.ccm-sec-sync'))
        a.fill('.ccm-sync-token','wrong');a.click('.ccm-sync-go');a.wait_for_timeout(700);chk('權杖錯會提示、不存下來','權杖無效' in a.inner_text('.ccm-sec-sync') and a.evaluate("localStorage.getItem('gm:sync')") is None)
        gh.private=False;a.fill('.ccm-sync-token',TOKEN);a.click('.ccm-sync-go');a.wait_for_timeout(700);chk('公開 repo 擋下','公開' in a.inner_text('.ccm-sec-sync'),a.inner_text('.ccm-sec-sync'));gh.private=True
        a.click('.ccm-sync-go');a.wait_for_timeout(1000);t=a.inner_text('.ccm-sec-sync');chk('連線成功、套用遠端設定','已同步' in t and TOKEN not in t and 'me/data' in t and opts(a)['thr']==0.55,t)
        chk('連上同步不會解除原本的暫停',paused(a) and gh.items['paused']['v'] is True,gh.text)
        if SHOT: a.locator('.ccm-sec-sync').scroll_into_view_if_needed();a.screenshot(path=SHOT+'/on-%s.png'%b.browser_type.name)
        chk('連線後收起步驟',a.locator('.ccm-sync-step').count()==0 and '門檻、停下來時' in t,t)
        a.click('.ccm-sync-stop');a.wait_for_timeout(300);n=len(gh.log);focus(a);chk('停止後不再連線',len(gh.log)==n and a.locator('.ccm-sync-go').count()==1)
        chk('權杖不放網頁讀得到的地方',a.evaluate("Object.entries(localStorage).every(([k,v])=>k.startsWith('gm:')||!v.includes('%s'))"%TOKEN));close(a)
with sync_playwright() as p:
    cr=p.chromium.launch();ff=p.firefox.launch()
    try: run(cr,ff)
    except Caught: print('抓到');os._exit(0)
    cr.close();ff.close()
if want: print('沒抓到');sys.exit(1)
print('全部通過' if all(res.values()) else '有失敗');sys.exit(0 if all(res.values()) else 1)
