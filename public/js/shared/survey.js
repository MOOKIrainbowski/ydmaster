// 23(user request): sign-up survey — the one source of truth for the options (welcome page shows them, server validates them)
// and for which sample deck tier fits an answer (server creates the sets).
export const SURVEY = {
  age: [['elem', '초등학생'], ['m1', '중1'], ['m2', '중2'], ['m3', '중3'], ['h1', '고1'], ['h2', '고2'], ['h3', '고3'], ['univ', '대학생'], ['adult', '성인·직장인']],
  source: [['friend', '친구·지인 추천'], ['school', '학교·선생님'], ['search', '인터넷 검색'], ['sns', 'SNS·유튜브'], ['ad', '광고'], ['other', '기타']],
  purpose: [['school', '내신 대비'], ['suneung', '수능 대비'], ['toeic', '토익'], ['conversation', '기초·회화'], ['other', '자기계발·기타']],
};
const label = (key, v) => SURVEY[key].find(([k]) => k === v)?.[1];
export const validSurvey = s => !!(s && label('age', s.age) && label('source', s.source) && label('purpose', s.purpose));

// → { tier, label }: tier picks the word decks (server/samples.js), label goes into the set titles ("중3 내신 필수 단어 ①").
export function sampleTier(age, purpose) {
  const grade = label('age', age);
  if (purpose === 'toeic') return { tier: 'toeic', label: '토익' };
  if (purpose === 'suneung') return { tier: 'suneung', label: '수능' };
  if (purpose === 'conversation') return { tier: 'conversation', label: '기초 회화' };
  if (age === 'elem') return { tier: 'elementary', label: '초등' };
  const school = purpose === 'school';
  if (age === 'm1' || age === 'm2') return { tier: 'middle', label: school ? `${grade} 내신` : `${grade}` };
  if (age === 'm3') return { tier: 'middle3', label: school ? '중3 내신' : '중3' };
  if (age === 'h1' || age === 'h2') return { tier: 'high', label: school ? `${grade} 내신` : `${grade}` };
  if (age === 'h3') return school ? { tier: 'high', label: '고3 내신' } : { tier: 'suneung', label: '수능' };
  return school ? { tier: 'high', label: '고등 내신' } : { tier: 'conversation', label: '기초 회화' }; // univ · adult
}
