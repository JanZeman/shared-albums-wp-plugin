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
        fail() { return this; },
        always(fn) { run(fn); return this; },
    };
}

describe('refreshAlbumUrls with two requests under way', () => {
    function setup() {
        const requests = [];
        const applied = [];
        const { refreshAlbumUrls } = loadHelpers(['refreshAlbumUrls'], {
            $: { ajax: () => { const request = promise(); requests.push(request); return request; } },
            _refreshPromises: {},
            _refreshCount: 0,
            _newestRefresh: {},
            jzsaAjax: { ajaxUrl: '/', refreshNonce: 'nonce' },
            shortMediaUrl: (url) => url,
            traceVideoHeal: () => {},
            applyBrowserPlayableVideos: (photos) => photos,
            applyFreshMediaToContainer: (container, photos) => applied.push(photos[0]),
        });
        const album = (url) => ({ attr: (name) => (name === 'data-album-url' ? url : 'token') });
        const answer = (index, name) => requests[index].resolve({ success: true, data: { photos: [name] } });
        return { refreshAlbumUrls, applied, album, answer };
    }

    test('a slow older answer applies the newer URLs, not its own', () => {
        const { refreshAlbumUrls, applied, album, answer } = setup();
        refreshAlbumUrls(album('A'), {});
        refreshAlbumUrls(album('A'), { forceNetwork: true });

        answer(1, 'newer');
        answer(0, 'older');

        expect(applied).toEqual(['newer', 'newer']);
    });

    test('answers in order and other albums are applied as they come', () => {
        const { refreshAlbumUrls, applied, album, answer } = setup();
        refreshAlbumUrls(album('A'), {});
        refreshAlbumUrls(album('A'), { forceNetwork: true });
        refreshAlbumUrls(album('B'), {});

        answer(2, 'other album');
        answer(0, 'first');
        answer(1, 'second');

        expect(applied).toEqual(['other album', 'first', 'second']);
    });
});
