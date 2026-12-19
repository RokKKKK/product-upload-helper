import { load as parseYaml } from './vendor/js-yaml.js';
import { judge, mergeLevel, LEVEL_TEXT, profit, recommendPrice, won, buildPrompt, parseAnswer, detailBlocks, DEFAULT_SHIPPING } from './logic.js';
import { detailHtml, detailCanvas } from './detail.js';

{
  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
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
    filter: 'all', q: '', answers: {}, confirmed: false, prices: {}, gpt: '', title: '', tags: '', error: '',
  });
  let S = blank();
  let settings = {};
  let items = [];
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
      const n = counts();
      return `
      <div class="home-top"><span class="brand">상품 등록 도우미</span><button class="link" data-act="go" data-to="settings">설정</button></div>
      <h1>오늘은 어떤 상품을 올릴까요?</h1>
      <button class="btn pri big" data-act="new">새 상품 확인하기<small>타오바오에서 "상품 담기"를 누르거나, 여기서 직접 넣어요</small></button>
      <div class="tiles">
        <button class="tile" data-act="list-filter" data-f="todo"><span class="num">${n.todo}</span>올릴 상품</button>
        <button class="tile" data-act="list-filter" data-f="naver"><span class="num">${n.naver}</span>네이버에 올림</button>
        <button class="tile" data-act="list-filter" data-f="coupang"><span class="num">${n.coupang}</span>쿠팡에 올림</button>
      </div>
      ${items.length ? `<div class="card" style="gap:0"><div class="head-row"><h2>최근 상품</h2><button class="link" data-act="list-filter" data-f="all">전체 보기 (${items.length})</button></div>
        ${items.slice(0, 3).map(itemRow).join('')}</div>` : ''}
      <button class="btn sec" data-act="soon">잘 팔리는 상품부터 찾기 (준비 중)</button>`;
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
          <li><div><strong>아래 버튼을 눌러 질문을 복사하세요</strong>
            <button class="btn out" data-act="copy">질문 복사하기</button>
            <textarea id="copy-fallback" readonly hidden aria-label="복사할 질문"></textarea></div></li>
          <li><div><strong>ChatGPT 앱을 열고 붙여 넣으세요</strong><span class="small">타오바오 상세 사진을 캡처해서 같이 올리면 상세페이지 문구가 더 정확해져요. 답이 나올 때까지 기다려 주세요.</span></div></li>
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
      return `
      <div class="progress"><div class="row"><span>상품 관리</span><button class="link" data-act="home">처음으로</button></div></div>
      <h1>저장한 상품 ${items.length}개</h1>
      <div class="tabs" role="tablist">${tabs.map(([f, t]) => `<button role="tab" aria-selected="${S.filter === f}" data-act="list-filter" data-f="${f}">${t}</button>`).join('')}</div>
      <input id="f-q" type="text" data-q="1" value="${esc(S.q)}" placeholder="상품 이름으로 찾기" aria-label="상품 이름으로 찾기">
      <div class="card" style="gap:0" id="list-body">${listBody(shown)}</div>
      <div class="actions"><button class="btn pri" data-act="new">새 상품 확인하기</button></div>`;
    },

    settings: () => `
      <div class="progress"><div class="row"><span>설정</span><button class="link" data-act="home">처음으로</button></div></div>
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
  const listBody = shown => (shown.length ? shown.map(itemRow).join('')
    : `<p class="empty">${items.length ? '조건에 맞는 상품이 없어요.' : '아직 저장한 상품이 없어요.'}</p>`);
  const itemRow = it => `<div class="item">
    <div class="top"><strong>${esc(it.title)}</strong>${badge(it.level, true)}</div>
    <span class="small num">예상 마진 네이버 ${won(it.naverLeft)} · 쿠팡 ${won(it.coupangLeft)} · ${esc(it.date)} 저장</span>
    <span class="chips">${PLAT_ORDER.map(k => it[k]?.done
      ? `<button class="chip ok" data-act="open-upload" data-id="${esc(it.id)}" data-plat="${k}">✓ ${PLATS[k].label} 올림 ${esc(it[k].date)}</button>`
      : `<button class="chip" data-act="open-upload" data-id="${esc(it.id)}" data-plat="${k}">${PLATS[k].label}에 올리기</button>`).join('')}</span>
    ${S.screen === 'list' ? `<button class="link" style="align-self:flex-start" data-act="del" data-id="${esc(it.id)}">목록에서 지우기</button>` : ''}
  </div>`;
  const detailData = () => ({
    title: S.title || S.product.name, intro: S.detail.intro, features: S.detail.features,
    specs: String(S.detail.specsText || '').split('\n').map(l => l.split(/\s*[:：]\s*/)).filter(x => x[0] && x[1]).map(([k, ...v]) => ({ k: k.trim(), v: v.join(':').trim() })),
    caution: S.detail.caution, shipping: S.detail.shipping || DEFAULT_SHIPPING,
  });
  const previewHtml = () => detailHtml(detailBlocks(detailData(), S.photos));
  // 사진 여러 장을 860px 폭으로 줄여서 보관
  function addPhotos(files) {
    const list = [...files].slice(0, 8 - S.photos.length);
    let left = list.length;
    list.forEach(file => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 860 / img.width);
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        S.photos.push(c.toDataURL('image/jpeg', 0.85)); URL.revokeObjectURL(img.src);
        if (--left === 0) render();
      };
      img.onerror = () => { toast('열 수 없는 사진이 있어요. 다른 사진을 골라 주세요.'); if (--left === 0) render(); };
      img.src = URL.createObjectURL(file);
    });
  }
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
    $app.innerHTML = `<section class="screen"${changed ? '' : ' style="animation:none"'}>${screens[S.screen]()}</section>`;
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
        naver: { done: false }, coupang: { done: false } });
      store.set('gh.items', items);
      S.upload = { id: items[0].id, plat: 'naver', justSaved: true };
      go('upload');
    },
    'list-filter': el => { S.filter = el.dataset.f; go('list'); },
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

  $app.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.tagName === 'INPUT') return;
    actions[el.dataset.act]?.(el);
  });
  $app.addEventListener('change', e => {
    if (e.target.dataset.act === 'confirm') actions.confirm(e.target);
    if (e.target.dataset.act === 'upload-check') actions['upload-check'](e.target);
    if (e.target.dataset.photo && e.target.files?.[0]) readPhoto(e.target.files[0]);
    if (e.target.dataset.photos && e.target.files?.length) addPhotos(e.target.files);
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
    if (!takeImport() && saved && saved.screen) S = { ...blank(), ...saved };
    render();
    addEventListener('hashchange', () => { if (takeImport()) { lastScreen = null; render(); } });
  }
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data);
}
