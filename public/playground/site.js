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
  const optionBox = document.getElementById('prompt-options');
  const download = document.getElementById('remix-download');
  const works = JSON.parse(document.getElementById('works-data').textContent);

  function pick(index) {
    for (const button of optionBox.querySelectorAll('[data-prompt]')) {
      button.setAttribute('aria-pressed', String(button.dataset.prompt === String(index)));
    }
    promptText.value = works[picker.value].prompts[index].text;
    status.textContent = '';
  }
  function showWork(slug) {
    picker.value = slug;
    optionBox.replaceChildren(...works[slug].prompts.map((prompt, i) => {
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
  optionBox.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prompt]');
    if (button) pick(Number(button.dataset.prompt));
  });
  picker.addEventListener('change', () => showWork(picker.value));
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
