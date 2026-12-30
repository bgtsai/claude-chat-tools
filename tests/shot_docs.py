# 重拍 README 用的面板截圖：python3 shot_docs.py ../ClaudeChatTools.user.js ../docs（先 python3 server.py &）
import json,sys,time,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read();OUT=sys.argv[2];BASE='http://127.0.0.1:8767';CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
GM="const __g={};window.GM_getValue=(k,d)=>k in __g?__g[k]:d;window.GM_setValue=(k,v)=>{__g[k]=v};window.GM_deleteValue=k=>{delete __g[k]};window.GM_xmlhttpRequest=()=>{};window.GM_registerMenuCommand=()=>1;window.GM_unregisterMenuCommand=()=>{};"
def post(p,b): urllib.request.urlopen(urllib.request.Request(BASE+p,data=json.dumps(b).encode(),method='POST')).read()
iso=lambda s:time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(time.time()-s))
tree={"current_leaf_message_uuid":"b","chat_messages":[{"uuid":"a","parent_message_uuid":"00000000-0000-4000-8000-000000000000","sender":"human","content":[{"type":"text","text":"hi"}],"attachments":[],"created_at":iso(600)},{"uuid":"b","parent_message_uuid":"a","sender":"assistant","content":[{"type":"text","text":"ok"}],"attachments":[],"created_at":iso(300),"stop_reason":"end_turn"}]}
with sync_playwright() as p:
    b=p.chromium.launch()
    for lang,name in (('zh','zh-TW'),('en','en')):
        pg=b.new_context(viewport={'width':900,'height':2400},device_scale_factor=2,timezone_id='Asia/Taipei').new_page()
        pg.goto(BASE+'/mode/x');post('/x',tree);post('/sess',{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":300000}}}})
        pg.evaluate("l=>localStorage.setItem('ccm:opt',JSON.stringify({lang:l,autoHandoff:true}))",lang)
        pg.add_init_script(GM+SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(4000)
        pg.evaluate("()=>{const a=document.createElement('a');a.href='/project/p1';a.textContent='P';document.querySelector('[data-testid=chat-header]').prepend(a)}")
        pg.add_style_tag(content='body{font-family:"Liberation Sans","Noto Sans CJK TC","Noto Sans TC",sans-serif}');pg.click('.ccm-meter');pg.wait_for_timeout(600);pg.locator('.ccm-panel').screenshot(path='%s/panel-%s.png'%(OUT,name));print(name,pg.evaluate("document.querySelector('.ccm-panel').scrollHeight+'/'+document.querySelector('.ccm-panel').clientHeight"))
