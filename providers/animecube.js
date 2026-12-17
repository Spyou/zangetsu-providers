// AnimeCube — Donghua (Chinese animation) source. Site: https://animecube.live
//
// Catalog/titles come from the site's JSON APIs (`/api/catalog`,
// `/api/watch/<episodeCode>/context`). Episode streams come from
// `/api/watch/<episodeCode>/sources`, which returns an AES-256-GCM payload (the
// key is SHA-256 of the client's `X-Obf` header token). Decrypted sources carry
// `{platform, videoId, privateId, quality}` for Dailymotion (the primary host)
// / Rumble. Both resolve to a plain HLS m3u8: Dailymotion via its GEO endpoint
// with the animecube embedder + the privateId; Rumble via its embedJS API.
// Chinese audio + subs only — there is no dub on this site.

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'animecube';

var SITE = 'https://animecube.live';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function getInfo() {
  return { name: 'AnimeCube', lang: 'zh', baseUrl: SITE,
    logo: SITE + '/favicon.ico', type: 'anime', version: '1.1.0' };
}

function _get(url, ref, headers) {
  var h = { 'User-Agent': UA, 'Referer': ref || SITE + '/' };
  if (headers) for (var k in headers) if (headers[k]) h[k] = headers[k];
  return fetch(url, { headers: h })
    .then(function (r) { return r.body || ''; }).catch(function () { return ''; });
}
function _json(url, ref, headers) {
  return _get(url, ref, headers).then(function (b) {
    try { return JSON.parse(b); } catch (e) { return null; }
  });
}

function _titleFromSlug(s) {
  return String(s).replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}

// ── Catalog ──────────────────────────────────────────────────────────────────
var _catalogCache = null;
function _catalog() {
  if (_catalogCache) return Promise.resolve(_catalogCache);
  return _json(SITE + '/api/catalog').then(function (j) {
    var items = (j && j.success && j.data && j.data.items) || [];
    if (items.length) _catalogCache = items;
    return items;
  }).catch(function () { return []; });
}

function _card(it) {
  return {
    id: it.animeCode, title: it.title || _titleFromSlug(it.animeCode),
    cover: it.coverImage || null, url: it.animeCode,
    type: 'anime', sourceId: SOURCE_ID,
    year: it.year || null, rating: 0,
    updatedAt: it.latestEpisodePublishedAt || '',
  };
}

// ── Listings ─────────────────────────────────────────────────────────────────
function getHome(opts) {
  return _catalog().then(function (items) {
    var cards = items.map(_card);
    if (!cards.length) return [];
    var updated = cards.slice().sort(function (a, b) {
      return (b.updatedAt || '') < (a.updatedAt || '') ? -1 : ((b.updatedAt || '') > (a.updatedAt || '') ? 1 : 0);
    });
    var ongoing = items.filter(function (it) {
      return it.status === 'ongoing' && (it.primaryWatchEpisodeCode || it.latestWatchEpisodeCode);
    }).map(_card);
    var rows = [
      { title: 'New Episodes', items: updated.slice(0, 24) },
      { title: 'Ongoing', items: ongoing.slice(0, 24) },
      { title: 'All Donghua', items: cards },
    ];
    return rows.filter(function (r) { return r.items.length; });
  }).catch(function () { return []; });
}

function popular(opts) {
  return getHome(opts).then(function (rows) {
    // Flatten all rows into a de-duped list for the "popular" surface.
    var seen = {}, out = [];
    for (var i = 0; i < rows.length; i++) {
      var items = rows[i].items;
      for (var j = 0; j < items.length; j++) {
        if (!seen[items[j].id]) { seen[items[j].id] = 1; out.push(items[j]); }
      }
    }
    return out;
  });
}

function search(query, page, opts) {
  var q = String(query || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!q) return Promise.resolve([]);
  var toks = q.split(' ');
  return _catalog().then(function (items) {
    var hits = items.filter(function (it) {
      var hay = ((it.title || '') + ' ' + (it.aliases || []).join(' '))
        .toLowerCase().replace(/[^a-z0-9]+/g, ' ');
      for (var i = 0; i < toks.length; i++) if (hay.indexOf(toks[i]) === -1) return false;
      return true;
    });
    return hits.slice(0, 30).map(_card);
  });
}

// ── Detail + episodes ────────────────────────────────────────────────────────
function _context(episodeCode) {
  var ref = SITE + '/watch/' + encodeURIComponent(episodeCode);
  return _json(SITE + '/api/watch/' + encodeURIComponent(episodeCode) + '/context', ref)
    .then(function (j) {
      if (!j || !j.success || !j.data) throw new Error('AnimeCube: context failed');
      return j.data;
    });
}

function _episodes(d, slug) {
  var tabs = d.episodeTabs || [];
  var seen = {}, out = [], n = 0;
  for (var t = 0; t < tabs.length; t++) {
    var groups = tabs[t].episodeGroups || [];
    for (var g = 0; g < groups.length; g++) {
      var eps = groups[g].episodes || [];
      for (var e = 0; e < eps.length; e++) {
        var ep = eps[e];
        if (!ep || !ep.episodeCode || seen[ep.episodeCode]) continue;
        seen[ep.episodeCode] = 1;
        n++;
        out.push({
          id: ep.episodeCode, number: n,
          title: ep.title || ep.selectionTitle || ('Episode ' + n),
          url: 'animecube://' + slug + '|' + ep.episodeCode,
        });
      }
    }
  }
  return out;
}

function _detail(slug, fallback, a, episodes) {
  var tags = [];
  function push(v) { if (v && tags.indexOf(v) === -1) tags.push(v); }
  var c = (a && a.classification) || {};
  push(c.world);
  (c.themes || []).forEach(push);
  (c.storyGenres || []).forEach(push);
  return {
    id: slug, title: (a && a.title) || (fallback && fallback.title) || _titleFromSlug(slug),
    englishTitle: null,
    cover: (a && a.coverImage) || (fallback && fallback.coverImage) || null,
    url: slug,
    description: (a && a.description) || 'Donghua (Chinese animation) — subbed.',
    status: (a && a.status) || 'unknown',
    genres: tags, studios: [], type: 'anime',
    sourceId: SOURCE_ID,
    year: (a && a.year) || (fallback && fallback.year) || null,
    malId: null, episodes: episodes,
    subCount: episodes.length, dubCount: 0,
  };
}

function getDetail(url, opts) {
  var slug = String(url || '').trim();
  return _catalog().then(function (items) {
    var it = null;
    for (var i = 0; i < items.length; i++) if (items[i].animeCode === slug) { it = items[i]; break; }
    var code = it && (it.primaryWatchEpisodeCode || it.latestWatchEpisodeCode);
    if (!code) return _detail(slug, it, null, []);
    return _context(code).then(function (d) {
      return _detail(slug, it, d.anime, _episodes(d, slug));
    }).catch(function () {
      var alt = it && it.latestWatchEpisodeCode;
      if (alt && alt !== code) {
        return _context(alt).then(function (d) {
          return _detail(slug, it, d.anime, _episodes(d, slug));
        }).catch(function () { return _detail(slug, it, null, []); });
      }
      return _detail(slug, it, null, []);
    });
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes; });
}

// ── Streams ──────────────────────────────────────────────────────────────────
function _obf() {
  var h = '0123456789abcdef', s = '';
  for (var i = 0; i < 32; i++) s += h.charAt(Math.floor(Math.random() * 16));
  return s;
}

// Server encrypts the sources JSON with AES-256-GCM: `d` = base64(IV[12] || ct || tag[16]),
// key = SHA-256(X-Obf). The sandbox only exposes AES-CTR, so decrypt the ciphertext
// with CTR starting at counter IV||0x00000002 and skip the GCM tag check (TLS,
// and a wrong key/IV just fails JSON.parse).
function _decrypt(d, token) {
  var bytes = base64ToBytes(String(d || ''));
  if (bytes.length < 29) return Promise.reject(new Error('AnimeCube: bad encrypted payload'));
  var iv = Array.prototype.slice.call(bytes, 0, 12);
  var ct = Array.prototype.slice.call(bytes, 12, bytes.length - 16);
  var counterHex = bytesToHex(iv) + '00000002';
  return Promise.resolve(sha256Hex(token)).then(function (keyHex) {
    return Promise.resolve(aesCtrDecrypt({ keyHex: keyHex, counterHex: counterHex, dataB64: bytesToB64(ct) }));
  }).then(function (str) { return JSON.parse(String(str)); });
}

function getVideoSources(episodeUrl) {
  var raw = String(episodeUrl).replace('animecube://', '');
  var cut = raw.indexOf('|');
  if (cut < 0) return Promise.reject(new Error('AnimeCube: bad episode url'));
  var slug = raw.slice(0, cut);
  var epCode = raw.slice(cut + 1);
  if (!epCode) return Promise.reject(new Error('AnimeCube: bad episode code'));

  var token = _obf();
  var ref = SITE + '/watch/' + encodeURIComponent(epCode);
  var su = SITE + '/api/watch/' + encodeURIComponent(epCode) + '/sources';
  return _json(su, ref, { 'X-Obf': token, 'Accept': 'application/json' }).then(function (j) {
    if (!j || !j.success) throw new Error('AnimeCube: sources failed');
    var data = j.data || {};
    return data.d ? _decrypt(data.d, token) : data;
  }).then(function (p) {
    var list = (p && p.sources) || [];
    var jobs = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || !s.platform) continue;
      if (s.platform === 'dailymotion' && (s.privateId || s.videoId)) {
        // Dailymotion videos are embed-restricted to animecube.live; the geo
        // endpoint serves the HLS manifest when the matching `embedder` is set.
        jobs.push(_dailymotion(s.privateId || s.videoId, s.quality, epCode));
      } else if (s.platform === 'rumble' && s.videoId) {
        jobs.push(_rumble(s.videoId, s.quality));
      }
    }
    return Promise.all(jobs).then(function (arrs) {
      var out = [];
      for (var a = 0; a < arrs.length; a++) if (arrs[a] && arrs[a].length) out = out.concat(arrs[a]);
      if (!out.length) throw new Error('AnimeCube: no playable sources');
      return out;
    });
  });
}

// Dailymotion: the site's primary host. Videos are restricted to the
// animecube.live embedder, so the public metadata API 403s (DM010); the GEO
// endpoint with the matching `embedder` returns the HLS manifest. Use the
// `privateId` (the embed key) as the video id.
function _dailymotion(privateId, quality, epCode) {
  if (!privateId) return Promise.resolve([]);
  var u = 'https://geo.dailymotion.com/video/' + encodeURIComponent(privateId)
    + '.json?legacy=true&embedder=' + encodeURIComponent(SITE + '/watch/' + epCode);
  var dmRef = 'https://geo.dailymotion.com/';
  var hdr = { 'User-Agent': UA, 'Referer': dmRef };
  return _json(u, dmRef).then(function (j) {
    if (!j || j.error) return [];
    var ql = j.qualities || {};
    var master = ql.auto && ql.auto[0] && ql.auto[0].url;
    if (!master) return [];
    // The player (libmpv) cannot open Dailymotion's MASTER playlist: it carries
    // a cross-host subtitle group (www.dailymotion.com) + fMP4 variants, and the
    // open fails ("Failed to open"). So we fetch the master ourselves and return
    // each variant's media playlist DIRECTLY — a single host, no subtitle group,
    // the clean shape mpv plays reliably.
    //
    // Return up to 1080p as separate quality options (default = highest = 1080p;
    // the user can drop to 720p/480p in the player's quality menu). NOTE: these
    // are fMP4 HLS — mpv seeks them by reading sequentially (Dailymotion offers
    // no progressive-MP4 or TS variant), so a long forward seek buffers a while;
    // higher quality = more data per seek. We skip 1440/2160 (would default to
    // 4K — needlessly heavy for donghua) but keep 1080p as the user asked.
    return _get(master, dmRef).then(function (m3u8) {
      var lines = String(m3u8 || '').split('\n');
      var out = [];
      for (var i = 0; i < lines.length; i++) {
        var line = (lines[i] || '').trim();
        if (line.indexOf('#EXT-X-STREAM-INF') !== 0) continue;
        var nm = line.match(/NAME="?(\d{3,4})"?/);
        var res = line.match(/RESOLUTION=\d+x(\d+)/);
        var q = nm ? nm[1] : (res ? res[1] : '');
        var h = q ? parseInt(q, 10) : 0;
        if (h && h > 1080) continue; // skip 1440/2160 (would default to a 4K rendition)
        var vurl = ((lines[i + 1] || '').trim()).split('#')[0]; // drop #cell=… frag
        if (!vurl || vurl.charAt(0) === '#') continue;
        out.push({ url: vurl, quality: (q ? q + 'p' : (quality || 'auto')),
          container: 'hls', headers: hdr, kind: 'sub', audioLang: 'zh', subtitles: [] });
      }
      if (out.length) return out;
      // Master had no parseable variants — fall back to the master itself.
      return [{ url: master, quality: quality || 'auto', container: 'hls',
        headers: hdr, kind: 'sub', audioLang: 'zh', subtitles: [] }];
    }).catch(function () {
      return [{ url: master, quality: quality || 'auto', container: 'hls',
        headers: hdr, kind: 'sub', audioLang: 'zh', subtitles: [] }];
    });
  }).catch(function () { return []; });
}

function _rumble(videoId, quality) {
  var u = 'https://rumble.com/embedJS/u3/?request=video&ver=2&v=' + encodeURIComponent(videoId);
  return _json(u, SITE + '/').then(function (j) {
    var ua = (j && j.ua) || {};
    var out = [];
    var hdr = { 'User-Agent': UA, 'Referer': 'https://rumble.com/' };
    var hls = ua.hls && ua.hls.auto && ua.hls.auto.url;
    if (hls) out.push({ url: hls, quality: quality || 'auto', container: 'hls',
      headers: hdr, kind: 'sub', audioLang: 'zh', subtitles: [] });
    // Progressive mp4 renditions as a fallback / explicit qualities.
    var mp4 = ua.mp4 || {};
    for (var q in mp4) {
      var mu = mp4[q] && mp4[q].url;
      if (mu) out.push({ url: mu, quality: (/^\d+$/.test(q) ? q + 'p' : q), container: 'mp4',
        headers: hdr, kind: 'sub', audioLang: 'zh', subtitles: [] });
    }
    return out;
  }).catch(function () { return []; });
}
