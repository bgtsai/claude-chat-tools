// ==UserScript==
// @name         Claude 對話工具【除錯用】
// @version      2.3.0.1
// @updateURL    https://github.com/bgtsai/claude-chat-tools/raw/refs/heads/dev/ClaudeChatTools.debug.user.js
// @downloadURL  https://github.com/bgtsai/claude-chat-tools/raw/refs/heads/dev/ClaudeChatTools.debug.user.js
// @description  平常待命，不影響正式版；從選單「開始除錯」或由 Claude 啟動後，執行 dev 分支上的最新版，正式版自動讓位。
// @namespace    https://github.com/bgtsai/claude-chat-tools
// @author       bgtsai
// @match        https://claude.ai/*
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        unsafeWindow
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      github.com
// @connect      raw.githubusercontent.com
// ==/UserScript==

// ── 除錯外殼 v2.3.0.1（由 _scripts/tm_debug_shell 產生，不要手改）──
// 平常待命：不連網路、不碰畫面，跑的是正式版。Claude 在頁面上送出啟動訊號後才接手，正式版會自動讓位。
// 除錯中：先執行上次存下來的 dev 版，同時抓最新的；內容有變就存起來並自動重新整理一次。

// 單獨放在最外層、不加 'use strict'：被執行的腳本才不會看到外殼內部的名稱，也不會被強制成嚴格模式
function __runDebugPayload() { eval(arguments[0]); }

// 網站的內容安全政策（CSP）禁止 eval 時（GitHub、claude.ai），改成插入一段頁面指令碼，用網站自己的 nonce 放行，一樣是當場執行完。
// GM_ 功能用參數傳進去；中途放在 window 上的資料，指令碼第一行就拿走，頁面自己的程式看不到
const __debugPayloadArgs = { GM_registerMenuCommand: typeof GM_registerMenuCommand === 'undefined' ? undefined : GM_registerMenuCommand, GM_unregisterMenuCommand: typeof GM_unregisterMenuCommand === 'undefined' ? undefined : GM_unregisterMenuCommand, GM_xmlhttpRequest: typeof GM_xmlhttpRequest === 'undefined' ? undefined : GM_xmlhttpRequest, GM_getValue: typeof GM_getValue === 'undefined' ? undefined : GM_getValue, GM_setValue: typeof GM_setValue === 'undefined' ? undefined : GM_setValue, GM_info: typeof GM_info === 'undefined' ? undefined : GM_info, unsafeWindow: typeof unsafeWindow === 'undefined' ? undefined : unsafeWindow };
function __runPayloadInPage(code, policyMessage, self) {
    const KEY = '__debug_shell_run__';
    const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    const args = { ...__debugPayloadArgs, window, __runDebugPayload };
    const run = { args: Object.values(args), self, done: false, error: null };
    const script = document.createElement('script');
    const nonce = (/'nonce-([^']+)'/.exec(policyMessage) || [])[1];
    if (nonce) script.nonce = nonce;
    script.textContent = `(function (run) { delete window.${KEY}; try { (function (${Object.keys(args).join(', ')}) {\n${code}\n}).apply(run.self, run.args); } catch (e) { run.error = e; } run.done = true; })(window.${KEY});`;
    const onError = (e) => { run.error = e.error || new Error(e.message); }; // 語法錯誤只會走這裡
    window.addEventListener('error', onError);
    page[KEY] = run;
    (document.head || document.documentElement || document).appendChild(script);
    script.remove();
    delete page[KEY];
    window.removeEventListener('error', onError);
    if (run.error) throw run.error;
    if (!run.done) throw new Error('網站的安全政策不准執行');
}

(() => {
    const SOURCE = 'https://github.com/bgtsai/claude-chat-tools/raw/refs/heads/dev/ClaudeChatTools.user.js'; // 固定只抓自己 repo 的這一支
    const SCRIPT_NAME = 'Claude 對話工具';
    const FILE = 'ClaudeChatTools.user.js';
    const ACTIVE_KEY = '__debug_shell_active_at__';
    const CODE_KEY = '__debug_shell_code__';
    const LIBS_KEY = '__debug_shell_libs__'; // { key: @require 清單, text: 抓回來的內容 }
    const FLAG_KEY = `__debug_shell__:${SCRIPT_NAME}`; // 留在網站上的記號，讓比較早執行的正式版知道要讓位
    const RELOAD_KEY = '__debug_shell_reloaded_for__'; // 這個分頁已經為什麼原因重新整理過
    const ACTIVE_MS = 12 * 60 * 60 * 1000; // 最後一次啟動訊號之後多久自動回到待命 (ms)
    const TIMEOUT_MS = 15000;
    const isTop = window.top === window;

    const active = Date.now() - GM_getValue(ACTIVE_KEY, 0) < ACTIVE_MS;
    const state = { name: SCRIPT_NAME, shell: '2.3.0.1', active, version: null, hash: null, status: active ? 'checking' : 'standby', error: null };

    // FNV-1a 32 位元，跟 build_shell.js --hash 相同：用來確認跑的就是推送的那一份
    function hashOf(text) {
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
        return h.toString(16).padStart(8, '0');
    }
    const versionOf = (code) => (code.match(/^\/\/ @version\s+(\S+)/m) || [])[1] || '?';

    function setFlag(on) {
        try { if (on) localStorage.setItem(FLAG_KEY, '1'); else localStorage.removeItem(FLAG_KEY); } catch { /* 網站不給用 localStorage */ }
    }

    // 給 Claude 從頁面讀的資料；除錯中再加上給使用者看的角落小標籤（滑鼠點得穿，不擋操作）
    function report() {
        if (!document.documentElement) return; // 最早的時候連 <html> 都還沒有，DOMContentLoaded 會再補一次
        document.documentElement.setAttribute('data-debug-shell', JSON.stringify(state));
        if (!active || !isTop || !document.body) return;
        let badge = document.getElementById('__debug_shell_badge__');
        if (!badge) {
            badge = document.createElement('div');
            badge.id = '__debug_shell_badge__';
            document.documentElement.appendChild(badge);
        }
        badge.textContent = state.error ? `除錯中：${state.error}` : `除錯中 v${state.version}・${state.hash}`; // 有些網站 Claude 不能跑 JS，只能看畫面核對
        badge.style.cssText = 'all:initial;position:fixed;left:8px;bottom:8px;z-index:2147483647;pointer-events:none;' +
            'padding:4px 8px;border-radius:4px;font:12px/1.5 sans-serif;color:#fff;max-width:60vw;' +
            `background:${state.error ? '#B23A2E' : '#185FA5'}`;
    }
    function fail(message) { state.status = 'error'; state.error = message; report(); }

    // 同一個原因只整理一次：萬一沒生效，也不會無限重新整理
    function reloadOnce(reason, failure) {
        if (sessionStorage.getItem(RELOAD_KEY) === reason) { fail(failure); return; }
        sessionStorage.setItem(RELOAD_KEY, reason);
        state.status = 'reloading';
        report();
        setTimeout(() => location.reload(), 100);
    }

    function standBy() {
        GM_setValue(ACTIVE_KEY, 0);
        GM_setValue(CODE_KEY, '');
        GM_setValue(LIBS_KEY, '');
        setFlag(false);
        sessionStorage.removeItem(RELOAD_KEY);
        location.reload();
    }

    const requiresOf = (code) => [...code.split('// ==/UserScript==')[0].matchAll(/^\/\/ @require\s+(\S+)/gm)].map((m) => m[1]);

    // 抓一個函式庫；網址帶 #sha256=（Tampermonkey 的寫法）時要驗內容
    async function fetchLib(url) {
        const [address, sri] = url.split('#');
        const text = await new Promise((resolve, reject) => {
            const no = () => reject(new Error(`抓不到函式庫 ${new URL(address).hostname}`));
            GM_xmlhttpRequest({ method: 'GET', url: address, timeout: TIMEOUT_MS, onerror: no, ontimeout: no, onload: (r) => (r.status === 200 ? resolve(r.responseText) : no()) });
        });
        const want = (/sha256[=-]([A-Za-z0-9+/=]+)/.exec(sri || '') || [])[1];
        if (want) {
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
            const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
            if (want !== btoa(String.fromCharCode(...digest)) && want.toLowerCase() !== hex) throw new Error('函式庫內容跟指定的不符');
        }
        return text;
    }

    async function saveAndReload(code) {
        const urls = requiresOf(code);
        const key = urls.join(' ');
        if (urls.length && GM_getValue(LIBS_KEY, '')?.key !== key) {
            try {
                GM_setValue(LIBS_KEY, { key, text: (await Promise.all(urls.map(fetchLib))).join('\n;\n') });
            } catch (e) { fail(e.message); return; }
        }
        GM_setValue(CODE_KEY, code);
        reloadOnce(hashOf(code), '新版存不起來');
    }

    function fetchLatest(cached) {
        GM_xmlhttpRequest({
            method: 'GET',
            url: `${SOURCE}?t=${Date.now()}`,
            timeout: TIMEOUT_MS,
            onerror: () => fail('抓不到新版（網路錯誤）'),
            ontimeout: () => fail('抓不到新版（逾時）'),
            onload: (r) => {
                const code = r.responseText || '';
                // 沒登入 GitHub 時抓到的是網頁；名稱也要對，才確定是這一支
                if (r.status !== 200 || !code.startsWith('// ==UserScript==') || !code.includes(SCRIPT_NAME)) {
                    fail(`抓不到新版（HTTP ${r.status}，可能沒登入 GitHub）`);
                    return;
                }
                if (code === cached) {
                    if (!state.error) state.status = 'latest';
                    report();
                    return;
                }
                saveAndReload(code);
            },
        });
    }

    function start() {
        GM_setValue(ACTIVE_KEY, Date.now());
        setFlag(true);
        if (!active) { state.status = 'starting'; fetchLatest(''); }
    }

    // Claude 在頁面上送的訊號：document.dispatchEvent(new CustomEvent('debug-shell-control', { detail: JSON.stringify({ name, cmd }) }))
    // cmd：status（只回報狀態）、on（啟動或延長）、off（結束，換回正式版）
    document.addEventListener('debug-shell-control', (e) => {
        let msg;
        try { msg = JSON.parse(e.detail); } catch { return; }
        if (msg.name !== SCRIPT_NAME || !isTop) return;
        if (msg.cmd === 'off') { standBy(); return; }
        if (msg.cmd === 'on') start();
        report();
    });

    if (!active) {
        if (GM_getValue(CODE_KEY, '')) { GM_setValue(CODE_KEY, ''); GM_setValue(LIBS_KEY, ''); } // 逾時自動結束的，把存下來的程式清掉
        setFlag(false);
        if (isTop) GM_registerMenuCommand('開始除錯（正式版讓位）', start); // claude.ai 不准 Claude 跑 JS，由使用者自己啟動
        return;
    }

    // ── 除錯中 ──
    setFlag(true);
    document.addEventListener('debug-shell-ask', (e) => { if (e.detail === SCRIPT_NAME) e.preventDefault(); }); // 回答正式版：我在
    document.addEventListener('DOMContentLoaded', report);
    if (isTop) GM_registerMenuCommand('結束除錯，換回正式版', standBy);

    // 正式版已經先跑起來了（這個網站第一次除錯時會發生）：記號留好了，整理一次它就會讓位
    if (!document.dispatchEvent(new CustomEvent('debug-shell-here', { detail: SCRIPT_NAME, cancelable: true }))) {
        if (isTop) reloadOnce('handover', '正式版沒有讓位');
        return;
    }

    const cached = GM_getValue(CODE_KEY, '');
    if (cached) {
        state.version = versionOf(cached);
        state.hash = hashOf(cached);
        try {
            // 函式庫跟腳本放在同一次執行，腳本才看得到它們；this 照外層傳，有些函式庫靠它掛全域名稱
            const libs = requiresOf(cached).length ? `${GM_getValue(LIBS_KEY, {}).text}\n;\n` : '';
            const code = `${libs}${cached}\n//# sourceURL=debug-shell/${FILE}`;
            let blocked = null;
            try { __runDebugPayload(''); } catch (e) { blocked = e.message; }
            if (blocked === null) __runDebugPayload.call(this, code); else __runPayloadInPage(code, blocked, this);
        } catch (e) {
            console.error('[除錯外殼] 腳本執行失敗', e);
            fail(`腳本執行失敗：${e.message}`);
        }
    }
    report();
    if (isTop) fetchLatest(cached); // 內嵌框架只執行，不檢查更新
})();
