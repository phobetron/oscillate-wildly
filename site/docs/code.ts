import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

let highlighter: Awaited<ReturnType<typeof createHighlighterCore>>;

export const highlighterReady = createHighlighterCore({
  themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
  langs: [
    import('shiki/langs/typescript.mjs'),
    import('shiki/langs/css.mjs'),
    import('shiki/langs/html.mjs'),
    import('shiki/langs/json.mjs'),
    import('shiki/langs/shellscript.mjs'),
  ],
  engine: createJavaScriptRegexEngine(),
}).then(instance => { highlighter = instance; });

const languageNames = new Map([
  ['text', 'Plain text'],
  ['ts', 'TypeScript'],
  ['typescript', 'TypeScript'],
  ['js', 'JavaScript'],
  ['javascript', 'JavaScript'],
  ['css', 'CSS'],
  ['html', 'HTML'],
  ['json', 'JSON'],
  ['sh', 'Shell'],
  ['shellscript', 'Shell'],
]);

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const icon = (contents: string, copied = false) =>
  `<svg${copied ? ' class="code-copied-icon"' : ''} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${contents}</svg>`;
const copyIcon = icon('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>');
const copiedIcon = icon('<path d="M20 6 9 17l-5-5"/>', true);

export function renderCode(text: string, lang?: string) {
  const language = lang?.trim().split(/\s/)[0]?.toLowerCase() || 'text';
  const title = escape(languageNames.get(language) ?? language);
  const { tokens } = highlighter.codeToTokens(text, {
    lang: highlighter.getLoadedLanguages().includes(language) ? language : 'text',
    themes: { light: 'github-light', dark: 'github-dark' },
    defaultColor: false,
  });
  const lines = tokens.map(line => {
    const contents = line.map(token => {
      const style = Object.entries(token.htmlStyle ?? {}).map(([key, value]) => `${key}:${value}`).join(';');
      return style ? `<span style="${escape(style)}">${escape(token.content)}</span>` : escape(token.content);
    }).join('');
    return `<span class="code-line"><span>${contents || '\n'}</span></span>`;
  }).join('');
  return `<div class="code-block">
    <div class="code-header">
      <div class="code-title">${title}</div>
      <div class="code-actions">
        <label><input type="checkbox"> Wrap</label>
        <button class="button code-copy" data-variant="ghost" type="button" aria-label="Copy" hidden>${copyIcon}${copiedIcon}</button>
        <span class="code-copy-status" aria-live="polite"></span>
      </div>
    </div>
    <pre tabindex="0" dir="ltr" aria-label="${title} source code"><code>${lines}</code></pre>
  </div>\n`;
}
