import { describe, test, expect, vi } from 'vitest';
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
     * A small browser: its requests follow the policy that is in force when they start,
     * and Google refuses a video that is asked for with a Referer.
     *
     * @param {object}   page
     * @param {string[]} page.metas        Policies in the page's own referrer meta tags.
     * @param {string}   page.header       The page's Referrer-Policy header ('' when it sends none).
     * @param {string}   page.href         Address of the page.
     * @param {boolean}  page.googleDown   Google plays no video at all.
     * @param {boolean}  page.frameBlocked The site forbids frames, even of itself.
     */
    function setup({ metas = [], header = '', href = 'https://site.test/album/?p=1', googleDown = false, frameBlocked = false } = {}) {
        const tag = (content) => ({ content, getAttribute: () => content });
        const pageTags = metas.map(tag);
        const head = {
            children: [],
            appendChild(el) {
                this.children = this.children.filter((child) => child !== el).concat(el);
                el.parentNode = this;
                inForce = el.content;
            },
        };
        let inForce = metas.filter((value) => value !== 'nonsense').pop() || header || 'strict-origin-when-cross-origin';
        const sendsNone = () => ['no-referrer', 'same-origin'].includes(inForce);
        const pending = [];
        const requests = [];
        const elements = {
            meta: () => ({ content: '', getAttribute() { return this.content; } }),
            a: () => ({ set href(value) { this.pathname = new URL(value, href).pathname; } }),
            video: () => ({
                load() {
                    if (!this.src) return;
                    const loaded = sendsNone() && !googleDown;
                    requests.push(['video', inForce]);
                    pending.push(() => (loaded ? this.onloadedmetadata : this.onerror)?.({ type: loaded ? 'loadedmetadata' : 'error' }));
                },
                removeAttribute() { this.src = ''; },
            }),
            iframe: () => ({ style: {}, setAttribute() {} }),
        };
        const body = {
            appendChild(frame) {
                requests.push(['frame', frame.src]);
                const own = /^(strict-)?origin$/.test(inForce) ? 'https://site.test/' : inForce === 'no-referrer' ? '' : href;
                frame.parentNode = { removeChild() {} };
                frame.contentDocument = frameBlocked ? null : { referrer: own };
                pending.push(() => frame.onload());
            },
        };
        const document = {
            head,
            body,
            querySelectorAll: () => pageTags.concat(head.children),
            createElement: (name) => elements[name](),
        };
        const timers = [];
        const helpers = loadHelpers(
            ['parseReferrerPolicy', 'readPageMetaPolicy', 'pageReferrerPolicy', 'tryGoogleVideo',
                'observePolicyToOtherSites', 'confirmPolicyToOtherSites', 'observePolicyToOwnSite',
                'applyReferrerPolicy', 'setReferrerFree', 'holdReferrerFree', 'releaseVideoReferrer',
                'isGoogleRendition', 'parseGoogleVideoUrl', 'guardVideoReferrer'],
            {
                document,
                jzsaAjax: { plyrSvgUrl: 'https://cdn.test/plugins/plyr.svg' },
                window: { location: { origin: 'https://site.test', href } },
                HTMLMediaElement: function HTMLMediaElement() {},
                referrerFreeHolds: 0,
                referrerMeta: null,
                pageMetaPolicy: '',
                toOwnSite: '',
                toOtherSites: null,
                refusedVideoUrl: '',
                policyObserved: false,
                setTimeout: (fn, ms) => { if (ms !== 15000) timers.push(fn); return timers.length; },
                clearTimeout: () => {},
            },
            ['REFERRER_POLICIES', 'LEGACY_REFERRER_POLICIES', 'GOOGLE_VIDEO_URL_PATTERN']
        );
        /** Let every request answer. */
        const settle = () => { while (pending.length) pending.shift()(); };
        return { ...helpers, head, timers, requests, pageTags, tag, settle };
    }

    /** A page on which a Google video has been set up, as initPlyrInContainer does. */
    function readyPage(options) {
        const page = setup(options);
        page.guardVideoReferrer(video());
        page.settle();
        return page;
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
        const { holdReferrerFree, head, settle } = readyPage();
        const el = video();
        expect(head.children).toHaveLength(0);

        holdReferrerFree(el, ['pause', 'ended', 'error'], 0);
        settle();
        expect(head.children).toHaveLength(1);
        expect(head.children[0].name).toBe('referrer');
        expect(policy(head)).toBe('same-origin');

        el.fire('pause');
        settle();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test.each([
        ['its own meta tag', { metas: ['no-referrer-when-downgrade'] }, 'same-origin', 'no-referrer-when-downgrade'],
        ['its last valid meta tag', { metas: ['origin', 'strict-origin', 'nonsense'] }, 'no-referrer', 'strict-origin'],
        ['a meta tag with an old keyword', { metas: ['always'] }, 'same-origin', 'unsafe-url'],
        ['a meta tag that overrides the header', { metas: ['strict-origin'], header: 'no-referrer' }, 'no-referrer', 'strict-origin'],
        ['the header origin, without its downgrade case', { header: 'origin' }, 'no-referrer', 'strict-origin'],
        ['the header strict-origin', { header: 'strict-origin' }, 'no-referrer', 'strict-origin'],
        ['the header unsafe-url, without its path', { header: 'unsafe-url' }, 'same-origin', 'strict-origin-when-cross-origin'],
        ['a header on the home page', { href: 'https://site.test/#a' }, 'same-origin', 'strict-origin-when-cross-origin'],
    ])('restores the policy the page set in %s', (label, options, during, after) => {
        const { holdReferrerFree, head, settle } = readyPage(options);
        const el = video();

        holdReferrerFree(el, ['seeked', 'error'], 10000);
        settle();
        expect(policy(head)).toBe(during);
        el.fire('error');

        settle();
        expect(policy(head)).toBe(after);
    });

    test.each([
        ['meta tag', 'no-referrer', { metas: ['no-referrer'] }],
        ['meta tag', 'same-origin', { metas: ['same-origin'] }],
        ['header', 'no-referrer', { header: 'no-referrer' }],
        ['header', 'same-origin', { header: 'same-origin' }],
        ['header', 'same-origin on the home page', { header: 'same-origin', href: 'https://site.test/' }],
    ])('leaves a page alone whose %s says %s', (label, value, options) => {
        const { holdReferrerFree, head, settle } = readyPage(options);
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        settle();
        el.fire('pause');

        expect(head.children).toHaveLength(0);
    });

    const cost = {
        'no-referrer': [0, 0], 'same-origin': [2, 0], 'strict-origin': [1, 1], origin: [1, 1],
        'strict-origin-when-cross-origin': [2, 1], '': [2, 1], 'unsafe-url': [2, 2],
    };
    test.each(Object.keys(cost).flatMap((header) => [
        [header, 'the visitor plays before anything is known', {}, false],
        [header, 'Google plays no video', { googleDown: true }, true],
        [header, 'the site forbids frames', { frameBlocked: true }, true],
        [header, 'nothing can be observed', { googleDown: true, frameBlocked: true }, true],
    ]))('never sends more than the header "%s" allows when %s', (header, label, options, wait) => {
        const { guardVideoReferrer, head, settle } = setup({ header, ...options });
        const el = video();
        const allowed = cost[header];
        const check = () => {
            if (!head.children.length) return;
            const [own, other] = cost[policy(head)];
            expect(own, policy(head)).toBeLessThanOrEqual(allowed[0]);
            expect(other, policy(head)).toBeLessThanOrEqual(allowed[1]);
        };
        guardVideoReferrer(el);
        if (wait) settle();
        el.play();
        check();
        settle();
        check();
        el.paused = true;
        el.fire('pause');
        check();
        settle();
        check();
    });

    test('asks nothing of the page again, and observes only once', () => {
        const { guardVideoReferrer, settle, requests } = readyPage();
        for (let i = 0; i < 3; i++) {
            const el = video();
            guardVideoReferrer(el);
            el.play();
            settle();
            el.paused = true;
            el.fire('pause');
        }

        expect(requests).toEqual([
            ['video', 'strict-origin-when-cross-origin'],
            ['frame', 'https://site.test/plugins/plyr.svg'],
            ['video', 'same-origin'],
        ]);
    });

    test('playing the refused video answers without another request', () => {
        const { guardVideoReferrer, head, settle, requests } = setup();
        const el = video();
        el.currentSrc = BASE + '=m22';
        guardVideoReferrer(el);
        settle();
        el.play();
        el.fire('loadedmetadata');
        settle();
        el.paused = true;
        el.fire('pause');

        expect(policy(head)).toBe('strict-origin-when-cross-origin');
        expect(requests.filter(([kind]) => kind === 'video')).toHaveLength(1);
    });

    test('follows a policy the page sets later', () => {
        const { holdReferrerFree, head, pageTags, tag, settle } = readyPage();
        const el = video();

        holdReferrerFree(el, ['pause'], 0);
        settle();
        pageTags.push(tag('no-referrer'));
        el.fire('pause');

        expect(policy(head)).toBe('no-referrer');
    });

    test('takes over again when the page loosens its policy during playback', () => {
        const { holdReferrerFree, head, pageTags, tag, settle } = readyPage();
        holdReferrerFree(video(), ['pause'], 0);
        settle();
        const appended = vi.spyOn(head, 'appendChild');
        pageTags.push(tag('unsafe-url'));

        holdReferrerFree(video(), ['seeked'], 10000);

        expect(appended).toHaveBeenCalledOnce();
        expect(policy(head)).toBe('same-origin');
    });

    test('keeps the policy until the last hold is released', () => {
        const { holdReferrerFree, head, settle } = readyPage();
        const playing = video();
        const seeking = video();

        holdReferrerFree(playing, ['pause'], 0);
        holdReferrerFree(seeking, ['seeked'], 10000);
        settle();
        seeking.fire('seeked');
        expect(policy(head)).toBe('same-origin');

        playing.fire('pause');
        settle();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('releases a hold only once, and after its timeout', () => {
        const { holdReferrerFree, head, timers, settle } = readyPage();
        const el = video();

        const release = holdReferrerFree(el, ['loadedmetadata'], 10000);
        settle();
        timers.forEach((fn) => fn());
        settle();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');

        holdReferrerFree(video(), ['pause'], 0);
        release();
        el.fire('loadedmetadata');
        expect(policy(head)).toBe('same-origin');
    });

    test('ends the playback hold when another source replaces a playing video', () => {
        const { guardVideoReferrer, head, settle } = readyPage();
        const el = video();
        guardVideoReferrer(el);

        el.play();
        settle();
        expect(policy(head)).toBe('same-origin');
        // The browser drops the queued "pause" and only reports "emptied".
        el.load();
        el.fire('emptied');
        el.fire('loadedmetadata');

        settle();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('a late event of an earlier playback does not end the current one', () => {
        const { guardVideoReferrer, head, settle } = readyPage();
        const el = video();
        guardVideoReferrer(el);

        el.play();
        settle();
        el.paused = true;
        el.play();
        el.fire('pause');
        expect(policy(head)).toBe('same-origin');

        el.paused = true;
        el.fire('pause');
        settle();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');
    });

    test('a rejected play and a discarded video hold nothing', async () => {
        const { guardVideoReferrer, releaseVideoReferrer, head, settle } = readyPage();
        const rejected = video(Promise.reject(new Error('NotAllowedError')));
        guardVideoReferrer(rejected);
        await rejected.play().catch(() => {});
        await Promise.resolve();
        settle();
        settle();
        expect(policy(head)).toBe('strict-origin-when-cross-origin');

        const discarded = video();
        guardVideoReferrer(discarded);
        discarded.play();
        discarded.load();
        expect(policy(head)).toBe('same-origin');
        releaseVideoReferrer(discarded);
        settle();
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
        const { destroyPlyrInContainer } = loadHelpers(['releaseVideoReferrer', 'destroyVideoPlayer', 'destroyPlyrInContainer']);

        destroyPlyrInContainer({ find: () => ({ each: (fn) => fn.call(video) }) });

        expect(calls).toEqual(['playback', 'upgrade', 'plyr', 'pause', 'remove src', 'load', 'referrer']);
        expect(video._jzsaPlyr).toBeNull();
    });
});
