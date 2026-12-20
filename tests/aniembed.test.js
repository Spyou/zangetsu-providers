const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const calls = [];
const anime = { id: 151807, idMal: 52299, episodes: 12, nextAiringEpisode: { episode: 4 }, title: { english: 'Solo Leveling' }, coverImage: {}, genres: [] };
const ctx = { fetch: async (url, opts) => {
  calls.push({ url, opts });
  if (url.includes('graphql')) return { body: JSON.stringify({ data: opts.body.includes('Page(') ? { Page: { media: [anime] } } : { Media: anime } }) };
  if (url.includes('/e/')) return { body: 'id:"solo-leveling-cgjkx",anilistId:151807' };
  if (url.includes('providerId=yuki')) throw new Error('server unavailable');
  return { body: JSON.stringify({ sources: [{ url: 'https://example.test/stream.txt', type: 'application/vnd.apple.mpegurl' }], headers: { Referer: 'https://animex.one/' } }) };
} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('providers/aniembed.js', 'utf8'), ctx);
(async () => {
  assert.equal((await ctx.search('solo', 1))[0].id, '151807');
  const detail = await ctx.getDetail('151807', { category: 'dub' });
  assert.equal(detail.episodes.length, 3);
  const sources = await ctx.getVideoSources(detail.episodes[0].url);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].container, 'hls');
  assert.equal(sources[0].headers.Referer, 'https://animex.one/');
  assert.match(calls.at(-1).url, /type=dub/);
  const subSources = await ctx.getVideoSources('aniembed://sub/151807/1');
  assert.equal(subSources.length, 2);
  assert.equal(subSources[0].label, 'AniEmbed zuna');
  await assert.rejects(ctx.getVideoSources('invalid'));
  console.log('AniEmbed tests passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
