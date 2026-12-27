import { describe, expect, test } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

describe('refreshAlbumUrls album access token', () => {
    test('sends the token from the rendered album container', () => {
        const requests = [];
        const request = {
            then() { return this; },
            fail() { return this; },
            always() { return this; },
        };
        const parentAttributes = {
            'data-album-url': 'https://photos.icloud.com/shared/album/X',
            'data-album-access-token': 'signed-album-token',
        };
        const parent = {
            length: 1,
            attr: (name) => parentAttributes[name] || '',
        };
        const container = {
            attr: () => '',
            closest: () => parent,
            siblings: () => ({ length: 0, attr: () => '' }),
        };
        const $ = {
            ajax(options) {
                requests.push(options.data);
                return request;
            },
        };
        const { refreshAlbumUrls } = loadHelpers(['refreshAlbumUrls'], {
            $,
            _refreshPromises: {},
            _refreshCount: 0,
            _newestRefresh: {},
            jzsaAjax: { ajaxUrl: '/wp-admin/admin-ajax.php', refreshNonce: 'nonce' },
            shortMediaUrl: (url) => url,
            traceVideoHeal: () => {},
        });

        refreshAlbumUrls(container, { reason: 'test' });

        expect(requests[0].action).toBe('jzsa_refresh_urls');
        expect(requests[0].album_url).toBe(parentAttributes['data-album-url']);
        expect(requests[0].album_access_token).toBe(parentAttributes['data-album-access-token']);
    });
});
