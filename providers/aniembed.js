// AniEmbed uses AniList IDs for embeds and resolves streams through its player API.
var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID) ? String(__SOURCE_ID) : 'aniembed';
var SITE = 'https://aniembed.se';
var API = 'https://pp.animex.one/rest/api/sources';
var FIELDS = 'id idMal episodes nextAiringEpisode { episode } title { english romaji } coverImage { large } description(asHtml:false) genres status seasonYear';

function getInfo() {
  return { name: 'AniEmbed', lang: 'en', baseUrl: SITE, logo: SITE + '/favicon.ico', type: 'anime', version: '1.0.2' };
}
function _query(query, variables) {
  return fetch('https://graphql.anilist.co', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ query: query, variables: variables })
  }).then(function (r) {
    var j = JSON.parse(r.body || '{}');
    if (j.errors || !j.data) throw new Error('AniEmbed: AniList request failed');
    return j.data;
  });
}
function _card(a) {
  return { id: String(a.id), url: String(a.id), title: a.title.english || a.title.romaji,
    cover: a.coverImage && a.coverImage.large, type: 'anime', sourceId: SOURCE_ID };
}
function search(query, page) {
  if (!String(query || '').trim()) return Promise.resolve([]);
  return _query('query($search:String,$page:Int){Page(page:$page,perPage:20){media(search:$search,type:ANIME,isAdult:false){' + FIELDS + '}}}',
    { search: query, page: page || 1 }).then(function (d) { return d.Page.media.map(_card); });
}
function getHome() {
  return _query('query{Page(page:1,perPage:20){media(type:ANIME,isAdult:false,sort:TRENDING_DESC){' + FIELDS + '}}}', {})
    .then(function (d) { return [{ title: 'Trending Anime', items: d.Page.media.map(_card) }]; });
}
function getDetail(url, opts) {
  var id = parseInt(url, 10);
  if (!id) return Promise.reject(new Error('AniEmbed: invalid anime ID'));
  return _query('query($id:Int){Media(id:$id,type:ANIME){' + FIELDS + '}}', { id: id }).then(function (d) {
    var a = d.Media;
    if (!a) throw new Error('AniEmbed: anime not found');
    var detail = _card(a), count = a.nextAiringEpisode ? a.nextAiringEpisode.episode - 1 : (a.episodes || 0);
    var cat = opts && opts.category === 'dub' ? 'dub' : 'sub';
    detail.description = a.description || ''; detail.genres = a.genres || [];
    detail.status = a.status || 'unknown'; detail.year = a.seasonYear; detail.malId = a.idMal;
    detail.studios = []; detail.episodes = [];
    for (var i = 1; i <= count; i++) detail.episodes.push({ id: String(i), number: i,
      title: 'Episode ' + i, url: 'aniembed://' + cat + '/' + id + '/' + i });
    detail.subCount = count; detail.dubCount = count;
    return detail;
  });
}
function getEpisodes(url, opts) { return getDetail(url, opts).then(function (d) { return d.episodes; }); }
function getVideoSources(episodeUrl) {
  var p = String(episodeUrl).match(/^aniembed:\/\/(sub|dub)\/(\d+)\/(\d+)$/);
  if (!p) return Promise.reject(new Error('AniEmbed: invalid episode'));
  var cat = p[1], embed = SITE + '/e/' + p[2] + '/' + p[3];
  return fetch(embed).then(function (r) {
    var m = String(r.body || '').match(/\bid:"([^"\\]+)",anilistId:/);
    if (!m) throw new Error('AniEmbed: anime unavailable');
    var providers = cat === 'sub' ? ['zuna', 'nero', 'yuki'] : ['nero', 'yuki'];
    return Promise.all(providers.map(function (provider) {
      var url = API + '?id=' + encodeURIComponent(m[1]) + '&epNum=' + p[3] + '&type=' + cat + '&providerId=' + provider;
      var timer;
      return Promise.race([fetch(url, { headers: { Referer: SITE + '/', Origin: SITE }, timeoutMs: 3000 }),
        new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, 3000); })]).then(function (response) {
        clearTimeout(timer);
        if (!response) return [];
        var j = JSON.parse(response.body || '{}');
        return (j.sources || []).filter(function (s) { return s && s.url; }).map(function (s) {
          return { url: s.url, label: 'AniEmbed ' + provider, quality: s.quality || 'auto', container: 'hls', headers: j.headers || {},
            kind: cat, audioLang: cat === 'dub' ? 'en' : 'ja', subtitles: (j.tracks || []).filter(function (t) {
              return t && (t.url || t.file) && (!t.kind || t.kind === 'captions' || t.kind === 'subtitles')
                && !/thumbnail|storyboard/i.test((t.url || t.file) + ' ' + (t.label || ''));
            }).map(function (t) { return { url: t.url || t.file, label: t.label || 'Sub', lang: t.lang || t.label || 'Sub', format: 'vtt', 'default': !!t['default'] }; }) };
        });
      }).catch(function () { clearTimeout(timer); return []; });
    })).then(function (lists) { return [].concat.apply([], lists); });
  });
}
