import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Q = require('../../../assets/js/video-quality.js');
const { playVideo } = require('../helpers/video-playback-sim.js');

// Videos measured in the spike (bit rates in Mbit/s).
const L1 = { duration: 63, w: 1920, h: 1080, bitrate: { m37: 6.6, m22: 3.4, m18: 0.8 } };
const P1 = { duration: 68, w: 1920, h: 1080, bitrate: { m37: 10.5, m22: 3.2, m18: 0.8 } };
const H1 = { duration: 25, w: 1920, h: 1080, bitrate: { m37: 18.3, m22: 3.2, m18: 0.84 } };
const LO = { duration: 40, w: 1920, h: 1080, bitrate: { m37: 2.2, m22: 3.3, m18: 0.8 } };
const V720 = { duration: 28, w: 1280, h: 720, bitrate: { m22: 3.3, m18: 0.77 } };
const CLIP = { duration: 5.3, w: 1920, h: 1080, bitrate: { m37: 8.6, m22: 3.6, m18: 0.86 } };
const TILE = { boxW: 200, boxH: 112, dpr: 2 };
const INLINE = { boxW: 640, boxH: 360, dpr: 2 };
const FULL = { boxW: 1920, boxH: 1080, dpr: 1 };
const PHONE = { boxW: 390, boxH: 844, dpr: 3 };
const ALL = ['m37', 'm22', 'm18'];
const fast = () => 70;
const mb = (x) => () => x;
const run = (network, video, box, bw, t0 = 0, extra = {}) => playVideo(Object.assign({ network, video, box, bw, t0 }, extra));
const net = (opts) => Q.createNetworkPreference(opts);
const need = (box, w, h) => Q.displayNeed(Object.assign({ videoW: w, videoH: h }, box));

describe('display need', () => {
    test('tiny tile -> 360p, even on a fast line', () => {
        const r = run(net(), L1, TILE, fast);
        expect(r.picked).toBe('m18');
        expect(r.accepted).toHaveLength(0);
    });
    test('portrait video in a 640x360 slider: 405 px at 2x -> 720p, 203 px at 1x -> 360p', () => {
        expect(Q.displayRung(ALL, need(INLINE, 1080, 1920))).toBe('m22');
        expect(Q.displayRung(ALL, need({ boxW: 640, boxH: 360, dpr: 1 }, 1080, 1920))).toBe('m18');
    });
    test('landscape: 640x360 at 2x wants 1080p, 800x450 at 1x wants 720p', () => {
        expect(Q.displayRung(ALL, need(INLINE, 1920, 1080))).toBe('m37');
        expect(Q.displayRung(ALL, need({ boxW: 800, boxH: 450, dpr: 1 }, 1920, 1080))).toBe('m22');
    });
    test('boundaries are inclusive: 450 px is still 720p, 451 px wants 1080p; 300 px is 360p, 301 px 720p', () => {
        expect(Q.displayRung(ALL, 450)).toBe('m22');
        expect(Q.displayRung(ALL, 450.5)).toBe('m37');
        expect(Q.displayRung(ALL, 300)).toBe('m18');
        expect(Q.displayRung(ALL, 300.5)).toBe('m22');
    });
    test('carousel 400x300 at 2x: contain letterboxes 16:9 to 450 px (720p), cover fills 600 px (1080p)', () => {
        expect(need({ boxW: 400, boxH: 300, dpr: 2, fit: 'contain' }, 1920, 1080)).toBe(450);
        expect(Q.displayRung(ALL, need({ boxW: 400, boxH: 300, dpr: 2, fit: 'contain' }, 1920, 1080))).toBe('m22');
        expect(need({ boxW: 400, boxH: 300, dpr: 2, fit: 'cover' }, 1920, 1080)).toBe(600);
        expect(Q.displayRung(ALL, need({ boxW: 400, boxH: 300, dpr: 2, fit: 'cover' }, 1920, 1080))).toBe('m37');
        expect(Math.round(need({ boxW: 400, boxH: 300, dpr: 2, fit: 'contain' }, 1080, 1920))).toBe(338);
    });
    test('3x phone, portrait video fullscreen: DPR capped at 2 (780 px) -> 1080p wanted', () => {
        expect(Math.round(need(PHONE, 1080, 1920))).toBe(780);
        expect(Q.displayRung(ALL, need(PHONE, 1080, 1920))).toBe('m37');
    });
    test('unknown sizes put no display limit on the pick', () => {
        expect(Q.displayNeed({ boxW: 0, boxH: 300, dpr: 2, videoW: 1920, videoH: 1080 })).toBe(Infinity);
        expect(Q.displayNeed({ boxW: 640, boxH: 360, dpr: 2 })).toBe(Infinity);
        expect(Q.displayRung(ALL, Infinity)).toBe('m37');
    });
    test('renditions Google makes: 1080p only for uploads with a short side of 1080 or more', () => {
        expect(Q.availableRenditions(1920, 1080)).toEqual(ALL);
        expect(Q.availableRenditions(1080, 1350)).toEqual(ALL);
        expect(Q.availableRenditions(1280, 720)).toEqual(['m22', 'm18']);
        expect(Q.availableRenditions(0, 0)).toEqual(ALL);
    });
    test('720p-only upload, fullscreen -> 720p without any switch', () => {
        const r = run(net(), V720, FULL, fast);
        expect(r.picked).toBe('m22');
        expect(r.accepted).toHaveLength(0);
    });
});

describe('fallback order', () => {
    test('from the picked rendition downward, then upward, the original last', () => {
        expect(Q.renditionOrder('m37')).toEqual(['m37', 'm22', 'm18', 'dv']);
        expect(Q.renditionOrder('m22')).toEqual(['m22', 'm18', 'm37', 'dv']);
        expect(Q.renditionOrder('m18')).toEqual(['m18', 'm22', 'm37', 'dv']);
    });
    test('a missing 1080p rendition falls back to 720p and does not touch the network preference', () => {
        const n = net();
        n.report('m22', 1.9, 0);
        const r = run(n, Object.assign({}, L1, { missing: ['m37'] }), FULL, fast, 10);
        expect(r.picked).toBe('m37');
        expect(r.finalRung).toBe('m22');
        expect(r.fallbacks[0].slice(1)).toEqual(['m37', 'm22']);
        expect(r.accepted).toHaveLength(0);
        expect(n.state().holdUntil).toBe(-Infinity);
    });
    test('a missing 360p tile rendition moves up to 720p, not to the original', () => {
        const r = run(net(), Object.assign({}, L1, { missing: ['m18'] }), TILE, fast);
        expect(r.finalRung).toBe('m22');
    });
});

describe('unknown network: conservative start', () => {
    test('fast line, fullscreen -> first video 720p, no switch, no stall', () => {
        const r = run(net(), L1, FULL, fast);
        expect(r.picked).toBe('m22');
        expect(r.accepted).toHaveLength(0);
        expect(r.stallT).toBe(0);
    });
    test('5 Mbit -> 720p, no stall, the next video stays 720p', () => {
        const n = net();
        const a = run(n, L1, FULL, mb(5));
        expect([a.stallT, a.accepted.length]).toEqual([0, 0]);
        const b = run(n, P1, FULL, mb(5), 70);
        expect(b.picked).toBe('m22');
        expect(b.stallT).toBe(0);
    });
    test('2 Mbit -> one drop to 360p, the next video starts 360p', () => {
        const n = net();
        const a = run(n, L1, FULL, mb(2));
        expect(a.accepted).toHaveLength(1);
        expect(a.finalRung).toBe('m18');
        const b = run(n, P1, FULL, mb(2), 70);
        expect(b.picked).toBe('m18');
        expect(b.accepted).toHaveLength(0);
    });
    test('5 s clip at 2 Mbit: too short to be worth a switch, plays through with short stalls', () => {
        const r = run(net(), CLIP, FULL, mb(2));
        expect(r.accepted).toHaveLength(0);
        expect(r.first).toBeLessThan(2.5);
        expect(r.stallT).toBeLessThan(5);
    });
    test('Data Saver -> 360p everywhere, never raised', () => {
        const n = net({ saveData: true });
        n.report('m18', 2, 0);
        expect(run(n, L1, FULL, fast, 1).picked).toBe('m18');
        expect(n.peek(500)).toBe('m18');
    });
});

describe('evidence for 1080p', () => {
    test('consecutive videos on a fast line: 720p, then 1080p, without switches', () => {
        const n = net();
        const picks = [];
        for (let k = 0; k < 4; k++) {
            const r = run(n, k % 2 ? P1 : L1, FULL, fast, 70 * k);
            picks.push(r.picked);
            expect(r.accepted).toHaveLength(0);
        }
        expect(picks).toEqual(['m22', 'm37', 'm37', 'm37']);
    });
    test('10 Mbit: 1080p for a 6.6 Mbit video; a 10.5 Mbit one drops once and the next is 720p again', () => {
        const n = net();
        expect(run(n, L1, FULL, mb(10)).picked).toBe('m22');
        const b = run(n, L1, FULL, mb(10), 70);
        expect([b.picked, b.stallT]).toEqual(['m37', 0]);
        const c = run(n, P1, FULL, mb(10), 140);
        expect(c.picked).toBe('m37');
        expect(c.accepted).toHaveLength(1);
        expect(c.stallT).toBeLessThan(3);
        expect(run(n, L1, FULL, mb(10), 215).picked).toBe('m22');
    });
    test('a small 360p tile video proves nothing about 720p', () => {
        const n = net();
        run(n, L1, TILE, fast);
        expect(run(n, L1, FULL, fast, 70).picked).toBe('m22');
    });
    test('low then high bit rate at 16 Mbit: one drop, no 1080p for the next video', () => {
        const n = net();
        run(n, LO, FULL, mb(16));
        const b = run(n, H1, FULL, mb(16), 45);
        expect(b.picked).toBe('m37');
        expect(b.accepted).toHaveLength(1);
        expect(b.finalRung).toBe('m22');
        const c = run(n, H1, FULL, mb(16), 75);
        expect(c.picked).toBe('m22');
        expect(c.accepted).toHaveLength(0);
    });
    test('1080p that loaded slower than 1.5x real time -> next video 720p', () => {
        const n = net();
        n.report('m22', 1.9, 0);
        expect(n.startVideo(1)).toBe('m37');
        n.report('m37', 1.3, 10);
        expect(n.startVideo(20)).toBe('m22');
    });
    test('evidence older than 2 minutes does not raise the cap', () => {
        const n = net();
        n.report('m22', 1.9, 0);
        expect(n.startVideo(130)).toBe('m22');
        n.report('m22', 1.9, 200);
        expect(n.startVideo(210)).toBe('m37');
    });
    test('a prefetch peek never moves the shared preference', () => {
        const n = net();
        n.report('m22', 1.9, 0);
        const before = JSON.stringify(n.state());
        expect(Q.pickRendition({ available: ALL, need: 1080, network: n, now: 5, quality: 'auto', commit: false })).toBe('m37');
        expect(JSON.stringify(n.state())).toBe(before);
    });
});

describe('deterioration and recovery', () => {
    test('1080p, line drops 20 -> 3 Mbit: one or two drops, the next video does not start 1080p', () => {
        const n = net();
        run(n, L1, FULL, mb(20));
        const a = run(n, P1, FULL, (t) => (t > 80 ? 3 : 20), 70);
        expect(a.picked).toBe('m37');
        expect(a.accepted.length).toBeGreaterThanOrEqual(1);
        expect(a.accepted.length).toBeLessThanOrEqual(2);
        expect(run(n, L1, FULL, mb(3), 150).picked).not.toBe('m37');
    });
    test('deterioration hidden by a full buffer: the next 720p video drops to 360p once', () => {
        const n = net();
        run(n, L1, FULL, mb(5));
        const r = run(n, L1, FULL, mb(1.5), 70);
        expect(r.picked).toBe('m22');
        expect(r.accepted).toHaveLength(1);
        expect(r.finalRung).toBe('m18');
    });
    test('after 1080p evidence on a line that collapses: 1080p -> 720p -> 360p', () => {
        const n = net();
        run(n, L1, FULL, mb(20));
        const r = run(n, L1, FULL, mb(1.5), 70);
        expect(r.picked).toBe('m37');
        expect(r.accepted.map((x) => x[2])).toEqual(['m22', 'm18']);
    });
    test('recovery after 360p: 720p again after the 3 min hold, then 1080p', () => {
        const n = net();
        run(n, L1, FULL, mb(2));
        expect(n.state().cap).toBe('m18');
        expect(run(n, L1, FULL, mb(30), 70).picked).toBe('m18');
        expect(run(n, L1, FULL, mb(30), 200).picked).toBe('m22');
        const c = run(n, L1, FULL, mb(30), 270);
        expect(c.picked).toBe('m37');
        expect(c.accepted).toHaveLength(0);
    });
    test('360p tries 720p after 3 minutes, unless 360p itself loaded slowly', () => {
        const n = net();
        n.lowered('m22', 0);
        expect(n.peek(100)).toBe('m18');
        n.report('m18', 1.2, 170);
        expect(n.peek(181)).toBe('m18');
        n.report('m18', 1.9, 200);
        expect(n.startVideo(210)).toBe('m22');
    });
    test('a dip in the last seconds: no switch', () => {
        expect(run(net(), L1, FULL, (t) => (t > 58 ? 1 : 50)).accepted).toHaveLength(0);
    });
    test('fluctuating 2.5 <-> 6 Mbit at 720p: at most one switch', () => {
        const r = run(net(), L1, FULL, (t) => (Math.floor(t / 5) % 2 ? 2.5 : 6));
        expect(r.accepted.length).toBeLessThanOrEqual(1);
    });
});

describe('not the network', () => {
    function startedMonitor(rung) {
        const n = net();
        const m = Q.createMonitor({ rung, network: n, duration: 60, available: ALL, t: 0 });
        return { n, m };
    }
    test('stall while data arrives faster than real time (decoder, CPU) never lowers quality', () => {
        const { n, m } = startedMonitor('m22');
        m.observe({ t: 0, metadata: true, currentTime: 0, bufferedEnd: 0 });
        m.observe({ t: 0.5, metadata: true, playing: true, currentTime: 0, bufferedEnd: 8 });
        for (let t = 1; t < 15; t += 0.2) {
            expect(m.observe({ t, metadata: true, playing: true, waiting: true, currentTime: 0.1, bufferedEnd: 8 + t })).toBeNull();
        }
        expect(n.state().cap).toBe('m22');
    });
    test('decoder stalls in the model (Linux WebKit start) do not drop quality', () => {
        const r = run(net(), L1, FULL, mb(20), 0, { decoderStalls: [[0.1, 5], [0.2, 4]] });
        expect(r.accepted).toHaveLength(0);
        expect(r.stallT).toBeGreaterThan(5);
    });
    test('a browser waiting with 1.5 s buffered on a slow line (0.6x real time) still drops', () => {
        const { m } = startedMonitor('m22');
        m.observe({ t: 0, metadata: true, currentTime: 0, bufferedEnd: 0 });
        m.observe({ t: 1, metadata: true, playing: true, currentTime: 0, bufferedEnd: 0.6 });
        let req = null;
        for (let t = 2; t < 6 && !req; t += 0.2) {
            req = m.observe({ t, metadata: true, playing: true, waiting: true, currentTime: 0.4, bufferedEnd: 0.6 * t });
        }
        expect(req && req.to).toBe('m18');
    });
    test('after one drop, a stall while data still arrives at 2x real time does not drop again', () => {
        const { m } = startedMonitor('m37');
        m.observe({ t: 0, metadata: true, currentTime: 0, bufferedEnd: 0 });
        m.observe({ t: 0.3, metadata: true, playing: true, currentTime: 0, bufferedEnd: 0.6 });
        let req = null;
        for (let t = 2.2; t < 6 && !req; t += 0.2) {
            req = m.observe({ t, metadata: true, playing: true, waiting: true, currentTime: 0.5, bufferedEnd: 0.6 });
        }
        expect(req.to).toBe('m22');
        m.lowered(req, 4);
        m.observe({ t: 4.5, metadata: true, currentTime: 0.5, bufferedEnd: 0.5 });
        m.observe({ t: 4.8, metadata: true, playing: true, currentTime: 0.5, bufferedEnd: 1.1 });
        for (let t = 5; t < 14; t += 0.2) {
            const b = 0.5 + (t - 4.5) * 2;
            expect(m.observe({ t, metadata: true, playing: true, waiting: true, currentTime: b - 0.3, bufferedEnd: b })).toBeNull();
        }
    });
    test('slow redirect (2.5 s until metadata) on a fast line is not slowness', () => {
        const n = net();
        const r = run(n, L1, FULL, fast, 0, { latency: 2.5 });
        expect(r.accepted).toHaveLength(0);
        expect(n.state().holdUntil).toBe(-Infinity);
    });
    test('server without answers: recovery reloads, the network preference is untouched', () => {
        const n = net();
        const r = run(n, Object.assign({}, L1, { serverDown: [[0, 7]] }), FULL, fast, 0, { play: 15 });
        expect(r.recoveries).toBeGreaterThanOrEqual(1);
        expect(r.accepted).toHaveLength(0);
        expect(n.state().cap).toBe('m22');
        expect(n.state().holdUntil).toBe(-Infinity);
    });
    test('browser stops buffering 20 s ahead: a plateau is not slowness', () => {
        const r = run(net(), L1, FULL, mb(40), 0, { maxAhead: 20 });
        expect(r.accepted).toHaveLength(0);
    });
    test('a display-limited 360p video does not lower the shared preference', () => {
        const n = net();
        run(n, L1, TILE, mb(1.5));
        expect(n.state().cap).toBe('m22');
    });
});

describe('administrator quality', () => {
    test('1080p: fixed even at 3 Mbit, no adaptation', () => {
        const r = run(net(), L1, FULL, mb(3), 0, { quality: '1080p' });
        expect(r.picked).toBe('m37');
        expect(r.accepted).toHaveLength(0);
    });
    test('720p: fixed 720p, also with Data Saver', () => {
        const r = run(net({ saveData: true }), L1, FULL, mb(1), 0, { quality: '720p', play: 10 });
        expect(r.picked).toBe('m22');
        expect(r.accepted).toHaveLength(0);
    });
    test('original: outside the mechanism', () => {
        expect(Q.pickRendition({ quality: 'original', available: ['m37'], network: net(), now: 0, need: 1080 })).toBe('dv');
    });
    test('1080p asked for a 720p upload: 720p', () => {
        expect(Q.pickRendition({ quality: '1080p', available: ['m22', 'm18'], network: net(), now: 0, need: 1080 })).toBe('m22');
    });
});

describe('regressions found by the generated sessions', () => {
    test('a missing 360p after a drop does not start a 720p -> 360p -> 1080p -> 720p loop', () => {
        // seed 20261243: the fallback chain went up to 1080p, the engine dropped again, forever.
        const r = run(net(), Object.assign({}, L1, { duration: 120, missing: ['m18'] }), INLINE, mb(2.5), 0, { play: 40 });
        expect(r.accepted.length).toBeLessThanOrEqual(1);
        expect(r.rungs.length).toBeLessThanOrEqual(4);
        expect(r.rungs.map((x) => x[1])).not.toContain('m37');
        expect(Q.nextRendition('m18', ['m18'])).toBe('m22');
        expect(Q.nextRendition('m22', ['m18', 'm22'])).toBe('m37');
        expect(Q.nextRendition('m37', ['m37', 'm22', 'm18'])).toBe('');
    });
    test('a video fully loaded during a pause is not slow when it waits afterwards', () => {
        // seed 20261693: loaded data / time including the pause looked like a slow line.
        const r = run(net(), Object.assign({}, H1, { bitrate: { m37: 17.5, m22: 3.49, m18: 0.89 } }), INLINE, mb(15), 0,
            { latency: 2.7, play: 15, decoderStalls: [[1.2, 9.2]], pauses: [[3.1, 19.2]] });
        expect(r.accepted).toHaveLength(0);
    });
});

describe('seeking is not loading', () => {
    // A 720p video on a line that loads it at `rate` x real time; at `seekAt` the visitor jumps to `to`.
    function playWithSeek(rate, seekAt, to, end) {
        const n = net();
        n.startVideo(0);
        const m = Q.createMonitor({ rung: 'm22', network: n, duration: 120, available: ALL, t: 0 });
        let req = null;
        m.observe({ t: 0, metadata: true, currentTime: 0, bufferedEnd: 0 });
        for (let t = 0.25; t <= end + 1e-9; t += 0.25) {
            const after = t >= seekAt;
            const ct = after ? to + (t - seekAt) * 0.5 : t * 0.5;
            const be = after ? to + (t - seekAt) * rate : t * rate;
            req = m.observe({ t, metadata: true, playing: true, currentTime: ct, bufferedEnd: Math.max(be, ct), duration: 120 }) || req;
        }
        return { n, m, req, best: m.finish(end) };
    }
    test('a jump from 2 s to 80 s on a 1.2x line is no proof of a fast line: the next video stays 720p', () => {
        const r = playWithSeek(1.2, 2, 80, 6);
        expect(r.best).toBeLessThan(Q.LIMITS.UP_RATE);
        expect(r.n.startVideo(7)).toBe('m22');
    });
    test('loading measured before the jump still counts: a 2x line still earns 1080p for the next video', () => {
        const r = playWithSeek(2, 3, 80, 4);
        expect(r.best).toBeGreaterThanOrEqual(Q.LIMITS.UP_RATE);
        expect(r.best).toBeLessThan(2.5);
        expect(r.n.startVideo(5)).toBe('m37');
    });
    test('a jump back is no slow line: no drop', () => {
        const r = playWithSeek(2, 6, 1, 12);
        expect(r.req).toBeNull();
    });
});
