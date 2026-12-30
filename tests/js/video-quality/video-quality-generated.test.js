import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Q = require('../../../assets/js/video-quality.js');
const { playVideo, seeded } = require('../helpers/video-playback-sim.js');

// Generated page sessions: several videos, one or two albums sharing the network preference,
// random lines, servers, displays and visitor actions. Every session must keep the invariants
// of the adaptive engine. JZSA_VIDEO_SCENARIOS=5000 runs more; a failure prints its seed.
const COUNT = Number(process.env.JZSA_VIDEO_SCENARIOS || 400);
const FIRST_SEED = Number(process.env.JZSA_VIDEO_SEED || 20261227);
const RANK = { m37: 0, m22: 1, m18: 2, dv: 3 };

const BOXES = {
    tile: { boxW: 200, boxH: 150, fit: 'cover' },
    carousel: { boxW: 400, boxH: 300, fit: 'contain' },
    slider: { boxW: 640, boxH: 360, fit: 'contain' },
    lightbox: { boxW: 1200, boxH: 800, fit: 'contain' },
    fullscreen: { boxW: 1920, boxH: 1080, fit: 'contain' },
    phone: { boxW: 390, boxH: 844, fit: 'contain' },
};

function scenario(seed) {
    const r = seeded(seed);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const between = (a, b) => a + r() * (b - a);
    const base = pick([0.8, 1.5, 2, 3, 5, 7, 10, 15, 25, 70]);
    const kind = pick(['constant', 'constant', 'drop', 'outage', 'recover', 'fluctuate']);
    const at = between(5, 60);
    const low = between(0.3, 3);
    const period = between(3, 15);
    const profile = { kind, base, at: +at.toFixed(1), low: +low.toFixed(2), period: +period.toFixed(1) };
    const albums = [pick(Object.keys(BOXES)), pick(Object.keys(BOXES))];
    const dpr = pick([1, 2, 3]);
    const videos = [];
    let t = 0;
    const n = 1 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
        const portrait = r() < 0.3;
        const full = r() < 0.75;
        const short = full ? 1080 : 720;
        const long = Math.round(short * 16 / 9);
        const v = {
            duration: +pick([4, 12, 25, 63, 120]).toFixed(1),
            w: portrait ? short : long, h: portrait ? long : short,
            bitrate: { m37: full ? +between(2, 18).toFixed(1) : 0, m22: +between(3.1, 3.6).toFixed(2), m18: +between(0.75, 0.9).toFixed(2) },
        };
        if (!full) delete v.bitrate.m37;
        if (r() < 0.1) v.missing = [pick(full ? ['m37', 'm22', 'm18'] : ['m22', 'm18'])];
        if (r() < 0.08) v.serverDown = [[t, t + between(1, 12)]];
        const album = Math.floor(r() * 2);
        const extra = {
            quality: r() < 0.1 ? pick(['720p', '1080p']) : 'auto',
            latency: +between(0.1, 3).toFixed(2),
            maxAhead: pick([20, 60]),
            play: +Math.min(v.duration, pick([5, 15, 40, 200])).toFixed(1),
        };
        if (r() < 0.15) extra.decoderStalls = [[+between(0, 2).toFixed(1), +between(1, 10).toFixed(1)]];
        if (r() < 0.15) extra.pauses = [[+between(1, 10).toFixed(1), +between(1, 20).toFixed(1)]];
        if (r() < 0.1) extra.seeks = [[+between(1, 10).toFixed(1), +between(0, v.duration).toFixed(1)]];
        videos.push({ video: v, album, extra, t0: +t.toFixed(1) });
        t += extra.play + between(1, 200);
    }
    return { seed, profile, albums, dpr, saveData: r() < 0.05, videos };
}

function bandwidth(p) {
    return (t) => {
        switch (p.kind) {
            case 'drop': return t < p.at ? p.base : p.low;
            case 'outage': return t >= p.at && t < p.at + p.period ? 0 : p.base;
            case 'recover': return t < p.at ? p.low : p.base;
            case 'fluctuate': return Math.floor(t / p.period) % 2 ? p.low : p.base;
            default: return p.base;
        }
    };
}

function runScenario(s) {
    const network = Q.createNetworkPreference({ saveData: s.saveData });
    const bw = bandwidth(s.profile);
    const results = [];
    for (const item of s.videos) {
        const box = Object.assign({ dpr: s.dpr }, BOXES[s.albums[item.album]]);
        const rec = playVideo(Object.assign({ network, video: item.video, box, bw, t0: item.t0 }, item.extra));
        results.push({ item, box, rec });
    }
    return results;
}

function describeFailure(s, results, message) {
    const lines = [message, 'seed ' + s.seed + ' (JZSA_VIDEO_SEED=' + s.seed + ' JZSA_VIDEO_SCENARIOS=1)', JSON.stringify(s.profile)];
    results.forEach(({ item, box, rec }, i) => {
        lines.push('video ' + i + ' t0=' + item.t0 + ' ' + JSON.stringify(item.video) + ' box ' + JSON.stringify(box) + ' ' + JSON.stringify(item.extra));
        lines.push('  picked ' + rec.picked + ' rungs ' + JSON.stringify(rec.rungs) + ' requests ' + JSON.stringify(rec.requests) +
            ' fallbacks ' + JSON.stringify(rec.fallbacks) + ' stall ' + rec.stallT + ' first ' + rec.first + ' failed ' + rec.failed);
        lines.push('  network ' + JSON.stringify(rec.netBefore) + ' -> ' + JSON.stringify(rec.netAfter));
    });
    return lines.join('\n');
}

function check(s) {
    const results = runScenario(s);
    const fail = (message) => { throw new Error(describeFailure(s, results, message)); };
    let failed1080At = null;
    results.forEach(({ item, rec }, i) => {
        const v = item.video;
        const auto = item.extra.quality === 'auto';
        const rungs = Object.keys(v.bitrate).length;
        // Never upward while a video plays.
        if (rec.upDuringPlay) fail('video ' + i + ': upward request during playback');
        for (const [, from, to] of rec.accepted) {
            if (RANK[to] <= RANK[from]) fail('video ' + i + ': switch not downward ' + from + ' -> ' + to);
        }
        // No switching loop: at most one drop per step down, and a bounded number of loads.
        if (rec.accepted.length > rungs - 1) fail('video ' + i + ': ' + rec.accepted.length + ' drops');
        if (rec.rungs.length > 1 + (rungs - 1) + rungs + 2) fail('video ' + i + ': too many loads');
        // Only an accepted drop teaches the network preference that the line is slow.
        if (rec.accepted.length === 0 && rec.netAfter.holdUntil !== rec.netBefore.holdUntil) {
            fail('video ' + i + ': network lowered without a drop (missing rendition, server, decoder or display)');
        }
        // Administrator quality and Data Saver.
        if (!auto) {
            const wanted = item.extra.quality === '1080p' && v.bitrate.m37 ? 'm37' : 'm22';
            if (rec.picked !== wanted) fail('video ' + i + ': admin ' + item.extra.quality + ' picked ' + rec.picked);
            if (rec.requests.length) fail('video ' + i + ': admin quality adapted');
        } else if (s.saveData && rec.picked !== 'm18') {
            fail('video ' + i + ': Data Saver picked ' + rec.picked);
        }
        // A failed 1080p is not tried again within the hold.
        if (auto && failed1080At !== null && rec.picked === 'm37' && item.t0 - failed1080At < Q.LIMITS.HOLD_S) {
            fail('video ' + i + ': 1080p again ' + (item.t0 - failed1080At).toFixed(0) + ' s after it failed');
        }
        if (rec.accepted.some((x) => x[1] === 'm37')) failed1080At = item.t0 + rec.accepted.find((x) => x[1] === 'm37')[0];
        // The position survives a source change.
        for (const p of rec.positions) {
            if (p[0] === 'lower' && p[2] < p[1] - 0.15) fail('video ' + i + ': position went back ' + p[1] + ' -> ' + p[2]);
        }
        // A drop needs a line that really was slower than the rendition.
        for (const [at, from] of rec.accepted) {
            const t = item.t0 + at;
            let slowest = Infinity;
            for (let x = Math.max(item.t0, t - 6); x <= t; x += 0.1) slowest = Math.min(slowest, bandwidth(s.profile)(x));
            if (slowest >= v.bitrate[from] * 1.05) fail('video ' + i + ': drop from ' + from + ' on a ' + slowest.toFixed(1) + ' Mbit line');
        }
    });
    return results;
}

describe('adaptive engine invariants over generated page sessions', () => {
    test(COUNT + ' sessions from seed ' + FIRST_SEED, () => {
        let videos = 0, drops = 0;
        for (let k = 0; k < COUNT; k++) {
            const results = check(scenario(FIRST_SEED + k));
            videos += results.length;
            drops += results.reduce((a, x) => a + x.rec.accepted.length, 0);
        }
        expect(videos).toBeGreaterThan(COUNT);
        expect(drops).toBeGreaterThan(0); // the generator does reach slow lines
    });

    test('smooth where the line is comfortably faster than the picked rendition', () => {
        for (let k = 0; k < COUNT; k++) {
            const s = scenario(FIRST_SEED + 100000 + k);
            s.profile.kind = 'constant';
            const results = runScenario(s);
            results.forEach(({ item, rec }, i) => {
                const steady = !item.video.missing && !item.video.serverDown && !item.extra.decoderStalls && !item.extra.seeks;
                const rate = item.video.bitrate[rec.picked];
                if (steady && rate && s.profile.base >= rate * 1.3 && rec.stallT > 0) {
                    throw new Error(describeFailure(s, results, 'video ' + i + ': ' + rec.stallT + ' s stall on a line 1.3x its bit rate'));
                }
            });
        }
    });
});
