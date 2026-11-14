/**
 * The counting behind the further "Explore patterns" views: collaborating
 * countries, themes against regions, open access and co-authorship over time.
 *
 * Kept apart from the views and free of the DOM, so every figure those views
 * print can be checked by a test rather than by eye.
 */

import { accessOf } from '../store/filters.js';

/** Below this many publications a column is flagged as resting on few. */
export const FEW = 10;

const PERIOD = 5;

/** `2005–09`: the same short form as the five-year tables elsewhere. */
export function periodLabel(start, end) {
    return `${start}–${String(end).slice(-2)}`;
}

/**
 * The dated records of a selection, in consecutive time buckets.
 *
 * Years by default, empty ones kept so the axis does not close up over a gap.
 * When most years of the selection's span hold fewer than `few` publications,
 * a year-by-year chart is mostly noise — a single record reads as 0% or
 * 100% — so the buckets become five-year periods instead. Either way each
 * bucket says whether it rests on few, for the chart to mark rather than hide.
 *
 * @returns {{unit: 'year'|'period', buckets: {start: number, end: number, label: string, records: object[], few: boolean}[], undated: number}}
 */
export function timeBuckets(records, { few = FEW } = {}) {
    const dated = records.filter(record => record.year);
    const undated = records.length - dated.length;
    if (!dated.length) return { unit: 'year', buckets: [], undated };
    const years = dated.map(record => record.year);
    const first = Math.min(...years);
    const last = Math.max(...years);
    const perYear = new Map();
    for (const record of dated) perYear.set(record.year, (perYear.get(record.year) ?? 0) + 1);
    let sparse = 0;
    for (let year = first; year <= last; year++) if ((perYear.get(year) ?? 0) < few) sparse++;
    const span = last - first + 1;
    const unit = span > 1 && sparse > span / 2 ? 'period' : 'year';
    const width = unit === 'year' ? 1 : PERIOD;
    const origin = unit === 'year' ? first : Math.floor(first / PERIOD) * PERIOD;
    const buckets = [];
    for (let start = origin; start <= last; start += width) {
        const end = start + width - 1;
        buckets.push({ start, end, label: unit === 'year' ? String(start) : periodLabel(start, end), records: [] });
    }
    for (const record of dated) buckets[Math.floor((record.year - origin) / width)].records.push(record);
    for (const bucket of buckets) bucket.few = bucket.records.length < few;
    return { unit, buckets, undated };
}

/** Open, closed and unknown access per bucket; see `accessOf`. */
export function accessRows(buckets) {
    return buckets.map(bucket => {
        const row = { label: bucket.label, start: bucket.start, few: bucket.few, n: bucket.records.length, open: 0, closed: 0, unknown: 0 };
        for (const record of bucket.records) row[accessOf(record)]++;
        return row;
    });
}

/**
 * Co-authorship per bucket, over the records with at least one recorded
 * author: a record with none says nothing about whether it was co-written,
 * so it is left out of both figures rather than counted as single-authored.
 * Names repeated on one record (an author who is also an editor) count once.
 */
export function coauthorRows(buckets) {
    return buckets.map(bucket => {
        const counts = bucket.records.map(record => new Set(record.authors ?? []).size).filter(Boolean);
        const n = counts.length;
        const multi = counts.filter(count => count > 1).length;
        const sum = counts.reduce((total, count) => total + count, 0);
        return {
            label: bucket.label, start: bucket.start, n, multi,
            few: n < FEW,
            share: n ? multi / n : null,
            mean: n ? sum / n : null
        };
    });
}

/**
 * Publications per country of a co-author's institution, from OpenAlex.
 *
 * `works` is OpenAlex's `[recordIndex, institutionIndexes[]]` pairs; only the
 * records in `selected` count. A publication with co-authors at two
 * institutions in one country counts once for it, and once for each country.
 *
 * @returns {{counts: Map<string, number>, withCountry: number}} `withCountry`
 *   is how many selected publications have at least one institution with a
 *   country — the honest denominator of the map.
 */
export function countryCounts(works, institutions, selected) {
    const sets = new Map();
    let withCountry = 0;
    for (const [record, ids] of works) {
        if (!selected.has(record)) continue;
        const countries = new Set(ids.map(id => institutions[id]?.country).filter(Boolean));
        if (countries.size) withCountry++;
        for (const country of countries) sets.set(country, (sets.get(country) ?? 0) + 1);
    }
    return { counts: sets, withCountry };
}

/**
 * Selected publications per theme and macro-region.
 *
 * A publication naming places in two regions counts in both; `rowTotals` is
 * the number of a theme's publications that name any place, which is what a
 * cell's share is taken of. `noPlace` counts the records (with a theme) that
 * name no place and so appear nowhere in the matrix.
 */
export function themeRegionMatrix(records) {
    const counts = new Map();
    const rowTotals = new Map();
    let noPlace = 0;
    let multiRegion = 0;
    let counted = 0;
    for (const record of records) {
        if (!record.theme) continue;
        counted++;
        const regions = record.$regions ?? [];
        if (!regions.length) { noPlace++; continue; }
        if (regions.length > 1) multiRegion++;
        rowTotals.set(record.theme, (rowTotals.get(record.theme) ?? 0) + 1);
        for (const region of regions) {
            const key = `${record.theme}|${region}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
    }
    return { counts, rowTotals, noPlace, multiRegion, counted };
}

/**
 * Round tick values from 0 up to at least `max`, about `target` of them.
 * A chart's scale must be readable, and 0, 0.73, 1.46 is not.
 */
export function niceTicks(max, target = 4) {
    if (!(max > 0)) return [0, 1];
    const raw = max / target;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(f => f * magnitude).find(s => s >= raw);
    const ticks = [];
    for (let value = 0; value < max + step / 2 && ticks.length <= target + 2; value += step) ticks.push(Number(value.toFixed(10)));
    if (ticks[ticks.length - 1] < max) ticks.push(Number((ticks[ticks.length - 1] + step).toFixed(10)));
    return ticks;
}
