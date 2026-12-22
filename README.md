# Telegram Music Bot

Share music with a private group or channel. Members send audio to the bot, choose a genre and confirm the post. Admins manage access from Telegram.

The bot runs on [Telegram Serverless](https://core.telegram.org/bots/serverless/). Telegram runs the JavaScript handlers when a message or button press arrives. Its database keeps the member list, drafts and posting history between requests. Once deployed, you can close your terminal and turn off your computer.

## Use the bot

| In a private chat | What you can do |
| --- | --- |
| `/start` | Open the main menu or request access |
| `/profile` · `/tracks` | Check activity and posted music |
| `/admin` | Review requests, invite people, manage members and genres, or see reports |
| **Admin → Broadcast** | Write, preview and confirm a message to active members (owner only) |
| **Admin → Settings** | Change the destination or refresh commands (owner only) |
| `/cancel` | Leave the current prompt |

To add someone, use Telegram’s person picker, a numeric ID, a forwarded message with a visible sender or a known username. For an unknown username, send a single-use invitation. No source edits are needed.

## Run your own

Use Node.js 24 and Git. Enable **Serverless** for your bot in [BotFather](https://t.me/BotFather).

```sh
git clone https://github.com/Mokeshmiri/Telegram-Music-Bot.git
cd Telegram-Music-Bot
npm ci --ignore-scripts
npx tgcloud login
```

Use **Serverless → CLI Access** at the hidden prompt. Keep `.tgcloud/`, member files, IDs and credentials private.

- **New bot** — Follow the [first deployment steps](SERVERLESS.md#first-deployment).
- **Existing bot** — See [updates](SERVERLESS.md#update-an-existing-bot) or [recovery](SERVERLESS.md#recover-message-delivery).

## Development

`main` contains the JavaScript bot. The [legacy Python version](https://github.com/Mokeshmiri/Telegram-Music-Bot/tree/legacy-python) is preserved for reference. Run only one version against a bot.

The runtime lives in `tgcloud/`. Local setup and recovery tools live in `scripts/`. Run `npm test` and `npm run privacy-check` before committing. Tests use in-memory SQLite and simulated Telegram calls. GitHub Actions runs checks only. Pushing code does not deploy it to Telegram.
