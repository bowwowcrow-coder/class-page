/**
 * 수업 페이지 · 여러 수업과 학급을 한 곳에서 (구글 시트 + Apps Script)
 * 4단계: 로그인(휴대폰 번호 확인 → PIN) + 홈 + 공지 / 레퍼런스 / 과제 제출·수정 + 교사 화면(현황, 모아보기, 평가표, 공지·레퍼런스·과제 만들기, 채점, 점수 공개·확인)
 *
 * 처음 설치하거나 코드를 바꾼 뒤
 *  1) 처음 설치할 때만: 편집기 위쪽 드롭다운에서 setup 선택 후 ▷ 실행 (드라이브 권한 승인 포함)
 *     이후 업데이트 때는 새 버전을 배포하고 웹앱에 한 번 접속하면 시트가 자동으로 맞춰진다
 *  2) 시트 메뉴 [수업 관리] > 교사 비밀번호 설정
 *  3) [학생] 시트에 학번, 이름, (필요하면 수업), 확인코드(학생 휴대폰 번호 뒤 4자리) 입력
 *  4) 배포 > 배포 관리 > 새 버전으로 배포
 */

// 앱 이름, 학교 이름, 학번 구조 같은 값은 코드가 아니라 [설정] 시트에 둔다.
// 시트 메뉴 [수업 관리] > 설정 도우미에서 바꾸며, 아래는 값이 비어 있을 때 쓰는 기본값이다.
const DEFAULTS = { title: '수업 페이지', school: '', tab: '', codeLabel: '휴대폰 번호 뒤 4자리', codeHint: '숫자 4자리', idShape: '1,2,2', accent: '', tint: '', themeCss: '', refsLabel: '자료' };
const CFG_KEYS = { title: '앱 이름', school: '학교 이름', tab: '탭 이름', codeLabel: '본인 확인 이름', codeHint: '본인 확인 안내', idShape: '학번 구조', accent: '포인트 색', tint: '배경 색감', themeCss: '화면 색 CSS', refsLabel: '자료 탭 이름' };
const CFG_HELP = {
  title: '로그인 화면과 상단에 보이는 이름', school: '로그인 화면 제목 위에 작게 보이는 글 (비워도 됨)',
  tab: '브라우저 탭 이름. 폰 홈 화면 아이콘에는 첫 글자가 들어간다 (비우면 앱 이름)',
  codeLabel: '처음 PIN을 만들 때 본인 확인에 쓰는 값의 이름 ([학생] 시트의 확인코드 열)', codeHint: '본인 확인 칸에 흐리게 보이는 안내',
  idShape: '학번의 자릿수: 학년,반,번호. 예) 10712 형식이면 1,2,2 / 1712 형식이면 1,1,2',
  accent: '버튼·링크 색 (설정 도우미의 색 원판에서 고른 값. 비우면 기본 파랑)', tint: '배경에 도는 색감 (비우면 기본 회색)',
  themeCss: '위 두 색으로 설정 도우미가 계산해 둔 값. 직접 고치지 마세요',
  refsLabel: '수업의 세 번째 탭 이름 (예: 자료, 레퍼런스, 링크). 넣은 자료가 없는 수업에서는 학생에게 이 탭이 보이지 않는다'
};
// 설정 도우미가 생기기 전부터 쓰던 시트는 예전에 보이던 그대로 이어 간다
const LEGACY = { school: '인천디자인고등학교', tab: '쉅', refsLabel: '레퍼런스' };
const SCHEMA_VERSION = '23';            // 시트 구조가 바뀌는 업데이트마다 올린다 → 첫 접속 때 setup이 자동으로 돈다
const TZ = 'Asia/Seoul';
const SHEET = { TRIPS: '체험학습', CHECKS: '체크', COURSES: '수업', STUDENTS: '학생', NOTICES: '공지', REFS: '레퍼런스', TASKS: '과제', SUBS: '제출', GRADES: '채점', ALLOW: '허용', LOG: '로그', CONFIG: '설정', START: '시작하기', SURVEYS: '설문', ANSWERS: '응답', MEMES: '메인짤', ATTEND: '출결', VIBE: '바이브코딩', CH: '챌린지', CHPIN: '챌린지 PIN' };

const PIN_LENGTH = 4;          // PIN 자릿수
const MAX_FAILS = 5;           // 연속 오류 허용 횟수
const T_MAX_FAILS = 15;        // 교사 비밀번호 (발표 때 여럿이 틀려도 바로 잠기지 않게)
const LOCK_MINUTES = 10;       // 잠금 시간(분)
const SESSION_SECONDS = 21600; // 로그인 유지 6시간
const MB = 1024 * 1024;
const LIMIT = { image: 8 * MB, pdf: 10 * MB, file: 25 * MB, thumb: 1 * MB, text: 20000 };
const TEXT_MAX = 3000;         // 글 칸 최대 글자 수 // 파일 하나의 최대 크기

const COURSE_HEADERS = ['수업ID', '수업명', '종류', '대상', '자동 배정 반', '사용'];
const STUDENT_HEADERS = ['학번', '이름', '수업', '확인코드', 'PIN해시', '솔트', '실패횟수', '잠금해제시각', 'PIN설정일시', '최근로그인', '특이사항', '현장실습 총점', '체험학습 사용일(11/30까지)'];
const NOTICE_HEADERS = ['작성일', '수업', '제목', '내용', '대상 반', '고정', '게시', '첨부'];
const REF_HEADERS = ['수업', '분류', '제목', '설명', '링크', '게시', '이미지'];
const TASK_HEADERS = ['과제ID', '수업', '제목', '설명', '정시마감', '최종마감', '게시', '제출 칸', '모아보기 공개', '모아보기 이름', '배점', '점수 공개', '체크 항목', '현장실습 배점'];
// 체크 항목: 학생이 올리지 않고 선생님이 항목마다 '냈다'를 표시하는 과제 (예: 실물 작품)
const CHECK_HEADERS = ['과제ID', '학번', '이름', '체크', '수정일시'];
const CHECK_MAX = 20;
// 교외체험학습: 학생이 칸을 채우면 학교 양식(신청서·결과보고서)에 그대로 들어간다
const TRIP_HEADERS = ['신청ID', '수업', '학번', '이름', '구분', '상태', '시작', '끝', '일수', '신청 내용', '보고 내용', '신청일시', '보고일시', '처리일시', '메모'];
const TR = { ID: 0, COURSE: 1, SID: 2, NAME: 3, KIND: 4, STATE: 5, FROM: 6, TO: 7, DAYS: 8, APP: 9, REP: 10, AT: 11, RAT: 12, DONE: 13, MEMO: 14 };
const TRIP_FORMS = ['현장체험학습', '친·인척 방문', '가족동반 여행', '고적 답사 및 향토 행사 참여', '기타'];
const TRIP_YEAR_LIMIT = 19; // 본교 학칙 출석인정 기간 (연간)
// 앱 밖에서 이미 쓴 체험학습 일수: 선생님이 학생마다 11/30(월)까지 쓴 날을 넣어 두면, 12/1부터 시작하는 체험학습은 그 위에 자동으로 쌓인다
const TRIP_BASE_UNTIL = '2026-11-30', TRIP_BASE_YEAR = 2026;
const SIG_MAX = 20000; // 서명 그림(data URL) 한 장 최대 글자 수
const SUB_HEADERS = ['과제ID', '학번', '이름', '제출일시', '최초제출일시', '상태', '지연일', '횟수', '폴더ID', 'ZIP', '썸네일', '파일', '대체'];
const GRADE_HEADERS = ['과제ID', '학번', '이름', '등급', '점수', '채점일시', '메모', '확인일시', '확인점수', '비공개 메모'];
const ALLOW_HEADERS = ['과제ID', '학번', '허용일시'];
const LOG_HEADERS = ['일시', '학번', '이름', '동작', '상세'];
const SURVEY_HEADERS = ['설문ID', '수업', '제목', '설명', '익명', '문항', '응답 받기', '마감', '게시', '참여'];
const ANSWER_HEADERS = ['설문ID', '학번', '이름', '응답일시', '응답'];
const ATTEND_HEADERS = ['날짜', '수업', '학번', '이름', '유형', '구분', '교시', '사유', '나이스 입력', '수정일시', '인정 사유', '받은 서류', '서류 직접', '서류 사진'];
const MEME_HEADERS = ['짤ID', '학번', '이름', '올린일시', '문구', '상태', '호수', '파일ID', '썸네일', '투표', '이름 공개'];
const C = { ID: 0, NAME: 1, COURSES: 2, CODE: 3, HASH: 4, SALT: 5, FAILS: 6, LOCK: 7, SETAT: 8, LAST: 9, NOTE: 10, FIELD: 11, TRIPBASE: 12 };
const S = { TASK: 0, ID: 1, NAME: 2, AT: 3, FIRST: 4, STATE: 5, LATE: 6, COUNT: 7, FOLDER: 8, ZIP: 9, THUMB: 10, FILES: 11, ALT: 12 };

// 학생 특이사항. 현장실습·취업은 평가 과제를 '대체과제'로 낸다(형식·개수 제한 없음, 파일명 끝에 대체과제).
const STATUS_LIST = ['현장실습', '취업', '위탁', '특수'];
const ALT_STATUS = ['현장실습', '취업'];
const AWAY_STATUS = ['현장실습', '취업', '위탁']; // 수업에 나오지 않는 학생: 현황판에서 흐리게
const QUIET_STATUS = ['특수'];                    // 현황판·평가표에는 드러내지 않고 학생 창 안에서만 보인다
const ALT_SLOTS = [{ name: '대체과제', kind: 'file', min: 1, max: 20 }];
function statusOf_(v) { const s = String(v[C.NOTE] || '').trim(); return STATUS_LIST.indexOf(s) >= 0 ? s : ''; }
function boardNote_(status) { return QUIET_STATUS.indexOf(status) >= 0 ? '' : status; }
/** 이 학생이 이 과제를 대체과제로 내는가: 현장실습·취업 학생의 평가 과제 */
function isAlt_(task, status) { return ALT_STATUS.indexOf(status) >= 0 && task.scale.length > 0 && task.slots.length > 0; }
const G = { TASK: 0, ID: 1, NAME: 2, GRADE: 3, POINTS: 4, AT: 5, MEMO: 6, CONF: 7, CONFP: 8, PRIV: 9 };
const CHAR_SLOTS = '이미지|이미지|1|5; 설정집|PDF|1|1';
const CHAR_SCALE = 'A:20, B:17, C:14, D:11, E:7, 미제출:4';
const CHAR_DESC = '캐릭터 전신 이미지와\n이름, 성격 등을 정리한 설정집 제출';
const CHAR_DESC_OLD = '캐릭터 전체 모습이 보이는 이미지(여러 장 가능)와 세계관·이름·성격을 담은 설정집 PDF 1개를 제출합니다.';

/* ───────────── 웹앱 진입 ───────────── */

function doGet(e) {
  autoSetup_();
  rememberUrl_();
  const c = cfg_();
  let main = null;
  try { memeTick_(); main = memeMain_(); } catch (e) { console.error('메인 짤: ' + e); } // 짤이 말썽이어도 로그인 화면은 떠야 한다
  const pad = function (n, w) { let s = String(n); while (s.length < w) s = '0' + s; return s; };
  const t = HtmlService.createTemplateFromFile('Index');
  t.appTitle = c.title;
  t.appSub = c.school;
  t.codeLabel = c.codeLabel;
  t.codeHint = c.codeHint;
  t.idLen = c.id.len;
  t.idHint = '예: ' + pad(1, c.id.g) + pad(7, c.id.c) + pad(12, c.id.n);
  t.refsLabel = c.refsLabel;
  t.memeSrc = main ? main.src : '';
  t.memeCaption = main ? main.caption : '';
  t.memeIssue = main ? main.issue + '호' : '';
  t.memeCredit = main ? main.credit : '';
  t.themeCss = c.themeCss;               // 설정 도우미에서 고른 화면 색 (검증된 색 변수만)
  t.loginNote = PropertiesService.getScriptProperties().getProperty('LOGIN_NOTE') || ''; // 체험용 사본에서만 채워진다
  // 따로 세운 사이트(Cloudflare)가 화면을 받아 갈 때: 완성된 HTML을 글자로 돌려준다
  if (e && e.parameter && e.parameter.raw === '1') {
    return ContentService.createTextOutput(t.evaluate().getContent()).setMimeType(ContentService.MimeType.TEXT);
  }
  return t.evaluate()
    .setTitle(c.tab)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * 따로 세운 사이트에서 부르는 창구. 본문: {"fn":"apiXxx","args":[...]} → {"v": 결과} 또는 {"err": 메시지}
 * 이름이 api로 시작하는 함수만 부를 수 있다 (설정·초기화 같은 관리 함수는 막는다).
 */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = String(req.fn || '');
    const f = /^api[A-Z][A-Za-z0-9]*$/.test(fn) ? globalThis[fn] : null;
    if (typeof f !== 'function') throw new Error('없는 기능입니다: ' + fn);
    autoSetup_();
    const args = Array.isArray(req.args) ? req.args : [];
    // 체험용 교사 계정: 화면은 그대로 보되, 저장은 막고 점수·출결 같은 학생 정보는 가린다
    if (/^apiTeacher/.test(fn) && fn !== 'apiTeacherLogin' && isDemo_(args[0])) {
      if (DEMO_READ.indexOf(fn) < 0) out = { v: fail_('체험용 계정이라 저장되지 않아요. 화면만 둘러봐 주세요.') };
      else out = { v: anonDeep_(demoMask_(fn, f.apply(null, args))) };
    } else if (!/^apiTeacher/.test(fn) && demoStudentCall_(fn, args)) {
      out = { v: anonDeep_(f.apply(null, args)) }; // 체험 학생 화면도 다른 학생 이름·학교 이름을 가린다
    } else out = { v: f.apply(null, args) };
    // 발표 화면(?anon=1)에서 부른 것: 어떤 계정이든 학생 이름·학교 이름을 가린다
    if (req.anon && out && out.v !== undefined) out = { v: anonDeep_(out.v) };
  } catch (err) {
    out = { err: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** 웹앱 주소(/exec)는 배포된 웹앱이 열릴 때에만 정확히 알 수 있다. 처음 열릴 때 적어 두고 설정 도우미가 QR로 보여 준다. */
const WEB_URL_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[^\/\s]+\/|macros\/)s\/[A-Za-z0-9_\-]+\/exec$/;
function rememberUrl_() {
  try {
    const url = String(ScriptApp.getService().getUrl() || '');
    const props = PropertiesService.getScriptProperties();
    if (WEB_URL_RE.test(url) && props.getProperty('WEB_URL') !== url) props.setProperty('WEB_URL', url);
  } catch (e) { /* 주소를 못 얻어도 화면은 열려야 한다 */ }
}

/* ───────────── 설정 ───────────── */

let CFG_MEMO = null; // 한 번의 실행 안에서는 시트를 다시 읽지 않는다

/** [설정] 시트의 값을 읽는다. 비어 있으면 기본값. 5분 동안 캐시한다. */
function cfg_() {
  if (CFG_MEMO) return CFG_MEMO;
  const cache = CacheService.getScriptCache();
  let raw = null;
  try { raw = JSON.parse(cache.get('cfg') || 'null'); } catch (e) {}
  if (!raw) {
    raw = {};
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET.CONFIG);
    if (sh && sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { raw[String(r[0]).trim()] = r[1]; });
    }
    try { cache.put('cfg', JSON.stringify(raw), 300); } catch (e) {}
  }
  const get = function (k) { const v = raw[CFG_KEYS[k]]; return v === undefined || v === null || String(v).trim() === '' ? DEFAULTS[k] : v; };
  const nums = String(get('idShape')).split(/[^0-9]+/).filter(String).map(Number);
  const s = nums.length === 3 && nums.every(function (n) { return n >= 1 && n <= 4; }) ? nums : [1, 2, 2];
  const hex = function (v) { v = String(v).trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : ''; };
  const css = String(get('themeCss'));
  CFG_MEMO = {
    accent: hex(get('accent')), tint: hex(get('tint')),
    refsLabel: String(get('refsLabel')).trim().slice(0, 8) || DEFAULTS.refsLabel,
    themeCss: safeThemeCss_(css),
    title: String(get('title')).trim(), school: String(get('school')).trim(),
    tab: String(get('tab')).trim() || String(get('title')).trim(),
    codeLabel: String(get('codeLabel')).trim(), codeHint: String(get('codeHint')).trim(),
    id: { g: s[0], c: s[1], n: s[2], len: s[0] + s[1] + s[2], prefix: s[0] + s[1] } // 학번 구조: 학년·반·번호 자릿수
  };
  return CFG_MEMO;
}

/** 화면 색 CSS는 색 변수 선언만 들어 있어야 한다. 그 밖의 글자가 섞여 있으면 통째로 버린다. */
function safeThemeCss_(css) {
  css = String(css || '').trim();
  if (!css || css.length > 4000) return '';
  if (!/^[a-z0-9#(),.%:;{}@\-\s]+$/i.test(css)) return '';
  if (!/^(:root\{|@media \(prefers-color-scheme: dark\)\{)/.test(css) || /url|import|expression/i.test(css)) return '';
  return css;
}

/** 설정 값을 [설정] 시트에 적는다. changes: { title: '...', school: '...' } */
function saveCfg_(changes) {
  const sh = sheet_(SHEET.CONFIG);
  const last = sh.getLastRow();
  const keys = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]).trim(); });
  Object.keys(changes).forEach(function (k) {
    if (!CFG_KEYS[k]) return;
    let at = keys.indexOf(CFG_KEYS[k]);
    if (at < 0) { keys.push(CFG_KEYS[k]); at = keys.length - 1; sh.getRange(at + 2, 1, 1, 3).setValues([[CFG_KEYS[k], '', CFG_HELP[k]]]); }
    sh.getRange(at + 2, 2).setValue(changes[k]);
  });
  CacheService.getScriptCache().remove('cfg');
  CFG_MEMO = null;
}

/** 학번을 학년·반·번호로 나눈다. 자릿수는 [설정]의 학번 구조를 따른다. */
function idParts_(id) {
  const s = cfg_().id;
  return { grade: Number(id.substr(0, s.g)), cls: Number(id.substr(s.g, s.c)), num: Number(id.substr(s.g + s.c)), prefix: id.substr(0, s.prefix) };
}
function validId_(id) { return new RegExp('^\\d{' + cfg_().id.len + '}$').test(String(id)); }
/** '107,108' 같은 자동 배정 칸에서 반 코드(학년+반)를 뽑는다. */
function autoPrefixes_(cell) { return String(cell || '').match(new RegExp('\\d{' + cfg_().id.prefix + '}', 'g')) || []; }

/** 코드를 새로 배포한 뒤 첫 접속 때 시트 구조를 스스로 맞춘다. 실패해도 화면은 열리게 둔다. */
function autoSetup_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SCHEMA_VERSION') === SCHEMA_VERSION) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // 다른 접속이 이미 맞추는 중
  try {
    if (props.getProperty('SCHEMA_VERSION') !== SCHEMA_VERSION) setup();
  } catch (e) {
    console.error('자동 setup 실패: ' + e);
  } finally {
    lock.releaseLock();
  }
}

/* ───────────── 시트 메뉴 ───────────── */

function onOpen() {
  const menu = SpreadsheetApp.getUi().createMenu('수업 관리')
    .addItem('설정 도우미 (이름, 수업, 명단)', 'openSetupWizard')
    .addItem('초기 설정 (시트 만들기·업데이트)', 'setup')
    .addItem('교사 비밀번호 설정', 'setTeacherPassword')
    .addSeparator()
    .addItem('선택한 학생 PIN 초기화', 'resetSelectedPin')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('자동 업데이트')
      .addItem('켜기', 'autoSyncOn')
      .addItem('지금 확인하기', 'autoSyncNow')
      .addItem('상태 보기', 'autoSyncStatus')
      .addItem('끄기', 'autoSyncOff'));
  // Demo 파일을 넣어 둔 사본에서만 나타난다 (실제 수업용 시트에는 이 메뉴가 없다)
  if (typeof fillDemoData === 'function') menu.addSeparator().addItem('체험용 데이터 채우기', 'fillDemoData').addItem('배포용 원본으로 비우기', 'makeBlankTemplate');
  menu.addToUi();
}

/** 필요한 시트를 만들고, 이전 버전 시트에는 새 열만 덧붙인다. 입력해 둔 내용은 건드리지 않는다. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);

  // 설정 : 앱 이름, 학교 이름, 학번 구조 등
  const wasUsed = !!PropertiesService.getScriptProperties().getProperty('SCHEMA_VERSION'); // 설정 시트가 없던 예전 버전에서 올라온 경우
  if (!wasUsed) startSheet_(ss); // 처음 여는 선생님을 위한 안내 탭
  let r = ensureSheet_(ss, SHEET.CONFIG, ['항목', '값', '설명']);
  if (r.created) {
    r.sh.getRange('B:B').setNumberFormat('@');
    const rows = Object.keys(CFG_KEYS).map(function (k) {
      const v = wasUsed && LEGACY[k] !== undefined ? LEGACY[k] : DEFAULTS[k];
      return [CFG_KEYS[k], v, CFG_HELP[k]];
    });
    r.sh.getRange(2, 1, rows.length, 3).setValues(rows);
    r.sh.setColumnWidth(1, 130); r.sh.setColumnWidth(2, 220); r.sh.setColumnWidth(3, 520);
    r.sh.getRange('B:B').setWrap(false);
    CacheService.getScriptCache().remove('cfg');
    CFG_MEMO = null;
  }

  // 수업 : 학생이 들어갈 공간 목록 (교과 수업, 학급)
  r = ensureSheet_(ss, SHEET.COURSES, COURSE_HEADERS);
  if (r.created) {
    r.sh.getRange('A:A').setNumberFormat('@');
    r.sh.getRange('E:E').setNumberFormat('@'); // 107,108 이 숫자로 바뀌지 않게
    r.sh.getRange(2, 3, 30, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['교과', '학급', '동아리'], true).build());
    r.sh.getRange(2, 6, 30, 1).insertCheckboxes();
    // 예시 한 줄. 설정 도우미에서 내 수업으로 바꾼다.
    r.sh.getRange(2, 1, 1, 6).setValues([['수업1', '수업 이름', '교과', '1학년', '', false]]);
    r.sh.setColumnWidth(2, 160);
    r.sh.setColumnWidth(4, 200);
    r.sh.getRange('E1').setNote('학번 앞 3자리를 쉼표로 적으면 그 반 학생 전원이 자동으로 이 수업에 들어갑니다. 예: 107,108\n선택 과목처럼 일부만 듣는 수업은 비워 두고 [학생] 시트의 수업 칸에 수업ID를 적습니다.');
  }
  const courseIds = ss.getSheetByName(SHEET.COURSES).getRange('A2:A31');
  const pickCourse = SpreadsheetApp.newDataValidation().requireValueInRange(courseIds, true).setAllowInvalid(true).build();

  // 학생
  r = ensureSheet_(ss, SHEET.STUDENTS, STUDENT_HEADERS);
  r.sh.getRange('A:D').setNumberFormat('@'); // 확인코드 앞자리 0이 사라지지 않게
  if (r.created || r.added.indexOf(C.NOTE) >= 0) {
    r.sh.getRange(2, C.NOTE + 1, 600, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(STATUS_LIST, true).setAllowInvalid(false).build());
  }
  r.sh.getRange(1, C.NOTE + 1).setNote('명단에는 있지만 수업을 따로 챙겨야 하는 학생 표시. 현장실습·취업은 평가 과제를 대체과제로 냅니다. 교사 화면의 학생 창에서도 고를 수 있습니다.');
  r.sh.getRange('D1').setNote('처음 PIN을 정할 때 본인 확인에 쓰는 값. 설정 도우미에서 고른 방식대로 넣습니다(휴대폰 번호 뒤 4자리, 생년월일 6자리 등). 비어 있으면 그 학생은 PIN을 만들 수 없습니다.');
  if (r.created) {
    r.sh.getRange('H:J').setNumberFormat('yyyy-mm-dd hh:mm');
    r.sh.hideColumns(5, 2); // 해시, 솔트는 볼 일이 없어 숨김
    r.sh.setColumnWidths(1, 4, 110);
    r.sh.getRange('C1').setNote('자동 배정되지 않는 수업의 수업ID를 쉼표로 적습니다. 예: 가구제작 또는 제품디자인');
  }

  // 공지
  r = ensureSheet_(ss, SHEET.NOTICES, NOTICE_HEADERS);
  if (r.created) {
    r.sh.getRange('A:A').setNumberFormat('yyyy-mm-dd');
    r.sh.getRange(2, 2, 300, 1).setDataValidation(pickCourse);
    r.sh.getRange(2, 6, 300, 2).insertCheckboxes();
    r.sh.setColumnWidth(3, 220);
    r.sh.setColumnWidth(4, 420);
    r.sh.getRange('D:D').setWrap(true);
    r.sh.getRange('B1').setNote('비워 두면 모든 학생의 홈에 보이는 전체 공지가 됩니다.');
    r.sh.getRange('E1').setNote('비워 두면 수업 전체. 특정 반만 보이게 하려면 7반 처럼 적습니다.');
  }

  // 레퍼런스
  r = ensureSheet_(ss, SHEET.REFS, REF_HEADERS);
  r.sh.getRange('G1').setNote('썸네일 이미지. 교사 화면에서 첨부하면 작은 이미지가 글자 형태로 여기에 저장됩니다(길어 보여도 정상). 비워 두면 링크 사이트의 아이콘이 들어갑니다.');
  if (r.created) {
    r.sh.getRange(2, 1, 300, 1).setDataValidation(pickCourse);
    r.sh.getRange(2, 6, 300, 1).insertCheckboxes();
    r.sh.setColumnWidth(3, 180);
    r.sh.setColumnWidth(4, 320);
    r.sh.setColumnWidth(5, 320);
  }

  // 과제
  r = ensureSheet_(ss, SHEET.TASKS, TASK_HEADERS);
  r.sh.getRange('H1').setNote('제출 칸을 한 줄에 하나씩(또는 ; 로 구분) 적습니다.\n형식: 칸 이름|종류|최소 개수|최대 개수\n종류: 글, 이미지, PDF, 파일\n예: 이미지|이미지|1|5; 설정집|PDF|1|1\n비워 두면 제출 없이 안내만 보입니다.');
  if (r.created) {
    r.sh.getRange('A:A').setNumberFormat('@');
    r.sh.getRange('E:F').setNumberFormat('yyyy-mm-dd hh:mm');
    r.sh.getRange(2, 2, 100, 1).setDataValidation(pickCourse);
    r.sh.getRange(2, 7, 100, 1).insertCheckboxes();
    r.sh.getRange(2, 9, 100, 2).insertCheckboxes();
    r.sh.getRange(2, 12, 100, 1).insertCheckboxes();
    r.sh.setColumnWidth(4, 420);
    r.sh.getRange('D:D').setWrap(true);
  } else {
    // 모아보기 열이 방금 새로 붙었을 때만 체크박스를 넣는다 (다시 넣으면 값이 지워진다)
    if (r.added.indexOf(8) >= 0) r.sh.getRange(2, 9, 100, 2).insertCheckboxes();
    if (r.added.indexOf(11) >= 0) r.sh.getRange(2, 12, 100, 1).insertCheckboxes();
    // 이전 버전에서 만든 캐릭터 디자인 과제에 제출 칸, 배점, 새 설명 채우기
    const last = r.sh.getLastRow();
    if (last > 1) {
      r.sh.getRange(2, 1, last - 1, 12).getValues().forEach(function (v, i) {
        if (String(v[0]).trim() !== 'CHAR01') return;
        if (!String(v[7]).trim()) r.sh.getRange(i + 2, 8).setValue(CHAR_SLOTS);
        if (!String(v[10]).trim()) r.sh.getRange(i + 2, 11).setValue(CHAR_SCALE);
        if (String(v[3]).trim() === CHAR_DESC_OLD) r.sh.getRange(i + 2, 4).setValue(CHAR_DESC);
      });
    }
  }
  r.sh.setColumnWidth(8, 260);
  r.sh.getRange('I1').setNote('체크하면 이 수업 학생들이 서로의 대표 이미지를 모아보기로 볼 수 있습니다. 교사 화면에서도 켜고 끌 수 있습니다.');
  r.sh.getRange('J1').setNote('체크하면 학생용 모아보기에 이름이 함께 보입니다.');
  r.sh.getRange('K:K').setNumberFormat('@');
  r.sh.getRange('K1').setNote('등급:점수 를 쉼표로 이어 적습니다. 예: A:20, B:17, C:14, D:11, E:7, 미제출:4\n비워 두면 채점 없이 제출 여부만 봅니다.');
  r.sh.getRange('L1').setNote('체크하면 학생이 자기 점수를 보고 확인 버튼을 누를 수 있습니다. 교사 화면에서도 켜고 끌 수 있습니다.');
  r.sh.getRange('D1').setNote('과제 설명. 셀 안에서 Alt+Enter로 줄을 바꾸면 화면에서도 그 자리에서 줄이 바뀝니다.');

  // 제출 기록, 마감 후 제출 허용, 로그
  r = ensureSheet_(ss, SHEET.SUBS, SUB_HEADERS);
  if (r.created) { r.sh.getRange('A:B').setNumberFormat('@'); r.sh.getRange('D:E').setNumberFormat('yyyy-mm-dd hh:mm:ss'); }
  r = ensureSheet_(ss, SHEET.GRADES, GRADE_HEADERS);
  if (r.created) { r.sh.getRange('A:B').setNumberFormat('@'); r.sh.getRange('F:F').setNumberFormat('yyyy-mm-dd hh:mm:ss'); r.sh.getRange('H:H').setNumberFormat('yyyy-mm-dd hh:mm:ss'); r.sh.setColumnWidth(7, 320); }
  r.sh.setColumnWidth(10, 320);
  r.sh.getRange('G1').setNote('학생 화면에 보이는 메모');
  r.sh.getRange('J1').setNote('선생님만 보는 메모. 학생 화면에는 절대 나가지 않습니다.');
  r = ensureSheet_(ss, SHEET.ALLOW, ALLOW_HEADERS);
  if (r.created) { r.sh.getRange('A:B').setNumberFormat('@'); r.sh.getRange('C:C').setNumberFormat('yyyy-mm-dd hh:mm'); }
  r = ensureSheet_(ss, SHEET.LOG, LOG_HEADERS);
  if (r.created) r.sh.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');

  // 설문과 응답 (교사 화면의 설문 탭에서 만든다)
  r = ensureSheet_(ss, SHEET.SURVEYS, SURVEY_HEADERS);
  if (r.created) { r.sh.getRange('A:B').setNumberFormat('@'); r.sh.getRange('H:H').setNumberFormat('yyyy-mm-dd hh:mm'); r.sh.setColumnWidth(6, 320); r.sh.setColumnWidth(10, 240); }
  r.sh.getRange('F1').setNote('교사 화면의 설문 탭에서 만든 문항입니다. 직접 고치지 마세요.');
  r.sh.getRange('J1').setNote('익명 설문에 응답한 학생의 학번 목록입니다(번호순). 누가 무엇을 골랐는지는 어디에도 남지 않습니다.');
  r = ensureSheet_(ss, SHEET.ANSWERS, ANSWER_HEADERS);
  if (r.created) { r.sh.getRange('A:C').setNumberFormat('@'); r.sh.setColumnWidth(5, 420); }
  r.sh.getRange('B1').setNote('익명 설문은 학번과 이름이 비어 있고, 응답일시도 날짜까지만 남습니다.');

  // 출결 (담임 학급, 교사만 본다). 출석은 기록하지 않고, 출석이 아닌 학생만 한 줄씩 남긴다.
  r = ensureSheet_(ss, SHEET.TRIPS, TRIP_HEADERS);
  if (r.created) { r.sh.getRange('A:H').setNumberFormat('@'); r.sh.getRange('L:N').setNumberFormat('yyyy-mm-dd hh:mm'); }
  r.sh.getRange('A1').setNote('학생 화면 › 우리 반 › 체험학습에서 신청합니다. 교사 화면 › 우리 반 › 출결 › 체험학습에서 확인·출력합니다.');
  r = ensureSheet_(ss, SHEET.CHECKS, CHECK_HEADERS);
  if (r.created) { r.sh.getRange('A:B').setNumberFormat('@'); r.sh.getRange('E:E').setNumberFormat('yyyy-mm-dd hh:mm'); }
  r.sh.getRange('A1').setNote('교사 화면 › 과제 › 체크 항목을 누르면 여기에 적힙니다.');
  r = ensureSheet_(ss, SHEET.ATTEND, ATTEND_HEADERS);
  if (r.created) { r.sh.getRange('A:C').setNumberFormat('@'); r.sh.getRange('G:G').setNumberFormat('@'); r.sh.getRange('J:J').setNumberFormat('yyyy-mm-dd hh:mm'); r.sh.setColumnWidth(8, 260); }
  r.sh.getRange('A1').setNote('교사 화면 › 우리 반 › 출결 탭에서 기록합니다. 학생 화면에는 나오지 않습니다.');

  // 메인 짤 공모 (학생이 올리고, 교사가 골라 로그인 화면에 건다)
  r = ensureSheet_(ss, SHEET.MEMES, MEME_HEADERS);
  if (r.created) { r.sh.getRange('A:B').setNumberFormat('@'); r.sh.setColumnWidth(9, 120); }
  r.sh.getRange('F1').setNote('대기 → 후보(학생 투표) → 메인 → 지난호. 숨김은 학생에게 보이지 않습니다. 교사 화면의 "메인 짤"에서 바꿉니다.');
  r.sh.getRange('I1').setNote('작게 줄인 미리보기 그림입니다. 직접 고치지 마세요.');
  r.sh.getRange('K1').setNote('올린 사람이 "이름 밝히기"를 골랐는지. 체크된 것만 로그인 화면에 반과 이름(선생님은 "선생님")이 보입니다.');

  rootFolder_(); // 제출 파일을 모을 드라이브 폴더 (여기서 드라이브 권한을 승인받는다)

  const blank = ss.getSheetByName('시트1') || ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  PropertiesService.getScriptProperties().setProperty('SCHEMA_VERSION', SCHEMA_VERSION);
}

/** 스프레드시트를 열면 맨 앞에 보이는 [시작하기] 탭. 무엇부터 누르면 되는지만 적는다. */
function startSheet_(ss) {
  if (ss.getSheetByName(SHEET.START)) return;
  const sh = ss.insertSheet(SHEET.START, 0);
  const rows = [
    ['수업 페이지 시작하기'],
    [''],
    ['①  위쪽 메뉴에서  수업 관리 > 설정 도우미  를 누릅니다.'],
    ['     메뉴가 안 보이면 이 페이지를 새로고침하세요.'],
    ['     처음 누르면 "승인 필요" 창이 뜹니다. 계속 > 내 계정 선택 > 고급 > "(안전하지 않음)으로 이동" > 허용 을 차례로 누른 뒤, 메뉴를 한 번 더 누르세요.'],
    ['     (내가 만든 사본을 내 계정이 쓰도록 허락하는 절차라서 안전합니다.)'],
    [''],
    ['②  설정 도우미 창의 "진행 상황"을 위에서부터 따라갑니다.'],
    ['     앱 이름, 교사 비밀번호, 수업, 학생 명단을 넣고, 마지막에 웹앱 주소와 QR을 받습니다.'],
    [''],
    ['③  평소에는 웹앱의 "교사용"으로 들어가 과제를 만들고 채점합니다. 이 스프레드시트는 다시 열 일이 거의 없습니다.'],
    [''],
    ['알아 두기'],
    ['·  아래의 다른 탭(학생, 과제, 제출 등)은 앱이 쓰는 기록입니다. 열의 순서나 첫 줄 제목은 바꾸지 마세요.'],
    ['·  학생 정보가 들어 있으니 이 스프레드시트는 다른 사람과 공유하지 마세요.'],
    ['·  설정이 끝나면 이 탭은 지워도 됩니다.']
  ];
  sh.getRange(1, 1, rows.length, 1).setValues(rows).setFontSize(12).setWrap(true).setVerticalAlignment('middle');
  sh.getRange(1, 1).setFontSize(22).setFontWeight('bold');
  [3, 8, 11].forEach(function (r) { sh.getRange(r, 1).setFontSize(14).setFontWeight('bold'); });
  sh.getRange(13, 1).setFontWeight('bold');
  [4, 5, 6, 9, 14, 15, 16].forEach(function (r) { sh.getRange(r, 1).setFontColor('#6e6e73'); });
  sh.setColumnWidth(1, 860);
  sh.setHiddenGridlines(true);
  try { ss.setActiveSheet(sh); } catch (e) {}
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  const created = !sh;
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#f5f5f7');
    sh.setFrozenRows(1);
    return { sh: sh, created: true, added: [] };
  }
  if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
  const now = sh.getRange(1, 1, 1, headers.length).getValues()[0].map(function (x) { return String(x).trim(); });
  // 이전 버전: 초기코드 방식 → 확인코드 방식 (예전 초기코드 값은 지운다)
  if (name === SHEET.STUDENTS && now[C.CODE] === '초기코드') {
    sh.getRange(1, C.CODE + 1).setValue('확인코드');
    if (sh.getLastRow() > 1) sh.getRange(2, C.CODE + 1, sh.getLastRow() - 1, 1).clearContent();
    now[C.CODE] = '확인코드';
  }
  const added = [];
  // 이전 버전의 열 제목은 새 이름으로 바꿔 준다
  const renamed = { '갤러리 공개': '모아보기 공개', '갤러리 이름': '모아보기 이름', '생년월일': '확인코드' };
  now.forEach(function (text, i) {
    if (renamed[text] && renamed[text] === headers[i]) { sh.getRange(1, i + 1).setValue(headers[i]); now[i] = headers[i]; }
  });
  headers.forEach(function (h, i) {
    if (!now[i]) { sh.getRange(1, i + 1).setValue(h).setFontWeight('bold').setBackground('#f5f5f7'); added.push(i); }
    else if (now[i] !== h) throw new Error('[' + name + '] 시트의 ' + (i + 1) + '번째 열 제목이 "' + h + '"가 아닙니다. 열 순서를 바꾸지 않았는지 확인해 주세요.');
  });
  return { sh: sh, created: created, added: added };
}

/* ───────────── 설정 도우미 (시트 메뉴에서 여는 창) ───────────── */

function openSetupWizard() {
  const ui = SpreadsheetApp.getUi(); // 시트 메뉴에서만 열린다 (웹앱 방문자가 부르면 여기서 멈춘다)
  setup();
  // 이 창에만 통하는 일회용 열쇠. 도우미 기능은 이 열쇠가 있어야 돌아간다.
  const key = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('wiz:' + key, '1', 21600);
  const t = HtmlService.createTemplateFromFile('Setup');
  t.key = key;
  ui.showModalDialog(t.evaluate().setWidth(600).setHeight(720), '설정 도우미');
}

/** 도우미 전용 기능은 시트에서 연 창의 열쇠가 있어야 돌아간다. 웹앱 방문자는 열쇠를 얻을 방법이 없다. */
function ownerOnly_(key) {
  if (!key || CacheService.getScriptCache().get('wiz:' + String(key)) !== '1') {
    throw new Error('이 기능은 스프레드시트 메뉴의 설정 도우미에서만 쓸 수 있습니다. 창을 연 지 오래됐다면 닫고 다시 열어 주세요.');
  }
}

/** 반 코드(학년+반) ↔ 사람이 읽는 표기 '1-7' */
function prefixToText_(p) { const part = idParts_(p + '0'); return part.grade + '-' + part.cls; }
function textToPrefixes_(text) {
  const s = cfg_().id, out = [];
  const pad = function (n, w) { let t = String(Number(n)); while (t.length < w) t = '0' + t; return t; };
  String(text || '').split(/[,\n;]+/).forEach(function (piece) {
    piece = piece.trim();
    if (!piece) return;
    const m = piece.match(/^(\d+)\s*(?:학년|-)\s*(\d+)\s*반?$/);
    let code = '';
    if (m) code = pad(m[1], s.g) + pad(m[2], s.c);
    else if (new RegExp('^\\d{' + s.prefix + '}$').test(piece)) code = piece;
    if (code && code.length === s.prefix && out.indexOf(code) < 0) out.push(code);
    else if (!code) throw new Error('반 표기를 이해하지 못했습니다: "' + piece + '" (예: 1-7, 1-8)');
  });
  return out;
}

function wizLoad(key) {
  ownerOnly_(key);
  CFG_MEMO = null;
  const c = cfg_();
  const count = {};
  const students = rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).filter(function (v) { return normId_(v[C.ID]); });
  const savedUrl = PropertiesService.getScriptProperties().getProperty('WEB_URL') || '';
  // 학생에게 줄 주소: 따로 만든 사이트(PUBLIC_URL)가 있으면 그쪽 — 링크 미리보기·홈 화면 아이콘이 붙는다
  const pub = PropertiesService.getScriptProperties().getProperty('PUBLIC_URL') || '';
  const url = /^https:\/\/[^\s]+$/.test(pub) ? pub : WEB_URL_RE.test(savedUrl) ? savedUrl : '';
  return {
    ok: true,
    title: c.title, school: c.school, tab: c.tab === c.title ? '' : c.tab,
    codeLabel: c.codeLabel, codeHint: c.codeHint, idShape: [c.id.g, c.id.c, c.id.n],
    accent: c.accent, tint: c.tint, refsLabel: c.refsLabel,
    hasPassword: !!PropertiesService.getScriptProperties().getProperty('T_HASH'),
    courses: rows_(SHEET.COURSES, COURSE_HEADERS.length).filter(function (r) { return String(r[0]).trim(); }).map(function (r) {
      return { id: String(r[0]).trim(), name: String(r[1] || '').trim(), kind: ['학급', '동아리'].indexOf(String(r[2] || '').trim()) >= 0 ? String(r[2]).trim() : '교과',
        desc: String(r[3] || '').trim(), classes: autoPrefixes_(r[4]).map(prefixToText_).join(', '), active: r[5] === true };
    }),
    students: students.length,
    withPin: students.filter(function (v) { return v[C.HASH]; }).length,
    noCode: students.filter(function (v) { return !codeDigits_(v[C.CODE]); }).length,
    url: url
  };
}

/** 기본 정보, 교사 비밀번호, 학번 구조, 수업 목록을 저장한다. */
function wizSave(key, d) {
  ownerOnly_(key);
  d = d || {};
  const title = String(d.title || '').trim().slice(0, 30);
  if (!title) throw new Error('앱 이름을 적어 주세요.');
  const shape = (d.idShape || []).map(Number);
  if (shape.length !== 3 || shape.some(function (n) { return !(n >= 1 && n <= 4); })) throw new Error('학번 구조를 다시 골라 주세요.');
  const old = cfg_().id;
  const count = rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).filter(function (v) { return normId_(v[C.ID]); }).length;
  if (count && (old.g !== shape[0] || old.c !== shape[1] || old.n !== shape[2])) {
    throw new Error('이미 학생이 등록되어 있어 학번 구조는 바꿀 수 없습니다. 학생 시트를 비운 뒤에 바꿔 주세요.');
  }
  const pw = String(d.password || '');
  if (pw && pw.length < 6) throw new Error('교사 비밀번호는 6자 이상으로 정해 주세요.');
  const hex = function (v) { v = String(v || '').trim(); if (v && !/^#[0-9a-f]{6}$/i.test(v)) throw new Error('색을 다시 골라 주세요.'); return v.toLowerCase(); };
  const accent = hex(d.accent), tint = hex(d.tint);
  const themeCss = accent || tint ? safeThemeCss_(d.themeCss) : '';
  if ((accent || tint) && !themeCss) throw new Error('화면 색을 저장하지 못했습니다. 색을 다시 골라 주세요.');

  saveCfg_({ title: title, school: String(d.school || '').trim().slice(0, 40), tab: String(d.tab || '').trim().slice(0, 20),
    codeLabel: String(d.codeLabel || '').trim().slice(0, 30) || DEFAULTS.codeLabel, codeHint: String(d.codeHint || '').trim().slice(0, 30),
    idShape: shape.join(','), accent: accent, tint: tint, themeCss: themeCss,
    refsLabel: String(d.refsLabel || '').replace(/[<>"'&]/g, '').trim().slice(0, 8) || DEFAULTS.refsLabel });

  if (pw) {
    const salt = Utilities.getUuid();
    PropertiesService.getScriptProperties().setProperties({ T_SALT: salt, T_HASH: hashPin_(pw, salt) });
  }

  // 수업: 있는 줄은 고치고, 새 수업은 덧붙인다. 목록에서 뺀 수업은 지우지 않고 '사용'만 끈다(과제·제출이 딸려 있을 수 있다).
  const sh = sheet_(SHEET.COURSES);
  const rows = read_(sh, COURSE_HEADERS.length);
  const ids = rows.map(function (r) { return String(r[0]).trim(); });
  const seen = {};
  (d.courses || []).forEach(function (c) {
    const name = String(c.name || '').trim().slice(0, 30);
    if (!name) return;
    let id = String(c.id || '').trim();
    if (!id || ids.indexOf(id) < 0) {
      const base = clean_(name).slice(0, 10) || '수업';
      id = base;
      for (let n = 2; ids.indexOf(id) >= 0; n++) id = base + n;
      ids.push(id);
      rows.push([id, '', '', '', '', false]);
    }
    seen[id] = true;
    const row = rows[ids.indexOf(id)];
    row[1] = name;
    row[2] = c.kind === '학급' || c.kind === '동아리' ? c.kind : '교과';
    row[3] = String(c.desc || '').trim().slice(0, 40);
    row[4] = textToPrefixes_(c.classes).join(',');
    row[5] = c.active !== false;
  });
  rows.forEach(function (r, i) { if (ids[i] && !seen[ids[i]]) r[5] = false; });
  if (rows.length) sh.getRange(2, 1, rows.length, COURSE_HEADERS.length).setValues(rows);
  log_('', '교사', '설정 저장', title);
  return wizLoad(key);
}

/** 웹앱 주소를 직접 붙여넣어 알려 준다 (배포 창에서 복사한 주소). */
function wizSetUrl(key, url) {
  ownerOnly_(key);
  url = String(url || '').trim();
  if (!WEB_URL_RE.test(url)) throw new Error('웹 앱 주소가 아닙니다. 배포 창의 "웹 앱 URL"을 복사해 붙여넣어 주세요. 끝이 /exec 로 끝나야 합니다.');
  PropertiesService.getScriptProperties().setProperty('WEB_URL', url);
  return wizLoad(key);
}

/**
 * 명단 넣기의 공통 부분. 이미 있는 학번은 이름·확인코드만 고치고(PIN은 그대로), 없는 학번은 맨 아래에 새로 넣는다.
 * found: [{ id, name, code, courses: [수업ID] }]
 */
function upsertStudents_(found, skipped) {
  if (!found.length) return { ok: true, added: 0, updated: 0, skipped: skipped.slice(0, 20) };
  const sh = sheet_(SHEET.STUDENTS);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let added = 0, updated = 0;
  try {
    const rows = read_(sh, STUDENT_HEADERS.length);
    const index = {};
    rows.forEach(function (r, i) { index[normId_(r[C.ID])] = i; });
    const fresh = [], done = {};
    found.forEach(function (f) {
      const addCourses = function (cell) {
        const list = String(cell || '').split(',').map(function (x) { return x.trim(); }).filter(String);
        (f.courses || []).forEach(function (c) { if (c && list.indexOf(c) < 0) list.push(c); });
        return list.join(', ');
      };
      if (done[f.id]) { skipped.push('같은 학번이 두 번: ' + f.id + ' ' + f.name); return; }
      done[f.id] = true;
      if (index[f.id] !== undefined) {
        const r = rows[index[f.id]];
        r[C.NAME] = f.name;
        if (f.code) r[C.CODE] = f.code;
        r[C.COURSES] = addCourses(r[C.COURSES]);
        sh.getRange(index[f.id] + 2, 1, 1, 4).setValues([[normId_(r[C.ID]), r[C.NAME], r[C.COURSES], r[C.CODE]]]);
        updated++;
      } else {
        fresh.push([f.id, f.name, addCourses(''), f.code]);
        added++;
      }
    });
    if (fresh.length) sh.getRange(sh.getLastRow() + 1, 1, fresh.length, 4).setValues(fresh); // 맨 아래 새 줄에 넣어 예전 PIN이 섞이지 않게
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', '명단 넣기', '추가 ' + added + ' · 수정 ' + updated + (skipped.length ? ' · 제외 ' + skipped.length : ''));
  return { ok: true, added: added, updated: updated, skipped: skipped.slice(0, 20) };
}

/** 확인코드 다듬기: 숫자만 남기고, 전화번호 전체(7자리 이상)가 들어오면 뒤 4자리만 쓴다. */
function tidyCode_(v) {
  const digits = String(v == null ? '' : v).replace(/\D/g, '');
  return digits.length > 6 ? digits.slice(-4) : digits;
}

/**
 * 채운 양식 파일(엑셀·CSV)에서 읽은 줄을 넣는다. 파일 해석은 도우미 창에서 하고 여기에는 줄 단위로 온다.
 * list: [{ line, grade, cls, num, id, name, code, course }]  (학번이 있으면 학번을, 없으면 학년·반·번호로 만든다)
 */
function wizImportRows(key, list) {
  ownerOnly_(key);
  const s = cfg_().id;
  const pad = function (n, w) { let t = String(Number(n)); while (t.length < w) t = '0' + t; return t; };
  const isNum = function (v) { return /^\d+$/.test(String(v == null ? '' : v).trim()) && Number(v) > 0; };
  // 수업 칸에는 수업 이름이나 수업ID 어느 쪽을 적어도 된다
  const byName = {};
  rows_(SHEET.COURSES, COURSE_HEADERS.length).forEach(function (r) {
    const cid = String(r[0]).trim();
    if (!cid) return;
    byName[cid] = cid;
    byName[String(r[1] || '').trim()] = cid;
  });
  const found = [], skipped = [], unknown = {};
  (list || []).forEach(function (it) {
    const where = (it.line ? it.line + '번째 줄' : '줄') + ': ';
    const name = String(it.name == null ? '' : it.name).replace(/\s+/g, ' ').trim();
    let id = String(it.id == null ? '' : it.id).replace(/\D/g, '');
    if (!validId_(id)) {
      id = isNum(it.grade) && isNum(it.cls) && isNum(it.num) ? pad(it.grade, s.g) + pad(it.cls, s.c) + pad(it.num, s.n) : '';
    }
    if (!name && !id) return; // 빈 줄
    if (!name) { skipped.push(where + '이름이 없습니다'); return; }
    if (!validId_(id)) { skipped.push(where + name + ' - 학년, 반, 번호를 확인해 주세요'); return; }
    const courses = [];
    String(it.course == null ? '' : it.course).split(/[,\/;]/).map(function (x) { return x.trim(); }).filter(String).forEach(function (c) {
      if (byName[c]) courses.push(byName[c]); else unknown[c] = true;
    });
    found.push({ id: id, name: name, code: tidyCode_(it.code), courses: courses });
  });
  const res = upsertStudents_(found, skipped);
  res.unknownCourses = Object.keys(unknown).slice(0, 10); // 설정에 없는 수업 이름: 학생은 넣되 수업 지정은 건너뛴다
  return res;
}

/**
 * 명단 직접 붙여넣기.
 * d: { mode: 'id' | 'class', grade, cls, text, course }
 *  - id   : 줄마다 학번, 이름, (확인코드)
 *  - class: 학년·반을 고르고 줄마다 번호, 이름, (확인코드)
 */
function wizImport(key, d) {
  ownerOnly_(key);
  d = d || {};
  const s = cfg_().id;
  const pad = function (n, w) { let t = String(Number(n)); while (t.length < w) t = '0' + t; return t; };
  const course = String(d.course || '').trim();
  const found = [], skipped = [];
  String(d.text || '').split(/\r?\n/).forEach(function (line) {
    if (!line.trim()) return;
    const cells = line.split(/\t|,|\s{2,}/).map(function (x) { return x.trim(); }).filter(String);
    const parts = cells.length >= 2 ? cells : line.trim().split(/\s+/);
    let id = '', rest = parts.slice();
    if (d.mode === 'class') {
      const no = rest.shift();
      if (/^\d{1,3}$/.test(no) && Number(no) > 0) id = pad(d.grade, s.g) + pad(d.cls, s.c) + pad(no, s.n);
    } else {
      const at = rest.findIndex(function (x) { return new RegExp('^\\d{' + s.len + '}$').test(x); });
      if (at >= 0) id = rest.splice(at, 1)[0];
    }
    const name = rest.filter(function (x) { return !/^[\d\-\s]+$/.test(x); })[0] || '';
    const codeRaw = rest.filter(function (x) { return /^[\d\-\s]{4,}$/.test(x); }).pop() || '';
    if (!id || id.length !== s.len || !name || /^(이름|성명|번호|학번)$/.test(name)) { skipped.push(line.trim().slice(0, 40)); return; }
    found.push({ id: id, name: name.replace(/\s+/g, ' '), code: tidyCode_(codeRaw), courses: course ? [course] : [] });
  });
  return upsertStudents_(found, skipped);
}

/** 학생 시트에서 선택한 행의 PIN을 지운다. 학생은 확인코드로 다시 PIN을 정한다. */
function resetSelectedPin() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEET.STUDENTS) { ui.alert('학생 시트에서 초기화할 학생의 행을 선택해 주세요.'); return; }
  const rg = sh.getActiveRange();
  const start = Math.max(rg.getRow(), 2);
  const end = Math.min(rg.getLastRow(), sh.getLastRow());
  if (end < start) { ui.alert('초기화할 학생의 행을 선택해 주세요.'); return; }
  const answer = ui.alert('PIN 초기화', (end - start + 1) + '명의 PIN을 지울까요? 학생은 ' + cfg_().codeLabel + ' 확인 후 다시 PIN을 정하게 됩니다.', ui.ButtonSet.OK_CANCEL);
  if (answer !== ui.Button.OK) return;
  for (let row = start; row <= end; row++) {
    const pair = sh.getRange(row, 1, 1, 2).getValues()[0];
    const id = normId_(pair[0]);
    if (!id) continue;
    sh.getRange(row, C.HASH + 1, 1, 5).setValues([['', '', 0, '', '']]); // 해시, 솔트, 실패횟수, 잠금, 설정일시
    log_(id, pair[1], 'PIN 초기화', '교사');
  }
}

function setTeacherPassword() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('교사 비밀번호 설정', '교사 화면에 들어갈 비밀번호를 6자 이상으로 입력해 주세요.', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const pw = res.getResponseText().trim();
  if (pw.length < 6) { ui.alert('6자 이상으로 정해 주세요.'); return; }
  const salt = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({ T_SALT: salt, T_HASH: hashPin_(pw, salt) });
  ui.alert('교사 비밀번호를 저장했습니다.');
}

/* ───────────── 학생 로그인 ───────────── */

/** 1단계: 학번과 이름이 명단과 맞는지 확인한다. */
function apiCheckStudent(id, name) {
  id = normId_(id); name = normName_(name);
  if (!validId_(id) || !name) return fail_('학번 ' + cfg_().id.len + '자리와 이름을 입력해 주세요.');
  const s = findStudent_(id);
  if (!s || normName_(s.v[C.NAME]) !== name) return fail_('학번 또는 이름이 명단과 일치하지 않습니다.');
  const locked = lockMessage_(s.v);
  if (locked) return fail_(locked);
  return { ok: true, mode: s.v[C.HASH] ? 'login' : 'setup', name: String(s.v[C.NAME]).trim() };
}

/** 2-A단계: 확인코드(휴대폰 번호)를 확인하고 PIN을 설정한다. */
function apiSetupPin(id, name, code, pin) {
  id = normId_(id); name = normName_(name);
  code = String(code || '').replace(/\D/g, '');
  pin = String(pin || '').trim();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail_('접속이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.');
  try {
    const s = findStudent_(id);
    if (!s || normName_(s.v[C.NAME]) !== name) return fail_('학번 또는 이름이 명단과 일치하지 않습니다.');
    const locked = lockMessage_(s.v);
    if (locked) return fail_(locked);
    if (s.v[C.HASH]) return fail_('이미 PIN이 설정되어 있습니다. 처음 화면에서 다시 로그인해 주세요.');
    const stored = codeDigits_(s.v[C.CODE]);
    if (!stored) return fail_('본인 확인 정보가 아직 등록되지 않았습니다. 선생님께 문의해 주세요.');
    const problem = pinProblem_(pin, id, stored);
    if (problem) return fail_(problem);
    if (!codeMatches_(code, stored)) return fail_(registerFail_(s, cfg_().codeLabel + ' 확인에 실패했습니다.'));

    const salt = Utilities.getUuid();
    const now = new Date();
    // 해시, 솔트, 실패횟수, 잠금, 설정일시, 최근로그인
    s.sh.getRange(s.row, C.HASH + 1, 1, 6).setValues([[hashPin_(pin, salt), salt, 0, '', now, now]]);
    log_(id, s.v[C.NAME], 'PIN 설정', '');
    return { ok: true, token: createSession_(id, salt), home: buildHome_(s.v) };
  } finally {
    lock.releaseLock();
  }
}

/** 2-B단계: PIN으로 로그인한다. */
function apiLogin(id, name, pin) {
  id = normId_(id); name = normName_(name);
  pin = String(pin || '').trim();
  const s = findStudent_(id);
  if (!s || normName_(s.v[C.NAME]) !== name) return fail_('학번 또는 이름이 명단과 일치하지 않습니다.');
  const locked = lockMessage_(s.v);
  if (locked) return fail_(locked);
  if (!s.v[C.HASH]) return fail_('PIN이 아직 없습니다. 처음 화면에서 다시 시작해 주세요.');
  if (hashPin_(pin, s.v[C.SALT]) !== s.v[C.HASH]) return fail_(registerFail_(s, 'PIN이 올바르지 않습니다.'));

  // 실패횟수, 잠금, 설정일시(그대로), 최근로그인
  s.sh.getRange(s.row, C.FAILS + 1, 1, 4).setValues([[0, '', s.v[C.SETAT], new Date()]]);
  log_(id, s.v[C.NAME], '로그인', '');
  return { ok: true, token: createSession_(id, s.v[C.SALT]), home: buildHome_(s.v) };
}

/** 로그인 상태에서 화면 데이터를 다시 불러온다. */
function apiGetHome(token) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  return { ok: true, home: buildHome_(s.v) };
}

function apiLogout(token) {
  if (token) CacheService.getScriptCache().removeAll(['sess:' + token, 'tsess:' + token]);
  return { ok: true };
}

/* ───────────── 학생 화면 데이터 ───────────── */

function buildHome_(v) {
  const id = normId_(v[C.ID]);
  const part = idParts_(id);
  const cls = part.cls;
  const courses = coursesOf_(id, v[C.COURSES]);
  const ids = courses.map(function (c) { return c.id; });
  return {
    student: { id: id, name: String(v[C.NAME]).trim(), grade: part.grade, cls: cls, num: part.num },
    courses: courses,
    notices: readNotices_(ids, cls),
    refs: readRefs_(ids),
    tasks: readTasks_(ids, id, statusOf_(v)),
    surveys: readSurveys_(ids, id),
    meme: studentMeme_(id)
  };
}

/** 이 학생이 이 수업을 듣는가: 학번 앞 3자리 자동 배정 또는 학생 시트의 수업 칸 */
function enrolled_(courseId, autoCell, studentId, extraCell) {
  if (autoPrefixes_(autoCell).indexOf(studentId.substr(0, cfg_().id.prefix)) >= 0) return true;
  const extra = String(extraCell || '').split(/[,，\/\n]/).map(function (x) { return x.trim(); });
  return extra.indexOf(courseId) >= 0;
}

function activeCourses_() {
  return rows_(SHEET.COURSES, COURSE_HEADERS.length).filter(function (r) {
    return String(r[0]).trim() && r[5] === true;
  }).map(function (r) {
    return {
      id: String(r[0]).trim(),
      name: String(r[1] || r[0]).trim(),
      kind: ({ '학급': 'class', '동아리': 'club' })[String(r[2] || '').trim()] || 'course',
      desc: String(r[3] || '').trim(),
      auto: r[4]
    };
  });
}

function coursesOf_(id, extraCell) {
  return activeCourses_().filter(function (c) { return enrolled_(c.id, c.auto, id, extraCell); })
    .map(function (c) { return { id: c.id, name: c.name, kind: c.kind, desc: c.desc }; });
}

function readNotices_(ids, cls) {
  const tag = cls + '반';
  return rows_(SHEET.NOTICES, NOTICE_HEADERS.length).map(function (r) {
    const course = String(r[1] || '').trim();
    const target = String(r[4] || '').trim();
    if (!String(r[2]).trim() || r[6] !== true) return null;
    const everyone = !course || course === '전체';
    if (!everyone && ids.indexOf(course) < 0) return null;
    if (target && target !== '전체' && target !== tag) return null;
    const d = r[0] instanceof Date ? r[0] : null;
    return {
      course: everyone ? '' : course,
      time: d ? d.getTime() : 0,
      date: d ? Utilities.formatDate(d, TZ, 'yyyy.MM.dd') : '',
      title: String(r[2]).trim(),
      body: String(r[3] || '').trim(),
      pinned: r[5] === true,
      files: noticeFiles_(r[7])
    };
  }).filter(Boolean).sort(function (a, b) {
    return (Number(b.pinned) - Number(a.pinned)) || (b.time - a.time);
  });
}

function readRefs_(ids) {
  return rows_(SHEET.REFS, REF_HEADERS.length).filter(function (r) {
    return String(r[2]).trim() && r[5] === true && ids.indexOf(String(r[0]).trim()) >= 0;
  }).map(function (r) {
    return {
      course: String(r[0]).trim(),
      group: String(r[1] || '').trim() || '기타',
      title: String(r[2]).trim(),
      desc: String(r[3] || '').trim(),
      url: String(r[4] || '').trim(),
      image: String(r[6] || '').trim()
    };
  });
}

function taskFromRow_(r) {
  const due = r[4] instanceof Date ? r[4] : null;
  return {
    id: String(r[0]).trim(),
    course: String(r[1] || '').trim(),
    title: String(r[2] || '').trim(),
    desc: String(r[3] || '').trim(),
    due: due,
    fin: r[5] instanceof Date ? r[5] : due,
    published: r[6] === true,
    slots: parseSlots_(r[7]),
    gallery: r[8] === true,
    galleryNames: r[9] === true,
    scale: parseScale_(r[10]),
    scoresOpen: r[11] === true,
    checks: checkItems_(r[12]),
    field: fieldScale_(r[13])
  };
}
function checkItems_(v) {
  const seen = {};
  return String(v || '').split(/[,，\n]/).map(function (x) { return x.replace(/[|;]/g, ' ').trim().slice(0, 20); })
    .filter(function (x) { if (!x || seen[x]) return false; seen[x] = true; return true; }).slice(0, CHECK_MAX);
}
/** 과제별·학생별 체크한 항목: { '과제ID|학번': ['토끼', ...] } */
function checksMap_(taskId) {
  const out = {};
  rows_(SHEET.CHECKS, CHECK_HEADERS.length).forEach(function (r) {
    const t = String(r[0]).trim();
    if (!t || (taskId && t !== taskId)) return;
    let list = []; try { list = JSON.parse(String(r[3] || '[]')); } catch (e) {}
    out[t + '|' + normId_(r[1])] = Array.isArray(list) ? list : [];
  });
  return out;
}

function allTasks_() {
  return rows_(SHEET.TASKS, TASK_HEADERS.length).filter(function (r) { return String(r[0]).trim(); }).map(taskFromRow_);
}

function getTask_(taskId) {
  const list = allTasks_();
  for (let i = 0; i < list.length; i++) if (list[i].id === taskId) return list[i];
  return null;
}

/** '이미지|이미지|1|5; 설정집|PDF|1|1' → 제출 칸 목록 */
function parseSlots_(cell) {
  return String(cell || '').split(/[;\n]/).map(function (line) {
    const p = line.split('|').map(function (x) { return x.trim(); });
    if (!p[0]) return null;
    const kind = /pdf/i.test(p[1] || '') ? 'pdf' : (/이미지|image/i.test(p[1] || '') ? 'image' : (/^(글|text)$/i.test(p[1] || '') ? 'text' : 'file'));
    let min = parseInt(p[2], 10); if (isNaN(min) || min < 0) min = 1;
    let max = parseInt(p[3], 10); if (isNaN(max)) max = min;
    if (kind === 'text') return { name: p[0], kind: kind, min: Math.min(min, 1), max: 1 }; // 글 칸은 하나만
    return { name: p[0], kind: kind, min: min, max: Math.max(max, min, 1) };
  }).filter(Boolean);
}

/** 'A:20, B:17, 미제출:4' → [{g:'A', p:20}, ...] */
function parseScale_(cell) {
  return String(cell || '').split(/[,;\n]/).map(function (part) {
    const m = part.trim().match(/^(.+?)\s*[:=]\s*(-?\d+(?:\.\d+)?)$/);
    return m ? { g: m[1].trim(), p: Number(m[2]) } : null;
  }).filter(Boolean);
}

/** 지금 이 학생이 낼 수 있는 상태: open(정시) / late(지각) / exception(교사 허용) / closed */
function windowOf_(task, studentId, allowSet) {
  const now = Date.now();
  if (!task.due || now < task.due.getTime()) return 'open';
  if (task.fin && now <= task.fin.getTime()) return 'late';
  return allowSet[task.id + '|' + studentId] ? 'exception' : 'closed';
}

function allowSet_() {
  const set = {};
  rows_(SHEET.ALLOW, ALLOW_HEADERS.length).forEach(function (r) {
    if (String(r[0]).trim()) set[String(r[0]).trim() + '|' + normId_(r[1])] = true;
  });
  return set;
}

function readTasks_(ids, studentId, special) { // special: 학생 특이사항(현장실습 등)
  const now = Date.now();
  const allow = allowSet_();
  const mine = {};
  rows_(SHEET.SUBS, SUB_HEADERS.length).forEach(function (r) {
    if (normId_(r[S.ID]) === studentId) mine[String(r[S.TASK]).trim()] = r;
  });
  const graded = {};
  rows_(SHEET.GRADES, GRADE_HEADERS.length).forEach(function (r) {
    if (normId_(r[G.ID]) === studentId) graded[String(r[G.TASK]).trim()] = r;
  });
  const checked = checksMap_('');
  return allTasks_().filter(function (t) { return t.published && ids.indexOf(t.course) >= 0; }).map(function (t) {
    const win = windowOf_(t, studentId, allow);
    let status = 'open', label = '제출 기간';
    if (t.due && now < t.due.getTime()) {
      const days = Math.floor((t.due.getTime() - now) / 86400000);
      label = days >= 1 ? '마감까지 ' + days + '일' : '오늘 마감';
    } else if (win === 'late') { status = 'late'; label = '지각 접수 중'; }
    else if (win === 'exception') { status = 'late'; label = '제출 허용됨'; }
    else if (t.due) { status = 'closed'; label = '접수 마감'; }
    const sub = mine[t.id];
    return {
      id: t.id, course: t.course, title: t.title, desc: t.desc,
      due: t.due ? koDate_(t.due) : '',
      finalDue: t.fin ? koDate_(t.fin) : '',
      sort: status === 'open' && t.due ? t.due.getTime() : (t.fin ? t.fin.getTime() : 0),
      status: status, label: label, window: win,
      slots: isAlt_(t, special) ? ALT_SLOTS : t.slots,
      alt: isAlt_(t, special), // 대체과제로 내는 학생
      gallery: t.gallery,
      graded: t.scale.length > 0, // 배점이 있는 과제만 '평가'
      memo: graded[t.id] ? String(graded[t.id][G.MEMO] || '').trim() : '',   // 메모는 점수 공개와 상관없이 바로 보인다
      result: t.scoresOpen ? resultView_(t, graded[t.id]) : null,
      locked: !!(sub && graded[t.id] && String(graded[t.id][G.GRADE] || '').trim() && !allow[t.id + '|' + studentId]),
      mine: sub ? subView_(sub, t) : null,
      checks: t.checks, myChecks: (checked[t.id + '|' + studentId] || []).filter(function (x) { return t.checks.indexOf(x) >= 0; })
    };
  });
}

function filesOf_(r) {
  let files = [];
  try { files = JSON.parse(r[S.FILES] || '[]'); } catch (e) {}
  const seen = {};
  return files.filter(function (f) { return f.s >= 0; }).map(function (f) {
    seen[f.s] = (seen[f.s] || 0) + 1;
    return { n: f.n, id: f.id, s: f.s, o: f.o || seen[f.s], r: f.r ? 1 : 0, x: f.x || '' }; // x: 글 칸에 적은 내용
  }).sort(function (a, b) { return (a.s - b.s) || (a.o - b.o); });
}

function shortName_(name) { return String(name).replace(/^.*_(?=[^_]+$)/, ''); } // …_이미지1.png → 이미지1.png

function subView_(r, task) {
  return {
    at: r[S.AT] instanceof Date ? koDate_(r[S.AT]) : '',
    state: stateKey_(r[S.STATE]),
    lateDays: Number(r[S.LATE] || 0),
    count: Number(r[S.COUNT] || 1),
    alt: r[S.ALT] === true,
    files: filesOf_(r).map(function (f) { return { id: f.id, s: f.s, r: f.r, n: shortName_(f.n), x: f.x }; })
  };
}

function resultView_(task, row) {
  if (!row || !String(row[G.GRADE] || '').trim()) return null;
  return {
    grade: String(row[G.GRADE]).trim(),
    points: Number(row[G.POINTS]),
    max: task.scale.reduce(function (m, x) { return Math.max(m, x.p); }, 0),
    confirmedAt: row[G.CONF] instanceof Date ? koDate_(row[G.CONF]) : ''
  };
}

function stateKey_(text) { return text === '지각' ? 'late' : (text === '예외' ? 'exception' : 'ontime'); }

/* ───────────── 제출 ───────────── */

/**
 * 제출 시작: 올릴 폴더를 만들고 업로드 번호를 돌려준다.
 * keeps: 다시 제출할 때 그대로 둘 기존 파일 [{id, order}]
 */
function apiBeginSubmit(token, taskId, keeps) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const id = normId_(s.v[C.ID]);
  const task = getTask_(String(taskId));
  if (!task || !task.published || !task.slots.length) return fail_('제출할 수 없는 과제입니다.');
  if (!coursesOf_(id, s.v[C.COURSES]).some(function (c) { return c.id === task.course; })) return fail_('수강하지 않는 수업의 과제입니다.');
  const allow = allowSet_();
  if (windowOf_(task, id, allow) === 'closed') return fail_('접수가 마감되었습니다.');
  if (lockedByGrade_(task.id, id, allow)) return fail_(LOCKED_MSG);
  const alt = isAlt_(task, statusOf_(s.v));
  if (alt) task.slots = ALT_SLOTS;

  const keepList = [];
  if (keeps && keeps.length) {
    const old = findSub_(task.id, id);
    // 일반 제출 ↔ 대체과제로 방식이 바뀌었으면 예전 파일은 칸이 맞지 않아 유지할 수 없다
    const oldFiles = old && (old.v[S.ALT] === true) === alt ? filesOf_(old.v) : [];
    keeps.forEach(function (k) {
      const f = oldFiles.filter(function (x) { return x.id === String(k.id); })[0];
      if (f && task.slots[f.s] && task.slots[f.s].kind !== 'text') keepList.push({ id: f.id, slot: f.s, order: Number(k.order) || 1 });
    });
  }

  const name = String(s.v[C.NAME]).trim();
  const home = childFolder_(taskFolder_(task), id + '_' + clean_(name));
  const folder = home.createFolder('올리는중_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss'));
  const uploadId = folder.getId();
  putUpload_(uploadId, { sid: id, task: task.id, files: [], keeps: keepList, alt: alt });
  return { ok: true, uploadId: uploadId };
}

/** 파일 하나를 올린다. slot: 제출 칸 번호(0부터), -1은 대표 썸네일 */
function apiUploadFile(token, uploadId, slot, order, origName, mime, b64) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const id = normId_(s.v[C.ID]);
  const up = getUpload_(uploadId);
  if (!up || up.sid !== id) return fail_('업로드 시간이 지났습니다. 처음부터 다시 제출해 주세요.');
  const task = getTask_(up.task);
  if (!task) return fail_('과제를 찾을 수 없습니다.');
  if (up.alt) task.slots = ALT_SLOTS;
  slot = Number(slot); order = Number(order) || 1;
  const def = slot === -1 ? { name: '썸네일', kind: 'thumb', max: 1 } : task.slots[slot];
  if (!def) return fail_('제출 칸 정보가 맞지 않습니다.');
  const kept = (up.keeps || []).filter(function (k) { return k.slot === slot; }).length;
  if (up.files.filter(function (f) { return f.s === slot; }).length + kept >= def.max) return fail_(def.name + ' 칸에 올릴 수 있는 개수를 넘었습니다.');

  let bytes;
  try { bytes = Utilities.base64Decode(String(b64 || '')); } catch (e) { return fail_('파일을 읽지 못했습니다. 다시 시도해 주세요.'); }
  if (!bytes.length) return fail_('빈 파일은 올릴 수 없습니다.');
  if (bytes.length > LIMIT[def.kind]) return fail_(def.name + ' 파일이 너무 큽니다. (최대 ' + Math.round(LIMIT[def.kind] / MB) + 'MB)');

  let ext = '', type = String(mime || ''), text = '';
  if (def.kind === 'text') {
    text = Utilities.newBlob(bytes).getDataAsString('UTF-8').trim();
    if (!text) return fail_(def.name + ' 칸에 내용을 적어 주세요.');
    if (text.length > TEXT_MAX) return fail_(def.name + ' 칸은 ' + TEXT_MAX + '자까지 쓸 수 있습니다.');
    ext = '.txt'; type = 'text/plain';
  } else if (def.kind === 'image' || def.kind === 'thumb') {
    if (type === 'image/png') ext = '.png';
    else if (type === 'image/jpeg') ext = '.jpg';
    else return fail_('이미지는 jpg 또는 png만 올릴 수 있습니다.');
  } else if (def.kind === 'pdf') {
    const head = bytes.slice(0, 4).map(function (b) { return String.fromCharCode(b & 255); }).join('');
    if (head !== '%PDF') return fail_(def.name + ' 칸에는 PDF 파일만 올릴 수 있습니다.');
    ext = '.pdf'; type = 'application/pdf';
  } else {
    const m = String(origName || '').match(/\.([A-Za-z0-9]{1,8})$/);
    ext = m ? '.' + m[1].toLowerCase() : '';
    type = type || 'application/octet-stream';
  }
  const base = baseName_(task, id, s.v[C.NAME]);
  const fileName = base + '_' + clean_(def.name) + (def.max > 1 ? order : '') + ext;
  const file = DriveApp.getFolderById(uploadId).createFile(Utilities.newBlob(bytes, type, fileName));
  const rec = { n: fileName, id: file.getId(), s: slot, o: order };
  if (text) rec.x = text; // 글은 시트에도 내용을 남겨 화면에서 바로 보이게 한다
  up.files.push(rec);
  putUpload_(uploadId, up);
  return { ok: true };
}

/** 제출 확정: 개수 확인 → 유지할 파일 복사 → ZIP 만들기 → 제출 기록. repOrder: 대표 이미지가 몇 번째인지 */
function apiCommitSubmit(token, uploadId, repOrder) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const id = normId_(s.v[C.ID]);
  const name = String(s.v[C.NAME]).trim();
  const up = getUpload_(uploadId);
  if (!up || up.sid !== id) return fail_('업로드 시간이 지났습니다. 처음부터 다시 제출해 주세요.');
  const task = getTask_(up.task);
  if (!task) return fail_('과제를 찾을 수 없습니다.');
  if (up.alt) task.slots = ALT_SLOTS;
  const allow = allowSet_();
  const win = windowOf_(task, id, allow);
  if (win === 'closed') return fail_('접수가 마감되었습니다.');
  if (lockedByGrade_(task.id, id, allow)) return fail_(LOCKED_MSG);
  const keeps = up.keeps || [];

  for (let i = 0; i < task.slots.length; i++) {
    const n = up.files.filter(function (f) { return f.s === i; }).length + keeps.filter(function (k) { return k.slot === i; }).length;
    if (n < task.slots[i].min) return fail_(task.slots[i].kind === 'text' ? task.slots[i].name + ' 칸에 내용을 적어 주세요.' : task.slots[i].name + ' 칸에 파일을 ' + task.slots[i].min + '개 이상 올려 주세요.');
    if (n > task.slots[i].max) return fail_(task.slots[i].name + ' 칸에 올릴 수 있는 개수를 넘었습니다.');
  }

  const now = new Date();
  const folder = DriveApp.getFolderById(uploadId);
  const base = baseName_(task, id, name);
  const main = up.files.filter(function (f) { return f.s >= 0; }).map(function (f) { const o = { n: f.n, id: f.id, s: f.s, o: f.o || 1 }; if (f.x) o.x = f.x; return o; });
  // 그대로 두기로 한 기존 파일은 새 폴더로 복사하면서 번호를 다시 붙인다
  keeps.forEach(function (k) {
    const def = task.slots[k.slot];
    const src = DriveApp.getFileById(k.id);
    const ext = (src.getName().match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const newName = base + '_' + clean_(def.name) + (def.max > 1 ? k.order : '') + ext;
    main.push({ n: newName, id: src.makeCopy(newName, folder).getId(), s: k.slot, o: k.order });
  });
  main.sort(function (a, b) { return (a.s - b.s) || (a.o - b.o); });

  // 대표 이미지 표시
  let repSlot = -1;
  task.slots.forEach(function (d, i) { if (repSlot < 0 && d.kind === 'image') repSlot = i; });
  if (repSlot >= 0) {
    const inSlot = main.filter(function (f) { return f.s === repSlot; });
    const rep = inSlot.filter(function (f) { return f.o === Number(repOrder); })[0] || inSlot[0];
    if (rep) rep.r = 1;
  }

  let zipId = '';
  const zippable = task.slots.every(function (d) { return d.kind !== 'file'; }); // 3D 같은 큰 파일은 압축하지 않는다
  if (zippable) {
    const blobs = main.map(function (f) { return DriveApp.getFileById(f.id).getBlob().setName(f.n); });
    zipId = folder.createFile(Utilities.zip(blobs, base + '.zip')).getId();
  }
  folder.setName('제출_' + Utilities.formatDate(now, TZ, 'yyyyMMdd-HHmmss'));
  const thumb = up.files.filter(function (f) { return f.s === -1; })[0];

  const lateDays = win === 'open' ? 0 : Math.max(1, Math.ceil((now.getTime() - task.due.getTime()) / 86400000));
  const state = win === 'open' ? '정시' : (win === 'late' ? '지각' : '예외');

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return fail_('접속이 몰리고 있습니다. 잠시 후 다시 제출해 주세요.');
  try {
    const old = findSub_(task.id, id);
    const row = [task.id, id, name, now, old ? old.v[S.FIRST] : now, state, lateDays,
      old ? Number(old.v[S.COUNT] || 1) + 1 : 1, uploadId, zipId, thumb ? thumb.id : '',
      JSON.stringify(main.concat(thumb ? [{ n: thumb.n, id: thumb.id, s: -1 }] : [])), up.alt === true];
    if (old) {
      old.sh.getRange(old.row, 1, 1, row.length).setValues([row]);
      retireFolder_(old.v[S.FOLDER], '이전_');
    } else {
      sheet_(SHEET.SUBS).appendRow(row);
    }
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('up:' + uploadId);
  log_(id, name, '제출', task.id + ' · ' + state + (lateDays ? ' ' + lateDays + '일' : '') + ' · 파일 ' + main.length + '개' + (up.alt ? ' · 대체과제' : '') + (keeps.length ? ' (유지 ' + keeps.length + ')' : ''));
  return { ok: true, home: buildHome_(s.v) };
}

/** 수정 화면용: 내가 낸 이미지들의 작은 미리보기 */
function apiMyPreviews(token, taskId) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const task = getTask_(String(taskId));
  const sub = task ? findSub_(task.id, normId_(s.v[C.ID])) : null;
  const out = {};
  if (!sub) return { ok: true, previews: out };
  const slots = sub.v[S.ALT] === true ? ALT_SLOTS : task.slots;
  filesOf_(sub.v).forEach(function (f) {
    if (!slots[f.s] || slots[f.s].kind !== 'image') return;
    try {
      const file = DriveApp.getFileById(f.id);
      let blob = file.getThumbnail();              // 드라이브가 만든 작은 미리보기
      if (!blob && file.getSize() < 1.5 * MB) blob = file.getBlob(); // 아직 없으면 작은 원본으로
      if (blob) out[f.id] = 'data:' + (blob.getContentType() || 'image/png') + ';base64,' + Utilities.base64Encode(blob.getBytes());
    } catch (e) { noteErr_('미리보기', e); }
  });
  return { ok: true, previews: out };
}

/** 수정 화면용: 유지하는 이미지를 대표로 바꿀 때 원본을 한 장 받아 간다 */
function apiMyFile(token, taskId, fileId) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const sub = findSub_(String(taskId), normId_(s.v[C.ID]));
  const mine = sub ? filesOf_(sub.v).filter(function (f) { return f.id === String(fileId); })[0] : null;
  if (!mine) return fail_('파일을 찾을 수 없습니다.');
  const blob = DriveApp.getFileById(mine.id).getBlob();
  const bytes = blob.getBytes();
  if (bytes.length > LIMIT.image) return fail_('파일이 너무 큽니다.');
  return { ok: true, mime: blob.getContentType() || 'image/jpeg', b64: Utilities.base64Encode(bytes) };
}

/** 공개된 내 점수를 확인했다는 기록을 남긴다. */
function apiConfirmScore(token, taskId) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const id = normId_(s.v[C.ID]);
  const task = getTask_(String(taskId));
  if (!task || !task.scoresOpen) return fail_('아직 점수가 공개되지 않았습니다.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return fail_('접속이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.');
  try {
    const g = findGrade_(task.id, id);
    if (!g || !String(g.v[G.GRADE] || '').trim()) return fail_('아직 채점되지 않았습니다.');
    if (!(g.v[G.CONF] instanceof Date)) {
      g.sh.getRange(g.row, G.CONF + 1, 1, 2).setValues([[new Date(), g.v[G.POINTS]]]);
      log_(id, s.v[C.NAME], '점수 확인', task.id + ' · ' + g.v[G.GRADE] + ' ' + g.v[G.POINTS] + '점 · 이상 없음');
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, home: buildHome_(s.v) };
}

/** 내 제출 삭제: 기록을 지우고 파일은 '삭제_' 폴더로 남겨 둔다. */
function apiDeleteSubmission(token, taskId) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const id = normId_(s.v[C.ID]);
  const task = getTask_(String(taskId));
  if (!task) return fail_('과제를 찾을 수 없습니다.');
  const allow = allowSet_();
  if (windowOf_(task, id, allow) === 'closed') return fail_('마감 후에는 삭제할 수 없습니다.');
  if (lockedByGrade_(task.id, id, allow)) return fail_(LOCKED_MSG);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return fail_('접속이 몰리고 있습니다. 잠시 후 다시 시도해 주세요.');
  try {
    const old = findSub_(task.id, id);
    if (!old) return fail_('삭제할 제출이 없습니다.');
    old.sh.deleteRow(old.row);
    retireFolder_(old.v[S.FOLDER], '삭제_');
  } finally {
    lock.releaseLock();
  }
  log_(id, s.v[C.NAME], '제출 삭제', task.id);
  return { ok: true, home: buildHome_(s.v) };
}

function findSub_(taskId, studentId) {
  const sh = sheet_(SHEET.SUBS);
  const vals = read_(sh, SUB_HEADERS.length);
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][S.TASK]).trim() === taskId && normId_(vals[i][S.ID]) === studentId) return { sh: sh, row: i + 2, v: vals[i] };
  }
  return null;
}

/** 채점이 끝난 제출물은 교사가 허용해 주기 전까지 학생이 고치거나 지울 수 없다. */
const LOCKED_MSG = '채점이 끝난 제출물은 수정할 수 없습니다. 수정이 필요하면 선생님께 말씀해 주세요.';
function lockedByGrade_(taskId, studentId, allow) {
  if (allow[taskId + '|' + studentId]) return false;
  const g = findGrade_(taskId, studentId);
  return !!(g && String(g.v[G.GRADE] || '').trim() && findSub_(taskId, studentId));
}

function findGrade_(taskId, studentId) {
  const sh = sheet_(SHEET.GRADES);
  const vals = read_(sh, GRADE_HEADERS.length);
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][G.TASK]).trim() === taskId && normId_(vals[i][G.ID]) === studentId) return { sh: sh, row: i + 2, v: vals[i] };
  }
  return null;
}

function retireFolder_(folderId, prefix) {
  try {
    const f = DriveApp.getFolderById(String(folderId));
    f.setName(prefix + f.getName().replace(/^제출_/, ''));
  } catch (e) { /* 폴더를 손으로 지웠어도 제출은 계속되게 */ }
}

function putUpload_(uploadId, data) { CacheService.getScriptCache().put('up:' + uploadId, JSON.stringify(data), 3600); }
function getUpload_(uploadId) {
  const raw = CacheService.getScriptCache().get('up:' + String(uploadId || ''));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

/* ───────────── 드라이브 폴더 ───────────── */

function rootFolder_() {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('ROOT_FOLDER');
  if (saved) { try { return DriveApp.getFolderById(saved); } catch (e) {} }
  const folder = DriveApp.createFolder(cfg_().title + ' 제출함');
  props.setProperty('ROOT_FOLDER', folder.getId());
  return folder;
}

/** 제출함 / 수업ID / 과제ID_제목 — 여러 학생이 동시에 처음 들어와도 폴더가 두 개 생기지 않게 잠근다. */
function taskFolder_(task) {
  const props = PropertiesService.getScriptProperties();
  const key = 'TASK_FOLDER_' + task.id;
  const saved = props.getProperty(key);
  if (saved) { try { return DriveApp.getFolderById(saved); } catch (e) {} }
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const again = props.getProperty(key);
    if (again) { try { return DriveApp.getFolderById(again); } catch (e) {} }
    const folder = childFolder_(childFolder_(rootFolder_(), clean_(task.course)), task.id + '_' + clean_(task.title));
    props.setProperty(key, folder.getId());
    return folder;
  } finally {
    lock.releaseLock();
  }
}

function childFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function clean_(s) { return String(s == null ? '' : s).replace(/[\\\/:*?"<>|\s]+/g, ''); }
function baseName_(task, id, name) { return id + '_' + clean_(name) + '_' + clean_(task.course) + '_' + clean_(task.title); }

/* ───────────── 교사 화면 ───────────── */

function apiTeacherLogin(password, remember) {
  const cache = CacheService.getScriptCache();
  if (demoOn_() && String(password || '').trim() === demoCode_()) { // 체험용 교사 코드: 잠금 횟수와 상관없이
    const dt = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
    cache.put('tsess:' + dt, 'demo', SESSION_SECONDS);
    return { ok: true, token: dt, device: '', demo: true, board: teacherBoard_() };
  }
  if (Number(cache.get('tfail') || 0) >= T_MAX_FAILS) return fail_('여러 번 틀려 잠겨 있습니다. ' + LOCK_MINUTES + '분 뒤에 다시 시도해 주세요.');
  const props = PropertiesService.getScriptProperties();
  const hash = props.getProperty('T_HASH');
  if (!hash) return fail_('시트 메뉴 [수업 관리] > 교사 비밀번호 설정을 먼저 해 주세요.');
  if (hashPin_(String(password || ''), props.getProperty('T_SALT')) !== hash) {
    cache.put('tfail', String(Number(cache.get('tfail') || 0) + 1), LOCK_MINUTES * 60);
    return fail_('비밀번호가 올바르지 않습니다.');
  }
  cache.remove('tfail');
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  cache.put('tsess:' + token, '1', SESSION_SECONDS);
  log_('', '교사', '교사 로그인', '');
  return { ok: true, token: token, device: remember === true ? newTeacherDevice_() : '', board: teacherBoard_() };
}

/* 이 기기 기억하기: 선생님 폰에 긴 열쇠를 하나 두고, 앱을 열 때마다 그걸로 바로 들어온다 (비밀번호 다시 안 침).
   시트 쪽에는 열쇠의 지문(해시)만 남긴다. 60일 동안 안 쓰면 끝나고, 쓸 때마다 늘어난다. */
const DEVICE_DAYS = 60, DEVICE_MAX = 6;
function teacherDevices_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('T_DEVICES') || '{}') || {}; } catch (e) { return {}; } }
function saveTeacherDevices_(m) {
  const now = Date.now();
  const keys = Object.keys(m).filter(function (k) { return m[k] > now; }).sort(function (a, b) { return m[b] - m[a]; }).slice(0, DEVICE_MAX);
  const out = {};
  keys.forEach(function (k) { out[k] = m[k]; });
  PropertiesService.getScriptProperties().setProperty('T_DEVICES', JSON.stringify(out));
}
function newTeacherDevice_() {
  const key = 'D' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const m = teacherDevices_();
  m[sha256Hex_(key)] = Date.now() + DEVICE_DAYS * 864e5;
  saveTeacherDevices_(m);
  return key;
}
/** 기억한 기기로 다시 들어오기. want가 {course, view:'attend'}면 그 수업 오늘 출결까지 한 번에 돌려준다 (왕복을 줄이려고). */
function apiTeacherResume(device, want) {
  device = String(device || '');
  if (!/^D[0-9a-f]{64}$/.test(device)) return fail_('다시 로그인해 주세요.');
  const h = sha256Hex_(device), m = teacherDevices_();
  if (!m[h] || m[h] < Date.now()) return fail_('로그인이 만료됐어요. 비밀번호로 다시 들어와 주세요.');
  if (m[h] - Date.now() < (DEVICE_DAYS - 1) * 864e5) { m[h] = Date.now() + DEVICE_DAYS * 864e5; saveTeacherDevices_(m); } // 하루에 한 번만 연장 기록
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('tsess:' + token, '1', SESSION_SECONDS);
  const out = { ok: true, token: token, board: teacherBoard_() };
  if (want && typeof want === 'object' && want.course && want.view === 'attend') {
    const day = apiTeacherAttendDay(token, String(want.course), Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
    if (day && day.ok) { out.att = day; out.attCourse = String(want.course); }
  }
  return out;
}
function apiTeacherForget(device) {
  device = String(device || '');
  if (!device) return { ok: true };
  const m = teacherDevices_();
  delete m[sha256Hex_(device)];
  saveTeacherDevices_(m);
  return { ok: true };
}

function isTeacher_(token) { if (!token) return false; const v = CacheService.getScriptCache().get('tsess:' + token); return v === '1' || v === 'demo'; }
function isDemo_(token) { return !!token && CacheService.getScriptCache().get('tsess:' + token) === 'demo'; }

function apiTeacherBoard(token) {
  if (!isTeacher_(token)) return expired_();
  return { ok: true, board: teacherBoard_() };
}

function teacherBoard_() {
  return {
    courses: activeCourses_().map(function (c) { return { id: c.id, name: c.name, kind: c.kind, desc: c.desc }; }),
    tasks: (function () {
      const counts = {}; // 과제별 제출 수: 제출이 있으면 제출 칸 구성을 못 바꾸게 하려고
      rows_(SHEET.SUBS, SUB_HEADERS.length).forEach(function (r) { const k = String(r[S.TASK]).trim(); if (k) counts[k] = (counts[k] || 0) + 1; });
      return allTasks_().map(function (t) {
        return { id: t.id, course: t.course, title: t.title, desc: t.desc, due: t.due ? koDate_(t.due) : '', finalDue: t.fin ? koDate_(t.fin) : '',
          dueAt: t.due ? t.due.getTime() : 0, finAt: t.fin ? t.fin.getTime() : 0,
          published: t.published, hasSlots: t.slots.length > 0, slots: t.slots, subCount: counts[t.id] || 0,
          gallery: t.gallery, galleryNames: t.galleryNames,
          scale: t.scale, graded: t.scale.length > 0, scoresOpen: t.scoresOpen, checks: t.checks,
          field: t.field.bands.length ? fieldText_(t.field) : '' };
      });
    })()
  };
}

/** 과제 하나의 전체 제출 현황 */
function apiTeacherTask(token, taskId) {
  if (!isTeacher_(token)) return expired_();
  const task = getTask_(String(taskId));
  if (!task) return fail_('과제를 찾을 수 없습니다.');
  const course = activeCourses_().filter(function (c) { return c.id === task.course; })[0];
  if (!course) return fail_('과제의 수업을 찾을 수 없습니다.');
  const subs = {};
  rows_(SHEET.SUBS, SUB_HEADERS.length).forEach(function (r) {
    if (String(r[S.TASK]).trim() === task.id) subs[normId_(r[S.ID])] = r;
  });
  const allow = allowSet_();
  const checked = checksMap_(task.id);
  const grades = {};
  rows_(SHEET.GRADES, GRADE_HEADERS.length).forEach(function (r) {
    if (String(r[G.TASK]).trim() === task.id) grades[normId_(r[G.ID])] = r;
  });
  const students = rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).filter(function (v) {
    const id = normId_(v[C.ID]);
    return validId_(id) && enrolled_(course.id, course.auto, id, v[C.COURSES]);
  }).map(function (v) {
    const id = normId_(v[C.ID]);
    const sub = subs[id];
    const g = grades[id];
    return {
      mark: g ? String(g[G.GRADE] || '').trim() : '',
      points: g && String(g[G.GRADE] || '').trim() ? Number(g[G.POINTS]) : null,
      confirmed: !!(g && g[G.CONF] instanceof Date),
      hasMemo: !!(g && String(g[G.MEMO] || '').trim()),
      stale: staleGrade_(g, sub),
      id: id, name: String(v[C.NAME]).trim(),
      grade: idParts_(id).grade, cls: idParts_(id).cls, num: idParts_(id).num,
      state: sub ? stateKey_(sub[S.STATE]) : 'none',
      lateDays: sub ? Number(sub[S.LATE] || 0) : 0,
      allowed: !!allow[task.id + '|' + id],
      note: boardNote_(statusOf_(v)), away: AWAY_STATUS.indexOf(statusOf_(v)) >= 0, alt: !!(sub && sub[S.ALT] === true),
      checks: (checked[task.id + '|' + id] || []).filter(function (x) { return task.checks.indexOf(x) >= 0; })
    };
  }).sort(function (a, b) { return a.id < b.id ? -1 : 1; });
  return { ok: true, taskId: task.id, students: students };
}

/** 채점한 뒤에 학생이 다시 제출했는가 */
function staleGrade_(gradeRow, subRow) {
  return !!(gradeRow && subRow && String(gradeRow[G.GRADE] || '').trim() &&
    gradeRow[G.AT] instanceof Date && subRow[S.AT] instanceof Date && subRow[S.AT].getTime() > gradeRow[G.AT].getTime());
}

function gradeView_(row) {
  const has = row && String(row[G.GRADE] || '').trim();
  return {
    mark: has ? String(row[G.GRADE]).trim() : '',
    points: has ? Number(row[G.POINTS]) : null,
    gradedAt: has && row[G.AT] instanceof Date ? koDate_(row[G.AT]) : '',
    memo: row ? String(row[G.MEMO] || '') : '',
    priv: row ? String(row[G.PRIV] || '') : '',
    confirmedAt: row && row[G.CONF] instanceof Date ? koDate_(row[G.CONF]) : '',
    confirmedPoints: row && row[G.CONF] instanceof Date ? Number(row[G.CONFP]) : null
  };
}

/** 학생 한 명의 제출·채점 세부 */
function apiTeacherDetail(token, taskId, studentId) {
  if (!isTeacher_(token)) return expired_();
  taskId = String(taskId); studentId = normId_(studentId);
  const task = getTask_(taskId);
  const sub = findSub_(taskId, studentId);
  const g = findGrade_(taskId, studentId);
  const st = findStudent_(studentId);
  const out = { ok: true, allowed: !!allowSet_()[taskId + '|' + studentId], submission: null, grade: gradeView_(g ? g.v : null), stale: staleGrade_(g ? g.v : null, sub ? sub.v : null),
    pin: !st ? 'none' : (lockMessage_(st.v) ? 'locked' : (st.v[C.HASH] ? 'set' : 'none')), // PIN 숫자는 저장하지 않아 상태만 알 수 있다
    status: st ? statusOf_(st.v) : '', statusList: STATUS_LIST, altStatus: ALT_STATUS,
    fieldTotal: st ? String(st.v[C.FIELD] === '' || st.v[C.FIELD] == null ? '' : st.v[C.FIELD]) : '' };
  if (!sub) return out;
  const v = sub.v;
  let thumb = '';
  if (v[S.THUMB]) {
    try { thumb = 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(String(v[S.THUMB])).getBlob().getBytes()); } catch (e) { noteErr_('대표 썸네일', e); }
  }
  out.submission = {
    at: v[S.AT] instanceof Date ? koDate_(v[S.AT]) : '',
    firstAt: v[S.FIRST] instanceof Date ? koDate_(v[S.FIRST]) : '',
    state: stateKey_(v[S.STATE]),
    lateDays: Number(v[S.LATE] || 0),
    count: Number(v[S.COUNT] || 1),
    alt: v[S.ALT] === true,
    thumb: thumb,
    files: filesOf_(v).map(function (f) {
      const slotDef = (v[S.ALT] === true ? ALT_SLOTS : (task ? task.slots : []))[f.s];
      const item = { name: shortName_(f.n), url: 'https://drive.google.com/file/d/' + f.id + '/view', small: '', text: f.x, slot: slotDef ? slotDef.name : '' };
      // 대표가 아닌 이미지는 드라이브의 작은 미리보기를 붙인다 (없으면 링크만)
      if (task && v[S.ALT] !== true && task.slots[f.s] && task.slots[f.s].kind === 'image' && !f.r) {
        try {
          const b = DriveApp.getFileById(f.id).getThumbnail();
          if (b) item.small = 'data:' + (b.getContentType() || 'image/png') + ';base64,' + Utilities.base64Encode(b.getBytes());
        } catch (e) { noteErr_('작은 미리보기', e); }
      }
      return item;
    }),
    zipUrl: v[S.ZIP] ? 'https://drive.google.com/file/d/' + v[S.ZIP] + '/view' : '',
    folderUrl: v[S.FOLDER] ? 'https://drive.google.com/drive/folders/' + v[S.FOLDER] : ''
  };
  return out;
}

/* ───────────── 교사: 과제 만들기·고치기 ───────────── */

const KIND_WORD = { text: '글', image: '이미지', pdf: 'PDF', file: '파일' };

/**
 * 과제 만들기·고치기.
 * d: { id, title, desc, dueAt, finAt, graded, scale, slots: [{ name, kind, min, max }], published }
 * 채점 여부는 배점 칸이 채워져 있는지로 구분한다(평가 = 배점 있음).
 */
function apiTeacherSaveTask(token, courseId, d) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); d = d || {};
  if (!activeCourses_().some(function (c) { return c.id === courseId; })) return fail_('수업을 찾을 수 없습니다.');
  const title = String(d.title || '').trim().slice(0, 60);
  if (!title) return fail_('과제 제목을 입력해 주세요.');
  const desc = String(d.desc || '').trim().slice(0, 500);
  const dueAt = Number(d.dueAt) || 0;
  if (!dueAt) return fail_('정시 마감을 정해 주세요.');
  const finAt = Number(d.finAt) || dueAt;
  if (finAt < dueAt) return fail_('최종 마감은 정시 마감보다 빠를 수 없습니다.');

  let scale = '';
  if (d.graded) {
    const parsed = parseScale_(d.scale);
    if (!parsed.length) return fail_('배점을 A:20, B:17 처럼 "등급:점수"를 쉼표로 이어 적어 주세요.');
    scale = parsed.map(function (x) { return x.g + ':' + x.p; }).join(', ');
  }
  let field = '';
  if (d.graded && String(d.field || '').trim()) {
    const f = fieldScale_(d.field);
    if (!f.bands.length) return fail_('현장실습 배점을 100:70, 95:63, 미제출:10 처럼 "총점 이상:점수"로 적어 주세요.');
    field = fieldText_(f);
  }

  const names = {};
  const slots = [];
  const list = d.slots || [];
  for (let i = 0; i < list.length; i++) {
    const name = String(list[i].name || '').replace(/[|;\n]/g, ' ').trim().slice(0, 20);
    const kind = KIND_WORD[list[i].kind] ? list[i].kind : 'file';
    if (!name) return fail_('제출 칸 이름을 모두 적어 주세요.');
    if (names[name]) return fail_('제출 칸 이름이 겹칩니다: ' + name);
    names[name] = true;
    let min = parseInt(list[i].min, 10); if (isNaN(min) || min < 0) min = 1;
    let max = parseInt(list[i].max, 10); if (isNaN(max) || max < 1) max = Math.max(min, 1);
    if (max < min) return fail_(name + ' 칸의 최대 개수가 최소보다 작습니다.');
    if (max > 10) return fail_(name + ' 칸은 최대 10개까지 받을 수 있습니다.');
    if (kind === 'text') { min = Math.min(min, 1); max = 1; }
    slots.push({ name: name, kind: kind, min: min, max: max });
  }
  const slotText = slots.map(function (s) { return s.name + '|' + KIND_WORD[s.kind] + '|' + s.min + '|' + s.max; }).join('; ');

  const sh = sheet_(SHEET.TASKS);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let taskId = String(d.id || '').trim();
  try {
    let row, keep = [false, false], scoresOpen = false;
    if (taskId) {
      const all = read_(sh, TASK_HEADERS.length);
      const at = all.map(function (r) { return String(r[0]).trim(); }).indexOf(taskId);
      if (at < 0 || String(all[at][1]).trim() !== courseId) return fail_(CHANGED_MSG);
      row = at + 2;
      keep = [all[at][8] === true, all[at][9] === true];
      scoresOpen = all[at][11] === true && !!scale;
      // 이미 낸 학생이 있으면 칸의 이름·종류·순서는 그대로여야 기존 제출물이 어긋나지 않는다
      if (findSubCount_(taskId) > 0) {
        const old = parseSlots_(all[at][7]);
        const same = old.length === slots.length && old.every(function (o, i) { return o.name === slots[i].name && o.kind === slots[i].kind; });
        if (!same) return fail_('이미 제출한 학생이 있어 제출 칸의 이름, 종류, 순서는 바꿀 수 없습니다. 개수만 바꿀 수 있습니다.');
      }
    } else {
      // 같은 초에 두 번 눌러도 과제ID가 겹치지 않게 한다
      const used = read_(sh, 1).map(function (r) { return String(r[0]).trim(); });
      const stamp = 'T' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss');
      taskId = stamp;
      for (let n = 2; used.indexOf(taskId) >= 0; n++) taskId = stamp + '-' + n;
      row = freeRow_(sh, 1);
    }
    sh.getRange(row, 1, 1, TASK_HEADERS.length).setValues([[taskId, courseId, title, desc, new Date(dueAt), new Date(finAt),
      d.published !== false, slotText, keep[0], keep[1], scale, scoresOpen, checkItems_((d.checks || []).join(',')).join(', '), field]]);
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', d.id ? '과제 수정' : '과제 만들기', courseId + ' · ' + title + (scale ? ' · 평가' : ''));
  if (field) { try { applyFieldAll_(taskId); } catch (e) {} } // 이미 총점을 넣어 둔 현장실습 학생은 이 과제에도 바로 점수가 들어간다
  return { ok: true, taskId: taskId, board: teacherBoard_() };
}

/** 체크 과제: 한 학생의 한 항목을 켜고 끈다 */
function apiTeacherCheck(token, taskId, sid, item, on) {
  if (!isTeacher_(token)) return expired_();
  const task = getTask_(String(taskId));
  if (!task) return fail_('과제를 찾을 수 없습니다.');
  sid = normId_(sid); item = String(item || '').trim();
  if (task.checks.indexOf(item) < 0) return fail_('과제 설정에서 바뀐 항목입니다. 새로고침해 주세요.');
  const st = rosterOf_(task.course).filter(function (x) { return x.id === sid; })[0];
  if (!st) return fail_('이 수업 학생이 아닙니다.');
  const sh = sheet_(SHEET.CHECKS);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let list;
  try {
    const rows = read_(sh, CHECK_HEADERS.length);
    const at = rows.map(function (r) { return String(r[0]).trim() + '|' + normId_(r[1]); }).indexOf(task.id + '|' + sid);
    list = [];
    if (at >= 0) { try { list = JSON.parse(String(rows[at][3] || '[]')); } catch (e) {} }
    list = list.filter(function (x) { return x !== item; });
    if (on === true) list.push(item);
    list = task.checks.filter(function (x) { return list.indexOf(x) >= 0; }); // 항목 순서대로
    const row = [task.id, sid, st.name, JSON.stringify(list), new Date()];
    if (at >= 0) sh.getRange(at + 2, 1, 1, row.length).setValues([row]);
    else sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, id: sid, checks: list };
}

function findSubCount_(taskId) {
  return rows_(SHEET.SUBS, SUB_HEADERS.length).filter(function (r) { return String(r[S.TASK]).trim() === taskId; }).length;
}

/* ───────────── 설문 ───────────── */
/*
 * 문항(JSON): [{ t: 'one'|'many'|'text', q: '질문', o: ['선지', ...], etc: 기타 칸, req: 필수 }]
 * 응답(JSON): 문항 순서대로 — one: '선지' 또는 '기타: 내용', many: ['선지', '기타: 내용'], text: '내용', 안 한 문항: ''
 * 익명 설문은 응답 줄에 학번·이름을 남기지 않고, 참여한 학번만 설문 줄에 번호순으로 모아 둔다.
 * 그래서 응답 기록만으로는 누가 무엇을 골랐는지 알 수 없다.
 */
const SV = { ID: 0, COURSE: 1, TITLE: 2, DESC: 3, ANON: 4, QS: 5, OPEN: 6, DUE: 7, PUB: 8, TOOK: 9 };
const ETC = '기타: ';
const SURVEY_TEXT_MAX = 2000;

function parseQs_(cell) {
  let list = [];
  try { list = JSON.parse(String(cell || '[]')); } catch (e) { list = []; }
  return Array.isArray(list) ? list.map(function (x) {
    const t = x && (x.t === 'many' || x.t === 'text') ? x.t : 'one';
    return { t: t, q: String(x && x.q || '').trim(), o: t === 'text' ? [] : (Array.isArray(x && x.o) ? x.o.map(String) : []), etc: t !== 'text' && !!(x && x.etc), req: !!(x && x.req) };
  }).filter(function (x) { return x.q; }) : [];
}
function surveyFromRow_(r) {
  const due = r[SV.DUE] instanceof Date ? r[SV.DUE] : null;
  return {
    id: String(r[SV.ID]).trim(), course: String(r[SV.COURSE]).trim(), title: String(r[SV.TITLE] || '').trim(),
    desc: String(r[SV.DESC] || ''), anon: r[SV.ANON] === true, qs: parseQs_(r[SV.QS]),
    open: r[SV.OPEN] === true && (!due || due.getTime() > Date.now()), switchOn: r[SV.OPEN] === true,
    due: due, published: r[SV.PUB] === true,
    took: String(r[SV.TOOK] || '').split(',').map(function (x) { return x.trim(); }).filter(String)
  };
}
function findSurvey_(id) {
  const sh = sheet_(SHEET.SURVEYS);
  const rows = read_(sh, SURVEY_HEADERS.length);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][SV.ID]).trim() === id) return { sh: sh, row: i + 2, v: rows[i], s: surveyFromRow_(rows[i]) };
  return null;
}
function answersOf_(surveyId) {
  return rows_(SHEET.ANSWERS, ANSWER_HEADERS.length).map(function (r, i) {
    if (String(r[0]).trim() !== surveyId) return null;
    let a = [];
    try { a = JSON.parse(String(r[4] || '[]')); } catch (e) { a = []; }
    return { row: i + 2, id: normId_(r[1]), name: String(r[2] || '').trim(), at: r[3], a: Array.isArray(a) ? a : [] };
  }).filter(Boolean);
}

/** 학생 화면: 내 수업의 게시된 설문 */
function readSurveys_(ids, studentId) {
  const surveys = rows_(SHEET.SURVEYS, SURVEY_HEADERS.length).map(surveyFromRow_).filter(function (s) {
    return s.id && s.published && ids.indexOf(s.course) >= 0 && s.qs.length;
  });
  if (!surveys.length) return [];
  const mine = {};
  rows_(SHEET.ANSWERS, ANSWER_HEADERS.length).forEach(function (r) {
    if (normId_(r[1]) !== studentId) return;
    try { mine[String(r[0]).trim()] = JSON.parse(String(r[4] || '[]')); } catch (e) {}
  });
  return surveys.map(function (s) {
    const done = s.anon ? s.took.indexOf(studentId) >= 0 : !!mine[s.id];
    return { id: s.id, course: s.course, title: s.title, desc: s.desc, anon: s.anon, qs: s.qs, open: s.open,
      due: s.due ? koDate_(s.due) : '', done: done, mine: !s.anon && mine[s.id] ? mine[s.id] : null };
  });
}

/** 응답 다듬기: 문항에 맞지 않는 값은 거른다. 문제가 있으면 안내 문구(문자열)를 돌려준다. */
function cleanAnswers_(qs, answers) {
  if (!Array.isArray(answers)) return '응답을 다시 보내 주세요.';
  const out = [];
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i], raw = answers[i], label = (i + 1) + '번 문항';
    const etc = function (v) {
      const t = String(v || '');
      if (t.indexOf(ETC) !== 0) return null;
      const body = t.slice(ETC.length).trim().slice(0, 200);
      return q.etc && body ? ETC + body : '';
    };
    if (q.t === 'text') {
      const t = String(raw == null ? '' : raw).trim();
      if (t.length > SURVEY_TEXT_MAX) return label + '은 ' + SURVEY_TEXT_MAX + '자까지 쓸 수 있습니다.';
      out.push(t);
    } else if (q.t === 'one') {
      let v = String(raw == null ? '' : raw);
      if (v.indexOf(ETC) === 0) { v = etc(v); if (v === '') return label + '의 기타 칸에 내용을 적어 주세요.'; }
      else if (v && q.o.indexOf(v) < 0) return label + '을 다시 골라 주세요.';
      out.push(v || '');
    } else {
      const list = [];
      (Array.isArray(raw) ? raw : []).forEach(function (x) {
        const v = String(x);
        if (v.indexOf(ETC) === 0) { const e = etc(v); if (e) list.push(e); else if (e === '') list.push(null); }
        else if (q.o.indexOf(v) >= 0 && list.indexOf(v) < 0) list.push(v);
      });
      if (list.indexOf(null) >= 0) return label + '의 기타 칸에 내용을 적어 주세요.';
      out.push(list);
    }
    const empty = Array.isArray(out[i]) ? !out[i].length : !out[i];
    if (q.req && empty) return label + '에 답해 주세요.';
  }
  return out;
}

function apiSubmitSurvey(token, surveyId, answers) {
  const st = sessionStudent_(token);
  if (!st) return expired_();
  const id = normId_(st.v[C.ID]);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const f = findSurvey_(String(surveyId));
    if (!f || !f.s.published) return fail_('설문을 찾을 수 없습니다.');
    const s = f.s;
    if (coursesOf_(id, st.v[C.COURSES]).map(function (c) { return c.id; }).indexOf(s.course) < 0) return fail_('이 설문의 대상이 아닙니다.');
    if (!s.open) return fail_('응답을 받지 않는 설문입니다.');
    const clean = cleanAnswers_(s.qs, answers);
    if (typeof clean === 'string') return fail_(clean);
    const ans = sheet_(SHEET.ANSWERS);
    if (s.anon) {
      if (s.took.indexOf(id) >= 0) return fail_('이미 응답했습니다. 익명 설문은 응답을 고칠 수 없습니다.');
      // 응답에는 누구인지와 시각을 남기지 않는다. 참여 명단은 번호순이라 응답 순서와 이어지지 않는다.
      ans.appendRow([s.id, '', '', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), JSON.stringify(clean)]);
      const took = s.took.concat([id]).sort();
      f.sh.getRange(f.row, SV.TOOK + 1).setValue(took.join(','));
    } else {
      const name = String(st.v[C.NAME]).trim();
      const old = answersOf_(s.id).filter(function (a) { return a.id === id; })[0];
      const row = [s.id, id, name, new Date(), JSON.stringify(clean)];
      if (old) ans.getRange(old.row, 1, 1, row.length).setValues([row]);
      else ans.appendRow(row);
      log_(id, name, old ? '설문 응답 수정' : '설문 응답', s.title);
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, home: buildHome_(findStudent_(id).v) };
}

/* 교사: 설문 목록·만들기·결과 */
function rosterOf_(courseId) {
  const course = activeCourses_().filter(function (c) { return c.id === courseId; })[0];
  if (!course) return [];
  return rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).filter(function (v) {
    const id = normId_(v[C.ID]);
    return validId_(id) && enrolled_(course.id, course.auto, id, v[C.COURSES]);
  }).map(function (v) {
    const id = normId_(v[C.ID]), p = idParts_(id);
    return { id: id, name: String(v[C.NAME]).trim(), cls: p.cls, num: p.num };
  });
}
function teacherSurveys_(courseId) {
  const counts = {};
  rows_(SHEET.ANSWERS, ANSWER_HEADERS.length).forEach(function (r) { const k = String(r[0]).trim(); if (k) counts[k] = (counts[k] || 0) + 1; });
  const target = rosterOf_(courseId).length;
  const list = rows_(SHEET.SURVEYS, SURVEY_HEADERS.length).map(surveyFromRow_).filter(function (s) { return s.id && s.course === courseId; })
    .map(function (s) {
      return { id: s.id, title: s.title, desc: s.desc, anon: s.anon, qs: s.qs, open: s.open, switchOn: s.switchOn, published: s.published,
        due: s.due ? koDate_(s.due) : '', dueAt: s.due ? s.due.getTime() : 0, count: counts[s.id] || 0, target: target };
    });
  list.reverse(); // 최근에 만든 설문이 위로
  return { ok: true, courseId: courseId, surveys: list };
}
function apiTeacherSurveys(token, courseId) {
  if (!isTeacher_(token)) return expired_();
  return teacherSurveys_(String(courseId));
}

/** 설문 만들기·고치기. d: { id, title, desc, anon, qs, open, dueAt, published } */
function apiTeacherSaveSurvey(token, courseId, d) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); d = d || {};
  if (!activeCourses_().some(function (c) { return c.id === courseId; })) return fail_('수업을 찾을 수 없습니다.');
  const title = String(d.title || '').trim().slice(0, 60);
  if (!title) return fail_('설문 제목을 입력해 주세요.');
  const qs = [];
  const raw = Array.isArray(d.qs) ? d.qs : [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i].t === 'many' || raw[i].t === 'text' ? raw[i].t : 'one';
    const q = String(raw[i].q || '').trim().slice(0, 200);
    if (!q) return fail_((i + 1) + '번 문항의 질문을 적어 주세요.');
    let o = [];
    if (t !== 'text') {
      (Array.isArray(raw[i].o) ? raw[i].o : String(raw[i].o || '').split('\n')).forEach(function (x) {
        x = String(x).trim().slice(0, 100);
        if (x && x.indexOf(ETC) !== 0 && o.indexOf(x) < 0) o.push(x);
      });
      if (o.length + (raw[i].etc ? 1 : 0) < 2) return fail_((i + 1) + '번 문항의 선지를 두 개 이상 적어 주세요.');
      if (o.length > 30) return fail_((i + 1) + '번 문항의 선지는 30개까지입니다.');
    }
    qs.push({ t: t, q: q, o: o, etc: t !== 'text' && !!raw[i].etc, req: !!raw[i].req });
  }
  if (!qs.length) return fail_('문항을 하나 이상 넣어 주세요.');
  if (qs.length > 40) return fail_('문항은 40개까지입니다.');
  const dueAt = Number(d.dueAt) || 0;

  const sh = sheet_(SHEET.SURVEYS);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let sid = String(d.id || '').trim();
  try {
    let row, took = '', anon = !!d.anon, qsCell = JSON.stringify(qs);
    if (sid) {
      const f = findSurvey_(sid);
      if (!f || f.s.course !== courseId) return fail_(CHANGED_MSG);
      row = f.row;
      took = String(f.v[SV.TOOK] || '');
      // 응답이 들어온 뒤에는 문항과 익명 여부를 바꾸지 않는다 (이미 낸 응답과 어긋나지 않게)
      if (answersOf_(sid).length) {
        if (anon !== f.s.anon) return fail_('응답이 들어온 설문은 익명 여부를 바꿀 수 없습니다.');
        if (qsCell !== JSON.stringify(f.s.qs)) return fail_('응답이 들어온 설문은 문항을 바꿀 수 없습니다. 제목, 설명, 마감, 응답 받기만 고칠 수 있습니다.');
      }
    } else {
      const used = read_(sh, 1).map(function (r) { return String(r[0]).trim(); });
      const stamp = 'S' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss');
      sid = stamp;
      for (let n = 2; used.indexOf(sid) >= 0; n++) sid = stamp + '-' + n;
      row = freeRow_(sh, 1);
    }
    sh.getRange(row, 1, 1, SURVEY_HEADERS.length).setValues([[sid, courseId, title, String(d.desc || '').trim().slice(0, 1000), anon, qsCell,
      d.open !== false, dueAt ? new Date(dueAt) : '', d.published !== false, took]]);
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', d.id ? '설문 수정' : '설문 만들기', courseId + ' · ' + title);
  const res = teacherSurveys_(courseId);
  res.surveyId = sid;
  return res;
}

/** 설문과 그 응답을 함께 지운다. */
function apiTeacherDeleteSurvey(token, surveyId) {
  if (!isTeacher_(token)) return expired_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let f;
  try {
    f = findSurvey_(String(surveyId));
    if (!f) return fail_(CHANGED_MSG);
    const ans = sheet_(SHEET.ANSWERS);
    answersOf_(f.s.id).map(function (a) { return a.row; }).sort(function (a, b) { return b - a; })
      .forEach(function (r) { ans.deleteRow(r); });
    f.sh.deleteRow(f.row);
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', '설문 삭제', f.s.title);
  return teacherSurveys_(f.s.course);
}

/** 결과: 문항별 집계, 주관식·기타 모음, 미응답자, 표 복사용 줄 */
function apiTeacherSurveyResult(token, surveyId) {
  if (!isTeacher_(token)) return expired_();
  const f = findSurvey_(String(surveyId));
  if (!f) return fail_('설문을 찾을 수 없습니다.');
  const s = f.s, answers = answersOf_(s.id), roster = rosterOf_(s.course);
  const did = {};
  if (s.anon) s.took.forEach(function (id) { did[id] = true; });
  else answers.forEach(function (a) { did[a.id] = true; });
  const who = function (a) { if (s.anon) return ''; const p = idParts_(a.id); return p.cls + '반 ' + p.num + '번 ' + a.name; };
  const questions = s.qs.map(function (q, i) {
    const out = { t: q.t, q: q.q, req: q.req, answered: 0 };
    if (q.t === 'text') {
      out.texts = [];
      answers.forEach(function (a) { const v = String(a.a[i] || '').trim(); if (v) { out.answered++; out.texts.push({ who: who(a), text: v }); } });
      return out;
    }
    const counts = q.o.map(function () { return 0; });
    let etcCount = 0;
    out.etcTexts = [];
    answers.forEach(function (a) {
      const picked = q.t === 'many' ? (Array.isArray(a.a[i]) ? a.a[i] : []) : (a.a[i] ? [a.a[i]] : []);
      if (picked.length) out.answered++;
      picked.forEach(function (v) {
        v = String(v);
        if (v.indexOf(ETC) === 0) { etcCount++; out.etcTexts.push({ who: who(a), text: v.slice(ETC.length) }); }
        else { const k = q.o.indexOf(v); if (k >= 0) counts[k]++; }
      });
    });
    out.options = q.o.map(function (o, k) { return { label: o, count: counts[k] }; });
    if (q.etc) out.options.push({ label: '기타', count: etcCount, etc: true });
    return out;
  });
  // 표 복사용: 한 줄에 응답 하나 (익명이면 이름 칸 없음)
  const head = (s.anon ? ['번호'] : ['반', '번호', '이름']).concat(s.qs.map(function (q, i) { return (i + 1) + '. ' + q.q; }));
  const sorted = s.anon ? answers : answers.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });
  const table = [head].concat(sorted.map(function (a, n) {
    const p = idParts_(a.id || '0');
    const cells = s.qs.map(function (q, i) { const v = a.a[i]; return Array.isArray(v) ? v.join(', ') : String(v || ''); });
    return (s.anon ? [String(n + 1)] : [String(p.cls), String(p.num), a.name]).concat(cells);
  }));
  return {
    ok: true,
    survey: { id: s.id, title: s.title, desc: s.desc, anon: s.anon, open: s.open, due: s.due ? koDate_(s.due) : '' },
    count: answers.length, target: roster.length,
    missing: roster.filter(function (st) { return !did[st.id]; }).map(function (st) { return { cls: st.cls, num: st.num, name: st.name }; }),
    questions: questions, table: table
  };
}

/* ───────────── 메인 짤 공모 ───────────── */
/*
 * 학생이 밈 패러디 짤을 올리면 '대기'. 교사가 '후보'로 올린 것만 학생에게 보이고 투표를 받는다(한 사람 한 표, 표 수는 교사만 본다).
 * 교사가 하나를 고르면 '바로' 방식은 즉시, '정기' 방식은 정해 둔 요일·시각에 로그인 화면의 메인이 된다.
 * 교사가 고르지 않으면 메인은 바뀌지 않는다.
 */
const MM = { ID: 0, SID: 1, NAME: 2, AT: 3, CAP: 4, STATE: 5, ISSUE: 6, FILE: 7, THUMB: 8, VOTES: 9, SHOW: 10 };
const MEME_PENDING_MAX = 3;           // 한 학생이 동시에 올려 둘 수 있는 개수(대기+후보)
const MEME_IMG_MAX = 160000;          // 메인 그림 base64 글자 수 상한 (로그인 화면에 그대로 실린다)
const MEME_THUMB_MAX = 45000;         // 미리보기 base64 상한 (시트 칸 하나에 들어간다)
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

function memeProps_() {
  const p = PropertiesService.getScriptProperties();
  const day = Number(p.getProperty('MEME_DAY')), hour = Number(p.getProperty('MEME_HOUR'));
  return { p: p, mode: p.getProperty('MEME_MODE') === '정기' ? '정기' : '바로',
    day: isNaN(day) || p.getProperty('MEME_DAY') === null ? 1 : day, hour: isNaN(hour) || p.getProperty('MEME_HOUR') === null ? 8 : hour,
    cur: p.getProperty('MEME_CUR') || '', next: p.getProperty('MEME_NEXT') || '', nextAt: Number(p.getProperty('MEME_NEXT_AT')) || 0,
    issue: Number(p.getProperty('MEME_ISSUE')) || 0 };
}
function memeRows_() {
  const sh = sheet_(SHEET.MEMES);
  return { sh: sh, rows: read_(sh, MEME_HEADERS.length) };
}
function memeIndex_(rows, id) { for (let i = 0; i < rows.length; i++) if (String(rows[i][MM.ID]).trim() === id) return i; return -1; }
function votesOf_(r) { return String(r[MM.VOTES] || '').split(',').map(function (x) { return x.trim(); }).filter(String); }
const TEACHER_SID = '교사'; // 선생님이 직접 올린 짤의 학번 칸
function classLabel_(sid) { if (sid === TEACHER_SID) return '선생님'; const p = idParts_(sid); return p.grade + '학년 ' + p.cls + '반'; }
/** 올린 사람이 '이름 밝히기'를 골랐을 때만 표시한다. 안 골랐으면 아무것도 보이지 않는다. */
function creditOf_(r) {
  if (r[MM.SHOW] !== true) return '';
  const sid = normId_(r[MM.SID]);
  return sid === TEACHER_SID ? '선생님' : classLabel_(sid) + ' ' + String(r[MM.NAME] || '').trim();
}
/** 다음 정기 교체 시각: 정해 둔 요일·시각 중 지금 이후로 가장 가까운 때 */
function nextSlot_(day, hour) {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600000);
  let t = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), hour) - 9 * 3600000;
  t += ((day - kst.getUTCDay() + 7) % 7) * 86400000;
  if (t <= now.getTime()) t += 7 * 86400000;
  return t;
}
/** 고른 짤을 메인으로 올린다: 예전 메인은 지난호로, 투표는 새로 시작 */
function promoteMeme_(id) {
  const m = memeProps_(), t = memeRows_(), i = memeIndex_(t.rows, id);
  if (i < 0) return false;
  const issue = m.issue + 1;
  t.rows.forEach(function (r, k) {
    if (k === i) return;
    if (r[MM.STATE] === '메인') t.sh.getRange(k + 2, MM.STATE + 1).setValue('지난호');
    if (r[MM.STATE] === '후보' && r[MM.VOTES]) t.sh.getRange(k + 2, MM.VOTES + 1).setValue('');
  });
  t.sh.getRange(i + 2, MM.STATE + 1, 1, 2).setValues([['메인', issue]]);
  t.sh.getRange(i + 2, MM.VOTES + 1).setValue('');
  m.p.setProperties({ MEME_CUR: id, MEME_ISSUE: String(issue), MEME_NEXT: '', MEME_NEXT_AT: '' });
  CacheService.getScriptCache().remove('meme:main');
  log_('', '교사', '메인 짤 교체', issue + '호 · ' + String(t.rows[i][MM.CAP] || ''));
  return true;
}
/** 정기 방식: 예약해 둔 짤의 교체 시각이 지났으면 지금 바꾼다 (접속할 때마다 확인) */
function memeTick_() {
  const m = memeProps_();
  if (!m.next || !m.nextAt || Date.now() < m.nextAt) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    const again = memeProps_();
    if (again.next && again.nextAt && Date.now() >= again.nextAt) promoteMeme_(again.next);
  } finally { lock.releaseLock(); }
}
/** 로그인 화면에 걸 메인 짤 (그림은 캐시에 둬서 매번 드라이브를 읽지 않는다) */
function memeMain_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('meme:main');
  if (hit) return hit === 'none' ? null : JSON.parse(hit);
  const m = memeProps_();
  let out = null;
  if (m.cur) {
    const t = memeRows_(), i = memeIndex_(t.rows, m.cur);
    if (i >= 0 && t.rows[i][MM.STATE] === '메인') {
      const r = t.rows[i];
      const b64 = Utilities.base64Encode(DriveApp.getFileById(String(r[MM.FILE])).getBlob().getBytes());
      out = { src: 'data:image/jpeg;base64,' + b64, caption: String(r[MM.CAP] || ''), issue: Number(r[MM.ISSUE]) || m.issue,
        credit: creditOf_(r) };
    }
  }
  const text = out ? JSON.stringify(out) : 'none';
  if (text.length < 98000) { try { cache.put('meme:main', text, 21600); } catch (e) {} }
  return out;
}
/** 학생 화면: 이번 호, 투표할 후보, 내가 올린 것 */
function studentMeme_(sid) {
  const m = memeProps_(), rows = memeRows_().rows;
  const view = function (r) { return { id: String(r[MM.ID]).trim(), caption: String(r[MM.CAP] || ''), thumb: String(r[MM.THUMB] || '') }; };
  let main = null;
  const candidates = [], mine = [];
  let myVote = '';
  rows.forEach(function (r) {
    const id = String(r[MM.ID]).trim();
    if (!id) return;
    const st = r[MM.STATE];
    if (st === '메인' && id === m.cur) { main = view(r); main.issue = Number(r[MM.ISSUE]) || m.issue; main.credit = creditOf_(r); }
    // 투표는 없앴다: 선생님이 직접 고른다. 예전 '후보'는 학생에게 '확인 중'으로만 보인다
    if (normId_(r[MM.SID]) === sid && st !== '지난호') { const v = view(r); v.state = st === '메인' ? '메인' : '대기'; mine.push(v); } // 숨김은 본인에게 '검토 중'으로만 보인다
  });
  const open = mine.filter(function (x) { return x.state === '대기' || x.state === '후보'; }).length;
  return { main: main, candidates: candidates, myVote: myVote, mine: mine.reverse().slice(0, 6), canSubmit: open < MEME_PENDING_MAX, max: MEME_PENDING_MAX };
}
function cleanB64_(s, max) {
  s = String(s || '');
  return s.length > 20 && s.length <= max && /^[A-Za-z0-9+\/=]+$/.test(s) ? s : '';
}
function memeFolder_() {
  const root = rootFolder_();
  const it = root.getFoldersByName('메인 짤 공모');
  return it.hasNext() ? it.next() : root.createFolder('메인 짤 공모');
}

function apiMemeSubmit(token, img, thumb, caption, show) {
  const st = sessionStudent_(token);
  if (!st) return expired_();
  const sid = normId_(st.v[C.ID]), name = String(st.v[C.NAME]).trim();
  img = cleanB64_(img, MEME_IMG_MAX); thumb = cleanB64_(thumb, MEME_THUMB_MAX);
  if (!img || !thumb) return fail_('그림을 다시 골라 주세요. jpg나 png 사진·캡처만 올릴 수 있습니다.');
  caption = String(caption || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!studentMeme_(sid).canSubmit) return fail_('검토 중인 짤이 ' + MEME_PENDING_MAX + '개 있어요. 선생님이 정리하면 다시 올릴 수 있습니다.');
    // 같은 초에 두 번 눌러도 겹치지 않는 ID
    const used = memeRows_().rows.map(function (r) { return String(r[MM.ID]).trim(); });
    const stamp = 'M' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + sid.slice(-3);
    let id = stamp;
    for (let n = 2; used.indexOf(id) >= 0; n++) id = stamp + '-' + n;
    const file = memeFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(img), 'image/jpeg', id + '_' + sid + '.jpg'));
    const sh = sheet_(SHEET.MEMES);
    sh.getRange(sh.getLastRow() + 1, 1, 1, MEME_HEADERS.length).setValues([[id, sid, name, new Date(), caption, '대기', '', file.getId(), thumb, '', show === true]]);
  } finally {
    lock.releaseLock();
  }
  log_(sid, name, '메인 짤 올림', caption);
  return { ok: true, meme: studentMeme_(sid) };
}

/** 한 사람 한 표. 다른 후보를 누르면 표가 옮겨 가고, 같은 후보를 다시 누르면 취소된다. */
function apiMemeVote(token, id) {
  const st = sessionStudent_(token);
  if (!st) return expired_();
  const sid = normId_(st.v[C.ID]);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = memeRows_(), i = memeIndex_(t.rows, String(id));
    if (i < 0 || t.rows[i][MM.STATE] !== '후보') return fail_('지금 투표할 수 없는 짤입니다.');
    const already = votesOf_(t.rows[i]).indexOf(sid) >= 0;
    t.rows.forEach(function (r, k) {
      if (r[MM.STATE] !== '후보') return;
      const v = votesOf_(r).filter(function (x) { return x !== sid; });
      if (k === i && !already) v.push(sid);
      if (v.join(',') !== votesOf_(r).join(',')) t.sh.getRange(k + 2, MM.VOTES + 1).setValue(v.join(','));
    });
  } finally {
    lock.releaseLock();
  }
  return { ok: true, meme: studentMeme_(sid) };
}

/** 학생이 자기 짤을 거둬들인다 (메인이 되기 전까지만) */
function apiMemeWithdraw(token, id) {
  const st = sessionStudent_(token);
  if (!st) return expired_();
  const sid = normId_(st.v[C.ID]);
  const t = memeRows_(), i = memeIndex_(t.rows, String(id));
  if (i < 0 || normId_(t.rows[i][MM.SID]) !== sid || ['대기', '후보', '숨김'].indexOf(t.rows[i][MM.STATE]) < 0) return fail_('거둘 수 없는 짤입니다.');
  if (memeProps_().next === String(id)) return fail_('선생님이 다음 메인으로 골라 둔 짤이라 거둘 수 없습니다.');
  t.sh.deleteRow(i + 2);
  try { DriveApp.getFileById(String(t.rows[i][MM.FILE])).setTrashed(true); } catch (e) {}
  return { ok: true, meme: studentMeme_(sid) };
}

/* 교사: 메인 짤 관리 */
function teacherMemes_() {
  const m = memeProps_(), rows = memeRows_().rows;
  const list = rows.map(function (r) {
    const id = String(r[MM.ID]).trim();
    if (!id) return null;
    const sid = normId_(r[MM.SID]), p = sid === TEACHER_SID ? null : idParts_(sid);
    return { id: id, who: p ? p.cls + '반 ' + p.num + '번 ' + String(r[MM.NAME] || '') : '선생님', caption: String(r[MM.CAP] || ''), state: String(r[MM.STATE] || '대기'),
      issue: Number(r[MM.ISSUE]) || 0, votes: votesOf_(r).length, thumb: String(r[MM.THUMB] || ''), show: r[MM.SHOW] === true,
      at: r[MM.AT] instanceof Date ? Utilities.formatDate(r[MM.AT], TZ, 'M/d HH:mm') : '' };
  }).filter(Boolean).reverse();
  return { ok: true, mode: m.mode, day: m.day, hour: m.hour, cur: m.cur, next: m.next,
    nextAt: m.next && m.nextAt ? koDate_(new Date(m.nextAt)) : '', slot: DAY_NAMES[m.day] + '요일 ' + m.hour + '시', issue: m.issue, items: list };
}
function apiTeacherMemes(token) {
  if (!isTeacher_(token)) return expired_();
  memeTick_();
  return teacherMemes_();
}
/** 선생님이 직접 올리기. how: '후보'(학생 투표에 넣기) 또는 '메인'(바로 걸기 / 정기 방식이면 다음 호 예약) */
function apiTeacherMemeUpload(token, img, thumb, caption, how, show) {
  if (!isTeacher_(token)) return expired_();
  img = cleanB64_(img, MEME_IMG_MAX); thumb = cleanB64_(thumb, MEME_THUMB_MAX);
  if (!img || !thumb) return fail_('그림을 다시 골라 주세요. jpg나 png 사진·캡처만 올릴 수 있습니다.');
  caption = String(caption || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let id;
  try {
    const used = memeRows_().rows.map(function (r) { return String(r[MM.ID]).trim(); });
    const stamp = 'M' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + 'T';
    id = stamp;
    for (let n = 2; used.indexOf(id) >= 0; n++) id = stamp + '-' + n;
    const file = memeFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(img), 'image/jpeg', id + '_teacher.jpg'));
    const sh = sheet_(SHEET.MEMES);
    sh.getRange(sh.getLastRow() + 1, 1, 1, MEME_HEADERS.length).setValues([[id, TEACHER_SID, '선생님', new Date(), caption, '대기', '', file.getId(), thumb, '', show === true]]);
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', '메인 짤 올림', caption);
  return how === '메인' ? apiTeacherMemePick(token, id) : teacherMemes_();
}

/** 상태 바꾸기: 후보로 올리기, 숨기기, 대기로 돌리기 */
function apiTeacherMemeState(token, id, state) {
  if (!isTeacher_(token)) return expired_();
  if (['대기', '후보', '숨김'].indexOf(state) < 0) return fail_('바꿀 수 없는 상태입니다.');
  const t = memeRows_(), i = memeIndex_(t.rows, String(id));
  if (i < 0) return fail_(CHANGED_MSG);
  if (t.rows[i][MM.STATE] === '메인') return fail_('지금 메인인 짤입니다. 메인을 내린 뒤에 바꿔 주세요.');
  t.sh.getRange(i + 2, MM.STATE + 1).setValue(state);
  const m = memeProps_();
  if (m.next === String(id)) m.p.setProperties({ MEME_NEXT: '', MEME_NEXT_AT: '' }); // 예약해 둔 짤을 숨기면 예약도 취소
  return teacherMemes_();
}
/** 메인으로 고르기: '바로'면 지금, '정기'면 다음 교체 시각에 */
function apiTeacherMemePick(token, id) {
  if (!isTeacher_(token)) return expired_();
  const t = memeRows_(), i = memeIndex_(t.rows, String(id));
  if (i < 0 || ['대기', '후보', '숨김', '지난호'].indexOf(t.rows[i][MM.STATE]) < 0) return fail_(CHANGED_MSG);
  const m = memeProps_();
  if (m.mode === '바로') promoteMeme_(String(id));
  else m.p.setProperties({ MEME_NEXT: String(id), MEME_NEXT_AT: String(nextSlot_(m.day, m.hour)) });
  return teacherMemes_();
}
function apiTeacherMemeCancelNext(token) {
  if (!isTeacher_(token)) return expired_();
  memeProps_().p.setProperties({ MEME_NEXT: '', MEME_NEXT_AT: '' });
  return teacherMemes_();
}
/** 메인 내리기: 로그인 화면에 아무것도 걸지 않는다 */
function apiTeacherMemeTakeDown(token) {
  if (!isTeacher_(token)) return expired_();
  const m = memeProps_(), t = memeRows_(), i = memeIndex_(t.rows, m.cur);
  if (i >= 0) t.sh.getRange(i + 2, MM.STATE + 1).setValue('지난호');
  m.p.setProperty('MEME_CUR', '');
  CacheService.getScriptCache().remove('meme:main');
  return teacherMemes_();
}
function apiTeacherMemeSettings(token, mode, day, hour) {
  if (!isTeacher_(token)) return expired_();
  day = Math.max(0, Math.min(6, parseInt(day, 10) || 0)); hour = Math.max(0, Math.min(23, parseInt(hour, 10) || 0));
  const m = memeProps_();
  m.p.setProperties({ MEME_MODE: mode === '정기' ? '정기' : '바로', MEME_DAY: String(day), MEME_HOUR: String(hour) });
  if (m.next) {
    if (mode === '정기') m.p.setProperty('MEME_NEXT_AT', String(nextSlot_(day, hour)));
    else promoteMeme_(m.next); // '바로'로 바꾸면 예약해 둔 짤을 지금 건다
  }
  return teacherMemes_();
}
function apiTeacherMemeDelete(token, id) {
  if (!isTeacher_(token)) return expired_();
  const m = memeProps_(), t = memeRows_(), i = memeIndex_(t.rows, String(id));
  if (i < 0) return fail_(CHANGED_MSG);
  if (String(id) === m.cur) return fail_('지금 메인인 짤은 지울 수 없습니다. 먼저 내려 주세요.');
  if (String(id) === m.next) m.p.setProperties({ MEME_NEXT: '', MEME_NEXT_AT: '' });
  t.sh.deleteRow(i + 2);
  try { DriveApp.getFileById(String(t.rows[i][MM.FILE])).setTrashed(true); } catch (e) {}
  return teacherMemes_();
}

/* ───────────── 출결 (담임 학급, 교사 전용) ───────────── */
/*
 * 날짜별로 '출석이 아닌 학생'만 한 줄씩 남긴다. 기록이 없으면 출석.
 * 유형: 결석·지각·조퇴·결과, 구분: 질병·미인정·인정·기타
 * 교시: 결과는 빠진 교시들(예: 3,4), 조퇴는 떠난 교시 하나(예: 5 → 5교시부터)
 */
const AT = { DATE: 0, COURSE: 1, SID: 2, NAME: 3, TYPE: 4, CAT: 5, PER: 6, REASON: 7, NEIS: 8, AT: 9, KIND: 10, DOCS: 11, DOCNAME: 12, PHOTOS: 13 };
// 인정 사유와 받아야 할 서류 (기타는 선생님이 서류 이름을 직접 적거나 '없음')
const ATT_KINDS = ['생리통', '현장체험(국내)', '현장체험(국외)', '대입', '교내행사', '현장실습', '기타'];
const KIND_DOCS = { '생리통': ['출결계'], '현장체험(국내)': ['출결계', '신청서', '보고서'], '현장체험(국외)': ['출결계', '신청서', '보고서'],
  '대입': ['증빙서류'], '교내행사': [], '현장실습': [] };
const SICK_DOC = '병원증빙'; // 연속 이틀 정도는 전날 서류 한 장으로 갈음할 수 있다
const ATT_TYPES = ['결석', '지각', '조퇴', '결과'];
const ATT_CATS = ['질병', '미인정', '인정', '기타'];
const PERIODS_BY_DAY = [6, 6, 7, 7, 6, 6, 6]; // 일~토 하루 교시 수 (이 학교: 화·수 7교시)

function attDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function dayOf_(date) { const p = date.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); }
function periodsOf_(date) { return PERIODS_BY_DAY[dayOf_(date)]; }
/** 출결: 모든 수업(학급·교과·동아리). 학생 명단(학번순)과 함께 돌려준다. */
function attCourse_(courseId) {
  const c = activeCourses_().filter(function (x) { return x.id === courseId; })[0];
  if (!c) return null;
  const notes = {};
  rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).forEach(function (v) { notes[normId_(v[C.ID])] = boardNote_(statusOf_(v)); });
  const roster = rosterOf_(courseId).sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  roster.forEach(function (s) { s.note = notes[s.id] || ''; });
  return { course: c, roster: roster };
}
function attRows_(courseId) {
  const sh = sheet_(SHEET.ATTEND);
  const rows = read_(sh, ATTEND_HEADERS.length);
  return { sh: sh, rows: rows, mine: rows.map(function (r, i) {
    if (String(r[AT.COURSE]).trim() !== courseId) return null;
    const d = attDate_(r[AT.DATE]);
    return d ? { i: i, date: d, sid: normId_(r[AT.SID]), r: r } : null;
  }).filter(Boolean) };
}
/** 이 기록에 받아야 할 서류 이름들 */
function attNeed_(type, cat, kind, docName) {
  if (cat === '질병') return type === '결석' ? ['출결계', SICK_DOC] : [SICK_DOC];
  if (cat !== '인정') return [];
  if (kind === '기타') return docName && docName !== '없음' ? [docName] : [];
  return (KIND_DOCS[kind] || []).slice();
}
function attDocs_(v) { try { const o = JSON.parse(String(v || '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function attView_(r) {
  const v = { type: String(r[AT.TYPE] || ''), cat: String(r[AT.CAT] || ''),
    periods: String(r[AT.PER] || '').split(',').map(Number).filter(function (n) { return n > 0; }),
    reason: String(r[AT.REASON] || ''), neis: r[AT.NEIS] === true,
    kind: String(r[AT.KIND] || ''), docName: String(r[AT.DOCNAME] || ''), docs: attDocs_(r[AT.DOCS]) };
  const ph = attDocs_(r[AT.PHOTOS]);
  v.photos = {}; // 학생이 사진으로 낸 서류 (이름 → true). 파일 ID는 화면에 내보내지 않는다
  Object.keys(ph).forEach(function (k) { if (ph[k]) v.photos[k] = true; });
  v.need = attNeed_(v.type, v.cat, v.kind, v.docName);
  v.docsDone = v.need.every(function (n) { return !!v.docs[n]; });
  return v;
}
/** 바로 앞 수업일 (주말은 건너뛴다) */
function prevSchoolDay_(date) {
  const p = date.split('-').map(Number);
  let d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  do { d = new Date(d.getTime() - 86400000); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

function apiTeacherAttendDay(token, courseId, date) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); date = attDate_(date);
  if (!date) return fail_('날짜를 다시 골라 주세요.');
  const ac = attCourse_(courseId);
  if (!ac) return fail_('수업을 찾을 수 없습니다.');
  const recs = {}, prev = {}, month = date.slice(0, 7), pending = {}, docsLeft = {}, before = prevSchoolDay_(date);
  attRows_(courseId).mine.forEach(function (m) {
    const v = attView_(m.r);
    if (m.date === date) recs[m.sid] = v;
    if (m.date === before) prev[m.sid] = v;
    if (m.date.slice(0, 7) === month && m.r[AT.NEIS] !== true) pending[m.date] = (pending[m.date] || 0) + 1;
    if (!v.docsDone) docsLeft[m.date] = (docsLeft[m.date] || 0) + 1; // 서류는 달을 넘겨도 계속 쫓는다
  });
  Object.keys(recs).forEach(function (sid) {
    // 전날도 질병이고 병원 증빙을 받았으면, 오늘 것은 그 서류로 갈음할 수 있다
    const p = prev[sid];
    recs[sid].prevDoc = !!(p && p.cat === '질병' && p.docs[SICK_DOC] === true);
  });
  return { ok: true, date: date, day: dayOf_(date), periods: periodsOf_(date),
    students: ac.roster.map(function (s) { return { id: s.id, cls: s.cls, num: s.num, name: s.name, note: s.note, rec: recs[s.id] || null }; }),
    pending: Object.keys(pending).sort().map(function (d) { return { date: d, count: pending[d] }; }), // 이번 달 나이스 미입력
    docsLeft: Object.keys(docsLeft).sort().map(function (d) { return { date: d, count: docsLeft[d] }; }) }; // 서류 덜 받은 날
}

/** 한 학생의 하루 기록 저장. rec.type이 '출석'이면 기록을 지운다. */
function apiTeacherAttendSave(token, courseId, date, sid, rec) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); date = attDate_(date); sid = normId_(sid); rec = rec || {};
  if (!date) return fail_('날짜를 다시 골라 주세요.');
  const ac = attCourse_(courseId);
  if (!ac) return fail_('수업을 찾을 수 없습니다.');
  const st = ac.roster.filter(function (s) { return s.id === sid; })[0];
  if (!st) return fail_('이 반 학생이 아닙니다.');
  const type = String(rec.type || '');
  if (type !== '출석' && ATT_TYPES.indexOf(type) < 0) return fail_('출결 유형을 다시 골라 주세요.');
  const cat = ATT_CATS.indexOf(String(rec.cat || '')) >= 0 ? String(rec.cat) : '';
  const max = periodsOf_(date);
  let periods = (Array.isArray(rec.periods) ? rec.periods : []).map(Number).filter(function (n, k, a) { return n >= 1 && n <= max && a.indexOf(n) === k; }).sort(function (a, b) { return a - b; });
  if (type === '조퇴' || type === '지각') periods = periods.slice(-1); // 조퇴는 떠난 교시, 지각은 늦은 교시 하나
  if (type === '결석') periods = [];
  const reason = String(rec.reason || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const kind = cat === '인정' && ATT_KINDS.indexOf(String(rec.kind || '')) >= 0 ? String(rec.kind) : '';
  const docName = kind === '기타' ? String(rec.docName || '').replace(/\s+/g, ' ').trim().slice(0, 30) : '';
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = attRows_(courseId);
    const old = t.mine.filter(function (m) { return m.date === date && m.sid === sid; });
    if (type === '출석') {
      old.map(function (m) { return m.i; }).sort(function (a, b) { return b - a; }).forEach(function (i) { t.sh.deleteRow(i + 2); });
    } else {
      // 내용이 바뀌면 나이스 입력 체크는 풀린다 (다시 입력해야 하니까). 사유만 고친 경우는 그대로 둔다.
      const prev = old[0] ? attView_(old[0].r) : null;
      const same = prev && prev.type === type && prev.cat === cat && prev.periods.join(',') === periods.join(',');
      // 받은 서류는 종이가 이미 손에 있는 것이니 지우지 않는다 (필요 없어진 칸은 화면에서만 안 보인다)
      const row = [date, courseId, sid, st.name, type, cat, periods.join(','), reason, !!(same && prev.neis), new Date(),
        kind, JSON.stringify(prev ? prev.docs : {}), docName];
      if (old[0]) t.sh.getRange(old[0].i + 2, 1, 1, row.length).setValues([row]);
      else t.sh.getRange(t.sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
      old.slice(1).map(function (m) { return m.i; }).sort(function (a, b) { return b - a; }).forEach(function (i) { t.sh.deleteRow(i + 2); });
    }
  } finally {
    lock.releaseLock();
  }
  const day = apiTeacherAttendDay(token, courseId, date);
  day.saved = sid;
  return day;
}

function apiTeacherAttendNeis(token, courseId, date, sid, done) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); date = attDate_(date); sid = normId_(sid);
  const t = attRows_(courseId);
  // sid가 '*'이면 그날 전부
  const ms = t.mine.filter(function (x) { return x.date === date && (sid === '*' || x.sid === sid); });
  if (!ms.length) return fail_('출석으로 바뀐 학생입니다. 새로고침해 주세요.');
  ms.forEach(function (m) { t.sh.getRange(m.i + 2, AT.NEIS + 1).setValue(done === true); });
  return apiTeacherAttendDay(token, courseId, date);
}

/** 서류 받음 표시. value: true(받음) · '갈음'(전날 서류로 갈음) · false(안 받음) */
function apiTeacherAttendDoc(token, courseId, date, sid, doc, value) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); date = attDate_(date); sid = normId_(sid); doc = String(doc || '').slice(0, 30);
  if (!date || !doc) return fail_('다시 시도해 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = attRows_(courseId);
    const m = t.mine.filter(function (x) { return x.date === date && x.sid === sid; })[0];
    if (!m) return fail_('출석으로 바뀐 학생입니다. 새로고침해 주세요.');
    const docs = attDocs_(m.r[AT.DOCS]);
    if (value === true || value === '갈음') docs[doc] = value; else delete docs[doc];
    t.sh.getRange(m.i + 2, AT.DOCS + 1).setValue(JSON.stringify(docs));
  } finally {
    lock.releaseLock();
  }
  return apiTeacherAttendDay(token, courseId, date);
}

/** 나이스 입력용: 한 달치 기록을 날짜·번호순 한 줄씩 */
function apiTeacherAttendNeisList(token, courseId, month) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); month = String(month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return fail_('달을 다시 골라 주세요.');
  const ac = attCourse_(courseId);
  if (!ac) return fail_('수업을 찾을 수 없습니다.');
  const who = {};
  ac.roster.forEach(function (s) { who[s.id] = s; });
  const items = attRows_(courseId).mine.filter(function (m) { return m.date.slice(0, 7) === month && who[m.sid]; })
    .map(function (m) {
      const v = attView_(m.r), s = who[m.sid];
      v.date = m.date; v.day = dayOf_(m.date); v.id = s.id; v.num = s.num; v.name = s.name; v.cls = s.cls;
      return v;
    })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
  return { ok: true, month: month, items: items };
}

/** 월 통계: 학생별 유형×구분 건수 (결과·조퇴·지각도 '건'으로 센다) */
function apiTeacherAttendMonth(token, courseId, month) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); month = String(month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return fail_('달을 다시 골라 주세요.');
  const ac = attCourse_(courseId);
  if (!ac) return fail_('수업을 찾을 수 없습니다.');
  const by = {}, pending = {};
  ac.roster.forEach(function (s) { by[s.id] = {}; });
  attRows_(courseId).mine.forEach(function (m) {
    if (m.date.slice(0, 7) !== month || !by[m.sid]) return;
    const v = attView_(m.r), key = v.type + '|' + (v.cat || '미정');
    by[m.sid][key] = (by[m.sid][key] || 0) + 1;
    if (!v.neis) pending[m.date] = (pending[m.date] || 0) + 1;
  });
  return { ok: true, month: month, types: ATT_TYPES, cats: ATT_CATS.concat(['미정']),
    students: ac.roster.map(function (s) { return { id: s.id, cls: s.cls, num: s.num, name: s.name, note: s.note, counts: by[s.id] }; }),
    pending: Object.keys(pending).sort().map(function (d) { return { date: d, count: pending[d] }; }) };
}

/* ───────────── 출결 서류 사진 (학생이 올리고, 선생님이 보고 '받음'을 누른다) ───────────── */
const ATT_PHOTO_MAX = 1400000; // base64 글자 수 (약 1MB 사진)

function attFolder_() { return childFolder_(rootFolder_(), '출결 서류'); }
/** 학생 본인의 담임 반 출결 기록 (올해) */
function myAttend_(sid, cell) {
  const course = tripCourse_(sid, cell);
  if (!course) return null;
  const year = Utilities.formatDate(new Date(), TZ, 'yyyy');
  const t = attRows_(course.id);
  return { course: course, t: t, mine: t.mine.filter(function (m) { return m.sid === sid && m.date.slice(0, 4) === year; }) };
}
function myAttendView_(sid, cell) {
  const a = myAttend_(sid, cell);
  if (!a) return { ok: true, items: [], none: true };
  const items = a.mine.map(function (m) {
    const v = attView_(m.r);
    return { date: m.date, day: dayOf_(m.date), type: v.type, cat: v.cat, kind: v.kind, periods: v.periods,
      need: v.need, got: v.need.filter(function (n) { return !!v.docs[n]; }), photos: v.photos, done: v.docsDone };
  }).sort(function (x, y) { return x.date < y.date ? 1 : x.date > y.date ? -1 : 0; });
  return { ok: true, items: items };
}

function apiMyAttend(token) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  return myAttendView_(normId_(s.v[C.ID]), s.v[C.COURSES]);
}

/** 서류 사진 올리기. 같은 서류를 다시 올리면 앞의 사진은 휴지통으로 간다. */
function apiAttendPhoto(token, date, doc, img) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const sid = normId_(s.v[C.ID]), name = String(s.v[C.NAME]).trim();
  date = attDate_(date); doc = String(doc || '').slice(0, 30);
  img = cleanB64_(img, ATT_PHOTO_MAX);
  if (!img) return fail_('사진을 다시 골라 주세요. jpg나 png 사진만 올릴 수 있어요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const a = myAttend_(sid, s.v[C.COURSES]);
    const m = a && a.mine.filter(function (x) { return x.date === date; })[0];
    if (!m) return fail_('그날 출결 기록이 없어요. 새로고침해 주세요.');
    const v = attView_(m.r);
    if (v.need.indexOf(doc) < 0) return fail_('이 기록에는 그 서류가 필요 없어요.');
    if (v.docs[doc]) return fail_('선생님이 이미 받은 서류예요.');
    const ph = attDocs_(m.r[AT.PHOTOS]);
    if (ph[doc]) { try { DriveApp.getFileById(String(ph[doc])).setTrashed(true); } catch (e) {} }
    const file = childFolder_(attFolder_(), sid + '_' + clean_(name))
      .createFile(Utilities.newBlob(Utilities.base64Decode(img), 'image/jpeg', date + '_' + sid + '_' + clean_(name) + '_' + clean_(doc) + '.jpg'));
    ph[doc] = file.getId();
    a.t.sh.getRange(m.i + 2, AT.PHOTOS + 1).setValue(JSON.stringify(ph));
  } finally {
    lock.releaseLock();
  }
  log_(sid, name, '출결 서류 사진', date + ' ' + doc);
  return myAttendView_(sid, s.v[C.COURSES]);
}

/** 선생님: 학생이 올린 서류 사진 보기 */
function apiTeacherAttendPhoto(token, courseId, date, sid, doc) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); date = attDate_(date); sid = normId_(sid); doc = String(doc || '').slice(0, 30);
  const m = attRows_(courseId).mine.filter(function (x) { return x.date === date && x.sid === sid; })[0];
  const id = m && attDocs_(m.r[AT.PHOTOS])[doc];
  if (!id) return fail_('올라온 사진이 없어요.');
  try {
    const blob = DriveApp.getFileById(String(id)).getBlob();
    return { ok: true, img: Utilities.base64Encode(blob.getBytes()), url: 'https://drive.google.com/file/d/' + id + '/view' };
  } catch (e) {
    return fail_('사진을 열 수 없어요. 드라이브에서 지워졌을 수 있어요.');
  }
}

/* ───────────── 교사: 공지·레퍼런스 쓰기 ───────────── */

// 화면에서 고르던 줄이 그 사이 시트에서 바뀌지 않았는지 확인하는 지문
function noticeKey_(r) { return (r[0] instanceof Date ? r[0].getTime() : '') + '|' + String(r[2]).trim(); }
function refKey_(r) { return String(r[1]).trim() + '|' + String(r[2]).trim() + '|' + String(r[4]).trim(); }
const CHANGED_MSG = '그 사이 시트 내용이 바뀌었습니다. 다시 열어서 시도해 주세요.';

/** 제목 칸이 비어 있는 첫 줄. 체크박스만 미리 깔린 빈 줄을 건너뛰지 않고 위에서부터 채운다. */
function freeRow_(sh, keyCol) {
  const last = sh.getLastRow();
  if (last < 2) return 2;
  const vals = sh.getRange(2, keyCol, last - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) if (!String(vals[i][0]).trim()) return i + 2;
  return last + 1;
}

function teacherPosts_(courseId) {
  const course = activeCourses_().filter(function (c) { return c.id === courseId; })[0];
  if (!course) return fail_('수업을 찾을 수 없습니다.');
  const notices = [];
  rows_(SHEET.NOTICES, NOTICE_HEADERS.length).forEach(function (r, i) {
    const title = String(r[2]).trim();
    const c = String(r[1] || '').trim();
    const global = !c || c === '전체';
    if (!title || (!global && c !== courseId)) return;
    const d = r[0] instanceof Date ? r[0] : null;
    notices.push({ row: i + 2, key: noticeKey_(r), global: global, time: d ? d.getTime() : 0, date: d ? Utilities.formatDate(d, TZ, 'yyyy.MM.dd') : '',
      title: title, body: String(r[3] || ''), target: String(r[4] || '').trim(), pinned: r[5] === true, published: r[6] === true, files: noticeFiles_(r[7]) });
  });
  notices.sort(function (a, b) { return (Number(b.pinned) - Number(a.pinned)) || (b.time - a.time); });
  const refs = [];
  rows_(SHEET.REFS, REF_HEADERS.length).forEach(function (r, i) {
    if (!String(r[2]).trim() || String(r[0]).trim() !== courseId) return;
    refs.push({ row: i + 2, key: refKey_(r), group: String(r[1] || '').trim() || '기타', title: String(r[2]).trim(), desc: String(r[3] || '').trim(),
      url: String(r[4] || '').trim(), image: String(r[6] || '').trim(), published: r[5] === true });
  });
  const classes = autoPrefixes_(course.auto).map(function (p) { return idParts_(p + '0').cls + '반'; });
  return { ok: true, courseId: courseId, notices: notices, refs: refs, classes: classes };
}

function apiTeacherPosts(token, courseId) {
  if (!isTeacher_(token)) return expired_();
  return teacherPosts_(String(courseId));
}

/** 공지 쓰기·고치기. d: { row, key, global, title, body, target, pinned, published } */
function apiTeacherSaveNotice(token, courseId, d) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); d = d || {};
  const title = String(d.title || '').trim().slice(0, 100);
  if (!title) return fail_('제목을 입력해 주세요.');
  const body = String(d.body || '').trim().slice(0, 2000);
  const target = /^\d+반$/.test(String(d.target || '')) ? String(d.target) : '';
  const sh = sheet_(SHEET.NOTICES);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let row = Number(d.row) || 0, date = new Date();
    if (row) {
      const cur = sh.getRange(row, 1, 1, NOTICE_HEADERS.length).getValues()[0];
      if (noticeKey_(cur) !== d.key) return fail_(CHANGED_MSG);
      if (cur[0] instanceof Date) date = cur[0]; // 고쳐도 처음 쓴 날짜는 유지
    } else {
      row = freeRow_(sh, 3);
    }
    const files = cleanNoticeFiles_(d.files);
    if (Number(d.row)) { // 고치면서 뺀 첨부는 드라이브에서도 치운다
      const keep = files.map(function (f) { return f.id; });
      noticeFiles_(sh.getRange(row, 8).getValue()).forEach(function (f) { if (keep.indexOf(f.id) < 0) trashFile_(f.id); });
    }
    sh.getRange(row, 1, 1, NOTICE_HEADERS.length).setValues([[date, d.global ? '' : courseId, title, body, d.global ? '' : target, !!d.pinned, d.published !== false, files.length ? JSON.stringify(files) : '']]);
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', d.row ? '공지 수정' : '공지 작성', (d.global ? '전체' : courseId) + ' · ' + title);
  return teacherPosts_(courseId);
}

/* 공지 첨부: 사진·파일은 드라이브 '공지 첨부' 폴더에 두고, 링크가 있는 사람은 볼 수 있게 열어 둔다 (학생 화면에서 바로 보이게). */
const NOTICE_FILE_MAX = 14000000; // base64 글자 수 (약 10MB)
const NOTICE_FILES_MAX = 10;
function noticeFiles_(v) {
  try { const a = JSON.parse(String(v || '[]')); return Array.isArray(a) ? a.filter(function (f) { return f && f.id; }) : []; } catch (e) { return []; }
}
function cleanNoticeFiles_(list) {
  return (Array.isArray(list) ? list : []).filter(function (f) { return f && /^[A-Za-z0-9_\-]+$/.test(String(f.id || '')); }).slice(0, NOTICE_FILES_MAX)
    .map(function (f) { return { id: String(f.id), n: String(f.n || '파일').slice(0, 80), k: f.k === 'img' ? 'img' : 'file', s: Number(f.s) || 0 }; });
}
function trashFile_(id) { try { DriveApp.getFileById(String(id)).setTrashed(true); } catch (e) {} }
/** 공지 첨부를 앱 안에서 열기: 드라이브 로그인·공유 설정과 상관없이 받아 간다. 공지에 붙은 파일만 열 수 있다. */
function apiNoticeFileGet(token, id) {
  if (!sessionStudent_(token) && !isTeacher_(token)) return expired_();
  id = String(id || '');
  const ok = rows_(SHEET.NOTICES, NOTICE_HEADERS.length).some(function (r) {
    return String(r[2]).trim() && noticeFiles_(r[7]).some(function (f) { return f.id === id; });
  }) || (id.length > 10 && rows_(SHEET.REFS, REF_HEADERS.length).some(function (r) { // 레퍼런스로 올린 이미지
    return String(r[2]).trim() && String(r[4] || '').indexOf('/file/d/' + id) >= 0;
  }));
  if (!ok) return fail_('지워졌거나 없는 파일이에요.');
  try {
    const f = DriveApp.getFileById(id), blob = f.getBlob();
    return { ok: true, name: f.getName(), mime: blob.getContentType() || 'application/octet-stream', b64: Utilities.base64Encode(blob.getBytes()) };
  } catch (e) {
    return fail_('파일을 열 수 없어요. 드라이브에서 지워졌을 수 있어요.');
  }
}
function apiTeacherNoticeFile(token, name, mime, b64, folder) {
  if (!isTeacher_(token)) return expired_();
  name = String(name || '파일').replace(/[\\\/:*?"<>|]+/g, '_').slice(0, 80);
  mime = String(mime || 'application/octet-stream').slice(0, 100);
  b64 = String(b64 || '');
  if (!b64 || b64.length > NOTICE_FILE_MAX || !/^[A-Za-z0-9+\/=]+$/.test(b64)) return fail_('파일이 너무 크거나 읽을 수 없어요. 10MB까지 올릴 수 있어요.');
  const bytes = Utilities.base64Decode(b64);
  const file = childFolder_(rootFolder_(), folder === 'ref' ? '레퍼런스 이미지' : '공지 첨부').createFile(Utilities.newBlob(bytes, mime, name));
  let shared = true;
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { shared = false; }
  return { ok: true, shared: shared, file: { id: file.getId(), n: name, k: /^image\//.test(mime) ? 'img' : 'file', s: bytes.length } };
}

function apiTeacherDeleteNotice(token, courseId, row, key) {
  if (!isTeacher_(token)) return expired_();
  const sh = sheet_(SHEET.NOTICES);
  row = Number(row);
  const cur = sh.getRange(row, 1, 1, NOTICE_HEADERS.length).getValues()[0];
  if (row < 2 || noticeKey_(cur) !== key) return fail_(CHANGED_MSG);
  sh.getRange(row, 1, 1, NOTICE_HEADERS.length).clearContent();
  noticeFiles_(cur[7]).forEach(function (f) { trashFile_(f.id); });
  log_('', '교사', '공지 삭제', String(cur[2]));
  return teacherPosts_(String(courseId));
}

/** 레퍼런스 쓰기·고치기. d: { row, key, group, title, desc, url, image, published } */
function apiTeacherSaveRef(token, courseId, d) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId); d = d || {};
  const title = String(d.title || '').trim().slice(0, 100);
  if (!title) return fail_('제목을 입력해 주세요.');
  const url = String(d.url || '').trim(), image = String(d.image || '').trim();
  if (url && !/^https?:\/\//i.test(url)) return fail_('링크는 http:// 또는 https:// 로 시작해야 합니다.');
  const attached = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(image);
  if (image && !attached && !/^https?:\/\//i.test(image)) return fail_('썸네일은 이미지를 첨부하거나 http(s) 주소로 넣어 주세요.');
  if (image.length > 45000) return fail_('썸네일 이미지가 너무 큽니다. 다른 이미지로 시도해 주세요.');
  const sh = sheet_(SHEET.REFS);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    let row = Number(d.row) || 0;
    if (row) {
      if (refKey_(sh.getRange(row, 1, 1, REF_HEADERS.length).getValues()[0]) !== d.key) return fail_(CHANGED_MSG);
    } else {
      row = freeRow_(sh, 3);
    }
    sh.getRange(row, 1, 1, REF_HEADERS.length).setValues([[courseId, String(d.group || '').trim().slice(0, 40) || '기타', title,
      String(d.desc || '').trim().slice(0, 200), url, d.published !== false, image]]);
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', d.row ? '레퍼런스 수정' : '레퍼런스 추가', courseId + ' · ' + title);
  return teacherPosts_(courseId);
}

/** 자료를 다른 수업으로 복사. 같은 분류·제목·링크가 이미 있는 수업은 건너뛴다. */
function apiTeacherCopyRefs(token, fromCourse, keys, toIds, published) {
  if (!isTeacher_(token)) return expired_();
  fromCourse = String(fromCourse);
  keys = (Array.isArray(keys) ? keys : []).map(String);
  const valid = activeCourses_().map(function (c) { return c.id; });
  toIds = (Array.isArray(toIds) ? toIds : []).map(String).filter(function (id) { return id !== fromCourse && valid.indexOf(id) >= 0; });
  if (!keys.length) return fail_('복사할 자료를 골라 주세요.');
  if (!toIds.length) return fail_('복사할 수업을 골라 주세요.');
  const sh = sheet_(SHEET.REFS);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let copied = 0, skipped = 0;
  try {
    const all = read_(sh, REF_HEADERS.length);
    const src = all.filter(function (r) { return String(r[2]).trim() && String(r[0]).trim() === fromCourse && keys.indexOf(refKey_(r)) >= 0; });
    if (!src.length) return fail_(CHANGED_MSG);
    toIds.forEach(function (to) {
      const have = all.filter(function (r) { return String(r[2]).trim() && String(r[0]).trim() === to; }).map(refKey_);
      src.forEach(function (r) {
        if (have.indexOf(refKey_(r)) >= 0) { skipped++; return; }
        const row = freeRow_(sh, 3);
        sh.getRange(row, 1, 1, REF_HEADERS.length).setValues([[to, r[1], r[2], r[3], r[4], published !== false, r[6]]]);
        have.push(refKey_(r));
        copied++;
      });
    });
  } finally {
    lock.releaseLock();
  }
  log_('', '교사', '레퍼런스 복사', fromCourse + ' → ' + toIds.join(', ') + ' · ' + copied + '개');
  return { ok: true, copied: copied, skipped: skipped };
}

function apiTeacherDeleteRef(token, courseId, row, key) {
  if (!isTeacher_(token)) return expired_();
  const sh = sheet_(SHEET.REFS);
  row = Number(row);
  const cur = sh.getRange(row, 1, 1, REF_HEADERS.length).getValues()[0];
  if (row < 2 || refKey_(cur) !== key) return fail_(CHANGED_MSG);
  sh.getRange(row, 1, 1, REF_HEADERS.length).clearContent();
  log_('', '교사', '레퍼런스 삭제', String(cur[2]));
  return teacherPosts_(String(courseId));
}

/** 평가표: 한 수업의 배점 있는 과제 전체를 학생별로 모은 표 */
function apiTeacherGrades(token, courseId) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId);
  const course = activeCourses_().filter(function (c) { return c.id === courseId; })[0];
  if (!course) return fail_('수업을 찾을 수 없습니다.');
  const tasks = allTasks_().filter(function (t) { return t.course === courseId && t.scale.length; });
  const wanted = {};
  tasks.forEach(function (t) { wanted[t.id] = true; });
  const grades = {}, subs = {};
  rows_(SHEET.GRADES, GRADE_HEADERS.length).forEach(function (r) {
    const t = String(r[G.TASK]).trim();
    if (wanted[t]) grades[t + '|' + normId_(r[G.ID])] = r;
  });
  rows_(SHEET.SUBS, SUB_HEADERS.length).forEach(function (r) {
    const t = String(r[S.TASK]).trim();
    if (wanted[t]) subs[t + '|' + normId_(r[S.ID])] = r;
  });
  const students = rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).filter(function (v) {
    const id = normId_(v[C.ID]);
    return validId_(id) && enrolled_(course.id, course.auto, id, v[C.COURSES]);
  }).map(function (v) {
    const id = normId_(v[C.ID]);
    const cells = {};
    tasks.forEach(function (t) {
      const g = grades[t.id + '|' + id], s = subs[t.id + '|' + id];
      const mark = g ? String(g[G.GRADE] || '').trim() : '';
      cells[t.id] = {
        state: s ? stateKey_(s[S.STATE]) : 'none',
        lateDays: s ? Number(s[S.LATE] || 0) : 0,
        mark: mark,
        points: mark ? Number(g[G.POINTS]) : null,
        confirmed: !!(g && g[G.CONF] instanceof Date),
        stale: staleGrade_(g, s)
      };
    });
    return { id: id, name: String(v[C.NAME]).trim(), cls: idParts_(id).cls, cells: cells, note: boardNote_(statusOf_(v)) };
  }).sort(function (a, b) { return a.id < b.id ? -1 : 1; });
  return {
    ok: true, courseId: courseId, students: students,
    tasks: tasks.map(function (t) {
      return { id: t.id, title: t.title, max: t.scale.reduce(function (m, x) { return Math.max(m, x.p); }, 0) };
    })
  };
}

/** 채점 시트의 한 줄을 찾아 고치거나, 없으면 새로 만든다. */
function upsertGrade_(taskId, studentId, change) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const found = findGrade_(taskId, studentId);
    const st = findStudent_(studentId);
    const row = found ? found.v.slice() : [taskId, studentId, st ? String(st.v[C.NAME]).trim() : '', '', '', '', '', '', '', ''];
    const note = change(row) || '';
    if (found) found.sh.getRange(found.row, 1, 1, row.length).setValues([row]);
    else sheet_(SHEET.GRADES).appendRow(row);
    return { row: row, note: note };
  } finally {
    lock.releaseLock();
  }
}

/** 등급을 저장한다. mark가 빈 값이면 채점을 지운다. 확인 뒤에 점수가 바뀌면 확인 기록을 해제한다. */
function apiTeacherGrade(token, taskId, studentId, mark) {
  if (!isTeacher_(token)) return expired_();
  taskId = String(taskId); studentId = normId_(studentId); mark = String(mark || '').trim();
  const task = getTask_(taskId);
  if (!task) return fail_('과제를 찾을 수 없습니다.');
  let pick = task.scale.filter(function (x) { return x.g === mark; })[0];
  if (/^현장/.test(mark)) { // 현장실습 학생: 현장실습평가서 총점 → 과제 점수
    if (!task.field.bands.length) return fail_('이 과제에는 현장실습 배점이 없습니다. 과제 설정에서 넣어 주세요.');
    const v = mark.replace(/^현장\s*/, '');
    if (v === '미제출') {
      if (task.field.none == null) return fail_('현장실습 배점에 "미제출:점수"를 넣어 주세요.');
      pick = { g: '현장 미제출', p: task.field.none };
    } else {
      const total = Number(v);
      if (!isFinite(total) || total < 0 || total > 100 || v === '') return fail_('현장실습평가서 총점은 0~100 사이 숫자로 적어 주세요.');
      pick = { g: '현장 ' + (Math.round(total * 10) / 10), p: fieldPoints_(task.field, total) };
    }
    mark = pick.g;
  }
  if (mark && !pick) return fail_('배점에 없는 등급입니다.');
  const res = upsertGrade_(taskId, studentId, function (row) {
    const before = String(row[G.GRADE] || '') + ' ' + row[G.POINTS];
    row[G.GRADE] = mark;
    row[G.POINTS] = pick ? pick.p : '';
    row[G.AT] = mark ? new Date() : '';
    if (row[G.CONF] instanceof Date && (!pick || Number(row[G.CONFP]) !== pick.p)) {
      row[G.CONF] = ''; row[G.CONFP] = '';
      return '이전 ' + before.trim() + ' · 학생 확인 해제';
    }
    return '';
  });
  log_(studentId, res.row[G.NAME], mark ? '채점' : '채점 지움', taskId + (mark ? ' · ' + mark + ' ' + pick.p + '점' : '') + (res.note ? ' · ' + res.note : ''));
  return { ok: true, grade: gradeView_(res.row) };
}

/** 메모 저장. memo는 학생에게 보이고, priv는 선생님만 본다. */
function apiTeacherMemo(token, taskId, studentId, memo, priv) {
  if (!isTeacher_(token)) return expired_();
  taskId = String(taskId); studentId = normId_(studentId);
  memo = String(memo || '').trim().slice(0, 500);
  priv = String(priv || '').trim().slice(0, 1000);
  const res = upsertGrade_(taskId, studentId, function (row) { row[G.MEMO] = memo; row[G.PRIV] = priv; });
  log_(studentId, res.row[G.NAME], '메모', taskId + ' · 공개 메모 ' + (memo ? '있음' : '없음') + ' · 비공개 메모 ' + (priv ? '있음' : '없음'));
  return { ok: true, grade: gradeView_(res.row) };
}

/** 점수 공개를 켜고 끈다. */
function apiTeacherScoresOpen(token, taskId, on) {
  if (!isTeacher_(token)) return expired_();
  taskId = String(taskId);
  const sh = sheet_(SHEET.TASKS);
  const last = sh.getLastRow();
  const ids = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === taskId) {
      sh.getRange(i + 2, 12).setValue(!!on);
      log_('', '교사', '점수 공개', taskId + ' · ' + (on ? '켬' : '끔'));
      return { ok: true, board: teacherBoard_() };
    }
  }
  return fail_('과제를 찾을 수 없습니다.');
}

/** 학생 특이사항(현장실습, 취업, 위탁, 특수 또는 없음)을 바꾼다. */
function apiTeacherSetStatus(token, studentId, status) {
  if (!isTeacher_(token)) return expired_();
  studentId = normId_(studentId);
  status = String(status || '').trim();
  if (status && STATUS_LIST.indexOf(status) < 0) return fail_('고를 수 없는 값입니다.');
  const s = findStudent_(studentId);
  if (!s) return fail_('학생을 찾을 수 없습니다.');
  s.sh.getRange(s.row, C.NOTE + 1).setValue(status);
  log_(studentId, s.v[C.NAME], '특이사항 변경', status || '없음');
  return { ok: true, status: status, note: boardNote_(status), away: AWAY_STATUS.indexOf(status) >= 0 };
}

/** 학생 PIN을 지우고 잠금도 푼다. 학생은 확인코드로 다시 PIN을 만든다. 제출·점수 기록은 그대로다. */
function apiTeacherResetPin(token, studentId) {
  if (!isTeacher_(token)) return expired_();
  studentId = normId_(studentId);
  const s = findStudent_(studentId);
  if (!s) return fail_('학생을 찾을 수 없습니다.');
  s.sh.getRange(s.row, C.HASH + 1, 1, 5).setValues([['', '', 0, '', '']]); // 해시, 솔트, 실패횟수, 잠금, 설정일시
  log_(studentId, s.v[C.NAME], 'PIN 초기화', '교사 화면');
  return { ok: true };
}

/** 최종 마감 뒤에도 이 학생의 제출을 받을지 켜고 끈다. */
function apiTeacherAllow(token, taskId, studentId, on) {
  if (!isTeacher_(token)) return expired_();
  taskId = String(taskId); studentId = normId_(studentId);
  const sh = sheet_(SHEET.ALLOW);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const last = sh.getLastRow();
    const vals = last < 2 ? [] : sh.getRange(2, 1, last - 1, 2).getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      if (String(vals[i][0]).trim() === taskId && normId_(vals[i][1]) === studentId) sh.deleteRow(i + 2);
    }
    if (on) sh.appendRow([taskId, studentId, new Date()]);
  } finally {
    lock.releaseLock();
  }
  log_(studentId, '', on ? '마감 후 제출 허용' : '제출 허용 해제', taskId + ' · 교사');
  return { ok: true, allowed: !!on };
}

/* ───────────── 모아보기 ───────────── */

/** 교사는 항상, 학생은 모아보기가 공개된 자기 수업 과제만 볼 수 있다. */
function galleryRole_(token, task) {
  if (isTeacher_(token)) return 'teacher';
  const s = sessionStudent_(token);
  if (!s) return null;
  if (!task || !task.published || !task.gallery) return 'denied';
  const id = normId_(s.v[C.ID]);
  return coursesOf_(id, s.v[C.COURSES]).some(function (c) { return c.id === task.course; }) ? 'student' : 'denied';
}

/** 대표 이미지가 있는 제출 목록. 이미지는 apiGalleryThumbs로 나눠서 받는다. */
function apiGalleryList(token, taskId) {
  const task = getTask_(String(taskId));
  const role = galleryRole_(token, task);
  if (!role) return expired_();
  if (role === 'denied' || !task) return fail_('모아보기가 공개되지 않았습니다.');
  const teacher = role === 'teacher';
  const items = rows_(SHEET.SUBS, SUB_HEADERS.length).filter(function (r) {
    return String(r[S.TASK]).trim() === task.id && String(r[S.THUMB] || '').trim() && (teacher || normId_(r[S.ID]) !== DEMO_STUDENT); // 체험 학생 제출물은 학생 모아보기에 안 나온다
  }).map(function (r) {
    const id = normId_(r[S.ID]);
    const name = String(r[S.NAME] || '').trim();
    return {
      key: String(r[S.THUMB]).trim(),
      sid: teacher ? id : '', // 이름을 가린 모아보기에서 학번으로 누구인지 드러나지 않게
      name: teacher ? idParts_(id).cls + '반 ' + idParts_(id).num + '번 ' + name : (task.galleryNames ? name : '')
    };
  }).sort(function (a, b) {
    return teacher ? (a.sid < b.sid ? -1 : 1) : (a.key < b.key ? -1 : 1); // 학생용은 번호 순서가 아닌 섞인 순서
  });
  return { ok: true, items: items, isPublic: task.gallery, showNames: task.galleryNames };
}

/** 대표 이미지 여러 장을 한 번에(최대 8장) 돌려준다. */
function apiGalleryThumbs(token, taskId, keys) {
  const task = getTask_(String(taskId));
  const role = galleryRole_(token, task);
  if (!role) return expired_();
  if (role === 'denied' || !task) return fail_('모아보기가 공개되지 않았습니다.');
  const valid = {};
  rows_(SHEET.SUBS, SUB_HEADERS.length).forEach(function (r) {
    if (String(r[S.TASK]).trim() === task.id && r[S.THUMB]) valid[String(r[S.THUMB]).trim()] = true;
  });
  const cache = CacheService.getScriptCache();
  const out = {};
  (keys || []).slice(0, 8).forEach(function (key) {
    key = String(key);
    if (!valid[key]) return;
    let b64 = cache.get('th:' + key);
    if (!b64) {
      try { b64 = Utilities.base64Encode(DriveApp.getFileById(key).getBlob().getBytes()); } catch (e) { noteErr_('모아보기 썸네일', e); return; }
      if (b64.length < 95000) { try { cache.put('th:' + key, b64, 21600); } catch (e) {} }
    }
    out[key] = 'data:image/jpeg;base64,' + b64;
  });
  return { ok: true, thumbs: out };
}

/** 모아보기 학생 공개 여부와 이름 표시 여부를 과제 시트에 적는다. */
function apiTeacherGallerySet(token, taskId, isPublic, showNames) {
  if (!isTeacher_(token)) return expired_();
  taskId = String(taskId);
  const sh = sheet_(SHEET.TASKS);
  const last = sh.getLastRow();
  const ids = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === taskId) {
      sh.getRange(i + 2, 9, 1, 2).setValues([[!!isPublic, !!showNames]]);
      log_('', '교사', '모아보기 설정', taskId + ' · 공개 ' + (isPublic ? '켬' : '끔') + ' · 이름 ' + (showNames ? '켬' : '끔'));
      return { ok: true, board: teacherBoard_() };
    }
  }
  return fail_('과제를 찾을 수 없습니다.');
}

/* ───────────── 내부 도구 ───────────── */

/** 기록용 시트(제출, 채점, 허용, 로그)는 setup을 다시 돌리지 않았어도 없으면 그 자리에서 만든다. */
function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  const auto = {};
  auto[SHEET.SUBS] = SUB_HEADERS; auto[SHEET.GRADES] = GRADE_HEADERS; auto[SHEET.ALLOW] = ALLOW_HEADERS; auto[SHEET.LOG] = LOG_HEADERS;
  auto[SHEET.SURVEYS] = SURVEY_HEADERS; auto[SHEET.ANSWERS] = ANSWER_HEADERS; auto[SHEET.MEMES] = MEME_HEADERS; auto[SHEET.ATTEND] = ATTEND_HEADERS; auto[SHEET.CHECKS] = CHECK_HEADERS; auto[SHEET.TRIPS] = TRIP_HEADERS; auto[SHEET.VIBE] = VIBE_HEADERS; auto[SHEET.CH] = CH_HEADERS; auto[SHEET.CHPIN] = CHPIN_HEADERS;
  if (!auto[name]) throw new Error('[' + name + '] 시트가 없습니다. 편집기에서 setup을 먼저 실행해 주세요.');
  try { sh = ss.insertSheet(name); } catch (e) { sh = ss.getSheetByName(name); } // 동시에 두 요청이 만들려 한 경우
  if (!sh) throw new Error('[' + name + '] 시트를 만들지 못했습니다. 편집기에서 setup을 실행해 주세요.');
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, auto[name].length).setValues([auto[name]]).setFontWeight('bold').setBackground('#f5f5f7');
    sh.setFrozenRows(1);
    sh.getRange('A:B').setNumberFormat('@');
  }
  return sh;
}

/** 2행부터 끝까지 읽는다. 시트의 열이 모자라면 빈 칸으로 채워서 돌려준다. */
function read_(sh, width) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const have = Math.min(width, sh.getMaxColumns());
  const vals = sh.getRange(2, 1, last - 1, have).getValues();
  if (have < width) vals.forEach(function (r) { while (r.length < width) r.push(''); });
  return vals;
}

function rows_(name, width) { return read_(sheet_(name), width); }

function findStudent_(id) {
  if (!id) return null;
  const sh = sheet_(SHEET.STUDENTS);
  const vals = read_(sh, STUDENT_HEADERS.length);
  for (let i = 0; i < vals.length; i++) {
    if (normId_(vals[i][C.ID]) === id) return { sh: sh, row: i + 2, v: vals[i] };
  }
  return null;
}

function normId_(v) { return String(v == null ? '' : v).trim(); }
function normName_(v) { return String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase(); } // 띄어쓰기, 영문 대소문자는 구분하지 않는다
function fail_(message) { return { ok: false, error: message }; }
function expired_() { return { ok: false, expired: true, error: '로그인 시간이 지났습니다. 다시 로그인해 주세요.' }; }

/** 시트의 확인코드를 숫자만 남긴다. 시트가 0786 을 786 으로 바꿔 놓았어도 4자리로 되돌린다. */
function codeDigits_(v) {
  let d = String(v == null ? '' : v).replace(/\D/g, '');
  if (!d) return '';
  while (d.length < 4) d = '0' + d;
  return d;
}

/** 학생이 입력한 값이 확인코드와 맞는가. 뒤 4자리 코드에 전체 번호를 입력해도 끝자리가 맞으면 통과시킨다. */
function codeMatches_(typed, stored) {
  if (!typed || typed.length < 4) return false;
  if (typed === stored) return true;
  if (stored.length === 4) return typed.slice(-4) === stored;
  return typed.replace(/^0+/, '') === stored.replace(/^0+/, ''); // 전체 번호를 쓰는 경우: 앞의 0이 빠져도 같은 번호
}

function hashPin_(pin, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

function pinProblem_(pin, id, code) {
  if (!new RegExp('^\\d{' + PIN_LENGTH + '}$').test(pin)) return 'PIN은 숫자 ' + PIN_LENGTH + '자리로 정해 주세요.';
  if (/^(\d)\1+$/.test(pin)) return '같은 숫자만 반복한 PIN은 쓸 수 없습니다.';
  if (pin === '1234' || pin === id.slice(-PIN_LENGTH)) return '추측하기 쉬운 PIN입니다. 다른 숫자로 정해 주세요.';
  // 확인코드(휴대폰 번호)에 들어 있는 숫자 묶음은 PIN으로 못 쓴다: 번호를 아는 친구가 바로 맞힐 수 있다
  if (code && code.indexOf(pin) >= 0) return '본인 확인에 쓴 숫자는 PIN으로 쓸 수 없습니다. 다른 숫자로 정해 주세요.';
  return '';
}

function lockMessage_(v) {
  const until = v[C.LOCK];
  if (until instanceof Date && until.getTime() > Date.now()) {
    const min = Math.ceil((until.getTime() - Date.now()) / 60000);
    return '여러 번 틀려 잠겨 있습니다. 약 ' + min + '분 뒤에 다시 시도해 주세요.';
  }
  return '';
}

function registerFail_(s, message) {
  if (normId_(s.v[C.ID]) === DEMO_STUDENT) return message + ' (체험 계정은 잠기지 않아요)'; // 여러 사람이 같이 쓰는 체험 학생
  const fails = Number(s.v[C.FAILS] || 0) + 1;
  if (fails >= MAX_FAILS) {
    const until = new Date(Date.now() + LOCK_MINUTES * 60000);
    s.sh.getRange(s.row, C.FAILS + 1, 1, 2).setValues([[0, until]]);
    log_(normId_(s.v[C.ID]), s.v[C.NAME], '잠금', MAX_FAILS + '회 오류');
    return message + ' ' + MAX_FAILS + '회 틀려 ' + LOCK_MINUTES + '분 동안 잠깁니다.';
  }
  s.sh.getRange(s.row, C.FAILS + 1).setValue(fails);
  return message + ' 남은 횟수 ' + (MAX_FAILS - fails) + '회.';
}

function createSession_(id, salt) {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('sess:' + token, id + '|' + salt, SESSION_SECONDS);
  return token;
}

/** 토큰이 유효하고, 로그인 이후 PIN이 초기화되지 않았을 때만 학생을 돌려준다. */
function sessionStudent_(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get('sess:' + token);
  if (!raw) return null;
  const cut = raw.indexOf('|');
  const s = findStudent_(raw.slice(0, cut));
  if (!s || !s.v[C.SALT] || String(s.v[C.SALT]) !== raw.slice(cut + 1)) return null;
  return s;
}

function koDate_(d) {
  const day = ['월', '화', '수', '목', '금', '토', '일'][Number(Utilities.formatDate(d, TZ, 'u')) - 1];
  return Utilities.formatDate(d, TZ, 'M월 d일') + '(' + day + ') ' + Utilities.formatDate(d, TZ, 'HH:mm');
}

function log_(id, name, action, detail) {
  try {
    sheet_(SHEET.LOG).appendRow([new Date(), id, String(name || '').trim(), action, detail || '']);
  } catch (e) { /* 로그 실패가 본 동작까지 막지 않도록 */ }
}


/* ───────────── 자동 업데이트 (GitHub → 이 프로젝트 → 웹앱 새 버전) ─────────────
 * 저장소의 gas/ 폴더에 새 코드가 올라오면 5분 안에 이 프로젝트 코드를 바꾸고,
 * 지금 쓰는 웹앱 배포에 새 버전을 걸어 준다(주소는 그대로).
 * 필요한 것: ① script.google.com/home/usersettings 에서 'Google Apps Script API' 켜기
 *           ② appsscript.json 에 아래 SYNC_SCOPES 포함 ③ 시트 메뉴 › 수업 관리 › 자동 업데이트 › 켜기
 * appsscript.json(권한·웹앱 설정)은 저장소 것으로 덮지 않고 지금 것을 그대로 둔다. */
const SYNC_REPO_DEFAULT = 'bowwowcrow-coder/class-page';
const SYNC_BRANCH = 'main';
const SYNC_DIR = 'gas';
const SYNC_EVERY_MIN = 5;

function syncRepo_() { return PropertiesService.getScriptProperties().getProperty('SYNC_REPO') || SYNC_REPO_DEFAULT; }

function syncRaw_(path) {
  const url = 'https://raw.githubusercontent.com/' + syncRepo_() + '/' + SYNC_BRANCH + '/' + SYNC_DIR + '/' + path + '?t=' + Date.now();
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, headers: { 'Cache-Control': 'no-cache' } });
  if (r.getResponseCode() !== 200) throw new Error('저장소에서 ' + path + ' 을(를) 못 받았어요 (' + r.getResponseCode() + ')');
  return r.getContentText('UTF-8');
}

function sha256Hex_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}

function scriptApi_(method, path, body) {
  const opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  const r = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId() + path, opt);
  const code = r.getResponseCode(), text = r.getContentText();
  if (code >= 300) {
    let raw = text; try { raw = JSON.parse(text).error.message || text; } catch (e) {}
    raw = '\n\n[구글 원문] ' + String(raw).slice(0, 300);
    if (/User has not enabled/i.test(text))
      throw new Error('Apps Script API가 꺼져 있어요. script.google.com/home/usersettings 에서 "Google Apps Script API"를 켠 뒤 다시 해 주세요.' + raw);
    if (/not been used in project|SERVICE_DISABLED/i.test(text))
      throw new Error('스크립트에 연결된 구글 클라우드 프로젝트에서 Apps Script API가 꺼져 있어요.' + raw);
    if (code === 403) throw new Error('권한이 부족해요. appsscript.json 에 자동 업데이트용 권한(oauthScopes)이 들어 있는지 확인해 주세요.' + raw);
    throw new Error('Apps Script API 오류 (' + code + '): ' + text.slice(0, 200));
  }
  return text ? JSON.parse(text) : {};
}

/** 지금 학생들이 쓰는 웹앱 배포를 찾는다. 웹앱 주소 안의 배포 ID가 1순위. */
function syncDeployId_() {
  const props = PropertiesService.getScriptProperties();
  const list = (scriptApi_('get', '/deployments').deployments || []).filter(function (d) {
    return d.deploymentConfig && d.deploymentConfig.versionNumber &&
      (d.entryPoints || []).some(function (e) { return e.entryPointType === 'WEB_APP'; });
  });
  const want = props.getProperty('DEPLOY_ID') || ((String(props.getProperty('WEB_URL') || '').match(/\/s\/([A-Za-z0-9_\-]+)\/exec$/) || [])[1]);
  if (want && list.some(function (d) { return d.deploymentId === want; })) return want;
  if (list.length === 1) return list[0].deploymentId;
  if (!list.length) throw new Error('웹앱 배포가 없어요. 먼저 배포 › 새 배포로 웹앱을 한 번 만들어 주세요.');
  throw new Error('웹앱 배포가 여러 개라 어느 쪽인지 모르겠어요. 학생들이 쓰는 웹앱 주소로 한 번 접속한 뒤 다시 해 주세요.');
}

/** 저장소에 새 버전이 있으면 코드를 바꾸고 웹앱에 새 버전을 건다. */
function syncNow_(force) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { changed: false, note: '다른 업데이트가 진행 중' };
  try {
    const props = PropertiesService.getScriptProperties();
    const rel = JSON.parse(syncRaw_('release.json'));
    if (!rel || !rel.version || !Array.isArray(rel.files) || !rel.files.length) throw new Error('release.json 형식이 이상해요');
    if (!force && rel.version === props.getProperty('SYNC_VER')) return { changed: false, version: rel.version };
    const files = rel.files.map(function (f) {
      const src = syncRaw_(f.name);
      if (sha256Hex_(src) !== f.sha256) throw new Error(f.name + ' 이(가) 아직 다 올라오지 않았어요. 다음 확인 때 다시 받아요.');
      const m = String(f.name).match(/^([^\/]+)\.(gs|html)$/);
      if (!m) throw new Error('알 수 없는 파일: ' + f.name);
      return { name: m[1], type: m[2] === 'gs' ? 'SERVER_JS' : 'HTML', source: src };
    });
    ['Code', 'Index'].forEach(function (n) { if (!files.some(function (f) { return f.name === n; })) throw new Error(n + ' 파일이 빠져 있어 멈췄어요'); });
    const cur = scriptApi_('get', '/content').files || [];
    const manifest = cur.filter(function (f) { return f.name === 'appsscript'; })[0];
    if (!manifest) throw new Error('지금 프로젝트의 appsscript.json 을 못 읽었어요');
    const depId = syncDeployId_(); // 코드를 바꾸기 전에 배포부터 확인 (못 찾으면 아무것도 안 바꾼다)
    scriptApi_('put', '/content', { files: [manifest].concat(files) });
    const ver = scriptApi_('post', '/versions', { description: '자동 업데이트 ' + rel.version });
    scriptApi_('put', '/deployments/' + depId, { deploymentConfig: {
      scriptId: ScriptApp.getScriptId(), versionNumber: ver.versionNumber, manifestFileName: 'appsscript',
      description: '자동 업데이트 ' + rel.version + (rel.note ? ' · ' + String(rel.note).slice(0, 80) : '') } });
    props.setProperties({ SYNC_VER: rel.version, DEPLOY_ID: depId });
    return { changed: true, version: rel.version, note: rel.note || '', deployVersion: ver.versionNumber };
  } finally { lock.releaseLock(); }
}

function syncLog_(text) {
  const now = Utilities.formatDate(new Date(), TZ, 'M/d HH:mm');
  PropertiesService.getScriptProperties().setProperty('SYNC_LOG', now + ' ' + String(text).slice(0, 300));
}

/** 5분마다 도는 트리거. 실패해도 웹앱은 그대로 (바꾸기 전에 멈춘다). */
function autoSyncTick() {
  try { selfCheck_(); } catch (e) { syncLog_('진단 실패: ' + e.message); }
  try { onceWebUrl_(); } catch (e) {}
  try { onceTestStudent_(); } catch (e) { try { diagRow_('테스트 학생 실패', e.message); } catch (x) {} }
  try { onceCleanup5_(); } catch (e) { try { diagRow_('정리 실패', e.message); } catch (x) {} }
  try { onceFixName6_(); } catch (e) { try { diagRow_('이름 고침 실패', e.message); } catch (x) {} }
  try { onceFieldScale7_(); } catch (e) { try { diagRow_('현장실습 배점 실패', e.message); } catch (x) {} }
  try { onceDemo8_(); } catch (e) { try { diagRow_('체험 준비 실패', e.message); } catch (x) {} }
  try { onceDemo9_(); } catch (e) { try { diagRow_('체험 학생 실패', e.message); } catch (x) {} }
  try { onceDemo11_(); } catch (e) { try { diagRow_('체험 재개 실패', e.message); } catch (x) {} }
  try { onceAiAdd12_(); } catch (e) { try { diagRow_('AI 방과후 추가 실패', e.message); } catch (x) {} }
  try { onceDemo13_(); } catch (e) { try { diagRow_('체험 재개 실패', e.message); } catch (x) {} }
  try { onceDemoName14_(); } catch (e) { try { diagRow_('체험 이름 실패', e.message); } catch (x) {} }
  try { onceChExtend15_(); } catch (e) { try { diagRow_('챌린지 연장 실패', e.message); } catch (x) {} }
  try { if (PropertiesService.getScriptProperties().getProperty('ONCE16_DONE') !== 'v1') { PropertiesService.getScriptProperties().setProperty('ONCE16_DONE', 'v1'); diagRow_('롱폼 기준', '2분 이상 10분 미만 반영됨'); } } catch (e) {}
  try { onceField10_(); } catch (e) { try { diagRow_('현장실습 총점 옮기기 실패', e.message); } catch (x) {} }
  try { onceCheckTask_(); } catch (e) { try { diagRow_('체크 과제 실패', e.message); } catch (x) {} }
  try { onceTasks_(); } catch (e) { syncLog_('정리 실패: ' + e.message); try { diagRow_('동아리 추가 실패', e.message); } catch (x) {} }
  try {
    const r = syncNow_(false);
    if (r.changed) syncLog_('적용 완료: ' + r.version + (r.note ? ' — ' + r.note : '') + ' (웹앱 버전 ' + r.deployVersion + ')');
  } catch (e) { syncLog_('실패: ' + e.message); }
}

function autoSyncOn() {
  const ui = SpreadsheetApp.getUi();
  try {
    syncDeployId_(); // API·권한·배포 확인
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'autoSyncTick') ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('autoSyncTick').timeBased().everyMinutes(SYNC_EVERY_MIN).create();
    const r = syncNow_(false);
    if (r.changed) syncLog_('적용 완료: ' + r.version + ' (웹앱 버전 ' + r.deployVersion + ')');
    ui.alert('자동 업데이트를 켰어요.\n\n이제 새 코드가 저장소에 올라오면 ' + SYNC_EVERY_MIN + '분 안에 웹앱에 반영돼요. 웹앱 주소는 그대로예요.\n\n' +
      (r.changed ? '방금 최신 버전(' + r.version + ')으로 바꿨어요. 시트를 새로고침해 주세요.' : '지금은 최신 버전이에요.'));
  } catch (e) { ui.alert('자동 업데이트를 켜지 못했어요.\n\n' + e.message); }
}

function autoSyncNow() {
  const ui = SpreadsheetApp.getUi();
  try {
    const r = syncNow_(false);
    if (r.changed) { syncLog_('적용 완료: ' + r.version + ' (웹앱 버전 ' + r.deployVersion + ')'); ui.alert('새 버전(' + r.version + ')을 적용했어요.' + (r.note ? '\n\n' + r.note : '') + '\n\n시트를 새로고침해 주세요.'); }
    else ui.alert('이미 최신 버전이에요' + (r.version ? ' (' + r.version + ')' : '') + '.');
  } catch (e) { syncLog_('실패: ' + e.message); ui.alert('업데이트하지 못했어요.\n\n' + e.message); }
}

function autoSyncStatus() {
  const props = PropertiesService.getScriptProperties();
  const on = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'autoSyncTick'; });
  SpreadsheetApp.getUi().alert('자동 업데이트: ' + (on ? '켜짐 (' + SYNC_EVERY_MIN + '분마다 확인)' : '꺼짐') +
    '\n저장소: ' + syncRepo_() + '\n지금 버전: ' + (props.getProperty('SYNC_VER') || '-') + '\n마지막 기록: ' + (props.getProperty('SYNC_LOG') || '-'));
}

function autoSyncOff() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'autoSyncTick') ScriptApp.deleteTrigger(t); });
  SpreadsheetApp.getUi().alert('자동 업데이트를 껐어요. 이제 코드는 직접 바꿔야 반영돼요.');
}


/* ───────────── 문제 기록 ─────────────
 * 화면이 깨지지 않게 조용히 넘기던 오류를 [진단] 시트에 남긴다 (같은 곳은 10분에 한 번). */
function noteErr_(where, e) {
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get('err:' + where)) return;
    cache.put('err:' + where, '1', 600);
    diagRow_(where, String(e && e.message || e));
  } catch (x) {}
}
function diagRow_(what, detail) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('진단');
  if (!sh) { sh = ss.insertSheet('진단'); sh.appendRow(['일시', '항목', '내용']); }
  sh.appendRow([Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), what, String(detail).slice(0, 500)]);
}
/** 자동 업데이트 직후 한 번: 드라이브 파일을 실제로 읽어 보고 결과를 [진단] 시트에 적는다. */
const SELFCHECK_ID = 'thumb-2';
function selfCheck_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SELFCHECK_DONE') === SELFCHECK_ID) return;
  props.setProperty('SELFCHECK_DONE', SELFCHECK_ID);
  try { diagRow_('권한 상태', String(ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizationStatus())); } catch (e) { diagRow_('권한 상태', '확인 실패: ' + e.message); }
  const rows = rows_(SHEET.SUBS, SUB_HEADERS.length).filter(function (r) { return r[S.THUMB]; }).slice(-3);
  diagRow_('썸네일 있는 제출', rows.length + '건 확인');
  rows.forEach(function (r) {
    const id = String(r[S.THUMB]);
    try { diagRow_('썸네일 읽기 ' + r[S.NAME], '성공 ' + DriveApp.getFileById(id).getBlob().getBytes().length + '바이트'); }
    catch (e) { diagRow_('썸네일 읽기 ' + r[S.NAME], '실패: ' + e.message); }
    try { const b = DriveApp.getFileById(id).getThumbnail(); diagRow_('드라이브 미리보기 ' + r[S.NAME], b ? '성공' : '없음(null)'); }
    catch (e) { diagRow_('드라이브 미리보기 ' + r[S.NAME], '실패: ' + e.message); }
  });
}


/* ───────────── 한 번만 하는 정리 (자동 업데이트 때 실행) ───────────── */
const ONCE_ID = 'clubs-2026-10';
/** 한 번만: 사이트가 부를 웹앱 주소를 [진단]에 적어 둔다 */
function onceWebUrl_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE3_DONE') === 'weburl') return;
  props.setProperty('ONCE3_DONE', 'weburl');
  diagRow_('웹앱 주소', props.getProperty('WEB_URL') || '(아직 모름)');
}
function onceTasks_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE_DONE') === ONCE_ID) return;
  props.setProperty('ONCE_DONE', ONCE_ID);
  // 동아리: 셰이프(창체), 매터(자율). 이미 있으면 건드리지 않는다.
  const clubs = [['셰이프', '셰이프', '동아리', '창체동아리', '', true], ['매터', '매터', '동아리', '자율동아리', '', true]];
  const members = { '매터': ['30305', '30407', '30319', '30412', '30417'],
    '셰이프': ['30305', '30407', '30319', '30412', '30417', '30308', '30415', '30312'] };
  const csh = sheet_(SHEET.COURSES);
  const have = rows_(SHEET.COURSES, COURSE_HEADERS.length).map(function (r) { return String(r[0]).trim(); });
  try { csh.getRange(2, 3, Math.max(csh.getMaxRows() - 1, 1), 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['교과', '학급', '동아리'], true).build()); } catch (e) {}
  clubs.forEach(function (c) {
    if (have.indexOf(c[0]) >= 0) return;
    csh.getRange(freeRow_(csh, 1), 1, 1, c.length).setValues([c]);
  });
  const ssh = sheet_(SHEET.STUDENTS);
  const last = ssh.getLastRow();
  if (last < 2) return;
  const ids = ssh.getRange(2, C.ID + 1, last - 1, 1).getValues();
  const cells = ssh.getRange(2, C.COURSES + 1, last - 1, 1);
  const vals = cells.getValues();
  let n = 0;
  ids.forEach(function (r, i) {
    const id = normId_(r[0]);
    const add = Object.keys(members).filter(function (k) { return members[k].indexOf(id) >= 0; });
    if (!add.length) return;
    const list = String(vals[i][0] || '').split(/[,，\/\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
    add.forEach(function (k) { if (list.indexOf(k) < 0) { list.push(k); n++; } });
    vals[i][0] = list.join(', ');
  });
  cells.setValues(vals);
  try { CacheService.getScriptCache().removeAll(['cfg']); } catch (e) {}
  diagRow_('동아리 추가', '셰이프·매터 수업 줄 확인, 학생 수업 칸에 ' + n + '건 추가');
}

/* 한 번만: 제품디자인 실물 작품 체크 과제 만들기 */
function onceCheckTask_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE2_DONE') === 'pd-check-2026-10') return;
  props.setProperty('ONCE2_DONE', 'pd-check-2026-10');
  if (!activeCourses_().some(function (c) { return c.id === '제품디자인'; })) { diagRow_('체크 과제', '제품디자인 수업이 없어 만들지 않음'); return; }
  const sh = sheet_(SHEET.TASKS);
  const now = new Date();
  const id = 'T' + Utilities.formatDate(now, TZ, 'yyMMddHHmmss');
  sh.getRange(freeRow_(sh, 1), 1, 1, TASK_HEADERS.length).setValues([[id, '제품디자인', '작품 제출 확인', '실물로 낸 작품을 선생님이 확인해 체크합니다.',
    now, now, false, '', false, false, '', false, '토끼, 시계, 쿠키, 케이크, 의자, 이케아']]);
  diagRow_('체크 과제', '제품디자인 › 작품 제출 확인 (미게시) 만듦');
}


/* ───────────── 교외체험학습 (학급) ───────────── */
function tripJson_(v) { try { const o = JSON.parse(String(v || '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
function tripClean_(v, n) { return String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n || 100); }
/** 기간 안의 평일 수 (공휴일은 학생이 일수를 직접 고친다) */
function weekdays_(from, to) {
  let n = 0;
  for (let d = from; d <= to; d = shiftDay_(d, 1)) { const w = dayOf_(d); if (w !== 0 && w !== 6) n++; if (n > 400) break; }
  return n;
}
function shiftDay_(date, k) { const p = date.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + k)).toISOString().slice(0, 10); }
/** 학생이 속한 학급(담임 반) */
function tripCourse_(sid, cell) {
  return coursesOf_(sid, cell).filter(function (c) { return c.kind === 'class'; })[0] || null;
}
function tripRows_() { const sh = sheet_(SHEET.TRIPS); return { sh: sh, rows: read_(sh, TRIP_HEADERS.length) }; }
/** 학년도 (3월~이듬해 2월) */
function schoolYear_(d) { const y = Number(String(d).slice(0, 4)), m = Number(String(d).slice(5, 7)); return m >= 3 ? y : y - 1; }
/** 선생님이 넣은 '11/30까지 쓴 날' (안 넣었으면 null) */
function tripBase_(v) { const x = v ? v[C.TRIPBASE] : ''; return x === '' || x == null || isNaN(Number(x)) ? null : Number(x); }
/**
 * 학생이 쓴 체험학습 일수. before가 있으면 그날보다 앞서 시작한 것만, states에 든 상태만 센다.
 * 기준 일수가 있으면: 그 학년도는 기준 일수 + 11/30 뒤에 시작한 것만 (그 전 것은 기준 일수에 이미 들어 있다).
 */
function tripUsed_(rows, sid, base, year, opt) {
  opt = opt || {};
  const useBase = base != null && year === TRIP_BASE_YEAR;
  return (useBase ? base : 0) + rows.filter(function (x) {
    const f = attDate_(x[TR.FROM]);
    return normId_(x[TR.SID]) === sid && opt.states.indexOf(String(x[TR.STATE] || '신청')) >= 0 && String(x[TR.ID]) !== String(opt.except || '') &&
      schoolYear_(f) === year && (!opt.before || f < opt.before) && (!useBase || f > TRIP_BASE_UNTIL);
  }).reduce(function (a, x) { return a + (Number(x[TR.DAYS]) || 0); }, 0);
}
function tripView_(r, all, base) {
  const sid = normId_(r[TR.SID]), from = attDate_(r[TR.FROM]);
  // 이전까지 쓴 날: 같은 학년도, 이보다 앞서 시작한 승인된 체험학습 (11/30 이전 것은 선생님이 넣은 일수로)
  const used = base != null && schoolYear_(from) === TRIP_BASE_YEAR && from <= TRIP_BASE_UNTIL
    ? all.filter(function (x) { // 기준일 전 신청서는 예전 방식 그대로 (이미 낸 문서가 바뀌지 않게)
      return normId_(x[TR.SID]) === sid && String(x[TR.STATE]) === '승인' && String(x[TR.ID]) !== String(r[TR.ID]) &&
        schoolYear_(attDate_(x[TR.FROM])) === schoolYear_(from) && attDate_(x[TR.FROM]) < from;
    }).reduce(function (a, x) { return a + (Number(x[TR.DAYS]) || 0); }, 0)
    : tripUsed_(all, sid, base, schoolYear_(from), { states: ['승인'], except: r[TR.ID], before: from });
  return { id: String(r[TR.ID]), course: String(r[TR.COURSE]), sid: sid, name: String(r[TR.NAME]), kind: String(r[TR.KIND]),
    state: String(r[TR.STATE] || '신청'), from: from, to: attDate_(r[TR.TO]), days: Number(r[TR.DAYS]) || 0, usedBefore: used,
    app: tripJson_(r[TR.APP]), rep: r[TR.REP] ? tripJson_(r[TR.REP]) : null,
    at: r[TR.AT] instanceof Date ? koDate_(r[TR.AT]) : '', rat: r[TR.RAT] instanceof Date ? koDate_(r[TR.RAT]) : '',
    appDate: r[TR.AT] instanceof Date ? Utilities.formatDate(r[TR.AT], TZ, 'yyyy-MM-dd') : '',
    repDate: r[TR.RAT] instanceof Date ? Utilities.formatDate(r[TR.RAT], TZ, 'yyyy-MM-dd') : '',
    memo: String(r[TR.MEMO] || '') };
}
function tripInfo_(v, course) {
  const id = normId_(v[C.ID]), p = idParts_(id);
  const desc = course && course.desc || '';
  const dept = (desc.match(/([가-힣]+과)/) || [])[1] || '';
  const gc = desc.match(/(\d+)\s*학년\s*(\d+)\s*반/); // 학번의 반 번호와 학과 안의 반 번호가 다를 수 있어 수업 설명을 먼저 본다
  return { name: String(v[C.NAME]).trim(), dept: dept, grade: gc ? Number(gc[1]) : p.grade, cls: gc ? Number(gc[2]) : p.cls, num: p.num, limit: TRIP_YEAR_LIMIT, forms: TRIP_FORMS, school: cfg_().school };
}

/** 손으로 그린 서명 (PNG data URL) */
function sigClean_(v) {
  v = String(v || '');
  return /^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(v) && v.length <= SIG_MAX ? v : '';
}

function apiTrips(token) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const sid = normId_(s.v[C.ID]);
  const course = tripCourse_(sid, s.v[C.COURSES]);
  if (!course) return fail_('담임 반(학급)에 등록되지 않았습니다.');
  const all = tripRows_().rows;
  const base = tripBase_(s.v);
  const mine = all.filter(function (r) { return normId_(r[TR.SID]) === sid; }).map(function (r) { return tripView_(r, all, base); })
    .sort(function (a, b) { return a.from < b.from ? 1 : -1; });
  const year = schoolYear_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  const usedYear = tripUsed_(all, sid, base, year, { states: ['신청', '승인'] });
  const info = tripInfo_(s.v, course);
  info.usedYear = usedYear; info.leftYear = Math.max(0, TRIP_YEAR_LIMIT - usedYear);
  info.usedApproved = tripUsed_(all, sid, base, year, { states: ['승인'] }); // 새 신청서 '이전까지 쓴 날' 미리보기용
  return { ok: true, trips: mine, info: info };
}

/** 신청서 저장 (새로 내기·고치기). 승인된 뒤에는 고칠 수 없다. */
function apiTripSave(token, id, d) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  d = d || {};
  const sid = normId_(s.v[C.ID]);
  const course = tripCourse_(sid, s.v[C.COURSES]);
  if (!course) return fail_('담임 반(학급)에 등록되지 않았습니다.');
  const kind = d.kind === '국외' ? '국외' : (d.kind === '국내' ? '국내' : '');
  if (!kind) return fail_('국내인지 국외인지 골라 주세요.');
  const from = attDate_(d.from), to = attDate_(d.to);
  if (!from || !to) return fail_('기간을 골라 주세요.');
  if (to < from) return fail_('끝나는 날이 시작하는 날보다 앞입니다.');
  let days = parseInt(d.days, 10);
  if (!(days >= 1 && days <= 60)) days = weekdays_(from, to);
  if (!(days >= 1)) return fail_('기간에 평일이 없습니다. 일수를 확인해 주세요.');
  const g = d.guardian || {}, dl = d.deleg || {};
  const app = {
    phone: tripClean_(d.phone, 20), ruleOk: d.ruleOk === true,
    form: TRIP_FORMS.indexOf(d.form) >= 0 ? d.form : '', formEtc: tripClean_(d.formEtc, 40),
    dest: tripClean_(d.dest, 80), stay: tripClean_(d.stay, 80),
    guardian: { name: tripClean_(g.name, 20), rel: tripClean_(g.rel, 10), phone: tripClean_(g.phone, 20) },
    withGuardian: d.withGuardian !== false,
    deleg: { name: tripClean_(dl.name, 20), rel: tripClean_(dl.rel, 10), phone: tripClean_(dl.phone, 20), agree: dl.agree === true },
    purpose: tripClean_(d.purpose, 300),
    plan: (Array.isArray(d.plan) ? d.plan : []).slice(0, 12).map(function (x) {
      x = x || {}; return { date: tripClean_(x.date, 20), place: tripClean_(x.place, 40), plan: tripClean_(x.plan, 200), note: tripClean_(x.note, 40) };
    }).filter(function (x) { return x.date || x.place || x.plan || x.note; }),
    safety: d.safety === true,
    sig: { student: sigClean_(d.sig && d.sig.student), guardian: sigClean_(d.sig && d.sig.guardian) }
  };
  if (!app.phone) return fail_('학생 연락처를 적어 주세요.');
  if (!app.ruleOk) return fail_('학칙과 불허 기간을 확인했다고 체크해 주세요.');
  if (!app.form) return fail_('학습 형태를 골라 주세요.');
  if (app.form === '기타' && !app.formEtc) return fail_('기타 인정 내용을 적어 주세요.');
  if (!app.dest) return fail_('목적지를 적어 주세요.');
  if (!app.guardian.name || !app.guardian.phone) return fail_('보호자 이름과 연락처를 적어 주세요.');
  if (!app.withGuardian && (!app.deleg.name || !app.deleg.phone || !app.deleg.agree)) return fail_('보호자가 함께 가지 않으면 인솔자 정보와 동의 체크가 필요합니다.');
  if (!app.purpose) return fail_('신청 목적을 적어 주세요.');
  if (!app.plan.length) return fail_('일자별 계획을 한 줄 이상 적어 주세요.');
  if (days >= 5 && !app.safety) return fail_('5일 이상이면 안전 확인에 동의해야 합니다.');
  if (!app.sig.student) return fail_('학생 서명을 해 주세요.');
  if (!app.sig.guardian) return fail_('보호자 서명을 받아 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = tripRows_();
    // 연간 출석인정 한도: 같은 해에 승인됐거나 확인을 기다리는 다른 체험학습 일수 + 이번 일수
    const usedYear = tripUsed_(t.rows, sid, tripBase_(s.v), schoolYear_(from), { states: ['신청', '승인'], except: id || '' });
    if (usedYear + days > TRIP_YEAR_LIMIT) {
      return fail_('연간 ' + TRIP_YEAR_LIMIT + '일을 넘습니다. 올해 이미 ' + usedYear + '일을 신청·사용해서 ' + Math.max(0, TRIP_YEAR_LIMIT - usedYear) + '일까지만 낼 수 있어요.');
    }
    let row, tid = String(id || '');
    if (tid) {
      const at = t.rows.map(function (r) { return String(r[TR.ID]); }).indexOf(tid);
      if (at < 0 || normId_(t.rows[at][TR.SID]) !== sid) return fail_(CHANGED_MSG);
      if (String(t.rows[at][TR.STATE]) === '승인') return fail_('승인된 신청서는 고칠 수 없습니다. 선생님께 말씀드려 주세요.');
      row = at + 2;
    } else {
      const stamp = 'V' + Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss');
      tid = stamp;
      const used = t.rows.map(function (r) { return String(r[TR.ID]); });
      for (let n = 2; used.indexOf(tid) >= 0; n++) tid = stamp + '-' + n;
      row = t.sh.getLastRow() + 1;
    }
    t.sh.getRange(row, 1, 1, TRIP_HEADERS.length).setValues([[tid, course.id, sid, String(s.v[C.NAME]).trim(), kind, '신청', from, to, days,
      JSON.stringify(app), row <= t.rows.length + 1 && id ? t.rows[row - 2][TR.REP] : '', new Date(), id ? t.rows[row - 2][TR.RAT] : '', '', '']]);
  } finally {
    lock.releaseLock();
  }
  log_(sid, String(s.v[C.NAME]).trim(), '체험학습 신청', kind + ' · ' + from + '~' + to);
  return apiTrips(token);
}

/** 결과보고서: 승인된 뒤에 쓴다 */
function apiTripReport(token, id, d) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  d = d || {};
  const sid = normId_(s.v[C.ID]);
  const rep = { title: tripClean_(d.title, 80), body: tripClean_(d.body, 4000), place: tripClean_(d.place, 80),
    form: TRIP_FORMS.indexOf(d.form) >= 0 ? d.form : '', formEtc: tripClean_(d.formEtc, 40) };
  if (!rep.title) return fail_('제목을 적어 주세요.');
  if (rep.body.length < 20) return fail_('체험한 것, 느낀 점, 배운 점을 조금 더 자세히 적어 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = tripRows_();
    const at = t.rows.map(function (r) { return String(r[TR.ID]); }).indexOf(String(id));
    if (at < 0 || normId_(t.rows[at][TR.SID]) !== sid) return fail_(CHANGED_MSG);
    if (String(t.rows[at][TR.STATE]) !== '승인') return fail_('신청이 승인된 뒤에 보고서를 낼 수 있습니다.');
    t.sh.getRange(at + 2, TR.REP + 1).setValue(JSON.stringify(rep));
    t.sh.getRange(at + 2, TR.RAT + 1).setValue(new Date());
  } finally {
    lock.releaseLock();
  }
  log_(sid, String(s.v[C.NAME]).trim(), '체험학습 보고서', String(id));
  return apiTrips(token);
}

/** 아직 승인 전이면 학생이 신청을 거둔다 */
function apiTripCancel(token, id) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const sid = normId_(s.v[C.ID]);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = tripRows_();
    const at = t.rows.map(function (r) { return String(r[TR.ID]); }).indexOf(String(id));
    if (at < 0 || normId_(t.rows[at][TR.SID]) !== sid) return fail_(CHANGED_MSG);
    if (String(t.rows[at][TR.STATE]) === '승인') return fail_('승인된 신청은 선생님께 말씀드려 취소해 주세요.');
    t.sh.deleteRow(at + 2);
  } finally {
    lock.releaseLock();
  }
  return apiTrips(token);
}

function apiTeacherTrips(token, courseId) {
  if (!isTeacher_(token)) return expired_();
  courseId = String(courseId);
  const course = activeCourses_().filter(function (c) { return c.id === courseId; })[0];
  if (!course) return fail_('수업을 찾을 수 없습니다.');
  const studs = {};
  rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).forEach(function (v) { studs[normId_(v[C.ID])] = v; });
  const all = tripRows_().rows;
  const list = all.filter(function (r) { return String(r[TR.COURSE]) === courseId; }).map(function (r) {
    const t = tripView_(r, all, tripBase_(studs[normId_(r[TR.SID])]));
    t.info = studs[t.sid] ? tripInfo_(studs[t.sid], course) : { name: t.name, dept: '', grade: '', cls: '', num: '', limit: TRIP_YEAR_LIMIT, forms: TRIP_FORMS, school: cfg_().school };
    return t;
  }).sort(function (a, b) { return (a.state === '신청' ? 0 : 1) - (b.state === '신청' ? 0 : 1) || (a.from < b.from ? 1 : -1); });
  // 학생별 쓴 날: 선생님이 넣은 11/30까지 일수 + 그 뒤 승인된 체험학습
  const year = schoolYear_(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
  const used = rosterOf_(courseId).map(function (st) {
    const base = tripBase_(studs[st.id]);
    return { id: st.id, name: st.name, num: st.num, base: base, used: tripUsed_(all, st.id, base, year, { states: ['승인'] }) };
  });
  return { ok: true, trips: list, used: used, baseUntil: TRIP_BASE_UNTIL };
}

/** 선생님: 학생이 11/30까지 쓴 체험학습 일수 (빈칸이면 지움) */
function apiTeacherTripBase(token, courseId, sid, days) {
  if (!isTeacher_(token)) return expired_();
  const st = findStudent_(normId_(sid));
  if (!st) return fail_(CHANGED_MSG);
  let v = '';
  if (String(days == null ? '' : days).trim() !== '') {
    v = Number(days);
    if (!(v >= 0 && v <= 60) || Math.floor(v) !== v) return fail_('0에서 60 사이의 숫자로 넣어 주세요.');
  }
  st.sh.getRange(st.row, C.TRIPBASE + 1).setValue(v);
  return apiTeacherTrips(token, courseId);
}

/** 승인·반려 (반려는 사유를 남긴다) */
function apiTeacherTripSet(token, courseId, id, state, memo) {
  if (!isTeacher_(token)) return expired_();
  if (['신청', '승인', '반려'].indexOf(state) < 0) return fail_('상태를 다시 골라 주세요.');
  let prev = '';
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = tripRows_();
    const at = t.rows.map(function (r) { return String(r[TR.ID]); }).indexOf(String(id));
    if (at < 0) return fail_(CHANGED_MSG);
    prev = String(t.rows[at][TR.STATE] || '신청');
    t.sh.getRange(at + 2, TR.STATE + 1).setValue(state);
    t.sh.getRange(at + 2, TR.DONE + 1).setValue(new Date());
    t.sh.getRange(at + 2, TR.MEMO + 1).setValue(tripClean_(memo, 200));
  } finally {
    lock.releaseLock();
  }
  // 승인하면 출결에 자동으로 넣고, 승인을 취소하면 그때 넣은 기록을 뺀다
  let attended = 0, removed = 0;
  if (state === '승인' && prev !== '승인') attended = tripAttend_(token, id);
  if (prev === '승인' && state !== '승인') removed = tripUnattend_(token, id);
  const out = apiTeacherTrips(token, courseId);
  out.attended = attended; out.removed = removed;
  return out;
}

/** 체험학습 기간의 평일마다 결석·인정·현장체험(국내/국외)을 넣는다. 넣은 날 수를 돌려준다. */
function tripAttend_(token, id) {
  const all = tripRows_().rows;
  const r = all.filter(function (x) { return String(x[TR.ID]) === String(id); })[0];
  if (!r) return 0;
  const t = tripView_(r, all, null);
  if (t.state !== '승인') return 0;
  let n = 0;
  for (let d = t.from; d <= t.to; d = shiftDay_(d, 1)) {
    const w = dayOf_(d);
    if (w === 0 || w === 6) continue;
    const res = apiTeacherAttendSave(token, t.course, d, t.sid, { type: '결석', cat: '인정', kind: '현장체험(' + t.kind + ')', reason: '교외체험학습' + (t.app.dest ? ' · ' + t.app.dest : '') });
    if (res && res.ok) n++;
    if (n > 60) break;
  }
  return n;
}
/** 승인 취소: 이 체험학습으로 넣은 출결(결석·인정·현장체험)만 뺀다. 선생님이 다른 걸로 바꿔 둔 날은 그대로. */
function tripUnattend_(token, id) {
  const all = tripRows_().rows;
  const r = all.filter(function (x) { return String(x[TR.ID]) === String(id); })[0];
  if (!r) return 0;
  const t = tripView_(r, all, null), kind = '현장체험(' + t.kind + ')';
  const recs = attRows_(t.course).mine.filter(function (m) { return m.sid === t.sid && m.date >= t.from && m.date <= t.to; })
    .map(function (m) { const v = attView_(m.r); v.date = m.date; return v; })
    .filter(function (v) { return v.type === '결석' && v.cat === '인정' && v.kind === kind && /^교외체험학습/.test(v.reason || ''); });
  let n = 0;
  recs.forEach(function (v) { const res = apiTeacherAttendSave(token, t.course, v.date, t.sid, { type: '출석' }); if (res && res.ok) n++; });
  return n;
}

/** 승인된 체험학습을 출결에 넣는다: 기간의 평일마다 결석·인정·현장체험(국내/국외) */
function apiTeacherTripAttend(token, courseId, id) {
  if (!isTeacher_(token)) return expired_();
  const all = tripRows_().rows;
  const r = all.filter(function (x) { return String(x[TR.ID]) === String(id); })[0];
  if (!r) return fail_(CHANGED_MSG);
  if (tripView_(r, all, null).state !== '승인') return fail_('승인한 뒤에 출결에 넣을 수 있습니다.');
  const n = tripAttend_(token, id);
  const out = apiTeacherTrips(token, courseId);
  out.attended = n;
  return out;
}

/* 한 번만: 선생님 테스트용 학생 (우리 반) */
function onceTestStudent_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE4_DONE') === 'test-30420') return;
  props.setProperty('ONCE4_DONE', 'test-30420');
  if (findStudent_('30420')) { diagRow_('테스트 학생', '30420이 이미 있어 만들지 않음'); return; }
  const sh = sheet_(SHEET.STUDENTS);
  const row = freeRow_(sh, 1);
  sh.getRange(row, 1, 1, 4).setNumberFormat('@').setValues([['30420', '조김준환', '', '4208']]);
  diagRow_('테스트 학생', '30420 조김준환 (확인코드 4208) 추가');
}

/** 한 번만: 학생용 주소를 새 사이트로, 예전 테스트 학생 30499 행 지우기 */
function onceCleanup5_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE5_DONE') === 'v1') return;
  props.setProperty('ONCE5_DONE', 'v1');
  props.setProperty('PUBLIC_URL', 'https://total-page.pages.dev/');
  const sh = sheet_(SHEET.STUDENTS);
  const rows = read_(sh, 2);
  let gone = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (normId_(rows[i][0]) === '30499' && String(rows[i][1]).trim() === '테스트학생') { sh.deleteRow(i + 2); gone++; }
  }
  diagRow_('정리', '학생용 주소 → total-page.pages.dev, 30499 테스트학생 ' + (gone ? '지움' : '없음'));
}

/** 한 번만: 10805 이름이 '강시호'로 잘못 바뀌어 로그인이 안 되던 것을 원래 이름 '김시호'로 */
function onceFixName6_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE6_DONE') === 'v1') return;
  props.setProperty('ONCE6_DONE', 'v1');
  const s = findStudent_('10805');
  if (s && String(s.v[C.NAME]).trim() === '강시호') { s.sh.getRange(s.row, C.NAME + 1).setValue('김시호'); diagRow_('이름 고침', '10805 강시호 → 김시호'); }
  else diagRow_('이름 고침', '10805가 이미 다른 이름이라 그대로 둠');
}


/* ───────────── 바이브코딩 실습 가이드(/vibe) 진행 저장 ─────────────
 * 학생이 어느 노트북에서 열어도 이어서 하도록, 진행 상황(트랙·아이디어·체크)을 학생별 한 줄로 둔다.
 * 진행 칸은 사람이 보기 쉽게 요약(예: 게임 3/6단계)만 따로 적는다. */
const VIBE_HEADERS = ['학번', '이름', '트랙', '진행', '저장 데이터', '수정일시', '게임 링크', '웹 링크'];
const VIBE_MAX = 20000;
function vibeRow_(sh, id) {
  const n = sh.getLastRow();
  if (n < 2) return 0;
  const ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (normId_(ids[i][0]) === id) return i + 2;
  return 0;
}
function apiVibeLoad(token) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const id = normId_(s.v[C.ID]);
  const sh = sheet_(SHEET.VIBE);
  const row = vibeRow_(sh, id);
  let data = null;
  if (row) { try { data = JSON.parse(String(sh.getRange(row, 5).getValue() || 'null')); } catch (e) { data = null; } }
  return { ok: true, id: id, name: String(s.v[C.NAME]).trim(), data: data };
}
function apiVibeSave(token, data, summary) {
  const s = sessionStudent_(token);
  if (!s) return expired_();
  const json = JSON.stringify(data || {});
  if (json.length > VIBE_MAX) return fail_('저장할 내용이 너무 길어요. 아이디어 칸을 조금 줄여 주세요.');
  const id = normId_(s.v[C.ID]);
  const sum = summary || {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return fail_('저장이 몰리고 있어요. 잠시 후 자동으로 다시 저장합니다.');
  try {
    const sh = sheet_(SHEET.VIBE);
    const row = vibeRow_(sh, id) || sh.getLastRow() + 1;
    const now = new Date();
    if (sh.getLastColumn() < VIBE_HEADERS.length) sh.getRange(1, 1, 1, VIBE_HEADERS.length).setValues([VIBE_HEADERS]).setFontWeight('bold').setBackground('#f5f5f7');
    const link = function (v) { v = String(v || '').trim(); return /^https?:\/\//i.test(v) ? v.slice(0, 300) : ''; };
    sh.getRange(row, 1, 1, VIBE_HEADERS.length).setValues([[id, String(s.v[C.NAME]).trim(), String(sum.track || '').slice(0, 10), String(sum.progress || '').slice(0, 60), json, now, link(sum.glink), link(sum.wlink)]]);
    return { ok: true, time: Utilities.formatDate(now, TZ, 'HH:mm') };
  } finally {
    lock.releaseLock();
  }
}


/* ═════════════ AI 크리에이터 챌린지 작품 접수 ═════════════
   전교생 대상 별도 창구(total-page.pages.dev/challenge). 학생 명단과 상관없이 받는다.
   - 들어오기: 대표자 전화번호 + 직접 정한 PIN (비회원 주문 조회처럼). 한 번호로 작품 여러 개.
   - 영상·증거 파일은 브라우저가 구글 드라이브로 바로 올린다 (서버는 업로드 주소만 만들어 준다 → 큰 영상도 됨).
   - 드라이브: 제출함 / AI 크리에이터 챌린지 / 숏폼·롱폼 / 접수번호_이름_제목 / (이름 자동으로 바꾼 파일들)
     폴더째 내려받으면 드라이브가 zip으로 묶어 준다. */
const CH_TITLE = 'AI 크리에이터 챌린지';
const CH_HEADERS = ['접수번호', '부문', '참가', '제목', '설명', '사용한 AI 도구', '대표 학과', '대표 학년', '대표 반', '대표 번호', '대표 이름', '대표 전화',
  '팀원', '영상', '영상 길이(초)', '유튜브 링크', 'AI 증거 파일', '폴더ID', '상태', '제출일시', '수정일시', '팀원 데이터', '파일 데이터'];
const CH = { NO: 0, KIND: 1, TYPE: 2, TITLE: 3, DESC: 4, TOOLS: 5, DEPT: 6, GRADE: 7, CLS: 8, NUM: 9, NAME: 10, PHONE: 11, TEAM: 12, VIDEO: 13, DUR: 14,
  LINK: 15, EV: 16, FOLDER: 17, STATE: 18, AT: 19, MAT: 20, TEAMJ: 21, FILESJ: 22 };
const CHPIN_HEADERS = ['전화', 'PIN해시', '솔트', '실패횟수', '잠금해제시각', '만든일시'];
const CH_KINDS = ['숏폼', '롱폼'];
const CH_EV_MAX = 5;
const CH_VIDEO_MAX = 2048 * MB, CH_EV_SIZE_MAX = 200 * MB;
const CH_ORIGINS = /^(https:\/\/total-page\.pages\.dev|https:\/\/[a-z0-9-]+\.total-page\.pages\.dev|http:\/\/localhost(:\d+)?)$/;

function chPhone_(v) { const d = String(v || '').replace(/\D/g, ''); return /^01\d{8,9}$/.test(d) ? d : ''; }
function chPhoneText_(d) { return d.length === 11 ? d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7) : d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6); }
function chSettings_() {
  const p = PropertiesService.getScriptProperties();
  const deadline = Number(p.getProperty('CH_DEADLINE')) || 0;
  const on = p.getProperty('CH_OPEN') !== '0';
  return { on: on, deadline: deadline, open: on && (!deadline || Date.now() < deadline) };
}
function chClosedMsg_(st) { return !st.on ? '지금은 접수를 받지 않아요.' : '접수가 마감됐어요.'; }
function chFile_(s) { return String(s == null ? '' : s).replace(/[\\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
function chJson_(v, d) { try { const x = JSON.parse(String(v || '')); return x == null ? d : x; } catch (e) { return d; } }
function chFiles_(r) { const f = chJson_(r[CH.FILESJ], {}); return { video: f.video || null, ev: Array.isArray(f.ev) ? f.ev : [] }; }
function chRows_() {
  const sh = sheet_(SHEET.CH);
  return { sh: sh, rows: read_(sh, CH_HEADERS.length) };
}
function chFind_(rows, no) { for (let i = 0; i < rows.length; i++) if (String(rows[i][CH.NO]) === String(no)) return i; return -1; }
function chView_(r, forTeacher) {
  const files = chFiles_(r);
  const v = {
    no: String(r[CH.NO]), kind: String(r[CH.KIND]), type: String(r[CH.TYPE]), title: String(r[CH.TITLE]), desc: String(r[CH.DESC]), tools: String(r[CH.TOOLS]),
    leader: { dept: String(r[CH.DEPT]), grade: String(r[CH.GRADE]), cls: String(r[CH.CLS]), num: String(r[CH.NUM]), name: String(r[CH.NAME]) },
    team: chJson_(r[CH.TEAMJ], []), link: String(r[CH.LINK]), dur: Number(r[CH.DUR]) || 0, state: String(r[CH.STATE]),
    at: r[CH.AT] ? new Date(r[CH.AT]).getTime() : 0, mat: r[CH.MAT] ? new Date(r[CH.MAT]).getTime() : 0,
    video: files.video ? { id: files.video.id, n: files.video.n, s: files.video.s } : null,
    ev: files.ev.map(function (f) { return { id: f.id, n: f.n, s: f.s }; })
  };
  if (forTeacher) { v.phone = chPhoneText_(String(r[CH.PHONE])); v.folder = String(r[CH.FOLDER]); }
  return v;
}
function chMine_(phone) {
  return chRows_().rows.filter(function (r) { return String(r[CH.NO]) && String(r[CH.PHONE]) === phone && r[CH.STATE] !== '취소'; })
    .map(function (r) { return chView_(r, false); }).sort(function (a, b) { return a.at - b.at; });
}
function chSession_(token) {
  const phone = token ? CacheService.getScriptCache().get('ch:' + token) : null;
  return phone || null;
}
function chRoot_() { return childFolder_(rootFolder_(), CH_TITLE); }
function chFolderName_(no, name, title) { return chFile_(no + '_' + name + '_' + title); }
function chBase_(r) { return chFile_(r[CH.NO] + '_' + r[CH.KIND] + '_' + r[CH.TITLE] + '_' + r[CH.NAME]); }
function chExt_(name) { const m = String(name || '').match(/\.([A-Za-z0-9]{1,8})$/); return m ? '.' + m[1].toLowerCase() : ''; }

function apiChInfo() {
  const st = chSettings_();
  return { ok: true, title: CH_TITLE, open: st.open, on: st.on, deadline: st.deadline, now: Date.now() };
}

/** 들어오기. isNew면 이 번호로 처음 PIN을 정한다. */
function apiChEnter(phone, pin, isNew) {
  phone = chPhone_(phone); pin = String(pin || '');
  if (!phone) return fail_('전화번호를 010으로 시작하는 숫자로 적어 주세요.');
  if (!/^\d{4}$/.test(pin)) return fail_('PIN은 숫자 4자리예요.');
  const sh = sheet_(SHEET.CHPIN);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const rows = read_(sh, CHPIN_HEADERS.length);
    let i = -1;
    for (let k = 0; k < rows.length; k++) if (String(rows[k][0]).replace(/\D/g, '') === phone) { i = k; break; }
    if (i < 0) {
      if (!isNew) return fail_('처음 제출하는 번호예요. 위에서 "처음 제출해요"를 골라 PIN을 정해 주세요.');
      if (!chSettings_().open) return fail_(chClosedMsg_(chSettings_()));
      if (/^(\d)\1+$/.test(pin) || pin === '1234' || phone.indexOf(pin) >= 0) return fail_('추측하기 쉬운 PIN이에요. 전화번호에 없는 다른 숫자 4자리로 정해 주세요.');
      const salt = Utilities.getUuid();
      const row = freeRow_(sh, 1);
      sh.getRange(row, 1, 1, CHPIN_HEADERS.length).setNumberFormat('@').setValues([[phone, hashPin_(pin, salt), salt, '0', '', new Date().toISOString()]]);
    } else {
      if (isNew) return fail_('이미 PIN을 정한 번호예요. "이어서 수정해요"를 골라 그 PIN으로 들어와 주세요.');
      const r = rows[i], until = Number(r[4]) || 0;
      if (until > Date.now()) return fail_('PIN을 여러 번 틀려 잠겼어요. ' + Math.ceil((until - Date.now()) / 60000) + '분 뒤에 다시 해 주세요.');
      if (hashPin_(pin, String(r[2])) !== String(r[1])) {
        const fails = (Number(r[3]) || 0) + 1;
        const lockUntil = fails >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : '';
        sh.getRange(i + 2, 4, 1, 2).setValues([[String(fails >= MAX_FAILS ? 0 : fails), String(lockUntil)]]);
        return fail_(fails >= MAX_FAILS ? 'PIN을 ' + MAX_FAILS + '번 틀려 ' + LOCK_MINUTES + '분 동안 잠겼어요.' : 'PIN이 맞지 않아요. (' + fails + '/' + MAX_FAILS + ') 잊었으면 2층 과학실 앞 미래교육부 조김준환 선생님께 말해 주세요.');
      }
      if (Number(r[3])) sh.getRange(i + 2, 4, 1, 2).setValues([['0', '']]);
    }
  } finally {
    lock.releaseLock();
  }
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('ch:' + token, phone, SESSION_SECONDS);
  return { ok: true, token: token, phone: chPhoneText_(phone), entries: chMine_(phone), info: apiChInfo() };
}

function apiChList(token) {
  const phone = chSession_(token);
  if (!phone) return expired_();
  return { ok: true, phone: chPhoneText_(phone), entries: chMine_(phone), info: apiChInfo() };
}

function chPerson_(p, label) {
  p = p || {};
  const o = { dept: String(p.dept || '').trim().slice(0, 20), grade: String(p.grade || '').replace(/\D/g, ''), cls: String(p.cls || '').replace(/\D/g, ''),
    num: String(p.num || '').replace(/\D/g, ''), name: String(p.name || '').trim().slice(0, 20) };
  if (!o.dept || !o.grade || !o.cls || !o.num || !o.name) return { error: label + '의 학과·학년·반·번호·이름을 모두 적어 주세요.' };
  if (!/^[1-3]$/.test(o.grade) || Number(o.cls) < 1 || Number(o.cls) > 30 || Number(o.num) < 1 || Number(o.num) > 60) return { error: label + '의 학년·반·번호를 다시 확인해 주세요.' };
  return { p: o };
}
function chTeamText_(team) { return team.map(function (m) { return m.dept + ' ' + m.grade + '-' + m.cls + '-' + m.num + ' ' + m.name; }).join(', '); }
function chDurOk_(kind, d) {
  if (!d) return '';
  if (kind === '숏폼' && d > 60.9) return '숏폼은 1분 이내여야 해요. (지금 ' + Math.round(d) + '초)';
  if (kind === '롱폼' && (d < 120 || d >= 600)) return '롱폼은 2분 이상 10분 미만이어야 해요. (지금 ' + Math.floor(d / 60) + '분 ' + Math.round(d % 60) + '초)';
  return '';
}
function chYoutube_(u) {
  u = String(u || '').trim();
  if (!u) return '';
  return /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)[A-Za-z0-9_\-]{6,}/.test(u) ? u.slice(0, 200) : null;
}

/** 작품 저장 (새로 / 고치기). 파일은 따로 올린다. */
function apiChSave(token, d) {
  const phone = chSession_(token);
  if (!phone) return expired_();
  const st = chSettings_();
  if (!st.open) return fail_(chClosedMsg_(st));
  d = d || {};
  const kind = CH_KINDS.indexOf(d.kind) >= 0 ? d.kind : '';
  if (!kind) return fail_('참여 부문(숏폼/롱폼)을 골라 주세요.');
  const type = d.type === '팀' ? '팀' : '개인';
  const title = String(d.title || '').trim().slice(0, 60);
  if (!title) return fail_('작품 제목을 적어 주세요.');
  const L = chPerson_(d.leader, '대표자');
  if (L.error) return fail_(L.error);
  const team = [];
  if (type === '팀') {
    const list = Array.isArray(d.team) ? d.team : [];
    if (!list.length) return fail_('팀이면 팀원을 한 명 이상 적어 주세요. 혼자면 "개인"을 골라 주세요.');
    for (let i = 0; i < list.length && i < 50; i++) { const m = chPerson_(list[i], '팀원 ' + (i + 1)); if (m.error) return fail_(m.error); team.push(m.p); }
  }
  const link = chYoutube_(d.link);
  if (link === null) return fail_('유튜브 링크가 아닌 것 같아요. youtube.com 또는 youtu.be 주소를 붙여 넣어 주세요.');
  if (!d.agreePrivacy || !d.agreeRights) return fail_('아래 두 가지 동의에 체크해 주세요.');
  const desc = String(d.desc || '').trim().slice(0, 1500), tools = String(d.tools || '').trim().slice(0, 300);
  const lp = L.p;
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  let no;
  try {
    const t = chRows_(), sh = t.sh;
    const now = new Date();
    if (d.no) {
      const i = chFind_(t.rows, d.no);
      if (i < 0 || String(t.rows[i][CH.PHONE]) !== phone || t.rows[i][CH.STATE] === '취소') return fail_('작품을 찾을 수 없어요. 새로고침해 주세요.');
      const r = t.rows[i];
      no = String(r[CH.NO]);
      const durBad = chDurOk_(kind, Number(r[CH.DUR]) || 0);
      if (durBad && chFiles_(r).video) return fail_(durBad + ' 부문을 바꾸려면 영상을 다시 올려 주세요.');
      const changedName = r[CH.KIND] !== kind || r[CH.TITLE] !== title || r[CH.NAME] !== lp.name;
      r[CH.KIND] = kind; r[CH.TYPE] = type; r[CH.TITLE] = title; r[CH.DESC] = desc; r[CH.TOOLS] = tools;
      r[CH.DEPT] = lp.dept; r[CH.GRADE] = lp.grade; r[CH.CLS] = lp.cls; r[CH.NUM] = lp.num; r[CH.NAME] = lp.name;
      r[CH.TEAM] = chTeamText_(team); r[CH.TEAMJ] = JSON.stringify(team); r[CH.LINK] = link; r[CH.MAT] = now;
      if (changedName) chRename_(r);
      chStamp_(r);
      sh.getRange(i + 2, 1, 1, CH_HEADERS.length).setValues([r]);
    } else {
      const p = PropertiesService.getScriptProperties();
      const seq = (Number(p.getProperty('CH_SEQ')) || 0) + 1;
      p.setProperty('CH_SEQ', String(seq));
      no = (seq < 100 ? ('00' + seq).slice(-3) : String(seq));
      const folder = childFolder_(childFolder_(chRoot_(), kind), chFolderName_(no, lp.name, title));
      const r = [no, kind, type, title, desc, tools, lp.dept, lp.grade, lp.cls, lp.num, lp.name, phone, chTeamText_(team), '', '', link, '', folder.getId(), '', now, now, JSON.stringify(team), JSON.stringify({ ev: [] })];
      chStamp_(r);
      const row = freeRow_(sh, 1);
      sh.getRange(row, 1, 1, 1).setNumberFormat('@');
      sh.getRange(row, CH.PHONE + 1, 1, 1).setNumberFormat('@');
      sh.getRange(row, 1, 1, CH_HEADERS.length).setValues([r]);
    }
  } finally {
    lock.releaseLock();
  }
  log_('', lp.name, '챌린지 ' + (d.no ? '수정' : '접수'), no + ' ' + kind + ' ' + title);
  return { ok: true, no: no, entries: chMine_(phone) };
}
/** 사람이 읽는 칸(영상·증거·상태)을 파일 데이터에 맞춰 다시 쓴다 */
function chStamp_(r) {
  const f = chFiles_(r);
  r[CH.VIDEO] = f.video ? f.video.n : '';
  r[CH.EV] = f.ev.map(function (x) { return x.n; }).join('\n');
  if (r[CH.STATE] !== '취소') r[CH.STATE] = f.video || r[CH.LINK] ? '제출' : '영상 없음';
}
/** 부문·제목·이름이 바뀌면 폴더와 파일 이름도 따라 바꾼다 */
function chRename_(r) {
  try {
    const folder = DriveApp.getFolderById(String(r[CH.FOLDER]));
    folder.setName(chFolderName_(r[CH.NO], r[CH.NAME], r[CH.TITLE]));
    try { folder.moveTo(childFolder_(chRoot_(), r[CH.KIND])); } catch (e) {}
  } catch (e) {}
  const f = chFiles_(r), base = chBase_(r);
  if (f.video) { f.video.n = base + chExt_(f.video.n); try { DriveApp.getFileById(f.video.id).setName(f.video.n); } catch (e) {} }
  f.ev.forEach(function (x, i) { x.n = base + '_AI증거' + (i + 1) + chExt_(x.n); try { DriveApp.getFileById(x.id).setName(x.n); } catch (e) {} });
  r[CH.FILESJ] = JSON.stringify(f);
}

/** 파일 올리기 1단계: 드라이브 업로드 주소를 만들어 준다 (브라우저가 그 주소로 파일을 바로 보낸다). */
function apiChUploadStart(token, no, role, name, mime, size, origin) {
  const phone = chSession_(token);
  if (!phone) return expired_();
  const st = chSettings_();
  if (!st.open) return fail_(chClosedMsg_(st));
  role = role === 'video' ? 'video' : 'ev';
  size = Number(size) || 0;
  mime = String(mime || 'application/octet-stream').slice(0, 100);
  origin = String(origin || '');
  if (!CH_ORIGINS.test(origin)) origin = 'https://total-page.pages.dev';
  if (role === 'video' && !/^video\//.test(mime) && !/\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(String(name))) return fail_('영상 파일만 올릴 수 있어요.');
  if (size <= 0) return fail_('빈 파일이에요.');
  if (role === 'video' && size > CH_VIDEO_MAX) return fail_('영상이 너무 커요. 2GB까지 올릴 수 있어요.');
  if (role === 'ev' && size > CH_EV_SIZE_MAX) return fail_('증거 파일 하나는 200MB까지예요.');
  const t = chRows_(), i = chFind_(t.rows, no);
  if (i < 0 || String(t.rows[i][CH.PHONE]) !== phone || t.rows[i][CH.STATE] === '취소') return fail_('작품을 찾을 수 없어요. 새로고침해 주세요.');
  const r = t.rows[i], f = chFiles_(r);
  if (role === 'ev' && f.ev.length >= CH_EV_MAX) return fail_('AI 증거 파일은 ' + CH_EV_MAX + '개까지예요. 하나를 빼고 올려 주세요.');
  const base = chBase_(r);
  const fname = role === 'video' ? base + chExt_(name) : base + '_AI증거' + (f.ev.length + 1) + chExt_(name);
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size', {
    method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size), Origin: origin },
    payload: JSON.stringify({ name: fname, parents: [String(r[CH.FOLDER])], mimeType: mime })
  });
  const code = res.getResponseCode();
  const h = res.getAllHeaders ? res.getAllHeaders() : res.getHeaders();
  const url = h.Location || h.location;
  if (code !== 200 || !url) { try { diagRow_('챌린지 업로드 주소 실패', code + ' ' + String(res.getContentText()).slice(0, 300)); } catch (e) {} return fail_('업로드를 시작하지 못했어요. 잠시 뒤 다시 해 주세요.'); }
  return { ok: true, url: String(url), name: fname };
}

/** 파일 올리기 2단계: 다 올라간 파일을 작품에 붙인다. 영상은 하나만 (새로 올리면 앞의 것은 휴지통). */
function apiChUploadDone(token, no, role, fileId, dur, name) {
  const phone = chSession_(token);
  if (!phone) return expired_();
  role = role === 'video' ? 'video' : 'ev';
  fileId = String(fileId || '');
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const t = chRows_(), i = chFind_(t.rows, no);
    if (i < 0 || String(t.rows[i][CH.PHONE]) !== phone) return fail_('작품을 찾을 수 없어요.');
    const r = t.rows[i], f = chFiles_(r);
    let file = null;
    if (fileId) { try { file = DriveApp.getFileById(fileId); } catch (e) {} }
    else if (name) { // 브라우저가 업로드 응답을 못 읽은 경우: 폴더에서 그 이름의 가장 최근 파일을 찾는다
      try {
        const it = DriveApp.getFolderById(String(r[CH.FOLDER])).getFilesByName(String(name));
        while (it.hasNext()) { const x = it.next(); if (!file || x.getDateCreated() > file.getDateCreated()) file = x; }
      } catch (e) {}
      if (file) fileId = file.getId();
    }
    if (!file) return fail_('올린 파일을 찾지 못했어요. 다시 올려 주세요.');
    let inFolder = false;
    try { const ps = file.getParents(); while (ps.hasNext()) if (ps.next().getId() === String(r[CH.FOLDER])) inFolder = true; } catch (e) {}
    if (!inFolder) return fail_('올린 파일을 확인하지 못했어요. 다시 올려 주세요.');
    const item = { id: fileId, n: file.getName(), s: file.getSize() };
    if (role === 'video') {
      const bad = chDurOk_(String(r[CH.KIND]), Number(dur) || 0);
      if (bad) { try { file.setTrashed(true); } catch (e) {} return fail_(bad); }
      if (f.video && f.video.id !== fileId) { try { DriveApp.getFileById(f.video.id).setTrashed(true); } catch (e) {} }
      f.video = item;
      dur = Math.round((Number(dur) || 0) * 10) / 10;
      r[CH.DUR] = dur || '';
    } else {
      if (!f.ev.some(function (x) { return x.id === fileId; })) f.ev.push(item);
    }
    r[CH.FILESJ] = JSON.stringify(f);
    r[CH.MAT] = new Date();
    chStamp_(r);
    t.sh.getRange(i + 2, 1, 1, CH_HEADERS.length).setValues([r]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, entries: chMine_(phone) };
}

/** 파일 빼기 (영상 또는 증거) */
function apiChRemoveFile(token, no, fileId) {
  const phone = chSession_(token);
  if (!phone) return expired_();
  const st = chSettings_();
  if (!st.open) return fail_(chClosedMsg_(st));
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const t = chRows_(), i = chFind_(t.rows, no);
    if (i < 0 || String(t.rows[i][CH.PHONE]) !== phone) return fail_('작품을 찾을 수 없어요.');
    const r = t.rows[i], f = chFiles_(r);
    if (f.video && f.video.id === fileId) { f.video = null; r[CH.DUR] = ''; }
    else f.ev = f.ev.filter(function (x) { return x.id !== fileId; });
    try { DriveApp.getFileById(String(fileId)).setTrashed(true); } catch (e) {}
    r[CH.FILESJ] = JSON.stringify(f);
    chRename_(r); // 증거 번호를 1부터 다시 맞춘다
    r[CH.MAT] = new Date();
    chStamp_(r);
    t.sh.getRange(i + 2, 1, 1, CH_HEADERS.length).setValues([r]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, entries: chMine_(phone) };
}

/** 접수 취소: 기록은 '취소'로 남기고 폴더는 휴지통으로 */
function apiChCancel(token, no) {
  const phone = chSession_(token);
  if (!phone) return expired_();
  const st = chSettings_();
  if (!st.open) return fail_(chClosedMsg_(st));
  const t = chRows_(), i = chFind_(t.rows, no);
  if (i < 0 || String(t.rows[i][CH.PHONE]) !== phone) return fail_('작품을 찾을 수 없어요.');
  const r = t.rows[i];
  r[CH.STATE] = '취소'; r[CH.MAT] = new Date();
  try { DriveApp.getFolderById(String(r[CH.FOLDER])).setTrashed(true); } catch (e) {}
  t.sh.getRange(i + 2, 1, 1, CH_HEADERS.length).setValues([r]);
  log_('', String(r[CH.NAME]), '챌린지 취소', no);
  return { ok: true, entries: chMine_(phone) };
}

/* ── 선생님 ── */
function apiTeacherCh(token) {
  if (!isTeacher_(token)) return expired_();
  const st = chSettings_();
  const root = chRoot_();
  const kinds = {};
  CH_KINDS.forEach(function (k) { kinds[k] = childFolder_(root, k).getUrl(); });
  const rows = chRows_().rows.filter(function (r) { return String(r[CH.NO]); }).map(function (r) { return chView_(r, true); });
  return { ok: true, settings: st, entries: rows, rootUrl: root.getUrl(), kindUrls: kinds,
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl() + '#gid=' + sheet_(SHEET.CH).getSheetId() };
}
function apiTeacherChSet(token, d) {
  if (!isTeacher_(token)) return expired_();
  d = d || {};
  const p = PropertiesService.getScriptProperties();
  if (typeof d.on === 'boolean') p.setProperty('CH_OPEN', d.on ? '1' : '0');
  if (d.deadline !== undefined) p.setProperty('CH_DEADLINE', String(Number(d.deadline) || 0));
  return apiTeacherCh(token);
}
function apiTeacherChResetPin(token, phone) {
  if (!isTeacher_(token)) return expired_();
  phone = chPhone_(phone);
  const sh = sheet_(SHEET.CHPIN), rows = read_(sh, CHPIN_HEADERS.length);
  for (let i = rows.length - 1; i >= 0; i--) if (String(rows[i][0]).replace(/\D/g, '') === phone) { sh.deleteRow(i + 2); log_('', '교사', '챌린지 PIN 초기화', phone.slice(-4)); return { ok: true }; }
  return fail_('그 번호로 정한 PIN이 없어요.');
}


/* 현장실습 학생 채점: '100:70, 95:63, 90:56, …, 60:27, 미제출:10'
   총점이 그 값 이상인 첫 구간의 점수. 가장 낮은 구간보다 낮으면 가장 낮은 구간 점수(기본 점수). */
function fieldScale_(cell) {
  const bands = [];
  let none = null;
  String(cell || '').split(/[,;\n]/).forEach(function (part) {
    const m = part.trim().match(/^(.+?)\s*[:=]\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return;
    const k = m[1].trim(), p = Number(m[2]);
    if (/미제출/.test(k)) none = p;
    else if (/^\d+(\.\d+)?$/.test(k) && Number(k) <= 100) bands.push({ min: Number(k), p: p });
  });
  bands.sort(function (a, b) { return b.min - a.min; });
  return { bands: bands, none: none };
}
function fieldText_(f) {
  return f.bands.map(function (b) { return b.min + ':' + b.p; }).concat(f.none == null ? [] : ['미제출:' + f.none]).join(', ');
}
function fieldPoints_(f, total) {
  for (let i = 0; i < f.bands.length; i++) if (total >= f.bands[i].min) return f.bands[i].p;
  return f.bands.length ? f.bands[f.bands.length - 1].p : 0;
}

/** 한 번만: 3학년 두 과목(가구제작·3D 프린팅) 평가 과제에 현장실습 배점 넣기 */
function onceFieldScale7_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE7_DONE') === 'v1') return;
  props.setProperty('ONCE7_DONE', 'v1');
  const set = {
    'T261007121751': '100:70, 95:63, 90:56, 85:49, 80:42, 70:35, 60:27, 미제출:10',  // 가구제작: 요소를 더한 가구 리디자인-모델링 (70점)
    'T261007122950': '100:30, 90:25, 80:20, 70:15, 60:10, 미제출:5',                 // 가구제작: 요소를 더한 가구 렌더링 (30점)
    'T261012083918': '100:100, 95:97, 90:94, 88:91, 86:88, 84:85, 82:82, 80:80, 78:75, 75:70, 72:60, 70:50, 65:40, 60:30, 미제출:15' // 3D 프린팅: 블렌더를 활용한 제품디자인 (100점)
  };
  const sh = sheet_(SHEET.TASKS);
  const rows = read_(sh, TASK_HEADERS.length);
  const done = [];
  rows.forEach(function (r, i) { const id = String(r[0]).trim(); if (set[id]) { sh.getRange(i + 2, 14).setValue(set[id]); done.push(String(r[2])); } });
  diagRow_('현장실습 배점', done.length ? done.join(' / ') + ' 에 넣음' : '대상 과제를 못 찾음');
}


/* ═════════════ 교사 연수 체험 ═════════════
   - 체험 교사 코드로 들어오면 실제 화면 그대로 보되: 저장은 막고, 점수·메모·출결·신청서·전화번호·설문 응답은 가린다.
   - 체험 학생(10101 인디고, 디자인 일반)은 여럿이 같이 써도 PIN 오류로 잠기지 않고, 그 제출물은 학생 모아보기에 안 나온다.
   - 끄기: 스크립트 속성 DEMO_OFF=1 (또는 DEMO_UNTIL 시각이 지나면 자동으로 꺼짐) */
const DEMO_STUDENT = '10101';
const DEMO_READ = ['apiTeacherResume', 'apiTeacherForget', 'apiTeacherBoard', 'apiTeacherTask', 'apiTeacherDetail', 'apiTeacherSurveys', 'apiTeacherSurveyResult',
  'apiTeacherMemes', 'apiTeacherAttendDay', 'apiTeacherAttendNeisList', 'apiTeacherAttendMonth', 'apiTeacherPosts', 'apiTeacherGrades', 'apiTeacherTrips', 'apiTeacherCh'];
function demoCode_() { return PropertiesService.getScriptProperties().getProperty('DEMO_CODE') || '1111'; }
function demoOn_() {
  const p = PropertiesService.getScriptProperties();
  const until = Number(p.getProperty('DEMO_UNTIL')) || 0;
  return p.getProperty('DEMO_OFF') !== '1' && (!until || Date.now() < until);
}
function demoMask_(fn, r) {
  if (!r || !r.ok) return r;
  const blankGrade = function (g) { return { mark: '', points: null, gradedAt: '', memo: '', priv: '', confirmedAt: '', confirmedPoints: null }; };
  if (fn === 'apiTeacherTask') r.students.forEach(function (s) { s.mark = ''; s.points = null; s.confirmed = false; s.hasMemo = false; s.stale = false; });
  if (fn === 'apiTeacherDetail') { r.grade = blankGrade(); r.stale = false; r.pin = 'none'; }
  if (fn === 'apiTeacherGrades') r.students.forEach(function (s) { Object.keys(s.cells || {}).forEach(function (k) { const c = s.cells[k]; c.mark = ''; c.points = null; c.confirmed = false; c.stale = false; }); });
  if (fn === 'apiTeacherAttendDay') { r.students.forEach(function (s) { s.rec = null; }); r.pending = []; r.docsLeft = []; r.prevDoc = null; }
  if (fn === 'apiTeacherAttendMonth') { r.students.forEach(function (s) { s.counts = null; }); r.pending = []; }
  if (fn === 'apiTeacherAttendNeisList') r.items = [];
  if (fn === 'apiTeacherTrips') r.trips = [];
  if (fn === 'apiTeacherSurveyResult') { r.table = r.table && r.table.length ? [r.table[0]] : []; (r.questions || []).forEach(function (q) { (q.options || []).forEach(function (o) { o.count = 0; }); q.answered = 0; if (q.texts) q.texts = []; if (q.etcTexts) q.etcTexts = []; }); r.count = 0; r.missing = []; }
  if (fn === 'apiTeacherCh') r.entries.forEach(function (e) {
    e.phone = '010-****-****';
    if (e.leader) e.leader.name = anonName_(e.leader.name);
    (e.team || []).forEach(function (m) { if (m && m.name) m.name = anonName_(m.name); });
  });
  r.demo = true;
  return r;
}
/* 체험 화면 익명 처리: 학생 이름은 성만 남기고(김○○), 학교 이름은 ○○고로 */
function demoStudentCall_(fn, args) {
  if (fn === 'apiLogin') return normId_(args[0]) === DEMO_STUDENT;
  const tok = args[0];
  if (!tok || typeof tok !== 'string') return false;
  const raw = CacheService.getScriptCache().get('sess:' + tok);
  return !!raw && raw.split('|')[0] === DEMO_STUDENT;
}
let ANON_RE_ = null;
function anonRe_() {
  if (ANON_RE_) return ANON_RE_;
  const names = {};
  rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).forEach(function (r) {
    const n = String(r[C.NAME] || '').trim();
    if (n.length >= 2 && normId_(r[C.ID]) !== DEMO_STUDENT) names[n] = 1;
  });
  try { chRows_().rows.forEach(function (r) { const n = String(r[CH.NAME] || '').trim(); if (n.length >= 2) names[n] = 1; }); } catch (e) {}
  const list = Object.keys(names).sort(function (a, b) { return b.length - a.length; })
    .map(function (n) { return n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
  ANON_RE_ = list.length ? new RegExp(list.join('|'), 'g') : null;
  return ANON_RE_;
}
function anonName_(n) { n = String(n || ''); return n.length < 2 ? n : n.charAt(0) + new Array(n.length).join('○'); }
function anonStr_(str) {
  if (!str || str.length > 20000 || /^data:/.test(str)) return str;
  // 드라이브 원본 주소는 아예 지운다 (드라이브에선 파일 이름에 실명이 그대로 보인다)
  if (/^https:\/\/(drive|docs)\.google\.com\/(file|drive|open|uc|document|spreadsheets|presentation|forms)\b/.test(str)) return '';
  let s = str.replace(/인천\s*디자인\s*고등학교/g, '○○고등학교').replace(/인천\s*디자인\s*고/g, '○○고').replace(/인디고/g, '○○고')
    .replace(/인천디자인/g, '○○디자인').replace(/Incheon\s*Design/gi, '○○ Design');
  const re = anonRe_();
  if (re) s = s.replace(re, anonName_);
  return s;
}
function anonDeep_(v) {
  if (typeof v === 'string') return anonStr_(v);
  if (Array.isArray(v)) return v.map(anonDeep_);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = {};
    Object.keys(v).forEach(function (k) { o[k] = anonDeep_(v[k]); });
    return o;
  }
  return v;
}

/** 한 번만: 체험 학생 준비 (10799 체험학생, PIN 1234) */
function onceDemo8_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE8_DONE') === 'v1') return;
  props.setProperty('ONCE8_DONE', 'v1');
  const s = findStudent_(DEMO_STUDENT);
  if (!s) { diagRow_('체험 준비', DEMO_STUDENT + ' 학생이 없음'); return; }
  const salt = Utilities.getUuid();
  s.sh.getRange(s.row, C.NAME + 1).setValue('체험학생');
  s.sh.getRange(s.row, C.HASH + 1, 1, 2).setValues([[hashPin_('1234', salt), salt]]);
  s.sh.getRange(s.row, C.FAILS + 1, 1, 2).setValues([[0, '']]);
  props.setProperty('DEMO_UNTIL', String(new Date('2026-11-14T00:00:00+09:00').getTime())); // 발표 날 자정에 체험 교사 코드 자동 종료
  diagRow_('체험 준비', DEMO_STUDENT + ' 체험학생 PIN 1234, 교사 체험 코드 ' + demoCode_());
}

/** 한 번만: 체험 학생을 10101 인디고(디자인 일반, PIN 1111)로. 예전 10799 행을 바꿔 쓴다. */
function onceDemo9_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE9_DONE') === 'v1') return;
  props.setProperty('ONCE9_DONE', 'v1');
  props.deleteProperty('DEMO_CODE');
  let s = findStudent_('10101');
  if (!s) s = findStudent_('10799');
  if (!s) { diagRow_('체험 학생', '10799·10101 행을 못 찾음'); return; }
  const salt = Utilities.getUuid();
  s.sh.getRange(s.row, 1, 1, 3).setNumberFormat('@').setValues([['10101', '인디고', '디일']]);
  s.sh.getRange(s.row, C.HASH + 1, 1, 4).setValues([[hashPin_('1111', salt), salt, 0, '']]);
  diagRow_('체험 학생', '10101 인디고 (디자인 일반) PIN 1111, 교사 체험 코드 ' + demoCode_());
}


/** 한 번만: 대학원 발표용 체험 다시 열기 — 12/1 하루(12/2 0시 자동 종료). 체험 학생 이름은 학교 약칭(인디고) 대신 '체험학생'. */
function onceDemo13_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE13_DONE') === 'v1') return;
  props.setProperty('ONCE13_DONE', 'v1');
  props.deleteProperty('DEMO_OFF');
  props.setProperty('DEMO_UNTIL', String(new Date('2026-12-02T00:00:00+09:00').getTime()));
  const s = findStudent_(DEMO_STUDENT);
  if (s) { s.sh.getRange(s.row, C.NAME + 1).setValue('체험학생'); s.sh.getRange(s.row, C.FAILS + 1, 1, 2).setValues([[0, '']]); }
  diagRow_('체험 재개', '교사 체험 코드 ' + demoCode_() + ' · 학생 ' + DEMO_STUDENT + ' 체험학생 — 12/2 0시까지, 이름·학교 가림');
}

/** 한 번만: AI 크리에이터 챌린지 접수 마감 연장 → 12/4(금) 16:00 */
function onceChExtend15_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE15_DONE') === 'v1') return;
  props.setProperty('ONCE15_DONE', 'v1');
  props.setProperty('CH_DEADLINE', String(new Date('2026-12-04T16:00:00+09:00').getTime()));
  props.deleteProperty('CH_OPEN');
  diagRow_('챌린지 연장', '접수 마감 2026-12-04(금) 16:00, 접수 열림');
}

/** 한 번만: 체험 학생 이름 '체험학생' → '테스트' */
function onceDemoName14_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE14_DONE') === 'v1') return;
  props.setProperty('ONCE14_DONE', 'v1');
  const s = findStudent_(DEMO_STUDENT);
  if (s) { s.sh.getRange(s.row, C.NAME + 1).setValue('테스트'); s.sh.getRange(s.row, C.FAILS + 1, 1, 2).setValues([[0, '']]); }
  diagRow_('체험 이름', DEMO_STUDENT + ' → 테스트');
}

/** 한 번만: AI 방과후 명단 추가 — 10821 최락(디일), 제품디자인 시각과 2학년 4명 */
function onceAiAdd12_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE12_DONE') === 'v1') return;
  props.setProperty('ONCE12_DONE', 'v1');
  const out = [];
  ['10821', '20714', '20807', '20815', '20818'].forEach(function (id) {
    const s = findStudent_(id);
    if (!s) { out.push(id + ' 없음'); return; }
    const list = String(s.v[C.COURSES] || '').split(/[,，\/\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (list.indexOf('AI방과후') < 0) list.push('AI방과후');
    s.sh.getRange(s.row, C.COURSES + 1).setValue(list.join(','));
    out.push(id + ' ' + s.v[C.NAME]);
  });
  diagRow_('AI 방과후 추가', out.join(' / '));
}

/** 한 번만: 발표 체험 계정 다시 열기 — 2026-11-16 하루(17일 0시 자동 종료). 체험 학생 잠금도 풀어 둔다. */
function onceDemo11_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE11_DONE') === 'v1') return;
  props.setProperty('ONCE11_DONE', 'v1');
  props.deleteProperty('DEMO_OFF');
  props.setProperty('DEMO_UNTIL', String(new Date('2026-11-17T00:00:00+09:00').getTime()));
  const s = findStudent_(DEMO_STUDENT);
  if (s) s.sh.getRange(s.row, C.FAILS + 1, 1, 2).setValues([[0, '']]);
  diagRow_('체험 재개', '교사 체험 코드 ' + demoCode_() + ' · 학생 ' + DEMO_STUDENT + ' — 11/17 0시까지');
}

/* 현장실습평가서 총점은 학생마다 하나: 한 번 넣으면 그 학생이 듣는 모든 수업의 '현장실습 배점'이 있는 과제에 점수가 들어간다. */
function fieldPick_(task, v) {
  v = String(v == null ? '' : v).trim();
  if (!v || !task.field.bands.length) return null;
  if (v === '미제출') return task.field.none == null ? null : { g: '현장 미제출', p: task.field.none };
  const total = Number(v);
  if (!isFinite(total)) return null;
  return { g: '현장 ' + (Math.round(total * 10) / 10), p: fieldPoints_(task.field, total) };
}
function setFieldGrade_(task, sid, pick) {
  return upsertGrade_(task.id, sid, function (row) {
    const before = String(row[G.GRADE] || '') + ' ' + row[G.POINTS];
    row[G.GRADE] = pick.g; row[G.POINTS] = pick.p; row[G.AT] = new Date();
    if (row[G.CONF] instanceof Date && Number(row[G.CONFP]) !== pick.p) { row[G.CONF] = ''; row[G.CONFP] = ''; }
    return before.trim() && before.trim() !== pick.g + ' ' + pick.p ? '이전 ' + before.trim() : '';
  });
}
/** 이 학생의 총점을 그 학생이 듣는 모든 현장실습 배점 과제에 반영 */
function applyField_(sid, value) {
  const st = findStudent_(sid);
  if (!st) return [];
  const courses = {};
  activeCourses_().forEach(function (c) { if (enrolled_(c.id, c.auto, sid, st.v[C.COURSES])) courses[c.id] = c; });
  const done = [];
  allTasks_().forEach(function (t) {
    if (!courses[t.course] || !t.scale.length) return;
    const pick = fieldPick_(t, value);
    if (!pick) return;
    const r = setFieldGrade_(t, sid, pick);
    done.push({ course: courses[t.course].name, title: t.title, points: pick.p });
    log_(sid, String(st.v[C.NAME]), '채점', t.id + ' · ' + pick.g + ' ' + pick.p + '점 (현장실습 총점)' + (r.note ? ' · ' + r.note : ''));
  });
  return done;
}
/** 과제에 현장실습 배점을 새로 넣었을 때: 총점이 있는 그 수업 현장실습 학생들에게 반영 */
function applyFieldAll_(taskId) {
  const t = getTask_(taskId);
  if (!t || !t.field.bands.length) return;
  const c = activeCourses_().filter(function (x) { return x.id === t.course; })[0];
  if (!c) return;
  rows_(SHEET.STUDENTS, STUDENT_HEADERS.length).forEach(function (v) {
    const sid = normId_(v[C.ID]);
    if (!validId_(sid) || statusOf_(v) !== '현장실습' || String(v[C.FIELD] == null ? '' : v[C.FIELD]).trim() === '') return;
    if (!enrolled_(c.id, c.auto, sid, v[C.COURSES])) return;
    const pick = fieldPick_(t, v[C.FIELD]);
    if (pick) setFieldGrade_(t, sid, pick);
  });
}
function apiTeacherFieldTotal(token, studentId, value) {
  if (!isTeacher_(token)) return expired_();
  studentId = normId_(studentId);
  value = String(value == null ? '' : value).trim();
  if (value !== '미제출') {
    const n = Number(value);
    if (value === '' || !isFinite(n) || n < 0 || n > 100) return fail_('현장실습평가서 총점은 0~100 사이 숫자로 적어 주세요.');
    value = String(Math.round(n * 10) / 10);
  }
  const st = findStudent_(studentId);
  if (!st) return fail_('학생을 찾을 수 없습니다.');
  st.sh.getRange(st.row, C.FIELD + 1).setValue(value);
  const done = applyField_(studentId, value);
  return { ok: true, total: value, applied: done };
}

/** 한 번만: 과제마다 넣어 둔 '현장 N' 점수를 학생 총점으로 옮기고, 그 학생의 다른 수업 과제에도 반영 */
function onceField10_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ONCE10_DONE') === 'v1') return;
  props.setProperty('ONCE10_DONE', 'v1');
  const found = {};
  rows_(SHEET.GRADES, GRADE_HEADERS.length).forEach(function (r) {
    const m = String(r[G.GRADE] || '').trim().match(/^현장 (미제출|\d+(\.\d+)?)$/);
    if (m) found[normId_(r[G.ID])] = m[1];
  });
  const out = [];
  Object.keys(found).forEach(function (sid) {
    const st = findStudent_(sid);
    if (!st || String(st.v[C.FIELD] == null ? '' : st.v[C.FIELD]).trim() !== '') return;
    st.sh.getRange(st.row, C.FIELD + 1).setValue(found[sid]);
    const done = applyField_(sid, found[sid]);
    out.push(st.v[C.NAME] + ' ' + found[sid] + ' → ' + done.map(function (d) { return d.title + ' ' + d.points; }).join(', '));
  });
  diagRow_('현장실습 총점 옮기기', out.length ? out.join(' / ') : '옮길 것 없음');
}
