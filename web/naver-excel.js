// 네이버 스마트스토어 "상품 일괄등록" 엑셀 만들기 (화면과 무관한 순수 함수 → 테스트 대상)
//
// 양식 출처: 스마트스토어센터 > 상품관리 > 상품 일괄등록 > 엑셀 양식 다운로드
//   ExcelSaveTemplate_20260324.xlsx (2026-12-19 사용자가 받아서 전달한 파일로 확인)
//   - 1행 구역 이름, 2행 항목 이름. 3~6행(필수 여부·예시·작성 가이드)은 "파일 업로드 시 삭제" 안내에 따라 넣지 않음.
//   - 필수: 카테고리코드, 상품명, 판매가(10원 단위), 재고수량, 대표이미지, 상세설명, 원산지코드
//   - 수입산이면 수입사 필수, 배송비 템플릿코드가 없으면 배송방법·택배사·배송비유형·반품/교환배송비,
//     A/S 템플릿코드가 없으면 A/S 전화번호·안내 필수.
// 양식이 바뀌면 NAVER_COLUMNS / NAVER_SECTIONS 만 새 양식에 맞춰 고쳐요.

import { detailBlocks } from './logic.js';

export const NAVER_COLUMNS = ["판매자 상품코드", "카테고리코드", "상품명", "상품상태", "판매가", "단위가격 사용여부", "표시용량", "표시단위", "총용량", "부가세", "관부가세", "재고수량", "옵션형태", "옵션명", "옵션값", "옵션가", "옵션 재고수량", "직접입력 옵션", "추가상품명", "추가상품값", "추가상품가", "추가상품 재고수량", "대표이미지", "추가이미지", "상세설명", "브랜드", "제조사", "제조일자", "유효일자", "원산지코드", "수입사", "복수원산지여부", "원산지 직접입력", "미성년자 구매", "배송비 템플릿코드", "배송방법", "택배사코드", "배송비유형", "기본배송비", "배송비 결제방식", "조건부무료-\n상품판매가 합계", "수량별부과-수량", "구간별-\n2구간수량", "구간별-\n3구간수량", "구간별-\n3구간배송비", "구간별-\n추가배송비", "반품배송비", "교환배송비", "지역별 차등 배송비", "별도설치비", "상품정보제공고시 템플릿코드", "상품정보제공고시\n품명", "상품정보제공고시\n모델명", "상품정보제공고시\n인증허가사항", "상품정보제공고시\n제조자", "A/S 템플릿코드", "A/S 전화번호", "A/S 안내", "판매자특이사항", "즉시할인 값\n(기본할인)", "즉시할인 단위\n(기본할인)", "모바일\n즉시할인 값", "모바일\n즉시할인 단위", "복수구매할인\n조건 값", "복수구매할인\n조건 단위", "복수구매할인\n값", "복수구매할인\n단위", "상품구매시 포인트\n지급 값", "상품구매시 포인트\n지급 단위", "텍스트리뷰 작성시\n지급 포인트", "포토/동영상 리뷰 작성시\n지급 포인트", "한달사용 텍스트리뷰\n작성시 지급 포인트", "한달사용\n포토/동영상리뷰 작성시 지급 포인트", "알림받기동의 고객 리뷰 작성 시 지급 포인트", "무이자\n할부 개월", "사은품", "판매자바코드", "구매평 노출여부", "구매평\n비노출사유", "알림받기 동의 고객 전용 여부", "ISBN", "ISSN", "독립출판", "출간일", "출판사", "글작가", "그림작가", "번역자명", "문화비 소득공제", "사이즈\n상품군", "사이즈\n사이즈명", "사이즈\n상세 사이즈", "사이즈 \n모델명"];
export const NAVER_SECTIONS = {"A1:Y1": "상품 기본정보", "Z1:AH1": "상품 주요정보", "AI1:AX1": "배송정보", "AY1:BC1": "상품정보제공고시", "BD1:BG1": "A/S, 특이사항", "BH1:BX1": "할인/혜택정보", "BY1:CO1": "기타 정보"};

// 양식의 배송방법 목록 값. 쉼표처럼 보이지만 "‚"(U+201A) 글자라 그대로 써야 함.
export const NAVER_SHIP_PARCEL = '택배\u201a 소포\u201a 등기';

/** 상품명: 100자, \ * ? " < > 금지 */
export const cleanName = s => String(s || '').replace(/[\\*?"<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
/** 판매자 상품코드: 30자, \ * ? " < > , 금지 */
export const cleanCode = s => String(s || '').replace(/[\\*?"<>,\s]/g, '').slice(0, 30);
/** 판매가: 10원 단위로 올림 */
export const price10 = n => Math.ceil((Number(n) || 0) / 10) * 10;
const plain = s => String(s || '').replace(/[\\*?"<>]/g, ' ').trim();
const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 사진 파일 이름: 상품코드_1.jpg … (엑셀의 대표이미지·추가이미지 칸에 이 이름을 씀) */
export const photoNames = (code, n) => Array.from({ length: Math.min(n, 10) }, (_, i) => `${code}_${i + 1}.jpg`);

/**
 * 상세설명 칸에 넣을 HTML (글만). 사진은 엑셀로는 넣을 수 없어서(외부 주소 필요) 등록 후 상세페이지 사진으로 바꿈.
 * 네이버 밖으로 나가는 링크·팝업은 쓰지 않음.
 */
export function naverDetailHtml(it) {
  const d = it.detail || {};
  const blocks = detailBlocks({ ...d, title: it.title }, []);
  const out = ['<div style="max-width:860px;margin:0 auto;font-size:16px;line-height:1.7;color:#222">'];
  for (const b of blocks) {
    if (b.type === 'head') out.push(`<h2 style="font-size:26px">${h(b.title)}</h2>${b.text ? `<p>${h(b.text)}</p>` : ''}`);
    if (b.type === 'feature') out.push(`<h3 style="margin-top:28px">POINT ${b.no}. ${h(b.title || '')}</h3><p>${h(b.text || '')}</p>`);
    if (b.type === 'specs') out.push(`<table style="width:100%;border-collapse:collapse;margin-top:28px">${b.rows.map(r => `<tr><th style="text-align:left;padding:8px;border:1px solid #ddd;background:#f6f6f6;width:30%">${h(r.k)}</th><td style="padding:8px;border:1px solid #ddd">${h(r.v)}</td></tr>`).join('')}</table>`);
    if (b.type === 'note') out.push(`<div style="margin-top:28px;padding:16px;background:#f6f7f9;border-radius:8px"><strong>${h(b.title)}</strong><p>${h(b.text).replace(/\n/g, '<br>')}</p></div>`);
  }
  out.push('</div>');
  return out.join('');
}

/** 한 번만 넣는 공통 값(설정)에서 빠진 것 → 고칠 말 목록 */
export function checkNaverSettings(c) {
  const p = [];
  if (!/^\d+$/.test(String(c.naverOriginCode || '').trim())) p.push({ key: 'naverOriginCode', text: '원산지코드(중국)를 넣어 주세요.' });
  if (!String(c.naverImporter || '').trim()) p.push({ key: 'naverImporter', text: '수입사 이름을 넣어 주세요.' });
  if (!String(c.naverShipTemplate || '').trim()) {
    if (!String(c.naverCourier || '').trim()) p.push({ key: 'naverCourier', text: '택배사코드를 넣어 주세요.' });
    if (!(Number(c.naverReturnFee) >= 10)) p.push({ key: 'naverReturnFee', text: '반품 배송비를 넣어 주세요.' });
    if (!(Number(c.naverExchangeFee) >= 10)) p.push({ key: 'naverExchangeFee', text: '교환 배송비를 넣어 주세요.' });
  }
  if (!String(c.naverAsTemplate || '').trim()) {
    if (!/^[\d+-]{4,20}$/.test(String(c.naverAsPhone || '').trim())) p.push({ key: 'naverAsPhone', text: '문의 전화번호를 숫자와 - 로 넣어 주세요.' });
    if (!String(c.naverAsInfo || '').trim()) p.push({ key: 'naverAsInfo', text: '문의 안내 문구를 넣어 주세요.' });
  }
  if (!(Number(c.naverStock) >= 1)) p.push({ key: 'naverStock', text: '재고 수량을 1 이상으로 넣어 주세요.' });
  return p;
}

/** 상품 하나가 엑셀에 들어갈 수 있는지 → 고칠 말 목록 (빈 목록이면 준비 끝) */
export function checkNaverItem(it, photoCount) {
  const p = [];
  if (it.level === 'red') p.push('판매 불가 상품이라 넣을 수 없어요.');
  if (!/^\d{8}$/.test(String(it.naverCat || ''))) p.push('카테고리를 골라 주세요.');
  if (!cleanName(it.title)) p.push('상품명이 비어 있어요.');
  const pr = price10(it.naverPrice);
  if (pr < 10 || pr > 999999990) p.push('판매가를 확인해 주세요.');
  if (!photoCount) p.push('상품 사진을 한 장 이상 넣어 주세요.');
  return p;
}

/** 상품 하나 → 엑셀 한 줄 (NAVER_COLUMNS 순서) */
export function naverRow(it, c, photoCount) {
  const code = cleanCode(it.code || `GH${it.id}`);
  const names = photoNames(code, photoCount);
  const tpl = String(c.naverShipTemplate || '').trim();
  const asTpl = String(c.naverAsTemplate || '').trim();
  const v = {
    '판매자 상품코드': code,
    '카테고리코드': String(it.naverCat),
    '상품명': cleanName(it.title),
    '상품상태': '신상품',
    '판매가': price10(it.naverPrice),
    '부가세': '과세상품',
    // 출고지가 해외 주소일 때만 필수. 판매가에 관부가세를 넣어 계산했으면 "관부가세 포함"
    '관부가세': it.dutyKrw > 0 ? '관부가세 포함' : '부과 대상 아님',
    '재고수량': Number(c.naverStock) || 1,
    '대표이미지': names[0] || '',
    '추가이미지': names.slice(1).join('\n'),
    '상세설명': naverDetailHtml(it),
    '원산지코드': String(c.naverOriginCode || '').trim(),
    '수입사': plain(c.naverImporter),
    '복수원산지여부': 'N',
    '미성년자 구매': 'Y',
    '배송비 템플릿코드': tpl,
    '배송방법': tpl ? '' : NAVER_SHIP_PARCEL,
    '택배사코드': tpl ? '' : String(c.naverCourier || '').trim(),
    '배송비유형': tpl ? '' : '무료',
    '반품배송비': tpl ? '' : price10(c.naverReturnFee),
    '교환배송비': tpl ? '' : price10(c.naverExchangeFee),
    'A/S 템플릿코드': asTpl,
    'A/S 전화번호': asTpl ? '' : String(c.naverAsPhone || '').trim(),
    'A/S 안내': asTpl ? '' : plain(c.naverAsInfo),
    '판매자특이사항': plain(it.detail?.shipping || ''),
  };
  return NAVER_COLUMNS.map(k => (k in v ? v[k] : ''));
}

/** 엑셀 1~2행 + 구역 합치기 정보 */
export function naverSheet(rows) {
  const head1 = NAVER_COLUMNS.map(() => '');
  const col = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  for (const [range, name] of Object.entries(NAVER_SECTIONS)) head1[col(range.split(':')[0])] = name;
  return { rows: [head1, NAVER_COLUMNS, ...rows], merges: Object.keys(NAVER_SECTIONS), headRows: 2 };
}

/** 카테고리 찾기: 상품명 낱말과 카테고리 이름이 많이 겹치는 순서로 */
export function suggestCategories(cats, text, limit = 6) {
  const words = String(text || '').toLowerCase().split(/[\s,/()·\-[\]]+/).filter(w => w.length >= 2);
  if (!words.length) return [];
  const scored = [];
  for (const [id, path] of cats) {
    const parts = path.toLowerCase().split('>');
    const leaf = parts.at(-1); let s = 0;
    // 한국어 상품명은 보통 마지막 낱말이 "무슨 물건인지"라서 뒤 낱말일수록 무겁게 봄
    words.forEach((w, i) => {
      const wt = 1 + i;
      if (leaf.includes(w)) s += 3 * wt;
      else if (w.includes(leaf)) s += 2 * wt;
      else if (parts.slice(0, -1).some(p => p.includes(w))) s += wt;
    });
    if (s) scored.push([s, id, path]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[2].length - b[2].length).slice(0, limit).map(([, id, path]) => ({ id, path }));
}
