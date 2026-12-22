import { el } from '../../../shared/dom.js';
import { UnitSelector } from './UnitSelector.js';
import { WordCountSlider } from './WordCountSlider.js';
import { SaveButton } from './SaveButton.js';

/**
 * The toolbar: unit selector, word-count slider and export button.
 *
 * Owns the one-way flow `control input -> store action`, and mirrors store
 * changes back into the controls. Because the controls' `setValue` methods do
 * not re-fire their change handlers, that mirroring cannot loop back into
 * another store update.
 */
export class Menu {
    /**
     * @param {string} containerId
     * @param {object} deps
     * @param {import('../config/ConfigManager.js').ConfigManager} deps.config
     * @param {import('../store/AppStore.js').AppStore} deps.store
     * @param {() => Promise<void>} deps.save Saves the cloud as a picture.
     */
    constructor(containerId, { config, store, save }) {
        this.container = document.getElementById(containerId);
        if (!this.container) throw new Error(`Menu: container "${containerId}" not found`);

        this.store = store;
        const toolbar = el('div', { class: 'toolbar' });
        this.container.append(toolbar);

        const request = () => store.updateWordCloud(this.unitSelector.getValue(), this.wordCountSlider.getValue())
            .catch(() => { /* already logged, and in the store's error state */ });
        this.unitSelector = new UnitSelector(toolbar, { config, onChange: request });
        this.wordCountSlider = new WordCountSlider(toolbar, { config, onChange: request });
        this.saveButton = new SaveButton(toolbar, { save });

        this.unsubscribe = store.subscribe(() => this.sync());
        this.sync();
    }

    /** Pushes current store values into the controls. */
    sync() {
        const { selectedUnit, wordCount } = this.store.getState();
        this.unitSelector.setValue(selectedUnit);
        this.wordCountSlider.setValue(wordCount);
    }

    destroy() {
        this.unsubscribe();
        this.unitSelector.destroy();
        this.container.replaceChildren();
    }
}
