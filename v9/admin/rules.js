// 기록과 쪽 파일을 검사하는 규칙. 관리자 페이지 서버(functions/)와 도구(tools/)가 함께 쓰도록 바깥 모듈 없이 쓴다.
// 기록 규칙은 tools/lib.mjs의 validateRecord, tools/check.mjs의 기록 검사와 같다. 한쪽을 바꾸면 다른 쪽도 맞춘다.

export const AREAS = ['노동', '외주용역', '공익활동', '문화생활', '학업 및 연구', '수상 및 수주', '기타'];
export const KINDS = ['기사', '활동 소식', '출강·외주', '발제·저술', '사진', '언론보도'];
export const WORK_SUBS = ['촬영', '강의 및 강연', '행사 참여', '기고', '기타'];
export const ROLES = ['단독', '공동', '사진', '인턴', '등장'];

// 관리자 페이지에서 고칠 수 있는 쪽 파일(content/<이름>.json)과 화면 이름
export const PAGE_FILES = {
  story: '스토리',
  now: '지금 하는 일',
  npo: '공익활동 단체 카드',
  orgs: '단체와 이력',
  career: '커리어 플랜',
  love: '사랑과 평화',
  support: '후원하기',
  work: '외주의뢰',
  profile: '프로필과 연락하기',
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

export const safeUrl = u => (/^https?:\/\//i.test(u || '') ? u : '');
const canParse = u => { try { new URL(u); return true; } catch { return false; } };

// 기록 검사에 필요한 바깥 파일(저장소 안 경로). 부르는 쪽이 있는지 알아 와서 has()로 넘긴다
export function recordNeeds(r) {
  const out = [];
  if (r.photos && typeof r.photos === 'string') out.push(`content/photos/${r.photos}.json`);
  if (typeof r.cover === 'string' && r.cover) out.push(`public/${r.cover}-480.webp`);
  return out;
}

// r: 기록, ctx: { press: 기자 분류 이름 배열, has: 저장소 경로 → true/false }
export function recordProblems(r, { press = [], has = () => true } = {}) {
  const bad = [];
  if (!r || typeof r !== 'object' || Array.isArray(r)) return ['기록은 JSON 객체여야 함'];
  if ((!r.hidden || 'area' in r) && !AREAS.includes(r.area)) bad.push('area는 ' + AREAS.join(', ') + ' 중 하나');
  if ('areas' in r && (!Array.isArray(r.areas) || !r.areas.every(a => AREAS.includes(a) && a !== r.area))) bad.push('areas는 area 말고 더 보일 분야 배열(' + AREAS.join(', ') + ')');
  if ('shot' in r && r.shot !== true) bad.push('shot은 차종관이 촬영한 기록에만 true');
  if ('outlet' in r && (typeof r.outlet !== 'string' || !r.outlet.trim())) bad.push('outlet은 원문이 실린 매체 이름 문자열');
  if ('merged_into' in r && (typeof r.merged_into !== 'string' || r.hidden !== true)) bad.push('merged_into는 합쳐진 기록 id이고 hidden: true와 함께 쓴다');
  if ('orgs' in r && (!Array.isArray(r.orgs) || !r.orgs.every(x => typeof x === 'string' && x.trim()))) bad.push('orgs는 단체명 문자열 배열');
  if ('group' in r && (typeof r.group !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.group))) bad.push('group은 영문 소문자와 숫자를 하이픈으로 연결한 문자열');
  if ('group_main' in r && (r.group_main !== true || !r.group)) bad.push('group_main은 group이 있는 대표 기록에만 true');
  if (!r.id) bad.push('id 없음');
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(r.date || '')) bad.push('date는 2026-11-16 또는 2026-11 형식');
  if (!KINDS.includes(r.kind)) bad.push('kind는 ' + KINDS.join(', ') + ' 중 하나');
  if (!r.title) bad.push('title 없음');
  if (r.url && !safeUrl(r.url)) bad.push('url은 http(s)로 시작');
  if (r.press && !press.includes(r.press)) bad.push('press 분류가 press.json에 없음: ' + r.press);
  if (r.photos && !has(`content/photos/${r.photos}.json`)) bad.push('photos 현장이 없음: ' + r.photos);
  if ('hidden' in r && typeof r.hidden !== 'boolean') bad.push('hidden은 true 또는 false');
  if ('lead' in r && (typeof r.lead !== 'string' || [...r.lead].length > 300)) bad.push('lead는 300자 이하 문자열');
  if ('image' in r && (typeof r.image !== 'string' || !safeUrl(r.image) || !canParse(r.image))) bad.push('image는 http(s) 주소');
  if ('role' in r && !ROLES.includes(r.role)) bad.push('role은 ' + ROLES.join(', ') + ' 중 하나');
  if ('also_on' in r && typeof r.also_on !== 'string') bad.push('also_on은 문자열');
  if ('sub' in r && !WORK_SUBS.includes(r.sub)) bad.push('sub(외주용역 갈래)는 ' + WORK_SUBS.join(', ') + ' 중 하나');
  if ('post' in r && (!r.post || typeof r.post !== 'object' || !Array.isArray(r.post.body) || !r.post.body.every(x => typeof x === 'string'))) bad.push('post는 { body: [문단…], result?, sources? } 꼴');
  if ('links' in r && (!Array.isArray(r.links) || !r.links.every(l => l && typeof l.label === 'string' && safeUrl(l.url)))) bad.push('links는 [{ label, url(http·https) }] 배열');
  if ('video' in r && !/^https:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}/.test(r.video || '')) bad.push('video는 유튜브 영상 주소(https://www.youtube.com/watch?v=… 또는 https://youtu.be/…)');
  if ('cover' in r && (typeof r.cover !== 'string' || !has(`public/${r.cover}-480.webp`))) bad.push('cover는 public 안 사진 이름(뒤에 -480.webp·-960.webp가 있어야 함)');
  // tools/check.mjs가 더 보는 것
  if (!r.org) bad.push('org(단체) 없음');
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
export function pageProblems(before, after) {
  if (kind(after) !== 'object') return { problems: ['쪽 파일은 JSON 객체여야 함'], imagePaths: [] };
  const bad = [], oldStrings = new Set(), oldNotes = new Set(), newImages = new Set();
  const collect = v => {
    if (typeof v === 'string') oldStrings.add(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k.startsWith('_')) oldNotes.add(k + '\u0000' + JSON.stringify(x)); collect(x); }
  };
  collect(before);
  const at = (where, k) => (where ? where + '.' : '') + k;
  const walk = (b, a, where) => {
    const kb = kind(b), ka = kind(a);
    if (b !== undefined && kb !== 'null' && kb !== ka) { bad.push(`${where || '맨 위'}: ${kb}였던 칸이 ${ka}로 바뀜`); return; }
    if (ka === 'string') { if (IMG.test(a) && !oldStrings.has(a)) newImages.add(a); return; }
    if (ka === 'array') {
      const sample = Array.isArray(b) ? b.find(x => x !== null) : undefined;
      a.forEach((x, i) => {
        // 항목을 더하거나 순서를 바꿔도 되므로 같은 자리의 옛 항목이 꼴이 다르면 첫 항목과 견준다
        const ref = Array.isArray(b) && b[i] != null && kind(b[i]) === kind(x) ? b[i] : sample;
        walk(ref, x, `${where}[${i + 1}]`);
      });
      return;
    }
    if (ka === 'object') {
      const bo = kb === 'object' ? b : {};
      for (const [k, v] of Object.entries(a)) {
        if (k.startsWith('_')) {
          // 작업 메모 칸(_source 등)은 고치거나 새로 만들 수 없다. 항목을 옮기거나 지우는 것은 된다
          if (!oldNotes.has(k + '\u0000' + JSON.stringify(v))) bad.push(`${at(where, k)}: 작업 메모 칸은 바꿀 수 없음`);
          continue;
        }
        if (k === 'hidden' && typeof v !== 'boolean') bad.push(`${at(where, k)}: hidden은 true 또는 false`);
        walk(bo[k], v, at(where, k));
      }
    }
  };
  for (const k of Object.keys(before || {})) if (!(k in after)) bad.push(`${k}: 칸을 지울 수 없음`);
  walk(before, after, '');
  return { problems: bad, imagePaths: [...newImages].map(v => 'public/' + v) };
}

// 저장할 때 쓰는 꼴(tools/lib.mjs writeJSON과 같다)
export const toFileText = o => JSON.stringify(o, null, 2) + '\n';

// ---------- 관리자 첫 화면 목록 ----------
// 기록 목록에는 찾기와 거르기에 쓰는 칸만 싣는다. 본문과 내부 칸은 기록을 열 때 따로 받는다
export const LIST_KEYS = ['id', 'date', 'title', 'kind', 'area', 'org', 'orgs', 'outlet', 'hidden'];
export function listRow(r) {
  const o = {};
  for (const k of LIST_KEYS) if (r && k in r) o[k] = r[k];
  return o;
}

// ---------- 사이트 주인만 바로 고치는 파일 ----------
// 후원 계좌(support.json)와 연락처(profile.json)는 OWNER_EMAIL만 바로 저장한다. 다른 관리자가 고치면 편집 제안이 되고, 승인도 주인만 한다
export const OWNER_ONLY = new Set(['content/support.json', 'content/profile.json']);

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
//  cover(표지 한 장): webp 긴 변 1600px(보관용), 가로 960px, 가로 480px → public/img/rec/<기록 id>-<번호>(.webp|-960.webp|-480.webp),
//                     기록의 cover = img/rec/<기록 id>-<번호>
//  photo(사진 현장의 한 장): JPEG 긴 변 2048px·2MB 이하(내려받기용 원본), webp 가로 480·960·1440px
//                     → public/photos/<현장 키>/<사진 id>(.jpg|-480.webp|-960.webp|-1440.webp), content/photos/<현장 키>.json의 images
//  (tools/photos.mjs와 tools/check.mjs의 사진 현장 규칙: 원본 JPEG 2MB·긴 변 2048px, 화면용 webp 480·960·1440)
export const UPLOAD_MAX_SOURCE = 5 * 1024 * 1024; // 고른 사진 한 장(줄이기 전)
export const UPLOAD = {
  cover: {
    full: { suffix: '.webp', type: 'webp', max: 1600, side: 'long', bytes: 1_200_000 },
    w960: { suffix: '-960.webp', type: 'webp', max: 960, side: 'width', bytes: 600_000 },
    w480: { suffix: '-480.webp', type: 'webp', max: 480, side: 'width', bytes: 250_000 }
  },
  photo: {
    jpg: { suffix: '.jpg', type: 'jpeg', max: 2048, side: 'long', bytes: 2 * 1024 * 1024 },
    w480: { suffix: '-480.webp', type: 'webp', max: 480, side: 'width', bytes: 250_000 },
    w960: { suffix: '-960.webp', type: 'webp', max: 960, side: 'width', bytes: 600_000 },
    w1440: { suffix: '-1440.webp', type: 'webp', max: 1440, side: 'width', bytes: 1_000_000 }
  }
};
export const CAPTION_MAX = 300;
export const SITE_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const recordSiteKey = id => `rec-${id}`;
const COVER_PATH = /^public\/img\/rec\/(\d{4}-\d{2}(?:-\d{2})?-[0-9a-f]{6})-([1-9]\d?)(\.webp|-480\.webp|-960\.webp)$/;
const PHOTO_PATH = /^public\/photos\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(\d{2,3})(\.jpg|-480\.webp|-960\.webp|-1440\.webp)$/;
const SITE_PATH = /^content\/photos\/([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/;
// 올린 그림이 들어갈 수 있는 경로인지. 정해진 꼴만 받으므로 ../ 같은 경로 조작은 여기서 걸린다
export function uploadPathKind(p) {
  if (typeof p !== 'string' || p.length > 120) return null;
  let m = p.match(COVER_PATH);
  if (m) return { type: 'cover', id: m[1], n: Number(m[2]), suffix: m[3] };
  m = p.match(PHOTO_PATH);
  if (m) return { type: 'photo', key: m[1], id: m[2], suffix: m[3] };
  return null;
}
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
  if (!spec) return { problems: ['사진 종류는 cover 또는 photo입니다'] };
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
    if (u.side === 'long') { size = d; bytes = n; }
  }
  return { problems: bad, size, bytes };
}
// 사진 현장 파일의 꼴(서버가 만든 뒤, 승인 전에 한 번 더 본다)
export function siteProblems(s, key) {
  if (!isObj(s)) return ['사진 현장 파일은 JSON 객체여야 함'];
  const bad = [];
  if (s.key !== key) bad.push(`key(${s.key})가 파일 이름(${key})과 다름`);
  if (typeof s.title !== 'string' || !s.title.trim()) bad.push('title 없음');
  if (!Array.isArray(s.images)) return [...bad, 'images 목록 없음'];
  const ids = new Set();
  for (const im of s.images) {
    if (!isObj(im) || !/^\d{2,3}$/.test(String(im.id))) { bad.push('사진 id는 두세 자리 숫자'); continue; }
    if (ids.has(im.id)) bad.push('사진 id가 겹침: ' + im.id);
    ids.add(im.id);
    if ('caption' in im && (typeof im.caption !== 'string' || [...im.caption].length > CAPTION_MAX)) bad.push(`사진 ${im.id}: caption은 ${CAPTION_MAX}자 이하 글`);
  }
  if ('portfolio' in s && typeof s.portfolio !== 'boolean') bad.push('portfolio는 true 또는 false');
  if ('hidden' in s && typeof s.hidden !== 'boolean') bad.push('hidden은 true 또는 false');
  return bad;
}
