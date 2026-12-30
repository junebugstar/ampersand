import type { ContentBlock, DocumentMetadata, DocumentRecord, SourceType } from '../types.ts';

const REMOVE_SELECTORS = [
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'svg',
  'canvas',
  'form',
  'input',
  'select',
  'textarea',
  'button',
  'nav',
  'footer',
  'aside',
  'dialog',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="complementary"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-hidden="true"]',
  '.advertisement',
  '.ad-container',
  '.ad-slot',
  '.ads',
  '.banner-ad',
  '.cookie-banner',
  '.cookie-consent',
  '.newsletter',
  '.newsletter-signup',
  '.social-share',
  '.share-buttons',
  '.related-posts',
  '.recommended',
  '.comments',
  '#comments',
  '.sidebar',
  '.popup',
  '.modal',
  '.paywall',
  '.breadcrumb',
  '.breadcrumbs',
].join(',');

const NEGATIVE_CLASS_PATTERN =
  /\b(ad|ads|advert|banner|breadcrumbs?|comment|cookie|consent|footer|header|hero-cta|menu|modal|nav|newsletter|paywall|popup|promo|related|share|sidebar|signin|signup|social|sponsor|subscribe|ticker|toc|widget)\b/i;

const POSITIVE_CLASS_PATTERN =
  /\b(article|body|content|entry|main|markdown|post|prose|read|story|text)\b/i;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\u00a0/g, ' ').replace(/[ \t\r\n]+/g, ' ').trim();
}

export function sanitizeUrl(raw: string, baseUrl?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(javascript|vbscript|file):/i.test(trimmed)) return '';
  if (/^data:/i.test(trimmed)) {
    // Allow only safe raster data URIs for images if embedded directly in pasted HTML
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(trimmed)) {
      return trimmed;
    }
    return '';
  }
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return '';
    }
    return resolved.toString();
  } catch {
    // Keep safe relative asset paths (e.g. /src/assets/...)
    if (trimmed.startsWith('/')) {
      return trimmed;
    }
    return '';
  }
}

function isLikelyTrackerImage(img: Element): boolean {
  const src = (img.getAttribute('src') || '').toLowerCase();
  const widthAttr = Number(img.getAttribute('width') || '');
  const heightAttr = Number(img.getAttribute('height') || '');
  if ((widthAttr > 0 && widthAttr <= 4) || (heightAttr > 0 && heightAttr <= 4)) {
    return true;
  }
  if (/pixel|tracker|analytics|beacon|doubleclick|googlesyndication|facebook\.com\/tr/i.test(src)) {
    return true;
  }
  return false;
}

function pickBestImageSrc(img: Element, baseUrl?: string): string {
  const candidates = [
    img.getAttribute('src'),
    img.getAttribute('data-src'),
    img.getAttribute('data-lazy-src'),
    img.getAttribute('data-original'),
  ];
  for (const c of candidates) {
    if (c) {
      const safe = sanitizeUrl(c, baseUrl);
      if (safe) return safe;
    }
  }
  const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset');
  if (srcset) {
    const parts = srcset
      .split(',')
      .map((item) => item.trim().split(/\s+/)[0])
      .filter(Boolean);
    const chosen = parts[parts.length - 1];
    if (chosen) return sanitizeUrl(chosen, baseUrl);
  }
  return '';
}

function getMetaContent(doc: Document, selectors: string[]): string {
  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    const val = el?.getAttribute('content')?.trim();
    if (val) return val;
  }
  return '';
}

function formatReadableDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed.slice(0, 60);
  }
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function extractMetadata(doc: Document, sourceUrl: string): DocumentMetadata {
  const ogTitle = getMetaContent(doc, [
    'meta[property="og:title"]',
    'meta[name="twitter:title"]',
  ]);
  const h1Text = normalizeWhitespace(doc.querySelector('article h1, main h1, h1')?.textContent || '');
  const titleTag = normalizeWhitespace(doc.querySelector('title')?.textContent || '');
  const title = h1Text || ogTitle || titleTag || 'Untitled Document';

  const author = getMetaContent(doc, [
    'meta[name="author"]',
    'meta[property="article:author"]',
    'meta[name="twitter:creator"]',
  ]) || normalizeWhitespace(doc.querySelector('[rel="author"], .author, .byline')?.textContent || '').slice(0, 120);

  const rawDate =
    getMetaContent(doc, [
      'meta[property="article:published_time"]',
      'meta[name="pubdate"]',
      'meta[name="publishdate"]',
      'meta[name="date"]',
    ]) ||
    doc.querySelector('time[datetime]')?.getAttribute('datetime') ||
    normalizeWhitespace(doc.querySelector('time')?.textContent || '');

  const publishedDate = formatReadableDate(rawDate) || formatReadableDate(new Date().toISOString());

  let siteName = getMetaContent(doc, ['meta[property="og:site_name"]']);
  if (!siteName && sourceUrl) {
    try {
      siteName = new URL(sourceUrl).hostname.replace(/^www\./, '');
    } catch {
      siteName = '';
    }
  }

  return {
    title,
    author: author.replace(/^by\s+/i, '').trim(),
    publishedDate,
    siteName,
    sourceUrl,
    customHeader: siteName ? `${siteName} — Print Edition` : 'ampersand Reading Edition',
    customFooter: sourceUrl ? `Saved locally from ${siteName || sourceUrl}` : 'Prepared locally with ampersand',
    showTitle: true,
    showByline: Boolean(author),
    showDate: Boolean(publishedDate),
    showSourceUrl: Boolean(sourceUrl),
    showCustomHeader: false,
    showCustomFooter: false,
  };
}

function scoreContainer(el: Element): number {
  const tag = el.tagName.toLowerCase();
  let score = 0;

  if (tag === 'article') score += 45;
  if (tag === 'main' || el.getAttribute('role') === 'main') score += 35;

  const idAndClass = `${el.id} ${typeof el.className === 'string' ? el.className : ''}`;
  if (POSITIVE_CLASS_PATTERN.test(idAndClass)) score += 20;
  if (NEGATIVE_CLASS_PATTERN.test(idAndClass)) score -= 30;

  const paragraphs = el.querySelectorAll('p');
  let proseLength = 0;
  paragraphs.forEach((p) => {
    const t = normalizeWhitespace(p.textContent || '');
    if (t.length >= 25) proseLength += t.length;
  });

  score += Math.min(200, proseLength / 25);
  score += Math.min(30, paragraphs.length * 2.5);

  const linkText = Array.from(el.querySelectorAll('a')).reduce(
    (sum, a) => sum + normalizeWhitespace(a.textContent || '').length,
    0
  );
  const totalText = Math.max(1, normalizeWhitespace(el.textContent || '').length);
  const linkDensity = linkText / totalText;
  if (linkDensity > 0.45) score -= 45;

  return score;
}

function findPrimaryContainer(doc: Document): Element {
  const candidates = Array.from(
    doc.querySelectorAll('article, main, [role="main"], section, div')
  );
  let best: Element | null = null;
  let bestScore = -Infinity;

  for (const el of candidates) {
    const pCount = el.querySelectorAll('p').length;
    const hCount = el.querySelectorAll('h2, h3, h4').length;
    if (pCount === 0 && hCount === 0) continue;
    const score = scoreContainer(el);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best || doc.body;
}

function extractBlocksFromElement(
  root: Element,
  baseUrl: string | undefined,
  articleTitle: string
): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  const seenImages = new Set<string>();
  let skippedDuplicateTitle = false;

  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (tag === 'h1') {
      const text = normalizeWhitespace(el.textContent || '');
      if (!text) return;
      if (!skippedDuplicateTitle && text.toLowerCase() === articleTitle.toLowerCase()) {
        skippedDuplicateTitle = true;
        return;
      }
      blocks.push({ id: makeId('h'), type: 'heading', level: 2, text });
      return;
    }

    if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const text = normalizeWhitespace(el.textContent || '');
      if (!text) return;
      const level = tag === 'h2' ? 2 : tag === 'h3' ? 3 : 4;
      blocks.push({ id: makeId('h'), type: 'heading', level, text });
      return;
    }

    if (tag === 'p') {
      // Check for standalone meaningful images inside a paragraph
      const imgs = Array.from(el.querySelectorAll('img'));
      for (const img of imgs) {
        if (isLikelyTrackerImage(img)) continue;
        const src = pickBestImageSrc(img, baseUrl);
        if (src && !seenImages.has(src)) {
          seenImages.add(src);
          blocks.push({
            id: makeId('img'),
            type: 'image',
            src,
            alt: normalizeWhitespace(img.getAttribute('alt') || ''),
            caption: '',
          });
        }
      }
      const text = normalizeWhitespace(el.textContent || '');
      if (text) {
        blocks.push({ id: makeId('p'), type: 'paragraph', text });
      }
      return;
    }

    if (tag === 'blockquote') {
      const citeEl = el.querySelector('cite, footer');
      const attribution = normalizeWhitespace(citeEl?.textContent || '');
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll('cite, footer').forEach((c) => c.remove());
      const text = normalizeWhitespace(clone.textContent || '');
      if (text) {
        blocks.push({
          id: makeId('q'),
          type: 'blockquote',
          text,
          attribution: attribution || undefined,
        });
      }
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(el.children)
        .filter((child) => child.tagName.toLowerCase() === 'li')
        .map((li) => normalizeWhitespace(li.textContent || ''))
        .filter(Boolean);
      if (items.length > 0) {
        blocks.push({
          id: makeId('l'),
          type: 'list',
          ordered: tag === 'ol',
          items,
        });
      }
      return;
    }

    if (tag === 'figure') {
      const img = el.querySelector('img');
      if (img && !isLikelyTrackerImage(img)) {
        const src = pickBestImageSrc(img, baseUrl);
        if (src && !seenImages.has(src)) {
          seenImages.add(src);
          const caption = normalizeWhitespace(el.querySelector('figcaption')?.textContent || '');
          blocks.push({
            id: makeId('img'),
            type: 'image',
            src,
            alt: normalizeWhitespace(img.getAttribute('alt') || ''),
            caption,
          });
          return;
        }
      }
      const pre = el.querySelector('pre');
      if (pre) {
        const code = (pre.textContent || '').replace(/^\n+|\n+$/g, '');
        if (code.trim()) {
          blocks.push({ id: makeId('c'), type: 'code', language: '', code });
        }
      }
      return;
    }

    if (tag === 'img') {
      if (isLikelyTrackerImage(el)) return;
      const src = pickBestImageSrc(el, baseUrl);
      if (src && !seenImages.has(src)) {
        seenImages.add(src);
        blocks.push({
          id: makeId('img'),
          type: 'image',
          src,
          alt: normalizeWhitespace(el.getAttribute('alt') || ''),
          caption: '',
        });
      }
      return;
    }

    if (tag === 'pre') {
      const codeEl = el.querySelector('code');
      const className = codeEl?.className || el.className || '';
      const langMatch = String(className).match(/language-([a-z0-9_+-]+)/i);
      const code = (codeEl?.textContent ?? el.textContent ?? '').replace(/^\n+|\n+$/g, '');
      if (code.trim()) {
        blocks.push({
          id: makeId('c'),
          type: 'code',
          language: langMatch ? langMatch[1] : '',
          code,
        });
      }
      return;
    }

    if (tag === 'table') {
      const rowsEls = Array.from(el.querySelectorAll('tr'));
      if (rowsEls.length === 0) return;
      let headers: string[] = [];
      const rows: string[][] = [];
      rowsEls.forEach((tr, idx) => {
        const ths = Array.from(tr.querySelectorAll('th'));
        const tds = Array.from(tr.querySelectorAll('td'));
        if (idx === 0 && ths.length > 0 && tds.length === 0) {
          headers = ths.map((cell) => normalizeWhitespace(cell.textContent || ''));
        } else {
          const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
            normalizeWhitespace(cell.textContent || '')
          );
          if (cells.some(Boolean)) rows.push(cells);
        }
      });
      if (headers.length > 0 || rows.length > 0) {
        blocks.push({ id: makeId('t'), type: 'table', headers, rows });
      }
      return;
    }

    if (tag === 'hr') {
      if (blocks.length > 0 && blocks[blocks.length - 1].type !== 'divider') {
        blocks.push({ id: makeId('d'), type: 'divider' });
      }
      return;
    }

    // Recurse into generic structural containers
    if (
      tag === 'div' ||
      tag === 'section' ||
      tag === 'article' ||
      tag === 'main' ||
      tag === 'header' ||
      tag === 'span'
    ) {
      Array.from(el.childNodes).forEach(walk);
    }
  };

  Array.from(root.childNodes).forEach(walk);

  // Trim trailing divider if present
  while (blocks.length > 0 && blocks[blocks.length - 1].type === 'divider') {
    blocks.pop();
  }

  return blocks;
}

export function cleanHtmlToDocument(
  rawHtml: string,
  sourceUrl = '',
  sourceType: SourceType = 'html'
): DocumentRecord {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Extract metadata before stripping header/footer/meta elements
  const metadata = extractMetadata(doc, sourceUrl);

  // Remove scripts, trackers, ads, forms, navigation chrome
  doc.querySelectorAll(REMOVE_SELECTORS).forEach((el) => el.remove());

  // Strip inline event handler attributes as a defense-in-depth measure
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        el.removeAttribute(attr.name);
      }
    }
  });

  const primary = findPrimaryContainer(doc);
  let blocks = extractBlocksFromElement(primary, sourceUrl || undefined, metadata.title);

  // Fallback if heuristic container yielded almost nothing
  if (blocks.length === 0) {
    blocks = extractBlocksFromElement(doc.body, sourceUrl || undefined, metadata.title);
  }

  // Final fallback for raw text pasted inside the HTML tab
  if (blocks.length === 0) {
    const fallbackText = normalizeWhitespace(doc.body.textContent || '');
    if (fallbackText) {
      blocks = [{ id: makeId('p'), type: 'paragraph', text: fallbackText }];
    }
  }

  const now = Date.now();
  return {
    id: makeId('doc'),
    sourceType,
    createdAt: now,
    updatedAt: now,
    metadata,
    blocks,
    highlights: [],
  };
}

export function parseMarkdownOrTextToDocument(
  rawInput: string,
  mode: 'markdown' | 'text' | 'auto' = 'auto',
  customTitle?: string
): DocumentRecord {
  const normalizedInput = rawInput.replace(/\r\n/g, '\n').trim();
  const lines = normalizedInput.split('\n');

  const looksLikeMarkdown =
    mode === 'markdown' ||
    (mode === 'auto' &&
      lines.some((line) => /^(#{1,4}\s+|>\s+|[-*+]\s+|\d+\.\s+|```|!\[.*\]\()/.test(line.trim())));

  let title = customTitle?.trim() || '';
  const blocks: ContentBlock[] = [];

  if (!looksLikeMarkdown) {
    const paragraphs = normalizedInput
      .split(/\n{2,}/)
      .map((p) => normalizeWhitespace(p))
      .filter(Boolean);

    if (!title && paragraphs.length > 0) {
      if (paragraphs[0].length <= 100 && paragraphs.length > 1) {
        title = paragraphs.shift()!;
      } else {
        title = paragraphs[0].slice(0, 72) + (paragraphs[0].length > 72 ? '…' : '');
      }
    }

    for (const p of paragraphs) {
      blocks.push({ id: makeId('p'), type: 'paragraph', text: p });
    }
  } else {
    let i = 0;
    while (i < lines.length) {
      const rawLine = lines[i];
      const line = rawLine.trim();

      if (!line) {
        i++;
        continue;
      }

      // Fenced code block
      if (line.startsWith('```')) {
        const language = line.slice(3).trim();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing fence
        blocks.push({
          id: makeId('c'),
          type: 'code',
          language,
          code: codeLines.join('\n'),
        });
        continue;
      }

      // Divider
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
        blocks.push({ id: makeId('d'), type: 'divider' });
        i++;
        continue;
      }

      // Heading
      const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        const depth = headingMatch[1].length;
        const text = headingMatch[2].replace(/\*\*/g, '').replace(/__/g, '').trim();
        if (depth === 1 && !title) {
          title = text;
        } else {
          const level: 2 | 3 | 4 = depth <= 2 ? 2 : depth === 3 ? 3 : 4;
          blocks.push({ id: makeId('h'), type: 'heading', level, text });
        }
        i++;
        continue;
      }

      // Image ![alt](url)
      const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
      if (imgMatch) {
        const safeSrc = sanitizeUrl(imgMatch[2]);
        if (safeSrc) {
          blocks.push({
            id: makeId('img'),
            type: 'image',
            src: safeSrc,
            alt: imgMatch[1].trim(),
            caption: imgMatch[3]?.trim() || '',
          });
        }
        i++;
        continue;
      }

      // Blockquote
      if (line.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        blocks.push({
          id: makeId('q'),
          type: 'blockquote',
          text: quoteLines.join(' ').trim(),
        });
        continue;
      }

      // Pipe table
      if (line.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(lines[i + 1].trim())) {
        const splitRow = (r: string) =>
          r
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());
        const headers = splitRow(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes('|')) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        blocks.push({ id: makeId('t'), type: 'table', headers, rows });
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*+]\s+/, '').trim());
          i++;
        }
        blocks.push({ id: makeId('l'), type: 'list', ordered: false, items });
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, '').trim());
          i++;
        }
        blocks.push({ id: makeId('l'), type: 'list', ordered: true, items });
        continue;
      }

      // Paragraph accumulation
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,4}\s+|>\s+|[-*+]\s+|\d+\.\s+|```|!\[.*\]\(|-{3,}$|\*{3,}$)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      if (paraLines.length > 0) {
        // Lightly clean inline markdown markers for clean print prose
        const text = paraLines
          .join(' ')
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
          .replace(/(\*\*|__)(.*?)\1/g, '$2')
          .replace(/(\*|_)(.*?)\1/g, '$2')
          .replace(/`([^`]+)`/g, '$1');
        blocks.push({ id: makeId('p'), type: 'paragraph', text });
      }
    }
  }

  const now = Date.now();
  return {
    id: makeId('doc'),
    sourceType: looksLikeMarkdown ? 'markdown' : 'text',
    createdAt: now,
    updatedAt: now,
    metadata: {
      title: title || 'Untitled Document',
      author: '',
      publishedDate: formatReadableDate(new Date().toISOString()),
      siteName: looksLikeMarkdown ? 'Markdown Note' : 'Pasted Text',
      sourceUrl: '',
      customHeader: 'ampersand Reading Edition',
      customFooter: 'Prepared locally with ampersand',
      showTitle: true,
      showByline: false,
      showDate: true,
      showSourceUrl: false,
      showCustomHeader: false,
      showCustomFooter: false,
    },
    blocks,
    highlights: [],
  };
}

export function looksLikeHtml(input: string): boolean {
  return /<\s*(html|head|body|article|main|div|p|h[1-6]|ul|ol|table|blockquote|section)\b[^>]*>/i.test(input);
}
