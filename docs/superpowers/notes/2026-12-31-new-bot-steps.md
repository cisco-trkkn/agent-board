# Making a Discord bot with Claude in Chrome: the steps that worked (2026-12-31)

Three bots were made this way in one sitting. Source for the skill `agent-board:new-bot` (spec `2026-12-31-s4-d3-ops-removal-design.md`).
U = only the user can do it. Before the first click the user says yes to: the names, Discord's developer terms, the invite with
its permissions, and the channels.

1. Developer Portal, Applications, **New Application**: type the name, tick the terms, **Create**. One tab per bot.
2. **U:** the captcha ("I am human") in every tab. The application exists only after it.
3. **Installation:** Install Link to **None**, save. First, because a bot cannot be made private while it has an install link.
4. **Bot:** Public Bot off, Message Content Intent on, save. Click the switches by position after scrolling: a click by
   element reference did nothing. Check both after a reload.
5. **Invite:** `https://discord.com/oauth2/authorize?client_id=<app id>&scope=bot&permissions=2252109051440192&guild_id=<server id>&disable_guild_select=true`,
   Continue, compare the permission list, Authorize. The number is the eight home-channel permissions plus Manage Messages.
6. **Channel** (not for a spare): Create Channel in the Bots category, Private on, Next, tick the bot's **role**, Create.
   The channel id is in the page's address.
7. **U:** Bot page, **Reset Token** (password or code), **Copy**, and paste it at the hidden prompt of
   `tmux-ctl discord token --project <name>`. Never through the clipboard with `pbpaste |`: copying the command replaces the token.
8. **U:** `tmux-ctl discord allow <user id> --project <name>` and `tmux-ctl discord policy allowlist --project <name>`.
9. `tmux-ctl discord channel <channel id> --project <name>`, `tmux-ctl discord bridge start --project <name>`, then
   `discord status`. An idle lead is restarted by the engine's watchdog and then holds the bot; a busy one later.

Check before step 9: the part of the token before the first dot is the application id in base64, so a script can tell that
each token belongs to its own bot without printing it.

What went wrong: the user's terminal still had `TC_STATE` set from a test, so the tokens were saved in the test's folder and
the command said "token saved". `discord token` should print the folder it wrote to when `TC_STATE` is set.
