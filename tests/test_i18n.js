// 中英文對照與固定格式的檢查。用法：node test_i18n.js ../ClaudeChatTools.user.js（要先 npm i acorn acorn-walk）
// 1. 每個 tr('…') 都有英文，{n} 這類要填的值兩邊一致，英文裡沒有中文字  2. 沒有漏包 tr() 的中文
// 3. 從腳本抽出真正的判斷式，比對 rules/ 兩份規則檔的範例；改壞一個標點要認不出來
const fs = require('fs'), path = require('path'), acorn = require('acorn'), walk = require('acorn-walk');
const src = fs.readFileSync(process.argv[2], 'utf8'), ast = acorn.parse(src, { ecmaVersion: 2022, locations: true });
const ZH = /[　-鿿＀-￯]/;
let bad = 0; const check = (n, ok, d = '') => { console.log((ok ? '  PASS ' : '  FAIL ') + n, ok ? '' : d); if (!ok) bad++; };
let en = null;
walk.simple(ast, { VariableDeclarator(x) { if (x.id.name === 'EN') en = x.init; } });
const EN = Object.fromEntries(en.properties.map(p => [p.key.value, p.value.value]));
const miss = [], bare = [];
// 不翻譯的：協定文字、腳本名稱、存檔用的識別值、兩種語言並列的標題、中文專用的格式
const KEEP = new Set(['Claude 對話工具', '〔自動〕', '伺服器', '繼續', '額度已重置', '語言 Language', '中文', '萬', '暫停', ' 萬', '・', '、', '日', '一', '二', '三', '四', '五', '六']);
walk.ancestor(ast, {
    Literal(x, _, anc) {
        if (x.regex || typeof x.value !== 'string' || !ZH.test(x.value) || (x.start > en.start && x.end < en.end)) return;
        if (anc.some(n => n.type === 'CallExpression' && n.callee.name === 'tr')) { if (EN[x.value] == null) miss.push(x.value); }
        else if (EN[x.value] == null && !KEEP.has(x.value)) bare.push(x.loc.start.line + ' ' + x.value);
    },
    TemplateLiteral(x) { const t = x.quasis.map(q => q.value.raw).join('').replace(/\/\*[\s\S]*?\*\//g, ''); if (ZH.test(t) && !/年.*月.*日/.test(t)) bare.push(x.loc.start.line + ' 樣板字串'); },
});
check('每個 tr() 都有英文', !miss.length, miss.join(' | ')); check('沒有漏包的中文', !bare.length, bare.join(' | '));
const vars = s => (s.match(/\{\w+\}/g) || []).sort().join();
const diff = Object.entries(EN).filter(([k, v]) => vars(k) !== vars(v) || ZH.test(v)).map(e => e[0]);
check('要填的值一致、英文裡沒有中文', !diff.length, diff.join(' | '));

const re = name => eval(src.match(new RegExp('const ' + name + ' = (/.*?/[a-z]*);'))[1]);
const N = { cont: ['CONT_RE', 'CONT_RE_EN'], ready: ['READY_RE', 'READY_RE_EN'], sug: ['SUG_RE', 'SUG_RE_EN'], meas: ['MEASURE_RE', 'MEASURE_RE_EN'], set: ['SET_RE', 'SET_RE_EN'] };
['zh-TW', 'en'].forEach((lang, i) => {
    const md = fs.readFileSync(path.join(__dirname, '..', 'rules', `claude-rules.${lang}.md`), 'utf8');
    const line = h => md.split('\n').map(l => l.trim()).find(l => l.startsWith(h)).replace(/<(數字|number)>/g, '12').replace(/<[^>]+>/g, 'X');
    const heads = i ? ['[Continue]', '[Handoff ready]', '[Suggest handoff]', '[Measure usage]', '[New chat]'] : ['〔續做〕', '〔交接就緒〕', '〔建議交接〕', '〔量用量〕', '〔新串設定〕'];
    Object.values(N).forEach((names, j) => {
        const r = re(names[i]), l = line(heads[j]);
        check(`${lang} ${heads[j]} 範例認得`, r.test(l), l);
        check(`${lang} ${heads[j]} 少一個括號就不認`, !r.test(l.slice(1)), l.slice(1));
    });
    const c = line(heads[0]); check(`${lang} 續做的分號改掉就不認`, !re(N.cont[i]).test(c.replace(/[；;]/, ',')));
    const tags = md.match(/\[ctx [^\]]+\]/g); check(`${lang} 用量標記範例認得`, tags && tags.every(t => re('TAG_RE').test(t)), String(tags));
    // 規則檔引用的〔自動〕訊息，開頭要跟腳本實際送的一樣
    const pre = i ? '[Auto] ' : '〔自動〕', sent = Object.keys(EN).map(k => pre + (i ? EN[k] : k));
    const quoted = [...md.matchAll(/`((?:〔自動〕|\[Auto\] )[^`]+)`/g)].map(m => m[1]);
    const lost = quoted.filter(q => !sent.some(s => s.startsWith(q))); check(`${lang} 規則檔引用的〔自動〕訊息都存在（${quoted.length} 個）`, quoted.length >= 4 && !lost.length, lost.join(' | '));
});
console.log(bad ? bad + ' 項失敗' : '全部通過'); process.exit(bad ? 1 : 0);
