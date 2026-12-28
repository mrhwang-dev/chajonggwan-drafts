// 관리자 페이지 자동 보관 저장소와 편집 세션(후속 14·보완).
// 편집 화면 하나가 자기 보관본 열쇠(<draftNS><화면>#<id>) 하나만 쓰고 지운다.
// 다른 보관본을 옮기거나 덮지 않으며, 저장소(storage)와 시계(now)를 밖에서 넣어 Node에서도 시험한다.

export const DRAFT_PREFIX = 'chajonggwan-admin-draft:';
export const LOGOUT_KEY = 'chajonggwan-admin-logout-at';
export const CLEARED_GEN_KEY = 'chajonggwan-admin-clear-gen';
export const LEGACY_CLEARED_KEY = 'chajonggwan-admin-cleared-at';
export const DISCARDED_KEY = 'chajonggwan-admin-dropped-ids';
// 앞 체험판(8·9차)의 열쇠를 옮기지 못하고 그 자리에서 읽을 때 쓰는 보관 번호
export const OLD_DEMO_ID = 'old-demo';

const RECORD_TRIM = ['title', 'date', 'org', 'url', 'outlet', 'lead', 'video', 'cover'];
const RECORD_OPTIONAL = ['areas', 'sub', 'orgs', 'url', 'outlet', 'role', 'press', 'lead', 'links', 'video', 'photos', 'cover'];
const RECORD_PRIORITY = [
  'title', 'lead', 'post.body', 'post.result', 'org', 'orgs', 'date',
  'kind', 'area', 'role', 'areas', 'sub', 'video', 'hidden',
  'url', 'outlet', 'press', 'post.sources', 'links', 'cover', 'photos'
];
export const RECORD_LABELS = {
  title: '제목',
  lead: '첫머리',
  'post.body': '게시글 본문',
  'post.result': '성과',
  'post.sources': '근거 주소',
  org: '단체',
  orgs: '함께 적을 단체',
  date: '날짜',
  kind: '분류',
  area: '분야',
  areas: '더 보일 분야',
  sub: '외주용역 갈래',
  role: '맡은 일',
  video: '유튜브 영상 주소',
  hidden: '숨기기(사이트에 싣지 않음)',
  url: '원문 주소',
  outlet: '원문이 실린 매체',
  press: '기자 포트폴리오 분류',
  links: '관련 링크',
  cover: '표지 그림',
  photos: '사진 현장',
  id: 'id'
};

export const OWNER_LOST_MSG = '계좌 같은 주인 칸은 보관하지 않습니다.';
// 고친 주인 칸은 없지만 되살릴 때 주소를 채우지 못하는 항목이 있을 때(이름을 고친 SNS 항목 등)
export const OWNER_BLANK_MSG = '되살릴 때 주소를 채우지 못하는 항목이 있어 그 주소는 다시 적어야 합니다.';
export const QUOTA_TIP = '첫 화면을 새 창으로 열어 자동 보관 지우기로 비울 수 있습니다(보관한 글은 모두 지워집니다).';

export const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      if (v[k] !== undefined) out[k] = sortDeep(v[k]);
    }
    return out;
  }
  return v;
}

const sameJson = (a, b) => JSON.stringify(sortDeep(a)) === JSON.stringify(sortDeep(b));
const sameRaw = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 항목 목록(장, 단체 카드…)을 세 쪽 모두 같은 항목이 같은 자리에 있을 때만 항목 안의 칸까지 견준다. 더하거나 빼거나 옮긴 목록은 통째로 얹는다
const itemLabel = x => String(x.title || x.name || x.label || x.heading || x.text || x.years || x.url || '');
const isItem = x => !!x && typeof x === 'object' && !Array.isArray(x);
function aligned(data, from, now) {
  if (![data, from, now].every(a => Array.isArray(a) && a.length === from.length && a.every(isItem))) return false;
  const names = from.map(itemLabel);
  return [data, now].every(a => a.every((x, i) => itemLabel(x) === names[i] || !names.includes(itemLabel(x))));
}
// from에서 now로 바뀐 칸만 data 위에 얹는다
export function carryDiff(data, from, now) {
  const out = clone(data);
  for (const k of new Set([...Object.keys(from || {}), ...Object.keys(now || {})])) {
    if (sameJson(from?.[k], now?.[k])) continue;
    if (now?.[k] === undefined) delete out[k];
    else if (Array.isArray(from?.[k]) && from[k].length && aligned(data?.[k], from[k], now[k])) out[k] = now[k].map((x, i) => carryDiff(data[k][i], from[k][i], x));
    else out[k] = clone(now[k]);
  }
  return out;
}
// 새 판(data)이 왔을 때 화면의 글을 옮기는 하나뿐인 길: 저장 성공, 같은 내용 409, 다시 얹기, 되돌리기가 모두 이것을 쓴다.
// from(보낸 글·처음 연 글·되돌리기 직전 글)에서 cur(지금 화면)로 바뀐 칸만 얹는다. 기록은 입력 칸 원문(t)도 칸마다 견줘 본문이 비어도 성과·근거 주소를 버리지 않는다
export function carryState(kind, data, oldBody, from, cur) {
  if (kind === 'page') return carryDiff(data, from, cur);
  return { r: carryDiff(data, from.r, cur.r), t: carryDiff(textsFromRecord(data, oldBody), from.t, cur.t) };
}

// 주인 칸(계좌·이메일 등) 빼기·채우기
export function stripOwner(path, obj, ownerFields = {}) {
  const fs = ownerFields?.[path] || [];
  if (!fs.length || !obj || typeof obj !== 'object') return clone(obj);
  const out = clone(obj);
  for (const f of fs) {
    const [head, rest] = f.split('[].');
    if (rest !== undefined) {
      for (const x of Array.isArray(out[head]) ? out[head] : []) if (x && typeof x === 'object') delete x[rest];
      continue;
    }
    const parts = f.split('.');
    let o = out;
    for (const k of parts.slice(0, -1)) o = o?.[k];
    if (o && typeof o === 'object') delete o[parts.at(-1)];
  }
  return out;
}

const filled = v => v !== undefined && v !== null && v !== '';
const omit = (x, ...ks) => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => !ks.includes(k))) : x);
// 목록 항목(mine)마다 지금 판(now)의 같은 항목을 찾는다: { k: 자리(-1이면 모름), renamed: 내가 이름을 고친 항목인가 }.
// 다른 단체의 주소가 붙지 않게 확실할 때만 짝짓는다. 이름(또는 주소를 뺀 내용 모두)이 같은 항목이 양쪽에 하나씩이거나, 고치기 시작한 판(start)을 거쳐 같은 항목임을 알 때다.
// 자리는 목록 전체가 같을 때만 믿는다. 이름을 고친 항목은 나머지 글이 같고 옛 이름이 내 목록에 없을 때만 같은 항목으로 본다
function sureItems(mine, now, start, key) {
  const same = (x, y) => sameJson(omit(x, key), omit(y, key));
  const name = (x, y) => filled(x?.name) && sameJson(x.name, y?.name);
  const text = (x, y) => Object.values(omit(x, key, 'name') || {}).some(filled) && sameJson(omit(x, key, 'name'), omit(y, key, 'name'));
  const find = (a, b, renamed = false) => {
    if (a.length === b.length && a.every((x, i) => same(x, b[i]))) return a.map((x, i) => i);
    const only = (x, t) => (a.filter(y => t(x, y)).length === 1 && b.filter(y => t(x, y)).length === 1 ? b.findIndex(y => t(x, y)) : -1);
    return a.map(x => {
      const k = Math.max(only(x, same), only(x, name));
      if (k >= 0 || !renamed) return k;
      const r = only(x, text);
      return r >= 0 && !a.some(y => name(b[r], y)) && !b.some(y => name(x, y)) ? r : -1;
    });
  };
  const direct = find(mine, now), used = new Set(direct), via = find(mine, start, true), next = find(start, now);
  return mine.map((x, i) => {
    const k = direct[i] >= 0 ? direct[i] : next[via[i]] ?? -1;
    if (direct[i] < 0 && used.has(k)) return { k: -1, renamed: false };
    return { k, renamed: k >= 0 && !sameJson(x?.name, now[k]?.name) };
  });
}

// from: 이 글이 고치기 시작한 판. 어느 항목의 주소인지 알 수 없으면 비워 둔다(칸은 남겨 다시 적을 수 있게 한다)
export function fillOwner(path, obj, cur, ownerFields = {}, from = null) {
  const fs = ownerFields?.[path] || [];
  if (!fs.length || !obj || typeof obj !== 'object') return clone(obj);
  const out = clone(obj);
  for (const f of fs) {
    const [head, rest] = f.split('[].');
    if (rest !== undefined) {
      if (!Array.isArray(out[head])) continue;
      const now = listOf(cur, head), at = sureItems(out[head], now, listOf(from, head), rest);
      out[head].forEach((x, i) => {
        if (!x || typeof x !== 'object') return;
        const m = now[at[i].k];
        if (!m) x[rest] = ''; else if (rest in m) x[rest] = clone(m[rest]); else delete x[rest];
      });
      continue;
    }
    const parts = f.split('.');
    let o = out, c = cur;
    for (const k of parts.slice(0, -1)) { o = o?.[k]; c = c?.[k]; }
    if (o && typeof o === 'object') {
      if (c && parts.at(-1) in c) o[parts.at(-1)] = clone(c[parts.at(-1)]);
      else delete o[parts.at(-1)];
    }
  }
  return out;
}

const listOf = (o, head) => (Array.isArray(o?.[head]) ? o[head] : []);
// 되살린 글(obj)에서 주인이 살펴야 할 목록 항목: blank는 주소를 비워 둔 것, renamed는 이름을 고친 항목이라 지금 주소가 맞는지 봐야 하는 것
export function ownerGaps(path, obj, cur, from, ownerFields = {}) {
  const gaps = { blank: [], renamed: [] };
  for (const f of ownerFields?.[path] || []) {
    const [head, key] = f.split('[].');
    if (key === undefined) continue;
    const mine = listOf(obj, head), now = listOf(cur, head);
    sureItems(mine, now, listOf(from, head), key).forEach(({ k, renamed }, i) => {
      if (k < 0) gaps.blank.push({ head, key, i });
      else if (renamed && filled(now[k]?.[key])) gaps.renamed.push({ head, key, i });
    });
  }
  return gaps;
}
// 지금 화면의 글(state)을 보관했다가 되살리면 주인 칸에서 무엇이 빠지는가. ''(없음), 'edit'(고친 주인 칸), 'blank'(고치지 않았지만 되살릴 때 채우지 못하는 주소)
export function ownerLoss(path, state, base, ownerFields = {}) {
  const back = fillOwner(path, state, base, ownerFields, base);
  let blank = false;
  for (const f of ownerFields?.[path] || []) {
    const [head, key] = f.split('[].');
    const at = o => head.split('.').reduce((v, k) => v?.[k], o);
    const was = key === undefined ? [] : listOf(base, head).map(x => x?.[key]);
    const pairs = key === undefined ? [[at(state), at(back)]] : listOf(state, head).map((x, i) => [x?.[key], back[head][i]?.[key]]);
    for (const [a, b] of pairs) {
      if (sameJson(a, b) || (!filled(a) && !filled(b))) continue;
      if (filled(b) || !was.some(u => sameJson(u, a))) return 'edit';
      blank = true;
    }
  }
  return blank ? 'blank' : '';
}

// 주인이 아닌 사람의 글(obj)을 지금 판(cur)의 주인 칸에 맞춘다. 되살리기, 다시 얹기, 돌려받은 제안에서 쓴다. from: 그 글이 고치기 시작한 판.
// 주소가 있는 항목은 이름과 주소를 함께 견주므로(rules.js ownerFieldChanges) 그사이 주인이 이름을 바꾸거나 항목을 더하고 빼면
// 옛 이름이 남은 글은 저장이 막히고, 그 칸은 잠겨 있어 고칠 수도 없다
export function followOwner(path, obj, cur, from, ownerFields = {}) {
  const out = fillOwner(path, obj, cur, ownerFields);
  for (const f of ownerFields?.[path] || []) {
    const [head, rest] = f.split('[].');
    if (rest === undefined || !Array.isArray(obj?.[head])) continue;
    out[head] = Array.isArray(cur?.[head]) ? followItems(obj[head], cur[head], listOf(from, head), rest) : obj[head].map(x => clone(omit(x, rest)));
  }
  return out;
}
// a의 항목마다 b의 짝(자리 번호, 없으면 -1). 앞의 기준으로 모두 짝지은 뒤에 다음 기준을 본다
function pairItems(a, b, tests) {
  const at = a.map(() => -1), used = new Set();
  for (const t of tests) a.forEach((x, i) => {
    if (at[i] >= 0) return;
    const j = b.findIndex((y, k) => !used.has(k) && t(x, y, i, k));
    if (j >= 0) { at[i] = j; used.add(j); }
  });
  return at;
}
// 항목마다 지금 판의 짝을 찾아 내가 바꾼 칸만 얹고, 주소와 주소가 있는 항목의 이름은 지금 값으로 둔다. 순서는 내 것을 따른다.
// 주인이 뺀 항목은 함께 빼되 내가 고친 글이 있으면 주소 없이 남기고, 주인이 더한 항목은 넣는다. 보관본에는 주소가 없어 이름과 나머지 칸으로 짝짓는다
function followItems(mine, now, start, key) {
  const bare = x => omit(x, key), more = x => omit(x, key, 'name');
  const name = (x, y) => !!x?.name && sameJson(x.name, y?.name);
  const url = (x, y) => !!x?.[key] && sameJson(x[key], y?.[key]);
  const text = (x, y) => Object.keys(more(x) || {}).length > 0 && sameJson(more(x), more(y));
  const same = (x, y) => sameJson(bare(x), bare(y));
  const sets = [(x, y) => same(x, y) && url(x, y), same, (x, y) => name(x, y) && url(x, y), name, url, text];
  const from = pairItems(mine, start, [...sets, (x, y, i, k) => mine.length === start.length && i === k]).map(j => start[j]);
  const at = pairItems(mine.map((x, i) => from[i] ?? x), now, sets);
  const rows = [];
  mine.forEach((x, i) => {
    const y = now[at[i]];
    if (y === undefined) {
      if (from[i] === undefined || !same(x, from[i])) rows.push({ k: -1, x: clone(bare(x)) });
      return;
    }
    if (!y || typeof y !== 'object' || !x || typeof x !== 'object') { rows.push({ k: at[i], x: clone(x) }); return; }
    const out = carryDiff(y, from[i] ?? {}, x);
    for (const c of y[key] ? [key, 'name'] : [key]) if (c in y) out[c] = clone(y[c]); else delete out[c];
    rows.push({ k: at[i], x: out });
  });
  now.forEach((y, k) => { if (!at.includes(k)) rows.splice(rows.findIndex(r => r.k === k - 1 && k > 0) + 1, 0, { k, x: clone(y) }); });
  return rows.map(r => r.x);
}

export function textsFromRecord(r, oldBody = null) {
  const b = r?.post?.body?.length ? r.post : oldBody || null;
  return {
    body: (b?.body || []).join('\n\n'),
    result: b?.result || '',
    images: (r?.post?.images || []).join('\n'),
    sources: (b?.sources || []).join('\n'),
    links: (r?.links || []).map(l => `${l.label} | ${l.url}`).join('\n'),
    orgs: (r?.orgs || []).join(', ')
  };
}

// 본문 없이 친 성과·근거 주소. 저장할 자리가 없어(기록의 post는 본문이 있어야 한다) 저장은 막고, 보관·비교·복사에는 넣는다(N53)
export const orphanPost = t => !String(t?.body || '').trim() && !!(String(t?.result || '').trim() || String(t?.sources || '').trim());

// 화면 상태({ r, t }) 또는 저장 꼴 객체를 저장할 기록 JSON으로 변환한다.
// recordForm.build()와 canonicalRecord()가 이 함수 하나를 함께 쓴다. keepOrphan: 본문이 비어도 성과·근거 주소를 남긴다
export function recordToSaveData(state, { base = null, oldBody = null, keepOrphan = false } = {}) {
  if (!state || typeof state !== 'object') return {};
  const isFormState = typeof state.r === 'object' && state.r !== null && typeof state.t === 'object' && state.t !== null;
  const out = clone(isFormState ? state.r : state);
  for (const k of RECORD_TRIM) {
    if (typeof out[k] === 'string') {
      out[k] = out[k].trim();
      if (!out[k]) delete out[k];
    }
  }
  if (isFormState) {
    const t = state.t;
    const start = textsFromRecord(base || {}, oldBody);
    if (t.orgs !== start.orgs || !base) {
      const o = String(t.orgs || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
      if (o.length) out.orgs = o; else delete out.orgs;
    }
    if (t.links !== start.links || !base) {
      const l = String(t.links || '').split('\n').map(s => s.trim()).filter(Boolean).map(s => {
        const i = s.lastIndexOf('|');
        return i < 0 ? { label: '', url: s } : { label: s.slice(0, i).trim(), url: s.slice(i + 1).trim() };
      });
      if (l.length) out.links = l; else delete out.links;
    }
    const touchedPost = (t.images != null && t.images !== start.images) || !base || t.body !== start.body || t.result !== start.result || t.sources !== start.sources;
    if (touchedPost) {
      const body = String(t.body || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
      const images = String(t.images ?? start.images).split('\n').map(s => s.trim()).filter(Boolean);
      if (body.length || images.length || (keepOrphan && orphanPost(t))) {
        const post = { ...(out.post || {}), body };
        if (images.length) post.images = images; else delete post.images;
        const src = String(t.sources || '').split('\n').map(s => s.trim()).filter(Boolean);
        if (src.length) post.sources = src; else delete post.sources;
        if (String(t.result || '').trim()) post.result = String(t.result).trim(); else delete post.result;
        out.post = post;
      } else delete out.post;
    }
  } else if (out.post && typeof out.post === 'object') {
    const body = Array.isArray(out.post.body) ? out.post.body.map(s => String(s).trim()).filter(Boolean) : [];
    if (body.length || out.post.images?.length) {
      out.post = { ...out.post, body };
      if (!out.post.result || !String(out.post.result).trim()) delete out.post.result;
      else out.post.result = String(out.post.result).trim();
      if (!Array.isArray(out.post.sources) || !out.post.sources.length) delete out.post.sources;
    } else delete out.post;
  }
  for (const k of RECORD_OPTIONAL) {
    if (out[k] === '' || out[k] == null || (Array.isArray(out[k]) && !out[k].length)) delete out[k];
  }
  if (out.hidden === false && !(base && 'hidden' in base)) delete out.hidden;
  return out;
}

// 화면 상태({ r, t }) 또는 저장 꼴 객체를 비교용 정규화 꼴로 바꾼다(규칙 4). 저장에서 빠지는 성과·근거 주소도 넣어 견준다(N53)
export function canonicalRecord(state, { base = null, oldBody = null, dropId = false } = {}) {
  const out = recordToSaveData(state, { base, oldBody, keepOrphan: true });
  if (out.post && typeof out.post === 'object') {
    const body = Array.isArray(out.post.body) ? out.post.body.map(s => String(s).trim()).filter(Boolean) : [];
    const res = out.post.result ? String(out.post.result).trim() : '';
    const src = Array.isArray(out.post.sources) ? out.post.sources.map(s => String(s).trim()).filter(Boolean) : [];
    if (body.length || res || src.length || out.post.images?.length) {
      out.post = { ...out.post };
      if (body.length) out.post.body = body; else delete out.post.body;
      if (res) out.post.result = res; else delete out.post.result;
      if (src.length) out.post.sources = src; else delete out.post.sources;
    } else delete out.post;
  }
  if (!out.hidden) delete out.hidden;
  if (dropId) delete out.id;
  return sortDeep(out);
}

export function canonicalPage(path, data, ownerFields = {}) {
  if (!data || typeof data !== 'object') return {};
  return sortDeep(stripOwner(path, data, ownerFields));
}

export function canonicalOf(kind, path, state, opts = {}) {
  if (kind === 'record') return canonicalRecord(state, opts);
  return canonicalPage(path, state, opts.ownerFields);
}

// 보관본 항목은 반드시 그 보관본 자신이 들고 있는 base·oldBody로 저장 꼴을 복원한다(후속 14 보완 1번).
export function itemCanonical(item, kind, path, opts = {}) {
  const hasOwnBase = item && Object.prototype.hasOwnProperty.call(item, 'base');
  const hasOwnOldBody = item && Object.prototype.hasOwnProperty.call(item, 'oldBody');
  return canonicalOf(kind, path, item?.state, {
    ownerFields: opts.ownerFields,
    dropId: !!opts.dropId,
    base: hasOwnBase ? item.base : (opts.base ?? null),
    oldBody: hasOwnOldBody ? item.oldBody : (opts.oldBody ?? null)
  });
}

export function sameCanonical(kind, path, a, b, opts = {}) {
  return JSON.stringify(canonicalOf(kind, path, a, opts)) === JSON.stringify(canonicalOf(kind, path, b, opts));
}

// ---------- 미리보기 이름 짓기(순수 함수, Codex 낮음 1) ----------
export function flatMap(v, pre = '', out = new Map()) {
  if (v && typeof v === 'object') {
    const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.entries(v);
    if (!entries.length && pre) out.set(pre, Array.isArray(v) ? '[]' : '{}');
    for (const [k, x] of entries) flatMap(x, pre === '' ? String(k) : `${pre}.${k}`, out);
  } else if (pre) {
    out.set(pre, v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v));
  }
  return out;
}

const cleanSpace = s => String(s ?? '').replace(/\s+/g, ' ').trim();

export function clipText(s, max = 30) {
  const t = cleanSpace(s);
  const cs = [...t];
  return cs.length > max ? cs.slice(0, max).join('') + '…' : t;
}

export function clipAround(s, diffPos = 0, max = 28) {
  const t = cleanSpace(s);
  const cs = [...t];
  if (cs.length <= max) return t;
  const pos = Math.max(0, Math.min(diffPos, cs.length - 1));
  if (pos <= Math.floor(max / 3)) return cs.slice(0, max).join('') + '…';
  const start = Math.max(0, Math.min(pos - Math.floor(max / 3), cs.length - max));
  const end = Math.min(cs.length, start + max);
  return (start > 0 ? '…' : '') + cs.slice(start, end).join('') + (end < cs.length ? '…' : '');
}

function firstDiffPos(strings) {
  const arrays = strings.map(s => [...cleanSpace(s)]);
  const maxLen = Math.max(0, ...arrays.map(a => a.length));
  for (let i = 0; i < maxLen; i++) {
    const ch = arrays[0][i];
    for (let j = 1; j < arrays.length; j++) if (arrays[j][i] !== ch) return i;
  }
  return 0;
}

function recordFieldMap(canon) {
  const m = new Map();
  if (!canon || typeof canon !== 'object') return m;
  const known = new Set(['title', 'lead', 'org', 'orgs', 'date', 'kind', 'area', 'role', 'areas', 'sub', 'video', 'hidden', 'url', 'outlet', 'press', 'cover', 'photos', 'post', 'links', 'id']);
  for (const k of ['title', 'lead', 'org', 'date', 'kind', 'area', 'role', 'sub', 'video', 'url', 'outlet', 'press', 'cover', 'photos']) {
    if (canon[k] !== undefined) m.set(k, String(canon[k]));
  }
  if (Array.isArray(canon.orgs) && canon.orgs.length) m.set('orgs', canon.orgs.join(', '));
  if (Array.isArray(canon.areas) && canon.areas.length) m.set('areas', canon.areas.join(', '));
  m.set('hidden', canon.hidden ? '숨김' : '공개');
  if (canon.post && typeof canon.post === 'object') {
    if (Array.isArray(canon.post.body) && canon.post.body.length) m.set('post.body', canon.post.body.join('\n\n'));
    if (canon.post.result) m.set('post.result', String(canon.post.result));
    if (Array.isArray(canon.post.sources) && canon.post.sources.length) m.set('post.sources', canon.post.sources.join('\n'));
    for (const [pk, pv] of Object.entries(canon.post)) {
      if (!['body', 'result', 'sources'].includes(pk)) flatMap(pv, `post.${pk}`, m);
    }
  }
  if (Array.isArray(canon.links) && canon.links.length) {
    m.set('links', canon.links.map(l => (l.label ? `${l.label} | ${l.url}` : l.url)).join('\n'));
  }
  for (const [k, v] of Object.entries(canon)) {
    if (!known.has(k)) flatMap(v, k, m);
  }
  return m;
}

function defaultFieldLabel(k, kind, labelOf) {
  if (kind === 'record' && Object.hasOwn(RECORD_LABELS, k)) return RECORD_LABELS[k];
  return k.split('.').map(p => (/^\d+$/.test(p) ? `${Number(p) + 1}번` : labelOf(p))).join(' › ');
}

function formatFieldVal(k, raw, diffPos, max, kind, labelOf, exact = false) {
  const lab = defaultFieldLabel(k, kind, labelOf);
  if (k === 'hidden' && kind === 'record') return `${lab}: ${raw || '공개'}`;
  if (raw === undefined || raw === '') return `${lab}: (비움)`;
  if (exact) return `${lab}: ${JSON.stringify(raw)}`;
  return `${lab}: "${clipAround(raw, diffPos, max)}"`;
}

// 목록 전체를 보고 각 보관본의 이름을 정한다. 정규화 내용이 다르면 이름도 반드시 다르다.
export function nameDrafts(items, savedRef, kind = 'record', {
  path = '', ownerFields = {}, base = null, oldBody = null, dropId = false, labelOf = k => k
} = {}) {
  const opts = { ownerFields, base, oldBody, dropId };
  const refCanon = savedRef ? canonicalOf(kind, path, savedRef, opts) : {};
  const refMap = kind === 'record' ? recordFieldMap(refCanon) : flatMap(refCanon);
  const isInternal = k => /(?:^|\.)_/.test(k);

  const entries = items.map(item => {
    const canon = itemCanonical(item, kind, path, opts);
    const canonStr = JSON.stringify(canon);
    const fields = kind === 'record' ? recordFieldMap(canon) : flatMap(canon);
    return { item, canon, canonStr, fields, parts: [] };
  });

  // 전체 키 목록(우선순위대로)
  const keySet = new Set();
  if (kind === 'record') for (const k of RECORD_PRIORITY) keySet.add(k);
  for (const e of entries) for (const k of e.fields.keys()) keySet.add(k);
  for (const k of refMap.keys()) keySet.add(k);
  const publicKeys = [...keySet].filter(k => !isInternal(k));
  const internalKeys = [...keySet].filter(isInternal);
  const allKeys = [...publicKeys, ...internalKeys];

  // 1) 첫 표시 칸 고르기: 저장소 기준과 달라진 첫 칸(기록은 제목·첫머리·본문 순)
  for (const e of entries) {
    let pick = null;
    for (const k of publicKeys) {
      const a = e.fields.get(k) ?? '';
      const b = refMap.get(k) ?? '';
      if (a !== b) { pick = k; break; }
    }
    if (!pick) {
      for (const k of internalKeys) {
        const a = e.fields.get(k) ?? '';
        const b = refMap.get(k) ?? '';
        if (a !== b) { pick = k; break; }
      }
    }
    if (!pick) {
      pick = (kind === 'record' ? 'title' : publicKeys.find(k => e.fields.get(k))) || allKeys[0] || '';
    }
    if (pick) {
      const val = e.fields.get(pick) ?? '';
      const refVal = refMap.get(pick) ?? '';
      const dp = refVal && val && val !== refVal ? firstDiffPos([val, refVal]) : 0;
      e.parts.push({ key: pick, text: formatFieldVal(pick, val, dp, 30, kind, labelOf) });
    } else {
      e.parts.push({ key: '', text: '(내용 없음)' });
    }
  }

  // 2) 이름이 겹치는 묶음이 없을 때까지 달라진 지점 앞뒤·다음 달라진 칸을 붙여 구분한다
  const labelText = e => e.parts.map(p => p.text).join(' · ');
  for (let round = 0; round < allKeys.length + 6; round++) {
    const groups = new Map();
    for (const e of entries) {
      const l = labelText(e);
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l).push(e);
    }
    let changed = false;
    for (const grp of groups.values()) {
      if (grp.length < 2) continue;
      if (new Set(grp.map(e => e.canonStr)).size < 2) continue;

      let resolved = false;
      const shownKeys = grp[0].parts.map(p => p.key).filter(Boolean);
      for (const k of shownKeys) {
        const rawVals = grp.map(e => e.fields.get(k) ?? '');
        if (new Set(rawVals).size < 2) continue;
        const cleanVals = rawVals.map(cleanSpace);
        if (new Set(cleanVals).size >= 2) {
          const dp = firstDiffPos(rawVals);
          const nextTexts = rawVals.map(v => formatFieldVal(k, v, dp, 28, kind, labelOf));
          if (new Set(nextTexts).size > 1) {
            grp.forEach((e, idx) => {
              const p = e.parts.find(x => x.key === k);
              if (p) p.text = nextTexts[idx];
            });
            resolved = true;
            changed = true;
            break;
          }
        } else {
          const nextTexts = rawVals.map(v => formatFieldVal(k, v, 0, 28, kind, labelOf, true));
          if (new Set(nextTexts).size > 1) {
            grp.forEach((e, idx) => {
              const p = e.parts.find(x => x.key === k);
              if (p) p.text = nextTexts[idx];
            });
            resolved = true;
            changed = true;
            break;
          }
        }
      }
      if (resolved) continue;

      const shownSet = new Set(shownKeys);
      let diffKey = null;
      for (const k of allKeys) {
        if (shownSet.has(k)) continue;
        const rawVals = grp.map(e => e.fields.get(k) ?? '');
        if (new Set(rawVals).size >= 2) { diffKey = k; break; }
      }
      if (diffKey) {
        const rawVals = grp.map(e => e.fields.get(diffKey) ?? '');
        const cleanVals = rawVals.map(cleanSpace);
        const exact = new Set(cleanVals).size < 2;
        const dp = exact ? 0 : firstDiffPos(rawVals);
        grp.forEach((e, idx) => {
          e.parts.push({ key: diffKey, text: formatFieldVal(diffKey, rawVals[idx], dp, 24, kind, labelOf, exact) });
        });
        changed = true;
        continue;
      }

      const dp = firstDiffPos(grp.map(e => e.canonStr));
      grp.forEach((e, idx) => {
        const snip = clipAround(e.canonStr, dp, 24);
        e.parts.push({ key: `#diff${idx}`, text: `다른 값: "${snip}"` });
      });
      changed = true;
    }
    if (!changed) break;
  }

  const finalCounts = new Map();
  const rawLabels = entries.map(labelText);
  for (const l of rawLabels) finalCounts.set(l, (finalCounts.get(l) || 0) + 1);
  const seen = new Map();
  return entries.map((e, i) => {
    const baseLabel = rawLabels[i];
    if (finalCounts.get(baseLabel) > 1) {
      const n = (seen.get(baseLabel) || 0) + 1;
      seen.set(baseLabel, n);
      return { item: e.item, label: `${baseLabel} (${n})`, canonical: e.canon };
    }
    return { item: e.item, label: baseLabel, canonical: e.canon };
  });
}

// ---------- 저장소(localStorage 주입 가능, 참고 6: localStorage 접근이 막힌 브라우저에서도 열림) ----------
const defaultStorage = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
export function createDraftStore({
  storage = undefined,
  now = () => Date.now(),
  randomId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
  bootAt = now(),
  ownerFields = {},
  oldDemo = false
} = {}) {
  if (storage === undefined) storage = defaultStorage();
  let draftNS = null;
  let seq = 0;
  let localLoggedOut = false;

  const keys = () => {
    if (!storage) return [];
    try {
      if (typeof storage.length === 'number' && typeof storage.key === 'function') {
        const out = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k != null) out.push(k);
        }
        return out;
      }
      return Object.keys(storage);
    } catch { return []; }
  };

  const getRaw = k => { try { return storage ? storage.getItem(k) : null; } catch { return null; } };
  const setRaw = (k, v) => {
    if (!storage) return false;
    try { storage.setItem(k, v); return true; } catch { return false; }
  };
  const delRaw = k => { try { storage?.removeItem(k); } catch { /* 없음 */ } };

  const isLoggedOut = () => {
    if (localLoggedOut) return true;
    const t = Number(getRaw(LOGOUT_KEY));
    return Number.isFinite(t) && t > 0 && t >= bootAt;
  };
  const markLoggedOut = () => {
    localLoggedOut = true;
    return setRaw(LOGOUT_KEY, String(now()));
  };

  const clearGen = () => Number(getRaw(CLEARED_GEN_KEY)) || 0;
  const bumpClearGen = () => {
    const next = clearGen() + 1;
    const ok = setRaw(CLEARED_GEN_KEY, String(next));
    return ok ? { ok: true, gen: next } : { ok: false, gen: 0 };
  };

  // 사람이 '버리기'로 지운 보관본 id를 기록해 늦은 저장·되돌리기 응답이 다시 만들지 못하게 한다(보완 의심점 가)
  const readDiscarded = () => {
    try {
      const a = JSON.parse(getRaw(DISCARDED_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch { return []; }
  };
  const localDiscards = new Set();
  const markDiscarded = id => {
    if (!id) return false;
    localDiscards.add(id);
    const list = readDiscarded().filter(x => x !== id);
    list.push(id);
    return setRaw(DISCARDED_KEY, JSON.stringify(list.slice(-200)));
  };
  const isDiscarded = id => !!id && (localDiscards.has(id) || readDiscarded().includes(id));

  const newId = () => {
    seq++;
    return `${String(randomId()).replace(/[#:\s]/g, '')}-${seq.toString(36)}`;
  };

  const setNamespace = ns => { draftNS = ns; };
  const getNamespace = () => draftNS;

  // 앞 체험판(8·9차)은 계정 없이 화면 이름만 붙여 보관했다: <DRAFT_PREFIX>new, record/<id>, page/<이름>.
  // 체험판에서만(oldDemo) 내 보관본으로 본다. 운영에서는 다른 계정의 것과 함께 지운다
  const oldDemoScreen = k => {
    if (!oldDemo || !k?.startsWith(DRAFT_PREFIX)) return null;
    const s = k.slice(DRAFT_PREFIX.length);
    return s === 'new' || /^(?:record|page)\/./.test(s) ? s : null;
  };
  const isMine = k => k.startsWith(draftNS) || oldDemoScreen(k) !== null;

  const keyOf = (screen, id) => (!draftNS ? null : oldDemo && id === OLD_DEMO_ID ? DRAFT_PREFIX + screen : `${draftNS}${screen}#${id}`);

  const parseKey = fullKey => {
    if (!draftNS || !fullKey) return null;
    const old = oldDemoScreen(fullKey);
    if (old !== null) return { screen: old, id: OLD_DEMO_ID };
    if (!fullKey.startsWith(draftNS)) return null;
    const rest = fullKey.slice(draftNS.length);
    const i = rest.lastIndexOf('#');
    if (i <= 0 || i === rest.length - 1) return null;
    return { screen: rest.slice(0, i), id: rest.slice(i + 1) };
  };

  // 옮기지 못한 옛 자리도 같은 목록으로 읽는다. 묶음에서 한 건을 빼도 다른 글의 id는 바뀌지 않는다.
  const legacyRows = new Map();
  function legacyGroup(fullKey, onlyScreen) {
    const old = oldDemoScreen(fullKey);
    if (old === null && !fullKey.startsWith(draftNS)) return null;
    const rest = old ?? fullKey.slice(draftNS.length);
    if (rest.includes('#')) return null;
    const screen = rest.replace(/:(kept|late)$/, '');
    if (!screen || (onlyScreen && onlyScreen !== screen)) return null;
    const source = getRaw(fullKey);
    let raw;
    try { raw = JSON.parse(source); } catch { return { entries: [], complete: false }; } // 손상된 원문은 그대로 둔다
    const group = rest.endsWith(':kept') && Array.isArray(raw?.items);
    const items = group ? raw.items : [raw];
    const seen = new Map();
    const entries = [];
    for (const [index, it] of items.entries()) {
      if (!it?.state || typeof it.state !== 'object') continue;
      let text;
      try { text = JSON.stringify(it); } catch { continue; }
      const n = seen.get(text) || 0;
      seen.set(text, n + 1);
      const token = JSON.stringify([fullKey, text, n]);
      if (!legacyRows.has(token)) {
        const id = 'legacy-' + newId();
        const item = {
          ...it, v: 3, id, at: it.at || now(), sha: it.sha ?? null, base: it.base ?? null,
          why: it.why || (rest.endsWith(':late') ? 'late' : 'edit'),
          ...(old !== null ? { oldDemo: true } : {})
        };
        legacyRows.set(token, item);
      }
      const item = legacyRows.get(token);
      entries.push({ fullKey, screen, id: item.id, item, index, token });
    }
    return { entries, group, raw, source, complete: entries.length === items.length };
  }

  function migrateLegacy(onlyScreen = null) {
    if (!draftNS || isLoggedOut()) return { migrated: 0, failed: 0 };
    let migrated = 0, failed = 0;
    for (const fullKey of keys()) {
      const g = legacyGroup(fullKey, onlyScreen);
      if (!g?.complete || !g.entries.length) continue;
      const written = [];
      for (const { screen, id, item } of g.entries) {
        const kNew = keyOf(screen, id);
        const value = JSON.stringify(item);
        if (!setRaw(kNew, value)) break;
        if (getRaw(kNew) !== value) { delRaw(kNew); break; }
        written.push(kNew);
      }
      if (written.length === g.entries.length && getRaw(fullKey) === g.source) {
        delRaw(fullKey);
        for (const { token } of g.entries) legacyRows.delete(token);
        migrated += written.length;
      } else {
        for (const kNew of written) delRaw(kNew);
        failed++;
      }
    }
    return { migrated, failed };
  }

  function initAccount(accountId, { pickedPrefix = null, pickedKey = null } = {}) {
    draftNS = `${DRAFT_PREFIX}${accountId}:`;
    let removed = 0;
    for (const k of keys()) {
      if (k.startsWith(DRAFT_PREFIX) && !isMine(k)) { delRaw(k); removed++; }
      if (pickedPrefix && k.startsWith(pickedPrefix) && k !== pickedKey) delRaw(k);
    }
    if (removed) delRaw(DISCARDED_KEY);
    migrateLegacy();
    return removed;
  }

  function get(screen, id) {
    if (!draftNS || !screen || !id) return null;
    try {
      const raw = getRaw(keyOf(screen, id));
      if (!raw && id.startsWith('legacy-')) return list(screen).find(it => it.id === id) || null;
      const v = JSON.parse(raw || 'null');
      return v && v.state ? v : null;
    } catch { return null; }
  }

  // 이 창에서 되살려 다시 보관한 글만 원본과 잇는다. 다른 창이 쓴 번호나 바뀐 글은 따라가지 않는다.
  const origins = new Map();
  function dropOrigins(screen, source) {
    while (source && sameRaw(get(screen, source.id), source)) {
      const link = origins.get(keyOf(screen, source.id));
      if (!drop(screen, source.id, source)) break;
      source = link?.raw === JSON.stringify(source) ? link.parent : null;
    }
  }

  function put(screen, id, payload, { gen = null, respectDiscard = false, parent = null } = {}) {
    if (!draftNS || !screen || !id) return { ok: false, reason: 'none' };
    if (isLoggedOut()) return { ok: false, reason: 'logout' };
    if (gen !== null && clearGen() !== gen) return { ok: false, reason: 'cleared' };
    if (respectDiscard && isDiscarded(id)) return { ok: false, reason: 'discarded' };
    const rec = { v: 3, id, at: payload.at || now(), why: payload.why || 'edit', ...payload, id };
    const k = keyOf(screen, id);
    const raw = JSON.stringify(rec);
    if (!setRaw(k, raw)) return { ok: false, reason: isLoggedOut() ? 'logout' : 'quota' };
    if (parent) origins.set(k, { raw, parent });
    else origins.delete(k);
    return { ok: true, id, item: rec };
  }

  function putNew(screen, payload, opts = {}) {
    return put(screen, newId(), payload, opts);
  }

  // null은 확인한 뒤 글이 바뀐 경우, false는 지우기에 실패한 경우다.
  function drop(screen, id, expected) {
    if (!draftNS || !screen || !id) return;
    const key = keyOf(screen, id);
    if (id.startsWith('legacy-') && !getRaw(key)) {
      for (const k of keys()) {
        const g = legacyGroup(k, screen);
        const hit = g?.entries.find(e => e.id === id);
        if (!hit) continue;
        if (expected && !sameRaw(hit.item, expected)) return null;
        if (g.group && g.raw.items.length > 1) {
          g.raw.items.splice(hit.index, 1);
          const next = JSON.stringify(g.raw);
          if (getRaw(k) !== g.source) return null;
          if (!setRaw(k, next)) return false;
          legacyRows.delete(hit.token);
          return true;
        }
        if (getRaw(k) !== g.source) return null;
        delRaw(k);
        if (getRaw(k) !== null) return false;
        legacyRows.delete(hit.token);
        return true;
      }
      if (expected) return null;
    }
    if (expected) {
      const raw = getRaw(key);
      if (!raw || !sameRaw(get(screen, id), expected) || getRaw(key) !== raw) return null;
    }
    delRaw(key);
    origins.delete(key);
    return getRaw(key) === null;
  }

  // 사람이 직접 '버리기'를 눌렀을 때: 삭제 + 버림 기록
  function discard(screen, id, expected) {
    const removed = drop(screen, id, expected);
    if (removed === null) return { removed: false, marked: false, changed: true };
    if (!removed) return { removed: false, marked: false };
    return { removed: true, marked: markDiscarded(id) };
  }

  function list(screen) {
    if (!draftNS || !screen) return [];
    return listAll(screen).map(e => e.item).sort((a, b) => (b.at || 0) - (a.at || 0) || String(b.id).localeCompare(String(a.id)));
  }

  function listAll(onlyScreen = null) {
    if (!draftNS) return [];
    const out = [];
    for (const k of keys()) {
      const legacy = legacyGroup(k, onlyScreen);
      if (legacy) {
        for (const { fullKey, screen, id, item } of legacy.entries) out.push({ fullKey, screen, id, item });
        continue;
      }
      const parsed = parseKey(k);
      if (!parsed || parsed.id === OLD_DEMO_ID || (onlyScreen && parsed.screen !== onlyScreen)) continue;
      try {
        const v = JSON.parse(getRaw(k) || 'null');
        if (v && v.state) out.push({ fullKey: k, screen: parsed.screen, id: parsed.id, item: { ...v, id: parsed.id } });
      } catch { /* 무시 */ }
    }
    return out;
  }

  const countMine = () => listAll().length;
  const hasUnreadableLegacy = () => !!draftNS && keys().some(k => legacyGroup(k)?.complete === false);

  // 읽지 못한 옛 원문도 전체 삭제 대상이다. 건수가 같아도 원문이 달라지면 다시 묻는다.
  const snapshotMine = () => new Map(keys().filter(isMine).map(k => [k, getRaw(k)]));
  function clearMine(expected) {
    if (!draftNS) return 0;
    const mine = keys().filter(isMine);
    const changed = k => !expected.has(k) || expected.get(k) === null || getRaw(k) !== expected.get(k);
    if (expected && (mine.length !== expected.size || mine.some(changed))) return -1;
    for (const k of mine) {
      if (expected && changed(k)) return -1;
      delRaw(k);
    }
    legacyRows.clear();
    origins.clear();
    delRaw(LEGACY_CLEARED_KEY);
    delRaw(DISCARDED_KEY);
    return mine.length;
  }

  function pruneMatching(screen, savedRef, { kind = 'record', path = '', base = null, oldBody = null, dropId = false } = {}) {
    if (!draftNS || !screen || !savedRef) return [];
    const opts = { ownerFields, base, oldBody, dropId };
    const target = JSON.stringify(canonicalOf(kind, path, savedRef, opts));
    const dropped = [];
    for (const it of list(screen)) {
      // 앞 체험판의 쪽 글에는 주인 칸이 들어 있다. 그 칸만 고친 것을 같은 글로 보고 지우지 않게 전체를 견준다
      if (it.oldDemo && kind === 'page' && !sameJson(it.state, savedRef)) continue;
      if (JSON.stringify(itemCanonical(it, kind, path, opts)) === target) {
        if (drop(screen, it.id, it)) dropped.push(it.id);
      }
    }
    return dropped;
  }

  // 규칙 3: 지금 화면의 글이 실제로 자기 보관본 열쇠에 쓰여 있는가(보관본 자신의 base로 정규화해 비교)
  function isPersisted(screen, id, currentState, { kind = 'record', path = '', base = null, oldBody = null, dropId = false } = {}) {
    if (!draftNS || !screen || !id || isLoggedOut()) return false;
    const stored = get(screen, id);
    if (!stored?.state) return false;
    const opts = { ownerFields, base, oldBody, dropId };
    return JSON.stringify(itemCanonical(stored, kind, path, opts)) === JSON.stringify(canonicalOf(kind, path, currentState, opts));
  }

  function hasMatching(screen, targetState, { kind = 'record', path = '', base = null, oldBody = null, dropId = false } = {}) {
    if (!draftNS || !screen || isLoggedOut()) return false;
    const opts = { ownerFields, base, oldBody, dropId };
    const target = JSON.stringify(canonicalOf(kind, path, targetState, opts));
    return list(screen).some(it => JSON.stringify(itemCanonical(it, kind, path, opts)) === target);
  }

  return {
    setNamespace,
    getNamespace,
    initAccount,
    migrateLegacy,
    isLoggedOut,
    markLoggedOut,
    clearGen,
    bumpClearGen,
    isDiscarded,
    markDiscarded,
    newId,
    keyOf,
    parseKey,
    get,
    put,
    putNew,
    drop,
    discard,
    list,
    listAll,
    countMine,
    hasUnreadableLegacy,
    dropOrigins,
    snapshotMine,
    clearMine,
    pruneMatching,
    isPersisted,
    hasMatching,
    sameJson
  };
}

// ---------- 편집 화면 자동 보관 세션(기록 폼·쪽 글 폼 공통, 후속 14 보완 2번·후속 15) ----------
// 폼 안에서 draftStore.put / drop / pruneMatching을 직접 부르지 않고 이 세션만 부른다.
// 단위 무작위 순서 시험과 실제 화면이 완전히 같은 코드를 실행한다.
//   base·oldBody·sha: 이 화면이 고치기 시작한 판(되살린 화면은 그 보관본의 옛 판)
//   repoSavedRef·repoBase·repoOldBody: 이 화면이 아는 저장소의 최신 글. 되살린 화면에서만 base와 다르다
//   main: 돌려받은 제안을 고칠 때 main의 판({ sha, data }). 제안이 없어지면 이 판을 기준으로 옮긴다(N57)
const ONLY_HERE = new Set(['cleared', 'discarded']);
export function createDraftSession(store, {
  kind = 'record',
  screen,
  path = '',
  ownId = null,
  restoredSource = null,
  sha = null,
  base = null,
  oldBody = null,
  main = null,
  savedRef = null,
  repoSavedRef = null,
  repoBase = null,
  repoOldBody = null,
  dropId = false,
  rebased = false,
  ownerFields = {},
  getState,
  getPhotosChanged = () => false,
  getOwnerLost = () => false
}) {
  const id = ownId || store.newId();
  let dirty = false;
  let pendingRevert = null;
  let failReason = null; // 화면의 글을 보관하지 못한 까닭: quota·logout·cleared(다른 창에서 지움)·discarded(그 보관본을 버림)·unkept(410 뒤 옮기지 못함)

  const canonOpts = { kind, path, base, oldBody, dropId, ownerFields };
  const canon = (state, opts = canonOpts) => JSON.stringify(canonicalOf(kind, path, state, opts));
  const repoCanon = canon(repoSavedRef ?? savedRef ?? base, repoBase ? { ...canonOpts, base: repoBase, oldBody: repoOldBody } : canonOpts);
  const forStore = data => (kind === 'page' ? stripOwner(path, data, ownerFields) : data);

  const payload = (state, at = {}) => {
    const a = { sha, base, oldBody, main, why: 'edit', photos: false, ...at };
    return {
      sha: a.sha,
      base: forStore(a.base),
      ...(a.oldBody ? { oldBody: a.oldBody } : {}),
      ...(a.main ? { main: { sha: a.main.sha, data: forStore(a.main.data) } } : {}),
      state: forStore(state),
      why: a.why,
      ...(a.photos ? { photos: true } : {})
    };
  };

  // 원칙 가·라: 화면의 글이 저장소의 최신 글과 다른가. 고친 적이 있는지와 상관없이 화면의 글로만 정한다
  const textChanged = (state = getState()) => rebased || canon(state) !== repoCanon;

  // 규칙 3: 지금 화면의 글이 자기 보관본 열쇠에 실제로 쓰여 있는가
  const isPersisted = (state = getState()) => failReason !== 'unkept' && store.isPersisted(screen, id, state, canonOpts);
  const storedAnywhere = state => store.isPersisted(screen, id, state, canonOpts) || store.hasMatching(screen, state, canonOpts);

  // 되살리기만 한 화면도, 그 글이 저장소와 다른데 보관본이 하나도 남지 않았으면 고친 화면으로 다룬다(N54).
  // 떠나기·창 닫기·로그아웃·되돌리기 앞에서, 그리고 보관본을 버리거나 다른 창이 지웠을 때 본다
  const guard = (reason = 'discarded') => {
    if (!dirty && textChanged() && !store.hasMatching(screen, getState(), canonOpts)) {
      dirty = true;
      failReason = store.isLoggedOut() ? 'logout' : reason;
    }
    return dirty;
  };

  // 보관하지 못하는 주인 칸을 알리는 글. edit: 고친 주인 칸이 있을 때의 글. 주소만 다시 적으면 되는 때는 그 말을 한다
  const ownerMsg = edit => {
    const loss = getOwnerLost();
    return loss !== 'blank' ? (loss ? edit : '') : textChanged() ? OWNER_BLANK_MSG : '';
  };

  const notKeptText = () => {
    if (failReason === 'logout' || store.isLoggedOut()) return '로그아웃해서 자동 보관하지 않습니다. 저장하기 전에 이 화면을 떠나지 마세요.';
    if (failReason === 'cleared') return '다른 창에서 자동 보관을 지웠습니다. 지금 화면의 글은 아직 이 브라우저에 보관되지 않았습니다.';
    if (failReason === 'discarded') return '이 글은 지금 화면에만 남아 있습니다. 저장하기 전에 이 화면을 떠나지 마세요.';
    if (failReason === 'unkept') return '이 화면은 자동 보관하지 않습니다. 저장하기 전에 복사해 두세요.';
    return `이 브라우저 저장 공간이 차서 자동 보관하지 못했습니다. 저장하기 전에 이 화면을 떠나지 마세요. ${QUOTA_TIP}`;
  };

  const stateMessage = ({ busy = false } = {}) => {
    if (!dirty || busy) return null;
    const photoChg = !!getPhotosChanged();
    const ownLost = ownerMsg(OWNER_LOST_MSG);
    if (!textChanged()) {
      if (photoChg && ownLost) return '고른 사진과 캡션, 계좌 같은 주인 칸은 남지 않습니다. 저장하기 전에 이 화면을 떠나지 마세요.';
      if (photoChg) return '고친 사진·캡션이 있습니다. 저장하기 전에 이 화면을 떠나면 고른 사진과 캡션은 남지 않습니다.';
      if (ownLost) return `${OWNER_LOST_MSG} 저장하기 전에 이 화면을 떠나면 그 칸에 고친 것은 사라집니다.`;
      return '';
    }
    if (failReason) return `고친 내용이 있습니다. ${notKeptText()}`;
    const loss = [photoChg ? '고른 사진과 캡션은 남지 않습니다.' : '', ownLost].filter(Boolean).join(' ');
    return loss ? `${loss} 다른 칸의 고친 내용은 이 브라우저에 자동 보관합니다.` : '고친 내용이 있습니다(이 브라우저에 자동 보관)';
  };

  // 저장 대기는 그대로 둔다. 되돌리는 중에는 다른 창에서 지운 뒤 새로 입력한 글만 다시 보관한다.
  const clearedDuringRevert = () => !!pendingRevert && pendingRevert.editGen !== store.clearGen();
  const flush = () => {
    if (clearedDuringRevert()) onStorageClear();
    if (!guard()) { failReason = null; return { persisted: true, failReason }; }
    if (failReason !== 'unkept' && store.isLoggedOut()) failReason = 'logout';
    // 사람이 버렸거나 지운 글은 화면에서 다시 고칠 때까지 보관하지 않는다(떠날 때 묻는다)
    if (failReason === 'unkept' || failReason === 'logout' || ONLY_HERE.has(failReason)) return { persisted: false, failReason };
    if (!textChanged()) {
      store.drop(screen, id);
      failReason = null;
      return { persisted: false, failReason };
    }
    const res = store.put(screen, id, payload(getState(), { photos: !!getPhotosChanged() }), { parent: restoredSource });
    const persisted = res.ok && isPersisted();
    failReason = persisted ? null : res.reason === 'logout' ? 'logout' : 'quota';
    return { persisted, failReason };
  };

  const markDirty = () => {
    dirty = true;
    if (pendingRevert) pendingRevert.editGen = store.clearGen();
    if (ONLY_HERE.has(failReason)) failReason = null;
  };

  const clearDirty = () => {
    dirty = false;
    failReason = null;
  };

  const markUnkept = () => {
    dirty = true;
    failReason = 'unkept';
  };

  const LEAD = { revert: '되돌리는 중입니다.', reload: '최신 판을 불러오는 중입니다.' };
  const revertPrompt = () => {
    const edited = pendingRevert && !sameRaw(pendingRevert.snap, getState());
    if (pendingRevert?.direct === false) {
      return (edited ? '제안을 보내도 기다리는 동안 고친 글은 자동 보관에 남습니다.' : '제안을 보내면 이 화면에서 고친 내용은 버립니다.')
        + ' 보내지 못하면 자동 보관한 글이 남습니다.';
    }
    return (edited ? '되돌리기에 성공하면 기다리는 동안 고친 칸만 남깁니다.' : '되돌리기에 성공하면 이 화면에서 고친 내용은 버립니다.')
      + ' 실패하면 자동 보관한 글이 남습니다.';
  };
  const leavePrompt = ({ busy = false, busyAction = '', uploading = false } = {}) => {
    flush();
    const txtChg = textChanged();
    const lost = [
      uploading ? '올리던 사진은 남지 않습니다.' : '',
      ownerMsg(`${OWNER_LOST_MSG} 떠나면 그 칸에 고친 것은 사라집니다.`),
      !uploading && getPhotosChanged() ? '고른 사진과 캡션은 남지 않습니다.' : ''
    ].filter(Boolean).join(' ');
    const keep = !dirty || !txtChg ? ''
      : isPersisted() && busy && busyAction === 'revert'
        ? revertPrompt()
      : isPersisted() ? (lost ? '다른 칸의 고친 내용은 이 브라우저에 남아 다음에 되살릴 수 있습니다.' : '고친 내용은 이 브라우저에 남아 다음에 되살릴 수 있습니다.')
        : failReason === 'logout' ? '로그아웃해서 고친 내용을 남기지 않습니다. 떠나면 방금 친 글이 사라집니다.'
          : ONLY_HERE.has(failReason) ? '이 글은 지금 화면에만 남아 있습니다. 떠나면 사라집니다.'
            : failReason === 'quota' ? '이 브라우저 저장 공간이 차서 고친 내용을 남기지 못했습니다. 떠나면 방금 친 글이 사라집니다.'
              : '고친 내용을 이 브라우저에 남기지 못했습니다. 떠나면 방금 친 글이 사라집니다.';
    const lead = lost ? '' : busyAction === 'revert' && pendingRevert?.direct === false ? '되돌리기 제안을 보내는 중입니다.' : busy ? LEAD[busyAction] || '저장하는 중입니다.' : '저장하지 않은 내용이 있습니다.';
    return [lead, lost, keep, '이 화면을 떠날까요?'].filter(Boolean).join(' ');
  };

  // 로그인이 끝났을 때: 남은 것과 남지 않은 것을 따로 말하고, 고친 것이 없으면 다시 로그인하는 법만 알린다(Codex 낮음 1·2)
  const loginMessage = () => {
    flush();
    const txtChg = dirty && textChanged();
    const kept = txtChg && isPersisted();
    const lost = [
      txtChg && !kept ? (failReason === 'logout' ? '로그아웃해서 고친 글은 보관하지 않았습니다.'
        : ONLY_HERE.has(failReason) ? '고친 글은 지금 화면에만 남아 있습니다.'
          : failReason === 'unkept' ? '이 화면의 글은 자동 보관하지 않습니다.'
            : `이 브라우저 저장 공간이 차서 고친 글을 남기지 못했습니다. ${QUOTA_TIP}`) : '',
      getPhotosChanged() ? '고른 사진과 캡션은 이 브라우저에 보관되지 않습니다.' : '',
      ownerMsg('계좌 같은 주인 칸은 이 브라우저에 보관되지 않습니다.')
    ].filter(Boolean);
    return [
      '로그인이 끝났습니다.',
      kept ? '고친 글은 이 브라우저에 남아 있습니다.' : '',
      ...lost,
      lost.length ? '이 창을 닫지 마세요.' : '',
      '"새 창에서 다시 로그인"을 마친 뒤 이 창으로 돌아와 다시 해 주세요.'
    ].filter(Boolean).join(' ');
  };

  const onStorageClear = ({ busy = false } = {}) => {
    if (busy && !clearedDuringRevert()) return;
    if (dirty && !isPersisted()) failReason = 'cleared';
    guard('cleared');
  };

  const onStorageLogout = () => {
    guard('logout');
    failReason = 'logout';
  };

  const beforeRestore = (confirmFn = () => true) => {
    if (getPhotosChanged() && !confirmFn('지금 고른 사진과 캡션을 버리고 보관된 내용을 되살릴까요?')) return false;
    flush();
    if (dirty && textChanged() && !isPersisted() && !confirmFn('지금 고친 내용을 이 브라우저에 보관하지 못했습니다. 버리고 선택한 보관본을 되살릴까요?')) return false;
    const loss = getOwnerLost();
    if (dirty && loss && loss !== 'blank' && !confirmFn('계좌 같은 주인 칸에 고친 내용은 남지 않습니다. 버리고 선택한 보관본을 되살릴까요?')) return false;
    return true;
  };

  const discardDraft = (targetId, expected) => {
    const result = store.discard(screen, targetId, expected);
    if (result.changed) return result;
    guard();
    return result;
  };

  // ---------- 서버의 답 ----------
  const nextBody = data => (kind === 'record' && !data?.post?.body?.length ? oldBody : null);
  // 새 판(data)이 저장소에 들어간 것을 확인한 뒤에만 부른다(원칙 다).
  // 그 판과 같은 보관본을 지우고, 기다리는 동안 바꾼 글(keepState)은 새 기준(at)으로 다시 보관한다.
  // 떠난 화면(alive 아님)은 그사이 사람이 지우거나 버린 보관본을 다시 만들지 않는다
  const settle = ({ alive, data, at, keepState, to = screen, startGen, isNew = false, saved = false }) => {
    const clearedAfter = store.clearGen() !== startGen;
    let wrote = null;
    if (alive || !clearedAfter) {
      // 되살린 뒤 다른 창이 같은 열쇠에 새 글을 썼다면 그 글은 남긴다. 되돌리기에는 적용하지 않는다.
      if (saved && restoredSource) store.dropOrigins(screen, restoredSource);
      if (data) store.pruneMatching(screen, data, { kind, path, base: data, oldBody: nextBody(data), dropId: isNew });
      if (keepState) wrote = store.put(to, id, payload(keepState, at), alive ? {} : { gen: startGen, respectDiscard: true });
      if (!keepState || (wrote.ok && to !== screen)) store.drop(screen, id);
    }
    const saveFailed = !!wrote && !wrote.ok && wrote.reason !== 'discarded' && wrote.reason !== 'cleared';
    const stillHasOld = !!keepState && !wrote?.ok && storedAnywhere(getState());
    if (alive) clearDirty();
    return {
      clearedAfter,
      keepState,
      nextOwnId: keepState ? id : null,
      savedLate: !!wrote?.ok,
      loggedOut: wrote?.reason === 'logout',
      discardedLate: wrote?.reason === 'discarded',
      saveFailed,
      stillHasOld,
      refreshScreens: to === screen ? [screen] : [screen, to]
    };
  };

  const onSaveStart = () => ({ startGen: store.clearGen(), sent: clone(getState()) });

  const onSaveSuccess = ({
    alive, res, savedData, sent, startGen,
    isNew = false, nextScreen = screen, isProposal = false, isBranch = false
  }) => {
    const cur = getState();
    const changed = !sameRaw(cur, sent);
    // 새 제안으로 보냈으면 이 화면의 기준(main)은 그대로다. 제안으로 간 글과 같은 보관본은 정리한다(의심점 라)
    const moved = !isProposal || isBranch;
    const at = moved
      ? { sha: res.sha, base: savedData, oldBody: nextBody(savedData), main: main && { ...main, sha: res.main_sha ?? main.sha }, why: 'late' }
      : { why: 'late' };
    const keepState = !changed ? null : moved ? carryState(kind, savedData, at.oldBody, sent, cur) : clone(cur);
    return { changed, ...settle({ alive, data: savedData, at, keepState, to: moved ? nextScreen : screen, startGen, isNew, saved: true }) };
  };

  // 저장하지 못했다. 떠난 화면이면 지금 글이 남았는지와 보낸 글만 남았는지를 따로 말한다(N58)
  const onSaveFail = ({ alive, sent }) => {
    if (alive) {
      flush();
      const kept = isPersisted();
      return { keptNow: kept, keptCurrent: kept, keptSent: false, photosLost: false };
    }
    const cur = getState();
    const keptCurrent = storedAnywhere(cur);
    return {
      keptNow: keptCurrent,
      keptCurrent,
      keptSent: !keptCurrent && !sameRaw(cur, sent) && storedAnywhere(sent),
      photosLost: !!getPhotosChanged()
    };
  };

  // 409인데 저장소의 최신 글이 보낸 글과 같다(답을 잃은 저장이 들어가 있었다). 저장 성공처럼 그 뒤에 친 글을 이어 받는다(N51)
  const onConflictSame = ({ latestData, latestSha = null, sent = null, isNew = false, nextScreen = screen, main: nextMain = main }) => {
    const cur = getState();
    const changed = !!sent && !sameRaw(cur, sent);
    const at = { sha: latestSha, base: latestData, oldBody: nextBody(latestData), main: nextMain, why: 'late' };
    const keepState = changed ? carryState(kind, latestData, at.oldBody, sent, cur) : null;
    return { changed, ...settle({ alive: true, data: latestData, at, keepState, to: nextScreen, startGen: store.clearGen(), isNew, saved: true }) };
  };

  // "최신으로 새로 불러오기(내 수정 버림)"가 최신 판을 받은 뒤에만 부른다
  const onConflictReloadDone = () => {
    store.drop(screen, id);
    clearDirty();
  };

  // 고치던 제안이 없어졌다(410): 보통 편집 화면(to)의 보관본으로 옮긴다. 옮기지 못하면 이 화면의 보관본을 지우지 않는다
  const onGone410 = ({ to, makePayload, alive = true, startGen = store.clearGen() }) => {
    if (!alive && (store.clearGen() !== startGen || store.isDiscarded(id))) return { kept: false, movedId: null, putLatest: () => false };
    let movedId = null;
    const putLatest = state => {
      const res = movedId ? store.put(to, movedId, makePayload(state)) : store.putNew(to, makePayload(state));
      if (res.ok) movedId = res.id;
      return res.ok;
    };
    const kept = putLatest(getState());
    if (kept) {
      store.drop(screen, id);
      clearDirty();
    } else markUnkept();
    return { kept, movedId, putLatest };
  };

  const onRevertStart = (direct = true) => {
    const startGen = store.clearGen();
    pendingRevert = { startGen, editGen: startGen, snap: clone(getState()), hadEdits: dirty && textChanged(), direct };
    return pendingRevert;
  };

  // 되돌리는 동안 바꾼 칸만 되돌린 판 위에 얹는다. 바꾸지 않은 칸은 본문까지 되돌린 판을 따른다(N60)
  const onRevertSuccess = ({ alive, res, revCtx }) => {
    const cur = getState();
    const cleared = clearedDuringRevert();
    pendingRevert = null;
    const from = revCtx?.snap ?? cur;
    const changedDuringRev = !sameRaw(cur, from);
    const direct = res.mode !== 'proposed' && !!res.content;
    const at = direct ? { sha: res.sha, base: res.content, oldBody: nextBody(res.content), why: 'revert' } : { why: 'revert' };
    const keepState = !changedDuringRev ? null : direct ? carryState(kind, res.content, at.oldBody, from, cur) : clone(cur);
    const result = settle({ alive: alive && !cleared, data: direct ? res.content : null, at, keepState, startGen: revCtx?.editGen ?? store.clearGen() });
    return { changedDuringRev, clearedDuringRevert: cleared, ...result, keptPrior: !alive && revCtx?.hadEdits && !keepState && storedAnywhere(from) };
  };

  // N48: 되돌리지 못했으면 화면의 글·dirty·자기 보관본을 그대로 둔다
  const onRevertFail = ({ alive }) => {
    if (clearedDuringRevert()) onStorageClear();
    pendingRevert = null;
    return { hadEdits: dirty && textChanged(), keptNow: alive ? isPersisted() : dirty && storedAnywhere(getState()) };
  };

  return {
    get id() { return id; },
    restoredSource,
    get screen() { return screen; },
    get kind() { return kind; },
    get path() { return path; },
    get dirty() { return dirty; },
    get failReason() { return failReason; },
    ownerLost: () => !!getOwnerLost(),
    textChanged,
    isPersisted,
    guard,
    stateMessage,
    flush,
    markDirty,
    clearDirty,
    markUnkept,
    leavePrompt,
    loginMessage,
    onStorageClear,
    onStorageLogout,
    beforeRestore,
    discardDraft,
    onSaveStart,
    onSaveSuccess,
    onSaveFail,
    onConflictSame,
    onConflictReloadDone,
    onGone410,
    onRevertStart,
    onRevertSuccess,
    onRevertFail
  };
}
