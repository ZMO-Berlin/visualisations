import { validateFamilies } from '../../../shared/data-contracts.js';
import { fill } from '../utils/translations.js';
import { el, mount } from '../utils/dom.js';
import { countValues, rank, yearExtent } from '../utils/aggregate.js';
import { Pager } from '../../../shared/pager.js';

/**
 * Expanded views are rendered on demand; every pattern links to source records.
 *
 * `sections` adds views defined elsewhere — the enrichment layers' — as
 * `{ key, title, available(), render(body, context), reset?(), destroy?() }`.
 * They open, close and redraw exactly like the built-in ones, and stay hidden
 * while the data they need is absent.
 */
export class Analysis {
    constructor(container, { store, strings, typeLabel, exporter, sections = [] }) {
        Object.assign(this, { container, store, s: strings, typeLabel, exporter });
        this.extras = new Map(sections.map(section => [section.key, section]));
        this.mode = 'count';
        this.sections = new Map();
        this.pairPager = new Pager({ strings, pageSize: 15, onChange: () => this.collaborators() });
        this.familyPager = new Pager({ strings, pageSize: 15, onChange: () => this.families() });
        for (const [key, title] of [['trends', strings.trends], ['authors', strings.authorsOverTime], ['collaborators', strings.collaborators], ['families', strings.families]]) {
            const body = el('div');
            const details = el('details', { class: 'analysis-section', on: { toggle: () => { if (details.open) this[key](); } } }, [el('summary', { text: title }), body]);
            this.sections.set(key, { details, body }); container.append(details);
        }
        for (const section of sections) {
            const body = el('div');
            const details = el('details', { class: 'analysis-section', hidden: true, on: { toggle: () => { if (details.open) this.#draw(section.key); } } }, [el('summary', { text: section.title }), body]);
            this.sections.set(section.key, { details, body }); container.append(details);
        }
    }
    #draw(key) {
        const extra = this.extras.get(key);
        if (!extra) return this[key]();
        if (!this.records) return;
        extra.render(this.sections.get(key).body, { records: this.records, all: this.all, filters: this.filters });
    }
    render(records, all, filters) {
        this.records = records; this.all = all; this.filters = filters;
        this.pairPager.reset(); this.familyPager.reset();
        for (const extra of this.extras.values()) {
            extra.reset?.();
            this.sections.get(extra.key).details.hidden = !extra.available();
        }
        for (const [key, { details }] of this.sections) if (details.open && !details.hidden) this.#draw(key);
    }
    sourceList(records) {
        return el('ul', {}, records.map(record => el('li', {}, [el('a', { href: record.url, target: '_blank', rel: 'noopener noreferrer', text: `${record.year ? `${record.year} · ` : ''}${record.title || record.slug}` })])));
    }
    trends() {
        if (!this.records) return;
        // A range of several years narrows the x axis to it, as the timeline's
        // does; otherwise the whole register's span, so the empty years at
        // either end stay part of the shape.
        const range = this.filters.years;
        const extent = range && range[0] < range[1] ? range : yearExtent(this.all);
        if (!extent) return;
        const years = Array.from({ length: extent[1] - extent[0] + 1 }, (_, i) => extent[0] + i);
        const types = rank(countValues(this.records, r => r.type ?? '')).map(row => row.key);
        if (this.records.some(r => !r.type)) types.push('');
        const totals = countValues(this.records, r => String(r.year ?? ''));
        const counts = new Map(types.map(type => [type, countValues(this.records.filter(r => (r.type ?? '') === type), r => String(r.year ?? ''))]));
        const peak = this.mode === 'percentage' ? 100 : Math.max(1, ...[...counts.values()].flatMap(map => years.map(year => map.get(String(year)) ?? 0)));
        const value = (type, year) => {
            const n = counts.get(type).get(String(year)) ?? 0;
            return this.mode === 'percentage' ? n / (totals.get(String(year)) || 1) * 100 : n;
        };
        // The page's own language decides "100%" or "100 %".
        const percent = new Intl.NumberFormat(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 });
        const scaleLabel = n => this.mode === 'percentage' ? percent.format(n / 100) : String(n);
        mount(this.sections.get('trends').body, el('div', {}, [
            el('div', { class: 'explore-actions', role: 'group', 'aria-label': this.s.view, dataset: { noExport: '' } }, [
                ...['count', 'percentage'].map(mode => el('button', { type: 'button', text: this.s[mode], 'aria-pressed': String(mode === this.mode), on: { click: () => { this.mode = mode; this.trends(); } } })),
                this.exporter?.(`${this.s.trends} (${this.s[this.mode]})`, () => this.sections.get('trends').body)
            ]),
            el('p', { class: 'explore-hint', text: `${this.s.selected}: ${this.records.length} ${this.s.records}. ${this.mode === 'percentage' ? this.s.percentageHint : `${this.s.scaleMaximum}: ${peak}.`} ${this.s.datedOnly}` }),
            // Every mini chart shares one vertical scale, so each carries the
            // same two labels — the shared maximum at the top line and 0 at the
            // baseline — and a saved picture can be read without the hint.
            el('div', { class: 'trend-grid' }, types.map(type => el('div', {}, [el('h3', { text: this.typeLabel(type) }),
                el('div', { class: 'mini-plot', 'aria-hidden': 'true' }, [
                    el('div', { class: 'mini-scale' }, [
                        el('span', { class: 'mini-scale__top', text: scaleLabel(peak) }),
                        el('span', { class: 'mini-scale__zero', text: scaleLabel(0) })
                    ]),
                    el('div', { class: 'mini-chart' }, years.map(year => el('span', { style: { height: `${value(type, year) / peak * 100}%` } }))),
                    el('div', { class: 'mini-axis' }, [
                        el('span', { text: extent[0] }), el('span', { text: extent[1] })
                    ])
                ])]))),
            el('details', {}, [el('summary', { text: this.s.list }), this.table([this.s.year, ...types.map(this.typeLabel)], years.map(year => [String(year), ...types.map(type => value(type, year).toFixed(this.mode === 'percentage' ? 1 : 0) + (this.mode === 'percentage' ? '%' : ''))]))])
        ]));
    }
    table(headings, rows, className = '') {
        return el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': headings[0] }, [el('table', { class: `explore-table ${className}` }, [
            el('thead', {}, [el('tr', {}, headings.map(h => el('th', { scope: 'col', text: h })))]),
            el('tbody', {}, rows.map(row => el('tr', {}, row.map((value, index) => el(index ? 'td' : 'th', index ? {} : { scope: 'row' }, [value])))))
        ])]);
    }
    authors() {
        if (!this.records) return;
        const records = this.store.select('author');
        const names = this.filters.author.size ? [...this.filters.author] : rank(countValues(records, r => r.authors), 6).map(r => r.key);
        const extent = yearExtent(this.all);
        if (!extent) return;
        const years = Array.from({ length: extent[1] - extent[0] + 1 }, (_, i) => extent[0] + i);
        // A heatmap: every cell shaded on one scale, the darkest the busiest
        // author-year of the selection, so rows can be compared at a glance
        // and the count is still there to read and to click.
        const counts = new Map(names.map(name => [name, countValues(records.filter(r => r.authors?.includes(name)), r => String(r.year ?? ''))]));
        const peak = Math.max(1, ...[...counts.values()].flatMap(map => [...map.values()]));
        const open = (name, year) => {
            this.store.focusPublications([name], [year, year]);
            const results = document.getElementById('publication-results');
            results.tabIndex = -1; results.scrollIntoView(); results.focus({ preventScroll: true });
        };
        const table = el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': this.s.authorsOverTime }, [
            el('table', { class: 'explore-table timeline-matrix heatmap' }, [
                el('thead', {}, [el('tr', {}, [el('th', { scope: 'col', text: this.s.authorsOverTime }),
                    ...years.map(year => el('th', { scope: 'col', text: String(year).slice(-2), title: String(year) }))])]),
                el('tbody', {}, names.map(name => el('tr', {}, [
                    el('th', { scope: 'row', text: name }),
                    ...years.map(year => {
                        const count = counts.get(name).get(String(year)) ?? 0;
                        const heat = count / peak;
                        return el('td', { class: `heat-cell${heat > 0.55 ? ' heat-cell--dark' : ''}`, style: { '--heat': heat.toFixed(3) } }, [count
                            ? el('button', { type: 'button', text: String(count), 'aria-label': `${name}, ${year}: ${count}`, on: { click: () => open(name, year) } })
                            : '']);
                    })
                ])))
            ])
        ]);
        mount(this.sections.get('authors').body, el('div', {}, [
            this.exporter && el('div', { class: 'fullscreen-row' }, [this.exporter(this.s.authorsOverTime, () => this.sections.get('authors').body)]),
            // How to drive the table stays on the page; what the shading means
            // goes into a saved picture with it.
            el('p', { class: 'explore-hint', text: this.s.authorHint, dataset: { noExport: '' } }),
            el('p', { class: 'explore-hint', text: fill(this.s.heatLegend, { max: peak }) }),
            table
        ]));
    }
    collaborators() {
        if (!this.records) return;
        const names = this.filters.author;
        const pairs = new Map();
        for (const record of this.store.select('author')) {
            const authors = [...new Set(record.authors ?? [])].sort();
            for (let i = 0; i < authors.length; i++) for (let j = i + 1; j < authors.length; j++) {
                if (names.size && !names.has(authors[i]) && !names.has(authors[j])) continue;
                const key = JSON.stringify([authors[i], authors[j]]);
                if (!pairs.has(key)) pairs.set(key, { names: [authors[i], authors[j]], records: [] });
                pairs.get(key).records.push(record);
            }
        }
        const rows = [...pairs.values()].sort((a, b) => b.records.length - a.records.length || a.names.join().localeCompare(b.names.join()));
        mount(this.sections.get('collaborators').body, el('div', {}, [el('p', { class: 'explore-hint', text: this.s.collaboratorHint }),
            !rows.length && el('p', { text: this.s.noResults }),
            ...this.pairPager.slice(rows).map(row => el('details', { class: 'family' }, [el('summary', { text: `${row.names.join(' · ')} — ${row.records.length}` }), this.sourceList(row.records)])),
            this.pairPager.control(rows.length)]));
    }
    async families() {
        if (!this.records) return;
        const body = this.sections.get('families').body;
        try {
            if (!this.familyData) {
                this.familyPromise ??= fetch(new URL('../../data/families.json', import.meta.url)).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
                this.familyData = validateFamilies(await this.familyPromise);
            }
            if (this.destroyed) return;
            const selected = new Set(this.records.map(r => r.slug));
            const rows = this.familyData.filter(f => selected.has(f.parent.slug) || f.children.some(c => selected.has(c.slug)));
            mount(body, el('div', {}, [el('p', { class: 'explore-hint', text: this.s.familyHint }),
                ...this.familyPager.slice(rows).map(f => el('details', { class: 'family' }, [
                    el('summary', { text: `${f.parent.title} (${f.children.length})` }),
                    el('a', { href: f.parent.url, target: '_blank', rel: 'noopener noreferrer', text: f.parent.registered ? f.parent.title : `${this.s.external}: ${f.parent.title}` }), this.sourceList(f.children)
                ])), !rows.length && el('p', { text: this.s.noResults }), this.familyPager.control(rows.length)]));
        } catch {
            this.familyPromise = null;
            if (!this.destroyed) mount(body, el('div', {}, [this.s.loadError, el('button', { type: 'button', text: this.s.retry, on: { click: () => this.families() } })]));
        }
    }
    destroy() {
        this.destroyed = true;
        for (const extra of this.extras.values()) extra.destroy?.();
        this.container.replaceChildren();
    }
}
