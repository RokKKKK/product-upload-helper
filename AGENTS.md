# 상품 등록 도우미 (해외 구매대행)

어머니가 쓰시는 단계형 도구. 첫 화면은 상품 관리 홈(올릴 상품·네이버/쿠팡 올림 수, 최근 상품). 타오바오 상품 정보를 넣으면 → 상품 확인 질문 → 신호등 판정 → 마진 계산 → ChatGPT 붙여넣기로 상품명·태그·상세 문구 받기 → 상세페이지 만들기(타오바오 설명 사진 참고, 내 사진 + 문구 → 860px JPG 저장) → 목록 저장 → 네이버·쿠팡에 직접 올리도록 복사 안내, 판매처별 "올렸어요" 표시. 네이버는 여러 상품을 "상품 일괄등록" 엑셀 + 사진 묶음(zip)으로 한 번에 올릴 수 있음.

## 원칙
- 화면: 한 화면 한 가지 일, 본문 18px 이상, 버튼 높이 48px 이상, 주 버튼 하나만 강조, 영어·전문용어 금지, 오류는 "무슨 일 + 뭘 누르면 되는지" 한 문장.
- AI 비용 0원: 프로그램이 AI를 직접 부르지 않음. ChatGPT용 질문을 복사 → 어머니가 붙여 넣고 → 답을 다시 붙여 넣으면 `parseAnswer`가 읽음.
- 판정이 불확실하면 절대 판매 가능(green)으로 두지 않음. 규칙과 ChatGPT 중 더 엄격한 쪽을 따름.
- 판정 규칙·수수료·배송비는 코드에 넣지 않음.

## 구조 (빌드 없음, 순수 HTML·JS 모듈)
- `web/index.html`, `web/style.css` — 화면 틀과 디자인 토큰(토스형, 강조색 하나)
- `web/app.js` — 화면(단계)과 동작
- `web/detail.js` — 상세페이지 미리보기(HTML)와 사진 저장(canvas, 가로 860px)
- `web/naver-excel.js` — 네이버 상품 일괄등록 엑셀 한 줄 만들기·빠진 값 확인·카테고리 찾기 (양식 출처는 파일 위 주석)
- `web/naver-categories.json` — 네이버 카테고리 번호·이름 4,290개 (사용자 제공 "판매옵션 가이드" 엑셀에서 추출, 전체 목록은 아님)
- `web/xlsx.js` — 라이브러리 없이 .xlsx·.zip 만들기
- `web/photodb.js` — 상품 사진 보관(IndexedDB)
- `web/logic.js` — 판정·마진·ChatGPT 질문/답 처리 (화면과 무관, 테스트 대상)
- `web/rules.yaml` — **판정 규칙 파일**. 개발자가 아니어도 수정 가능. 출처(source)는 Phase 0에서 공식 자료로 채울 예정
- `web/settings.json` — 환율·수수료·배송비 기본값(예시값). 화면의 설정에서 바꾼 값은 브라우저에 저장
- `web/vendor/js-yaml.js` — YAML 읽기 라이브러리(4.1.0)
- `extension/` — 크롬 확장 "상품 담기". `extract.js`가 엄마가 연 타오바오 화면 하나만 읽고, `#import=` 로 도우미에 넘김. 설치는 `extension/설치방법.md`
- `.github/workflows/deploy.yml` — main에 올리면 테스트 후 `web/`을 GitHub Pages로 배포

## 실행
```bash
npm install
npm start        # http://localhost:5173
```

## 테스트
```bash
npm test         # 판정 샘플 10개, 마진, ChatGPT 답 읽기
```

## 배포
GitHub 저장소 Settings → Pages → Source를 "GitHub Actions"로 두면, main에 push할 때마다 자동 배포돼요.
배포 주소가 정해지면 `extension/config.js`의 `APP_URL`을 바꿔요.
```bash
git push origin main
```

## 아직 아닌 것 (다음 단계)
- 저장은 브라우저(localStorage)에만 됨 → Supabase로 이전 예정
- 확장은 가짜 타오바오 화면으로만 시험함. 실제 타오바오에서 이름·가격을 잘 읽는지 확인 필요
- 주문 알림·API 등록: 네이버 커머스API·쿠팡 Wing 키와 키를 보관할 서버가 필요(브라우저에 키 금지)
- 타오바오 사진은 참고만. 남의 사진을 그대로 쓰지 않도록 화면에 안내함
- 네이버 엑셀: 실제 판매자센터에 올려 본 적 없음. 사진은 "이미지 업로드 후 파일명" 방식, 상세설명은 글만. 옵션·단위가격·상품정보제공고시는 비움
- 쿠팡 대량등록 엑셀(쿠팡 양식 필요), 환율 자동, 3-B 잘 팔리는 상품부터
- rules.yaml·settings.json 값은 초안. 법령·관세청·네이버·쿠팡 공식 자료로 확인 필요
