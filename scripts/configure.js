// Optional member imports are read from a private file outside this checkout.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { ask, cli, sanitize } from './cli.js';
import { parseMembers } from './members.js';

export async function configure({ run = cli, prompt = ask, say = console.log } = {}) {
  const bot = (await prompt('Bot username (never enter a token) ')).replace(/^@/, '');
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(bot)) throw Error('Invalid bot username.');
  const owner = Number(await prompt('Your numeric Telegram user ID '));
  const destination = Number(await prompt('Destination group or channel ID (negative number) '));
  if (!Number.isSafeInteger(owner) || owner <= 0 ||
      !Number.isSafeInteger(destination) || destination >= 0)
    throw Error('Check the IDs.');

  const setup = data => run('run', 'tasks/setup', JSON.stringify({ bot, owner, destination, ...data }));
  const preview = /GenreBotDestination\/(group|supergroup|channel)\/(\S+)/.exec(setup({ preview: true }));
  if (!preview) throw Error('Could not verify the destination.');
  const title = stripVTControlCharacters(decodeURIComponent(preview[2]))
    .replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ').trim();
  if (!title) throw Error('Empty destination name.');
  say('@' + bot + ' · owner ' + owner + ' · ' + preview[1] + ' ' + JSON.stringify(title) + ' · ' + destination);

  const path = await prompt('Reviewed member file path, or press Return for owner only ');
  const members = path ? parseMembers(readFileSync(path, 'utf8')).filter(m => m.id !== owner) : [];
  say('Additional members to check = ' + members.length + '. Existing accounts are skipped.');
  if (await prompt('Type IMPORT to confirm these details, or press Return to cancel ') !== 'IMPORT')
    return say('Cancelled.');
  for (let i = 0; i < Math.max(1, members.length); i += 20)
    setup({ members: members.slice(i, i + 20) });
  say('Setup complete. Run npm run update to register commands.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await configure();
  } catch (error) {
    console.error('Stopped. ' + sanitize(error.message));
    process.exitCode = 1;
  }
}
