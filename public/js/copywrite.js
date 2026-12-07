// 22(user request): copy mode (필사) on the set page — the card stays on screen and the learner types it letter by letter,
// so the spelling is memorized visually. Letters turn green/red live; a full match moves on by itself.
// Options: repeat each card 1·3 times, and hide the text on the last repeat (write from memory).
// Practice only (nothing is sent to the server).
import { html, render, on, icon, speak, $ } from './ui.js';
import { plainText } from './shared/passage.js';
import { sfx } from './game.js';

// Copying is exact except for things a keyboard can't easily type: curly quotes/dashes and repeated spaces.
const canon = s => String(s || '').normalize('NFKC').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ');
// Per-letter state of `typed` against `target`: [{ ch, st: 'ok'|'bad'|'cur'|'' }] plus done/wrong counts.
// fold: ignore letter case (dictation — the learner cannot hear capitals).
export function compareCopy(target, typed, fold = false) {
  const f = s => (fold ? s.toLowerCase() : s);
  const t = canon(target).trim(), y = canon(typed).replace(/^\s+/, '');
  const letters = [...t].map((ch, i) => ({ ch, st: i < y.length ? (f(y[i]) === f(ch) ? 'ok' : 'bad') : i === y.length ? 'cur' : '' }));
  const wrong = letters.filter(l => l.st === 'bad').length + Math.max(0, y.length - t.length);
  return { letters, wrong, typed: Math.min(y.length, t.length), total: t.length, done: f(y.trimEnd()) === f(t) };
}

export function mountCopy(host, set) {
  const passage = set.kind === 'passage';
  const all = (passage ? set.passage.sentences.map(s => ({ text: plainText(s.en), sub: s.ko || '' })) : set.items.map(x => ({ text: x.term, sub: x.meaning, ex: x.example || '' })))
    .filter(x => x.text.trim());
  let pos = 0, round = 1, reps = 1, hideLast = false, typed = '', errors = 0, finished = false, advancing = null, peek = false;
  const hidden = () => hideLast && reps > 1 && round === reps && !peek;
  const targetView = r => html`${r.letters.map(l => html`<span class="cw${l.st ? ` cw--${l.st}` : ''}${l.ch === ' ' ? ' cw--sp' : ''}">${l.ch}</span>`)}`;
  const status = r => `${r.typed} / ${r.total}자${r.wrong ? ` · 틀린 글자 ${r.wrong}개` : ''}`;
  const draw = () => {
    if (!all.length) { render(host, html`<p class="muted">따라 쓸 ${passage ? '문장' : '단어'}이 없어요.</p>`); return; }
    if (finished) {
      render(host, html`<div class="dict dict--done reveal"><img class="flash-done__mascot" src="/brand/mascot.svg" alt="" width="120" height="120">
        <h3 class="flash-done__title">필사 끝!</h3><p class="muted">${all.length}개 × ${reps}회 따라 썼어요 · 오타 ${errors}번</p>
        <div class="btn-row"><button type="button" class="btn btn--primary" data-copy-restart>${icon('refresh', 18)}처음부터</button></div></div>`);
      return;
    }
    const it = all[pos], r = compareCopy(it.text, typed);
    render(host, html`<div class="dict copy">
      <div class="dict__top"><span class="badge">${pos + 1} / ${all.length}</span>${reps > 1 ? html`<span class="muted">${round} / ${reps}회</span>` : ''}
        <div class="seg seg--sm copy__reps" role="radiogroup" aria-label="반복 횟수">${[1, 3].map(n => html`<label class="seg__opt"><input class="sr-only" type="radio" name="copy-reps" value="${n}" data-copy-reps ${reps === n ? 'checked' : ''}><span>${n}회씩</span></label>`)}</div>
        <label class="dict__toggle"><input type="checkbox" data-copy-hide ${hideLast ? 'checked' : ''}>마지막엔 가리고 쓰기</label></div>
      <div class="flash__progress"><i style="--p:${(pos + (round - 1) / reps) / all.length}"></i></div>
      <div class="copy__card${hidden() ? ' is-hidden' : ''}">
        <p class="copy__target" lang="en" data-copy-target aria-label="${it.text}">${targetView(r)}</p>
        ${it.ex ? html`<p class="copy__ex" lang="en">${it.ex}</p>` : ''}<p class="copy__sub">${it.sub}</p>
        <div class="copy__acts"><button type="button" class="btn btn--ghost btn--sm btn--icon" data-copy-say aria-label="발음 듣기" title="발음 듣기">${icon('volume', 18)}</button>${hidden() ? html`<button type="button" class="btn btn--ghost btn--sm" data-copy-peek>${icon('eye', 16)}잠깐 보기</button>` : ''}</div>
      </div>
      ${passage ? html`<textarea class="input copy__input" rows="3" data-copy-input lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="따라 쓰기" placeholder="위 문장을 한 글자씩 그대로 따라 써 보세요">${typed}</textarea>`
        : html`<input class="input copy__input" data-copy-input lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="따라 쓰기" placeholder="위 단어를 그대로 따라 써 보세요" value="${typed}">`}
      <div class="copy__foot"><span class="muted" data-copy-status aria-live="polite">${status(r)}</span><button type="button" class="btn btn--ghost btn--sm" data-copy-skip>건너뛰기</button></div>
    </div>`);
    const input = $('[data-copy-input]', host);
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(typed.length, typed.length);
  };
  const next = () => {
    clearTimeout(advancing); advancing = null; typed = ''; peek = false;
    if (round < reps) round++; else { round = 1; pos++; }
    if (pos >= all.length) { finished = true; sfx.levelUp(); }
    draw();
  };
  // Update only the letters and the counter while typing (re-rendering the field would break IME and the caret).
  const onType = el => {
    const before = compareCopy(all[pos].text, typed).wrong;
    typed = el.value;
    const r = compareCopy(all[pos].text, typed);
    if (r.wrong > before) errors++;
    render($('[data-copy-target]', host), targetView(r));
    $('[data-copy-status]', host).textContent = status(r);
    if (r.done && !advancing) {
      el.readOnly = true; $('.copy__card', host)?.classList.add('is-done'); $('.copy__card', host)?.classList.remove('is-hidden');
      sfx.correct(round); advancing = setTimeout(next, 650);
    }
  };
  const offs = [
    on(host, 'input', '[data-copy-input]', (_e, el) => onType(el)),
    on(host, 'keydown', '[data-copy-input]', e => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); }), // one line per card
    on(host, 'click', '[data-copy-say]', (_e, el) => speak(all[pos].text, undefined, el)),
    on(host, 'click', '[data-copy-peek]', () => { peek = true; draw(); }),
    on(host, 'click', '[data-copy-skip]', next),
    on(host, 'change', '[data-copy-reps]', (_e, el) => { reps = Number(el.value); round = Math.min(round, reps); draw(); }),
    on(host, 'change', '[data-copy-hide]', (_e, el) => { hideLast = el.checked; draw(); }),
    on(host, 'click', '[data-copy-restart]', () => { pos = 0; round = 1; errors = 0; finished = false; typed = ''; draw(); }),
  ];
  draw();
  return () => { clearTimeout(advancing); offs.forEach(fn => fn()); };
}
