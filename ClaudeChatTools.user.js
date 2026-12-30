// ==UserScript==
// @name         Claude 對話工具
// @name:en      Claude Chat Tools
// @name:zh-TW   Claude 對話工具
// @namespace    https://github.com/bgtsai/claude-chat-tools
// @version      0.25.4
// @description  claude.ai 對話工具：上下文用量（頁首標籤、詳細面板、底部燈帶、送出時附用量標記）、/context 方格圖、交接對話串、額度冷卻翻頁鐘（額度重置後補送沒送出的自動訊息）
// @description:en  Tools for claude.ai: context usage in the header, a grid view of /context, automatic handoff to a new chat, and a countdown until your usage limit resets
// @description:zh-TW  claude.ai 對話工具：上下文用量（頁首標籤、詳細面板、底部燈帶、送出時附用量標記）、/context 方格圖、交接對話串、額度冷卻翻頁鐘（額度重置後補送沒送出的自動訊息）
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
// @homepageURL  https://github.com/bgtsai/claude-chat-tools
// @downloadURL  https://raw.githubusercontent.com/bgtsai/claude-chat-tools/main/ClaudeChatTools.user.js
// @updateURL    https://raw.githubusercontent.com/bgtsai/claude-chat-tools/main/ClaudeChatTools.user.js
// ==/UserScript==

// 三支合成一支（2026-11-13 使用者定案）：用量要在 document-start 包 fetch，所以整支用 document-start；
// 方格圖與交接原本是 document-idle，要碰 document.body，等 DOMContentLoaded 再啟動。
// 用量沿用舊前綴 ccm:（localStorage），舊設定不用搬；交接只用 sessionStorage，方格圖不存東西。
(function () {
    'use strict';

    // -- Step aside for the debug shell --
    // Only matters in the author's own browser, while the debug version of this script is running. Does nothing for everyone else.
    if ((() => {
        if (typeof __runDebugPayload === 'function') return false; // this copy is being run by the debug shell
        const name = 'Claude 對話工具';
        const key = `__debug_shell__:${name}`;
        const debugShellAnswers = () => !document.dispatchEvent(new CustomEvent('debug-shell-ask', { detail: name, cancelable: true }));
        if (debugShellAnswers()) return true;
        let expected = false; // the shell may run later than this script; its marker means "I am coming"
        try { expected = localStorage.getItem(key) === '1'; } catch { /* the site blocks localStorage */ }
        if (!expected) {
            document.addEventListener('debug-shell-here', (e) => { if (e.detail === name) e.preventDefault(); });
            return false;
        }
        setTimeout(() => { if (!debugShellAnswers()) { localStorage.removeItem(key); location.reload(); } }, 1000); // it never came: go back to normal
        return true;
    })()) return;

    const TOOLS_VERSION = '0.25.4';
    const TOOLS = {}; // 模組之間的介面：handover.run（交接模組）、meter（用量模組的 state 與設定）
    // ════════ 介面語言（v0.17.0）════════
    // 程式裡照常寫中文，用 tr('中文') 包起來；EN 是唯一的英文對照表，{n} 這類是要填的值。少了翻譯就顯示中文，tests/test_i18n.js 會擋下來。
    // 判斷：面板選的優先；「自動」時，claude.ai 頁面或瀏覽器其中一個是中文就用中文。
    // 兩個都看，是因為網站的 <html lang> 不一定跟著介面語言改。
    TOOLS.lang = () => {
        let set = 'auto';
        try { set = (JSON.parse(localStorage.getItem('ccm:opt') || '{}') || {}).lang || 'auto'; } catch (e) { /* 讀不到就當作自動 */ }
        if (set === 'zh' || set === 'en') return set;
        const zh = x => /^zh\b/i.test(x || '');
        return zh((document.documentElement || {}).lang) || zh(navigator.language) ? 'zh' : 'en';
    };
    const EN = {
        // 用變數傳進 tr() 的（來源、等待對象）
        '此串校正': 'this chat',
        '壓縮後兩次校正的差': 'two measurements after compaction',
        '壓縮前的校正': 'before compaction',
        '其他對話串的校正': 'another chat',
        '預設值': 'default values',
        '伺服器實際用量（每輪讀）': 'server, read every turn',
        '估算（伺服器這次的數字異常）': 'estimate (bad server reading)',
        '此對話串的 /context': '/context in this chat',
        '伺服器每一步的實際用量': 'server, read every step',
        '剛壓縮過，等下一次的用量': 'just compacted, waiting for the next reading',
        '元素': 'element',
        // 其餘依出現順序
        '請歸檔、準備交接內容，完成後用〔交接就緒〕格式附上開場白。': 'Save your work and prepare the handoff, then reply with the opening message in the [Handoff ready] format.',
        '交接請求': 'Handoff request',
        '[ClaudeChatTools] 移除選單失敗': '[ClaudeChatTools] Could not remove the menu item',
        '恢復自動觸發（目前暫停中）': 'Resume automation (paused now)',
        '暫停自動觸發': 'Pause automation',
        '[ClaudeChatTools] 註冊選單失敗': '[ClaudeChatTools] Could not add the menu item',
        '對話樹 HTTP ': 'Conversation data: HTTP ',
        '自動 /context': 'Automatic /context',
        '自動校正': 'automatic',
        '送出前就擋住': 'blocked before sending',
        '：填入失敗': ': could not fill in the text',
        '：找不到送出鈕': ': send button not found',
        '送出後沒清空': 'input box not cleared',
        '：送出後輸入框沒清空': ': input box not cleared after sending',
        '[ClaudeChatTools] 額度用完，記成待補送：': '[ClaudeChatTools] Usage limit reached, will send later:',
        '對話已經往下走，不補送：': 'The chat has moved on, not sent: ',
        '（補送）': ' (resend)',
        '額度重置後補送': 'send after reset',
        '已補送：': 'Sent after reset: ',
        '補送失敗：': 'Could not send: ',
        '重置後送出：找不到送出鈕': 'Sending after reset: send button not found',
        '重置後送出：輸入框沒清空': 'Sending after reset: input box not cleared',
        '額度重置後送出輸入框的字：': 'Sent your text after the reset: ',
        '額度已重置，繼續。': 'Usage limit has reset, continue.',
        '重置後繼續': 'Continue after reset',
        '額度重置後已送「繼續」': 'Sent "continue" after the reset',
        '讀不到剪貼簿：': 'Cannot read the clipboard: ',
        '剪貼簿是空的：先複製開場白再按': 'The clipboard is empty: copy the opening message first',
        '交接模組沒有載入': 'The handoff module is not loaded',
        '記好草稿與進度，然後停下來等我。': 'Write down your notes and progress, then stop and wait for me.',
        '先歸檔，然後停下來等我。': 'Save your work to files, then stop and wait for me.',
        '先歸檔，再準備交接內容，然後停下來等我。': 'Save your work to files, prepare the handoff, then stop and wait for me.',
        '現在 {a}%，加上下一批約 {b}%，超過門檻 {c}%。': 'now {a}%, about {b}% after the next batch, over the {c}% threshold.',
        '已經連續自動續做 {n} 次，可能在空轉。': 'already continued {n} times in a row, possibly going in circles.',
        '停：': 'Stop: ',
        '繼續（第 {n} 次）。': 'Continue (no. {n}).',
        '自動續做': 'Auto-continue',
        '手動校正': 'manual',
        '已校正用量（{why}）。': 'Usage measured ({why}).',
        '目前用量（{why}）。': 'Current usage ({why}).',
        '途中回報，停止門檻 {t}%': 'mid-task report, stop threshold {t}%',
        '只是回報，不是停，也不用回覆：接著做手上的事。這一輪如果剛好做完了，把剛才的最後一行原樣再寫一次。': 'This is only a report, not a stop, and needs no reply: carry on with what you are doing. If you had just finished this turn, repeat its last line exactly.',
        '已經到停止門檻：把手上這一小步收好、存好進度就結束這一輪，不要再開始新的。': 'The stop threshold is reached: finish the small step in hand, save your progress and end this turn. Do not start anything new.',
        '途中回報用量': 'Mid-task usage report',
        '離停止門檻還剩 {a}，一次動作最多 {b}。': '{a} left before the stop threshold; use at most {b} in one step. ',
        '快到停止門檻，剩不到 {a}：把手上這一小步收好、存好進度就結束這一輪，不要再開始新的。還有工作沒做完，就在最後一行寫〔建議交接〕。': 'Less than {a} left before the stop threshold: finish the small step in hand, save your progress and end this turn. Do not start anything new. If work remains, end with a [Suggest handoff] line.',
        '回報用量': 'Report usage',
        '校正失敗，用估算（{why}）。': 'Measuring failed, using an estimate ({why}).',
        '校正補送': 'Measurement follow-up',
        'Claude 要求': 'requested by Claude',
        '已校正用量。': 'Usage measured.',
        '（校正失敗，用估算）': '(Measuring failed, using an estimate.)',
        '續做校正': 'Measuring before continuing',
        '原因：用量 {a}% 已到停止門檻 {b}%。還在等使用者回答的問題寫進交接，到新對話串再問。': 'Reason: usage is at {a}%, the stop threshold is {b}%. Put questions still waiting for my answer into the handoff and ask them in the new chat.',
        '等交接的時候對話被壓縮了，用量降到 {a}%，不用換串了。請先讀回壓縮前的規則與進度，接著做原本的工作；有要等使用者回答的就停下來等。': 'This chat was compacted while waiting for the handoff. Usage is down to {a}%, so no new chat is needed. Re-read the rules and progress from before the compaction, then continue the original work. If something needs an answer from the user, stop and wait.',
        '壓縮後接著做': 'Continue after compaction',
        '（還沒收到〔交接就緒〕，再請一次。）': '(No [Handoff ready] yet, asking once more.)',
        '（上一次的〔交接就緒〕格式不對，讀不到開場白。）': '(The last [Handoff ready] was not in the right format, so the opening message could not be read.)',
        '交接就緒：開場白要剛好一個程式碼區塊、{n} 字（讀到 {m} 個、{k} 字），不動作': 'Handoff ready: the opening message must be exactly one code block of {n} characters (found {m} blocks, {k} characters). Nothing done',
        '已交接': 'Moved',
        '標題開頭是 (old)：腳本在這串不會自動做任何事': 'The title starts with (old): the script does nothing on its own here',
        '已到停止門檻，該歸檔交接了': 'Stop threshold reached: time to save and hand off',
        'Claude 建議換串': 'Claude suggests a new chat',
        '自動觸發已暫停': 'Automation is paused',
        '待命': 'Standby',
        '由 {b} 自動動作，這邊待命': '{b} is in charge, standing by here',
        '最後一則是從 {b} 送的，那邊暫停中，這邊不接手': 'The last message came from {b}, which is paused, so nothing runs here',
        '最後一則是從 {b} 送的，由那邊自動動作；{n} 分鐘沒動才由這邊接手': 'The last message came from {b}, so it runs the automation; this browser takes over after {n} idle minutes',
        '不自動（超過 {n} 天）': 'No automation (older than {n} days)',
        '・': ' · ',
        '點一下看詳細資料': 'Click for details',
        '這串已交接（標題開頭是 (old)），腳本在這裡不會自動做任何事；把 (old) 拿掉就恢復。': 'This chat was handed off (its title starts with (old)), so the script does nothing on its own here. Remove (old) to turn it back on.',
        '（{n}%）': ' ({n}%)',
        '目前狀態：': 'Status: ',
        '已到停止門檻': 'reached the stop threshold',
        '快到停止門檻': 'near the stop threshold',
        '正常': 'normal',
        '用量來源：': 'Source: ',
        '（{n} 則訊息前）': ' (messages since then: {n})',
        '估算參數：固定部分 F {f}・係數 k {k}': 'Estimate: fixed part F {f} · factor k {k}',
        '（壓縮過，k 用{src}）': ' (compacted, k from {src})',
        '上次壓縮：壓縮前最後實測 {v}（{t}），到壓縮後第一次實測之間 {n} 次工具呼叫': 'Last compaction: {v} measured before it ({t}), {n} tool calls until the next measurement',
        '，中間有中斷或久未動作': ', with a pause in between',
        '還沒有資料': 'No data yet',
        '校正中…': 'Wait…',
        '校正': 'Measure',
        '送 /context 量一次實際用量': 'Sends /context to measure the actual usage',
        '輸入框有字，先送出或清空': 'The input box has text: send or clear it first',
        '已讀伺服器實際用量，通常不用校正': 'Read from the server, usually no need to measure',
        '已暫停': 'Paused',
        '續做中・已自動 {n} 次': 'Continuing · {n} so far',
        '運作中': 'On',
        '自動觸發': 'Automation',
        '總開關：關掉後續做、交接、自動允許授權、補送、重置後繼續都會停著，打開後接著做；Tampermonkey 選單也能切換': 'Main switch. When off, everything below waits: auto-continue, handoff, auto-allow and sending after a reset. Also in the Tampermonkey menu',
        '所有自動動作都停著；每個分頁、重新整理後都維持暫停，要你自己打開': 'All automation is stopped, in every tab and after reloading, until you turn it back on',
        '這串最後一則超過 {n} 天，腳本不自動；送出新訊息後恢復': 'The last message is more than {n} days old, so automation is off here until you send a new one',
        '停止門檻': 'Stop threshold',
        '用量到這條線就亮紅燈、請 Claude 歸檔交接（自動交接開著時）；自動續做加上下一批會超過也停': 'At this usage the light turns red, Claude is asked to hand off (if Auto handoff is on), and auto-continue stops.',
        '下載紀錄': 'Save log',
        '複製紀錄': 'Copy log',
        '紀錄': 'Log',
        '最近 {n} 天': 'Last {n} days',
        '遇到問題時把這份給 Claude：工具什麼時候檢查、看到什麼、為什麼沒動作。不含對話內文': 'Give this to Claude when something goes wrong: when the script checked, what it saw and why it did nothing. No chat text',
        '停下來時': 'When stopping',
        '到門檻、連續自動 {n} 次時，請 Claude 做到哪裡再停': 'What Claude should finish at the threshold, or after {n} automatic turns in a row',
        '只記草稿': 'Notes',
        '先歸檔': 'Save',
        '歸檔交接': 'Hand off',
        '沒有開啟': 'Off',
        '已自動交接 {n} 次': '{n} so far',
        '自動交接': 'Auto handoff',
        '用量到停止門檻、Claude 寫〔建議交接〕或自動續做停下時，自動請它歸檔交接；〔交接就緒〕出來後不管開關都會自動開新串': 'Asks Claude to hand off at the stop threshold, when it writes [Suggest handoff], or when auto-continue stops. [Handoff ready] always opens the new chat, even when this is off',
        '「停下來時」選「歸檔交接」才能自動交接': 'Choose "Hand off" under "When stopping" to use this',
        'Claude 寫不了交接時的退路：先自己複製開場白再按，不經過 Claude 直接開新對話串（會先確認）': 'If Claude cannot write the handoff: copy your own opening message, then press this to open the new chat (asks first)',
        '強制換串': 'Force',
        '自動允許授權': 'Auto-allow',
        '本串已代按 {n} 次': '{n} in this chat',
        '授權卡出現時，自動送卡片上的快捷鍵（有「一律允許此網站」就用它）；要你在對話裡親口同意的授權，腳本處理不了': 'Presses the shortcut on permission cards for you ("Always allow" if offered). It cannot answer when Claude asks for your consent in the chat',
        '只顯示最近 3 筆': 'Show the latest 3',
        '顯示全部': 'Show all',
        '沒有待補送': 'Nothing waiting',
        '有 1 則沒送出（補送已關）': '1 not sent (off)',
        '待補送・{t} 後送': 'After {t}',
        '待補送・等額度恢復': 'Waiting for reset',
        '重置後補送': 'Send after reset',
        '額度用完時腳本自動送的訊息（〔自動〕、/context、交接請求）送不出去，等額度重置後再送一次；對話已經往下走就不送。被額度切斷的那一輪，重置後也會自動接著做': 'When the usage limit blocks a message from the script, it is sent once the limit resets, unless the chat has moved on. A turn cut off by the limit also continues after the reset',
        '沒送出：': 'Not sent: ',
        '訊息送出後才被擋住、沒有回覆：重置後請自己按重試': 'A message was sent but got no reply because of the limit. Press retry yourself after the reset',
        '額度重置倒數': 'Countdown to the reset',
        '開啟倒數': 'Open',
        '顯示時間': 'Message times',
        '已顯示': 'On',
        '～': '–',
        '每則訊息下面顯示幾點送出；Claude 的回覆顯示開始到做完的時間': 'Shows when each message was sent. Replies from Claude show when they started and finished',
        '介面與腳本送出的文字用哪一種；Claude 寫的格式兩種都認得': 'For this panel and the messages the script sends. Formats written by Claude are recognized in both languages',
        '自動': 'Auto',
        '用量標記：找不到送出鈕（標記已加在輸入框，請手動送出）': 'Usage tag: send button not found (the tag is in the input box, please send it yourself)',
        '[ClaudeChatTools] 掛標籤失敗': '[ClaudeChatTools] Could not add the usage button',
        '[ClaudeChatTools] 用量模組已載入': '[ClaudeChatTools] Usage module loaded',
        '與上一次相比 Messages 大幅減少，中間可能發生過壓縮': 'Messages dropped sharply since the last time, the chat was probably compacted',
        '未計入總量：': 'Not counted in the total: ',
        '、': ', ',
        '隱藏用量詳細資料': 'Hide usage details',
        '顯示用量詳細資料': 'Show usage details',
        '隱藏原始資料': 'Hide raw output',
        '顯示原始資料': 'Show raw output',
        '等不到{what}（{n} 秒）': 'Timed out waiting for: {what} ({n} s)',
        '找不到標題按鈕': 'Title button not found',
        '改名輸入框': 'rename box',
        '找不到標題旁的 ⌄ 按鈕': 'Menu button next to the title not found',
        '選單的「重新命名」': '"Rename" in the menu',
        '標題變成新名稱': 'the title to change',
        '標題變成「{name}」': 'the title to become "{name}"',
        '輸入框': 'input box',
        '輸入框原本有內容，先存起來再清空：': 'The input box had text, saved before clearing:',
        '清不掉輸入框原本的內容': 'Could not clear the input box',
        '模擬貼上失敗，改用 insertText：': 'Pasting failed, using insertText:',
        '交接文字填不進輸入框': 'Could not put the opening message into the input box',
        '送出按鈕': 'send button',
        '找不到送出按鈕，改按 Enter': 'Send button not found, pressing Enter',
        '等自動標題超過 90 秒': 'No automatic title after 90 seconds',
        '關閉': 'Close',
        '交接對話串': 'Hand off to a new chat',
        '無法執行': 'Cannot run',
        '舊對話串改名': 'Rename the old chat',
        '{name}（已是這個名稱，不改）': '{name} (already named so)',
        '新對話串（建立在「{p}」）': 'New chat (in "{p}")',
        '接下來': 'Next',
        '先請 Claude 歸檔、準備交接內容；它寫好開場白後，自動開新對話串並送出': 'Claude is asked to save its work and write the opening message. Then the new chat opens and the message is sent automatically',
        '交接文字（共 {n} 行）': 'Opening message ({n} lines)',
        '取消': 'Cancel',
        '確認': 'OK',
        '讀到的開場白是空的': 'The opening message is empty',
        '已經請 Claude 準備交接了，等它寫好〔交接就緒〕': 'Claude was already asked to prepare the handoff. Wait for its [Handoff ready]',
        '讀不到目前對話串的名稱': 'Cannot read the title of this chat',
        '這個對話串不在 Project 裡（標題列沒有 Project 連結）': 'This chat is not in a Project (no Project link in the header)',
        '自動交接沒有執行': 'Automatic handoff did not run',
        '沒有送出交接請求': 'The handoff request was not sent',
        '輸入框有字或找不到送出鈕': 'The input box has text, or the send button was not found',
        '已請 Claude 歸檔並準備交接': 'Asked Claude to prepare the handoff',
        '寫好開場白後會自動開新對話串': 'The new chat opens when the opening message is ready',
        '輸入框原本有內容（{n} 字），已先清掉再貼上': 'The input box had text ({n} characters), cleared before pasting',
        '複製原本的輸入內容': 'Copy the original text',
        '已複製': 'Copied',
        '複製失敗': 'Copy failed',
        '1/4 舊對話串改名': '1/4 Renaming the old chat',
        '舊對話串改名完成：': 'Old chat renamed:',
        '2/4 前往 Project': '2/4 Opening the Project',
        'Project 頁面': 'Project page',
        '3/4 貼上交接文字並送出': '3/4 Sending the opening message',
        '新對話建立': 'new chat',
        '新對話：': 'New chat:',
        '4/4 新對話串改名': '4/4 Renaming the new chat',
        '新對話的標題': 'title of the new chat',
        '等 Claude 自動取好標題…（{n} 秒）': 'Waiting for the automatic title… ({n} s)',
        '名稱被蓋掉，再改一次：': 'The name was overwritten, renaming again:',
        '交接完成': 'Handoff done',
        '舊：{name}': 'Old: {name}',
        '新：{name}': 'New: {name}',
        '失敗於': 'Failed at',
        '還原舊名稱': 'Restore the old name',
        '卡在「{step}」': 'Stuck at "{step}"',
        '舊對話串已改成「{name}」': 'The old chat is now named "{name}"',
        '舊對話串沒有被改動': 'The old chat was not changed',
        '標題': 'title',
        '已還原舊名稱': 'Old name restored',
        '還原失敗': 'Could not restore the name',
        '請手動改回「{name}」': 'Please rename it back to "{name}" yourself',
        '交接': 'Hand off',
        '請 Claude 歸檔並寫交接，寫好後自動開同一個 Project 的新對話串': 'Asks Claude to save its work and write the handoff, then opens a new chat in the same Project',
        '已請 Claude 準備交接，寫好〔交接就緒〕後會自動開新對話串': 'Claude is preparing the handoff. The new chat opens after its [Handoff ready]',
        '用 Claude 寫好的開場白開同一個 Project 的新對話串': 'Opens a new chat in the same Project with the opening message Claude wrote',
        '正在開新對話串': 'Opening the new chat',
        '掛按鈕失敗': 'Could not add the button',
        '交接中…': 'Moving…',
        '可交接': 'Ready',
        '準備中…': 'Waiting…',
        '建議交接': 'Suggested',
        '已載入': 'loaded',
        '開啟額度冷卻倒數畫面': 'Open the usage limit countdown',
        '距離本輪額度重置時間還剩餘': 'Time until your usage limit resets',
        '額度已用盡，等待恢復中': 'Usage limit reached, waiting for the reset',
        '額度重計時間 ': 'Resets ',
        '切換深色／淺色主題': 'Switch between dark and light',
        '天': 'Days',
        '時': 'Hours',
        '分': 'Minutes',
        '秒': 'Seconds',
        '[Claude額度冷卻翻頁鐘] 量測冒號字型失敗，改用保底預設值:': '[ClaudeChatTools] Could not measure the colon, using defaults:',
        '[Claude額度冷卻翻頁鐘] 查詢用量失敗:': '[ClaudeChatTools] Could not read the usage:',
        '[Claude額度冷卻翻頁鐘] 偵測到額度用完，但取不到 resets_at，未顯示倒數畫面': '[ClaudeChatTools] Usage limit reached, but no reset time found, so no countdown',
        '查不到用量資料：還沒抓到組織編號，等對話載入完再按一次': 'No usage data yet: wait until the chat has loaded and try again',
        '查得到用量資料，但沒有重置時間': 'The usage data has no reset time',
        '[ClaudeChatTools] 額度冷卻翻頁鐘已載入（測試：__cfcTest(秒數)）': '[ClaudeChatTools] Countdown loaded (test: __cfcTest(seconds))',
        '[ClaudeChatTools] 自動允許失敗': '[ClaudeChatTools] Auto-allow failed',
        '快捷鍵': 'shortcut',
        '（{how}）：': ' ({how}): ',
        '代按失敗': 'failed',
        '[ClaudeChatTools] 自動允許：': '[ClaudeChatTools] Auto-allow:',
        '[ClaudeChatTools] 設定同步失敗：': '[ClaudeChatTools] Settings sync failed:',
        '權杖無效或已過期': 'The token is invalid or expired',
        '權杖不能寫入這個 repo，Contents 要選 Read and write': 'The token can\'t write to this repo. Set Contents to Read and write',
        '找不到 repo，或權杖沒有開放這個 repo': 'Can\'t find the repo, or the token doesn\'t include it',
        '這個 repo 是公開的，請改用私人的': 'This repo is public. Use a private one',
        'repo 裡的同步檔看不懂，沒有覆寫': 'Can\'t read the sync file in the repo. It was not overwritten',
        '資料是較新版寫的，請先更新這個瀏覽器的腳本': 'The data was written by a newer version. Update the script in this browser',
        '連不上 GitHub，會自動再試': 'Can\'t reach GitHub. It will retry',
        'GitHub 暫時有問題，會自動再試': 'GitHub has a problem. It will retry',
        'GitHub 要求晚一點再連，會自動再試': 'GitHub asked to wait. It will retry',
        '別的瀏覽器正在寫入，會自動再試': 'Another browser is writing. It will retry',
        '同步失敗：{e}': 'Sync failed: {e}',
        '設定同步': 'Settings sync',
        '同步失敗': 'failed',
        '已同步 {t}': 'synced {t}',
        '門檻、停下來時、自動交接、開場白、語言、暫停會跟其他瀏覽器一致；自動允許授權不同步': 'Keeps the threshold, when stopping, auto handoff, opening messages, language and pause the same in your other browsers. Auto-allow is not synced',
        '立即同步': 'Sync now',
        '停止同步': 'Stop',
        '帳號/私人 repo 名稱': 'owner/private-repo',
        'GitHub 權杖（Contents 讀寫）': 'GitHub token (Contents read and write)',
        '產生權杖': 'Create a token',
        '讓你的每個瀏覽器用同一套設定。設定存在你自己的 GitHub 私人 repo，不會傳給腳本作者或其他人。不設定也能正常使用。': 'Use the same settings in all your browsers. They are stored in your own private GitHub repo and never sent to the script author or anyone else. The script works fine without this.',
        '建立私人 repo': 'Create a private repo',
        '：名稱和「私人」已填好，按建立': ': the name and Private are already filled in, just create it',
        '：在 Repository access 選「Only select repositories」，再選剛才的 repo，產生後複製': ': under Repository access, pick Only select repositories and choose that repo, then generate and copy it',
        '把 repo 名稱和權杖填在下面，按連線。其他瀏覽器填同一組': 'Enter the repo name and the token below and press Connect. Use the same ones in your other browsers',
        '連線中': 'Wait…',
        '連線': 'Connect',
        '請填 repo 與權杖': 'Enter the repo and the token',
        'Project 開場白': 'Opening message',
        '還沒儲存': 'not saved',
        '已設定 {n} 字': '{n} characters',
        '沒有設定': 'not set',
        '換到新對話串時，自動加在 Claude 寫的交接內容前面，一起送出': 'For this Project. Added in front of what Claude writes for the new chat, and sent together with it',
        '例如要 Claude 先讀哪些檔案、照什麼原則回答': 'For example, which files Claude should read first and which rules to follow',
        '編輯': 'Edit',
        '儲存': 'Save',
        '填入開場白': 'Insert opening',
        '把這個 Project 的開場白填進輸入框，不會送出': 'Put the opening message of this Project into the message box. It is not sent',
        '開場白': 'Opening message',
        '自動加上這個 Project 的開場白（{n} 字）': 'The opening message of this Project is added ({n} characters)',
        '這個 Project 沒有設定開場白，照 Claude 寫的內容送出': 'No opening message is set for this Project. What Claude wrote is sent as it is',
        '模型與強度': 'Model and effort',
        '沿用這一串：{m}': 'Same as this chat: {m}',
        '選擇模型與強度': 'Choosing the model and effort',
        '找不到選模型的按鈕': 'Can\'t find the model button',
        '選單打不開': 'The menu did not open',
        '選單裡沒有「{x}」': '"{x}" is not in the menu',
        '「{x}」要另外付費，不自動選': '"{x}" costs extra, so it is not chosen automatically',
        '選了「{x}」但沒有換過去': 'Chose "{x}" but it did not change',
        '（Claude 對話工具：原本要用 {want}，沒選到（{why}），目前是 {now}）': '(Claude Chat Tools: {want} was wanted but could not be chosen ({why}). Now using {now})',
        '不明': 'unknown',
        '選單': 'menu',
        '模型：{m}': 'Model: {m}',
        '模型沒選到：{why}': 'Model not changed: {why}',
        '填不進去：{e}': 'Could not insert: {e}',
        '代按失敗（卡片沒有消失）': 'failed (the card is still there)',
    };
    const tr = (zh, v) => {
        const s = TOOLS.lang() === 'en' && EN[zh] != null ? EN[zh] : zh;
        return v ? s.replace(/\{(\w+)\}/g, (_, k) => v[k]) : s;
    };
    // v0.10.3：頁首（標題、⋯、Project 連結）集中在這裡找，兩個模組共用。
    // 2026-12-08 claude.ai 改版：沒有 [data-testid="session-title-split"] 了，頁首在 main 裡（外框有時是 toolbar「頁面工具」、有時是 banner）：
    // Project 連結 → 標題按鈕（aria-label「<名稱>，重新命名工作階段」）→「<名稱> 的更多選項」按鈕 → 其他按鈕。訊息底下的「訊息操作」也是 toolbar，要排除 article 裡的。
    // 舊結構先找，找不到才用新的（Claude in Chrome 在 claude.ai 上跑不了 JS，以上是讀無障礙樹得到的，沒有 data-testid 可用）。
    TOOLS.hdr = () => {
        const old = document.querySelector('[data-testid="session-title-split"]');
        if (old) return { bar: old, title: old.querySelector('h2 button'), more: old.querySelector('button[aria-haspopup="menu"]'),
            project: (document.querySelector('[data-testid="chat-header"]') || old).querySelector('a[href^="/project/"]') };
        const RENAME = /重新命名|重命名|rename/i, MORE = /更多選項|更多选项|more options/i;
        // v0.10.4：外框不固定——網址直接開是 role=toolbar，從「最近項目」(/chats) 清單點進來是 role=banner（2026-12-08 實測）。
        // 改用標題按鈕與「更多選項」當錨點，外框取兩者最近的共同祖先；排除訊息（article）與側欄（不在 main 裡）。
        const inMain = b => b.closest('main') && !b.closest('article');
        const lab = b => b.getAttribute('aria-label') || '';
        const title = [...document.querySelectorAll('main button')].find(b => inMain(b) && RENAME.test(lab(b))) || null;
        if (!title) return { bar: null, title: null, more: null, project: null };
        let bar = title.parentElement, more = null;
        for (let i = 0; bar && i < 6; i++, bar = bar.parentElement) {
            more = [...bar.querySelectorAll('button')].find(b => b !== title && MORE.test(lab(b)));
            if (more) break;
        }
        if (!more || !bar) return { bar: null, title, more: null, project: null };
        return { bar, title, more, project: bar.querySelector('a[href^="/project/"]') };
    };
    // v0.9.0：為了 Tampermonkey 選單（暫停自動觸發）宣告了 @grant，腳本會跑在沙盒：沙盒的 window 不是頁面的 window。
    // 要包頁面自己的 fetch／XHR、要讓 Claude in Chrome 讀到的除錯物件，一律掛在 PAGE；寫成 window.fetch 只會改到沙盒副本、靜默失效。
    // DOM、localStorage、事件跟頁面是同一份，不受沙盒影響。測試環境直接注入、沒有 unsafeWindow 時就是 window。
    const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const whenReady = fn => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true }); else fn(); };

    // ════════ 模組一：上下文用量════════
    (function () {

    // 包的是頁面自己的 fetch：一定要掛在 PAGE（unsafeWindow），寫 window.fetch 會改到沙盒副本、靜默失效（v0.8.0 以前整支 @grant none）。
    // 為什麼 document-start：網頁很早就存下原生 fetch；晚一步包，部分請求不會經過我們（2026-11-12 實測）。
    const VERSION = TOOLS_VERSION;

    // 推導見 README「預設值」；2026-11-12 以 /context 實測
    const CFG = {
        DEFAULT_FIXED: 135000,        // F：/context 總量 − 訊息
        DEFAULT_K: 1.82,              // k：/context 的訊息 ÷ 對話樹估算
        DEFAULT_WINDOW: 1000000,      // 上下文視窗（/context 的「/ 1m」）
        // v0.16.0：實際壓縮點約 64 萬（2026-12-16 伺服器用量 63.3 萬的下一輪就壓縮；可能是 80 萬的 80%），不是先前推論的 78 萬
        WARN_PCT: 0.45,               // 開始提醒的用量（黃）
        THR_DEF: 0.50,                // 停止門檻的預設。v0.25.0 改過 60%，但曾在 63.4% 就壓縮，剩下的不夠歸檔交接
        WARN_STEP: 0.10,              // 之後每增加多少再提醒一次
        AUTO_CTX: true,               // 自動送 /context 校正
        AUTO_FIRST_MIN_MSGS: 2,       // 沒有校正點時，至少幾則訊息才送
        AUTO_RECHECK_STEP: 0.10,      // 估算比上次校正多出這麼多就再送一次 /context（v0.5.0；取代「65% 且上次 < 60%」）
        COMPACT_K_BELOW: 0.7,         // 校正點的 k（訊息 ÷ 之前的估算）低於這個 → 視為壓縮過（壓縮後實測 0.28，平常約 1.8）
        COMPACT_DROP: 0.7,            // 或訊息量少於上一次校正的這個比例 → 視為壓縮過（同方格圖的 30%）
        SLOPE_MIN_EST: 20000,         // 用兩次校正的差算 k 時，中間的估算至少要多這麼多
        CONT_MAX: 15,                 // 連續自動續做上限（可能在空轉）
        CONT_NEAR_PCT: 0.05,          // 加上下一批後離門檻不到這麼多 → 先送 /context 校正再判斷
        CTX_WAIT_MS: 30000,           // 代送 /context 後等輸出的上限；逾時照估算判斷並照送
        GAP_RECHECK_MS: 30 * 60000,   // v0.11.0：上次實測之後有額度中斷再繼續、或兩則訊息間隔這麼久 → 下一輪結束就重新實測（使用者提議 2026-12-09：中斷恢復後工作階段可能重新載入，實測值會變）
        COMPACT_LOG_MAX: 30,          // v0.11.0：壓縮紀錄（ccm:compactLog）最多留幾筆，用來定出真正的壓縮門檻
        AUTO_RECHECK_TOOLS: 40,       // 上次校正後工具呼叫累積這麼多次就再送 /context（v0.8.0：截圖、工具輸出估算漏算，估算漲不動時 10% 條件永遠不成立）
        TAG_ON_SEND: true,            // 送出訊息時在尾端附用量標記，讓 Claude 每輪讀得到（使用者定案，2026-11-12）
        SU_DROP: 0.7,                 // v0.19.2：沒有壓縮分界、伺服器用量卻少於上次的這個比例 → 讀數異常，要重讀
        LIVE_MS: 20000,               // v0.25.2：Claude 工作時每隔多久讀一次每一步的實際用量 (ms)
        LIVE_STEP: 0.10,              // 比上次告訴 Claude 的多這麼多就在途中回報一次
        ONE_DIV: 3,                   // v0.25.4（使用者定案 2026-12-30）：一次動作最多用剩餘的幾分之一——預估差兩倍時也還在停止門檻內
        ONE_MAX: 100000,              // 一次動作的上限 (token)
        ONE_MIN: 20000,               // 一次動作的下限，也是「該收尾」的界線 (token)：再拆，每次重讀對話花的額度比省下的多
        EV_FIRST: 500, EV_MORE: 100,  // 事件一頁幾筆：第一次讀整串／之後只抓新的（一筆可能帶整段工具輸出，頁小一點省流量）
        EV_PAGES: 80,                 // 一次最多翻幾頁，免得伺服器一直給下一頁時停不下來
        EV_WAIT_MS: 4000,             // 重算時最多等事件多久 (ms)；第一次讀長對話會超過，先用 context_usage，讀完再重算
        SU_RETRY_MS: 5000,            // 讀數異常時隔這麼久 (ms) 重讀
        SU_RETRY_MAX: 3,              // 同一則訊息最多重讀幾次
        REFRESH_THROTTLE_MS: 1500,
        WATCH_MS: 4000,               // v0.10.5 看畫面：每隔多久看一次對話區的字數
        LIST_MS: 10000,               // v0.10.6 每 10 秒查一次對話清單裡這串的狀態
        LIST_LIMIT: 10,
        WATCH_STABLE: 2,              // 字數變了之後連續幾次沒再變（約 8 秒）＝這一輪寫完了，才重算
        RESEND_AFTER_RESET_MS: 30000, // 額度重置時間過後再等這麼久才補送（伺服器那邊的重置不一定準時）
        RESEND_RETRY_MS: 300000,      // 查了還沒恢復 → 這麼久之後再查
        STALE_DAYS: 14,               // v0.9.0：最後一則超過這麼多天的對話串不自動（使用者定，2026-12-02；翻舊資料用）
        LOCK_MS: 120000,              // v0.9.0：同一串開兩個分頁時，自動送出的鎖多久過期（拿到鎖的分頁被關掉，另一邊要能接手）
        TAKEOVER_MS: 180000,          // v0.18.0：最後送訊息的是別的瀏覽器時，對話停這麼久沒動才由這邊接手（使用者定，2026-12-16）
        AWAIT_RETRY_MS: 600000,       // v0.24.0：請 Claude 準備交接後，對話停這麼久沒動、也沒等到〔交接就緒〕→ 再請一次（只一次），再停這麼久就不等了
        AWAIT_MAX_MS: 12 * 3600000,   // v0.24.0：「正在等交接」的紀錄最多留這麼久；更久以前的只清掉，不送任何訊息
        TITLE_WAIT_MS: 20000,         // v0.9.0：讀不到標題時先不自動、最多等這麼久（舊對話載入時標題可能比對話樹晚出現）
        CUT_WINDOW_MS: 300000,        // v0.10.2：送出後這麼久內出現額度用完＝這一輪被切斷（重置後要送「繼續」）
        INPUT_STABLE_MS: 60000,       // v0.9.0：重置後要把輸入框的字送出去，字要這麼久沒變才當作寫好了（使用者定）
        RESEND_POLL_MS: 30000,        // 多久看一次有沒有待補送    // 同一輪結束常連續觸發好幾次，合併成一次（節流，不是防手震）
    };
    const LS = 'ccm:';                // localStorage 前綴（專案前綴，避免撞名）
    const SESSION_RE = /\/v1\/(?:code\/)?sessions\/[a-z]+_[A-Za-z0-9]+/; // v0.10.5：前綴放寬（cse_ 以外、沒有 code/ 也算）
    const ORG_RE = /\/api\/organizations\/([0-9a-f-]{36})\//;
    const CHAT_RE = /\/chat\/([0-9a-f-]{36})/;
    const CTX_HEAD = '## Context' + ' Usage'; // 拆開寫：避免本檔被別的工具用文字搜尋時誤判
    const SEL = {
        input: '[data-testid="chat-input"]', send: 'button[data-testid="chat-input-send"], [data-cds-part="send-slot"] button', // 第二個是備援（同交接模組）
        titleSplit: '[data-testid="session-title-split"]', // 頁首「標題 ⌄」那一排（跟交接模組同一組選擇器）
        moreBtn: 'button[aria-haspopup="menu"]',          // 標題旁的 ⌄
        title: '[data-testid="session-title-split"] h2 button', // 標題（同交接模組 SEL.title）
    };

    const state = { orgId: null, last: null, err: null, autoPending: false };
    const curCid = () => (location.pathname.match(CHAT_RE) || [])[1] || '';
    TOOLS.meter = { state, opts: () => opts(), save: (k, v) => save(k, v), load: (k, d) => load(k, d),
        isWaiting: () => { const a = load('await:' + curCid(), 0); return a === 'manual' || a === 'suggest' || a === 'over'; },
        isDark: () => isDark(),   // v0.13.0：交接鈕的淡藍底分深淺色
        pill: (n, h, t) => pill(n, h, t), // v0.14.0：交接鈕跟用量標籤共用膠囊樣式
        // 手動交接：代送請求，記下「等〔交接就緒〕」；成功回 true
        // kind：manual＝使用者按交接鈕；suggest＝Claude 寫了〔建議交接〕、自動交接開著。兩者〔交接就緒〕後都接著開新串
        // over＝用量到停止門檻（v0.16.0），note 是接在後面的原因
        requestHandoff: async (kind, note, again) => {   // again＝1：等太久再請的那一次（v0.24.0）
            const cid = curCid(); if (!cid) return false;
            const ok = await fillSend(autoPre() + tr('請歸檔、準備交接內容，完成後用〔交接就緒〕格式附上開場白。') + '\n' + (note ? note + '\n' : '') + tagText(), tr('交接請求'), { await: kind || 'manual', again });
            if (ok) setAwait(cid, kind || 'manual', again);
            return ok;
        } };
    PAGE.__ccm = state; // 給除錯用（Claude in Chrome 讀得到）

    const load = (k, d) => { try { const v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
    // v0.24.0：記下「正在等交接」一律走這裡。awaitAt 記什麼時候開始等、再請過幾次；只有 await 沒有 awaitAt＝舊版留下的。
    // leaf＝開始等的時候對話停在哪一則：之後使用者自己開口，就當作他接手了
    const setAwait = (cid, kind, n) => { save('await:' + cid, kind); save('awaitAt:' + cid, { t: Date.now(), n: n || 0, leaf: state.leaf || '' }); };
    const save = (k, v) => { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) { /* 存不了不影響顯示 */ } };

    // ── 0. 自動觸發的總閘（v0.9.0，使用者定案 2026-12-02）──
    // 腳本自己動手的事（自動 /context、〔量用量〕、續做、交接、自動允許授權、補送、重置後繼續）動手前都要過這裡；
    // 使用者自己按的（〔校正〕、交接鈕、強制換串）不經過。以後新增「會自己送出或按按鈕」的功能，一定要接這裡，不然暫停、舊對話擋不住。
    // 回傳空字串＝可以；否則是原因：
    //   paused  暫停中（選單或面板的開關；存 localStorage，所有分頁、重新整理都照舊，要使用者手動恢復）
    //   old     標題開頭是 (old)：已交接，進來只是翻資料（每次都讀當下的標題：交接時改名立刻生效，交接失敗改回原名立刻恢復）
    //   stale   最後一則超過 STALE_DAYS 天（沒加 (old) 的舊對話；在裡面送出新訊息後時間更新，自動恢復）
    //   notitle 標題還沒出來（舊對話載入時標題可能比對話樹晚；先不動，最多等 TITLE_WAIT_MS，之後當作不是 (old)）
    const TAB = Math.random().toString(36).slice(2, 10); // 這個分頁的代號（跨分頁的鎖用）
    const isPaused = () => !!load('paused', false);
    const titleText = () => { const t = TOOLS.hdr().title; return t ? (t.textContent || '').trim() : null; };
    const isOldTitle = () => /^\(old\)/.test(titleText() || '');
    function gate() {
        if (isPaused()) return 'paused';
        const t = titleText();
        if (t == null && Date.now() - (state.pageAt || 0) < CFG.TITLE_WAIT_MS) return 'notitle';
        if (/^\(old\)/.test(t || '')) return 'old';
        if (state.last && state.last.lastAt && Date.now() - state.last.lastAt > CFG.STALE_DAYS * 864e5) return 'stale';
        return '';
    }
    // 同一串開了兩個分頁（意外狀況）：最怕兩邊各自交接、開出兩個新對話串。自動動作前先搶這串的鎖，另一邊看到鎖沒過期就不動；
    // 拿到鎖的分頁每次動作都更新時間，被關掉後 LOCK_MS 過期，另一邊就能接手。第二道防線是補送前比對對話有沒有往下走（retryPending）。
    const otherHolds = cid => { const v = load('lock:' + cid, null); return !!(v && v.tab !== TAB && Date.now() - v.t < CFG.LOCK_MS); };
    async function takeLock(cid) {
        if (otherHolds(cid)) return false;
        save('lock:' + cid, { tab: TAB, t: Date.now() });
        await new Promise(r => setTimeout(r, 60 + Math.random() * 120)); // 兩個分頁同時搶：各自寫入後隔一下再讀，留下來的才是贏家
        const v = load('lock:' + cid, null);
        return !!(v && v.tab === TAB);
    }
    // v0.19.0：自動動作用這個，不直接用 takeLock——搶到鎖之後先抓一次別的瀏覽器改過的設定，剛好在那邊按了暫停就不動
    async function autoLock(cid) {
        if (!(await takeLock(cid))) return false;
        await syncFresh();
        return !gate();
    }
    // ── 0b. 兩個瀏覽器同時開同一串（v0.18.0，使用者定案 2026-12-16）──
    // 上面的鎖存在 localStorage，只擋得住同一個瀏覽器的分頁；Firefox 與 Chrome 同開一串會各送一次（2026-12-16 在測試環境重現）。
    // 對話本身是兩邊都讀得到的：看最後一則「有標記」的使用者訊息是哪個瀏覽器送的，只有它自動動作。
    // 從手機送的沒有標記，往回找；整串都沒有新格式的標記（舊對話）就不限制。〔自動〕訊息也帶標記，所以接手之後就換成這邊負責。
    const BROWSER = (() => { const u = navigator.userAgent; return /Firefox\//.test(u) ? 'Firefox' : /Edg\//.test(u) ? 'Edge' : /OPR\//.test(u) ? 'Opera' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Browser'; })();
    const TAG_RE = /\[ctx \d+%(?:・[\d.]+萬| · [\d.]+k)(?:(?:・| · )([A-Za-z]+)(?:(?:・| · )(暫停|paused))?)?\]\s*$/;
    let takeTimer = null;
    function readOwner(cid, trunk, est) {
        let br = '', paused = false;
        for (let i = trunk.length - 1; i >= 0 && !br; i--) {
            const m = trunk[i].sender === 'human' && textOf(trunk[i]).match(TAG_RE);
            if (m && m[1]) { br = m[1]; paused = !!m[2]; }
        }
        const o = state.own, key = cid + '|' + state.leaf + '|' + est, now = Date.now();
        state.own = { cid, br, paused, key, t: now, seen: o && o.key === key ? o.seen : now }; // seen：這個分頁第一次看到對話停在這裡的時間
    }
    // 這邊還要等多久才能自動動作（毫秒）；0＝可以，Infinity＝不接手（那邊送出時是暫停中）
    function ownerWait(cid, resetAt) {   // resetAt（秒）：測試用，平常讀翻頁鐘
        const o = state.own, now = Date.now();
        if (!o || o.cid !== cid || !o.br || o.br === BROWSER) return 0;
        if (load('sentAt:' + cid, 0) > o.t) return 0;                        // 剛從這邊送出、還沒重讀對話
        if ((state.pendManual && state.pendManual.cid === cid) || (state.pendCont && state.pendCont.cid === cid)) return 0; // 這邊已經送了 /context，要把後半段做完
        if (o.paused) return Infinity;
        if (state.live === 'running') return CFG.TAKEOVER_MS;                // 還在跑：不算停住
        const C = TOOLS.cooldown, at = resetAt || (C ? C.resetAt() : 0), rs = at ? at * 1000 + CFG.RESEND_AFTER_RESET_MS : 0;
        const from = rs && rs <= now ? Math.max(o.seen, rs) : o.seen;        // 額度剛重置時從重置起算，不然兩邊會同時補送
        return Math.max(0, from + CFG.TAKEOVER_MS - now);
    }
    // ── 0-2. 紀錄（v0.25.0，使用者定案 2026-12-30）──
    // 出問題時只看這份就要能找出原因，所以記「當時看到什麼」（最後幾則的樣子、伺服器原始數字、每一關的值），不是只記結論。
    // 存在 IndexedDB：放得下、兩個分頁同時寫不會互相蓋掉。每個瀏覽器各存各的，不同步。
    // 不記對話內文（只有像固定格式的那一行例外）、不記同步的權杖。
    const LOG_CFG = { DB: 'ccm-log', KEEP_MS: 7 * 864e5, MAX: 6000, FLUSH_MS: 2000, BEAT_MS: 60000, DAYS: 3 /* 使用者常常離開電腦很久才回來，3 小時不夠（使用者定 2026-12-30） */, LINE: 200 };
    const FORMATISH = /^\s*[〔\[［【]\s*(交接|續做|建議|量用量|新串|自動|Handoff|Continue|Suggest|Measure|New chat|Auto|ctx)/i;
    const trace = w => { if (state.trace && state.trace.length < 20) state.trace.push(w); };
    const LOG = (() => {
        let db = null, queue = [], timer = null, busy = false; const lastOf = {};
        const open = () => db || (db = new Promise((ok, no) => {
            const q = PAGE.indexedDB.open(LOG_CFG.DB, 1);
            q.onupgradeneeded = () => q.result.createObjectStore('log', { keyPath: 'id', autoIncrement: true }).createIndex('t', 't');
            q.onsuccess = () => ok(q.result); q.onerror = () => { db = null; no(q.error); };
        }));
        const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error); });
        // 一樣的檢查結果連續出現只留一筆，加次數與最後時間（t2）。live＝會一直變、不拿來比的欄位
        function put(k, d, live) {
            try {
                const now = Date.now(), cid = curCid().slice(0, 8), key = cid + '|' + JSON.stringify(d), l = lastOf[k];
                if (l && l.key === key && now - l.e.t < 3600000) { l.e.n++; l.e.t2 = now; if (live) l.e.live = live; if (!queue.includes(l.e)) queue.push(l.e); }
                else { const e = { t: now, k, cid, tab: TAB, br: BROWSER, n: 1, d: JSON.parse(JSON.stringify(d === undefined ? null : d)) }; if (live) e.live = live; lastOf[k] = { key, e }; queue.push(e); }
                if (!timer) timer = setTimeout(flush, LOG_CFG.FLUSH_MS);
            } catch (x) { console.log('[ClaudeChatTools] log', x); } // 記不了不能影響正常功能
        }
        async function flush() {
            clearTimeout(timer); timer = null; if (busy || !queue.length) return; busy = true;
            const now = queue; queue = [];
            try {
                const tx = (await open()).transaction('log', 'readwrite'), st = tx.objectStore('log');
                for (const e of now) { const q = st.put(PAGE.JSON.parse(JSON.stringify(e))); q.onsuccess = () => { e.id = q.result; }; }
                await done(tx);
            } catch (x) { console.log('[ClaudeChatTools] log', x); } finally { busy = false; if (queue.length && !timer) timer = setTimeout(flush, LOG_CFG.FLUSH_MS); }
        }
        async function purge() {
            try {
                const tx = (await open()).transaction('log', 'readwrite'), st = tx.objectStore('log'), c = st.count();
                const old = st.index('t').openCursor(PAGE.IDBKeyRange.upperBound(Date.now() - LOG_CFG.KEEP_MS));
                old.onsuccess = () => { const u = old.result; if (u) { u.delete(); u.continue(); } };
                c.onsuccess = () => { let over = c.result - LOG_CFG.MAX; if (over <= 0) return; const q = st.openCursor(); q.onsuccess = () => { const u = q.result; if (u && over-- > 0) { u.delete(); u.continue(); } }; };
                await done(tx);
            } catch (x) { /* 下次再清 */ }
        }
        const clock = t => { const d = new Date(t), z = n => String(n).padStart(2, '0'); return z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()) + '.' + String(d.getMilliseconds()).padStart(3, '0'); };
        // 這一串＋跟哪一串都無關的，最近幾小時。一筆一行
        async function text(hours) {
            await flush();
            const cid = curCid().slice(0, 8), rows = await new Promise((ok, no) => { open().then(d => { const q = d.transaction('log').objectStore('log').index('t').getAll(PAGE.IDBKeyRange.lowerBound(Date.now() - 864e5 * 7)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }, no); });
            const from = Date.now() - hours * 3600000, mine = rows.filter(e => (e.t2 || e.t) >= from && (!e.cid || e.cid === cid));
            const head = { v: TOOLS_VERSION, br: BROWSER, cid, made: clock(Date.now()), tz: -new Date().getTimezoneOffset() / 60, hours, n: mine.length, opt: opts(), paused: isPaused(), compactLog: load('compactLog', []).filter(e => e.cid === curCid()) };
            return JSON.stringify(head) + '\n' + mine.map(e => clock(e.t) + ' ' + e.k + (e.n > 1 ? ' ×' + e.n + '→' + clock(e.t2).slice(6) : '') + ' ' + e.tab.slice(0, 3) + ' ' + JSON.stringify(e.d) + (e.live ? ' ~' + JSON.stringify(e.live) : '')).join('\n') + '\n';
        }
        return { put, flush, purge, text };
    })();
    TOOLS.log = LOG.put;
    // 只放一個文字檔的 zip。瀏覽器不會壓 deflate-raw（或沙盒擋住）時照樣做成 zip，只是沒變小
    async function zipOne(name, txt) {
        const enc = new TextEncoder(), nm = enc.encode(name), raw = enc.encode(txt), d = new Date();
        let data = raw, how = 0;
        try { data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); how = 8; }
        catch (e) { data = raw; how = 0; LOG.put('error', { at: 'zip', e: String(e).slice(0, 200) }); }
        let crc = -1; for (const b of raw) { crc ^= b; for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (crc & 1 ? 0xEDB88320 : 0); }
        const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
        // 欄位照 zip 規格：[長度, 值]；0x800＝檔名是 UTF-8
        const pack = f => { const v = new DataView(new ArrayBuffer(f.reduce((n, x) => n + x[0], 0))); let o = 0; for (const [n, x] of f) { if (n === 2) v.setUint16(o, x, true); else v.setUint32(o, x >>> 0, true); o += n; } return new Uint8Array(v.buffer); };
        const same = [[2, 20], [2, 0x800], [2, how], [2, time], [2, day], [4, ~crc], [4, data.length], [4, raw.length], [2, nm.length], [2, 0]];
        const head = pack([[4, 0x04034b50], ...same]), dir = pack([[4, 0x02014b50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, 0]]);
        const end = pack([[4, 0x06054b50], [2, 0], [2, 0], [2, 1], [2, 1], [4, dir.length + nm.length], [4, head.length + nm.length + data.length], [2, 0]]);
        return new Blob([head, nm, data, dir, nm, end], { type: 'application/zip' });
    }
    const domNow = () => { const ed = document.querySelector(SEL.input); return { input: !!ed, typed: ed ? ed.innerText.trim().length : -1, send: !!document.querySelector(SEL.send), title: titleText() == null ? null : /^\(old\)/.test(titleText()) ? 'old' : 'ok', meter: !!document.querySelector('.ccm-meter') }; };
    // 一則訊息的樣子：誰、幾個字、有哪些區塊、時間、怎麼結束、像固定格式的那幾行
    const shapeOf = m => {
        const c = m.content || [], t = c.map(b => b && b.text || '').join('\n'), ty = {}; c.forEach(b => { ty[b.type] = (ty[b.type] || 0) + 1; });
        const st = c.map(b => b.stop_timestamp).filter(Boolean).pop();
        return { id: String(m.uuid || '').slice(0, 8), who: m.sender, len: t.length, blocks: ty, at: m.created_at, stop: st, end: m.stop_reason, hollow: hollow(m) || undefined, lines: t.split('\n').filter(l => FORMATISH.test(l)).slice(-4).map(l => l.trim().slice(0, LOG_CFG.LINE)) };
    };
    function logCheck(cid, trunk, more) {
        const L = state.last || {}, k = x => load(x + ':' + cid, null), last = trunk[trunk.length - 1], t = last && last.sender === 'assistant' ? textOf(last) : '', rm = readyIn(t);
        const pr = rm ? parseReady(t, rm) : null;
        LOG.put('check', { tail: (state.rawTail || []).slice(-3).map(shapeOf), n: trunk.length, server: state.suRaw, steps: state.evRaw, prev: more.prev, verdict: more.verdict, used: L.C, pct: L.pct && +L.pct.toFixed(4), src: L.source, limit: state.limit && state.limit.at, thr: opts().thr, told: load('told:' + cid, null),
            ready: pr ? pr.err || 'ok' : undefined, live: state.live, gate: gate(), owner: state.own ? { br: state.own.br, paused: state.own.paused, wait: ownerWait(cid) > 0 } : null, otherTab: otherHolds(cid),
            keys: { await: k('await'), awaitAt: k('awaitAt'), ready: String(k('ready') || '').slice(0, 8), cont: String(k('cont') || '').slice(0, 8), over: k('over'), low: k('low'), pend: !!k('pend') }, dom: domNow() });
    }
    LOG.put('load', { v: TOOLS_VERSION, path: location.pathname.replace(/[0-9a-f-]{28}$/, '…'), ua: navigator.userAgent.slice(-60) });
    setTimeout(LOG.purge, 15000);
    setInterval(LOG.purge, 3600000);
    // 心跳：分得出「檢查過但沒動」跟「根本沒檢查」。會一直變的放 live，平常合併成一筆
    setInterval(() => { if (CHAT_RE.test(location.pathname)) LOG.put('beat', { ...domNow(), typed: undefined, hidden: document.hidden, live: state.live, list: state.listAs, org: !!state.orgId }, { checked: lastRun ? Math.round((Date.now() - lastRun) / 1000) : null, seen: wdSeen }); }, LOG_CFG.BEAT_MS);
    PAGE.addEventListener('pagehide', () => { LOG.flush(); });
    const otherBrowser = cid => ownerWait(cid) > 0;
    TOOLS.meter.otherBrowser = otherBrowser;
    PAGE.__ccmOwnerWait = ownerWait; // 測試用
    TOOLS.meter.gate = gate; TOOLS.meter.isOld = isOldTitle; TOOLS.meter.otherHolds = otherHolds; TOOLS.meter.takeLock = takeLock;

    // 暫停開關：Tampermonkey 選單（不在對話串頁面也能按）＋面板；狀態存 localStorage，各分頁靠 storage 事件同步
    let menuId = null, menuLang = '';
    function updateMenu() {
        menuLang = TOOLS.lang();
        if (typeof GM_registerMenuCommand !== 'function') return; // 測試環境直接注入、沒有 GM_
        try { if (menuId != null && typeof GM_unregisterMenuCommand === 'function') GM_unregisterMenuCommand(menuId); } catch (e) { console.log(tr('[ClaudeChatTools] 移除選單失敗'), e); }
        // 切換型的選項要顯示狀態：暫停中就寫「恢復」並註明目前暫停
        try { menuId = GM_registerMenuCommand(isPaused() ? tr('恢復自動觸發（目前暫停中）') : tr('暫停自動觸發'), () => setPaused(!isPaused())); } catch (e) { console.log(tr('[ClaudeChatTools] 註冊選單失敗'), e); }
    }
    function setPaused(v) {
        save('paused', !!v); syncStamp('paused');
        onPausedChange();
    }
    function onPausedChange() {
        updateMenu(); render();
        // 恢復時當作網頁一直開著：堆著的照做（使用者定）——重讀對話樹，該續做、該交接、該補送的接著跑
        if (!isPaused()) { scheduleRefresh(); setTimeout(() => { if (typeof retryPending === 'function') retryPending(false).catch(() => {}); }, 2000); }
    }
    TOOLS.meter.setPaused = setPaused; TOOLS.meter.isPaused = isPaused;
    PAGE.__ccmPause = setPaused; // 測試、除錯用（Claude in Chrome 讀得到）
    window.addEventListener('storage', e => { if (e.key === LS + 'paused') onPausedChange(); else if (e.key === LS + 'opt') { updateMenu(); render(); } }); // opt：別的分頁換了語言或設定
    updateMenu();
    whenReady(() => { if (TOOLS.lang() !== menuLang) updateMenu(); }); // document-start 時還讀不到網頁的語言，載入後再確認一次

    // ── 1. 攔 fetch：看到工作階段 GET 就代表一輪剛結束 ──
    const origFetch = PAGE.fetch;
    PAGE.fetch = async function (...a) {
        const r = await origFetch.apply(this, a);
        try {
            const u = String(a[0] && a[0].url || a[0]);
            const mo = u.match(ORG_RE);
            if (mo) state.orgId = mo[1];
            const me = (a[1] && a[1].method) || (a[0] && a[0].method) || 'GET';
            if (me === 'GET' && SESSION_RE.test(u)) {
                // v0.12.0：記下這串的工作階段 id，之後自己讀伺服器的實際用量
                const ms = u.match(/\/v1\/code\/sessions\/(cse_[A-Za-z0-9]+)/), cid = curCid();
                if (ms && cid) save('sid:' + cid, ms[1]);
                scheduleRefresh();
            }
        } catch (e) { state.err = 'hook: ' + e; }
        return r;
    };

    let lastRun = 0, timer = null;
    function scheduleRefresh() {
        if (timer) return;
        const wait = Math.max(0, CFG.REFRESH_THROTTLE_MS - (Date.now() - lastRun));
        timer = setTimeout(() => { timer = null; lastRun = Date.now(); refresh().catch(e => { state.err = 'refresh: ' + e; LOG.put('error', { at: 'refresh', e: String(e).slice(0, 200) }); render(); }); }, wait);
    }

    // v0.10.5：claude.ai 2026-12 改版後，頁面不一定再 GET /v1/code/sessions/cse_…（2026-12-09 實測：
    // 整串標記停在第一次算的 13.8 萬、/context 實測 42.4 萬；〔續做〕也沒接，因為自動判斷都跟在重算後面）。
    // 改成也看畫面：對話區字數變了、而且連續 WATCH_STABLE 次沒再變（這一輪寫完了）就重算，不靠特定網址。
    // 用 textContent 不用 innerText：不觸發版面計算，長對話每 4 秒讀一次也不卡。
    let wdDone = -1, wdSeen = -1, wdStable = 0;
    function watchTick() {
        try {
            if (!CHAT_RE.test(location.pathname)) return; // v0.25.0：分頁在背景也要看。以前 document.hidden 就不看，使用者切到別的分頁、別的虛擬桌面時自動動作全部停住
            // v0.10.6：看整頁，不看第一個 main。v0.10.5 實機（2026-12-09）：載入時重算一次後標記就不動了——
            // 新版頁面的第一個 main 不是對話區（字數不變），對話內容長在別處
            const n = ((document.body || {}).textContent || '').length;
            if (n !== wdSeen) { wdSeen = n; wdStable = 0; return; }
            if (n === wdDone) return;
            if (++wdStable >= CFG.WATCH_STABLE) { wdDone = n; scheduleRefresh(); }
        } catch (e) { state.err = 'watch: ' + e; }
    }
    setInterval(watchTick, CFG.WATCH_MS);

    // v0.10.6 第二個訊號：對話清單 API 裡這串的 updated_at／live_status（2026-12-09 用 Claude in Chrome 看到：
    // Claude 工作時 live_status＝"running"）。有變、而且不是 running＝這一輪結束了 → 重算。不靠畫面結構也不靠哪個請求。
    let lsKey = '';
    async function listTick() {
        try {
            const cm = location.pathname.match(CHAT_RE);
            if (!cm || !state.orgId) return;
            const r = await origFetch('/api/organizations/' + state.orgId + '/chat_conversations?limit=' + CFG.LIST_LIMIT, { credentials: 'include' });
            state.listAs = r.ok ? 'ok' : 'http ' + r.status;
            if (!r.ok) return;
            const c = ((await r.json()) || []).find(x => x && x.uuid === cm[1]);
            if (!c) { state.listAs = 'missing'; return; }
            const k = (c.updated_at || '') + '|' + (c.current_leaf_message_uuid || '') + '|' + (c.live_status || '');
            state.live = c.live_status || '';
            if (k !== lsKey) { const first = !lsKey; lsKey = k; if (!first && c.live_status !== 'running') scheduleRefresh(); }
        } catch (e) { state.err = 'list: ' + e; }
    }
    setInterval(listTick, CFG.LIST_MS);

    // ── 2. 估算 ──
    function estTokens(s) {
        let cjk = 0, other = 0;
        for (const ch of s) { if (/[　-鿿가-힯＀-￯]/.test(ch)) cjk++; else other++; }
        return cjk + other / 3.5;
    }
    function blockText(b) {
        if (!b) return '';
        if (b.type === 'text') return b.text || '';
        if (b.type === 'thinking') return ''; // 舊回合的思考不在後續的上下文裡
        if (b.type === 'tool_use') return JSON.stringify(b.input || {});
        return JSON.stringify(b.content || '');
    }
    function msgTokens(m) {
        let s = (m.content || []).map(blockText).join('\n');
        (m.attachments || []).forEach(x => { if (x && x.extracted_content) s += x.extracted_content; });
        return estTokens(s);
    }
    // v0.25.0：Claude 寫完後，claude.ai 有時會在尾端多放一則空白的 Claude 訊息（2026-12-30：〔交接就緒〕寫完 0.03 秒後就出現一則）。
    // 判斷都看最後一則，看到空白就以為什麼都沒寫、交接永遠不動，所以整條線都不算空白的
    const hollow = m => m.sender === 'assistant' && !(m.text || '').trim() && !(m.content || []).some(b => b && (b.type !== 'text' || (b.text || '').trim()));
    // v0.25.3：每則訊息的時間。Claude 那則的 created_at 是「做完」的時刻（2026-12-29 實測：22:27 送出、做到 23:13 的回覆，created_at 是 23:13），
    // 開始的時刻對話樹沒有寫，用它前一則的時間
    const timesOf = ms => ms.map((m, i) => ({ me: m.sender === 'human', at: Date.parse(m.created_at || ''), from: i ? Date.parse(ms[i - 1].created_at || '') : NaN }));
    function trunkOf(tree) {
        const byId = new Map((tree.chat_messages || []).map(m => [m.uuid, m]));
        const out = []; let cur = tree.current_leaf_message_uuid; const seen = new Set();
        while (cur && byId.has(cur) && !seen.has(cur)) { seen.add(cur); const m = byId.get(cur); out.push(m); cur = m.parent_message_uuid; }
        state.rawTail = out.slice(0, 4).reverse(); // 紀錄用：包含空白的
        const raw = out.reverse(), vis = raw.filter(m => !hollow(m));
        state.msgTimes = { cid: tree.uuid || curCid(), raw: timesOf(raw), vis: timesOf(vis) };
        return vis;
    }
    // /context 輸出：Tokens: 404.4k / 1m (40%)、| Messages | 269.5k |
    function parseNum(s) { const m = String(s).trim().match(/^([\d.]+)\s*([km]?)$/i); if (!m) return null; return parseFloat(m[1]) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1); }
    function parseContext(text) {
        const t = text.match(/\*\*Tokens:\*\*\s*([\d.]+[km]?)\s*\/\s*([\d.]+[km]?)/i);
        const msg = text.match(/\|\s*Messages\s*\|\s*([\d.]+[km]?)\s*\|/i);
        if (!t || !msg) return null;
        const total = parseNum(t[1]), win = parseNum(t[2]), messages = parseNum(msg[1]);
        return total && win && messages ? { total, win, messages } : null;
    }

    // 之後新增訊息要乘的 k（v0.5.0）。壓縮會讓「訊息 ÷ 之前的估算」變得很小（2026-11-14 實測 0.28，平常約 1.8），
    // 拿它乘之後的成長會嚴重低估、70% 提醒變晚。偵測到壓縮就改用：壓縮後兩次校正的差 → 壓縮前的校正 → 其他對話串的校正 → 預設值
    // trusted：k 是量出來的（不是借來的），才可以存成其他對話串的參考
    // 壓縮點：訊息量比上一次校正掉很多，或 k 從正常掉到偏低。壓縮後 k 會偏低好一陣子，「一直偏低」不算新的壓縮
    function cutsOf(cals) {
        const low = c => c.k < CFG.COMPACT_K_BELOW;
        return cals.map((c, i) => i === 0 ? low(c) : (c.messages < cals[i - 1].messages * CFG.COMPACT_DROP || (low(c) && !low(cals[i - 1]))));
    }
    function growthK(cals, g) {
        if (!cals.length) return { k: g && g.k ? g.k : CFG.DEFAULT_K, src: '', compacted: false, trusted: false };
        const cut = cutsOf(cals);
        const s = cut.lastIndexOf(true), n = cals.length - 1, last = cals[n];
        if (s < 0) return { k: last.k, src: '此串校正', compacted: false, trusted: true };
        if (n > s) {
            const a = cals[s], dEst = last.before - a.before, dMsg = last.messages - a.messages;
            if (dEst >= CFG.SLOPE_MIN_EST && dMsg > 0) return { k: dMsg / dEst, src: '壓縮後兩次校正的差', compacted: true, trusted: true };
        }
        for (let j = s - 1; j >= 0; j--) {
            if (cut.slice(0, j + 1).lastIndexOf(true) < 0) return { k: cals[j].k, src: '壓縮前的校正', compacted: true, trusted: false };
        }
        if (g && g.k && g.k >= CFG.COMPACT_K_BELOW) return { k: g.k, src: '其他對話串的校正', compacted: true, trusted: false };
        return { k: CFG.DEFAULT_K, src: '預設值', compacted: true, trusted: false };
    }

    /**
     * v0.11.0：記下這串每一次壓縮（壓縮前最後一次實測、之後到壓縮後第一次實測之間的工具呼叫次數、中間有沒有中斷），
     * 存 ccm:compactLog（跨對話串累積，最多 COMPACT_LOG_MAX 筆），用來定出真正的壓縮門檻（96.7 萬是推測值）。回傳這串最近一次。
     */
    function logCompactions(cid, trunk, cals) {
        const cut = cutsOf(cals);
        let lastOne = null;
        for (let s = 1; s < cals.length; s++) {
            if (!cut[s]) continue;
            const a = cals[s - 1], b = cals[s];
            const tm = i => { const t = Date.parse((trunk[i] || {}).created_at || ''); return isFinite(t) ? t : 0; };
            lastOne = { cid, idx: b.idx, before: a.total, beforeAt: tm(a.idx), after: b.total, afterAt: tm(b.idx), win: a.win,
                tools: toolCallsBetween(trunk, a.idx, b.idx), gap: gapBetween(trunk, a.idx, b.idx) };
        }
        if (lastOne) {
            const log = load('compactLog', []);
            if (!log.some(e => e.cid === cid && e.idx === lastOne.idx)) { log.push(lastOne); save('compactLog', log.slice(-CFG.COMPACT_LOG_MAX)); }
        }
        return lastOne;
    }

    /**
     * v0.12.0：伺服器記錄的實際上下文用量（GET /v1/code/sessions/<cse_…> 的 external_metadata.context_usage：used_tokens／max_tokens）。
     * 這是觸發壓縮看的那個數字（截圖、工具輸出、系統注入的檔案都算在內），不佔上下文、約 4 KB。
     * 2026-12-09 實測：used_tokens 505732 對上 /context 47.6 萬＋一輪。
     * 工作階段 id：頁面自己 GET 的網址（fetch 攔截時存 sid:<cid>）→ 用 tag「bard-conversation:<cid>」查清單（推測，未實測）。
     * 讀不到回 null，照舊用估算＋/context。
     */
    async function serverUsage(cid) {
        const H = { headers: { 'anthropic-version': '2023-06-01' }, credentials: 'include' };
        let sid = load('sid:' + cid, '');
        const raw = state.suRaw = { sid: sid.slice(-6) }; // 紀錄用：伺服器回的原始數字
        try {
            if (!sid) {
                const r = await origFetch('/v1/code/sessions?tags=' + encodeURIComponent('bard-conversation:' + cid) + '&limit=5&omit_bound_device=true', H);
                if (r.ok) { const j = await r.json(); const d = (j && j.data || []).find(x => x && /^cse_/.test(x.id || '')); if (d) { sid = d.id; save('sid:' + cid, sid); } }
            }
            if (!sid) return null;
            const r = await origFetch('/v1/code/sessions/' + sid + '?omit_bound_device=true', H);
            raw.http = r.status;
            if (!r.ok) return null;
            const j = await r.json(), o = (j && j.response_shape) || j || {};
            const cu = o.external_metadata && o.external_metadata.context_usage;
            // v0.25.0：伺服器寫明用到多少會自動壓縮（2026-12-30 實測 threshold 784000，實際在 785585 壓縮）。每個模型不同，不能寫死
            const ac = o.external_metadata && o.external_metadata.autocompact_state;
            Object.assign(raw, { used: cu && cu.used_tokens, max: cu && cu.max_tokens, b: cu && cu.after_boundary, auto: ac });
            if (!cu || !(cu.used_tokens >= 0) || !(cu.max_tokens > 0)) return null;
            const lim = ac && ac.enabled !== false && ac.threshold > 0 && ac.threshold <= cu.max_tokens ? ac.threshold : 0;
            return { used: cu.used_tokens, max: cu.max_tokens, b: cu.after_boundary || '', lim, sid };
        } catch (e) { raw.err = String(e).slice(0, 120); return null; }
    }
    /**
     * v0.25.2：每一步的實際用量。context_usage 在 Claude 工作途中不更新（2026-12-30：標記停在 17%、實際約 70%），
     * 事件紀錄裡每一步都有：payload.message.usage 的三個輸入欄位相加＝那一步的上下文；壓縮是 payload.subtype=compact_boundary。
     * 不確定伺服器給的順序，所以看時間決定：舊的在前就記住最後一頁的位置，下次從那裡接；新的在前就翻到讀過的那筆為止。
     * 存 ev:<cid> = { sid, desc, cur, step:{t,used}, cmps:[{t,pre,id,trig,from}] }。讀不到回 null，照舊用 context_usage。
     */
    const evBusy = {};
    const evNum = v => (v > 0 ? +v : 0);
    function readSteps(cid, sid) {
        if (!sid) return Promise.resolve(null);
        return evBusy[cid] || (evBusy[cid] = readSteps0(cid, sid).finally(() => { delete evBusy[cid]; }));
    }
    async function readSteps0(cid, sid) {
        const old = load('ev:' + cid, null), ev = old && old.sid === sid ? old : { sid, desc: null, cur: '', step: null, cmps: [] };
        const known = ev.step ? ev.step.t : 0, raw = state.evRaw = { pages: 0, n: 0 }, first = !ev.step;
        const steps = [], cmps = [];
        let cur = ev.desc ? '' : ev.cur;
        try {
            for (let i = 0; i < CFG.EV_PAGES; i++) {
                const r = await origFetch('/v1/code/sessions/' + sid + '/events?limit=' + (first ? CFG.EV_FIRST : CFG.EV_MORE) + (cur ? '&cursor=' + encodeURIComponent(cur) : ''), { headers: { 'anthropic-version': '2023-06-01' }, credentials: 'include' });
                raw.http = r.status; if (!r.ok) return null;
                const j = await r.json(), d = (j && (j.data || j.events)) || [];
                raw.pages++; raw.n += d.length;
                const ts = d.map(e => Date.parse(e.created_at || '')).filter(isFinite);
                if (ev.desc == null && ts.length > 1 && ts[0] !== ts[ts.length - 1]) ev.desc = ts[0] > ts[ts.length - 1];
                for (const e of d) {
                    const p = e.payload || {}, t = Date.parse(e.created_at || ''); if (!isFinite(t)) continue;
                    if (p.subtype === 'compact_boundary') { const m = p.compact_metadata || {}; cmps.push({ t, pre: evNum(m.pre_tokens), id: String(p.uuid || e.uuid || e.id || t), trig: m.trigger || '' }); continue; }
                    const u = p.message && p.message.usage; if (!u || p.parent_tool_use_id) continue;   // 有 parent_tool_use_id＝幫手（子代理）自己的上下文，不是這一串的
                    const used = evNum(u.input_tokens) + evNum(u.cache_creation_input_tokens) + evNum(u.cache_read_input_tokens);
                    if (used > 0) steps.push({ t, used });
                }
                const nx = j && j.next_cursor;
                if (ev.desc) { if (!nx || !d.length || (known && Math.min(...ts) <= known)) break; }
                else { if (d.length) ev.cur = cur; if (!nx || !d.length || nx === cur) break; }   // 停在最後一頁的開頭，新的會接在這一頁後面
                cur = nx;
            }
        } catch (e) { raw.err = String(e).slice(0, 120); return null; }
        steps.sort((a, b) => a.t - b.t);
        for (const c of cmps) if (!ev.cmps.some(x => x.id === c.id)) { const b = steps.filter(x => x.t <= c.t).pop() || ev.step; ev.cmps.push({ ...c, from: b && b.t <= c.t ? b.t : 0 }); }   // from：壓縮前最後一步的時間，看是不是閒置很久才壓縮
        ev.cmps = ev.cmps.sort((a, b) => a.t - b.t).slice(-10);
        const last = steps.pop(); if (last && (!ev.step || last.t >= ev.step.t)) ev.step = last;
        const cl = ev.cmps[ev.cmps.length - 1], at = t => new Date(t).toTimeString().slice(0, 8);   // 紀錄用：寫成看得懂的時間，才看得出最後一步是多久以前的
        Object.assign(raw, { desc: ev.desc, step: ev.step && { at: at(ev.step.t), used: ev.step.used }, cmp: cl && { at: at(cl.t), pre: cl.pre, trig: cl.trig } });
        save('ev:' + cid, ev);
        return ev.step ? ev : null;
    }
    /** 把每一步的用量併進伺服器的讀數。win 沒有就用上次的 */
    function withStep(cid, su, ev, win) {
        if (!ev || !ev.step) return su;
        const cmp = ev.cmps[ev.cmps.length - 1] || null;
        return { ...(su || { max: win, b: '', lim: 0, sid: ev.sid }), used: ev.step.used, st: ev.step.t, cmp, wait: !!cmp && cmp.t >= ev.step.t };
    }
    /** 事件裡的壓縮紀錄寫著壓縮當下的用量（pre_tokens），比「上次讀到的」準，直接拿來定門檻 */
    function noteCompacts(cid, ev, win) {
        const log = load('compactLog', []); let add = 0;
        for (const c of ev.cmps) if (c.pre > 0 && !log.some(e => e.cid === cid && e.b === c.id)) {
            add++; log.push({ cid, b: c.id, before: c.pre, beforeAt: c.from || c.t, afterAt: c.t, win, tools: 0, gap: !!c.from && c.t - c.from >= CFG.GAP_RECHECK_MS, src: '伺服器', grow: 0, manual: c.trig === 'manual', exact: true });
        }
        if (add) save('compactLog', log.slice(-CFG.COMPACT_LOG_MAX));
    }
    /**
     * v0.19.2：判斷伺服器這次的用量能不能信。壓縮只認 after_boundary（最近一次壓縮分界的 uuid）換了一個，不再用「少 30%」猜。
     * 2026-12-17 查證：壓縮過的 3 串都有這個欄位、且等於事件裡 compact_boundary 的 uuid；沒壓縮過的 3 串都沒有。
     * 沒有新的分界卻讀到 0 或大減＝讀數異常：2026-12-16 使用者中斷後工作重新啟動，第一次回覆之前讀到 0%；
     * 2026-12-10 也有 41.6% → 26.8% → 42%。小減照樣採用（系統會自己清掉舊的工具結果，不算壓縮）。
     * v0.25.2：有每一步的用量時，記號與時間都要對：壓縮的時間要在上次那一步之後、這一步之前，才算 compact。
     * 回傳 'ok'｜'compact'（壓縮過）｜'bad'（異常，不能用也不能存）｜'wait'（有壓縮記號、用量還沒降：慢半拍，等下一次）
     */
    function judgeUsage(cid, trunk, su, prev) {
        if (!(su.used > 0)) return 'bad'; // 系統提示與工具一定在，不可能是 0；換了分界也一樣
        // v0.18.1：上次那則使用者訊息已經不在這條線上＝使用者回頭編輯或換了分支，用量變少是因為對話變短
        const branched = !!(prev && prev.h && !trunk.some(m => m.uuid === prev.h));
        if (su.wait) return 'wait';   // 壓縮之後還沒走過任何一步，手上的是壓縮前的數字
        const last0 = trunk[trunk.length - 1], drop = !!prev && su.used < prev.used * CFG.SU_DROP;
        if (su.st) { if (drop && !branched && su.cmp && su.cmp.t > (prev.st || prev.t)) { localStorage.removeItem(LS + 'low:' + cid); return 'compact'; } }
        else if (prev && !branched && !drop && prev.b !== undefined && su.b && su.b !== prev.b) {
            // 分界換了、用量沒降：最多等到對話又走完一輪，還是沒降就照讀到的用（壓縮後剩很多，不到三成的差）
            const w = load('lag:' + cid, null);
            if (!w || w.b !== su.b || trunk.length < w.n) { save('lag:' + cid, { b: su.b, n: trunk.length }); return 'wait'; }
            if (!(trunk.length >= w.n + 2 && last0 && last0.sender === 'assistant')) return 'wait';
        }
        if (!prev || branched || su.used >= prev.used * CFG.SU_DROP) { localStorage.removeItem(LS + 'low:' + cid); return 'ok'; }
        if (!su.st && su.b && su.b !== prev.b) { localStorage.removeItem(LS + 'low:' + cid); return 'compact'; }
        // 不能永遠不信：對話又走完一輪（至少多兩則、最後是 Claude 的），還是一樣低就採用，但不算壓縮
        const low = load('low:' + cid, null), last = trunk[trunk.length - 1];
        if (!low || trunk.length < low.n) { save('low:' + cid, { n: trunk.length }); return 'bad'; }
        if (trunk.length >= low.n + 2 && last && last.sender === 'assistant') { localStorage.removeItem(LS + 'low:' + cid); return 'ok'; }
        return 'bad';
    }
    /** 伺服器用量可信時：記下這次的值；壓縮過就把壓縮前最後一次的值記進 compactLog。回傳這串最近一次壓縮 */
    function logServerCompaction(cid, trunk, su, est, k, prev, verdict) {
        const now = Date.now(), n = toolCallsSince(trunk, -1), lastHuman = trunk.filter(m => m.sender === 'human').pop();
        const log = load('compactLog', []);
        const exact = verdict === 'compact' && su.cmp && log.find(e => e.cid === cid && e.b === su.cmp.id);
        if (exact) { exact.after = su.used; save('compactLog', log); }
        else if (verdict === 'compact') {
            log.push({ cid, idx: trunk.length, b: su.b, before: prev.used, beforeAt: prev.t, after: su.used, afterAt: now, win: su.max,
                tools: Math.max(0, n - (prev.n || 0)), gap: now - prev.t >= CFG.GAP_RECHECK_MS, src: '伺服器',
                grow: prev.est >= 0 ? Math.round(Math.max(0, est - prev.est) * k) : undefined, // 讀到 before 之後又長了多少（估算）；before ＋ grow 是壓縮點的上限
                manual: trunk.slice(-6).some(m => m.sender === 'human' && textOf(m).trim().startsWith('/compact')) });
            save('compactLog', log.slice(-CFG.COMPACT_LOG_MAX));
        }
        // 分界換了、用量卻還沒降：伺服器的用量會慢半拍（實際壓縮 11 分鐘後還讀到 63.3 萬），先留著舊分界，
        // 等用量真的降下來才算壓縮；直接存新分界的話，之後那次下降會被當成異常。舊版存的沒有 b，直接補上
        const lag = verdict === 'ok' && prev && prev.b !== undefined && prev.b !== su.b && su.used >= prev.used * CFG.SU_DROP && (!prev.h || trunk.some(m => m.uuid === prev.h));
        const b = lag ? prev.b : su.b;
        save('su:' + cid, { used: su.used, t: now, st: su.st, n, est: Math.round(est), h: lastHuman ? lastHuman.uuid : '', b });
        for (let i = log.length - 1; i >= 0; i--) if (log[i].cid === cid) return log[i];
        return null;
    }
    // 讀數異常時在背景重讀：只讀用量那一支（約 4 KB），正常了才整個重算；同一則訊息最多 SU_RETRY_MAX 次
    let suTry = { key: '', n: 0, timer: null };
    function retryUsage(cid, leaf) {
        const key = cid + leaf;
        if (suTry.key !== key) { clearTimeout(suTry.timer); suTry = { key, n: 0, timer: null }; }
        if (suTry.timer || suTry.n >= CFG.SU_RETRY_MAX) return;
        suTry.n++;
        suTry.timer = setTimeout(async () => {
            suTry.timer = null;
            if (curCid() !== cid || !state.last || !state.last.doubt) return;
            const su = await serverUsage(cid), prev = load('su:' + cid, null);
            if (su && state.last.st) { if (suTry.key === key) scheduleRefresh(); return; }   // 有每一步的用量：整個重算才讀得到新的
            if (su && su.used > 0 && (!prev || su.used >= prev.used * CFG.SU_DROP || su.b && su.b !== prev.b)) scheduleRefresh();
            else if (suTry.key === key) retryUsage(cid, leaf);
        }, CFG.SU_RETRY_MS);
    }

    async function refresh() {
        const cm = location.pathname.match(CHAT_RE);
        if (!cm || !state.orgId) return;
        const cid = cm[1];
        const r = await origFetch('/api/organizations/' + state.orgId + '/chat_conversations/' + cid + '?tree=true&rendering_mode=messages&render_all_tools=true', { credentials: 'include' });
        if (!r.ok) { state.err = tr('對話樹 HTTP ') + r.status; LOG.put('tree', { http: r.status }); render(); return; }
        const trunk = trunkOf(await r.json());
        state.leaf = trunk.length ? trunk[trunk.length - 1].uuid : ''; // 額度重置後補送前，比對對話有沒有往下走
        const per = trunk.map(msgTokens);
        const estNow = per.reduce((a, b) => a + b, 0);

        // 這串所有的 /context（依序）
        const cals = [];
        let acc = 0;
        for (let i = 0; i < trunk.length; i++) {
            const txt = (trunk[i].content || []).filter(b => b.type === 'text').map(b => b.text || '').join('\n');
            if (txt.startsWith(CTX_HEAD)) {
                const p = parseContext(txt);
                if (p) cals.push({ ...p, idx: i, before: acc, k: acc > 0 ? p.messages / acc : CFG.DEFAULT_K, fixed: p.total - p.messages });
            }
            acc += per[i];
        }
        const calib = cals.length ? cals[cals.length - 1] : null;
        const lastCompact = logCompactions(cid, trunk, cals);
        const g = load('lastCalib', null);
        const kc = growthK(cals, g);
        // 借來的 k 不存：其他對話串只能拿到量出來的 k（沒有量過就不寫 k，讀的人用預設值）
        if (calib) save('lastCalib', kc.trusted ? { fixed: calib.fixed, k: kc.k, win: calib.win, at: Date.now() } : { ...(g || {}), fixed: calib.fixed, win: calib.win, at: Date.now() });
        const fixed = calib ? calib.fixed : (g ? g.fixed : CFG.DEFAULT_FIXED);
        const k = calib ? kc.k : (g && g.k ? g.k : CFG.DEFAULT_K);
        const winEst = calib ? calib.win : (g ? g.win : CFG.DEFAULT_WINDOW);
        // 有校正點：從最近一次 /context 的總量起算，只加之後新增的估算 × k（v0.5.0）。
        // 沒有壓縮過時跟舊算法（F ＋ k × 全部估算）代數上相同；壓縮過時舊算法會把壓縮前的訊息全算進去
        const Cest = calib ? calib.total + k * (estNow - calib.before) : fixed + k * estNow;
        const su0 = await serverUsage(cid);
        const evP = readSteps(cid, load('sid:' + cid, '')), ev = await Promise.race([evP, sleep(CFG.EV_WAIT_MS).then(() => 'late')]);
        if (ev === 'late') evP.then(v => { if (v && curCid() === cid) scheduleRefresh(); });
        const su = withStep(cid, su0, ev === 'late' ? null : ev, winEst);
        if (su && su.st) noteCompacts(cid, ev, su.max);
        // v0.19.2：讀數異常就用「上次正常值＋之後新增的估算」，不存、不記壓縮，在背景重讀；正常之前不做自動動作（runAutos）
        const prevSu = load('su:' + cid, null), verdict = su ? judgeUsage(cid, trunk, su, prevSu) : '', doubt = verdict === 'bad' || verdict === 'wait';
        const onTrunk = prevSu && prevSu.used > 0 && (!prevSu.h || trunk.some(m => m.uuid === prevSu.h));
        state.limit = su && su.lim ? { cid, at: su.lim / su.max } : state.limit && state.limit.cid === cid ? state.limit : null; // 這次沒讀到就沿用這一串上次的
        const C = !su ? Cest : !doubt ? su.used : onTrunk ? prevSu.used + k * Math.max(0, estNow - (prevSu.est >= 0 ? prevSu.est : estNow)) : Cest;
        const win = su ? su.max : winEst;
        const lastCompactAll = su && !doubt ? logServerCompaction(cid, trunk, su, estNow, k, prevSu, verdict) : su ? (state.last && state.last.cid === cid ? state.last.lastCompact : null) : lastCompact;

        const pct = C / win;
        // v0.4.0：要不要換串由 Claude 判斷（腳本不知道下一階段要做多少）；舊版用寫死的「下一階段 15 輪」≥ N*，約 42% 就亮，不準（使用者定案 2026-11-13）
        const sug = suggestOf(trunk);
        const switchWorth = !!sug;

        state.last = { cid, t: Date.now(), C: Math.round(C), pct, win, fixed: Math.round(fixed), k: +k.toFixed(3), estNow: Math.round(estNow), msgs: trunk.length,
            calib: calib ? { total: calib.total, messages: calib.messages, idx: calib.idx, ago: trunk.length - 1 - calib.idx } : null,
            compacted: kc.compacted, kSrc: calib ? kc.src : '', lastCompact: lastCompactAll, server: !!su, st: su && su.st || 0, verdict, doubt, Cest: Math.round(Cest),
            source: verdict === 'wait' ? '剛壓縮過，等下一次的用量' : doubt ? '估算（伺服器這次的數字異常）' : su && su.st ? '伺服器每一步的實際用量' : su ? '伺服器實際用量（每輪讀）' : calib ? '此對話串的 /context' : (g ? '其他對話串的校正' : '預設值'), switchWorth, suggest: sug ? sug.reason : '' };
        readOwner(cid, trunk, estNow);
        const ci = contInfo(trunk);
        state.last.autoN = autoCount(trunk);
        const lm = trunk[trunk.length - 1], lt = lm && Date.parse(lm.created_at || lm.updated_at || '');
        state.last.lastAt = isFinite(lt) ? lt : 0; // 最後一則的時間：超過 STALE_DAYS 天不自動（沒有時間欄位就當作新的）
        state.last.over = pct >= opts().thr;   // v0.16.0：到停止門檻 → 交接鈕「建議交接」
        state.last.lastSender = lm ? lm.sender : ''; state.last.lastStop = lm && lm.stop_reason || ''; // 重置後要不要接著做（maybeResume）
        state.last.continuing = !!ci || (trunk.length && trunk[trunk.length - 1].sender === 'human' && isAutoCont(textOf(trunk[trunk.length - 1])));
        state.err = null;
        state.trace = [];
        logCheck(cid, trunk, { prev: prevSu && { used: prevSu.used, b: prevSu.b }, verdict });
        warnIfNeeded(cid, pct);
        render();
        if (doubt) retryUsage(cid, state.leaf);
        runAutos(cid, trunk, calib, pct).catch(e => { state.err = 'auto: ' + e; trace('error:' + String(e).slice(0, 200)); render(); })
            .then(() => LOG.put('decide', { why: state.trace, err: state.err || undefined }));
    }
    // 自動動作的入口（v0.9.0）：先過總閘、再搶鎖，才進原本的續做／交接／自動 /context
    async function runAutos(cid, trunk, calib, pct) {
        const g = gate();
        if (g) trace('gate:' + g);
        if (g === 'old') { if (load('pend:' + cid, null)) { localStorage.removeItem(LS + 'pend:' + cid); render(); } return; } // 舊串的待補送直接丟掉：只是打開來看，重置後不該在這裡補送
        if (g === 'notitle') { setTimeout(scheduleRefresh, 1000); return; }
        if (g) {
            // 暫停中、超過 14 天：〔交接就緒〕不自動開新串，但交接鈕照樣亮「可以交接了」，使用者要換可以自己按（v0.10.1）
            const last = trunk[trunk.length - 1], t = last && last.sender === 'assistant' ? textOf(last) : '', rm = readyIn(t);
            if (rm) { const pr = parseReady(t, rm); if (pr.text && state.handoffText !== pr.text) { state.handoffText = pr.text; state.handoffSet = pr.set; render(); } }
            return;
        }
        if (state.last && state.last.doubt) { trace('doubt'); return; } // v0.19.2：用量可疑時不自動續做、交接、送 /context；重讀到正常值會再進來
        // v0.18.0：別的瀏覽器負責這串 → 等它；時間到會重讀對話，還停在原地才接手
        const w = ownerWait(cid);
        if (w) {
            trace('owner:' + state.own.br + (state.own.paused ? ':paused' : ''));
            markSeen(cid, trunk[trunk.length - 1]);
            clearTimeout(takeTimer);
            if (w !== Infinity) takeTimer = setTimeout(scheduleRefresh, w + 500);
            return;
        }
        if (!(await autoLock(cid)) || curCid() !== cid) { trace(curCid() !== cid ? 'left' : 'lock'); return; }
        // v0.12.0：讀得到伺服器實際用量就不用自動送 /context 校正
        if (!autoFlow(cid, trunk, calib) && !(state.last && state.last.server)) maybeAutoContext(cid, trunk, pct, calib);
    }

    // ── 2b. 途中回報（v0.25.2，使用者定案 2026-12-30）──
    // Claude 看不到自己的用量，一輪做很久時中間沒有任何數字，會一路做到被壓縮。工作途中送的訊息在下一次工具呼叫的空檔就會送達，
    // 所以由工具量：比上次告訴 Claude 的多 LIVE_STEP、或剛越過停止門檻，就送一則。told:<cid>＝上次告訴它的（任何帶標記的訊息都算，見 noteSend）。
    let liveBusy = false;
    // v0.25.4：離停止門檻還剩多少、一次動作最多多少。用使用者選的門檻（opts().thr），不寫死 50%；剩不到 ONE_MIN 回空字串，由呼叫端請它收尾
    function roomText(L, thr) {
        const left = Math.floor(thr * L.win - L.C), w = n => man(Math.floor(n / 1000) * 1000);
        return left < CFG.ONE_MIN ? '' : tr('離停止門檻還剩 {a}，一次動作最多 {b}。', { a: w(left), b: w(Math.min(CFG.ONE_MAX, Math.max(CFG.ONE_MIN, left / CFG.ONE_DIV))) });
    }
    async function liveTick() {
        const cid = curCid(), L = state.last;
        if (liveBusy || !cid || !L || L.cid !== cid || state.live !== 'running') return;
        liveBusy = true;
        try {
            const ev = await readSteps(cid, load('sid:' + cid, ''));
            if (!ev || (ev.step && ev.step.t === L.st)) LOG.put('live', { why: ev ? 'same' : 'noread', steps: state.evRaw });   // Claude 在工作、卻一直是同一步：讀不到新的
            if (!ev || curCid() !== cid || state.last !== L) return;
            const now = withStep(cid, null, ev, L.win);
            noteCompacts(cid, ev, L.win);
            if (now.wait) return;                                              // 剛壓縮、還沒有下一步：數字是舊的
            if (now.st === L.st) return;
            if (L.doubt) { scheduleRefresh(); return; }                        // 讀數可疑的由 refresh 重新判斷
            L.C = now.used; L.pct = now.used / L.win; L.st = now.st; L.server = true; L.source = '伺服器每一步的實際用量'; L.over = L.pct >= opts().thr;
            render();
            let told = load('told:' + cid, null);
            if (told == null || L.pct < told - CFG.LIVE_STEP) { told = L.pct; save('told:' + cid, told); }   // 還沒有起點、或壓縮過：從現在起算
            const thr = opts().thr, over = L.pct >= thr && told < thr;
            const why = gate() || (ownerWait(cid) > 0 ? 'owner' : '') || (L.pct - told < CFG.LIVE_STEP - 1e-9 && !over ? 'small' : '');
            LOG.put('live', { told, thr, why, wait: now.wait }, { used: L.C, pct: +L.pct.toFixed(4) });
            if (why) return;
            const ed = document.querySelector(SEL.input);
            if (!ed || ed.innerText.trim()) return;                            // 使用者在打字：不動，他送出時會帶標記
            if (!(await autoLock(cid)) || curCid() !== cid) return;
            await listTick(); if (state.live !== 'running') return;            // 剛好做完了：由 refresh 那邊接手，不多送一則
            await fillSend(autoPre() + tr('目前用量（{why}）。', { why: tr('途中回報，停止門檻 {t}%', { t: Math.round(thr * 100) }) }) + (L.pct >= thr
                ? tr('已經到停止門檻：把手上這一小步收好、存好進度就結束這一輪，不要再開始新的。')
                : roomText(L, thr) ? roomText(L, thr) + tr('只是回報，不是停，也不用回覆：接著做手上的事。這一輪如果剛好做完了，把剛才的最後一行原樣再寫一次。')
                : tr('快到停止門檻，剩不到 {a}：把手上這一小步收好、存好進度就結束這一輪，不要再開始新的。還有工作沒做完，就在最後一行寫〔建議交接〕。', { a: man(CFG.ONE_MIN) })) + '\n' + tagText(), tr('途中回報用量'));
        } catch (e) { state.err = 'live: ' + e; LOG.put('error', { at: 'live', e: String(e).slice(0, 200) }); } finally { liveBusy = false; }
    }
    setInterval(liveTick, CFG.LIVE_MS);
    PAGE.__ccmLive = liveTick; // 測試用

    // ── 3. 提醒：黃燈（WARN_PCT）起每 +10% 一次；換串划算時標示 ──
    function warnIfNeeded(cid, pct) {
        if (pct < CFG.WARN_PCT) return;
        const level = Math.floor((pct - CFG.WARN_PCT) / CFG.WARN_STEP + 1e-9);
        const key = 'warned:' + cid;
        if (load(key, -1) >= level) return;
        save(key, level);
        state.flash = Date.now();
    }

    /** a 之後、b 之前（不含）Claude 的工具呼叫次數（v0.11.0） */
    function toolCallsBetween(trunk, a, b) {
        let n = 0;
        for (let i = Math.max(0, a + 1); i < Math.min(b, trunk.length); i++) {
            const m = trunk[i];
            if (m.sender && m.sender !== 'assistant') continue;
            (m.content || []).forEach(x => { if (x && x.type === 'tool_use') n++; });
        }
        return n;
    }
    /** a 之後、b 之前有沒有「額度中斷再繼續」或「兩則訊息間隔 ≥ GAP_RECHECK_MS」（v0.11.0） */
    function gapBetween(trunk, a, b) {
        for (let i = Math.max(1, a + 1); i < Math.min(b, trunk.length); i++) {
            const m = trunk[i];
            if (m.sender === 'human' && isAutoReset(textOf(m))) return true;
            const t = Date.parse(m.created_at || ''), t0 = Date.parse(trunk[i - 1].created_at || '');
            if (isFinite(t) && isFinite(t0) && t - t0 >= CFG.GAP_RECHECK_MS) return true;
        }
        return false;
    }
    /** 第 idx 則之後 Claude 的工具呼叫次數（v0.8.0：估算漏算截圖、工具輸出，靠活動量定期校正） */
    function toolCallsSince(trunk, idx) {
        let n = 0;
        for (let i = Math.max(0, idx + 1); i < trunk.length; i++) {
            const m = trunk[i];
            if (m.sender && m.sender !== 'assistant') continue;
            (m.content || []).forEach(b => { if (b && b.type === 'tool_use') n++; });
        }
        return n;
    }

    // ── 4. 自動 /context：同一輪只送一次（取代舊的「每串 3 次、間隔 15 分鐘」，使用者定案 2026-11-13）──
    async function maybeAutoContext(cid, trunk, pct, calib) {
        if (!CFG.AUTO_CTX || state.autoPending || state.pendCont) return;
        const nMsgs = trunk.length, lastU = trunk.length ? trunk[trunk.length - 1].uuid : '';
        if (load('autoctx:' + cid, '') === lastU) return;
        const need = (!calib && nMsgs >= CFG.AUTO_FIRST_MIN_MSGS)
            || (calib && pct - calib.total / calib.win >= CFG.AUTO_RECHECK_STEP)
            || (calib && toolCallsSince(trunk, calib.idx) >= CFG.AUTO_RECHECK_TOOLS)
            || (calib && gapBetween(trunk, calib.idx, trunk.length));
        if (!need) return;
        const ed = document.querySelector(SEL.input);
        if (!ed || ed.innerText.trim()) return; // 使用者有沒送出的字就不動，下一輪再說
        const idx = calib ? calib.idx : -1;
        // v0.3.1：一般自動校正也要補送（使用者回報 2026-11-13：只送 /context、沒把結果交給 Claude）
        if (await sendContext(tr('自動 /context'))) { save('autoctx:' + cid, lastU); state.pendManual = { cid, idx, t: Date.now(), why: tr('自動校正') }; }
    }
    // 把一段文字填進輸入框並送出（/context、〔自動〕訊息共用）；輸入框有字時不送。成功回 true
    // v0.7.0：額度用完時不送、記成「待補送」（每串只留最後一則），額度重置後由 retryPending 補送；extra＝補送成功後要補做的事
    async function fillSend(text, who, extra, retry) {
        const t0 = Date.now(), before = state.err, ok = await fillSend0(text, who, extra, retry);
        LOG.put('send', { who, line: text.split('\n')[0].slice(0, LOG_CFG.LINE), len: text.length, ok, retry: retry || undefined, err: !ok && state.err !== before ? state.err : undefined, pend: !!load('pend:' + curCid(), null), dom: domNow() }, { ms: Date.now() - t0 });
        return ok;
    }
    async function fillSend0(text, who, extra, retry) {
        const C = TOOLS.cooldown, cid = curCid();
        if (C && cid && !retry && C.blocked()) { queuePend(cid, text, who, extra, tr('送出前就擋住')); return false; }
        const ed = document.querySelector(SEL.input);
        if (!ed || ed.innerText.trim() || state.autoPending) return false;
        state.autoPending = true; render();
        const norm = s => s.replace(/\s+/g, '');
        try {
            ed.focus();
            const dt = new DataTransfer(); dt.setData('text/plain', text);
            ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
            await sleep(300);
            if (norm(ed.innerText) !== norm(text)) { clearEd(ed); document.execCommand('insertText', false, text); }
            await sleep(300);
            if (norm(ed.innerText) !== norm(text)) { state.err = who + tr('：填入失敗'); return false; }
            const btn = document.querySelector(SEL.send);
            if (!btn) { state.err = who + tr('：找不到送出鈕'); return false; }
            passSend = true; try { btn.click(); } finally { passSend = false; }
            await sleep(1500);
            if (ed.innerText.trim()) {
                // 送不出去：額度用完時 claude.ai 會把字留在輸入框（推測，待實機確認）→ 清掉、記成待補送
                if (C && cid && (C.blocked() || (await C.canSend()) === false)) { clearEd(ed); queuePend(cid, text, who, extra, tr('送出後沒清空')); C.markBlocked(); return false; }
                state.err = who + tr('：送出後輸入框沒清空'); return false;
            }
            if (C && cid) setTimeout(() => { if (C.blocked()) { state.blockedNote = { cid, t: Date.now(), who }; render(); } }, 1500); // 送出了但接著被擋：不補送（會重複），面板提示；不等，免得拖慢後面的流程
            return true;
        } finally { state.autoPending = false; render(); }
    }
    // ── 4e. 額度重置後補送（v0.7.0）──
    // 只補腳本自己送的訊息（〔自動〕、/context、交接請求）；使用者自己打的字被擋時留在輸入框，不動。
    // 補送前一定確認：額度真的回來了、對話還停在記下來那一則（中間沒有人送過東西）、輸入框是空的。只補一次，再被擋就重新排。
    function queuePend(cid, text, who, extra, why) {
        save('pend:' + cid, { text, who, extra: extra || null, after: state.leaf || '', t: Date.now(), why, next: 0 });
        console.log(tr('[ClaudeChatTools] 額度用完，記成待補送：'), who, why);
        render();
    }
    async function retryPending(force) {
        const cid = curCid(); if (!cid || state.autoPending || state.retrying) return;
        const pd = load('pend:' + cid, null); if (!pd) return;
        if (!opts().autoResend) return;
        if (!state.last || state.last.cid !== cid || gate() || otherHolds(cid) || otherBrowser(cid)) return; // v0.9.0：暫停、舊對話、超過 14 天、別的分頁在處理 → 不補送（待補送留著，恢復後再送；舊串的由 runAutos 丟掉）
        const now = Date.now(), C = TOOLS.cooldown;
        const reset = C ? C.resetAt() : 0;
        if (!force && reset && now < reset * 1000 + CFG.RESEND_AFTER_RESET_MS) return;
        if (!force && pd.next && now < pd.next) return;
        state.retrying = true;
        try {
            if (!(await autoLock(cid))) return;
            const ok = C ? await C.canSend() : null;
            if (ok === false || (ok === null && C && C.blocked())) { pd.next = now + CFG.RESEND_RETRY_MS; save('pend:' + cid, pd); render(); return; }
            await refresh();
            if (pd.after && state.leaf && state.leaf !== pd.after) {
                localStorage.removeItem(LS + 'pend:' + cid);
                state.resendLog = { t: now, msg: tr('對話已經往下走，不補送：') + pd.text.split('\n')[0] }; render(); return;
            }
            const ed = document.querySelector(SEL.input);
            if (!ed || ed.innerText.trim()) { pd.next = now + 30000; save('pend:' + cid, pd); return; } // 使用者在打字：等一下再看
            const sent = await fillSend(pd.text, pd.who + tr('（補送）'), pd.extra, true);
            const cur = load('pend:' + cid, null);
            if (sent) { if (cur && cur.t === pd.t) localStorage.removeItem(LS + 'pend:' + cid); }
            else if (cur && cur.t === pd.t) { cur.next = Date.now() + 30000; save('pend:' + cid, cur); } // 別的自動送出正在進行等原因沒送成：留著，等一下再試（送出時又被擋會由 fillSend 重記一筆）
            if (sent) {
                if (pd.extra && pd.extra.await) setAwait(cid, pd.extra.await, pd.extra.again);
                if (pd.text === '/context') state.pendManual = { cid, idx: state.last && state.last.calib ? state.last.calib.idx : -1, t: Date.now(), why: tr('額度重置後補送') };
            }
            state.resendLog = { t: now, msg: (sent ? tr('已補送：') : tr('補送失敗：')) + pd.text.split('\n')[0] };
            render();
        } finally { state.retrying = false; }
    }
    setInterval(() => { retryPending(false).then(() => maybeResume()).catch(e => { state.err = 'resend: ' + e; }); }, CFG.RESEND_POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) retryPending(false).then(() => maybeResume()).catch(() => {}); });

    // ── 4f. 額度重置後自動接著做（v0.9.0，使用者定案 2026-12-02）──
    // 額度用完時對話停在半路，重置後要自己接下去，使用者常不在。條件全部成立才送，同一次重置每串只送一次：
    //   ・重置時間＋RESEND_AFTER_RESET_MS 過了，用量端點也確認恢復（canSend）
    //   ・過總閘（暫停、(old)、超過 14 天都不送）、這串沒有被別的分頁鎖住
    //   ・腳本自己沒有待補送的訊息（有的話交給 retryPending 補送那一則，不另外送）
    //   ・對話在重置之後沒有新訊息（最後一則的時間早於重置時間；有人在重置後送過就不插手）
    //   ・輸入框有字：字 INPUT_STABLE_MS 沒變才當作寫好、照使用者自己按送出那樣送出（會附用量標記）；字還在改就等
    //   ・輸入框是空的：最後一則是使用者的訊息（還沒得到回覆），或 Claude 的回覆不是正常結束（stop_reason 有值、不是 end_turn／stop_sequence），才送「繼續」。
    //     上一輪正常做完的對話不送：Claude 收到沒頭沒尾的「繼續」可能自己找事做（使用者同意這條）。
    //   推測待實機確認：被額度切斷的回覆在對話樹裡長什麼樣（stop_reason 的值、或根本沒存下來）；沒有 stop_reason 時只認「使用者的訊息沒得到回覆」。
    const NORMAL_STOP = ['end_turn', 'stop_sequence'];
    async function maybeResume() {
        const cid = curCid(), C = TOOLS.cooldown;
        if (!cid || !C || state.autoPending || state.retrying || state.resuming) return;
        const reset = C.resetAt(), now = Date.now();
        if (!reset || now < reset * 1000 + CFG.RESEND_AFTER_RESET_MS) return;
        if (load('resumed:' + cid, 0) === reset || load('pend:' + cid, null)) return;
        const L = state.last;
        if (!L || L.cid !== cid || gate() || otherHolds(cid) || otherBrowser(cid)) return;
        if (L.lastAt && L.lastAt > reset * 1000) return;
        const ed = document.querySelector(SEL.input); if (!ed) return;
        const typed = ed.innerText.trim();
        if (typed && now - (state.inputAt || now) < CFG.INPUT_STABLE_MS) return;
        const cutMark = load('cut:' + cid, 0); // v0.10.2：送出後被額度擋住（被擋的那則常不會成為對話樹的最後一則，2026-12-02 實機）
        const cut = (cutMark && cutMark < reset * 1000) || L.lastSender === 'human' || (L.lastSender === 'assistant' && L.lastStop && !NORMAL_STOP.includes(L.lastStop));
        if (!typed && !cut) { save('resumed:' + cid, reset); return; } // 上一輪正常做完：這次重置不用接
        state.resuming = true;
        try {
            const ok = await C.canSend();
            if (ok === false || (ok === null && C.blocked())) return;   // 還沒恢復：下一次輪詢再看
            if (!(await autoLock(cid)) || curCid() !== cid) return;
            if (typed) {
                // 照使用者自己按送出那樣：點送出鈕，經過用量標記的攔截（加標記後再送）
                const btn = document.querySelector(SEL.send); if (!btn) { state.err = tr('重置後送出：找不到送出鈕'); render(); return; }
                btn.click();
                await sleep(1500);
                if (ed.innerText.trim()) { state.err = tr('重置後送出：輸入框沒清空'); render(); return; }
                state.resendLog = { t: now, msg: tr('額度重置後送出輸入框的字：') + typed.split('\n')[0] };
            } else {
                if (!(await fillSend(autoPre() + tr('額度已重置，繼續。') + '\n' + tagText(), tr('重置後繼續')))) return;
                state.resendLog = { t: now, msg: tr('額度重置後已送「繼續」') };
            }
            save('resumed:' + cid, reset); localStorage.removeItem(LS + 'cut:' + cid);
            render();
        } finally { state.resuming = false; }
    }
    PAGE.__ccmResume = maybeResume; // 測試用

    // ── 4g. 手動強制換串（v0.9.0，使用者定案 2026-12-02）：腳本沒認到〔交接就緒〕時的退路 ──
    // 使用者自己複製開場白，按面板的〔強制換串〕：讀剪貼簿，照交接流程（確認框 → 舊串改名 (old) → 開新串 → 貼上送出 → 新串改名）。
    // 讀剪貼簿要在使用者點擊的當下（瀏覽器規定；Chrome 第一次會問權限，Firefox 每次跳「貼上」小鈕要再點一下）。
    // v0.3.0 拿掉剪貼簿是因為自動交接沒有人點、讀不到；這裡是使用者親手按的，所以可以用。不經總閘：暫停時也能用。
    async function forceHandover() {
        let t = '';
        try { t = await navigator.clipboard.readText(); }
        catch (e) { state.forceMsg = tr('讀不到剪貼簿：') + (e && e.message || e); renderPanel(); return; }
        t = (t || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
        if (!t) { state.forceMsg = tr('剪貼簿是空的：先複製開場白再按'); renderPanel(); return; }
        if (!TOOLS.handover) { state.forceMsg = tr('交接模組沒有載入'); renderPanel(); return; }
        state.forceMsg = ''; closePanel();
        TOOLS.handover.run(t, {}); // 不是 auto：會先跳確認框，顯示開場白前兩行與新舊名稱
    }
    PAGE.__ccmForce = forceHandover; // 測試用
    PAGE.__ccmRetry = retryPending; // 測試用
    function clearEd(ed) { const s = getSelection(); s.selectAllChildren(ed); document.execCommand('delete', false); }
    async function sendContext(who) {
        const ok = await fillSend('/context', who);
        if (ok) state.calibWait = { idx: state.last && state.last.calib ? state.last.calib.idx : -1, t: Date.now() };
        return ok;
    }
    const sleep = ms => new Promise(r => setTimeout(r, ms));

    // ── 4b. 自動續做（交接檔「已定案・自動續做」；mockup 1–5、9 區）──
    // Claude 一批做完，回覆最後一行寫〔續做〕；腳本讀對話樹判斷用量，以使用者身分送〔自動〕繼續／停。
    // 只是看用量，不是新的授權：Claude 只在使用者已同意的分批計畫裡寫〔續做〕。
    const CONT_RE = /^〔續做〕下一批：(.+?)；預估\s*([\d.]+)\s*萬；剩\s*(\d+)\s*批/;
    const READY_RE = /^〔交接就緒〕開場白\s*(\d+)\s*字\s*$/m;
    const SUG_RE = /^〔建議交接〕(.*)$/;
    const MEASURE_RE = /^〔量用量〕/;   // v0.5.0：Claude 要準確用量時寫這行；v0.21.0 起讀得到伺服器用量就直接回〔自動〕目前用量，讀不到才送 /context 再補送〔自動〕已校正用量
    const SET_RE = /^〔新串設定〕\s*(\S.*?)\s*$/m;   // v0.23.0：指定新對話串的名稱、模型、強度，每項都可以省略；寫在〔交接就緒〕同一則
    const AUTO_PREFIX = '〔自動〕';
    // v0.17.0 英文格式。兩種語言永遠都認得，只有腳本送出去的文字跟著介面語言；改這裡要連 rules/ 的兩份一起改（tests/test_i18n.js 會比對）
    const CONT_RE_EN = /^\[Continue\] Next batch: (.+?); estimate\s*([\d.]+)\s*k; (\d+) batch(?:es)? left/i;
    const READY_RE_EN = /^\[Handoff ready\] Opening message:\s*(\d+) characters?\s*$/mi;
    const SUG_RE_EN = /^\[Suggest handoff\]\s*(.*)$/i;
    const MEASURE_RE_EN = /^\[Measure usage\]/i;
    const SET_RE_EN = /^\[New chat\]\s*(\S.*?)\s*$/mi;
    const AUTO_PREFIX_EN = '[Auto] ';
    const autoPre = () => (TOOLS.lang() === 'en' ? AUTO_PREFIX_EN : AUTO_PREFIX);
    const isAuto = t => { const x = t.trim(); return x.startsWith(AUTO_PREFIX) || x.startsWith(AUTO_PREFIX_EN); };
    const isAutoCont = t => { const x = t.trim(); return x.startsWith(AUTO_PREFIX + '繼續') || x.startsWith(AUTO_PREFIX_EN + 'Continue'); };
    const isAutoReset = t => { const x = t.trim(); return x.startsWith(AUTO_PREFIX + '額度已重置') || x.startsWith(AUTO_PREFIX_EN + 'Usage limit has reset'); };
    // 〔新串設定〕名稱：A；模型：B；強度：C → { name, model, effort }。值裡有分號時接回前一項；程式碼區塊裡的不算（那是開場白的內容）
    function parseSet(txt) {
        const out = {}, t = txt.replace(/```[\s\S]*?```/g, ''), m = t.match(SET_RE) || t.match(SET_RE_EN);
        if (!m) return out;
        const KEY = { 名稱: 'name', 模型: 'model', 強度: 'effort', name: 'name', model: 'model', effort: 'effort' };
        let cur = '';
        for (const seg of m[1].split(/(?=[；;])/)) {
            const k = seg.match(/^[；;]?\s*(名稱|模型|強度|name|model|effort)\s*[：:]\s*(.*)$/i);
            if (k) { cur = KEY[k[1].toLowerCase()]; out[cur] = k[2]; } else if (cur) out[cur] += seg;
        }
        for (const k in out) { out[k] = out[k].trim(); if (!out[k]) delete out[k]; }
        return out;
    }
    PAGE.__ccmParseSet = parseSet; // 測試用
    const readyIn = t => t.match(READY_RE) || t.match(READY_RE_EN);
    const measureIn = l => MEASURE_RE.test(l) || MEASURE_RE_EN.test(l);
    const contIn = l => { // 一行 → { name, est（token）, left }；中文的預估單位是萬，英文是 k
        const z = l.match(CONT_RE), m = z || l.match(CONT_RE_EN);
        return m ? { name: m[1], est: parseFloat(m[2]) * (z ? 1e4 : 1e3), left: +m[3] } : null;
    };
    const OPT_DEF = { thr: CFG.THR_DEF, onStop: 'handoff', autoHandoff: false, autoAllow: false, autoResend: true, showTime: true, lang: 'auto' };
    const THR_OPTS = [0.50, 0.55, 0.60, 0.65];   // v0.25.4：50～65%（使用者定 2026-12-30）；舊的 40%、45% 改用預設。選多少就用多少，不自動調低（使用者定；以前的壓縮點可能受舊版工具的缺陷影響，要能自己試）
    // 存的值不在選項裡（舊版的 40%、45%、70～85%）就用預設
    const opts = () => {
        const o = Object.assign({}, OPT_DEF, load('opt', {})); if (!THR_OPTS.includes(o.thr)) o.thr = OPT_DEF.thr;
        return o;
    };
    function setLang(v) { setOpt('lang', v); updateMenu(); }
    const setOpt = (k, v) => { const o = load('opt', {}); o[k] = v; save('opt', o); syncStamp(k); render(); };

    // ── 4z. 設定跨瀏覽器同步（v0.19.0，使用者定案 2026-12-16）──
    // 存在使用者自己的 GitHub 私人 repo 的一個 JSON 檔；沒設定就完全不連線。寫法照 Prompt Popout。
    // 逐項記修改時間（ccm:optAt）、逐項合併，同一項以後改的為準；時間相同以遠端為準，所有瀏覽器才會看齊。
    // 只有使用者親手改的那一項才更新時間，自動動作只讀不寫，所以舊值不會蓋掉別處剛改的。
    // 不同步：權杖、自動允許授權（安全性，各瀏覽器自己開）、每串的進度與鎖、壓縮紀錄。
    const SYNC = { FILE: 'claude-chat-tools.json', FORMAT: 'claude-chat-tools-sync', VERSION: 1, API: 'https://api.github.com',
        PUSH_MS: 500,          // 停手多久後上傳（ms）：連按好幾下只傳一次
        MIN_PULL_MS: 5000,     // 切回分頁時，離上次成功不到這麼久就不再抓（ms）
        POLL_MS: 30000,        // 定時抓的間隔（ms），每個瀏覽器只由一個分頁做
        LEASE_MS: 75000,       // 負責定時抓的分頁多久沒動就換人（ms）；背景分頁的計時器最慢約一分鐘一次，要比它長
        RETRY_MS: 30000,       // 連不上時多久後再試（ms）
        TIMEOUT_MS: 20000,     // 單一請求逾時（ms）
        FRESH_WAIT_MS: 6000,   // 自動動作前最多等多久（ms）；抓不到就用本機現有的設定，不擋住自動流程
        TRIES: 5, CONFLICT_MS: 400 };
    const SYNC_TRANSIENT = ['network', 'timeout', 'server', 'rate', 'conflict']; // 等一下可能自己會好的錯誤
    const isBool = v => typeof v === 'boolean';
    const SYNC_OK = { thr: v => THR_OPTS.includes(v), onStop: v => ['draft', 'archive', 'handoff'].includes(v), autoHandoff: isBool, showTime: isBool, lang: v => ['auto', 'zh', 'en'].includes(v), paused: isBool };
    // 每個 Project 的開場白（v0.23.0）：同步時一個 Project 一項，兩個瀏覽器各改不同的 Project 才不會互相蓋掉
    const OPEN_KEY = /^open:[\w-]{1,64}$/, OPEN_MAX = 20000;
    const syncOk = k => SYNC_OK[k] || (OPEN_KEY.test(k) ? v => typeof v === 'string' && v.length <= OPEN_MAX : null);
    const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function' && typeof GM_xmlhttpRequest === 'function';
    // 權杖存 GM 儲存：localStorage 網頁讀得到。不上傳、不寫進 log
    const syncCfg = () => { const c = hasGM ? GM_getValue('sync', null) : null; return c && c.repo && c.token ? c : null; };
    const syncStat = () => (hasGM && GM_getValue('syncStatus', null)) || {};
    const sameCfg = (a, b) => !!a && !!b && a.repo === b.repo && a.token === b.token;
    const syncErr = (code, wait) => Object.assign(new Error(code), { code, wait });
    function syncStamp(k) {
        if (!syncOk(k)) return;
        const at = load('optAt', {}); at[k] = Math.max(Date.now(), (at[k] || 0) + 1); save('optAt', at);
        if (!syncCfg()) return;
        clearTimeout(syncT.push); syncT.push = setTimeout(syncNow, SYNC.PUSH_MS);
    }
    const syncT = { push: 0, retry: 0 };
    function syncLocal() {
        const o = Object.assign({}, OPT_DEF, load('opt', {})), at = load('optAt', {}), out = {};
        o.paused = isPaused();
        for (const k in SYNC_OK) if (SYNC_OK[k](o[k])) out[k] = { v: o[k], at: at[k] || 0 };
        const op = load('opening', {});
        for (const id in op) if (syncOk('open:' + id) && syncOk('open:' + id)(op[id])) out['open:' + id] = { v: op[id], at: at['open:' + id] || 0 };
        return out;
    }
    // 純函式：遠端在前、保留看不懂的欄位與值（較新版寫的），新舊版本並存才不會互相洗掉
    function syncMerge(local, remote) {
        const out = Object.assign({}, remote);
        for (const k in local) { const R = remote[k]; if (!R || !Number.isFinite(R.at) || local[k].at > R.at) out[k] = local[k]; }
        return out;
    }
    function syncApply(items) {
        const o = load('opt', {}), at = load('optAt', {}), op = load('opening', {}), was = isPaused(); let optCh = false, opCh = false;
        for (const k in items) {
            const x = items[k]; if (!x || !Number.isFinite(x.at) || !syncOk(k) || !syncOk(k)(x.v)) continue;
            if (k === 'paused') { if (x.v !== was) save('paused', x.v); }
            else if (OPEN_KEY.test(k)) { if ((op[k.slice(5)] || '') !== x.v) { op[k.slice(5)] = x.v; opCh = true; } }
            else if (Object.assign({}, OPT_DEF, o)[k] !== x.v) { o[k] = x.v; optCh = true; }
            at[k] = x.at;
        }
        if (JSON.stringify(at) !== JSON.stringify(load('optAt', {}))) save('optAt', at);
        if (opCh) { save('opening', op); renderPanel(); }
        if (optCh) { save('opt', o); if (state.last) state.last.over = state.last.pct >= opts().thr; updateMenu(); render(); }
        if (isPaused() !== was) onPausedChange();
    }
    // 一律走 GM_xmlhttpRequest：claude.ai 的 CSP 會擋網頁自己的 fetch
    function ghReq(cfg, method, path, body) {
        return new Promise((res, rej) => GM_xmlhttpRequest({
            method, url: SYNC.API + path + (method === 'GET' ? '?t=' + Date.now() : ''), // GET 允許快取 60 秒，網址每次不同才拿得到新的
            headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
            data: body ? JSON.stringify(body) : undefined, anonymous: true, timeout: SYNC.TIMEOUT_MS,
            onload: res, onerror: () => rej(syncErr('network')), ontimeout: () => rej(syncErr('timeout')), onabort: () => rej(syncErr('network')),
        }));
    }
    function ghErr(r) {
        const s = r.status, h = r.responseHeaders || '', ra = h.match(/retry-after:\s*(\d+)/i), rs = h.match(/x-ratelimit-reset:\s*(\d+)/i);
        if (s === 401) return syncErr('auth');
        if (s === 429 || (s === 403 && (ra || /x-ratelimit-remaining:\s*0\b/i.test(h)))) return syncErr('rate', ra ? ra[1] * 1000 : rs ? rs[1] * 1000 - Date.now() : 0); // 照 GitHub 回的時間等
        return syncErr(s === 403 ? 'forbidden' : s === 404 ? 'noRepo' : s >= 500 ? 'server' : 'http');
    }
    async function ghCheck(cfg) {
        const r = await ghReq(cfg, 'GET', '/repos/' + cfg.repo);
        if (r.status !== 200) throw ghErr(r);
        if (JSON.parse(r.responseText).private !== true) throw syncErr('publicRepo');
    }
    const ghFile = cfg => '/repos/' + cfg.repo + '/contents/' + SYNC.FILE;
    async function ghGet(cfg) {
        const r = await ghReq(cfg, 'GET', ghFile(cfg));
        if (r.status === 404) { await ghCheck(cfg); return { sha: null, doc: { items: {} } }; } // 分辨「檔案還沒建」與「repo 不存在或權杖看不到」
        if (r.status !== 200) throw ghErr(r);
        let j, doc;
        try { j = JSON.parse(r.responseText); doc = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\s/g, '')), c => c.charCodeAt(0)))); } catch (e) { throw syncErr('badFile'); }
        if (!doc || doc.format !== SYNC.FORMAT || !doc.items || typeof doc.items !== 'object') throw syncErr('badFile'); // 看不懂的檔案不覆寫
        if (!(doc.version <= SYNC.VERSION)) throw syncErr('newerFile');
        return { sha: j.sha, doc };
    }
    async function ghPut(cfg, doc, sha) { // true＝寫入成功；false＝別的瀏覽器先寫了，要重抓合併
        const bytes = new TextEncoder().encode(JSON.stringify(doc, null, 1));
        const r = await ghReq(cfg, 'PUT', ghFile(cfg), Object.assign({ message: 'Claude Chat Tools sync', content: btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')) }, sha ? { sha } : {}));
        if (r.status === 200 || r.status === 201) return true;
        if (r.status === 409 || (r.status === 422 && /sha/i.test(r.responseText || ''))) return false;
        throw ghErr(r);
    }
    async function syncRound(cfg, connecting) {
        for (let i = 0; i < SYNC.TRIES; i++) {
            if (i) await new Promise(z => setTimeout(z, SYNC.CONFLICT_MS * i));
            const R = await ghGet(cfg);
            if (!connecting && !sameCfg(cfg, syncCfg())) return; // 等網路時使用者按了停止同步
            // 讀本機、合併、寫回之間不可有 await：使用者剛改的才不會被舊資料蓋掉
            const items = syncMerge(syncLocal(), R.doc.items);
            syncApply(items);
            if (R.sha && JSON.stringify(items) === JSON.stringify(R.doc.items)) return;
            if (await ghPut(cfg, Object.assign({}, R.doc, { format: SYNC.FORMAT, version: SYNC.VERSION, items }), R.sha)) return;
        }
        throw syncErr('conflict');
    }
    let syncRun = null, syncAgain = false;
    function syncSave(code, until) { const st = syncStat(); GM_setValue('syncStatus', code ? { okAt: st.okAt || 0, error: code, until: until || 0 } : { okAt: Date.now(), error: '' }); renderPanel(); }
    // 同一頁一次只跑一輪；跑的途中又改了，結束後再跑一輪
    function syncNow() {
        clearTimeout(syncT.push); clearTimeout(syncT.retry);
        if (!syncCfg()) return Promise.resolve();
        if (syncRun) { syncAgain = true; return syncRun; }
        syncRun = (async () => {
            do {
                syncAgain = false;
                const cfg = syncCfg(); if (!cfg) return;
                try { await syncRound(cfg); if (sameCfg(cfg, syncCfg())) syncSave(''); }
                catch (e) {
                    if (!sameCfg(cfg, syncCfg())) return;
                    const code = e.code || 'unknown'; console.log(tr('[ClaudeChatTools] 設定同步失敗：'), code);
                    const wait = Math.max(SYNC.RETRY_MS, e.wait || 0);
                    syncSave(code, Date.now() + wait);
                    if (SYNC_TRANSIENT.includes(code)) syncT.retry = setTimeout(syncNow, wait);
                    return;
                }
            } while (syncAgain);
        })().finally(() => { syncRun = null; });
        return syncRun;
    }
    // 權杖失效這類要使用者處理的錯誤不重打；限流中也不追打，等上面排好的重試
    const syncBlocked = () => { const { error: e, until } = syncStat(); return !!e && (e === 'rate' ? Date.now() < until : !SYNC_TRANSIENT.includes(e)); };
    async function syncFresh() {
        if (!syncCfg() || syncBlocked()) return;
        await Promise.race([syncNow(), new Promise(z => setTimeout(z, SYNC.FRESH_WAIT_MS))]);
    }
    async function syncConnect(repo, token) { // 先確認真的能同步才存下來；回傳錯誤代碼，成功是空字串
        const cfg = { repo, token };
        if (syncRun) await syncRun;
        try {
            await ghCheck(cfg);
            if (isPaused() && !load('optAt', {}).paused) syncStamp('paused'); // 舊版按的暫停沒有時間：不能因為連上同步就被解除
            await syncRound(cfg, true);
            GM_setValue('sync', cfg); syncSave(''); return '';
        } catch (e) { return e.code || 'unknown'; }
    }
    function syncStop() { clearTimeout(syncT.push); clearTimeout(syncT.retry); GM_setValue('sync', null); GM_setValue('syncStatus', null); renderPanel(); }
    function syncBack() {
        if (document.hidden || !syncCfg() || syncBlocked() || Date.now() - (syncStat().okAt || 0) < SYNC.MIN_PULL_MS) return;
        syncNow();
    }
    function syncPoll() {
        if (!syncCfg() || syncBlocked()) return;
        const v = load('syncPoll', null), now = Date.now();
        if (v && v.tab !== TAB && now - v.t < SYNC.LEASE_MS) return;
        save('syncPoll', { tab: TAB, t: now }); syncNow();
    }
    if (hasGM) {
        document.addEventListener('visibilitychange', syncBack);
        window.addEventListener('focus', syncBack);   // 兩個瀏覽器並排時分頁一直看得見，不會有 visibilitychange
        window.addEventListener('online', syncBack);
        setInterval(syncPoll, SYNC.POLL_MS);
        whenReady(() => syncNow());
    }
    TOOLS.meter.syncFresh = syncFresh;
    const SYNC_MSG = {
        auth: () => tr('權杖無效或已過期'), forbidden: () => tr('權杖不能寫入這個 repo，Contents 要選 Read and write'), noRepo: () => tr('找不到 repo，或權杖沒有開放這個 repo'),
        publicRepo: () => tr('這個 repo 是公開的，請改用私人的'), badFile: () => tr('repo 裡的同步檔看不懂，沒有覆寫'), newerFile: () => tr('資料是較新版寫的，請先更新這個瀏覽器的腳本'),
        network: () => tr('連不上 GitHub，會自動再試'), timeout: () => tr('連不上 GitHub，會自動再試'), server: () => tr('GitHub 暫時有問題，會自動再試'), rate: () => tr('GitHub 要求晚一點再連，會自動再試'), conflict: () => tr('別的瀏覽器正在寫入，會自動再試'),
    };
    const syncText = code => (SYNC_MSG[code] || (() => tr('同步失敗：{e}', { e: code })))();
    const parseRepo = t => (t.trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([\w-]+\/[\w.-]+?)(?:\.git)?\/*$/i) || [])[1] || '';
    // 輸入框只建一次、面板重畫時重複使用：面板每輪都會重畫，重建的話打到一半的字會不見
    let syncForm = null;
    function syncSection() {
        const s = uiDiv('ccm-ui-sec ccm-sec-sync'), cfg = syncCfg(), st = syncStat();
        const t = st.okAt ? new Date(st.okAt) : null, hm = t ? String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') : '';
        s.append(uiHead(tr('設定同步'), !cfg ? tr('沒有開啟') : st.error ? tr('同步失敗') : tr('已同步 {t}', { t: hm })));
        if (cfg) {
            s.append(uiSmall(tr('門檻、停下來時、自動交接、開場白、語言、暫停會跟其他瀏覽器一致；自動允許授權不同步')));
            if (st.error) s.append(uiSmall(syncText(st.error), true));
            s.append(uiSmall(cfg.repo + ' · ' + cfg.token.slice(0, 4) + '…' + cfg.token.slice(-4)));
            const r = uiDiv('ccm-ui-gap ccm-ui-ctl ccm-sync-btns'); r.append(uiBtn(tr('立即同步'), 'ccm-sync-now', () => syncNow()), uiBtn(tr('停止同步'), 'ccm-sync-stop', syncStop)); s.append(r);
            return s;
        }
        if (!syncForm) {
            const inp = c => { const x = document.createElement('input'); x.type = 'text'; x.className = 'ccm-ui-input ' + c; x.spellcheck = false; x.autocomplete = 'off'; // 用 text 不用 password，免得瀏覽器跳出儲存密碼
                x.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); }); return x; };
            syncForm = { repo: inp('ccm-sync-repo'), token: inp('ccm-sync-token'), msg: '', busy: false };
        }
        const F = syncForm;
        F.repo.placeholder = tr('帳號/私人 repo 名稱'); F.token.placeholder = tr('GitHub 權杖（Contents 讀寫）');
        // v0.19.1：還沒連線時寫清楚資料存在哪、要準備什麼（使用者 2026-12-16：別人看到兩個空欄位不會知道要做什麼）
        const link = (txt, href) => { const a = document.createElement('a'); a.className = 'ccm-ui-link'; a.textContent = txt; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
        const step = (n, ...x) => { const d = uiDiv('ccm-ui-small ccm-sync-step'), t = document.createElement('div'); t.append(...x); d.append(uiDiv('', n + '.'), t); return d; };
        s.append(uiSmall(tr('讓你的每個瀏覽器用同一套設定。設定存在你自己的 GitHub 私人 repo，不會傳給腳本作者或其他人。不設定也能正常使用。')),
            step(1, link(tr('建立私人 repo'), 'https://github.com/new?name=claude-chat-tools-data&description=Claude+Chat+Tools+sync+data&visibility=private'), tr('：名稱和「私人」已填好，按建立')),
            step(2, link(tr('產生權杖'), 'https://github.com/settings/personal-access-tokens/new?name=Claude+Chat+Tools+sync&expires_in=none&contents=write'), tr('：在 Repository access 選「Only select repositories」，再選剛才的 repo，產生後複製')),
            step(3, tr('把 repo 名稱和權杖填在下面，按連線。其他瀏覽器填同一組')));
        F.repo.setAttribute('aria-label', F.repo.placeholder); F.token.setAttribute('aria-label', F.token.placeholder);
        s.append(F.repo, F.token);
        if (F.msg) s.append(uiSmall(F.msg, true));
        const row = uiDiv('ccm-ui-gap ccm-ui-ctl');
        row.append(uiBtn(F.busy ? tr('連線中') : tr('連線'), 'ccm-sync-go', async () => {
            if (F.busy) return;
            const repo = parseRepo(F.repo.value), token = F.token.value.trim();
            if (!repo || !token) { F.msg = tr('請填 repo 與權杖'); renderPanel(); return; }
            F.busy = true; F.msg = ''; renderPanel();
            const code = await syncConnect(repo, token);
            F.busy = false; if (code) F.msg = syncText(code); else syncForm = null;
            renderPanel();
        }));
        s.append(row); return s;
    }
    // ── 4y. 每個 Project 的開場白（v0.23.0，使用者定案 2026-12-23）──
    // 換串時由腳本接在 Claude 寫的交接內容前面，合成一則送出；Claude 不用再整段抄，也就不會抄錯。
    // 照 Project 網址裡的編號記，改名不影響。刪除＝存空字串（不能移除那一項，否則同步時會被另一個瀏覽器的舊內容補回來）。
    const squash = t => t.replace(/\s+/g, '');
    TOOLS.opening = {
        idOf: a => (((a && a.getAttribute('href')) || '').match(/^\/project\/([\w-]+)/) || [])[1] || '',
        get: id => (id && load('opening', {})[id]) || '',
        set: (id, t) => { const o = load('opening', {}); o[id] = t.trim().slice(0, OPEN_MAX); save('opening', o); syncStamp('open:' + id); renderPanel(); },
        // 只比開頭 40 個字：Claude 照舊整段抄進來、或輸入框已經填過時不重複加；存的那份後面改過幾個字也認得
        has: (id, text) => { const o = squash(TOOLS.opening.get(id)); return !!o && squash(text).startsWith(o.slice(0, 40)); },
        add: (id, text) => { const o = TOOLS.opening.get(id); return !o || TOOLS.opening.has(id, text) ? text : o + (text.trim() ? '\n\n' + text : ''); },
    };
    PAGE.__ccmOpening = TOOLS.opening; // 測試用
    // 面板的這一段：平常只顯示有沒有設定，按〔編輯〕才展開文字框
    let openForm = null; // { id, ta, composing, scroll }：文字框只建一次、重畫時重複使用，打到一半的字才不會不見
    function openingSection() {
        const id = TOOLS.opening.idOf(TOOLS.hdr().project); if (!id) return null; // 不在 Project 裡
        const cur = TOOLS.opening.get(id), s = uiDiv('ccm-ui-sec ccm-sec-open');
        if (openForm && openForm.id !== id) openForm = null;
        const st = openForm && openForm.ta.value.trim() !== cur ? tr('還沒儲存') : cur ? tr('已設定 {n} 字', { n: [...cur].length }) : tr('沒有設定');
        s.append(uiHead(tr('Project 開場白'), st));
        s.append(uiSmall(tr('換到新對話串時，自動加在 Claude 寫的交接內容前面，一起送出')));
        const row = uiDiv('ccm-ui-gap ccm-ui-ctl ccm-sync-btns');
        if (!openForm) {
            row.append(uiBtn(tr('編輯'), 'ccm-open-edit', () => {
                const ta = document.createElement('textarea'); ta.className = 'ccm-ui-input ccm-ui-area'; ta.rows = 8; ta.maxLength = OPEN_MAX; ta.spellcheck = false; ta.value = cur;
                ta.setAttribute('aria-label', tr('Project 開場白')); ta.placeholder = tr('例如要 Claude 先讀哪些檔案、照什麼原則回答');
                const F = openForm = { id, ta, composing: false, scroll: 0 };
                ta.addEventListener('compositionstart', () => { F.composing = true; }); ta.addEventListener('compositionend', () => { F.composing = false; });
                ta.addEventListener('scroll', () => { if (ta.isConnected) F.scroll = ta.scrollTop; });
                ta.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });
                ta.addEventListener('input', () => { const x = panel && panel.querySelector('.ccm-sec-open .ccm-status'); if (x) x.textContent = tr('還沒儲存'); });
                renderPanel(); ta.focus();
            }));
        } else {
            s.append(openForm.ta);
            row.append(uiBtn(tr('取消'), 'ccm-open-cancel', () => { openForm = null; renderPanel(); }),
                uiBtn(tr('儲存'), 'ccm-open-save', () => { const v = openForm.ta.value; openForm = null; TOOLS.opening.set(id, v); }));
        }
        s.append(row); return s;
    }
    PAGE.__ccmOpts = opts; // 測試用
    PAGE.__ccmRender = render; // 測試用
    const effOnStop = o => (o.thr >= 0.85 ? 'draft' : o.onStop); // 85% 時剩下的空間來不及歸檔
    const textOf = m => (m.content || []).filter(b => b.type === 'text').map(b => b.text || '').join('\n');
    const lastLine = t => { const a = t.trim().split('\n'); return a[a.length - 1].trim(); };
    // 使用者最後一則自己打的訊息：human、不是〔自動〕、不是 / 指令
    function lastUserIdx(trunk) {
        for (let i = trunk.length - 1; i >= 0; i--) {
            const m = trunk[i]; if (m.sender !== 'human') continue;
            const t = textOf(m).trim(); if (!isAuto(t) && !t.startsWith('/')) return i;
        }
        return -1;
    }
    const autoCount = trunk => trunk.slice(lastUserIdx(trunk) + 1).filter(m => m.sender === 'human' && isAutoCont(textOf(m))).length;
    // 最近一則 Claude 回覆（跳過 /context 的輸出：腳本常在回覆後代送 /context，輸出也是 assistant，會把建議蓋掉）的最後一行是〔建議交接〕
    function suggestOf(trunk) {
        for (let i = trunk.length - 1; i >= 0; i--) {
            const m = trunk[i]; if (m.sender !== 'assistant') continue;
            const t = textOf(m); if (!t.trim() || t.startsWith(CTX_HEAD)) continue;
            const l = lastLine(t), sm = l.match(SUG_RE) || l.match(SUG_RE_EN);
            return sm ? { uuid: m.uuid, idx: i, reason: sm[1].trim() } : null;
        }
        return null;
    }
    // 自動交接開關的實際狀態（跟面板顯示一致：「停下來時」不是歸檔交接、或門檻 85% 時算關）
    const autoHandoffOn = o => o.autoHandoff && effOnStop(o) === 'handoff';
    function contInfo(trunk) {
        const last = trunk[trunk.length - 1];
        if (!last || last.sender !== 'assistant') return null;
        const c = contIn(lastLine(textOf(last)));
        return c ? { uuid: last.uuid, idx: trunk.length - 1, ...c } : null;
    }
    const P = x => Math.round(x * 100);
    function stopLine2(kind) {
        if (kind === 'max') return tr('記好草稿與進度，然後停下來等我。');
        return { draft: tr('記好草稿與進度，然後停下來等我。'), archive: tr('先歸檔，然後停下來等我。'), handoff: tr('先歸檔，再準備交接內容，然後停下來等我。') }[effOnStop(opts())];
    }
    async function decide(cid, trunk, info, note) {
        save('cont:' + cid, info.uuid);
        const L = state.last, o = opts(), n = autoCount(trunk);
        const after = L.pct + info.est / L.win;
        let stop = null, kind = '';
        // 建議換串不在這裡判斷：Claude 判斷划算時直接寫〔建議交接〕代替〔續做〕（v0.4.0）
        if (after >= o.thr) { kind = 'thr'; stop = tr('現在 {a}%，加上下一批約 {b}%，超過門檻 {c}%。', { a: P(L.pct), b: P(after), c: P(o.thr) }); }
        else if (n >= CFG.CONT_MAX) { kind = 'max'; stop = tr('已經連續自動續做 {n} 次，可能在空轉。', { n: CFG.CONT_MAX }); }
        const tail = note ? note : '';
        const gap = tail && TOOLS.lang() === 'en' ? ' ' : ''; // 英文兩句之間要空一格
        const msg = autoPre() + (stop ? tr('停：') + stop + gap + tail + '\n' + stopLine2(kind) : tr('繼續（第 {n} 次）。', { n: n + 1 }) + gap + tail);
        const ok = await fillSend(msg + '\n' + tagText(), tr('自動續做'));
        if (ok && stop && kind !== 'max' && autoHandoffOn(o)) setAwait(cid, 1);
        state.contLog = { t: Date.now(), msg: msg.split('\n')[0], ok };
    }
    // 回傳 true＝這一輪由續做流程處理（含要不要送 /context），一般的自動 /context 不再插手
    // 手動〔校正〕之後也補送一則（使用者定案 2026-11-13）：Claude 才能當下拿新數字判斷要不要換串，不必等使用者下一次開口
    function manualFollow(cid, calib) {
        const p = state.pendManual;
        if (!p || p.cid !== cid) return false;
        const got = calib && calib.idx > p.idx;
        if (!got && Date.now() - p.t <= CFG.CTX_WAIT_MS) {
            if (!state.pendTimer) state.pendTimer = setTimeout(() => { state.pendTimer = null; scheduleRefresh(); }, CFG.CTX_WAIT_MS + 500);
            return true;
        }
        state.pendManual = null;
        const why = p.why || tr('手動校正');
        fillSend(autoPre() + tr(got ? '已校正用量（{why}）。' : '校正失敗，用估算（{why}）。', { why }) + '\n' + tagText(), tr('校正補送'));
        return true;
    }
    // 最後一則 Claude 回覆的最後一行是〔量用量〕：同一則只處理一次。
    // v0.21.0（使用者定案 2026-12-17）：標記已經是伺服器實際用量，直接回一則帶標記的訊息，不用多跑一次 /context；
    // 伺服器讀不到才送 /context，輸出出現後由 manualFollow 補送（同手動〔校正〕）。讀數異常時不會走到這裡（runAutos 先擋）
    function handleMeasure(cid, trunk) {
        const last = trunk[trunk.length - 1];
        if (!last || last.sender !== 'assistant' || !measureIn(lastLine(textOf(last)))) return false;
        if (load('meas:' + cid, '') === last.uuid) return true;
        const ed = document.querySelector(SEL.input);
        if (!ed || ed.innerText.trim()) return true;           // 使用者在打字：不動
        save('meas:' + cid, last.uuid);
        if (state.last && state.last.server) {
            fillSend(autoPre() + tr('目前用量（{why}）。', { why: tr('Claude 要求') }) + '\n' + tagText(), tr('回報用量'));
            return true;
        }
        const idx = state.last && state.last.calib ? state.last.calib.idx : -1;
        sendContext(tr('Claude 要求')).then(ok => { if (ok) state.pendManual = { cid, idx, t: Date.now(), why: tr('Claude 要求') }; });
        return true;
    }
    function autoFlow(cid, trunk, calib) {
        if (manualFollow(cid, calib)) { trace('manual'); return true; }
        if (state.pendCont && state.pendCont.cid === cid) {
            trace('cont:measuring');
            const p = state.pendCont;
            const got = calib && calib.idx > p.info.idx;
            if (got || Date.now() - p.t > CFG.CTX_WAIT_MS) { state.pendCont = null; decide(cid, trunk, p.info, got ? tr('已校正用量。') : tr('（校正失敗，用估算）')); }
            else if (!state.pendTimer) state.pendTimer = setTimeout(() => { state.pendTimer = null; scheduleRefresh(); }, CFG.CTX_WAIT_MS + 500);
            return true;
        }
        const last = trunk[trunk.length - 1];
        markSeen(cid, last);
        let bad = false; // 〔交接就緒〕的格式不對（字數、區塊數）
        if (last && last.sender === 'assistant') { const t = textOf(last), rm = readyIn(t); if (rm) { if (handleReady(cid, last, t, rm)) return true; trace('ready:bad'); bad = true; } }
        if (!bad && handleReadyBefore(cid, trunk)) return true;
        if (handleAwait(cid, trunk, bad) || bad) return true;
        if (handleSuggest(cid, trunk)) { trace('suggest'); return true; }
        if (handleMeasure(cid, trunk)) { trace('measure'); return true; }
        const info = contInfo(trunk);
        if (!info) { const v = handleOver(cid, last); trace(v ? 'over' : 'nothing'); return v; }
        if (load('cont:' + cid, '') === info.uuid) { trace('cont:done'); return true; } // 同一則回覆只回一次
        const ed = document.querySelector(SEL.input);
        if (!ed || ed.innerText.trim()) { trace('cont:typing'); return true; } // 使用者在打字：不動
        const L = state.last, o = opts();
        const near = L.pct + info.est / L.win >= o.thr - CFG.CONT_NEAR_PCT;
        const fresh = calib && calib.idx > lastUserIdx(trunk);
        const stale = calib && L.pct - calib.total / calib.win >= CFG.AUTO_RECHECK_STEP; // v0.5.0：上次校正後漲超過一步
        // 離門檻近、這串還沒有任何校正（新串量起點）、或上次校正太舊 → 先代送 /context，輸出出現後一定補送〔自動〕訊息（mockup 9 區）
        if ((near || !calib || stale) && !fresh && !L.server && load('autoctx:' + cid, '') !== info.uuid) {   // v0.12.0：有伺服器實際用量就不用先校正
            save('autoctx:' + cid, info.uuid);
            state.pendCont = { cid, t: Date.now(), info };
            sendContext(tr('續做校正')).then(ok => { if (!ok && state.pendCont) { state.pendCont = null; decide(cid, trunk, info, tr('（校正失敗，用估算）')); } });
            return true;
        }
        trace('cont:decide');
        decide(cid, trunk, info, '');
        return true;
    }

    // ── 4c. Claude 寫〔建議交接〕：自動交接開著 → 代送交接請求；關著 → 只亮標籤、藍燈、交接鈕「建議交接」（使用者定案 2026-11-13：只看開關，不看使用者在不在）──
    // 自動觸發也算進連續自動交接上限，避免 Claude 判斷錯誤時一直換串；同一則回覆只觸發一次
    function handleSuggest(cid, trunk) {
        const last = trunk[trunk.length - 1], sg = suggestOf(trunk);
        if (!sg || !last || last.uuid !== sg.uuid) return false;     // 只在 Claude 剛寫完這則時觸發
        const o = opts(), n = load('ahn', 0);
        if (!autoHandoffOn(o)) return false;   // v0.8.0 使用者定案：拿掉連續自動交接上限
        if (load('sug:' + cid, '') === sg.uuid || load('await:' + cid, 0)) return true;
        const ed = document.querySelector(SEL.input);
        if (!ed || ed.innerText.trim()) return true;                  // 使用者在打字：不動
        TOOLS.meter.requestHandoff('suggest').then(ok => { if (ok) { save('sug:' + cid, sg.uuid); save('ahn', n + 1); } });
        return true;
    }

    // ── 4c-2. 用量到停止門檻（v0.16.0，使用者定案 2026-12-16）：Claude 沒寫任何標記也主動請它歸檔交接 ──
    // 起因：63.3 萬被壓縮那次，Claude 沒寫〔建議交接〕，腳本只亮紅燈。自動交接關著時只亮燈、交接鈕「建議交接」。
    // 只在「這個分頁親眼看到這一輪做完」時動手：打開一個早就超過門檻的對話串來看，不會突然送出交接請求。
    // 每串一次；被壓縮、降到門檻以下後重新算。
    const overSeen = {};   // cid → 打開時就已經做完的那一則
    const turnDone = last => !!last && last.sender === 'assistant' && NORMAL_STOP.includes(last.stop_reason) && state.live !== 'running';
    function markSeen(cid, last) { if (!(cid in overSeen)) overSeen[cid] = turnDone(last) ? last.uuid : ''; } // 等別的瀏覽器時也要記，接手才知道是不是親眼看到的
    function handleOver(cid, last) {
        const L = state.last, o = opts(), done = turnDone(last);
        markSeen(cid, last);
        if (L.pct < o.thr) { if (load('over:' + cid, 0)) save('over:' + cid, 0); return false; }
        if (!done || last.uuid === overSeen[cid] || !autoHandoffOn(o) || load('over:' + cid, 0) || load('await:' + cid, 0)) return false;
        const ed = document.querySelector(SEL.input);
        if (!ed || ed.innerText.trim()) return true;           // 使用者在打字：不動
        save('over:' + cid, 1);
        TOOLS.meter.requestHandoff('over', tr('原因：用量 {a}% 已到停止門檻 {b}%。還在等使用者回答的問題寫進交接，到新對話串再問。', { a: P(L.pct), b: P(o.thr) }))
            .then(ok => { if (ok) save('ahn', load('ahn', 0) + 1); else save('over:' + cid, 0); });
        return true;
    }

    // ── 4d. 自動交接：讀〔交接就緒〕下面的程式碼區塊（不經剪貼簿）──
    // 〔交接就緒〕下面的開場白：要剛好一個程式碼區塊、字數對得上；不對回 { err }
    function parseReady(txt, rm) {
        const N = +rm[1];
        const all = txt.match(/```[^\n]*\n[\s\S]*?\n```/g) || [];
        const bm = txt.slice(txt.indexOf(rm[0]) + rm[0].length).match(/```[^\n]*\n([\s\S]*?)\n```/);
        if (all.length !== 1 || !bm || [...bm[1]].length !== N)
            return { err: tr('交接就緒：開場白要剛好一個程式碼區塊、{n} 字（讀到 {m} 個、{k} 字），不動作', { n: N, m: all.length, k: bm ? [...bm[1]].length : 0 }) };
        return { text: bm[1], set: parseSet(txt) };
    }
    function handleReady(cid, last, txt, rm) {
        if (load('ready:' + cid, '') === last.uuid) { trace('ready:done'); return true; }
        const pr = parseReady(txt, rm);
        if (pr.err) { state.err = pr.err; render(); return false; } // 不記成已處理：每輪重檢、錯誤訊息一直留著
        const bm = [null, pr.text];
        const w = load('await:' + cid, 0), wAt = load('awaitAt:' + cid, null);
        if (w && w !== 'manual' && squeezedSince(wAt)) { // v0.25.0：等的時候已經壓縮過、用量又低，不用換；交接鈕留著「可以交接了」，要換可以自己按
            save('ready:' + cid, last.uuid); state.handoffText = pr.text; state.handoffSet = pr.set;
            trace('ready:compacted'); stayHere(cid, w, wAt, true); return true;
        }
        trace('ready:run');
        save('ready:' + cid, last.uuid);
        state.handoffText = bm[1]; state.handoffSet = pr.set;
        // v0.10.1（使用者定案 2026-12-02）：〔交接就緒〕一出現就自動開新串，不再看「正在等交接」的紀錄。
        // Claude 只在使用者同意換串、或腳本請它交接時才寫這行，出現就代表要換；舊版沒有紀錄時只亮「可以交接了」，
        // 使用者在對話裡同意換串（不是按交接鈕）時就卡在那裡等人按。總閘（暫停、(old)、超過 14 天）在 runAutos 已經擋過。
        // 「自動交接」開關只管〔建議交接〕要不要自動代送交接請求（handleSuggest）。
        const aw = load('await:' + cid, 0);
        if (TOOLS.handover) {
            if (aw !== 'manual') save('ahn', load('ahn', 0) + 1); // 手動按交接鈕的不算自動交接次數（只是紀錄）
            save('await:' + cid, 0);
            TOOLS.handover.run(bm[1], { auto: true, set: pr.set });
        }
        render();
        return true;
    }

    // ── 4d-2. 等交接時卡住（v0.24.0，使用者定案 2026-12-29）──
    // 起因：Claude 寫完〔交接就緒〕，背景工作結束又讓它多回一則，最後一則就不是〔交接就緒〕了；「正在等交接」又一直留著，
    // 〔建議交接〕、到門檻代送全部被它擋住，人不在就永遠停在那裡。
    const isNotice = t => /^\s*(<task-notification|\[SYSTEM NOTIFICATION)/.test(t); // 系統叫醒 Claude 的通知，不是使用者打的
    // 使用者自己開口的最後一則（〔自動〕、/ 指令、系統通知、只有工具結果的都不算）
    function spokeIdx(trunk) {
        for (let i = trunk.length - 1; i >= 0; i--) {
            const m = trunk[i]; if (m.sender !== 'human') continue;
            const t = textOf(m).trim(), files = (m.content || []).some(b => b.type === 'image' || b.type === 'document') || (m.attachments || []).length || (m.files || []).length;
            if ((t || files) && !isAuto(t) && !t.startsWith('/') && !isNotice(t)) return i;
        }
        return -1;
    }
    const awaitFresh = at => !!at && !at.old && Date.now() - at.t <= CFG.AWAIT_MAX_MS;
    // 〔交接就緒〕後面又多了幾則 Claude 的回覆：往回找，找到使用者最後一次開口為止。
    // 只在「正在等交接」或「這個分頁親眼看到這一輪做完」時動手：打開舊對話串來看，不會突然開出新對話串
    function handleReadyBefore(cid, trunk) {
        const last = trunk[trunk.length - 1], from = spokeIdx(trunk);
        if (!turnDone(last)) { trace('before:running:' + (last && last.stop_reason) + ':' + state.live); return false; } // 還在做：等它停下來，不然新對話串開了、舊的還在動
        for (let i = trunk.length - 2; i > from; i--) {
            const m = trunk[i]; if (m.sender !== 'assistant') continue;
            const t = textOf(m), rm = readyIn(t); if (!rm) continue;
            if (load('ready:' + cid, '') === m.uuid) return false;       // 已經處理過（例如開新串失敗後使用者繼續用這串）
            if (!(load('await:' + cid, 0) && awaitFresh(load('awaitAt:' + cid, null))) && last.uuid === overSeen[cid]) { trace('before:unseen'); return false; }
            if (parseReady(t, rm).err) { trace('before:bad'); return false; }
            return handleReady(cid, m, t, rm);
        }
        return false;
    }
    const squeezedSince = at => { const L = state.last; return !!at && !at.old && !!L && !!L.lastCompact && L.lastCompact.afterAt > at.t && L.pct < opts().thr; };
    // 不換串，請 Claude 在這一串接著做。使用者正在打字時 fillSend 不會送、回 false：記錄復原，過一會再看
    function stayHere(cid, aw, at, redo) {   // redo：沒送成時〔交接就緒〕要重新處理
        save('await:' + cid, 0); localStorage.removeItem(LS + 'awaitAt:' + cid); state.awaitLog = { t: Date.now(), why: 'compacted' }; render();
        fillSend(autoPre() + tr('等交接的時候對話被壓縮了，用量降到 {a}%，不用換串了。請先讀回壓縮前的規則與進度，接著做原本的工作；有要等使用者回答的就停下來等。', { a: P(state.last.pct) }) + '\n' + tagText(), tr('壓縮後接著做'))
            .then(ok => { if (!ok && !load('pend:' + cid, null)) { save('await:' + cid, aw); save('awaitAt:' + cid, at); if (redo) save('ready:' + cid, ''); clearTimeout(awaitTimer); awaitTimer = setTimeout(scheduleRefresh, CFG.INPUT_STABLE_MS + 500); } });
    }
    // 正在等交接、但還沒等到。回傳 true＝這次已經動手，後面的流程不要再動
    let awaitTimer = null;
    function handleAwait(cid, trunk, bad) {
        const aw = load('await:' + cid, 0); if (!aw) return false;
        const at = load('awaitAt:' + cid, null), now = Date.now(), last = trunk[trunk.length - 1], L = state.last;
        const drop = why => { trace('await:drop:' + why); save('await:' + cid, 0); localStorage.removeItem(LS + 'awaitAt:' + cid); state.awaitLog = { t: now, why }; render(); };
        const later = ms => { clearTimeout(awaitTimer); awaitTimer = setTimeout(scheduleRefresh, ms + 500); };
        if (!at) { save('awaitAt:' + cid, { t: now, n: 0, old: true }); later(CFG.AWAIT_RETRY_MS); return false; } // 舊版留下的：停太久只清掉，不送訊息
        if (now - at.t > CFG.AWAIT_MAX_MS) { drop('expired'); return false; }
        if (at.leaf) { const k = trunk.findIndex(m => m.uuid === at.leaf); if (k < 0 || spokeIdx(trunk) > k) { drop('user'); return false; } }
        if (!last || last.sender !== 'assistant' || state.live === 'running') { trace('await:running'); return false; }
        const squeezed = turnDone(last) && squeezedSince(at);
        // 等的時候被壓縮、用量已經降下來：不用換串了，請 Claude 接著做。使用者自己按交接鈕的照樣要換，改成馬上再請一次
        if (squeezed && aw !== 'manual') { trace('await:compacted'); stayHere(cid, aw, at); return true; }
        const idle = state.own && state.own.cid === cid ? now - Math.max(state.own.seen, at.t) : 0; // 從「停住」和「開始等」較晚的那個算起：剛送出、對話還沒更新時不能算停很久
        if (!(squeezed && !at.n) && idle < CFG.AWAIT_RETRY_MS) { trace('await:waiting'); later(CFG.AWAIT_RETRY_MS - idle); return false; }
        if (at.old || at.n) { if (!at.old) save('over:' + cid, 1); drop('none'); return false; } // 已經請過兩次：到門檻的代送也不再補一次
        save('awaitAt:' + cid, { ...at, t: now, n: 1 });                         // 先記再送：送到一半又重讀對話時不會送兩次
        TOOLS.meter.requestHandoff(aw === 1 ? 'over' : aw, bad ? tr('（上一次的〔交接就緒〕格式不對，讀不到開場白。）') : tr('（還沒收到〔交接就緒〕，再請一次。）'), 1)
            .then(ok => { if (!ok && !load('pend:' + cid, null)) { save('awaitAt:' + cid, at); later(CFG.INPUT_STABLE_MS); } });
        return true;
    }

    // ── 5. 頁首標籤：⌄ 右邊、「交接對話串」左邊 ──
    // 那一排是 claude.ai 框架管的；重繪會把我們的節點清掉，所以用 MutationObserver 補插（做法同交接模組）。
    // 永遠插在 ⌄ 正後面；交接鈕 v1.2.0 起看到 .ccm-meter 會排在它後面，兩邊各自補插也不會互換位置。
    // 字級、高度照同一排的既有元件：2026-11-12 量到 14px／行高 20、⌄ 高 28、交接鈕左邊距 8、圓角 8。
    let el = null;
    function mount() {
        const more = TOOLS.hdr().more;
        if (!more) return false;
        if (!el) {
            el = document.createElement('span');
            el.id = 'ccm-badge';
            el.className = 'ccm-meter';
            el.setAttribute('role', 'button');
            // v0.13.0（mockup 2-A＋4-B）：狀態圓點＋文字；平常就是淡灰底（Claude 頁首按鈕滑鼠移上去的樣子），移上去再深一階
            const dot = document.createElement('span'); dot.className = 'ccm-dot';
            // v0.15.0：span 當按鈕要能用鍵盤操作（Tab 到、Enter／空白鍵打開）——實測改寫時才發現原本 Tab 不到
            el.tabIndex = 0;
            el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); togglePanel(); } });
            const txt = document.createElement('span'); txt.className = 'ccm-txt';
            el.append(dot, txt);
            el.addEventListener('click', e => { e.stopPropagation(); togglePanel(); });
        }
        if (more.nextElementSibling !== el) {
            const h = Math.round(more.getBoundingClientRect().height) || 28;
            el.style.height = h + 'px'; // 跟 ⋯ 同高（量出來的版面值，不是樣式 token）；寬度是 token --ccm-pill-w
            more.after(el);
        }
        return true;
    }
    function render() {
        if (!document.body) return;
        const onChat = CHAT_RE.test(location.pathname);
        if (!onChat || !mount()) { if (el) el.style.display = 'none'; if (strip) renderStrip(null); closePanel(); return; }
        const L = state.last;
        // v0.9.0：已交接的舊串（標題開頭 (old)）只是翻資料，百分比沒有意義：只寫「已交接」、淡色、沒有燈帶（使用者定，2026-12-02）
        if (isOldTitle()) {
            el.style.display = 'inline-flex'; setTxt(tr('已交接')); el.title = tr('標題開頭是 (old)：腳本在這串不會自動做任何事');
            paint('old'); renderStrip(null); renderPanel(); return;
        }
        el.style.display = L || state.err ? 'inline-flex' : 'none';
        if (!L) { setTxt('—'); el.title = state.err || ''; paint('normal'); renderStrip(null); renderPanel(); return; }
        // 暫停時一定要看得出來，不然會忘記關過、以為腳本壞了（使用者定）；超過 14 天的舊對話也註明為什麼不自動
        // v0.15.1：標籤固定寬、只放百分比（使用者：跟交接鈕一樣大）。原本接在後面的補充字改放提示：
        // 建議換串另有藍色外框、自動暫停另有底部燈帶流光
        setTxt(Math.round(L.pct * 100) + '%');
        const extra = [L.over ? tr('已到停止門檻，該歸檔交接了') : '', L.switchWorth ? tr('Claude 建議換串') : '', isPaused() ? tr('自動觸發已暫停') : gate() === 'stale' ? tr('不自動（超過 {n} 天）', { n: CFG.STALE_DAYS }) : otherBrowser(L.cid) ? tr('由 {b} 自動動作，這邊待命', { b: state.own.br }) : ''].filter(Boolean);
        el.title = (extra.length ? extra.join(tr('・')) + '\n' : '') + tr('點一下看詳細資料');
        paint(L.pct >= opts().thr ? 'high' : L.pct >= CFG.WARN_PCT ? 'warn' : L.switchWorth ? 'sug' : 'normal');
        renderStrip(L.pct >= opts().thr ? 'red' : L.pct >= CFG.WARN_PCT ? 'yellow' : L.switchWorth ? 'blue' : null);
        renderPanel();
    }

    // ── 6. 詳細面板（點標籤開關）：主數字 → 判斷 → 依據 → 〔校正〕（mockup【28_圖】定案）──
    // 掛在 body、fixed 對齊標籤左下：放進框架那一排會被重繪清掉。
    let panel = null;
    const isDark = () => { const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255]; return (0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]) < 128; };
    // v0.14.0：頁首兩顆按鈕照 claude.ai 右側 Artifact 分頁的膠囊（2026-12-10 從使用者兩份 SingleFile 存檔量墊底的 span）：
    //   淺色＝白底＋1px 透明外框＋兩層淡陰影；深色＝跟頁面同色的底＋1px 12% 白外框、沒有陰影。
    // v0.13.0 的「淡灰底、沒外框」在深色主題只比背景亮一點，看不出是按鈕（使用者 2026-12-10）。
    // hover：Claude 自己沒有，我們把各主題靠來顯眼的那一樣加強一階（淺色陰影加深、深色外框 24%＋疊 4% 白）。
    // 有狀態（tone）：外框換成狀態色 60%，底色不染——膠囊的底是辨識特徵；外框固定 1px，切換不跳動。
    // v0.15.0：頁首兩顆只套 class（.ccm-ui .ccm-pill .ccm-raised）與 data-tone，顏色都在 UI_CSS
    function pill(node, _hov, tone) {
        ensureUiCss();
        node.classList.add('ccm-ui', 'ccm-pill', 'ccm-raised');
        node.classList.toggle('ccm-dark', isDark());
        node.classList.toggle('ccm-en', TOOLS.lang() === 'en');
        const t = tone === 'normal' ? '' : (tone || '');
        if (node.dataset.tone !== t) node.dataset.tone = t;
    }
    const man = n => (TOOLS.lang() === 'en' ? (n >= 1e6 ? (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : Math.round(n / 1e3) + 'k') : (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 萬');
    function onEsc(e) { if (e.key === 'Escape' && panel) { e.preventDefault(); e.stopPropagation(); closePanel(); } }
    function onOutside(e) { if (panel && !panel.contains(e.target) && !(el && el.contains(e.target))) closePanel(); }
    function closePanel() {
        if (!panel) return;
        panel.remove(); panel = null;
        document.removeEventListener('keydown', onEsc, true);
        document.removeEventListener('pointerdown', onOutside, true);
    }
    // ── v0.14.2：面板的共用樣式（一份樣式表，面板裡的元件一律套 class，不再各自寫 inline 顏色）──
    // 顏色直接用 claude.ai 自己的設計變數（--cds-*），跟著網站主題走；括號裡是 2026-12-10 從使用者存的頁面量到的值，
    // 變數不存在時才用（.ccm-dark＝深色那一組）。外框圓角、陰影照 claude.ai 帳號選單（彈出選單）。
    // v0.15.0：整支腳本的介面照同一套設計系統改寫——
    //   token（--ccm-*）→ 元件 class → 畫面只套 class。顏色、間距、字級只出現在這裡；深淺色只換 token 值（.ccm-dark）。
    //   頁首兩顆（.ccm-pill）與面板（.ccm-panel）共用同一組 token 與「浮起來」元件（.ccm-raised），不再一份 JS 常數、一份 CSS。
    //   掛在 claude.ai 上：token 先接網站的設計變數（--cds-*），括號裡是 2026-12-10 從使用者存檔量到的值當備援。
    const UI_CSS = `
.ccm-ui{
 --ccm-s1:4px;--ccm-s2:8px;--ccm-s3:12px;--ccm-s4:16px;
 --ccm-fs:14px;--ccm-lh:20px;--ccm-fs-sm:13px;--ccm-lh-sm:18px;--ccm-h:28px;--ccm-r:8px;
 --ccm-col:73px;--ccm-pill-w:80px; /* 頁首兩顆同寬（4 個字＋左右內距；用量標籤＝圓點＋100%） */ /* 面板柵格：內容寬 316＝4 欄 × 73＋3 × 間距 8（分段選項的 4 格也是這個） */
 --ccm-base:var(--cds-bg-000,#fff);--ccm-bg:var(--cds-surface-popover,#fff);
 --ccm-fg:var(--cds-text-primary,rgba(0,0,0,.9));--ccm-dim:var(--cds-text-secondary,rgba(0,0,0,.6));--ccm-line:rgba(0,0,0,.1);
 --ccm-track:var(--cds-fill-ghost-hover,rgba(0,0,0,.05));--ccm-accent:var(--cds-fill-accent,#257de0);--ccm-off:rgba(0,0,0,.25);
 --ccm-warn:#9a5b00;--ccm-focus:var(--cds-fill-accent,#257de0);
 --ccm-lift:transparent;--ccm-lift-hov:transparent;--ccm-lift-press:rgba(0,0,0,.05);
 --ccm-raise-bd:rgba(0,0,0,.12);--ccm-raise-bd-hov:rgba(0,0,0,.16);
 --ccm-raise-sh:0 1px 3px rgba(0,0,0,.14);--ccm-raise-sh-hov:0 2px 6px rgba(0,0,0,.18);--ccm-raise-sh-press:none;
 --ccm-tone-ok:#2e9e6b;--ccm-tone-old:#a3a29d;
 --ccm-tone-warn:#c98a00;--ccm-tone-warn-fg:#7a4f00;--ccm-tone-high:#c8372d;--ccm-tone-high-fg:#9b1c1c;--ccm-tone-sug:#2f6fdb;--ccm-tone-sug-fg:#1e4fa6}
.ccm-ui.ccm-en{--ccm-pill-w:96px} /* 英文的狀態字比較長 */
.ccm-ui.ccm-dark{
 --ccm-base:rgb(25,25,25);--ccm-bg:var(--cds-surface-popover,#303030);
 --ccm-fg:var(--cds-text-primary,rgba(255,255,255,.93));--ccm-dim:var(--cds-text-secondary,rgba(255,255,255,.57));--ccm-line:rgba(255,255,255,.1);
 --ccm-track:rgba(0,0,0,.25);--ccm-off:rgba(255,255,255,.25);--ccm-warn:#ffd37a;--ccm-focus:#6aabf1;
 --ccm-lift:rgba(255,255,255,.14);--ccm-lift-hov:rgba(255,255,255,.20);--ccm-lift-press:rgba(255,255,255,.10);
 --ccm-raise-bd:rgba(255,255,255,.06);--ccm-raise-bd-hov:rgba(255,255,255,.10);
 --ccm-raise-sh:inset 0 1px 0 rgba(255,255,255,.10),0 1px 2px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.35);
 --ccm-raise-sh-hov:inset 0 1px 0 rgba(255,255,255,.12),0 2px 4px rgba(0,0,0,.5),0 4px 10px rgba(0,0,0,.4);--ccm-raise-sh-press:0 1px 1px rgba(0,0,0,.4);
 --ccm-tone-ok:#4cc38a;--ccm-tone-old:#8a8a86;
 --ccm-tone-warn:#e0a92a;--ccm-tone-warn-fg:#ffd37a;--ccm-tone-high:#e5584d;--ccm-tone-high-fg:#ffb3b3;--ccm-tone-sug:#5b8ff0;--ccm-tone-sug-fg:#a9c6ff}
/* 元件：浮起來（按鈕、頁首膠囊、分段選項的選中格共用）。外框固定 1px，狀態只換外框色，尺寸不跳 */
.ccm-raised{box-sizing:border-box;border:1px solid var(--ccm-raise-bd);background:linear-gradient(var(--ccm-lift),var(--ccm-lift)),var(--ccm-base);box-shadow:var(--ccm-raise-sh);transition:box-shadow .12s,background .12s,border-color .12s}
.ccm-raised:hover{border-color:var(--ccm-raise-bd-hov);background:linear-gradient(var(--ccm-lift-hov),var(--ccm-lift-hov)),var(--ccm-base);box-shadow:var(--ccm-raise-sh-hov)}
.ccm-raised:active{background:linear-gradient(var(--ccm-lift-press),var(--ccm-lift-press)),var(--ccm-base);box-shadow:var(--ccm-raise-sh-press)}
/* 焦點：鍵盤移動時看得到，滑鼠點不出現 */
.ccm-ui :focus-visible,.ccm-ui:focus-visible{outline:2px solid var(--ccm-focus);outline-offset:2px}
/* 頁首膠囊 */
/* v0.15.3：寬度加 !important 鎖死（使用者 2026-12-15 實機：用量標籤還是隨內容／版面變寬）。頁首外框是網站的，
   它的樣式（flex 伸展、min-width）可能比我們具體或後載入，寬度不能被撐開也不能被壓縮 */
.ccm-pill{display:inline-flex;align-items:center;justify-content:center;flex:0 0 var(--ccm-pill-w)!important;width:var(--ccm-pill-w)!important;min-width:var(--ccm-pill-w)!important;max-width:var(--ccm-pill-w)!important;overflow:hidden;gap:6px;height:var(--ccm-h);margin-left:var(--ccm-s2);padding:0 10px;border-radius:var(--ccm-r);
 font:inherit;font-size:var(--ccm-fs);line-height:var(--ccm-lh);white-space:nowrap;cursor:pointer;color:var(--ccm-fg)}
.ccm-pill[data-tone="warn"]{border-color:color-mix(in srgb,var(--ccm-tone-warn) 60%,transparent);color:var(--ccm-tone-warn-fg)}
.ccm-pill[data-tone="high"]{border-color:color-mix(in srgb,var(--ccm-tone-high) 60%,transparent);color:var(--ccm-tone-high-fg)}
.ccm-pill[data-tone="sug"]{border-color:color-mix(in srgb,var(--ccm-tone-sug) 60%,transparent);color:var(--ccm-tone-sug-fg)}
.ccm-pill[data-tone="old"]{color:var(--ccm-dim)}
.ccm-pill .ccm-txt{font-variant-numeric:tabular-nums}
.ccm-pill .ccm-dot{width:8px;height:8px;border-radius:50%;flex:0 0 auto;background:var(--ccm-tone-ok)}
.ccm-pill[data-tone="warn"] .ccm-dot{background:var(--ccm-tone-warn)}
.ccm-pill[data-tone="high"] .ccm-dot{background:var(--ccm-tone-high)}
.ccm-pill[data-tone="sug"] .ccm-dot{background:var(--ccm-tone-sug)}
.ccm-pill[data-tone="old"] .ccm-dot{background:var(--ccm-tone-old)}
/* 面板 */
/* 面板裡浮起來元件的底＝面板底。寫成 .ccm-ui.ccm-panel(.ccm-dark)：只寫 .ccm-panel 會被較具體的 .ccm-ui.ccm-dark 蓋掉（改寫實測踩到） */
.ccm-ui.ccm-panel,.ccm-ui.ccm-panel.ccm-dark{--ccm-base:var(--ccm-bg)}
.ccm-panel{box-sizing:border-box;border-radius:14px;background:var(--ccm-bg);color:var(--ccm-fg);padding:var(--ccm-s3) 14px;
 box-shadow:0 0 0 1px rgba(0,0,0,.08),0 8px 24px rgba(0,0,0,.12),0 2px 6px rgba(0,0,0,.08);font-size:var(--ccm-fs);line-height:var(--ccm-lh)}
.ccm-panel.ccm-dark{box-shadow:inset 0 0 0 1px rgba(255,255,255,.04),0 8px 24px rgba(0,0,0,.32),0 2px 6px rgba(0,0,0,.2)}
/* 分隔線 1px 算進間距：線＋內距＝12，才落在 4 的格線上 */
.ccm-panel .ccm-ui-sec{margin-top:var(--ccm-s3);padding-top:calc(var(--ccm-s3) - 1px);border-top:1px solid var(--ccm-line)}
.ccm-panel .ccm-ui-basis{margin-top:var(--ccm-s2);padding-top:calc(var(--ccm-s2) - 1px);border-top:1px solid var(--ccm-line);color:var(--ccm-dim)}
.ccm-panel .ccm-ui-head{display:flex;justify-content:space-between;align-items:center;gap:var(--ccm-s2);min-height:var(--ccm-h)}
.ccm-panel .ccm-ui-head>div:last-child{display:flex;align-items:center;gap:var(--ccm-s2)}
.ccm-panel .ccm-ui-small{margin-top:var(--ccm-s1);font-size:var(--ccm-fs-sm);line-height:var(--ccm-lh-sm);color:var(--ccm-dim)}
.ccm-panel .ccm-ui-head .ccm-ui-small,.ccm-panel .ccm-ui-row .ccm-ui-small{margin-top:0}
.ccm-panel .ccm-ui-dim{color:var(--ccm-dim)}
.ccm-panel .ccm-ui-warn{color:var(--ccm-warn)}
.ccm-panel .ccm-ui-label{margin-top:var(--ccm-s3)}
.ccm-panel .ccm-ui-gap{margin-top:var(--ccm-s2)}
.ccm-panel .ccm-ui-row{margin-top:var(--ccm-s3);display:flex;align-items:center;justify-content:space-between;gap:var(--ccm-s2)}
.ccm-panel .ccm-ui-row>.ccm-ui-btn{flex:0 0 auto}
.ccm-panel .ccm-ui-end{justify-content:flex-end}
/* 按鈕寬度＝柵格 1 欄（73，四個字以內放得進；更長的字要改 2 欄 .ccm-ui-btn2）；文字置中（使用者 2026-12-10：校正跟其他按鈕大小不一） */
.ccm-panel .ccm-ui-btn{width:var(--ccm-col);text-align:center;height:var(--ccm-h);padding:0;border-radius:var(--ccm-r);font:inherit;font-size:var(--ccm-fs);line-height:var(--ccm-lh);color:inherit;cursor:pointer;white-space:nowrap}
.ccm-panel .ccm-ui-btn2{width:calc(var(--ccm-col) * 2 + var(--ccm-s2))}
.ccm-panel .ccm-ui-btn[aria-disabled="true"]{opacity:.45;cursor:default;box-shadow:none;border-color:var(--ccm-line);background:var(--ccm-base)}
.ccm-panel .ccm-ui-link{margin-top:var(--ccm-s1);padding:0;border:0;background:none;font:inherit;font-size:var(--ccm-fs-sm);color:var(--ccm-dim);text-decoration:underline;cursor:pointer}
.ccm-panel .ccm-seg{display:inline-flex;gap:var(--ccm-s4);padding:3px;border-radius:12px;background:var(--ccm-track);border:1px solid var(--ccm-line)}
/* 選中格的外觀來自 .ccm-raised；這裡的「沒底色、透明框」只給沒選中的格子，否則選擇器較具體會蓋掉 .ccm-raised（改寫實測踩到） */
.ccm-panel .ccm-seg>button{box-sizing:border-box;width:65px;height:var(--ccm-h);padding:0;border-radius:9px;font:inherit;font-size:var(--ccm-fs-sm);line-height:1;white-space:nowrap;cursor:pointer;color:var(--ccm-dim)}
.ccm-panel .ccm-seg>button:not(.ccm-raised){border:1px solid transparent;background:none}
.ccm-panel .ccm-seg>button:hover{color:var(--ccm-fg)}
.ccm-panel .ccm-seg>button[aria-pressed="true"]{color:var(--ccm-fg);cursor:default}
.ccm-panel .ccm-seg>button[aria-disabled="true"]{opacity:.45;cursor:default}
.ccm-panel .ccm-ui-sw{position:relative;flex:0 0 auto;box-sizing:border-box;width:48px;height:var(--ccm-h);padding:0;border:1px solid var(--ccm-line);border-radius:14px;cursor:pointer;background:var(--ccm-track)}
/* v0.15.3：開關改回圓形膠囊（使用者 2026-12-15：不拉長的話方形沒有理由），尺寸維持 48×28 跟按鈕同高；滑塊圓形、浮起來 */
.ccm-panel .ccm-ui-sw[aria-checked="true"]{background:var(--ccm-accent);border-color:transparent}
.ccm-panel .ccm-ui-sw[aria-disabled="true"]{opacity:.45;cursor:default}
.ccm-panel .ccm-ui-sw>span{position:absolute;top:3px;left:3px;width:20px;height:20px;box-sizing:border-box;border-radius:50%;background:#fff;
 box-shadow:0 0 0 1px rgba(0,0,0,.08),0 1px 3px rgba(0,0,0,.25);transition:left .12s}
.ccm-panel .ccm-ui-sw[aria-checked="true"]>span{left:23px}
/* 沒有開關的段落：開關位置放同寬的透明空位，狀態字的右緣才跟有開關的段落對齊（使用者 2026-12-10 同意） */
.ccm-panel .ccm-ui-sw-slot{flex:0 0 auto;width:48px;height:var(--ccm-h)}
/* 分段選項的佔位格：選項比格數少時補在最左，不能點、Tab 不停（使用者 2026-12-15 選 mockup 2-B「--」） */
.ccm-panel .ccm-seg>.ccm-seg-ph{cursor:default;color:var(--ccm-dim);opacity:.45;white-space:pre}
.ccm-panel .ccm-seg>.ccm-seg-ph:hover{color:var(--ccm-dim)}
/* v0.15.2：文字靠左、控制項靠右（開關、按鈕、分段選項都一樣）——設定清單的慣例，讀的人左邊看說明、右邊找操作 */
.ccm-panel .ccm-ui-ctl{display:flex;justify-content:flex-end}
.ccm-panel .ccm-sync-btns{gap:var(--ccm-s2)}
.ccm-panel .ccm-sync-step{display:flex;gap:var(--ccm-s1)}
.ccm-panel .ccm-sync-step>div:first-child{flex:0 0 1.1em}
.ccm-panel .ccm-sync-step .ccm-ui-link{margin:0;color:var(--ccm-fg)}
.ccm-panel .ccm-ui-input{display:block;box-sizing:border-box;width:100%;height:var(--ccm-h);margin-top:var(--ccm-s2);padding:0 var(--ccm-s2);border:1px solid var(--ccm-line);border-radius:var(--ccm-r);background:var(--ccm-base);color:inherit;font:inherit;font-size:var(--ccm-fs-sm)}
.ccm-panel .ccm-sec-open .ccm-ui-head>div{white-space:nowrap}
.ccm-panel .ccm-ui-area{height:auto;padding:var(--ccm-s2);line-height:var(--ccm-lh-sm);resize:vertical}
/* Project 頁輸入框下面的〔填入開場白〕：比頁首膠囊寬，位置由腳本對齊網站的模型按鈕那一排 */
.ccm-ui.cho-fill{--ccm-pill-w:112px;position:fixed;z-index:5;margin:0}
.ccm-ui.cho-fill.ccm-en{--ccm-pill-w:136px}
/* 每則訊息的時間（v0.25.3）：跟著網站的字色變淡，深淺色都適用；只在旁邊那排按鈕出現時讓開 */
[data-ccm-rel]{position:relative}
[data-ccm-time]::after{content:attr(data-ccm-time);position:absolute;bottom:calc(var(--ccm-tb) - 8px);height:16px;font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;white-space:nowrap;opacity:.6;pointer-events:none}
[data-ccm-side="l"]::after{left:var(--ccm-tx)}
[data-ccm-side="r"]::after{right:var(--ccm-tx)}
[data-ccm-side="l"][data-ccm-bar]::after{left:calc(var(--ccm-tx) + var(--ccm-tn))}
[data-ccm-side="r"][data-ccm-bar]::after{right:calc(var(--ccm-tx) + var(--ccm-tn))}
[data-ccm-side="l"]:hover::after,[data-ccm-side="l"]:focus-within::after{left:calc(var(--ccm-tx) + var(--ccm-tw))}
[data-ccm-side="r"]:hover::after,[data-ccm-side="r"]:focus-within::after{right:calc(var(--ccm-tx) + var(--ccm-tw))}
@media (prefers-reduced-motion:reduce){.ccm-ui,.ccm-ui *{transition:none!important}}
`;
    function ensureUiCss() {
        if (document.getElementById('ccm-ui-css')) return;
        const st = document.createElement('style'); st.id = 'ccm-ui-css'; st.textContent = UI_CSS;
        (document.head || document.documentElement).append(st);
    }
    function togglePanel() {
        if (panel) { closePanel(); return; }
        panel = document.createElement('div');
        panel.className = 'ccm-ui ccm-panel';
        ensureUiCss();
        document.body.append(panel);
        document.addEventListener('keydown', onEsc, true);      // 捕獲階段：一次只關最上層
        document.addEventListener('pointerdown', onOutside, true);
        renderPanel();
    }
    // v0.25.4：面板每次更新都整塊重建。滑鼠按下到放開之間剛好重建，按下的那顆已經不在，瀏覽器就不算按到，開關沒反應。
    // 按著的時候先記著，放開後再補畫。PRESS_END_MS：click 在放開之後才來，要等它處理完；PRESS_MAX_MS：放開的事件沒收到時（例如拖到視窗外）不能一直不更新
    const PRESS_END_MS = 50, PRESS_MAX_MS = 5000;
    const press = { on: false, dirty: false, t: 0 };
    function pressEnd() { clearTimeout(press.t); press.on = false; if (press.dirty) { press.dirty = false; renderPanel(); } }
    addEventListener('pointerdown', e => { if (panel && panel.contains(e.target)) { press.on = true; clearTimeout(press.t); press.t = setTimeout(pressEnd, PRESS_MAX_MS); } }, true);
    ['pointerup', 'pointercancel', 'blur'].forEach(k => addEventListener(k, e => { if (press.on && (k !== 'blur' || e.target === window)) { clearTimeout(press.t); press.t = setTimeout(pressEnd, PRESS_END_MS); } }, true));
    addEventListener('click', () => { press.on = false; }, true); // 已經按到了：按鈕自己的動作要馬上重畫（例如〔編輯〕打開輸入框），等 PRESS_END_MS 的話，這時打的字會不見
    function renderPanel() {
        if (!panel) return;
        if (press.on) { press.dirty = true; return; }
        if (openForm && openForm.composing && openForm.ta.isConnected) return; // 輸入法選字中：重畫會把選到一半的字打斷
        if (!el || !el.isConnected || el.style.display === 'none') { closePanel(); return; }
        // 要在最前面記：下面組同步那一段時，輸入框就會從面板搬走、失去焦點
        const act0 = document.activeElement, keep = act0 && act0.classList.contains('ccm-ui-input') && panel.contains(act0) ? [act0, act0.selectionStart, act0.selectionEnd] : null;
        const L = state.last, d = isDark();
        const r = el.getBoundingClientRect();
        const old = isOldTitle();
        panel.classList.toggle('ccm-dark', d); // 顏色都在 UI_CSS
        panel.style.cssText = 'position:fixed;z-index:2147483646;width:344px;'
            + 'left:' + Math.round(r.left) + 'px;top:' + Math.round(r.bottom + 8) + 'px;max-height:calc(100vh - ' + Math.round(r.bottom + 24) + 'px);overflow:auto';
        const busy = state.autoPending || !!state.calibWait;
        const ed = document.querySelector(SEL.input);
        const typing = !!(ed && ed.innerText.trim());
        const row = (txt, css, cls) => { const x = document.createElement('div'); x.style.cssText = css || ''; if (cls) x.className = cls; x.textContent = txt; return x; };
        const parts = [];
        // v0.9.0：已交接的舊串只放一句說明（不放用量、續做、交接這些會催你動作的段落）
        if (old) { const n = row(tr('這串已交接（標題開頭是 (old)），腳本在這裡不會自動做任何事；把 (old) 拿掉就恢復。'), '', 'ccm-ui-dim'); n.className += ' ccm-old-note'; panel.replaceChildren(n); return; }
        if (L) {
            parts.push(row(man(L.C) + ' / ' + man(L.win) + tr('（{n}%）', { n: Math.round(L.pct * 100) }), 'font-weight:600'));
            const j = document.createElement('div'); j.className = 'ccm-ui-gap';
            // v0.20.0（使用者定案 2026-12-17）：只寫一個狀態。Claude 寫了〔建議交接〕最優先（後面接它的理由，回本次數也在裡面），
            // 沒寫就跟著燈號：紅燈「已到停止門檻」、黃燈「快到停止門檻」、不亮燈「正常」（v0.20.1）。換新對話串要多久回本由 Claude 算：腳本不知道下一階段多大，也不知道新串開場會用多少
            j.append(tr('目前狀態：'), Object.assign(document.createElement('b'), { className: 'ccm-state', textContent: L.switchWorth ? tr('Claude 建議換串') : L.over ? tr('已到停止門檻') : L.pct >= CFG.WARN_PCT ? tr('快到停止門檻') : tr('正常') }));
            if (L.suggest) j.append(document.createElement('br'), L.suggest);
            parts.push(j);
            const basis = row('', '', 'ccm-ui-basis');
            // v0.14.2：讀到伺服器實際用量時，F／k 是估算用的參數，跟顯示的數字無關，不列
            if (L.server) basis.append(tr('用量來源：') + tr(L.source) + tr('・') + 'v' + VERSION);
            else basis.append(tr('用量來源：') + tr(L.source) + (L.calib ? tr('（{n} 則訊息前）', { n: L.calib.ago }) : ''), document.createElement('br'),
                tr('估算參數：固定部分 F {f}・係數 k {k}', { f: man(L.fixed), k: L.k }) + (L.compacted ? tr('（壓縮過，k 用{src}）', { src: tr(L.kSrc) }) : '') + tr('・') + 'v' + VERSION);
            if (L.lastCompact) {
                const lc = L.lastCompact, hm = t => t ? new Date(t).toTimeString().slice(0, 5) : '?';
                basis.append(document.createElement('br'), tr('上次壓縮：壓縮前最後實測 {v}（{t}），到壓縮後第一次實測之間 {n} 次工具呼叫', { v: man(lc.before), t: hm(lc.beforeAt), n: lc.tools })
                    + (lc.gap ? tr('，中間有中斷或久未動作') : ''));
            }
            parts.push(basis);
        } else parts.push(row(state.err ? '⚠ ' + state.err : tr('還沒有資料'), '', 'ccm-ui-dim'));
        if (L && state.err) parts.push(row('⚠ ' + state.err, '', 'ccm-ui-small ccm-ui-warn'));
        const act = row('', '', 'ccm-ui-row');
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'ccm-ui-btn ccm-raised ccm-calib';
        b.textContent = busy ? tr('校正中…') : tr('校正');
        b.title = tr('送 /context 量一次實際用量');
        const off = busy || typing;
        b.setAttribute('aria-disabled', off ? 'true' : 'false');
        const why = row(typing && !busy ? tr('輸入框有字，先送出或清空') : (L && L.server && !L.doubt && !busy ? tr('已讀伺服器實際用量，通常不用校正') : ''), '', 'ccm-ui-small' + (typing && !busy ? ' ccm-ui-warn' : ''));
        why.className += ' ccm-why';
        b.addEventListener('click', () => {
            if (off) return;
            const cid = (location.pathname.match(CHAT_RE) || [])[1], idx = state.last && state.last.calib ? state.last.calib.idx : -1;
            sendContext(tr('校正')).then(ok => { if (ok && cid) state.pendManual = { cid, idx, t: Date.now() }; });
        });
        act.append(why, b); // 說明靠左、按鈕靠右
        parts.push(act);
        parts.push(pauseSection());
        parts.push(...autoSections());
        panel.replaceChildren(...parts);
        if (keep && keep[0].isConnected) { keep[0].focus({ preventScroll: true }); keep[0].setSelectionRange(keep[1], keep[2]); }
        if (openForm && openForm.ta.isConnected) openForm.ta.scrollTop = openForm.scroll; // 重畫會讓輸入框失去焦點
    }
    // ── 6b. 面板的「自動續做」「自動交接」「自動允許授權」三段（mockup 1–3、6–7 區）──
    // 分段選項：選中 65×28、間距 16、框圓角 12、選中圓角 9
    function seg(items, cur, onPick, disabled, cols) {
        const box = document.createElement('div');
        box.className = 'ccm-seg';
        for (let k = items.length; k < (cols || 0); k++) { // 補足格數：佔位格在最左
            const ph = document.createElement('button'); ph.type = 'button'; ph.className = 'ccm-seg-ph'; ph.textContent = '--';
            ph.tabIndex = -1; ph.setAttribute('aria-hidden', 'true'); ph.setAttribute('aria-disabled', 'true'); box.append(ph);
        }
        for (const [v, label] of items) {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = label; b.dataset.v = String(v);
            const on = v === cur, off = disabled && disabled.includes(v);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (on) b.classList.add('ccm-raised'); // 選中格＝浮起來（跟按鈕同一個元件）
            if (off) b.setAttribute('aria-disabled', 'true');
            b.addEventListener('click', e => { e.stopPropagation(); if (!off && !on) onPick(v); });
            box.append(b);
        }
        return box;
    }
    function toggle(on, dis, onFlip, label) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'ccm-ui-sw'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on ? 'true' : 'false'); b.setAttribute('aria-label', label);
        if (dis) b.setAttribute('aria-disabled', 'true');
        b.append(document.createElement('span'));
        b.addEventListener('click', e => { e.stopPropagation(); if (!dis) onFlip(!on); });
        return b;
    }
    // 面板段落的小工具（全部套 UI_CSS 的 class）
    const uiDiv = (cls, txt) => { const x = document.createElement('div'); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; };
    const uiSmall = (txt, warn) => uiDiv('ccm-ui-small' + (warn ? ' ccm-ui-warn' : ''), txt);
    // v0.15.1：每段標題列同一個結構——標題靠左、狀態＋開關靠右，高度固定 28；有沒有開關，標題都對齊同一條左線（使用者：不整齊）
    const uiHead = (label, status, sw) => {
        const h = uiDiv('ccm-ui-head'), r = uiDiv('');
        r.append(uiDiv('ccm-ui-small ccm-status', status), sw || uiDiv('ccm-ui-sw-slot'));
        h.append(uiDiv('', label), r); return h;
    };
    const uiBtn = (txt, cls, onClick) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'ccm-ui-btn ccm-raised ' + cls; b.textContent = txt;
        b.addEventListener('click', e => { e.stopPropagation(); onClick(); }); return b;
    };
    // v0.9.0：自動觸發的總開關（跟 Tampermonkey 選單同一個狀態）。只關腳本自己動手的事，不用重新整理、不用停用腳本
    function pauseSection() {
        const on = !isPaused(), g = gate();
        const sec = uiDiv('ccm-ui-sec ccm-sec-pause');
        // v0.15.4：自動續做沒有自己的開關，標題段併進總開關（使用者 2026-12-15）；續做進度改在這裡的狀態字
        const L = state.last || {};
        const st = !on ? tr('已暫停') : !g && L.cid && otherBrowser(L.cid) ? tr('待命') : L.continuing ? tr('續做中・已自動 {n} 次', { n: L.autoN || 0 }) : tr('運作中');
        sec.append(uiHead(tr('自動觸發'), st, toggle(on, false, v => setPaused(!v), tr('自動觸發'))));
        sec.append(on ? uiSmall(tr('總開關：關掉後續做、交接、自動允許授權、補送、重置後繼續都會停著，打開後接著做；Tampermonkey 選單也能切換'))
                      : uiSmall(tr('所有自動動作都停著；每個分頁、重新整理後都維持暫停，要你自己打開'), true));
        if (on && g === 'stale') sec.append(uiSmall(tr('這串最後一則超過 {n} 天，腳本不自動；送出新訊息後恢復', { n: CFG.STALE_DAYS }), true));
        // v0.18.0：這邊沒動作時要看得出原因
        if (on && !g && L.cid && otherBrowser(L.cid)) sec.append(uiSmall(state.own.paused ? tr('最後一則是從 {b} 送的，那邊暫停中，這邊不接手', { b: state.own.br }) : tr('最後一則是從 {b} 送的，由那邊自動動作；{n} 分鐘沒動才由這邊接手', { b: state.own.br, n: CFG.TAKEOVER_MS / 60000 })));
        return sec;
    }
    function autoSections() {
        const o = opts(), L = state.last || {};
        const out = [];
        // 自動續做
        // v0.15.4：不再是獨立一段（沒有標題、分隔線），接在「自動觸發」底下；class 留著給測試找
        const s1 = uiDiv('ccm-sec-cont');
        s1.append(uiDiv('ccm-ui-label', tr('停止門檻')), uiSmall(tr('用量到這條線就亮紅燈、請 Claude 歸檔交接（自動交接開著時）；自動續做加上下一批會超過也停')));
        const t = uiDiv('ccm-ui-gap ccm-ui-ctl'); t.append(seg(THR_OPTS.map(v => [v, Math.round(v * 100) + '%']), o.thr, v => setOpt('thr', v))); s1.append(t);
        s1.append(uiDiv('ccm-ui-label', tr('停下來時')), uiSmall(tr('到門檻、連續自動 {n} 次時，請 Claude 做到哪裡再停', { n: CFG.CONT_MAX })));
        const u = uiDiv('ccm-ui-gap ccm-ui-ctl'); u.append(seg([['draft', tr('只記草稿')], ['archive', tr('先歸檔')], ['handoff', tr('歸檔交接')]], effOnStop(o), v => setOpt('onStop', v), null, 4)); s1.append(u); // 4 欄對齊上面的門檻
        out.push(s1);
        // 自動交接
        const s2 = uiDiv('ccm-ui-sec ccm-sec-handoff');
        const n = load('ahn', 0), canH = effOnStop(o) === 'handoff';
        const st = !o.autoHandoff || !canH ? tr('沒有開啟') : tr('已自動交接 {n} 次', { n });
        s2.append(uiHead(tr('自動交接'), st, toggle(o.autoHandoff && canH, !canH, v => setOpt('autoHandoff', v), tr('自動交接'))));
        s2.append(canH ? uiSmall(tr('用量到停止門檻、Claude 寫〔建議交接〕或自動續做停下時，自動請它歸檔交接；〔交接就緒〕出來後不管開關都會自動開新串'))
                       : uiSmall(tr('「停下來時」選「歸檔交接」才能自動交接'), true));
        // v0.9.0：手動強制換串（Claude 寫不了〔交接就緒〕時的退路）
        const fr = uiDiv('ccm-ui-row');
        fr.append(uiSmall(tr('Claude 寫不了交接時的退路：先自己複製開場白再按，不經過 Claude 直接開新對話串（會先確認）')), uiBtn(tr('強制換串'), 'ccm-force', forceHandover));
        s2.append(fr);
        if (state.forceMsg) s2.append(uiSmall(state.forceMsg, true));
        out.push(s2);
        const so = openingSection(); if (so) out.push(so);
        // 自動允許授權
        const s3 = uiDiv('ccm-ui-sec ccm-sec-allow');
        const cid = (location.pathname.match(CHAT_RE) || [])[1] || '';
        const logs = load('allowlog:' + cid, []);
        s3.append(uiHead(tr('自動允許授權'), tr('本串已代按 {n} 次', { n: logs.length }), toggle(o.autoAllow, false, v => setOpt('autoAllow', v), tr('自動允許授權'))));
        s3.append(uiSmall(tr('授權卡出現時，自動送卡片上的快捷鍵（有「一律允許此網站」就用它）；要你在對話裡親口同意的授權，腳本處理不了')));
        if (logs.length) {
            const lst = uiDiv('ccm-ui-small');
            (panel.__allLogs ? logs.slice().reverse() : logs.slice(-3).reverse()).forEach(x => lst.append(uiDiv('', x.time + ' ' + x.what)));
            s3.append(lst);
            if (logs.length > 3) {
                const more = document.createElement('button'); more.type = 'button'; more.className = 'ccm-ui-link'; more.textContent = panel.__allLogs ? tr('只顯示最近 3 筆') : tr('顯示全部');
                more.addEventListener('click', e => { e.stopPropagation(); panel.__allLogs = !panel.__allLogs; renderPanel(); });
                s3.append(more);
            }
        }
        out.push(s3);
        // 額度冷卻（v0.7.0：翻頁鐘併入＋重置後補送）
        const s4 = uiDiv('ccm-ui-sec ccm-sec-cool');
        const pd = load('pend:' + cid, null), C = TOOLS.cooldown, rs = C ? C.resetAt() : 0;
        const hm = ep => { const x = new Date(ep * 1000); return (x.getMonth() + 1) + '/' + x.getDate() + ' ' + String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
        const st4 = !pd ? tr('沒有待補送') : !o.autoResend ? tr('有 1 則沒送出（補送已關）') : rs * 1000 > Date.now() ? tr('待補送・{t} 後送', { t: hm(rs) }) : tr('待補送・等額度恢復');
        s4.append(uiHead(tr('重置後補送'), st4, toggle(o.autoResend, false, v => setOpt('autoResend', v), tr('額度重置後補送'))));
        s4.append(uiSmall(tr('額度用完時腳本自動送的訊息（〔自動〕、/context、交接請求）送不出去，等額度重置後再送一次；對話已經往下走就不送。被額度切斷的那一輪，重置後也會自動接著做')));
        if (pd) s4.append(uiSmall(tr('沒送出：') + pd.text.split('\n')[0].slice(0, 40)));
        if (state.resendLog) s4.append(uiSmall(state.resendLog.msg.slice(0, 50)));
        if (state.blockedNote && state.blockedNote.cid === cid) s4.append(uiSmall(tr('訊息送出後才被擋住、沒有回覆：重置後請自己按重試'), true));
        const or = uiDiv('ccm-ui-row');
        or.append(uiDiv('ccm-ui-small', tr('額度重置倒數')), uiBtn(tr('開啟倒數'), 'ccm-cool-open', () => { if (C) C.open().then(m => { state.coolMsg = m || ''; renderPanel(); }); }));
        s4.append(or);
        if (state.coolMsg) s4.append(uiSmall(state.coolMsg, true));
        out.push(s4);
        // 每則訊息的時間（v0.25.3）
        const sT = uiDiv('ccm-ui-sec ccm-sec-time');
        sT.append(uiHead(tr('顯示時間'), o.showTime ? tr('已顯示') : tr('沒有開啟'), toggle(o.showTime, false, v => setOpt('showTime', v), tr('顯示時間'))));
        sT.append(uiSmall(tr('每則訊息下面顯示幾點送出；Claude 的回覆顯示開始到做完的時間')));
        out.push(sT);
        // ── 語言（v0.17.0）：標題固定兩種語言都寫，選錯了也找得回來 ──
        const s5 = uiDiv('ccm-ui-sec ccm-sec-lang');
        s5.append(uiDiv('', '語言 Language'), uiSmall(tr('介面與腳本送出的文字用哪一種；Claude 寫的格式兩種都認得')));
        const lg = uiDiv('ccm-ui-gap ccm-ui-ctl'); lg.append(seg([['auto', tr('自動')], ['zh', '中文'], ['en', 'English']], o.lang, setLang, null, 4)); s5.append(lg);
        out.push(s5);
        if (hasGM) out.push(syncSection());
        const logSec = uiDiv('ccm-ui-sec ccm-sec-log');
        logSec.append(uiHead(tr('紀錄'), tr('最近 {n} 天', { n: LOG_CFG.DAYS })), uiSmall(tr('遇到問題時把這份給 Claude：工具什麼時候檢查、看到什麼、為什麼沒動作。不含對話內文')));
        const logRow = uiDiv('ccm-ui-row ccm-ui-end');
        logRow.append(uiBtn(tr('下載紀錄'), 'ccm-log-save', async () => {
            const a = document.createElement('a'), d = new Date(), z = n => String(n).padStart(2, '0');
            const name = 'claude-chat-tools-log_' + BROWSER + '_' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes());
            // 壓縮檔：純文字附件常會整份放進對話、佔掉用量；壓縮檔 Claude 可以先搜尋、只讀要看的幾行（使用者定 2026-12-30）
            const u = URL.createObjectURL(await zipOne(name + '.txt', await LOG.text(LOG_CFG.DAYS * 24)));
            a.href = u; a.download = name + '.zip'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
        }), uiBtn(tr('複製紀錄'), 'ccm-log-copy', async e => { const b = e && e.currentTarget, x = await LOG.text(LOG_CFG.DAYS * 24); let ok = true; try { await navigator.clipboard.writeText(x); } catch (y) { ok = false; } if (b) b.textContent = ok ? tr('已複製') : tr('複製失敗'); }));
        logSec.append(logRow); out.push(logSec);
        return out;
    }
    // ── 6c. 每則訊息下面的時間（v0.25.3，使用者定案 2026-12-30）──
    // 只寫屬性、用 CSS 的 ::after 畫，不放文字：watchTick 靠整頁 textContent 的字數判斷「這一輪寫完了沒」，
    // 放文字節點會改到字數；複製對話時也不會帶到。
    // 位置跟著網站自己的「訊息操作」那一排：平常那排是透明的、空著，時間就畫在那裡；那排出現時（滑鼠移上去、最後一則）讓到旁邊。
    // 位置要量：那排的寬度隨語言與按鈕數變，網站也沒有可靠的 class 可以掛。頁首膠囊的「不量寬度」是自己的元件，情況不同。
    const TIME = { TICK_MS: 1000, SCROLL_MS: 150, NEAR: 1, GAP: 10, OPEN_MIN: 0.05, GUESS_PAD: 40, HOVER_MS: 60 }; // NEAR＝畫面上下各多看幾個畫面高；GAP＝跟按鈕的距離（px）；GUESS_PAD＝使用者那邊按鈕寬度沒量過時多讓的（px）；HOVER_MS＝滑鼠移上去、按鈕放好後多久重量
    const z2 = n => String(n).padStart(2, '0');
    const hhmm = d => z2(d.getHours()) + ':' + z2(d.getMinutes());
    const mdOf = d => (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '/') + (d.getMonth() + 1) + '/' + d.getDate() + ' ';
    function timeText(x) {
        if (!x || !isFinite(x.at)) return '';
        const b = new Date(x.at);
        if (x.me || !isFinite(x.from) || x.from > x.at) return mdOf(b) + hhmm(b);
        const a = new Date(x.from), same = a.toDateString() === b.toDateString();
        if (same && hhmm(a) === hhmm(b)) return hhmm(b);
        return hhmm(a) + tr('～') + (same ? '' : mdOf(b)) + hhmm(b);
    }
    // 網頁上每一則是 role="article"，名稱是「第 3 則訊息，共 10 則」。長對話不一定全部都在網頁上，所以照編號對，不照順序數
    function artNo(a) {
        const n = (a.getAttribute('aria-label') || '').match(/\d+/g);
        return n && n.length === 2 && +n[0] >= 1 && +n[0] <= +n[1] ? [n[0] - 1, +n[1]] : null;
    }
    const seenAt = { cid: '', base: 0, at: {} }; // 剛送出、對話樹還沒讀到的那則：先用它出現的時間
    function timeRow(no, total) {
        const cid = curCid(), T = state.msgTimes;
        if (!T || T.cid !== cid) return null;
        // 空白訊息算不算一則要看網頁：總數跟哪一份一樣就用哪一份。兩份都比網頁長＝剛切換到別的分支，等重讀
        const L = T.vis.length === total ? T.vis : T.raw.length <= total ? T.raw : T.vis.length < total ? T.vis : null;
        if (!L) return null;
        if (seenAt.cid !== cid) Object.assign(seenAt, { cid, base: total, at: {} });
        if (total > seenAt.base) { for (let i = seenAt.base; i < total; i++) seenAt.at[i] = Date.now(); }
        seenAt.base = total;
        if (no < L.length) return L[no];
        const last = L[L.length - 1];
        return no === L.length && last && !last.me && seenAt.at[no] ? { me: true, at: seenAt.at[no] } : null;
    }
    const clearTime = a => { ['data-ccm-time', 'data-ccm-side', 'data-ccm-bar', 'data-ccm-rel'].forEach(k => a.removeAttribute(k)); ['--ccm-tx', '--ccm-tb', '--ccm-tw', '--ccm-tn'].forEach(k => a.style.removeProperty(k)); };
    const setA = (a, k, v) => { if (v == null) { if (a.hasAttribute(k)) a.removeAttribute(k); } else if (a.getAttribute(k) !== v) a.setAttribute(k, v); };
    const setV = (a, k, n) => { const v = Math.round(n) + 'px'; if (a.style.getPropertyValue(k) !== v) a.style.setProperty(k, v); };
    // 那一排現在看不看得到：網站用透明度或 visibility 藏，藏在哪一層不一定，所以一路乘上去
    function shownBar(el, stop) {
        let o = 1;
        if (getComputedStyle(el).visibility === 'hidden') return false;
        for (let x = el; x && x !== stop; x = x.parentElement) o *= +getComputedStyle(x).opacity;
        return o > TIME.OPEN_MIN;
    }
    function measureTime(a, me) {
        const bar = a.querySelector('[role="toolbar"]'); if (!bar) return null;
        const A = a.getBoundingClientRect(), box = q => [...bar.querySelectorAll(q)].map(x => x.getBoundingClientRect()).filter(q => q.width > 1 && q.height > 1);
        const btn = box('button'), all = box('*'); if (!btn.length || !A.width) return null;
        const L = Math.min(...all.map(q => q.left)), R = Math.max(...all.map(q => q.right)), open = shownBar(bar, a);
        // 最後一則的按鈕一直都在，但網站自己的「14 小時前」要滑鼠移上去才出現：只讓開現在看得到的
        const now = open ? [...bar.querySelectorAll('*')].filter(x => shownBar(x, a)).map(x => x.getBoundingClientRect()).filter(q => q.width > 1 && q.height > 1) : [];
        const tn = !now.length ? 0 : me ? R - Math.min(...now.map(q => q.left)) : Math.max(...now.map(q => q.right)) - L;
        return { tx: me ? A.right - R : L - A.left, tb: A.bottom - (btn[0].top + btn[0].bottom) / 2, tw: R - L + TIME.GAP, tn: tn + TIME.GAP, open };
    }
    // v0.25.4：網站只在最後一則先放好按鈕，其他訊息要等滑鼠移上去才放（2026-12-30 使用者回報、實機確認），等按鈕才量就會變成「移上去才出現時間」。
    // 沒有按鈕的，用同一邊量過的位置；使用者那邊還沒量過時，先用 Claude 那邊的高度、靠齊訊息泡泡的右邊。量到真的按鈕就換成真的
    const geo = { l: null, r: load('timeGeo', null) };
    function learnTime(side, m, w) {
        const g = geo[side];
        if (g && g.w === w && ['tx', 'tb', 'tw'].every(k => Math.abs(g[k] - m[k]) < 1)) return;
        geo[side] = { tx: m.tx, tb: m.tb, tw: m.tw, w };
        if (side === 'r') save('timeGeo', geo.r); // 使用者那邊要移上去才量得到，存起來下次開網頁就準
    }
    function guessTime(a, me) {
        const w = a.getBoundingClientRect().width, g = geo[me ? 'r' : 'l'];
        if (g && (g.w === w || !me)) return { ...g, tn: g.tw, open: false };
        const base = g || geo.l; if (!base) return null; // 一則都沒量過：先不畫，不猜
        const R = a.getBoundingClientRect().right, xs = [...a.querySelectorAll('*')].slice(0, 60).filter(x => !x.closest('button')).map(x => x.getBoundingClientRect()).filter(q => q.width > 20 && q.height > 8 && q.width < w - 1);
        return { tb: base.tb, tw: base.tw + (g ? 0 : TIME.GUESS_PAD), tx: xs.length ? R - Math.max(...xs.map(q => q.right)) : 0, tn: base.tw, open: false };
    }
    function paintTimes() {
        if (document.hidden) return; // 只是畫面，看不到時不用畫；自動判斷不靠這裡
        const on = opts().showTime && CHAT_RE.test(location.pathname);
        if (!on) { document.querySelectorAll('[data-ccm-time]').forEach(clearTime); return; }
        ensureUiCss();
        const H = innerHeight, job = [];
        for (const a of document.querySelectorAll('[role="article"],article')) {
            const n = artNo(a); if (!n) continue;
            const x = timeRow(n[0], n[1]), txt = timeText(x);
            if (!txt) { if (a.hasAttribute('data-ccm-time')) clearTime(a); continue; }
            const r = a.getBoundingClientRect(), side = x.me ? 'r' : 'l';
            if (!geo[side] || geo[side].w !== r.width) { const k = measureTime(a, x.me); if (k) learnTime(side, k, r.width); } // 最後一則常在畫面外，位置照樣要從它學
            if (r.bottom < -H * TIME.NEAR || r.top > H * (1 + TIME.NEAR)) continue; // 遠的先不量，捲到附近再畫
            const m = measureTime(a, x.me);
            if (m) learnTime(side, m, r.width);
            job.push([a, x, txt, m, m && getComputedStyle(a).position === 'static', a.matches(':hover,:focus-within')]);
        }
        for (const j of job) if (!j[3]) { j[3] = guessTime(j[0], j[1].me); j[4] = j[3] && getComputedStyle(j[0]).position === 'static'; }
        for (const [a, x, txt, m, stat, hov] of job) { // 先全部量完再一起寫，讀寫交錯會一直重算版面
            if (m) {
                if (stat) setA(a, 'data-ccm-rel', '');
                setV(a, '--ccm-tx', m.tx); setV(a, '--ccm-tb', m.tb); setV(a, '--ccm-tw', m.tw); setV(a, '--ccm-tn', m.tn);
                if (!hov) setA(a, 'data-ccm-bar', m.open ? '' : null);
            } else if (!a.style.getPropertyValue('--ccm-tb')) continue; // 還沒量到位置：先不畫，不猜
            setA(a, 'data-ccm-side', x.me ? 'r' : 'l'); setA(a, 'data-ccm-time', txt);
        }
    }
    const paintSafe = () => { try { paintTimes(); } catch (e) { state.timeErr = String(e).slice(0, 200); } };
    setInterval(paintSafe, TIME.TICK_MS);
    // 滑鼠移上去、網站才把按鈕放進來：馬上量一次，不等下一秒，免得時間疊在按鈕上
    addEventListener('pointerover', e => { const a = e.target && e.target.closest && e.target.closest('[data-ccm-time]'); if (a && !a.querySelector('[role="toolbar"]')) setTimeout(paintSafe, TIME.HOVER_MS); }, { capture: true, passive: true });
    { let t = 0; addEventListener('scroll', () => { if (!t) t = setTimeout(() => { t = 0; paintSafe(); }, TIME.SCROLL_MS); }, { capture: true, passive: true }); }

    // 面板開著時，輸入框打字／清空要即時反映到〔校正〕的停用狀態
    setInterval(() => {
        if (state.calibWait && (Date.now() - state.calibWait.t > 90000 || (state.last && state.last.calib && state.last.calib.idx > state.calibWait.idx))) { state.calibWait = null; renderPanel(); }
        const ed0 = document.querySelector(SEL.input), txt = ed0 ? ed0.innerText.trim() : '';
        if (txt !== state.inputText) { state.inputText = txt; state.inputAt = Date.now(); }
        { const cid = curCid(), C = TOOLS.cooldown, sa = cid ? load('sentAt:' + cid, 0) : 0; // v0.10.2：送出後被額度擋住＝這一輪被切斷
          if (sa && C && C.blocked() && Date.now() - sa < CFG.CUT_WINDOW_MS && load('cut:' + cid, 0) < sa) save('cut:' + cid, Date.now()); } // 重置後送出輸入框的字：要知道字多久沒變了（maybeResume）
        if (panel) { const ed = document.querySelector(SEL.input); const t = !!(ed && ed.innerText.trim()); if (t !== panel.__typing) { panel.__typing = t; renderPanel(); } }
    }, 500);

    // ── 7. 視窗底部燈帶：紅 ≥停止門檻 > 黃 ≥WARN_PCT > 藍 建議換串，一直呼吸 ──
    // 外層只管淡入淡出、內層只管上色與呼吸：呼吸會動 opacity，跟淡入淡出放同一個元素會互相打架。
    const STRIP = {
        blue:   { color: '#2979FF', white: 0.4,  alpha: 0.65 },
        yellow: { color: '#F2B705', white: 0.6,  alpha: 0.65 }, // mockup 定案
        red:    { color: '#FF0000', white: 0.28, alpha: 0.65 },
    };
    // v0.9.0 暫停自動觸發時：流光（漸層色帶沿燈條往右流、循環不斷，亮度不閃；使用者定，2026-12-02）。
    // 顏色深淺色各一組。
    // 原本就有燈號（紅／黃／藍）時，流光與燈號交替淡入淡出（SWAP_S 一輪），兩種狀態都看得到；系統開了「減少動態效果」就只顯示不動的漸層。
    // 結構：strip（淡入淡出）> a（燈號：交替）> a.inner（上色＋呼吸）；b（流光：交替＋裁切）> b.inner（寬 200%、往左平移一半＝無縫循環）。
    // 呼吸、交替、淡入淡出各自動 opacity，放不同層才不會互相蓋掉。
    const FLOW = { dark: ['#3DF0D2', '#4FA3FF', '#A98BFF', '#FF7AC8'], light: ['#00A896', '#2B74E8', '#7E55EA', '#DB3E97'] };
    const FLOW_S = 4;   // 流光走完一輪的秒數
    const SWAP_S = 6;   // 流光與燈號交替一輪的秒數（各約一半，淡入淡出各約 0.6 秒）
    let strip = null;
    function renderStrip(kind) {
        if (!strip) {
            const st = document.createElement('style');
            st.textContent = '@keyframes ccmBreathe{0%,100%{opacity:.35}50%{opacity:1}}'
                + '@keyframes ccmFlow{from{transform:translateX(0)}to{transform:translateX(-50%)}}'
                + '@keyframes ccmSwapA{0%,40%{opacity:1}50%,90%{opacity:0}100%{opacity:1}}'
                + '@keyframes ccmSwapB{0%,40%{opacity:0}50%,90%{opacity:1}100%{opacity:0}}';
            (document.head || document.documentElement).append(st);
            strip = document.createElement('div');
            strip.className = 'ccm-strip';
            strip.style.cssText = 'position:fixed;left:0;bottom:0;width:100%;height:4px;z-index:2147483000;pointer-events:none;opacity:0;transition:opacity 180ms ease';
            const a = document.createElement('div'); a.className = 'ccm-strip-a'; a.append(document.createElement('div'));
            const b = document.createElement('div'); b.className = 'ccm-strip-b'; b.append(document.createElement('div'));
            strip.append(a, b);
            document.body.append(strip);
        }
        const paused = isPaused() && !isOldTitle() && CHAT_RE.test(location.pathname);
        strip.dataset.kind = kind || '';
        strip.dataset.paused = paused ? '1' : '';
        if (!kind && !paused) { strip.style.opacity = '0'; return; }
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const [a, b] = strip.children, both = !!kind && paused && !still;
        const lay = 'position:absolute;left:0;top:0;width:100%;height:100%;';
        if (kind) {
            const c = STRIP[kind], rgb = c.color.match(/\w\w/g).map(h => parseInt(h, 16)).join(',');
            a.firstChild.style.cssText = 'height:100%;width:100%;background:' + c.color + ';animation:ccmBreathe 1.4s ease-in-out infinite;'
                + 'box-shadow:0 0 7px 1.4px rgba(255,255,255,' + c.white + '),0 0 9.8px 2.8px rgba(' + rgb + ',' + c.alpha + ')';
        }
        a.style.cssText = lay + 'display:' + (kind && (!paused || both) ? 'block' : 'none') + ';' + (both ? 'animation:ccmSwapA ' + SWAP_S + 's ease-in-out infinite' : '');
        if (paused) {
            const pal = FLOW[isDark() ? 'dark' : 'light'], g = [...pal, ...pal, pal[0]].join(','); // 兩輪顏色＋接回第一色：平移一半剛好接上，看不到接縫
            const rgb = pal[1].match(/\w\w/g).map(h => parseInt(h, 16)).join(',');
            b.firstChild.style.cssText = 'height:100%;width:200%;background:linear-gradient(90deg,' + g + ');' + (still ? '' : 'animation:ccmFlow ' + FLOW_S + 's linear infinite');
            b.style.cssText = lay + 'overflow:hidden;box-shadow:0 0 7px 1.4px rgba(255,255,255,.3),0 0 9.8px 2.8px rgba(' + rgb + ',.55);' + (both ? 'animation:ccmSwapB ' + SWAP_S + 's ease-in-out infinite' : '');
        } else b.style.cssText = lay + 'display:none';
        strip.style.opacity = '1';
    }
    function setTxt(t) { const x = el.querySelector('.ccm-txt'); if (x) { if (x.textContent !== t) x.textContent = t; } else el.textContent = t; }
    function paint(level) {
        el.dataset.level = level;
        pill(el, false, level); // 字色、圓點色、外框色都由 data-tone 決定（UI_CSS）
    }

    // 換頁（單頁應用）時重新整理顯示
    let lastPath = '';
    state.pageAt = Date.now();
    // v0.15.0：網站切換深淺色主題時，頁首兩顆與面板的 .ccm-dark 要跟上（改寫實測時發現：之前只在重算時才換）
    let lastDark = null;
    setInterval(() => { const dk = isDark(); if (dk !== lastDark) { lastDark = dk; if (el && el.isConnected) render(); const hb = document.querySelector('.cho-btn'); if (hb) hb.classList.toggle('ccm-dark', dk); renderPanel(); } }, 1000);
    setInterval(() => { if (location.pathname !== lastPath) { lastPath = location.pathname; state.last = null; state.pageAt = Date.now(); render(); if (CHAT_RE.test(lastPath)) scheduleRefresh(); } }, 1000);
    // ── 8. 送出時在訊息尾端附用量標記：[ctx 47%・47.2萬・Firefox] ──
    // Claude 在 claude.ai 遠端工作階段看不到 hook、也送不了 /context；附在使用者訊息裡是它每輪唯一讀得到的地方。
    // 做法：攔下送出（Enter、送出鈕）→ 游標移到尾端、新段落插入標記 → 下一格再按一次送出鈕（帶旗標放行）。
    // 不在攔截當下直接放行：ProseMirror 讀 DOM 變動是非同步的，同一個事件裡送出可能送到加標記前的內容。
    // 以 / 開頭的不加（/context 這類本機指令，加了會變成一般訊息）；已經有標記、還沒有估算值時也不加。
    let passSend = false;
    // v0.18.0：多附瀏覽器與暫停（TAG_RE 在第 0b 節）：[ctx 47%・47.2萬・Firefox・暫停]
    function tagText() {
        const L = state.last, en = TOOLS.lang() === 'en', sep = en ? ' · ' : '・'; if (!L) return '';
        return '[ctx ' + [Math.round(L.pct * 100) + '%', en ? Math.round(L.C / 1e3) + 'k' : (L.C / 1e4).toFixed(1) + '萬', BROWSER].concat(isPaused() ? [en ? 'paused' : '暫停'] : []).join(sep) + ']';
    }
    function shouldTag(ed) {
        if (!CFG.TAG_ON_SEND || passSend || state.autoPending || !ed || !CHAT_RE.test(location.pathname)) return false;
        if (isOldTitle()) return false; // v0.9.0：已交接的舊串只是翻資料，用量沒有意義，不附標記
        const t = ed.innerText.trim();
        return !!t && !t.startsWith('/') && !TAG_RE.test(t) && !!tagText();
    }
    function tagAndSend(ed) {
        ed.focus();
        const sel = getSelection(); sel.selectAllChildren(ed); sel.collapseToEnd();
        document.execCommand('insertText', false, '\n' + tagText());
        setTimeout(() => {
            const btn = document.querySelector(SEL.send);
            if (!btn) { state.err = tr('用量標記：找不到送出鈕（標記已加在輸入框，請手動送出）'); render(); return; }
            passSend = true; try { btn.click(); } finally { passSend = false; }
        }, 60);
    }
    // v0.10.2：記下這串最後一次送出的時間（使用者、腳本都算）；之後出現額度用完就知道這一輪被切斷
    function noteSend(ed) { const cid = curCid(); if (cid && ed && ed.innerText.trim() && !ed.innerText.trim().startsWith('/')) {
        save('sentAt:' + cid, Date.now());
        const m = ed.innerText.match(TAG_RE); if (m) save('told:' + cid, parseInt(m[0].slice(5), 10) / 100);   // 這則帶標記：Claude 會讀到這個數字
    } }
    document.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return; // 輸入法選字中的 Enter 不算送出
        const ed = e.target && e.target.closest && e.target.closest(SEL.input);
        noteSend(ed);
        if (!shouldTag(ed)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        tagAndSend(ed);
    }, true);
    document.addEventListener('click', e => {
        const btn = e.target && e.target.closest && e.target.closest(SEL.send);
        if (!btn) return;
        const ed = document.querySelector(SEL.input);
        noteSend(ed);
        if (!shouldTag(ed)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        tagAndSend(ed);
    }, true);

    // 框架重繪頁首後補插（節流）
    let mountTimer = null;
    new MutationObserver(() => {
        if (mountTimer) return;
        mountTimer = setTimeout(() => { mountTimer = null; try { const split = TOOLS.hdr().bar; if (split && (!el || !split.contains(el))) render(); } catch (e) { console.log(tr('[ClaudeChatTools] 掛標籤失敗'), e); } }, 300);
    }).observe(document, { childList: true, subtree: true }); // 觀察 document 本身：Chromium 在 document-start 時 documentElement 可能還是 null，observe 會丟例外、後面的程式整段不跑（測試實測）
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, { once: true }); else render();
    console.log(tr('[ClaudeChatTools] 用量模組已載入'));
    })();

    // ════════ 模組二：/context 方格圖════════
    whenReady(function () {

  const CARD_CLASS = 'cug-card';
  const ROOT_ATTR = 'data-cug-root';
  const OPEN_ATTR = 'data-cug-open';   // 第二層：原始資料
  const EXP_ATTR = 'data-cug-expanded'; // 第一層：方格圖（v1.1.0 起預設收起）
  const CELLS = 100;
  const COMPACT_DROP_RATIO = 0.3; // Messages 比上一次少 30% 以上，視為可能已壓縮

  // 方格內的分類（依示意圖順序），deferred 不計入總量，另列
  const CATS = [
    { key: 'System prompt',            color: '#9a9690' },
    { key: 'System tools',             color: '#6e8fb8' },
    { key: 'MCP tools',                color: '#3bb3c3' },
    { key: 'MCP server instructions',  color: '#2a8f9c' },
    { key: 'Memory files',             color: '#e07a5f' },
    { key: 'Skills',                   color: '#e5a823' },
    { key: 'Messages',                 color: '#a98be0' },
    { key: 'Free space',               color: null, kind: 'free' },
    { key: 'Autocompact buffer',       color: null, kind: 'buffer' },
  ];

  // ---------- 解析 ----------

  function parseTokens(s) {
    const m = String(s).trim().match(/^~?([\d.,]+)\s*([km]?)$/i);
    if (!m) return NaN;
    const n = parseFloat(m[1].replace(/,/g, ''));
    const u = m[2].toLowerCase();
    return u === 'k' ? n * 1e3 : u === 'm' ? n * 1e6 : n;
  }

  function fmtTokens(n) {
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm';
    if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }

  // 文字解析：同時相容「渲染後的表格」（innerText 以 Tab 分隔）與「原始 Markdown」（以 | 分隔）
  function parseContextText(text) {
    const head = text.match(/Tokens:\**\s*([\d.,]+\s*[km]?)\s*\/\s*([\d.,]+\s*[km]?)\s*\(([\d.]+)%\)/i);
    if (!head) return null;
    const model = (text.match(/Model:\**\s*([^\s|]+)/i) || [])[1] || '';
    const start = text.search(/Estimated usage by category/i);
    if (start < 0) return null;
    const rest = text.slice(start);
    const end = rest.slice(1).search(/\n\s*#{0,3}\s*(MCP Tools|Skills|Memory files)\s*\n/i);
    const block = end >= 0 ? rest.slice(0, end + 1) : rest;

    const rows = {};
    for (const line of block.split('\n')) {
      const m = line.match(/^\s*\|?\s*([A-Za-z][A-Za-z ()]*?)\s*[|\t]\s*(~?[\d.,]+\s*[km]?)\s*[|\t]\s*([\d.]+)%/i);
      if (!m) continue;
      rows[m[1].trim()] = { tokens: parseTokens(m[2]), pct: parseFloat(m[3]), pctText: m[3] };
    }
    if (!rows['Free space']) return null;
    return {
      model,
      used: parseTokens(head[1]),
      total: parseTokens(head[2]),
      usedPct: parseFloat(head[3]),
      rows,
    };
  }

  // 最大餘數法分配 100 格；不到半格的分類不畫，只留在圖例
  function allocateCells(data) {
    const items = CATS.filter(c => data.rows[c.key]).map(c => {
      const exact = data.rows[c.key].pct;
      return { cat: c, exact, n: Math.floor(exact), rem: exact - Math.floor(exact) };
    });
    let left = CELLS - items.reduce((s, i) => s + i.n, 0);
    const order = items.slice().sort((a, b) => b.rem - a.rem);
    for (let i = 0; left > 0 && i < order.length; i++, left--) order[i].n++;
    for (let i = order.length - 1; left < 0 && i >= 0; i--) {
      if (order[i].n > 0) { order[i].n--; left++; }
    }
    return items;
  }

  // ---------- DOM 建構（不用 innerHTML，相容 Trusted Types） ----------

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function deltaSpan(cur, prev) {
    if (prev == null) return null;
    const d = cur - prev;
    if (Math.abs(d) < 50) return el('span', 'cug-delta cug-zero', '±0');
    return el('span', 'cug-delta ' + (d > 0 ? 'cug-up' : 'cug-down'), (d > 0 ? '+' : '−') + fmtTokens(Math.abs(d)));
  }

  function buildCard(data, prev, root) {
    const card = el('div', CARD_CLASS);
    // v1.1.0：/context 之後會由用量模組自動送，每次都攤開會佔掉對話版面，所以預設只剩一顆按鈕（使用者定案）。
    // 兩層：〔顯示用量詳細資料〕→ 方格圖；方格圖底下〔顯示原始資料〕→ 原文。狀態記在 root 上，卡片重建時不會跑掉。
    const expand = el('button', 'cug-expand');
    expand.type = 'button';
    const detail = el('div', 'cug-detail');

    const header = el('div', 'cug-header');
    const title = el('div', 'cug-title');
    title.appendChild(el('span', 'cug-total', fmtTokens(data.used) + ' / ' + fmtTokens(data.total)));
    title.appendChild(el('span', 'cug-pct', data.usedPct + '%'));
    const dUsed = prev ? deltaSpan(data.used, prev.used) : null;
    if (dUsed) title.appendChild(dUsed);
    header.appendChild(title);
    if (data.model) header.appendChild(el('div', 'cug-model', data.model));
    detail.appendChild(header);

    if (prev && prev.rows['Messages'] && data.rows['Messages'] &&
        data.rows['Messages'].tokens < prev.rows['Messages'].tokens * (1 - COMPACT_DROP_RATIO)) {
      detail.appendChild(el('div', 'cug-note', tr('與上一次相比 Messages 大幅減少，中間可能發生過壓縮')));
    }

    const body = el('div', 'cug-body');
    const grid = el('div', 'cug-grid');
    for (const it of allocateCells(data)) {
      for (let i = 0; i < it.n; i++) {
        const cell = el('div', 'cug-cell' + (it.cat.kind ? ' cug-' + it.cat.kind : ''));
        if (it.cat.color) cell.style.background = it.cat.color;
        cell.title = it.cat.key;
        grid.appendChild(cell);
      }
    }
    body.appendChild(grid);

    const legend = el('div', 'cug-legend');
    for (const c of CATS) {
      const r = data.rows[c.key];
      if (!r) continue;
      const row = el('div', 'cug-row');
      const sw = el('span', 'cug-swatch' + (c.kind ? ' cug-' + c.kind : ''));
      if (c.color) sw.style.background = c.color;
      row.appendChild(sw);
      row.appendChild(el('span', 'cug-name', c.key));
      row.appendChild(el('span', 'cug-num', fmtTokens(r.tokens)));
      row.appendChild(el('span', 'cug-num cug-dim', r.pctText + '%'));
      const pr = prev && prev.rows[c.key];
      const d = pr ? deltaSpan(r.tokens, pr.tokens) : null;
      row.appendChild(d || el('span', 'cug-delta'));
      legend.appendChild(row);
    }
    const deferred = Object.keys(data.rows).filter(k => /deferred/i.test(k));
    if (deferred.length) {
      legend.appendChild(el('div', 'cug-foot',
        tr('未計入總量：') + deferred.map(k => k + ' ' + fmtTokens(data.rows[k].tokens)).join(tr('、'))));
    }
    body.appendChild(legend);
    detail.appendChild(body);

    const toggle = el('button', 'cug-toggle');
    toggle.type = 'button';
    const sync = () => {
      const exp = root.getAttribute(EXP_ATTR) === '1';
      const open = root.getAttribute(OPEN_ATTR) === '1';
      expand.textContent = exp ? tr('隱藏用量詳細資料') : tr('顯示用量詳細資料');
      toggle.textContent = open ? tr('隱藏原始資料') : tr('顯示原始資料');
    };
    expand.addEventListener('click', () => {
      const exp = root.getAttribute(EXP_ATTR) === '1';
      root.setAttribute(EXP_ATTR, exp ? '0' : '1');
      if (exp) root.setAttribute(OPEN_ATTR, '0'); // 收起第一層時第二層一起收
      sync();
    });
    toggle.addEventListener('click', () => {
      root.setAttribute(OPEN_ATTR, root.getAttribute(OPEN_ATTR) === '1' ? '0' : '1');
      sync();
    });
    detail.appendChild(toggle);
    card.appendChild(expand);
    card.appendChild(detail);
    card.cugSync = sync;
    return card;
  }

  // ---------- 找出 /context 回覆 ----------

  // 從「Context Usage」標題往上找，直到同一容器也含有分類表
  function findRoots() {
    const roots = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        return /^(#+\s*)?Context Usage$/.test(n.nodeValue.trim()) && !(n.parentElement && n.parentElement.closest('.' + CARD_CLASS))
          ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    let n;
    while ((n = walker.nextNode())) {
      let e = n.parentElement;
      for (let depth = 0; e && e !== document.body && depth < 8; depth++, e = e.parentElement) {
        const t = e.textContent;
        if (/Estimated usage by category/i.test(t) && /Free space/i.test(t)) {
          if (!roots.includes(e)) roots.push(e);
          break;
        }
      }
    }
    // 只留最內層的容器
    return roots.filter(r => !roots.some(o => o !== r && r.contains(o)));
  }

  const cache = new WeakMap(); // root → { text, data }

  function process() {
    const roots = findRoots();
    let prev = null;
    for (const root of roots) {
      const text = root.innerText || root.textContent;
      let entry = cache.get(root);
      if (!entry || entry.text !== text) {
        // 收合後 innerText 只剩按鈕的字、解析不到：沿用上次的資料，不然之後的重畫（換語言、跟上一次比的差額）都拿不到
        entry = { text, data: parseContextText(text) || (entry && entry.data) };
        cache.set(root, entry);
      }
      const data = entry.data;
      if (!data) continue;

      const prevKey = TOOLS.lang() + (prev ? JSON.stringify(prev.rows) : ''); // 換語言也要重畫
      const existing = root.querySelector(':scope > .' + CARD_CLASS);
      if (!existing || existing.dataset.prev !== prevKey) {
        if (existing) existing.remove();
        const card = buildCard(data, prev, root);
        card.dataset.prev = prevKey;
        root.insertBefore(card, root.firstChild);
      }
      root.setAttribute(ROOT_ATTR, '1');
      if (!root.hasAttribute(OPEN_ATTR)) root.setAttribute(OPEN_ATTR, '0');
      if (!root.hasAttribute(EXP_ATTR)) root.setAttribute(EXP_ATTR, '0');
      const card = root.querySelector(':scope > .' + CARD_CLASS);
      if (card && card.cugSync) card.cugSync();
      prev = data;
    }
  }

  // ---------- 樣式 ----------

  function injectStyle() {
    const css = `
[${ROOT_ATTR}][${OPEN_ATTR}="0"] > :not(.${CARD_CLASS}),
[${ROOT_ATTR}][${EXP_ATTR}="0"] > :not(.${CARD_CLASS}) { display: none !important; }
/* 收起時只剩按鈕：卡片不畫底色、框線、內距 */
[${ROOT_ATTR}][${EXP_ATTR}="0"] > .${CARD_CLASS} { background: transparent !important; border-color: transparent !important; box-shadow: none !important; padding: 0 !important; }
[${ROOT_ATTR}][${EXP_ATTR}="0"] > .${CARD_CLASS} .cug-detail { display: none; }
.${CARD_CLASS} {
  --cug-bg: #faf9f6; --cug-border: rgba(0,0,0,.10); --cug-fg: #2b2a28; --cug-dim: #85827c;
  --cug-empty: rgba(0,0,0,.14); --cug-up: #c2410c; --cug-down: #15803d;
  box-sizing: border-box; margin: 4px 0 12px; padding: 14px 16px 12px;
  background: var(--cug-bg); color: var(--cug-fg);
  border: 1px solid var(--cug-border); border-radius: 12px;
  box-shadow: 0 1px 3px rgba(0,0,0,.06);
  font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.${CARD_CLASS} * { box-sizing: border-box; }
html.dark .${CARD_CLASS}, html[data-mode="dark"] .${CARD_CLASS}, html[data-theme="dark"] .${CARD_CLASS} {
  --cug-bg: #2a2a2e; --cug-border: rgba(255,255,255,.16); --cug-fg: #ecebe8; --cug-dim: #9b9893;
  --cug-empty: rgba(255,255,255,.16); --cug-up: #fb923c; --cug-down: #4ade80;
  box-shadow: 0 2px 8px rgba(0,0,0,.35);
}
@media (prefers-color-scheme: dark) {
  html:not(.light):not([data-mode="light"]):not([data-theme="light"]) .${CARD_CLASS} {
    --cug-bg: #2a2a2e; --cug-border: rgba(255,255,255,.16); --cug-fg: #ecebe8; --cug-dim: #9b9893;
    --cug-empty: rgba(255,255,255,.16); --cug-up: #fb923c; --cug-down: #4ade80;
  }
}
.cug-header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 10px; flex-wrap: wrap; }
.cug-title { display: flex; align-items: baseline; gap: 10px; }
.cug-total { font-size: 15px; font-weight: 600; }
.cug-pct, .cug-model, .cug-dim { color: var(--cug-dim); }
.cug-note { margin: -4px 0 10px; font-size: 12px; color: var(--cug-up); }
.cug-body { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; }
.cug-grid { display: grid; grid-template-columns: repeat(10, 18px); grid-auto-rows: 18px; gap: 4px; flex: none; }
.cug-cell { border-radius: 4px; }
.cug-free { border: 1px solid var(--cug-empty); background: transparent; }
.cug-buffer { border: 1px dashed var(--cug-dim);
  background: repeating-linear-gradient(45deg, transparent 0 3px, var(--cug-empty) 3px 5px) !important; }
.cug-legend { display: grid; grid-template-columns: 14px auto auto auto auto; column-gap: 10px; row-gap: 5px; align-items: center; min-width: 0; }
.cug-row { display: contents; }
.cug-swatch { width: 14px; height: 14px; border-radius: 3px; }
.cug-num { text-align: right; }
.cug-delta { text-align: right; font-size: 12px; min-width: 3em; }
.cug-up { color: var(--cug-up); }
.cug-down { color: var(--cug-down); }
.cug-zero { color: var(--cug-dim); }
.cug-foot { grid-column: 1 / -1; margin-top: 6px; font-size: 12px; color: var(--cug-dim); }
.cug-expand, .cug-toggle {
  margin-top: 12px; padding: 4px 10px; font: inherit; font-size: 12px; cursor: pointer;
  color: var(--cug-dim); background: transparent; border: 1px solid var(--cug-border); border-radius: 6px;
}
.cug-expand { margin-top: 0; }
[${ROOT_ATTR}][${EXP_ATTR}="1"] > .${CARD_CLASS} .cug-expand { margin-bottom: 12px; }
.cug-expand:hover, .cug-toggle:hover { color: var(--cug-fg); border-color: var(--cug-dim); }
`;
    const s = document.createElement('style');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }

  // ---------- 啟動與監看 ----------

  injectStyle();
  // 節流：頁面持續變動時，最多每 500ms 仍保證處理一次（純 debounce 會被無限延後）
  let timer = 0;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; process(); }, 500);
  };
  new MutationObserver(muts => {
    // 忽略自己插入卡片造成的變動
    for (const m of muts) {
      const t = m.target;
      if (t.nodeType === 1 && t.closest && t.closest('.' + CARD_CLASS)) continue;
      schedule();
      return;
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  process();
    });

    // ════════ 模組三：交接對話串════════
    whenReady(function () {

  const VERSION = TOOLS_VERSION;
  const TAG = '[CHO]';
  const log = (...a) => console.log(TAG, ...a);

  // 依賴 claude.ai DOM 的選擇器集中在這裡；網站改版只改這一份。（2026-11-11 實測結構）
  const SEL = {
    header: '[data-testid="chat-header"]',
    titleSplit: '[data-testid="session-title-split"]',
    titleBtn: 'h2 button',                           // aria-label =「<名稱>，重新命名工作階段」，點了直接進入改名
    moreBtn: 'button[aria-haspopup="menu"]',          // 標題旁的 ⌄
    renameMenuItem: '[data-testid="rename-session-trigger"]', // ⌄ 選單裡的「重新命名」（備援路徑）
    nameInput: 'input[data-testid="name-session"]',
    projectLink: 'a[href^="/project/"]',              // 只在 header 裡找，不碰側欄
    chatInput: '[data-testid="chat-input"]',          // contenteditable 編輯器
    sendBtn: ['button[data-testid="chat-input-send"]', '[data-cds-part="send-slot"] button'],
  };

  // 時間參數（ms）
  const POLL_MS = 200;               // 等待元素時的輪詢間隔
  const WAIT_ELEMENT_MS = 5000;      // 等一個元素出現的上限
  const WAIT_NEW_CHAT_MS = 30000;    // 送出後等網址變成新對話的上限
  const TITLE_CHANGED_STABLE_MS = 3000;  // 自動標題變過一次之後，要連續不變這麼久才算定案
  const TITLE_UNCHANGED_STABLE_MS = 20000; // 標題從頭到尾沒變時，等這麼久就當作定案
  const WAIT_TITLE_MAX_MS = 90000;   // 等自動標題的總上限
  const RECHECK_AFTER_RENAME_MS = 5000;  // 改完新對話名稱後，隔這麼久再確認沒被自動標題蓋掉
  const SYNC_THROTTLE_MS = 500;      // 掛按鈕的節流間隔（claude.ai DOM 一直有小變動，不能用 debounce）

  const RESTORE_KEY = 'cho-restore'; // sessionStorage：還原舊名稱時，整頁回到舊對話後要做的事

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const CHAT_PATH_RE = /^\/chat\/[0-9a-f-]{36}/;

  async function waitFor(fn, timeout = WAIT_ELEMENT_MS, what = '元素') {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() - t0 > timeout) throw new Error(tr('等不到{what}（{n} 秒）', { what: tr(what), n: timeout / 1000 }));
      await sleep(POLL_MS);
    }
  }

  // ---------- 名稱規則 ----------
  // 去掉開頭所有 (old)；結尾 _V<數字> 才算版本號，沒有就當 _V1。
  function computeNames(current) {
    const base = current.replace(/^(\(old\)\s*)+/, '').trim();
    const m = base.match(/^(.*)_V(\d+)$/);
    const stem = m ? m[1] : base;
    const n = m ? parseInt(m[2], 10) : 1;
    return { oldName: `(old)${stem}_V${n}`, newName: `${stem}_V${n + 1}` };
  }

  // ---------- 讀頁面 ----------
  const q = (root, s) => (root ? root.querySelector(s) : null);
  const getSplit = () => TOOLS.hdr().bar;
  const getTitleBtn = () => TOOLS.hdr().title;
  const getTitle = () => {
    const b = getTitleBtn();
    return b ? b.textContent.trim() : '';
  };
  const getProjectLink = () => TOOLS.hdr().project;
  const findSendBtn = () => {
    for (const s of SEL.sendBtn) {
      const b = document.querySelector(s);
      if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') return b;
    }
    return null;
  };

  // ---------- 動作 ----------
  function pressEnter(el) {
    for (const type of ['keydown', 'keypress', 'keyup']) {
      el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    }
  }

  // React 管的 input：要用原生 setter 改值再發 input 事件，React 才認得。
  function setInputValue(input, v) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // v0.10.7：新版頁面（2026-12-09 實機「卡在 1/4」）點標題後的改名框沒有 data-testid="name-session"。
  // 改成也認「點完標題後拿到焦點的輸入框」，或頁首原本位置（main、不在訊息裡）新出現的文字輸入框。
  const findNameInput = () => {
    // v0.10.8：實機（2026-12-09 Claude in Chrome 讀無障礙樹）點標題後出現的是 textbox「名稱」
    const a = document.querySelector(SEL.nameInput) || [...document.querySelectorAll('input[aria-label]')].find(i => /^(名稱|名称|name)$/i.test(i.getAttribute('aria-label')) && !i.closest('article'));
    if (a) return a;
    const f = document.activeElement;
    if (f && (f.tagName === 'INPUT' || f.tagName === 'TEXTAREA') && f.closest('main') && !f.closest('article') && !f.closest(SEL.chatInput)) return f;
    return [...document.querySelectorAll('main input[type="text"], main input:not([type])')].find(i => !i.closest('article') && i.offsetParent) || null;
  };
  async function renameCurrent(name) {
    if (getTitle() === name) return;
    const h0 = TOOLS.hdr();               // 點標題之前先記下：點了之後標題按鈕會變成輸入框，再找就找不到 ⌄
    let input = findNameInput();
    if (!input) {
      const tb = h0.title;
      if (!tb) throw new Error(tr('找不到標題按鈕'));
      tb.click();
      input = await waitFor(findNameInput, 2000, '改名輸入框').catch(() => null);
    }
    if (!input) {
      // 備援：⌄ 選單 → 重新命名
      const more = h0.more && h0.more.isConnected ? h0.more : TOOLS.hdr().more;
      if (!more) throw new Error(tr('找不到標題旁的 ⌄ 按鈕'));
      more.click();
      const item = await waitFor(() => document.querySelector(SEL.renameMenuItem), WAIT_ELEMENT_MS, '選單的「重新命名」');
      item.click();
      input = await waitFor(findNameInput, WAIT_ELEMENT_MS, '改名輸入框');
    }
    input.focus();
    setInputValue(input, name);
    pressEnter(input);
    try {
      await waitFor(() => getTitle() === name, WAIT_ELEMENT_MS, '標題變成新名稱');
    } catch (e) {
      // Enter 沒生效時，試一次失焦送出
      const still = findNameInput();
      if (still) still.blur();
      await waitFor(() => getTitle() === name, WAIT_ELEMENT_MS, tr('標題變成「{name}」', { name }));
    }
  }

  const norm = (s) => s.replace(/\s+/g, '');

  // 選取編輯器全部內容再刪除：走編輯器自己的刪除流程（beforeinput），框架的內部狀態才會跟著清空。
  function clearEditor(ed) {
    ed.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('delete', false);
  }

  // 回傳輸入框原本的內容（沒有就是空字串）。原本的內容先存起來再清空，
  // 不然交接文字會接在使用者之前打了沒送出的字後面（2026-11-11 實測：殘留的 x 接在開頭）。
  async function fillComposer(text) {
    const ed = await waitFor(() => document.querySelector(SEL.chatInput), WAIT_ELEMENT_MS, '輸入框');
    ed.focus();
    const prevDraft = (ed.innerText || '').replace(/\n+$/, '').trim() ? (ed.innerText || '').replace(/\n+$/, '') : '';
    if (prevDraft) {
      log(tr('輸入框原本有內容，先存起來再清空：'), prevDraft.slice(0, 40));
      clearEditor(ed);
      await sleep(300);
      if (norm(ed.innerText || '')) throw new Error(tr('清不掉輸入框原本的內容'));
    }
    const head = norm(text).slice(0, 30);
    // 要「以交接文字開頭」才算成功；只檢查包含，殘留字接在前面時會誤判成功
    const ok = () => norm(ed.innerText || '').startsWith(head);
    // 1) 模擬貼上：編輯器框架自己處理貼上，最像使用者操作
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (e) {
      log(tr('模擬貼上失敗，改用 insertText：'), e);
    }
    await sleep(300);
    if (!ok()) {
      // 2) 備援：insertText
      ed.focus();
      document.execCommand('insertText', false, text);
      await sleep(300);
    }
    if (!ok()) throw new Error(tr('交接文字填不進輸入框'));
    return { ed, prevDraft };
  }

  async function send(ed) {
    const btn = await waitFor(findSendBtn, 3000, '送出按鈕').catch(() => null);
    if (btn) btn.click();
    else {
      log(tr('找不到送出按鈕，改按 Enter'));
      pressEnter(ed);
    }
  }

  // 新對話送出後 Claude 會自動取標題；太早改名會被蓋掉。
  // 定案條件：標題變過一次且之後連續 TITLE_CHANGED_STABLE_MS 不變；或從頭到尾沒變滿 TITLE_UNCHANGED_STABLE_MS。
  async function waitTitleSettled(onTick) {
    const t0 = Date.now();
    let first = null, last = null, lastChange = Date.now(), changed = false;
    for (;;) {
      const t = getTitle();
      if (t) {
        if (first === null) { first = t; last = t; lastChange = Date.now(); }
        else if (t !== last) { last = t; lastChange = Date.now(); changed = true; }
        const still = Date.now() - lastChange;
        if (changed && still >= TITLE_CHANGED_STABLE_MS) return last;
        if (!changed && still >= TITLE_UNCHANGED_STABLE_MS) return last;
      }
      if (onTick) onTick(Math.round((Date.now() - t0) / 1000));
      if (Date.now() - t0 > WAIT_TITLE_MAX_MS) throw new Error(tr('等自動標題超過 90 秒'));
      await sleep(500);
    }
  }

  // ---------- 進度提示 ----------
  const theme = () => {
    const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255];
    const lum = (0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]) / 255;
    return lum < 0.5
      ? { bg: '#2a2a2e', fg: '#f2f2f2', sub: '#b4b4b8', line: 'rgba(255,255,255,.16)', mask: 'rgba(0,0,0,.55)', ok: '#4ade80', err: '#f87171', btn: '#3a3a40', pri: '#d97757' }
      : { bg: '#ffffff', fg: '#1f1f1f', sub: '#6b6b6b', line: 'rgba(0,0,0,.12)', mask: 'rgba(0,0,0,.35)', ok: '#15803d', err: '#b91c1c', btn: '#f0f0ee', pri: '#c96442' };
  };

  let toastEl = null;
  function toast(lines, kind = 'info', actions = []) {
    if (TOOLS.log) TOOLS.log('handover', { kind, lines: [].concat(lines).map((l) => String(l).slice(0, 200)) });
    const c = theme();
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'cho-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.style.cssText = `position:fixed;right:16px;bottom:16px;z-index:2147483600;max-width:420px;background:${c.bg};color:${c.fg};border:1px solid ${kind === 'err' ? c.err : kind === 'ok' ? c.ok : c.line};border-radius:12px;padding:12px 14px;font:14px/1.6 ${getComputedStyle(document.body).fontFamily};box-shadow:0 4px 16px rgba(0,0,0,.18)`;
    toastEl.replaceChildren();
    lines.forEach((l, i) => {
      const d = document.createElement('div');
      d.textContent = l;
      if (i === 0) d.style.cssText = `font-size:16px;color:${kind === 'err' ? c.err : kind === 'ok' ? c.ok : c.fg}`;
      else d.style.color = c.sub;
      toastEl.appendChild(d);
    });
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px';
    for (const [label, fn] of [...actions, [tr('關閉'), () => { toastEl.remove(); toastEl = null; }]]) {
      const b = mkBtn(label, false, c);
      b.onclick = () => fn(b);
      row.appendChild(b);
    }
    toastEl.appendChild(row);
  }

  function mkBtn(label, primary, c) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = `font:14px ${getComputedStyle(document.body).fontFamily};padding:6px 14px;border-radius:8px;cursor:pointer;border:1px solid ${primary ? c.pri : c.line};background:${primary ? c.pri : c.btn};color:${primary ? '#fff' : c.fg}`;
    return b;
  }

  // ---------- 確認對話框 ----------
  function confirmDialog(info) {
    return new Promise((resolve) => {
      const c = theme();
      const ff = getComputedStyle(document.body).fontFamily;
      const mask = document.createElement('div');
      mask.className = 'cho-mask';
      mask.style.cssText = `position:fixed;inset:0;z-index:2147483640;background:${c.mask};display:flex;align-items:center;justify-content:center`;
      const box = document.createElement('div');
      box.className = 'cho-dialog';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.style.cssText = `width:520px;max-width:calc(100vw - 32px);background:${c.bg};color:${c.fg};border:1px solid ${c.line};border-radius:14px;padding:20px 24px;font:14px/1.6 ${ff};box-shadow:0 10px 40px rgba(0,0,0,.25)`;

      const h = document.createElement('div');
      h.textContent = tr('交接對話串');
      h.style.cssText = 'font-size:18px;margin-bottom:12px';
      box.appendChild(h);

      const row = (label, value, color) => {
        const r = document.createElement('div');
        r.style.cssText = 'margin-bottom:10px';
        const l = document.createElement('div');
        l.textContent = label;
        l.style.cssText = `font-size:13px;color:${c.sub}`;
        const v = document.createElement('div');
        v.style.cssText = `font-size:15px;color:${color || c.fg};white-space:pre-wrap;word-break:break-all`;
        v.textContent = value;
        r.append(l, v);
        box.appendChild(r);
        return v;
      };

      if (info.errors.length) {
        row(tr('無法執行'), info.errors.join('\n'), c.err);
      } else {
        row(tr('舊對話串改名'), info.oldName === info.current ? tr('{name}（已是這個名稱，不改）', { name: info.current }) : `${info.current}  →  ${info.oldName}`);
        row(tr('新對話串（建立在「{p}」）', { p: info.project }), info.newName);
        if (info.request) row(tr('接下來'), tr('先請 Claude 歸檔、準備交接內容；它寫好開場白後，自動開新對話串並送出'), c.sub);
        else {
          if (info.pick) row(tr('模型與強度'), info.pick);
          if (info.opening) row(tr('開場白'), info.opening, c.sub);
        }
        if (!info.request) row(tr('交接文字（共 {n} 行）', { n: info.lineCount }), info.preview, c.sub);
      }

      const btns = document.createElement('div');
      btns.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:16px';
      const cancel = mkBtn(tr('取消'), false, c);
      const ok = mkBtn(tr('確認'), true, c);
      if (info.errors.length) { ok.disabled = true; ok.style.opacity = '.4'; ok.style.cursor = 'not-allowed'; }
      btns.append(cancel, ok);
      box.appendChild(btns);
      mask.appendChild(box);

      // 鎖背景捲動：收起捲軸、body 補捲軸寬
      const sbw = window.innerWidth - document.documentElement.clientWidth;
      const prev = [document.documentElement.style.overflow, document.body.style.paddingRight];
      document.documentElement.style.overflow = 'hidden';
      if (sbw > 0) document.body.style.paddingRight = sbw + 'px';

      const close = (v) => {
        document.removeEventListener('keydown', onKey, true);
        document.documentElement.style.overflow = prev[0];
        document.body.style.paddingRight = prev[1];
        mask.remove();
        resolve(v);
      };
      // Esc 一次只關這一層：捕獲階段處理並停止傳遞
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
        else if (e.key === 'Enter' && !info.errors.length) { e.preventDefault(); e.stopPropagation(); close(true); }
      };
      document.addEventListener('keydown', onKey, true);
      cancel.onclick = () => close(false);
      ok.onclick = () => { if (!info.errors.length) close(true); };
      mask.addEventListener('mousedown', (e) => { if (e.target === mask) close(false); });
      document.body.appendChild(mask);
      (info.errors.length ? cancel : ok).focus();
    });
  }

  // ---------- 選模型與強度（v0.23.0）----------
  // 2026-12-23 實機看過：Project 頁與對話頁都有同一顆按鈕，aria-label「模型:Opus 5.6 中」；選單是 role=menu，
  // 模型與強度是 menuitemradio，「投入程度」「更多模型」是打開子選單的 menuitem。沒有 data-testid，只能靠 role 與文字。
  // claude.ai 會記住最後選的，當成之後新對話的預設（實測重新整理後還在），所以跟目標一樣時完全不碰選單。
  const EFFORTS = [['low', /^(低|low\b)/i], ['xhigh', /^(超高|extra[\s-]*high|x-?high|very high)/i], ['max', /^(最高|max)/i], ['medium', /^(中|med)/i], ['high', /^(高|high)/i]];
  // 只用來讓中英文互通；認不得的字照網頁上寫的比（claude.ai 以後多一級、改名都不用改這裡）
  const effortOf = (t) => (EFFORTS.find(([, re]) => re.test((t || '').trim())) || [''])[0];
  // 「Opus 5.6適合…」→ { family:'opus', ver:'5.6', name:'Opus 5.6' }。選單項目的名稱與說明黏在一起，只取開頭
  const modelOf = (t) => { const m = (t || '').trim().replace(/^claude\s+/i, '').match(/^([A-Za-z]+)(?:\s*(\d+(?:\.\d+)?))?/); return m ? { family: m[1].toLowerCase(), ver: m[2] || '', name: m[1] + (m[2] ? ' ' + m[2] : '') } : null; };
  const PICK_RE = /^(?:模型|model)\s*[:：]\s*(.+)$/i;
  const pickBtn = () => [...document.querySelectorAll('button[aria-label]')].find((b) => PICK_RE.test(b.getAttribute('aria-label')) && !b.closest('article') && b.getClientRects().length) || null;
  function pickNow() { // 目前選的 { model:'Opus 5.6', effort:'medium', text:'Opus 5.6 中' }；讀不到回 null
    const b = pickBtn(); if (!b) return null;
    const text = b.getAttribute('aria-label').match(PICK_RE)[1].trim(), m = modelOf(text); if (!m) return null;
    const e = text.replace(/^claude\s+/i, '').slice(m.name.length).trim();
    return { model: m.name, effort: effortOf(e) || e, text };
  }
  const sameModel = (want, have) => { const a = modelOf(want), b = modelOf(have); return !!a && !!b && a.family === b.family && (!a.ver || a.ver === b.ver); };
  const PAID = /額度|额度|credit/i; // 「需要使用量額度」：會另外計費，不代替使用者選
  const menus = () => [...document.querySelectorAll('[role="menu"]')].filter((x) => x.getClientRects().length);
  const radios = () => menus().flatMap((x) => [...x.querySelectorAll('[role="menuitemradio"]')]);
  const softWait = async (fn, ms) => { try { return await waitFor(fn, ms, '選單'); } catch (e) { return null; } };
  // 打開選單或子選單：不同元件庫認的事件不一樣，依序試，打開了就停（不會多按一次把它關掉）
  async function openMenu(el) {
    const n = menus().length, opened = () => menus().length > n;
    const ptr = (type, C) => el.dispatchEvent(new C(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    const key = (k) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true })); };
    for (const act of [() => el.click(), () => { ptr('pointerdown', PointerEvent); ptr('mousedown', MouseEvent); ptr('pointerup', PointerEvent); ptr('mouseup', MouseEvent); }, () => key('Enter'), () => key('ArrowRight')]) {
      act(); if (await softWait(opened, 800)) { await sleep(150); return true; }
    }
    return false;
  }
  async function closeMenus() {
    for (let i = 0; i < 3 && menus().length; i++) {
      const t = menus().pop(); t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); await sleep(250);
    }
  }
  // 選一項：kind＝model 或 effort。成功回 ''，失敗回原因
  async function pickOne(kind, want) {
    const isM = kind === 'model', goal = isM ? '' : effortOf(want), raw = want.trim().toLowerCase();
    const sameEff = (t) => (goal ? effortOf(t) === goal : t.trim().toLowerCase().startsWith(raw));
    const hit = (x) => (isM ? sameModel(want, x.textContent) : sameEff(x.textContent));
    const done = () => { const c = pickNow(); return c && (isM ? sameModel(want, c.model) : sameEff(c.effort)); };
    const b = await softWait(pickBtn, WAIT_ELEMENT_MS); if (!b) return tr('找不到選模型的按鈕');
    if (done()) return '';
    try {
      if (!(await openMenu(b))) return tr('選單打不開');
      let it = isM ? radios().find(hit) : null;
      if (!it) {
        // 子選單：投入程度那一項的文字尾端是目前的強度；另一項是「更多模型」
        const subs = menus().flatMap((x) => [...x.querySelectorAll('[role="menuitem"]')]);
        const isEff = (x) => /投入程度|effort/i.test(x.textContent), sub = subs.find((x) => (isM ? /更多模型|more models/i.test(x.textContent) : isEff(x)));
        if (sub && !(await openMenu(sub))) return tr('選單打不開');
        it = radios().find(hit);
      }
      if (!it) { const paid = isM && menus().flatMap((x) => [...x.querySelectorAll('[role="menuitem"]')]).find((x) => hit(x) && PAID.test(x.textContent)); return paid ? tr('「{x}」要另外付費，不自動選', { x: want }) : tr('選單裡沒有「{x}」', { x: want }); }
      if (PAID.test(it.textContent) && isM) return tr('「{x}」要另外付費，不自動選', { x: want });
      if (it.getAttribute('aria-disabled') === 'true') return tr('選單裡沒有「{x}」', { x: want });
      it.click();
      return (await softWait(done, 3000)) ? '' : tr('選了「{x}」但沒有換過去', { x: want });
    } finally { await closeMenus(); }
  }
  // 先模型、再強度（能選的強度可能隨模型不同）。任何失敗都不擋換串：回傳要附在第一則訊息的說明，沒問題回 ''
  async function applyPick(goal) {
    const why = [];
    for (const k of ['model', 'effort']) {
      if (!goal[k]) continue;
      let e = ''; try { e = await pickOne(k, goal[k]); } catch (x) { e = String((x && x.message) || x); }
      if (e && goal.soft !== k) why.push(e);
    }
    if (!why.length) return { note: '', why: '' };
    log(tr('模型沒選到：{why}', { why: why.join('、') }));
    const now = pickNow();
    return { why: why.join('、'), note: tr('（Claude 對話工具：原本要用 {want}，沒選到（{why}），目前是 {now}）', { want: goal.text, why: why.join('、'), now: now ? now.text : tr('不明') }) };
  }

  // ---------- 主流程 ----------
  let running = false;

  // given：從對話樹讀到的開場白（〔交接就緒〕下面的區塊）；有它就不讀剪貼簿。opt.auto：自動交接，不跳確認框。
  async function onHandoverClick(given, opt) {
    if (running) return;
    const auto = !!(opt && opt.auto);
    const M = TOOLS.meter;
    let set = (opt && opt.set) || {};
    if (!given && M && M.state.handoffText) { given = M.state.handoffText; set = M.state.handoffSet || {}; }
    // 手動按、還沒有開場白：先請 Claude 歸檔、準備交接；〔交接就緒〕出來後由用量模組接著自動開新串（使用者定案 2026-11-13，拿掉剪貼簿）
    const request = !given && !auto;
    const current = getTitle();
    const link = getProjectLink();
    const errors = [];
    // 開場白由腳本加在前面，跟交接內容合成一則（v0.23.0）
    const O = TOOLS.opening, pid = O.idOf(link), opening = O.get(pid);
    const text = given && given.trim() ? O.add(pid, given) : '';
    if (!request && !text.trim()) errors.push(tr('讀到的開場白是空的'));
    if (request && M && M.isWaiting()) errors.push(tr('已經請 Claude 準備交接了，等它寫好〔交接就緒〕'));
    if (!current) errors.push(tr('讀不到目前對話串的名稱'));
    if (!link) errors.push(tr('這個對話串不在 Project 裡（標題列沒有 Project 連結）'));

    const names = current ? computeNames(current) : { oldName: '', newName: '' };
    const custom = (set.name || '').replace(/^(\(old\)\s*)+/i, '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (custom && names.newName) names.newName = custom; // 指定的名稱原樣用；下次換串沒有 _V 會當成 _V1，接 _V2
    // 沒指定的沿用這一串（使用者定案 2026-12-23）。要在離開這一頁之前讀
    const here = pickNow(), goal = { model: set.model || (here && here.model) || '', effort: set.effort || (here && here.effort) || '' };
    if (set.model && !set.effort) goal.soft = 'effort'; // 換了模型、強度只是沿用：新模型沒有這一級就算了，不用提醒
    goal.text = [set.model || (here && here.model), set.effort || (here && here.text.slice(here.model.length).trim())].filter(Boolean).join('・');
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const nonEmpty = (given || '').split('\n').filter((l) => l.trim()); // 預覽 Claude 寫的部分；開場白每次都一樣，另外一行註明就好
    const preview = nonEmpty.slice(0, 2).join('\n') + (nonEmpty.length > 2 ? '\n…' : '');
    const info = { current, ...names, project: link ? link.textContent.trim() : '', preview, lineCount: lines.length, errors, request,
      opening: opening && text !== given ? tr('自動加上這個 Project 的開場白（{n} 字）', { n: [...opening].length }) : opening ? '' : tr('這個 Project 沒有設定開場白，照 Claude 寫的內容送出'),
      pick: set.model || set.effort ? goal.text : here ? tr('沿用這一串：{m}', { m: here.text }) : '' };

    if (auto) { if (errors.length) { toast([tr('自動交接沒有執行'), ...errors], 'err'); return; } }
    else if (!(await confirmDialog(info))) return;
    if (!auto && M) M.save('ahn', 0); // 手動交接：連續自動交接次數歸零（使用者定案）
    if (request) {
      if (!M || !(await M.requestHandoff())) toast([tr('沒有送出交接請求'), (M && M.state.err) || tr('輸入框有字或找不到送出鈕')], 'err');
      else toast([tr('已請 Claude 歸檔並準備交接'), tr('寫好開場白後會自動開新對話串')], 'info');
      refreshLabel();
      return;
    }
    if (M) { M.state.handoffText = null; M.state.handoffSet = null; }
    running = true; refreshLabel();
    const oldUrl = location.href;
    let step = '';
    let oldRenamed = false;
    let prevDraft = ''; // 新對話輸入框原本的內容（貼上前清掉的）
    const draftLines = () => (prevDraft ? [tr('輸入框原本有內容（{n} 字），已先清掉再貼上', { n: prevDraft.length })] : []);
    // 按鈕是使用者點的，navigator.clipboard.writeText 才不會被擋
    const draftActions = () => (prevDraft ? [[tr('複製原本的輸入內容'), (b) => {
      navigator.clipboard.writeText(prevDraft).then(() => { b.textContent = tr('已複製'); }, (e) => { b.textContent = tr('複製失敗'); log(tr('複製失敗'), e); });
    }]] : []);
    try {
      step = tr('1/4 舊對話串改名');
      toast([step, info.oldName]);
      await renameCurrent(info.oldName);
      oldRenamed = info.oldName !== current;
      log(tr('舊對話串改名完成：'), info.oldName);

      step = tr('2/4 前往 Project');
      toast([step, info.project]);
      const oldPath = location.pathname;
      getProjectLink().click();
      await waitFor(() => location.pathname.startsWith('/project/') && document.querySelector(SEL.chatInput), 15000, 'Project 頁面');

      step = tr('3/4 貼上交接文字並送出');
      if (goal.model || goal.effort) toast([step, tr('選擇模型與強度')]);
      const picked = await applyPick(goal);
      toast([step]);
      const filled = await fillComposer(picked.note ? text + '\n\n' + picked.note : text);
      prevDraft = filled.prevDraft;
      await send(filled.ed);
      await waitFor(() => CHAT_PATH_RE.test(location.pathname) && location.pathname !== oldPath, WAIT_NEW_CHAT_MS, '新對話建立');
      log(tr('新對話：'), location.pathname);

      step = tr('4/4 新對話串改名');
      await waitFor(getTitleBtn, 15000, '新對話的標題');
      await waitTitleSettled((s) => toast([step, tr('等 Claude 自動取好標題…（{n} 秒）', { n: s })]));
      await renameCurrent(info.newName);
      await sleep(RECHECK_AFTER_RENAME_MS);
      if (getTitle() !== info.newName) {
        log(tr('名稱被蓋掉，再改一次：'), getTitle());
        await renameCurrent(info.newName);
      }
      toast([tr('交接完成'), tr('舊：{name}', { name: info.oldName }), tr('新：{name}', { name: info.newName }), ...(picked.why ? [tr('模型沒選到：{why}', { why: picked.why })] : []), ...draftLines()], 'ok', draftActions());
    } catch (e) {
      log(tr('失敗於'), step, e);
      const actions = draftActions();
      if (oldRenamed) {
        actions.push([tr('還原舊名稱'), () => {
          try { sessionStorage.setItem(RESTORE_KEY, JSON.stringify({ url: oldUrl, name: current, ts: Date.now() })); } catch (_) {}
          location.href = oldUrl;
        }]);
      }
      toast([tr('卡在「{step}」', { step }), String(e && e.message ? e.message : e), oldRenamed ? tr('舊對話串已改成「{name}」', { name: info.oldName }) : tr('舊對話串沒有被改動'), ...draftLines()], 'err', actions);
    } finally {
      running = false; refreshLabel();
    }
  }

  // 「還原舊名稱」整頁回到舊對話後接著做
  async function resumeRestore() {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(RESTORE_KEY) || 'null'); } catch (_) {}
    if (!r) return;
    if (Date.now() - r.ts > 120000 || location.href.split('#')[0] !== r.url.split('#')[0]) {
      sessionStorage.removeItem(RESTORE_KEY);
      return;
    }
    sessionStorage.removeItem(RESTORE_KEY);
    try {
      await waitFor(getTitleBtn, 15000, '標題');
      await renameCurrent(r.name);
      toast([tr('已還原舊名稱'), r.name], 'ok');
    } catch (e) {
      toast([tr('還原失敗'), String(e.message || e), tr('請手動改回「{name}」', { name: r.name })], 'err');
    }
  }

  // ---------- 掛按鈕 ----------
  // 外觀從網站自己的標題按鈕複製，深淺色、hover 跟著網站走。
  function ensureButton() {
    const split = getSplit();
    if (!split || !CHAT_PATH_RE.test(location.pathname)) return;
    const tb = TOOLS.hdr().title;
    const more = TOOLS.hdr().more;
    if (!tb || !more) return;
    // v0.14.0：已經掛上也要每次擺正位置。claude.ai 重畫頁首時會把 ⋯ 重新插到我們的按鈕後面，
    // 實測出現「標題 → 交接 → ⋯ → 用量」（2026-12-10）；舊版有了就 return，錯了就一直錯。
    const had = split.querySelector('.cho-btn');
    if (had) { placeBtn(had, more); return; }
    // v0.14.1：自己新建，不再 cloneNode 標題按鈕。複製會連標題按鈕身上的屬性與內層結構一起帶過來，
    // 滑鼠移上去時 claude.ai 會另外跳出「重新命名」的提示框（使用者 2026-12-10）。v0.14.0 起外觀全部自己設，複製已沒有好處。
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cho-btn';
    b.setAttribute('aria-label', tr('交接對話串'));
    b.title = HO_TIP().normal; // v0.14.2：提示依狀態換（refreshLabel）；舊的「剪貼簿」是 v0.3.0 前的做法
    b.textContent = tr('交接');
    // v0.15.0：外觀全部由 UI_CSS 的 .ccm-pill／.ccm-raised 決定（跟用量標籤同一個元件），這裡只量高度
    paintBtn(b);
    const mh = more.getBoundingClientRect().height;
    if (mh) b.style.height = Math.round(mh) + 'px'; // 跟 ⌄ 同高
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onHandoverClick(); }, true);
    b.dataset.ready = '';
    // 用量標籤（.ccm-meter）也掛在 ⌄ 後面，順序固定為 ⌄ → 用量 → 交接；
    // 兩支腳本各自補插時才不會互換位置。
    placeBtn(b, more);
  }
  // 順序固定 ⋯ → 用量 → 交接：用量標籤緊接在 ⋯ 後面時排在它後面，否則排在 ⋯ 後面（用量那邊自己會擺回 ⋯ 正後方）
  const HO_TIP = () => ({
    normal: tr('請 Claude 歸檔並寫交接，寫好後自動開同一個 Project 的新對話串'),
    waiting: tr('已請 Claude 準備交接，寫好〔交接就緒〕後會自動開新對話串'),
    ready: tr('用 Claude 寫好的開場白開同一個 Project 的新對話串'),
    running: tr('正在開新對話串'),
  });
  function placeBtn(b, more) {
    const meter = more.nextElementSibling;
    const anchor = meter && meter !== b && meter.classList.contains('ccm-meter') ? meter : more;
    if (anchor.nextElementSibling !== b) anchor.after(b);
  }

  // 交接鈕：建議交接／可以交接了＝藍色狀態（data-tone="sug"，UI_CSS）
  function paintBtn(b) {
    if (TOOLS.meter && TOOLS.meter.pill) TOOLS.meter.pill(b, false, b.dataset.ready ? 'sug' : '');
  }

  // ---------- Project 頁的〔填入開場白〕（v0.23.0）----------
  // 自己開新對話時用：填進輸入框、不送出，已經打的字留在後面。沒設定開場白的 Project 不出現。
  // 掛在 body、用座標對齊模型按鈕那一排的左邊，不插進網站自己的容器（框架重畫會清掉）。
  let fill = null;
  function ensureFill() {
    const id = (location.pathname.match(/^\/project\/([\w-]+)\/?$/) || [])[1], O = TOOLS.opening;
    const ed = id && O.get(id) && !running ? document.querySelector(SEL.chatInput) : null;
    const pb = ed && pickBtn(), r = ed && ed.getBoundingClientRect(), p = pb && pb.getBoundingClientRect();
    const top = r && (p ? (p.top + p.bottom) / 2 - 14 : r.bottom + 60);
    if (!ed || !r.width || top < 48 || top > innerHeight - 28 || O.has(id, ed.innerText || '')) { if (fill) { fill.remove(); fill = null; } return; }
    if (!fill) {
      fill = document.createElement('button'); fill.type = 'button';
      fill.addEventListener('click', async (e) => {
        e.preventDefault(); e.stopPropagation();
        const pid = (location.pathname.match(/^\/project\/([\w-]+)/) || [])[1], x = document.querySelector(SEL.chatInput); if (!x || !pid) return;
        try { await fillComposer(O.add(pid, (x.innerText || '').trim())); } catch (err) { toast([tr('填不進去：{e}', { e: String((err && err.message) || err) })], 'err'); }
        ensureFill();
      });
      document.body.appendChild(fill);
    }
    fill.className = 'cho-fill'; TOOLS.meter.pill(fill, false, '');
    if (fill.textContent !== tr('填入開場白')) fill.textContent = tr('填入開場白'); // 一樣就不寫：寫了會觸發 MutationObserver，變成每半秒跑一次
    fill.title = tr('把這個 Project 的開場白填進輸入框，不會送出');
    fill.style.left = Math.round(r.left) + 'px'; fill.style.top = Math.round(top) + 'px';
  }
  addEventListener('resize', () => ensureFill()); document.addEventListener('scroll', () => ensureFill(), true);

  let syncTimer = null;
  const sync = () => {
    if (syncTimer) return; // 節流：計時器已在倒數就不重設
    syncTimer = setTimeout(() => { syncTimer = null; try { ensureFill(); ensureButton(); } catch (e) { log(tr('掛按鈕失敗'), e); } }, SYNC_THROTTLE_MS);
  };
  new MutationObserver(sync).observe(document.documentElement, { childList: true, subtree: true });
  sync();
  resumeRestore();

  // 測試用的進入點（不影響正常使用）
  // 交接鈕的樣子（mockup 8 區）：平常／收到〔交接就緒〕但暫停中或超過 14 天 →「可以交接了」（藍，v0.10.1 起其他情況會直接自動開新串）／Claude 寫了〔建議交接〕→「建議交接」（藍）／執行中 →「交接中…」
  function refreshLabel() {
    const b = document.querySelector('.cho-btn'); if (!b) return;
    // v0.9.0：標題開頭是 (old) 的串已經交接過，不會再交接；按了只會改出 (old)(old)，所以不顯示
    const old = !!(TOOLS.meter && TOOLS.meter.isOld && TOOLS.meter.isOld());
    if (old !== (b.style.display === 'none')) b.style.display = old ? 'none' : 'inline-flex';
    if (old) return;
    const M = TOOLS.meter, ready = !!(M && M.state.handoffText);
    const waiting = !!(M && M.isWaiting());
    const sug = !!(M && M.state.last && (M.state.last.switchWorth || M.state.last.over)); // Claude 寫了〔建議交接〕（v0.4.0）
    // v0.15.1：字放不下就改短，狀態文字都在 4 個字以內，按鈕固定寬（--ccm-pill-w）
    const label = running ? tr('交接中…') : ready ? tr('可交接') : waiting ? tr('準備中…') : sug ? tr('建議交接') : tr('交接');
    const tips = HO_TIP(), tip = running ? tips.running : ready ? tips.ready : waiting ? tips.waiting : tips.normal;
    const aria = tr('交接對話串'); if (b.getAttribute('aria-label') !== aria) { b.setAttribute('aria-label', aria); paintBtn(b); } // 換語言
    if (b.title !== tip) b.title = tip;
    const spans = [...b.querySelectorAll('span')].filter((x) => !x.children.length && x.textContent.trim());
    const tgt = spans.length ? spans[spans.length - 1] : b;
    if (tgt.textContent !== label) tgt.textContent = label;
    const want = (ready || (sug && !waiting)) && !running ? '1' : '';
    if ((b.dataset.ready || '') !== want) {
      b.dataset.ready = want;
      paintBtn(b);
    }
  }
  setInterval(refreshLabel, 500);
  TOOLS.handover = { run: (text, o) => onHandoverClick(text, o) };
  PAGE.__cho = { VERSION, computeNames, run: (t, o) => onHandoverClick(t, o), rename: renameCurrent, pickNow, applyPick, effortOf, sameModel }; // run、rename：測試用
  log(`v${VERSION} ` + tr('已載入'));
    });

    // ════════ 模組五：額度冷卻翻頁鐘（v0.7.0 併入）════════
    // 合併前跑在 Tampermonkey 沙盒（@grant unsafeWindow＋GM_ 存主題、GM_ 選單）；合併後跟其他模組一樣 @grant none：
    // 主題改存 localStorage「ccm:cfc:theme」，選單改成用量面板的〔開啟倒數〕。偵測照舊：額度提示元素＋用量端點的 resets_at。
    whenReady(function () {

  // 真正的頁面 window（跳脫 Tampermonkey 沙盒）。@grant unsafeWindow 會讓腳本跑在獨立沙盒，
  // 沙盒裡的 window 跟頁面實際的 window 是兩個不同物件——覆寫 fetch/XHR 這類要攔截「頁面自己呼叫」
  // 的內建函式，一定要用 unsafeWindow，用 window 只會覆寫到沙盒自己的副本，攔截不到頁面真正的請求。
  const target = PAGE; // v0.9.0 宣告了 @grant（選單），要掛到頁面真正的 window

  /* ------------------------------------------------------------
   * 使用者設定：直接改這裡
   * ------------------------------------------------------------ */
  // 翻頁鐘配色主題預設值："dark"（黑底白字）或 "light"（白底黑字）——
  // 這只是「還沒有任何持久化選擇時」的初始值，畫面上的膠囊開關切換後會覆蓋，並記住使用者的選擇。
  // 注意：主題只影響翻頁鐘本體的配色，全螢幕遮罩（蓋住頁面背景的那層）固定維持不透明黑色，不受這個設定影響。
  const CFC_THEME = "dark";
  const THEME_STORAGE_KEY = "ccm:cfc:theme";

  // 用量到這個百分比視為「這個視窗已經用盡」——沒有官方文件保證確切門檻，這是保守估計值。
  // 短週期（five_hour）跟長週期（seven_day）各自獨立一個參數，不共用同一個數字——
  // 兩個視窗的特性可能不一樣，之後如果只有其中一個誤判，可以只調那一個，不會互相牽動。
  const EXHAUST_THRESHOLD_SHORT = 97; // 短週期（five_hour）
  const EXHAUST_THRESHOLD_LONG = 97;  // 長週期（seven_day）

  // 合併前存在 Tampermonkey 的 GM_ 儲存（舊腳本自己的），合併後改存 localStorage：@grant none 沒有 GM_，舊的選擇讀不到，要重選一次
  function getCurrentTheme() {
    try { return localStorage.getItem(THEME_STORAGE_KEY) || CFC_THEME; } catch (e) { return CFC_THEME; }
  }
  function setCurrentTheme(theme) {
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (e) { /* 存不了只影響下次的主題 */ }
  }

  /* ------------------------------------------------------------
   * 翻頁鐘核心：vendored from PButcher/flipdown v0.3.2 (MIT License)
   * https://github.com/PButcher/flipdown
   * 原始碼未修改（僅由 babel 編譯後的 dist/flipdown.min.js 直接內嵌），
   * 選擇這支函式庫的理由：純 JS/CSS、無外部相依、<11KB、CSS transition 驅動翻頁動畫。
   * 我們的客製化（顯示哪兩組欄位、全螢幕外殼）全部寫在下面的 CFC 命名空間裡，
   * 不碰這段原始碼本身，方便之後要更新上游版本時直接整段替換。
   * ------------------------------------------------------------ */
  /* eslint-disable */
  !(function () {
    "use strict";
    function _typeof(a) {
      return (
        (_typeof =
          "function" == typeof Symbol && "symbol" == typeof Symbol.iterator
            ? function (a) {
                return typeof a;
              }
            : function (a) {
                return a &&
                  "function" == typeof Symbol &&
                  a.constructor === Symbol &&
                  a !== Symbol.prototype
                  ? "symbol"
                  : typeof a;
              }),
        _typeof(a)
      );
    }
    function _classCallCheck(a, b) {
      if (!(a instanceof b))
        throw new TypeError("Cannot call a class as a function");
    }
    function _defineProperties(a, b) {
      for (var c, d = 0; d < b.length; d++)
        (c = b[d]),
          (c.enumerable = c.enumerable || !1),
          (c.configurable = !0),
          "value" in c && (c.writable = !0),
          Object.defineProperty(a, c.key, c);
    }
    function _createClass(a, b, c) {
      return b && _defineProperties(a.prototype, b), c && _defineProperties(a, c), a;
    }
    var FlipDown = (function () {
      var b = Math.floor;
      function a(b) {
        var c = 1 < arguments.length && void 0 !== arguments[1] ? arguments[1] : "flipdown",
          d = 2 < arguments.length && void 0 !== arguments[2] ? arguments[2] : {};
        if (
          (_classCallCheck(this, a),
          "number" != typeof b)
        )
          throw new Error(
            "FlipDown: Constructor expected unix timestamp, got ".concat(_typeof(b), " instead."),
          );
        "object" === _typeof(c) && ((d = c), (c = "flipdown")),
          (this.version = "0.3.2"),
          (this.initialised = !1),
          (this.now = this._getTime()),
          (this.epoch = b),
          (this.countdownEnded = !1),
          (this.hasEndedCallback = null),
          (this.element = document.getElementById(c)),
          (this.rotors = []),
          (this.rotorLeafFront = []),
          (this.rotorLeafRear = []),
          (this.rotorTops = []),
          (this.rotorBottoms = []),
          (this.countdown = null),
          (this.daysRemaining = 0),
          (this.clockValues = {}),
          (this.clockStrings = {}),
          (this.clockValuesAsString = []),
          (this.prevClockValuesAsString = []),
          (this.opts = this._parseOptions(d)),
          this._setOptions();
      }
      return (
        _createClass(a, [
          {
            key: "start",
            value: function a() {
              return (
                this.initialised || this._init(),
                (this.countdown = setInterval(this._tick.bind(this), 1e3)),
                this
              );
            },
          },
          {
            key: "ifEnded",
            value: function b(a) {
              return (
                (this.hasEndedCallback = function () {
                  a(), (this.hasEndedCallback = null);
                }),
                this
              );
            },
          },
          {
            key: "_getTime",
            value: function a() {
              return new Date().getTime() / 1e3;
            },
          },
          {
            key: "_hasCountdownEnded",
            value: function a() {
              return 0 > this.epoch - this.now
                ? ((this.countdownEnded = !0),
                  null != this.hasEndedCallback &&
                    (this.hasEndedCallback(), (this.hasEndedCallback = null)),
                  !0)
                : ((this.countdownEnded = !1), !1);
            },
          },
          {
            key: "_parseOptions",
            value: function c(a) {
              var b = ["Days", "Hours", "Minutes", "Seconds"];
              return (
                a.headings && 4 === a.headings.length && (b = a.headings),
                { theme: a.hasOwnProperty("theme") ? a.theme : "dark", headings: b }
              );
            },
          },
          {
            key: "_setOptions",
            value: function a() {
              this.element.classList.add("flipdown__theme-".concat(this.opts.theme));
            },
          },
          {
            key: "_init",
            value: function h() {
              (this.initialised = !0),
                (this.daysremaining = this._hasCountdownEnded()
                  ? 0
                  : b((this.epoch - this.now) / 86400).toString().length);
              for (
                var a = 2 >= this.daysremaining ? 2 : this.daysremaining, c = 0;
                c < a + 6;
                c++
              )
                this.rotors.push(this._createRotor(0));
              for (var d = [], c = 0; c < a; c++) d.push(this.rotors[c]);
              this.element.appendChild(this._createRotorGroup(d, 0));
              for (var e, f = a, c = 0; 3 > c; c++) {
                e = [];
                for (var g = 0; 2 > g; g++) e.push(this.rotors[f]), f++;
                this.element.appendChild(this._createRotorGroup(e, c + 1));
              }
              return (
                (this.rotorLeafFront = Array.prototype.slice.call(
                  this.element.getElementsByClassName("rotor-leaf-front"),
                )),
                (this.rotorLeafRear = Array.prototype.slice.call(
                  this.element.getElementsByClassName("rotor-leaf-rear"),
                )),
                (this.rotorTop = Array.prototype.slice.call(
                  this.element.getElementsByClassName("rotor-top"),
                )),
                (this.rotorBottom = Array.prototype.slice.call(
                  this.element.getElementsByClassName("rotor-bottom"),
                )),
                this._tick(),
                this._updateClockValues(!0),
                this
              );
            },
          },
          {
            key: "_createRotorGroup",
            value: function e(a, b) {
              var c = document.createElement("div");
              c.className = "rotor-group";
              var d = document.createElement("div");
              return (
                (d.className = "rotor-group-heading"),
                d.setAttribute("data-before", this.opts.headings[b]),
                c.appendChild(d),
                appendChildren(c, a),
                c
              );
            },
          },
          {
            key: "_createRotor",
            value: function h() {
              var a = 0 < arguments.length && void 0 !== arguments[0] ? arguments[0] : 0,
                b = document.createElement("div"),
                c = document.createElement("div"),
                d = document.createElement("figure"),
                e = document.createElement("figure"),
                f = document.createElement("div"),
                g = document.createElement("div");
              return (
                (b.className = "rotor"),
                (c.className = "rotor-leaf"),
                (d.className = "rotor-leaf-rear"),
                (e.className = "rotor-leaf-front"),
                (f.className = "rotor-top"),
                (g.className = "rotor-bottom"),
                (d.textContent = a),
                (f.textContent = a),
                (g.textContent = a),
                appendChildren(b, [c, f, g]),
                appendChildren(c, [d, e]),
                b
              );
            },
          },
          {
            key: "_tick",
            value: function c() {
              this.now = this._getTime();
              var a = 0 >= this.epoch - this.now ? 0 : this.epoch - this.now;
              (this.clockValues.d = b(a / 86400)),
                (a -= 86400 * this.clockValues.d),
                (this.clockValues.h = b(a / 3600)),
                (a -= 3600 * this.clockValues.h),
                (this.clockValues.m = b(a / 60)),
                (a -= 60 * this.clockValues.m),
                (this.clockValues.s = b(a)),
                this._updateClockValues(),
                this._onTick && this._onTick(),
                this._hasCountdownEnded();
            },
          },
          {
            key: "_updateClockValues",
            value: function e() {
              function a() {
                var a = this;
                this.rotorTop.forEach(function (b, c) {
                  b.textContent != a.clockValuesAsString[c] &&
                    (b.textContent = a.clockValuesAsString[c]);
                });
              }
              function b() {
                var a = this;
                this.rotorLeafRear.forEach(function (b, c) {
                  if (b.textContent != a.clockValuesAsString[c]) {
                    (b.textContent = a.clockValuesAsString[c]),
                      b.parentElement.classList.add("flipped");
                    var d = setInterval(
                      function () {
                        b.parentElement.classList.remove("flipped"), clearInterval(d);
                      }.bind(a),
                      500,
                    );
                  }
                });
              }
              var c = this,
                d = !!(0 < arguments.length && void 0 !== arguments[0]) && arguments[0];
              (this.clockStrings.d = pad(this.clockValues.d, 2)),
                (this.clockStrings.h = pad(this.clockValues.h, 2)),
                (this.clockStrings.m = pad(this.clockValues.m, 2)),
                (this.clockStrings.s = pad(this.clockValues.s, 2)),
                (this.clockValuesAsString = (
                  this.clockStrings.d + this.clockStrings.h + this.clockStrings.m + this.clockStrings.s
                ).split("")),
                this.rotorLeafFront.forEach(function (a, b) {
                  a.textContent = c.prevClockValuesAsString[b];
                }),
                this.rotorBottom.forEach(function (a, b) {
                  a.textContent = c.prevClockValuesAsString[b];
                }),
                d
                  ? (a.call(this), b.call(this))
                  : (setTimeout(a.bind(this), 650), setTimeout(b.bind(this), 500)),
                (this.prevClockValuesAsString = this.clockValuesAsString);
            },
          },
        ]),
        a
      );
    })();
    function pad(a, b) {
      return (a = a.toString()), a.length < b ? pad("0" + a, b) : a;
    }
    function appendChildren(a, b) {
      b.forEach(function (b) {
        a.appendChild(b);
      });
    }
    (window.__CFC_FlipDown = FlipDown);
  })();
  /* eslint-enable */

  /* ------------------------------------------------------------
   * 樣式：vendored from PButcher/flipdown src/flipdown.css (MIT License)，
   * 僅調整尺寸與配色以符合全螢幕呈現，翻頁動畫邏輯（transform/transition）未變動。
   * 另外加上我們自訂的全螢幕外殼樣式、以及「依 phase 隱藏兩組欄位」的規則。
   * ------------------------------------------------------------ */
  const style = document.createElement("style");
  style.textContent = `
    /* ===== 尺寸網格 =====
     * 全部尺寸／間距先在 1920px 寬的設計基準下敲定為 8px 網格的整數倍，
     * 再換算成 vw 讓整體跟著可視區域寬度等比縮放（不是寫死 px）。
     * --cfc-u 代表「1 個網格單位」= 8px（在 1920px 寬時），
     * 下面每個尺寸都寫成 calc(var(--cfc-u) * N)，N 即為「幾個 8px」，方便之後要調整網格基準時只改一個變數。
     * 換算：N(單位) × 8px ÷ 1920px × 100 = N × 0.41667vw
     */
    /* ===== vendored flipdown 主題（改為單一自訂配色，取消 dark/light 切換） ===== */
    #cfc-flipdown.flipdown {
      overflow: visible;
      display: inline-block;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-weight: 700;
    }
    #cfc-flipdown .rotor-group {
      position: relative;
      float: left;
      padding-right: var(--cfc-group-gap, calc(var(--cfc-u) * 15)); /* 120px 保底，JS 量測後會覆蓋成實際值 */
    }
    #cfc-flipdown .rotor-group:last-child { padding-right: 0; }
    #cfc-flipdown .rotor-group-heading:before {
      display: block;
      height: calc(var(--cfc-u) * 14); /* 112px */
      line-height: calc(var(--cfc-u) * 14);
      text-align: center;
      content: attr(data-before);
      font-size: calc(var(--cfc-u) * 3); /* 24px */
      letter-spacing: 0.2em;
      color: rgba(255,255,255,0.55);
      font-weight: 500;
    }
    #cfc-flipdown .rotor {
      position: relative;
      float: left;
      width: calc(var(--cfc-u) * 30);  /* 240px */
      height: calc(var(--cfc-u) * 44); /* 352px（÷2＝176px，整除 8px，翻頁上下半才會精準對齊） */
      margin: 0 calc(var(--cfc-u) * 2) 0 0; /* 16px */
      border-radius: calc(var(--cfc-u) * 3); /* 24px */
      font-size: calc(var(--cfc-u) * 32); /* 256px */
      text-align: center;
      perspective: calc(var(--cfc-u) * 100); /* 800px（原 288px）——加大透視距離，減少翻頁時「靠近放大」的畸變感 */
      transform-style: preserve-3d; /* 讓底層(rotor-top/bottom)跟翻動葉片都待在同一個 3D 座標系，
                                       前後關係由單一套規則決定，不會兩套機制打架 */
    }
    #cfc-flipdown .rotor:last-child { margin-right: 0; }
    #cfc-flipdown .rotor-top,
    #cfc-flipdown .rotor-bottom {
      overflow: hidden;
      position: absolute;
      width: calc(var(--cfc-u) * 30);  /* 240px */
      height: calc(var(--cfc-u) * 22); /* 176px */
      /* 統一 3D 空間：父層 .rotor 有 transform-style:preserve-3d，這裡跟葉片都待在同一個 3D 座標系，
         前後關係純粹由 Z 軸位置決定，不會出現「z-index 平面規則」跟「3D 深度」兩套機制同時作用、
         在動畫啟動瞬間判斷不一致而讓底層短暫穿透到葉片前面的情況。
         translateZ(0) 同時也解決了另一個問題：讓這裡跟葉片用同一種渲染路徑，
         文字的次像素落點一致，動畫結束切換顯示時不會往上跳一下。 */
      transform: translateZ(0);
    }
    #cfc-flipdown .rotor-leaf {
      z-index: 1;
      position: absolute;
      width: calc(var(--cfc-u) * 30);  /* 240px */
      height: calc(var(--cfc-u) * 44); /* 352px */
      transform-style: preserve-3d;
      transition: transform 0s;
    }
    #cfc-flipdown .rotor-leaf.flipped {
      transform: rotateX(-180deg);
      transition: all 0.5s ease-in-out;
    }
    #cfc-flipdown .rotor-leaf-front,
    #cfc-flipdown .rotor-leaf-rear {
      overflow: hidden;
      position: absolute;
      width: calc(var(--cfc-u) * 30);  /* 240px */
      height: calc(var(--cfc-u) * 22); /* 176px */
      margin: 0;
      transform: rotateX(0deg);
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
    }
    #cfc-flipdown .rotor-leaf-front { line-height: calc(var(--cfc-u) * 44); border-radius: calc(var(--cfc-u) * 3) calc(var(--cfc-u) * 3) 0 0; }
    #cfc-flipdown .rotor-leaf-rear  { line-height: 0;     border-radius: 0 0 calc(var(--cfc-u) * 3) calc(var(--cfc-u) * 3); transform: rotateX(-180deg); }
    #cfc-flipdown .rotor-top    { line-height: calc(var(--cfc-u) * 44); border-radius: calc(var(--cfc-u) * 3) calc(var(--cfc-u) * 3) 0 0; }
    #cfc-flipdown .rotor-bottom {
      bottom: 0;
      line-height: 0;
      border-radius: 0 0 calc(var(--cfc-u) * 3) calc(var(--cfc-u) * 3);
      clip-path: inset(2px 0 0 0); /* 固定值，不隨翻頁狀態變動：裁掉文字反鋸齒邊緣殘留在裁切線上的淺色像素 */
    }
    /* .rotor 容器本身的底色改用下半色（而不是跟 rotor-top 共用上半色）——
       這樣 rotor-bottom 被 clip-path 挖空後，露出來的正好是 .rotor 自己的底色，
       顏色天生就對，不需要再疊一層東西去蓋，也不用擔心疊色塊的 z-index 堆疊順序 */
    #cfc-flipdown .rotor { color: var(--cfc-color-top-text); background-color: var(--cfc-color-bottom-bg); }
    #cfc-flipdown .rotor-top,
    #cfc-flipdown .rotor-leaf-front { color: var(--cfc-color-top-text); background-color: var(--cfc-color-top-bg); }
    #cfc-flipdown .rotor-bottom,
    #cfc-flipdown .rotor-leaf-rear  { color: var(--cfc-color-bottom-text); background-color: var(--cfc-color-bottom-bg); }
    #cfc-flipdown .rotor:after {
      /* 中線黑線：純色塊填滿，不用 border-top（避免旁邊 3D 旋轉造成的反鋸齒不穩定）。
         粗細 2px、往下偏移 1px，數值是使用者用可調面板實測確認的。
         層級用 translateZ 而不是 z-index——父層 .rotor 是 preserve-3d 的 3D 空間，
         前後關係由 Z 軸深度決定，z-index 在這裡不起作用（這是先前黑線會在動畫途中被葉片蓋住、
         動畫結束才「跳」回最上層的原因）。葉片是繞中線這條軸旋轉的，旋轉軸上的點 Z 值恆為 0，
         黑線剛好在中線，所以只要 2px 的正向 Z 就足以永遠保持在葉片前面；
         透視放大幅度 800/798≈1.0025，可以忽略。 */
      content: '';
      position: absolute;
      left: 0;
      top: calc(50% + 1px);
      width: calc(var(--cfc-u) * 30); /* 240px，跟 rotor 同寬 */
      height: 2px;
      transform: translateY(-50%) translateZ(2px);
      background-color: #000;
      pointer-events: none;
    }

    /* ===== 依 phase 隱藏兩組欄位（同一時間只顯示相鄰兩組） ===== */
    /* rotor-group 產生順序固定：1=天 2=時 3=分 4=秒 */
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(3),
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(4) { display: none; }
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(1),
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(4) { display: none; }
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(1),
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(2) { display: none; }

    /* 消除間距的規則原本只認 DOM 上真正的 :last-child（秒），但「目前可見的最後一組」
       在 day-hour/hour-min 這兩個 phase 底下分別是「時」「分」，DOM 結構上它們後面還接著被
       隱藏的欄位，並不是 :last-child，會被誤判成「還要留間距給下一組」，多出一段看不見、
       但確實占用版面寬度的空間，導致整體時鐘的可視內容被推歪、看起來不置中。
       這裡用 phase 選擇器精準指定「這個 phase 下真正可見的最後一組」，強制清除它的間距。 */
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(2),
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(3) { padding-right: 0; }

    /* ===== 兩組可見欄位之間的閃爍冒號 =====
     * 目的：分／秒以外的欄位（天+時、時+分）翻頁間隔可能長達一分鐘以上，
     * 畫面會有很長一段時間完全靜止，使用者容易誤以為卡住了；加一個每秒閃爍的冒號，
     * 模擬一般數位時鐘的效果，持續給視覺回饋。
     * 用 phase 選擇器精準指定「目前可見的第一組欄位」的 ::before/::after 當作上下兩個圓點，
     * 不用通用的 :not(:last-child) —— 那樣會選到「可見欄位」跟「已隱藏欄位」之間也畫一個冒號，
     * 因為 :last-child 是看 DOM 結構、不是看目前可見與否。
     * 大小／位置不用猜測值：由 JS 在畫面建立時實際量測目前生效的字型（可能被使用者的字型替換
     * 腳本蓋掉）畫出「:」字元的真實尺寸，再量測轉輪跟標題的實際渲染高度算出數字視覺中心，
     * 寫入下面這些 CSS 變數；這裡的數值只是量測失敗時的保底預設值。 */
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(1)::before,
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(1)::after,
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(2)::before,
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(2)::after,
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(3)::before,
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(3)::after {
      content: '';
      position: absolute;
      right: var(--cfc-colon-right, calc(var(--cfc-u) * 6.5));
      width: var(--cfc-colon-dot-size, calc(var(--cfc-u) * 2));
      height: var(--cfc-colon-dot-size, calc(var(--cfc-u) * 2));
      border-radius: 50%;
      background: var(--cfc-color-colon);
      pointer-events: none;
      transform: translateY(-50%); /* top 值代表圓心座標，這裡才會真正置中在那個座標上，不是用 top 當方塊上緣 */
      /* 閃爍用 CSS animation：交給瀏覽器合成執行緒跑，主執行緒忙碌時不會被延後、誤差也不會累積。
         起點由 JS 在每次 _tick（翻頁鐘跳秒的同一時刻）切換 class 來校準，見 flipdownInstance._onTick。
         為什麼要準備兩組名字不同、內容相同的動畫：瀏覽器只有在「動畫名稱真的改變」時才會從頭播放；
         之前試過用 CSS 變數把 animation-name 設成 none 再還原，那被當成同一個動畫的屬性變更，
         播放進度會繼續走、不會重啟，所以完全沒有達到對時的效果。 */
      animation: cfc-colon-blink-a 1s linear infinite;
    }
    #cfc-flipdown.cfc-colon-b[data-phase="day-hour"] .rotor-group:nth-child(1)::before,
    #cfc-flipdown.cfc-colon-b[data-phase="day-hour"] .rotor-group:nth-child(1)::after,
    #cfc-flipdown.cfc-colon-b[data-phase="hour-min"] .rotor-group:nth-child(2)::before,
    #cfc-flipdown.cfc-colon-b[data-phase="hour-min"] .rotor-group:nth-child(2)::after,
    #cfc-flipdown.cfc-colon-b[data-phase="min-sec"] .rotor-group:nth-child(3)::before,
    #cfc-flipdown.cfc-colon-b[data-phase="min-sec"] .rotor-group:nth-child(3)::after {
      animation-name: cfc-colon-blink-b;
    }
    /* 實際時序（讀 vendored 原始碼 _updateClockValues 確認）：_tick 觸發後，函式庫是用
       setTimeout(..., 500) 延遲半秒才加上 flipped class 開始翻頁動畫的。所以一輪 1 秒裡：
         0~500ms   ＝ 畫面靜止（動畫還沒開始）
         500~1000ms＝ 翻頁動畫進行中
       要「動畫進行中不亮、靜止時才亮」，就是前半亮、後半暗。
       （之前誤以為 _tick 觸發即動畫開始，把亮暗寫反了，才會一直是相反的結果。）
       用「49.99%/50% 相鄰兩個關鍵影格」做硬切，不用 steps()——steps(1,end) 會把整段壓成單一階段、
       讓中間的 50% 完全失效（整秒都停在起始值，最後一刻才跳）。
       兩組 keyframes 內容必須完全一樣，差別只在名稱，純粹是為了觸發「重新播放」。 */
    @keyframes cfc-colon-blink-a {
      0%      { opacity: 1; }
      49.99%  { opacity: 1; }
      50%     { opacity: 0.15; }
      100%    { opacity: 0.15; }
    }
    @keyframes cfc-colon-blink-b {
      0%      { opacity: 1; }
      49.99%  { opacity: 1; }
      50%     { opacity: 0.15; }
      100%    { opacity: 0.15; }
    }
    /* 有顯示秒數（min-sec）時冒號固定不亮：秒數本身每秒都在跳動，已經有足夠的「還在動」的回饋，
       閃爍只在天+時、時+分這兩個看不到秒數、畫面長時間靜止的 phase 才需要。 */
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(3)::before,
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(3)::after,
    #cfc-flipdown.cfc-colon-b[data-phase="min-sec"] .rotor-group:nth-child(3)::before,
    #cfc-flipdown.cfc-colon-b[data-phase="min-sec"] .rotor-group:nth-child(3)::after {
      animation: none;
      opacity: 0.15;
    }
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(1)::before,
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(2)::before,
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(3)::before {
      top: calc(var(--cfc-colon-center, calc(var(--cfc-u) * 36)) - var(--cfc-colon-half-gap, calc(var(--cfc-u) * 6)));
    }
    #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(1)::after,
    #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(2)::after,
    #cfc-flipdown[data-phase="min-sec"] .rotor-group:nth-child(3)::after {
      top: calc(var(--cfc-colon-center, calc(var(--cfc-u) * 36)) + var(--cfc-colon-half-gap, calc(var(--cfc-u) * 6)));
    }

    /* ===== 我們自己的全螢幕外殼 ===== */
    /* --cfc-u 定義在這一層（外殼），往下會自然繼承給 #cfc-flipdown，兩邊共用同一套網格 */
    #cfc-overlay {
      --cfc-u: 0.41667vw; /* 1 網格單位 = 8px（基準寬度 1920px） */
      /* 顏色變數。--cfc-color-top-*／--cfc-color-bottom-* 是疊在轉輪方塊上的顏色，
         .cfc-theme-light 會覆蓋這兩組；其餘（標題／冒號／關閉鈕）都疊在下面這個遮罩本身
         固定不透明黑色的背景上，不隨主題變動，兩個主題共用同一組淺色配色。 */
      --cfc-color-top-bg: #1c1c1e;
      --cfc-color-top-text: #f5f5f5;
      --cfc-color-bottom-bg: #262628; /* rotor-bottom / rotor-leaf-rear 共用底色 */
      --cfc-color-bottom-text: #e8e8e8;
      --cfc-color-title: rgba(255,255,255,0.7);
      --cfc-color-colon: rgba(255,255,255,0.85);
      --cfc-color-close-text: rgba(255,255,255,0.8);
      --cfc-color-close-border: rgba(255,255,255,0.25);
      --cfc-color-close-bg: rgba(255,255,255,0.06);
      --cfc-color-close-bg-hover: rgba(255,255,255,0.16);
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: rgba(10, 10, 12, 0.85); /* 固定不透明黑色，不隨主題改變 */
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: calc(var(--cfc-u) * 4); /* 32px */
      -webkit-backdrop-filter: blur(16px);
      backdrop-filter: blur(16px);
    }
    /* 淺色主題：整組色彩變數覆蓋成白底黑字，遮罩本身的 background（上面那行）刻意不在這裡覆蓋，
       維持固定不透明黑色。 */
    /* 淺色主題只覆蓋「疊在轉輪方塊上」的顏色（上下半的底色與文字色）——
       標題文字、冒號圓點、關閉鈕，這三個都疊在遮罩本身固定不透明黑色的背景上，
       不是疊在轉輪的彩色方塊上，所以不該跟著主題切換，維持原本給深色背景看的淺色配色。 */
    #cfc-overlay.cfc-theme-light {
      --cfc-color-top-bg: #f5f5f5;
      --cfc-color-top-text: #1c1c1e;
      --cfc-color-bottom-bg: #e3e3e5;
      --cfc-color-bottom-text: #333336;
    }
    #cfc-overlay .cfc-title {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: calc(var(--cfc-u) * 2); /* 16px */
      color: var(--cfc-color-title);
      letter-spacing: 0.05em;
    }
    /* 預覽模式（還有額度，不是真的用盡）：標題改綠色，跟真的用盡的樣式做出區別 */
    #cfc-overlay.cfc-preview .cfc-title {
      color: rgba(74, 222, 128, 0.9); /* 柔和的綠色 */
    }
    /* 重置時間文字：外殼的 flex gap 是對所有子元素一視同仁的固定值，但「標題→色塊」這段距離
       其實還隔著「時/分」標籤本身的高度（112px），「色塊→這段文字」中間沒有對應的東西，
       兩邊視覺間距天生不對稱。額外補上等於標籤高度的 margin-top，讓兩邊看起來一樣寬。 */
    #cfc-overlay .cfc-reset-time {
      margin-top: calc(var(--cfc-u) * 14); /* 112px，等於 .rotor-group-heading:before 的高度 */
    }
    #cfc-overlay .cfc-close {
      position: absolute;
      bottom: calc(var(--cfc-u) * 3); /* 24px */
      right: calc(var(--cfc-u) * 4);  /* 32px */
      width: calc(var(--cfc-u) * 6);  /* 48px */
      height: calc(var(--cfc-u) * 6); /* 48px */
      box-sizing: border-box; /* 跟膠囊一致，明確宣告不依賴頁面全域設定 */
      border-radius: 50%;
      border: 1px solid var(--cfc-color-close-border);
      background: var(--cfc-color-close-bg);
      color: var(--cfc-color-close-text);
      font-size: calc(var(--cfc-u) * 3.5); /* 28px，圖示放大，圓圈維持 48px 不變 */
      line-height: 1;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s ease;
    }
    #cfc-overlay .cfc-close:hover { background: var(--cfc-color-close-bg-hover); }

    /* 主題切換膠囊開關：日／月圖示，放在右上角。
       邊距對齊規則：右邊距跟關閉鈕的右邊距相同（calc(*4)）；上邊距的數值等於關閉鈕的下邊距（calc(*3)）。
       尺寸：高度比照關閉鈕（48px），維持 2:1 比例，寬度 96px。
       thumb（實心圓＋圖示）疊在最上層滑動，另一側用淺灰色的靜態圖示提示「切過去會變成什麼」——
       這是 mockup 裡驗證過沒問題的結構，直接套用，不要再自己重新設計。 */
    #cfc-overlay .cfc-theme-toggle {
      position: absolute;
      top: calc(var(--cfc-u) * 3);   /* 24px，數值等於關閉鈕的 bottom */
      right: calc(var(--cfc-u) * 4); /* 32px，跟關閉鈕的 right 相同 */
      width: calc(var(--cfc-u) * 12);  /* 96px */
      height: calc(var(--cfc-u) * 6); /* 48px，跟關閉鈕同高 */
      box-sizing: border-box;
      border-radius: calc(var(--cfc-u) * 6);
      border: 1px solid var(--cfc-color-close-border);
      background: var(--cfc-color-close-bg);
      cursor: pointer;
      padding: 0;
      transition: background 0.15s ease;
    }
    #cfc-overlay .cfc-theme-toggle:hover { background: var(--cfc-color-close-bg-hover); }
    #cfc-overlay .cfc-theme-toggle-thumb {
      position: absolute;
      top: 50%;
      left: var(--cfc-toggle-far, 51px); /* 預設（深色主題）：thumb 停在右側。用 JS 量測膠囊實際渲染尺寸算出來，不是猜的 */
      transform: translateY(-50%);
      z-index: 2;
      width: var(--cfc-toggle-dot, 38px);  /* 邊距歸零、直徑＝膠囊實際高度，JS 量測後套用 */
      height: var(--cfc-toggle-dot, 38px);
      border-radius: 50%;
      background: var(--cfc-color-close-text);
      display: flex;
      align-items: center;
      justify-content: center;
      transition: left 0.2s ease;
    }
    #cfc-overlay .cfc-theme-toggle-thumb svg { width: 20px; height: 20px; }
    /* 淺色主題啟用時：thumb 滑到左側 */
    #cfc-overlay.cfc-theme-light .cfc-theme-toggle-thumb {
      left: 0;
    }
    #cfc-overlay .cfc-theme-toggle-thumb .cfc-theme-toggle-icon-sun,
    #cfc-overlay .cfc-theme-toggle-thumb .cfc-theme-toggle-icon-moon {
      color: #1c1c1e; /* 固定深色，thumb 本身是淺色實心圓，圖示要用深色才有對比 */
      opacity: 0;
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      transition: opacity 0.15s ease;
    }
    #cfc-overlay .cfc-theme-toggle-thumb .cfc-theme-toggle-icon-moon { opacity: 1; } /* 深色主題（預設）：thumb 顯示月亮 */
    #cfc-overlay.cfc-theme-light .cfc-theme-toggle-thumb .cfc-theme-toggle-icon-sun { opacity: 1; }
    #cfc-overlay.cfc-theme-light .cfc-theme-toggle-thumb .cfc-theme-toggle-icon-moon { opacity: 0; }
    /* 未選中那端：淺灰色靜態圖示，淡淡提示切過去會變成什麼 */
    #cfc-overlay .cfc-theme-toggle-ghost {
      position: absolute;
      top: 50%;
      left: 0; /* 預設（深色主題）：ghost 顯示在左側（太陽，代表切過去會變淺色），邊距歸零 */
      transform: translateY(-50%);
      z-index: 1;
      width: var(--cfc-toggle-dot, 38px);
      height: var(--cfc-toggle-dot, 38px);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--cfc-color-close-text);
      opacity: 0.28;
      pointer-events: none;
      transition: left 0.2s ease;
    }
    #cfc-overlay .cfc-theme-toggle-ghost svg { width: 20px; height: 20px; }
    #cfc-overlay.cfc-theme-light .cfc-theme-toggle-ghost {
      left: var(--cfc-toggle-far, 51px); /* 淺色主題啟用時：ghost 換到右側，顯示月亮（代表切回去會變深色） */
    }
    #cfc-overlay .cfc-theme-toggle-ghost .cfc-theme-toggle-icon-sun { display: block; } /* 深色主題（預設）：ghost 顯示太陽，代表切過去會變淺色 */
    #cfc-overlay.cfc-theme-light .cfc-theme-toggle-ghost .cfc-theme-toggle-icon-sun { display: none; }
    #cfc-overlay .cfc-theme-toggle-ghost .cfc-theme-toggle-icon-moon { display: none; }
    #cfc-overlay.cfc-theme-light .cfc-theme-toggle-ghost .cfc-theme-toggle-icon-moon { display: block; } /* 淺色主題啟用時：ghost 顯示月亮，代表切回去會變深色 */

    /* 常駐開啟按鈕：不在 #cfc-overlay 底下（overlay 關閉時會整個被移除），直接掛在 body 上。
       位置基準是右下角，實際位置 = 基準位置 + 可調偏移量（--cfc-reopen-offset-x/y，預設 0），
       要微調位置直接改這兩個變數即可，不用動其他數值。 */
    :root {
      --cfc-reopen-offset-x: -7px; /* 正值往左移，負值往右移（因為是往 right 方向疊加） */
      --cfc-reopen-offset-y: -12px; /* 正值往上移，負值往下移（因為是往 bottom 方向疊加） */
    }
    #cfc-reopen {
      position: fixed;
      bottom: calc(var(--cfc-u, 0.41667vw) * 3 + var(--cfc-reopen-offset-y)); /* 基準 24px + 偏移 */
      right: calc(var(--cfc-u, 0.41667vw) * 4 + var(--cfc-reopen-offset-x));  /* 基準 32px + 偏移 */
      z-index: 2147483647;
      width: calc(var(--cfc-u, 0.41667vw) * 6);  /* 48px，維持點擊熱區大小 */
      height: calc(var(--cfc-u, 0.41667vw) * 6); /* 48px */
      background: transparent;
      border: none;
      color: #333; /* 深灰色圖示，不再用圓形底色 */
      font-size: calc(var(--cfc-u, 0.41667vw) * 3); /* 24px */
      line-height: 1;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0.85;
      transition: opacity 0.15s ease;
    }
    #cfc-reopen:hover { opacity: 1; }
    @media (max-width: 640px) {
      #cfc-reopen { width: 40px; height: 40px; font-size: 16px; }
    }

    /* 手機版維持固定 px（不繼續跟 vw 縮小）——窄螢幕上 vw 換算出來的字級會小到看不清楚，
       這裡改成一組獨立的、同樣是 8px 網格倍數的「下限尺寸」 */
    @media (max-width: 640px) {
      #cfc-flipdown .rotor { width: 48px; height: 80px; font-size: 48px; margin-right: 8px; }
      #cfc-flipdown .rotor-top, #cfc-flipdown .rotor-bottom,
      #cfc-flipdown .rotor-leaf, #cfc-flipdown .rotor-leaf-front,
      #cfc-flipdown .rotor-leaf-rear, #cfc-flipdown .rotor:after { width: 48px; }
      #cfc-flipdown .rotor-leaf { height: 80px; }
      #cfc-flipdown .rotor-top, #cfc-flipdown .rotor-leaf-front { line-height: 80px; }
      #cfc-flipdown .rotor-top, #cfc-flipdown .rotor-bottom,
      #cfc-flipdown .rotor-leaf-front, #cfc-flipdown .rotor-leaf-rear { height: 40px; }
      #cfc-flipdown .rotor-group { padding-right: var(--cfc-group-gap, 24px); }
      #cfc-flipdown .rotor-group-heading:before { font-size: 16px; height: 24px; line-height: 24px; }
      /* 同樣的置中修正：手機版也要清除「目前可見最後一組」的間距（見桌面版註解），
         冒號圓點大小/位置不用另外寫死，JS 量測時會讀到手機版當下實際生效的字型跟尺寸。 */
      #cfc-flipdown[data-phase="day-hour"] .rotor-group:nth-child(2),
      #cfc-flipdown[data-phase="hour-min"] .rotor-group:nth-child(3) { padding-right: 0; }
      #cfc-overlay .cfc-close { width: 40px; height: 40px; font-size: 16px; bottom: 16px; right: 16px; }
      #cfc-overlay .cfc-theme-toggle { top: 16px; right: 16px; }
      #cfc-overlay .cfc-title { font-size: 16px; }
      #cfc-overlay .cfc-reset-time { margin-top: 24px; }
      #cfc-overlay { gap: 24px; }
    }
  `;
  document.head.appendChild(style);

  /* ------------------------------------------------------------
   * CFC 命名空間：我們自己的邏輯（phase 判斷、全螢幕外殼、開關）
   * ------------------------------------------------------------ */
  const CFC = (() => {
    let overlayEl = null;
    let flipdownInstance = null;
    let phaseTimer = null;
    let lastEpoch = null; // 記錄目前倒數的目標時間，關閉後重新開啟時要沿用同一個目標，不能歸零重算
    let lastIsPreview = false; // 連同預覽模式狀態一起記住，重新開啟時樣式才不會跑掉
    let reopenBtn = null; // 常駐的重新開啟按鈕（不隨 overlay 一起被移除）

    // 相鄰兩組欄位的切換門檻：>=1天 顯示「天+時」；>=1小時 顯示「時+分」；否則「分+秒」
    // 這是直接切換（無翻頁動畫）——原因：翻頁鐘的物理結構是「固定位置的轉輪」，
    // 欄位整組消失/出現不是轉輪能表現的動作，只有同一位置的數字變化才適合翻頁。
    function computePhase(remainingSeconds) {
      if (remainingSeconds >= 86400) return "day-hour";
      if (remainingSeconds >= 3600) return "hour-min";
      return "min-sec";
    }

    function updatePhase(epochSeconds) {
      if (!flipdownInstance) return;
      const remaining = Math.max(0, epochSeconds - Date.now() / 1000);
      const phase = computePhase(remaining);
      const el = document.getElementById("cfc-flipdown");
      if (el && el.getAttribute("data-phase") !== phase) {
        el.setAttribute("data-phase", phase);
      }
    }

    function ensureReopenBtn() {
      if (reopenBtn) { reopenBtn.setAttribute("aria-label", tr("開啟額度冷卻倒數畫面")); return reopenBtn; }
      reopenBtn = document.createElement("button");
      reopenBtn.id = "cfc-reopen";
      reopenBtn.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5l3 2"/></svg>';
      reopenBtn.setAttribute("aria-label", tr("開啟額度冷卻倒數畫面"));
      reopenBtn.addEventListener("click", () => {
        if (lastEpoch != null && lastEpoch - Date.now() / 1000 > 0) {
          show(lastEpoch, lastIsPreview); // 有進行中的倒數，沿用原本目標時間跟模式，不重新計算
        } else if (typeof target.__cfcManualCheck === "function") {
          target.__cfcManualCheck(); // 沒有進行中的倒數，改成即時查詢（跟 GM 選單同一套邏輯，含用量確認）
        }
      });
      document.body.appendChild(reopenBtn);
      return reopenBtn;
    }
    ensureReopenBtn(); // 常駐按鈕，腳本載入時就建立、預設顯示，不等第一次關閉才出現

    function close() {
      if (phaseTimer) {
        clearInterval(phaseTimer);
        phaseTimer = null;
      }
      if (flipdownInstance && flipdownInstance.countdown) {
        clearInterval(flipdownInstance.countdown);
      }
      flipdownInstance = null;
      if (overlayEl) {
        overlayEl.remove();
        overlayEl = null;
      }
      ensureReopenBtn().style.display = "flex"; // 常駐按鈕，關閉全螢幕畫面後一律顯示
    }

    // epochSeconds：目標時間（unix timestamp，秒）
    // isPreview：true＝還有額度（手動查詢時用量未達門檻），顯示「預覽」樣式；false／省略＝真的額度用盡
    function show(epochSeconds, isPreview) {
      close(); // 避免重複開啟（close() 內部的「留重新開啟按鈕」判斷這裡也會跑到，等等再蓋掉）
      lastEpoch = epochSeconds;
      lastIsPreview = !!isPreview;
      if (reopenBtn) reopenBtn.style.display = "none"; // 畫面開啟中，不需要重新開啟按鈕

      overlayEl = document.createElement("div");
      overlayEl.id = "cfc-overlay";
      if (isPreview) overlayEl.classList.add("cfc-preview");
      if (getCurrentTheme() === "light") overlayEl.classList.add("cfc-theme-light");

      const title = document.createElement("div");
      title.className = "cfc-title";
      title.textContent = isPreview ? tr("距離本輪額度重置時間還剩餘") : tr("額度已用盡，等待恢復中");
      overlayEl.appendChild(title);

      const clockEl = document.createElement("div");
      clockEl.id = "cfc-flipdown";
      clockEl.className = "flipdown";
      overlayEl.appendChild(clockEl);

      // 重置時間顯示：沿用標題的樣式（cfc-title），外殼本身已經用 flex + gap 控制間距、
      // align-items:center 自動置中，不需要另外用 JS 量測寬度去手動置中。
      const resetTimeEl = document.createElement("div");
      resetTimeEl.className = "cfc-title cfc-reset-time";
      resetTimeEl.textContent = tr("額度重計時間 ") + formatResetTime(epochSeconds);
      overlayEl.appendChild(resetTimeEl);

      // 主題切換膠囊：日／月圖示，點擊切換深色／淺色，選擇會持久記住
      const themeToggle = document.createElement("button");
      themeToggle.className = "cfc-theme-toggle";
      themeToggle.setAttribute("aria-label", tr("切換深色／淺色主題"));
      themeToggle.innerHTML =
        '<span class="cfc-theme-toggle-ghost">' +
        '<svg class="cfc-theme-toggle-icon-sun" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>' +
        '<svg class="cfc-theme-toggle-icon-moon" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>' +
        "</span>" +
        '<span class="cfc-theme-toggle-thumb">' +
        '<svg class="cfc-theme-toggle-icon-sun" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>' +
        '<svg class="cfc-theme-toggle-icon-moon" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>' +
        "</span>";
      themeToggle.addEventListener("click", () => {
        const next = overlayEl.classList.toggle("cfc-theme-light") ? "light" : "dark";
        setCurrentTheme(next);
      });
      overlayEl.appendChild(themeToggle);

      const closeBtn = document.createElement("button");
      closeBtn.className = "cfc-close";
      closeBtn.textContent = "\u2715"; // ✕
      closeBtn.setAttribute("aria-label", tr("關閉"));
      closeBtn.addEventListener("click", close);
      overlayEl.appendChild(closeBtn);

      document.body.appendChild(overlayEl);
      applyToggleMetrics(); // 量測膠囊實際渲染出來的高度，算出圓圈直徑（＝膠囊高度，邊距歸零）跟靠右停駐位置

      const FlipDown = window.__CFC_FlipDown;
      flipdownInstance = new FlipDown(epochSeconds, "cfc-flipdown", {
        theme: "dark", // 我們的 CSS 已覆蓋配色，這裡只是滿足函式庫必填參數
        headings: [tr("天"), tr("時"), tr("分"), tr("秒")],
      }).start();
      flipdownInstance.ifEnded(() => {
        setTimeout(() => close(), 5000); // 倒數歸零＝額度已恢復，延遲 5 秒讓使用者看到 00:00:00 再自動關閉
      });

      // 除錯掛鉤：暴露實例本體，方便 Console 直接操控（例如降速測試時覆寫 _getTime）
      target.__cfcInstance = flipdownInstance;

      applyColonMetrics(); // DOM 已經建好，量測目前實際生效的字型跟版面尺寸，套到冒號的 CSS 變數

      updatePhase(epochSeconds);
      phaseTimer = setInterval(() => updatePhase(epochSeconds), 1000);

      // 冒號閃爍跟數字跳動同步：掛在函式庫內部的 _tick（跳秒的核心函式，我們在 vendored 原始碼裡
      // 加了這個掛鉤點）上，每次跳秒就在兩組動畫之間切換，強制從頭播放一次。
      // 為什麼要這樣做：animation 本身由瀏覽器合成執行緒跑、節奏穩定，但起點如果不校準，
      // 跟數字跳動的相對關係是隨機的；每秒切換一次動畫名稱，播放起點就永遠對齊跳秒的那一刻。
      flipdownInstance._onTick = () => {
        const el = document.getElementById("cfc-flipdown");
        if (el) el.classList.toggle("cfc-colon-b");
      };
    }

    // 冒號圓點的大小／位置不用猜測值：實際量測目前生效的字型（可能被使用者的字型替換腳本蓋掉）
    // 畫出「:」字元的真實尺寸，再量測轉輪跟標題的實際渲染高度算出數字視覺中心。只需要在畫面
    // 建立時量一次（不同 phase 之間轉輪本身尺寸不變，只是顯示/隱藏切換，不用每次 phase 切換都重量）。
    // 膠囊裡圓圈的直徑跟位置不用猜測值：量測膠囊實際渲染出來的 clientHeight（已經是瀏覽器算好的
    // 內部可用高度，不用自己再去扣邊框、猜 box-sizing 怎麼算），直徑＝這個值、邊距＝0（圓圈頂滿
    // 膠囊上下緣），靠右停駐位置＝膠囊實際寬度－直徑。
    // 格式化重置時間：YYYY年M月D日 星期X HH:MM，用瀏覽器本地時區（跟倒數計時本身用的時間基準一致）
    function formatResetTime(epochSeconds) {
      const d = new Date(epochSeconds * 1000);
      if (TOOLS.lang() === "en") return d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
      const pad2 = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 星期${weekdays[d.getDay()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    }

    function applyToggleMetrics() {
      const pill = document.querySelector(".cfc-theme-toggle");
      if (!pill) return;
      const dot = pill.clientHeight; // 內部可用高度（不含邊框），直徑對齊這個值，圓圈才會頂滿上下緣不溢出
      const far = pill.clientWidth - dot; // 內部可用寬度（不含邊框）減去直徑，才是正確的靠右停駐位置
      pill.style.setProperty("--cfc-toggle-dot", dot + "px");
      pill.style.setProperty("--cfc-toggle-far", far + "px");
    }

    function applyColonMetrics() {
      const flipEl = document.getElementById("cfc-flipdown");
      const rotorTop = flipEl && flipEl.querySelector(".rotor-top");
      const headingEl = flipEl && flipEl.querySelector(".rotor-group-heading");
      const rotorEl = flipEl && flipEl.querySelector(".rotor");
      if (!flipEl || !rotorTop || !headingEl || !rotorEl) return;

      const cs = getComputedStyle(rotorTop);
      const fontSizePx = parseFloat(cs.fontSize) || 256;

      let dotSize, halfGap;
      try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        ctx.font = `${cs.fontWeight} ${fontSizePx}px ${cs.fontFamily}`;
        const m = ctx.measureText(":");
        // 用緊貼字形墨水邊緣的量測值（actualBoundingBox），不是含左右留白的總佔位寬度（m.width）——
        // 冒號字元的總佔位寬度比「一顆圓點的實際直徑」大上一截，直接拿來當圓點直徑會量出過大的結果。
        const inkWidth = (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0);
        const ascent = m.actualBoundingBoxAscent || fontSizePx * 0.35;
        const descent = m.actualBoundingBoxDescent || fontSizePx * 0.05;
        dotSize = Math.max(2, Math.round(inkWidth || fontSizePx * 0.09));
        // halfGap＝圓心到垂直中心的距離。ascent+descent 量到的是整個冒號字形（兩點＋中間空隙）
        // 的外緣到外緣高度，要再扣掉半顆圓點的半徑，才會是「圓心」而不是「外緣」的位置。
        halfGap = Math.max(dotSize * 0.6, Math.round((ascent + descent) / 2 - dotSize / 2));
      } catch (e) {
        console.warn(tr("[Claude額度冷卻翻頁鐘] 量測冒號字型失敗，改用保底預設值:"), e);
        dotSize = Math.round(fontSizePx * 0.09);
        halfGap = Math.round(fontSizePx * 0.16);
      }

      // 標題高度 + 半個轉輪高度＝數字在 rotor-group 這個容器裡的實際垂直視覺中心
      const headingHeight = headingEl.getBoundingClientRect().height;
      const rotorHeight = rotorEl.getBoundingClientRect().height;
      const centerOffset = headingHeight + rotorHeight / 2;

      // 整體間距（rotor-group 的 padding-right）不再是寫死的網格值，改成跟著圓點大小走：
      // 圓點本身 + 左右各留一個圓點直徑當呼吸空間，跟著字型大小一起動態縮放。
      const groupGap = Math.round(dotSize * 3);
      const rightOffset = Math.round((groupGap - dotSize) / 2);

      flipEl.style.setProperty("--cfc-colon-dot-size", dotSize + "px");
      flipEl.style.setProperty("--cfc-colon-half-gap", halfGap + "px");
      flipEl.style.setProperty("--cfc-colon-center", centerOffset + "px");
      flipEl.style.setProperty("--cfc-colon-right", rightOffset + "px");
      flipEl.style.setProperty("--cfc-group-gap", groupGap + "px");
    }

    return { show, close };
  })();

  /* ------------------------------------------------------------
   * Phase 2：偵測額度用完 + 自動觸發
   * ------------------------------------------------------------ */

  // 已知限制：這兩個 class 是 Tailwind 產生的工具類名，UI 改版時很可能失效，
  // 且目前沒有更穩定的 data-testid / aria-label 可用（已實際用檢查器確認過 DOM 結構）。
  // 依使用者明確指示：只判斷這段結構「存在與否」，不比對裡面的文字內容。
  const LIMIT_SELECTOR = "div.min-w-0.break-words > div.text-sm";

  let orgId = null;
  let limitActive = false; // 避免同一次額度用完期間，元件持續存在時重複觸發
  let checkDebounceTimer = null;

  const _origFetch = target.fetch.bind(target);
  target.fetch = function (...args) {
    const url = typeof args[0] === "string" ? args[0] : args[0] instanceof Request ? args[0].url : "";
    onApiActivity(url);
    return _origFetch(...args);
  };
  const _origXHROpen = target.XMLHttpRequest.prototype.open;
  target.XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (typeof url === "string") onApiActivity(url);
    return _origXHROpen.call(this, method, url, ...rest);
  };

  // 每次攔截到 claude.ai 自己發出的 org-scoped API 請求（聊天、送出訊息等大多數請求都走這個路徑前綴），
  // 才 debounce 檢查一次 DOM——取代原本全頁面持續 MutationObserver（串流輸出文字時 DOM 幾乎每個字都在變動，
  // 那樣會被觸發得非常頻繁）。順便取得 orgId（只需要成功一次）。
  function onApiActivity(url) {
    if (!url) return;
    const m = url.match(/\/api\/organizations\/([0-9a-f-]{36})/i);
    if (!m) return;
    if (!orgId) orgId = m[1];
    if (checkDebounceTimer) clearTimeout(checkDebounceTimer);
    checkDebounceTimer = setTimeout(checkLimitDom, 600);
  }

  function checkLimitDom() {
    const exists = !!document.querySelector(LIMIT_SELECTOR);
    if (exists && !limitActive) {
      handleLimitDetected();
    } else if (!exists && limitActive) {
      handleLimitCleared();
    }
  }

  // 依序嘗試三個端點（沿用既有腳本驗證過的做法），同時取得「短期視窗」（five_hour）跟
  // 「長期視窗」（seven_day）兩者的 resets_at 與 utilization——實際能不能送出訊息，
  // 兩個視窗都要有餘額才行，所以判斷「什麼時候能用」時兩個都要看，不能只看其中一個。
  async function fetchWindowsData() {
    if (!orgId && TOOLS.meter && TOOLS.meter.state.orgId) orgId = TOOLS.meter.state.orgId; // 用量模組在 document-start 就抓到了
    if (!orgId) return null;
    const endpoints = [ // 合併後改相對網址：同一個網站，測試夾具也打得到
      `/api/organizations/${orgId}/usage`,
      `/api/organizations/${orgId}/rate_limit_status`,
      `/api/organizations/${orgId}/limits`,
    ];
    for (const url of endpoints) {
      try {
        const res = await _origFetch(url, { credentials: "include", headers: { Accept: "application/json" } });
        if (res.status === 404 || !res.ok) continue;
        const data = await res.json();
        const windows = {};
        if (data && data.five_hour) {
          windows.five_hour = { resets_at: data.five_hour.resets_at, utilization: data.five_hour.utilization };
        }
        if (data && data.seven_day) {
          windows.seven_day = { resets_at: data.seven_day.resets_at, utilization: data.seven_day.utilization };
        }
        if (!windows.five_hour && !windows.seven_day && data && Array.isArray(data.rate_limits)) {
          for (const item of data.rate_limits) {
            const label = String(item.window_duration || item.type || "").toLowerCase();
            if (/5h|five.?hour|session/.test(label)) {
              windows.five_hour = { resets_at: item.resets_at || item.reset_at, utilization: item.utilization };
            }
            if (/7d|seven.?day|week/.test(label)) {
              windows.seven_day = { resets_at: item.resets_at || item.reset_at, utilization: item.utilization };
            }
          }
        }
        if (windows.five_hour || windows.seven_day) return windows;
      } catch (e) {
        console.warn(tr("[Claude額度冷卻翻頁鐘] 查詢用量失敗:"), url, e);
      }
    }
    return null;
  }

  function toEpoch(resetsAt) {
    if (resetsAt == null) return null;
    const t = typeof resetsAt === "string" ? new Date(resetsAt).getTime() / 1000 : resetsAt;
    return Number.isNaN(t) ? null : t;
  }

  // 真的被擋住時使用：判斷哪個視窗真的用盡。只有一個用盡就回報那個；
  // 兩個都用盡，回報時間離現在比較遠的那個（因為兩個視窗都要有餘額才能真正送出訊息）。
  // 如果兩個視窗的用量資料都不明確（欄位缺失、門檻抓不準），保守回報較遠的那個，
  // 避免使用者提早重試又再次被擋。
  function pickBlockedEpoch(windows) {
    const fh = windows.five_hour;
    const sd = windows.seven_day;
    const fhExhausted = fh && fh.utilization != null && fh.utilization >= EXHAUST_THRESHOLD_SHORT;
    const sdExhausted = sd && sd.utilization != null && sd.utilization >= EXHAUST_THRESHOLD_LONG;
    const fhEpoch = fh ? toEpoch(fh.resets_at) : null;
    const sdEpoch = sd ? toEpoch(sd.resets_at) : null;
    if (fhExhausted && sdExhausted) {
      const candidates = [fhEpoch, sdEpoch].filter((v) => v != null);
      return candidates.length ? Math.max(...candidates) : null;
    }
    if (fhExhausted && fhEpoch != null) return fhEpoch;
    if (sdExhausted && sdEpoch != null) return sdEpoch;
    const candidates = [fhEpoch, sdEpoch].filter((v) => v != null);
    return candidates.length ? Math.max(...candidates) : null;
  }

  // 還有額度時（預覽模式）優先回報短期視窗；短期視窗沒有 resets_at（用量 0% 時 API 回 null）
  // 就退回長期視窗，避免手動開啟時跳「沒有 resets_at」錯誤。
  function pickPreviewEpoch(windows) {
    const fh = windows.five_hour;
    const sd = windows.seven_day;
    const fhEpoch = fh ? toEpoch(fh.resets_at) : null;
    if (fhEpoch != null) return fhEpoch;
    return sd ? toEpoch(sd.resets_at) : null;
  }

  async function handleLimitDetected() {
    if (limitActive) return;
    limitActive = true;
    const windows = await fetchWindowsData();
    const epoch = windows ? pickBlockedEpoch(windows) : null;
    if (epoch != null) {
      saveReset(epoch);
      CFC.show(epoch, false);
    } else {
      console.warn(tr("[Claude額度冷卻翻頁鐘] 偵測到額度用完，但取不到 resets_at，未顯示倒數畫面"));
    }
  }

  function handleLimitCleared() {
    limitActive = false;
  }
  const RESET_KEY = "ccm:cfc:reset";   // 最近一次擋住時的重置時間（epoch 秒）；重新整理頁面也還在

  const limitFallbackTimer = setInterval(checkLimitDom, 60000); // 保底輪詢：避免提示出現當下剛好沒有任何 API 活動被攔截到而漏抓

  // 頁面載入當下也檢查一次，避免腳本注入時額度剛好已經用完、錯過第一次觸發
  checkLimitDom();

  // 手動觸發共用邏輯：查兩個視窗的資料，任一視窗用量到各自門檻就視為「真的用盡」，
  // 回報邏輯照 pickBlockedEpoch；否則視為「還有額度」，走 pickPreviewEpoch（預覽模式）。
  // 踩過的坑：原本只看短期視窗，5 小時 0%（resets_at=null）＋7 天 100% 時被判成預覽，
  // 又只讀短期視窗的 null，結果跳出「沒有 resets_at」錯誤。
  async function manualCheckAndShow() {
    const windows = await fetchWindowsData();
    if (!windows) {
      return tr("查不到用量資料：還沒抓到組織編號，等對話載入完再按一次"); // 合併後不跳 alert（會卡住頁面），改寫在面板上
    }
    const fh = windows.five_hour;
    const sd = windows.seven_day;
    const fhExhausted = !!(fh && fh.utilization != null && fh.utilization >= EXHAUST_THRESHOLD_SHORT);
    const sdExhausted = !!(sd && sd.utilization != null && sd.utilization >= EXHAUST_THRESHOLD_LONG);
    const looksBlocked = fhExhausted || sdExhausted;
    const epoch = looksBlocked ? pickBlockedEpoch(windows) : pickPreviewEpoch(windows);
    if (epoch == null) {
      return tr("查得到用量資料，但沒有重置時間");
    }
    limitActive = looksBlocked; // 合併前一律設 true：預覽時也被當成「擋住」，補送會以為還在冷卻
    if (looksBlocked) saveReset(epoch);
    CFC.show(epoch, !looksBlocked);
    return "";
  }
  target.__cfcManualCheck = manualCheckAndShow; // 讓 CFC 常駐按鈕（定義在檔案較前面、作用域不同）也能呼叫同一套邏輯

  // 手動觸發機制：萬一自動偵測失效（例如選擇器跟著 UI 改版失效），
  // 使用者可以從 Tampermonkey 圖示選單手動叫出倒數畫面，不用等自動偵測。
  // 合併後：Tampermonkey 選單（GM_registerMenuCommand）改成用量面板「額度冷卻」那一段的〔開啟倒數〕

  // ---- Phase 1 測試用掛鉤：Console 執行 __cfcTest(秒數) 立即開出假倒數 ----
  target.__cfcTest = function (secondsFromNow) {
    const epoch = Date.now() / 1000 + Number(secondsFromNow || 90);
    CFC.show(epoch);
  };
  target.__cfcClose = CFC.close;

  // 給其他模組用（用量模組的「額度重置後補送」）：重置時間、現在是不是擋住、查用量
  function saveReset(epoch) { try { localStorage.setItem(RESET_KEY, JSON.stringify(epoch)); } catch (e) { /* 存不了只少一個提示 */ } }
  function loadReset() { try { return JSON.parse(localStorage.getItem(RESET_KEY) || "0") || 0; } catch (e) { return 0; } }
  TOOLS.cooldown = {
    blocked: () => limitActive || !!document.querySelector(LIMIT_SELECTOR),
    resetAt: loadReset,
    // 實際查一次用量端點：兩個視窗都沒到門檻＝可以送；查不到回 null（不知道）
    canSend: async () => {
      const w = await fetchWindowsData();
      if (!w) return null;
      const used = (x, th) => !!(x && x.utilization != null && x.utilization >= th);
      const ok = !used(w.five_hour, EXHAUST_THRESHOLD_SHORT) && !used(w.seven_day, EXHAUST_THRESHOLD_LONG);
      if (!ok) { const e = pickBlockedEpoch(w); if (e != null) saveReset(e); }
      return ok;
    },
    markBlocked: () => { if (!limitActive) handleLimitDetected(); },
    open: manualCheckAndShow,
  };
  console.log(tr("[ClaudeChatTools] 額度冷卻翻頁鐘已載入（測試：__cfcTest(秒數)）"));
    });

    // ════════ 模組四：自動允許授權（面板開關，預設關）════════
    // 只按 claude.ai 畫面上「允許／拒絕」成對出現的那組按鈕；有「一律允許」類的優先按它（使用者：允許一次要反覆按、拖慢速度）。
    // 選擇器還沒看過真實畫面（使用者尚未截圖），所以用文字比對＋旁邊要有「拒絕」類按鈕，避免按到別的「允許」。
    whenReady(function () {
        const ALLOW_ALL = /^(一律允許此網站|一律允許|永遠允許|總是允許|全部允許|允許全部|始終允許|Always allow|Allow always|Allow all|Allow for this (chat|session|conversation))/i;
        const ALLOW_ONE = /^(允許|允許一次|Allow|Allow once)$/i;   // 比對 label() 的第一行
        const DENY = /拒絕|不允許|Deny|Don.t allow|Reject|Decline/i;
        const CHAT = /\/(?:chat|code)\/([\w-]{20,})/;
        const OWN = '.ccm-panel,.cho-dialog,.cho-toast,.cug-card';
        // 按鈕文字後面接著快捷鍵提示（「允許一次\nCtrl\n回车键 (⏎)\nEnter」），只取第一行
        const label = (b) => ((b.innerText || b.textContent || '').trim().split('\n')[0] || '').trim();
        // 授權卡可能是固定定位：offsetParent 會是 null，改用 getClientRects
        const shown = (b) => b && !b.disabled && b.getClientRects().length > 0;
        const DENY_SEL = 'button[aria-keyshortcuts="Escape"]';
        // 2026-11-14 實測（v0.6.0）：授權卡不接受 click()、也不接受模擬滑鼠（0.6 秒後卡片還在），只接受卡片上標的快捷鍵。
        // 2026-12-17 使用者實測（v0.22.0）：結果相反，快捷鍵沒作用，等 4 秒後補點一次才有效。可能是網站規則改了。
        // 所以兩種都留著：先送快捷鍵；4 秒後同一筆授權的原按鈕仍可操作，才補點一次。
        const gone = (box, pick) => !box.isConnected || !pick.isConnected || !shown(pick);
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        function keys(b) {
            const ks = (b.getAttribute('aria-keyshortcuts') || 'Control+Enter').split('+');
            const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true, ctrlKey: ks.includes('Control'), shiftKey: ks.includes('Shift'), altKey: ks.includes('Alt'), metaKey: ks.includes('Meta') };
            b.focus && b.focus();
            const t = document.activeElement || document;   // 只送一次：會冒泡到 document，兩邊都送會觸發兩次（可能按到下一張卡）
            t.dispatchEvent(new KeyboardEvent('keydown', o)); t.dispatchEvent(new KeyboardEvent('keyup', o));
        }
        async function done(box, pick, cm, M) {
            const group = pick.closest('[data-approval-allow]');
            const request = group?.dataset.approvalRequest;
            box.dataset.cctDone = request || '1';
            // v0.19.0：按之前先抓一次設定，別的瀏覽器剛按了暫停就不按；記號拿掉，恢復後才會接著按
            if (M.syncFresh) { await M.syncFresh(); if (!pick.isConnected || request !== group?.dataset.approvalRequest) return; if (M.gate()) { delete box.dataset.cctDone; return; } }
            let up = box, what = '';
            // 往上找到第一段「不是按鈕」的文字（授權卡的說明，例如要讀哪個網站）
            for (let i = 0; up && i < 6 && !what; i++, up = up.parentElement) {
                const c = up.cloneNode(true); c.querySelectorAll('button').forEach(x => x.remove());
                what = (c.textContent || '').replace(/\s+/g, ' ').trim();
            }
            const name = label(pick);
            let how = '';
            try { keys(pick); } catch (e) { console.log(tr('[ClaudeChatTools] 自動允許失敗'), e); }
            await wait(4000);
            if (gone(box, pick)) how = tr('快捷鍵');
            else if (request && group.dataset.approvalRequest === request && box.contains(pick)
                && pick.closest('[data-approval-allow]') === group && label(pick) === name
                && pick.getAttribute('aria-disabled') !== 'true' && pick.getAttribute('aria-busy') !== 'true'
                && location.pathname.match(CHAT)?.[1] === cm[1] && M.opts().autoAllow
                && !M.gate() && !M.otherHolds(cm[1]) && !M.otherBrowser(cm[1])) {
                pick.click();
                await wait(4000);
                if (gone(box, pick)) how = 'click';
            }
            const key = 'allowlog:' + cm[1], logs = M.load(key, []);
            const d = new Date(), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
            logs.push({ time: hm, what: name + tr('（{how}）：', { how: how || tr('代按失敗') }) + what.slice(0, 40) }); M.save(key, logs.slice(-50));
            console.log(tr('[ClaudeChatTools] 自動允許：'), name, how || tr('代按失敗（卡片沒有消失）'), what);
        }
        function scan() {
            const M = TOOLS.meter; if (!M || !M.opts().autoAllow) return;
            const cm = location.pathname.match(CHAT); if (!cm) return;
            // v0.9.0：過總閘（暫停時授權卡停著等使用者自己按）；同一串開兩個分頁時，只讓拿著鎖的那邊按（兩邊都按可能按到下一張卡）
            if (M.gate() || M.otherHolds(cm[1]) || M.otherBrowser(cm[1])) return;
            // v0.5.2：照真實授權卡（2026-11-14 錄到）用屬性找：[data-approval-allow] 裡有「一律允許此網站」（含 [data-approval-lasting]）與「允許一次」（button[data-approval-primary]），旁邊的拒絕鈕 aria-keyshortcuts=Escape
            for (const g of document.querySelectorAll('[data-approval-allow]')) {
                if (g.closest(OWN)) continue;
                let box = g; for (let i = 0; box && i < 3 && !box.querySelector(DENY_SEL); i++) box = box.parentElement;
                if (!box || !box.querySelector(DENY_SEL) || box.dataset.cctDone === (g.dataset.approvalRequest || '1')) continue;
                const lasting = (box.querySelector('[data-approval-lasting]') || {}).closest?.('button');
                const pick = [lasting, box.querySelector('button[data-approval-primary]')].find(shown);
                if (pick) done(box, pick, cm, M);
            }
            // 備援：舊的文字比對（屬性改名時）
            for (const b of document.querySelectorAll('button')) {
                if (!shown(b) || b.closest(OWN) || b.closest('[data-approval-allow]')) continue;
                const t = label(b); if (!ALLOW_ALL.test(t) && !ALLOW_ONE.test(t)) continue;
                let box = b.parentElement;
                // 往上找最多 6 層、按鈕不超過 5 顆的容器：太大的容器（例如整頁）會把不相干的「允許」配到別處的「拒絕」
                for (let i = 0; box && i < 6; i++, box = box.parentElement) { const bs = box.querySelectorAll('button'); if (bs.length > 5) { box = null; break; } if ([...bs].some((x) => x !== b && DENY.test(label(x)))) break; }
                if (!box || box.dataset.cctDone) continue;
                const btns = [...box.querySelectorAll('button')].filter(shown);
                const pick = btns.find((x) => ALLOW_ALL.test(label(x))) || btns.find((x) => ALLOW_ONE.test(label(x)));
                if (pick) done(box, pick, cm, M);
            }
        }
        let tm = null;
        setInterval(() => { try { scan(); } catch (e) { console.log(tr('[ClaudeChatTools] 自動允許失敗'), e); } }, 3000); // v0.9.0：恢復自動觸發時，暫停期間出現、還停著的授權卡要接著按（DOM 沒變就不會觸發下面的監看）
        new MutationObserver(() => { if (tm) return; tm = setTimeout(() => { tm = null; try { scan(); } catch (e) { console.log(tr('[ClaudeChatTools] 自動允許失敗'), e); } }, 300); }).observe(document.body, { childList: true, subtree: true });
    });
})();
