// The head script sets the initial class and records an explicit choice in data-theme.
export function bindThemeToggle(button: HTMLButtonElement): void {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const metadata = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

  const apply = () => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : system.matches;
    root.classList.toggle('dark', dark);
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    if (metadata) metadata.content = dark ? '#0a0a0a' : '#ffffff';
  };

  system.addEventListener('change', apply);
  button.addEventListener('click', () => {
    const theme = root.classList.contains('dark') ? 'light' : 'dark';
    root.dataset.theme = theme;
    apply();
    try {
      if (root.dataset.themeKey) localStorage.setItem(root.dataset.themeKey, theme);
    } catch { /* Keep the choice for this page when storage is blocked. */ }
  });
  apply();
  button.disabled = false;
}
