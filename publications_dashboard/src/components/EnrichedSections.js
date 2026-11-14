/**
 * The "Explore patterns" sections built on the enrichment layers: themes and
 * languages over time, collaborating institutions, and citations.
 *
 * Each is a `{ key, title, render(body, context) }` handed to `Analysis`,
 * which opens and redraws it like its own sections. Everything is counted
 * against the current selection, and the two OpenAlex sections state, before
 * any figure, how much of that selection OpenAlex covers — the honest
 * denominator is the first thing on screen, not a footnote under the chart.
 */

import { el, fullscreenButton, mount } from '../utils/dom.js';
import { Pager } from '../../../shared/pager.js';
import { fill, languageName } from '../utils/translations.js';
import { CitationNetwork } from './charts/CitationNetwork.js';
import { yearExtent } from '../utils/aggregate.js';

const PERIOD = 5;

/**
 * Cells shaded no lighter than this once they hold anything, so the smallest
 * share in a table still reads as different from an empty cell.
 */
const HEAT_FLOOR = 0.1;

/** Above this the cell is dark enough that its number turns white. */
const HEAT_DARK = 0.55;
/** Below this many publications a period is too thin for its shares to set the scale. */
const THIN_PERIOD = 10;

/** The five-year period a year falls in, keyed by its first year (2010 for 2013). */
const periodOf = year => Math.floor(year / PERIOD) * PERIOD;

/**
 * Five-year periods over the register, oldest first, as `{ key, from, to }`.
 *
 * Only the periods that meet the year filter are listed, so a 2008–2022
 * selection does not drag empty columns back to 1990 and on to 2029. Each
 * period is also clipped to the years that can actually hold data — the
 * register's span and the filter's — so the last column reads "2025–26" when
 * the register stops in 2026, not "2025–29". `key` stays the aligned first
 * year, which is what records are counted under.
 *
 * @param {object[]} all The whole register.
 * @param {[number, number]|null} years The year filter, inclusive.
 */
function periods(all, years) {
    const extent = yearExtent(all);
    if (!extent) return [];
    const first = years ? Math.max(extent[0], years[0]) : extent[0];
    const last = years ? Math.min(extent[1], years[1]) : extent[1];
    const result = [];
    for (let key = periodOf(first); key <= last; key += PERIOD) {
        result.push({ key, from: Math.max(key, first), to: Math.min(key + PERIOD - 1, last) });
    }
    return result;
}

function periodLabel({ from, to }) {
    return from === to ? String(from) : `${from}–${String(to).slice(-2)}`;
}

function sourceList(records) {
    return el('ul', {}, records.map(record => el('li', {}, [el('a', {
        href: record.url, target: '_blank', rel: 'noopener noreferrer',
        text: `${record.year ? `${record.year} · ` : ''}${[record.title, record.subtitle].filter(Boolean).join(': ') || record.slug}`
    })])));
}

/**
 * A row-per-category, column-per-period heat table: each cell is shaded by the
 * category's share of that period and labelled with the count.
 *
 * The shading runs up to the largest share in this table rather than to 100%.
 * Most shares here are a few per cent — one theme among thirty, one region
 * among nine — and on a 0–100% scale nearly every cell would be the same
 * pale tint. The legend names what the darkest cell holds, so the relative
 * scale is stated rather than implied.
 *
 * @param {object} options
 * @param {(row, column) => {count: number, total: number}} options.value Per cell.
 * @param {(row) => string} options.name The row's name, for the cell's label.
 * @param {(row, column) => void} [options.select] Makes counts buttons.
 * @returns {{node: HTMLElement, darkest: number}} `darkest` is a percentage.
 */
function shareTable({ caption, rows, columns, header, name, value, select }) {
    const cells = new Map(rows.map(row => [row, columns.map(column => {
        const { count, total } = value(row, column);
        return { count, total, share: count / (total || 1) * 100 };
    })]));
    // The scale's top comes from periods with enough publications to carry a
    // share: the register's first years hold one or two each, and a lone
    // record that is "100% of 1994" would otherwise set the darkest shade and
    // flatten every other cell. Cells of such thin periods are capped at it.
    const all = [...cells.values()].flat();
    const solid = all.filter(cell => cell.total >= THIN_PERIOD);
    const darkest = Math.max(0, ...(solid.length ? solid : all).map(cell => cell.share));

    const td = (row, column, { count, share }) => {
        const heat = count ? HEAT_FLOOR + (1 - HEAT_FLOOR) * Math.min(1, share / darkest) : 0;
        const label = `${name(row)}, ${periodLabel(column)}: ${count} (${share.toFixed(0)}%)`;
        return el('td', {
            class: `matrix-cell number${heat > HEAT_DARK ? ' matrix-cell--dark' : ''}`,
            style: { '--heat': heat.toFixed(3) },
            title: count ? label : null
        }, [count && select
            ? el('button', { type: 'button', text: String(count), 'aria-label': label, on: { click: () => select(row, column) } })
            : count ? String(count) : '']);
    };

    const node = el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': caption }, [
        el('table', { class: 'explore-table share-table' }, [
            el('caption', { text: caption }),
            el('thead', {}, [el('tr', {}, [el('th', { scope: 'col', text: '' }), ...columns.map(c => el('th', { scope: 'col', text: periodLabel(c) }))])]),
            el('tbody', {}, rows.map(row => el('tr', {}, [
                el('th', { scope: 'row' }, header(row)),
                ...columns.map((column, i) => td(row, column, cells.get(row)[i]))
            ])))
        ])
    ]);
    return { node, darkest };
}

export function enrichedSections({ store, strings, locale, service, d3, tooltip, themePanel, regionPanel, exporter }) {
    /** The row holding a section's "save as PNG" button; the picture is of `body`. */
    const saveRow = (title, body) => exporter && el('div', { class: 'fullscreen-row' }, [exporter(title, () => body)]);
    /** What a heat table's darkest cell stands for; it explains the picture, so it is saved with it. */
    const shareLegend = table => table?.darkest
        ? el('p', { class: 'explore-hint', text: fill(strings.shareLegend, { max: Math.round(table.darkest) }) })
        : null;
    let openalex = null;
    const loadOpenAlex = () => {
        const { meta, publications } = store.getState();
        return service.loadOpenAlex(meta, publications.length).then(data => (openalex = data));
    };

    /** Draws `draw(data)` once OpenAlex's file is in, with loading and failure states. */
    function withOpenAlex(body, draw) {
        if (openalex) return draw(openalex);
        mount(body, el('p', { class: 'view-status', text: strings.loadingLayer }));
        loadOpenAlex().then(draw).catch(error => {
            console.error(error);
            mount(body, el('div', {}, [el('p', { text: strings.layerError }),
                el('button', { type: 'button', class: 'button', text: strings.retry, on: { click: () => withOpenAlex(body, draw) } })]));
        });
    }

    const themesOverTime = {
        key: 'themesOverTime',
        title: strings.themesOverTime,
        available: () => Boolean(store.getState().themes),
        render(body, { all, filters }) {
            // Like the rankings, counted without its own filter, so choosing a
            // theme highlights its row instead of deleting the others.
            const records = store.select('theme');
            const columns = periods(all, filters.years);
            const { themes } = store.getState();
            const ordered = themes.areas.flatMap(area => area.themes);
            const totals = new Map();
            const counts = new Map();
            for (const record of records) {
                if (!record.year || !record.theme) continue;
                const key = periodOf(record.year);
                totals.set(key, (totals.get(key) ?? 0) + 1);
                counts.set(`${record.theme}|${key}`, (counts.get(`${record.theme}|${key}`) ?? 0) + 1);
            }
            const rows = ordered.filter(id => columns.some(c => counts.get(`${id}|${c.key}`)));
            const table = rows.length ? shareTable({
                caption: strings.themesOverTime,
                rows, columns,
                header: id => [el('span', { class: `legend-swatch series-${themePanel.slotOf.get(id) ?? 8}`, 'aria-hidden': 'true' }),
                    filters.theme.has(id) ? el('strong', { text: themePanel.label(id) }) : themePanel.label(id)],
                name: id => themePanel.label(id),
                value: (id, column) => ({ count: counts.get(`${id}|${column.key}`) ?? 0, total: totals.get(column.key) }),
                // The clipped years, so a cell of a 2008–2022 selection
                // narrows to 2008–09 rather than widening to 2005–09.
                select: (id, column) => store.focusTheme(id, [column.from, column.to])
            }) : null;
            mount(body, el('div', {}, [
                saveRow(strings.themesOverTime, body),
                el('p', { class: 'explore-hint', text: strings.themesOverTimeHint }),
                shareLegend(table),
                table ? table.node : el('p', { text: strings.noResults })
            ]));
        }
    };

    const languagesOverTime = {
        key: 'languagesOverTime',
        title: strings.languagesOverTime,
        available: () => true,
        render(body, { all, filters }) {
            const records = store.select('lang');
            const columns = periods(all, filters.years);
            const totals = new Map();
            const counts = new Map();
            const overall = new Map();
            for (const record of records) {
                const lang = record.lang ?? 'und';
                overall.set(lang, (overall.get(lang) ?? 0) + 1);
                if (!record.year) continue;
                const key = periodOf(record.year);
                totals.set(key, (totals.get(key) ?? 0) + 1);
                counts.set(`${lang}|${key}`, (counts.get(`${lang}|${key}`) ?? 0) + 1);
            }
            const rows = [...overall.keys()].sort((a, b) => overall.get(b) - overall.get(a) || a.localeCompare(b));
            const table = shareTable({
                caption: strings.languagesOverTime, rows, columns,
                header: code => [filters.lang.has(code) ? el('strong', { text: languageName(strings, locale, code) }) : languageName(strings, locale, code)],
                name: code => languageName(strings, locale, code),
                value: (code, column) => ({ count: counts.get(`${code}|${column.key}`) ?? 0, total: totals.get(column.key) })
            });
            mount(body, el('div', {}, [
                saveRow(strings.languagesOverTime, body),
                el('p', { class: 'explore-hint', text: strings.languagesHint }),
                shareLegend(table),
                table.node
            ]));
        }
    };

    const regionsOverTime = {
        key: 'regionsOverTime',
        title: strings.regionsOverTime,
        available: () => Boolean(store.getState().regions),
        render(body, { all, filters }) {
            // Without its own filter, like the rankings.
            const records = store.select('region');
            const columns = periods(all, filters.years);
            const { regions } = store.getState();
            const totals = new Map();
            const counts = new Map();
            for (const record of records) {
                if (!record.year) continue;
                const key = periodOf(record.year);
                totals.set(key, (totals.get(key) ?? 0) + 1);
                for (const region of record.$regions ?? []) {
                    counts.set(`${region}|${key}`, (counts.get(`${region}|${key}`) ?? 0) + 1);
                }
            }
            const rows = regions.macros.map(macro => macro.id).filter(id => columns.some(c => counts.get(`${id}|${c.key}`)));
            const macroLabel = id => {
                const macro = regions.macros.find(m => m.id === id);
                return macro.label[locale] ?? macro.label.en;
            };
            const table = rows.length ? shareTable({
                caption: strings.regionsOverTime, rows, columns,
                header: id => {
                    const macro = regions.macros.find(m => m.id === id);
                    return [el('span', { class: `legend-swatch series-${macro.slot ?? 'none'}`, 'aria-hidden': 'true' }),
                        filters.region.has(id) ? el('strong', { text: macroLabel(id) }) : macroLabel(id)];
                },
                name: macroLabel,
                value: (id, column) => ({ count: counts.get(`${id}|${column.key}`) ?? 0, total: totals.get(column.key) })
            }) : null;
            mount(body, el('div', {}, [
                saveRow(strings.regionsOverTime, body),
                el('p', { class: 'explore-hint', text: strings.regionsOverTimeHint }),
                shareLegend(table),
                table ? table.node : el('p', { text: strings.noResults })
            ]));
        }
    };

    const institutionPager = new Pager({ strings, pageSize: 15, onChange: () => institutions.redraw?.() });
    const institutions = {
        key: 'institutions',
        title: strings.institutions,
        available: () => true,
        reset: () => institutionPager.reset(),
        render(body, context) {
            institutions.redraw = () => institutions.render(body, context);
            withOpenAlex(body, data => {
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
                        matched: records.filter(record => record.openalex).length, total: records.length
                    }) }),
                    !ranked.length && el('p', { text: strings.noResults }),
                    ...institutionPager.slice(ranked).map(({ institution, records: list }) => el('details', { class: 'family' }, [
                        el('summary', { text: `${institution.name}${institution.country ? ` (${country(institution.country)})` : ''} — ${list.length}` }),
                        sourceList(list)
                    ])),
                    institutionPager.control(ranked.length),
                    countries.length ? el('div', {}, [
                        el('h3', { class: 'theme-panel__subtitle', text: strings.countries }),
                        el('p', { class: 'inline-ranking', text: countries.map(([code, set]) => `${country(code)} ${set.size}`).join(' · ') })
                    ]) : null
                ]));
            });
        }
    };

    const literaturePager = new Pager({ strings, pageSize: 15, onChange: () => citations.redraw?.() });
    let network = null;
    const citations = {
        key: 'citations',
        title: strings.citations,
        available: () => true,
        reset: () => literaturePager.reset(),
        render(body, context) {
            citations.redraw = () => citations.render(body, context);
            withOpenAlex(body, data => {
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

                const caveat = fill(strings.citationsCaveat, {
                    matched: records.filter(record => record.openalex).length, total: records.length, refs: referenced
                });

                mount(body, el('div', {}, [
                    el('p', { class: 'caveat', role: 'note', text: caveat }),
                    el('h3', { class: 'theme-panel__subtitle', text: strings.internal }),
                    el('p', { class: 'explore-hint', text: strings.internalHint }),
                    el('p', { class: 'explore-hint', text: fill(strings.internalCount, { edges: edges.length, nodes: new Set(edges.flat()).size }) }),
                    edges.length ? el('div', { class: 'fullscreen-row' }, [
                        // The caveat goes with the picture: a saved graph has no page around it.
                        exporter?.(strings.internal, () => graph, () => caveat),
                        fullscreenButton(graph, { enter: strings.fullscreen, exit: strings.exitFullscreen })
                    ]) : null,
                    graph,
                    edges.length ? el('details', { class: 'family' }, [
                        el('summary', { text: strings.citationList }),
                        el('ul', {}, edges.map(([a, b]) => el('li', {}, [
                            el('a', { href: all[a].url, target: '_blank', rel: 'noopener noreferrer', text: all[a].title || all[a].slug }),
                            ` ${strings.cites} `,
                            el('a', { href: all[b].url, target: '_blank', rel: 'noopener noreferrer', text: all[b].title || all[b].slug })
                        ])))
                    ]) : null,
                    el('h3', { class: 'theme-panel__subtitle', text: strings.literature }),
                    el('p', { class: 'explore-hint', text: strings.literatureHint }),
                    !literature.length && el('p', { text: strings.noResults }),
                    ...literaturePager.slice(literature).map(({ reference, by }) => el('details', { class: 'family' }, [
                        el('summary', { text: `${reference.title || reference.id}${reference.year ? ` (${reference.year})` : ''} — ${by.length}` }),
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
