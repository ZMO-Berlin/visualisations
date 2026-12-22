/**
 * Round tick values from 0 to at least `max`.
 *
 * The step is the smallest of 1, 2 or 5 × 10ⁿ that gets there in `intervals`
 * steps or fewer. `whole` keeps it to whole numbers: a count of publications
 * has no 2.5, so a maximum of 1 gets just 0 and 1.
 *
 * @param {number} max
 * @param {{intervals?: number, whole?: boolean}} [options]
 * @returns {number[]}
 */
export function niceTicks(max, { intervals = 4, whole = false } = {}) {
    if (!(max > 0)) return [0, 1];
    const start = whole ? 1 : 10 ** Math.floor(Math.log10(max / intervals));
    for (let magnitude = start; ; magnitude *= 10) {
        for (const factor of [1, 2, 5]) {
            const step = factor * magnitude;
            // The allowance is for 0.3 / 0.1 = 2.9999999999999996 and its like.
            const count = Math.max(1, Math.ceil(max / step - 1e-9));
            if (count <= intervals) {
                return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(12)));
            }
        }
    }
}
