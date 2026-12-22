/**
 * The two kinds of table under "Explore patterns": plain figures, and heat
 * tables whose cells are shaded by one value.
 *
 * A heat cell runs from the surface colour to the brand navy as `--heat` goes
 * from 0 to 1 (see time.css). What 1 stands for is the caller's to decide and
 * to say in words above the table.
 */

import { el } from '../utils/dom.js';

/** Above this a cell is dark enough that its number turns white. */
const HEAT_DARK = 0.55;

/**
 * A table that scrolls inside itself when it is wider than the page. The
 * scroller takes focus, so it can be scrolled from the keyboard.
 */
export function scrollTable(label, className, children) {
    return el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': label }, [
        el('table', { class: `explore-table ${className}`.trim() }, children)
    ]);
}

/** A header row, then rows whose first cell heads the row. */
export function countTable(caption, headings, rows) {
    return scrollTable(caption, '', [
        el('caption', { text: caption }),
        el('thead', {}, [el('tr', {}, headings.map((heading, index) =>
            el('th', { scope: 'col', class: index ? 'number' : null, text: heading })))]),
        el('tbody', {}, rows.map(row => el('tr', {}, row.map((value, index) => (index
            ? el('td', { class: 'number', text: value })
            : el('th', { scope: 'row', text: value }))))))
    ]);
}

/**
 * One cell of a heat table, blank when there is nothing to count.
 *
 * @param {object} cell
 * @param {string} cell.text The number shown; empty for a blank cell.
 * @param {number} [cell.heat] 0–1.
 * @param {string} cell.label The cell in words, for a tooltip and a screen reader.
 * @param {() => void} [cell.select] Makes the number a button.
 * @param {boolean} [cell.chosen] The filters point at this cell.
 * @param {boolean} [cell.few] Rests on too few to be shaded; drawn unshaded and muted.
 */
export function heatCell({ text, heat = 0, label, select, chosen, few }) {
    const modifiers = [!few && heat > HEAT_DARK && 'dark', chosen && 'chosen', few && 'few'].filter(Boolean);
    return el('td', {
        class: ['heat-cell', ...modifiers.map(name => `heat-cell--${name}`)].join(' '),
        style: { '--heat': (few ? 0 : heat).toFixed(3) },
        title: text ? label : null
    }, [text && (select
        ? el('button', {
            type: 'button', text, 'aria-label': label,
            'aria-pressed': chosen === undefined ? null : String(chosen), on: { click: select }
        })
        : text)]);
}
