import { load as parseYaml } from './vendor/js-yaml.js';
import { judge, mergeLevel, LEVEL_TEXT, profit, recommendPrice, won, buildPrompt, parseAnswer, detailBlocks, DEFAULT_SHIPPING, buildImagePrompt, chatgptLink, CHATGPT_URL } from './logic.js';
import { detailHtml, detailCanvas } from './detail.js';
import { xlsx, zip } from './xlsx.js';
import { photos as photoDb, dataUrlBytes } from './photodb.js';
import { ORDER_STEPS, ORDER_CANCEL, ORDER_LABEL, nextStatus, nextLabel, inPeriod, orderStats, makeOrder, parseOrderTable } from './orders.js';
import { readTable } from './xlsx-read.js';
import { naverRow, naverSheet, checkNaverItem, checkNaverSettings, suggestCategories, cleanCode, price10, photoNames } from './naver-excel.js';

{
  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
  const $side = document.getElementById('side');
  const ICON = { red: '⛔', yellow: '⚠️', green: '✅' };
  const STEPS = ['info', 'questions', 'verdict', 'margin', 'title', 'detail', 'done'];
  const STEP_NAME = { info: '상품 정보', questions: '상품 확인', verdict: '팔아도 되는지 확인', margin: '하나 팔면 얼마 남는지', title: '검색에 잘 나오게', detail: '상세페이지 만들기', done: '저장' };

  // 판매처 (판매자센터 주소는 화면의 "열기" 버튼에만 씀)
  const PLATS = {
    naver: { label: '네이버', full: '네이버 스마트스토어', center: '네이버 판매자센터', url: 'https://sell.smartstore.naver.com/', price: 'naverPrice' },
    coupang: { label: '쿠팡', full: '쿠팡', center: '쿠팡 판매자센터(윙)', url: 'https://wing.coupang.com/', price: 'coupangPrice' },
  };
  const PLAT_ORDER = ['naver', 'coupang'];
  let RULES = { questions: [], rules: [] };
  let DEFAULTS = {};
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  };
  const blank = () => ({
    screen: 'start', prev: null,
    product: { link: '', name: '', priceCny: '', chinaShipCny: '', memo: '', images: [], detailImages: [], photo: '' },
    detail: { intro: '', features: [{}, {}, {}], specsText: '', caution: '', shipping: '' }, photos: [],
    priceChoices: [], imported: false,
    filter: 'all', q: '', xl: null, of: 'paid', op: 7, oq: '', onew: null, answers: {}, confirmed: false, prices: {}, gpt: '', title: '', tags: '', error: '',
  });
  let S = blank();
  let settings = {};
  let items = [];
  let orders = [];
  let oimpRows = [];
  const thumbs = {}; // 상품 번호 → 첫 사진 (보관함에서 읽어 둠)
  let lastScreen = null;

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ── 계산 도우미 ──
  const verdictNow = () => {
    const v = judge(RULES, S.product, S.answers);
    const g = S.gpt ? parseAnswer(S.gpt) : null;
    if (g?.level && mergeLevel(v.level, g.level) !== v.level) {
      return { ...v, level: g.level, summary: `ChatGPT가 더 조심하라고 했어요: ${g.reason || LEVEL_TEXT[g.level]}`, byGpt: true };
    }
    return v;
  };
  const platforms = () => [
    { key: 'naver', label: '네이버', feeRate: settings.naverFeeRate },
    { key: 'coupang', label: '쿠팡', feeRate: settings.coupangFeeRate },
  ].map(p => {
    const price = Number(S.prices[p.key]) || recommendPrice(settings, S.product, p.feeRate, settings.targetMarginRate);
    return { ...p, price, ...profit(settings, S.product, price, p.feeRate) };
  });

  // ── 공통 조각 ──
  const progress = () => {
    const i = STEPS.indexOf(S.screen);
    return `<div class="progress">
      <div class="row"><span class="num">${i + 1} / ${STEPS.length}단계 · ${STEP_NAME[S.screen]}</span>
      <button class="link" data-act="home">처음으로</button></div>
      <div class="bar"><i style="width:${((i + 1) / STEPS.length) * 100}%"></i></div></div>`;
  };
  const badge = (level, sm) => `<span class="badge ${level}${sm ? ' sm' : ''}"><span aria-hidden="true">${ICON[level]}</span>${LEVEL_TEXT[level]}</span>`;
  const NOTE = '<p class="note">자동 판정은 참고용이고, 최종 확인은 직접 해야 해요.</p>';

  // ── 화면들 ──
  const screens = {
    start: () => {
      const n = counts(); const t = today();
      const st3 = orderStats(orders, 2); const month = orderStats(orders.filter(o => new Date(o.ts).getMonth() === new Date().getMonth() && new Date(o.ts).getFullYear() === new Date().getFullYear()));
      const upToday = items.filter(it => PLAT_ORDER.some(k => it[k]?.done && it[k].date === t)).length;
      const ordToday = orderStats(orders, 0).count;
      const doing = STEPS.includes(S.resume) && (S.product.name || S.title);
      return `
      <header class="page-head"><div><h1>대시보드</h1><p class="small">${esc(new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }))}</p></div>
        <button class="btn pri" data-act="new">${ICONS.plus}새 상품 확인하기</button></header>
      ${doing ? `<div class="banner"><span>만들던 상품이 있어요: <strong>${esc(S.title || S.product.name)}</strong></span><button class="btn out sm" data-act="resume">이어서 하기</button></div>` : ''}
      <div class="dash-grid">
        <section class="card"><h2>오늘</h2>
          <div class="stats">
            ${stat(items.filter(it => it.date === t).length, '저장한 상품', 'go', 'list')}
            ${stat(upToday, '올린 상품', 'list-filter', '', 'data-f="naver"')}
            ${stat(ordToday, '들어온 주문', 'orders-filter', '', 'data-f="paid"')}
          </div></section>
        <section class="card"><div class="head-row"><h2>주문 <span class="small">최근 3일</span></h2><button class="link" data-act="go" data-to="orders">주문관리 ›</button></div>
          <div class="stats">${ORDER_STEPS.map(s2 => stat(st3.by[s2.key], s2.label, 'orders-filter', '', `data-f="${s2.key}"`, s2.key === 'paid' && st3.by.paid)).join('')}</div></section>
      </div>
      <div class="dash-grid">
        <section class="card"><h2>상품</h2>
          <div class="stats">
            ${stat(n.todo, '올릴 것 남음', 'list-filter', '', 'data-f="todo"')}
            ${stat(n.naver, '네이버에 올림', 'list-filter', '', 'data-f="naver"')}
            ${stat(n.coupang, '쿠팡에 올림', 'list-filter', '', 'data-f="coupang"')}
          </div></section>
        <section class="card"><h2>이번 달</h2>
          <div class="stats">
            ${stat(month.count - month.by.cancel, '주문', 'go', 'orders')}
            <div class="stat"><span class="num big-num">${won(month.sales)}</span><span>판매 금액</span></div>
            <div class="stat"><span class="num big-num">${won(month.profit)}</span><span>예상 이익</span></div>
          </div></section>
      </div>
      <section class="card"><div class="head-row"><h2>최근 저장한 상품</h2>${items.length ? `<button class="link" data-act="list-filter" data-f="all">전체 보기 (${items.length}) ›</button>` : ''}</div>
        ${items.length ? `<div class="pgrid">${items.slice(0, 4).map(itemCard).join('')}</div>` : '<p class="empty">아직 저장한 상품이 없어요. "새 상품 확인하기"부터 눌러 주세요.</p>'}
      </section>
      <p class="small">주문은 아직 자동으로 들어오지 않아요. 네이버·쿠팡 앱에서 주문 알림을 받으면 주문관리에 적어 주세요.</p>`;
    },

    info: () => `${progress()}
      <h1>상품 정보를 넣어 주세요</h1>
      ${S.imported
        ? '<p class="note">타오바오에서 가져왔어요. 이름과 가격이 맞는지 한 번 봐 주세요.</p>'
        : '<p class="lead">타오바오 화면에서 "상품 담기" 버튼을 누르면 자동으로 채워져요. 지금은 직접 옮겨 적어도 돼요.</p>'}
      <div class="card">
        ${picture() ? `<img class="thumb" src="${esc(picture())}" alt="상품 사진" referrerpolicy="no-referrer">` : ''}
        <label class="field">상품 이름
          <input id="f-name" type="text" data-bind="product.name" value="${esc(S.product.name)}" placeholder="예) 접이식 실리콘 도시락통 3칸">
          <span class="small">중국어 그대로 붙여 넣어도 괜찮아요.</span></label>
        <label class="field">타오바오 가격
          <span class="unit"><input id="f-price" type="text" inputmode="decimal" data-bind="product.priceCny" value="${esc(S.product.priceCny)}" placeholder="예) 39.9"><span>위안</span></span>
          ${S.priceChoices.length > 1 ? `<span class="small">가져온 가격이 여러 개예요. 맞는 가격을 눌러 주세요.</span>
          <span class="chips">${S.priceChoices.map(n => `<button class="chip" data-act="pick-price" data-v="${esc(n)}" aria-pressed="${String(n) === String(S.product.priceCny)}">${esc(n)}위안</button>`).join('')}</span>` : ''}</label>
        <label class="field">중국 안에서 드는 배송비 <span class="small">무료면 비워 두세요.</span>
          <span class="unit"><input id="f-ship" type="text" inputmode="decimal" data-bind="product.chinaShipCny" value="${esc(S.product.chinaShipCny)}" placeholder="예) 0"><span>위안</span></span></label>
        <label class="field">상세 내용 <span class="small">재료, 크기, 기능 등을 복사해 붙여 넣어 주세요. (선택)</span>
          <textarea id="f-memo" data-bind="product.memo" placeholder="예) 材质：食品级硅胶 / 尺寸：20×15cm">${esc(S.product.memo)}</textarea></label>
        <label class="field">타오바오 상품 주소 <span class="small">(선택)</span>
          <input id="f-link" type="url" data-bind="product.link" value="${esc(S.product.link)}" placeholder="예) https://item.taobao.com/item.htm?id=…"></label>
        <label class="field">상품 사진 <span class="small">자동으로 못 가져왔을 때 캡처나 사진을 올려 주세요. (선택)</span>
          <span class="btn out file-btn">${S.product.photo ? '다른 사진으로 바꾸기' : '사진 고르기'}<input id="f-photo" type="file" accept="image/*" data-photo="1"></span></label>
      </div>
      ${S.error ? `<p class="err" role="alert">${esc(S.error)}</p>` : ''}
      <div class="actions">
        <button class="btn pri" data-act="info-next">다음: 상품 확인</button>
        <button class="btn sec" data-act="home">이전으로</button>
      </div>`,

    questions: () => `${progress()}
      <h1>이 상품에 해당하는 걸 골라 주세요</h1>
      <p class="lead">잘 모르겠으면 "모르겠어요"를 누르세요. 그러면 한 번 더 확인하도록 알려 드려요.</p>
      <div class="card" style="gap:0">
        ${RULES.questions.map(q => `<div class="q" role="group" aria-label="${esc(q.text)}">
          <span class="t">${esc(q.text)}</span><span class="small">${esc(q.hint || '')}</span>
          <div class="seg">${[['yes', '예'], ['no', '아니요'], ['unknown', '모르겠어요']].map(([v, t]) =>
            `<button data-act="answer" data-q="${esc(q.id)}" data-v="${v}" aria-pressed="${S.answers[q.id] === v}">${t}</button>`).join('')}</div>
        </div>`).join('')}
      </div>
      ${S.error ? `<p class="err" role="alert">${esc(S.error)}</p>` : ''}
      <div class="actions">
        <button class="btn pri" data-act="q-next">다음: 팔아도 되는지 보기</button>
        <button class="btn sec" data-act="go" data-to="info">이전으로</button>
      </div>`,

    verdict: () => {
      const v = verdictNow();
      const head = { red: '이 상품은 팔 수 없어요', yellow: '이 상품, 팔기 전에 확인할 게 있어요', green: '이 상품은 팔아도 괜찮아 보여요' }[v.level];
      return `${progress()}
      <h1>${head}</h1>
      <p class="lead">${esc(S.product.name)}</p>
      <div class="card">
        ${badge(v.level)}
        <p>${esc(v.summary)}</p>
        ${v.hits.length > 1 ? `<ul class="hits">${v.hits.slice(1).map(h => `<li>${badge(h.level, true)}<span>${esc(h.reason)}</span></li>`).join('')}</ul>` : ''}
        ${v.hits.length ? `<details><summary>왜 이렇게 나왔나요?</summary><div class="hits">${v.hits.map(h =>
          `<p>· ${esc(h.name)}: ${esc(h.why)}<br><span class="small">근거: ${esc(h.source)}</span></p>`).join('')}</div></details>` : ''}
        ${v.level === 'yellow' ? `<label class="check"><input id="f-confirm" type="checkbox" data-act="confirm" ${S.confirmed ? 'checked' : ''}>위 내용을 확인했어요</label>` : ''}
      </div>
      ${NOTE}
      <div class="actions">
        ${v.level === 'red'
          ? `<button class="btn pri" data-act="new">다른 상품 확인하기</button>`
          : `<button class="btn pri" data-act="go" data-to="margin" ${v.level === 'yellow' && !S.confirmed ? 'disabled' : ''}>다음: 하나 팔면 얼마 남는지</button>`}
        <button class="btn sec" data-act="go" data-to="questions">이전으로</button>
      </div>`;
    },

    margin: () => `${progress()}
      <h1>하나 팔면 얼마 남는지 볼게요</h1>
      <p class="lead">마진 ${settings.targetMarginRate}%가 남도록 판매가를 추천했어요. 판매가를 바꾸면 바로 다시 계산해요.</p>
      <div id="margin-cards">${marginCards()}</div>
      <div class="actions">
        <button class="btn pri" data-act="go" data-to="title">다음: 검색에 잘 나오게</button>
        <button class="btn sec" data-act="go" data-to="verdict">이전으로</button>
      </div>`,

    title: () => {
      const g = S.gpt ? parseAnswer(S.gpt) : null;
      const v = verdictNow();
      return `${progress()}
      <h1>ChatGPT에게 상품명을 받아 올게요</h1>
      <p class="lead">판매에 문제가 없는지도 한 번 더 물어봐요.</p>
      <div class="card">
        <ol class="steps">
          <li><div><strong>아래 버튼을 누르면 ChatGPT가 새 창으로 열려요</strong>
            <span class="small">이 컴퓨터의 크롬에서 ChatGPT에 로그인해 두면 그 계정으로 열리고, 질문이 들어가 있어요. 질문이 안 보이면 입력칸에 붙여 넣기(Ctrl+V)만 하면 돼요.</span>
            <button class="btn out" data-act="ask-gpt">ChatGPT에 물어보기</button>
            <button class="link" style="align-self:flex-start" data-act="copy">질문만 복사하기</button>
            <textarea id="copy-fallback" readonly hidden aria-label="복사할 질문"></textarea></div></li>
          <li><div><strong>ChatGPT가 답할 때까지 기다려요</strong><span class="small">타오바오 상세 사진을 캡처해서 같이 올리면 상세페이지 문구가 더 정확해져요. 답 아래의 복사 버튼을 누르면 답 전체가 복사돼요.</span></div></li>
          <li><div><strong>ChatGPT의 답을 통째로 복사해서 여기에 붙여 넣으세요</strong>
            <textarea id="f-gpt" data-bind="gpt" placeholder="예) [판정] 확인 필요&#10;[이유] …&#10;[상품명] …&#10;[태그] …">${esc(S.gpt)}</textarea>
            <button class="btn out" data-act="read-gpt">붙여 넣은 답 읽기</button></div></li>
        </ol>
      </div>
      ${S.gpt && g && !g.ok ? `<p class="err" role="alert">답을 읽지 못했어요. ChatGPT 답을 처음부터 끝까지 다시 복사해 붙여 주세요.</p>` : ''}
      ${g?.ok ? `<div class="card">
        ${v.byGpt ? `${badge(v.level)}<p>${esc(v.summary)}</p>` : ''}
        <label class="field">상품명 <span class="small">고칠 곳이 있으면 바로 고쳐 주세요.</span>
          <input id="f-title" type="text" data-bind="title" value="${esc(S.title)}"></label>
        <label class="field">검색 태그 <span class="small">쉼표로 나눠져 있어요.</span>
          <textarea id="f-tags" data-bind="tags" style="min-height:96px">${esc(S.tags)}</textarea></label>
        <p class="small">타오바오 판매자의 사진을 허락 없이 쓰면 신고될 수 있어요. 사진은 직접 찍거나 허락받은 것을 써 주세요.</p>
      </div>` : ''}
      <div class="actions">
        ${v.level === 'red'
          ? `<button class="btn pri" data-act="go" data-to="verdict">판정 다시 보기</button>`
          : `<button class="btn pri" data-act="go" data-to="detail">${g?.ok ? '다음: 상세페이지 만들기' : '상품명 없이 다음으로'}</button>`}
        <button class="btn sec" data-act="go" data-to="margin">이전으로</button>
      </div>`;
    },

    detail: () => {
      const d = S.detail; const ref = S.product.detailImages || [];
      return `<div class="wide">${progress()}
      <h1>상세페이지를 만들어요</h1>
      <p class="lead">ChatGPT가 써 준 문구에 내 사진을 붙이면 오른쪽처럼 만들어져요. 다 되면 사진으로 저장해서 판매처에 올려요.</p>
      <div class="two">
        <div class="col">
          ${ref.length ? `<div class="card"><h2>타오바오 상세 사진</h2>
            <p class="warn">판매자의 사진이라 그대로 쓰면 신고될 수 있어요. 내용만 참고해 주세요.</p>
            <div class="refs">${ref.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="참고 사진" referrerpolicy="no-referrer" loading="lazy"></a>`).join('')}</div></div>` : ''}
          <div class="card"><h2>내 사진</h2>
            <span class="small">직접 찍었거나 허락받은 사진만 올려 주세요. 위에서부터 순서대로 들어가요. (최대 8장)</span>
            ${S.photos.length ? `<div class="mine">${S.photos.map((p, i) => `<figure><img src="${p}" alt="내 사진 ${i + 1}"><button class="chip" data-act="photo-del" data-i="${i}">빼기</button></figure>`).join('')}</div>` : ''}
            ${S.photos.length < 8 ? `<label class="btn out file-btn">${S.photos.length ? '사진 더 올리기' : '내 사진 올리기'}<input id="f-photos" type="file" accept="image/*" multiple data-photos="1"></label>` : ''}
          </div>
          <div class="card"><div class="head-row"><h2>ChatGPT로 사진 다듬기</h2><span class="small">하고 싶을 때만</span></div>
            <ol class="steps-list">
              <li>아래 버튼을 누르면 부탁 문장이 복사되고 ChatGPT가 열려요.</li>
              <li>ChatGPT에 <strong>내 상품 사진</strong>을 올리고, 부탁 문장을 붙여 넣어요.</li>
              <li>다듬어진 사진을 저장한 다음, 위의 <strong>사진 더 올리기</strong>로 넣어요.</li>
            </ol>
            <button class="btn out" data-act="img-gpt">ChatGPT로 사진 다듬기</button>
            <span class="small">상품 모양이나 색이 바뀌었으면 쓰지 마세요. 실제와 다르면 반품·신고될 수 있어요. 사진 만들기는 ChatGPT 사용 한도가 빨리 차니 꼭 필요할 때만 써 주세요.</span>
          </div>
          <div class="card"><h2>문구</h2>
            <label class="field">한 줄 소개<input id="d-intro" type="text" data-bind="detail.intro" value="${esc(d.intro)}" placeholder="예) 매일 쓰기 좋은 접이식 도시락통"></label>
            ${[0, 1, 2].map(i => `<div class="field"><span>특징 ${i + 1}</span>
              <input id="d-f${i}t" type="text" data-feat="${i}" data-k="title" value="${esc(d.features[i]?.title)}" placeholder="짧은 제목  예) 접으면 3cm">
              <input id="d-f${i}x" type="text" data-feat="${i}" data-k="text" value="${esc(d.features[i]?.text)}" placeholder="설명 한 문장"></div>`).join('')}
            <label class="field">상품 정보 <span class="small">한 줄에 하나씩, "이름: 내용"으로 적어 주세요.</span>
              <textarea id="d-specs" data-bind="detail.specsText" placeholder="소재: 실리콘&#10;크기: 20×15cm">${esc(d.specsText)}</textarea></label>
            <label class="field">사용할 때 주의할 점<input id="d-caution" type="text" data-bind="detail.caution" value="${esc(d.caution)}" placeholder="예) 처음 쓰기 전에 깨끗이 씻어 주세요"></label>
            <label class="field">배송 안내<textarea id="d-ship" data-bind="detail.shipping" style="min-height:96px">${esc(d.shipping || DEFAULT_SHIPPING)}</textarea></label>
          </div>
        </div>
        <div class="col sticky">
          <div class="card"><div class="head-row"><h2>미리보기</h2><span class="small">실제 크기의 절반 정도예요</span></div>
            <div class="dp-frame" id="dp-preview">${previewHtml()}</div>
            <button class="btn out" data-act="save-image">상세페이지 사진으로 저장</button>
            <span class="small">저장한 사진을 판매처 상품 등록의 "상세설명"에 올리면 돼요.</span>
          </div>
        </div>
      </div>
      <div class="actions narrow">
        <button class="btn pri" data-act="go" data-to="done">다음: 저장하기</button>
        <button class="btn sec" data-act="go" data-to="title">이전으로</button>
      </div></div>`;
    },

    done: () => {
      const v = verdictNow();
      const ps = platforms();
      return `${progress()}
      <h1>이대로 저장할까요?</h1>
      <div class="card">
        <h2>${esc(S.title || S.product.name)}</h2>
        ${badge(v.level)}
        <div class="rows">${ps.map(p => `<span>${p.label} 판매가 ${won(p.price)}</span><span>${leftText(p.left)}</span>`).join('')}</div>
        ${S.tags ? `<p class="small">태그: ${esc(S.tags)}</p>` : ''}
      </div>
      <p class="note">판매처에 자동으로 올라가지는 않아요. 저장하면 네이버와 쿠팡에 올리는 방법을 하나씩 알려 드려요.</p>
      <div class="actions">
        <button class="btn pri" data-act="save">저장하고 판매처에 올리기</button>
        <button class="btn sec" data-act="go" data-to="title">이전으로</button>
      </div>`;
    },

    upload: () => {
      const it = items.find(x => x.id === S.upload?.id);
      if (!it) return '<h1>상품을 찾지 못했어요</h1><div class="actions"><button class="btn pri" data-act="go" data-to="list">목록으로</button></div>';
      const key = S.upload.plat; const P = PLATS[key]; const st = it[key] || {};
      const n = PLAT_ORDER.indexOf(key) + 1; const last = S.upload.single || key === PLAT_ORDER.at(-1);
      const row = (label, value, what) => `<div class="copyrow"><span class="small">${label}</span><strong class="num">${esc(value)}</strong>
        <button class="chip" data-act="copy-val" data-what="${what}">복사</button></div>`;
      return `
      <div class="progress"><div class="row"><span>판매처에 올리기 · ${P.label}${S.upload.single ? '' : ` (${n} / ${PLAT_ORDER.length})`}</span>
        <button class="link" data-act="go" data-to="list">목록으로</button></div></div>
      ${S.upload.justSaved && key === 'naver' ? `<div class="saved-line"><div class="done-mark sm" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M10 21 l7 7 l13 -15"/></svg></div>목록에 저장했어요</div>` : ''}
      <h1>${P.full}에 올려 주세요</h1>
      <p class="lead">아래 내용을 하나씩 복사해서 ${P.center}의 상품 등록 화면에 붙여 넣으면 돼요.</p>
      <div class="card">
        ${row('상품명', it.title, 'title')}
        ${row('판매가', won(it[P.price]), P.price)}
        ${it.tags ? row('검색 태그', it.tags, 'tags') : ''}
        <a class="btn out" href="${P.url}" target="_blank" rel="noopener">${P.center} 열기</a>
        <p class="small">사진은 직접 찍었거나 허락받은 것만 올려 주세요.</p>
      </div>
      <div class="card">
        <label class="check"><input id="f-up-${key}" type="checkbox" data-act="upload-check" ${st.done ? 'checked' : ''}>${P.label}에 올렸어요</label>
        ${st.done ? `<span class="small">${esc(st.date)}에 올렸다고 표시했어요.</span>` : '<span class="small">다 올린 다음에 눌러 주세요. 목록에 표시돼요.</span>'}
      </div>
      <div class="actions">
        ${last ? '<button class="btn pri" data-act="go" data-to="list">다 했어요</button>'
               : `<button class="btn pri" data-act="upload-next">다음: ${PLATS[PLAT_ORDER[n]].label}에 올리기</button>`}
        <button class="btn sec" data-act="go" data-to="list">나중에 올릴게요</button>
      </div>`;
    },

    list: () => {
      const shown = filtered();
      const tabs = [['all', '전체'], ['todo', '올릴 것 남음'], ['naver', '네이버 올림'], ['coupang', '쿠팡 올림']];
      const c = counts();
      const cnt = { all: items.length, todo: c.todo, naver: c.naver, coupang: c.coupang };
      return `
      <header class="page-head"><div><h1>상품관리</h1><p class="small">저장한 상품 ${items.length}개</p></div>
        <div class="head-btns">${items.length ? '<button class="btn out" data-act="excel">네이버 엑셀로 한 번에 올리기</button>' : ''}
        <button class="btn pri" data-act="new">${ICONS.plus}새 상품 확인하기</button></div></header>
      <div class="toolbar">
        <div class="tabs" role="tablist">${tabs.map(([f, t]) => `<button role="tab" aria-selected="${S.filter === f}" data-act="list-filter" data-f="${f}">${t} <span class="num">${cnt[f]}</span></button>`).join('')}</div>
        <input id="f-q" type="search" data-q="1" value="${esc(S.q)}" placeholder="상품 이름으로 찾기" aria-label="상품 이름으로 찾기">
      </div>
      <div id="list-body">${listBody(shown)}</div>`;
    },

    orders: () => {
      const per = [[0, '오늘'], [2, '최근 3일'], [7, '최근 일주일'], [30, '최근 한 달'], [null, '전체']];
      const inP = orders.filter(o => inPeriod(o, S.op));
      const st = orderStats(inP);
      const shown = inP.filter(o => o.status === S.of && (!S.oq || `${o.title} ${o.no}`.toLowerCase().includes(S.oq.toLowerCase())));
      return `
      <header class="page-head"><div><h1>주문관리</h1><p class="small">주문을 적어 두고, 타오바오 주문부터 배송 끝까지 표시해요.</p></div>
        <div class="head-btns"><label class="btn out file-btn">${ICONS.sheet}주문 엑셀 가져오기<input type="file" accept=".xlsx,.csv" data-oimport="1"></label>
        <button class="btn pri" data-act="order-new">${ICONS.plus}주문 적기</button></div></header>
      <div class="banner"><span>주문은 아직 자동으로 들어오지 않아요. 판매자센터에서 받은 <strong>주문 엑셀</strong>을 가져오거나, 하나씩 "주문 적기"를 눌러 주세요.</span>
        <span class="head-btns"><a class="btn out sm" href="https://sell.smartstore.naver.com/" target="_blank" rel="noopener">네이버 주문 보기</a>
        <a class="btn out sm" href="https://wing.coupang.com/" target="_blank" rel="noopener">쿠팡 주문 보기</a></span></div>
      <div class="toolbar">
        <div class="seg" role="group" aria-label="기간">${per.map(([d, t]) => `<button aria-pressed="${S.op === d}" data-act="orders-period" data-d="${d === null ? 'all' : d}">${t}</button>`).join('')}</div>
        <input id="f-oq" type="search" data-oq="1" value="${esc(S.oq)}" placeholder="상품 이름·주문번호로 찾기" aria-label="주문 찾기">
      </div>
      <div class="tabs" role="tablist">${[...ORDER_STEPS, ORDER_CANCEL].map(s2 => `<button role="tab" aria-selected="${S.of === s2.key}" data-act="orders-filter" data-f="${s2.key}">${s2.label} <span class="num">${st.by[s2.key]}</span></button>`).join('')}</div>
      <section class="card" style="gap:0" id="orders-body">${ordersBody(shown)}</section>
      <p class="small num">이 기간 예상 이익 ${won(st.profit)} (취소 제외) · 구매자 이름·전화번호·통관번호는 여기에 적지 않아요. 판매자센터에서 확인해요.</p>`;
    },

    'order-import': () => {
      const m = S.oimp; const fresh = m.found.filter(o => !o.dup);
      const pick = fresh.filter(o => m.sel[o.id]);
      return `
      <div class="progress"><div class="row"><span>주문 엑셀 가져오기</span><button class="link" data-act="go" data-to="orders">주문관리로</button></div></div>
      <h1>주문 ${fresh.length}개를 찾았어요</h1>
      <p class="lead">${esc(m.name)} · ${PLATS[m.plat].label} 주문으로 읽었어요.${m.found.length - fresh.length ? ` 이미 있는 주문 ${m.found.length - fresh.length}개는 건너뛰어요.` : ''}</p>
      <div class="card">
        <div class="field"><span>어느 판매처 주문인가요?</span>
          <div class="seg" role="group" aria-label="판매처">${PLAT_ORDER.map(k => `<button aria-pressed="${m.plat === k}" data-act="oimp-plat" data-plat="${k}">${PLATS[k].label}</button>`).join('')}</div></div>
        <p class="small">구매자 이름·주소·전화번호·통관번호는 읽지 않고 버려요. 주문번호·상품명·옵션·수량·가격·날짜·상태만 가져와요.</p>
      </div>
      <section class="card" style="gap:0">${fresh.length ? fresh.map(o => `<div class="orow">
        <div class="otop"><label class="check" style="min-height:auto"><input type="checkbox" data-oisel="${esc(o.id)}" ${m.sel[o.id] ? 'checked' : ''}><strong>${esc(o.source)}</strong></label>
          <span class="badge sm ${o.status === 'cancel' ? 'red' : o.status === 'done' ? 'green' : 'yellow'}">${ORDER_LABEL[o.status]}</span></div>
        <span class="small num">${esc(new Date(o.ts).toLocaleDateString('ko-KR'))} · 주문번호 ${esc(o.no)} · ${o.qty}개 · ${won(o.price * o.qty)}${o.memo ? ` · ${esc(o.memo)}` : ''}</span>
        <label class="field small-field">내 상품 ${o.matched ? '' : '<span class="small">— 못 찾았어요. 고르면 예상 이익이 계산돼요.</span>'}
          <select data-oiitem="${esc(o.id)}"><option value="">고르지 않음</option>${items.map(x => `<option value="${esc(x.id)}" ${x.id === o.itemId ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
      </div>`).join('') : '<p class="empty">새로 가져올 주문이 없어요. 모두 이미 들어 있어요.</p>'}</section>
      <div class="actions">
        <button class="btn pri" data-act="oimp-save" ${pick.length ? '' : 'disabled'}>주문 ${pick.length}개 가져오기</button>
        <button class="btn sec" data-act="go" data-to="orders">그만두기</button>
      </div>`;
    },

    'order-new': () => {
      const f = S.onew; const it = items.find(x => x.id === f.itemId);
      const price = f.price !== '' ? f.price : it ? Math.round(it[PLATS[f.plat].price]) : '';
      return `
      <div class="progress"><div class="row"><span>주문 적기</span><button class="link" data-act="go" data-to="orders">주문관리로</button></div></div>
      <h1>어떤 상품이 팔렸나요?</h1>
      <div class="card">
        <label class="field">상품
          <select id="o-item" data-of="itemId">${items.length ? '' : '<option value="">저장한 상품이 없어요</option>'}
            ${items.map(x => `<option value="${esc(x.id)}" ${x.id === f.itemId ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
        <div class="field"><span>판매처</span>
          <div class="seg" role="group" aria-label="판매처">${PLAT_ORDER.map(k => `<button aria-pressed="${f.plat === k}" data-act="onew-plat" data-plat="${k}">${PLATS[k].label}</button>`).join('')}</div></div>
        <label class="field">수량<span class="unit"><input id="o-qty" type="number" min="1" data-of="qty" value="${esc(f.qty)}"><span>개</span></span></label>
        <label class="field">판매가 (하나에)<span class="unit"><input id="o-price" type="text" inputmode="numeric" class="num" data-of="price" value="${esc(price)}"><span>원</span></span></label>
        <label class="field">주문번호 <span class="small">있으면 적어 두세요. 나중에 찾기 쉬워요.</span><input id="o-no" type="text" data-of="no" value="${esc(f.no)}"></label>
        <label class="field">메모 <span class="small">색상·옵션 같은 것만 적어 주세요. 구매자 개인정보는 적지 마세요.</span><input id="o-memo" type="text" data-of="memo" value="${esc(f.memo)}"></label>
      </div>
      ${S.error ? `<p class="err" role="alert">${esc(S.error)}</p>` : ''}
      <div class="actions">
        <button class="btn pri" data-act="order-save">주문 저장하기</button>
        <button class="btn sec" data-act="go" data-to="orders">그만두기</button>
      </div>`;
    },

    excel: () => {
      const X = S.xl; const todo = xlItems();
      const setp = checkNaverSettings(settings);
      const chosen = todo.filter(it => X.sel[it.id] && !checkNaverItem(it, X.count[it.id] || 0).length);
      const common = [
        ['naverOriginCode', '원산지코드 (중국)', '판매자센터 상품 일괄등록 화면의 "원산지 찾기"에서 중국 번호를 찾아 그대로 넣어요.'],
        ['naverImporter', '수입사', '구매대행이면 보통 내 가게 이름을 넣어요.'],
        ['naverStock', '재고 수량', '상품마다 같은 수로 넣어요.'],
        ['naverShipTemplate', '배송비 템플릿 번호 (있으면)', '상품관리 → 템플릿관리 → 배송비 템플릿에 있는 번호예요. 넣으면 아래 택배 칸은 안 써요.'],
        ['naverCourier', '택배사코드', '"택배사코드 찾기"에서 확인해요. 예: CJGLS'],
        ['naverReturnFee', '반품 배송비 (원)', ''],
        ['naverExchangeFee', '교환 배송비 (원)', ''],
        ['naverAsTemplate', 'A/S 템플릿 번호 (있으면)', '넣으면 아래 두 칸은 안 써요.'],
        ['naverAsPhone', '문의 전화번호', '숫자와 - 만 써요.'],
        ['naverAsInfo', '문의 안내 문구', ''],
      ];
      const bad = new Set(setp.map(x => x.key));
      return `
      <header class="page-head"><div><h1>네이버 엑셀 등록</h1><p class="small">엑셀 파일과 사진 묶음을 받아서, 네이버 판매자센터의 "상품 일괄등록"에 올리면 돼요.</p></div></header>

      <div class="card">
        <div class="head-row"><h2>1. 처음 한 번만 넣는 정보</h2>${setp.length ? '' : '<span class="badge green sm">✅ 다 넣었어요</span>'}</div>
        ${setp.length || X.openCommon ? `
          ${setp.length ? `<p class="small">빠진 칸 ${setp.length}개를 채워 주세요. 한 번 넣으면 다음부터는 그대로 써요.</p>` : ''}
          ${common.map(([k, t, help]) => `<label class="field${bad.has(k) ? ' need' : ''}">${t}
            <input id="n-${k}" type="text" inputmode="${/Fee|Stock/.test(k) ? 'numeric' : 'text'}" data-nset="${k}" value="${esc(settings[k] ?? '')}">
            ${help ? `<span class="small">${help}</span>` : ''}</label>`).join('')}
          <p class="small">이 값들은 이 컴퓨터에만 저장돼요.</p>`
        : '<button class="link" style="align-self:flex-start" data-act="xl-common">넣은 정보 고치기</button>'}
      </div>

      <div class="card" style="gap:0">
        <div class="head-row"><h2>2. 올릴 상품 고르기</h2><span class="small">${chosen.length}개 골랐어요</span></div>
        ${todo.length ? todo.map(xlRow).join('') : '<p class="empty">네이버에 올릴 상품이 없어요. 모두 올렸어요.</p>'}
      </div>

      <div class="card">
        <h2>3. 파일 받기</h2>
        ${setp.length ? '<p class="err" role="alert">1번의 빠진 칸을 먼저 채워 주세요.</p>' : ''}
        <button class="btn pri" data-act="xl-excel" ${!chosen.length || setp.length ? 'disabled' : ''}>엑셀 파일 받기 (${chosen.length}개)</button>
        <button class="btn out" data-act="xl-zip" ${!chosen.length ? 'disabled' : ''}>사진 묶음 받기</button>
        <p class="small">두 파일 모두 "다운로드" 폴더에 저장돼요. 사진 이름은 엑셀에 적힌 이름과 같아요.</p>
      </div>

      <div class="card">
        <h2>4. 판매자센터에 올리기</h2>
        <ol class="steps-list">
          <li>판매자센터 왼쪽 메뉴 <strong>상품관리 → 상품 일괄등록</strong>을 열어요.</li>
          <li>받은 <strong>사진 묶음</strong>을 두 번 눌러 연 다음, 사진들을 <strong>이미지 업로드</strong>에 먼저 올려요.</li>
          <li><strong>엑셀 파일</strong>을 올리고 등록 결과를 확인해요. 실패한 상품은 이유를 보고 고쳐요.</li>
          <li>상세설명에는 글만 들어가요. 등록된 상품을 열어 <strong>상세페이지 사진</strong>을 넣어 주면 더 좋아요.</li>
        </ol>
        <a class="btn out" href="${PLATS.naver.url}" target="_blank" rel="noopener">네이버 판매자센터 열기</a>
      </div>
      <div class="actions">
        <button class="btn out" data-act="xl-done" ${!chosen.length ? 'disabled' : ''}>골라 둔 ${chosen.length}개를 네이버에 올렸어요</button>
        <button class="btn sec" data-act="home">나중에 할게요</button>
      </div>`;
    },

    settings: () => `
      <h1>수수료·배송비 설정</h1>
      <p class="lead">처음 값은 예시예요. 실제 값으로 바꿔 주세요.</p>
      <div class="card">
        ${[['cnyKrw', '1위안은 몇 원?', '원'], ['usdKrw', '1달러는 몇 원?', '원'], ['intlShippingKrw', '배송대행지·국제 배송비 (상품 하나)', '원'],
           ['packagingKrw', '포장비', '원'], ['naverFeeRate', '네이버 수수료', '%'], ['coupangFeeRate', '쿠팡 수수료', '%'],
           ['targetMarginRate', '원하는 마진', '%'], ['minMarginRate', '이보다 적으면 경고', '%'],
           ['dutyFreeUsd', '세금 없이 들어오는 기준', '달러'], ['dutyRate', '관세', '%'], ['vatRate', '부가세', '%']]
          .map(([k, t, u]) => `<label class="field">${t}<span class="unit"><input id="s-${k}" type="number" step="any" data-set="${k}" value="${esc(settings[k])}"><span>${u}</span></span></label>`).join('')}
      </div>
      <div class="actions">
        <button class="btn pri" data-act="home">저장하고 돌아가기</button>
        <button class="btn sec" data-act="reset-settings">처음 값으로 되돌리기</button>
      </div>`,
  };

  const leftText = n => (n >= 0 ? `하나 팔면 약 ${won(n)} 남아요` : `하나 팔면 약 ${won(-n)} 손해예요`);
  const picture = () => S.product.photo || S.product.images?.[0] || '';
  // 사진은 600px로 줄여서 보관
  function readPhoto(file) {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      S.product.photo = c.toDataURL('image/jpeg', 0.8); URL.revokeObjectURL(img.src); render();
    };
    img.onerror = () => toast('사진을 열지 못했어요. 다른 사진을 골라 주세요.');
    img.src = URL.createObjectURL(file);
  }
  // 크롬 확장 "상품 담기"가 주소 뒤에 붙여 보낸 정보 읽기
  function takeImport() {
    const h = location.hash;
    if (!h.startsWith('#import=')) return false;
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const d = JSON.parse(decodeURIComponent(h.slice(8)));
      const prices = (Array.isArray(d.prices) ? d.prices : []).map(Number).filter(n => n > 0).slice(0, 6);
      S = { ...blank(), screen: 'info', imported: true, priceChoices: prices };
      S.product = { ...S.product, name: String(d.name || ''), memo: String(d.memo || ''), link: String(d.link || ''),
        priceCny: prices.length ? String(Math.min(...prices)) : '',
        images: (Array.isArray(d.images) ? d.images : []).filter(u => /^https:\/\//.test(u)).slice(0, 8),
        detailImages: (Array.isArray(d.detailImages) ? d.detailImages : []).filter(u => /^https:\/\//.test(u)).slice(0, 30) };
      return true;
    } catch { toast('담아 온 정보를 읽지 못했어요. 직접 넣어 주세요.'); return false; }
  }
  const today = () => new Date().toLocaleDateString('ko-KR');
  const counts = () => ({
    todo: items.filter(it => PLAT_ORDER.some(k => !it[k]?.done)).length,
    naver: items.filter(it => it.naver?.done).length,
    coupang: items.filter(it => it.coupang?.done).length,
  });
  const filtered = () => items.filter(it => {
    const f = S.filter || 'all';
    const ok = f === 'all' || (f === 'todo' ? PLAT_ORDER.some(k => !it[k]?.done) : it[f]?.done);
    return ok && (!S.q || String(it.title).toLowerCase().includes(S.q.toLowerCase()));
  });
  const listBody = shown => (shown.length ? `<div class="pgrid">${shown.map(itemCard).join('')}</div>`
    : `<p class="empty card">${items.length ? '조건에 맞는 상품이 없어요.' : '아직 저장한 상품이 없어요. "새 상품 확인하기"부터 눌러 주세요.'}</p>`);
  const itemRow = it => itemCard(it);
  const itemCard = it => {
    const src = thumbs[it.id] || it.image;
    return `<article class="pcard">
    <div class="pimg">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span aria-hidden="true">${ICONS.box}</span>`}
      <span class="pbadge">${badge(it.level, true)}</span></div>
    <div class="pbody">
      <strong class="ptitle">${esc(it.title)}</strong>
      <div class="pmoney num"><span></span><span>판매가</span><span>남는 돈</span>
        ${PLAT_ORDER.map(k => `<span>${PLATS[k].label}</span><span>${won(it[PLATS[k].price])}</span><strong>${won(it[k + 'Left'])}</strong>`).join('')}</div>
      <span class="chips">${PLAT_ORDER.map(k => it[k]?.done
        ? `<button class="chip ok" data-act="open-upload" data-id="${esc(it.id)}" data-plat="${k}">✓ ${PLATS[k].label}</button>`
        : `<button class="chip" data-act="open-upload" data-id="${esc(it.id)}" data-plat="${k}">${PLATS[k].label} 올리기</button>`).join('')}</span>
      <div class="prow"><span class="small">${esc(it.date)} 저장</span>
        <span><button class="link" data-act="order-new" data-id="${esc(it.id)}">주문 적기</button>
        ${S.screen === 'list' ? `<button class="link" data-act="del" data-id="${esc(it.id)}">지우기</button>` : ''}</span></div>
    </div></article>`;
  };
  async function loadThumbs() {
    const need = items.filter(it => !(it.id in thumbs) && it.photoCount !== 0).slice(0, 60);
    if (!need.length) return;
    await Promise.all(need.map(async it => { thumbs[it.id] = (await photoDb.get(it.id))[0] || ''; }));
    if (['start', 'list'].includes(S.screen)) render();
  }
  const ordersBody = shown => (shown.length ? shown.map(o => {
    const nx = nextStatus(o.status);
    return `<div class="orow">
      <div class="otop"><strong>${esc(o.title || '상품 이름 없음')}</strong><span class="badge sm ${o.status === 'cancel' ? 'red' : o.status === 'done' ? 'green' : 'yellow'}">${ORDER_LABEL[o.status]}</span></div>
      <span class="small num">${PLATS[o.plat].label} · ${esc(new Date(o.ts).toLocaleDateString('ko-KR'))}${o.no ? ` · 주문번호 ${esc(o.no)}` : ''}</span>
      <span class="num">${o.qty}개 · ${won(o.price * o.qty)} <span class="small">(예상 이익 ${won(o.left * o.qty)})</span></span>
      ${o.memo ? `<span class="small">메모: ${esc(o.memo)}</span>` : ''}
      ${o.status === 'shipping' || o.track ? `<label class="field small-field">송장번호<input id="t-${esc(o.id)}" type="text" data-track="${esc(o.id)}" value="${esc(o.track)}" placeholder="배송이 시작되면 적어 두세요"></label>` : ''}
      <div class="obtns">
        ${nx ? `<button class="btn out sm" data-act="order-next" data-id="${esc(o.id)}">${nextLabel(o.status)}</button>` : ''}
        ${o.status === 'paid' && o.link ? `<a class="btn sec sm" href="${esc(o.link)}" target="_blank" rel="noopener">타오바오 상품 열기</a>` : ''}
        ${o.status !== 'cancel' && o.status !== 'done' ? `<button class="link" data-act="order-cancel" data-id="${esc(o.id)}">취소·반품</button>` : ''}
        <button class="link" data-act="order-del" data-id="${esc(o.id)}">지우기</button>
      </div></div>`;
  }).join('') : '<p class="empty">이 칸에 해당하는 주문이 없어요.</p>');
  const stat = (n, label, act, to, extra = '', hot = false) => `<button class="stat${hot ? ' hot' : ''}" data-act="${act}" ${to ? `data-to="${to}"` : ''} ${extra}><span class="num big-num">${n}</span><span>${label}</span></button>`;
  // 주문 엑셀 → 미리보기
  async function importOrders(file) {
    try {
      const rows = await readTable(await file.arrayBuffer());
      oimpRows = rows; // 원본 표(구매자 정보 포함)는 화면 상태·저장소에 넣지 않음
      S.oimp = { name: file.name, plat: '', found: [], sel: {} };
      reparse(true);
      if (!S.oimp.ok) { const miss = S.oimp.missing.join(', '); S.oimp = null; return toast(`주문 엑셀에서 "${miss}" 칸을 찾지 못했어요. 판매자센터에서 받은 주문 엑셀이 맞는지 봐 주세요.`); }
      go('order-import');
    } catch (err) {
      toast(err.message === 'locked'
        ? '비밀번호가 걸린 엑셀이에요. 엑셀에서 비밀번호를 넣고 연 다음 "다른 이름으로 저장"으로 새로 저장해서 올려 주세요.'
        : '파일을 읽지 못했어요. 판매자센터에서 받은 .xlsx 또는 .csv 파일을 골라 주세요.');
    }
  }
  function reparse(first) {
    const m = S.oimp;
    const r = parseOrderTable(oimpRows, items, orders, first ? '' : m.plat);
    Object.assign(m, { plat: r.plat, found: r.found, ok: r.ok, missing: r.missing, sel: {} });
    r.found.forEach(o => { if (!o.dup) m.sel[o.id] = true; });
  }
  const saveOrders = () => store.set('gh.orders', orders);
  const ICONS = {
    plus: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    home: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>',
    search: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></svg>',
    box: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/></svg>',
    sheet: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    cart: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2 11h11l2-8H7"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/></svg>',
    gear: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>',
  };
  const NAV = [
    ['start', '대시보드', 'home'], ['new', '새 상품 확인', 'search'], ['list', '상품관리', 'box'],
    ['excel', '네이버 엑셀 등록', 'sheet'], ['orders', '주문관리', 'cart'], ['settings', '설정', 'gear'],
  ];
  const navOf = sc => (STEPS.includes(sc) ? 'new' : sc === 'upload' ? 'list' : (sc === 'order-new' || sc === 'order-import') ? 'orders' : sc);
  function renderSide() {
    const cur = navOf(S.screen); const newOrders = orders.filter(o => o.status === 'paid').length;
    const todo = counts().todo;
    $side.innerHTML = `<div class="side-brand"><span class="logo" aria-hidden="true">${ICONS.box}</span><span>상품 등록 도우미</span></div>
      <ul>${NAV.map(([k, t, ic]) => `<li><button class="nav${cur === k ? ' on' : ''}" ${cur === k ? 'aria-current="page"' : ''} data-act="nav" data-to="${k}">${ICONS[ic]}<span>${t}</span>
        ${k === 'orders' && newOrders ? `<span class="pill">${newOrders}</span>` : k === 'list' && todo ? `<span class="pill soft">${todo}</span>` : ''}</button></li>`).join('')}</ul>
      <p class="side-note">자동 판정은 참고용이고, 최종 확인은 직접 해야 해요.</p>`;
  }

  const detailData = () => ({
    title: S.title || S.product.name, intro: S.detail.intro, features: S.detail.features,
    specs: String(S.detail.specsText || '').split('\n').map(l => l.split(/\s*[:：]\s*/)).filter(x => x[0] && x[1]).map(([k, ...v]) => ({ k: k.trim(), v: v.join(':').trim() })),
    caution: S.detail.caution, shipping: S.detail.shipping || DEFAULT_SHIPPING,
  });
  const previewHtml = () => detailHtml(detailBlocks(detailData(), S.photos));
  // 사진 여러 장을 860px 폭으로 줄여서 보관
  const resize = file => new Promise(ok => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 860 / img.width);
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(img.src); ok(null); };
    img.src = URL.createObjectURL(file);
  });
  async function resizeAll(files, max) {
    const out = await Promise.all([...files].slice(0, max).map(resize));
    if (out.includes(null)) toast('열 수 없는 사진이 있어요. 다른 사진을 골라 주세요.');
    return out.filter(Boolean);
  }
  async function addPhotos(files) {
    S.photos.push(...await resizeAll(files, 8 - S.photos.length));
    render();
  }
  // ── 네이버 엑셀 ──
  const xlItems = () => items.filter(it => !it.naver?.done && it.level !== 'red');
  const xlRow = it => {
    const X = S.xl; const n = X.count[it.id] || 0; const probs = checkNaverItem(it, n);
    const ready = !probs.length; const cat = it.naverCat && catName(it.naverCat);
    const sug = !it.naverCat && X.cats ? suggestCategories(X.cats, X.q[it.id] || it.title) : [];
    return `<div class="item">
      <div class="top"><label class="check" style="min-height:auto"><input type="checkbox" data-xsel="${esc(it.id)}" ${X.sel[it.id] ? 'checked' : ''} ${ready ? '' : 'disabled'}><strong>${esc(it.title)}</strong></label>
        ${ready ? '<span class="badge green sm">✅ 준비 끝</span>' : `<span class="badge yellow sm">⚠️ ${probs.length}가지 남음</span>`}</div>
      <span class="small num">판매가 ${won(price10(it.naverPrice))} · 사진 ${n}장${cat ? ` · ${esc(cat)}` : ''}</span>
      ${it.naverCat ? `<button class="link" style="align-self:flex-start" data-act="xl-cat-clear" data-id="${esc(it.id)}">카테고리 바꾸기</button>` : `
        <div class="catpick"><span class="small">카테고리를 골라 주세요${X.cats ? '' : ' (목록을 불러오는 중…)'}</span>
          <input type="text" data-xq="${esc(it.id)}" value="${esc(X.q[it.id] || '')}" placeholder="예: 도시락, 랜턴" aria-label="카테고리 찾기">
          <div class="chips" id="sug-${esc(it.id)}">${sugChips(it.id, sug)}</div></div>`}
      ${n ? '' : `<label class="btn out file-btn">상품 사진 넣기<input type="file" accept="image/*" multiple data-xphoto="${esc(it.id)}"></label>`}
      ${probs.filter(p => !/카테고리|사진/.test(p)).map(p => `<span class="small">${esc(p)}</span>`).join('')}
    </div>`;
  };
  const sugChips = (id, sug) => (sug.length ? sug.map(c => `<button class="chip" data-act="xl-cat" data-id="${esc(id)}" data-cat="${c.id}">${esc(c.path.split('>').slice(-2).join(' › '))}</button>`).join('')
    : '<span class="small">맞는 카테고리가 없으면 다른 낱말로 찾아요. 판매자센터 "카테고리 찾기"의 8자리 번호를 넣어도 돼요.</span>');
  const catName = id => S.xl.cats?.find(c => c[0] === String(id))?.[1].split('>').slice(-2).join(' › ') || `카테고리 ${id}`;
  async function openExcel() {
    S.xl = { sel: {}, count: {}, q: {}, cats: S.xl?.cats || null, openCommon: false };
    go('excel');
    const todo = xlItems();
    await Promise.all(todo.map(async it => { S.xl.count[it.id] = (await photoDb.get(it.id)).length; }));
    todo.forEach(it => { S.xl.sel[it.id] = !checkNaverItem(it, S.xl.count[it.id]).length; });
    if (!S.xl.cats) { try { S.xl.cats = await fetch('naver-categories.json').then(r => r.json()); } catch { S.xl.cats = []; } }
    if (S.screen === 'excel') render();
  }
  const download = (bytes, name, type) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const xlChosen = () => xlItems().filter(it => S.xl.sel[it.id] && !checkNaverItem(it, S.xl.count[it.id] || 0).length);
  const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`; };

  const pending = () => items.filter(it => PLAT_ORDER.some(k => !it[k]?.done)).length;
  // 복사: 안 되면 글을 보여 주고 직접 복사하게 함
  async function copyText(text, okMsg, fallbackId) {
    try { await navigator.clipboard.writeText(text); toast(okMsg); return; } catch { /* 아래로 */ }
    let ta = fallbackId && document.getElementById(fallbackId);
    const temp = !ta;
    if (temp) { ta = document.createElement('textarea'); ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); }
    ta.hidden = false; ta.value = text; ta.focus(); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* 무시 */ }
    if (temp) ta.remove();
    toast(ok ? okMsg : (temp ? '자동 복사가 안 됐어요. 글자를 길게 눌러 복사해 주세요.' : '자동 복사가 안 됐어요. 아래 글을 길게 눌러 복사해 주세요.'));
  }
  function marginCards() {
    return platforms().map(p => {
      const low = p.rate < settings.minMarginRate;
      return `<div class="card plat" style="margin-bottom:var(--s3)">
        <div class="head"><h2>${p.label}</h2><span class="small">수수료 ${p.feeRate}%</span></div>
        <label class="field">판매가<span class="unit"><input id="p-${p.key}" type="text" inputmode="numeric" class="num" data-price="${p.key}" value="${Math.round(p.price)}"><span>원</span></span></label>
        <p class="left-big num${low ? ' low' : ''}">${leftText(p.left)}</p>
        <span class="small num">마진 ${p.rate.toFixed(1)}%</span>
        ${low ? `<p class="warn">마진이 ${settings.minMarginRate}%보다 적어요. 판매가를 올리거나 다른 상품을 찾아보세요.</p>` : ''}
        <details><summary>계산 자세히 보기</summary><div class="rows num">
          <span>상품값</span><span>${won(p.goods)}</span><span>중국 안 배송비</span><span>${won(p.china)}</span>
          <span>국제 배송비</span><span>${won(p.intl)}</span><span>관세·부가세${p.overDutyFree ? '' : ' (면세)'}</span><span>${won(p.duty + p.vat)}</span>
          <span>판매처 수수료</span><span>${won(p.fee)}</span><span>포장비</span><span>${won(p.packaging)}</span>
        </div></details></div>`;
    }).join('');
  }

  // ── 그리기 ──
  function render() {
    const changed = lastScreen !== S.screen;
    if (STEPS.includes(S.screen)) S.resume = S.screen;
    $app.className = ['start', 'list', 'orders', 'excel'].includes(S.screen) ? 'dash' : '';
    $app.innerHTML = `<section class="screen"${changed ? '' : ' style="animation:none"'}>${screens[S.screen]()}</section>`;
    renderSide();
    if (changed) { window.scrollTo(0, 0); lastScreen = S.screen; }
    window.claude?.hot?.snapshot?.(() => S);
  }
  const go = to => { S.error = ''; S.screen = to; render(); };
  function toast(msg, undo) {
    $toast.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>되돌리기</button>' : ''}`;
    $toast.classList.add('on');
    if (undo) $toast.querySelector('button').onclick = () => { undo(); $toast.classList.remove('on'); };
    clearTimeout(toast.t);
    toast.t = setTimeout(() => $toast.classList.remove('on'), 6000);
  }

  // ── 동작 ──
  const actions = {
    home: () => { store.set('gh.settings', settings); go('start'); },
    go: el => go(el.dataset.to),
    nav: el => {
      const to = el.dataset.to;
      if (to === 'new') return STEPS.includes(S.resume) && (S.product.name || S.title) && !STEPS.includes(S.screen) ? go(S.resume) : STEPS.includes(S.screen) ? null : actions.new();
      if (to === 'excel') return openExcel();
      if (to === 'list') { S.filter = 'all'; loadThumbs(); }
      go(to);
    },
    resume: () => go(S.resume),
    'orders-filter': el => { S.of = el.dataset.f; go('orders'); },
    'orders-period': el => { S.op = el.dataset.d === 'all' ? null : Number(el.dataset.d); render(); },
    'order-new': el => {
      const id = el.dataset.id || items[0]?.id || '';
      S.onew = { itemId: id, plat: 'naver', qty: 1, price: '', no: '', memo: '' }; go('order-new');
    },
    'onew-plat': el => { S.onew.plat = el.dataset.plat; S.onew.price = ''; render(); },
    'order-save': () => {
      const f = S.onew; const it = items.find(x => x.id === f.itemId);
      if (!it) { S.error = '상품을 골라 주세요. 저장한 상품이 없으면 "새 상품 확인"부터 해 주세요.'; return render(); }
      const price = f.price !== '' ? Number(String(f.price).replace(/[^\d]/g, '')) : Math.round(it[PLATS[f.plat].price]);
      if (!(price > 0)) { S.error = '판매가가 비어 있어요. 숫자로 넣어 주세요.'; return render(); }
      orders.unshift(makeOrder({ item: it, plat: f.plat, no: f.no, qty: f.qty, price, memo: f.memo }));
      saveOrders(); S.of = 'paid'; S.op = 7; go('orders');
      toast('주문을 저장했어요. 타오바오에서 주문하면 "타오바오에 주문했어요"를 눌러 주세요.');
    },
    'oimp-plat': el => { S.oimp.plat = el.dataset.plat; reparse(); render(); },
    'oimp-save': () => {
      const m = S.oimp; const pick = m.found.filter(o => !o.dup && m.sel[o.id]);
      const add = pick.map(({ dup, matched, source, ...o }) => ({ ...o, title: o.title || source }));
      orders.unshift(...add); orders.sort((a, b) => b.ts - a.ts); saveOrders();
      S.of = add.some(o => o.status === 'paid') ? 'paid' : add[0]?.status || 'paid'; S.op = null; S.oimp = null; oimpRows = []; go('orders');
      toast(`주문 ${add.length}개를 가져왔어요.`, () => { const ids = new Set(add.map(o => o.id)); orders = orders.filter(o => !ids.has(o.id)); saveOrders(); render(); });
    },
    'order-next': el => {
      const o = orders.find(x => x.id === el.dataset.id); const before = o.status;
      o.status = nextStatus(o.status); saveOrders(); render();
      toast(`"${ORDER_LABEL[o.status]}"으로 옮겼어요.`, () => { o.status = before; saveOrders(); render(); });
    },
    'order-cancel': el => {
      const o = orders.find(x => x.id === el.dataset.id); const before = o.status;
      o.status = 'cancel'; saveOrders(); render();
      toast('취소·반품으로 옮겼어요.', () => { o.status = before; saveOrders(); render(); });
    },
    'order-del': el => {
      const i = orders.findIndex(x => x.id === el.dataset.id); const [gone] = orders.splice(i, 1);
      saveOrders(); render();
      toast('주문을 지웠어요.', () => { orders.splice(i, 0, gone); saveOrders(); render(); });
    },
    soon: () => toast('이 기능은 아직 준비하고 있어요. "타오바오 상품부터"를 눌러 주세요.'),
    new: () => { S = blank(); go('info'); },
    'info-next': () => {
      if (!S.product.name.trim()) { S.error = '상품 이름이 비어 있어요. 맨 위 칸에 상품 이름을 넣어 주세요.'; return render(); }
      if (!(Number(String(S.product.priceCny).replace(/[^\d.]/g, '')) > 0)) { S.error = '가격이 비어 있어요. 타오바오 가격을 숫자로 넣어 주세요.'; return render(); }
      go('questions');
    },
    answer: el => { S.answers[el.dataset.q] = el.dataset.v; S.confirmed = false; S.error = ''; render(); },
    'q-next': () => {
      const left = RULES.questions.filter(q => !S.answers[q.id]).length;
      if (left) { S.error = `아직 ${left}개 질문에 답하지 않았어요. 모르면 "모르겠어요"를 눌러 주세요.`; return render(); }
      go('verdict');
    },
    confirm: el => { S.confirmed = el.checked; render(); },
    'pick-price': el => { S.product.priceCny = el.dataset.v; render(); },
    // 새 창은 누른 즉시 열어야 막히지 않음 → 창 먼저, 복사는 그다음
    'ask-gpt': () => {
      const q = buildPrompt(S.product, verdictNow(), platforms());
      window.open(chatgptLink(q), '_blank', 'noopener');
      copyText(q, 'ChatGPT를 열었어요. 질문도 복사해 두었어요.', 'copy-fallback');
    },
    'img-gpt': () => {
      window.open(CHATGPT_URL, '_blank', 'noopener');
      copyText(buildImagePrompt(S.title || S.product.name), '부탁 문장을 복사했어요. ChatGPT에 사진을 올리고 붙여 넣으세요.');
    },
    copy: () => copyText(buildPrompt(S.product, verdictNow(), platforms()), '질문을 복사했어요. ChatGPT에 붙여 넣으세요.', 'copy-fallback'),
    'read-gpt': () => {
      const g = parseAnswer(S.gpt);
      if (g.ok) {
        S.title = g.title; S.tags = g.tags.join(', ');
        const d = g.detail;
        S.detail = { ...S.detail, intro: d.intro || S.detail.intro, caution: d.caution || S.detail.caution,
          features: [0, 1, 2].map(i => d.features[i] || S.detail.features[i] || {}),
          specsText: d.specs.length ? d.specs.map(x => `${x.k}: ${x.v}`).join('\n') : S.detail.specsText };
      }
      render();
    },
    save: () => {
      const v = verdictNow(); const ps = platforms();
      items.unshift({ title: S.title || S.product.name, level: v.level, link: S.product.link, tags: S.tags,
        naverPrice: ps[0].price, naverLeft: ps[0].left, coupangPrice: ps[1].price, coupangLeft: ps[1].left,
        date: today(), image: S.product.images?.[0] || '', id: String(Date.now()), detail: detailData(),
        dutyKrw: Math.round((ps[0].duty || 0) + (ps[0].vat || 0)), photoCount: S.photos.length,
        naver: { done: false }, coupang: { done: false } });
      store.set('gh.items', items);
      if (S.photos.length) { photoDb.set(items[0].id, [...S.photos]); thumbs[items[0].id] = S.photos[0]; }
      S.resume = null;
      S.upload = { id: items[0].id, plat: 'naver', justSaved: true };
      go('upload');
    },
    excel: () => openExcel(),
    'xl-common': () => { S.xl.openCommon = true; render(); },
    'xl-cat': el => { const it = items.find(x => x.id === el.dataset.id); it.naverCat = el.dataset.cat; store.set('gh.items', items); S.xl.sel[it.id] = !checkNaverItem(it, S.xl.count[it.id] || 0).length; render(); },
    'xl-cat-clear': el => { const it = items.find(x => x.id === el.dataset.id); delete it.naverCat; S.xl.sel[it.id] = false; store.set('gh.items', items); render(); },
    'xl-excel': () => {
      const list = xlChosen();
      const { rows, merges, headRows } = naverSheet(list.map(it => naverRow(it, settings, S.xl.count[it.id])));
      download(xlsx(rows, { sheet: '일괄등록', merges, headRows, widths: rows[1].map(k => (k === '상품명' ? 40 : k === '상세설명' ? 50 : 16)) }),
        `네이버_일괄등록_${stamp()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      toast(`엑셀 파일을 저장했어요. 상품 ${list.length}개가 들어 있어요.`);
    },
    'xl-zip': async el => {
      el.disabled = true; el.textContent = '사진을 모으고 있어요…';
      const files = [];
      for (const it of xlChosen()) {
        const ph = await photoDb.get(it.id);
        photoNames(cleanCode(it.code || `GH${it.id}`), ph.length).forEach((name, i) => files.push({ name, data: dataUrlBytes(ph[i]) }));
      }
      download(zip(files), `네이버_사진_${stamp()}.zip`, 'application/zip');
      toast(`사진 ${files.length}장을 묶어서 저장했어요.`);
      el.disabled = false; el.textContent = '사진 묶음 받기';
    },
    'xl-done': () => {
      const list = xlChosen(); const before = list.map(it => [it, it.naver]);
      list.forEach(it => { it.naver = { done: true, date: today() }; });
      store.set('gh.items', items); openExcel();
      toast(`${list.length}개를 네이버에 올렸다고 표시했어요.`, () => { before.forEach(([it, v]) => { it.naver = v; }); store.set('gh.items', items); openExcel(); });
    },
    'list-filter': el => { S.filter = el.dataset.f; loadThumbs(); go('list'); },
    del: el => {
      const i = items.findIndex(x => x.id === el.dataset.id); if (i < 0) return;
      const [gone] = items.splice(i, 1);
      store.set('gh.items', items); render();
      toast('목록에서 지웠어요.', () => { items.splice(i, 0, gone); store.set('gh.items', items); render(); });
    },
    'photo-del': el => { S.photos.splice(Number(el.dataset.i), 1); render(); },
    'save-image': async el => {
      el.disabled = true; el.textContent = '사진을 만들고 있어요…';
      try {
        const cv = await detailCanvas(detailBlocks(detailData(), S.photos));
        const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.9));
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = `상세페이지_${(S.title || S.product.name).slice(0, 20).replace(/[\\/:*?"<>|]/g, '')}.jpg`;
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast('상세페이지 사진을 저장했어요. "다운로드" 폴더에 있어요.');
      } catch { toast('사진을 만들지 못했어요. 사진을 한 장 빼고 다시 눌러 주세요.'); }
      el.disabled = false; el.textContent = '상세페이지 사진으로 저장';
    },
    'open-upload': el => { S.upload = { id: el.dataset.id, plat: el.dataset.plat, single: true }; go('upload'); },
    'upload-next': () => { S.upload = { ...S.upload, plat: PLAT_ORDER[PLAT_ORDER.indexOf(S.upload.plat) + 1], justSaved: false }; go('upload'); },
    'upload-check': el => {
      const it = items.find(x => x.id === S.upload.id); if (!it) return;
      it[S.upload.plat] = el.checked ? { done: true, date: today() } : { done: false };
      store.set('gh.items', items); render();
      if (el.checked) toast(`${PLATS[S.upload.plat].label}에 올렸다고 표시했어요.`);
    },
    'copy-val': el => {
      const it = items.find(x => x.id === S.upload.id); const w = el.dataset.what;
      const v = w.endsWith('Price') ? String(Math.round(it[w])) : it[w];
      copyText(v, '복사했어요. 판매자센터에 붙여 넣으세요.');
    },
    'reset-settings': () => { settings = { ...DEFAULTS }; store.set('gh.settings', settings); render(); toast('처음 값으로 되돌렸어요.'); },
  };

  const onClick = e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.tagName === 'INPUT') return;
    actions[el.dataset.act]?.(el);
  };
  $app.addEventListener('click', onClick);
  $side.addEventListener('click', onClick);
  $app.addEventListener('change', e => {
    if (e.target.dataset.act === 'confirm') actions.confirm(e.target);
    if (e.target.dataset.act === 'upload-check') actions['upload-check'](e.target);
    if (e.target.dataset.photo && e.target.files?.[0]) readPhoto(e.target.files[0]);
    if (e.target.dataset.photos && e.target.files?.length) addPhotos(e.target.files);
    if (e.target.dataset.oimport && e.target.files?.[0]) importOrders(e.target.files[0]);
    if (e.target.dataset.oisel) { S.oimp.sel[e.target.dataset.oisel] = e.target.checked; render(); }
    if (e.target.dataset.oiitem !== undefined && e.target.dataset.oiitem) {
      const o = S.oimp.found.find(x => x.id === e.target.dataset.oiitem); const it = items.find(x => x.id === e.target.value);
      o.itemId = it?.id || ''; o.title = it?.title || ''; o.link = it?.link || ''; o.left = it ? Number(it[`${o.plat}Left`]) || 0 : 0; o.matched = !!it; render();
    }
    if (e.target.dataset.of === 'itemId') { S.onew.price = ''; render(); }
    if (e.target.dataset.xsel) { S.xl.sel[e.target.dataset.xsel] = e.target.checked; render(); }
    if (e.target.dataset.xphoto && e.target.files?.length) {
      const id = e.target.dataset.xphoto;
      resizeAll(e.target.files, 10).then(async list => {
        if (!list.length) return;
        await photoDb.set(id, list); S.xl.count[id] = list.length;
        const it = items.find(x => x.id === id); S.xl.sel[id] = !checkNaverItem(it, list.length).length; render();
      });
    }
    if (e.target.dataset.nset) setTimeout(() => { const id = document.activeElement?.id; render(); if (id) document.getElementById(id)?.focus(); }, 0);
  });
  $app.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.bind) {
      const [a, b] = t.dataset.bind.split('.');
      if (b) S[a][b] = t.value; else S[a] = t.value;
      if (S.error) { S.error = ''; t.closest('.screen').querySelector('.err')?.remove(); }
      window.claude?.hot?.snapshot?.(() => S);
    }
    if (t.dataset.feat) { S.detail.features[Number(t.dataset.feat)] = { ...S.detail.features[Number(t.dataset.feat)], [t.dataset.k]: t.value }; }
    if (S.screen === 'detail' && (t.dataset.bind || t.dataset.feat)) { const pv = document.getElementById('dp-preview'); if (pv) pv.innerHTML = previewHtml(); }
    if (t.dataset.nset) { settings[t.dataset.nset] = t.value.trim(); store.set('gh.settings', settings); }
    if (t.dataset.xq) {
      S.xl.q[t.dataset.xq] = t.value;
      const it = items.find(x => x.id === t.dataset.xq);
      const box = document.getElementById(`sug-${t.dataset.xq}`);
      if (/^\d{8}$/.test(t.value.trim())) { it.naverCat = t.value.trim(); store.set('gh.items', items); S.xl.sel[it.id] = !checkNaverItem(it, S.xl.count[it.id] || 0).length; render(); }
      else if (box && S.xl.cats) box.innerHTML = sugChips(it.id, suggestCategories(S.xl.cats, t.value || it.title));
    }
    if (t.dataset.oq) { S.oq = t.value; document.getElementById('orders-body').innerHTML = ordersBody(orders.filter(o => inPeriod(o, S.op) && o.status === S.of && (!S.oq || `${o.title} ${o.no}`.toLowerCase().includes(S.oq.toLowerCase())))); }
    if (t.dataset.of) { S.onew[t.dataset.of] = t.value; if (S.error) { S.error = ''; document.querySelector('.err')?.remove(); } }
    if (t.dataset.track) { const o = orders.find(x => x.id === t.dataset.track); if (o) { o.track = t.value.slice(0, 40); saveOrders(); } }
    if (t.dataset.q) { S.q = t.value; document.getElementById('list-body').innerHTML = listBody(filtered()); }
    if (t.dataset.set) { settings[t.dataset.set] = Number(t.value) || 0; store.set('gh.settings', settings); }
    if (t.dataset.price) {
      S.prices[t.dataset.price] = t.value.replace(/[^\d]/g, '');
      // 입력 중인 칸은 그대로 두고 나머지 숫자만 다시 그림
      const pos = t.selectionStart; const id = t.id;
      document.getElementById('margin-cards').innerHTML = marginCards();
      const n = document.getElementById(id); n.focus(); try { n.setSelectionRange(pos, pos); } catch { /* 무시 */ }
    }
  });

  // ── 시작 ──
  async function start(saved) {
    try {
      const [y, d] = await Promise.all([fetch('rules.yaml').then(r => r.text()), fetch('settings.json').then(r => r.json())]);
      RULES = parseYaml(y); DEFAULTS = d;
    } catch {
      $app.innerHTML = '<p class="loading">판정 규칙을 불러오지 못했어요. 화면을 새로 고침해 주세요.</p>';
      return;
    }
    settings = { ...DEFAULTS, ...store.get('gh.settings', {}) };
    items = store.get('gh.items', []).map((it, i) => ({ id: it.id || `old-${i}-${it.date}`, naver: { done: false }, coupang: { done: false }, ...it }));
    orders = store.get('gh.orders', []);
    if (!takeImport() && saved && saved.screen) S = { ...blank(), ...saved };
    render(); loadThumbs();
    addEventListener('hashchange', () => { if (takeImport()) { lastScreen = null; render(); } });
  }
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data);
}
