import { el } from '../../../shared/dom.js';
import { getTranslations } from '../utils/translations.js';

/**
 * Range input controlling how many words the cloud shows.
 *
 * The label and the current value sit on one line above the track, so the
 * control reads the same way as the unit selector beside it: what it is, then
 * what it is set to.
 */
export class WordCountSlider {
    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {import('../config/ConfigManager.js').ConfigManager} deps.config
     * @param {(count: number) => void} deps.onChange
     */
    constructor(container, { config, onChange }) {
        this.valueDisplay = el('span', { class: 'field__value' });
        this.slider = el('input', {
            type: 'range', class: 'slider', id: 'wordCountSlider',
            min: config.get('data.minWords'), max: config.get('data.maxWords'),
            // Without this, browsers restore the previous position on reload, which
            // leaves the control disagreeing with the state the app actually loaded
            // (the store starts from the default or the `count` URL parameter).
            autocomplete: 'off',
            on: {
                input: () => {
                    this.valueDisplay.textContent = this.slider.value;
                    onChange(this.getValue());
                }
            }
        });
        this.setValue(config.get('data.defaultWordCount'));
        container.append(el('div', { class: 'field field--slider' }, [
            el('div', { class: 'field__head' }, [
                el('label', { class: 'field__label', for: 'wordCountSlider', text: getTranslations().numberOfWords }),
                this.valueDisplay
            ]),
            this.slider
        ]));
    }

    getValue() {
        return Number(this.slider.value);
    }

    /** Shows external state without notifying — see `UnitSelector.setValue`. */
    setValue(value) {
        // The input clamps to its own range, so the figure is read back from it.
        this.slider.value = value;
        this.valueDisplay.textContent = this.slider.value;
    }
}
