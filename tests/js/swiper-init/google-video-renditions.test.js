import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

// Google videos play from Google's web renditions (video-quality picks the first one)
// and fall back along GOOGLE_VIDEO_ORDER when a rendition does not load.
const BASE = 'https://lh3.googleusercontent.com/pw/AP1GczABC_def-123';
const GOOGLE_VIDEO_ORDER = {
    'auto': ['m22', 'm37', 'm18', 'dv'],
    '720p': ['m22', 'm37', 'm18', 'dv'],
    '1080p': ['m37', 'm22', 'm18', 'dv'],
    'original': ['dv']
};
const GOOGLE_VIDEO_URL_PATTERN = /^(https:\/\/lh\d*\.googleusercontent\.com\/[^=?#]+)=(m\d+|dv)$/;

function urlHelpers() {
    return loadHelpers(
        ['parseGoogleVideoUrl', 'googleVideoOrder', 'videoPlaybackUrl', 'nextVideoPlaybackUrl', 'originalVideoUrl'],
        { GOOGLE_VIDEO_ORDER, GOOGLE_VIDEO_URL_PATTERN }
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
    function setup(existingPolicy) {
        const head = {
            children: [],
            appendChild(el) {
                this.children = this.children.filter((child) => child !== el).concat(el);
            },
        };
        const metas = existingPolicy ? [{ getAttribute: () => existingPolicy }] : [];
        const document = {
            head,
            querySelectorAll: () => metas,
            createElement: () => ({}),
        };
        const timers = [];
        const scope = {
            referrerFreeHolds: 0,
            referrerMeta: null,
            pageReferrerPolicy: '',
            document,
            setTimeout: (fn) => { timers.push(fn); return timers.length; },
            clearTimeout: () => {},
        };
        const helpers = loadHelpers(['setReferrerFree', 'holdReferrerFree'], scope);
        return { ...helpers, head, timers };
    }

    function video() {
        const listeners = {};
        return {
            addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
            removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
            fire(type) { (listeners[type] || []).slice().forEach((fn) => fn()); },
        };
    }

    const policy = (head) => head.children[0] && head.children[0].content;

    test('sends no cross-site Referer while a rendition plays, then restores the browser default', () => {
        const { holdReferrerFree, head } = setup('');
        const el = video();

        holdReferrerFree(el, ['pause', 'ended', 'error'], 0);
        expect(head.children).toHaveLength(1);
        expect(head.children[0].name).toBe('referrer');
        expect(policy(head)).toBe('same-origin');

        el.fire('pause');
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('restores the policy the page set in its own referrer meta tag', () => {
        const { holdReferrerFree, head } = setup('no-referrer-when-downgrade');
        const el = video();

        holdReferrerFree(el, ['seeked', 'error'], 10000);
        el.fire('error');

        expect(policy(head)).toBe('no-referrer-when-downgrade');
    });

    test('keeps the policy until the last hold is released', () => {
        const { holdReferrerFree, head } = setup('');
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
        const { holdReferrerFree, head, timers } = setup('');
        const el = video();

        const release = holdReferrerFree(el, ['loadedmetadata'], 10000);
        timers.forEach((fn) => fn());
        expect(policy(head)).toBe('strict-origin-when-cross-origin');

        holdReferrerFree(video(), ['pause'], 0);
        release();
        el.fire('loadedmetadata');
        expect(policy(head)).toBe('same-origin');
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
