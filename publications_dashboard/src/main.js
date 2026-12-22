/**
 * Application root: the one place where dependencies are constructed and wired.
 *
 * Every component below receives what it needs through its constructor, so
 * nothing reaches for a global or a singleton and any piece can be built in
 * isolation. State flows one way — controls call actions on the store, the
 * store publishes a new state, and `render` redraws from it.
 */

import { exploreStrings } from '../../shared/explore-strings.js';
import { bindLifecycle, writeParams } from '../../shared/state-url.js';
import { createSettings } from './config/settings.js';
import { PublicationService } from './services/PublicationService.js';
import { AppStore } from './store/AppStore.js';
import { accessOf, isEmpty, UNDETERMINED } from './store/filters.js';
import { decodeFilters, encodeFilters, FILTER_KEYS } from './store/url.js';
import { countValues, rank, stackedYearSeries, yearExtent } from './utils/aggregate.js';
import { countTypes, DocumentTypes, OTHER_TYPES } from './utils/document-types.js';
import { el, panel } from './utils/dom.js';
import { formatNumber } from './utils/format.js';
import { Guard } from './utils/guard.js';
import { ReadingPlace } from './utils/reading-place.js';
import { fill, getLocale, getTranslations, languageName } from './utils/translations.js';
import { Analysis } from './components/Analysis.js';
import { AuthorProfiles } from './components/AuthorProfiles.js';
import { ChartExport, rankingRows, timelineRows } from './components/ChartExport.js';
import { enrichedSections } from './components/EnrichedSections.js';
import { extraSections } from './components/ExtraSections.js';
import { FilterBar } from './components/FilterBar.js';
import { FilterDock } from './components/FilterDock.js';
import { Layer } from './components/Layer.js';
import { NetworkPanel } from './components/NetworkPanel.js';
import { PageHeader } from './components/PageHeader.js';
import { PublicationList } from './components/PublicationList.js';
import { RegionPanel } from './components/RegionPanel.js';
import { registerSections } from './components/RegisterSections.js';
import { SectionNav } from './components/SectionNav.js';
import { Summary } from './components/Summary.js';
import { ThemePanel } from './components/ThemePanel.js';
import { Tooltip } from './components/Tooltip.js';
import { ViewActions } from './components/ViewActions.js';
import { YearRange } from './components/YearRange.js';
import { BarChart } from './components/charts/BarChart.js';
import { ShareBar } from './components/charts/ShareBar.js';
import { Timeline } from './components/charts/Timeline.js';
import { VenueChart } from './components/charts/VenueChart.js';

/** Kinds of access in a fixed order, not ranked: "unknown" is the largest and would read as the headline. */
const ACCESS = ['open', 'closed', 'unknown'];

/**
 * Resolves the app root from this module's own URL.
 *
 * `main.js` lives at `<root>/src/main.js`, so one level up is the app root.
 * Deriving it means the same files work from a local server, a user site or a
 * project page at any path, with nothing to configure per deployment.
 */
function resolveBasePath() {
    return new URL('../', import.meta.url).href.replace(/\/$/, '');
}

function bootstrap() {
    const locale = getLocale();
    const strings = getTranslations(locale);
    const extra = exploreStrings(locale);
    const settings = createSettings({ basePath: resolveBasePath() });
    const debug = new URLSearchParams(window.location.search).has('debug');
    // The page loads these as globals; injecting them keeps the components
    // free of that assumption and testable with a stub.
    const { d3, topojson } = window;

    const service = new PublicationService({ settings });
    const store = new AppStore({ settings: { ...settings, debug }, service });
    store.replaceFilters(decodeFilters(location.search));

    const byId = id => document.getElementById(id);
    const status = byId('status');
    const panels = byId('panels');
    const place = new ReadingPlace(panels.closest('main') ?? document.body);
    const tooltip = new Tooltip();
    const guard = new Guard(extra.chartFailed);
    const types = new DocumentTypes({ strings, limit: settings.charts.seriesLimit });
    const header = new PageHeader({ header: byId('header'), credit: byId('credit') }, { strings, extra, locale });

    // --- Names --------------------------------------------------------------

    // The theme and region panels own their labels, and are configured once
    // their files have arrived; until then a key stands for itself.
    const label = {
        theme: id => themePanel.label?.(id) ?? id,
        region: id => regionPanel.macroLabel?.(id) ?? id,
        place: id => regionPanel.label?.(id) ?? id,
        heading: id => store.getState().subjects?.headings?.[id]?.label ?? id,
        language: code => languageName(strings, locale, code),
        access: value => strings.accessLabel[value] ?? value
    };
    const themeSlot = id => themePanel.slotOf?.get(id) ?? 8;
    const personOf = name => store.getState().people[name];

    // --- Filters ------------------------------------------------------------

    // The filter bar owns the command panel, and the summary is written into
    // a slot inside it.
    const filterBar = new FilterBar(byId('filters'), {
        strings, store,
        labels: {
            theme: label.theme, lang: label.language, access: label.access,
            region: label.region, place: label.place, gnd: label.heading
        }
    });
    const summary = new Summary(filterBar.countsSlot, { strings, locale });
    const filterDock = new FilterDock({ filterBar, strings, extra, locale });

    const chartExport = new ChartExport({ store, strings, extra, locale, describe: filters => filterBar.describe(filters) });
    const exporter = chartExport.menu;
    const actions = new ViewActions({ store, strings, extra, locale, chartExport, labels: label });
    const profilesSlot = el('div', { class: 'profiles-slot', hidden: true });
    const profiles = new AuthorProfiles(profilesSlot, { strings });

    // --- Panels -------------------------------------------------------------

    const fullscreen = { enter: strings.fullscreen, exit: strings.exitFullscreen };
    /**
     * A titled frame plus the element its chart draws into. What its save menu
     * pictures is that element, so the panel's own buttons stay out of the
     * picture; `rows` are the chart's numbers for the CSV.
     */
    const makePanel = ({ title, hint, wide, rows }) => {
        const body = el('div');
        const section = panel({ title, hint, fullscreen, actions: rows && exporter(title, () => body, null, rows) }, body);
        if (wide) section.classList.add('panel--wide');
        return { section, body, title };
    };

    /** The stacked timeline as last drawn, so its CSV holds what is on screen. */
    let timelineSeries = [];

    const timelinePanel = makePanel({
        title: strings.overTime, hint: strings.overTimeHint, wide: true, rows: () => timelineRows(timelineSeries, types)
    });
    const themesPanel = makePanel({
        title: strings.themes, hint: strings.themesHint, wide: true, rows: rankingRows('theme', () => themePanel.ranking, label.theme)
    });
    const regionsPanel = makePanel({
        title: strings.regions, hint: strings.regionsHint, wide: true, rows: rankingRows('place', () => regionPanel.ranking, label.place)
    });
    const typePanel = makePanel({ title: strings.documentTypes, rows: rankingRows('type', () => typeChart, types.label) });
    const authorPanel = makePanel({ title: strings.topAuthors, rows: rankingRows('author', () => authorChart) });
    const languagePanel = makePanel({
        title: strings.languages, hint: strings.languagesHint, rows: rankingRows('language', () => languageChart, label.language)
    });
    const accessPanel = makePanel({
        title: strings.access, hint: strings.accessHint,
        rows: () => [
            ['open_access', 'publications', 'percent', 'id'],
            ...accessChart.data.map(({ key, count }) => [label.access(key), count, (accessChart.share(count) * 100).toFixed(1), key])
        ]
    });
    const subjectsPanel = makePanel({
        title: strings.subjects, wide: true, rows: rankingRows('gnd_subject', () => subjectChart, label.heading)
    });
    const venuePanel = makePanel({
        title: strings.venues, wide: true, rows: rankingRows(() => venueChart.field, () => venueChart)
    });
    const analysisPanel = makePanel({ title: extra.analysis, wide: true });
    const network = new NetworkPanel({
        store, settings, strings, extra, locale, tooltip, d3, guard, fullscreen, exporter, personOf
    });
    const listPanel = makePanel({ title: strings.publicationList, wide: true });
    listPanel.section.append(el('a', { class: 'panel__foot-link', href: '#filters', text: extra.backFilters }));

    // Their files are optional: shown once they have arrived.
    for (const { section } of [themesPanel, regionsPanel, subjectsPanel]) section.hidden = true;

    const nav = new SectionNav(strings.sections, Object.entries({
        years: timelinePanel, themes: themesPanel, regions: regionsPanel, types: typePanel, authors: authorPanel,
        languages: languagePanel, access: accessPanel, subjects: subjectsPanel, venues: venuePanel,
        patterns: analysisPanel, coauthors: network, list: listPanel
    }).map(([key, { section }]) => ({
        section, title: strings.nav[key],
        // The list's id is the one that links from outside have always used.
        id: key === 'list' ? 'publication-results' : key
    })));
    nav.element.hidden = true;
    panels.replaceChildren(...nav.sections);
    byId('filters').after(profilesSlot, actions.element, el('p', { class: 'explore-hint', text: extra.scope }), nav.element);

    // --- Charts -------------------------------------------------------------

    // Under the timeline, inside its panel: a second way to set the same years.
    const yearRangeBox = el('div', { class: 'year-range-slot' });
    timelinePanel.section.append(yearRangeBox);
    const yearRange = new YearRange(yearRangeBox, { strings, store });

    const themePanel = new ThemePanel(themesPanel.body, { settings, strings, locale, tooltip, store });
    const regionPanel = new RegionPanel(regionsPanel.body, { settings, strings, locale, tooltip, store, service });

    const timeline = new Timeline(timelinePanel.body, {
        strings, tooltip,
        formatSeries: types.label,
        seriesClass: types.seriesClass,
        onSelectYear: year => store.toggleYear(year),
        // The bucket stands for several real types, so selecting it selects all
        // of them — the alternative would be a legend entry that filters to
        // something the type ranking below cannot show.
        onSelectSeries: key => (key === OTHER_TYPES
            ? store.toggleMany('type', types.folded)
            : store.toggle('type', key))
    });

    const ranking = (container, dimension, title, options = {}) => new BarChart(container, {
        settings, strings, label: title, onSelect: value => store.toggle(dimension, value), ...options
    });
    const typeChart = ranking(typePanel.body, 'type', typePanel.title, { formatLabel: types.label, seriesClass: types.seriesClass });
    const authorChart = ranking(authorPanel.body, 'author', authorPanel.title);
    const languageChart = ranking(languagePanel.body, 'lang', languagePanel.title, {
        formatLabel: label.language,
        // As tall as the open-access panel beside it.
        pageSize: settings.charts.shortPageSize
    });
    const venueChart = new VenueChart(venuePanel.body, { settings, strings, store });
    const accessChart = new ShareBar(accessPanel.body, {
        strings, locale,
        onSelect: value => store.toggle('access', value),
        formatLabel: label.access,
        // Drawn as a neutral well: it is the absence of an answer.
        recessive: new Set(['unknown'])
    });
    const subjectsHint = el('p', { class: 'explore-hint' });
    const subjectsBars = el('div');
    subjectsPanel.body.append(subjectsHint, subjectsBars);
    const subjectChart = ranking(subjectsBars, 'gnd', subjectsPanel.title, { formatLabel: label.heading });

    const openalex = new Layer(() => {
        const { meta, publications } = store.getState();
        return service.loadOpenAlex(meta, publications.length);
    }, strings);
    const analysis = new Analysis(analysisPanel.body, {
        guard,
        sections: [
            ...registerSections({ store, strings: extra, ui: strings, locale, typeLabel: types.label, exporter }),
            ...enrichedSections({ store, strings, locale, openalex, d3, tooltip, themePanel, regionPanel, exporter }),
            ...extraSections({ store, strings, locale, service, openalex, d3, topojson, tooltip, themePanel, exporter })
        ]
    });

    const list = new PublicationList(listPanel.body, {
        settings, strings, locale,
        formatLabel: types.label,
        enrichment: {
            person: personOf,
            themeLabel: label.theme, themeSlot,
            languageName: label.language,
            onTheme: id => store.toggle('theme', id),
            placeLabel: label.place,
            onPlace: id => store.toggle('place', id),
            headingLabel: label.heading,
            onHeading: id => store.toggle('gnd', id)
        }
    });

    // --- Rendering ----------------------------------------------------------

    /** The whole register's year span: the slider's limits and the default axis. */
    let fullExtent = null;

    /** One derived value per selection and key: a filter leaves most selections as they were. */
    const derived = new WeakMap();
    function memo(records, key, calculate) {
        if (!derived.has(records)) derived.set(records, new Map());
        const cache = derived.get(records);
        if (!cache.has(key)) cache.set(key, calculate(records));
        return cache.get(key);
    }

    /** Says that the data is loading or did not load, in place of the panels. */
    function renderStatus(state) {
        const ready = state.status === 'ready';
        status.hidden = ready;
        panels.hidden = nav.element.hidden = !ready;
        actions.render(ready);
        if (ready) {
            status.replaceChildren();
        } else if (state.status === 'loading') {
            status.replaceChildren(el('p', { class: 'status', text: strings.loading }));
        } else {
            status.replaceChildren(el('div', { class: 'status status--error' }, [
                el('p', { text: strings.error }),
                el('button', { class: 'button', type: 'button', text: strings.retry, on: { click: () => store.load() } })
            ]));
        }
        return ready;
    }

    /** What is fixed once the data is in. */
    function configure(state) {
        fullExtent ??= yearExtent(state.publications);
        types.learn(state.publications);
        header.render(state.meta);
        if (state.themes && !themePanel.themes) {
            themePanel.configure(state.themes);
            themesPanel.section.hidden = false;
        }
        if (state.regions && !regionPanel.regions) {
            regionPanel.configure(state.regions);
            regionsPanel.section.hidden = false;
        }
        if (state.subjects && subjectsPanel.section.hidden) {
            subjectsPanel.section.hidden = false;
            subjectsHint.textContent = fill(strings.subjectsHint, {
                with: formatNumber(state.subjects.coverage.withHeadings, locale),
                books: formatNumber(state.subjects.coverage.books, locale)
            });
        }
        nav.render();
    }

    /**
     * A range of several years — from the slider or the selects — zooms the
     * axis to it, as a reader dragging a slider expects. A single year, usually
     * a clicked column, keeps the whole axis with that column marked, so the
     * next year is still there to click.
     */
    function renderTimeline({ years, type }) {
        if (!fullExtent) return;
        const zoomed = Boolean(years && years[0] < years[1]);
        timelineSeries = stackedYearSeries(store.select('years'), zoomed ? years : fullExtent, types.seriesOf, types.order);
        timeline.render({
            series: timelineSeries,
            order: types.order,
            selectedYears: zoomed ? null : years,
            selectedSeries: types.selection(type)
        });
    }

    /** Each view with its drawing; one that fails says so and leaves the others alone. */
    function renderViews(state, filtered) {
        const { filters } = state;
        const ranked = (dimension, count) => memo(store.select(dimension), dimension, records => rank(count(records)));
        const draw = (view, run) => guard.run(view, run);

        // Each chart is counted against everything *except* its own dimension,
        // so selecting one bar leaves the alternatives visible to switch to.
        draw(timeline, () => renderTimeline(filters));
        draw(typeChart, () => typeChart.render(ranked('type', countTypes), filters.type));
        draw(authorChart, () => authorChart.render(ranked('author', records => countValues(records, record => record.authors)), filters.author));
        draw(venueChart, () => venueChart.render(store.select('venue'), filters.venue));
        draw(themePanel, () => themePanel.render(state, store.select('theme'), filtered));
        draw(regionPanel, () => regionPanel.render(state, store.select('place'), filtered));
        draw(subjectChart, () => subjectChart.render(ranked('gnd', records => countValues(records, record => record.gnd)), filters.gnd));
        draw(yearRange, () => yearRange.render(fullExtent, filters.years));
        draw(languageChart, () => languageChart.render(ranked('lang', records => countValues(records, record => record.lang ?? UNDETERMINED)), filters.lang));
        draw(accessChart, () => accessChart.render(memo(store.select('access'), 'access', records => {
            const counts = countValues(records, accessOf);
            return ACCESS.filter(key => counts.get(key)).map(key => ({ key, count: counts.get(key) }));
        }), filters.access));
        draw(profiles, () => profiles.render(filters.author, state.people));
        network.render();
        draw(analysis, () => analysis.render(filtered, state.publications, filters));
        draw(list, () => {
            list.render(filtered);
            if (!filtered.length) {
                list.container.append(el('button', {
                    type: 'button', class: 'button', text: extra.reset, on: { click: () => store.clearFilters() }
                }));
            }
        });
    }

    function render(state, previous) {
        if (!renderStatus(state)) return;
        configure(state);
        writeParams(encodeFilters(state.filters), FILTER_KEYS);

        const filtered = store.select();
        if (previous && previous.filters !== state.filters) list.resetPaging();
        summary.render(filtered, state.publications, !isEmpty(state.filters));
        filterBar.render(state, fullExtent);
        filterDock.render(state.filters, filtered.length, state.publications.length);
        renderViews(state, filtered);
    }

    // A filter change re-lays the page above the reader: keep their place
    // (see utils/reading-place.js).
    const unsubscribe = store.subscribe((state, previous) => {
        const chain = previous && previous.filters !== state.filters && state.status === 'ready' ? place.mark() : null;
        render(state, previous);
        place.restore(chain);
    });
    render(store.getState(), null);
    store.load();

    const restore = () => {
        // Whatever a control was about to send belongs to the view being left.
        yearRange.cancel();
        filterBar.cancel();
        store.replaceFilters(decodeFilters(location.search));
    };
    window.addEventListener('popstate', restore);
    bindLifecycle({
        suspend: () => network.suspend(),
        resume: () => network.resume(),
        destroy: () => {
            window.removeEventListener('popstate', restore);
            unsubscribe();
            for (const component of [
                place, summary, filterBar, filterDock, nav, timeline, typeChart, authorChart, venueChart, themePanel, regionPanel,
                subjectChart, yearRange, languageChart, accessChart, profiles, network, list, tooltip, analysis
            ]) component.destroy();
            store.destroy();
        }
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
else bootstrap();
