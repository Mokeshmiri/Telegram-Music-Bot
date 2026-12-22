# Telegram Music Bot — legacy Python v1.7

This branch preserves the final Python polling implementation for historical reference. The maintained version is the JavaScript Telegram Serverless implementation on `main`.

The old version requires a continuously running Python process. The source has been retained with its bot token, administrator ID and destination chat ID moved to environment variables. Member data is read from the ignored `allowed_users.txt` file. No production configuration or member records are included.

## Historical setup

Use a separate test bot if you need to run this version. Set `BOT_TOKEN`, `ADMIN_USER_ID` and `GROUP_CHAT_ID` in your local environment. Install `requirements.txt`, then run `python bot.py`. The legacy dependencies are retained for reproducibility and have not been upgraded or tested against current Telegram behavior.

Do not run an old polling process against a bot currently using Serverless. The two versions are alternatives. For day-to-day use, follow the instructions on the maintained branch.
