// Resolve the initial mode before the stylesheet and deferred scripts load.
{
  const root = document.documentElement;
  let dark = matchMedia('(prefers-color-scheme: dark)').matches;
  try {
    const saved = localStorage.getItem(root.dataset.themeKey);
    if (saved === 'dark' || saved === 'light') {
      root.dataset.theme = saved;
      dark = saved === 'dark';
    }
  } catch { /* Storage is optional. */ }
  root.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]').content = dark ? '#0a0a0a' : '#ffffff';
}
