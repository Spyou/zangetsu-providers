const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(
  path.join(__dirname, '..', 'providers', 'kartoons.js'), 'utf8'
);

const LINKS = {
  success: true,
  data: {
    links: [{ name: 'Hindi 1080p', url: 'https://cdn.test/stream.m3u8' }],
    subtitles: []
  }
};

function load(correctUrls, body) {
  const requested = [];
  const ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Date: Date,
    __settings: { kartoons: { token: 'tok' } },
    fetch: function (url) {
      const u = String(url);
      requested.push(u);
      const payload = correctUrls.some(function (re) { return re.test(u); })
        ? (body || LINKS) : { success: false, message: 'Not Found' };
      return Promise.resolve({ body: JSON.stringify(payload), headers: {} });
    }
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx: ctx, requested: requested };
}

test('episode links use /api/shows/episode/<id>/links with token', async () => {
  const { ctx, requested } = load([/\/api\/shows\/episode\/ep-1\/links\?token=tok$/]);
  const sources = await ctx.getVideoSources('kartoons://show/sh-1/s1/ep-1');
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, 'https://cdn.test/stream.m3u8');
  assert.ok(requested.some(function (u) {
    return u.indexOf('/api/shows/episode/ep-1/links?token=tok') !== -1;
  }), 'requested: ' + requested.join(', '));
});

test('movie links use /api/movies/<id>/links with token', async () => {
  const { ctx, requested } = load([/\/api\/movies\/mv-1\/links\?token=tok$/]);
  const sources = await ctx.getVideoSources('kartoons://movie/mv-1');
  assert.equal(sources.length, 1);
  assert.ok(requested.some(function (u) {
    return u.indexOf('/api/movies/mv-1/links?token=tok') !== -1;
  }), 'requested: ' + requested.join(', '));
});

const LINK = { name: 'Hindi 1080p', url: 'https://cdn.test/stream.m3u8' };

test('links data can be a bare array', async () => {
  const { ctx } = load([/\/api\/shows\/episode\/ep-1\/links/],
    { success: true, data: [LINK] });
  const sources = await ctx.getVideoSources('kartoons://show/sh-1/s1/ep-1');
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, LINK.url);
});

test('links data can be an object of arrays', async () => {
  const { ctx } = load([/\/api\/shows\/episode\/ep-1\/links/],
    { success: true, data: { quality: [LINK], other: [] } });
  const sources = await ctx.getVideoSources('kartoons://show/sh-1/s1/ep-1');
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, LINK.url);
});
