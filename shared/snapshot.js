/**
 * Saves a piece of the page as a PNG that looks like the page.
 *
 * The charts here are HTML and SVG styled by the site's stylesheets, and what
 * a reader has selected lives in classes and inline custom properties. So the
 * export does not redraw anything: it clones the live node, carries the page's
 * own CSS rules and fonts along, and lets the browser render that copy inside
 * an SVG `<foreignObject>`, which a canvas can turn into pixels. Whatever is
 * on screen — the filters applied, the bar that is selected, the zoom of a map
 * — is what is saved, under a title, the active filters, and the source.
 *
 * An SVG used as an image is a sealed document: no stylesheet of the page
 * reaches it and it may fetch nothing. Three things follow.
 *
 *  - The rules are copied in as text. Media queries are decided against the
 *    real window first and flattened, because inside the image "the viewport"
 *    is the image, and a half-width panel would otherwise export in the
 *    phone layout.
 *  - Fonts are inlined as data URIs — only the cuts the page has actually
 *    loaded, so a Latin page does not carry the Vietnamese subset along.
 *  - Ancestors are rebuilt as empty `display: contents` shells, so a selector
 *    such as `.panel--wide .bars` still matches without the ancestors'
 *    boxes, and `html` / `body` rules are pointed at two stand-in elements.
 *
 * The image must be a `data:` URI: Chromium taints a canvas that draws a
 * `blob:` SVG containing a foreignObject.
 */

import { download } from './download.js';

const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';

/** Controls that drive the page and mean nothing in a picture. */
const CONTROLS = [
    '[data-no-export]', '.panel__fullscreen', '.panel__export', '.panel__save', '.world__controls', '.world__nudge',
    '.network__controls', '.fullscreen-row', '.pager__button', '.link-button', 'details:not([open])'
].join(',');

const PADDING = 32;
const MIN_WIDTH = 480;
const MAX_PIXELS = 32e6;

/** `html` and `body` as type selectors, wherever they stand in a selector. */
const ROOT_TYPES = /(^|[\s,>+~(])(html|body)(?=$|[\s,.:#>[+~)])/g;

const fontData = new Map();

async function dataUri(url) {
    if (!fontData.has(url)) {
        fontData.set(url, fetch(url).then(response => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.blob();
        }).then(blob => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        })));
    }
    return fontData.get(url);
}

const unquote = value => value.trim().replace(/^["']|["']$/g, '');
const compact = value => value.replace(/\s+/g, '').toLowerCase();

/** Whether the page has loaded the face a `@font-face` rule declares. */
function inUse(rule) {
    const family = unquote(rule.style.getPropertyValue('font-family'));
    const style = rule.style.getPropertyValue('font-style') || 'normal';
    const range = compact(rule.style.getPropertyValue('unicode-range') || 'U+0-10FFFF');
    for (const face of document.fonts) {
        if (face.status === 'loaded' && unquote(face.family) === family && face.style === style
            && compact(face.unicodeRange) === range) return true;
    }
    return false;
}

async function fontFace(rule) {
    const source = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(rule.style.getPropertyValue('src'));
    if (!source) return '';
    try {
        const uri = await dataUri(new URL(source[1], rule.parentStyleSheet?.href ?? location.href).href);
        const descriptors = ['font-family', 'font-style', 'font-weight', 'font-stretch', 'unicode-range']
            .map(name => [name, rule.style.getPropertyValue(name)]).filter(([, value]) => value)
            .map(([name, value]) => `${name}:${value}`).join(';');
        return `@font-face{${descriptors};src:url(${uri})}`;
    } catch (error) {
        console.warn('[ZMO] a webfont could not be embedded in the export', error);
        return '';
    }
}

/**
 * Every rule that applies to this window, as text, with the fonts inlined.
 *
 * Read once per export rather than cached for the page's life: resizing the
 * window changes which media queries hold. Font files are cached.
 */
async function pageCss() {
    const rules = [];
    const fonts = [];
    const walk = list => {
        for (const rule of list) {
            if (rule instanceof CSSImportRule) {
                if (rule.styleSheet && (!rule.media.mediaText || matchMedia(rule.media.mediaText).matches)) walk(rule.styleSheet.cssRules);
            } else if (rule instanceof CSSMediaRule) {
                if (matchMedia(rule.conditionText).matches) walk(rule.cssRules);
            } else if (rule instanceof CSSSupportsRule) {
                if (CSS.supports(rule.conditionText)) walk(rule.cssRules);
            } else if (rule instanceof CSSFontFaceRule) {
                fonts.push(rule);
            } else if (rule instanceof CSSStyleRule) {
                rules.push(`${rule.selectorText.replace(ROOT_TYPES, '$1.snapshot-$2')}{${rule.style.cssText}}`);
            }
            // Keyframes are left behind: the picture is still.
        }
    };
    for (const sheet of document.styleSheets) {
        // A cross-origin sheet refuses to be read; the page has none of its own.
        try { walk(sheet.cssRules); } catch { /* skipped */ }
    }
    await document.fonts.ready;
    const used = fonts.filter(inUse);
    const faces = await Promise.all((used.length ? used : fonts).map(fontFace));
    return faces.join('') + rules.join('');
}

/** The rules of the export itself; `.snapshot` scopes them on the live page too. */
const OWN_CSS = `
.snapshot,.snapshot *{transition:none!important;animation:none!important}
.snapshot .table-scroll{overflow:visible!important;max-width:none!important}
.snapshot button{cursor:default}
.snapshot .bar__label{white-space:normal!important;overflow:visible!important}
`;

/** A copy of `node` in which form controls show what they show on screen. */
function copy(node) {
    const clone = node.cloneNode(true);
    const live = [node, ...node.querySelectorAll('*')];
    const copies = [clone, ...clone.querySelectorAll('*')];
    live.forEach((source, index) => {
        const target = copies[index];
        if (source instanceof HTMLInputElement) {
            target.setAttribute('value', source.value);
            if (source.checked) target.setAttribute('checked', ''); else target.removeAttribute('checked');
        } else if (source instanceof HTMLOptionElement) {
            if (source.selected) target.setAttribute('selected', ''); else target.removeAttribute('selected');
        } else if (source instanceof HTMLTextAreaElement) {
            target.textContent = source.value;
        }
    });
    for (const control of clone.querySelectorAll(CONTROLS)) control.remove();
    return clone;
}

/** The node's ancestors below `<body>`, outermost first, as boxless shells. */
function shells(node) {
    const chain = [];
    for (let parent = node.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
        // A <details> would hide its content behind a summary it no longer has.
        const shell = document.createElement(parent.tagName === 'DETAILS' ? 'div' : parent.tagName);
        if (parent.id) shell.id = parent.id;
        shell.className = parent.className;
        // A panel on the whole screen sizes its pictures from the screen's height.
        shell.classList.remove('panel--fullscreen');
        for (const { name, value } of parent.attributes) if (name.startsWith('data-')) shell.setAttribute(name, value);
        shell.style.display = 'contents';
        chain.unshift(shell);
    }
    return chain;
}

function line(tag, text, style) {
    const node = document.createElement(tag);
    node.textContent = text;
    node.style.cssText = style;
    return node;
}

/**
 * The picture's own layout: a white card with the title and the selection
 * above the copy, and where the data came from below it.
 */
function compose(node, { title, scope, footer, width }) {
    const card = document.createElement('div');
    card.className = 'snapshot';
    card.style.cssText = `box-sizing:border-box;width:${width}px;padding:${PADDING - 4}px ${PADDING}px ${PADDING - 8}px;`
        + 'background:var(--c-surface,#fff);color:var(--c-ink,#1a1d23);font-family:var(--font-ui,sans-serif);text-align:left;';
    const style = document.createElement('style');
    style.textContent = OWN_CSS;
    card.append(style);

    if (title) card.append(line('div', title, 'font-family:var(--font-display,serif);font-size:24px;line-height:1.2;color:var(--c-brand-strong,#142748);margin:0 0 4px;'));
    if (scope) card.append(line('div', scope, 'font-size:13px;line-height:1.45;color:var(--c-ink-muted,#4a5058);margin:0;white-space:pre-line;max-width:110ch;'));
    const body = document.createElement('div');
    body.style.cssText = 'margin:18px 0 0;';
    const chain = shells(node);
    const inner = chain.reduce((parent, shell) => { parent.append(shell); return shell; }, body);
    inner.append(copy(node));
    card.append(body);
    if (footer) {
        card.append(line('div', footer, 'margin:18px 0 0;padding-top:10px;border-top:1px solid var(--c-line,#e3dfd5);'
            + 'font-size:11px;line-height:1.45;color:var(--c-ink-soft,#626974);'));
    }
    return card;
}

/** How wide the copy has to be for nothing in it to scroll sideways. */
function naturalWidth(node) {
    let width = node.getBoundingClientRect().width;
    // Not laid out — inside a closed section, or a hidden tab's zero-width page.
    if (!width) throw new Error('Nothing to export');
    // On a phone the chart is narrower than its own title and filters need.
    width = Math.max(width, MIN_WIDTH);
    for (const scroller of node.querySelectorAll('.table-scroll')) {
        width = Math.max(width, scroller.scrollWidth + (width - scroller.clientWidth));
    }
    return Math.ceil(width) + 2 * PADDING;
}

/**
 * Renders `node` to a PNG blob.
 *
 * @param {Element} node What to save; it is not modified.
 * @param {object} options
 * @param {string} [options.title]
 * @param {string} [options.scope] The selection, in words; a line break starts a note.
 * @param {string} [options.footer] Source and dataset.
 * @param {number} [options.scale] Device pixels per CSS pixel.
 * @returns {Promise<Blob>}
 */
export async function snapshot(node, { title, scope, footer, scale = 2 } = {}) {
    // Checked before the slow part, so a chart in a closed section or a hidden
    // tab fails at once and the button can say so, rather than after fonts load.
    // `checkVisibility` is what sees a closed <details>: its content keeps a
    // box (it is hidden with `content-visibility`), so the width alone passes.
    if (!node?.isConnected || !node.getBoundingClientRect().width || node.checkVisibility?.() === false) {
        throw new Error('Nothing to export');
    }
    const css = await pageCss();
    const width = naturalWidth(node);
    const card = compose(node, { title, scope, footer, width });

    // Laid out once on the live page, off screen, to learn how tall it is.
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;pointer-events:none;contain:layout style;`;
    host.append(card);
    document.body.append(host);
    let height;
    try { height = Math.ceil(card.getBoundingClientRect().height); }
    finally { host.remove(); }
    if (!height) throw new Error('Nothing to export');

    // Stand-ins for <html> and <body>, so their rules and what they hand down
    // (font, colour, line height) reach the copy; their own boxes are undone.
    const page = document.createElementNS(XHTML, 'div');
    page.className = `snapshot-html ${document.documentElement.className}`;
    const body = document.createElement('div');
    body.className = `snapshot-body ${document.body.className}`;
    for (const { name, value } of document.body.attributes) if (name.startsWith('data-')) body.setAttribute(name, value);
    const undo = 'position:static;display:block;margin:0;padding:0;min-height:0;height:auto;width:auto;max-width:none;overflow:visible;background:none;';
    page.style.cssText = undo;
    body.style.cssText = undo;
    const style = document.createElement('style');
    style.textContent = css;
    body.append(card);
    page.append(style, body);

    const rootSize = getComputedStyle(document.documentElement).fontSize;
    const markup = new XMLSerializer().serializeToString(page);
    const svg = `<svg xmlns="${SVG}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="font-size:${rootSize}">`
        + `<foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`;

    const image = new Image();
    image.decoding = 'sync';
    await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('The export could not be rendered'));
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });

    const factor = Math.min(scale, Math.sqrt(MAX_PIXELS / (width * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * factor);
    canvas.height = Math.round(height * factor);
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG export failed');
    return blob;
}

/** A file name from a chart title: lower case, ASCII, hyphenated. */
export function fileName(title, prefix = 'zmo', extension = 'png') {
    const slug = title.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `${prefix}-${slug || 'chart'}.${extension}`;
}

/*
 * Saving and copying are the same picture sent to two places, so both go
 * through one `snapshot()` call and differ only in where the blob lands.
 */

export async function savePng(node, options) {
    download(await snapshot(node, options), options.name ?? fileName(options.title ?? ''), 'image/png');
}

/** Whether this browser can put an image on the clipboard at all. */
export function canCopyImage() {
    return typeof window !== 'undefined' && Boolean(window.ClipboardItem && navigator.clipboard?.write);
}

/**
 * Puts the picture on the clipboard.
 *
 * Must be called straight from the click, with no `await` before it: the
 * clipboard is handed the *promise* of the blob, which is what lets Safari keep
 * the user's gesture alive while the picture renders. A failed render rejects
 * the write, so the caller sees it as one failure.
 */
export function copyPng(node, options) {
    return navigator.clipboard.write([new ClipboardItem({ 'image/png': snapshot(node, options) })]);
}
