// 21(user request): dictation on the set page — hear the word/sentence (browser TTS), type it, see a word-by-word diff.
// Vocab: shuffled terms with the meaning as an optional hint. Passage: sentences in order with the translation as hint.
// Practice only (nothing is sent to the server): no XP, no wrong-note entries.
import { html, render, on, icon, speak, $ } from './ui.js';
import { plainText } from './shared/passage.js';
import { sfx } from './game.js';

const norm = w => w.normalize('NFKC').toLowerCase().replace(/[‘’`´]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const words = s => String(s || '').split(/\s+/).map(raw => ({ raw, k: norm(raw) })).filter(w => w.k);

// Word diff by LCS (case and edge punctuation ignored).
// parts: ok = right word · wrong = typed instead of text · miss = not typed · extra = typed but not in the answer.
export function diffWords(answer, typed) {
  const a = words(answer), b = words(typed);
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i].k === b[j].k ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const parts = []; let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].k === b[j].k) { parts.push({ type: 'ok', text: a[i].raw }); i++; j++; }
    else if (i < a.length && j < b.length && L[i + 1][j + 1] === L[i][j]) { parts.push({ type: 'wrong', text: a[i].raw, typed: b[j].raw }); i++; j++; }
    else if (j < b.length && (i >= a.length || L[i][j + 1] >= L[i + 1][j])) { parts.push({ type: 'extra', text: b[j].raw }); j++; }
    else { parts.push({ type: 'miss', text: a[i].raw }); i++; }
  }
  const ok = parts.filter(p => p.type === 'ok').length;
  return { parts, ok, total: a.length, perfect: ok === a.length && ok === b.length };
}

// "I like apples." → "I l___ a_____."
const letterHint = s => String(s).split(/\s+/).map(w => w.replace(/(?<=[\p{L}\p{N}][^\s]*)[\p{L}\p{N}]/gu, '_')).join(' ');

const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function mountDictation(host, set) {
  const passage = set.kind === 'passage', hintName = passage ? '해석' : '뜻';
  const all = (passage ? set.passage.sentences.map(s => ({ say: plainText(s.en), hint: s.ko || '' })) : set.items.map(x => ({ say: x.term, hint: x.meaning })))
    .filter(x => x.say.trim());
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  let queue = [], pos = 0, typed = '', result = null, perfect = 0, okWords = 0, totalWords = 0, wrong = [], showHint = !canSpeak, letters = false;
  const start = list => { queue = passage ? [...list] : shuffle(list); pos = 0; typed = ''; result = null; perfect = 0; okWords = 0; totalWords = 0; wrong = []; letters = false; draw(); say(); };
  const say = (slow = false) => { if (canSpeak && queue[pos]) speak(queue[pos].say, undefined, undefined, slow ? 0.6 : undefined); };
  const resultView = (it, r) => html`<div class="dict__result ${r.perfect ? 'is-ok' : 'is-bad'}" role="status">
    <p class="dict__verdict">${r.perfect ? '완벽해요!' : `${r.total}단어 중 ${r.ok}단어 맞음`}</p>
    ${r.perfect ? '' : html`<p class="dict__diff" lang="en">${r.parts.map(p => (p.type === 'ok' ? html`<span class="dw dw--ok">${p.text}</span> `
      : p.type === 'wrong' ? html`<span class="dw dw--wrong"><del>${p.typed}</del> <ins>${p.text}</ins></span> `
        : p.type === 'miss' ? html`<span class="dw dw--miss"><ins>${p.text}</ins></span> ` : html`<span class="dw dw--extra"><del>${p.text}</del></span> `))}</p>
      <p class="dict__answer" lang="en"><span class="muted">정답</span> ${it.say}</p>`}
    ${showHint || !it.hint ? '' : html`<p class="muted">${it.hint}</p>`}
    <div class="btn-row">${canSpeak ? html`<button type="button" class="btn btn--ghost" data-dict-say>${icon('volume', 18)}다시 듣기</button>` : ''}<button type="button" class="btn btn--primary" data-dict-next>${pos + 1 < queue.length ? '다음' : '결과 보기'}</button></div></div>`;
  const draw = () => {
    if (!all.length) { render(host, html`<p class="muted">받아쓸 ${passage ? '문장' : '단어'}이 없어요.</p>`); return; }
    if (pos >= queue.length) {
      const pct = totalWords ? Math.round((okWords / totalWords) * 100) : 0;
      render(host, html`<div class="dict dict--done reveal"><img class="flash-done__mascot" src="/brand/mascot.svg" alt="" width="120" height="120">
        <h3 class="flash-done__title">받아쓰기 끝!</h3><p class="muted">${queue.length}개 중 ${perfect}개 완벽 · 단어 정확도 ${pct}%</p>
        <div class="btn-row">${wrong.length ? html`<button type="button" class="btn btn--primary" data-dict-retry>${icon('refresh', 18)}틀린 ${wrong.length}개 다시</button>` : ''}<button type="button" class="btn btn--ghost" data-dict-restart>처음부터</button></div></div>`);
      return;
    }
    const it = queue[pos];
    render(host, html`<div class="dict">
      <div class="dict__top"><span class="badge">${pos + 1} / ${queue.length}</span><span class="muted">완벽 ${perfect}</span>
        <label class="dict__toggle"><input type="checkbox" data-dict-hint ${showHint ? 'checked' : ''}>${hintName} 보기</label></div>
      <div class="flash__progress"><i style="--p:${pos / queue.length}"></i></div>
      ${canSpeak ? '' : html`<p class="field__hint">${icon('info', 16)}이 브라우저는 읽어 주기를 지원하지 않아요. ${hintName}을 보고 영어로 써 보세요.</p>`}
      <div class="btn-row dict__play">${canSpeak ? html`<button type="button" class="btn btn--primary" data-dict-say>${icon('volume', 20)}듣기</button><button type="button" class="btn btn--ghost" data-dict-slow>천천히 듣기</button>` : ''}${result ? '' : html`<button type="button" class="btn btn--ghost" data-dict-letters>${icon('lightbulb', 18)}첫 글자 힌트</button>`}</div>
      ${showHint ? html`<p class="dict__hint">${it.hint || `(${hintName} 없음)`}</p>` : ''}
      ${letters && !result ? html`<p class="dict__letters" lang="en">${letterHint(it.say)}</p>` : ''}
      <form class="dict__form" data-dict-form>
        ${passage ? html`<textarea class="input" rows="3" data-dict-input lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="들은 문장 쓰기" placeholder="들은 문장을 그대로 써 보세요 (Enter 확인)" ${result ? 'readonly' : ''}>${typed}</textarea>`
          : html`<input class="input" data-dict-input lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="들은 단어 쓰기" placeholder="들은 단어를 써 보세요 (Enter 확인)" value="${typed}" ${result ? 'readonly' : ''}>`}
        ${result ? resultView(it, result) : html`<div class="btn-row"><button type="button" class="btn btn--ghost" data-dict-skip>모르겠어요</button><button class="btn btn--primary">확인</button></div>`}
      </form></div>`);
    (result ? $('[data-dict-next]', host) : $('[data-dict-input]', host))?.focus({ preventScroll: true });
  };
  const check = () => {
    if (result) return;
    const it = queue[pos];
    result = diffWords(it.say, typed);
    okWords += result.ok; totalWords += result.total;
    if (result.perfect) { perfect++; sfx.correct(perfect); } else { wrong.push(it); sfx.wrong(); }
    draw();
  };
  const next = () => { pos++; typed = ''; result = null; letters = false; draw(); say(); };
  const offs = [
    on(host, 'submit', '[data-dict-form]', e => { e.preventDefault(); check(); }),
    on(host, 'input', '[data-dict-input]', (_e, el) => { typed = el.value; }),
    on(host, 'keydown', '[data-dict-input], [data-dict-next]', e => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault(); if (result) next(); else check();
    }),
    on(host, 'click', '[data-dict-say]', () => say()),
    on(host, 'click', '[data-dict-slow]', () => say(true)),
    on(host, 'click', '[data-dict-letters]', () => { letters = true; draw(); }),
    on(host, 'click', '[data-dict-skip]', () => { typed = ''; check(); }),
    on(host, 'click', '[data-dict-next]', () => next()), // Enter keydown above prevents the duplicate click
    on(host, 'change', '[data-dict-hint]', (_e, el) => { showHint = el.checked; draw(); }),
    on(host, 'click', '[data-dict-retry]', () => start(wrong)),
    on(host, 'click', '[data-dict-restart]', () => start(all)),
  ];
  start(all);
  return () => { offs.forEach(fn => fn()); if (canSpeak) speechSynthesis.cancel(); };
}
