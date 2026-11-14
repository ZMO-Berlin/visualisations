/**
 * Parts of one whole: a single 100% bar, with a legend row per part.
 *
 * Written for open access, where three ranked bars made "unknown" — the
 * publications OpenAlex has no record of — the longest bar and so the
 * headline, when it is the absence of an answer. One bar of shares reads as
 * "how the selection divides", and the unknown part is drawn as a recessive
 * well rather than a coloured fill, so the eye goes to what is known.
 *
 * The legend rows are the controls: real buttons with `aria-pressed`, each
 * giving the label, the count and the share, so nothing rests on colour or on
 * reading a width. The segments repeat the click for a pointer but are not
 * separate tab stops. Same `render(data, selected)` / `destroy()` shape as
 * BarChart, so the panel swaps one for the other.
 */

import { el, mount } from '../../utils/dom.js';
import { formatNumber } from '../../utils/format.js';

export class ShareBar {
    #data = [];
    #selected = new Set();

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {object} deps.strings
     * @param {string} deps.locale
     * @param {(key: string) => void} deps.onSelect
     * @param {(key: string) => string} [deps.formatLabel]
     * @param {Set<string>} [deps.recessive] Keys drawn as a neutral well: "no answer" parts.
     */
    constructor(container, { strings, locale, onSelect, formatLabel, recessive = new Set() }) {
        this.container = container;
        this.strings = strings;
        this.locale = locale;
        this.onSelect = onSelect;
        this.formatLabel = formatLabel ?? (key => key);
        this.recessive = recessive;
    }

    /** The parts last drawn, in order: what the CSV holds. */
    get data() {
        return this.#data;
    }

    /** A part's share of the whole, 0–1. */
    share(count) {
        const total = this.#data.reduce((sum, part) => sum + part.count, 0);
        return total ? count / total : 0;
    }

    /**
     * @param {{key: string, count: number}[]} data In display order, not ranked.
     * @param {Set<string>} selected
     */
    render(data, selected = new Set()) {
        if (data === this.#data && selected.size === this.#selected.size && [...selected].every(key => this.#selected.has(key))) return;
        this.#data = data;
        this.#selected = selected;

        if (!data.length) {
            mount(this.container, el('p', { class: 'empty', text: this.strings.noData }));
            return;
        }

        const parts = data.map((part, index) => ({
            ...part,
            index: index + 1,
            share: this.share(part.count),
            label: this.formatLabel(part.key),
            selected: selected.has(part.key)
        }));
        const kind = part => `share--${this.recessive.has(part.key) ? 'recessive' : `part-${part.index}`}`
            + (part.selected ? ' share--selected' : '');

        mount(this.container, el('div', { class: `share${selected.size ? ' share--filtered' : ''}` }, [
            // The legend below states every number, so the bar is a picture of
            // them and stays out of the accessibility tree.
            el('div', { class: 'share__bar', 'aria-hidden': 'true' }, parts.filter(part => part.count).map(part => el('span', {
                class: `share__segment ${kind(part)}`,
                title: `${part.label} — ${formatNumber(part.count, this.locale)} (${this.#percent(part.share)})`,
                style: { width: `${part.share * 100}%` },
                on: { click: () => this.onSelect(part.key) }
            }))),
            el('div', { class: 'share__legend' }, parts.map(part => el('button', {
                type: 'button',
                class: `share__item ${kind(part)}`,
                'aria-pressed': String(part.selected),
                dataset: { key: part.key },
                on: { click: () => this.onSelect(part.key) }
            }, [
                el('span', { class: 'share__swatch', 'aria-hidden': 'true' }),
                el('span', { class: 'share__label', text: part.label }),
                el('span', { class: 'share__count', text: formatNumber(part.count, this.locale) }),
                el('span', { class: 'share__percent', text: this.#percent(part.share) })
            ])))
        ]));
    }

    /** Whole percentages, except a sliver, which would otherwise read "0 %". */
    #percent(share) {
        return new Intl.NumberFormat(this.locale, {
            style: 'percent', maximumFractionDigits: share > 0 && share < 0.01 ? 1 : 0
        }).format(share);
    }

    destroy() {
        this.container.replaceChildren();
    }
}
