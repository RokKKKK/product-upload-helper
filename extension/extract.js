// 타오바오·티몰·1688 상품 화면에서 정보를 읽는 함수.
// 엄마가 직접 열어 둔 화면에서 버튼을 눌렀을 때 한 번만 실행돼요. (자동으로 돌아다니며 모으지 않음)
// 이 함수는 페이지 안에서 실행되므로 바깥 변수를 쓰면 안 돼요.
export function extractProduct() {
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const meta = n => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content || '';

  // 상품 이름
  let name = clean(document.querySelector('h1')?.innerText) || clean(meta('og:title')) || clean(document.title);
  name = name.replace(/[-–|_]\s*(淘宝网|天猫|tmall\.com.*|1688.*|阿里巴巴.*)$/i, '').trim();

  // 가격 후보: class 이름에 price가 들어간 곳 먼저, 없으면 ¥ 표시 옆 숫자
  const nums = [];
  const pushNums = t => { for (const m of String(t).matchAll(/(\d{1,6}(?:\.\d{1,2})?)/g)) { const n = Number(m[1]); if (n > 0 && n < 100000) nums.push(n); } };
  document.querySelectorAll('[class*="price" i],[class*="Price"]').forEach(el => { if (el.children.length < 6) pushNums(el.innerText); });
  if (!nums.length) for (const m of document.body.innerText.matchAll(/[¥￥]\s*(\d{1,6}(?:\.\d{1,2})?)/g)) nums.push(Number(m[1]));
  const prices = [...new Set(nums)].slice(0, 6);

  // 상세 내용: 엄마가 드래그해서 고른 글자가 있으면 그것, 없으면 상품 속성 목록
  let memo = clean(window.getSelection?.().toString());
  if (!memo) {
    const box = document.querySelector('[class*="attributes" i],[class*="param" i],[class*="props" i],#J_AttrUL,.attributes-list');
    memo = clean(box?.innerText);
  }
  memo = memo.slice(0, 2000);

  // 큰 상품 사진 주소 (최대 8장)
  const imgs = [];
  document.querySelectorAll('img').forEach(img => {
    const src = img.currentSrc || img.src;
    if (!src || !/^https?:/.test(src) || img.naturalWidth < 250) return;
    const big = src.replace(/_\d+x\d+(q\d+)?\.(jpg|png|webp).*$/i, '').replace(/\.webp$/i, '');
    if (!imgs.includes(big)) imgs.push(big);
  });

  // 상세 설명 사진 (참고용). 늦게 뜨는 사진은 data-src 같은 속성에 주소가 있어요.
  const detail = [];
  document.querySelectorAll('[id*="desc" i] img,[class*="desc" i] img,[id*="detail" i] img,[class*="detail" i] img').forEach(img => {
    let src = img.getAttribute('data-src') || img.getAttribute('data-ks-lazyload') || img.getAttribute('data-lazyload') || img.currentSrc || img.src || '';
    if (src.startsWith('//')) src = 'https:' + src;
    if (!/^https?:/.test(src) || /\.gif($|\?)|spaceball|blank/i.test(src)) return;
    if (img.naturalWidth && img.naturalWidth < 200) return;
    if (!detail.includes(src) && !imgs.includes(src)) detail.push(src);
  });

  return { name: name.slice(0, 200), prices, memo, images: imgs.slice(0, 8), detailImages: detail.slice(0, 30), link: location.href.split('#')[0] };
}
