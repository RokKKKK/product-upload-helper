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
