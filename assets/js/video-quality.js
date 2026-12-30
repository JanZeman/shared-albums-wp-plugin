/**
 * Quality of Google videos, one player and one stream (the adaptive engine).
 *
 * Pure decisions only: no DOM, no timers, no source changes. The player asks which rendition
 * to load and reports what it observes; changing the source, retrying and recovering stay with
 * the player. Two independent inputs decide the rendition of a starting video:
 * - what the display needs: the short side the video really occupies, in device pixels;
 * - what the network allows: one preference shared by every album on the page, kept in page
 *   memory only.
 * Quality only ever goes down while a video plays. A later video may start higher.
 *
 * Google sends every rendition at about twice real time, whatever the line, so a loading rate
 * proves only "line >= rate x bit rate of that rendition". Fast 720p cannot prove a line fast
 * enough for every 1080p video; the step to 1080p stays a bet that is undone quickly.
 */
(function (root, factory) {
    'use strict';
    var api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.JZSAVideoQuality = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // From high to low. upTo: largest on-screen short side (device pixels) where the rendition
    // still looks right. Checked on a soft phone clip and a detailed 8K clip: 360p (0.8 Mbit/s)
    // smears detail above ~300 px, 720p (3.4 Mbit/s) is visibly softer than 1080p above ~450 px.
    var RUNGS = [
        { id: 'm37', upTo: Infinity },
        { id: 'm22', upTo: 450 },
        { id: 'm18', upTo: 300 }
    ];

    var LIMITS = {
        DPR_CAP: 2,             // more device pixels than 2x add no visible detail for video
        START_CAP: 'm22',       // unknown network: 720p
        UP_RATE: 1.7,           // 720p loaded at Google's full pace (line >= ~6 Mbit/s): the next video may try 1080p
        KEEP_1080_RATE: 1.5,    // 1080p that loaded slower than this: the next video goes back to 720p
        EVIDENCE_S: 120,        // older measurements do not count
        HOLD_S: 180,            // after a drop: no step up for this long; then 360p tries 720p once
        RATE_WINDOW_S: 2,       // shortest time a loading rate is measured over
        STARTUP_SLOW_S: 3,      // metadata there, but nothing playable this long after it
        STALL_S: 1.0,           // one stall longer than this ...
        STALLS_IN_WINDOW: 2,    // ... or this many stalls ...
        STALL_WINDOW_S: 30,     // ... within this window
        NET_RATE: 1.0,          // ... count only while data arrives slower than real time (else: decoder, CPU)
        STARVED_AHEAD_S: 2.5,   // ... and little is buffered (browsers wait with 0.8-1.7 s still there)
        SECOND_DROP_RATE: 0.8,  // a further drop in the same video only below this
        NEAR_END_S: 8,          // no drop this close to the end ...
        HOPELESS_RATE: 0.5,     // ... unless data arrives slower than this
        NO_DATA_START_S: 10     // a start that has had no data at all this long tries the lower rendition
    };

    var ADAPTIVE = 'auto';

    function rungIndex(id) {
        for (var i = 0; i < RUNGS.length; i++) {
            if (RUNGS[i].id === id) {
                return i;
            }
        }
        return -1;
    }

    function finiteAbove(value, min) {
        return typeof value === 'number' && isFinite(value) && value > min;
    }

    /**
     * Short side in device pixels that the video really occupies on screen. box: { boxW, boxH
     * (CSS px), dpr, videoW, videoH, fit: 'contain'|'cover' }. Unknown sizes: Infinity (no limit).
     */
    function displayNeed(box) {
        if (!box || !finiteAbove(box.videoW, 0) || !finiteAbove(box.videoH, 0) ||
            !finiteAbove(box.boxW, 0) || !finiteAbove(box.boxH, 0)) {
            return Infinity;
        }
        var dpr = Math.min(finiteAbove(box.dpr, 0) ? box.dpr : 1, LIMITS.DPR_CAP);
        var sx = box.boxW / box.videoW;
        var sy = box.boxH / box.videoH;
        var scale = box.fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
        return Math.min(box.videoW, box.videoH) * scale * dpr;
    }

    /** Renditions Google makes for a video of this size (unknown size: all of them). */
    function availableRenditions(width, height) {
        if (!finiteAbove(width, 0) || !finiteAbove(height, 0)) {
            return ['m37', 'm22', 'm18'];
        }
        return Math.min(width, height) >= 1080 ? ['m37', 'm22', 'm18'] : ['m22', 'm18'];
    }

    /** Lowest rendition that still looks right at this size, from those the video has. */
    function displayRung(available, need) {
        var pick = null;
        for (var i = 0; i < RUNGS.length; i++) {
            if (available.indexOf(RUNGS[i].id) !== -1 && (pick === null || RUNGS[i].upTo >= need)) {
                pick = RUNGS[i].id;
            }
        }
        return pick;
    }

    /**
     * Order in which renditions are tried when one does not load: the picked one, then lower
     * ones, then higher ones, then the original, as the 720p-first order has always ended.
     */
    function renditionOrder(picked) {
        var start = Math.max(0, rungIndex(picked));
        var order = [];
        var i;
        for (i = start; i < RUNGS.length; i++) {
            order.push(RUNGS[i].id);
        }
        for (i = start - 1; i >= 0; i--) {
            order.push(RUNGS[i].id);
        }
        order.push('dv');
        return order;
    }

    /**
     * Rendition to try after `failed` did not load: the nearest one below, else the nearest one
     * above, never one that already failed for this video. '' when only the original is left.
     */
    function nextRendition(failed, unavailable) {
        var order = renditionOrder(failed);
        for (var i = 1; i < order.length; i++) {
            if (order[i] !== 'dv' && (!unavailable || unavailable.indexOf(order[i]) === -1)) {
                return order[i];
            }
        }
        return '';
    }

    /**
     * What the network allows, shared by every album on the page. Changes only through
     * lowered() (a video stalled for lack of data), report() (a loading rate) and the step
     * startVideo() takes when a video starts.
     */
    function createNetworkPreference(options) {
        var saveData = !!(options && options.saveData);
        var cap = saveData ? 'm18' : LIMITS.START_CAP;
        var holdUntil = -Infinity;
        var evidence = null;

        function next(now) {
            if (saveData) {
                return cap;
            }
            var e = evidence && now - evidence.at <= LIMITS.EVIDENCE_S && evidence.rung === cap ? evidence : null;
            if (cap === 'm37' && e && e.rate < LIMITS.KEEP_1080_RATE) {
                return 'm22';
            }
            if (cap === 'm22' && now >= holdUntil && e && e.rate >= LIMITS.UP_RATE) {
                return 'm37';
            }
            // 360p cannot prove 720p: after the hold, 720p is tried once unless 360p itself loaded slowly.
            if (cap === 'm18' && now >= holdUntil && !(e && e.rate < LIMITS.UP_RATE)) {
                return 'm22';
            }
            return cap;
        }

        return {
            saveData: saveData,
            /** The cap a video starting now would get, without changing anything (prefetch). */
            peek: function (now) {
                return next(now);
            },
            /** A video starts: the cap may move one step, from fresh evidence only. */
            startVideo: function (now) {
                var moved = next(now);
                if (moved !== cap) {
                    cap = moved;
                    evidence = null;
                }
                return cap;
            },
            /** A video stalled for lack of data while playing this rendition. */
            lowered: function (rung, now) {
                var i = Math.min(Math.max(rungIndex(rung), 0) + 1, RUNGS.length - 1);
                if (i > rungIndex(cap)) {
                    cap = RUNGS[i].id;
                }
                holdUntil = now + LIMITS.HOLD_S;
                evidence = null;
            },
            /** rate: seconds of video loaded per second while this rendition loaded. */
            report: function (rung, rate, now) {
                if (typeof rate === 'number' && isFinite(rate) && rate >= 0 && rungIndex(rung) !== -1) {
                    evidence = { rung: rung, rate: rate, at: now };
                }
            },
            state: function () {
                return { cap: cap, holdUntil: holdUntil, evidence: evidence, saveData: saveData };
            }
        };
    }

    /**
     * Rendition for a video. o: { available, need, network, now, quality, commit }. Only
     * quality "auto" adapts; "720p", "1080p" and "original" are the administrator's choice.
     * commit false (prefetch) asks without moving the shared preference.
     */
    function pickRendition(o) {
        var available = o.available && o.available.length ? o.available : ['m37', 'm22', 'm18'];
        if (o.quality === 'original') {
            return 'dv';
        }
        if (o.quality === '1080p' || o.quality === '720p') {
            var wanted = o.quality === '1080p' ? 'm37' : 'm22';
            return available.indexOf(wanted) !== -1 ? wanted : available[0];
        }
        var cap = o.commit === false ? o.network.peek(o.now) : o.network.startVideo(o.now);
        var i = Math.max(rungIndex(displayRung(available, o.need)), rungIndex(cap));
        while (i < RUNGS.length && available.indexOf(RUNGS[i].id) === -1) {
            i++;
        }
        return i < RUNGS.length ? RUNGS[i].id : available[available.length - 1];
    }

    /**
     * Watches one video from start to end. The player feeds it:
     * - loadStarted(rung, t): any new load (start, a drop, a rendition fallback, a recovery);
     * - observe(sample): sample = { t, metadata, playing, waiting, currentTime, bufferedEnd };
     *   metadata: the current load has its metadata; playing: it has played since it started.
     *   Returns null, or { type: 'lower', from, to, reason, at } as a request to the player;
     * - lowered(request, t): the player has accepted that request and is loading it;
     * - unavailable(rung): the rendition answered 404 for this video;
     * - finish(t): reports the loading rate to the shared preference, returns it.
     * Only lower() teaches the shared preference that the network is slow: a missing
     * rendition, a server failure or a decoder stall never does.
     */
    function createMonitor(o) {
        var network = o.network;
        var available = (o.available && o.available.length ? o.available : ['m37', 'm22', 'm18']).slice();
        var duration = finiteAbove(o.duration, 0) ? o.duration : 0;
        var rung = o.rung;
        var drops = 0;
        var load = null;
        var best = null;
        var bestRung = null;

        function freshLoad(t) {
            return { start: t, meta: null, b0: 0, waitSince: null, stalls: [], grow: null, played: false, at: null };
        }

        function lowerThan(id) {
            for (var i = rungIndex(id) + 1; i < RUNGS.length; i++) {
                if (available.indexOf(RUNGS[i].id) !== -1) {
                    return RUNGS[i].id;
                }
            }
            return null;
        }

        function measure(t, buffered) {
            var g = load && load.grow;
            if (!g || t - g.t < LIMITS.RATE_WINDOW_S) {
                return;
            }
            var rate = (buffered - g.b) / (t - g.t);
            if (rate >= 0 && (best === null || bestRung !== rung || rate > best)) {
                best = rate;
                bestRung = rung;
            }
        }

        var monitor = {
            rung: function () { return rung; },
            drops: function () { return drops; },
            /** This video has no such rendition (404): never ask for it again. Not the network's fault. */
            unavailable: function (id) {
                var i = available.indexOf(id);
                if (i !== -1) {
                    available.splice(i, 1);
                }
            },
            available: function () { return available.slice(); },
            loadStarted: function (newRung, t) {
                if (rungIndex(newRung) !== -1) {
                    rung = newRung;
                } else {
                    rung = null; // the original or something unknown: not ours to judge
                }
                load = freshLoad(t);
            },
            observe: function (s) {
                if (!load || rung === null) {
                    return null;
                }
                var buffered = typeof s.bufferedEnd === 'number' && isFinite(s.bufferedEnd) ? s.bufferedEnd : null;
                if (!s.metadata) {
                    // Nothing at all for this long before the first frame: try the lower one (a
                    // server that does not answer at all is the recovery's, at its start limit).
                    return !load.played && s.t - load.start >= LIMITS.NO_DATA_START_S ? request('no-data-start', s) : null;
                }
                if (load.meta === null) {
                    load.meta = s.t;
                    load.b0 = buffered === null ? (s.currentTime || 0) : buffered;
                    load.grow = { t: s.t, b: load.b0, last: load.b0, lastT: null };
                }
                // A seek moves the buffered end without any loading: keep what was measured up to
                // here and measure afresh from the new position.
                var now = s.currentTime || 0;
                if (load.at && (now < load.at.v - 0.5 || now > load.at.v + (s.t - load.at.t) + 1)) {
                    if (load.grow.lastT !== null) {
                        measure(load.grow.lastT, load.grow.last);
                    }
                    load.meta = s.t;
                    load.b0 = buffered === null ? now : buffered;
                    load.grow = { t: s.t, b: load.b0, last: load.b0, lastT: null };
                    load.waitSince = null;
                }
                load.at = { v: now, t: s.t };
                if (s.playing) {
                    load.played = true;
                }
                // Loading rate while the buffer grows. A pause in growth is the browser's own
                // choice and ends a measuring window.
                if (buffered !== null) {
                    var g = load.grow;
                    if (buffered > g.last + 0.01) {
                        g.last = buffered;
                        g.lastT = s.t;
                    } else if (g.lastT !== null && s.t - g.lastT > 1) {
                        measure(g.lastT, g.last);
                        load.grow = { t: s.t, b: buffered, last: buffered, lastT: null };
                    }
                    if (s.fullyBuffered && load.grow.lastT !== null) {
                        // Loaded completely within a window: loaded / window is a safe lower bound.
                        if (load.grow.lastT - load.grow.t < LIMITS.RATE_WINDOW_S) {
                            load.grow.t = load.grow.lastT - LIMITS.RATE_WINDOW_S;
                        }
                        measure(load.grow.lastT, load.grow.last);
                    }
                }
                var span = s.t - load.meta;
                var arrival = span >= LIMITS.RATE_WINDOW_S && buffered !== null ? (buffered - load.b0) / span : null;
                var ahead = buffered === null ? 0 : buffered - (s.currentTime || 0);
                var slow = arrival !== null && arrival < (drops ? LIMITS.SECOND_DROP_RATE : LIMITS.NET_RATE) &&
                    !s.fullyBuffered && ahead < LIMITS.STARVED_AHEAD_S;
                var length = finiteAbove(s.duration, 0) ? s.duration : duration;
                var left = length ? length - (s.currentTime || 0) : Infinity;
                var worthIt = left > LIMITS.NEAR_END_S || (arrival !== null && arrival < LIMITS.HOPELESS_RATE);
                if (!load.played) {
                    if (span > LIMITS.STARTUP_SLOW_S && slow && worthIt) {
                        return request('slow-start', s);
                    }
                    return null;
                }
                if (s.waiting) {
                    if (load.waitSince === null) {
                        load.waitSince = s.t;
                        load.stalls.push(s.t);
                    }
                    load.stalls = load.stalls.filter(function (x) { return s.t - x <= LIMITS.STALL_WINDOW_S; });
                    var stalled = s.t - load.waitSince > LIMITS.STALL_S || load.stalls.length >= LIMITS.STALLS_IN_WINDOW;
                    if (slow && worthIt && stalled) {
                        return request('stall', s);
                    }
                } else {
                    load.waitSince = null;
                }
                return null;
            },
            lowered: function (req, t) {
                drops++;
                network.lowered(req.from, t);
                monitor.loadStarted(req.to, t);
                best = null;
                bestRung = null;
            },
            finish: function (t) {
                if (load && load.grow && load.grow.lastT !== null) {
                    measure(load.grow.lastT, load.grow.last);
                }
                if (best !== null && bestRung !== null) {
                    network.report(bestRung, best, t);
                }
                return best;
            }
        };

        function request(reason, s) {
            var to = lowerThan(rung);
            if (!to) {
                return null;
            }
            return { type: 'lower', from: rung, to: to, reason: reason, at: s.currentTime || 0 };
        }

        monitor.loadStarted(rung, o.t || 0);
        return monitor;
    }

    return {
        RUNGS: RUNGS,
        LIMITS: LIMITS,
        ADAPTIVE: ADAPTIVE,
        displayNeed: displayNeed,
        displayRung: displayRung,
        availableRenditions: availableRenditions,
        renditionOrder: renditionOrder,
        nextRendition: nextRendition,
        createNetworkPreference: createNetworkPreference,
        pickRendition: pickRendition,
        createMonitor: createMonitor
    };
}));
