import { describe, test, expect } from 'vitest';
import { createRequire } from 'node:module';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const require = createRequire(import.meta.url);
const Q = require('../../../assets/js/video-quality.js');

// How the player asks video-quality.js: the rendition of a start, of a start that failed,
// and of a start loaded ahead. Only "auto" Google renditions adapt.
const BASE = 'https://lh3.googleusercontent.com/pw/AP1GczABC_def-123';

function video({ quality = 'auto', width = 1920, height = 1080, boxW = 640, boxH = 360, prefetched = false, readyState = 0 } = {}) {
    const attrs = { 'data-jzsa-video-width': String(width), 'data-jzsa-video-height': String(height) };
    return {
        _jzsaVideoQuality: quality,
        _jzsaPrefetched: prefetched,
        readyState,
        clientWidth: boxW,
        clientHeight: boxH,
        videoWidth: 0,
        videoHeight: 0,
        getAttribute: (name) => attrs[name] || null,
    };
}

function helpers(dpr = 2) {
    const window = { JZSAVideoQuality: Q, devicePixelRatio: dpr, getComputedStyle: () => ({ objectFit: 'contain' }), performance };
    let network = null;
    return loadHelpers(
        ['parseGoogleVideoUrl', 'googleVideoOrder', 'nextVideoPlaybackUrl', 'nowSeconds', 'adapts', 'videoRenditions',
            'videoDisplayNeed', 'adaptiveUrl', 'keepLoadedAhead', 'nextStartUrl'],
        {
            window,
            navigator: {},
            pageVideoNetwork: () => network || (network = Q.createNetworkPreference({})),
        },
        ['GOOGLE_VIDEO_ORDER', 'GOOGLE_VIDEO_URL_PATTERN']
    );
}

describe('adaptive quality in the player', () => {
    test('a start with nothing learned yet plays 720p, also where the box would show 1080p', () => {
        const { adaptiveUrl } = helpers();
        expect(adaptiveUrl(video(), BASE + '=m22', true)).toBe(BASE + '=m22');
    });

    test('a small box gets 360p, whatever the line', () => {
        const { adaptiveUrl } = helpers(1);
        expect(adaptiveUrl(video({ boxW: 400, boxH: 300 }), BASE + '=m22', true)).toBe(BASE + '=m18');
    });

    test('the administrator\'s quality, iCloud and originals are left alone', () => {
        const { adaptiveUrl } = helpers();
        expect(adaptiveUrl(video({ quality: '1080p' }), BASE + '=m37', true)).toBe('');
        expect(adaptiveUrl(video({ quality: '720p' }), BASE + '=m22', true)).toBe('');
        expect(adaptiveUrl(video(), BASE + '=dv', true)).toBe('');
        expect(adaptiveUrl(video(), 'https://cvws.icloud-content.com/B/abc/video.mp4', true)).toBe('');
    });

    test('a start that fails tries the nearest lower rendition first, never the original', () => {
        const { nextStartUrl } = helpers();
        const el = video();
        expect(nextStartUrl(el, BASE + '=m22')).toBe(BASE + '=m18');
        expect(nextStartUrl(el, BASE + '=m18')).toBe(BASE + '=m37');
        expect(nextStartUrl(el, BASE + '=m37')).toBe('');
        expect(el._jzsaMissingRenditions).toEqual(['m22', 'm18', 'm37']);
    });

    test('a rendition that did not load is not picked again for that video', () => {
        const { adaptiveUrl, nextStartUrl } = helpers();
        const el = video();
        nextStartUrl(el, BASE + '=m22');
        expect(adaptiveUrl(el, BASE + '=m22', true)).toBe(BASE + '=m18');
        expect(adaptiveUrl(video(), BASE + '=m22', true)).toBe(BASE + '=m22');
    });

    test('a start loaded ahead is kept unless the page now wants less', () => {
        const { keepLoadedAhead } = helpers();
        const ahead = video({ prefetched: true, readyState: 1 });
        expect(keepLoadedAhead(ahead, BASE + '=m22', BASE + '=m22')).toBe(true);
        expect(keepLoadedAhead(ahead, BASE + '=m22', BASE + '=m37')).toBe(true);
        expect(keepLoadedAhead(ahead, BASE + '=m22', BASE + '=m18')).toBe(false);
        expect(keepLoadedAhead(video({ prefetched: true }), BASE + '=m22', BASE + '=m37')).toBe(false);
        expect(keepLoadedAhead(video({ readyState: 1 }), BASE + '=m22', BASE + '=m37')).toBe(false);
    });
});
