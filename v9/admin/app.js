// 차종관 홈페이지 관리자 화면. 바깥 라이브러리 없이 쓴다. 자료는 textContent로만 넣는다(innerHTML 쓰지 않음).
// 실제 사이트(data-mode="live"): /admin/api/*에 묻고 저장한다. 로그인과 권한은 서버(functions/admin)가 본다.
// 시안 데모(data-mode="demo"): data/demo.json(공개된 내용만)을 읽고, 고친 것과 올린 사진은 이 브라우저(localStorage)에만 둔다.
import {
  AREAS, KINDS, WORK_SUBS, ROLES, PAGE_FILES, CAPTION_MAX, recordPath, recordId, recordProblems, pageProblems, safeUrl, listRow, recordSiteKey
} from './rules.js';
import { openPhoto, makeSet } from './photo.js';

const DEMO = document.documentElement.dataset.mode === 'demo';
const CHANNELS = { instagram: '인스타그램', facebook: '페이스북', x: 'X', linkedin: '링크드인', threads: '스레드' };
const main = document.getElementById('main');
const S = { me: null, data: null, dirty: false, busy: 0, uploading: false, hash: '', flash: null, draft: null, handoff: null, filter: { q: '', year: '', kind: '', show: '', n: 40 }, snsQ: '' };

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
let toastTimer;
function toast(msg) {
  const t = $('.toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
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
const problemsBox = (title, list) => h('div', { class: 'problems', role: 'alert' }, h('b', { text: title }), list?.length ? h('ul', {}, list.map(p => h('li', { text: p }))) : null);
// key: 이 칸의 이름(서버가 알려 준 문제를 칸 옆에 붙일 때 쓴다)
const field = (label, input, hint, key) => h('div', { class: 'field', 'data-key': key }, h('label', {}, label, hint instanceof Node ? hint : hint ? h('span', { class: 'hint', text: hint }) : null, input));
const back = (hash, text) => h('a', { class: 'back', href: '#' + hash, text: '← ' + text });
const demoNote = text => DEMO ? h('p', { class: 'note demo-note', text }) : null;

// ---------- 서버와 주고받기 ----------
class ApiError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }
const NET_MSG = '서버에 닿지 못했습니다. 인터넷 연결을 확인한 뒤 다시 해 주세요.';
const LOGIN_MSG = '로그인이 끝났습니다. 고치던 내용은 이 브라우저에 남아 있습니다. "새 창에서 다시 로그인"으로 로그인한 뒤 이 창으로 돌아와 다시 해 주세요.';
const STATUS_MSG = {
  400: '보낸 내용이 맞지 않습니다. 쪽을 새로 고친 뒤 다시 해 주세요.',
  403: '이 일을 할 권한이 없습니다. 필요하면 관리자에게 권한을 요청하세요.',
  404: '찾지 못했습니다. 그사이 지워졌을 수 있습니다. 목록을 새로 불러와 주세요.',
  409: '그사이 다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 해 주세요.',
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
  if (status === 401 || (!isJson && status >= 200 && status < 300)) throw new ApiError(401, LOGIN_MSG, { login: true });
  if (status < 200 || status >= 300) throw new ApiError(status, j?.error || STATUS_MSG[status] || STATUS_MSG[status >= 500 ? 500 : 400], j || {});
  return j;
}
async function api(method, route, body) {
  if (DEMO) return demoApi(method, route, body);
  // Access 로그인이 끝나면 로그인 쪽으로 보내는 302가 온다. 따라가지 않고(manual) 로그인이 끝났다고 알린다
  const opt = { method, credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' } };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.headers['x-admin'] = '1'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch('api/' + route, opt); }
  catch { throw new ApiError(0, NET_MSG, { network: true }); }
  if (r.type === 'opaqueredirect') throw new ApiError(401, LOGIN_MSG, { login: true });
  return readReply(r.status, r.headers.get('content-type'), await r.text().catch(() => ''));
}
// 사진 올리기. 올라가는 정도를 보이려고 XMLHttpRequest를 쓴다
function upload(body, onProgress) {
  if (DEMO) return demoApi('POST', 'upload', body);
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', 'api/upload');
    x.setRequestHeader('content-type', 'application/json');
    x.setRequestHeader('x-admin', '1');
    x.setRequestHeader('accept', 'application/json');
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => { try { resolve(readReply(x.status, x.getResponseHeader('content-type'), x.responseText)); } catch (e) { reject(e); } };
    // 연결이 끊겼는지 로그인이 끝났는지는 me를 물어 가린다
    x.onerror = () => api('GET', 'me').then(() => reject(new ApiError(0, NET_MSG, { network: true })), reject);
    x.send(JSON.stringify(body));
  });
}
// 실패를 알리는 상자. retry가 있으면 다시 해 보기 단추를 붙인다
function errorBox(e, retry) {
  const acts = [];
  if (e.status === 401) acts.push(h('button', { class: 'btn small', type: 'button', text: '새 창에서 다시 로그인', onclick: () => window.open(location.pathname, '_blank', 'noopener') }));
  if (retry && (e.status === 0 || e.status === 401 || e.status >= 500 || e.extra?.retry)) acts.push(h('button', { class: 'btn small ghost', type: 'button', text: '다시 해 보기', onclick: retry }));
  return h('div', { class: 'problems', role: 'alert' }, h('b', { text: e.message || '오류가 났습니다.' }), e.extra?.problems?.length ? h('ul', {}, e.extra.problems.map(p => h('li', { text: p }))) : null, acts.length ? row(acts) : null);
}
const errorView = (e, retry) => show(errorBox(e, retry));

// ---------- 저장하지 않은 내용: 떠나기 전 확인, 이 브라우저에 자동 보관 ----------
const DRAFT = 'chajonggwan-admin-draft:';
const drafts = {
  get(k) { try { return JSON.parse(localStorage.getItem(DRAFT + k)); } catch { return null; } },
  put(k, v) { try { localStorage.setItem(DRAFT + k, JSON.stringify({ at: Date.now(), ...v })); } catch { /* 저장 공간이 차면 자동 보관만 건너뛴다 */ } },
  drop(k) { try { localStorage.removeItem(DRAFT + k); } catch { /* 없음 */ } }
};
let draftTimer;
function markDirty() {
  S.dirty = true;
  const st = $('.savebar .state'); if (st) st.textContent = '고친 내용이 있습니다(이 브라우저에 자동 보관)';
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { if (S.dirty && S.draft) drafts.put(S.draft.key, S.draft.get()); }, 500);
}
function clean(key) { S.dirty = false; clearTimeout(draftTimer); if (key) drafts.drop(key); }
// 지난번에 저장하지 않고 떠난 내용이 있으면 되살릴지 묻는다
function restoreBanner(key, sha, onRestore) {
  const d = drafts.get(key);
  if (!d?.state) return null;
  const box = h('div', { class: 'note draft', role: 'status' },
    h('p', { text: `${when(d.at)}에 저장하지 않고 남긴 내용이 이 브라우저에 있습니다. 되살릴까요?` }),
    d.sha && sha && d.sha !== sha ? h('p', { class: 'small', text: '그 뒤로 이 파일이 바뀌었습니다. 되살려 저장하면 바뀐 곳을 나란히 보여 드립니다.' }) : null,
    d.photos ? h('p', { class: 'small', text: '고르던 사진은 되살리지 못합니다. 사진은 다시 골라 주세요.' }) : null,
    row(h('button', { class: 'btn small main', type: 'button', text: '되살리기', onclick: () => onRestore(d) }),
      h('button', { class: 'btn small ghost', type: 'button', text: '버리기', onclick: () => { drafts.drop(key); box.remove(); } })));
  return box;
}

// ---------- 시안 데모: 이 브라우저에만 저장 ----------
const DEMO_KEY = 'chajonggwan-admin-demo-v8';
let demoBase = null;
const demoUploads = new Map();
const overlay = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || {}; } catch { return {}; } };
function putOverlay(o) {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(o)); }
  catch { throw new ApiError(507, '이 브라우저의 저장 공간이 찼습니다. 위의 "데모 처음으로"를 눌러 비워 주세요.'); }
}
const byDate = (a, b) => String(b.data.date).localeCompare(String(a.data.date)) || String(a.data.title).localeCompare(String(b.data.title));
function demoRecords(o) {
  const map = new Map(demoBase.records.map(r => [r.path, r]));
  for (const p of o.removed || []) map.delete(p);
  for (const [p, data] of Object.entries(o.records || {})) map.set(p, { path: p, sha: 'demo', data });
  return map;
}
const demoSite = (o, key) => clone(o.sites?.[key] || demoBase.sites?.[key] || null);
async function demoApi(method, route, body) {
  if (!demoBase) {
    const r = await fetch('data/demo.json', { cache: 'no-cache' });
    if (!r.ok) throw new ApiError(r.status, '데모 자료를 읽지 못했습니다.');
    demoBase = await r.json();
  }
  const o = overlay();
  const [name, qs] = route.split('?');
  const q = new URLSearchParams(qs || '');
  const key = method + ' ' + name;
  if (key === 'GET me') return { email: '', name: '시안 데모', role: 'admin', role_name: '관리자', owner: true, features: { github: false, ai: false }, demo: true, limits: { sns_per_day: 50, photo_mb: 5 } };
  if (key === 'GET data') {
    const recs = [...demoRecords(o).values()].map(r => ({ path: r.path, sha: r.sha, data: listRow(r.data) })).sort(byDate);
    const files = Object.fromEntries(Object.entries(demoBase.files).map(([n, f]) => [n, { path: f.path, sha: 'demo', label: f.label }]));
    const photos = [...demoBase.photos, ...Object.values(o.sites || {}).filter(s => !demoBase.photos.some(p => p.key === s.key)).map(s => ({ key: s.key, title: s.title, n: s.images.length, first: s.images[0]?.id ?? null, portfolio: false }))];
    return { mode: 'demo', records: recs, files, photos, press: demoBase.press };
  }
  if (key === 'GET file') {
    const path = q.get('path') || '';
    if (path.startsWith('content/records/')) {
      const r = demoRecords(o).get(path);
      if (!r) throw new ApiError(404, '파일이 없습니다: ' + path);
      return { path, sha: 'demo', data: clone(r.data), old_body: r.data.post?.body?.length ? undefined : clone(demoBase.bodies?.[r.data.id]) };
    }
    if (path.startsWith('content/photos/')) {
      const s = demoSite(o, path.slice(15, -5));
      if (!s) throw new ApiError(404, '파일이 없습니다: ' + path);
      return { path, sha: 'demo', data: s };
    }
    const n = path.slice(8, -5), f = demoBase.files[n];
    if (!f) throw new ApiError(404, '파일이 없습니다: ' + path);
    return { path, sha: 'demo', data: clone(o.files?.[n] || f.data) };
  }
  if (key === 'POST upload') {
    const t = 'demo-' + Math.random().toString(36).slice(2, 10);
    demoUploads.set(t, { kind: body.kind, w480: 'data:image/webp;base64,' + body.files.w480 });
    return { ok: true, ticket: t, kind: body.kind };
  }
  if (key === 'POST save') {
    const { path, oldPath, cover, site } = body;
    const out = clone(body.content);
    o.records = o.records || {}; o.files = o.files || {}; o.images = o.images || {}; o.sites = o.sites || {};
    if (cover) {
      const u = demoUploads.get(cover);
      if (!u) throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: ['표지 사진을 다시 올려 주세요(시안은 쪽을 새로 고치면 올린 사진을 잊습니다)'] });
      let n = 1;
      while (o.images[`public/img/rec/${out.id}-${n}-480.webp`]) n++;
      o.images[`public/img/rec/${out.id}-${n}-480.webp`] = u.w480;
      out.cover = `img/rec/${out.id}-${n}`;
    }
    if (site) {
      const cur = demoSite(o, site.key) || { key: site.key, title: out.title, date: out.date, category: '', portfolio: false, images: [] };
      const byId = new Map(cur.images.map(im => [String(im.id), im]));
      let max = Math.max(0, ...[...byId.keys()].map(Number));
      cur.images = site.images.map(it => {
        let im;
        if (it.id) im = { ...byId.get(String(it.id)) };
        else {
          const u = demoUploads.get(it.ticket);
          if (!u) throw new ApiError(422, '고칠 곳이 있어 저장하지 않았습니다.', { problems: ['올린 사진을 찾지 못했습니다. 사진을 다시 골라 주세요'] });
          im = { id: String(++max).padStart(2, '0') };
          o.images[`public/photos/${site.key}/${im.id}-480.webp`] = u.w480;
        }
        if (it.caption) im.caption = it.caption; else delete im.caption;
        return im;
      });
      o.sites[site.key] = cur;
      out.photos = site.key;
    }
    if (path.startsWith('content/records/')) {
      o.records[path] = out;
      if (oldPath) { delete o.records[oldPath]; o.removed = [...new Set([...(o.removed || []), oldPath])]; }
    } else o.files[path.slice(8, -5)] = out;
    putOverlay(o);
    return { ok: true, mode: 'demo', path, sha: 'demo', content: out, row: listRow(out), site: site ? { key: site.key, sha: 'demo' } : undefined };
  }
  if (key === 'GET history' || key === 'GET version' || key === 'GET setup') return { demo: true };
  if (key === 'POST revert') throw new ApiError(400, '시안에는 이력이 없어 되돌리지 않습니다.');
  if (key === 'GET proposals') return { proposals: [], page: 1, total: 0, more: false };
  if (key === 'GET people') return { people: [{ email: '', name: '차종관', role: 'admin', owner: true }, ...(o.people || [])] };
  if (key === 'POST people') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email || '')) throw new ApiError(422, '이메일 주소가 맞지 않습니다.', { problems: ['email: 이메일 주소 꼴(name@example.com)로 적어 주세요'] });
    o.people = (o.people || []).filter(p => p.email !== body.email);
    o.people.push({ email: body.email, name: body.name, role: body.role, owner: false });
    putOverlay(o); return demoApi('GET', 'people');
  }
  if (key === 'POST people/remove') { o.people = (o.people || []).filter(p => p.email !== body.email); putOverlay(o); return demoApi('GET', 'people'); }
  if (key === 'GET backup') return { demo: true, runs: [] };
  if (key === 'POST backup') throw new ApiError(400, '시안에서는 드라이브 백업을 돌리지 않습니다.');
  if (key === 'POST sns') {
    const ex = demoBase.sns_example;
    if (ex && ex.id === body.id) return { ...clone(ex), left: 49, limit: 50 };
    throw new ApiError(503, '시안에서는 AI 제안 예시를 한 건만 보여 드립니다.', { demo_only: ex?.id || null });
  }
  throw new ApiError(404, '시안에서는 쓸 수 없는 기능입니다.');
}
// 사이트 그림 주소. 시안에서 올린 사진은 이 브라우저에 둔 그림을 보인다. 운영에서 아직 배포되지 않은 그림은 저장소에서 읽는다
function siteImg(p, alt) {
  const o = DEMO ? overlay() : null;
  const src = o?.images?.['public/' + p] || '../' + p;
  return h('img', { src, alt, loading: 'lazy', onerror: e => { const el = e.target; if (!DEMO && !el.dataset.raw) { el.dataset.raw = '1'; el.src = 'api/raw?path=' + encodeURIComponent('public/' + p); } } });
}

// ---------- 시작과 주소 ----------
async function start() {
  if (DEMO) {
    document.querySelectorAll('[data-demo-only]').forEach(el => { el.hidden = false; });
    $('[data-demo-reset]').addEventListener('click', () => { localStorage.removeItem(DEMO_KEY); for (const k of Object.keys(localStorage)) if (k.startsWith(DRAFT)) localStorage.removeItem(k); location.reload(); });
  }
  try { S.me = await api('GET', 'me'); }
  catch (e) { errorView(e, () => location.reload()); return; }
  $('[data-who]').textContent = DEMO ? '시안 데모' : `${S.me.name || S.me.email} · ${S.me.role_name}`;
  if (!isAdmin()) document.querySelectorAll('[data-admin-only]').forEach(el => { el.hidden = true; });
  window.addEventListener('hashchange', () => route(true));
  window.addEventListener('beforeunload', e => { if (S.dirty || S.busy || S.uploading) { e.preventDefault(); e.returnValue = ''; } });
  route();
}
// 첫 화면 목록. 서버가 목록을 처음 만들 때는 여러 번에 나눠 만든다({ partial })
async function load(force) {
  if (S.data && !force) return S.data;
  const msg = h('p', { class: 'muted', role: 'status', text: '내용을 불러오는 중입니다…' });
  show(msg);
  let last = -1;
  for (let i = 0; i < 60; i++) {
    const d = await api('GET', 'data');
    if (!d.partial) { S.data = d; return d; }
    msg.textContent = `기록 목록을 만드는 중입니다(${d.done}/${d.total}). 바뀐 곳만 새로 읽습니다…`;
    // 큰 폴더를 나눠 읽는 동안이나 KV가 늦게 보일 때는 잠깐 쉬었다 다시 부른다
    if (d.done <= last) await new Promise(r => setTimeout(r, 250));
    last = d.done;
  }
  throw new ApiError(503, '기록 목록을 다 만들지 못했습니다. 잠시 뒤 다시 열어 주세요.', { retry: true });
}
const VIEWS = { home: viewHome, records: viewRecords, record: viewRecord, new: viewNew, pages: viewPages, page: viewPage, sns: viewSns, proposals: viewProposals, proposal: viewProposal, people: viewPeople, backup: viewBackup };
const TAB = { record: 'records', new: 'records', page: 'pages', proposal: 'proposals' };
async function route(byHash) {
  const hash = decodeURIComponent(location.hash.slice(1)) || 'home';
  if (hash === S.hash && byHash) return;
  if ((S.dirty || S.busy || S.uploading) && hash !== S.hash) {
    const q = S.busy || S.uploading ? '사진을 올리거나 저장하는 중입니다. 이 화면을 떠날까요?' : '저장하지 않은 내용이 있습니다. 이 화면을 떠날까요? 고친 내용은 이 브라우저에 남아 다음에 되살릴 수 있습니다.';
    if (!confirm(q)) { history.replaceState(null, '', '#' + S.hash); return; }
  }
  S.dirty = false; S.busy = 0; S.uploading = false; S.draft = null; S.hash = hash;
  const [name, ...rest] = hash.split('/');
  const view = VIEWS[name] || viewHome;
  const tab = TAB[name] || name;
  document.querySelectorAll('[data-tab]').forEach(a => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (['people', 'backup'].includes(name) && !isAdmin()) { show(problemsBox('관리자만 볼 수 있는 화면입니다.')); return; }
  try { await view(rest.join('/')); }
  catch (e) { errorView(e, () => { S.hash = ''; route(); }); }
  window.scrollTo(0, 0);
  if (byHash) main.focus({ preventScroll: true });
}
const reroute = () => { S.hash = ''; route(); };

// 저장 뒤 알림. 관리자는 커밋 링크와 반영 시간, 편집자는 제안 안내
function savedNotice(res, what = '저장했습니다.') {
  if (res.mode === 'proposed') return h('div', { class: 'saved', role: 'status' }, h('b', { text: '제안으로 보냈습니다.' }), ' 관리자가 승인하면 사이트에 반영됩니다. ', res.branch ? h('a', { href: '#proposal/' + res.branch, text: '보낸 제안 보기' }) : null);
  if (res.mode === 'demo') return h('div', { class: 'saved', role: 'status' }, h('b', { text: '이 브라우저에 저장했습니다.' }), ' 시안이라 사이트는 바뀌지 않습니다.');
  return h('div', { class: 'saved', role: 'status' }, h('b', { text: what }), ' 사이트에는 몇 분 뒤 반영됩니다(보통 1~2분). ', safeUrl(res.commit_url) ? h('a', { href: res.commit_url, target: '_blank', rel: 'noopener', text: 'GitHub에서 커밋 보기' }) : null);
}

// ---------- 첫 화면 ----------
async function viewHome() {
  const d = await load();
  const hidden = d.records.filter(r => r.data.hidden).length;
  show(
    h('div', { class: 'head' }, h('h1', { text: DEMO ? '관리자 페이지 시안' : `${S.me.name || '안녕하세요'} 님` })),
    DEMO ? h('p', { class: 'note', text: '공개된 내용으로 만든 시안입니다. 숨긴 기록과 이메일 같은 개인 정보는 넣지 않았습니다. 고쳐 보거나 저장해도 이 브라우저에만 남고 사이트는 바뀌지 않습니다.' }) : null,
    DEMO ? null : h('p', {}, isAdmin() ? '저장하면 바로 사이트 저장소에 들어가고 1~2분 뒤 사이트에 실립니다.' : '편집자가 저장하면 편집 제안이 됩니다. 관리자가 승인하면 사이트에 실립니다.'),
    h('p', { class: 'muted small', text: `기록 ${d.records.length}건${hidden ? `(숨김 ${hidden}건 포함)` : ''} · 쪽 글 ${Object.keys(d.files).length}개 · 사진 현장 ${d.photos.length}곳` }),
    d.broken?.length ? problemsBox('읽지 못한 파일이 있습니다(JSON 꼴이 깨짐). 저장소에서 고쳐 주세요.', d.broken) : null,
    row(
      h('a', { class: 'btn main', href: '#new', text: '새 기록 쓰기' }),
      h('a', { class: 'btn', href: '#records', text: '기록 찾기' }),
      h('a', { class: 'btn ghost', href: '#pages', text: '쪽 글 고치기' }),
      h('a', { class: 'btn ghost', href: '#sns', text: 'SNS 제안 받기' }),
      isAdmin() ? h('a', { class: 'btn ghost', href: '#backup', text: '전체 JSON 받기' }) : null),
    isAdmin() ? setupBox() : null);
}
// 설정 점검: 운영에 필요한 설정이 맞는지 항목마다 보이고 고치는 법을 붙인다(값은 보이지 않는다)
function setupBox() {
  const box = h('section', { class: 'box setup-box', 'aria-labelledby': 'setup-h' }, h('h2', { id: 'setup-h', text: '설정 점검' }));
  if (DEMO) { box.append(h('p', { class: 'note demo-note', text: '시안에서는 설정을 점검하지 않습니다. 운영에서는 Cloudflare와 GitHub 설정이 맞는지 여기서 항목마다 봅니다.' })); return box; }
  const out = h('div', { 'aria-live': 'polite' }), again = h('button', { class: 'btn small ghost', type: 'button', text: '다시 점검' });
  const run = async () => {
    again.disabled = true;
    out.replaceChildren(h('p', { class: 'muted', text: '점검하는 중입니다…' }));
    try {
      const res = await api('GET', 'setup');
      const mark = ok => ok === true ? ['ok', '✓', '됨'] : ok === false ? ['bad', '✕', '안 됨'] : ['unk', '?', '확인 못 함'];
      const bad = res.items.filter(it => it.ok === false).length;
      out.replaceChildren(
        h('p', { class: bad ? 'small bad-text' : 'small', text: bad ? `고칠 설정이 ${bad}개 있습니다.` : '필요한 설정이 모두 맞습니다.' }),
        h('ul', { class: 'setup' }, res.items.map(it => { const [c, m, w] = mark(it.ok); return h('li', { class: c }, h('span', { class: 'mark', 'aria-hidden': 'true', text: m }), h('div', {}, h('b', {}, h('span', { class: 'vh', text: w + ': ' }), it.label), h('span', { class: 'd', text: it.detail }), it.fix ? h('span', { class: 'fix', text: '고치는 법: ' + it.fix }) : null)); })),
        h('p', { class: 'muted small', text: `점검한 때: ${when(res.checked_at)}` }));
    } catch (e) { out.replaceChildren(errorBox(e, run)); }
    finally { again.disabled = false; }
  };
  again.addEventListener('click', run);
  box.append(h('p', { class: 'muted small', text: '관리자 페이지에 필요한 설정이 맞는지 봅니다. 비밀값은 있는지만 보고 값은 보여 주지 않습니다.' }), out, again);
  run();
  return box;
}

// ---------- 기록 찾기 ----------
async function viewRecords() {
  const d = await load();
  const f = S.filter;
  const years = [...new Set(d.records.map(r => String(r.data.date).slice(0, 4)))].sort().reverse();
  const list = h('ul', { class: 'list' }), count = h('p', { class: 'count', role: 'status' }), more = h('button', { class: 'btn ghost more', type: 'button', text: '더 보기' });
  const draw = () => {
    const q = f.q.trim().toLowerCase();
    const hits = d.records.filter(({ data: r }) =>
      (!f.year || String(r.date).startsWith(f.year)) && (!f.kind || r.kind === f.kind) &&
      (!f.show || (f.show === 'hidden') === !!r.hidden) &&
      (!q || [r.title, r.org, ...(r.orgs || []), r.id, r.outlet].some(x => String(x || '').toLowerCase().includes(q))));
    count.textContent = `${hits.length}건`;
    list.replaceChildren(...hits.slice(0, f.n).map(({ data: r }) => h('li', {}, h('a', { class: 'item', href: '#record/' + r.id },
      h('span', { class: 'm', text: `${dot(r.date)} · ${r.kind || ''} · ${r.org || ''}` }),
      h('span', { class: 't' }, r.title || '(제목 없음)', r.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null)))));
    more.hidden = hits.length <= f.n;
  };
  more.addEventListener('click', () => { f.n += 40; draw(); });
  const sel = (key, label, opts) => h('select', { 'aria-label': label, value: f[key], onchange: e => { f[key] = e.target.value; f.n = 40; draw(); } }, opts.map(([v, t]) => h('option', { value: v, text: t })));
  show(
    h('div', { class: 'head' }, h('h1', { text: '기록' }), h('a', { class: 'btn main', href: '#new', text: '새 기록 쓰기' })),
    h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: '제목, 단체, id로 찾기', 'aria-label': '기록 찾기', value: f.q, oninput: e => { f.q = e.target.value; f.n = 40; draw(); } }),
      sel('year', '연도', [['', '모든 연도'], ...years.map(y => [y, y + '년'])]),
      sel('kind', '분류', [['', '모든 분류'], ...KINDS.map(k => [k, k])]),
      sel('show', '공개 상태', [['', '공개·숨김 모두'], ['shown', '공개만'], ['hidden', '숨김만']])),
    count, list, more);
  draw();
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
    w.append(h('p', { class: 'ferr', id, text: p }));
    const inp = w.querySelector('input, select, textarea');
    if (inp) { inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', id); first = first || inp; }
  });
  return first;
}
const RECORD_KEY = { post: 'body', id: null };
const recordKeyOf = p => { const m = String(p).match(/^([a-z_]+)/); return m ? (m[1] in RECORD_KEY ? RECORD_KEY[m[1]] : m[1]) : null; };
const pageKeyOf = p => { const i = String(p).indexOf(': '); return i > 0 ? p.slice(0, i) : null; };

// ---------- 그사이 다른 사람이 고쳤을 때: 최신과 내 수정을 나란히 ----------
function flat(v, pre = '', out = new Map()) {
  if (v && typeof v === 'object') {
    const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v);
    if (!entries.length) out.set(pre, Array.isArray(v) ? '[]' : '{}');
    for (const [k, x] of entries) flat(x, pre === '' ? String(k) : `${pre}.${k}`, out);
  } else out.set(pre, v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));
  return out;
}
const niceKey = k => k.split('.').map(p => /^\d+$/.test(p) ? `${Number(p) + 1}번` : labelOf(p)).join(' › ');
// 내가 바꾼 칸(맨 위 칸 단위)만 최신 내용 위에 다시 얹는다
function reapply(base, mine, latest) {
  const out = clone(latest);
  for (const k of new Set([...Object.keys(base || {}), ...Object.keys(mine || {})])) {
    if (same(base?.[k], mine?.[k])) continue;
    if (mine[k] === undefined) delete out[k]; else out[k] = clone(mine[k]);
  }
  return out;
}
function conflictBox(e, base, mine, { onReapply, onReload }) {
  const latest = e.extra?.latest;
  const kids = [h('b', { text: e.message })];
  if (latest?.data) {
    const a = flat(latest.data), b = flat(mine);
    const keys = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
    kids.push(h('p', { text: '아래는 지금 저장소의 내용과 내가 고친 내용이 다른 칸입니다. "내 수정 다시 얹어 저장"을 누르면 내가 고친 칸만 최신 내용 위에 얹어 저장합니다. 같은 칸을 둘 다 고쳤으면 내 것이 남습니다.' }));
    kids.push(h('div', { class: 'cmp' }, keys.slice(0, 120).map(k => h('div', { class: 'cmp-row' },
      h('div', { class: 'cmp-k', text: niceKey(k) }),
      h('div', { class: 'cmp-a' }, h('span', { class: 'cmp-l', text: '지금 저장소(최신)' }), h('span', { text: a.has(k) ? a.get(k) : '(없음)' })),
      h('div', { class: 'cmp-b' }, h('span', { class: 'cmp-l', text: '내가 고친 것' }), h('span', { text: b.has(k) ? b.get(k) : '(없음)' }))))));
    kids.push(row(
      h('button', { class: 'btn small main', type: 'button', text: '내 수정 다시 얹어 저장', onclick: () => onReapply(reapply(base, mine, latest.data), latest) }),
      h('button', { class: 'btn small ghost', type: 'button', text: '최신으로 새로 불러오기(내 수정 버림)', onclick: onReload })));
  } else kids.push(row(h('button', { class: 'btn small ghost', type: 'button', text: '새로 불러오기', onclick: onReload })));
  return h('div', { class: 'problems conflict', role: 'alert' }, kids);
}

// ---------- 고친 이력과 되돌리기 ----------
function historyBox(path, { current, sha, onReverted }) {
  const list = h('ol', { class: 'hist-list' }), msg = h('div', { 'aria-live': 'polite' });
  const more = h('button', { class: 'btn small ghost', type: 'button', text: '더 보기', hidden: true });
  const body = h('div', { class: 'hist-body', hidden: true }, msg, list, more);
  const toggle = h('button', { class: 'btn small ghost', type: 'button', 'aria-expanded': 'false', text: '고친 이력 보기' });
  let page = 0, loaded = false;
  const loadPage = async () => {
    more.disabled = true;
    try {
      const res = await api('GET', `history?path=${encodeURIComponent(path)}&page=${page + 1}`);
      if (res.demo) { msg.replaceChildren(h('p', { class: 'note demo-note', text: '시안에는 고친 이력이 없습니다. 운영에서는 GitHub 커밋 이력(누가, 언제, 무엇을)이 보이고 지난 판으로 되돌릴 수 있습니다.' })); return; }
      page++;
      if (page === 1 && !res.commits.length) msg.replaceChildren(h('p', { class: 'muted', text: '이력이 없습니다.' }));
      res.commits.forEach((c, i) => list.append(item(c, page === 1 && i === 0)));
      more.hidden = !res.more;
    } catch (e) { msg.replaceChildren(errorBox(e, loadPage)); }
    finally { more.disabled = false; }
  };
  const item = (c, isNow) => {
    const view = h('div', { class: 'hist-view' });
    const look = h('button', { class: 'btn small ghost', type: 'button', text: '이 판 보기' });
    look.addEventListener('click', async () => {
      look.disabled = true;
      try {
        const v = await api('GET', `version?path=${encodeURIComponent(path)}&ref=${c.sha}`);
        view.replaceChildren(h('p', { class: 'small muted', text: '이 판과 지금 사이에 다른 칸입니다(줄 그은 것이 이 판, 칠한 것이 지금).' }), diffTable(v.data, current()));
      } catch (e) { view.replaceChildren(errorBox(e)); }
      finally { look.disabled = false; }
    });
    const direct = S.me.owner || (isAdmin() && !S.me.owner_only?.includes(path));
    const rev = isNow ? null : h('button', { class: 'btn small', type: 'button', text: direct ? '이 판으로 되돌리기' : '이 판으로 되돌리자고 제안' });
    rev?.addEventListener('click', async () => {
      if (S.dirty && !confirm('고친 내용을 버리고 되돌릴까요?')) return;
      if (!confirm(`${when(c.date)} 판으로 되돌릴까요? 지금 내용은 이력에 남습니다.`)) return;
      rev.disabled = true; S.busy++;
      try { onReverted(await api('POST', 'revert', { path, ref: c.sha, sha: sha() })); }
      catch (e) { view.replaceChildren(errorBox(e)); }
      finally { S.busy--; rev.disabled = false; }
    });
    return h('li', {}, h('div', { class: 'hist-m' }, h('span', { text: `${when(c.date)} · ${c.by || '알 수 없음'}` }), isNow ? h('span', { class: 'tag lamp', text: '지금 판' }) : null),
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
  return h('section', { class: 'box hist', 'aria-label': '고친 이력' }, h('h2', { text: '고친 이력' }), h('p', { class: 'small muted', text: '저장할 때마다 GitHub에 남습니다. 지난 판으로 되돌리면 새 저장으로 남습니다.' }), toggle, body);
}

// ---------- 기록 쓰기·고치기 ----------
const FORM_KEYS = new Set(['id', 'date', 'title', 'kind', 'area', 'areas', 'sub', 'org', 'orgs', 'url', 'outlet', 'role', 'press', 'lead', 'post', 'links', 'video', 'photos', 'cover', 'hidden']);
const OPTIONAL = ['areas', 'sub', 'orgs', 'url', 'outlet', 'role', 'press', 'lead', 'links', 'video', 'photos', 'cover'];
async function viewRecord(id) {
  const d = await load();
  // 막 저장한 새 기록은 서버가 돌려준 내용으로 연다(GitHub가 새 파일을 곧바로 내주지 않을 때가 있다)
  if (S.handoff?.data?.id === id) { const f = S.handoff; S.handoff = null; recordForm(f); return; }
  const row0 = d.records.find(r => r.data.id === id);
  if (!row0) { show(back('records', '기록'), problemsBox('기록을 찾지 못했습니다: ' + id)); return; }
  const f = await api('GET', 'file?path=' + encodeURIComponent(row0.path));
  recordForm(f);
}
async function viewNew() {
  await load();
  recordForm(null);
}
// 본문·근거·링크처럼 글 상자로 고치는 칸
function textsOf(r, oldBody) {
  const b = r.post?.body?.length ? r.post : oldBody || null;
  return { body: (b?.body || []).join('\n\n'), result: b?.result || '', sources: (b?.sources || []).join('\n'), links: (r.links || []).map(l => `${l.label} | ${l.url}`).join('\n'), orgs: (r.orgs || []).join(', ') };
}
function recordForm(rec, opts = {}) {
  const d = S.data;
  const key = rec ? 'record/' + rec.data.id : 'new';
  const base = rec ? rec.data : null;
  const fileBody = rec?.old_body || null;
  const r = opts.state ? clone(opts.state.r) : rec ? clone(rec.data) : { date: today(), kind: '활동 소식', area: '공익활동', org: '', title: '' };
  const start = textsOf(base || {}, fileBody);
  const t = opts.state ? clone(opts.state.t) : clone(start);
  const proposal = rec ? !!rec.proposal : !isAdmin();
  S.draft = { key, get: () => ({ sha: rec?.sha || null, base, state: { r, t }, photos: photos.changed() }) };
  const set = (k, v) => { if (v === '' || v == null) delete r[k]; else r[k] = v; markDirty(); };
  const input = (k, props = {}) => h('input', { type: 'text', value: r[k] ?? '', oninput: e => set(k, e.target.value), ...props });
  const select = (k, opts2, empty) => h('select', { value: r[k] ?? '', onchange: e => { set(k, e.target.value); if (k === 'area') drawAreas(); } }, empty !== undefined ? h('option', { value: '', text: empty }) : null, opts2.map(o => Array.isArray(o) ? h('option', { value: o[0], text: o[1] }) : h('option', { value: o, text: o })));
  const text = (k, cls) => h('textarea', { class: cls, value: t[k], oninput: e => { t[k] = e.target.value; markDirty(); } });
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
  const saveBtn = h('button', { class: 'btn main', type: 'button', text: proposal ? '제안 보내기' : '저장' });
  const photos = photoPanel({ r, d, markDirty, site: rec?.site });
  const formEl = h('div', { class: 'form' });

  // 화면 값 → 기록 꼴
  const build = async () => {
    const out = clone(r);
    for (const k of ['title', 'date', 'org', 'url', 'outlet', 'lead', 'video', 'cover']) if (typeof out[k] === 'string') { out[k] = out[k].trim(); if (!out[k]) delete out[k]; }
    if (t.orgs !== start.orgs) { const o = t.orgs.split(/[,，]/).map(s => s.trim()).filter(Boolean); if (o.length) out.orgs = o; else delete out.orgs; }
    if (t.links !== start.links) {
      const l = t.links.split('\n').map(s => s.trim()).filter(Boolean).map(s => { const i = s.lastIndexOf('|'); return i < 0 ? { label: '', url: s } : { label: s.slice(0, i).trim(), url: s.slice(i + 1).trim() }; });
      if (l.length) out.links = l; else delete out.links;
    }
    if (t.body !== start.body || t.result !== start.result || t.sources !== start.sources) {
      const body = t.body.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
      if (body.length) {
        const post = { ...(out.post || {}), body };
        const src = t.sources.split('\n').map(s => s.trim()).filter(Boolean);
        if (src.length) post.sources = src; else delete post.sources;
        if (t.result.trim()) post.result = t.result.trim(); else delete post.result;
        out.post = post;
      } else delete out.post;
    }
    for (const k of OPTIONAL) if (out[k] === '' || (Array.isArray(out[k]) && !out[k].length)) delete out[k];
    if (out.hidden === false && !(base && 'hidden' in base)) delete out.hidden;
    if (!rec && out.date && out.title) return { id: await recordId(out.date, out.title), ...out };
    return out;
  };
  const save = async (over = {}) => {
    if (S.busy) return;
    errBox.replaceChildren();
    main.querySelector(':scope > .saved')?.remove(); // 지난 저장 알림이 새 오류와 함께 남지 않게
    markFields(formEl, [], recordKeyOf);
    const out = over.content || await build();
    const isNew = !rec;
    if (isNew && (!out.date || !out.title)) { errBox.replaceChildren(problemsBox('날짜와 제목을 먼저 적어 주세요.')); return; }
    if (isNew && d.records.some(x => x.data.id === out.id)) { errBox.replaceChildren(problemsBox('같은 날짜와 제목의 기록이 이미 있습니다.', [out.id])); return; }
    const wait = photos.blocker(out.id);
    if (wait) { errBox.replaceChildren(problemsBox(wait)); errBox.scrollIntoView({ block: 'center' }); return; }
    const photoKeys = new Set(d.photos.map(p => `content/photos/${p.key}.json`));
    const local = recordProblems(out, { press: d.press, has: p => p.startsWith('content/photos/') ? photoKeys.has(p) : true });
    if (local.length) {
      errBox.replaceChildren(problemsBox('고칠 곳이 있어 저장하지 않았습니다.', local));
      (markFields(formEl, local, recordKeyOf) || errBox).focus?.();
      errBox.scrollIntoView({ block: 'center' });
      return;
    }
    const path = recordPath(out);
    const sha = over.sha ?? rec?.sha ?? null;
    const body = { path, sha, content: out, ...photos.plan(out.id) };
    if (rec && rec.path !== path) Object.assign(body, { sha: null, oldPath: rec.path, oldSha: sha });
    saveBtn.disabled = true; S.busy++;
    const st = $('.savebar .state'); if (st) st.textContent = '저장하는 중입니다…';
    try {
      const res = await api('POST', 'save', body);
      clean(key);
      if (res.mode !== 'proposed') {
        d.records = d.records.filter(x => x.path !== path && x.path !== rec?.path).concat({ path, sha: res.sha, data: res.row || listRow(out) }).sort(byDate);
        if (res.site && !d.photos.some(p => p.key === res.site.key)) d.photos.push({ key: res.site.key, title: out.title, n: 0, portfolio: false });
      }
      S.busy = 0;
      S.flash = savedNotice(res, isNew ? '새 기록을 저장했습니다.' : '저장했습니다.');
      // 저장한 내용은 서버가 돌려준 것으로 다시 그린다(곧바로 GitHub에서 다시 읽으면 옛 판이 올 수 있다)
      const saved = { path, sha: res.sha, data: res.content || out, proposal, old_body: (res.content || out).post?.body?.length ? null : fileBody, site: res.site };
      if (res.mode === 'proposed') { recordFormAfter(rec, res); return; }
      if (isNew) { S.handoff = saved; go('record/' + out.id); return; }
      recordForm(saved);
      return;
    } catch (e) {
      if (st) st.textContent = '저장하지 못했습니다';
      if (e.status === 409 && rec && !body.oldPath) {
        errBox.replaceChildren(conflictBox(e, base, out, {
          onReapply: (merged, latest) => { S.busy = 0; recordForm({ ...rec, sha: latest.sha, data: latest.data }, { state: { r: merged, t: textsOf(merged, fileBody) }, saveNow: true }); },
          onReload: () => { clean(key); reroute(); }
        }));
      } else {
        errBox.replaceChildren(errorBox(e, () => save(over)));
        if (e.extra?.problems) markFields(formEl, e.extra.problems, recordKeyOf);
      }
      errBox.scrollIntoView({ block: 'center' });
    } finally { if (S.busy) S.busy--; saveBtn.disabled = false; }
  };
  saveBtn.addEventListener('click', () => save());

  formEl.append(
    h('div', { class: 'grid2' },
      field('날짜', input('date', { inputmode: 'numeric', placeholder: '2026-12-21' }), '2026-12-21 또는 2026-12', 'date'),
      field('분류', select('kind', KINDS), null, 'kind')),
    field('제목', input('title'), null, 'title'),
    h('div', { class: 'grid2' },
      field('단체', input('org', { list: 'org-names' }), null, 'org'),
      field('함께 적을 단체', h('input', { type: 'text', value: t.orgs, oninput: e => { t.orgs = e.target.value; markDirty(); } }), '쉼표로 나눠 적습니다', 'orgs')),
    h('datalist', { id: 'org-names' }, orgNames.map(o => h('option', { value: o }))),
    h('div', { class: 'grid2' },
      field('분야', select('area', AREAS), null, 'area'),
      field('외주용역 갈래', select('sub', WORK_SUBS, '없음'), '분야가 외주용역일 때', 'sub')),
    h('div', { class: 'field', 'data-key': 'areas', role: 'group', 'aria-labelledby': 'areas-lab' }, h('span', { class: 'lab', id: 'areas-lab', text: '더 보일 분야' }), areasBox),
    h('div', { class: 'grid2' },
      field('원문 주소', input('url', { type: 'url', placeholder: 'https://' }), null, 'url'),
      field('원문이 실린 매체', input('outlet'), null, 'outlet')),
    h('div', { class: 'grid2' },
      field('맡은 일', select('role', ROLES, '적지 않음'), null, 'role'),
      field('기자 포트폴리오 분류', select('press', d.press, '넣지 않음'), null, 'press')),
    field('첫머리', h('textarea', { value: r.lead || '', oninput: e => { set('lead', e.target.value); countLead(); } }), leadCount, 'lead'),
    field('게시글 본문', text('body', 'tall'), '문단 사이에 빈 줄을 둡니다' + (fileBody && !r.post ? '. 지금 본문은 옛 본문 파일(post-bodies.json)에서 왔습니다. 고치면 이 기록 안에 저장됩니다' : ''), 'body'),
    field('성과', text('result')),
    field('근거 주소', text('sources'), '한 줄에 하나씩'),
    field('관련 링크', text('links'), '한 줄에 "이름 | 주소"', 'links'),
    field('유튜브 영상 주소', input('video', { type: 'url' }), null, 'video'),
    photos.el,
    h('label', { class: 'check', 'data-key': 'hidden' }, h('input', { type: 'checkbox', checked: !!r.hidden, onchange: e => { r.hidden = e.target.checked; markDirty(); } }), '숨기기(사이트에 싣지 않음)'),
    extra.length ? h('p', { class: 'extra', text: '이 화면에 없는 칸은 그대로 둡니다: ' + extra.join(', ') }) : '');

  show(
    back('records', '기록'),
    h('div', { class: 'head' }, h('h1', { text: rec ? '기록 고치기' : '새 기록 쓰기' }), rec ? h('span', { class: 'muted small', text: r.id }) : null),
    opts.state ? null : restoreBanner(key, rec?.sha, dft => recordForm(rec ? { ...rec, sha: dft.sha || rec.sha, data: dft.base || rec.data } : null, { state: dft.state, restored: true })),
    rec && r.hidden ? h('p', { class: 'note', text: '숨긴 기록입니다. 사이트에는 보이지 않습니다.' }) : null,
    errBox, formEl,
    rec ? historyBox(rec.path, { current: () => base, sha: () => rec.sha, onReverted: res => { clean(key); S.flash = savedNotice(res, '되돌렸습니다.'); recordForm(res.mode === 'proposed' ? rec : { ...rec, sha: res.sha, data: res.content, old_body: res.content?.post?.body?.length ? null : fileBody }); } }) : null,
    rec ? h('p', {}, h('a', { href: '#sns/' + r.id, text: '이 기록으로 SNS 제안 받기 →' })) : null,
    h('div', { class: 'savebar' }, h('div', { class: 'savebar-in' }, h('span', { class: 'state', role: 'status', text: proposal ? '저장하면 편집 제안이 됩니다' : '' }), saveBtn)));
  if (opts.restored || opts.saveNow) markDirty();
  if (opts.saveNow) save();
}
// 제안을 보낸 뒤: 화면은 지금 사이트의 판(새 기록이면 빈 양식)으로 돌아가고 알림이 남는다
function recordFormAfter(rec, res) {
  S.flash = savedNotice(res);
  recordForm(rec);
}

// ---------- 사진: 표지 한 장과 사진 현장(여러 장, 캡션) ----------
// 사진은 고르는 즉시 브라우저에서 줄여 올리고(서버는 커밋 없이 보관만), 저장을 누르면 기록과 함께 커밋 하나로 들어간다
function photoPanel({ r, d, markDirty, site: pre }) {
  const cover = { item: null };
  const site = { key: r.photos || null, sha: null, items: [], loaded: !r.photos, changed: false, error: null };
  let queue = Promise.resolve();
  const busy = () => [cover.item, ...site.items].some(it => it && (it.status === 'reading' || it.status === 'uploading'));
  const failed = () => [cover.item, ...site.items].filter(it => it?.status === 'failed');
  const sync = () => { S.uploading = busy(); };

  async function process(it, kind) {
    it.status = it.set ? 'uploading' : 'reading'; it.error = null; it.progress = 0; draw(); sync();
    try {
      if (!it.set) {
        const bmp = await openPhoto(it.file);
        try { it.set = await makeSet(kind, bmp); } finally { bmp.close?.(); }
        it.preview = URL.createObjectURL(it.set.preview);
        it.status = 'uploading'; draw();
      }
      const res = await upload({ kind, name: it.file.name, files: it.set.files }, p => { it.progress = p; drawBar(it); });
      it.ticket = res.ticket; it.status = 'done'; it.set.files = null;
    } catch (e) {
      it.status = 'failed';
      it.error = e.status === 401 ? LOGIN_MSG : e.message || '올리지 못했습니다.';
      if (e.extra?.problems?.length) it.error += ' ' + e.extra.problems.join(' / ');
    }
    draw(); sync();
  }
  const enqueue = (it, kind) => { queue = queue.then(() => process(it, kind)); };
  const bar = it => h('div', { class: 'bar', role: 'progressbar', 'aria-label': `${it.file?.name || '사진'} 올리기`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round((it.progress || 0) * 100)) }, h('span', { 'data-bar': '1' }));
  const drawBar = it => { const b = it.el?.querySelector('.bar'); if (!b) return; b.setAttribute('aria-valuenow', String(Math.round(it.progress * 100))); b.firstChild.style.width = `${Math.round(it.progress * 100)}%`; };
  const stateLine = (it, kind) => {
    if (it.status === 'reading') return h('p', { class: 'small muted', text: '사진을 줄이는 중입니다…' });
    if (it.status === 'uploading') return [h('p', { class: 'small muted', text: '올리는 중입니다…' }), bar(it)];
    if (it.status === 'failed') return h('div', { class: 'ferr-box', role: 'alert' }, h('p', { class: 'small', text: it.error }), it.set || it.file ? h('button', { class: 'btn small', type: 'button', text: '다시 올리기', onclick: () => enqueue(it, kind) }) : null);
    if (it.status === 'done') return h('p', { class: 'small ok-text', text: '올렸습니다. 저장하면 기록과 함께 들어갑니다.' });
    return null;
  };

  // 표지
  const coverBox = h('div', { class: 'ph-cover' });
  const pickCover = h('input', { type: 'file', accept: 'image/*', class: 'vh', onchange: e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; cover.item = { file: f, status: 'new' }; markDirty(); enqueue(cover.item, 'cover'); } });
  const coverName = h('input', { type: 'text', value: r.cover || '', placeholder: 'img/rec/2026-12-15-164baf', oninput: e => { const v = e.target.value.trim(); if (v) r.cover = v; else delete r.cover; markDirty(); draw(); } });
  // 사진 현장
  const siteBox = h('div', { class: 'ph-site' });
  const pickSite = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'vh', onchange: e => { const fs = [...(e.target.files || [])]; e.target.value = ''; addFiles(fs); } });
  const siteSel = h('select', { value: r.photos || '', onchange: e => changeSite(e.target.value) }, h('option', { value: '', text: '없음' }), d.photos.map(p => h('option', { value: p.key, text: `${p.title || p.key} (${p.key})` })));
  const msg = h('p', { class: 'small', role: 'status' });

  function addFiles(fs) {
    if (!fs.length) return;
    if (site.items.length + fs.length > 60) { msg.textContent = '사진 현장 하나에는 60장까지 넣습니다.'; return; }
    for (const f of fs) { const it = { file: f, caption: '', status: 'new' }; site.items.push(it); enqueue(it, 'photo'); }
    site.changed = true; markDirty(); draw();
  }
  async function loadSite(key, f) {
    site.key = key || null; site.sha = null; site.items = []; site.changed = false; site.error = null; site.loaded = !key;
    draw();
    if (!key) return;
    try {
      f = f || await api('GET', 'file?path=' + encodeURIComponent(`content/photos/${key}.json`));
      site.sha = f.sha;
      site.items = (f.data.images || []).map(im => ({ id: String(im.id), caption: im.caption || '', status: 'existing' }));
    } catch (e) { site.error = e; }
    site.loaded = true; draw();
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
    const pic = it.preview ? h('img', { src: it.preview, alt: `${name} 미리보기` }) : it.id ? siteImg(`photos/${site.key}/${it.id}-480.webp`, `${name}(${it.id})`) : h('div', { class: 'ph-wait', text: '사진' });
    const cap = h('textarea', { rows: 2, maxlength: String(CAPTION_MAX), value: it.caption, placeholder: '캡션(나중에 채워도 됩니다)', oninput: e => { it.caption = e.target.value; site.changed = true; markDirty(); } });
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
      c?.preview ? h('img', { class: 'cover', src: c.preview, alt: '새 표지 사진 미리보기' }) : r.cover ? siteImg(`${r.cover}-480.webp`, '지금 표지 그림') : h('p', { class: 'small muted', text: '표지 그림이 없습니다.' }),
      c ? stateLine(c, 'cover') : null,
      row(h('label', { class: 'btn small ghost file-btn' }, c ? '다른 사진으로 바꾸기' : '새 표지 사진 고르기', pickCover),
        c && c.status !== 'uploading' && c.status !== 'reading' ? h('button', { class: 'btn small ghost', type: 'button', text: '새 표지 취소', onclick: () => { cover.item = null; draw(); sync(); } }) : null)
    ].flat().filter(Boolean));
    // 사진 현장
    const kids = [];
    if (!site.loaded) kids.push(h('p', { class: 'small muted', text: '사진 현장을 불러오는 중입니다…' }));
    else if (site.error) kids.push(errorBox(site.error, () => loadSite(site.key)));
    else {
      if (!site.key && !site.items.length) kids.push(h('p', { class: 'small muted', text: '사진을 더하면 이 기록의 사진 현장이 새로 생깁니다. 게시글 안에 모아 보입니다.' }));
      if (site.items.length) kids.push(h('ol', { class: 'ph-list' }, site.items.map(drawItem)));
      const fails = site.items.filter(it => it.status === 'failed');
      kids.push(row(h('label', { class: 'btn small ghost file-btn' }, '사진 더하기(여러 장)', pickSite),
        fails.length ? h('button', { class: 'btn small', type: 'button', text: `실패한 ${fails.length}장만 다시 올리기`, onclick: () => fails.forEach(it => (it.set || it.file) && enqueue(it, 'photo')) }) : null));
      const empty = site.items.filter(it => !String(it.caption || '').trim()).length;
      if (site.items.length) kids.push(h('p', { class: 'small muted', text: `${site.items.length}장${empty ? ` · 캡션이 빈 사진 ${empty}장` : ''}. 순서대로 사이트에 실립니다.` }));
    }
    siteBox.replaceChildren(...kids);
  }
  const el = h('section', { class: 'box photos', 'aria-labelledby': 'photos-h' },
    h('h2', { id: 'photos-h', text: '사진' }),
    h('p', { class: 'small muted', text: `사진 한 장은 5MB까지 고릅니다. 브라우저에서 사이트 크기로 줄여 올립니다(방향도 바로 세웁니다).${DEMO ? ' 시안에서는 사진이 이 브라우저에만 남습니다.' : ''}` }),
    h('div', { class: 'field', 'data-key': 'cover' }, h('h3', { text: '표지 사진' }), coverBox,
      h('label', { class: 'small-label' }, '표지 그림 이름', h('span', { class: 'hint', text: '사이트 안 그림 이름(뒤의 -480.webp는 빼고). 새 사진을 고르면 저장할 때 정해집니다' }), coverName)),
    h('div', { class: 'field', 'data-key': 'photos' }, h('h3', { text: '사진 현장' }),
      h('label', { class: 'small-label' }, '이어 붙일 사진 현장', siteSel), siteBox, msg));
  draw();
  if (r.photos) loadSite(r.photos, pre?.key === r.photos && pre.data ? pre : null);
  return {
    el,
    changed: () => !!cover.item || site.changed,
    blocker(id) {
      if (busy()) return '사진을 올리는 중입니다. 다 올라간 뒤 저장해 주세요.';
      if (failed().length) return '올리지 못한 사진이 있습니다. "다시 올리기"를 누르거나 그 사진을 빼 주세요.';
      if (site.changed && !site.items.length && site.key) return '사진이 한 장도 없습니다. 사진을 모두 빼려면 위 "이어 붙일 사진 현장"을 "없음"으로 고르세요.';
      if (site.changed && !site.key && id && d.photos.some(p => p.key === recordSiteKey(id))) return `이 기록의 사진 현장(${recordSiteKey(id)})이 이미 있습니다. 위 "이어 붙일 사진 현장"에서 고른 뒤 사진을 더해 주세요.`;
      return null;
    },
    plan(id) {
      const out = {};
      if (cover.item?.status === 'done') out.cover = cover.item.ticket;
      if (site.changed && site.items.length) out.site = { key: site.key || recordSiteKey(id), sha: site.sha || null, images: site.items.map(it => ({ ...(it.id ? { id: it.id } : { ticket: it.ticket }), caption: String(it.caption || '').trim() })) };
      return out;
    }
  };
}

// ---------- 쪽 글 ----------
async function viewPages() {
  const d = await load();
  show(
    h('div', { class: 'head' }, h('h1', { text: '쪽 글' })),
    h('p', { class: 'muted', text: '사이트 여러 쪽에 나오는 글입니다. 고칠 쪽을 고르세요.' }),
    h('ul', { class: 'list' }, Object.entries(PAGE_FILES).filter(([n]) => d.files[n]).map(([n, label]) => h('li', {}, h('a', { class: 'item', href: '#page/' + n }, h('span', { class: 't' }, label, S.me.owner_only?.includes(`content/${n}.json`) ? h('span', { class: 'tag', text: '주인만 바로 저장' }) : null), h('span', { class: 'm', text: `content/${n}.json` }))))));
}
const LABELS = {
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
  photos: '사진 현장', cover: '표지 그림', areas: '더 보일 분야', sub: '외주용역 갈래', id: 'id'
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
async function viewPage(name) {
  const d = await load();
  const meta = d.files[name];
  if (!meta) { show(back('pages', '쪽 글'), problemsBox('없는 쪽입니다: ' + name)); return; }
  const f = await api('GET', 'file?path=' + encodeURIComponent(meta.path));
  pageForm(name, { ...f, label: meta.label });
}
function pageForm(name, f, opts = {}) {
  const key = 'page/' + name;
  const draft = opts.state ? clone(opts.state) : clone(f.data);
  S.draft = { key, get: () => ({ sha: f.sha, base: f.data, state: draft }) };
  const ctx = { open: new Set(), errors: new Map(), dirty: markDirty };
  const form = h('div', { class: 'form' });
  const errBox = h('div');
  ctx.render = () => { const y = window.scrollY; form.replaceChildren(...fieldsOf(draft, '', ctx)); window.scrollTo(0, y); };
  ctx.render();
  const proposal = !!f.proposal;
  const saveBtn = h('button', { class: 'btn main', type: 'button', text: proposal ? '제안 보내기' : '저장' });
  const showProblems = list => {
    ctx.errors = new Map(list.map(p => [pageKeyOf(p), p]).filter(([k]) => k));
    for (const k of ctx.errors.keys()) for (let i = 0; i < k.length; i++) if (k[i] === ']') ctx.open.add(k.slice(0, i + 1));
    ctx.render();
    return markFields(form, list, pageKeyOf);
  };
  const save = async (over = {}) => {
    if (S.busy) return;
    errBox.replaceChildren();
    main.querySelector(':scope > .saved')?.remove();
    const content = over.content || draft;
    const local = pageProblems(f.data, content).problems;
    if (local.length) { errBox.replaceChildren(problemsBox('고칠 곳이 있어 저장하지 않았습니다.', local)); showProblems(local)?.focus(); return; }
    saveBtn.disabled = true; S.busy++;
    const st = $('.savebar .state'); if (st) st.textContent = '저장하는 중입니다…';
    try {
      const res = await api('POST', 'save', { path: f.path, sha: over.sha || f.sha, content });
      clean(key);
      S.busy = 0;
      S.flash = savedNotice(res);
      pageForm(name, res.mode === 'proposed' ? f : { ...f, sha: res.sha, data: res.content || content });
    } catch (e) {
      if (st) st.textContent = '저장하지 못했습니다';
      if (e.status === 409) {
        errBox.replaceChildren(conflictBox(e, f.data, content, {
          onReapply: (merged, latest) => { S.busy = 0; pageForm(name, { ...f, sha: latest.sha, data: latest.data }, { state: merged, saveNow: true }); },
          onReload: () => { clean(key); reroute(); }
        }));
      } else {
        errBox.replaceChildren(errorBox(e, () => save(over)));
        if (e.extra?.problems) showProblems(e.extra.problems);
      }
      errBox.scrollIntoView({ block: 'center' });
    } finally { if (S.busy) S.busy--; saveBtn.disabled = false; }
  };
  saveBtn.addEventListener('click', () => save());
  show(
    back('pages', '쪽 글'),
    h('div', { class: 'head' }, h('h1', { text: f.label || PAGE_FILES[name] || name }), h('span', { class: 'muted small', text: f.path })),
    opts.state ? null : restoreBanner(key, f.sha, dft => pageForm(name, { ...f, sha: dft.sha || f.sha, data: dft.base || f.data }, { state: dft.state, restored: true })),
    proposal && isAdmin() ? h('p', { class: 'note', text: '후원 계좌와 연락처가 든 쪽이라 사이트 주인(차종관 님)만 바로 저장합니다. 저장하면 편집 제안이 되고 주인이 승인합니다.' }) : null,
    h('p', { class: 'note', text: '칸을 지우거나 새로 만들지는 못합니다. 목록 항목은 더하거나 빼고 순서도 바꿉니다. 작업 메모 칸은 화면에 없고 그대로 남습니다.' }),
    errBox, form,
    historyBox(f.path, { current: () => f.data, sha: () => f.sha, onReverted: res => { clean(key); S.flash = savedNotice(res, '되돌렸습니다.'); pageForm(name, res.mode === 'proposed' ? f : { ...f, sha: res.sha, data: res.content }); } }),
    h('div', { class: 'savebar' }, h('div', { class: 'savebar-in' }, h('span', { class: 'state', role: 'status', text: proposal ? '저장하면 편집 제안이 됩니다' : '' }), saveBtn)));
  if (opts.restored || opts.saveNow) markDirty();
  if (opts.saveNow) save();
}
// 칸 경로는 서버 검사(pageProblems)와 같은 꼴: chapters[2].title (목록 번호는 1부터)
function fieldsOf(obj, path, ctx) {
  return Object.entries(obj).filter(([k]) => !hiddenField(k)).map(([k, v]) => valueField(obj, k, v, path ? path + '.' + k : k, ctx, labelOf(k)));
}
function primInput(parent, key, v, label, path) {
  if (typeof v === 'boolean') return h('label', { class: 'check', 'data-key': path }, h('input', { type: 'checkbox', checked: v, onchange: e => { parent[key] = e.target.checked; markDirty(); } }), label);
  if (typeof v === 'number') return field(label, h('input', { type: 'number', value: String(v), oninput: e => { parent[key] = Number(e.target.value) || 0; markDirty(); } }), null, path);
  const s = v ?? '';
  const long = s.length > 60 || s.includes('\n');
  const img = h('img', { class: 'cover', alt: '', hidden: !IMG.test(s), src: IMG.test(s) ? '../' + s : null });
  const onInput = e => { const x = e.target.value; parent[key] = v === null && x === '' ? null : x; img.hidden = !IMG.test(x); if (IMG.test(x)) img.src = '../' + x; markDirty(); };
  const el = long ? h('textarea', { value: s, oninput: onInput, rows: Math.min(10, Math.ceil(s.length / 40) + 1) }) : h('input', { type: 'text', value: s, oninput: onInput });
  return field(label, h('div', {}, el, IMG.test(s) || /img|portrait|photo/i.test(String(key)) ? img : null), null, path);
}
function valueField(parent, key, v, path, ctx, label) {
  const k = kindOf(v);
  if (k === 'array') return arrayField(parent, key, v, path, ctx, label);
  if (k === 'object') return h('fieldset', { 'data-key': path }, h('legend', { text: label }), fieldsOf(v, path, ctx));
  return primInput(parent, key, v, label, path);
}
function arrayField(parent, key, arr, path, ctx, label) {
  const tools = i => h('span', { class: 'it-tools' },
    h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 위로`, text: '↑', disabled: i === 0, onclick: e => { e.preventDefault(); [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; ctx.dirty(); ctx.render(); } }),
    h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 아래로`, text: '↓', disabled: i === arr.length - 1, onclick: e => { e.preventDefault(); [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; ctx.dirty(); ctx.render(); } }),
    h('button', { type: 'button', 'aria-label': `${label} ${i + 1}번 빼기`, text: '빼기', onclick: e => { e.preventDefault(); if (confirm(`${itemName(arr[i], i)} 항목을 뺄까요?`)) { arr.splice(i, 1); ctx.dirty(); ctx.render(); } } }));
  const lazy = arr.length > 6;
  const items = arr.map((x, i) => {
    const kx = kindOf(x);
    const id = `${path}[${i + 1}]`;
    if (kx === 'string' || kx === 'null' || kx === 'number') {
      const s = String(x ?? '');
      const onInput = e => { arr[i] = kx === 'number' ? Number(e.target.value) || 0 : e.target.value; ctx.dirty(); };
      return h('div', { class: 'str', 'data-key': id }, s.length > 50 ? h('textarea', { value: s, oninput: onInput, rows: Math.min(8, Math.ceil(s.length / 40) + 1), 'aria-label': `${label} ${i + 1}` }) : h('input', { type: 'text', value: s, oninput: onInput, 'aria-label': `${label} ${i + 1}` }), tools(i));
    }
    const inner = () => kx === 'object' ? fieldsOf(x, id, ctx) : [valueField(arr, i, x, id, ctx, `${label} ${i + 1}`)];
    const head = h('div', { class: 'it-head' }, h('b', {}, itemName(x, i), x?.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null), tools(i));
    if (!lazy) return h('div', { class: 'it', 'data-key': id }, head, inner());
    const det = h('details', { class: 'it', 'data-key': id, open: ctx.open.has(id) }, h('summary', {}, h('b', {}, itemName(x, i), x?.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null)));
    let filled = false;
    const fill = () => { if (filled) return; filled = true; det.append(h('div', { class: 'it-head' }, h('span'), tools(i)), ...inner()); };
    if (ctx.open.has(id)) fill();
    det.addEventListener('toggle', () => { if (det.open) { ctx.open.add(id); fill(); } else ctx.open.delete(id); });
    return det;
  });
  const add = h('button', { class: 'btn ghost small', type: 'button', text: '+ 항목 더하기', onclick: () => { arr.push(blank(arr.find(x => x !== null) ?? '')); ctx.open.add(`${path}[${arr.length}]`); ctx.dirty(); ctx.render(); } });
  return h('div', { class: 'arr', 'data-key': path }, h('span', { class: 'lab', text: `${label} (${arr.length})` }), items, add);
}

// ---------- SNS 제안 ----------
const hasPage = (r, b) => !!(b?.body?.length || r.video || r.photos || r.links?.length || (['기사', '언론보도', '사진'].includes(r.kind) && (r.url || r.lead)));
const siteBase = () => DEMO ? new URL('../', location.href).href.replace(/\/$/, '') : String(S.me.site || location.origin).replace(/\/$/, '');
async function viewSns(id) {
  const d = await load();
  if (id) return snsRecord(d, id);
  const list = h('ul', { class: 'list' });
  const draw = () => {
    const q = S.snsQ.trim().toLowerCase();
    const hits = d.records.filter(({ data: r }) => !q || [r.title, r.org, r.id].some(x => String(x || '').toLowerCase().includes(q))).slice(0, 30);
    list.replaceChildren(...hits.map(({ data: r }) => h('li', {}, h('a', { class: 'item', href: '#sns/' + r.id }, h('span', { class: 'm', text: `${dot(r.date)} · ${r.org || ''}` }), h('span', { class: 't' }, r.title, r.hidden ? h('span', { class: 'tag hid', text: '숨김' }) : null)))));
  };
  const ex = DEMO ? demoBase?.sns_example : null;
  show(
    h('div', { class: 'head' }, h('h1', { text: 'SNS 제안' })),
    h('p', {}, '기록을 고르면 채널마다 올릴 글, 해시태그, 사진, 주의할 점을 제안합니다. 글은 복사해서 직접 올립니다. 자동으로 올리지는 않습니다.'),
    S.me.limits ? h('p', { class: 'muted small', text: `AI 제안은 사람마다 하루 ${S.me.limits.sns_per_day}번까지 받습니다(한국 시간 0시에 다시 셉니다).` }) : null,
    DEMO && ex ? h('p', { class: 'note' }, '시안에는 예시가 한 건 있습니다: ', h('a', { href: '#sns/' + ex.id, text: ex.title })) : null,
    h('input', { type: 'search', placeholder: '기록 제목, 단체, id로 찾기', 'aria-label': '기록 찾기', value: S.snsQ, oninput: e => { S.snsQ = e.target.value; draw(); } }),
    list);
  draw();
}
async function snsRecord(d, id) {
  const row0 = d.records.find(x => x.data.id === id);
  if (!row0) { show(back('sns', 'SNS 제안'), problemsBox('기록을 찾지 못했습니다: ' + id)); return; }
  const f = await api('GET', 'file?path=' + encodeURIComponent(row0.path));
  const r = f.data;
  const b = r.post?.body?.length ? r.post : f.old_body || null;
  const link = hasPage(r, b) ? `${siteBase()}/news/${r.id}/` : safeUrl(r.url);
  const plain = [r.title, b?.body?.[0] || r.lead || '', link].filter(Boolean).join('\n\n');
  const out = h('div', { 'aria-live': 'polite' });
  const ask = h('button', { class: 'btn main', type: 'button', text: 'AI 제안 받기' });
  const noKey = !DEMO && !S.me.features?.ai;
  if (noKey) ask.disabled = true;
  const run = async () => {
    ask.disabled = true;
    out.replaceChildren(h('p', { class: 'muted', text: 'AI가 기록을 읽고 제안을 쓰는 중입니다. 1분쯤 걸리기도 합니다…' }));
    try { out.replaceChildren(...snsResult(await api('POST', 'sns', { id }))); }
    catch (e) { out.replaceChildren(errorBox(e, run)); if (e.extra?.demo_only) out.append(h('p', {}, h('a', { href: '#sns/' + e.extra.demo_only, text: '예시 기록 보기 →' }))); }
    finally { ask.disabled = noKey; }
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
      c.link ? h('p', { class: 'small' }, h('b', { text: '주소 ' }), safeUrl(c.link) ? h('a', { href: c.link, target: '_blank', rel: 'noopener', text: c.link }) : c.link) : null,
      c.cautions?.length ? h('div', {}, h('b', { class: 'small', text: '주의할 점' }), h('ul', {}, c.cautions.map(x => h('li', { text: x })))) : null));
  }
  if (Object.keys(photos).length) kids.push(h('p', { class: 'small muted' }, '사진 번호: ', Object.values(photos).map(p => `${p.n}. ${p.label}`).join(' · ')));
  if (res.model) kids.push(h('p', { class: 'small muted', text: `만든 모델: ${res.model}. 사실이 맞는지 확인한 뒤 올려 주세요.` }));
  if (typeof res.left === 'number') kids.push(h('p', { class: 'small muted', text: `오늘 남은 AI 제안: ${res.left}번` }));
  return kids;
}

// ---------- 편집 제안 ----------
async function viewProposals() {
  const list = h('ul', { class: 'list' }), count = h('p', { class: 'count', role: 'status' }), msg = h('div');
  const more = h('button', { class: 'btn ghost more', type: 'button', text: '더 보기', hidden: true });
  let page = 0;
  const next = async () => {
    more.disabled = true; msg.replaceChildren();
    try {
      const res = await api('GET', 'proposals?page=' + (page + 1));
      page++;
      list.append(...(res.proposals || []).map(p => h('li', {}, h('a', { class: 'item', href: '#proposal/' + p.branch },
        h('span', { class: 'm', text: `${p.at ? dot(p.at.slice(0, 10)) : ''} · ${p.by?.name || p.by?.email || ''} · 파일 ${p.files.length}개` }),
        h('span', { class: 't', text: p.title || p.branch })))));
      if (isAdmin()) count.textContent = `기다리는 제안 ${res.total ?? list.children.length}건`;
      if (!list.children.length) msg.replaceChildren(h('p', { text: '지금 기다리는 제안이 없습니다.' }));
      more.hidden = !res.more;
    } catch (e) { msg.replaceChildren(errorBox(e, next)); }
    finally { more.disabled = false; }
  };
  more.addEventListener('click', next);
  show(
    h('div', { class: 'head' }, h('h1', { text: '편집 제안' })),
    h('p', { class: 'muted', text: isAdmin() ? '편집자가 보낸 제안입니다. 열어서 바뀐 곳을 보고 승인하거나 거절합니다.' : '내가 보낸 제안입니다. 관리자가 승인하면 사이트에 실립니다.' }),
    DEMO ? h('p', { class: 'note', text: '시안에서는 제안이 쌓이지 않습니다. 정식 운영에서는 편집자가 저장한 내용이 여기에 모입니다.' }) : null,
    count, list, msg, more);
  await next();
}
function diffTable(before, after) {
  const a = flat(before || {}), b = flat(after || {});
  const keys = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) !== b.get(k));
  if (!keys.length) return h('p', { class: 'muted', text: '바뀐 칸이 없습니다.' });
  return h('table', { class: 'diff' }, h('tbody', {}, keys.slice(0, 200).map(k => h('tr', {}, h('th', { text: niceKey(k) }), h('td', {},
    a.has(k) ? h('del', { text: a.get(k) }) : null, a.has(k) && b.has(k) ? h('br') : null, b.has(k) ? h('ins', { text: b.get(k) }) : null)))));
}
async function viewProposal(branch) {
  const p = await api('GET', 'proposal?branch=' + encodeURIComponent(branch));
  const errBox = h('div');
  const mine = p.by?.email === S.me.email;
  const ownerBlock = p.owner_only && !S.me.owner;
  const act = async (btn, route, done) => {
    if (S.busy) return;
    errBox.replaceChildren(); btn.disabled = true; S.busy++;
    try {
      const res = await api('POST', route, { branch });
      S.data = null; S.busy = 0;
      S.flash = route === 'proposal/approve' ? savedNotice(res, done) : h('div', { class: 'saved', role: 'status' }, h('b', { text: done }));
      go('proposals');
    } catch (e) { errBox.replaceChildren(errorBox(e, () => act(btn, route, done))); errBox.scrollIntoView({ block: 'center' }); }
    finally { if (S.busy) S.busy--; btn.disabled = false; }
  };
  const approve = isAdmin() ? h('button', { class: 'btn main', type: 'button', text: '승인해 사이트에 싣기', disabled: ownerBlock }) : null;
  approve?.addEventListener('click', () => confirm('이 제안을 사이트에 실을까요?') && act(approve, 'proposal/approve', '승인했습니다.'));
  const reject = isAdmin() || mine ? h('button', { class: 'btn bad', type: 'button', text: isAdmin() && !mine ? '거절' : '제안 거두기' }) : null;
  reject?.addEventListener('click', () => confirm('이 제안을 지울까요?') && act(reject, 'proposal/reject', '제안을 지웠습니다.'));
  show(
    back('proposals', '편집 제안'),
    h('div', { class: 'head' }, h('h1', { text: p.title || branch })),
    h('p', { class: 'muted small', text: `${p.by?.name || ''} ${p.by?.email ? '<' + p.by.email + '>' : ''} · ${p.at ? when(p.at) : ''}` }),
    p.behind ? h('p', { class: 'note', text: '이 제안을 만든 뒤 사이트 내용이 바뀌었습니다. 그사이 같은 칸이 고쳐졌다면 승인되지 않습니다.' }) : null,
    ownerBlock ? h('p', { class: 'note', text: '후원 계좌나 연락처가 든 제안이라 사이트 주인(차종관 님)만 승인합니다.' }) : null,
    errBox,
    (p.changes || []).map(c => h('div', { class: 'box' }, h('h2', { text: c.path }), h('p', { class: 'muted small', text: { added: '새 파일', removed: '지운 파일', modified: '고친 파일', renamed: '옮긴 파일' }[c.status] || c.status }), c.allowed ? diffTable(c.before, c.after) : problemsBox('관리자 페이지로 고칠 수 없는 파일입니다.'))),
    p.images?.length ? h('div', { class: 'box' }, h('h2', { text: `올린 사진 ${p.images.length}장` }),
      h('ul', { class: 'thumbs' }, p.images.map(im => h('li', {}, h('img', { src: `api/raw?ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(im.path)}`, alt: im.path, loading: 'lazy' }), h('span', { class: 'small muted', text: im.path.replace(/^public\//, '') }))))) : null,
    row(approve, reject));
}

// ---------- 사람과 권한 ----------
async function viewPeople() {
  const res = await api('GET', 'people');
  const errBox = h('div');
  const form = h('div', { class: 'box soft mt' });
  const send = async (btn, route, body) => {
    if (S.busy) return;
    errBox.replaceChildren(); markFields(form, [], p => p.split(':')[0]);
    if (btn) btn.disabled = true; S.busy++;
    try { await api('POST', route, body); S.busy = 0; toast('바꿨습니다.'); viewPeople(); }
    catch (e) { errBox.replaceChildren(errorBox(e)); if (e.extra?.problems) (markFields(form, e.extra.problems, p => p.split(':')[0]))?.focus(); }
    finally { if (S.busy) S.busy--; if (btn) btn.disabled = false; }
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
async function viewBackup() {
  const dl = h('button', { class: 'btn main', type: 'button', text: '사이트 전체 JSON 받기' });
  const dlMsg = h('div', { 'aria-live': 'polite' });
  const getAll = async () => {
    dl.disabled = true; dlMsg.replaceChildren(h('p', { class: 'muted small', text: '모으는 중입니다. 1분쯤 걸릴 수 있습니다…' }));
    try {
      if (DEMO) {
        const d = await load();
        const o = overlay();
        const recs = [...demoRecords(o).values()].map(r => r.data);
        const out = { _안내: '시안 데모에서 받은 자료입니다. 공개된 내용만 들어 있고 이 브라우저에서 고친 내용이 반영되어 있습니다.', exported_at: new Date().toISOString(), pages: Object.fromEntries(Object.entries(demoBase.files).map(([k, v]) => [k, o.files?.[k] || v.data])), records: recs, photos: d.photos };
        download(`chajonggwan-site-demo-${today()}.json`, JSON.stringify(out, null, 2));
      } else {
        let r;
        try { r = await fetch('api/export', { credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' } }); }
        catch { throw new ApiError(0, NET_MSG); }
        if (r.type === 'opaqueredirect') throw new ApiError(401, LOGIN_MSG);
        const ctype = r.headers.get('content-type') || '';
        if (!r.ok || !ctype.includes('json')) readReply(r.status, ctype, await r.text().catch(() => ''));
        const name = (r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || `chajonggwan-site-${today()}.json`;
        download(name, await r.text());
      }
      dlMsg.replaceChildren();
      toast('JSON 파일을 받았습니다.');
    } catch (e) { dlMsg.replaceChildren(errorBox(e, getAll)); }
    finally { dl.disabled = false; }
  };
  dl.addEventListener('click', getAll);
  const runsBox = h('div', { 'aria-live': 'polite' }, h('p', { class: 'muted', text: '불러오는 중입니다…' }));
  const now = h('button', { class: 'btn', type: 'button', text: '지금 드라이브에 백업' });
  const nowMsg = h('div', { 'aria-live': 'polite' });
  now.addEventListener('click', async () => {
    now.disabled = true; nowMsg.replaceChildren();
    try { await api('POST', 'backup', {}); toast('백업을 시작했습니다. 몇 분 뒤 이 화면을 새로 고쳐 결과를 보세요.'); }
    catch (e) { nowMsg.replaceChildren(errorBox(e)); }
    finally { now.disabled = false; }
  });
  show(
    h('div', { class: 'head' }, h('h1', { text: '백업' })),
    h('div', { class: 'box' }, h('h2', { text: '사이트 내용 한 파일로 받기' }),
      h('p', {}, DEMO ? '시안에서는 공개된 내용과 이 브라우저에서 고친 내용만 담깁니다.' : '숨긴 기록과 남긴 말 원문까지 모든 내용을 JSON 한 파일로 받습니다. 공개된 곳에 올리지 마세요. 사진 원본은 아래 드라이브 백업에 있습니다.'),
      dl, dlMsg),
    h('div', { class: 'box' }, h('h2', { text: '구글 드라이브 주간 백업' }),
      h('p', {}, '매주 월요일 새벽 3시에 사진까지 묶어 드라이브에 올립니다. 최근 다섯 번의 결과입니다.'),
      runsBox, DEMO ? null : now, nowMsg));
  try {
    const res = await api('GET', 'backup');
    if (res.demo) { runsBox.replaceChildren(h('p', { class: 'note', text: '시안에서는 백업 기록이 보이지 않습니다. 정식 운영에서는 여기서 결과를 보고 "지금 드라이브에 백업"을 누릅니다.' })); return; }
    const word = r => r.status !== 'completed' ? '진행 중' : r.conclusion === 'success' ? '성공' : r.conclusion === 'failure' ? '실패' : r.conclusion || '끝남';
    runsBox.replaceChildren(res.runs.length ? h('ul', { class: 'list' }, res.runs.map(r => h('li', { class: 'item' },
      h('span', { class: 't' }, `${(r.created_at || '').slice(0, 16).replace('T', ' ')} `, h('span', { class: 'tag' + (word(r) === '실패' ? ' hid' : ''), text: word(r) })),
      h('span', { class: 'm' }, r.event === 'schedule' ? '주간 자동' : '직접 실행', r.url ? ' · ' : '', r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener', text: '기록 보기' }) : null)))) : h('p', { text: '아직 백업 기록이 없습니다.' }));
  } catch (e) { runsBox.replaceChildren(errorBox(e)); }
}

start();
