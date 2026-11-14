import { el, replaceContent, saveMenu } from '../shared/dom.js';
import { timelineSVG } from '../shared/chart-export.js';
import { fileName, snapshot } from '../shared/snapshot.js';
import { bindLifecycle } from '../shared/state-url.js';
const results = document.getElementById('results');
const fixture = document.getElementById('fixture');
let failures = 0;
function assert(value, message) { if (!value) throw new Error(message); }
async function test(name, run) {
    try { await run(); results.append(el('li', { text: `PASS: ${name}` })); }
    catch (error) { failures++; results.append(el('li', { text: `FAIL: ${name}: ${error.message}` })); }
}
await test('Replacing chart rows retains keyboard focus by stable key', () => {
    const row = key => el('button', { dataset: { key }, text: key });
    fixture.replaceChildren(row('a'), row('b')); fixture.lastChild.focus();
    replaceContent(fixture, row('b'), row('a'));
    assert(document.activeElement.dataset.key === 'b', 'Focus moved away from selected row');
    replaceContent(fixture, row('c'));
    assert(document.activeElement.dataset.key === 'c', 'No neighboring focus fallback');
});
await test('Comparison intensity is serialized as a CSS custom property', () => {
    const cell = el('div', { style: { '--share': '50%' } });
    assert(cell.style.getPropertyValue('--share') === '50%', 'Missing intensity');
});
await test('SVG export preserves full scope, counts, source and locale and rasterizes', async () => {
    const scope = 'author: Example '.repeat(30);
    const xml = timelineSVG([{year:2025,total:7},{year:2026,total:3}], { title:'Publikationen', source:'https://www.zmo.de/', datasetId:'fixture', scope, locale:'de' });
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
    assert(!doc.querySelector('parsererror'), 'Invalid SVG');
    assert(doc.querySelector('desc').textContent.includes(scope), 'Scope truncated');
    assert(doc.documentElement.textContent.includes('Quelle:'), 'Wrong locale');
    assert(doc.documentElement.textContent.includes('7'), 'Count omitted');
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = `data:image/svg+xml,${encodeURIComponent(xml)}`; });
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image,0,0);
    assert(canvas.toDataURL('image/png').startsWith('data:image/png;base64,'), 'PNG unavailable');
});
await test('A chart snapshot renders the styled node, its title and scope to a PNG', async () => {
    const node = el('div', {}, [el('button', { class: 'panel__fullscreen', text: 'control' }),
        el('div', { style: { height: '40px', background: 'rgb(200, 30, 30)' } })]);
    fixture.replaceChildren(node);
    const blob = await snapshot(node, { title: 'Titel', scope: 'Filter: 2020', footer: 'Quelle', scale: 1 });
    assert(blob.type === 'image/png' && blob.size > 500, 'No PNG');
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let red = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > 180 && data[i + 1] < 60 && data[i + 2] < 60) red++;
    assert(red > 1000, 'The node was not drawn');
    assert(fileName('Sprache des Titels (GND)') === 'zmo-sprache-des-titels-gnd.png', 'Unexpected file name');
    assert(fileName('Open access', 'zmo', 'csv') === 'zmo-open-access.csv', 'Unexpected CSV file name');
    assert(!document.querySelector('.snapshot'), 'The measuring copy was left on the page');
});
await test('A snapshot of a chart that is not laid out fails instead of saving nothing', async () => {
    const closed = el('details', {}, [el('summary', { text: 'closed' }), el('div', { text: 'hidden chart' })]);
    fixture.replaceChildren(closed);
    let failed = false;
    try { await snapshot(closed.lastChild, { title: 'x' }); } catch { failed = true; }
    assert(failed, 'No error for a node inside a closed <details>');
});
await test('The save menu opens, moves, closes with Escape and reports a failure', async () => {
    const ran = [];
    const menu = saveMenu({ save: 'Save', failed: 'Failed' }, [
        { label: 'PNG', run: () => ran.push('png') },
        null,
        { label: 'Broken', run: () => Promise.reject(new Error('Nothing to export')) }
    ]);
    fixture.replaceChildren(menu);
    const trigger = menu.querySelector('[aria-haspopup="menu"]');
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    assert(items.length === 2, 'Absent items were not skipped');
    assert(menu.hasAttribute('data-no-export'), 'The menu would appear in the picture');
    trigger.click();
    assert(trigger.getAttribute('aria-expanded') === 'true' && document.activeElement === items[0], 'Opening did not focus the first item');
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    assert(document.activeElement === items[1], 'ArrowDown did not move');
    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(trigger.getAttribute('aria-expanded') === 'false' && document.activeElement === trigger, 'Escape did not close and return focus');
    trigger.click(); items[0].click();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert(ran.join() === 'png', 'The item did not run');
    trigger.click(); items[1].click();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert(trigger.classList.contains('panel__export--failed'), 'The failure was not shown');
    assert(menu.querySelector('[role="status"]').textContent === 'Failed', 'The failure was not announced');
});
await test('Persisted page lifecycle suspends and resumes before final disposal', () => {
    const calls = [];
    bindLifecycle({suspend:()=>calls.push('suspend'),resume:()=>calls.push('resume'),destroy:()=>calls.push('destroy')});
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}));
    assert(calls.join(',') === 'suspend,resume,destroy', calls.join(','));
});
await test('Word explorer restores comparison URL before initial resize notifications', async () => {
    const frame = el('iframe', { title: 'Word URL regression', src: '../units_wordcloud/en/?unit=combined&count=25&view=compare&find=history&sort=distinctive' });
    fixture.append(frame);
    await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => { clearInterval(check); reject(new Error('Comparison did not load')); }, 20000);
        const check = setInterval(() => {
            if (!frame.contentDocument?.querySelector('.explore-table tbody tr')) return;
            clearInterval(check); clearTimeout(deadline); resolve();
        }, 100);
    });
    const params = new URLSearchParams(frame.contentWindow.location.search);
    assert(params.get('view') === 'compare' && params.get('find') === 'history' && params.get('sort') === 'distinctive', 'Initial URL was overwritten');
    assert(frame.contentDocument.querySelector('input[type="search"]').value === 'history', 'Search was not restored');
    frame.remove();
});
await test('Missing cloud scripts retain exact counts and keyboard term controls', async () => {
    const frame = el('iframe', { title: 'Cloud fallback regression', src: './cloud-fallback.html' });
    fixture.append(frame);
    await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => { clearInterval(check); reject(new Error('Fallback did not load')); }, 20000);
        const check = setInterval(() => {
            if (!frame.contentDocument?.querySelector('.word-list-item')) return;
            clearInterval(check); clearTimeout(deadline); resolve();
        }, 100);
    });
    assert(frame.contentDocument.body.dataset.view === 'list', 'Exact-count view not selected');
    assert(frame.contentDocument.querySelector('.word-list-item').tagName === 'BUTTON', 'Terms are not keyboard controls');
    frame.remove();
});
fixture.replaceChildren();
document.getElementById('status').textContent = failures ? `${failures} checks failed` : 'All 9 browser checks passed';
