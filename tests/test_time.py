# v0.25.3：每則訊息下面顯示時間；不能影響「一輪寫完了沒」「續做」「請交接」的判斷。
# 用法：python3 test_time.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,time,urllib.request
from datetime import datetime,timedelta,timezone
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'control':[],
 'text_node':[("setA(a, 'data-ccm-time', txt);","setA(a, 'data-ccm-time', txt); { let e = a.querySelector('.tt'); if (!e) { e = document.createElement('i'); e.className = 'tt'; a.append(e); } if (e.textContent !== txt) e.textContent = txt; }")],
 'no_off':[("const on = opts().showTime && ","const on = ")],
 'by_order':[("const n = artNo(a); if (!n) continue;","const n0 = artNo(a); if (!n0) continue; const n = [[...a.parentElement.querySelectorAll('[role=article]')].indexOf(a), n0[1]];")],
 'reply_end_only':[("if (x.me || !isFinite(x.from)","if (true || !isFinite(x.from)")],
 'no_shift':[("tw: R - L + TIME.GAP","tw: 0")],
 'no_bar':[("open = shownBar(bar, a);","open = false;")],
 'all_wide':[(".filter(x => shownBar(x, a))","")],
 'btn_only':[("[...bar.querySelectorAll('*')].filter","[...bar.querySelectorAll('button')].filter")],
 'utc':[("d => z2(d.getHours())","d => z2(d.getUTCHours())")],
 'no_seen':[("last && !last.me && seenAt.at[no] ?","false ?")],
 'hollow_shift':[("T.vis.length === total ? T.vis : T.raw.length","T.raw.length")],
 'no_sync':[("showTime: isBool, ","")],
 'no_guess':[("if (!j[3]) { j[3] = guessTime(","if (false) { j[3] = guessTime(")],
 'no_learn_far':[("if (k) learnTime(side, k, r.width);","")],
 'no_save':[("if (side === 'r') save('timeGeo', geo.r);","")],
 'no_pad':[("(g ? 0 : TIME.GUESS_PAD)","(-90)"),("setTimeout(paintSafe, TIME.HOVER_MS)","0")],
 'no_press':[("if (press.on) { press.dirty = true; return; }","")],
 'layout':[("position:absolute;bottom:calc(var(--ccm-tb) - 8px);height:16px","display:block;height:16px")],
}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,(SRC.count(a),a); SRC=SRC.replace(a,b)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767';TZ=timezone(timedelta(hours=8))
now=datetime.now(TZ);Y=now.year
def at(days,h,m,y=None):
    d=(now-timedelta(days=days)).replace(hour=h,minute=m,second=7,microsecond=0);return d.replace(year=y) if y else d
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt,t) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}] if txt else [],"attachments":[],"created_at":t.astimezone(timezone.utc).isoformat().replace('+00:00','Z'),**({"stop_reason":"end_turn"} if snd=='assistant' else {})});prev="u%d"%i
    return {"uuid":CID,"current_leaf_message_uuid":prev,"chat_messages":out}
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
SESS=lambda used:{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used}}}}
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,'' if v else info,flush=True)
# 仿 claude.ai 的訊息結構（2026-12-30 用 read_page 看的）：role=feed 裡一則一個 role=article，名稱有編號與總數；
# 操作列平常透明，滑鼠移上去才出現，最後一則一直在；使用者那則在右邊、時間在按鈕左邊
FEED="""(a)=>{const [ms,skip,total]=a;let f=document.querySelector('[role=feed]');if(!f){f=document.createElement('div');f.setAttribute('role','feed');f.style.cssText='width:600px;margin:20px auto;font:14px sans-serif';document.body.prepend(f);
const st=document.createElement('style');st.textContent='.bar{height:24px;margin-top:6px;display:flex;gap:6px;align-items:center;opacity:0}[role=article].last:not(:hover) time{opacity:0}[role=article]:hover .bar,[role=article].last .bar{opacity:1}.me{display:flex;flex-direction:column;align-items:flex-end}.me p{background:#8883;padding:8px 12px;border-radius:10px;margin:0}.bar time{font-size:12px}.bar button{width:18px;height:18px;padding:0}';document.head.append(st)}
f.replaceChildren(...ms.map(([who,txt],i)=>{const e=document.createElement('div');e.setAttribute('role','article');e.tabIndex=-1;e.setAttribute('aria-label','第 '+(i+1)+' 則訊息，共 '+(total||ms.length)+' 則');e.className=(who=='human'?'me':'')+(i==ms.length-1?' last':'');
const B='<button>c</button>'.repeat(who=='human'?3:4),t='<time>14 小時前</time>';e.innerHTML='<p></p><div class="bar" role="toolbar" aria-label="訊息操作">'+(who=='human'?t+B:B+t)+'</div>';e.querySelector('p').textContent=txt;if(window.__lazy&&i<ms.length-1){const bar=e.querySelector('.bar'),ph=document.createElement('div');ph.className='bar';ph.innerHTML='<button>x</button>';bar.replaceWith(ph);e.addEventListener('pointerover',()=>ph.replaceWith(bar),{once:true})}return e}).filter((e,i)=>i>=(skip||0)));window.__n0=f.textContent.length}"""
GET="""()=>[...document.querySelectorAll('[role=article]')].map(a=>a.getAttribute('data-ccm-time'))"""
# 畫出來的位置：用 left／right／bottom 的實際值換回畫面座標
POS="""(i)=>{const a=document.querySelectorAll('[role=article]')[i],A=a.getBoundingClientRect(),s=getComputedStyle(a,'::after'),w=parseFloat(s.width),bar=a.querySelector('.bar'),q=[...bar.children].map(x=>x.getBoundingClientRect());
const l=A.left+parseFloat(s.left);return {pos:s.position,l,r:l+w,cy:A.bottom-parseFloat(s.bottom)-8,bl:Math.min(...q.map(x=>x.left)),br:Math.max(...q.map(x=>x.right)),bcy:(q[0].top+q[0].bottom)/2,al:A.left,ar:A.right,fs:s.fontSize,h:a.offsetHeight}}"""
DARK="document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='body{background:rgb(25,25,25)!important;color:#eee}';document.head.append(st)})"
MS=[('human','舊的',at(400,9,5)),('assistant','好了',at(400,9,5)),('human','半夜',at(3,23,50)),('assistant','跨日做完',at(2,0,10)),('human','今天',at(1,12,17)),('assistant','做完了',at(1,12,24))]
md=lambda d,y=False:('%d/'%d.year if y or d.year!=Y else '')+'%d/%d '%(d.month,d.day)
WANT=[md(MS[0][2])+'09:05','09:05',md(MS[2][2])+'23:50','23:50～'+md(MS[3][2])+'00:10',md(MS[4][2])+'12:17','12:17～12:24']
feed=lambda ms:[[a,b] for a,b,_ in ms]
def page(p,name,ms,used=300000,opt=None,dark=False,q=''):
    b=getattr(p,name).launch();pg=b.new_context(viewport={'width':1000,'height':800},timezone_id='Asia/Taipei').new_page()
    pg.goto(BASE+'/mode/x');post('/x',T(*ms));post('/sess',SESS(used))
    if opt: pg.evaluate("o=>localStorage.setItem('ccm:opt',JSON.stringify(o))",opt)
    if dark: pg.add_init_script(DARK)
    pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID+q);pg.evaluate(FEED,[feed(ms),0,0]);pg.wait_for_timeout(4500);return b,pg
poke=lambda pg:(pg.evaluate("fetch('/v1/code/sessions/cse_TEST?omit_bound_device=true')"),pg.wait_for_timeout(3500))
sent=lambda pg:pg.evaluate('window.__sent||[]')
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    for dark in (False,True):
        b,pg=page(p,name,MS,dark=dark);pg.mouse.move(5,790);pg.wait_for_timeout(1300);g=pg.evaluate(GET)
        if not dark:
            chk('時間內容：不同年加年份、跨日加日期、同一分鐘只寫一個、開始～做完',g==WANT,[g,WANT])
            n0=pg.evaluate("document.body.textContent.length")
            chk('時間不佔網頁的字（用文字節點就會改到字數，影響「寫完了沒」的判斷）',pg.evaluate("document.querySelector('[role=feed]').textContent.length===window.__n0"))
            u,a,z=[pg.evaluate(POS,i) for i in (2,3,5)]
            chk('平常：使用者靠右、Claude 靠左，跟操作列同一條線',abs(u['r']-u['ar'])<2 and abs(a['l']-a['al'])<2 and abs(u['cy']-u['bcy'])<2 and abs(a['cy']-a['bcy'])<2 and u['pos']=='absolute',[u,a])
            chk('最後一則操作列一直在：時間讓到按鈕右邊',z['l']>=z['al']+4*18+3*6 and abs(z['cy']-z['bcy'])<2,z)
            chk('最後一則：網站的時間藏著時緊貼按鈕，不空一大段',z['l']<=z['al']+4*18+3*6+12,z)
            pg.add_style_tag(content='.last time{opacity:1!important}');pg.wait_for_timeout(1300);z=pg.evaluate(POS,5);chk('網站的時間一直顯示時也不疊在一起',z['l']>=z['br'],z)
            for i in (2,3):
                pg.hover('[role=article] >> nth=%d'%i);pg.wait_for_timeout(200);h=pg.evaluate(POS,i)
                chk('滑鼠移上去：不蓋到操作列（%s）'%('使用者' if i==2 else 'Claude'),h['r']<=h['bl'] if i==2 else h['l']>=h['br'],h)
            pg.wait_for_timeout(1300);chk('停在上面過一秒也不跳回去',pg.evaluate(POS,3)['l']>=pg.evaluate(POS,3)['br'],pg.evaluate(POS,3))
            pg.mouse.move(5,790)
            hs=pg.evaluate("[...document.querySelectorAll('[role=article]')].map(a=>a.offsetHeight)")
            pg.click('#ccm-badge');pg.wait_for_timeout(300);S='.ccm-sec-time';chk('面板有開關、預設開',pg.get_attribute(S+' [role=switch]','aria-checked')=='true' and '已顯示' in pg.inner_text(S),pg.inner_text(S))
            # 面板每次更新都整塊重建，滑鼠按下到放開之間剛好重建就會點空（Firefox 上碰到過）；這裡要測的是開關的作用，所以直接觸發 click
            pg.evaluate("s=>document.querySelector(s).scrollIntoView()",S);pg.screenshot(path='/tmp/time_panel_%s.png'%name)
            pg.evaluate("s=>document.querySelector(s).click()",S+' [role=switch]');pg.wait_for_timeout(1500)
            chk('關掉：時間全部拿掉、不留屬性',pg.evaluate("document.querySelectorAll('[data-ccm-time],[data-ccm-side],[data-ccm-bar],[data-ccm-rel]').length")==0 and pg.evaluate("[...document.querySelectorAll('[role=article]')].every(a=>!a.getAttribute('style'))"))
            chk('開跟關：每一則高度一樣',hs==pg.evaluate("[...document.querySelectorAll('[role=article]')].map(a=>a.offsetHeight)"),hs)
            # 按下到放開之間面板剛好更新：照樣算按到，放開後補畫（v0.25.4）
            SW=S+' [role=switch]';upd="window.__ccm.last.C+=10000;window.__ccmRender()"
            bx=pg.locator(SW).bounding_box();was=pg.get_attribute(SW,'aria-checked');num=pg.inner_text('.ccm-panel')[:12]
            pg.mouse.move(bx['x']+bx['width']/2,bx['y']+bx['height']/2);pg.mouse.down();pg.evaluate(upd);mid=pg.inner_text('.ccm-panel')[:12];pg.mouse.up();pg.wait_for_timeout(400)
            chk('按開關時面板剛好更新：照樣有反應',pg.get_attribute(SW,'aria-checked')!=was,[was])
            chk('按著時不重畫、放開後數字補上',mid==num and pg.inner_text('.ccm-panel')[:12]!=num,[num,mid,pg.inner_text('.ccm-panel')[:12]])
            pg.evaluate("s=>document.querySelector(s).click()",SW);pg.wait_for_timeout(1300)
            pg.keyboard.press('Escape');pg.wait_for_timeout(300);n1=pg.evaluate("document.body.textContent.length")
            chk('開跟關：整頁字數一樣',n0==n1,[n0,n1])
            pg.reload();pg.evaluate(FEED,[feed(MS),0,0]);pg.wait_for_timeout(4500);chk('重新整理後還是關的',set(pg.evaluate(GET))=={None},pg.evaluate(GET))
        else: chk('深色也有',g==WANT,g)
        pg.screenshot(path='/tmp/time_%s_%s.png'%(name,'dark' if dark else 'light'));b.close()
    # 實機的樣子：除了最後一則，按鈕要等滑鼠移上去才有（v0.25.4）
    b,pg=page(p,name,MS);pg.mouse.move(5,790)
    pg.evaluate("void(window.__lazy=true)");pg.evaluate(FEED,[feed(MS),0,0]);pg.wait_for_timeout(1500);g=pg.evaluate(GET)
    chk('按鈕還沒放出來：每一則照樣有時間',g==WANT,g);u,a=pg.evaluate(POS,2),pg.evaluate(POS,3)
    chk('按鈕還沒放出來：靠左右、同一條線',abs(u['r']-u['ar'])<2 and abs(a['l']-a['al'])<2 and abs(u['cy']-u['bcy'])<2 and abs(a['cy']-a['bcy'])<2,[u,a])
    pg.screenshot(path='/tmp/time_lazy_%s.png'%name)
    for i in (2,3):
        pg.hover('[role=article] >> nth=%d'%i);pg.wait_for_timeout(20);h=pg.evaluate(POS,i)
        chk('按鈕剛放出來就不疊在一起（%s）'%('使用者' if i==2 else 'Claude'),h['r']<=h['bl'] if i==2 else h['l']>=h['br'],h)
    chk('使用者那邊量到的位置有存起來',bool(pg.evaluate("localStorage.getItem('ccm:timeGeo')")));pg.mouse.move(5,790);b.close()
    # 對話很長、最後一則在畫面外：照樣從它學位置
    b,pg=page(p,name,MS);pg.evaluate("void(window.__lazy=true)");pg.evaluate("localStorage.removeItem('ccm:timeGeo')");pg.add_style_tag(content='[role=article]:nth-last-child(2){margin-bottom:3000px}')
    pg.add_init_script("window.__lazy=true");pg.reload();pg.evaluate(FEED,[feed(MS),0,0]);pg.add_style_tag(content='[role=article]:nth-last-child(2){margin-bottom:3000px}');pg.wait_for_timeout(4500)
    chk('最後一則在畫面外：上面的照樣有時間',pg.evaluate(GET)[:5]==WANT[:5],pg.evaluate(GET));pg.hover('[role=article] >> nth=2');pg.wait_for_timeout(5);h=pg.evaluate(POS,2);chk('使用者那邊從沒量過：按鈕剛放出來也不疊在一起',h['r']<=h['bl'],h);b.close()
    # 網頁只放後面幾則：照編號對，不照順序
    b,pg=page(p,name,MS);pg.evaluate(FEED,[feed(MS),3,0]);pg.wait_for_timeout(1500);chk('前面幾則不在網頁上：照編號對',pg.evaluate(GET)==WANT[3:],pg.evaluate(GET))
    # 切換分支、對話樹還沒重讀：總數對不上就先不顯示
    pg.evaluate(FEED,[feed(MS[:2]),0,0]);pg.wait_for_timeout(1500);chk('總數比對話樹少：先不顯示舊的時間',pg.evaluate(GET)==[None,None],pg.evaluate(GET))
    b.close()
    # 剛送出、對話樹還沒讀到
    b,pg=page(p,name,MS);pg.evaluate("void(window.fetch=()=>new Promise(()=>{}))");pg.evaluate(FEED,[feed(MS)+[['human','剛送出']],0,0]);t0=datetime.now(TZ);pg.wait_for_timeout(1500);g=pg.evaluate(GET)
    chk('剛送出的那則先用現在的時間',g[:6]==WANT and g[6] in [md(x)+x.strftime('%H:%M') for x in (t0,datetime.now(TZ))],g);b.close()
    # 尾端／中間有空白訊息：網頁沒算進去
    H=MS[:2]+[('assistant','',at(399,1,1))]+MS[2:]
    b=getattr(p,name).launch();pg=b.new_context(viewport={'width':1000,'height':800},timezone_id='Asia/Taipei').new_page();pg.goto(BASE+'/mode/x');post('/x',T(*H));post('/sess',SESS(300000));pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.evaluate(FEED,[feed(MS),0,0]);pg.wait_for_timeout(4500)
    chk('中間有空白訊息：不會往後錯一格',pg.evaluate(GET)==WANT,pg.evaluate(GET));b.close()
    # 自動判斷：開與關結果一樣
    n=now-timedelta(minutes=9);Q=('human','做吧',n);C=('assistant','好了。\n\n〔續做〕下一批：甲；預估 5 萬；剩 2 批（含這批）',n+timedelta(minutes=5));A=('assistant','好了。',n+timedelta(minutes=5))
    out={}
    for on in (True,False):
        r=[]
        for ms,used in (([Q,C],200000),([Q,A],520000)):
            b,pg=page(p,name,[Q],200000,{'showTime':on,'autoHandoff':True});post('/x',T(*ms));post('/sess',SESS(used));pg.evaluate(FEED,[feed(ms),0,0]);poke(pg);pg.wait_for_timeout(2500)
            r.append(sent(pg));r.append(any(pg.evaluate(GET)));b.close()
        out[on]=r
    strip=lambda r:[r[0],r[2]]
    chk('開：有顯示時間；關：沒有',out[True][1] and out[True][3] and not out[False][1] and not out[False][3],out)
    chk('續做與請交接：開關兩種送出的一字不差',strip(out[True])==strip(out[False]) and len(out[True][0])==1 and out[True][0][0].startswith('〔自動〕繼續') and len(out[True][2])==1 and out[True][2][0].startswith('〔自動〕請歸檔'),out)
    # 這一輪寫完的偵測：回覆還在長的時候，時間重畫不能打斷「字數靜止」
    r={}
    for on in (True,False):
        b,pg=page(p,name,MS,opt={'showTime':on},q='?nosess=1');pg.wait_for_timeout(9000)
        N=MS+[('human','再來',now-timedelta(minutes=3)),('assistant','好'*30000,now-timedelta(minutes=1))]
        c0=pg.evaluate('window.__ccm.last.estNow');post('/x',T(*N));pg.evaluate(FEED,[feed(MS)+[['human','再來'],['assistant','好']],0,0]);t=time.time()
        while pg.evaluate('window.__ccm.last.estNow')==c0 and time.time()-t<30: pg.wait_for_timeout(200)
        r[on]=time.time()-t;b.close()
    chk('寫完多久後重算：開關一樣（都在 16 秒內、相差不到一次檢查）',max(r.values())<16 and abs(r[True]-r[False])<4.6,r)
  s=SRC[SRC.index('const SYNC_OK'):][:400].split('\n')[0];chk('設定會跟另一個瀏覽器同步','showTime: isBool' in s)
bad=[k for k,v in res.items() if not v]
print('FAIL' if bad else 'ALL PASS',bad);sys.exit(1 if bad else 0)
