import { ConfigManager } from './config/ConfigManager.js';
import { ErrorManager } from './utils/ErrorManager.js';
import { AppStore } from './store/AppStore.js';
import { WordCloudService } from './services/WordCloudService.js';
import { WordCloud } from './components/wordcloud/WordCloud.js';
import { WordList } from './components/WordList.js';
import { Menu } from './components/Menu.js';
import { ContextStrip } from './components/ContextStrip.js';
import { Explorer } from './components/Explorer.js';
import { getLocale, getTranslations } from './utils/translations.js';
import { writeParams, bindLifecycle } from '../../shared/state-url.js';
import { el } from '../../shared/dom.js';
import { exploreStrings } from '../../shared/explore-strings.js';
import { fileName, savePng } from '../../shared/snapshot.js';

/** Everything the address of this page can hold. */
const PARAMS = ['unit', 'count', 'view', 'term', 'sort', 'find'];

/** The cloud, or null where d3 or d3-cloud did not load; the list stands in for it. */
function createCloud(options) {
    if (!window.d3?.layout?.cloud) return null;
    try {
        return new WordCloud('#wordcloud', options);
    } catch (error) {
        console.error('[ZMO] the cloud is unavailable', error);
        return null;
    }
}

function bootstrap() {
    const locale = getLocale();
    const strings = exploreStrings(locale);
    const translations = getTranslations();
    const config = new ConfigManager({ paths: { basePath: new URL('../', import.meta.url).href.replace(/\/$/, '') } });
    const errorManager = new ErrorManager();
    const service = new WordCloudService({ config });
    const store = new AppStore({ config, errorManager, wordCloudService: service });

    const context = new ContextStrip('context', { config, store });
    const wordList = new WordList('wordlist');
    const cloud = createCloud({ config, store });
    cloud?.setWordList(wordList);

    /** Saves the drawn cloud under the page's title, with what it shows. */
    const save = () => {
        const { selectedUnit, currentWords } = store.getState();
        const shown = translations.wordsShown.replace('{n}', new Intl.NumberFormat(locale).format(currentWords.length));
        const unit = context.unitLabel(selectedUnit);
        return savePng(document.querySelector('#wordcloud svg'), {
            title: translations.title, scope: `${unit} · ${shown}`, footer: translations.source,
            name: fileName(unit, 'zmo-word-cloud')
        });
    };
    const menu = new Menu('controls', { config, store, save });
    const status = el('div', { class: 'view-status', role: 'status' });
    document.getElementById('controls').after(status);

    // Resize notifications can arrive before fonts and initial URL state load.
    let restoring = true;
    const sync = () => {
        if (restoring) return;
        const { selectedUnit, wordCount } = store.getState();
        writeParams([
            ['unit', selectedUnit], ['count', String(wordCount)], ['view', explorer.view], ['sort', explorer.sort],
            ...(explorer.query ? [['find', explorer.query]] : []),
            ...(explorer.term ? [['term', explorer.term]] : [])
        ], PARAMS);
    };
    const explorer = new Explorer({ store, locale, onChange: sync });
    const selectTerm = term => explorer.selectTerm(term);
    wordList.onSelectWord = selectTerm;
    if (cloud) cloud.renderer.onSelectWord = selectTerm;

    const load = (unit, count) => store.updateWordCloud(unit, count).catch(() => { /* in the store's error state */ });
    const unsubscribe = store.subscribe((state, previous) => {
        if (state.currentWords !== previous.currentWords) wordList.updateWords(state.currentWords);
        status.replaceChildren(...(state.error
            ? [strings.loadError, ' ', el('button', { type: 'button', text: strings.retry, on: { click: () => load(state.selectedUnit, state.wordCount) } })]
            : cloud ? [] : [strings.chartFailed]));
        menu.saveButton.setAvailable(Boolean(cloud) && !state.isLoading && state.currentWords.length > 0);
        sync();
    });

    const restore = () => {
        const params = new URLSearchParams(location.search);
        const unit = config.getUnits().some(({ value }) => value === params.get('unit')) ? params.get('unit') : service.getDefaultUnit();
        const count = /^\d+$/.test(params.get('count') ?? '') ? Number(params.get('count')) : service.getDefaultWordCount();
        const view = params.get('view') ?? 'cloud';
        restoring = true;
        explorer.restore({ term: params.get('term'), query: params.get('find'), sort: params.get('sort') });
        explorer.setView(!cloud && view === 'cloud' ? 'list' : view, false);
        load(unit, count);
        restoring = false;
        sync();
    };
    window.addEventListener('popstate', restore);

    // The cloud measures its words, so it waits for the face they are set in.
    let destroyed = false;
    const { family } = config.getFontConfig();
    (document.fonts?.load(`400 48px ${family}`) ?? Promise.resolve()).catch(() => {}).then(() => { if (!destroyed) restore(); });

    bindLifecycle({
        suspend: () => cloud?.layoutManager.cancel(),
        resume: () => cloud?.scheduleRedraw(),
        destroy: () => {
            destroyed = true;
            window.removeEventListener('popstate', restore);
            unsubscribe();
            for (const part of [explorer, menu, context, wordList, cloud, store, errorManager]) part?.destroy();
        }
    });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
else bootstrap();
