// 24: grey-to-black dictation compare, editor pair/spell/whitespace tools
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareCopy } from '../public/js/copywrite.js';
import { findIssues, koSpell, spellCells, ltChunks, ltIssues, tidySpaces } from '../public/js/shared/editor-check.js';

test('compareCopy fold: dictation ignores letter case only', () => {
  assert.equal(compareCopy('I like it.', 'i like it.', true).done, true);
  assert.equal(compareCopy('I like it.', 'i like it.').done, false);
  assert.deepEqual(compareCopy('Cat', 'cx', true).letters.map(l => l.st), ['ok', 'bad', 'cur']);
});

test('findIssues: a passage with one translation missing points at the row where pairs slip', () => {
  const rows = [{ en: 'I like apples.', ko: '나는 사과를 좋아한다.' }, { en: 'They are red.', ko: '우리는 그것을 먹는다.' }, { en: 'We eat them.', ko: '' }];
  const r = findIssues('passage', rows);
  assert.ok(r.some(x => x.i === 1 && /이 줄부터 짝이 밀린/.test(x.msg)), JSON.stringify(r));
  // equal counts and matching rows → no shift warning
  assert.ok(!findIssues('passage', rows.slice(0, 1)).some(x => /밀린/.test(x.msg)));
  assert.ok(findIssues('passage', [{ en: 'Do you like it?', ko: '나는 그것을 좋아한다.' }]).some(x => /물음표/.test(x.msg)));
});

test('koSpell, spellCells, LanguageTool mapping', () => {
  assert.deepEqual(koSpell('그래도 되요'), [{ bad: '되요', fixes: ['돼요'] }]);
  assert.deepEqual(koSpell('그래도 돼요'), []);
  const cells = spellCells('vocab', [{ term: 'aple', meaning: '사과', example: 'I hav it.', exampleKo: '' }]);
  assert.deepEqual(cells.map(c => c.field), ['term', 'meaning', 'example']);
  const [chunk] = ltChunks(cells);
  assert.equal(chunk.text, 'aple\n\nI hav it.');
  const m = (offset, length, issueType, value, id = 'X') => ({ offset, length, rule: { issueType, id }, replacements: [{ value }], message: 'm' });
  const got = ltIssues(chunk, [m(0, 4, 'misspelling', 'apple'), m(8, 3, 'misspelling', 'have'), m(6, 1, 'typographical', 'I'), m(6, 1, 'grammar', 'i', 'UPPERCASE_SENTENCE_START')]);
  assert.deepEqual(got.map(x => [x.field, x.bad, x.fixes[0]]), [['term', 'aple', 'apple'], ['example', 'hav', 'have']]);
});

test('tidySpaces: collapses spaces, drops space before punctuation, keeps lines when asked', () => {
  assert.equal(tidySpaces('  I  like {give  up} ,  you . '), 'I like {give up}, you.');
  assert.equal(tidySpaces('a  b \n\n\n\n c .', true), 'a b\n\nc.');
});
