import { bindThemeToggle } from '../ui/theme';
import { bindHeader } from '../header/navigation';
import { bindSidebar } from './navigation';
import './styles.css';

bindHeader();
bindSidebar();
bindThemeToggle(document.querySelector<HTMLButtonElement>('.theme-toggle')!);

if (navigator.clipboard) {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.code-copy')) {
    const status = button.nextElementSibling!;
    const lines = button.closest('.code-block')!.querySelectorAll('.code-line > span');
    let timeout: ReturnType<typeof setTimeout>;
    button.addEventListener('click', async () => {
      const source = Array.from(lines, line => line.textContent === '\n' ? '' : line.textContent).join('\n');
      try {
        await navigator.clipboard.writeText(source);
        button.dataset.copied = '';
        button.setAttribute('aria-label', 'Copied');
        status.textContent = 'Copied';
      } catch {
        delete button.dataset.copied;
        button.setAttribute('aria-label', 'Copy');
        status.textContent = 'Copy failed';
      }
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        delete button.dataset.copied;
        button.setAttribute('aria-label', 'Copy');
        status.textContent = '';
      }, 2000);
    });
    button.hidden = false;
  }
}
