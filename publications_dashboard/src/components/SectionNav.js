/**
 * A line of links to the panels, which stays at the top of the window.
 *
 * The page is a dozen panels long, and without it the only way to learn that
 * the regions map or the publication list exists is to scroll into it. The
 * link of the panel being read is marked, and brought into view when the line
 * itself is too narrow to show all of them.
 */

import { scrollCue } from '../../../shared/scroll-cue.js';
import { el } from '../utils/dom.js';

export class SectionNav {
    #links = new Map();
    #strip;
    #observer;
    #visible = new Set();
    #stopCue;

    /**
     * @param {string} label
     * @param {{section: HTMLElement, id: string, title: string}[]} entries In page order.
     */
    constructor(label, entries) {
        this.#strip = el('ul', { class: 'section-nav__list' }, entries.map(({ section, id, title }) => {
            section.id = id;
            const link = el('a', { class: 'section-nav__link', href: `#${id}`, text: title });
            this.#links.set(section, link);
            return el('li', {}, [link]);
        }));
        this.element = el('nav', { class: 'section-nav', 'aria-label': label }, [this.#strip]);
        this.#stopCue = scrollCue(this.#strip);

        // A panel is being read while it crosses a band below the top of the
        // window; the first such panel in page order is marked.
        this.#observer = new IntersectionObserver(changes => {
            for (const { target, isIntersecting } of changes) {
                if (isIntersecting) this.#visible.add(target); else this.#visible.delete(target);
            }
            this.#mark([...this.#links.keys()].find(section => this.#visible.has(section)));
        }, { rootMargin: '-15% 0px -70% 0px' });
        for (const section of this.#links.keys()) this.#observer.observe(section);
    }

    /** The panels, in page order. */
    get sections() {
        return this.#links.keys();
    }

    /** Leaves out the panels whose data did not arrive. */
    render() {
        for (const [section, link] of this.#links) link.parentElement.hidden = section.hidden;
    }

    #mark(current) {
        for (const [section, link] of this.#links) {
            if (section === current) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        }
        const link = this.#links.get(current);
        if (!link) return;
        // Not `scrollIntoView`, which would scroll the page as well.
        const strip = this.#strip.getBoundingClientRect();
        const box = link.getBoundingClientRect();
        if (box.left < strip.left || box.right > strip.right) {
            this.#strip.scrollLeft += box.left - strip.left - (strip.width - box.width) / 2;
        }
    }

    destroy() {
        this.#observer.disconnect();
        this.#stopCue();
        this.element.remove();
    }
}
