// Each navigation has one set of links. A native dialog provides focus containment
// and Escape handling when the same links are shown in a mobile panel.
export function panel(selector: string, nav: HTMLElement, trigger: HTMLButtonElement) {
  const dialog = document.querySelector<HTMLDialogElement>(selector)!;
  const parent = nav.parentElement!;
  const close = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog || (event.target as Element).closest('a,button')) close();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    parent.prepend(nav);
    if (trigger.hasAttribute('aria-haspopup')) trigger.setAttribute('aria-expanded', 'false');
  });
  return {
    close,
    toggle() {
      if (dialog.open) return close();
      trigger.focus({ preventScroll: true });
      dialog.append(nav);
      trigger.setAttribute('aria-expanded', 'true');
      dialog.showModal();
    },
  };
}

export function bindHeader() {
  const root = document.documentElement;
  const header = document.querySelector<HTMLElement>('.site-header')!;
  const primary = document.querySelector<HTMLElement>('#primary')!;
  const menu = document.querySelector<HTMLButtonElement>('.menu-toggle')!;
  const retractable = matchMedia('(max-width: 600px), (orientation: portrait) and (max-width: 1024px)');

  const primaryPanel = panel('.primary-dialog', primary, menu);
  menu.addEventListener('click', primaryPanel.toggle);
  window.addEventListener('blur', primaryPanel.close);

  primary.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const links = Array.from(primary.querySelectorAll('a'));
    const current = links.indexOf(event.target as HTMLAnchorElement);
    const mobile = menu.offsetWidth > 0;
    const next = event.key === (mobile ? 'ArrowDown' : 'ArrowRight') ? (current + 1) % links.length
      : event.key === (mobile ? 'ArrowUp' : 'ArrowLeft') ? (current + links.length - 1) % links.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? links.length - 1 : undefined;
    if (next !== undefined) {
      event.preventDefault();
      links[next].focus();
    }
  });

  root.classList.add('enhanced');
  menu.hidden = false;

  let anchor = 0;
  function reveal() {
    header.classList.remove('retracted');
    anchor = Math.max(0, window.scrollY);
  }
  header.addEventListener('focusin', reveal);
  retractable.addEventListener('change', reveal);
  new ResizeObserver(() => {
    root.style.setProperty('--site-header-height', header.offsetHeight + 'px');
    if (!menu.offsetWidth) primaryPanel.close();
  }).observe(header);
  window.addEventListener('scroll', () => {
    if (!retractable.matches) return;
    if (header.querySelector(':focus-visible') || document.querySelector('dialog[open]')) return reveal();
    const y = Math.max(0, Math.min(scrollY, root.scrollHeight - root.clientHeight));
    const hidden = header.classList.contains('retracted');
    anchor = hidden ? Math.max(anchor, y) : Math.min(anchor, y);
    if ((hidden || y > header.offsetHeight) && Math.abs(y - anchor) >= 8) {
      header.classList.toggle('retracted', !hidden);
      anchor = y;
    }
  }, { passive: true });
}
