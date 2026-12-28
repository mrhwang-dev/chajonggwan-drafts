// 화면에서 바로 고치기. '이 쪽 고치기' 옆 단추를 눌렀을 때만 site.js가 불러온다.
// 저장된 글과 화면의 글이 똑같은 곳만 연다. 저장은 하지 않고 고친 것을 관리자 편집 화면에 넘긴다(admin/app.js takeInline).
// 누가 고칠 수 있는지, 값이 맞는지, 바뀌는 곳 확인은 모두 그 화면과 서버가 그대로 맡는다.
const page0 = t => t === 'page/photos';
export const INLINE_KEY = 'chajonggwan-inline-v10';
const flat = s => String(s ?? '').replace(/\u2060/g, '').replace(/\s+/g, ' ').trim();
// 글이 아닌 칸과 주인만 고치는 칸(functions/_lib/rules.js OWNER_FIELDS)은 열지 않는다
const SKIP = new Set(['url', 'img', 'img_m', 'more_imgs', 'imgs', 'images', 'to', 'news', 'cat', 'caption', 'key', 'id', 'archive', 'from', 'source', 'sources', 'records', 'email', 'account', 'account_label', 'parti', 'form', 'notion_title', 'new_v7', 'hero_old', 'press_mentions_old', 'note', 'needs_check', 'orig', 'aliases', 'long_read', 'intro']);
// 쪽 글은 짧은 말이 화면의 고정된 말('소식', '성과')과 우연히 같을 수 있어 여덟 글자부터 연다
const MIN = 8;

// 단체 카드에 did_groups가 있으면 화면은 그것만 보이므로 같은 글이 든 did는 건너뛴다
function* walk(v, path = []) {
  if (typeof v === 'string') { yield [path, v]; return; }
  if (!v || typeof v !== 'object') return;
  for (const [k, x] of Object.entries(v)) if (!k.startsWith('_') && !SKIP.has(k) && !(k === 'did' && v.did_groups?.length)) yield* walk(x, [...path, Array.isArray(v) ? Number(k) : k]);
}
export function sourceTexts(target, file) {
  if (!target.startsWith('record/')) return [...walk(file.data)].filter(([, s]) => /[가-힣]/.test(s) && flat(s).length >= MIN);
  const r = file.data, body = (r.post?.body?.length ? r.post : file.old_body)?.body || [];
  return [[['title'], r.title], [['lead'], r.lead], ...body.map((s, i) => [['body', i], s])].filter(([, s]) => s);
}
// 그 자리의 편집 화면으로 바로 가는 단추. 번호는 화면에 보이는 차례다(admin/app.js spotPath가 숨긴 항목을 빼고 센다)
export function placesOf(target, main) {
  const all = s => [...main.querySelectorAll(s)];
  const page = target.replace(/^page\//, '');
  if (target.startsWith('record/')) return all('.post').slice(0, 1).map(el => [el, target + '/at/images', '본문 사진 고치기']);
  if (page === 'story') return all('section.ch').map((el, i) => [el, `page/story/at/chapters.${i + 1}`, '이 장의 사진과 글 고치기']);
  if (page === 'career') return all('.tp[id^="tp-"]').map(el => { const [, a, b] = el.id.split('-'); return [el, `page/career/at/stages.${a}.topics.${b}`, '이 주제의 사진과 글 고치기']; });
  if (page === 'love') return all('.notes > .nt').map((el, i) => [el, `page/love/at/items.${i + 1}`, '이 쪽지 고치기']);
  if (page === 'npo') return [...all('.org').map(el => [el, 'cards', el.querySelector('h3')]), ...all('.pj').map(el => [el, 'more', el.querySelector('h4 .on')])]
    .filter(([, , name]) => name).map(([el, list, name]) => [el, `page/npo/at/${list}.=${flat(name.textContent)}`, '이 단체의 사진과 글 고치기']);
  if (page === 'photos') return all('#photo').map(el => [el, 'photos', '사진 고르기(싣기·빼기·순서·분류)']);
  return [];
}
async function load(main, adminUrl) {
  if (main.dataset.edit === 'page/photos') return { data: {} }; // 사진 쪽은 현장마다 파일이 따로라 '사진 고르기' 화면에서 고친다
  const src = main.dataset.file;
  if ('demo' in main.dataset) {
    const d = await (await fetch(new URL('data/demo.json', adminUrl))).json();
    if (!src.startsWith('content/records/')) return Object.values(d.files).find(f => f.path === src);
    const r = d.records.find(x => x.path === src);
    return r && { data: r.data, old_body: d.bodies?.[r.data.id] };
  }
  const res = await fetch(new URL('api/file?path=' + encodeURIComponent(src), adminUrl), { credentials: 'same-origin' });
  if (!res.ok || !/json/.test(res.headers.get('content-type') || '')) throw new Error('login');
  return res.json();
}

export async function start({ main, adminUrl, bar, onStop }) {
  const target = main.dataset.edit;
  const file = await load(main, adminUrl);
  if (!file) throw new Error('missing');
  const by = new Map();
  for (const [path, s] of sourceTexts(target, file)) { const k = flat(s); by.set(k, by.has(k) ? null : { path, before: s }); }
  const spots = [];
  const no = 'a, button, nav, summary, label, .edit-here, .nt-c, [data-list]';
  for (const el of main.querySelectorAll('h1, h2, h3, h4, p, li, span, b, dd, dt, td, blockquote, figcaption, div')) {
    const src = by.get(flat(el.textContent));
    if (!src || src.used || el.closest(no) || el.querySelector('a, button, img')) continue;
    if ([...el.children].some(c => flat(c.textContent) === flat(el.textContent))) continue; // 더 안쪽 요소를 고친다
    src.used = true;
    spots.push({ ...src, el, html: el.innerHTML, shown: flat(el.textContent) });
  }

  const hero = main.querySelector('.hero');
  const change = document.createElement('a');
  if (hero) {
    change.href = new URL('#hero', adminUrl);
    change.className = 'btn hero-change';
    change.textContent = '표지 사진 바꾸기';
    change.target = '_blank'; change.rel = 'noopener';
    hero.append(change);
  }
  const jumps = placesOf(target, main).map(([el, to, text]) => {
    const a = document.createElement('a');
    a.href = new URL('#' + to.split('/').map(encodeURIComponent).join('/'), adminUrl);
    a.className = 'btn edit-jump'; a.textContent = text; a.target = '_blank'; a.rel = 'noopener'; a.style.margin = '12px 0';
    if (page0(target)) el.prepend(a); else el.append(a);
    return a;
  });
  const count = document.createElement('span'), save = document.createElement('button'), quit = document.createElement('button');
  const panel = document.createElement('div');
  panel.className = 'edit-bar'; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', '화면에서 고치기');
  count.setAttribute('role', 'status');
  save.type = quit.type = 'button'; save.className = 'btn'; quit.className = 'btn ghost';
  save.textContent = '확인하고 저장'; quit.textContent = '그만두기';
  panel.append(count, save, quit);
  const changed = () => spots.filter(s => flat(s.el.textContent) !== s.shown);
  const draw = () => {
    const n = changed().length;
    count.textContent = !spots.length ? jumps.length ? '단추를 누르면 그 자리의 편집 화면이 새 창에서 열립니다.' : '이 쪽에는 바로 고칠 수 있는 글이 없습니다. ‘그만두기’를 누른 뒤 ‘이 쪽 고치기’로 고쳐 주세요.' : n ? `고친 곳 ${n}군데` : '점선이 있는 글을 눌러 고치세요. 사진과 항목은 그 자리의 단추로 고칩니다.';
    save.disabled = !n;
  };
  const leave = e => { if (changed().length) { e.preventDefault(); e.returnValue = ''; } };
  const ac = new AbortController(), on = (el, t, f) => el.addEventListener(t, f, { signal: ac.signal });
  const stop = () => {
    ac.abort();
    for (const s of spots) { s.el.innerHTML = s.html; for (const a of ['contenteditable', 'data-spot', 'role', 'aria-label', 'spellcheck', 'tabindex']) s.el.removeAttribute(a); }
    change.remove(); jumps.forEach(a => a.remove()); panel.remove(); document.documentElement.classList.remove('editing'); onStop();
  };
  for (const s of spots) {
    const { el } = s;
    try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
    el.dataset.spot = ''; el.spellcheck = false;
    on(el, 'input', draw);
    on(el, 'keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter') e.preventDefault(); // 문단 나누기는 편집 화면에서
      if (e.key === 'Escape') { el.innerHTML = s.html; draw(); el.blur(); }
    });
    // 서식과 줄바꿈 없이 글만 붙인다
    on(el, 'paste', e => { e.preventDefault(); document.execCommand('insertText', false, flat(e.clipboardData.getData('text/plain'))); });
    on(el, 'drop', e => e.preventDefault());
  }
  on(window, 'beforeunload', leave);
  on(quit, 'click', () => { if (!changed().length || confirm('고친 내용을 버리고 그만둘까요?')) stop(); });
  on(save, 'click', () => {
    const list = changed();
    const empty = list.find(s => !flat(s.el.textContent));
    if (empty) { count.textContent = '비운 글이 있어 저장할 수 없습니다. 글을 다시 채워 주세요. 아예 지우려면 ‘그만두기’를 누른 뒤 ‘이 쪽 고치기’에서 지워 주세요.'; empty.el.focus(); return; }
    try { sessionStorage.setItem(INLINE_KEY, JSON.stringify({ target, edits: list.map(s => ({ path: s.path, before: s.before, after: flat(s.el.textContent) })) })); }
    catch { count.textContent = '이 브라우저에서는 고친 글을 편집 화면으로 옮길 수 없습니다. ‘그만두기’를 누른 뒤 ‘이 쪽 고치기’에서 다시 고쳐 주세요.'; return; }
    ac.abort();
    location.href = new URL('#' + target, adminUrl).href;
  });
  document.documentElement.classList.add('editing');
  document.body.append(panel);
  draw();
  // 첫 칸이 화면 밖이거나 아래 띠에 가리면 보이는 곳으로 옮겨, 켜졌는지 바로 알게 한다
  const first = spots[0]?.el;
  first?.focus({ preventScroll: true });
  const box = first?.getBoundingClientRect();
  if (box && (box.top < 0 || box.bottom > innerHeight - panel.offsetHeight)) first.scrollIntoView({ block: 'center' });
}
