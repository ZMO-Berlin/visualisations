/**
 * Says that a strip scrolls sideways, by fading the edge that hides more.
 *
 * A phone shows no scrollbar until a finger is on the strip, so a control cut
 * off at the edge looks like the last one. The classes set here are styled in
 * `explore.css`.
 *
 * @param {HTMLElement} node The element that scrolls.
 * @returns {() => void} Stops watching.
 */
export function scrollCue(node) {
    node.classList.add('scroll-cue');
    const update = () => {
        const hidden = node.scrollWidth - node.clientWidth;
        node.classList.toggle('scroll-cue--before', hidden > 1 && node.scrollLeft > 1);
        node.classList.toggle('scroll-cue--after', hidden > 1 && node.scrollLeft < hidden - 1);
    };
    node.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(node);
    for (const child of node.children) observer?.observe(child);
    update();
    return () => { observer?.disconnect(); node.removeEventListener('scroll', update); };
}
