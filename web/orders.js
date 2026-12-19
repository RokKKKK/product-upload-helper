// 주문 기록 (화면과 무관한 순수 함수 → 테스트 대상)
// 주문은 아직 자동으로 들어오지 않음(네이버 커머스API·쿠팡 Wing 키와 서버 필요).
// 어머니가 판매처 앱 알림을 보고 여기에 적어 두고, 단계별로 진행 상황을 표시함.
// 구매자 이름·전화번호·개인통관고유부호 같은 개인정보는 저장하지 않음(판매자센터에서 확인).

export const ORDER_STEPS = [
  { key: 'paid', label: '새 주문', next: '타오바오에 주문했어요' },
  { key: 'bought', label: '타오바오 주문함', next: '배송 시작했어요' },
  { key: 'shipping', label: '배송중', next: '배송 끝났어요' },
  { key: 'done', label: '배송완료', next: '' },
];
export const ORDER_CANCEL = { key: 'cancel', label: '취소·반품' };
export const ORDER_LABEL = Object.fromEntries([...ORDER_STEPS, ORDER_CANCEL].map(s => [s.key, s.label]));

export function nextStatus(status) {
  const i = ORDER_STEPS.findIndex(s => s.key === status);
  return i >= 0 && i < ORDER_STEPS.length - 1 ? ORDER_STEPS[i + 1].key : null;
}
export const nextLabel = status => ORDER_STEPS.find(s => s.key === status)?.next || '';

const DAY = 86400000;
/** 기간 안의 주문인지: days 0 = 오늘, null = 전체 */
export function inPeriod(o, days, now = Date.now()) {
  if (days === null || days === undefined) return true;
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  return o.ts >= start.getTime() - days * DAY;
}

/** 상태별 개수와 예상 이익 합계 (취소 제외) */
export function orderStats(orders, days = null, now = Date.now()) {
  const list = orders.filter(o => inPeriod(o, days, now));
  const by = Object.fromEntries([...ORDER_STEPS, ORDER_CANCEL].map(s => [s.key, 0]));
  let profit = 0; let sales = 0;
  for (const o of list) {
    by[o.status] = (by[o.status] || 0) + 1;
    if (o.status !== 'cancel') { profit += (Number(o.left) || 0) * (Number(o.qty) || 1); sales += (Number(o.price) || 0) * (Number(o.qty) || 1); }
  }
  return { count: list.length, by, profit: Math.round(profit), sales: Math.round(sales) };
}

/** 새 주문 기록 (개인정보 칸은 일부러 없음) */
export function makeOrder({ item, plat, no, qty, price, memo }, now = Date.now()) {
  const q = Math.max(1, Math.round(Number(qty) || 1));
  const left = item ? Number(item[plat === 'coupang' ? 'coupangLeft' : 'naverLeft']) || 0 : 0;
  return {
    id: `o${now}`, ts: now, itemId: item?.id || '', title: item?.title || '', link: item?.link || '',
    plat: plat === 'coupang' ? 'coupang' : 'naver', no: String(no || '').trim().slice(0, 40), qty: q,
    price: Math.round(Number(price) || 0), left, status: 'paid', track: '', memo: String(memo || '').slice(0, 200),
  };
}

// ── 판매자센터 주문 엑셀 가져오기 ──
// 실제 주문 엑셀 견본 없이 만든 첫 판: 제목 줄의 이름으로 칸을 찾음. 견본을 받으면 이름 목록을 맞춰 고침.
// 필요한 칸(주문번호·상품명·옵션·수량·가격·날짜·상태)만 읽고, 구매자 이름·주소·전화·통관번호 칸은 읽지 않음.
const COLS = {
  no: ['상품주문번호', '주문번호', '묶음배송번호'],
  title: ['상품명', '노출상품명(옵션명)', '노출상품명', '등록상품명', '상품 명'],
  option: ['옵션정보', '등록옵션명', '옵션명', '옵션'],
  qty: ['수량', '구매수(수량)', '구매수', '주문수량'],
  unit: ['상품가격', '판매단가', '판매가', '옵션가격포함 판매가'],
  total: ['최종 상품별 총 주문금액', '상품별 총 주문금액', '결제액', '결제금액', '총 주문금액', '주문금액'],
  date: ['주문일시', '결제일', '결제일시', '주문일'],
  status: ['주문상태', '상태', '주문 상태'],
};
const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
function findCols(head) {
  const h = head.map(norm); const out = {};
  for (const [k, names] of Object.entries(COLS)) {
    for (const n of names) { const i = h.indexOf(norm(n)); if (i >= 0) { out[k] = i; break; } }
    if (out[k] === undefined) for (const n of names) { const i = h.findIndex(x => x.includes(norm(n))); if (i >= 0 && !Object.values(out).includes(i)) { out[k] = i; break; } }
  }
  return out;
}
/** 판매처 알아보기: 네이버는 "상품주문번호", 쿠팡은 "노출상품명"·"구매수" 같은 이름이 있음(견본으로 확인 필요) */
export function guessPlat(head) {
  const h = head.map(norm).join('|');
  if (h.includes('상품주문번호') || h.includes('스마트스토어')) return 'naver';
  if (h.includes('노출상품명') || h.includes('구매수') || h.includes('등록상품명')) return 'coupang';
  return '';
}
export function mapStatus(s) {
  const t = String(s || '');
  if (/취소|반품|환불|교환/.test(t)) return 'cancel';
  if (/배송완료|구매확정|수취/.test(t)) return 'done';
  if (/배송중|배송 중|발송완료|출고완료/.test(t)) return 'shipping';
  return 'paid';
}
const num = v => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
function toTs(v, fallback) {
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v))) { // 엑셀 날짜 숫자
    const n = Number(v); if (n > 30000 && n < 80000) return Math.round((n - 25569) * 86400000 + new Date().getTimezoneOffset() * 60000);
  }
  const m = String(v || '').match(/(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})(?:\D+(\d{1,2}):(\d{2}))?/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0)).getTime() : fallback;
}
/** 상품명이 가장 비슷한 저장 상품 (낱말 겹침 50% 이상일 때만) */
export function matchItem(title, items) {
  const words = t => new Set(String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 2));
  const a = words(title); if (!a.size) return null;
  let best = null; let score = 0;
  for (const it of items) {
    const b = words(it.title); if (!b.size) continue;
    let hit = 0; for (const w of b) if (a.has(w) || [...a].some(x => x.includes(w) || w.includes(x))) hit++;
    const s = hit / b.size;
    if (s > score) { score = s; best = it; }
  }
  return score >= 0.5 ? best : null;
}

/**
 * 표 → 가져올 주문 목록.
 * 돌려줌: { ok, plat, found: [{...주문, dup, matched}], missing: [못 찾은 칸 이름] }
 */
export function parseOrderTable(rows, items = [], existing = [], platHint = '', now = Date.now()) {
  const hi = rows.slice(0, 15).findIndex(r => { const h = r.map(norm); return h.some(x => x.includes('주문번호')) && h.some(x => x.includes('상품명')); });
  if (hi < 0) return { ok: false, plat: '', found: [], missing: ['주문번호', '상품명'] };
  const head = rows[hi]; const c = findCols(head);
  const plat = platHint || guessPlat(head) || 'naver';
  const missing = [['no', '주문번호'], ['title', '상품명'], ['qty', '수량']].filter(([k]) => c[k] === undefined).map(([, t]) => t);
  const seen = new Set(existing.map(o => `${o.plat}:${o.no}`));
  const found = [];
  rows.slice(hi + 1).forEach((r, i) => {
    const no = String(r[c.no] ?? '').trim(); const t = String(r[c.title] ?? '').trim();
    if (!no || !t) return;
    const qty = Math.max(1, Math.round(num(r[c.qty]) || 1));
    const price = c.unit !== undefined && num(r[c.unit]) ? num(r[c.unit]) : c.total !== undefined ? Math.round(num(r[c.total]) / qty) : 0;
    const item = matchItem(t, items);
    const opt = c.option !== undefined ? String(r[c.option] ?? '').trim() : '';
    const o = {
      ...makeOrder({ item, plat, no, qty, price, memo: opt ? `옵션: ${opt}` : '' }, now + i),
      ts: c.date !== undefined ? toTs(r[c.date], now) : now,
      status: c.status !== undefined ? mapStatus(r[c.status]) : 'paid',
      title: item?.title || t.slice(0, 100), source: t.slice(0, 100),
    };
    o.dup = seen.has(`${plat}:${no}`); seen.add(`${plat}:${no}`);
    o.matched = !!item;
    found.push(o);
  });
  return { ok: missing.length === 0, plat, found, missing };
}
