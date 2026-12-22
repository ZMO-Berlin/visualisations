/**
 * The command bar: search, year range, the active filters, and what they leave.
 *
 * This was three stacked blocks — a strip of three big headline figures, then a
 * row of controls, then a row of chips — each in its own bordered box, together
 * taking a third of the screen before a single chart. They are one panel now,
 * and the figures have shrunk to a line of text beside the chips, because that
 * is what they are for: "214 of 1,962" is a reading of the filter, so it
 * belongs next to the filter rather than above it in 28px type.
 *
 * Document types and venues are also chosen by clicking their charts; the chips
 * are what makes every choice, from wherever it was made, visible and undoable
 * from one place.
 *
 * The search box suggests as it types. Free text searches everything and is
 * what the box does on its own, but a reader looking for an author is usually
 * after *that author* rather than the string — and the charts, which is where
 * an author filter otherwise comes from, only rank the busiest sixty. Accepting
 * a suggestion applies the real filter, so someone with two publications is
 * reachable by name.
 *
 * The controls are built once and then only updated, never rebuilt. Moving a
 * focused element in the DOM blurs it, so re-rendering this bar from scratch on
 * every state change threw the caret out of the search box after the first
 * character it debounced — the reader had to type faster than the debounce to
 * get a second one in. Reusing the input node is not enough on its own: it was
 * being reparented into a fresh wrapper each time, which is a move.
 */

import { el, mount, replaceContent } from '../utils/dom.js';
import { countActive, parseVenueKey, venueKey } from '../store/filters.js';
import { countValues } from '../utils/aggregate.js';
import { fold, formatNumber } from '../utils/format.js';
import { translateType } from '../utils/translations.js';

const SEARCH_DEBOUNCE_MS = 180;

/** Below this, a query matches too much of the register to be a suggestion. */
const MIN_QUERY = 2;

/** Suggestions offered at once. */
const MAX_SUGGESTIONS = 8;

export class FilterBar {
    #searchTimer = null;
    /** The search as this bar last sent it to the store. */
    #sent = null;
    #searchInput = null;
    #controlsRow = null;
    #chipsRow = null;
    #countsSlot = null;
    #clearButton = null;
    /** `{ from, to }` once the dataset's year span is known. */
    #yearSelects = null;
    #extent = null;
    /** `[{ value, kind, count, folded }]`, built once from the whole dataset. */
    #index = null;
    #listbox = null;
    /** The entries currently offered, parallel to `#options`. */
    #shown = [];
    #options = [];
    #active = -1;
    #onDocumentPointerDown = null;

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {object} deps.strings
     * @param {import('../store/AppStore.js').AppStore} deps.store
     */
    constructor(container, { strings, store, labels = {} }) {
        this.container = container;
        this.strings = strings;
        this.store = store;
        // How a theme id, language code or access value reads in a chip.
        this.labels = labels;
        // Eagerly, not on first render: the counts slot below has to exist
        // before `Summary` can be constructed against it, and the whole point
        // of the merge is that the counts live inside this panel.
        this.#buildShell();
    }

    /**
     * Where the filtered figures are written.
     *
     * Handing out a node rather than counting here keeps this component about
     * the filters and `Summary` about what they leave.
     */
    get countsSlot() {
        return this.#countsSlot;
    }

    render(state, extent) {
        const { filters } = state;

        this.#build(extent);
        this.#buildIndex(state.publications);

        // Not written back while the reader is in the box and the store has
        // only what they typed: they are ahead of the debounced state by up to
        // one word, which would be lost. A search from anywhere else — the
        // back button, a chip — is written whoever has the focus.
        if (document.activeElement !== this.#searchInput || filters.search !== this.#sent) {
            this.#searchInput.value = filters.search;
            this.#sent = filters.search;
        }

        if (this.#yearSelects) {
            this.#yearSelects.from.value = filters.years ? String(filters.years[0]) : '';
            this.#yearSelects.to.value = filters.years ? String(filters.years[1]) : '';
        }

        this.#clearButton.disabled = countActive(filters) === 0;

        const chips = this.chips(filters);
        replaceContent(this.#chipsRow, ...chips);
        this.#chipsRow.hidden = chips.length === 0;
    }

    /**
     * The parts that do not depend on the data: everything but the year range.
     *
     * Built once, in the constructor, and then only ever updated. Moving a
     * focused element in the DOM blurs it, so re-rendering this bar from
     * scratch on every state change threw the caret out of the search box after
     * the first character it debounced.
     */
    #buildShell() {
        this.#searchInput = el('input', {
            class: 'control__input',
            type: 'search',
            placeholder: this.strings.search,
            'aria-label': this.strings.search,
            // The combobox pattern, so the suggestions are announced rather
            // than being a visual-only affordance. `list` is deliberately
            // absent: a native <datalist> cannot carry the count, the kind,
            // or the click that applies a filter instead of a text search.
            role: 'combobox',
            'aria-autocomplete': 'list',
            'aria-expanded': 'false',
            'aria-controls': 'search-suggestions',
            autocomplete: 'off',
            on: {
                input: event => {
                    const { value } = event.target;
                    clearTimeout(this.#searchTimer);
                    this.#searchTimer = setTimeout(() => {
                        this.#sent = value;
                        this.store.setSearch(value);
                    }, SEARCH_DEBOUNCE_MS);
                    // Not debounced: a suggestion list that lagged the caret
                    // by a fifth of a second would be read as broken.
                    this.#suggest(value);
                },
                keydown: event => this.#onKeyDown(event),
                focus: event => this.#suggest(event.target.value)
            }
        });

        this.#listbox = el('ul', {
            id: 'search-suggestions',
            class: 'suggestions',
            role: 'listbox',
            'aria-label': this.strings.suggestions,
            hidden: true
        });

        this.#clearButton = el('button', {
            class: 'button button--ghost',
            type: 'button',
            text: this.strings.clearFilters,
            on: { click: () => this.clear() }
        });

        this.#controlsRow = el('div', { class: 'command__row' }, [
            // Positioned, so the listbox can hang under the input rather
            // than pushing the rest of the dashboard down as it opens.
            el('div', { class: 'control control--grow control--combobox' }, [
                el('span', { class: 'control__icon', 'aria-hidden': 'true', text: '⌕' }),
                this.#searchInput,
                this.#listbox
            ]),
            this.#clearButton
        ]);

        this.#chipsRow = el('div', {
            class: 'chips',
            role: 'list',
            'aria-label': this.strings.activeFilters,
            hidden: true
        });

        // Written by `Summary`, which is constructed against this node.
        this.#countsSlot = el('div', { class: 'command__counts' });

        mount(this.container, el('div', { class: 'command' }, [
            this.#controlsRow,
            el('div', { class: 'command__meta' }, [this.#chipsRow, this.#countsSlot])
        ]));

        // A press anywhere else dismisses the list. `pointerdown` rather
        // than `click` so it closes on the way down, and capture so a
        // handler that stops propagation cannot leave it stuck open.
        this.#onDocumentPointerDown = event => {
            if (!this.#controlsRow.contains(event.target)) {
                this.#closeSuggestions();
            }
        };
        document.addEventListener('pointerdown', this.#onDocumentPointerDown, true);
    }

    /**
     * The year range, which cannot be built until the data says what it is.
     *
     * The options are the whole dataset's span, which never changes once the
     * data has loaded, so the selects are built the first time it is known and
     * then left alone. `extent` is null only when no record carries a year.
     */
    #build(extent) {
        if (!extent || this.#yearSelects) {
            return;
        }

        this.#extent = extent;
        this.#yearSelects = {
            from: this.#yearSelect('from'),
            to: this.#yearSelect('to')
        };

        // Before the button, so the row reads search · from · to · clear.
        this.#clearButton.before(
            this.#yearControl('from', this.#yearSelects.from),
            this.#yearControl('to', this.#yearSelects.to)
        );
    }

    /** A year select with its edge named beside it rather than inside it. */
    #yearControl(edge, select) {
        return el('div', { class: 'control control--year' }, [
            el('span', { class: 'control__tag', text: this.strings[edge] }),
            select
        ]);
    }

    // ---------------------------------------------------------- autocomplete

    /**
     * Every author, journal and publisher in the register, with how often each
     * appears and its folded form.
     *
     * Built once from the whole dataset — around 1,500 entries — so a keystroke
     * costs one pass over an array rather than a re-count of 2,000 records.
     * Folding here rather than per keystroke is the same trade the search
     * haystack makes.
     */
    #buildIndex(publications) {
        if (this.#index || !publications?.length) {
            return;
        }

        const kinds = [
            ['author', record => record.authors],
            ['journal', record => record.journal],
            ['publisher', record => record.publisher]
        ];

        this.#index = kinds.flatMap(([kind, accessor]) =>
            [...countValues(publications, accessor)].map(([value, count]) => ({
                value, kind, count, folded: fold(value)
            }))
        );
    }

    /**
     * The best matches for what has been typed.
     *
     * Ranked by where the match falls before how common the entry is: someone
     * typing "brill" wants the publisher Brill above a journal that merely
     * contains the word, however many more publications the journal has.
     */
    #matches(query) {
        const needle = fold(query.trim());
        if (needle.length < MIN_QUERY || !this.#index) {
            return [];
        }

        return this.#index
            .map(entry => ({ entry, at: entry.folded.indexOf(needle) }))
            .filter(({ at }) => at !== -1)
            .sort((a, b) => a.at - b.at
                || b.entry.count - a.entry.count
                || a.entry.value.localeCompare(b.entry.value))
            .slice(0, MAX_SUGGESTIONS)
            .map(({ entry }) => entry);
    }

    #suggest(query) {
        const matches = this.#matches(query);
        if (!matches.length) {
            this.#closeSuggestions();
            return;
        }

        const kindLabel = {
            author: this.strings.kindAuthor,
            journal: this.strings.kindJournal,
            publisher: this.strings.kindPublisher
        };

        this.#active = -1;
        this.#shown = matches;
        this.#options = matches.map((entry, index) => el('li', {
            id: `suggestion-${index}`,
            class: 'suggestion',
            role: 'option',
            'aria-selected': 'false',
            on: {
                // `mousedown` would blur the input before the click landed, and
                // the blur is what closes the list — so the click never
                // arrived. Preventing the default keeps focus in the box.
                mousedown: event => event.preventDefault(),
                click: () => this.#accept(entry)
            }
        }, [
            el('span', { class: 'suggestion__value', text: entry.value }),
            el('span', { class: 'suggestion__count', text: formatNumber(entry.count, this.strings.locale) }),
            el('span', { class: 'suggestion__kind', text: kindLabel[entry.kind] })
        ]));

        this.#listbox.replaceChildren(...this.#options);
        this.#listbox.hidden = false;
        this.#searchInput.setAttribute('aria-expanded', 'true');
        this.#searchInput.removeAttribute('aria-activedescendant');
    }

    #closeSuggestions() {
        if (!this.#listbox) {
            return;
        }
        this.#listbox.hidden = true;
        this.#listbox.replaceChildren();
        this.#options = [];
        this.#shown = [];
        this.#active = -1;
        this.#searchInput?.setAttribute('aria-expanded', 'false');
        this.#searchInput?.removeAttribute('aria-activedescendant');
    }

    /** Highlights one option, wrapping at both ends. */
    #moveActive(step) {
        if (!this.#options.length) {
            return;
        }

        const count = this.#options.length;
        this.#active = this.#active === -1 && step < 0
            ? count - 1
            : (this.#active + step + count) % count;

        this.#options.forEach((option, index) => {
            const on = index === this.#active;
            option.classList.toggle('suggestion--active', on);
            option.setAttribute('aria-selected', String(on));
        });
        this.#options[this.#active].scrollIntoView({ block: 'nearest' });
        this.#searchInput.setAttribute('aria-activedescendant', `suggestion-${this.#active}`);
    }

    /**
     * Turns a suggestion into the filter it stands for.
     *
     * The typed text is dropped rather than kept alongside it: "freitag" as
     * free text and the author Freitag as a filter would intersect to almost
     * the same set, and leaving both would put two chips on screen for one
     * choice the reader made once.
     */
    #accept(entry) {
        clearTimeout(this.#searchTimer);
        this.#searchInput.value = '';
        this.#closeSuggestions();
        this.store.choose(entry.kind === 'author' ? 'author' : 'venue', entry.kind === 'author' ? entry.value : venueKey(entry.kind, entry.value));

        this.#searchInput.focus();
    }

    #onKeyDown(event) {
        const open = this.#options.length > 0;

        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                if (open) {
                    this.#moveActive(1);
                } else {
                    this.#suggest(this.#searchInput.value);
                }
                break;

            case 'ArrowUp':
                if (open) {
                    event.preventDefault();
                    this.#moveActive(-1);
                }
                break;

            case 'Enter':
                // With nothing highlighted, Enter means "search for what I
                // typed" — which the debounce is already doing — so the list is
                // only dismissed.
                if (open && this.#active !== -1) {
                    event.preventDefault();
                    this.#accept(this.#shown[this.#active]);
                } else {
                    this.#closeSuggestions();
                }
                break;

            case 'Escape':
                if (open) {
                    event.preventDefault();
                    this.#closeSuggestions();
                }
                break;

            default:
                break;
        }
    }

    #yearSelect(edge) {
        const [first, last] = this.#extent;
        const years = [];
        for (let year = last; year >= first; year -= 1) {
            years.push(year);
        }

        return el('select', {
            class: 'control__select',
            'aria-label': this.strings[edge],
            on: {
                change: event => {
                    const value = event.target.value ? Number(event.target.value) : null;
                    const range = this.store.getState().filters.years ?? [first, last];
                    const next = edge === 'from' ? [value ?? first, range[1]] : [range[0], value ?? last];
                    // Back to the full span means no year filter at all, so the
                    // chip disappears instead of showing a range that excludes
                    // nothing.
                    this.store.setYears(next[0] === first && next[1] === last ? null : next);
                }
            }
        }, [
            // The edge is named by the tag beside the control now, so the empty
            // option says what choosing it means rather than repeating "From".
            el('option', { value: '', text: this.strings.anyYear }),
            ...years.map(year => el('option', { value: String(year), text: String(year) }))
        ]);
    }

    /** Every filter, including a search still being typed, back to none. */
    clear() {
        this.cancel();
        this.#searchInput.value = '';
        this.store.clearFilters();
    }

    /** Drops a search not yet sent: the filters are being replaced from elsewhere. */
    cancel() {
        clearTimeout(this.#searchTimer);
        this.#sent = null;
        this.#closeSuggestions();
    }

    /**
     * Back to the bar. Focus goes to the panel, not the search box: focusing an
     * input would open the keyboard on a phone, over the bar just scrolled to.
     */
    reveal() {
        this.container.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        this.container.setAttribute('tabindex', '-1');
        this.container.focus({ preventScroll: true });
    }

    /**
     * One removable chip per active filter.
     *
     * Built afresh on every call, so the sticky summary (`FilterDock`) can show
     * its own set beside this bar's.
     */
    chips(filters) {
        return this.describe(filters).map(({ label, remove }) => el('span', { class: 'chip', role: 'listitem' }, [
            el('span', { class: 'chip__label', title: label, text: label }),
            el('button', {
                class: 'chip__remove',
                type: 'button',
                'aria-label': `${this.strings.removeFilter}: ${label}`,
                text: '×',
                on: { click: remove }
            })
        ]));
    }

    /**
     * Every active filter in words, with what undoes it. A saved chart is
     * headed with the same words.
     *
     * @returns {{label: string, remove: () => void}[]}
     */
    describe(filters) {
        const active = [];
        const add = (label, remove) => active.push({ label, remove });

        if (filters.search.trim()) {
            add(`“${filters.search.trim()}”`, () => {
                this.#searchInput.value = '';
                this.store.setSearch('');
            });
        }

        if (filters.years) {
            const [from, to] = filters.years;
            add(from === to ? String(from) : `${from}–${to}`, () => this.store.setYears(null));
        }

        for (const type of filters.type) {
            add(type ? translateType(this.strings, type) : this.strings.untyped,
                () => this.store.toggle('type', type));
        }

        for (const author of filters.author) {
            add(author, () => this.store.toggle('author', author));
        }

        for (const key of filters.venue) {
            add(parseVenueKey(key).value, () => this.store.toggle('venue', key));
        }

        const named = [['theme', this.strings.chipTheme], ['region', this.strings.chipRegion], ['place', this.strings.chipPlace],
            ['gnd', this.strings.chipSubject], ['lang', this.strings.chipLanguage], ['access', this.strings.chipAccess]];
        for (const [dimension, prefix] of named) {
            for (const value of filters[dimension]) {
                const label = this.labels[dimension]?.(value) ?? value;
                add(`${prefix}: ${label}`, () => this.store.toggle(dimension, value));
            }
        }

        return active;
    }

    destroy() {
        clearTimeout(this.#searchTimer);
        if (this.#onDocumentPointerDown) {
            // Registered on `document`, so it outlives this element unless it
            // is taken off explicitly — and it closes over the whole component.
            document.removeEventListener('pointerdown', this.#onDocumentPointerDown, true);
            this.#onDocumentPointerDown = null;
        }
        this.#searchInput = null;
        this.#controlsRow = null;
        this.#chipsRow = null;
        this.#countsSlot = null;
        this.#clearButton = null;
        this.#yearSelects = null;
        this.#listbox = null;
        this.#options = [];
        this.#shown = [];
        this.#index = null;
        this.container.replaceChildren();
    }
}
