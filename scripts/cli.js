// Keep authentication in the official CLI. Use the saved login in this checkout.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stripVTControlCharacters } from 'node:util';

export function sanitize(text) {
  return stripVTControlCharacters(text)
    .replace(/https?:\/\/\S+/gi, '[URL hidden]')
    .replace(/(?:app)?\d{5,}:[^\s'"]+/gi, '[token hidden]')
    .replace(/-?\d{6,}/g, '[ID hidden]');
}

export function cli(...args) {
  const env = { ...process.env, NO_COLOR: '1' };
  for (const key of ['TGCLOUD_TOKEN', 'TGCLOUD_DEBUG', 'TG_CLOUD_API_URL', 'TGCLOUD_BETA'])
    delete env[key];
  const result = spawnSync('./node_modules/.bin/tgcloud', args, {
    encoding: 'utf8',
    timeout: 90000,
    env,
  });
  const output = stripVTControlCharacters((result.stdout || '') + '\n' + (result.stderr || ''));
  if (result.status !== 0) {
    if (result.error?.code === 'ENOENT') throw Error('Run npm ci --ignore-scripts first.');
    const details = output
      .split('\n')
      .filter((line) => !/^> /.test(line))
      .join('\n')
      .trim()
      .slice(-800);
    throw Error(
      'tgcloud ' +
        args[0] +
        ' failed. ' +
        (details || result.error?.code || 'Check login and connection.'),
    );
  }
  return output;
}

export async function ask(prompt) {
  if (!process.stdin.isTTY) return '';
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(prompt)).trim();
  } finally {
    terminal.close();
  }
}

export function delivery(status) {
  const url = status.match(/^\s*url:[ \t]*(\S+)\s*$/im)?.[1];
  const empty = /^\s*url:[ \t]*\(none set\)\s*$/im.test(status);
  const updates = status.match(/allowed updates:[ \t]*(.*)/i)?.[1] || 'unknown';
  const synced = /✓ in sync with your deployed handlers/.test(status);
  const managed = Boolean(url?.startsWith('https://') && !/expected url:/i.test(status) &&
    (synced || /OUT OF SYNC with your deployed handlers/.test(status)));
  const ready = managed && synced && /\bmessage\b/.test(updates) && /\bcallback_query\b/.test(updates);
  return { ready, updates, external: !empty && !managed };
}
