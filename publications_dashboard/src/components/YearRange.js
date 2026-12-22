/**
 * A two-handle year slider under the timeline.
 *
 * Two native range inputs over one track, so the keyboard, touch and screen
 * readers work as they do for any slider. It writes the same year filter as
 * the From/To selects and a click on a column, and reads it back on every
 * render, so the three never disagree. Dragging updates the labels at once and
 * the dashboard after a short pause, not on every pixel.
 */

import { el, mount } from '../utils/dom.js';

const SETTLE_MS = 200;

export class YearRange {
    #timer = null;
    /** The year both handles stood on when the pointer took one of them. */
    #hinge = null;

    constructor(container, { strings, store }) {
        this.container = container;
        this.strings = strings;
        this.store = store;
    }

    render(extent, years) {
        if (!extent) return;
        const [first, last] = extent;
        if (!this.from) this.#build(first, last);
        // While a move waits to be sent, the handles are ahead of the store.
        if (this.#timer === null) this.#set(years ? years[0] : first, years ? years[1] : last);
    }

    /** Drops a move not yet sent: the filters are being replaced from elsewhere. */
    cancel() {
        clearTimeout(this.#timer);
        this.#timer = null;
        this.#hinge = null;
    }

    #build(first, last) {
        this.extent = [first, last];
        const input = edge => el('input', {
            type: 'range', class: `year-range__input year-range__input--${edge}`,
            min: String(first), max: String(last), step: '1',
            'aria-label': this.strings[edge],
            on: {
                input: () => this.#moved(edge),
                pointerdown: () => { this.#hinge = this.from.value === this.to.value ? Number(this.from.value) : null; },
                keydown: () => { this.#hinge = null; }
            }
        });
        this.from = input('from');
        this.to = input('to');
        this.fill = el('span', { class: 'year-range__fill', 'aria-hidden': 'true' });
        this.output = el('output', { class: 'year-range__output', 'aria-live': 'polite' });
        mount(this.container, el('div', { class: 'year-range', role: 'group', 'aria-label': this.strings.yearRange }, [
            el('div', { class: 'year-range__track' }, [this.fill, this.from, this.to]),
            this.output
        ]));
    }

    #moved(edge) {
        const value = Number((edge === 'from' ? this.from : this.to).value);
        let from = Number(this.from.value);
        let to = Number(this.to.value);
        if (this.#hinge !== null) {
            // Both handles were on one year, so the pointer could only reach
            // the upper of the two. It pulls whichever side it goes to; the
            // other stays on that year. Without this a single year at the end
            // of the register could not be widened with the mouse at all.
            from = Math.min(this.#hinge, value);
            to = Math.max(this.#hinge, value);
        } else if (from > to) {
            // Otherwise the handles cannot cross: the moving one stops at the other.
            if (edge === 'from') from = to; else to = from;
        }
        this.#set(from, to);
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => {
            this.#timer = null;
            const [first, last] = this.extent;
            this.store.setYears(from === first && to === last ? null : [from, to]);
        }, SETTLE_MS);
    }

    #set(from, to) {
        const [first, last] = this.extent;
        const span = Math.max(1, last - first);
        for (const [input, year] of [[this.from, from], [this.to, to]]) {
            if (input.value !== String(year)) input.value = String(year);
            input.setAttribute('aria-valuetext', String(year));
        }
        this.fill.style.left = `${(from - first) / span * 100}%`;
        this.fill.style.right = `${(last - to) / span * 100}%`;
        this.output.textContent = from === to ? String(from) : `${from}–${to}`;
    }

    destroy() {
        this.cancel();
        this.container.replaceChildren();
    }
}
