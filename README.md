# Telegram Music Bot

**Version 2.1.0** · JavaScript · Telegram Serverless · SQLite

A private-access music sharing bot with genre selection, interactive menus, member management and broadcast announcements. Run the entire bot inside Telegram's Serverless platform, without maintaining a polling process or renting a server.

## Features

| Music library | Administration |
| --- | --- |
| Share audio with a channel or group | Approve access requests and manage members |
| Browse and choose genre hashtags | Add by user ID, known username or Telegram person picker |
| Preview each post before publishing | Single-use invitation links |
| Detect repeated tracks | Compose, preview and confirm announcements |
| Personal profile and posting history | Activity reports, role controls and configurable genres |

### Example menus

| Main menu | Admin menu |
| --- | --- |
| 🎵 Submit a track | Add member · Invite one person |
| My profile · My tracks | Members · Requests |
| Browse genres · Help | Genres · Report |
| Admin menu (administrators only) | Broadcast · Settings (owner only) |

A member sends an audio file, chooses a genre, then confirms the post. Administrators can manage the bot through chat buttons and persistent navigation shortcuts. The bot keeps conversation state in its database between Serverless invocations.

```mermaid
flowchart TD
    A[Telegram user] --> B[Serverless handlers]
    B --> C[(Private bot database)]
    B --> D[Genre and permission checks]
    D -->|Confirmed audio| E[Music channel or group]
    B --> F[Broadcast task]
    F --> A
```

## Getting started

Install Node.js 24 LTS and Git. Clone the repository, install the pinned CLI and run the local tests:

```sh
git clone https://github.com/Mokeshmiri/Telegram-Music-Bot.git
cd Telegram-Music-Bot
npm ci --ignore-scripts
npm test
npm run privacy-check
```

Enable Serverless in [BotFather](https://t.me/BotFather), obtain the **Serverless CLI access token** from your bot's CLI Access screen and run:

```sh
npx tgcloud login
npm run check
```

For a new bot, follow the prompts to deploy the initial schema and handlers. Then configure your owner and destination with `npm run configure` and register the menu with `npm run update`. The update helper also works with an existing initialized bot. Read [SERVERLESS.md](SERVERLESS.md) for deployment details and the live checks.

## Project structure

| Path | Purpose |
| --- | --- |
| `tgcloud/handlers/` | Private messages and callback buttons |
| `tgcloud/lib/` | Authorization, music, member profiles, navigation and settings |
| `tgcloud/tasks/` | Broadcast processing and local CLI maintenance |
| `tgcloud/schema.js` | Database table definitions |
| `scripts/` | Configuration, update and privacy guard |
| `test/` | Production SQL tested with in-memory SQLite and mocked Telegram calls |

## Security and privacy

No production credentials, chat IDs, membership lists, database exports or bot logs belong in this repository. BotFather's CLI token stays in the ignored local `.tgcloud/` directory. Runtime member data and destination configuration remain in Telegram's database. Telegram supplies the bot's display name dynamically.

The application checks access on messages and button presses. Role changes invalidate pending confirmations. Upload and announcement confirmation is handled atomically where possible to avoid repeated submissions. The administrator must confirm an announcement before it is sent.

The privacy guard checks tracked files for common credential patterns and private runtime files. It does not replace manual review, especially before publishing new files.

### Limitations

Telegram does not provide arbitrary private-user lookup by username. Use the person picker, a numeric user ID, an invitation or a request from the user. An account must be reachable by the bot to receive direct messages. Telegram Serverless is a beta service; verify the destination and delivery status after deployment. Old records are counted only when retained in the bot's database.

## Development

```sh
npm test
npm run privacy-check
```

Develop on a branch and test with a separate bot before updating production. Never use a production credential in tests or CI. The GitHub workflow runs local tests only; deployments remain authenticated and explicit.

## References

- [Telegram Serverless](https://core.telegram.org/bots/serverless/)
- [Telegram Bot API](https://core.telegram.org/bots/api)
