/**
 * Keeps one view's failure to itself, and lets that view come back.
 *
 * A view that throws is hidden and a line in its place says so; the next
 * render that succeeds shows it again. The view's own elements are never
 * touched: several components build their frame once and draw into it for the
 * life of the page, and replacing that frame with an error message — which is
 * what this used to do — left them drawing into elements no longer on the page.
 */

import { el } from './dom.js';

export class Guard {
    #notes = new WeakMap();

    /** @param {string} message What the reader is told in place of the view. */
    constructor(message) {
        this.message = message;
    }

    /**
     * @param {{container: HTMLElement, invalidate?: () => void}} view
     *   `invalidate` is called after a failure, for a view that skips a render
     *   when its data has not changed: what it last drew is not on screen.
     * @param {() => void} draw
     */
    run(view, draw) {
        const note = this.#notes.get(view);
        // Shown before drawing, not after: a view that measures its container
        // would otherwise find it zero pixels wide.
        if (note) view.container.hidden = false;
        try {
            draw();
            note?.remove();
            this.#notes.delete(view);
        } catch (error) {
            console.error(error);
            view.invalidate?.();
            view.container.hidden = true;
            if (note) return;
            const message = el('p', { class: 'view-status', role: 'status', text: this.message });
            view.container.before(message);
            this.#notes.set(view, message);
        }
    }
}
