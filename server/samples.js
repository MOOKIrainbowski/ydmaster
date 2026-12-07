// 23(user request): sample vocab sets given after the sign-up survey — 3 decks per tier (tier from shared/survey.js sampleTier).
// Format per deck: [subtitle, 'term=meaning|term=meaning|…']. Meanings use commas for alternatives (graded as variants).
const DECKS = {
  elementary: [
    ['생활 단어', 'family=가족|friend=친구|school=학교|teacher=선생님|book=책|water=물|food=음식|house=집|room=방|door=문|window=창문|desk=책상|chair=의자|bag=가방|pencil=연필'],
    ['동작 단어', 'go=가다|come=오다|eat=먹다|drink=마시다|run=달리다|walk=걷다|read=읽다|write=쓰다|sing=노래하다|dance=춤추다|swim=수영하다|sleep=자다|play=놀다|help=돕다|open=열다'],
    ['상태·느낌 단어', 'happy=행복한|sad=슬픈|big=큰|small=작은|tall=키가 큰|short=짧은, 키가 작은|hot=더운, 뜨거운|cold=추운, 차가운|new=새로운|old=오래된, 나이 든|fast=빠른|slow=느린|hungry=배고픈|tired=피곤한|pretty=예쁜'],
  ],
  middle: [
    ['동사', 'believe=믿다|borrow=빌리다|choose=고르다, 선택하다|decide=결정하다|explain=설명하다|forget=잊다|invite=초대하다|join=가입하다, 함께하다|practice=연습하다|protect=보호하다, 지키다|remember=기억하다|return=돌아오다, 돌려주다|save=구하다, 저축하다|share=나누다, 공유하다|worry=걱정하다'],
    ['명사', 'culture=문화|environment=환경|experience=경험|festival=축제|future=미래|habit=습관|health=건강|history=역사|information=정보|language=언어|nature=자연|problem=문제|science=과학|subject=과목, 주제|trip=여행'],
    ['형용사·부사', 'careful=조심스러운|different=다른|difficult=어려운|easy=쉬운|famous=유명한|favorite=가장 좋아하는|friendly=친절한, 다정한|healthy=건강한|important=중요한|popular=인기 있는|special=특별한|useful=유용한|always=항상|usually=보통, 대개|sometimes=가끔, 때때로'],
  ],
  middle3: [
    ['동사', 'achieve=성취하다, 달성하다|allow=허락하다|avoid=피하다|consider=고려하다|create=창조하다, 만들다|depend=의존하다|develop=발달시키다, 개발하다|encourage=격려하다|express=표현하다|improve=향상시키다|include=포함하다|prevent=막다, 예방하다|realize=깨닫다|recycle=재활용하다|suggest=제안하다'],
    ['명사', 'ability=능력|advice=조언|community=공동체, 지역 사회|disease=질병|effect=효과, 영향|energy=에너지|opinion=의견|pollution=오염|purpose=목적|resource=자원|situation=상황|society=사회|technology=기술|tradition=전통|volunteer=자원봉사자'],
    ['형용사', 'available=이용 가능한|common=흔한, 공통의|creative=창의적인|curious=호기심 많은|environmental=환경의|global=세계적인|local=지역의|negative=부정적인|positive=긍정적인|possible=가능한|responsible=책임 있는|serious=심각한, 진지한|similar=비슷한|various=다양한|necessary=필요한'],
  ],
  high: [
    ['동사', 'acquire=습득하다, 얻다|adapt=적응하다|analyze=분석하다|assume=가정하다|contribute=기여하다|decline=감소하다, 거절하다|determine=결정하다|emphasize=강조하다|establish=설립하다, 확립하다|evaluate=평가하다|identify=확인하다, 식별하다|indicate=나타내다|maintain=유지하다|perceive=인식하다|reflect=반영하다, 반사하다'],
    ['명사', 'attitude=태도|behavior=행동|consequence=결과|evidence=증거|factor=요인|individual=개인|perspective=관점|phenomenon=현상|principle=원리, 원칙|research=연구|strategy=전략|structure=구조|survival=생존|tendency=경향|variety=다양성'],
    ['형용사·부사', 'accurate=정확한|adequate=적절한, 충분한|ancient=고대의|apparent=명백한|complex=복잡한|essential=필수적인|efficient=효율적인|independent=독립적인|obvious=분명한|potential=잠재적인|significant=중요한, 상당한|specific=구체적인|eventually=결국|rarely=드물게|therefore=그러므로'],
  ],
  suneung: [
    ['동사', 'alleviate=완화하다|attribute=(~의 탓으로) 돌리다|compensate=보상하다|constrain=제약하다|deprive=빼앗다|diminish=줄어들다, 줄이다|enhance=향상시키다|facilitate=촉진하다|inhibit=억제하다|manipulate=조작하다|neglect=소홀히 하다|overlook=간과하다|pursue=추구하다|retain=유지하다, 보유하다|undermine=약화시키다'],
    ['명사', 'allocation=할당|bias=편견|cognition=인지|discrepancy=불일치|equilibrium=평형|hypothesis=가설|implication=함축, 영향|incentive=동기, 장려책|intuition=직관|mechanism=메커니즘, 작용 원리|norm=규범|paradox=역설|premise=전제|scarcity=부족, 희소성|threshold=문턱, 한계점'],
    ['형용사·부사', 'abstract=추상적인|arbitrary=임의적인|coherent=일관성 있는|contemporary=현대의, 동시대의|inevitable=불가피한|inherent=고유한, 내재된|intrinsic=본질적인|legitimate=정당한|profound=깊은, 심오한|redundant=불필요한, 중복의|subtle=미묘한|superficial=피상적인|vulnerable=취약한|consequently=결과적으로|nevertheless=그럼에도 불구하고'],
  ],
  toeic: [
    ['업무·회사', 'agenda=안건|colleague=동료|deadline=마감 기한|department=부서|employee=직원|executive=임원|invoice=송장, 청구서|merger=합병|payroll=급여 대상자 명단|personnel=인사부, 직원들|proposal=제안, 제안서|quarter=분기|revenue=수익|supervisor=상사, 감독자|warehouse=창고'],
    ['필수 동사', 'accommodate=수용하다|allocate=할당하다|approve=승인하다|attend=참석하다|comply=준수하다|confirm=확인하다|implement=시행하다|inquire=문의하다|postpone=연기하다|purchase=구매하다|recruit=채용하다|reimburse=환급하다|renovate=보수하다|submit=제출하다|launch=출시하다'],
    ['형용사·부사', 'affordable=가격이 적당한|complimentary=무료의|confidential=기밀의|eligible=자격이 있는|mandatory=의무적인|preliminary=예비의|punctual=시간을 지키는|temporary=임시의|upcoming=다가오는|vacant=비어 있는|accordingly=그에 따라|approximately=대략|immediately=즉시|previously=이전에|promptly=신속하게'],
  ],
  conversation: [
    ['일상 표현', "How's it going?=잘 지내?|Long time no see.=오랜만이야|What do you do?=무슨 일 하세요?|Nice to meet you.=만나서 반가워요|Could you say that again?=다시 말해 줄래요?|I'm just looking.=그냥 둘러보는 중이에요|Can I get the check?=계산서 주시겠어요?|No worries.=괜찮아요, 걱정 마요|That makes sense.=이해돼요, 그렇군요|I'm on my way.=가는 중이에요|Take your time.=천천히 하세요|It's up to you.=당신에게 달렸어요|Let me think about it.=생각해 볼게요|Sounds good.=좋아요|I didn't catch that.=잘 못 들었어요"],
    ['생활 동사구', 'book=예약하다|cancel=취소하다|check in=체크인하다|figure out=알아내다|get along=사이좋게 지내다|hang out=어울려 놀다|look for=찾다|pick up=데리러 가다, 집어 들다|run out of=~이 다 떨어지다|set up=설치하다, 마련하다|show up=나타나다|sign up=등록하다|take off=이륙하다, 벗다|try on=입어 보다|turn down=거절하다, 소리를 줄이다'],
    ['감정·상태', 'awesome=굉장한|awkward=어색한|annoyed=짜증 난|confused=혼란스러운|embarrassed=당황한|excited=신난|exhausted=몹시 지친|grateful=감사하는|nervous=긴장한|relieved=안도한|satisfied=만족한|scared=무서워하는|stressed=스트레스받은|upset=속상한|worried=걱정하는'],
  ],
};

// → 3 set bodies ready for Test.create (author/visibility added by the caller).
export const SAMPLE_DESC = '가입 설문에 맞춰 넣어 드린 샘플 세트예요. 자유롭게 고치거나 지워도 돼요.';
// 26(user request): sample sets are not the user's own work → sample: true keeps them out of set achievements,
// quests and stats, and they stay private (server/learn.js).
export function sampleSets({ tier, label }) {
  return (DECKS[tier] || []).map(([sub, words], i) => ({
    title: `${label} 필수 단어 ${'①②③'[i]} ${sub}`,
    description: SAMPLE_DESC, sample: true,
    kind: 'vocab', tags: ['샘플', label],
    items: words.split('|').map(pair => { const [term, meaning] = pair.split('='); return { term, meaning, example: '', exampleKo: '' }; }),
  }));
}
export const SAMPLE_TIERS = Object.keys(DECKS);
