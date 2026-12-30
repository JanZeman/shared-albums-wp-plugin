// Deterministic model of one page playing Google videos with the adaptive engine (test only).
//
// It models what matters for quality decisions, not a browser: Google sends a rendition at
// most PACE x real time, the line limits it further, a new load takes `latency` seconds until
// metadata, playback waits when the buffer runs out and resumes with 1 s ahead. The player
// side follows the production split of responsibilities: the engine (video-quality.js) only
// decides; source changes, rendition fallbacks and recoveries belong to the player model below.
const Q = require('../../../assets/js/video-quality.js');

const DT = 0.1;
const PACE = 2;

/** Small seeded random generator (mulberry32), so a failing scenario can be replayed. */
function seeded(seed) {
    let a = seed >>> 0;
    return function random() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Play one video. o: {
 *   network (shared preference), t0, video: { duration, w, h, bitrate: {m37,m22,m18},
 *   missing: [rungs answering 404], serverDown: [[from, to] page times without answers] },
 *   box: { boxW, boxH, dpr, fit }, bw: t => Mbit/s, latency, maxAhead, quality, play (seconds),
 *   decoderStalls: [[mediaTime, seconds]], pauses: [[t from start, seconds]],
 *   seeks: [[t from start, to position]], resize: [[t from start, box]], prefetched: rung or null }
 * Returns a record with a timeline and every decision for diagnostics.
 */
function playVideo(o) {
    const v = o.video;
    const latency = o.latency ?? 0.8;
    const maxAhead = o.maxAhead ?? 60;
    const playFor = Math.min(o.play ?? v.duration, v.duration);
    const quality = o.quality || 'auto';
    const available = v.available || Q.availableRenditions(v.w, v.h);
    const need = Q.displayNeed(Object.assign({ videoW: v.w, videoH: v.h }, o.box));
    const t0 = o.t0 || 0;
    const rec = {
        picked: null, rungs: [], requests: [], accepted: [], fallbacks: [], recoveries: 0, failed: false,
        stallT: 0, stalls: 0, first: null, pos: 0, end: t0, decodedStreams: 1, maxStreams: 1, positions: [],
        netBefore: o.network.state(), netAfter: null, upDuringPlay: false, timeline: []
    };

    let rung = Q.pickRendition({ available, need, network: o.network, now: t0, quality, commit: true });
    rec.picked = rung;
    const unavailable = [];
    const monitor = quality === 'auto' ? Q.createMonitor({ rung, network: o.network, duration: v.duration, available, t: t0 }) : null;

    let t = t0, loadAt = t0, meta = false, buf = 0, pos = 0, playingSinceLoad = false, waiting = false;
    let lastGood = 0, healAttempts = 0, healing = false, startedAt = t0, paused = false, pausedUntil = null;
    let decoderUntil = null;
    const decoder = (o.decoderStalls || []).map(x => ({ at: x[0], len: x[1], done: false }));
    const pauses = (o.pauses || []).map(x => ({ at: x[0], len: x[1], done: false }));
    const seeks = (o.seeks || []).map(x => ({ at: x[0], to: x[1], done: false }));
    const end = t0 + playFor + 120;
    const isDown = time => (v.serverDown || []).some(([a, b]) => time >= a && time < b);
    const rank = id => ['m37', 'm22', 'm18', 'dv'].indexOf(id);

    function startLoad(newRung, reason) {
        // The player's single path for every source change: keeps position and play intent.
        rung = newRung;
        loadAt = t;
        meta = false;
        buf = pos;
        waiting = false;
        playingSinceLoad = false;
        rec.rungs.push([+(t - t0).toFixed(1), rung, reason]);
        if (monitor) monitor.loadStarted(rung, t);
    }

    rec.rungs.push([0, rung, 'start']);
    while (t < end && pos < playFor - 0.05 && !rec.failed) {
        t = +(t + DT).toFixed(3);
        const rel = t - t0;
        // Visitor actions.
        for (const p of pauses) if (!p.done && rel >= p.at) { p.done = true; paused = true; pausedUntil = t + p.len; }
        if (paused && t >= pausedUntil) paused = false;
        for (const s of seeks) if (!s.done && rel >= s.at) {
            s.done = true; pos = Math.min(Math.max(0, s.to), v.duration - 0.1);
            if (!(pos <= buf && pos >= buf - maxAhead)) { buf = pos; }
            rec.positions.push(['seek', pos]);
        }
        if (o.resize) for (const r of o.resize) if (!r.done && rel >= r[0]) { r.done = true; }

        // Network and server.
        const missing = rung !== 'dv' && (v.missing || []).includes(rung);
        if (!meta && !missing && !isDown(t) && t - loadAt >= latency) {
            meta = true;
        }
        if (missing && t - loadAt >= 0.3) {
            // 404: the fallback chain moves on; the network is not to blame.
            let next;
            if (monitor) {
                monitor.unavailable(rung);
                unavailable.push(rung);
                next = Q.nextRendition(rung, unavailable);
            } else {
                const legacy = quality === '1080p' ? ['m37', 'm22', 'm18'] : ['m22', 'm37', 'm18'];
                next = legacy[legacy.indexOf(rung) + 1] || '';
            }
            rec.fallbacks.push([+(rel).toFixed(1), rung, next]);
            if (!next) { rec.failed = true; break; }
            startLoad(next, 'missing');
            continue;
        }
        if (meta && buf - pos < maxAhead && buf < v.duration && !isDown(t)) {
            const bitrate = rung === 'dv' ? v.bitrate.m37 * 10 : v.bitrate[rung];
            buf = Math.min(v.duration, buf + Math.min(o.bw(t) / bitrate, PACE) * DT);
        }
        // Recovery owns loads that get no answer: watchdog after 5 s, two attempts, then failure.
        if (!meta && t - loadAt >= 5) {
            if (healAttempts >= 2) { rec.failed = true; break; }
            healAttempts++;
            rec.recoveries++;
            healing = true;
            startLoad(rung, 'recovery');
            continue;
        }
        // Playback.
        if (decoderUntil === null) {
            for (const d of decoder) if (!d.done && pos >= d.at) { d.done = true; decoderUntil = t + d.len; }
        }
        const decoderStall = decoderUntil !== null && t < decoderUntil;
        if (decoderUntil !== null && t >= decoderUntil) decoderUntil = null;
        if (meta && !paused) {
            if (!playingSinceLoad && buf - pos >= 0.5) {
                playingSinceLoad = true;
                healing = false;
                healAttempts = 0;
                if (rec.first === null) rec.first = +(t - startedAt).toFixed(2);
            }
            if (playingSinceLoad) {
                if (!waiting && decoderStall) { waiting = true; rec.stalls++; }
                else if (waiting && !decoderStall && (buf - pos >= 1 || buf >= v.duration)) waiting = false;
                if (!waiting) {
                    pos = Math.min(buf, pos + DT);
                    lastGood = pos;
                    if (buf - pos <= 0.001 && buf < v.duration) { waiting = true; rec.stalls++; }
                } else {
                    rec.stallT += DT;
                }
            } else if (rec.first !== null) {
                rec.stallT += DT;
            }
        } else if (!paused && rec.first !== null) {
            rec.stallT += DT;
        }

        if (monitor) {
            const sample = {
                t, metadata: meta, playing: playingSinceLoad, waiting: waiting && !paused,
                currentTime: pos, bufferedEnd: meta ? buf : null, fullyBuffered: buf >= v.duration - 0.01
            };
            const req = monitor.observe(sample);
            if (req) {
                rec.requests.push([+(rel).toFixed(1), req.from, req.to, req.reason]);
                // The player accepts only while it owns an active, not recovering playback.
                if (!healing && !paused) {
                    if (rank(req.to) <= rank(rung)) rec.upDuringPlay = true;
                    rec.accepted.push([+(rel).toFixed(1), req.from, req.to, req.reason]);
                    monitor.lowered(req, t);
                    const before = pos;
                    const at = req.at;
                    startLoad(req.to, 'lower');
                    pos = at;
                    buf = at;
                    rec.positions.push(['lower', before, at]);
                }
            }
        }
        if (o.trace) rec.timeline.push([+(rel).toFixed(1), rung, +pos.toFixed(2), +buf.toFixed(2), meta ? 1 : 0, waiting ? 1 : 0]);
    }
    if (monitor) monitor.finish(t);
    rec.stallT = +rec.stallT.toFixed(1);
    rec.pos = +pos.toFixed(1);
    rec.end = t;
    rec.finalRung = rung;
    rec.netAfter = o.network.state();
    return rec;
}

module.exports = { playVideo, seeded, PACE };
