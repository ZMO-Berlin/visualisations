/**
 * Citations between register publications, as OpenAlex records them.
 *
 * Unlike the co-authorship graph this one is small — a couple of hundred edges
 * at most — and directed, so it is laid out once, statically: the simulation
 * runs to rest before anything is drawn, and nothing drifts while the reader
 * looks. An arrow points from the citing publication to the cited one; colour
 * is the publication's theme area, size the number of times it is cited
 * within the selection. A key under the graph says so, inside the frame, so a
 * saved picture carries it.
 *
 * Most of the graph is small separate groups — a pair, a chain of three — and
 * an unbounded repulsion pushes every one of them away from the bulk until the
 * picture is a wide ring of strays around an empty middle. So the repulsion
 * only reaches nearby nodes and the pull towards the middle is firm; the
 * groups then pack around the larger component instead of drifting off. Even
 * so the layout does not know the frame, so once it is at rest the view is
 * fitted to what was drawn, and zooming and panning go on from there.
 *
 * What is absent here is mostly absent from OpenAlex, not from the literature;
 * the caveat above the graph says so before the graph does anything else.
 */

import { svg, el, mount } from '../../utils/dom.js';
import { roving } from '../../../../shared/roving.js';
import { formatNumber } from '../../utils/format.js';
import { recordTitle } from '../../utils/records.js';
import { ZOOM_STEP, ZoomGestures, wheelDelta } from '../../utils/zoom.js';
import { fill } from '../../utils/translations.js';

const WIDTH = 800;
const HEIGHT = 460;
const TICKS = 300;
// Room left around the fitted drawing, in view-box units.
const MARGIN = 14;
// A handful of nodes fitted to the frame would be drawn huge; past this
// scale the view stops growing and centres them instead.
const MAX_FIT = 1.6;

export class CitationNetwork {
    #gestures = null;

    /**
     * @param {HTMLElement} container
     * @param {object} deps
     * @param {(themeId: string) => number} deps.slotOf Palette slot of a theme's area.
     * @param {(themeId: string) => string} deps.themeLabel
     * @param {(slot: number) => string|null} [deps.areaLabel] Name of the area
     *   in a palette slot; without it the key names the themes drawn in it.
     */
    constructor(container, { d3, strings, tooltip, slotOf, themeLabel, areaLabel }) {
        Object.assign(this, { container, d3, strings, tooltip, slotOf, themeLabel, areaLabel });
    }

    /**
     * @param {object[]} records The whole register, indexable by `$index`.
     * @param {[number, number][]} edges Citing → cited, both in the selection.
     */
    render(records, edges) {
        const d3 = this.d3;
        this.#gestures?.destroy();
        if (!d3 || !edges.length) {
            mount(this.container, el('p', { class: 'empty', text: this.strings.noCitations }));
            return;
        }

        const ids = [...new Set(edges.flat())].sort((a, b) => a - b);
        const cited = new Map();
        for (const [, target] of edges) cited.set(target, (cited.get(target) ?? 0) + 1);
        const nodes = ids.map(id => ({ id, record: records[id] }));
        const links = edges.map(([source, target]) => ({ source, target }));
        const radius = node => 4 + Math.sqrt(cited.get(node.id) ?? 0) * 2.2;
        const slot = record => (record.theme ? this.slotOf(record.theme) : 8);

        // The frame is wider than tall, so the vertical pull is the firmer one.
        d3.forceSimulation(nodes)
            .force('link', d3.forceLink(links).id(node => node.id).distance(36))
            .force('charge', d3.forceManyBody().strength(-45).distanceMax(110))
            .force('collide', d3.forceCollide(node => radius(node) + 2))
            .force('x', d3.forceX(WIDTH / 2).strength(0.1))
            .force('y', d3.forceY(HEIGHT / 2).strength(0.16))
            .stop()
            .tick(TICKS);

        const marker = svg('marker', {
            id: 'citation-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5',
            markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse'
        }, [svg('path', { d: 'M 0 0 L 10 5 L 0 10 z', class: 'citations__arrowhead' })]);

        const lines = links.map(link => {
            // Stop the line at the cited node's edge so the arrowhead shows.
            const dx = link.target.x - link.source.x;
            const dy = link.target.y - link.source.y;
            const length = Math.hypot(dx, dy) || 1;
            const inset = radius(link.target) + 2;
            return svg('line', {
                class: 'citations__link',
                x1: link.source.x.toFixed(1), y1: link.source.y.toFixed(1),
                x2: (link.target.x - dx / length * inset).toFixed(1),
                y2: (link.target.y - dy / length * inset).toFixed(1),
                'marker-end': 'url(#citation-arrow)'
            });
        });

        const circles = nodes.map(node => {
            const { record } = node;
            const title = recordTitle(record);
            const open = () => window.open(record.url, '_blank', 'noopener');
            return svg('circle', {
                class: `citations__node fill-${slot(record)}`,
                cx: node.x.toFixed(1), cy: node.y.toFixed(1), r: radius(node).toFixed(1),
                tabindex: '-1', role: 'link',
                'aria-label': `${title} (${record.year ?? '—'})`,
                on: {
                    click: open,
                    keydown: event => { if (event.key === 'Enter') open(); },
                    pointerenter: event => this.tooltip.show([
                        title.length > 140 ? `${title.slice(0, 139)}…` : title,
                        [record.year, (record.authors ?? []).slice(0, 3).join('; ')].filter(Boolean).join(' · '),
                        record.theme ? this.themeLabel(record.theme) : null,
                        cited.get(node.id) ? `${this.strings.citedBy} ${formatNumber(cited.get(node.id), this.strings.locale)}` : null
                    ], event),
                    pointermove: event => this.tooltip.move(event),
                    pointerleave: () => this.tooltip.hide()
                }
            });
        });

        const viewport = svg('g', {}, [svg('g', {}, lines), svg('g', {}, circles)]);
        // A group of links, not one image: an image's contents are not announced.
        const canvas = svg('svg', {
            class: 'citations', viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'group', 'aria-label': this.strings.internal
        }, [svg('defs', {}, [marker]), viewport]);
        roving(canvas, '.citations__node', { orientation: 'both' });
        this.#gestures = new ZoomGestures(canvas, this.strings);

        // The view that shows every node. d3.zoom reads the view box as its
        // extent, so the transform is in view-box units, as the layout is.
        const fitted = this.#fit(nodes, radius);
        const zoom = d3.zoom().scaleExtent([Math.min(0.4, fitted.k / 2), Math.max(6, fitted.k * 6)])
            .filter(this.#gestures.accepts)
            .wheelDelta(wheelDelta)
            .on('zoom', event => viewport.setAttribute('transform', event.transform));
        const view = d3.select(canvas).call(zoom);
        // Applied at once rather than animated, as on the regions map: a
        // transition waits on frames a background tab never gets.
        view.call(zoom.transform, fitted);

        const step = (text, label, action) => el('button', {
            type: 'button', class: 'zoom-button', 'aria-label': label, title: label, text, on: { click: action }
        });
        mount(this.container, el('div', {}, [
            el('div', { class: 'map-frame' }, [canvas, this.#gestures.note]),
            el('div', { class: 'network__footer citations__footer' }, [
                this.#key(nodes, cited, slot),
                el('div', { class: 'network__controls' }, [
                    step('−', this.strings.zoomOut, () => view.call(zoom.scaleBy, 1 / ZOOM_STEP)),
                    step('+', this.strings.zoomIn, () => view.call(zoom.scaleBy, ZOOM_STEP)),
                    el('button', {
                        type: 'button', class: 'link-button', text: this.strings.resetView,
                        on: { click: () => view.call(zoom.transform, fitted) }
                    })
                ])
            ])
        ]));
    }

    /** The transform that fits every node, with its radius and a margin, into the frame. */
    #fit(nodes, radius) {
        const d3 = this.d3;
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const node of nodes) {
            const r = radius(node);
            left = Math.min(left, node.x - r);
            right = Math.max(right, node.x + r);
            top = Math.min(top, node.y - r);
            bottom = Math.max(bottom, node.y + r);
        }
        const width = right - left + 2 * MARGIN;
        const height = bottom - top + 2 * MARGIN;
        const k = Math.min(MAX_FIT, WIDTH / width, HEIGHT / height);
        return d3.zoomIdentity
            .translate(WIDTH / 2 - k * (left + right) / 2, HEIGHT / 2 - k * (top + bottom) / 2)
            .scale(k);
    }

    /**
     * What colour, size and arrow mean. Colour lists only the areas drawn, in
     * palette order, so the key never names a colour the reader cannot find.
     */
    #key(nodes, cited, slot) {
        const themesBySlot = new Map();
        for (const { record } of nodes) {
            const s = slot(record);
            if (!themesBySlot.has(s)) themesBySlot.set(s, new Map());
            if (record.theme) {
                const themes = themesBySlot.get(s);
                themes.set(record.theme, (themes.get(record.theme) ?? 0) + 1);
            }
        }
        const nameOf = s => {
            const area = this.areaLabel?.(s);
            if (area) return area;
            // Without area names, the themes drawn in that colour, most frequent first.
            const themes = [...(themesBySlot.get(s)?.entries() ?? [])].sort((a, b) => b[1] - a[1]).map(([id]) => this.themeLabel(id));
            return themes.length > 2 ? `${themes.slice(0, 2).join('; ')}; …` : themes.join('; ');
        };
        const colours = [...themesBySlot.keys()].sort((a, b) => a - b).map(s => el('li', { class: 'citations__key-item' }, [
            el('span', { class: `legend-swatch series-${s}`, 'aria-hidden': 'true' }),
            nameOf(s)
        ]));

        const most = Math.max(0, ...cited.values());
        const big = 4 + Math.sqrt(most) * 2.2;
        const sizes = svg('svg', {
            class: 'citations__key-glyph', viewBox: `0 0 ${(16 + 2 * big).toFixed(1)} ${(2 * big + 2).toFixed(1)}`,
            width: (16 + 2 * big).toFixed(1), height: (2 * big + 2).toFixed(1), 'aria-hidden': 'true'
        }, [
            svg('circle', { class: 'citations__key-node', cx: '5', cy: (big + 1).toFixed(1), r: '4' }),
            svg('circle', { class: 'citations__key-node', cx: (12 + big).toFixed(1), cy: (big + 1).toFixed(1), r: big.toFixed(1) })
        ]);
        const arrow = svg('svg', { class: 'citations__key-glyph', viewBox: '0 0 30 10', width: '30', height: '10', 'aria-hidden': 'true' }, [
            svg('line', { class: 'citations__link', x1: '1', y1: '5', x2: '22', y2: '5' }),
            svg('path', { class: 'citations__arrowhead', d: 'M 20 1 L 29 5 L 20 9 z' })
        ]);

        return el('div', { class: 'citations__key' }, [
            el('div', { class: 'citations__key-row' }, [
                el('span', { class: 'citations__key-term', text: this.strings.citationsKeyColour }),
                el('ul', { class: 'citations__key-list' }, colours)
            ]),
            el('div', { class: 'citations__key-row' }, [
                sizes,
                most > 1 ? fill(this.strings.citationsKeySize, { n: most }) : this.strings.citationsKeySizeOne
            ]),
            el('div', { class: 'citations__key-row' }, [arrow, this.strings.citationsKeyArrow])
        ]);
    }

    destroy() {
        this.#gestures?.destroy();
        this.tooltip.hide();
        this.container.replaceChildren();
    }
}
