// 쪽에서 움직이는 부분: 소식 거르기(분야·분류·연도·단체·쪽 번호), 사진 분류, 성과보고 달력, 사랑과 평화 포스트잇 뒤집기, 계좌·이메일 복사. 미리보기 한 파일에서는 #주소로 쪽을 바꾼다.
{
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // 꺾쇠가 줄 끝·줄 머리에 홀로 남지 않게 붙인다(U+2060). tools/lib.mjs의 esc와 같다
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])).replace(/&lt;(?=\S)/g, '&lt;⁠').replace(/(\S)&gt;/g, '$1⁠&gt;');
  const dataEl = $('#site-data');
  const DATA = dataEl ? JSON.parse(dataEl.textContent) : {};
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

  const toast = t => {
    const e = $('#toast'); if (!e) return;
    e.textContent = t; e.classList.remove('hide');
    clearTimeout(toast.k); toast.k = setTimeout(() => e.classList.add('hide'), 2600);
  };

  // ---- 소식 거르기 ----
  // 분야·분류·연도·단체·찾기 조건에 맞는 글을 40건씩 쪽 번호로 나눠 보인다. 조건은 주소(?area=…&kind=…)에 남아 링크로 건넬 수 있다
  function initNews(box) {
    if (box.dataset.ready) return; box.dataset.ready = 1;
    const KEYS = ['area', 'kind', 'year', 'org'];
    const qs = new URLSearchParams(location.search);
    const st = { q: '', page: Math.max(1, parseInt(qs.get('page'), 10) || 1) };
    KEYS.forEach(k => { st[k] = qs.get(k) || '전체'; });
    const data = $$('[data-list] > li', box).map(li => ({ li, area: li.dataset.area, kind: li.dataset.kind, year: li.dataset.year, org: li.dataset.org.split('|'), text: li.dataset.text }));
    const PAGE = 40, list = $('[data-list]', box), pager = $('[data-pager]', box);
    const fit = (d, k) => st[k] === '전체' || (k === 'org' ? d.org.includes(st[k]) : d[k] === st[k]);
    // skip: 그 칸의 단추마다 건수를 셀 때는 그 칸의 조건만 빼고 센다
    const pass = (d, skip) => KEYS.every(k => k === skip || fit(d, k)) && (!st.q || d.text.includes(st.q));
    const save = () => {
      const p = new URLSearchParams();
      KEYS.forEach(k => st[k] !== '전체' && p.set(k, st[k]));
      if (st.page > 1) p.set('page', st.page);
      const s = p.toString();
      history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
    };
    const pageBtns = (pages) => {
      if (pages < 2) return '';
      const cur = st.page, set = new Set([1, pages, cur - 2, cur - 1, cur, cur + 1, cur + 2].filter(n => n >= 1 && n <= pages));
      const nums = [...set].sort((a, b) => a - b);
      let out = `<button type="button" class="pg-b" data-page="${cur - 1}"${cur === 1 ? ' disabled' : ''} aria-label="이전 쪽">이전</button>`;
      nums.forEach((n, i) => {
        if (i && n - nums[i - 1] > 1) out += '<span class="pg-gap" aria-hidden="true">…</span>';
        out += `<button type="button" class="pg-b" data-page="${n}"${n === cur ? ' aria-current="page"' : ''} aria-label="${n}쪽">${n}</button>`;
      });
      return out + `<button type="button" class="pg-b" data-page="${cur + 1}"${cur === pages ? ' disabled' : ''} aria-label="다음 쪽">다음</button>`;
    };
    const apply = scroll => {
      const hit = data.filter(d => pass(d));
      const pages = Math.max(1, Math.ceil(hit.length / PAGE));
      st.page = Math.min(st.page, pages);
      const on = new Set(hit.slice((st.page - 1) * PAGE, st.page * PAGE));
      data.forEach(d => d.li.classList.toggle('hide', !on.has(d)));
      $('[data-count]', box).textContent = hit.length + '건';
      // 단추마다 지금 조건에서 몇 건인지 다시 센다. 0건인 단체는 숨긴다
      for (const k of KEYS) {
        $$(`button[data-${k}]`, box).forEach(b => {
          const v = b.dataset[k], n = v === '전체' ? null : data.filter(d => pass(d, k) && (k === 'org' ? d.org.includes(v) : d[k] === v)).length;
          const el = $('[data-n]', b);
          if (el && n != null) el.textContent = n;
          if (k === 'area' && v === '전체' && el) el.textContent = data.filter(d => pass(d, 'area')).length;
          b.setAttribute('aria-pressed', st[k] === v);
          if (k === 'org' && b.classList.contains('ot')) b.parentElement.classList.toggle('hide', n === 0 && st.org !== v);
          else if (n != null) b.disabled = n === 0 && st[k] !== v;
        });
      }
      pager.innerHTML = pageBtns(pages);
      save();
      if (scroll) list.scrollIntoView({ block: 'start', behavior: calm() });
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.page) { st.page = +b.dataset.page; apply(true); return; }
      const k = KEYS.find(k => b.dataset[k] != null); if (!k) return;
      st[k] = st[k] === b.dataset[k] && k !== 'area' && b.dataset[k] !== '전체' ? '전체' : b.dataset[k];
      st.page = 1; apply(false);
    });
    $('#nq', box).addEventListener('input', e => { st.q = e.target.value.trim().toLowerCase(); st.page = 1; apply(false); });
    apply(false);
  }

  // ---- 사진 분류: 분류 단추를 누르면 그 분류의 현장만 ----
  function initPhoto(box) {
    if (box.dataset.ready) return; box.dataset.ready = 1;
    const secs = $$('.pcat', box);
    const pick = c => {
      secs.forEach(s => s.classList.toggle('hide', c !== '전체' && s.dataset.cat !== c));
      $$('button[data-cat]', box).forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === c));
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-cat]'); if (!b) return;
      pick(b.dataset.cat);
      history.replaceState(null, '', location.pathname + location.search + (b.dataset.cat === '전체' ? '' : '#c-' + encodeURIComponent(b.dataset.cat)));
    });
    const h = decodeURIComponent(location.hash.replace(/^#c-/, ''));
    if (h && secs.some(s => s.dataset.cat === h)) pick(h);
  }

  // ---- 성과보고 달력 ----
  // 날짜가 있는 날은 단추가 되고 누르면 아래에 그날 한 일이 나온다. 날짜 없이 달만 적힌 기록은 '이 달에 한 일'에 함께 보인다
  function initCal(box) {
    if (box.dataset.ready) return; box.dataset.ready = 1;
    const items = JSON.parse($('[data-cal-data]', box).textContent);
    const grid = $('[data-grid]', box), day = $('[data-day]', box);
    const byDay = {}, byMon = {};
    items.forEach(x => {
      const m = x.d.slice(0, 7);
      (byMon[m] = byMon[m] || []).push(x);
      if (x.d.length >= 10) (byDay[x.d] = byDay[x.d] || []).push(x);
    });
    const months = Object.keys(byMon).sort();
    if (!months.length) return;
    let mi = months.length - 1, sel = null;
    const dot = d => d.replace(/-/g, '.');
    const row = x => `<li><span class="dt">${esc(dot(x.d))}</span><span>${x.u ? `<a href="${esc(x.u)}"${/^https?:/.test(x.u) ? ' target="_blank" rel="noopener"' : ''}>${esc(x.t)}</a>` : esc(x.t)}<span class="o">${esc(x.o)} · ${esc(x.k)}</span></span></li>`;
    const show = () => {
      const m = months[mi], [y, mo] = m.split('-').map(Number);
      if (sel) {
        const a = byDay[sel] || [];
        day.innerHTML = `<h3>${mo}월 ${+sel.slice(8)}일에 한 일 <span class="src">${a.length}건</span></h3><ul class="al">${a.map(row).join('')}</ul><p><button type="button" class="more lnk" data-all>${mo}월 기록 모두 보기</button></p>`;
      } else {
        const a = byMon[m] || [];
        day.innerHTML = `<h3>${y}년 ${mo}월에 한 일 <span class="src">${a.length}건</span></h3><ul class="al">${a.map(row).join('')}</ul>`;
      }
    };
    const draw = () => {
      const m = months[mi], [y, mo] = m.split('-').map(Number);
      const first = new Date(y, mo - 1, 1).getDay(), last = new Date(y, mo, 0).getDate();
      let cells = '';
      for (let i = 0; i < first; i++) cells += '<span class="c0"></span>';
      for (let d = 1; d <= last; d++) {
        const k = `${m}-${String(d).padStart(2, '0')}`, n = (byDay[k] || []).length;
        cells += n ? `<button type="button" class="c1" data-d="${k}"${sel === k ? ' aria-pressed="true"' : ' aria-pressed="false"'} aria-label="${mo}월 ${d}일, ${n}건">${d}<i>${n}</i></button>` : `<span class="c2">${d}</span>`;
      }
      grid.innerHTML = `<div class="cal-h"><button type="button" class="sc" data-m="-1"${mi === 0 ? ' disabled' : ''} aria-label="이전 달">‹</button><h3>${y}년 ${mo}월 <span class="src">${(byMon[m] || []).length}건</span></h3><button type="button" class="sc" data-m="1"${mi === months.length - 1 ? ' disabled' : ''} aria-label="다음 달">›</button></div>
<div class="cal-w" aria-hidden="true"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div><div class="cal-c">${cells}</div>`;
      show();
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.m) { mi = Math.min(months.length - 1, Math.max(0, mi + Number(b.dataset.m))); sel = null; draw(); }
      else if (b.dataset.d) { sel = sel === b.dataset.d ? null : b.dataset.d; draw(); }
      else if (b.dataset.all != null) { sel = null; draw(); }
    });
    draw();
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
    $$('[data-photo]', root).forEach(initPhoto);
    $$('[data-cal]', root).forEach(initCal);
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
