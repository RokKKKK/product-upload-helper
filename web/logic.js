// 화면과 상관없는 계산만 모아 둔 파일 (브라우저와 테스트에서 함께 씀)

// ── 신호등 판정 ─────────────────────────────────────────
export const LEVELS = { green: 0, yellow: 1, red: 2 };
export const LEVEL_TEXT = { green: '판매 가능', yellow: '확인 필요', red: '판매 불가' };
const stricter = (a, b) => (LEVELS[a] >= LEVELS[b] ? a : b);

// product: { name, memo }, answers: { [questionId]: 'yes' | 'no' | 'unknown' }
export function judge(rules, product, answers = {}) {
  const text = `${product.name || ''}\n${product.memo || ''}`.toUpperCase();
  const hits = [];
  for (const r of rules.rules || []) {
    const word = (r.keywords || []).find(k => text.includes(String(k).toUpperCase()));
    const ans = r.question ? answers[r.question] : undefined;
    let level = null;
    let why = '';
    if (word) { level = r.level; why = `상품 정보에 "${word}"라는 말이 있어요`; }
    if (ans === 'yes') { level = r.level; why = why || '질문에 "예"라고 답했어요'; }
    // 모르겠어요 → 최소 확인 필요
    if (ans === 'unknown' && !level) { level = 'yellow'; why = '질문에 "모르겠어요"라고 답했어요'; }
    if (level) hits.push({ id: r.id, name: r.name, level, reason: r.reason, why, source: r.source || '' });
  }
  const unanswered = (rules.questions || []).filter(q => !answers[q.id]);
  let level = hits.reduce((acc, h) => stricter(acc, h.level), 'green');
  // 질문에 다 답하지 않았으면 판매 가능으로 두지 않음
  if (level === 'green' && unanswered.length) level = 'yellow';
  hits.sort((a, b) => LEVELS[b.level] - LEVELS[a.level]);
  const summary = hits[0]?.reason
    || (level === 'green' ? '자동 점검에서 문제를 찾지 못했어요.' : '아직 답하지 않은 질문이 있어요.');
  return { level, hits, summary };
}

export function mergeLevel(a, b) { return b ? stricter(a, b) : a; }

// ── 마진 계산 ─────────────────────────────────────────
// 판매가 − (상품가×환율 + 중국 내 배송비 + 배송대행지·국제 배송비 + 관부가세 + 판매처 수수료 + 포장비)
export function costs(s, p) {
  const goods = num(p.priceCny) * s.cnyKrw;
  const china = num(p.chinaShipCny) * s.cnyKrw;
  const intl = s.intlShippingKrw;
  const goodsUsd = (goods + china) / s.usdKrw;
  let duty = 0;
  let vat = 0;
  // 면세 기준을 넘으면 (상품가+배송비) 기준으로 관세·부가세 — 단순화한 계산, Phase 0에서 확인
  if (goodsUsd > s.dutyFreeUsd) {
    const base = goods + china + intl;
    duty = base * s.dutyRate / 100;
    vat = (base + duty) * s.vatRate / 100;
  }
  const packaging = s.packagingKrw;
  const fixed = goods + china + intl + duty + vat + packaging;
  return { goods, china, intl, duty, vat, packaging, fixed, overDutyFree: goodsUsd > s.dutyFreeUsd };
}

export function profit(s, p, price, feeRate) {
  const c = costs(s, p);
  const fee = price * feeRate / 100;
  const left = price - c.fixed - fee;
  return { ...c, fee, price, left, rate: price > 0 ? (left / price) * 100 : 0 };
}

// 원하는 마진율이 나오는 판매가 (100원 단위 올림)
export function recommendPrice(s, p, feeRate, marginRate) {
  const c = costs(s, p);
  const denom = 1 - feeRate / 100 - marginRate / 100;
  if (denom <= 0) return 0;
  return Math.ceil(c.fixed / denom / 100) * 100;
}

export const won = n => `${Math.round(n).toLocaleString('ko-KR')}원`;
function num(v) { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; }

// ── ChatGPT 질문 만들기 / 답 읽기 ─────────────────────────
export function buildPrompt(product, verdict, margins) {
  const sections = [
    ['나는 중국 타오바오 상품을 한국 네이버 스마트스토어와 쿠팡에 해외 구매대행으로 파는 사람이에요.',
     '아래 상품을 보고, 맨 아래 <답변 형식>을 그대로 지켜서 답해 주세요.'],
    ['<상품 정보>', `- 이름: ${product.name}`,
     product.memo && `- 상세 내용: ${product.memo}`, `- 타오바오 가격: ${product.priceCny}위안`],
    ['<자동 판정 결과>', `- ${LEVEL_TEXT[verdict.level]}: ${verdict.summary}`,
     ...verdict.hits.slice(1, 4).map(h => `- ${LEVEL_TEXT[h.level]}: ${h.reason}`)],
    ['<예상 마진>', ...margins.map(m => `- ${m.label}: 판매가 ${won(m.price)}, ${m.left >= 0 ? `하나 팔면 약 ${won(m.left)} 남음` : `하나 팔면 약 ${won(-m.left)} 손해`}`)],
    ['<부탁>',
     '1. 한국에서 구매대행으로 팔 때 문제될 만한 점(인증, 통관, 상표권, 판매처 정책)을 확인해 주세요.',
     '2. 네이버 상품명 가이드를 지켜 상품명을 만들어 주세요. 같은 말 반복, 관련 없는 검색어 나열, 브랜드 이름은 쓰지 마세요. 50자 안팎으로.',
     '3. 검색 태그 10개를 쉼표로 나눠 주세요.',
     '4. 상세페이지에 쓸 문구를 만들어 주세요. 상세 사진 캡처를 함께 올렸다면 그 내용을 참고하되, 문장은 새로 써 주세요. 효과를 부풀리거나 의학적 효능, 최고·1위 같은 표현은 쓰지 마세요.'],
    ['<답변 형식> 이 모양 그대로, 다른 말은 붙이지 말고',
     '[판정] 판매 가능 / 확인 필요 / 판매 불가 중 하나', '[이유] 한 문장', '[상품명] 상품명', '[태그] 태그1, 태그2, 태그3',
     '[한줄소개] 상품을 소개하는 한 문장', '[특징1] 짧은 제목 - 설명 한 문장', '[특징2] 짧은 제목 - 설명 한 문장', '[특징3] 짧은 제목 - 설명 한 문장',
     '[사양] 소재: ○○ / 크기: ○○ / 구성: ○○', '[주의] 사용할 때 주의할 점 한 문장'],
  ];
  return sections.map(s => s.filter(Boolean).join('\n')).join('\n\n');
}

export function parseAnswer(text) {
  const get = key => {
    // "[상품명] ..." 또는 줄 맨 앞 "상품명: ..." 모양을 모두 읽음
    const m = String(text).match(new RegExp(`(?:\\[${key}\\]|^[\\s*#-]*${key}\\s*[:：])\\s*[:：]?\\s*(.+)`, 'm'));
    return m ? m[1].replace(/\*\*/g, '').trim() : '';
  };
  const v = get('판정');
  const level = /불가/.test(v) ? 'red' : /확인/.test(v) ? 'yellow' : /가능/.test(v) ? 'green' : null;
  const tags = get('태그').split(/[,，#]/).map(t => t.trim()).filter(Boolean).slice(0, 10);
  const feat = n => { const [t, ...d] = get(`특징${n}`).split(/\s+[-–—:]\s+/); return t ? { title: t.trim(), text: d.join(' - ').trim() } : null; };
  const specs = get('사양').split(/\s*\/\s*/).map(x => x.split(/\s*[:：]\s*/)).filter(x => x[0] && x[1]).map(([k, ...v]) => ({ k, v: v.join(':') }));
  const detail = { intro: get('한줄소개'), features: [1, 2, 3].map(feat).filter(Boolean), specs, caution: get('주의') };
  const out = { level, reason: get('이유'), title: get('상품명'), tags, detail };
  out.ok = Boolean(out.title || out.level);
  return out;
}

// ── 상세페이지 ─────────────────────────────────────────
// 기본 배송 안내 문구 (해외 구매대행 표시). 설정에서 바꿀 수 있게 하려면 settings.json으로 옮기면 돼요.
// 기간은 예시예요. 반품·교환 안내는 판매처의 판매자 정보에 따로 적어야 해요(전자상거래법 확인 필요).
export const DEFAULT_SHIPPING = '해외 구매대행 상품이에요. 주문 후 받기까지 보통 7~14일 걸려요. 받으려면 개인통관고유부호가 필요해요.';

// 상세페이지 구성: 위에서 아래로 보여 줄 블록 목록 (사진은 엄마가 올린 사진만 씀)
export function detailBlocks(d, photos = []) {
  const blocks = [];
  const ph = [...photos];
  if (d.title) blocks.push({ type: 'head', title: d.title, text: d.intro || '' });
  if (ph.length) blocks.push({ type: 'photo', src: ph.shift() });
  (d.features || []).filter(f => f && (f.title || f.text)).forEach((f, i) => {
    blocks.push({ type: 'feature', no: i + 1, title: f.title, text: f.text });
    if (ph.length) blocks.push({ type: 'photo', src: ph.shift() });
  });
  ph.forEach(src => blocks.push({ type: 'photo', src }));
  const specs = (d.specs || []).filter(s => s.k && s.v);
  if (specs.length) blocks.push({ type: 'specs', rows: specs });
  if (d.caution) blocks.push({ type: 'note', title: '사용할 때 알아 두세요', text: d.caution });
  blocks.push({ type: 'note', title: '배송 안내', text: d.shipping || DEFAULT_SHIPPING });
  return blocks;
}

// ChatGPT 사진 다듬기 부탁 문장 (선택 기능). 상품 자체를 바꾸면 실제와 다른 상품을 보여 주게 되므로 배경·밝기만.
export function buildImagePrompt(title) {
  return [
    `첨부한 사진은 제가 파는 상품${title ? ` "${String(title).slice(0, 60)}"` : ''}의 사진이에요.`,
    '쇼핑몰 대표 사진으로 쓸 수 있게 다듬어 주세요.',
    '',
    '<꼭 지킬 것>',
    '- 상품의 모양, 색, 크기, 무늬, 글자, 구성품은 절대 바꾸거나 더하거나 빼지 마세요.',
    '- 바꿔도 되는 것: 배경(깨끗한 흰색 또는 밝은 단색), 밝기, 그림자, 기울기.',
    '- 다른 회사 로고, 상표, 사람 얼굴은 넣지 마세요.',
    '- 정사각형(1:1)으로, 상품이 가운데에 크게 오게 해 주세요.',
    '- 사진 안에 글자를 새로 넣지 마세요.',
  ].join('\n');
}

/** ChatGPT 새 창 주소. 질문이 짧으면 주소에 담아 바로 입력되게, 길면 빈 창(복사해 둔 질문을 붙여 넣음) */
export const CHATGPT_URL = 'https://chatgpt.com/';
export function chatgptLink(prompt, max = 7000) {
  const q = encodeURIComponent(prompt || '');
  return q && q.length <= max ? `${CHATGPT_URL}?q=${q}` : CHATGPT_URL;
}
