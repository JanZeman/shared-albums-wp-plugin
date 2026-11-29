import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const ALBUM = 'https://photos.icloud.com/shared/album/ABC';
const REQUEST = { album: ALBUM, renditions: ['JPEGThumb', 'Original'] };
const KEY = ALBUM + '|JPEGThumb,Original';
const ANSWER = { success: true, data: { ttl: 600, urls: { P1: { JPEGThumb: 'https://cvws.icloud-content.com/B/t.jpg' } } } };

// The album's inline script starts the jzsa_media_urls request while the page
// loads; the album script must use that answer instead of asking again.
function setup(prefetch) {
    const ajaxCalls = [];
    const byAlbum = {};
    const win = { jzsaMediaPrefetch: prefetch, setTimeout: () => 1, clearTimeout: () => {} };
    const $ = {
        Deferred() {
            let done = false;
            const callbacks = [];
            return {
                resolve() { done = true; callbacks.splice(0).forEach((cb) => cb()); },
                promise() { return { always(cb) { done ? cb() : callbacks.push(cb); return this; }, isDone: () => done }; },
            };
        },
        ajax(options) {
            ajaxCalls.push(options.data);
            return { done() { return this; }, always() { return this; } };
        },
        extend: Object.assign,
    };
    const { loadDirectMediaUrls } = loadHelpers(['storeDirectMediaUrls', 'loadDirectMediaUrls'], {
        $,
        window: win,
        jzsaAjax: { ajaxUrl: '/wp-admin/admin-ajax.php' },
        _directMediaRequests: {},
        _directMediaByAlbum: byAlbum,
        DIRECT_MEDIA_MIN_TTL_S: 60,
        DIRECT_MEDIA_REQUEST_TIMEOUT_MS: 15000,
    });
    return { loadDirectMediaUrls, ajaxCalls, byAlbum, win };
}

describe('early direct media request', () => {
    test('uses the answer of the request the page started', async () => {
        const startedAt = Date.now() - 2000;
        const { loadDirectMediaUrls, ajaxCalls, byAlbum } = setup({ [KEY]: { at: startedAt, p: Promise.resolve(ANSWER) } });

        const promise = loadDirectMediaUrls(REQUEST);
        await new Promise((r) => setTimeout(r, 0));

        expect(ajaxCalls).toEqual([]);
        expect(promise.isDone()).toBe(true);
        expect(byAlbum[ALBUM].urls).toEqual(ANSWER.data.urls);
        expect(byAlbum[ALBUM].validUntil).toBe(startedAt + 600000);
    });

    test('resolves without URLs when the early request failed', async () => {
        const { loadDirectMediaUrls, ajaxCalls, byAlbum } = setup({ [KEY]: { at: Date.now(), p: Promise.reject(new Error('offline')) } });

        const promise = loadDirectMediaUrls(REQUEST);
        await new Promise((r) => setTimeout(r, 0));

        expect(ajaxCalls).toEqual([]);
        expect(promise.isDone()).toBe(true);
        expect(byAlbum[ALBUM]).toBeUndefined();
    });

    test('asks itself when the page started nothing, and keeps a late inline script from asking again', () => {
        const { loadDirectMediaUrls, ajaxCalls, win } = setup(undefined);

        loadDirectMediaUrls(REQUEST);

        expect(ajaxCalls).toEqual([{ action: 'jzsa_media_urls', album: ALBUM, r: 'JPEGThumb,Original' }]);
        expect(win.jzsaMediaPrefetch[KEY]).toBeTruthy();
    });

    test('asks itself when the page asked for other renditions', () => {
        const { loadDirectMediaUrls, ajaxCalls } = setup({ [ALBUM + '|JPEGMed']: { at: Date.now(), p: Promise.resolve(ANSWER) } });

        loadDirectMediaUrls(REQUEST);

        expect(ajaxCalls).toHaveLength(1);
    });
});
