[Switch to English](README.md)

# Claude 對話工具（claude-chat-tools）

claude.ai 的 Tampermonkey 腳本。顯示對話空間用了多少、讓大工作分批自動做下去，並在舊對話被自動壓縮之前換到新對話串。

| 功能 | 做什麼 |
|---|---|
| **上下文用量** | 頁首顯示用量，點開有詳細面板，視窗底部有燈帶。送出訊息時附上 `[ctx 45%・45.0萬・Firefox]`，讓 Claude 也知道。同一個對話在兩個瀏覽器都開著時，只有最後送訊息的那個自動動作，3 分鐘沒動才由另一個接手 |
| **/context 方格圖** | 把 /context 的輸出收成按鈕，點開是 10×10 方格 |
| **自動續做** \* | Claude 做完一批後，腳本自動回「繼續」；下一批會超過你設的門檻時，改回「停」 |
| **交接** \* | 請 Claude 歸檔並寫好開場白，接著把舊對話串改名、在同一個 Project 開新對話串，再送出開場白。可以指定新對話串的名稱、模型和強度 |
| **Project 開場白** | 每個 Project 各記一份固定的開場白。換到新對話串時自動加在最前面；自己開新對話時，在 Project 頁按〔填入開場白〕 |
| **額度重置倒數** | 全螢幕翻頁鐘，倒數到額度重置 |
| **重置後補送** | 補送因額度用完而送不出去的自動訊息，並讓被切斷的那一輪接著做 |
| **設定同步** | 讓你的每個瀏覽器用同一套設定，存在你自己的 GitHub 私人 repo。預設關閉，[設定方法](#設定同步) |
| **自動允許授權** | 代你按 claude.ai 授權卡上的允許，預設關閉 |

\* 要先[跟你的 Claude 約定格式](#跟你的-claude-約定格式)。

介面有繁體中文和英文，會跟著 claude.ai 與瀏覽器的語言，也可以在面板的「語言 Language」自己選。

## 安裝

先裝 [Tampermonkey](https://www.tampermonkey.net/)，再點 [ClaudeChatTools.user.js](https://raw.githubusercontent.com/bgtsai/claude-chat-tools/main/ClaudeChatTools.user.js)。

點對話頁首的用量按鈕會打開面板，所有設定都在裡面。

<img src="docs/panel-zh-TW.png" width="344" alt="設定面板">

## 跟你的 Claude 約定格式

用量、方格圖和倒數裝好就能用。**自動續做、〔量用量〕、建議交接、自動開新對話串**要靠 Claude 在回覆裡寫固定格式，而 Claude 自己不會知道這些格式。

把 [rules/claude-rules.zh-TW.md](rules/claude-rules.zh-TW.md) 整份複製，放到下面**其中一個**地方：

| 放哪裡 | 適合 |
|---|---|
| Claude Project 的指示 | 建議。腳本會在同一個 Project 開新對話串，新的那一串也會帶著約定 |
| 你 repo 根目錄的 `CLAUDE.md` | 每次處理那個 repo 時都會載入 |
| 對話的第一則訊息 | 先試試看。換到新對話串後要再貼一次，或請 Claude 寫進開場白 |

放好之後，開一個新對話串，請 Claude「在最後一行寫〔量用量〕測試」。腳本接著送出一則〔自動〕訊息，就代表成功了（讀不到伺服器用量時會先送 /context）。

規則檔請選跟介面同一種語言的。Claude 寫的格式兩種語言都認得，但腳本自己送出的訊息會用介面的語言。

## 設定同步

可做可不做。你在好幾個瀏覽器使用 claude.ai 時，可以讓它們用同一套設定。不設定也能正常使用，而且腳本完全不會連線到 GitHub。

| | |
|---|---|
| **會同步** | 停止門檻、停下來時、自動交接、Project 開場白、語言、暫停 |
| **不會同步** | 自動允許授權、權杖、對話內容、每個對話串的進度 |
| **存在哪裡** | 你自己的 GitHub 私人 repo，一個叫 `claude-chat-tools.json` 的檔案。不會傳給腳本作者或其他人 |

**為什麼要私人 repo？** 公開的 repo 誰都看得到，所以腳本會拒絕連線到公開 repo。

**權杖（token）是什麼？** 讓腳本讀寫那個 repo 的鑰匙。它存在這個瀏覽器的 Tampermonkey 裡，只會送給 GitHub。產生時只開放這一個 repo，萬一外流，影響也只到這個 repo。

設定方法：

1. [建立私人 repo](https://github.com/new?name=claude-chat-tools-data&description=Claude+Chat+Tools+sync+data&visibility=private)。名稱和「私人」都已填好，按 **Create repository**。
2. [產生權杖](https://github.com/settings/personal-access-tokens/new?name=Claude+Chat+Tools+sync&expires_in=none&contents=write)。權限和不過期都已填好。確認 **Resource owner** 是 repo 的擁有者，在 **Repository access** 選 **Only select repositories**，再選剛才的 repo，然後產生並複製。權杖只會顯示一次。
3. 打開面板，在最下面的「設定同步」填 `你的帳號/claude-chat-tools-data` 和權杖，按「連線」。

其他瀏覽器在面板填同一組 repo 和權杖。第一次連線時，還沒改過的設定會以先連線的瀏覽器為準。

不想用了，就在每個瀏覽器的面板按「停止同步」，再到 [GitHub 的權杖頁](https://github.com/settings/personal-access-tokens)刪掉權杖。

## 使用前先知道

- 〔自動〕訊息是用你的身分送出的。約定裡寫明 Claude 不能把它當成你的同意，但這要靠 Claude 遵守，腳本擋不住。
- 「自動允許授權」會代替你按下允許。確定信任 Claude 在那個對話串裡會做的事，再打開。
- 隨時可以從面板或 Tampermonkey 選單暫停所有自動動作。

## 細節

- **停止門檻：**可選 40～55%，預設 50%。實測約 63% 就會被自動壓縮，所以要留空間交接。這個瀏覽器遇過更低的壓縮點時，門檻會自動往下調，面板上會註明。
- **燈號：**45% 起亮黃燈，到停止門檻亮紅燈，Claude 建議換對話串時亮藍燈。流動的光代表自動動作暫停中。
- **用量從哪裡來：**伺服器回報的實際用量。讀不到時，改用最近一次 /context 的結果，加上之後新增內容的估算。
- **什麼時候不會自動動作：**標題開頭是 `(old)`，或最後一則訊息超過 14 天的對話串。同一個對話串開在兩個分頁時，只有一個分頁會動作。
- **新對話串的設定：**跟 Claude 說「下一串叫什麼、用哪個模型、強度多少」，它會照約定寫給腳本。沒說的話，名稱加一號，模型和強度沿用舊的那一串。選不到，或那個模型要另外付費時，照樣開新對話串，並在第一則訊息註明。claude.ai 會記住最後用的模型和強度，所以你下一次自己開的新對話也會是它。
- **Project 開場白：**在那個 Project 的任何一個對話打開面板就能編輯，沒設定就什麼都不加。內容存在你的瀏覽器裡；有開設定同步時，也會存進你的私人 repo。不要把密碼或權杖寫進去。
- **強制換串：**Claude 寫不了交接時，自己複製開場白，再按面板上的「強制換串」。
