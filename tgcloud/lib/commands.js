import { api } from './telegram.js';
import { admin } from './common.js';
const items = [
  ['start', 'Open the main menu'],
  ['menu', 'Go home'],
  ['profile', 'View my activity'],
  ['tracks', 'My posted music'],
  ['genres', 'Browse music genres'],
  ['help', 'How to submit a track'],
  ['id', 'Show my Telegram ID'],
  ['cancel', 'Leave the current prompt'],
  ['about', 'About this music bot'],
];
const manage = [
  ['admin', 'Open the admin panel'],
  ['add_user', 'Add a member'],
  ['list_users', 'Find and manage members'],
  ['requests', 'Review access requests'],
  ['invite', 'Create a private invitation'],
  ['remove_user', 'Choose a member to remove'],
  ['report', 'View activity and deliveries'],
];
export function commands(role) {
  const management = admin({ role })
    ? [
        ...manage,
        ...(role === 'owner'
          ? [
              ['broadcast', 'Write a message for members'],
              ['settings', 'Manage the destination and commands'],
            ]
          : []),
      ]
    : [];
  return [items[0], ...management, ...items.slice(1)].map(([command, description]) => ({
    command,
    description,
  }));
}
export async function syncRole(id, role) {
  const scope = { type: 'chat', chat_id: id };
  if (admin({ role })) return api.setMyCommands({ scope, commands: commands(role) });
  return api.deleteMyCommands({ scope });
}
export async function syncMenus() {
  for (const type of ['default', 'all_private_chats'])
    await api.setMyCommands({ scope: { type }, commands: commands('member') });
}
