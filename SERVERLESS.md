# Telegram Serverless

Use the linked project directory for maintenance. Telegram manages the webhook, runs the handlers and stores the data. There is no background process to keep alive.

## Recover message delivery

In the existing checkout, replace `@YourBot` with the bot's username.

```sh
git pull --ff-only
npm run recover -- @YourBot
```

This uses the saved CLI login. It checks the database, calls `getMe` inside Telegram and checks the webhook for `message` and `callback_query`. It can resync a missing or mismatched managed webhook after verifying the bot. It preserves pending updates and stops on an unknown or external webhook.

| Result | Next step |
| --- | --- |
| `Delivery ready` | Send `/start`, tap a button and test `/admin` as the owner. |
| `Serverless getMe = 401` | The CLI ran the task, but Telegram rejected its Bot API request. If the current token works directly, report the discrepancy to [BotSupport](https://t.me/BotSupport). Once authorization is restored, run recovery again. |
| Missing CLI login | Use `npx tgcloud login` with the **Serverless CLI access token** from BotFather. |
| Unknown webhook | Inspect `npx tgcloud webhook` privately and identify the other service before changing delivery. |
| Setup in progress | Check the linked bot and owner configuration. Only initialize an empty database. |

Keep credentials, IDs and webhook URLs out of screenshots. Recovery does not deploy code, import members or request a Bot API token. Reinstalling the schema cannot repair an authorization error.

## Update an existing bot

```sh
git pull --ff-only
npm ci --ignore-scripts
npm test
npm run privacy-check
npm run update
```

Verify the username before typing `UPDATE`. The updater checks the database changes, pushes the runtime, registers commands and counts successful posts from retained upload records. If the remote revision has changed, inspect `npx tgcloud diff` before proceeding. Never force a push over someone else's changes.

## First deployment

1. Complete [installation and login](README.md#run-your-own). Add the bot to the destination. For a channel, grant the bot administrator access with **Post Messages** enabled. The owner must belong to the destination.
2. Stop any previous polling process and its automatic restart. Run `npm run check`. Verify the bot username before typing `LIVE` to create the schema and publish the handlers.
3. Send `/id` privately to the bot. Obtain the negative destination ID. In a group, send `/groupid@YourBot` in that group to receive the ID privately. For a channel, use your channel administration tools.
4. Run `npm run configure`. Enter the bot username, owner ID and destination ID. Leave the file path blank for owner-only setup. Verify the destination title and IDs before typing `IMPORT`.
5. Run `npm run update` and confirm with `UPDATE`. Test `/start` and `/admin`, then open **Members**. Preview a broadcast and cancel it to test the buttons without messaging anyone.

### Member data

Use **Admin → Members** for daily changes. Removing someone revokes bot access independently of group membership. Profiles show names, username, join date, activity and successful posts when available.

For an optional migration, keep a reviewed text file outside Git. Each line contains a numeric user ID followed by an optional date (`YYYY-MM-DD`) or `Unknown`. Existing accounts are skipped, including removed members. Back up the original privately before retiring an older repository.

[Telegram Serverless documentation](https://core.telegram.org/bots/serverless/)
