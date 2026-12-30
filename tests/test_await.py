# v0.24.0：等交接時卡住——〔交接就緒〕後面又多了回覆、等的時候被壓縮、一直沒等到。
# 用法：python3 test_await.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
assert SRC.count('AWAIT_RETRY_MS: 600000,')==1 and SRC.count('AWAIT_MAX_MS: 12 * 3600000,')==1   # 定案的數字：10 分鐘、12 小時
MUT={
 'same':[],
 'last_only':[("if (!bad && handleReadyBefore(cid, trunk)) return true;","")],
 'fire_on_open':[(" && last.uuid === overSeen[cid]) { trace('before:unseen')"," && false) { trace('before:unseen')")],
 'while_running':[("if (!turnDone(last)) { trace('before:running:'","if (false) { trace('before:running:'")],
 'past_user':[("i > from; i--","i >= 0; i--")],
 'notice_is_user':[(" && !isNotice(t)) return i;",") return i;")],
 'again_same':[("if (load('ready:' + cid, '') === m.uuid) return false;","")],
 'ignore_user':[("if (k < 0 || spokeIdx(trunk) > k)","if (false)")],
 'no_squeeze':[("if (squeezed && aw !== 'manual')","if (false)")],
 'squeeze_old':[("L.lastCompact.afterAt > at.t &&","true &&")],
 'squeeze_manual':[("if (squeezed && aw !== 'manual')","if (squeezed)")],
 'no_retry':[("if (at.old || at.n) {","if (true) {")],
 'retry_forever':[("if (at.old || at.n) {","if (at.old) {")],
 'over_again':[("if (!at.old) save('over:' + cid, 1); ","")],
 'count_early':[("Math.max(state.own.seen, at.t)","state.own.seen")],
 'legacy_sends':[("{ t: now, n: 0, old: true }","{ t: now, n: 0 }")],
 'no_timer':[("later(CFG.AWAIT_RETRY_MS - idle); return false;","return false;")],
 'lost_on_fail':[("save('awaitAt:' + cid, at); later(CFG.INPUT_STABLE_MS); } });\n        return true;\n    }","} });\n        return true;\n    }")],
 'no_max':[("if (now - at.t > CFG.AWAIT_MAX_MS)","if (false)")],
 'bad_silent':[("if (handleAwait(cid, trunk, bad) || bad) return true;","if (bad) return true;\n        if (handleAwait(cid, trunk, bad)) return true;")],
}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
SRC=SRC.replace('AWAIT_RETRY_MS: 600000,','AWAIT_RETRY_MS: 9000,')
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:%s'%os.environ.get('PORT','8767')
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt,*st) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[],**({"stop_reason":st[0]} if st else {})});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
SESS=lambda used,b='':{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used,**({'after_boundary':b} if b else {})}}}}
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
def page(p,name,tree,used,ls,wait=4000):
    b=getattr(p,name).launch();pg=b.new_context().new_page()
    pg.goto(BASE+'/mode/x');post('/x',tree);post('/sess',SESS(used))
    pg.evaluate("ls=>{for(const k in ls)localStorage.setItem('ccm:'+k,JSON.stringify(ls[k]))}",ls)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(wait);return b,pg
sent=lambda pg:pg.evaluate('window.__sent||[]')
def step(pg,tree,used,b=''): post('/x',tree);post('/sess',SESS(used,b));pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')");pg.wait_for_timeout(3500)
opened=lambda pg:pg.evaluate("!!document.querySelector('.cho-toast')&&document.querySelector('.cho-toast').innerText.includes('自動交接沒有執行')")  # 夾具沒有開新對話串的頁面：出現這句＝真的動手開了
aw=lambda pg:pg.evaluate("JSON.parse(localStorage.getItem('ccm:await:%s')||'0')"%CID)
NOW=lambda pg:pg.evaluate('Date.now()')
Q=('human','做吧');A=('assistant','好了。','end_turn');RUN=('assistant','做到一半','tool_use')
REQ=('human','〔自動〕請歸檔、準備交接內容，完成後用〔交接就緒〕格式附上開場白。');op='讀完之後：接續 X。'
RDY=('assistant','寫好了。\n〔交接就緒〕開場白 %d 字\n```\n%s\n```'%(len(op),op),'end_turn')
BAD=('assistant',RDY[1].replace('開場白 %d'%len(op),'開場白 99'),'end_turn')
SUG=('assistant','做完了。\n〔建議交接〕目前 40%，換串比較划算。','end_turn')
import time
def W(kind,leaf='u1',ago=0,**k): t=int(time.time()*1000)-ago; return {'opt':{'autoHandoff':True},'await:'+CID:kind,'awaitAt:'+CID:{'t':t,'n':0,'leaf':leaf,**k}}
ON={'opt':{'autoHandoff':True}}
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    # 〔交接就緒〕後面又多了一則
    b,pg=page(p,name,T(Q,A,REQ,RDY,A),300000,W('over'));chk('等交接中：就緒後面多一則也換串',opened(pg) and aw(pg)==0,[aw(pg)]);b.close()
    b,pg=page(p,name,T(Q,A,REQ,RDY,('human','<task-notification>背景工作結束</task-notification>'),A),300000,W('over'));chk('中間夾系統通知照樣換串',opened(pg));b.close()
    b,pg=page(p,name,T(Q,A,REQ,RDY,RUN),300000,W('over'));o1=opened(pg);step(pg,T(Q,A,REQ,RDY,A),300000);chk('還在做的時候先等，停下來才換',not o1 and opened(pg),[o1]);b.close()
    b,pg=page(p,name,T(Q,A,Q,RDY,A),300000,ON);o1=opened(pg);step(pg,T(Q,A,Q,RDY,A,A),300000);chk('打開舊串不換；親眼看到做完才換',not o1 and opened(pg),[o1]);b.close()
    b,pg=page(p,name,T(Q,A,REQ,RDY,Q,A),300000,W('over'));chk('使用者後來又開口：不換串、不再等',not opened(pg) and aw(pg)==0 and sent(pg)==[],[opened(pg),aw(pg)]);b.close()
    b,pg=page(p,name,T(Q,A,REQ,RDY,A),300000,{**W('over'),'ready:'+CID:'u3'});chk('已經處理過的那一則不再換',not opened(pg));b.close()
    b,pg=page(p,name,T(Q,A,REQ),300000,{**ON,'ready:'+CID:'u3'});step(pg,T(Q,A,REQ,RDY,SUG),300000);s=sent(pg);chk('處理過之後，新的〔建議交接〕照樣觸發',len(s)==1 and '請歸檔、準備交接內容' in s[0],s);b.close()
    # 等的時候被壓縮
    b,pg=page(p,name,T(Q,A,REQ),520000,W('over'));step(pg,T(Q,A,REQ,A),220000,'B1');s=sent(pg)
    chk('被壓縮：請 Claude 接著做、不再等',len(s)==1 and s[0].startswith('〔自動〕等交接的時候對話被壓縮了，用量降到 22%') and aw(pg)==0,[s,aw(pg)])
    step(pg,T(Q,A,REQ,A,Q,SUG),260000,'B1');s=sent(pg);chk('之後〔建議交接〕照樣會觸發',len(s)==2 and '請歸檔、準備交接內容' in s[1],s);b.close()
    b,pg=page(p,name,T(Q,A,REQ),520000,W('manual'));step(pg,T(Q,A,REQ,A),220000,'B1');s=sent(pg)
    chk('自己按交接鈕的：壓縮後馬上再請一次',len(s)==1 and '請歸檔、準備交接內容' in s[0] and '再請一次' in s[0] and aw(pg)=='manual',[s,aw(pg)]);b.close()
    b,pg=page(p,name,T(Q,A,REQ,A),220000,{**W('over'),'compactLog':[{'cid':CID,'idx':1,'before':520000,'after':200000,'afterAt':1000,'win':1000000,'tools':1,'src':'伺服器','grow':0}]});chk('更早以前的壓縮不算',sent(pg)==[] and aw(pg)=='over',[sent(pg),aw(pg)]);b.close()
    # 停太久
    b,pg=page(p,name,T(Q,A,REQ,A),520000,W('over'));s0=sent(pg);pg.wait_for_timeout(11000);s=sent(pg)
    chk('停太久：再請一次',s0==[] and len(s)==1 and '還沒收到〔交接就緒〕' in s[0] and aw(pg)=='over',[s0,s])
    pg.wait_for_timeout(5000);step(pg,T(Q,A,REQ,A,REQ,A),520000);pg.wait_for_timeout(13000);poked=step(pg,T(Q,A,REQ,A,REQ,A,A),530000);chk('最多再請一次，之後不再等',len(sent(pg))==1 and aw(pg)==0,[sent(pg),aw(pg)]);b.close()
    b,pg=page(p,name,T(Q,A,REQ,BAD),520000,W('suggest'));pg.wait_for_timeout(11000);s=sent(pg);chk('格式不對：停太久也再請一次並說原因',len(s)==1 and '格式不對' in s[0],s);b.close()
    b,pg=page(p,name,T(Q,A,REQ,A),520000,W('over'));pg.evaluate("document.querySelector('[data-testid=chat-input]').innerText='打到一半'");pg.wait_for_timeout(11000)
    chk('使用者在打字：不送',sent(pg)==[] and pg.inner_text('[data-testid=chat-input]')=='打到一半',sent(pg))
    at=pg.evaluate("JSON.parse(localStorage.getItem('ccm:awaitAt:%s')||'null')"%CID);chk('沒送成的不算請過一次',at and at['n']==0,at);b.close()
    b,pg=page(p,name,T(Q,A,REQ,A),300000,{'await:'+CID:'over',**ON});a0=aw(pg);pg.wait_for_timeout(12000);chk('舊版留下的：只清掉、不送',a0=='over' and sent(pg)==[] and aw(pg)==0,[a0,sent(pg),aw(pg)]);b.close()
    b,pg=page(p,name,T(Q,A,REQ,A),300000,W('over',ago=13*3600000));chk('超過 12 小時的：直接清掉',sent(pg)==[] and aw(pg)==0,[sent(pg),aw(pg)]);b.close()
print('全部通過' if all(res.values()) else '有失敗：'+'、'.join(k for k in res if not res[k]));sys.exit(0 if all(res.values()) else 1)
