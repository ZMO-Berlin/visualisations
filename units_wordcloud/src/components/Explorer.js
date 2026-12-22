import { validateVocabulary } from '../../../shared/data-contracts.js';
import { showFreshness } from '../../../shared/freshness.js';
import { el, mount } from '../../../shared/dom.js';
import { Pager } from '../../../shared/pager.js';
import { csv, download, copyView } from '../../../shared/download.js';
import { exploreStrings } from '../../../shared/explore-strings.js';

const VIEWS = ['cloud', 'list', 'compare', 'context'];
const SORTS = ['frequent', 'distinctive'];
/** The fewest occurrences at which a difference between units is ranked. */
const DISTINCTIVE_MINIMUM = 5;
/** Longest search or term taken over from an address. */
const MAX_QUERY = 100;

const sum = counts => counts.reduce((total, count) => total + count, 0);

/**
 * The four views of the corpus, and the two that are tables rather than a
 * cloud: the units compared term by term, and the passages a term occurs in.
 *
 * The view is written to `<body data-view>`, which is what the stylesheet
 * shows and hides the cloud, the list and the toolbar by.
 */
export class Explorer {
    /** @param {{store: object, locale: string, onChange: () => void}} deps */
    constructor({ store, locale, onChange }) {
        Object.assign(this, { store, locale, onChange });
        this.strings = exploreStrings(locale);
        this.view = 'cloud';
        this.term = '';
        this.query = '';
        this.sort = SORTS[0];
        this.pager = new Pager({ strings: this.strings, pageSize: 25, onChange: () => this.draw() });

        const stage = document.querySelector('.content-container');
        stage.before(this.#viewSwitch());
        stage.after(this.#panel(), this.#methodology());

        this.unsubscribe = store.subscribe((state, old) => {
            if (state.selectedUnit !== old.selectedUnit && this.view === 'context') this.#restart();
        });
    }

    #viewSwitch() {
        const { strings } = this;
        this.buttons = new Map(VIEWS.map(view =>
            [view, el('button', { type: 'button', text: strings[view], on: { click: () => this.setView(view) } })]));
        return el('div', { class: 'explore-actions', role: 'group', 'aria-label': strings.view }, [
            ...this.buttons.values(),
            el('button', { type: 'button', text: strings.copyLink, on: { click: event => copyView(event.currentTarget, strings) } })
        ]);
    }

    #panel() {
        const { strings } = this;
        this.search = el('input', {
            type: 'search', 'aria-label': strings.termSearch, placeholder: strings.termSearch,
            on: { input: () => this.#choose({ query: this.search.value }) }
        });
        this.sorter = el('select', { on: { change: () => this.#choose({ sort: this.sorter.value }) } },
            SORTS.map(key => el('option', { value: key, text: strings[key] })));
        this.controls = el('div', { class: 'explore-actions' }, [
            this.search, el('label', {}, [strings.sort, this.sorter]),
            el('button', { type: 'button', text: strings.csv, on: { click: () => this.export() } })
        ]);
        this.body = el('div');
        this.section = el('section', { class: 'vocabulary-panel', hidden: true, tabindex: '-1', 'aria-label': strings.context },
            [this.controls, this.body]);
        return this.section;
    }

    #methodology() {
        const details = el('details', { class: 'methodology' }, [
            el('summary', { text: this.strings.methodology }), el('p', { text: this.strings.cloudMethod })
        ]);
        showFreshness('word', details, this.locale, this.strings.refresh);
        return details;
    }

    /** Takes over what an address says; `setView` then draws it. */
    restore({ term, query, sort }) {
        this.term = (term ?? '').slice(0, MAX_QUERY);
        this.query = this.search.value = (query ?? '').slice(0, MAX_QUERY);
        this.sort = this.sorter.value = SORTS.includes(sort) ? sort : SORTS[0];
    }

    #choose(change) {
        Object.assign(this, change);
        this.#restart();
        this.onChange();
    }

    #restart() {
        this.pager.reset();
        this.draw();
    }

    /** The vocabulary, loaded once and only when a view first needs it. */
    async load() {
        this.loading ??= fetch(new URL('../../data/vocabulary.json', import.meta.url))
            .then(response => {
                if (!response.ok) throw new Error(String(response.status));
                return response.json();
            })
            .then(data => { this.data = validateVocabulary(data); })
            // A failure is not remembered, so that trying again tries again.
            .catch(error => { this.loading = null; throw error; });
        return this.loading;
    }

    setView(view, notify = true) {
        this.view = VIEWS.includes(view) ? view : VIEWS[0];
        document.body.dataset.view = this.view;
        for (const [key, button] of this.buttons) button.setAttribute('aria-pressed', String(key === this.view));
        this.section.hidden = !['compare', 'context'].includes(this.view);
        this.section.setAttribute('aria-label', this.strings[this.view]);
        this.controls.hidden = this.view !== 'compare';
        if (!this.section.hidden) this.#restart();
        if (notify) this.onChange();
    }

    selectTerm(term) {
        this.term = term;
        this.setView('context');
        this.section.scrollIntoView({ block: 'start' });
        this.section.focus({ preventScroll: true });
    }

    /** Occurrences per 1,000 tokens, one figure per unit. */
    #rates(row) {
        return row.counts.map((count, index) => 1000 * count / this.data.units[index].tokens);
    }

    rows() {
        const query = this.query.toLowerCase().trim();
        const rows = this.data.terms.filter(row => row.term.includes(query));
        const byName = (a, b) => a.term.localeCompare(b.term);
        if (this.sort === 'frequent') {
            return rows.sort((a, b) => sum(b.counts) - sum(a.counts) || byName(a, b));
        }
        const spread = new Map(rows.map(row => {
            const rates = this.#rates(row);
            return [row, Math.max(...rates) - Math.min(...rates)];
        }));
        return rows.filter(row => sum(row.counts) >= DISTINCTIVE_MINIMUM)
            .sort((a, b) => spread.get(b) - spread.get(a) || byName(a, b));
    }

    async draw() {
        try {
            await this.load();
        } catch {
            if (this.destroyed) return;
            mount(this.body, el('div', { role: 'status' }, [
                this.strings.loadError, ' ',
                el('button', { type: 'button', text: this.strings.retry, on: { click: () => this.draw() } })
            ]));
            return;
        }
        if (this.destroyed) return;
        if (this.view === 'context') mount(this.body, this.#passages());
        else if (this.view === 'compare') mount(this.body, this.#comparison());
    }

    #passages() {
        const { strings, term } = this;
        const unit = this.store.getState().selectedUnit;
        const passages = this.data.passages.filter(passage =>
            passage.terms.includes(term) && (unit === 'combined' || unit === passage.unit));
        return el('div', {}, [
            el('h2', { text: term || strings.context }),
            el('p', { class: 'explore-hint', text: strings.contextHint }),
            !passages.length && el('p', { text: term ? strings.noResults : strings.chooseTerm }),
            ...this.pager.slice(passages).map(passage => el('article', { class: 'source-passage' }, [
                el('a', { href: passage.url, target: '_blank', rel: 'noopener noreferrer', text: passage.title }),
                el('blockquote', { lang: 'en', text: passage.text })
            ])),
            this.pager.control(passages.length)
        ]);
    }

    #comparison() {
        const { strings, data } = this;
        const rows = this.rows();
        const number = new Intl.NumberFormat(this.locale, { maximumFractionDigits: 1 });
        const line = row => {
            const rates = this.#rates(row);
            const highest = Math.max(...rates, 1);
            return el('tr', {}, [
                el('th', { scope: 'row' }, [el('button', {
                    type: 'button', text: row.term, dataset: { key: row.term }, on: { click: () => this.selectTerm(row.term) }
                })]),
                ...rates.map((rate, index) => el('td', {
                    class: 'number matrix-cell', style: { '--share': `${rate / highest * 100}%` },
                    text: `${number.format(rate)} (${number.format(row.counts[index])})`
                }))
            ]);
        };
        return el('div', {}, [
            el('h2', { text: strings.compare }),
            el('p', { class: 'explore-hint', text: strings.comparisonHint }),
            this.sort === 'distinctive' && el('p', { class: 'explore-hint', text: strings.distinctiveHint }),
            el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': strings.compare }, [
                el('table', { class: 'explore-table' }, [
                    el('caption', { text: `${strings.dataset} ${data.datasetId}` }),
                    el('thead', {}, [el('tr', {}, [
                        el('th', { scope: 'col', text: strings.term }),
                        ...data.units.map(unit => el('th', { scope: 'col', class: 'number', text: unit.label }))
                    ])]),
                    el('tbody', {}, this.pager.slice(rows).map(line))
                ])
            ]),
            !rows.length && el('p', { text: strings.noResults }),
            this.pager.control(rows.length),
            ...data.units.map(unit => el('p', { class: 'explore-hint', text: `${unit.label}: ${[
                `${number.format(unit.tokens)} ${strings.corpus}`,
                `${number.format(unit.projects)} ${strings.projects}`,
                unit.omitted && `${number.format(unit.omitted)} ${strings.omitted}`
            ].filter(Boolean).join(' · ')}` }))
        ]);
    }

    /** The table as shown, every page of it, with the raw counts beside the rates. */
    export() {
        if (!this.data) return;
        const { units, datasetId } = this.data;
        const head = [this.strings.term, ...units.flatMap(({ label }) => [`${label} count`, `${label} /1000`]), 'dataset'];
        const body = this.rows().map(row => {
            const rates = this.#rates(row);
            return [row.term, ...row.counts.flatMap((count, index) => [count, rates[index]]), datasetId];
        });
        download(csv([head, ...body]), 'zmo-vocabulary.csv');
    }

    destroy() {
        this.destroyed = true;
        this.unsubscribe();
    }
}
