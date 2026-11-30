(() => {
  const player = document.getElementById('player');
  const demo = document.getElementById('demo');
  const openWork = document.getElementById('open-work');
  const workTitle = document.getElementById('player-work');
  let opener;

  if (typeof player.showModal === 'function') {
    const inlinePreview = matchMedia('(min-width: 701px) and (pointer: fine)');
    const playLinks = document.querySelectorAll('[data-play]');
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
        const title = link.dataset.play;
        workTitle.textContent = title;
        demo.title = `${title}：作品预览`;
        openWork.href = link.href;
        demo.src = link.href;
        player.showModal();
      });
    }
    document.getElementById('close-player').addEventListener('click', () => player.close());
    player.addEventListener('close', () => {
      if (player.open) return;
      // Stop animation and audio when the preview is dismissed.
      demo.removeAttribute('src');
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
