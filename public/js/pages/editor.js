import { api } from '../api.js';
import { html, render, on, $, toast, skeleton, errorBox, icon, fmtDate } from '../ui.js';
import { drafts, tabId } from '../drafts.js';
import { pairSentences, parseMarkup, tokenize, splitSentences } from '../shared/passage.js';
import { findIssues, columnOp, koSpell, spellCells, lintIssues, tidySpaces } from '../shared/editor-check.js';

// Same limits as server/learn.js LIMITS.
const IMPORT_LIMIT = 500, SENTENCE_LIMIT = 80;
let xlsxPromise;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxPromise) xlsxPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    script.onload = () => window.XLSX ? resolve(window.XLSX) : reject(new Error('XLSX 라이브러리를 사용할 수 없습니다.'));
    script.onerror = () => { script.remove(); xlsxPromise = null; reject(new Error('XLSX 라이브러리를 불러오지 못했어요. CSV로 저장해 올려주세요.')); };
    document.head.append(script);
  });
  return xlsxPromise;
}

function parseCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); if (row.some(x => x.trim())) rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('CSV 따옴표 짝이 맞지 않습니다.');
  row.push(cell); if (row.some(x => x.trim())) rows.push(row);
  return rows;
}
if (parseCSV('term,meaning\r\n"a,b","say ""yes"""')[1]?.[1] !== 'say "yes"') throw new Error('CSV 파서 자체 확인에 실패했습니다.');
const mergeKeyGroups = text => text.replace(/\{([^{}]+)\}(?:\s+\{([^{}]+)\})+/g, match => `{${[...match.matchAll(/\{([^{}]+)\}/g)].map(x => x[1]).join(' ')}}`);
if (mergeKeyGroups('{one} {two} {three}') !== '{one two three}') throw new Error('핵심 표현 병합 자체 확인에 실패했습니다.');

// 21(user request): long sets were hard to edit — the save button sank below hundreds of rows, pasted pairs shifted,
// and first-time users could not tell what goes where. → side tool nav (home/insert/check/tidy/help), a sticky save bar,
// undo/redo, compact one-line rows with a numbered column header, per-cell alignment tools and numbered steps.
const HELP_KEY = 'ydm_editor_help_off';
// 24(user decision): English spell/grammar check with Harper (Apache-2.0) compiled to WebAssembly, run in the browser —
// no rate limit and the set text never leaves the device. Loaded from the CDN on the first check (~8MB compressed, then cached).
const HARPER = 'https://cdn.jsdelivr.net/npm/harper.js@3.2.0/dist/';
let harperPromise;
function loadHarper() {
  harperPromise ||= (async () => {
    const [{ LocalLinter, Dialect }, { slimBinary }] = await Promise.all([import(`${HARPER}index.js`), import(`${HARPER}slimBinary.js`)]);
    const linter = new LocalLinter({ binary: slimBinary, dialect: Dialect.American });
    await linter.setup();
    return linter;
  })().catch(e => { harperPromise = null; throw e; });
  return harperPromise;
}
const FIELD_NAMES = { term: '영어 단어', meaning: '뜻', example: '예문', exampleKo: '예문 해석', en: '영어', ko: '해석' };
const blankRow = kind => (kind === 'passage' ? { en: '', ko: '' } : { term: '', meaning: '', example: '', exampleKo: '' });
const nonEmpty = x => Object.entries(x).some(([k, v]) => k !== '_id' && typeof v === 'string' && v.trim());

export default {
  title: '세트 편집',
  async render(root, params, _query, ctx) {
    let kind = params.id ? '' : params.kind, setId = params.id || '', title = '', description = '', visibility = 'private', tags = '', items = [], passageSource = '', enPaste = '', koPaste = '', dirty = false, selectedWord = null;
    // 임시저장(02 D10): 새 세트는 'new', 수정은 세트 id 로 구분. baseUpdatedAt = 불러온 서버 세트의 수정 시각(충돌 안내용)
    // 새 세트는 탭마다 따로 저장(두 탭에서 동시에 만들어도 덮어쓰지 않게, Codex 리뷰 G-R #2)
    const draftId = setId || `new:${tabId()}`;
    let baseUpdatedAt = null, pendingDraft = null, lastSaved = '', adoptFrom = null, isSample = false; // 26: sign-up sample sets stay private
    // 21: undo/redo history (whole-editor snapshots) · issue highlight mode · help box
    let past = [], future = [], lastTyping = 0, checking = false;
    // 24: spell-check findings [{ i, field, bad, fixes, msg }]; shown until the cell no longer contains the word
    let spellFound = [], spelling = false;
    let helpOpen = (() => { try { return localStorage.getItem(HELP_KEY) !== '1'; } catch { return true; } })();
    const snapshot = () => ({ kind, title, description, visibility, tags, items, passageSource, enPaste, koPaste, baseUpdatedAt });
    const hasContent = d => d && (String(d.title || '').trim() || (d.items || []).some(x => Object.values(x).some(v => typeof v === 'string' && v.trim())) || String(d.enPaste || '').trim());
    const flushDraft = () => {
      if (!dirty) return true;
      const snap = JSON.stringify(snapshot());
      if (snap === lastSaved) return true;
      // 내용을 모두 지웠다면 예전 임시저장도 지운다(다시 열었을 때 지운 내용이 복원되지 않게, Codex 리뷰 G-R #1)
      if (!hasContent(snapshot())) { drafts.clear(draftId); lastSaved = snap; return true; }
      const ok = drafts.save(draftId, snapshot());
      if (ok) lastSaved = snap;
      return ok;
    };
    const capture = () => JSON.stringify({ kind, title, description, visibility, tags, items, passageSource, enPaste, koPaste });
    // Call BEFORE a change. Typing records one step per burst (a pause over 1.2s starts a new step).
    const remember = (typing = false) => {
      const now = Date.now();
      if (typing && now - lastTyping < 1200) { lastTyping = now; return; }
      lastTyping = typing ? now : 0;
      past.push(capture()); if (past.length > 100) past.shift();
      future = [];
    };
    const restore = json => { ({ kind, title, description, visibility, tags, items, passageSource, enPaste, koPaste } = JSON.parse(json)); selectedWord = null; dirty = true; lastTyping = 0; draw(); };
    const undo = () => { if (!past.length) { toast('되돌릴 작업이 없어요.', 'info'); return; } future.push(capture()); restore(past.pop()); };
    const redo = () => { if (!future.length) { toast('다시 실행할 작업이 없어요.', 'info'); return; } past.push(capture()); restore(future.pop()); };

    const tokenButtons = (en, i) => {
      const out = []; let searchAt = 0;
      for (const part of parseMarkup(en)) {
        const rawPart = part.type === 'key' ? `{${part.text}}` : part.type === 'choice' ? `[${part.options.join('|')}]` : part.text;
        let base = en.indexOf(rawPart, searchAt);
        if (base < 0) base = searchAt;
        if (part.type !== 'choice') {
          let local = 0;
          for (const t of tokenize(part.text)) {
            const start = base + (part.type === 'key' ? 1 : 0) + local;
            out.push(t.kind === 'word' ? html`<button type="button" class="editor-word${part.type === 'key' ? ' is-key' : ''}" data-word="${i}" data-start="${start}" data-end="${start + t.text.length}" data-key="${part.type === 'key'}">${t.text}</button>` : t.text);
            local += t.text.length;
          }
        } else out.push(html`<span class="badge">${part.options.join(' / ')}</span>`);
        searchAt = base + rawPart.length;
      }
      return out;
    };
    const updatePreview = i => {
      const target = $(`[data-preview="${i}"]`, root), sentence = items[i];
      if (!target || !sentence) return;
      render(target, html`${tokenButtons(sentence.en, i)}`);
    };
    const issueList = msgs => (msgs ? html`<ul class="erow__issues">${msgs.map(m => html`<li>${m}</li>`)}</ul>` : '');
    const removeBtn = (i, what) => html`<button class="btn btn--ghost btn--sm btn--icon set-delete erow__del" type="button" data-remove="${i}" aria-label="${i + 1}번 ${what} 삭제" title="${what} 삭제">${icon('trash', 18)}</button>`;
    const vocabRows = flags => items.map((it, i) => html`<div class="erow${flags.has(i) ? ' is-flagged' : ''}" data-row="${i}" id="ed-row-${i}">
      <span class="erow__no">${i + 1}</span>
      <input class="input" data-field="term" value="${it.term || ''}" maxlength="200" lang="en" spellcheck="true" placeholder="${i ? '영어 단어' : '예: apple'}" aria-label="${i + 1}번 영어 단어">
      <input class="input" data-field="meaning" value="${it.meaning || ''}" maxlength="200" lang="ko" spellcheck="true" placeholder="${i ? '뜻' : '예: 사과'}" aria-label="${i + 1}번 뜻">
      <input class="input" data-field="example" value="${it.example || ''}" maxlength="300" lang="en" spellcheck="true" placeholder="${i ? '예문 (선택)' : '예: I ate an apple.'}" aria-label="${i + 1}번 예문 (선택)">
      <input class="input" data-field="exampleKo" value="${it.exampleKo || ''}" maxlength="300" lang="ko" spellcheck="true" placeholder="${i ? '예문 해석 (선택)' : '예: 나는 사과를 먹었다.'}" aria-label="${i + 1}번 예문 해석 (선택)">
      ${removeBtn(i, '단어')}${issueList(flags.get(i))}</div>`);
    const cellActs = (col, i, v) => html`<div class="cell-acts">
      ${i < items.length - 1 ? html`<button type="button" class="cell-act" data-col="${col}" data-op="merge" data-i="${i}" title="이 칸에 아래 칸 내용을 붙이고, 그 아래는 한 칸씩 올려요">${icon('chevronDown', 14)}아래와 합치기</button>` : ''}
      <button type="button" class="cell-act" data-col="${col}" data-op="split" data-i="${i}" title="이 칸에 문장이 여러 개면 한 칸에 하나씩 나눠요">나누기</button>
      <button type="button" class="cell-act" data-col="${col}" data-op="down" data-i="${i}" title="이 칸에 빈칸을 넣어 이 칸부터 아래를 한 칸씩 내려요">한 칸 내리기</button>
      ${String(v || '').trim() ? '' : html`<button type="button" class="cell-act" data-col="${col}" data-op="up" data-i="${i}" title="이 빈칸을 지우고 아래 칸들을 한 칸씩 올려요">${icon('chevronUp', 14)}빈칸 지우기</button>`}</div>`;
    const sentenceRows = flags => items.map((s, i) => html`<div class="erow erow--passage${flags.has(i) ? ' is-flagged' : !String(s.en || '').trim() !== !String(s.ko || '').trim() ? ' is-warn' : ''}" data-row="${i}" id="ed-row-${i}">
      <span class="erow__no">${i + 1}</span>
      <div class="erow__cell"><textarea class="input" rows="2" data-field="en" maxlength="600" data-sentence="${i}" data-autogrow lang="en" spellcheck="true" placeholder="${i ? '영어 문장' : '예: I like apples.'}" aria-label="${i + 1}번 영어 문장">${s.en || ''}</textarea>
        <p class="editor-preview passage" lang="en" data-preview="${i}"></p>${cellActs('en', i, s.en)}</div>
      <div class="erow__cell"><textarea class="input" rows="2" data-field="ko" maxlength="600" data-autogrow lang="ko" spellcheck="true" placeholder="${i ? '한국어 해석' : '예: 나는 사과를 좋아한다.'}" aria-label="${i + 1}번 한국어 해석">${s.ko || ''}</textarea>${cellActs('ko', i, s.ko)}</div>
      ${removeBtn(i, '문장')}
      ${selectedWord?.i === i ? html`<div class="field-row erow__key"><button class="btn btn--ghost" type="button" data-make-key>핵심 표현으로</button><label class="field"><span class="field__label">오답 보기 (선택지의 첫 항목은 정답)</span><input class="input" data-distractor placeholder="오답 선택지"></label><button class="btn btn--ghost" type="button" data-make-choice>선택지로</button><button class="btn btn--ghost" type="button" data-clear-word>취소</button></div>` : ''}
      ${issueList(flags.get(i))}</div>`);
    const draftBanner = () => {
      if (!pendingDraft) return '';
      const changed = setId && pendingDraft.baseUpdatedAt && baseUpdatedAt && new Date(baseUpdatedAt) > new Date(pendingDraft.baseUpdatedAt);
      return html`<div class="draft-banner glass-card" role="status">
        <span class="draft-banner__icon" aria-hidden="true">${icon('clock', 20)}</span>
        <div class="draft-banner__text"><strong>저장하지 않은 작성 내용이 있어요</strong>
          <span>${fmtDate(pendingDraft.savedAt)} 임시저장${changed ? ' · 그 사이 세트가 다른 곳에서 바뀌었어요. 이어서 작성하면 저장할 때 지금 내용으로 덮어써요.' : ''}</span></div>
        <div class="draft-banner__actions"><button class="btn btn--ghost btn--sm" type="button" data-draft-discard>버리기</button><button class="btn btn--primary btn--sm" type="button" data-draft-restore>이어서 작성</button></div>
      </div>`;
    };
    const tool = (act, ic, label, kbd) => html`<button type="button" class="editor-tool" data-tool="${act}" title="${kbd ? `${label} (${kbd})` : label}">${icon(ic, 18)}<span>${label}</span></button>`;
    const group = (label, body) => html`<div class="editor-side__group" role="group" aria-label="${label}"><p class="editor-side__label">${label}</p>${body}</div>`;
    const sideNav = () => {
      const passage = kind === 'passage';
      return html`<nav class="editor-side" aria-label="편집 도구">
        ${group('홈', html`${tool('undo', 'undo', '되돌리기', 'Ctrl+Z')}${tool('redo', 'redo', '다시 실행', 'Ctrl+Y')}${tool('add', 'plus', passage ? '문장 추가' : '단어 추가')}${tool('top', 'chevronUp', '맨 위로')}${tool('bottom', 'chevronDown', '맨 아래로')}`)}
        ${group('삽입', html`${tool('paste', 'copy', passage ? '문단 붙여넣기' : '여러 줄 붙여넣기')}${passage ? '' : tool('file', 'upload', '파일 가져오기')}`)}
        ${group('검사', html`${tool('check', 'alert', '빈칸·짝 검사')}${tool('spell', 'spell', '철자·맞춤법 검사')}`)}
        ${group('정리', html`${tool('trim', 'broom', '공백 정리')}${tool('empty', 'trash', '빈 줄 지우기')}${passage ? '' : tool('dedupe', 'layers', '중복 단어 지우기')}`)}
        ${group('도움말', tool('help', 'info', helpOpen ? '작성 방법 숨기기' : '작성 방법 보기'))}
        <label class="editor-side__jump"><span>번호로 이동</span><input class="input" type="number" min="1" max="${items.length}" inputmode="numeric" placeholder="1–${items.length}" data-jump></label>
      </nav>`;
    };
    const helpBox = () => (helpOpen ? html`<div class="editor-help" role="note">
      <div class="editor-help__head"><strong>${icon('lightbulb', 18)}세트는 이렇게 만들어요</strong><button type="button" class="btn btn--ghost btn--sm" data-tool="help">닫기</button></div>
      <ol>
        <li><b>기본 정보</b> — 제목을 쓰고 종류(단어·본문)를 골라요.</li>
        <li><b>내용 넣기</b> — ${kind === 'passage'
          ? '영어 문단과 한국어 해석을 각각 통째로 붙여넣고 [자동으로 나누고 짝짓기]를 눌러요. 짝이 밀린 줄은 노랗게 표시되고, 칸마다 있는 [아래와 합치기]·[나누기]·[한 칸 내리기]로 맞춰요.'
          : '엑셀·한글 표에서 "영어 | 뜻" 열을 복사해 붙여넣거나, 아래 표에 한 줄에 단어 하나씩 써요. 예문은 비워도 돼요.'}</li>
        <li><b>공개 설정 후 저장</b> — 저장 버튼은 화면 아래에 항상 떠 있어요(Ctrl+S). 쓰는 동안 자동으로 임시저장돼요.</li>
      </ol><p class="field__hint">도구 메뉴(화면 왼쪽, 휴대폰은 위쪽)의 [빈칸·짝 검사]로 빠진 곳과 밀린 짝을, [철자·맞춤법 검사]로 틀린 철자를 찾을 수 있어요.</p></div>` : '');
    const step = (no, label, hint, body) => html`<section class="editor-step" aria-labelledby="ed-step-${no}"><h2 class="editor-step__title" id="ed-step-${no}"><span class="editor-step__no" aria-hidden="true">${no}</span>${label}</h2>${hint ? html`<p class="editor-step__hint">${hint}</p>` : ''}${body}</section>`;
    const draw = () => {
      const passage = kind === 'passage';
      const flags = new Map();
      if (checking) for (const x of findIssues(kind, items)) flags.set(x.i, [...(flags.get(x.i) || []), x.msg]);
      spellFound = spellFound.filter(x => String(items[x.i]?.[x.field] || '').includes(x.bad));
      spellFound.forEach((x, n) => flags.set(x.i, [...(flags.get(x.i) || []), html`${FIELD_NAMES[x.field]} ${/^(meaning|exampleKo|ko)$/.test(x.field) ? '맞춤법' : x.grammar ? '문법' : '철자'}: <b>${x.bad}</b>${x.fixes.length ? html` → ${x.fixes.map((f, k) => html`<button type="button" class="cell-act" data-spell-fix="${n}" data-k="${k}" title="${x.msg}">${f}</button>`)}` : html` <span class="muted">${x.msg}</span>`}`]));
      render(root, html`<div class="page editor-page">${draftBanner()}<h1 class="section__title">${setId ? '세트 수정' : '새 세트 만들기'}</h1>
      <div class="editor-layout">${sideNav()}
      <form class="editor-form stack" data-editor>${helpBox()}
      ${step(1, '기본 정보', '', html`<label class="field"><span class="field__label">세트 제목 <em class="req">필수</em></span><input class="input" name="title" value="${title}" maxlength="100" required placeholder="예: 능률 고1 3과 단어"></label>
        <label class="field"><span class="field__label">설명 (선택)</span><textarea class="input" name="description" maxlength="500" placeholder="예: 3과 본문에 나오는 단어 모음">${description}</textarea></label>
        ${setId ? html`<p class="muted">종류: ${passage ? '본문' : '단어'} (수정 중 변경할 수 없음)</p>` : html`<label class="field"><span class="field__label">종류</span><select class="select" name="kind"><option value="vocab" ${kind === 'vocab' ? 'selected' : ''}>단어 — 영어 단어와 뜻</option><option value="passage" ${passage ? 'selected' : ''}>본문 — 영어 문장과 해석</option></select></label>`}
        ${passage ? html`<label class="field"><span class="field__label">교재·출처 (선택)</span><input class="input" name="source" value="${passageSource}" maxlength="100" placeholder="예: 능률(김) 고1 3과"></label>` : ''}`)}
      ${step(2, passage ? '본문 넣기' : '단어 넣기', passage ? '문단을 통째로 붙여넣으면 문장마다 자동으로 나눠 짝지어 줘요. 한 칸씩 직접 써도 돼요.' : '여러 줄을 한 번에 붙여넣거나, 아래 표에 한 줄에 단어 하나씩 써요.', html`
        ${passage ? html`<div class="card stack editor-paste" id="ed-paste"><div class="field-row"><label class="field"><span class="field__label">영어 문단</span><textarea class="input" name="enPaste" maxlength="50000" lang="en" placeholder="${'예)\nI like apples. They are red and sweet.\nWe eat them every day.'}">${enPaste}</textarea></label><label class="field"><span class="field__label">한국어 해석</span><textarea class="input" name="koPaste" maxlength="50000" lang="ko" placeholder="${'예)\n나는 사과를 좋아한다. 그것들은 빨갛고 달다.\n우리는 매일 그것을 먹는다.'}">${koPaste}</textarea></label></div><button class="btn btn--ghost" type="button" data-pair>${icon('layers', 18)}문장을 자동으로 나누고 짝짓기</button></div>`
          : html`<div class="card stack editor-paste" id="ed-paste"><label class="field"><span class="field__label">여러 줄 붙여넣기</span><textarea class="input" name="bulk" lang="en" placeholder="${'예) 엑셀에서 복사하거나 쉼표로 구분해 한 줄에 하나씩\napple, 사과\nbanana, 바나나, I like bananas., 나는 바나나를 좋아한다.'}"></textarea></label><div class="btn-row"><button class="btn btn--ghost" type="button" data-bulk>붙여넣은 항목 추가</button><label class="btn btn--ghost">${icon('upload', 18)}CSV/XLSX 가져오기<input class="sr-only" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-csv></label></div><p class="field__hint">열 순서: 영어, 뜻, 예문, 예문 해석</p></div>`}
        <div class="erows">${passage ? html`<div class="erow erow--passage erow--head" aria-hidden="true"><span>#</span><span>영어 문장 · 단어를 누르면 핵심 표현</span><span>한국어 해석</span><span></span></div>${sentenceRows(flags)}`
          : html`<div class="erow erow--head" aria-hidden="true"><span>#</span><span>영어 단어</span><span>뜻</span><span>예문 (선택)</span><span>예문 해석 (선택)</span><span></span></div>${vocabRows(flags)}`}</div>
        <button class="btn btn--ghost btn--add btn--icon" type="button" data-tool="add" aria-label="${passage ? '문장 추가' : '단어 추가'}" title="${passage ? '문장 추가' : '단어 추가'}">${icon('plus', 22)}</button>`)}
      ${step(3, '공개 설정', '', html`<div class="field-row"><label class="field"><span class="field__label">공개 범위</span>${isSample ? html`<select class="select" name="visibility"><option value="private" selected>비공개 — 나만 보기</option></select><span class="field__hint">가입할 때 받은 샘플 세트는 공개할 수 없고, 세트 업적에도 세지 않아요.</span>` : html`<select class="select" name="visibility"><option value="private" ${visibility === 'private' ? 'selected' : ''}>비공개 — 나만 보기</option><option value="friends" ${visibility === 'friends' ? 'selected' : ''}>친구 — 친구만 보기</option><option value="public" ${visibility === 'public' ? 'selected' : ''}>공개 — 누구나 검색</option></select>`}</label><label class="field"><span class="field__label">태그 (쉼표로 구분)</span><input class="input" name="tags" value="${tags}" maxlength="220" placeholder="예: 고1, 3과"></label></div>`)}
      <div class="editor-bar" data-bar>
        <button type="button" class="btn btn--ghost btn--sm btn--icon" data-tool="undo" aria-label="되돌리기" title="되돌리기 (Ctrl+Z)">${icon('undo', 18)}</button><button type="button" class="btn btn--ghost btn--sm btn--icon" data-tool="redo" aria-label="다시 실행" title="다시 실행 (Ctrl+Y)">${icon('redo', 18)}</button>
        <span class="editor-bar__status" data-bar-status aria-live="polite"></span>
        <a class="btn btn--ghost btn--sm" href="#/">취소</a><button class="btn btn--primary" title="저장 (Ctrl+S)">저장</button>
      </div></form></div></div>`);
      if (passage) items.forEach((_, i) => updatePreview(i));
      updateBar();
    };
    // Live summary in the sticky bar: count against the server limit and how many rows need a look.
    const updateBar = () => {
      const el = $('[data-bar-status]', root);
      if (!el) return;
      const n = items.filter(nonEmpty).length, iss = findIssues(kind, items).length;
      render(el, html`${kind === 'passage' ? `문장 ${n}/${SENTENCE_LIMIT}` : `단어 ${n}/${IMPORT_LIMIT}`} · ${iss ? html`<button type="button" class="editor-bar__issues" data-tool="check">확인할 곳 ${iss}개</button>` : html`<span class="editor-bar__ok">${n ? '빠진 곳 없음' : '아직 비어 있어요'}</span>`}`);
      root.querySelectorAll('[data-tool="undo"]').forEach(b => { b.disabled = !past.length; });
      root.querySelectorAll('[data-tool="redo"]').forEach(b => { b.disabled = !future.length; });
    };
    const jumpTo = i => {
      const row = $(`#ed-row-${i}`, root);
      if (!row) return;
      row.scrollIntoView({ block: 'center' });
      row.querySelector('[data-field]')?.focus({ preventScroll: true });
      row.classList.remove('is-jump'); void row.offsetWidth; row.classList.add('is-jump');
    };
    const addRow = () => { remember(); selectedWord = null; items.push(blankRow(kind)); dirty = true; draw(); jumpTo(items.length - 1); };
    const tools = {
      undo, redo, add: addRow,
      top: () => window.scrollTo({ top: 0 }),
      bottom: () => $('[data-bar]', root)?.scrollIntoView({ block: 'end' }),
      paste: () => { const p = $('#ed-paste', root); p?.scrollIntoView({ block: 'center' }); p?.querySelector('textarea')?.focus({ preventScroll: true }); },
      file: () => $('[data-csv]', root)?.click(),
      check: () => {
        checking = true; draw();
        const iss = findIssues(kind, items);
        if (!iss.length) { toast('빠진 곳이나 밀린 짝을 찾지 못했어요.', 'ok'); return; }
        toast(`확인할 곳 ${iss.length}개를 빨간 테두리로 표시했어요.`, 'info'); jumpTo(iss[0].i);
      },
      // Browser spell check (red underlines; right-click for suggestions). Chrome only marks fields that were focused once,
      // so visit every field without scrolling, then put focus back.
      // 24(user report: nothing visible happened — it only relied on browser underlines): English goes through Harper
      // (spelling + grammar, in the browser), Korean is checked against a list of common misspellings (shared/editor-check.js).
      spell: async () => {
        if (spelling) return;
        const cells = spellCells(kind, items);
        if (!cells.length) { toast('검사할 내용이 없어요.', 'info'); return; }
        spelling = true; toast(harperPromise ? '철자·맞춤법을 검사하고 있어요…' : '철자 검사기를 불러오고 있어요. 처음 한 번만 조금 걸려요…', 'info');
        const found = cells.filter(c => c.lang === 'ko').flatMap(c => koSpell(c.text).map(x => ({ i: c.i, field: c.field, ...x, msg: '맞춤법' })));
        let failed = false;
        try {
          const linter = await loadHarper();
          for (const c of cells) {
            if (c.lang !== 'en') continue;
            const lints = (await linter.lint(c.text, { language: 'plaintext' })).map(l => ({ start: l.span().start, end: l.span().end, kind: l.lint_kind(), message: l.message(), fixes: l.suggestions().map(x => x.get_replacement_text()) }));
            found.push(...lintIssues(c, lints));
          }
        } catch { failed = true; }
        spelling = false;
        if (!ctx.isCurrent()) return;
        spellFound = found.sort((a, b) => a.i - b.i); draw();
        if (failed) toast('영어 철자 검사기를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.', 'bad');
        if (!found.length) { if (!failed) toast('틀린 철자·맞춤법을 찾지 못했어요.', 'ok'); return; }
        toast(`철자·맞춤법 확인할 곳 ${found.length}개를 표시했어요. 제안 단어를 누르면 바로 바뀌어요.`, 'info'); jumpTo(found[0].i);
      },
      trim: () => {
        const before = capture();
        items = items.map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidySpaces(v)])));
        title = tidySpaces(title); description = tidySpaces(description, true); enPaste = tidySpaces(enPaste, true); koPaste = tidySpaces(koPaste, true);
        if (capture() === before) { toast('정리할 공백이 없어요.', 'info'); return; }
        past.push(before); future = []; lastTyping = 0; dirty = true; draw(); toast('겹친 띄어쓰기, 문장부호 앞 공백, 빈 줄을 정리했어요. 되돌리려면 Ctrl+Z', 'ok');
      },
      empty: () => {
        const keep = items.filter(nonEmpty), n = items.length - keep.length;
        if (!n) { toast('지울 빈 줄이 없어요.', 'info'); return; }
        remember(); items = keep.length ? keep : [blankRow(kind)]; selectedWord = null; dirty = true; draw(); toast(`빈 줄 ${n}개를 지웠어요.`, 'ok');
      },
      dedupe: () => {
        const seen = new Set(), keep = items.filter(x => { const k = String(x.term || '').trim().toLowerCase().replace(/\s+/g, ' '); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; });
        const n = items.length - keep.length;
        if (!n) { toast('중복 단어가 없어요.', 'info'); return; }
        remember(); items = keep; dirty = true; draw(); toast(`중복 단어 ${n}개를 지웠어요. 되돌리려면 Ctrl+Z`, 'ok');
      },
      help: () => { helpOpen = !helpOpen; try { localStorage.setItem(HELP_KEY, helpOpen ? '0' : '1'); } catch { /* private mode */ } draw(); if (helpOpen) $('.editor-help', root)?.scrollIntoView({ block: 'nearest' }); },
    };
    if (setId) {
      render(root, html`<div class="page">${skeleton(4)}</div>`);
      try {
        const s = await api.get(`/sets/${encodeURIComponent(setId)}`);
        if (!ctx.isCurrent()) return;
        baseUpdatedAt = s.updatedAt || null; isSample = !!s.sample;
        kind = s.kind; title = s.title; description = s.description || ''; visibility = s.visibility; tags = (s.tags || []).join(', ');
        items = kind === 'vocab' ? s.items.map(x => ({ ...x })) : s.passage.sentences.map(x => ({ ...x })); passageSource = s.passage?.source || '';
      } catch (e) { if (ctx.isCurrent()) render(root, html`<div class="page">${errorBox(e.message)}</div>`); return; }
    }
    if (!items.length) items = [blankRow(kind)];
    let found = drafts.load(draftId);
    // 이 탭에 임시저장이 없으면, 닫힌 다른 탭(또는 옛 'new' 키)에서 쓰던 새 세트를 이어 쓸 수 있게 제안
    if (!hasContent(found) && !setId) { const o = drafts.latest('new'); if (o && hasContent(o.data)) { found = o.data; adoptFrom = o.id; } }
    if (hasContent(found)) pendingDraft = found;
    draw();
    const offs = [on(root, 'input', '[data-field]', (_e, el) => { remember(true); const i = Number(el.closest('[data-row]').dataset.row); items[i][el.dataset.field] = el.value; dirty = true; if (el.dataset.field === 'en') selectedWord = null; if (kind === 'passage' && el.dataset.field === 'en') updatePreview(i); updateBar(); }),
      on(root, 'input', 'input[name],textarea[name],select[name]', (_e, el) => { if (el.name !== 'bulk') remember(true); if (el.name === 'title') title = el.value; if (el.name === 'description') description = el.value; if (el.name === 'visibility') visibility = el.value; if (el.name === 'tags') tags = el.value; if (el.name === 'source') passageSource = el.value; if (el.name === 'enPaste') enPaste = el.value; if (el.name === 'koPaste') koPaste = el.value; dirty = true; }),
      on(root, 'change', 'select[name="visibility"]', (_e, el) => { visibility = el.value; dirty = true; }),
      on(root, 'change', 'select[name="kind"]', (_e, el) => { remember(); kind = el.value; selectedWord = null; checking = false; items = [blankRow(kind)]; dirty = true; draw(); }),
      on(root, 'click', '[data-tool]', (_e, el) => tools[el.dataset.tool]?.()),
      on(root, 'change', '[data-jump]', (_e, el) => { const n = Math.round(Number(el.value)); if (n >= 1 && n <= items.length) jumpTo(n - 1); else toast(`1부터 ${items.length} 사이 번호를 넣어주세요.`, 'info'); }),
      on(root, 'click', '[data-op]', (_e, el) => {
        const i = Number(el.dataset.i), next = columnOp(items, el.dataset.op, el.dataset.col, i);
        if (!next) { toast(el.dataset.op === 'split' ? '이 칸에서 나눌 문장을 찾지 못했어요.' : '바꿀 것이 없어요.', 'info'); return; }
        remember(); items = next; selectedWord = null; dirty = true; draw(); jumpTo(Math.min(i, items.length - 1));
      }),
      on(root, 'click', '[data-remove]', (_e, el) => { if (items.length === 1) { toast('항목을 하나 이상 남겨주세요.', 'info'); return; } remember(); selectedWord = null; items.splice(Number(el.dataset.remove), 1); dirty = true; draw(); }),
      on(root, 'click', '[data-pair]', () => {
        const form = $('[data-editor]', root).elements; enPaste = form.namedItem('enPaste').value; koPaste = form.namedItem('koPaste').value;
        const next = pairSentences(enPaste, koPaste);
        if (!next.length) { toast('영어 본문을 입력해주세요.', 'info'); return; }
        remember(); items = next; selectedWord = null; dirty = true;
        const en = splitSentences(enPaste).length, ko = next.filter(x => x.ko.trim()).length;
        checking = en !== ko; draw();
        if (en > SENTENCE_LIMIT) toast(`본문은 한 세트에 ${SENTENCE_LIMIT}문장까지 저장돼요. 지금 ${en}문장이라 나눠서 만들어 주세요.`, 'bad');
        else toast(en === ko ? `${en}문장을 짝지었어요.` : `영어 ${en}문장 · 해석 ${ko}문장이라 짝이 다를 수 있어요. 표시된 줄을 [아래와 합치기]·[나누기]로 맞춰 주세요. (되돌리기 Ctrl+Z)`, en === ko ? 'ok' : 'info');
        $('.erows', root)?.scrollIntoView({ block: 'start' });
      }),
      on(root, 'click', '[data-word]', (_e, button) => {
        const i = Number(button.dataset.word), start = Number(button.dataset.start), end = Number(button.dataset.end), source = items[i].en;
        if (button.dataset.key === 'true') {
          const open = source.lastIndexOf('{', start), close = source.indexOf('}', end);
          if (open >= 0 && close >= 0) { remember(); items[i].en = source.slice(0, open) + source.slice(open + 1, close) + source.slice(close + 1); items[i].en = mergeKeyGroups(items[i].en); dirty = true; selectedWord = null; draw(); }
        } else { selectedWord = { i, start, end }; draw(); }
      }),
      on(root, 'click', '[data-make-choice]', (_e, button) => {
        const distractor = $('[data-distractor]', button.parentElement)?.value.trim();
        if (!selectedWord || !distractor) { toast('오답 선택지를 입력해주세요.', 'info'); return; }
        remember();
        const { i, start, end } = selectedWord, source = items[i].en, answer = source.slice(start, end);
        items[i].en = source.slice(0, start) + `[${answer}|${distractor}]` + source.slice(end); dirty = true; selectedWord = null; draw();
      }),
      on(root, 'click', '[data-spell-fix]', (_e, el) => {
        const x = spellFound[Number(el.dataset.spellFix)];
        if (!x) return;
        remember(); items[x.i][x.field] = String(items[x.i][x.field]).replace(x.bad, x.fixes[Number(el.dataset.k)] ?? x.bad); dirty = true; draw(); jumpTo(x.i);
      }),
      on(root, 'click', '[data-clear-word]', () => { selectedWord = null; draw(); }),
      on(root, 'click', '[data-bulk]', () => { const text = $('[data-editor]', root).elements.namedItem('bulk').value.trim(); if (!text) return; if (new Blob([text]).size > 1_000_000) { toast('한 번에 가져올 수 있는 텍스트는 1MB까지예요.', 'bad'); return; } const rows = text.includes('\t') ? text.split(/\r?\n/).map(line => line.split('\t')) : parseCSV(text); const base = items.filter(nonEmpty); if (base.length + rows.length > IMPORT_LIMIT) { toast(`단어는 한 세트에 최대 ${IMPORT_LIMIT}개까지예요.`, 'bad'); return; } remember(); items = [...base, ...rows.map(r => ({ term: r[0]?.trim() || '', meaning: r[1]?.trim() || '', example: r[2]?.trim() || '', exampleKo: r[3]?.trim() || '' }))]; dirty = true; checking = true; draw(); toast(`${rows.length}개 줄을 추가했어요.`, 'ok'); }),
      on(root, 'click', '[data-make-key]', () => { if (!selectedWord) return; remember(); const { i, start, end } = selectedWord, source = items[i].en; items[i].en = mergeKeyGroups(source.slice(0, start) + `{${source.slice(start, end)}}` + source.slice(end)); dirty = true; selectedWord = null; draw(); }),
      on(root, 'change', '[data-csv]', async (_e, input) => { const file = input.files[0]; if (!file) return; input.value = ''; if (file.size > 4 * 1024 * 1024) { toast('가져오기 파일은 4MB 이하만 사용할 수 있어요.', 'bad'); return; } try {
        let rows;
        if (/\.xlsx$/i.test(file.name)) { const XLSX = await loadXlsx(); const book = XLSX.read(await file.arrayBuffer(), { type: 'array' }); rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, defval: '' }); }
        else rows = parseCSV(await file.text());
        const data = rows.filter((r, i) => !(i === 0 && /^(term|영어|단어)$/i.test(String(r[0] || '').trim())));
        const base = items.filter(nonEmpty);
        if (base.length + data.length > IMPORT_LIMIT) { toast(`단어는 한 세트에 최대 ${IMPORT_LIMIT}개까지예요.`, 'bad'); return; }
        remember(); items = [...base, ...data.map(r => ({ term: String(r[0] || ''), meaning: String(r[1] || ''), example: String(r[2] || ''), exampleKo: String(r[3] || '') }))]; dirty = true; checking = true; draw(); toast(`${data.length}개 행을 불러왔어요.`, 'ok');
      } catch (e) { toast(e.message || '파일을 읽지 못했어요. CSV로 저장해 올려주세요.', 'bad'); } }),
      on(root, 'submit', '[data-editor]', async (e, form) => { e.preventDefault(); const fields = form.elements; title = fields.namedItem('title').value.trim(); description = fields.namedItem('description').value.trim(); visibility = fields.namedItem('visibility').value; tags = fields.namedItem('tags').value;
        if (kind === 'passage') { passageSource = fields.namedItem('source').value.trim(); items = items.filter(s => s.en.trim() || s.ko.trim()); if (items.some(s => !s.en.trim())) { checking = true; draw(); toast('영어 문장이 비어 있는 행을 채우거나 삭제해주세요.', 'bad'); return; } }
        else { items = items.filter(x => x.term.trim() || x.meaning.trim() || x.example.trim() || x.exampleKo.trim()); if (items.some(x => !x.term.trim() || !x.meaning.trim())) { checking = true; draw(); toast('단어와 뜻이 비어 있는 행을 채우거나 삭제해주세요.', 'bad'); return; } }
        if (!items.length) { items = [blankRow(kind)]; draw(); toast(kind === 'passage' ? '본문 문장을 하나 이상 입력해주세요.' : '단어를 하나 이상 입력해주세요.', 'bad'); return; }
        const body = { title, description, kind, visibility, tags: tags.split(',').map(x => x.trim()).filter(Boolean), ...(kind === 'passage' ? { passage: { source: passageSource, sentences: items } } : { items }) };
        try { const saved = setId ? await api.put(`/sets/${encodeURIComponent(setId)}`, body) : await api.post('/sets', body); dirty = false; drafts.clear(draftId); toast('세트를 저장했어요.', 'ok'); location.hash = `#/sets/${saved._id}`; }
        catch (err) { toast(err.message, 'bad'); }
      }),
      on(root, 'click', '[data-draft-restore]', () => {
        const d = pendingDraft; pendingDraft = null;
        remember();
        if (!setId && d.kind) kind = d.kind;
        ({ title = '', description = '', visibility = 'private', tags = '', passageSource = '', enPaste = '', koPaste = '' } = d);
        if (Array.isArray(d.items) && d.items.length) items = d.items;
        selectedWord = null; dirty = true; draw();
        // 다른 탭의 임시저장을 가져왔으면 이 탭 키로 옮기고 원래 키는 지움
        if (adoptFrom && adoptFrom !== draftId) { flushDraft(); drafts.clear(adoptFrom); adoptFrom = null; }
        toast('임시저장한 내용을 불러왔어요.', 'ok');
      }),
      on(root, 'click', '[data-draft-discard]', () => { drafts.clear(adoptFrom || draftId); adoptFrom = null; pendingDraft = null; draw(); toast('임시저장을 지웠어요.', 'info'); })];
    // Ctrl+S saves anywhere; Ctrl+Z / Ctrl+Y undo editor steps when focus is not inside a text field (fields keep native undo).
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('.modal-backdrop')) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); $('[data-editor]', root)?.requestSubmit(); return; }
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    };
    document.addEventListener('keydown', onKey);
    // 1초마다 바뀐 내용만 브라우저에 임시저장. 새로고침(재배포 알림)·탭 닫힘·화면 이동 때도 마지막으로 저장.
    const timer = setInterval(flushDraft, 1000);
    const onLeave = () => { flushDraft(); };
    // 임시저장에 실패한 경우(사생활 모드 등)에만 브라우저의 "나가시겠어요?" 확인을 띄운다
    const beforeUnload = e => { if (dirty && !flushDraft()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('ydm:before-reload', onLeave);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      if (dirty && flushDraft() && hasContent(snapshot())) toast('작성 중인 내용은 임시저장했어요. 다시 열면 이어서 쓸 수 있어요.', 'info');
      clearInterval(timer);
      offs.forEach(fn => fn());
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('ydm:before-reload', onLeave);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  },
};
