// A small pre-publication guard. It supplements manual review and historical scans.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const files = execFileSync('git', ['ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(Boolean);
const issues = [];
for (const path of files) {
  if (
    /(^|\/)(?:\.env(?:\..*)?|\.tgcloud|private|node_modules|allowed_users[^/]*\.txt|credentials\.json|secrets\.json)(?:\/|$)/i.test(path) ||
    /\.(?:sqlite\w*|db|pem|key|p12|pfx|log)$/i.test(path)
  ) {
    issues.push(path + ' contains a private runtime file');
    continue;
  }
  const content = readFileSync(path,'utf8');
  if (/(?:\bapp)?\d{5,}:[a-zA-Z0-9_-]{20,}/.test(content))
    issues.push(path + ' has a token-shaped value');
  if (!path.startsWith('test/') &&
      /(?:ADMIN_USER_ID|GROUP_CHAT_ID|BOT_TOKEN)\s*=\s*['"]?-?\d{5,}/.test(content))
    issues.push(path + ' has a hardcoded production identifier');
}
if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Privacy guard passed for ' + files.length + ' tracked files.');
}
