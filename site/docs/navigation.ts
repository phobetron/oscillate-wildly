import { panel } from '../header/navigation';

export function bindSidebar() {
  const guides = document.querySelector<HTMLElement>('#guides')!;
  const toggle = document.querySelector<HTMLButtonElement>('.sidebar-toggle')!;
  const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
  const toolbar = document.querySelector<HTMLElement>('.toolbar')!;
  const compact = matchMedia('(width < 48rem)');
  const guidePanel = panel('.sidebar-dialog', guides, toggle);
  function arrangeSidebar() {
    guidePanel.close();
    if (compact.matches) {
      toolbar.prepend(toggle);
      toggle.setAttribute('aria-haspopup', 'dialog');
    } else {
      sidebar.prepend(toggle);
      toggle.removeAttribute('aria-haspopup');
    }
    toggle.setAttribute('aria-expanded', String(!compact.matches && !sidebar.classList.contains('collapsed')));
  }

  function toggleSidebar() {
    if (compact.matches) return guidePanel.toggle();
    const collapsed = sidebar.classList.toggle('collapsed');
    toggle.setAttribute('aria-expanded', String(!collapsed));
  }

  toggle.addEventListener('click', toggleSidebar);
  compact.addEventListener('change', arrangeSidebar);
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'b' && !document.querySelector('.primary-dialog[open]')) {
      event.preventDefault();
      toggleSidebar();
    }
  });
  toggle.hidden = false;
  arrangeSidebar();
}
