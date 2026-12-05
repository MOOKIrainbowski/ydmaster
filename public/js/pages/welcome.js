// 23(user request): after sign-up — a 3-question survey (age, how they found us, purpose), then 3 sample vocab sets
// that fit the answers are added to "내 세트" (server decides the sets: POST /api/onboarding/survey).
import { api } from '../api.js';
import { state, setUser } from '../state.js';
import { html, render, on, icon, toast } from '../ui.js';
import { SURVEY } from '../shared/survey.js';

const QUESTIONS = [['age', '지금 나이대가 어떻게 되나요?'], ['source', '영단마스터를 어떻게 알게 되었나요?'], ['purpose', '어떤 공부에 쓰실 건가요?']];

export default {
  title: '환영해요', focus: true,
  async render(root) {
    if (state.user?.surveyDone) { location.replace('#/'); return; }
    const answers = {};
    let busy = false;
    const form = () => html`<div class="page welcome"><section class="welcome__card">
      <img class="welcome__mascot" src="/brand/mascot.svg" alt="" width="96" height="96">
      <h1 class="welcome__title">가입을 환영해요${state.user?.username ? `, ${state.user.username}님` : ''}!</h1>
      <p class="muted welcome__lead">세 가지만 알려 주시면 딱 맞는 <b>샘플 단어 세트 3개</b>를 내 세트에 바로 넣어 드려요.</p>
      <form class="stack welcome__form" data-survey>
        ${QUESTIONS.map(([key, q], n) => html`<fieldset class="welcome__q"><legend><span class="editor-step__no" aria-hidden="true">${n + 1}</span>${q}</legend>
          <div class="seg welcome__opts">${SURVEY[key].map(([v, label]) => html`<label class="seg__opt"><input type="radio" name="${key}" value="${v}" ${answers[key] === v ? 'checked' : ''} required><span>${label}</span></label>`)}</div></fieldset>`)}
        <div class="btn-row welcome__actions"><a class="btn btn--ghost" href="#/" data-skip>나중에 할게요</a><button class="btn btn--primary">${icon('check', 18)}샘플 세트 받기</button></div>
      </form></section></div>`;
    const done = sets => html`<div class="page welcome"><section class="welcome__card reveal">
      <img class="welcome__mascot" src="/brand/mascot.svg" alt="" width="96" height="96">
      <h1 class="welcome__title">샘플 세트를 넣어 드렸어요!</h1>
      <p class="muted welcome__lead">내 세트에 들어 있어요. 학습 카드로 외우고, 시험으로 확인해 보세요.</p>
      <div class="set-grid welcome__sets">${sets.map((s, i) => html`<a class="set-card reveal" style="--i:${i}" href="#/sets/${s._id}"><span class="kind-tile kind-tile--vocab">${icon('book', 24)}</span><div class="set-card__head"><h3 class="set-card__title">${s.title}</h3><span class="badge badge--vocab">단어</span></div><div class="set-card__meta"><span>${s.count}개</span></div></a>`)}</div>
      <div class="btn-row welcome__actions"><a class="btn btn--primary" href="#/">${icon('home', 18)}홈으로</a></div></section></div>`;
    render(root, form());
    const offs = [
      on(root, 'change', 'input[type="radio"]', (_e, el) => { answers[el.name] = el.value; }),
      on(root, 'submit', '[data-survey]', async e => {
        e.preventDefault();
        if (busy) return;
        if (QUESTIONS.some(([k]) => !answers[k])) { toast('세 가지 질문에 모두 답해 주세요.', 'info'); return; }
        busy = true;
        try {
          const r = await api.post('/onboarding/survey', answers);
          setUser({ ...state.user, surveyDone: true });
          render(root, done(r.sets));
        } catch (err) {
          if (/이미/.test(err.message)) { setUser({ ...state.user, surveyDone: true }); location.replace('#/'); return; }
          toast(err.message, 'bad'); busy = false;
        }
      }),
    ];
    return () => offs.forEach(fn => fn());
  },
};
