"""v0.23.0：每個 Project 的開場白、〔新串設定〕（名稱、模型、強度）、Project 頁的〔填入開場白〕。
用法：python3 test_opening.py ../ClaudeChatTools.user.js [壞版名稱]；ENGINES=chromium 只跑一個引擎。用 mock_handover.html，不用開 server.py。
壞版的值是（原文, 改壞, 應該失敗的那一項）。截圖在 shots/opening_*.png"""
import json, os, pathlib, sys
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent
SRC = open(sys.argv[1], encoding='utf-8').read()
MUT = {
 'twice': ("return !o || TOOLS.opening.has(id, text) ? text :", "return !o ? text :", '整段抄進來時不重複加'),
 'noadd': ("const text = given && given.trim() ? O.add(pid, given) : '';", "const text = given || '';", '開場白加在前面、一則送出'),
 'name': ("if (custom && names.newName) names.newName = custom;", "", '指定名稱'),
 'effort': ("for (const k of ['model', 'effort']) {", "for (const k of ['model']) {", '指定模型與強度'),
 'exact': ("(!a.ver || a.ver === b.ver)", "(!a.ver || b.ver.startsWith(a.ver))", 'Opus 5 不會選成 Opus 5.6'),
 'raweff': (": t.trim().toLowerCase().startsWith(raw))", ": false)", '沒看過的強度也能選'),
 'inherit': ("effort: set.effort || (here && here.effort) || ''", "effort: set.effort || ''", '沒指定時沿用舊串'),
 'touch': ("    if (done()) return '';\n    try {", "    try {", '跟目標一樣就不碰選單'),
 'paid': ("return paid ? tr('「{x}」要另外付費，不自動選', { x: want })", "if (paid) paid.click(); return paid ? tr('「{x}」要另外付費，不自動選', { x: want })", '不代替使用者選要付費的'),
 'nonote': ("picked.note ? text + '\\n\\n' + picked.note : text", "text", '選不到照開並註明'),
 'soft': ("if (e && goal.soft !== k)", "if (e)", '換模型後沒有強度不提醒'),
 'fence': ("t = txt.replace(/```[\\s\\S]*?```/g, ''),", "t = txt,", '程式碼區塊裡的不算'),
 'draft': ("O.add(pid, (x.innerText || '').trim())", "O.get(pid)", '填入時留住已打的字'),
 'ime': ("if (openForm && openForm.composing && openForm.ta.isConnected) return;", "", '選字中不重畫'),
 'passset': ("{ auto: true, set: pr.set }", "{ auto: true }", '從對話樹讀到就照設定開'),
}
want = None
if len(sys.argv) > 2:
    a, b, want = MUT[sys.argv[2]]; assert SRC.count(a) == 1, (sys.argv[2], SRC.count(a)); SRC = SRC.replace(a, b)
MOCK = (ROOT / 'mock_handover.html').read_text(encoding='utf-8')
SHOTS = ROOT / 'shots'; SHOTS.mkdir(exist_ok=True)
CID = 'c5d4d1cb-b313-4674-be05-527b63d04d61'; OLD = 'https://claude.ai/chat/' + CID; PID = '019dcf9d-cf82-75d7-bcc3-c291415b7b64'
OPEN = '請先讀 repo example/notes 的規則檔，照裡面的原則回答我。\n\n1. 第一步：讀完全部\n2. 第二步：安裝工具，做完再回覆，不要只看預覽就當讀完'
TASK = '讀完之後：接續 X 專案，交接在 docs/HANDOFF.md'
res = {}
class Caught(Exception): pass
def chk(k, v, info=''):
    res[k] = res.get(k, True) and bool(v); print('  ', 'PASS' if v else 'FAIL', k, '' if v else info, flush=True)
    if want == k and not v: raise Caught
sq = lambda t: ''.join((t or '').split())
def page(b, opts=None, opening=OPEN, url=OLD, dark=False, tree=None):
    ctx = b.new_context(viewport={'width': 1200, 'height': 1000}, locale='zh-TW', color_scheme='dark' if dark else 'light')
    def h(r):
        u = r.request.url
        if tree and '/chat_conversations/' in u: return r.fulfill(status=200, content_type='application/json', body=json.dumps(tree))
        if '/api/' in u or '/v1/' in u: return r.fulfill(status=200, content_type='application/json', body='{}')
        r.fulfill(status=200, content_type='text/html', body=MOCK)
    ctx.route('https://claude.ai/**', h)
    ls = {'ccm:opening': {PID: opening}} if opening else {}
    ctx.add_init_script('if(!sessionStorage.mockOpts){sessionStorage.setItem("mockOpts",%s);const o=%s;for(const k in o)localStorage.setItem(k,JSON.stringify(o[k]))}' % (json.dumps(json.dumps(dict(opts or {}, dark=dark))), json.dumps(ls)))
    ctx.add_init_script('document.addEventListener("DOMContentLoaded",()=>{%s;fetch("/api/organizations/11111111-2222-3333-4444-555555555555/ping")});' % SRC)
    p = ctx.new_page(); p.set_default_timeout(8000); p.goto(url); return p
def go(p, text=TASK, st=None):
    p.wait_for_selector('.cho-btn')
    p.evaluate('([t,s])=>{window.__cho.run(t,{auto:true,set:s})}', [text, st or {}])
    p.wait_for_selector('.cho-toast:has-text("交接完成")', timeout=60000)
    return p.evaluate('()=>({sent:window.__mock.sent,pick:window.__mock.sentPick,names:window.__mock.names,opened:window.__mock.opened,clicked:window.__mock.clicked,toast:document.querySelector(".cho-toast").innerText,menus:document.querySelectorAll("[role=menu]").length})')
NEW = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
def run(b, tag):
    p = page(b); r = go(p)
    chk('開場白加在前面、一則送出', sq(r['sent']) == sq(OPEN + TASK), r['sent'])
    chk('跟目標一樣就不碰選單', r['opened'] == 0, r['opened']); chk('沒指定名稱時加一號', r['names'][NEW] == '自動交接對話串_V2', r['names']); p.context.close()
    p = page(b); r = go(p, OPEN + '\n\n' + TASK); chk('整段抄進來時不重複加', sq(r['sent']) == sq(OPEN + TASK), r['sent']); p.context.close()
    p = page(b, opening=''); r = go(p); chk('沒設定開場白就照原樣送', sq(r['sent']) == sq(TASK), r['sent']); p.context.close()
    p = page(b); r = go(p, st={'name': '古生物筆記', 'model': 'Sonnet 5.6', 'effort': '低'})
    chk('指定名稱', r['names'][NEW] == '古生物筆記' and r['names'][CID] == '(old)自動交接對話串_V1', r['names'])
    chk('指定模型與強度', r['pick'] == ['Sonnet 5.6', '低'] and '沒選到' not in r['sent'] and r['menus'] == 0, r); p.context.close()
    p = page(b); r = go(p, st={'model': 'Opus 5', 'effort': '超高'}); chk('Opus 5 不會選成 Opus 5.6', r['pick'] == ['Opus 5', '超高'], r['pick']); p.context.close()
    p = page(b); r = go(p, st={'model': 'claude sonnet', 'effort': 'max'}); chk('只寫系列名選最新的', r['pick'] == ['Sonnet 5.6', '最高'], r['pick']); p.context.close()
    # 網頁上的強度是動態的：對照表裡沒有的字也選得到、沿用得到
    p = page(b, {'extra': ['極致']}); r = go(p, st={'effort': '極致'}); chk('沒看過的強度也能選', r['pick'] == ['Opus 5.6', '極致'] and '沒選到' not in r['sent'], r); p.context.close()
    p = page(b, {'extra': ['極致'], 'chat': ['Sonnet 5.6', '極致']}); r = go(p); chk('沒看過的強度也能沿用', r['pick'] == ['Sonnet 5.6', '極致'], r['pick']); p.context.close()
    p = page(b); r = go(p, st={'effort': '亂寫'}); chk('沒有這個強度會註明', r['pick'] == ['Opus 5.6', '中'] and '選單裡沒有「亂寫」' in r['sent'], r); p.context.close()
    p = page(b, {'chat': ['Opus 5.5', '高']}); r = go(p); chk('沒指定時沿用舊串', r['pick'] == ['Opus 5.5', '高'], r['pick']); p.context.close()
    p = page(b, {'en': True, 'cur': ['Opus 5.6', 'Medium']}); r = go(p, st={'model': 'Sonnet 5.5', 'effort': '超高'}); chk('英文介面', r['pick'] == ['Sonnet 5.5', 'Extra high'], r['pick']); p.context.close()
    p = page(b); r = go(p, st={'model': 'Fable 5.2'}); chk('不代替使用者選要付費的', r['clicked'] == [] and '要另外付費' in r['sent'], r); p.context.close()
    for o, m in (({'pick': 'dead'}, 'Sonnet 5.6'), ({'pick': 'stuck'}, 'Sonnet 5.6'), ({'pick': False}, 'Sonnet 5.6'), ({}, 'Sonnet 9')):
        p = page(b, o); r = go(p, st={'model': m, 'name': '新名'})
        chk('選不到照開並註明', sq(r['sent']).startswith(sq(OPEN + TASK)) and '原本要用' + m in sq(r['sent']) .replace(sq(m), m) and '模型沒選到' in r['toast'] and r['names'][NEW] == '新名' and r['menus'] == 0, [o, r]); p.context.close()
    p = page(b); r = go(p, st={'model': 'Haiku 5.5'}); chk('換模型後沒有強度不提醒', r['pick'][0] == 'Haiku 5.5' and '沒選到' not in r['sent'], r)
    ps = lambda t: p.evaluate('t=>window.__ccmParseSet(t)', t)
    chk('解析：三項', ps('好\n〔新串設定〕名稱：A；B 筆記；模型：Sonnet 5.6；強度：低\n〔交接就緒〕開場白 3 字') == {'name': 'A；B 筆記', 'model': 'Sonnet 5.6', 'effort': '低'}, ps('〔新串設定〕名稱：A；B 筆記；模型：Sonnet 5.6；強度：低'))
    chk('解析：可省略、英文', ps('〔新串設定〕強度：高') == {'effort': '高'} and ps('[New chat] name: My notes; model: Opus 5.6') == {'name': 'My notes', 'model': 'Opus 5.6'} and ps('沒有') == {})
    chk('程式碼區塊裡的不算', ps('〔交接就緒〕開場白 3 字\n```\n〔新串設定〕名稱：X\n```') == {}); p.context.close()
    # 確認框
    p = page(b); p.wait_for_selector('.cho-btn'); p.evaluate('t=>{window.__cho.run(t,{set:{model:"Sonnet 5.6"}})}', TASK); p.wait_for_selector('.cho-dialog'); t = p.inner_text('.cho-dialog')
    chk('確認框寫出模型與開場白', 'Sonnet 5.6' in t and '自動加上這個 Project 的開場白' in t, t); p.screenshot(path=str(SHOTS / f'opening_dialog_{tag}.png')); p.context.close()
    # Project 頁的按鈕
    U = 'https://claude.ai/project/' + PID
    p = page(b, {'draft': '我先打的字'}, url=U); p.wait_for_selector('.cho-fill'); p.screenshot(path=str(SHOTS / f'opening_fill_{tag}.png')); p.click('.cho-fill'); p.wait_for_timeout(1500)
    ed = p.inner_text('[data-testid=chat-input]'); chk('填入時留住已打的字', sq(ed) == sq(OPEN + '我先打的字'), ed); chk('填入不送出、填完按鈕收起', p.evaluate('window.__mock.sent') is None and p.locator('.cho-fill').count() == 0); p.context.close()
    p = page(b, opening='', url=U); p.wait_for_timeout(1500); chk('沒設定就沒有按鈕', p.locator('.cho-fill').count() == 0)
    p.context.close()
    # 面板
    for dark in (False, True):
        p = page(b, opening='', dark=dark); p.wait_for_selector('#ccm-badge'); p.click('#ccm-badge'); S = '.ccm-sec-open'
        chk('面板有這一段、寫沒有設定', '沒有設定' in p.inner_text(S), p.inner_text(S)); p.click('.ccm-open-edit'); p.keyboard.type('abc'); n = p.evaluate('__ccmPause(true);__ccmPause(false);1'); p.keyboard.type('def')
        chk('重畫不打斷打字', p.input_value('.ccm-ui-area') == 'abcdef' and '還沒儲存' in p.inner_text(S), p.input_value('.ccm-ui-area'))
        same = p.evaluate("()=>{const t=document.querySelector('.ccm-ui-area');t.dispatchEvent(new Event('compositionstart'));let out=0;t.addEventListener('blur',()=>out++);__ccmPause(true);const r=out;t.dispatchEvent(new Event('compositionend'));__ccmPause(false);return r}")
        chk('選字中不重畫', same == 0, same); p.fill('.ccm-ui-area', OPEN); p.locator(S).scroll_into_view_if_needed(); p.screenshot(path=str(SHOTS / f'opening_panel_{tag}_{"dark" if dark else "light"}.png'))
        p.click('.ccm-open-cancel'); chk('取消不存', p.evaluate("__ccmOpening.get('%s')" % PID) == ''); p.click('.ccm-open-edit'); p.fill('.ccm-ui-area', OPEN + '\n\n'); p.click('.ccm-open-save')
        chk('儲存、顯示字數', p.evaluate("__ccmOpening.get('%s')" % PID) == OPEN and '已設定 %d 字' % len(OPEN) in p.inner_text(S), p.inner_text(S)); p.context.close()
    # 從對話樹一路到新對話串
    txt = '好\n〔新串設定〕名稱：樹上的名字；模型：Sonnet 5.6\n〔交接就緒〕開場白 %d 字\n```\n%s\n```' % (len(TASK), TASK)
    ms = [('human', '做吧' * 50), ('assistant', txt)]; tr = {'current_leaf_message_uuid': 'u1', 'chat_messages': [{'uuid': 'u%d' % i, 'parent_message_uuid': 'u%d' % (i - 1) if i else '00000000-0000-4000-8000-000000000000', 'sender': s, 'stop_reason': 'end_turn', 'content': [{'type': 'text', 'text': t}], 'attachments': []} for i, (s, t) in enumerate(ms)]}
    p = page(b, tree=tr); p.wait_for_selector('.cho-toast:has-text("交接完成")', timeout=60000); r = p.evaluate('()=>[window.__mock.sent,window.__mock.names,window.__mock.sentPick]')
    chk('從對話樹讀到就照設定開', sq(r[0]) == sq(OPEN + TASK) and r[1][NEW] == '樹上的名字' and r[2] == ['Sonnet 5.6', '中'], r); p.context.close()
with sync_playwright() as pw:
    try:
        for e in os.environ.get('ENGINES', 'chromium firefox').split():
            print(e); b = getattr(pw, e).launch(); run(b, e); b.close()
    except Caught: print('抓到'); os._exit(0)
if want: print('沒抓到'); sys.exit(1)
print('全部通過' if all(res.values()) else '有失敗'); sys.exit(0 if all(res.values()) else 1)
