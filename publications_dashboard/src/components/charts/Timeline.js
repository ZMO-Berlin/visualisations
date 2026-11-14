/**
 * Publications per year, each column stacked by document type.
 *
 * Every year between the first and the last gets a column, including the empty
 * ones. Dropping years with no publications would close the gaps and quietly
 * turn a chart about output over time into a chart about the years ZMO happened
 * to publish in — the flat stretches are part of the shape.
 *
 * The column is the click target and the segments inside it are not: a year is
 * one keyboard stop, not ten. Selecting a document type is what the legend
 * below the chart is for.
 */

import { el, mount } from '../../utils/dom.js';

/** Gap between stacked segments, so two adjacent fills never read as one. */
const SEGMENT_GAP = '2px';

/**
 * Value ticks from zero to the first round number at or above `max`.
 *
 * The step is the smallest of 1, 2 or 5 × 10ⁿ that reaches `max` in at most
 * four intervals, so the scale has two to five labels, all whole numbers: a
 * count of publications has no 2.5. A maximum of 1 gets just 0 and 1 rather
 * than invented fractional steps between them.
 *
 * @param {number} max
 * @returns {number[]}
 */
export function niceTicks(max) {
    for (let magnitude = 1; ; magnitude *= 10) {
        for (const factor of [1, 2, 5]) {
            const step = factor * magnitude;
            const intervals = Math.max(1, Math.ceil(max / step));
            if (intervals <= 4) {
                return Array.from({ length: intervals + 1 }, (_, i) => i * step);
            }
        }
    }
}

export class Timeline {
    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {object} deps.strings
     * @param {import('../Tooltip.js').Tooltip} deps.tooltip
     * @param {(key: string) => string} deps.formatSeries
     * @param {(key: string) => number} deps.seriesIndex Palette slot, 1-based.
     * @param {(year: number) => void} deps.onSelectYear
     * @param {(key: string) => void} deps.onSelectSeries
     */
    constructor(container, {
        strings, tooltip, formatSeries, seriesIndex, onSelectYear, onSelectSeries
    }) {
        this.container = container;
        this.strings = strings;
        this.tooltip = tooltip;
        this.formatSeries = formatSeries;
        this.seriesIndex = seriesIndex;
        this.onSelectYear = onSelectYear;
        this.onSelectSeries = onSelectSeries;
    }

    /**
     * The series order arrives per render rather than at construction: it is
     * derived from the dataset, which is still loading when the components are
     * built.
     *
     * @param {object} view
     * @param {{year: number, total: number, segments: object[]}[]} view.series
     * @param {string[]} view.order Series keys, bottom of the stack first.
     * @param {[number, number]|null} view.selectedYears Inclusive range.
     * @param {Set<string>} view.selectedSeries
     */
    render({ series, order, selectedYears, selectedSeries = new Set() }) {
        this.order = order;

        if (!series.length) {
            mount(this.container, el('p', { class: 'empty', text: this.strings.noData }));
            return;
        }

        // Columns are scaled to the top tick, not to the busiest year: the
        // gridlines and the bars then share one scale exactly, and the top
        // line is a number a reader (or a saved picture) can read off.
        const ticks = niceTicks(Math.max(...series.map(entry => entry.total), 1));
        const top = ticks[ticks.length - 1];
        const inRange = year =>
            Boolean(selectedYears) && year >= selectedYears[0] && year <= selectedYears[1];
        const at = value => `${(value / top) * 100}%`;

        mount(this.container, el('div', { class: 'timeline', tabindex: '0', role: 'region', 'aria-label': this.strings.overTime }, [
            // The scale sits in its own gutter column so the plot column keeps
            // the full width the year ticks are positioned over. Each column
            // already states its count to a screen reader, so the scale is
            // for the eye only.
            el('div', { class: 'timeline__plot' }, [
                el('div', { class: 'timeline__scale', 'aria-hidden': 'true', style: { '--digits': String(String(top).length) } }, ticks.map(tick =>
                    el('span', { class: 'timeline__value', text: String(tick), style: { bottom: at(tick) } }))),
                el('div', { class: 'timeline__columns' }, [
                    // Zero is the baseline the columns stand on; it needs no line.
                    ...ticks.slice(1).map(tick =>
                        el('span', { class: 'timeline__gridline', 'aria-hidden': 'true', style: { bottom: at(tick) } })),
                    ...series.map(entry => this.#column(entry, top, inRange(entry.year)))
                ]),
                el('div', { class: 'timeline__axis' }, this.#ticks(series))
            ]),
            this.#legend(selectedSeries)
        ]));
    }

    #column(entry, top, selected) {
        const { year, total, segments } = entry;

        // Segments are appended in series order; the stack is laid out
        // `column-reverse`, so the first — the largest series overall — sits at
        // the bottom against the baseline and the last is the one that gets the
        // rounded top.
        const fills = segments.map(segment => el('span', {
            class: `column__fill series-${this.seriesIndex(segment.key)}`,
            style: { height: `${(segment.count / total) * 100}%` },
            on: {
                pointerenter: event => this.tooltip.show([
                    String(year),
                    `${this.formatSeries(segment.key)}: ${segment.count}`,
                    `${this.strings.publications}: ${total}`
                ], event),
                pointermove: event => this.tooltip.move(event),
                pointerleave: () => this.tooltip.hide()
            }
        }));

        const label = `${year}: ${total} ${this.strings.publications}. ${segments.map(segment => `${this.formatSeries(segment.key)}: ${segment.count}`).join('; ')}`;

        return el('button', {
            class: `column${selected ? ' column--selected' : ''}`,
            type: 'button',
            'aria-label': label,
            dataset: { key: String(year) },
            'aria-pressed': String(selected),
            on: {
                click: () => this.onSelectYear(year),
                // Focus has no pointer position, so the tooltip is anchored to
                // the column itself when the reader arrives by keyboard.
                focus: event => {
                    const box = event.target.getBoundingClientRect();
                    this.tooltip.show([String(year), `${total} ${this.strings.publications}`],
                        { clientX: box.left, clientY: box.top });
                },
                blur: () => this.tooltip.hide(),
                pointerleave: () => this.tooltip.hide()
            }
        }, [
            el('span', {
                class: 'column__stack',
                // An empty year still needs a visible baseline, or its column
                // becomes an invisible click target.
                style: { height: `${Math.max((total / top) * 100, 0.5)}%`, gap: SEGMENT_GAP }
            }, fills)
        ]);
    }

    /**
     * Decade labels, plus the first and last year.
     *
     * Ticks are positioned by percentage rather than laid out in a flex row, so
     * a label always sits over its own column no matter how many years the
     * span covers.
     */
    #ticks(series) {
        const span = series.length;
        const step = span > 40 ? 10 : span > 15 ? 5 : 1;

        return series
            .map((entry, index) => ({ ...entry, index }))
            .filter(({ year, index }) => index === 0 || index === span - 1 || (year % step === 0 && index >= 2 && index <= span - 3))
            .map(({ year, index }) => el('span', {
                class: 'timeline__tick',
                text: String(year),
                style: { left: `${((index + 0.5) / span) * 100}%` }
            }));
    }

    /**
     * The legend, which is also the document-type filter.
     *
     * Three of the eight fills sit below 3:1 against a white panel, so the
     * written label beside each swatch is not decoration — it is what keeps the
     * series identifiable without relying on the colour.
     */
    #legend(selected) {
        return el('div', { class: 'legend' }, this.order.map(key => {
            const isSelected = selected.has(key);

            return el('button', {
                class: `legend__item${isSelected ? ' legend__item--selected' : ''}`,
                type: 'button',
                'aria-pressed': String(isSelected),
                // The visible label already names the series; stating it again
                // as the accessible name keeps the swatch — a span with no text
                // — from being part of what a screen reader announces.
                'aria-label': this.formatSeries(key),
                on: { click: () => this.onSelectSeries(key) }
            }, [
                el('span', { class: `legend__swatch series-${this.seriesIndex(key)}` }),
                el('span', { class: 'legend__label', text: this.formatSeries(key) })
            ]);
        }));
    }

    destroy() {
        this.container.replaceChildren();
    }
}
