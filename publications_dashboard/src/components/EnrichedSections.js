/**
 * The "Explore patterns" sections built on the enrichment layers: themes and
 * languages over time, collaborating institutions, and citations.
 *
 * See Analysis.js for what a section is. Everything is counted against the current selection, and the two OpenAlex sections state, before
 * any figure, how much of that selection OpenAlex covers — the honest
 * denominator is the first thing on screen, not a footnote under the chart.
 */

import { el, fullscreenButton, mount } from '../utils/dom.js';
import { Pager } from '../../../shared/pager.js';
import { UNDETERMINED } from '../store/filters.js';
import { countValues, rank } from '../utils/aggregate.js';
import { formatNumber, formatPercent } from '../utils/format.js';
import { periodLabel, periodOf, periodsBetween, possibleYears } from '../utils/periods.js';
import { recordTitle, titleLang } from '../utils/records.js';
import { fill, languageName } from '../utils/translations.js';
import { FEW } from '../utils/extras-aggregate.js';
import { CitationNetwork } from './charts/CitationNetwork.js';
import { sourceList } from './SourceList.js';
import { heatCell, scrollTable } from './tables.js';

/**
 * Cells shaded no lighter than this once they hold anything, so the smallest
 * share in a table still reads as different from an empty cell.
 */
const HEAT_FLOOR = 0.1;

/** Dated records per five-year period, in all and per category. */
function countByPeriod(records, categoriesOf) {
    const totals = new Map();
    const counts = new Map();
    const add = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
    for (const record of records) {
        if (!record.year) continue;
        const categories = categoriesOf(record);
        if (!categories) continue;
        const period = periodOf(record.year);
        add(totals, period);
        for (const category of categories) add(counts, `${category}|${period}`);
    }
    return {
        total: period => totals.get(period.key) ?? 0,
        count: (category, period) => counts.get(`${category}|${period.key}`) ?? 0
    };
}

export function enrichedSections({ store, strings, locale, openalex, d3, tooltip, themePanel, regionPanel, exporter }) {
    const number = value => formatNumber(value, locale);
    const percent = share => formatPercent(share, locale);

    /**
     * A row-per-category, column-per-period heat table with its legend: each
     * cell is shaded by the category's share of that period and labelled with
     * the count.
     *
     * The shading runs up to the largest share in this table rather than to
     * 100%. Most shares here are a few per cent — one theme among thirty, one
     * region among nine — and on a 0–100% scale nearly every cell would be the
     * same pale tint. The legend names what the darkest cell holds.
     *
     * A period with fewer than `FEW` publications is not shaded at all: the
     * register's first years hold one or two each, and "100% of 1994" is one
     * record. Its counts are there to read, in grey, and the legend says why.
     *
     * @param {object} options
     * @param {string[]} options.rows Category keys.
     * @param {ReturnType<typeof periodsBetween>} options.columns
     * @param {ReturnType<typeof countByPeriod>} options.counts
     * @param {(row: string) => string} options.name
     * @param {Set<string>} options.selected Rows the reader is filtering on.
     * @param {(row: string) => Node} [options.swatch]
     * @param {(row, column) => void} [options.select] Makes counts buttons.
     */
    function shareTable({ caption, rows, columns, counts, name, selected, swatch, select }) {
        const few = column => counts.total(column) < FEW;
        const share = (row, column) => counts.count(row, column) / (counts.total(column) || 1);
        const solid = columns.filter(column => !few(column));
        const darkest = Math.max(0, ...solid.flatMap(column => rows.map(row => share(row, column))));
        const anyFew = columns.some(column => few(column) && counts.total(column));

        const cell = (row, column) => {
            const count = counts.count(row, column);
            return heatCell({
                text: count ? number(count) : '',
                heat: count && darkest ? HEAT_FLOOR + (1 - HEAT_FLOOR) * share(row, column) / darkest : 0,
                few: few(column),
                label: `${name(row)}, ${periodLabel(column)}: ${number(count)} (${percent(share(row, column))})`,
                select: select && (() => select(row, column))
            });
        };
        const legend = [
            darkest ? fill(strings.shareLegend, { max: percent(darkest) }) : null,
            anyFew ? fill(strings.shareFew, { few: FEW }) : null
        ].filter(Boolean).join(' ');

        return el('div', {}, [
            legend && el('p', { class: 'explore-hint', text: legend }),
            scrollTable(caption, 'heatmap share-table', [
                el('caption', { text: caption }),
                el('thead', {}, [el('tr', {}, [
                    el('td'),
                    ...columns.map(column => el('th', { scope: 'col', text: periodLabel(column) }))
                ])]),
                el('tbody', {}, rows.map(row => el('tr', {}, [
                    el('th', { scope: 'row' }, [swatch?.(row), selected.has(row) ? el('strong', { text: name(row) }) : name(row)]),
                    ...columns.map(column => cell(row, column))
                ])))
            ])
        ]);
    }

    /**
     * One share-over-time section. The records are counted without the
     * section's own filter, like the rankings, so choosing a theme highlights
     * its row instead of deleting the others.
     */
    const overTime = ({ key, title, hint, dimension, available, categoriesOf, order, ...table }) => ({
        key, title, available,
        render(body, { all, filters }) {
            const records = store.select(dimension);
            const years = possibleYears(all, filters.years);
            const columns = years ? periodsBetween(...years) : [];
            const counts = countByPeriod(records, categoriesOf);
            const rows = order(records).filter(row => columns.some(column => counts.count(row, column)));
            mount(body, el('div', {}, [
                exporter && el('div', { class: 'fullscreen-row' }, [exporter(title, () => body)]),
                el('p', { class: 'explore-hint', text: hint }),
                rows.length
                    ? shareTable({ caption: title, rows, columns, counts, selected: filters[dimension], ...table })
                    : el('p', { text: strings.noResults })
            ]));
        }
    });

    const themesOverTime = overTime({
        key: 'themesOverTime', title: strings.themesOverTime, hint: strings.themesOverTimeHint, dimension: 'theme',
        available: () => Boolean(store.getState().themes),
        categoriesOf: record => record.theme && [record.theme],
        order: () => store.getState().themes.areas.flatMap(area => area.themes),
        name: id => themePanel.label(id),
        swatch: id => el('span', { class: `legend-swatch series-${themePanel.slotOf.get(id) ?? 8}`, 'aria-hidden': 'true' }),
        // The clipped years, so a cell of a 2008–2022 selection narrows to
        // 2008–09 rather than widening to 2005–09.
        select: (id, column) => store.focusTheme(id, [column.from, column.to])
    });

    const regionsOverTime = overTime({
        key: 'regionsOverTime', title: strings.regionsOverTime, hint: strings.regionsOverTimeHint, dimension: 'region',
        available: () => Boolean(store.getState().regions),
        categoriesOf: record => record.$regions ?? [],
        order: () => store.getState().regions.macros.map(macro => macro.id),
        name: id => regionPanel.macroLabel(id)
    });

    const languagesOverTime = overTime({
        key: 'languagesOverTime', title: strings.languagesOverTime, hint: strings.languagesHint, dimension: 'lang',
        categoriesOf: record => [record.lang ?? UNDETERMINED],
        order: records => rank(countValues(records, record => record.lang ?? UNDETERMINED)).map(row => row.key),
        name: code => languageName(strings, locale, code)
    });

    const institutionPager = new Pager({ strings, pageSize: 15, onChange: () => institutions.redraw() });
    const institutions = {
        key: 'institutions',
        title: strings.institutions,
        reset: () => institutionPager.reset(),
        render(body, context) {
            openalex.use(body, data => {
                const { records } = context;
                const all = store.getState().publications;
                const selected = new Set(records.map(record => record.$index));
                const byInstitution = new Map();
                for (const [record, ids] of data.works) {
                    if (!selected.has(record)) continue;
                    for (const id of ids) {
                        if (!byInstitution.has(id)) byInstitution.set(id, []);
                        byInstitution.get(id).push(all[record]);
                    }
                }
                const ranked = [...byInstitution.entries()]
                    .map(([id, list]) => ({ institution: data.institutions[id], records: list }))
                    .sort((a, b) => b.records.length - a.records.length || a.institution.name.localeCompare(b.institution.name));
                const regions = new Intl.DisplayNames([locale], { type: 'region' });
                const country = code => { try { return regions.of(code); } catch { return code; } };
                const byCountry = new Map();
                for (const { institution, records: list } of ranked) {
                    if (!institution.country) continue;
                    if (!byCountry.has(institution.country)) byCountry.set(institution.country, new Set());
                    list.forEach(record => byCountry.get(institution.country).add(record.$index));
                }
                const countries = [...byCountry.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
                mount(body, el('div', {}, [
                    el('p', { class: 'explore-hint', text: fill(strings.institutionsHint, {
                        matched: number(records.filter(record => record.openalex).length), total: number(records.length)
                    }) }),
                    !ranked.length && el('p', { text: strings.noResults }),
                    ...institutionPager.slice(ranked).map(({ institution, records: list }) => el('details', { class: 'family' }, [
                        el('summary', { text: `${institution.name}${institution.country ? ` (${country(institution.country)})` : ''} — ${number(list.length)}` }),
                        sourceList(list)
                    ])),
                    institutionPager.control(ranked.length),
                    countries.length ? el('div', {}, [
                        el('h3', { class: 'theme-panel__subtitle', text: strings.countries }),
                        el('p', { class: 'inline-ranking', text: countries.map(([code, set]) => `${country(code)} ${number(set.size)}`).join(' · ') })
                    ]) : null
                ]));
            });
        }
    };

    const literaturePager = new Pager({ strings, pageSize: 15, onChange: () => citations.redraw() });
    let network = null;
    const citations = {
        key: 'citations',
        title: strings.citations,
        reset: () => literaturePager.reset(),
        render(body, context) {
            openalex.use(body, data => {
                const { records } = context;
                const all = store.getState().publications;
                const selected = new Set(records.map(record => record.$index));
                const referenced = data.referenced.filter(index => selected.has(index)).length;
                const literature = data.references
                    .map(reference => ({ reference, by: reference.by.filter(index => selected.has(index)) }))
                    .filter(entry => entry.by.length)
                    .sort((a, b) => b.by.length - a.by.length || (a.reference.title ?? '').localeCompare(b.reference.title ?? ''));
                const edges = data.citations.filter(([a, b]) => selected.has(a) && selected.has(b));
                const graph = el('div', { class: 'citations-frame' });
                const link = record => el('a', {
                    href: record.url, target: '_blank', rel: 'noopener noreferrer',
                    lang: titleLang(record), text: recordTitle(record)
                });

                const caveat = fill(strings.citationsCaveat, {
                    matched: number(records.filter(record => record.openalex).length), total: number(records.length), refs: number(referenced)
                });

                mount(body, el('div', {}, [
                    el('p', { class: 'caveat', role: 'note', text: caveat }),
                    el('h3', { class: 'theme-panel__subtitle', text: strings.internal }),
                    el('p', { class: 'explore-hint', text: strings.internalHint }),
                    el('p', { class: 'explore-hint', text: fill(strings.internalCount, { edges: number(edges.length), nodes: number(new Set(edges.flat()).size) }) }),
                    edges.length ? el('div', { class: 'fullscreen-row' }, [
                        // The caveat goes with the picture: a saved graph has no page around it.
                        exporter?.(strings.internal, () => graph, () => caveat),
                        fullscreenButton(graph, { enter: strings.fullscreen, exit: strings.exitFullscreen })
                    ]) : null,
                    graph,
                    edges.length ? el('details', { class: 'family' }, [
                        el('summary', { text: strings.citationList }),
                        el('ul', {}, edges.map(([a, b]) => el('li', {}, [
                            link(all[a]), ` ${strings.cites} `, link(all[b])
                        ])))
                    ]) : null,
                    el('h3', { class: 'theme-panel__subtitle', text: strings.literature }),
                    el('p', { class: 'explore-hint', text: strings.literatureHint }),
                    !literature.length && el('p', { text: strings.noResults }),
                    ...literaturePager.slice(literature).map(({ reference, by }) => el('details', { class: 'family' }, [
                        el('summary', { text: `${reference.title || reference.id}${reference.year ? ` (${reference.year})` : ''} — ${number(by.length)}` }),
                        el('p', { class: 'list__meta' }, [
                            (reference.authors ?? []).join('; '),
                            ' · ',
                            el('a', {
                                href: reference.doi ? `https://doi.org/${reference.doi}` : `https://openalex.org/${reference.id}`,
                                target: '_blank', rel: 'noopener noreferrer',
                                text: reference.doi ? `DOI ${reference.doi}` : `OpenAlex ${reference.id}`
                            })
                        ]),
                        el('p', { class: 'explore-hint', text: `${strings.citedBy}:` }),
                        sourceList(by.map(index => all[index]))
                    ])),
                    literaturePager.control(literature.length)
                ]));

                network?.destroy();
                network = new CitationNetwork(graph, {
                    d3, strings, tooltip,
                    slotOf: id => themePanel?.slotOf?.get(id) ?? 8,
                    themeLabel: id => themePanel?.label?.(id) ?? id,
                    // Names the colour key by area rather than by a sample of its themes.
                    areaLabel: slot => {
                        const area = themePanel?.themes?.areas?.[slot - 1];
                        return area ? (area.label[locale] ?? area.label.en) : null;
                    }
                });
                network.render(all, edges);
            });
        },
        destroy: () => network?.destroy()
    };

    return [themesOverTime, regionsOverTime, languagesOverTime, institutions, citations];
}
