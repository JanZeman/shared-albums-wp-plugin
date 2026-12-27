import { describe, expect, test, vi } from 'vitest';
import $ from 'jquery';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

describe('gallery viewer album access', () => {
    test.each([
        ['Google Photos', 'https://photos.google.com/share/example?key=abc', 'lightbox'],
        ['Google Photos', 'https://photos.google.com/share/example?key=abc', 'fullscreen'],
        ['iCloud', 'https://photos.icloud.com/sharedalbum/example', 'lightbox'],
        ['iCloud', 'https://photos.icloud.com/sharedalbum/example', 'fullscreen'],
    ])('%s %s viewer forwards its token for recovery', (_provider, url, mode) => {
        document.body.innerHTML = '<div class="jzsa-gallery-shell"><div id="gallery"></div></div>';
        const gallery = $('#gallery').attr({
            'data-album-url': url,
            'data-album-access-token': 'album-specific-token',
            'data-lightbox-toggle': mode === 'lightbox' ? 'enabled' : 'disabled',
            'data-fullscreen-toggle': mode === 'fullscreen' ? 'enabled' : 'disabled',
        });
        const requests = [];
        const ajax = vi.spyOn($, 'ajax').mockImplementation((options) => {
            requests.push(options.data);
            return { then() { return this; }, fail() { return this; }, always() { return this; } };
        });
        const helpers = loadHelpers(['buildGallerySlideshow', 'refreshAlbumUrls'], {
            $, jzsaI18n: () => '', jzsaEscapeAttr: (value) => value,
            readBooleanDataAttr: (_element, _name, fallback) => fallback,
            infoFormatsUseDownload: () => false,
            _refreshPromises: {}, _refreshCount: 0, _newestRefresh: {}, jzsaAjax: { ajaxUrl: '/ajax', refreshNonce: 'expired' },
            shortMediaUrl: (value) => value, traceVideoHeal: () => {},
        });
        const viewer = $('#' + helpers.buildGallerySlideshow(gallery));
        expect(viewer.attr('data-album-access-token')).toBe('album-specific-token');
        helpers.refreshAlbumUrls(viewer, { reason: 'expired-media' });
        expect(requests[0]).toMatchObject({ album_url: url, album_access_token: 'album-specific-token' });
        ajax.mockRestore();
    });
});
