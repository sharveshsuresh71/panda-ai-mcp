import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchSkills, readSkill, skillIndex } from '../lib/skills.mjs';

test('index finds SKILL.md files in both libraries', () => {
  const ids = [...skillIndex().keys()];
  assert.ok(ids.length > 200);
  assert.ok(ids.some((id) => id.startsWith('skills/')));
  assert.ok(ids.some((id) => id.startsWith('awesome-gamedev-agent-skills/')));
});

test('search matches keywords and returns short results', () => {
  const hits = searchSkills('unity input', 5);
  assert.ok(hits.length > 0);
  assert.ok(hits.every((h) => h.id.toLowerCase().includes('unity') || h.description.toLowerCase().includes('unity')));
});

test('read returns SKILL.md text for a known id', () => {
  const id = searchSkills('unity input', 1)[0].id;
  const skill = readSkill(id);
  assert.equal(skill.id, id);
  assert.ok(skill.text.length > 0);
});

test('read refuses paths and unknown ids', () => {
  assert.equal(readSkill('../../package.json'), null);
  assert.equal(readSkill('skills/../../../etc/passwd'), null);
  assert.equal(readSkill('nope/nothing'), null);
});
