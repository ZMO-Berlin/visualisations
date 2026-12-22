/**
 * The co-authorship graph, closed until asked for: the layout is the one thing
 * on the page that keeps a processor busy, so it runs only while on show.
 */

import { coauthorGraph } from '../utils/aggregate.js';
import { el, fullscreenButton } from '../utils/dom.js';
import { CoauthorNetwork } from './charts/CoauthorNetwork.js';

export class NetworkPanel {
    #network;
    #disclosure;
    #graph = { records: null, graph: null };

    constructor({ store, settings, strings, extra, locale, tooltip, d3, guard, fullscreen, exporter, personOf }) {
        Object.assign(this, { store, settings, guard, d3 });
        this.container = el('div');
        const picture = el('div', {}, [
            // How to read the graph travels with its picture; how to drive it
            // means nothing on paper, so it is left out of it.
            el('p', { class: 'explore-hint', text: `${extra.networkLegend} ${strings.networkZmo}` }),
            el('p', { class: 'explore-hint', 'data-no-export': true, text: strings.coauthorshipHint }),
            this.container
        ]);
        this.section = el('section', { class: 'panel panel--wide' });
        this.#disclosure = el('details', { class: 'analysis-section', on: { toggle: () => this.#toggled() } }, [
            el('summary', { text: strings.coauthorship }),
            el('div', { class: 'fullscreen-row' }, [
                exporter(strings.coauthorship, () => picture),
                fullscreenButton(this.section, fullscreen)
            ]),
            picture
        ]);
        this.section.append(this.#disclosure);
        this.#network = new CoauthorNetwork(this.container, {
            settings, strings, locale, tooltip, d3, personOf,
            onSelect: author => store.toggle('author', author)
        });
    }

    #toggled() {
        if (this.#disclosure.open) this.render();
        else this.suspend();
    }

    /**
     * Like the author ranking, the graph excludes the author filter: it stays
     * whole instead of collapsing to one author and their co-authors, which
     * would leave nothing to click next. The selection is what it moves and
     * dims the picture around — see CoauthorNetwork.js.
     */
    render() {
        const { status, filters } = this.store.getState();
        if (!this.#disclosure.open || status !== 'ready') return;
        this.guard.run(this, () => {
            if (!this.d3) throw new Error('D3 unavailable');
            const records = this.store.select('author');
            if (this.#graph.records !== records) this.#graph = { records, graph: coauthorGraph(records, this.settings.network) };
            this.#network.render(this.#graph.graph, filters.author);
            this.#network.resume();
        });
    }

    suspend() {
        this.#network.suspend();
    }

    resume() {
        if (this.#disclosure.open) this.#network.resume();
    }

    destroy() {
        this.#network.destroy();
    }
}
