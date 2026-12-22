/** Checks of the pages as files: what they load, link to and say in each language. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const APPS = ['', 'units_wordcloud/', 'publications_dashboard/'];
const REDIRECTS = APPS.map(app => `${app}index.html`);
const PAGES = APPS.flatMap(app => ['en', 'de'].map(locale => `${app}${locale}/index.html`));
const read = path => readFile(new URL(path, ROOT), 'utf8');

test('pages load every script and stylesheet from this site, and each file exists', async () => {
    for (const page of [...PAGES, ...REDIRECTS]) {
        const html = await read(page);
        const loaded = [...html.matchAll(/<(?:script|img)[^>]*\ssrc="([^"]+)"|<link rel="(?:stylesheet|icon|apple-touch-icon)" href="([^"]+)"/g)]
            .map(match => match[1] ?? match[2]);
        for (const reference of loaded) {
            assert.doesNotMatch(reference, /^(https?:)?\/\//, `${page} loads ${reference}`);
            assert.ok(existsSync(fileURLToPath(new URL(reference, new URL(page, ROOT)))), `${page}: ${reference} is missing`);
        }
    }
});

test('the vendored scripts are the published builds, and all of them are listed', async () => {
    const readme = await read('shared/vendor/README.md');
    const listed = [...readme.matchAll(/^\| `([^`]+)` \|.*\| `([A-Za-z0-9+/=]{64})` \|$/gm)].map(([, file, hash]) => [file, hash]);
    const scripts = (await readdir(new URL('shared/vendor/', ROOT))).filter(name => name.endsWith('.js')).sort();
    assert.deepEqual(listed.map(([file]) => file).sort(), scripts);
    for (const [file, hash] of listed) {
        const content = await readFile(new URL(`shared/vendor/${file}`, ROOT));
        assert.equal(createHash('sha384').update(content).digest('base64'), hash, file);
    }
});

test('every page has one main landmark and a skip link that leads to it', async () => {
    for (const page of PAGES) {
        const html = await read(page);
        assert.equal(html.match(/<main\b/g)?.length, 1, page);
        assert.match(html, /<body>\s*<a class="skip-link" href="#main">/, page);
        assert.match(html, /<main[^>]*\sid="main"[^>]*\stabindex="-1"/, page);
    }
});

test('the language redirects keep the query and the fragment', async () => {
    for (const page of REDIRECTS) {
        assert.match(await read(page), /window\.location\.replace\(.*window\.location\.search \+ window\.location\.hash\)/, page);
    }
});

/** Every key path of a strings object, with the placeholders its text holds. */
function shape(value, path = '') {
    if (value && typeof value === 'object') {
        return Object.entries(value).flatMap(([key, child]) => shape(child, path ? `${path}.${key}` : key)).sort();
    }
    const placeholders = typeof value === 'string' ? [...new Set(value.match(/\{\w+\}/g) ?? [])].sort().join('') : typeof value;
    return [`${path} ${placeholders}`];
}

test('English and German say the same things, with the same placeholders', async () => {
    const dashboard = await import('../publications_dashboard/src/utils/translations.js');
    const cloud = await import('../units_wordcloud/src/utils/translations.js');
    const { exploreStrings } = await import('../shared/explore-strings.js');
    const { STRINGS } = await import('../shared/site-bar.js');
    for (const [name, get] of [
        ['dashboard', dashboard.getTranslations], ['word cloud', cloud.getTranslations],
        ['explore', exploreStrings], ['site bar', locale => STRINGS[locale]]
    ]) {
        assert.notEqual(get('de'), get('en'), name);
        assert.deepEqual(shape(get('de')), shape(get('en')), name);
    }
});

test('a dry run of a data refresh is marked, and the deployment does not date the data by it', async () => {
    for (const name of ['update-word-data', 'update-publication-data']) {
        assert.match(await read(`.github/workflows/${name}.yml`), /^run-name: .*inputs\.dry_run && ' \(dry run\)'/m, name);
    }
    const deploy = await read('.github/workflows/deploy.yml');
    assert.match(deploy, /branch=main/);
    assert.match(deploy, /endswith\("\(dry run\)"\) \| not/);
});
