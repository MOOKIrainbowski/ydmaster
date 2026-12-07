// 26: sign-up sample sets are not the user's own work — no set achievements/quests/stats, never public, copies stay samples
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

let t;
before(async () => { t = await startServer(); });
after(() => t.stop());

test('API: sample sets do not count as the user\'s sets', async () => {
  const u = await t.makeUser('sampler');
  const r = await t.call('POST', '/onboarding/survey', { age: 'h1', source: 'friend', purpose: 'school' }, u.token);
  assert.equal(r.status, 200);
  const id = r.data.sets[0]._id;
  const got = async () => (await t.call('GET', '/stats', undefined, u.token)).data;
  let s = await got();
  assert.equal(s.sets, 0);
  assert.equal(s.game.achievements.find(a => a.id === 'maker1').got, false);
  const one = (await t.call('GET', `/sets/${id}`, undefined, u.token)).data;
  assert.equal(one.sample, true);
  // cannot be published, but can still be edited privately
  const pub = await t.call('PUT', `/sets/${id}`, { ...one, visibility: 'public' }, u.token);
  assert.equal(pub.status, 400);
  assert.equal((await t.call('PUT', `/sets/${id}`, { ...one, title: '내가 고친 샘플', visibility: 'private' }, u.token)).status, 200);
  // a copy of a sample is still a sample
  const copy = await t.call('POST', `/sets/${id}/copy`, {}, u.token);
  assert.equal(copy.status, 201);
  assert.equal(copy.data.sample, true);
  assert.equal((await got()).sets, 0);
  // a set the user makes counts
  const own = await t.call('POST', '/sets', { title: '내 세트', kind: 'vocab', visibility: 'private', items: [{ term: 'apple', meaning: '사과' }] }, u.token);
  assert.equal(own.status, 201);
  assert.equal(own.data.sample, undefined);
  s = await got();
  assert.equal(s.sets, 1);
  assert.equal(s.game.achievements.find(a => a.id === 'maker1').got, true);
});
