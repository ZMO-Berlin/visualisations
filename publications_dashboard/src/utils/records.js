/** How a publication is named, wherever one is listed. */

/** Title and subtitle, or the slug of the one record that has neither. */
export function recordTitle(record) {
    return [record.title, record.subtitle].filter(Boolean).join(': ') || record.slug;
}

/**
 * The `lang` attribute for a title, so a screen reader reads a French one in
 * French — or null where it is not known.
 *
 * Book reviews are left out: their title is the reviewed book's, and the
 * language recorded is the review's.
 */
export function titleLang(record) {
    return record.lang && record.lang !== 'und' && record.type !== 'Book reviews' ? record.lang : null;
}
