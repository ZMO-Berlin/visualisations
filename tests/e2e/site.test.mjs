/**
 * The site in a real browser: what the unit tests cannot see.
 *
 * Most of these describe a fault that was once on the site — a chart that did
 * not come back after an error, a slider that could not be opened again, a
 * tooltip off by the scroll position. Run with `npm test` in this directory.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serve } from './server.mjs';

// `require` rather than `import`, so that a globally installed Playwright serves too.
const { chromium } = createRequire(import.meta.url)('playwright');

const DESKTOP = { width: 1366, height: 850 };
const PHONE = { width: 390, height: 844 };
const DASHBOARD = '/publications_dashboard/en/';
const CLOUD = '/units_wordcloud/en/';

let browser;
let site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser?.close(); await site?.close(); });

/** A page of its own, with everything it complained about in `page.problems`. */
async function open(path, { ready, prepare, ...options } = {}) {
    const context = await browser.newContext({ viewport: DESKTOP, locale: 'en-GB', ...options });
    const page = await context.newPage();
    page.problems = [];
    page.on('pageerror', error => page.problems.push(error.message));
    page.on('console', message => { if (['error', 'warning'].includes(message.type())) page.problems.push(message.text()); });
    page.on('request', request => {
        const { protocol, origin } = new URL(request.url());
        if (protocol.startsWith('http') && origin !== site.origin) page.problems.push(`request to ${request.url()}`);
    });
    await prepare?.(page);
    await page.goto(site.origin + path);
    if (ready !== null) await page.waitForSelector(ready ?? (path.includes('dashboard') ? '.list__item' : '#wordcloud text'));
    return page;
}

const search = page => new URLSearchParams(new URL(page.url()).search);
const until = (page, name, value) => page.waitForFunction(
    ([key, wanted]) => new URLSearchParams(location.search).get(key) === wanted, [name, value]);

/** Runs `body` with a page and closes it, whether or not the test passes. */
const visit = (path, options, body) => async () => {
    const page = await open(path, options);
    try { await body(page); } finally { await page.context().close(); }
};

describe('every page', { concurrency: 4 }, () => {
    for (const app of ['', '/units_wordcloud', '/publications_dashboard']) for (const locale of ['en', 'de']) for (const viewport of [DESKTOP, PHONE]) {
        const path = `${app}/${locale}/`;
        test(`${path} at ${viewport.width}px loads cleanly and fits`, visit(path, { viewport, ready: app ? undefined : '.site-bar__logo' }, async page => {
            await page.waitForLoadState('networkidle');
            assert.deepEqual(page.problems, []);
            const { width, headings, language } = await page.evaluate(() => ({
                width: document.documentElement.scrollWidth, headings: document.querySelectorAll('h1').length,
                language: document.documentElement.lang
            }));
            assert.ok(width <= viewport.width, `scrolls sideways: ${width}px`);
            assert.equal(headings, 1);
            assert.equal(language, locale);
        }));
    }

    test('the skip link is the first stop and leads to the content', visit(DASHBOARD, {}, async page => {
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.className), 'skip-link');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
    }));

    for (const [language, locale] of [['en', 'en-GB'], ['de', 'de-DE']]) {
        test(`a shared link without a language keeps its view on the way to /${language}/`,
            visit('/publications_dashboard/?author=Freitag%2C%20Ulrike&from=2015#publication-results', { locale, ready: null }, async page => {
                await page.waitForURL(`**/publications_dashboard/${language}/**`);
                await page.waitForSelector('.list__item');
                assert.equal(search(page).get('author'), 'Freitag, Ulrike');
                assert.equal(search(page).get('from'), '2015');
                assert.equal(new URL(page.url()).hash, '#publication-results');
            }));
    }

    test('the checks of the shared modules pass', visit('/tests/browser.html', { ready: null }, async page => {
        await page.waitForFunction(() => !document.getElementById('status').textContent.startsWith('Running'), null, { timeout: 60000 });
        const results = await page.locator('#results li').allTextContents();
        assert.ok(results.length >= 9);
        assert.deepEqual(results.filter(line => !line.startsWith('PASS')), []);
    }));
});

describe('the dashboard', { concurrency: 4 }, () => {
    const range = page => page.locator('.year-range__input');
    const total = page => page.locator('.command__counts').textContent();

    test('searching narrows every view, and clearing restores it', visit(DASHBOARD, {}, async page => {
        const whole = await total(page);
        await page.locator('.control__input').fill('islam');
        await until(page, 'q', 'islam');
        assert.notEqual(await total(page), whole);
        // The suggestions lie over the chips until they are dismissed.
        await page.keyboard.press('Escape');
        await page.locator('.chips .chip__remove').first().click();
        await until(page, 'q', null);
        assert.equal(await total(page), whole);
        assert.equal(await page.locator('.control__input').inputValue(), '');
    }));

    test('going back undoes a filter in the page as well as in the address', visit(DASHBOARD, {}, async page => {
        const whole = await total(page);
        const from = range(page).first();
        await from.focus();
        for (let step = 0; step < 6; step++) await page.keyboard.press('ArrowRight');
        await until(page, 'from', '2000');
        await page.evaluate(() => { history.replaceState(null, '', '?'); dispatchEvent(new PopStateEvent('popstate')); });
        await page.waitForFunction(wanted => document.querySelector('.command__counts').textContent === wanted, whole);
        assert.equal(await from.inputValue(), await from.getAttribute('min'));
    }));

    test('years outside the register are clamped to it', visit(`${DASHBOARD}?from=1000&to=9999`, {}, async page => {
        assert.ok(await page.locator('.column').count() < 100);
        assert.equal(search(page).get('from'), null);
        assert.equal(search(page).get('to'), null);
    }));

    for (const [year, direction, key, moved] of [['2026', -1, 'from', 'to'], ['2010', 1, 'to', 'from'], ['2010', -1, 'from', 'to']]) {
        test(`a slider with both handles on ${year} opens ${direction < 0 ? 'down' : 'up'}wards`, visit(`${DASHBOARD}?from=${year}&to=${year}`, {}, async page => {
            const input = range(page).first();
            await input.scrollIntoViewIfNeeded();
            const [box, min, max] = [await input.boundingBox(), Number(await input.getAttribute('min')), Number(await input.getAttribute('max'))];
            // The handles' centres run from half a handle inside either end.
            const x = box.x + 9 + (Number(year) - min) / (max - min) * (box.width - 18);
            const y = box.y + box.height / 2;
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + direction * 200, y, { steps: 6 });
            await page.mouse.up();
            await page.waitForFunction(([name, old]) => new URLSearchParams(location.search).get(name) !== old, [key, year]);
            assert.equal(search(page).get(moved), year);
        }));
    }

    test('a chart that failed once draws again at the next change', visit(DASHBOARD, {}, async page => {
        const bars = page.locator('.bars').first();
        const before = await page.locator('.bars').count();
        await page.evaluate(async () => {
            const { BarChart } = await import('/publications_dashboard/src/components/charts/BarChart.js');
            const { render } = BarChart.prototype;
            BarChart.prototype.render = () => { throw new Error('once'); };
            window.repair = () => { BarChart.prototype.render = render; };
        });
        await page.locator('.control__input').fill('islam');
        await until(page, 'q', 'islam');
        assert.ok(await page.getByText('This chart is unavailable').first().isVisible());
        await page.evaluate(() => window.repair());
        await page.locator('.control__input').fill('');
        await until(page, 'q', null);
        await bars.waitFor();
        assert.equal(await page.locator('.bars').count(), before);
        assert.equal(await page.getByText('This chart is unavailable').count(), 0);
    }));

    test('data that did not arrive can be asked for again', visit(DASHBOARD, {
        prepare: async page => {
            let calls = 0;
            await page.route('**/data/openalex.json', route => (calls++ ? route.continue() : route.abort()));
        }
    }, async page => {
        const section = page.locator('.analysis-section', { has: page.locator('summary', { hasText: 'Citations (OpenAlex)' }) });
        await section.locator('summary').first().click();
        await section.getByRole('button', { name: 'Try again' }).click();
        await section.locator('.citations').waitFor();
    }));

    test('every section of "Explore patterns" opens without an error', visit('/publications_dashboard/de/', {}, async page => {
        for (const summary of await page.locator('.analysis-section > summary').all()) await summary.click();
        await page.locator('.choropleth').waitFor();
        await page.locator('.citations').waitFor();
        await page.waitForLoadState('networkidle');
        assert.deepEqual(page.problems, []);
    }));

    test('a chart is one tab stop, and the arrow keys move inside it', visit(DASHBOARD, {}, async page => {
        const columns = page.locator('.column');
        assert.equal(await page.locator('.column[tabindex="0"]').count(), 1);
        await columns.first().focus();
        await page.keyboard.press('End');
        assert.equal(await columns.last().evaluate(node => node === document.activeElement), true);
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => new URLSearchParams(location.search).has('from'));
        assert.equal(search(page).get('from'), search(page).get('to'));
    }));

    test('the co-authorship graph opens with its authors in view', visit(DASHBOARD, {}, async page => {
        await page.locator('summary', { hasText: /^Co-authorship$/ }).click();
        await page.locator('.network__node').first().waitFor();
        const outside = await page.evaluate(() => {
            const frame = document.querySelector('.network').getBoundingClientRect();
            return [...document.querySelectorAll('.network__node')].filter(node => {
                const box = node.getBoundingClientRect();
                return box.right < frame.left || box.left > frame.right || box.bottom < frame.top || box.top > frame.bottom;
            }).length;
        });
        assert.equal(outside, 0);
    }));

    test('the timeline shows every year on a phone', visit(DASHBOARD, { viewport: PHONE }, async page => {
        const panel = await page.locator('.panel', { has: page.locator('.timeline') }).first().boundingBox();
        for (const column of [page.locator('.column').first(), page.locator('.column').last()]) {
            const box = await column.boundingBox();
            assert.ok(box.x >= panel.x && box.x + box.width <= panel.x + panel.width);
        }
    }));
});

describe('the word cloud', { concurrency: 4 }, () => {
    test('the tooltip is beside the pointer on a scrolled page', visit(CLOUD, { viewport: { width: 1366, height: 700 } }, async page => {
        await page.evaluate(() => scrollTo(0, 300));
        assert.ok(await page.evaluate(() => scrollY) > 100);
        const word = page.locator('#wordcloud text').first();
        const box = await word.boundingBox();
        const pointer = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        await page.mouse.move(pointer.x, pointer.y);
        await page.locator('#tooltip.visible').waitFor();
        const tip = await page.locator('#tooltip').boundingBox();
        assert.ok(Math.abs(tip.y + tip.height - pointer.y) < 60, `${tip.y} for a pointer at ${pointer.y}`);
        assert.match(await page.locator('#tooltip').textContent(), new RegExp(await word.textContent()));
    }));

    test('the words use the whole palette', visit(CLOUD, {}, async page => {
        const colours = await page.locator('#wordcloud text').evaluateAll(words => new Set(words.map(word => word.style.fill)).size);
        assert.equal(colours, 6);
    }));

    test('the units are one tab stop, chosen with the arrow keys', visit(CLOUD, {}, async page => {
        await page.locator('[role="radio"][tabindex="0"]').focus();
        await page.keyboard.press('ArrowRight');
        await until(page, 'unit', 'State_Society');
        assert.equal(await page.locator('[role="radio"][aria-checked="true"]').textContent(), 'State and Society');
        assert.equal(await page.locator('[role="radio"][tabindex="0"]').count(), 1);
    }));

    test('saving gives a picture of the cloud', visit(CLOUD, {}, async page => {
        const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#saveButton').click()]);
        assert.equal(file.suggestedFilename(), 'zmo-word-cloud-all-research-units.png');
        assert.equal(await file.failure(), null);
        assert.deepEqual(page.problems, []);
    }));

    test('the comparison is in the language of the page, and its data can be asked for again', visit('/units_wordcloud/de/?view=compare&sort=distinctive', {
        ready: '.vocabulary-panel button',
        prepare: async page => {
            let calls = 0;
            await page.route('**/data/vocabulary.json', route => (calls++ ? route.continue() : route.abort()));
        }
    }, async page => {
        await page.getByRole('button', { name: 'Erneut versuchen' }).click();
        await page.locator('.explore-table tbody tr').first().waitFor();
        assert.match(await page.locator('.explore-table caption').textContent(), /^Datensatz /);
        const text = await page.locator('.vocabulary-panel').textContent();
        assert.doesNotMatch(text, /Dataset|occurrences|\d,\d{3}/);
    }));

    test('a term leads to the passages it occurs in, and into the address', visit(CLOUD, {}, async page => {
        await page.locator('.word-list-item').first().click();
        await page.locator('.source-passage').first().waitFor();
        assert.equal(search(page).get('view'), 'context');
        assert.equal(search(page).get('term'), await page.locator('.vocabulary-panel h2').textContent());
    }));

    test('words do not animate for a reader who asked for less motion', visit(CLOUD, { reducedMotion: 'reduce' }, async page => {
        const word = page.locator('#wordcloud text').last();
        const size = () => word.evaluate(node => parseFloat(getComputedStyle(node).fontSize));
        const resting = await size();
        await word.dispatchEvent('mouseover');
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(Math.abs(await size() - resting * 1.2) < 0.1);
    }));

    test('a unit out of sight on a phone is announced by a faded edge', visit(CLOUD, { viewport: PHONE }, async page => {
        await page.locator('.segmented.scroll-cue--after').waitFor();
    }));
});
