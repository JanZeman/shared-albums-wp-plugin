import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

// Google videos play from Google's web renditions (720p, then 1080p, then 360p) and
// fall back to the original "=dv" file only when none of them loads.
const BASE = 'https://lh3.googleusercontent.com/pw/AP1GczABC_def-123';
const GOOGLE_VIDEO_RENDITIONS = ['m22', 'm37', 'm18', 'dv'];
const GOOGLE_VIDEO_URL_PATTERN = /^(https:\/\/lh\d*\.googleusercontent\.com\/[^=?#]+)=(m\d+|dv)$/;

function urlHelpers() {
    return loadHelpers(
        ['parseGoogleVideoUrl', 'videoPlaybackUrl', 'nextVideoPlaybackUrl', 'originalVideoUrl'],
        { GOOGLE_VIDEO_RENDITIONS, GOOGLE_VIDEO_URL_PATTERN }
    );
}

describe('Google video renditions', () => {
    test('plays the 720p rendition instead of the original', () => {
        const { videoPlaybackUrl } = urlHelpers();

        expect(videoPlaybackUrl(BASE + '=dv')).toBe(BASE + '=m22');
    });

    test('leaves iCloud and other video URLs alone', () => {
        const { videoPlaybackUrl, nextVideoPlaybackUrl, originalVideoUrl } = urlHelpers();
        const icloud = 'https://cvws.icloud-content.com/B/abc/video.mp4?o=1';
        const stable = 'https://example.com/?jzsa_media=1&r=VidMed';

        for (const url of [icloud, stable, '']) {
            expect(videoPlaybackUrl(url)).toBe(url);
            expect(nextVideoPlaybackUrl(url)).toBe('');
            expect(originalVideoUrl(url)).toBe(url);
        }
    });

    test('tries 1080p, then 360p, then the original after a failure', () => {
        const { nextVideoPlaybackUrl } = urlHelpers();

        expect(nextVideoPlaybackUrl(BASE + '=m22')).toBe(BASE + '=m37');
        expect(nextVideoPlaybackUrl(BASE + '=m37')).toBe(BASE + '=m18');
        expect(nextVideoPlaybackUrl(BASE + '=m18')).toBe(BASE + '=dv');
        expect(nextVideoPlaybackUrl(BASE + '=dv')).toBe('');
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
        const setTimeout = (fn) => timers.push(fn);
        const scope = {
            GOOGLE_VIDEO_RENDITIONS,
            GOOGLE_VIDEO_URL_PATTERN,
            referrerFreeLoads: 0,
            referrerMeta: null,
            pageReferrerPolicy: '',
            document,
            setTimeout,
        };
        const helpers = loadHelpers(['parseGoogleVideoUrl', 'setReferrerFree', 'loadVideoWithoutReferrer'], scope);
        return { ...helpers, head, timers };
    }

    function video(src, readyState = 0) {
        const listeners = {};
        return {
            readyState,
            getAttribute: () => src,
            addEventListener(type, fn) { listeners[type] = fn; },
            removeEventListener(type) { delete listeners[type]; },
            fire(type) { if (listeners[type]) { listeners[type](); } },
        };
    }

    test('sends no Referer while a rendition starts, then restores the browser default', () => {
        const { loadVideoWithoutReferrer, head } = setup('');
        const el = video(BASE + '=m22');

        loadVideoWithoutReferrer(el, false);
        expect(head.children).toHaveLength(1);
        expect(head.children[0].name).toBe('referrer');
        expect(head.children[0].content).toBe('no-referrer');

        el.fire('loadedmetadata');
        expect(head.children[0].content).toBe('strict-origin-when-cross-origin');
    });

    test('restores the page policy of its own referrer meta tag', () => {
        const { loadVideoWithoutReferrer, head } = setup('same-origin');
        const el = video(BASE + '=m37');

        loadVideoWithoutReferrer(el, true);
        el.fire('error');

        expect(head.children[0].content).toBe('same-origin');
    });

    test('keeps no-referrer until the last starting rendition has loaded', () => {
        const { loadVideoWithoutReferrer, head } = setup('');
        const first = video(BASE + '=m22');
        const second = video(BASE + '=m22');

        loadVideoWithoutReferrer(first, false);
        loadVideoWithoutReferrer(second, false);
        first.fire('loadedmetadata');
        expect(head.children[0].content).toBe('no-referrer');

        second.fire('loadedmetadata');
        expect(head.children[0].content).toBe('strict-origin-when-cross-origin');
    });

    test('restores after a timeout when the video never reports back', () => {
        const { loadVideoWithoutReferrer, head, timers } = setup('');

        loadVideoWithoutReferrer(video(BASE + '=m22'), false);
        timers.forEach((fn) => fn());

        expect(head.children[0].content).toBe('strict-origin-when-cross-origin');
    });

    test('does nothing for the original, for other sources and for a loaded video', () => {
        const { loadVideoWithoutReferrer, head } = setup('');

        loadVideoWithoutReferrer(video(BASE + '=dv'), false);
        loadVideoWithoutReferrer(video('https://cvws.icloud-content.com/v.mp4'), true);
        loadVideoWithoutReferrer(video(BASE + '=m22', 1), false);

        expect(head.children).toHaveLength(0);
    });
});
