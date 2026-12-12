// Runs matcher.js + content.js in a vm against a fake page, to exercise the SPA watcher.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function loadPage(startUrl, store) {
  let href = startUrl;
  const changeListeners = [];
  const windowListeners = {};
  const docEl = { style: {}, innerHTML: '' };
  const page = { reloads: 0, timers: [] };

  const ctx = {
    console: { log() {}, error() {} },
    URL,
    setInterval: (f, ms) => { const t = setInterval(f, ms); page.timers.push(t); return t; },
    clearInterval,
    MutationObserver: class { observe() {} },
    location: {
      get href() { return href; },
      get hostname() { return new URL(href).hostname; },
      reload() { page.reloads++; }
    },
    document: { documentElement: docEl, body: null, querySelector: () => true },
    chrome: {
      storage: {
        sync: { get: async () => ({ ...store }) },
        onChanged: { addListener: f => changeListeners.push(f) }
      }
    }
  };
  ctx.window = ctx;
  ctx.window.stop = () => {};
  ctx.window.addEventListener = (n, f) => { (windowListeners[n] ||= []).push(f); };
  ctx.window.removeEventListener = (n, f) => {
    windowListeners[n] = (windowListeners[n] || []).filter(g => g !== f);
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['matcher.js', 'content.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx);
  }
  await sleep(20);

  page.isBlockScreen = () => docEl.innerHTML.includes('Website Blocked');
  page.hasBeforeUnload = () => (windowListeners.beforeunload || []).length > 0;
  page.spaNavigate = async url => { href = url; await sleep(500); };
  page.changeStorage = changes => changeListeners.forEach(f => f(changes, 'sync'));
  page.close = () => page.timers.forEach(clearInterval);
  return page;
}

test('content: a hard load of a blocked path shows the block screen', async () => {
  const page = await loadPage('https://youtube.com/shorts/abc', { blockedSites: ['youtube.com/shorts'] });
  assert.strictEqual(page.isBlockScreen(), true);
  page.close();
});

test('content: SPA navigation into a blocked path reloads instead of blocking in-page', async () => {
  const page = await loadPage('https://youtube.com/', { blockedSites: ['youtube.com/shorts'] });
  await page.spaNavigate('https://youtube.com/shorts/abc');
  // A real navigation lands on DNR or the document_start check, stops the old SPA (and its
  // media), and gives Back a real history entry to return to.
  assert.strictEqual(page.reloads, 1);
  assert.strictEqual(page.isBlockScreen(), false);
  assert.strictEqual(page.hasBeforeUnload(), false);
  page.close();
});

test('content: SPA navigation to an allowed path does nothing', async () => {
  const page = await loadPage('https://youtube.com/', { blockedSites: ['youtube.com/shorts'] });
  await page.spaNavigate('https://youtube.com/watch?v=1');
  assert.strictEqual(page.reloads, 0);
  assert.strictEqual(page.isBlockScreen(), false);
  page.close();
});

test('content: a path rule added while the tab is open is enforced', async () => {
  const page = await loadPage('https://youtube.com/', { blockedSites: [] });
  page.changeStorage({ blockedSites: { newValue: ['youtube.com/shorts'] } });
  await page.spaNavigate('https://youtube.com/shorts/abc');
  assert.strictEqual(page.reloads, 1);
  page.close();
});

test('content: turning blocking off stops an open tab from blocking', async () => {
  const page = await loadPage('https://youtube.com/', { blockedSites: ['youtube.com/shorts'] });
  page.changeStorage({ isEnabled: { newValue: false } });
  await page.spaNavigate('https://youtube.com/shorts/abc');
  assert.strictEqual(page.reloads, 0);
  assert.strictEqual(page.isBlockScreen(), false);
  page.close();
});

test('content: removing the path rule stops an open tab from blocking', async () => {
  const page = await loadPage('https://youtube.com/', { blockedSites: ['youtube.com/shorts'] });
  page.changeStorage({ blockedSites: { newValue: [] } });
  await page.spaNavigate('https://youtube.com/shorts/abc');
  assert.strictEqual(page.reloads, 0);
  assert.strictEqual(page.isBlockScreen(), false);
  page.close();
});

test('content: turning blocking on in an open tab starts enforcing path rules', async () => {
  const page = await loadPage('https://youtube.com/', { blockedSites: ['youtube.com/shorts'], isEnabled: false });
  page.changeStorage({ isEnabled: { newValue: true } });
  await page.spaNavigate('https://youtube.com/shorts/abc');
  assert.strictEqual(page.reloads, 1);
  page.close();
});
