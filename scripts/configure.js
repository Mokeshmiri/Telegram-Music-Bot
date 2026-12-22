// Interactive and local only. Credentials are handled separately by tgcloud login.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseMembers } from './members.js';

if (!process.stdin.isTTY) throw Error('Run this from your Terminal.');
const terminal = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (label) => (await terminal.question(label + ' ')).trim();
const cli = './node_modules/.bin/tgcloud';
try {
  const bot = (await ask('Bot username (never enter a token)')).replace(/^@/, '');
  if (!/^[a-zA-Z0-9_]{3,64}$/.test(bot)) throw Error('Invalid username');
  const owner = Number(await ask('Your numeric Telegram user ID'));
  const destination = Number(await ask('Destination group or channel ID (negative number)'));
  if (
    !Number.isSafeInteger(owner) ||
    owner <= 0 ||
    !Number.isSafeInteger(destination) ||
    destination >= 0
  )
    throw Error('Check the IDs');
  const path = await ask('Reviewed member file path, or press Return for owner only');
  const members = path
    ? parseMembers(readFileSync(path, 'utf8')).filter((x) => x.id !== owner)
    : [];
  console.log(
    'Bot @' +
      bot +
      ' · owner ' +
      owner +
      ' · destination ' +
      destination +
      ' · additional members ' +
      members.length,
  );
  console.log('Existing accounts are skipped. This will update the linked Telegram database.');
  if ((await ask('Type IMPORT to proceed')) === 'IMPORT') {
    for (let i = 0; i < Math.max(1, members.length); i += 20) {
      const input = JSON.stringify({ bot, owner, destination, members: members.slice(i, i + 20) });
      const run = spawnSync(cli, ['run', 'tasks/setup', input], { stdio: 'inherit' });
      if (run.status !== 0) throw Error('Setup stopped. Review the error before retrying.');
    }
    console.log('Check /admin and /list_users after deploying the handlers.');
  } else console.log('Cancelled.');
} finally {
  terminal.close();
}
