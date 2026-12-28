// 올린 사진을 이 브라우저의 IndexedDB에 둔다(localStorage는 5MB 안팎이라 사진 몇 장이면 찬다).
//   pics:  쪽 글·본문에 새로 올렸고 아직 저장하지 않은 사진. 이름(img/up/…) → { who, at, ticket, blobs: { full, w960, w480 } }
//          자동 보관한 글을 되살릴 때 사진도 함께 되살리고, 표(ticket)가 하루를 넘겼으면 여기 있는 그림으로 다시 올린다
//   files: 시안에서 저장한 그림. 저장소 경로(public/…) → Blob. 내려받기 파일에 담는다
//   base:  시안에서 처음 고칠 때의 글. 저장소 경로 → { data, from }. 원본이 그사이 바뀌었는지 가리는 데 쓴다
// 바깥으로는 아무것도 보내지 않는다. 로그아웃과 "데모 처음으로"가 모두 지운다
const DB = 'chajonggwan-admin-pics-v1';
const STORES = ['pics', 'files', 'base'];
const KEEP_MS = 14 * 86400e3;
export class PicStoreError extends Error {}
const FULL_MSG = '이 브라우저의 저장 공간이 차서 사진을 두지 못했습니다. 다른 탭과 파일을 정리한 뒤 다시 해 주세요.';
const OFF_MSG = '이 브라우저에서는 사진을 보관할 수 없습니다. 시크릿 창이면 보통 창에서 열어 주세요.';
const wrap = e => e instanceof PicStoreError ? e : new PicStoreError(e?.name === 'QuotaExceededError' ? FULL_MSG : OFF_MSG);

let opening = null;
function open() {
  opening ??= new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => { for (const s of STORES) if (!q.result.objectStoreNames.contains(s)) q.result.createObjectStore(s); };
    q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); opening = null; }; res(q.result); };
    q.onerror = () => rej(q.error);
  }).catch(e => { opening = null; throw wrap(e); });
  return opening;
}
// fn(store) 안에서 부른 요청이 모두 끝나야(oncomplete) 돌아온다. fn이 요청을 돌려주면 그 값을 준다
async function run(name, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(name, mode);
    const q = fn(t.objectStore(name));
    t.oncomplete = () => res(q?.result);
    t.onerror = t.onabort = () => rej(wrap(t.error || q?.error));
  });
}
const entries = name => run(name, 'readonly', () => {}).then(async () => {
  const [keys, vals] = [await run(name, 'readonly', s => s.getAllKeys()), await run(name, 'readonly', s => s.getAll())];
  return keys.length === vals.length ? keys.map((k, i) => [k, vals[i]]) : entries(name);
});

// 화면에 보일 주소. 저장소 경로(public/ 뺀 것) → blob: 주소
const urls = new Map();
const setUrl = (path, blob) => { const old = urls.get(path); if (old) URL.revokeObjectURL(old); urls.set(path, URL.createObjectURL(blob)); };
const SUFFIX = { full: '.webp', w960: '-960.webp', w480: '-480.webp' };
const showPic = (name, rec) => { for (const [k, s] of Object.entries(SUFFIX)) if (rec.blobs?.[k]) setUrl(name + s, rec.blobs[k]); };
export const picUrl = path => urls.get(path) || null;
// 다른 창에서 방금 올린 그림처럼 아직 주소를 만들지 않은 것을 찾는다
export async function findUrl(path) {
  if (urls.has(path)) return urls.get(path);
  try {
    const blob = await run('files', 'readonly', s => s.get('public/' + path));
    if (blob) { setUrl(path, blob); return urls.get(path); }
    const m = /^(img\/up\/[0-9a-f-]+?)(-480|-960)?\.webp$/.exec(path);
    const rec = m && await run('pics', 'readonly', s => s.get(m[1]));
    if (rec) { showPic(m[1], rec); return urls.get(path) || null; }
  } catch { /* 그림이 없는 것과 같다 */ }
  return null;
}

export const blobOf = (b64, type) => { const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Blob([u8], { type }); };
export const b64Of = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).slice(String(r.result).indexOf(',') + 1)); r.onerror = () => rej(new PicStoreError('보관한 사진을 읽지 못했습니다.')); r.readAsDataURL(blob); });

// 시작할 때: 다른 계정의 것과 오래된 것을 지우고 보일 주소를 만든다
export async function initPics(who) {
  for (const [name, rec] of await entries('pics')) {
    if (rec.who !== who || Date.now() - rec.at > KEEP_MS) await run('pics', 'readwrite', s => s.delete(name));
    else showPic(name, rec);
  }
  for (const [path, blob] of await entries('files')) setUrl(path.slice(7), blob);
}
export async function putPic(name, rec) { await run('pics', 'readwrite', s => s.put(rec, name)); showPic(name, rec); }
export const getPic = name => run('pics', 'readonly', s => s.get(name));
export async function putFiles(list) {
  if (!list.length) return;
  await run('files', 'readwrite', s => { for (const [path, blob] of list) s.put(blob, path); });
  for (const [path, blob] of list) setUrl(path.slice(7), blob);
}
export const getFile = path => run('files', 'readonly', s => s.get(path));
export const putBase = (path, v) => run('base', 'readwrite', s => s.put(v, path));
export const getBase = path => run('base', 'readonly', s => s.get(path));
export async function clearPics() {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  for (const s of STORES) await run(s, 'readwrite', st => st.clear());
}
