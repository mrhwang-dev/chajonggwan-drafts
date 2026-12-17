// 쪽에서 움직이는 부분: 소식 거르기(단체 줄 넘기기 포함), 사랑과 평화 포스트잇 뒤집기, 계좌·이메일 복사. 미리보기 한 파일에서는 #주소로 쪽을 바꾼다.
{
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // 꺾쇠가 줄 끝·줄 머리에 홀로 남지 않게 붙인다(U+2060). tools/lib.mjs의 esc와 같다
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])).replace(/&lt;(?=\S)/g, '&lt;\u2060').replace(/(\S)&gt;/g, '$1\u2060&gt;');
  const safe = u => /^https?:\/\//.test(u || '') ? esc(u) : '';
  const dataEl = $('#site-data');
  const DATA = dataEl ? JSON.parse(dataEl.textContent) : {};

  const toast = t => {
    const e = $('#toast'); if (!e) return;
    e.textContent = t; e.classList.remove('hide');
    clearTimeout(toast.k); toast.k = setTimeout(() => e.classList.add('hide'), 2600);
  };

  // ---- 소식 거르기 ----
  function initNews(box) {
    if (box.dataset.ready) return; box.dataset.ready = 1;
    const qs = new URLSearchParams(location.search);
    const st = { kind: qs.get('kind') || '전체', org: qs.get('org') || '전체', q: '' };
    const items = $$('[data-list] li', box);
    // 글이 많아 한 번에 48건씩 보인다. 거르는 조건이 바뀌면 처음 48건으로 돌아간다
    const PAGE = 48, more = $('[data-more]', box);
    let lim = PAGE;
    const apply = keep => {
      if (keep !== true) lim = PAGE;
      let m = 0;
      for (const li of items) {
        const ok = (st.kind === '전체' || li.dataset.kind === st.kind) && (st.org === '전체' || li.dataset.org === st.org) && (!st.q || li.dataset.text.includes(st.q));
        li.classList.toggle('hide', !ok || m >= lim);
        if (ok) m++;
      }
      $('[data-count]', box).textContent = m + '건';
      if (more) { more.hidden = m <= lim; more.textContent = `더 보기 (${m - lim}건 남음)`; }
      $$('[data-kind]', box).forEach(b => b.tagName === 'BUTTON' && b.setAttribute('aria-pressed', b.dataset.kind === st.kind));
      $$('button[data-org]', box).forEach(b => b.setAttribute('aria-pressed', b.dataset.org === st.org));
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.tagName === 'BUTTON' && b.dataset.kind) { st.kind = b.dataset.kind; apply(); }
      else if (b.dataset.org) { st.org = b.dataset.org; apply(); }
    });
    $('#nq', box).addEventListener('input', e => { st.q = e.target.value.trim().toLowerCase(); apply(); });
    if (more) more.addEventListener('click', () => { lim += PAGE; apply(true); });
    // 단체 줄: 단체가 많아 옆으로 밀어 본다. 넓은 화면에서는 양옆 단추로 넘긴다
    const row = $('[data-orgs]', box);
    if (row) {
      const btns = $$('[data-scroll]', box);
      const sync = () => { btns[0].disabled = row.scrollLeft < 4; btns[1].disabled = row.scrollLeft + row.clientWidth > row.scrollWidth - 4; };
      btns.forEach(b => b.addEventListener('click', () => row.scrollBy({ left: Number(b.dataset.scroll) * row.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })));
      row.addEventListener('scroll', sync, { passive: true });
      addEventListener('resize', sync);
      sync();
    }
    apply();
  }

  // ---- 공통 클릭 ----
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    // 사랑과 평화: 사진 ↔ 이야기
    if (b.classList.contains('nt-b')) { b.setAttribute('aria-expanded', b.getAttribute('aria-expanded') !== 'true'); return; }
    if (b.dataset.copy) {
      const v = b.dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast(b.dataset.msg || '복사했습니다'), () => toast(v));
    }
  });

  const initAll = (root = document) => {
    $$('[data-news]', root).forEach(initNews);
  };

  // ---- 미리보기: #주소로 쪽 바꾸기 ----
  if (DATA.preview) {
    const views = $$('main > section[data-v]');
    const show = () => {
      const h = location.hash.slice(1) || 'home';
      const v = views.find(s => s.dataset.v === h) || views[0];
      views.forEach(s => s.classList.toggle('hide', s !== v));
      $$('nav.mn a').forEach(a => a.dataset.r === v.dataset.top ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
      document.title = v.dataset.title || document.title;
      initAll(v);
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', show);
    show();
  } else initAll();
}
