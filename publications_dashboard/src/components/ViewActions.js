/**
 * What can be done with the whole selection: go to its publications, link to
 * it, or take its data away.
 */

import { exportTimeline } from '../../../shared/chart-export.js';
import { copyView } from '../../../shared/download.js';
import { accessOf, UNDETERMINED } from '../store/filters.js';
import { stackedYearSeries, yearExtent } from '../utils/aggregate.js';
import { el } from '../utils/dom.js';

export class ViewActions {
    /** Usable once the data is in. */
    #exports;

    /**
     * @param {object} deps
     * @param {import('./ChartExport.js').ChartExport} deps.chartExport
     * @param {{theme: Function, place: Function, heading: Function}} deps.labels
     */
    constructor({ store, strings, extra, locale, chartExport, labels }) {
        Object.assign(this, { store, strings, extra, locale, chartExport, labels });
        const status = el('span', { role: 'status' });
        const button = (text, run) => el('button', {
            type: 'button', text, disabled: true,
            on: {
                click: () => {
                    status.textContent = '';
                    try { run(); }
                    catch (error) { console.error(error); status.textContent = extra.exportError; }
                }
            }
        });
        this.#exports = [
            button(extra.csv, () => chartExport.saveRows(this.#rows(), 'zmo-publications.csv')),
            button(extra.svg, () => this.#saveTimeline())
        ];
        this.element = el('div', { class: 'explore-actions' }, [
            el('a', { href: '#publication-results', text: extra.viewRecords }),
            el('button', { type: 'button', text: extra.copyLink, on: { click: event => copyView(event.currentTarget, extra) } }),
            ...this.#exports,
            status
        ]);
    }

    render(ready) {
        for (const button of this.#exports) button.disabled = !ready;
    }

    #rows() {
        const { theme, place, heading } = this.labels;
        return [
            ['title', 'authors', 'year', 'type', 'journal', 'publisher', 'doi', 'url', 'language_detected', 'theme_ai_label',
                'places_named', 'gnd_subjects', 'open_access_openalex', 'openalex'],
            ...this.store.select().map(record => [
                record.title, record.authors?.join('; '), record.year, record.type, record.journal, record.publisher, record.doi, record.url,
                record.lang ?? UNDETERMINED, record.theme ? theme(record.theme) : '', (record.places ?? []).map(place).join('; '),
                (record.gnd ?? []).map(heading).join('; '), accessOf(record), record.openalex
            ])
        ];
    }

    #saveTimeline() {
        const { meta } = this.store.getState();
        const records = this.store.select();
        const span = yearExtent(records);
        exportTimeline(span ? stackedYearSeries(records, span, () => '*', ['*']) : [], {
            title: this.strings.overTime, source: meta.source, datasetId: meta.datasetId,
            scope: this.chartExport.scope(), locale: this.locale
        });
    }
}
