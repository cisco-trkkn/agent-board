---
name: "new-bot"
description: Make a Discord bot in Chrome, with the user only at the captcha and the token. Load it when the user asks to top up the spare bots, or to make a bot for a project.
---

# Make a Discord bot

Claude drives the Developer Portal with Claude in Chrome; the user is at the Mac.

**The user's part.** Claude never solves a captcha, never reads or types a token and never uses the clipboard for it. At each captcha and each token, say what to do and stop until the user says it is done.

**After Reset Token.** The page keeps showing the token, so from that press on its tab is off limits for good: the user closes the tab before saying done, you never screenshot or read it again, and any later portal step opens a new tab. The terminal the user pastes into is theirs: leave it unread (`tmux-ctl read` too). The token goes into the hidden prompt and nowhere else, never into this chat; one that lands anywhere else is reset again.

## Which bot

- **A spare** (topping up): steps 1 to 5, then **File a spare**. No channel, bridge or lead. `tmux-ctl discord spare list` shows what is left; make bots until there are three, each named the next free `spare-N`.
- **A project's own bot**: all nine steps.

A spare that `spare list` shows as `claimed` by an abandoned setup needs no new bot: `tmux-ctl discord spare release <name>` makes it `ok` again. It refuses while that project uses the bot or its setup is still saving it.

## Before the first click

Ask once for the user's yes to all of these together: the bot names, Discord's developer terms, the invite with its permissions (the eight home-channel permissions plus Manage Messages), and the channels to create (none for a spare).

`<server id>` is `guild_id` in `~/.local/state/agent-board/discord/agent-board/bridge-state.json`.

## In the portal (every bot)

Keep one tab per bot. The application list takes up to about 9 s to load, and a click made before that can open another application: take a screenshot before the first click in each tab.

1. Developer Portal, Applications, **New Application**: type the name, tick the terms, **Create**.
2. **User:** the captcha ("I am human") in every tab. The application exists only after it. Then note `<app id>` from the page's address; later steps need it.
3. **Installation:** set Install Link to **None** and save. This comes before step 4: a bot with an install link cannot be made private.
4. **Bot:** turn Public Bot off and Message Content Intent on, save. Scroll, then click each switch by its position (a click by element reference does nothing). Reload and check both.
5. **Invite:** open `https://discord.com/oauth2/authorize?client_id=<app id>&scope=bot&permissions=2252109051440192&guild_id=<server id>&disable_guild_select=true`, Continue, compare the listed permissions with the ones the user approved, Authorize.

## File a spare

**User**, in their own terminal window (not with `!` in this chat: there is no hidden prompt there, and the command refuses an empty token):

1. `echo "${TC_STATE:-live}"` must print `live`. Anything else is a test folder left set: `unset TC_STATE`.
2. `tmux-ctl discord spare add spare-N`. The hidden prompt names the folder it will write to. It must be under `~/.local/state/agent-board/`; otherwise press Ctrl-C.
3. Bot page, **Reset Token** (password or code), **Copy**, paste at the hidden prompt.

The command checks the token against Discord (valid, intent on, in the server) and files it. Done when `spare list` shows the name as `ok`.

## A project's own bot (steps 6 to 9)

6. **Channel:** Create Channel in the Bots category, Private on, Next, tick the bot's **role**, Create. `<channel id>` is the last part of the page's address.
7. **User**, in their own terminal: `echo "${TC_STATE:-live}"` must print `live` (otherwise `unset TC_STATE`; the token command says "token saved" into a test folder too). Then `tmux-ctl discord token --project <name>`, and Bot page, **Reset Token**, **Copy**, paste at the hidden prompt. The user types the command first and copies the token last: copying a command afterwards replaces the token in the clipboard, so piping the clipboard into the command sends the wrong text.
8. **User:** `tmux-ctl discord allow <user id> --project <name>` and `tmux-ctl discord policy allowlist --project <name>`.
9. Check that the token belongs to this bot (the part before its first dot is the application id in base64). The script prints only the verdict:

   ```
   python3 -c 'import base64,sys; t=[l for l in open(sys.argv[1]).read().splitlines() if l.startswith("DISCORD_BOT_TOKEN=")][0].split("=",1)[1].split(".")[0]; print("match" if base64.urlsafe_b64decode(t+"="*(-len(t)%4))==sys.argv[2].encode() else "MISMATCH")' ~/.local/state/agent-board/discord/<name>/.env <app id>
   ```

   On `match`: `tmux-ctl discord channel <channel id> --project <name>`, `tmux-ctl discord bridge start --project <name>`, then `tmux-ctl discord status --project <name>`. An idle lead is restarted by the engine's watchdog and then holds the bot; a busy one later.
