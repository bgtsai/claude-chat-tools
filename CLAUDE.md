# claude-chat-tools（Claude 對話工具）

claude.ai 的 Tampermonkey 腳本，只有一個檔案 `ClaudeChatTools.user.js`；功能說明看 README。
**各版本紀錄、踩過的坑、當初為什麼這樣定：`docs/開發紀錄.md`**（很長，用 grep 找，不要整份讀）。這份只放現況：新版本的紀錄寫進那裡，這裡只改有變的地方。

## 現況（2026-12-16）
- 正式版 v0.16.0（`main` 與 `dev` 相同）。門檻、自動下調、到門檻自動代送交接、之後自動開新對話串，使用者實機通過（Chrome）。
- 實際壓縮點約 64 萬（63.3 萬的下一輪就被壓縮），不是 78 萬或 96.7 萬。黃燈 45%；停止門檻選項 40／45／50／55%、預設 50%，再依實測壓縮紀錄自動下調（最低壓縮點 − 13%，下限 35%）。
- 用量來源：優先讀伺服器實際用量（`/v1/code/sessions/<cse_…>` 的 `context_usage`），讀得到就不自動送 /context；讀不到才用「最近一次 /context ＋ k × 之後新增的估算」。

## 改版流程
1. 先讀知識庫 33 號；改介面再讀 03 號第㉔節。
2. 私人 repo `bgtsai/userscript-debug-shells` 的 `dev.js start`，只改隔壁 `claude-chat-tools-dev` 裡的腳本，`dev.js push` 推 `dev`；全部測完、使用者同意才 `dev.js finish`。這個 repo 要完整 clone。
3. claude.ai 上由使用者從 Tampermonkey 選單按「開始除錯」，Claude 不能自己啟動；Claude in Chrome 在 claude.ai 跑不了 JS，用截圖核對左下角標籤的版本與指紋。**結束由 Claude 做**：到控制頁送 `off`，claude.ai 分頁重新整理就恢復正式版（2026-12-16 實機驗過），不用請使用者按。
4. 改 `UI_CSS` 時，知識庫 `_templates/ui/scheme-A/` 與 03 方案庫 A 一起改。

## 結構
- 模組之間用外層的 `TOOLS`：`TOOLS.meter`（用量：state、opts、load/save、requestHandoff）、`TOOLS.handover.run(text, {auto})`、`TOOLS.cooldown`（翻頁鐘）、`TOOLS.hdr()`（找頁首的標題與 ⋯；claude.ai 改版掛不上時先看這裡）。
- 有 `@grant`，整支在沙盒裡：攔 fetch、掛除錯物件都走 `PAGE`（unsafeWindow）。
- 所有自動動作先過總閘 `gate()`（暫停、(old)、超過 14 天）與 `takeLock`（同一串兩個分頁），再進 `runAutos`。新的自動動作也要走這條；送訊息一律用 `fillSend()`。
- 面板與頁首的樣式只有 `UI_CSS` 一份：用現成 class 與 token，不寫 inline 顏色；不在執行時量寬度（v0.15.2 因此出過錯）。
- `handleOver()` 只在「這個分頁親眼看到那一輪做完」時代送交接，打開早就超過門檻的舊串不會突然送出。
- 設定與狀態在 localStorage `ccm:` 前綴。查問題先看 `ccm:opt`（設定）、`ccm:compactLog`（每次壓縮前的用量）、`await:<cid>`（在等交接）、`over:<cid>`（到門檻已代送過）。

## Claude 這邊怎麼配合（腳本認的格式）
- 到階段結束點、判斷換串划算時（下一階段要做多少只有我知道），回覆**最後一行**：`〔建議交接〕目前 NN%，下一階段約 X 次工具呼叫，換新對話串約 N* 次後回本。`（不另加「要我準備交接內容嗎？」：開關開著會自動請我交接，關著交接鈕會亮）。自動續做中判斷該換時，這行代替〔續做〕。在討論中提到這個格式時不要寫在行首。
- 新對話串讀完 01 與交接後、開工前，回覆最後一行寫 `〔量用量〕開工前量實際 B`，這一則不開工（01 v2.63）；使用者說「自動換串」時，最後一行直接寫〔建議交接〕。
- 需要準確用量時（剛壓縮過、開工前標記不可信、跟我的判斷差很多），回覆**最後一行**：`〔量用量〕<原因>`。收到〔自動〕已校正用量（Claude 要求）後：開工前量的就照結果開工或先存草稿，其他只回一兩行判斷。
- 一批做完、草稿推送後，回覆**最後一行**：`〔續做〕下一批：<名稱>；預估 <N> 萬；剩 <M> 批（含這批）`。只用在使用者已同意的分批計畫；要他決定的事照常問，不寫這行。
- 收到 `〔自動〕停：…` 且第二行要準備交接時，或收到 `〔自動〕請歸檔、準備交接內容…`（使用者按了交接鈕）時：歸檔、寫交接、推送，然後回覆裡寫一行 `〔交接就緒〕開場白 <N> 字`，下面接**唯一一個**程式碼區塊放開場白；N 是區塊內文的字數（Python `len()`，不含 ``` 那兩行）。整則回覆只能有這一個程式碼區塊。

## 待辦與還沒驗的
- 換串成本實測（交接前後量新舊串的工具呼叫成本）還沒做；目前人工記在知識庫 `_pending/換串成本紀錄.md`。
- 額度用完時送出的訊息在 claude.ai 的實際樣子，補送的偵測條件有一部分是推測。

## 測試
`cd tests && python3 server.py &`，再一支一支跑 `python3 <測試>.py ../ClaudeChatTools.user.js`。例外：`test_handover.py` 的參數是引擎名（`chromium firefox`），腳本固定讀上一層的檔案。
- 測試共用 server.py 的狀態，**一律依序跑**；`test_auto.py` 兩個引擎都會跑，要留 10 分鐘以上。
- 測還沒轉正的版本：把 `tests/` 與 `dev` 的腳本複製到同一個暫存資料夾再跑。
- 只跑一個引擎：多數支援 `ENGINES=chromium`；`test_gate.py`、`test_resume.py` 把引擎名接在腳本路徑後面；`test.py`、`test_ui.py`、`test_tag.py`、`test_cool.py`、`test_auto.py`、`test_grid.py` 固定兩個引擎。
- 沒有 Firefox：`python3 -m playwright install firefox`。
- 新規則要用改壞的版本反證（部分測試最後一個參數是壞版名稱，清單在各檔的 `MUT`）。

## 背景知識
知識庫 22 號第⑦⑧節（代替使用者操作 claude.ai、用量的資料來源）、03 號第㉒～㉔節（分段選項、頁首標籤、設計系統）、01 號第⑫條（換串與固定格式）。
