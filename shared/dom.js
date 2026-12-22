/**
 * A three-line element builder, used instead of assembling HTML strings.
 *
 * Titles, author names and journal names come from a scraped website. Building
 * markup by concatenation would make every one of those fields an injection
 * site; going through `textContent` makes that structurally impossible rather
 * than a rule to remember at each call site.
 */

/**
 * @param {string} tag
 * @param {object} [props] `class`, `text`, `html`-free attributes, `dataset`,
 *   `on` for listeners, anything else is set as an attribute.
 * @param {(Node|string|null|false|undefined)[]} [children]
 */
export function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);

    for (const [key, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) {
            continue;
        }

        if (key === 'class') {
            node.className = value;
        } else if (key === 'text') {
            node.textContent = value;
        } else if (key === 'dataset') {
            Object.assign(node.dataset, value);
        } else if (key === 'on') {
            for (const [event, handler] of Object.entries(value)) {
                node.addEventListener(event, handler);
            }
        } else if (key === 'style') {
            for (const [property, setting] of Object.entries(value)) {
                if (property.startsWith('--')) node.style.setProperty(property, setting);
                else node.style[property] = setting;
            }
        } else if (value === true) {
            node.setAttribute(key, '');
        } else {
            node.setAttribute(key, value);
        }
    }

    for (const child of children) {
        if (child === null || child === undefined || child === false) {
            continue;
        }
        node.append(child);
    }

    return node;
}

/** Same, in the SVG namespace — `createElement` would build an unknown HTML tag. */
export function svg(tag, props = {}, children = []) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);

    for (const [key, value] of Object.entries(props)) {
        if (value === null || value === undefined || value === false) {
            continue;
        }
        if (key === 'text') {
            node.textContent = value;
        } else if (key === 'on') {
            for (const [event, handler] of Object.entries(value)) {
                node.addEventListener(event, handler);
            }
        } else {
            node.setAttribute(key, value);
        }
    }

    node.append(...children.filter(Boolean));
    return node;
}

/**
 * A titled panel: the frame every chart is drawn inside.
 *
 * The hint says what the chart shows and how to drive it, in small type under
 * the title. The buttons — save, full screen — sit at the head's far end.
 */
export function panel({ title, hint, actions, fullscreen }, body) {
    const section = el('section', { class: 'panel' });
    section.append(
        el('div', { class: 'panel__head' }, [
            el('h2', { class: 'panel__title', text: title }),
            hint && el('p', { class: 'panel__hint', text: hint }),
            (actions || fullscreen) && el('div', { class: 'panel__actions' }, [
                actions, fullscreen && fullscreenButton(section, fullscreen)
            ])
        ]),
        el('div', { class: 'panel__body' }, [body])
    );
    return section;
}

// Corner arrows pointing out (enter) and in (leave), drawn on a 24-unit grid.
const EXPAND = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5';
const COLLAPSE = 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5';

/**
 * A button that shows one panel on the whole screen, and back.
 *
 * The browser's Fullscreen API rather than a CSS overlay: Escape, the
 * browser's own exit control and the reader's expectations all come with it.
 * The icon and accessible name follow `fullscreenchange`, so leaving with
 * Escape updates the button too. Absent where the API is (some embedded
 * contexts disallow it), rather than a button that does nothing.
 *
 * @param {HTMLElement} section
 * @param {{enter: string, exit: string}} labels
 */
export function fullscreenButton(section, labels) {
    if (!document.fullscreenEnabled) return null;
    const path = svg('path', {
        d: EXPAND, fill: 'none', stroke: 'currentColor',
        'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    const button = el('button', {
        type: 'button', class: 'panel__fullscreen', 'aria-label': labels.enter, title: labels.enter,
        on: {
            click: () => (document.fullscreenElement === section
                ? document.exitFullscreen()
                : section.requestFullscreen().catch(() => {}))
        }
    }, [svg('svg', { viewBox: '0 0 24 24', width: '18', height: '18', 'aria-hidden': 'true', focusable: 'false' }, [path])]);
    section.addEventListener('fullscreenchange', () => {
        const on = document.fullscreenElement === section;
        path.setAttribute('d', on ? COLLAPSE : EXPAND);
        button.setAttribute('aria-label', on ? labels.exit : labels.enter);
        button.title = on ? labels.exit : labels.enter;
        section.classList.toggle('panel--fullscreen', on);
    });
    return button;
}

// An arrow down onto a tray, on the same 24-unit grid.
const SAVE = 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14';

// A tick, shown for a moment once a copy has landed on the clipboard.
const DONE = 'M5 12.5l4.5 4.5L19 7.5';

/**
 * The save button of a chart: one trigger that opens a short menu of ways to
 * take the chart away — a PNG, the same picture on the clipboard, the numbers
 * as CSV.
 *
 * The menu lives inside the button's own wrapper, not on `<body>`: a panel on
 * the full screen shows only its own subtree, so a menu appended elsewhere
 * would open where nobody can see it. The wrapper is `data-no-export`, so the
 * menu never appears in the picture it is saving.
 *
 * An action may take a second, so the trigger is busy meanwhile; if it fails
 * the trigger says so in its name and its colour, and the live region reads
 * it out, since a download that never arrives is otherwise indistinguishable
 * from a slow one. `run` is called synchronously from the click, before any
 * `await`, so an action that needs the user's gesture (the clipboard) has it.
 *
 * @param {{save: string, failed: string}} labels `save` names the trigger and the menu.
 * @param {({label: string, run: () => (Promise<void>|void), done?: string}|null)[]} items
 *   `done`, when given, is said and shown briefly once the action succeeds.
 */
export function saveMenu(labels, items) {
    const path = svg('path', {
        d: SAVE, fill: 'none', stroke: 'currentColor',
        'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    });
    const trigger = el('button', {
        type: 'button', class: 'panel__export', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
        'aria-label': labels.save, title: labels.save
    }, [svg('svg', { viewBox: '0 0 24 24', width: '18', height: '18', 'aria-hidden': 'true', focusable: 'false' }, [path])]);
    const menu = el('div', { class: 'save-menu', role: 'menu', 'aria-label': labels.save, hidden: true });
    const status = el('span', { class: 'panel__save-status', role: 'status' });
    const wrapper = el('div', { class: 'panel__save', 'data-no-export': true }, [trigger, menu, status]);

    let busy = false;
    let settle = null;
    const buttons = items.filter(Boolean).map(item => el('button', {
        type: 'button', role: 'menuitem', tabindex: '-1', class: 'save-menu__item', text: item.label,
        on: { click: () => choose(item) }
    }));
    menu.append(...buttons);

    const outside = event => { if (!wrapper.contains(event.target)) close(false); };

    function open(index) {
        if (busy) return;
        menu.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        // Drops down unless the trigger is near the foot of the window (or of
        // the full screen) and there is room above.
        const box = trigger.getBoundingClientRect();
        const need = menu.offsetHeight + 8;
        menu.classList.toggle('save-menu--up', window.innerHeight - box.bottom < need && box.top > need);
        buttons.at(index)?.focus();
        document.addEventListener('pointerdown', outside, true);
    }

    function close(returnFocus) {
        if (menu.hidden) return;
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        document.removeEventListener('pointerdown', outside, true);
        if (returnFocus) trigger.focus();
    }

    function show(icon, name) {
        path.setAttribute('d', icon);
        trigger.title = name;
        trigger.setAttribute('aria-label', name);
    }

    async function choose(item) {
        close(true);
        if (busy) return;
        clearTimeout(settle);
        status.textContent = '';
        let pending;
        try { pending = item.run(); } catch (error) { pending = Promise.reject(error); }
        busy = true;
        trigger.setAttribute('aria-busy', 'true');
        let failed = false;
        try { await pending; }
        catch (error) { console.error(error); failed = true; }
        busy = false;
        trigger.removeAttribute('aria-busy');
        trigger.classList.toggle('panel__export--failed', failed);
        trigger.classList.toggle('panel__export--done', !failed && Boolean(item.done));
        if (failed) {
            show(SAVE, `${labels.save} — ${labels.failed}`);
            trigger.title = labels.failed;
            status.textContent = labels.failed;
        } else if (item.done) {
            show(DONE, item.done);
            status.textContent = item.done;
            settle = setTimeout(() => {
                trigger.classList.remove('panel__export--done');
                show(SAVE, labels.save);
            }, 2000);
        } else {
            show(SAVE, labels.save);
        }
    }

    trigger.addEventListener('click', () => (menu.hidden ? open(0) : close(true)));
    trigger.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            open(event.key === 'ArrowDown' ? 0 : -1);
        }
    });
    menu.addEventListener('keydown', event => {
        const index = buttons.indexOf(document.activeElement);
        const move = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
        if (move !== undefined) {
            event.preventDefault();
            buttons[(move + buttons.length) % buttons.length].focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close(true);
        } else if (event.key === 'Tab') {
            close(false);
        }
    });
    // Focus leaving for somewhere else on the page closes the menu. A null
    // target is ignored: Safari does not focus a clicked button, and closing
    // then would swallow the click on the item.
    wrapper.addEventListener('focusout', event => {
        if (event.relatedTarget && !wrapper.contains(event.relatedTarget)) close(false);
    });
    return wrapper;
}

/** Preserve the user's focus when a subtree genuinely needs replacement. */
export function replaceContent(container, ...nodes) {
    const active = document.activeElement;
    const selector = 'button, input, select, a[href], [tabindex="0"]';
    const previous = [...container.querySelectorAll(selector)];
    const owned = active !== document.body && container.contains(active);
    const key = owned ? (active.dataset.key ?? active.getAttribute('aria-label') ?? active.textContent) : null;
    const index = previous.indexOf(active);
    container.replaceChildren(...nodes);
    if (owned) {
        const candidates = [...container.querySelectorAll(selector)].filter(node => !node.disabled);
        const target = candidates.find(node => (node.dataset.key ?? node.getAttribute('aria-label') ?? node.textContent) === key)
            ?? candidates[Math.min(Math.max(index, 0), candidates.length - 1)];
        if (target) target.focus({ preventScroll: true });
        else { container.tabIndex = -1; container.focus({ preventScroll: true }); }
    }
}
export function mount(container, node) {
    replaceContent(container, node);
    return node;
}
