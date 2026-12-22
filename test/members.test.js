import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMembers } from '../scripts/members.js';

test('legacy list imports bare IDs, Unknown and dated rows without inventing dates', () => {
  assert.deepEqual(parseMembers('11\r\n\n22 2024-02-29\n11\n33 Unknown'), [
    { id: 11, since: 'Unknown' },
    { id: 22, since: '2024-02-29' },
    { id: 33, since: 'Unknown' },
  ]);
});
test('import rejects invalid or unsafe IDs, extra roles and impossible dates', () => {
  for (const line of ['0', '123x', '44 admin', '-99', '9999999999999999', '2 2024-02-31'])
    assert.throws(() => parseMembers(line));
});
