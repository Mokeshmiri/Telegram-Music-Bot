// Optional, reversible outage mode. The normal bot needs no stored API token.
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { loadCredentials } from '../node_modules/@tgcloud/cli/src/core/credentials.js';
import { loadState } from '../node_modules/@tgcloud/cli/src/core/state.js';
import { ask, cli } from './cli.js';
import { hiddenInput } from './probe.js';
import { recover } from './recover.js';

const schedule = 'music_relay';
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const sources = {
  'tasks/control': read('./relay-control.js'),
  'lib/telegram': read('../tgcloud/lib/telegram.js'),
  schema: read('../tgcloud/schema.js'),
};

export async function relay(name, mode = 'start', {
  login = loadCredentials()?.token, revision = loadState().last_known_revision,
  request = fetch, confirm = ask, secret = hiddenInput, say = console.log, pause = sleep,
  run = cli,
} = {}) {
  const app = /^app(\d+):[a-zA-Z0-9_-]+$/.exec(login || '')?.[1];
  const bot = name?.replace(/^@/, '').toLowerCase();
  if (!app || !/^[a-z0-9_]{3,32}$/.test(bot || '') || !['start','status','stop','restore'].includes(mode))
    return say('Use a linked checkout and npm run relay -- @YourBot [start|status|stop|restore]');

  // Never send the Bot API token through the CLI argument list, debug logs or a deploy.
  async function cloud(path, body) {
    const res = await request('https://cloud.telegram.org/app' + app + '/manage/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + login, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw Error();
    const data = await res.json();
    if (!data.ok) throw Error();
    return data.result;
  }
  async function control(action, token) {
    const { result } = await cloud('run', {
      module: 'tasks/control', sources, args: { action, app, bot, token }, ctx: {},
    });
    return ['off','native','401','waiting','ready','verified','mismatch','setup_incomplete',
      'sdk_error','api_error','webhook_set','poll_error','handler_error','unauthorized','conflict']
      .includes(result) ? result : 'unknown';
  }

  let step = 'Checking the linked Telegram project';
  try {
    if (mode === 'status') return say('Relay = ' + await control('status'));
    if (mode !== 'stop') {
      const sdk = await control('check');
      if (sdk === 'native') {
        if (mode !== 'restore') return say('Native access works. Run npm run relay -- @' + bot + ' restore');
        if (!recover(bot, { run, say })) return;
      } else if (sdk !== '401' || mode === 'restore') {
        return say('Native check = ' + sdk + '. No changes.');
      }
    }

    if (mode === 'stop' || mode === 'restore') {
      if (mode === 'stop' && await confirm('Remove the temporary token from this linked project? Type STOP ') !== 'STOP')
        return say('Cancelled.');
      step = 'Removing the temporary token';
      if (await control('stop') !== 'off') throw Error();
      say('Temporary token removed. An in-flight request may still finish.');
      step = 'Removing the relay schedule';
      const remote = await cloud('get');
      const schedules = remote.schedules ?? (await cloud('tasks')).schedules;
      if (!schedules) return say('Token removed. Schedule state unverified.');
      if (schedules?.[schedule]?.task === 'relay' && Number.isInteger(remote.revision)) {
        delete schedules[schedule];
        await cloud('deploy', { expected_revision: remote.revision, schedules });
        run('fetch');
      }
      return say('Relay stopped.');
    }

    const remote = await cloud('get');
    const queue = await cloud('tasks');
    if (!Number.isInteger(revision) || revision !== remote.revision)
      return say('Revision changed. Review npx tgcloud diff before updating.');
    if (queue.in_sync === false) return say('Tasks run in another environment. Review npx tgcloud tasks.');
    const schedules = remote.schedules ?? queue.schedules ?? (queue.in_sync === true ? {} : null);
    if (!schedules || Object.keys(schedules).some(key => key !== schedule || schedules[key].task !== 'relay'))
      return say('Unexpected or unavailable schedules. No changes.');

    say('Temporary Telegram Serverless mode for @' + bot + '. Stop any other pollers first.');
    say('This publishes the bot and starts processing pending messages and buttons.');
    say('The bot token stays in Telegram KV for 7 days. Project code and CLI administrators');
    say('can read it. KV is not a secret vault. Telegram may retain request logs.');
    if (await confirm('Type ENABLE to accept, or press Return to exit ') !== 'ENABLE')
      return say('Cancelled.');
    step = 'Checking direct access';
    const token = await secret('Current Bot API token (hidden): ');
    if (!token || !/^\d+:[\w-]+$/.test(token) || token.split(':')[0] !== app)
      return say('Cancelled or mismatched bot ID. Token not sent.');
    const verified = await control('verify', token);
    if (verified !== 'verified') return say('Preflight = ' + verified + '. No deployment.');

    step = 'Installing the worker';
    run('push', 'tgcloud/lib/', 'tgcloud/handlers/', 'tgcloud/tasks/broadcast.js', 'tgcloud/tasks/relay.js');
    step = 'Installing the schedule';
    const current = await cloud('get');
    if (!Number.isInteger(current.revision) || !current.canonical_modules?.['tasks/relay'] ||
        Object.keys(current.schedules || {}).some(key => key !== schedule ||
          current.schedules[key].task !== 'relay')) throw Error();
    if (current.schedules?.[schedule]?.task !== 'relay') {
      await cloud('deploy', {
        expected_revision: current.revision,
        schedules: { [schedule]: { task: 'relay', cron: '* * * * *', input: {}, enabled: true } },
      });
      run('fetch');
    }
    const installed = await cloud('tasks');
    const tick = installed.schedules?.[schedule];
    if (installed.in_sync === false || tick?.task !== 'relay' || tick.enabled === false || tick.paused)
      throw Error();

    step = 'Starting the relay';
    let status = await control('enable', token);
    if (status !== 'waiting') return say('Activation = ' + status);
    say('Waiting up to 75 seconds for Telegram to verify the first poll…');
    step = 'Checking the first poll';
    for (let i = 0; i < 15 && status === 'waiting'; i++) {
      await pause(5000);
      status = await control('status');
    }
    say('Relay = ' + status);
    if (status === 'ready') say('Test /start, /admin and a button in Telegram. You can close Terminal.');
    else say('Delivery unverified. Check npm run relay -- @' + bot + ' status');
  } catch {
    say(step + ' failed. Check status before retrying. No secrets printed.');
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length > 4 ||
      process.env.NODE_DEBUG || process.env.NODE_DEBUG_NATIVE || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    console.error('Use an interactive terminal with standard TLS and no debug logging.');
    process.exitCode = 1;
  } else if (await relay(process.argv[2], process.argv[3]) === false) process.exitCode = 1;
}
