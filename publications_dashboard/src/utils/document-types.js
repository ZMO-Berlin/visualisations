/**
 * Document types as the page shows them: named, ordered, and coloured.
 *
 * Built once from the whole register and then kept: a colour has to follow the
 * document type, not its rank within whatever the reader has filtered to.
 */

import { countValues, topKeysWithOther } from './aggregate.js';
import { translateType } from './translations.js';

/**
 * The key a publication with no document type is counted under.
 *
 * Empty string rather than a sentinel because it is also the *filter* value:
 * `filters.type.has(record.type ?? '')` is what makes "No document type"
 * selectable like any other type.
 */
export const UNTYPED = '';

/** The stacked timeline's bucket for the types without a colour of their own. */
export const OTHER_TYPES = '__other__';

/**
 * Type counts, with the untyped records under their own key.
 *
 * `countValues` drops empty keys, which is right for a missing journal name but
 * wrong here: "no document type" is an answer a reader can act on, not an
 * absence to hide.
 */
export function countTypes(records) {
    const counts = countValues(records, record => record.type);
    const untyped = records.filter(record => !record.type).length;
    if (untyped) counts.set(UNTYPED, untyped);
    return counts;
}

export class DocumentTypes {
    #types = { order: [], folded: [], keyOf: key => key };

    /** @param {{strings: object, limit: number}} deps `limit`: types drawn as their own series. */
    constructor({ strings, limit }) {
        this.strings = strings;
        this.limit = limit;
    }

    /** Ranks the types by the whole register, the first time it is given one. */
    learn(publications) {
        if (!this.#types.order.length) {
            this.#types = topKeysWithOther(countTypes(publications), this.limit, OTHER_TYPES);
        }
    }

    /** The series of the timeline, the largest type first and the bucket last. */
    get order() {
        return this.#types.order;
    }

    /** The real types in the bucket. */
    get folded() {
        return this.#types.folded;
    }

    /** The series a record belongs to. */
    seriesOf = record => this.#types.keyOf(record.type || UNTYPED);

    label = key => {
        if (key === OTHER_TYPES) return this.strings.otherTypes;
        return key ? translateType(this.strings, key) : this.strings.untyped;
    };

    /** The class that colours a type; everything in the bucket shares its grey. */
    seriesClass = key => {
        const index = this.order.indexOf(this.#types.keyOf(key));
        return index === -1 || this.order[index] === OTHER_TYPES ? 'type-other' : `type-${index + 1}`;
    };

    /**
     * Which series read as selected.
     *
     * The filter holds real document types, so the bucket has to be derived:
     * it is on only when every type inside it is.
     */
    selection(selected) {
        const all = this.folded.length && this.folded.every(key => selected.has(key));
        return new Set(all ? [...selected, OTHER_TYPES] : selected);
    }
}
