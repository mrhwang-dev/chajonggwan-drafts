// 쪽에서 움직이는 부분: 소식 거르기, 성과보고 달력, 계좌·이메일 복사. 미리보기 한 파일에서는 #주소로 쪽을 바꾼다.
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
    const apply = () => {
      let m = 0;
      for (const li of items) {
        const ok = (st.kind === '전체' || li.dataset.kind === st.kind) && (st.org === '전체' || li.dataset.org === st.org) && (!st.q || li.dataset.text.includes(st.q));
        li.classList.toggle('hide', !ok);
        if (ok) m++;
      }
      $('[data-count]', box).textContent = m + '건';
      $$('[data-kind]', box).forEach(b => b.tagName === 'BUTTON' && b.setAttribute('aria-pressed', b.dataset.kind === st.kind));
      $$('button[data-org]', box).forEach(b => b.setAttribute('aria-pressed', b.dataset.org === st.org));
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.tagName === 'BUTTON' && b.dataset.kind) { st.kind = b.dataset.kind; apply(); }
      else if (b.dataset.org) { st.org = b.dataset.org; apply(); }
    });
    $('#nq', box).addEventListener('input', e => { st.q = e.target.value.trim().toLowerCase(); apply(); });
    apply();
  }

  // ---- 성과보고 달력 ----
  function initReport(box) {
    if (box.dataset.ready) return; box.dataset.ready = 1;
    const ev = DATA.events || [];
    const t = new Date();
    const nowKey = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0');
    const withDay = ev.filter(e => e.d.length === 10 && e.d.slice(0, 7) <= nowKey);
    let cur = withDay.length ? withDay[0].d.slice(0, 7) : nowKey;
    const draw = () => {
      const [y, m] = cur.split('-').map(Number);
      const key = cur;
      const days = {}, monthOnly = [];
      ev.forEach(e => { if (e.d.startsWith(key)) { if (e.d.length === 10) (days[+e.d.slice(8)] = days[+e.d.slice(8)] || []).push(e); else monthOnly.push(e); } });
      const first = new Date(y, m - 1, 1).getDay(), n = new Date(y, m, 0).getDate();
      let cells = ['일', '월', '화', '수', '목', '금', '토'].map(w => `<div class="wd">${w}</div>`).join('');
      for (let i = 0; i < first; i++) cells += '<div class="day e"></div>';
      for (let d = 1; d <= n; d++) cells += `<div class="day${days[d] ? ' has' : ''}"${days[d] ? ` title="${esc(days[d].map(e => e.t).join(' / '))}"` : ''}>${d}</div>`;
      $('[data-grid]', box).innerHTML = cells;
      $('[data-month]', box).textContent = `${y}년 ${m}월`;
      $('[data-mtitle]', box).textContent = `${m}월에 한 일`;
      const list = Object.keys(days).sort((a, b) => b - a).flatMap(d => days[d]).concat(monthOnly);
      $('[data-mlist]', box).innerHTML = list.length ? list.map(e => `<li><span class="dt">${esc(e.d.replace(/-/g, '.'))}</span><span class="tg"><b>${esc(e.k || '성과')}</b>${esc(e.o)}</span><span>${safe(e.u) ? `<a href="${safe(e.u)}" target="_blank" rel="noopener">${esc(e.t)}</a>` : esc(e.t)}</span></li>`).join('') : '<li class="mute">이 달의 기록이 없습니다.</li>';
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-cal]'); if (!b) return;
      const [y, m] = cur.split('-').map(Number);
      const d = new Date(y, m - 1 + Number(b.dataset.cal), 1);
      cur = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      draw();
    });
    draw();
  }

  // ---- 공통 클릭 ----
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.copy) {
      const v = b.dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast(b.dataset.msg || '복사했습니다'), () => toast(v));
    }
  });

  const initAll = (root = document) => {
    $$('[data-news]', root).forEach(initNews);
    $$('[data-report]', root).forEach(initReport);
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
