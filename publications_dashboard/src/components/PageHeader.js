/**
 * What frames the dashboard: its title, the register it reads, the notes on
 * the data, and the credit.
 *
 * Drawn before the data arrives and kept if it never does; `render` fills in
 * what only the dataset can say.
 */

import { showFreshness } from '../../../shared/freshness.js';
import { el, mount } from '../utils/dom.js';
import { formatNumber } from '../utils/format.js';
import { fill } from '../utils/translations.js';

const external = (href, text, props = {}) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text, ...props });

export class PageHeader {
    #source = el('div', { class: 'header__source' });
    #sources = el('p');
    #coverage = el('p');

    /** @param {{header: HTMLElement, credit: HTMLElement}} mounts */
    constructor({ header, credit }, { strings, extra, locale }) {
        Object.assign(this, { strings, extra, locale });
        document.title = strings.title;
        mount(header, el('div', { class: 'header__bar' }, [
            el('div', { class: 'header__text' }, [
                el('p', { class: 'eyebrow', text: strings.register }),
                el('h1', { class: 'header__title', text: strings.heading }),
                el('p', { class: 'header__intro', text: strings.intro })
            ]),
            this.#source
        ]));

        const methods = el('details', { class: 'methodology' }, [
            el('summary', { text: extra.methodology }),
            el('p', { text: extra.publicationMethod }),
            this.#sources,
            this.#coverage
        ]);
        header.after(methods);
        showFreshness('publication', methods, locale, extra.refresh);

        // A new tab, because the dashboard is also embedded in an iframe on
        // zmo.de, where a same-tab link would replace it with a personal site.
        credit.append(el('p', { class: 'credit' }, [
            `${strings.credit} `, external('https://www.frederickmadore.com/', 'Frédérick Madore')
        ]));
    }

    /** @param {object} meta The dataset's own account of itself. */
    render(meta) {
        const number = value => (typeof value === 'number' ? formatNumber(value, this.locale) : value);
        // Every number on this page is a reading of someone else's list, and
        // the link is what lets a reader check one.
        if (meta.source && !this.#source.childElementCount) {
            this.#source.append(el('p', { class: 'source' }, [
                el('span', { class: 'source__label', text: this.strings.source }),
                // The scheme is noise in a caption; the link carries it.
                external(meta.source, meta.source.replace(/^https?:\/\/(www\.)?/, ''), { class: 'source__link' })
            ]));
        }
        this.#coverage.textContent = `${this.extra.missing}: ${number(meta.counts.withoutYear)} ${this.extra.undated}; `
            + `${number(meta.counts.untyped)} ${this.extra.untyped}. ${this.extra.dataset} ${meta.datasetId}.`;
        this.#sources.textContent = fill(this.strings.sourcesNote, Object.fromEntries(
            Object.entries(meta.coverage ?? {}).map(([key, value]) => [key, number(value)])));
    }
}
