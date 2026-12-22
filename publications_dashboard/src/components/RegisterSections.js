/**
 * The "Explore patterns" sections that need nothing but the register: document
 * types over time, authors' timelines, who publishes with whom, and volumes
 * with their chapters. See Analysis.js for what a section is.
 */

import { validateFamilies } from '../../../shared/data-contracts.js';
import { Pager } from '../../../shared/pager.js';
import { el, mount } from '../utils/dom.js';
import { countValues, rank, yearExtent } from '../utils/aggregate.js';
import { formatNumber, formatPercent } from '../utils/format.js';
import { recordTitle, titleLang } from '../utils/records.js';
import { fill } from '../utils/translations.js';
import { Layer } from './Layer.js';
import { sourceList } from './SourceList.js';
import { heatCell, scrollTable } from './tables.js';

const PAGE_SIZE = 15;
/** Authors compared when none is chosen. */
const TOP_AUTHORS = 6;

const yearsBetween = ([first, last]) => Array.from({ length: last - first + 1 }, (_, index) => first + index);
const byYear = records => countValues(records, record => String(record.year ?? ''));

/** Takes the reader to the publication list, after a filter set from a table. */
function showResults() {
    const results = document.getElementById('publication-results');
    results.tabIndex = -1;
    results.scrollIntoView();
    results.focus({ preventScroll: true });
}

/**
 * @param {object} deps
 * @param {object} deps.strings The shared "explore" strings.
 * @param {object} deps.ui The dashboard's own strings.
 */
export function registerSections({ store, strings, ui, locale, typeLabel, exporter }) {
    const number = value => formatNumber(value, locale);
    const percent = share => formatPercent(share, locale);

    let mode = 'count';
    const trends = {
        key: 'trends',
        title: strings.trends,
        render(body, { records, all, filters }) {
            // A range of several years narrows the x axis to it, as the timeline's
            // does; otherwise the whole register's span, so the empty years at
            // either end stay part of the shape.
            const range = filters.years;
            const extent = range && range[0] < range[1] ? range : yearExtent(all);
            if (!extent) return;
            const years = yearsBetween(extent);
            const types = rank(countValues(records, record => record.type ?? '')).map(row => row.key);
            if (records.some(record => !record.type)) types.push('');
            const totals = byYear(records);
            const counts = new Map(types.map(type => [type, byYear(records.filter(record => (record.type ?? '') === type))]));
            const shares = mode === 'percentage';
            const value = (type, year) => {
                const count = counts.get(type).get(String(year)) ?? 0;
                return shares ? count / (totals.get(String(year)) || 1) : count;
            };
            const peak = shares ? 1 : Math.max(1, ...types.flatMap(type => years.map(year => value(type, year))));
            const label = shares ? percent : number;

            mount(body, el('div', {}, [
                el('div', { class: 'explore-actions', role: 'group', 'aria-label': strings.view, dataset: { noExport: '' } }, [
                    ...['count', 'percentage'].map(option => el('button', {
                        type: 'button', text: strings[option], 'aria-pressed': String(option === mode),
                        on: { click: () => { mode = option; trends.redraw(); } }
                    })),
                    exporter?.(`${strings.trends} (${strings[mode]})`, () => body)
                ]),
                el('p', { class: 'explore-hint', text: [
                    `${strings.selected}: ${number(records.length)} ${strings.records}.`,
                    shares ? strings.percentageHint : `${strings.scaleMaximum}: ${number(peak)}.`,
                    strings.datedOnly
                ].join(' ') }),
                // Every mini chart shares one vertical scale, so each carries the
                // same two labels — the shared maximum at the top line and 0 at the
                // baseline — and a saved picture can be read without the hint.
                el('div', { class: 'trend-grid' }, types.map(type => el('div', {}, [
                    el('h3', { text: typeLabel(type) }),
                    el('div', { class: 'mini-plot', 'aria-hidden': 'true' }, [
                        el('div', { class: 'mini-scale' }, [
                            el('span', { class: 'mini-scale__top', text: label(peak) }),
                            el('span', { class: 'mini-scale__zero', text: label(0) })
                        ]),
                        el('div', { class: 'mini-chart' }, years.map(year => el('span', { style: { height: `${value(type, year) / peak * 100}%` } }))),
                        el('div', { class: 'mini-axis' }, extent.map(year => el('span', { text: year })))
                    ])
                ]))),
                el('details', {}, [
                    el('summary', { text: strings.list }),
                    scrollTable(strings.trends, '', [
                        el('thead', {}, [el('tr', {}, [strings.year, ...types.map(typeLabel)].map(text => el('th', { scope: 'col', text })))]),
                        el('tbody', {}, years.map(year => el('tr', {}, [
                            el('th', { scope: 'row', text: year }),
                            ...types.map(type => el('td', { text: label(value(type, year)) }))
                        ])))
                    ])
                ])
            ]));
        }
    };

    const authors = {
        key: 'authors',
        title: strings.authorsOverTime,
        render(body, { all, filters }) {
            const extent = yearExtent(all);
            if (!extent) return;
            const records = store.select('author');
            const names = filters.author.size
                ? [...filters.author]
                : rank(countValues(records, record => record.authors), TOP_AUTHORS).map(row => row.key);
            const years = yearsBetween(extent);
            // A heatmap: every cell shaded on one scale, the darkest the busiest
            // author-year of the selection, so rows can be compared at a glance
            // and the count is still there to read and to click.
            const counts = new Map(names.map(name => [name, byYear(records.filter(record => record.authors?.includes(name)))]));
            const peak = Math.max(1, ...names.flatMap(name => years.map(year => counts.get(name).get(String(year)) ?? 0)));

            mount(body, el('div', {}, [
                exporter && el('div', { class: 'fullscreen-row' }, [exporter(strings.authorsOverTime, () => body)]),
                // How to drive the table stays on the page; what the shading means
                // goes into a saved picture with it.
                el('p', { class: 'explore-hint', text: strings.authorHint, dataset: { noExport: '' } }),
                el('p', { class: 'explore-hint', text: fill(strings.heatLegend, { max: number(peak) }) }),
                scrollTable(strings.authorsOverTime, 'timeline-matrix heatmap', [
                    el('thead', {}, [el('tr', {}, [
                        el('th', { scope: 'col', text: ui.kindAuthor }),
                        ...years.map(year => el('th', { scope: 'col', text: String(year).slice(-2), title: year, 'aria-label': year }))
                    ])]),
                    el('tbody', {}, names.map(name => el('tr', {}, [
                        el('th', { scope: 'row', text: name }),
                        ...years.map(year => {
                            const count = counts.get(name).get(String(year)) ?? 0;
                            return heatCell({
                                text: count ? number(count) : '', heat: count / peak,
                                label: `${name}, ${year}: ${number(count)}`,
                                select: () => { store.focusPublications([name], [year, year]); showResults(); }
                            });
                        })
                    ])))
                ])
            ]));
        }
    };

    const pairPager = new Pager({ strings, pageSize: PAGE_SIZE, onChange: () => collaborators.redraw() });
    const collaborators = {
        key: 'collaborators',
        title: strings.collaborators,
        reset: () => pairPager.reset(),
        render(body, { filters }) {
            const names = filters.author;
            const pairs = new Map();
            for (const record of store.select('author')) {
                const people = [...new Set(record.authors ?? [])].sort();
                people.forEach((first, index) => people.slice(index + 1).forEach(second => {
                    if (names.size && !names.has(first) && !names.has(second)) return;
                    const key = JSON.stringify([first, second]);
                    if (!pairs.has(key)) pairs.set(key, { names: [first, second], records: [] });
                    pairs.get(key).records.push(record);
                }));
            }
            const rows = [...pairs.values()].sort((a, b) =>
                b.records.length - a.records.length || a.names.join().localeCompare(b.names.join()));
            mount(body, el('div', {}, [
                el('p', { class: 'explore-hint', text: strings.collaboratorHint }),
                !rows.length && el('p', { text: strings.noResults }),
                ...pairPager.slice(rows).map(row => el('details', { class: 'family' }, [
                    el('summary', { text: `${row.names.join(' · ')} — ${number(row.records.length)}` }),
                    sourceList(row.records)
                ])),
                pairPager.control(rows.length)
            ]));
        }
    };

    const familyData = new Layer(async () => {
        const response = await fetch(new URL('../../data/families.json', import.meta.url));
        if (!response.ok) throw new Error(String(response.status));
        return validateFamilies(await response.json());
    }, ui);
    const familyPager = new Pager({ strings, pageSize: PAGE_SIZE, onChange: () => families.redraw() });
    const families = {
        key: 'families',
        title: strings.families,
        reset: () => familyPager.reset(),
        render(body, { records, all }) {
            familyData.use(body, data => {
                const selected = new Set(records.map(record => record.slug));
                // The families file knows a title and a link; the register's
                // own record adds the subtitle and the language.
                const register = new Map(all.map(record => [record.slug, record]));
                const rows = data.filter(family =>
                    selected.has(family.parent.slug) || family.children.some(child => selected.has(child.slug)));
                mount(body, el('div', {}, [
                    el('p', { class: 'explore-hint', text: strings.familyHint }),
                    ...familyPager.slice(rows).map(({ parent, children }) => {
                        const volume = register.get(parent.slug) ?? parent;
                        return el('details', { class: 'family' }, [
                            el('summary', {}, [el('span', { lang: titleLang(volume), text: recordTitle(volume) }), ` (${number(children.length)})`]),
                            el('p', {}, [
                                !parent.registered && `${strings.external}: `,
                                el('a', {
                                    href: parent.url, target: '_blank', rel: 'noopener noreferrer',
                                    lang: titleLang(volume), text: recordTitle(volume)
                                })
                            ]),
                            sourceList(children.map(child => register.get(child.slug) ?? child))
                        ]);
                    }),
                    !rows.length && el('p', { text: strings.noResults }),
                    familyPager.control(rows.length)
                ]));
            });
        }
    };

    return [trends, authors, collaborators, families];
}
