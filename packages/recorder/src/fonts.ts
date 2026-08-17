/**
 * Web fonts, captured as bytes while we are still on the recorded origin.
 *
 * rrweb inlines stylesheet *text*, which rewrites every relative `url()` into
 * an absolute one pointing back at the recorded site. Images survive that — an
 * `<img>` is not a CORS request — but fonts are, and almost no site sends
 * `Access-Control-Allow-Origin` on its font files. A replay served from the
 * dashboard's origin therefore fails to load them, and an icon font degrades
 * into its own ligature names: a toolbar of arrows replays as the literal words
 * "angle-right", "expand-left", "copy".
 *
 * Fetching the files here sidesteps the whole problem: the recorder runs on the
 * site itself, where the fonts are same-origin and no CORS check applies. The
 * bytes then travel with the recording as data: URIs, which also means a replay
 * keeps its typography after the origin redeploys — the same reason stylesheets
 * are inlined in the first place.
 */

/** rrweb custom-event tag carrying one captured `@font-face` rule. */
export const FONT_FACE_EVENT_TAG = 'total-retest:font-face';

/**
 * Bounds. Typography is cosmetic, so it gets a cosmetic share of the recording:
 * a page with more faces or fatter files than this loses the excess rather than
 * doubling the size of the session.
 */
const MAX_FONT_FACES = 40;
const MAX_TOTAL_BYTES = 1_500_000;

/**
 * Which file to take when a face offers several.
 *
 * One file per face is enough for replay — a browser downloads only the first
 * format it understands anyway — and woff2 is by far the smallest.
 */
const FORMAT_PREFERENCE = ['woff2', 'woff', 'otf', 'ttf', 'eot', 'svg'];

const MIME_BY_EXTENSION: Record<string, string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  svg: 'image/svg+xml',
};

/** Extensions the `format()` keywords map onto, for a src that omits the file suffix. */
const EXTENSION_BY_FORMAT: Record<string, string> = {
  woff2: 'woff2',
  woff: 'woff',
  truetype: 'ttf',
  opentype: 'otf',
  'embedded-opentype': 'eot',
  svg: 'svg',
};

/**
 * The `src` descriptor is read back from the browser's own serialisation, so it
 * always looks like `url("…") format("woff2"), url("…") format("woff")`.
 */
const SRC_ENTRY = /url\((['"]?)([^'")]+)\1\)(?:\s*format\((['"]?)([^'")]+)\3\))?/gi;
const SRC_DECLARATION = /src\s*:\s*[^;}]+/i;

export interface FontSrcEntry {
  url: string;
  /** The `format()` keyword, when the stylesheet declared one. */
  format?: string;
}

export function parseFontSrc(src: string): FontSrcEntry[] {
  const entries: FontSrcEntry[] = [];
  for (const match of src.matchAll(SRC_ENTRY)) {
    const url = match[2];
    if (url) entries.push({ url, format: match[4]?.toLowerCase() });
  }
  return entries;
}

/**
 * The file extension a src entry points at, from the URL or, failing that, from
 * its declared format. Empty when neither says.
 */
export function fontExtension(entry: FontSrcEntry): string {
  const path = entry.url.split(/[?#]/, 1)[0] ?? entry.url;
  const suffix = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (suffix in MIME_BY_EXTENSION) return suffix;
  return entry.format ? (EXTENSION_BY_FORMAT[entry.format] ?? '') : '';
}

/** Best-first, so the first entry we manage to fetch is also the one we want. */
export function preferredFontSrc(entries: FontSrcEntry[]): FontSrcEntry[] {
  const rank = (entry: FontSrcEntry): number => {
    const index = FORMAT_PREFERENCE.indexOf(fontExtension(entry));
    return index === -1 ? FORMAT_PREFERENCE.length : index;
  };
  return [...entries].sort((a, b) => rank(a) - rank(b));
}

/** Swap a rule's whole `src` descriptor for the one file we captured. */
export function replaceFontSrc(cssText: string, src: string): string {
  return cssText.replace(SRC_DECLARATION, `src: ${src}`);
}

/**
 * Absolutise a src URL, or null if it is not something we can fetch.
 *
 * A stylesheet's `url()` is relative to the *stylesheet*, not the document, and
 * that is also how the browser hands the descriptor back to us — `src` comes out
 * as `url("/fonts/icons.woff")`, exactly as written. Resolving against the
 * document instead would work only for same-directory sheets and quietly break
 * for anything served from a CDN path.
 */
export function resolveFontUrl(url: string, base: string): string | null {
  try {
    const resolved = new URL(url, base);
    return resolved.protocol === 'http:' || resolved.protocol === 'https:'
      ? resolved.href
      : null;
  } catch {
    return null;
  }
}

/**
 * Every `@font-face` rule the document can show us.
 *
 * A cross-origin stylesheet throws on `cssRules`, and there is nothing to do
 * about that: if we cannot read the rule we could not have rewritten it either,
 * and rrweb's inlining hit the same wall.
 */
function collectFontFaceRules(doc: Document): CSSFontFaceRule[] {
  const found: CSSFontFaceRule[] = [];

  const readSheet = (sheet: CSSStyleSheet): void => {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    walk(rules);
  };

  const walk = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      if (rule.type === CSSRule.FONT_FACE_RULE) {
        found.push(rule as CSSFontFaceRule);
      } else if (rule.type === CSSRule.IMPORT_RULE) {
        const imported = (rule as CSSImportRule).styleSheet;
        if (imported) readSheet(imported);
      } else if ('cssRules' in rule) {
        // @media, @supports, @layer — a face nested in one still applies.
        walk((rule as CSSGroupingRule).cssRules);
      }
    }
  };

  for (const sheet of Array.from(doc.styleSheets)) readSheet(sheet);
  // Constructed sheets are not in document.styleSheets, and a component library
  // that adopts one is exactly the kind of site that ships an icon font.
  for (const sheet of Array.from(doc.adoptedStyleSheets ?? [])) readSheet(sheet);
  return found;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // `String.fromCharCode(...bytes)` exceeds the argument limit on anything
  // larger than a small icon font, so feed btoa in chunks.
  const CHUNK = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

/**
 * Read the site's `@font-face` rules and return copies whose `src` is a data:
 * URI. Faces we cannot fetch are left out entirely — the original rule still
 * ships inside the inlined stylesheet, so replay is no worse off than before.
 */
export async function captureFontFaces(doc: Document = document): Promise<string[]> {
  const rules = collectFontFaceRules(doc).slice(0, MAX_FONT_FACES);
  const dataUris = new Map<string, string | null>();
  const captured: string[] = [];
  let remainingBytes = MAX_TOTAL_BYTES;

  const fetchAsDataUri = async (url: string, extension: string): Promise<string | null> => {
    const cached = dataUris.get(url);
    if (cached !== undefined) return cached;

    let uri: string | null = null;
    try {
      const response = await fetch(url);
      if (response.ok) {
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength <= remainingBytes) {
          remainingBytes -= buffer.byteLength;
          const mime = MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
          uri = `data:${mime};base64,${toBase64(buffer)}`;
        }
      }
    } catch {
      // Blocked, offline or gone. Nothing to capture.
    }
    dataUris.set(url, uri);
    return uri;
  };

  for (const rule of rules) {
    const cssText = rule.cssText;
    const src = rule.style.getPropertyValue('src') || cssText.match(SRC_DECLARATION)?.[0] || '';
    const entries = parseFontSrc(src);

    // Already self-contained — and rewriting a rule whose src holds a data URI
    // would trip over the semicolons inside it.
    if (entries.some((entry) => entry.url.startsWith('data:'))) continue;

    const base = rule.parentStyleSheet?.href ?? doc.baseURI;
    for (const entry of preferredFontSrc(entries)) {
      const url = resolveFontUrl(entry.url, base);
      if (!url) continue;
      const extension = fontExtension(entry);
      const uri = await fetchAsDataUri(url, extension);
      if (!uri) continue;
      const format = entry.format ?? extension;
      const replacement = format ? `url(${uri}) format("${format}")` : `url(${uri})`;
      captured.push(replaceFontSrc(cssText, replacement));
      break;
    }
  }

  return captured;
}
