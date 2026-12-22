/**
 * One tab stop for a set of controls, with the arrow keys moving inside it.
 *
 * The dashboard has a button per year, per ranked row, per node of a graph and
 * per tag of an entry. As separate tab stops that was some 390 presses from
 * the filters to the footer. A set wired here is one: Tab enters and leaves
 * it, the arrows, Home and End move within it — the toolbar pattern, which is
 * why the caller gives the container `role="toolbar"` and a name.
 *
 * Items are looked up on every key rather than kept, so a container whose
 * contents are redrawn need not be wired again.
 */

const NEXT = { horizontal: ['ArrowRight'], vertical: ['ArrowDown'], both: ['ArrowRight', 'ArrowDown'] };
const PREVIOUS = { horizontal: ['ArrowLeft'], vertical: ['ArrowUp'], both: ['ArrowLeft', 'ArrowUp'] };

/**
 * @param {Element} container
 * @param {string} selector The controls inside it.
 * @param {object} [options]
 * @param {'horizontal'|'vertical'|'both'} [options.orientation]
 * @param {(item: Element) => boolean} [options.first] Which control Tab lands
 *   on before any has been used; the first one if none matches.
 */
export function roving(container, selector, { orientation = 'horizontal', first } = {}) {
    const items = () => [...container.querySelectorAll(selector)];
    const makeStop = chosen => {
        for (const item of items()) item.setAttribute('tabindex', item === chosen ? '0' : '-1');
    };

    const all = items();
    makeStop((first && all.find(first)) ?? all[0]);

    container.addEventListener('focusin', event => {
        const item = event.target.closest(selector);
        if (item && item.getAttribute('tabindex') !== '0') makeStop(item);
    });
    container.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const list = items();
        const at = list.indexOf(event.target.closest(selector));
        if (at === -1) return;
        const to = NEXT[orientation].includes(event.key) ? at + 1
            : PREVIOUS[orientation].includes(event.key) ? at - 1
                : event.key === 'Home' ? 0
                    : event.key === 'End' ? list.length - 1 : null;
        if (to === null) return;
        event.preventDefault();
        list[Math.min(Math.max(to, 0), list.length - 1)].focus();
    });
}
