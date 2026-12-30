[切換至中文](README.zh-TW.md)

# Claude Chat Tools

A Tampermonkey userscript for claude.ai. It shows how full the context is, continues long work in batches, and moves to a new chat before the old one gets compacted.

| Feature | What it does |
|---|---|
| **Context usage** | Shows the usage in the header, with a details panel and a colored light at the bottom of the window. Adds `[ctx 45% · 450k · Firefox]` to your messages so Claude knows it too, and tells it again after every extra 10% while it is working. If the same chat is open in two browsers, only the one you last sent from acts on its own; the other takes over after 3 idle minutes |
| **/context grid** | Folds the output of /context into a button that opens a 10×10 grid |
| **Auto-continue** \* | When Claude finishes a batch, the script answers "continue", or "stop" if the next batch would go over your threshold |
| **Handoff** \* | Asks Claude to save its work and write an opening message, then renames the old chat, opens a new one in the same Project, and sends the message. You can choose the name, model and effort of the new chat |
| **Opening message** | Keeps one fixed opening message for each Project. It is added in front when moving to a new chat. When you start a chat yourself, press Insert opening on the Project page |
| **Message times** | Shows when each message was sent, and when each reply started and finished |
| **Countdown** | A full-screen flip clock until your usage limit resets |
| **Send after reset** | Sends the script's own messages that the limit blocked, and continues a turn that was cut off |
| **Settings sync** | Keeps the same settings in all your browsers, stored in your own private GitHub repo. Off by default, see [how to set it up](#settings-sync) |
| **Auto-allow** | Presses the allow button on claude.ai permission cards for you. Off by default |

\* These need [step 2: give Claude the rules](#step-2-give-claude-the-rules) first.

The interface is in English or Traditional Chinese. It follows claude.ai and your browser, or choose one under "語言 Language" in the panel.

## Getting started

Three steps, about 5 minutes. If you only want the usage display, the grid and the countdown, step 1 is enough.

### Step 1: Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser.
2. Click [ClaudeChatTools.user.js](https://raw.githubusercontent.com/bgtsai/claude-chat-tools/main/ClaudeChatTools.user.js) and press Install.
3. Open any chat on claude.ai, and reload chats that were already open. A percentage next to the title means it works.

Click that percentage to open the panel with all settings.

<img src="docs/panel-en.png" width="344" alt="The settings panel">

### Step 2: Give Claude the rules

Auto-continue and handoff depend on fixed formats in Claude's replies. Claude does not know them by itself, so you have to tell it.

1. Open the [rules in English](rules/claude-rules.en.md) and copy the whole file with the Copy raw file button at the top right.
2. Paste it into **one** of these places:

| Where | Good for |
|---|---|
| The instructions of your Claude Project | Recommended. The script opens new chats in the same Project, so they get the rules too |
| `CLAUDE.md` in the root of your repo | Loaded every time you work on that repo |
| The first message of a chat | Trying it out. Paste it again in the new chat, or have Claude include it in the opening message |

Use the rules in the language of your interface. Formats written by Claude are recognized in both languages, but the script sends its own messages in the interface language.

### Step 3: Try it

Start a new chat and ask Claude to "write [Measure usage] test as the last line". If the script answers the reply with `[Auto] Current usage`, it works.

To let it move to a new chat by itself at the threshold, turn on Auto handoff in the panel (When stopping must be set to Hand off, which is the default).

## How a normal day looks

1. You give Claude a big task. It splits the work into batches and you agree.
2. After each batch Claude writes [Continue] and the script answers "continue", even when you are away.
3. At the **stop threshold** the work stops. With Auto handoff on, the script asks Claude to save its progress and write an opening message, then opens a new chat that carries on.

When something needs your decision, Claude still asks you and waits.

## What usage means

Claude reads the whole chat again for every reply. A chat can only hold so much text. When it is almost full, claude.ai **compacts** the earlier part into a summary, and details are lost. Usage is how much of that space is taken.

**What makes it grow?** The text you write, the text Claude writes, and the text its tools return. Long does not mean large: a ten-minute test that prints one line adds almost nothing, while reading several big files at once can add more than ten percent.

**Pasting or uploading?** Pasted text stays in the chat in full. Upload long logs or data as a zip instead: Claude can search it first and read only the parts it needs.

**Why does the script report it?** Claude cannot see its own usage. The script adds the number to your messages, and while Claude is working it also says how much room is left and how much to use in one step.

**Why not wait until it is full?** The point of compaction varies. It has happened at 63% and as late as 97%. The stop threshold is 50% by default, so Claude still has room to save its work and hand off.

**Already compacted?** You can stay in the same chat. The rules ask Claude to tell you, then read the rules, its progress and the related files again before going on. If it does not, say "this chat was just compacted, please read the rules and your progress again".

## Running in the background

The script also works in a background tab, but the tab must stay open and the computer must stay awake.

On Windows, Firefox treats a fully covered window as hidden, which can slow the script down. Open `about:config`, set `widget.windows.window_occlusion_tracking.enabled` to `false`, and restart Firefox.

## When something goes wrong

Reload the page first, then check that the panel shows the newest version.

If that does not help, open the panel, press Save log under Log at the bottom, and give the zip to Claude. It covers the last 3 days: when the script checked, what it saw and why it did nothing. **It contains no chat text.**

## Settings sync

Optional. If you use claude.ai in several browsers, they can share the same settings. The script works fine without it, and then never connects to GitHub.

| | |
|---|---|
| **Synced** | Stop threshold, when stopping, auto handoff, message times, opening messages, language, pause |
| **Not synced** | Auto-allow, the token, your chats, the progress of each chat |
| **Stored in** | Your own private GitHub repo, in one file named `claude-chat-tools.json`. Never sent to the script author or anyone else |

**Why a private repo?** Anyone can read a public one, so the script refuses to connect to it.

**What is the token?** The key that lets the script read and write that repo. It stays in Tampermonkey in this browser and is only sent to GitHub. Give it access to this one repo, so a leak could not reach your other repos.

To set it up:

1. [Create a private repo](https://github.com/new?name=claude-chat-tools-data&description=Claude+Chat+Tools+sync+data&visibility=private). The name and Private are already filled in. Click **Create repository**.
2. [Create a token](https://github.com/settings/personal-access-tokens/new?name=Claude+Chat+Tools+sync&expires_in=none&contents=write). The permission and no expiration are already filled in. Check that **Resource owner** is the owner of the repo, pick **Only select repositories** under **Repository access**, choose the repo, then generate and copy the token. GitHub shows it only once.
3. Open the panel. Under Settings sync at the bottom, enter `your-account/claude-chat-tools-data` and the token, then press Connect.

Enter the same repo and token in your other browsers. Settings you have not changed yet follow the browser that connected first.

To stop, press Stop under Settings sync in each browser, then delete the token on [GitHub's token page](https://github.com/settings/personal-access-tokens).

## Know before you use it

- `[Auto]` messages are sent as you. The rules tell Claude not to take them as your consent, but that depends on Claude following them. The script cannot enforce it.
- Auto-allow presses "allow" in your place. Turn it on only when you trust what Claude will do in that chat.
- You can pause all automation at any time, in the panel or in the Tampermonkey menu.

## Details

- **Stop threshold.** Choose 50 to 65%, the default is 50%. The higher it is, the more likely a chat gets compacted before the handoff. If that keeps happening, choose a lower one.
- **Lights.** Yellow from 45%, red from the stop threshold, blue when Claude suggests a new chat. A flowing light means automation is paused.
- **Where the number comes from.** The usage the server reports. If that cannot be read, the last /context plus an estimate of everything since.
- **When the script stays out.** It does nothing on its own in chats whose title starts with `(old)`, or whose last message is more than 14 days old. With the same chat open in two tabs, only one of them acts.
- **Settings of the new chat.** Tell Claude the name, model or effort you want for the next chat, and it passes them to the script in the agreed format. Otherwise the name gets the next number, and the model and effort stay the same as in the old chat. If a model cannot be chosen or costs extra, the new chat is opened anyway and its first message says so. claude.ai remembers the last model and effort used, so the next chat you start yourself will use them too.
- **Opening message.** Edit it in the panel of any chat in that Project. Nothing is added if it is not set. It is stored in your browser, and also in your private repo if settings sync is on. Do not put passwords or tokens in it.
- **Force.** If Claude cannot write the handoff, copy your own opening message and press Force in the panel.
