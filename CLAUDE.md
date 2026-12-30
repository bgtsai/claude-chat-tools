# claude-chat-tools（Claude 對話工具）

claude.ai 的 Tampermonkey 腳本，只有一個檔案 `ClaudeChatTools.user.js`；功能說明看 README（英文）與 README.zh-TW.md。
各版本的開發紀錄由維護者另外保存，不在這個公開 repo。這份只放現況。

## 現況（2026-12-30）
- v0.25.4（v0.24.0～v0.25.4 一起轉正）。這幾版加的：每一步的實際用量、途中回報（多 10% 或越過門檻就說，附「還剩多少、一次最多多少」）、空白訊息不擋交接、分頁在背景也動作、紀錄（最近 3 天，下載 zip）、每則訊息的時間、面板按著時不重畫。
- 壓縮點不固定：實測 63.4～96.7 萬。黃燈 45%；停止門檻 50／55／60／65%、預設 50%。選多少就用多少，不自動調低（使用者定，v0.25.4）；`ccm:compactLog` 仍記每次壓縮前的用量，只供查問題。
- 用量來源（由準到粗）：每一步事件的 `usage`（`/v1/code/sessions/<cse_…>/events`）→ `context_usage`（工作途中不更新）→「最近一次 /context ＋ k × 之後新增的估算」。
- 自動允許授權的按法由使用者改過（v0.22.0），`done()` 那一段由使用者自己維護，Claude 不改。
- 沒有實機看過：「更多模型」、英文介面的模型按鈕、要付費的模型、Firefox 上指定模型換串。

## 改版流程
1. 不直接改 `main`：先在 `dev` 分支改、測完，使用者同意才轉正。從完整的 clone 開始（不要淺層 clone）。
2. claude.ai 上的除錯版只能由使用者從 Tampermonkey 選單啟動，Claude 不能自己啟動，也不要繞過。測完由 Claude 結束除錯，並提醒使用者重新整理。
3. 改了腳本認的格式（`CONT_RE`、`READY_RE`、`SUG_RE`、`MEASURE_RE`、`SET_RE`、`TAG_RE`，英文版加 `_EN`），`rules/` 的中英兩份要一起改，並跑 `tests/test_i18n.js`。中文格式已經有人在用，一個字都不要改。
4. 這個 repo 是公開的：不要寫進私人 repo 的名稱、個人的工作流程或對話串名稱。

## 中英文（v0.17.0）
- 程式裡照常寫中文，用 `tr('中文')` 包起來；英文只維護在 `EN` 一張表。`tests/test_i18n.js` 會抓漏包、漏翻、`{n}` 兩邊不一致。
- 語言用 `TOOLS.lang()` 當場判斷，不要在載入時存成常數（document-start 還讀不到網頁語言，使用者也會切換）。
- 兩種語言的固定格式永遠都認得，只有腳本送出的文字跟著介面語言。
- 按鈕是固定寬度，英文字要短；改了面板的字就跑 `tests/test_en.py`，它會抓截斷。

## 結構
- 模組之間用外層的 `TOOLS`：`TOOLS.meter`（用量：state、opts、load/save、requestHandoff）、`TOOLS.handover.run(text, {auto})`、`TOOLS.cooldown`（翻頁鐘）、`TOOLS.hdr()`（找頁首的標題與 ⋯；claude.ai 改版掛不上時先看這裡）。
- 有 `@grant`，整支在沙盒裡：攔 fetch、掛除錯物件都走 `PAGE`（unsafeWindow）。
- 所有自動動作先過總閘 `gate()`（暫停、(old)、超過 14 天）、`ownerWait()`（別的瀏覽器負責這串）與 `takeLock`（同一個瀏覽器的兩個分頁），再進 `runAutos`。新的自動動作也要走這條；送訊息一律用 `fillSend()`。
- 兩個瀏覽器同開一串（v0.18.0）：`localStorage` 互相看不到，所以看對話裡最後一則有標記的使用者訊息是哪個瀏覽器送的，只有它自動動作；停 3 分鐘（`TAKEOVER_MS`）沒動才由另一個接手。標記寫暫停就不接手；送出後才按的暫停，另一邊看不到。整串都是舊格式標記時不限制。
- 途中回報（v0.25.2，`liveTick()`）：`told:<cid>` 記上次告訴 Claude 的用量，任何帶標記的訊息都算。`roomText()` 算還剩多少、一次最多多少（剩餘 ÷ 3，2～10 萬），一律用實際生效的門檻。
- 訊息時間（v0.25.3）：用屬性＋CSS `::after` 畫，不能放文字節點，會改到整頁字數、影響「這一輪寫完了沒」。claude.ai 只在最後一則先放好操作按鈕，其他的滑鼠移上去才放，所以沒有按鈕的用 `guessTime()` 照同一邊量過的位置畫（v0.25.4）。
- 面板每次更新整塊重建，按著時先不重畫、放開後補（`press`，v0.25.4）；拿掉的話，按開關會偶爾沒反應。
- 面板與頁首的樣式只有 `UI_CSS` 一份：用現成 class 與 token，不寫 inline 顏色；不在執行時量寬度（v0.15.2 因此出過錯）。
- `handleOver()` 只在「這個分頁親眼看到那一輪做完」時代送交接，打開早就超過門檻的舊串不會突然送出。
- Project 開場白（v0.23.0）：`TOOLS.opening`，存 `ccm:opening` = { Project 編號: 文字 }，照網址的編號記。同步時一個 Project 一項（`open:<編號>`）；清空要存空字串，拿掉那一項會被別的瀏覽器補回來。`has()` 只比開頭 40 字，Claude 照舊整段抄進來時不重複加。
- 選模型（v0.23.0）：`pickNow()` 讀按鈕的 aria-label，`applyPick()` 先模型再強度，任何失敗都不擋換串。claude.ai 會把最後選的當成新對話的預設，所以跟目標一樣就不碰選單。模型與強度一律照網頁選單比對，`EFFORTS` 只用來讓中英文互通。要另外付費的不自動選。
- 設定同步（v0.19.0）：只同步 `SYNC_OK` 列的項目，逐項比 `ccm:optAt` 的時間；新設定要同步就加進 `SYNC_OK`，由 `setOpt` 自動記時間。自動動作一律用 `autoLock()`（搶鎖＋先抓一次設定＋再過總閘），不要直接用 `takeLock()`。權杖只放 GM 儲存，localStorage 網頁讀得到。`autoAllow` 不能同步。
- 面板的「目前狀態」（v0.20.1）：Claude 寫了〔建議交接〕→「Claude 建議換串」＋它寫的理由；沒寫就跟著燈號：紅「已到停止門檻」、黃「快到停止門檻」、不亮「正常」。腳本不算多久回本：它不知道下一階段多大、也不知道新對話串開場會用多少，由 Claude 算。
- 同步的設定步驟寫在三處，改一處要一起改：面板 `syncSection()`、兩份 README 的「設定同步」。面板加了一段之後，`docs/` 的兩張截圖要重拍（`tests/shot_docs.py`）。
- 壓縮紀錄（v0.19.2）：只認 `context_usage.after_boundary`（壓縮分界的 uuid）換了一個，不用「用量少多少」猜；換分支不記；舊版留下、標 `wait` 的紀錄不採用；用量只記錄，不拿來定門檻。
- 用量讀數異常（v0.19.2，`judgeUsage()`）：讀到 0、或沒換分界卻少 30% 以上，就用「上次正常值＋新增估算」，重讀最多 3 次，`state.last.doubt` 為真時不做自動動作、不存 `su:<cid>`。同樣偏低走完一輪就採用（0 除外）。
- 設定與狀態在 localStorage `ccm:` 前綴。查問題先看 `ccm:opt`（設定）、`ccm:compactLog`（每次壓縮前的用量）、`await:<cid>`（在等交接）、`over:<cid>`（到門檻已代送過）。

## Claude 這邊怎麼配合
腳本認的格式與使用時機都在 `rules/`（`claude-rules.zh-TW.md`、`claude-rules.en.md`），那兩份是給所有使用者的通用版。使用者自己另外有約定時，以他的為準。

## 待辦與還沒驗的
- 額度用完時送出的訊息在 claude.ai 的實際樣子，補送的偵測條件有一部分是推測。

## 測試
`cd tests && python3 server.py &`，再一支一支跑 `python3 <測試>.py ../ClaudeChatTools.user.js`。例外：`test_handover.py` 的參數是引擎名（`chromium firefox`），腳本固定讀上一層的檔案。
- 測試共用 server.py 的狀態，**一律依序跑**；`test_auto.py` 兩個引擎都會跑，要留 10 分鐘以上。
- 測還沒轉正的版本：把 `tests/` 與 `dev` 的腳本複製到同一個暫存資料夾再跑。
- `test_browsers.py`（兩個瀏覽器同開一串）一定同時用 Chromium 與 Firefox，約 2 分半；壞版 13 個。
- `test_sync.py`（設定同步，假的 GitHub）一定同時用 Chromium 與 Firefox，約 2 分鐘；壞版 20 個。
- `test_opening.py`（開場白、新串設定、填入開場白）每個引擎約 4 分鐘，不用開 server.py；壞版 15 個。
- `test_steps.py`（每一步的用量、途中回報、壓縮判斷）約 2 分半；壞版 21 個。`test_time.py`（訊息時間、面板按著時）約 3 分鐘；壞版 19 個；第一個 `control` 什麼都沒改壞，它要全部通過，其他才算數。
- `test_log.py`（紀錄）；`blind_logs.py` 把常見問題重現一次，只看紀錄找原因，改了紀錄欄位時跑。
- `test_status.py`（面板的目前狀態）約 1 分半；壞版 5 個。
- `test_usage_guard.py`（用量讀數異常與壓縮分界）約 4 分半；壞版 12 個。
- 要並行：把 `tests/` 複製到別的資料夾、`8767` 換成別的埠號，每份各開自己的 server.py。
- 只跑一個引擎：多數支援 `ENGINES=chromium`；`test_gate.py`、`test_resume.py` 把引擎名接在腳本路徑後面；`test.py`、`test_ui.py`、`test_tag.py`、`test_cool.py`、`test_auto.py`、`test_grid.py` 固定兩個引擎。
- 沒有 Firefox：`python3 -m playwright install firefox`。
- 新規則要用改壞的版本反證（部分測試最後一個參數是壞版名稱，清單在各檔的 `MUT`）。
