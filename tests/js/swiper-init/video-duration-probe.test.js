import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

// Lengths are read from the video only on classic iCloud links, where the album
// data has none: one at a time, with a time limit, and never twice.
const CLASSIC = 'https://www.icloud.com/sharedalbum/#B0aTestAlbum';

function setup() {
    const probes = [];
    const document = {
        createElement: () => {
            const probe = {
                removed: 0,
                loads: 0,
                removeAttribute(name) { if (name === 'src') { this.src = ''; this.removed += 1; } },
                load() { this.loads += 1; },
            };
            probes.push(probe);
            return probe;
        },
    };
    const durationCache = {};
    const applyDurationLabels = vi.fn();
    const helpers = loadHelpers(
        ['formatDurationText', 'queueDurationProbe', 'probeNextDuration'],
        { document, durationCache, durationQueue: [], durationTried: {}, durationProbing: false, applyDurationLabels },
        ['DURATION_PROBE_TIMEOUT_MS', 'CLASSIC_ICLOUD_ALBUM_PATTERN'],
    );
    const video = (albumUrl) => ({ closest: () => ({ getAttribute: () => albumUrl }) });
    const probe = (src, albumUrl = CLASSIC) => {
        helpers.queueDurationProbe(video(albumUrl), src);
        helpers.probeNextDuration();
    };
    return { probes, durationCache, applyDurationLabels, probe };
}

describe('video duration probe', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    test.each([
        'https://photos.google.com/share/AF1QipX?key=y',
        'https://photos.app.goo.gl/abc',
        'https://photos.icloud.com/shared/album/00cEia2cjYMKOziKR1LDIzXIA',
    ])('never probes %s', (albumUrl) => {
        const { probes, probe } = setup();
        probe('v1', albumUrl);
        expect(probes).toHaveLength(0);
    });

    test('probes one video at a time and shows its length', () => {
        const { probes, probe, durationCache, applyDurationLabels } = setup();
        probe('v1');
        probe('v2');
        expect(probes).toHaveLength(1);

        probes[0].duration = 75.4;
        probes[0].onloadedmetadata();

        expect(durationCache.v1).toBe('1:15');
        expect(applyDurationLabels).toHaveBeenCalled();
        expect(probes).toHaveLength(2);
        expect(probes[1].src).toBe('v2');
    });

    test('stops the download after 20 seconds and goes on with the next video', () => {
        const { probes, probe } = setup();
        probe('v1');
        probe('v2');

        vi.advanceTimersByTime(19999);
        expect(probes).toHaveLength(1);
        vi.advanceTimersByTime(1);

        expect(probes[0].removed).toBe(1);
        expect(probes[0].loads).toBe(1);
        expect(probes[1].src).toBe('v2');
    });

    test('does not try a failed or timed-out video again', () => {
        const { probes, probe } = setup();
        probe('v1');
        probes[0].onerror();
        probe('v2');
        vi.advanceTimersByTime(20000);

        // Fullscreen and lightbox ask for the same videos again.
        probe('v1');
        probe('v2');

        expect(probes).toHaveLength(2);
    });
});
