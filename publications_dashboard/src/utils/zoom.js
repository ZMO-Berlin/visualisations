/**
 * Zooming and panning, by the same rules on every map and graph.
 *
 * The page scrolls first. A plain wheel or a one-finger swipe moves the page,
 * as everywhere else on it, and the picture says how to zoom instead of
 * swallowing the gesture; Ctrl/⌘ + scroll, two fingers, a mouse drag and the
 * buttons move the picture. On the full screen, where there is no page to
 * scroll, everything works on the picture directly.
 */

import { el } from './dom.js';

/** How long the "how to zoom" note stays after a gesture the picture left alone. */
const NOTE_MS = 1800;

/** One press of a zoom button. */
export const ZOOM_STEP = 1.5;

/**
 * The zoom's log2 change for a wheel event, for `d3.zoom().wheelDelta`.
 *
 * d3 multiplies a ctrl-wheel by ten, on the assumption that ctrl means a
 * trackpad pinch and pinches arrive in tiny increments. Here ctrl is *also*
 * how a mouse asks to zoom, and one 100px notch through that multiplier lands
 * on the scale limit in a single turn. So the boost is kept only for what a
 * pinch actually sends: pixel deltas, small ones. A line-mode wheel (Firefox
 * reports ±3) is small too, hence the deltaMode test.
 *
 * @param {WheelEvent} event
 */
export function wheelDelta(event) {
    const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
    const pinching = event.deltaMode === 0 && Math.abs(event.deltaY) < 50;
    return -event.deltaY * unit * (pinching ? 10 : 1);
}

export class ZoomGestures {
    #canvas;
    #strings;
    #timer = 0;

    /**
     * @param {SVGElement} canvas The picture the gestures are made on.
     * @param {{mapScrollHint: string, mapTouchHint: string}} strings
     */
    constructor(canvas, strings) {
        this.#canvas = canvas;
        this.#strings = strings;
        /** Put beside the canvas in a `.map-frame`, which it is centred over. */
        this.note = el('p', { class: 'zoom-note', 'aria-hidden': 'true' });
        // Passive: a one-finger swipe scrolls the page, and the note must not delay it.
        canvas.addEventListener('touchmove', event => {
            if (event.touches.length === 1 && !this.#onFullScreen()) this.#say(strings.mapTouchHint);
        }, { passive: true });
    }

    /**
     * For `d3.zoom().filter`. d3's own refuses a Ctrl-click and takes every
     * wheel; here the wheel needs Ctrl/⌘ (a trackpad pinch sets it).
     */
    accepts = event => {
        if (event.type === 'wheel') {
            if (event.ctrlKey || event.metaKey || this.#onFullScreen()) return true;
            this.#say(this.#strings.mapScrollHint);
            return false;
        }
        if (event.type === 'touchstart') return event.touches.length > 1 || this.#onFullScreen();
        return !event.button;
    };

    #onFullScreen() {
        return Boolean(document.fullscreenElement?.contains(this.#canvas));
    }

    #say(text) {
        this.note.textContent = text;
        this.note.classList.add('zoom-note--shown');
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => this.note.classList.remove('zoom-note--shown'), NOTE_MS);
    }

    destroy() {
        clearTimeout(this.#timer);
    }
}

/**
 * The buttons beside a picture. Not a convenience next to the gestures: a
 * wheel needs a modifier and a pinch a touch screen, so they are the one way
 * in that every reader has.
 *
 * @param {{content: string|Node, label: string, action: () => void}[]} buttons
 */
export function zoomControls(buttons) {
    return el('div', { class: 'zoom-controls' }, buttons.map(({ content, label, action }) => el('button', {
        type: 'button', class: 'zoom-button', 'aria-label': label, title: label, on: { click: action }
    }, [content])));
}
