import { bindRanges } from './slider';
import { bindThemeToggle } from './theme';

export function bindUI(): void {
  bindThemeToggle(document.querySelector<HTMLButtonElement>('.theme-toggle')!);
  bindRanges();

  // Native summaries handle Enter and Space. Arrow keys move between visible headings.
  for (const settings of document.querySelectorAll<HTMLElement>('.settings')) {
    settings.addEventListener('keydown', event => {
      if (!(event.target instanceof HTMLElement) || !event.target.matches('summary')) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const headings = Array.from(settings.querySelectorAll<HTMLElement>('details:not([hidden]) > summary'));
      const index = headings.indexOf(event.target);
      const count = headings.length;
      let next: number;
      switch (event.key) {
        case 'ArrowDown': next = (index + 1) % count; break;
        case 'ArrowUp': next = (index + count - 1) % count; break;
        case 'Home': next = 0; break;
        case 'End': next = count - 1; break;
        default: return;
      }
      event.preventDefault();
      headings[next].focus();
    });
  }
}
