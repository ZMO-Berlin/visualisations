import { el, replaceContent } from '../../../shared/dom.js';
import { Pager } from '../../../shared/pager.js';
import { getLocale, getTranslations } from '../utils/translations.js';

/**
 * Paginated ranking of the words currently in the cloud.
 *
 * Hovering or focusing a row highlights the matching word in the cloud, through
 * the `onWordHover` / `onWordHoverEnd` callbacks; the cloud calls
 * `highlightWord` the other way. `onSelectWord` reports a chosen term.
 *
 * Each row carries its frequency twice: as a figure on the right, and as a tint
 * filling the row from the left. The cloud shows relative frequency through
 * type size, which is hard to compare across a hundred words scattered over a
 * canvas; the bars put the same quantity on one baseline, where the shape of
 * the distribution — a steep head and a long flat tail — can actually be read.
 */
export class WordList {
    /**
     * @param {string|HTMLElement} container
     * @param {object} [options]
     * @param {number} [options.wordsPerPage]
     */
    constructor(container, { wordsPerPage = 14 } = {}) {
        this.container = container instanceof HTMLElement ? container : document.getElementById(container);
        if (!this.container) throw new Error(`WordList: container "${container}" not found`);

        this.translations = getTranslations();
        this.number = new Intl.NumberFormat(getLocale());
        this.words = [];
        this.pager = new Pager({
            strings: { ...this.translations, locale: getLocale() },
            pageSize: wordsPerPage,
            onChange: () => this.renderCurrentPage()
        });

        this.onWordHover = null;
        this.onWordHoverEnd = null;
        this.onSelectWord = null;

        this.render();
    }

    render() {
        this.listElement = el('div', { class: 'word-list' });
        this.pagerElement = el('div', { class: 'word-list-pager' });
        this.container.append(el('div', { class: 'word-list-container' }, [
            el('div', { class: 'word-list-header' }, [
                el('h2', { class: 'word-list-title', text: this.translations.wordList }),
                el('p', { class: 'word-list-hint', text: this.translations.listHint })
            ]),
            this.listElement,
            this.pagerElement
        ]));
        this.bindHover();
    }

    /** One delegated listener per direction, rather than two per row on every page. */
    bindHover() {
        const report = (type, callback) => this.listElement.addEventListener(type, event => {
            const row = event.target.closest('.word-list-item');
            if (row && !row.contains(event.relatedTarget)) this[callback]?.(row.dataset.word);
        });
        report('mouseover', 'onWordHover');
        report('mouseout', 'onWordHoverEnd');
        report('focusin', 'onWordHover');
        report('focusout', 'onWordHoverEnd');
    }

    updateWords(words) {
        this.words = words;
        this.pager.reset();
        this.renderCurrentPage();
    }

    renderCurrentPage() {
        // Bars are shares of the commonest word in the whole selection, not of
        // the commonest on this page: a per-page maximum would make page four's
        // rare words look as frequent as page one's.
        const peak = this.words.reduce((most, word) => Math.max(most, word.originalSize), 0);

        replaceContent(this.listElement, ...this.pager.slice(this.words).map(word => el('button', {
            type: 'button', class: 'word-list-item', dataset: { word: word.text },
            on: { click: () => this.onSelectWord?.(word.text) }
        }, [
            // Decorative: the figure beside it says the same thing in words.
            el('span', { class: 'word-fill', style: { width: peak ? `${(word.originalSize / peak) * 100}%` : '0' } }),
            el('span', { class: 'word-rank', text: word.rank }),
            el('span', { class: 'word-text', text: word.text }),
            el('span', { class: 'word-frequency', text: this.number.format(word.originalSize) })
        ])));
        const pager = this.pager.control(this.words.length);
        replaceContent(this.pagerElement, ...(pager ? [pager] : []));
    }

    /** Highlights `word`, paging to it if it is not on the current page. */
    highlightWord(word) {
        this.clearHighlight();
        const index = this.words.findIndex(candidate => candidate.text === word);
        if (index === -1) return;
        if (this.pager.show(index)) this.renderCurrentPage();
        const row = [...this.listElement.children].find(node => node.dataset.word === word);
        row?.classList.add('highlighted');
        // Scrolls the list only. `scrollIntoView` would also move the page
        // under the pointer that is hovering over the cloud.
        if (row) {
            const list = this.listElement.getBoundingClientRect();
            const box = row.getBoundingClientRect();
            if (box.top < list.top) this.listElement.scrollTop -= list.top - box.top;
            else if (box.bottom > list.bottom) this.listElement.scrollTop += box.bottom - list.bottom;
        }
    }

    clearHighlight() {
        this.listElement.querySelector('.highlighted')?.classList.remove('highlighted');
    }

    destroy() {
        this.onWordHover = this.onWordHoverEnd = this.onSelectWord = null;
        this.container.replaceChildren();
    }
}
