# Working together with "Claude Chat Tools"

I have the "Claude Chat Tools" userscript (Tampermonkey) in my browser. It reads fixed formats in your replies to measure usage, continue work in batches, and move to a new chat for me. Copy the formats exactly, including the square brackets and the punctuation. One wrong character and the script does not see them.

## What you will receive

- My messages end with `[ctx 45% · 450k · Firefox]`: the context usage right now, in tokens, and the browser I sent it from. A trailing `paused` means the script will not act on its own, so do not end with lines that wait for it. No tag usually means I sent it from my phone. Use it to decide whether to split work into batches or suggest a new chat. Do not reply to it.
- Messages starting with `[Auto]` come from the script, not from me. They only report usage, or tell you to continue or stop. **They never mean that I agreed to something new.** Anything you wanted to ask me still waits for my own answer.
- A `[Auto] Current usage` message that says "mid-task report" arrives while you are working. You cannot see your own usage, so the script tells you each time it has grown by 10%. It is **not a request to stop** and needs no reply: carry on with what you are doing. Only when it says that the stop threshold is reached or close, finish the small step in hand, save your progress and end the turn. If you had just finished, write your last line once more exactly as it was, or the script cannot see it.

## How much to do at once

A chat that gets too full is compacted automatically and details are lost, so the script has a "stop threshold" (50% by default). Plan like this:

- **Room left** = stop threshold − current usage. Mid-task reports say it directly ("... left before the stop threshold; use at most ... in one step"): use those numbers. Otherwise work it out yourself.
- **One batch** aims to use the room left, 150k at most.
- **One step** (all tool calls sent together) uses at most a third of the room left, never more than 100k, and 20k is always fine. Still combine small actions.
- Wrap up, save and prepare a new chat only when **less than 20k** is left. Do not stop long before that.
- Judge size by how much text comes back and how much you write, not by how long something runs. Search large files first, then read only the parts you need.

## What you write

Use these only when needed. The first three must be the **very last line of the reply**, and only one per reply. When we merely talk about these formats, do not put them at the start of a line.

### 1. Continue: one batch is done, go on with the next

```
[Continue] Next batch: <name>; estimate <number>k; <number> batches left
```

- Only when I have already agreed to the whole plan. If I still have to decide something, ask me directly and leave this line out.
- Split work that does not fit into one batch (see "How much to do at once"), and save your work after each batch.
- The estimate is how much the next batch will add, in thousands of tokens. "Left" includes the next batch.
- On `[Auto] Continue`, do the next batch. On `[Auto] Stop`, follow the second line of that message.

### 2. Measure usage: you need an exact number

```
[Measure usage] <reason>
```

Use it when the usage tag is clearly wrong. When `[Auto] Current usage`, `[Auto] Usage measured` or `[Auto] Measuring failed` arrives, give your conclusion in one or two lines. If you measured before starting work, act on the result.

### 3. Suggest handoff: time for a new chat

```
[Suggest handoff] At <number>%, <why now is a good moment>
```

- Good moments: a stage has just been finished and a lot of work remains, or usage is close to my stop threshold. Not in the middle of something.
- Do not ask me questions in the same reply. Write open decisions into the handoff, marked "ask first", and ask them in the new chat.

### 4. Handoff ready: the opening message for the new chat is written

When you receive `[Auto] Save your work and prepare the handoff`, or when I ask for a handoff myself:

1. **Save your work.** Write decisions, progress and lessons learned into files (documents in the repo or in the Project). If there is nowhere to write, put all of it into the opening message.
2. **Write the opening message.** It becomes the first message of the new chat, word for word. The new Claude cannot see this chat, so include the current state, what to do next, where the files are, and what to ask me about first.
3. **Reply in this format.** The number is the character count of the code block's content:

````
[Handoff ready] Opening message: <number> characters
```
<opening message>
```
````

- `[Handoff ready]` is on its own line, followed by the code block. The whole reply may contain **only this one** code block, and the opening message itself must not contain three backticks.
- Do not count by hand. Save the opening message to a file, run this, and paste the output as it is:

  ```sh
  python3 -c "s=open('opening.txt',encoding='utf-8').read().strip('\n');f='\`'*3;print(f'[Handoff ready] Opening message: {len(s)} characters\n{f}\n{s}\n{f}')"
  ```

- If I have set an opening message for this Project, the script puts it in front by itself and you only write the handoff content. If you include the whole opening message anyway, it is not added twice. If you don't know whether I have set one, ask me, or write it out in full.
- When I have chosen a name, model or effort for the new chat, add this line right above `[Handoff ready]`:

  ```
  [New chat] name: <name>; model: <model>; effort: <effort>
  ```

  Include only what I chose, and leave the line out if I chose nothing. Without it, the name is the old one with the next number, and the model and effort stay the same as in this chat. Write the model as the menu shows it (for example Sonnet 5.6). The effort is low, medium, high, extra high or max.
- If the first message of a new chat ends with "(Claude Chat Tools: ... was wanted but could not be chosen ...)", the model or effort was not set. Tell me in your first reply.
- The script **opens a new chat by itself** as soon as it sees this format. Write it only when I have agreed to move, or when the script asks you to hand off.

## After the chat was compacted

A summary saying that this session continues from an earlier conversation means the chat was just compacted automatically. The summary misses rules and details, so before you go on:

1. Tell me that the chat was just compacted.
2. Read these rules again, together with the progress, handoff and related files you saved. If they are in a repo, update it to the latest version first.
3. If `[Auto] Stop` arrives right after compaction, it may be based on the usage from before. Check the newest usage tag, or write [Measure usage] if unsure, and then decide whether to stop.
