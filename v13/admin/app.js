// 차종관 홈페이지 관리자 화면. 바깥 라이브러리 없이 쓴다. 자료는 textContent로만 넣는다(innerHTML 쓰지 않음).
// 실제 사이트(data-mode="live"): /admin/api/*에 묻고 저장한다. 로그인과 권한은 서버(functions/admin)가 본다.
// 시안 데모(data-mode="demo"): data/demo.json(공개된 내용만)을 읽고, 고친 것은 이 브라우저(글은 localStorage, 사진은 IndexedDB)에만 둔다.
// '고친 내용 한 파일로 내려받기'로 글과 사진을 한 파일에 담고, tools/apply-export.mjs가 원본에 넣는다.
import {
  AREAS, KINDS, WORK_SUBS, ROLES, PAGE_FILES, CAPTION_MAX, OWNER_FIELDS, isOwnerField, UPLOAD, SITE_KEY,
  pathKind, recordPath, recordId, recordProblems, depthProblems, recordPathProblems, pageProblems, siteProblems, uploadProblems, personProblems, normEmail,
  markDeleted, markRestored, dropRecordLinks, LINK_PAGES, PICS_MAX, POST_IMAGES_MAX, picNames, categoryProblems, newSiteKey, safeUrl, listRow, normUrl, recordSiteKey, stripBadLine, stripBadText, stripBadCaption, rawBodyBadPos, rawLinesBadPos
} from './rules.js';
import {
  DRAFT_PREFIX, LOGOUT_KEY, CLEARED_GEN_KEY, LEGACY_CLEARED_KEY, DISCARDED_KEY,
  stripOwner as stripOwnerOf, fillOwner as fillOwnerOf, followOwner, ownerGaps, ownerLoss, recordToSaveData, textsFromRecord, orphanPost,
  carryDiff, carryState, nameDrafts, createDraftStore, createDraftSession
} from './drafts.js';
import { openPhoto, makeSet, sameFile } from './photo.js';
import { joinExport, truncatedPaths } from './exportjoin.js';
import { initPics, clearPics, putPic, getPic, putFiles, getFile, putBase, getBase, picUrl, findUrl, blobOf, b64Of } from './picstore.js';

const DEMO = document.documentElement.dataset.mode === 'demo';
const CHANNELS = { instagram: '인스타그램', facebook: '페이스북', x: 'X', linkedin: '링크드인', threads: '스레드' };
const main = document.getElementById('main');
// view: 화면을 열 때마다 하나씩 느는 번호, form: 같은 화면 안 제자리 다시 그리기 표지(Codex 높음 1·후속 10 N31)
const S = { uploaders: [], me: null, data: null, dirty: false, busy: 0, busyAction: '', uploading: false, hash: '', view: 0, form: null, banner: null, flash: null, session: null, handoff: null, filter: { q: '', year: '', kind: '', show: '', n: 40 }, snsQ: '', edits: 0, closeReview: null };
// 공개 쪽의 '이 쪽 고치기' 링크를 켜는 표시(public/assets/site.js가 읽는다). 로그인에 성공하면 남기고 로그아웃하면 지운다
const ADMIN_MARK = 'chajonggwan-admin-on-v10';
const setAdminMark = on => { try { on ? localStorage.setItem(ADMIN_MARK, '1') : localStorage.removeItem(ADMIN_MARK); } catch { /* 저장소를 못 쓰면 링크만 없다 */ } };
const MISPLACED_TITLE = '자리가 잘못된 기록 파일이 있습니다. 기록 파일은 content/records/<연도>/ 바로 아래에 두어야 합니다. 이 파일을 옮기거나 지워 주세요. 그동안 옛 표지 정리를 멈춥니다.';
const UNCHECKED_DIR_SUFFIX = ' (기록 파일이 있는지 다 보지 못한 폴더)';
const UNCHECKED_DIRS_TITLE = '아래 폴더에 기록 파일이 있는지 확인해 주세요. 기록 파일은 content/records/<연도>/ 바로 아래에 두어야 합니다. 확인이 끝날 때까지 옛 표지 정리를 멈춥니다.';
const misplacedTitle = list => Array.isArray(list) && list.length > 0 && list.every(p => String(p).endsWith(UNCHECKED_DIR_SUFFIX)) ? UNCHECKED_DIRS_TITLE : MISPLACED_TITLE;

// ---------- 작은 도구 ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'value') value = v;
    else if (k === 'checked') el.checked = true;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  if (value !== undefined) el.value = value;
  return el;
}
const $ = (s, el = document) => el.querySelector(s);
// 쪽 본문을 바꾼다. 조건에 따라 빠지는 칸(null, false)은 건너뛴다. 저장 직후 알림(S.flash)이 있으면 맨 위에 붙인다
const show = (...kids) => {
  if (openAsk?.inView) openAsk.leave();
  const flash = S.flash; S.flash = null;
  main.replaceChildren(...[flash, ...kids].flat(Infinity).filter(c => c != null && c !== false));
};
const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dot = d => String(d || '').replaceAll('-', '.');
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const when = t => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const isAdmin = () => S.me?.role === 'admin';
const go = hash => { location.hash = hash; };
const row = (...kids) => h('div', { class: 'row' }, kids);
let toastTimer, toastOrigin, toastSchedule = null;
function toast(msg) {
  const t = $('.toast');
  clearTimeout(toastTimer);
  const focused = t.contains(document.activeElement);
  if (!focused) toastOrigin = null;
  const close = event => {
    const restore = !!event;
    dismiss.onblur = null;
    clearTimeout(toastTimer);
    t.hidden = true;
    toastSchedule = null;
    if (restore) {
      if (toastOrigin?.isConnected && toastOrigin !== document.body) toastOrigin.focus({ preventScroll: true });
      if (document.activeElement === document.body || t.contains(document.activeElement)) main.focus({ preventScroll: true });
    }
    toastOrigin = null;
  };
  t.hidden = false;
  t.replaceChildren(h('span', { text: msg }));
  const dismiss = h('button', { type: 'button', text: '닫기', 'aria-label': '알림 닫기', onclick: close });
  t.append(dismiss);
  // 확인 상자가 떠 있으면 알림을 닫을 수 없으니 시간을 세지 않는다. 상자가 닫힐 때 처음부터 센다
  const schedule = toastSchedule = () => {
    clearTimeout(toastTimer);
    if (openAsk) return;
    toastTimer = setTimeout(close, Math.min(15000, Math.max(6000, 3000 + msg.length * 200)));
  };
  dismiss.onpointerdown = () => {
    if (!t.contains(document.activeElement)) toastOrigin = document.activeElement;
  };
  dismiss.onfocus = e => {
    clearTimeout(toastTimer);
    if (e.relatedTarget && !t.contains(e.relatedTarget)) toastOrigin = e.relatedTarget;
  };
  // 새 알림이 단추를 바꾸거나 창이 잠시 초점을 잃어도 돌아갈 칸은 유지한다.
  dismiss.onblur = schedule;
  if (focused) dismiss.focus({ preventScroll: true }); else schedule();
}
// 페이지 안 확인 상자. 브라우저의 confirm은 떠 있는 동안 다른 창의 저장소 쓰기를 쌓아 두므로, 보관본을 지우는 물음은 이 상자로 한다(N74·N75).
// changed: 물은 보관본이 바뀌었는지 보는 함수. 다른 창이 쓸 때마다 보고, 바뀌었으면 답을 기다리지 않고 닫는다.
// inView: 화면(main)을 다시 그리면 닫는다. opener: 닫힌 뒤 초점이 돌아갈 단추를 찾는 함수
// 돌려주는 값: 'yes' | 'no' | 'changed'
const ASK_SETTLE = 50; // 동의한 순간 창 사이를 건너오던 쓰기까지 받는 시간(ms)
// 상자가 열린 뒤 동의를 받지 않는 시간(ms). 두 번 누르기의 두 번째가 물음을 건너뛰지 않게 한다(N76)
const ASK_GUARD = 500;
let openAsk = null;
// 초점을 둔 단추가 사라졌으면 el로, 그것도 없으면 본문으로 옮긴다
const settleFocus = el => { if (document.activeElement === document.body || !document.activeElement) (el?.isConnected ? el : main).focus({ preventScroll: true }); };
function askBox({ title, text, action, opener, changed = null, inView = true }) {
  openAsk?.leave();
  if (changed?.()) return Promise.resolve('changed');
  return new Promise(resolve => {
    let agreed = false, done = false, timer, readyAt = Infinity, pressedAt = null;
    const finish = (answer, refocus = true) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(guard);
      window.removeEventListener('storage', check);
      openAsk = null;
      box.close();
      box.remove();
      if (refocus) { const el = opener(); (el?.isConnected ? el : main).focus({ preventScroll: true }); }
      toastSchedule?.();
      resolve(answer);
    };
    const check = () => { if (changed?.()) finish('changed'); };
    const cancel = h('button', { class: 'btn ghost', type: 'button', text: '취소', onclick: () => finish('no') });
    const accept = h('button', { class: 'btn bad', type: 'button', text: action, 'aria-disabled': 'true', onclick: e => {
      // 누르기 시작한 때로 가린다. 막힌 때 누른 것은 늦게 떼거나 늦게 처리돼도 동의가 아니다
      const at = pressedAt ?? e.timeStamp;
      pressedAt = null;
      if (agreed || at < readyAt) return;
      agreed = true;
      timer = setTimeout(() => finish(changed?.() ? 'changed' : 'yes'), ASK_SETTLE);
    }, onpointerdown: e => { pressedAt = e.timeStamp; }, onmousedown: e => { if (readyAt === Infinity) e.preventDefault(); /* 초점을 취소에 둔다 */ }, onkeydown: e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.repeat) e.preventDefault(); else pressedAt = e.timeStamp;
    } });
    const guard = setTimeout(() => { readyAt = performance.now(); accept.removeAttribute('aria-disabled'); }, ASK_GUARD);
    const box = h('dialog', {
      class: 'ask', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'ask-h', 'aria-describedby': 'ask-t',
      oncancel: e => { e.preventDefault(); finish('no'); },
      onclose: () => finish('no'),
      onkeydown: e => {
        if (e.key !== 'Tab') return;
        e.preventDefault();
        (document.activeElement === cancel ? accept : cancel).focus();
      }
    }, h('h2', { id: 'ask-h', text: title }), h('p', { id: 'ask-t', text }), h('div', { class: 'ask-acts' }, cancel, accept));
    // 화면이 바뀌어 닫힐 때. 보관본을 가리지 않고 모두 지우는 물음은 이미 동의했으면 그대로 한다
    openAsk = { inView, leave: () => finish(agreed && !changed ? 'yes' : 'no', false) };
    clearTimeout(toastTimer);
    document.body.append(box);
    box.showModal();
    cancel.focus();
    window.addEventListener('storage', check);
  });
}
async function copy(text, msg = '복사했습니다') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = h('textarea', { value: text, 'aria-hidden': 'true', tabindex: '-1' });
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast(msg);
}
function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const niceProblemKey = k => k === 'post' || k === 'post.body' ? '게시글 본문' : k === 'post.result' ? '성과' : k === 'post.sources' ? '근거 주소' : k.replace(/\[(\d+)\]/g, '.$1번').split('.').map(p => /^\d+번$/.test(p) ? p : labelOf(p)).join(' › ');
const isBadCharMsg = p => /숨은 문자|제어 문자/.test(String(p || ''));
const prettyProblem = p => {
  const s = String(p || '');
  const i = s.indexOf(': ');
  if (i <= 0) return s;
  const k = s.slice(0, i);
  if (!/^[a-z_][a-z0-9_.\[\]]*$/i.test(k) || k.includes('/')) return s;
  return `${niceProblemKey(k)}: ${s.slice(i + 2)}`;
};
const problemsBox = (title, list, extra = null) => h('div', { class: 'problems', role: 'alert' }, h('b', { text: title }), list?.length ? ' ' : null, list?.length ? h('ul', {}, list.map(p => h('li', { text: prettyProblem(p) }))) : null, extra);
// key: 이 칸의 이름(서버가 알려 준 문제를 칸 옆에 붙일 때 쓴다)
const field = (label, input, hint, key) => h('div', { class: 'field', 'data-key': key }, h('label', {}, label, hint instanceof Node ? hint : hint ? h('span', { class: 'hint', text: hint }) : null, input));
const back = (hash, text) => h('a', { class: 'back', href: '#' + hash, text: '← ' + text });
const demoNote = text => DEMO ? h('p', { class: 'note demo-note', text }) : null;

// ---------- 서버와 주고받기 ----------
class ApiError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const NET_MSG = '서버에 닿지 못했습니다. 인터넷 연결을 확인한 뒤 다시 해 주세요.';
// 로그인이 끝났을 때의 안내. 고치던 내용을 먼저 이 브라우저에 보관해 보고, 실제로 남았는지만 말한다(A3·규칙 3)
function loginMsg() {
  clearTimeout(draftTimer);
  if (S.session) {
    const msg = S.session.loginMessage();
    stateText();
    return msg;
  }
  return '로그인이 끝났습니다. "새 창에서 다시 로그인"을 마친 뒤 이 창으로 돌아와 다시 해 주세요.';
}
const STATUS_MSG = {
  400: '보낸 내용이 맞지 않습니다. 화면을 새로 고쳐 다시 해 주세요.',
  403: '이 일을 할 권한이 없습니다. 필요하면 관리자에게 요청하세요.',
  404: '찾지 못했습니다. 그사이 지워졌을 수 있습니다. 목록을 새로 불러와 주세요.',
  409: '그사이 내용이 바뀌었습니다. 새로 불러온 뒤 다시 해 주세요.',
  413: '보낸 내용이 너무 큽니다. 사진은 더 작은 것으로, 글은 나눠서 저장해 주세요.',
  422: '고칠 곳이 있어 저장하지 않았습니다.',
  429: '요청이 너무 많습니다. 잠시 뒤 다시 해 주세요.',
  500: '서버 오류가 났습니다. 잠시 뒤 다시 해 주세요.',
  502: 'GitHub나 AI 서버에 닿지 못했습니다. 잠시 뒤 다시 해 주세요.',
  503: '서버 설정이 덜 되었거나 잠시 쓸 수 없습니다. 관리자 홈의 설정 점검을 보세요.'
};
function readReply(status, ctype, text) {
  const isJson = /json/.test(ctype || '');
  let j = null;
  if (isJson) { try { j = JSON.parse(text); } catch { j = null; } }
  if (status === 401 || (!isJson && status >= 200 && status < 300)) throw new ApiError(401, loginMsg(), { login: true });
  if (status < 200 || status >= 300) throw new ApiError(status, j?.error || STATUS_MSG[status] || STATUS_MSG[status >= 500 ? 500 : 400], j || {});
  return j;
}
function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), clear() {} };
  }
  const ac = new AbortController();
  const id = setTimeout(() => ac.abort(), ms);
  return { signal: ac.signal, clear: () => clearTimeout(id) };
}
async function api(method, route, body, extra = {}) {
  if (DEMO) return demoApi(method, route, body);
  // Access 로그인이 끝나면 로그인 쪽으로 보내는 302가 온다. 따라가지 않고(manual) 로그인이 끝났다고 알린다
  const opt = { method, credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' } };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.headers['x-admin'] = '1'; opt.body = JSON.stringify(body); }
  const to = extra?.timeout > 0 ? timeoutSignal(extra.timeout) : null;
  if (to) opt.signal = to.signal;
  try {
    let r;
    try { r = await fetch('api/' + route, opt); }
    catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      throw new ApiError(0, NET_MSG, { network: true, timeout: timedOut });
    }
    if (r.type === 'opaqueredirect') throw new ApiError(401, loginMsg(), { login: true });
    let text = '';
    try { text = await r.text(); }
    catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new ApiError(0, NET_MSG, { network: true, timeout: true });
      text = '';
    }
    return readReply(r.status, r.headers.get('content-type'), text);
  } finally {
    to?.clear();
  }
}
// 답을 풀지 않고 글자 그대로 받는다(내려받기 조각). 오류는 api()와 같이 알린다
async function apiText(route) {
  let r;
  try { r = await fetch('api/' + route, { credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' } }); }
  catch { throw new ApiError(0, NET_MSG, { network: true }); }
  if (r.type === 'opaqueredirect') throw new ApiError(401, loginMsg(), { login: true });
  const ctype = r.headers.get('content-type') || '';
  const text = await r.text().catch(() => '');
  if (!r.ok || !/json/.test(ctype)) readReply(r.status, ctype, text);
  return text;
}
// 사진 갈래(크기) 하나 올리기. 올라가는 정도를 보이려고 XMLHttpRequest를 쓴다. 본문은 base64 글자를 JSON 문자열로 감싼 것
function sendPart(kind, part, b64, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `api/upload/part?kind=${encodeURIComponent(kind)}&part=${encodeURIComponent(part)}`);
    x.setRequestHeader('content-type', 'application/json');
    x.setRequestHeader('x-admin', '1');
    x.setRequestHeader('accept', 'application/json');
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => { try { resolve(readReply(x.status, x.getResponseHeader('content-type'), x.responseText)); } catch (e) { reject(e); } };
    // 연결이 끊겼는지 로그인이 끝났는지는 me를 물어 가린다
    x.onerror = () => api('GET', 'me').then(() => reject(new ApiError(0, NET_MSG, { network: true })), reject);
    x.send(JSON.stringify(b64));
  });
}
// 사진 한 장 올리기(H1): 갈래마다 요청 하나로 보내 증표(proof)를 받고, 증표를 모아 표(ticket)를 받는다.
// 받아 둔 증표는 it.proofs에 남겨 다시 올릴 때 그 갈래는 보내지 않는다. 증표가 하루를 넘겨 표를 못 받으면(422) 처음부터
async function upload(kind, it, onProgress) {
  if (DEMO) return demoApi('POST', 'upload', { kind, name: it.file?.name || '', files: it.set.files });
  const files = it.set.files;
  const names = Object.keys(files);
  const total = names.reduce((a, n) => a + files[n].length, 0);
  it.proofs = it.proofs || {};
  let done = names.filter(n => it.proofs[n]).reduce((a, n) => a + files[n].length, 0);
  for (const n of names) {
    if (it.proofs[n]) continue;
    const res = await sendPart(kind, n, files[n], p => onProgress?.((done + p * files[n].length) / total));
    it.proofs[n] = res.proof;
    done += files[n].length;
  }
  try { return await api('POST', 'upload', { kind, name: it.file?.name || '', parts: it.proofs }); }
  catch (e) { if (e.status === 422) it.proofs = {}; throw e; }
}
const loginBtn = () => h('button', { class: 'btn small', type: 'button', text: '새 창에서 다시 로그인', onclick: () => window.open(location.pathname, '_blank', 'noopener') });
// 실패를 알리는 상자. retry가 있으면 다시 해 보기 단추를 붙인다
function errorBox(e, retry, extra = null) {
  const acts = [];
  if (e.status === 401) acts.push(loginBtn());
  if (retry && (e.status === 0 || e.status === 401 || e.status >= 500 || e.extra?.retry)) acts.push(h('button', { class: 'btn small ghost', type: 'button', text: '다시 해 보기', onclick: retry }));
  const probs = e.extra?.problems;
  return h('div', { class: 'problems', role: 'alert' }, h('b', { text: e.message || '오류가 났습니다.' }), probs?.length ? ' ' : null, probs?.length ? h('ul', {}, probs.map(p => h('li', { text: prettyProblem(p) }))) : null, extra, acts.length ? row(acts) : null);
}
const errorView = (e, retry) => show(errorBox(e, retry));

// ---------- 저장하지 않은 내용: 떠나기 전 확인, 이 브라우저에 자동 보관 ----------
// 열쇠: chajonggwan-admin-draft:<계정 해시 8자>:<화면>#<보관 id>. 이메일은 열쇠에 넣지 않는다(A1).
// 편집 화면 하나가 자기 보관본 열쇠 하나만 쓰고 지운다. 다른 보관본을 옮기거나 덮지 않는다(후속 14 새 구조).
// 다른 계정이 남긴 것과 계정 해시가 없는 옛 꼴은 열 때 지운다. 로그아웃하면 이 계정의 것도 지운다.
const PICKED_PRE = 'chajonggwan-admin-picked:';
const draftStore = createDraftStore({ ownerFields: OWNER_FIELDS, oldDemo: DEMO });
let pickedKey = null;
const loggedOut = () => draftStore.isLoggedOut();
const clearGen = () => draftStore.clearGen();
const bumpClearGen = () => draftStore.bumpClearGen();
async function sha8(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 4).map(b => b.toString(16).padStart(2, '0')).join('');
}
// 이 계정의 자동 보관 자리를 정하고 다른 계정·옛 꼴의 것을 지운 뒤, 옛 3자리 보관본을 새 꼴로 옮긴다. 지운 다른 계정 보관 수를 돌려준다
const meId = () => String(pickedKey || '').slice(PICKED_PRE.length);
// 사진 포트폴리오에서 고르던 것(저장 전). 계정마다 하나
const PICKS_PRE = 'chajonggwan-admin-photopicks:';
const picksKey = () => PICKS_PRE + meId();
const clearPicks = () => { try { localStorage.removeItem(picksKey()); } catch { /* 없음 */ } };
async function initDrafts() {
  const id = DEMO ? 'demo' : await sha8(String(S.me.email || '').trim().toLowerCase());
  pickedKey = PICKED_PRE + id;
  return draftStore.initAccount(id, { pickedPrefix: PICKED_PRE, pickedKey });
}
// 주인 칸 다루기. 칸 이름은 rules.js OWNER_FIELDS 꼴(account, orgs[].url, postcard.form)
const ownerFieldsOf = path => OWNER_FIELDS[path] || [];
const fieldPath = p => String(p).replace(/\[\d+\]/g, '[]');
const stripOwner = (path, obj) => stripOwnerOf(path, obj, OWNER_FIELDS);
const fillOwner = (path, obj, cur, from) => fillOwnerOf(path, obj, cur, OWNER_FIELDS, from);
// 다른 판(cur)으로 글을 옮길 때 주인 칸을 맞춘다. 주인이 아니면 잠긴 칸 때문에 저장이 막히지 않게 이름과 항목까지 맞춘다. from: 고치기 시작한 판
const fitOwner = (path, obj, cur, from) => (S.me.owner ? fillOwner(path, obj, cur, from) : followOwner(path, obj, cur, from, OWNER_FIELDS));
// from에서 바꾼 칸을 cur 위에 얹을 때 쓸 두 글. 주인은 전과 같이 그대로 쓴다
const fitBoth = (path, from, state, cur) => (S.me.owner || !ownerFieldsOf(path).length ? [from, state] : [fitOwner(path, from, cur, from), fitOwner(path, state, cur, from)]);
// 앞 체험판(8·9차)에서 넘어온 보관본(oldDemo)을 지금 화면에 맞춘다. 판 번호가 늘 'demo'였고 옛 본문 파일의 글을 적어 두지 않았다.
// 고치기 시작한 글이 지금 글과 같으면 지금 판으로 보고, 다르면 그대로 두어 저장할 때 바뀐 곳을 나란히 보인다
const fitOldDemo = (it, { sha, data, oldBody }) => !it.oldDemo ? it : {
  ...it,
  sha: draftStore.sameJson(it.base, data) ? sha : it.sha,
  ...(!it.oldBody && oldBody && !it.base?.post?.body?.length ? { oldBody } : {})
};
// 앞 체험판은 주인 칸도 보관했다. 그 칸을 고친 글이면 고친 값 그대로 되살린다
const ownerEdited = (path, it) => !!it.oldDemo && ownerFieldsOf(path).length > 0 && !draftStore.sameJson(it.state, fillOwner(path, it.state, it.base, it.base));
let draftTimer;
const stateText = () => {
  const st = $('.savebar .state');
  // 저장·되돌리기 중에는 자동 보관 타이머가 "저장하는 중입니다…" 상태 줄을 덮지 않게 한다(후속 7 참고 1)
  if (!st || !S.session || S.busy) return;
  const msg = S.session.stateMessage({ busy: !!S.busy });
  if (msg !== null) st.textContent = msg;
};
// 지금 고치던 내용을 세션에 위임해 자기 보관본 열쇠에 곧바로 쓰고 실제로 쓰였는지 판정한다(규칙 3)
function flushDraft() {
  clearTimeout(draftTimer);
  if (!S.session) return true;
  const res = S.session.flush();
  S.dirty = S.session.dirty;
  stateText();
  return res.persisted;
}
function markDirty() {
  // 확인 화면에서 본 것과 다른 내용이 들어가지 않게, 무엇이든 고치면 닫는다
  S.edits++;
  S.closeReview?.();
  S.dirty = true;
  S.session?.markDirty();
  const edited = main.querySelector('.conflict-edited');
  if (edited) edited.hidden = false;
  stateText();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDraft, 500);
}
// 고친 것이 있는가. 되살리기만 한 화면도 그 글이 저장소와 다르고 보관본이 없으면 고친 것으로 본다(원칙 라·N54)
function unsaved() {
  if (S.session?.guard()) S.dirty = true;
  return S.dirty;
}
const mustAsk = () => unsaved() || !!S.busy || S.uploading;
const idle = () => { S.dirty = false; S.busy = 0; S.busyAction = ''; };
// 이 화면에서 하던 일을 끝낸다. 이 뒤로는 떠날 때 묻지도 보관하지도 않는다
function endForm() {
  clearTimeout(draftTimer);
  idle();
  S.uploading = false; S.uploaders = []; S.session = null; S.form = null; S.banner = null; S.closeReview = null;
}
// 이 화면의 보관본 목록을 상자 하나에 한 건씩 줄로 보인다. 최근 것부터 3건을 보이고 나머지는 "나머지 N건 보기"로 연다.
// 미리보기는 목록 전체를 보고 정해 내용이 다른 보관본끼리 이름이 겹치지 않는다(Codex 낮음 1).
const BANNER_LIMIT = 3;
const draftsChanged = () => toast('그사이 보관한 글이 바뀌었습니다. 목록을 새로 고쳤으니 다시 확인해 주세요.');
function reportDiscard(result) {
  if (result.changed) return draftsChanged();
  if (!result.removed) toast('보관본을 지우지 못했습니다. 화면을 새로 고친 뒤 다시 버려 주세요.');
  else if (!result.marked) toast('보관본을 버렸지만 다른 창에는 알리지 못했습니다. 다른 창에 이 글이 다시 보이면 거기서도 버려 주세요.');
}
function restoreBanner(screen, sha, onRestore, {
  kind = 'record', path = '', savedRef = null, base = null, oldBody = null, dropId = false,
  owner = false, excludeId = null, fresh = false, beforeRestore = null, onDiscard = null
} = {}) {
  const bornGen = clearGen();
  draftStore.migrateLegacy(screen);
  // 방금 읽은 최신 글(savedRef)일 때만 그 글과 같은 보관본을 정리한다(원칙 다·N55)
  if (fresh && savedRef) draftStore.pruneMatching(screen, savedRef, { kind, path, base, oldBody, dropId });
  let host = h('div', { class: 'draft-host', hidden: true });
  let box = null;
  let expanded = false;
  let currentEntries = [];

  // 줄을 그린 뒤 다른 창에서 지웠거나 더 고친 보관본이면 목록을 새로 그리고 알린다(N56)
  const unchanged = it => {
    const cur = draftStore.get(screen, it.id);
    if (cur && cur.at === it.at && same(cur.state, it.state)) return cur;
    rebuild();
    toast(cur ? '다른 창에서 이 글을 더 고쳤습니다. 목록을 새로 고쳤으니 다시 확인해 주세요.' : '이미 지워진 보관본입니다.');
    return false;
  };
  const dropBtnOf = id => [...host.querySelectorAll('.draft-row:not([hidden])')].find(li => li.dataset.draftId === id)?.querySelector('.btn.ghost');
  const rebuild = () => {
    const items = draftStore.list(screen).filter(x => !excludeId || x.id !== excludeId).map(x => fitOldDemo(x, { sha, data: kind === 'page' ? savedRef : base, oldBody }));
    currentEntries = nameDrafts(items, savedRef, kind, { path, ownerFields: OWNER_FIELDS, base, oldBody, dropId, labelOf });
    if (!currentEntries.length) {
      box?.remove();
      box = null;
      host.hidden = true;
      return;
    }
    const head = h('p', { class: 'draft-head', text: `이 브라우저에 보관한 내용 ${currentEntries.length}건` });
    const ownerHint = owner && !currentEntries.every(e => ownerEdited(path, e.item)) ? h('p', { class: 'draft-meta', text: `계좌·이메일 같은 주인 칸은 지금 값으로 되살립니다.${S.me.owner && ownerFieldsOf(path).some(f => f.includes('[].')) ? ' 어느 항목의 주소인지 알 수 없으면 비워 두고 알려 드립니다.' : ''}` }) : null;
    const photoHint = currentEntries.some(e => e.item.photos) ? h('p', { class: 'draft-meta', text: '고르던 사진은 되살리지 못합니다. 다시 골라 주세요.' }) : null;
    const rows = currentEntries.map((entry, idx) => {
      const it = entry.item;
      const metaParts = [when(it.at)];
      if (it.why === 'revert') metaParts.push('되돌리기 전');
      else if (it.why === 'late') metaParts.push('저장 중 더 침');
      if (it.sha && sha && it.sha !== sha) metaParts.push('저장소 바뀜');
      if (it.photos) metaParts.push('사진 제외');
      if (ownerEdited(path, it)) metaParts.push('주인 칸 포함');
      const restoreBtn = h('button', {
        class: 'btn small main',
        type: 'button',
        text: '되살리기',
        'aria-label': `${entry.label} 되살리기`,
        onclick: () => {
          if (S.busy || S.uploading) {
            toast(!S.busy ? '사진 올리기가 끝난 뒤 되살려 주세요.' : { revert: '되돌리기가 끝난 뒤 되살려 주세요.', reload: '최신 판을 불러온 뒤 되살려 주세요.' }[S.busyAction] || '저장이 끝난 뒤 되살려 주세요.');
            return;
          }
          if (clearGen() !== bornGen) {
            ctrl.clearAll();
            toast('다른 창에서 자동 보관을 지웠습니다.');
            return;
          }
          if (!unchanged(it) || (beforeRestore && !beforeRestore(it))) return;
          const source = unchanged(it);
          if (source) onRestore(it, source);
        }
      });
      const dropBtn = h('button', {
        class: 'btn small ghost',
        type: 'button',
        text: '버리기',
        'aria-label': `${entry.label} 버리기`,
        onclick: async () => {
          const expected = unchanged(it);
          if (!expected) return;
          const answer = await askBox({
            title: `${entry.label} 보관본을 버릴까요?`, text: '버리면 되살릴 수 없습니다.', action: '버리기',
            opener: () => dropBtnOf(it.id), changed: () => !same(draftStore.get(screen, it.id), expected)
          });
          if (answer === 'no') return;
          if (answer === 'changed') draftsChanged();
          else reportDiscard(onDiscard ? onDiscard(it.id, expected) : draftStore.discard(screen, it.id, expected));
          rebuild();
          // 그 줄이 남았으면 그 줄, 없어졌으면 그 자리에 온 줄의 단추
          const rest = [...host.querySelectorAll('.draft-row:not([hidden]) .btn.ghost')];
          settleFocus(dropBtnOf(it.id) || rest[Math.min(idx, rest.length - 1)]);
        }
      });
      return h('li', { class: 'draft-row', 'data-draft-id': it.id, hidden: !expanded && idx >= BANNER_LIMIT },
        h('div', { class: 'draft-info' },
          h('span', { class: 'draft-label', text: entry.label }),
          h('span', { class: 'draft-meta', text: metaParts.join(' · ') })),
        h('div', { class: 'draft-acts' }, restoreBtn, dropBtn));
    });
    const listEl = h('ul', { class: 'draft-rows' }, rows);
    const hiddenCount = Math.max(0, currentEntries.length - BANNER_LIMIT);
    const moreBtn = hiddenCount > 0 ? h('button', {
      class: 'btn small ghost draft-more',
      type: 'button',
      text: expanded ? '접기' : `나머지 ${hiddenCount}건 보기`,
      onclick: () => {
        expanded = !expanded;
        rebuild();
      }
    }) : null;
    if (!box) {
      box = h('div', { class: 'note draft', role: 'status', 'data-draft-screen': screen });
      host.replaceChildren(box);
    }
    host.hidden = false;
    box.replaceChildren(...[head, ownerHint, photoHint, listEl, moreBtn].filter(Boolean));
  };

  rebuild();
  const ctrl = {
    get els() { return [host]; },
    bornGen,
    screen,
    hasAny: () => currentEntries.length > 0 && !!box?.isConnected,
    refresh: () => rebuild(),
    clearAll() {
      currentEntries = [];
      box?.remove();
      box = null;
      host.hidden = true;
    }
  };
  return ctrl;
}

// ---------- 시안 데모: 이 브라우저에만 저장 ----------
// 파일마다 판 번호(o.ver[경로])를 두고 sha 자리에 'demo-<번호>'를 준다. 창 둘이 같은 파일을 고치면 나중 저장이
// 운영과 같은 409(나란히 보기)를 받는다(A8). 다른 창이 저장하면 storage 이벤트로 알린다
const DEMO_KEY = 'chajonggwan-admin-demo-v8';
const demoSha = (o, path) => 'demo-' + (o.ver?.[path] || 0);
const DEMO_CONFLICT = '그사이 이 파일이 바뀌었습니다. 아래에서 바뀐 곳을 보고 다시 저장해 주세요.';
let demoBase = null;
const demoUploads = new Map();
const overlay = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || {}; } catch { return {}; } };
function putOverlay(o) {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(o)); }
  catch { throw new ApiError(507, '이 브라우저의 저장 공간이 찼습니다. 위의 "고친 내용 한 파일로 내려받기"로 먼저 받아 둔 뒤 "데모 처음으로"를 눌러 비워 주세요.'); }
}
const byDate = (a, b) => String(b.data.date).localeCompare(String(a.data.date)) || String(a.data.title).localeCompare(String(b.data.title));
function demoRecords(o) {
  const map = new Map(demoBase.records.map(r => [r.path, r]));
  for (const p of o.removed || []) map.delete(p);
  for (const [p, data] of Object.entries(o.records || {})) map.set(p, { path: p, sha: 'demo', data });
  return map;
}
// 고치기 전의 글(이번 시안에 실린 것). 새로 만든 파일이면 null
const demoOriginal = path => {
  const m = /^content\/(?:photos\/)?([a-z0-9-]+)\.json$/.exec(path);
  return path.startsWith('content/records/') ? demoBase.records.find(r => r.path === path)?.data || null
    : path.startsWith('content/photos/') ? demoBase.sites?.[m?.[1]] || null : demoBase.files[m?.[1]]?.data || null;
};
// 저장 하나를 이 브라우저에 쓴다. 그림과 처음 글을 먼저 두고 글을 마지막에 쓴다(글이 없는 그림을 가리키지 않게).
// touched: [{ path, from }] 이번에 바꾸는 파일. 기다리는 사이 다른 창이 저장했으면 false(부르는 쪽이 처음부터 다시 한다)
async function demoPut(o, was, files, touched) {
  try {
    const old = JSON.parse(was);
    for (const { path, from } of touched) {
      if (old.ver?.[path]) continue;
      const first = from && old.ver?.[from] ? await getBase(from) : null;
      await putBase(path, first || { data: clone(demoOriginal(from || path)), from: demoOriginal(from || path) ? from || path : null });
    }
    await putFiles(files);
  } catch (e) { throw new ApiError(507, e.message); }
  if (JSON.stringify(overlay()) !== was) return false;
  o.images = o.images || {};
  for (const [path] of files) o.images[path] = 1;
  putOverlay(o);
  return true;
}
// 올린 그림 한 벌(base64) → [저장소 경로, Blob]
const demoBlobs = (kind, files, pathOf) => Object.entries(UPLOAD[kind]).map(([k, u]) => ['public/' + pathOf(u.suffix), blobOf(files[k], u.type === 'jpeg' ? 'image/jpeg' : 'image/webp')]);
const photoRow = (p, sha) => ({ key: p.key, title: p.title, date: p.date || '', category: p.category || '', n: (p.images || []).length, first: p.images?.[0]?.id ?? null, hidden: !!p.hidden, portfolio: p.portfolio !== false, order: Number.isInteger(p.order) ? p.order : null, sha });
// 사진 현장 하나의 사진 목록(순서·캡션·새 사진)을 고친 글. 서버의 buildSite와 같은 규칙
function demoSiteNext(o, site, fresh, blobs) {
  const no = problems => new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems });
  if (!Array.isArray(site.images) || !site.images.length || site.images.length > 60) throw no(['사진 현장에는 1~60장을 넣습니다']);
  const cur = demoSite(o, site.key) || { key: site.key, ...fresh, images: [] };
  const byId = new Map(cur.images.map(im => [String(im.id), im]));
  let max = Math.max(cur.next_id ? cur.next_id - 1 : 0, ...[...byId.keys()].map(Number));
  cur.images = site.images.map(it => {
    let im;
    if (it.id) {
      const prev = byId.get(String(it.id));
      if (!prev) throw no(['사진 현장에 없는 사진 번호입니다: ' + it.id]);
      im = { ...prev };
    } else {
      const u = demoUploads.get(it.ticket);
      if (!u || u.kind !== 'photo') throw no(['올린 사진을 찾지 못했습니다. 다시 골라 주세요']);
      im = { id: String(++max).padStart(2, '0') };
      blobs.push(...demoBlobs('photo', u.files, suf => `photos/${site.key}/${im.id}${suf}`));
    }
    const cap = it.caption == null ? '' : it.caption;
    if (typeof cap !== 'string') throw no(['사진 캡션은 글자여야 합니다']);
    if (cap.trim()) im.caption = cap.trim(); else delete im.caption;
    return im;
  });
  cur.next_id = max + 1;
  const bad = siteProblems(cur, site.key);
  if (bad.length) throw no(bad);
  return cur;
}
const demoSite = (o, key) => clone(o.sites?.[key] || demoBase.sites?.[key] || null);
async function demoApi(method, route, body) {
  if (!demoBase) {
    const r = await fetch('data/demo.json', { cache: 'no-cache' });
    if (!r.ok) throw new ApiError(r.status, '데모 자료를 읽지 못했습니다.');
    demoBase = await r.json();
  }
  const o = overlay(), was = JSON.stringify(o);
  const [name, qs] = route.split('?');
  const q = new URLSearchParams(qs || '');
  const key = method + ' ' + name;
  if (key === 'GET me') return { email: '', name: '시안 데모', role: 'admin', role_name: '관리자', owner: true, features: { github: false, ai: false }, demo: true, limits: { sns_per_day: 50, draft_per_day: 30, photo_mb: 25, photo_mp: 50 } };
  if (key === 'GET data') {
    const recs = [...demoRecords(o).values()].map(r => ({ path: r.path, sha: demoSha(o, r.path), data: listRow(r.data) })).sort(byDate);
    const files = Object.fromEntries(Object.entries(demoBase.files).map(([n, f]) => [n, { path: f.path, sha: demoSha(o, f.path), label: f.label }]));
    const photos = [...new Set([...demoBase.photos.map(p => p.key), ...Object.keys(o.sites || {})])].map(k => photoRow(demoSite(o, k) || demoBase.photos.find(p => p.key === k), demoSha(o, `content/photos/${k}.json`)));
    return { mode: 'demo', records: recs, files, photos, press: demoBase.press };
  }
  if (key === 'GET file') {
    const path = q.get('path') || '';
    if (path.startsWith('content/records/')) {
      const r = demoRecords(o).get(path);
      if (!r) throw new ApiError(404, '파일이 없습니다: ' + path);
      return { path, sha: demoSha(o, path), data: clone(r.data), old_body: r.data.post?.body?.length ? undefined : clone(demoBase.bodies?.[r.data.id]) };
    }
    if (path.startsWith('content/photos/')) {
      const s = demoSite(o, path.slice(15, -5));
      if (!s) throw new ApiError(404, '파일이 없습니다: ' + path);
      return { path, sha: demoSha(o, path), data: s };
    }
    const n = path.slice(8, -5), f = demoBase.files[n];
    if (!f) throw new ApiError(404, '파일이 없습니다: ' + path);
    return { path, sha: demoSha(o, path), data: clone(o.files?.[n] || f.data) };
  }
  if (key === 'POST upload') {
    const chk = uploadProblems(body.kind, body.files);
    if (chk.problems?.length) throw new ApiError(422, '사진을 받지 못했습니다.', { problems: chk.problems });
    const t = 'demo-' + Math.random().toString(36).slice(2, 10);
    demoUploads.set(t, { kind: body.kind, files: body.files });
    return { ok: true, ticket: t, kind: body.kind, width: chk.size?.width, height: chk.size?.height, bytes: chk.bytes };
  }
  if (key === 'POST save') {
    const { path, oldPath, cover, site } = body;
    const blobs = []; // 이번 저장이 새로 두는 그림 [저장소 경로, Blob]
    const pk = pathKind(path);
    if (!pk) throw new ApiError(400, '고칠 수 없는 파일입니다: ' + String(path).slice(0, 120));
    if (oldPath) {
      const okOld = pathKind(oldPath);
      if (!okOld || okOld.type !== 'record' || pk.type !== 'record' || okOld.id !== pk.id || oldPath === path || !body.oldSha) {
        throw new ApiError(400, '옮길 기록 경로가 맞지 않습니다.');
      }
    }
    if ((cover || site) && pk.type !== 'record') throw new ApiError(400, '사진은 기록에만 올립니다.');
    if (site && (typeof site !== 'object' || !SITE_KEY.test(String(site.key || '')) || String(site.key).length > 60)) {
      throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: ['사진 현장 이름이 맞지 않습니다'] });
    }
    if (pk.type === 'page' && !body.sha) throw new ApiError(400, '쪽 글은 불러온 판(sha)이 필요합니다. 화면을 새로 불러와 주세요.');
    const out = clone(body.content);
    o.records = o.records || {}; o.files = o.files || {}; o.images = o.images || {}; o.sites = o.sites || {}; o.ver = o.ver || {};
    // 판 번호 견주기(운영의 sha 견주기와 같은 자리)
    const isRec = pk.type === 'record';
    const nowRec = isRec ? demoRecords(o).get(path) : null;
    const nowData = isRec ? nowRec?.data : o.files[pk.name] || demoBase.files[pk.name]?.data;
    if (oldPath) {
      if (body.oldSha !== demoSha(o, oldPath) || nowRec) throw new ApiError(409, '그사이 이 기록의 내용이나 위치가 바뀌었습니다.', { moved: true });
    } else if (isRec && !body.sha && nowRec) throw new ApiError(409, '같은 날짜와 제목의 기록이 이미 있습니다.', { latest: { sha: demoSha(o, path), data: clone(nowRec.data) } });
    else if (body.sha && body.sha !== demoSha(o, path)) throw new ApiError(409, DEMO_CONFLICT, { latest: { sha: demoSha(o, path), data: clone(nowData) } });
    const sitePath = site ? `content/photos/${site.key}.json` : null;
    if (site && demoSite(o, site.key) && site.sha !== demoSha(o, sitePath)) throw new ApiError(409, '그사이 이 사진 현장이 바뀌었습니다.', { site_conflict: site.key });
    if (body.hero) {
      const u = demoUploads.get(body.hero);
      if (pk.name !== 'profile' || u?.kind !== 'hero') throw new ApiError(422, '표지 사진을 다시 골라 주세요.');
      const base = 'img/hero-upload-' + crypto.randomUUID();
      for (const img of [nowData.hero.img, nowData.hero.img_m]) delete o.images['public/' + img];
      out.hero = { alt: out.hero.alt, focus: out.hero.focus, img: base + '.webp', img_m: base + '-m.webp' };
      blobs.push(...demoBlobs('hero', u.files, suf => base + suf));
    }
    if (cover) {
      const u = demoUploads.get(cover);
      if (!u || u.kind !== 'cover') throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: ['표지 사진을 다시 올려 주세요(시안은 새로 고치면 올린 사진이 사라집니다)'] });
      let n = 1;
      const usedN = p => Number(new RegExp(`^(?:public/)?img/rec/${out.id}-(\\d+)`).exec(p || '')?.[1] || 0);
      n = Math.max(0, usedN(nowData?.cover), usedN(demoOriginal(oldPath || path)?.cover), ...(nowData?.post?.images || []).map(usedN), ...Object.keys(o.images).map(usedN)) + 1;
      out.cover = `img/rec/${out.id}-${n}`;
      blobs.push(...demoBlobs('cover', u.files, suf => out.cover + suf));
    }
    if (site) {
      const cur = demoSiteNext(o, site, { title: out.title, date: out.date, category: '', portfolio: false }, blobs);
      o.sites[site.key] = cur;
      out.photos = site.key;
    }
    // 쪽 글·본문에 새로 올린 사진: 화면이 IndexedDB에 둔 그림을 사이트 자리로 옮긴다
    const hadPics = picNames(JSON.stringify(nowData || (oldPath && demoRecords(o).get(oldPath)?.data) || {}));
    const nowPics = picNames(JSON.stringify(out));
    for (const n of nowPics) {
      if (hadPics.has(n)) continue;
      const rec = body.pics?.[n] ? await getPic(n).catch(() => null) : null;
      if (!rec) throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: ['새로 올린 사진이 이 브라우저에 남아 있지 않습니다. 다시 골라 주세요'] });
      for (const [k, u] of Object.entries(UPLOAD.cover)) blobs.push([`public/${n}${u.suffix}`, rec.blobs[k]]);
    }
    for (const n of hadPics) if (!nowPics.has(n)) for (const u of Object.values(UPLOAD.cover)) delete o.images[`public/${n}${u.suffix}`];
    // 서버와 같은 규칙 검사(Codex 낮음 2)
    if (isRec) {
      const hasPhoto = p => {
        if (p.startsWith('content/photos/')) {
          const sk = p.slice(15, -5);
          return !!(o.sites[sk] || demoBase.sites?.[sk]);
        }
        return true;
      };
      const probs = [...recordProblems(out, { press: demoBase.press || [], has: hasPhoto }), ...recordPathProblems(path, out)];
      if (probs.length) throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: probs });
    } else {
      const pg = pageProblems(nowData, out);
      if (pg.problems.length) throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: pg.problems });
    }
    // 운영과 같이 다른 기록이 쓰지 않는 옛 표지는 표지 칸이 바뀌면 지운다
    const oldCover = nowRec?.data?.cover;
    if (oldCover && oldCover !== out.cover) {
      const shared = [...demoRecords(o).values()].some(x => x.path !== path && x.data?.cover === oldCover);
      if (!shared && !(out.post?.images || []).includes(oldCover)) for (const suf of ['.webp', '-960.webp', '-480.webp']) delete o.images[`public/${oldCover}${suf}`];
    }
    if (isRec) {
      o.records[path] = out;
      if (oldPath) { delete o.records[oldPath]; o.removed = [...new Set([...(o.removed || []), oldPath])]; o.ver[oldPath] = (o.ver[oldPath] || 0) + 1; }
    } else o.files[pk.name] = out;
    o.ver[path] = (o.ver[path] || 0) + 1;
    if (sitePath) o.ver[sitePath] = (o.ver[sitePath] || 0) + 1;
    if (!(await demoPut(o, was, blobs, [{ path, from: oldPath }, ...(sitePath ? [{ path: sitePath }] : [])]))) return demoApi(method, route, body);
    return { ok: true, mode: 'demo', path, sha: demoSha(o, path), content: out, row: listRow(out), site: site ? { key: site.key, sha: demoSha(o, sitePath), data: clone(o.sites[site.key]) } : undefined };
  }
  if (key === 'POST purge') {
    const { path, sha } = body, rec = demoRecords(o).get(path);
    if (!rec || sha !== demoSha(o, path)) throw new ApiError(409, rec ? DEMO_CONFLICT : '이미 지운 글입니다. 목록을 새로 불러와 주세요.', { purge_conflict: true });
    if (!rec.data.hidden) throw new ApiError(422, '사이트에 실린 글은 바로 지우지 않습니다. 먼저 "삭제"를 눌러 내려 주세요.');
    const id = rec.data.id, first = await getBase(path), was0 = first ? first.data : demoOriginal(path), touched = [{ path }];
    o.records = o.records || {}; o.files = o.files || {}; o.ver = o.ver || {}; o.images = o.images || {};
    delete o.records[path];
    o.removed = [...new Set([...(o.removed || []), path])];
    if (was0) o.purged = [...new Set([...(o.purged || []), path])];
    o.ver[path] = (o.ver[path] || 0) + 1;
    for (const p of Object.keys(o.images)) if (p.startsWith(`public/img/rec/${id}-`) || [...picNames(JSON.stringify(rec.data))].some(n => p.startsWith(`public/${n}`))) delete o.images[p];
    for (const p of LINK_PAGES) { const n = p.slice(8, -5), now = o.files[n] || demoBase.files[n]?.data, next = now && dropRecordLinks(now, id); if (next) { touched.push({ path: p }); o.files[n] = next; o.ver[p] = (o.ver[p] || 0) + 1; } }
    if (!(await demoPut(o, was, [], touched))) return demoApi(method, route, body);
    return { ok: true, mode: 'demo' };
  }
  if (key === 'POST photos') {
    const items = body.items || [], pathOf = k => `content/photos/${k}.json`, blobs = [];
    o.sites = o.sites || {}; o.ver = o.ver || {};
    const clash = items.filter(it => (it.sha || null) !== (demoSite(o, it.key) ? demoSha(o, pathOf(it.key)) : null)).map(it => it.key);
    if (clash.length) throw new ApiError(409, `그사이 사진 현장 ${clash.length}곳이 바뀌었습니다. 최신 목록을 불러온 뒤 내 고침을 다시 얹어 주세요.`, { photos_conflict: clash });
    const next = items.map(it => {
      const x = it.images ? demoSiteNext(o, it, { title: it.title, date: it.date || '', category: it.category, portfolio: true }, blobs) : demoSite(o, it.key);
      for (const f of ['portfolio', 'order', 'category', 'title']) if (f in it) x[f] = it[f];
      const bad = [...siteProblems(x, it.key), ...('category' in it ? categoryProblems(it.category) : [])];
      if (bad.length) throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: bad.map(p => `${x.title || it.key}: ${p}`) });
      return x;
    });
    for (const x of next) { o.sites[x.key] = x; o.ver[pathOf(x.key)] = (o.ver[pathOf(x.key)] || 0) + 1; }
    if (!(await demoPut(o, was, blobs, next.map(x => ({ path: pathOf(x.key) }))))) return demoApi(method, route, body);
    return { ok: true, mode: 'demo', sites: next.map(x => ({ key: x.key, sha: demoSha(o, pathOf(x.key)), data: clone(x) })) };
  }
  if (key === 'GET history' || key === 'GET version' || key === 'GET setup') return { demo: true };
  if (key === 'POST revert') throw new ApiError(400, '시안에는 이력이 없어 되돌리지 못합니다.');
  if (key === 'GET proposals') return { proposals: [], page: 1, total: 0, more: false };
  if (key === 'GET people') return { people: [{ email: '', name: '차종관', role: 'admin', owner: true }, ...(o.people || [])] };
  if (key === 'POST people') {
    const bad = personProblems(body);
    if (bad) throw new ApiError(422, bad.error, { problems: bad.problems });
    const email = normEmail(body.email), name = String(body.name ?? '').trim(), role = body.role;
    o.people = (o.people || []).filter(p => normEmail(p.email) !== email);
    o.people.push({ email, name, role, owner: false });
    putOverlay(o); return demoApi('GET', 'people');
  }
  if (key === 'POST people/remove') {
    const email = normEmail(body.email);
    if (!email) throw new ApiError(400, '사이트 주인은 지울 수 없습니다.');
    o.people = (o.people || []).filter(p => normEmail(p.email) !== email);
    putOverlay(o); return demoApi('GET', 'people');
  }
  if (key === 'GET backup') return { demo: true, runs: [] };
  if (key === 'POST backup') throw new ApiError(400, '시안에서는 드라이브 백업을 돌리지 않습니다.');
  if (key === 'POST draft') {
    const ex = demoBase.draft_example;
    if (ex) return clone(ex);
    throw new ApiError(503, '시안에는 AI 초안 예시가 없습니다.');
  }
  if (key === 'POST sns') {
    const ex = demoBase.sns_example;
    if (ex && ex.id === body.id) return { ...clone(ex), left: 49, limit: 50 };
    throw new ApiError(503, '시안에서는 AI 제안 예시를 한 건만 보여 드립니다.', { demo_only: ex?.id || null });
  }
  throw new ApiError(404, '시안에서는 쓸 수 없는 기능입니다.');
}
// 사이트 그림 주소. 시안에서 올린 사진은 이 브라우저에 둔 그림을 보인다. 운영에서 아직 배포되지 않은 그림은 저장소에서 읽는다(참고 4·5: head·sig 전달)
const imageUrl = p => (DEMO && demoBase?.sharedImages?.[p]) || '../' + p;
function siteImg(p, alt, ref = null, head = null, sig = null) {
  const kept = DEMO ? overlay().images?.['public/' + p] : null;
  const src = picUrl(p) || (typeof kept === 'string' ? kept : imageUrl(p));
  const raw = () => 'api/raw?path=' + encodeURIComponent('public/' + p) + (ref ? '&ref=' + encodeURIComponent(ref) : '') + (ref && head ? '&head=' + encodeURIComponent(head) : '') + (ref && head && sig ? '&sig=' + encodeURIComponent(sig) : '');
  return h('img', { src, alt, loading: 'lazy', onerror: async e => {
    const el = e.target;
    if (el.dataset.raw) return;
    el.dataset.raw = '1';
    // 다른 창에서 방금 올린 그림은 이 브라우저의 보관함에서, 운영에서 아직 배포되지 않은 그림은 저장소에서 읽는다
    const url = await findUrl(p);
    if (url) el.src = url; else if (!DEMO) el.src = raw();
    // 시안에는 어디에도 싣지 않은 사진의 파일을 넣지 않는다
    else el.closest('.pic-img, .ph-pic')?.replaceChildren(h('p', { class: 'ph-wait', text: '시안에는 이 사진의 그림을 넣지 않았습니다' }));
  } });
}
// 사진 이름 하나를 작은 그림으로. 크기 갈래를 뺀 이름(img/drive/…), 갈래가 든 이름(photos/…-960.webp), 파일 하나뿐인 이름(img/story-1.webp)이 있다
const smallOf = p => /\.\w+$/.test(p) ? /^img\/up\//.test(p) || /-(?:960|1440)\.webp$/.test(p) ? p.replace(/(?:-(?:480|960|1440))?\.webp$/, '-480.webp') : p : p + '-480.webp';
const isPic = v => typeof v === 'string' && (IMG.test(v) || /^img\/(?:drive|ig|rec|web|fb|up)\/[a-z0-9-]+$/.test(v));

// ---------- 시작과 주소 ----------
async function start() {
  if (DEMO) {
    document.querySelectorAll('[data-demo-only]').forEach(el => { el.hidden = false; });
    $('[data-demo-reset]').addEventListener('click', async e => {
      const btn = e.currentTarget;
      if (await askBox({ title: '처음으로 돌릴까요?', text: '이 브라우저에 저장한 글과 자동 보관한 글이 모두 지워집니다.', action: '처음으로 돌리기', opener: () => btn, inView: false }) !== 'yes') return;
      // 떠나는 동안 지금 화면의 글을 다시 보관하거나 떠날지 묻지 않게 먼저 끝낸다(Codex v8n 중간 1)
      endForm();
      try {
        localStorage.removeItem(DEMO_KEY);
        localStorage.removeItem(LEGACY_CLEARED_KEY);
        localStorage.removeItem(CLEARED_GEN_KEY);
        localStorage.removeItem(DISCARDED_KEY);
        for (const k of Object.keys(localStorage)) if (k.startsWith(DRAFT_PREFIX) || k.startsWith(PICKED_PRE)) localStorage.removeItem(k);
        localStorage.removeItem(PICKS_PRE + 'demo');
      } catch { /* 막힌 저장소 */ }
      await clearPics().catch(() => {});
      location.reload();
    });
  }
  $('[data-demo-export]')?.addEventListener('click', e => exportDemo(e.currentTarget));
  try { S.me = await api('GET', 'me'); }
  catch (e) { errorView(e, () => location.reload()); return; }
  setAdminMark(true);
  $('[data-who]').textContent = DEMO ? '시안 데모' : `${S.me.name || S.me.email} · ${S.me.role_name}`;
  if (!isAdmin()) document.querySelectorAll('[data-admin-only]').forEach(el => { el.hidden = true; });
  let gone = 0;
  try { gone = await initDrafts(); } catch { draftStore.setNamespace(null); pickedKey = null; }
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(PICKS_PRE) && k !== picksKey()) localStorage.removeItem(k); } catch { /* 막힌 저장소 */ }
  await initPics(meId()).catch(() => {}); // 못 열면 사진을 올릴 때 까닭을 알린다
  if (gone) toast(`이 브라우저에 다른 계정으로 고치다 남긴 내용 ${gone}건을 지웠습니다. 자동 보관은 계정마다 따로 둡니다.`);
  const out = $('[data-logout]');
  if (out && !DEMO) { out.hidden = false; out.addEventListener('click', logout); }
  window.addEventListener('hashchange', () => route(true));
  // 떠나거나 가려지는 순간 고치던 내용을 바로 보관한다(A3)
  window.addEventListener('pagehide', flushDraft);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDraft(); });
  window.addEventListener('beforeunload', e => { flushDraft(); if (mustAsk()) { e.preventDefault(); e.returnValue = ''; } });
  // 다른 창에서 로그아웃하거나 자동 보관을 지웠다: 열려 있던 안내 상자를 걷고 상태 줄도 사실대로 바꾼다(참고 1·N41·N54)
  window.addEventListener('storage', e => {
    if (e.key?.startsWith(DRAFT_PREFIX)) return syncHomeDrafts();
    if (e.key === CLEARED_GEN_KEY || e.key === null) {
      S.banner?.clearAll();
      S.session?.onStorageClear({ busy: !!S.busy });
      unsaved();
      stateText();
      if (!loggedOut()) toast('다른 창에서 자동 보관을 지웠습니다.');
      return;
    }
    if (e.key !== LOGOUT_KEY || !loggedOut()) return;
    clearTimeout(draftTimer);
    draftStore.clearMine();
    clearPicked();
    S.banner?.clearAll();
    S.session?.onStorageLogout();
    unsaved();
    stateText();
    toast('다른 창에서 로그아웃했습니다. 이 창에서 고치는 내용은 이 브라우저에 보관하지 않습니다.');
  });
  // 열린 화면은 그대로 두고(지금 고치는 폼이 S.data를 쓴다) 다음에 쪽을 열 때 새로 읽는다
  if (DEMO) window.addEventListener('storage', e => { if (e.key === DEMO_KEY) { if (S.data) S.data.stale = true; toast('다른 창에서 시안 내용을 바꿨습니다. 같은 기록이나 쪽을 저장하면 바뀐 곳을 나란히 보여 드립니다.'); } });
  route();
}
// 로그아웃: 이 계정의 자동 보관과 사진 기억을 지우고 Cloudflare Access 로그아웃 주소로 간다.
// 묻는 사이 다른 창이 남긴 글도 가리지 않고 지금 있는 것을 모두 지운다(N75)
async function logout() {
  if (mustAsk() && await askBox({ title: '로그아웃할까요?', text: '저장하지 않은 내용이 있습니다. 로그아웃하면 이 브라우저의 자동 보관도 지웁니다.', action: '로그아웃', opener: () => $('[data-logout]'), inView: false }) !== 'yes') return;
  clearTimeout(draftTimer);
  draftStore.clearMine();
  bumpClearGen();
  draftStore.markLoggedOut();
  clearPicked();
  clearPicks();
  await clearPics().catch(() => {});
  setAdminMark(false);
  endForm();
  location.href = '/cdn-cgi/access/logout';
}
// 첫 화면 목록. 서버가 목록을 처음 만들 때는 여러 번에 나눠 만든다({ partial }). quiet: true면 화면을 덮지 않고 자료만 채운다(N35)
async function load(force = false, { quiet = false } = {}) {
  if (S.data && !S.data.stale && !force) return S.data;
  const here = S.view;
  const msg = quiet ? null : h('p', { class: 'muted', role: 'status', text: '내용을 불러오는 중입니다…' });
  if (msg) main.replaceChildren(msg);
  let last = -1;
  for (let i = 0; i < 60; i++) {
    const d = await api('GET', 'data');
    if (!d.partial) {
      S.data = d;
      if (S.view !== here) return null;
      if (d.orphan_warn) toast(d.orphan_warn);
      return d;
    }
    if (S.view !== here) return null;
    if (msg) msg.textContent = `기록 목록을 만드는 중입니다(${d.done}/${d.total}). 바뀐 곳만 새로 읽습니다…`;
    // 큰 폴더를 나눠 읽는 동안이나 KV가 늦게 보일 때는 잠깐 쉬었다 다시 부른다
    if (d.done <= last) await new Promise(r => setTimeout(r, 250));
    if (S.view !== here) return null;
    last = d.done;
  }
  throw new ApiError(503, '기록 목록을 다 만들지 못했습니다. 잠시 뒤 다시 열어 주세요.', { retry: true });
}
// 표지를 지우거나 바꾸는 저장·승인 전에 서버의 KV 목록 값이 비어 있지 않게 미리 채운다(N19·후속 7 N21·참고 1·후속 8 참고 6).
// 서버 KV를 채우는 것이 목적이므로 응답은 버리고 S.data는 바꾸지 않는다(화면이 들고 있는 목록 객체가 어긋나지 않게).
// 전체 8초 기한 안에서 partial이 끝날 때까지 부르며(안전 상한 20번), 기한이나 상한을 넘으면 저장은 진행하되 표지 확인을 못 할 수 있다고 알린다.
const WARM_DEADLINE = 8_000, WARM_MAX_TRIES = 20;
async function warmList() {
  if (DEMO) return { ok: true };
  const deadline = Date.now() + WARM_DEADLINE;
  try {
    let last = -1;
    for (let i = 0; i < WARM_MAX_TRIES; i++) {
      const left = deadline - Date.now();
      if (left <= 0) return { ok: false, reason: 'timeout' };
      const d = await api('GET', 'data', undefined, { timeout: left });
      if (!d.partial) return { ok: true };
      if (i + 1 < WARM_MAX_TRIES && d.done <= last) {
        const wait = Math.min(250, deadline - Date.now());
        if (wait <= 0) return { ok: false, reason: 'timeout' };
        await new Promise(r => setTimeout(r, wait));
      }
      last = d.done;
    }
    return { ok: false, reason: 'limit' };
  } catch (e) {
    return { ok: false, reason: e?.extra?.timeout ? 'timeout' : 'error' };
  }
}
const VIEWS = { hero: viewHero, home: viewHome, records: viewRecords, record: viewRecord, new: viewNew, pages: viewPages, page: viewPage, sns: viewSns, proposals: viewProposals, proposal: viewProposal, fix: viewFix, people: viewPeople, backup: viewBackup, photos: viewPhotos, deleted: viewDeleted, delete: viewDelete };
const TAB = { deleted: 'records', delete: 'records', record: 'records', new: 'records', page: 'pages', proposal: 'proposals', fix: 'proposals' };
async function route(byHash) {
  const hash = decodeURIComponent(location.hash.slice(1)) || 'home';
  if (hash === S.hash && byHash) return;
  openAsk?.leave();
  if (hash !== S.hash && mustAsk()) {
    // 묻기 전에 먼저 보관한다. 실제로 남겼는지 세션 한 곳(isPersisted)에서 판정하고, 못 남겼으면 사라진다고 사실대로 말한다(규칙 3)
    clearTimeout(draftTimer);
    const q = S.session
      ? S.session.leavePrompt({ busy: !!S.busy, busyAction: S.busyAction, uploading: !!S.uploading })
      : [S.uploading ? '올리던 사진은 남지 않습니다.' : S.busy ? (S.busyAction === 'revert' ? '되돌리는 중입니다.' : '저장하는 중입니다.') : '저장하지 않은 내용이 있습니다.', '이 화면을 떠날까요?'].filter(Boolean).join(' ');
    stateText();
    if (!confirm(q)) { history.replaceState(null, '', '#' + S.hash); return; }
  }
  endForm();
  S.jump = null;
  S.hash = hash; S.view++;
  const here = S.view;
  const [name, ...rest] = hash.split('/');
  const view = VIEWS[name] || viewHome;
  const tab = TAB[name] || name;
  document.querySelectorAll('[data-tab]').forEach(a => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (['people', 'backup'].includes(name) && !isAdmin()) { show(problemsBox('관리자만 볼 수 있는 화면입니다.')); return; }
  // 후속 10 참고 4: 다음 화면을 불러오는 동안 앞 화면의 입력 칸이 그대로 남아 입력을 받지 않도록 바로 비우고 상태를 보인다(S.flash는 유지)
  main.replaceChildren(h('p', { class: 'muted', role: 'status', text: '불러오는 중입니다…' }));
  try { await view(rest.join('/')); }
  catch (e) { if (S.view === here) errorView(e, () => { S.hash = ''; route(); }); return; }
  if (S.view !== here) return;
  window.scrollTo(0, 0);
  const jump = S.jump; S.jump = null;
  if (byHash) main.focus({ preventScroll: true });
  jump?.();
}
const reroute = () => { S.hash = ''; route(); };

// 저장 뒤 알림. 관리자는 커밋 링크와 반영 시간, 편집자는 제안 안내
// again: 돌려받은 제안을 고쳐 같은 제안으로 다시 보냈을 때. cleanup === false: 승인했지만 제안 브랜치를 지우지 못했을 때(L10)
// warn: 저장은 됐지만 따로 알릴 것(N8. 옮긴 기록의 옛 경로를 적지 못함 등). changed_after: 승인하는 사이 편집자가 제안을 더 고쳐 브랜치를 남김(N1)
const warnLine = res => res?.warn ? h('p', { class: 'small bad-text', role: 'alert', text: res.warn }) : null;
function savedNotice(res, what = '저장했습니다.', { again = false } = {}) {
  if (res.mode === 'proposed') return h('div', { class: 'saved', role: 'status' }, h('b', { text: again ? '제안을 고쳐 다시 보냈습니다.' : '제안으로 보냈습니다.' }), again ? ' 관리자 화면에 "고쳐 보냄"으로 보입니다. ' : ' 관리자가 승인하면 사이트에 반영됩니다. ', res.branch ? h('a', { href: '#proposal/' + res.branch, text: '보낸 제안 보기' }) : null, warnLine(res));
  if (res.mode === 'demo') return h('div', { class: 'saved', role: 'status' }, h('b', { text: '이 브라우저에 저장했습니다.' }), ' 시안이라 사이트는 바뀌지 않습니다.');
  return h('div', { class: 'saved', role: 'status' }, h('b', { text: what }), ' 사이트에는 몇 분 뒤 반영됩니다(보통 1~2분). ', safeUrl(res.commit_url) ? h('a', { href: res.commit_url, target: '_blank', rel: 'noopener', text: 'GitHub에서 커밋 보기' }) : null,
    res.changed_after ? h('p', { class: 'small', text: `승인하는 사이 편집자가 이 제안을 더 고쳐서 제안 브랜치(${res.merged || ''})를 지우지 않고 남겼습니다. 제안 목록에서 확인해 주세요.` })
      : res.cleanup === false ? h('p', { class: 'small', text: `제안 브랜치(${res.merged || ''})는 지우지 못했습니다. 제안 목록에 남아 있으면 GitHub 저장소의 브랜치 화면에서 지워 주세요.` }) : null,
    warnLine(res));
}

// ---------- 첫 화면 ----------
// 보관본이 있는 화면으로 가는 링크. 처리된 제안은 제안 목록에서 사라지므로 여기서 찾아 연다(N57)
function keptLinks(entries) {
  const by = new Map();
  for (const { screen, item } of entries) by.set(screen, [...(by.get(screen) || []), item]);
  if (!by.size) return null;
  const name = (screen, item) => {
    const fix = screen.startsWith('fix/');
    const page = PAGE_FILES[(fix ? screen.split('/').slice(3).join('/').replace(/^content\/|\.json$/g, '') : screen.replace(/^page\//, ''))];
    const what = page || item.state?.r?.title || '제목 없는 기록';
    return screen === 'new' ? `새 기록: ${what}` : fix ? `돌려받은 제안: ${what}` : what;
  };
  return h('ul', { class: 'kept-list' }, [...by].map(([screen, items]) => h('li', {}, h('a', { href: '#' + screen, text: name(screen, items.sort((a, b) => (b.at || 0) - (a.at || 0))[0]) }), items.length > 1 ? ` ${items.length}건` : null)));
}
function snsReminder() {
  const now = new Date();
  const month = now.getFullYear() + '-' + (now.getMonth() + 1);
  const key = 'chajonggwan-sns-month-' + (DEMO ? 'demo' : 'live');
  try { if (localStorage.getItem(key) === month) return null; } catch {}
  const note = h('aside', { class: 'note' },
    h('strong', { text: 'SNS 자료 받을 때입니다' }),
    h('ol', {}, ...[
      '인스타그램이나 페이스북 설정에서 계정 센터 → 내 정보 및 권한 → 내 정보 내보내기를 엽니다.',
      '내보낼 계정을 고르고 "기기로 내보내기"를 누릅니다.',
      '게시물과 기간을 고르고 형식을 JSON으로 바꿉니다. 처음에는 HTML로 되어 있습니다.',
      '내보내기를 요청하고, 준비됐다는 알림이 오면 내려받습니다. 두 계정을 따로 받습니다.'
    ].map(text => h('li', { text }))),
    h('button', { class: 'btn ghost', text: '이번 달은 했어요', onclick: () => {
      try { localStorage.setItem(key, month); note.remove(); }
      catch { toast('이 브라우저에 완료 표시를 저장하지 못했습니다.'); }
    } }));
  return note;
}

async function viewHero() {
  if (!S.me.owner) return show(problemsBox('표지는 주인만 바꿀 수 있습니다.'));
  const here = S.view, path = 'content/profile.json';
  const f = await api('GET', 'file?path=' + encodeURIComponent(path));
  if (here !== S.view) return;
  const old = f.data.hero;
  const wide = siteImg(old.img, old.alt), phone = siteImg(old.img_m, old.alt);
  const [left, top] = old.focus.split(' ').map(parseFloat);
  const slider = value => h('input', { type: 'range', min: 0, max: 100, value, oninput: () => { S.dirty = true; draw(); } });
  const x = slider(left), y = slider(top);
  const focus = () => x.value + '% ' + y.value + '%';
  const draw = () => { wide.style.objectPosition = phone.style.objectPosition = focus(); };
  draw();
  const alt = h('input', { type: 'text', value: old.alt, required: true, oninput: () => { S.dirty = true; } });
  const status = h('div', { role: 'status' });
  let item;
  const pick = h('input', { type: 'file', accept: 'image/*', onchange: async () => {
    const file = pick.files[0];
    if (!file) return;
    pick.disabled = save.disabled = true;
    status.textContent = '사진을 준비하고 있습니다…';
    try {
      const bmp = await openPhoto(file, UPLOAD.hero.full.max);
      try { item = { file, set: await makeSet('hero', bmp) }; } finally { bmp.close?.(); }
      if (here !== S.view) return;
      wide.src = 'data:image/webp;base64,' + item.set.files.full;
      phone.src = 'data:image/webp;base64,' + item.set.files.mobile;
      alt.value = '';
      S.dirty = true;
      status.textContent = '초점을 조절하고 사진 대체글을 적어 주세요.';
    } catch (e) { status.replaceChildren(errorBox(e)); pick.value = ''; }
    finally { pick.disabled = save.disabled = false; }
  } });
  const save = h('button', { class: 'btn', type: 'submit', text: '저장' });
  const fields = h('fieldset', { class: 'hero-fields' },
    h('label', {}, '사진 고르기', pick),
    h('div', { class: 'hero-previews' },
      h('div', {}, '넓은 화면', h('div', { class: 'hero-wide' }, wide, h('strong', { text: f.data.name }))),
      h('div', {}, '휴대폰', phone)),
    h('label', {}, '가로 초점', x), h('label', {}, '세로 초점', y),
    h('label', {}, '사진 대체글', alt), status, row(save, h('a', { class: 'btn ghost', href: '#home', text: '취소' })));
  show(h('h1', { text: '표지 사진 바꾸기' }), h('form', { onsubmit: async e => {
    e.preventDefault();
    if (S.busy || save.disabled) return;
    fields.disabled = true; S.busy = 1;
    try {
      status.textContent = '저장하고 있습니다…';
      const hero = item ? (await upload('hero', item)).ticket : null;
      if (here !== S.view) return;
      const content = { ...f.data, hero: { ...old, alt: alt.value.trim(), focus: focus() } };
      const res = await api('POST', 'save', { path, sha: f.sha, content, hero });
      if (here !== S.view) return;
      S.data = null; S.dirty = false; S.flash = savedNotice(res); go('home');
    } catch (e) { status.replaceChildren(errorBox(e)); }
    finally { fields.disabled = false; if (here === S.view) S.busy = 0; }
  } }, fields));
}

function homeDrafts() {
  // 이 계정이 이 브라우저에 남긴 자동 보관(L10: 단추로 지운다. 세대 번호를 올려 늦은 응답·다른 창이 되살리지 못하게 한다)
  const entries = draftStore.listAll();
  const kept = entries.length;
  const unreadable = draftStore.hasUnreadableLegacy();
  const keptBox = kept || unreadable ? h('div', { class: 'note draft', role: 'status', 'data-home-drafts': true },
    kept ? h('p', { text: `이 브라우저에 저장하지 않고 남긴 내용이 ${kept}건 있습니다. 그 화면을 다시 열면 되살릴 수 있습니다.` }) : null,
    unreadable ? h('p', { text: '읽을 수 없는 옛 보관본이 있습니다. "자동 보관 지우기"를 누르면 이 브라우저에 보관한 글을 모두 지웁니다.' }) : null,
    keptLinks(entries),
    h('button', { class: 'btn small ghost', type: 'button', text: '자동 보관 지우기', onclick: async () => {
      const expected = draftStore.snapshotMine();
      const count = draftStore.countMine();
      const button = () => $('[data-home-drafts] > .btn', main);
      const answer = await askBox({
        ...(count
          ? { title: '이 브라우저에 내 계정으로 자동 보관한 글을 모두 지울까요?', text: `목록의 ${count}건을 지웁니다. 읽을 수 없는 옛 보관본이 있으면 함께 지웁니다. 지우면 되살릴 수 없습니다.` }
          : { title: '이 브라우저에 남은 내 옛 보관본을 지울까요?', text: '읽을 수 없는 글이며 지우면 되살릴 수 없습니다.' }),
        action: '지우기', opener: button,
        changed: () => !same([...draftStore.snapshotMine()].sort(), [...expected].sort())
      });
      if (answer === 'no') return;
      if (answer === 'changed' || draftStore.clearMine(expected) === -1) {
        refreshHomeDrafts();
        settleFocus(button());
        return draftsChanged();
      }
      const genRes = bumpClearGen();
      refreshHomeDrafts();
      settleFocus(button());
      toast(genRes.ok
        ? '자동 보관을 지웠습니다.'
        : '이 브라우저의 자동 보관은 지웠지만, 다른 창에 알리는 표시를 쓰지 못했습니다. 다른 창이 열려 있다면 새로 고쳐 주세요.');
    } })) : h('div', { hidden: true, 'data-home-drafts': true });
  return keptBox;
}
function refreshHomeDrafts() {
  $('[data-home-drafts]', main)?.replaceWith(homeDrafts());
}
// 다른 창이 보관본을 바꾸면 첫 화면의 목록도 맞춘다. 보이는 글이 그대로면 다시 그리지 않는다
function syncHomeDrafts() {
  const cur = $('[data-home-drafts]', main);
  if (!cur) return;
  const next = homeDrafts();
  if (next.textContent === cur.textContent) return;
  const focused = cur.contains(document.activeElement);
  cur.replaceWith(next);
  if (focused) settleFocus($('.btn', next));
}

async function viewHome() {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  const hidden = d.records.filter(r => r.data.hidden).length;
  draftStore.migrateLegacy();
  show(
    h('div', { class: 'head' }, h('h1', { text: DEMO ? '관리자 페이지 시안' : S.me.name ? `${S.me.name} 님` : '안녕하세요' })),
    S.me.owner ? h('p', {}, h('a', { class: 'btn', href: '#hero', text: '표지 사진 바꾸기' })) : null,
    snsReminder(),
    DEMO ? h('p', { class: 'note', text: '공개된 내용으로 만든 시안입니다. 숨긴 기록과 이메일 같은 개인 정보는 넣지 않았습니다. 고쳐 보거나 저장해도 이 브라우저에만 남고 사이트는 바뀌지 않습니다.' }) : null,
    DEMO ? h('div', { class: 'box' }, h('h2', { text: '고친 내용 보내기' }), h('p', { class: 'small', text: '고치고 저장한 글과 올린 사진을 파일 하나로 내려받습니다. 이 파일을 사이트를 만드는 쪽에 보내 주시면 원본에 넣습니다. 다른 기기나 브라우저에서 고친 것은 들어 있지 않습니다.' }), row(h('button', { class: 'btn', type: 'button', text: '고친 내용 한 파일로 내려받기', onclick: e => exportDemo(e.currentTarget) }))) : null,
    DEMO ? null : h('p', {}, isAdmin() ? '저장하면 바로 저장소에 들어가고 1~2분 뒤 사이트에 실립니다.' : '편집자가 저장하면 편집 제안이 됩니다. 관리자가 승인하면 사이트에 실립니다.'),
    h('p', { class: 'muted small', text: `기록 ${d.records.length}건${hidden ? `(숨김 ${hidden}건 포함)` : ''} · 쪽 글 ${Object.keys(d.files).length}개 · 사진 현장 ${d.photos.length}곳` }),
    d.broken?.length ? problemsBox(isAdmin() ? '읽지 못한 파일이 있습니다. 저장소에서 고쳐 주세요.' : '읽지 못한 파일이 있습니다. 관리자에게 알려 주세요.', d.broken) : null,
    d.misplaced?.length ? problemsBox(misplacedTitle(d.misplaced), d.misplaced) : null,
    homeDrafts(),
    row(
      h('a', { class: 'btn main', href: '#new', text: '새 소식 쓰기' }),
      h('a', { class: 'btn', href: '#records', text: '소식 찾기' }),
      h('a', { class: 'btn ghost', href: '#pages', text: '쪽 글 고치기' }),
      h('a', { class: 'btn ghost', href: '#photos', text: '사진 포트폴리오 고르기' }),
      h('a', { class: 'btn ghost', href: '#sns', text: 'SNS 제안 받기' }),
      isAdmin() ? h('a', { class: 'btn ghost', href: '#backup', text: '전체 JSON 받기' }) : null),
    isAdmin() ? setupBox() : null);
}
// 설정 점검: 운영에 필요한 설정이 맞는지 항목마다 보이고 고치는 법을 붙인다(값은 보이지 않는다)
function setupBox() {
  const here = S.view;
  let seq = 0;
  const box = h('section', { class: 'box setup-box', 'aria-labelledby': 'setup-h' }, h('h2', { id: 'setup-h', text: '설정 점검' }));
  if (DEMO) { box.append(h('p', { class: 'note demo-note', text: '시안에서는 설정을 점검하지 않습니다. 운영에서는 Cloudflare와 GitHub 설정이 맞는지 여기서 항목마다 봅니다.' })); return box; }
  const out = h('div', { 'aria-live': 'polite' }), again = h('button', { class: 'btn small ghost', type: 'button', text: '다시 점검' });
  const run = async () => {
    const mySeq = ++seq;
    again.disabled = true;
    out.replaceChildren(h('p', { class: 'muted', text: '점검하는 중입니다…' }));
    try {
      const res = await api('GET', 'setup');
      if (S.view !== here || mySeq !== seq) return;
      const mark = ok => ok === true ? ['ok', '✓', '됨'] : ok === false ? ['bad', '✕', '안 됨'] : ['unk', '?', '확인 못 함'];
      const bad = res.items.filter(it => it.ok === false).length;
      out.replaceChildren(
        h('p', { class: bad ? 'small bad-text' : 'small', text: bad ? `고칠 설정이 ${bad}개 있습니다.` : '필요한 설정이 모두 맞습니다.' }),
        h('ul', { class: 'setup' }, res.items.map(it => { const [c, m, w] = mark(it.ok); return h('li', { class: c }, h('span', { class: 'mark', 'aria-hidden': 'true', text: m }), h('div', {}, h('b', {}, h('span', { class: 'vh', text: w + ': ' }), it.label), h('span', { class: 'd', text: it.detail }), it.fix ? h('span', { class: 'fix', text: '고치는 법: ' + it.fix }) : null)); })),
        h('p', { class: 'muted small', text: `점검한 때: ${when(res.checked_at)}` }));
    } catch (e) { if (S.view === here && mySeq === seq) out.replaceChildren(errorBox(e, run)); }
    finally { if (S.view === here && mySeq === seq) again.disabled = false; }
  };
  again.addEventListener('click', run);
  box.append(h('p', { class: 'muted small', text: '관리자 페이지 설정이 맞는지 확인합니다. 비밀값은 있는지만 검사하고 값은 보여 주지 않습니다.' }), out, again);
  run();
  return box;
}

// ---------- 기록 찾기 ----------
async function viewRecords() {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  const f = S.filter;
  const years = [...new Set(d.records.map(r => String(r.data.date).slice(0, 4)))].sort().reverse();
  const list = h('ul', { class: 'list' }), count = h('p', { class: 'count', role: 'status' }), more = h('button', { class: 'btn ghost more', type: 'button', text: '더 보기' });
  const draw = () => {
    const q = f.q.trim().toLowerCase();
    const hits = d.records.filter(({ data: r }) =>
      (!f.year || String(r.date).startsWith(f.year)) && (!f.kind || r.kind === f.kind) &&
      (!f.show || f.show === stateOf(r)) &&
      (!q || [r.title, r.org, ...(r.orgs || []), r.id, r.outlet].some(x => String(x || '').toLowerCase().includes(q))));
    count.textContent = hits.length ? `${hits.length}건` : '0건. 맞는 기록이 없습니다. 찾는 말이나 조건을 바꿔 보세요.';
    list.replaceChildren(...hits.slice(0, f.n).map(({ data: r }) => h('li', { class: 'rec-row' }, h('a', { class: 'item', href: '#record/' + r.id },
      h('span', { class: 'm', text: `${dot(r.date)} · ${r.kind || ''} · ${r.org || ''}` }),
      h('span', { class: 't' }, r.title || '(제목 없음)', r.hidden ? h('span', { class: 'tag hid', text: r.deleted_at ? '삭제함' : '숨김' }) : null)), deleteBtn(r))));
    more.hidden = hits.length <= f.n;
  };
  more.addEventListener('click', () => { f.n += 40; draw(); });
  const sel = (key, label, opts) => h('select', { 'aria-label': label, value: f[key], onchange: e => { f[key] = e.target.value; f.n = 40; draw(); } }, opts.map(([v, t]) => h('option', { value: v, text: t })));
  show(
    h('div', { class: 'head' }, h('h1', { text: '소식' }), row(h('a', { class: 'btn main', href: '#new', text: '새 소식 쓰기' }), h('a', { class: 'btn ghost', href: '#deleted', text: `삭제한 글${d.records.some(r => r.data.deleted_at) ? ` ${d.records.filter(r => r.data.deleted_at).length}` : ''}` }))),
    d.misplaced?.length ? problemsBox(misplacedTitle(d.misplaced), d.misplaced) : null,
    h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: '제목, 단체, id로 찾기', 'aria-label': '소식 찾기', value: f.q, oninput: e => { f.q = e.target.value; f.n = 40; draw(); } }),
      sel('year', '연도', [['', '모든 연도'], ...years.map(y => [y, y + '년'])]),
      sel('kind', '분류', [['', '모든 분류'], ...KINDS.map(k => [k, k])]),
      sel('show', '공개 상태', [['', '모든 상태'], ['shown', '사이트에 있는 글'], ['deleted', '삭제한 글'], ['hidden', '전부터 숨긴 글']])),
    count, list, more);
  draw();
}

// ---------- 소식 글 삭제와 되살리기 ----------
// 삭제는 글을 사이트에서만 내린다(rules.js markDeleted). '삭제한 글'에서 되살리거나, 거기서만 완전히 지운다
const stateOf = r => r.deleted_at ? 'deleted' : r.hidden ? 'hidden' : 'shown';
const recTitle = r => `"${r.title || '제목 없는 글'}"(${dot(r.date)})`;
// on: true면 삭제, false면 되살리기. 끝나면 done(res)를 부른다. 그사이 글이 바뀌었으면(409) 최신 글로 다시 묻는다
async function setDeleted(r, on, btn, done, { ask = true, why = '' } = {}) {
  const here = S.view, word = on ? '삭제' : '되살리기';
  if (S.busy) return;
  if (ask && await askBox({ title: on ? '이 글을 삭제할까요?' : '이 글을 되살릴까요?', opener: () => (btn?.isConnected ? btn : main), action: word,
    text: `${why}${recTitle(r)} ${on ? '글이 사이트와 소식 목록에서 내려갑니다. "삭제한 글"에서 언제든 되살릴 수 있습니다.' : '글이 사이트와 소식 목록에 다시 실립니다.'}${mustAsk() ? ' 이 화면에서 고치고 저장하지 않은 내용은 들어가지 않습니다.' : ''}` }) !== 'yes') return;
  if (S.view !== here) return;
  const st = $('.savebar .state');
  S.busy = 1; S.busyAction = 'save'; if (btn) btn.disabled = true;
  if (st) st.textContent = '처리하는 중입니다…';
  const free = () => { S.busy = 0; S.busyAction = ''; if (btn) btn.disabled = false; };
  try {
    const path = S.data?.records.find(x => x.data.id === r.id)?.path;
    const f = path ? await api('GET', 'file?path=' + encodeURIComponent(path)) : null;
    if (!f) throw new ApiError(404, '글을 찾지 못했습니다. 목록을 새로 불러와 주세요.');
    const res = await api('POST', 'save', { path, sha: f.sha, content: on ? markDeleted(f.data, today()) : markRestored(f.data) });
    if (res.mode !== 'proposed') putRow(S.data, { path, sha: res.sha, data: res.content });
    free();
    if (S.view !== here) { toast(`${r.title}: ${on ? '삭제했습니다.' : '되살렸습니다.'}`); return; }
    done(res);
  } catch (e) {
    free();
    if (S.view !== here) { toast(`${word}하지 못했습니다: ${e.message}`); return; }
    if (st) st.textContent = `${word}하지 못했습니다`;
    const again = () => { main.querySelector(':scope > .problems.del-err')?.remove(); setDeleted(r, on, btn, done, { why: e.status === 409 ? '그사이 이 글이 바뀌었습니다. 바뀐 글을 그대로 두고 진행합니다. ' : '' }); };
    main.querySelector(':scope > .problems.del-err')?.remove();
    const box = errorBox(e, e.status === 409 ? null : again, e.status === 409 ? row(h('button', { class: 'btn small main', type: 'button', text: `최신 글로 다시 ${word}`, onclick: again })) : null);
    box.classList.add('del-err'); main.prepend(box); box.scrollIntoView({ block: 'center' });
  }
}
// 끝난 뒤의 알림. 바로 되돌릴 수 있게 되살리기 단추를 붙인다
function deletedNotice(r, on, res) {
  if (res.mode === 'proposed') return savedNotice(res);
  const box = h('div', { class: 'saved', role: 'status', tabindex: '-1' }, h('b', { text: `${recTitle(r)} 글을 ${on ? '삭제했습니다.' : '되살렸습니다.'}` }), res.mode === 'demo' ? ' 시안이라 이 브라우저에만 저장됩니다. ' : ' 사이트에는 몇 분 뒤 반영됩니다(보통 1~2분). ',
    on ? h('button', { class: 'btn small', type: 'button', text: '되살리기', onclick: e => setDeleted(r, false, e.currentTarget, x => { S.flash = deletedNotice(r, false, x); reroute(); }, { ask: false }) }) : h('a', { href: '#record/' + r.id, text: '글 열기' }), warnLine(res));
  return box;
}
const afterDelete = (r, on, hash = null) => res => { idle(); S.flash = deletedNotice(r, on, res); if (hash && location.hash.slice(1) !== hash) go(hash); else reroute(); };
const deleteBtn = r => r.hidden
  ? h('button', { class: 'btn small ghost', type: 'button', 'aria-label': `${r.title} 되살리기`, text: '되살리기', onclick: e => setDeleted(r, false, e.currentTarget, afterDelete(r, false)) })
  : h('button', { class: 'btn small ghost', type: 'button', 'aria-label': `${r.title} 삭제`, text: '삭제', onclick: e => setDeleted(r, true, e.currentTarget, afterDelete(r, true)) });
async function purgeRecord(rec, btn) {
  const here = S.view, r = rec.data;
  if (S.busy || await askBox({ title: '완전히 지울까요?', opener: () => (btn.isConnected ? btn : main), action: '완전히 지우기', text: `${recTitle(r)} 글과 이 글에 올린 사진을 지웁니다. 되살릴 수 없습니다. 이 글에 붙은 사진 현장은 "사진"에 남습니다.` }) !== 'yes' || S.view !== here) return;
  S.busy = 1; btn.disabled = true;
  try {
    const res = await api('POST', 'purge', { path: rec.path, sha: rec.sha });
    S.busy = 0;
    S.data.records = S.data.records.filter(x => x.path !== rec.path);
    if (S.view !== here) { toast(`${r.title}: 완전히 지웠습니다.`); return; }
    S.flash = h('div', { class: 'saved', role: 'status' }, h('b', { text: `${recTitle(r)} 글을 완전히 지웠습니다.` }), warnLine(res)); reroute();
  } catch (e) {
    S.busy = 0; btn.disabled = false;
    if (S.view !== here) { toast('지우지 못했습니다: ' + e.message); return; }
    main.querySelector(':scope > .problems.del-err')?.remove();
    const box = errorBox(e, e.status === 409 ? null : () => { box.remove(); purgeRecord(rec, btn); }, e.status === 409 ? row(h('button', { class: 'btn small main', type: 'button', text: '목록 새로 불러오기', onclick: () => { S.data.stale = true; reroute(); } })) : null);
    box.classList.add('del-err'); main.prepend(box); box.scrollIntoView({ block: 'center' });
  }
}
async function viewDeleted() {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  const list = d.records.filter(r => r.data.deleted_at).sort((a, b) => String(b.data.deleted_at).localeCompare(String(a.data.deleted_at)));
  const old = d.records.filter(r => r.data.hidden && !r.data.deleted_at).length;
  show(back('records', '소식'), h('div', { class: 'head' }, h('h1', { text: '삭제한 글' })),
    h('p', { class: 'muted', text: '삭제한 글은 사이트에 나오지 않습니다. 되살리면 전과 같은 자리에 다시 실립니다.' }),
    DEMO ? h('label', { class: 'note' }, '이전에 내린 글 검토하기 · 별도로 받은 소식-복구.json을 선택하세요. 이 탭에서만 열립니다. ',
      h('input', { type: 'file', accept: '.json', onchange: async e => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const items = JSON.parse(await file.text());
          if (!Array.isArray(items) || !items.length || items.some(r =>
            r.hidden !== true || typeof r.title !== 'string' ||
            !/^\d{4}-[a-z0-9-]+$/.test(r.id) || !/^\d{4}-\d\d(-\d\d)?$/.test(r.date))) throw Error();
          const seen = new Set(demoBase.records.map(r => r.data.id));
          for (const r of items) {
            if (seen.has(r.id)) continue;
            seen.add(r.id);
            demoBase.records.push({ path: 'content/records/' + r.date.slice(0,4) + '/' + r.id + '.json', sha: null, data: r });
          }
          S.data.stale = true;
          reroute();
        } catch { e.target.value = ''; alert('소식 복구 파일을 확인해 주세요.'); }
      } })) : null,
    list.length ? h('ul', { class: 'list' }, list.map(rec => h('li', { class: 'rec-row' }, h('a', { class: 'item', href: '#record/' + rec.data.id }, h('span', { class: 'm', text: `${dot(rec.data.date)} · ${rec.data.kind || ''} · ${dot(rec.data.deleted_at)} 삭제` }), h('span', { class: 't', text: rec.data.title || '(제목 없음)' })),
      h('span', { class: 'row' }, deleteBtn(rec.data), isAdmin() ? h('button', { class: 'btn small bad', type: 'button', 'aria-label': `${rec.data.title} 완전히 지우기`, text: '완전히 지우기', onclick: e => purgeRecord(rec, e.currentTarget) }) : null)))) : h('p', { text: '삭제한 글이 없습니다.' }),
    old ? h('p', { class: 'small muted' }, `전부터 숨긴 글 ${old}건도 소식에서 열어 보고 되살릴 수 있습니다. `, h('a', { class: 'tap-link', href: '#records', text: '소식에서 찾기', onclick: () => { S.filter = { ...S.filter, show: 'hidden', n: 40 }; } })) : null);
}
// 공개 게시글의 '삭제' 단추가 여는 화면. 바로 지우지 않고 제목을 보이고 묻는다
async function viewDelete(id) {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  const r = d.records.find(x => x.data.id === id)?.data;
  if (!r) { show(back('records', '소식'), problemsBox('글을 찾지 못했습니다: ' + id)); return; }
  const btn = deleteBtn(r);
  show(back('records', '소식'), h('div', { class: 'head' }, h('h1', { text: r.deleted_at ? '삭제한 글입니다' : r.hidden ? '숨긴 글입니다' : '글 삭제' })), h('p', {}, h('b', { text: r.title }), ` · ${dot(r.date)} · ${r.kind || ''}`),
    r.hidden ? null : h('p', { class: 'muted', text: '삭제하면 사이트와 소식 목록에서 내려가고, "삭제한 글"에서 되살릴 수 있습니다.' }), row(btn, h('a', { class: 'btn small ghost', href: '#record/' + id, text: '글 고치기' })));
  if (btn && !r.hidden) S.jump = () => btn.click();
}

// ---------- 서버가 알려 준 문제를 칸 옆에 붙인다 ----------
function markFields(root, problems, keyOf) {
  root.querySelectorAll('.ferr').forEach(x => x.remove());
  root.querySelectorAll('[aria-invalid]').forEach(x => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby'); });
  let first = null;
  problems.forEach((p, i) => {
    const k = keyOf(p);
    const w = k ? [...root.querySelectorAll('[data-key]')].find(x => x.dataset.key === k) : null;
    if (!w) return;
    const id = 'ferr-' + i;
    w.append(h('p', { class: 'ferr', id, text: isBadCharMsg(p) ? prettyProblem(p) : p }));
    for (let d = w.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    const inp = w.querySelector('input, select, textarea');
    if (inp) { inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', id); first = first || inp; }
  });
  return first;
}
const RECORD_KEY = { post: 'body', 'post.body': 'body', 'post.result': 'result', 'post.sources': 'sources', 'post.images': 'images', id: null };
const recordKeyOf = p => { const m = String(p).match(/^([a-z_]+(?:\.[a-z_]+)?)/); return m ? (m[1] in RECORD_KEY ? RECORD_KEY[m[1]] : m[1].split('.')[0]) : null; };
const pageKeyOf = p => { const i = String(p).indexOf(': '); return i > 0 ? p.slice(0, i) : null; };

// ---------- 그사이 다른 사람이 고쳤을 때: 최신과 내 수정을 나란히 ----------
function flat(v, pre = '', out = new Map()) {
  if (v && typeof v === 'object') {
    const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v);
    if (!entries.length) out.set(pre, Array.isArray(v) ? '[]' : '{}');
    // _i는 시안 데모가 항목마다 붙인 원본 자리 번호라 보이지 않는다
    for (const [k, x] of entries) if (k !== '_i') flat(x, pre === '' ? String(k) : `${pre}.${k}`, out);
  } else out.set(pre, v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v));
  return out;
}
const niceKey = k => k.split('.').map(p => /^\d+$/.test(p) ? `${Number(p) + 1}번` : labelOf(p)).join(' › ');
const sameContentAsLatest = (latestData, mine) => {
  const a = flat(latestData || {}), b = flat(mine || {});
  return ![...new Set([...a.keys(), ...b.keys()])].some(k => a.get(k) !== b.get(k));
};
// mine: 저장을 누를 때 보낸 글. edited: 보낸 뒤에 고친 칸이 있는가. 다시 얹을 때는 단추를 누르는 순간 화면의 글을 쓴다(N52)
function conflictBox(message, latest, mine, { edited = false, photosChanged = false, onReapply, onReload }) {
  const kids = [h('b', { text: message })];
  if (latest?.data) {
    const a = flat(latest.data), b = flat(mine);
    const keys = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
    kids.push(h('p', { text: '지금 저장소와 내가 고친 부분이 다른 칸입니다. "내 수정 다시 얹어 저장"을 누르면 바꾼 칸만 최신 내용에 반영합니다. 같은 칸을 둘 다 고쳤으면 내 수정이 남습니다.' }));
    if (photosChanged) kids.push(h('p', { class: 'small', text: '고른 사진과 캡션도 함께 다시 저장합니다.' }));
    kids.push(h('p', { class: 'small bad-text conflict-edited', hidden: !edited, text: '저장을 누른 뒤에 고친 칸이 있습니다. 아래 표에는 없지만 "내 수정 다시 얹어 저장"을 누르면 함께 저장합니다.' }));
    kids.push(h('div', { class: 'cmp' }, keys.slice(0, 120).map(k => h('div', { class: 'cmp-row' },
      h('div', { class: 'cmp-k', text: niceKey(k) }),
      h('div', { class: 'cmp-a' }, h('span', { class: 'cmp-l', text: '지금 저장소(최신)' }), h('span', { text: a.has(k) ? a.get(k) : '(없음)' })),
      h('div', { class: 'cmp-b' }, h('span', { class: 'cmp-l', text: '내가 고친 것' }), h('span', { text: b.has(k) ? b.get(k) : '(없음)' }))))));
    kids.push(row(
      h('button', { class: 'btn small main', type: 'button', text: '내 수정 다시 얹어 저장', onclick: onReapply }),
      h('button', { class: 'btn small ghost', type: 'button', text: '최신으로 새로 불러오기(내 수정 버림)', onclick: onReload })));
  } else kids.push(row(h('button', { class: 'btn small ghost', type: 'button', text: '새로 불러오기', onclick: onReload })));
  return h('div', { class: 'problems conflict', role: 'alert' }, kids);
}

// ---------- 고친 이력과 되돌리기 ----------
function historyBox(path, { current, sha, onReverted, hasDraft = null, onStart = null, onLate = null, onFail = null, onBusy = null }) {
  const here = S.view, myForm = S.form;
  const alive = () => S.view === here && S.form === myForm;
  const list = h('ol', { class: 'hist-list' }), msg = h('div', { 'aria-live': 'polite' });
  const more = h('button', { class: 'btn small ghost', type: 'button', text: '더 보기', hidden: true });
  const body = h('div', { class: 'hist-body', hidden: true }, msg, list, more);
  const toggle = h('button', { class: 'btn small ghost', type: 'button', 'aria-expanded': 'false', text: '고친 이력 보기' });
  let page = 0, loaded = false;
  const loadPage = async () => {
    more.disabled = true;
    try {
      const res = await api('GET', `history?path=${encodeURIComponent(path)}&page=${page + 1}`);
      if (!alive()) return;
      if (res.demo) { msg.replaceChildren(h('p', { class: 'note demo-note', text: '시안에는 고친 이력이 없습니다. 운영에서는 GitHub 커밋 이력(누가, 언제, 무엇을)이 보이고 지난 판으로 되돌릴 수 있습니다.' })); return; }
      page++;
      if (page === 1 && !res.commits.length) msg.replaceChildren(h('p', { class: 'muted', text: '이력이 없습니다.' }));
      res.commits.forEach((c, i) => list.append(item(c, page === 1 && i === 0)));
      more.hidden = !res.more;
    } catch (e) { if (alive()) msg.replaceChildren(errorBox(e, loadPage)); }
    finally { if (alive()) more.disabled = false; }
  };
  const item = (c, isNow) => {
    const view = h('div', { class: 'hist-view' });
    const look = h('button', { class: 'btn small ghost', type: 'button', text: '이 판 보기' });
    look.addEventListener('click', async () => {
      look.disabled = true;
      try {
        // 해를 옮긴 기록은 그 판의 경로(c.path)에서 읽는다(L7)
        const v = await api('GET', `version?path=${encodeURIComponent(c.path || path)}&ref=${c.sha}`);
        if (!alive()) return;
        view.replaceChildren(h('p', { class: 'small muted', text: '이 판과 지금 사이에 다른 칸입니다(줄 그은 것이 이 판, 칠한 것이 지금).' }), diffTable(v.data, current()));
      } catch (e) { if (alive()) view.replaceChildren(errorBox(e)); }
      finally { if (alive()) look.disabled = false; }
    });
    const direct = S.me.owner || (isAdmin() && !S.me.owner_only?.includes(path));
    const rev = isNow ? null : h('button', { class: 'btn small', type: 'button', text: direct ? '이 판으로 되돌리기' : '이 판으로 되돌리자고 제안' });
    rev?.addEventListener('click', async () => {
      if (S.busy) return;
      if (S.uploading) { toast('사진 올리기가 끝난 뒤 되돌려 주세요.'); return; }
      if (unsaved() && !confirm('고친 내용을 버리고 되돌릴까요?')) return;
      const keepMsg = hasDraft?.() ? ' 지금 내용은 이력에 남고, 이 브라우저에 맡겨 둔 내용은 되돌린 뒤에도 되살릴지 고를 수 있게 남겨 둡니다.' : ' 지금 내용은 이력에 남습니다.';
      if (!confirm(`${when(c.date)} 판으로 되돌릴까요?${keepMsg}`)) return;
      // N48·규칙 2-3: 되돌리기가 실제로 성공하기 전에는 자기 보관본과 S.dirty를 지우지 않는다
      const revCtx = onStart?.(direct);
      rev.disabled = true; S.busy++; S.busyAction = 'revert'; onBusy?.(true);
      const body = { path, ref: c.sha, sha: sha() };
      if (c.path && c.path !== path) body.from = c.path;
      try {
        const res = await api('POST', 'revert', body);
        if (!alive()) {
          if (res.mode !== 'proposed' && S.data) S.data.stale = true;
          const lateNote = onLate?.(res, revCtx) || '';
          toast((res.mode === 'proposed' ? '되돌리기 제안을 보냈습니다.' : '되돌렸습니다.') + lateNote);
          return;
        }
        S.busy = 0; S.busyAction = '';
        onReverted(res, revCtx);
      }
      catch (e) {
        if (!alive()) {
          const failNote = onFail?.(false) || '';
          toast(`되돌리지 못했습니다: ${e.message}${failNote}`);
          return;
        }
        onFail?.(true);
        view.replaceChildren(errorBox(e));
      }
      finally {
        if (alive() && S.busy) { S.busy--; if (!S.busy) S.busyAction = ''; }
        if (alive()) { rev.disabled = false; onBusy?.(false); stateText(); }
      }
    });
    const moved = c.path && c.path !== path ? ` · ${c.path.replace(/^content\/records\//, '').replace(/\/.*$/, '')}년 폴더에 있던 판` : '';
    return h('li', {}, h('div', { class: 'hist-m' }, h('span', { text: `${when(c.date)} · ${c.by || '알 수 없음'}${c.approved_by ? ` · 승인 ${c.approved_by}` : ''}${moved}` }), isNow ? h('span', { class: 'tag lamp', text: '지금 판' }) : null),
      h('div', { class: 'hist-t', text: c.title }),
      row(look, rev, safeUrl(c.url) ? h('a', { class: 'btn small ghost', href: c.url, target: '_blank', rel: 'noopener', text: 'GitHub에서 보기' }) : null), view);
  };
  more.addEventListener('click', loadPage);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '고친 이력 닫기' : '고친 이력 보기';
    body.hidden = !open;
    if (open && !loaded) { loaded = true; loadPage(); }
  });
  return h('section', { class: 'box hist', 'aria-label': '고친 이력' }, h('h2', { text: '고친 이력' }), h('p', { class: 'small muted', text: '저장할 때마다 GitHub에 쌓입니다. 지난 판으로 되돌리면 새 이력으로 남습니다.' }), toggle, body);
}

// ---------- 기록 쓰기·고치기 ----------
const NEW_ORG = '기타'; // 단체를 적지 않은 새 글(지금 기록에서 쓰는 이름)
const FORM_KEYS = new Set(['id', 'date', 'title', 'kind', 'area', 'areas', 'sub', 'org', 'orgs', 'url', 'outlet', 'role', 'press', 'lead', 'post', 'links', 'video', 'photos', 'cover', 'hidden', 'deleted_at']);
// 화면에서 바로 고친 글(public/assets/edit.js)을 받아 폼에 얹는다. 고치기 시작할 때의 글과 지금 저장된 글이 같은 칸만 얹고, 저장 전 확인을 바로 편다
const INLINE_KEY = 'chajonggwan-inline-v10';
let inlineMissed = [];
function takeInline(target) {
  let x = null;
  try { x = JSON.parse(sessionStorage.getItem(INLINE_KEY)); if (x) sessionStorage.removeItem(INLINE_KEY); } catch { return null; }
  if (x?.target !== target || !Array.isArray(x.edits)) return null;
  inlineMissed = [];
  return x.edits.filter(e => Array.isArray(e?.path) && e.path.length && typeof e.before === 'string' && typeof e.after === 'string');
}
function putInline(obj, path, e) {
  let at = obj;
  for (const k of path.slice(0, -1)) at = at && typeof at === 'object' && Object.hasOwn(at, k) ? at[k] : null;
  const k = path.at(-1);
  if (at && typeof at === 'object' && Object.hasOwn(at, k) && at[k] === e.before) at[k] = e.after; else inlineMissed.push(e.after);
}
function inlinePage(edits, f) {
  if (!edits) return {};
  const state = clone(f.data);
  for (const e of edits) putInline(state, e.path, e);
  return { state };
}
function inlineRecord(edits, f) {
  if (!edits) return {};
  const r = clone(f.data), t = textsFromRecord(f.data, f.old_body || null);
  const body = [...((f.data.post?.body?.length ? f.data.post : f.old_body)?.body || [])];
  for (const e of edits) {
    if (e.path[0] === 'body') putInline(body, [e.path[1]], e);
    else if (['title', 'lead'].includes(e.path[0])) putInline(r, [e.path[0]], e);
  }
  t.body = body.join('\n\n');
  return { state: { r, t } };
}
function askInline(here) {
  if (S.view !== here) return;
  const missed = inlineMissed; inlineMissed = [];
  markDirty();
  if (missed.length) main.querySelector('.form')?.before(h('div', { class: 'note bad-note', role: 'alert' }, h('p', { text: '그사이 저장된 글이 바뀌어 넣지 못한 곳이 있습니다. 필요하면 아래 글을 옮겨 적어 주세요.' }), h('ul', {}, missed.map(s => h('li', { text: s })))));
  // 화면을 다 그린 뒤 바뀌는 곳을 편다. 저장은 사람이 '이대로 반영'을 눌러야 된다
  if (S.dirty) setTimeout(() => { if (S.view === here) main.querySelector('.savebar .btn.main')?.click(); });
}
async function viewRecord(rest) {
  const [id, at] = splitSpot(rest);
  if (at) S.jump = jumpTo(at);
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  // 막 저장한 새 기록은 서버가 돌려준 내용으로 연다(GitHub가 새 파일을 곧바로 내주지 않을 때가 있다)
  if (S.handoff?.data?.id === id) { const f = S.handoff; S.handoff = null; recordForm(f, { d, ...f.opts }); return; }
  const row0 = d.records.find(r => r.data.id === id);
  if (!row0) {
    const broken = d.broken?.filter(path => pathKind(path)?.id === id);
    const issue = broken?.length
      ? problemsBox(`기록 파일이 깨져 열 수 없습니다. ${isAdmin() ? '저장소에서 고쳐' : '관리자에게 알려'} 주세요.`, broken)
      : problemsBox('기록을 찾지 못했습니다: ' + id);
    show(back('records', '소식'), issue, strandedBox('record/' + id));
    return;
  }
  const f = await api('GET', 'file?path=' + encodeURIComponent(row0.path));
  if (S.view !== here) return;
  const inline = takeInline('record/' + id);
  recordForm(f, { d, fresh: true, ...inlineRecord(inline, f) });
  if (inline) askInline(here);
}
async function viewNew() {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  recordForm(null, { d });
}
// 제안 이어서 고치기(A9): #fix/drafts/<이름>/<파일 경로>. 제안 브랜치의 내용으로 열고 같은 브랜치에 저장한다
// 돌려받은 제안만 이어서 고친다(N1). 제안을 보낸 뒤 main에서 이 파일이 바뀌었으면 main의 최신 위에 제안이 바꾼 칸만 얹어 연다(사실 1)
async function viewFix(rest) {
  const here = S.view;
  const parts = rest.split('/');
  const branch = parts.slice(0, 2).join('/'), path = parts.slice(2).join('/');
  const d = await load();
  if (S.view !== here || !d) return;
  let got;
  try { got = await readFix(branch, path); }
  catch (e) {
    if (e.status !== 410 || S.view !== here) throw e;
    return viewGone(e, `fix/${branch}/${path}`, path);
  }
  if (S.view !== here) return;
  const { file: f, no } = got;
  if (no) {
    // 지금은 이어서 고칠 수 없는 제안이라도 여기 남긴 보관본이 있으면 꺼내는 길을 알린다(N57과 같은 자리)
    const n = draftStore.list(`fix/${branch}/${path}`).length;
    show(back('proposal/' + branch, '제안'), no, n ? h('p', { class: 'note', text: `이 화면에서 고치다 남긴 내용 ${n}건은 이 브라우저에 그대로 있습니다. 제안을 거둔 뒤 이 화면을 다시 열면 보통 편집 화면으로 옮겨 드립니다.` }) : null);
    return;
  }
  if (path.startsWith('content/records/')) return recordForm(f, { branch, d, fresh: true });
  const name = path.replace(/^content\//, '').replace(/\.json$/, '');
  if (PAGE_FILES[name]) return pageForm(name, { ...f, label: PAGE_FILES[name] }, { branch, fresh: true });
  show(back('proposal/' + branch, '제안'), problemsBox('이 파일은 이어서 고칠 수 없습니다. 기록이나 쪽 글을 고쳐 주세요.', [path]));
}
// 돌려받은 제안의 파일. main에서 바뀐 것이 있으면 그 위에 제안이 바꾼 칸을 얹은 글로 준다. no: 이어서 고칠 수 없는 까닭
// main: 지금 main의 이 파일. 고치는 사이 제안이 없어지면 이 판을 기준으로 옮긴다(N57). 읽지 못해도 고치는 데는 지장이 없다
async function readFix(branch, path) {
  const q = 'file?path=' + encodeURIComponent(path);
  const f = await api('GET', `${q}&ref=${encodeURIComponent(branch)}`);
  const no = fixBlocked(f);
  if (no) return { file: null, no };
  const m = f.main || !f.main_sha ? f.main : await api('GET', q).catch(() => null);
  return { file: { ...fixStart(f, path), path, main: f.main_sha ? { sha: f.main_sha, data: m?.sha === f.main_sha ? m.data : null } : null }, no: null };
}
// 보관본 여럿을 복사할 글로
const keptText = (items, isPage) => items.map(it => isPage ? JSON.stringify(it.state, null, 2) : recordCopyText(recordToSaveData(it.state, { base: it.base, oldBody: it.oldBody, keepOrphan: true }))).join('\n\n');
// 체험판: 앞 체험판에서 고치다 남긴 글의 화면이 이제 없거나 보기만 되는 곳이다. 지우지 않고 글을 꺼내 갈 길을 둔다
function strandedBox(screen) {
  if (!DEMO) return null;
  draftStore.migrateLegacy(screen);
  const left = draftStore.list(screen);
  if (!left.length) return null;
  const box = h('div', { class: 'note draft', role: 'status' },
    h('p', { text: `이 화면에서 고치다 남긴 내용 ${left.length}건이 이 브라우저에 있습니다. 이제 이 화면에서는 고칠 수 없으니 필요하면 복사해 두세요.` }),
    row(h('button', { class: 'btn small main', type: 'button', text: '고친 내용 복사', onclick: () => copy(keptText(left, screen.startsWith('page/')), '고친 내용을 복사했습니다') }),
      h('button', { class: 'btn small ghost', type: 'button', text: '버리기', onclick: async () => {
        const changed = () => !same(left, draftStore.list(screen));
        const button = () => $('.note.draft .btn.ghost', main);
        const answer = await askBox({ title: `남긴 내용 ${left.length}건을 버릴까요?`, text: '버리면 되살릴 수 없습니다.', action: '버리기', opener: button, changed });
        if (answer === 'no') return;
        const refresh = () => {
          box.replaceWith(strandedBox(screen) || '');
          settleFocus(button());
          draftsChanged();
        };
        if (answer === 'changed' || changed()) return refresh();
        for (const it of left) {
          const result = draftStore.discard(screen, it.id, it);
          if (result.changed) return refresh();
          reportDiscard(result);
          if (!result.removed) return;
        }
        box.remove();
        settleFocus();
      } })));
  return box;
}
// 이미 승인·거절된 제안의 화면을 열었다(N57). 그 자리에 남은 보관본을 모두 보통 편집 화면으로 옮긴다
async function viewGone(e, screen, path) {
  const here = S.view;
  draftStore.migrateLegacy(screen);
  const isGone = '이 제안은 이미 승인되었거나 거절되었습니다.';
  if (!draftStore.list(screen).length || !pathKind(path)) {
    show(back('proposals', '편집 제안'), problemsBox(isGone), row(h('a', { class: 'btn small', href: '#proposals', text: '제안 목록으로' })));
    return;
  }
  const { to, payload } = await goneTarget(path);
  if (S.view !== here) return;
  for (const it of draftStore.list(screen)) {
    // 옮겨 쓴 것을 확인한 뒤에만 옛 자리의 것을 지운다(원칙 다)
    if (draftStore.putNew(to, { ...payload(it.state, it), at: it.at, why: it.why, ...(it.photos ? { photos: true } : {}) }).ok) draftStore.drop(screen, it.id, it);
  }
  const left = draftStore.list(screen);
  const isPage = pathKind(path).type === 'page';
  show(back('proposals', '편집 제안'), goneBox(isGone, to, !left.length, {
    copyText: keptText(left, isPage)
  }));
}
const OPEN_NOTE = '열린 제안은 고칠 수 없습니다. 고치려면 제안을 거둔 뒤 새로 보내 주세요. 관리자가 돌려보낸 제안만 이어서 고칩니다.';
function fixBlocked(f) {
  if (!f.returned) return problemsBox(OPEN_NOTE);
  if (f.in_proposal === false) return problemsBox('이 제안에 없던 파일은 이어서 고칠 수 없습니다. 제안을 거둔 뒤 새로 보내 주세요.', [f.path]);
  if (f.stale?.length) return problemsBox('이 제안을 보낸 뒤 사이트(main)에서 제안의 다른 파일도 바뀌었습니다. 이어서 고칠 수 없으니 제안을 거둔 뒤 새로 보내 주세요.', f.stale);
  return null;
}
function fixStart(f, path) {
  if (!f.main_changed) return f;
  return { ...f, data: f.main ? carryDiff(f.main.data, ...fitBoth(path, f.base_data || {}, f.data, f.main.data)) : f.data, rebased: f.main ? 'merged' : 'deleted' };
}
const fixNote = rec => rec?.rebased === 'merged' ? h('p', { class: 'note', role: 'status', text: '제안을 보낸 뒤 사이트에서 이 파일이 바뀌었습니다. 바뀐 내용 위에 내가 고친 칸을 얹어 보여 드립니다. 확인한 뒤 다시 보내 주세요.' })
  : rec?.rebased === 'deleted' ? h('p', { class: 'note', role: 'status', text: '제안을 보낸 뒤 사이트에서 이 파일이 지워졌습니다. 다시 보내면 이 파일이 제안에 다시 들어갑니다.' }) : null;
// 이어 고치던 제안이 그사이 승인·거절되어 없어졌을 때(N5·Codex 중간 3·N57): 고친 글을 옮길 보통 편집 화면(to)과,
// 옮긴 글을 견줄 기준을 정한다. 없어진 제안 브랜치의 판을 기준으로 두면 그사이 바뀐 것을 가릴 수 없다
async function goneTarget(path) {
  const pk = pathKind(path);
  const isPage = pk.type === 'page';
  const read = p => api('GET', 'file?path=' + encodeURIComponent(p)).catch(() => null);
  let to = isPage ? 'page/' + pk.name : 'record/' + pk.id;
  let cur = await read(path);
  if (S.data) S.data.stale = true; // 승인됐으면 들고 있는 목록에 이 기록이 없을 수 있다
  if (!cur && !isPage) {
    let rows = S.data?.records || [];
    try { const dd = await api('GET', 'data'); if (!dd.partial) { S.data = dd; rows = dd.records; } } catch { /* 지금 목록으로 정한다 */ }
    const hit = rows.find(x => x.data.id === pk.id);
    if (hit) cur = await read(hit.path); else to = 'new';
  }
  const strip = data => (isPage ? stripOwner(path, data) : data);
  // it: 그 글이 고치기 시작한 판 { sha, base, oldBody, main }
  const payload = (state, it) => {
    if (to === 'new') return { sha: null, base: null, state };
    const known = cur && (cur.sha === it.sha || cur.sha === it.main?.sha);
    const at = known ? { sha: cur.sha, base: cur.data }     // 승인된 글이거나, 제안을 고치는 동안 그대로인 main
      : it.main?.data ? { sha: it.main.sha, base: it.main.data } // 그사이 main도 바뀌었다. 저장할 때 바뀐 곳을 나란히 보인다
        : { sha: it.sha, base: cur?.data || it.base };
    const oldBody = isPage || at.base?.post?.body?.length ? null : cur?.old_body || it.oldBody || null;
    return { sha: at.sha, base: strip(at.base), ...(oldBody ? { oldBody } : {}), state: strip(state) };
  };
  return { to, payload };
}
// 410을 받은 화면은 글 칸을 disabled 대신 readOnly로 두어 고르고 복사할 수 있게 한다(Codex 높음 2·N17).
// 브라우저에 옮겨 두지 못했으면(!kept) S.dirty를 남겨 떠날 때 묻는다
function lockGoneForm(formEl, kept, removeEls) {
  formEl.querySelectorAll('input, textarea').forEach(el => {
    if (['checkbox', 'radio', 'file'].includes(el.type)) el.disabled = true;
    else el.readOnly = true;
  });
  formEl.querySelectorAll('select, button').forEach(el => { el.disabled = true; });
  formEl.querySelectorAll('.file-btn').forEach(el => { el.setAttribute('aria-disabled', 'true'); el.style.pointerEvents = 'none'; el.style.opacity = '.45'; });
  for (const el of removeEls) el?.remove();
  clearTimeout(draftTimer);
  if (kept) { S.dirty = false; S.session = null; }
  else { S.dirty = true; S.session?.markUnkept(); }
}
// lost: 옮기지 못한 것(고른 사진, 주인 칸)
function goneBox(message, to, kept, { lost = '', copyText = '' } = {}) {
  return h('div', { class: 'problems', role: 'alert' }, h('b', { text: message }),
    h('p', { text: kept
      ? '고친 내용은 보통 편집 화면의 자동 보관으로 옮겨 두었습니다. 그 화면을 열어 "되살리기"를 누른 뒤 보내면 새 제안이 됩니다.'
      : '이 브라우저에 고친 내용을 옮겨 두지 못했습니다. 떠나기 전에 아래에서 고친 내용을 복사해 두세요.' }),
    kept && lost ? h('p', { text: lost }) : null,
    kept
      ? row(h('a', { class: 'btn small main', href: '#' + to, text: to === 'new' ? '새 기록 쓰기 화면 열기' : '편집 화면 열기' }))
      : copyText ? row(h('button', { class: 'btn small main', type: 'button', text: '고친 내용 복사', onclick: () => copy(copyText, '고친 내용을 복사했습니다') })) : null);
}
// 후속 6 Codex 중간 1 + 참고 6 · 후속 7 Codex 낮음 1:
// 기록 편집 화면에서 보내려던 최신 기록 그대로를 읽기 쉬운 줄과 중복 없는 JSON 하나로 담는다(옛 값·texts 중복 제거).
function recordCopyText(rec, photoSnap = null) {
  const r = rec || {};
  const lines = [];
  if (r.date) lines.push(`날짜: ${r.date}`);
  if (r.kind) lines.push(`분류: ${r.kind}`);
  if (r.title) lines.push(`제목: ${r.title}`);
  if (r.org) lines.push(`단체: ${r.org}`);
  if (Array.isArray(r.orgs) && r.orgs.length) lines.push(`함께 적을 단체: ${r.orgs.join(', ')}`);
  if (r.area) lines.push(`분야: ${r.area}`);
  if (r.sub) lines.push(`외주용역 갈래: ${r.sub}`);
  if (Array.isArray(r.areas) && r.areas.length) lines.push(`더 보일 분야: ${r.areas.join(', ')}`);
  if (r.url) lines.push(`원문 주소: ${r.url}`);
  if (r.outlet) lines.push(`원문이 실린 매체: ${r.outlet}`);
  if (r.role) lines.push(`맡은 일: ${r.role}`);
  if (r.press) lines.push(`기자 포트폴리오 분류: ${r.press}`);
  if (r.lead) lines.push(`첫머리:\n${r.lead}`);
  if (Array.isArray(r.post?.body) && r.post.body.length) lines.push(`본문:\n${r.post.body.join('\n\n')}`);
  if (Array.isArray(r.post?.images) && r.post.images.length) lines.push(`본문 사진:\n${r.post.images.join('\n')}`);
  if (r.post?.result) lines.push(`성과:\n${r.post.result}`);
  if (Array.isArray(r.post?.sources) && r.post.sources.length) lines.push(`근거 주소:\n${r.post.sources.join('\n')}`);
  if (Array.isArray(r.links) && r.links.length) lines.push(`관련 링크:\n${r.links.map(l => l.label ? `${l.label} | ${l.url}` : l.url).join('\n')}`);
  if (r.video) lines.push(`유튜브 영상 주소: ${r.video}`);
  if (r.cover) lines.push(`표지 그림: ${r.cover}`);
  if (photoSnap?.cover_file) lines.push(`새 표지 파일: ${photoSnap.cover_file}`);
  if (r.photos || photoSnap?.site_key) lines.push(`사진 현장: ${r.photos || photoSnap.site_key}`);
  if (photoSnap?.images?.length) {
    const phLines = photoSnap.images.map((im, i) => `${i + 1}. ${im.id ? `[${im.id}]` : im.file || '새 사진'}${im.caption ? ` — ${im.caption}` : ''}`);
    lines.push(`현장 사진·캡션:\n${phLines.join('\n')}`);
  }
  lines.push(`숨기기: ${r.hidden ? '예(숨김)' : '아니요(공개)'}`);
  const sitePhotos = photoSnap && (photoSnap.cover_file || photoSnap.images?.length)
    ? {
        ...(photoSnap.cover_file ? { cover_file: photoSnap.cover_file } : {}),
        ...(photoSnap.site_key && photoSnap.site_key !== r.photos ? { site_key: photoSnap.site_key } : {}),
        ...(photoSnap.images?.length ? { images: photoSnap.images } : {})
      }
    : null;
  const payload = sitePhotos ? { record: r, site_photos: sitePhotos } : { record: r };
  return `${lines.join('\n\n')}\n\n이 JSON은 보내려던 기록 그대로입니다(고친 최신 값만 담았습니다).\n--- JSON ---\n${JSON.stringify(payload, null, 2)}`;
}
// 떠난 뒤에 온 답에 붙이는 말. 무엇이 남고 무엇이 남지 않았는지만 적는다
const lateDone = (out, during) => out.savedLate ? ` ${during} 고친 내용은 이 브라우저에 남겨 두었습니다.`
  : !out.keepState ? ''
    : out.stillHasOld && !out.saveFailed ? ` ${during} 더 친 글은 아직 저장되지 않았습니다. 이 브라우저에 자동 보관한 글을 되살려 저장해 주세요.`
    : !out.saveFailed || out.loggedOut ? ` ${during} 더 친 글은 저장되지 않았고 이 브라우저에도 남지 않았습니다.`
    : ` 다만 이 브라우저 저장 공간이 차서 ${during} 고친 내용${out.stillHasOld ? '을 새 판 기준으로 옮겨 두지 못했습니다.' : '은 이 브라우저에 남지 않았습니다.'}`;
const lateFail = out => (out.keptCurrent ? ' 고친 내용은 이 브라우저에 남겨 두었습니다.'
  : out.keptSent ? ' 보낸 내용은 이 브라우저에 남겨 두었지만, 그 뒤에 친 글은 남지 않았습니다.'
    : ' 보낸 내용은 이 브라우저에 남지 않았습니다.') + (out.photosLost ? ' 고른 사진과 캡션도 남지 않았습니다.' : '');
// 다시 그려도 쓰던 칸에 초점과 커서를 남긴다
function keepFocus(render) {
  const a = document.activeElement;
  const k = a?.closest?.('[data-key]')?.dataset.key;
  const typing = /^(INPUT|TEXTAREA)$/.test(a?.tagName || '');
  const s0 = typing ? a.selectionStart : null, s1 = typing ? a.selectionEnd : null;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  if (!k || !typing) return;
  const el = [...main.querySelectorAll('[data-key]')].find(x => x.dataset.key === k)?.querySelector('input, textarea');
  if (!el) return;
  el.focus({ preventScroll: true });
  try { if (s0 != null) el.setSelectionRange(s0, s1); } catch { /* 고를 수 없는 칸 */ }
}
const keepNote = mode => h('p', { class: 'note', role: 'status', text: mode === 'revert' ? '되돌리는 동안 고친 칸은 아직 저장하지 않았습니다. 확인한 뒤 저장해 주세요.' : '저장하는 동안 고친 칸은 아직 저장하지 않았습니다. 확인한 뒤 한 번 더 저장해 주세요.' });
// 지금 저장소의 이 기록. 해를 옮겨 경로가 바뀌었으면 목록에서 id로 찾는다
async function latestRecord(rec) {
  const read = async path => ({ ...await api('GET', 'file?path=' + encodeURIComponent(path)), path });
  try { return await read(rec.path); }
  catch (e) { if (e.status !== 404) throw e; }
  const dd = await api('GET', 'data');
  const hit = dd.partial ? null : dd.records.find(x => x.data.id === rec.data.id);
  return hit ? read(hit.path) : null;
}
// 기록 하나가 바뀌면 들고 있는 목록도 맞춘다. 그 기록이 쓰는 현장이 목록에 없으면(답을 잃은 저장이 만든 것) 함께 넣는다
function putRow(d, { path, sha, data }) {
  const dd = S.data || d;
  if (data.photos && !dd.photos.some(p => p.key === data.photos)) dd.photos = dd.photos.concat({ key: data.photos, title: data.title, n: 0, first: null });
  dd.records = dd.records.filter(x => x.data.id !== data.id).concat({ path, sha, data: listRow(data) }).sort(byDate);
}
// 사진 현장이 부딪쳤을 때: 까닭과 할 일. 사진 현장은 칸마다 나란히 보이지 않고, 최신 위에 내 수정을 다시 얹는다
function siteConflictBox(e, reload) {
  const btn = h('button', { class: 'btn small main', type: 'button', text: '사진 현장 새로 불러오기' });
  btn.addEventListener('click', async () => { btn.disabled = true; await reload(); });
  return h('div', { class: 'problems', role: 'alert' }, h('b', { text: e.message }),
    h('p', { text: '사진 현장은 칸마다 나란히 보여 드리지 못합니다. "사진 현장 새로 불러오기"를 누르면 최신 목록 위에 내가 고친 캡션과 새 사진을 얹습니다. 순서와 뺀 사진은 최신 목록을 따릅니다. 확인한 뒤 다시 저장해 주세요.' }),
    row(btn));
}
// 화면을 처음 열 때의 상태 줄
const startState = (opts, proposal) => (opts.restored ? '되살린 내용입니다. ' : '') + (proposal ? '저장하면 편집 제안이 됩니다' : opts.restored ? '저장하면 사이트에 반영됩니다' : '');
// 보관본을 되살린 화면의 파일: 그 보관본이 고치기 시작한 판(sha·base)으로 열고, 지금 저장소의 판은 repo에 둔다
const repoFile = f => (f?.repo ? { ...f, ...f.repo, repo: undefined } : f);
const restoredFile = (f, dft) => {
  const { sha, data, old_body = null, main = null, main_sha = null } = repoFile(f);
  return {
    ...f, site: undefined, repo: { sha, data, old_body, main, main_sha },
    sha: dft.sha || sha, data: dft.base || data, old_body: dft.base ? dft.oldBody || null : old_body,
    // 돌려받은 제안: 이 보관본이 얹혀 있던 main의 판을 보내야, 그 뒤에 main이 바뀐 것을 서버가 알려 준다
    main: dft.main || main, main_sha: main_sha && dft.main ? dft.main.sha : main_sha
  };
};
const keepOpts = (done, keep = 'save') => done.keepState ? { state: done.keepState, ownId: done.nextOwnId, keep, cleared: done.clearedDuringRevert } : {};
// ---------- 저장과 서버의 답(기록 폼·쪽 글 폼 공통) ----------
// 두 폼이 답을 따로 처리하다 한쪽에서만 글이 빠진 적이 있어(N51·N52) 길을 하나로 둔다.
// 화면의 글은 늘 그 순간 session에서 읽는다. 저장을 누를 때 떠 둔 글(sent, req.mine)은 "그 뒤에 바뀌었는가"와 "서버에 이미 들어갔는가"를 가리는 데만 쓴다.
//   file: 이 화면이 고치는 판(새 기록이면 null), from: 처음 연 글, live: 지금 화면의 글
//   prepare(): 보낼 것 { path, mine, body, title, before, stored }. 막을 까닭이 있으면 알리고 null
//   readLatest(): { file, no } 지금 저장소의 글. no는 이어서 고칠 수 없는 까닭
//   reopen(file, opts): 저장소의 글로 다시 연다. stay(opts): 저장소는 그대로 두고 다시 연다(제안을 보낸 뒤)
function formSaver({ kind, file, from, live, branch, session, alive, errBox, formEl, saveBtn, photos = null, photoRetry = false, prepare, describe, readLatest, reopen, stay, showProblems, stripBtn, copyText, goneEls }) {
  const setState = text => { const st = $('.savebar .state'); if (st) st.textContent = text; };
  // 저장할 때는 사진 칸만 잠그고(글은 이어 칠 수 있다), 최신 판을 불러올 때는 글 칸까지 잠근다. 까닭은 상태 줄에 적는다
  const lock = (action, text) => {
    clearTimeout(draftTimer);
    S.busy = 1; S.busyAction = action; saveBtn.disabled = true; photos?.lock(true);
    formEl.inert = action === 'reload';
    setState(text);
  };
  const unlock = () => {
    if (!alive()) return;
    S.busy = 0; S.busyAction = ''; saveBtn.disabled = false; photos?.lock(false);
    formEl.inert = false;
  };
  const tell = (...els) => { errBox.replaceChildren(...els.filter(Boolean)); errBox.scrollIntoView({ block: 'center' }); };
  const oldBodyOf = f => (kind === 'page' || f.data.post?.body?.length ? null : f.old_body || file?.old_body || null);
  const open = (f, opts) => { idle(); reopen({ path: file?.path || recordPath(f.data), ...f, old_body: oldBodyOf(f) }, opts); };

  // 최신 판 위에 지금 화면에서 바꾼 칸과 고른 사진을 얹어 바로 저장한다
  const reapply = (latest, more = {}) => {
    if (S.busy) return;
    if (photos?.busy()) { toast('사진 올리기가 끝난 뒤 다시 얹어 저장해 주세요.'); return; }
    if (photos?.unfinished?.()) { toast(photos.unfinished()); return; }
    const [was, mine] = kind === 'page' ? fitBoth(file.path, from, live(), latest.data) : [from, live()];
    open(latest, { state: carryState(kind, latest.data, oldBodyOf(latest), was, mine), ownId: session.id, restoredSource: session.restoredSource, saveNow: true, photoCarry: photos?.exportState(), ...more });
  };
  // 내 수정을 버리고 최신 판으로 연다. 최신 판을 받기 전에는 보관본을 지우지 않는다
  const reload = async () => {
    if (S.busy) return;
    lock('reload', '최신 판을 불러오는 중입니다… 다 불러올 때까지 입력 칸을 잠급니다.');
    try {
      const { file: latest, no } = await readLatest();
      if (!alive()) return;
      if (no || !latest) { tell(no || problemsBox('최신 내용을 찾지 못했습니다. 목록에서 다시 열어 주세요.')); return; }
      session.onConflictReloadDone();
      if (S.data) S.data.stale = true;
      open(latest, { fresh: true });
    } catch (e) { if (alive()) tell(errorBox(e, reload)); }
    finally { if (alive()) { unlock(); stateText(); } }
  };
  // 답을 잃은 저장이 이미 들어가 있었다. 저장 성공처럼 최신 판으로 열고, 보낸 뒤에 친 글을 이어 받는다(N51·N61)
  const sameDone = (latest, sent) => {
    const done = session.onConflictSame({ latestData: latest.data, latestSha: latest.sha, sent, isNew: !file, nextScreen: file ? session.screen : 'record/' + latest.data.id, ...(branch ? { main: latest.main } : {}) });
    S.flash = h('div', { class: 'saved', role: 'status' }, h('b', { text: '이미 저장한 내용과 같습니다.' }), ' 저장소의 최신 내용으로 열었습니다.');
    toast('이미 저장한 내용과 같습니다.');
    open(latest, keepOpts(done));
  };
  // 이어 고치던 제안이 없어졌다(410). 고친 글을 보통 편집 화면으로 옮기고 이 화면은 읽기만 하게 둔다
  const gone = async e => {
    const startGen = clearGen();
    const { to, payload } = await goneTarget(file.path);
    const it = { sha: file.sha, base: file.data, oldBody: file.old_body, main: file.main };
    const photosLost = !!photos?.changed(), ownerLost = kind === 'page' && session.ownerLost();
    const { kept } = session.onGone410({ to, alive: alive(), startGen, makePayload: state => ({ ...payload(state, it), ...(photosLost ? { photos: true } : {}) }) });
    const lost = [photosLost ? '고른 사진과 캡션은 옮기지 못했습니다. 그 화면에서 다시 골라 주세요.' : '', ownerLost ? '계좌 같은 주인 칸에 고친 것은 옮기지 못했습니다. 그 화면에서 다시 적어 주세요.' : ''].filter(Boolean).join(' ');
    if (!alive()) {
      const where = to === 'new' ? '새 기록' : kind === 'page' ? PAGE_FILES[to.slice(5)] + ' 편집' : '기록 편집';
      const note = kept ? `고친 글은 ${where} 화면에 자동 보관했습니다. 그 화면에서 되살려 주세요.`
        : session.onSaveFail({ alive: false }).keptCurrent ? '고친 글은 제안 화면에 남아 있습니다. 첫 화면의 보관 목록에서 열어 주세요.'
          : draftStore.list(session.screen).length ? '마지막에 친 글은 남지 않았습니다. 그 전에 보관한 글은 첫 화면의 보관 목록에서 열 수 있습니다.'
            : '고친 글을 이 브라우저에 보관하지 못했습니다.';
      refreshHomeDrafts();
      if (S.banner?.screen === to) S.banner.refresh();
      toast(['이 제안은 이미 승인되었거나 거절되었습니다.', note, lost].filter(Boolean).join(' '));
      return;
    }
    const text = copyText();
    lockGoneForm(formEl, kept, goneEls);
    const left = !kept && draftStore.list(session.screen).length
      ? ' 제안 화면에 남은 보관본은 첫 화면의 보관 목록에서 열 수 있습니다.' : '';
    tell(goneBox(kept ? e.message : '이 제안은 이미 승인되었거나 거절되었습니다.' + left, to, kept, { lost, copyText: text }));
  };

  // 저장하지 못한 까닭을 알린다. 잠금을 푼 뒤에 이어서 할 일이 있으면 함수로 돌려준다
  const failed = async (e, req, sent) => {
    const late = session.onSaveFail({ alive: alive(), sent });
    if (!alive()) { toast(`저장하지 못했습니다: ${e.message}${lateFail(late)}`); return null; }
    setState('저장하지 못했습니다');
    const x = e.extra || {};
    if (e.status === 410 && branch) return gone(e);
    if (e.status === 409 && (x.latest || x.moved || x.main_changed)) {
      let latest, no;
      try { ({ file: latest, no } = x.latest && !branch ? { file: x.latest } : await readLatest()); }
      catch (e2) { if (alive()) tell(errorBox(e2, save)); return null; }
      if (!alive()) return null;
      if (no) { tell(no); return null; }
      // 새 기록과 사진은 커밋 하나로 들어간다. 저장된 기록에 이 저장이 보낸 표지와 현장이 있으면 사진까지 들어간 것이다
      const { cover, site } = req.body;
      const photosIn = !file && (!cover || !!latest.data.cover) && (!site || latest.data.photos === site.key);
      const mine = photosIn ? { ...req.mine, ...(cover ? { cover: latest.data.cover } : {}), ...(site ? { photos: site.key } : {}) } : req.mine;
      const photosLeft = !!photos?.changed() && !photosIn;
      if (latest?.data && sameContentAsLatest(latest.data, mine)) {
        if (!photosLeft) return () => sameDone(latest, sent);
        // 글은 들어갔고 고른 사진·캡션이 남았다. 최신 판 위에 얹어 한 번 더 저장한다
        if (file && !photoRetry) return () => reapply(latest, { photoRetry: true });
      }
      tell(file ? conflictBox(x.moved ? '그사이 이 기록의 내용이나 위치가 바뀌었습니다. 해를 바꾼 내 수정과 지금 저장소의 내용을 나란히 보여 드립니다.' : e.message, latest, req.mine,
        { edited: !same(live(), sent), photosChanged: photosLeft, onReapply: () => reapply(latest), onReload: reload }) : errorBox(e, save));
    } else if (e.status === 409 && x.site_conflict) {
      tell(siteConflictBox(e, async () => { await photos.reloadSite(); if (alive()) errBox.replaceChildren(); }));
    } else {
      tell(errorBox(e, save), stripBtn(x.problems));
      if (x.problems) showProblems(x.problems);
    }
    return null;
  };

  // ---------- 저장 전 확인 ----------
  // 저장 단추는 곧바로 보내지 않고 단추 위에 바뀌는 곳을 편다. "이대로 반영"이 save()를 부른다. 그사이 고치면 닫힌다(markDirty)
  const saveBar = saveBtn.closest('.savebar');
  let panel = null, asking = false;
  const closeReview = focus => {
    if (!panel) return;
    panel.remove(); panel = null; saveBtn.hidden = false;
    if (focus) saveBtn.focus();
  };
  S.closeReview = closeReview;
  async function review() {
    if (S.busy || panel || asking) return;
    errBox.replaceChildren();
    const edits = S.edits;
    asking = true;
    let req;
    try { req = await prepare({ preview: true }); }
    finally { asking = false; }
    if (!alive()) return;
    // 몇 번째 확인인지 적어 둔다(시험이 확인 화면이 열렸는지 막혔는지 가린다)
    saveBar.dataset.review = String(Number(saveBar.dataset.review || 0) + 1);
    if (!req || S.busy || panel || edits !== S.edits) return;
    const { before, after, notes, proposes } = describe(req);
    const head = h('h2', { id: 'review-h', tabindex: '-1', text: '바뀌는 곳' });
    panel = h('div', { class: 'review', role: 'region', 'aria-labelledby': 'review-h', onkeydown: e => { if (e.key === 'Escape') { e.preventDefault(); closeReview(true); } } },
      h('div', { class: 'review-scroll', tabindex: '0', role: 'group', 'aria-label': '바뀌는 곳 내용' }, head, notes.length ? h('ul', { class: 'review-notes' }, notes.map(n => h('li', { text: n }))) : null, diffTable(before, after)),
      h('div', { class: 'review-acts' },
        h('button', { class: 'btn review-go', type: 'button', text: proposes ? '이대로 제안' : '이대로 반영', onclick: () => { closeReview(); save(); } }),
        h('button', { class: 'btn ghost review-back', type: 'button', text: '더 고치기', onclick: () => closeReview(true) })));
    saveBtn.hidden = true;
    saveBar.prepend(panel);
    head.focus({ preventScroll: true });
  }

  async function save() {
    if (S.busy) return;
    const hereHash = S.hash;
    errBox.replaceChildren();
    main.querySelector(':scope > .saved')?.remove(); // 지난 저장 알림이 새 오류와 함께 남지 않게
    const req = await prepare();
    if (!req || !alive() || S.busy) return;
    const { startGen, sent } = session.onSaveStart();
    lock('save', '저장하는 중입니다…');
    let next = null; // 잠금을 푼 뒤에 할 일(다시 열기, 한 번 더 저장)
    try {
      await req.before?.(setState);
      const res = await api('POST', 'save', req.body);
      const proposed = res.mode === 'proposed';
      const saved = { path: req.path, sha: res.sha, data: res.content || req.mine, site: res.site };
      const nextScreen = branch ? `fix/${branch}/${req.path}` : !file && !proposed ? 'record/' + saved.data.id : session.screen;
      req.stored?.(res, saved, nextScreen);
      const done = session.onSaveSuccess({ alive: alive(), res, savedData: saved.data, sent, startGen, isNew: !file, nextScreen, isProposal: proposed, isBranch: !!branch });
      if (!alive()) {
        refreshHomeDrafts();
        if (!done.clearedAfter && S.banner && done.refreshScreens.includes(S.banner.screen)) S.banner.refresh();
        const word = !proposed ? '저장했습니다' : branch ? '제안을 고쳐 다시 보냈습니다' : '제안으로 보냈습니다';
        toast(`${word}: ${req.title}.${lateDone(done, '저장하는 동안')}${S.hash === hereHash ? ' 지금 화면은 저장이 끝나기 전에 연 것이니 새로 불러온 뒤 고쳐 주세요.' : ''}${res.warn ? ' ' + res.warn : ''}`);
        return;
      }
      next = () => {
        S.flash = savedNotice(res, file ? '저장했습니다.' : '새 기록을 저장했습니다.', { again: !!branch });
        if (proposed && !branch) { idle(); stay(keepOpts(done)); }
        else open(branch ? { ...saved, main_sha: res.main_sha ?? null, main: file.main && { ...file.main, sha: res.main_sha ?? file.main.sha } } : saved, keepOpts(done));
      };
    } catch (e) { next = await failed(e, req, sent); }
    finally { unlock(); }
    next?.();
  }
  saveBtn.addEventListener('click', review);

  // 고친 이력의 되돌리기가 부르는 것들
  const revertHooks = {
    hasDraft: () => !!S.banner?.hasAny(),
    onBusy: on => photos?.lock(on),
    onStart: direct => { closeReview(); return session.onRevertStart(direct); },
    onLate: (res, revCtx) => {
      const out = session.onRevertSuccess({ alive: false, res, revCtx });
      if (!out.clearedAfter && S.banner?.screen === session.screen) S.banner.refresh();
      const prior = revCtx.hadEdits && !out.keepState
        ? (out.keptPrior ? ' 되돌리기 전에 고친 글은 이 브라우저에 남아 있습니다.' : ' 되돌리기 전에 고친 글은 자동 보관에 남아 있지 않습니다.') : '';
      return prior + lateDone(out, '되돌리는 동안');
    },
    onFail: isAlive => {
      const { hadEdits, keptNow } = session.onRevertFail({ alive: isAlive });
      if (isAlive || !hadEdits) return '';
      return keptNow ? ' 고친 내용은 이 브라우저에 남겨 두었습니다.' : ' 고친 내용은 자동 보관에 남아 있지 않습니다.';
    },
    onReverted: (res, revCtx) => {
      const opts = keepOpts(session.onRevertSuccess({ alive: true, res, revCtx }), 'revert');
      S.flash = savedNotice(res, '되돌렸습니다.');
      if (res.mode === 'proposed') { idle(); stay(opts); }
      else open({ ...(res.path ? { path: res.path } : {}), sha: res.sha, data: res.content }, opts);
    }
  };
  return { save, revertHooks };
}
// rec.repo: 보관본을 되살린 화면에서만 있다. rec은 그 보관본이 고치기 시작한 옛 판, rec.repo는 지금 저장소의 판(파일 답의 같은 이름 칸들)
function recordForm(rec, opts = {}) {
  const d = S.data || opts.d;
  const here = S.view, myForm = {};
  S.form = myForm;
  // 제자리 다시 그리기 때 옛 사진 칸의 올리기 상태가 남지 않게 초기화(후속 11 N33)
  S.uploading = false; S.uploaders = [];
  const alive = () => S.view === here && S.form === myForm;
  const branch = opts.branch || null;
  const screen = branch ? `fix/${branch}/${rec.path}` : rec ? 'record/' + rec.data.id : 'new';
  const base = rec ? rec.data : null;
  const fileBody = rec?.old_body || null;
  const repo = rec && (rec.repo || rec);
  const r = opts.state ? clone(opts.state.r) : rec ? clone(rec.data) : { date: today(), kind: '활동 소식', area: '공익활동', org: '', title: '' };
  const start = textsFromRecord(base, fileBody);
  const t = opts.state ? { ...start, ...clone(opts.state.t) } : clone(start);
  const savedRef = { r: base || { date: r.date, kind: '활동 소식', area: '공익활동', org: '', title: '' }, t: start };
  const repoRef = rec?.repo ? { r: repo.data, t: textsFromRecord(repo.data, repo.old_body) } : savedRef;
  const repoBody = repo?.old_body || null;
  const proposal = branch ? true : rec ? !!rec.proposal : !isAdmin();
  const set = (k, v) => { if (v === '' || v == null) delete r[k]; else r[k] = v; markDirty(); };
  const input = (k, props = {}) => h('input', { type: 'text', value: r[k] ?? '', oninput: e => set(k, e.target.value), ...props });
  const select = (k, opts2, empty) => h('select', { value: r[k] ?? '', onchange: e => { set(k, e.target.value); if (k === 'area') drawAreas(); } }, empty !== undefined ? h('option', { value: '', text: empty }) : null, opts2.map(o => Array.isArray(o) ? h('option', { value: o[0], text: o[1] }) : h('option', { value: o, text: o })));
  const text = (k, cls) => h('textarea', { class: cls, value: t[k], oninput: e => { t[k] = e.target.value; markDirty(); } });
  // 새 글: 꼭 필요한 칸(제목·날짜·분류)과 본문·사진만 먼저 보이고 나머지는 접어 둔다
  const must = text => rec ? text : h('span', {}, text, h('span', { class: 'tag must', text: '필수' }));
  const orgNames = [...new Set(d.records.flatMap(x => [x.data.org, ...(x.data.orgs || [])]).filter(Boolean))].sort();
  const areasBox = h('div', { class: 'checks' });
  const drawAreas = () => areasBox.replaceChildren(...AREAS.filter(a => a !== r.area).map(a => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: (r.areas || []).includes(a), onchange: e => { const s = new Set(r.areas || []); e.target.checked ? s.add(a) : s.delete(a); set('areas', AREAS.filter(x => s.has(x) && x !== r.area)); if (!r.areas.length) delete r.areas; } }), a)));
  drawAreas();
  const leadCount = h('span', { class: 'hint' });
  const countLead = () => { leadCount.textContent = `${[...(r.lead || '')].length}/300자`; };
  countLead();
  const extra = Object.keys(r).filter(k => !FORM_KEYS.has(k));
  const errBox = h('div');
  const saveBtn = h('button', { class: 'btn main', type: 'button', text: branch ? '제안 다시 보내기' : proposal ? '제안 보내기' : '저장' });
  const branchNote = branch ? h('p', { class: 'note', text: '보낸 제안의 내용입니다. 고쳐서 다시 보내면 같은 제안에 들어가고 관리자 화면에 "고쳐 보냄"으로 보입니다.' }) : null;
  const fixNoteEl = branch ? fixNote(rec) : null;
  const saveBar = h('div', { class: 'savebar' }, h('div', { class: 'savebar-in' }, h('span', { class: 'state', role: 'status', text: startState(opts, proposal) }), saveBtn));
  const formEl = h('div', { class: 'form' });
  const photos = photoPanel({ r, d, markDirty, site: rec?.site, carry: opts.photoCarry || null, ref: branch, head: rec?.head || null, sig: rec?.raw_sig || null, key: screen });
  // 본문 사진: 글자 칸(t.images)과 같은 목록을 그림으로 보며 고친다
  const board = picBoard({ live: () => ({ r: { ...r, post: null }, t }), known: () => repo?.data, ref: branch, head: rec?.head || null, sig: rec?.raw_sig || null });
  const imgLines = () => String(t.images || '').split('\n').map(x => x.trim()).filter(Boolean);
  const imagesText = h('textarea', { value: t.images, 'aria-label': '본문 사진 경로', oninput: e => { t.images = e.target.value; markDirty(); board.redraw(t); } });
  const imagesBox = board.widget(t, {
    key: 'images', at: 'images', label: '본문 사진', first: '첫 사진', hint: `최대 ${PIC_MAX}장까지 넣습니다. 여기 놓은 차례대로 글에 나옵니다.`, dirty: markDirty,
    get: imgLines, set: v => { t.images = v.join('\n'); imagesText.value = t.images; },
    coverName: () => r.cover, onCover: p => photos.setCover(p)
  });
  const allPhotos = { ...photos, unfinished: board.unfinished, busy: () => photos.busy() || board.busy(), blocker: id => board.blocker() || photos.blocker(id), lock: on => { photos.lock(on); board.lock(on); } };
  const session = createDraftSession(draftStore, {
    kind: 'record',
    screen,
    ownId: opts.ownId || null,
    restoredSource: opts.restoredSource,
    sha: rec?.sha || null,
    base,
    oldBody: fileBody,
    main: rec?.main || null,
    savedRef,
    repoSavedRef: repoRef,
    repoBase: repo?.data || null,
    repoOldBody: repoBody,
    dropId: !rec,
    rebased: !!rec?.rebased,
    ownerFields: OWNER_FIELDS,
    getState: () => ({ r, t }),
    getPhotosChanged: () => photos.changed()
  });
  S.session = session;
  S.banner = restoreBanner(screen, repo?.sha,
    (dft, restoredSource) => recordForm(rec ? restoredFile(rec, dft) : null, { state: dft.state, restored: true, restoredSource, branch, d }),
    {
      kind: 'record',
      savedRef: repoRef,
      base: repo?.data || null,
      oldBody: repoBody,
      dropId: !rec,
      excludeId: session.id,
      fresh: !!opts.fresh,
      beforeRestore: () => session.beforeRestore(msg => confirm(msg)),
      onDiscard: (targetId, expected) => { const result = session.discardDraft(targetId, expected); S.dirty = session.dirty; stateText(); return result; }
    });
  const stripBadBtn = list => list?.some(isBadCharMsg)
    ? row(h('button', { class: 'btn small main', type: 'button', text: '숨은 문자 지우기', onclick: () => {
      if (typeof r.title === 'string') r.title = stripBadLine(r.title);
      for (const k of Object.keys(r)) if (k !== 'title' && typeof r[k] === 'string') r[k] = stripBadText(r[k]);
      if (r.post && Array.isArray(r.post.body)) r.post.body = r.post.body.map(stripBadText);
      if (typeof r.post?.result === 'string') r.post.result = stripBadText(r.post.result);
      if (Array.isArray(r.post?.sources)) r.post.sources = r.post.sources.map(stripBadText);
      for (const k of Object.keys(t)) if (typeof t[k] === 'string') t[k] = stripBadText(t[k]);
      photos.stripBadCaptions();
      board.redraw(t);
      formEl.querySelectorAll('input[type="text"], input[type="url"], textarea').forEach(el => {
        if (el.closest('.ph-site')) return;
        const keyAttr = el.closest('[data-key]')?.dataset.key;
        el.value = keyAttr === 'title' ? stripBadLine(el.value) : stripBadText(el.value);
      });
      countLead();
      errBox.replaceChildren();
      markFields(formEl, [], recordKeyOf);
      markDirty();
      toast('숨은 문자를 지웠습니다. 내용을 확인한 뒤 다시 저장해 주세요.');
    } }))
    : null;
  // 참고 3: 빈 줄이 여러 개인 본문·링크 칸은 입력 칸 원문 기준으로 위치를 맞춘다
  const fixLocalPos = list => list.map(p => {
    if (p.startsWith('post.body:') && isBadCharMsg(p)) {
      const pos = rawBodyBadPos(t.body);
      if (pos) return p.replace(/\([^)]*근처\)/, pos);
    }
    if (p.startsWith('links:') && isBadCharMsg(p)) {
      const pos = rawLinesBadPos(t.links);
      if (pos) return p.replace(/\([^)]*근처\)/, pos);
    }
    return p;
  });

  // 화면의 글 → 보낼 것. 막을 까닭이 있으면 알리고 null을 준다
  const prepare = async () => {
    markFields(formEl, [], recordKeyOf);
    let out = recordToSaveData({ r, t }, { base, oldBody: fileBody });
    const noBody = orphanPost(t);
    if (!rec) {
      if (!out.date || !out.title) { errBox.replaceChildren(problemsBox('날짜와 제목을 먼저 적어 주세요.')); return null; }
      if (!String(out.org || '').trim()) out.org = NEW_ORG;
      // 표지를 따로 고르지 않은 새 글은 본문 첫 사진을 표지로 쓴다(사이트는 표지로 쓴 사진을 본문에서 거듭 싣지 않는다)
      if (!out.cover && !out.photos && !photos.changed() && /^img\/up\//.test(out.post?.images?.[0] || '')) out.cover = out.post.images[0];
      out = { id: await recordId(out.date, out.title), ...out };
      if (!alive()) return null;
      if (d.records.some(x => x.data.id === out.id)) { errBox.replaceChildren(problemsBox('같은 날짜와 제목의 기록이 이미 있습니다.', [out.id])); return null; }
    }
    const wait = allPhotos.blocker(out.id);
    if (wait) { errBox.replaceChildren(problemsBox(wait)); errBox.scrollIntoView({ block: 'center' }); return null; }
    const photoKeys = new Set(d.photos.map(p => `content/photos/${p.key}.json`));
    const local = [
      // 본문이 없으면 성과와 근거 주소는 저장할 자리가 없다. 말없이 빼지 않고 저장을 막는다(원칙 가·N53)
      ...(noBody ? ['post.body: 본문이 비어 있으면 성과와 근거 주소를 저장할 수 없습니다. 본문을 쓰거나 성과와 근거 주소를 비워 주세요'] : []),
      ...fixLocalPos(recordProblems(out, { press: d.press, has: p => p.startsWith('content/photos/') ? (photoKeys.has(p) || !!branch) : true })),
      ...photos.captionProblems()
    ];
    if (local.length) {
      errBox.replaceChildren(problemsBox('고칠 곳이 있어 저장하지 않았습니다.', local, stripBadBtn(local)));
      (markFields(formEl, local, recordKeyOf) || errBox).focus?.();
      errBox.scrollIntoView({ block: 'center' });
      return null;
    }
    const path = recordPath(out), sha = rec?.sha ?? null;
    const body = { path, sha, content: out, ...photos.plan(out.id) };
    if (rec && rec.path !== path) Object.assign(body, { sha: null, oldPath: rec.path, oldSha: sha });
    if (branch) Object.assign(body, { branch, main_sha: rec.main_sha ?? null });
    return {
      path, body, mine: out, title: out.title || out.id,
      // N19·후속 7 N21·참고 1: 표지를 지우거나 바꾸기 전에 서버 KV 목록 값이 비어 있지 않게 미리 채운다(S.data는 바꾸지 않음)
      before: async setState => {
        Object.assign(body, await board.tickets(out, setState));
        if (DEMO || !base?.cover || (out.cover === base.cover && !body.cover)) return;
        const warm = await warmList();
        if (warm.ok || !alive()) return;
        setState('목록 확인이 늦어 저장을 먼저 진행합니다(표지 확인을 못 할 수 있습니다)…');
        toast('목록 확인이 늦어 저장을 먼저 진행합니다. 옛 표지 사용처 확인을 못 할 수 있습니다.');
      },
      stored: (res, saved, nextScreen) => {
        if (res.mode !== 'proposed') {
          putRow(d, saved);
          const dd = S.data || d, ph = res.site?.data;
          if (res.site) dd.photos = dd.photos.filter(p => p.key !== res.site.key)
            .concat(photoRow({ title: out.title, date: out.date, ...ph, key: res.site.key }, res.site.sha))
            .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
        }
        if (res.mode !== 'proposed' || branch) photos.remember(nextScreen, saved.data, res.site);
      }
    };
  };
  // 저장 전 확인에 보일 것. 표는 지금 저장된 값과 보낼 값, 표에 안 잡히는 사진·숨김·옮기기는 글로 적는다
  const describe = req => {
    const mine = req.mine, notes = reviewNotes(proposal, branch);
    let before = rec ? repo.data : null;
    if (before && !before.post && mine.post && repoBody) {
      before = { ...before, post: repoBody };
      notes.push('예전 파일에 따로 있던 게시글 본문을 이 기록 파일로 옮겨 저장합니다.');
    }
    if (req.body.oldPath) notes.push(`날짜의 해가 바뀌어 파일을 옮깁니다: ${req.body.oldPath} → ${req.path}`);
    if (mine.hidden && !before?.hidden) notes.push(before ? '숨기기를 켭니다. 사이트에서 빠집니다.' : '숨긴 채로 저장합니다. 사이트에는 보이지 않습니다.');
    if (before?.hidden && !mine.hidden) notes.push('숨기기를 끕니다. 사이트에 다시 보입니다.');
    if (req.body.cover) notes.push('새 표지 사진을 올립니다.');
    if (before?.cover && (req.body.cover || mine.cover !== before.cover)) notes.push('지금 표지 그림은 다른 기록이 쓰지 않으면 지웁니다.');
    if (board.count()) notes.push(`본문 사진 ${board.count()}장을 새로 올립니다.`);
    notes.push(...photos.changes(req.body.site));
    return { before, after: mine, notes, proposes: proposal };
  };
  const saver = formSaver({
    kind: 'record', file: rec, from: { r: base || {}, t: start }, live: () => ({ r, t }), branch, session, alive, errBox, formEl, saveBtn, photos: allPhotos, photoRetry: !!opts.photoRetry,
    prepare, describe,
    readLatest: async () => (branch ? readFix(branch, rec.path) : { file: await latestRecord(rec) }),
    reopen: (f, more) => {
      if (!branch) putRow(d, f);
      if (!rec) { S.handoff = { proposal, ...f, opts: more }; endForm(); go('record/' + f.data.id); return; }
      keepFocus(() => recordForm({ ...rec, rebased: undefined, site: undefined, ...f, repo: undefined }, { branch, d, ...more }));
    },
    stay: more => keepFocus(() => recordForm(more.state ? rec : repoFile(rec), { d, ...more })),
    showProblems: list => markFields(formEl, list, recordKeyOf),
    stripBtn: stripBadBtn,
    copyText: () => recordCopyText(recordToSaveData({ r, t }, { base, oldBody: fileBody, keepOrphan: true }), photos.snapshot()),
    goneEls: [branchNote, fixNoteEl, saveBar]
  });

  const F = {
    date: field(must('날짜'), input('date', { inputmode: 'numeric', placeholder: '2026-12-21', ...(rec ? {} : { 'aria-required': 'true' }) }), '2026-12-21 또는 2026-12', 'date'),
    kind: field(must('분류'), select('kind', KINDS), null, 'kind'),
    title: field(must('제목'), input('title', rec ? {} : { 'aria-required': 'true' }), null, 'title'),
    org: field('단체', input('org', { list: 'org-names' }), rec ? null : `비워 두면 '${NEW_ORG}'로 적습니다`, 'org'),
    orgs: field('함께 적을 단체', h('input', { type: 'text', value: t.orgs, oninput: e => { t.orgs = e.target.value; markDirty(); } }), '쉼표로 나눠 적습니다', 'orgs'),
    orgList: h('datalist', { id: 'org-names' }, orgNames.map(o => h('option', { value: o }))),
    area: field('분야', select('area', AREAS), null, 'area'),
    sub: field('외주용역 갈래', select('sub', WORK_SUBS, '없음'), '분야가 외주용역일 때', 'sub'),
    areas: h('div', { class: 'field', 'data-key': 'areas', role: 'group', 'aria-labelledby': 'areas-lab' }, h('span', { class: 'lab', id: 'areas-lab', text: '더 보일 분야' }), areasBox),
    url: field('원문 주소', input('url', { type: 'url', placeholder: 'https://' }), null, 'url'),
    outlet: field('원문이 실린 매체', input('outlet'), null, 'outlet'),
    role: field('맡은 일', select('role', ROLES, '적지 않음'), null, 'role'),
    press: field('기자 포트폴리오 분류', select('press', d.press, '넣지 않음'), null, 'press'),
    lead: field('첫머리', h('textarea', { value: r.lead || '', oninput: e => { set('lead', e.target.value); countLead(); } }), leadCount, 'lead'),
    body: field('게시글 본문', text('body', 'tall'), '문단 사이에 빈 줄을 둡니다' + (fileBody && !r.post ? '. 지금 글은 옛 파일(post-bodies.json)에 들어 있습니다. 고치면 이 기록에 저장됩니다' : ''), 'body'),
    imagesText: h('details', { class: 'pics-text' }, h('summary', { text: '본문 사진을 경로로 고치기' }), field('본문 사진 경로', imagesText, '한 줄에 사진 경로 하나씩 적습니다. 파일 이름에서 -480.webp는 뺍니다.')),
    result: field('성과', text('result'), null, 'result'),
    sources: field('근거 주소', text('sources'), '한 줄에 하나씩', 'sources'),
    links: field('관련 링크', text('links'), '한 줄에 "이름 | 주소"', 'links'),
    video: field('유튜브 영상 주소', input('video', { type: 'url' }), null, 'video'),
    hidden: h('label', { class: 'check', 'data-key': 'hidden' }, h('input', { type: 'checkbox', checked: !!r.hidden, onchange: e => { if (!e.target.checked) delete r.deleted_at; else if (base?.deleted_at) r.deleted_at = base.deleted_at; if (e.target.checked || (base && 'hidden' in base && !base.deleted_at)) r.hidden = e.target.checked; else delete r.hidden; markDirty(); } }), '숨기기(사이트에 싣지 않음)')
  };
  const two = (...x) => h('div', { class: 'grid2' }, x);
  if (rec) formEl.append(...[
    two(F.date, F.kind), F.title, two(F.org, F.orgs), F.orgList, two(F.area, F.sub), F.areas, two(F.url, F.outlet), two(F.role, F.press), F.lead, F.body, imagesBox, F.imagesText, F.result, F.sources, F.links, F.video, photos.el, F.hidden,
    extra.length ? h('p', { class: 'extra', text: '이 화면에 없는 칸은 그대로 둡니다: ' + extra.join(', ') }) : null].filter(Boolean));
  else formEl.append(h('p', { class: 'small muted', text: '제목, 날짜, 분류만 적으면 저장할 수 있습니다. 본문과 사진은 비워 두어도 되고, 사진을 넣으면 첫 사진이 표지가 됩니다.' }),
    F.title, two(F.date, F.kind), F.body, imagesBox,
    h('details', { class: 'more-fields', open: !!opts.draft || !!opts.state }, h('summary', { text: '더 적기(단체, 분야, 원문 주소, 표지와 사진 현장 등)' }),
      two(F.org, F.orgs), F.orgList, two(F.area, F.sub), F.areas, two(F.url, F.outlet), two(F.role, F.press), F.lead, F.imagesText, F.result, F.sources, F.links, F.video, photos.el, F.hidden));

  show(
    branch ? back('proposal/' + branch, '제안') : back('records', '소식'),
    h('div', { class: 'head' }, h('h1', { text: branch ? '제안 이어서 고치기' : rec ? '소식 고치기' : '새 소식 쓰기' }), rec ? h('span', { class: 'muted small', text: r.id }) : null),
    branchNote,
    fixNoteEl,
    S.banner?.els,
    opts.keep ? keepNote(opts.keep) : null,
    !rec && !branch ? draftStarter(d, { orgNames, alive }) : null,
    opts.draft ? evidenceBox(opts.draft, r) : null,
    rec?.old_body_broken ? h('p', { class: 'note bad-note', role: 'status', text: rec.old_body_broken }) : null,
    rec && r.hidden ? h('div', { class: 'note' }, h('p', { text: r.deleted_at ? `${dot(r.deleted_at)}에 삭제한 글입니다. 사이트에는 보이지 않습니다.` : '숨긴 기록입니다. 사이트에는 보이지 않습니다.' }), base.hidden && !branch ? deleteBtn(base) : null) : null,
    errBox, formEl,
    rec && !branch ? historyBox(rec.path, { current: () => repo.data, sha: () => repo.sha, ...saver.revertHooks }) : null,
    rec && !branch && !base.hidden ? h('section', { class: 'box del-box' }, h('h2', { text: '글 삭제' }), h('p', { class: 'small muted', text: '사이트와 소식 목록에서 내립니다. "삭제한 글"에서 되살릴 수 있습니다.' }), h('button', { class: 'btn small bad', type: 'button', text: '이 글 삭제', onclick: e => setDeleted(base, true, e.currentTarget, afterDelete(base, true, 'deleted')) })) : null,
    rec && !branch ? h('p', {}, h('a', { class: 'tap-link', href: '#sns/' + r.id, text: '이 기록으로 SNS 제안 받기 →' })) : null,
    saveBar);
  if (opts.saveNow || opts.keep || opts.draft || (rec?.rebased && !opts.state)) markDirty();
  if (opts.cleared) S.session?.onStorageClear();
  if (opts.saveNow) saver.save();
}

// ---------- AI 기록 초안: 기사 주소나 글로 새 기록 폼 채우기 ----------
// 초안은 저장하지 않는다. 새 기록 폼에 채우면 자동 보관이 걸리고, 저장은 보통 글처럼 확인을 거친다. 근거 인용은 파일에 넣지 않는다
const DRAFT_TEXT_MAX = 30000;
const EVIDENCE = { kind: '분류', area: '분야', org: '단체', role: '맡은 일', lead: '첫머리' };
function draftStarter(d, { orgNames, alive }) {
  const demo = DEMO ? demoBase?.draft_example : null;
  if (DEMO && !demo) return null;
  const noKey = !DEMO && !S.me.features?.ai;
  const out = h('div', { 'aria-live': 'polite' });
  const url = h('input', { type: 'url', placeholder: 'https://', autocomplete: 'off' });
  const text = h('textarea', { maxlength: String(DRAFT_TEXT_MAX), rows: 5 });
  const make = h('button', { class: 'btn', type: 'button', text: DEMO ? '미리 만든 예시 넣기' : '초안 만들기', disabled: noKey });
  let busy = false;
  const say = msg => out.replaceChildren(h('p', { class: 'small', text: msg }));
  const dupBox = (message, hits, again) => out.replaceChildren(h('div', { class: 'problems', role: 'alert' }, h('b', { text: message }),
    hits.length ? h('ul', {}, hits.slice(0, 5).map(x => h('li', {}, h('a', { href: '#record/' + x.data.id, text: `${dot(x.data.date)} ${x.data.title}` })))) : null,
    row(h('button', { class: 'btn small ghost', type: 'button', text: '그래도 초안 만들기', onclick: again }))));
  // 쓰던 새 기록은 덮지 않는다. 먼저 보관하고 묻는다
  const apply = res => {
    if (S.busy) { say('저장이 끝난 뒤 다시 만들어 주세요.'); return; }
    if (unsaved() || S.uploading) {
      const kept = flushDraft();
      const q = kept ? '쓰던 새 기록이 있습니다. 초안으로 바꿀까요? 쓰던 글은 이 브라우저의 보관본에 남습니다. 고른 사진은 남지 않습니다.'
        : '쓰던 새 기록이 있는데 이 브라우저에 보관하지 못했습니다. 초안으로 바꾸면 쓰던 글이 사라집니다. 바꿀까요?';
      if (!confirm(q)) {
        out.replaceChildren(h('p', { class: 'small', text: '초안을 넣지 않았습니다. 쓰던 글은 그대로입니다.' }), row(h('button', { class: 'btn small ghost', type: 'button', text: '받은 초안 넣기', onclick: () => apply(res) })));
        return;
      }
    }
    clearTimeout(draftTimer);
    idle(); S.uploading = false;
    const f = res.fields || {};
    const r = { date: res.date || '', title: res.title || '' };
    for (const k of ['kind', 'area', 'org', 'role', 'lead']) if (f[k]?.value) r[k] = f[k].value;
    if (res.outlet) r.outlet = res.outlet;
    if (res.url) r.url = res.url;
    const t = textsFromRecord(null, null);
    t.body = (res.body || []).map(p => p.text).join('\n\n');
    // 본문이 없으면 근거 주소를 저장할 자리가 없어 넣지 않는다
    if (t.body && res.url) t.sources = res.url;
    recordForm(null, { d: S.data || d, state: { r, t }, draft: res });
    main.querySelector('.draft-evidence h2')?.focus();
  };
  const run = async force => {
    if (busy) return;
    const link = DEMO ? '' : url.value.trim(), pasted = DEMO ? '' : text.value.trim();
    if (!DEMO && !link && !pasted) { say('기사 주소나 글을 넣어 주세요.'); url.focus(); return; }
    if (link && !force) {
      const hits = d.records.filter(x => x.data.url && normUrl(x.data.url) === normUrl(link));
      if (hits.length) { dupBox('같은 주소의 기록이 이미 있습니다.', hits, () => run(true)); return; }
    }
    busy = true; make.disabled = true;
    if (!DEMO) say('AI가 원문을 읽고 초안을 쓰는 중입니다. 1분쯤 걸리기도 합니다…');
    try {
      const res = await api('POST', 'draft', DEMO ? {} : { url: link, text: pasted, force, orgs: orgNames, titles: d.records.map(x => x.data.title) });
      if (!alive()) return;
      out.replaceChildren();
      apply(res);
    } catch (e) {
      if (!alive()) return;
      const same = e.extra?.duplicate;
      if (same) dupBox(e.message, d.records.filter(x => String(x.data.title).replace(/\s+/g, ' ').trim() === same.replace(/\s+/g, ' ').trim()), () => run(true));
      else {
        out.replaceChildren(errorBox(e, () => run(force)));
        if (e.extra?.paste) text.focus();
      }
    } finally { busy = false; make.disabled = noKey; }
  };
  make.addEventListener('click', () => run(false));
  return h('details', { class: 'box draft-start' }, h('summary', { text: '기사 주소나 글로 시작하기' }),
    DEMO ? h('p', { class: 'small', text: '시안에서는 주소를 읽지 못합니다. 공개 기록 한 건의 원문으로 미리 만든 예시를 보여 드립니다. 정식 운영 때 AI가 만듭니다.' }) : [
      h('p', { class: 'small muted', text: 'AI가 새 기록 칸을 채우고, AI가 채운 칸에는 원문 근거를 보여 드립니다. 저장은 하지 않습니다. 주소와 글을 모두 넣으면 주소는 읽지 않고 붙인 글로 만듭니다.' }),
      h('div', { class: 'field' }, h('label', {}, '기사 주소', url)),
      h('div', { class: 'field' }, h('label', {}, '또는 글 붙여 넣기', h('span', { class: 'hint', text: '남의 연락처나 내부 문서는 붙이지 마세요. 이 글은 AI 서버로 보냅니다' }), text))],
    row(make, noKey ? h('span', { class: 'muted small', text: 'Cloudflare 설정에 Claude API 키(ANTHROPIC_API_KEY)를 넣으면 켜집니다.' }) : null),
    !DEMO && S.me.limits?.draft_per_day != null ? h('p', { class: 'muted small', text: `AI 초안은 사람마다 하루 ${S.me.limits.draft_per_day}번까지 받습니다(한국 시간 0시에 다시 셉니다).` }) : null,
    out);
}
// 초안의 근거: 칸마다 초안 값과 원문 인용을 나란히 보인다
function evidenceBox(res, r) {
  const f = res.fields || {};
  const pair = (label, value, quote, extra) => h('div', { class: 'cmp-row' }, h('div', { class: 'cmp-k', text: label }),
    h('div', { class: 'cmp-a' }, h('span', { class: 'cmp-l', text: '초안' }), h('span', { text: value || '(비움)' }), extra ? h('span', { class: 'tag', text: extra }) : null),
    h('div', { class: 'cmp-b' }, h('span', { class: 'cmp-l', text: '원문' }), h('span', { text: quote || '근거를 찾지 못했습니다' })));
  const rows = [
    ...Object.entries(EVIDENCE).filter(([k]) => f[k]?.value || f[k]?.missing).map(([k, label]) => pair(label, f[k].value, f[k].quote, f[k].guess ? '새 이름' : '')),
    ...(res.body || []).map((p, i) => pair(`본문 ${i + 1}문단`, p.text, p.quote))
  ];
  // 대표 그림은 다른 매체의 사진일 수 있어 묻고 넣는다
  let imageRow = null;
  if (safeUrl(res.image)) {
    const toggle = h('button', { class: 'btn small ghost', type: 'button', 'aria-pressed': String(r.image === res.image), text: r.image === res.image ? '대표 그림 주소 빼기' : '대표 그림 주소 넣기', onclick: () => {
      if (r.image === res.image) delete r.image; else r.image = res.image;
      toggle.textContent = r.image ? '대표 그림 주소 빼기' : '대표 그림 주소 넣기';
      toggle.setAttribute('aria-pressed', String(!!r.image));
      markDirty();
    } });
    imageRow = h('div', { class: 'evidence-image' }, h('p', { class: 'small' }, '이 페이지의 대표 그림 주소를 넣을까요? 다른 매체의 사진일 수 있으니 먼저 확인해 주세요. ', h('a', { href: res.image, target: '_blank', rel: 'noopener', text: '그림 보기' })), toggle);
  }
  return h('section', { class: 'box draft-evidence', 'aria-labelledby': 'evidence-h' },
    h('h2', { id: 'evidence-h', tabindex: '-1', text: '초안의 근거' }),
    res.demo_label ? h('p', { class: 'note sample' }, h('b', { text: res.demo_label }), ' 정식 운영 때 AI가 만듭니다. 이 기사는 이미 기록에 있어 그대로는 저장되지 않습니다. 저장까지 해 보려면 제목을 바꿔 주세요.') : null,
    h('p', { class: 'small', text: `아직 저장하지 않았습니다. 인용이 원문에 있는지만 확인했으니, 초안의 뜻이 원문과 같은지 견줘 보고 아래 칸을 고쳐 주세요. 이 근거 상자는 저장되지 않습니다.${res.title || res.date ? ' 제목·날짜·매체는 AI가 아니라 페이지에서 읽었습니다.' : ''}` }),
    rows.length ? h('div', { class: 'cmp' }, rows) : h('p', { class: 'small muted', text: '근거를 붙여 채운 칸이 없습니다.' }),
    res.dropped ? h('p', { class: 'small bad-text', text: `원문에서 근거를 찾지 못한 본문 문단 ${res.dropped}개는 뺐습니다.` }) : null,
    imageRow,
    typeof res.left === 'number' ? h('p', { class: 'small muted', text: `오늘 남은 AI 초안: ${res.left}번` }) : null);
}

// ---------- 사진: 표지 한 장과 사진 현장(여러 장, 캡션) ----------
// 저장한 사진의 표시(역할·표지 이름 또는 현장 사진 id·파일 이름·크기·고친 때)를 계정별 localStorage에 보관한다(Codex 낮음 1·중간 2·참고 6).
// 지운 표지나 뺀 사진은 중복 검사에서 빠져 다시 고를 수 있고, 새로 고침 뒤에도 현재 남은 사진의 중복은 알린다. 로그아웃 시 지운다
function readPickedAll() {
  if (!pickedKey || loggedOut()) return {};
  try { const o = JSON.parse(localStorage.getItem(pickedKey) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
function writePickedAll(o) {
  if (!pickedKey || loggedOut()) return;
  try { localStorage.setItem(pickedKey, JSON.stringify(o)); } catch { /* 저장 공간 참: 무시 */ }
}
function clearPicked() {
  if (!pickedKey) return;
  try { localStorage.removeItem(pickedKey); } catch { /* 없음 */ }
}
const pickedOf = key => { const a = readPickedAll()[key]; return Array.isArray(a) ? a : []; };
function setPicked(key, list) {
  const all = readPickedAll();
  if (list.length) all[key] = list.slice(-200); else delete all[key];
  // 최근 100개 기록만 보관해 저장 공간을 아낀다
  const keys = Object.keys(all);
  if (keys.length > 100) for (const k of keys.slice(0, keys.length - 100)) delete all[k];
  writePickedAll(all);
}
// 사진은 고르는 즉시 브라우저에서 줄여 올리고(서버는 커밋 없이 보관만), 저장을 누르면 기록과 함께 커밋 하나로 들어간다.
// ref: 제안 이어서 고치기(A9)일 때 그 제안 브랜치. head: 제안 머리 커밋(참고 4)
// only: 사진 현장만 고치는 화면(#photos/<현장>). 표지와 현장 고르기를 보이지 않는다
function photoPanel({ only = false, r, d, markDirty, site: pre, carry = null, ref = null, head = null, sig = null, key: formKey = '' }) {
  const here = S.view, myForm = S.form;
  const alive = () => S.view === here && S.form === myForm;
  let siteSeq = 0;
  const cover = { item: carry?.coverItem || null };
  // carry.site: 다시 얹는 화면이 앞 화면에서 넘겨받은, 고친 사진 현장. 그사이 이 기록에 현장이 생겼으면(r.photos) 그 현장에 더하고,
  // sha가 없으니 서버가 부딪침을 알려 최신 목록 위에 얹게 한다
  if (carry?.site?.key) r.photos = carry.site.key;
  const site = carry?.site ? { ...carry.site, key: carry.site.key || r.photos || null } : { key: r.photos || null, sha: null, items: [], loaded: !r.photos, changed: false, error: null };
  let queue = Promise.resolve();
  // 캡션은 한 줄로 싣는다. 칸에서 친 줄바꿈과 탭은 빈칸으로 보낸다
  const capOf = it => String(it.caption || '').replace(/[\t\r\n]+/g, ' ').trim();
  const busy = () => [cover.item, ...site.items].some(it => it && (it.status === 'reading' || it.status === 'uploading'));
  const failed = () => [cover.item, ...site.items].filter(it => it?.status === 'failed');
  S.uploaders.push(busy);
  const sync = () => { if (alive()) syncUploading(); };
  const fileUrl = key => 'file?path=' + encodeURIComponent(`content/photos/${key}.json`) + (ref ? '&ref=' + encodeURIComponent(ref) : '');

  async function process(it, kind) {
    if (!alive()) return;
    it.status = it.set ? 'uploading' : 'reading'; it.error = null; it.login = false; it.progress = 0; draw(); sync();
    try {
      if (!it.set) {
        const maxSide = kind === 'cover' ? UPLOAD.cover.full.max : UPLOAD.photo.jpg.max;
        const bmp = await openPhoto(it.file, maxSide);
        try {
          if (!alive()) return;
          it.set = await makeSet(kind, bmp);
        } finally { bmp.close?.(); }
        if (!alive()) return;
        it.preview = URL.createObjectURL(it.set.preview);
        it.status = 'uploading'; draw();
      }
      const res = await upload(kind, it, p => { if (alive()) { it.progress = p; drawBar(it); } });
      if (!alive()) return;
      it.ticket = res.ticket; it.status = 'done'; it.set.files = null; it.proofs = null;
    } catch (e) {
      if (!alive()) return;
      it.status = 'failed';
      it.login = e.status === 401;
      it.error = e.message || '올리지 못했습니다.';
      if (e.extra?.problems?.length) it.error += ' ' + e.extra.problems.join(' / ');
    }
    if (!alive()) return;
    draw(); sync();
  }
  const enqueue = (it, kind) => { queue = queue.then(() => process(it, kind)); };
  const bar = it => h('div', { class: 'bar', role: 'progressbar', 'aria-label': `${it.file?.name || '사진'} 올리기`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round((it.progress || 0) * 100)) }, h('span', { 'data-bar': '1' }));
  const drawBar = it => { const b = it.el?.querySelector('.bar'); if (!b) return; b.setAttribute('aria-valuenow', String(Math.round(it.progress * 100))); b.firstChild.style.width = `${Math.round(it.progress * 100)}%`; };
  const stateLine = (it, kind) => {
    if (it.status === 'reading') return h('p', { class: 'small muted', text: '사진을 줄이는 중입니다…' });
    if (it.status === 'uploading') return [h('p', { class: 'small muted', text: '올리는 중입니다…' }), bar(it)];
    // 로그인이 끝났으면(401) 그 자리에서 새 창 로그인을 연다(D6)
    if (it.status === 'failed') return h('div', { class: 'ferr-box', role: 'alert' }, h('p', { class: 'small', text: it.error }),
      row(it.login ? loginBtn() : null, it.set || it.file ? h('button', { class: 'btn small', type: 'button', text: '다시 올리기', onclick: () => enqueue(it, kind) }) : null));
    if (it.status === 'done') return h('p', { class: 'small ok-text', text: only ? '올렸습니다. 저장하면 사이트에 들어갑니다.' : '올렸습니다. 저장하면 기록과 함께 들어갑니다.' });
    return null;
  };

  // 표지
  const coverBox = h('div', { class: 'ph-cover' });
  // 파일 고르는 창을 연 채 저장하면, 저장이 끝나 다시 그린 화면에는 고른 사진이 남지 않는다. 그때는 받지 않고 알린다
  const notNow = () => { if (S.busy) toast('저장이 끝난 뒤 사진을 다시 골라 주세요.'); return !!S.busy; };
  const coverMsg = h('p', { class: 'small', role: 'status' });
  const pickCover = h('input', { type: 'file', accept: 'image/*', class: 'vh', onchange: e => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f || notNow()) return;
    // 같은 사진(이름·크기·고친 때가 같음)을 또 고르면 다시 올리지 않는다(A7). 지금 남아 있는 표지와만 견준다(지운 표지는 다시 고를 수 있다, Codex 중간 2)
    if (cover.item && sameFile(cover.item.file, f) && cover.item.status !== 'failed') { coverMsg.textContent = `이미 고른 사진입니다: ${f.name}`; return; }
    if (r.cover && pickedOf(formKey).some(g => g.role === 'cover' && g.cover === r.cover && sameFile(g, f))) { coverMsg.textContent = `이미 이 기록에 올려 저장한 사진입니다: ${f.name}. 같은 사진은 한 번만 넣습니다.`; return; }
    coverMsg.textContent = '';
    cover.item = { file: f, status: 'new' }; markDirty(); enqueue(cover.item, 'cover');
  } });
  const coverName = h('input', { type: 'text', value: r.cover || '', placeholder: 'img/rec/2026-12-15-164baf', oninput: e => { const v = e.target.value.trim(); if (v) r.cover = v; else delete r.cover; markDirty(); draw(); } });
  // 사진 현장
  const siteBox = h('div', { class: 'ph-site' });
  const countLine = h('p', { class: 'small muted' });
  const updateCount = () => {
    const empty = site.items.filter(it => !String(it.caption || '').trim()).length;
    countLine.textContent = `${site.items.length}장${empty ? ` · 캡션이 빈 사진 ${empty}장` : ''}. 순서대로 사이트에 실립니다.`;
  };
  const pickSite = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'vh', onchange: e => { const fs = [...(e.target.files || [])]; e.target.value = ''; addFiles(fs); } });
  const siteSel = h('select', { value: r.photos || '', onchange: e => changeSite(e.target.value) }, h('option', { value: '', text: '없음' }), d.photos.map(p => h('option', { value: p.key, text: `${p.title || p.key} (${p.key})` })));
  const msg = h('p', { class: 'small', role: 'status' });

  function addFiles(fs) {
    if (!fs.length || notNow()) return;
    // 같은 사진(이름·크기·고친 때)은 한 번만 넣는다(A7). 현재 목록에 남아 있는 저장 사진과만 견준다(뺀 사진은 다시 고를 수 있다)
    const seen = site.items.map(it => it.file).filter(Boolean);
    const activeIds = new Set(site.items.map(it => it.id).filter(Boolean));
    const saved = pickedOf(formKey).filter(g => g.role === 'site' && g.site === site.key && activeIds.has(g.id));
    const fresh = [], dup = [], before = [];
    for (const f of fs) { if (seen.some(g => sameFile(f, g))) dup.push(f); else if (saved.some(g => sameFile(f, g))) before.push(f); else { seen.push(f); fresh.push(f); } }
    msg.textContent = [dup.length ? `이미 고른 사진입니다: ${dup.map(f => f.name).join(', ')}.` : '', before.length ? `이미 이 기록에 올려 저장한 사진입니다: ${before.map(f => f.name).join(', ')}.` : ''].filter(Boolean).join(' ') + (dup.length || before.length ? ' 같은 사진은 한 번만 넣습니다.' : '');
    if (!fresh.length) return;
    if (site.items.length + fresh.length > 60) { msg.textContent = '사진 현장 하나에는 60장까지 넣습니다.'; return; }
    for (const f of fresh) { const it = { file: f, caption: '', status: 'new' }; site.items.push(it); enqueue(it, 'photo'); }
    site.changed = true; markDirty(); draw();
  }
  const fromFile = f => (f.data.images || []).map(im => ({ id: String(im.id), caption: im.caption || '', orig: im.caption || '', status: 'existing' }));
  async function loadSite(key, f) {
    const mySeq = ++siteSeq;
    site.key = key || null; site.sha = null; site.items = []; site.orig = []; site.changed = false; site.error = null; site.loaded = !key;
    draw();
    if (!key) return;
    try {
      f = f || await api('GET', fileUrl(key));
      if (!alive() || mySeq !== siteSeq) return;
      site.sha = f.sha;
      site.items = fromFile(f);
      site.orig = site.items.map(it => ({ id: it.id, caption: it.orig }));
    } catch (e) {
      if (!alive() || mySeq !== siteSeq) return;
      site.error = e;
    }
    site.loaded = true; draw();
  }
  // 사진 현장이 부딪쳤을 때(D5): 최신 사진 현장을 읽고, 그 위에 내가 고친 캡션(처음 읽은 것과 다른 것)과 새로 올린 사진을 다시 얹는다
  async function reloadSite() {
    if (!site.key) return;
    const mySeq = ++siteSeq;
    const mine = site.items;
    try {
      const f = await api('GET', fileUrl(site.key));
      if (!alive() || mySeq !== siteSeq) return;
      const byId = new Map(mine.filter(it => it.id).map(it => [it.id, it]));
      site.sha = f.sha;
      site.orig = fromFile(f).map(it => ({ id: it.id, caption: it.orig }));
      site.items = fromFile(f).map(it => { const m = byId.get(it.id); return m && m.caption !== m.orig ? { ...it, caption: m.caption } : it; });
      site.items.push(...mine.filter(it => !it.id));
      site.changed = true; site.error = null;
      msg.textContent = '사진 현장을 최신으로 다시 불러와 내 수정을 얹었습니다. 확인한 뒤 저장해 주세요.';
      markDirty();
    } catch (e) {
      if (!alive() || mySeq !== siteSeq) return;
      site.error = e;
    }
    draw();
  }
  function changeSite(key) {
    if (site.changed && !confirm('사진 현장에서 고친 내용을 버리고 바꿀까요?')) { siteSel.value = site.key || ''; return; }
    if (key) r.photos = key; else delete r.photos;
    markDirty(); loadSite(key);
  }
  const move = (i, j) => { [site.items[i], site.items[j]] = [site.items[j], site.items[i]]; site.changed = true; markDirty(); draw(); site.items[j].el?.querySelector(`[data-move="${j < i ? 'up' : 'down'}"]`)?.focus(); };
  function drawItem(it, i) {
    const n = site.items.length;
    const name = `${i + 1}번째 사진`;
    const pic = it.preview ? h('img', { src: it.preview, alt: `${name} 미리보기` }) : it.id ? siteImg(`photos/${site.key}/${it.id}-480.webp`, `${name}(${it.id})`, ref, head, sig) : h('div', { class: 'ph-wait', text: '사진' });
    const cap = h('textarea', { rows: 2, maxlength: String(CAPTION_MAX), value: it.caption, placeholder: '캡션(나중에 채워도 됩니다)', oninput: e => { it.caption = e.target.value; site.changed = true; markDirty(); updateCount(); } });
    it.el = h('li', { class: 'ph-item' + (it.status === 'failed' ? ' bad' : '') },
      h('div', { class: 'ph-pic' }, pic),
      h('div', { class: 'ph-body' },
        h('label', {}, `${name} 캡션`, it.id ? h('span', { class: 'hint', text: `사진 번호 ${it.id}` }) : h('span', { class: 'hint', text: it.file?.name || '새 사진' }), cap),
        stateLine(it, 'photo'),
        h('div', { class: 'it-tools' },
          h('button', { type: 'button', 'data-move': 'up', 'aria-label': `${name} 위로`, text: '↑', disabled: i === 0, onclick: () => move(i, i - 1) }),
          h('button', { type: 'button', 'data-move': 'down', 'aria-label': `${name} 아래로`, text: '↓', disabled: i === n - 1, onclick: () => move(i, i + 1) }),
          h('button', { type: 'button', 'aria-label': `${name} 빼기`, text: '빼기', onclick: () => { if (it.status !== 'failed' && !confirm(`${name}을 뺄까요? 저장하면 사이트에서도 빠집니다.`)) return; site.items.splice(i, 1); site.changed = true; markDirty(); draw(); } }))));
    return it.el;
  }
  function draw() {
    // 표지
    const c = cover.item;
    // replaceChildren은 배열을 펴지 않고 null을 "null" 글자로 넣으므로 펴고 거른다
    coverBox.replaceChildren(...[
      c?.preview ? h('img', { class: 'cover', src: c.preview, alt: '새 표지 사진 미리보기' }) : r.cover ? siteImg(`${r.cover}-480.webp`, '지금 표지 그림', ref, head, sig) : h('p', { class: 'small muted', text: '표지 그림이 없습니다.' }),
      c ? stateLine(c, 'cover') : null,
      row(h('label', { class: 'btn small ghost file-btn' }, c ? '다른 사진으로 바꾸기' : '새 표지 사진 고르기', pickCover),
        c && c.status !== 'uploading' && c.status !== 'reading' ? h('button', { class: 'btn small ghost', type: 'button', text: '새 표지 취소', onclick: () => { S.closeReview?.(); cover.item = null; coverMsg.textContent = ''; draw(); sync(); } }) : null,
        !c && r.cover ? h('button', { class: 'btn small ghost', type: 'button', text: '표지 빼기', onclick: () => { delete r.cover; coverName.value = ''; coverMsg.textContent = '표지를 뺐습니다. 저장해야 사이트에서도 빠집니다.'; markDirty(); draw(); } }) : null),
      coverMsg
    ].flat().filter(Boolean));
    // 사진 현장
    const kids = [];
    if (!site.loaded) kids.push(h('p', { class: 'small muted', text: '사진 현장을 불러오는 중입니다…' }));
    else if (site.error) kids.push(errorBox(site.error, () => loadSite(site.key)));
    else {
      if (!site.key && !site.items.length) kids.push(h('p', { class: 'small muted', text: only ? '사진을 골라 주세요.' : '사진을 더하면 이 기록의 사진 현장이 새로 생깁니다. 게시글 안에 모아 보입니다.' }));
      if (site.items.length) kids.push(h('ol', { class: 'ph-list' }, site.items.map(drawItem)));
      const fails = site.items.filter(it => it.status === 'failed');
      kids.push(row(h('label', { class: 'btn small ghost file-btn' }, '사진 더하기(여러 장)', pickSite),
        fails.length ? h('button', { class: 'btn small', type: 'button', text: `실패한 ${fails.length}장만 다시 올리기`, onclick: () => fails.forEach(it => (it.set || it.file) && enqueue(it, 'photo')) }) : null));
      if (site.items.length) { updateCount(); kids.push(countLine); }
    }
    siteBox.replaceChildren(...kids);
  }
  const el = h('section', { class: 'box photos', 'aria-labelledby': 'photos-h' },
    h('h2', { id: 'photos-h', text: '사진' }),
    h('p', { class: 'small muted', text: `사진은 한 장당 25MB·5,000만 화소까지 됩니다. 브라우저가 사이트 크기로 줄이고 방향도 바로 세워 올립니다.${DEMO ? ' 시안에서는 사진이 이 브라우저에만 남습니다.' : ''}` }),
    only ? h('div', { class: 'field', 'data-key': 'photos' }, siteBox, msg) : [h('p', { class: 'small muted', text: '표지 사진을 넣으면 표지가 대표 사진이 되고, 표지가 없으면 사진 현장의 첫 사진이 대표 사진이 됩니다. 둘 다 넣으면 표지가 대표로 나오고 현장 사진은 첫 장부터 본문에 모두 실립니다. 유튜브 영상이 있으면 글 머리에는 영상이 나오고, 표지 사진은 목록 카드에만 쓰입니다(현장 사진은 첫 장부터 본문에 실립니다).' }),
    h('div', { class: 'field', 'data-key': 'cover' }, h('h3', { text: '표지 사진' }), coverBox,
      h('label', { class: 'small-label' }, '표지 그림 이름', h('span', { class: 'hint', text: '사이트 안 그림 이름(뒤의 -480.webp는 빼고). 새 사진을 고르면 저장할 때 정해집니다' }), coverName)),
    h('div', { class: 'field', 'data-key': 'photos' }, h('h3', { text: '사진 현장' }),
      h('label', { class: 'small-label' }, '이어 붙일 사진 현장', siteSel), siteBox, msg)]);
  draw();
  if (!carry?.site && r.photos) loadSite(r.photos, pre?.key === r.photos && pre.data ? pre : null);
  return {
    el,
    busy,
    setCover(name) { cover.item = null; if (name) r.cover = name; else delete r.cover; coverName.value = name || ''; coverMsg.textContent = ''; markDirty(); draw(); sync(); },
    changed: () => !!cover.item || site.changed,
    // 다시 얹는 화면에 넘길 것. 고치지 않은 현장은 넘기지 않아 새 화면이 최신을 읽는다
    // 저장 전 확인에 적을 사진 현장의 바뀐 것. sent: 이번에 보낼 사진 현장(없으면 고치지 않음)
    changes(sent) {
      if (!sent) return [];
      const out = [], orig = site.orig || [], now = sent.images;
      const nth = i => `${i + 1}번째 사진`;
      if (!site.sha) out.push('이 기록의 사진 현장을 새로 만듭니다.');
      const added = now.filter(im => !im.id);
      const kept = now.filter(im => im.id).map(im => String(im.id));
      const removed = orig.filter(o => !kept.includes(o.id));
      if (added.length) out.push(`현장 사진 ${added.length}장을 더합니다.`);
      if (removed.length) out.push(`현장 사진 ${removed.length}장을 뺍니다(사진 번호 ${removed.map(o => o.id).join(', ')}).`);
      now.forEach((im, i) => {
        if (!im.id) { if (im.caption) out.push(`새로 더하는 ${nth(i)} 캡션: ${im.caption}`); return; }
        const was = orig.find(o => o.id === String(im.id));
        if (was && was.caption.trim() !== im.caption) out.push(`사진 번호 ${im.id} 캡션: ${was.caption || '(없음)'} → ${im.caption || '(없음)'}`);
      });
      if (orig.filter(o => kept.includes(o.id)).map(o => o.id).join() !== kept.join()) out.push('현장 사진의 순서를 바꿉니다.');
      return out;
    },
    exportState: () => ({ coverItem: cover.item, site: site.changed ? { ...site, items: site.items.map(it => ({ ...it, el: null })) } : null }),
    captionProblems: () => !site.changed ? [] : siteProblems({ key: 'rec-check', title: 't', images: site.items.map((it, i) => ({ id: String(i + 1).padStart(2, '0'), caption: capOf(it) })) }, 'rec-check'),
    stripBadCaptions() {
      let ch = false;
      for (const it of site.items) {
        const s = stripBadCaption(it.caption || '');
        if (s !== (it.caption || '')) { it.caption = s; ch = true; }
      }
      if (ch) { site.changed = true; draw(); }
    },
    // 저장이 끝난 사진의 표시를 남기고, 지운 표지·뺀 사진은 기억에서 비운다(Codex 낮음 1·중간 2·참고 6)
    remember(k, savedData, savedSite) {
      const sig = f => ({ name: f.name, size: f.size, lastModified: f.lastModified });
      const curCover = savedData?.cover || '';
      const siteIds = savedSite?.data?.images ? new Set(savedSite.data.images.map(im => String(im.id))) : null;
      let list = pickedOf(k).filter(g => {
        if (g.role === 'cover') return !!curCover && g.cover === curCover;
        if (g.role === 'site' && savedSite && g.site === savedSite.key && siteIds) return siteIds.has(g.id);
        return true;
      });
      if (cover.item?.file && cover.item.status === 'done' && curCover) {
        list.push({ role: 'cover', cover: curCover, ...sig(cover.item.file) });
      }
      if (savedSite?.data?.images) {
        site.items.forEach((it, idx) => {
          const imId = savedSite.data.images[idx]?.id;
          if (it?.file && it.status === 'done' && imId != null) {
            list.push({ role: 'site', site: savedSite.key, id: String(imId), ...sig(it.file) });
          }
        });
      }
      setPicked(k, list);
    },
    reloadSite,
    // 저장하는 동안에는 사진 칸을 잠근다(보낸 뒤에 고른 사진이 저장에서 빠지지 않게)
    lock: on => { el.inert = on; },
    blocker(id) {
      if (busy()) return '사진을 올리는 중입니다. 다 올라간 뒤 저장해 주세요.';
      if (failed().length) return '올리지 못한 사진이 있습니다. "다시 올리기"를 누르거나 그 사진을 빼 주세요.';
      if (site.changed && !site.items.length && site.key) return only ? '사진이 한 장도 없습니다. 모두 빼려면 사진을 두고 "사진 포트폴리오에 싣기"를 꺼 주세요.' : '사진이 한 장도 없습니다. 사진을 모두 빼려면 위 "이어 붙일 사진 현장"을 "없음"으로 바꾸세요.';
      if (site.changed && !site.key && id && d.photos.some(p => p.key === recordSiteKey(id))) return `이 기록의 사진 현장(${recordSiteKey(id)})이 이미 있습니다. 위 "이어 붙일 사진 현장"에서 고른 뒤 사진을 더해 주세요.`;
      return null;
    },
    plan(id, newKey = null) {
      const out = {};
      if (cover.item?.status === 'done') out.cover = cover.item.ticket;
      if (site.changed && site.items.length) out.site = { key: site.key || newKey || recordSiteKey(id), sha: site.sha || null, images: site.items.map(it => ({ ...(it.id ? { id: it.id } : { ticket: it.ticket }), caption: capOf(it) })) };
      return out;
    },
    snapshot() {
      return {
        cover_file: cover.item?.file?.name || null,
        site_key: site.key || null,
        site_changed: site.changed,
        images: site.items.map(it => ({ ...(it.id ? { id: it.id } : {}), ...(it.file?.name ? { file: it.file.name } : {}), caption: capOf(it) }))
      };
    }
  };
}

// ---------- 사진 칸(쪽 글과 게시글 본문) ----------
// 사진을 보면서 더하고 빼고 순서를 바꾼다. 고른 사진은 브라우저가 줄여 올리고, 다 올라간 것만 img/up/<이름>으로 글에 적는다.
// 올린 그림과 표는 IndexedDB(picstore.js)에 두어, 자동 보관한 글을 되살려도 사진이 남는다. 저장할 때 새로 적힌 이름의 표를 함께 보낸다.
//   live(): 지금 화면의 글, known(): 저장소에 이미 있는 글(여기 적힌 사진은 다시 올리지 않는다)
const PIC_MAX = POST_IMAGES_MAX, TICKET_KEEP = 20 * 3600e3;
const newPicName = () => `img/up/${today().replaceAll('-', '')}-${[...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('')}`;
const syncUploading = () => { S.uploading = (S.uploaders || []).some(f => f()); };
const holds = (v, x) => v === x || (!!v && typeof v === 'object' && Object.values(v).some(y => holds(y, x)));
const uploadError = e => (e.message || '올리지 못했습니다.') + (e.extra?.problems?.length ? ' ' + e.extra.problems.join(' / ') : '');
const barOf = (it, name) => h('div', { class: 'bar', role: 'progressbar', 'aria-label': `${name} 올리기`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('span'));
function picBoard({ live, known, ref = null, head = null, sig = null }) {
  const here = S.view, myForm = S.form;
  const alive = () => S.view === here && S.form === myForm;
  const slots = new Map(); // 항목(객체) → 칸 이름 → 사진 칸
  let queue = Promise.resolve(), locked = false;
  // 목록에서 뺀 항목의 사진은 세지 않는다
  const mine = () => { const now = live(); return [...slots].filter(([owner]) => holds(now, owner)).flatMap(([, m]) => [...m.values()]); };
  const waits = () => mine().flatMap(s => s.wait);
  const busy = () => waits().some(it => it.status !== 'failed');
  const freshNames = () => { const had = picNames(JSON.stringify(known() || {})); return [...picNames(JSON.stringify(live()))].filter(n => !had.has(n)); };
  S.uploaders.push(busy);

  async function run(slot, it) {
    const on = () => alive() && slot.wait.includes(it);
    if (!on()) return;
    it.status = it.set ? 'uploading' : 'reading'; it.error = null; it.login = false; it.progress = 0; slot.draw();
    try {
      if (!it.set) {
        const bmp = await openPhoto(it.file, UPLOAD.cover.full.max);
        try { if (!on()) return; it.set = await makeSet('cover', bmp); } finally { bmp.close?.(); }
        if (!on()) return;
        it.status = 'uploading'; slot.draw();
      }
      const res = await upload('cover', it, p => { it.progress = p; slot.progress(it); });
      if (!on()) return;
      const name = newPicName();
      await putPic(name, { who: meId(), at: Date.now(), ticket: res.ticket, blobs: Object.fromEntries(Object.entries(it.set.files).map(([k, b]) => [k, blobOf(b, 'image/webp')])) });
      if (!on()) return;
      const list = slot.get(), path = name + slot.ext, at = it.replace ? list.indexOf(it.replace) : -1;
      slot.wait.splice(slot.wait.indexOf(it), 1);
      slot.files.set(path, { name: it.file.name, size: it.file.size, lastModified: it.file.lastModified });
      if (at >= 0) list[at] = path; else if (slot.max === 1) list.splice(0, 1, path); else list.push(path);
      slot.put(list, `${it.file.name}을(를) 넣었습니다. 저장해야 사이트에 실립니다.`);
    } catch (e) {
      if (!on()) return;
      Object.assign(it, { status: 'failed', login: e.status === 401, error: uploadError(e) });
      slot.draw();
    }
    syncUploading();
  }
  const enqueue = (slot, it) => { it.status = 'new'; queue = queue.then(() => run(slot, it)); syncUploading(); };

  // 사진 칸 하나. spec: { get, set, max, ext, label, key, hint, cover(대표로 고르기), coverName }
  function widget(owner, spec) {
    if (!slots.has(owner)) slots.set(owner, new Map());
    const m = slots.get(owner);
    const slot = m.get(spec.key) || { wait: [], files: new Map(), msg: '', undo: null };
    m.set(spec.key, slot);
    Object.assign(slot, { max: PIC_MAX, ext: '', ...spec });
    const box = h('div', { class: 'pics-in' }), msg = h('p', { class: 'small', role: 'status', text: slot.msg });
    slot.box = box; box.inert = locked;
    const say = text => { slot.msg = text; msg.textContent = text; };
    const add = (files, replace = null) => {
      if (S.busy) { toast('저장이 끝난 뒤 사진을 다시 골라 주세요.'); return; }
      const list = slot.get(), fresh = [], dup = [];
      const seen = [...slot.wait.map(it => it.file), ...[...slot.files].filter(([p]) => list.includes(p)).map(([, f]) => f)];
      for (const f of files) if (seen.some(g => sameFile(f, g))) dup.push(f.name); else { seen.push(f); fresh.push(f); }
      const more = dup.length ? `이미 넣은 사진입니다: ${dup.join(', ')}. 같은 사진은 한 번만 넣습니다.` : '';
      if (!fresh.length) { say(more); return; }
      const room = slot.max - list.length - slot.wait.filter(it => !it.replace).length;
      if (!replace && slot.max > 1 && fresh.length > room) { say(`사진은 ${slot.max}장까지 넣습니다. 지금 ${Math.max(0, room)}장 더 넣을 수 있는데 ${fresh.length}장을 골랐습니다.`); return; }
      if (freshNames().length + waits().length + fresh.length > PICS_MAX) { say(`한 번 저장할 때 새 사진은 ${PICS_MAX}장까지 넣습니다. 지금까지 고친 것을 저장한 뒤 이어서 넣어 주세요.`); return; }
      say(more);
      for (const f of slot.max === 1 ? fresh.slice(0, 1) : fresh) { const it = { file: f, replace, status: 'new' }; slot.wait.push(it); enqueue(slot, it); }
      S.closeReview?.();
      slot.draw();
    };
    const picker = (text, name, replace = null) => h('label', { class: 'btn small ghost file-btn' }, text, h('input', { type: 'file', accept: 'image/*', class: 'vh', 'aria-label': name, multiple: slot.max > 1 && !replace, onchange: e => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) add(fs, replace); } }));
    slot.put = (list, text) => { slot.set(list); spec.dirty(); say(text || ''); slot.draw(); };
    slot.progress = it => { const b = it.el?.querySelector('.bar'); if (!b) return; const n = Math.round(it.progress * 100); b.setAttribute('aria-valuenow', String(n)); b.firstChild.style.width = n + '%'; };
    const change = (i, j) => { // i번째를 j번째 자리로
      const list = slot.get(); list.splice(j, 0, ...list.splice(i, 1));
      slot.undo = null; slot.put(list, `${i + 1}번째 사진을 ${j + 1}번째로 옮겼습니다.`);
      const li = slot.box.querySelectorAll('.pic')[j], want = li?.querySelector(j < i ? '[data-pic="up"]' : '[data-pic="down"]');
      (want?.disabled ? li.querySelector('[data-pic]:not(:disabled)') : want)?.focus();
    };
    const drop = i => {
      const list = slot.get(), [gone] = list.splice(i, 1);
      slot.undo = { gone, i, cover: slot.coverName?.() }; slot.put(list, `${i + 1}번째 사진을 뺐습니다. 저장해야 사이트에서도 빠집니다.`);
      slot.box.querySelector('[data-pic-undo]')?.focus();
    };
    const undo = () => { const { gone, i } = slot.undo, list = slot.get(); slot.undo = null; if (list.length < slot.max && !list.includes(gone)) list.splice(i, 0, gone); slot.put(list, '뺀 사진을 되돌렸습니다.'); slot.box.querySelectorAll('.pic')[i]?.querySelector('[data-pic="drop"]')?.focus(); };
    slot.draw = () => {
      const list = slot.get(), one = slot.max === 1;
      const nth = i => one ? spec.label : `${spec.label} ${i + 1}번째`;
      const cover = slot.coverName?.();
      box.replaceChildren(...[
        list.length ? h('ol', { class: 'pics' + (one ? ' one' : '') }, list.map((p, i) => h('li', { class: 'pic' },
          h('div', { class: 'pic-img' }, siteImg(smallOf(p), nth(i), ref, head, sig)),
          h('p', { class: 'pic-n' }, one ? '' : `${i + 1}번째`, !one && i === 0 && spec.first ? h('span', { class: 'tag', text: spec.first }) : null, cover && cover === p ? h('span', { class: 'tag lamp', text: '표지' }) : null, picNames(p).size && freshNames().includes([...picNames(p)][0]) ? h('span', { class: 'tag', text: '저장 전' }) : null),
          h('div', { class: 'it-tools' },
            one ? null : h('button', { type: 'button', 'data-pic': 'up', 'aria-label': `${nth(i)} 앞으로`, text: '←', disabled: i === 0, onclick: () => change(i, i - 1) }),
            one ? null : h('button', { type: 'button', 'data-pic': 'down', 'aria-label': `${nth(i)} 뒤로`, text: '→', disabled: i === list.length - 1, onclick: () => change(i, i + 1) }),
            !one && i > 1 ? h('button', { type: 'button', 'data-pic': 'first', 'aria-label': `${nth(i)} 맨 앞으로`, text: '맨 앞', onclick: () => change(i, 0) }) : null,
            h('button', { type: 'button', 'data-pic': 'drop', 'aria-label': `${nth(i)} 빼기`, text: '빼기', onclick: () => drop(i) }),
            slot.onCover && cover !== p && !/\.\w+$/.test(p) ? h('button', { type: 'button', 'data-pic': 'cover', 'aria-label': `${nth(i)} 표지로`, text: '표지로', onclick: () => { slot.onCover(p); say(`${i + 1}번째 사진을 표지로 골랐습니다.`); slot.draw(); } }) : null),
          picker('바꾸기', `${nth(i)} 바꾸기`, p)))) : h('p', { class: 'small muted', text: '사진이 없습니다.' }),
        slot.wait.length ? h('ul', { class: 'pic-wait' }, slot.wait.map(it => { it.el = h('li', { class: it.status === 'failed' ? 'bad' : '' },
          h('p', { class: 'small', text: `${it.file.name} · ${it.status === 'failed' ? '올리지 못했습니다' : it.status === 'uploading' ? '올리는 중입니다…' : it.status === 'reading' ? '줄이는 중입니다…' : '차례를 기다립니다'}` }),
          it.status === 'uploading' ? barOf(it, it.file.name) : null,
          it.status === 'failed' ? h('p', { class: 'ferr', role: 'alert', text: it.error }) : null,
          row(it.login ? loginBtn() : null,
            it.status === 'failed' ? h('button', { class: 'btn small', type: 'button', text: '다시 올리기', onclick: () => { enqueue(slot, it); slot.draw(); } }) : null,
            h('button', { class: 'btn small ghost', type: 'button', 'aria-label': `${it.file.name} 올리지 않기`, text: '올리지 않기', onclick: () => { slot.wait.splice(slot.wait.indexOf(it), 1); slot.draw(); syncUploading(); } }))); return it.el; })) : null,
        row(one && list.length ? null : slot.max > 1 && list.length >= slot.max ? null : picker(one ? '사진 고르기' : '사진 더하기(여러 장)', `${spec.label} ${one ? '고르기' : '더하기'}`),
          slot.undo ? h('button', { class: 'btn small ghost', type: 'button', 'data-pic-undo': '', text: '방금 뺀 사진 되돌리기', onclick: undo }) : null,
          one ? null : h('span', { class: 'small muted', text: `${list.length}/${slot.max}장` })),
        msg].filter(Boolean));
      syncUploading();
    };
    slot.draw();
    return h('div', { class: 'field pics-box', 'data-key': spec.at, role: 'group', 'aria-label': spec.label, tabindex: '-1' }, h('span', { class: 'lab', text: spec.label }), spec.hint ? h('span', { class: 'hint', text: spec.hint }) : null, box);
  }
  const unfinished = () => busy() ? '사진을 올리는 중입니다. 다 올라간 뒤 저장해 주세요.' : waits().length ? '올리지 못한 사진이 있습니다. "다시 올리기"나 "올리지 않기"를 눌러 주세요.' : null;
  return {
    widget, busy, unfinished, blocker: unfinished,
    redraw: owner => slots.get(owner)?.forEach(s => s.draw()),
    lock: on => { locked = on; for (const m of slots.values()) for (const s of m.values()) if (s.box) s.box.inert = on; },
    exportState: () => null, changed: () => false, reloadSite: async () => {},
    count: () => freshNames().length,
    // 저장할 때: 새로 적힌 사진마다 표를 찾는다. 하루 가까이 지난 표는 보관한 그림으로 다시 올려 새로 받는다
    async tickets(content, setState) {
      const had = picNames(JSON.stringify(known() || {})), out = {};
      for (const n of picNames(JSON.stringify(content))) {
        if (had.has(n)) continue;
        let rec = await getPic(n).catch(() => null);
        if (!rec) throw new ApiError(422, '새로 올린 사진 가운데 이 브라우저에 남아 있지 않은 것이 있습니다. "저장 전" 표시가 있고 그림이 보이지 않는 사진을 빼고 다시 골라 주세요.');
        if (Date.now() - rec.at > TICKET_KEEP) {
          setState?.('올린 지 오래된 사진을 다시 올리는 중입니다…');
          const files = {};
          for (const [k, b] of Object.entries(rec.blobs)) files[k] = await b64Of(b);
          rec = { ...rec, at: Date.now(), ticket: (await upload('cover', { set: { files } })).ticket };
          await putPic(n, rec);
        }
        out[n] = rec.ticket;
      }
      return Object.keys(out).length ? { pics: out } : {};
    }
  };
}
// 쪽 글에서 사진 칸을 두는 곳. 스토리와 비전은 여러 장(imgs), 사랑과 평화는 대표 한 장(img)과 나머지(more), 나머지는 한 장(img·portrait)
// hide: 사진 칸이 대신하므로 글자 칸으로 내지 않는 칸
function picSpec(ctx, path, obj) {
  const at = `${ctx.file.replace(/^content\/|\.json$/g, '')}#${fieldPath(path)}`;
  const list = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : [];
  if (at === 'story#chapters[]') return {
    key: 'imgs', at: path + '.imgs', hide: ['imgs', 'img', 'more_imgs'], label: '장 사진',
    get: () => [...new Set([...list(obj.imgs), obj.img, ...(obj.more_imgs || []).filter(m => !m?.hidden).map(m => m?.img)].filter(Boolean))],
    // 옛 칸(img, more_imgs)에 적힌 사진도 화면에 나오므로, 뺀 사진은 거기서도 뺀다
    set: v => { obj.imgs = v; if (obj.img && !v.includes(obj.img)) obj.img = v[0] || ''; if (obj.more_imgs) obj.more_imgs = obj.more_imgs.filter(m => m?.hidden || v.includes(m?.img)); }
  };
  if (at === 'career#stages[].topics[]') return { key: 'imgs', at: path + '.imgs', hide: ['imgs'], label: '주제 사진', max: 3, hint: '주제마다 석 장까지 넣습니다.', get: () => list(obj.imgs), set: v => { obj.imgs = v; } };
  if (at === 'love#items[]') return {
    key: 'imgs', at: path + '.img', hide: ['img', 'more'], label: '쪽지 사진', ext: '.webp', first: '대표', hint: '첫 사진이 대표 사진입니다.',
    get: () => [obj.img, ...list(obj.more)].filter(Boolean),
    set: v => { if (v[0] !== obj.img) delete obj.focus; obj.img = v[0] || ''; if (v.length > 1 || obj.more) obj.more = v.slice(1); }
  };
  const k = ['img', 'portrait'].find(x => Object.hasOwn(obj, x) && (obj[x] === null || typeof obj[x] === 'string'));
  if (!k || lockOf(ctx, path ? `${path}.${k}` : k, obj) !== null) return null;
  return { key: k, at: path ? `${path}.${k}` : k, hide: [k], label: labelOf(k) === '그림' ? '사진' : labelOf(k), ext: '.webp', max: 1,
    hint: at === 'npo#cards[]' ? '"앞에 보이기"를 켠 단체에만 사진이 나옵니다.' : null,
    get: () => obj[k] ? [obj[k]] : [], set: v => { if ((v[0] || '') !== (obj[k] || '')) { delete obj.focus; obj[k] = v[0] || ''; } } };
}
// 항목마다 숨기기 단추를 두는 목록(build.mjs가 hidden을 거르는 곳)
const HIDEABLE = new Set(['story#chapters[]', 'career#stages[].topics[]', 'career#stages[].topics[].items[]', 'love#items[]', 'npo#cards[]', 'npo#more[]', 'npo#more[].projects[]', 'npo#volunteers[]']);
const canHide = (ctx, path) => !ctx.readOnly && HIDEABLE.has(`${ctx.file.replace(/^content\/|\.json$/g, '')}#${fieldPath(path)}`);
// 공개 쪽의 '이 자리 고치기' 주소: chapters.3은 보이는 것 가운데 셋째, cards.=이름은 그 이름의 항목
function spotPath(data, at) {
  let v = data, out = '';
  const [head, name] = at.split('.=');
  const step = (i, k) => { v = v?.[k]; out += typeof i === 'number' ? `[${i + 1}]` : (out ? '.' : '') + i; };
  for (const s of head.split('.')) {
    if (/^\d+$/.test(s) && Array.isArray(v)) { const i = v.indexOf(v.filter(x => !x?.hidden)[Number(s) - 1]); if (i < 0) return out; step(i, i); } else if (v && Object.hasOwn(v, s)) step(s, s); else return out;
  }
  if (name !== undefined && Array.isArray(v)) { const i = v.findIndex(x => x?.name === name && !x.hidden); if (i >= 0) step(i, i); }
  return out;
}
const splitSpot = rest => { const i = rest.indexOf('/at/'); return i < 0 ? [rest, null] : [rest.slice(0, i), rest.slice(i + 4)]; };
// 그 자리로 옮기는 일은 화면을 다 그리고 맨 위로 올린 뒤(route)에 한다
const jumpTo = key => () => {
  const el = key && [...main.querySelectorAll('[data-key]')].find(x => x.dataset.key === key);
  if (!el) return;
  el.classList.add('jumped');
  el.scrollIntoView({ block: 'start' });
  (el.querySelector(':scope > summary') || (el.setAttribute('tabindex', '-1'), el)).focus({ preventScroll: true });
};

// ---------- 쪽 글 ----------
// 사이트에 나오지 않는 칸(A6). tools/build.mjs가 읽지 않거나 공개 사이트에 내지 않는 칸이다(research/admin-v8.md "후속 2"의 표).
// '*'는 파일 전체(talks.json은 tools/backup.mjs만 읽는다. 화면 맨 위에 알린다). 맨 위 칸은 따로 묶고, 목록 안의 칸은 제자리에서 보기만 되게 둔다
const NOT_SHOWN = {
  'content/talks.json': '*',
  'content/profile.json': ['intro', 'identity'],
  'content/story.json': ['long_read', 'chapters[].caption', 'chapters[].more_imgs[].caption'],
  'content/npo.json': ['cards[].area'],
  'content/press.json': ['categories[].context'],
  'content/career.json': ['stages[].topics[].sensitive']
};
const notShownFile = path => NOT_SHOWN[path] === '*';
const isNotShown = (path, p) => notShownFile(path) || (Array.isArray(NOT_SHOWN[path]) && NOT_SHOWN[path].includes(fieldPath(p)));
// 주인만 바로 저장하는 쪽(서버 OWNER_ONLY)에서 무엇 때문인지
const OWNER_NOTE = { support: '후원 계좌가', profile: '연락처가' };
async function viewPages() {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  show(
    h('div', { class: 'head' }, h('h1', { text: '쪽 글' })),
    h('p', { class: 'muted', text: '사이트 여러 쪽에 나오는 글입니다. 고칠 쪽을 고르세요.' }),
    h('ul', { class: 'list' }, Object.entries(PAGE_FILES).filter(([n]) => d.files[n]).map(([n, label]) => h('li', {}, h('a', { class: 'item', href: '#page/' + n }, h('span', { class: 't' }, label,
      S.me.owner_only?.includes(`content/${n}.json`) ? h('span', { class: 'tag', text: '주인만 바로 저장' }) : null,
      notShownFile(`content/${n}.json`) ? h('span', { class: 'tag hid', text: '사이트에 안 나옴' }) : null), h('span', { class: 'm', text: `content/${n}.json` }))))));
}
const LABELS = {
  did_groups: '한 일(소제목으로 묶음, 화면에 이것이 나옴)', imgs: '장 사진', portfolio: '관련 포트폴리오', news: '관련 소식', vision: '관련 비전', cat: '주제', to: '연결 대상', images: '본문 사진',
  long_read: '긴 글 주소', closing: '맺음말', chapters: '장', years: '기간', label: '이름표', title: '제목', img: '그림', caption: '그림 설명', paragraphs: '문단', more_imgs: '그림 더',
  hidden: '숨기기(사이트에 싣지 않음)', first_written: '처음 쓴 글', book: '책', chapter: '장 이름', talk: '발제', groups: '묶음', heading: '소제목', items: '항목', cards: '카드', name: '이름',
  role: '맡은 일', area: '분야', summary: '요약', problem: '문제', direction: '방향', did: '한 일', changed: '바뀐 것', next: '다음 할 일', featured: '앞에 보이기', planned: '계획 중',
  more: '더 보기', start: '시작', projects: '프로젝트', field: '분야', text: '글', compact: '짧게 보이기', key: '키(주소에 쓰임)', aliases: '다른 이름', about: '소개', sections: '묶음',
  url: '주소', no_years: '기간 숨기기', head: '제목', stages: '단계', lead: '첫머리', topics: '주제', body: '본문', records: '관련 기록 id', sensitive: '민감 주제 검토 표시(시안에만 보임)',
  img_credit: '그림 출처', account_label: '계좌 이름', account: '계좌', tax_note: '세액공제 안내', why: '후원이 필요한 까닭', use: '후원금 쓰는 곳', parti: '빠띠 후원', orgs: '단체',
  lecture: '강의', courses: '과정', price: '값', shoot: '촬영', extra: '더 알릴 것', output: '결과물', notes: '알아 둘 점', postcard: '엽서', form: '신청서 주소', dream: '꿈', mission: '사명',
  mission_bold: '사명(굵게)', email: '이메일', contact_guide: '연락 안내', type: '갈래', sns: 'SNS', hero: '첫 화면', img_m: '휴대폰 그림', alt: '그림 대체글', focus: '그림 초점',
  portrait: '얼굴 사진', press_mentions: '언론 보도', identity: '소개 줄', ai_note: 'AI 안내', categories: '분류', context: '설명', research: '연구', study: '공부', policy: '정책 제안',
  pt: '발표', date: '날짜', talks: '발제', books: '저술', description: '설명', intro: '소개글',
  // 기록 칸(비교 화면에서 쓴다)
  kind: '분류', org: '단체', outlet: '원문이 실린 매체', press: '기자 포트폴리오 분류', post: '게시글', result: '성과', sources: '근거 주소', links: '관련 링크', video: '유튜브 영상 주소',
  photos: '사진 현장', cover: '표지 그림', image: '대표 그림 주소', areas: '더 보일 분야', sub: '외주용역 갈래', id: 'id', memo: '돌려보내는 까닭'
};
// 화면에 보이지 않고 작업에만 쓰는 칸. 양식에는 내지 않고 그대로 둔다
const INTERNAL = new Set(['notion_title', 'archive', 'from', 'source', 'new_v7', 'hero_old', 'press_mentions_old', 'note', 'needs_check', 'shot_source', 'cover_source', 'orig']);
const IMG = /^(img|photos|og|assets)\/\S+\.(webp|jpe?g|png|svg|gif)$/i;
const labelOf = k => LABELS[k] || k;
const kindOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
const hiddenField = k => k.startsWith('_') || INTERNAL.has(k);
function blank(v) {
  if (typeof v === 'string' || v === null) return '';
  if (typeof v === 'number') return 0;
  if (typeof v === 'boolean') return false;
  if (Array.isArray(v)) return [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !hiddenField(k)).map(([k, x]) => [k, blank(x)]));
  return '';
}
const itemName = (x, i) => {
  const s = x && typeof x === 'object' ? x.title || x.name || x.label || x.heading || x.text || x.years || Object.values(x).find(v => typeof v === 'string' && v) || '' : String(x ?? '');
  return `${i + 1}. ${String(s).slice(0, 60)}`;
};
async function viewPage(rest) {
  const [name, at] = splitSpot(rest);
  if (name === 'photos') { go('photos'); return; }
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  const meta = d.files[name];
  if (!meta) { show(back('pages', '쪽 글'), problemsBox('없는 쪽입니다: ' + name), strandedBox('page/' + name)); return; }
  const f = await api('GET', 'file?path=' + encodeURIComponent(meta.path));
  if (S.view !== here) return;
  const inline = takeInline('page/' + name);
  const spot = at ? spotPath(f.data, at) : '';
  pageForm(name, { ...f, label: meta.label }, { fresh: true, spot, ...inlinePage(inline, f) });
  if (spot) S.jump = jumpTo(spot);
  if (inline) askInline(here);
}
const niceField = f => f.split(/\[\]\.|\./).map(labelOf).join(' › ');
function pageForm(name, f, opts = {}) {
  const here = S.view, myForm = {};
  S.form = myForm;
  S.uploading = false; S.uploaders = [];
  const alive = () => S.view === here && S.form === myForm;
  const branch = opts.branch || null;
  const screen = branch ? `fix/${branch}/${f.path}` : 'page/' + name;
  const repo = f.repo || f;
  const draft = opts.state ? clone(opts.state) : clone(f.data);
  const owner = !!S.me.owner;
  const readOnly = notShownFile(f.path);
  const ownerFs = ownerFieldsOf(f.path);
  const ctx = { open: new Set(), errors: new Map(), dirty: markDirty, file: f.path, owner, readOnly, hid: new WeakSet() };
  if (opts.spot) for (let i = 0; i < opts.spot.length; i++) if (opts.spot[i] === ']') ctx.open.add(opts.spot.slice(0, i + 1));
  ctx.pics = picBoard({ live: () => draft, known: () => repo.data, ref: branch, head: f.head || null, sig: f.raw_sig || null });
  const form = h('div', { class: 'form' });
  const errBox = h('div');
  ctx.render = () => { const y = window.scrollY; form.replaceChildren(...pageFields(draft, ctx)); window.scrollTo(0, y); };
  ctx.render();
  // 되살릴 때 주소를 채우지 못한 항목(opts.gaps). 다시 적으면 알림에서 빠지고, 비운 채 저장하면 한 번 더 묻는다
  const gapItems = list => (list || []).map(g => ({ ...g, x: draft[g.head][g.i] }));
  const blanks = gapItems(opts.gaps?.blank), renamed = gapItems(opts.gaps?.renamed);
  const gapNames = list => list.filter(g => draft[g.head].includes(g.x)).map(g => (g.x.name ? String(g.x.name) : `이름 없는 ${labelOf(g.head)} ${draft[g.head].indexOf(g.x) + 1}번`)).join(', ');
  const blankNames = () => gapNames(blanks.filter(g => !g.x[g.key]));
  const gapBox = h('div', { class: 'note bad-note', role: 'alert' });
  const drawGaps = () => {
    const b = blankNames(), r = gapNames(renamed);
    gapBox.replaceChildren(...[
      b ? h('p', {}, h('b', { text: `주소를 다시 적어 주세요: ${b}` }), ' 주소는 자동 보관하지 않습니다. 지금 저장된 목록에서 같은 항목을 찾지 못해 비워 두었습니다. 비운 채 저장하면 사이트에서 그 이름에 링크가 걸리지 않습니다.') : null,
      r ? h('p', {}, h('b', { text: `주소가 맞는지 봐 주세요: ${r}` }), ' 이름을 고친 항목이라 지금 저장된 주소로 채웠습니다.') : null].filter(Boolean));
    gapBox.hidden = !b && !r;
  };
  drawGaps();
  if (blanks.length || renamed.length) {
    form.addEventListener('change', drawGaps);
    ctx.dirty = () => { markDirty(); drawGaps(); };
  }
  const proposal = !!f.proposal;
  const saveBtn = h('button', { class: 'btn main', type: 'button', text: branch ? '제안 다시 보내기' : proposal ? '제안 보내기' : '저장' });
  const branchNote = branch ? h('p', { class: 'note', text: '보낸 제안의 내용입니다. 고쳐서 다시 보내면 같은 제안에 들어가고 관리자 화면에 "고쳐 보냄"으로 보입니다.' }) : null;
  const fixNoteEl = branch ? fixNote(f) : null;
  const saveBar = readOnly ? null : h('div', { class: 'savebar' }, h('div', { class: 'savebar-in' }, h('span', { class: 'state', role: 'status', text: startState(opts, proposal) }), saveBtn));
  const session = readOnly ? null : createDraftSession(draftStore, {
    kind: 'page',
    screen,
    path: f.path,
    ownId: opts.ownId || null,
    restoredSource: opts.restoredSource,
    sha: f.sha,
    base: f.data,
    main: f.main || null,
    savedRef: f.data,
    repoSavedRef: repo.data,
    rebased: !!f.rebased,
    ownerFields: OWNER_FIELDS,
    getState: () => draft,
    getOwnerLost: () => (owner ? ownerLoss(f.path, draft, f.data, OWNER_FIELDS) : '')
  });
  S.session = session;
  S.banner = readOnly ? null : restoreBanner(screen, repo.sha,
    (dft, restoredSource) => {
      const x = restoredFile(f, dft), asIs = ownerEdited(f.path, dft), state = asIs ? dft.state : fitOwner(f.path, dft.state, repo.data, x.data);
      const gaps = owner && !asIs ? ownerGaps(f.path, dft.state, repo.data, x.data, OWNER_FIELDS) : null;
      // 지금 주인 칸에 맞추느라 보관본과 달라졌으면 맞춘 글도 보관한다
      const fitted = !owner && !draftStore.sameJson(stripOwner(f.path, state), dft.state);
      pageForm(name, { ...x, data: fitOwner(f.path, x.data, repo.data, x.data) }, { state, restored: true, restoredSource, fitted, gaps, branch });
    },
    {
      kind: 'page',
      path: f.path,
      savedRef: repo.data,
      owner: ownerFs.length > 0,
      excludeId: session.id,
      fresh: !!opts.fresh,
      beforeRestore: () => session.beforeRestore(msg => confirm(msg)),
      onDiscard: (targetId, expected) => { const result = session.discardDraft(targetId, expected); S.dirty = session.dirty; stateText(); return result; }
    });
  const stripObjBad = (v, path = '') => {
    if (typeof v === 'string') return stripBadText(v);
    if (Array.isArray(v)) return v.map((x, i) => stripObjBad(x, `${path}[${i + 1}]`));
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) {
        if (k.startsWith('_')) continue;
        const p = path ? `${path}.${k}` : k;
        if (!owner && isOwnerField(f.path, fieldPath(p), v)) continue;
        if (isNotShown(f.path, p)) continue;
        v[k] = stripObjBad(v[k], p);
      }
    }
    return v;
  };
  const stripBadBtn = list => list?.some(isBadCharMsg)
    ? row(h('button', { class: 'btn small main', type: 'button', text: '숨은 문자 지우기', onclick: () => {
      stripObjBad(draft);
      ctx.errors = new Map();
      ctx.render();
      errBox.replaceChildren();
      markDirty();
      toast('숨은 문자를 지웠습니다. 내용을 확인한 뒤 다시 저장해 주세요.');
    } }))
    : null;
  const showProblems = list => {
    ctx.errors = new Map(list.map(p => [pageKeyOf(p), p]).filter(([k]) => k));
    for (const k of ctx.errors.keys()) for (let i = 0; i < k.length; i++) if (k[i] === ']') ctx.open.add(k.slice(0, i + 1));
    ctx.render();
    return markFields(form, list, pageKeyOf);
  };
  const title = f.label || PAGE_FILES[name] || name;
  const saver = readOnly ? null : formSaver({
    kind: 'page', file: f, from: f.data, live: () => draft, branch, session, alive, errBox, formEl: form, saveBtn, photos: ctx.pics,
    prepare: ({ preview = false } = {}) => {
      const wait = ctx.pics.blocker();
      if (wait) { errBox.replaceChildren(problemsBox(wait)); errBox.scrollIntoView({ block: 'center' }); return null; }
      const mine = clone(draft);
      const local = pageProblems(f.data, mine).problems;
      if (local.length) { errBox.replaceChildren(problemsBox('고칠 곳이 있어 저장하지 않았습니다.', local, stripBadBtn(local))); showProblems(local)?.focus(); return null; }
      const left = blankNames();
      if (left && !preview && !confirm(`주소를 비워 둔 항목이 있습니다: ${left}. 이대로 저장하면 사이트에서 그 이름에 링크가 걸리지 않습니다. 저장할까요?`)) { gapBox.scrollIntoView({ block: 'center' }); return null; }
      const body = { path: f.path, sha: f.sha, content: mine, ...(branch ? { branch, main_sha: f.main_sha ?? null } : {}) };
      return { path: f.path, title, mine, body, before: async setState => { Object.assign(body, await ctx.pics.tickets(mine, setState)); } };
    },
    describe: req => {
      const left = blankNames();
      return { before: repo.data, after: req.mine, proposes: proposal, notes: [...reviewNotes(proposal, branch), ...(ctx.pics.count() ? [`사진 ${ctx.pics.count()}장을 새로 올립니다.`] : []), ...(left ? [`주소를 비워 둔 항목이 있습니다: ${left}. 이대로 저장하면 사이트에서 그 이름에 링크가 걸리지 않습니다.`] : [])] };
    },
    readLatest: async () => (branch ? readFix(branch, f.path) : { file: await api('GET', 'file?path=' + encodeURIComponent(f.path)) }),
    reopen: (f2, more) => keepFocus(() => pageForm(name, { ...f, rebased: undefined, ...f2, label: f.label, repo: undefined }, { branch, ...more })),
    stay: more => keepFocus(() => pageForm(name, more.state ? f : repoFile(f), more)),
    showProblems,
    stripBtn: stripBadBtn,
    copyText: () => JSON.stringify(stripOwner(f.path, draft), null, 2),
    goneEls: [branchNote, fixNoteEl, saveBar]
  });
  show(
    branch ? back('proposal/' + branch, '제안') : back('pages', '쪽 글'),
    h('div', { class: 'head' }, h('h1', { text: title }), h('span', { class: 'muted small', text: f.path })),
    readOnly ? h('p', { class: 'note', text: `이 쪽 글(${f.path})은 지금 사이트에 나오지 않습니다. 고쳐도 반영되지 않아 보기만 됩니다. 백업 파일에는 들어갑니다.` }) : null,
    branchNote,
    fixNoteEl,
    S.banner?.els,
    readOnly ? strandedBox(screen) : null,
    opts.keep ? keepNote(opts.keep) : null,
    proposal && isAdmin() && !branch ? h('p', { class: 'note', text: `${OWNER_NOTE[name] || '후원 계좌나 연락처가'} 든 쪽이라 사이트 주인(차종관 님)만 바로 저장합니다. 저장하면 편집 제안이 되고 주인이 승인합니다.` }) : null,
    !owner && ownerFs.length && !readOnly ? h('p', { class: 'note', text: `${ownerFs.map(niceField).join(', ')} 칸${ownerFs.some(x => x.includes('[].')) ? '과 주소가 있는 항목의 이름' : ''}은 차종관 님만 고칠 수 있어 보기만 됩니다. 다른 칸은 고쳐도 됩니다.` }) : null,
    owner && ownerFs.length && !readOnly ? h('p', { class: 'note', text: `${ownerFs.map(niceField).join(', ')} 칸은 이 브라우저 자동 보관에 넣지 않습니다. 고쳤으면 저장한 뒤에 이 화면을 떠나세요.` }) : null,
    readOnly ? null : h('p', { class: 'note', text: '칸을 지우거나 새로 만들지는 못합니다. 목록 항목은 더하거나 빼고 순서도 바꿉니다. 작업 메모 칸은 화면에 없고 그대로 남습니다.' }),
    gapBox.hidden ? null : gapBox,
    errBox, form,
    branch || readOnly ? null : historyBox(f.path, { current: () => repo.data, sha: () => repo.sha, ...saver.revertHooks }),
    saveBar);
  if (opts.saveNow || opts.keep || opts.fitted || (f.rebased && !opts.state)) markDirty();
  if (opts.cleared) S.session?.onStorageClear();
  if (opts.saveNow) saver.save();
}
// 쪽 글의 맨 위 칸들. 사이트에 나오지 않는 맨 위 칸(profile.intro, story.long_read)은 따로 묶어 보기만 하게 둔다(A6).
// 목록 안의 칸(cards[].area, stages[].topics[].sensitive)은 제자리에서 보기만 되고 옆에 까닭을 적는다(lockOf)
function pageFields(obj, ctx) {
  const spec = ctx.readOnly ? null : picSpec(ctx, '', obj);
  const keys = Object.keys(obj).filter(k => !hiddenField(k) && !spec?.hide.includes(k));
  const off = ctx.readOnly ? [] : keys.filter(k => isNotShown(ctx.file, k));
  const out = keys.filter(k => !off.includes(k)).map(k => valueField(obj, k, obj[k], k, ctx, labelOf(k)));
  if (spec) out.unshift(ctx.pics.widget(obj, { ...spec, dirty: () => ctx.dirty() }));
  if (off.length) out.push(h('fieldset', { class: 'not-shown' }, h('legend', { text: '사이트에 나오지 않는 칸' }),
    h('p', { class: 'small muted', text: '지금 사이트에 쓰이지 않는 칸입니다. 고쳐도 반영되지 않아 보기만 됩니다.' }),
    off.map(k => valueField(obj, k, obj[k], k, ctx, labelOf(k)))));
  return out;
}
// 칸 경로는 서버 검사(pageProblems)와 같은 꼴: chapters[2].title (목록 번호는 1부터)
function fieldsOf(obj, path, ctx) {
  const spec = ctx.readOnly ? null : picSpec(ctx, path, obj);
  const hides = canHide(ctx, path);
  const out = Object.entries(obj).filter(([k]) => !hiddenField(k) && !spec?.hide.includes(k) && !(hides && k === 'hidden')).map(([k, v]) => valueField(obj, k, v, path ? path + '.' + k : k, ctx, labelOf(k)));
  if (spec) out.unshift(ctx.pics.widget(obj, { ...spec, dirty: () => ctx.dirty() }));
  return out;
}
// 이 칸을 읽기만 하는가와 그 까닭. 주인 칸(A5), 사이트에 나오지 않는 칸·파일(A6)
function lockOf(ctx, path, item) {
  if (!ctx?.file) return null;
  if (ctx.file === 'content/profile.json' && path.startsWith('hero.')) return '표지 사진 바꾸기에서 고쳐 주세요';
  if (!ctx.owner && isOwnerField(ctx.file, fieldPath(path), item)) return isOwnerField(ctx.file, fieldPath(path)) ? '차종관 님만 고칠 수 있습니다' : '주소가 있는 항목의 이름은 차종관 님만 고칠 수 있습니다';
  if (ctx.readOnly) return '';
  if (isNotShown(ctx.file, path)) return '사이트에 나오지 않는 칸이라 보기만 됩니다';
  return null;
}
function primInput(parent, key, v, label, path, ctx) {
  const lock = lockOf(ctx, path, parent);
  const ro = lock !== null;
  if (key === 'cat' && ctx.file === 'content/love.json') return field(label, h('select', { disabled: ro, value: v, onchange: e => { parent[key] = e.target.value; markDirty(); } }, ['음악/영화', '사진/기록', '여행/일상', '사람/생각'].map(text => h('option', { text, value: text }))), lock, path);
  if (typeof v === 'boolean') return h('label', { class: 'check', 'data-key': path }, h('input', { type: 'checkbox', checked: v, disabled: ro, onchange: e => { parent[key] = e.target.checked; markDirty(); } }), label, lock ? h('span', { class: 'hint', text: lock }) : null);
  if (typeof v === 'number') return field(label, h('input', { type: 'number', value: String(v), readonly: ro, oninput: e => { parent[key] = Number(e.target.value) || 0; markDirty(); } }), lock || null, path);
  const s = v ?? '';
  const long = s.length > 60 || s.includes('\n');
  const img = h('img', { class: 'cover', alt: '', hidden: !IMG.test(s), src: IMG.test(s) ? imageUrl(s) : null });
  const onInput = e => { const x = e.target.value; parent[key] = v === null && x === '' ? null : x; img.hidden = !IMG.test(x); if (IMG.test(x)) img.src = imageUrl(x); markDirty(); };
  const el = long ? h('textarea', { value: s, readonly: ro, oninput: onInput, rows: Math.min(10, Math.ceil(s.length / 40) + 1) }) : h('input', { type: 'text', value: s, readonly: ro, oninput: onInput });
  return field(label, h('div', {}, el, IMG.test(s) || /img|portrait|photo/i.test(String(key)) ? img : null), lock || null, path);
}
function valueField(parent, key, v, path, ctx, label) {
  const k = kindOf(v);
  if (k === 'array') return arrayField(parent, key, v, path, ctx, label);
  if (k === 'object') return h('fieldset', { 'data-key': path }, h('legend', { text: label }), fieldsOf(v, path, ctx));
  return primInput(parent, key, v, label, path, ctx);
}
// 접힌 항목에서도 어느 사진인지 보이게 첫 사진을 작게 둔다
const thumbOf = (x, id, ctx) => { const p = kindOf(x) === 'object' && !ctx.readOnly && picSpec(ctx, id, x)?.get()[0]; return p ? h('span', { class: 'sum-pic' }, siteImg(smallOf(p), '')) : null; };
function arrayField(parent, key, arr, path, ctx, label) {
  // 읽기만 하는 목록, 또는 주인 칸이 든 목록(주인이 아니면 항목을 더하거나 빼지 못한다. 순서는 바꿀 수 있다)
  const frozen = ctx.readOnly || isNotShown(ctx.file, path);
  const ownerItems = !ctx.owner && ownerFieldsOf(ctx.file).some(f => f.startsWith(fieldPath(path) + '[].'));
  const tools = i => frozen ? null : h('span', { class: 'it-tools' },
    h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 위로`, text: '↑', disabled: i === 0, onclick: e => { e.preventDefault(); [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; ctx.dirty(); ctx.render(); } }),
    h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 아래로`, text: '↓', disabled: i === arr.length - 1, onclick: e => { e.preventDefault(); [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; ctx.dirty(); ctx.render(); } }),
    canHide(ctx, `${path}[${i + 1}]`) ? h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 ${arr[i].hidden ? '다시 보이기' : '숨기기'}`, text: arr[i].hidden ? '보이기' : '숨기기', onclick: e => {
      e.preventDefault();
      const x = arr[i], had = Object.hasOwn(x, 'hidden');
      if (!x.hidden) { if (!had) ctx.hid.add(x); x.hidden = true; } else if (ctx.hid.has(x)) delete x.hidden; else x.hidden = false;
      ctx.dirty(); ctx.render();
      [...main.querySelectorAll('.it-tools button')].find(b => b.getAttribute('aria-label') === `${label} ${i + 1}번 ${x.hidden ? '다시 보이기' : '숨기기'}`)?.focus();
    } }) : null,
    ownerItems ? null : h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 빼기`, text: '빼기', onclick: e => { e.preventDefault(); if (confirm(`${itemName(arr[i], i)} 항목을 뺄까요?`)) { arr.splice(i, 1); ctx.dirty(); ctx.render(); } } }));
  const lazy = arr.length > 6;
  const items = arr.map((x, i) => {
    const kx = kindOf(x);
    const id = `${path}[${i + 1}]`;
    if (kx === 'string' || kx === 'null' || kx === 'number') {
      const s = String(x ?? '');
      const onInput = e => { arr[i] = kx === 'number' ? Number(e.target.value) || 0 : e.target.value; ctx.dirty(); };
      return h('div', { class: 'str', 'data-key': id }, s.length > 50 ? h('textarea', { value: s, readonly: frozen, oninput: onInput, rows: Math.min(8, Math.ceil(s.length / 40) + 1), 'aria-label': `${label} ${i + 1}` }) : h('input', { type: 'text', value: s, readonly: frozen, oninput: onInput, 'aria-label': `${label} ${i + 1}` }), tools(i));
    }
    const inner = () => kx === 'object' ? fieldsOf(x, id, ctx) : [valueField(arr, i, x, id, ctx, `${label} ${i + 1}`)];
    const head = h('div', { class: 'it-head' }, h('b', {}, itemName(x, i), x?.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null), tools(i));
    if (!lazy) return h('div', { class: 'it', 'data-key': id }, head, inner());
    const det = h('details', { class: 'it', 'data-key': id, open: ctx.open.has(id) }, h('summary', {}, thumbOf(x, id, ctx), h('b', {}, itemName(x, i), x?.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null)));
    let filled = false;
    const fill = () => { if (filled) return; filled = true; det.append(h('div', { class: 'it-head' }, h('span'), tools(i)), ...inner()); };
    if (ctx.open.has(id)) fill();
    det.addEventListener('toggle', () => { if (det.open) { ctx.open.add(id); fill(); } else ctx.open.delete(id); });
    return det;
  });
  const add = frozen || ownerItems ? null : h('button', { class: 'btn ghost small', type: 'button', text: '+ 항목 더하기', onclick: () => { arr.push(blank(arr.find(x => x !== null) ?? '')); ctx.open.add(`${path}[${arr.length}]`); ctx.dirty(); ctx.render(); } });
  return h('div', { class: 'arr', 'data-key': path }, h('span', { class: 'lab', text: `${label} (${arr.length})` }), items, add);
}

// ---------- 사진 포트폴리오 고르기 ----------
// 사진 현장(content/photos/*.json)마다 싣기(portfolio)·순서(order)·분류(category)를 고른다. 공개 쪽은 order 차례로 놓고, 분류는 처음 나온 차례를 따른다.
// 고르던 것은 이 브라우저에 남긴다(picksKey). 저장은 바뀐 현장만 커밋 하나로 보낸다.
const NO_CAT = '그 밖의 사진';
const pfRows = d => d.photos.filter(p => !p.hidden && p.n > 0);
const pfOrder = (a, b) => (a.order ?? 1e6) - (b.order ?? 1e6) || (a.key < b.key ? -1 : 1);
// 목록 → { groups: [{ name, keys }], off: [key] }
function pfModel(rows) {
  const groups = [], off = [];
  for (const p of [...rows].sort(pfOrder)) {
    if (!p.portfolio) { off.push(p.key); continue; }
    const name = p.category || NO_CAT;
    (groups.find(g => g.name === name) || groups[groups.push({ name, keys: [] }) - 1]).keys.push(p.key);
  }
  return { groups, off };
}
const pfSeq = m => m.groups.flatMap(g => g.keys);
// 모델 → 보낼 것. 순서는 지금 쓰는 번호들을 새 차례에 다시 나눠, 자리를 옮긴 현장만 파일이 바뀌게 한다
function pfChanges(rows, m) {
  const by = new Map(rows.map(p => [p.key, p]));
  const seq = pfSeq(m), out = new Map();
  const put = (k, v) => out.set(k, { ...(out.get(k) || { key: k, sha: by.get(k).sha }), ...v });
  for (const g of m.groups) for (const k of g.keys) { const p = by.get(k); if (!p.portfolio) put(k, { portfolio: true }); if ((p.category || NO_CAT) !== g.name) put(k, { category: g.name }); }
  for (const k of m.off) if (by.get(k).portfolio) put(k, { portfolio: false });
  // 순서 번호는 결과가 고른 차례와 같아지는 것 가운데 파일이 가장 적게 바뀌는 방법으로 매긴다
  const want = JSON.stringify(m.groups.map(g => [g.name, g.keys]));
  const top = Math.max(0, ...rows.map(p => p.order || 0)), num = k => by.get(k).order ?? 9999;
  const spread = list => { let last = 0; return list.map(n => (last = Math.max(last + 1, n))); };
  const asc = list => [...list].sort((a, b) => a - b);
  const fits = o => o.size === seq.length && [...o.values()].every(n => Number.isInteger(n) && n >= 0 && n <= 9999) && new Set(o.values()).size === o.size
    && JSON.stringify(pfModel(seq.map(k => ({ key: k, portfolio: true, category: m.groups.find(g => g.keys.includes(k)).name, order: o.get(k) }))).groups.map(g => [g.name, g.keys])) === want;
  const same0 = new Map(seq.map(k => [k, by.get(k).order]));
  // 분류 안에서만 번호를 다시 나누고, 자리가 앞선 분류보다 앞으로 온 분류는 맨 뒤 번호로 옮긴다
  const inGroup = new Map(); let floor = -1, end = top;
  for (const g of m.groups) {
    let nums = asc(g.keys.map(num));
    if (new Set(nums).size !== nums.length || nums[0] <= floor) nums = g.keys.map(() => ++end);
    floor = nums[0]; g.keys.forEach((k, i) => inGroup.set(k, nums[i]));
  }
  const over = spread(asc(seq.map(num))), all = new Map(seq.map((k, i) => [k, over[i]]));
  const cost = o => seq.filter(k => by.get(k).order !== o.get(k)).length;
  const pick = [same0, inGroup, all, new Map(seq.map((k, i) => [k, i + 1]))].filter(fits).sort((a, b) => cost(a) - cost(b))[0];
  if (pick) for (const k of seq) if (by.get(k).order !== pick.get(k)) put(k, { order: pick.get(k) });
  return [...out.values()];
}
// 고르던 것(base: 고치기 시작할 때의 값)을 지금 목록에 얹는다. 내가 손대지 않은 현장은 지금 저장된 값을 따른다
function pfApply(rows, kept) {
  const now = pfModel(rows), at = new Map();
  kept.m.groups.forEach(g => g.keys.forEach(k => at.set(k, { on: true, cat: g.name })));
  kept.m.off.forEach(k => at.set(k, { on: false }));
  const pos = new Map(pfSeq(kept.m).map((k, i) => [k, i]));
  const m = { groups: kept.m.groups.map(g => ({ name: g.name, keys: [] })), off: [] };
  const put = (name, k) => (m.groups.find(g => g.name === name) || m.groups[m.groups.push({ name, keys: [] }) - 1]).keys.push(k);
  for (const k of [...pfSeq(now), ...now.off]) {
    const p = rows.find(x => x.key === k), b = kept.base[k], mine = at.get(k);
    const on = mine && b && mine.on !== b.on ? mine.on : p.portfolio;
    const cat = mine?.on && b && mine.cat !== b.cat ? mine.cat : p.category || NO_CAT;
    if (on) put(cat, k); else m.off.push(k);
  }
  for (const g of m.groups) g.keys = g.keys.map((k, i) => [k, i]).sort((a, b) => (pos.get(a[0]) ?? 1e6 + a[1]) - (pos.get(b[0]) ?? 1e6 + b[1])).map(x => x[0]);
  m.groups = m.groups.filter(g => g.keys.length);
  return m;
}
const pfBase = rows => Object.fromEntries(rows.map(p => [p.key, { on: p.portfolio, cat: p.category || NO_CAT }]));
const readPicks = () => { if (loggedOut()) return null; try { const x = JSON.parse(localStorage.getItem(picksKey())); return x?.m?.groups && x.base ? x : null; } catch { return null; } };
const writePicks = x => { if (loggedOut()) return false; try { localStorage.setItem(picksKey(), JSON.stringify(x)); return true; } catch { return false; } };
const catCheck = name => { const bad = categoryProblems(name); return bad.length ? '분류 이름: ' + bad.join(' / ') : ''; };
const putPhotoRows = (d, sites) => { for (const x of sites) { const i = d.photos.findIndex(p => p.key === x.key), one = photoRow(x.data, x.sha); if (i >= 0) d.photos[i] = one; else d.photos.push(one); } };

async function viewPhotos(rest) {
  if (rest) return viewPhotoSite(rest);
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  let rows = pfRows(d);
  const start = pfModel(rows);
  let m = clone(start), base = pfBase(rows);
  const errBox = h('div'), listBox = h('div'), keptBox = h('div');
  const saveBtn = h('button', { class: 'btn main', type: 'button', text: isAdmin() ? '저장' : '제안 보내기', disabled: true });
  const state = h('span', { class: 'state', role: 'status' });
  const bar = h('div', { class: 'savebar' }, h('div', { class: 'savebar-in' }, state, saveBtn));
  let panel = null;
  const closePanel = focus => { if (!panel) return; panel.remove(); panel = null; saveBtn.hidden = false; if (focus) saveBtn.focus(); };
  const touch = text => {
    closePanel();
    const n = pfChanges(rows, m).length;
    saveBtn.disabled = !n;
    if (!n) { clearPicks(); S.dirty = false; } else S.dirty = !writePicks({ m, base });
    state.textContent = [text, n ? `바뀐 현장 ${n}곳. ${S.dirty ? '이 브라우저에 보관하지 못했습니다. 떠나기 전에 저장해 주세요.' : '고르던 것은 이 브라우저에 남겨 둡니다.'}` : '저장된 것과 같습니다.'].filter(Boolean).join(' ');
  };
  const redraw = (text, focus) => {
    const y = window.scrollY;
    touch(text); draw(); window.scrollTo(0, y);
    const el = focus && listBox.querySelector(focus);
    if (el) { el.focus({ preventScroll: true }); el.closest('li, section')?.scrollIntoView({ block: 'nearest' }); }
  };
  const row0 = k => rows.find(p => p.key === k);
  const nameOf = k => row0(k).title || k;
  const groupOf = k => m.groups.find(g => g.keys.includes(k));
  const take = k => { for (const g of m.groups) g.keys = g.keys.filter(x => x !== k); m.off = m.off.filter(x => x !== k); };
  const putIn = (k, name) => (m.groups.find(g => g.name === name) || m.groups[m.groups.push({ name, keys: [] }) - 1]).keys.push(k);
  const tidy = () => { m.groups = m.groups.filter(g => g.keys.length); };
  const id = k => `[data-pf="${k}"]`;
  const moveTo = (g, i, j, act) => { const [k] = g.keys.splice(i, 1); g.keys.splice(j, 0, k); redraw(`${nameOf(k)}: ${g.name}의 ${j + 1}번째로 옮겼습니다.`, `${id(k)} [data-act="${act}"]:not(:disabled), ${id(k)} button:not(:disabled)`); };
  const pic = k => { const p = row0(k); return h('div', { class: 'pic-img' }, siteImg(`photos/${k}/${p.first}-480.webp`, nameOf(k))); };
  const siteLink = k => h('a', { class: 'tap-link small', href: '#photos/' + k, 'aria-label': `${nameOf(k)} 사진과 제목 고치기`, text: row0(k).n > 1 ? `사진 ${row0(k).n}장 고치기` : '사진·제목 고치기' });
  const catSelect = (k, cur) => {
    const box = h('div', { class: 'pf-cat' });
    const sel = h('select', { value: cur, 'aria-label': `${nameOf(k)} 분류`, onchange: e => {
      if (e.target.value !== ' new') { const to = e.target.value; take(k); putIn(k, to); tidy(); redraw(`${nameOf(k)}: 분류를 ${to}(으)로 바꿨습니다.`, `${id(k)} select`); return; }
      const inp = h('input', { type: 'text', 'aria-label': '새 분류 이름', placeholder: '새 분류 이름', maxlength: '30' }), err = h('p', { class: 'ferr', role: 'alert' });
      const done = () => { const v = inp.value.trim(), bad = v ? catCheck(v) : '분류 이름을 적어 주세요.'; if (bad) { err.textContent = bad; inp.focus(); return; } take(k); putIn(k, v); tidy(); redraw(`${nameOf(k)}: 새 분류 ${v}(으)로 옮겼습니다.`, `${id(k)} select`); };
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); done(); } });
      box.replaceChildren(inp, err, row(h('button', { class: 'btn small', type: 'button', text: '이 이름으로', onclick: done }), h('button', { class: 'btn small ghost', type: 'button', text: '그만두기', onclick: () => redraw('', `${id(k)} select`) })));
      inp.focus();
    } }, m.groups.map(g => h('option', { value: g.name, text: g.name })), h('option', { value: ' new', text: '새 분류 만들기…' }));
    sel.value = cur;
    box.append(sel);
    return box;
  };
  const cardOn = (g, k, i) => h('li', { class: 'pic', 'data-pf': k },
    pic(k),
    h('p', { class: 'pic-n' }, `${i + 1}. ${nameOf(k)}`, row0(k).portfolio ? null : h('span', { class: 'tag lamp', text: '새로 싣기' })),
    h('div', { class: 'it-tools' },
      h('button', { type: 'button', 'data-act': 'up', 'aria-label': `${nameOf(k)} 앞으로`, text: '←', disabled: i === 0, onclick: () => moveTo(g, i, i - 1, 'up') }),
      h('button', { type: 'button', 'data-act': 'down', 'aria-label': `${nameOf(k)} 뒤로`, text: '→', disabled: i === g.keys.length - 1, onclick: () => moveTo(g, i, i + 1, 'down') }),
      h('button', { type: 'button', 'data-act': 'off', 'aria-label': `${nameOf(k)} 포트폴리오에서 빼기`, text: '빼기', onclick: () => { const next = g.keys[i + 1] || g.keys[i - 1]; take(k); m.off.unshift(k); tidy(); redraw(`${nameOf(k)}: 포트폴리오에서 뺐습니다. 사진 파일과 소식 글은 그대로입니다.`, next ? `${id(next)} [data-act="off"]` : `${id(k)} button`); } })),
    h('details', { class: 'pf-more' }, h('summary', { 'aria-label': `${nameOf(k)} 자리와 분류`, text: '자리·분류' }),
      h('label', {}, '몇 번째', h('select', { 'aria-label': `${nameOf(k)} 몇 번째`, value: String(i), onchange: e => moveTo(g, i, Number(e.target.value), 'up') }, g.keys.map((_, j) => h('option', { value: String(j), text: `${j + 1}번째`, selected: j === i })))),
      h('div', {}, h('span', { class: 'lab', text: '분류' }), catSelect(k, g.name)), siteLink(k)));
  const cardOff = k => h('li', { class: 'pic', 'data-pf': k }, pic(k), h('p', { class: 'pic-n' }, nameOf(k), row0(k).portfolio ? h('span', { class: 'tag hid', text: '빼는 중' }) : null),
    h('div', { class: 'it-tools' }, h('button', { type: 'button', 'data-act': 'on', 'aria-label': `${nameOf(k)} 포트폴리오에 싣기`, text: '싣기', onclick: () => { const to = row0(k).category || m.groups.at(-1)?.name || NO_CAT; take(k); putIn(k, to); redraw(`${nameOf(k)}: ${to} 맨 뒤에 실었습니다.`, `${id(k)} [data-act="off"]`); } })), siteLink(k));
  const moveGroup = (i, j) => { const [g] = m.groups.splice(i, 1); m.groups.splice(j, 0, g); redraw(`${g.name} 분류를 ${j + 1}번째로 옮겼습니다.`, `[data-group="${j}"] button:not(:disabled)`); };
  function draw() {
    const total = pfSeq(m).length;
    listBox.replaceChildren(
      h('p', { class: 'count', text: `싣는 현장 ${total}곳 · 싣지 않는 현장 ${m.off.length}곳` }),
      ...m.groups.map((g, i) => h('section', { class: 'pf-group', 'data-group': String(i), 'aria-label': g.name },
        h('div', { class: 'it-head' }, h('h2', { text: `${g.name} (${g.keys.length})` }), h('span', { class: 'it-tools' },
          h('button', { type: 'button', 'aria-label': `${g.name} 분류 위로`, text: '↑', disabled: i === 0, onclick: () => moveGroup(i, i - 1) }),
          h('button', { type: 'button', 'aria-label': `${g.name} 분류 아래로`, text: '↓', disabled: i === m.groups.length - 1, onclick: () => moveGroup(i, i + 1) }))),
        h('ol', { class: 'pics' }, g.keys.map((k, n) => cardOn(g, k, n))))),
      h('section', { class: 'pf-group pf-off', 'aria-label': '싣지 않는 사진' }, h('h2', { text: `싣지 않는 사진 (${m.off.length})` }), h('p', { class: 'small muted', text: '포트폴리오에는 나오지 않습니다. 이 사진을 쓰는 소식 글에는 그대로 나옵니다.' }), m.off.length ? h('ul', { class: 'pics' }, m.off.map(cardOff)) : h('p', { class: 'small muted', text: '없습니다.' })));
  }
  const words = list => list.map(c => {
    const p = row0(c.key), out = [];
    if ('portfolio' in c) out.push(c.portfolio ? '싣기' : '빼기');
    if ('category' in c) out.push(`분류 ${p.category || NO_CAT} → ${c.category}`);
    return out.length ? h('li', {}, siteImg(`photos/${c.key}/${p.first}-480.webp`, ''), h('span', { text: `${nameOf(c.key)}: ${out.join(', ')}` })) : null;
  }).filter(Boolean);
  const review = () => {
    if (S.busy || panel) return;
    const list = pfChanges(rows, m);
    if (!list.length) return;
    const lines = words(list), moved = list.filter(c => 'order' in c).length;
    const head = h('h2', { tabindex: '-1', text: '바뀌는 곳' });
    panel = h('div', { class: 'review', role: 'region', 'aria-label': '바뀌는 곳', onkeydown: e => { if (e.key === 'Escape') { e.preventDefault(); closePanel(true); } } },
      h('div', { class: 'review-scroll', tabindex: '0', role: 'group', 'aria-label': '바뀌는 곳 내용' }, head, lines.length ? h('ul', { class: 'pf-lines' }, lines) : null, moved ? h('p', { class: 'small', text: `순서를 바꿉니다(순서 번호가 바뀌는 현장 ${moved}곳).` }) : null),
      h('div', { class: 'review-acts' }, h('button', { class: 'btn review-go', type: 'button', text: isAdmin() ? '이대로 반영' : '이대로 제안', onclick: () => { closePanel(); save(); } }), h('button', { class: 'btn ghost review-back', type: 'button', text: '더 고치기', onclick: () => closePanel(true) })));
    saveBtn.hidden = true; bar.prepend(panel); head.focus({ preventScroll: true });
  };
  const setBusy = on => { S.busy = on ? 1 : 0; S.busyAction = on ? 'save' : ''; saveBtn.disabled = on; listBox.inert = on; };
  // 그사이 다른 사람이 바꿨으면 최신 목록 위에 내 고침을 얹고, 다시 확인한 뒤 저장하게 한다
  const refit = async () => {
    try {
      const d2 = await load(true, { quiet: true });
      if (S.view !== here || !d2) return;
      const kept = { m, base }; rows = pfRows(d2); m = pfApply(rows, kept); base = pfBase(rows);
      errBox.replaceChildren(h('p', { class: 'note', role: 'status', text: '최신 목록 위에 내가 고친 것을 다시 얹었습니다. 확인한 뒤 저장을 눌러 주세요.' }));
      redraw('');
    } catch (e) { if (S.view === here) errBox.replaceChildren(errorBox(e, refit)); }
  };
  async function save() {
    if (S.busy) return;
    errBox.replaceChildren(); setBusy(true); state.textContent = '저장하는 중입니다…';
    try {
      const res = await api('POST', 'photos', { items: pfChanges(rows, m) });
      clearPicks();
      if (res.mode !== 'proposed') putPhotoRows(d, res.sites); 
      if (S.view !== here) { toast(res.mode === 'proposed' ? '사진 포트폴리오를 제안으로 보냈습니다.' : '사진 포트폴리오를 저장했습니다.'); S.busy = 0; return; }
      idle(); S.flash = savedNotice(res); reroute();
    } catch (e) {
      if (S.view !== here) { toast(`저장하지 못했습니다: ${e.message} 고르던 것은 이 브라우저에 남아 있습니다.`); S.busy = 0; return; }
      setBusy(false); touch('저장하지 못했습니다.');
      errBox.replaceChildren(errorBox(e, save, e.extra?.photos_conflict ? row(h('button', { class: 'btn small main', type: 'button', text: '최신 목록에 내 고침 다시 얹기', onclick: refit })) : null));
      errBox.scrollIntoView({ block: 'center' });
    }
  }
  saveBtn.addEventListener('click', review);
  const kept = readPicks();
  if (kept) {
    const next = pfApply(rows, kept), n = pfChanges(rows, next).length;
    if (!n) clearPicks();
    else keptBox.append(h('div', { class: 'note draft', role: 'status' }, h('p', { class: 'draft-head', text: `고르다 저장하지 않은 것이 있습니다(현장 ${n}곳).` }), row(
      h('button', { class: 'btn small main', type: 'button', text: '이어서 하기', onclick: () => { m = next; keptBox.replaceChildren(); redraw('고르던 것을 되살렸습니다.'); saveBtn.focus({ preventScroll: true }); } }),
      h('button', { class: 'btn small ghost', type: 'button', text: '버리기', onclick: () => { clearPicks(); keptBox.replaceChildren(); touch('고르던 것을 버렸습니다.'); saveBtn.focus({ preventScroll: true }); } }))));
  }
  draw();
  show(
    h('div', { class: 'head' }, h('h1', { text: '사진 포트폴리오 고르기' }), h('a', { class: 'btn', href: '#photos/new', text: '사진 올려 새 현장 만들기' })),
    h('p', { class: 'muted', text: '포트폴리오의 사진 쪽에 실을 사진과 순서, 분류를 고릅니다. 여기 놓은 차례가 사이트의 차례입니다. 빼도 사진 파일은 지우지 않습니다.' }),
    d.photos.some(p => p.hidden) ? h('p', { class: 'small muted', text: `숨긴 현장 ${d.photos.filter(p => p.hidden).length}곳은 이 목록에 없습니다.` }) : null,
    keptBox, errBox, listBox, bar);
}

// 현장 하나: 제목·분류·싣기와 사진(순서·캡션·더하기·빼기). new면 새 현장
async function viewPhotoSite(key) {
  const here = S.view, fresh = key === 'new';
  const d = await load();
  if (S.view !== here || !d) return;
  const f = fresh ? null : await api('GET', 'file?path=' + encodeURIComponent(`content/photos/${key}.json`));
  if (S.view !== here) return;
  S.form = {}; S.uploaders = []; S.uploading = false;
  const cats = pfModel(pfRows(d)).groups.map(g => g.name);
  let was = fresh ? { title: '', date: '', category: cats[0] || '', portfolio: true } : { title: f.data.title || '', category: f.data.category || '', portfolio: f.data.portfolio !== false };
  const v = { ...was };
  // 새 현장의 이름은 화면을 연 동안 하나로 둔다. 답을 잃은 저장을 다시 눌러도 현장이 둘 생기지 않는다
  const siteKey = fresh ? `pf-${today().replaceAll('-', '')}-${crypto.randomUUID().slice(0, 8)}` : key;
  const panel = photoPanel({ r: { photos: fresh ? undefined : key }, d, markDirty, site: f && { ...f, key }, key: 'photos/' + siteKey, only: true });
  const errBox = h('div'), saveBtn = h('button', { class: 'btn main', type: 'button', text: isAdmin() ? '저장' : '제안 보내기' }), state = h('span', { class: 'state', role: 'status' });
  const newCat = h('input', { type: 'text', maxlength: '30', placeholder: '새 분류 이름', 'aria-label': '새 분류 이름', hidden: true, oninput: e => { v.category = e.target.value; markDirty(); } });
  const form = h('div', { class: 'form' },
    field('제목', h('input', { type: 'text', value: v.title, maxlength: '120', oninput: e => { v.title = e.target.value; markDirty(); } }), '관리자 화면에서 찾을 때 쓰는 이름입니다. 사진 쪽에는 나오지 않습니다', 'title'),
    fresh ? field('찍은 날', h('input', { type: 'text', inputmode: 'numeric', placeholder: '2026-12-21', value: '', oninput: e => { v.date = e.target.value.trim(); markDirty(); } }), '2026-12-21 또는 2026-12. 모르면 비워 둡니다', 'date') : null,
    field('분류', h('div', {}, h('select', { 'aria-label': '분류', value: v.category, onchange: e => { const add = e.target.value === ' new'; newCat.hidden = !add; v.category = add ? newCat.value : e.target.value; if (add) newCat.focus(); markDirty(); } }, [...new Set([v.category, ...cats])].filter(Boolean).map(c => h('option', { value: c, text: c })), h('option', { value: ' new', text: '새 분류 만들기…' })), newCat), null, 'category'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.portfolio, onchange: e => { v.portfolio = e.target.checked; markDirty(); } }), '사진 포트폴리오에 싣기'),
    fresh ? null : h('p', { class: 'small muted', text: '여기서 사진을 빼면 이 현장을 쓰는 소식 글에서도 빠집니다.' }),
    panel.el);
  const item = () => {
    const site = panel.plan(null, siteKey).site, out = { key: siteKey, sha: site ? site.sha : fresh ? null : f.sha };
    for (const k of ['title', 'category']) if (fresh || v[k].trim() !== was[k]) out[k] = v[k].trim();
    if (fresh || v.portfolio !== was.portfolio) out.portfolio = v.portfolio;
    if (fresh) { if (v.date) out.date = v.date; out.order = Math.min(9999, Math.max(0, ...d.photos.map(p => p.order || 0)) + 1); }
    if (site) out.images = site.images;
    return out;
  };
  const save = async () => {
    if (S.busy) return;
    errBox.replaceChildren();
    const it = item(), cat = 'category' in it ? catCheck(it.category) : '';
    const bad = [!v.title.trim() ? '제목을 적어 주세요' : '', fresh && !it.category ? '분류를 고르거나 적어 주세요' : cat, fresh && v.date && !/^\d{4}-\d{2}(-\d{2})?$/.test(v.date) ? '찍은 날은 2026-12-21 또는 2026-12 꼴로 적어 주세요' : '', fresh && !it.images ? '사진을 한 장 이상 골라 주세요' : '', panel.blocker(null) || '', ...panel.captionProblems()].filter(Boolean);
    const tell = (...els) => { errBox.replaceChildren(...els.filter(Boolean)); errBox.scrollIntoView({ block: 'center' }); };
    if (bad.length) { tell(problemsBox('고칠 곳이 있어 저장하지 않았습니다.', bad)); return; }
    if (Object.keys(it).length === 2) { state.textContent = '바뀐 것이 없습니다.'; return; }
    S.busy = 1; S.busyAction = 'save'; saveBtn.disabled = true; form.inert = true; state.textContent = '저장하는 중입니다…';
    try {
      const res = await api('POST', 'photos', { items: [it] });
      if (res.mode !== 'proposed') putPhotoRows(d, res.sites);
      if (S.view !== here) { toast('사진 현장을 저장했습니다.'); S.busy = 0; return; }
      panel.remember('photos/' + siteKey, null, res.sites[0]);
      idle(); S.flash = savedNotice(res);
      if (fresh && res.mode !== 'proposed') go('photos/' + siteKey); else if (fresh) go('photos'); else reroute();
    } catch (e) {
      if (S.view !== here) { toast(`저장하지 못했습니다: ${e.message}`); S.busy = 0; return; }
      S.busy = 0; saveBtn.disabled = false; form.inert = false; state.textContent = '저장하지 못했습니다. 고친 것은 이 화면에 그대로 있습니다.';
      if (e.extra?.photos_conflict) {
        const again = async () => {
          try {
            const now = await api('GET', 'file?path=' + encodeURIComponent(`content/photos/${siteKey}.json`));
            if (fresh) { idle(); S.data.stale = true; toast('이미 저장되어 있어 저장된 현장을 엽니다.'); go('photos/' + siteKey); return; }
            const edited = panel.changed();
            f.sha = now.sha; was = { title: now.data.title || '', category: now.data.category || '', portfolio: now.data.portfolio !== false };
            if (edited) await panel.reloadSite();
            errBox.replaceChildren(h('p', { class: 'note', role: 'status', text: '최신 내용을 불러왔습니다. 화면의 값이 맞는지 본 뒤 저장을 다시 눌러 주세요.' }));
          } catch (e2) { tell(errorBox(e2, again)); }
        };
        tell(errorBox(e, null, row(h('button', { class: 'btn small main', type: 'button', text: '최신 내용 위에 다시 얹기', onclick: again }))));
      } else tell(errorBox(e, save));
    }
  };
  saveBtn.addEventListener('click', save);
  show(back('photos', '사진 포트폴리오'), h('div', { class: 'head' }, h('h1', { text: fresh ? '새 사진 현장' : '사진 현장 고치기' })),
    errBox, form, h('div', { class: 'savebar' }, h('div', { class: 'savebar-in' }, state, saveBtn)));
}

// ---------- 시안: 고친 내용 한 파일로 내려받기 ----------
// 시안에서 고친 글과 올린 사진을 파일 하나에 담는다. tools/apply-export.mjs가 이 파일을 읽어 원본에 넣는다.
// base: 처음 고칠 때의 글. 원본이 그 뒤에 바뀐 칸을 덮어쓰지 않으려고 함께 담는다
async function exportDemo(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    if (!demoBase) await api('GET', 'me').then(() => api('GET', 'data'));
    const o = overlay(), changes = [];
    const add = async (path, data) => {
      const b = await getBase(path), base = b ? b.data : demoOriginal(path);
      if (base && same(base, data) && (!b?.from || b.from === path)) return;
      changes.push({ path, ...(b?.from && b.from !== path ? { from: b.from } : {}), base, data, ...(b ? {} : { base_unknown: true }) });
    };
    for (const [path, r] of Object.entries(o.records || {})) await add(path, r);
    for (const path of o.purged || []) { const b = await getBase(path); if (b?.data) changes.push({ path: b.from || path, base: b.data, data: null }); }
    for (const [n, f] of Object.entries(o.files || {})) await add(`content/${n}.json`, f);
    for (const [k, s] of Object.entries(o.sites || {})) await add(`content/photos/${k}.json`, s);
    if (!changes.length) { toast('내려받을 고친 내용이 없습니다. 고친 뒤 저장을 누르면 이 파일에 담깁니다.'); return; }
    const text = JSON.stringify(changes.map(c => c.data)), images = {}, lost = [];
    const used = p => { const m = /^photos\/([a-z0-9-]+)\/(\d+)/.exec(p); return m ? !!o.sites?.[m[1]]?.images.some(x => String(x.id) === m[2]) : text.includes(p.replace(/(?:-(?:480|960))?\.webp$/, '')) || text.includes(p); };
    for (const path of Object.keys(o.images || {})) {
      if (!used(path.slice(7))) continue;
      const blob = await getFile(path);
      if (blob) images[path] = await b64Of(blob); else lost.push(path);
    }
    const file = { format: 'chajonggwan-admin-export-1', made: new Date().toISOString(), changes, images };
    download(`chajonggwan-edits-${today()}.json`, JSON.stringify(file));
    const n = new Set(Object.keys(images).map(p => p.replace(/(?:-(?:480|960|1440|m))?\.(?:webp|jpg)$/, ''))).size;
    toast(`고친 파일 ${changes.length}개(새 글·삭제한 글 포함)와 사진 ${n}장을 내려받았습니다.${lost.length ? ' 사진 일부는 이 브라우저에 남아 있지 않아 빠졌습니다. 그 사진은 다시 올려 주세요.' : ''}${mustAsk() ? ' 지금 화면에서 저장하지 않은 내용은 들어 있지 않습니다.' : ''}`);
  } catch (e) { toast('내려받지 못했습니다: ' + (e.message || '다시 해 주세요.')); }
  finally { btn.disabled = false; }
}

// ---------- SNS 제안 ----------
const hasPage = (r, b) => !!(b?.body?.length || r.video || r.photos || r.links?.length || (['기사', '언론보도', '사진'].includes(r.kind) && (r.url || r.lead)));
const siteBase = () => DEMO ? new URL('../', location.href).href.replace(/\/$/, '') : String(S.me.site || location.origin).replace(/\/$/, '');
async function viewSns(id) {
  const here = S.view;
  const d = await load();
  if (S.view !== here || !d) return;
  if (id) return snsRecord(d, id, here);
  const list = h('ul', { class: 'list' });
  const draw = () => {
    const q = S.snsQ.trim().toLowerCase();
    const hits = d.records.filter(({ data: r }) => !q || [r.title, r.org, r.id].some(x => String(x || '').toLowerCase().includes(q))).slice(0, 30);
    list.replaceChildren(...hits.map(({ data: r }) => h('li', {}, h('a', { class: 'item', href: '#sns/' + r.id }, h('span', { class: 'm', text: `${dot(r.date)} · ${r.org || ''}` }), h('span', { class: 't' }, r.title, r.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null)))));
  };
  const ex = DEMO ? demoBase?.sns_example : null;
  show(
    h('div', { class: 'head' }, h('h1', { text: 'SNS 제안' })),
    h('p', {}, '기록을 고르면 채널마다 쓸 글과 해시태그, 사진, 주의할 점을 제안합니다. 복사해서 직접 올립니다. 자동으로 올리지는 않습니다.'),
    S.me.limits ? h('p', { class: 'muted small', text: `AI 제안은 사람마다 하루 ${S.me.limits.sns_per_day}번까지 받습니다(한국 시간 0시에 다시 셉니다).` }) : null,
    DEMO && ex ? h('p', { class: 'note' }, '시안에는 예시가 한 건 있습니다: ', h('a', { href: '#sns/' + ex.id, text: ex.title })) : null,
    h('input', { type: 'search', placeholder: '기록 제목, 단체, id로 찾기', 'aria-label': '소식 찾기', value: S.snsQ, oninput: e => { S.snsQ = e.target.value; draw(); } }),
    list);
  draw();
}
async function snsRecord(d, id, here = S.view) {
  const row0 = d.records.find(x => x.data.id === id);
  if (!row0) { show(back('sns', 'SNS 제안'), problemsBox('기록을 찾지 못했습니다: ' + id)); return; }
  const f = await api('GET', 'file?path=' + encodeURIComponent(row0.path));
  if (S.view !== here) return;
  const r = f.data;
  const b = r.post?.body?.length ? r.post : f.old_body || null;
  const link = hasPage(r, b) ? `${siteBase()}/news/${r.id}/` : safeUrl(r.url);
  const plain = [r.title, b?.body?.[0] || r.lead || '', link].filter(Boolean).join('\n\n');
  const out = h('div', { 'aria-live': 'polite' });
  const ask = h('button', { class: 'btn main', type: 'button', text: 'AI 제안 받기' });
  const noKey = !DEMO && !S.me.features?.ai;
  if (noKey) ask.disabled = true;
  let seq = 0;
  const run = async () => {
    const mySeq = ++seq;
    ask.disabled = true;
    out.replaceChildren(h('p', { class: 'muted', text: 'AI가 기록을 읽고 제안을 쓰는 중입니다. 1분쯤 걸리기도 합니다…' }));
    try {
      const res = await api('POST', 'sns', { id });
      if (S.view !== here || mySeq !== seq) return;
      out.replaceChildren(...snsResult(res));
    }
    catch (e) {
      if (S.view !== here || mySeq !== seq) return;
      out.replaceChildren(errorBox(e, run));
      if (e.extra?.demo_only) out.append(h('p', {}, h('a', { class: 'tap-link', href: '#sns/' + e.extra.demo_only, text: '예시 기록 보기 →' })));
    }
    finally { if (S.view === here && mySeq === seq) ask.disabled = noKey; }
  };
  ask.addEventListener('click', run);
  show(
    back('sns', 'SNS 제안'),
    h('div', { class: 'head' }, h('h1', { text: r.title })),
    h('p', { class: 'muted small', text: `${dot(r.date)} · ${r.kind} · ${r.org || ''}${r.hidden ? ' · 숨김(사이트에 안 보임)' : ''}` }),
    r.cover ? siteImg(`${r.cover}-480.webp`, '게시글 표지') : null,
    h('div', { class: 'ch' }, h('div', { class: 'ch-head' }, h('h3', { text: '기본 글(AI 없이)' }), h('button', { class: 'btn small ghost', type: 'button', text: '복사', onclick: () => copy(plain) })),
      h('div', { class: 'post', text: plain }), h('p', { class: 'muted small', text: '제목, 본문 첫 문단, 주소를 이어 붙였습니다. 채널에 맞게 다듬어 올리세요.' })),
    row(ask, noKey ? h('span', { class: 'muted small', text: 'Claude API 키(ANTHROPIC_API_KEY)를 넣으면 켜집니다.' }) : null),
    S.me.limits ? h('p', { class: 'muted small', text: `AI 제안은 사람마다 하루 ${S.me.limits.sns_per_day}번까지 받습니다(한국 시간 0시에 다시 셉니다).` }) : null,
    out);
}
function snsResult(res) {
  const kids = [];
  if (res.demo_label) kids.push(h('p', { class: 'note sample' }, h('b', { text: res.demo_label }), ' 아래는 시안에서 보여 드리는 예시입니다.'));
  if (res.summary) kids.push(h('p', { text: res.summary }));
  const photos = Object.fromEntries((res.photos || []).map(p => [p.n, p]));
  for (const c of res.channels || []) {
    const tags = (c.hashtags || []).map(t => '#' + String(t).replace(/^#/, '')).join(' ');
    const full = [c.text, tags].filter(Boolean).join('\n\n');
    kids.push(h('div', { class: 'ch' },
      h('div', { class: 'ch-head' }, h('h3', {}, CHANNELS[c.channel] || c.channel, h('span', { class: 'tag' + (c.fit === '추천' ? ' lamp' : ''), text: c.fit })), h('button', { class: 'btn small ghost', type: 'button', text: '글 복사', onclick: () => copy(full, `${CHANNELS[c.channel] || c.channel} 글을 복사했습니다`) })),
      c.why ? h('p', { class: 'small muted', text: c.why }) : null,
      h('div', { class: 'post', text: full }),
      c.length ? h('p', { class: 'small muted', text: `${c.length}자 / ${c.limit}자` }) : null,
      c.photo ? h('p', { class: 'small' }, h('b', { text: '사진 ' }), c.photo) : null,
      c.link ? h('p', { class: 'small ch-link' }, h('b', { text: '주소 ' }), safeUrl(c.link) ? h('a', { class: 'tap-link', href: c.link, target: '_blank', rel: 'noopener', text: c.link }) : c.link) : null,
      c.cautions?.length ? h('div', {}, h('b', { class: 'small', text: '주의할 점' }), h('ul', {}, c.cautions.map(x => h('li', { text: x })))) : null));
  }
  if (Object.keys(photos).length) kids.push(h('p', { class: 'small muted' }, '사진 번호: ', Object.values(photos).map(p => `${p.n}. ${p.label}`).join(' · ')));
  if (res.model) kids.push(h('p', { class: 'small muted', text: `만든 모델: ${res.model}. 사실이 맞는지 확인한 뒤 올려 주세요.` }));
  if (typeof res.left === 'number') kids.push(h('p', { class: 'small muted', text: `오늘 남은 AI 제안: ${res.left}번` }));
  return kids;
}

// ---------- 편집 제안 ----------
// 상태: open(기다림), returned(돌려받음: 관리자가 한 줄 메모와 함께 돌려보냄. 편집자는 돌려받은 제안만 이어서 고친다.
// 고쳐 보내면 fixed_at이 붙어 관리자 화면에 "고쳐 보냄"으로 보인다). 기다리는 제안을 고치려면 거두고 새로 보낸다(N1)
async function viewProposals() {
  const here = S.view;
  const MAX_BACKFILL_PAGES = 5;
  const list = h('ul', { class: 'list' }), count = h('p', { class: 'count', role: 'status' }), notice = h('p', { class: 'note', role: 'status', hidden: true }), msg = h('div');
  const more = h('button', { class: 'btn ghost more', type: 'button', text: '더 보기', hidden: true });
  const shown = new Map();
  let cursor = null, topBranch = null;
  const makeRow = p => {
    const countLabel = p.compare_unavailable
      ? '비교 정보를 받지 못했습니다'
      : p.file_count != null ? `파일 ${p.file_count}개`
        : p.files?.length ? `파일 ${p.files.length}개`
          : p.ahead ? `커밋 ${p.ahead}건` : '';
    return h('li', { 'data-branch': p.branch }, h('a', { class: 'item', href: '#proposal/' + p.branch },
      h('span', { class: 'm', text: [p.at ? dot(p.at.slice(0, 10)) : '', p.by?.name || p.by?.email || '', countLabel].filter(Boolean).join(' · ') }),
      h('span', { class: 't' }, p.title || p.branch, p.state === 'returned' ? h('span', { class: 'tag hid', text: '돌려받음' }) : null, p.state === 'returned' && p.fixed_at ? h('span', { class: 'tag lamp', text: '고쳐 보냄' }) : null),
      p.state === 'returned' && p.memo ? h('span', { class: 'm', text: '돌려보낸 까닭: ' + p.memo }) : null));
  };
  const insertSorted = p => {
    if (!p?.branch || shown.has(p.branch)) return false;
    const li = makeRow(p);
    let beforeEl = null;
    for (const child of list.children) {
      if ((child.dataset.branch || '') < p.branch) { beforeEl = child; break; }
    }
    list.insertBefore(li, beforeEl);
    shown.set(p.branch, li);
    if (!topBranch || p.branch > topBranch) topBranch = p.branch;
    return true;
  };
  const syncTop = () => {
    topBranch = null;
    for (const br of shown.keys()) if (!topBranch || br > topBranch) topBranch = br;
  };
  const resetFromFirst = (firstRes, noticeText) => {
    shown.clear();
    list.replaceChildren();
    cursor = null; topBranch = null;
    for (const p of firstRes.proposals || []) insertSorted(p);
    cursor = firstRes.next_cursor || (firstRes.proposals?.at(-1)?.branch ?? null);
    syncTop();
    notice.textContent = noticeText;
    notice.hidden = !noticeText;
    count.textContent = isAdmin() ? `기다리는 제안 ${firstRes.total ?? shown.size}건` : `내가 보낸 제안 ${firstRes.total ?? shown.size}건`;
    if (!shown.size) msg.replaceChildren(h('p', { text: isAdmin() ? '지금 기다리는 제안이 없습니다.' : '보낸 제안이 없습니다.' }));
    more.hidden = !firstRes.more;
  };
  const next = async () => {
    more.disabled = true; msg.replaceChildren();
    try {
      const route = cursor
        ? `proposals?before=${encodeURIComponent(cursor)}${topBranch ? `&top=${encodeURIComponent(topBranch)}` : ''}`
        : 'proposals';
      const res = await api('GET', route);
      if (S.view !== here) return;
      // 후속 9 참고 3: 그사이 새 제안이 30개를 넘어 added가 잘린 경우 처음부터 다시 받아 빠짐을 막는다
      if (cursor && res.added_more) {
        const fresh = await api('GET', 'proposals');
        if (S.view !== here) return;
        resetFromFirst(fresh, '새 제안이 많아 처음부터 다시 불러왔습니다.');
        return;
      }
      let changed = false;
      if (cursor && Array.isArray(res.live_above)) {
        const liveSet = new Set(res.live_above);
        for (const [br, li] of [...shown.entries()]) {
          if (br >= cursor && !liveSet.has(br)) { li.remove(); shown.delete(br); changed = true; }
        }
        for (const p of res.added || []) if (insertSorted(p)) changed = true;
        // 후속 9 참고 3(C6): 이미 본 범위 가운데 첫 쪽 밖에 새 이름이 낀 경우 아는 커서까지 이어 받아 빈 곳을 채운다(상한 넘으면 처음부터 다시 받음)
        let missing = res.live_above.filter(br => !shown.has(br));
        if (missing.length) {
          let scanCur = null, steps = 0, firstBackfill = null;
          while (missing.length && steps < MAX_BACKFILL_PAGES) {
            const r2 = await api('GET', scanCur ? `proposals?before=${encodeURIComponent(scanCur)}` : 'proposals');
            if (S.view !== here) return;
            if (!firstBackfill) firstBackfill = r2;
            steps++;
            for (const p of r2.proposals || []) {
              if (p.branch >= cursor && insertSorted(p)) changed = true;
            }
            missing = res.live_above.filter(br => !shown.has(br));
            scanCur = r2.next_cursor || r2.proposals?.at(-1)?.branch || null;
            if (!r2.more || !scanCur || scanCur < cursor) break;
          }
          if (missing.length && firstBackfill) {
            resetFromFirst(firstBackfill, '새 제안이 많아 처음부터 다시 불러왔습니다.');
            return;
          }
        }
        syncTop();
      }
      for (const p of res.proposals || []) insertSorted(p);
      cursor = res.next_cursor || (res.proposals?.at(-1)?.branch ?? cursor);
      if (changed) {
        notice.textContent = '그사이 바뀐 제안이 있어 목록을 맞췄습니다.';
        notice.hidden = false;
      } else {
        notice.hidden = true;
        notice.textContent = '';
      }
      count.textContent = isAdmin() ? `기다리는 제안 ${res.total ?? shown.size}건` : `내가 보낸 제안 ${res.total ?? shown.size}건`;
      if (!shown.size) msg.replaceChildren(h('p', { text: isAdmin() ? '지금 기다리는 제안이 없습니다.' : '보낸 제안이 없습니다.' }));
      more.hidden = !res.more;
    } catch (e) { if (S.view === here) msg.replaceChildren(errorBox(e, next)); }
    finally { if (S.view === here) more.disabled = false; }
  };
  more.addEventListener('click', next);
  show(
    h('div', { class: 'head' }, h('h1', { text: '편집 제안' })),
    h('p', { class: 'muted', text: isAdmin() ? '편집자가 보낸 제안입니다. 바뀐 곳을 보고 승인하거나 까닭을 적어 돌려보냅니다. 거절해 지워도 됩니다.' : '내가 보낸 제안입니다. 관리자가 승인하면 사이트에 실립니다. 돌려받은 제안은 까닭을 보고 이어서 고쳐 보냅니다. 기다리는 제안을 고치려면 거둔 뒤 새로 보냅니다.' }),
    DEMO ? h('p', { class: 'note', text: '시안에서는 제안이 쌓이지 않습니다. 정식 운영에서는 편집자가 저장한 내용이 여기에 모입니다.' }) : null,
    DEMO ? h('p', { class: 'note', text: '운영에서는 관리자가 한 줄 메모와 함께 제안을 돌려보냅니다. 편집자는 그 메모를 보고 이어서 고쳐 보냅니다.' }) : null,
    count, notice, list, msg, more);
  await next();
}
// from: 제안 화면처럼 아직 main에 없는 그림을 읽을 곳 [브랜치, 머리 커밋, 서명]
const picCell = (v, from = []) => isPic(v) ? siteImg(smallOf(v), '사진', ...from) : null;
function diffTable(before, after, from) {
  const a = flat(before || {}), b = flat(after || {});
  const keys = [...new Set([...a.keys(), ...b.keys()])].filter(k => k !== '' && a.get(k) !== b.get(k));
  if (!keys.length) return h('p', { class: 'muted', text: '바뀐 칸이 없습니다.' });
  const table = h('table', { class: 'diff' }, h('tbody', {}, keys.slice(0, 200).map(k => h('tr', {}, h('th', { text: niceKey(k) }), h('td', {},
    a.has(k) ? h('del', {}, picCell(a.get(k)), a.get(k)) : null, a.has(k) && b.has(k) ? h('br') : null, b.has(k) ? h('ins', {}, picCell(b.get(k), from), b.get(k)) : null)))));
  return keys.length > 200 ? h('div', {}, table, h('p', { class: 'small bad-text', text: `바뀐 칸이 ${keys.length}개라 앞의 200개만 보입니다.` })) : table;
}
function reviewNotes(proposes, branch) {
  return [
    ...(branch ? ['사이트에 실린 글이 아니라 앞서 보낸 제안과 견준 것입니다.'] : []),
    ...(proposes ? ['제안으로 보냅니다. 관리자가 승인하면 사이트에 반영됩니다.'] : []),
    ...(DEMO ? ['시안이라 이 브라우저에만 저장합니다. 사이트는 바뀌지 않습니다.'] : [])
  ];
}
// 제안 하나(N1·N2): 글 파일은 8개씩 받는다. 모든 쪽을 받기 전에는 승인을 켜지 않는다. 승인·돌려보내기는 본 제안 머리(head)를 함께 보내
// 그사이 편집자가 고쳤으면 서버가 막는다(409 changed)
async function viewProposal(branch) {
  const here = S.view;
  const p = await api('GET', 'proposal?branch=' + encodeURIComponent(branch));
  if (S.view !== here) return;
  const errBox = h('div');
  const mine = !!S.me.email && p.by?.email === S.me.email;
  const ownerBlock = p.owner_only && !S.me.owner;
  const changes = h('div'), pageMsg = h('div', { 'aria-live': 'polite' });
  let loaded = 1, memoErr = false;
  const pages = p.pages || 1;
  const reloadBtn = () => h('button', { class: 'btn small main', type: 'button', text: '제안 새로 불러오기', onclick: reroute });
  const proposalTouchesCover = () => p.removed_images > 0 || (p.changes || []).some(c => (c.before?.cover || '') !== (c.after?.cover || '')) || (p.images || []).some(im => im.kind === 'cover');
  const act = async (btn, route, done, extra = {}) => {
    if (S.busy) return;
    errBox.replaceChildren(); memoErr = false; btn.disabled = true; S.busy++; S.busyAction = 'act';
    try {
      // N19·후속 7 참고 1: 제안 주소로 바로 들어와 승인하는 경우에도 표지 변경·삭제 전에 목록을 불러 KV를 채운다
      if (!DEMO && route === 'proposal/approve' && (!S.data || proposalTouchesCover())) {
        const warm = await warmList();
        if (!warm.ok && S.view === here) toast('목록 확인이 늦어 승인을 먼저 진행합니다. 옛 표지 사용처 확인을 못 할 수 있습니다.');
      }
      const res = await api('POST', route, { branch, ...extra });
      const note = route === 'proposal/approve' ? savedNotice(res, done) : h('div', { class: 'saved', role: 'status' }, h('b', { text: done }));
      // 응답을 기다리는 사이 다른 화면으로 갔으면 S.data는 비우지 않고 stale 표시만 남기고, S.busy도 건드리지 않는다(후속 10 N30)
      if (S.view !== here) {
        if (S.data) S.data.stale = true;
        toast(done + (res.changed_after ? ' 승인하는 사이 편집자가 더 고쳐 제안을 남겨 두었습니다.' : ''));
        return;
      }
      S.data = null; S.busy = 0; S.busyAction = '';
      S.flash = note;
      go('proposals');
    } catch (e) {
      if (S.view !== here) { toast(`하지 못했습니다: ${e.message}`); return; }
      if (e.extra?.changed || e.extra?.gone) errBox.replaceChildren(h('div', { class: 'problems', role: 'alert' }, h('b', { text: e.message }), row(e.extra?.gone ? h('a', { class: 'btn small', href: '#proposals', text: '제안 목록으로' }) : reloadBtn())));
      else {
        const stripMemoBtn = route === 'proposal/return' && e.extra?.problems?.some(isBadCharMsg)
          ? row(h('button', { class: 'btn small main', type: 'button', text: '숨은 문자 지우기', onclick: () => {
            memo.value = stripBadLine(memo.value);
            if (retBox) markFields(retBox, [], x => x.split(':')[0]);
            errBox.replaceChildren(); memoErr = false;
            toast('숨은 문자를 지웠습니다. 내용을 확인한 뒤 다시 돌려보내 주세요.');
          } }))
          : null;
        errBox.replaceChildren(errorBox(e, e.status >= 500 || e.status === 0 ? () => act(btn, route, done, extra) : null, stripMemoBtn));
      }
      if (e.extra?.problems && retBox) {
        if (route === 'proposal/return' && e.extra.problems.some(x => x.startsWith('memo:'))) memoErr = true;
        markFields(retBox, e.extra.problems, x => x.split(':')[0])?.focus();
      }
      errBox.scrollIntoView({ block: 'center' });
    }
    finally { if (S.view === here && S.busy) { S.busy--; if (!S.busy) S.busyAction = ''; } if (S.view === here) { btn.disabled = false; syncApprove(); } }
  };
  const approve = isAdmin() ? h('button', { class: 'btn main', type: 'button', text: '승인해 사이트에 싣기' }) : null;
  const approveWhy = h('p', { class: 'small muted', role: 'status' });
  // 승인은 모든 쪽을 다 받은 뒤에만(N2·N10). 바뀐 파일 300개 이상·글 파일 20개 초과·주인만 승인·바뀐 것이 없는 제안은 켜지 않는다
  const syncApprove = () => {
    if (!approve) return;
    const overTotal = p.many || (p.total_changed ?? p.files?.length ?? 0) >= 300;
    const why = !p.head || !p.files?.length ? '바뀐 것이 없는 제안이라 승인할 수 없습니다. 거절해 지워 주세요.'
      : overTotal ? '제안에 바뀐 파일이 300개 이상이라 관리자 페이지로 승인할 수 없습니다(글 파일·그림 파일·지우는 그림을 모두 합쳐 300개 미만까지). 돌려보내 나눠 보내게 하거나 거절해 주세요.'
        : p.too_many ? `제안이 너무 커서(글 파일 ${p.limits?.files ?? 20}개, 바뀐 파일 모두 합쳐 300개 미만까지) 관리자 페이지로 승인할 수 없습니다. 돌려보내 나눠 보내게 하거나 거절해 주세요.`
          : loaded < pages ? `바뀐 글 파일 ${p.total_files}개 가운데 ${Math.min(p.total_files, loaded * 8)}개를 보였습니다. "글 파일 더 보기"로 모두 본 뒤에 승인할 수 있습니다.` : '';
    approve.disabled = ownerBlock || !!why || S.busy > 0;
    approveWhy.textContent = why;
  };
  approve?.addEventListener('click', () => confirm('이 제안을 사이트에 실을까요?') && act(approve, 'proposal/approve', '승인했습니다.', { head: p.head }));
  // 돌려보내기(A9·Codex 낮음 1): 한 줄 메모를 쓰기 시작하면 칸 오류와 위쪽 경고 상자가 함께 사라진다
  const memo = h('input', { type: 'text', maxlength: '200', placeholder: '예: 날짜가 원문과 다릅니다. 원문을 다시 봐 주세요.', oninput: () => { if (retBox) markFields(retBox, [], x => x.split(':')[0]); if (memoErr && memo.value.trim()) { errBox.replaceChildren(); memoErr = false; } } });
  const giveBack = h('button', { class: 'btn', type: 'button', text: '돌려보내기' });
  giveBack.addEventListener('click', () => act(giveBack, 'proposal/return', '돌려보냈습니다. 편집자가 메모를 보고 고쳐 보내면 이 제안에 다시 들어옵니다.', { memo: memo.value.trim(), head: p.head }));
  const retBox = isAdmin() && !mine ? h('div', { class: 'box soft mt' }, h('h2', { text: '돌려보내기' }),
    field('돌려보내는 까닭(한 줄)', memo, '편집자가 이 메모를 보고 이어서 고쳐 다시 보냅니다. 제안은 지우지 않습니다', 'memo'), giveBack) : null;
  // 지우기도 본 제안 머리(head)를 함께 보낸다(Codex 높음 1: 승인·돌려보내기·거절 세 동작 모두 같은 규칙)
  const reject = isAdmin() || mine ? h('button', { class: 'btn bad', type: 'button', text: isAdmin() && !mine ? '거절하고 지우기' : '제안 거두기' }) : null;
  reject?.addEventListener('click', () => confirm(isAdmin() && !mine ? '이 제안을 거절하고 지울까요? 지우면 되돌릴 수 없습니다.' : '이 제안을 거둘까요? 거두면 되돌릴 수 없습니다.') && act(reject, 'proposal/reject', isAdmin() && !mine ? '제안을 거절하고 지웠습니다.' : '제안을 거둬 지웠습니다.', { head: p.head }));
  const which = p.files.map(f => f.path);
  const ownerWord = which.includes('content/support.json') && which.includes('content/profile.json') ? '후원 계좌와 연락처가' : which.includes('content/profile.json') ? '연락처가' : '후원 계좌가';
  // 이어서 고치기는 돌려받은 자기 제안만(N1)
  const canFix = c => !c.problem && mine && p.state === 'returned' && c.allowed && c.status !== 'removed' && !/^content\/photos\//.test(c.path);
  const changeBox = c => h('div', { class: 'box' }, h('h2', { text: c.path }), h('p', { class: 'muted small', text: { added: '새 파일', removed: '지운 파일', modified: '고친 파일', renamed: '옮긴 파일' }[c.status] || c.status }),
    c.problem ? problemsBox(c.problem) : c.allowed ? diffTable(c.before, c.after, [branch, p.head || null, p.raw_sig || null]) : problemsBox('관리자 페이지로 고칠 수 없는 파일입니다.'),
    canFix(c) ? h('p', {}, h('a', { class: 'btn small', href: `#fix/${branch}/${c.path}`, text: '이 파일 이어서 고치기' })) : null);
  changes.append(...(p.changes || []).map(changeBox));
  const moreBtn = h('button', { class: 'btn ghost', type: 'button' });
  const drawMore = () => { moreBtn.hidden = loaded >= pages; moreBtn.textContent = `글 파일 더 보기(${loaded}/${pages}쪽)`; };
  moreBtn.addEventListener('click', async () => {
    moreBtn.disabled = true; pageMsg.replaceChildren();
    try {
      const q = await api('GET', `proposal?branch=${encodeURIComponent(branch)}&page=${loaded + 1}`);
      if (S.view !== here) return;
      // 받는 사이 편집자가 고쳤으면 앞 쪽과 섞이지 않게 처음부터 다시 받게 한다(N1)
      if (q.head !== p.head) { pageMsg.replaceChildren(h('div', { class: 'problems', role: 'alert' }, h('b', { text: '그사이 제안이 바뀌었습니다. 새로 불러와 다시 봐 주세요.' }), row(reloadBtn()))); return; }
      changes.append(...(q.changes || []).map(changeBox));
      loaded++;
    } catch (e) { if (S.view === here) pageMsg.replaceChildren(errorBox(e)); }
    finally { if (S.view === here) { moreBtn.disabled = false; drawMore(); syncApprove(); } }
  });
  drawMore(); syncApprove();
  const raw = path => `api/raw?ref=${encodeURIComponent(branch)}${p.head ? '&head=' + encodeURIComponent(p.head) : ''}${p.head && p.raw_sig ? '&sig=' + encodeURIComponent(p.raw_sig) : ''}&path=${encodeURIComponent(path)}`;
  const imageGroups = (p.images || []).map(im => {
    const isCover = im.kind === 'cover' || im.path.startsWith('public/img/rec/'), isPicUp = im.kind === 'pic';
    const vars = im.variants?.length ? im.variants : [{ key: 'w480', label: '최대 480px', max: 480, side: 'width', path: im.path }, ...(im.large ? [{ key: 'large', label: '큰 그림', path: im.large }] : [])];
    const baseName = im.path.replace(/^public\//, '').replace(/-480\.webp$/, '');
    let jpgLabelEl = null;
    const items = vars.map(v => {
      // 후속 5 참고 4·6: 가장 큰 jpg(최대 2048px)는 그림(<img>)으로 싣지 않고 링크로만 둔다
      if (v.key === 'jpg') {
        jpgLabelEl = h('span', { class: 'small muted', text: v.label });
        return h('li', { class: 'thumb-link' },
          h('div', { class: 'thumb-file', 'aria-hidden': 'true', text: 'JPG' }),
          jpgLabelEl,
          h('a', { class: 'small', href: raw(v.path), target: '_blank', rel: 'noopener', text: '가장 큰 jpg 열기' }));
      }
      const lab = h('span', { class: 'small muted', text: v.label });
      const img = h('img', { src: raw(v.path), alt: `${baseName} (${v.label})`, loading: 'lazy' });
      // Codex 낮음 1: 그림이 열리면 실제 픽셀 크기를 보여 주고, 작은 사진은 원래 크기라고 알린다
      img.addEventListener('load', () => {
        const nw = img.naturalWidth, nh = img.naturalHeight;
        if (!nw || !nh) return;
        const small = v.max ? (v.side === 'long' ? Math.max(nw, nh) < v.max : nw < v.max) : false;
        lab.textContent = small ? `${v.label} · ${nw}×${nh}, 원래 크기` : `${v.label} (${nw}×${nh})`;
        if (jpgLabelEl && v.key === 'w1440' && nw < 1440 && Math.max(nw, nh) < 2048) {
          jpgLabelEl.textContent = `가장 큰 jpg(${nw}×${nh}, 원래 크기)`;
        }
      });
      return h('li', {},
        img,
        lab,
        h('a', { class: 'small', href: raw(v.path), target: '_blank', rel: 'noopener', text: v.path === im.large ? '크게 보기' : `${v.label} 열기` }));
    });
    return h('div', { class: 'img-group' },
      h('h3', { text: `${baseName} · ${isPicUp ? '쪽 글·본문 사진(세 갈래)' : isCover ? '표지(세 갈래)' : '현장 사진(화면용 세 갈래 + 가장 큰 jpg 링크)'}` }),
      h('ul', { class: 'thumbs' }, items));
  });
  show(
    back('proposals', '편집 제안'),
    h('div', { class: 'head' }, h('h1', { text: p.title || branch })),
    h('p', { class: 'muted small', text: `${p.by?.name || ''} ${p.by?.email ? '<' + p.by.email + '>' : ''} · ${p.at ? when(p.at) : ''}` }),
    p.state === 'returned' ? h('div', { class: 'note draft', role: 'status' },
      h('p', {}, h('b', { text: '돌려받은 제안입니다. ' }), `까닭: ${p.memo || ''}`),
      h('p', { class: 'small', text: `${p.returned_by ? p.returned_by + ' · ' : ''}${p.returned_at ? when(p.returned_at) : ''}${mine ? '. 아래 "이 파일 이어서 고치기"로 고쳐 보내면 관리자 화면에 "고쳐 보냄"으로 보입니다.' : ''}` }),
      p.fixed_at ? h('p', { class: 'small', text: `${mine ? '내가' : '편집자가'} ${when(p.fixed_at)}에 고쳐 보냈습니다.` }) : null) : null,
    mine && p.state !== 'returned' ? h('p', { class: 'note', text: OPEN_NOTE }) : null,
    p.behind ? h('p', { class: 'note', text: '이 제안을 만든 뒤 사이트 내용이 바뀌었습니다. 그사이 같은 파일을 고쳤다면 승인되지 않습니다.' }) : null,
    ownerBlock ? h('p', { class: 'note', text: `${ownerWord} 든 제안이라 사이트 주인(차종관 님)만 승인합니다.` }) : null,
    errBox,
    p.total_files > 8 ? h('p', { class: 'muted small', text: `바뀐 글 파일 ${p.total_files}개를 8개씩 나눠 보입니다.` }) : null,
    changes, pageMsg, moreBtn,
    p.images?.length || p.removed_images ? h('div', { class: 'box' }, h('h2', { text: `올린 사진 ${p.images.length}장${p.removed_images ? ` · 지우는 그림 파일 ${p.removed_images}개` : ''}` }),
      h('p', { class: 'small muted', text: '현장 사진은 화면용 세 갈래(최대 480·960·1440px webp) 그림과 가장 큰 jpg(최대 2048px) 링크를, 표지는 세 갈래(최대 480·960px·가장 큰 1600px webp)를 보여 드립니다. 작은 사진은 늘리지 않고 원래 크기를 적습니다.' }),
      imageGroups) : null,
    row(approve, reject), approveWhy,
    retBox);
}

// ---------- 사람과 권한 ----------
async function viewPeople() {
  const here = S.view;
  const res = await api('GET', 'people');
  if (S.view !== here) return;
  const errBox = h('div');
  const form = h('div', { class: 'box soft mt' });
  const send = async (btn, route, body) => {
    if (S.busy) return;
    errBox.replaceChildren(); markFields(form, [], p => p.split(':')[0]);
    if (btn) btn.disabled = true; S.busy++; S.busyAction = 'act';
    try {
      await api('POST', route, body);
      if (S.view !== here) { toast('바꿨습니다.'); return; }
      S.busy = 0; S.busyAction = ''; toast('바꿨습니다.'); viewPeople();
    }
    catch (e) {
      if (S.view !== here) { toast('바꾸지 못했습니다: ' + e.message); return; }
      const stripNameBtn = e.extra?.problems?.some(isBadCharMsg)
        ? row(h('button', { class: 'btn small main', type: 'button', text: '숨은 문자 지우기', onclick: () => {
          name.value = stripBadLine(name.value);
          markFields(form, [], p => p.split(':')[0]);
          errBox.replaceChildren();
          toast('숨은 문자를 지웠습니다. 내용을 확인한 뒤 다시 더해 주세요.');
        } }))
        : null;
      errBox.replaceChildren(errorBox(e, null, stripNameBtn));
      if (e.extra?.problems) (markFields(form, e.extra.problems, p => p.split(':')[0]))?.focus();
    }
    finally { if (S.view === here && S.busy) { S.busy--; if (!S.busy) S.busyAction = ''; } if (S.view === here && btn) btn.disabled = false; }
  };
  const email = h('input', { type: 'email', autocomplete: 'off', placeholder: 'name@example.com' });
  const name = h('input', { type: 'text', placeholder: '이름(가족·동료)' });
  const role = h('select', { value: 'editor' }, h('option', { value: 'editor', text: '편집자: 고친 내용을 제안' }), h('option', { value: 'admin', text: '관리자: 바로 저장, 사람 관리' }));
  const add = h('button', { class: 'btn main', type: 'button', text: '더하기' });
  add.addEventListener('click', () => send(add, 'people', { email: email.value.trim(), name: name.value.trim(), role: role.value }));
  form.append(h('h2', { text: '사람 더하기' }), field('이메일', email, null, 'email'), field('이름', name, null, 'name'), field('역할', role, null, 'role'), add);
  show(
    h('div', { class: 'head' }, h('h1', { text: '사람과 권한' })),
    h('p', { class: 'note', text: '여기에 이메일을 더한 뒤 Cloudflare Access 허용 목록에도 같은 이메일을 넣어야 로그인됩니다(README "관리자 페이지 켜기" 8번).' }),
    errBox,
    h('div', {}, res.people.map(p => h('div', { class: 'person' },
      h('div', {}, h('b', { text: p.name || '(이름 없음)' }), p.owner ? h('span', { class: 'tag lamp', text: '사이트 주인' }) : null, h('span', { class: 'e', text: p.email || (DEMO ? '시안에는 이메일을 싣지 않습니다' : '') })),
      p.owner ? h('span', { class: 'muted small', text: '관리자' }) : h('select', { 'aria-label': `${p.name || p.email} 역할`, value: p.role, onchange: e => send(e.target, 'people', { email: p.email, name: p.name, role: e.target.value }) }, h('option', { value: 'editor', text: '편집자' }), h('option', { value: 'admin', text: '관리자' })),
      p.owner ? h('span') : h('button', { class: 'btn small bad', type: 'button', text: '빼기', 'aria-label': `${p.name || p.email} 권한 빼기`, onclick: e => confirm(`${p.name || p.email} 님의 권한을 뺄까요?`) && send(e.target, 'people/remove', { email: p.email }) })))),
    form);
}

// ---------- 백업 ----------
// 차례로 n개씩 돌린다(내려받기 조각)
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}
async function viewBackup() {
  const here = S.view;
  const dl = h('button', { class: 'btn main', type: 'button', text: '사이트 전체 JSON 받기' });
  const dlMsg = h('div', { 'aria-live': 'polite' });
  // 나눠 받기(B): 목록 → 폴더 조각 → 잘린 파일. 서버는 조각을 풀지 않고 넘기고 여기서 이어 붙인다(요청마다 서버 CPU 10ms 안).
  // 받은 조각은 job에 남겨 두고, "다시 해 보기"는 못 받은 조각만 다시 받는다. 목록의 커밋으로 받으니 그사이 저장해도 섞이지 않는다
  let job = null;
  const getAll = async () => {
    dl.disabled = true;
    const bar = h('progress', { role: 'progressbar', max: '1', 'aria-label': '사이트 전체 JSON 내려받기' });
    const barText = h('span', { class: 'muted small' });
    const step = (done, total) => { bar.max = total; bar.value = done; bar.setAttribute('aria-valuetext', `${total}개 중 ${done}개`); barText.textContent = ` ${total}개 중 ${done}개 받음`; };
    dlMsg.replaceChildren(h('p', { class: 'muted small', text: '모으는 중입니다. 1분쯤 걸릴 수 있습니다…' }), h('p', {}, bar, barText));
    try {
      if (DEMO) {
        const d = await load(false, { quiet: true });
        if (S.view !== here || !d) return;
        const o = overlay();
        const recs = [...demoRecords(o).values()].sort(byDate).map(r => clone(r.data));
        // 후속 10 Codex 낮음 2: 운영 내보내기(exportjoin.js)와 같은 꼴로 현장별 images·캡션을 담는다(공개 자료 + 이 브라우저 변경분만)
        const siteMap = new Map();
        for (const [k, s] of Object.entries(demoBase.sites || {})) siteMap.set(k, clone(s));
        for (const [k, s] of Object.entries(o.sites || {})) siteMap.set(k, clone(s));
        const photos = [...siteMap.values()].sort((a, b) => String(a.key).localeCompare(String(b.key)));
        const out = {
          _안내: '시안 데모에서 받은 파일입니다. 공개된 내용과 이 브라우저에서 고친 것만 담겼습니다.',
          exported_at: new Date().toISOString(),
          branch: demoBase.branch || 'main',
          pages: Object.fromEntries(Object.entries(demoBase.files).map(([k, v]) => [k, clone(o.files?.[k] || v.data)])),
          records: recs,
          photos,
          other: {},
          broken: []
        };
        download(`chajonggwan-site-demo-${today()}.json`, JSON.stringify(out, null, 2));
        dlMsg.replaceChildren();
        toast('JSON 파일을 받았습니다.');
        return;
      }
      if (!job) {
        const m0 = await api('GET', 'export');
        if (S.view !== here) return;
        job = { m: m0, parts: {}, raws: {} };
      }
      const { m, parts, raws } = job;
      const q = `export?commit=${encodeURIComponent(m.commit)}`;
      const failed = [];
      let firstErr = null, done = 0;
      const miss = e => { firstErr ||= e; };
      // 1) 폴더 조각
      const dirs = m.dirs.filter(d => !(d in parts));
      done = m.dirs.length - dirs.length;
      step(done, m.dirs.length);
      await pool(dirs, 3, async dir => {
        if (S.view !== here) return;
        try { const t = await apiText(`${q}&dir=${encodeURIComponent(dir)}`); truncatedPaths(dir, t); parts[dir] = t; }
        catch (e) { failed.push(dir); miss(e); }
        if (S.view === here) step(++done, m.dirs.length);
      });
      if (S.view !== here) return;
      // 2) 너무 커서 GraphQL이 자른 파일은 하나씩 따로 받는다
      const cut = Object.entries(parts).flatMap(([dir, t]) => truncatedPaths(dir, t)).filter(f => !(f in raws));
      if (cut.length) {
        let k = 0;
        const all = m.dirs.length + cut.length;
        step(m.dirs.length - failed.length, all);
        await pool(cut, 2, async f => {
          if (S.view !== here) return;
          try { raws[f] = await apiText(`${q}&file=${encodeURIComponent(f)}`); }
          catch (e) { failed.push(f); miss(e); }
          if (S.view === here) step(m.dirs.length - failed.length + ++k, all);
        });
      }
      if (S.view !== here) return;
      if (failed.length) {
        throw new ApiError(firstErr.status, `못 받은 조각 ${failed.length}개가 있습니다. 이미 받은 것은 남아 있으니 "다시 해 보기"로 빠진 것만 받으세요. 까닭: ${firstErr.message}`, { retry: true, login: firstErr.extra?.login });
      }
      const out = joinExport(m, parts, raws, new Date(), depthProblems);
      download(m.filename || `chajonggwan-site-${today()}.json`, JSON.stringify(out));
      job = null;
      dlMsg.replaceChildren();
      toast(out.broken.length ? `JSON 파일을 받았습니다. 읽지 못한 ${out.broken.length}개는 그 안의 broken에 적었습니다.` : 'JSON 파일을 받았습니다.');
    } catch (e) { if (S.view === here) dlMsg.replaceChildren(errorBox(e, getAll)); }
    finally { if (S.view === here) dl.disabled = false; }
  };
  dl.addEventListener('click', getAll);
  const runsBox = h('div', { 'aria-live': 'polite' }, h('p', { class: 'muted', text: '불러오는 중입니다…' }));
  const now = h('button', { class: 'btn', type: 'button', text: '지금 드라이브에 백업' });
  const nowMsg = h('div', { 'aria-live': 'polite' });
  now.addEventListener('click', async () => {
    now.disabled = true; nowMsg.replaceChildren();
    try {
      await api('POST', 'backup', {});
      toast('백업을 시작했습니다. 몇 분 뒤 이 화면을 새로 고쳐 결과를 보세요.');
    }
    catch (e) { if (S.view === here) nowMsg.replaceChildren(errorBox(e)); else toast('백업을 시작하지 못했습니다: ' + e.message); }
    finally { if (S.view === here) now.disabled = false; }
  });
  show(
    h('div', { class: 'head' }, h('h1', { text: '백업' })),
    h('div', { class: 'box' }, h('h2', { text: '사이트 내용 한 파일로 받기' }),
      h('p', {}, DEMO ? '시안에서는 공개된 자료와 이 브라우저에서 고친 내용만 담깁니다.' : '숨긴 기록과 남긴 말 원문까지 모든 내용을 JSON 한 파일로 받습니다. 공개된 곳에 올리지 마세요. 사진 원본은 아래 드라이브 백업에 있습니다.'),
      dl, dlMsg),
    h('div', { class: 'box' }, h('h2', { text: '구글 드라이브 주간 백업' }),
      h('p', {}, '매주 월요일 새벽 3시에 사진까지 묶어 드라이브에 올립니다. 아래는 최근 다섯 번의 결과입니다(시각은 한국 시간).'),
      runsBox, DEMO ? null : now, nowMsg));
  try {
    const res = await api('GET', 'backup');
    if (S.view !== here) return;
    if (res.demo) { runsBox.replaceChildren(h('p', { class: 'note', text: '시안에서는 백업 기록이 보이지 않습니다. 정식 운영에서는 여기서 결과를 보고 "지금 드라이브에 백업"을 누릅니다.' })); return; }
    const word = r => r.status !== 'completed' ? '진행 중' : r.conclusion === 'success' ? '성공' : r.conclusion === 'failure' ? '실패' : r.conclusion || '끝남';
    // GitHub는 UTC로 준다. 한국 시간으로 바꿔 보인다(D9)
    runsBox.replaceChildren(res.runs.length ? h('ul', { class: 'list' }, res.runs.map(r => h('li', { class: 'item' },
      h('span', { class: 't' }, `${r.created_at ? when(r.created_at) : '시각 모름'} `, h('span', { class: 'tag' + (word(r) === '실패' ? ' hid' : ''), text: word(r) })),
      h('span', { class: 'm' }, r.event === 'schedule' ? '주간 자동' : '직접 실행', r.url ? ' · ' : '', r.url ? h('a', { class: 'tap-link', href: r.url, target: '_blank', rel: 'noopener', text: '기록 보기' }) : null)))) : h('p', { text: '아직 백업 기록이 없습니다.' }));
  } catch (e) { if (S.view === here) runsBox.replaceChildren(errorBox(e)); }
}

start();
