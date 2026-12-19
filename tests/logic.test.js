import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { judge, profit, recommendPrice, parseAnswer, buildPrompt, mergeLevel } from '../web/logic.js';

const rules = yaml.load(readFileSync(new URL('../web/rules.yaml', import.meta.url), 'utf8'));
const settings = JSON.parse(readFileSync(new URL('../web/settings.json', import.meta.url), 'utf8'));
const allNo = Object.fromEntries(rules.questions.map(q => [q.id, 'no']));

test('규칙 파일: 모든 규칙에 단계·이유·출처가 있고 green은 없다', () => {
  for (const r of rules.rules) {
    assert.ok(['red', 'yellow'].includes(r.level), r.id);
    assert.ok(r.reason && r.source, r.id);
    if (r.question) assert.ok(rules.questions.some(q => q.id === r.question), `${r.id}의 질문이 없음`);
  }
});

// 샘플 상품 10개
const samples = [
  ['접이식 실리콘 도시락통 3칸', '材质：食品级硅胶', {}, 'yellow'],
  ['블루투스 무선 이어폰', '蓝牙5.3 充电仓', {}, 'yellow'],
  ['고양이 모양 메모지 100매', '', {}, 'green'],
  ['나이키 스타일 운동화', '', {}, 'red'],
  ['美瞳 컬러 1day', '', {}, 'red'],
  ['아기 치발기', '婴儿', {}, 'yellow'],
  ['보조배터리 20000mAh', '', {}, 'red'],
  ['면 100% 수건 5장', '', {}, 'green'],
  ['캠핑 랜턴', '', { electric: 'yes', battery: 'yes' }, 'yellow'],
  ['가죽 카드지갑', '', { brand: 'unknown' }, 'yellow'],
];
for (const [name, memo, ans, want] of samples) {
  test(`판정: ${name} → ${want}`, () => {
    assert.equal(judge(rules, { name, memo }, { ...allNo, ...ans }).level, want);
  });
}

test('판정: 질문에 다 답하지 않으면 판매 가능이 아니다', () => {
  assert.equal(judge(rules, { name: '면 수건' }, {}).level, 'yellow');
});

test('판정: 더 엄격한 쪽을 따른다', () => {
  assert.equal(mergeLevel('green', 'yellow'), 'yellow');
  assert.equal(mergeLevel('red', 'green'), 'red');
  assert.equal(mergeLevel('yellow', null), 'yellow');
});

test('마진: 추천 판매가로 계산하면 원하는 마진 이상이 남는다', () => {
  const p = { priceCny: '39.9', chinaShipCny: '' };
  const price = recommendPrice(settings, p, settings.naverFeeRate, 25);
  const r = profit(settings, p, price, settings.naverFeeRate);
  assert.ok(r.rate >= 25 && r.rate < 26, `마진 ${r.rate}`);
  // 39.9위안×195 + 6000 + 500 = 14,280.5 → 수수료 5.5%, 마진 25%
  assert.equal(Math.round(r.goods), 7781);
  assert.equal(r.duty, 0);
});

test('마진: 면세 기준을 넘으면 관세·부가세가 붙는다', () => {
  const r = profit(settings, { priceCny: '1500' }, 500000, 5.5);
  assert.ok(r.overDutyFree && r.duty > 0 && r.vat > 0);
});

test('ChatGPT 답 읽기', () => {
  const g = parseAnswer('**[판정]** 확인 필요\n[이유] 식품용 기구 검사가 필요해요.\n[상품명] 접이식 실리콘 도시락통 3칸 전자레인지 가능\n[태그] 도시락통, 실리콘도시락, #접이식');
  assert.equal(g.level, 'yellow');
  assert.equal(g.title, '접이식 실리콘 도시락통 3칸 전자레인지 가능');
  assert.deepEqual(g.tags, ['도시락통', '실리콘도시락', '접이식']);
  assert.equal(parseAnswer('상품명: 수건 5장\n판정: 판매 가능').level, 'green');
  assert.equal(parseAnswer('잘 모르겠어요').ok, false);
});

test('ChatGPT 질문에는 답변 형식이 들어 있다', () => {
  const v = judge(rules, { name: '수건' }, allNo);
  const t = buildPrompt({ name: '수건', priceCny: 10 }, v, [{ label: '네이버', price: 10000, left: 2000 }]);
  assert.match(t, /\[상품명\]/);
  assert.match(t, /네이버: 판매가 10,000원/);
});

test('ChatGPT 답에서 상세페이지 문구를 읽음', async () => {
  const { parseAnswer, detailBlocks } = await import('../web/logic.js');
  const a = parseAnswer(`[판정] 확인 필요\n[이유] 식품 접촉\n[상품명] 접이식 도시락통\n[태그] 도시락, 캠핑\n[한줄소개] 접어서 넣는 도시락통\n[특징1] 접이식 - 납작하게 접혀요\n[특징2] 실리콘 - 말랑해요\n[특징3] 밀폐 - 국물이 안 새요\n[사양] 소재: 실리콘 / 크기: 20cm\n[주의] 전자레인지 뚜껑 열고`);
  assert.equal(a.detail.intro, '접어서 넣는 도시락통');
  assert.equal(a.detail.features.length, 3);
  assert.deepEqual(a.detail.features[0], { title: '접이식', text: '납작하게 접혀요' });
  assert.deepEqual(a.detail.specs[0], { k: '소재', v: '실리콘' });
  const blocks = detailBlocks({ ...a.detail, title: a.title }, ['p1', 'p2']);
  assert.equal(blocks[0].type, 'head');
  assert.ok(blocks.some(b => b.type === 'specs'));
  assert.ok(!JSON.stringify(blocks).includes('반품'));
});

test('네이버 엑셀: 양식 칸 93개, 필수 칸 채움, 판매가 10원 단위', async () => {
  const m = await import('../web/naver-excel.js');
  assert.equal(m.NAVER_COLUMNS.length, 93);
  const cfg = { naverOriginCode: '0200037', naverImporter: '내가게', naverStock: 99, naverCourier: 'CJGLS', naverReturnFee: 20000, naverExchangeFee: 40000, naverAsPhone: '010-0000-0000', naverAsInfo: '톡톡 문의' };
  assert.deepEqual(m.checkNaverSettings(cfg), []);
  assert.ok(m.checkNaverSettings({}).length >= 3);
  const it = { id: '1734', title: '접이식 "실리콘" 도시락통*', naverPrice: 16384, naverCat: '50003307', level: 'yellow', detail: { intro: '<b>소개</b>', features: [], specs: [] } };
  assert.deepEqual(m.checkNaverItem(it, 2), []);
  assert.ok(m.checkNaverItem({ ...it, naverCat: '' }, 0).length === 2);
  const row = m.naverRow(it, cfg, 2);
  const col = k => row[m.NAVER_COLUMNS.indexOf(k)];
  assert.equal(col('상품명'), '접이식 실리콘 도시락통');
  assert.equal(col('판매가'), 16390);
  assert.equal(col('대표이미지'), 'GH1734_1.jpg');
  assert.equal(col('추가이미지'), 'GH1734_2.jpg');
  assert.equal(col('배송방법'), '택배\u201a 소포\u201a 등기');
  assert.ok(col('상세설명').includes('&lt;b&gt;'));
  assert.ok(!col('상세설명').includes('<a '));
  assert.equal(m.naverRow(it, { ...cfg, naverShipTemplate: '123' }, 1)[m.NAVER_COLUMNS.indexOf('배송방법')], '');
  assert.equal(m.checkNaverItem({ ...it, level: 'red' }, 1).length, 1);
});

test('엑셀 파일(zip) 구조', async () => {
  const { xlsx, colName } = await import('../web/xlsx.js');
  assert.equal(colName(0), 'A'); assert.equal(colName(25), 'Z'); assert.equal(colName(26), 'AA'); assert.equal(colName(92), 'CO');
  const b = xlsx([['a', 1], ['한글\n줄', '']]);
  assert.equal(b[0], 0x50); assert.equal(b[1], 0x4b);
});

test('ChatGPT 새 창 주소와 사진 다듬기 문장', async () => {
  const { chatgptLink, buildImagePrompt } = await import('../web/logic.js');
  assert.ok(chatgptLink('안녕').startsWith('https://chatgpt.com/?q='));
  assert.equal(chatgptLink('가'.repeat(5000)), 'https://chatgpt.com/');
  const p = buildImagePrompt('도시락통');
  assert.ok(p.includes('절대 바꾸거나') && p.includes('로고'));
});

test('주문 기록: 단계 이동, 기간, 합계, 개인정보 칸 없음', async () => {
  const m = await import('../web/orders.js');
  const now = new Date(2026, 11, 19, 15).getTime();
  const item = { id: 'a', title: '도시락통', naverLeft: 4200, coupangLeft: 2900, link: 'https://item.taobao.com/item.htm?id=1' };
  const o = m.makeOrder({ item, plat: 'coupang', no: ' 123 ', qty: '2', price: 17000, memo: '파랑' }, now);
  assert.equal(o.status, 'paid'); assert.equal(o.left, 2900); assert.equal(o.qty, 2); assert.equal(o.no, '123');
  assert.ok(!('name' in o) && !('phone' in o) && !('customs' in o));
  assert.equal(m.nextStatus('paid'), 'bought'); assert.equal(m.nextStatus('done'), null); assert.equal(m.nextStatus('cancel'), null);
  const old = { ...o, id: 'x', ts: now - 10 * 86400000 };
  const cancel = { ...o, id: 'y', status: 'cancel' };
  assert.equal(m.inPeriod(old, 7, now), false); assert.equal(m.inPeriod(old, null, now), true); assert.equal(m.inPeriod(o, 0, now), true);
  const st = m.orderStats([o, old, cancel], 7, now);
  assert.equal(st.count, 2); assert.equal(st.by.paid, 1); assert.equal(st.by.cancel, 1);
  assert.equal(st.profit, 5800); assert.equal(st.sales, 34000);
});

test('주문 엑셀 가져오기: 칸 찾기, 상태, 중복, 개인정보 버림', async () => {
  const { readTable, sniff } = await import('../web/xlsx-read.js');
  const { parseOrderTable } = await import('../web/orders.js');
  const { readFileSync } = await import('node:fs');
  const buf = readFileSync(new URL('./fixtures/orders-naver.xlsx', import.meta.url));
  assert.equal(sniff(buf), 'xlsx');
  const rows = await readTable(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const items = [{ id: 'a', title: '접이식 실리콘 도시락통 3칸 전자레인지 가능', naverLeft: 4200 }, { id: 'b', title: '캠핑용 LED 랜턴 충전식', naverLeft: 6100 }];
  const existing = [{ plat: 'naver', no: '2026121700003' }];
  const r = parseOrderTable(rows, items, existing);
  assert.equal(r.ok, true); assert.equal(r.plat, 'naver'); assert.equal(r.found.length, 3);
  const [a, b, c] = r.found;
  assert.equal(a.no, '2026121900001'); assert.equal(a.qty, 2); assert.equal(a.price, 16390); assert.equal(a.itemId, 'a'); assert.equal(a.left, 4200);
  assert.equal(a.memo, '옵션: 색상: 파랑'); assert.equal(new Date(a.ts).getDate(), 19);
  assert.equal(b.status, 'shipping'); assert.equal(b.matched, false); assert.equal(b.price, 9900);
  assert.equal(c.status, 'cancel'); assert.equal(c.dup, true);
  const all = JSON.stringify(r.found);
  assert.ok(!all.includes('홍길동') && !all.includes('010-1111') && !all.includes('P123'));
  assert.equal(sniff(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])), 'locked');
  const csv = new TextEncoder().encode('주문번호,상품명,수량,결제금액\n"A1","캠핑용 LED 랜턴 충전식",1,"21,000"\n');
  const r2 = parseOrderTable(await readTable(csv.buffer), items, [], 'coupang');
  assert.equal(r2.found[0].price, 21000); assert.equal(r2.found[0].plat, 'coupang'); assert.equal(r2.found[0].left, 0);
});
