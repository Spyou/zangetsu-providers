const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MAIN = 'https://4khdhub.test';
const src = fs.readFileSync(
  path.join(__dirname, '..', 'providers', 'fourkhdhub.js'), 'utf8'
);

function cards(page) {
  return '<a href="/detail/p' + page + '-a"><h3>Movie A ' + page + '</h3>'
    + '<img src="/a.jpg"></a>'
    + '<a href="/detail/p' + page + '-b"><h3>Movie B ' + page + '</h3>'
    + '<img src="/b.jpg"></a>';
}

function ok(body) { return Promise.resolve({ body: body, headers: {} }); }

const requested = [];
function fakeFetch(url) {
  requested.push(String(url));
  if (String(url).indexOf('domains.json') !== -1) {
    return ok(JSON.stringify({ '4khdhub': MAIN }));
  }
  var m = String(url).match(/\/(category\/[^/]+)\/page\/(\d+)\//);
  if (m) {
    var n = parseInt(m[2], 10);
    return ok(n <= 2 ? cards(n) : '');
  }
  if (String(url).indexOf('/category/') !== -1) return ok(cards(1));
  return ok('');
}

const ctx = {
  console: console,
  fetch: fakeFetch,
  base64ToBytes: function (s) { return Buffer.from(String(s || ''), 'base64'); },
  absUrl: function (u, base) { return new URL(u, base).toString(); },
  htmlText: function (s) {
    return String(s == null ? '' : s).replace(/<[^>]*>/g, '').trim();
  },
  __SOURCE_ID: 'fourkhdhub'
};
vm.createContext(ctx);
vm.runInContext(src, ctx);

test('getHome gives every row a stable id', async () => {
  const rows = await ctx.getHome({});
  for (const row of rows) {
    assert.equal(typeof row.id, 'string');
    assert.ok(row.id.length > 0);
  }
});

test('getHomePage page 2 returns MediaItems from that listing', async () => {
  const items = await ctx.getHomePage('latest-movies', 2, {});
  assert.ok(Array.isArray(items) && items.length > 0);
  for (const it of items) {
    assert.equal(typeof it.id, 'string');
    assert.equal(typeof it.title, 'string');
    assert.equal(typeof it.url, 'string');
    assert.match(it.cover, /^https:\/\/4khdhub\.test\/[ab]\.jpg$/);
    assert.equal(it.type, 'movie');
    assert.equal(it.sourceId, 'fourkhdhub');
  }
  assert.ok(requested.some(function (u) {
    return u.indexOf('/category/movies/page/2/') !== -1;
  }));
});

test('getHomePage returns [] past the last page', async () => {
  const items = await ctx.getHomePage('latest-movies', 3, {});
  assert.equal(items.length, 0);
});

test('getHomePage returns [] for page 1', async () => {
  assert.equal((await ctx.getHomePage('latest-movies', 1, {})).length, 0);
});

test('getHomePage pages other rows too, by their own id', async () => {
  const items = await ctx.getHomePage('4k-hdr', 2, {});
  assert.ok(items.length > 0);
  assert.ok(requested.some(function (u) {
    return u.indexOf('/category/2160p-HDR/page/2/') !== -1;
  }));
});

test('getHomePage returns [] for an unknown row id', async () => {
  assert.equal((await ctx.getHomePage('not-a-row', 2, {})).length, 0);
});
