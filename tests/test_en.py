# v0.17.0 英文介面：語言判斷、送出的文字、兩種語言的格式互相認得、面板字有沒有截斷。
# 用法：python3 test_en.py ../ClaudeChatTools.user.js [壞版名稱]；截圖放 /tmp/en_*.png
import json, os, pathlib, re, sys, urllib.request
from playwright.sync_api import sync_playwright
SRC = open(sys.argv[1], encoding='utf-8').read()
MUT = {  # 改壞的版本：名稱 → (原文, 換成, 應該失敗的那一項)
    'noauto': ("return zh((document.documentElement || {}).lang) || zh(navigator.language) ? 'zh' : 'en';", "return 'zh';", '自動：都不是中文 → 英文'),
    'htmlonly': ("|| zh(navigator.language) ?", "?", '自動：網頁寫 en、瀏覽器是中文 → 中文'),
    'tag': ("(?:・[\\d.]+萬| · [\\d.]+k)", "・[\\d.]+萬", '已有英文標記就不重複附'),
    'cont': ("m = z || l.match(CONT_RE_EN)", "m = z", '英文續做 → 自動繼續'),
    'unit': ("* (z ? 1e4 : 1e3)", "* 1e4", '英文的預估單位是 k'),
    'ready': ("t.match(READY_RE) || t.match(READY_RE_EN)", "t.match(READY_RE)", '英文交接就緒認得'),
    'sug': ("l.match(SUG_RE) || l.match(SUG_RE_EN)", "l.match(SUG_RE)", '英文建議交接認得'),
    'meas': ("|| MEASURE_RE_EN.test(l)", "", '英文量用量 → 送 /context'),
    'count': ("|| x.startsWith(AUTO_PREFIX_EN + 'Continue')", "", '連續次數把兩種語言的自動訊息都算進去'),
    'switch': ("{ setOpt('lang', v); updateMenu(); }", "{ updateMenu(); }", '面板切成中文'),
    'grid': ("const prevKey = TOOLS.lang() + ", "const prevKey = '' + ", '方格圖跟著換語言'),
}
bad = sys.argv[2] if len(sys.argv) > 2 else ''
if bad:
    a, b, target = MUT[bad]  # 這個名稱下面不能重複使用，被蓋掉的話反證全部變成假的「沒抓到」
    assert SRC.count(a) == 1, (bad, SRC.count(a)); SRC = SRC.replace(a, b); print('改壞：', bad, '→ 應該失敗：', target)
SRC = SRC.replace('CTX_WAIT_MS: 30000', 'CTX_WAIT_MS: 2500')
HERE = pathlib.Path(__file__).parent
CID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'; BASE = 'http://127.0.0.1:8767'
CJK = re.compile(r'[　-鿿＀-￯]')
fails = []
def check(n, c, d=''):
    print(('  PASS ' if c else '  FAIL ') + n, '' if c else d)
    if not c: fails.append(n)
def get(p): urllib.request.urlopen(BASE + p).read()
def put(t): urllib.request.urlopen(urllib.request.Request(BASE + '/x', data=json.dumps(t).encode(), method='POST')).read()
CTX = '## Context Usage\n\n**Model:** x  \n**Tokens:** 300k / 1m (30%)\n\n| Category | Tokens | Percentage |\n|---|---|---|\n| Messages | 150k | 15% |\n'
def T(*ms):
    out = []; prev = '00000000-0000-4000-8000-000000000000'
    for i, (snd, txt) in enumerate(ms):
        out.append({'uuid': f'u{i}', 'parent_message_uuid': prev, 'sender': snd, 'content': [{'type': 'text', 'text': txt}], 'attachments': [], 'stop_reason': 'end_turn' if snd == 'assistant' else None}); prev = f'u{i}'
    return {'current_leaf_message_uuid': prev, 'chat_messages': out}
base = lambda *x: T(('human', 'start' + 'a' * 350000), ('human', '/context'), ('assistant', CTX), *x)
def page(br, tree, opt=None, html='en', loc='en-US', dark=False, h=900, scale=1):
    get('/mode/x'); get('/lang/' + html); put(tree)
    ctx = br.new_context(locale=loc, viewport={'width': 900, 'height': h}, device_scale_factor=scale); pg = ctx.new_page()
    if opt is not None: pg.add_init_script("if(!localStorage.getItem('ccm:opt'))localStorage.setItem('ccm:opt',%s)" % json.dumps(json.dumps(opt)))
    pg.add_init_script(SRC)
    pg.goto(BASE + '/chat/' + CID)
    pg.evaluate("document.body.style.fontFamily='Inter,Arial,sans-serif'")  # claude.ai 是無襯線字，比預設的襯線字寬
    if dark: pg.evaluate("document.body.style.background='#262624'")
    pg.wait_for_timeout(3500); return pg
sent = lambda pg: pg.evaluate('window.__sent||[]')
title = lambda pg: pg.get_attribute('.ccm-meter', 'title') or ''
CUT = """root=>[...document.querySelectorAll(root+' button,'+root+' .ccm-status,'+root+' .ccm-ui-head>div:first-child')].filter(e=>e.offsetParent)
 .filter(e=>{const r=document.createRange();r.selectNodeContents(e);const a=r.getBoundingClientRect(),b=e.getBoundingClientRect();
 return a.width>b.width+.5||e.scrollWidth>e.clientWidth+1||a.height>b.height+6}).map(e=>e.textContent)"""
with sync_playwright() as p:
  for name in os.environ.get('ENGINES', 'chromium firefox').split():
    print(name); br = getattr(p, name).launch()
    plain = base(('assistant', 'done'))
    for html, loc, want, label in [('en', 'en-US', 'en', '自動：都不是中文 → 英文'), ('en', 'zh-TW', 'zh', '自動：網頁寫 en、瀏覽器是中文 → 中文'), ('zh-TW', 'en-US', 'zh', '自動：網頁是中文 → 中文')]:
        pg = page(br, plain, html=html, loc=loc); check(label, ('Click' in title(pg)) == (want == 'en') and title(pg), title(pg)); pg.context.close()
    # 用量標記
    pg = page(br, plain); ed = '[data-testid=chat-input]'
    pg.click(ed); pg.keyboard.type('hello'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    s = sent(pg); check('英文用量標記', len(s) == 1 and re.search(r'^hello\s+\[ctx 30% · 300k · (?:Chrome|Firefox|Safari)\]$', s[0].strip()), str(s))
    pg.click(ed); pg.keyboard.type('again [ctx 30% · 300k]'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500)
    check('已有英文標記就不重複附', sent(pg)[-1].count('[ctx') == 1, str(sent(pg))); pg.context.close()
    # 格式：英文介面
    pg = page(br, base(('assistant', 'ok\n[Continue] Next batch: tests; estimate 80k; 2 batches left')))
    pg.wait_for_timeout(1500); s = sent(pg); check('英文續做 → 自動繼續', len(s) == 1 and s[0].startswith('[Auto] Continue (no. 1).') and re.search(r'\[ctx 30% · 300k · [A-Za-z]+\]', s[0]) and not CJK.search(s[0]), str(s)); pg.context.close()
    pg = page(br, base(('assistant', 'ok\n[Continue] Next batch: tests; estimate 250k; 2 batches left')))
    pg.wait_for_timeout(5500); s = [x for x in sent(pg) if x != '/context']; check('英文超過門檻 → 停', len(s) == 1 and s[0].startswith('[Auto] Stop: now 30%, about 55% after the next batch, over the 50% threshold.') and not CJK.search(s[0]), str(s)); pg.context.close()
    pg = page(br, base(('assistant', 'ok\n[Continue] Next batch: tests; estimate 30k; 1 batch left')))
    pg.wait_for_timeout(1500); s = sent(pg); check('英文的預估單位是 k', len(s) == 1 and s[0].startswith('[Auto] Continue'), str(s)); pg.context.close()
    pg = page(br, base(('assistant', 'ok\n[Measure usage] before starting')))
    pg.wait_for_timeout(800); check('英文量用量 → 送 /context', sent(pg)[:1] == ['/context'], str(sent(pg)))
    pg.wait_for_timeout(4500); pg.evaluate("fetch('/v1/code/sessions/cse_TEST')"); pg.wait_for_timeout(4500); s = sent(pg); check('量不到也會補送英文訊息', len(s) == 2 and s[1].startswith('[Auto] Measuring failed'), str(s)); pg.context.close()
    pg = page(br, base(('assistant', 'ok\n[Suggest handoff] At 40%, the stage is finished'))); check('英文建議交接認得', 'Claude suggests a new chat' in title(pg), title(pg)); pg.context.close()
    # 兩種語言互相認得
    pg = page(br, base(('assistant', '好\n〔續做〕下一批：測試；預估 8 萬；剩 2 批')), {'lang': 'en'}); pg.wait_for_timeout(1500); s = sent(pg); check('英文介面也認得中文格式', len(s) == 1 and s[0].startswith('[Auto] Continue'), str(s)); pg.context.close()
    pg = page(br, base(('assistant', 'ok\n[Continue] Next batch: tests; estimate 80k; 2 batches left')), {'lang': 'zh'}); pg.wait_for_timeout(1500); s = sent(pg); check('中文介面也認得英文格式', len(s) == 1 and s[0].startswith('〔自動〕繼續（第 1 次）'), str(s)); pg.context.close()
    c = '\n[Continue] Next batch: tests; estimate 80k; 2 batches left'
    pg = page(br, base(('human', 'go'), ('assistant', 'a' + c), ('human', '〔自動〕繼續（第 1 次）。'), ('assistant', 'b' + c), ('human', '[Auto] Continue (no. 2).'), ('assistant', 'c' + c)))
    pg.wait_for_timeout(1500); s = sent(pg); check('連續次數把兩種語言的自動訊息都算進去', len(s) == 1 and s[0].startswith('[Auto] Continue (no. 3).'), str(s)); pg.context.close()
    # 交接就緒
    op = 'Current state: v1.\nNext: tests.'
    pg = page(br, base(('assistant', f'saved\n[Handoff ready] Opening message: {len(op)} characters\n```\n{op}\n```')))
    check('英文交接就緒認得', pg.evaluate("!!(__ccm.handoffText)||!!document.querySelector('.cho-toast')"), str(pg.evaluate('[__ccm.handoffText,__ccm.err]'))); t = pg.evaluate("(document.querySelector('.cho-toast')||{}).innerText||''")
    check('交接提示是英文', t and not CJK.search(re.sub('標題|v$', '', t)), t); pg.context.close()
    # 面板：深淺色、沒有中文、沒有截斷
    for dark in (False, True):
        pg = page(br, base(('assistant', 'ok\n[Suggest handoff] At 40%, the stage is finished')), {'autoAllow': True, 'lang': 'en'}, dark=dark, h=1250, scale=2)
        pg.evaluate("()=>{const a=document.createElement('a');a.href='/project/p1';a.textContent='P';document.querySelector('[data-testid=chat-header]').prepend(a)}")  # 在 Project 裡才有開場白那一段
        pg.evaluate("__ccmOpening.set('p1','x'.repeat(19999))")
        pg.click('.ccm-meter'); pg.wait_for_timeout(300); check('有開場白那一段', pg.locator('.ccm-open-edit').count() == 1); txt = pg.inner_text('.ccm-panel').replace('語言 Language', '').replace('中文', '')
        check(f'面板沒有中文 {"深" if dark else "淺"}', not CJK.search(txt), str(CJK.findall(txt))); cut = pg.evaluate(CUT, '.ccm-panel') + pg.evaluate(CUT, '[data-testid=session-title-split]')
        check(f'面板與頁首沒有截斷 {"深" if dark else "淺"}', not cut, str(cut))
        pg.click('.ccm-open-edit'); cut = pg.evaluate(CUT, '.ccm-sec-open'); check('編輯開場白沒有截斷、沒有中文', not cut and not CJK.search(pg.inner_text('.ccm-sec-open')), str(cut)); pg.click('.ccm-open-cancel')
        pg.screenshot(path=f'/tmp/en_panel_{name}_{"dark" if dark else "light"}.png')
        if dark: pg.context.close(); continue
        pg.click('.ccm-sec-lang .ccm-seg>button[data-v=zh]'); pg.wait_for_timeout(300)
        check('面板切成中文', '停止門檻' in pg.inner_text('.ccm-panel') and pg.evaluate("JSON.parse(localStorage['ccm:opt']).lang") == 'zh', pg.inner_text('.ccm-panel')[:60])
        pg.screenshot(path=f'/tmp/zh_panel_{name}.png'); pg.context.close()
    # 頁首交接鈕的每一種狀態字，英文都放得下
    pg = page(br, plain)
    w = pg.evaluate("""()=>{const m=document.querySelector('.ccm-meter'),b=document.createElement('button');b.className=m.className.replace('ccm-meter','');m.after(b);
      return ['Moving…','Ready','Waiting…','Suggested','Hand off'].map(t=>{b.textContent=t;const r=document.createRange();r.selectNodeContents(b);return [t,Math.round(r.getBoundingClientRect().width),b.clientWidth-20]})}""")
    check('頁首狀態字都放得下', all(x[1] <= x[2] for x in w), str(w)); pg.context.close()
    # 方格圖：換語言時跟著重畫
    ctx = br.new_context(locale='en-US'); pg = ctx.new_page(); pg.goto((HERE / 'mock_grid.html').as_uri()); pg.evaluate("document.documentElement.lang='en'"); pg.add_script_tag(content=SRC); pg.wait_for_timeout(900)
    t0 = pg.inner_text('.cug-expand'); pg.click('.cug-expand'); pg.wait_for_timeout(200); t1 = pg.inner_text('.cug-card')
    check('方格圖是英文', t0 == 'Show usage details' and 'Not counted' in t1 and not CJK.search(t1), t0 + t1[-80:]); pg.screenshot(path=f'/tmp/en_grid_{name}.png')
    pg.evaluate("document.documentElement.lang='zh-TW';document.body.append('x')"); pg.wait_for_timeout(900); t2 = pg.inner_text('.cug-card'); check('方格圖跟著換語言', '未計入總量' in t2 and 'Not counted' not in t2, t2[-80:]); ctx.close()
    # 翻頁鐘
    ctx = br.new_context(locale='en-US', viewport={'width': 1280, 'height': 720}); pg = ctx.new_page(); get('/lang/en'); pg.add_init_script(SRC); pg.goto(BASE + '/chat/' + CID); pg.wait_for_timeout(1500)
    pg.evaluate('__cfcTest(200000)'); pg.wait_for_timeout(1500); t = pg.evaluate("[...document.querySelectorAll('.cfc-title')].map(e=>e.textContent).join('|')+[...document.querySelectorAll('.rotor-group-heading')].map(e=>getComputedStyle(e,'::before').content+e.textContent).join()")
    check('翻頁鐘是英文', 'waiting for the reset' in t and 'Resets ' in t and not CJK.search(t), t); pg.screenshot(path=f'/tmp/en_clock_{name}.png'); ctx.close(); br.close()
get('/lang/zh-TW')
if bad: print('抓到了' if target in fails else '沒抓到', bad); sys.exit(0 if target in fails else 1)
print('全部通過' if not fails else f'{len(fails)} 項失敗'); sys.exit(1 if fails else 0)
