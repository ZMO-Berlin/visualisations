/**
 * Taking a chart away: as a picture, on the clipboard, or as its numbers.
 *
 * The picture is of the live chart, so the filters, the selection and the
 * styling are the reader's. It is headed by the chart's title and the scope in
 * words, and footed by the source and the dataset, so it can be traced once it
 * has left the page. The CSV carries the same scope and dataset on every row.
 */

import { csv, download } from '../../../shared/download.js';
import { canCopyImage, copyPng, fileName, savePng } from '../../../shared/snapshot.js';
import { saveMenu } from '../utils/dom.js';
import { formatNumber } from '../utils/format.js';
import { fill } from '../utils/translations.js';

export class ChartExport {
    /**
     * @param {object} deps
     * @param {object} deps.strings The dashboard's strings.
     * @param {object} deps.extra The shared "explore" strings.
     * @param {(filters: object) => {label: string}[]} deps.describe The active
     *   filters in the words of their chips.
     */
    constructor({ store, strings, extra, locale, describe }) {
        Object.assign(this, { store, strings, extra, locale, describe });
    }

    /** The active filters in words, and the size of the selection. */
    scope() {
        const { publications, filters } = this.store.getState();
        const number = value => formatNumber(value, this.locale);
        const total = number(publications.length);
        const active = this.describe(filters).map(({ label }) => label);
        return active.length
            ? `${this.extra.filters}: ${active.join(' · ')} — ${fill(this.extra.ofRegister, { n: number(this.store.select().length), total })}`
            : fill(this.extra.wholeRegister, { total });
    }

    /** Saves rows as CSV, each ending with the dataset and the scope. */
    saveRows([head, ...body], name) {
        const { datasetId } = this.store.getState().meta;
        const scope = this.scope();
        download(csv([[...head, 'dataset', 'scope'], ...body.map(row => [...row, datasetId, scope])]), name);
    }

    /**
     * The save menu of one chart.
     *
     * @param {string} title
     * @param {() => Element} node What is pictured.
     * @param {(() => string)|null} [note] A caveat the picture must not travel without.
     * @param {(() => Array<Array>)|null} [rows] The chart's numbers, the header
     *   first: the whole ranking it was drawn from, not the page on screen.
     */
    menu = (title, node, note, rows) => {
        const picture = () => {
            const { meta } = this.store.getState();
            return {
                title,
                scope: this.scope() + (note ? `\n${note()}` : ''),
                footer: `${this.strings.source}: ${(meta.source ?? '').replace(/^https?:\/\/(www\.)?/, '')} · ${this.extra.dataset} ${meta.datasetId}`
            };
        };
        return saveMenu({ save: `${this.extra.saveAs}: ${title}`, failed: this.extra.exportError }, [
            { label: this.extra.pngImage, run: () => savePng(node(), picture()) },
            canCopyImage() && { label: this.extra.copyImage, done: this.extra.imageCopied, run: () => copyPng(node(), picture()) },
            rows && { label: this.extra.csvData, run: () => this.saveRows(rows(), fileName(title, 'zmo', 'csv')) }
        ]);
    };
}

/**
 * The rows of a ranking. `chart` is a getter because the charts are built
 * after their panels; `format` is the chart's own label formatter, and where
 * there is one the raw key follows as `id`.
 */
export const rankingRows = (column, chart, format) => () => [
    [typeof column === 'function' ? column() : column, 'publications', ...(format ? ['id'] : [])],
    ...chart().data.map(({ key, count }) => [format ? format(key) : key, count, ...(format ? [key] : [])])
];

/** The rows of the stacked timeline, one per year and one column per type. */
export const timelineRows = (series, types) => [
    ['year', ...types.order.map(types.label), 'total'],
    ...series.map(entry => {
        const counts = new Map(entry.segments.map(segment => [segment.key, segment.count]));
        return [entry.year, ...types.order.map(key => counts.get(key) ?? 0), entry.total];
    })
];
