import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGodotAiBridge } from '../lib/godot_bridge.mjs';

test('a timed-out godot-ai request says it did not answer, not that it is unreachable', async () => {
  const fetchImpl = async () => { throw Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }); };
  const bridge = createGodotAiBridge({ url: 'http://127.0.0.1:1/mcp', fetchImpl, timeoutMs: 1000 });
  await assert.rejects(() => bridge.listTools({ fresh: true }), (err) => {
    assert.match(err.message, /did not answer within 1 s/);
    assert.doesNotMatch(err.message, /not reachable/);
    return true;
  });
});

test('a refused connection still says godot-ai is not reachable', async () => {
  const fetchImpl = async () => { throw new TypeError('fetch failed'); };
  const bridge = createGodotAiBridge({ url: 'http://127.0.0.1:1/mcp', fetchImpl });
  await assert.rejects(() => bridge.listTools({ fresh: true }), /not reachable/);
});
