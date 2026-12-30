# v0.14.0：頁首用量標籤與交接鈕＝Artifact 分頁的膠囊（深淺兩套）、狀態用外框色、順序固定 ⋯→用量→交接。用法：python3 test_look.py ../ClaudeChatTools.user.js（先 python3 server.py &）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
def T(*ms):
    out=[];prev="00000000-0000-4000-8000-000000000000"
    for i,(snd,txt) in enumerate(ms):
        out.append({"uuid":"u%d"%i,"parent_message_uuid":prev,"sender":snd,"content":[{"type":"text","text":txt}],"attachments":[]});prev="u%d"%i
    return {"current_leaf_message_uuid":prev,"chat_messages":out}
SESS=lambda used:{"response_shape":{"external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used}}}}
res={}
def chk(k,v,info=''): res[k]=res.get(k,True) and bool(v); print('  ','PASS' if v else 'FAIL',k,info)
LOOK="""(()=>{const e=document.querySelector('#ccm-badge'),d=e&&e.querySelector('.ccm-dot'),s=getComputedStyle(e),b=document.querySelector('.cho-btn'),bs=b&&getComputedStyle(b);
return {bw:s.borderTopWidth,bc:s.borderTopColor,sh:s.boxShadow,bbc:bs?bs.borderTopColor:'',bsh:bs?bs.boxShadow:'',bg:s.backgroundColor,dot:d?getComputedStyle(d).backgroundColor:'',txt:e.textContent,btn:b?b.textContent.trim():'',bbw:bs?bs.borderTopWidth:'',bbg:bs?bs.backgroundColor:''}})()"""
DARK="document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='body{background:rgb(25,25,25)!important;color:#eee}';document.head.append(st)})"
ORDER="""(()=>{const m=document.querySelector('#ccm-badge');return [...m.parentElement.children].map(c=>c.id==='ccm-badge'?'用量':c.classList.contains('cho-btn')?'交接':/更多選項/.test(c.getAttribute('aria-label')||'')?'⋯':'').filter(Boolean).join('→')})()"""
TR='rgba(0, 0, 0, 0)'
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    for theme in ('light','dark'):
     D=theme=='dark';th='深色' if D else '淺色'
     for used,lv,dot in [(300000,'一般',None),(580000,'黃燈',None),(700000,'紅燈',None)]:
        b=getattr(p,name).launch();pg=b.new_context(viewport={'width':1200,'height':1000}).new_page()
        pg.goto(BASE+'/mode/x');post('/x',T(('human','做'),('assistant','好')));post('/sess',SESS(used))
        if D: pg.add_init_script(DARK)
        pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID+'?hdr=new');pg.wait_for_timeout(4500)
        L=pg.evaluate(LOOK)
        if lv=='一般':
            if D: chk(th+'：標籤浮起來（底比頁面亮、頂端亮邊＋投影）',L['bw']=='1px' and L['bg']=='rgb(25, 25, 25)' and 'inset' in L['sh'],L)
            else: chk(th+'：標籤浮起來（白底、細框、投影）',L['bw']=='1px' and L['bg']=='rgb(255, 255, 255)' and L['bc']=='rgba(0, 0, 0, 0.12)' and L['sh']!='none',L)
            A=pg.evaluate("(()=>{const b=document.querySelector('.cho-btn');return {a:[...b.attributes].map(x=>x.name).filter(n=>!['type','class','aria-label','title','style','data-ready','data-hov','data-tone'].includes(n)),k:b.children.length,col:getComputedStyle(b).color,hc:getComputedStyle(b).getPropertyValue('--ccm-fg').trim()}})()")
            chk(th+'：交接鈕是自己新建的（沒帶標題按鈕的屬性與內層）、字色＝token',not A['a'] and A['k']==0 and A['hc']!='',A)
            chk(th+'：交接鈕跟標籤同一套膠囊',L['btn']=='交接' and L['bbg']==L['bg'] and L['bbc']==L['bc'] and L['bsh']==L['sh'],L)
            k='sh';v0=L[k];pg.hover('#ccm-badge');pg.wait_for_timeout(300)
            v1=pg.evaluate(LOOK)[k];chk(th+'：移上去投影加深',v1!=v0,[v0,v1])
            pg.mouse.move(5,600);pg.wait_for_timeout(200)
            chk(th+'：順序 ⋯→用量→交接',pg.evaluate(ORDER)=='⋯→用量→交接',pg.evaluate(ORDER))
            # 模擬 claude.ai 重畫頁首把 ⋯ 排到交接鈕後面（2026-12-10 實測的錯位）
            pg.evaluate("(()=>{const b=document.querySelector('.cho-btn'),m=[...b.parentElement.children].find(c=>/更多選項/.test(c.getAttribute('aria-label')||''));m.before(b)})()")
            pg.wait_for_timeout(1500)
            chk(th+'：被重排成 交接→⋯ 後自己擺回',pg.evaluate(ORDER)=='⋯→用量→交接',pg.evaluate(ORDER))
            pg.screenshot(path='/tmp/look_%s_%s.png'%(name,theme),clip={'x':0,'y':0,'width':700,'height':60})
            chk(th+'：交接鈕提示不再提剪貼簿',pg.evaluate("document.querySelector('.cho-btn').title").startswith('請 Claude 歸檔並寫交接'),pg.evaluate("document.querySelector('.cho-btn').title"))
            pg.evaluate("(()=>{const st=document.createElement('style');st.id='tstretch';st.textContent='[role=toolbar] > span,[role=toolbar] > button{flex:1 1 auto;min-width:240px}';document.head.append(st)})()");pg.wait_for_timeout(200)
            FW=pg.evaluate("(()=>{const b=document.querySelector('.cho-btn'),m=document.querySelector('#ccm-badge .ccm-txt'),me=document.querySelector('#ccm-badge');const k=b.textContent,km=m.textContent;const bw=['交接','建議交接','準備中…','可交接','交接中…'].map(t=>{b.textContent=t;return Math.round(b.getBoundingClientRect().width)});const mw=['5%','30%','100%','已交接'].map(t=>{m.textContent=t;return Math.round(me.getBoundingClientRect().width)});b.textContent=k;m.textContent=km;return {bw,mw}})()")
            chk(th+'：交接鈕、用量標籤都鎖死 80（文字變了、網站樣式想撐開都不變）',len(set(FW['bw']))==1 and len(set(FW['mw']))==1 and FW['bw'][0]==FW['mw'][0]==80,FW)
            pg.evaluate("document.getElementById('tstretch').remove()")
            # v0.15.0 設計系統：頁首兩顆沒有 inline 顏色、鍵盤 Tab 得到且有焦點框、Enter 打開面板
            IH=pg.evaluate("[...document.querySelectorAll('#ccm-badge,.cho-btn')].map(e=>/(background|color|border|shadow)/.test(e.getAttribute('style')||''))")
            chk(th+'：頁首兩顆沒有 inline 顏色',IH==[False,False],IH)
            pg.focus('#ccm-badge');pg.keyboard.press('Shift+Tab');pg.keyboard.press('Tab');pg.wait_for_timeout(150)
            FO=pg.evaluate("(()=>{const e=document.activeElement;const c=getComputedStyle(e);return [e.id,c.outlineStyle,c.outlineWidth]})()")
            chk(th+'：Tab 到用量標籤有焦點框',FO[0]=='ccm-badge' and FO[1]=='solid' and FO[2]=='2px',FO)
            pg.keyboard.press('Enter');pg.wait_for_timeout(300)
            chk(th+'：Enter 打開面板',pg.query_selector('.ccm-panel') is not None)
            CR=pg.evaluate(r'''(()=>{const p=document.querySelector('.ccm-panel');const toRGB=s=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle='#000';c.fillStyle=s;const v=c.fillStyle;if(v[0]=='#'){return [parseInt(v.slice(1,3),16),parseInt(v.slice(3,5),16),parseInt(v.slice(5,7),16),1]}const m=v.match(/[\d.]+/g).map(Number);return [m[0],m[1],m[2],m[3]??1]};
              const lum=([r,g,b])=>{const f=x=>{x/=255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
              const bg=toRGB(getComputedStyle(p).backgroundColor);const mix=(fg)=>{const a=fg[3];return [0,1,2].map(i=>fg[i]*a+bg[i]*(1-a))};
              const ratio=c=>{const L1=lum(mix(toRGB(c))),L2=lum(bg);return +( (Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05)).toFixed(2)};
              const cs=getComputedStyle(p);return {fg:ratio(cs.getPropertyValue('--ccm-fg').trim()),dim:ratio(cs.getPropertyValue('--ccm-dim').trim()),warn:ratio(cs.getPropertyValue('--ccm-warn').trim())}})()''')
            chk(th+'：對比度 主要字≥7、次要字與警告字≥4.5',CR['fg']>=7 and CR['dim']>=4.5 and CR['warn']>=4.5,CR)
            pg.keyboard.press('Escape');pg.wait_for_timeout(150)
            if not D:
                pg.emulate_media(reduced_motion='reduce');pg.wait_for_timeout(100)
                RM=pg.evaluate("getComputedStyle(document.querySelector('#ccm-badge')).transitionDuration")
                chk(th+'：減少動態效果時沒有過渡動畫',set(RM.replace('s','').split(', '))<={'0'},RM)
                pg.emulate_media(reduced_motion='no-preference')
                pg.evaluate("(()=>{const st=document.createElement('style');st.id='tdark';st.textContent='body{background:rgb(25,25,25)!important}';document.head.append(st)})()");pg.wait_for_timeout(1600)
                TS=pg.evaluate("[document.querySelector('#ccm-badge').classList.contains('ccm-dark'),document.querySelector('.cho-btn').classList.contains('ccm-dark')]")
                chk(th+'：網站切到深色時頁首兩顆跟著換',TS==[True,True],TS)
                pg.evaluate("document.getElementById('tdark').remove()");pg.wait_for_timeout(1600)
            pg.click('#ccm-badge');pg.wait_for_timeout(400)
            P=pg.evaluate("(()=>{const p=document.querySelector('.ccm-panel');const cs=getComputedStyle(p);const bs=[...p.querySelectorAll('.ccm-calib,.ccm-force,.ccm-cool-open')].map(b=>{const c=getComputedStyle(b);return [b.className.split(' ')[0],c.backgroundColor,c.height,c.borderTopLeftRadius,c.fontSize,c.borderTopWidth,Math.round(b.getBoundingClientRect().width)].join('|')});const sw=[...p.querySelectorAll('[role=switch]')].map(x=>x.className);return {bg:cs.backgroundColor,rad:cs.borderTopLeftRadius,bs,sw,inl:[...p.querySelectorAll('button')].filter(b=>/background/.test(b.getAttribute('style')||'')).length,txt:p.innerText}})()")
            chk(th+'：面板底色＝Claude 彈出選單、圓角 14',P['bg']==('rgb(48, 48, 48)' if D else 'rgb(255, 255, 255)') and P['rad']=='14px',[P['bg'],P['rad']])
            chk(th+'：校正、強制換串、開啟倒數同一套樣式、同寬（對齊柵格 1 欄）',len(P['bs'])==3 and len(set(x.split('|',1)[1] for x in P['bs']))==1,P['bs'])
            chk(th+'：面板按鈕的底＝面板底、寬＝1 欄 73',all(x.split('|')[1]==P['bg'] and x.split('|')[-1]=='73' for x in P['bs']),[P['bg'],P['bs']])
            chk(th+'：面板裡的按鈕都沒有 inline 底色（全走共用樣式表）',P['inl']==0 and all(c=='ccm-ui-sw' for c in P['sw']),[P['inl'],P['sw']])
            SG=pg.evaluate("(()=>{const f=e=>{const c=getComputedStyle(e);return [c.backgroundImage,c.boxShadow,c.borderTopColor].join('|')};return [f(document.querySelector('.ccm-seg>button[aria-pressed=true]')),f(document.querySelector('.ccm-force'))]})()")
            chk(th+'：分段選項的選中格跟按鈕同一個浮起來元件（沒被較具體的選擇器蓋掉）',SG[0].split('|',1)[1]==SG[1].split('|',1)[1] and SG[0].split('|')[0]!='none',SG)
            AL=pg.evaluate("(()=>{const p=document.querySelector('.ccm-panel');const hs=[...p.querySelectorAll('.ccm-ui-head')];const off=[...p.querySelectorAll('*')].filter(e=>{const c=getComputedStyle(e);return [parseFloat(c.marginTop),parseFloat(c.paddingTop)+parseFloat(c.borderTopWidth)*(c.borderTopStyle==='none'||parseFloat(c.paddingTop)===0?0:1),c.gap==='normal'?0:parseFloat(c.rowGap)].some(v=>v%4!==0)}).map(e=>e.className||e.tagName);return {x:[...new Set(hs.map(h=>Math.round(h.firstChild.getBoundingClientRect().left)))],h:[...new Set(hs.map(h=>Math.round(h.getBoundingClientRect().height)))],off}})()")
            chk(th+'：各段標題對齊同一條左線、標題列同高 28',len(AL['x'])==1 and AL['h']==[28],AL)
            chk(th+'：面板的垂直間距都是 4 的倍數（柵格）',not AL['off'],AL['off'][:6])
            RE=pg.evaluate("[...new Set([...document.querySelectorAll('.ccm-panel .ccm-ui-sw,.ccm-panel .ccm-ui-btn,.ccm-panel .ccm-seg')].filter(e=>!(e.nextElementSibling&&e.nextElementSibling.matches('.ccm-ui-btn'))).map(e=>Math.round(e.getBoundingClientRect().right)))]")
            chk(th+'：開關、按鈕、分段選項的右緣對齊同一條線（文字靠左、控制項靠右）',len(RE)==1,RE)
            SW=pg.evaluate("(()=>{const e=document.querySelector('.ccm-panel .ccm-ui-sw'),c=getComputedStyle(e);return [Math.round(e.getBoundingClientRect().height),c.borderTopLeftRadius]})()")
            chk(th+'：開關是 48×28 的圓形膠囊（跟按鈕同高）',SW==[28,'14px'],SW)
            G=pg.evaluate("(()=>{const ss=document.querySelectorAll('.ccm-sec-cont .ccm-seg');const L=s=>[...s.children].map(c=>Math.round(c.getBoundingClientRect().left));const ph=ss[1].children[0];return {a:L(ss[0]),b:L(ss[1]),ph:[ph.className,ph.textContent,ph.tabIndex,ph.getAttribute('aria-hidden')],st:[...new Set([...document.querySelectorAll('.ccm-panel .ccm-status')].map(e=>Math.round(e.getBoundingClientRect().right)))]}})()")
            chk(th+'：停下來時最左是「--」佔位格（不能 Tab、對讀屏隱藏），四格跟門檻那列對齊',G['ph']==['ccm-seg-ph','--',-1,'true'] and G['a']==G['b'],G)
            chk(th+'：各段狀態字的右緣對齊（沒開關的段落有透明空位）',len(G['st'])==1,G['st'])
            HD=pg.evaluate("[[...document.querySelectorAll('.ccm-panel .ccm-ui-head')].map(h=>h.firstChild.textContent),document.querySelector('.ccm-sec-pause .ccm-status').textContent,!!document.querySelector('.ccm-sec-pause + .ccm-sec-cont')]")
            chk(th+'：沒有「自動續做」標題段，門檻接在自動觸發底下，狀態字＝運作中',('自動續做' not in HD[0]) and HD[1]=='運作中' and HD[2],HD)
            chk(th+'：過時字樣已拿掉',('85%' not in P['txt']) and ('來不及歸檔' not in P['txt']),P['txt'][:80])
            pg.screenshot(path='/tmp/panel_%s_%s.png'%(name,theme),clip={'x':0,'y':0,'width':520,'height':1000})
            pg.keyboard.press('Escape');pg.wait_for_timeout(200)
        else:
            chk(th+lv+'：外框染成狀態色、底色不染',L['bw']=='1px' and L['bc'] not in (TR,'rgba(255, 255, 255, 0.06)','rgba(0, 0, 0, 0.12)') and L['bg']==('rgb(25, 25, 25)' if D else 'rgb(255, 255, 255)'),L)
            pg.screenshot(path='/tmp/look_%s_%s_%s.png'%(name,theme,lv),clip={'x':0,'y':0,'width':700,'height':60})
        b.close()
print('全部通過' if all(res.values()) else '有失敗')
