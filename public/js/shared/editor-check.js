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
      // 24(user report: the pair check missed shifted rows): cheap per-row cues a shifted pair usually breaks.
      if (ko && /\?\s*["”’']?$/.test(en) !== /\?\s*["”’']?$/.test(ko)) add('물음표가 한쪽에만 있어요 — 짝이 맞는지 확인해 보세요');
      const nums = s => (s.match(/\d+/g) || []).sort().join(',');
      if (ko && nums(en) !== nums(ko) && /\d/.test(en) && /\d/.test(ko)) add('영어와 해석의 숫자가 달라요 — 짝이 맞는지 확인해 보세요');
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
  if (kind === 'passage') {
    const k = shiftStart(items);
    if (k) out.push({ i: k.i, msg: `이 줄부터 짝이 밀린 것 같아요 (영어 ${k.en}문장 · 해석 ${k.ko}문장)` });
    out.sort((a, b) => a.i - b.i);
  }
  return out;
}

// 24: when the English and Korean columns hold different numbers of sentences, find where the pairs start to slip.
// Gale–Church-style length alignment (Korean length ≈ English length × the set's own ratio); the first step of the
// cheapest path that is not a 1:1 pair marks the row. Returns { i, en, ko } or null.
function shiftStart(items) {
  const len = s => String(s || '').replace(/[{}]|\[[^\]|]*\|[^\]]*\]/g, '').trim().length;
  const a = [], b = [];
  items.forEach((s, i) => { if (filled(s.en)) a.push({ i, n: len(s.en) }); if (filled(s.ko)) b.push({ i, n: len(s.ko) }); });
  if (a.length === b.length || !a.length || !b.length) return null;
  const r = b.reduce((t, x) => t + x.n, 0) / Math.max(1, a.reduce((t, x) => t + x.n, 0));
  const fit = (e, k) => Math.abs(Math.log((k + 1) / (e * r + 1)));
  const MOVES = [[1, 1, 0], [2, 1, 0.3], [1, 2, 0.3], [1, 0, 1.2], [0, 1, 1.2]];
  const cost = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(Infinity)), from = cost.map(row => row.map(() => null));
  cost[0][0] = 0;
  for (let x = 0; x <= a.length; x++) for (let y = 0; y <= b.length; y++) for (const [dx, dy, pen] of MOVES) {
    const px = x - dx, py = y - dy;
    if (px < 0 || py < 0 || cost[px][py] === Infinity) continue;
    const e = a.slice(px, x).reduce((t, v) => t + v.n, 0), k = b.slice(py, y).reduce((t, v) => t + v.n, 0);
    const c = cost[px][py] + pen + (dx && dy ? fit(e, k) : 0);
    if (c < cost[x][y]) { cost[x][y] = c; from[x][y] = [dx, dy]; }
  }
  let x = a.length, y = b.length, first = null;
  while (x || y) { const [dx, dy] = from[x][y]; x -= dx; y -= dy; if (dx !== 1 || dy !== 1) first = { x, y }; }
  const row = first ? Math.min(a[first.x]?.i ?? Infinity, b[first.y]?.i ?? Infinity) : a[0].i;
  return { i: row, en: a.length, ko: b.length };
}

// 24(user report: the spell tool did nothing visible): common Korean misspellings that are never correct as written.
// ponytail: a fixed list, not a full Korean grammar checker (no free API exists); add pairs as users report them.
const KO_FIXES = [['되요', '돼요'], ['됬', '됐'], ['몇일', '며칠'], ['어떻해', '어떡해'], ['왠만', '웬만'], ['금새', '금세'], ['할께', '할게'],
  ['일일히', '일일이'], ['희안', '희한'], ['설겆이', '설거지'], ['오랫만', '오랜만'], ['역활', '역할'], ['곰곰히', '곰곰이'], ['깨끗히', '깨끗이'],
  ['틈틈히', '틈틈이'], ['어의없', '어이없'], ['뵈요', '봬요'], ['되서', '돼서']];
export function koSpell(text) {
  const s = String(text || '');
  return KO_FIXES.filter(([bad]) => s.includes(bad)).map(([bad, fix]) => ({ bad, fixes: [fix] }));
}

// English/Korean cells to spell-check, in row order: [{ i, field, lang, text }].
export function spellCells(kind, items) {
  const fields = kind === 'passage' ? [['en', 'en'], ['ko', 'ko']] : [['term', 'en'], ['meaning', 'ko'], ['example', 'en'], ['exampleKo', 'ko']];
  const out = [];
  items.forEach((it, i) => fields.forEach(([field, lang]) => {
    const text = String(it[field] || '').replace(/[{}]/g, '').replace(/\[([^\]|]*)\|[^\]]*\]/g, '$1').trim();
    if (text) out.push({ i, field, lang, text });
  }));
  return out;
}

// Join English cells into LanguageTool requests (≤ max chars each, the public API takes 20KB) and remember offsets.
export function ltChunks(cells, max = 15000) {
  const chunks = []; let cur = null;
  for (const c of cells) {
    if (c.lang !== 'en') continue;
    if (!cur || cur.text.length + c.text.length + 2 > max) chunks.push(cur = { text: '', parts: [] });
    if (cur.text) cur.text += '\n\n';
    cur.parts.push({ ...c, at: cur.text.length });
    cur.text += c.text;
  }
  return chunks;
}

// LanguageTool matches → [{ i, field, bad, fixes (≤ 3 suggestions), msg }]. Single words (vocab terms) keep only misspellings;
// style, typography and sentence-case rules are dropped (the whitespace tool covers spacing).
export function ltIssues(chunk, matches) {
  const out = [];
  for (const m of matches || []) {
    const p = chunk.parts.findLast(x => x.at <= m.offset);
    if (!p || m.offset + m.length > p.at + p.text.length) continue;
    const type = m.rule?.issueType, single = !/\s/.test(p.text);
    if (single ? type !== 'misspelling' : !['misspelling', 'grammar'].includes(type)) continue;
    if (/UPPERCASE_SENTENCE_START|PUNCTUATION_PARAGRAPH_END|WHITESPACE/.test(m.rule?.id || '')) continue;
    const bad = chunk.text.slice(m.offset, m.offset + m.length), fixes = (m.replacements || []).slice(0, 3).map(r => r.value);
    if (bad) out.push({ i: p.i, field: p.field, bad, fixes, msg: m.message || '' });
  }
  return out;
}

// 24: whitespace tidy — one space between words, none before closing punctuation or inside brackets.
// keepLines keeps line breaks (paste boxes) while tidying each line.
export function tidySpaces(v, keepLines = false) {
  if (typeof v !== 'string') return v;
  const line = s => s.replace(/[^\S\n]+/g, ' ').replace(/ ([,.!?;:)\]}])/g, '$1').replace(/([([{]) /g, '$1').trim();
  return keepLines ? v.replace(/\r\n?/g, '\n').split('\n').map(line).join('\n').replace(/\n{3,}/g, '\n\n').trim() : line(v.replace(/\s+/g, ' '));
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
