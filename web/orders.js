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
