import { el } from '../../../shared/dom.js';
import { getLocale, getTranslations } from '../utils/translations.js';

/** Distance between the pointer and the label. */
const MARGIN = 10;

/**
 * Floating label showing a word's rank and frequency on hover.
 *
 * One element, reused, and a child of `<body>` so the cloud's
 * `overflow: hidden` never clips it. It is `position: fixed`, so it is placed
 * with the pointer's position in the window, not in the page: the two differ
 * as soon as the page is scrolled.
 */
export class Tooltip {
    constructor() {
        this.translations = getTranslations();
        this.number = new Intl.NumberFormat(getLocale());
        // The page ships an empty `#tooltip`; a host page without one gets it here.
        this.element = document.getElementById('tooltip') ?? el('div', { id: 'tooltip', role: 'tooltip' });
        if (!this.element.isConnected) document.body.append(this.element);
    }

    show({ clientX, clientY }, { text, originalSize, rank }) {
        this.element.replaceChildren(el('div', { class: 'tooltip-content' }, [
            Tooltip.row(`#${rank}`, text),
            Tooltip.row(`${this.translations.frequency}:`, this.number.format(originalSize))
        ]));

        // Measured once the content is in place, then flipped towards
        // whichever side of the pointer has room.
        const { offsetWidth: width, offsetHeight: height } = this.element;
        let left = clientX + MARGIN;
        let top = clientY - height - MARGIN;
        if (left + width > window.innerWidth) left = clientX - width - MARGIN;
        if (top < 0) top = clientY + MARGIN;

        this.element.style.left = `${Math.max(left, 0)}px`;
        this.element.style.top = `${top}px`;
        this.element.classList.add('visible');
    }

    hide() {
        this.element.classList.remove('visible');
    }

    static row(label, value) {
        return el('div', { class: 'tooltip-row' }, [el('span', { text: label }), ' ', el('strong', { text: value })]);
    }

    destroy() {
        this.element.remove();
    }
}
