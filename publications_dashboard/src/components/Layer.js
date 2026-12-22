/**
 * Data a section needs but the page does not load at the start.
 *
 * Fetched the first time a section is opened, then kept. While it is on its
 * way the section says so, and if it does not arrive it offers another try.
 */

import { el, mount } from '../utils/dom.js';

export class Layer {
    #load;
    #strings;
    #loaded = false;
    #value;
    /** Section body → the drawing it is waiting to make. */
    #waiting = new Map();

    /**
     * @param {() => Promise<any>} load
     * @param {{loadingLayer: string, layerError: string, retry: string}} strings
     */
    constructor(load, strings) {
        this.#load = load;
        this.#strings = strings;
    }

    /**
     * Draws `draw(data)` into `body`, now or once the data is in. Asked again
     * before then — the filters changed — only the latest drawing is made.
     */
    use(body, draw) {
        if (this.#loaded) {
            draw(this.#value);
            return;
        }
        const first = !this.#waiting.has(body);
        this.#waiting.set(body, draw);
        if (first) this.#fetchFor(body);
    }

    async #fetchFor(body) {
        mount(body, el('p', { class: 'view-status', text: this.#strings.loadingLayer }));
        try {
            this.#value = await this.#load();
            this.#loaded = true;
            this.#waiting.get(body)(this.#value);
        } catch (error) {
            console.error(error);
            const latest = this.#waiting.get(body);
            mount(body, el('div', {}, [
                el('p', { text: this.#strings.layerError }),
                el('button', {
                    type: 'button', class: 'button', text: this.#strings.retry,
                    on: { click: () => this.use(body, latest) }
                })
            ]));
        } finally {
            this.#waiting.delete(body);
        }
    }
}
