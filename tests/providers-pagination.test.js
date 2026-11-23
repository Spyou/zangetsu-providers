const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MAIN = 'https://provider.test';
const PROVIDERS = [
  ['fourkhdhub', 'latest-movies'],
  ['uhdmovies', 'movies'],
  ['hdhub4u', 'bollywood'],
  ['multimovies', 'latest-movies'],
  ['vegamovies', 'netflix'],
  ['kartoons', 'latest-movies'],
  ['anikoto', 'recently-updated'],
  ['torbox', 'popular-movies']
];

const HTML_CARDS = [
  '<div class="movies-grid">',
  '<a href="/movies/item-2"><h3>Item 2</h3><img alt="Item 2" src="/i.jpg"></a>',
  '</div>',
  '<article class="gridlove-post"><div class="entry-image"><a href="/item-2"></a></div>',
  '<h1 class="sanket">Item 2</h1><img src="/i.jpg"></article>',
  '<li class="thumb"><figcaption><a href="/item-2"></a><p>Item 2</p></figcaption>',
  '<img src="/i.jpg"></li>',
  '<article class="item"><h3><a href="/movies/item-2">Item 2</a></h3>',
  '<img alt="Item 2" src="/i.jpg"></article>'
].join('');

function ok(body) { return Promise.resolve({ body: body, headers: {} }); }

function load(name) {
  const requested = [];
  function fakeFetch(url) {
    const u = String(url);
    requested.push(u);
    const pageMatch = u.match(/[?&]page=(\d+)/) || u.match(/\/page\/(\d+)\//);
    const page = pageMatch ? parseInt(pageMatch[1], 10) : 1;
    const over = page > 2;
    if (/(urls|domains)\.json/.test(u)) {
      return ok(JSON.stringify({
        uhdmovies: MAIN, multimovies: MAIN, vegamovies: MAIN,
        '4khdhub': MAIN, HDHUB4u: MAIN, hdhub4u: MAIN
      }));
    }
    if (u.indexOf('/recent-anime') !== -1) {
      return ok(JSON.stringify({ data: over ? [] : [
        { slug: 'recent-2', title: 'Recent 2', poster: '/p.jpg' }
      ] }));
    }
    if (u.indexOf('/api/cloudstream/') !== -1 && u.indexOf('catalog/') !== -1) {
      return ok(JSON.stringify({ success: true, data: over ? [] : [
        { id: 'c2', title: 'Cartoon 2', type: 'show', image: '/i.jpg' }
      ] }));
    }
    if (u.indexOf('api.themoviedb.org') !== -1) {
      return ok(JSON.stringify({ results: over ? [] : [
        { id: 2, title: 'Movie 2', name: 'Movie 2', poster_path: '/p.jpg' }
      ] }));
    }
    return ok(over ? '' : HTML_CARDS);
  }
  const ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    fetch: fakeFetch,
    base64ToBytes: function (s) { return Buffer.from(String(s || ''), 'base64'); },
    absUrl: function (u, base) { return new URL(u, base).toString(); },
    htmlText: function (s) {
      return String(s == null ? '' : s).replace(/<[^>]*>/g, '').trim();
    },
    __SOURCE_ID: name
  };
  vm.createContext(ctx);
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'providers', name + '.js'), 'utf8'
  );
  vm.runInContext(src, ctx);
  return { ctx: ctx, requested: requested };
}

for (const [name, rowId] of PROVIDERS) {
  test(name + ': getHomePage page 2 returns items, page 1/unknown/end are empty', async () => {
    const { ctx, requested } = load(name);
    assert.equal(typeof ctx.getHomePage, 'function');

    const items = await ctx.getHomePage(rowId, 2, {});
    assert.ok(items.length > 0, name + ' page 2 should not be empty');
    for (const it of items) {
      assert.equal(typeof it.id, 'string');
      assert.equal(typeof it.title, 'string');
      assert.equal(typeof it.url, 'string');
      assert.equal(typeof it.type, 'string');
      assert.equal(it.sourceId, name);
    }

    assert.equal((await ctx.getHomePage(rowId, 1, {})).length, 0);
    assert.equal((await ctx.getHomePage(rowId, 3, {})).length, 0);
    assert.equal((await ctx.getHomePage('not-a-row', 2, {})).length, 0);
    assert.ok(requested.some(function (u) { return /[?&]page=2|page\/2\//.test(u); }));
  });
}

test('every provider home row that pages has a stable id', async () => {
  for (const [name, rowId] of PROVIDERS) {
    const { ctx } = load(name);
    const rows = await ctx.getHome({});
    const paged = rows.filter(function (r) { return typeof r.id === 'string'; });
    assert.ok(paged.some(function (r) { return r.id === rowId; }), name);
  }
});
