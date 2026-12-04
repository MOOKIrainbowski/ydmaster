// 21: set editor checks/alignment tools and dictation diff
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findIssues, columnOp } from '../public/js/shared/editor-check.js';
import { diffWords } from '../public/js/dictation.js';

test('findIssues: vocab empty halves, swapped columns, duplicates; empty rows ignored', () => {
  const r = findIssues('vocab', [
    { term: 'apple', meaning: '사과' }, { term: '', meaning: '', example: '', exampleKo: '' },
    { term: '바나나', meaning: 'banana' }, { term: 'Apple ', meaning: '사과' }, { term: 'cat', meaning: '' },
  ]);
  assert.deepEqual(r.map(x => x.i), [2, 2, 3, 4]);
  assert.match(r[2].msg, /1번과 같은 단어/);
});

test('findIssues: passage missing translation and multi-sentence cell', () => {
  const r = findIssues('passage', [{ en: 'I like it. You do too.', ko: '나는 좋아한다. 너도.' }, { en: 'We go.', ko: '' }]);
  assert.ok(r.some(x => x.i === 0 && /여러 개/.test(x.msg)));
  assert.ok(r.some(x => x.i === 1 && /해석이 비어/.test(x.msg)));
});

test('columnOp: shifts one column only and keeps ids while English is unchanged', () => {
  const rows = [{ _id: 'a', en: 'One.', ko: '하나. 둘.' }, { _id: 'b', en: 'Two.', ko: '셋.' }, { _id: 'c', en: 'Three.', ko: '' }];
  const split = columnOp(rows, 'split', 'ko', 0);
  assert.deepEqual(split.map(x => x.ko), ['하나.', '둘.', '셋.']);
  assert.deepEqual(split.map(x => x._id), ['a', 'b', 'c']);
  const merged = columnOp(rows, 'merge', 'en', 0);
  assert.deepEqual(merged.map(x => x.en), ['One. Two.', 'Three.']);
  assert.equal(merged[0]._id, undefined, 'English changed → id dropped');
  assert.deepEqual(columnOp(rows, 'down', 'ko', 1).map(x => x.ko), ['하나. 둘.', '', '셋.']);
  assert.deepEqual(columnOp([{ en: 'A.', ko: '' }, { en: 'B.', ko: '가.' }], 'up', 'ko', 0).map(x => x.ko), ['가.', '']);
  assert.equal(columnOp(rows, 'up', 'ko', 0), null, 'cannot pull up over a filled cell');
  assert.equal(columnOp(rows, 'merge', 'en', 2), null);
});

test('diffWords: case/punctuation ignored, substitutions, missing and extra words', () => {
  assert.equal(diffWords('Hello, world!', 'hello world').perfect, true);
  const d = diffWords('I like red apples.', 'I like apples very');
  assert.deepEqual(d.parts.map(p => p.type), ['ok', 'ok', 'miss', 'ok', 'extra']);
  assert.equal(d.ok, 3); assert.equal(d.total, 4); assert.equal(d.perfect, false);
  assert.deepEqual(diffWords('cat', 'cap').parts, [{ type: 'wrong', text: 'cat', typed: 'cap' }]);
  assert.equal(diffWords('cat', '').ok, 0);
});

test('pairSentences: a missing Korean sentence is not hidden by splitting at a broken line', async () => {
  const { pairSentences } = await import('../public/js/shared/passage.js');
  const r = pairSentences('I like apples. They are red. 1. We eat them. My brother likes bananas.', '나는 사과를\n좋아한다. 그것들은 빨갛다.\n1. 우리는 매일 그것을 먹는다.');
  assert.deepEqual(r.map(x => x.ko), ['나는 사과를 좋아한다.', '그것들은 빨갛다.', '1. 우리는 매일 그것을 먹는다.', '']);
});

test('compareCopy (22): live letter states, curly quotes and extra spaces tolerated', async () => {
  const { compareCopy } = await import('../public/js/copywrite.js');
  const r = compareCopy('It’s fine.', "It'x");
  assert.deepEqual(r.letters.slice(0, 5).map(l => l.st), ['ok', 'ok', 'ok', 'bad', 'cur']);
  assert.equal(r.wrong, 1); assert.equal(r.done, false);
  assert.equal(compareCopy('It’s  fine.', "It's fine. ").done, true);
  assert.equal(compareCopy('cat', 'cats').wrong, 1, 'extra letters count as wrong');
  assert.equal(compareCopy('Cat', 'cat').done, false, 'copying is case-sensitive');
});
