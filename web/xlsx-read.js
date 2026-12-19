// 엑셀(.xlsx)·CSV 파일 읽기 (외부 라이브러리 없음). 첫 번째 시트를 글자 표(행 배열)로 돌려줌.
// 압축 풀기는 브라우저(와 Node 18+)에 들어 있는 DecompressionStream('deflate-raw')을 씀.

const td = new TextDecoder();

async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** zip 안의 파일 목록 → { 이름: async () => Uint8Array } */
export function unzip(buf) {
  const b = new Uint8Array(buf); const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not-zip');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const files = {};
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true); const size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true); const xl = v.getUint16(p + 30, true); const cl = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true);
    const name = td.decode(b.subarray(p + 46, p + 46 + nl));
    files[name] = async () => {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      const raw = b.subarray(start, start + size);
      if (method === 0) return raw;
      if (method === 8) return inflate(raw);
      throw new Error('zip-method');
    };
    p += 46 + nl + xl + cl;
  }
  return files;
}

const ent = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, k) => {
  const map = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
  if (map[k.toLowerCase()]) return map[k.toLowerCase()];
  return String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const texts = xml => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => ent(m[1])).join('');
const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

/** 파일 종류 알아보기: 'xlsx' | 'locked'(비밀번호 걸린 엑셀·옛 .xls) | 'csv' */
export function sniff(buf) {
  const b = new Uint8Array(buf.slice ? buf.slice(0, 8) : buf);
  if (b[0] === 0x50 && b[1] === 0x4b) return 'xlsx';
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'locked';
  return 'csv';
}

export async function readXlsx(buf) {
  const z = unzip(buf);
  const get = async name => (z[name] ? td.decode(await z[name]()) : '');
  const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1]));
  // 첫 번째 시트 찾기
  let sheet = 'xl/worksheets/sheet1.xml';
  const wb = await get('xl/workbook.xml');
  const rid = wb.match(/<(?:\w+:)?sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  if (rid) {
    const rels = await get('xl/_rels/workbook.xml.rels');
    const t = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => m[0]).find(r => r.includes(`Id="${rid}"`))?.match(/Target="([^"]+)"/)?.[1];
    if (t) sheet = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
  }
  if (!z[sheet]) sheet = Object.keys(z).find(k => /^xl\/worksheets\/[^/]+\.xml$/.test(k)) || sheet;
  const xml = await get(sheet);
  const rows = [];
  for (const rm of xml.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const r = [];
    for (const cm of (rm[1] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const attrs = cm[1]; const inner = cm[2] || '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1]; const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const i = ref ? colIdx(ref) : r.length;
      const vv = inner.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      let val = '';
      if (type === 's') val = shared[Number(vv)] ?? '';
      else if (type === 'inlineStr') val = texts(inner);
      else if (vv !== undefined) val = ent(vv);
      r[i] = val;
    }
    rows.push(Array.from(r, x => x ?? ''));
  }
  return rows;
}

/** CSV (UTF-8, 안 되면 EUC-KR) */
export function readCsv(buf) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('euc-kr').decode(buf); }
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** 파일 → 표. 비밀번호 걸린 파일이면 Error('locked') */
export async function readTable(buf) {
  const kind = sniff(buf);
  if (kind === 'locked') throw new Error('locked');
  return kind === 'xlsx' ? readXlsx(buf) : readCsv(buf);
}
