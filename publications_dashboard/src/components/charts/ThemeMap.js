/**
 * The thematic map: every publication as a point, placed by the similarity of
 * its title to every other title.
 *
 * Positions come from `themes.json` — a UMAP projection computed offline by
 * `build_themes.py` — and colour from the theme's area, of which there are at
 * most eight so the categorical palette can carry them. The picture is drawn
 * once, when the data arrives: a filter only changes which points are lit, so
 * nothing moves under the reader and two thousand circles are not rebuilt on
 * every click.
 *
 * Points are not focusable. The theme ranking beside the map holds the same
 * information — every theme, its size, its area — as real buttons, which is
 * the keyboard and screen-reader route; the map is described as an image.
 *
 * Areas are not labelled on the map. They are not compact — a theme of one
 * area can sit inside another's region — so a label at an area's middle
 * landed on someone else's points. Hovering or focusing a theme or area
 * beside the map lights exactly its points (`highlight`).
 *
 * Themes are labelled, because without names a saved picture of the map is a
 * coloured cloud. Not at their mean, nor even their median: several themes
 * are two or three clusters apart, and the middle of those lies in another
 * theme's points. A theme's name goes where its points are densest — the
 * point with most of the theme within LABEL_REACH, and the median of those
 * neighbours — so it names the core of the theme, not its stragglers.
 * Largest themes are placed first and a name that would overlap one already
 * placed is dropped. A filter leaves the names of themes it greys out
 * entirely; nothing moves. The names can be hidden.
 *
 * The map zooms and pans by the page's shared rules (utils/zoom.js). Two
 * thousand points in a phone's width are a smear, and the dense middle of
 * the map cannot be read, or a single point touched, any other way. Points
 * shrink as the map grows — by the square root of the zoom, so a cluster
 * comes apart without its points vanishing — and names keep their size on
 * screen, so more of them find room the closer one looks. A name is kept
 * whole: it moves in from the edge of what is in view, and stays out from
 * under the zoom buttons.
 */

import { svg, el, mount } from '../../utils/dom.js';
import { fill } from '../../utils/translations.js';
import { recordTitle } from '../../utils/records.js';
import { formatNumber } from '../../utils/format.js';
import { ZOOM_STEP, ZoomGestures, wheelDelta, zoomControls } from '../../utils/zoom.js';

const WIDTH = 1000;
const MAX_ZOOM = 12;
const PADDING = 24;
// In map units: how near a point must be to count towards a theme's core.
const LABEL_REACH = 50;
// Theme names wrap at this many characters, onto at most this many lines.
const LABEL_CHARS = 24;
const LABEL_LINES = 3;
// Rough metrics of a label at its map size (15 units, set in maps.css), for
// collisions and line spacing.
const LABEL_CHAR_WIDTH = 7.9;
const LABEL_LINE = 16;
// Their type size in map units, and the smallest it may be on screen, in
// pixels: in a phone's width 15 map units are under five.
const LABEL_SIZE = 15;
const LABEL_MIN_PX = 10.5;

/** Whether two [left, top, right, bottom] boxes do not overlap. */
const apart = (a, b) => a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3];

/**
 * A theme name in lines of about LABEL_CHARS characters, broken between
 * words. Three lines hold every name there is today in either language; a
 * longer one ends in an ellipsis, and its full name is still in the ranking
 * beside the map and in the tooltip of each of its points.
 */
function shorten(name) {
    const lines = [''];
    const words = name.split(/\s+/).filter(Boolean);
    let index = 0;
    for (; index < words.length; index += 1) {
        const word = words[index];
        const line = lines[lines.length - 1];
        if (!line) lines[lines.length - 1] = word;
        else if (line.length + 1 + word.length <= LABEL_CHARS) lines[lines.length - 1] = `${line} ${word}`;
        else if (lines.length < LABEL_LINES) lines.push(word);
        else break;
    }
    if (index < words.length) lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[\s,;:]+$/, '')}…`;
    return lines;
}

export class ThemeMap {
    #circles = [];
    #records = [];
    #themeOf = new Map();
    #canvas = null;
    #status = null;
    /** One per theme: its label element, core, box and number of points. */
    #labels = [];
    #lit = null;
    /** The zoom's transform: scale and offset, in map units. */
    #view = { k: 1, x: 0, y: 0 };
    #height = 0;
    #gestures = null;
    #controls = null;
    #resize = null;

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {(id: string) => string} deps.themeLabel
     * @param {(id: string) => number} deps.areaSlot Palette slot of a theme's area.
     * @param {(id: string) => void} deps.onSelectTheme
     */
    constructor(container, { d3, settings, strings, locale, tooltip, themeLabel, areaSlot, onSelectTheme }) {
        Object.assign(this, { container, d3, settings, strings, locale, tooltip, themeLabel, areaSlot, onSelectTheme });
    }

    /** Builds the picture. Called once, with the whole register. */
    build(records, themes) {
        this.#records = records;
        const height = this.#height = Math.round(WIDTH * this.settings.map.height / 760);
        const scaleX = value => PADDING + (value + 1) / 2 * (WIDTH - 2 * PADDING);
        const scaleY = value => PADDING + (1 - value) / 2 * (height - 2 * PADDING);
        const { x, y } = themes.points;

        // Drawn area by area, so a small area is not buried under a large one
        // that happens to come later in the file.
        const order = records
            .filter(record => x[record.$index] != null && record.theme)
            .sort((a, b) => this.areaSlot(b.theme) - this.areaSlot(a.theme) || a.$index - b.$index);

        this.#circles = order.map(record => {
            const circle = svg('circle', {
                class: `map__point fill-${this.areaSlot(record.theme)}`,
                cx: scaleX(x[record.$index]).toFixed(1),
                cy: scaleY(y[record.$index]).toFixed(1),
                r: this.settings.map.radius,
                'data-index': record.$index
            });
            this.#themeOf.set(circle, record.theme);
            return circle;
        });

        this.#canvas = svg('svg', {
            class: 'map',
            viewBox: `0 0 ${WIDTH} ${height}`,
            role: 'img',
            'aria-label': fill(this.strings.mapLabel, { n: formatNumber(order.length, this.locale) }),
            on: {
                pointerover: event => this.#hover(event),
                pointermove: event => this.tooltip.move(event),
                pointerout: event => { if (event.target.matches?.('.map__point')) this.tooltip.hide(); },
                click: event => {
                    const theme = this.#themeOf.get(event.target);
                    if (theme) this.onSelectTheme(theme);
                }
            }
        }, [svg('g', { class: 'map__viewport' }, [svg('g', { class: 'map__points' }, this.#circles), this.#buildLabels(height)])]);
        this.#gestures = new ZoomGestures(this.#canvas, this.strings);
        this.#controls = this.#zoomable(height);

        this.#status = el('p', { class: 'map__status', 'aria-live': 'polite' });
        const toggle = el('button', {
            type: 'button', class: 'map__labels-toggle', 'aria-pressed': 'true',
            text: this.strings.mapLabels, title: this.strings.mapLabelsHint,
            dataset: { noExport: '' },
            on: {
                click: () => {
                    const on = toggle.getAttribute('aria-pressed') !== 'true';
                    toggle.setAttribute('aria-pressed', String(on));
                    this.#canvas.classList.toggle('map--unlabelled', !on);
                }
            }
        });
        mount(this.container, el('div', {}, [
            el('div', { class: 'map-frame' }, [this.#canvas, this.#gestures.note, this.#controls]),
            // Under the picture rather than on it, where the switch covered names.
            el('div', { class: 'map__footer' }, [this.#status, toggle])
        ]));
        this.#scaleLabels();
        this.#placeLabels();
        // The names' size depends on how wide the map is drawn.
        if (typeof ResizeObserver === 'function') {
            this.#resize = new ResizeObserver(() => { this.#scaleLabels(); this.#placeLabels(); });
            this.#resize.observe(this.#canvas);
        }
    }

    /**
     * Makes the picture zoom and pan, and returns its buttons — or nothing
     * where d3 is missing, when the map is simply still.
     */
    #zoomable(height) {
        const { d3 } = this;
        if (!d3?.zoom) return null;
        const viewport = this.#canvas.firstChild;
        const zoom = d3.zoom().scaleExtent([1, MAX_ZOOM])
            .extent([[0, 0], [WIDTH, height]]).translateExtent([[0, 0], [WIDTH, height]])
            .wheelDelta(wheelDelta)
            .filter(this.#gestures.accepts)
            .on('zoom', event => {
                viewport.setAttribute('transform', event.transform);
                this.#view = event.transform;
                const { k } = this.#view;
                this.#canvas.style.setProperty('--k', k);
                this.#canvas.style.setProperty('--r', (this.settings.map.radius / Math.sqrt(k)).toFixed(3));
                this.#canvas.classList.toggle('map--zoomed', k > 1);
                this.#scaleLabels();
                this.#placeLabels();
            });
        const map = d3.select(this.#canvas).call(zoom);
        return zoomControls([
            { content: '+', label: this.strings.zoomIn, action: () => map.call(zoom.scaleBy, ZOOM_STEP) },
            { content: '−', label: this.strings.zoomOut, action: () => map.call(zoom.scaleBy, 1 / ZOOM_STEP) },
            { content: '⟲', label: this.strings.resetView, action: () => map.call(zoom.transform, d3.zoomIdentity) }
        ]);
    }

    /**
     * Names keep their size on screen: their type is multiplied by `--label`
     * in maps.css, which undoes the zoom, and on a narrow map is raised
     * until the names are legible — fewer then fit, and zooming brings the
     * rest. Their line spacing and the room they take follow by the same
     * factor, about each name's own centre — unless that would push the name
     * past the edge of what is in view, when it moves in just far enough. A
     * name whose own spot is out of view is left there, and not shown.
     */
    #scaleLabels() {
        const { k } = this.#view;
        const drawn = this.#canvas.clientWidth / WIDTH;
        const legible = drawn ? Math.max(1, LABEL_MIN_PX / (LABEL_SIZE * drawn)) : 1;
        const factor = legible / k;
        this.#canvas.style.setProperty('--label', factor.toFixed(4));
        const view = this.#inView();
        const within = (value, low, high) => (low > high ? (low + high) / 2 : Math.min(Math.max(value, low), high));
        for (const label of this.#labels) {
            const half = [(label.home[2] - label.home[0]) / 2 * factor, (label.home[3] - label.home[1]) / 2 * factor];
            let [cx, cy] = label.centre;
            label.inView = cx >= view[0] && cx <= view[2] && cy >= view[1] && cy <= view[3];
            if (label.inView) {
                cx = within(cx, view[0] + half[0], view[2] - half[0]);
                cy = within(cy, view[1] + half[1], view[3] - half[1]);
            }
            label.box = [cx - half[0], cy - half[1], cx + half[0], cy + half[1]];
            const lines = label.text.children;
            const top = cy - (lines.length - 1) * LABEL_LINE / 2 * factor;
            for (let index = 0; index < lines.length; index += 1) {
                lines[index].setAttribute('x', cx.toFixed(2));
                lines[index].setAttribute('y', (top + index * LABEL_LINE * factor).toFixed(2));
            }
        }
    }

    /** The part of the map in the frame, as a box in map units. */
    #inView() {
        const { k, x, y } = this.#view;
        return [-x / k, -y / k, (WIDTH - x) / k, (this.#height - y) / k];
    }

    /** Where the zoom buttons lie over the map, in map units; null where they are beside it. */
    #underControls() {
        const canvas = this.#canvas.getBoundingClientRect();
        const box = this.#controls?.getBoundingClientRect();
        if (!box?.width || !canvas.width || box.top >= canvas.bottom) return null;
        const { k, x, y } = this.#view;
        const unit = WIDTH / canvas.width;
        const mapX = px => ((px - canvas.left) * unit - x) / k;
        const mapY = px => ((px - canvas.top) * unit - y) / k;
        return [mapX(box.left), mapY(box.top), mapX(box.right), mapY(box.bottom)];
    }

    /** A text element per theme, at the core of its points; placed by `#placeLabels`. */
    #buildLabels(height) {
        const points = new Map();
        for (const circle of this.#circles) {
            const theme = this.#themeOf.get(circle);
            if (!points.has(theme)) points.set(theme, []);
            points.get(theme).push([Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy'))]);
        }
        const median = values => {
            const sorted = [...values].sort((a, b) => a - b);
            const middle = sorted.length >> 1;
            return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
        };
        const reach = LABEL_REACH * LABEL_REACH;
        const near = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= reach;

        const cores = [...points.entries()].map(([theme, pts]) => {
            let core = [];
            for (const point of pts) {
                const neighbours = pts.filter(other => near(point, other));
                if (neighbours.length > core.length) core = neighbours;
            }
            const lines = shorten(this.themeLabel(theme));
            return {
                theme, lines, size: pts.length,
                x: median(core.map(p => p[0])), y: median(core.map(p => p[1])),
                width: Math.max(...lines.map(line => line.length)) * LABEL_CHAR_WIDTH + 6,
                tall: lines.length * LABEL_LINE + 4
            };
        }).sort((a, b) => b.size - a.size || a.theme.localeCompare(b.theme));

        // Each name's place is chosen once, against the whole register, so
        // that a filter only hides names and never moves one. The core first,
        // then a little above, below, left or right of it, before giving up;
        // a name that found no room keeps its core, where a filter that hides
        // its neighbours may later leave it space.
        const kept = [];
        this.#labels = cores.map(({ theme, lines, size, x: cx, y: cy, width, tall }) => {
            const boxAt = ([dx, dy]) => {
                // Kept inside the picture, where a core near the edge would push it out.
                const x = Math.min(WIDTH - width / 2 - 2, Math.max(width / 2 + 2, cx + dx));
                const y = Math.min(height - tall / 2 - 2, Math.max(tall / 2 + 2, cy + dy));
                return [x - width / 2, y - tall / 2, x + width / 2, y + tall / 2];
            };
            const offsets = [[0, 0], [0, -tall * 0.6], [0, tall * 0.6], [-width * 0.35, 0], [width * 0.35, 0]];
            const room = offsets.map(boxAt).find(candidate => kept.every(other => apart(candidate, other)));
            if (room) kept.push(room);
            const box = room ?? boxAt([0, 0]);
            const x = (box[0] + box[2]) / 2;
            const top = (box[1] + box[3]) / 2 - (lines.length - 1) * LABEL_LINE / 2;
            const text = svg('text', { class: 'map__label' }, lines.map((line, index) => svg('tspan', {
                x: x.toFixed(1), y: (top + index * LABEL_LINE).toFixed(1), dy: '0.35em', text: line
            })));
            return { theme, text, size, box, home: box, centre: [x, (box[1] + box[3]) / 2] };
        });
        return svg('g', { class: 'map__labels', 'aria-hidden': 'true' }, this.#labels.map(label => label.text));
    }

    /**
     * Greedy: themes with the most lit points first, each kept only if it
     * overlaps no name already kept and not the zoom buttons. A theme the
     * filter leaves no point of is not named at all.
     */
    #placeLabels() {
        const count = new Map();
        for (const circle of this.#circles) {
            if (this.#lit && !this.#lit.has(Number(circle.dataset.index))) continue;
            const theme = this.#themeOf.get(circle);
            count.set(theme, (count.get(theme) ?? 0) + 1);
        }
        const order = [...this.#labels].sort((a, b) => (count.get(b.theme) ?? 0) - (count.get(a.theme) ?? 0)
            || b.size - a.size || a.theme.localeCompare(b.theme));
        const kept = [this.#underControls()].filter(Boolean);
        for (const label of order) {
            const { box } = label;
            const show = label.inView && (count.get(label.theme) ?? 0) > 0 && kept.every(other => apart(box, other));
            label.text.classList.toggle('map__label--shown', show);
            if (show) kept.push(box);
        }
    }

    /** Lights the points that pass the current filters. */
    update(selected) {
        if (!this.#canvas) return;
        const lit = new Set(selected.map(record => record.$index));
        const all = lit.size === this.#records.length;
        let shown = 0;
        for (const circle of this.#circles) {
            const on = all || lit.has(Number(circle.dataset.index));
            circle.classList.toggle('map__point--out', !on);
            if (on) shown += 1;
        }
        this.#canvas.classList.toggle('map--filtered', !all);
        this.#status.textContent = all ? '' : fill(this.strings.mapSelected, { n: shown, total: this.#circles.length });
        this.#lit = all ? null : lit;
        this.#placeLabels();
    }

    /** Lights only the given themes' points; `null` restores the picture. */
    highlight(themeIds) {
        if (!this.#canvas) return;
        const ids = themeIds ? new Set(themeIds) : null;
        this.#canvas.classList.toggle('map--highlighting', Boolean(ids));
        for (const circle of this.#circles) {
            circle.classList.toggle('map__point--hl', Boolean(ids?.has(this.#themeOf.get(circle))));
        }
        for (const label of this.#labels) label.text.classList.toggle('map__label--hl', Boolean(ids?.has(label.theme)));
    }

    #hover(event) {
        const circle = event.target;
        const theme = this.#themeOf.get(circle);
        if (!theme) return;
        const record = this.#records[Number(circle.dataset.index)];
        const title = recordTitle(record);
        this.tooltip.show([
            title.length > 140 ? `${title.slice(0, 139)}…` : title,
            [record.year, this.themeLabel(theme)].filter(Boolean).join(' · '),
            this.strings.filterTheme
        ], event);
    }

    destroy() {
        this.#resize?.disconnect();
        this.#gestures?.destroy();
        this.tooltip.hide();
        this.container.replaceChildren();
    }
}
