// Exercise production SQL against actual SQLite. Replace Telegram I/O only.
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
registerHooks({
  resolve(spec, ctx, next) {
    return ['sdk', 'sdk/db'].includes(spec)
      ? { shortCircuit: true, url: import.meta.url }
      : next(spec, ctx);
  },
});
const sqlite = new DatabaseSync(':memory:');
function column(name, type) {
  let ddl = name + ' ' + type;
  return {
    primaryKey(options) {
      ddl += ' PRIMARY KEY' + (options?.autoIncrement ? ' AUTOINCREMENT' : '');
      return this;
    },
    notNull() {
      ddl += ' NOT NULL';
      return this;
    },
    unique() {
      ddl += ' UNIQUE';
      return this;
    },
    default(x) {
      ddl += " DEFAULT '" + x + "'";
      return this;
    },
    toString() {
      return ddl;
    },
  };
}
export const text = (n) => column(n, 'TEXT'),
  integer = (n) => column(n, 'INTEGER');
export const index = () => ({ on() {} });
export function table(n, cols, extras) {
  extras?.(cols);
  sqlite.exec('CREATE TABLE ' + n + ' (' + Object.values(cols).join(',') + ')');
  return cols;
}
export function sql(parts, ...values) {
  let source = parts[0],
    args = [];
  values.forEach((v, i) => {
    if (v?.source) {
      source += v.source;
      args.push(...v.args);
    } else {
      source += '?';
      args.push(v);
    }
    source += parts[i + 1];
  });
  return { source, args };
}
export const db = {
  async run(q) {
    const rows = sqlite.prepare(q.source).all(...q.args);
    return { rows, rowsAffected: sqlite.prepare('SELECT changes() AS n').get().n };
  },
  async get(q) {
    return sqlite.prepare(q.source).get(...q.args);
  },
  async all(q) {
    return sqlite.prepare(q.source).all(...q.args);
  },
};
export const messages = [],
  copies = [],
  queue = [];
export const tasks = {
  async enqueue(...args) {
    queue.push(args);
  },
};
export const api = {
  async getMe() {
    return { id: 850, username: 'TestMusicBot' };
  },
  async getChat({ chat_id }) {
    return { id: chat_id, type: 'supergroup', title: 'Test' };
  },
  async getChatMember() {
    return { status: 'member' };
  },
  async answerCallbackQuery() {},
  async sendMessage(m) {
    messages.push(m);
    return { message_id: messages.length };
  },
  async copyMessage(m) {
    copies.push(m);
    return { message_id: copies.length };
  },
};

// Simulate Telegram KV and outbound HTTP without a network connection.
export const values = new Map(), lifetimes = new Map();
export const kv = {
  async get(key) { return values.get(key) ?? null; },
  async set(key, value, options = {}) {
    values.set(key, value);
    lifetimes.set(key, options.ttl);
  },
  async add(key, value, options) {
    if (values.has(key)) return false;
    await this.set(key, value, options);
    return true;
  },
  async compareAndSwap(key, old, value, options) {
    if (values.get(key) !== old) return { ok: false };
    await this.set(key, value, options);
    return { ok: true };
  },
  async delete(key) { return values.delete(key); },
};
export const http = { request: () => { throw Error('Unexpected HTTP request'); } };
export const fetch = (...args) => http.request(...args);
