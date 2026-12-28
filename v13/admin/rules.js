// 기록과 쪽 파일을 검사하는 규칙. 관리자 페이지 서버(functions/)와 도구(tools/)가 함께 쓰도록 바깥 모듈 없이 쓴다.
// 도구(tools/lib.mjs validateRecord, tools/check.mjs, tools/photos.mjs)도 이 파일의 recordProblems·recordPathProblems·siteProblems를 그대로 불러 쓴다. 규칙은 여기에만 적는다.

export const AREAS = ['노동', '외주용역', '공익활동', '문화생활', '학업 및 연구', '수상 및 수주', '기타'];
export const KINDS = ['기사', '활동 소식', '출강·외주', '발제·저술', '사진', '언론보도'];
export const WORK_SUBS = ['촬영', '강의 및 강연', '행사 참여', '기고', '아르바이트', '기타'];
export const ROLES = ['단독', '공동', '사진', '인턴', '등장'];

// 관리자 페이지에서 고칠 수 있는 쪽 파일(content/<이름>.json)과 화면 이름. 시안의 데모 자료(data/demo.json)도 이 목록만 싣는다.
// content/giving.json은 넣지 않는다(차종관 2026-12-28)
export const PAGE_FILES = {
  story: '스토리',
  now: '지금 하는 일',
  npo: '공익활동 단체 카드',
  orgs: '단체와 이력',
  career: '비전과 계획',
  love: '사랑과 평화',
  support: '함께하기 · 후원',
  work: '함께하기 · 강의·촬영·엽서',
  profile: '프로필과 연락처',
  press: '기자 포트폴리오 분류',
  talks: '발제·저술 목록',
  gear: '사진 장비'
};

const RECORD_PATH = /^content\/records\/(\d{4})\/(\d{4}-\d{2}(?:-\d{2})?-[0-9a-f]{6})\.json$/;
const PAGE_PATH = /^content\/([a-z]+)\.json$/;

// 고쳐도 되는 경로인지 본다. 정해진 꼴만 받으므로 ../ 같은 경로 조작은 여기서 걸린다.
export function pathKind(p) {
  if (typeof p !== 'string' || p.length > 120) return null;
  let m = p.match(RECORD_PATH);
  if (m) return { type: 'record', year: m[1], id: m[2] };
  m = p.match(PAGE_PATH);
  if (m && Object.hasOwn(PAGE_FILES, m[1])) return { type: 'page', name: m[1], label: PAGE_FILES[m[1]] };
  return null;
}
export const recordPath = r => `content/records/${String(r.date).slice(0, 4)}/${r.id}.json`;

// tools/lib.mjs의 recordId(date, title)와 같은 값: date + '-' + sha1(date + title) 앞 6자리
export async function recordId(date, title) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(date + title));
  return date + '-' + [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 6);
}

export const safeUrl = u => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '');
// 같은 기사인지 견줄 때의 주소 꼴(추적 꼬리, www·m, http/https, 끝 빗금을 떼고 견준다)
export function normUrl(u) {
  try {
    const x = new URL(String(u).trim());
    x.hash = '';
    x.protocol = 'https:';
    x.hostname = x.hostname.toLowerCase().replace(/^(www|m)\./, '');
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|igshid$|ref_src$)/i.test(k)) x.searchParams.delete(k);
    return x.toString().replace(/\/$/, '');
  } catch { return String(u || '').trim(); }
}
export const ROLE_NAMES = { admin: '관리자', editor: '편집자' };
export const normEmail = e => String(e || '').trim().toLowerCase();
export const validEmail = e => typeof e === 'string' && e.length <= 200 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(e);
export function personProblems({ email, name = '', role } = {}) {
  const e = typeof email === 'string' ? normEmail(email) : '';
  if (!validEmail(e)) return { error: '이메일 주소가 맞지 않습니다.', problems: ['email: 이메일 형식(name@example.com)으로 적어 주세요'] };
  const n = name == null ? '' : typeof name === 'string' ? name.trim() : null;
  if (n === null) return { error: '이름은 한 줄, 40자까지입니다.', problems: ['name: 글자가 아님'] };
  const np = n ? lineProblems(n, 40) : [];
  if (np.length) return { error: '이름은 한 줄, 40자까지입니다.', problems: np.map(p => 'name: ' + p) };
  if (typeof role !== 'string' || !Object.hasOwn(ROLE_NAMES, role)) return { error: '역할은 관리자 또는 편집자입니다.', problems: ['role: 관리자 또는 편집자를 고르세요'] };
  return null;
}

// ---------- 글자 규칙 ----------
// 제목·사람 이름처럼 한 줄로 쓰는 글: 줄바꿈·탭 같은 제어 문자(\p{Cc})와 글 방향을 바꾸는 문자(U+202A~202E, U+2066~2069)를 받지 않는다.
// 커밋 메시지·이력 화면에 그대로 들어가므로 줄을 늘려 다른 사람 이름을 꾸며 넣는 일을 막는다(M1). 다른 글 칸은 줄바꿈만 받는다
export const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
const BIDI_G = /[\u202A-\u202E\u2066-\u2069]/g;
// Unicode General_Category=Cc(제어 문자)와 동일한 범위(U+0000~001F, U+007F~009F). \p{Cc} 유니코드 표 초기화 비용을 아낀다
const CTRL_ANY = /[\u0000-\u001F\u007F-\u009F]/;
const CTRL_ANY_G = /[\u0000-\u001F\u007F-\u009F]+/g;
// CTRL_TEXT(줄바꿈·탭·CR 제외 제어 문자) + BIDI(U+202A~202E, U+2066~2069). 일반 방향 표지(LRM U+200E·RLM U+200F)는 제목(BIDI)과 같이 허용한다
const BAD_TEXT_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/;
let graphemeSeg;
const countChars = s => {
  if (!s) return 0;
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    graphemeSeg ??= new Intl.Segmenter('ko', { granularity: 'grapheme' });
    let n = 0;
    for (const _ of graphemeSeg.segment(s)) n++;
    return n;
  }
  return [...s].length;
};
const badCharIndex = (s, re) => {
  const m = re.exec(s);
  return m ? countChars(s.slice(0, m.index)) + 1 : 0;
};
const badCharPos = (s, re) => {
  const n = badCharIndex(s, re);
  return n ? `(${n}번째 글자 근처)` : '';
};
export const stripBadLine = s => typeof s === 'string' ? s.replace(CTRL_ANY_G, ' ').replace(BIDI_G, '') : s;
export const stripBadText = s => typeof s === 'string' ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]+/g, '') : s;
const CAPTION_HIDDEN = /[\u200B\u202A-\u202E\u2066-\u2069]/;
export const stripBadCaption = s => typeof s === 'string' ? s.replace(CTRL_ANY_G, ' ').replace(/[\u200B\u202A-\u202E\u2066-\u2069]+/g, '') : s;
export const TITLE_MAX = 200;
export function lineProblems(s, max) {
  if (typeof s !== 'string') return ['글자가 아님'];
  const bad = [];
  if (CTRL_ANY.test(s)) bad.push(`줄바꿈·탭 같은 제어 문자는 넣을 수 없음${badCharPos(s, CTRL_ANY)}`);
  if (BIDI.test(s)) bad.push(`글 방향을 바꾸는 숨은 문자가 있습니다${badCharPos(s, BIDI)}. 해당 문장을 지우고 직접 입력하거나 "숨은 문자 지우기"를 눌러 주세요`);
  if (s.length > max && [...s].length > max) bad.push(`${max}자까지`);
  return bad;
}
// 커밋 메시지에 넣을 한 줄(제어 문자·방향 바꿈 문자를 빼고 길이를 줄인다)
export const oneLine = (s, max = 120) => {
  const t = String(s ?? '').replace(CTRL_ANY_G, ' ').replace(BIDI_G, '');
  return (t.length > max ? [...t].slice(0, max).join('') : t).trim();
};
const DATE_RE = /^\d{4}-\d{2}(-\d{2})?$/;
const GROUP_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VIDEO_RE = /^https:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}/;
// 글 칸 어디에든: NUL 같은 제어 문자(줄바꿈·탭·CR은 됨)와 방향 바꿈 문자를 받지 않는다. 문제가 난 칸 경로와 첫 위치를 돌려준다
function badArrayPos(arr, i, s, sepLen, unit) {
  const p = badCharIndex(s, BAD_TEXT_CHAR);
  if (!p) return '';
  if (i === 0) return `(${p}번째 글자 근처)`;
  if (sepLen > 0) {
    let off = 0;
    for (let j = 0; j < i; j++) off += countChars(typeof arr[j] === 'string' ? arr[j] : '') + sepLen;
    return `(${i + 1}번째 ${unit}의 ${p}번째 글자, 전체 ${off + p}번째 글자 근처)`;
  }
  return `(${i + 1}번째 ${unit}의 ${p}번째 글자 근처)`;
}
function recordBadHit(out, where, arr, i, s) {
  out ??= new Map();
  if (out.has(where)) return out;
  if (arr) {
    const pos = where === 'post.body' ? badArrayPos(arr, i, s, 2, '문단')
      : where === 'post.sources' ? badArrayPos(arr, i, s, 1, '줄')
        : badArrayPos(arr, i, s, 0, '항목');
    out.set(where, pos);
  } else out.set(where, badCharPos(s, BAD_TEXT_CHAR));
  return out;
}
function badLinkHit(x, i, where, out) {
  for (const k in x) {
    if (!Object.hasOwn(x, k)) continue;
    const v = x[k];
    if (typeof v === 'string') {
      if (BAD_TEXT_CHAR.test(v)) {
        out ??= new Map();
        if (!out.has(where)) {
          const off = k === 'url' && typeof x.label === 'string' && x.label ? countChars(x.label) + 3 : 0;
          out.set(where, `(${i + 1}번째 줄의 ${off + badCharIndex(v, BAD_TEXT_CHAR)}번째 글자 근처)`);
        }
      }
    } else if (v && typeof v === 'object') {
      out = badStrings(v, where, out);
    }
  }
  return out;
}
function badStrings(v, where, out) {
  if (typeof v === 'string') { if (BAD_TEXT_CHAR.test(v)) out = recordBadHit(out, where, null, 0, v); }
  else if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const x = v[i];
      if (typeof x === 'string') { if (BAD_TEXT_CHAR.test(x)) out = recordBadHit(out, where, v, i, x); }
      else if (x && typeof x === 'object') out = where === 'links' && !Array.isArray(x) ? badLinkHit(x, i, where, out) : badStrings(x, where, out);
    }
  } else if (v && typeof v === 'object') {
    for (const k in v) if (Object.hasOwn(v, k)) out = badStrings(v[k], where ? `${where}.${k}` : k, out);
  }
  return out;
}
// 후속 14 참고 3: 입력 칸 원문(빈 줄이 여러 개이거나 앞 공백이 있어도)에서 첫 숨은 문자의 실제 위치를 계산한다
export function rawBodyBadPos(raw) {
  if (typeof raw !== 'string') return '';
  const m = BAD_TEXT_CHAR.exec(raw);
  if (!m) return '';
  const overall = countChars(raw.slice(0, m.index)) + 1;
  const parts = raw.split(/\n\s*\n/);
  let pos = 0, para = 0;
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    const start = raw.indexOf(seg, pos);
    const end = start + seg.length;
    const trimmed = seg.trim();
    if (trimmed) para++;
    if (m.index >= start && m.index < end) {
      if (para <= 1) return `(${overall}번째 글자 근처)`;
      const leadWs = seg.length - seg.trimStart().length;
      const inPara = countChars(seg.slice(leadWs, Math.max(leadWs, m.index - start))) + 1;
      return `(${para}번째 문단의 ${inPara}번째 글자, 전체 ${overall}번째 글자 근처)`;
    }
    pos = end;
  }
  return `(${overall}번째 글자 근처)`;
}
export function rawLinesBadPos(raw) {
  if (typeof raw !== 'string') return '';
  const lines = raw.split('\n');
  let nonEmpty = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim()) nonEmpty++;
    const idx = badCharIndex(line, BAD_TEXT_CHAR);
    if (idx) return `(${Math.max(1, nonEmpty)}번째 줄의 ${idx}번째 글자 근처)`;
  }
  return '';
}
const canParse = u => { try { new URL(u); return true; } catch { return false; } };

// 기록 검사에 필요한 바깥 파일(저장소 안 경로). 부르는 쪽이 있는지 알아 와서 has()로 넘긴다
const postImage = s => typeof s === 'string' && /^img\/(?:drive|ig|rec|web|fb|up)\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
export function recordNeeds(r) {
  const out = [];
  if (Array.isArray(r.post?.images)) for (const base of r.post.images.filter(postImage)) {
    out.push(`public/${base}-480.webp`, `public/${base}-960.webp`);
  }
  if (r.photos && typeof r.photos === 'string') out.push(`content/photos/${r.photos}.json`);
  if (typeof r.cover === 'string' && r.cover) out.push(`public/${r.cover}-480.webp`);
  return out;
}

// 파일 경로·커밋 제목을 만들거나 본문을 재귀로 검사하기 전에 확인한다.
const MAX_DEPTH = 63;
function tooDeep(value, depth) {
  if (!value || typeof value !== 'object') return false;
  if (depth > MAX_DEPTH) return true;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) if (tooDeep(value[i], depth + 1)) return true;
  } else {
    for (const key in value) if (Object.hasOwn(value, key) && tooDeep(value[key], depth + 1)) return true;
  }
  return false;
}
const RECORD_LIMITS = { id: 17, date: 10, title: TITLE_MAX * 2, press: 200, photos: 60 };
export function recordShapeProblems(r, depthChecked = false) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return ['기록은 JSON 객체여야 함'];
  const bad = [];
  for (const key in RECORD_LIMITS) {
    if (!(key in r)) continue;
    if (typeof r[key] !== 'string') bad.push(key + ': 글자(문자열)로 보내 주세요.');
    else if (r[key].length > RECORD_LIMITS[key]) bad.push(key + ': ' + (key === 'title' ? TITLE_MAX : RECORD_LIMITS[key]) + '자까지');
  }
  return bad.length || depthChecked ? bad : depthProblems(r);
}

const depthProblem = key => key.slice(0, 80) + `: 자료가 너무 여러 겹입니다. ${MAX_DEPTH}겹까지 받습니다.`;
export function depthProblems(r) {
  for (const key in r) if (tooDeep(r[key], 1)) {
    return [depthProblem(key)];
  }
  return [];
}

// r: 기록, ctx: { press: 기자 분류 이름 배열, has: 저장소 경로 → true/false }
export function recordProblems(r, { press = [], has = () => true, shapeChecked = false } = {}) {
  const bad = shapeChecked ? [] : recordShapeProblems(r);
  if (bad.length) return bad;
  if ((!r.hidden || 'area' in r) && !AREAS.includes(r.area)) bad.push('area는 ' + AREAS.join(', ') + ' 중 하나');
  if ('areas' in r && (!Array.isArray(r.areas) || !r.areas.every(a => AREAS.includes(a) && a !== r.area))) bad.push('areas는 area 말고 더 보일 분야 배열(' + AREAS.join(', ') + ')');
  if ('shot' in r && r.shot !== true) bad.push('shot은 차종관이 촬영한 기록에만 true');
  if ('outlet' in r && (typeof r.outlet !== 'string' || !r.outlet.trim())) bad.push('outlet은 원문이 실린 매체 이름 문자열');
  if ('merged_into' in r && (typeof r.merged_into !== 'string' || r.hidden !== true)) bad.push('merged_into는 합쳐진 기록 id이고 hidden: true와 함께 쓴다');
  if ('orgs' in r && (!Array.isArray(r.orgs) || !r.orgs.every(x => typeof x === 'string' && x.trim()))) bad.push('orgs는 단체명 문자열 배열');
  if ('group' in r && (typeof r.group !== 'string' || !GROUP_RE.test(r.group))) bad.push('group은 영문 소문자와 숫자를 하이픈으로 연결한 문자열');
  if ('group_main' in r && (r.group_main !== true || !r.group)) bad.push('group_main은 group이 있는 대표 기록에만 true');
  if (typeof r.id !== 'string' || !r.id) bad.push('id 없음');
  if (typeof r.date !== 'string' || !DATE_RE.test(r.date)) bad.push('date는 2026-11-16 또는 2026-11 형식');
  if (!KINDS.includes(r.kind)) bad.push('kind는 ' + KINDS.join(', ') + ' 중 하나');
  if (!r.title) bad.push('title 없음');
  else for (const p of lineProblems(r.title, TITLE_MAX)) bad.push('title: ' + p);
  const badKeys = badStrings(r, '', null);
  if (badKeys) for (const [k, pos] of badKeys) if (k !== 'title') bad.push(`${k}: NUL 같은 제어 문자나 글 방향을 바꾸는 숨은 문자가 있습니다${pos}. 해당 문장을 지우고 직접 입력하거나 "숨은 문자 지우기"를 눌러 주세요`);
  if ('url' in r && (typeof r.url !== 'string' || (r.url && !safeUrl(r.url)))) bad.push('url은 http(s)로 시작');
  if ('press' in r && (typeof r.press !== 'string' || (r.press && !press.includes(r.press)))) bad.push('press 분류가 press.json에 없음: ' + r.press);
  if ('photos' in r && (typeof r.photos !== 'string' || (r.photos && !has(`content/photos/${r.photos}.json`)))) bad.push('photos 현장이 없음: ' + r.photos);
  if ('hidden' in r && typeof r.hidden !== 'boolean') bad.push('hidden은 true 또는 false');
  if ('deleted_at' in r && (typeof r.deleted_at !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.deleted_at) || r.hidden !== true)) bad.push('deleted_at은 관리자 화면에서 삭제한 날(2026-12-28)이고 hidden: true와 함께 쓴다');
  if ('lead' in r && (typeof r.lead !== 'string' || (r.lead.length > 300 && [...r.lead].length > 300))) bad.push('lead는 300자 이하 문자열');
  if ('image' in r && (typeof r.image !== 'string' || !safeUrl(r.image) || !canParse(r.image))) bad.push('image는 http(s) 주소');
  if ('role' in r && !ROLES.includes(r.role)) bad.push('role은 ' + ROLES.join(', ') + ' 중 하나');
  if ('also_on' in r && typeof r.also_on !== 'string') bad.push('also_on은 문자열');
  if ('sub' in r && !WORK_SUBS.includes(r.sub)) bad.push('sub(외주용역 갈래)는 ' + WORK_SUBS.join(', ') + ' 중 하나');
  if ('post' in r && (!r.post || typeof r.post !== 'object' || Array.isArray(r.post) || !Array.isArray(r.post.body) || !r.post.body.every(x => typeof x === 'string') || ('result' in r.post && typeof r.post.result !== 'string') || ('sources' in r.post && (!Array.isArray(r.post.sources) || !r.post.sources.every(x => typeof x === 'string'))))) bad.push('post는 { body: [문단…], result?, sources? } 꼴');
  if (r.post?.images !== undefined && (!Array.isArray(r.post.images) || r.post.images.length > 12 ||
      !r.post.images.every(base => postImage(base) && [480, 960].every(w => has(`public/${base}-${w}.webp`))))) bad.push('post.images: 본문 사진은 표지와 같은 경로로 최대 열두 장까지 넣습니다');
  if ('links' in r && (!Array.isArray(r.links) || !r.links.every(l => l && typeof l === 'object' && !Array.isArray(l) && typeof l.label === 'string' && typeof l.url === 'string' && safeUrl(l.url)))) bad.push('links는 [{ label, url(http·https) }] 배열');
  if ('video' in r && (typeof r.video !== 'string' || !VIDEO_RE.test(r.video))) bad.push('video는 유튜브 영상 주소(https://www.youtube.com/watch?v=… 또는 https://youtu.be/…)');
  if ('cover' in r && (typeof r.cover !== 'string' || !has(`public/${r.cover}-480.webp`))) bad.push('cover는 public 안 사진 이름(뒤에 -480.webp·-960.webp가 있어야 함)');
  // tools/check.mjs가 더 보는 것
  if (typeof r.org !== 'string' || !r.org.trim()) bad.push('org(단체) 없음');
  return bad;
}

// 기록 파일 경로와 내용이 맞는지(파일 이름 = id, 연도 폴더 = 날짜의 연도)
export function recordPathProblems(path, r) {
  const k = pathKind(path);
  if (!k || k.type !== 'record') return ['기록 파일 경로가 아님: ' + path];
  const bad = [];
  if (r.id !== k.id) bad.push(`파일 이름이 id(${r.id})와 다름`);
  if (String(r.date || '').slice(0, 4) !== k.year) bad.push(`연도 폴더가 날짜(${r.date})와 다름`);
  return bad;
}

// 쪽 파일 검사: 고치기 전 꼴을 지키는지 본다. 칸을 지우거나 글자 칸을 목록으로 바꾸는 것처럼 화면을 깨뜨릴 수 있는 변경을 막는다.
// _로 시작하는 칸(작업 메모)은 바꾸지 못한다. 새로 들어간 그림 경로는 imagePaths로 돌려줘 부르는 쪽이 있는지 확인한다.
const IMG = /^(img|photos|og|assets)\/\S+\.(webp|jpe?g|png|svg|gif)$/i;
const kind = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
function collectPageStrings(v, set) {
  if (typeof v === 'string') set.add(v);
  else if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) collectPageStrings(v[i], set); }
  else if (v && typeof v === 'object') { for (const k in v) if (Object.hasOwn(v, k)) collectPageStrings(v[k], set); }
}
function collectPageNotes(v, set) {
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) collectPageNotes(v[i], set); }
  else if (v && typeof v === 'object') {
    for (const k in v) if (Object.hasOwn(v, k)) {
      if (k.charCodeAt(0) === 95) set.add(k + '\u0000' + JSON.stringify(v[k]));
      collectPageNotes(v[k], set);
    }
  }
}
const pageAt = (where, k) => (where ? where + '.' : '') + k;
export function pageProblems(before, after, shapeChecked = false) {
  if (kind(after) !== 'object') return { problems: ['쪽 파일은 JSON 객체여야 함'], imagePaths: [] };
  const bad = [], newImages = new Set();
  // 바뀐 글자·작업 메모가 나올 때만 before 전체를 훑는다(큰 쪽 파일 저장 CPU 절감, N3)
  let oldStrings = null, oldNotes = null;
  const hasOldStr = s => (oldStrings ??= (collectPageStrings(before, oldStrings = new Set()), oldStrings)).has(s);
  const hasOldNote = (k, v) => (oldNotes ??= (collectPageNotes(before, oldNotes = new Set()), oldNotes)).has(k + '\u0000' + JSON.stringify(v));
  let deep = false, topKey;
  const walk = (b, a, where, depth) => {
    if (deep) return;
    const kb = kind(b), ka = kind(a);
    // 비교가 건너뛰는 꼴 불일치·작업 메모만 따로 검사한다. 메모는 JSON.stringify보다 먼저 본다.
    if (!shapeChecked && (ka === 'object' || ka === 'array') &&
        (depth > MAX_DEPTH || (b != null && kb !== ka && tooDeep(a, depth)))) { deep = true; return; }
    if (b !== undefined && kb !== 'null' && kb !== ka) { bad.push(`${where || '맨 위'}: ${kb}였던 칸이 ${ka}로 바뀜`); return; }
    if (ka === 'string') {
      if (a === b) return;
      if (IMG.test(a) && !hasOldStr(a)) newImages.add(a);
      // 크기 갈래를 뺀 사진 이름(img/drive/…, img/up/…). 스토리·비전의 imgs는 두 꼴을 다 쓴다
      else if (postImage(a) && !hasOldStr(a)) newImages.add(a + '-960.webp');
      if (BAD_TEXT_CHAR.test(a) && !hasOldStr(a)) bad.push(`${where || '맨 위'}: NUL 같은 제어 문자나 글 방향을 바꾸는 숨은 문자가 있습니다${badCharPos(a, BAD_TEXT_CHAR)}. 해당 문장을 지우고 직접 입력하거나 "숨은 문자 지우기"를 눌러 주세요`);
      return;
    }
    if (ka === 'array') {
      const isArrB = Array.isArray(b);
      let sample;
      if (isArrB) for (let i = 0; i < b.length; i++) if (b[i] !== null) { sample = b[i]; break; }
      for (let i = 0; i < a.length; i++) {
        const x = a[i];
        // 항목을 더하거나 순서를 바꿔도 되므로 같은 자리의 옛 항목이 꼴이 다르면 첫 항목과 견준다
        const ref = isArrB && b[i] != null && kind(b[i]) === kind(x) ? b[i] : sample;
        walk(ref, x, `${where}[${i + 1}]`, depth + 1);
      }
      return;
    }
    if (ka === 'object') {
      const bo = kb === 'object' ? b : {};
      for (const k in a) {
        if (!Object.hasOwn(a, k)) continue;
        if (deep) return;
        if (depth === 0) topKey = k;
        const v = a[k];
        if (k.charCodeAt(0) === 95) {
          if (!shapeChecked && tooDeep(v, depth + 1)) { deep = true; return; }
          // 작업 메모 칸(_source 등)은 고치거나 새로 만들 수 없다. 항목을 옮기거나 지우는 것은 된다
          if ((!Object.hasOwn(bo, k) || v !== bo[k]) && !hasOldNote(k, v)) bad.push(`${pageAt(where, k)}: 작업 메모 칸은 바꿀 수 없음`);
          continue;
        }
        const links = x => x && typeof x.text === 'string' && x.text.trim() && typeof x.to === 'string';
        if (k === 'cat' && !['음악/영화', '사진/기록', '여행/일상', '사람/생각'].includes(v)) bad.push(`${where}.cat: 주제 이름을 확인하세요`);
        if (k === 'imgs' && (!Array.isArray(v) || !v.every(x => typeof x === 'string' && (postImage(x) || (IMG.test(x) && !/["'<>]|\.\./.test(x)))))) bad.push(`${where}.imgs: 사진 경로 목록이 필요합니다`);
        if (k === 'news' && (!Array.isArray(v) || !v.every(x => typeof x === 'string' && /^\d{4}-\d{2}(?:-\d{2})?-[a-f0-9]{6}$/.test(x)))) bad.push(`${where}.news: 기록 id 목록이 필요합니다`);
        if (k === 'portfolio' && where.startsWith('chapters[') && (!Array.isArray(v) || !v.every(x => links(x) && /^(?:photo|(?:npo|press):.+)$/.test(x.to)))) bad.push(`${where}.portfolio: 포트폴리오 연결을 확인하세요`);
        if (k === 'did_groups' && (!Array.isArray(v) || !v.every(g => g && typeof g.title === 'string' && Array.isArray(g.items) && g.items.every(x => typeof x === 'string')))) bad.push(`${where}.did_groups: [{ title, items: [글…] }] 꼴이어야 합니다`);
        if (k === 'vision' && where.startsWith('cards[') && (!links(v) || !/^career:[123]$/.test(v.to))) bad.push(`${where}.vision: 비전과 계획 연결을 확인하세요`);
        if (k === 'hidden' && typeof v !== 'boolean') bad.push(`${pageAt(where, k)}: hidden은 true 또는 false`);
        walk(bo[k], v, pageAt(where, k), depth + 1);
      }
    }
  };
  if (before && typeof before === 'object') for (const k in before) if (Object.hasOwn(before, k) && !(k in after)) bad.push(`${k}: 칸을 지울 수 없음`);
  walk(before, after, '', 0);
  if (deep) return { problems: [depthProblem(topKey)], imagePaths: [] };
  if (before?.once && before?.regular) bad.push(...siteProblems(after, 'content/giving.json', true));
  if (before?.hero && (!isObj(after.hero) || !/^(?:100|[1-9]?\d)% (?:100|[1-9]?\d)%$/.test(after.hero.focus) ||
      typeof after.hero.alt !== 'string' || !after.hero.alt.trim())) bad.push('표지 대체글과 초점(예: 60% 22%)을 확인하세요');
  return { problems: bad, imagePaths: [...newImages].map(v => 'public/' + v) };
}

// ---------- 소식 글 지우기 ----------
// 삭제: 파일은 두고 사이트에서만 내린다(hidden) + 삭제한 날(deleted_at). 되살리기는 두 칸을 뺀다. 전부터 숨겨 둔 기록에는 deleted_at이 없어 '삭제한 글'과 섞이지 않는다
export const markDeleted = (r, day) => ({ ...r, hidden: true, deleted_at: day });
export function markRestored(r) { const { hidden, deleted_at, ...rest } = r; return rest; }
// 기록 id를 가리키는 쪽 글. 완전히 지울 때 관련 소식(news)과 관련 기록(records) 목록에서 그 id를 뺀다. 바뀐 것이 없으면 null
export const LINK_PAGES = ['content/story.json', 'content/career.json', 'content/npo.json'];
export function dropRecordLinks(page, id) {
  let hit = false;
  const walk = v => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      if ((k === 'news' || k === 'records') && Array.isArray(x) && x.includes(id)) { hit = true; return [k, x.filter(y => y !== id)]; }
      return [k, k.startsWith('_') ? x : walk(x)];
    }));
  };
  const out = walk(page);
  return hit ? out : null;
}

// 저장할 때 쓰는 꼴(tools/lib.mjs writeJSON과 같다)
export const toFileText = o => JSON.stringify(o, null, 2) + '\n';

// ---------- 관리자 첫 화면 목록 ----------
// 기록 목록에는 찾기와 거르기에 쓰는 칸만 싣는다. 본문과 내부 칸은 기록을 열 때 따로 받는다
export const LIST_KEYS = ['id', 'date', 'title', 'kind', 'area', 'org', 'orgs', 'outlet', 'url', 'hidden', 'deleted_at', 'cover'];
export function listRow(r) {
  const o = {};
  for (const k of LIST_KEYS) if (r && k in r) o[k] = r[k];
  // 본문 사진(post.images): 다른 기록이 쓰는 그림을 표지 정리가 지우지 않게 목록에도 남긴다
  if (Array.isArray(r?.post?.images) && r.post.images.length) o.images = r.post.images;
  return o;
}

// ---------- 사이트 주인만 바로 고치는 파일 ----------
// 후원 계좌(support.json)와 연락처(profile.json)는 OWNER_EMAIL만 바로 저장한다. 다른 관리자가 고치면 편집 제안이 되고, 승인도 주인만 한다
export const OWNER_ONLY = new Set(['content/support.json', 'content/profile.json']);
// 그중에서도 차종관 님만 바꾸는 칸(A5). 다른 관리자·편집자가 이 칸을 바꿔 저장하거나 제안하면 서버가 403으로 막는다(같은 파일의 다른 칸은 제안할 수 있다).
// 목록 칸(orgs[].url)은 주소가 있는 항목의 이름과 주소를 한 묶음으로 견준다. 주소나 이름을 맞바꾸면 링크가 다른 단체로 이어지기 때문이다. 순서만 바꾸면 바뀐 것으로 보지 않는다
export const OWNER_FIELDS = {
  'content/support.json': ['account_label', 'account', 'parti', 'orgs[].url'],
  'content/profile.json': ['email', 'sns[].url'],
  'content/work.json': ['postcard.form']
};
// 사이트가 링크 글로 쓰는 칸(tools/build.mjs의 후원 단체와 SNS). labelOf()처럼 id·title을 먼저 보면 그 칸을 새로 넣어 바꾼 이름을 가릴 수 있어 이 칸만 본다
const ITEM_NAME = 'name';
const filled = v => v !== undefined && v !== null && v !== '';
// 견줄 값들. 목록 칸은 주소가 있는 항목마다 [이름, 주소]. 이름은 꼴을 바꾸지 않고 그대로 담아 배열·객체로 바꿔도 다른 값이 된다
function fieldValues(o, field) {
  const [head, rest] = field.split('[].');
  let v = o;
  for (const k of head.split('.')) v = v && typeof v === 'object' ? v[k] : undefined;
  if (rest === undefined) return filled(v) ? [v] : [];
  return Array.isArray(v) ? v.filter(x => x && typeof x === 'object' && filled(x[rest])).map(x => [x[ITEM_NAME] ?? '', x[rest]]) : [];
}
const valueSet = vals => vals.map(x => JSON.stringify(x)).sort().join('\n');
// 이 칸이 주인 칸인가. field는 OWNER_FIELDS와 같은 꼴(orgs[].name), item은 그 칸이 든 항목. 주소가 있는 항목은 이름 칸도 주인 칸이다
export function isOwnerField(path, field, item = null) {
  return (OWNER_FIELDS[path] || []).some(f => {
    const [head, rest] = f.split('[].');
    return f === field || (rest !== undefined && field === `${head}[].${ITEM_NAME}` && filled(item?.[rest]));
  });
}
export function ownerFieldChanges(path, before, after) {
  return (OWNER_FIELDS[path] || []).filter(f => valueSet(fieldValues(before, f)) !== valueSet(fieldValues(after, f)));
}

// ---------- 편집자에게 보이지 않는 칸 ----------
// 작업 메모(_…), 옛 칸(…_old), 확인 메모, 출처 메모, 민감 표시. 근거 목록(sources)에서는 웹 주소가 아닌 내부 출처(research/…, instagram:…, facebook:… 등)를 뺀다.
// 편집자가 저장하면 서버가 restoreHidden으로 지금 main의 값을 되살려 넣는다. 편집자는 이 칸을 만들거나 바꾸지 못한다
const EDITOR_HIDDEN = new Set(['note', 'needs_check', 'source', 'shot_source', 'cover_source', 'sensitive', 'new_v7', 'notion_title', 'archive', 'from', 'orig']);
export const hiddenKey = k => k.startsWith('_') || k.endsWith('_old') || EDITOR_HIDDEN.has(k);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const publicSource = s => typeof s !== 'string' || /^https?:\/\//i.test(s);
export function forEditor(v, key) {
  if (Array.isArray(v)) return (key === 'sources' ? v.filter(publicSource) : v).map(x => forEditor(x));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).filter(([k]) => !hiddenKey(k)).map(([k, x]) => [k, forEditor(x, k)]));
  return v;
}
const stripHidden = v => Array.isArray(v) ? v.map(stripHidden) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !hiddenKey(k)).map(([k, x]) => [k, stripHidden(x)])) : v;
const labelOf = x => isObj(x) ? (x.id ?? x.key ?? x.title ?? x.name ?? x.org ?? x.field ?? null) : null;
// cur: 지금 main의 값, next: 편집자가 보낸 값. 편집자가 볼 수 없던 칸은 cur에서 가져오고, 편집자가 넣은 숨은 칸은 버린다.
// 목록 항목은 내용이 같거나 이름(id·key·title·name·org·field)이 같은 옛 항목과 짝짓고, 개수가 그대로면 같은 자리끼리 짝짓는다.
// 짝을 못 찾은 항목(새로 더한 항목, 크게 고친 항목)은 숨은 칸 없이 들어간다
export function restoreHidden(cur, next, key) {
  if (key === 'sources' && Array.isArray(cur) && Array.isArray(next)) {
    const seen = new Set(next.map(x => JSON.stringify(x))), had = new Set(cur.map(x => JSON.stringify(x)));
    return [...cur.filter(s => !publicSource(s) || seen.has(JSON.stringify(s))), ...next.filter(s => !had.has(JSON.stringify(s)))];
  }
  if (Array.isArray(cur) && Array.isArray(next)) {
    const sig = x => JSON.stringify(forEditor(x));
    const curSig = cur.map(sig), used = new Set();
    const free = j => j >= 0 && !used.has(j);
    return next.map((x, i) => {
      const s = sig(x);
      let j = curSig.findIndex((c, k) => !used.has(k) && c === s);
      const l = labelOf(x);
      if (j < 0 && l != null) j = cur.findIndex((c, k) => !used.has(k) && labelOf(c) === l);
      if (j < 0 && cur.length === next.length && free(i)) j = i;
      if (j < 0) return stripHidden(x);
      used.add(j);
      return restoreHidden(cur[j], x);
    });
  }
  if (isObj(cur) && isObj(next)) {
    const out = {};
    for (const k of Object.keys(cur)) {
      if (hiddenKey(k)) out[k] = cur[k];
      else if (k in next) out[k] = restoreHidden(cur[k], next[k], k);
    }
    for (const k of Object.keys(next)) if (!(k in cur) && !hiddenKey(k)) out[k] = stripHidden(next[k]);
    return out;
  }
  return stripHidden(next);
}

// ---------- 사진 올리기 ----------
// 관리자 화면이 고른 사진을 브라우저에서 줄여 보낸다(서버에서는 줄이지 않는다). 지금 사이트 형식을 그대로 따른다.
//  cover(표지 한 장): webp 긴 변 1600px·1MB 이하(보관용), 가로 960px, 가로 480px → public/img/rec/<기록 id>-<번호>(.webp|-960.webp|-480.webp),
//                     기록의 cover = img/rec/<기록 id>-<번호>
//  photo(사진 현장의 한 장): JPEG 긴 변 2048px·1MB 이하(가장 큰 jpg 사본, 새 isolate CPU 10ms 한도에 맞춤), webp 가로 480·960·1440px
//                     → public/photos/<현장 키>/<사진 id>(.jpg|-480.webp|-960.webp|-1440.webp), content/photos/<현장 키>.json의 images
//  (tools/photos.mjs와 tools/check.mjs는 기존 파일 호환으로 2MB까지 허용, 관리자 올리기는 1MB 이하로 줄여 보낸다)
export const UPLOAD_MAX_SOURCE = 25 * 1024 * 1024; // 고른 사진 한 장(줄이기 전, 25MB까지)
export const UPLOAD_MAX_PIXELS = 50_000_000;       // 고른 사진 화소 수 한도(5,000만 화소 = 50MP 이하)
export const UPLOAD = {
  hero: {
    full: { suffix: '.webp', type: 'webp', max: 2000, side: 'width', bytes: 1_000_000 },
    mobile: { suffix: '-m.webp', type: 'webp', max: 1000, side: 'width', bytes: 600_000 }
  },
  cover: {
    full: { suffix: '.webp', type: 'webp', max: 1600, side: 'long', bytes: 1_000_000 },
    w960: { suffix: '-960.webp', type: 'webp', max: 960, side: 'width', bytes: 600_000 },
    w480: { suffix: '-480.webp', type: 'webp', max: 480, side: 'width', bytes: 250_000 }
  },
  photo: {
    jpg: { suffix: '.jpg', type: 'jpeg', max: 2048, side: 'long', bytes: 1_000_000 },
    w480: { suffix: '-480.webp', type: 'webp', max: 480, side: 'width', bytes: 250_000 },
    w960: { suffix: '-960.webp', type: 'webp', max: 960, side: 'width', bytes: 600_000 },
    w1440: { suffix: '-1440.webp', type: 'webp', max: 1440, side: 'width', bytes: 1_000_000 }
  }
};
export const CAPTION_MAX = 300;
// 관리자 화면에서 쪽 글(스토리·비전·사랑과 평화·공익활동)과 게시글 본문에 올린 사진. 표지(cover)와 같은 세 갈래로 줄여
//   public/img/up/<날짜 8자>-<임의 12자>(.webp|-960.webp|-480.webp)에 둔다. 이름은 화면이 정하고, 저장할 때 표(ticket)와 함께 보낸다.
//   쪽 글에는 'img/up/<이름>.webp', 본문 사진(post.images)과 표지에는 갈래를 뺀 'img/up/<이름>'으로 적는다. 올린 파일에서만 쓴다(다른 파일이 가리키지 못한다)
export const PIC_NAME = /^img\/up\/\d{8}-[0-9a-f]{12}$/;
export const PICS_MAX = 20; // 저장 한 번에 새로 올리는 쪽·본문 사진 수
export const POST_IMAGES_MAX = 12;
export const picPaths = name => Object.fromEntries(Object.entries(UPLOAD.cover).map(([k, u]) => [k, `public/${name}${u.suffix}`]));
export const picNames = text => new Set(String(text).match(/img\/up\/\d{8}-[0-9a-f]{12}(?![0-9a-f])/g) || []);
// 표지와 같은 사진이 본문에 있으면 본문 사진을 표지로 쓰라고 적은 표(content/cover-from-post.json)의 이 줄이 이제 맞지 않는가.
// 표지를 새로 골랐거나 그 본문 사진을 뺐으면 지워야 고른 표지가 나오고 뺀 사진이 남지 않는다
export function coverMapStale(mapped, before, after) {
  if (!mapped) return false;
  const images = Array.isArray(after?.post?.images) ? after.post.images : [];
  return (after?.cover || '') !== (before?.cover || '') || !images.includes(mapped) || (after?.cover !== mapped && images.includes(after?.cover));
}
// 사진 포트폴리오 고르기(content/photos/*.json)
export const categoryProblems = c => typeof c === 'string' && c.trim() ? lineProblems(c, 30) : ['분류 이름이 없습니다'];
export const PHOTO_SITES_MAX = 200; // 저장 한 번에 고치는 현장 수
export const newSiteKey = /^pf-\d{8}-[0-9a-f]{8}$/;

export const SITE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const recordSiteKey = id => `rec-${id}`;
const COVER_PATH = /^public\/img\/rec\/(\d{4}-\d{2}(?:-\d{2})?-[0-9a-f]{6})-([1-9]\d?)(\.webp|-480\.webp|-960\.webp)$/;
const COVER_BASE = /^img\/(?:rec|ig|web|fb|drive)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COVER_ASSET = /^public\/(img\/(?:rec|ig|web|fb|drive)\/[a-z0-9]+(?:-[a-z0-9]+)*?)(-480\.webp|-960\.webp|-1440\.webp|\.webp)$/;
const PIC_PATH = /^public\/(img\/up\/\d{8}-[0-9a-f]{12})(\.webp|-480\.webp|-960\.webp)$/;
const PHOTO_PATH = /^public\/photos\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(\d{2,3})(\.jpg|-480\.webp|-960\.webp|-1440\.webp)$/;
const SITE_PATH = /^content\/photos\/([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;
// 올린 그림이 들어갈 수 있는 경로인지. 정해진 꼴만 받으므로 ../ 같은 경로 조작은 여기서 걸린다
export function uploadPathKind(p) {
  if (typeof p !== 'string' || p.length > 120) return null;
  let m = p.match(COVER_PATH);
  if (m) return { type: 'cover', id: m[1], n: Number(m[2]), suffix: m[3] };
  m = p.match(PIC_PATH);
  if (m) return { type: 'pic', name: m[1], suffix: m[2] };
  m = p.match(PHOTO_PATH);
  if (m) return { type: 'photo', key: m[1], id: m[2], suffix: m[3] };
  return null;
}
// 번호 없는 옛 표지(img/rec/<id>, img/ig/…, img/web/…, img/fb/…)까지 포함한 표지 그림 경로(지울 때만 쓴다, Codex 중간 1)
export const isCoverBase = v => typeof v === 'string' && v.length <= 100 && COVER_BASE.test(v);
export function coverAssetKind(p) {
  if (typeof p !== 'string' || p.length > 120) return null;
  const m = p.match(COVER_ASSET);
  return m ? { type: 'cover-asset', base: m[1], suffix: m[2] } : null;
}
export const coverAllPaths = name => ['.webp', '-480.webp', '-960.webp', '-1440.webp'].map(s => `public/${name}${s}`);
export function sitePathKind(p) {
  if (typeof p !== 'string' || p.length > 120) return null;
  const m = p.match(SITE_PATH);
  return m ? { type: 'site', key: m[1] } : null;
}
export const coverName = (id, n) => `img/rec/${id}-${n}`;
export const coverPaths = name => Object.fromEntries(Object.entries(UPLOAD.cover).map(([k, u]) => [k, `public/${name}${u.suffix}`]));
export const photoPaths = (key, id) => Object.fromEntries(Object.entries(UPLOAD.photo).map(([k, u]) => [k, `public/photos/${key}/${id}${u.suffix}`]));

// 그림 머리에서 가로세로를 읽는다. webp는 앞 30바이트, JPEG은 SOF 표지까지(앞 몇 KB). 모르는 꼴이면 null
export function imageSize(b, type) {
  if (!b || b.length < 30) return null;
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (type === 'webp') {
    if (s(0, 4) !== 'RIFF' || s(8, 4) !== 'WEBP') return null;
    const t = s(12, 4), u24 = i => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
    if (t === 'VP8X') return { width: 1 + u24(24), height: 1 + u24(27) };
    if (t === 'VP8 ') return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
    if (t === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 }; }
    return null;
  }
  if (type === 'jpeg') {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      if (m === 0xda) return null;
      i += 2 + len;
    }
    return null;
  }
  return null;
}
const b64Bytes = b64 => b64.length / 4 * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
const b64Head = (b64, n) => Uint8Array.from(atob(b64.slice(0, Math.ceil(n / 3) * 4)), c => c.charCodeAt(0));
// 보낸 사진 한 벌(base64 여러 장)을 검사한다. 돌려주는 값: { problems, size: { width, height }, bytes }
export function uploadProblems(kind, files) {
  const spec = UPLOAD[kind];
  if (!spec) return { problems: ['사진 종류는 hero, cover 또는 photo입니다'] };
  if (!isObj(files)) return { problems: ['보낸 사진이 없습니다'] };
  const bad = [];
  let size = null, bytes = 0;
  for (const [k, u] of Object.entries(spec)) {
    const b64 = files[k];
    if (typeof b64 !== 'string' || !b64 || b64.length % 4 || /[^A-Za-z0-9+/=]/.test(b64.slice(0, 64))) { bad.push(`${k}: base64 글자가 아닙니다`); continue; }
    const n = b64Bytes(b64);
    if (n > u.bytes) { bad.push(`${k}: ${Math.round(u.bytes / 1000)}KB를 넘습니다`); continue; }
    let head;
    try { head = b64Head(b64, u.type === 'jpeg' ? Math.min(n, 65536) : 30); } catch { bad.push(`${k}: base64를 읽지 못했습니다`); continue; }
    const d = imageSize(head, u.type);
    if (!d || !d.width || !d.height) { bad.push(`${k}: ${u.type === 'jpeg' ? 'JPEG' : 'webp'} 그림이 아닙니다`); continue; }
    const side = u.side === 'long' ? Math.max(d.width, d.height) : d.width;
    if (side > u.max) bad.push(`${k}: ${u.side === 'long' ? '긴 변' : '가로'}이 ${u.max}px을 넘습니다(${d.width}×${d.height})`);
    if (u.side === 'long' || k === 'full') { size = d; bytes = n; }
  }
  return { problems: bad, size, bytes };
}
// 사진 현장 파일의 꼴(서버가 만든 뒤, 승인 전에 한 번 더 본다)
export function siteProblems(s, key, shapeChecked = false) {
  if (!shapeChecked) {
    const problems = depthProblems(s);
    if (problems.length) return problems;
  }
  if (key === 'content/giving.json') {
    const text = x => typeof x === 'string' && x.trim();
    const bad = [];
    if (!Array.isArray(s?.once) || !s.once.every(o => text(o?.org) && text(o.amount) && text(o.how) && /^\d{4}(?:\.\d{2}\.\d{2}|~\d{4})$/.test(o.date)))
      bad.push('일시후원 날짜·받은 곳·금액·방법을 확인하세요');
    for (const group of ['regular', 'etc']) {
      if (!Array.isArray(s?.[group]) || !s[group].every(o => text(o?.org) && Array.isArray(o.terms) && o.terms.length &&
          o.terms.every(t => text(t?.amount) && typeof t.period === 'string' && (group === 'etc' || text(t.period)))))
        bad.push((group === 'regular' ? '정기후원' : '기타') + ' 받은 곳·금액·기간을 확인하세요');
    }
    return bad;
  }
  if (!isObj(s)) return ['사진 현장 파일은 JSON 객체여야 함'];
  const bad = [];
  if (s.key !== key) bad.push(`key(${s.key})가 파일 이름(${key})과 다름`);
  if (typeof s.title !== 'string' || !s.title.trim()) bad.push('title 없음');
  else for (const p of lineProblems(s.title, TITLE_MAX)) bad.push('title: ' + p);
  for (const k of ['category', 'date', 'meta', 'caption']) {
    if (typeof s[k] === 'string' && BAD_TEXT_CHAR.test(s[k])) {
      bad.push(`${k}: NUL 같은 제어 문자나 글 방향을 바꾸는 숨은 문자가 있습니다${badCharPos(s[k], BAD_TEXT_CHAR)}. 해당 문장을 지우고 직접 입력하거나 "숨은 문자 지우기"를 눌러 주세요`);
    }
  }
  if (!Array.isArray(s.images)) return [...bad, 'images 목록 없음'];
  const ids = new Set();
  for (let idx = 0; idx < s.images.length; idx++) {
    const im = s.images[idx];
    if (!isObj(im) || typeof im.id !== 'string' || !/^\d{2,3}$/.test(im.id)) { bad.push('사진 id는 두세 자리 숫자'); continue; }
    if (ids.has(im.id)) bad.push('사진 id가 겹침: ' + im.id);
    ids.add(im.id);
    if ('caption' in im) {
      if (typeof im.caption !== 'string' || [...im.caption].length > CAPTION_MAX) {
        bad.push(`사진 ${im.id}: caption은 ${CAPTION_MAX}자 이하 글`);
      } else {
        if (CTRL_ANY.test(im.caption)) bad.push(`${idx + 1}번째 사진 캡션: 줄바꿈·탭 같은 제어 문자는 넣을 수 없습니다${badCharPos(im.caption, CTRL_ANY)}. "숨은 문자 지우기"를 눌러 주세요`);
        if (CAPTION_HIDDEN.test(im.caption)) bad.push(`${idx + 1}번째 사진 캡션: 글 방향을 바꾸거나 보이지 않는 숨은 문자가 있습니다${badCharPos(im.caption, CAPTION_HIDDEN)}. 해당 문장을 지우고 직접 입력하거나 "숨은 문자 지우기"를 눌러 주세요`);
      }
    }
  }
  if (s.order != null && !(Number.isInteger(s.order) && s.order >= 0 && s.order <= 9999)) bad.push('order는 0~9999 정수');
  if ('portfolio' in s && typeof s.portfolio !== 'boolean') bad.push('portfolio는 true 또는 false');
  // 다음에 줄 사진 번호(M5). 뺀 사진의 번호를 다시 쓰지 않으려고 둔다(같은 주소의 옛 그림이 캐시에 남아 있을 수 있다)
  if ('next_id' in s && (!Number.isInteger(s.next_id) || s.next_id <= Math.max(0, ...[...ids].map(Number)) || s.next_id > 999)) bad.push('next_id는 지금 사진 번호보다 큰 정수(999까지)');
  if ('hidden' in s && typeof s.hidden !== 'boolean') bad.push('hidden은 true 또는 false');
  return bad;
}
