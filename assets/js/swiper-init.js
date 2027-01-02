/**
 * Swiper Gallery Initialization for Shared Albums for Google Photos & Apple iCloud
 */
/* global Swiper */
(function($) {
'use strict';

	// iOS/iPadOS detection - iPad Pro reports as MacIntel with touch points > 1.
	var IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
	    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

	// Debug flag for optional console logging. Disabled by default.
	// To enable in the browser console, run: window.JZSA_DEBUG = true;
	window.JZSA_DEBUG = window.JZSA_DEBUG || false;
	function jzsaDebug() {
		if (!window.JZSA_DEBUG) {
			return;
        }
		// eslint-disable-next-line no-console
		console.log.apply(console, arguments);
	}

	jzsaDebug('✅ Shared Albums for Google Photos & Apple iCloud loaded');

	function jzsaI18n(key) {
		return (typeof jzsaAjax !== 'undefined' && jzsaAjax.i18n && jzsaAjax.i18n[key]) || '';
	}

	// ============================================================================
	// DIRECT MEDIA URLS (iCloud)
	// ============================================================================
	//
	// iCloud media URLs expire after about 15 minutes, so the page carries stable
	// URLs (?jzsa_media=1) that WordPress redirects to the current Apple URL. Each
	// redirect starts WordPress once, which is slow on busy hosts. Before showing
	// an album, one request asks for the current Apple URLs of all its images, and
	// the first images shown use them directly. Everything else keeps the stable
	// URLs, and any direct URL that fails falls back to its stable URL.

	var DIRECT_MEDIA_WAIT_MS = 4000;
	var DIRECT_MEDIA_MIN_TTL_S = 60;
	var _directMediaByAlbum = {};
	var _directMediaRequests = {};
	var DIRECT_MEDIA_REQUEST_TIMEOUT_MS = 15000;
	var _stableByDirectUrl = {};

	function parseStableMediaUrl(url) {
		if (typeof url !== 'string' || url.indexOf('jzsa_media=1') === -1 || typeof URL === 'undefined') {
			return null;
		}
		try {
			var params = new URL(url, window.location.href).searchParams;
			if (params.get('jzsa_media') !== '1' || !params.get('album') || !params.get('id') || !params.get('r')) {
				return null;
			}
			return { album: params.get('album'), id: params.get('id'), rendition: params.get('r') };
		} catch (e) {
			return null;
		}
	}

	// Direct Apple URL for a stable media URL while it is known to be valid,
	// otherwise the URL itself.
	function directMediaUrl(url) {
		var parsed = parseStableMediaUrl(url);
		if (!parsed) {
			return url;
		}
		var entry = _directMediaByAlbum[parsed.album];
		if (!entry || Date.now() >= entry.validUntil) {
			return url;
		}
		var direct = entry.urls[parsed.id] && entry.urls[parsed.id][parsed.rendition];
		if (typeof direct !== 'string' || direct.indexOf('https://') !== 0) {
			return url;
		}
		_stableByDirectUrl[direct] = url;
		return direct;
	}

	// The stable URL behind a direct URL handed out by directMediaUrl().
	function stableMediaUrl(url) {
		return (url && _stableByDirectUrl[url]) || url;
	}

	// Album URL and the renditions its first images use, when the album has stable media URLs.
	function getDirectMediaRequest($container) {
		var photos;
		try {
			photos = JSON.parse($container.attr('data-all-photos') || '[]');
		} catch (e) {
			return null;
		}
		if (!Array.isArray(photos)) {
			return null;
		}
		var album = '';
		var renditions = {};
		// Video thumbnails are plain images when videos do not play in the gallery.
		var videoThumbsAreImages = $container.attr('data-gallery-video-inline') === 'false';
		photos.forEach(function(photo) {
			if (!photo || (photo.type === 'video' && !videoThumbsAreImages)) {
				return;
			}
			[photo.preview || photo.full, photo.thumb, photo.tile].forEach(function(url) {
				var parsed = parseStableMediaUrl(url);
				if (parsed && (!album || parsed.album === album)) {
					album = parsed.album;
					renditions[parsed.rendition] = true;
				}
			});
		});
		var list = Object.keys(renditions).sort();
		return album && list.length ? { album: album, renditions: list } : null;
	}

	// Remember the direct URLs of one jzsa_media_urls answer.
	function storeDirectMediaUrls(request, response, requestedAt) {
		var data = response && response.success ? response.data : null;
		var ttl = data ? parseInt(data.ttl, 10) : 0;
		if (data && data.urls && typeof data.urls === 'object' && ttl >= DIRECT_MEDIA_MIN_TTL_S) {
			// Count the lifetime from when the request started, to stay on the safe side.
			var existing = _directMediaByAlbum[request.album];
			var urls = existing && Date.now() < existing.validUntil ? $.extend(true, {}, existing.urls, data.urls) : data.urls;
			_directMediaByAlbum[request.album] = { urls: urls, validUntil: requestedAt + ttl * 1000 };
		}
	}

	// One request per album; resolves when the direct URLs are stored or the request failed.
	// The album's inline script (render_media_prefetch_script() in PHP) usually started it
	// already while the page was loading; then its answer is used instead of a new request.
	function loadDirectMediaUrls(request) {
		var key = request.album + '|' + request.renditions.join(',');
		if (_directMediaRequests[key]) {
			return _directMediaRequests[key];
		}
		var deferred = $.Deferred();
		_directMediaRequests[key] = deferred.promise();
		var prefetched = window.jzsaMediaPrefetch = window.jzsaMediaPrefetch || {};
		var early = prefetched[key];
		if (early && early.p && typeof early.p.then === 'function') {
			var timer = window.setTimeout(function() { deferred.resolve(); }, DIRECT_MEDIA_REQUEST_TIMEOUT_MS);
			early.p.then(function(response) {
				storeDirectMediaUrls(request, response, early.at);
			}).then(null, function() {}).then(function() {
				window.clearTimeout(timer);
				deferred.resolve();
			});
			return _directMediaRequests[key];
		}
		// Tell an inline script that runs only now (moved by an optimizer) not to ask again.
		prefetched[key] = prefetched[key] || { at: Date.now() };
		if (typeof jzsaAjax === 'undefined' || !jzsaAjax.ajaxUrl) {
			deferred.resolve();
			return _directMediaRequests[key];
		}
		var requestedAt = Date.now();
		$.ajax({
			url: jzsaAjax.ajaxUrl,
			type: 'GET',
			dataType: 'json',
			timeout: DIRECT_MEDIA_REQUEST_TIMEOUT_MS,
			data: { action: 'jzsa_media_urls', album: request.album, r: request.renditions.join(',') }
		}).done(function(response) {
			storeDirectMediaUrls(request, response, requestedAt);
		}).always(function() {
			deferred.resolve();
		});
		return _directMediaRequests[key];
	}

	// Run callback once the album's direct URLs are known, or after a short wait at most.
	function whenDirectMediaReady($container, callback) {
		var request = getDirectMediaRequest($container);
		if (!request) {
			callback();
			return;
		}
		var done = false;
		function finish() {
			if (!done) {
				done = true;
				callback();
			}
		}
		loadDirectMediaUrls(request).always(finish);
		window.setTimeout(finish, DIRECT_MEDIA_WAIT_MS);
	}

	// src attribute of a gallery thumbnail. While a gallery waits for its direct URLs it
	// is already shown as grey tiles; their images get the URL once it is known (see
	// releaseDeferredGalleryMedia), so no thumbnail goes the slow way through the site.
	// A thumbnail stored on the site (Thumbnail files setting) needs no direct URL and loads at once.
	function galleryThumbSrcAttr($container, url) {
		if ($container.data('jzsaDirectMediaDeferred') && parseStableMediaUrl(url)) {
			return ' data-jzsa-src="' + url + '"';
		}
		return ' src="' + directMediaUrl(url) + '"';
	}

	function releaseDeferredGalleryMedia($gallery) {
		$gallery.removeData('jzsaDirectMediaDeferred');
		var $scope = $gallery.add(document.getElementById(($gallery.attr('id') || '') + '-slideshow'));
		$scope.find('img[data-jzsa-src]').each(function() {
			this.setAttribute('src', directMediaUrl(this.getAttribute('data-jzsa-src')));
			this.removeAttribute('data-jzsa-src');
		});
		// Images built meanwhile with a stable URL (viewer slides, not loaded yet).
		$scope.find('img[src]').each(function() {
			if (this.complete) {
				return;
			}
			var current = this.getAttribute('src');
			var direct = directMediaUrl(current);
			if (direct !== current) {
				this.setAttribute('src', direct);
			}
		});
		scheduleGalleryTileUpgrades();
	}

	// A direct URL that fails (expired, clock skew) falls back to its stable URL.
	// A stored thumbnail file that is gone (deleted after the page was cached)
	// falls back to the thumbnail from iCloud.
	document.addEventListener('error', function(event) {
		var el = event.target;
		if (!el || el.tagName !== 'IMG') {
			return;
		}
		var tileFallback = el.getAttribute('data-jzsa-tile-fallback');
		if (tileFallback) {
			el.removeAttribute('data-jzsa-tile-fallback');
			if ($(el).closest('.jzsa-gallery-album').data('jzsaDirectMediaDeferred')) {
				el.removeAttribute('src');
				el.setAttribute('data-jzsa-src', tileFallback);
			} else {
				el.setAttribute('src', directMediaUrl(tileFallback));
			}
			return;
		}
		var src = el.getAttribute('src') || '';
		var stable = _stableByDirectUrl[src];
		if (stable && stable !== src) {
			el.setAttribute('src', stable);
		}
	}, true);

	// GALLERY TILE RENDITIONS (iCloud)
	//
	// Apple only offers fixed sizes: a small thumbnail (about 375 px, ~100 KB) and large
	// ones (about 2048 px or the original, 1-2 MB each), nothing in between. Google can
	// serve any size, so Google tiles are not affected by anything below.
	//
	// 1. Every iCloud tile shows the small thumbnail (photo.tile) first, so the whole
	//    gallery is visible quickly on every device. The first GALLERY_TILE_EAGER_COUNT
	//    tiles load right away on all platforms (see galleryTileLoadPlan).
	// 2. Once every thumbnail on the screen has loaded, tiles whose thumbnail has fewer
	//    pixels than the tile needs (high-density screens, big tiles) are replaced by the
	//    large rendition (data-jzsa-upgrade-src): visible tiles first, then the ones
	//    below, then the ones above, only within about one screen. Visible tiles are
	//    upgraded up to GALLERY_TILE_UPGRADE_PARALLEL_VISIBLE at a time (each Apple
	//    request has a noticeable start-up delay), the others only
	//    GALLERY_TILE_UPGRADE_PARALLEL at a time, so they never slow down what the
	//    visitor is looking at. The large image is downloaded in the background
	//    and swapped in when complete, so a tile never goes blank.
	// Tiles further away are upgraded when the visitor scrolls to them; the whole album
	// is never downloaded in full size (mobile data).
	var GALLERY_TILE_EAGER_COUNT = 100;
	var GALLERY_TILE_FIRST_SCREEN_COUNT = 12;
	var GALLERY_TILE_UPGRADE_PARALLEL = 2;
	var GALLERY_TILE_UPGRADE_PARALLEL_VISIBLE = 6;

	// How a gallery tile image loads: 'lazy' (browser's own lazy loading), 'high' / 'low'
	// (right away, first screen first) or 'near' (by watchGalleryTilesNearScreen, about
	// two screens ahead of the visitor).
	//
	// Google tiles on desktop and Android: the browser's lazy loading, which works well there.
	// Google tiles on iOS and all iCloud thumbnails: the first GALLERY_TILE_EAGER_COUNT
	// load right away. On iOS, the browser's lazy loading starts a tile only just before
	// it scrolls into view, so tiles popped in while scrolling and the gallery visibly
	// flickered (fixed in April 2026, commits b14df05 "Minimize iPhone flickering" and
	// 8a642bf "Anti-flickering again", by loading every tile right away). Loading every
	// tile of a 1,000-photo album at once is too slow on a phone, so tiles after the
	// first GALLERY_TILE_EAGER_COUNT load 'near': early enough that they are there
	// before the visitor reaches them, which keeps the flicker away.
	function galleryTileLoadPlan(loadsRightAway, position) {
		if (!loadsRightAway) {
			return 'lazy';
		}
		if (position >= GALLERY_TILE_EAGER_COUNT) {
			return 'near';
		}
		// Browsers fetch only a few images from one host at a time; the first
		// screen goes first, the rest of the tiles queue behind it.
		return position < GALLERY_TILE_FIRST_SCREEN_COUNT ? 'high' : 'low';
	}

	// src and loading attributes of a gallery tile image (see galleryTileLoadPlan).
	function galleryTileSrcAttrs($container, url, hasSmallTile, position) {
		var plan = galleryTileLoadPlan(hasSmallTile || IS_IOS, position);
		if (plan === 'near') {
			return ' data-jzsa-near-src="' + url + '"';
		}
		return galleryThumbSrcAttr($container, url) +
			(plan === 'lazy' ? ' loading="lazy"' : ' fetchpriority="' + plan + '"');
	}

	// Tiles loaded 'near' get their src once they are within about two screens.
	var GALLERY_TILE_NEAR_MARGIN = '200% 0px';
	function loadNearGalleryTile(img) {
		var url = img.getAttribute('data-jzsa-near-src');
		if (!url) {
			return;
		}
		img.removeAttribute('data-jzsa-near-src');
		var $gallery = $(img).closest('.jzsa-gallery-album');
		if ($gallery.data('jzsaDirectMediaDeferred') && parseStableMediaUrl(url)) {
			img.setAttribute('data-jzsa-src', url);
		} else {
			img.setAttribute('src', directMediaUrl(url));
		}
	}

	function watchGalleryTilesNearScreen($container) {
		var imgs = $container.find('img[data-jzsa-near-src]');
		if (!imgs.length) {
			return;
		}
		if (typeof window.IntersectionObserver !== 'function') {
			imgs.each(function() { loadNearGalleryTile(this); });
			return;
		}
		// A scrollable gallery scrolls inside itself: watch against its own box.
		var root = $container.hasClass('jzsa-gallery-scrollable') ? $container[0] : null;
		var observer = new window.IntersectionObserver(function(entries) {
			entries.forEach(function(entry) {
				if (entry.isIntersecting) {
					observer.unobserve(entry.target);
					loadNearGalleryTile(entry.target);
				}
			});
		}, { root: root, rootMargin: GALLERY_TILE_NEAR_MARGIN });
		var previous = $container.data('jzsaNearTileObserver');
		if (previous) {
			previous.disconnect();
		}
		$container.data('jzsaNearTileObserver', observer);
		imgs.each(function() { observer.observe(this); });
	}

	function galleryTileLacksPixels(img, imageWidth, imageHeight) {
		var dpr = window.devicePixelRatio || 1;
		var w = img.clientWidth * dpr;
		var h = img.clientHeight * dpr;
		if (!w || !h || !imageWidth || !imageHeight) {
			return false;
		}
		var fit = window.getComputedStyle ? window.getComputedStyle(img).objectFit : 'cover';
		var scaleW = w / imageWidth;
		var scaleH = h / imageHeight;
		var scale = fit === 'contain' ? Math.min(scaleW, scaleH) : Math.max(scaleW, scaleH);
		return scale > 1.05;
	}

	function galleryTileNeedsUpgrade(img) {
		return galleryTileLacksPixels(img, img.naturalWidth, img.naturalHeight);
	}

	function galleryTileUpgradeAttrs(tileSrc, largeSrc) {
		return tileSrc === largeSrc ? '' : ' data-jzsa-upgrade-src="' + largeSrc + '"';
	}

	// iCloud thumbnail of a tile shown from a stored file, in case that file is gone.
	function galleryTileFallbackAttr(photo) {
		return photo && photo.tile_fallback ? ' data-jzsa-tile-fallback="' + photo.tile_fallback + '"' : '';
	}

	// Order in which tiles get upgraded: visible ones first (top to bottom), then the
	// ones below the screen (nearest first), then the ones above (nearest first).
	// Tiles more than one screen away are not upgraded yet (Infinity).
	function galleryTileUpgradePriority(rect, viewportHeight) {
		if (!rect || !rect.width || !rect.height) {
			return Infinity;
		}
		if (rect.bottom > 0 && rect.top < viewportHeight) {
			return rect.top;
		}
		if (rect.top >= viewportHeight) {
			var below = rect.top - viewportHeight;
			return below <= viewportHeight ? viewportHeight + below : Infinity;
		}
		var above = -rect.bottom;
		return above <= viewportHeight ? 3 * viewportHeight + above : Infinity;
	}

	function isImageLoaded(img) {
		return img.complete && img.naturalWidth > 0;
	}

	var _tileUpgradesRunning = 0;
	var _tileUpgradeTimer = null;

	function finishGalleryTileUpgrade(img, src) {
		_tileUpgradesRunning--;
		if (src && img.isConnected !== false) {
			img.setAttribute('src', src);
		}
		scheduleGalleryTileUpgrades();
	}

	function startGalleryTileUpgrade(img, visible) {
		var upgrade = img.getAttribute('data-jzsa-upgrade-src');
		img.removeAttribute('data-jzsa-upgrade-src');
		var src = directMediaUrl(upgrade);
		var loader = new window.Image();
		var done = false;
		_tileUpgradesRunning++;
		loader.referrerPolicy = 'no-referrer';
		loader.fetchPriority = visible ? 'high' : 'low';
		loader.onload = function() {
			if (done) {
				return;
			}
			done = true;
			// Swap only once the large photo is decoded. Otherwise Chrome on Android
			// paints the tile empty for a moment between the thumbnail and the photo.
			var swap = function() { finishGalleryTileUpgrade(img, src); };
			if (typeof loader.decode === 'function') {
				loader.decode().then(swap, swap);
			} else {
				swap();
			}
		};
		loader.onerror = function() {
			// Keep the thumbnail; the next attempt would fail the same way.
			if (!done) {
				done = true;
				finishGalleryTileUpgrade(img, null);
			}
		};
		loader.src = src;
	}

	function runGalleryTileUpgrades() {
		var imgs = document.querySelectorAll('img.jzsa-gallery-thumb[data-jzsa-upgrade-src]');
		if (!imgs.length) {
			return;
		}
		var viewportHeight = window.innerHeight || document.documentElement.clientHeight;
		var candidates = [];
		for (var i = 0; i < imgs.length; i++) {
			var img = imgs[i];
			var priority = galleryTileUpgradePriority(img.getBoundingClientRect(), viewportHeight);
			if (priority === Infinity) {
				continue;
			}
			// A gallery still waiting for its direct URLs (thumbnails from stored files
			// show already) upgrades once it has them, instead of through the site.
			if ($(img).closest('.jzsa-gallery-album').data('jzsaDirectMediaDeferred')) {
				continue;
			}
			// Nothing is upgraded while a thumbnail on the screen is still loading.
			if (!isImageLoaded(img)) {
				if (priority < viewportHeight) {
					return;
				}
				continue;
			}
			if (galleryTileNeedsUpgrade(img)) {
				candidates.push({ img: img, priority: priority });
			} else {
				img.removeAttribute('data-jzsa-upgrade-src');
			}
		}
		candidates.sort(function(x, y) { return x.priority - y.priority; });
		for (var j = 0; j < candidates.length; j++) {
			var limit = candidates[j].priority < viewportHeight ? GALLERY_TILE_UPGRADE_PARALLEL_VISIBLE : GALLERY_TILE_UPGRADE_PARALLEL;
			if (_tileUpgradesRunning >= limit) {
				break;
			}
			startGalleryTileUpgrade(candidates[j].img, candidates[j].priority < viewportHeight);
		}
	}

	function scheduleGalleryTileUpgrades() {
		if (_tileUpgradeTimer) {
			return;
		}
		_tileUpgradeTimer = window.setTimeout(function() {
			_tileUpgradeTimer = null;
			if (_tileUpgradesRunning < GALLERY_TILE_UPGRADE_PARALLEL_VISIBLE) {
				runGalleryTileUpgrades();
			}
		}, 150);
	}

	document.addEventListener('load', function(event) {
		var el = event.target;
		if (el && el.tagName === 'IMG' && el.classList && el.classList.contains('jzsa-gallery-thumb')) {
			scheduleGalleryTileUpgrades();
		}
	}, true);
	window.addEventListener('scroll', scheduleGalleryTileUpgrades, { passive: true });
	// A scrollable gallery scrolls inside itself (scroll does not bubble; capture it).
	document.addEventListener('scroll', scheduleGalleryTileUpgrades, { capture: true, passive: true });
	window.addEventListener('resize', scheduleGalleryTileUpgrades);

	function jzsaFormatI18n(key, value) {
		return jzsaI18n(key).replace('%d', String(value));
	}

	/**
	 * Label for an open button that leads to one item: "Open photo in iCloud Photos".
	 *
	 * @param {string} albumUrl Album URL.
	 * @param {boolean} isVideo Whether the item is a video.
	 * @return {string}
	 */
	function isICloudAlbumUrl(albumUrl) {
		return /^https?:\/\/(?:www\.|photos\.)?icloud\.com\//i.test(albumUrl || '');
	}

		function itemLinkLabel(albumUrl, isVideo) {
		var isICloud = /^https?:\/\/(?:www\.|photos\.)?icloud\.com\//i.test(albumUrl || '');
		var key = (isVideo ? 'openVideo' : 'openPhoto') + (isICloud ? 'ICloudPhotos' : 'GooglePhotos');
		return jzsaI18n(key);
	}

	/**
	 * Label for the "open album" link button, naming the album's source.
	 *
	 * @param {string} albumUrl Album URL.
	 * @param {boolean} long    true for "Open album in ...", false for "Open in ...".
	 * @return {string}
	 */
	function albumLinkLabel(albumUrl, long) {
		var isICloud = /^https?:\/\/(?:www\.|photos\.)?icloud\.com\//i.test(albumUrl || '');
		if (isICloud) {
			return jzsaI18n(long ? 'openAlbumICloudPhotos' : 'openInICloudPhotos');
		}
		return jzsaI18n(long ? 'openAlbumGooglePhotos' : 'openInGooglePhotos');
	}

	function jzsaEscapeAttr(value) {
		return String(value)
			.replace(/&/g, '&amp;')
			.replace(/"/g, '&quot;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
	}

	/**
	 * Recolor inline-SVG icon pseudo-elements for a scoped container.
	 * Data-URI SVGs cannot reference CSS variables, so we inject a scoped
	 * <style> that rewrites the white fill (%23ffffff) with the chosen color.
	 */
	function applyControlsColorToIcons(scopeSelector, color) {
		var $scope = $(scopeSelector).first();
		if (!$scope.length) {
			return;
		}
		if (['soft', 'circular', 'outline'].indexOf($scope.attr('data-jzsa-controls-style')) !== -1) {
			// Modern skins use local SVG masks and inherit the established color variable.
			$scope.children('style[data-jzsa-controls-color]').remove();
			return;
		}

		var enc = encodeURIComponent(color);
		var svgs = {
			next:         "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 24'><path d='M2 2l8 10-8 10' fill='none' stroke='" + enc + "' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round' paint-order='stroke fill'/><path d='M2 2l8 10-8 10' fill='none' stroke='%23000000' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'/><path d='M2 2l8 10-8 10' fill='none' stroke='" + enc + "' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/></svg>\")",
			prev:         "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 24'><path d='M10 2L2 12l8 10' fill='none' stroke='" + enc + "' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round' paint-order='stroke fill'/><path d='M10 2L2 12l8 10' fill='none' stroke='%23000000' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'/><path d='M10 2L2 12l8 10' fill='none' stroke='" + enc + "' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/></svg>\")",
			play:         "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M8 5v14l11-7z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")",
			pause:        "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M7 18h3V6H7v12zm7-12v12h3V6h-3z' fill='" + enc + "' stroke='%23000000' stroke-width='1' paint-order='stroke fill'/></svg>\")",
			fullscreen:   "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")",
			exitFs:       "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")",
			enterLightbox:"url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/><path d='M8.5 8.5h7v7h-7zM10.5 10.5v3h3v-3z' opacity='0.9' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")",
			exitLightbox: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")",
			link:         "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")",
			download:     "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z' fill='" + enc + "' stroke='%23000000' stroke-width='1.5' paint-order='stroke fill'/></svg>\")"
		};
		var s = scopeSelector;
		var css =
			s + ' .swiper-button-next:after{background-image:' + svgs.next + '}' +
			s + ' .swiper-button-prev:after{background-image:' + svgs.prev + '}' +
			s + ' .swiper-button-play-pause:after{background-image:' + svgs.play + '}' +
			s + ' .swiper-button-play-pause.playing:after{background-image:' + svgs.pause + '}' +
			s + ' .swiper-button-fullscreen:after{background-image:' + svgs.fullscreen + '}' +
			s + ':fullscreen .swiper-button-fullscreen:after,' +
			s + ':-webkit-full-screen .swiper-button-fullscreen:after{background-image:' + svgs.exitFs + '}' +
			s + ' .swiper-button-lightbox:after{background-image:' + svgs.enterLightbox + '}' +
			s + '[data-lightbox-toggle]:not([data-lightbox-toggle="disabled"]) .jzsa-gallery-thumb-fs-btn:after{background-image:' + svgs.enterLightbox + '}' +
			s + '.jzsa-gallery-album.jzsa-has-dual-expand .jzsa-gallery-item .jzsa-gallery-thumb-fs-btn.swiper-button-fullscreen:after{background-image:' + svgs.fullscreen + '}' +
			s + '[data-mode="carousel"].jzsa-has-dual-expand .jzsa-gallery-thumb-fs-btn.swiper-button-fullscreen:after{background-image:' + svgs.fullscreen + '}' +
			s + '.jzsa-lightbox-active>.jzsa-lightbox-close::after{background-image:' + svgs.exitLightbox + '}' +
			s + ' .swiper-button-external-link:after{background-image:' + svgs.link + '}' +
			s + ' .swiper-button-download:after{background-image:' + svgs.download + '}';
		var styleKey = (scopeSelector || 'scope').replace(/[^a-zA-Z0-9_-]/g, '_');
		var $style = $scope.children('style[data-jzsa-controls-color="' + styleKey + '"]');
		if (!$style.length) {
			$style = $('<style>').attr('data-jzsa-controls-color', styleKey);
			$scope.append($style);
		}
		$style.text(css);
	}

	var swipers = {};
	var galleryInitObserver = null;
    var keyboardOwnerGalleryId = null;

    function isSwiperElementLive(el) {
        if (!el || !document.body.contains(el)) {
            return false;
        }
        // openLightbox() moves the element into the single shared body-level backdrop and
        // leaves a comment-node placeholder behind at its original spot; closeLightbox()
        // uses that placeholder to move it back. A Playground/lazy-preview re-render can
        // wipe the placeholder's parent (previewContainer.innerHTML = ...) while the element
        // is still sitting inside the backdrop -- still document.body.contains()-true, but
        // with nowhere left to be restored to. Once its placeholder is gone, it is orphaned.
        if (_jzsaLightboxBackdrop && _jzsaLightboxBackdrop.contains(el)) {
            var placeholder = $(el).data('jzsaLightboxPlaceholder');
            // parentNode alone is not enough: a whole subtree can be detached from
            // document (e.g. by previewContainer.innerHTML = ...) while its internal
            // parent-child links stay intact, so the placeholder's parentNode would
            // still be non-null even though neither is reachable from the live DOM.
            return !!(placeholder && document.body.contains(placeholder));
        }
        return true;
    }

    function applyGalleryKeyboardOwner() {
        Object.keys(swipers).forEach(function(galleryId) {
            var swiper = swipers[galleryId];
            var isAttached = swiper && swiper.el && isSwiperElementLive(swiper.el);
            if (!swiper || swiper.destroyed || !isAttached) {
                // Playground/lazy-preview re-renders replace a container's innerHTML without
                // calling swiper.destroy(), so this is the only place a stale entry is noticed.
                // Left unpruned, every mouseenter/focusin/pointerdown/touchstart on any gallery
                // -- and every fullscreen/lightbox toggle -- re-scans an ever-growing registry.
                pruneGalleryKeyboardOwnership(galleryId, swiper);
                return;
            }
            if (!swiper.keyboard) {
                return;
            }

            var shouldEnable = galleryId === keyboardOwnerGalleryId && swiper._jzsaKeyboardAllowed;
            if (shouldEnable && !swiper.keyboard.enabled) {
                swiper.keyboard.enable();
            } else if (!shouldEnable && swiper.keyboard.enabled) {
                swiper.keyboard.disable();
            }
        });
    }

    function pruneGalleryKeyboardOwnership(galleryId, swiper) {
        if (swiper && !swiper.destroyed) {
            try { swiper.destroy(true, true); } catch (e) { /* ignore */ }
        }
        if (swiper && swiper.el) {
            try {
                var $scope = $(swiper.el).closest('.jzsa-gallery-wrapper');
                if (!$scope.length) {
                    $scope = $(swiper.el);
                }
                $scope.off('.jzsaKeyboardOwner-' + galleryId);
            } catch (e) { /* ignore */ }
            // A stale element orphaned inside the shared lightbox backdrop (see
            // isSwiperElementLive) would otherwise sit there, hidden, forever.
            if (_jzsaLightboxBackdrop && swiper.el.parentNode === _jzsaLightboxBackdrop) {
                try { _jzsaLightboxBackdrop.removeChild(swiper.el); } catch (e) { /* ignore */ }
                if (_jzsaLightboxActiveEl === swiper.el) {
                    _jzsaLightboxActiveEl = null;
                }
            }
        }
        delete swipers[galleryId];
        if (keyboardOwnerGalleryId === galleryId) {
            keyboardOwnerGalleryId = null;
        }
    }

    function claimGalleryKeyboardOwner(galleryId) {
        if (!galleryId || !swipers[galleryId] || !swipers[galleryId]._jzsaKeyboardAllowed) {
            return;
        }
        keyboardOwnerGalleryId = galleryId;
        applyGalleryKeyboardOwner();
    }

    function restoreGalleryKeyboardOwner(galleryId) {
        if (galleryId && swipers[galleryId] && swipers[galleryId]._jzsaKeyboardAllowed) {
            keyboardOwnerGalleryId = galleryId;
        } else {
            keyboardOwnerGalleryId = null;
        }
        applyGalleryKeyboardOwner();
    }

    function setupGalleryKeyboardOwnership($container, swiper, interactionLock) {
        if (!$container || !$container.length || !swiper) {
            return;
        }

        var galleryId = $container.attr('id');
        if (!galleryId) {
            return;
        }

        swiper._jzsaKeyboardAllowed = !interactionLock;
        var $scope = $container.closest('.jzsa-gallery-wrapper');
        if (!$scope.length) {
            $scope = $container;
        }
        var namespace = '.jzsaKeyboardOwner-' + galleryId;
        $scope.off(namespace);
        $scope.on(
            'mouseenter' + namespace +
            ' focusin' + namespace +
            ' pointerdown' + namespace +
            ' touchstart' + namespace,
            function() {
                claimGalleryKeyboardOwner(galleryId);
            }
        );

        if (!keyboardOwnerGalleryId && !interactionLock && $container.is(':visible')) {
            keyboardOwnerGalleryId = galleryId;
        }
        applyGalleryKeyboardOwner();
    }

	function ensureGalleryId($gallery, fallbackIndex) {
		if (!$gallery || !$gallery.length || $gallery.attr('id')) {
			return;
		}

		var suffix = fallbackIndex || (Date.now() + '-' + Math.floor(Math.random() * 1000));
		$gallery.attr('id', 'jzsa-album-' + suffix);
	}

	function isGalleryInitialized($gallery) {
		return !!($gallery && $gallery.length && $gallery.attr('data-jzsa-initialized') === 'true');
	}

	function markGalleryInitialized($gallery) {
		if ($gallery && $gallery.length) {
			$gallery.attr('data-jzsa-initialized', 'true');
		}
	}

    // Press the active slide's play button as a user would: one native click, so the
    // plugin's and Plyr's handlers each run once (a jQuery trigger would also replay
    // the native click, which the plugin reads as "pause").
    function startActiveSlideVideo($slideshowEl, attempt, startAt) {
        var video = $slideshowEl.find('.swiper-slide-active video')[0];
        ensureVideoPlayer(video);
        var $play = $slideshowEl.find('.swiper-slide-active .plyr__control--overlaid').first();
        if ($play.length && video) {
            if (startAt > 0) {
                seekVideoWhenReady(video, startAt);
            }
            if (video.paused) {
                $play[0].click();
            }
            return;
        }
        if (attempt < 8) {
            setTimeout(function() {
                startActiveSlideVideo($slideshowEl, attempt + 1, startAt);
            }, 100);
        }
    }

    function seekVideoWhenReady(video, time) {
        if (video.readyState >= 1) {
            try { video.currentTime = time; } catch (e) { /* Starts from the beginning instead. */ }
            return;
        }
        $(video).one('loadedmetadata', function() {
            try { video.currentTime = time; } catch (e) { /* Starts from the beginning instead. */ }
        });
    }

    // A video paused part way in one player (a gallery tile or its viewer) shows in the other
    // paused at the same moment, with its control bar, as after the visitor's own pause.
    function showPausedAt(video, time) {
        if (!video || !(time > 0.05)) {
            return;
        }
        ensureVideoPlayer(video);
        try { video.currentTime = time; } catch (e) { /* Stays at its start instead. */ }
        video.dispatchEvent(new Event('pause'));
        // Not loaded yet, so the bar knows no length: the album's, as Plyr writes it (00:14).
        var known = durationCache[getVideoSrc(video)];
        if (known && !(video.duration > 0 && isFinite(video.duration))) {
            $(video).closest('.jzsa-video-wrapper').find('.plyr__time--duration').text(/^\d:/.test(known) ? '0' + known : known);
        }
    }

    function pausedPartWay(video) {
        return !!video && video.paused && !video.ended && !video.error && video.currentTime > 0.05;
    }

    // Slider and carousel albums open the viewer on the album itself, and every switch
    // between inline, lightbox and fullscreen stops all videos. Note what the video was
    // doing before such a switch, then start it again once the switch has settled: a
    // playing video carries on from the same moment, and with viewer-video-autoplay a
    // video starts when the viewer opens. (Gallery albums have a separate viewer and
    // handle this in openGalleryPlayerAtIndex and notifyGalleryOnFullscreenExit.)
    function noteAlbumViewerSwitch(element, opening) {
        if (!element || $(element).hasClass('jzsa-gallery-slideshow') || $(element).hasClass('jzsa-gallery-album')) {
            return;
        }
        var video = $(element).find('.swiper-slide-active video.jzsa-video-player')[0];
        var playingAt = video && !video.paused && !video.ended && !video.error ? video.currentTime : null;
        var pending = $(element).data('jzsaViewerSwitch');
        var fresh = pending && Date.now() - pending.at < 2000;
        if (playingAt === null && fresh) {
            // A second notice for the same switch (fullscreen exit runs through two
            // paths); the video is already stopped by now, so keep the first notice.
            setTimeout(function() { resumeAlbumVideoAfterSwitch(element); }, 350);
            return;
        }
        // Autoplay starts a video at its start; one the visitor paused part way stays paused.
        var autoplay = opening && element.getAttribute('data-viewer-video-autoplay') === 'true' && !!video && !pausedPartWay(video);
        if (playingAt === null && !autoplay) {
            $(element).removeData('jzsaViewerSwitch');
            return;
        }
        if (autoplay && playingAt === null) {
            unlockVideoForLaterStart(video);
        }
        $(element).data('jzsaViewerSwitch', { time: playingAt, at: Date.now() });
        setTimeout(function() { resumeAlbumVideoAfterSwitch(element); }, 350);
    }

    // Safari (and Chrome once fullscreen has used up the click) lets a video with sound
    // start only from the user's click. Touching play() while the click is still
    // running unlocks this video element for a start a moment later.
    function unlockVideoForLaterStart(video) {
        if (!video) {
            return;
        }
        ensureVideoPlayer(video);
        try {
            var unlock = video.play();
            if (unlock && typeof unlock.catch === 'function') {
                unlock.catch(function() {});
            }
            video.pause();
        } catch (e) {
            // The real start reports its own problems.
        }
    }

    function resumeAlbumVideoAfterSwitch(element) {
        var pending = $(element).data('jzsaViewerSwitch');
        if (!pending || Date.now() - pending.at > 2000) {
            return;
        }
        var video = $(element).find('.swiper-slide-active video.jzsa-video-player')[0];
        if (video && !video.paused) {
            return;
        }
        startActiveSlideVideo($(element), 0, pending.time);
    }

    // A gallery viewer (lightbox or fullscreen) is about to stop its videos. Note the one
    // that is playing, so its gallery tile can carry on from the same moment once the
    // viewer has closed (see notifyGalleryOnFullscreenExit).
    function rememberPlayingViewerVideo(element) {
        if (!element || !$(element).hasClass('jzsa-gallery-slideshow')) {
            return;
        }
        var video = $(element).find('.swiper-slide-active video.jzsa-video-player')[0];
        var index = video ? parseInt(video.getAttribute('data-jzsa-media-index') || '', 10) : NaN;
        var paused = pausedPartWay(video);
        // The button and then the fullscreen change both announce the same exit. The
        // video is already stopped by the second notice, so the first one stands.
        var noted = $(element).data('jzsaPlayingVideo');
        if (video && video.paused && noted && !noted.paused && noted.index === index && Date.now() - noted.at < 500) {
            return;
        }
        if (!video || (video.paused && !paused) || video.ended || isNaN(index)) {
            $(element).removeData('jzsaPlayingVideo');
            return;
        }
        $(element).data('jzsaPlayingVideo', { index: index, time: video.currentTime, paused: paused, at: Date.now() });
    }

    // How every video stops: it pauses, which also ends a start or a recovery under way
    // (its playback session), and goes back to the beginning. The visitor's own pause and
    // a viewer switch (keepMoment) keep the moment. A viewer switch notes the moment of
    // the video that plays beforehand and starts it there again (noteAlbumViewerSwitch,
    // rememberPlayingViewerVideo).
    function stopVideo(videoEl, keepMoment) {
        try {
            videoEl.pause();
            // Also a video paused part way that has lost its frame (_jzsaReleaseFrame).
            if (videoEl.currentTime && !keepMoment) {
                videoEl.currentTime = 0;
                if (videoEl.readyState === 0) {
                    // Never loaded (a moment handed over by showPausedAt): no seek, so no 'seeked'
                    // that takes its paused look away. Say it, as playInOwnFrame does.
                    videoEl.dispatchEvent(new Event('seeked'));
                }
            }
        } catch (e) { /* ignore */ }
        // A video already paused reports no pause (as for a drag on its bar).
        $(videoEl).closest('.jzsa-album, .jzsa-gallery-album').removeClass('jzsa-video-playing').trigger('jzsa:video-stopped');
    }

    // The visitor leaves these videos: an album on a slide change. On a switch between
    // inline, lightbox and fullscreen (keepMoment) the whole page pauses, so no hidden
    // playback goes on, and a paused video stays paused at its moment.
    function stopVideosIn(scope, keepMoment) {
        $(scope).find('video.jzsa-video-player').each(function() {
            if (!neverPlayed(this)) {
                stopVideo(this, keepMoment);
            }
        });
    }

    // A video without its player has never played: there is nothing to stop. Its pause()
    // would cost Safari on iOS about 11 ms each (about 1 s on a page of 100 videos).
    // Every start, a pending one too, builds the player first (ensureVideoPlayer).
    function neverPlayed(videoEl) {
        return videoEl.paused && !videoEl._jzsaPlyr;
    }

    // Only one video plays on the page. Every other one pauses where it is, as if the
    // visitor had paused it, and a start or a recovery still under way ends.
    function stopOtherVideos(current) {
        $('video.jzsa-video-player').not(current).each(function() {
            if (neverPlayed(this)) {
                return;
            }
            try { this.pause(); } catch (e) { /* ignore */ }
        });
    }

    // ============================================================================
    // FULLSCREEN FUNCTIONALITY
    // ============================================================================

    // Fullscreen toggle function (with iPhone pseudo-fullscreen fallback).
    // Always enters/exits native (or pseudo) fullscreen; lightbox is handled
    // separately via toggleLightbox() and the dedicated .swiper-button-lightbox.
    function toggleFullscreen(element, showHints) {
        var showHintsFn = showHints;
        rememberPlayingViewerVideo(element);
        noteAlbumViewerSwitch(element, !isFullscreen(element) || isLightboxPresentationActive(element));
        stopVideosIn(document, true);
        // When already in the lightbox, isFullscreen() treats lightbox-active as
        // fullscreen, which would wrongly prevent entering native fullscreen from
        // within the lightbox. Use the native API directly for the check instead.
        var inLightbox = isLightboxActive(element);
        var nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement ||
                         document.mozFullScreenElement || document.msFullscreenElement;
        var currentlyFullscreen = inLightbox
            ? (nativeFsEl === element || $(element).hasClass('jzsa-pseudo-fullscreen'))
            : isFullscreen(element);
        var pseudoActive = $(element).hasClass('jzsa-pseudo-fullscreen');

        if (!currentlyFullscreen) {
            // On iPhone/iPod, use CSS-based pseudo fullscreen instead of the
            // Fullscreen API, which is not reliably supported for arbitrary
            // elements.
            if (isIphone()) {
                if (enterPseudoFullscreen(element) && typeof showHintsFn === 'function') {
                    showHintsFn();
                }
                // Native fullscreen events do not fire for pseudo fullscreen.
                $(element).trigger('jzsa:fullscreen-state', [true]);
            } else {
                // Save scroll position so we can restore it when exiting.
                // Skip when in lightbox - openLightbox already saved the scroll.
                if (!inLightbox) {
                    $(element).data('jzsa-scroll-y', window.scrollY || window.pageYOffset);
                }
                // Enter native fullscreen where supported
                if (element.requestFullscreen) {
                    element.requestFullscreen();
                } else if (element.webkitRequestFullscreen) {
                    element.webkitRequestFullscreen();
                } else if (element.mozRequestFullScreen) {
                    element.mozRequestFullScreen();
                } else if (element.msRequestFullscreen) {
                    element.msRequestFullscreen();
                }

                // Show hints if enabled
                if (typeof showHintsFn === 'function') {
                    showHintsFn();
                }
            }
        } else {
            if (pseudoActive) {
                // Exit pseudo fullscreen
                exitPseudoFullscreen(element);
                $(element).trigger('jzsa:fullscreen-state', [false]);
            } else {
                // Exit native fullscreen
                if (document.exitFullscreen) {
                    document.exitFullscreen();
                } else if (document.webkitExitFullscreen) {
                    document.webkitExitFullscreen();
                } else if (document.mozCancelFullScreen) {
                    document.mozCancelFullScreen();
                } else if (document.msExitFullscreen) {
                    document.msExitFullscreen();
                }
            }
        }
    }

    // ============================================================================
    // LIGHTBOX (alternative to native fullscreen: a dimmed overlay on top of the
    // page, showing the album in a bounded box rather than the whole screen).
    //
    // Implementation note: the lightbox reuses the existing fullscreen state and
    // styling. The album element is moved into a fixed full-viewport backdrop and
    // tagged with `jzsa-lightbox-active jzsa-is-fullscreen`, so all the
    // fullscreen-mode chrome/behaviour (controls, info boxes, slideshow,
    // navigation) applies; the lightbox-specific knobs (max width/height, corner
    // radius, image fit, backdrop colour) sit on top via CSS custom properties.
    // ============================================================================

    var _jzsaLightboxBackdrop = null;
    var _jzsaLightboxActiveEl = null;
    var _jzsaLightboxTriggerEl = null;
    var _jzsaLightboxKeyHandler = null;
    // Whether the lightbox was opened via keyboard (Enter/Space) rather than mouse.
    // Used in closeLightbox to decide whether to restore focus (keyboard a11y only).
    var _jzsaLightboxOpenedByKeyboard = false;
    // Last known cursor position, kept in sync by a single global mousemove listener.
    var _jzsaLastMouseClientX = 0;
    var _jzsaLastMouseClientY = 0;
    document.addEventListener('mousemove', function(e) {
        _jzsaLastMouseClientX = e.clientX;
        _jzsaLastMouseClientY = e.clientY;
    }, { passive: true, capture: true });

    // Whether an album opts into the lightbox instead of native fullscreen.
    function elementUsesLightbox(element) {
        if (!element || !element.getAttribute) {
            return false;
        }
        var mode = element.getAttribute('data-lightbox-toggle');
        return !!mode && mode !== 'disabled';
    }

    function getLightboxBackdrop() {
        if (_jzsaLightboxBackdrop && document.body.contains(_jzsaLightboxBackdrop)) {
            return _jzsaLightboxBackdrop;
        }
        var bd = document.createElement('div');
        bd.className = 'jzsa-lightbox-backdrop';
        bd.setAttribute('role', 'dialog');
        bd.setAttribute('aria-modal', 'true');
        bd.setAttribute('aria-label', jzsaI18n('lightboxDialogLabel') || 'Photo viewer');
        bd.setAttribute('tabindex', '-1');
        bd.style.display = 'none';
        document.body.appendChild(bd);
        _jzsaLightboxBackdrop = bd;
        return bd;
    }

    function getSampleCardAnchorId(element) {
        if (!element) {
            return '';
        }

        var card = $(element).closest('.jzsa-sample-card');
        if (!card.length) {
            return '';
        }

        return card.attr('id') || '';
    }

    function restoreSampleCardAnchor(anchorId) {
        if (!anchorId) {
            return;
        }

        var target = document.getElementById(anchorId);
        if (!target || !target.scrollIntoView) {
            return;
        }

        target.scrollIntoView({ block: 'start', behavior: 'auto' });
    }

    function isLightboxActive(element) {
        if (element) {
            return $(element).hasClass('jzsa-lightbox-active');
        }
        return !!_jzsaLightboxActiveEl;
    }

    function isLightboxPresentationActive(element) {
        if (!isLightboxActive(element)) {
            return false;
        }
        var nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement ||
                         document.mozFullScreenElement || document.msFullscreenElement;
        return nativeFsEl !== element && !$(element).hasClass('jzsa-pseudo-fullscreen');
    }

    // In the viewer, the bottom controls and text (counter, play button,
    // bottom information) sit right under a letterboxed photo instead of at
    // the bottom of the screen. They move up as one group by the variable
    // --jzsa-fs-photo-lift, and only as far as the black space allows.
    var VIEWER_PHOTO_LIFT_GAP = 8;
    function isViewerOpen(element) {
        var nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement;
        return nativeFsEl === element || $(element).hasClass('jzsa-is-fullscreen') ||
            $(element).hasClass('jzsa-pseudo-fullscreen') || $(element).hasClass('jzsa-lightbox-active');
    }
    function viewerPhotoBottom(album, img) {
        var style = window.getComputedStyle(img);
        if (style.objectFit !== 'contain' || !img.naturalWidth || !img.naturalHeight) return null;
        var box = img.getBoundingClientRect();
        if (!box.width || !box.height) return null;
        var scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
        var height = img.naturalHeight * scale;
        var free = box.height - height;
        var offset = free / 2;
        // Mirror the object-position rule for an outer viewer mosaic.
        if (album.getAttribute('data-fullscreen-mosaic') === 'true' &&
                album.getAttribute('data-fullscreen-mosaic-layout') === 'outer') {
            var albumStyle = window.getComputedStyle(album);
            if (album.getAttribute('data-fullscreen-mosaic-position') === 'top') {
                offset = Math.max(free / 2 - (parseFloat(albumStyle.paddingTop) || 0) / 2, 0);
            } else {
                offset = Math.min(free / 2 + (parseFloat(albumStyle.paddingBottom) || 0) / 2, free);
            }
        }
        return box.top + offset + height;
    }
    function setupViewerPhotoLift($container, swiper, layoutController) {
        var album = $container[0];
        var lift = 0;
        var frame = null;
        var groupSelector = '.swiper-pagination, .swiper-button-play-pause, .jzsa-activity-container';
        function setLift(value) {
            value = Math.max(0, Math.round(value));
            if (value === lift) return false;
            lift = value;
            if (lift) album.style.setProperty('--jzsa-fs-photo-lift', lift + 'px');
            else album.style.removeProperty('--jzsa-fs-photo-lift');
            return true;
        }
        function bottomGroupTop(photoBottom) {
            var elements = $container.children(groupSelector).get()
                .concat($container.find('> .jzsa-info-stack-bottom > .jzsa-info-box').get());
            var top = Infinity;
            elements.forEach(function(element) {
                var style = window.getComputedStyle(element);
                if (style.display === 'none' || style.visibility === 'hidden') return;
                var rect = element.getBoundingClientRect();
                if (!rect.width || !rect.height || rect.bottom <= photoBottom - 1) return;
                top = Math.min(top, rect.top);
            });
            return top;
        }
        function measure() {
            frame = null;
            if (!isViewerOpen(album)) {
                if (setLift(0)) layoutController.schedule();
                return;
            }
            var slide = swiper.slides && swiper.slides[swiper.activeIndex];
            var img = slide && !slide.querySelector('video') ? slide.querySelector('img') : null;
            var photoBottom = img ? viewerPhotoBottom(album, img) : null;
            var target = 0;
            if (photoBottom !== null) {
                var top = bottomGroupTop(photoBottom);
                if (top !== Infinity) target = lift + (top - (photoBottom + VIEWER_PHOTO_LIFT_GAP));
            }
            if (setLift(target)) {
                layoutController.schedule();
                schedule();
            }
        }
        function schedule() {
            if (frame !== null) return;
            // Two frames: the layout controller places the group first.
            frame = window.requestAnimationFrame(function() {
                frame = window.requestAnimationFrame(measure);
            });
        }
        swiper.on('slideChangeTransitionEnd', schedule);
        swiper.on('resize', schedule);
        album.addEventListener('load', schedule, true);
        window.addEventListener('resize', schedule);
        if (typeof MutationObserver === 'function') {
            new MutationObserver(schedule).observe(album, { attributes: true, attributeFilter: ['class'] });
        }
        swiper.on('destroy', function() {
            window.removeEventListener('resize', schedule);
            setLift(0);
        });
        schedule();
    }

    function ensureLightboxCloseButton($el) {
        var $btn = $el.children('.jzsa-lightbox-close');
        if (!$btn.length) {
            $btn = $('<button class="jzsa-lightbox-close" type="button"></button>');
            var label = jzsaI18n('closeLightbox') || 'Close';
            $btn.attr({
                'aria-label': label,
                'title': label
            });
            $btn.on('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                if (_jzsaLightboxActiveEl) {
                    closeLightbox(_jzsaLightboxActiveEl);
                }
            });
            $el.append($btn);
        }
        return $btn;
    }

    /** Move an element, where the browser can without emptying the frames in it (a playing Google video). */
    function moveInPage(element, parent, before) {
        if (parent.moveBefore && element.isConnected && parent.isConnected) {
            parent.moveBefore(element, before);
        } else {
            parent.insertBefore(element, before);
        }
    }

    function openLightbox(element, showHints) {
        if (!element || isLightboxActive(element)) {
            return;
        }
        var showHintsFn = showHints;
        if (_jzsaLightboxActiveEl && _jzsaLightboxActiveEl !== element) {
            closeLightbox(_jzsaLightboxActiveEl);
        }
        noteAlbumViewerSwitch(element, true);
        stopVideosIn(document, true);

        var $el = $(element);
        var backdrop = getLightboxBackdrop();
        var $backdrop = $(backdrop);

        // Backdrop colour: empty string lets the CSS default (dim black) apply.
        var bgRaw = $el.attr('data-lightbox-backdrop-color') || '';
        backdrop.style.background = bgRaw;

        // Remember where to restore the element to (a comment node keeps the spot).
        var placeholder = document.createComment('jzsa-lightbox-placeholder');
        if (element.parentNode) {
            element.parentNode.insertBefore(placeholder, element);
            $el.data('jzsaLightboxPlaceholder', placeholder);
        }

        // Remember scroll + make the box opaque (mirrors pseudo-fullscreen).
        $el.data('jzsa-scroll-y', window.scrollY || window.pageYOffset);
        $el.data('jzsa-sample-anchor-id', getSampleCardAnchorId(element));
        $el.data('jzsaLightboxOriginalBg', element.style.getPropertyValue('--gallery-bg-color'));
        var lbBoxBgRaw = $el.attr('data-lightbox-background-color') || $el.attr('data-background-color') || '';
        var boxBg = (lbBoxBgRaw && lbBoxBgRaw !== 'transparent') ? lbBoxBgRaw : '#000';
        element.style.setProperty('--gallery-bg-color', boxBg);

        // Bounded-box caps + corner radius.
        var maxW = parseInt($el.attr('data-lightbox-max-width'), 10);
        var maxH = parseInt($el.attr('data-lightbox-max-height'), 10);
        if (!isNaN(maxW) && maxW > 0) {
            element.style.setProperty('--jzsa-lightbox-max-width', maxW + 'px');
        } else {
            element.style.removeProperty('--jzsa-lightbox-max-width');
        }
        if (!isNaN(maxH) && maxH > 0) {
            element.style.setProperty('--jzsa-lightbox-max-height', maxH + 'px');
        } else {
            element.style.removeProperty('--jzsa-lightbox-max-height');
        }
        var cornerRadius = parseInt($el.attr('data-lightbox-corner-radius'), 10);
        if (!isNaN(cornerRadius) && cornerRadius >= 0) {
            element.style.setProperty('--jzsa-lightbox-corner-radius', cornerRadius + 'px');
        } else {
            element.style.removeProperty('--jzsa-lightbox-corner-radius');
        }

        moveInPage(element, backdrop, null);
        ensureLightboxCloseButton($el);
        $el.addClass('jzsa-lightbox-active jzsa-is-fullscreen');
        $('html, body').addClass('jzsa-no-scroll');
        $('html').addClass('jzsa-lightbox-open');

        backdrop.style.display = 'flex';
        // Force a reflow so the opacity transition runs from 0.
        // eslint-disable-next-line no-unused-expressions
        backdrop.offsetWidth;
        $backdrop.addClass('jzsa-lightbox-visible');

        _jzsaLightboxActiveEl = element;
        _jzsaLightboxTriggerEl = document.activeElement;
        // Record whether the trigger element was keyboard-focused (not mouse-clicked).
        // Only restore focus on close when keyboard opened, to prevent :focus-visible
        // from making gallery thumbnail buttons appear stale after a mouse-driven close.
        try {
            _jzsaLightboxOpenedByKeyboard = !!(
                _jzsaLightboxTriggerEl &&
                typeof _jzsaLightboxTriggerEl.matches === 'function' &&
                _jzsaLightboxTriggerEl.matches(':focus-visible')
            );
        } catch (e) {
            _jzsaLightboxOpenedByKeyboard = false;
        }

        var swiper = swipers[element.id];
        if (swiper) {
            swiper._jzsaKeyboardOwnerBeforeLightbox = keyboardOwnerGalleryId;
            claimGalleryKeyboardOwner(element.id);
        }
        if (swiper && $el.attr('data-mode') === 'carousel') {
            if (swiper._jzsaLightboxOriginalSlidesPerView == null) {
                swiper._jzsaLightboxOriginalSlidesPerView = swiper.params.slidesPerView;
                swiper._jzsaLightboxOriginalBreakpoints   = swiper.params.breakpoints;
                swiper._jzsaLightboxOriginalCenteredSlides = swiper.params.centeredSlides;
            }
            swiper.params.slidesPerView = 1;
            swiper.params.centeredSlides = true;
            swiper.params.breakpoints = undefined;
        }
        if (swiper && typeof swiper.update === 'function') {
            swiper.update();
        }

        // Apply lightbox-specific display settings (controls color, navigation, video controls).
        // Reads data-lightbox-* attrs (pre-resolved from the three-tier hierarchy by PHP).
        var fsParams = swiper && swiper._jzsaFullscreenParams;
        if (fsParams) {
            var lbControlsColor = $el.attr('data-lightbox-controls-color') || '';
            var lbVideoColor    = $el.attr('data-lightbox-video-controls-color') || '';
            var lbShowNavAttr   = $el.attr('data-lightbox-show-navigation');
            var lbShowNav       = lbShowNavAttr !== undefined ? (lbShowNavAttr === 'true') : fsParams.showNavigation;
            var lbVcaAttr       = $el.attr('data-lightbox-video-controls-autohide');
            var lbVca           = lbVcaAttr !== undefined ? (lbVcaAttr === 'true') : fsParams.videoControlsAutohide;
            var lbInfoFontSize  = getInfoFontSizePx($el, 'data-lightbox-info-font-size', fsParams.infoFontSize);
            var lbInfoFontFamily = getInfoFontFamily($el, 'data-lightbox-info-font-family', fsParams.infoFontFamily);
            var lbInfoFontColor = getInfoFontColor($el, 'data-lightbox-info-font-color', fsParams.infoFontColor);
            var lbInfoBackgroundColor = getInfoFontColor($el, 'data-lightbox-info-background-color', fsParams.infoBackgroundColor);

            // Build one-shot params object: "fullscreen" slots carry lightbox values.
            var lbDisplayParams = {
                galleryId:                    fsParams.galleryId,
                showNavigation:               fsParams.showNavigation,
                fullscreenShowNavigation:     lbShowNav,
                controlsColor:                fsParams.controlsColor,
                fullscreenControlsColor:      lbControlsColor,
                videoControlsColor:           fsParams.videoControlsColor,
                fullscreenVideoControlsColor: lbVideoColor,
                videoControlsAutohide:        fsParams.videoControlsAutohide,
                fullscreenVideoControlsAutohide: lbVca,
                infoFontSize:           fsParams.infoFontSize,
                fullscreenInfoFontSize: lbInfoFontSize,
                infoFontFamily:           fsParams.infoFontFamily,
                fullscreenInfoFontFamily: lbInfoFontFamily,
                infoFontColor:           fsParams.infoFontColor,
                fullscreenInfoFontColor: lbInfoFontColor,
                infoBackgroundColor:           fsParams.infoBackgroundColor,
                fullscreenInfoBackgroundColor: lbInfoBackgroundColor,
                fullscreenDisplayMaxWidth:  null,
                fullscreenDisplayMaxHeight: null,
                fullscreenCornerRadius: null,
                inlineSlideshowAutoresume:    fsParams.inlineSlideshowAutoresume || fsParams.slideshowAutoresume,
                fullscreenSlideshowAutoresume: parseSlideshowAutoresumeAttr(
                    $el.attr('data-lightbox-slideshow-autoresume'),
                    fsParams.inlineSlideshowAutoresume || fsParams.slideshowAutoresume
                )
            };
            applyFullscreenDisplayOverrides(element, swiper, lbDisplayParams, true);
            swiper._jzsaLightboxDisplayParams = lbDisplayParams;
        }
        if (swiper && swiper._jzsaExpandedMosaicController) {
            swiper._jzsaExpandedMosaicController.useLightbox();
        }

        // Start lightbox slideshow if configured.
        if (swiper && fsParams && fsParams.lightboxSlideshow !== 'disabled') {
            if (swiper.autoplay && swiper.autoplay.running) { swiper.autoplay.stop(); }
            var lbOpenDelay = fsParams.lightboxSlideshowDelay * MILLISECONDS_PER_SECOND;
            swiper.params.autoplay.delay = lbOpenDelay;
            if (swiper.autoplay) { swiper.autoplay.delay = lbOpenDelay; }
            if (!fsParams.slideshowPausedByInteraction && fsParams.lightboxSlideshow === 'auto') {
                swiper.autoplay.start();
            }
        }

        $el.trigger('jzsa:fullscreen-state', [true]);
        if (typeof showHintsFn === 'function') {
            showHintsFn();
        }

        _jzsaLightboxKeyHandler = function(e) {
            if (e.key === 'Escape' || e.keyCode === 27) {
                // When in native fullscreen from within the lightbox, let the
                // browser handle Esc; handleFullscreenChange will return us to
                // the lightbox rather than closing it entirely.
                var nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement ||
                                 document.mozFullScreenElement || document.msFullscreenElement;
                if (nativeFsEl === element) {
                    return;
                }
                e.preventDefault();
                closeLightbox(element);
                return;
            }
            if (e.key === 'Tab') {
                // Lightbox controls stay hidden until the album is hovered or holds focus,
                // and hidden buttons cannot take focus. Without this, Tab with the mouse
                // outside the album skipped every button and left the lightbox.
                if (!$el.hasClass('jzsa-lightbox-keyboard')) {
                    $el.addClass('jzsa-lightbox-keyboard');
                    // eslint-disable-next-line no-unused-expressions
                    backdrop.offsetWidth;
                }
                var focusable = Array.prototype.slice.call(
                    backdrop.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
                ).filter(function(el) {
                    return el.offsetParent !== null && window.getComputedStyle(el).visibility !== 'hidden';
                });
                if (focusable.length < 2) { e.preventDefault(); return; }
                var first = focusable[0];
                var last = focusable[focusable.length - 1];
                if (focusable.indexOf(document.activeElement) === -1) {
                    // Focus is on the backdrop itself: step into the controls, never out of the lightbox.
                    e.preventDefault();
                    (e.shiftKey ? last : first).focus();
                } else if (e.shiftKey) {
                    if (document.activeElement === first) { e.preventDefault(); last.focus(); }
                } else {
                    if (document.activeElement === last) { e.preventDefault(); first.focus(); }
                }
            }
        };
        document.addEventListener('keydown', _jzsaLightboxKeyHandler, true);
        $backdrop.off('click.jzsaLightbox').on('click.jzsaLightbox', function(e) {
            if (e.target === backdrop) {
                var nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement ||
                                 document.mozFullScreenElement || document.msFullscreenElement;
                if (nativeFsEl === element) {
                    return;
                }
                closeLightbox(element);
            }
        });

        try {
            backdrop.focus();
        } catch (err) { /* ignore */ }
    }

    function closeLightbox(element) {
        if (!element || !isLightboxActive(element)) {
            return;
        }
        rememberPlayingViewerVideo(element);
        noteAlbumViewerSwitch(element, false);
        stopVideosIn(document, true);

        var $el = $(element);
        var backdrop = _jzsaLightboxBackdrop;

        // iPhone pseudo fullscreen entered from the lightbox: leave it first,
        // so it does not stay on the album after the lightbox closes.
        if ($el.hasClass('jzsa-pseudo-fullscreen')) {
            exitPseudoFullscreen(element);
        }

        $el.removeClass('jzsa-lightbox-active jzsa-is-fullscreen jzsa-lightbox-keyboard');
        if (backdrop) {
            $(backdrop).removeClass('jzsa-lightbox-visible').off('click.jzsaLightbox');
        }
        if (_jzsaLightboxKeyHandler) {
            document.removeEventListener('keydown', _jzsaLightboxKeyHandler, true);
            _jzsaLightboxKeyHandler = null;
        }

        // Move the element back to where it came from.
        var placeholder = $el.data('jzsaLightboxPlaceholder');
        if (placeholder && placeholder.parentNode) {
            moveInPage(element, placeholder.parentNode, placeholder);
            placeholder.parentNode.removeChild(placeholder);
        }
        $el.removeData('jzsaLightboxPlaceholder');

        var origBg = $el.data('jzsaLightboxOriginalBg');
        if (origBg) {
            element.style.setProperty('--gallery-bg-color', origBg);
        } else {
            element.style.removeProperty('--gallery-bg-color');
        }
        $el.removeData('jzsaLightboxOriginalBg');
        element.style.removeProperty('--jzsa-lightbox-max-width');
        element.style.removeProperty('--jzsa-lightbox-max-height');
        element.style.removeProperty('--jzsa-lightbox-corner-radius');

        $('html, body').removeClass('jzsa-no-scroll');
        $('html').removeClass('jzsa-lightbox-open');
        if (backdrop) {
            backdrop.style.display = 'none';
        }

        // Force the browser to re-evaluate :hover after the backdrop disappears.
        // Without this, the gallery item under the cursor position can stay "stuck"
        // in :hover state because browsers only update hover on pointer movement.
        try {
            document.dispatchEvent(new MouseEvent('mousemove', {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: _jzsaLastMouseClientX,
                clientY: _jzsaLastMouseClientY
            }));
        } catch (e) { /* ignore */ }

        var swiper = swipers[element.id];
        var keyboardOwnerBeforeLightbox = swiper ? swiper._jzsaKeyboardOwnerBeforeLightbox : null;
        if (swiper && swiper._jzsaLightboxOriginalSlidesPerView != null) {
            var targetIndex = (typeof swiper.realIndex === 'number') ? swiper.realIndex : swiper.activeIndex;
            swiper.params.slidesPerView  = swiper._jzsaLightboxOriginalSlidesPerView;
            swiper.params.centeredSlides = swiper._jzsaLightboxOriginalCenteredSlides;
            swiper.params.breakpoints    = swiper._jzsaLightboxOriginalBreakpoints;
            swiper._jzsaLightboxOriginalSlidesPerView  = null;
            swiper._jzsaLightboxOriginalBreakpoints    = null;
            swiper._jzsaLightboxOriginalCenteredSlides = null;
            if (swiper && typeof swiper.update === 'function') {
                swiper.update();
            }
            if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
                swiper.slideToLoop(targetIndex, 0, false);
            } else {
                swiper.slideTo(targetIndex, 0, false);
            }
        } else if (swiper && typeof swiper.update === 'function') {
            swiper.update();
        }

        // Restore inline display settings (controls color, navigation, video controls).
        var fsParams = swiper && swiper._jzsaFullscreenParams;
        if (fsParams) {
            applyFullscreenDisplayOverrides(element, swiper, fsParams, false);
            swiper._jzsaLightboxDisplayParams = null;
        }
        if (swiper && swiper._jzsaExpandedMosaicController) {
            swiper._jzsaExpandedMosaicController.useFullscreen();
        }

        // Stop lightbox slideshow and restore inline slideshow if it was running.
        if (swiper && fsParams) {
            if (swiper.autoplay && swiper.autoplay.running) { swiper.autoplay.stop(); }
            if (fsParams.slideshow === 'auto' && !fsParams.slideshowPausedByInteraction) {
                var lbCloseNormalDelay = fsParams.slideshowDelay * MILLISECONDS_PER_SECOND;
                swiper.params.autoplay.delay = lbCloseNormalDelay;
                if (swiper.autoplay) { swiper.autoplay.delay = lbCloseNormalDelay; }
                swiper.autoplay.start();
            }
        }

        $el.trigger('jzsa:fullscreen-state', [false]);
        notifyGalleryOnFullscreenExit(element, swiper);

        var sampleAnchorId = $el.data('jzsa-sample-anchor-id');
        if (sampleAnchorId) {
            window.requestAnimationFrame(function () {
                window.requestAnimationFrame(function () {
                    restoreSampleCardAnchor(sampleAnchorId);
                });
            });
        }
        $el.removeData('jzsa-sample-anchor-id');

        _jzsaLightboxActiveEl = null;
        if (swiper) {
            delete swiper._jzsaKeyboardOwnerBeforeLightbox;
            if (keyboardOwnerBeforeLightbox && keyboardOwnerBeforeLightbox !== element.id) {
                restoreGalleryKeyboardOwner(keyboardOwnerBeforeLightbox);
            } else if ($el.is(':visible')) {
                claimGalleryKeyboardOwner(element.id);
            } else {
                restoreGalleryKeyboardOwner(null);
            }
        }
        // Only restore focus when the lightbox was opened via keyboard. For mouse-
        // opened lightboxes, restoring focus causes :focus-visible to appear on the
        // gallery thumbnail button, making it look stale after close.
        if (_jzsaLightboxOpenedByKeyboard && _jzsaLightboxTriggerEl && typeof _jzsaLightboxTriggerEl.focus === 'function') {
            try {
                _jzsaLightboxTriggerEl.focus();
            } catch (err) { /* ignore */ }
        }
        _jzsaLightboxTriggerEl = null;
        _jzsaLightboxOpenedByKeyboard = false;
    }

    function toggleLightbox(element, showHints) {
        if (isLightboxActive(element)) {
            closeLightbox(element);
        } else {
            openLightbox(element, showHints);
        }
    }

    // ============================================================================
    // HINT SYSTEM
    // ============================================================================

    // Show gesture hints only the first few times, with a global counter across all albums.
    // To reset fullscreen hints for testing: localStorage.removeItem('jzsa-hints-counter')
    // To reset lightbox hints for testing: localStorage.removeItem('jzsa-lightbox-hints-counter')
    function createHintSystem(galleryId, storageKey, hintLines) {
        var HINTS_STORAGE_KEY = storageKey || 'jzsa-hints-counter'; // Global counter for all albums
        var MAX_HINT_DISPLAYS = 1; // Maximum number of times to show hints
        var HINT_FADE_IN_DELAY = 100; // ms
        var HINT_FADE_OUT_DELAY = 500; // ms
        var HINT_DISPLAY_DURATION = 4500; // ms - visible time; with the fade the hint is gone after ~5 s
        var HINT_GESTURE_DISMISS_DELAY = 500; // ms - after a browse gesture the hint is gone within ~1 s
        var DEFAULT_HINTS = [
            'Click / tap / swipe left or right to browse photos',
            'Press Esc or tap \u29C9 to exit fullscreen'
        ];
        var configuredHints = hintLines && hintLines.length ? hintLines : DEFAULT_HINTS;

        return function showHints() {
            // Check if we should show hints
            try {
                var hintCount = parseInt(localStorage.getItem(HINTS_STORAGE_KEY) || '0');

                if (hintCount >= MAX_HINT_DISPLAYS) {
                    return; // Already shown enough times
                }

                // Increment counter
                localStorage.setItem(HINTS_STORAGE_KEY, String(hintCount + 1));

                // Build hint message
                var hints = configuredHints.slice();

                if (hints.length === 0) {
                    return; // No hints to show
                }

                // Create hint overlay - use line breaks instead of bullets
                var hintText = hints.join('<br>');
                var $hint = $('<div class="jzsa-hint">' + hintText + '</div>');
                var $host = $('#' + galleryId);
                var hintNs = '.jzsaHint' + galleryId;
                var hideTimer = null;
                var hidden = false;
                $host.append($hint);

                function hideHint() {
                    if (hidden) {
                        return;
                    }
                    hidden = true;
                    clearTimeout(hideTimer);
                    $host.off(hintNs);
                    $(document).off(hintNs);
                    $hint.removeClass('jzsa-hint-visible');
                    setTimeout(function() {
                        $hint.remove();
                    }, HINT_FADE_OUT_DELAY);
                }

                // The visitor already did one of the suggested gestures: hide soon.
                function onBrowseGesture() {
                    clearTimeout(hideTimer);
                    hideTimer = setTimeout(hideHint, HINT_GESTURE_DISMISS_DELAY);
                }
                $host.on('pointerup' + hintNs + ' touchend' + hintNs, onBrowseGesture);
                $(document).on('keydown' + hintNs, function(e) {
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        onBrowseGesture();
                    }
                });

                // Fade in
                setTimeout(function() {
                    if (!hidden) {
                        $hint.addClass('jzsa-hint-visible');
                    }
                }, HINT_FADE_IN_DELAY);

                // Fade out after a few seconds
                hideTimer = setTimeout(hideHint, HINT_DISPLAY_DURATION);

			} catch (e) {
				// localStorage might not be available (private browsing, etc.)
				jzsaDebug('Hints not available:', e);
			}
		};
    }

    // ============================================================================
    // HELPER FUNCTIONS
    // ============================================================================

    // Time conversion constant (shared by all helpers and initializers)
    var MILLISECONDS_PER_SECOND = 1000; // Conversion factor from seconds to milliseconds
    // Loader UX: the spinner fades in only after a second (see .jzsa-loader-inner
    // in the CSS), then the copy is revealed progressively. Fast loads show nothing,
    // so the album never waits just to keep the spinner on screen.
    var LOADER_TEXT_SHOW_DELAY_MS = 1400;
    var LOADER_SLOW_MESSAGE_DELAY_MS = 8000;
    var LOADER_MIN_VISIBLE_MS = 0;

    // Helper: Run after the next paint cycle (double RAF) to avoid synchronous
    // layout flushes when restarting CSS transitions.
    function runOnNextPaint(callback) {
        var raf = window.requestAnimationFrame || function(cb) { return window.setTimeout(cb, 16); };
        raf(function() {
            raf(function() {
                callback();
            });
        });
    }

    // Helper: Prefer transitionend, with a timeout fallback for safety.
    function waitForTransitionEnd($element, fallbackMs, callback) {
        var done = false;
        function finish() {
            if (done) {
                return;
            }
            done = true;
            if ($element && $element.length) {
                $element.off('.jzsaTransitionWait');
            }
            callback();
        }

        if ($element && $element.length) {
            $element.on('transitionend.jzsaTransitionWait webkitTransitionEnd.jzsaTransitionWait', function(event) {
                if (!event || event.target !== $element[0]) {
                    return;
                }
                finish();
            });
        }

        window.setTimeout(finish, fallbackMs);
    }

    // Helper: Detect Android (for platform-specific workarounds)
    function isAndroid() {
        var ua = window.navigator.userAgent || '';
        return /Android/i.test(ua);
    }

    // Helper: Detect iOS devices (iPhone, iPad, iPod, and iPadOS with Mac-like UA)
    // Used for pseudo fullscreen fallback and for old-iOS layout workarounds.
    function isIosDevice() {
        var ua = window.navigator.userAgent || '';
        var isAppleMobile = /iPad|iPhone|iPod/i.test(ua);
        var isTouchMac = /Macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1;
        return isAppleMobile || isTouchMac;
    }

    // Helper: Detect touch-capable devices for pinch gestures.
    // We only keep zoom enabled on touch input to avoid desktop
    // mouse/double-click zoom conflicts with fullscreen gestures.
    function hasTouchInput() {
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
            return true;
        }
        return (window.navigator.maxTouchPoints || 0) > 0;
    }

    // Helper: Detect iPhone/iPod (used for pseudo fullscreen fallback)
    function isIphone() {
        var ua = window.navigator.userAgent || '';
        return /iPhone|iPod/i.test(ua);
    }

    // Helper: Check if currently in fullscreen (native or pseudo)
    function isFullscreen(targetElement) {
        var nativeElement = document.fullscreenElement || document.webkitFullscreenElement ||
                  document.mozFullScreenElement || document.msFullscreenElement;

        if (nativeElement) {
            return targetElement ? nativeElement === targetElement : true;
        }

        if (targetElement) {
            return $(targetElement).hasClass('jzsa-pseudo-fullscreen') || $(targetElement).hasClass('jzsa-lightbox-active');
        }

        return $('.jzsa-pseudo-fullscreen, .jzsa-lightbox-active').length > 0;
    }

    // Helper: Enter/exit pseudo fullscreen (CSS-driven fallback for iPhone)
    // Paints page background black to blend with browser chrome (YouTube-like).
    var _savedHtmlBg = '';
    var _savedBodyBg = '';

    function enterPseudoFullscreen(element) {
        if (!element) {
            return false;
        }
        var $el = $(element);
        if ($el.hasClass('jzsa-pseudo-fullscreen')) {
            return true;
        }

        // Save scroll position for restoration on exit. Skip when in the
        // lightbox: openLightbox already saved it and the page is locked.
        if (!$el.hasClass('jzsa-lightbox-active')) {
            $el.data('jzsa-scroll-y', window.scrollY || window.pageYOffset);
        }

        // Paint page background to match fullscreen so browser chrome blends in
        _savedHtmlBg = document.documentElement.style.backgroundColor;
        _savedBodyBg = document.body.style.backgroundColor;
        var fsBgRaw = $el.attr('data-fullscreen-background-color') ||
                      $el.attr('data-background-color') || '';
        var fsBg = (fsBgRaw && fsBgRaw !== 'transparent') ? fsBgRaw : '#000';
        document.documentElement.style.backgroundColor = fsBg;
        document.body.style.backgroundColor = fsBg;

        // Apply fullscreen background to the gallery element itself.
        // The CSS variable --gallery-bg-color may be 'transparent' for inline
        // mode; override it so the fixed container is fully opaque.
        $el.data('jzsa-pseudo-fs-original-bg', element.style.getPropertyValue('--gallery-bg-color'));
        element.style.setProperty('--gallery-bg-color', fsBg);

        $el.addClass('jzsa-pseudo-fullscreen jzsa-is-fullscreen');
        $('html, body').addClass('jzsa-no-scroll');
        refreshSwiperLayout(element);
        return true;
    }

    // Pseudo fullscreen resizes the album without resizing the window. Swiper
    // 11 notices that through its ResizeObserver, but an older Swiper loaded
    // by another plugin (e.g. The Events Calendar Pro) can replace ours and
    // only listens to window resize, leaving slides at the old size.
    function refreshSwiperLayout(element) {
        var swiper = (element && element.swiper) || (element && swipers[element.id]);
        if (swiper && !swiper.destroyed && typeof swiper.update === 'function') {
            swiper.update();
        }
    }

    function exitPseudoFullscreen(element) {
        if (!element) {
            return;
        }
        var $el = $(element);

        // Restore page background
        document.documentElement.style.backgroundColor = _savedHtmlBg;
        document.body.style.backgroundColor = _savedBodyBg;

        // Restore original --gallery-bg-color
        var originalBg = $el.data('jzsa-pseudo-fs-original-bg');
        if (originalBg !== undefined) {
            if (originalBg) {
                element.style.setProperty('--gallery-bg-color', originalBg);
            } else {
                element.style.removeProperty('--gallery-bg-color');
            }
            $el.removeData('jzsa-pseudo-fs-original-bg');
        }

        // Entered from inside the lightbox: return to the lightbox, which
        // keeps jzsa-is-fullscreen, the scroll lock and the saved scroll.
        if ($el.hasClass('jzsa-lightbox-active')) {
            $el.removeClass('jzsa-pseudo-fullscreen');
            refreshSwiperLayout(element);
            return;
        }

        $el.removeClass('jzsa-pseudo-fullscreen jzsa-is-fullscreen');
        $('html, body').removeClass('jzsa-no-scroll');
        refreshSwiperLayout(element);

        notifyGalleryOnFullscreenExit(element, swipers[element.id]);
    }

    // Helper: Restore page scroll and notify the gallery to navigate to the
    // last-viewed photo after any fullscreen exit (native or pseudo).
    // A single shared function ensures both exit paths behave identically
    // and cannot diverge.
    //
    // @param {Element} element  The slideshow DOM element that was in fullscreen.
    // @param {Object}  swiper   The Swiper instance for that element.
    function notifyGalleryOnFullscreenExit(element, swiper) {
        var $el = $(element);
        var savedY = $el.data('jzsa-scroll-y');

        // Only act if this element was the one that entered fullscreen.
        // savedY is set exclusively on FS entry; its absence means this
        // handler fired for a gallery that was never in fullscreen (e.g. a
        // second gallery on the same page whose fullscreenchange listener
        // fired as a bystander when another gallery exited).
        if (savedY == null) {
            return;
        }

        window.scrollTo(0, savedY);
        $el.removeData('jzsa-scroll-y');

        if ($el.hasClass('jzsa-gallery-slideshow') && swiper) {
            var currentIndex = (typeof swiper.realIndex === 'number') ? swiper.realIndex : swiper.activeIndex;
            var galleryId = element.id.replace(/-slideshow$/, '');
            $('#' + galleryId).trigger('jzsa:focus-index', [currentIndex]);

            var playing = $el.data('jzsaPlayingVideo');
            $el.removeData('jzsaPlayingVideo');
            if (playing && Date.now() - playing.at < 3000) {
                $('#' + galleryId).trigger('jzsa:continue-video', [playing.index, playing.time, playing.paused]);
            }
        }
    }

    // Helper: Check if click should be ignored (clicked on UI element)
    function shouldIgnoreClick(target) {
        return isActiveVideoTarget(target) || $(target).closest('.swiper-button-next, .swiper-button-prev, .swiper-button-fullscreen, .swiper-button-lightbox, .swiper-button-external-link, .jzsa-info-link, .jzsa-activity, .swiper-button-download, .swiper-button-play-pause, .swiper-pagination, .plyr__controls, .plyr__control').length > 0;
    }

    // Helper: A click on a video of a slider or viewer that starts, plays or is paused
    // part way does nothing: it never pauses, moves on or closes the viewer. Only the
    // control bar works it, so no hidden button waits in the middle. Gallery tiles keep
    // their own rules.
    function isActiveVideoTarget(target) {
        var $video = $(target).closest('.jzsa-video-wrapper');
        if (!$video.length || $video.closest('.jzsa-gallery-item').length) {
            return false;
        }
        return $video.hasClass('jzsa-video-paused') || $video.find('.plyr--playing, .jzsa-plyr-loading').length > 0;
    }

    // Helper: Read gallery mode data attributes.
    function readGalleryAttr($container, suffix) {
        return $container.attr('data-gallery-' + suffix);
    }

    // Helper: Read a boolean data attribute with fallback.
    function readBooleanDataAttr($container, attrName, fallback) {
        var value = $container.attr(attrName);
        if (value === undefined) {
            return !!fallback;
        }
        return value === 'true';
    }

    // Helper: Read an optional positive integer data attribute.
    function readOptionalPositiveIntAttr($container, attrName) {
        var rawValue = $container.attr(attrName);
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return null;
        }

        var parsed = parseInt(rawValue, 10);
        if (isNaN(parsed) || parsed <= 0) {
            return null;
        }

        return parsed;
    }

    // Helper: Read an optional non-negative integer data attribute.
    function readOptionalNonNegativeIntAttr($container, attrName) {
        var rawValue = $container.attr(attrName);
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return null;
        }

        var parsed = parseInt(rawValue, 10);
        return isNaN(parsed) || parsed < 0 ? null : parsed;
    }

    // Helper: Parse per-gallery download warning size from data attr (MB -> bytes).
    // Returns null when not specified, 0 to disable warning.
    function getDownloadWarningSizeBytes($container) {
        if (!$container || !$container.length) {
            return null;
        }

        var rawValue = $container.attr('data-download-size-warning');
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return null;
        }

        var parsedMb = parseInt(rawValue, 10);
        if (isNaN(parsedMb) || parsedMb < 0) {
            return null;
        }

        if (parsedMb === 0) {
            return 0;
        }

        return parsedMb * 1024 * 1024;
    }

    // Helper: Parse slideshow autoresume data attribute.
    function parseSlideshowAutoresumeAttr(rawValue, fallbackValue) {
        var fallback = (fallbackValue === undefined || fallbackValue === null || fallbackValue === '') ? 30 : fallbackValue;
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return fallback;
        }

        if (String(rawValue).toLowerCase() === 'disabled') {
            return 'disabled';
        }

        var parsed = parseInt(rawValue, 10);
        if (!isNaN(parsed) && parsed > 0) {
            return parsed;
        }

        return fallback;
    }

    // Helper: Write gallery mode data attributes.
    function writeGalleryAttr($container, suffix, value) {
        $container.attr('data-gallery-' + suffix, value);
    }

    // Helper: Double-tap detection for touch devices
    var DOUBLE_TAP_MAX_DELAY = 250; // ms - maximum time between taps to be considered a double-tap
    var lastTap = 0;
    function handleDoubleTap(e, callback) {
        var currentTime = new Date().getTime();
        var tapLength = currentTime - lastTap;

        if (tapLength < DOUBLE_TAP_MAX_DELAY && tapLength > 0) {
            e.preventDefault();
            callback(e);
            lastTap = 0;
        } else {
            lastTap = currentTime;
        }
    }

    // Trace tag for video auto-healing flow (use in browser console filter).
    var VIDEO_HEAL_TRACE_TAG = '[JZSA_HEAL_TRACE]';
    // Keep console trace focused strictly on heal attempts and outcomes.
    var VIDEO_HEAL_TRACE_EVENTS = {
        'heal-start': true,
        'heal-refresh-applied': true,
        'heal-refresh-failed': true,
        'heal-play-rejected': true,
        'playback-failed': true,
        'quality-drop': true
    };

    function shortMediaUrl(url) {
        if (!url) {
            return '';
        }
        if (url.length <= 96) {
            return url;
        }
        return url.slice(0, 56) + '…' + url.slice(-24);
    }

    function traceVideoHeal(eventName, payload) {
        if (!VIDEO_HEAL_TRACE_EVENTS[eventName]) {
            return;
        }
        if (!window.console || typeof window.console.log !== 'function') {
            return;
        }
        try {
            console.log(VIDEO_HEAL_TRACE_TAG + ' ' + eventName, payload || {});
        } catch (e) {
            // Ignore logging failures.
        }
    }

    // GOOGLE VIDEO RENDITIONS
    //
    // Google sends the original file for "=dv": often hundreds of MB (up to 8K HEVC),
    // usually with its index at the end and without range requests, so the browser
    // must download all of it before the first frame. Playback therefore uses
    // Google's web renditions (H.264, index first, range requests). video-quality
    // picks the first one: "auto" and "720p" start with 720p (m22), "1080p" with
    // 1080p (m37), "original" with the original. Not every video has every
    // rendition (no 1080p for a 720p upload, some answer 500), so a start that fails
    // moves on to the next one in GOOGLE_VIDEO_ORDER. Never on to the original:
    // browsers report a missing rendition and a lost connection alike, and a failing
    // connection must not start a download of hundreds of MB. Only a video that has
    // no rendition at all (isOriginalOnly) plays its original. Downloads keep the
    // original. With "auto", the adaptive quality (video-quality.js) picks the rendition
    // of each start (adaptiveUrl).
    var GOOGLE_VIDEO_ORDER = {
        'auto': ['m22', 'm37', 'm18'],
        '720p': ['m22', 'm37', 'm18'],
        '1080p': ['m37', 'm22', 'm18'],
        'original': ['dv']
    };
    var GOOGLE_VIDEO_URL_PATTERN = /^(https:\/\/lh\d*\.googleusercontent\.com\/[^=?#]+)=(m\d+|dv)$/;

    function parseGoogleVideoUrl(url) {
        var match = GOOGLE_VIDEO_URL_PATTERN.exec(url || '');
        return match ? { base: match[1], rendition: match[2] } : null;
    }

    function googleVideoOrder(quality) {
        return GOOGLE_VIDEO_ORDER[quality] || GOOGLE_VIDEO_ORDER.auto;
    }

    /**
     * Whether Google has no web rendition of this video, so only its original can play.
     * Only a 404 for each of them proves it: a lost connection, a server error or a
     * rendition that exists never reads as one. No Referer, as for playback.
     */
    function isOriginalOnly(url) {
        var parsed = parseGoogleVideoUrl(url);
        if (!parsed || !window.fetch) {
            return Promise.resolve(false);
        }
        return Promise.all(['m18', 'm22', 'm37'].map(function(rendition) {
            var abort = window.AbortController ? new AbortController() : null;
            return window.fetch(parsed.base + '=' + rendition, {
                referrerPolicy: 'no-referrer',
                cache: 'no-store',
                signal: abort ? abort.signal : undefined
            }).then(function(response) {
                if (abort) {
                    abort.abort(); // The status is all that is wanted.
                }
                return response.status === 404;
            }, function() {
                return false;
            });
        })).then(function(missing) {
            return missing.indexOf(false) === -1;
        });
    }

    /** URL a video element plays: the first rendition of video-quality instead of the original. */
    function videoPlaybackUrl(url, quality) {
        var parsed = parseGoogleVideoUrl(url);
        if (!parsed) {
            return url;
        }
        return parsed.base + '=' + googleVideoOrder(quality)[0];
    }

    /** Next Google rendition to try after url failed, or '' when none is left. */
    function nextVideoPlaybackUrl(url, quality) {
        var parsed = parseGoogleVideoUrl(url);
        if (!parsed) {
            return '';
        }
        var order = googleVideoOrder(quality);
        var index = order.indexOf(parsed.rendition);
        if (index < 0 || index >= order.length - 1) {
            return '';
        }
        return parsed.base + '=' + order[index + 1];
    }

    /** A fresh URL of a video in the rendition it plays now (its first one if it has none). */
    function sameRenditionUrl(freshUrl, currentUrl, quality) {
        var fresh = parseGoogleVideoUrl(freshUrl);
        var current = parseGoogleVideoUrl(currentUrl);
        return fresh && current ? fresh.base + '=' + current.rendition : videoPlaybackUrl(freshUrl, quality);
    }

    /**
     * The one way the source of a video changes once the visitor has played it: another
     * rendition, fresh URLs, or the same source loaded again after a failure. The new
     * source starts at the given moment (the browser's default playback start position;
     * Google's originals cannot seek, so they start over). Whoever calls it plays it.
     */
    function switchSource(videoEl, src, position) {
        var old = videoEl.getAttribute('src') || '';
        if (durationCache[old] && !durationCache[src]) {
            durationCache[src] = durationCache[old];
        }
        videoEl.setAttribute('src', src);
        videoEl.load();
        if (position > 0.05) {
            videoEl.currentTime = position;
        }
    }

    function isGoogleRendition(src) {
        var parsed = parseGoogleVideoUrl(src || '');
        return !!parsed && parsed.rendition !== 'dv';
    }

    /**
     * Google's renditions (googlevideo.com) answer 403 to any Referer but Google's own, and
     * a video element has no referrerpolicy of its own. So a Google video plays in an empty
     * frame that sends no Referer, and the policy of the page around it is left alone.
     *
     * The video element in the page never loads anything itself, but everything else (Plyr,
     * slides, recovery) keeps working with it: it hands its state, calls and events over
     * from and to the real video, which only exists from the first play() or load() on.
     */
    var MEDIA_SETTINGS = ['volume', 'muted', 'playbackRate'];
    var MEDIA_STATE = ['currentTime', 'duration', 'paused', 'ended', 'readyState', 'networkState', 'error',
        'buffered', 'seekable', 'seeking', 'played', 'videoWidth', 'videoHeight', 'currentSrc'];
    var MEDIA_EVENTS = ['loadstart', 'progress', 'suspend', 'abort', 'error', 'emptied', 'stalled', 'loadedmetadata',
        'loadeddata', 'canplay', 'canplaythrough', 'playing', 'waiting', 'seeking', 'seeked', 'ended',
        'durationchange', 'timeupdate', 'play', 'pause', 'ratechange', 'volumechange'];

    // The page keeps the frames of the video being watched and of the one watched before it
    // (for a quick return), most recent first. Older frames are closed, and so is the one
    // before whenever it still downloads while another video starts, which some browsers
    // (Firefox) do for a paused video. A video paused part way that is on the screen keeps
    // its frame too, so it goes on at once, up to WATCHED_FRAMES_MAX frames, until it is
    // scrolled away, or until the playing video runs out of data while it still downloads.
    // The one video that loads ahead (prefetchNextVideo) counts too: it only starts while
    // fewer frames are open, and gives way to any video that plays. Checked on play() and
    // again once the video has started ('play'), when the player has stopped the others.
    var WATCHED_FRAMES_KEPT = 2;
    var WATCHED_FRAMES_MAX = 6;
    var watchedFrames = [];
    var framesOnScreen = null;

    function keepWatchedFrame(videoEl) {
        // The video loaded ahead plays: it is watched now. Another one than the one that
        // played last: the video loaded ahead is no longer needed.
        if (prefetchedVideo === videoEl) {
            prefetchedVideo = null;
        } else if (watchedFrames[0] !== videoEl) {
            cancelVideoPrefetch();
        }
        var index = watchedFrames.indexOf(videoEl);
        if (index >= 0) {
            watchedFrames.splice(index, 1);
        }
        watchedFrames.unshift(videoEl);
        if (!framesOnScreen && window.IntersectionObserver) {
            // Scrolled away: a paused video there no longer needs its frame.
            framesOnScreen = new IntersectionObserver(function(entries) {
                if (entries.some(function(entry) { return !entry.isIntersecting; })) {
                    trimWatchedFrames();
                }
            });
        }
        if (framesOnScreen && videoEl.parentNode) {
            framesOnScreen.observe(videoEl.parentNode);
        }
        trimWatchedFrames();
    }

    // starved: the playing video waits for data. Paused videos that still download then
    // lose their frames even on the screen, so the line is left to the playing one.
    function trimWatchedFrames(starved) {
        watchedFrames.slice(1).forEach(function(other) {
            var real = other._jzsaRealVideo();
            if (real && !real.paused) {
                return; // Never one that plays.
            }
            var kept = watchedFrames.indexOf(other);
            if (kept >= WATCHED_FRAMES_MAX) {
                other._jzsaReleaseFrame();
                return;
            }
            // No real video: the browser emptied the frame (moved).
            var loading = real && Array.prototype.some.call(real.ownerDocument.querySelectorAll('video'), isStillLoading);
            if (real && !real.ended && real.currentTime > 0.05 && isOnScreen(other) && !(starved && loading)) {
                return;
            }
            if (kept >= WATCHED_FRAMES_KEPT || loading) {
                other._jzsaReleaseFrame();
            }
        });
    }

    function isOnScreen(videoEl) {
        var wrapper = videoEl.parentNode;
        if (!wrapper || !wrapper.isConnected) {
            return false;
        }
        var box = wrapper.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 &&
            box.top < window.innerHeight && box.left < window.innerWidth;
    }

    // All of it, in one piece: a copy that started ahead (or a seek) leaves gaps.
    function isLoadedInFull(video) {
        var buffered = video.buffered;
        return buffered.length === 1 && buffered.start(0) <= 0.5 && buffered.end(0) >= video.duration - 0.5;
    }

    function isStillLoading(video) {
        return video.networkState === video.NETWORK_LOADING && !isLoadedInFull(video);
    }

    function playInOwnFrame(videoEl) {
        if (videoEl._jzsaRealVideo || !isGoogleRendition(videoEl.getAttribute('src'))) {
            return;
        }
        var frame = null;
        var real = null;
        var preload = videoEl.preload;
        var startAt = 0; // Where a video paused part way was when its frame was released.
        videoEl._jzsaRealVideo = function() { return real; };

        function openFrame() {
            frame = document.createElement('iframe');
            frame.className = 'jzsa-video-frame';
            frame.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
            frame.setAttribute('aria-hidden', 'true');
            frame.tabIndex = -1;
            frame.addEventListener('load', function() {
                // Moving a frame within the page empties it. The next play() starts over.
                if (real && real.ownerDocument !== frame.contentDocument) {
                    // A video paused part way goes on from its moment, as after _jzsaReleaseFrame.
                    startAt = pausedAt;
                    real = null;
                    if (prefetchedVideo === videoEl) {
                        prefetchedVideo = null; // Its download ended with the move.
                    }
                    videoEl.dispatchEvent(new Event('pause'));
                    videoEl.dispatchEvent(new Event('emptied'));
                }
            });
            videoEl.parentNode.insertBefore(frame, videoEl.nextSibling);
            videoEl.parentNode.classList.add('jzsa-has-video-frame');
        }

        function openRealVideo() {
            if (!frame) {
                openFrame();
            }
            var doc = frame.contentDocument;
            if (real && real.ownerDocument === doc) {
                return real;
            }
            // Written, not only appended: older Firefox versions would replace an empty page later.
            doc.open();
            doc.write('<!DOCTYPE html><meta name="referrer" content="no-referrer"><body style="margin:0">');
            doc.close();

            var video = doc.createElement('video');
            video.setAttribute('playsinline', '');
            video.setAttribute('disablepictureinpicture', '');
            video.style.cssText = 'position:absolute;width:100%;height:100%;';
            video.preload = preload;
            MEDIA_SETTINGS.forEach(function(name) {
                video[name] = videoEl[name];
            });
            video.src = videoEl.getAttribute('src');
            if (startAt) {
                video.currentTime = startAt; // Where it starts once it has loaded.
                startAt = 0;
            }
            // Playing, as opposed to still getting going after play() (a start or a resume).
            var underWay = false;
            MEDIA_EVENTS.forEach(function(type) {
                video.addEventListener(type, function() {
                    if (video === real) {
                        videoEl.dispatchEvent(new Event(type));
                        if (type === 'play') {
                            underWay = false;
                            keepWatchedFrame(videoEl);
                        } else if (type === 'playing') {
                            underWay = true;
                        } else if (type === 'waiting' && underWay && !video.paused && watchedFrames[0] === videoEl) {
                            // It ran out of data while playing: other downloads give way.
                            trimWatchedFrames(true);
                        }
                    }
                });
            });
            ['pause', 'seeked', 'play'].forEach(function(type) {
                video.addEventListener(type, function() {
                    pausedAt = video === real && video.paused && !video.ended && video.currentTime > 0.05 ? video.currentTime : 0;
                    if (video === real && video.paused) {
                        showStill();
                    }
                });
            });
            // The still stays until the video shows its picture again: a new frame is empty
            // at first, and Android paints it black or from the start.
            ['playing', 'timeupdate'].forEach(function(type) {
                video.addEventListener(type, function() {
                    if (video === real && !video.paused && video.readyState >= 3) {
                        hideStill();
                    }
                });
            });
            doc.body.appendChild(video);
            real = video;
            return real;
        }

        // Android can paint a paused video in a frame black, in part, or with the picture of
        // another video. A video paused part way shows a still of its picture instead, and its
        // frame only while it plays. One back at the start shows its poster (CSS).
        var still = null;
        var pausedAt = 0; // The moment of a video paused part way, for a frame that the page moved.
        function showStill() {
            if (!real || !frame || real.ended || real.currentTime < 0.05) {
                hideStill();
                return;
            }
            var source = real;
            if (source.readyState < 2 || !source.videoWidth) {
                return;
            }
            if (!still) {
                still = document.createElement('canvas');
                still.className = 'jzsa-video-still';
                still.setAttribute('aria-hidden', 'true');
            }
            // Only as many pixels as the screen shows: a gallery tile needs a small picture.
            var box = videoEl.parentNode.getBoundingClientRect();
            var dpr = window.devicePixelRatio || 1;
            var scale = Math.min(1, Math.max(box.width * dpr / source.videoWidth, box.height * dpr / source.videoHeight));
            still.width = Math.max(1, Math.round(source.videoWidth * scale));
            still.height = Math.max(1, Math.round(source.videoHeight * scale));
            try {
                still.getContext('2d').drawImage(source, 0, 0, still.width, still.height);
            } catch (e) {
                return;
            }
            copyVideoFit(videoEl, still);
            if (still.parentNode !== videoEl.parentNode) {
                videoEl.parentNode.insertBefore(still, frame.nextSibling);
            }
            videoEl.parentNode.classList.add('jzsa-video-shows-still');
        }
        function hideStill() {
            if (videoEl.parentNode) {
                videoEl.parentNode.classList.remove('jzsa-video-shows-still');
            }
        }

        MEDIA_STATE.concat(MEDIA_SETTINGS).forEach(function(name) {
            var own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name) ||
                Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, name);
            Object.defineProperty(videoEl, name, {
                configurable: true,
                get: function() {
                    if (real) {
                        return real[name];
                    }
                    return name === 'currentTime' && startAt ? startAt : own.get.call(videoEl);
                },
                set: own.set && function(value) {
                    if (real) {
                        real[name] = value;
                    } else if (name === 'currentTime' && value !== startAt) {
                        startAt = value; // Rewound (Plyr.stop) or moved while it has no frame.
                        videoEl.dispatchEvent(new Event('seeked'));
                    }
                    if (!real || MEDIA_SETTINGS.indexOf(name) >= 0) {
                        own.set.call(videoEl, value); // A setting also counts for the next real video.
                    }
                }
            });
        });
        Object.defineProperty(videoEl, 'preload', {
            configurable: true,
            get: function() { return preload; },
            set: function(value) { preload = value; }
        });
        Object.defineProperty(videoEl, 'src', {
            configurable: true,
            get: function() { return videoEl.getAttribute('src') || ''; },
            set: function(value) { videoEl.setAttribute('src', value); }
        });
        videoEl.setAttribute = function(name, value) {
            Element.prototype.setAttribute.call(videoEl, name, value);
            if (name === 'src' && real) {
                real.src = value;
            }
        };
        videoEl.play = function() {
            if (!videoEl.isConnected) {
                return Promise.reject(new DOMException('The video is not in the page.', 'AbortError'));
            }
            var video = openRealVideo();
            copyVideoFit(videoEl, video);
            keepWatchedFrame(videoEl);
            return Promise.resolve(video.play()); // Plyr only knows promises of the page itself.
        };
        videoEl.pause = function() {
            if (real) {
                real.pause();
            }
        };
        videoEl.load = function() {
            if (!videoEl.isConnected || (!real && !isGoogleRendition(videoEl.getAttribute('src')))) {
                return; // Plyr loads an empty source when it is destroyed.
            }
            var video = openRealVideo();
            video.preload = preload;
            video.load();
        };
        videoEl._jzsaCloseFrame = function() {
            videoEl.pause();
            real = null;
            if (frame) {
                frame.remove(); // Ends every download in it.
                frame = null;
            }
            var index = watchedFrames.indexOf(videoEl);
            if (index >= 0) {
                watchedFrames.splice(index, 1);
            }
            if (framesOnScreen && videoEl.parentNode) {
                framesOnScreen.unobserve(videoEl.parentNode);
            }
        };
        // The page keeps too many frames: close this one, but keep the player. A video paused
        // part way stays paused there; the next play() opens a new frame and goes on from there.
        videoEl._jzsaReleaseFrame = function() {
            var position = real && !real.ended && real.currentTime > 0.05 ? real.currentTime : 0;
            // Paused just now or still playing: the frame's own pause would come too late.
            var hadVideo = !!real && !real.ended;
            if (hadVideo) {
                real.pause();
            }
            showStill(); // Its picture stays where it stopped.
            videoEl._jzsaCloseFrame();
            startAt = position;
            if (hadVideo) {
                videoEl.dispatchEvent(new Event('pause'));
            }
            videoEl.dispatchEvent(new Event('emptied'));
        };
    }

    /** Give a video the fit (cover, contain) and corners of the video element in the page. */
    function copyVideoFit(from, to) {
        var style = window.getComputedStyle(from);
        to.style.objectFit = style.objectFit;
        to.style.objectPosition = style.objectPosition;
        to.style.borderRadius = style.borderRadius;
    }

    /** Set the first rendition of the album's video-quality on a video that has not loaded yet. */
    function applyVideoQuality(videoEl) {
        var holder = videoEl.closest ? videoEl.closest('[data-video-quality]') : null;
        var quality = holder ? holder.getAttribute('data-video-quality') : 'auto';
        if (!GOOGLE_VIDEO_ORDER[quality]) {
            quality = 'auto';
        }
        videoEl._jzsaVideoQuality = quality;
        var src = videoEl.getAttribute('src') || '';
        var wanted = videoPlaybackUrl(src, quality);
        if (wanted !== src && videoEl.readyState === 0 && videoEl.networkState !== 2) {
            if (durationCache[src] && !durationCache[wanted]) {
                durationCache[wanted] = durationCache[src];
            }
            videoEl.setAttribute('src', wanted);
        }
    }

    // ADAPTIVE QUALITY (video-quality="auto", Google renditions only)
    //
    // video-quality.js decides, the player acts: the rendition of a start is picked here from
    // what the display needs and what the page has learned of the network; while it plays,
    // the session's own tick feeds the video's monitor, and a drop it asks for goes through
    // switchSource like any other source change. iCloud and originals are never judged, so
    // they teach the page nothing.
    var videoNetwork = null;
    function pageVideoNetwork() {
        if (!videoNetwork) {
            videoNetwork = window.JZSAVideoQuality.createNetworkPreference({ saveData: shouldSaveData() });
        }
        return videoNetwork;
    }

    function nowSeconds() {
        return (window.performance && performance.now ? performance.now() : Date.now()) / 1000;
    }

    function adapts(videoEl, src) {
        var parsed = parseGoogleVideoUrl(src);
        return videoEl._jzsaVideoQuality === 'auto' && !!window.JZSAVideoQuality && !!parsed && parsed.rendition !== 'dv';
    }

    /** Renditions this video may have: from its size, without the ones that did not load. */
    function videoRenditions(videoEl) {
        var width = parseInt(videoEl.getAttribute('data-jzsa-video-width'), 10) || videoEl.videoWidth;
        var height = parseInt(videoEl.getAttribute('data-jzsa-video-height'), 10) || videoEl.videoHeight;
        var missing = videoEl._jzsaMissingRenditions || [];
        return window.JZSAVideoQuality.availableRenditions(width, height).filter(function(id) {
            return missing.indexOf(id) === -1;
        });
    }

    /** Device pixels of the short side the video takes on screen, as the box shows it now. */
    function videoDisplayNeed(videoEl) {
        var width = parseInt(videoEl.getAttribute('data-jzsa-video-width'), 10) || videoEl.videoWidth;
        var height = parseInt(videoEl.getAttribute('data-jzsa-video-height'), 10) || videoEl.videoHeight;
        var style = window.getComputedStyle ? window.getComputedStyle(videoEl) : null;
        return window.JZSAVideoQuality.displayNeed({
            boxW: videoEl.clientWidth,
            boxH: videoEl.clientHeight,
            dpr: window.devicePixelRatio || 1,
            videoW: width,
            videoH: height,
            fit: style ? style.objectFit : 'contain'
        });
    }

    /**
     * The URL an "auto" Google video should start with now, else ''. commit false (a load
     * ahead) asks without moving what the page has learned.
     */
    function adaptiveUrl(videoEl, src, commit) {
        if (!adapts(videoEl, src)) {
            return '';
        }
        var rung = window.JZSAVideoQuality.pickRendition({
            available: videoRenditions(videoEl),
            need: videoDisplayNeed(videoEl),
            network: pageVideoNetwork(),
            now: nowSeconds(),
            quality: 'auto',
            commit: commit
        });
        return rung ? parseGoogleVideoUrl(src).base + '=' + rung : '';
    }

    /** The page has learned that only 360p goes: nothing loads ahead then. */
    function slowVideoNetwork() {
        return !!window.JZSAVideoQuality && pageVideoNetwork().peek(nowSeconds()) === 'm18';
    }

    /**
     * A start loaded ahead is kept unless the page now wants less: a higher rendition is no
     * reason to throw away what is there and start the wait over.
     */
    function keepLoadedAhead(videoEl, src, picked) {
        var Q = window.JZSAVideoQuality;
        var from = parseGoogleVideoUrl(src);
        var to = parseGoogleVideoUrl(picked);
        if (!videoEl._jzsaPrefetched || videoEl.readyState === 0 || !from || !to) {
            return false;
        }
        var rungs = Q.RUNGS.map(function(r) { return r.id; });
        return rungs.indexOf(to.rendition) <= rungs.indexOf(from.rendition);
    }

    /** Rendition to try at the start after src did not load: the adaptive order, else video-quality's. */
    function nextStartUrl(videoEl, src) {
        if (!adapts(videoEl, src)) {
            return nextVideoPlaybackUrl(src, videoEl._jzsaVideoQuality);
        }
        var parsed = parseGoogleVideoUrl(src);
        var missing = videoEl._jzsaMissingRenditions = videoEl._jzsaMissingRenditions || [];
        if (missing.indexOf(parsed.rendition) === -1) {
            missing.push(parsed.rendition);
        }
        var next = window.JZSAVideoQuality.nextRendition(parsed.rendition, missing);
        return next ? parsed.base + '=' + next : '';
    }

    /** The visitor asked for less data, or the connection is very slow. */
    function shouldSaveData() {
        var connection = navigator.connection;
        return !!connection && (!!connection.saveData || /2g$/.test(connection.effectiveType || ''));
    }

    // The one video on the page that loads ahead (prefetchNextVideo), until it plays.
    var prefetchedVideo = null;

    /** Close the frame of the video loaded ahead, if any: its download ends with it. */
    function cancelVideoPrefetch() {
        var video = prefetchedVideo;
        prefetchedVideo = null;
        if (video && video._jzsaCloseFrame) {
            video._jzsaCloseFrame();
        }
    }

    /**
     * Load the start of the next video in the same slider once the playing one has loaded
     * in full, so it starts at once when the visitor moves on and never takes the line from
     * the one that plays. One video on the page at a time, each at most once (a failed or
     * cancelled one is not tried again), only Google renditions (the original would load in
     * full) and only while the page keeps fewer frames than it may.
     */
    function prefetchNextVideo(videoEl) {
        var real = videoEl._jzsaRealVideo ? videoEl._jzsaRealVideo() : null;
        if (shouldSaveData() || prefetchedVideo || watchedFrames[0] !== videoEl || slowVideoNetwork() ||
            watchedFrames.length >= WATCHED_FRAMES_MAX || !real || real.paused || !isLoadedInFull(real) ||
            Array.prototype.some.call(real.ownerDocument.querySelectorAll('video'), isStillLoading)) {
            return;
        }
        var slide = videoEl.closest ? videoEl.closest('.swiper-slide') : null;
        var next = slide ? slide.nextElementSibling : null;
        for (var i = 0; next && i < 3; i++, next = next.nextElementSibling) {
            var video = next.querySelector ? next.querySelector('video.jzsa-video-player') : null;
            if (!video) {
                continue;
            }
            // Its player first: it picks the rendition and gives the video its frame.
            if (parseGoogleVideoUrl(video.getAttribute('src') || '')) {
                ensureVideoPlayer(video);
            }
            var parsed = parseGoogleVideoUrl(video.getAttribute('src') || '');
            if (parsed && parsed.rendition !== 'dv' && video._jzsaRealVideo &&
                !video._jzsaPrefetched && video.readyState === 0 && video.networkState !== 2) {
                // The rendition it would start with now, asked without changing what the page learned.
                var src = video.getAttribute('src') || '';
                var picked = adaptiveUrl(video, src, false);
                if (picked && picked !== src) {
                    if (durationCache[src] && !durationCache[picked]) {
                        durationCache[picked] = durationCache[src];
                    }
                    video.setAttribute('src', picked);
                }
                video._jzsaPrefetched = true;
                prefetchedVideo = video;
                video.preload = 'metadata';
                video.load();
            }
            return;
        }
    }

    // "Low connectivity" shows once a page, the first time a video waits that long.
    var slowVideoNoteShown = false;

    /** Seconds of media loaded ahead of the current position. */
    function bufferedAhead(video) {
        var time = video.currentTime;
        var ranges = video.buffered;
        for (var i = 0; ranges && i < ranges.length; i++) {
            if (ranges.start(i) <= time + 0.1 && ranges.end(i) >= time) {
                return ranges.end(i) - time;
            }
        }
        return 0;
    }

    /** Original file of a played Google rendition (for downloads). */
    function originalVideoUrl(url) {
        var parsed = parseGoogleVideoUrl(url);
        return parsed ? parsed.base + '=dv' : url;
    }

    /**
     * Build the inner HTML for a video item (wrapper + video element).
     * Shared across player, carousel, and gallery modes.
     *
     * @param {Object} opts
     * @param {string} opts.src        Video source URL.
     * @param {number} [opts.mediaIndex] Stable index in the full album array.
     * @param {string} [opts.extraClass] Additional classes on the <video> element.
     * @param {string} [opts.style]      Inline style attribute value for the <video>.
     * @return {string} HTML string.
     */
    function buildVideoHtml(opts) {
        var src = videoPlaybackUrl(opts.src || '');
        // A length sent with the album (iCloud, Google) shows at once, without probing the video.
        var knownSeconds = parseFloat(opts.duration);
        if (src && knownSeconds > 0 && !durationCache[src]) {
            durationCache[src] = formatDurationText(knownSeconds);
        }
        var poster = opts.poster || '';
        var extraClass = opts.extraClass ? ' ' + opts.extraClass : '';
        var styleAttr = opts.style ? ' style="' + opts.style + '"' : '';
        // lazyPoster: set as the poster only when the slide is about to show (setNearbyVideoPosters).
        var posterAttr = opts.lazyPoster
            ? ' data-jzsa-poster="' + opts.lazyPoster + '"'
            : (poster ? ' poster="' + poster + '"' : '');
        var mediaIndexAttr = (typeof opts.mediaIndex === 'number' && opts.mediaIndex >= 0)
            ? ' data-jzsa-media-index="' + opts.mediaIndex + '"'
            : '';
        // The video's own size, from the album: quality is chosen before anything loads.
        var videoWidth = parseInt(opts.width, 10);
        var videoHeight = parseInt(opts.height, 10);
        var sizeAttr = videoWidth > 0 && videoHeight > 0
            ? ' data-jzsa-video-width="' + videoWidth + '" data-jzsa-video-height="' + videoHeight + '"'
            : '';
        return '<div class="jzsa-video-wrapper">' +
            '<video' +
            ' src="' + src + '"' +
            posterAttr +
            ' playsinline preload="none" disablepictureinpicture referrerpolicy="no-referrer"' +
            ' class="jzsa-video-player' + extraClass + '"' +
            mediaIndexAttr +
            sizeAttr +
            styleAttr +
            '></video>' +
            '</div>';
    }

    /**
     * Give the videos of a slide their posters (buildVideoHtml lazyPoster), from
     * Apple directly when the URL is known.
     *
     * @param {Element} slide Slide element.
     */
    function setVideoPosters(slide) {
        var videos = slide.querySelectorAll('video[data-jzsa-poster]');
        for (var i = 0; i < videos.length; i++) {
            var video = videos[i];
            var poster = directMediaUrl(video.getAttribute('data-jzsa-poster'));
            video.removeAttribute('data-jzsa-poster');
            if (video._jzsaPlyr) {
                video._jzsaPlyr.poster = poster;
            } else {
                video.setAttribute('poster', poster);
            }
        }
    }

    /**
     * Fresh media URLs of an album (Google's and Apple's video URLs expire), one request
     * per album at a time. Each video that has not loaded anything yet gets its fresh URL,
     * in its own rendition. One that has loaded keeps its source, and its data, until it
     * needs a new one itself. Resolves with the fresh URL of triggerVideoEl (in the
     * rendition it plays), or '' when the album has none for it.
     */
    var _refreshPromises = {};

    function refreshAlbumUrls($albumContainer, triggerVideoEl) {
        // The container itself, else a parent or sibling (a gallery's slideshow is a sibling).
        function albumAttr(name) {
            var $holder = $albumContainer.closest('[' + name + ']');
            if (!$holder.length) {
                $holder = $albumContainer.siblings('[' + name + ']');
            }
            return $holder.attr(name) || '';
        }
        var albumUrl = albumAttr('data-album-url');
        if (!albumUrl || typeof jzsaAjax === 'undefined') {
            return $.Deferred().reject().promise();
        }
        var request = _refreshPromises[albumUrl];
        if (!request) {
            request = _refreshPromises[albumUrl] = $.ajax({
                url: jzsaAjax.ajaxUrl,
                type: 'POST',
                // A recovery waits for it: a server that does not answer in 10 s counts as a failure.
                timeout: 10000,
                data: {
                    action: 'jzsa_refresh_urls',
                    nonce: jzsaAjax.refreshNonce,
                    album_url: albumUrl,
                    album_access_token: albumAttr('data-album-access-token'),
                    // Asked only once loading again has failed: the cached URLs are the old ones.
                    force_refresh: 1
                }
            }).then(function(response) {
                if (!response.success || !response.data || !response.data.photos) {
                    return $.Deferred().reject().promise();
                }
                return applyBrowserPlayableVideos(response.data.photos);
            }).always(function() {
                delete _refreshPromises[albumUrl];
            });
        }
        return request.then(function(freshPhotos) {
            return applyFreshMediaToContainer($albumContainer, freshPhotos, triggerVideoEl);
        });
    }

    function applyFreshMediaToContainer($albumContainer, freshPhotos, triggerVideoEl) {
        freshPhotos = alignFreshPhotosToShuffledOrder($albumContainer, freshPhotos);
        var freshVideos = freshPhotos.filter(function(p) { return p.type === 'video'; });
        var fallbackVideoCursor = 0;
        var triggerSrc = '';
        $albumContainer.attr('data-all-photos', JSON.stringify(freshPhotos));
        $albumContainer.find('video.jzsa-video-player').each(function() {
            var mediaIndex = parseInt(this.getAttribute('data-jzsa-media-index') || '', 10);
            var entry = !isNaN(mediaIndex) && freshPhotos[mediaIndex] && freshPhotos[mediaIndex].type === 'video' ?
                freshPhotos[mediaIndex] : freshVideos[fallbackVideoCursor++];
            if (!entry || !entry.video) {
                return;
            }
            var freshSrc = sameRenditionUrl(entry.video, this.getAttribute('src') || '', this._jzsaVideoQuality);
            if (this === triggerVideoEl) {
                triggerSrc = freshSrc;
                return;
            }
            if (entry.preview) {
                this.setAttribute('poster', entry.preview);
            }
            if (this.readyState === 0 && this.networkState !== 2) {
                this.setAttribute('src', freshSrc);
            }
        });
        return triggerSrc;
    }

    function getPhotoGlobalIndex(photo, fallbackIndex) {
        if (photo && photo.globalIndex !== undefined && photo.globalIndex !== null) {
            var parsed = parseInt(photo.globalIndex, 10);
            if (!isNaN(parsed) && parsed >= 0) {
                return parsed;
            }
        }
        return (typeof fallbackIndex === 'number' && fallbackIndex >= 0) ? fallbackIndex : 0;
    }

    function isShuffledContainer($container) {
        return $container.attr('data-order') === 'shuffle';
    }

    // Fisher-Yates shuffle into a new array.
    function shufflePhotos(photos) {
        var shuffled = photos.slice();
        for (var i = shuffled.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var swap = shuffled[i];
            shuffled[i] = shuffled[j];
            shuffled[j] = swap;
        }
        return shuffled;
    }

    // order="shuffle": give every page load its own order before anything reads
    // the photos. Progressive sliders cannot shuffle in the browser because they
    // fetch chunks by position, so they get one random seed per visit instead,
    // which the server uses to shuffle the same way for every chunk.
    function applyShuffleOrder($container) {
        if (!isShuffledContainer($container) || $container.attr('data-shuffle-applied') === 'true') {
            return;
        }
        $container.attr('data-shuffle-applied', 'true');

        if ($container.attr('data-progressive-loading') === 'true') {
            $container.attr('data-shuffle-seed', String(1 + Math.floor(Math.random() * 2147483646)));
            return;
        }

        var photos = getContainerPhotos($container);
        if (photos.length > 1) {
            setContainerPhotos($container, shufflePhotos(photos));
        }
    }

    // Refreshed media arrives in album order; put it back into this visit's order.
    function alignFreshPhotosToShuffledOrder($container, freshPhotos) {
        if (!isShuffledContainer($container)) {
            return freshPhotos;
        }
        var freshById = {};
        freshPhotos.forEach(function(photo) {
            if (photo && photo.id) {
                freshById[photo.id] = photo;
            }
        });
        return getContainerPhotos($container).map(function(photo) {
            return (photo && photo.id && freshById[photo.id]) ? freshById[photo.id] : photo;
        });
    }

    var _canPlayVideoType = {};

    // Whether this browser says it can play a video MIME type, as iCloud web asks it.
    function browserCanPlayVideoType(type) {
        if (!type) {
            return false;
        }
        if (Object.prototype.hasOwnProperty.call(_canPlayVideoType, type)) {
            return _canPlayVideoType[type];
        }
        var answer = '';
        try {
            var probe = document.createElement('video');
            answer = probe.canPlayType ? probe.canPlayType(type) : '';
        } catch (e) {
            answer = '';
        }
        _canPlayVideoType[type] = answer === 'maybe' || answer === 'probably';
        return _canPlayVideoType[type];
    }

    // Movies most browsers cannot play (AVI from older cameras, ...) arrive as stills
    // with alt_video. Where this browser can play them (Safari, for example), they
    // become videos, the same way iCloud web decides.
    function applyBrowserPlayableVideos(photos) {
        if (!Array.isArray(photos)) {
            return photos;
        }
        return photos.map(function(photo) {
            if (!photo || photo.type === 'video' || !photo.alt_video || !browserCanPlayVideoType(photo.alt_video_type)) {
                return photo;
            }
            var upgraded = $.extend({}, photo, { type: 'video', video: photo.alt_video });
            delete upgraded.alt_video;
            delete upgraded.alt_video_type;
            return upgraded;
        });
    }

    function upgradeContainerVideos($container) {
        var photosJson = $container.attr('data-all-photos');
        if (!photosJson || photosJson.indexOf('alt_video') === -1) {
            return;
        }
        try {
            var photos = JSON.parse(photosJson);
            if (Array.isArray(photos)) {
                $container.attr('data-all-photos', JSON.stringify(applyBrowserPlayableVideos(photos)));
            }
        } catch (e) {
            // Leave the album as rendered.
        }
    }

    function getContainerPhotos($container) {
        var photosJson = $container.attr('data-all-photos');
        if (!photosJson) {
            return [];
        }
        try {
            var photos = JSON.parse(photosJson);
            return Array.isArray(photos) ? photos : [];
        } catch (e) {
            return [];
        }
    }

    function setContainerPhotos($container, photos) {
        $container.attr('data-all-photos', JSON.stringify(Array.isArray(photos) ? photos : []));
    }

    function getContainerTotalCount($container) {
        var totalCount = parseInt($container.attr('data-total-count'), 10);
        if (!isNaN(totalCount) && totalCount >= 0) {
            return totalCount;
        }
        return getContainerPhotos($container).length;
    }

    function clampMosaicVisibleCount(rawCount, thumbCount) {
        var count = parseInt(rawCount, 10);
        if (isNaN(count) || count < 1) {
            count = 1;
        }

        var total = parseInt(thumbCount, 10);
        if (isNaN(total) || total < 1) {
            return count;
        }

        return Math.min(count, total);
    }

    function findPhotoLocalIndex(photos, globalIndex) {
        for (var i = 0; i < photos.length; i++) {
            if (getPhotoGlobalIndex(photos[i], i) === globalIndex) {
                return i;
            }
        }
        return -1;
    }

    function getContainerPhotoByGlobalIndex($container, globalIndex) {
        var photos = getContainerPhotos($container);
        if (!photos.length || globalIndex < 0) {
            return {};
        }

        if (photos[globalIndex] && getPhotoGlobalIndex(photos[globalIndex], globalIndex) === globalIndex) {
            return photos[globalIndex];
        }

        var localIndex = findPhotoLocalIndex(photos, globalIndex);
        return localIndex >= 0 ? (photos[localIndex] || {}) : {};
    }

    function replaceContainerPhotoByGlobalIndex($container, globalIndex, updatedPhoto) {
        var photos = getContainerPhotos($container);
        var localIndex = findPhotoLocalIndex(photos, globalIndex);
        if (localIndex < 0) {
            return false;
        }
        photos[localIndex] = updatedPhoto;
        setContainerPhotos($container, photos);
        return true;
    }

    function getProgressiveSliderSettings($container) {
        return {
            enabled: $container.attr('data-progressive-loading') === 'true',
            initialChunkSize: Math.max(1, parseInt($container.attr('data-progressive-initial-chunk-size'), 10) || 24),
            chunkSize: Math.max(1, parseInt($container.attr('data-progressive-chunk-size'), 10) || 24),
            limit: Math.max(1, parseInt($container.attr('data-progressive-limit'), 10) || getContainerTotalCount($container) || 1),
            showVideos: $container.attr('data-progressive-show-videos') === 'true',
            sourceWidth: Math.max(1, parseInt($container.attr('data-progressive-source-width'), 10) || 800),
            sourceHeight: Math.max(1, parseInt($container.attr('data-progressive-source-height'), 10) || 600),
            fullscreenSourceWidth: Math.max(1, parseInt($container.attr('data-progressive-fullscreen-source-width'), 10) || 1920),
            fullscreenSourceHeight: Math.max(1, parseInt($container.attr('data-progressive-fullscreen-source-height'), 10) || 1440)
        };
    }

    function fetchAlbumChunk($container, offset, count) {
        if (typeof jzsaAjax === 'undefined' || !jzsaAjax.ajaxUrl || !jzsaAjax.chunkNonce) {
            return $.Deferred().reject('missing-ajax-config').promise();
        }

        var settings = getProgressiveSliderSettings($container);
        var albumUrl = $container.attr('data-album-url') || '';
        if (!albumUrl) {
            return $.Deferred().reject('missing-album-url').promise();
        }

        return $.ajax({
            url: jzsaAjax.ajaxUrl,
            type: 'POST',
            data: {
                action: 'jzsa_fetch_album_chunk',
                nonce: jzsaAjax.chunkNonce,
                album_url: albumUrl,
                album_access_token: $container.attr('data-album-access-token') || '',
                offset: Math.max(0, offset),
                count: Math.max(1, count),
                limit: settings.limit,
                show_videos: settings.showVideos ? 'true' : 'false',
                source_width: settings.sourceWidth,
                source_height: settings.sourceHeight,
                fullscreen_source_width: settings.fullscreenSourceWidth,
                fullscreen_source_height: settings.fullscreenSourceHeight,
                shuffle_seed: parseInt($container.attr('data-shuffle-seed'), 10) || 0,
                order: $container.attr('data-order') || ''
            }
        }).then(function(response) {
            if (!response || !response.success || !response.data || !Array.isArray(response.data.photos)) {
                return $.Deferred().reject('invalid-chunk-response').promise();
            }
            response.data.photos = applyBrowserPlayableVideos(response.data.photos);
            return response.data;
        });
    }

    function computeInitialGlobalPhotoIndex($container, totalCount) {
        var startAtRaw = (($container.attr('data-start-at') || '1') + '').toLowerCase();
        if (totalCount <= 0) {
            return 0;
        }
        if (startAtRaw === 'random') {
            return Math.floor(Math.random() * totalCount);
        }
        var requested = parseInt(startAtRaw, 10);
        if (isNaN(requested) || requested < 1 || requested > totalCount) {
            requested = 1;
        }
        return requested - 1;
    }

    function bootstrapProgressiveSlider($container, mode) {
        var existingPromise = $container.data('jzsaProgressiveBootstrap');
        if (existingPromise) {
            return existingPromise;
        }

        var totalCount = getContainerTotalCount($container);
        var settings = getProgressiveSliderSettings($container);
        var initialGlobalIndex = computeInitialGlobalPhotoIndex($container, totalCount);
        var initialOffset = Math.max(
            0,
            Math.min(
                initialGlobalIndex - Math.floor(settings.initialChunkSize / 2),
                Math.max(0, totalCount - settings.initialChunkSize)
            )
        );

        $container.data('jzsaProgressiveInitialGlobalIndex', initialGlobalIndex);
        $container
            .removeClass('jzsa-loaded')
            .addClass('jzsa-loader-pending');
        activateLoaderState($container, 'Loading content...', 'This is taking longer than usual...');
        var progressiveLoaderShownAt = Date.now();

        var bootstrapPromise = fetchAlbumChunk($container, initialOffset, settings.initialChunkSize)
            .done(function(data) {
                setContainerPhotos($container, data.photos);
                if (data.total_count !== undefined && data.total_count !== null) {
                    $container.attr('data-total-count', data.total_count);
                }
                var minVisibleRemaining = progressiveLoaderShownAt > 0
                    ? Math.max(0, LOADER_MIN_VISIBLE_MS - (Date.now() - progressiveLoaderShownAt))
                    : 0;
                window.setTimeout(function() {
                    $container.removeData('jzsaProgressiveBootstrap');
                    $container.removeAttr('data-jzsa-initialized');
                    initializeSwiper($container[0], mode);
                }, minVisibleRemaining);
            })
            .fail(function() {
                resetLoaderState($container);
                $container
                    .removeClass('jzsa-loader-pending')
                    .addClass('jzsa-loaded');
                $container.removeData('jzsaProgressiveBootstrap');
            });

        $container.data('jzsaProgressiveBootstrap', bootstrapPromise);
        return bootstrapPromise;
    }

    function setupProgressiveSliderChunkLoading(swiper, $container, progressiveParams) {
        if (!progressiveParams || !progressiveParams.enabled || !swiper) {
            return;
        }

        var chunkSize = Math.max(1, progressiveParams.chunkSize || 24);
        var totalCount = Math.max(0, progressiveParams.totalCount || getContainerTotalCount($container));
        var zoneFormats = progressiveParams.zoneFormats || null;
        var prefetchMargin = Math.max(4, Math.floor(chunkSize / 3));
        var loadingBefore = false;
        var loadingAfter = false;

        function getLoadedPhotos() {
            return getContainerPhotos($container);
        }

        function syncLoadedPhotos(photos) {
            setContainerPhotos($container, photos);
        }

        function maybeEnableRewind(photos) {
            if (!photos.length) {
                return;
            }
            var firstIndex = getPhotoGlobalIndex(photos[0], 0);
            var lastIndex = getPhotoGlobalIndex(photos[photos.length - 1], photos.length - 1);
            if (firstIndex === 0 && lastIndex >= totalCount - 1 && !swiper.params.rewind) {
                swiper.params.rewind = true;
                swiper.update();
            }
        }

        function mergeChunk(direction, chunkPhotos) {
            if (!chunkPhotos || !chunkPhotos.length) {
                maybeEnableRewind(getLoadedPhotos());
                return;
            }

            var loadedPhotos = getLoadedPhotos();
            var existing = {};
            for (var i = 0; i < loadedPhotos.length; i++) {
                existing[getPhotoGlobalIndex(loadedPhotos[i], i)] = true;
            }

            var mergedPhotos = [];
            for (var j = 0; j < chunkPhotos.length; j++) {
                var globalIndex = getPhotoGlobalIndex(chunkPhotos[j], j);
                if (!existing[globalIndex]) {
                    mergedPhotos.push(chunkPhotos[j]);
                    existing[globalIndex] = true;
                }
            }

            if (!mergedPhotos.length) {
                maybeEnableRewind(loadedPhotos);
                return;
            }

            var slideMarkupList = mergedPhotos.map(function(photo) {
                return buildSlidesHtml([photo], {
                    mode: 'slider',
                    lazyHints: true,
                    eagerIndex: -1
                });
            });

            if (direction === 'before') {
                syncLoadedPhotos(mergedPhotos.concat(loadedPhotos));
                // Swiper's prependSlide prepends each array element individually via
                // DOM prepend(), which reverses the order. Reversing the list first
                // cancels the reversal so the lowest globalIndex lands at position 0.
                // Swiper also calls slideTo(activeIndex + count) and update() internally,
                // so no explicit compensation is needed here.
                swiper.prependSlide(slideMarkupList.slice().reverse());
            } else {
                syncLoadedPhotos(loadedPhotos.concat(mergedPhotos));
                swiper.appendSlide(slideMarkupList);
                swiper.update();
            }

            // Swiper's appendSlide/prependSlide both call update() internally,
            // which calls slideTo(activeIndex, 0) and emits 'beforeTransitionStart'.
            // The autoplay module handles this by pausing and waiting for a CSS
            // transitionend that never fires (speed is 0). Resume it immediately.
            if (swiper.autoplay && swiper.autoplay.running && swiper.autoplay.paused) {
                swiper.autoplay.resume();
            }

            scheduleDurationPrefetch($container);
            if (zoneFormats) {
                scheduleExifPrefetch($container, zoneFormats);
            }
            maybeEnableRewind(getLoadedPhotos());

            // If we've reached one end, keep loading the other side until the
            // whole album is ready and rewind can turn on. setTimeout waits
            // for the current load to finish before starting the next one.
            if (!swiper.params.rewind) {
                var allLoaded = getLoadedPhotos();
                var fIdx = allLoaded.length ? getPhotoGlobalIndex(allLoaded[0], 0) : -1;
                var lIdx = allLoaded.length ? getPhotoGlobalIndex(allLoaded[allLoaded.length - 1], allLoaded.length - 1) : -1;
                if (fIdx === 0 && lIdx < totalCount - 1) {
                    window.setTimeout(ensureChunkAfter, 0);
                }
                if (lIdx >= totalCount - 1 && fIdx > 0) {
                    window.setTimeout(ensureChunkBefore, 0);
                }
            }
        }

        function ensureChunkBefore() {
            if (loadingBefore) {
                return;
            }
            var loadedPhotos = getLoadedPhotos();
            if (!loadedPhotos.length) {
                return;
            }
            var firstIndex = getPhotoGlobalIndex(loadedPhotos[0], 0);
            if (firstIndex <= 0) {
                maybeEnableRewind(loadedPhotos);
                return;
            }
            loadingBefore = true;
            var beforeOffset = Math.max(0, firstIndex - chunkSize);
            var beforeCount = firstIndex - beforeOffset;
            fetchAlbumChunk($container, beforeOffset, beforeCount)
                .done(function(data) {
                    mergeChunk('before', data.photos || []);
                })
                .always(function() {
                    loadingBefore = false;
                });
        }

        function ensureChunkAfter() {
            if (loadingAfter) {
                return;
            }
            var loadedPhotos = getLoadedPhotos();
            if (!loadedPhotos.length) {
                return;
            }
            var lastIndex = getPhotoGlobalIndex(loadedPhotos[loadedPhotos.length - 1], loadedPhotos.length - 1);
            if (lastIndex >= totalCount - 1) {
                maybeEnableRewind(loadedPhotos);
                return;
            }
            loadingAfter = true;
            var afterOffset = lastIndex + 1;
            var afterCount = Math.min(chunkSize, totalCount - afterOffset);
            fetchAlbumChunk($container, afterOffset, afterCount)
                .done(function(data) {
                    mergeChunk('after', data.photos || []);
                })
                .always(function() {
                    loadingAfter = false;
                });
        }

        function ensureBuffer() {
            var loadedPhotos = getLoadedPhotos();
            if (!loadedPhotos.length) {
                return;
            }

            var activeGlobalIndex = getSwiperPhotoIndex(swiper);
            var firstIndex = getPhotoGlobalIndex(loadedPhotos[0], 0);
            var lastIndex = getPhotoGlobalIndex(loadedPhotos[loadedPhotos.length - 1], loadedPhotos.length - 1);

            if (activeGlobalIndex - firstIndex <= prefetchMargin) {
                ensureChunkBefore();
            }
            if (lastIndex - activeGlobalIndex <= prefetchMargin) {
                ensureChunkAfter();
            }
        }

        maybeEnableRewind(getLoadedPhotos());
        // Eagerly pre-fetch in both directions regardless of the current position.
        // Each function already knows when there is nothing to fetch (firstIndex === 0,
        // lastIndex >= totalCount - 1) and returns early in those cases. This covers
        // the scenario where the initial chunk is centred in the album and the user
        // navigates backwards before the margin-based ensureBuffer would have fired.
        ensureChunkBefore();
        ensureChunkAfter();
        swiper.on('slideChange', ensureBuffer);
        swiper.on('slideChangeTransitionEnd', ensureBuffer);
        swiper.on('reachBeginning', ensureBuffer);
        swiper.on('reachEnd', ensureBuffer);
    }

    // A video gets its player (Plyr and everything around it) only when it is to play:
    // Plyr builds about 240 elements and 150 listeners per video, which every page with a
    // large album paid for on load. Until then the video shows a play button of its own.
    // It copies Plyr's markup around the video, so the same styles apply to it and
    // nothing moves when Plyr takes over. A player stays until destroyVideoPlayer.
    var PLAY_BUTTON_HTML = '<button type="button" class="plyr__control plyr__control--overlaid" data-plyr="play" aria-pressed="false" aria-label="Play">' +
        '<svg aria-hidden="true" focusable="false" viewBox="0 0 18 18"><path d="M15.562 8.1L3.87.225c-.818-.562-1.87 0-1.87.9v15.75c0 .9 1.052 1.462 1.87.9L15.563 9.9c.584-.45.584-1.35 0-1.8z"/></svg>' +
        '<span class="plyr__sr-only">Play</span></button>';

    /**
     * Give every video in the container without a player its play button.
     *
     * @param {jQuery} $container Parent element to search within.
     */
    function prepareVideoPlayers($container) {
        if (typeof Plyr === 'undefined') {
            return;
        }
        $container.find('video.jzsa-video-player').each(function() {
            if (this._jzsaPlyr || this.closest('.jzsa-plyr-pending')) {
                return;
            }
            var shell = document.createElement('div');
            shell.className = 'plyr plyr--full-ui plyr--video plyr--html5 plyr--paused plyr--stopped jzsa-plyr-pending';
            shell.innerHTML = '<div class="plyr__video-wrapper"></div>' + PLAY_BUTTON_HTML;
            this.parentNode.insertBefore(shell, this);
            shell.firstChild.appendChild(this);
            $(this).closest('.jzsa-video-wrapper').addClass('jzsa-show-duration');
            // Code that plays or loads the video itself (another script on the page) gets
            // the player first, or the video would load in the page, without its frame.
            var videoEl = this;
            videoEl.play = function() {
                ensureVideoPlayer(videoEl);
                return videoEl.play();
            };
            videoEl.load = function() {
                ensureVideoPlayer(videoEl);
                return videoEl.load();
            };
        });
    }

    /**
     * The one way a video gets its player, before anything plays or loads it. Does
     * nothing for a video that already has one.
     *
     * @param {Element} videoEl Page video element.
     */
    function ensureVideoPlayer(videoEl) {
        if (!videoEl || videoEl._jzsaPlyr || typeof Plyr === 'undefined') {
            return;
        }
        delete videoEl.play;
        delete videoEl.load;
        var shell = videoEl.closest('.jzsa-plyr-pending');
        if (shell) {
            shell.parentNode.insertBefore(videoEl, shell);
            shell.parentNode.removeChild(shell);
        }
        createVideoPlayers($(videoEl));
    }

    // A click on the play button (also Enter or Space on it, and a click from code) makes
    // the player and passes the click on to its own button, still within the visitor's
    // click: browsers allow a video with sound to start only from there.
    document.addEventListener('click', function(e) {
        var button = e.target && e.target.closest ? e.target.closest('.jzsa-plyr-pending > .plyr__control--overlaid') : null;
        if (!button) {
            return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        var videoEl = button.parentNode.querySelector('video.jzsa-video-player');
        var focused = document.activeElement === button;
        ensureVideoPlayer(videoEl);
        var play = videoEl && videoEl._jzsaPlyr ? $(videoEl).closest('.jzsa-video-wrapper').find('.plyr__control--overlaid')[0] : null;
        if (play) {
            if (focused) {
                play.focus();
            }
            play.click();
        }
    }, true);

    /**
     * Make the player of each given video that has none: its rendition, its frame and Plyr.
     *
     * @param {jQuery} $videos Page video elements.
     */
    function createVideoPlayers($videos) {
        $videos.each(function() {
            if (this._jzsaPlyr) {
                return;
            }
            var $album = $(this).closest('.jzsa-album, .jzsa-gallery');
            var autohide = $album.length ? $album.attr('data-video-controls-autohide') === 'true' : false;
            var wrapper = $(this).closest('.jzsa-video-wrapper')[0];
            applyVideoQuality(this);
            playInOwnFrame(this);
            this._jzsaPlyr = new Plyr(this, {
                iconUrl: (typeof jzsaAjax !== 'undefined' && jzsaAjax.plyrSvgUrl) || '',
                controls: ['play-large', 'play', 'restart', 'progress', 'current-time', 'duration', 'mute', 'volume'],
                clickToPlay: false,
                hideControls: autohide,
                resetOnEnd: true,
                invertTime: false,
                disableContextMenu: false,
                fullscreen: { enabled: false }
            });
            watchForRemoval(this);
            // Hide bottom control bar until playback starts
            var plyrContainer = $(this).closest('.jzsa-video-wrapper').find('.plyr__controls');
            if (plyrContainer.length) {
                plyrContainer.hide();
            }
            var $wrapper = $(wrapper);
            var $albumContainer = $wrapper.closest('.jzsa-album, .jzsa-gallery-album');
            var $playLarge = $wrapper.find('.plyr__control--overlaid');

            // Seeking needs range requests: Apple's video servers answer them,
            // Google's do not. iCloud videos get a working progress bar; on
            // Google Photos it only shows the position, with a tooltip why.
            var $sourceEl = $wrapper.closest('[data-album-url]');
            if (!$sourceEl.length) {
                $sourceEl = $albumContainer.siblings('[data-album-url]');
            }
            if (isICloudAlbumUrl($sourceEl.attr('data-album-url'))) {
                $wrapper.addClass('jzsa-video-seekable');
            } else {
                $wrapper.find('.plyr__progress__container').attr('title', jzsaI18n('videoNoSeekGooglePhotos'));
            }

            // When the video is playing, intercept clicks on the overlaid
            // button to pause instead of plyr's default (re-play).
            // Capture phase ensures this fires before plyr's own handler.
            $playLarge[0].addEventListener('click', function(e) {
                // While it starts, the button shows a pause sign in its ring: a click cancels.
                if ($playLarge.hasClass('jzsa-plyr-loading') && !$wrapper.hasClass('jzsa-video-paused')) {
                    e.stopImmediatePropagation();
                    e.preventDefault();
                    cancelStart();
                    return;
                }
                if (plyrRef && plyrRef.playing) {
                    e.stopImmediatePropagation();
                    e.preventDefault();
                    plyrRef.pause();
                }
            }, true);

            // PLAYBACK AND RECOVERY
            //
            // The browser itself waits out slow data and short gaps in the connection, so a
            // video only gets help when it fails: an error, or no data at all for too long.
            // A playback session runs from a play to a pause, a stop, the end or a failure
            // for good; ending it ends whatever it still had to do (the session object is the
            // only token). Before the first frame, a rendition that fails gives way to the
            // next web rendition. Once the video has played, it keeps its rendition: the same
            // source loads again at the same moment, at once, then with fresh album URLs, then
            // every RETRY_DELAY_MS or as soon as the browser is back online, up to MAX_RETRIES
            // times per session. Then it gives up: paused where it was, with the error on its
            // play button, which tries again. It all talks to the video element (or its frame),
            // never to Plyr, which only draws the controls.
            var START_LIMIT_MS = 30000; // No data at all since the start: give up.
            var STALL_LIMIT_MS = 10000; // No data while it waits part way: load it again.
            var RETRY_DELAY_MS = 3000;
            var MAX_RETRIES = 8;

            var VIDEO_STATE_IDLE = 'idle';
            var VIDEO_STATE_STARTING = 'starting';
            var VIDEO_STATE_PLAYING = 'playing';
            var VIDEO_STATE_FAILED = 'failed';

            var playbackState = VIDEO_STATE_IDLE;
            var session = null;
            // Play button starts in default triangle state - allow duration badge to show.
            $wrapper.addClass('jzsa-show-duration');
            var plyrRef = this._jzsaPlyr;
            var videoEl = this;
            var pauseVideo = videoEl.pause;

            function setPlaybackState(nextState) {
                playbackState = nextState;
                // The duration stays with the triangle before the start; from the click on
                // only the ring shows. Going on after a pause shows no duration.
                var partWay = videoEl.currentTime > 0.05 && !videoEl.ended;
                if (nextState === VIDEO_STATE_IDLE &&
                    !partWay && !$playLarge.hasClass('jzsa-plyr-error')) {
                    $wrapper.addClass('jzsa-show-duration');
                } else {
                    $wrapper.removeClass('jzsa-show-duration');
                }
            }

            function trace(eventName, extra) {
                traceVideoHeal(eventName, $.extend({
                    containerId: $albumContainer.attr('id') || '',
                    mediaIndex: videoEl.getAttribute('data-jzsa-media-index') || null,
                    state: playbackState,
                    retries: session ? session.retries : null,
                    currentTime: videoEl.currentTime,
                    src: shortMediaUrl(videoEl.getAttribute('src') || '')
                }, extra || {}));
            }

            function showLoadingUi(loading) {
                if (loading && !$playLarge.children('.jzsa-video-cancel-icon').length) {
                    $playLarge.append('<svg class="jzsa-video-cancel-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
                        '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>');
                }
                $playLarge.toggleClass('jzsa-plyr-loading', loading);
                $wrapper.toggleClass('jzsa-video-loading', loading);
                // From the click on the video owns the album, as while it plays.
                $albumContainer.toggleClass('jzsa-video-starting', loading);
            }

            function startSession() {
                endSession();
                // A rendition that failed is skipped only within its playback: a new one tries it again.
                videoEl._jzsaMissingRenditions = null;
                session = {
                    started: false,
                    recovering: false,
                    retries: 0,
                    refreshed: false,
                    position: videoEl.currentTime || 0,
                    deadline: null,
                    retry: null,
                    look: null,
                    quality: null // The adaptive quality's monitor ("auto" Google videos), from the first tick.
                };
                armDeadline();
                watchWait(session);
                return session;
            }

            // A video that has played (in this session, or before it was paused part way)
            // keeps its source: no other rendition, its own moment, the stall limit.
            function hasPlayed(s) {
                return s.started || s.position > 0.05;
            }

            function endSession() {
                if (session) {
                    if (session.quality) {
                        session.quality.finish(nowSeconds()); // What it learned counts for the next videos.
                    }
                    clearTimeout(session.deadline);
                    clearTimeout(session.retry);
                    clearInterval(session.look);
                    clearWaitLook();
                    window.removeEventListener('online', session.retryNow);
                    session = null;
                }
            }

            // No data for too long: a start gives up, a video part way loads again.
            // Data that keeps coming, however slowly, moves the limit on. A source that loads
            // from scratch (nothing known about it yet) gets the start limit, also part way:
            // an original without byte ranges must arrive whole before it can go on.
            function armDeadline() {
                var s = session;
                var fromScratch = !hasPlayed(s) || videoEl.readyState === 0;
                clearTimeout(s.deadline);
                s.deadline = setTimeout(function() {
                    if (session === s) {
                        s.deadline = null;
                        trace('no-data', { started: s.started });
                        if (hasPlayed(s)) {
                            recover('no-data');
                        } else {
                            failPlayback('start-timeout');
                        }
                    }
                }, fromScratch ? START_LIMIT_MS : STALL_LIMIT_MS);
            }
            videoEl.addEventListener('progress', function() {
                if (session && session.deadline) {
                    armDeadline();
                }
            });
            videoEl.addEventListener('loadstart', function() {
                var parsed = session && session.quality ? parseGoogleVideoUrl(videoEl.getAttribute('src') || '') : null;
                if (parsed) {
                    session.quality.loadStarted(parsed.rendition, nowSeconds());
                }
            });
            videoEl.addEventListener('waiting', function() {
                if (session && session.started && !videoEl.paused) {
                    armDeadline();
                }
                if (playbackState === VIDEO_STATE_PLAYING && !$playLarge.hasClass('jzsa-plyr-loading')) {
                    // Waiting for data while it plays (a start keeps its own look instead).
                    $wrapper.addClass('jzsa-video-buffering');
                }
            });

            function playNow(s) {
                var played = videoEl.play();
                if (played && typeof played.catch === 'function') {
                    played.catch(function(err) {
                        // Failures arrive as errors or as missing data; only a refusal to play
                        // without the visitor's click has to be told here.
                        if (session === s && err && err.name === 'NotAllowedError') {
                            failPlayback('not-allowed');
                        }
                    });
                }
            }

            // An error or no data: the next rendition at the start, else the same source again.
            function recover(reason) {
                var s = session;
                clearTimeout(s.deadline);
                s.deadline = null;
                var src = videoEl.getAttribute('src') || '';
                var next = !hasPlayed(s) && reason === 'error' ? nextStartUrl(videoEl, src) : '';
                if (next) {
                    trace('rendition-fallback', { from: shortMediaUrl(src), to: shortMediaUrl(next) });
                    switchSource(videoEl, next, 0);
                    armDeadline();
                    playNow(s);
                    return;
                }
                if (s.checkingOriginal) {
                    armDeadline();
                    return;
                }
                if (!hasPlayed(s) && reason === 'error' && !s.originalChecked && isGoogleRendition(src)) {
                    s.originalChecked = true;
                    s.checkingOriginal = true;
                    armDeadline(); // A check that never answers ends like any start without data.
                    isOriginalOnly(src).then(function(only) {
                        if (session !== s) {
                            return;
                        }
                        s.checkingOriginal = false;
                        if (!only) {
                            recover(reason);
                            return;
                        }
                        videoEl._jzsaOriginalOnly = true;
                        var original = originalVideoUrl(src);
                        trace('original-only', { to: shortMediaUrl(original) });
                        switchSource(videoEl, original, 0);
                        armDeadline();
                        playNow(s);
                    });
                    return;
                }
                if (s.retries >= MAX_RETRIES) {
                    failPlayback('retries-used', { trigger: reason });
                    return;
                }
                s.retries++;
                s.recovering = true;
                // Its moment: only a picture that moves on past it confirms the recovery.
                if (hasPlayed(s)) {
                    s.position = Math.max(s.position, videoEl.currentTime || 0);
                }
                if (s.started && !$playLarge.hasClass('jzsa-plyr-loading')) {
                    $wrapper.addClass('jzsa-video-buffering');
                }
                // A start begins again with the rendition it would start with; a video part way keeps its own.
                var again = hasPlayed(s) || videoEl._jzsaOriginalOnly ? src : adaptiveUrl(videoEl, src, false) || videoPlaybackUrl(src, videoEl._jzsaVideoQuality);
                trace('heal-start', { reason: reason, attempt: s.retries });
                function load(url) {
                    switchSource(videoEl, url, s.position);
                    armDeadline();
                    playNow(s);
                }
                function retryNow() {
                    if (session !== s || !s.recovering) {
                        return;
                    }
                    clearTimeout(s.retry);
                    window.removeEventListener('online', retryNow);
                    if (s.refreshed || s.retries < 2) {
                        load(again);
                        return;
                    }
                    // The URL may have expired: ask the album for fresh ones, once a session.
                    s.refreshed = true;
                    refreshAlbumUrls($albumContainer, videoEl).then(function(freshSrc) {
                        if (session === s && s.recovering) {
                            trace('heal-refresh-applied');
                            load(freshSrc || again);
                        }
                    }, function() {
                        if (session === s && s.recovering) {
                            trace('heal-refresh-failed');
                            load(again);
                        }
                    });
                }
                if (s.retries <= 2) {
                    retryNow();
                    return;
                }
                s.retryNow = retryNow;
                s.retry = setTimeout(retryNow, RETRY_DELAY_MS);
                window.addEventListener('online', retryNow);
            }

            function failPlayback(reason, extra) {
                var s = session;
                endSession();
                trace('playback-failed', $.extend({ reason: reason }, extra || {}));
                // Nothing plays under the error, not even a start that is still under way.
                pauseVideo.call(videoEl);
                // The video keeps its moment for a try again, as a paused one does, and so
                // loses it like any other when the visitor leaves it (stopVideo).
                try {
                    videoEl.currentTime = s && hasPlayed(s) ? s.position : 0;
                } catch (e) { /* ignore */ }
                $playLarge.addClass('jzsa-plyr-error');
                addRetryIcon();
                showNote(jzsaI18n('videoTapToTryAgain') || 'Tap to try again', 0, 'retry');
                setPlaybackState(VIDEO_STATE_FAILED);
                showLoadingUi(false);
                $wrapper.removeClass('jzsa-video-buffering');
                showPausedControls(false);
                plyrContainer.hide();
                $albumContainer.removeClass('jzsa-video-playing');
                $albumContainer.trigger('jzsa:video-stopped');
            }

            // The player is discarded: nothing may start, retry or download any more.
            videoEl._jzsaDisposePlayback = function() {
                endSession();
                playbackState = VIDEO_STATE_IDLE;
                videoEl._jzsaDisposePlayback = null;
            };

            // The picture moves: the start or the recovery has worked. Only this counts, never
            // the browser's word alone ('playing' with nothing to play, as Safari on a slow
            // line): until then the start or stall limit runs on and nothing loads ahead.
            function showPlaying() {
                var first = !session.started;
                clearTimeout(session.deadline);
                session.deadline = null;
                session.started = true;
                session.recovering = false;
                // It goes on by itself: a load still waiting would only interrupt it.
                clearTimeout(session.retry);
                window.removeEventListener('online', session.retryNow);
                setPlaybackState(VIDEO_STATE_PLAYING);
                showLoadingUi(false); // The start's look ends with the moving picture, and the control bar comes.
                plyrContainer.show();
                $playLarge.removeClass('jzsa-plyr-error');
                if (noteKind === 'retry') {
                    hideNote();
                }
                $wrapper.removeClass('jzsa-video-buffering');
                showPausedControls(false);
                $albumContainer.addClass('jzsa-video-playing');
                if (first) {
                    trace('playback-confirmed');
                    prefetchNextVideo(videoEl); // Already loaded in full (short, or in the cache).
                }
            }

            // Everything follows the picture, not the browser's word. Called on every tick of
            // the session. A picture that moves confirms the start or the recovery and ends a
            // stall limit. One that stands still for STUCK_MS while it should play shows that
            // it waits for data, and starts the stall limit if no other one runs (Safari may
            // send no 'waiting'); data that keeps coming moves that limit on, as always.
            var STUCK_MS = 1000;
            function followPicture(s) {
                var lastTime = videoEl.currentTime;
                var movedAt = Date.now();
                return function() {
                    var time = videoEl.currentTime;
                    if (videoEl.paused || videoEl.ended || videoEl.seeking) {
                        lastTime = time;
                        movedAt = Date.now();
                        return 0;
                    }
                    // Moved on, and past where this start or recovery began (its moment is
                    // kept fixed until then).
                    var confirmed = s.started && !s.recovering;
                    if (time > lastTime + 0.01 && (confirmed || time > s.position + 0.05)) {
                        lastTime = time;
                        movedAt = Date.now();
                        if (!s.started || s.recovering) {
                            showPlaying();
                        }
                        stopStallLimit();
                        $wrapper.removeClass('jzsa-video-buffering');
                        return 0;
                    }
                    lastTime = time;
                    if (s.started && !s.recovering && Date.now() - movedAt >= STUCK_MS) {
                        if (!$playLarge.hasClass('jzsa-plyr-loading')) {
                            $wrapper.addClass('jzsa-video-buffering');
                        }
                        if (!s.deadline) {
                            armDeadline();
                        }
                    }
                    return Date.now() - movedAt;
                };
            }

            // How a wait looks: the arc spins for the first WAIT_PROGRESS_MS, then the ring
            // fills with how much of what the video needs to play through without stopping
            // has arrived, from the speed the data really comes at. The fill never goes back;
            // standing still for WAIT_STUCK_MS, a glint runs round its empty part. With the
            // first glint, or past WAIT_SLOW_MS at the latest, the first time on the page one
            // short line under the button says why, for WAIT_NOTE_MS. A wait lasts until the picture moves: a browser that says
            // it plays without moving does not start it over. Shape and motion only: the
            // colors stay the controls colors of the album.
            var WAIT_PROGRESS_MS = 3000;
            var WAIT_SLOW_MS = 10000;
            var WAIT_STUCK_MS = 2000;
            var WAIT_NOTE_MS = 5000;
            var WAIT_RATE_MS = 2000; // Data must have come this long before its speed counts.
            var WAIT_TICK_MS = 250;
            var noteKind = '';
            var noteTimer = null;
            // "Low connectivity", once a page.
            function showSlowNote() {
                if (!slowVideoNoteShown) {
                    slowVideoNoteShown = true;
                    showNote(jzsaI18n('videoLowConnectivity') || 'Low connectivity', WAIT_NOTE_MS, 'slow');
                }
            }

            function watchWait(s) {
                var since = 0;
                var waitAt = 0;
                var fill = 0;
                var grewAt = 0; // When the fill last grew: standing still for WAIT_STUCK_MS shows the glint.
                var grewFill = 0;
                var rate = null; // { at, ahead, src }: first data seen of the current source.
                var follow = followPicture(s);
                // One tick for the session: the picture first, then how the wait looks.
                s.look = setInterval(function() {
                    var still = follow();
                    if (session !== s || followQuality(s, still)) {
                        return;
                    }
                    var waiting = $playLarge.hasClass('jzsa-plyr-loading') || $wrapper.hasClass('jzsa-video-buffering');
                    var time = videoEl.currentTime;
                    if (!waiting) {
                        // Only a picture that moves ends the wait.
                        if (since && time > waitAt + 0.3) {
                            since = 0;
                            fill = 0;
                            grewAt = 0;
                            rate = null;
                            clearWaitLook();
                        }
                        return;
                    }
                    var now = Date.now();
                    if (!since) {
                        since = now;
                        waitAt = time;
                    }
                    var waited = now - since;
                    var src = videoEl.getAttribute('src') || '';
                    var ahead = bufferedAhead(videoEl);
                    if (!rate || rate.src !== src) {
                        rate = { at: 0, ahead: 0, src: src };
                    }
                    if (!rate.at && ahead > 0) {
                        rate.at = now;
                        rate.ahead = ahead;
                    }
                    // Seconds of video that arrive per second.
                    var speed = rate.at && now - rate.at >= WAIT_RATE_MS ? (ahead - rate.ahead) / ((now - rate.at) / 1000) : null;
                    if (waited >= WAIT_PROGRESS_MS) {
                        var target = 0;
                        if (speed !== null && videoEl.duration > 0 && isFinite(videoEl.duration)) {
                            var left = Math.max(videoEl.duration - time, 1);
                            // Playing through needs what the rest cannot bring in time.
                            var need = Math.max(1, Math.min(left, speed >= 1 ? 2 : left * (1 - speed) + 1));
                            target = Math.min(0.97, ahead / need);
                        }
                        // The fill only grows, or stands: a smaller target (another source, such as
                        // 360p on a slow line, starts from nothing) never takes it back.
                        fill = Math.max(fill, fill + (target - fill) * 0.3);
                        // Grown by a visible step (1 %) since: it is still coming.
                        if (!grewAt || fill > grewFill + 0.01) {
                            grewAt = now;
                            grewFill = fill;
                        }
                        $wrapper[0].style.setProperty('--jzsa-video-wait-fill', Math.max(0.03, fill).toFixed(3));
                        $wrapper.addClass('jzsa-video-wait-progress');
                        // Standing still, a glint runs round the empty part: it keeps trying.
                        var stuck = now - grewAt >= WAIT_STUCK_MS;
                        $wrapper.toggleClass('jzsa-video-wait-stuck', stuck);
                        if (stuck) {
                            showSlowNote(); // With the first glint, so the two belong together.
                        }
                    }
                    if (waited >= WAIT_SLOW_MS) {
                        $wrapper.addClass('jzsa-video-wait-slow');
                        showSlowNote(); // Data that trickles brings no glint: at the latest now.
                    }
                }, WAIT_TICK_MS);
            }

            // The adaptive quality of an "auto" Google video, on the session's own tick: its
            // monitor watches the data and the picture, and a drop it asks for is a source
            // change like any other (switchSource), at the video's moment once it has played.
            // Returns true when the source changed. The session stays the one owner: the
            // start and stall limits, the retries and the confirmation by a moving picture.
            var STILL_WAITS_MS = 500; // A playing picture that stands this long waits, whatever the browser says.
            function followQuality(s, still) {
                var src = videoEl.getAttribute('src') || '';
                if (s.recovering || !adapts(videoEl, src)) {
                    return false; // A recovery under way owns the source until the picture moves again.
                }
                var t = nowSeconds();
                var Q = window.JZSAVideoQuality;
                if (!s.quality) {
                    s.quality = Q.createMonitor({ rung: parseGoogleVideoUrl(src).rendition, network: pageVideoNetwork(),
                        duration: videoEl.duration, available: videoRenditions(videoEl), t: t });
                }
                var metadata = videoEl.readyState >= 1 || (videoEl.buffered && videoEl.buffered.length > 0);
                var end = metadata ? videoEl.currentTime + bufferedAhead(videoEl) : null;
                var length = videoEl.duration > 0 && isFinite(videoEl.duration) ? videoEl.duration : 0;
                var request = s.quality.observe({
                    t: t,
                    metadata: metadata,
                    playing: s.started,
                    waiting: s.started && still >= STILL_WAITS_MS,
                    currentTime: videoEl.currentTime,
                    bufferedEnd: end,
                    duration: length,
                    fullyBuffered: metadata && length > 0 && end >= length - 0.2
                });
                if (!request) {
                    return false;
                }
                var lower = parseGoogleVideoUrl(src).base + '=' + request.to;
                trace('quality-drop', { reason: request.reason, from: shortMediaUrl(src), to: shortMediaUrl(lower) });
                s.quality.lowered(request, t);
                if (hasPlayed(s)) {
                    // It goes on from its moment; standing still there, the stall limit and the
                    // recovery take over as for any other wait.
                    s.position = Math.max(s.position, videoEl.currentTime || 0);
                    if (!$playLarge.hasClass('jzsa-plyr-loading')) {
                        $wrapper.addClass('jzsa-video-buffering');
                    }
                }
                switchSource(videoEl, lower, hasPlayed(s) ? s.position : 0);
                if (hasPlayed(s)) {
                    armDeadline(); // A start's limit runs on: a drop gives it no more time.
                }
                playNow(s);
                return true;
            }

            function clearWaitLook() {
                $wrapper.removeClass('jzsa-video-wait-progress jzsa-video-wait-slow jzsa-video-wait-stuck');
                $wrapper[0].style.removeProperty('--jzsa-video-wait-fill');
                if (noteKind === 'slow') {
                    hideNote();
                }
            }

            // One short line under the play button, one at a time.
            function showNote(text, ms, kind) {
                var $note = $wrapper.children('.jzsa-video-note');
                if (!$note.length) {
                    $note = $('<span class="jzsa-video-note" aria-live="polite"></span>').appendTo($wrapper);
                }
                clearTimeout(noteTimer);
                noteKind = kind;
                $note.text(text);
                // Only where it fits whole and covers nothing: otherwise the symbol alone
                // tells it (the text is still read out).
                if (!noteFits($note[0])) {
                    $wrapper.removeClass('jzsa-video-note-on');
                    return;
                }
                $wrapper.addClass('jzsa-video-note-on');
                if (ms) {
                    noteTimer = setTimeout(hideNote, ms);
                }
            }

            // The line is not cut short, lies inside the video, and touches no control,
            // text or control bar that is shown over it, in this slide or tile or the album.
            function noteFits(note) {
                if (note.scrollWidth > note.clientWidth + 1) {
                    return false;
                }
                var r = note.getBoundingClientRect();
                var box = $wrapper[0].getBoundingClientRect();
                if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom) {
                    return false;
                }
                var scope = $albumContainer[0] || $wrapper[0];
                var others = scope.querySelectorAll('.swiper-button-prev, .swiper-button-next, .swiper-button-fullscreen, ' +
                    '.swiper-button-lightbox, .swiper-button-external-link, .swiper-button-download, .swiper-button-play-pause, ' +
                    '.swiper-pagination, .jzsa-info-box, .jzsa-activity, .jzsa-lightbox-close, .plyr__controls, ' +
                    '.jzsa-gallery-thumb-fs-btn, .jzsa-gallery-thumb-link-btn, .jzsa-gallery-thumb-download-btn, .jzsa-carousel-slide-overlay-btn');
                for (var i = 0; i < others.length; i++) {
                    var el = others[i];
                    var style = window.getComputedStyle(el);
                    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) < 0.05) {
                        continue;
                    }
                    var o = el.getBoundingClientRect();
                    if (o.width > 0 && o.height > 0 && o.left < r.right && r.left < o.right && o.top < r.bottom && r.top < o.bottom) {
                        return false;
                    }
                }
                return true;
            }

            function hideNote() {
                clearTimeout(noteTimer);
                noteKind = '';
                $wrapper.removeClass('jzsa-video-note-on');
            }

            function addRetryIcon() {
                if (!$playLarge.children('.jzsa-video-retry-icon').length) {
                    $playLarge.append('<svg class="jzsa-video-retry-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
                        '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>');
                }
            }

            // The visitor cancels a start: back to the play button and its length, and a
            // video still at its start lets go of its frame, so nothing downloads any more.
            function cancelStart() {
                var atStart = videoEl.currentTime <= 0.05 && (!session || session.position <= 0.05);
                videoEl.pause(); // Ends the session (and with it the start).
                endSession();
                if (atStart && videoEl._jzsaReleaseFrame) {
                    videoEl._jzsaReleaseFrame();
                }
                $wrapper.removeClass('jzsa-video-buffering');
                showStopped('start-cancelled');
            }

            function showStopped(reason) {
                setPlaybackState(VIDEO_STATE_IDLE);
                showLoadingUi(false);
                plyrContainer.hide();
                $albumContainer.removeClass('jzsa-video-playing');
                $albumContainer.trigger('jzsa:video-stopped');
                trace(reason);
            }

            $playLarge.on('click', function() {
                if (session && playbackState === VIDEO_STATE_STARTING) {
                    return; // Already starting: another click would only start it over.
                }
                // After a failure the video loads again: part way at its moment, else from its first rendition.
                var again = playbackState === VIDEO_STATE_FAILED || !!videoEl.error;
                $playLarge.removeClass('jzsa-plyr-error');
                if (noteKind === 'retry') {
                    hideNote();
                }
                stopOtherVideos(videoEl);
                var s = startSession();
                setPlaybackState(VIDEO_STATE_STARTING);
                showLoadingUi(true);
                trace('play-click');
                var src = videoEl.getAttribute('src') || '';
                var picked = s.position ? '' : adaptiveUrl(videoEl, src, true);
                if (again) {
                    switchSource(videoEl, s.position || videoEl._jzsaOriginalOnly ? src : picked || videoPlaybackUrl(src, videoEl._jzsaVideoQuality), s.position);
                } else if (picked && picked !== src && !keepLoadedAhead(videoEl, src, picked)) {
                    switchSource(videoEl, picked, 0);
                }
                playNow(s);
            });

            // However it starts (the big button, the control bar, a viewer that carries it on),
            // only one video plays on the page, and the play opens a session.
            videoEl.addEventListener('play', function() {
                stopOtherVideos(videoEl);
                if (!session) {
                    startSession();
                    setPlaybackState(VIDEO_STATE_STARTING);
                }
            });

            // The stall limit only runs while the video waits for data: going on again ends it,
            // or a video that has all its data would load again 10 s after its last wait.
            function stopStallLimit() {
                if (session && session.started && !session.recovering && session.deadline) {
                    clearTimeout(session.deadline);
                    session.deadline = null;
                }
            }
            // 'playing' is no proof that it plays: the session's tick confirms it once the
            // picture moves (followPicture). Its moment is kept for a recovery.
            videoEl.addEventListener('timeupdate', function() {
                if (session && !videoEl.ended && session.started && !session.recovering && videoEl.currentTime > 0.05) {
                    session.position = videoEl.currentTime;
                }
            });
            // A source loaded again that has not started at its moment (some browsers
            // ignore the start position): seek there once it can.
            videoEl.addEventListener('loadedmetadata', function() {
                var s = session;
                if (s && s.recovering && s.position > 0.5 && videoEl.currentTime < s.position - 0.5) {
                    try { videoEl.currentTime = s.position; } catch (e) { /* ignore */ }
                }
            });

            ['pause', 'ended', 'emptied'].forEach(function(type) {
                videoEl.addEventListener(type, function() {
                    if (!session || !session.recovering) {
                        $wrapper.removeClass('jzsa-video-buffering');
                    }
                });
            });

            // Dragging the progress bar pauses the video until the drag
            // ends (Plyr marks the bar with play-on-seeked). Keep the
            // controls, or the drag would end on the video and count as
            // a click on it.
            function isPausedForSeek() {
                var seekInput = $wrapper.find('.plyr__progress input[type="range"]')[0];
                return !!seekInput && seekInput.hasAttribute('play-on-seeked');
            }

            // Whoever pauses the video ends its session, and with it a start or a recovery.
            // The pause event alone would not tell: browsers pause a failed video themselves,
            // and a further pause() of a paused video has no event at all.
            videoEl.pause = function() {
                pauseVideo.apply(videoEl, arguments);
                if (session && !isPausedForSeek()) {
                    var underWay = !session.started || session.recovering;
                    endSession();
                    if (underWay) {
                        showStopped('pause-ends-start');
                    }
                }
            };

            // A video the visitor paused part way keeps Plyr's control bar, so pause and
            // play stay on the same button; the big play button is only for the start.
            // Stopped (back at the start), ended or reset: the big button again.
            function showPausedControls(paused) {
                $wrapper.toggleClass('jzsa-video-paused', paused);
                $albumContainer.toggleClass('jzsa-video-paused', paused);
                if (paused) {
                    plyrContainer.show();
                }
            }
            function isPausedPartWay() {
                return videoEl.paused && !videoEl.ended && !videoEl.error && videoEl.currentTime > 0.05;
            }
            ['seeked', 'emptied', 'ended'].forEach(function(type) {
                videoEl.addEventListener(type, function() {
                    if ($wrapper.hasClass('jzsa-video-paused') && !isPausedPartWay()) {
                        showPausedControls(false);
                        if (playbackState === VIDEO_STATE_IDLE) {
                            plyrContainer.hide();
                        }
                    }
                });
            });

            // A pause within a session is the browser's own (a failure, a source loaded
            // again): the visitor's pause has ended the session already.
            videoEl.addEventListener('pause', function() {
                if (session || playbackState === VIDEO_STATE_FAILED) {
                    return;
                }
                if (isPausedForSeek()) {
                    trace('plyr-pause-for-seek');
                    return;
                }
                showStopped('plyr-pause');
                if (isPausedPartWay()) {
                    showPausedControls(true);
                }
            });
            videoEl.addEventListener('ended', function() {
                endSession();
                showStopped('plyr-ended');
            });

            videoEl.addEventListener('error', function() {
                if (session) {
                    trace('plyr-error', { code: videoEl.error ? videoEl.error.code : null });
                    recover('error');
                    return;
                }
                // Loading ahead (prefetchNextVideo) is optional: a failure only closes its frame,
                // and the visitor's play starts the video like any other.
                if (videoEl === prefetchedVideo) {
                    trace('prefetch-failed');
                    cancelVideoPrefetch();
                }
            });
            // The playing video has loaded in full: the line is free for the next one, and
            // what its loading showed of the line counts already for the one loaded ahead.
            // Checked as data comes and as it plays.
            ['progress', 'timeupdate'].forEach(function(type) {
                videoEl.addEventListener(type, function() {
                    if (session && session.started) {
                        var real = videoEl._jzsaRealVideo ? videoEl._jzsaRealVideo() : null;
                        if (session.quality && real && isLoadedInFull(real)) {
                            session.quality.finish(nowSeconds());
                        }
                        prefetchNextVideo(videoEl);
                    }
                });
            });
        });
    }

    /**
     * Destroy any Plyr instances inside the given container.
     *
     * @param {jQuery} $container Parent element to search within.
     */
    function destroyPlyrInContainer($container) {
        $container.find('video.jzsa-video-player').each(function() {
            destroyVideoPlayer(this);
        });
    }

    function destroyVideoPlayer(videoEl) {
        if (prefetchedVideo === videoEl) { prefetchedVideo = null; }
        if (videoEl._jzsaDisposePlayback) { videoEl._jzsaDisposePlayback(); }
        if (videoEl._jzsaCloseFrame) { videoEl._jzsaCloseFrame(); }
        if (videoEl._jzsaPlyr) {
            try { videoEl._jzsaPlyr.destroy(); } catch (e) { /* ignore */ }
            videoEl._jzsaPlyr = null;
            // Stop the download as well; a detached video keeps it until it is collected.
            try {
                videoEl.pause();
                videoEl.removeAttribute('src');
                videoEl.load();
            } catch (e) { /* ignore */ }
        }
    }

    // Players also leave the page in ways this script does not see: a page builder or an
    // admin preview replaces the album, or a Swiper gets new slides. The lightbox moves
    // albums within the page, and a builder may put one back at once, so a player is only
    // discarded when it has been outside the page for a moment, counted from its own removal.
    // An album that comes back even later gets new players.
    var REMOVED_PLAYER_GRACE_MS = 1000;
    var videoPlayers = [];
    var removedPlayersObserver = null;

    function followRemovedPlayer(videoEl) {
        if (videoEl.isConnected) {
            clearTimeout(videoEl._jzsaDiscardTimer);
            videoEl._jzsaDiscardTimer = null;
        } else if (!videoEl._jzsaDiscardTimer) {
            videoEl._jzsaDiscardTimer = setTimeout(function() {
                videoEl._jzsaDiscardTimer = null;
                if (videoEl.isConnected) {
                    return;
                }
                videoPlayers.splice(videoPlayers.indexOf(videoEl), 1);
                var wrapper = videoEl._jzsaPlyr && videoEl.closest('.jzsa-video-wrapper');
                destroyVideoPlayer(videoEl);
                if (wrapper) {
                    wrapper.setAttribute('data-jzsa-player-discarded', '');
                }
            }, REMOVED_PLAYER_GRACE_MS);
        }
    }

    function watchForRemoval(videoEl) {
        videoPlayers.push(videoEl);
        if (removedPlayersObserver || typeof MutationObserver === 'undefined') {
            return;
        }
        removedPlayersObserver = new MutationObserver(function(records) {
            videoPlayers.forEach(followRemovedPlayer);
            records.forEach(function(record) {
                record.addedNodes.forEach(function(node) {
                    if (node.isConnected && node.firstElementChild) {
                        $(node).find('[data-jzsa-player-discarded]').addBack('[data-jzsa-player-discarded]').each(function() {
                            this.removeAttribute('data-jzsa-player-discarded');
                            prepareVideoPlayers($(this));
                        });
                    }
                });
            });
        });
        removedPlayersObserver.observe(document.documentElement, { childList: true, subtree: true });
    }

    // ========================================================================
    // Video duration
    // ========================================================================

    /**
     * Album data carries each video's length, except on classic iCloud links, where
     * Apple sends none. Only there a detached video element reads it from the video's
     * metadata, one video at a time. Every video gets one try per page visit.
     */
    var durationCache = {};      // src -> formatted duration text
    var durationQueue = [];      // sources still to probe
    var durationTried = {};      // src -> true once queued, whatever the outcome
    var durationProbing = false;
    var DURATION_PROBE_TIMEOUT_MS = 20000;
    var CLASSIC_ICLOUD_ALBUM_PATTERN = /^https?:\/\/(www\.)?icloud\.com\/sharedalbum\//i;

    function getVideoSrc(videoEl) {
        return videoEl.currentSrc || videoEl.src || videoEl.getAttribute('src') || '';
    }

    function formatDurationText(seconds) {
        var mins = Math.floor(seconds / 60);
        var secs = Math.floor(seconds % 60);
        return mins + ':' + (secs < 10 ? '0' : '') + secs;
    }

    function applyDurationLabelToVideo(videoEl, durationText) {
        if (!durationText) {
            return;
        }
        var $wrapper = $(videoEl).closest('.jzsa-video-wrapper');
        if (!$wrapper.length) {
            return;
        }
        var $badge = $wrapper.children('.jzsa-video-duration');
        if ($badge.length) {
            $badge.text(durationText);
            return;
        }
        $wrapper.append('<span class="jzsa-video-duration">' + durationText + '</span>');
    }

    // Duration label of a gallery video thumbnail that does not play inline (gallery-video-inline="false").
    // Empty when the album data has no length; the duration probe fills it on classic iCloud albums.
    function buildVideoTileDurationHtml(photo) {
        var seconds = photo && parseFloat(photo.duration);
        var text = seconds > 0 ? formatDurationText(seconds) : '';
        return '<span class="jzsa-gallery-video-duration" data-video-src="' + jzsaEscapeAttr((photo && photo.video) || '') + '">' + text + '</span>';
    }

    /** Apply cached durations to matching video wrappers and thumbnail tiles in scope. */
    function applyDurationLabels($scope) {
        var $videos = $scope ? $scope.find('video.jzsa-video-player') : $('video.jzsa-video-player');
        $videos.each(function() {
            var src = getVideoSrc(this);
            if (!src || !durationCache[src]) {
                return;
            }
            applyDurationLabelToVideo(this, durationCache[src]);
        });
        var $labels = $scope ? $scope.find('.jzsa-gallery-video-duration') : $('.jzsa-gallery-video-duration');
        $labels.each(function() {
            var src = this.getAttribute('data-video-src');
            if (!this.textContent && src && durationCache[src]) {
                this.textContent = durationCache[src];
            }
        });
    }

    /** Probe the video behind el later, if it is on a classic iCloud album. */
    function queueDurationProbe(el, src) {
        if (!src || durationCache[src] || durationTried[src]) {
            return;
        }
        var album = el.closest('[data-album-url]');
        if (!album || !CLASSIC_ICLOUD_ALBUM_PATTERN.test(album.getAttribute('data-album-url'))) {
            return;
        }
        durationTried[src] = true;
        durationQueue.push(src);
    }

    function probeNextDuration() {
        if (durationProbing || !durationQueue.length) {
            return;
        }
        durationProbing = true;

        var src = durationQueue.shift();
        var probe = document.createElement('video');

        function finish() {
            clearTimeout(timer);
            probe.onloadedmetadata = null;
            probe.onerror = null;
            // Removing the source and loading again is what ends the download.
            probe.removeAttribute('src');
            probe.load();
            durationProbing = false;
            probeNextDuration();
        }

        var timer = setTimeout(finish, DURATION_PROBE_TIMEOUT_MS);
        probe.onloadedmetadata = function() {
            if (isFinite(probe.duration) && probe.duration > 0) {
                durationCache[src] = formatDurationText(probe.duration);
                applyDurationLabels();
            }
            finish();
        };
        probe.onerror = finish;
        probe.preload = 'metadata';
        probe.src = src;
    }

    /** Show the known lengths in scope, and look up the missing ones of classic iCloud albums. */
    function scheduleDurationPrefetch($scope) {
        applyDurationLabels($scope);

        var $videos = $scope ? $scope.find('video.jzsa-video-player') : $('video.jzsa-video-player');
        $videos.each(function() {
            queueDurationProbe(this, getVideoSrc(this));
        });
        var $labels = $scope ? $scope.find('.jzsa-gallery-video-duration') : $('.jzsa-gallery-video-duration');
        $labels.each(function() {
            if (!this.textContent) {
                queueDurationProbe(this, this.getAttribute('data-video-src'));
            }
        });

        if (!durationQueue.length) {
            return;
        }

        var schedule = window.requestIdleCallback || function(cb) { setTimeout(cb, 500); };
        schedule(probeNextDuration);
    }

    // Helper: Format a timestamp (ms since epoch) as a short locale date string.
    function formatPhotoDate(timestampMs) {
        if (!timestampMs) {
            return '';
        }
        try {
            var d = new Date(parseInt(timestampMs, 10));
            if (isNaN(d.getTime())) {
                return '';
            }
            return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        } catch (e) {
            return '';
        }
    }

    // Helper: Escape HTML for safe attribute/content insertion.
    function escapeHtml(text) {
        if (!text) {
            return '';
        }
        var map = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        };
        return text.replace(/[&<>"']/g, function(m) { return map[m]; });
    }

    // ========================================================================
    // Info box system - resolve placeholder format strings per photo
    // ========================================================================

    // info-top/info-top-secondary stack top-to-bottom; info-bottom is the Swiper pagination pill.
    var INFO_BOX_NAMES = [
        'info-top',
        'info-top-secondary',
        'info-bottom'
    ];
    var SAFE_INFO_TOP_ORDER = [
        'info-top',
        'info-top-secondary'
    ];
    // info-bottom is the Swiper pagination pill - handled separately outside the stack.
    var SAFE_INFO_BOTTOM_ORDER = [];

    /**
     * Resolve a format string by replacing placeholders like {date} with photo data.
     * Placeholders that resolve to empty are removed along with adjacent separators.
     *
     * @param {string} format  Format string (e.g. "{name} · {date}").
     * @param {Object} photo   Photo data object.
     * @param {Object} context Optional extra placeholder context.
     * @return {string} Resolved string, or empty if all placeholders resolved to nothing.
     */
    // Link placeholders in info boxes ({open-item}, {open-album}, {download-item} and the
    // icons {open-icon}, {download-icon}). resolveInfoPlaceholders turns them into
    // private-use markers, so the text flows unchanged through every place that shows
    // info boxes (often via .text() or escaped HTML). linkifyInfoBoxes then turns the
    // markers into a link around the whole box and icon spans. "photo" is accepted
    // for "item".
    var INFO_LINK_START = '\uE000';
    var INFO_LINK_END = '\uE001';
    var INFO_LINK_MARKER_RE = /\uE000([a-z]{2})([^\uE000\uE001]*)\uE001/g;

    /**
     * Replace link placeholders with markers. Only the first link placeholder of a
     * box counts; item links need an item id and are dropped without one.
     *
     * @param {string} format Info box format.
     * @param {Object} photo  Item data.
     * @return {{text: string, hasIcon: boolean, link: string}}
     */
    function resolveInfoLinkTags(format, photo) {
        var link = '';
        var hasIcon = false;
        var id = photo && photo.id ? String(photo.id) : '';
        var text = String(format || '').replace(/\{(open-item|open-photo|open-album|download-item|download-photo|open-icon|download-icon)\}/g, function(match, tag) {
            if (tag === 'open-icon' || tag === 'download-icon') {
                hasIcon = true;
                return INFO_LINK_START + (tag === 'open-icon' ? 'io' : 'id') + INFO_LINK_END;
            }
            if (link) {
                return '';
            }
            var kind = tag === 'open-album' ? 'oa' : (tag.indexOf('open-') === 0 ? 'oi' : 'di');
            if (kind !== 'oa' && !id) {
                return '';
            }
            link = kind;
            return INFO_LINK_START + kind + (kind === 'oa' ? '' : encodeURIComponent(id)) + INFO_LINK_END;
        });
        return { text: text, hasIcon: hasIcon, link: link };
    }

    /**
     * Strip link markers from text, for places that cannot hold links (attributes).
     */
    function stripInfoLinkMarkers(text) {
        return String(text || '').replace(INFO_LINK_MARKER_RE, '');
    }

    /**
     * Turn link markers inside one element's text into a link around the whole
     * content and icon spans. Under interaction-lock the link is left out.
     *
     * @param {Element} el Element whose text holds markers (an info box or caption).
     */
    function linkifyInfoElement(el) {
        if (!el || el.nodeType !== 1 || (el.textContent || '').indexOf(INFO_LINK_START) === -1) {
            return;
        }
        var $container = $(el).closest('[data-album-url]');
        var albumUrl = $container.attr('data-album-url') || '';
        var locked = $container.attr('data-interaction-lock') === 'true';
        var text = el.textContent;
        var frag = document.createDocumentFragment();
        var kind = '';
        var id = '';
        var last = 0;
        var match;
        INFO_LINK_MARKER_RE.lastIndex = 0;
        while ((match = INFO_LINK_MARKER_RE.exec(text)) !== null) {
            if (match.index > last) {
                frag.appendChild(document.createTextNode(text.slice(last, match.index)));
            }
            last = match.index + match[0].length;
            if (match[1] === 'io' || match[1] === 'id') {
                var icon = document.createElement('span');
                icon.className = 'jzsa-info-icon jzsa-info-icon-' + (match[1] === 'io' ? 'open' : 'download');
                icon.setAttribute('aria-hidden', 'true');
                frag.appendChild(icon);
            } else if (!kind) {
                kind = match[1];
                try {
                    id = decodeURIComponent(match[2] || '');
                } catch (e) {
                    id = '';
                }
            }
        }
        if (last < text.length) {
            frag.appendChild(document.createTextNode(text.slice(last)));
        }

        var href = '';
        if (kind === 'oa') {
            href = albumUrl;
        } else if (kind === 'oi') {
            href = buildItemSourceUrl(albumUrl, id);
        }

        el.textContent = '';
        if (locked || !kind || (kind !== 'di' && !href)) {
            el.appendChild(frag);
            return;
        }

        var a = document.createElement('a');
        a.className = 'jzsa-info-link';
        a.appendChild(frag);
        if (kind === 'di') {
            a.className += ' jzsa-info-download';
            a.setAttribute('href', '#');
            a.setAttribute('role', 'button');
        } else {
            a.setAttribute('href', href);
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
        }
        el.appendChild(a);
    }

    /**
     * {download-item}: use the download control of the same item, a gallery tile's
     * button or the album's own download button (it downloads the current item).
     */
    function triggerInfoDownload(link) {
        var $link = $(link);
        var $tileButton = $link.closest('.jzsa-gallery-item').find('.jzsa-gallery-thumb-download-btn').first();
        if ($tileButton.length) {
            $tileButton.trigger('click');
            return;
        }
        var $slideButton = $link.closest('.swiper-slide').find('.jzsa-carousel-slide-download-btn').first();
        if ($slideButton.length) {
            $slideButton.trigger('click');
            return;
        }
        $link.closest('.jzsa-album').children('.swiper-button-download').first().trigger('click');
    }

    /**
     * Whether any info box or caption format of an album uses {download-item}, so the
     * album needs a download control behind it even when the download button is off.
     */
    function infoFormatsUseDownload(element) {
        var attrs = element && element.attributes ? element.attributes : [];
        for (var i = 0; i < attrs.length; i++) {
            if (/^data-.*(info|caption)/.test(attrs[i].name) && /\{download-(item|photo)\}/.test(attrs[i].value)) {
                return true;
            }
        }
        return false;
    }

    function linkifyInfoNode(node) {
        if (!node) {
            return;
        }
        if (node.nodeType === 3) {
            if ((node.nodeValue || '').indexOf(INFO_LINK_START) !== -1) {
                linkifyInfoElement(node.parentNode);
            }
            return;
        }
        if (node.nodeType !== 1 || (node.textContent || '').indexOf(INFO_LINK_START) === -1) {
            return;
        }
        var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
        var parents = [];
        var textNode;
        while ((textNode = walker.nextNode())) {
            if (textNode.nodeValue.indexOf(INFO_LINK_START) !== -1 && parents.indexOf(textNode.parentNode) === -1) {
                parents.push(textNode.parentNode);
            }
        }
        parents.forEach(linkifyInfoElement);
    }

    // Info links must not also open the viewer, change the slide or close the lightbox.
    // Caught at the document in the capture phase, before any album handler, and so
    // also for links inside slides that Swiper cloned (clones carry no listeners).
    document.addEventListener('click', function(e) {
        var link = e.target && e.target.closest ? e.target.closest('a.jzsa-info-link, a.jzsa-activity') : null;
        if (!link) {
            return;
        }
        e.stopPropagation();
        if (link.classList.contains('jzsa-info-download')) {
            e.preventDefault();
            triggerInfoDownload(link);
        }
    }, true);

    // Started only on pages that show an album (the script loads on every page of
    // the site), at page load or when an album is initialized later.
    var infoLinkObserverStarted = false;

    function startInfoLinkObserver() {
        if (infoLinkObserverStarted || typeof MutationObserver === 'undefined' || !document.body ||
            !document.querySelector('.jzsa-album, .jzsa-gallery-album')) {
            return;
        }
        infoLinkObserverStarted = true;
        linkifyInfoNode(document.body);
        new MutationObserver(function(mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var m = mutations[i];
                if (m.type === 'characterData') {
                    linkifyInfoNode(m.target);
                    continue;
                }
                for (var j = 0; j < m.addedNodes.length; j++) {
                    linkifyInfoNode(m.addedNodes[j]);
                }
            }
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startInfoLinkObserver);
    } else {
        startInfoLinkObserver();
    }

    function resolveInfoPlaceholders(format, photo, context) {
        if (!format || !photo) {
            return '';
        }
        var placeholderContext = context || {};

        var name = photo.filename
            ? photo.filename.replace(/\.[^.]+$/, '')
            : '';

        var dims = '';
        if (photo.width && photo.height) {
            dims = photo.width + '\u00d7' + photo.height;
        }

        var mp = '';
        if (photo.width && photo.height) {
            var pixels = parseInt(photo.width, 10) * parseInt(photo.height, 10);
            if (pixels > 0) {
                mp = (pixels / 1000000).toFixed(1) + ' MP';
            }
        }

        var fs = '';
        if (photo.filesize) {
            var bytes = parseInt(photo.filesize, 10);
            if (bytes >= 1048576) {
                fs = (bytes / 1048576).toFixed(1) + ' MB';
            } else if (bytes >= 1024) {
                fs = Math.round(bytes / 1024) + ' KB';
            } else if (bytes > 0) {
                fs = bytes + ' B';
            }
        }

        var derivedCamera = buildCameraDisplayName(photo.camera_make, photo.camera_model) || photo.camera || '';

        var placeholders = {
            '{item}': placeholderContext.item || '',
            '{items}': placeholderContext.items || '',
            '{page}': placeholderContext.page || '',
            '{pages}': placeholderContext.pages || '',
            '{album-title}': placeholderContext.albumTitle || '',
            '{album-name}': placeholderContext.albumTitle || '',
            '{name}': name || '',
            '{filename}': photo.filename || '',
            '{description}': photo.description || '',
            '{date}': photo.timestamp ? formatPhotoDate(photo.timestamp) : '',
            '{author}': '',
            '{camera}': derivedCamera,
            '{camera-make}': photo.camera_make || '',
            '{camera-model}': photo.camera_model || '',
            '{aperture}': photo.aperture || '',
            '{shutter}': photo.shutter || '',
            '{focal}': photo.focal || '',
            '{iso}': photo.iso || '',
            '{dimensions}': dims,
            '{megapixels}': mp,
            '{filesize}': fs
        };

        var linkTags = resolveInfoLinkTags(format, photo);
        var result = linkTags.text;
        var resolvedAnyValue = linkTags.hasIcon;
        for (var placeholder in placeholders) {
            if (placeholders.hasOwnProperty(placeholder)) {
                if (placeholders[placeholder] !== '' && result.indexOf(placeholder) !== -1) {
                    resolvedAnyValue = true;
                }
                result = result.replace(new RegExp(placeholder.replace(/[{}]/g, '\\$&'), 'g'), placeholders[placeholder]);
            }
        }

        // Clean up separators around removed placeholders: collapse runs of
        // whitespace + separator + whitespace into nothing when adjacent
        // to the start/end or another separator. The class covers the
        // middle-dot family (· • ∙ ⋅ ⸱ ・), pipes and dashes.
        result = result.replace(/^[\s·•∙⋅⸱・|—–-]+/, '').replace(/[\s·•∙⋅⸱・|—–-]+$/, '');
        // Collapse internal double-separators (e.g. "foo ·  · bar" → "foo · bar").
        result = result.replace(/([·•∙⋅⸱・|—–-])\s*([·•∙⋅⸱・|—–-])/g, '$1');
        result = result.replace(/\s{2,}/g, ' ').trim();

        // Hide the box entirely when nothing of value remains: no placeholder
        // resolved to a value, and only separators/punctuation are left behind.
        // This avoids orphaned separators (e.g. "· · ·") when, say, EXIF data
        // is absent for every placeholder in the format string.
        // A link tag alone shows nothing, but an icon tag counts as content.
        var visibleRest = result.replace(/\uE000(?:oi|oa|di)[^\uE001]*\uE001/g, '');
        if (!resolvedAnyValue && !/[\p{L}\p{N}]|\uE000(?:io|id)/u.test(visibleRest)) {
            return '';
        }

        return result;
    }

    function normalizeCameraMakeForDisplay(make) {
        make = (make || '').trim();
        if (!make) {
            return '';
        }

        var parts = make.split(/(\s+)/);
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            if (!part || !part.trim()) {
                continue;
            }
            if (part.toUpperCase() === part) {
                continue;
            }
            parts[i] = part.replace(/[A-Za-z]+/g, function(word) {
                var lower = word.toLowerCase();
                return lower.charAt(0).toUpperCase() + lower.slice(1);
            });
        }
        return parts.join('');
    }

    function buildCameraDisplayName(make, model) {
        make = normalizeCameraMakeForDisplay(make);
        model = (model || '').trim();

        if (!model) {
            return make;
        }
        if (!make) {
            return model;
        }

        var cleanMake = make.replace(/\b(?:corporation|corp\.?|company|co\.?|inc\.?|incorporated|limited|ltd\.?|llc|plc|gmbh|ag|sa|bv|oy|ab|aps)\b/ig, '');
        // The suffix regex's trailing \b sits between letter and ".", so the optional
        // period (\.?) is left behind on inputs like "Canon Inc." → "Canon .". Strip
        // any leftover edge punctuation before the empty-fallback check so a make
        // that collapses to just "." correctly triggers the fallback.
        cleanMake = cleanMake.replace(/^[\s.,;:!?-]+|[\s.,;:!?-]+$/g, '');
        cleanMake = cleanMake.replace(/\s+/g, ' ').trim();
        if (!cleanMake) {
            cleanMake = make;
        }

        var makeCompare = cleanMake.replace(/[^a-z0-9]+/ig, '').toLowerCase();
        var modelCompare = model.replace(/[^a-z0-9]+/ig, '').toLowerCase();
        if (makeCompare && modelCompare.indexOf(makeCompare) !== -1) {
            return model;
        }

        return (cleanMake + ' ' + model).trim();
    }

    function isPhotoMetaPending(mediaId) {
        return !!(mediaId && (exifQueued[mediaId] || exifInFlight[mediaId]));
    }

    function hasDelayedPlaceholder(format) {
        return !!(format && (DESCRIPTION_PLACEHOLDER_RE.test(format) || EXIF_PLACEHOLDER_RE.test(format) || FILENAME_PLACEHOLDER_RE.test(format)));
    }

    function hasMissingDelayedData(format, photo) {
        if (!format || !photo) {
            return false;
        }
        var derivedCamera = buildCameraDisplayName(photo.camera_make, photo.camera_model) || photo.camera || '';
        if (/\{description\}/.test(format) && !photo.description) {
            return true;
        }
        if (/\{camera\}/.test(format) && !derivedCamera) {
            return true;
        }
        if (/\{camera-make\}/.test(format) && !photo.camera_make) {
            return true;
        }
        if (/\{camera-model\}/.test(format) && !photo.camera_model) {
            return true;
        }
        if (/\{aperture\}/.test(format) && !photo.aperture) {
            return true;
        }
        if (/\{shutter\}/.test(format) && !photo.shutter) {
            return true;
        }
        if (/\{focal\}/.test(format) && !photo.focal) {
            return true;
        }
        if (/\{iso\}/.test(format) && !photo.iso) {
            return true;
        }
        if ((/\{filename\}/.test(format) || /\{name\}/.test(format)) && !photo.filename) {
            return true;
        }
        return false;
    }

    function shouldShowPhotoMetaLoading(format, photo) {
        if (!format || !photo || !photo.id) {
            return false;
        }
        if (!isPhotoMetaPending(photo.id)) {
            return false;
        }
        if (!hasDelayedPlaceholder(format)) {
            return false;
        }
        return hasMissingDelayedData(format, photo);
    }

    function getPhotoMetaLoadingText() {
        return 'Loading...';
    }

    /**
     * Read info box format strings from a container's data attributes.
     *
     * @param {jQuery} $container Gallery container element.
     * @return {Object} { inline: { 'info-top': '...', ... }, fullscreen: { ... } }
     */
    function readInfoZoneFormats($container) {
        var inline = {};
        var fullscreen = {};
        var lightbox = {};
        for (var i = 0; i < INFO_BOX_NAMES.length; i++) {
            var zone = INFO_BOX_NAMES[i];
            inline[zone] = $container.attr('data-' + zone) || '';
            fullscreen[zone] = $container.attr('data-fullscreen-' + zone) || inline[zone];
            lightbox[zone] = $container.attr('data-lightbox-' + zone) || inline[zone];
        }
        return {
            inline: inline,
            fullscreen: fullscreen,
            lightbox: lightbox,
            // Gallery captions below the tiles use the same placeholders and metadata.
            galleryCaption: $container.attr('data-gallery-caption') || ''
        };
    }

    function getInfoZoneFormat(zoneFormats, zone, viewerMode) {
        if (!zoneFormats) {
            return '';
        }
        if (viewerMode === 'lightbox') {
            return (zoneFormats.lightbox && zoneFormats.lightbox[zone]) ||
                (zoneFormats.inline && zoneFormats.inline[zone]) || '';
        }
        if (viewerMode) {
            return (zoneFormats.fullscreen && zoneFormats.fullscreen[zone]) ||
                (zoneFormats.inline && zoneFormats.inline[zone]) || '';
        }
        return (zoneFormats.inline && zoneFormats.inline[zone]) || '';
    }

    function layoutRoleForInfoZone(zone) {
        if (zone === 'info-top') return 'info.top.primary';
        if (zone === 'info-top-secondary') return 'info.top.secondary';
        if (zone === 'info-bottom') return 'info.bottom';
        return 'info.' + String(zone).replace(/^info-/, '').replace(/-/g, '.');
    }

    function buildInfoBoxHtml(zone, inlineText, fullscreenText, lightboxText) {
        return '<div class="jzsa-info-box jzsa-' + zone + '"' +
            ' data-jzsa-layout-role="' + layoutRoleForInfoZone(zone) + '"' +
            ' data-inline="' + escapeHtml(inlineText) + '"' +
            ' data-fullscreen="' + escapeHtml(fullscreenText) + '"' +
            ' data-lightbox="' + escapeHtml(lightboxText) + '"' +
            (inlineText ? '' : ' style="display:none"') + '>' +
            escapeHtml(inlineText) + '</div>';
    }

    function buildInfoStackHtml(order, zoneFormats, context, photo) {
        var html = '';
        for (var i = 0; i < order.length; i++) {
            var zone = order[i];
            var inlineFormat = getInfoZoneFormat(zoneFormats, zone, false);
            var fullscreenFormat = getInfoZoneFormat(zoneFormats, zone, true);
            var lightboxFormat = getInfoZoneFormat(zoneFormats, zone, 'lightbox');
            if (!inlineFormat && !fullscreenFormat && !lightboxFormat) {
                continue;
            }
            html += buildInfoBoxHtml(
                zone,
                resolveInfoPlaceholders(inlineFormat, photo, context),
                resolveInfoPlaceholders(fullscreenFormat, photo, context),
                resolveInfoPlaceholders(lightboxFormat, photo, context)
            );
        }
        return html;
    }

    /**
     * Build info box overlay HTML for a single slide/thumbnail.
     *
     * @param {Object} photo       Photo data object.
     * @param {Object} zoneFormats Inline zone formats.
     * @param {Object} fsFormats   Fullscreen zone formats.
     * @return {string} HTML string with grouped zone divs.
     */
    // In gallery thumbnails info-bottom renders as a regular info box (no Swiper pill).
    var GALLERY_INFO_BOTTOM_ORDER = ['info-bottom'];

    function buildInfoZoneHtml(photo, zoneFormats, fsFormats, context, options) {
        var opts = options || {};
        var bottomOrder = opts.bottomOrder || SAFE_INFO_BOTTOM_ORDER;
        var mergedZoneFormats = {
            inline: zoneFormats || {},
            fullscreen: fsFormats || {}
        };
        var topHtml = buildInfoStackHtml(SAFE_INFO_TOP_ORDER, mergedZoneFormats, context, photo);
        var bottomHtml = buildInfoStackHtml(bottomOrder, mergedZoneFormats, context, photo);
        return (topHtml ? '<div class="jzsa-info-stack jzsa-info-stack-top">' + topHtml + '</div>' : '') +
            (bottomHtml ? '<div class="jzsa-info-stack jzsa-info-stack-bottom">' + bottomHtml + '</div>' : '');
    }

    function getInfoFontSizePx($container, attrName, fallbackPx) {
        var attrValue = parseInt($container.attr(attrName || 'data-info-font-size'), 10);
        if (!isNaN(attrValue) && attrValue > 0) {
            return attrValue;
        }
        return (typeof fallbackPx === 'number' && fallbackPx > 0) ? fallbackPx : 12;
    }

    function getInfoFontFamily($container, attrName, fallbackFamily) {
        var attrValue = ($container.attr(attrName || 'data-info-font-family') || '').trim();
        if (attrValue) {
            return attrValue;
        }
        return (typeof fallbackFamily === 'string') ? fallbackFamily : '';
    }

    function getInfoFontColor($container, attrName, fallbackColor) {
        var attrValue = ($container.attr(attrName || 'data-info-font-color') || '').trim();
        if (attrValue) {
            return attrValue;
        }
        return (typeof fallbackColor === 'string') ? fallbackColor : '';
    }

    // ========================================================================
    // Wave 2: Background photo metadata prefetch via AJAX
    // ========================================================================

    var DESCRIPTION_PLACEHOLDER_RE = /\{description\}/;
    var RAW_CAMERA_PLACEHOLDER_RE = /\{(?:camera-make|camera-model)\}/;
    var EXIF_PLACEHOLDER_RE = /\{(?:camera|camera-make|camera-model|aperture|shutter|focal|iso)\}/;
    var FILENAME_PLACEHOLDER_RE = /\{(?:filename|name)\}/;
    var EXIF_PREFETCH_WORKERS = 3;
    var PHOTO_META_LOADING_DELAY_MS = 250;
    var exifCache = {};          // mediaId -> cached photo-page metadata
    var exifQueue = [];          // { mediaId, photoUrl }
    var exifQueued = {};         // mediaId -> true
    var exifInFlight = {};       // mediaId -> true
    var exifWaiters = {};        // mediaId -> [ { $container, zoneFormats, photoIndex } ]
    var exifLoadingTimers = {};  // mediaId -> timeout id
    var exifPrefetchActive = 0;
    var exifPrefetchScheduled = false;

    /**
     * Check whether any zone format string references Wave 2 metadata placeholders.
     */
    function getPhotoMetaNeeds(zoneFormats) {
        if (!zoneFormats) {
            return { description: false, rawCamera: false, exif: false, filename: false };
        }
        var all = zoneFormats.inline || {};
        var fs  = zoneFormats.fullscreen || {};
        var lb  = zoneFormats.lightbox || {};
        var needs = {
            description: false,
            rawCamera: false,
            exif: false,
            filename: false
        };
        for (var i = 0; i < INFO_BOX_NAMES.length; i++) {
            var zone = INFO_BOX_NAMES[i];
            needs.description = needs.description || DESCRIPTION_PLACEHOLDER_RE.test(all[zone] || '') || DESCRIPTION_PLACEHOLDER_RE.test(fs[zone] || '') || DESCRIPTION_PLACEHOLDER_RE.test(lb[zone] || '');
            needs.rawCamera = needs.rawCamera || RAW_CAMERA_PLACEHOLDER_RE.test(all[zone] || '') || RAW_CAMERA_PLACEHOLDER_RE.test(fs[zone] || '') || RAW_CAMERA_PLACEHOLDER_RE.test(lb[zone] || '');
            needs.exif = needs.exif || EXIF_PLACEHOLDER_RE.test(all[zone] || '') || EXIF_PLACEHOLDER_RE.test(fs[zone] || '') || EXIF_PLACEHOLDER_RE.test(lb[zone] || '');
            needs.filename = needs.filename || FILENAME_PLACEHOLDER_RE.test(all[zone] || '') || FILENAME_PLACEHOLDER_RE.test(fs[zone] || '') || FILENAME_PLACEHOLDER_RE.test(lb[zone] || '');
        }
        var caption = zoneFormats.galleryCaption || '';
        if (caption) {
            needs.description = needs.description || DESCRIPTION_PLACEHOLDER_RE.test(caption);
            needs.rawCamera = needs.rawCamera || RAW_CAMERA_PLACEHOLDER_RE.test(caption);
            needs.exif = needs.exif || EXIF_PLACEHOLDER_RE.test(caption);
            needs.filename = needs.filename || FILENAME_PLACEHOLDER_RE.test(caption);
        }
        return needs;
    }

    /**
     * Build the individual photo page URL from the album URL and media ID.
     */
    function buildPhotoPageUrl(albumUrl, mediaId) {
        if (!albumUrl || !mediaId) {
            return '';
        }
        var match = albumUrl.match(/\/share\/([^?]+)\?key=([^&"]+)/);
        if (!match) {
            return '';
        }
        return 'https://photos.google.com/share/' + match[1] + '/photo/' + mediaId + '?key=' + match[2];
    }

    /**
     * URL that opens one item (photo or video) in its source service, for open="item"
     * and {open-item}. Google: the item's page in the shared album. iCloud
     * (photos.icloud.com/shared/album/<id> links): the item in Apple's public album
     * viewer, which works without signing in. Old iCloud links and anything else
     * unknown fall back to the album itself.
     */
    function buildItemSourceUrl(albumUrl, mediaId) {
        if (!albumUrl) {
            return '';
        }
        var icloud = albumUrl.match(/^https?:\/\/(?:www\.|photos\.)?icloud\.com\/shared\/album\/([A-Za-z0-9_-]+)/i);
        if (icloud) {
            return mediaId
                ? 'https://photos.icloud.com/shared/album/' + icloud[1] + '/#/i,' + encodeURIComponent(mediaId) + '/'
                : albumUrl;
        }
        if (/^https?:\/\/(?:www\.|photos\.)?icloud\.com\//i.test(albumUrl)) {
            return albumUrl;
        }
        return buildPhotoPageUrl(albumUrl, mediaId) || albumUrl;
    }

    /**
     * Where an open button or {open-item} / {open-album} leads, and its default label.
     *
     * @param {string} albumUrl Album URL.
     * @param {string} target   'album' or 'item'.
     * @param {Object} photo    Current item (may be null for 'album').
     * @return {{href: string, label: string}}
     */
    function resolveOpenLink(albumUrl, target, photo) {
        if (!albumUrl) {
            return { href: '', label: '' };
        }
        if (target === 'item' && photo) {
            var href = buildItemSourceUrl(albumUrl, photo.id || '');
            if (href && href !== albumUrl) {
                return { href: href, label: itemLinkLabel(albumUrl, photo.type === 'video') };
            }
        }
        return { href: albumUrl, label: albumLinkLabel(albumUrl, true) };
    }

    /**
     * Open target of a context: '' (inline), 'lightbox-' or 'fullscreen-'.
     */
    function openTargetFor($container, prefix) {
        return $container.attr('data-' + prefix + 'open-target') === 'item' ? 'item' : 'album';
    }

    /**
     * Custom tooltip of an open or download button in a context, or ''.
     */
    function buttonTooltipFor($container, prefix, name) {
        return $container.attr('data-' + prefix + name + '-tooltip') || '';
    }

    /**
     * Context prefix of a container right now: 'lightbox-', 'fullscreen-' or ''.
     */
    function currentButtonContext($container) {
        if (isLightboxPresentationActive($container[0])) {
            return 'lightbox-';
        }
        if ($container.hasClass('jzsa-is-fullscreen') || $container.hasClass('jzsa-pseudo-fullscreen')) {
            return 'fullscreen-';
        }
        return '';
    }

    /**
     * Markup of an inline open button on a gallery thumbnail or carousel slide.
     *
     * @param {jQuery} $container Album container.
     * @param {Object} photo      The item of that thumbnail or slide.
     * @param {string} classes    CSS classes.
     * @param {boolean} withTitle Whether the default label also goes into title.
     * @return {string}
     */
    function inlineOpenButtonHtml($container, photo, classes, withTitle) {
        var albumUrl = $container.attr('data-album-url') || '';
        var link = resolveOpenLink(albumUrl, openTargetFor($container, ''), photo);
        if (!link.href) {
            return '';
        }
        var tooltip = buttonTooltipFor($container, '', 'open');
        var title = tooltip || (withTitle ? (link.href === albumUrl ? albumLinkLabel(albumUrl, false) : link.label) : '');
        return '<a href="' + jzsaEscapeAttr(link.href) + '" target="_blank" rel="noopener noreferrer" class="' + classes + '"' +
            (title ? ' title="' + jzsaEscapeAttr(title) + '"' : '') +
            ' tabindex="0" aria-label="' + jzsaEscapeAttr(tooltip || link.label) + '"></a>';
    }

    /**
     * Point the container-level open button at the current item (or the album) and
     * apply the tooltips of the current context. Called on slide and viewer changes.
     */
    function refreshOpenDownloadButtons($container, photo) {
        var prefix = currentButtonContext($container);
        var $open = $container.children('.swiper-button-external-link');
        if ($open.length) {
            var link = resolveOpenLink($container.attr('data-album-url') || '', openTargetFor($container, prefix), photo);
            var openTip = buttonTooltipFor($container, prefix, 'open');
            $open.attr('href', link.href)
                .attr('title', openTip || (link.href === ($container.attr('data-album-url') || '') ? albumLinkLabel(link.href, false) : link.label))
                .attr('aria-label', openTip || link.label);
        }
        var $download = $container.children('.swiper-button-download');
        if ($download.length) {
            var downloadTip = buttonTooltipFor($container, prefix, 'download') || jzsaI18n('downloadCurrentMedia');
            $download.attr('title', downloadTip);
        }
    }

    // ── ACTIVITY (activity="…"): comment and reaction counts per item ─────────
    // The counts come from one AJAX request per album (jzsa_activity), so a page
    // cached for hours still shows fresh counts. Gallery and carousel tiles each get
    // their own control; slider and viewer get one control for the shown item.

    var _activityRequests = {};

    /**
     * Activity settings of a context ('', 'lightbox-' or 'fullscreen-'), or null when off.
     */
    function activitySettingsFor($container, prefix) {
        var raw = $container.attr('data-' + prefix + 'activity');
        if (!raw) {
            return null;
        }
        var words = raw.split(/\s+/);
        return {
            place: words[0] || 'bottom-left',
            show: words[1] || 'counts',
            which: words[2] || 'all',
            visibility: words[3] || 'always',
            tooltip: $container.attr('data-' + prefix + 'activity-tooltip') || ''
        };
    }

    function hasAnyActivity($container) {
        return !!($container.attr('data-activity') || $container.attr('data-lightbox-activity') || $container.attr('data-fullscreen-activity'));
    }

    /**
     * Counts of one album: { id: [comments, reactions] }, from one shared request.
     */
    function loadActivityCounts(albumUrl) {
        if (_activityRequests[albumUrl]) {
            return _activityRequests[albumUrl];
        }
        var deferred = $.Deferred();
        _activityRequests[albumUrl] = deferred.promise();
        if (!albumUrl || typeof jzsaAjax === 'undefined' || !jzsaAjax.ajaxUrl) {
            deferred.resolve({});
            return _activityRequests[albumUrl];
        }

        function ask() {
            $.ajax({
                url: jzsaAjax.ajaxUrl,
                type: 'GET',
                dataType: 'json',
                timeout: 20000,
                data: { action: 'jzsa_activity', album: albumUrl }
            }).done(function(response) {
                deferred.resolve(response && response.success && response.data && response.data.counts ? response.data.counts : {});
            }).fail(function() {
                deferred.resolve({});
            });
        }

        // An iCloud album's early request for its photo URLs (render_media_prefetch_script)
        // brings cached counts along; ask separately only when it did not.
        var prefetched = window.jzsaMediaPrefetch || {};
        var early = null;
        Object.keys(prefetched).forEach(function(key) {
            var entry = prefetched[key];
            if (!early && key.indexOf(albumUrl + '|') === 0 && entry && entry.a && entry.p && typeof entry.p.then === 'function') {
                early = entry;
            }
        });
        if (!early) {
            ask();
            return _activityRequests[albumUrl];
        }
        early.p.then(function(response) {
            var counts = response && response.success && response.data ? response.data.activity : null;
            if (counts && typeof counts === 'object') {
                deferred.resolve(counts);
            } else {
                ask();
            }
        }).then(null, ask);
        return _activityRequests[albumUrl];
    }

    var ACTIVITY_COMMENT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
    var ACTIVITY_COMMENT_FILLED_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 5h16v11H9l-5 4z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
    var ACTIVITY_HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.1 1.7-1.9 3.2-3.1 5.3-3.1 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" fill="currentColor"/></svg>';

    /**
     * Markup of one activity control, or '' when it should not show.
     *
     * @param {jQuery} $container Album container (for the album URL).
     * @param {Object} settings   activitySettingsFor() result.
     * @param {Object} photo      The item.
     * @param {Object} counts     All counts of the album.
     * @param {string} classes    Extra classes (where it sits).
     */
    function activityControlHtml($container, settings, photo, counts, classes) {
        if (!settings || !photo || !photo.id) {
            return '';
        }
        var entry = counts && counts[photo.id] ? counts[photo.id] : null;
        var comments = entry ? (parseInt(entry[0], 10) || 0) : 0;
        var reactions = entry ? entry[1] : 0;
        var hasReactions = reactions === true || (typeof reactions === 'number' && reactions > 0);
        var active = comments > 0 || hasReactions;
        if (!active && settings.which === 'active') {
            return '';
        }
        var withCounts = settings.show === 'counts';
        var parts = '';
        if (comments > 0 || !active) {
            // A filled bubble says that comments exist, an outlined one that none do yet.
			parts += '<span class="jzsa-activity-comments' + (comments > 0 ? ' jzsa-activity-comments--filled' : '') + '">' + (comments > 0 ? ACTIVITY_COMMENT_FILLED_SVG : ACTIVITY_COMMENT_SVG) +
                (withCounts && comments > 0 ? '<span class="jzsa-activity-count">' + comments + '</span>' : '') + '</span>';
        }
        if (hasReactions) {
            parts += '<span class="jzsa-activity-reactions">' + ACTIVITY_HEART_SVG +
                (withCounts && typeof reactions === 'number' ? '<span class="jzsa-activity-count">' + reactions + '</span>' : '') + '</span>';
        }
        var albumUrl = $container.attr('data-album-url') || '';
        var href = buildItemSourceUrl(albumUrl, photo.id);
        if (!href) {
            return '';
        }
        var isICloud = /^https?:\/\/(?:www\.|photos\.)?icloud\.com\//i.test(albumUrl);
        var label = settings.tooltip || jzsaI18n(isICloud ? 'activityICloudPhotos' : 'activityGooglePhotos');
        return '<a class="jzsa-activity ' + classes + ' jzsa-activity-at-' + settings.place +
            (settings.visibility === 'hover' ? ' jzsa-activity-hover' : '') +
            (active ? ' jzsa-activity-active' : ' jzsa-activity-empty') +
            '" href="' + jzsaEscapeAttr(href) + '" target="_blank" rel="noopener noreferrer" title="' + jzsaEscapeAttr(label) +
            '" aria-label="' + jzsaEscapeAttr(label) + '">' + parts + '</a>';
    }

    /**
     * Gallery and carousel tiles: one control per tile (inline settings only).
     * Re-applied whenever tiles are (re)built, so paging and progressive loading keep it.
     */
    function setupTileActivity($container) {
        var settings = activitySettingsFor($container, '');
        if (!settings) {
            return;
        }
        var isGallery = $container.hasClass('jzsa-gallery-album') || ($container.attr('data-mode') || '') === 'gallery';
        // Only gallery tiles have captions; elsewhere caption places fall back to the default.
        if (!isGallery && settings.place.indexOf('caption-') === 0) {
            settings.place = 'bottom-left';
        }
        var counts = null;
        var scheduled = false;

        function decorate() {
            scheduled = false;
            if (!counts) {
                return;
            }
            var $tiles = isGallery
                ? $container.find('.jzsa-gallery-item')
                : $container.find('.swiper-slide[data-carousel-photo-index]');
            $tiles.each(function() {
                var $tile = $(this);
                var index = isGallery
                    ? parseInt($tile.find('img[data-index], [data-index]').first().attr('data-index'), 10)
                    : parseInt($tile.attr('data-carousel-photo-index'), 10);
                if (isNaN(index)) {
                    return;
                }
                var key = String(index);
                if ($tile.attr('data-jzsa-activity') === key) {
                    return;
                }
                var photo = getContainerPhoto($container, index);
                var inCaption = settings.place.indexOf('caption-') === 0;
                var html = activityControlHtml($container, settings, photo, counts, inCaption ? 'jzsa-activity-caption' : 'jzsa-activity-tile');
                $tile.attr('data-jzsa-activity', key);
                if (!inCaption) {
                    $tile.children('.jzsa-activity').remove();
                    if (html) {
                        $tile.append(html);
                    }
                    return;
                }
                var $cell = $tile.closest('.jzsa-gallery-cell');
                if (!$cell.length) {
                    return;
                }
                $cell.find('.jzsa-activity').remove();
                if (!html) {
                    return;
                }
                var $caption = $cell.children('.jzsa-gallery-caption');
                if (!$caption.length) {
                    $caption = $('<figcaption class="jzsa-gallery-caption jzsa-activity-only-caption"></figcaption>').appendTo($cell);
                }
                if (settings.place === 'caption-start') {
                    $caption.prepend(html);
                } else {
                    $caption.append(html);
                }
            });
            if (!isGallery) {
                realignActivity($container);
            }
        }

        function schedule() {
            if (!scheduled) {
                scheduled = true;
                setTimeout(decorate, 50);
            }
        }

        loadActivityCounts($container.attr('data-album-url') || '').done(function(result) {
            counts = result || {};
            decorate();
        });
        if (!isGallery) {
            watchActivityLayout($container);
        }
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(function(mutations) {
                for (var i = 0; i < mutations.length; i++) {
                    var target = mutations[i].target;
                    if (!target.closest || !target.closest('.jzsa-activity')) {
                        schedule();
                        return;
                    }
                }
            }).observe($container[0], { childList: true, subtree: true });
        }
    }

    /**
     * Slider and viewer: one control for the shown item, following slide and viewer changes.
     */
    function setupContainerActivity($container, swiper, mode) {
        if (!hasAnyActivity($container)) {
            return;
        }
        var counts = null;

        function refresh() {
            $container.children('.jzsa-activity').remove();
            if (!counts) {
                return;
            }
            var prefix = currentButtonContext($container);
            // Inline carousel tiles carry their own controls.
            if (prefix === '' && mode === 'carousel') {
                return;
            }
            var settings = activitySettingsFor($container, prefix);
            if (!settings) {
                return;
            }
            if (settings.place.indexOf('caption-') === 0) {
                settings.place = 'bottom-left';
            }
            var photo = getContainerPhoto($container, getSwiperPhotoIndex(swiper));
            var html = activityControlHtml($container, settings, photo, counts, 'jzsa-activity-container');
            if (html) {
                $container.append(html);
                realignActivity($container);
            }
        }

        loadActivityCounts($container.attr('data-album-url') || '').done(function(result) {
            counts = result || {};
            refresh();
        });
        swiper.on('slideChange', refresh);
        swiper.on('slideChangeTransitionEnd', refresh);
        $container.on('jzsa:fullscreen-state', refresh);
        watchActivityLayout($container);
    }

    var _clearColorCache = {};

    /**
     * Whether a CSS color is fully transparent ("transparent", rgba(…, 0), #0000…).
     *
     * @param {string} value CSS color.
     * @return {boolean}
     */
    function isClearColor(value) {
        value = $.trim(value || '');
        if (!value) {
            return false;
        }
        if (Object.prototype.hasOwnProperty.call(_clearColorCache, value)) {
            return _clearColorCache[value];
        }
        var clear = false;
        if (/^(transparent|none)$/i.test(value)) {
            clear = true;
        } else if (document.body) {
            var probe = document.createElement('span');
            probe.style.color = value;
            if (probe.style.color) {
                document.body.appendChild(probe);
                var match = window.getComputedStyle(probe).color.match(/rgba?\(([^)]+)\)/);
                document.body.removeChild(probe);
                var parts = match ? match[1].split(/[\s,\/]+/).filter(Boolean) : [];
                clear = parts.length === 4 && parseFloat(parts[3]) === 0;
            }
        }
        _clearColorCache[value] = clear;
        return clear;
    }

    /**
     * Mark an album whose info background is transparent: its pills (activity,
     * video length, counter) are then invisible, so their padding is dropped and
     * they move close to the edges (see "Transparent info background" in the CSS).
     *
     * @param {Element} element Album container.
     */
    function syncInfoBackgroundClear(element) {
        if (!element || !element.classList) {
            return;
        }
        var value = window.getComputedStyle(element).getPropertyValue('--jzsa-info-background-color');
        element.classList.toggle('jzsa-info-bg-clear', isClearColor(value));
    }

    /**
     * Slider, carousel and viewer: a bottom-left or bottom-right pill sits on the
     * row of the counter (the bottom info box), whatever the shape of the photo or
     * video. When the two would touch, the pill drops its numbers; when even the
     * icons do not fit, it moves above the counter. Without a visible counter, or
     * while a video shows its control bar, the stylesheet places the pill.
     *
     * @param {Element} pill The .jzsa-activity element.
     */
    function alignActivityToCounter(pill) {
        var GAP = 6;
        pill.style.bottom = '';
        pill.classList.remove('jzsa-activity-compact');
        if (!/\bjzsa-activity-at-bottom-(left|right)\b/.test(pill.className)) {
            return;
        }
        var host = pill.parentElement;
        if (!host || !pill.getBoundingClientRect().height) {
            return;
        }
        var hostRect = host.getBoundingClientRect();
        var candidates = [];
        if (pill.classList.contains('jzsa-activity-container')) {
            if (host.classList.contains('jzsa-video-playing')) {
                return;
            }
            candidates = $(host).children('.swiper-pagination').get();
        } else if (host.classList.contains('swiper-slide')) {
            if (host.querySelector('.plyr:not(.plyr--stopped)')) {
                return;
            }
            candidates = $(host).find('.jzsa-carousel-tile-info-box').get();
        }
        var counter = null;
        var counterRect = null;
        for (var i = 0; i < candidates.length; i++) {
            var rect = candidates[i].getBoundingClientRect();
            var style = window.getComputedStyle(candidates[i]);
            // A counter that only faded out with the controls still holds the row.
            if (!rect.height || style.display === 'none' || style.visibility === 'hidden') {
                continue;
            }
            // The lowest box in the bottom half is the counter's row.
            if (rect.top < hostRect.top + hostRect.height / 2) {
                continue;
            }
            if (!counterRect || rect.bottom > counterRect.bottom) {
                counter = candidates[i];
                counterRect = rect;
            }
        }
        if (!counter) {
            return;
        }

        var normalRect = pill.getBoundingClientRect();
        pill.classList.add('jzsa-activity-compact');
        var compactRect = pill.getBoundingClientRect();
        pill.classList.remove('jzsa-activity-compact');
        var plan = window.JZSALayoutEngine.computeActivityLayout({
            host: hostRect, counter: counterRect, normal: normalRect, compact: compactRect, gap: GAP
        });
        if (plan.status !== 'ok') {
            return;
        }
        pill.classList.toggle('jzsa-activity-compact', plan.variant === 'compact');
        pill.style.bottom = plan.bottom + 'px';
    }

    function realignActivity($container) {
        $container.find('.jzsa-activity-container, .swiper-slide > .jzsa-activity-tile').each(function() {
            alignActivityToCounter(this);
        });
    }

    /**
     * Re-align the pills when the layout or the counter changes: resize, slide
     * change, viewer and fullscreen switches, video play and stop.
     */
    function watchActivityLayout($container) {
        if ($container.data('jzsaActivityLayout')) {
            return;
        }
        $container.data('jzsaActivityLayout', true);
        var pending = false;
        function schedule() {
            if (pending) {
                return;
            }
            pending = true;
            (window.requestAnimationFrame || setTimeout)(function() {
                pending = false;
                realignActivity($container);
            });
        }
        $(window).on('resize', schedule);
        $container.on('jzsa:fullscreen-state jzsa:video-stopped', schedule);
        if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(schedule).observe($container[0]);
        }
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(function(mutations) {
                for (var i = 0; i < mutations.length; i++) {
                    var target = mutations[i].target;
                    var element = target.nodeType === 1 ? target : target.parentElement;
                    if (!element || !element.closest || !element.closest('.jzsa-activity')) {
                        schedule();
                        return;
                    }
                }
            }).observe($container[0], { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });
        }
    }

    /**
     * After EXIF arrives for a photo, merge into the allPhotos array and
     * trigger a container-level info box refresh.
     */
    function applyExifToPhoto(mediaId, exifData, $container, photoIndex) {
        if (!exifData) {
            return;
        }

        var photos = getContainerPhotos($container);
        var localIndex = findPhotoLocalIndex(photos, photoIndex);
        if (localIndex >= 0) {
            var p = photos[localIndex];
            var changed = false;
            var fields = ['description', 'camera', 'camera_make', 'camera_model', 'aperture', 'shutter', 'focal', 'iso', 'filename'];
            for (var f = 0; f < fields.length; f++) {
                if (exifData[fields[f]]) {
                    p[fields[f]] = exifData[fields[f]];
                    changed = true;
                }
            }
            var derivedCamera = buildCameraDisplayName(p.camera_make, p.camera_model);
            if (derivedCamera && p.camera !== derivedCamera) {
                p.camera = derivedCamera;
                changed = true;
            }
            if (changed) {
                replaceContainerPhotoByGlobalIndex($container, photoIndex, p);
                // Trigger container-level info box refresh.
                // Info boxes are container-level (not per-slide), so we
                // fire a custom event that updateAllInfoBoxes listens on.
                $container.trigger('jzsa:exif-update');
            }
        }
    }

    function addExifWaiter(mediaId, $container, photoIndex) {
        if (!mediaId || !$container || !$container.length) {
            return;
        }

        if (!exifWaiters[mediaId]) {
            exifWaiters[mediaId] = [];
        }

        exifWaiters[mediaId].push({
            $container: $container,
            photoIndex: photoIndex
        });

        if (!exifLoadingTimers[mediaId]) {
            exifLoadingTimers[mediaId] = window.setTimeout(function() {
                delete exifLoadingTimers[mediaId];
                if (!isPhotoMetaPending(mediaId)) {
                    return;
                }
                var waiters = exifWaiters[mediaId] || [];
                for (var i = 0; i < waiters.length; i++) {
                    waiters[i].$container.trigger('jzsa:exif-update');
                }
            }, PHOTO_META_LOADING_DELAY_MS);
        }
    }

    function flushExifWaiters(mediaId, exifData) {
        var waiters = exifWaiters[mediaId] || [];
        delete exifWaiters[mediaId];

        if (exifLoadingTimers[mediaId]) {
            clearTimeout(exifLoadingTimers[mediaId]);
            delete exifLoadingTimers[mediaId];
        }

        for (var i = 0; i < waiters.length; i++) {
            if (exifData) {
                applyExifToPhoto(mediaId, exifData, waiters[i].$container, waiters[i].photoIndex);
            }
            waiters[i].$container.trigger('jzsa:exif-update');
        }
    }

    function processExifQueue() {
        while (exifPrefetchActive < EXIF_PREFETCH_WORKERS && exifQueue.length) {
            var item = exifQueue.shift();
            delete exifQueued[item.mediaId];
            if (exifCache[item.mediaId] || exifInFlight[item.mediaId]) {
                if (exifCache[item.mediaId]) {
                    flushExifWaiters(item.mediaId, exifCache[item.mediaId]);
                }
                continue;
            }

            if (!item.photoUrl) {
                continue;
            }

            exifPrefetchActive++;
            exifInFlight[item.mediaId] = true;

            (function(queueItem) {
                $.ajax({
                    url: jzsaAjax.ajaxUrl,
                    type: 'POST',
                    data: {
                        action: 'jzsa_fetch_photo_meta',
                        nonce: jzsaAjax.photoMetaNonce,
                        photo_url: queueItem.photoUrl,
                        media_url: queueItem.mediaUrl,
                        media_type: queueItem.mediaType,
                        need_description: queueItem.needDescription ? 'true' : 'false',
                        need_exif: queueItem.needExif ? 'true' : 'false',
                        need_filename: queueItem.needFilename ? 'true' : 'false'
                    }
                }).done(function(response) {
                    if (response && response.success && response.data) {
                        exifCache[queueItem.mediaId] = $.extend({}, exifCache[queueItem.mediaId] || {}, response.data);
                        if (exifCache[queueItem.mediaId]) {
                            var derivedCamera = buildCameraDisplayName(
                                exifCache[queueItem.mediaId].camera_make,
                                exifCache[queueItem.mediaId].camera_model
                            );
                            if (derivedCamera) {
                                exifCache[queueItem.mediaId].camera = derivedCamera;
                            }
                        }
                        flushExifWaiters(queueItem.mediaId, response.data);
                    }
                }).always(function() {
                    if (exifCache[queueItem.mediaId]) {
                        flushExifWaiters(queueItem.mediaId, exifCache[queueItem.mediaId]);
                    }
                    delete exifInFlight[queueItem.mediaId];
                    exifPrefetchActive = Math.max(0, exifPrefetchActive - 1);
                    processExifQueue();
                });
            })(item);
        }
    }

    /**
     * Schedule Wave 2 metadata prefetch for all photos in a container.
     * Only runs if zone format strings reference delayed photo-page placeholders.
     *
     * @param {jQuery} $container Gallery/album container.
     * @param {Object} zoneFormats  { inline: {...}, fullscreen: {...} }
     */
    function scheduleExifPrefetch($container, zoneFormats) {
        var metaNeeds = getPhotoMetaNeeds(zoneFormats);
        if (!metaNeeds.description && !metaNeeds.exif && !metaNeeds.filename) {
            return;
        }
        if (typeof jzsaAjax === 'undefined' || !jzsaAjax.photoMetaNonce) {
            return;
        }

        var albumUrl = $container.attr('data-album-url') || '';
        if (!albumUrl) {
            return;
        }

        var photosJson = $container.attr('data-all-photos');
        if (!photosJson) {
            return;
        }

        try {
            var photos = JSON.parse(photosJson);
            for (var i = 0; i < photos.length; i++) {
                var p = photos[i];
                var photoGlobalIndex = getPhotoGlobalIndex(p, i);
                var cachedMeta = exifCache[p.id] || {};
                var needsExifForPhoto = metaNeeds.exif && (
                    (!p.camera && !cachedMeta.camera) ||
                    (!p.camera_make && !cachedMeta.camera_make) ||
                    (!p.camera_model && !cachedMeta.camera_model) ||
                    (!p.aperture && !cachedMeta.aperture) ||
                    (!p.shutter && !cachedMeta.shutter) ||
                    (!p.focal && !cachedMeta.focal) ||
                    (!p.iso && !cachedMeta.iso)
                );
                var needsRawCameraForPhoto = metaNeeds.rawCamera && (
                    (!p.camera_make && !cachedMeta.camera_make) ||
                    (!p.camera_model && !cachedMeta.camera_model)
                );
                var needsDescriptionForPhoto = metaNeeds.description && !p.description && !cachedMeta.description;
                var needsFilenameForPhoto = metaNeeds.filename && !p.filename && !cachedMeta.filename;

                if (exifCache[p.id]) {
                    (function(mediaId, cachedMeta, containerEl, photoIndex) {
                        window.setTimeout(function() {
                            applyExifToPhoto(mediaId, cachedMeta, containerEl, photoIndex);
                        }, 0);
                    })(p.id, exifCache[p.id], $container, photoGlobalIndex);
                }

                if (!p.id || (!needsExifForPhoto && !needsRawCameraForPhoto && !needsDescriptionForPhoto && !needsFilenameForPhoto)) {
                    continue;
                }

                addExifWaiter(p.id, $container, photoGlobalIndex);

                if (exifQueued[p.id] || exifInFlight[p.id]) {
                    continue;
                }
                var photoUrl = buildPhotoPageUrl(albumUrl, p.id);
                if (!photoUrl) {
                    delete exifWaiters[p.id];
                    continue;
                }
                exifQueued[p.id] = true;
                exifQueue.push({
                    mediaId: p.id,
                    photoUrl: photoUrl,
                    mediaUrl: p.type === 'video' ? (p.video || '') : (p.full || p.preview || ''),
                    mediaType: p.type === 'video' ? 'video' : 'photo',
                    needDescription: needsDescriptionForPhoto,
                    needExif: needsExifForPhoto || needsRawCameraForPhoto || needsDescriptionForPhoto,
                    needFilename: needsFilenameForPhoto
                });
            }
        } catch (e) { /* ignore parse errors */ }

        if (!exifQueue.length || exifPrefetchScheduled) {
            return;
        }
        exifPrefetchScheduled = true;

        var schedule = window.requestIdleCallback || function(cb) { setTimeout(cb, 500); };
        schedule(function() {
            exifPrefetchScheduled = false;
            processExifQueue();
        });
    }

    function getSwiperPhotoIndex(swiper) {
        if (!swiper) {
            return 0;
        }

        if (
            swiper.slides &&
            typeof swiper.activeIndex === 'number' &&
            swiper.activeIndex >= 0 &&
            swiper.slides[swiper.activeIndex]
        ) {
            var globalIndexAttr = $(swiper.slides[swiper.activeIndex]).attr('data-jzsa-global-index');
            var parsedGlobalIndex = parseInt(globalIndexAttr, 10);
            if (!isNaN(parsedGlobalIndex) && parsedGlobalIndex >= 0) {
                return parsedGlobalIndex;
            }

            var realIndexAttr = $(swiper.slides[swiper.activeIndex]).attr('data-swiper-slide-index');
            var parsedRealIndex = parseInt(realIndexAttr, 10);
            if (!isNaN(parsedRealIndex) && parsedRealIndex >= 0) {
                return parsedRealIndex;
            }
        }

        if (typeof swiper.realIndex === 'number' && !isNaN(swiper.realIndex)) {
            return swiper.realIndex;
        }

        if (typeof swiper.activeIndex === 'number' && swiper.activeIndex >= 0) {
            return swiper.activeIndex;
        }

        return 0;
    }

    function getContainerPhoto($container, photoIndex) {
        return getContainerPhotoByGlobalIndex($container, photoIndex);
    }

    // Returns {item, items} strings for the container-level pagination pill.
    // In carousel mode, {item} may be a range like "16-17" when multiple slides are visible.
    function buildItemPlaceholders(mode, swiper, current, total) {
        if (mode === 'carousel') {
            var slidesPerView = swiper.params.slidesPerView || 1;
            var realIndex = getSwiperPhotoIndex(swiper);
            var visible = [];
            var maxVisible = Math.min(slidesPerView, total);
            for (var i = 0; i < maxVisible; i++) {
                var idx = realIndex + i;
                if (idx >= total) {
                    idx = swiper.params.loop ? idx % total : -1;
                }
                if (idx >= 0) {
                    visible.push(idx + 1);
                }
            }
            var itemStr = visible.length <= 1
                ? String(visible[0] || current)
                : visible[0] + '-' + visible[visible.length - 1];
            return { item: itemStr, items: String(total) };
        }

        return { item: String(current), items: String(total) };
    }

    // Returns {item, items} strings for a single photo at a 0-based index.
    function buildSinglePhotoItemPlaceholders(index, total) {
        var safeIndex = typeof index === 'number' && index >= 0 ? index + 1 : 1;
        return { item: String(safeIndex), items: String(total) };
    }

    function renderInfoFormat(format, photo, context) {
        if (shouldShowPhotoMetaLoading(format, photo)) {
            return getPhotoMetaLoadingText();
        }
        return resolveInfoPlaceholders(format, photo, context);
    }

    function refreshSwiperInfoBottom(swiper) {
        if (!swiper || swiper.destroyed || !swiper.pagination) {
            return;
        }
        if (typeof swiper.pagination.render === 'function') {
            swiper.pagination.render();
        }
        if (typeof swiper.pagination.update === 'function') {
            swiper.pagination.update();
        }
    }

    function resolveCarouselTileInfo(photo, zoneFormats, context) {
        if (!zoneFormats) {
            return {};
        }

        var info = {};
        for (var i = 0; i < SAFE_INFO_TOP_ORDER.length; i++) {
            info[SAFE_INFO_TOP_ORDER[i]] = resolveInfoPlaceholders(getInfoZoneFormat(zoneFormats, SAFE_INFO_TOP_ORDER[i], false), photo, context);
        }
        for (var j = 0; j < SAFE_INFO_BOTTOM_ORDER.length; j++) {
            info[SAFE_INFO_BOTTOM_ORDER[j]] = resolveInfoPlaceholders(getInfoZoneFormat(zoneFormats, SAFE_INFO_BOTTOM_ORDER[j], false), photo, context);
        }
        info['info-bottom'] = resolveInfoPlaceholders(getInfoZoneFormat(zoneFormats, 'info-bottom', false), photo, context);
        return info;
    }

    function buildCarouselTileInfoHtml(photo, zoneFormats, context) {
        if (!zoneFormats) {
            return '';
        }

        var tileInfo = resolveCarouselTileInfo(photo, zoneFormats, context);
        var html = '';

        function buildZoneBox(zone) {
            var format = getInfoZoneFormat(zoneFormats, zone, false);
            if (!format) {
                return '';
            }
            var text = tileInfo[zone] || '';
            return '<div class="jzsa-info-box jzsa-' + zone + ' jzsa-carousel-tile-info-box"' +
                ' data-jzsa-layout-role="' + layoutRoleForInfoZone(zone) + '"' +
                (text ? '' : ' style="display:none"') + '>' +
                escapeHtml(text) + '</div>';
        }

        var topHtml = '';
        for (var i = 0; i < SAFE_INFO_TOP_ORDER.length; i++) {
            topHtml += buildZoneBox(SAFE_INFO_TOP_ORDER[i]);
        }
        if (topHtml) {
            html += '<div class="jzsa-info-stack jzsa-info-stack-top jzsa-carousel-tile-info-stack">' + topHtml + '</div>';
        }

        // info-bottom is emitted as a standalone element so it can stay
        // pinned at the tile bottom independently of the  stack.
        var bottomSideHtml = '';
        for (var j = 0; j < SAFE_INFO_BOTTOM_ORDER.length; j++) {
            bottomSideHtml += buildZoneBox(SAFE_INFO_BOTTOM_ORDER[j]);
        }
        if (bottomSideHtml) {
            html += '<div class="jzsa-info-stack jzsa-info-stack-bottom jzsa-carousel-tile-info-stack">' + bottomSideHtml + '</div>';
        }
        html += buildZoneBox('info-bottom');

        return html;
    }

    // Helper: Build slides HTML structure (for photo/video array)
    function buildSlidesHtml(photos, options) {
        var config = options || {};
        var useLazyHints = !!config.lazyHints;
        var eagerIndex = typeof config.eagerIndex === 'number' ? config.eagerIndex : 0;
        var mode = config.mode || '';
        var showCarouselTileFullscreenButtons = !!config.showCarouselTileFullscreenButtons;
        var showCarouselTileLinkButtons = !!config.showCarouselTileLinkButtons;
        var showCarouselTileDownloadButtons = !!config.showCarouselTileDownloadButtons;
        var carouselLightboxEnabled = !!config.carouselLightboxEnabled;
        var carouselFsEnabled = !!config.carouselFsEnabled;
        var carouselDualExpand = carouselLightboxEnabled && carouselFsEnabled;
        var carouselAlbumUrl = config.carouselAlbumUrl || '';
        var $carouselContainer = config.carouselContainer || $();
        var carouselZoneFormats = config.carouselZoneFormats || null;
        var carouselTotalCount = parseInt(config.carouselTotalCount, 10) || photos.length || 0;
        var carouselAlbumTitle = config.carouselAlbumTitle || '';
        var deferSrc = typeof config.deferSrc === 'function' ? !!config.deferSrc() : !!config.deferSrc;
        var html = '';
        photos.forEach(function(photo, index) {
            var globalIndex = getPhotoGlobalIndex(photo, index);
            var isVideo = photo.type === 'video';
            var tileOverlayButtons = '';
            var tileInfoHtml = '';
            if (mode === 'carousel') {
                var showTileLink = showCarouselTileLinkButtons && !!carouselAlbumUrl;
                var showTileDownload = showCarouselTileDownloadButtons;
                var hiddenTileDownload = !showTileDownload && infoFormatsUseDownload($carouselContainer[0]);
                if (showCarouselTileFullscreenButtons) {
                    if (carouselDualExpand) {
                        tileOverlayButtons +=
                            '<button class="swiper-button-lightbox jzsa-gallery-thumb-fs-btn jzsa-carousel-slide-overlay-btn" type="button" ' +
                            'aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('openMediaLightbox', index + 1)) + '"></button>';
                        tileOverlayButtons +=
                            '<button class="swiper-button-fullscreen jzsa-gallery-thumb-fs-btn jzsa-carousel-slide-overlay-btn jzsa-carousel-slide-fs-btn" type="button" ' +
                            'aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('openMediaFullscreen', index + 1)) + '"></button>';
                    } else {
                        var tileClass = carouselLightboxEnabled ? 'swiper-button-lightbox' : 'swiper-button-fullscreen';
                        var tileAriaKey = carouselLightboxEnabled ? 'openMediaLightbox' : 'openMediaFullscreen';
                        tileOverlayButtons +=
                            '<button class="' + tileClass + ' jzsa-gallery-thumb-fs-btn jzsa-carousel-slide-overlay-btn jzsa-carousel-slide-fs-btn" type="button" ' +
                            'aria-label="' + jzsaEscapeAttr(jzsaFormatI18n(tileAriaKey, index + 1)) + '"></button>';
                    }
                }
                if (showTileLink) {
                    tileOverlayButtons += inlineOpenButtonHtml($carouselContainer, photo,
                        'swiper-button-external-link jzsa-carousel-slide-overlay-btn jzsa-carousel-slide-link-btn jzsa-carousel-slide-left-primary', true);
                }
                if (showTileDownload || hiddenTileDownload) {
                    var downloadUrl = isVideo
                        ? (photo.video || photo.full || photo.preview || '')
                        : (photo.full || photo.preview || '');
                    var downloadPosClass = showTileLink ? 'jzsa-carousel-slide-left-secondary' : 'jzsa-carousel-slide-left-primary';
                    tileOverlayButtons +=
                        '<button class="swiper-button-download jzsa-carousel-slide-overlay-btn jzsa-carousel-slide-download-btn ' + downloadPosClass + (showTileDownload ? '' : ' jzsa-download-proxy') + '" type="button"' + (showTileDownload ? '' : ' tabindex="-1"') + ' data-download-url="' + downloadUrl + '" data-download-type="' + (isVideo ? 'video' : 'photo') + '" data-download-index="' + (globalIndex + 1) + '" title="' + jzsaEscapeAttr(buttonTooltipFor($carouselContainer, '', 'download') || jzsaI18n('downloadCurrentMedia')) + '" aria-label="' + jzsaEscapeAttr(buttonTooltipFor($carouselContainer, '', 'download') || jzsaFormatI18n('downloadMedia', globalIndex + 1)) + '"></button>';
                }

                tileInfoHtml = buildCarouselTileInfoHtml(photo, carouselZoneFormats, $.extend(
                    buildSinglePhotoItemPlaceholders(globalIndex, carouselTotalCount),
                    { albumTitle: carouselAlbumTitle }
                ));
            }

            // Build alt text from filename when available.
            var altText = photo.filename
                ? photo.filename.replace(/\.[^.]+$/, '')
                : 'Photo';
            if (isVideo) {
                var posterUrl = photo.preview || photo.full || '';
                // Like the photos' loading="lazy": a poster loads only near the shown slide,
                // so a viewer that is never opened loads none.
                var lazyPoster = useLazyHints || deferSrc;
                html += '<div class="swiper-slide jzsa-slide-video" data-media-type="video" data-carousel-photo-index="' + globalIndex + '" data-jzsa-global-index="' + globalIndex + '">' +
                    buildVideoHtml({
                        src: photo.video,
                        poster: lazyPoster ? '' : directMediaUrl(posterUrl),
                        lazyPoster: lazyPoster ? posterUrl : '',
                        mediaIndex: globalIndex,
                        duration: photo.duration,
                        width: photo.width,
                        height: photo.height
                    }) +
                    tileInfoHtml +
                    tileOverlayButtons +
                    '</div>';
            } else {
                // Photo format: object with preview and full URLs
                var baseUrl = photo.preview || photo.full;
                var previewUrl = directMediaUrl(baseUrl);
                var fullUrl = photo.full;
                var loadingAttr = '';
                if (useLazyHints) {
                    loadingAttr = ' loading="' + (index === eagerIndex ? 'eager' : 'lazy') + '" decoding="async"';
                }

                // A gallery's hidden viewer built while the gallery still waits for its direct
                // URLs gets them with the tiles (releaseDeferredGalleryMedia); a stable URL here
                // would cost a WordPress start per slide just when the site is busiest.
                var srcAttr = deferSrc ? 'data-jzsa-src' : 'src';
                html += '<div class="swiper-slide" data-carousel-photo-index="' + globalIndex + '" data-jzsa-global-index="' + globalIndex + '">' +
                    '<div class="swiper-zoom-container">' +
                    '<img ' + srcAttr + '="' + (deferSrc ? baseUrl : previewUrl) + '" ' +
                    (baseUrl !== fullUrl ? 'data-full-src="' + fullUrl + '" ' : '') +
                    'alt="' + escapeHtml(altText) + '" class="jzsa-progressive-image"' + loadingAttr + ' decoding="async" referrerpolicy="no-referrer" />' +
                    '</div>' +
                    tileInfoHtml +
                    tileOverlayButtons +
                    '</div>';
            }
        });
        return html;
    }

    function updateCarouselTileInfoBoxes($container, swiper, zoneFormats) {
        if (!$container || !$container.length || !swiper) {
            return;
        }
        if ($container.attr('data-mode') !== 'carousel') {
            return;
        }
        if ($container.hasClass('jzsa-is-fullscreen') || $container.hasClass('jzsa-pseudo-fullscreen')) {
            return;
        }

        var photosJson = $container.attr('data-all-photos');
        var photos = [];
        var total = getContainerTotalCount($container);
        if (photosJson) {
            try {
                photos = JSON.parse(photosJson);
            } catch (e) {}
        }
        var albumTitle = $container.attr('data-album-title') || '';
        var allInfoZones = SAFE_INFO_TOP_ORDER.concat(SAFE_INFO_BOTTOM_ORDER);
        $container.find('.swiper-slide').each(function() {
            var $slide = $(this);
            var photoIndex = parseInt($slide.attr('data-swiper-slide-index'), 10);
            if (isNaN(photoIndex) || photoIndex < 0) {
                photoIndex = parseInt($slide.attr('data-carousel-photo-index'), 10);
            }
            if (isNaN(photoIndex) || photoIndex < 0) {
                return;
            }

            var photo = getContainerPhoto($container, photoIndex);
            $slide.find('.jzsa-carousel-tile-info-box').each(function() {
                var $box = $(this);
                var zone = '';
                for (var i = 0; i < allInfoZones.length; i++) {
                    if ($box.hasClass('jzsa-' + allInfoZones[i])) {
                        zone = allInfoZones[i];
                        break;
                    }
                }
                if (!zone) {
                    return;
                }
                var fmt = getInfoZoneFormat(zoneFormats, zone, false);
                var text = shouldShowPhotoMetaLoading(fmt, photo)
                    ? getPhotoMetaLoadingText()
                    : resolveInfoPlaceholders(fmt, photo,
                        $.extend(buildSinglePhotoItemPlaceholders(photoIndex, total), { albumTitle: albumTitle })
                    );
                $box.text(text).toggle(text !== '');
            });
        });

    }

    /**
     * Resolve the gallery-caption text for one tile.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {Object} photo      Photo data.
     * @param {number} index      Global photo index.
     * @return {?string} null when captions are off, '' while metadata is still loading or empty.
     */
    function resolveGalleryCaption($container, photo, index) {
        var format = $container.attr('data-gallery-caption') || '';
        if (!format) {
            return null;
        }
        if (shouldShowPhotoMetaLoading(format, photo)) {
            return '';
        }
        return resolveInfoPlaceholders(format, photo,
            $.extend(buildSinglePhotoItemPlaceholders(index, getContainerTotalCount($container)), {
                albumTitle: $container.attr('data-album-title') || ''
            })
        );
    }

    /**
     * Pass gallery-caption-gap to CSS as --jzsa-gallery-caption-gap.
     *
     * @param {jQuery} $container Gallery album element.
     */
    function setGalleryCaptionGap($container) {
        var gap = parseInt($container.attr('data-gallery-caption-gap'), 10);
        if (!isNaN(gap) && gap >= 0 && $container[0] && $container[0].style) {
            $container[0].style.setProperty('--jzsa-gallery-caption-gap', gap + 'px');
        }
    }

    /**
     * Wrap a gallery tile in a figure with its caption below, when gallery-caption is set.
     *
     * The tile itself stays unchanged, so overlays and buttons keep their position
     * on the image; the caption sits under it in normal page flow.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {string} tileHtml   Markup of the .jzsa-gallery-item tile.
     * @param {Object} photo      Photo data.
     * @param {number} index      Global photo index.
     * @param {string} cellStyle  Optional inline style for the figure.
     * @return {string}
     */
    function wrapGalleryTileWithCaption($container, tileHtml, photo, index, cellStyle) {
        var text = resolveGalleryCaption($container, photo, index);
        if (text === null) {
            return tileHtml;
        }
        return '<figure class="jzsa-gallery-cell" data-index="' + index + '"' + (cellStyle ? ' style="' + cellStyle + '"' : '') + '>' +
            tileHtml +
            '<figcaption class="jzsa-gallery-caption"' + (text === '' ? ' hidden' : '') + '>' + escapeHtml(text) + '</figcaption>' +
        '</figure>';
    }

    function updateGalleryThumbnailInfoBoxes($container) {
        if (!$container || !$container.length || $container.attr('data-mode') !== 'gallery') {
            return;
        }

        var photosJson = $container.attr('data-all-photos');
        var photos = [];
        var total = getContainerTotalCount($container);
        if (photosJson) {
            try {
                photos = JSON.parse(photosJson);
            } catch (e) {}
        }
        var albumTitle = $container.attr('data-album-title') || '';
        var allInfoZones = SAFE_INFO_TOP_ORDER.concat(GALLERY_INFO_BOTTOM_ORDER);

        $container.find('.jzsa-gallery-item, .jzsa-gallery-item-video').each(function() {
            var $item = $(this);
            var photoIndex = parseInt($item.attr('data-index'), 10);
            if (isNaN(photoIndex) || photoIndex < 0) {
                return;
            }

            var photo = getContainerPhoto($container, photoIndex);
            $item.find('.jzsa-info-box').each(function() {
                var $box = $(this);
                var inlineFmt = '';
                for (var i = 0; i < allInfoZones.length; i++) {
                    if ($box.hasClass('jzsa-' + allInfoZones[i])) {
                        inlineFmt = $container.attr('data-' + allInfoZones[i]) || '';
                        break;
                    }
                }
                var text = shouldShowPhotoMetaLoading(inlineFmt, photo)
                    ? getPhotoMetaLoadingText()
                    : resolveInfoPlaceholders(inlineFmt, photo,
                        $.extend(buildSinglePhotoItemPlaceholders(photoIndex, total), { albumTitle: albumTitle })
                    );
                $box.text(text).toggle(text !== '');
            });
        });

        $container.find('.jzsa-gallery-cell').each(function() {
            var $cell = $(this);
            var cellIndex = parseInt($cell.attr('data-index'), 10);
            if (isNaN(cellIndex) || cellIndex < 0) {
                return;
            }
            var captionText = resolveGalleryCaption($container, getContainerPhoto($container, cellIndex), cellIndex) || '';
            var $caption = $cell.children('.jzsa-gallery-caption');
            $caption.text(captionText);
            $caption.prop('hidden', captionText === '');
        });

    }

    // Helper: Build loading overlay markup.
    function buildLoaderHtml(text, slowText) {
        var label = text || 'Loading content...';
        var longWaitLabel = slowText || 'This is taking longer than usual...';
        return '' +
            '<div class="jzsa-loader" role="status" aria-live="polite" aria-atomic="true" aria-label="' + escapeHtml(label) + '" data-loader-default-text="' + escapeHtml(label) + '" data-loader-slow-text="' + escapeHtml(longWaitLabel) + '">' +
                '<div class="jzsa-loader-inner">' +
                    '<div class="jzsa-loader-spinner"></div>' +
                    '<div class="jzsa-loader-text" aria-hidden="true">' + escapeHtml(label) + '</div>' +
                '</div>' +
            '</div>';
    }

    function clearLoaderTimers($container) {
        if (!$container || !$container.length) {
            return;
        }

        var showTimer = $container.data('jzsaLoaderTextShowTimer');
        var slowTimer = $container.data('jzsaLoaderSlowTextTimer');

        if (showTimer) {
            window.clearTimeout(showTimer);
            $container.removeData('jzsaLoaderTextShowTimer');
        }

        if (slowTimer) {
            window.clearTimeout(slowTimer);
            $container.removeData('jzsaLoaderSlowTextTimer');
        }
    }

    function resetLoaderState($container) {
        if (!$container || !$container.length) {
            return;
        }

        clearLoaderTimers($container);

        var $loader = $container.children('.jzsa-loader').first();
        if (!$loader.length) {
            return;
        }

        var defaultText = $loader.attr('data-loader-default-text') || 'Loading content...';
        $loader
            .removeClass('jzsa-loader-text-visible jzsa-loader-text-slow')
            .attr('aria-label', defaultText);
        $loader.find('.jzsa-loader-text').text(defaultText);
    }

    function activateLoaderState($container, text, slowText) {
        if (!$container || !$container.length) {
            return;
        }

        var defaultText = text || 'Loading content...';
        var longWaitText = slowText || 'This is taking longer than usual...';
        var $loader = $container.children('.jzsa-loader').first();

        if (!$loader.length) {
            $container.append(buildLoaderHtml(defaultText, longWaitText));
            $loader = $container.children('.jzsa-loader').first();
        }

        $loader
            .attr('data-loader-default-text', defaultText)
            .attr('data-loader-slow-text', longWaitText);

        resetLoaderState($container);

        var showTimer = window.setTimeout(function() {
            var $activeLoader = $container.children('.jzsa-loader').first();
            if (!$activeLoader.length) {
                return;
            }

            $activeLoader
                .removeClass('jzsa-loader-text-slow')
                .addClass('jzsa-loader-text-visible')
                .attr('aria-label', defaultText);
            $activeLoader.find('.jzsa-loader-text').text(defaultText);
        }, LOADER_TEXT_SHOW_DELAY_MS);

        var slowTimer = window.setTimeout(function() {
            var $activeLoader = $container.children('.jzsa-loader').first();
            if (!$activeLoader.length) {
                return;
            }

            $activeLoader
                .addClass('jzsa-loader-text-visible jzsa-loader-text-slow')
                .attr('aria-label', longWaitText);
            $activeLoader.find('.jzsa-loader-text').text(longWaitText);
        }, LOADER_SLOW_MESSAGE_DELAY_MS);

        $container.data('jzsaLoaderTextShowTimer', showTimer);
        $container.data('jzsaLoaderSlowTextTimer', slowTimer);
    }

    // Helper: Intro fade for gallery container so content appears progressively.
    function triggerGalleryIntroFade($container) {
        if (!$container || !$container.length) {
            return;
        }

        var existingTimer = $container.data('jzsaIntroFadeTimer');
        if (existingTimer) {
            window.clearTimeout(existingTimer);
        }

        $container
            .removeClass('jzsa-content-intro-visible')
            .addClass('jzsa-content-intro');

        var introTimer = window.setTimeout(function() {
            $container.addClass('jzsa-content-intro-visible');
            $container.removeData('jzsaIntroFadeTimer');
        }, 20);

        $container.data('jzsaIntroFadeTimer', introTimer);
    }

    // Helper: Update video control auto-hide behavior for current and future playback.
    function applyVideoControlsAutohideSetting($container, autohide) {
        var hideControls = !!autohide;
        $container.attr('data-video-controls-autohide', hideControls ? 'true' : 'false');

        // Best effort: update existing Plyr instances in-place.
        $container.find('video.jzsa-video-player').each(function() {
            var plyrRef = this._jzsaPlyr;
            if (!plyrRef) {
                return;
            }
            if (plyrRef.config) {
                plyrRef.config.hideControls = hideControls;
            }
            if (plyrRef.options) {
                plyrRef.options.hideControls = hideControls;
            }
        });
    }

    // Helper: Apply inline/fullscreen display overrides that have sibling params.
    function applyFullscreenDisplayOverrides(containerElement, swiper, params, fullscreenActive) {
        if (!containerElement || !params) {
            return;
        }

        var $container = $(containerElement);
        var useFullscreen = !!fullscreenActive;

        var showNavigation = useFullscreen ? params.fullscreenShowNavigation : params.showNavigation;
        var controlsColor = useFullscreen ? params.fullscreenControlsColor : params.controlsColor;
        var videoControlsColor = useFullscreen ? params.fullscreenVideoControlsColor : params.videoControlsColor;
        var videoControlsAutohide = useFullscreen ? params.fullscreenVideoControlsAutohide : params.videoControlsAutohide;
        var infoFontSize = useFullscreen ? params.fullscreenInfoFontSize : params.infoFontSize;
        var infoFontFamily = useFullscreen ? params.fullscreenInfoFontFamily : params.infoFontFamily;
        var infoFontColor = useFullscreen ? params.fullscreenInfoFontColor : params.infoFontColor;
        var infoBackgroundColor = useFullscreen ? params.fullscreenInfoBackgroundColor : params.infoBackgroundColor;
        var fullscreenDisplayMaxWidth = params.fullscreenDisplayMaxWidth;
        var fullscreenDisplayMaxHeight = params.fullscreenDisplayMaxHeight;
        var hasFullscreenDisplayLimits = useFullscreen && (
            (typeof fullscreenDisplayMaxWidth === 'number' && fullscreenDisplayMaxWidth > 0) ||
            (typeof fullscreenDisplayMaxHeight === 'number' && fullscreenDisplayMaxHeight > 0)
        );

        $container.attr('data-show-navigation', showNavigation ? 'true' : 'false');
        $container.attr('data-has-fullscreen-display-limits', hasFullscreenDisplayLimits ? 'true' : 'false');

        if (controlsColor) {
            containerElement.style.setProperty('--jzsa-controls-color', controlsColor);
            applyControlsColorToIcons('#' + (params.galleryId || $container.attr('id')), controlsColor);
        } else {
            containerElement.style.removeProperty('--jzsa-controls-color');
        }

        if (videoControlsColor) {
            containerElement.style.setProperty('--jzsa-video-controls-color', videoControlsColor);
        } else {
            containerElement.style.removeProperty('--jzsa-video-controls-color');
        }

        if (infoFontSize > 0) {
            containerElement.style.setProperty('--jzsa-info-font-size', infoFontSize + 'px');
        } else {
            containerElement.style.removeProperty('--jzsa-info-font-size');
        }

        if (infoFontFamily) {
            containerElement.style.setProperty('--jzsa-info-font-family', infoFontFamily);
        } else {
            containerElement.style.removeProperty('--jzsa-info-font-family');
        }

        if (infoFontColor) {
            containerElement.style.setProperty('--jzsa-info-font-color', infoFontColor);
        } else {
            containerElement.style.removeProperty('--jzsa-info-font-color');
        }
        if (infoBackgroundColor) {
            containerElement.style.setProperty('--jzsa-info-background-color', infoBackgroundColor);
        } else {
            containerElement.style.removeProperty('--jzsa-info-background-color');
        }
        syncInfoBackgroundClear(containerElement);

        if (hasFullscreenDisplayLimits && typeof fullscreenDisplayMaxWidth === 'number' && fullscreenDisplayMaxWidth > 0) {
            containerElement.style.setProperty('--jzsa-fullscreen-display-max-width', fullscreenDisplayMaxWidth + 'px');
        } else {
            containerElement.style.removeProperty('--jzsa-fullscreen-display-max-width');
        }

        if (hasFullscreenDisplayLimits && typeof fullscreenDisplayMaxHeight === 'number' && fullscreenDisplayMaxHeight > 0) {
            containerElement.style.setProperty('--jzsa-fullscreen-display-max-height', fullscreenDisplayMaxHeight + 'px');
        } else {
            containerElement.style.removeProperty('--jzsa-fullscreen-display-max-height');
        }
        if (useFullscreen && typeof params.fullscreenCornerRadius === 'number' && params.fullscreenCornerRadius >= 0) {
            containerElement.style.setProperty('--jzsa-fullscreen-corner-radius', params.fullscreenCornerRadius + 'px');
        } else {
            containerElement.style.removeProperty('--jzsa-fullscreen-corner-radius');
        }

        var activeBottomCenterFormat = useFullscreen
            ? (isLightboxPresentationActive(containerElement)
                ? ($container.attr('data-lightbox-info-bottom') || $container.attr('data-info-bottom') || '')
                : ($container.attr('data-fullscreen-info-bottom') || $container.attr('data-info-bottom') || ''))
            : ($container.attr('data-info-bottom') || '');
        $container.attr('data-has-active-bottom-center', activeBottomCenterFormat ? 'true' : 'false');

        applyVideoControlsAutohideSetting($container, videoControlsAutohide);

        params.slideshowAutoresume = useFullscreen ? params.fullscreenSlideshowAutoresume : params.inlineSlideshowAutoresume;

        if (swiper && swiper.pagination) {
            if (typeof swiper.pagination.render === 'function') {
                swiper.pagination.render();
            }
            if (typeof swiper.pagination.update === 'function') {
                swiper.pagination.update();
            }
        }
    }

    // Helper: Apply fullscreen slideshow settings immediately (for Android compatibility)
    function applyFullscreenAutoplaySettings(swiper, params) {
        // Only run this workaround on Android devices where fullscreenchange events
        // are known to be unreliable.
		if (params.fullscreenSlideshow === 'disabled' || !isAndroid()) {
			return;
		}

		jzsaDebug('🔍 Applying fullscreen autoplay settings immediately (Android workaround)');

        // Stop current autoplay if running
        if (swiper.autoplay && swiper.autoplay.running) {
            swiper.autoplay.stop();
        }

        // Update autoplay delay for fullscreen mode
			var newDelay = params.fullscreenSlideshowDelay * MILLISECONDS_PER_SECOND;
			jzsaDebug('🔍 Setting fullscreen autoplay delay to:', newDelay, 'ms (', params.fullscreenSlideshowDelay, 's)');

        // Update both params and the active autoplay object
        swiper.params.autoplay.delay = newDelay;
        if (swiper.autoplay) {
            swiper.autoplay.delay = newDelay;
        }

        // Start fullscreen autoplay after a short delay to ensure fullscreen is active
        setTimeout(function() {
				if (params.fullscreenSlideshow === 'auto' && swiper.autoplay) {
					params.slideshowPausedByInteraction = false;
					swiper.autoplay.start();
					jzsaDebug('▶️  Fullscreen autoplay started immediately (delay: ' + params.fullscreenSlideshowDelay + 's)');
				}
        }, 100);

        // ANDROID WORKAROUND: Some Android browsers don't fire fullscreen change events reliably.
        // Poll for fullscreen state and apply settings if events don't fire within 300ms
			var fullscreenCheckTimeout = setTimeout(function() {
				var nowFullscreen = isFullscreen();

				if (nowFullscreen && params.fullscreenSlideshow !== 'disabled') {
					jzsaDebug('⚠️  Fullscreen change event did not fire - applying settings via fallback (Android workaround)');

                // Ensure settings are applied
                if (swiper.autoplay && swiper.autoplay.running) {
                    swiper.autoplay.stop();
                }

                var newDelay = params.fullscreenSlideshowDelay * MILLISECONDS_PER_SECOND;
                swiper.params.autoplay.delay = newDelay;
                if (swiper.autoplay) {
                    swiper.autoplay.delay = newDelay;
                }

					if (params.fullscreenSlideshow === 'auto') {
						params.slideshowPausedByInteraction = false;
						swiper.autoplay.start();
						jzsaDebug('▶️  Fullscreen autoplay started via fallback (delay: ' + params.fullscreenSlideshowDelay + 's)');
					}
            }
        }, 300);

        // Clear the timeout if fullscreen change event fires (it will handle the settings)
        var clearFallback = function() {
            clearTimeout(fullscreenCheckTimeout);
            document.removeEventListener('fullscreenchange', clearFallback);
            document.removeEventListener('webkitfullscreenchange', clearFallback);
            document.removeEventListener('mozfullscreenchange', clearFallback);
            document.removeEventListener('MSFullscreenChange', clearFallback);
        };
        document.addEventListener('fullscreenchange', clearFallback);
        document.addEventListener('webkitfullscreenchange', clearFallback);
        document.addEventListener('mozfullscreenchange', clearFallback);
        document.addEventListener('MSFullscreenChange', clearFallback);
    }

    // Helper: Handle fullscreen change events
    function handleFullscreenChange(containerElement, swiper, params) {
        // Only handle fullscreen changes for THIS gallery
        var fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement ||
                               document.mozFullScreenElement || document.msFullscreenElement;
        var isPseudoFullscreen = $(containerElement).hasClass('jzsa-pseudo-fullscreen');
        var isContainerFullscreen = fullscreenElement === containerElement || isPseudoFullscreen;

        if (isContainerFullscreen) {
				// Entering fullscreen - switch to fullscreen autoplay settings
				var logPrefix = params.browserPrefix ? ' (' + params.browserPrefix + ')' : '';
				jzsaDebug('🔍 Fullscreen entered for gallery' + logPrefix + ':', params.galleryId);
            if (!params._fullscreenActive) {
                swiper._jzsaKeyboardOwnerBeforeFullscreen = keyboardOwnerGalleryId;
            }
            claimGalleryKeyboardOwner(containerElement.id);
            params._fullscreenActive = true;
            if (swiper && swiper._jzsaExpandedMosaicController) {
                swiper._jzsaExpandedMosaicController.useFullscreen();
            }

            // In carousel mode, switch layout to a single slide in fullscreen
            // while keeping the preview in multi-slide carousel mode.
            if (params.mode === 'carousel') {
                if (params.originalSlidesPerView == null) {
                    params.originalSlidesPerView = swiper.params.slidesPerView;
                    params.originalBreakpoints = swiper.params.breakpoints;
                    params.originalCenteredSlides = swiper.params.centeredSlides;
                }
                swiper.params.slidesPerView = 1;
                swiper.params.centeredSlides = true;
                swiper.params.breakpoints = undefined;
                swiper.update();
            }

            // Add fullscreen class for CSS styling
            $(containerElement).addClass('jzsa-is-fullscreen');
            applyFullscreenDisplayOverrides(containerElement, swiper, params, true);
            // Native fullscreen changes do not pass through toggleFullscreen(),
            // so publish the viewer-state change after the class is in place.
            $(containerElement).trigger('jzsa:viewer-state', [true]);

            // Apply fullscreen background color if set
            var fsBgColor = $(containerElement).attr('data-fullscreen-background-color');
            if (fsBgColor && !isPseudoFullscreen) {
                params._originalBgColor = containerElement.style.getPropertyValue('--gallery-bg-color');
                containerElement.style.setProperty('--gallery-bg-color', fsBgColor);
            }

            if (!params.browserPrefix) {
                // Only log detailed debug info for standard API (avoid log spam)
                // console.log('🔍 fullscreenSlideshow:', params.fullscreenSlideshow);
                // console.log('🔍 fullscreenSlideshowDelay:', params.fullscreenSlideshowDelay);
            }

            if (params.fullscreenSlideshow !== 'disabled') {
                // Stop current autoplay if running
                if (swiper.autoplay && swiper.autoplay.running) {
                    swiper.autoplay.stop();
                }
                // Update autoplay delay for fullscreen mode
                var newDelay = params.fullscreenSlideshowDelay * MILLISECONDS_PER_SECOND;

			if (!params.browserPrefix) {
				jzsaDebug('🔍 Setting fullscreen autoplay delay to:', newDelay, 'ms (', params.fullscreenSlideshowDelay, 's)');
			}

                // Update both params and the active autoplay object
                swiper.params.autoplay.delay = newDelay;
				if (swiper.autoplay) {
					swiper.autoplay.delay = newDelay;
				}

				if (!params.browserPrefix) {
					jzsaDebug('🔍 swiper.params.autoplay.delay is now:', swiper.params.autoplay.delay);
					jzsaDebug('🔍 swiper.autoplay.delay is now:', swiper.autoplay ? swiper.autoplay.delay : 'N/A');
				}

	                // Start fullscreen autoplay in 'auto' mode on entry, even if a
	                // previous inline/lightbox interaction left a stale pause flag.
					if (params.fullscreenSlideshow === 'auto') {
						params.slideshowPausedByInteraction = false;
						clearCountdownRing($(containerElement));
						swiper.autoplay.start();
						jzsaDebug('▶️  Fullscreen autoplay started (delay: ' + params.fullscreenSlideshowDelay + 's' + logPrefix + ')');
					}
	            }
        } else if (!fullscreenElement && swiper && params._fullscreenActive) {
				// Exiting fullscreen (this gallery was in fullscreen before) - switch back to normal autoplay settings
				var logPrefix = params.browserPrefix ? ' (' + params.browserPrefix + ')' : '';
				jzsaDebug('🔍 Fullscreen exited for gallery' + logPrefix + ':', params.galleryId);

            // Exit via Esc/browser chrome does not go through toggleFullscreen().
            // Ensure video playback is stopped consistently on fullscreen exit.
            rememberPlayingViewerVideo(containerElement);
            noteAlbumViewerSwitch(containerElement, false);
            stopVideosIn(document, true);

            // In carousel mode, restore the original multi-slide layout
            // but keep the same logical photo index the user was viewing in
            // fullscreen. We must capture the realIndex *before* changing
            // slidesPerView/breakpoints, because Swiper may adjust indices when
            // layout changes.
            if (params.mode === 'carousel' && params.originalSlidesPerView != null) {
                var targetIndex = (typeof swiper.realIndex === 'number') ? swiper.realIndex : swiper.activeIndex;

                swiper.params.slidesPerView = params.originalSlidesPerView;
                swiper.params.centeredSlides = params.originalCenteredSlides;
                swiper.params.breakpoints = params.originalBreakpoints;
                swiper.update();

                if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
                    swiper.slideToLoop(targetIndex, 0, false);
                } else {
                    swiper.slideTo(targetIndex, 0, false);
                }
            }

            // Attempt to auto-correct WordPress tile width if iOS Safari/WebKit
            // leaves it in a broken state after fullscreen. We compare the parent LI
            // width with the gallery container width and, if they differ
            // significantly, clamp the LI to match the gallery width.
            // Only apply this workaround on iOS devices (Safari and WebKit-based
            // browsers like Chrome on iOS all use the same engine).
            if (!isIosDevice()) {
                // Remove any stale no-scroll class even on non-iOS, just in case.
                $('html, body').removeClass('jzsa-no-scroll');
            }

            // Poll a few times shortly after exiting fullscreen so we can
            // correct the width almost immediately after the buggy layout
            // kicks in (old iOS sometimes applies it with a delay).
            (function () {
                var attempts = 0;
                var maxAttempts = 6; // ~6 * 120ms ≈ 720ms total
                var interval = 120;

                function tryFix() {
                    attempts++;
                    try {
                        if (!isIosDevice()) {
                            return;
                        }

                        var $container = $(containerElement);
                        var liEl = $container.closest('li')[0];
                        if (!liEl || !containerElement || !containerElement.getBoundingClientRect) {
                            return;
                        }

                        var galleryRect = containerElement.getBoundingClientRect();
                        var liRect = liEl.getBoundingClientRect();

                        if (!galleryRect || !liRect) {
                            return;
                        }

                        var gw = galleryRect.width;
                        var lw = liRect.width;

                        // Only adjust if we have sane numbers and the LI is much
                        // narrower than the gallery (e.g. 35px vs 267px).
						if (gw > 0 && lw > 0 && Math.abs(lw - gw) > 20) {
							jzsaDebug('[JZSA LAYOUT FIX] correcting LI width for', params.galleryId, 'from', lw, 'to', gw, 'on attempt', attempts);
							liEl.style.width = gw + 'px';
                            return; // stop polling once fixed
                        }
					} catch (e) {
						jzsaDebug('[JZSA LAYOUT FIX ERROR]', e);
					}

                    if (attempts < maxAttempts) {
                        setTimeout(tryFix, interval);
                    }
                }

                setTimeout(tryFix, interval);
            })();

            // When the user entered native fullscreen from within the lightbox,
            // exit should land back in the lightbox, not inline.
            var isReturningToLightbox = $(containerElement).hasClass('jzsa-lightbox-active');

            // Restore original background color.
            // Skip for lightbox return; the lightbox manages the bg itself.
            if (!isReturningToLightbox && params._originalBgColor !== undefined) {
                if (params._originalBgColor) {
                    containerElement.style.setProperty('--gallery-bg-color', params._originalBgColor);
                } else {
                    containerElement.style.removeProperty('--gallery-bg-color');
                }
            }
            delete params._originalBgColor;

            $(containerElement).removeClass('jzsa-fullscreen-waiting');

            if (!isReturningToLightbox) {
                // Standard exit: remove fs class, revert display overrides, restore scroll.
                $(containerElement).removeClass('jzsa-is-fullscreen');
                applyFullscreenDisplayOverrides(containerElement, swiper, params, false);
                clearCountdownRing($(containerElement));
                notifyGalleryOnFullscreenExit(containerElement, swiper);
            } else {
                // Back in lightbox: keep jzsa-is-fullscreen (lightbox uses it),
                // re-apply lightbox display settings, skip scroll restore.
                var lightboxDisplayParams = swiper && swiper._jzsaLightboxDisplayParams;
                applyFullscreenDisplayOverrides(
                    containerElement,
                    swiper,
                    lightboxDisplayParams || params,
                    true
                );
                clearCountdownRing($(containerElement));
            }
            $(containerElement).trigger('jzsa:viewer-state', [isReturningToLightbox]);

            params.slideshowPausedByInteraction = false;

            if (isReturningToLightbox) {
                if (swiper && swiper._jzsaExpandedMosaicController) {
                    swiper._jzsaExpandedMosaicController.useLightbox();
                }
                // Restore lightbox slideshow after returning from native fullscreen.
                if (swiper.autoplay && swiper.autoplay.running) {
                    swiper.autoplay.stop();
                }
                if (params.lightboxSlideshow !== 'disabled') {
                    var lbDelay = params.lightboxSlideshowDelay * MILLISECONDS_PER_SECOND;
                    swiper.params.autoplay.delay = lbDelay;
                    if (swiper.autoplay) {
                        swiper.autoplay.delay = lbDelay;
                    }
                    if (params.lightboxSlideshow === 'auto') {
                        swiper.autoplay.start();
                    }
                }
            } else if (params.slideshow === 'auto') {
                // Stop current autoplay if running
                if (swiper.autoplay && swiper.autoplay.running) {
                    swiper.autoplay.stop();
                }
                // Restore normal autoplay delay
                var normalDelay = params.slideshowDelay * MILLISECONDS_PER_SECOND;
                swiper.params.autoplay.delay = normalDelay;
                if (swiper.autoplay) {
                    swiper.autoplay.delay = normalDelay;
                }
                // Start normal autoplay
                swiper.autoplay.start();
                // console.log('▶️  Normal autoplay restored (delay: ' + params.slideshowDelay + 's' + logPrefix + ')');
	            } else if (swiper.autoplay && swiper.autoplay.running) {
	                // Stop autoplay if inline slideshow is not 'auto'
	                swiper.autoplay.stop();
	                // console.log('⏸️  Autoplay stopped (not auto in normal mode' + logPrefix + ')');
	            }
            var keyboardOwnerBeforeFullscreen = swiper._jzsaKeyboardOwnerBeforeFullscreen;
            delete swiper._jzsaKeyboardOwnerBeforeFullscreen;
            if (isReturningToLightbox) {
                claimGalleryKeyboardOwner(containerElement.id);
            } else if (keyboardOwnerBeforeFullscreen && keyboardOwnerBeforeFullscreen !== containerElement.id) {
                restoreGalleryKeyboardOwner(keyboardOwnerBeforeFullscreen);
            } else if ($(containerElement).is(':visible')) {
                claimGalleryKeyboardOwner(containerElement.id);
            } else {
                restoreGalleryKeyboardOwner(null);
            }
            params._fullscreenActive = false;
	        }
	    }

    // Helper: Show countdown ring on the play/pause button (appears after 5s delay)
    var COUNTDOWN_RING_DELAY_MS = 5000;

    function showCountdownRing($el, durationSeconds) {
        var $btn = $el.find('.swiper-button-play-pause');
        $btn.find('.jzsa-countdown-ring').remove();
        clearTimeout($el.data('jzsa-countdown-show-timer'));
        $el.addClass('jzsa-slideshow-interrupted');
        $el.removeClass('jzsa-countdown-ring-visible');

        var ns = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('class', 'jzsa-countdown-ring');
        svg.setAttribute('viewBox', '0 0 22 22');
        var circle = document.createElementNS(ns, 'circle');
        circle.setAttribute('cx', '11');
        circle.setAttribute('cy', '11');
        circle.setAttribute('r', '9');
        circle.style.animationDuration = durationSeconds + 's';
        svg.appendChild(circle);
        $btn.append(svg);

        // Fade in after delay
        var showTimer = setTimeout(function() {
            $el.addClass('jzsa-countdown-ring-visible');
            $(svg).addClass('jzsa-visible');
        }, COUNTDOWN_RING_DELAY_MS);
        $el.data('jzsa-countdown-show-timer', showTimer);
    }

    // Helper: Remove countdown ring from the play/pause button
    function clearCountdownRing($el) {
        clearTimeout($el.data('jzsa-countdown-show-timer'));
        $el.removeClass('jzsa-slideshow-interrupted');
        $el.removeClass('jzsa-countdown-ring-visible');
        $el.find('.swiper-button-play-pause .jzsa-countdown-ring').remove();
    }

    // Helper: Pause slideshow on user interaction
    function pauseAutoplayOnInteraction(swiper, params) {
        // Act when autoplay is running OR already interrupted (to reset the countdown)
        if (swiper.autoplay && (swiper.autoplay.running || params.slideshowPausedByInteraction)) {
            if (swiper.autoplay.running) {
                swiper.autoplay.stop();
                jzsaDebug('⏸️  Autoplay paused by user interaction');
            } else {
                jzsaDebug('⏸️  Autoresume countdown reset by user interaction');
            }
            params.slideshowPausedByInteraction = true;

            // Clear any existing inactivity timer
            if (params.inactivityTimer) {
                clearTimeout(params.inactivityTimer);
            }

            // Set inactivity timer to resume autoplay after configured timeout
            if (params.slideshowAutoresume !== 'disabled') {
                var timeoutMs = (params.slideshowAutoresume || 30) * 1000;
                showCountdownRing($(swiper.el), params.slideshowAutoresume || 30);
                params.inactivityTimer = setTimeout(function() {
                    if (params.slideshowPausedByInteraction && swiper.autoplay && !swiper.autoplay.running) {
                        jzsaDebug('▶️  Resuming autoplay after ' + (params.slideshowAutoresume || 30) + ' seconds of inactivity');
                        params.slideshowPausedByInteraction = false;
                        clearCountdownRing($(swiper.el));
                        swiper.autoplay.start();
                    }
                }, timeoutMs);
            }
        }
    }


    // Interruption state must be the one object the rest of the slideshow code reads
    // (resume on Lightbox close, hover resume, autoresume timer); a separate copy left the
    // countdown ring on screen while the slideshow was already running again.
    function sharedSlideshowState(swiper, fallback) {
        return (swiper && swiper._jzsaFullscreenParams) || fallback;
    }

    // Helper: Setup fullscreen button
    function setupFullscreenButton(swiper, $container, params) {
        if (params && params.interactionLock) {
            return;
        }

        // Dedicated lightbox button - opens the lightbox overlay directly.
        $container.find('.swiper-button-lightbox').on('click', function(e) {
            e.stopPropagation();
            // For carousel per-tile lightbox buttons, navigate to the exact clicked tile first.
            if (params.mode === 'carousel' && $(this).hasClass('jzsa-gallery-thumb-fs-btn')) {
                var $clickedSlide = $(this).closest('.swiper-slide');
                if ($clickedSlide.length) {
                    var realIndexAttr = $clickedSlide.attr('data-swiper-slide-index');
                    var realIndex = realIndexAttr != null ? parseInt(realIndexAttr, 10) : NaN;
                    if (!isNaN(realIndex) && realIndex >= 0) {
                        if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
                            swiper.slideToLoop(realIndex, 0, false);
                        } else {
                            swiper.slideTo(realIndex, 0, false);
                        }
                    }
                }
            }
            toggleLightbox($container[0], params.showHintsOnLightbox);
        });

        var $fullscreenBtn = $container.find('.swiper-button-fullscreen');
		$fullscreenBtn.on('click', function(e) {
			e.stopPropagation();

			// Check if we're entering or exiting fullscreen
			var isCurrentlyFullscreen = isFullscreen();

			if (!isCurrentlyFullscreen) {
				// In carousel mode, navigate to the exact clicked tile first.
				if (params.mode === 'carousel') {
					var $clickedSlide = $(e.target).closest('.swiper-slide');
					if ($clickedSlide.length) {
						var realIndexAttr = $clickedSlide.attr('data-swiper-slide-index');
						var realIndex = realIndexAttr != null ? parseInt(realIndexAttr, 10) : NaN;
						if (!isNaN(realIndex) && realIndex >= 0) {
							if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
								swiper.slideToLoop(realIndex, 0, false);
							} else {
								swiper.slideTo(realIndex, 0, false);
							}
						}
					}
					}

				// About to enter fullscreen - apply fullscreen autoplay settings immediately (Android workaround)
				jzsaDebug('🔍 Fullscreen button clicked - entering fullscreen');
                applyFullscreenAutoplaySettings(swiper, {
                    fullscreenSlideshow: params.fullscreenSlideshow,
                    fullscreenSlideshowDelay: params.fullscreenSlideshowDelay,
                    slideshowPausedByInteraction: params.slideshowPausedByInteraction
                });
            }

            toggleFullscreen($container[0], params.showHintsOnFullscreen);
        });
    }

    function normalizeDownloadErrorData(raw) {
        var message = '';
        var requiresLargeDownloadConfirmation = false;
        var actualSizeBytes = 0;
        var maxSizeBytes = 0;

        if (typeof raw === 'string') {
            message = raw;
        } else if (raw && typeof raw === 'object') {
            if (typeof raw.message === 'string') {
                message = raw.message;
            }
            requiresLargeDownloadConfirmation = raw.requires_large_download_confirmation === true;
            if (raw.actual_size_bytes !== undefined && raw.actual_size_bytes !== null && !isNaN(parseInt(raw.actual_size_bytes, 10))) {
                actualSizeBytes = parseInt(raw.actual_size_bytes, 10);
            }
            if (raw.warning_size_bytes !== undefined && raw.warning_size_bytes !== null && !isNaN(parseInt(raw.warning_size_bytes, 10))) {
                maxSizeBytes = parseInt(raw.warning_size_bytes, 10);
            }
        }

        return {
            message: message || 'Download failed. Please try again.',
            requiresLargeDownloadConfirmation: requiresLargeDownloadConfirmation,
            actualSizeBytes: actualSizeBytes,
            maxSizeBytes: maxSizeBytes
        };
    }

    function getAjaxErrorData(xhr) {
        if (!xhr) {
            return null;
        }
        if (xhr.responseJSON && xhr.responseJSON.success === false) {
            return normalizeDownloadErrorData(xhr.responseJSON.data);
        }
        if (typeof xhr.responseText === 'string' && xhr.responseText) {
            try {
                var parsed = JSON.parse(xhr.responseText);
                if (parsed && parsed.success === false) {
                    return normalizeDownloadErrorData(parsed.data);
                }
            } catch (_ignore) {
                return null;
            }
        }
        return null;
    }

    var jzsaDownloadStatusTimer = null;

    function showDownloadStatus(message, isError) {
        if (!message || !document || !document.body) {
            return;
        }

        var id = 'jzsa-download-status';
        var node = document.getElementById(id);
        if (!node) {
            node = document.createElement('div');
            node.id = id;
            node.className = 'jzsa-download-status';
            node.setAttribute('role', 'status');
            node.setAttribute('aria-live', 'polite');
            document.body.appendChild(node);
        }

        node.textContent = message;
        node.classList.toggle('jzsa-download-status-error', !!isError);
        node.classList.add('jzsa-download-status-visible');

        if (jzsaDownloadStatusTimer) {
            window.clearTimeout(jzsaDownloadStatusTimer);
        }

        jzsaDownloadStatusTimer = window.setTimeout(function() {
            node.classList.remove('jzsa-download-status-visible');
        }, isError ? 4200 : 1800);
    }

    function showDownloadErrorMessage(message) {
        var text = message || 'Download failed. Please try again.';
        if (window.console && typeof window.console.warn === 'function') {
            window.console.warn('Download failed:', text);
        }
        showDownloadStatus(text, true);
    }

    function formatBytesForHumans(bytes) {
        var value = parseInt(bytes, 10);
        if (isNaN(value) || value <= 0) {
            return '';
        }

        var units = ['B', 'KB', 'MB', 'GB', 'TB'];
        var unitIndex = 0;
        var sizedValue = value;
        while (sizedValue >= 1024 && unitIndex < units.length - 1) {
            sizedValue = sizedValue / 1024;
            unitIndex++;
        }

        var decimals = (sizedValue >= 10 || unitIndex === 0) ? 0 : 1;
        return sizedValue.toFixed(decimals) + ' ' + units[unitIndex];
    }

    function confirmLargeDownload(errorData) {
        if (typeof window.confirm !== 'function') {
            return false;
        }

        var details = [];
        var actual = formatBytesForHumans(errorData.actualSizeBytes);
        var limit = formatBytesForHumans(errorData.maxSizeBytes);
        if (actual && limit) {
            details.push('File size: ' + actual + ' (configured limit: ' + limit + ').');
        } else if (actual) {
            details.push('File size: ' + actual + '.');
        }
        details.push('Do you want to continue downloading this file?');

        var baseMessage = errorData.message || jzsaI18n('largeDownloadWarning');
        return window.confirm(baseMessage + '\n\n' + details.join('\n'));
    }

    function downloadBlobToFile(blob, filename) {
        var url = window.URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
    }

    function detectDownloadErrorFromBlob(blob, callback) {
        if (typeof callback !== 'function') {
            return;
        }

        if (!blob) {
            callback(null);
            return;
        }

        var blobType = (blob.type || '').toLowerCase();
        var shouldInspectAsText =
            blobType.indexOf('application/json') !== -1 ||
            blobType.indexOf('text/') === 0 ||
            (!blobType && blob.size > 0 && blob.size <= 4096);

        if (!shouldInspectAsText) {
            callback(null);
            return;
        }

        function parseText(text) {
            if (!text) {
                callback(null);
                return;
            }
            try {
                var parsed = JSON.parse(text);
                if (parsed && parsed.success === false) {
                    callback(normalizeDownloadErrorData(parsed.data));
                    return;
                }
            } catch (_ignore) {
                // Not JSON payload from wp_send_json_error.
            }
            callback(null);
        }

        if (typeof blob.text === 'function') {
            blob.text().then(parseText).catch(function() {
                callback(null);
            });
            return;
        }

        if (typeof FileReader !== 'undefined') {
            var reader = new FileReader();
            reader.onload = function() {
                parseText(String(reader.result || ''));
            };
            reader.onerror = function() {
                callback(null);
            };
            reader.readAsText(blob);
            return;
        }

        callback(null);
    }

    // Helper: Setup download button
    function setupDownloadButton(swiper, $container) {
        var $downloadBtn = $container.find('.swiper-button-download');
        if ($downloadBtn.length === 0) {
            return; // Download button not enabled
        }
        var downloadWarningSizeBytes = getDownloadWarningSizeBytes($container);

        function inferMediaTypeFromUrl(url) {
            if (!url) {
                return 'photo';
            }
            var normalized = String(url).split('?')[0].toLowerCase();
            if (
                normalized.indexOf('video-downloads.googleusercontent.com') !== -1 ||
                /\.(mp4|mov|m4v|webm|3gp)$/i.test(normalized) ||
                // Stable iCloud media URLs name a video rendition ("VidMed", or "720p" for old links).
                /[?&]jzsa_media=1(&|$)/.test(String(url)) && /[?&]r=(Vid[A-Za-z]*|\d+p)(&|$)/.test(String(url))
            ) {
                return 'video';
            }
            return 'photo';
        }

        function resolveSlideDownloadData(slideEl) {
            if (!slideEl) {
                return null;
            }
            var $slide = $(slideEl);
            var mediaType = $slide.attr('data-media-type') === 'video' ? 'video' : 'photo';
            var mediaUrl = '';

            if (mediaType === 'video') {
                var $video = $slide.find('video.jzsa-video-player').first();
                mediaUrl = originalVideoUrl($video.prop('currentSrc') || $video.attr('src') || '');
            } else {
                var $img = $slide.find('img').first();
                mediaUrl = $img.attr('data-full-src') || $img.attr('src') || '';
            }

            if (!mediaUrl) {
                return null;
            }

            return {
                mediaUrl: mediaUrl,
                mediaType: mediaType
            };
        }

        function getDownloadPhotoIndex(downloadIndex) {
            if (!isNaN(downloadIndex) && downloadIndex > 0) {
                return downloadIndex - 1;
            }
            return getSwiperPhotoIndex(swiper);
        }

        function buildFilename(mediaType, downloadIndex) {
            var currentIndex = getDownloadPhotoIndex(downloadIndex);
            // Use original filename from Google Photos when available.
            var photo = getContainerPhoto($container, currentIndex);
            if (photo && photo.filename) {
                return photo.filename;
            }
            var safeIndex = currentIndex + 1;
            var prefix = mediaType === 'video' ? 'video-' : 'photo-';
            var extension = mediaType === 'video' ? '.mp4' : '.jpg';
            return prefix + safeIndex + extension;
        }

        function fetchFilenameForDownload(mediaType, mediaUrl, downloadIndex, onDone) {
            var photoIndex = getDownloadPhotoIndex(downloadIndex);
            var photo = getContainerPhoto($container, photoIndex) || {};
            if (!photo.id || photo.filename || typeof jzsaAjax === 'undefined' || !jzsaAjax.photoMetaNonce) {
                onDone(buildFilename(mediaType, downloadIndex));
                return;
            }

            var albumUrl = $container.attr('data-album-url') || '';
            var photoUrl = buildPhotoPageUrl(albumUrl, photo.id);
            if (!photoUrl) {
                onDone(buildFilename(mediaType, downloadIndex));
                return;
            }

            $.ajax({
                url: jzsaAjax.ajaxUrl,
                type: 'POST',
                data: {
                    action: 'jzsa_fetch_photo_meta',
                    nonce: jzsaAjax.photoMetaNonce,
                    photo_url: photoUrl,
                    media_url: mediaUrl,
                    media_type: mediaType,
                    need_exif: 'false',
                    need_filename: 'true'
                }
            }).done(function(response) {
                if (response && response.success && response.data && response.data.filename) {
                    photo.filename = response.data.filename;
                    replaceContainerPhotoByGlobalIndex($container, photoIndex, photo);
                }
            }).always(function() {
                onDone(buildFilename(mediaType, downloadIndex));
            });
        }

        $downloadBtn.on('click', function(e) {
            e.stopPropagation();
            var $clickedBtn = $(this);
            var mediaUrl = $clickedBtn.attr('data-download-url') || '';
            var mediaType = $clickedBtn.attr('data-download-type') || '';
            var downloadIndex = parseInt($clickedBtn.attr('data-download-index'), 10);

            if (!mediaType) {
                mediaType = $clickedBtn.closest('.swiper-slide').attr('data-media-type') === 'video' ? 'video' : '';
            }

            if (!mediaUrl) {
                // Fallback for container-level download button: resolve from active slide.
                var activeSlideData = resolveSlideDownloadData(swiper.slides[swiper.activeIndex]);
                if (activeSlideData) {
                    mediaUrl = activeSlideData.mediaUrl;
                    if (!mediaType) {
                        mediaType = activeSlideData.mediaType;
                    }
                }
            }

            if (!mediaUrl) {
                return;
            }

            if (!mediaType) {
                mediaType = inferMediaTypeFromUrl(mediaUrl);
            }

            // Google Photos doesn't allow direct downloads due to CORS
            // We need to download via WordPress AJAX proxy
            var originalTitle = $clickedBtn.attr('title');
            var filename = '';

            function restoreButtonState() {
                $clickedBtn.attr('title', originalTitle);
                $clickedBtn.css('opacity', '');
            }

            function requestProxyDownload(allowLargeDownload) {
                $clickedBtn.attr('title', 'Downloading...');
                $clickedBtn.css('opacity', '0.5');
                showDownloadStatus(allowLargeDownload ? 'Preparing large download...' : 'Preparing download...', false);

                var requestData = {
                    action: 'jzsa_download_image',
                    nonce: jzsaAjax.downloadNonce,
                    media_url: stableMediaUrl(mediaUrl),
                    image_url: stableMediaUrl(mediaUrl),
                    filename: filename
                };
                if (downloadWarningSizeBytes !== null) {
                    requestData.warning_size_bytes = downloadWarningSizeBytes;
                }
                if (allowLargeDownload) {
                    requestData.allow_large_download = 'true';
                }

                // Use WordPress AJAX to proxy the download
                $.ajax({
                    url: jzsaAjax.ajaxUrl,
                    type: 'POST',
                    data: requestData,
                    xhrFields: {
                        responseType: 'blob'
                    },
                    success: function(blob) {
                        detectDownloadErrorFromBlob(blob, function(blobErrorData) {
                            if (blobErrorData) {
                                if (blobErrorData.requiresLargeDownloadConfirmation && !allowLargeDownload) {
                                    restoreButtonState();
                                    if (confirmLargeDownload(blobErrorData)) {
                                        requestProxyDownload(true);
                                    } else {
                                        showDownloadStatus('Download canceled.', false);
                                    }
                                    return;
                                }

                                showDownloadErrorMessage(blobErrorData.message);
                                restoreButtonState();
                                return;
                            }

                            downloadBlobToFile(blob, filename);
                            showDownloadStatus('Download started.', false);
                            restoreButtonState();
                        });
                    },
                    error: function(xhr, _status, error) {
                        function handleDownloadErrorData(errorData) {
                            if (errorData.requiresLargeDownloadConfirmation && !allowLargeDownload) {
                                restoreButtonState();
                                if (confirmLargeDownload(errorData)) {
                                    requestProxyDownload(true);
                                } else {
                                    showDownloadStatus('Download canceled.', false);
                                }
                                return;
                            }

                            showDownloadErrorMessage(errorData.message);
                            restoreButtonState();
                        }

                        function openDirectDownloadFallback() {
                            console.error('Download failed:', error);

                            // Fallback: Try direct link with download attribute
                            var link = document.createElement('a');
                            link.href = mediaUrl;
                            link.download = filename;
                            link.target = '_blank';
                            link.rel = 'noopener noreferrer';
                            document.body.appendChild(link);
                            link.click();
                            document.body.removeChild(link);
                            showDownloadStatus('Opening direct download...', false);
                            restoreButtonState();
                        }

                        var ajaxErrorData = getAjaxErrorData(xhr);
                        if (ajaxErrorData) {
                            handleDownloadErrorData(ajaxErrorData);
                            return;
                        }

                        if (xhr && xhr.response && typeof xhr.response.text === 'function') {
                            detectDownloadErrorFromBlob(xhr.response, function(blobErrorData) {
                                if (blobErrorData) {
                                    handleDownloadErrorData(blobErrorData);
                                    return;
                                }

                                openDirectDownloadFallback();
                            });
                            return;
                        }

                        openDirectDownloadFallback();
                    }
                });
            }

            fetchFilenameForDownload(mediaType, mediaUrl, downloadIndex, function(resolvedFilename) {
                filename = resolvedFilename;
                requestProxyDownload(false);
            });
        });
    }

    // Helper: Setup slideshow progress bar
    function setupAutoplayProgress(swiper, $container) {
        var $progressBar = $container.find('.swiper-slideshow-progress-bar');
        var $progressContainer = $container.find('.swiper-slideshow-progress');
        var progressInterval = null;
        var progressCycleToken = 0;

        // Hide progress bar initially if autoplay is not running
        if (!swiper.autoplay || !swiper.autoplay.running) {
            $progressContainer.css('display', 'none');
        }

        function startProgress() {
            // Clear any existing interval
            if (progressInterval) {
                clearInterval(progressInterval);
            }

            // Get current autoplay delay
            var delay = swiper.params.autoplay.delay;

            if (!delay || delay <= 0) {
                return;
            }

            // Show progress bar
            $progressContainer.css('display', 'block');

            // Reset to 100%
            $progressBar.css({
                'transform': 'scaleX(1)',
                'transition': 'none'
            });

            // Adjust animation duration so slide transition starts just as progress completes
            // Make progress bar last almost the entire delay, ending right when slide transitions
            var progressDuration = delay + 500;
            if (progressDuration < 0) progressDuration = delay;
            var cycleToken = ++progressCycleToken;

            // Start animation on next paint instead of forcing synchronous reflow.
            runOnNextPaint(function() {
                if (cycleToken !== progressCycleToken || !$progressBar.length) {
                    return;
                }
                $progressBar.css({
                    'transform': 'scaleX(0)',
                    'transition': 'transform ' + progressDuration + 'ms linear'
                });
            });
        }

        function stopProgress() {
            if (progressInterval) {
                clearInterval(progressInterval);
                progressInterval = null;
            }
            progressCycleToken++;

            // Reset to full width and hide
            $progressBar.css({
                'transform': 'scaleX(1)',
                'transition': 'none'
            });
            $progressContainer.css('display', 'none');
        }

        function holdProgressAtStart() {
            if (progressInterval) {
                clearInterval(progressInterval);
                progressInterval = null;
            }
            progressCycleToken++;

            // Reset to full width and keep visible (used for hover-pause parity with gallery mode).
            $progressBar.css({
                'transform': 'scaleX(1)',
                'transition': 'none'
            });
            $progressContainer.css('display', 'block');
        }

        function updateProgressVisibility() {
            // Only show in fullscreen when autoplay is running
            if (swiper.autoplay && swiper.autoplay.running) {
                startProgress();
            } else {
                stopProgress();
            }
        }

        // Listen to autoplay events
        swiper.on('autoplayStart', startProgress);
        swiper.on('autoplayStop', stopProgress);
        swiper.on('autoplayPause', holdProgressAtStart);
        swiper.on('autoplayResume', startProgress);
        swiper.on('slideChange', function() {
            if (swiper.autoplay && swiper.autoplay.running) {
                startProgress();
            }
        });

        // Start progress bar after a delay to ensure autoplay has started
        setTimeout(function() {
            if (swiper.autoplay && swiper.autoplay.running) {
                startProgress();
            }
        }, 500);

        return {
            start: startProgress,
            stop: stopProgress,
            updateVisibility: updateProgressVisibility
        };
    }

    // Helper: Setup play/pause button
    function setupPlayPauseButton(swiper, $container) {
        var $playPauseBtn = $container.find('.swiper-button-play-pause');

        // Update button state based on autoplay status
        function updateButtonState() {
            if (swiper.autoplay && swiper.autoplay.running) {
                $playPauseBtn.addClass('playing');
            } else {
                $playPauseBtn.removeClass('playing');
            }
        }

        // Toggle play/pause
        function togglePlayPause() {
			if (swiper.autoplay) {
				// Explicit user action - clear interrupted state
				clearCountdownRing($container);
				if (swiper.autoplay.running) {
					swiper.autoplay.stop();
					jzsaDebug('⏸️ Autoplay paused');
				} else {
					swiper.autoplay.start();
					jzsaDebug('▶️ Autoplay started');
				}
                updateButtonState();
            }
        }

        // Click handler
        $playPauseBtn.on('click', function(e) {
            e.stopPropagation();
            togglePlayPause();
        });

        // Listen to autoplay events to update button state
        swiper.on('autoplayStart', updateButtonState);
        swiper.on('autoplayStop', updateButtonState);
        swiper.on('autoplayPause', updateButtonState);
        swiper.on('autoplayResume', updateButtonState);

        // Initialize button state
        updateButtonState();

        // Return toggle function for keyboard binding
        return togglePlayPause;
    }

    // Helper: Setup fullscreen switch handlers
    function setupFullscreenSwitchHandlers(swiper, $container, params) {
        if (params && params.interactionLock) {
            return;
        }

        // When entering fullscreen from carousel mode, ensure we focus the
        // exact slide the user clicked in the preview (multi-slide) view.
        function focusClickedSlide(e) {
            if (params.mode !== 'carousel') {
                return;
            }

            var $clickedSlide = $(e.target).closest('.swiper-slide');
            if (!$clickedSlide.length) {
                return;
            }

            // In loop mode Swiper duplicates slides. Use the real slide index
            // stored in data-swiper-slide-index to avoid jumping to the
            // duplicated copy at the end of the wrapper.
            var realIndexAttr = $clickedSlide.attr('data-swiper-slide-index');
            var realIndex = realIndexAttr != null ? parseInt(realIndexAttr, 10) : NaN;

            if (!isNaN(realIndex) && realIndex >= 0) {
                if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
                    swiper.slideToLoop(realIndex, 0, false);
                } else {
                    swiper.slideTo(realIndex, 0, false);
                }
            } else {
                // Fallback: use DOM index if real index is not available
                var clickedIndex = $clickedSlide.index();
                if (clickedIndex >= 0 && clickedIndex < swiper.slides.length) {
                    swiper.slideTo(clickedIndex, 0, false);
                }
            }
        }

        // EXPAND GESTURE HANDLERS
        // Lightbox and fullscreen gestures are wired independently.
        // Lightbox handlers are bound first; stopImmediatePropagation prevents
        // the fullscreen handler from also firing when both use the same gesture.
        var lightboxGesture  = params.lightboxToggle  || 'disabled';
        var fullscreenGesture = params.fullscreenToggle || 'button-only';
		// A click and a double-click cannot be reliably distinguished on the same
		// gallery surface. Keep both viewers button-only as a defensive fallback
		// even if malformed data bypasses the server-side semantic validation.
		if ((lightboxGesture === 'click' || lightboxGesture === 'double-click') &&
			(fullscreenGesture === 'click' || fullscreenGesture === 'double-click')) {
			lightboxGesture = 'button-only';
			fullscreenGesture = 'button-only';
		}

        // ── Lightbox gestures ────────────────────────────────────────────────
        if (lightboxGesture === 'click') {
            $container.on('click', function(e) {
                if (!shouldIgnoreClick(e.target)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    jzsaDebug('🔍 Single-click toggling lightbox');
                    toggleLightbox($container[0], params.showHintsOnLightbox);
                }
            });
        } else if (lightboxGesture === 'double-click') {
            $container.on('dblclick', function(e) {
                if (!shouldIgnoreClick(e.target)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    clearPendingNavClick();
                    jzsaDebug('🔍 Double-click toggling lightbox');
                    toggleLightbox($container[0], params.showHintsOnLightbox);
                }
            });
            $container.on('touchend', function(e) {
                if (!shouldIgnoreClick(e.target)) {
                    handleDoubleTap(e, function() {
                        clearPendingNavClick();
                        jzsaDebug('🔍 Double-tap toggling lightbox');
                        toggleLightbox($container[0], params.showHintsOnLightbox);
                    });
                }
            });
        }

        // ── Fullscreen gestures (skip when lightbox is open) ─────────────────
        if (fullscreenGesture === 'click') {
            $container.on('click', function(e) {
                if (!shouldIgnoreClick(e.target) && !isLightboxActive($container[0])) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    if (!isFullscreen()) {
                        focusClickedSlide(e);
                        jzsaDebug('🔍 Single-click entering fullscreen');
                        applyFullscreenAutoplaySettings(swiper, {
                            fullscreenSlideshow: params.fullscreenSlideshow,
                            fullscreenSlideshowDelay: params.fullscreenSlideshowDelay,
                            slideshowPausedByInteraction: params.slideshowPausedByInteraction
                        });
                    } else {
                        jzsaDebug('🔍 Single-click exiting fullscreen');
                    }
                    toggleFullscreen($container[0], params.showHintsOnFullscreen);
                }
            });
        } else if (fullscreenGesture === 'double-click') {
            $container.on('dblclick', function(e) {
                if (!shouldIgnoreClick(e.target) && !isLightboxActive($container[0])) {
                    e.preventDefault();
                    clearPendingNavClick();
                    if (!isFullscreen()) {
                        focusClickedSlide(e);
                        jzsaDebug('🔍 Double-click entering fullscreen');
                        applyFullscreenAutoplaySettings(swiper, {
                            fullscreenSlideshow: params.fullscreenSlideshow,
                            fullscreenSlideshowDelay: params.fullscreenSlideshowDelay,
                            slideshowPausedByInteraction: params.slideshowPausedByInteraction
                        });
                    } else {
                        jzsaDebug('🔍 Double-click exiting fullscreen');
                    }
                    toggleFullscreen($container[0], params.showHintsOnFullscreen);
                }
            });
            $container.on('touchend', function(e) {
                if (!shouldIgnoreClick(e.target) && !isLightboxActive($container[0])) {
                    handleDoubleTap(e, function(evt) {
                        clearPendingNavClick();
                        if (!isFullscreen()) {
                            focusClickedSlide(evt);
                            jzsaDebug('🔍 Double-tap entering fullscreen');
                            applyFullscreenAutoplaySettings(swiper, {
                                fullscreenSlideshow: params.fullscreenSlideshow,
                                fullscreenSlideshowDelay: params.fullscreenSlideshowDelay,
                                slideshowPausedByInteraction: params.slideshowPausedByInteraction
                            });
                        } else {
                            jzsaDebug('🔍 Double-tap exiting fullscreen');
                        }
                        toggleFullscreen($container[0], params.showHintsOnFullscreen);
                    });
                }
            });
        }

		// TAP BUTTON REVEAL: show controls on tap; ignore scroll/swipe gestures.
		// The CSS hides controls until revealed whenever the browser reports a touch-first
		// device (hover: none or pointer: coarse). That media state can differ from what the
		// page saw at load (touch-screen laptops, DevTools device emulation), and the visitor
		// may still be using a mouse, so listen unconditionally and accept any pointer type.
		// Outside that media state the class has no CSS effect, so this is harmless.
		// Passive listeners so iOS never has to wait for JS before committing a scroll frame.
		var tapRevealTimer = null;
		var tapRevealEl = $container[0];
		var tapRevealStart = null;
		function revealControlsBriefly() {
			$container.addClass('jzsa-touch-active');
			clearTimeout(tapRevealTimer);
			tapRevealTimer = setTimeout(function() {
				$container.removeClass('jzsa-touch-active');
			}, 3000);
		}
		function tapRevealEnd(x, y) {
			var start = tapRevealStart;
			tapRevealStart = null;
			if (!start) return;
			if (Math.abs(x - start.x) > 8 || Math.abs(y - start.y) > 8) return;
			revealControlsBriefly();
		}
		if (window.PointerEvent) {
			tapRevealEl.addEventListener('pointerdown', function(e) {
				tapRevealStart = { x: e.clientX, y: e.clientY };
			}, { passive: true });
			tapRevealEl.addEventListener('pointerup', function(e) {
				tapRevealEnd(e.clientX, e.clientY);
			}, { passive: true });
			tapRevealEl.addEventListener('pointercancel', function() {
				tapRevealStart = null;
			}, { passive: true });
			// A real mouse in a touch-reported browser cannot hover the CSS way; treat
			// movement as a hover so the controls stay discoverable.
			tapRevealEl.addEventListener('pointermove', function(e) {
				if (e.pointerType === 'mouse') {
					revealControlsBriefly();
				}
			}, { passive: true });
		} else {
			tapRevealEl.addEventListener('touchstart', function(e) {
				var t = e.touches[0];
				tapRevealStart = { x: t.clientX, y: t.clientY };
			}, { passive: true });
			tapRevealEl.addEventListener('touchend', function(e) {
				var t = e.changedTouches[0];
				tapRevealEnd(t.clientX, t.clientY);
			}, { passive: true });
			tapRevealEl.addEventListener('touchcancel', function() {
				tapRevealStart = null;
			}, { passive: true });
		}

		// FULLSCREEN NAVIGATION CURSOR: left/right chevron cursors in fullscreen
		// hint at click-to-navigate (button-only and double-click modes only).
		// Uses a dynamic <style> element with a none→real two-frame kick to
		// force the browser to repaint the cursor (browsers skip repainting
		// when the cursor value is unchanged on a stationary mouse).
		var CURSOR_PREV = 'url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'22\' height=\'22\'%3E%3Cpath d=\'M14 5.6L8.4 11.2l5.6 5.6\' fill=\'none\' stroke=\'black\' stroke-width=\'2.8\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3Cpath d=\'M14 5.6L8.4 11.2l5.6 5.6\' fill=\'none\' stroke=\'white\' stroke-width=\'1.4\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E") 11 11, w-resize';
		var CURSOR_NEXT = 'url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'22\' height=\'22\'%3E%3Cpath d=\'M8.4 5.6l5.6 5.6-5.6 5.6\' fill=\'none\' stroke=\'black\' stroke-width=\'2.8\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3Cpath d=\'M8.4 5.6l5.6 5.6-5.6 5.6\' fill=\'none\' stroke=\'white\' stroke-width=\'1.4\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/%3E%3C/svg%3E") 11 11, e-resize';
		var navCursorActive = false;
		// When both lightbox and fullscreen gestures are set, lightbox takes priority
		// for the purpose of nav cursor and click-delay logic (matches original precedence).
		var activeExpandGesture = (lightboxGesture !== 'disabled') ? lightboxGesture : fullscreenGesture;

		if (activeExpandGesture !== 'click' && activeExpandGesture !== 'disabled') {
			var lastMouseX = -1;
			var cursorStyleEl = document.createElement('style');
			$container[0].appendChild(cursorStyleEl);
			var containerId = $container.attr('id');
			var cursorKickTimer = null;

			function applyNavCursor() {
				if (!isFullscreen() || lastMouseX < 0) {
					if (navCursorActive) {
						cursorStyleEl.textContent = '';
						navCursorActive = false;
					}
					return;
				}
				var rect = $container[0].getBoundingClientRect();
				var isLeft = (lastMouseX - rect.left) < rect.width / 2;
				var cursor = isLeft ? CURSOR_PREV : CURSOR_NEXT;
				// Two-frame kick: set 'none' first, then the real cursor on the
				// next animation frame to force a browser cursor repaint.
				// Exclude mosaic thumbnail slides so they keep cursor: pointer.
				var slideSelector = '#' + containerId + ' .swiper-slide:not(.jzsa-mosaic .swiper-slide):not(.jzsa-fullscreen-mosaic .swiper-slide)';
				cursorStyleEl.textContent =
					slideSelector + ' { cursor: none !important; }';
				if (cursorKickTimer) cancelAnimationFrame(cursorKickTimer);
				cursorKickTimer = requestAnimationFrame(function() {
					cursorStyleEl.textContent =
						slideSelector + ' { cursor: ' + cursor + ' !important; }';
				});
				navCursorActive = true;
			}

			$container.on('mousemove', function(e) {
				lastMouseX = e.clientX;
				applyNavCursor();
			});

			// Guard: re-apply every 500ms while in fullscreen to catch any
			// cursor resets caused by Swiper or browser re-layouts.
			var cursorGuardInterval = null;
			$(document).on('fullscreenchange webkitfullscreenchange', function() {
				if (isFullscreen()) {
					if (!cursorGuardInterval) {
						cursorGuardInterval = setInterval(applyNavCursor, 500);
					}
				} else {
					if (cursorGuardInterval) {
						clearInterval(cursorGuardInterval);
						cursorGuardInterval = null;
					}
				}
				setTimeout(applyNavCursor, 50);
			});
			swiper.on('slideChangeTransitionEnd', applyNavCursor);
		}

		// FULLSCREEN NAVIGATION: single click navigates in fullscreen (all modes).
		// When fullscreenToggle is double-click, delay navigation so a double-click
		// to exit fullscreen does not trigger a spurious navigate first.
		var navClickTimer = null;
		var NAV_CLICK_DELAY = (lightboxGesture === 'double-click' || fullscreenGesture === 'double-click') ? 250 : 0;

		function clearPendingNavClick() {
			if (navClickTimer) {
				clearTimeout(navClickTimer);
				navClickTimer = null;
			}
		}

		if (NAV_CLICK_DELAY > 0) {
			$container.on('dblclick.jzsaNavGuard', function() {
				clearPendingNavClick();
			});
		}

		$container.on('click', function(e) {
				if (!shouldIgnoreClick(e.target) && isFullscreen()) {
					// Single-click mode uses click to exit the viewer, not navigate.
					if (activeExpandGesture === 'click') {
						return;
					}

					// Video slides: clickToPlay is disabled, so clicks on the
					// video area are free for navigation (plyr controls are
					// already filtered by shouldIgnoreClick above).

					e.preventDefault();
					var clickX = e.originalEvent ? e.originalEvent.clientX : e.clientX;
					var containerRect = $container[0].getBoundingClientRect();
					var relativeX = clickX - containerRect.left;
					var direction = relativeX < containerRect.width / 2 ? 'prev' : 'next';

				if (NAV_CLICK_DELAY > 0) {
					// Keep only one pending navigation click timer. Without this,
					// two click events in a double-click could leave one uncanceled.
					clearPendingNavClick();
					navClickTimer = setTimeout(function() {
						navClickTimer = null;
						pauseAutoplayOnInteraction(swiper, sharedSlideshowState(swiper, params));
						jzsaDebug('🔍 Fullscreen click: navigate ' + direction);
						if (direction === 'prev') {
							swiper.slidePrev(300);
						} else {
							swiper.slideNext(300);
						}
					}, NAV_CLICK_DELAY);
				} else {
					pauseAutoplayOnInteraction(swiper, sharedSlideshowState(swiper, params));
					jzsaDebug('🔍 Fullscreen click: navigate ' + direction);
					if (direction === 'prev') {
						swiper.slidePrev(300);
					} else {
						swiper.slideNext(300);
					}
				}
			}
		});
    }

    // Helper: Setup video playback handling for Swiper
    function setupVideoHandling(swiper, $container, fullscreenChangeParams) {
        var videoAutoplayPaused = false;

        // Capture-phase listener: on video slides, only block clicks that land
        // directly on the <video> element (to protect native controls). Clicks on
        // the surrounding wrapper area pass through to normal navigation handlers.
        $container[0].addEventListener('click', function(e) {
            var $activeSlide = $(swiper.slides[swiper.activeIndex]);
            if ($activeSlide.attr('data-media-type') !== 'video') {
                return;
            }

            // Let clicks on Swiper UI controls and Plyr controls pass through
            if (shouldIgnoreClick(e.target)) {
                return;
            }

            // Only block clicks on the actual video element or Plyr's video wrapper.
            // In fullscreen, let clicks through so they reach the navigation handler.
            if (e.target.tagName === 'VIDEO' || $(e.target).closest('.plyr__video-wrapper').length > 0) {
                if (!isFullscreen()) {
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                }
            }

        }, true);

        // When a video starts playing, pause slider autoplay (no inactivity timer -
        // autoplay stays paused for the entire duration of playback)
        // Use capture phase because media events don't bubble
        $container[0].addEventListener('play', function() {
            if (swiper.autoplay && swiper.autoplay.running) {
                videoAutoplayPaused = true;
                swiper.autoplay.stop();
                // Clear any existing inactivity timer so it doesn't fire mid-video
                if (fullscreenChangeParams.inactivityTimer) {
                    clearTimeout(fullscreenChangeParams.inactivityTimer);
                }
                jzsaDebug('⏸️ Autoplay paused for video playback');
            }
        }, true);

        // When a video ends or is paused, start the inactivity countdown
        // to resume autoplay after the configured timeout (default 30s)
        function startAutoplayCountdown() {
            if (!videoAutoplayPaused) return;
            videoAutoplayPaused = false;

            // Clear any existing inactivity timer
            if (fullscreenChangeParams.inactivityTimer) {
                clearTimeout(fullscreenChangeParams.inactivityTimer);
            }

            fullscreenChangeParams.slideshowPausedByInteraction = true;
            if (fullscreenChangeParams.slideshowAutoresume !== 'disabled') {
                var timeoutMs = (fullscreenChangeParams.slideshowAutoresume || 30) * 1000;
                showCountdownRing($container, fullscreenChangeParams.slideshowAutoresume || 30);
                fullscreenChangeParams.inactivityTimer = setTimeout(function() {
                    if (fullscreenChangeParams.slideshowPausedByInteraction && swiper.autoplay && !swiper.autoplay.running) {
                        fullscreenChangeParams.slideshowPausedByInteraction = false;
                        clearCountdownRing($container);
                        swiper.autoplay.start();
                        jzsaDebug('▶️ Autoplay resumed after video inactivity timeout');
                    }
                }, timeoutMs);
                jzsaDebug('⏱️ Autoplay autoresume countdown started (' + (fullscreenChangeParams.slideshowAutoresume || 30) + 's)');
            }
        }
        $container[0].addEventListener('ended', startAutoplayCountdown, true);
        $container[0].addEventListener('pause', startAutoplayCountdown, true);

        // Toggle class on container so CSS can disable nav overlays on video slides
        function updateVideoActiveClass() {
            var $activeSlide = $(swiper.slides[swiper.activeIndex]);
            $container.toggleClass('jzsa-video-active', $activeSlide.attr('data-media-type') === 'video');
        }

        // Set initial state
        updateVideoActiveClass();

        // On slide change: pause videos on previous slide, prep video on new slide.
        // Swiper also reports a change when a new size only renumbers the slides, for
        // example after the lightbox has closed on a phone. The video goes on then.
        var activeSlide = swiper.slides[swiper.activeIndex];
        swiper.on('slideChange', function() {
            updateVideoActiveClass();
            if (activeSlide === swiper.slides[swiper.activeIndex]) {
                return;
            }
            activeSlide = swiper.slides[swiper.activeIndex];
            stopVideosIn($container);
            videoAutoplayPaused = false;
        });

        // viewer-video-autoplay: a video reached by browsing in the viewer starts too.
        swiper.on('slideChangeTransitionEnd', function() {
            var element = $container[0];
            if (!viewerVideoAutoplayIsOn(element) || !isFullscreen(element)) {
                return;
            }
            var $activeSlide = $(swiper.slides[swiper.activeIndex]);
            var video = $activeSlide.find('video.jzsa-video-player')[0];
            if ($activeSlide.attr('data-media-type') === 'video' && video && video.paused) {
                startActiveSlideVideo($container, 0, null);
            }
        });

    }

    // The gallery viewer is a separate element; the setting lives on the gallery.
    function viewerVideoAutoplayIsOn(element) {
        if (!element || !element.getAttribute) {
            return false;
        }
        if (element.getAttribute('data-viewer-video-autoplay') === 'true') {
            return true;
        }
        var id = element.id || '';
        if (/-slideshow$/.test(id)) {
            var gallery = document.getElementById(id.replace(/-slideshow$/, ''));
            return !!gallery && gallery.getAttribute('data-viewer-video-autoplay') === 'true';
        }
        return false;
    }

    // Helper: Setup progressive image loading
    //
    // Full-resolution photos load only in a viewer (fullscreen or lightbox), for the slides
    // -1, 0, +1 and +2 around the current one, one after another in the order 0, +1, -1, +2,
    // so the photo on screen has the line to itself. A photo that leaves that window before
    // it has loaded is cancelled (all of them when the viewer closes), so it never holds up
    // the one the visitor stopped at. Outside a viewer only the smaller previews load.
    function setupProgressiveImageLoading(swiper, $container) {
        var fullImageRegistry = {};
        var fullscreenGateToken = 0;
        var fullImageWindowToken = 0;

        function setFullscreenQualityGate(active) {
            if (!$container || !$container.length) {
                return;
            }

            if (active) {
                $container.addClass('jzsa-fullscreen-waiting');
                activateLoaderState($container, 'Loading full-resolution photo...', 'Still loading full-resolution photo...');
            } else {
                resetLoaderState($container);
                $container.removeClass('jzsa-fullscreen-waiting');
            }
        }

        function ensureFullImageCached(fullSrc, onLoad, onError) {
            if (!fullSrc) {
                return;
            }

            var entry = fullImageRegistry[fullSrc];
            if (entry && entry.state === 'loaded') {
                if (typeof onLoad === 'function') {
                    onLoad();
                }
                return;
            }

            if (entry && entry.state === 'error') {
                if (typeof onError === 'function') {
                    onError();
                }
                return;
            }

            if (entry && entry.state === 'loading') {
                if (typeof onLoad === 'function') {
                    entry.onLoad.push(onLoad);
                }
                if (typeof onError === 'function') {
                    entry.onError.push(onError);
                }
                return;
            }

            entry = {
                state: 'loading',
                onLoad: [],
                onError: []
            };
            if (typeof onLoad === 'function') {
                entry.onLoad.push(onLoad);
            }
            if (typeof onError === 'function') {
                entry.onError.push(onError);
            }
            fullImageRegistry[fullSrc] = entry;

            var tempImg = new Image();
            entry.image = tempImg;
            tempImg.referrerPolicy = 'no-referrer';
            tempImg.onload = function() {
                var settle = function() {
                    if (fullImageRegistry[fullSrc] !== entry) {
                        return; // Cancelled while it was decoded.
                    }
                    entry.state = 'loaded';
                    entry.image = null;
                    entry.onLoad.forEach(function(cb) {
                        cb();
                    });
                    entry.onLoad = [];
                    entry.onError = [];
                };
                // Decode first, so swapping the shown preview for it never paints a blank frame.
                if (typeof tempImg.decode === 'function') {
                    tempImg.decode().then(settle, settle);
                } else {
                    settle();
                }
            };
            tempImg.onerror = function() {
                entry.state = 'error';
                entry.image = null;
                entry.onError.forEach(function(cb) {
                    cb();
                });
                entry.onLoad = [];
                entry.onError = [];
            };
            tempImg.src = fullSrc;
        }

        // Cancel the full photos still loading that none of these URLs needs. A cancelled photo
        // is forgotten, neither loaded nor failed, so asking for it again starts it anew, and
        // its callbacks never come. Removing the source makes the browser drop the request.
        function cancelFullImagesExcept(keptSrcs) {
            Object.keys(fullImageRegistry).forEach(function(fullSrc) {
                var entry = fullImageRegistry[fullSrc];
                if (entry.state !== 'loading' || keptSrcs.indexOf(fullSrc) >= 0) {
                    return;
                }
                delete fullImageRegistry[fullSrc];
                if (entry.image) {
                    entry.image.onload = null;
                    entry.image.onerror = null;
                    entry.image.removeAttribute('src');
                    entry.image = null;
                }
            });
        }

        function markImageAsFullLoaded($img, fullSrc) {
            if (!$img || !$img.length || !fullSrc) {
                return;
            }
            if ($img.attr('src') !== fullSrc) {
                $img.attr('src', fullSrc);
            }
            $img.data('full-loaded', true);
            $img.addClass('jzsa-full-loaded');
            $img.removeClass('jzsa-image-error');
        }

        // Swap to full source (never preview) once the full image is cached.
        function loadFullImage($img, onReady, onError) {
            if (!$img || !$img.length) {
                return;
            }

            var fullSrc = $img.attr('data-full-src');
            if (!fullSrc) {
                return;
            }

            if ($img.data('full-loaded') === true && $img.attr('src') === fullSrc) {
                return;
            }

            ensureFullImageCached(
                fullSrc,
                function() {
                    if (!$img.closest('html').length) {
                        return;
                    }
                    markImageAsFullLoaded($img, fullSrc);
                    if (typeof onReady === 'function') {
                        onReady($img, fullSrc);
                    }
                },
                function() {
                    if (!$img.closest('html').length) {
                        return;
                    }
                    // A shown preview stays usable; only an empty slide gets the error look.
                    if (!hasUsablePreview($img)) {
                        $img.addClass('jzsa-image-error');
                    }
                    $img.data('full-loaded', 'error');
                    // console.warn('Failed to load image:', fullSrc);
                    if (typeof onError === 'function') {
                        onError($img, fullSrc);
                    }
                }
            );
        }

        function getSlideImageAt(index) {
            if (!swiper.slides || !swiper.slides[index]) {
                return null;
            }
            var $img = $(swiper.slides[index]).find('.jzsa-progressive-image');
            return $img.length ? $img : null;
        }

        // The gallery's viewer is built hidden at page load; it loads nothing until it is opened.
        function isHiddenGalleryViewer() {
            return !!($container && $container.length && $container.hasClass('jzsa-gallery-slideshow') &&
                !isFullscreen($container[0]));
        }

        // Slides carry loading="lazy" (see shouldUseLazyHints). The visible slides plus about
        // one screen before and after them are switched to eager loading, so the next slide is
        // already there when the user moves on, without downloading the whole album.
        function loadNearbySlidePreviews() {
            if (!swiper || !swiper.slides || !swiper.slides.length || isHiddenGalleryViewer()) {
                return;
            }
            var count = swiper.slides.length;
            var perView = 1;
            if (typeof swiper.slidesPerViewDynamic === 'function') {
                perView = Math.max(1, Math.ceil(swiper.slidesPerViewDynamic()));
            }
            var margin = Math.max(2, perView);
            for (var offset = -margin; offset < perView + margin; offset++) {
                var index = swiper.activeIndex + offset;
                if (swiper.params && swiper.params.loop) {
                    index = ((index % count) + count) % count;
                }
                var slide = swiper.slides[index];
                if (!slide) {
                    continue;
                }
                var imgs = slide.querySelectorAll('img[loading="lazy"]');
                for (var i = 0; i < imgs.length; i++) {
                    imgs[i].setAttribute('loading', 'eager');
                }
                setVideoPosters(slide);
            }
        }

        // Each photo starts once the one before it has loaded (or failed), so the first has the
        // line to itself. A newer window ends the turn of an older one.
        function loadFullImagesInTurn(imgs, windowToken) {
            if (!imgs.length || windowToken !== fullImageWindowToken) {
                return;
            }
            var next = function() {
                loadFullImagesInTurn(imgs.slice(1), windowToken);
            };
            if (isRenderedAsFull(imgs[0])) {
                next();
                return;
            }
            loadFullImage(imgs[0], next, next);
        }

        // The slide already shows a loaded smaller version of its own photo.
        function hasUsablePreview($img) {
            var el = $img && $img[0];
            return !!(el && !el.hasAttribute('data-jzsa-src') && el.getAttribute('src') &&
                el.complete && el.naturalWidth > 0);
        }

        function isRenderedAsFull($img) {
            if (!$img || !$img.length) {
                return true;
            }
            var fullSrc = $img.attr('data-full-src');
            if (!fullSrc) {
                return true;
            }
            return $img.data('full-loaded') === true && $img.attr('src') === fullSrc;
        }

        function runProgressiveLoadingCycle() {
            loadNearbySlidePreviews();
            var inFullscreen = !$container || !$container.length || isFullscreen($container[0]);
            fullImageWindowToken += 1;

            if (inFullscreen) {
                var $currentImg = getSlideImageAt(swiper.activeIndex);
                var needsCurrentGate = !isRenderedAsFull($currentImg);

                if (needsCurrentGate) {
                    fullscreenGateToken += 1;
                    var gateToken = fullscreenGateToken;
                    // A loaded preview is shown at once and replaced when the full photo is
                    // ready; the loader is only for a slide that has nothing to show yet.
                    var previewShown = hasUsablePreview($currentImg);
                    setFullscreenQualityGate(!previewShown);
                    if (!previewShown) {
                        $currentImg.off('load.jzsaGate').one('load.jzsaGate', function() {
                            if (gateToken === fullscreenGateToken && hasUsablePreview($currentImg)) {
                                setFullscreenQualityGate(false);
                            }
                        });
                    }
                    loadFullImage(
                        $currentImg,
                        function() {
                            if (gateToken !== fullscreenGateToken) {
                                return;
                            }
                            setFullscreenQualityGate(false);
                        },
                        function() {
                            if (gateToken !== fullscreenGateToken) {
                                return;
                            }
                            setFullscreenQualityGate(false);
                        }
                    );
                } else {
                    setFullscreenQualityGate(false);
                }

                // The window, in the order it loads: current, next, previous, second next.
                // Visitors browse forward more often than back.
                var inWindow = [0, 1, -1, 2].map(function(offset) {
                    return getSlideImageAt(swiper.activeIndex + offset);
                }).filter(Boolean);
                cancelFullImagesExcept(inWindow.map(function($img) {
                    return $img.attr('data-full-src');
                }));
                loadFullImagesInTurn(inWindow, fullImageWindowToken);
                return;
            }

            fullscreenGateToken += 1;
            setFullscreenQualityGate(false);
            // Outside a viewer the slides keep their previews: no full photo loads or goes on loading.
            cancelFullImagesExcept([]);
        }

        runProgressiveLoadingCycle();

        swiper.on('slideChangeTransitionStart', function() {
            runProgressiveLoadingCycle();
        });
        swiper.on('slideChange', function() {
            runProgressiveLoadingCycle();
        });

        if ($container && $container.length) {
            var containerId = ($container.attr('id') || 'gallery').replace(/[^a-zA-Z0-9_-]/g, '');
            var progressiveNamespace = '.jzsaProgressive-' + containerId;

            $(document).off(
                'fullscreenchange' + progressiveNamespace +
                ' webkitfullscreenchange' + progressiveNamespace +
                ' mozfullscreenchange' + progressiveNamespace +
                ' MSFullscreenChange' + progressiveNamespace
            );
            $(document).on(
                'fullscreenchange' + progressiveNamespace +
                ' webkitfullscreenchange' + progressiveNamespace +
                ' mozfullscreenchange' + progressiveNamespace +
                ' MSFullscreenChange' + progressiveNamespace,
                function() {
                    window.setTimeout(function() {
                        runProgressiveLoadingCycle();
                    }, 0);
                }
            );

            // iPhone pseudo fullscreen fallback.
            $container.off('jzsa:fullscreen-state' + progressiveNamespace);
            $container.on('jzsa:fullscreen-state' + progressiveNamespace, function() {
                window.setTimeout(function() {
                    runProgressiveLoadingCycle();
                }, 0);
            });
        }
    }

    // Helper: Build Swiper configuration object
    function buildSwiperConfig(params) {
        var interactionLock = !!params.interactionLock;

        var config = {
            // Initial slide
            initialSlide: params.initialSlide,
            // Navigation
            navigation: {
                nextEl: '#' + params.galleryId + ' .swiper-button-next',
                prevEl: '#' + params.galleryId + ' .swiper-button-prev',
            },

        // Pagination: driven by info-bottom format string.
        // Supports {item}, {items}, and all per-photo placeholders.
        pagination: (function() {
            var base = {
                el: '#' + params.galleryId + ' .swiper-pagination'
            };

            base.type = 'custom';
            base.renderCustom = function(swiper, current, total) {
                var $swiperEl = $(swiper.el);
                var isFs = $swiperEl.hasClass('jzsa-is-fullscreen') || $swiperEl.hasClass('jzsa-pseudo-fullscreen');
                var format = isFs
                    ? (isLightboxPresentationActive(swiper.el)
                        ? ($swiperEl.attr('data-lightbox-info-bottom') || $swiperEl.attr('data-info-bottom') || '')
                        : ($swiperEl.attr('data-fullscreen-info-bottom') || $swiperEl.attr('data-info-bottom') || ''))
                    : ($swiperEl.attr('data-info-bottom') || '');

                if (!format) {
                    $swiperEl.find('.swiper-pagination').hide();
                    return '';
                }

                var albumTitle = $swiperEl.attr('data-album-title') || '';
                var photoIndex = getSwiperPhotoIndex(swiper);
                var photo = getContainerPhoto($swiperEl, photoIndex);
                var totalCount = getContainerTotalCount($swiperEl);
                var text = renderInfoFormat(format, photo,
                    $.extend(buildItemPlaceholders(params.mode, swiper, photoIndex + 1, totalCount), { albumTitle: albumTitle })
                );

                $swiperEl.find('.swiper-pagination').toggle(text !== '');
                return text;
            };

            return base;
        })(),

            // Default: no zoom unless enabled per mode.
            zoom: false,

            // Autoplay - enable module if any viewer mode slideshow is not disabled
            autoplay: (params.slideshow !== 'disabled' || params.fullscreenSlideshow !== 'disabled' || params.lightboxSlideshow !== 'disabled') ? {
                delay: params.slideshowDelay * MILLISECONDS_PER_SECOND,
                disableOnInteraction: false,
            } : false,

            // Loop
            loop: params.loop,
            rewind: !!params.rewind,

            // Performance
            lazy: {
                loadPrevNext: true,
                loadPrevNextAmount: params.LAZY_LOAD_PREV_NEXT_AMOUNT,
            },

            // Speed
            speed: params.SWIPER_SPEED,

            // Touch
            grabCursor: !interactionLock,
            allowTouchMove: !interactionLock,
            simulateTouch: !interactionLock,
            noSwiping: true,
            noSwipingSelector: '.plyr__controls, .plyr__control',

            // Keyboard control is enabled for exactly one gallery by the
            // page-level ownership coordinator after Swiper initialization.
            keyboard: {
                enabled: false,
            },

            // Mouse wheel
            mousewheel: false,
        };

        // Mode-specific configuration
        if (params.mode === 'carousel') {
            // Carousel mode: show multiple slides at once
            config.slidesPerView = params.SLIDES_MOBILE;
            config.spaceBetween = params.SPACING_MOBILE;
            config.centeredSlides = false;
            config.effect = 'slide';

            // Responsive breakpoints for carousel
            config.breakpoints = {
                [params.BREAKPOINT_MOBILE]: {
                    slidesPerView: params.SLIDES_MOBILE,
                    spaceBetween: params.SPACING_MOBILE
                },
                [params.BREAKPOINT_TABLET]: {
                    slidesPerView: params.SLIDES_TABLET,
                    spaceBetween: params.SPACING_TABLET
                },
                [params.BREAKPOINT_DESKTOP]: {
                    slidesPerView: params.SLIDES_DESKTOP,
                    spaceBetween: params.SPACING_DESKTOP
                }
            };

            // Enforce minimum of 2 visible slides in carousel mode (when enough photos exist)
            if (config.slidesPerView < 2) {
                config.slidesPerView = 2;
            }
            [''+params.BREAKPOINT_MOBILE, ''+params.BREAKPOINT_TABLET, ''+params.BREAKPOINT_DESKTOP].forEach(function(bp) {
                if (config.breakpoints[bp] && config.breakpoints[bp].slidesPerView < 2) {
                    config.breakpoints[bp].slidesPerView = 2;
                }
            });

            // Disable zoom in carousel mode (doesn't work well with multiple slides)
            config.zoom = false;
        } else {
            // Single mode: Single photo viewer with touch pinch zoom support.
            config.slidesPerView = 1;
            config.spaceBetween = 0;
            config.centeredSlides = true;

            // Historically, iOS/WebKit (≤ 16) used fade instead of slide to avoid
            // transient black frames during transform-based slide transitions.
            // However, testing on iOS 15.7 (Safari and Chrome) showed no black frames,
            // suggesting the issue was either fixed in WebKit long ago or never reliably
            // reproducible. The fade fallback is therefore disabled below - retain it
            // here in case it needs to be re-enabled for a specific future device report.
            //
            // if (isOldIosWebkit()) {
            //     config.effect = 'fade';
            //     config.fadeEffect = { crossFade: true };
            // } else {
            //     config.effect = 'slide';
            // }
            config.effect = 'slide';

            // Keep zoom touch-only and disable double-click/double-tap toggles.
            // This avoids conflicts with fullscreen switch/navigation gestures.
            if (hasTouchInput()) {
                config.zoom = {
                    maxRatio: params.ZOOM_MAX_RATIO,
                    minRatio: params.ZOOM_MIN_RATIO,
                    toggle: false
                };
            } else {
                config.zoom = false;
            }
        }

        return config;
    }

    // ============================================================================
    // SWIPER INITIALIZATION
    // ============================================================================

    function initializeSwiper(container, mode) {
        startInfoLinkObserver();
        // Swiper configuration constants
        var SWIPER_SPEED = 600; // ms - transition speed between slides
        var ZOOM_MAX_RATIO = 3; // Maximum zoom level
        var ZOOM_MIN_RATIO = 1; // Minimum zoom level (no zoom)
        var LAZY_LOAD_PREV_NEXT_AMOUNT = 2; // Number of slides to preload
        var DEFAULT_SLIDESHOW_DELAY_FALLBACK = 5; // seconds - fallback slideshow delay if not specified

            // Carousel mode breakpoint constants
        var BREAKPOINT_MOBILE = 320;
        var BREAKPOINT_TABLET = 640;
        var BREAKPOINT_DESKTOP = 1024;
        var SLIDES_MOBILE = 2;
        var SLIDES_TABLET = 2;
        var SLIDES_DESKTOP = 3;
        var SPACING_MOBILE = 10;
        var SPACING_TABLET = 15;
        var SPACING_DESKTOP = 20;

        var $container = $(container);
        ensureGalleryId($container);
        if (isGalleryInitialized($container)) {
            return swipers[$container.attr('id')] || null;
        }
        markGalleryInitialized($container);
        applyShuffleOrder($container);
        var galleryId = $container.attr('id');
        var progressiveSettings = getProgressiveSliderSettings($container);
        var progressiveSliderEnabled = mode === 'slider' && progressiveSettings.enabled;

        // Parse configuration from data attributes
        var allPhotos = getContainerPhotos($container);
        var totalCount = getContainerTotalCount($container);

        if (progressiveSliderEnabled && !allPhotos.length) {
            bootstrapProgressiveSlider($container, mode);
            return null;
        }

        // Guard: Swiper (especially with loop:true) crashes on empty containers
        if (!allPhotos.length) {
            // console.warn('[JZSA] No photos for gallery "' + galleryId + '", skipping Swiper init.');
            return null;
        }

        var inlineShowNavigationSetting = readBooleanDataAttr($container, 'data-show-navigation', true);
        var fullscreenShowNavigationSetting = readBooleanDataAttr($container, 'data-fullscreen-show-navigation', inlineShowNavigationSetting);
        var inlineControlsColorSetting = $container.attr('data-controls-color') || '';
        var fullscreenControlsColorSetting = $container.attr('data-fullscreen-controls-color') || inlineControlsColorSetting;
        var inlineVideoControlsColorSetting = $container.attr('data-video-controls-color') || '';
        var fullscreenVideoControlsColorSetting = $container.attr('data-fullscreen-video-controls-color') || inlineVideoControlsColorSetting;
        var inlineInfoFontSizeSetting = getInfoFontSizePx($container, 'data-info-font-size', 12);
        var fullscreenInfoFontSizeSetting = getInfoFontSizePx($container, 'data-fullscreen-info-font-size', inlineInfoFontSizeSetting);
        var inlineInfoFontFamilySetting = getInfoFontFamily($container, 'data-info-font-family', '');
        var fullscreenInfoFontFamilySetting = getInfoFontFamily($container, 'data-fullscreen-info-font-family', inlineInfoFontFamilySetting);
        var inlineInfoFontColorSetting = getInfoFontColor($container, 'data-info-font-color', '');
        var fullscreenInfoFontColorSetting = getInfoFontColor($container, 'data-fullscreen-info-font-color', inlineInfoFontColorSetting);
        var inlineInfoBackgroundColorSetting = getInfoFontColor($container, 'data-info-background-color', '');
        var fullscreenInfoBackgroundColorSetting = getInfoFontColor($container, 'data-fullscreen-info-background-color', inlineInfoBackgroundColorSetting);
        var fullscreenDisplayMaxWidthSetting = readOptionalPositiveIntAttr($container, 'data-fullscreen-display-max-width');
        var fullscreenDisplayMaxHeightSetting = readOptionalPositiveIntAttr($container, 'data-fullscreen-display-max-height');
        var fullscreenCornerRadiusSetting = parseInt($container.attr('data-fullscreen-corner-radius'), 10);
        if (isNaN(fullscreenCornerRadiusSetting) || fullscreenCornerRadiusSetting < 0) {
            fullscreenCornerRadiusSetting = null;
        }
        var inlineVideoControlsAutohideSetting = readBooleanDataAttr($container, 'data-video-controls-autohide', false);
        var fullscreenVideoControlsAutohideSetting = readBooleanDataAttr(
            $container,
            'data-fullscreen-video-controls-autohide',
            inlineVideoControlsAutohideSetting
        );
        var inlineSlideshowAutoresumeSetting = parseSlideshowAutoresumeAttr($container.attr('data-slideshow-autoresume'), 30);
        var fullscreenSlideshowAutoresumeSetting = parseSlideshowAutoresumeAttr(
            $container.attr('data-fullscreen-slideshow-autoresume'),
            inlineSlideshowAutoresumeSetting
        );
        var mosaicOpacitySetting = parseFloat($container.attr('data-mosaic-opacity'));
        if (isNaN(mosaicOpacitySetting)) {
            mosaicOpacitySetting = 0.3;
        }
        var fullscreenMosaicOpacitySetting = parseFloat($container.attr('data-fullscreen-mosaic-opacity'));
        if (isNaN(fullscreenMosaicOpacitySetting)) {
            fullscreenMosaicOpacitySetting = 0.3;
        }
        var lightboxMosaicOpacitySetting = parseFloat($container.attr('data-lightbox-mosaic-opacity'));
        if (isNaN(lightboxMosaicOpacitySetting)) {
            lightboxMosaicOpacitySetting = 0.3;
        }

        var config = {
            // Photo data
            allPhotos: allPhotos,
            totalCount: totalCount,
            progressiveSlider: progressiveSliderEnabled,
            progressiveChunkSize: progressiveSettings.chunkSize,

            // Slideshow settings ('auto', 'manual', or 'disabled')
            slideshow: $container.attr('data-slideshow') || 'disabled',
            slideshowDelay: parseInt($container.attr('data-slideshow-delay')) || DEFAULT_SLIDESHOW_DELAY_FALLBACK,
            fullscreenSlideshow: $container.attr('data-fullscreen-slideshow') || 'disabled',
            fullscreenSlideshowDelay: parseInt($container.attr('data-fullscreen-slideshow-delay')) || DEFAULT_SLIDESHOW_DELAY_FALLBACK,
            lightboxSlideshow: $container.attr('data-lightbox-slideshow') || 'disabled',
            lightboxSlideshowDelay: parseInt($container.attr('data-lightbox-slideshow-delay')) || DEFAULT_SLIDESHOW_DELAY_FALLBACK,
            slideshowAutoresume: inlineSlideshowAutoresumeSetting,
            fullscreenSlideshowAutoresume: fullscreenSlideshowAutoresumeSetting,

            // Display settings
            loop: !progressiveSliderEnabled && allPhotos.length >= 4, // Loop requires enough slides for Swiper to work properly
            rewind: false,
            interactionLock: $container.attr('data-interaction-lock') === 'true',
            fullscreenToggle:
                $container.attr('data-fullscreen-toggle') || 'button-only',
            lightboxToggle: $container.attr('data-lightbox-toggle') || 'disabled',
            fullscreenMosaic: $container.attr('data-fullscreen-mosaic') === 'true',
            lightboxMosaic: $container.attr('data-lightbox-mosaic') === 'true',
            startAt: $container.attr('data-start-at') || '1',
            showNavigation: inlineShowNavigationSetting,
            fullscreenShowNavigation: fullscreenShowNavigationSetting,
            controlsColor: inlineControlsColorSetting,
            fullscreenControlsColor: fullscreenControlsColorSetting,
            videoControlsColor: inlineVideoControlsColorSetting,
            fullscreenVideoControlsColor: fullscreenVideoControlsColorSetting,
            infoFontSize: inlineInfoFontSizeSetting,
            fullscreenInfoFontSize: fullscreenInfoFontSizeSetting,
            infoFontFamily: inlineInfoFontFamilySetting,
            fullscreenInfoFontFamily: fullscreenInfoFontFamilySetting,
            infoFontColor: inlineInfoFontColorSetting,
            fullscreenInfoFontColor: fullscreenInfoFontColorSetting,
            infoBackgroundColor: inlineInfoBackgroundColorSetting,
            fullscreenInfoBackgroundColor: fullscreenInfoBackgroundColorSetting,
            fullscreenDisplayMaxWidth: fullscreenDisplayMaxWidthSetting,
            fullscreenDisplayMaxHeight: fullscreenDisplayMaxHeightSetting,
            fullscreenCornerRadius: fullscreenCornerRadiusSetting,
            videoControlsAutohide: inlineVideoControlsAutohideSetting,
            fullscreenVideoControlsAutohide: fullscreenVideoControlsAutohideSetting,
            albumTitle: $container.attr('data-album-title') || '',
            initialSlide: 0,
            initialGlobalSlide: 0,

            // Mosaic settings
            mosaic: $container.attr('data-mosaic') === 'true',
            mosaicPosition: $container.attr('data-mosaic-position') || 'right',
            mosaicCount: parseInt($container.attr('data-mosaic-count'), 10) || 0, // 0 = auto
            mosaicGap: parseInt($container.attr('data-mosaic-gap'), 10) || 8,
            mosaicOpacity: mosaicOpacitySetting,
            mosaicBackground: $container.attr('data-mosaic-background') || '',
            fullscreenMosaicPosition: $container.attr('data-fullscreen-mosaic-position') || 'bottom',
            fullscreenMosaicLayout: $container.attr('data-fullscreen-mosaic-layout') || 'outer',
            fullscreenMosaicCount: parseInt($container.attr('data-fullscreen-mosaic-count'), 10) || 0,
            fullscreenMosaicGap: parseInt($container.attr('data-fullscreen-mosaic-gap'), 10) || 8,
            fullscreenMosaicOpacity: fullscreenMosaicOpacitySetting,
            fullscreenMosaicBackground: $container.attr('data-fullscreen-mosaic-background') || '',
            fullscreenMosaicCornerRadius: readOptionalNonNegativeIntAttr($container, 'data-fullscreen-mosaic-corner-radius'),
            lightboxMosaicPosition: $container.attr('data-lightbox-mosaic-position') || 'bottom',
            lightboxMosaicLayout: $container.attr('data-lightbox-mosaic-layout') || 'outer',
            lightboxMosaicCount: parseInt($container.attr('data-lightbox-mosaic-count'), 10) || 0,
            lightboxMosaicGap: parseInt($container.attr('data-lightbox-mosaic-gap'), 10) || 8,
            lightboxMosaicOpacity: lightboxMosaicOpacitySetting,
            lightboxMosaicBackground: $container.attr('data-lightbox-mosaic-background') || '',
            lightboxMosaicCornerRadius: readOptionalNonNegativeIntAttr($container, 'data-lightbox-mosaic-corner-radius')
        };

        // Safe default: show inline play/pause only when normal-mode slideshow is enabled.
        // Fullscreen controls are handled separately via .jzsa-is-fullscreen styling.
        $container.toggleClass('jzsa-inline-slideshow-controls', config.slideshow !== 'disabled');

        // Calculate initial slide based on startAt setting
        var startAtRaw = (config.startAt || 'random').toString().toLowerCase();
        if (progressiveSliderEnabled) {
            var bootstrappedGlobalIndex = parseInt($container.data('jzsaProgressiveInitialGlobalIndex'), 10);
            if (!isNaN(bootstrappedGlobalIndex) && bootstrappedGlobalIndex >= 0 && bootstrappedGlobalIndex < totalCount) {
                config.initialGlobalSlide = bootstrappedGlobalIndex;
            } else if (startAtRaw === 'random') {
                config.initialGlobalSlide = Math.floor(Math.random() * totalCount);
            } else {
                var progressiveRequested = parseInt(startAtRaw, 10);
                if (isNaN(progressiveRequested) || progressiveRequested < 1 || progressiveRequested > totalCount) {
                    progressiveRequested = 1;
                }
                config.initialGlobalSlide = progressiveRequested - 1;
            }
            var progressiveLocalIndex = findPhotoLocalIndex(allPhotos, config.initialGlobalSlide);
            config.initialSlide = progressiveLocalIndex >= 0 ? progressiveLocalIndex : 0;
        } else {
            if (startAtRaw === 'random') {
                if (totalCount > 0) {
                    config.initialSlide = Math.floor(Math.random() * totalCount);
                }
            } else {
                var requested = parseInt(startAtRaw, 10);
                if (isNaN(requested) || requested < 1 || requested > totalCount) {
                    requested = 1; // Out of range or invalid -> start at 1
                }
                config.initialSlide = requested - 1;
            }
        }

        // Extract config values for easier access
        var allPhotos = config.allPhotos;
        var totalCount = config.totalCount;
        var slideshow = config.slideshow;
        var slideshowDelay = config.slideshowDelay;
        var fullscreenSlideshow = config.fullscreenSlideshow;
        var fullscreenSlideshowDelay = config.fullscreenSlideshowDelay;
        var slideshowAutoresume = config.slideshowAutoresume;
        var fullscreenSlideshowAutoresume = config.fullscreenSlideshowAutoresume;
        var loop = config.loop;
        var rewind = config.rewind;
        var interactionLock = config.interactionLock;
        var fullscreenToggle = interactionLock ? 'disabled' : config.fullscreenToggle;
        var showLinkButton = readBooleanDataAttr($container, 'data-show-link-button', false);
        var showDownloadButton = readBooleanDataAttr($container, 'data-show-download-button', false);
        var albumUrl = $container.attr('data-album-url') || '';
        var showNavigation = config.showNavigation;
        var fullscreenShowNavigation = config.fullscreenShowNavigation;
        var controlsColor = config.controlsColor;
        var fullscreenControlsColor = config.fullscreenControlsColor;
        var videoControlsColor = config.videoControlsColor;
        var fullscreenVideoControlsColor = config.fullscreenVideoControlsColor;
        var videoControlsAutohide = config.videoControlsAutohide;
        var fullscreenVideoControlsAutohide = config.fullscreenVideoControlsAutohide;
        var albumTitle = config.albumTitle;
        var initialSlide = config.initialSlide;
        var progressiveSlider = config.progressiveSlider;
        var mosaic = config.mosaic;
        var mosaicPosition = config.mosaicPosition;
        var mosaicCount = config.mosaicCount;
        var mosaicOpacity = config.mosaicOpacity;
        var fullscreenMosaic = config.fullscreenMosaic;
        var lightboxMosaic = config.lightboxMosaic;
        var fullscreenMosaicPosition = config.fullscreenMosaicPosition;

        // console.log('📸 Initializing Swiper for gallery:', galleryId);
            // console.log('  - Mode:', mode);
            // console.log('  - Total photos:', totalCount);
            // console.log('  - Initial photos loaded:', allPhotos.length);
            // console.log('  - startAt setting:', startAt, '=> initial slide index (0-based):', initialSlide, '/', totalCount);

        // Debug: Log configuration values
        // console.log('🔍 Configuration debug:');
        // console.log('  - data-fullscreen-slideshow-delay attribute:', $container.attr('data-fullscreen-slideshow-delay'));
        // console.log('  - fullscreenSlideshowDelay parsed:', fullscreenSlideshowDelay);
        // console.log('  - fullscreenSlideshowDelay in ms:', fullscreenSlideshowDelay * MILLISECONDS_PER_SECOND);

        // Two-phase single bootstrap caused visible re-render flicker on some pages.
        // Keep slider mode one-pass for stable rendering.
        var useDeferredSingleFirstPaint = false;
        // Slides load when they are shown or about to be (see loadNearbySlidePreviews),
        // never the whole album at once. The gallery's viewer (mode 'slideshow') is built
        // hidden at page load and may never be opened.
        var shouldUseLazyHints = mode === 'slider' || mode === 'slideshow' || mode === 'carousel';
        var lightboxEnabled = !interactionLock && !!config.lightboxToggle && config.lightboxToggle !== 'disabled';
        var carouselFsEnabled = fullscreenToggle !== 'disabled';
        var showCarouselTileFullscreenButtons =
            mode === 'carousel' && !interactionLock && (carouselFsEnabled || lightboxEnabled);
        var showCarouselTileLinkButtons =
            mode === 'carousel' && !interactionLock && showLinkButton && !!albumUrl;
        var showCarouselTileDownloadButtons =
            mode === 'carousel' && !interactionLock && showDownloadButton;
        $container.toggleClass('jzsa-carousel-tile-fs-enabled', showCarouselTileFullscreenButtons);
        var zoneFormats = readInfoZoneFormats($container);
        $container.attr('data-has-active-bottom-center', (zoneFormats.inline['info-bottom'] || '') ? 'true' : 'false');
        var slidesRenderOptions = {
            mode: mode,
            showCarouselTileFullscreenButtons: showCarouselTileFullscreenButtons,
            carouselLightboxEnabled: lightboxEnabled,
            carouselFsEnabled: carouselFsEnabled,
            showCarouselTileLinkButtons: showCarouselTileLinkButtons,
            showCarouselTileDownloadButtons: showCarouselTileDownloadButtons,
            carouselAlbumUrl: albumUrl,
            carouselContainer: $container,
            carouselZoneFormats: zoneFormats,
            carouselTotalCount: totalCount,
            carouselAlbumTitle: albumTitle,
            lazyHints: shouldUseLazyHints,
            eagerIndex: initialSlide,
            // Asked each time slides are built: the gallery may have its URLs by then.
            deferSrc: function() {
                return $container.hasClass('jzsa-gallery-slideshow') &&
                    !!$('#' + ($container.attr('id') || '').replace(/-slideshow$/, '')).data('jzsaDirectMediaDeferred');
            }
        };

        function renderSwiperBootstrapSlides() {
            if (useDeferredSingleFirstPaint) {
                var bootstrapPhoto = allPhotos[initialSlide] || allPhotos[0];
                $container.find('.swiper-wrapper').html(
                    buildSlidesHtml(bootstrapPhoto ? [bootstrapPhoto] : [], {
                        mode: mode,
                        showCarouselTileFullscreenButtons: showCarouselTileFullscreenButtons,
                        lazyHints: true,
                        eagerIndex: 0
                    })
                );
                return;
            }

            $container.find('.swiper-wrapper').html(buildSlidesHtml(allPhotos, slidesRenderOptions));
        }

        renderSwiperBootstrapSlides();

        // --------------------------------------------------------------------
        // Mosaic thumbnail strip
        // --------------------------------------------------------------------

        var mosaicSwiper = null;
        var mosaicPageSize = 1;
        if (mosaic) {
            var $mosaicContainer = $('#' + galleryId + '-mosaic');
            if ($mosaicContainer.length) {
                var $mosaicViewport = $mosaicContainer.children('.jzsa-mosaic-viewport');
                if (!$mosaicViewport.length) {
                    var $existingMosaicWrapper = $mosaicContainer.children('.swiper-wrapper').first();
                    $mosaicViewport = $('<div class="jzsa-mosaic-viewport swiper"></div>');
                    if ($existingMosaicWrapper.length) {
                        $existingMosaicWrapper.wrap($mosaicViewport);
                        $mosaicViewport = $mosaicContainer.children('.jzsa-mosaic-viewport').first();
                    } else {
                        $mosaicViewport.append('<div class="swiper-wrapper"></div>');
                        $mosaicContainer.append($mosaicViewport);
                    }
                }
                var isVerticalMosaic = (mosaicPosition === 'left' || mosaicPosition === 'right');
                if (isVerticalMosaic) {
                    $mosaicContainer.addClass('jzsa-mosaic-vertical');
                    $mosaicViewport.addClass('jzsa-mosaic-vertical');
                }
                // Build thumb slides
                var thumbSlidesHtml = '';
                allPhotos.forEach(function(photo) {
                    var thumbUrl = photo.type === 'video'
                        ? (photo.thumb || photo.preview || photo.full)
                        : directMediaUrl(photo.thumb || photo.preview || photo.full);
                    thumbSlidesHtml += '<div class="swiper-slide">' +
                        '<span class="jzsa-mosaic-thumb-inner">' +
                        '<img src="' + thumbUrl + '" alt="Thumb" loading="lazy" referrerpolicy="no-referrer" />' +
                        '</span></div>';
                });
                $mosaicViewport.find('.swiper-wrapper').html(thumbSlidesHtml);

                var mosaicGap = config.mosaicGap;
                var mosaicThumbCount = allPhotos.length;
                $mosaicContainer[0].style.setProperty('--jzsa-mosaic-opacity', mosaicOpacity);
                if (config.mosaicBackground) {
                    $mosaicContainer[0].style.setProperty('--jzsa-mosaic-background', config.mosaicBackground);
                }
                var MOSAIC_TARGET_THUMB_SIZE = 100; // px – ideal thumb size for auto-count
                var MOSAIC_ARROW_LANE = 36;
                var mosaicHasArrows = false;

                function preserveMainAlbumSpace(mosaicExtent, vertical) {
                    var wrapperEl = $mosaicContainer.parent()[0];
                    if (!wrapperEl) return;
                    var albumEl = $container[0];
                    var viewerOpen = albumEl.classList.contains('jzsa-is-fullscreen') ||
                        albumEl.classList.contains('jzsa-pseudo-fullscreen') ||
                        albumEl.classList.contains('jzsa-lightbox-active') ||
                        albumEl.ownerDocument.fullscreenElement === albumEl ||
                        albumEl.ownerDocument.webkitFullscreenElement === albumEl;
                    var hidden = false;
                    if (!viewerOpen) {
                        var wrapperRect = wrapperEl.getBoundingClientRect();
                        var available = vertical ? wrapperRect.width : wrapperRect.height;
                        if (available > 0) {
                            var wrapperStyle = window.getComputedStyle(wrapperEl);
                            var gap = parseFloat(wrapperStyle[vertical ? 'columnGap' : 'rowGap']);
                            if (!Number.isFinite(gap)) gap = 8;
                            // Keep at least one 44px primary control target in the main image viewport.
                            hidden = available - mosaicExtent - gap < 44;
                        }
                    }
                    $mosaicContainer.toggleClass('jzsa-mosaic-pdl-hidden', hidden);
                    if (window.JZSALayoutInlineAdapter && window.JZSALayoutInlineAdapter.setExternalDegradation) {
                        window.JZSALayoutInlineAdapter.setExternalDegradation(albumEl, wrapperEl, hidden);
                    }
                    if (albumEl.swiper && !albumEl.swiper.destroyed) albumEl.swiper.update();
                }

                function getMosaicAvailableLength(includeArrowLanes) {
                    var $wrapper = $mosaicContainer.parent();
                    var mobile = window.innerWidth <= 480;
                    var availableLength;
                    if (mobile) {
                        availableLength = $wrapper.width() || 400;
                    } else if (mosaicPosition === 'left' || mosaicPosition === 'right') {
                        var wrapperH = $wrapper.height();
                        var albumH = $container.height();
                        availableLength = (wrapperH > 0 ? wrapperH : albumH) || 300;
                    } else {
                        availableLength = $wrapper.width() || 400;
                    }
                    if (includeArrowLanes && !mobile) {
                        availableLength = Math.max(1, availableLength - (MOSAIC_ARROW_LANE * 2));
                    }
                    return availableLength;
                }

                // Calculate how many thumbs fit in the available space.
                function computeAutoMosaicCount(includeArrowLanes) {
                    var availableLength = getMosaicAvailableLength(includeArrowLanes);
                    // How many thumbs of MOSAIC_TARGET_THUMB_SIZE fit?
                    var fitCount = Math.floor((availableLength + mosaicGap) / (MOSAIC_TARGET_THUMB_SIZE + mosaicGap));
                    return Math.max(1, fitCount);
                }

                function getEffectiveMosaicCount() {
                    var mobile = window.innerWidth <= 480;
                    var explicitCount = mosaicCount > 0;
                    var rawFullCount = explicitCount ? mosaicCount : computeAutoMosaicCount(false);
                    var fullCount = clampMosaicVisibleCount(rawFullCount, mosaicThumbCount);
                    mosaicHasArrows = !mobile && mosaicThumbCount > fullCount;
                    var rawCount = explicitCount ? mosaicCount : computeAutoMosaicCount(mosaicHasArrows);
                    return clampMosaicVisibleCount(rawCount, mosaicThumbCount);
                }

                function buildMosaicConfig(startSlide) {
                    var mobile = window.innerWidth <= 480;
                    var count = getEffectiveMosaicCount();
                    var cfg = {
                        spaceBetween: mosaicGap,
                        freeMode: false,
                        watchSlidesProgress: true,
                        slideToClickedSlide: true,
                        initialSlide: startSlide,
                        watchOverflow: true,
                        slidesPerView: count,
                        slidesPerGroup: count
                    };

                    if (mobile) {
                        cfg.direction = 'horizontal';
                    } else if (mosaicPosition === 'left' || mosaicPosition === 'right') {
                        cfg.direction = 'vertical';
                    } else {
                        cfg.direction = 'horizontal';
                    }

                    return cfg;
                }

                function resizeMosaic() {
                    var mobile = window.innerWidth <= 480;
                    if (mobile) {
                        $mosaicContainer.css({ width: '', height: '' });
                        $mosaicContainer.removeClass('jzsa-mosaic-has-arrows');
                        $mosaicViewport.removeClass('jzsa-mosaic-has-arrows');
                        preserveMainAlbumSpace(80, false);
                        if (mosaicSwiper && !mosaicSwiper.destroyed) mosaicSwiper.update();
                        return;
                    }
                    var count = getEffectiveMosaicCount();
                    var availableLength = getMosaicAvailableLength(mosaicHasArrows);
                    var thumbSize = (availableLength - (mosaicGap * (count - 1))) / count;
                    thumbSize = Math.max(1, Math.floor(thumbSize));
                    $mosaicContainer.toggleClass('jzsa-mosaic-has-arrows', mosaicHasArrows);
                    $mosaicViewport.toggleClass('jzsa-mosaic-has-arrows', mosaicHasArrows);
                    $mosaicContainer[0].style.setProperty('--jzsa-mosaic-arrow-lane', MOSAIC_ARROW_LANE + 'px');
                    if (mosaicPosition === 'left' || mosaicPosition === 'right') {
                        $mosaicContainer.css({ width: thumbSize + 'px', height: '' });
                    } else {
                        $mosaicContainer.css({ width: '', height: thumbSize + 'px' });
                    }
                    preserveMainAlbumSpace(thumbSize, mosaicPosition === 'left' || mosaicPosition === 'right');
                    mosaicPageSize = count;
                    if (mosaicSwiper && !mosaicSwiper.destroyed) {
                        mosaicSwiper.params.slidesPerView = count;
                        mosaicSwiper.params.slidesPerGroup = count;
                        mosaicSwiper.update();
                    }
                }

                mosaicSwiper = new Swiper($mosaicViewport[0], buildMosaicConfig(initialSlide));
                resizeMosaic();
                mosaicPageSize = getEffectiveMosaicCount();

                // Deferred layout pass to pick up correct dimensions after first paint.
                var raf = window.requestAnimationFrame || function(cb) { window.setTimeout(cb, 16); };
                raf(function() { raf(resizeMosaic); });

                // Navigation arrows
                if (!$mosaicContainer.find('.jzsa-mosaic-arrow-prev').length) {
                    $mosaicContainer.append(
                        '<button type="button" class="jzsa-mosaic-arrow jzsa-mosaic-arrow-prev swiper-button-prev" aria-label="Previous page"></button>' +
                        '<button type="button" class="jzsa-mosaic-arrow jzsa-mosaic-arrow-next swiper-button-next" aria-label="Next page"></button>'
                    );
                    $mosaicContainer.on('click', '.jzsa-mosaic-arrow-prev', function(e) {
                        e.preventDefault();
                        if (mosaicSwiper && !mosaicSwiper.destroyed) { mosaicSwiper.slidePrev(); }
                    });
                    $mosaicContainer.on('click', '.jzsa-mosaic-arrow-next', function(e) {
                        e.preventDefault();
                        if (mosaicSwiper && !mosaicSwiper.destroyed) { mosaicSwiper.slideNext(); }
                    });
                }

                // Resize observer for dynamic layout
                if (typeof ResizeObserver !== 'undefined') {
                    var wrapperEl = $mosaicContainer.parent()[0];
                    if (wrapperEl) {
                        var mosaicResizeObserver = new ResizeObserver(function() { resizeMosaic(); });
                        mosaicResizeObserver.observe(wrapperEl);
                    }
                }

                // Window resize: rebuild mosaic direction if orientation changes
                $(window).on('resize.jzsaMosaic-' + galleryId, function() {
                    if (!mosaicSwiper || mosaicSwiper.destroyed) { return; }
                    resizeMosaic();
                    var newCfg = buildMosaicConfig(0);
                    if (mosaicSwiper.params.direction !== newCfg.direction) {
                        var currentSlide = mosaicSwiper.activeIndex;
                        mosaicSwiper.destroy(true, true);
                        mosaicSwiper = new Swiper($mosaicViewport[0], buildMosaicConfig(currentSlide));
                    }
                });
            }
        }

        function buildMosaicThumbSlidesHtml(photos) {
            var html = '';
            photos.forEach(function(photo, index) {
                var thumbUrl = photo.thumb || photo.preview || photo.full;
                var alt = photo.type === 'video' ? 'Video thumbnail ' : 'Photo thumbnail ';
                html += '<div class="swiper-slide">' +
                    '<span class="jzsa-mosaic-thumb-inner">' +
                    '<img src="' + thumbUrl + '" alt="' + alt + (index + 1) + '" loading="lazy" referrerpolicy="no-referrer" />' +
                    '</span></div>';
            });
            return html;
        }

        function setupFullscreenMosaic(swiper) {
            if ((!fullscreenMosaic && !lightboxMosaic) || !swiper || !allPhotos.length) {
                return null;
            }

            var fullscreenMosaicId = galleryId + '-fullscreen-mosaic';
            var $fullscreenMosaic = $('#' + fullscreenMosaicId);
            if (!$fullscreenMosaic.length) {
                $fullscreenMosaic = $(
                    '<div class="jzsa-fullscreen-mosaic jzsa-mosaic swiper" id="' + fullscreenMosaicId + '" aria-hidden="true">' +
                        '<div class="swiper-wrapper"></div>' +
                    '</div>'
                );
                $container.append($fullscreenMosaic);
            }

            var fullscreenMosaicThumbCount = allPhotos.length;
            $fullscreenMosaic.find('.swiper-wrapper').html(buildMosaicThumbSlidesHtml(allPhotos));
            var FULLSCREEN_MOSAIC_TARGET_THUMB_SIZE = 86;
            // In a smaller viewer (a phone, a small lightbox) the mosaic uses
            // smaller thumbnails, so its strip takes less of the photo: at most
            // 15% of the viewer's shorter side, but never under 40 px.
            var FULLSCREEN_MOSAIC_MIN_THUMB_SIZE = 40;
            var FULLSCREEN_MOSAIC_THUMB_SHARE = 0.15;
            var VIEWER_MOSAIC_MIN_CROSS_SIZE = 140;
            function fullscreenMosaicTargetThumbSize() {
                var element = $container[0];
                var shorter = Math.min(element.clientWidth || window.innerWidth, element.clientHeight || window.innerHeight);
                return Math.max(FULLSCREEN_MOSAIC_MIN_THUMB_SIZE, Math.min(FULLSCREEN_MOSAIC_TARGET_THUMB_SIZE,
                    Math.floor(shorter * FULLSCREEN_MOSAIC_THUMB_SHARE)));
            }
            var fullscreenMosaicEffectiveCount = 1;
            var fullscreenMosaicThumbSize = 1;
            var fullscreenMosaicPageStart = 0;
            var fullscreenMosaicVertical = false;
            var viewerMosaicEnabled = false;
            var FULLSCREEN_MOSAIC_ARROW_LANE = 42;

            if (!$fullscreenMosaic.find('.jzsa-mosaic-arrow-prev').length) {
                $fullscreenMosaic.append(
                    '<button type="button" class="jzsa-mosaic-arrow jzsa-mosaic-arrow-prev swiper-button-prev" aria-label="Previous thumbnails"></button>' +
                    '<button type="button" class="jzsa-mosaic-arrow jzsa-mosaic-arrow-next swiper-button-next" aria-label="Next thumbnails"></button>'
                );
            }

            function isFullscreenMosaicVertical() {
                return window.innerWidth > 480 && (fullscreenMosaicPosition === 'left' || fullscreenMosaicPosition === 'right');
            }

            function getFullscreenMosaicRailGeometry() {
                var vertical = isFullscreenMosaicVertical();
                var containerRect = $container[0].getBoundingClientRect();
                var containerLength = vertical ? containerRect.height : containerRect.width;
                if (!containerLength || containerLength <= 0) {
                    containerLength = vertical ? (window.innerHeight || 600) : (window.innerWidth || 800);
                }
                var mosaicEl = $fullscreenMosaic[0];
                var originalStyle = {
                    left: mosaicEl.style.left,
                    right: mosaicEl.style.right,
                    top: mosaicEl.style.top,
                    bottom: mosaicEl.style.bottom,
                    width: mosaicEl.style.width,
                    height: mosaicEl.style.height
                };
                mosaicEl.style.left = '';
                mosaicEl.style.right = '';
                mosaicEl.style.top = '';
                mosaicEl.style.bottom = '';
                mosaicEl.style.width = '';
                mosaicEl.style.height = '';
                var startOffset = 0;
                var endOffset = 0;
                var computedStyle = window.getComputedStyle ? window.getComputedStyle($fullscreenMosaic[0]) : null;
                if (computedStyle) {
                    startOffset = parseFloat(vertical ? computedStyle.top : computedStyle.left);
                    endOffset = parseFloat(vertical ? computedStyle.bottom : computedStyle.right);
                    startOffset = isNaN(startOffset) ? 0 : startOffset;
                    endOffset = isNaN(endOffset) ? 0 : endOffset;
                }
                var rect = $fullscreenMosaic[0].getBoundingClientRect();
                var length = vertical ? rect.height : rect.width;
                mosaicEl.style.left = originalStyle.left;
                mosaicEl.style.right = originalStyle.right;
                mosaicEl.style.top = originalStyle.top;
                mosaicEl.style.bottom = originalStyle.bottom;
                mosaicEl.style.width = originalStyle.width;
                mosaicEl.style.height = originalStyle.height;
                var measuredLength = containerLength - startOffset - endOffset;
                if (measuredLength > 0) {
                    length = measuredLength;
                }
                if (length > 0) {
                    return {
                        vertical: vertical,
                        containerLength: containerLength,
                        startOffset: startOffset,
                        endOffset: endOffset,
                        availableLength: length
                    };
                }
                return {
                    vertical: vertical,
                    containerLength: containerLength,
                    startOffset: 0,
                    endOffset: 0,
                    availableLength: containerLength
                };
            }

            function computeAutoFullscreenMosaicCount() {
                var availableLength = Math.max(1, getFullscreenMosaicRailGeometry().availableLength - (FULLSCREEN_MOSAIC_ARROW_LANE * 2));
                var fitCount = Math.floor((availableLength + config.fullscreenMosaicGap) / (fullscreenMosaicTargetThumbSize() + config.fullscreenMosaicGap));
                return Math.max(1, fitCount);
            }

            function getEffectiveFullscreenMosaicCount() {
                var rawCount = config.fullscreenMosaicCount > 0 ? config.fullscreenMosaicCount : computeAutoFullscreenMosaicCount();
                return clampMosaicVisibleCount(rawCount, fullscreenMosaicThumbCount);
            }

            function applyFullscreenMosaicSlideSize(thumbSize, vertical) {
                $fullscreenMosaic.find('.swiper-slide').each(function(index) {
                    this.style.setProperty('flex-basis', thumbSize + 'px', 'important');
                    this.style.setProperty('flex-shrink', '0', 'important');
                    if (vertical) {
                        this.style.removeProperty('width');
                        this.style.setProperty('height', thumbSize + 'px', 'important');
                        this.style.marginRight = '0px';
                        this.style.marginBottom = index < fullscreenMosaicThumbCount - 1 ? config.fullscreenMosaicGap + 'px' : '0px';
                    } else {
                        this.style.setProperty('width', thumbSize + 'px', 'important');
                        this.style.removeProperty('height');
                        this.style.marginRight = index < fullscreenMosaicThumbCount - 1 ? config.fullscreenMosaicGap + 'px' : '0px';
                        this.style.marginBottom = '0px';
                    }
                });
            }

            function positionFullscreenMosaicPage(pageStart) {
                var maxStart = Math.max(0, fullscreenMosaicThumbCount - fullscreenMosaicEffectiveCount);
                fullscreenMosaicPageStart = Math.max(0, Math.min(pageStart, maxStart));
                var offset = fullscreenMosaicPageStart * (fullscreenMosaicThumbSize + config.fullscreenMosaicGap);
                var transform = fullscreenMosaicVertical ?
                    'translate3d(0px, -' + offset + 'px, 0px)' :
                    'translate3d(-' + offset + 'px, 0px, 0px)';
                $fullscreenMosaic.find('.swiper-wrapper').css({
                    flexDirection: fullscreenMosaicVertical ? 'column' : 'row',
                    transform: transform,
                    transitionDuration: '0ms'
                });
            }

            function resizeFullscreenMosaic() {
                var rail = getFullscreenMosaicRailGeometry();
                var vertical = rail.vertical;
                var viewerOpen = isFullscreen($container[0]) || $container.hasClass('jzsa-is-fullscreen') ||
                    $container.hasClass('jzsa-pseudo-fullscreen') || $container.hasClass('jzsa-lightbox-active');
                // A viewer under VIEWER_MOSAIC_MIN_CROSS_SIZE across the strip has
                // no room for the strip beside the photo and its arrows.
                var crossSize = vertical ? $container[0].clientWidth : $container[0].clientHeight;
                var pdlHidden = viewerMosaicEnabled && viewerOpen &&
                    (rail.availableLength < (FULLSCREEN_MOSAIC_ARROW_LANE * 2 + 44) ||
                        (crossSize > 0 && crossSize < VIEWER_MOSAIC_MIN_CROSS_SIZE));
                $fullscreenMosaic.toggleClass('jzsa-mosaic-pdl-hidden', pdlHidden);
                if (window.JZSALayoutInlineAdapter && window.JZSALayoutInlineAdapter.setExternalDegradation) {
                    window.JZSALayoutInlineAdapter.setExternalDegradation($container[0], $fullscreenMosaic[0], pdlHidden);
                }
                var count = getEffectiveFullscreenMosaicCount();
                var availableLength = Math.max(1, rail.availableLength - (FULLSCREEN_MOSAIC_ARROW_LANE * 2));
                var thumbSize = (availableLength - (config.fullscreenMosaicGap * (count - 1))) / count;
                thumbSize = Math.max(1, Math.floor(thumbSize));
                thumbSize = Math.min(thumbSize, fullscreenMosaicTargetThumbSize());
                var renderedLength = (thumbSize * count) + (config.fullscreenMosaicGap * (count - 1));
                var railLength = renderedLength + (FULLSCREEN_MOSAIC_ARROW_LANE * 2);
                var centeredOffset = Math.max(0, Math.floor((rail.availableLength - railLength) / 2));
                fullscreenMosaicVertical = vertical;
                fullscreenMosaicEffectiveCount = count;
                fullscreenMosaicThumbSize = thumbSize;
                $fullscreenMosaic.toggleClass('jzsa-mosaic-vertical', vertical);
                $fullscreenMosaic[0].style.setProperty('--jzsa-fullscreen-mosaic-arrow-lane', FULLSCREEN_MOSAIC_ARROW_LANE + 'px');
                $fullscreenMosaic[0].style.setProperty('--jzsa-fullscreen-mosaic-thumb-size', thumbSize + 'px');
                $container[0].style.setProperty('--jzsa-fullscreen-mosaic-strip-height', thumbSize + 'px');
                applyFullscreenMosaicSlideSize(thumbSize, vertical);
                if (vertical) {
                    $fullscreenMosaic.css({
                        left: '',
                        right: '',
                        top: (rail.startOffset + centeredOffset) + 'px',
                        bottom: 'auto',
                        width: thumbSize + 'px',
                        height: railLength + 'px'
                    });
                } else {
                    $fullscreenMosaic.css({
                        left: (rail.startOffset + centeredOffset) + 'px',
                        right: 'auto',
                        top: '',
                        bottom: '',
                        width: railLength + 'px',
                        height: thumbSize + 'px'
                    });
                }
                positionFullscreenMosaicPage(fullscreenMosaicPageStart);
            }

            function applyExpandedMosaicSettings(settings) {
                viewerMosaicEnabled = settings.enabled;
                fullscreenMosaicPosition = settings.position;
                config.fullscreenMosaicCount = settings.count;
                config.fullscreenMosaicGap = settings.gap;
                config.fullscreenMosaicOpacity = settings.opacity;
                config.fullscreenMosaicBackground = settings.background;

                $container.attr('data-fullscreen-mosaic', settings.enabled ? 'true' : 'false');
                $container.attr('data-fullscreen-mosaic-position', settings.position);
                $container.attr('data-fullscreen-mosaic-layout', settings.layout);
                $fullscreenMosaic[0].style.setProperty('--jzsa-mosaic-opacity', settings.opacity);
                if (settings.background) {
                    $fullscreenMosaic[0].style.setProperty('--jzsa-mosaic-background', settings.background);
                } else {
                    $fullscreenMosaic[0].style.removeProperty('--jzsa-mosaic-background');
                }
                if (typeof settings.cornerRadius === 'number' && settings.cornerRadius >= 0) {
                    $fullscreenMosaic[0].style.setProperty('--jzsa-fullscreen-mosaic-corner-radius', settings.cornerRadius + 'px');
                } else {
                    $fullscreenMosaic[0].style.removeProperty('--jzsa-fullscreen-mosaic-corner-radius');
                }
                resizeFullscreenMosaic();
                syncFullscreenMosaic();
                updateFullscreenMosaicState();
            }

            resizeFullscreenMosaic();

            function layoutVisibleFullscreenMosaic() {
                if (!$fullscreenMosaic.is(':visible')) {
                    return;
                }
                resizeFullscreenMosaic();
                syncFullscreenMosaic();
            }

            function scheduleVisibleFullscreenMosaicLayout() {
                var raf = window.requestAnimationFrame || function(cb) { window.setTimeout(cb, 16); };
                raf(function() {
                    raf(layoutVisibleFullscreenMosaic);
                });
            }

            $fullscreenMosaic.on('click', '.swiper-slide', function(e) {
                e.stopPropagation();
                var index = $(this).index();
                if (index < 0) {
                    return;
                }
                if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
                    swiper.slideToLoop(index);
                } else {
                    swiper.slideTo(index);
                }
            });

            $fullscreenMosaic.on('click', '.jzsa-mosaic-arrow-prev', function(e) {
                e.preventDefault();
                e.stopPropagation();
                positionFullscreenMosaicPage(fullscreenMosaicPageStart - fullscreenMosaicEffectiveCount);
            });

            $fullscreenMosaic.on('click', '.jzsa-mosaic-arrow-next', function(e) {
                e.preventDefault();
                e.stopPropagation();
                positionFullscreenMosaicPage(fullscreenMosaicPageStart + fullscreenMosaicEffectiveCount);
            });

            function syncFullscreenMosaic() {
                var activeRealIndex = (typeof swiper.realIndex === 'number') ? swiper.realIndex : swiper.activeIndex;
                var activeThumbIndex = Math.min(activeRealIndex, fullscreenMosaicThumbCount - 1);
                $fullscreenMosaic.find('.swiper-slide').removeClass('swiper-slide-thumb-active');
                if (activeRealIndex < fullscreenMosaicThumbCount) {
                    $fullscreenMosaic.find('.swiper-slide').eq(activeThumbIndex).addClass('swiper-slide-thumb-active');
                }
                if (fullscreenMosaicEffectiveCount > 0) {
                    var pageStart = Math.floor(activeThumbIndex / fullscreenMosaicEffectiveCount) * fullscreenMosaicEffectiveCount;
                    positionFullscreenMosaicPage(pageStart);
                }
            }

            function updateFullscreenMosaicState() {
                var isFs = isFullscreen($container[0]) || $container.hasClass('jzsa-is-fullscreen') || $container.hasClass('jzsa-pseudo-fullscreen');
                var isVisible = isFs && viewerMosaicEnabled;
                $fullscreenMosaic.attr('aria-hidden', isVisible ? 'false' : 'true');
                if (isVisible) {
                    scheduleVisibleFullscreenMosaicLayout();
                } else {
                    $fullscreenMosaic.removeClass('jzsa-mosaic-pdl-hidden');
                    if (window.JZSALayoutInlineAdapter && window.JZSALayoutInlineAdapter.setExternalDegradation) {
                        window.JZSALayoutInlineAdapter.setExternalDegradation($container[0], $fullscreenMosaic[0], false);
                    }
                }
            }

            swiper.on('slideChange', syncFullscreenMosaic);
            $container.on('jzsa:fullscreen-state.jzsaFullscreenMosaic-' + galleryId, updateFullscreenMosaicState);
            $(document).on(
                'fullscreenchange.jzsaFullscreenMosaic-' + galleryId +
                ' webkitfullscreenchange.jzsaFullscreenMosaic-' + galleryId +
                ' mozfullscreenchange.jzsaFullscreenMosaic-' + galleryId +
                ' MSFullscreenChange.jzsaFullscreenMosaic-' + galleryId,
                updateFullscreenMosaicState
            );
            $(window).on('resize.jzsaFullscreenMosaic-' + galleryId, function() {
                resizeFullscreenMosaic();
                syncFullscreenMosaic();
            });
            var fullscreenSettings = {
                enabled: config.fullscreenMosaic,
                position: config.fullscreenMosaicPosition,
                layout: config.fullscreenMosaicLayout,
                count: config.fullscreenMosaicCount,
                gap: config.fullscreenMosaicGap,
                opacity: config.fullscreenMosaicOpacity,
                background: config.fullscreenMosaicBackground,
                cornerRadius: config.fullscreenMosaicCornerRadius
            };
            var lightboxSettings = {
                enabled: config.lightboxMosaic,
                position: config.lightboxMosaicPosition,
                layout: config.lightboxMosaicLayout,
                count: config.lightboxMosaicCount,
                gap: config.lightboxMosaicGap,
                opacity: config.lightboxMosaicOpacity,
                background: config.lightboxMosaicBackground,
                cornerRadius: config.lightboxMosaicCornerRadius
            };

            applyExpandedMosaicSettings(fullscreenSettings);

            return {
                useFullscreen: function() {
                    applyExpandedMosaicSettings(fullscreenSettings);
                },
                useLightbox: function() {
                    applyExpandedMosaicSettings(lightboxSettings);
                }
            };
        }

        // --------------------------------------------------------------------
        // Loading overlay: show a subtle loader until the first image is ready
        // --------------------------------------------------------------------

        // Strip intro-fade so the container is visible (dashed outline) from the start.
        // Show the spinner immediately, but delay explanatory text so fast loads
        // stay visually quiet.
        $container
            .removeClass('jzsa-loaded jzsa-content-intro jzsa-content-intro-visible')
            .addClass('jzsa-loader-pending');
        activateLoaderState($container, 'Loading content...', 'This is taking longer than usual...');

        var galleryLoaderShownAt = Date.now();
        var jzsaHasMarkedLoaded = false;
        var jzsaLoaderFallbackTimer = null;
        var jzsaLoaderCommitTimer = null;
        function clearGalleryLoaderTimers() {
            if (jzsaLoaderFallbackTimer) {
                window.clearTimeout(jzsaLoaderFallbackTimer);
                jzsaLoaderFallbackTimer = null;
            }
            if (jzsaLoaderCommitTimer) {
                window.clearTimeout(jzsaLoaderCommitTimer);
                jzsaLoaderCommitTimer = null;
            }
        }
        function commitGalleryLoaded() {
            clearGalleryLoaderTimers();
            resetLoaderState($container);
            $container
                .removeClass('jzsa-loader-pending')
                .addClass('jzsa-loaded');
        }
        function markGalleryLoaded() {
            if (jzsaHasMarkedLoaded) return;
            jzsaHasMarkedLoaded = true;

            var minVisibleRemaining = 0;
            if (galleryLoaderShownAt > 0) {
                minVisibleRemaining = LOADER_MIN_VISIBLE_MS - (Date.now() - galleryLoaderShownAt);
            }

            if (minVisibleRemaining > 0) {
                jzsaLoaderCommitTimer = window.setTimeout(commitGalleryLoaded, minVisibleRemaining);
            } else {
                commitGalleryLoaded();
            }
        }

        function watchInitialPreviewLoad() {
            if (jzsaHasMarkedLoaded) {
                return;
            }

            var $previewImages = $container.find('.jzsa-progressive-image');
            if (!$previewImages.length) {
                window.setTimeout(markGalleryLoaded, 800);
                return;
            }

            var initialIndexInMarkup = $previewImages.length === allPhotos.length ? initialSlide : 0;
            var $initialPreviewImg = $previewImages.eq(initialIndexInMarkup);
            if (!$initialPreviewImg.length) {
                $initialPreviewImg = $previewImages.first();
            }

            var imgEl = $initialPreviewImg[0];
            $initialPreviewImg.off('.jzsaLoader');
            if (imgEl.complete && imgEl.naturalWidth > 0) {
                // Image already in browser cache: wait for next paint so the
                // photo is actually on screen before the loader disappears.
                runOnNextPaint(markGalleryLoaded);
                return;
            }

            $initialPreviewImg.one('load.jzsaLoader', function() {
                // Give the browser two frames to decode and commit the image
                // to the display before hiding the loader, avoiding a blank flash.
                runOnNextPaint(markGalleryLoaded);
            });
            $initialPreviewImg.one('error.jzsaLoader', function() {
                window.setTimeout(markGalleryLoaded, 800);
            });
        }

        watchInitialPreviewLoad();
        jzsaLoaderFallbackTimer = window.setTimeout(markGalleryLoaded, 3500);

        function finalizeSwiperInitialization() {
            // Swiper configuration - gather all parameters
            var swiperConfig = buildSwiperConfig({
                mode: mode,
                galleryId: galleryId,
                initialSlide: initialSlide,
                albumTitle: albumTitle,
                ZOOM_MAX_RATIO: ZOOM_MAX_RATIO,
                ZOOM_MIN_RATIO: ZOOM_MIN_RATIO,
                slideshow: slideshow,
                fullscreenSlideshow: fullscreenSlideshow,
                slideshowDelay: slideshowDelay,
                loop: loop,
                rewind: rewind,
                LAZY_LOAD_PREV_NEXT_AMOUNT: LAZY_LOAD_PREV_NEXT_AMOUNT,
                SWIPER_SPEED: SWIPER_SPEED,
                SLIDES_MOBILE: SLIDES_MOBILE,
                SPACING_MOBILE: SPACING_MOBILE,
                BREAKPOINT_MOBILE: BREAKPOINT_MOBILE,
                SLIDES_TABLET: SLIDES_TABLET,
                SPACING_TABLET: SPACING_TABLET,
                BREAKPOINT_TABLET: BREAKPOINT_TABLET,
                SLIDES_DESKTOP: SLIDES_DESKTOP,
                SPACING_DESKTOP: SPACING_DESKTOP,
                BREAKPOINT_DESKTOP: BREAKPOINT_DESKTOP,
                fullscreenToggle: fullscreenToggle,
                interactionLock: interactionLock
            });

            // Add thumbs config if mosaic is enabled
            if (mosaicSwiper) {
                swiperConfig.thumbs = {
                    swiper: mosaicSwiper
                };
            }

            // Initialize Swiper (pass the DOM element directly to avoid selector resolution issues)
            var swiper = new Swiper($container[0], swiperConfig);
            swipers[galleryId] = swiper;
            setupGalleryKeyboardOwnership($container, swiper, interactionLock);
            swiper._jzsaExpandedMosaicController = setupFullscreenMosaic(swiper);

            // Sync mosaic with main gallery: scroll mosaic to keep active thumb visible
            if (mosaicSwiper) {
                swiper.on('slideChange', function() {
                    if (mosaicSwiper && !mosaicSwiper.destroyed) {
                        // With loop=true, activeIndex includes cloned slides.
                        // Use realIndex so mosaic paging stays aligned with real photos.
                        var activeRealIndex = (typeof swiper.realIndex === 'number') ? swiper.realIndex : swiper.activeIndex;
                        var pageStart = Math.floor(activeRealIndex / mosaicPageSize) * mosaicPageSize;
                        mosaicSwiper.slideTo(pageStart);
                    }
                });
            }

            // Defensive guard: keep double-click/double-tap zoom disabled.
            // Pinch zoom remains available on touch devices via config.zoom.
            if (swiper.zoom && swiper.zoom.toggle) {
                swiper.zoom.toggle = function() {};
            }

            // All info boxes: rendered at container level (like pagination).
            // Updated on every slide change so they don't animate with slides.
            var containerBoxes = [];
            var $topInfoStack = $('<div class="jzsa-info-stack jzsa-info-stack-top"></div>');
            var $bottomInfoStack = $('<div class="jzsa-info-stack jzsa-info-stack-bottom"></div>');
            var hasTopStackBoxes = false;
            var hasBottomStackBoxes = false;

            function registerContainerBox(boxName) {
                if (boxName === 'info-bottom') {
                    return; // Driven by Swiper pagination, not a DOM box.
                }
                var boxFmt = $container.attr('data-' + boxName) || '';
                var boxFsFmt = $container.attr('data-fullscreen-' + boxName) || boxFmt;
                var boxLbFmt = $container.attr('data-lightbox-' + boxName) || boxFmt;
                if (!boxFmt && !boxFsFmt && !boxLbFmt) {
                    return;
                }
                var $box = $('<div class="jzsa-info-box jzsa-' + boxName + '"></div>')
                    .attr('data-jzsa-layout-role', layoutRoleForInfoZone(boxName));
                if (boxName === 'info-top' || boxName === 'info-top-secondary') {
                    $topInfoStack.append($box);
                    hasTopStackBoxes = true;
                } else {
                    $bottomInfoStack.append($box);
                    hasBottomStackBoxes = true;
                }
                containerBoxes.push({ $el: $box, fmt: boxFmt, fsFmt: boxFsFmt, lbFmt: boxLbFmt });
            }

            for (var bi = 0; bi < SAFE_INFO_TOP_ORDER.length; bi++) {
                registerContainerBox(SAFE_INFO_TOP_ORDER[bi]);
            }
            for (var bj = 0; bj < SAFE_INFO_BOTTOM_ORDER.length; bj++) {
                registerContainerBox(SAFE_INFO_BOTTOM_ORDER[bj]);
            }

            if (hasTopStackBoxes) {
                $container.append($topInfoStack);
            }
            if (hasBottomStackBoxes) {
                $container.append($bottomInfoStack);
            }

            // Progressive placement keeps authored positions when they fit and
            // degrades only constrained layouts, including the Classic style.
            var inlineLayoutController = null;
            if (['slider', 'slideshow', 'carousel'].indexOf(mode) >= 0 &&
                    window.JZSALayoutInlineAdapter && window.JZSALayoutEngine) {
                inlineLayoutController = window.JZSALayoutInlineAdapter.createController($container[0], window.JZSALayoutEngine, true);
                swiper.on('slideChange', inlineLayoutController.schedule);
                swiper.on('slideChangeTransitionEnd', inlineLayoutController.schedule);
                swiper.on('resize', inlineLayoutController.schedule);
                swiper.on('destroy', function() { inlineLayoutController.dispose(); });
            }
            if (inlineLayoutController) {
                setupViewerPhotoLift($container, swiper, inlineLayoutController);
            }

            function updateAllInfoBoxes() {
                var isFs = $container.hasClass('jzsa-is-fullscreen') || $container.hasClass('jzsa-pseudo-fullscreen');
                var isLb = isLightboxPresentationActive($container[0]);
                var photoIndex = getSwiperPhotoIndex(swiper);
                var photo = getContainerPhoto($container, photoIndex);
                var total = getContainerTotalCount($container);
                var itemPlaceholders = total ? buildItemPlaceholders(mode, swiper, photoIndex + 1, total) : { item: '', items: '' };
                var albumTitle = $container.attr('data-album-title') || '';
                for (var j = 0; j < containerBoxes.length; j++) {
                    var cb = containerBoxes[j];
                    var fmt = isLb ? cb.lbFmt : (isFs ? cb.fsFmt : cb.fmt);
                    var text = renderInfoFormat(fmt, photo,
                        $.extend(itemPlaceholders, { albumTitle: albumTitle })
                    );
                    cb.$el.text(text).toggle(text !== '');
                }
                refreshOpenDownloadButtons($container, photo);
                if (inlineLayoutController) inlineLayoutController.schedule();
            }

            if (containerBoxes.length || $container.children('.swiper-button-external-link, .swiper-button-download').length) {
                updateAllInfoBoxes();
                swiper.on('slideChange', updateAllInfoBoxes);
                swiper.on('slideChangeTransitionEnd', updateAllInfoBoxes);
                swiper.on('resize', updateAllInfoBoxes);
                $container.on('jzsa:fullscreen-state', updateAllInfoBoxes);
                $container.on('jzsa:viewer-state', updateAllInfoBoxes);
                $container.on('jzsa:exif-update', updateAllInfoBoxes);
            } else {
                updateAllInfoBoxes();
            }

            syncInfoBackgroundClear($container[0]);
            setupContainerActivity($container, swiper, mode);
            if (mode === 'carousel') {
                setupTileActivity($container);
            }

            refreshSwiperInfoBottom(swiper);
            swiper.on('slideChange', function() {
                refreshSwiperInfoBottom(swiper);
            });
            swiper.on('slideChangeTransitionEnd', function() {
                refreshSwiperInfoBottom(swiper);
            });
            swiper.on('resize', function() {
                refreshSwiperInfoBottom(swiper);
            });
            $container.on('jzsa:fullscreen-state', function() {
                refreshSwiperInfoBottom(swiper);
            });
            $container.on('jzsa:exif-update', function() {
                refreshSwiperInfoBottom(swiper);
            });

            if (mode === 'carousel') {
                updateCarouselTileInfoBoxes($container, swiper, zoneFormats);
                if (window.JZSALayoutInlineAdapter && window.JZSALayoutEngine) {
                    var carouselLayoutController = window.JZSALayoutInlineAdapter.createTileController(
                        $container[0], window.JZSALayoutEngine, ':scope > .swiper-wrapper > .swiper-slide'
                    );
                    swiper.on('setTranslate', carouselLayoutController.scheduleMoved);
                    swiper.on('slideChangeTransitionEnd', carouselLayoutController.schedule);
                    swiper.on('resize', carouselLayoutController.schedule);
                    swiper.on('destroy', function() {
                        carouselLayoutController.dispose();
                        $container.off('.jzsaLayoutTiles');
                    });
                    $container.on('jzsa:fullscreen-state.jzsaLayoutTiles jzsa:exif-update.jzsaLayoutTiles', carouselLayoutController.schedule);
                }
                swiper.on('slideChange', function() {
                    updateCarouselTileInfoBoxes($container, swiper, zoneFormats);
                });
                swiper.on('slideChangeTransitionEnd', function() {
                    updateCarouselTileInfoBoxes($container, swiper, zoneFormats);
                });
                swiper.on('resize', function() {
                    updateCarouselTileInfoBoxes($container, swiper, zoneFormats);
                });
                $container.on('jzsa:fullscreen-state', function() {
                    updateCarouselTileInfoBoxes($container, swiper, zoneFormats);
                });
                $container.on('jzsa:exif-update', function() {
                    updateCarouselTileInfoBoxes($container, swiper, zoneFormats);
                });
            }

            if (mode === 'gallery') {
                $container.on('jzsa:exif-update', function() {
                    updateGalleryThumbnailInfoBoxes($container);
                });
            }

            // Stop autoplay initially if inline slideshow is not 'auto' (e.g. 'manual' or 'disabled',
            // but fullscreen or manual mode still needs the autoplay module available)
            if (slideshow !== 'auto' && swiper.autoplay && swiper.autoplay.running) {
                swiper.autoplay.stop();
                // console.log('⏸️  Autoplay stopped (not auto-start inline)');
            }

            // Create hint system for fullscreen navigation guidance (not needed for button-only)
            var showHintsOnFullscreen = null;
            if (fullscreenToggle !== 'button-only') {
                showHintsOnFullscreen = createHintSystem(galleryId);
            }
            var showHintsOnLightbox = null;
            if (config.lightboxToggle && config.lightboxToggle !== 'button-only' && config.lightboxToggle !== 'disabled') {
                showHintsOnLightbox = createHintSystem(galleryId, 'jzsa-lightbox-hints-counter', [
                    'Click / tap / swipe left or right to browse photos',
                    'Press Esc or tap \u00D7 to close Lightbox'
                ]);
            }

            var slideshowPausedByInteraction = false;

            // ------------------------------------------------------------------------
            // Fullscreen change event listeners (all browser prefixes)
            // ------------------------------------------------------------------------

            // Create params object for handleFullscreenChange
            var fullscreenChangeParams = {
                galleryId: galleryId,
                mode: mode,
                fullscreenSlideshow: fullscreenSlideshow,
                fullscreenSlideshowDelay: fullscreenSlideshowDelay,
                lightboxSlideshow: config.lightboxSlideshow,
                lightboxSlideshowDelay: config.lightboxSlideshowDelay,
                slideshow: slideshow,
                slideshowDelay: slideshowDelay,
                slideshowPausedByInteraction: slideshowPausedByInteraction,
                slideshowAutoresume: slideshowAutoresume,
                inlineSlideshowAutoresume: slideshowAutoresume,
                fullscreenSlideshowAutoresume: fullscreenSlideshowAutoresume,
                showNavigation: showNavigation,
                fullscreenShowNavigation: fullscreenShowNavigation,
                controlsColor: controlsColor,
                fullscreenControlsColor: fullscreenControlsColor,
                videoControlsColor: videoControlsColor,
                fullscreenVideoControlsColor: fullscreenVideoControlsColor,
                infoFontSize: config.infoFontSize,
                fullscreenInfoFontSize: config.fullscreenInfoFontSize,
                infoFontFamily: config.infoFontFamily,
                fullscreenInfoFontFamily: config.fullscreenInfoFontFamily,
                infoFontColor: config.infoFontColor,
                fullscreenInfoFontColor: config.fullscreenInfoFontColor,
                infoBackgroundColor: config.infoBackgroundColor,
                fullscreenInfoBackgroundColor: config.fullscreenInfoBackgroundColor,
                fullscreenDisplayMaxWidth: config.fullscreenDisplayMaxWidth,
                fullscreenDisplayMaxHeight: config.fullscreenDisplayMaxHeight,
                fullscreenCornerRadius: config.fullscreenCornerRadius,
                videoControlsAutohide: videoControlsAutohide,
                fullscreenVideoControlsAutohide: fullscreenVideoControlsAutohide,
                browserPrefix: null,
                _fullscreenActive: false,
                // For carousel mode: remember original layout so we can
                // temporarily switch to a single-slide view in fullscreen.
                originalSlidesPerView: null,
                originalBreakpoints: null,
                originalCenteredSlides: null
            };
            applyFullscreenDisplayOverrides($container[0], swiper, fullscreenChangeParams, false);

            // Store on swiper so openLightbox / closeLightbox can apply and restore display settings.
            swiper._jzsaFullscreenParams = fullscreenChangeParams;

            // Fullscreen change event listeners - Standard API (Chrome, Firefox, Edge)
            document.addEventListener('fullscreenchange', function() {
                fullscreenChangeParams.browserPrefix = null;
                fullscreenChangeParams.slideshowPausedByInteraction = slideshowPausedByInteraction;
                handleFullscreenChange($container[0], swiper, fullscreenChangeParams);
            });

            // Webkit prefix (Safari, older Chrome/Android)
            document.addEventListener('webkitfullscreenchange', function() {
                fullscreenChangeParams.browserPrefix = 'webkit';
                fullscreenChangeParams.slideshowPausedByInteraction = slideshowPausedByInteraction;
                handleFullscreenChange($container[0], swiper, fullscreenChangeParams);
            });

            // Mozilla prefix (Firefox)
            document.addEventListener('mozfullscreenchange', function() {
                fullscreenChangeParams.browserPrefix = 'moz';
                fullscreenChangeParams.slideshowPausedByInteraction = slideshowPausedByInteraction;
                handleFullscreenChange($container[0], swiper, fullscreenChangeParams);
            });

            // MS prefix (old IE/Edge)
            document.addEventListener('MSFullscreenChange', function() {
                fullscreenChangeParams.browserPrefix = 'ms';
                fullscreenChangeParams.slideshowPausedByInteraction = slideshowPausedByInteraction;
                handleFullscreenChange($container[0], swiper, fullscreenChangeParams);
            });
            var fullscreenStateNamespace = '.jzsaFullscreenState-' + galleryId;
            $container.off('jzsa:fullscreen-state' + fullscreenStateNamespace);
            $container.on('jzsa:fullscreen-state' + fullscreenStateNamespace, function() {
                fullscreenChangeParams.browserPrefix = null;
                handleFullscreenChange($container[0], swiper, fullscreenChangeParams);
            });

            // ------------------------------------------------------------------------
            // Fullscreen switch handlers (click/double-click to enter/exit fullscreen)
            // ------------------------------------------------------------------------

            var fullscreenParams = {
                mode: mode,
                fullscreenToggle: fullscreenToggle,
                lightboxToggle: interactionLock ? 'disabled' : (config.lightboxToggle || 'disabled'),
                interactionLock: interactionLock,
                fullscreenSlideshow: fullscreenSlideshow,
                fullscreenSlideshowDelay: fullscreenSlideshowDelay,
                slideshowPausedByInteraction: slideshowPausedByInteraction,
                showHintsOnFullscreen: showHintsOnFullscreen,
                showHintsOnLightbox: showHintsOnLightbox
            };

            setupFullscreenButton(swiper, $container, fullscreenParams);
            setupDownloadButton(swiper, $container);
            setupAutoplayProgress(swiper, $container);
            var togglePlayPause = setupPlayPauseButton(swiper, $container);
            setupFullscreenSwitchHandlers(swiper, $container, fullscreenParams);

            // Desktop UX parity with gallery mode: pause inline autoplay while hovering
            // over the gallery, then resume when the pointer leaves.
            var hoverPauseSupported = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
            var slideshowPausedByHover = false;
            var hoverPausedWithStopFallback = false;
            var suppressHoverPauseUntilLeave = false;
            var slideshowHoverNamespace = '.jzsaSlideshowHover-' + galleryId;
            var slideshowHoverFullscreenNamespace = '.jzsaSlideshowHoverFs-' + galleryId;
            $container.off('mouseenter' + slideshowHoverNamespace + ' mouseleave' + slideshowHoverNamespace);

            function resetHoverAutoplayFlags() {
                slideshowPausedByHover = false;
                hoverPausedWithStopFallback = false;
            }

            function shouldBlockHoverPause() {
                return suppressHoverPauseUntilLeave || isFullscreen($container[0]) || fullscreenChangeParams.slideshowPausedByInteraction;
            }

            function setInlineAutoplayDelay() {
                if (!swiper.autoplay) {
                    return;
                }
                var normalDelay = slideshowDelay * MILLISECONDS_PER_SECOND;
                swiper.params.autoplay.delay = normalDelay;
                swiper.autoplay.delay = normalDelay;
            }

            function resumeInlineAutoplay(forceStart) {
                if (!swiper.autoplay || fullscreenChangeParams.slideshowPausedByInteraction) {
                    return;
                }

                setInlineAutoplayDelay();

                if (!forceStart && typeof swiper.autoplay.resume === 'function' && swiper.autoplay.paused) {
                    swiper.autoplay.resume();
                    return;
                }

                if (!swiper.autoplay.running || forceStart) {
                    swiper.autoplay.start();
                }
            }

            function handleHoverFullscreenExit() {
                // Some browsers emit pointer/hover events while exiting fullscreen.
                // Ignore hover-based pause until cursor leaves the gallery once.
                suppressHoverPauseUntilLeave = true;
                resetHoverAutoplayFlags();

                // Defensive recovery: after fullscreen exit, ensure inline autoplay is
                // actually advancing (some browsers can leave autoplay in paused/running state).
                if (slideshow !== 'auto' || !swiper.autoplay || fullscreenChangeParams.slideshowPausedByInteraction) {
                    return;
                }

                window.setTimeout(function() {
                    if (isFullscreen($container[0]) || !swiper.autoplay || fullscreenChangeParams.slideshowPausedByInteraction) {
                        return;
                    }

                    resumeInlineAutoplay(false);
                }, 80);
            }

            $(document).off(
                'fullscreenchange' + slideshowHoverFullscreenNamespace +
                ' webkitfullscreenchange' + slideshowHoverFullscreenNamespace +
                ' mozfullscreenchange' + slideshowHoverFullscreenNamespace +
                ' MSFullscreenChange' + slideshowHoverFullscreenNamespace
            );
            $(document).on(
                'fullscreenchange' + slideshowHoverFullscreenNamespace +
                ' webkitfullscreenchange' + slideshowHoverFullscreenNamespace +
                ' mozfullscreenchange' + slideshowHoverFullscreenNamespace +
                ' MSFullscreenChange' + slideshowHoverFullscreenNamespace,
                function() {
                    if (!isFullscreen($container[0])) {
                        handleHoverFullscreenExit();
                    }
                }
            );
            $container.off('jzsa:fullscreen-state' + slideshowHoverFullscreenNamespace);
            $container.on('jzsa:fullscreen-state' + slideshowHoverFullscreenNamespace, function(_e, isActive) {
                if (!isActive) {
                    handleHoverFullscreenExit();
                }
            });

            if (slideshow !== 'disabled' && hoverPauseSupported && swiper.autoplay && !interactionLock) {
                $container.on('mouseenter' + slideshowHoverNamespace, function() {
                    if (shouldBlockHoverPause()) {
                        return;
                    }

                    if (swiper.autoplay.running) {
                        slideshowPausedByHover = true;
                        if (typeof swiper.autoplay.pause === 'function') {
                            hoverPausedWithStopFallback = false;
                            swiper.autoplay.pause();
                        } else {
                            hoverPausedWithStopFallback = true;
                            swiper.autoplay.stop();
                        }
                    }
                });

                $container.on('mouseleave' + slideshowHoverNamespace, function() {
                    if (suppressHoverPauseUntilLeave) {
                        suppressHoverPauseUntilLeave = false;
                        resetHoverAutoplayFlags();
                        return;
                    }

                    if (!slideshowPausedByHover || shouldBlockHoverPause()) {
                        return;
                    }

                    slideshowPausedByHover = false;

                    // If autoplay is no longer running, user likely stopped it manually.
                    // Do not auto-resume in that case (except stop/start fallback mode).
                    if (!swiper.autoplay || !swiper.autoplay.running) {
                        if (hoverPausedWithStopFallback && swiper.autoplay && !fullscreenChangeParams.slideshowPausedByInteraction) {
                            resumeInlineAutoplay(true);
                        }
                        hoverPausedWithStopFallback = false;
                        return;
                    }

                    resumeInlineAutoplay(false);
                    hoverPausedWithStopFallback = false;
                });
            }

            // ------------------------------------------------------------------------
            // Image error handling - Add error handlers to all images
            // ------------------------------------------------------------------------

            $container.find('.jzsa-progressive-image').each(function() {
                var $img = $(this);
                // Handle errors on the preview image
                this.onerror = function() {
                    $img.addClass('jzsa-image-error');
                    // console.warn('Failed to load preview image:', $img.attr('src'));
                };
            });

            // ------------------------------------------------------------------------
            // Pause slideshow when user clicks navigation buttons
            // ------------------------------------------------------------------------

            $container.find('.swiper-button-next, .swiper-button-prev').on('click', function() {
                pauseAutoplayOnInteraction(swiper, fullscreenChangeParams);
            });

            // ------------------------------------------------------------------------
            // Pause slideshow on actual swipe/drag gestures (not plain clicks/taps)
            // ------------------------------------------------------------------------

            swiper.on('sliderFirstMove', function() {
                pauseAutoplayOnInteraction(swiper, fullscreenChangeParams);
            });

            // ------------------------------------------------------------------------
            // Keyboard handlers
            // ------------------------------------------------------------------------

            $(document).on('keydown', function(e) {
                if (interactionLock) {
                    return;
                }

                // Spacebar - play/pause toggle (only in fullscreen)
                if (e.key === ' ' || e.keyCode === 32) {
                    if (isFullscreen()) {
                        e.preventDefault(); // Prevent page scroll
                        togglePlayPause();
                    }
                }

                // Arrow keys - pause autoplay on navigation
                if (e.key === 'ArrowLeft' || e.keyCode === 37 || e.key === 'ArrowRight' || e.keyCode === 39) {
                    pauseAutoplayOnInteraction(swiper, fullscreenChangeParams);
                }
            });

            // ------------------------------------------------------------------------
            // Progressive image loading
            // ------------------------------------------------------------------------

            setupProgressiveImageLoading(swiper, $container);

            // ------------------------------------------------------------------------
            // Video playback handling
            // ------------------------------------------------------------------------

            setupVideoHandling(swiper, $container, fullscreenChangeParams);
            prepareVideoPlayers($container);
            scheduleDurationPrefetch($container);
            scheduleExifPrefetch($container, zoneFormats);
            setupProgressiveSliderChunkLoading(swiper, $container, {
                enabled: progressiveSlider,
                chunkSize: config.progressiveChunkSize,
                totalCount: totalCount,
                zoneFormats: zoneFormats
            });

            // CAROUSEL TOUCH REVEAL:
            // Passive listeners so iOS never blocks scroll. Same approach as gallery touch reveal.
            if (mode === 'carousel' && hasTouchInput()) {
                (function() {
                    var carouselEl = $container[0];
                    function closestSlide(target) {
                        return target && target.closest ? target.closest('.swiper-slide') : null;
                    }
                    function clearAllTouched() {
                        $container.find('.jzsa-slide-touched').each(function() {
                            clearTimeout($(this).data('jzsaSlideRevealTimer'));
                            $(this).removeData('jzsaSlideRevealTimer').removeClass('jzsa-slide-touched');
                        });
                    }
                    carouselEl.addEventListener('touchstart', function(e) {
                        var slide = closestSlide(e.target);
                        if (!slide) return;
                        var t = e.touches[0];
                        $(slide).data('jzsaRevealTouchX', t.clientX).data('jzsaRevealTouchY', t.clientY);
                    }, { passive: true });
                    carouselEl.addEventListener('touchend', function(e) {
                        var slide = closestSlide(e.target);
                        if (!slide) return;
                        // Skip Swiper loop clones - they are repositioned without transition events.
                        if (slide.classList.contains('swiper-slide-duplicate')) return;
                        var $slide = $(slide);
                        var startX = $slide.data('jzsaRevealTouchX');
                        var startY = $slide.data('jzsaRevealTouchY');
                        $slide.removeData('jzsaRevealTouchX jzsaRevealTouchY');
                        if (startX == null) return;
                        var t = e.changedTouches[0];
                        if (Math.abs(t.clientX - startX) > 8 || Math.abs(t.clientY - startY) > 8) return;
                        $container.find('.jzsa-slide-touched').not($slide).each(function() {
                            clearTimeout($(this).data('jzsaSlideRevealTimer'));
                            $(this).removeData('jzsaSlideRevealTimer').removeClass('jzsa-slide-touched');
                        });
                        $slide.addClass('jzsa-slide-touched');
                        clearTimeout($slide.data('jzsaSlideRevealTimer'));
                        $slide.data('jzsaSlideRevealTimer', setTimeout(function() {
                            $slide.removeData('jzsaSlideRevealTimer').removeClass('jzsa-slide-touched');
                        }, 3000));
                    }, { passive: true });
                    carouselEl.addEventListener('touchcancel', function(e) {
                        var slide = closestSlide(e.target);
                        if (!slide) return;
                        $(slide).removeData('jzsaRevealTouchX jzsaRevealTouchY');
                    }, { passive: true });
                    // Clear touched state when a swipe transition starts.
                    swiper.on('slideChangeTransitionStart', clearAllTouched);
                }());
            }

            // console.log('✅ Swiper initialized:', galleryId);
            // console.log('  - Normal mode slideshow:', slideshow ? 'Enabled (delay: ' + slideshowDelay + 's)' : 'Disabled');
            // console.log('  - Fullscreen mode autoplay:', fullscreenSlideshow ? 'Enabled (delay: ' + fullscreenSlideshowDelay + 's)' : 'Disabled');
            // console.log('  - Loop: Always enabled');
            // console.log('  - Zoom: Pinch-to-zoom on touch devices (double-click disabled)');
            // console.log('  - Fullscreen: ' + (fullscreenToggle === 'button-only' ? 'Button only' : fullscreenToggle === 'double-click' ? 'Double-click or button' : 'Click or button'));
            // console.log('  - Progressive loading: Preview → Full resolution');

            return swiper;
        }

        if (useDeferredSingleFirstPaint) {
            var deferInit = window.requestAnimationFrame || function(callback) {
                window.setTimeout(callback, 16);
            };
            deferInit(function() {
                if (!$container.closest('html').length) {
                    return;
                }
                $container.find('.swiper-wrapper').html(buildSlidesHtml(allPhotos, slidesRenderOptions));
                watchInitialPreviewLoad();
                finalizeSwiperInitialization();
            });
            return null;
        }

        return finalizeSwiperInitialization();
    }

    // ============================================================================
    // GALLERY MODE - thumbnail gallery + fullscreen slideshow
    // ============================================================================

    /**
     * Build a hidden player container for a thumbnail gallery.
     * Uses the same DOM structure as build_gallery_container in PHP so that
     * initializeSwiper can power it with the full feature set.
     *
     * @param  {jQuery} $galleryContainer The gallery container element.
     * @return {string} The player container ID.
     */
    function buildGallerySlideshow($galleryContainer) {
        var galleryId = $galleryContainer.attr('id');
        var slideshowId = galleryId + '-slideshow';

        // Build full player DOM structure (mirrors PHP build_gallery_container)
        var html =
            '<div id="' + slideshowId + '" class="jzsa-album swiper jzsa-gallery-slideshow jzsa-loader-pending jzsa-content-intro">' +
                '<div class="swiper-wrapper"></div>' +
                '<div class="swiper-button-prev"></div>' +
                '<div class="swiper-button-next"></div>' +
                '<div class="swiper-pagination"></div>' +
                '<button class="swiper-button-play-pause" title="' + jzsaEscapeAttr(jzsaI18n('playPauseSpace')) + '"></button>' +
                '<div class="swiper-slideshow-progress"><div class="swiper-slideshow-progress-bar"></div></div>';

        // External link button (render if enabled in inline, fullscreen, or lightbox contexts;
        // CSS decides visibility based on current fullscreen/lightbox state).
        var showLink = $galleryContainer.attr('data-show-link-button') === 'true';
        var showFullscreenLink = readBooleanDataAttr(
            $galleryContainer,
            'data-fullscreen-show-link-button',
            showLink
        );
        var showLightboxLink = $galleryContainer.attr('data-lightbox-show-link-button') === 'true';
        var albumUrl = $galleryContainer.attr('data-album-url') || '';
        if ((showLink || showFullscreenLink || showLightboxLink) && albumUrl) {
            html += '<a href="' + albumUrl + '" target="_blank" rel="noopener noreferrer" ' +
                'class="swiper-button-external-link" title="' + jzsaEscapeAttr(albumLinkLabel(albumUrl, false)) + '"></a>';
        }

        // Download button (same visibility split logic as link button).
        var showDownload = $galleryContainer.attr('data-show-download-button') === 'true';
        var showFullscreenDownload = readBooleanDataAttr(
            $galleryContainer,
            'data-fullscreen-show-download-button',
            showDownload
        );
        var showLightboxDownload = $galleryContainer.attr('data-lightbox-show-download-button') === 'true';
        if (showDownload || showFullscreenDownload || showLightboxDownload || infoFormatsUseDownload($galleryContainer[0])) {
            html += '<button class="swiper-button-download" title="' + jzsaEscapeAttr(jzsaI18n('downloadCurrentMedia')) + '"></button>';
        }

        // Mirror PHP renderer logic: lightbox button and/or fullscreen button.
        var galLightboxToggle = $galleryContainer.attr('data-lightbox-toggle') || 'disabled';
        var galLightboxOn     = galLightboxToggle !== 'disabled';
        var galFsToggle       = $galleryContainer.attr('data-fullscreen-toggle') || 'button-only';
        var galFsEnabled      = galFsToggle && galFsToggle !== 'disabled';
        var galShowFullscreen = galFsEnabled || galLightboxOn;
        if (galLightboxOn) {
            html += '<div class="swiper-button-lightbox"></div>';
        }
        if (galShowFullscreen) {
            html += '<div class="swiper-button-fullscreen"></div>';
        }
        html += '</div>';

        // Insert player after the gallery shell when present so controls can stay
        // overlaid on top of the gallery without affecting player placement.
        var $shell = $galleryContainer.parent('.jzsa-gallery-shell');
        if ($shell.length) {
            $shell.after(html);
        } else {
            $galleryContainer.after(html);
        }

        var $slideshow = $('#' + slideshowId);

        if (galLightboxOn && galShowFullscreen) {
            $slideshow.addClass('jzsa-has-dual-expand');
        }

        // Copy data attributes for initializeSwiper
        $slideshow.attr('data-all-photos', $galleryContainer.attr('data-all-photos'));
        $slideshow.attr('data-total-count', $galleryContainer.attr('data-total-count'));
        $slideshow.attr('data-mode', 'slider');
        $slideshow.attr('data-start-at', $galleryContainer.attr('data-start-at') || '1');
        // Gallery has no inline slideshow - use fullscreen slideshow settings
        $slideshow.attr('data-slideshow', 'disabled');

        // Forward player-relevant settings from the gallery container
        var forwardAttrs = [
            'data-fullscreen-slideshow',
            'data-fullscreen-slideshow-delay',
            'data-slideshow-autoresume',
            'data-fullscreen-slideshow-autoresume',
            'data-fullscreen-toggle',
            'data-interaction-lock',
            'data-show-navigation',
            'data-fullscreen-show-navigation',
            'data-album-title',
            'data-album-url',
            'data-album-access-token',
            'data-jzsa-controls-style',
            'data-image-fit',
            'data-fullscreen-image-fit',
            'data-fullscreen-mosaic',
            'data-fullscreen-mosaic-position',
            'data-fullscreen-mosaic-count',
            'data-fullscreen-mosaic-gap',
            'data-fullscreen-mosaic-opacity',
            'data-fullscreen-mosaic-corner-radius',
            'data-fullscreen-display-max-width',
            'data-fullscreen-display-max-height',
            'data-fullscreen-corner-radius',
            'data-background-color',
            'data-fullscreen-background-color',
            'data-controls-color',
            'data-fullscreen-controls-color',
            'data-video-controls-color',
            'data-fullscreen-video-controls-color',
            'data-video-controls-autohide',
            'data-fullscreen-video-controls-autohide',
            'data-video-quality',
            'data-show-download-button',
            'data-show-link-button',
            'data-fullscreen-show-download-button',
            'data-fullscreen-show-link-button',
            'data-download-size-warning',
            'data-info-font-size',
            'data-fullscreen-info-font-size',
            'data-info-font-family',
            'data-fullscreen-info-font-family',
            'data-info-font-color',
            'data-fullscreen-info-font-color',
            'data-info-background-color',
            'data-fullscreen-info-background-color',
            'data-info-wrap',
            'data-info-text-align',
            'data-info-top-text-align',
            'data-info-top-secondary-text-align',
            'data-info-bottom-text-align',
            // Per-box settings from tokens such as info-top="{left}{date}".
            'data-info-top-wrap',
            'data-fullscreen-info-top-text-align',
            'data-fullscreen-info-top-halo-effect',
            'data-fullscreen-info-top-wrap',
            'data-lightbox-info-top-text-align',
            'data-lightbox-info-top-halo-effect',
            'data-lightbox-info-top-wrap',
            'data-info-top-secondary-wrap',
            'data-fullscreen-info-top-secondary-text-align',
            'data-fullscreen-info-top-secondary-halo-effect',
            'data-fullscreen-info-top-secondary-wrap',
            'data-lightbox-info-top-secondary-text-align',
            'data-lightbox-info-top-secondary-halo-effect',
            'data-lightbox-info-top-secondary-wrap',
            'data-info-bottom-wrap',
            'data-fullscreen-info-bottom-text-align',
            'data-fullscreen-info-bottom-halo-effect',
            'data-fullscreen-info-bottom-wrap',
            'data-lightbox-info-bottom-text-align',
            'data-lightbox-info-bottom-halo-effect',
            'data-lightbox-info-bottom-wrap',
            'data-info-halo-effect',
            'data-info-top-halo-effect',
            'data-info-top-secondary-halo-effect',
            'data-info-bottom-halo-effect',
            'data-gallery-info-bottom-halo-effect',
            'data-album-title-halo-effect',
            'data-info-top',
            'data-fullscreen-info-top',
            'data-info-top-secondary',
            'data-fullscreen-info-top-secondary',
            'data-info-bottom',
            'data-fullscreen-info-bottom',
            'data-has-active-bottom-center',
            // Lightbox (alternative to native fullscreen).
            'data-lightbox-toggle',
            'data-lightbox-fullscreen',
            'data-lightbox-image-fit',
            'data-lightbox-max-width',
            'data-lightbox-max-height',
            'data-lightbox-background-color',
            'data-lightbox-backdrop-color',
            'data-lightbox-corner-radius',
            'data-lightbox-controls-color',
            'data-lightbox-video-controls-color',
            'data-lightbox-video-controls-autohide',
            'data-lightbox-show-navigation',
            'data-lightbox-show-link-button',
            'data-lightbox-show-download-button',
            'data-lightbox-slideshow',
            'data-lightbox-slideshow-delay',
            'data-lightbox-slideshow-autoresume',
            'data-lightbox-info-top',
            'data-lightbox-info-top-secondary',
            'data-lightbox-info-bottom',
            'data-lightbox-info-font-size',
            'data-lightbox-info-font-family',
            'data-lightbox-info-font-color',
            'data-lightbox-info-background-color',
            'data-lightbox-mosaic',
            'data-lightbox-mosaic-position',
            'data-lightbox-mosaic-layout',
            'data-lightbox-mosaic-count',
            'data-lightbox-mosaic-gap',
            'data-lightbox-mosaic-opacity',
            'data-lightbox-mosaic-background',
            'data-lightbox-mosaic-corner-radius',
            'data-lightbox-source-width',
            'data-lightbox-source-height',
            'data-open-target',
            'data-lightbox-open-target',
            'data-fullscreen-open-target',
            'data-open-tooltip',
            'data-lightbox-open-tooltip',
            'data-fullscreen-open-tooltip',
            'data-download-tooltip',
            'data-lightbox-download-tooltip',
            'data-fullscreen-download-tooltip',
            'data-open-visibility',
            'data-lightbox-open-visibility',
            'data-fullscreen-open-visibility',
            'data-download-visibility',
            'data-lightbox-download-visibility',
            'data-fullscreen-download-visibility',
            'data-activity',
            'data-lightbox-activity',
            'data-fullscreen-activity',
            'data-activity-tooltip',
            'data-lightbox-activity-tooltip',
            'data-fullscreen-activity-tooltip'
        ];
        for (var i = 0; i < forwardAttrs.length; i++) {
            var val = $galleryContainer.attr(forwardAttrs[i]);
            if (val !== undefined) {
                $slideshow.attr(forwardAttrs[i], val);
            }
        }
        $slideshow.attr(
            'data-info-halo-effect',
            readBooleanDataAttr($galleryContainer, 'data-info-halo-effect', true) ? 'true' : 'false'
        );

        // Forward --gallery-bg-color CSS custom property for fullscreen background
        // Prefer fullscreen-background-color for the slideshow (which is always fullscreen)
        var fsBgColor = $galleryContainer.attr('data-fullscreen-background-color');
        var bgColor = fsBgColor || $galleryContainer.attr('data-background-color');
        if (bgColor) {
            $slideshow[0].style.setProperty('--gallery-bg-color', bgColor);
        }
        var controlsColor = $galleryContainer.attr('data-fullscreen-controls-color') || $galleryContainer.attr('data-controls-color');
        if (controlsColor) {
            $slideshow[0].style.setProperty('--jzsa-controls-color', controlsColor);
            applyControlsColorToIcons('#' + $slideshow.attr('id'), controlsColor);
        }
        var videoControlsColor = $galleryContainer.attr('data-fullscreen-video-controls-color') || $galleryContainer.attr('data-video-controls-color');
        if (videoControlsColor) {
            $slideshow[0].style.setProperty('--jzsa-video-controls-color', videoControlsColor);
        }
        var infoFontSize = parseInt($galleryContainer.attr('data-fullscreen-info-font-size'), 10);
        if (isNaN(infoFontSize) || infoFontSize <= 0) {
            infoFontSize = parseInt($galleryContainer.attr('data-info-font-size'), 10);
        }
        if (!isNaN(infoFontSize) && infoFontSize > 0) {
            $slideshow[0].style.setProperty('--jzsa-info-font-size', infoFontSize + 'px');
        } else {
            var inheritedInfoFontSize = $galleryContainer[0].style.getPropertyValue('--jzsa-info-font-size');
            if (inheritedInfoFontSize) {
                $slideshow[0].style.setProperty('--jzsa-info-font-size', inheritedInfoFontSize);
            }
        }
        var infoFontFamily = ($galleryContainer.attr('data-fullscreen-info-font-family') || $galleryContainer.attr('data-info-font-family') || '').trim();
        if (infoFontFamily) {
            $slideshow[0].style.setProperty('--jzsa-info-font-family', infoFontFamily);
        } else {
            var inheritedInfoFontFamily = $galleryContainer[0].style.getPropertyValue('--jzsa-info-font-family');
            if (inheritedInfoFontFamily) {
                $slideshow[0].style.setProperty('--jzsa-info-font-family', inheritedInfoFontFamily);
            }
        }
        var infoFontColor = ($galleryContainer.attr('data-fullscreen-info-font-color') || $galleryContainer.attr('data-info-font-color') || '').trim();
        if (infoFontColor) {
            $slideshow[0].style.setProperty('--jzsa-info-font-color', infoFontColor);
        } else {
            var inheritedInfoFontColor = $galleryContainer[0].style.getPropertyValue('--jzsa-info-font-color');
            if (inheritedInfoFontColor) {
                $slideshow[0].style.setProperty('--jzsa-info-font-color', inheritedInfoFontColor);
            }
        }
        var infoBackgroundColor = ($galleryContainer.attr('data-fullscreen-info-background-color') || $galleryContainer.attr('data-info-background-color') || '').trim();
        if (infoBackgroundColor) {
            $slideshow[0].style.setProperty('--jzsa-info-background-color', infoBackgroundColor);
        } else {
            var inheritedInfoBackgroundColor = $galleryContainer[0].style.getPropertyValue('--jzsa-info-background-color');
            if (inheritedInfoBackgroundColor) {
                $slideshow[0].style.setProperty('--jzsa-info-background-color', inheritedInfoBackgroundColor);
            }
        }
        var fullscreenMosaicCornerRadius = parseInt($galleryContainer.attr('data-fullscreen-mosaic-corner-radius'), 10);
        if (!isNaN(fullscreenMosaicCornerRadius) && fullscreenMosaicCornerRadius >= 0) {
            $slideshow[0].style.setProperty('--jzsa-fullscreen-mosaic-corner-radius', fullscreenMosaicCornerRadius + 'px');
        } else {
            var inheritedFullscreenMosaicCornerRadius = $galleryContainer[0].style.getPropertyValue('--jzsa-fullscreen-mosaic-corner-radius');
            if (inheritedFullscreenMosaicCornerRadius) {
                $slideshow[0].style.setProperty('--jzsa-fullscreen-mosaic-corner-radius', inheritedFullscreenMosaicCornerRadius);
            }
        }

        return slideshowId;
    }

    /**
     * Parse Google Photos aspect ratio from a URL like "…=w800-h600".
     * Returns width/height ratio, defaulting to 4/3.
     *
     * @param  {string} url Photo URL.
     * @return {number} Aspect ratio (width / height).
     */
    function parseAspectRatio(url) {
        var match = url.match(/=w(\d+)-h(\d+)/);
        if (match) {
            var w = parseInt(match[1], 10);
            var h = parseInt(match[2], 10);
            if (w > 0 && h > 0) {
                return w / h;
            }
        }
        return 4 / 3; // safe fallback
    }

    /**
     * Aspect ratio of a photo for the justified layout.
     *
     * The photo's own width and height come first. The "=w800-h600" in a Google
     * URL is only the bounding box requested from Google, not the photo's shape,
     * so it is the fallback for items whose size is unknown.
     *
     * @param  {Object} photo Photo object.
     * @return {number} Aspect ratio (width / height).
     */
    function photoAspectRatio(photo) {
        var w = parseInt(photo.width, 10);
        var h = parseInt(photo.height, 10);
        if (w > 0 && h > 0) {
            return w / h;
        }
        return parseAspectRatio(photo.preview || photo.full || '');
    }

    /**
     * Group photos into rows for a justified gallery.
     * Each row fills approximately `containerWidth` when photos are scaled to `targetHeight`.
     *
     * @param  {Array}  photos         Array of {photo, ratio, index}.
     * @param  {number} containerWidth Available pixel width.
     * @param  {number} targetHeight   Desired row height in pixels.
     * @param  {number} gap            Pixel gap between photos.
     * @return {Array}  Array of rows, each row being an array of photo items.
     */
    function buildJustifiedRows(photos, containerWidth, targetHeight, gap) {
        var rows = [];
        var currentRow = [];
        var currentRowWidth = 0;

        photos.forEach(function(item) {
            var photoWidth = targetHeight * item.ratio;
            var gapBefore = currentRow.length > 0 ? gap : 0;

            // Rows keep one height and are stretched or squeezed to the container
            // width, which crops the photos a little. Close the row before this
            // photo when the row without it is nearer to the container width.
            var widthWith = currentRowWidth + gapBefore + photoWidth;
            if (currentRow.length > 0 && widthWith > containerWidth &&
                    widthWith - containerWidth > containerWidth - currentRowWidth) {
                rows.push(currentRow);
                currentRow = [];
                currentRowWidth = 0;
                gapBefore = 0;
            }

            currentRow.push(item);
            currentRowWidth += gapBefore + photoWidth;
        });

        if (currentRow.length > 0) {
            rows.push(currentRow);
        }

        return rows;
    }

    /**
     * Render a grid CSS gallery of thumbnails into `$container`.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {Array}  pageItems  Array of objects: { photo, index }.
     */
    function buildUniformGallery($container, pageItems, options) {
        var renderOptions = options || {};
        var placeholderCount = parseInt(renderOptions.placeholderCount, 10);
        if (isNaN(placeholderCount) || placeholderCount < 0) {
            placeholderCount = 0;
        }
        var tileHeight = parseFloat(renderOptions.tileHeight);
        if (!isFinite(tileHeight) || tileHeight <= 0) {
            tileHeight = 0;
        }
        var tileHeightValue = tileHeight > 0 ? (Math.round(tileHeight * 1000) / 1000) + 'px' : '';
        var tileStyleAttr = tileHeightValue ? ' style="height:' + tileHeightValue + ';"' : '';
        var tileFillClass = tileHeightValue ? ' jzsa-gallery-tile-fill' : '';

        var columns       = parseInt(readGalleryAttr($container, 'columns'), 10) || 3;
        var columnsTablet = parseInt(readGalleryAttr($container, 'columns-tablet'), 10) || 2;
        var columnsMobile = parseInt(readGalleryAttr($container, 'columns-mobile'), 10) || 1;
        // Pass column counts and gap as CSS custom properties so the media queries pick them up
        var galleryGap = parseInt(readGalleryAttr($container, 'gap'), 10) || 4;
        $container[0].style.setProperty('--jzsa-gallery-columns',        columns);
        $container[0].style.setProperty('--jzsa-gallery-columns-tablet', columnsTablet);
        $container[0].style.setProperty('--jzsa-gallery-columns-mobile', columnsMobile);
        $container[0].style.setProperty('--jzsa-gallery-gap',            galleryGap + 'px');
        setGalleryCaptionGap($container);
        var notLocked = $container.attr('data-interaction-lock') !== 'true';
        var thumbLightboxOn = notLocked && !!$container.attr('data-lightbox-toggle') && $container.attr('data-lightbox-toggle') !== 'disabled';
        var thumbFsOn = notLocked && $container.attr('data-fullscreen-toggle') !== 'disabled';
        var thumbDualExpand = thumbLightboxOn && thumbFsOn;
        var allowThumbFullscreen = thumbLightboxOn || thumbFsOn;
        var thumbExpandI18nKey = thumbLightboxOn ? 'openMediaLightbox' : 'openMediaFullscreen';
        $container.toggleClass('jzsa-has-dual-expand', thumbDualExpand);
        var showThumbLink = $container.attr('data-show-link-button') === 'true' && notLocked;
        var showThumbDownload = $container.attr('data-show-download-button') === 'true' && notLocked;
        // {download-item} in a tile caption uses the tile's download control, hidden when the button is off.
        var hiddenThumbDownload = !showThumbDownload && notLocked && infoFormatsUseDownload($container[0]);
        var thumbAlbumUrl = $container.attr('data-album-url') || '';
        var videoTilesAreThumbnails = $container.attr('data-gallery-video-inline') === 'false';

        var html = '';
        pageItems.forEach(function(item, position) {
            var photo = item.photo;
            var globalIndex = item.index;
            var isVideo = photo.type === 'video';
            var videoAsThumb = isVideo && videoTilesAreThumbnails;
            var baseSrc = photo.preview || photo.full;
            var src = isVideo && !videoAsThumb ? baseSrc : directMediaUrl(baseSrc);
            var tileSrc = !isVideo && photo.tile ? photo.tile : baseSrc;
            var itemClass = 'jzsa-gallery-item' + (isVideo ? (videoAsThumb ? ' jzsa-gallery-item-video-thumb' : ' jzsa-gallery-item-video') : '');
            var mediaLabel = isVideo ? 'video' : 'photo';
            var mediaHtml;

            if (isVideo && !videoAsThumb) {
                var videoSrc = photo.video || src;
                mediaHtml = buildVideoHtml({ src: videoSrc, poster: src, mediaIndex: globalIndex, duration: photo.duration, width: photo.width, height: photo.height });
            } else {
                mediaHtml =
                    '<img class="jzsa-gallery-thumb' + tileFillClass + '"' +
                    galleryTileSrcAttrs($container, tileSrc, tileSrc !== baseSrc, position) +
                    galleryTileUpgradeAttrs(tileSrc, baseSrc) +
                    galleryTileFallbackAttr(isVideo ? null : photo) +
                    (tileSrc !== photo.full ? ' data-full-src="' + photo.full + '"' : '') +
                    ' data-index="' + globalIndex + '"' +
                    ' alt="' + mediaLabel.charAt(0).toUpperCase() + mediaLabel.slice(1) + ' ' + (globalIndex + 1) + '"' +
                    ' draggable="false"' +
                    ' decoding="' + (IS_IOS ? 'sync' : 'async') + '"' +
                    ' referrerpolicy="no-referrer"' + tileStyleAttr + '>' +
                    (videoAsThumb ? buildVideoTileDurationHtml(photo) : '');
            }

            var thumbOverlayBtns = '';
            if (showThumbLink && thumbAlbumUrl) {
                thumbOverlayBtns += inlineOpenButtonHtml($container, photo, 'jzsa-gallery-thumb-link-btn swiper-button-external-link', false);
            }
            if (showThumbDownload || hiddenThumbDownload) {
                thumbOverlayBtns += '<div class="jzsa-gallery-thumb-download-btn swiper-button-download' + (showThumbDownload ? '' : ' jzsa-download-proxy') + '" role="button" tabindex="' + (showThumbDownload ? '0' : '-1') + '" data-index="' + globalIndex + '" data-media-type="' + mediaLabel + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('downloadMedia', globalIndex + 1)) + '"' + (buttonTooltipFor($container, '', 'download') ? ' title="' + jzsaEscapeAttr(buttonTooltipFor($container, '', 'download')) + '"' : '') + '></div>';
            }
            if (allowThumbFullscreen) {
                if (thumbDualExpand) {
                    thumbOverlayBtns += '<div class="jzsa-gallery-thumb-fs-btn swiper-button-lightbox" role="button" tabindex="0" data-index="' + globalIndex + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('openMediaLightbox', globalIndex + 1)) + '"></div>';
                    thumbOverlayBtns += '<div class="jzsa-gallery-thumb-fs-btn swiper-button-fullscreen" role="button" tabindex="0" data-index="' + globalIndex + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('openMediaFullscreen', globalIndex + 1)) + '"></div>';
                } else {
                    var singleExpandClass = thumbLightboxOn ? 'swiper-button-lightbox' : 'swiper-button-fullscreen';
                    thumbOverlayBtns += '<div class="jzsa-gallery-thumb-fs-btn ' + singleExpandClass + '" role="button" tabindex="0" data-index="' + globalIndex + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n(thumbExpandI18nKey, globalIndex + 1)) + '"></div>';
                }
            }

            // Info box overlays for gallery thumbnails.
            var thumbZoneFormats = readInfoZoneFormats($container);
            var thumbZoneHtml = buildInfoZoneHtml(photo, thumbZoneFormats.inline, thumbZoneFormats.fullscreen, {
                item: String(globalIndex + 1),
                items: String(parseInt($container.attr('data-total-count'), 10) || 0),
                albumTitle: $container.attr('data-album-title') || ''
            }, { bottomOrder: GALLERY_INFO_BOTTOM_ORDER });

            html += wrapGalleryTileWithCaption($container,
                '<div class="' + itemClass + '" data-index="' + globalIndex + '">' +
                    mediaHtml +
                    thumbZoneHtml +
                    thumbOverlayBtns +
                '</div>', photo, globalIndex, '');
        });

        for (var i = 0; i < placeholderCount; i++) {
            html += '<div class="jzsa-gallery-placeholder' + tileFillClass + '" aria-hidden="true"' + tileStyleAttr + '></div>';
        }

        renderGalleryMarkup($container, html);
    }

    /**
     * Render gallery HTML while preserving transient overlay nodes (like loader).
     *
     * @param {jQuery} $container Gallery album element.
     * @param {string} html       Gallery markup to render.
     */
    function renderGalleryMarkup($container, html) {
        // Pause any playing videos before destroying DOM to prevent orphan audio
        $container.find('video.jzsa-video-player').each(function() {
            if (this._jzsaPlyr && this._jzsaPlyr.playing) {
                this._jzsaPlyr.pause();
            }
        });
        destroyPlyrInContainer($container);
        // Keep the loader in place: taking it out of the page would restart its
        // delayed fade-in, so a spinner already on screen would blink.
        var $loader = $container.children('.jzsa-loader').first();
        if ($loader.length) {
            $container.contents().not($loader).remove();
            $loader.before(html);
        } else {
            $container.html(html);
        }
        watchGalleryTilesNearScreen($container);
        prepareVideoPlayers($container);
        scheduleDurationPrefetch($container);
        showGalleryThumbsWhenLoaded($container);
        if (window.JZSALayoutInlineAdapter && window.JZSALayoutEngine) {
            var host = $container[0];
            if (host._jzsaLayoutTileController) host._jzsaLayoutTileController.dispose();
            host._jzsaLayoutTileController = window.JZSALayoutInlineAdapter.createTileController(
                host, window.JZSALayoutEngine, '.jzsa-gallery-item'
            );
            $container.off('.jzsaLayoutTiles').on('jzsa:exif-update.jzsaLayoutTiles', host._jzsaLayoutTileController.schedule);
        }
    }

    // While a thumbnail loads, its tile shows a soft grey area instead of empty page;
    // the image then fades in. Thumbnails already loaded (from the cache) skip this.
    function showGalleryThumbsWhenLoaded($container) {
        $container.find('img.jzsa-gallery-thumb').each(function() {
            var img = this;
            if (img.complete && img.naturalWidth > 0) {
                return;
            }
            var $item = $(img).closest('.jzsa-gallery-item');
            $item.addClass('jzsa-tile-pending');
            function reveal() {
                $(img).off('.jzsaTile');
                $item.removeClass('jzsa-tile-pending');
            }
            $(img).on('load.jzsaTile', reveal);
            // A failed direct URL is retried with its stable URL (see the document
            // error listener). Only when the src stays the same is the image really
            // broken; then show it as before rather than keep an empty grey tile.
            $(img).on('error.jzsaTile', function() {
                var failedSrc = img.getAttribute('src');
                window.setTimeout(function() {
                    if (img.getAttribute('src') === failedSrc) {
                        reveal();
                    }
                }, 0);
            });
        });
    }

    /**
     * Measure gallery width with a safe fallback.
     *
     * @param {jQuery} $container Gallery album element.
     * @return {number}
     */
    function getGalleryContainerWidth($container) {
        var containerWidth = $container.width();
        if (!containerWidth || containerWidth < 10) {
            return 800;
        }
        return containerWidth;
    }

    /**
     * Render precomputed justified rows into `$container`.
     *
     * @param {jQuery} $container      Gallery album element.
     * @param {Array}  rows            Array of justified rows.
     * @param {number} containerWidth  Available width in pixels.
     * @param {number} targetHeight    Row height in pixels.
     * @param {number} gap             Gap between thumbnails in pixels.
     */
    function renderJustifiedRows($container, rows, containerWidth, targetHeight, gap) {
        setGalleryCaptionGap($container);
        var notLocked = $container.attr('data-interaction-lock') !== 'true';
        var thumbLightboxOn = notLocked && !!$container.attr('data-lightbox-toggle') && $container.attr('data-lightbox-toggle') !== 'disabled';
        var thumbFsOn = notLocked && $container.attr('data-fullscreen-toggle') !== 'disabled';
        var thumbDualExpand = thumbLightboxOn && thumbFsOn;
        var allowThumbFullscreen = thumbLightboxOn || thumbFsOn;
        var thumbExpandI18nKey = thumbLightboxOn ? 'openMediaLightbox' : 'openMediaFullscreen';
        $container.toggleClass('jzsa-has-dual-expand', thumbDualExpand);
        var showThumbLink = $container.attr('data-show-link-button') === 'true' && notLocked;
        var showThumbDownload = $container.attr('data-show-download-button') === 'true' && notLocked;
        // {download-item} in a tile caption uses the tile's download control, hidden when the button is off.
        var hiddenThumbDownload = !showThumbDownload && notLocked && infoFormatsUseDownload($container[0]);
        var thumbAlbumUrl = $container.attr('data-album-url') || '';
        var videoTilesAreThumbnails = $container.attr('data-gallery-video-inline') === 'false';
        var html = '';
        var tilePosition = 0;
        rows.forEach(function(row) {
            var totalRatio    = row.reduce(function(sum, item) { return sum + item.ratio; }, 0);
            var totalGap      = gap * (row.length - 1);
            var availableWidth = containerWidth - totalGap;

            html += '<div class="jzsa-justified-row">';
            row.forEach(function(item) {
                var width = Math.round((item.ratio / totalRatio) * availableWidth);
                var src   = item.photo.preview || item.photo.full;
                var isVideo = item.photo.type === 'video';
                var tileSrc = !isVideo && item.photo.tile ? item.photo.tile : src;
                var videoAsThumb = isVideo && videoTilesAreThumbnails;
                var itemClass = 'jzsa-gallery-item' + (isVideo ? (videoAsThumb ? ' jzsa-gallery-item-video-thumb' : ' jzsa-gallery-item-video') : '');
                var mediaLabel = isVideo ? 'video' : 'photo';
                var mediaHtml;

                if (isVideo && !videoAsThumb) {
                    var videoSrc = item.photo.video || src;
                    mediaHtml = buildVideoHtml({ src: videoSrc, poster: src, mediaIndex: item.index, duration: item.photo.duration, width: item.photo.width, height: item.photo.height });
                } else {
                    mediaHtml =
                        '<img class="jzsa-gallery-thumb jzsa-justified-thumb"' +
                        galleryTileSrcAttrs($container, tileSrc, tileSrc !== src, tilePosition++) +
                        galleryTileUpgradeAttrs(tileSrc, src) +
                        galleryTileFallbackAttr(isVideo ? null : item.photo) +
                        (tileSrc !== item.photo.full ? ' data-full-src="' + item.photo.full + '"' : '') +
                        ' data-index="' + item.index + '"' +
                        ' alt="' + mediaLabel.charAt(0).toUpperCase() + mediaLabel.slice(1) + ' ' + (item.index + 1) + '"' +
                        ' draggable="false"' +
                        ' decoding="' + (IS_IOS ? 'sync' : 'async') + '"' +
                        ' referrerpolicy="no-referrer"' +
                        ' style="width:100%;height:100%;">' +
                        (videoAsThumb ? buildVideoTileDurationHtml(item.photo) : '');
                }

                var thumbOverlayBtns = '';
                if (showThumbLink && thumbAlbumUrl) {
                    thumbOverlayBtns += inlineOpenButtonHtml($container, item.photo, 'jzsa-gallery-thumb-link-btn swiper-button-external-link', false);
                }
                if (showThumbDownload || hiddenThumbDownload) {
                    thumbOverlayBtns += '<div class="jzsa-gallery-thumb-download-btn swiper-button-download' + (showThumbDownload ? '' : ' jzsa-download-proxy') + '" role="button" tabindex="' + (showThumbDownload ? '0' : '-1') + '" data-index="' + item.index + '" data-media-type="' + mediaLabel + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('downloadMedia', item.index + 1)) + '"' + (buttonTooltipFor($container, '', 'download') ? ' title="' + jzsaEscapeAttr(buttonTooltipFor($container, '', 'download')) + '"' : '') + '></div>';
                }
                if (allowThumbFullscreen) {
                    if (thumbDualExpand) {
                        thumbOverlayBtns += '<div class="jzsa-gallery-thumb-fs-btn swiper-button-lightbox" role="button" tabindex="0" data-index="' + item.index + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('openMediaLightbox', item.index + 1)) + '"></div>';
                        thumbOverlayBtns += '<div class="jzsa-gallery-thumb-fs-btn swiper-button-fullscreen" role="button" tabindex="0" data-index="' + item.index + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n('openMediaFullscreen', item.index + 1)) + '"></div>';
                    } else {
                        var singleExpandClass = thumbLightboxOn ? 'swiper-button-lightbox' : 'swiper-button-fullscreen';
                        thumbOverlayBtns += '<div class="jzsa-gallery-thumb-fs-btn ' + singleExpandClass + '" role="button" tabindex="0" data-index="' + item.index + '" aria-label="' + jzsaEscapeAttr(jzsaFormatI18n(thumbExpandI18nKey, item.index + 1)) + '"></div>';
                    }
                }

                // Info box overlays for justified thumbnails.
                var justifiedZoneFormats = readInfoZoneFormats($container);
                var justifiedZoneHtml = buildInfoZoneHtml(item.photo, justifiedZoneFormats.inline, justifiedZoneFormats.fullscreen, {
                    item: String(item.index + 1),
                    items: String(parseInt($container.attr('data-total-count'), 10) || 0),
                    albumTitle: $container.attr('data-album-title') || ''
                });

                html += wrapGalleryTileWithCaption($container,
                    '<div class="' + itemClass + '" data-index="' + item.index + '" style="width:' + width + 'px;height:' + targetHeight + 'px;">' +
                        mediaHtml +
                        justifiedZoneHtml +
                        thumbOverlayBtns +
                    '</div>', item.photo, item.index, 'width:' + width + 'px;');
            });
            html += '</div>';
        });

        renderGalleryMarkup($container, html);
    }

    /**
     * Determine the active grid-gallery column count for the current viewport.
     *
     * @param {jQuery} $container Gallery album element.
     * @return {number}
     */
    function getUniformColumnsForViewport($container) {
        var columnsDesktop = parseInt(readGalleryAttr($container, 'columns'), 10) || 3;
        var columnsTablet  = parseInt(readGalleryAttr($container, 'columns-tablet'), 10) || 2;
        var columnsMobile  = parseInt(readGalleryAttr($container, 'columns-mobile'), 10) || 1;
        var viewportWidth  = window.innerWidth || document.documentElement.clientWidth || 1024;

        if (viewportWidth <= 480) {
            return columnsMobile;
        }

        if (viewportWidth <= 768) {
            return columnsTablet;
        }

        return columnsDesktop;
    }

    /**
     * Build a page slice of photos for the gallery renderer.
     *
     * @param {Array}  allPhotos Full ordered photo array.
     * @param {number} pageIndex Zero-based page index.
     * @param {number} pageSize  Photos per page.
     * @return {Array} Array of objects: { photo, index }.
     */
    function getGalleryPageItems(allPhotos, pageIndex, pageSize) {
        var items = [];
        var safePageSize = pageSize > 0 ? pageSize : (allPhotos.length || 1);
        var start = pageIndex * safePageSize;
        var end = Math.min(start + safePageSize, allPhotos.length);

        for (var i = start; i < end; i++) {
            items.push({
                photo: allPhotos[i],
                index: i
            });
        }

        return items;
    }

    /**
     * Ensure the gallery container is wrapped by a positioned shell for overlay controls.
     *
     * @param {jQuery} $container Gallery album element.
     * @return {jQuery} Shell element.
     */
    function ensureGalleryShell($container) {
        var $shell = $container.parent('.jzsa-gallery-shell');

        if (!$shell.length) {
            $container.wrap('<div class="jzsa-gallery-shell"></div>');
            $shell = $container.parent('.jzsa-gallery-shell');
        }
		$shell.attr('data-jzsa-controls-style', $container.attr('data-jzsa-controls-style') || 'classic');

        // Keep shell dimensions aligned with explicit shortcode size so
        // overlaid gallery controls (prev/next/counter) stay within the same box.
        // Use renderer-provided explicit attributes to avoid style drift when
        // JS temporarily sets container width/height to percentages.
        var explicitWidthPx = parseInt(readGalleryAttr($container, 'explicit-width'), 10);
        var explicitHeightPx = parseInt(readGalleryAttr($container, 'explicit-height'), 10);

        var hasExplicitWidth  = !isNaN(explicitWidthPx) && explicitWidthPx > 0;
        var hasExplicitHeight = !isNaN(explicitHeightPx) && explicitHeightPx > 0;

        var explicitWidth = hasExplicitWidth
            ? explicitWidthPx + 'px'
            : (($container[0] && $container[0].style) ? $container[0].style.width : '');
        var explicitHeight = hasExplicitHeight
            ? explicitHeightPx + 'px'
            : (($container[0] && $container[0].style) ? $container[0].style.height : '');

        $shell.css('width', explicitWidth || '');
        // Allow the shell to shrink on narrow screens when a width was explicitly set.
        $shell.css('max-width', explicitWidth ? '100%' : '');

        // When both dimensions are explicit, swap fixed height for aspect-ratio on
        // modern browsers so the height scales proportionally as the width shrinks.
        // Fall back to the original fixed-height behaviour on browsers that don't
        // support aspect-ratio (mainly iOS ≤ 14).
        if (hasExplicitWidth && hasExplicitHeight &&
                typeof CSS !== 'undefined' && CSS.supports && CSS.supports('aspect-ratio', '1')) {
            $shell.css('height', '');
            $shell.css('aspect-ratio', explicitWidthPx + ' / ' + explicitHeightPx);
        } else {
            $shell.css('aspect-ratio', '');
            $shell.css('height', explicitHeight || '');
        }

        $shell.toggleClass('jzsa-gallery-shell-bounded', !!(explicitWidth || explicitHeight));

        // When shell is explicitly bounded, keep gallery content inside that box.
        if (explicitWidth) {
            $container.css('width', '100%');
        } else {
            $container.css('width', '');
        }
        if (explicitHeight) {
            $container.css('height', '100%');
        } else {
            $container.css('height', '');
        }

        return $shell;
    }

    /**
     * Build/update gallery pagination controls using existing Swiper-style controls.
     *
     * @param {jQuery}   $container    Gallery album element.
     * @param {Object}   state         Pagination state object.
     * @param {Function} onPageChange  Callback invoked with next page index.
     * @param {Object}   options       Optional controls config.
     */
    function setupGalleryPaginationControls($container, state, onPageChange, options) {
        var config = options || {};
        if ($container.attr('data-interaction-lock') === 'true') {
            removeGalleryPaginationControls($container);
            return;
        }

        var showCounter = config.showCounter !== false;
        var showAutoplayProgress = !!config.showAutoplayProgress;
        var showSlideshowControls = !!config.showSlideshowControls;
        var isAutoplayRunning = typeof config.isAutoplayRunning === 'function' ? config.isAutoplayRunning : null;
        var onToggleAutoplay = typeof config.onToggleAutoplay === 'function' ? config.onToggleAutoplay : null;
        var controlsId = $container.attr('id') + '-gallery-controls';
        var $shell = ensureGalleryShell($container);
        var $controls = $('#' + controlsId);
        var infoHaloEffect = readBooleanDataAttr($container, 'data-info-halo-effect', true);
        var pageBottomFmt = $container.attr('data-gallery-info-bottom');
        if (pageBottomFmt === undefined) {
            pageBottomFmt = $container.attr('data-gallery-page-bottom');
        }
        var showSinglePageInfo = state.totalPages <= 1 && config.showSinglePageInfo === true &&
            typeof pageBottomFmt === 'string' && pageBottomFmt !== '';

        if (state.totalPages <= 1 && !showSinglePageInfo) {
            $controls.remove();
            return;
        }

        if (!$controls.length) {
            var html =
                '<div id="' + controlsId + '" class="jzsa-gallery-controls jzsa-album" data-info-halo-effect="' + (infoHaloEffect ? 'true' : 'false') + '" role="group" aria-label="Gallery page navigation">' +
                    '<div class="swiper-button-prev" role="button" tabindex="0" aria-label="' + jzsaEscapeAttr(jzsaI18n('previousGalleryPage')) + '"></div>' +
                    '<div class="swiper-pagination" aria-live="polite"></div>' +
                    '<button class="swiper-button-play-pause" title="' + jzsaEscapeAttr(jzsaI18n('playPause')) + '" aria-label="' + jzsaEscapeAttr(jzsaI18n('pauseSlideshow')) + '"></button>' +
                    '<div class="swiper-slideshow-progress" aria-hidden="true"><div class="swiper-slideshow-progress-bar"></div></div>' +
                    '<div class="swiper-button-next" role="button" tabindex="0" aria-label="' + jzsaEscapeAttr(jzsaI18n('nextGalleryPage')) + '"></div>' +
                '</div>';

            $shell.append(html);
            $controls = $('#' + controlsId);
        }

        $controls.attr('data-info-halo-effect', infoHaloEffect ? 'true' : 'false');
		$controls.attr('data-jzsa-controls-style', $container.attr('data-jzsa-controls-style') || 'classic');
		$controls.toggleClass('jzsa-gallery-info-only', showSinglePageInfo);
        [
            'data-info-top-halo-effect',
            'data-info-top-secondary-halo-effect',
            'data-info-bottom-halo-effect',
            'data-gallery-info-bottom-halo-effect',
            'data-gallery-info-bottom-text-align',
            'data-gallery-info-bottom-wrap',
            'data-album-title-halo-effect'
        ].forEach(function(attrName) {
            var haloAttrValue = $container.attr(attrName);
            if (haloAttrValue !== undefined) {
                $controls.attr(attrName, haloAttrValue);
            } else {
                $controls.removeAttr(attrName);
            }
        });

        var $prev = $controls.find('.swiper-button-prev');
        var $next = $controls.find('.swiper-button-next');
        var $status = $controls.find('.swiper-pagination');
        var $playPause = $controls.find('.swiper-button-play-pause');
        var $progressContainer = $controls.find('.swiper-slideshow-progress');
        var $progressBar = $controls.find('.swiper-slideshow-progress-bar');
        var controlsColor = $container.attr('data-controls-color');
        if (controlsColor) {
            $controls[0].style.setProperty('--jzsa-controls-color', controlsColor);
            applyControlsColorToIcons('#' + $container.attr('id'), controlsColor);
        }
        var infoFontSize = getInfoFontSizePx($container, 'data-info-font-size', 12);
        $controls[0].style.setProperty('--jzsa-info-font-size', infoFontSize + 'px');
        var infoFontFamily = getInfoFontFamily($container, 'data-info-font-family', '');
        if (infoFontFamily) {
            $controls[0].style.setProperty('--jzsa-info-font-family', infoFontFamily);
        } else {
            $controls[0].style.removeProperty('--jzsa-info-font-family');
        }
        var infoFontColor = getInfoFontColor($container, 'data-info-font-color', '');
        if (infoFontColor) {
            $controls[0].style.setProperty('--jzsa-info-font-color', infoFontColor);
        } else {
            $controls[0].style.removeProperty('--jzsa-info-font-color');
        }
        var infoBackgroundColor = getInfoFontColor($container, 'data-info-background-color', '');
        if (infoBackgroundColor) {
            $controls[0].style.setProperty('--jzsa-info-background-color', infoBackgroundColor);
        } else {
            $controls[0].style.removeProperty('--jzsa-info-background-color');
        }
        if ($controls.attr('data-jzsa-controls-style') !== 'classic') {
            syncInfoBackgroundClear($controls[0]);
        } else {
            $controls.removeClass('jzsa-info-bg-clear');
        }

        function isActivationKey(e) {
            return e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32;
        }

        function bindControl($el, direction) {
            function activate(e) {
                if (e.type === 'keydown' && !isActivationKey(e)) {
                    return;
                }
                e.preventDefault();
                if ($container.data('jzsaGalleryAnimating')) {
                    return;
                }

                var nextPage = state.currentPage + direction;
                if (nextPage < 0) {
                    nextPage = state.totalPages - 1;
                } else if (nextPage > state.totalPages - 1) {
                    nextPage = 0;
                }

                onPageChange(nextPage, direction);
            }

            $el.off('click.jzsaGallery keydown.jzsaGallery');
            $el.on('click.jzsaGallery', activate);
            $el.on('keydown.jzsaGallery', activate);
        }

        bindControl($prev, -1);
        bindControl($next, 1);

        $controls.toggleClass('jzsa-gallery-slideshow-enabled', showSlideshowControls);
        if (showSlideshowControls) {
            var running = isAutoplayRunning ? isAutoplayRunning() : false;
            $playPause.toggleClass('playing', !!running);
            $playPause.attr('aria-label', running ? jzsaI18n('pauseSlideshow') : jzsaI18n('resumeSlideshow'));
            $playPause.attr('title', running ? jzsaI18n('pauseSlideshow') : jzsaI18n('resumeSlideshow'));

            $playPause.off('click.jzsaGallery keydown.jzsaGallery');
            $playPause.on('click.jzsaGallery keydown.jzsaGallery', function(e) {
                if (e.type === 'keydown' && !isActivationKey(e)) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                if (onToggleAutoplay) {
                    onToggleAutoplay();
                }
            });
        } else {
            $playPause.off('click.jzsaGallery keydown.jzsaGallery');
            $playPause.removeClass('playing');
        }

	        if (showCounter && typeof pageBottomFmt === 'string') {
            // gallery-info-bottom is the final parser-provided format string (with legacy fallback to gallery-page-bottom).
            var pageText = resolveInfoPlaceholders(pageBottomFmt, {}, {
                page: String(state.currentPage + 1),
                pages: String(state.totalPages),
                albumTitle: $container.attr('data-album-title') || ''
            });
            $status.text(pageText).toggle(pageText !== '');
        } else {
            $status.hide();
        }
        $prev.removeClass('swiper-button-disabled').attr('aria-disabled', 'false');
        $next.removeClass('swiper-button-disabled').attr('aria-disabled', 'false');
        $progressBar.css({
            transform: 'scaleX(1)',
            transition: 'none'
        });
        $progressContainer.css('display', showAutoplayProgress ? 'block' : 'none');
    }

    /**
     * Remove gallery pagination controls if they are present.
     *
     * @param {jQuery} $container Gallery album element.
     */
    function removeGalleryPaginationControls($container) {
        $('#' + $container.attr('id') + '-gallery-controls').remove();
    }

    /**
     * Enable or disable fixed-height gallery scrolling.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {boolean} enabled   Whether scrolling mode is enabled.
     * @param {number} maxHeight  Max visible height in pixels.
     */
    function setGalleryScrollableState($container, enabled, maxHeight) {
        if (!enabled) {
            $container.removeClass('jzsa-gallery-scrollable');
            $container.css('max-height', '');
            removeGalleryScrollHint($container);
            return;
        }

        $container.addClass('jzsa-gallery-scrollable');

        if (typeof maxHeight === 'number' && maxHeight > 0) {
            $container.css('max-height', Math.floor(maxHeight) + 'px');
        } else {
            $container.css('max-height', '');
        }

        createGalleryScrollHint($container);
    }

    function createGalleryScrollHint($container) {
        var $shell = $container.closest('.jzsa-gallery-shell');
        if (!$shell.length) {
            return;
        }

        removeGalleryScrollHint($container);

        var label = jzsaI18n('scrollForMore') || 'Scroll for more';
        var $label = $('<span class="jzsa-scroll-hint-label"></span>').text(label);
        var $icon  = $('<span class="jzsa-scroll-hint-icon" aria-hidden="true"></span>').html(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 24" fill="none"' +
            ' stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M5 10 L5 3 M3 6 L5 3 L7 6"/>' +
            '<path d="M5 14 L5 21 M3 18 L5 21 L7 18"/>' +
            '<rect x="13" y="3" width="7" height="18" rx="3.5"/>' +
            '<circle cx="16.5" cy="7" r="1.5" fill="white" stroke="none"/>' +
            '</svg>'
        );
        var $hint  = $('<div class="jzsa-gallery-scroll-hint" aria-hidden="true"></div>')
            .append($label)
            .append($icon);
        $shell.append($hint);

        // Double rAF ensures the browser has painted opacity:0 before
        // the transition to opacity:1 starts, giving a clean fade-in.
        requestAnimationFrame(function() {
            requestAnimationFrame(function() {
                $hint.addClass('jzsa-gallery-scroll-hint--visible');
            });
        });

        function fadeOutHint() {
            clearTimeout(autoHideTimer);
            $container.off('scroll.jzsaScrollHint');
            $hint.removeClass('jzsa-gallery-scroll-hint--visible');
            setTimeout(function() { $hint.remove(); }, 850);
        }

        var autoHideTimer = setTimeout(fadeOutHint, 3000);
        $hint.data('jzsa-auto-hide', autoHideTimer);

        $container.one('scroll.jzsaScrollHint', fadeOutHint);
    }

    function removeGalleryScrollHint($container) {
        var $shell = $container.closest('.jzsa-gallery-shell');
        var $existing = $shell.find('.jzsa-gallery-scroll-hint');
        clearTimeout($existing.data('jzsa-auto-hide'));
        $existing.remove();
        $container.off('scroll.jzsaScrollHint');
    }

    /**
     * Keep paginated gallery height stable across pages to avoid layout jumps.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {boolean} enabled   Whether fixed-height pagination is enabled.
     * @param {number} height     Target minimum height in pixels.
     */
    function setGalleryPaginationHeightState($container, enabled, height) {
        if (!enabled || typeof height !== 'number' || height <= 0) {
            $container.css('min-height', '');
            return;
        }

        $container.css('min-height', Math.ceil(height) + 'px');
    }

    /**
     * Build a stable visual snapshot of the current gallery markup for transitions.
     *
     * @param {jQuery} $source Gallery album element.
     * @return {jQuery} Snapshot node.
     */
    function createGalleryTransitionSnapshot($source) {
        var $snapshot = $source.clone(false, false);
        var isCssGallery = false;
        $snapshot.removeAttr('id');
        $snapshot.removeClass('jzsa-gallery-scrollable jzsa-gallery-transition-target');
        $snapshot.css({
            maxHeight: '',
            overflowY: '',
            overflowX: '',
            visibility: '',
            transform: '',
            transition: '',
            scrollbarGutter: ''
        });

        var sourceRect = $source[0] ? $source[0].getBoundingClientRect() : null;
        if (sourceRect && sourceRect.width > 0) {
            $snapshot.css('width', sourceRect.width + 'px');
        }

        // Freeze computed layout to prevent intermediate one-tile flashes.
        if ($source[0] && window.getComputedStyle) {
            var sourceStyle = window.getComputedStyle($source[0]);
            if (sourceStyle && sourceStyle.display === 'grid') {
                isCssGallery = true;
                $snapshot.css({
                    display: 'grid',
                    gridTemplateColumns: sourceStyle.gridTemplateColumns,
                    gridAutoRows: sourceStyle.gridAutoRows,
                    gap: sourceStyle.gap
                });
            }
        }

        var sourceThumbs = $source.find('.jzsa-gallery-thumb');
        var snapshotThumbs = $snapshot.find('.jzsa-gallery-thumb');
        snapshotThumbs.each(function(i) {
            var sourceThumb = sourceThumbs.get(i);
            if (!sourceThumb) {
                return;
            }

            var rect = sourceThumb.getBoundingClientRect();
            if (!isCssGallery && rect.width > 0 && rect.height > 0) {
                this.style.width = rect.width + 'px';
                this.style.height = rect.height + 'px';
                this.style.aspectRatio = '';
            }

            this.setAttribute('loading', 'eager');
            this.setAttribute('decoding', 'sync');
        });

        return $snapshot;
    }

    /**
     * Pointer travel, in pixels, below which a mouse press still counts as a
     * click rather than a drag.
     */
    var GALLERY_DRAG_MOVE_TOLERANCE_PX = 5;

    /**
     * Enable desktop mouse drag behavior for gallery pagination/scrolling.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {Object} config     { enabled, mode, onPageSwipe, onPageDragStart }.
     */
    function setupGalleryMouseInteractions($container, config) {
        var id = $container.attr('id') || 'gallery';
        var ns = '.jzsaGalleryMouse-' + id;
        var $shell = ensureGalleryShell($container);
        var options = config || {};
        var mode = options.mode || '';
        var enabled = !!options.enabled;
        var onPageSwipe = typeof options.onPageSwipe === 'function' ? options.onPageSwipe : null;
        var onPageDragStart = typeof options.onPageDragStart === 'function' ? options.onPageDragStart : null;

        $container.off(ns);
        $(document).off(ns);
        $container.removeClass('jzsa-gallery-draggable jzsa-gallery-grabbing');
        $shell.removeClass('jzsa-gallery-draggable jzsa-gallery-grabbing');
        $container.removeData('jzsaGallerySuppressClick');

        if (!enabled) {
            return;
        }

        $container.addClass('jzsa-gallery-draggable');
        $shell.addClass('jzsa-gallery-draggable');

        var state = {
            active: false,
            moved: false,
            swipeTriggered: false,
            startX: 0,
            startY: 0,
            startScrollTop: 0,
            lastDeltaX: 0,
            lastDeltaY: 0,
            dragDirection: 0,
            dragSession: null
        };

        function suppressNextThumbClick() {
            $container.data('jzsaGallerySuppressClick', true);
            window.setTimeout(function() {
                $container.removeData('jzsaGallerySuppressClick');
            }, 180);
        }

        function stopDraggingState() {
            state.active = false;
            $container.removeClass('jzsa-gallery-grabbing');
            $shell.removeClass('jzsa-gallery-grabbing');
        }

        function finalizePaginationDragSession() {
            if (mode !== 'pagination' || !state.dragSession) {
                return false;
            }

            var threshold = Math.max(30, ($container.width() || 0) * 0.10);
            var hasDirectionalDelta =
                (state.dragDirection === 1 && state.lastDeltaX < 0) ||
                (state.dragDirection === -1 && state.lastDeltaX > 0);
            var shouldCommit = hasDirectionalDelta && Math.abs(state.lastDeltaX) >= threshold;
            var session = state.dragSession;

            state.dragSession = null;
            state.swipeTriggered = shouldCommit;

            if (typeof session.finish === 'function') {
                session.finish(shouldCommit);
            } else if (shouldCommit && onPageSwipe) {
                onPageSwipe(state.dragDirection);
            }

            suppressNextThumbClick();
            return true;
        }

        function isGalleryVideoTarget(target) {
            return $(target).closest('.jzsa-gallery-item-video .jzsa-video-wrapper').length > 0;
        }

        $container.on('dragstart' + ns, '.jzsa-gallery-thumb', function(e) {
            e.preventDefault();
        });

        $container.on('click' + ns, '.jzsa-gallery-thumb', function(e) {
            if ($container.data('jzsaGallerySuppressClick')) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        });
        $container.on('click' + ns, '.jzsa-gallery-thumb-fs-btn', function(e) {
            if ($container.data('jzsaGallerySuppressClick')) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        });

        $container.on('mousedown' + ns, function(e) {
            if (e.which !== 1) {
                return;
            }

            if (isGalleryVideoTarget(e.target)) {
                return;
            }

            if ($(e.target).closest('.swiper-button-prev, .swiper-button-next, .jzsa-gallery-thumb-fs-btn').length) {
                return;
            }

            state.active = true;
            state.moved = false;
            state.swipeTriggered = false;
            state.startX = e.pageX;
            state.startY = e.pageY;
            state.startScrollTop = $container.scrollTop();
            state.lastDeltaX = 0;
            state.lastDeltaY = 0;
            state.dragDirection = 0;
            state.dragSession = null;

            $container.addClass('jzsa-gallery-grabbing');
            $shell.addClass('jzsa-gallery-grabbing');
            e.preventDefault();
        });

        $(document).on('mousemove' + ns, function(e) {
            if (!state.active) {
                return;
            }

            var deltaX = e.pageX - state.startX;
            var deltaY = e.pageY - state.startY;
            state.lastDeltaX = deltaX;
            state.lastDeltaY = deltaY;

            if (
                Math.abs(deltaX) > GALLERY_DRAG_MOVE_TOLERANCE_PX ||
                Math.abs(deltaY) > GALLERY_DRAG_MOVE_TOLERANCE_PX
            ) {
                state.moved = true;
            }

            if (mode === 'scroll') {
                $container.scrollTop(state.startScrollTop - deltaY);
                e.preventDefault();
                return;
            }

            if (mode === 'pagination') {
                var isHorizontalGesture = Math.abs(deltaX) > Math.abs(deltaY);

                if (onPageDragStart) {
                    if (!state.dragSession && !state.swipeTriggered && isHorizontalGesture && Math.abs(deltaX) >= 6) {
                        state.dragDirection = deltaX < 0 ? 1 : -1;
                        state.dragSession = onPageDragStart(state.dragDirection);
                        if (state.dragSession) {
                            suppressNextThumbClick();
                        }
                    }

                    if (state.dragSession && typeof state.dragSession.update === 'function') {
                        state.dragSession.update(deltaX);
                        e.preventDefault();
                        return;
                    }
                }

                if (!onPageDragStart && !state.swipeTriggered) {
                    var threshold = Math.max(30, ($container.width() || 0) * 0.10);
                    if (isHorizontalGesture && Math.abs(deltaX) >= threshold) {
                        state.swipeTriggered = true;
                        suppressNextThumbClick();
                        if (onPageSwipe) {
                            onPageSwipe(deltaX < 0 ? 1 : -1);
                        }
                        e.preventDefault();
                    }
                } else if (isHorizontalGesture) {
                    e.preventDefault();
                }
            }
        });

        $(document).on('mouseup' + ns, function() {
            if (!state.active) {
                return;
            }

            if (finalizePaginationDragSession()) {
                stopDraggingState();
                return;
            }

            if (state.moved || state.swipeTriggered) {
                suppressNextThumbClick();
            }
            stopDraggingState();
        });

        $(document).on('mouseleave' + ns, function() {
            if (!state.active) {
                return;
            }

            if (finalizePaginationDragSession()) {
                stopDraggingState();
                return;
            }

            if (state.moved || state.swipeTriggered) {
                suppressNextThumbClick();
            }
            stopDraggingState();
        });
    }

    /**
     * Create an interactive drag session for gallery page transitions.
     *
     * @param {jQuery}   $container         Gallery album element.
     * @param {number}   direction          +1 next page, -1 previous page.
     * @param {Function} renderIncomingPage Renders the target page into $container.
     * @param {Function} renderOutgoingPage Renders the current page into $container.
     * @param {Function} onFinish           Callback called with committed boolean.
     * @return {?Object} Session with update(deltaX) and finish(commit).
     */
    function createGalleryPageDragTransition($container, direction, renderIncomingPage, renderOutgoingPage, onFinish) {
        var DRAG_SETTLE_MS = 220;

        if (
            !$container ||
            !$container.length ||
            typeof renderIncomingPage !== 'function' ||
            typeof renderOutgoingPage !== 'function'
        ) {
            return null;
        }

        if ($container.data('jzsaGalleryAnimating')) {
            return null;
        }

        var $shell = ensureGalleryShell($container);
        var outgoingRect = $container[0] ? $container[0].getBoundingClientRect() : null;
        var outgoingHeight = outgoingRect ? outgoingRect.height : $container.outerHeight();
        var outgoingWidth = outgoingRect ? outgoingRect.width : $container.outerWidth();
        if (!outgoingWidth || !outgoingHeight) {
            return null;
        }

        var $outgoingSnapshot = createGalleryTransitionSnapshot($container);

        $shell.addClass('jzsa-gallery-transitioning');
        $container.data('jzsaGalleryAnimating', true);
        $container.css('visibility', 'hidden');

        renderIncomingPage();
        var $incomingSnapshot = createGalleryTransitionSnapshot($container);

        var stageHeight = outgoingHeight;
        if (stageHeight > 0) {
            $shell.css({
                height: stageHeight + 'px',
                minHeight: stageHeight + 'px'
            });
        }

        $shell.find('.jzsa-gallery-slide-stage').remove();

        var $stage = $('<div class="jzsa-gallery-slide-stage"></div>');
        var $track = $('<div class="jzsa-gallery-slide-track"></div>');
        var $panelA = $('<div class="jzsa-gallery-slide-panel"></div>');
        var $panelB = $('<div class="jzsa-gallery-slide-panel"></div>');
        var slideDistance = outgoingWidth;
        if (!slideDistance || slideDistance <= 0) {
            var shellRect = $shell[0] ? $shell[0].getBoundingClientRect() : null;
            slideDistance = shellRect ? shellRect.width : ($shell.width() || 0);
        }

        if (stageHeight > 0) {
            $stage.css('height', stageHeight + 'px');
            $track.css('height', stageHeight + 'px');
        }

        $track.css({
            width: (slideDistance * 2) + 'px',
            transitionDuration: '0ms'
        });
        $panelA.css({
            width: slideDistance + 'px',
            maxWidth: slideDistance + 'px',
            flex: '0 0 ' + slideDistance + 'px'
        });
        $panelB.css({
            width: slideDistance + 'px',
            maxWidth: slideDistance + 'px',
            flex: '0 0 ' + slideDistance + 'px'
        });

        var startTransform = direction > 0 ? 0 : -slideDistance;
        var endTransform = direction > 0 ? -slideDistance : 0;
        var currentTransform = startTransform;

        if (direction > 0) {
            $panelA.append($outgoingSnapshot);
            $panelB.append($incomingSnapshot);
        } else {
            $panelA.append($incomingSnapshot);
            $panelB.append($outgoingSnapshot);
        }

        $track.append($panelA, $panelB);
        $stage.append($track);
        $shell.append($stage);
        $track.css('transform', 'translateX(' + startTransform + 'px)');

        var finished = false;
        function cleanup(committed) {
            if (finished) {
                return;
            }
            finished = true;

            if (!committed) {
                renderOutgoingPage();
            }

            $stage.remove();
            $container.css('visibility', '');
            $shell.removeClass('jzsa-gallery-transitioning');
            $shell.css({
                height: '',
                minHeight: ''
            });
            // Restore bounded shell dimensions (when explicit width/height are set).
            ensureGalleryShell($container);
            $container.data('jzsaGalleryAnimating', false);

            if (typeof onFinish === 'function') {
                onFinish(committed);
            }
        }

        return {
            update: function(deltaX) {
                if (finished) {
                    return;
                }

                var nextTransform = startTransform + deltaX;
                if (nextTransform > 0) {
                    nextTransform = 0;
                } else if (nextTransform < -slideDistance) {
                    nextTransform = -slideDistance;
                }

                currentTransform = nextTransform;
                $track.css({
                    transitionDuration: '0ms',
                    transform: 'translateX(' + currentTransform + 'px)'
                });
            },
            finish: function(committed) {
                if (finished) {
                    return;
                }

                var target = committed ? endTransform : startTransform;
                $track.css('transition-duration', DRAG_SETTLE_MS + 'ms');
                runOnNextPaint(function() {
                    if (finished) {
                        return;
                    }
                    $track.css('transform', 'translateX(' + target + 'px)');
                });

                waitForTransitionEnd($track, DRAG_SETTLE_MS + 60, function() {
                    cleanup(!!committed);
                });
            }
        };
    }

    /**
     * Animate gallery page changes with a horizontal slide similar to single mode.
     *
     * @param {jQuery}  $container     Gallery album element.
     * @param {number}  direction      +1 next page, -1 previous page.
     * @param {Function} renderNewPage Callback that renders the next page into $container.
     */
    function animateGalleryPageTransition($container, direction, renderNewPage) {
        var GALLERY_PAGE_TRANSITION_MS = 600;

        if (!$container || !$container.length || typeof renderNewPage !== 'function') {
            return;
        }

        if ($container.data('jzsaGalleryAnimating')) {
            renderNewPage();
            return;
        }

        var $shell = ensureGalleryShell($container);
        var outgoingRect = $container[0] ? $container[0].getBoundingClientRect() : null;
        var outgoingHeight = outgoingRect ? outgoingRect.height : $container.outerHeight();
        var outgoingWidth = outgoingRect ? outgoingRect.width : $container.outerWidth();

        if (!outgoingWidth || !outgoingHeight) {
            renderNewPage();
            return;
        }

        var $outgoingSnapshot = createGalleryTransitionSnapshot($container);

        $shell.addClass('jzsa-gallery-transitioning');
        $container.data('jzsaGalleryAnimating', true);
        $container.css('visibility', 'hidden');

        renderNewPage();

        var $incomingSnapshot = createGalleryTransitionSnapshot($container);

        // Keep shell height fixed during transition to avoid temporary layout shifts.
        var stageHeight = outgoingHeight;
        if (stageHeight > 0) {
            $shell.css({
                height: stageHeight + 'px',
                minHeight: stageHeight + 'px'
            });
        }

        $shell.find('.jzsa-gallery-slide-stage').remove();

        var $stage = $('<div class="jzsa-gallery-slide-stage"></div>');
        var $track = $('<div class="jzsa-gallery-slide-track"></div>');
        var $panelA = $('<div class="jzsa-gallery-slide-panel"></div>');
        var $panelB = $('<div class="jzsa-gallery-slide-panel"></div>');
        var slideDistance = outgoingWidth;

        if (stageHeight > 0) {
            $stage.css('height', stageHeight + 'px');
            $track.css('height', stageHeight + 'px');
        }
        if (!slideDistance || slideDistance <= 0) {
            var shellRect = $shell[0] ? $shell[0].getBoundingClientRect() : null;
            slideDistance = shellRect ? shellRect.width : ($shell.width() || 0);
        }
        $track.css({
            width: (slideDistance * 2) + 'px',
            transitionDuration: GALLERY_PAGE_TRANSITION_MS + 'ms'
        });
        $panelA.css({
            width: slideDistance + 'px',
            maxWidth: slideDistance + 'px',
            flex: '0 0 ' + slideDistance + 'px'
        });
        $panelB.css({
            width: slideDistance + 'px',
            maxWidth: slideDistance + 'px',
            flex: '0 0 ' + slideDistance + 'px'
        });

        if (direction > 0) {
            // Next page: current content moves left, next content comes from right.
            $panelA.append($outgoingSnapshot);
            $panelB.append($incomingSnapshot);
            $track.css('transform', 'translateX(0px)');
        } else {
            // Previous page: current content moves right, previous content comes from left.
            $panelA.append($incomingSnapshot);
            $panelB.append($outgoingSnapshot);
            $track.css('transform', 'translateX(' + (-slideDistance) + 'px)');
        }

        $track.append($panelA, $panelB);
        $stage.append($track);
        $shell.append($stage);

        runOnNextPaint(function() {
            if (direction > 0) {
                $track.css('transform', 'translateX(' + (-slideDistance) + 'px)');
            } else {
                $track.css('transform', 'translateX(0px)');
            }
        });

        waitForTransitionEnd($track, GALLERY_PAGE_TRANSITION_MS + 80, function() {
            $stage.remove();
            $container.css('visibility', '');
            $shell.removeClass('jzsa-gallery-transitioning');
            $shell.css({
                height: '',
                minHeight: ''
            });
            // Restore bounded shell dimensions (when explicit width/height are set).
            ensureGalleryShell($container);
            $container.data('jzsaGalleryAnimating', false);
        });
    }

    /**
     * Build justified rows for all photos, preserving global photo indices.
     *
     * @param {jQuery} $container Gallery album element.
     * @param {Array}  allPhotos  Full photo array.
     * @return {Object} { rows, targetHeight, gap, containerWidth }.
     */
    function getJustifiedLayoutData($container, allPhotos) {
        var targetHeight = parseInt(readGalleryAttr($container, 'row-height'), 10) || 200;
        var gap = parseInt(readGalleryAttr($container, 'gap'), 10) || 4;
        var containerWidth = getGalleryContainerWidth($container);

        var photosWithRatios = allPhotos.map(function(photo, index) {
            return {
                photo: photo,
                ratio: photoAspectRatio(photo),
                index: index
            };
        });

        return {
            rows: buildJustifiedRows(photosWithRatios, containerWidth, targetHeight, gap),
            targetHeight: targetHeight,
            gap: gap,
            containerWidth: containerWidth
        };
    }

    /**
     * Clamp the page index so it always stays within valid bounds.
     *
     * @param {Object} state Pagination state object.
     */
    function clampGalleryPage(state) {
        if (state.currentPage < 0) {
            state.currentPage = 0;
        }
        if (state.currentPage > state.totalPages - 1) {
            state.currentPage = state.totalPages - 1;
        }
        if (state.currentPage < 0) {
            state.currentPage = 0;
        }
    }

    /**
     * Initialize a gallery-mode thumbnail gallery.
     * Renders thumbnails and attaches click-to-fullscreen handler.
     *
     * @param {Element} container The .jzsa-gallery-album DOM element.
     */
    function initializeGallery(container) {
        startInfoLinkObserver();
        var $container = $(container);
        ensureGalleryId($container);
        if (isGalleryInitialized($container)) {
            return;
        }
        markGalleryInitialized($container);
        applyShuffleOrder($container);
        syncInfoBackgroundClear($container[0]);
        setupTileActivity($container);
        var $shell = ensureGalleryShell($container);
        var layout     = readGalleryAttr($container, 'layout') || 'grid';

        var allPhotosJson = $container.attr('data-all-photos');
        var allPhotos     = allPhotosJson ? JSON.parse(allPhotosJson) : [];

        // Strip intro-fade so the container is visible (dashed outline) from the start.
        // Show the spinner immediately, but delay explanatory text so fast loads
        // stay visually quiet.
        $container
            .addClass('jzsa-gallery-album')
            .removeClass('jzsa-loaded jzsa-content-intro jzsa-content-intro-visible')
            .addClass('jzsa-loader-pending jzsa-gallery-loading');
        activateLoaderState($container, 'Loading content...', 'This is taking longer than usual...');

        var requestedGalleryRows = parseInt(readGalleryAttr($container, 'rows'), 10);
        var galleryRows = (!isNaN(requestedGalleryRows) && requestedGalleryRows > 0) ? requestedGalleryRows : 0;
        var galleryScrollable = readGalleryAttr($container, 'scrollable') === 'true';
        var requestedGallerySizingModel = (readGalleryAttr($container, 'sizing') || 'ratio').toLowerCase();
        var gallerySizing = requestedGallerySizingModel === 'fill' ? 'fill' : 'ratio';
        var interactionLock = $container.attr('data-interaction-lock') === 'true';
        var galleryDownloadWarningSizeBytes = getDownloadWarningSizeBytes($container);
        var gallerySlideshowMode = $container.attr('data-slideshow') || 'disabled';
        var gallerySlideshowEnabled = gallerySlideshowMode !== 'disabled';
        var requestedGallerySlideshowDelay = parseInt($container.attr('data-slideshow-delay'), 10);
        var gallerySlideshowDelay = (!isNaN(requestedGallerySlideshowDelay) && requestedGallerySlideshowDelay > 0)
            ? requestedGallerySlideshowDelay
            : 5;

        // Normalize for CSS selectors and downstream logic.
        writeGalleryAttr($container, 'sizing', gallerySizing);

        // Update data so the fullscreen slideshow gets the same capped photo list.
        $container.attr('data-all-photos', JSON.stringify(allPhotos));

        var paginationState = {
            currentPage: 0,
            totalPages: 1
        };
        var GALLERY_AUTOPLAY_RETRY_MS = 120;
        var GALLERY_AUTOPLAY_PROGRESS_EXTRA_MS = 500;
        var gallerySlideshowTimer = null;
        var galleryProgressCycleToken = 0;
        var gallerySlideshowPausedByHover = false;
        var gallerySlideshowPausedByUser = gallerySlideshowMode === 'manual';
        var slideshowId = null;
        var $slideshow = null;
        var galleryLoaderShownAt = Date.now();
        var galleryHasMarkedLoaded = false;
        var galleryLoaderCommitTimer = null;
        var galleryLoaderFallbackTimer = window.setTimeout(function() {
            markGalleryLoaded();
        }, 3500);

        function clearGalleryLoaderTimers() {
            if (galleryLoaderFallbackTimer) {
                window.clearTimeout(galleryLoaderFallbackTimer);
                galleryLoaderFallbackTimer = null;
            }
            if (galleryLoaderCommitTimer) {
                window.clearTimeout(galleryLoaderCommitTimer);
                galleryLoaderCommitTimer = null;
            }
        }

        function commitGalleryLoaded() {
            clearGalleryLoaderTimers();
            resetLoaderState($container);
            $container.find('.jzsa-gallery-thumb').off('.jzsaGalleryLoader');
            $container
                .removeClass('jzsa-loader-pending jzsa-gallery-loading')
                .addClass('jzsa-loaded');
        }

        function markGalleryLoaded() {
            if (galleryHasMarkedLoaded) {
                return;
            }

            galleryHasMarkedLoaded = true;
            var minVisibleRemaining = 0;
            if (galleryLoaderShownAt > 0) {
                minVisibleRemaining = LOADER_MIN_VISIBLE_MS - (Date.now() - galleryLoaderShownAt);
            }

            if (minVisibleRemaining > 0) {
                galleryLoaderCommitTimer = window.setTimeout(commitGalleryLoaded, minVisibleRemaining);
            } else {
                commitGalleryLoaded();
            }
        }

        function watchGalleryInitialThumbLoad() {
            if (galleryHasMarkedLoaded) {
                return;
            }

            var $firstThumb = $container.find('.jzsa-gallery-thumb').first();
            if (!$firstThumb.length) {
                window.setTimeout(markGalleryLoaded, 700);
                return;
            }

            var thumbEl = $firstThumb[0];
            $container.find('.jzsa-gallery-thumb').off('.jzsaGalleryLoader');
            if (thumbEl.complete && thumbEl.naturalWidth > 0) {
                // Image already in browser cache: wait for next paint so the
                // photo is actually on screen before the loader disappears.
                runOnNextPaint(markGalleryLoaded);
                return;
            }

            $firstThumb.one('load.jzsaGalleryLoader', function() {
                // Give the browser two frames to decode and commit the image
                // to the display before hiding the loader, avoiding a blank flash.
                runOnNextPaint(markGalleryLoaded);
            });
            $firstThumb.one('error.jzsaGalleryLoader', function() {
                window.setTimeout(markGalleryLoaded, 500);
            });
        }

        function clearGalleryAutoplayTimer() {
            if (gallerySlideshowTimer) {
                window.clearTimeout(gallerySlideshowTimer);
                gallerySlideshowTimer = null;
            }
        }

        function shouldShowGallerySlideshowProgress() {
            var useScroller = galleryScrollable && galleryRows > 0;
            return gallerySlideshowEnabled && !gallerySlideshowPausedByUser && !useScroller && paginationState.totalPages > 1;
        }

        function canRunGalleryAutoplay() {
            if (!shouldShowGallerySlideshowProgress() || gallerySlideshowPausedByHover) {
                return false;
            }

            if ($slideshow && $slideshow.length && isFullscreen($slideshow[0])) {
                return false;
            }

            return true;
        }

        function setGalleryAutoplayProgressVisible(visible) {
            var controlsId = $container.attr('id') + '-gallery-controls';
            var $controls = $('#' + controlsId);
            var $progressContainer = $controls.find('.swiper-slideshow-progress');
            var $progressBar = $controls.find('.swiper-slideshow-progress-bar');

            if (!$progressContainer.length || !$progressBar.length) {
                return;
            }
            galleryProgressCycleToken++;

            $progressBar.css({
                transform: 'scaleX(1)',
                transition: 'none'
            });
            $progressContainer.css('display', visible ? 'block' : 'none');
        }

        function startGalleryAutoplayProgressCycle() {
            var controlsId = $container.attr('id') + '-gallery-controls';
            var $controls = $('#' + controlsId);
            var $progressContainer = $controls.find('.swiper-slideshow-progress');
            var $progressBar = $controls.find('.swiper-slideshow-progress-bar');
            var delayMs = gallerySlideshowDelay * MILLISECONDS_PER_SECOND;

            if (!$progressContainer.length || !$progressBar.length || delayMs <= 0) {
                return;
            }

            var progressDuration = delayMs + GALLERY_AUTOPLAY_PROGRESS_EXTRA_MS;
            if (progressDuration < 0) {
                progressDuration = delayMs;
            }
            var cycleToken = ++galleryProgressCycleToken;

            $progressContainer.css('display', 'block');
            $progressBar.css({
                transform: 'scaleX(1)',
                transition: 'none'
            });

            runOnNextPaint(function() {
                if (cycleToken !== galleryProgressCycleToken || !$progressBar.length) {
                    return;
                }
                $progressBar.css({
                    transform: 'scaleX(0)',
                    transition: 'transform ' + progressDuration + 'ms linear'
                });
            });
        }

        function scheduleGalleryAutoplay() {
            clearGalleryAutoplayTimer();

            if (!shouldShowGallerySlideshowProgress()) {
                setGalleryAutoplayProgressVisible(false);
                return;
            }

            if (!canRunGalleryAutoplay()) {
                setGalleryAutoplayProgressVisible(true);
                return;
            }

            if ($container.data('jzsaGalleryAnimating')) {
                setGalleryAutoplayProgressVisible(true);
                gallerySlideshowTimer = window.setTimeout(function() {
                    scheduleGalleryAutoplay();
                }, GALLERY_AUTOPLAY_RETRY_MS);
                return;
            }

            startGalleryAutoplayProgressCycle();
            gallerySlideshowTimer = window.setTimeout(function() {
                runOnNextPaint(function() {
                    if (!canRunGalleryAutoplay() || $container.data('jzsaGalleryAnimating')) {
                        scheduleGalleryAutoplay();
                        return;
                    }

                    var nextPage = paginationState.currentPage + 1;
                    if (nextPage >= paginationState.totalPages) {
                        nextPage = 0;
                    }

                    paginationState.currentPage = nextPage;
                    renderCurrentGalleryPage({
                        animate: true,
                        direction: 1
                    });
                });
            }, gallerySlideshowDelay * MILLISECONDS_PER_SECOND);
        }

        function syncGalleryAutoplayState() {
            clearGalleryAutoplayTimer();
            scheduleGalleryAutoplay();
        }

        var gallerySlideshowNamespace = '.jzsaGallerySlideshow-' + ($container.attr('id') || 'gallery');
        $shell.off('mouseenter' + gallerySlideshowNamespace + ' mouseleave' + gallerySlideshowNamespace);
        if (!interactionLock) {
            $shell.on('mouseenter' + gallerySlideshowNamespace, function() {
                gallerySlideshowPausedByHover = true;
                clearGalleryAutoplayTimer();
                scheduleGalleryAutoplay();
            });
            $shell.on('mouseleave' + gallerySlideshowNamespace, function() {
                gallerySlideshowPausedByHover = false;
                scheduleGalleryAutoplay();
            });
        }

        function renderCurrentGalleryPage(options) {
            // Pause any playing videos before re-rendering the page
            $container.find('.jzsa-video-player').each(function() {
                if (!this.paused) { this.pause(); }
            });

            var renderOptions = options || {};
            var useScroller = galleryScrollable && galleryRows > 0;
            var gap = parseInt(readGalleryAttr($container, 'gap'), 10) || 4;

            if (layout === 'justified') {
                var justified = getJustifiedLayoutData($container, allPhotos);
                $container[0].style.setProperty('--jzsa-gallery-gap', justified.gap + 'px');

                if (useScroller) {
                    renderJustifiedRows(
                        $container,
                        justified.rows,
                        justified.containerWidth,
                        justified.targetHeight,
                        justified.gap
                    );

                    var totalJustifiedRows = justified.rows.length;
                    var isJustifiedScrollable = totalJustifiedRows > galleryRows;
                    if (isJustifiedScrollable) {
                        var visibleHeight = (galleryRows * justified.targetHeight) + ((galleryRows - 1) * gap);
                        setGalleryScrollableState($container, true, visibleHeight);
                    } else {
                        setGalleryScrollableState($container, false);
                    }

                    paginationState.currentPage = 0;
                    paginationState.totalPages = 1;
					setupGalleryPaginationControls($container, paginationState, function() {}, {
						showCounter: true,
						showSinglePageInfo: true
					});
                    setGalleryPaginationHeightState($container, false);
                    setupGalleryMouseInteractions($container, {
                        enabled: !interactionLock && isJustifiedScrollable,
                        mode: 'scroll'
                    });
                } else {
                    setGalleryScrollableState($container, false);

                    var rowsPerPage = galleryRows > 0 ? galleryRows : (justified.rows.length || 1);
                    paginationState.totalPages = justified.rows.length > 0 ? Math.ceil(justified.rows.length / rowsPerPage) : 1;
                    clampGalleryPage(paginationState);

                    var rowStart = paginationState.currentPage * rowsPerPage;
                    var rowsForPage = (galleryRows > 0)
                        ? justified.rows.slice(rowStart, rowStart + rowsPerPage)
                        : justified.rows;

                    var renderJustifiedPage = function() {
                        renderJustifiedRows(
                            $container,
                            rowsForPage,
                            justified.containerWidth,
                            justified.targetHeight,
                            justified.gap
                        );
                    };

                    if (renderOptions.animate) {
                        animateGalleryPageTransition($container, renderOptions.direction || 1, renderJustifiedPage);
                    } else {
                        renderJustifiedPage();
                    }

                    var fixedJustifiedRows = galleryRows > 0 ? galleryRows : rowsPerPage;
                    var fixedJustifiedHeight =
                        (fixedJustifiedRows * justified.targetHeight) +
                        ((fixedJustifiedRows - 1) * gap);
                    setGalleryPaginationHeightState(
                        $container,
                        paginationState.totalPages > 1 && fixedJustifiedRows > 0,
                        fixedJustifiedHeight
                    );

                    var onJustifiedPageChange = function(nextPage, direction) {
                        paginationState.currentPage = nextPage;
                        renderCurrentGalleryPage({
                            animate: true,
                            direction: direction
                        });
                    };

                    setupGalleryPaginationControls($container, paginationState, onJustifiedPageChange, {
                        showCounter: true,
                        showAutoplayProgress: shouldShowGallerySlideshowProgress(),
                        showSlideshowControls: gallerySlideshowEnabled,
                        isAutoplayRunning: function() {
                            return gallerySlideshowEnabled && !gallerySlideshowPausedByUser;
                        },
                        onToggleAutoplay: function() {
                            gallerySlideshowPausedByUser = !gallerySlideshowPausedByUser;
                            syncGalleryAutoplayState();
                            renderCurrentGalleryPage();
                        }
                    });
                    setupGalleryMouseInteractions($container, {
                        enabled: !interactionLock && paginationState.totalPages > 1,
                        mode: 'pagination',
                        onPageSwipe: function(direction) {
                            if ($container.data('jzsaGalleryAnimating')) {
                                return;
                            }

                            var nextPage = paginationState.currentPage + direction;
                            if (nextPage < 0) {
                                nextPage = paginationState.totalPages - 1;
                            } else if (nextPage > paginationState.totalPages - 1) {
                                nextPage = 0;
                            }

                            onJustifiedPageChange(nextPage, direction);
                        },
                        onPageDragStart: function(direction) {
                            if ($container.data('jzsaGalleryAnimating')) {
                                return null;
                            }

                            var currentPage = paginationState.currentPage;
                            var nextPage = currentPage + direction;
                            if (nextPage < 0) {
                                nextPage = paginationState.totalPages - 1;
                            } else if (nextPage > paginationState.totalPages - 1) {
                                nextPage = 0;
                            }

                            var nextRowStart = nextPage * rowsPerPage;
                            var nextRowsForPage = (galleryRows > 0)
                                ? justified.rows.slice(nextRowStart, nextRowStart + rowsPerPage)
                                : justified.rows;

                            return createGalleryPageDragTransition(
                                $container,
                                direction,
                                function() {
                                    renderJustifiedRows(
                                        $container,
                                        nextRowsForPage,
                                        justified.containerWidth,
                                        justified.targetHeight,
                                        justified.gap
                                    );
                                },
                                function() {
                                    renderJustifiedRows(
                                        $container,
                                        rowsForPage,
                                        justified.containerWidth,
                                        justified.targetHeight,
                                        justified.gap
                                    );
                                },
                                function(committed) {
                                    paginationState.currentPage = committed ? nextPage : currentPage;
                                    renderCurrentGalleryPage();
                                }
                            );
                        }
                    });
                }
            } else {
                var activeColumns = getUniformColumnsForViewport($container);
                var allItems = getGalleryPageItems(allPhotos, 0, allPhotos.length || 1);
                var explicitUniformHeight = parseInt(readGalleryAttr($container, 'explicit-height'), 10);
                var fillUniformRowHeight = 0;

                if (gallerySizing === 'fill' && galleryRows > 0 && !isNaN(explicitUniformHeight) && explicitUniformHeight > 0) {
                    fillUniformRowHeight = (explicitUniformHeight - ((galleryRows - 1) * gap)) / galleryRows;
                    if (!(fillUniformRowHeight > 0)) {
                        fillUniformRowHeight = 0;
                    }
                }

                if (useScroller) {
                    buildUniformGallery($container, allItems, {
                        tileHeight: fillUniformRowHeight
                    });

                    var totalUniformRows = activeColumns > 0 ? Math.ceil(allPhotos.length / activeColumns) : 0;
                    var isUniformScrollable = totalUniformRows > galleryRows;
                    if (isUniformScrollable) {
                        var rowHeight = fillUniformRowHeight;

                        if (!(rowHeight > 0)) {
                            // With captions a row is the whole figure, not just the image.
                            var $firstThumb = $container.find('.jzsa-gallery-cell').first();
                            if (!$firstThumb.length) {
                                $firstThumb = $container.find('.jzsa-gallery-thumb').first();
                            }
                            rowHeight = $firstThumb.length ? $firstThumb.outerHeight() : 0;
                        }

                        if (!rowHeight || rowHeight <= 0) {
                            var containerWidth = getGalleryContainerWidth($container);
                            var cellWidth = (containerWidth - (gap * (activeColumns - 1))) / activeColumns;
                            rowHeight = cellWidth * 0.75; // 4:3 aspect ratio in grid layout
                        }

                        var visibleUniformHeight = (galleryRows * rowHeight) + ((galleryRows - 1) * gap);
                        setGalleryScrollableState($container, true, visibleUniformHeight);

                        // Second pass: once scrollbar appears, available width can
                        // shrink slightly, which changes thumbnail height. Re-measure
                        // and apply a corrected max-height to avoid showing a strip
                        // of the next row.
                        var adjustedRowHeight = fillUniformRowHeight;
                        if (!(adjustedRowHeight > 0)) {
                            var $adjustedThumb = $container.find('.jzsa-gallery-cell').first();
                            if (!$adjustedThumb.length) {
                                $adjustedThumb = $container.find('.jzsa-gallery-thumb').first();
                            }
                            adjustedRowHeight = $adjustedThumb.length ? $adjustedThumb.outerHeight() : 0;
                        }
                        if (adjustedRowHeight && adjustedRowHeight > 0) {
                            var adjustedVisibleHeight = (galleryRows * adjustedRowHeight) + ((galleryRows - 1) * gap) + 1;
                            setGalleryScrollableState($container, true, adjustedVisibleHeight);
                        }
                    } else {
                        setGalleryScrollableState($container, false);
                    }

                    paginationState.currentPage = 0;
                    paginationState.totalPages = 1;
					setupGalleryPaginationControls($container, paginationState, function() {}, {
						showCounter: true,
						showSinglePageInfo: true
					});
                    setGalleryPaginationHeightState($container, false);
                    setupGalleryMouseInteractions($container, {
                        enabled: !interactionLock && isUniformScrollable,
                        mode: 'scroll'
                    });
                } else {
                    setGalleryScrollableState($container, false);

                    var photosPerPage = galleryRows > 0 ? (galleryRows * activeColumns) : allPhotos.length;
                    if (photosPerPage <= 0) {
                        photosPerPage = allPhotos.length > 0 ? allPhotos.length : 1;
                    }

                    paginationState.totalPages = allPhotos.length > 0 ? Math.ceil(allPhotos.length / photosPerPage) : 1;
                    clampGalleryPage(paginationState);

                    var pageItems = getGalleryPageItems(allPhotos, paginationState.currentPage, photosPerPage);
                    var shouldRenderPlaceholders = paginationState.totalPages > 1 && galleryRows > 0;
                    var placeholderCount = shouldRenderPlaceholders
                        ? Math.max(0, photosPerPage - pageItems.length)
                        : 0;
                    var pageTileHeight = fillUniformRowHeight;
                    var renderUniformPage = function() {
                        buildUniformGallery($container, pageItems, {
                            placeholderCount: placeholderCount,
                            tileHeight: pageTileHeight
                        });
                    };

                    if (renderOptions.animate) {
                        animateGalleryPageTransition($container, renderOptions.direction || 1, renderUniformPage);
                    } else {
                        renderUniformPage();
                    }

                    var fixedUniformRows = galleryRows > 0 ? galleryRows : Math.max(1, Math.ceil(allPhotos.length / activeColumns));
                    var fixedUniformRowHeight = pageTileHeight;
                    if (!(fixedUniformRowHeight > 0)) {
                        var $fixedThumb = $container.find('.jzsa-gallery-thumb').first();
                        fixedUniformRowHeight = $fixedThumb.length ? $fixedThumb.outerHeight() : 0;
                    }
                    if (!fixedUniformRowHeight || fixedUniformRowHeight <= 0) {
                        var fixedContainerWidth = getGalleryContainerWidth($container);
                        var fixedCellWidth = (fixedContainerWidth - (gap * (activeColumns - 1))) / activeColumns;
                        fixedUniformRowHeight = fixedCellWidth * 0.75; // 4:3 aspect ratio in grid layout
                    }

                    var fixedUniformHeight =
                        (fixedUniformRows * fixedUniformRowHeight) +
                        ((fixedUniformRows - 1) * gap);
                    setGalleryPaginationHeightState(
                        $container,
                        paginationState.totalPages > 1 && fixedUniformRows > 0,
                        fixedUniformHeight
                    );

                    var onUniformPageChange = function(nextPage, direction) {
                        paginationState.currentPage = nextPage;
                        renderCurrentGalleryPage({
                            animate: true,
                            direction: direction
                        });
                    };

                    setupGalleryPaginationControls($container, paginationState, onUniformPageChange, {
                        showCounter: true,
                        showAutoplayProgress: shouldShowGallerySlideshowProgress(),
                        showSlideshowControls: gallerySlideshowEnabled,
                        isAutoplayRunning: function() {
                            return gallerySlideshowEnabled && !gallerySlideshowPausedByUser;
                        },
                        onToggleAutoplay: function() {
                            gallerySlideshowPausedByUser = !gallerySlideshowPausedByUser;
                            syncGalleryAutoplayState();
                            renderCurrentGalleryPage();
                        }
                    });
                    setupGalleryMouseInteractions($container, {
                        enabled: !interactionLock && paginationState.totalPages > 1,
                        mode: 'pagination',
                        onPageSwipe: function(direction) {
                            if ($container.data('jzsaGalleryAnimating')) {
                                return;
                            }

                            var nextPage = paginationState.currentPage + direction;
                            if (nextPage < 0) {
                                nextPage = paginationState.totalPages - 1;
                            } else if (nextPage > paginationState.totalPages - 1) {
                                nextPage = 0;
                            }

                            onUniformPageChange(nextPage, direction);
                        },
                        onPageDragStart: function(direction) {
                            if ($container.data('jzsaGalleryAnimating')) {
                                return null;
                            }

                            var currentPage = paginationState.currentPage;
                            var nextPage = currentPage + direction;
                            if (nextPage < 0) {
                                nextPage = paginationState.totalPages - 1;
                            } else if (nextPage > paginationState.totalPages - 1) {
                                nextPage = 0;
                            }

                            var nextPageItems = getGalleryPageItems(allPhotos, nextPage, photosPerPage);
                            var nextPlaceholderCount = shouldRenderPlaceholders
                                ? Math.max(0, photosPerPage - nextPageItems.length)
                                : 0;

                            return createGalleryPageDragTransition(
                                $container,
                                direction,
                                function() {
                                    buildUniformGallery($container, nextPageItems, {
                                        placeholderCount: nextPlaceholderCount,
                                        tileHeight: pageTileHeight
                                    });
                                },
                                function() {
                                    buildUniformGallery($container, pageItems, {
                                        placeholderCount: placeholderCount,
                                        tileHeight: pageTileHeight
                                    });
                                },
                                function(committed) {
                                    paginationState.currentPage = committed ? nextPage : currentPage;
                                    renderCurrentGalleryPage();
                                }
                            );
                        }
                    });
                }
            }

            watchGalleryInitialThumbLoad();
            scheduleGalleryAutoplay();
        }

        renderCurrentGalleryPage();

        // Re-render gallery page on resize:
        // - justified layout depends on container width (re-render only when width changes)
        // - grid layout only needs re-render when the column breakpoint changes
        var resizeNamespace = 'resize.jzsa-gallery-' + $container.attr('id');
        $(window).off(resizeNamespace);
        var resizeTimer;
        var resizePending = false;
        var lastResizeColumns = layout !== 'justified' ? getUniformColumnsForViewport($container) : 0;
        var lastResizeWidth = layout === 'justified' ? getGalleryContainerWidth($container) : 0;
        $(window).on(resizeNamespace, function() {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(function() {
                // For grid layout, skip re-render if column count hasn't changed.
                if (layout !== 'justified') {
                    var currentColumns = getUniformColumnsForViewport($container);
                    if (currentColumns === lastResizeColumns) {
                        return;
                    }
                    lastResizeColumns = currentColumns;
                } else {
                    // For justified layout, skip re-render if container width hasn't changed.
                    // On iOS, browser chrome collapse/expand fires resize events but only changes
                    // the viewport height, not the content width. Without this guard, justified
                    // layout would destructively re-render on every scroll-triggered chrome toggle.
                    var currentWidth = getGalleryContainerWidth($container);
                    if (currentWidth === lastResizeWidth) {
                        return;
                    }
                    lastResizeWidth = currentWidth;
                }
                runOnNextPaint(function() {
                    if ($container.hasClass('jzsa-video-playing')) {
                        resizePending = true;
                        return;
                    }
                    renderCurrentGalleryPage();
                });
            }, 150);
        });

        // When video playback ends, flush any deferred resize re-render
        $container.on('jzsa:video-stopped', function() {
            if (resizePending) {
                resizePending = false;
                renderCurrentGalleryPage();
            }
        });

        // When the fullscreen slideshow exits, it fires this event so the
        // gallery can navigate to the page containing the photo the user
        // was last viewing.  All layout/pagination state lives in this
        // closure, so the computation happens here rather than in the
        // fullscreen exit handler.
        // A video that was playing in the viewer carries on in its tile (player tiles only).
        $container.off('jzsa:continue-video').on('jzsa:continue-video', function(_e, mediaIndex, time, paused) {
            setTimeout(function() {
                var tileVideo = $container.find('video.jzsa-video-player[data-jzsa-media-index="' + mediaIndex + '"]').filter(function() {
                    return !($slideshow && $slideshow[0] && $slideshow[0].contains(this));
                })[0];
                if (!tileVideo || !tileVideo.paused) {
                    return;
                }
                if (paused) {
                    showPausedAt(tileVideo, time); // Paused in the viewer: paused in its tile too.
                    return;
                }
                ensureVideoPlayer(tileVideo);
                var $play = $(tileVideo).closest('.jzsa-video-wrapper').find('.plyr__control--overlaid').first();
                if (!$play.length) {
                    return;
                }
                if (time > 0) {
                    seekVideoWhenReady(tileVideo, time);
                }
                $play[0].click();
            }, 150);
        });

        $container.on('jzsa:focus-index', function(_e, targetIndex) {
            if (typeof targetIndex !== 'number' || targetIndex < 0 || targetIndex >= allPhotos.length) {
                return;
            }

            // Scrollable gallery: scroll the item into view inside the container.
            // Use getBoundingClientRect() rather than offsetTop so the calculation
            // is correct for both grid (direct children) and justified layout
            // (items nested inside .jzsa-justified-row elements).
            var $item = $container.find('[data-index="' + targetIndex + '"]').first();
            if (galleryScrollable && galleryRows > 0 &&
                $container[0].scrollHeight > $container[0].clientHeight) {
                if ($item.length) {
                    var containerRect = $container[0].getBoundingClientRect();
                    var itemRect = $item[0].getBoundingClientRect();
                    $container[0].scrollTop = $container[0].scrollTop
                        + itemRect.top - containerRect.top
                        - ($container[0].clientHeight - itemRect.height) / 2;
                }
                return;
            }

            // Paginated gallery: compute the target page and re-render
            if (paginationState.totalPages <= 1) {
                // No pagination and no internal scroller - all items are in the
                // normal page flow.  Scroll the page itself to the target item.
                if ($item.length) {
                    $item[0].scrollIntoView({ block: 'center', behavior: 'instant' });
                }
                return;
            }

            var targetPage;
            if (layout === 'justified') {
                var justified = getJustifiedLayoutData($container, allPhotos);
                var rowsPerPage = galleryRows > 0 ? galleryRows : (justified.rows.length || 1);
                var photosSeen = 0;
                var targetRow = 0;
                for (var r = 0; r < justified.rows.length; r++) {
                    photosSeen += justified.rows[r].length;
                    if (targetIndex < photosSeen) {
                        targetRow = r;
                        break;
                    }
                }
                targetPage = Math.floor(targetRow / rowsPerPage);
            } else {
                var activeColumns = getUniformColumnsForViewport($container);
                var photosPerPage = galleryRows > 0 ? (galleryRows * activeColumns) : allPhotos.length;
                if (photosPerPage <= 0) {
                    photosPerPage = allPhotos.length > 0 ? allPhotos.length : 1;
                }
                targetPage = Math.floor(targetIndex / photosPerPage);
            }

            if (targetPage !== paginationState.currentPage) {
                paginationState.currentPage = targetPage;
                renderCurrentGalleryPage();
            }
        });

        // Build the fullscreen slideshow and initialize it eagerly (same as
        // player/carousel modes - Swiper is always ready, not lazily created).
        slideshowId = buildGallerySlideshow($container);
        $slideshow = $('#' + slideshowId);
        initializeSwiper($slideshow[0], 'slideshow');
        var showHintsOnGalleryFullscreen = null;
        if (fullscreenToggle !== 'button-only' && fullscreenToggle !== 'disabled') {
            showHintsOnGalleryFullscreen = createHintSystem(slideshowId);
        }
        var showHintsOnGalleryLightbox = null;
        if (lightboxMode !== 'button-only' && lightboxMode !== 'disabled') {
            showHintsOnGalleryLightbox = createHintSystem(slideshowId, 'jzsa-lightbox-hints-counter', [
                'Click / tap / swipe left or right to browse photos',
                'Press Esc or tap \u00D7 to close Lightbox'
            ]);
        }

        var fullscreenSyncNamespace = '.jzsaGalleryFullscreen-' + ($container.attr('id') || 'gallery');
        $(document).off(
            'fullscreenchange' + fullscreenSyncNamespace +
            ' webkitfullscreenchange' + fullscreenSyncNamespace +
            ' mozfullscreenchange' + fullscreenSyncNamespace +
            ' MSFullscreenChange' + fullscreenSyncNamespace
        );
        $(document).on(
            'fullscreenchange' + fullscreenSyncNamespace +
            ' webkitfullscreenchange' + fullscreenSyncNamespace +
            ' mozfullscreenchange' + fullscreenSyncNamespace +
            ' MSFullscreenChange' + fullscreenSyncNamespace,
            function() {
                window.setTimeout(syncGalleryAutoplayState, 80);
            }
        );

        $slideshow.off(
            'click' + fullscreenSyncNamespace +
            ' dblclick' + fullscreenSyncNamespace +
            ' touchend' + fullscreenSyncNamespace
        );
        $slideshow.on(
            'click' + fullscreenSyncNamespace +
            ' dblclick' + fullscreenSyncNamespace +
            ' touchend' + fullscreenSyncNamespace,
            function() {
                window.setTimeout(syncGalleryAutoplayState, 80);
            }
        );

        var fullscreenToggle =
            $container.attr('data-fullscreen-toggle') || 'button-only';
        if (interactionLock) {
            fullscreenToggle = 'disabled';
        }
        var lightboxMode = interactionLock ? 'disabled' : ($container.attr('data-lightbox-toggle') || 'disabled');
        // In both-viewer mode, a button-only Lightbox must not mask an explicit
        // Fullscreen click/double-click gesture. The legacy migration maps a
        // single gesture owner to the corresponding mode-specific trigger.
        var expandToggle = (lightboxMode !== 'disabled') ? lightboxMode : fullscreenToggle;
        var expandMode = 'lightbox';
        if (lightboxMode !== 'click' && lightboxMode !== 'double-click' &&
            (fullscreenToggle === 'click' || fullscreenToggle === 'double-click')) {
            expandToggle = fullscreenToggle;
            expandMode = 'fullscreen';
        }

        function openGalleryPlayerAtIndex(index, forcedMode) {
            if (interactionLock) {
                return;
            }

            var safeIndex = typeof index === 'number' && index >= 0 ? index : 0;
            // A video already playing in its gallery tile carries on in the viewer from the
            // same moment. Read it now: opening the viewer stops every other video.
            var tileVideo = $container.find('video.jzsa-video-player[data-jzsa-media-index="' + safeIndex + '"]').filter(function() {
                return !$slideshow[0].contains(this);
            })[0];
            var continueFrom = tileVideo && !tileVideo.paused && !tileVideo.ended ? tileVideo.currentTime : null;
            // One paused part way shows paused at its moment in the viewer, and autoplay leaves it so.
            var pausedFrom = pausedPartWay(tileVideo) ? tileVideo.currentTime : null;
            var swiper = swipers[slideshowId];
            if (swiper) {
                if (swiper.params.loop && typeof swiper.slideToLoop === 'function') {
                    swiper.slideToLoop(safeIndex, 0, false);
                } else {
                    swiper.slideTo(safeIndex, 0, false);
                }
            }
            clearGalleryAutoplayTimer();
            if (forcedMode === 'lightbox') {
                toggleLightbox($slideshow[0], showHintsOnGalleryLightbox);
            } else if (forcedMode === 'fullscreen') {
                toggleFullscreen($slideshow[0], showHintsOnGalleryFullscreen);
            } else if (elementUsesLightbox($slideshow[0])) {
                toggleLightbox($slideshow[0], showHintsOnGalleryLightbox);
            } else {
                toggleFullscreen($slideshow[0], showHintsOnGalleryFullscreen);
            }

            // A thumbnail video tile has no player of its own: the video starts in the viewer.
            var openedPhoto = getContainerPhotos($container)[safeIndex];
            var opensVideo = !!openedPhoto && openedPhoto.type === 'video';
            var startsOnOpen = opensVideo && pausedFrom === null && $container.attr('data-viewer-video-autoplay') === 'true';
            if (startsOnOpen || continueFrom !== null) {
                // Still inside the click: unlock the video for the start below.
                unlockVideoForLaterStart($slideshow.find('.swiper-slide-active video')[0]);
            }
            if (startsOnOpen || continueFrom !== null || pausedFrom !== null) {
                // Opening resets the slides (each slide change pauses every video),
                // so the real start or the paused moment comes a moment later.
                setTimeout(function() {
                    // Only for the opened video, still in the open viewer: the visitor may have moved on or closed it.
                    var viewerVideo = $slideshow.find('.swiper-slide-active video.jzsa-video-player')[0];
                    if (!viewerVideo || viewerVideo.getAttribute('data-jzsa-media-index') !== String(safeIndex) || !isFullscreen($slideshow[0])) {
                        return;
                    }
                    if (pausedFrom !== null) {
                        showPausedAt(viewerVideo, pausedFrom);
                    } else {
                        startActiveSlideVideo($slideshow, 0, continueFrom);
                    }
                }, 200);
            }
        }

        function getGalleryPhotoIndexFromElement(targetEl) {
            var $target = $(targetEl);
            var direct = parseInt($target.attr('data-index'), 10);
            if (!isNaN(direct) && direct >= 0) {
                return direct;
            }

            var closest = parseInt($target.closest('[data-index]').attr('data-index'), 10);
            if (!isNaN(closest) && closest >= 0) {
                return closest;
            }

            return 0;
        }

        function openGalleryPlayerFromThumb(targetEl, gestureMode) {
            var index = getGalleryPhotoIndexFromElement(targetEl);
            var $btn = $(targetEl).closest('.jzsa-gallery-thumb-fs-btn');
            var forcedMode;
            if ($btn.hasClass('swiper-button-lightbox')) {
                forcedMode = 'lightbox';
            } else if ($btn.hasClass('swiper-button-fullscreen')) {
                forcedMode = 'fullscreen';
            }
            openGalleryPlayerAtIndex(index, gestureMode || forcedMode);
        }

        function isGalleryVideoInteractionTarget(targetEl) {
            return $(targetEl).closest('.jzsa-gallery-item-video .jzsa-video-wrapper').length > 0;
        }

        if (!interactionLock && expandToggle === 'click') {
            $container.on('click', '.jzsa-gallery-thumb', function(e) {
                if ($container.data('jzsaGallerySuppressClick')) {
                    return;
                }
                if (isGalleryVideoInteractionTarget(e.target)) {
                    return;
                }
                e.preventDefault();
                openGalleryPlayerFromThumb(this, expandMode);
            });

            // Video items: click anywhere except plyr controls opens fullscreen.
            $container.on('click', '.jzsa-gallery-item-video', function(e) {
                if ($container.data('jzsaGallerySuppressClick')) {
                    return;
                }
                if (shouldIgnoreClick(e.target)) {
                    return;
                }
                e.preventDefault();
                openGalleryPlayerFromThumb(this, expandMode);
            });
        } else if (!interactionLock && expandToggle === 'double-click') {
            $container.on('dblclick', '.jzsa-gallery-thumb', function(e) {
                if (isGalleryVideoInteractionTarget(e.target)) {
                    return;
                }
                e.preventDefault();
                openGalleryPlayerFromThumb(this, expandMode);
            });

            // Mobile/touch fallback for double-click mode.
            $container.on('touchend', '.jzsa-gallery-thumb', function(e) {
                if ($container.data('jzsaGallerySuppressClick')) {
                    return;
                }
                if (isGalleryVideoInteractionTarget(e.target)) {
                    return;
                }
                handleDoubleTap(e, function() {
                    openGalleryPlayerFromThumb(e.currentTarget || e.target, expandMode);
                });
            });

            // Video items: double-click anywhere except plyr controls opens fullscreen.
            $container.on('dblclick', '.jzsa-gallery-item-video', function(e) {
                if (shouldIgnoreClick(e.target)) {
                    return;
                }
                e.preventDefault();
                openGalleryPlayerFromThumb(this, expandMode);
            });

            // Video items: mobile/touch double-tap fallback.
            $container.on('touchend', '.jzsa-gallery-item-video', function(e) {
                if ($container.data('jzsaGallerySuppressClick')) {
                    return;
                }
                if (shouldIgnoreClick(e.target)) {
                    return;
                }
                handleDoubleTap(e, function() {
                    openGalleryPlayerFromThumb(e.currentTarget || e.target, expandMode);
                });
            });
        }

        // Attach corner-button click/keyboard handlers (unless the viewer is disabled).
        if (!interactionLock && expandToggle !== 'disabled') {
            $container.on('click', '.jzsa-gallery-thumb-fs-btn', function(e) {
                e.preventDefault();
                e.stopPropagation();
                openGalleryPlayerFromThumb(this);
            });
            $container.on('keydown', '.jzsa-gallery-thumb-fs-btn', function(e) {
                if (e.key !== 'Enter' && e.key !== ' ' && e.keyCode !== 13 && e.keyCode !== 32) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                openGalleryPlayerFromThumb(this);
            });
        }

        // Attach download button click handler on gallery thumbnails.
        if (!interactionLock) {
            $container.on('click', '.jzsa-gallery-thumb-download-btn', function(e) {
                e.preventDefault();
                e.stopPropagation();

                var index = getGalleryPhotoIndexFromElement(this);
                var photo = allPhotos[index];
                if (!photo) {
                    return;
                }

                var mediaType = photo.type === 'video' ? 'video' : 'photo';
                var mediaUrl = mediaType === 'video'
                    ? (photo.video || photo.full || photo.preview)
                    : (photo.full || photo.preview);
                if (!mediaUrl) {
                    return;
                }

                // Original filename when the source provides it (iCloud, hydrated Google metadata).
                var filename = photo.filename || ((mediaType === 'video' ? 'video-' : 'photo-') + (index + 1) + (mediaType === 'video' ? '.mp4' : '.jpg'));
                var $btn = $(this);

                function restoreThumbButtonState() {
                    $btn.css('opacity', '');
                }

                function requestGalleryProxyDownload(allowLargeDownload) {
                    $btn.css('opacity', '0.5');
                    showDownloadStatus(allowLargeDownload ? 'Preparing large download...' : 'Preparing download...', false);

                    var requestData = {
                        action: 'jzsa_download_image',
                        nonce: jzsaAjax.downloadNonce,
                        media_url: stableMediaUrl(mediaUrl),
                        image_url: stableMediaUrl(mediaUrl),
                        filename: filename
                    };
                    if (galleryDownloadWarningSizeBytes !== null) {
                        requestData.warning_size_bytes = galleryDownloadWarningSizeBytes;
                    }
                    if (allowLargeDownload) {
                        requestData.allow_large_download = 'true';
                    }

                    $.ajax({
                        url: jzsaAjax.ajaxUrl,
                        type: 'POST',
                        data: requestData,
                        xhrFields: { responseType: 'blob' },
                        success: function(blob) {
                            detectDownloadErrorFromBlob(blob, function(blobErrorData) {
                                if (blobErrorData) {
                                    if (blobErrorData.requiresLargeDownloadConfirmation && !allowLargeDownload) {
                                        restoreThumbButtonState();
                                        if (confirmLargeDownload(blobErrorData)) {
                                            requestGalleryProxyDownload(true);
                                        } else {
                                            showDownloadStatus('Download canceled.', false);
                                        }
                                        return;
                                    }

                                    showDownloadErrorMessage(blobErrorData.message);
                                    restoreThumbButtonState();
                                    return;
                                }
                                downloadBlobToFile(blob, filename);
                                showDownloadStatus('Download started.', false);
                                restoreThumbButtonState();
                            });
                        },
                        error: function(xhr) {
                            function handleGalleryDownloadErrorData(errorData) {
                                if (errorData.requiresLargeDownloadConfirmation && !allowLargeDownload) {
                                    restoreThumbButtonState();
                                    if (confirmLargeDownload(errorData)) {
                                        requestGalleryProxyDownload(true);
                                    } else {
                                        showDownloadStatus('Download canceled.', false);
                                    }
                                    return;
                                }

                                showDownloadErrorMessage(errorData.message);
                                restoreThumbButtonState();
                            }

                            function openGalleryDirectDownloadFallback() {
                                var link = document.createElement('a');
                                link.href = mediaUrl;
                                link.download = filename;
                                link.target = '_blank';
                                link.rel = 'noopener noreferrer';
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                                showDownloadStatus('Opening direct download...', false);
                                restoreThumbButtonState();
                            }

                            var ajaxErrorData = getAjaxErrorData(xhr);
                            if (ajaxErrorData) {
                                handleGalleryDownloadErrorData(ajaxErrorData);
                                return;
                            }

                            if (xhr && xhr.response && typeof xhr.response.text === 'function') {
                                detectDownloadErrorFromBlob(xhr.response, function(blobErrorData) {
                                    if (blobErrorData) {
                                        handleGalleryDownloadErrorData(blobErrorData);
                                        return;
                                    }

                                    openGalleryDirectDownloadFallback();
                                });
                                return;
                            }

                            openGalleryDirectDownloadFallback();
                        }
                    });
                }

                requestGalleryProxyDownload(false);
            });
        }

        // GALLERY TOUCH REVEAL: show per-item buttons on touch devices.
        // "on-interaction": interacting with one item activates it persistently
        // until another item becomes active or it leaves the viewport;
        // fullscreen return restores it.
        // Passive listeners so iOS/Android never have to wait for JS before
        // committing a scroll frame.
        (function() {
            var galleryEl = $container[0];
            var buttonsMode = $container.attr('data-gallery-buttons-on-mobile') || 'on-interaction';
            var isTouchDevice = hasTouchInput();

            // gallery-buttons-on-mobile="always": mark container so CSS keeps buttons permanently visible.
            if (buttonsMode === 'always') {
                if (isTouchDevice) {
                    $container.addClass('jzsa-touch-device');
                }
                return; // No tap/flash handling needed.
            }

            if (!isTouchDevice) {
                return;
            }

            function closestItem(target) {
                return target && target.closest ? target.closest('.jzsa-gallery-item') : null;
            }

            // Hide buttons when item scrolls out of view (IntersectionObserver) or when another item is revealed.
            var touchObserver = typeof IntersectionObserver !== 'undefined'
                ? new IntersectionObserver(function(entries) {
                    entries.forEach(function(entry) {
                        if (!entry.isIntersecting) {
                            touchObserver.unobserve(entry.target);
                            $(entry.target).removeClass('jzsa-item-touched');
                        }
                    });
                }, { threshold: 0.1 })
                : null;

            function revealItem($item) {
                $container.find('.jzsa-item-touched').not($item).each(function() {
                    if (touchObserver) { touchObserver.unobserve(this); }
                    $(this).removeClass('jzsa-item-touched');
                });
                $item.addClass('jzsa-item-touched');
                if (touchObserver) { touchObserver.observe($item[0]); }
            }

            var touchStartItem = null;
            var touchStartX = null;
            var touchStartY = null;
            var TOUCH_REVEAL_MOVE_TOLERANCE_PX = 8;

            function getItemAtClientPoint(clientX, clientY) {
                if (clientX == null || clientY == null || !document.elementFromPoint) {
                    return null;
                }
                var el = document.elementFromPoint(clientX, clientY);
                return closestItem(el);
            }

            function resetTouchTracking() {
                touchStartItem = null;
                touchStartX = null;
                touchStartY = null;
            }

            $container.off('jzsa:focus-index.jzsaGalleryButtonsMobile');
            $container.on('jzsa:focus-index.jzsaGalleryButtonsMobile', function(_e, targetIndex) {
                var $item = $container.find('[data-index="' + targetIndex + '"]').first();
                if ($item.length) {
                    revealItem($item);
                }
            });

            galleryEl.addEventListener('touchstart', function(e) {
                var t = e.touches[0];
                var item = closestItem(e.target) || getItemAtClientPoint(t.clientX, t.clientY);
                if (!item) {
                    resetTouchTracking();
                    return;
                }

                var $item = $(item);
                touchStartItem = $item;
                touchStartX = t.clientX;
                touchStartY = t.clientY;

                var $currentActive = $container.find('.jzsa-item-touched').first();
                if ($currentActive.length && $currentActive[0] !== item) {
                    revealItem($item);
                }
            }, { passive: true });

            galleryEl.addEventListener('touchmove', function(e) {
                var t = e.touches[0];
                if (touchStartX == null || touchStartY == null) {
                    return;
                }

                if (
                    Math.abs(t.clientX - touchStartX) <= TOUCH_REVEAL_MOVE_TOLERANCE_PX &&
                    Math.abs(t.clientY - touchStartY) <= TOUCH_REVEAL_MOVE_TOLERANCE_PX
                ) {
                    return;
                }

                if (touchStartItem && touchStartItem.length) {
                    revealItem(touchStartItem);
                }
            }, { passive: true });

            galleryEl.addEventListener('touchend', function() {
                resetTouchTracking();
            }, { passive: true });

            galleryEl.addEventListener('touchcancel', function() {
                resetTouchTracking();
            }, { passive: true });
        }());

        $container.off('jzsa:exif-update.jzsaGalleryInfoRefresh');
        $container.on('jzsa:exif-update.jzsaGalleryInfoRefresh', function() {
            var latestPhotosJson = $container.attr('data-all-photos');
            if (latestPhotosJson) {
                try {
                    allPhotos = JSON.parse(latestPhotosJson);
                } catch (e) { /* ignore */ }
            }
            updateGalleryThumbnailInfoBoxes($container);
        });

        // Wave 2: schedule background metadata prefetch if any zone uses
        // filename/name or EXIF placeholders.
        var galleryZoneFormats = readInfoZoneFormats($container);
        scheduleExifPrefetch($container, galleryZoneFormats);

        jzsaDebug(
            '✅ Gallery initialized:',
            $container.attr('id'),
            '| layout:',
            layout,
            '| photos:',
            allPhotos.length,
            '| rows:',
            galleryRows > 0 ? galleryRows : 'all',
            '| scroll:',
            galleryScrollable ? 'true' : 'false',
            '| pages:',
            paginationState.totalPages
        );
    }

    // ============================================================================
    // GALLERY INITIALIZATION
    // ============================================================================

    function initializeGalleryElement(element, fallbackIndex) {
        var $gallery = $(element);
        if (!$gallery.length || isGalleryInitialized($gallery) || $gallery.data('jzsaDirectMediaPending')) {
            return;
        }

        ensureGalleryId($gallery, fallbackIndex);

        if (getDirectMediaRequest($gallery) && ($gallery.attr('data-mode') || 'gallery') === 'gallery') {
            // A gallery shows its grey tiles right away, like a Google Photos album, and
            // fills them in once the direct URLs are known. It waits for that one request
            // however long it takes (it has its own timeout) rather than DIRECT_MEDIA_WAIT_MS:
            // giving up early would send every tile through its stable URL, one WordPress
            // start each, and on a slow host they queue for 10-25 s. That is what a visitor
            // saw when the album's URL map had expired and the request took 5-9 s.
            $gallery.data('jzsaDirectMediaDeferred', true);
            loadDirectMediaUrls(getDirectMediaRequest($gallery)).always(function() {
                releaseDeferredGalleryMedia($gallery);
            });
            initializeGalleryMode(element);
            return;
        }

        if (getDirectMediaRequest($gallery)) {
            $gallery.data('jzsaDirectMediaPending', true);
            // Same loader the album shows while it initializes, so the wait looks the same.
            activateLoaderState($gallery, 'Loading content...', 'This is taking longer than usual...');
            whenDirectMediaReady($gallery, function() {
                $gallery.removeData('jzsaDirectMediaPending');
                if (!isGalleryInitialized($gallery) && $gallery.closest('html').length) {
                    initializeGalleryMode(element);
                }
            });
            return;
        }

        initializeGalleryMode(element);
    }

    function initializeGalleryMode(element) {
        var $gallery = $(element);

        var mode = $gallery.attr('data-mode') || 'gallery';
        if (mode === 'gallery') {
            initializeGallery(element);
        } else {
            initializeSwiper(element, mode);
        }
    }

    function initializeAllGalleries() {
        startInfoLinkObserver();
        var $galleries = $('.jzsa-album')
            .not('.jzsa-gallery-slideshow, .jzsa-gallery-controls')
            .filter(function() {
                return !isGalleryInitialized($(this));
            });

        if (!$galleries.length) {
            return;
        }

        $galleries.each(function(index) {
            ensureGalleryId($(this), index + 1);
            upgradeContainerVideos($(this));
            // Ask for direct media URLs right away, while the page is still settling.
            var directMediaRequest = getDirectMediaRequest($(this));
            if (directMediaRequest) {
                loadDirectMediaUrls(directMediaRequest);
            }
        });

        if (typeof IntersectionObserver === 'undefined') {
            $galleries.each(function(index) {
                initializeGalleryElement(this, index + 1);
            });
            return;
        }

        if (!galleryInitObserver) {
            galleryInitObserver = new IntersectionObserver(function(entries) {
                entries.forEach(function(entry) {
                    if (!entry.isIntersecting) {
                        return;
                    }

                    galleryInitObserver.unobserve(entry.target);
                    initializeGalleryElement(entry.target);
                });
            }, {
                rootMargin: '300px 0px',
                threshold: 0.01
            });
        }

        $galleries.each(function() {
            galleryInitObserver.observe(this);
        });
    }

    // Initialize when DOM is ready
    $(document).ready(function() {
        // Wait for Swiper library to load
        if (typeof Swiper !== 'undefined') {
            // console.log('✅ Swiper library found, initializing galleries...');
            initializeAllGalleries();
        } else {
            // console.error('❌ Swiper library not loaded!');
        }
    });

    // Export for global access
    window.SharedGooglePhotos = {
        swipers: swipers,
        initialize: initializeSwiper,
        initializeGallery: initializeGallery,
        reinitialize: initializeAllGalleries
    };

})(jQuery);
