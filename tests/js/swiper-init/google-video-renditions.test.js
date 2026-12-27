import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

// Google videos play from Google's web renditions (video-quality picks the first one)
// and fall back along GOOGLE_VIDEO_ORDER when a rendition does not load.
const BASE = 'https://lh3.googleusercontent.com/pw/AP1GczABC_def-123';

function urlHelpers() {
    return loadHelpers(
        ['parseGoogleVideoUrl', 'googleVideoOrder', 'videoPlaybackUrl', 'nextVideoPlaybackUrl', 'originalVideoUrl'],
        {},
        ['GOOGLE_VIDEO_ORDER', 'GOOGLE_VIDEO_URL_PATTERN']
    );
}

describe('Google video renditions', () => {
    test('plays the first rendition of video-quality instead of the original', () => {
        const { videoPlaybackUrl } = urlHelpers();

        expect(videoPlaybackUrl(BASE + '=dv')).toBe(BASE + '=m22');
        expect(videoPlaybackUrl(BASE + '=dv', 'auto')).toBe(BASE + '=m22');
        expect(videoPlaybackUrl(BASE + '=dv', '720p')).toBe(BASE + '=m22');
        expect(videoPlaybackUrl(BASE + '=dv', '1080p')).toBe(BASE + '=m37');
        expect(videoPlaybackUrl(BASE + '=dv', 'original')).toBe(BASE + '=dv');
        expect(videoPlaybackUrl(BASE + '=dv', 'nonsense')).toBe(BASE + '=m22');
    });

    test('leaves iCloud and other video URLs alone', () => {
        const { videoPlaybackUrl, nextVideoPlaybackUrl, originalVideoUrl } = urlHelpers();
        const icloud = 'https://cvws.icloud-content.com/B/abc/video.mp4?o=1';
        const stable = 'https://example.com/?jzsa_media=1&r=VidMed';

        for (const url of [icloud, stable, '']) {
            expect(videoPlaybackUrl(url, '1080p')).toBe(url);
            expect(nextVideoPlaybackUrl(url, 'auto')).toBe('');
            expect(originalVideoUrl(url)).toBe(url);
        }
    });

    test('auto tries 1080p, then 360p, then the original after a failure', () => {
        const { nextVideoPlaybackUrl } = urlHelpers();

        expect(nextVideoPlaybackUrl(BASE + '=m22', 'auto')).toBe(BASE + '=m37');
        expect(nextVideoPlaybackUrl(BASE + '=m37', 'auto')).toBe(BASE + '=m18');
        expect(nextVideoPlaybackUrl(BASE + '=m18', 'auto')).toBe(BASE + '=dv');
        expect(nextVideoPlaybackUrl(BASE + '=dv', 'auto')).toBe('');
    });

    test('1080p falls back to 720p first; the original has no fallback', () => {
        const { nextVideoPlaybackUrl } = urlHelpers();

        expect(nextVideoPlaybackUrl(BASE + '=m37', '1080p')).toBe(BASE + '=m22');
        expect(nextVideoPlaybackUrl(BASE + '=m22', '1080p')).toBe(BASE + '=m18');
        expect(nextVideoPlaybackUrl(BASE + '=dv', 'original')).toBe('');
    });

    test('downloads the original whichever rendition plays', () => {
        const { originalVideoUrl } = urlHelpers();

        expect(originalVideoUrl(BASE + '=m37')).toBe(BASE + '=dv');
        expect(originalVideoUrl(BASE + '=dv')).toBe(BASE + '=dv');
    });
});

describe('referrer-free rendition loading', () => {
    /**
     * @param {object}   page
     * @param {string[]} page.metas  Policies in the page's own referrer meta tags.
     * @param {string}   page.header The page's Referrer-Policy header ('' when it sends none).
     * @param {boolean}  page.silent The header request gets no answer yet.
     */
    function setup({ metas = [], header = '', silent = false } = {}) {
        const tag = (content) => ({ content, getAttribute: () => content });
        const pageTags = metas.map(tag);
        const head = {
            children: [],
            appendChild(el) {
                this.children = this.children.filter((child) => child !== el).concat(el);
                el.parentNode = this;
            },
        };
        const document = {
            head,
            querySelectorAll: () => pageTags.concat(head.children),
            createElement: () => ({ content: '', getAttribute() { return this.content; } }),
        };
        const timers = [];
        const requests = [];
        let answer = null;
        const $ = {
            ajax(options) {
                requests.push(options);
                return {
                    always(callback) {
                        answer = (value, status = 200) => callback(
                            '', 'success', { status, getResponseHeader: () => value }
                        );
                        if (!silent) answer(header);
                    },
                };
            },
        };
        const helpers = loadHelpers(
            ['parseReferrerPolicy', 'pageReferrerPolicy', 'requestPageHeaderPolicy', 'applyReferrerPolicy',
                'setReferrerFree', 'holdReferrerFree', 'releaseVideoReferrer', 'isGoogleRendition',
                'parseGoogleVideoUrl', 'guardVideoReferrer'],
            {
                $,
                document,
                window: { location: { origin: 'https://site.test', pathname: '/album/' } },
                HTMLMediaElement: function HTMLMediaElement() {},
                referrerFreeHolds: 0,
                referrerMeta: null,
                pageMetaPolicy: '',
                pageHeaderPolicy: null,
                pageHeaderRequested: false,
                setTimeout: (fn) => { timers.push(fn); return timers.length; },
                clearTimeout: () => {},
            },
            ['REFERRER_POLICIES', 'LEGACY_REFERRER_POLICIES', 'GOOGLE_VIDEO_URL_PATTERN']
        );
        return { ...helpers, head, timers, requests, pageTags, tag, answerHeader: (...args) => answer(...args) };
    }

    function video(playResult) {
        const listeners = {};
        return {
            paused: true,
            readyState: 0,
            getAttribute: () => BASE + '=m22',
            play() { this.paused = false; return playResult; },
            load() { this.paused = true; },
            addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
            removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
            fire(type) { (listeners[type] || []).slice().forEach((fn) => fn({ type })); },
        };
    }

    const policy = (head) => head.children[0] && head.children[0].content;

    test('sends no cross-site Referer while a rendition plays, then restores the browser default', () => {
        const { holdReferrerFree, head } = setup();
        const el = video();

        holdReferrerFree(el, ['pause', 'ended', 'error'], 0);
        expect(head.children).toHaveLength(1);
        expect(head.children[0].name).toBe('referrer');
        expect(policy(head)).toBe('same-origin');

        el.fire('pause');
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test.each([
        ['its own meta tag', { metas: ['no-referrer-when-downgrade'] }, 'no-referrer-when-downgrade'],
        ['its last valid meta tag', { metas: ['origin', 'strict-origin', 'nonsense'] }, 'strict-origin'],
        ['a meta tag with an old keyword', { metas: ['always'] }, 'unsafe-url'],
        ['its Referrer-Policy header', { header: 'strict-origin' }, 'strict-origin'],
        ['a header with fallback values', { header: 'no-referrer, origin, future-policy' }, 'origin'],
        ['a meta tag that overrides the header', { metas: ['strict-origin'], header: 'no-referrer' }, 'strict-origin'],
    ])('restores the policy the page set in %s', (label, page, expected) => {
        const { holdReferrerFree, head } = setup(page);
        const el = video();

        holdReferrerFree(el, ['seeked', 'error'], 10000);
        expect(policy(head)).toBe('same-origin');
        el.fire('error');

        expect(policy(head)).toBe(expected);
    });

    test.each([
        ['meta tag', 'no-referrer', { metas: ['no-referrer'] }],
        ['meta tag', 'same-origin', { metas: ['same-origin'] }],
    ])('leaves a page alone whose %s says %s', (label, value, page) => {
        const { holdReferrerFree, head, requests } = setup(page);
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        el.fire('pause');

        expect(head.children).toHaveLength(0);
        expect(requests).toHaveLength(0);
    });

    test.each(['no-referrer', 'same-origin'])('never weakens a page whose header says %s', (header) => {
        const { holdReferrerFree, head } = setup({ header });
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        el.fire('pause');

        expect(policy(head)).toBe(header);
    });

    test('keeps sending no cross-site Referer until the page header is known', () => {
        const { holdReferrerFree, head, requests, answerHeader } = setup({ silent: true });
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        el.fire('pause');
        expect(policy(head)).toBe('same-origin');

        answerHeader('origin');
        expect(policy(head)).toBe('origin');
        holdReferrerFree(el, ['pause'], 0);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({ type: 'HEAD', url: 'https://site.test/album/' });
    });

    test('keeps sending no cross-site Referer when the header request fails', () => {
        const { holdReferrerFree, head, answerHeader } = setup({ silent: true });
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        answerHeader(null, 0);
        el.fire('pause');

        expect(policy(head)).toBe('same-origin');
    });

    test('follows a policy the page sets later', () => {
        const { holdReferrerFree, head, pageTags, tag } = setup();
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        pageTags.push(tag('no-referrer'));
        el.fire('pause');

        expect(policy(head)).toBe('no-referrer');
    });

    test('keeps the policy until the last hold is released', () => {
        const { holdReferrerFree, head } = setup();
        const playing = video();
        const seeking = video();

        holdReferrerFree(playing, ['pause'], 0);
        holdReferrerFree(seeking, ['seeked'], 10000);
        seeking.fire('seeked');
        expect(policy(head)).toBe('same-origin');

        playing.fire('pause');
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('releases a hold only once, and after its timeout', () => {
        const { holdReferrerFree, head, timers } = setup();
        const el = video();

        const release = holdReferrerFree(el, ['loadedmetadata'], 10000);
        timers.forEach((fn) => fn());
        expect(policy(head)).toBe('strict-origin-when-cross-origin');

        holdReferrerFree(video(), ['pause'], 0);
        release();
        el.fire('loadedmetadata');
        expect(policy(head)).toBe('same-origin');
    });

    test('ends the playback hold when another source replaces a playing video', () => {
        const { guardVideoReferrer, head } = setup();
        const el = video();
        guardVideoReferrer(el);

        el.play();
        expect(policy(head)).toBe('same-origin');
        // The browser drops the queued "pause" and only reports "emptied".
        el.load();
        el.fire('emptied');
        el.fire('loadedmetadata');

        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('a late event of an earlier playback does not end the current one', () => {
        const { guardVideoReferrer, head } = setup();
        const el = video();
        guardVideoReferrer(el);

        el.play();
        el.paused = true;
        el.play();
        el.fire('pause');
        expect(policy(head)).toBe('same-origin');

        el.paused = true;
        el.fire('pause');
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('a rejected play and a discarded video hold nothing', async () => {
        const { guardVideoReferrer, releaseVideoReferrer, head } = setup();
        const rejected = video(Promise.reject(new Error('NotAllowedError')));
        guardVideoReferrer(rejected);
        await rejected.play().catch(() => {});
        await Promise.resolve();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');

        const discarded = video();
        guardVideoReferrer(discarded);
        discarded.play();
        discarded.load();
        expect(policy(head)).toBe('same-origin');
        releaseVideoReferrer(discarded);
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });
});

describe('quality upgrade measurements', () => {
    const { bufferedAhead, videoUpscale } = loadHelpers(['bufferedAhead', 'videoUpscale']);

    function ranges(list) {
        return { length: list.length, start: (i) => list[i][0], end: (i) => list[i][1] };
    }

    test('counts only the loaded range that holds the current position', () => {
        expect(bufferedAhead({ currentTime: 5, buffered: ranges([[0, 12], [20, 30]]) })).toBe(7);
        expect(bufferedAhead({ currentTime: 15, buffered: ranges([[0, 12], [20, 30]]) })).toBe(0);
        expect(bufferedAhead({ currentTime: 0, buffered: ranges([]) })).toBe(0);
    });

    test('measures how much 720p is enlarged on screen', () => {
        const landscape = { videoWidth: 1280, videoHeight: 720, clientWidth: 1000, clientHeight: 560 };

        expect(videoUpscale(landscape, 'contain', 1)).toBeCloseTo(0.778, 2);
        expect(videoUpscale(landscape, 'contain', 2)).toBeCloseTo(1.556, 2);

        const portraitInWideBox = { videoWidth: 720, videoHeight: 1280, clientWidth: 1000, clientHeight: 560 };
        expect(videoUpscale(portraitInWideBox, 'contain', 1)).toBeCloseTo(0.4375, 3);
        expect(videoUpscale(portraitInWideBox, 'cover', 1)).toBeCloseTo(1.389, 2);
    });

    test('reports nothing before the video size is known', () => {
        expect(videoUpscale({ videoWidth: 0, videoHeight: 0, clientWidth: 100, clientHeight: 100 }, 'contain', 2)).toBe(0);
    });
});

describe('discarding video players', () => {
    test('ends retries, the 1080p copy, the download and the referrer hold', () => {
        const calls = [];
        const video = {
            _jzsaDisposePlayback: () => calls.push('playback'),
            _jzsaDisposeUpgrade: () => calls.push('upgrade'),
            _jzsaPlyr: { destroy: () => calls.push('plyr') },
            _jzsaReferrerHolds: [() => calls.push('referrer')],
            pause: () => calls.push('pause'),
            removeAttribute: (name) => calls.push('remove ' + name),
            load: () => calls.push('load'),
        };
        const { destroyPlyrInContainer } = loadHelpers(['releaseVideoReferrer', 'destroyPlyrInContainer']);

        destroyPlyrInContainer({ find: () => ({ each: (fn) => fn.call(video) }) });

        expect(calls).toEqual(['playback', 'upgrade', 'plyr', 'pause', 'remove src', 'load', 'referrer']);
        expect(video._jzsaPlyr).toBeNull();
    });
});
