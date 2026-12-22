import { el, svg } from '../../../shared/dom.js';
import { exploreStrings } from '../../../shared/explore-strings.js';
import { getLocale, getTranslations } from '../utils/translations.js';

// An arrow down onto a tray, as on the dashboard's save buttons.
const ICON = 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14';

/**
 * Export button. Outlined rather than filled: a solid navy button beside the
 * unit selector read as the primary action, which taking a copy away is not.
 *
 * It is disabled while a picture is being made and while there is no cloud to
 * save, and says so when saving failed: a download that never arrives is
 * otherwise indistinguishable from a slow one.
 */
export class SaveButton {
    #available = false;
    #saving = false;

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {() => Promise<void>} deps.save
     */
    constructor(container, { save }) {
        this.status = el('span', { class: 'save-status', role: 'status' });
        // The label is the button's own text, so no `aria-label` repeats it.
        this.button = el('button', { type: 'button', id: 'saveButton', class: 'save-button', on: { click: () => this.#run(save) } }, [
            svg('svg', { viewBox: '0 0 24 24', class: 'save-icon', 'aria-hidden': 'true', focusable: 'false' }, [
                svg('path', { d: ICON, fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
            ]),
            getTranslations().saveAsPNG
        ]);
        container.append(el('div', { class: 'field field--action' }, [this.status, this.button]));
        this.#update();
    }

    async #run(save) {
        this.#saving = true;
        this.status.textContent = '';
        this.#update();
        try {
            await save();
        } catch (error) {
            console.error('[ZMO] the cloud could not be saved', error);
            this.status.textContent = exploreStrings(getLocale()).exportError;
        } finally {
            this.#saving = false;
            this.#update();
        }
    }

    /** Whether there is a cloud on the page to save. */
    setAvailable(available) {
        this.#available = available;
        this.#update();
    }

    #update() {
        this.button.disabled = this.#saving || !this.#available;
        this.button.setAttribute('aria-busy', String(this.#saving));
    }
}
