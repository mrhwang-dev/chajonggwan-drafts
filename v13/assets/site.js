// 쪽에서 움직이는 부분: 소식 거르기(분야·분류·연도·단체 카드·쪽 번호), 사진 분류, 성과보고 달력, 사랑과 평화 포스트잇 뒤집기, 계좌·이메일 복사. 미리보기 한 파일에서는 #주소로 쪽을 바꾼다.
{
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // 꺾쇠가 줄 끝·줄 머리에 홀로 남지 않게 붙인다(U+2060). tools/lib.mjs의 esc와 같다
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])).replace(/&lt;(?=\S)/g, '&lt;⁠').replace(/(\S)&gt;/g, '$1⁠&gt;');
  const dataEl = $('#site-data');
  const DATA = dataEl ? JSON.parse(dataEl.textContent) : {};
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

  // 창을 띄울 때 없어지는 스크롤 막대의 폭(site.css의 --sbw)
  const root = document.documentElement;
  const bar = () => { if (!$('dialog[open]')) root.style.setProperty('--sbw', innerWidth - root.clientWidth + 'px'); };
  bar(); addEventListener('resize', bar); addEventListener('load', bar);

  // 그림을 못 받았거나, 화면에 들어온 지 10초가 지나도록 첫 응답이 없으면 두 번까지 다시 받는다.
  // naturalWidth는 파일 앞부분만 와도 생기므로, 느리게라도 받고 있는 그림은 건드리지 않는다
  const retry = img => {
    const n = +(img.dataset.retry || 0);
    if (img.naturalWidth || n > 1 || !/^https?:/.test(img.src)) return;
    img.dataset.retry = n + 1;
    const u = new URL(img.src);
    u.searchParams.set('retry', n + 1);
    img.removeAttribute('srcset');
    img.loading = 'eager';
    img.src = u.href;
    setTimeout(retry, 1e4, img);
  };
  addEventListener('error', e => { if (e.target?.tagName === 'IMG') setTimeout(retry, 800, e.target); }, true);
  const seen = window.IntersectionObserver && new IntersectionObserver(list => list.forEach(e => {
    if (!e.isIntersecting) return;
    seen.unobserve(e.target); setTimeout(retry, 1e4, e.target);
  }));
  $$('img').forEach(img => { if (img.complete && !img.naturalWidth && img.currentSrc) retry(img); else seen?.observe(img); });

  // popover의 기본 동작은 스크립트 없이도 열기, 바깥 클릭, Esc를 지원한다.
  const menu = $('#menu'), trigger = $('.menu-button');
  if (menu && trigger && menu.hidePopover) {
    trigger.setAttribute('aria-expanded', 'false');
    menu.addEventListener('toggle', e => {
      const open = e.newState === 'open';
      trigger.setAttribute('aria-expanded', String(open));
      if (open) $('a', menu).focus({ preventScroll: true });
    });
    menu.addEventListener('click', e => { if (e.target.closest('a')) menu.hidePopover(); });
    menu.addEventListener('keydown', e => {
      const links = $$('a', menu);
      if (e.key === 'Escape') { e.preventDefault(); menu.hidePopover(); trigger.focus({ preventScroll: true }); }
      if (e.key === 'Tab' && e.target === (e.shiftKey ? links[0] : links.at(-1))) {
        e.preventDefault(); links[e.shiftKey ? links.length - 1 : 0].focus({ preventScroll: true });
      }
    });
  }
  const join = $('#join');
  if (join?.showModal) {
    $('.give').addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); join.showModal(); $('a', join).focus();
    });
    join.addEventListener('click', e => {
      if (e.target === join || e.target.closest('[data-close], a')) join.close();
    });
  }

  const toast = t => {
    const e = $('#toast'); if (!e) return;
    e.textContent = t; e.classList.remove('hide');
    clearTimeout(toast.k); toast.k = setTimeout(() => e.classList.add('hide'), 2600);
  };

  // ---- 소식 거르기 ----
  // 분야(탭)·분류·연도(고르기 상자)·찾기 조건에 맞는 글을 40건씩 쪽 번호로 나눠 보인다. 조건은 주소(?area=…&kind=…)에 남아 링크로 건넬 수 있다.
  // 외주용역을 고르면 갈래(촬영·강의 및 강연·행사 참여 …) 고르기 상자가 나온다.
  // 예전 주소의 ?org=… 도 그대로 거른다(단체 거르기 풀기 단추가 보인다)
  function initNews(box) {
    if (box.dataset.ready) return; box.dataset.ready = 1;
    const KEYS = ['area', 'sub', 'kind', 'year', 'org'];
    const qs = new URLSearchParams(location.search);
    const st = { q: qs.get('q') || '', page: Math.max(1, parseInt(qs.get('page'), 10) || 1), open: false };
    KEYS.forEach(k => { st[k] = qs.get(k) || '전체'; });
    if (st.org === '공익저널') st.org = '틈새꽃'; // 두 이름을 하나로 합치기 전의 주소
    for (const sel of $$('select[data-sel]', box)) {
      const k = sel.dataset.sel;
      if (![...sel.options].some(o => o.value === st[k])) st[k] = '전체';
    }
    if (!$$('button[data-area]', box).some(b => b.dataset.area === st.area)) st.area = '전체';
    if (st.area !== '외주용역') st.sub = '전체';
    if (!$('[data-sel="org"]', box)) st.org = '전체';
    const data = $$('[data-list] > li', box).map(li => ({ li, area: li.dataset.area.split('|'), sub: li.dataset.sub, kind: li.dataset.kind.split('|'), year: li.dataset.year, org: li.dataset.org.split('|'), text: li.dataset.text }));
    // '단체와 이력'은 전체에서는 접혀 있고, 분야를 누르면 그 분야 단체만 펼쳐진다. 펼치기 단추로 열고 닫는다(차종관 요청)
    const orgs = $$('[data-orgs] > li', box), orgList = $('[data-orgs]', box), orgTog = $('[data-orgtoggle]', box), note = $('[data-orgnote]', box);
    const subSel = $('[data-subsel]', box);
    const autoOpen = () => { st.open = st.area !== '전체' && st.org === '전체'; };
    autoOpen();
    const PAGE = 40, list = $('[data-list]', box), pager = $('[data-pager]', box);
    const fit = (d, k) => st[k] === '전체' || (Array.isArray(d[k]) ? d[k].includes(st[k]) : d[k] === st[k]);
    const pass = (d, skip) => KEYS.every(k => k === skip || (skip === 'area' && k === 'sub') || fit(d, k)) && (!st.q || d.text.includes(st.q.trim().toLowerCase()));
    const save = () => {
      const p = new URLSearchParams();
      KEYS.forEach(k => st[k] !== '전체' && p.set(k, st[k]));
      if (st.q) p.set('q', st.q);
      if (st.page > 1) p.set('page', st.page);
      const s = p.toString();
      history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash);
    };
    const pageBtns = (pages) => {
      if (pages < 2) return '';
      const cur = st.page, near = matchMedia('(max-width: 480px)').matches ? [cur] : [cur - 2, cur - 1, cur, cur + 1, cur + 2];
      const set = new Set([1, pages, ...near].filter(n => n >= 1 && n <= pages));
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
      $('[data-count]', box).textContent = pages > 1 ? `${hit.length}건 · ${st.page}/${pages}쪽` : hit.length + '건';
      // 분야 탭: 지금 조건에서 몇 건인지 다시 센다
      $$('button[data-area]', box).forEach(b => {
        const v = b.dataset.area, el = $('[data-n]', b);
        const n = data.filter(d => pass(d, 'area') && (v === '전체' || d.area.includes(v))).length;
        if (el) el.textContent = n;
        b.setAttribute('aria-pressed', st.area === v);
        b.disabled = n === 0 && st.area !== v;
      });
      // 분류·연도 고르기 상자: 항목마다 건수를 다시 세고 0건은 고를 수 없게 한다
      $$('select[data-sel]', box).forEach(sel => {
        const k = sel.dataset.sel;
        const counts = new Map();
        for (const d of data) {
          if (!pass(d, k)) continue;
          for (const v of [d[k]].flat()) counts.set(v, (counts.get(v) || 0) + 1);
        }
        [...sel.options].forEach(o => {
          if (o.value === '전체') return;
          const n = counts.get(o.value) || 0;
          o.textContent = `${o.dataset.label} (${n})`; o.disabled = n === 0 && st[k] !== o.value;
        });
        sel.value = st[k];
      });
      if (orgs.length) {
        const mine = orgs.filter(li => st.area === '전체' || li.dataset.oarea === st.area);
        orgs.forEach(li => li.classList.toggle('hide', !mine.includes(li)));
        orgList.classList.toggle('open', st.open);
        orgTog.setAttribute('aria-expanded', st.open);
        $('[data-otl]', orgTog).textContent = st.open ? '접기' : '펼치기';
        $('[data-on]', orgTog).textContent = mine.length + '곳';
        const sec = orgs[0].closest('section'); if (sec) sec.classList.toggle('hide', !mine.length);
      }
      if (subSel) subSel.classList.toggle('hide', st.area !== '외주용역');
      if (note) { note.classList.toggle('hide', st.org === '전체'); $('span', note).textContent = st.org === '전체' ? '' : `단체: ${st.org}`; }
      const empty = $('[data-empty]', box);
      if (empty) empty.classList.toggle('hide', hit.length > 0);
      pager.innerHTML = pageBtns(pages);
      save();
      if (scroll) {
        $('li:not(.hide) a', list)?.focus({ preventScroll: true });
        list.scrollIntoView({ block: 'start', behavior: calm() });
      }
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.page) { st.page = +b.dataset.page; apply(true); return; }
      if (b.dataset.area != null) { st.area = b.dataset.area; if (st.area !== '외주용역') st.sub = '전체'; autoOpen(); st.page = 1; apply(false); return; }
      if (b.dataset.orgtoggle != null) { st.open = !st.open; apply(false); return; }
      if (b.dataset.org != null) { st.org = '전체'; st.page = 1; apply(false); return; }
      if (b.dataset.reset != null) { KEYS.forEach(k => { st[k] = '전체'; }); st.q = ''; st.open = false; st.page = 1; const qi = $('#nq', box); if (qi) qi.value = ''; apply(false); }
    });
    box.addEventListener('change', e => {
      const s = e.target.closest('select[data-sel]'); if (!s) return;
      st[s.dataset.sel] = s.value; st.page = 1; apply(false);
    });
    const q = $('#nq', box);
    if (q) {
      q.value = st.q;
      q.addEventListener('input', () => { st.q = q.value; st.page = 1; apply(false); });
      addEventListener('pageshow', () => { q.value = st.q; });
    }
    apply(false);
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
    box.closest('#report').querySelector('[data-cal-help]').hidden = false;
    const now = Date.now();
    const kst = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
    const today = kst(now), start = kst(now - 9 * 86400000);
    const recent = items.filter(x => x.d.length === 10 && start <= x.d && x.d <= today);
    const current = months.indexOf(today.slice(0, 7));
    const initial = current < 0 ? months.length - 1 : current;
    let mi = initial, sel = null, monthly = false;
    const dot = d => d.replace(/-/g, '.');
    const row = x => `<li><span class="dt">${esc(dot(x.d))}</span><span>${x.u ? `<a href="${esc(x.u)}"${/^https?:/.test(x.u) ? ' target="_blank" rel="noopener"' : ''}>${esc(x.t)}</a>` : esc(x.t)}<span class="o">${esc(x.o)} · ${esc(x.k)}</span></span></li>`;
    const show = () => {
      const m = months[mi], [y, mo] = m.split('-').map(Number);
      const a = sel ? byDay[sel] : monthly ? byMon[m] : recent;
      const title = sel ? `${mo}월 ${+sel.slice(8)}일에 한 일` : monthly ? `${y}년 ${mo}월에 한 일` : '최근 열흘 동안 한 일';
      const list = a.length ? `<ul class="al">${a.map(row).join('')}</ul>` : '<p>최근 열흘 동안 올린 일이 없습니다. 달력에서 날짜를 눌러 보세요.</p>';
      const back = sel || monthly ? '<p><button type="button" class="more lnk" data-all>최근 열흘 동안 한 일 보기</button></p>' : '';
      day.innerHTML = `<h3>${title} <span class="src">${a.length}건</span></h3>${list}${back}`;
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
      const prevSvg = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
      const nextSvg = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
      grid.innerHTML = `<div class="cal-h"><button type="button" class="sc" data-m="-1"${mi === 0 ? ' disabled' : ''} aria-label="이전 달">${prevSvg}</button><h3>${y}년 ${mo}월 <span class="src">${(byMon[m] || []).length}건</span></h3><button type="button" class="sc" data-m="1"${mi === months.length - 1 ? ' disabled' : ''} aria-label="다음 달">${nextSvg}</button></div>
<div class="cal-w" aria-hidden="true"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div><div class="cal-c">${cells}</div>`;
      show();
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.m) { mi = Math.min(months.length - 1, Math.max(0, mi + Number(b.dataset.m))); monthly = true; sel = null; draw(); }
      else if (b.dataset.d) { sel = sel === b.dataset.d ? null : b.dataset.d; draw(); }
      else if (b.dataset.all != null) {
        const previous = sel;
        mi = initial; monthly = false; sel = null; draw();
        ($(`[data-d="${previous}"]`, grid) || $('[data-d]', grid) || $('[data-m]:enabled', grid))?.focus();
        return;
      } else return;
      const target = b.dataset.m ? `[data-m="${b.dataset.m}"]:enabled` : `[data-d="${b.dataset.d}"]`;
      ($(target, grid) || $('[data-m]:enabled', grid))?.focus();
    });
    draw();
  }

  // ---- 사랑과 평화: 사진 넘기기 ----
  // 사진 띠를 옆으로 넘기면 같은 쪽지의 다음 사진이 나온다. 화살표 단추와 키보드 ←→로도 넘긴다
  function initNotes(root) {
    const topics = $('.topics', root);
    if (topics && !topics.dataset.ready) {
      topics.dataset.ready = '1';
      const buttons = $$('button', topics);
      const pick = topic => {
        if (!buttons.some(b => b.dataset.topic === topic)) topic = '전체';
        buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.topic === topic)));
        $$('.nt', root).forEach(li => li.hidden = topic !== '전체' && li.dataset.topic !== topic);
        dispatchEvent(new Event('resize'));
      };
      topics.addEventListener('click', e => {
        const topic = e.target.closest('button')?.dataset.topic;
        if (!topic) return;
        pick(topic);
        const prefix = DATA.preview ? '#love' : '';
        history.replaceState(null, '', location.pathname + location.search + prefix + (topic === '전체' ? '' : '#' + encodeURIComponent(topic)));
      });
      const sync = () => { try { pick(decodeURIComponent(location.hash.split('#').at(-1))); } catch { pick('전체'); } };
      addEventListener('hashchange', sync); sync();
    }
    $$('.nt-s', root).forEach(strip => {
      if (strip.dataset.ready) return; strip.dataset.ready = 1;
      const c = strip.closest('.nt-c'), n = strip.children.length;
      if (n < 2) return;
      const idx = () => Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
      const sync = () => {
        const i = Math.min(n - 1, Math.max(0, idx()));
        const el = $('[data-i]', c); if (el) el.textContent = i + 1;
        const badge = $('.nt-n2', c); if (badge) badge.dataset.pos = i === 0 ? 'start' : i === n - 1 ? 'end' : 'mid';
        $$('.nt-a', c).forEach(b => { b.disabled = b.dataset.dir === '-1' ? i === 0 : i === n - 1; });
      };
      strip.addEventListener('scroll', () => { cancelAnimationFrame(strip.k); strip.k = requestAnimationFrame(sync); }, { passive: true });
      strip.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault(); go(strip, e.key === 'ArrowLeft' ? -1 : 1);
      });
      sync();
    });
  }
  const go = (strip, d) => strip.scrollTo({ left: (Math.round(strip.scrollLeft / strip.clientWidth) + d) * strip.clientWidth, behavior: calm() });
  const flip = li => {
    const b = $('.nt-b', li), open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', open); li.classList.toggle('open', open);
    $('span', b).textContent = open ? '사진 보기' : '이야기 보기';
  };

  // ---- 공통 클릭 ----
  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    // 사랑과 평화: 사진이나 뒷면 글을 누르면 뒤집는다(넘기기 화살표나 출처 링크는 그대로 동작한다)
    if (!b) { if (e.target.closest('a')) return; const f = e.target.closest('.nt-s, .nt-t'); if (f) flip(f.closest('.nt')); return; }
    if (b.classList.contains('nt-a')) { const c = b.closest('.nt-c'); if (c) go($('.nt-s', c), +b.dataset.dir); return; }
    if (b.classList.contains('nt-b')) { flip(b.closest('.nt')); return; }
    if (b.dataset.copy) {
      const v = b.dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast(b.dataset.msg || '복사했습니다'), () => toast(v));
    }
  });

  // ---- 사진 현장 크게 보기·넘겨 보기 ----
  function initGallery(root) {
    $$('[data-gallery]', root).forEach(box => {
      if (box.dataset.ready) return; box.dataset.ready = 1;
      const dlg = $('[data-lbx]', box), strip = $('.lbx-s', box);
      if (!dlg || !strip) return;
      const n = strip.children.length;
      let cur = 0, opener = null;
      const idx = () => Math.min(n - 1, Math.max(0, Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth))));
      const sync = () => {
        cur = idx();
        const el = $('[data-li]', dlg); if (el) el.textContent = cur + 1;
        // 끝 장에 닿아 꺼지는 단추에 초점이 있으면 사진 띠로 옮긴다. 그래야 키보드 ←→가 이어서 듣는다
        $$('.lbx-a', dlg).forEach(b => {
          const off = b.dataset.ldir === '-1' ? cur === 0 : cur === n - 1;
          if (off && b === document.activeElement) strip.focus({ preventScroll: true });
          b.disabled = off;
        });
      };
      const step = d => {
        const next = Math.min(n - 1, Math.max(0, idx() + d));
        strip.scrollTo({ left: next * strip.clientWidth, behavior: calm() });
      };
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-shot]'); if (!b) return;
        e.preventDefault();
        opener = b;
        cur = +b.dataset.shot || 0;
        dlg.showModal();
        strip.scrollTo({ left: cur * strip.clientWidth, behavior: 'instant' });
        sync();
        strip.focus({ preventScroll: true });
      });
      strip.addEventListener('scroll', () => { cancelAnimationFrame(strip.k); strip.k = requestAnimationFrame(sync); }, { passive: true });
      dlg.addEventListener('click', e => {
        const dir = e.target.closest('[data-ldir]');
        if (dir && !dir.disabled) { step(+dir.dataset.ldir); return; }
        if (e.target.closest('[data-close]') || e.target === dlg || e.target.classList.contains('lbx-p')) dlg.close();
      });
      dlg.addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          step(e.key === 'ArrowLeft' ? -1 : 1);
        }
      });
      dlg.addEventListener('close', () => { opener?.focus(); opener = null; });
      addEventListener('resize', () => { if (dlg.open) strip.scrollTo({ left: cur * strip.clientWidth, behavior: 'instant' }); });
    });
  }

  // ---- 움직임(13차) ----
  // 글은 처음부터 모두 보인다. 아직 화면 아래에 있는 것만 여기서 잠깐 접어 두었다가(.wait) 화면에 들어오면 편다(.go).
  // 그래서 이 파일이 안 돌거나 늦어도 글이 사라지지 않는다. 움직임 줄이기와 인쇄에서는 site.css가 .wait를 따르지 않는다
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const unfold = el => {
    if (!el.classList.contains('wait')) return;
    reveal?.unobserve(el); el.classList.remove('wait'); el.classList.add('go');
    if (el.k) setTimeout(el.k, el.wait);
  };
  const reveal = window.IntersectionObserver && new IntersectionObserver(list => list.forEach(e => {
    if (e.isIntersecting || e.boundingClientRect.bottom < 0) unfold(e.target);
  }), { rootMargin: '0px 0px -14% 0px' });
  const hold = (el, parts, below = true) => {
    if (!el || !reveal || still.matches || el.matches('.wait, .go')) return false;
    const r = el.getBoundingClientRect();
    if (!r.height || r.bottom < 0 || (below && r.top < innerHeight)) return false;
    parts.forEach((p, i) => p.style.setProperty('--i', i));
    el.classList.add('wait'); reveal.observe(el);
    return true;
  };
  // 접어 둔 것을 모두 편다: 화면에서 바로 고치기 전, 뒤로 가기로 돌아왔을 때
  const settle = () => { $$('.wait, .go').forEach(el => { unfold(el); el.k?.(); }); pics.forEach(plain); pics = []; };
  // 스토리 사진(13차): 덮개가 걷히고 흑백에서 제 색이 된다. 이미 화면에 있거나 지나친 사진은 건드리지 않는다
  let pics = [];
  const plain = p => { p.el.classList.remove('dev'); p.el.style.removeProperty('--r'); p.el.style.removeProperty('--s'); };
  // 사진 가운데가 화면의 [위치, 채도]. 0이 위, 1이 아래
  const TONE = [[1, .1], [.75, .4], [.6, .75], [.5, 1]];
  const tone = y => {
    if (y >= 1) return .1;
    for (let i = 1; i < TONE.length; i++) {
      const [a, sa] = TONE[i - 1], [b, sb] = TONE[i];
      if (y >= b) return sa + (sb - sa) * (a - y) / (a - b);
    }
    return 1;
  };
  function initMotion(root) {
    const mis = $('.mis', root), now = $('.nowl', root), map = $('.story .cmap', root), last = $('.last', root);
    if (mis) hold(mis, $$('b', mis), false); // 글은 그대로 있고 밑칠만 다시 그으므로 첫 화면에 걸쳐 있어도 된다
    if (now) hold(now, $$('.nowg', now));
    if (map) hold(map, $$('.cm-s', map));
    $('.tl', root)?.classList.add('live');
    if (reveal && !still.matches) for (const el of $$('.tl .story-pics figure', root)) {
      const b = el.getBoundingClientRect();
      if (b.height && b.top >= innerHeight) { el.classList.add('dev'); pics.push({ el, r: 0, s: .1, t: 0 }); }
    }
    if (last && !last.children.length) {
      const text = last.textContent, words = text.split(' ');
      if (hold(last, [])) {
        // 낭독기는 온전한 한 문장만 읽고, 낱말로 나눈 쪽은 읽지 않는다. 다 나타나면 원래 글로 되돌린다
        const full = document.createElement('span'), show = document.createElement('span');
        full.className = 'vh'; full.textContent = text;
        show.setAttribute('aria-hidden', 'true');
        words.forEach((w, i) => { const s = document.createElement('span'); s.className = 'wd'; s.textContent = w; s.style.setProperty('--i', i); show.append(i ? ' ' : '', s); });
        last.replaceChildren(full, show);
        last.wait = words.length * 280 + 1500;
        last.k = () => { last.textContent = text; last.k = null; };
      }
    }
  }
  // 읽은 정도, 지금 읽는 장, 첫 화면 사진: 스크롤 한 번에 한 번만 셈한다
  const read = $('[data-read]'), drift = !CSS.supports('animation-timeline: scroll()');
  let tick = 0, prev = 0;
  const onScroll = now => {
    tick = 0;
    const y = Math.max(0, scrollY), max = root.scrollHeight - innerHeight;
    if (read) read.style.transform = `scaleX(${max < 1 ? 0 : max - y < 1.5 ? 1 : y / max})`;
    // 머리와 아래 단추에 가린 곳을 뺀, 실제로 보이는 높이. 연도(장 위에서 54px)가 그 가운데에 닿으면 그 장을 읽는 것으로 본다
    const top = $('header.top')?.offsetHeight || 0, d = $('.dock')?.getBoundingClientRect();
    const bottom = d && d.height && d.width > innerWidth * .9 ? d.top : innerHeight, h = bottom - top;
    const chs = $$('.ch'), tops = chs.map(c => c.getBoundingClientRect().top), boxes = pics.map(p => p.el.getBoundingClientRect());
    let cur = -1;
    tops.forEach((v, i) => { if (v + 54 <= top + h * .5) cur = i; });
    chs.forEach((c, i) => { c.classList.toggle('past', i < cur); c.classList.toggle('here', i === cur); });
    // 지난 화면 이후의 시간으로 따라붙어, 화면 주사율이 달라도 빠르기가 같다
    const k = 1 - Math.exp(-Math.min(64, now - prev || 16) / 90);
    let busy = false;
    prev = now;
    pics = pics.filter((p, i) => {
      const b = boxes[i];
      if (b.top > bottom + 40) return true; // 아직 화면 아래
      const side = b.left > p.el.parentNode.getBoundingClientRect().left + 40 ? .05 : 0; // 나란한 사진은 오른쪽이 살짝 늦다
      const passed = b.bottom < top; // 목차로 건너뛰어 지나친 사진
      const s = Math.max(p.s, tone((b.top + b.height / 2 - top) / h + side)); // 드러난 만큼은 되돌리지 않는다
      // 걷히기는 시작하면 끝까지 간다. 스크롤을 멈춰도 잘린 채 남지 않는다
      if (!p.t && bottom - b.top > Math.min(b.height, h) * (.34 + side * 2)) p.t = now;
      const q = p.t ? Math.min(1, (now - p.t) / 1000) : 0;
      p.r = 1 - (1 - q) ** 3 * (1 + 3 * q);
      p.s += (s - p.s) * k;
      if (passed || still.matches || (p.r > .998 && p.s > .998)) { plain(p); return false; }
      if ((p.t && p.r < 1) || s - p.s > .001) busy = true;
      p.el.style.setProperty('--r', p.r.toFixed(4));
      p.el.style.setProperty('--s', p.s.toFixed(4));
      return true;
    });
    if (busy) ask(); else prev = 0;
    // 스크롤에 맞춘 CSS 애니메이션이 없는 브라우저에서만 사진을 직접 옮긴다(움직이는 폭은 site.css의 drift와 같다)
    const pic = drift && !still.matches && $('.hero-img');
    if (pic) pic.style.transform = `translate3d(0, ${Math.min(y, 1000) * .14}px, 0)`;
  };
  const ask = () => { tick ||= requestAnimationFrame(onScroll); };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  if (window.ResizeObserver) new ResizeObserver(ask).observe(document.body);
  addEventListener('pageshow', e => { if (e.persisted) settle(); ask(); });
  ask();

  const initAll = (root = document) => {
    initMotion(root);
    $$('[data-news]', root).forEach(initNews);
    $$('[data-cal]', root).forEach(initCal);
    initNotes(root);
    initGallery(root);
  };

  // ---- 이 쪽 고치기 ----
  // 이 브라우저에서 관리자 화면에 로그인한 적이 있을 때만(admin/app.js가 표시를 남기고 로그아웃하면 지운다) 편집 화면 링크를 만든다.
  // 링크일 뿐이다. 누가 고칠 수 있는지는 관리자 화면의 로그인과 서버가 본다. 표시 이름의 판 번호로 앞 체험판과 섞이지 않게 한다
  const adminScript = document.currentScript?.src;
  const initEdit = () => {
    const main = $('main');
    if (main && $('#ask', main) && main.dataset.edit && !$('.edit-bar')) {
      const page = location.hash === '#work' ? 'work' : ['#support', '#report'].includes(location.hash) ? 'support' : 'profile';
      if (main.dataset.edit !== 'page/' + page) {
        $('.edit-here')?.remove();
        main.dataset.edit = 'page/' + page;
        main.dataset.file = 'content/' + page + '.json';
      }
    }
    const target = main?.dataset.edit;
    let on = false;
    try { on = 'demo' in (main?.dataset || {}) || localStorage.getItem('chajonggwan-admin-on-v10') === '1'; } catch { on = false; } // 시안에서는 늘 보인다
    const old = $('.edit-here');
    if (!on || !target || !adminScript) { old?.remove(); return; }
    if (old) return;
    const bar = document.createElement('div'), a = document.createElement('a');
    bar.className = 'edit-here';
    const toAdmin = (hash, text, cls = '') => { const x = document.createElement('a'); x.href = new URL('../admin/', adminScript).pathname + '#' + hash; x.textContent = text; x.className = cls; return x; };
    // 소식 목록에는 고칠 쪽 글이 없다. 새 글과 삭제한 글로 가는 단추만 둔다
    if (target === 'news') { bar.append(toAdmin('new', '새 소식 쓰기', 'edit-new'), toAdmin('deleted', '삭제한 글')); main.prepend(bar); return; }
    a.href = new URL('../admin/', adminScript).pathname + '#' + target;
    a.textContent = '이 쪽 고치기';
    // 화면에서 바로 고치기(assets/edit.js). 누를 때만 불러오므로 방문자는 받지 않는다
    const now = document.createElement('button');
    now.type = 'button'; now.textContent = '화면에서 바로 고치기';
    now.addEventListener('click', async () => {
      now.disabled = true;
      settle();
      try {
        const { start } = await import(new URL('edit.js', adminScript));
        await start({ main: $('main'), adminUrl: new URL('../admin/', adminScript), bar, onStop: () => { bar.hidden = false; now.disabled = false; now.focus(); } });
        bar.hidden = true;
      } catch { now.disabled = false; toast('글을 불러오지 못했습니다. 관리자 페이지에 다시 로그인해 주세요.'); }
    });
    bar.append(now, a);
    if (target.startsWith('record/')) bar.append(toAdmin('delete/' + target.slice(7), '삭제'));
    $('main').prepend(bar);
  };
  initEdit();
  // 뒤로 가기로 되돌아온 쪽과, 다른 창에서 로그인·로그아웃한 것도 따른다
  addEventListener('pageshow', initEdit);
  addEventListener('storage', initEdit);
  addEventListener('hashchange', initEdit);

  // ---- 미리보기: #주소로 쪽 바꾸기 ----
  if (DATA.preview) {
    const views = $$('main > section[data-v]');
    const show = () => {
      let hash = location.hash.slice(1) || 'home';
      try { hash = decodeURIComponent(hash); } catch { /* 잘못 적힌 주소는 그대로 찾는다 */ }
      const [h, anchor] = hash.split('#');
      const exact = views.find(s => s.dataset.v === h);
      if (!exact && h) {
        const target = document.getElementById(h);
        if (target) { target.scrollIntoView({ behavior: calm() }); return; }
      }
      const v = exact || views[0];
      views.forEach(s => s.classList.toggle('hide', s !== v));
      $$('nav.mn a').forEach(a => a.dataset.r === v.dataset.top ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
      document.title = v.dataset.title || document.title;
      initAll(v);
      if (anchor) document.getElementById(anchor)?.scrollIntoView();
      else window.scrollTo(0, 0);
    };
    addEventListener('hashchange', show);
    show();
  } else initAll();
}
