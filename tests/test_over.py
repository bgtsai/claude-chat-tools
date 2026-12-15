# v0.16.0：用量到停止門檻就主動請 Claude 歸檔交接（沒寫任何標記也算）、門檻依實測壓縮點自動下調。
# 用法：python3 test_over.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'no_over':[('if (!info) return handleOver(cid, last);','if (!info) return false;')],
 'fire_on_open':[("last.uuid === overSeen[cid] || ","")],
 'ignore_stop':[("NORMAL_STOP.includes(last.stop_reason) && state.live !== 'running'","true")],
 'ignore_switch':[("|| !autoHandoffOn(o) || load('over:' + cid, 0)","|| load('over:' + cid, 0)")],
 'repeat':[("|| load('over:' + cid, 0) || load('await:' + cid, 0)) return false;",") return false;")],
 'no_cap':[("if (cap && cap.thr < o.thr) o.thr = cap.thr;","")],
 'cap_gap':[("!e.gap && ","")],
 'cap_manual':[("!e.manual && ","")],
 'cap_tools':[("e.tools <= CFG.COMPACT_MAX_TOOLS && ","")],
 'cap_src':[("e.src === '伺服器' && ","")],
 'no_floor':[("Math.max(CFG.THR_FLOOR, ","Math.max(0, ")],
 'no_button':[("(M.state.last.switchWorth || M.state.last.over)","M.state.last.switchWorth")],
 'no_manual_mark':[("textOf(m).trim().startsWith('/compact')","false")],
}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt,*st) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[],**({"stop_reason":st[0]} if st else {})});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
SESS=lambda used:{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used}}}}
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
def page(p,name,tree,used,ls):
    b=getattr(p,name).launch();pg=b.new_context().new_page()
    pg.goto(BASE+'/mode/x');post('/x',tree);post('/sess',SESS(used))
    pg.evaluate("ls=>{for(const k in ls)localStorage.setItem('ccm:'+k,JSON.stringify(ls[k]))}",ls)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(4000);return b,pg
sent=lambda pg:pg.evaluate('window.__sent||[]')
poke=lambda pg:(pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')"),pg.wait_for_timeout(3500))
ON={'opt':{'autoHandoff':True}};Q=('human','做吧');A=('assistant','好了。','end_turn')
def step(pg,tree,used): post('/x',tree);post('/sess',SESS(used));poke(pg)
btn=lambda pg:pg.inner_text('.cho-btn').strip()
thr=lambda pg:pg.evaluate('window.__ccmOpts().thr')
LOG=lambda **k:{'cid':'x','idx':1,'before':633180,'after':220265,'win':1000000,'tools':8,'gap':False,'src':'伺服器',**k}
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    b,pg=page(p,name,T(Q),480000,ON)
    step(pg,T(Q,A),499000);chk('門檻以下不動',sent(pg)==[],sent(pg))
    step(pg,T(Q,A,Q,('assistant','做到一半')),520000);chk('這一輪還沒做完不動',sent(pg)==[],sent(pg))
    step(pg,T(Q,A,Q,A),520000);s=sent(pg)
    chk('做完且到門檻：沒有標記也代送交接請求',len(s)==1 and s[0].startswith('〔自動〕請歸檔、準備交接內容') and '用量 52% 已到停止門檻 50%' in s[0] and '還在等使用者回答的問題' in s[0] and pg.evaluate("localStorage['ccm:await:%s']"%CID)=='"over"',s)
    chk('交接鈕顯示準備中',btn(pg)=='準備中…',btn(pg))
    pg.evaluate("localStorage.setItem('ccm:await:%s','0')"%CID)
    step(pg,T(Q,A,Q,A,Q,A),530000);chk('每串只送一次',len(sent(pg))==1,sent(pg))
    step(pg,T(Q,A,Q,A,Q,A,Q,A),220000);step(pg,T(Q,A,Q,A,Q,A,Q,A,Q,A),510000);chk('壓縮降下來後重新算',len(sent(pg))==2,sent(pg));b.close()
    b,pg=page(p,name,T(Q,A),560000,ON);poke(pg);chk('打開早就超過門檻的舊串不送',sent(pg)==[],sent(pg))
    chk('交接鈕亮建議交接',btn(pg)=='建議交接',btn(pg));b.close()
    b,pg=page(p,name,T(Q),480000,{'opt':{'autoHandoff':False}});step(pg,T(Q,A),520000);chk('自動交接關著只提示不送',sent(pg)==[] and btn(pg)=='建議交接',[sent(pg),btn(pg)]);b.close()
    # 門檻跟著實測的壓縮點走
    b,pg=page(p,name,T(Q),300000,{'opt':{'thr':0.55},'compactLog':[LOG()]});chk('63.3% 被壓縮過：55% 降成 50%',thr(pg)==0.5,thr(pg))
    pg.click('#ccm-badge');pg.wait_for_timeout(300);t=pg.inner_text('.ccm-sec-cont');chk('面板寫出實際用的門檻','實測過 63% 就被壓縮，實際用 50%' in t and pg.locator('.ccm-sec-cont .ccm-seg').first.locator('[aria-pressed=true]').inner_text()=='55%',t)
    for k,lg,want in [('更低的紀錄會再往下調',[LOG(),LOG(before=560000)],0.43),('閒置後的壓縮不算',[LOG(before=300000,gap=True)],0.5),('自己 /compact 的不算',[LOG(before=300000,manual=True)],0.5),('壓縮前那一輪很長的不算',[LOG(before=300000,tools=40)],0.5),('舊的估算紀錄不算',[LOG(before=300000,src=None)],0.5),('最低不低於 35%',[LOG(before=400000)],0.35)]:
        pg.evaluate("a=>{localStorage.setItem('ccm:opt',JSON.stringify({}));localStorage.setItem('ccm:compactLog',JSON.stringify(a))}",lg);chk(k,thr(pg)==want,thr(pg))
    b.close()
    b,pg=page(p,name,T(Q),400000,{});step(pg,T(Q,A,('human','/compact'),A),200000);lg=pg.evaluate("JSON.parse(localStorage.getItem('ccm:compactLog')||'[]')");chk('自己 /compact 會註記',len(lg)==1 and lg[0].get('manual') is True,lg);b.close()
print('全部通過' if all(res.values()) else '有失敗');sys.exit(0 if all(res.values()) else 1)
