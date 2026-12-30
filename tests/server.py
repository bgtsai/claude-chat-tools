# 夾具伺服器：模擬 claude.ai 的對話頁、工作階段 GET、對話樹（每次請求重讀狀態）
import http.server, socketserver, json, threading
ORG='11111111-2222-3333-4444-555555555555'
MODE={'tree':'calib','lang':'zh-TW'}  # lang：頁面的 <html lang>，GET /lang/<值> 切換（/lang/ 清空）
#  # calib：有 /context 校正點；nocalib：沒有
CTX='## Context Usage\n\n**Model:** x  \n**Tokens:** 404.4k / 1m (40%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | 269.5k | 26.9% |\n'
def tree(cid):
    if MODE.get('custom'): return json.loads(MODE['custom'])
    msgs=[]
    def add(uuid,sender,content):
        msgs.append({"uuid":uuid,"parent_message_uuid":msgs[-1]["uuid"] if msgs else "00000000-0000-4000-8000-000000000000","sender":sender,"content":content,"attachments":[]})
    add('m1','human',[{"type":"text","text":"a"*35000}])          # 35000/3.5 = 10000
    # v0.4.0：「建議換串」來自 Claude 回覆最後一行的〔建議交接〕；calib／y／r 都帶，才驗得到藍燈與優先序 紅＞黃＞藍
    sug='\n〔建議交接〕目前 40%，下一階段約 30 次工具呼叫，換新對話串約 12 次後回本。' if MODE['tree'] in ('calib','y','r') else ''
    add('m2','assistant',[{"type":"text","text":"中"*5000+sug}])       # 5000
    if MODE['tree'] in ('calib','y','r'):   # y：47% 黃（v0.16.0 黃燈 45%、紅燈 50%）、r：85% 紅
        ctx={'calib':CTX,'y':CTX.replace('404.4k','470k').replace('269.5k','330k'),'r':CTX.replace('404.4k','850k').replace('269.5k','710k')}[MODE['tree']]
        add('m3','human',[{"type":"text","text":"/context"}])
        add('m4','assistant',[{"type":"text","text":ctx}])
    add('m5','human',[{"type":"text","text":"中"*1000}])           # 1000
    # 分支外的訊息不應計入
    side={"uuid":'x1',"parent_message_uuid":'m1',"sender":'assistant',"content":[{"type":"text","text":"中"*99999}]}
    return {"current_leaf_message_uuid":msgs[-1]["uuid"],"chat_messages":msgs+[side]}
# 事件：{"desc":新的在前,"more":一律給下一頁,"data":[…舊到新]}；沒設定就回空的
def events(p):
    import urllib.parse as u
    e=MODE.get('events')
    if not e:return {}
    q=u.parse_qs(u.urlparse(p).query);n=int(q['limit'][0]);i=int(q.get('cursor',['0'])[0]);d=e['data'][::-1] if e.get('desc') else e['data'];MODE['evq'].append([n,i])
    r=d[i:i+n];return {"data":r,"next_cursor":str(i+len(r)) if (i+n<len(d) or e.get('more')) else None}
PAGE='''<html><body style="background:#fff"><div data-testid="chat-header"><div data-testid="session-title-split" style="display:flex;align-items:center"><h2><button>標題</button></h2><button aria-haspopup="menu" style="width:28px;height:28px">v</button><button class="cho-btn">交接對話串</button></div></div>
<script>window.__redraw=()=>{const s=document.querySelector('[data-testid=session-title-split]');s.innerHTML=s.innerHTML.replace(/<span[^>]*ccm-meter[^>]*>.*?<\/span>/,'')}</script><div data-testid="chat-input" contenteditable="true"></div><script>/* Enter 由編輯器自己送出、不經過送出鈕（真實頁面推測如此，所以 Enter 要另外攔） */document.querySelector('[data-testid=chat-input]').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();const d=e.currentTarget;window.__sent=(window.__sent||[]).concat(d.innerText);d.innerText=''}})</script>
<button data-testid="chat-input-send" onclick="window.__sent=(window.__sent||[]).concat(document.querySelector('[data-testid=chat-input]').innerText);document.querySelector('[data-testid=chat-input]').innerText=''">send</button>
<script>fetch("/api/organizations/%s/ping").then(()=>fetch("/v1/code/sessions/cse_TEST?omit_bound_device=true"));</script></body></html>'''%ORG
# v0.10.3：2026-12-08 改版後的頁首（main 裡的 toolbar「頁面工具」；訊息底下也有 toolbar，裡面放一顆帶「重新命名」的按鈕當干擾）
NEWHDR='<main><div role="toolbar" aria-label="頁面工具" style="display:flex;align-items:center"><a href="/project/p1">專案</a><span><button aria-label="標題，重新命名工作階段"><span>標題</span></button></span><button aria-label="標題 的更多選項" style="width:28px;height:28px">…</button><button aria-label="活動面板">a</button></div><article><div role="toolbar" aria-label="訊息操作"><button aria-label="重新命名">r</button></div></article></main>'
NEWHDR_B=NEWHDR.replace('<div role="toolbar" aria-label="頁面工具"','<header role="banner"',1).replace('</div><article>','</header><article>',1)   # v0.10.4：從 /chats 清單點進來時外框是 banner
PAGE3='<meta charset="utf-8">'+PAGE.split('<script>window.__redraw',1)[0].split('<div data-testid="chat-header">',1)[0]+NEWHDR_B+'<script>window.__redraw'+PAGE.split('<script>window.__redraw',1)[1]
PAGE2='<meta charset="utf-8">'+PAGE.split('<script>window.__redraw',1)[0].split('<div data-testid="chat-header">',1)[0]+NEWHDR+'<script>window.__redraw'+PAGE.split('<script>window.__redraw',1)[1]
REN='''<script>document.addEventListener('click',e=>{const b=e.target.closest('button[aria-label$="重新命名工作階段"]');if(!b)return;
const i=document.createElement('input');i.value=b.textContent.trim();b.replaceWith(i);i.focus();
i.addEventListener('keydown',k=>{if(k.key!=='Enter')return;const n=document.createElement('button');n.setAttribute('aria-label',i.value+'，重新命名工作階段');n.innerHTML='<span>'+i.value+'</span>';i.replaceWith(n);});},true);</script>'''
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*a):pass
    def do_GET(self):
        p=self.path
        if p.startswith('/mode/'):MODE['tree']=p[6:];MODE['custom']=None;MODE['sess']=None;MODE['slist']=None;MODE['events']=None;MODE['evq']=[];self._s(b'ok','text/plain')
        elif p=='/evq':self._s(json.dumps(MODE.get('evq') or []).encode(),'application/json')
        elif p.startswith('/lang/'):MODE['lang']=p[6:];self._s(b'ok','text/plain')
        elif p.startswith('/chat/') and 'nosess=1' in p:self._s(PAGE.replace('.then(()=>fetch("/v1/code/sessions/cse_TEST?omit_bound_device=true"))','').encode(),'text/html')   # v0.10.5：改版後頁面不 GET 工作階段
        elif p.startswith('/chat/') and 'hdr=ren' in p:self._s((PAGE2+REN).encode(),'text/html')   # v0.10.7：點標題變成沒有 testid 的輸入框
        elif p.startswith('/chat/'):self._s((PAGE3 if 'hdr=banner' in p else PAGE2 if 'hdr=new' in p else PAGE).encode(),'text/html')
        elif p.startswith('/v1/code/sessions?'):MODE['listq']=p;self._s((MODE.get('slist') or '{"data":[]}').encode(),'application/json')   # v0.12.0 用 tag 查工作階段
        elif p.startswith('/v1/code/sessions/') and '/events' in p:self._s(json.dumps(events(p)).encode(),'application/json')   # v0.25.2 每一步的用量
        elif p.startswith('/v1/code/sessions/'):self._s((MODE.get('sess') or '{}').encode(),'application/json')   # v0.12.0 工作階段（伺服器實際用量）
        elif p.endswith('/usage'):self._s((MODE.get('usage') or '{}').encode(),'application/json')   # v0.7.0 額度冷卻：用量端點
        elif '/chat_conversations?' in p:self._s((MODE.get('list') or '[]').encode(),'application/json')   # v0.10.6 對話清單
        elif '/chat_conversations/' in p:self._s(json.dumps(tree(p)).encode(),'application/json')
        else:self._s(b'{}','application/json')
    def do_POST(self):
        n=int(self.headers.get('content-length',0)); body=self.rfile.read(n).decode()
        if self.path=='/usage': MODE['usage']=body or None
        elif self.path=='/list': MODE['list']=body or None
        elif self.path=='/events': MODE['events']=json.loads(body) if body else None;MODE['evq']=[]
        elif self.path=='/sess': MODE['sess']=body or None
        elif self.path=='/slist': MODE['slist']=body or None
        else: MODE['custom']=body or None
        self._s(b'ok','text/plain')
    def _s(self,b,ct):
        b=b.replace(b'<html>',('<html lang="%s">'%MODE['lang']).encode(),1)
        self.send_response(200);self.send_header('content-type',ct);self.send_header('content-length',str(len(b)));self.end_headers();self.wfile.write(b)
class S(socketserver.ThreadingMixIn,http.server.HTTPServer):daemon_threads=True;allow_reuse_address=True
S(('127.0.0.1',8767),H).serve_forever()
