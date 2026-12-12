import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, parseTrustedHops } from '../lib/ratelimit.mjs';

test('ignores X-Forwarded-For when no proxy is trusted', () => {
  assert.equal(clientIp({ 'x-forwarded-for': '6.6.6.6' }, '10.0.0.1', 0), '10.0.0.1');
});

test('takes the entry our proxy added, not the client-typed first entry', () => {
  // client sent "6.6.6.6"; our proxy appended the real address "203.0.113.9"
  assert.equal(clientIp({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }, '10.0.0.1', 1), '203.0.113.9');
});

test('spoofed header cannot change the key when one proxy is trusted', () => {
  const real = clientIp({ 'x-forwarded-for': '203.0.113.9' }, '10.0.0.1', 1);
  const spoofed = clientIp({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 203.0.113.9' }, '10.0.0.1', 1);
  assert.equal(spoofed, real);
});

test('falls back to socket address when header has too few entries', () => {
  assert.equal(clientIp({ 'x-forwarded-for': '' }, '10.0.0.1', 2), '10.0.0.1');
  assert.equal(clientIp({ 'x-forwarded-for': '203.0.113.9' }, '10.0.0.1', 2), '10.0.0.1');
});

test('parseTrustedHops accepts counts and rejects junk', () => {
  assert.equal(parseTrustedHops('1'), 1);
  assert.equal(parseTrustedHops('2'), 2);
  assert.equal(parseTrustedHops(undefined), 0);
  assert.equal(parseTrustedHops('yes'), 0);
  assert.equal(parseTrustedHops('-3'), 0);
});
