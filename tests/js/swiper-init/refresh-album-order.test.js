import { describe, expect, test } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

/** Just enough of a jQuery promise: callbacks run as soon as it settles. */
function promise() {
    let settled = null;
    const waiting = [];
    const run = (fn) => (settled ? fn(settled.value) : waiting.push(() => fn(settled.value)));
    return {
        resolve(value) {
            settled = { value };
            waiting.splice(0).forEach((fn) => fn());
        },
        then(fn) {
            const next = promise();
            run((value) => next.resolve(fn(value)));
            return next;
        },
        always(fn) { run(fn); return this; },
    };
}

describe('refreshAlbumUrls', () => {
    function setup() {
        const requests = [];
        const applied = [];
        const { refreshAlbumUrls } = loadHelpers(['refreshAlbumUrls'], {
            $: { ajax: (options) => { const request = promise(); request.options = options; requests.push(request); return request; } },
            _refreshPromises: {},
            jzsaAjax: { ajaxUrl: '/', refreshNonce: 'nonce' },
            applyBrowserPlayableVideos: (photos) => photos,
            applyFreshMediaToContainer: (container, photos, trigger) => { applied.push([container.name, photos[0], trigger]); return photos[0] + ' for ' + trigger; },
        });
        const album = (url, name = url) => ({ name, closest: () => ({ length: 1, attr: (attr) => (attr === 'data-album-url' ? url : 'token') }) });
        const answer = (index, name) => requests[index].resolve({ success: true, data: { photos: [name] } });
        return { refreshAlbumUrls, requests, applied, album, answer };
    }

    test('asks once per album at a time, and every caller gets its own fresh URL', () => {
        const { refreshAlbumUrls, requests, applied, album, answer } = setup();
        const results = [];
        refreshAlbumUrls(album('A', 'inline'), 'video 1').then((src) => results.push(src));
        refreshAlbumUrls(album('A', 'lightbox'), 'video 2').then((src) => results.push(src));
        refreshAlbumUrls(album('B'), 'video 3').then((src) => results.push(src));

        expect(requests.length).toBe(2);
        answer(1, 'fresh B');
        answer(0, 'fresh A');

        expect(applied).toEqual([['B', 'fresh B', 'video 3'], ['inline', 'fresh A', 'video 1'], ['lightbox', 'fresh A', 'video 2']]);
        expect(results).toEqual(['fresh B for video 3', 'fresh A for video 1', 'fresh A for video 2']);
    });

    test('a later refresh of the same album asks again', () => {
        const { refreshAlbumUrls, requests, album, answer } = setup();
        refreshAlbumUrls(album('A'), 'video 1');
        answer(0, 'first');
        refreshAlbumUrls(album('A'), 'video 1');

        expect(requests.length).toBe(2);
    });

    test('a request that gets no answer ends within a bounded time, so a recovery waiting for it goes on', () => {
        const { refreshAlbumUrls, requests, album } = setup();
        refreshAlbumUrls(album('A'), 'video 1');

        expect(requests[0].options.timeout).toBeGreaterThan(0);
        expect(requests[0].options.timeout).toBeLessThanOrEqual(15000);
    });
});
