/**
 * "Explore patterns": a stack of closed sections, each drawn when it is opened
 * and redrawn on every filter change while it stays open.
 *
 * What is in them is defined elsewhere — RegisterSections, EnrichedSections and
 * ExtraSections — as `{ key, title, available?(), render(body, context),
 * reset?(), destroy?() }`. A section stays hidden while the data it needs is
 * absent, and one that fails says so without taking the others along. Each is
 * given a `redraw()` for its own controls to call.
 */

import { el } from '../utils/dom.js';

export class Analysis {
    #sections = new Map();
    #context = null;

    /**
     * @param {HTMLElement} container
     * @param {{guard: import('../utils/guard.js').Guard, sections: object[]}} deps
     */
    constructor(container, { guard, sections }) {
        this.container = container;
        this.guard = guard;
        for (const section of sections) {
            const body = el('div');
            const details = el('details', {
                class: 'analysis-section', hidden: true,
                on: { toggle: () => { if (details.open) this.#draw(section); } }
            }, [el('summary', { text: section.title }), body]);
            section.redraw = () => this.#draw(section);
            // `container` is what the guard hides if the section fails.
            this.#sections.set(section, { details, container: body });
            container.append(details);
        }
    }

    #draw(section) {
        const view = this.#sections.get(section);
        if (this.#context) this.guard.run(view, () => section.render(view.container, this.#context));
    }

    /**
     * @param {object[]} records The publications every filter leaves.
     * @param {object[]} all The whole register.
     * @param {object} filters
     */
    render(records, all, filters) {
        this.#context = { records, all, filters };
        for (const [section, { details }] of this.#sections) {
            section.reset?.();
            details.hidden = !(section.available?.() ?? true);
            if (details.open && !details.hidden) this.#draw(section);
        }
    }

    destroy() {
        for (const section of this.#sections.keys()) section.destroy?.();
        this.container.replaceChildren();
    }
}
