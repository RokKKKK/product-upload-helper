// 상세페이지 미리보기(HTML)와 긴 사진으로 저장(캔버스)
// 폭 860px 기준 (네이버·쿠팡 상세 이미지에 흔히 쓰는 폭)
const W = 860, PAD = 64;
const C = { bg: '#ffffff', ink: '#22262d', sub: '#5b6370', soft: '#f3f5f8', line: '#e3e6ea', acc: '#3a67ad' };
const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function detailHtml(blocks) {
  return `<div class="dp">${blocks.map(b => {
    if (b.type === 'head') return `<div class="dp-head"><h3>${esc(b.title)}</h3>${b.text ? `<p>${esc(b.text)}</p>` : ''}</div>`;
    if (b.type === 'photo') return `<img class="dp-photo" src="${esc(b.src)}" alt="">`;
    if (b.type === 'feature') return `<div class="dp-feat"><span>POINT ${b.no}</span><h4>${esc(b.title)}</h4>${b.text ? `<p>${esc(b.text)}</p>` : ''}</div>`;
    if (b.type === 'specs') return `<div class="dp-specs"><h4>상품 정보</h4>${b.rows.map(r => `<div><span>${esc(r.k)}</span><span>${esc(r.v)}</span></div>`).join('')}</div>`;
    if (b.type === 'note') return `<div class="dp-note"><h4>${esc(b.title)}</h4><p>${esc(b.text)}</p></div>`;
    return '';
  }).join('')}</div>`;
}

// 한국어는 글자 단위로 줄바꿈 (단어 단위 우선)
function wrap(ctx, text, max) {
  const out = []; let line = '';
  for (const word of String(text).split(/(\s+)/)) {
    if (ctx.measureText(line + word).width <= max) { line += word; continue; }
    if (line.trim()) out.push(line.trim());
    line = '';
    for (const ch of word.trimStart()) {
      if (ctx.measureText(line + ch).width > max) { out.push(line); line = ''; }
      line += ch;
    }
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

// 두 번 그림: 처음엔 높이만 재고, 다음에 실제로 그림
export async function detailCanvas(blocks) {
  const imgs = await Promise.all(blocks.map(b => (b.type === 'photo' ? loadImg(b.src).catch(() => null) : null)));
  const run = (ctx, draw) => {
    let y = 0;
    const text = (t, size, weight, color, gap, x = PAD, max = W - PAD * 2, align = 'left') => {
      ctx.font = `${weight} ${size}px ${FONT}`;
      const lh = Math.round(size * 1.5);
      for (const l of wrap(ctx, t, max)) {
        if (draw) { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(l, align === 'center' ? W / 2 : x, y + size); }
        y += lh;
      }
      y += gap;
    };
    const box = (h, color) => { if (draw) { ctx.fillStyle = color; ctx.fillRect(PAD, y, W - PAD * 2, h); } };
    blocks.forEach((b, i) => {
      if (b.type === 'head') { y += 88; text(b.title, 44, 800, C.ink, 20, PAD, W - PAD * 2, 'center'); if (b.text) text(b.text, 24, 400, C.sub, 0, PAD, W - PAD * 2, 'center'); y += 72; }
      if (b.type === 'photo' && imgs[i]) {
        const im = imgs[i]; const h = Math.round(im.height * (W / im.width));
        if (draw) ctx.drawImage(im, 0, y, W, h); y += h;
      }
      if (b.type === 'feature') {
        y += 72; text(`POINT ${b.no}`, 20, 700, C.acc, 8, PAD, W, 'center');
        text(b.title, 36, 800, C.ink, 14, PAD, W - PAD * 2, 'center');
        if (b.text) text(b.text, 24, 400, C.sub, 0, PAD + 20, W - PAD * 2 - 40, 'center');
        y += 56;
      }
      if (b.type === 'specs') {
        y += 64; text('상품 정보', 30, 800, C.ink, 20);
        b.rows.forEach(r => {
          const top = y; if (draw) { ctx.fillStyle = C.line; ctx.fillRect(PAD, y, W - PAD * 2, 1); }
          y += 18; const save = y;
          text(r.k, 22, 600, C.sub, 0, PAD + 8, 180);
          const kH = y; y = save; text(r.v, 22, 400, C.ink, 0, PAD + 220, W - PAD * 2 - 228);
          y = Math.max(y, kH) + 18; void top;
        });
        if (draw) { ctx.fillStyle = C.line; ctx.fillRect(PAD, y, W - PAD * 2, 1); }
        y += 40;
      }
      if (b.type === 'note') {
        y += 24; const start = y;
        const probe = document.createElement('canvas').getContext('2d'); probe.font = `400 21px ${FONT}`;
        const h = 36 + 26 * 1.5 + 12 + wrap(probe, b.text, W - PAD * 2 - 64).length * Math.round(21 * 1.5) + 36;
        box(h, C.soft); y = start + 36;
        text(b.title, 26, 700, C.ink, 12, PAD + 32, W - PAD * 2 - 64);
        text(b.text, 21, 400, C.sub, 0, PAD + 32, W - PAD * 2 - 64);
        y = start + h + 24;
      }
    });
    return y + 48;
  };
  const measure = document.createElement('canvas').getContext('2d');
  const H = run(measure, false);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  run(ctx, true);
  return cv;
}
