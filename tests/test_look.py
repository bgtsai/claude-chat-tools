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
            if D: chk(th+'：標籤 1px 12% 白外框、底＝頁面色、沒陰影',L['bw']=='1px' and L['bg']=='rgb(25, 25, 25)' and L['sh']=='none' and L['bc'] in ('rgba(255, 255, 255, 0.12)',),L)
            else: chk(th+'：標籤白底、透明外框、有陰影',L['bw']=='1px' and L['bg']=='rgb(255, 255, 255)' and L['bc']==TR and L['sh']!='none',L)
            A=pg.evaluate("(()=>{const b=document.querySelector('.cho-btn');return {a:[...b.attributes].map(x=>x.name).filter(n=>!['type','class','aria-label','title','style','data-ready','data-hov'].includes(n)),k:b.children.length,col:getComputedStyle(b).color,hc:getComputedStyle(b.parentElement).color}})()")
            chk(th+'：交接鈕是自己新建的（沒帶標題按鈕的屬性與內層）、字色跟頁首',not A['a'] and A['k']==0 and A['col']==A['hc'],A)
            chk(th+'：交接鈕跟標籤同一套膠囊',L['btn']=='交接' and L['bbg']==L['bg'] and L['bbc']==L['bc'] and L['bsh']==L['sh'],L)
            k='bc' if D else 'sh';v0=L[k];pg.hover('#ccm-badge');pg.wait_for_timeout(300)
            v1=pg.evaluate(LOOK)[k];chk(th+'：移上去 '+('外框變亮' if D else '陰影加深'),v1!=v0,[v0,v1])
            pg.mouse.move(5,600);pg.wait_for_timeout(200)
            chk(th+'：順序 ⋯→用量→交接',pg.evaluate(ORDER)=='⋯→用量→交接',pg.evaluate(ORDER))
            # 模擬 claude.ai 重畫頁首把 ⋯ 排到交接鈕後面（2026-12-10 實測的錯位）
            pg.evaluate("(()=>{const b=document.querySelector('.cho-btn'),m=[...b.parentElement.children].find(c=>/更多選項/.test(c.getAttribute('aria-label')||''));m.before(b)})()")
            pg.wait_for_timeout(1500)
            chk(th+'：被重排成 交接→⋯ 後自己擺回',pg.evaluate(ORDER)=='⋯→用量→交接',pg.evaluate(ORDER))
            pg.screenshot(path='/tmp/look_%s_%s.png'%(name,theme),clip={'x':0,'y':0,'width':700,'height':60})
            chk(th+'：交接鈕提示不再提剪貼簿',pg.evaluate("document.querySelector('.cho-btn').title").startswith('請 Claude 歸檔並寫交接'),pg.evaluate("document.querySelector('.cho-btn').title"))
            pg.click('#ccm-badge');pg.wait_for_timeout(400)
            P=pg.evaluate("(()=>{const p=document.querySelector('.ccm-panel');const cs=getComputedStyle(p);const bs=[...p.querySelectorAll('.ccm-calib,.ccm-force,.ccm-cool-open')].map(b=>{const c=getComputedStyle(b);return [b.className.split(' ')[0],c.backgroundColor,c.height,c.borderTopLeftRadius,c.fontSize,c.borderTopWidth].join('|')});const sw=[...p.querySelectorAll('[role=switch]')].map(x=>x.className);return {bg:cs.backgroundColor,rad:cs.borderTopLeftRadius,bs,sw,inl:[...p.querySelectorAll('button')].filter(b=>/background/.test(b.getAttribute('style')||'')).length,txt:p.innerText}})()")
            chk(th+'：面板底色＝Claude 彈出選單、圓角 14',P['bg']==('rgb(48, 48, 48)' if D else 'rgb(255, 255, 255)') and P['rad']=='14px',[P['bg'],P['rad']])
            chk(th+'：校正、強制換串、開啟倒數同一套樣式',len(P['bs'])==3 and len(set(x.split('|',1)[1] for x in P['bs']))==1,P['bs'])
            chk(th+'：面板裡的按鈕都沒有 inline 底色（全走共用樣式表）',P['inl']==0 and all(c=='ccm-ui-sw' for c in P['sw']),[P['inl'],P['sw']])
            chk(th+'：過時字樣已拿掉',('85%' not in P['txt']) and ('來不及歸檔' not in P['txt']),P['txt'][:80])
            pg.screenshot(path='/tmp/panel_%s_%s.png'%(name,theme),clip={'x':0,'y':0,'width':420,'height':900})
            pg.keyboard.press('Escape');pg.wait_for_timeout(200)
        else:
            chk(th+lv+'：外框染成狀態色、底色不染',L['bw']=='1px' and L['bc'] not in (TR,'rgba(255, 255, 255, 0.12)') and L['bg']==('rgb(25, 25, 25)' if D else 'rgb(255, 255, 255)'),L)
            pg.screenshot(path='/tmp/look_%s_%s_%s.png'%(name,theme,lv),clip={'x':0,'y':0,'width':700,'height':60})
        b.close()
print('全部通過' if all(res.values()) else '有失敗')
