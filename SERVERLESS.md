# Telegram Serverless deployment

This repository contains the bot's reusable JavaScript source. Setup values are supplied privately at runtime; no credential or member directory is committed.

## Existing Serverless bot

Use a fresh checkout of the clean public project. In a terminal:

```sh
npm ci --ignore-scripts
npm test
npx tgcloud login
npm run update
```

Log in with the existing bot's **Serverless CLI access token**, not its Bot API token. Check the displayed username and type `UPDATE` only if it is the intended bot. The helper applies only expected database additions, deploys the application modules and refreshes the command menu. It does not change the owner, destination, membership or genres. Existing track counters are reconciled from retained successful upload records. No announcements are sent.

If you already have the saved CLI login and deployment snapshot in an older checkout, you may copy its ignored `.tgcloud/` directory into a fresh checkout on the **same trusted computer**. Do not copy it into Git or an external backup. A new login also retrieves the bot's current snapshot. Never force a cloud push when the remote revision changes.

Check `npx tgcloud status` and `npx tgcloud webhook`. Open the bot in Telegram, send `/start` and select **Admin**. Verify that the existing member count, genres and destination are unchanged. Try a broadcast draft and cancel it. A deliberate test upload can verify the target channel.

## New bot

1. Create a test bot privately in [BotFather](https://t.me/BotFather). Enable Serverless and give the bot permission to post in an empty test group or channel. Channels require administrator rights with Post Messages enabled.
2. Install Node.js 24 LTS, clone this repository, then run `npm ci --ignore-scripts` and `npm test`.
3. Run `npx tgcloud login`. Paste your CLI access token only into the local hidden prompt. Review the linked bot; keep the token out of Git and chat.
4. Run `npm run check`. Review the schema and webhook check. Type `LIVE` only for the intended bot and after stopping any old polling process. This applies the new schema, publishes application modules and enables delivery. The script does not read a previous Python file.
5. Send `/id` in the private bot chat and obtain the target chat's negative ID privately. In a group, sending `/groupid@YourBot` asks the bot to reply to you privately. For a channel, obtain the channel ID through your own Telegram administration tools.
6. Run `npm run configure` and enter the username, your numeric ID and destination ID. Leave the member-list path blank for an owner-only installation. Review the IDs and type `IMPORT` only if they match. Setup verifies your membership and the bot's posting rights, seeds the default genres and refuses to replace an already configured owner or destination.
7. Run `npm run update` to configure the slash command scopes and verify delivery. The maintenance tasks `setup`, `inspect` and `menus` run on demand through the CLI; they do not need to be deployed as scheduled tasks.

## Daily management

| Action | Steps |
| --- | --- |
| Add members | Admin → Add member → enter ID, known username, forward a message or choose a person in Telegram. Confirm the profile. |
| Invite or approve | Create a single-use 24-hour invitation, or approve an access request. |
| Remove or restore | Members → select a profile → remove or restore. Bot access is separate from group membership. |
| Share music | Send audio → select genre → confirm. |
| Broadcast | Admin → Broadcast → write text → confirm the preview. Only active accounts are targeted; failed deliveries appear in Report. |
| Change genres | Admin → Genres → Add or restore / Disable. |
| Change destination | Admin → Settings → Change destination. Confirm the displayed name and negative ID. |
| View statistics | Report or an individual member's profile. |

Conversation prompts expire after ten minutes; track selections expire after 24 hours. User profiles capture names, username, admission date, last activity, interactions and successful track count. Information that Telegram has not supplied remains unknown.

## Data and credentials

- Keep `.tgcloud/`, `.env`, account IDs, member-list files, logs and database exports outside source control.
- The Bot API token and the Serverless CLI access token are separate credentials. If a credential was ever committed, rotate or revoke it with BotFather and verify bot functionality afterward.
- Do not use a production bot for CI. Tests use synthetic IDs and fake Telegram responses.
- Keep an encrypted, private backup of any legacy member directory. An optional reviewed import file may contain a positive numeric ID followed by an optional ISO date or the word Unknown. Existing members are skipped; removal is never reversed by importing.
- Avoid destructive schema changes. The update helper stops if it encounters an unexpected database diff.

## Troubleshooting

If a command menu appears outdated, reopen the chat, send `/start`, or refresh it from Settings. For a new installation that replies "Setup in progress", complete the configuration step. If a broadcast delivery fails, consult Report; users who have blocked the bot or never opened the chat may be unreachable.

When diagnosing production CLI failures, keep IDs, tokens, webhook URLs and any private data out of screenshots and shared logs. Use the official CLI's status and diff commands privately.

[Telegram Serverless documentation](https://core.telegram.org/bots/serverless/)
