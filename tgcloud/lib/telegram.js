import { api as native, fetch, kv } from 'sdk';

export const tokenKey = 'music.relay.token';

export async function direct(token, method, params = {}) {
  let data;
  try {
    const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    data = await response.json();
  } catch {
    // Network exceptions may contain a private URL. Never return or log them.
    throw Error('Telegram request unavailable');
  }
  if (data?.ok === true) return data.result;
  const error = Error('Telegram request rejected');
  error.code = data?.error_code;
  if (data?.parameters?.retry_after) error.parameters = { retry_after: data.parameters.retry_after };
  if (/message is not modified/i.test(data?.description || '')) error.description = 'not modified';
  throw error;
}

// Only an explicit authorization rejection is safe to retry. Network timeouts
// can mean that Telegram already delivered a message or copied a track.
function method(name) {
  return async (params = {}) => {
    try {
      return await native[name](params);
    } catch (error) {
      if (error.code !== 401) throw error;
      const token = await kv.get(tokenKey, { consistent: true });
      if (!token) throw error;
      return direct(token, name, params);
    }
  };
}

export const api = {
  getMe: method('getMe'),
  getChat: method('getChat'),
  getChatMember: method('getChatMember'),
  sendMessage: method('sendMessage'),
  copyMessage: method('copyMessage'),
  editMessageText: method('editMessageText'),
  answerCallbackQuery: method('answerCallbackQuery'),
  setMyCommands: method('setMyCommands'),
  deleteMyCommands: method('deleteMyCommands'),
};
