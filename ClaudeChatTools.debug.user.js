// ==UserScript==
// @name         Claude 對話工具【除錯用】
// @name:en      Claude Chat Tools【除錯用】
// @name:zh-TW   Claude 對話工具【除錯用】
// @version      4.0.0.3
// @updateURL    https://github.com/bgtsai/claude-chat-tools/raw/refs/heads/dev/ClaudeChatTools.debug.user.js
// @downloadURL  https://github.com/bgtsai/claude-chat-tools/raw/refs/heads/dev/ClaudeChatTools.debug.user.js
// @description  平常待命，不影響正式版。啟動後執行 dev 分支上的最新版，正式版自動讓位。
// @namespace    https://github.com/bgtsai/claude-chat-tools
// @author       bgtsai
// @match        https://claude.ai/*
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      api.github.com
// @run-at       document-start
// @match        https://example.com/userscript-dev-shell
// @grant        GM_addValueChangeListener
// @connect      github.com
// @connect      raw.githubusercontent.com
// ==/UserScript==

// -- Debug shell v4.0.0.3 (generated, do not edit) --
// Idle by default: no network, nothing on the page, the released script runs as usual.
// Once started it takes over and the released script steps aside. Websites themselves have no way to start it.
// While debugging it runs the last saved dev version, fetches the newest one, and reloads once if the content changed.

// Kept at the top level without 'use strict': the script must not see the shell's inner names or be forced into strict mode
function __runDebugPayload() { eval(arguments[0]); }

// When the site's Content Security Policy forbids eval, insert a page script carrying the site's own nonce instead; it also runs at once.
// GM_ functions go in as arguments and are taken off window on the first line.
// Only safe before the page's own code has started: a running page could intercept those functions, so in that case we refuse
const __debugPayloadArgs = { GM_registerMenuCommand: typeof GM_registerMenuCommand === 'undefined' ? undefined : GM_registerMenuCommand, GM_unregisterMenuCommand: typeof GM_unregisterMenuCommand === 'undefined' ? undefined : GM_unregisterMenuCommand, GM_getValue: typeof GM_getValue === 'undefined' ? undefined : GM_getValue, GM_setValue: typeof GM_setValue === 'undefined' ? undefined : GM_setValue, GM_xmlhttpRequest: typeof GM_xmlhttpRequest === 'undefined' ? undefined : GM_xmlhttpRequest, GM_addValueChangeListener: typeof GM_addValueChangeListener === 'undefined' ? undefined : GM_addValueChangeListener, GM_info: typeof GM_info === 'undefined' ? undefined : GM_info, unsafeWindow: typeof unsafeWindow === 'undefined' ? undefined : unsafeWindow };
function __runPayloadInPage(code, policyMessage, self, blockedText) {
    const KEY = '__debug_shell_run__';
    const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    const args = { ...__debugPayloadArgs, window, __runDebugPayload };
    const run = { args: Object.values(args), self, done: false, error: null };
    const script = document.createElement('script');
    const nonce = (/'nonce-([^']+)'/.exec(policyMessage) || [])[1];
    if (nonce) script.nonce = nonce;
    script.textContent = `(function (run) { delete window.${KEY}; try { (function (${Object.keys(args).join(', ')}) {\n${code}\n}).apply(run.self, run.args); } catch (e) { run.error = e; } run.done = true; })(window.${KEY});`;
    const onError = (e) => { run.error = e.error || new Error(e.message); }; // syntax errors only show up here
    window.addEventListener('error', onError);
    page[KEY] = run;
    (document.head || document.documentElement || document).appendChild(script);
    script.remove();
    delete page[KEY];
    window.removeEventListener('error', onError);
    if (run.error) throw run.error;
    if (!run.done) throw new Error(blockedText);
}

(() => {
    const SOURCE = "https://github.com/bgtsai/claude-chat-tools/raw/refs/heads/dev/ClaudeChatTools.user.js"; // the only address it ever loads the script from
    const SCRIPT_NAME = "Claude 對話工具";
    const FILE = "ClaudeChatTools.user.js";
    const ACTIVE_KEY = '__debug_shell_active_at__';
    const CODE_KEY = '__debug_shell_code__';
    const LIBS_KEY = '__debug_shell_libs__'; // { key: list of @require addresses, text: what they returned }
    const FLAG_KEY = `__debug_shell__:${SCRIPT_NAME}`; // marker left on the site, so a released script that runs first knows it should step aside
    const RELOAD_KEY = '__debug_shell_reloaded_for__'; // why this tab has already been reloaded
    const ACTIVE_MS = 12 * 60 * 60 * 1000; // back to idle this long after the last start (ms)
    const TIMEOUT_MS = 15000;
    const isTop = window.top === window;
    const CONTROL_PAGE = "https://example.com/userscript-dev-shell";
    const atControl = location.origin + location.pathname === CONTROL_PAGE;
    // Strict sites only accept a start made by the user from the Tampermonkey menu, because whatever is pushed to the dev branch runs
    // on pages the user is signed in to. Claude's own sites are always strict: do not add a way around this.
    const CLAUDE_HOSTS = ['claude.ai', 'claude.com', 'anthropic.com', 'claudeusercontent.com'];
    const STRICT_EVERYWHERE = false;
    const STRICT_SITES = [];
    const host = location.hostname.replace(/\.$/, '');
    const isOn = (sites) => sites.some((site) => host === site || host.endsWith(`.${site}`));
    const onClaudeSite = isOn(CLAUDE_HOSTS);
    const strictHere = STRICT_EVERYWHERE || onClaudeSite || isOn(STRICT_SITES) || !host; // no host name (file, about:blank): cannot tell, so strict

    const TEXT = {
        "suffix": "【除錯用】",
        "description": "平常待命，不影響正式版。啟動後執行 dev 分支上的最新版，正式版自動讓位。",
        "menuStart": "開始除錯（正式版讓位）",
        "menuStop": "結束除錯，換回正式版",
        "running": "除錯中 v{version}・{hash}",
        "failed": "除錯中：{error}",
        "ended": "已除錯完畢",
        "blocked": "網站的安全政策不准執行",
        "tooLate": "這個網站的安全政策太嚴格，這支腳本執行得比網頁程式晚，不能在這裡除錯",
        "notSaved": "新版存不起來",
        "noHandover": "正式版沒有讓位",
        "network": "抓不到新版（網路錯誤）",
        "timeout": "抓不到新版（逾時）",
        "badReply": "抓不到新版（HTTP {status}，可能沒登入 GitHub）",
        "libFetch": "抓不到函式庫 {host}",
        "libHash": "函式庫內容跟指定的不符",
        "crashed": "腳本執行失敗：{message}"
    };
    const say = (key, values = {}) => TEXT[key].replace(/\{(\w+)\}/g, (_, k) => values[k]);

    // Last start, { at, by: 'menu' or 'control' }, or null. In strict mode a start from the control page does not count, not even an old one
    const readStarted = () => {
        const s = GM_getValue(ACTIVE_KEY, null);
        return s && s.at && Date.now() - s.at < ACTIVE_MS && (s.by === 'menu' || !STRICT_EVERYWHERE) ? s : null;
    };
    const started = readStarted();
    const active = !!started && !atControl && (started.by === 'menu' || !strictHere);
    const state = { name: SCRIPT_NAME, shell: '4.0.0.3', active, mode: STRICT_EVERYWHERE ? 'strict' : 'normal', version: null, hash: null, status: active ? 'checking' : 'standby', error: null };

    // FNV-1a, 32 bit, same as build_shell.js --hash: proves that what runs is what was pushed
    function hashOf(text) {
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
        return h.toString(16).padStart(8, '0');
    }
    const versionOf = (code) => (code.match(/^\/\/ @version\s+(\S+)/m) || [])[1] || '?';

    function setFlag(on) {
        try { if (on) localStorage.setItem(FLAG_KEY, '1'); else localStorage.removeItem(FLAG_KEY); } catch { /* the site blocks localStorage */ }
    }

    // Data for Claude to read from the page, plus a small corner label for the user while debugging (clicks go through it)
    function report() {
        if (!document.documentElement) return; // very early there is no <html> yet; DOMContentLoaded reports again
        document.documentElement.setAttribute('data-debug-shell', JSON.stringify(state));
        if (atControl || !active || !isTop || !document.body) return;
        let badge = document.getElementById('__debug_shell_badge__');
        if (!badge) {
            badge = document.createElement('div');
            badge.id = '__debug_shell_badge__';
            document.documentElement.appendChild(badge);
        }
        badge.textContent = state.ended ? say('ended') : state.error ? say('failed', state) : say('running', state); // where Claude cannot run JS it reads this from a screenshot
        badge.style.cssText = 'all:initial;position:fixed;left:8px;bottom:8px;z-index:2147483647;pointer-events:none;' +
            'padding:4px 8px;border-radius:4px;font:12px/1.5 sans-serif;color:#fff;max-width:60vw;' +
            `background:${state.error && !state.ended ? '#B23A2E' : '#185FA5'}`;
    }
    function fail(message) { state.status = 'error'; state.error = message; report(); }

    // Reload only once per reason, so a failure can never turn into an endless loop
    function reloadOnce(reason, failure) {
        if (sessionStorage.getItem(RELOAD_KEY) === reason) { fail(failure); return; }
        sessionStorage.setItem(RELOAD_KEY, reason);
        state.status = 'reloading';
        report();
        setTimeout(() => location.reload(), 100);
    }

    function clearAll() { GM_setValue(ACTIVE_KEY, null); GM_setValue(CODE_KEY, ''); GM_setValue(LIBS_KEY, ''); }
    function standBy() {
        clearAll();
        setFlag(false);
        sessionStorage.removeItem(RELOAD_KEY);
        location.reload();
    }

    const requiresOf = (code) => [...code.split('// ==/UserScript==')[0].matchAll(/^\/\/ @require\s+(\S+)/gm)].map((m) => m[1]);

    // Fetch one library; an address with #sha256= (Tampermonkey's notation) is verified
    async function fetchLib(url) {
        const [address, sri] = url.split('#');
        const text = await new Promise((resolve, reject) => {
            const no = () => reject(new Error(say('libFetch', { host: new URL(address).hostname })));
            GM_xmlhttpRequest({ method: 'GET', url: address, timeout: TIMEOUT_MS, onerror: no, ontimeout: no, onload: (r) => (r.status === 200 ? resolve(r.responseText) : no()) });
        });
        const want = (/sha256[=-]([A-Za-z0-9+/=]+)/.exec(sri || '') || [])[1];
        if (want) {
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
            const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
            if (want !== btoa(String.fromCharCode(...digest)) && want.toLowerCase() !== hex) throw new Error(say('libHash'));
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
        reloadOnce(hashOf(code), say('notSaved'));
    }

    function fetchLatest(cached) {
        GM_xmlhttpRequest({
            method: 'GET',
            url: `${SOURCE}?t=${Date.now()}`,
            timeout: TIMEOUT_MS,
            onerror: () => fail(say('network')),
            ontimeout: () => fail(say('timeout')),
            onload: (r) => {
                const code = r.responseText || '';
                // when signed out, GitHub returns a web page; the name is checked too, to be sure it is this script
                if (r.status !== 200 || !code.startsWith('// ==UserScript==') || !code.includes(SCRIPT_NAME)) {
                    fail(say('badReply', r));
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
        GM_setValue(ACTIVE_KEY, { at: Date.now(), by: 'menu' });
        setFlag(true);
        if (!active) { state.status = 'starting'; fetchLatest(''); }
    }

    // Control page: document.dispatchEvent(new CustomEvent('debug-shell-control', { detail: JSON.stringify({ name, cmd }) }))
    // cmd: status (report only), on (start or extend), off (stop). Takes effect when the target page is reloaded
    if (atControl) {
        if (!isTop) return;
        document.addEventListener('debug-shell-control', (e) => {
            let msg;
            try { msg = JSON.parse(e.detail); } catch { return; }
            if (msg.name !== SCRIPT_NAME) return;
            if (msg.cmd === 'off') clearAll();
            if (msg.cmd === 'on' && !STRICT_EVERYWHERE && readStarted()?.by !== 'menu') GM_setValue(ACTIVE_KEY, { at: Date.now(), by: 'control' }); // a start made by the user is never overwritten
            const now = readStarted();
            Object.assign(state, { active: !!now, by: now ? now.by : null, status: now ? 'on' : msg.cmd === 'on' ? 'menu-required' : 'standby' });
            report();
        });
        return;
    }

    if (!active) {
        if (!started && GM_getValue(CODE_KEY, '')) { GM_setValue(CODE_KEY, ''); GM_setValue(LIBS_KEY, ''); } // ended by timeout: drop the saved code
        setFlag(false);
        sessionStorage.removeItem(RELOAD_KEY); // so the same version can reload once again after a restart
        if (isTop) GM_registerMenuCommand(say('menuStart'), start);
        return;
    }

    // -- Debugging --
    setFlag(true);
    document.addEventListener('debug-shell-ask', (e) => { if (e.detail === SCRIPT_NAME) e.preventDefault(); }); // answer the released script: I am here
    document.addEventListener('DOMContentLoaded', report);
    if (isTop) GM_registerMenuCommand(say('menuStop'), standBy);

    // The released script is already running (first time on this site). The marker is set now, so after one reload it steps aside
    if (!document.dispatchEvent(new CustomEvent('debug-shell-here', { detail: SCRIPT_NAME, cancelable: true }))) {
        if (isTop) reloadOnce('handover', say('noHandover'));
        return;
    }

    // Fires when debugging is stopped elsewhere. Code already running here cannot be removed, so only the label changes; the user reloads when ready
    GM_addValueChangeListener(ACTIVE_KEY, (key, before, now) => { state.ended = !now; report(); });

    const cached = GM_getValue(CODE_KEY, '');
    if (cached) {
        state.version = versionOf(cached);
        state.hash = hashOf(cached);
        try {
            // Libraries run together with the script so it can see them; some attach their global name to `this`
            const libs = requiresOf(cached).length ? `${GM_getValue(LIBS_KEY, {}).text}\n;\n` : '';
            const code = `${libs}${cached}\n//# sourceURL=debug-shell/${FILE}`;
            let blocked = null;
            try { __runDebugPayload(''); } catch (e) { blocked = e.message; }
            if (blocked === null) __runDebugPayload.call(this, code);
            // Claude's own pages are trusted with the functions; any other page that is already running is not, strict or not
            else if (!onClaudeSite && (document.body || !isTop)) throw new Error(say('tooLate'));
            else __runPayloadInPage(code, blocked, this, say('blocked'));
        } catch (e) {
            console.error('[debug shell] script failed', e);
            fail(say('crashed', { message: e.message }));
        }
    }
    report();
    if (isTop) fetchLatest(cached); // embedded frames only run the script, they do not check for updates
})();
