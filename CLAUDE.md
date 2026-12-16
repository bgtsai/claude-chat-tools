# claude-chat-tools 交接（原知識庫 handoff 分支 HANDOFF.md）

2026-11-13 在「小程式集合」對話串定案（那串原本在做 VoiceInputTW v1.7.0）。新 repo 建好後，把這份搬進新 repo 根目錄的 CLAUDE.md，這個分支資料夾就可以刪。

## 目前狀態（2026-12-02）
- **樣式模板**：`UI_CSS` 與元件函式已歸檔成知識庫 `_templates/ui/scheme-A/`（03 第㉔節方案庫 A，2026-12-15 對應 v0.15.4）。改這支的 UI_CSS 時，模板與 03 方案庫一起改。
- v0.16.0（2026-12-16，同一串，使用者定案；**只在 dev，等實機測完才 finish 到 main**）：起因：63.3 萬就被自動壓縮（伺服器用量 633180，`ccm:compactLog`），使用者的門檻 70% 永遠等不到。實際壓縮點約 64 萬，不是推論的 78 萬。①黃燈 45%、停止門檻選項 40／45／50／55%、預設 50%（舊存的 60～85% 改用預設）。②`thrCap()`：門檻最高到「最低壓縮紀錄 − 13%」、下限 35%；只認伺服器來源、沒有閒置 30 分鐘、不是使用者自己 /compact、壓縮前工具呼叫 ≤ 15 次的紀錄；`opts().thrSet` 是使用者選的、`thr` 是實際用的。③`handleOver()`：到門檻那一輪做完就代送交接請求（`await`＝`"over"`、`over:<cid>` 每串一次），要 `stop_reason` 正常結束、清單狀態不是 running、而且是這個分頁親眼看到做完的；自動交接關著時只亮燈、交接鈕「建議交接」。測試 `tests/test_over.py`（反證 13 個都抓到）；server.py 黃燈夾具改 47%。**要實機確認**：到門檻會代送、之後自動開新串。
- v0.15.5（2026-12-16，小程式集合「Chrome 除錯橋接」串，使用者要求先做除錯版）：加讓位程式，除錯版執行時正式版不動作，其他不變。**改這支先跑私人 repo `bgtsai/userscript-debug-shells` 的 `dev.js start`**，在隔壁 `claude-chat-tools-dev` 改、推 `dev`，測完才 `finish` 到 main；流程見該資料夾 README。claude.ai 上由使用者從 Tampermonkey 選單按「開始除錯」。Chromium 全部測試過；實機切換還沒驗。
- v0.15.4（2026-12-15，同一串，使用者定）：「自動續做」標題段拿掉（沒有自己的開關、由自動觸發總開關管，標題＋說明多一層）。停止門檻、停下來時直接接在「自動觸發」底下（`.ccm-sec-cont` 不再是 `.ccm-ui-sec`，class 留給測試）；續做進度搬到自動觸發的狀態字：運作中／續做中・已自動 n 次／已暫停；門檻說明補「Claude 寫〔續做〕時…就停止自動續做」。test_look 加 1 項。Chromium look／recheck／auto／ui 過。
- v0.15.3（2026-12-15，同一串）：①使用者實機：用量標籤寬度還在浮動（約 200px）。測試加「網站樣式 `[role=toolbar] > span{flex:1 1 auto;min-width:240px}`」重現：v0.15.2 的 `.ccm-pill{width}` 具體度比網站規則低被撐開 → `.ccm-pill` 的 flex／width／min／max 全加 `!important` 鎖 80。②開關改回圓形膠囊 48×28（圓角 14、圓形滑塊），使用者：不拉長的話方形沒理由、以整齊為優先。③沒開關的段落標題列補透明 `.ccm-ui-sw-slot`（48 寬），狀態字右緣對齊。④「停下來時」最左補佔位格 `.ccm-seg-ph`「--」（mockup https://claude.ai/artifact/5bPG45ri8gCpzmiz8aBDWD 使用者選 2-B）：`seg(items,cur,onPick,disabled,cols)` 補足到 4 格，tabIndex -1、aria-hidden、不能點；四格左緣跟門檻那列對齊。test_look 加對應 4 項（v0.15.2 反證全抓到）。Chromium：look／ui／recheck／auto 過；Firefox look 過。
- v0.15.2（2026-12-10，同一串，含 v0.15.1）：①使用者實機：用量標籤變超大（v0.15.0 執行時量寬度 `fixWidth` 在真實頁面量錯，雲端測試頁沒重現）→ 拿掉所有執行時量寬度，頁首兩顆同寬寫死 token `--ccm-pill-w` 80（使用者：兩顆一樣大）；交接鈕狀態字改短到 4 字內（交接／建議交接／準備中…／可交接／交接中…），用量標籤只放百分比，「建議換串／自動暫停／超過 14 天」移到提示（藍框、燈帶已表示）。②面板整齊（使用者）：標題列一律「標題靠左、狀態＋開關靠右」高 28；開關、按鈕、分段選項都靠右對齊同一條線，說明文字靠左（校正、強制換串、開啟倒數都改成說明在左、按鈕在右）；垂直間距全落 4 的格線（分隔線 1px 算進內距：`calc(s3 - 1px)`）；開關改成跟按鈕同家族：48×28、圓角 8 的方形軌道，浮起來的方塊滑塊（圓角 5）＋兩道刻痕。test_look 加：同寬、標題左線對齊與高 28、垂直間距 4 的倍數、控制項右緣對齊、開關 28／8px；test_auto／test_ui／test_gate／test.py 改成從提示（title）檢查補充字、按鈕新字。Chromium 全部（test_gate 修後重跑）、test_look Firefox 過。
- v0.15.0（2026-12-10，同一串，使用者要的「設計系統實測」）：介面照知識庫 03 第㉔節改寫。`UI_CSS` 是唯一來源：token 在 `.ccm-ui`（深色 `.ccm-ui.ccm-dark`）——間距 `--ccm-s1..s4`（4/8/12/16）、字級 `--ccm-fs/-sm`、高 `--ccm-h` 28、圓角 `--ccm-r`、柵格欄 `--ccm-col` 73（面板內容 316＝4×73＋3×8）、顏色（接 `--cds-*`）、浮起來（`--ccm-lift*`、`--ccm-raise-*`）、狀態色 `--ccm-tone-*`。元件：`.ccm-raised`（按鈕、頁首膠囊、分段選中格共用）、`.ccm-pill[data-tone]`（頁首兩顆，`PILL` JS 常數拿掉）、`.ccm-ui-btn`（寬＝1 欄 73，`.ccm-ui-btn2`＝2 欄）、`.ccm-ui-gap` 等。補的：`:focus-visible` 焦點框；用量標籤 span 加 tabindex＋Enter/空白鍵；`prefers-reduced-motion` 關過渡；網站切深淺色時 1 秒內跟上（`lastDark`）；頁首兩顆寬度固定成最長文字（`fixWidth`、`METER_W`、`HO_LABELS`，數字等寬）。改寫中踩到並修掉：較具體的情境選擇器蓋掉元件 class（`.ccm-panel .ccm-seg>button` 蓋 `.ccm-raised`、`.ccm-ui.ccm-dark` 蓋 `.ccm-panel` 的 `--ccm-base`）；元件還沒顯示時量寬度得 0。test_look 加：頁首無 inline 顏色、Tab 焦點框、Enter 開面板、對比度（主 ≥7、次要／警告 ≥4.5）、減少動態、主題切換、寬度固定、面板按鈕底＝面板底且寬 73、選中格＝同一元件。Chromium 全部、test_look Firefox 過。**待決**：用量標籤後面的「・建議換串／・自動暫停」補充字仍會讓標籤變寬（固定寬度只算到 100%／已交接）；交接鈕因「交接準備中…」固定成約 106px，平常只寫「交接」顯得空。
- v0.14.5（2026-12-10，同一串，使用者要求）：頁首用量標籤與交接鈕也整顆浮起來，跟面板按鈕同一套（`PILL`）：淺色白底＋1px 12% 黑框＋投影（hover 加深）；深色 rgb(58,58,58)（頁面 25 疊 14% 白）＋6% 白框＋頂端亮邊＋深投影（hover rgb(71)）。狀態仍染外框。v0.14.0 的「照 Artifact 分頁、深色只靠外框」被取代。test_look 期望照改。
- v0.14.4（2026-12-10，同一串）：使用者：面板按鈕太平，要整顆浮起來（深淺色都要）。`.ccm-ui-btn` 改成跟分段選項選中格同一套：淺色白底＋1px 12% 框＋投影，hover 投影加深、按下收掉；深色疊 14% 白＋頂端亮邊＋深投影（hover 20%、按下 10%）；停用＝平的細框＋45%。使用者看截圖說立體感不錯。
- v0.14.3（2026-12-10，同一串）：深色主題分段選項的選中格跟面板同色、浮不起來（使用者）。只改 `.ccm-dark`：軌道疊 25% 黑往下壓、選中格疊 14% 白＋頂端 1px 亮邊＋較深投影。淺色不動。
- v0.14.2（2026-12-10，同一串，使用者授權直接設計直接改）：①交接鈕提示依狀態（`HO_TIP`：平常／準備中／可以交接了／交接中），拿掉 v0.3.0 前的「剪貼簿」字樣。②設定面板配色對齊 claude.ai 帳號彈出選單（使用者兩份 SingleFile 存檔量）：底 `--cds-surface-popover`（#fff／#303030）、圓角 14、陰影照原生；字色 `--cds-text-primary/secondary`；分隔線 10%；按鈕底 `--cds-fill-secondary`、hover `--cds-fill-secondary-hover`；開關開＝`--cds-fill-accent` 藍。③樣式收成一份樣式表 `UI_CSS`（`ensureUiCss()` 注入 `#ccm-ui-css`；`.ccm-panel.ccm-dark` 是變數不存在時的深色備援），元件一律套 class：`.ccm-ui-btn`（校正／強制換串／開啟倒數同一套，原本兩種）、`.ccm-ui-sec/.ccm-ui-head/.ccm-ui-small/.ccm-ui-warn/.ccm-ui-dim/.ccm-ui-row/.ccm-ui-link`、`.ccm-seg`、`.ccm-ui-sw`；小工具 `uiDiv/uiSmall/uiHead/uiBtn`。**之後面板加東西一律用這些 class，不寫 inline 顏色。** ④內容：讀到伺服器實際用量時依據列只寫「用量來源」，不列 F／k；校正旁註「已每輪讀伺服器實際用量，通常不用校正」；拿掉 85% 的死碼與字樣（THR_OPTS 最高 70%）；自動續做補一句用途；自動交接說明補「自動續做停下時」；強制換串說明改成「Claude 寫不了交接時的退路、不經過 Claude」；補送說明補「被切斷的那一輪重置後也會接著做」；(old) 說明改「這串已交接」。test_look 加面板 5 項（底色、圓角、三顆按鈕同樣式、無 inline 底色、過時字樣）。Chromium 全部測試過。
- v0.14.1（2026-12-10，同一串）：交接鈕滑鼠移上去會多跳出 claude.ai 自己的「重新命名」提示框（使用者回報，截不到圖）——交接鈕是 `cloneNode(true)` 標題按鈕，連屬性與內層一起帶過來。改成自己 `createElement('button')`（type=button、14px／行高 20、字型與字色 inherit；`paintBtn` 非 ready 時字色回 inherit，不是空字串，否則 button 預設黑字）。拿掉蓋 I 字游標的那段。test_look 加「沒帶標題按鈕的屬性與內層、字色跟頁首」（v0.14.0 與字色空字串版都反證抓到）。順序／位置沿用 placeBtn。**要實機確認**：提示框不再出現、位置順序正確。
- v0.14.0（2026-12-10，小程式集合「Claude 對話工具」串）：使用者說 v0.13.0 在深色主題不明顯。①兩顆改成 claude.ai 右側 Artifact 分頁的膠囊（從使用者兩份 SingleFile 存檔量分頁底下墊底的 span）：淺色白底＋1px 透明外框＋陰影 `0 0 1px rgba(10,10,10,.28), 0 1px 3px rgba(10,10,10,.12)`；深色底 rgb(25,25,25)＋1px `rgba(255,255,255,.12)`、無陰影；圓角 8、高度維持跟 ⋯ 同高 28（使用者定）。共用 `pill(node,hov,tone)`（`TOOLS.meter.pill`，常數 `PILL`／`TONE`）。hover（Claude 自己沒有，使用者交給我設計）：淺色陰影加深、深色外框 24%＋底 rgb(34,34,34)。狀態（黃／紅／建議換串藍）：外框改狀態色 60%，底色不染；交接鈕 ready 時藍字＋藍框。②順序：實機抓到「標題 → 交接 → ⋯ → 用量」（claude.ai 重畫頁首把 ⋯ 插到交接鈕後面，舊版有了就 return）。`placeBtn` 每次 sync 都擺正 ⋯ → 用量 → 交接。測試 test_look 改寫（深淺兩套＋模擬重排，舊版與 no_place 反證都抓到）；test_handover 期望改 1px 外框。Chromium＋Firefox test_look 過；test/test_ui/test_tag/test_header2/test_handover(chromium) 過。**要實機確認**：深色主題看起來夠不夠明顯、順序重新整理後還對。
- v0.13.0（2026-12-09，同一串，使用者選 mockup https://claude.ai/artifact/XYAtBAzfsvtWR6x9TdAhtV 的 2-A＋3-A＋4-B，且「平常就是滑鼠移上去的樣子」）：用量標籤＝狀態圓點（`.ccm-dot`）＋文字（`.ccm-txt`，`setTxt()`），沒有外框，平常淡灰底、移上去深一階；有狀態時整顆淡淡的狀態底色（黃／紅／建議換串藍，`paint()` 的 level 加 `sug`）。交接鈕文字改「交接」、沒有外框、淡灰底（`paintBtn()`，color-mix currentColor 5%／移上去 9%），建議交接／可以交接了＝淡藍底藍字。`TOOLS.meter.isDark`。測試 `tests/test_look.py`；test_handover、test_header2 期望改「交接」、沒外框。Chromium 全過。
- v0.12.0（2026-12-09，同一串，使用者要求找比 /context 便宜的查法）：使用者 Console 實測 `GET /v1/code/sessions/<cse_…>?omit_bound_device=true`（帶 `anthropic-version: 2023-06-01`）回 `{response_shape:{external_metadata:{context_usage:{used_tokens,max_tokens}}}}`，used_tokens 505732 對上 /context 47.6 萬＋一輪＝伺服器的實際用量（截圖、工具輸出、系統注入都在內）。`serverUsage(cid)` 每次 refresh 讀它：有就 C＝used、win＝max、來源「伺服器實際用量」，不再自動送 /context（maybeAutoContext、〔續做〕前校正都跳過）；讀不到照舊估算＋/context。工作階段 id：fetch 攔到頁面 GET 時存 `sid:<cid>`（頁面載入會 GET）；沒有時用 `/v1/code/sessions?tags=bard-conversation:<cid>` 查（工作階段的 tags 裡有 `bard-conversation:<對話 id>`，查清單這招**未實測**）。壓縮紀錄也用伺服器值（比上次讀到的少 30% 以上，`su:<cid>`，src＝伺服器）。測試 `tests/test_server_usage.py`（反證 no_server／no_taglist／no_skip_ctx／no_server_log 都抓到）；server.py 加 /v1/code/sessions 夾具。其他測試 Chromium 全過。
- v0.11.0（2026-12-09，小程式集合 Route Rain_V9 串，使用者要求）：那串 20:35 實測 57.6 萬、37 次工具呼叫內就被壓縮。查到 claude.ai 的 Claude Code 雲端環境帶 `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=80`（約 78 萬壓縮，不是 96.7 萬），社群也有「圖片多時顯示約 50% 就被壓縮」的回報。①黃燈 `WARN_PCT` 0.55、停止門檻選項改 55／60／65／70%（`THR_OPTS`），預設 0.65（`HIGH_PCT`）；舊存的 75～85% 自動改用預設 ②上次實測之後有「〔自動〕額度已重置」或兩則訊息間隔 ≥ `GAP_RECHECK_MS`（30 分鐘）→ 下一輪結束就送 /context（`gapBetween`；額度中斷恢復後工作階段可能重新載入，實測值會變：19:01 62.3 萬 → 20:35 57.6 萬）③壓縮紀錄 `ccm:compactLog`（`logCompactions`：壓縮前最後實測、到壓縮後第一次實測之間的工具呼叫數、中間有沒有中斷；跨串最多 30 筆），面板「校正」段顯示上次壓縮。測試 `tests/test_recheck.py`（反證 no_gap／no_log／no_resume_word 抓到）；test_auto 拿掉 85% 兩項、門檻字樣改 65%；server.py 黃燈夾具改 60%。Chromium 全過；Firefox 沙箱沒裝沒跑。
- v0.10.7（2026-12-09，同一串）：實機交接「卡在 1/4 舊對話串改名：找不到標題旁的 ⌄ 按鈕」。新版點標題後的改名框沒有 `data-testid="name-session"`；而且點下去標題按鈕變成輸入框，之後再找 ⌄ 也找不到。修法：`findNameInput`（testid → 點完拿到焦點的 main 內、非訊息、非聊天框的 input → main 裡看得到的文字 input）；點之前先記下 `TOOLS.hdr()`。`__cho.rename` 給測試用。測試 `tests/test_rename.py`（server.py 加 `?hdr=ren`：點標題換成沒有 testid 的 input、Enter 換回按鈕；反證 testid_only 抓到）；test_handover、test_header2 通過。v0.10.8：用 Claude in Chrome 實機點標題，出現的是 textbox「名稱」（aria-label），加進 findNameInput 第一順位（Esc 取消，標題沒動）。**要實機確認**交接整套流程。
- v0.10.6（2026-12-09，同一串）：v0.10.5 實機只在載入時算一次（標記 58.9 萬後又不動），〔續做〕也沒接（使用者 30 秒沒碰輸入框）。推測：`document.querySelector('main')` 抓到的不是對話區（未證實：在 claude.ai 上 Claude in Chrome 的 JS 在 auto mode 直接被擋、沒有核准卡）。兩個修正：①`watchTick` 改看整個 body 的 textContent；②新增 `listTick` 每 `LIST_MS`（10 秒）查 `/chat_conversations?limit=10` 裡這串的 updated_at／current_leaf／live_status，有變且不是 `running` → 重算（`state.live` 記目前狀態）。test_watch 加「頁面有不會變的 main」「清單 running→結束」，反證 first_main／no_list 抓到；Chromium＋Firefox；test_auto、test_estimate、test_tag 通過。**要實機確認**。
- v0.10.5（2026-12-09，小程式集合「語音輸入法_V40」串，使用者要求優先修）：那串整串的 [ctx] 標記停在第一次算的 13.8 萬（/context 實測 42.4 萬）、〔續做〕也沒接。原因：重算只靠攔到頁面 GET `/v1/code/sessions/cse_…`，claude.ai 改版後頁面不一定再發這個請求（Claude in Chrome 載入該串時沒看到；那串 `workspace_upgraded: true`）；對話樹本身完整（443 KB，含 tool_use）。修法：`watchTick` 每 `WATCH_MS`（4 秒）讀 `main`（沒有就 body）的 textContent 長度，變了之後連續 `WATCH_STABLE`（2）次沒再變＝一輪寫完 → scheduleRefresh；`SESSION_RE` 放寬成 `/v1/(code/)?sessions/<小寫>_<id>`。測試 `tests/test_watch.py`（server.py 加 `?nosess=1` 頁面；反證 eager／no_watch／old_re 都抓到；Chromium＋Firefox）。其他測試 Chromium 全過。**要實機確認**：那串的標記會跟著長、〔續做〕會接。另外 00:54 /context 後出現一則「根據上一個回答建立試算表。」——腳本當時沒在重算、自動判斷都沒跑，推測不是腳本送的（可能是 claude.ai 改版後 /context 結果下面的建議按鈕），未證實。
- v0.10.4（2026-12-08）：從「最近項目」（/chats）清單點進對話串時，頁首外框是 `role=banner`（網址直接開是 `role=toolbar`），v0.10.3 只找 toolbar，掛不上（用量標籤、交接鈕都不見）。`TOOLS.hdr()` 改成以標題按鈕（aria-label 含「重新命名」）為錨點，往上最多 6 層找到含「更多選項」按鈕的祖先當外框，不看外框的 role；排除 article 與 main 以外（側欄）。從 Project 頁、首頁側欄點進去都是 toolbar（實測正常）。test_header2 加 banner 夾具（`?hdr=banner`），舊版跑 banner 3 項失敗。
- v0.10.3（2026-12-08）：claude.ai 改版，頁首沒有 `[data-testid="session-title-split"]` 了，用量標籤和交接鈕掛不上。新頁首是 `main` 裡的 toolbar「頁面工具」：Project 連結 →（span 包著）標題按鈕 aria-label「<名稱>，重新命名工作階段」→「<名稱> 的更多選項」→ 活動面板等。訊息底下的「訊息操作」也是 toolbar，要排除 article 裡的。新增外層 `TOOLS.hdr()`（舊結構優先，找不到才用新的），兩個模組的標題、⋯、Project 連結都改走它。新結構是讀無障礙樹得到的（Claude in Chrome 在 claude.ai 跑不了 JS），沒有 data-testid 可用，靠 aria-label 文字（含簡體、英文）。**交接的改名流程（點標題進改名框 `input[data-testid="name-session"]`、備援選單的 `rename-session-trigger`）在新版還沒驗證。** 測試 `tests/test_header2.py`（新頁首夾具 `/chat/<id>?hdr=new`，4 項×2 引擎）。
- v0.10.2（2026-12-02，小程式集合 RouteRain 串，使用者定案）：實機額度重置後沒接著做。使用者頁面資料：重置時間有記到、`resumed:<cid>`＝該次重置、對話樹最後一則是 Claude 的 end_turn——被擋住的那則（腳本送出的〔自動〕已校正用量）沒有成為對話樹的最後一則，`maybeResume` 判成「上一輪正常做完」不送。修法：送出（Enter／點送出鈕，含腳本自己送；/ 開頭不算）時記 `sentAt:<cid>`；500 ms 輪詢看到額度擋住且離送出 < `CUT_WINDOW_MS`（5 分鐘）→ 記 `cut:<cid>`；maybeResume 把「cut 早於重置時間」也當被切斷，送「繼續」後清掉。輸入框的字那次沒送：推測使用者檢查當下還沒打字、之後 60 秒內自己送了（未證實）。test_resume 加 4 項（反證 2 個抓到）；全部測試 Chromium＋Firefox 通過。
- v0.10.1（2026-12-02，同一串，使用者定案）：〔交接就緒〕一出現就自動開新串，不再看 `await:<cid>`、不看自動交接開關（`handleReady`）。起因：使用者在選項卡同意換串、Claude 直接給〔交接就緒〕，v0.10.0 沒有等交接紀錄、只亮「可以交接了」卡住；使用者：已經同意就不該再要他按。暫停中、超過 14 天時不開新串、交接鈕照樣亮「可以交接了」（`runAutos` 裡用 `parseReady` 設 handoffText）；(old) 不動。自動交接開關改成只管〔建議交接〕要不要自動代送交接請求。`ahn` 手動交接以外都 +1。test_auto 改 2 項（反證 2 個）。**注意**：test_auto 剛重開 server.py 後第一次跑曾有 2 項面板測試失敗、重跑全過（原因沒查）。
- v0.10.0（2026-12-02，小程式集合 VoiceInputTW 等新需求串，使用者定案、同意不畫 mockup 直接做＋截圖驗收）：
  - 重置後接著做 `maybeResume`（跟 retryPending 同一個 30 秒輪詢、回到分頁時）：重置時間＋30 秒、canSend 確認恢復、過總閘、沒被別的分頁鎖、沒有待補送（有就交給 retryPending）、最後一則早於重置時間、同一次重置每串一次（`resumed:<cid>`＝reset）。輸入框有字且 `INPUT_STABLE_MS`（60 秒）沒變 → 點送出鈕（經過標記攔截，附 [ctx]）；空的 → 最後一則是 human，或 assistant 的 `stop_reason` 有值且不是 end_turn／stop_sequence，才送「〔自動〕額度已重置，繼續。」；上一輪正常做完記 resumed 不送。**推測待實機確認**：被額度切斷的回覆在對話樹裡長什麼樣（stop_reason 的值，或根本沒存）。
  - 強制換串 `forceHandover`：面板「自動交接」段〔強制換串〕，使用者點擊時讀剪貼簿 → `TOOLS.handover.run(text, {})`（非 auto，跳確認框）。不經總閘。
  - 面板：〔校正〕下面加「自動觸發」段（`.ccm-sec-pause`，開關＝setPaused）；(old) 時面板只有一句說明（`.ccm-old-note`）。
  - 燈帶：暫停時流光（山形配色 `FLOW`，取自 VoiceInputTW tw_wave.py aurD／aurL；內層寬 200% translateX −50% 無縫循環，`FLOW_S` 4 秒）；原本有紅黃藍時與燈號交替淡入淡出（`SWAP_S` 6 秒）；`prefers-reduced-motion` 只顯示不動的漸層。結構 strip > a（燈號，交替）> a.inner（呼吸）／b（流光，交替＋裁切）> b.inner。
  - 測試 `tests/test_resume.py`（13 項；`INPUT_STABLE_MS` 測試改 3 秒）；反證 9 個。
- v0.9.0（同上）：自動觸發總閘 `gate()`：paused（`ccm:paused`，選單 `GM_registerMenuCommand`＋面板，storage 事件同步各分頁）→ notitle（標題沒出來最多等 `TITLE_WAIT_MS` 20 秒）→ old（標題 `^(old)`，每次讀當下標題）→ stale（最後一則 `created_at` 超過 `STALE_DAYS` 14 天）。`runAutos` 先過總閘再 `takeLock`（`lock:<cid>`＝{tab,t}，`LOCK_MS` 2 分鐘，寫入後隔 60～180ms 再讀確認）才進 autoFlow／maybeAutoContext；retryPending、自動允許授權（另加 3 秒輪詢，恢復時接著按）也過總閘與鎖。(old)：丟掉 `pend:<cid>`、shouldTag 不附標記、交接鈕 display:none、標籤「已交接」淡色、沒有燈帶。
  - **@grant 改成 GM_registerMenuCommand／GM_unregisterMenuCommand／unsafeWindow**：整支進沙盒，`PAGE`（unsafeWindow 或 window）掛 fetch 攔截、翻頁鐘的 fetch／XHR、`__ccm` 等除錯物件。**要實機確認**：真實 Tampermonkey（尤其 Firefox）用量百分比還會更新（攔截沒失效）、選單出現。
  - 測試 `tests/test_gate.py`（22 項）；反證 9 個（含 4 個一開始打不到、修測試後才抓到：server.py 的 /usage 留著上一支測試的 100%、localStorage 共用的 cont: 標記蓋過鎖、反證改錯行、同步只看最後狀態）。測試開頭要自己 POST /usage。
- v0.8.0（2026-11-25，小程式集合 RouteRain 對話串，使用者 GO）：①RouteRain 那串大量截圖／工具呼叫，標記 58% 時就被壓縮——估算只讀對話樹文字（截圖、工具輸出算不到或算少），估算漲不動，「比上次校正多 10%」永遠不成立、一路沒重校 → 加 `AUTO_RECHECK_TOOLS`（40）：上次校正之後助理的 tool_use 累積 40 次就自動送 /context（`toolCallsSince`）。截圖在對話樹裡長什麼樣沒去查（沒時間，靠定期校正蓋過）。②拿掉連續自動交接上限（`AUTO_HANDOFF_MAX`），`ahn` 只當紀錄。test_auto 改「已 5 次仍代送」、加 40／39 次兩項（改壞版反證抓到）；其他測試全過。
- v0.7.0（2026-11-18，小程式集合 VoiceInputTW 對話串，使用者同意不畫 mockup 直接做）：
  - 併入額度冷卻翻頁鐘（browser-tools/cooldown-flipclock v1.21.3，原本「不併」的理由是 GM_ 與沙盒：GM_ 只用在存主題與選單，主題改存 localStorage `ccm:cfc:theme`、選單改面板〔開啟倒數〕，整支維持 @grant none）。模組五，`TOOLS.cooldown`：`blocked()`（偵測旗標或額度提示元素）、`resetAt()`（`ccm:cfc:reset`，擋住時存的重置時間）、`canSend()`（查用量端點，兩個視窗都沒到 97%＝true；查不到 null）、`markBlocked()`、`open()`（回錯誤字串，不跳 alert）。用量端點改相對網址；orgId 沒抓到時借用量模組的。手動預覽時不再把 limitActive 設成 true。
  - 重置後補送：所有自動送出都經過 `fillSend(text, who, extra, retry)`。送之前已擋住、或送出後輸入框沒清空且確認被擋（清掉輸入框）→ `queuePend` 存 `pend:<cid>`（每串一筆，記 `after`＝當時對話樹最後一則、`extra.await`＝交接請求的種類）。`retryPending`（每 30 秒、回到分頁時）：重置時間＋30 秒後查 `canSend`，還沒恢復 5 分鐘後再查；先 `refresh()`，最後一則不是 `after`＝對話往下走了，丟掉不送；輸入框有字等 30 秒；送成功才清掉，補送 /context 時接上 `pendManual`（之後照樣補送〔自動〕已校正用量）。送出後 1.5 秒才被擋＝訊息已送出沒回覆，不補送、面板提示。開關 `opt.autoResend`（預設開），面板「重置後補送」一段。
  - 測試 `tests/test_cool.py`（14 項×2 引擎；server.py 加 `/usage` 夾具）；反證 6 個（送前檢查、對話往下走、用量沒恢復、開關、清輸入框、補送前就刪掉待補送）都抓到。**注意：test_cool 不能並行跑**（共用 server.py 的 MODE，並行時互相干擾）。其他測試全部重跑通過。
  - **要實機確認**：額度用完時 claude.ai 送出時實際長什麼樣（送出鈕停用？字留在輸入框？）——補送的偵測條件是推測的；額度提示選擇器 `div.min-w-0.break-words > div.text-sm` 沿用翻頁鐘；翻頁鐘在 document-start 的腳本裡、等 DOMContentLoaded 才啟動。
- v0.6.0：自動允許實機成功（2026-11-14 12:05，讀 greasespot.net 的授權卡，紀錄「一律允許此網站（快捷鍵）」）。claude.ai 授權卡不接受 `click()`、也不接受模擬滑鼠事件，只接受快捷鍵（不檢查 isTrusted）：只留快捷鍵（讀卡片 `aria-keyshortcuts` 照送，焦點在按鈕上、只送一次），0.6 秒後卡片沒消失記「代按失敗」。拿掉錄製模式（`allowRec`、`ccm:allowrec`、面板開關）。加 repo 的授權沒實測到：讀公開 repo 不需要授權。
- v0.5.3：實機上 `pick.click()` 被 claude.ai 忽略（Console 有「自動允許：一律允許此網站」兩次，請求照樣逾時）。改成依序試：完整滑鼠事件（pointerdown→mousedown→pointerup→mouseup→click，帶座標）→ 焦點＋卡片上標的快捷鍵（`aria-keyshortcuts`，只送一次：送到 activeElement 會冒泡到 document，兩邊都送會觸發兩次）；每種等 0.6 秒看卡片有沒有消失，紀錄寫「（滑鼠）／（快捷鍵）／（代按失敗）」。都失敗可能是 claude.ai 檢查 `isTrusted`，那就做不到。
- v0.5.2：自動允許照真實授權卡（2026-11-14 錄到）改用屬性：`[data-approval-allow]` 裡，含 `[data-approval-lasting]` 的按鈕（一律允許此網站）優先，否則 `button[data-approval-primary]`（允許一次）；旁邊要有 `button[aria-keyshortcuts="Escape"]`（拒絕）。按鈕文字後面接快捷鍵提示（Ctrl／回车键 (⏎)／Enter），文字比對只取第一行（舊的 `^允許一次$` 因此比對不到）。紀錄的說明文字取容器裡去掉按鈕後的文字。網址比對加 `/code/`。錄製模式還留著，等加 repo 的授權卡也確認按得到再拿掉。v0.5.1 那條「scan() 只認 /chat/」：使用者頁面是 `/chat/…`，不是原因。
- v0.5.1（臨時）：面板「錄製授權視窗（只錄不按）」開關＋「複製錄到的內容」，錄到 localStorage `ccm:allowrec`（最多 10 筆：按鈕、外層容器 HTML、所有按鈕屬性）。拿到真實結構、改好選擇器後拿掉。順便查到：自動允許的 scan() 只認 `/chat/` 網址，Claude Code 的對話是 `/code/session_…`，在那裡根本不會動作。
- v0.5.0（2026-11-14，kindle-kual-calibre-wireless 對話串）：起因是那串壓縮後標記 59%、/context 實測 21%，校正後 k 變成約 0.28（平常約 1.8），之後的成長只算到約 1/6。
  - 估算：有校正點時 C ＝ 最近一次 /context 總量 ＋ k ×（之後新增的估算）。沒壓縮過時跟舊的 F ＋ k × 全部估算代數相同。
  - k 的來源（`growthK`）：沒壓縮過→最近一次的「訊息 ÷ 之前的估算」。壓縮過→壓縮後兩次校正的差（中間估算 ≥ 2 萬）→壓縮前的校正→其他對話串量出來的 k→預設 1.82。
  - 壓縮點：訊息量 < 上一次校正 × 0.7，或 k 從正常掉到 < 0.7。壓縮後 k 會偏低一陣子，「一直偏低」不算新的壓縮。
  - `lastCalib` 只存量出來的 k（`trusted`）；借來的不存，沒量過就不寫 k 欄位，讀的人用預設值。
  - 自動校正：估算比上次校正多 `AUTO_RECHECK_STEP`（10%）就送（取代「65% 且上次 < 60%」）；〔續做〕前校正太舊（同條件）也先校正。
  - 〔量用量〕：最後一則 Claude 回覆的最後一行 `^〔量用量〕` → 送 /context，`pendManual` why＝「Claude 要求」→ 補送「〔自動〕已校正用量（Claude 要求）。」；`meas:<cid>` 防重送、輸入框有字不送。
  - `TOOLS_VERSION` 原本停在 0.3.0，補成 0.5.0。面板「係數 k」後面在壓縮過時加「（壓縮過，k 用…）」。
  - 測試 `tests/test_estimate.py`（11 項×2 引擎，7 個改壞版反證；`ENGINES=chromium` 只跑一個引擎）。雲端沒有 Firefox 時：`python3 -m playwright install firefox`。
- v0.4.0：要不要換串改由 Claude 判斷（腳本不知道下一階段要做多少）。Claude 回覆最後一行寫 `〔建議交接〕…` → 自動交接開關（實際狀態，跟面板一致）開：代送交接請求（`await:<cid>`=`"suggest"`、算進 `ahn` 上限、`sug:<cid>` 防重送）；關：標籤「・建議換串」、藍燈、交接鈕「建議交接」。使用者定案：只看開關，不看使用者在不在。拿掉 `NEXT_ROUNDS`（寫死 15 輪）、自動續做的「建議換串」停止原因、`callsPerBatch`、`SWITCH_COST_FACTOR`；面板改「Claude 的建議：…」，回本輪數留著當公式參考。找建議時跳過 /context 的輸出（腳本常在回覆後代送 /context）。
- v0.3.1：一般自動 /context（還沒校正、或用量高到要重校）之後也補送「〔自動〕已校正用量（自動校正）。」——之前只有手動〔校正〕和〔續做〕近門檻會補送。
- v0.3.0：手動按「交接對話串」→ 確認一次 → 代送「〔自動〕請歸檔、準備交接內容，完成後用〔交接就緒〕格式附上開場白。」→ 記 `await:<cid>`=`"manual"`、按鈕顯示「交接準備中…」→〔交接就緒〕出來後不管自動交接開關都接著開新串。拿掉剪貼簿（使用者定案）。用量模組的送出鈕選擇器加備援 `[data-cds-part="send-slot"] button`。
- v0.2.1：手動〔校正〕後也補送〔自動〕已校正用量（手動校正）（使用者定案：讓 Claude 當下判斷要不要換串）。
- v0.2.0：自動續做、/context 後補送、自動交接、自動允許授權、面板三段（照 mockup 1–3、6–9 區）。v0.1.0 是三支合併、功能不變。
- 用量沿用 localStorage `ccm:` 前綴，舊設定不用搬。新鍵：`ccm:opt`（thr／onStop／autoHandoff／autoAllow）、`cont:<cid>`（已回覆的〔續做〕訊息）、`autoctx:<cid>`（同一輪只送一次 /context）、`await:<cid>`（自動停下且要交接）、`ready:<cid>`、`ahn`（連續自動交接次數，手動交接歸零）、`allowlog:<cid>`。
- 模組之間用外層的 `TOOLS`：`TOOLS.meter`（state、opts、load/save）、`TOOLS.handover.run(text, {auto})`。
- 測試：`cd tests && python3 server.py &`，再 `python3 test.py ../ClaudeChatTools.user.js`、`test_ui.py`、`test_tag.py`、`test_auto.py`（同參數，30 項×2 引擎）、`test_estimate.py`（同參數，11 項×2 引擎）、`python3 test_grid.py`、`python3 test_handover.py chromium firefox`（40 項）、`python3 test_gate.py ../ClaudeChatTools.user.js`、`python3 test_resume.py ../ClaudeChatTools.user.js`（後兩支可加引擎名，例 chromium）。測試共用 server.py 的狀態，一律依序跑、不要並行。test_auto 的 9 條規則都用改壞版反證過。
- **還沒做**：（自動允許已實測成功，見 v0.6.0）換串成本實測（交接前後量新舊串的工具呼叫成本，存 `ccm:hcost`）——v0.4.0 起腳本不再自己判斷換串，實測值之後給 Claude 估 N* 用；/context 輸出只解析一次（用量讀對話樹、方格圖讀畫面，來源不同，暫不合）；真實頁面實測（含授權按鈕的真實樣子）。
- 知識庫 01 第⑫條：v2.54 補上〔建議交接〕寫法（2026-11-13）；換串公式本身（工具呼叫算一輪、換串成本實測）還沒改。

## Claude 這邊怎麼配合（腳本認的格式）
- 到階段結束點、判斷換串划算時（下一階段要做多少只有我知道），回覆**最後一行**：`〔建議交接〕目前 NN%，下一階段約 X 次工具呼叫，換新對話串約 N* 次後回本。`（不另加「要我準備交接內容嗎？」：開關開著會自動請我交接，關著交接鈕會亮）。自動續做中判斷該換時，這行代替〔續做〕。在討論中提到這個格式時不要寫在行首。
- 新對話串讀完 01 與交接後、開工前，回覆最後一行寫 `〔量用量〕開工前量實際 B`，這一則不開工（01 v2.63）；使用者說「自動換串」時，最後一行直接寫〔建議交接〕。
- 需要準確用量時（剛壓縮過、開工前標記不可信、跟我的判斷差很多），回覆**最後一行**：`〔量用量〕<原因>`。收到〔自動〕已校正用量（Claude 要求）後：開工前量的就照結果開工或先存草稿，其他只回一兩行判斷。
- 一批做完、草稿推送後，回覆**最後一行**：`〔續做〕下一批：<名稱>；預估 <N> 萬；剩 <M> 批（含這批）`。只用在使用者已同意的分批計畫；要他決定的事照常問，不寫這行。
- 收到 `〔自動〕停：…` 且第二行要準備交接時，或收到 `〔自動〕請歸檔、準備交接內容…`（使用者按了交接鈕）時：歸檔、寫交接、推送，然後回覆裡寫一行 `〔交接就緒〕開場白 <N> 字`，下面接**唯一一個**程式碼區塊放開場白；N 是區塊內文的字數（Python `len()`，不含 ``` 那兩行）。整則回覆只能有這一個程式碼區塊。

## 由來
- VoiceInputTW v1.7.0 那串，我在同一輪裡連做五批（13:08～13:35），用量從 29% 一路到約 96.7 萬自動壓縮：用量標記只附在使用者訊息上、提醒只在我回覆結尾，一輪裡沒有任何量測點。
- 使用者否決「每批等他回『繼續』」：他常不在，要由腳本依用量自動判斷、自動回覆。
- 使用者定：三支腳本合成一支（都是為了省資源與方便——兩支量用量，交接是最後要做的事），放**公開**的新 repo。

## 三支現況
| 腳本 | 版本 | 位置 | 行數 |
|---|---|---|---|
| Claude 上下文用量（頁首標籤、詳細面板、底部燈帶、送出時附 `[ctx NN%・X萬]`） | v0.4.0 | bgtsai/browser-tools 的 `claude-context-meter/`（公開；交接在 browser-tools/CLAUDE.md） | 397 |
| Claude /context 用量方格圖（把 /context 輸出收成按鈕，點開 10×10 方格） | v1.1.0 | bgtsai/claude-context-usage-grid（公開） | 337 |
| Claude 交接對話串（舊串改名、同 Project 開新串、貼上送出、新串改名） | v1.2.0 | bgtsai/claude-chat-handover（私人） | 490 |

- 三支都 `@grant none`；用量那支 `@run-at document-start`（包頁面的 fetch），另外兩支 document-idle。合併後用 document-start，碰 DOM 的部分等畫面出來。
- 額度冷卻翻頁鐘 v0.7.0 已併入（見上）；原本不併的理由（GM_ 儲存、沙盒）已解決。用量通道診斷（claude-usage-probe）任務已完成，可停用。
- 用量 v0.4.0 查到的事：重開對話時每次從對話樹重算，校正沿用對話樹裡最近一次 /context 的輸出（不會丟）；自動 /context 的次數記在 localStorage `ccm:auto:<對話 id>`；「建議換串」用寫死的「下一階段 15 輪」，算出來約 42% 就亮。
- 交接 v1.2.0：按下按鈕時 `navigator.clipboard.readText()` 讀剪貼簿。沒有使用者操作時瀏覽器會擋，所以自動交接不能靠剪貼簿。

## 已定案（使用者確認過）
### 自動續做
- 我一批做完，回覆最後一行固定寫：`〔續做〕下一批：<名稱>；預估 <N> 萬；剩 <M> 批（含這批）`。寫這行之前草稿要先推送。
- 腳本每輪結束看最後一則助理回覆的最後一行，認出來就判斷、用使用者的身分送出（附用量標記）：
  - 夠用：`〔自動〕繼續（第 n 次）。`
  - 停，三種原因：
    - 到門檻：`〔自動〕停：現在 72%，加上下一批約 87%，超過門檻 80%。`
    - 建議換串：`〔自動〕停：建議換串。剩 2 批約 60 次工具呼叫，換新對話串約 25 次後回本。`
    - 連續上限：`〔自動〕停：已經連續自動續做 15 次，可能在空轉。`
  - 停的第二行依「停下來時」的選項：
    - 只記草稿：「記好草稿與進度，然後停下來等我。」
    - 先歸檔：「先歸檔，然後停下來等我。」
    - 歸檔交接：「先歸檔，再準備交接內容，然後停下來等我。」
    - 連續上限一律只記草稿，因為可能是出錯在空轉。
- 判斷：現在用量＋下一批預估 ≥ 門檻 → 停；建議換串 → 停；連續自動 ≥ 15 → 停。離門檻近時，先代送一次 /context 校正再判斷。
- 連續次數從對話樹數：使用者最後一則自己打的訊息之後，有幾則「〔自動〕」開頭的訊息（重開、換電腦都一樣，不另外存）。
- 保護措施：
  - 只認最後一行，同一則回覆只回一次。
  - 輸入框有使用者沒送出的字就不動作。
  - 分頁關了或電腦睡了就不會回，停在那裡等。
  - 自動「繼續」只是看用量，不是新的授權：只能續做使用者已經同意的分批計畫。要他決定的事照一般方式問，不寫〔續做〕。
- 詳細面板新增「自動續做」一段：
  - 停止門檻：70／75／80（預設）／85%，紅燈也照這條線。
  - 停下來時：只記草稿／先歸檔／歸檔交接（預設）。選 85% 時後兩個停用並寫原因（「門檻 85% 時剩下的空間來不及歸檔，只能只記草稿」），改回 80% 以下恢復原本的選擇。
  - 標題列右邊顯示「沒有在續做」或「續做中・已自動 n 次（上限 15）」。
- /context：拿掉「每串最多 3 次」與「至少間隔 15 分鐘」，改成同一輪只送一次。
- 我這邊的配合：每批預估超過 15 萬就再拆；預估用前幾批的實際用量；工具輸出壓短。

### 建議換串的算法（v0.4.0 起改由 Claude 判斷，下面「腳本數工具呼叫」的部分已拿掉；換串成本實測仍待做）
- 「一輪」＝重讀一次上下文，一批裡每次工具呼叫都算；次數由腳本從對話樹數前幾批的平均。平常（沒有在續做）也用同一套（使用者同意）。
- **換串成本要用量的，不用估**（使用者：要確保取得正確的資料）。現在的公式只算「新串寫一次快取 k_w×B（約 29 萬）」，低估了：
  - 新串的起點：第一則正式回覆結束後，自動送一次 /context，拿精確大小。
  - 新串的建立成本：對話樹第一輪裡每次工具呼叫，逐次加總「當時上下文 × k_r ＋ 新增內容 × k_w」。
  - 舊串的交接成本：同一方法，量從「〔自動〕停」到〔交接就緒〕那一輪。
  - 合併腳本自己做交接，知道新舊串的對應：每次交接都記下實測，公式用最近幾次的平均；沒有資料時才用估計值（約公式的 2～3 倍）。
- 腳本做好後，知識庫 01 第⑫條的換串公式也要照改。

### 自動交接
- 觸發條件（使用者同意）：自動續做停下＋「停下來時」選歸檔交接＋「自動交接」開關打開。使用者在的時候，我照樣先問。
- 我做：歸檔、寫交接檔，開場白放在 `〔交接就緒〕開場白 N 字` 那一行下面的一個程式碼區塊。
- 腳本做：
  - 從對話樹讀那個區塊的原文（不經剪貼簿、不經畫面），核對字數、整則回覆只有一個，不對就不動作。
  - 照現有交接流程：舊串改名、同 Project 開新串、貼上並送出、新串改名。點標題列的 Project 連結是單頁換頁，同一個執行環境可以把文字直接帶過去。
- 自動交接關掉時：交接鈕亮「可以交接了」，按下去也用讀到的文字。

### 合併的其他好處（要做到）
- /context 的輸出只解析一次，用量與方格圖共用。
- 頁首順序寫死（⌄ → 用量標籤 → 交接鈕），不用再互相認。
- 停下與交接接起來（見上）。

## 待定（新對話串開工前先問使用者）
1. 新 repo 名稱與腳本名稱。建 repo：使用者收到 Claude GitHub App 要求新權限的信，裡面可能有「建立 repo」，建的時候實際試一次；可以的話，知識庫 27 第⑨條（雲端環境建不了 repo）要改寫；不行就給預填好的建立網址，請他建空 repo。
2. 自動交接後，新對話串要不要自己接著做：我建議要（開場白寫明已同意的剩餘分批計畫，新串照樣用〔續做〕），並設「連續自動交接最多 2 次」。使用者還沒回答。
3. 自動允許授權（使用者要，設定裡要有開關）：Claude 問要不要允許時由腳本代按。我的建議：預設關、只放行白名單（例：推送到他自己的 repo、clone、安裝套件）、每次自動允許都記在面板裡。要先看他實際看到的授權視窗截圖（還沒給）。環境的自動權限審核（例：clone 上游、pip 安裝被擋，要他在對話裡親口同意）不是按鈕，腳本按不到。
4. 面板還要加「自動交接」「自動允許授權（＋白名單）」：細節定案後補 mockup（照 01 第①條：一頁往下捲、區塊編號）。
5. 三支的舊設定怎麼搬（localStorage `ccm:` 等前綴）；`@downloadURL` 換了，使用者要安裝新的、移除三支舊的；三個舊 repo 的 README 要指向新的。

## mockup
- claude.ai 畫布〔上下文用量 自動續做（claude-context-meter v0.5.0）〕：https://claude.ai/artifact/7Qhk5vPNmKqQpZoKmqWiYC （Design 類型，一頁 5 區）。
- 使用者同意的有：面板寬 340→344（4 格分段選項＝4×73＋3×8＝316）、85% 時停用並寫原因、續做與停的訊息格式。
- 分段選項照語音輸入法設定頁的樣式（bgtsai/VoiceInputTW `tw/settings_ui/index.html` 的 `.seg`：選中 65×28、選項間距 16、框 36 高、外框圓角 12、選中圓角 9）。
- 畫的是合併前的用量面板；待定第 4 項定了之後要補上新設定。

## 相關檔案與測試
- 用量：`browser-tools/claude-context-meter/`（README.md 有預設值推導）。測試：`cd tests && python3 server.py &`，再跑 `python3 test.py ../ClaudeContextMeter.user.js`（9 項）、`test_ui.py`（11 項）、`test_tag.py`（4 項），Chromium＋Firefox；新規則要用改壞的版本反證。
- 交接：bgtsai/claude-chat-handover 的 `tests/`。方格圖：bgtsai/claude-context-usage-grid 的 `tests/`。
- 背景知識：知識庫 22 號第⑦節（代替使用者操作 claude.ai、穩定選擇器、輸入框貼上做法）、第⑧節（用量的資料來源、/context 代送、用量標記、用 Claude in Chrome 自己測）；03 號第㉒節（分段選項的格子）、第㉓節（頁首標籤與面板）；01 第⑧條（草稿）、第⑫條（換串公式）。
- 實機：使用者的 Chrome 裝了 Claude in Chrome，可以開自己的分頁讀 `window.__ccm`、對話樹，在真實頁面上驗證；最後要在 Firefox 實測。
