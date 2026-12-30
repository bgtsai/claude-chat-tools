# v0.12.0：讀伺服器實際用量（/v1/code/sessions/<cse_…> 的 external_metadata.context_usage）。
# 用法：python3 test_server_usage.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'no_server':[('        const su0 = await serverUsage(cid);','        const su0 = null;')],
 'no_taglist':[("            if (!sid) {\n                const r = await origFetch('/v1/code/sessions?tags='","            if (false) {\n                const r = await origFetch('/v1/code/sessions?tags='")],
 'no_skip_ctx':[('&& !(state.last && state.last.server)) maybeAutoContext','&& true) maybeAutoContext')],
 'measure_ctx':[("        if (state.last && state.last.server) {\n            fillSend(","        if (false) {\n            fillSend(")],
 'measure_always':[("        if (state.last && state.last.server) {\n            fillSend(","        if (state.last) {\n            fillSend(")],
 'no_server_log':[("        else if (verdict === 'compact') {",'        else if (false) {')],
}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt,*k) in enumerate(ms):
        c=[{"type":"text","text":txt}]+[{"type":"tool_use","input":{}} for _ in range(k[0] if k else 0)]
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":c,"attachments":[]});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=(body if isinstance(body,str) else json.dumps(body)).encode(),method='POST')).read()
SESS=lambda used,b=None:{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used,**({"after_boundary":b} if b else {})}}}}
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
def page(p,name,tree,sess=None,slist=None,q=''):
    b=getattr(p,name).launch();pg=b.new_context().new_page()
    pg.goto(BASE+'/mode/x');post('/x',tree)
    if sess is not None: post('/sess',sess)
    if slist is not None: post('/slist',slist)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID+q);pg.wait_for_timeout(4500);return b,pg
last=lambda pg:pg.evaluate('window.__ccm.last')
sent=lambda pg:pg.evaluate('window.__sent||[]')
poke=lambda pg:(pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')"),pg.wait_for_timeout(3500))
work=T(('human','開始做'+'a'*35000),('assistant','好',50))   # 沒有 /context、工具呼叫 50 次：舊邏輯一定會送 /context
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    # 1. 頁面自己 GET 了工作階段 → 用伺服器的 used_tokens，不送 /context
    b,pg=page(p,name,work,SESS(612345));L=last(pg)
    chk('用伺服器用量',L and L['C']==612345 and L['server'] and '伺服器' in L['source'],L and [L['C'],L['source']])
    chk('有伺服器用量就不送 /context',sent(pg)==[],sent(pg))
    pg.click('#ccm-badge');pg.wait_for_timeout(300)
    chk('面板寫來源','伺服器實際用量' in pg.inner_text('.ccm-panel'))
    # 3. 壓縮分界換了（v0.19.2）→ 記進 compactLog
    post('/sess',SESS(205000,'B1'));poke(pg)
    lg=pg.evaluate("JSON.parse(localStorage.getItem('ccm:compactLog')||'[]')")
    chk('伺服器用量記壓縮',len(lg)==1 and lg[0]['before']==612345 and lg[0]['after']==205000 and lg[0].get('src')=='伺服器',lg)
    poke(pg)
    chk('同一次壓縮只記一筆',len(pg.evaluate("JSON.parse(localStorage.getItem('ccm:compactLog')||'[]')"))==1);b.close()
    # 2. 讀不到（舊格式／沒有 context_usage）→ 照舊用估算＋自動 /context
    b,pg=page(p,name,work,{"id":"cse_TEST"});L=last(pg)
    chk('讀不到就用估算',L and not L['server'] and L['C']==L['Cest'],L and [L['C'],L.get('Cest')])
    chk('讀不到照舊自動 /context',sent(pg)==['/context'],sent(pg));b.close()
    # 5. 〔量用量〕（v0.21.0）：讀得到就直接回、不送 /context、只回一次；讀不到才送 /context
    mt=T(('human','開始做'),('assistant','好。\n〔量用量〕標記不對'))
    b,pg=page(p,name,mt,SESS(333000));s0=sent(pg);poke(pg);s=sent(pg)
    chk('〔量用量〕讀得到：直接回用量、不送 /context',len(s)==1 and s0==s and s[0].startswith('〔自動〕目前用量（Claude 要求）。') and '[ctx 33%・33.3萬' in s[0],s);b.close()
    b,pg=page(p,name,mt,{"id":"cse_TEST"});s=sent(pg)
    chk('〔量用量〕讀不到：照舊送 /context',s[:1]==['/context'],s);b.close()
    # 4. 頁面沒 GET 工作階段 → 用 tag bard-conversation:<cid> 查清單
    b,pg=page(p,name,work,SESS(333000),{"data":[{"id":"cse_TEST"}]},q='?nosess=1');L=last(pg)
    chk('沒攔到 id 時用 tag 查',L and L['C']==333000,L and L['C']);b.close()
print('全部通過' if all(res.values()) else '有失敗')
