// 상품 사진 보관함 (브라우저 IndexedDB). 사진은 커서 localStorage 대신 여기에 상품 번호별로 둠.
const DB = 'gh-photos'; const ST = 'photos';
let dbp = null;
function open() {
  if (!dbp) dbp = new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(ST, mode); const req = fn(t.objectStore(ST));
    t.oncomplete = () => ok(req?.result); t.onerror = () => no(t.error);
  });
}
export const photos = {
  /** 상품 번호 → 사진(dataURL) 목록 */
  get: async id => { try { return (await tx('readonly', s => s.get(id))) || []; } catch { return []; } },
  set: (id, list) => tx('readwrite', s => s.put(list, id)).catch(() => false),
  del: id => tx('readwrite', s => s.delete(id)).catch(() => false),
};
/** dataURL → 파일 바이트 */
export function dataUrlBytes(u) {
  const b = atob(String(u).split(',')[1] || ''); const a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
}
