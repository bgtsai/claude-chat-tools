# v0.20.0：面板的「目前狀態」：Claude 建議換串 ＞ 已到停止門檻 ＞ 快到停止門檻（黃燈）＞ 正常；不再顯示公式估的回本輪數。
# 用法：python3 test_status.py ../ClaudeChatTools.user.js [壞版名稱]（先 python3 server.py &；ENGINES=chromium 只跑一個）
import json,os,sys,urllib.request
from playwright.sync_api import sync_playwright
SRC=open(sys.argv[1],encoding='utf-8').read()
MUT={
 'order':[("L.switchWorth ? tr('Claude 建議換串') : L.over ? tr('已到停止門檻')","L.over ? tr('已到停止門檻') : L.switchWorth ? tr('Claude 建議換串')")],
 'no_over':[("L.over ? tr('已到停止門檻') : L.pct","L.pct")],
 'yellow_over':[("state.last.over = pct >= opts().thr;","state.last.over = pct >= CFG.WARN_PCT;")],
 'no_yellow':[("L.pct >= CFG.WARN_PCT ? tr('快到停止門檻') : tr('正常')","tr('正常')")],
 'no_reason':[("if (L.suggest) j.append(","if (false) j.append(")],
}
if len(sys.argv)>2:
    for a,b in MUT[sys.argv[2]]: assert SRC.count(a)==1,a; SRC=SRC.replace(a,b)
CID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';BASE='http://127.0.0.1:8767'
def post(path,body): urllib.request.urlopen(urllib.request.Request(BASE+path,data=json.dumps(body).encode(),method='POST')).read()
def tree(txt): return {"current_leaf_message_uuid":"u1","chat_messages":[
    {"uuid":"u0","parent_message_uuid":"00000000-0000-4000-8000-000000000000","sender":"human","content":[{"type":"text","text":"做吧"}],"attachments":[]},
    {"uuid":"u1","parent_message_uuid":"u0","sender":"assistant","content":[{"type":"text","text":txt}],"attachments":[],"stop_reason":"end_turn"}]}
SUG='好了。\n〔建議交接〕目前 40%，下一階段約 80 次工具呼叫，換新對話串約 48 次後回本。'
WHY='換新對話串約 48 次後回本'
bad=0
def chk(k,v,info=''):
    global bad; bad+=not v; print('  ','PASS' if v else 'FAIL',k,'' if v else info)
with sync_playwright() as p:
  for name in (os.environ.get('ENGINES') or 'chromium firefox').split():
    print(name);br=getattr(p,name).launch()
    for lang in ('zh','en'):
      for k,txt,used,opt,want in [
        ('平常','好了。',300000,{},('正常','normal')),
        ('黃燈、沒建議','好了。',470000,{},('快到停止門檻','near the stop threshold')),
        ('紅燈、沒建議','好了。',520000,{},('已到停止門檻','reached the stop threshold')),
        ('門檻選 55%、用量 56%','好了。',560000,{'thr':0.55},('已到停止門檻','reached the stop threshold')),
        ('有建議、不亮紅燈',SUG,300000,{},('Claude 建議換串','Claude suggests a new chat')),
        ('有建議、紅燈',SUG,520000,{},('Claude 建議換串','Claude suggests a new chat'))]:
        pg=br.new_context().new_page();pg.goto(BASE+'/mode/x');post('/x',tree(txt))
        post('/sess',{"response_shape":{"id":"cse_TEST","external_metadata":{"context_usage":{"max_tokens":1000000,"used_tokens":used}}}})
        pg.evaluate("o=>localStorage.setItem('ccm:opt',JSON.stringify(o))",{'lang':lang,**opt})
        pg.add_init_script(SRC);pg.goto(BASE+'/chat/'+CID);pg.wait_for_timeout(3000);pg.click('.ccm-meter');pg.wait_for_timeout(300)
        got=pg.locator('.ccm-state').all_inner_texts();panel=pg.inner_text('.ccm-panel');head={'zh':'目前狀態：','en':'Status: '}[lang]+want[lang=='en']
        chk(f'{lang} {k}',got==[want[lang=='en']] and head in panel and (WHY in panel)==(txt is SUG),[got,panel[:200]])
        chk(f'{lang} {k}：沒有公式估的回本','公式估計' not in panel and 'pays off' not in panel,panel[:200]);pg.context.close()
    br.close()
print('全部通過' if not bad else f'{bad} 項失敗');sys.exit(1 if bad else 0)
