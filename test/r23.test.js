// 23: sign-up survey → 3 private sample sets that fit the answers, created only once
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { SURVEY, sampleTier } from '../public/js/shared/survey.js';
import { sampleSets, SAMPLE_TIERS } from '../server/samples.js';
import { startServer } from './helpers.js';

test('sampleTier: purpose first, then grade; every answer maps to a deck tier with 3 sets of words', () => {
  assert.deepEqual(sampleTier('m3', 'school'), { tier: 'middle3', label: '중3 내신' });
  assert.deepEqual(sampleTier('adult', 'toeic'), { tier: 'toeic', label: '토익' });
  assert.equal(sampleTier('h3', 'other').tier, 'suneung');
  for (const [age] of SURVEY.age) for (const [purpose] of SURVEY.purpose) {
    const t = sampleTier(age, purpose);
    assert.ok(SAMPLE_TIERS.includes(t.tier), `${age}/${purpose}`);
    const sets = sampleSets(t);
    assert.equal(sets.length, 3);
    for (const s of sets) { assert.ok(s.items.length >= 15); assert.ok(s.items.every(x => x.term && x.meaning), s.title); }
  }
  assert.equal(sampleSets(sampleTier('m3', 'school'))[0].title, '중3 내신 필수 단어 ① 동사');
});

let t;
before(async () => { t = await startServer(); });
after(() => t.stop());

test('API: survey validates, creates 3 private sets once, and marks surveyDone', async () => {
  const u = await t.makeUser('newbie');
  assert.equal((await t.call('GET', '/auth/me', undefined, u.token)).data.user.surveyDone, false);
  assert.equal((await t.call('POST', '/onboarding/survey', { age: 'm3', source: 'x', purpose: 'school' }, u.token)).status, 400);
  const r = await t.call('POST', '/onboarding/survey', { age: 'm3', source: 'friend', purpose: 'school' }, u.token);
  assert.equal(r.status, 200);
  assert.equal(r.data.sets.length, 3);
  assert.match(r.data.sets[0].title, /^중3 내신/);
  const again = await t.call('POST', '/onboarding/survey', { age: 'adult', source: 'friend', purpose: 'toeic' }, u.token);
  assert.equal(again.status, 409, 'second answer creates nothing');
  const mine = await t.call('GET', '/sets?scope=mine&page=0', undefined, u.token);
  assert.equal(mine.data.items.length, 3);
  const one = await t.call('GET', `/sets/${r.data.sets[0]._id}`, undefined, u.token);
  assert.equal(one.data.visibility, 'private');
  assert.equal((await t.call('GET', '/auth/me', undefined, u.token)).data.user.surveyDone, true);
});
