const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

function load() {
  const requested = [];
  function fakeFetch(url, opts) {
    const u = String(url);
    const headers = (opts && opts.headers) || {};
    requested.push({ url: u, headers });
    if (u.indexOf('/api/catalog') !== -1) {
      return Promise.resolve({ body: JSON.stringify({ success: true, data: { items: [
        { animeCode: 'abc', title: 'Test Donghua', coverImage: 'https://img/c.jpg',
          year: 2024, status: 'ongoing', primaryWatchEpisodeCode: 'ep1',
          latestEpisodePublishedAt: '2026-01-02T00:00:00Z', aliases: ['Alias'] }
      ] } }) });
    }
    if (/\/api\/watch\/ep1\/context/.test(u)) {
      return Promise.resolve({ body: JSON.stringify({ success: true, data: {
        anime: { animeCode: 'abc', title: 'Test Donghua', coverImage: 'https://img/c.jpg',
          description: 'Desc', status: 'ongoing', year: 2024,
          classification: { world: 'xianxia', themes: ['cultivation'], storyGenres: [] } },
        episodeTabs: [{ episodeGroups: [{ episodes: [
          { episodeCode: 'ep1', number: 1, title: 'Episode 1' }
        ] }] }]
      } }) });
    }
    if (/\/api\/watch\/ep1\/sources/.test(u)) {
      const token = headers['X-Obf'];
      assert.match(token, /^[0-9a-f]{32}$/);
      const key = crypto.createHash('sha256').update(token).digest();
      const iv = Buffer.alloc(12, 7);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([c.update(JSON.stringify({ sources: [
        { platform: 'dailymotion', videoId: 'x1', privateId: 'k1', quality: '1080' }
      ] })), c.final()]);
      const d = Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64');
      return Promise.resolve({ body: JSON.stringify({ success: true, data: { d: d } }) });
    }
    if (u.indexOf('geo.dailymotion.com/video/k1.json') !== -1) {
      return Promise.resolve({ body: JSON.stringify({
        qualities: { auto: [{ url: 'https://cdn.test/master.m3u8' }] }
      }) });
    }
    if (u === 'https://cdn.test/master.m3u8') {
      return Promise.resolve({ body: '#EXTM3U\n'
        + '#EXT-X-STREAM-INF:NAME="1080",RESOLUTION=1920x1080\nhttps://cdn.test/1080.m3u8\n'
        + '#EXT-X-STREAM-INF:NAME="2160",RESOLUTION=3840x2160\nhttps://cdn.test/2160.m3u8\n' });
    }
    return Promise.resolve({ body: '' });
  }
  const ctx = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    fetch: fakeFetch,
    sha256Hex: async (m) => crypto.createHash('sha256').update(String(m)).digest('hex'),
    aesCtrDecrypt: async (o) => {
      const d = crypto.createDecipheriv('aes-256-ctr',
        Buffer.from(o.keyHex, 'hex'), Buffer.from(o.counterHex, 'hex'));
      return Buffer.concat([d.update(Buffer.from(o.dataB64, 'base64')), d.final()]).toString('utf8');
    },
    base64ToBytes: (s) => Array.from(Buffer.from(String(s || ''), 'base64')),
    bytesToHex: (b) => Buffer.from(b).toString('hex'),
    bytesToB64: (b) => Buffer.from(b).toString('base64'),
    __SOURCE_ID: 'animecube'
  };
  vm.createContext(ctx);
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'providers', 'animecube.js'), 'utf8'
  );
  vm.runInContext(src, ctx);
  return { ctx, requested };
}

test('animecube uses new catalog/context APIs and decrypts sources', async () => {
  const { ctx, requested } = load();
  const info = ctx.getInfo();
  assert.equal(info.version, '1.1.0');
  const home = await ctx.getHome();
  assert.equal(home.length, 3);
  assert.equal(home[2].items[0].id, 'abc');
  const search = await ctx.search('alias');
  assert.equal(search[0].id, 'abc');
  const detail = await ctx.getDetail('abc');
  assert.equal(detail.title, 'Test Donghua');
  assert.deepEqual(Array.from(detail.genres), ['xianxia', 'cultivation']);
  assert.equal(detail.episodes[0].url, 'animecube://abc|ep1');
  const sources = await ctx.getVideoSources(detail.episodes[0].url);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, 'https://cdn.test/1080.m3u8');
  assert.equal(sources[0].quality, '1080p');
  assert.ok(requested.some((r) => r.url.indexOf('/api/catalog') !== -1));
  assert.ok(requested.some((r) => r.headers['X-Obf']));
});
