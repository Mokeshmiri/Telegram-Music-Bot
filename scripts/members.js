export function parseMembers(source) {
  const members = new Map();
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const match = /^([1-9]\d{0,15})(?:\s+(\d{4}-\d{2}-\d{2}|Unknown))?$/.exec(line.trim());
    if (!match || !Number.isSafeInteger(Number(match[1])))
      throw Error('Invalid member record on line ' + (index + 1));
    const id = Number(match[1]);
    const since = match[2] || 'Unknown';
    if (
      since !== 'Unknown' &&
      (!Number.isFinite(Date.parse(since)) || new Date(since).toISOString().slice(0, 10) !== since)
    )
      throw Error('Invalid join date on line ' + (index + 1));
    members.set(id, { id, since });
  }
  return [...members.values()];
}
