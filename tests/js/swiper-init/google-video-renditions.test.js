import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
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

    test('auto tries 1080p, then 360p after a failure, never the original', () => {
        const { nextVideoPlaybackUrl } = urlHelpers();

        expect(nextVideoPlaybackUrl(BASE + '=m22', 'auto')).toBe(BASE + '=m37');
        expect(nextVideoPlaybackUrl(BASE + '=m37', 'auto')).toBe(BASE + '=m18');
        expect(nextVideoPlaybackUrl(BASE + '=m18', 'auto')).toBe('');
        expect(nextVideoPlaybackUrl(BASE + '=dv', 'auto')).toBe('');
    });

    test('fresh URLs keep the rendition a video plays', () => {
        const { sameRenditionUrl } = loadHelpers(
            ['parseGoogleVideoUrl', 'googleVideoOrder', 'videoPlaybackUrl', 'sameRenditionUrl'],
            {},
            ['GOOGLE_VIDEO_ORDER', 'GOOGLE_VIDEO_URL_PATTERN']
        );
        const FRESH = 'https://lh3.googleusercontent.com/pw/FRESH';

        expect(sameRenditionUrl(FRESH + '=dv', BASE + '=m18', 'auto')).toBe(FRESH + '=m18');
        expect(sameRenditionUrl(FRESH + '=dv', BASE + '=dv', 'original')).toBe(FRESH + '=dv');
        expect(sameRenditionUrl(FRESH + '=dv', '', '1080p')).toBe(FRESH + '=m37');
        expect(sameRenditionUrl('https://cvws.icloud-content.com/B/new/video.mp4', 'https://cvws.icloud-content.com/B/old/video.mp4', 'auto'))
            .toBe('https://cvws.icloud-content.com/B/new/video.mp4');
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

describe('playing in a frame of its own', () => {
    /** The page's video in an album. The frames are real; jsdom only lacks the media functions. */
    function setup(src) {
        document.head.innerHTML = '';
        document.body.innerHTML = '<div class="jzsa-video-wrapper"><video class="jzsa-video-player" preload="none"></video></div>';
        const video = document.querySelector('video');
        video.setAttribute('src', src);
        // The only property of a media element that jsdom does not know.
        Object.defineProperty(HTMLMediaElement.prototype, 'error', { configurable: true, get: () => null });
        const { playInOwnFrame } = loadHelpers(
            ['playInOwnFrame', 'isGoogleRendition', 'parseGoogleVideoUrl', 'copyVideoFit', 'keepWatchedFrame', 'cancelVideoPrefetch', 'trimWatchedFrames', 'isOnScreen', 'isStillLoading', 'isLoadedInFull'],
            { document, window, Event, Element, HTMLMediaElement, HTMLVideoElement, prefetchedVideo: null },
            ['GOOGLE_VIDEO_URL_PATTERN', 'MEDIA_SETTINGS', 'MEDIA_STATE', 'MEDIA_EVENTS', 'WATCHED_FRAMES_KEPT', 'WATCHED_FRAMES_MAX', 'watchedFrames', 'framesOnScreen']
        );
        playInOwnFrame(video);
        const frame = () => document.querySelector('.jzsa-video-frame');
        return { video, frame };
    }

    /** Media functions of the videos in the frames: note the calls. */
    const calls = [];
    beforeEach(() => {
        calls.length = 0;
        const insert = Node.prototype.insertBefore;
        vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function insertBefore(node, before) {
            const result = insert.call(this, node, before);
            if (node.className === 'jzsa-video-frame') {
                for (const name of ['play', 'pause', 'load']) {
                    node.contentWindow.HTMLMediaElement.prototype[name] = () => { calls.push(name); return new node.contentWindow.Promise(() => {}); };
                }
            }
            return result;
        });
    });
    afterEach(() => { vi.restoreAllMocks(); });

    test('leaves originals, iCloud and other videos in the page', () => {
        for (const src of [BASE + '=dv', 'https://cvws.icloud-content.com/B/abc/video.mp4', 'https://example.com/a.mp4']) {
            const { video } = setup(src);
            expect(video._jzsaRealVideo).toBeUndefined();
            expect(Object.hasOwn(video, 'play')).toBe(false);
        }
    });

    test('opens a frame that sends no Referer on the first play, and never changes the page', () => {
        const { video, frame } = setup(BASE + '=m22');
        expect(frame()).toBeNull();
        video.volume = 0.4;
        video.pause();
        expect(frame()).toBeNull();

        expect(video.play()).toBeInstanceOf(Promise);
        const inside = frame().contentDocument;
        expect(inside.querySelector('meta[name="referrer"]').content).toBe('no-referrer');
        const real = inside.querySelector('video');
        expect([real.getAttribute('src'), real.volume, calls]).toEqual([BASE + '=m22', 0.4, ['play']]);
        expect(document.querySelectorAll('meta')).toHaveLength(0);

        video.play();
        expect(document.querySelectorAll('.jzsa-video-frame')).toHaveLength(1);
        expect(inside.querySelectorAll('video')).toHaveLength(1);
    });

    test('hands over state, settings, a new source and events', () => {
        const { video, frame } = setup(BASE + '=m22');
        video.play();
        const real = frame().contentDocument.querySelector('video');
        Object.defineProperty(real, 'duration', { value: 12 });
        const heard = [];
        video.addEventListener('timeupdate', () => heard.push('timeupdate'));
        real.dispatchEvent(new Event('timeupdate'));
        video.muted = true;
        video.setAttribute('src', BASE + '=m18');

        expect([video.duration, real.muted, real.getAttribute('src'), heard]).toEqual([12, true, BASE + '=m18', ['timeupdate']]);
    });

    test('a frame that the browser empties stops the video, and the next play starts over', () => {
        const { video, frame } = setup(BASE + '=m22');
        video.play();
        const heard = [];
        for (const type of ['pause', 'emptied']) video.addEventListener(type, () => heard.push(type));
        const empty = document.implementation.createHTMLDocument();
        const old = frame();
        Object.defineProperty(old, 'contentDocument', { configurable: true, value: empty });
        old.dispatchEvent(new Event('load'));
        old.dispatchEvent(new Event('load'));
        expect([heard, video._jzsaRealVideo()]).toEqual([['pause', 'emptied'], null]);

        delete old.contentDocument;
        video.play();
        expect(video._jzsaRealVideo()).not.toBeNull();
        expect(document.querySelectorAll('.jzsa-video-frame')).toHaveLength(1);
    });

    test('closing the frame ends the video, and a later play opens a new one', () => {
        const { video, frame } = setup(BASE + '=m22');
        video.play();
        video._jzsaCloseFrame();
        expect([calls, frame(), video._jzsaRealVideo()]).toEqual([['play', 'pause'], null, null]);
        // As Plyr does when it is destroyed.
        video.setAttribute('src', 'https://cdn.plyr.io/static/blank.mp4');
        video.load();
        expect(frame()).toBeNull();
        video.setAttribute('src', BASE + '=m22');
        video.play();
        expect(frame()).not.toBeNull();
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
    test('ends retries, the 1080p copy and the download', () => {
        const calls = [];
        const video = {
            _jzsaDisposePlayback: () => calls.push('playback'),
            _jzsaDisposeUpgrade: () => calls.push('upgrade'),
            _jzsaCloseFrame: () => calls.push('frame'),
            _jzsaPlyr: { destroy: () => calls.push('plyr') },
            pause: () => calls.push('pause'),
            removeAttribute: (name) => calls.push('remove ' + name),
            load: () => calls.push('load'),
        };
        const { destroyPlyrInContainer } = loadHelpers(['destroyVideoPlayer', 'destroyPlyrInContainer'], { prefetchedVideo: null });

        destroyPlyrInContainer({ find: () => ({ each: (fn) => fn.call(video) }) });

        expect(calls).toEqual(['playback', 'upgrade', 'frame', 'plyr', 'pause', 'remove src', 'load']);
        expect(video._jzsaPlyr).toBeNull();
    });

    test('counts the time outside the page for each player on its own', () => {
        vi.useFakeTimers();
        const discarded = [];
        const videoPlayers = [];
        const { followRemovedPlayer } = loadHelpers(['followRemovedPlayer'], {
            videoPlayers,
            setTimeout: (fn, ms) => setTimeout(fn, ms),
            clearTimeout: (timer) => clearTimeout(timer),
            destroyVideoPlayer: (video) => discarded.push(video.name),
        }, ['REMOVED_PLAYER_GRACE_MS']);
        const [stays, returns, leaves] = ['stays', 'returns', 'leaves'].map((name) => ({ name, isConnected: true }));
        videoPlayers.push(stays, returns, leaves);
        const change = (video, isConnected) => { video.isConnected = isConnected; videoPlayers.forEach(followRemovedPlayer); };

        change(leaves, false);
        vi.advanceTimersByTime(900);
        change(returns, false); // Its own second starts now.
        vi.advanceTimersByTime(99);
        expect(discarded).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(discarded).toEqual(['leaves']);
        vi.advanceTimersByTime(800);
        change(returns, true);
        vi.advanceTimersByTime(5000);
        expect(discarded).toEqual(['leaves']);
        expect(videoPlayers).toEqual([stays, returns]);
        expect(vi.getTimerCount()).toBe(0);

        change(returns, false);
        vi.advanceTimersByTime(1000);
        expect(discarded).toEqual(['leaves', 'returns']);
        vi.useRealTimers();
    });
});

describe('frames kept for watched videos', () => {
    /** A page video whose frame holds this real video. */
    let list;
    function watched(name, real) {
        const video = { name, released: 0, _jzsaRealVideo: () => (video.released ? null : real) };
        // As _jzsaReleaseFrame does through _jzsaCloseFrame: the frame goes, and so does its entry.
        video._jzsaReleaseFrame = () => { video.released++; list.splice(list.indexOf(video), 1); };
        return video;
    }
    const media = (extra = {}) => ({ paused: true, networkState: 1, NETWORK_LOADING: 2, duration: 14,
        buffered: { length: 1, start: () => 0, end: () => 14 }, ...extra });
    /** A real video in its frame, with the other videos of that frame (the 1080p copy). */
    const idle = (extra = {}, others = []) => {
        const video = media(extra);
        video.ownerDocument = { querySelectorAll: () => [video, ...others] };
        return video;
    };

    function load() {
        list = [];
        return loadHelpers(['keepWatchedFrame', 'cancelVideoPrefetch', 'trimWatchedFrames', 'isOnScreen', 'isStillLoading', 'isLoadedInFull'], { watchedFrames: list, window, prefetchedVideo: null }, ['WATCHED_FRAMES_KEPT', 'WATCHED_FRAMES_MAX', 'framesOnScreen']);
    }

    test('keeps the one playing and the one before; an older one gives up its frame', () => {
        const { keepWatchedFrame } = load();
        const [a, b, c] = ['a', 'b', 'c'].map((name) => watched(name, idle()));
        keepWatchedFrame(a);
        keepWatchedFrame(b);
        expect([a.released, b.released]).toEqual([0, 0]);
        keepWatchedFrame(c);
        expect([a.released, b.released, c.released]).toEqual([1, 0, 0]);
        keepWatchedFrame(b); // Back to the one before: nothing more goes.
        expect([a.released, b.released, c.released]).toEqual([1, 0, 0]);
    });

    test('lets the one before go while it still downloads, never one that plays', () => {
        const { keepWatchedFrame } = load();
        const loading = idle({ networkState: 2, buffered: { length: 1, start: () => 0, end: () => 3 } });
        const before = watched('before', loading);
        const playing = watched('playing', idle({ paused: false }));
        const older = watched('older', idle({ paused: false }));
        keepWatchedFrame(older);
        keepWatchedFrame(playing);
        keepWatchedFrame(before);
        keepWatchedFrame(watched('now', idle()));
        expect([before.released, playing.released, older.released]).toEqual([1, 0, 0]);
    });

    test('lets the one before go while its 1080p copy still downloads, though the video itself is loaded', () => {
        const { keepWatchedFrame } = load();
        const copy = media({ networkState: 2, buffered: { length: 1, start: () => 0, end: () => 9 } });
        const before = watched('before', idle({}, [copy]));
        keepWatchedFrame(before);
        keepWatchedFrame(watched('now', idle()));
        expect(before.released).toBe(1);
    });

    test('counts a video loaded to its end as done, even while the browser says it loads', () => {
        const { isStillLoading } = load();
        expect(isStillLoading(idle({ networkState: 2 }))).toBe(false);
        expect(isStillLoading(idle({ networkState: 2, duration: NaN, buffered: { length: 0 } }))).toBe(true);
        expect(isStillLoading(idle({ networkState: 1, buffered: { length: 0 } }))).toBe(false);
        // Up to its end, but with a gap (a 1080p copy starts a few seconds ahead).
        const ends = [3, 14]; const starts = [0, 6];
        expect(isStillLoading(idle({ networkState: 2, buffered: { length: 2, start: (i) => starts[i], end: (i) => ends[i] } }))).toBe(true);
    });

    test('closes a frame the browser emptied once it is too old, and keeps one that is only the one before', () => {
        const { keepWatchedFrame } = load();
        const emptied = { name: 'emptied', released: 0, _jzsaRealVideo: () => null };
        emptied._jzsaReleaseFrame = () => { emptied.released++; list.splice(list.indexOf(emptied), 1); };
        keepWatchedFrame(emptied);
        keepWatchedFrame(watched('b', idle()));
        expect(emptied.released).toBe(0);
        keepWatchedFrame(watched('c', idle()));
        expect(emptied.released).toBe(1);
        expect(list.map((video) => video.name)).toEqual(['c', 'b']);
    });
});
