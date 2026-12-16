[切換至中文](README.zh-TW.md)

# Claude Chat Tools

A Tampermonkey userscript for claude.ai. It shows how full the context is, continues long work in batches, and moves to a new chat before the old one gets compacted.

| Feature | What it does |
|---|---|
| **Context usage** | Shows the usage in the header, with a details panel and a colored light at the bottom of the window. Adds `[ctx 45% · 450k · Firefox]` to your messages so Claude knows it too. If the same chat is open in two browsers, only the one you last sent from acts on its own; the other takes over after 3 idle minutes |
| **/context grid** | Folds the output of /context into a button that opens a 10×10 grid |
| **Auto-continue** \* | When Claude finishes a batch, the script answers "continue", or "stop" if the next batch would go over your threshold |
| **Handoff** \* | Asks Claude to save its work and write an opening message, then renames the old chat, opens a new one in the same Project, and sends the message |
| **Countdown** | A full-screen flip clock until your usage limit resets |
| **Send after reset** | Sends the script's own messages that the limit blocked, and continues a turn that was cut off |
| **Auto-allow** | Presses the allow button on claude.ai permission cards for you. Off by default |

\* These need [an agreement with your Claude](#agree-on-the-formats-with-your-claude) first.

The interface is in English or Traditional Chinese. It follows claude.ai and your browser, or choose one under "語言 Language" in the panel.

## Install

Install [Tampermonkey](https://www.tampermonkey.net/), then click [ClaudeChatTools.user.js](https://raw.githubusercontent.com/bgtsai/claude-chat-tools/main/ClaudeChatTools.user.js).

Click the usage button in the chat header to open the panel with all settings.

<img src="docs/panel-en.png" width="346" alt="The settings panel">

## Agree on the formats with your Claude

The usage display, the grid and the countdown work right away. **Auto-continue, measuring on request, handoff suggestions and opening the new chat** depend on fixed formats in Claude's replies, and Claude does not know them by itself.

Copy all of [rules/claude-rules.en.md](rules/claude-rules.en.md) to **one** of these places:

| Where | Good for |
|---|---|
| The instructions of your Claude Project | Recommended. The script opens new chats in the same Project, so they get the rules too |
| `CLAUDE.md` in the root of your repo | Loaded every time you work on that repo |
| The first message of a chat | Trying it out. Paste it again in the new chat, or have Claude include it in the opening message |

Then start a new chat and ask Claude to "write [Measure usage] test as the last line". If the script sends /context and then an `[Auto]` message, it works.

Use the rules file in the language of your interface. Formats written by Claude are recognized in both languages, but the script sends its own messages in the interface language.

## Know before you use it

- `[Auto]` messages are sent as you. The rules tell Claude not to take them as your consent, but that depends on Claude following them. The script cannot enforce it.
- Auto-allow presses "allow" in your place. Turn it on only when you trust what Claude will do in that chat.
- You can pause all automation at any time, in the panel or in the Tampermonkey menu.

## Details

- **Stop threshold.** Choose 40 to 55%, the default is 50%. Claude was measured to compact a chat at about 63%, so this leaves room for the handoff. If this browser sees a lower compaction point, the threshold moves down by itself and the panel says so.
- **Lights.** Yellow from 45%, red from the stop threshold, blue when Claude suggests a new chat. A flowing light means automation is paused.
- **Where the number comes from.** The usage the server reports. If that cannot be read, the last /context plus an estimate of everything since.
- **When the script stays out.** It does nothing on its own in chats whose title starts with `(old)`, or whose last message is more than 14 days old. With the same chat open in two tabs, only one of them acts.
- **Force.** If Claude cannot write the handoff, copy your own opening message and press Force in the panel.
- **Settings sync.** Enter a private GitHub repo and a token at the bottom of the panel (the token only needs read and write access to Contents in that repo). The stop threshold, when stopping, auto handoff, language and pause then stay the same in your other browsers. Set it up once in each browser. Without it, the script never connects to GitHub. Auto-allow is not synced, and the token stays in that browser.
