import { el } from '../utils/dom.js';
import { recordTitle, titleLang } from '../utils/records.js';

/** The publications behind a figure, each linked to its page on zmo.de. */
export function sourceList(records) {
    return el('ul', {}, records.map(record => el('li', {}, [
        record.year && `${record.year} · `,
        el('a', {
            href: record.url, target: '_blank', rel: 'noopener noreferrer',
            lang: titleLang(record), text: recordTitle(record)
        })
    ])));
}
