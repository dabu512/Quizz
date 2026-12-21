// Trình xem slide bài giảng: window.SlideViewer.open(subject, chapterId?, page?)
(() => {
  const POS_KEY = 'slide_viewer_pos';
  const TOC_KEY = 'slide_viewer_toc';
  const isNarrow = () => window.matchMedia('(max-width: 900px)').matches;

  let root = null, els = {}, subject = null, chapter = null, page = 1;
  let expanded = new Set(), lastFocus = null, rafPending = false;

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function build() {
    root = document.createElement('div');
    root.className = 'sv hidden';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Slide bài giảng');
    root.innerHTML = `
      <header class="sv-bar">
        <button type="button" class="btn btn-outline btn-sm" data-act="toc" title="Ẩn/hiện mục lục">☰ <span class="sv-hide-sm">Mục lục</span></button>
        <div class="sv-title"></div>
        <div class="sv-nav">
          <button type="button" class="btn btn-outline btn-sm" data-act="prev" title="Slide trước (←)" aria-label="Slide trước">‹</button>
          <span class="sv-page"></span>
          <button type="button" class="btn btn-outline btn-sm" data-act="next" title="Slide sau (→)" aria-label="Slide sau">›</button>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-act="close" title="Đóng (Esc)">✕ <span class="sv-hide-sm">Đóng</span></button>
      </header>
      <div class="sv-body">
        <nav class="sv-toc" aria-label="Mục lục slide"></nav>
        <div class="sv-pages" tabindex="-1"></div>
      </div>`;
    document.body.appendChild(root);
    els = {
      title: root.querySelector('.sv-title'),
      page: root.querySelector('.sv-page'),
      toc: root.querySelector('.sv-toc'),
      pages: root.querySelector('.sv-pages')
    };

    root.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const { act, ch, page: p } = btn.dataset;
      if (act === 'close') close();
      else if (act === 'toc') setToc(root.classList.contains('sv-no-toc'), true);
      else if (act === 'prev') step(-1);
      else if (act === 'next') step(1);
      else if (act === 'expand') {
        if (!expanded.delete(ch)) expanded.add(ch);
        markToc();
      } else if (act === 'goto') {
        goTo(ch, Number(p));
        if (isNarrow()) setToc(false);
      }
    });

    els.pages.addEventListener('scroll', () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => { rafPending = false; detectPage(); });
    });

    document.addEventListener('keydown', (e) => {
      if (root.classList.contains('hidden') || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') step(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') step(-1);
      else if (e.key === 'Tab') return trapFocus(e);
      else return;
      e.preventDefault();
    });
  }

  function trapFocus(e) {
    const list = [...root.querySelectorAll('button')].filter(b => b.offsetParent);
    const first = list[0], last = list[list.length - 1];
    if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function setToc(show, remember) {
    root.classList.toggle('sv-no-toc', !show);
    if (remember && !isNarrow()) write(TOC_KEY, show);
    if (show) revealCurrent();
  }

  function renderToc() {
    els.toc.innerHTML = subject.chapters.map(c => `
      <div class="sv-ch" data-ch="${c.id}">
        <div class="sv-ch-row">
          <button type="button" class="sv-caret" data-act="expand" data-ch="${c.id}" aria-label="Mở/đóng mục nhỏ">▸</button>
          <button type="button" class="sv-ch-name" data-act="goto" data-ch="${c.id}" data-page="1">${c.title}</button>
        </div>
        <div class="sv-secs">
          ${c.sections.map(([p, name]) => `
            <button type="button" class="sv-sec" data-act="goto" data-ch="${c.id}" data-page="${p}">
              <span>${name}</span><span class="sv-num">${p}</span>
            </button>`).join('')}
        </div>
      </div>`).join('');
  }

  function markToc() {
    els.toc.querySelectorAll('.sv-ch').forEach(el => {
      const isCurrent = el.dataset.ch === chapter.id;
      const open = expanded.has(el.dataset.ch);
      el.classList.toggle('current', isCurrent);
      el.classList.toggle('open', open);
      el.querySelector('.sv-caret').setAttribute('aria-expanded', open);
      const secs = [...el.querySelectorAll('.sv-sec')];
      const active = isCurrent ? secs.filter(s => Number(s.dataset.page) <= page).pop() : null;
      secs.forEach(s => s.classList.toggle('active', s === active));
    });
  }

  function revealCurrent() {
    const el = els.toc.querySelector('.sv-sec.active') || els.toc.querySelector('.sv-ch.current');
    if (!el || !el.offsetParent) return;
    const a = el.getBoundingClientRect(), b = els.toc.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) els.toc.scrollTop += a.top - b.top - b.height / 3;
  }

  function renderChapter() {
    const dir = `${subject.slide_base}/${chapter.id}`;
    const idx = subject.chapters.indexOf(chapter);
    const next = subject.chapters[idx + 1];
    els.pages.innerHTML = Array.from({ length: chapter.pages }, (_, i) => `
      <figure class="sv-slide" data-page="${i + 1}">
        <img src="${dir}/${i + 1}.webp" width="1440" height="1080" loading="lazy" decoding="async" alt="${chapter.title}, slide ${i + 1}">
      </figure>`).join('') +
      (next ? `<button type="button" class="btn btn-primary sv-next-ch" data-act="goto" data-ch="${next.id}" data-page="1">Chương tiếp: ${next.title} →</button>` : '');
    els.pages.querySelectorAll('img').forEach(img => img.addEventListener('error', () => {
      const f = img.parentElement;
      f.classList.add('sv-missing');
      f.textContent = `Không tải được slide ${f.dataset.page}. Ảnh slide nằm trong thư mục src/Slide và có thể chưa có trên máy chủ này.`;
    }));
    els.title.textContent = chapter.title;
  }

  function goTo(chId, p) {
    const target = subject.chapters.find(c => c.id === String(chId)) || subject.chapters[0];
    if (target !== chapter) {
      chapter = target;
      expanded = new Set([chapter.id]);
      renderChapter();
    }
    expanded.add(chapter.id);
    page = Math.min(Math.max(1, p || 1), chapter.pages);
    const fig = els.pages.children[page - 1];
    els.pages.scrollTop = page === 1 ? 0 : fig.offsetTop - 12;
    update();
  }

  function step(d) {
    const idx = subject.chapters.indexOf(chapter);
    if (page + d >= 1 && page + d <= chapter.pages) goTo(chapter.id, page + d);
    else if (subject.chapters[idx + d]) {
      const c = subject.chapters[idx + d];
      goTo(c.id, d > 0 ? 1 : c.pages);
    }
  }

  // Slide đang xem = slide nằm ở khoảng 1/3 phía trên khung nhìn
  function detectPage() {
    if (!chapter || root.classList.contains('hidden')) return;
    const line = els.pages.scrollTop + els.pages.clientHeight / 3;
    let current = 1;
    for (const f of els.pages.querySelectorAll('.sv-slide')) {
      if (f.offsetTop > line) break;
      current = Number(f.dataset.page);
    }
    const fig = els.pages.children[page - 1];
    const top = fig.offsetTop - els.pages.scrollTop;
    // Cuối chương không cuộn thêm được: giữ số slide vừa chọn nếu nó vẫn hiện đủ
    if (top >= 0 && top + fig.offsetHeight <= els.pages.clientHeight + 1) return;
    if (current !== page) { page = current; update(); }
  }

  function update() {
    els.page.textContent = `${page} / ${chapter.pages}`;
    const idx = subject.chapters.indexOf(chapter);
    root.querySelector('[data-act="prev"]').disabled = idx === 0 && page === 1;
    root.querySelector('[data-act="next"]').disabled = idx === subject.chapters.length - 1 && page === chapter.pages;
    markToc();
    revealCurrent();
    write(POS_KEY, { ...(read(POS_KEY) || {}), [subject.id]: { ch: chapter.id, page } });
  }

  function open(subj, chId, p) {
    if (!subj || !subj.chapters) return;
    if (!root) build();
    if (subject !== subj) { subject = subj; chapter = null; renderToc(); }
    if (root.classList.contains('hidden')) lastFocus = document.activeElement;
    root.classList.remove('hidden');
    document.documentElement.classList.add('sv-open');
    setToc(isNarrow() ? false : read(TOC_KEY) !== false);
    const saved = (read(POS_KEY) || {})[subj.id];
    if (chId) goTo(chId, p);
    else if (saved) goTo(saved.ch, saved.page);
    else goTo(subj.chapters[0].id, 1);
    els.pages.focus({ preventScroll: true });
  }

  function close() {
    root.classList.add('hidden');
    document.documentElement.classList.remove('sv-open');
    if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
  }

  const isOpen = () => !!root && !root.classList.contains('hidden');

  window.SlideViewer = { open, close, isOpen };
})();
