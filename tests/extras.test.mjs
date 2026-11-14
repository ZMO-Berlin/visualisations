import test from 'node:test';
import assert from 'node:assert/strict';
import { ISO_NUMERIC } from '../publications_dashboard/src/utils/iso-countries.js';
import {
    accessRows, coauthorRows, countryCounts, niceTicks, themeRegionMatrix, timeBuckets
} from '../publications_dashboard/src/utils/extras-aggregate.js';

test('ISO table is complete, unique and right on known codes', () => {
    const entries = Object.entries(ISO_NUMERIC);
    assert.equal(entries.length, 249);
    assert.equal(new Set(entries.map(([, numeric]) => numeric)).size, 249);
    assert.ok(entries.every(([alpha, numeric]) => /^[A-Z]{2}$/.test(alpha) && /^\d{3}$/.test(numeric)));
    const known = { DE: '276', FR: '250', GB: '826', US: '840', IN: '356', TR: '792', EG: '818', SN: '686',
        NG: '566', ZA: '710', PK: '586', LB: '422', AF: '004', SB: '090', CI: '384', PS: '275', SS: '728', XK: undefined };
    for (const [alpha, numeric] of Object.entries(known)) assert.equal(ISO_NUMERIC[alpha], numeric, alpha);
});

const years = (list, extra = {}) => list.map(year => ({ year, authors: ['A'], ...extra }));

test('time buckets keep empty years and switch to periods when most years are sparse', () => {
    const dense = timeBuckets([...years(Array(12).fill(2010)), ...years(Array(12).fill(2012)), { authors: [] }]);
    assert.equal(dense.unit, 'year');
    assert.deepEqual(dense.buckets.map(b => [b.label, b.records.length, b.few]), [['2010', 12, false], ['2011', 0, true], ['2012', 12, false]]);
    assert.equal(dense.undated, 1);

    const sparse = timeBuckets(years([1994, 1996, 2001, 2003, 2009]));
    assert.equal(sparse.unit, 'period');
    assert.deepEqual(sparse.buckets.map(b => [b.label, b.records.length]), [['1990–94', 1], ['1995–99', 1], ['2000–04', 2], ['2005–09', 1]]);
    assert.ok(sparse.buckets.every(b => b.few));

    assert.deepEqual(timeBuckets([]).buckets, []);
});

test('access rows never fold unmatched records into closed', () => {
    const { buckets } = timeBuckets([{ year: 2020, oa: 'gold' }, { year: 2020, oa: 'closed' }, { year: 2020 }, { year: 2020, oa: 'green' }]);
    assert.deepEqual(accessRows(buckets).map(({ n, open, closed, unknown }) => ({ n, open, closed, unknown })), [{ n: 4, open: 2, closed: 1, unknown: 1 }]);
});

test('co-authorship leaves out records without authors and counts repeated names once', () => {
    const { buckets } = timeBuckets([
        { year: 2020, authors: ['A'] }, { year: 2020, authors: ['A', 'B', 'C'] },
        { year: 2020, authors: ['A', 'A'] }, { year: 2020, authors: [] }, { year: 2020 }
    ]);
    const [row] = coauthorRows(buckets);
    assert.equal(row.n, 3);
    assert.equal(row.multi, 1);
    assert.equal(row.share, 1 / 3);
    assert.equal(row.mean, 5 / 3);
    assert.equal(row.few, true);
    assert.equal(coauthorRows([{ label: '2021', start: 2021, records: [] }])[0].share, null);
});

test('country counts take each publication once per country, within the selection', () => {
    const institutions = [{ country: 'FR' }, { country: 'FR' }, { country: 'US' }, { country: undefined }];
    const works = [[0, [0, 1]], [1, [0, 2]], [2, [3]], [3, [2]]];
    const { counts, withCountry } = countryCounts(works, institutions, new Set([0, 1, 2]));
    assert.deepEqual([...counts].sort(), [['FR', 2], ['US', 1]]);
    assert.equal(withCountry, 2);
});

test('theme × region matrix counts a two-region record in both and reports records with no place', () => {
    const result = themeRegionMatrix([
        { theme: 't1', $regions: ['a', 'b'] }, { theme: 't1', $regions: ['a'] },
        { theme: 't1', $regions: [] }, { theme: 't2' }, { $regions: ['a'] }
    ]);
    assert.equal(result.counts.get('t1|a'), 2);
    assert.equal(result.counts.get('t1|b'), 1);
    assert.equal(result.rowTotals.get('t1'), 2);
    assert.equal(result.noPlace, 2);
    assert.equal(result.multiRegion, 1);
    assert.equal(result.counted, 4);
});

test('nice ticks start at zero and reach the maximum on round steps', () => {
    assert.deepEqual(niceTicks(3.2, 3), [0, 2, 4]);
    assert.deepEqual(niceTicks(2, 4), [0, 0.5, 1, 1.5, 2]);
    assert.deepEqual(niceTicks(0), [0, 1]);
});
