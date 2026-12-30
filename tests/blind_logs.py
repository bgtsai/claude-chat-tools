# v0.25：重現以前的問題，只留下紀錄檔（檔名打亂），看紀錄的人要能說出原因。用法：python3 blind_logs.py ../ClaudeChatTools.user.js <輸出資料夾>；答案在 <輸出資料夾>/answer.json，看完才開
import json,os,random,sys,time,urllib.request
from playwright.sync_api import sync_playwright
RAW=open(sys.argv[1],encoding='utf-8').read();OUT=sys.argv[2];os.makedirs(OUT,exist_ok=True)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:%s'%os.environ.get('PORT','8767')
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000";t0=time.time()-900
    for i,(snd,txt,*st) in enumerate(ms):
        at=time.strftime('%Y-%m-%dT%H:%M:%S',time.gmtime(t0+i*60))+'.000000Z'
        out.append({"uuid":"%08d-0000"%i,"parent_message_uuid":prev,"sender":snd,"created_at":at,"content":[] if txt is None else [{"type":"text","text":txt}],"attachments":[],**({"stop_reason":st[0]} if st else {})});prev="%08d-0000"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
SESS=lambda used,lim=784000:{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used},"autocompact_state":{"enabled":True,"threshold":lim}}}}
iso=lambda s:time.strftime('%Y-%m-%dT%H:%M:%S',time.gmtime(time.time()+s))+'.000000Z'
E=lambda s,u:{"created_at":iso(s),"payload":{"message":{"usage":{"input_tokens":3,"cache_read_input_tokens":u-3}}}}
op='讀完之後：接續某個工作，先看交接檔。'
RDY=lambda n:('assistant','好了\n〔交接就緒〕開場白 %d 字\n```\n%s\n```'%(n,op),'end_turn')
Q=('human','做吧\n[ctx 47%・47.0萬・Chrome]');A=('assistant','好了。','end_turn');REQ=('human','〔自動〕請歸檔、準備交接內容\n[ctx 51%・51.0萬・Chrome]')
CONT=('assistant','做完。\n〔續做〕下一批：甲；預估 3 萬；剩 2 批','end_turn')
W={'opt':{'autoHandoff':True},'await:'+CID:'over','awaitAt:'+CID:{'t':int(time.time()*1000)-60000,'n':0,'leaf':'00000001-0000'}}
def run(p,name,case):
    src=RAW.replace('BEAT_MS: 60000','BEAT_MS: 5000').replace('LIST_MS: 10000','LIST_MS: 2000')
    for a,b in case.get('src',[]): assert src.count(a)==1,a;src=src.replace(a,b)
    b=p.chromium.launch();pg=b.new_context().new_page();pg.goto(BASE+'/mode/x');post('/x',case['tree']);post('/sess',case['sess']);post('/list',case.get('list',[{'uuid':CID,'updated_at':'1','current_leaf_message_uuid':'u','live_status':'idle'}]))
    post('/slist',{'data':[{'id':'cse_TEST'}]})
    if case.get('ev'): post('/events',{'data':case['ev']})
    pg.evaluate("ls=>{for(const k in ls)localStorage.setItem('ccm:'+k,JSON.stringify(ls[k]))}",case.get('ls',{'opt':{'autoHandoff':True}}))
    pg.add_init_script(src.replace('return { put, flush, purge, text };','PAGE.__log = { text }; return { put, flush, purge, text };'));pg.goto(BASE+'/chat/'+CID+case.get('q',''));pg.wait_for_timeout(case.get('first',9000))
    if 'then' in case: case['then'](pg);pg.wait_for_timeout(16000)
    open(os.path.join(OUT,name+'.txt'),'w',encoding='utf-8').write(pg.evaluate('window.__log.text(72)'));b.close()
def later(tree,lst=None):
    def f(pg):
        post('/x',tree)
        if lst: post('/list',lst)
    return f
def zero(pg): post('/x',T(Q,A,Q,CONT));post('/sess',SESS(0));pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')")
CASES={
 '空白訊息擋住交接':dict(tree=T(Q,A,REQ,RDY(len(op)),('assistant',None)),sess=SESS(510000),ls=W,src=[("return out.reverse().filter(m => !hollow(m));","return out.reverse();")]),
 '用量讀到 0':dict(tree=T(Q,A),sess=SESS(420000),then=zero),
 '交接字數不對':dict(tree=T(Q,A,REQ,RDY(len(op)+1)),sess=SESS(510000),ls=W),
 '網頁改版，沒有重算':dict(tree=T(Q,A),sess=SESS(300000),q='?nosess=1',list=[],src=[("const n = ((document.body || {}).textContent || '').length;","const n = 100;")],then=later(T(Q,A,Q,CONT)),first=20000),
 '兩個瀏覽器互等（最後一則是另一個送的、那邊暫停）':dict(tree=T(Q,A,('human','做\n[ctx 30%・30.0萬・Firefox・暫停]'),CONT),sess=SESS(300000)),
 '每一步的用量讀不到新的，途中數字是舊的':dict(tree=T(Q),sess=SESS(170000),list=[{'uuid':CID,'updated_at':'1','current_leaf_message_uuid':'u','live_status':'running'}],ev=[E(-4000,170000)],src=[('LIVE_MS: 20000','LIVE_MS: 3000')]),
}
with sync_playwright() as p:
    if len(sys.argv)>3: CASES={k:v for k,v in CASES.items() if any(x in k for x in sys.argv[3].split(','))}
    ks=list(CASES);random.shuffle(ks);ans={}
    for i,k in enumerate(ks): run(p,'case%d'%(i+1),CASES[k]);ans['case%d'%(i+1)]=k
json.dump(ans,open(os.path.join(OUT,'answer.json'),'w'),ensure_ascii=False)
