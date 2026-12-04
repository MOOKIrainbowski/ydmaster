// 21: pure helpers for the set editor (no DOM) — issue check and passage column alignment tools.
import { splitSentences, splitKorean } from './passage.js';

const HANGUL = /[가-힣]/, LATIN = /[A-Za-z]/;
const filled = v => String(v || '').trim() !== '';

// Things a person can't spot in a long list: empty halves, swapped columns, shifted pairs, duplicates.
// Returns [{ i, msg }] in row order. Fully empty rows are ignored (they are dropped on save).
export function findIssues(kind, items) {
  const out = [], seen = new Map();
  items.forEach((it, i) => {
    const add = msg => out.push({ i, msg });
    if (kind === 'passage') {
      const en = String(it.en || '').trim(), ko = String(it.ko || '').trim();
      if (!en && !ko) return;
      if (!en) add('영어 문장이 비어 있어요');
      if (!ko) add('해석이 비어 있어요 — 짝이 밀렸는지 확인해 보세요');
      if (HANGUL.test(en)) add('영어 칸에 한글이 있어요');
      if (ko && !HANGUL.test(ko)) add('해석 칸에 한글이 없어요');
      if (en && splitSentences(en).length > 1) add('영어 칸에 문장이 여러 개예요 — [나누기]로 나눌 수 있어요');
      // Korean translations run roughly 0.3–0.8× the English length; far outside means the pair likely shifted.
      const ratio = ko.length / Math.max(1, en.length);
      if (en.length >= 24 && ko && (ratio < 0.15 || ratio > 1.6)) add('영어와 해석 길이가 많이 달라요 — 짝이 밀렸을 수 있어요');
    } else {
      const term = String(it.term || '').trim(), meaning = String(it.meaning || '').trim();
      if (![it.term, it.meaning, it.example, it.exampleKo].some(filled)) return;
      if (!term) add('영어 단어가 비어 있어요');
      if (!meaning) add('뜻이 비어 있어요');
      if (HANGUL.test(term)) add('영어 칸에 한글이 있어요 — 칸이 바뀌었나요?');
      if (meaning && LATIN.test(meaning) && !HANGUL.test(meaning)) add('뜻 칸이 영어예요 — 칸이 바뀌었나요?');
      const k = term.toLowerCase().replace(/\s+/g, ' ');
      if (k) { if (seen.has(k)) add(`${seen.get(k) + 1}번과 같은 단어예요`); else seen.set(k, i); }
    }
  });
  return out;
}

// Edit one column (en or ko) of the passage rows without touching the other column:
//   merge: join cell i with i+1, rest moves up · split: cell i → its sentences, rest moves down
//   down: insert an empty cell at i · up: remove the empty cell i, rest moves up
// Returns the new rows, or null when the op does nothing. Trailing fully empty rows are dropped.
export function columnOp(items, op, col, i) {
  const c = items.map(s => String(s[col] || ''));
  if (op === 'merge') { if (i + 1 >= c.length) return null; c[i] = [c[i], c[i + 1]].map(x => x.trim()).filter(Boolean).join(' '); c.splice(i + 1, 1); c.push(''); }
  else if (op === 'split') { const parts = col === 'en' ? splitSentences(c[i]) : splitKorean(c[i]); if (parts.length < 2) return null; c.splice(i, 1, ...parts); }
  else if (op === 'down') c.splice(i, 0, '');
  else if (op === 'up') { if (filled(c[i])) return null; c.splice(i, 1); c.push(''); }
  else return null;
  const other = col === 'en' ? 'ko' : 'en';
  const out = Array.from({ length: Math.max(c.length, items.length) }, (_, k) => {
    const row = { en: '', ko: '', [other]: items[k]?.[other] || '', [col]: c[k] || '' };
    // keep the sentence id (wrong-answer link) only while its English text is unchanged
    if (items[k]?._id && row.en === items[k].en) row._id = items[k]._id;
    return row;
  });
  while (out.length > 1 && !filled(out.at(-1).en) && !filled(out.at(-1).ko)) out.pop();
  return out;
}
