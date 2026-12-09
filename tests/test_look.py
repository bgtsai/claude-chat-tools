# v0.13.0：頁首用量標籤與交接鈕的樣子（mockup 2-A＋3-A＋4-B）。用法：python3 test_look.py ../ClaudeChatTools.user.js（先 python3 server.py &）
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
return {bw:s.borderTopWidth,bg:s.backgroundColor,dot:d?getComputedStyle(d).backgroundColor:'',txt:e.textContent,btn:b?b.textContent.trim():'',bbw:bs?bs.borderTopWidth:'',bbg:bs?bs.backgroundColor:''}})()"""
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name)
    for used,lv,dot in [(300000,'一般','rgb(46, 158, 107)'),(580000,'黃燈','rgb(201, 138, 0)'),(700000,'紅燈','rgb(200, 55, 45)')]:
        b=getattr(p,name).launch();pg=b.new_context().new_page()
        pg.goto(BASE+'/mode/x');post('/x',T(('human','做'),('assistant','好')));post('/sess',SESS(used))
        pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID+'?hdr=new');pg.wait_for_timeout(4500)
        L=pg.evaluate(LOOK)
        chk(lv+'：標籤沒有外框、有底色、圓點顏色',L['bw']=='0px' and L['bg'] not in ('rgba(0, 0, 0, 0)','transparent') and L['dot']==dot,L)
        if lv=='一般':
            chk('交接鈕寫「交接」、沒有外框、有淡灰底',L['btn']=='交接' and L['bbw']=='0px' and L['bbg'] not in ('rgba(0, 0, 0, 0)','transparent'),L)
            bg0=L['bg'];pg.hover('#ccm-badge');pg.wait_for_timeout(300)
            chk('移上去底色深一階',pg.evaluate(LOOK)['bg']!=bg0,[bg0,pg.evaluate(LOOK)['bg']])
            pg.mouse.move(5,600);pg.wait_for_timeout(200)
            pg.screenshot(path='/tmp/look_%s.png'%name,clip={'x':0,'y':0,'width':700,'height':60})
        if lv=='黃燈': chk('黃燈：淡黃底',L['bg']=='rgb(253, 243, 220)',L['bg'])
        b.close()
print('全部通過' if all(res.values()) else '有失敗')
