/**
 * Four more "Explore patterns" views: where co-authors' institutions are, on
 * a map; themes against the regions they name; open access over time; and
 * co-authorship over time.
 *
 * Same contract as EnrichedSections — `{ key, title, available(), render }`,
 * redrawn by `Analysis` on every filter change while open — and the same
 * rule: a view built on OpenAlex states how much of the selection OpenAlex
 * covers before it shows a figure, and nothing that OpenAlex leaves blank is
 * drawn as an absence in the world. The counting lives in
 * `utils/extras-aggregate.js`, where it is tested.
 */

import { el, svg, mount } from '../utils/dom.js';
import { fill } from '../utils/translations.js';
import { formatNumber } from '../utils/format.js';
import { applyFilters, cloneFilters } from '../store/filters.js';
import { ISO_NUMERIC } from '../utils/iso-countries.js';
import { FEW, accessRows, coauthorRows, countryCounts, niceTicks, themeRegionMatrix, timeBuckets } from '../utils/extras-aggregate.js';

/**
 * ZMO's own country. Most co-authors of a Berlin institute are in Germany, so
 * on one linear scale Germany would take the darkest shade and leave the rest
 * of the world in the palest two; it is drawn apart and its count given in
 * words instead.
 */
const HOME = 'DE';
const ANTARCTICA = '010';
const ACCESS = ['open', 'closed', 'unknown'];
const NUMERIC_TO_ALPHA = new Map(Object.entries(ISO_NUMERIC).map(([alpha, numeric]) => [numeric, alpha]));

const MAP_WIDTH = 960;
const CHART_WIDTH = 720;
// The lightest shade a country with one publication gets: anything paler
// cannot be told from a country with none.
const HEAT_FLOOR = 0.15;

/**
 * An SVG frame with a labelled value axis and the buckets along the bottom.
 * `plot` is the group the caller draws into; `x(i)` is a bucket's left edge.
 */
function axisChart({ rows, unit, ticks, format, label, height }) {
    const margin = { top: 10, right: 8, bottom: 24, left: 46 };
    const inner = height - margin.top - margin.bottom;
    const band = (CHART_WIDTH - margin.left - margin.right) / Math.max(1, rows.length);
    const max = ticks[ticks.length - 1] || 1;
    const x = index => margin.left + index * band;
    const y = value => margin.top + inner - (value / max) * inner;
    // Years are labelled every fifth or second when there are many, on round
    // years, so the labels never collide; five-year periods all fit.
    const every = unit === 'year' ? (rows.length > 24 ? 5 : rows.length > 12 ? 2 : 1) : 1;
    const plot = svg('g', { class: 'xchart__plot' });
    const node = svg('svg', { class: 'xchart', viewBox: `0 0 ${CHART_WIDTH} ${height}`, role: 'img', 'aria-label': label }, [
        svg('g', { class: 'xchart__grid' }, ticks.map(tick => svg('g', {}, [
            svg('line', { x1: margin.left, x2: CHART_WIDTH - margin.right, y1: y(tick).toFixed(1), y2: y(tick).toFixed(1) }),
            svg('text', { x: margin.left - 6, y: (y(tick) + 4).toFixed(1), 'text-anchor': 'end', text: format(tick) })
        ]))),
        plot,
        svg('g', { class: 'xchart__labels' }, rows.map((row, index) => (unit !== 'year' || row.start % every === 0
            ? svg('text', { x: (x(index) + band / 2).toFixed(1), y: height - 6, 'text-anchor': 'middle', text: row.label })
            : null)))
    ]);
    return { node, plot, x, y, band };
}

/** A plain table: header row, then rows whose first cell heads the row. */
function countTable(caption, headings, rows) {
    return el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': caption }, [
        el('table', { class: 'explore-table' }, [
            el('caption', { text: caption }),
            el('thead', {}, [el('tr', {}, headings.map((heading, index) => el('th', { scope: 'col', class: index ? 'number' : null, text: heading })))]),
            el('tbody', {}, rows.map(row => el('tr', {}, row.map((value, index) => (index
                ? el('td', { class: 'number', text: value })
                : el('th', { scope: 'row', text: value }))))))
        ])
    ]);
}

export function extraSections({ store, strings, locale, service, d3, topojson, tooltip, themePanel, exporter }) {
    const number = value => formatNumber(value, locale);
    const percent = share => `${Math.round(share * 100)}%`;
    /** The row holding a section's "save as PNG" button; the picture is of `body`. */
    const saveRow = (title, body) => exporter && el('div', { class: 'fullscreen-row' }, [exporter(title, () => body)]);
    const unitWord = unit => (unit === 'year' ? strings.extrasUnitYear : strings.extrasUnitPeriod);
    const bucketHeading = unit => (unit === 'year' ? strings.extrasYear : strings.extrasPeriod);

    // --- Collaborating countries --------------------------------------------

    let layers = null;
    let outlines = null;
    /** Draws `draw(openalex, world)` once both files are in, with loading and failure states. */
    function withLayers(body, draw) {
        if (layers) return draw(...layers);
        mount(body, el('p', { class: 'view-status', text: strings.loadingLayer }));
        const { meta, publications } = store.getState();
        Promise.all([service.loadOpenAlex(meta, publications.length), service.loadWorld()]).then(loaded => {
            if (!d3 || !topojson) throw new Error('d3 or topojson-client unavailable');
            layers = loaded;
            draw(...layers);
        }).catch(error => {
            console.error(error);
            mount(body, el('div', {}, [el('p', { text: strings.layerError }),
                el('button', { type: 'button', class: 'button', text: strings.retry, on: { click: () => withLayers(body, draw) } })]));
        });
    }

    /** Country outlines projected once; only their shading changes with the filters. */
    function project(world) {
        const features = topojson.feature(world, world.objects.countries).features.filter(feature => feature.id !== ANTARCTICA);
        const collection = { type: 'FeatureCollection', features };
        const projection = d3.geoNaturalEarth1().fitWidth(MAP_WIDTH, collection);
        const path = d3.geoPath(projection);
        const [[, top], [, bottom]] = path.bounds(collection);
        return {
            viewBox: `0 ${Math.floor(top) - 2} ${MAP_WIDTH} ${Math.ceil(bottom - top) + 4}`,
            countries: features.map(feature => ({ code: NUMERIC_TO_ALPHA.get(feature.id) ?? null, d: path(feature) || '' })),
            drawn: new Set(features.map(feature => NUMERIC_TO_ALPHA.get(feature.id)).filter(Boolean))
        };
    }

    const collaborationMap = {
        key: 'collaborationMap',
        title: strings.collabMap,
        available: () => true,
        render(body, { records }) {
            withLayers(body, (data, world) => {
                outlines ??= project(world);
                const selected = new Set(records.map(record => record.$index));
                const matched = records.filter(record => record.openalex).length;
                const { counts, withCountry } = countryCounts(data.works, data.institutions, selected);
                const names = new Intl.DisplayNames([locale], { type: 'region' });
                const name = code => { try { return names.of(code) ?? code; } catch { return code; } };
                const ranked = [...counts].sort((a, b) => b[1] - a[1] || name(a[0]).localeCompare(name(b[0]), locale));
                const home = counts.get(HOME) ?? 0;
                const max = Math.max(0, ...ranked.filter(([code]) => code !== HOME).map(([, n]) => n));
                const heat = n => HEAT_FLOOR + (1 - HEAT_FLOOR) * (max > 1 ? (n - 1) / (max - 1) : 0);

                const coverage = fill(strings.collabMapCoverage, {
                    with: number(withCountry), matched: number(matched), total: number(records.length)
                });
                const encoding = [
                    max ? fill(strings.collabMapScale, { max: number(max) }) : null,
                    home ? fill(strings.collabMapHome, { n: number(home) }) : null
                ].filter(Boolean).join(' ');

                const shapes = outlines.countries.map(({ code, d }) => {
                    const n = code ? counts.get(code) ?? 0 : 0;
                    const kind = code === HOME && n ? ' choropleth__country--home' : n ? ' choropleth__country--data' : '';
                    return svg('path', {
                        class: `choropleth__country${kind}`, d,
                        style: n && code !== HOME ? `--heat: ${heat(n).toFixed(3)}` : null,
                        'data-code': n ? code : null
                    });
                });
                const map = svg('svg', {
                    class: 'choropleth', viewBox: outlines.viewBox, role: 'img',
                    'aria-label': fill(strings.collabMapLabel, { n: number(ranked.length) }),
                    on: {
                        pointerover: event => {
                            const code = event.target.dataset?.code;
                            if (code) tooltip.show([name(code), `${number(counts.get(code))} ${strings.publications}`], event);
                        },
                        pointermove: event => { if (event.target.dataset?.code) tooltip.move(event); },
                        pointerout: () => tooltip.hide()
                    }
                }, shapes);

                const undrawn = ranked.filter(([code]) => !outlines.drawn.has(code)).map(([code]) => name(code));
                const legend = el('div', { class: 'choropleth-legend' }, [
                    max > 1 ? el('span', { class: 'choropleth-legend__item' }, [
                        el('span', { text: '1' }),
                        el('span', { class: 'choropleth-legend__ramp', 'aria-hidden': 'true' }),
                        el('span', { text: number(max) })
                    ]) : max === 1 ? el('span', { class: 'choropleth-legend__item' }, [
                        el('span', { class: 'choropleth-legend__swatch choropleth-legend__swatch--one', 'aria-hidden': 'true' }), '1'
                    ]) : null,
                    home ? el('span', { class: 'choropleth-legend__item' }, [
                        el('span', { class: 'choropleth-legend__swatch choropleth-legend__swatch--home', 'aria-hidden': 'true' }),
                        fill(strings.collabMapHomeKey, { name: name(HOME) })
                    ]) : null,
                    el('span', { class: 'choropleth-legend__item' }, [
                        el('span', { class: 'choropleth-legend__swatch', 'aria-hidden': 'true' }), strings.collabMapNoData
                    ])
                ]);

                mount(body, el('div', {}, [
                    saveRow(strings.collabMap, body),
                    el('p', { class: 'caveat', role: 'note', text: coverage }),
                    ranked.length ? el('div', {}, [
                        encoding && el('p', { class: 'explore-hint', text: encoding }),
                        el('div', { class: 'map-frame' }, [map]),
                        legend,
                        undrawn.length ? el('p', { class: 'explore-hint', text: fill(strings.collabMapUndrawn, { names: undrawn.join(', ') }) }) : null,
                        countTable(strings.collabMapTable, [strings.extrasCountry, strings.extrasPublications],
                            ranked.map(([code, n]) => [code === HOME ? `${name(code)} (${strings.collabMapOffScale})` : name(code), number(n)]))
                    ]) : el('p', { text: strings.noResults })
                ]));
            });
        },
        destroy: () => tooltip.hide()
    };

    // --- Themes × regions -----------------------------------------------------

    const themeRegions = {
        key: 'themeRegions',
        title: strings.themeRegion,
        available: () => Boolean(store.getState().themes && store.getState().regions),
        render(body, { filters }) {
            const { themes, regions, publications } = store.getState();
            // Counted against every filter except its own two, so choosing a
            // cell outlines it instead of emptying the rest of the table.
            const base = cloneFilters(filters);
            base.theme = new Set();
            base.region = new Set();
            const records = applyFilters(publications, base);
            const { counts, rowTotals, noPlace, multiRegion, counted } = themeRegionMatrix(records);
            const macros = regions.macros;
            const macroName = macro => macro.label[locale] ?? macro.label.en;
            const choose = (theme, region) => {
                const next = cloneFilters(store.getState().filters);
                const same = next.theme.size === 1 && next.theme.has(theme) && next.region.size === 1 && next.region.has(region);
                next.theme = same ? new Set() : new Set([theme]);
                next.region = same ? new Set() : new Set([region]);
                store.replaceFilters(next);
            };

            const head = el('thead', {}, [el('tr', {}, [
                el('th', { scope: 'col', text: strings.themeRegionTheme }),
                ...macros.map(macro => el('th', { scope: 'col' }, [
                    el('span', { class: `legend-swatch series-${macro.slot ?? 'none'}`, 'aria-hidden': 'true' }), macroName(macro)
                ])),
                el('th', { scope: 'col', class: 'number', text: strings.themeRegionTotal })
            ])]);
            const bodies = themes.areas.map((area, index) => el('tbody', {}, [
                el('tr', { class: 'theme-region__area' }, [
                    el('th', { scope: 'colgroup', colspan: String(macros.length + 2) }, [
                        el('span', { class: `legend-swatch series-${index + 1}`, 'aria-hidden': 'true' }), area.label[locale] ?? area.label.en
                    ])
                ]),
                ...area.themes.map(theme => {
                    const total = rowTotals.get(theme) ?? 0;
                    const label = themePanel.label(theme);
                    return el('tr', {}, [
                        el('th', { scope: 'row', title: label }, [
                            el('span', { class: `legend-swatch series-${themePanel.slotOf.get(theme) ?? 8}`, 'aria-hidden': 'true' }),
                            filters.theme.has(theme) ? el('strong', { text: label }) : label
                        ]),
                        ...macros.map(macro => {
                            const count = counts.get(`${theme}|${macro.id}`) ?? 0;
                            const share = total ? count / total : 0;
                            const chosen = filters.theme.has(theme) && filters.region.has(macro.id);
                            return el('td', {
                                class: `heat-cell${share > 0.55 ? ' heat-cell--dark' : ''}${chosen ? ' heat-cell--chosen' : ''}`,
                                style: { '--heat': share.toFixed(3) }
                            }, [count ? el('button', {
                                type: 'button', text: String(count), 'aria-pressed': String(chosen),
                                'aria-label': fill(strings.themeRegionCell, { theme: label, region: macroName(macro), n: count, share: percent(share) }),
                                on: { click: () => choose(theme, macro.id) }
                            }) : '']);
                        }),
                        el('td', { class: 'number', text: number(total) })
                    ]);
                })
            ]));

            mount(body, el('div', {}, [
                saveRow(strings.themeRegion, body),
                el('p', { class: 'explore-hint', text: strings.themeRegionEncoding }),
                el('p', { class: 'explore-hint', text: fill(strings.themeRegionCoverage, {
                    counted: number(counted), none: number(noPlace), multi: number(multiRegion)
                }) }),
                el('p', { class: 'explore-hint', dataset: { noExport: '' }, text: strings.themeRegionHowTo }),
                counted - noPlace > 0 ? el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': strings.themeRegion }, [
                    el('table', { class: 'explore-table heatmap theme-region' }, [el('caption', { text: strings.themeRegion }), head, ...bodies])
                ]) : el('p', { text: strings.noResults })
            ]));
        }
    };

    // --- Open access over time --------------------------------------------------

    const accessOverTime = {
        key: 'accessOverTime',
        title: strings.accessOverTime,
        available: () => true,
        render(body) {
            // Without the access filter, like the access ranking: choosing
            // "free to read" would otherwise make every column 100% blue.
            const records = store.select('access');
            const { unit, buckets, undated } = timeBuckets(records);
            const rows = accessRows(buckets);
            const matched = records.filter(record => record.openalex).length;
            const label = value => strings.accessLabel[value] ?? value;
            const caption = [
                fill(strings.accessOverTimeHint, { unit: unitWord(unit), matched: number(matched), total: number(records.length) }),
                rows.some(row => row.few && row.n) ? fill(strings.extrasFewColumns, { few: FEW }) : null,
                undated ? fill(strings.extrasUndated, { n: number(undated) }) : null
            ].filter(Boolean).join(' ');

            const chart = rows.length ? axisChart({
                rows, unit, height: 230, ticks: [0, 0.25, 0.5, 0.75, 1], format: percent,
                label: fill(strings.accessOverTimeLabel, { unit: unitWord(unit) })
            }) : null;
            if (chart) {
                const width = Math.max(1, chart.band * 0.78);
                rows.forEach((row, index) => {
                    if (!row.n) return;
                    // Open on the baseline, where its share reads against the
                    // axis; unknown on top, the recessive remainder.
                    let below = 0;
                    const segments = ACCESS.map(key => {
                        const share = row[key] / row.n;
                        const rect = svg('rect', {
                            class: `access-${key}`,
                            x: (chart.x(index) + (chart.band - width) / 2).toFixed(1), width: width.toFixed(1),
                            y: chart.y(below + share).toFixed(1), height: Math.max(0, chart.y(below) - chart.y(below + share)).toFixed(1)
                        }, [svg('title', { text: `${row.label} · ${label(key)}: ${row[key]} / ${row.n} (${percent(share)})` })]);
                        below += share;
                        return rect;
                    });
                    chart.plot.append(svg('g', { class: row.few ? 'xchart__few' : null }, segments));
                });
            }

            mount(body, el('div', {}, [
                saveRow(strings.accessOverTime, body),
                el('p', { class: 'explore-hint', text: caption }),
                chart ? el('div', {}, [
                    el('div', { class: 'access-legend' }, ACCESS.map(key => el('span', { class: 'access-legend__item' }, [
                        el('span', { class: `access-legend__swatch access-${key}`, 'aria-hidden': 'true' }), label(key)
                    ]))),
                    chart.node,
                    el('details', { class: 'family' }, [
                        el('summary', { text: strings.extrasTable }),
                        countTable(strings.accessOverTime, [bucketHeading(unit), ...ACCESS.map(label), strings.extrasTotal],
                            rows.map(row => [row.label, ...ACCESS.map(key => (row.n ? `${number(row[key])} (${percent(row[key] / row.n)})` : '0')), number(row.n)]))
                    ])
                ]) : el('p', { text: strings.noResults })
            ]));
        }
    };

    // --- Co-authorship over time -----------------------------------------------

    const coauthorOverTime = {
        key: 'coauthorOverTime',
        title: strings.coauthorOverTime,
        available: () => true,
        render(body, { records }) {
            const { unit, buckets, undated } = timeBuckets(records);
            const rows = coauthorRows(buckets);
            const authored = rows.reduce((sum, row) => sum + row.n, 0);
            const caption = [
                fill(strings.coauthorOverTimeHint, { unit: unitWord(unit), n: number(authored), total: number(records.length) }),
                strings.coauthorEditors,
                rows.some(row => row.few && row.n) ? fill(strings.coauthorFew, { few: FEW }) : null,
                undated ? fill(strings.extrasUndated, { n: number(undated) }) : null
            ].filter(Boolean).join(' ');

            let shareChart = null;
            let meanChart = null;
            if (authored) {
                shareChart = axisChart({
                    rows, unit, height: 190, ticks: [0, 0.25, 0.5, 0.75, 1], format: percent,
                    label: fill(strings.coauthorShareLabel, { unit: unitWord(unit) })
                });
                const width = Math.max(1, shareChart.band * 0.7);
                rows.forEach((row, index) => {
                    if (!row.n) return;
                    shareChart.plot.append(svg('rect', {
                        class: `coauthor-bar${row.few ? ' coauthor-bar--few' : ''}`,
                        x: (shareChart.x(index) + (shareChart.band - width) / 2).toFixed(1), width: width.toFixed(1),
                        y: shareChart.y(row.share).toFixed(1), height: (shareChart.y(0) - shareChart.y(row.share)).toFixed(1)
                    }, [svg('title', { text: `${row.label}: ${percent(row.share)} (${row.multi} / ${row.n})` })]));
                });

                const peak = Math.max(1, ...rows.filter(row => row.n).map(row => row.mean));
                meanChart = axisChart({
                    rows, unit, height: 170, ticks: niceTicks(peak, 3), format: value => number(value),
                    label: fill(strings.coauthorMeanLabel, { unit: unitWord(unit) })
                });
                const centre = index => meanChart.x(index) + meanChart.band / 2;
                // The line joins consecutive buckets that rest on enough
                // publications; a sparse or empty bucket breaks it, so a jump
                // through one record is never drawn as a trend.
                let run = [];
                const runs = [];
                rows.forEach((row, index) => {
                    if (row.n && !row.few) run.push(`${centre(index).toFixed(1)},${meanChart.y(row.mean).toFixed(1)}`);
                    else { if (run.length > 1) runs.push(run); run = []; }
                });
                if (run.length > 1) runs.push(run);
                for (const points of runs) meanChart.plot.append(svg('polyline', { class: 'coauthor-line', points: points.join(' ') }));
                rows.forEach((row, index) => {
                    if (!row.n) return;
                    meanChart.plot.append(svg('circle', {
                        class: `coauthor-point${row.few ? ' coauthor-point--few' : ''}`,
                        cx: centre(index).toFixed(1), cy: meanChart.y(row.mean).toFixed(1), r: 3.5
                    }, [svg('title', { text: `${row.label}: ${row.mean.toFixed(2)} (n = ${row.n})` })]));
                });
            }

            mount(body, el('div', {}, [
                saveRow(strings.coauthorOverTime, body),
                el('p', { class: 'explore-hint', text: caption }),
                authored ? el('div', {}, [
                    el('h3', { class: 'theme-panel__subtitle', text: strings.coauthorShare }),
                    shareChart.node,
                    el('h3', { class: 'theme-panel__subtitle', text: strings.coauthorMean }),
                    meanChart.node,
                    el('details', { class: 'family' }, [
                        el('summary', { text: strings.extrasTable }),
                        countTable(strings.coauthorOverTime, [bucketHeading(unit), strings.extrasPublications, strings.coauthorMulti, strings.coauthorShare, strings.coauthorMean],
                            rows.map(row => [row.label, number(row.n), number(row.multi),
                                row.n ? percent(row.share) : '–', row.n ? row.mean.toLocaleString(locale, { maximumFractionDigits: 2 }) : '–']))
                    ])
                ]) : el('p', { text: strings.noResults })
            ]));
        }
    };

    return [collaborationMap, themeRegions, accessOverTime, coauthorOverTime];
}
