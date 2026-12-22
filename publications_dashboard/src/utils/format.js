/** Small formatting and text helpers shared by the components. */

/**
 * Lowercases and strips accents, so a search for "cetin" finds "Çetin".
 *
 * Names in the register carry diacritics from a dozen transliteration systems;
 * requiring an exact match would make the search box useless for exactly the
 * names people look for.
 */
export function fold(value) {
    return String(value ?? '')
        .normalize('NFKD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
}

/** Groups thousands using the page's locale. Never for a year. */
export function formatNumber(value, locale, options) {
    return new Intl.NumberFormat(locale, options).format(value);
}

/** "1 publication", "1,995 publications". */
export function publicationCount(count, strings) {
    return `${formatNumber(count, strings.locale)} ${count === 1 ? strings.publication : strings.publications}`;
}

/**
 * A share of 0–1 as "50%" or "50 %", whichever the page's language writes.
 * Whole, except a sliver, which would otherwise read "0%".
 */
export function formatPercent(share, locale) {
    return formatNumber(share, locale, {
        style: 'percent', maximumFractionDigits: share > 0 && share < 0.01 ? 1 : 0
    });
}

/** "Holst, Birgitte" → "B. Holst", for tight axis labels. */
export function shortName(name) {
    const [surname, given = ''] = name.split(',').map(part => part.trim());
    const initials = given
        .split(/\s+/)
        .filter(Boolean)
        .map(part => `${part[0]}.`)
        .join(' ');
    return initials ? `${initials} ${surname}` : surname;
}
