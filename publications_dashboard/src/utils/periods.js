/**
 * Five-year periods, aligned on years ending in 0 and 5.
 *
 * One definition for the share tables and the over-time charts, which used to
 * disagree on the last column: "2025–26" in one and "2025–29" in the other.
 */

import { yearExtent } from './aggregate.js';

const PERIOD = 5;

/** The first year of the period a year falls in: 2010 for 2013. */
export const periodOf = year => Math.floor(year / PERIOD) * PERIOD;

/** `2005–09`, or one year on its own. */
export function periodLabel({ from, to }) {
    return from === to ? String(from) : `${from}–${String(to).slice(-2)}`;
}

/**
 * The years that can hold data: the register's span, narrowed by the filter.
 *
 * @param {object[]} all The whole register.
 * @param {[number, number]|null} [years] The year filter, inclusive.
 * @returns {[number, number]|null}
 */
export function possibleYears(all, years) {
    const extent = yearExtent(all);
    if (!extent || !years) return extent;
    return [Math.max(extent[0], years[0]), Math.min(extent[1], years[1])];
}

/**
 * The periods between two years, oldest first, as `{ key, from, to }`.
 *
 * Each is clipped to the years given, so the last column reads "2025–26" when
 * the register stops in 2026. `key` stays the aligned first year, which is
 * what records are counted under.
 */
export function periodsBetween(first, last) {
    const result = [];
    for (let key = periodOf(first); key <= last; key += PERIOD) {
        result.push({ key, from: Math.max(key, first), to: Math.min(key + PERIOD - 1, last) });
    }
    return result;
}
