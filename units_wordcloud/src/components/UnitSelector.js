import { el } from '../../../shared/dom.js';
import { scrollCue } from '../../../shared/scroll-cue.js';
import { getTranslations } from '../utils/translations.js';

/**
 * Segmented control for choosing which research unit's frequencies to show:
 * all four options in sight, where a `<select>` would hide three of them.
 *
 * Built as a radio group rather than as buttons with `aria-pressed`, because
 * that is what it is: one choice out of four, exactly one of which is always
 * active. That brings the expected keyboard behaviour with it — the group is a
 * single tab stop and the arrow keys choose within it.
 */
export class UnitSelector {
    #value = null;

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {import('../config/ConfigManager.js').ConfigManager} deps.config
     * @param {(unit: string) => void} deps.onChange
     */
    constructor(container, { config, onChange }) {
        const translations = getTranslations();
        this.onChange = onChange;
        this.buttons = config.getUnits().map(({ value, label, labelKey }) => el('button', {
            type: 'button', class: 'segmented__option', role: 'radio', 'aria-checked': 'false', tabindex: '-1',
            dataset: { value }, text: labelKey ? translations[labelKey] : label,
            on: { click: () => this.select(value) }
        }));
        this.group = el('div', {
            class: 'segmented', id: 'unitSelector', role: 'radiogroup', 'aria-labelledby': 'unit-selector-label',
            on: { keydown: event => this.#handleKey(event) }
        }, this.buttons);
        container.append(el('div', { class: 'field' }, [
            el('span', { class: 'field__label', id: 'unit-selector-label', text: translations.selectUnit }),
            this.group
        ]));
        // On a phone the group scrolls sideways; the faded edge says so.
        this.stopCue = scrollCue(this.group);
        this.setValue(config.get('data.defaultGroup'));
    }

    /**
     * Arrow keys move the selection, as the radio-group pattern requires: in a
     * radio group the arrows *choose*, they do not merely move focus.
     */
    #handleKey(event) {
        const current = this.buttons.findIndex(button => button.dataset.value === this.#value);
        const target = {
            ArrowRight: current + 1, ArrowDown: current + 1, ArrowLeft: current - 1, ArrowUp: current - 1,
            Home: 0, End: this.buttons.length - 1
        }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        const button = this.buttons[(target + this.buttons.length) % this.buttons.length];
        this.select(button.dataset.value);
        button.focus();
    }

    /** A choice made by the reader: updates the control *and* notifies. */
    select(value) {
        if (value === this.#value) return;
        this.setValue(value);
        this.onChange(value);
    }

    getValue() {
        return this.#value;
    }

    /**
     * Updates the control to reflect external state, without notifying: this is
     * called from the store subscription, and reporting the value back would
     * trigger a second, redundant data load.
     */
    setValue(value) {
        const chosen = this.buttons.find(button => button.dataset.value === value);
        if (!chosen || value === this.#value) return;
        this.#value = value;
        for (const button of this.buttons) {
            const on = button === chosen;
            button.classList.toggle('segmented__option--on', on);
            button.setAttribute('aria-checked', String(on));
            // Only the checked option is in the tab order.
            button.tabIndex = on ? 0 : -1;
        }
        // Kept in sight where the group scrolls; only the group moves.
        const box = chosen.getBoundingClientRect();
        const group = this.group.getBoundingClientRect();
        if (box.right > group.right) this.group.scrollLeft += box.right - group.right;
        else if (box.left < group.left) this.group.scrollLeft -= group.left - box.left;
    }

    destroy() {
        this.stopCue();
    }
}
