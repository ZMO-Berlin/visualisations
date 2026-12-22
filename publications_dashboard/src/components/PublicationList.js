/**
 * The publications behind the charts, newest first.
 *
 * A filter that produces a surprising bar is only checkable if you can see
 * which records made it, so the list is not an extra: it is what makes the
 * charts falsifiable. It pages rather than growing, so the DOM holds twenty
 * entries whatever the filter selects — the unfiltered register is ~2,000.
 */

import { el, mount } from '../utils/dom.js';
import { formatNumber } from '../utils/format.js';
import { accessOf } from '../store/filters.js';
import { Pager } from '../../../shared/pager.js';
import { roving } from '../../../shared/roving.js';
import { recordTitle, titleLang } from '../utils/records.js';

/** Places or subject headings shown on one entry; a few records name a dozen. */
const MAX_TAGS = 5;

export class PublicationList {
    #records = [];

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {(key: string) => string} deps.formatLabel Document type, translated.
     * @param {object} deps.enrichment Optional lookups from the enrichment
     *   layers: `person(name)` → zmo.de profile or undefined, `themeLabel(id)`,
     *   `themeSlot(id)`, `languageName(code)`, `onTheme(id)`.
     */
    constructor(container, { settings, strings, locale, formatLabel, enrichment = {} }) {
        this.container = container;
        this.strings = strings;
        this.locale = locale;
        this.formatLabel = formatLabel;
        this.enrichment = enrichment;
        this.pager = new Pager({
            strings,
            pageSize: settings.list.pageSize,
            onChange: () => this.#draw()
        });
    }

    /** @param {object[]} records Filtered, unsorted. */
    render(records) {
        // `?? ''` is not defensive padding: the register contains at least one
        // stub with no title at all, and `undefined.localeCompare` would take
        // the whole dashboard down for one bad row.
        this.#records = [...records].sort(
            (a, b) => (b.year ?? 0) - (a.year ?? 0) || (a.title ?? '').localeCompare(b.title ?? '')
        );
        this.#draw();
    }

    /** A new filter means a new list; showing page 4 of the old one would mislead. */
    resetPaging() {
        this.pager.reset();
    }

    #draw() {
        if (!this.#records.length) {
            mount(this.container, el('p', { class: 'empty', text: this.strings.noResults }));
            return;
        }

        const page = this.pager.slice(this.#records);

        mount(this.container, el('div', {}, [
            el('p', {
                class: 'list__count',
                text: `${formatNumber(this.#records.length, this.locale)} ${this.strings.publications}`
            }),
            el('ol', { class: 'list' }, page.map(record => this.#item(record))),
            this.pager.control(this.#records.length)
        ]));
    }

    /**
     * One record: the year in its own column, then the type, the title and who
     * published it where.
     *
     * The year is pulled out to the left rather than left at the end of the
     * citation line, because the list is sorted by it — a column of years is
     * the scale the reader is scrolling along. The type is only written: the
     * one coloured square in an entry is its theme's.
     */
    #item(record) {
        const venue = record.journal || record.publisher || record.series;
        const authors = this.#authors(record.authors ?? []);

        return el('li', { class: 'list__item' }, [
            el('span', { class: 'list__year', text: record.year ?? '—' }),
            el('div', { class: 'list__body' }, [
                record.type && el('p', { class: 'list__type', text: this.formatLabel(record.type) }),
                el('a', {
                    class: 'list__title',
                    href: record.url,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    title: this.strings.openOnZmo,
                    lang: titleLang(record),
                    text: recordTitle(record)
                }),
                (authors.length || venue) && el('p', { class: 'list__meta' }, [
                    ...authors,
                    authors.length && venue && ' · ',
                    venue && el('span', { class: 'list__venue', text: venue })
                ]),
                ...this.#tags(record)
            ])
        ]);
    }

    /** Names, each linked to its zmo.de page when one was matched. */
    #authors(names) {
        const parts = [];
        names.forEach((name, index) => {
            if (index) parts.push('; ');
            const person = this.enrichment.person?.(name);
            parts.push(person
                ? el('a', {
                    class: 'list__author', href: person.url, target: '_blank', rel: 'noopener noreferrer',
                    title: `${this.strings.zmoProfile}${person.position ? ` — ${person.position}` : ''}`,
                    text: name
                })
                : name);
        });
        return parts;
    }

    /**
     * Two rows, because the tags are of two kinds: what a catalogue records
     * about the publication — its DOI, a free copy, its OpenAlex record, a
     * librarian's subject headings — and what was worked out for this page
     * from its title and abstract, and may be wrong.
     */
    #tags(record) {
        const { themeLabel, themeSlot, languageName, onTheme, placeLabel, onPlace, headingLabel, onHeading } = this.enrichment;
        const open = accessOf(record) === 'open';
        const link = (href, text, modifier = '') => el('a', {
            class: `tag tag--link${modifier}`, href, target: '_blank', rel: 'noopener noreferrer', text
        });
        const filter = (text, kind, onClick, children = [text]) => el('button', {
            type: 'button', class: 'tag tag--filter', title: `${kind}: ${text}`, on: { click: onClick }
        }, children);
        const label = text => el('span', { class: 'tag__label', text });

        const recorded = [
            record.doi && link(`https://doi.org/${record.doi}`, `DOI ${record.doi}`),
            open && (record.oaUrl
                ? link(record.oaUrl, this.strings.freeToRead, ' tag--open')
                : el('span', { class: 'tag tag--open', text: this.strings.freeToRead })),
            record.openalex && link(`https://openalex.org/${record.openalex}`, this.strings.openalexRecord),
            ...(headingLabel ? (record.gnd ?? []).slice(0, MAX_TAGS).map(id => {
                const text = headingLabel(id);
                return filter(text, this.strings.chipSubject, () => onHeading(id), [label(text)]);
            }) : [])
        ].filter(Boolean);
        const derived = [
            record.theme && themeLabel && filter(themeLabel(record.theme), this.strings.chipTheme, () => onTheme(record.theme), [
                el('span', { class: `legend-swatch series-${themeSlot(record.theme)}`, 'aria-hidden': 'true' }),
                label(themeLabel(record.theme))
            ]),
            ...(placeLabel ? (record.places ?? []).slice(0, MAX_TAGS).map(id => filter(placeLabel(id), this.strings.chipPlace, () => onPlace(id))) : []),
            record.lang && languageName && el('span', { class: 'tag', title: this.strings.chipLanguage, text: languageName(record.lang) })
        ].filter(Boolean);

        const row = (heading, hint, tags) => {
            if (!tags.length) return null;
            const node = el('div', { class: 'list__tags', role: 'toolbar', 'aria-label': heading }, [
                el('span', { class: 'list__tags-heading', title: hint, text: heading }), ...tags
            ]);
            roving(node, 'a, button');
            return node;
        };
        return [
            row(this.strings.tagsRecorded, this.strings.tagsRecordedHint, recorded),
            row(this.strings.tagsDerived, this.strings.tagsDerivedHint, derived)
        ];
    }

    destroy() {
        this.container.replaceChildren();
    }
}
