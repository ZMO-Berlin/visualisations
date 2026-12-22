/**
 * A ranked horizontal bar chart, drawn in HTML rather than SVG.
 *
 * The labels here are journal names, author names and document types — long,
 * multi-word, and different lengths in English and German. In HTML they wrap,
 * ellipsize and reflow for free; in SVG each one would need measuring and
 * truncating by hand at every breakpoint. Each row is a real `<button>`, so
 * focus rings and `aria-pressed` come from the platform; the ranking as a whole
 * is one tab stop, and the up and down arrows move within it.
 *
 * Bars are scaled against the largest count in the *whole* ranking, not the
 * largest on the current page: rescaling per page would make page 5 look like
 * page 1 and hide exactly the drop-off the ranking is there to show.
 */

import { el, mount } from '../../utils/dom.js';
import { formatNumber } from '../../utils/format.js';
import { Pager } from '../../../../shared/pager.js';
import { roving } from '../../../../shared/roving.js';

export class BarChart {
    #data = [];
    #selected = new Set();

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {object} deps.settings
     * @param {object} deps.strings
     * @param {string} deps.label What is ranked, for the list's accessible name.
     * @param {(key: string) => void} deps.onSelect
     * @param {(key: string) => string} [deps.formatLabel]
     * @param {number} [deps.pageSize]
     */
    constructor(container, { settings, strings, label, onSelect, formatLabel, formatTitle, seriesClass, pageSize = settings.charts.pageSize }) {
        this.container = container;
        this.strings = strings;
        this.label = label;
        this.onSelect = onSelect;
        this.formatLabel = formatLabel ?? (key => key);
        // The hover text; the theme ranking puts each theme's description here.
        this.formatTitle = formatTitle ?? ((key, count) => `${this.formatLabel(key)} — ${formatNumber(count, strings.locale)}`);
        // The class that colours a bar. Only document types (in the timeline's
        // colours) and themes (in their area's) pass this; the rest are one hue.
        this.seriesClass = seriesClass ?? null;

        this.pager = new Pager({
            strings,
            pageSize,
            onChange: () => this.#draw()
        });
    }

    /**
     * @param {{key: string, count: number}[]} data Already ranked.
     * @param {Set<string>} selected
     */
    render(data, selected = new Set()) {
        if (data === this.#data && selected.size === this.#selected.size && [...selected].every(key => this.#selected.has(key))) return;
        // A different ranking is a different list, so paging starts over; the
        // same ranking redrawn (a selection changed elsewhere) keeps its place.
        if (!sameKeys(data, this.#data)) {
            this.pager.reset();
        }

        this.#data = data;
        this.#selected = selected;
        this.#draw();
    }

    /** The last drawing failed, so the same data must be drawn again. */
    invalidate() {
        this.#data = [];
        this.#selected = new Set();
    }

    /** The whole ranking last drawn, every page of it: what its CSV holds. */
    get data() {
        return this.#data;
    }

    #draw() {
        if (!this.#data.length) {
            mount(this.container, el('p', { class: 'empty', text: this.strings.noData }));
            return;
        }

        const max = this.#data[0].count;
        const rows = this.pager.slice(this.#data);
        const bars = el('div', {
            class: 'bars', role: 'toolbar', 'aria-orientation': 'vertical', 'aria-label': this.label
        }, rows.map(row => this.#row(row, max)));
        roving(bars, '.bar', { orientation: 'vertical', first: bar => bar.getAttribute('aria-pressed') === 'true' });

        mount(this.container, el('div', {}, [
            bars,
            this.pager.control(this.#data.length)
        ]));
    }

    #row({ key, count }, max) {
        const isSelected = this.#selected.has(key);
        const share = max ? (count / max) * 100 : 0;

        return el('button', {
            class: `bar${isSelected ? ' bar--selected' : ''}`,
            type: 'button',
            'aria-pressed': String(isSelected),
            dataset: { key },
            title: this.formatTitle(key, count),
            on: { click: () => this.onSelect(key) }
        }, [
            el('span', { class: 'bar__label', text: this.formatLabel(key) }),
            el('span', { class: 'bar__track' }, [
                el('span', {
                    class: `bar__fill${this.seriesClass ? ` ${this.seriesClass(key)}` : ''}`,
                    style: { width: `${share}%` }
                })
            ]),
            el('span', { class: 'bar__count', text: formatNumber(count, this.strings.locale) })
        ]);
    }

    destroy() {
        this.container.replaceChildren();
    }
}

/** True when two rankings list the same keys in the same order. */
function sameKeys(a, b) {
    return a.length === b.length && a.every((row, index) => row.key === b[index].key);
}
