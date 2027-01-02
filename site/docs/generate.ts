import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import GithubSlugger from 'github-slugger';
import { highlighterReady, renderCode } from './code';
import { marked, Renderer, TextRenderer, type Token, type Tokens } from 'marked';

const repository = 'https://github.com/phobetron/oscillate-wildly';
const hosted = 'https://phobetron.github.io/oscillate-wildly/';
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

interface Link { href: string; label: string }
interface Group { title: string; links: Link[] }

// Keep GitHub and package links usable in Markdown. All generated guides live
// one level below the playground, including the two repository READMEs.
function pagePath(file: string) {
  if (file === 'README.md') return 'overview.html';
  if (file === 'tests/README.md') return 'tests.html';
  return posix.basename(file, '.md') + '.html';
}

function localLink(source: string, href: string): string {
  if (href.startsWith('#')) return href;
  if (href === hosted) return '../';
  if (href === hosted + 'docs/') return './';
  const github = [repository + '/blob/main/', repository + '/tree/main/'].find(prefix => href.startsWith(prefix));
  if (!github && /^(https?:|mailto:)/i.test(href)) return href;
  const [path, fragment] = href.split('#');
  const file = github ? path.slice(github.length)
    : posix.join(posix.dirname(source), decodeURIComponent(path));
  if (file.startsWith('../') || !existsSync(file)) throw Error(`${source}: broken link ${href}`);
  const target = file.endsWith('.md') ? pagePath(file) : github ? path : `${repository}/blob/main/${file}`;
  return target + (fragment ? '#' + fragment : '');
}

class GuideRenderer extends Renderer {
  title = '';
  readonly slugs = new GithubSlugger();
  readonly sections: Link[] = [];
  readonly links: string[] = [];
  readonly groups: Group[] = [];

  constructor(readonly file: string) { super(); }

  override heading({ depth, tokens }: Tokens.Heading) {
    const text = this.parser.parseInline(tokens, new TextRenderer());
    const id = this.slugs.slug(text);
    if (depth === 1) {
      if (this.title) throw Error(`${this.file}: expected just one page heading`);
      this.title = text;
    }
    if (depth === 2) {
      this.sections.push({ href: '#' + id, label: text });
      if (this.file === 'docs/index.md') this.groups.push({ title: text, links: [] });
    }
    return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
  }

  override link(token: Tokens.Link) {
    const href = localLink(this.file, token.href);
    this.links.push(href);
    if (this.file === 'docs/index.md' && href.endsWith('.html')) {
      this.groups.at(-1)?.links.push({ href, label: token.text });
    }
    return super.link({ ...token, href });
  }

  override tablecell(cell: Tokens.TableCell) {
    return cell.header ? `<th scope="col">${this.parser.parseInline(cell.tokens)}</th>` : super.tablecell(cell);
  }

  override table(token: Tokens.Table) {
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="Scrollable table">${super.table(token)}</div>`;
  }

  override code({ text, lang }: Tokens.Code) {
    return renderCode(text, lang);
  }

  override html({ text }: Tokens.HTML | Tokens.Tag) { return escape(text); }
}

function navigation(links: Link[], current?: string) {
  return links.map(({ href, label }) =>
    `<a href="${escape(href)}"${href === current ? ' aria-current="page"' : ''}>${escape(label)}</a>`).join('');
}

function renderIndex(tokens: Token[], renderer: GuideRenderer) {
  const sections: Token[][] = [[]];
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth === 2) sections.push([]);
    sections.at(-1)!.push(token);
  }
  const [intro, ...groups] = sections.map(section => marked.parser(section, { renderer }));
  return `<header class="reference-header">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>
      </svg>
      <hgroup>${intro}</hgroup>
    </header>
    ${groups.map(group => `<section>${group}</section>`).join('')}`;
}

export async function generateDocs() {
  await highlighterReady;
  const files = ['README.md', 'tests/README.md', ...readdirSync('docs')
    .filter(name => name.endsWith('.md') && name !== 'AGENTS.md').map(name => 'docs/' + name)];
  const pages = new Map<string, { renderer: GuideRenderer; html: string }>();
  for (const file of files) {
    const renderer = new GuideRenderer(file);
    const tokens = marked.lexer(readFileSync(file, 'utf8'));
    const html = file === 'docs/index.md' ? renderIndex(tokens, renderer) : marked.parser(tokens, { renderer });
    if (!renderer.title) throw Error(`${file}: missing top-level heading`);
    const path = pagePath(file);
    if (pages.has(path)) throw Error(`Duplicate documentation path: ${path}`);
    pages.set(path, { renderer, html });
  }

  const groups = pages.get('index.html')?.renderer.groups;
  if (!groups?.length) throw Error('Add documentation sections to docs/index.md');
  const order = groups.flatMap(group => group.links);
  return Array.from(pages, ([path, { renderer, html }]) => {
    for (const href of renderer.links) {
      if (/^(https?:|mailto:|\.\.?\/)/.test(href)) continue;
      const [to, id] = href.split('#');
      const target = pages.get(to || path);
      if (!target || (id && !Object.hasOwn(target.renderer.slugs.occurrences, decodeURIComponent(id)))) {
        throw Error(`${renderer.file}: broken link ${href}`);
      }
    }
    const title = renderer.file === 'README.md' ? 'Overview' : renderer.title;
    const index = order.findIndex(link => link.href === path);
    if (path !== 'index.html' && index < 0) throw Error(`Link ${renderer.file} from docs/index.md`);
    return {
      filename: 'docs/' + path,
      title,
      html,
      directory: path === 'index.html',
      category: groups.find(group => group.links.includes(order[index]))?.title,
      groups: groups.map(group => ({ title: group.title, links: navigation(group.links, path) })),
      contents: navigation(renderer.sections),
      previous: order[index - 1],
      next: index < 0 ? undefined : order[index + 1],
    };
  });
}
