/** Shared static navigation, with links relative to the published page. */
export function renderHeader(current: 'playground' | 'docs' | 'guide') {
  const playground = current === 'playground';
  const home = playground ? './' : '../';
  return `
    <header class="site-header">
      <a class="skip" href="#content">Skip to content</a>
      <div class="header-row">
        <a class="wordmark" href="${home}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
            <path d="M2 12c3-12 7-12 10 0s7 12 10 0" />
          </svg>
          Oscillate Wildly
        </a>
        <div class="header-controls">
          <nav id="primary" aria-label="Primary navigation">
            <a href="${home}"${playground ? ' class="current-section" aria-current="page"' : ''}>Playground</a>
            <a href="${playground ? './docs/' : './'}"${playground ? '' : ' class="current-section"'}${current === 'docs' ? ' aria-current="page"' : ''}>Documentation</a>
            <a href="https://github.com/phobetron/oscillate-wildly">GitHub</a>
          </nav>
          <button type="button" class="button theme-toggle" data-variant="ghost" aria-label="Switch to dark mode" disabled></button>
          <button type="button" class="button menu-toggle" data-variant="ghost" aria-label="Primary navigation" aria-expanded="false" aria-controls="primary" aria-haspopup="dialog" hidden>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 5h18v2H3zm0 6h18v2H3zm0 6h18v2H3z" />
            </svg>
          </button>
        </div>
      </div>
    </header>
    <dialog class="primary-dialog" aria-label="Primary navigation">
      <button type="button" class="button close-menu" data-variant="ghost" aria-label="Close navigation">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="m5 5 14 14M5 19 19 5"/>
        </svg>
      </button>
    </dialog>`;
}
