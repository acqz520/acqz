(() => {
  const player = document.getElementById('player');
  const demo = document.getElementById('demo');
  const openWork = document.getElementById('open-work');
  const workTitle = document.getElementById('player-work');
  const clip = document.getElementById('clip');
  const kind = document.getElementById('player-kind');
  let opener;

  if (typeof player.showModal === 'function') {
    const inlinePreview = matchMedia('(min-width: 701px) and (pointer: fine)');
    const playLinks = document.querySelectorAll('[data-play],[data-video]');
    const setPreviewHints = () => {
      for (const link of playLinks) {
        if (inlinePreview.matches) link.setAttribute('aria-haspopup', 'dialog');
        else link.removeAttribute('aria-haspopup');
      }
    };
    setPreviewHints();
    inlinePreview.addEventListener('change', setPreviewHints);
    for (const link of playLinks) {
      link.addEventListener('click', (event) => {
        if (!inlinePreview.matches || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (player.open) return;
        opener = link;
        const video = 'video' in link.dataset, title = video ? link.dataset.video : link.dataset.play;
        workTitle.textContent = title;
        kind.textContent = video ? '录屏' : '试玩';
        openWork.href = link.href;
        demo.hidden = video; clip.hidden = !video;
        if (video){ clip.src = link.href; clip.setAttribute('aria-label', `${title}：交互录屏`); }
        else { demo.title = `${title}：作品预览`; demo.src = link.href; }
        player.showModal();
        if (video) clip.play().catch(() => {});
      });
    }
    document.getElementById('close-player').addEventListener('click', () => player.close());
    player.addEventListener('close', () => {
      if (player.open) return;
      // Stop animation and audio when the preview is dismissed.
      demo.removeAttribute('src');
      clip.pause(); clip.removeAttribute('src'); clip.load();
      opener?.focus({ preventScroll: true });
    });
  }

  const promptText = document.getElementById('prompt-text');
  const status = document.getElementById('copy-status');
  const picker = document.getElementById('remix-work');
  const list = document.getElementById('remix-work-list');
  const pickNo = document.getElementById('remix-work-no');
  const pickName = document.getElementById('remix-work-name');
  const optionBox = document.getElementById('prompt-options');
  const download = document.getElementById('remix-download');
  const works = JSON.parse(document.getElementById('works-data').textContent);
  const options = [...list.querySelectorAll('[role=option]')];
  let active = 0;

  function pick(index) {
    for (const button of optionBox.querySelectorAll('[data-prompt]')) {
      button.setAttribute('aria-pressed', String(button.dataset.prompt === String(index)));
    }
    promptText.value = works[picker.dataset.slug].prompts[index].text;
    status.textContent = '';
  }
  function showWork(slug) {
    const work = works[slug];
    picker.dataset.slug = slug;
    pickNo.textContent = String(work.no).padStart(3, '0');
    pickName.textContent = work.title;
    for (const option of options) option.setAttribute('aria-selected', String(option.dataset.slug === slug));
    optionBox.replaceChildren(...work.prompts.map((prompt, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.prompt = String(i);
      const num = document.createElement('span');
      num.textContent = `0${i + 1}`;
      button.append(num, ` ${prompt.label}`);
      return button;
    }));
    download.href = `downloads/${slug}.zip`;
    download.setAttribute('download', `${slug}.zip`);
    pick(0);
  }

  // 自绘下拉：按钮 + listbox，焦点留在列表上，用 aria-activedescendant 指示当前项。
  function setActive(index) {
    active = (index + options.length) % options.length;
    options.forEach((option, i) => option.classList.toggle('is-active', i === active));
    list.setAttribute('aria-activedescendant', options[active].id);
    options[active].scrollIntoView({ block: 'nearest' });
  }
  function openList() {
    if (!list.hidden) return;
    list.hidden = false;
    // 下方放不下、上方更宽裕时向上展开。
    list.classList.remove('up');
    const box = picker.getBoundingClientRect();
    const below = innerHeight - box.bottom;
    if (below < list.offsetHeight + 16 && box.top > below) list.classList.add('up');
    picker.setAttribute('aria-expanded', 'true');
    setActive(options.findIndex((option) => option.dataset.slug === picker.dataset.slug));
    list.focus({ preventScroll: true });
  }
  function closeList(refocus) {
    if (list.hidden) return;
    list.hidden = true;
    picker.setAttribute('aria-expanded', 'false');
    if (refocus) picker.focus({ preventScroll: true });
  }
  function choose(index) {
    showWork(options[index].dataset.slug);
    closeList(true);
  }
  picker.addEventListener('click', () => (list.hidden ? openList() : closeList(true)));
  picker.addEventListener('keydown', (event) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openList();
    }
  });
  list.addEventListener('keydown', (event) => {
    const moves = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: options.length - 1, PageDown: active + 5, PageUp: active - 5 };
    if (event.key in moves) {
      event.preventDefault();
      const target = moves[event.key];
      setActive(event.key.startsWith('Page') ? Math.max(0, Math.min(options.length - 1, target)) : target);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeList(true);
    } else if (event.key === 'Tab') {
      closeList(false);
    }
  });
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[role=option]');
    if (option) choose(options.indexOf(option));
  });
  list.addEventListener('mousemove', (event) => {
    const option = event.target.closest('[role=option]');
    if (option && !option.classList.contains('is-active')) setActive(options.indexOf(option));
  });
  document.addEventListener('pointerdown', (event) => {
    if (!list.hidden && !event.target.closest('.picker')) closeList(false);
  });

  optionBox.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prompt]');
    if (button) pick(Number(button.dataset.prompt));
  });
  for (const link of document.querySelectorAll('[data-remix]')) {
    link.addEventListener('click', () => showWork(link.dataset.remix));
  }

  function copyWithSelection() {
    const focused = document.activeElement;
    promptText.focus({ preventScroll: true });
    promptText.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { /* Keep the text selected for manual copy. */ }
    if (copied) focused?.focus({ preventScroll: true });
    return copied;
  }
  document.getElementById('copy-prompt').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(promptText.value);
      status.textContent = '已复制。';
    } catch {
      status.textContent = copyWithSelection() ? '已复制。' : '已选中提示词，请手动复制。';
    }
  });
})();

// 试玩次数和点赞：/api/stats、/api/view、/api/like（Cloudflare Pages Functions + D1）。
// 接口不通时什么都不显示，不影响展厅本身。
(() => {
  const cards = [...document.querySelectorAll('.work-card[id^="work-"]')];
  if (!cards.length || !window.fetch) return;
  const keyOf = (slug) => `work:${slug}`;
  const slugOfHref = (href) => (/works\/([a-z0-9-]+)\//.exec(href) || [])[1];
  const stats = {};
  const ui = {};

  function render(slug) {
    const s = stats[slug];
    const u = ui[slug];
    if (!s || !u) return;
    u.plays.textContent = `▶ ${s.views.toLocaleString()} 次试玩`;
    u.like.setAttribute('aria-pressed', String(s.liked));
    u.like.setAttribute('aria-label', s.liked ? `取消点赞，当前 ${s.likes} 个赞` : `点赞，当前 ${s.likes} 个赞`);
    u.like.textContent = `${s.liked ? '♥' : '♡'} ${s.likes}`;
    u.box.hidden = false;
  }

  for (const card of cards) {
    const slug = card.id.slice('work-'.length);
    const foot = card.querySelector('.work-foot');
    if (!foot) continue;
    const box = document.createElement('span');
    box.className = 'work-stats mono';
    box.hidden = true;
    const plays = document.createElement('span');
    const like = document.createElement('button');
    like.type = 'button';
    like.className = 'like';
    like.addEventListener('click', async () => {
      like.disabled = true;
      try {
        const res = await fetch('/api/like', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: keyOf(slug) }) });
        if (res.ok) {
          const r = await res.json();
          stats[slug] = { ...stats[slug], likes: r.likes, liked: r.liked };
          render(slug);
        }
      } catch { /* 网络失败就保持原样 */ } finally {
        like.disabled = false;
      }
    });
    box.append(plays, like);
    foot.insertBefore(box, foot.querySelector('small'));
    ui[slug] = { box, plays, like };
  }

  const slugs = Object.keys(ui);
  fetch(`/api/stats?keys=${slugs.map(keyOf).join(',')}`)
    .then((res) => (res.ok ? res.json() : {}))
    .then((data) => {
      for (const slug of slugs) {
        if (data[keyOf(slug)]) { stats[slug] = data[keyOf(slug)]; render(slug); }
      }
    })
    .catch(() => {});

  // 点「试玩」记一次，同一个浏览器会话里同一件作品只记一次。
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href*="works/"]');
    const slug = link && !link.hasAttribute('download') && slugOfHref(link.getAttribute('href'));
    if (!slug) return;
    try {
      if (sessionStorage.getItem(`played:${slug}`)) return;
      sessionStorage.setItem(`played:${slug}`, '1');
    } catch { /* 存储被禁用时照样计数 */ }
    fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: keyOf(slug) }), keepalive: true }).catch(() => {});
    if (stats[slug]) { stats[slug].views += 1; render(slug); }
  });
})();
