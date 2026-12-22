/**
 * Regions studied: the world map, the place ranking that cross-filters like
 * every other chart, a legend of regions that filters by region, and — always
 * on the panel, not behind a toggle — how places were found and what that
 * means: a place named is not always a place studied, and a record with an
 * abstract has more text to name one in.
 *
 * Below, the regional focus current researchers state on their zmo.de pages,
 * grouped by region: the institute's own description of where it works,
 * beside what its publications name.
 */

import { el, mount } from '../utils/dom.js';
import { countValues, rank } from '../utils/aggregate.js';
import { fill } from '../utils/translations.js';
import { formatNumber } from '../utils/format.js';
import { BarChart } from './charts/BarChart.js';
import { WorldMap } from './charts/WorldMap.js';

export class RegionPanel {
    #built = false;

    constructor(container, { settings, strings, locale, tooltip, store, service }) {
        Object.assign(this, { container, settings, strings, locale, tooltip, store, service });
        this.legend = el('div', { class: 'map-legend', role: 'group', 'aria-label': strings.regions });
        this.mapBody = el('div', { class: 'theme-panel__map' }, [el('p', { class: 'view-status', text: strings.loadingLayer })]);
        this.rankingBody = el('div', { class: 'theme-panel__ranking' });
        // Directly under the map and inside the saved picture: Africa and
        // Europe rank near the top of the list yet have no bubble, and a
        // reader looking only at the map would take that for none.
        this.unmapped = el('p', { class: 'world__unmapped' });
        this.count = el('p', { class: 'explore-hint' });
        this.notes = el('div', { class: 'theme-panel__notes' });
        this.focusBody = el('div');
        // Pointing at a region above the map lights its places.
        const light = event => {
            const key = event.target.closest?.('.map-legend__item')?.dataset.key;
            if (key) this.map?.highlight(key);
        };
        const restore = () => this.map?.highlight(null);
        for (const [type, handler] of [['pointerover', light], ['focusin', light], ['pointerleave', restore], ['focusout', restore]]) {
            this.legend.addEventListener(type, handler);
        }
        mount(container, el('div', { class: 'theme-panel' }, [
            this.legend,
            el('div', { class: 'theme-panel__grid' }, [
                el('div', { class: 'theme-panel__stay' }, [this.mapBody, this.unmapped]),
                el('div', {}, [el('h3', { class: 'theme-panel__subtitle', text: strings.places }), this.rankingBody])
            ]),
            this.count,
            this.notes,
            el('details', { class: 'analysis-section' }, [el('summary', { text: strings.focus }), this.focusBody])
        ]));
    }

    configure(regions) {
        this.regions = regions;
        this.place = new Map(regions.places.map(place => [place.id, place]));
        this.macro = new Map(regions.macros.map(macro => [macro.id, macro]));
        this.label = id => this.place.get(id)?.label[this.locale] ?? this.place.get(id)?.label.en ?? id;
        this.macroLabel = id => this.macro.get(id)?.label[this.locale] ?? id;

        this.ranking = new BarChart(this.rankingBody, {
            settings: this.settings, strings: this.strings, label: this.strings.places,
            onSelect: id => this.store.toggle('place', id),
            formatLabel: this.label,
            formatTitle: (id, count) => `${this.label(id)} — ${formatNumber(count, this.locale)}\n${this.macroLabel(this.place.get(id)?.macro)}`
        });
        this.map = new WorldMap(this.mapBody, {
            d3: window.d3, topojson: window.topojson, strings: this.strings, tooltip: this.tooltip,
            label: this.label,
            onSelectPlace: id => this.store.toggle('place', id)
        });
    }

    render(state, records, filtered) {
        if (!this.regions) return;
        if (!this.#built) {
            this.#renderNotes();
            this.#renderFocus();
            this.#built = true;
            this.service.loadWorld()
                .then(world => {
                    if (!window.d3 || !window.topojson) throw new Error('d3 or topojson-client unavailable');
                    this.map.build(world, this.regions.places);
                    this.map.update(this.counts ?? new Map(), this.store.getState().filters.place);
                })
                .catch(error => { console.error(error); mount(this.mapBody, el('p', { class: 'view-status', text: this.strings.layerError })); });
        }
        this.counts = countValues(records, record => record.places);
        this.#renderLegend(state.filters.region);
        this.map.update(this.counts, state.filters.place);
        this.ranking.render(rank(this.counts), state.filters.place);
        this.#renderUnmapped();
        this.count.textContent = fill(this.strings.regionsCount, {
            n: formatNumber(filtered.filter(record => record.places?.length).length, this.locale),
            total: formatNumber(filtered.length, this.locale)
        });
    }

    invalidate() {
        this.ranking?.invalidate();
    }

    /**
     * The places counted in the ranking that the map cannot draw — continents,
     * world regions, historical realms: anything without a single coordinate —
     * largest first, from the same counts as the ranking.
     */
    #renderUnmapped() {
        const SHOWN = 4;
        const unmapped = rank(this.counts).filter(({ key }) => this.place.has(key) && !this.place.get(key).coord);
        this.unmapped.hidden = !unmapped.length;
        if (!unmapped.length) return;
        const number = n => formatNumber(n, this.locale);
        const named = unmapped.slice(0, SHOWN).map(({ key, count }) => `${this.label(key)} ${number(count)}`);
        if (unmapped.length > SHOWN) named.push(fill(this.strings.unmappedMore, { n: number(unmapped.length - SHOWN) }));
        this.unmapped.textContent = fill(this.strings.unmappedPlaces, { list: named.join(', ') });
    }

    #renderLegend(selected) {
        mount(this.legend, el('div', { class: 'map-legend__items' }, this.regions.macros.map(macro => {
            const on = selected.has(macro.id);
            return el('button', {
                type: 'button',
                class: `map-legend__item${on ? ' map-legend__item--on' : ''}`,
                'aria-pressed': String(on),
                dataset: { key: macro.id },
                text: this.macroLabel(macro.id),
                on: { click: () => this.store.toggle('region', macro.id) }
            });
        })));
    }

    #renderNotes() {
        const { attribution } = this.regions;
        const check = reviewed => ({
            by: reviewed?.by ?? '—',
            date: reviewed?.date ? new Intl.DateTimeFormat(this.locale, { dateStyle: 'long' }).format(new Date(reviewed.date)) : '',
            scope: (this.locale === 'de' && reviewed?.scope_de) || reviewed?.scope || ''
        });
        const model = attribution.mentions;
        const number = n => formatNumber(n, this.locale);
        mount(this.notes, el('p', { class: 'provenance' }, [
            [
                fill(this.strings.regionsProvenance, { count: attribution.gazetteer, ...check(attribution.reviewed) }),
                model ? fill(this.strings.regionsProvenanceModel, {
                    model: model.model, places: number(model.places), records: number(model.records), ...check(model.reviewed)
                }) : null,
                this.strings.regionsProvenanceEnd
            ].filter(Boolean).join(' ')
        ]));
    }

    #renderFocus() {
        const byMacro = new Map();
        for (const person of this.regions.focus) {
            for (const macro of new Set(person.places.map(id => this.place.get(id)?.macro).filter(Boolean))) {
                if (!byMacro.has(macro)) byMacro.set(macro, []);
                byMacro.get(macro).push(person);
            }
        }
        mount(this.focusBody, el('div', {}, [
            el('p', { class: 'explore-hint', text: this.strings.focusHint }),
            el('dl', { class: 'focus-list' }, this.regions.macros.filter(macro => byMacro.has(macro.id)).flatMap(macro => [
                el('dt', { text: this.macroLabel(macro.id) }),
                el('dd', {}, byMacro.get(macro.id).flatMap((person, index) => [
                    index ? ', ' : '',
                    el('a', {
                        href: person.url, target: '_blank', rel: 'noopener noreferrer', title: person.text,
                        text: person.name
                    })
                ]))
            ]))
        ]));
    }

    destroy() {
        this.map?.destroy();
        this.ranking?.destroy();
        this.container.replaceChildren();
    }
}
