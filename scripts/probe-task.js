// Run in isolation on Telegram. Never deploy this task or return API responses.
import { api, fetch } from 'sdk';

export default async function probe({ bot, token }) {
  if (!token) {
    try {
      return (await api.getMe()).username.toLowerCase() === bot ? 'OK' : 'mismatch';
    } catch (error) {
      return error.code === 401 ? '401' : 'unavailable';
    }
  }

  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) return 'invalid';
  try {
    const response = await fetch('https://api.telegram.org/bot' + token + '/getMe', {
      method: 'POST',
    });
    if (!response.ok) return 'HTTP ' + response.status;
    const { ok, result } = await response.json();
    return ok && result?.is_bot && result.username?.toLowerCase() === bot &&
      String(result.id) === token.split(':')[0] ? 'OK' : 'mismatch';
  } catch {
    // Network exceptions can contain the complete request URL.
    return 'unavailable';
  }
}
