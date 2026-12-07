// 21(user request): dictation on the set page — hear the word/sentence (browser TTS) and type it.
// 24(user request): instead of typing into a box and seeing a word diff afterwards, the answer sits on screen as
// blurred grey letters and each correctly typed letter fills in black (wrong ones turn red). Case is ignored.
// Vocab: shuffled terms with the meaning as an optional hint. Passage: sentences in order with the translation as hint.
// Practice only (nothing is sent to the server): no XP, no wrong-note entries.
import { html, render, on, icon, speak, $ } from './ui.js';
import { plainText } from './shared/passage.js';
import { compareCopy } from './copywrite.js';
import { sfx } from './game.js';

const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const isLetter = ch => /[\p{L}\p{N}]/u.test(ch);

export function mountDictation(host, set) {
  const passage = set.kind === 'passage', hintName = passage ? '해석' : '뜻';
  const all = (passage ? set.passage.sentences.map(s => ({ say: plainText(s.en), hint: s.ko || '' })) : set.items.map(x => ({ say: x.term, hint: x.meaning })))
    .filter(x => x.say.trim());
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  // reveal: letters shown unblurred (hint button or "정답 보기"); slips: wrong letters typed on this card
  let queue = [], pos = 0, typed = '', perfect = 0, wrong = [], showHint = !canSpeak, reveal = false, slips = 0, advancing = null;
  const start = list => { clearTimeout(advancing); advancing = null; queue = passage ? [...list] : shuffle(list); pos = 0; perfect = 0; wrong = []; card(); draw(); say(); };
  const card = () => { typed = ''; reveal = !canSpeak && !showHint; slips = 0; };
  const say = (slow = false) => { if (canSpeak && queue[pos]) speak(queue[pos].say, undefined, undefined, slow ? 0.6 : undefined); };
  // Untyped letters stay grey and blurred until revealed; spaces and punctuation are always visible.
  const letters = r => html`${r.letters.map(l => html`<span class="cw${l.st ? ` cw--${l.st}` : ''}${l.ch === ' ' ? ' cw--sp' : ''}${!reveal && (l.st === '' || l.st === 'cur') && isLetter(l.ch) ? ' cw--mask' : ''}">${l.ch}</span>`)}`;
  const status = r => `${r.typed} / ${r.total}자${r.wrong ? ` · 틀린 글자 ${r.wrong}개` : ''}`;
  const draw = () => {
    if (!all.length) { render(host, html`<p class="muted">받아쓸 ${passage ? '문장' : '단어'}이 없어요.</p>`); return; }
    if (pos >= queue.length) {
      render(host, html`<div class="dict dict--done reveal"><img class="flash-done__mascot" src="/brand/mascot.svg" alt="" width="120" height="120">
        <h3 class="flash-done__title">받아쓰기 끝!</h3><p class="muted">${queue.length}개 중 ${perfect}개를 한 번에 맞혔어요</p>
        <div class="btn-row">${wrong.length ? html`<button type="button" class="btn btn--primary" data-dict-retry>${icon('refresh', 18)}틀린 ${wrong.length}개 다시</button>` : ''}<button type="button" class="btn btn--ghost" data-dict-restart>처음부터</button></div></div>`);
      return;
    }
    const it = queue[pos], r = compareCopy(it.say, typed, true);
    render(host, html`<div class="dict">
      <div class="dict__top"><span class="badge">${pos + 1} / ${queue.length}</span><span class="muted">한 번에 ${perfect}</span>
        <label class="dict__toggle"><input type="checkbox" data-dict-hint ${showHint ? 'checked' : ''}>${hintName} 보기</label></div>
      <div class="flash__progress"><i style="--p:${pos / queue.length}"></i></div>
      ${canSpeak ? '' : html`<p class="field__hint">${icon('info', 16)}이 브라우저는 읽어 주기를 지원하지 않아요. ${hintName}을 보고 영어로 써 보세요.</p>`}
      <div class="btn-row dict__play">${canSpeak ? html`<button type="button" class="btn btn--primary" data-dict-say>${icon('volume', 20)}듣기</button><button type="button" class="btn btn--ghost" data-dict-slow>천천히 듣기</button>` : ''}</div>
      ${showHint ? html`<p class="dict__hint">${it.hint || `(${hintName} 없음)`}</p>` : ''}
      <div class="copy__card dict__card">
        <p class="copy__target" lang="en" data-dict-target aria-label="${reveal ? it.say : `${[...it.say].length}글자`}">${letters(r)}</p>
      </div>
      ${passage ? html`<textarea class="input copy__input" rows="3" data-dict-input lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="들은 문장 쓰기" placeholder="들은 문장을 그대로 써 보세요. 맞게 쓴 글자는 위에 검은색으로 채워져요">${typed}</textarea>`
        : html`<input class="input copy__input" data-dict-input lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="들은 단어 쓰기" placeholder="들은 단어를 써 보세요. 맞게 쓴 글자는 위에 검은색으로 채워져요" value="${typed}">`}
      <div class="copy__foot"><span class="muted" data-dict-status aria-live="polite">${status(r)}</span>
        <span class="btn-row">${reveal ? '' : html`<button type="button" class="btn btn--ghost btn--sm" data-dict-reveal>${icon('eye', 16)}정답 보기</button>`}<button type="button" class="btn btn--ghost btn--sm" data-dict-skip>건너뛰기</button></span></div>
    </div>`);
    const input = $('[data-dict-input]', host);
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(typed.length, typed.length);
  };
  const next = () => { clearTimeout(advancing); advancing = null; pos++; card(); if (pos >= queue.length) sfx.levelUp(); draw(); say(); };
  const miss = () => { if (!wrong.includes(queue[pos])) wrong.push(queue[pos]); };
  // Update only the letters and the counter while typing (re-rendering the field would break IME and the caret).
  const onType = el => {
    const it = queue[pos], before = compareCopy(it.say, typed, true).wrong;
    typed = el.value;
    const r = compareCopy(it.say, typed, true);
    if (r.wrong > before) { slips++; sfx.wrong(); }
    render($('[data-dict-target]', host), letters(r));
    $('[data-dict-status]', host).textContent = status(r);
    if (r.done && !advancing) {
      if (!slips && !reveal) { perfect++; sfx.correct(perfect); } else miss();
      reveal = true; render($('[data-dict-target]', host), letters(r));
      el.readOnly = true; $('.dict__card', host)?.classList.add('is-done');
      advancing = setTimeout(next, 800);
    }
  };
  const offs = [
    on(host, 'input', '[data-dict-input]', (_e, el) => onType(el)),
    on(host, 'keydown', '[data-dict-input]', e => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); }), // one line per card
    on(host, 'click', '[data-dict-say]', () => say()),
    on(host, 'click', '[data-dict-slow]', () => say(true)),
    on(host, 'click', '[data-dict-reveal]', () => { reveal = true; miss(); draw(); }),
    on(host, 'click', '[data-dict-skip]', () => { miss(); next(); }),
    on(host, 'change', '[data-dict-hint]', (_e, el) => { showHint = el.checked; draw(); }),
    on(host, 'click', '[data-dict-retry]', () => start(wrong)),
    on(host, 'click', '[data-dict-restart]', () => start(all)),
  ];
  start(all);
  return () => { clearTimeout(advancing); offs.forEach(fn => fn()); if (canSpeak) speechSynthesis.cancel(); };
}
