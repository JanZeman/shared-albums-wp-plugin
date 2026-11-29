import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const STABLE = 'https://example.com/?jzsa_media=1&album=' + encodeURIComponent('https://photos.icloud.com/shared/album/ABC') + '&id=P1&r=JPEGThumb';
const FILE = 'https://example.com/wp-content/uploads/jzsa-thumbnails/abc/P1.jpg';

// Tiles from stored thumbnail files load at once, even while the gallery still
// waits for Apple's direct URLs; iCloud tiles keep waiting.
function setup(deferred) {
    const { galleryThumbSrcAttr, galleryTileFallbackAttr } = loadHelpers(
        ['parseStableMediaUrl', 'directMediaUrl', 'galleryThumbSrcAttr', 'galleryTileFallbackAttr'],
        { _directMediaByAlbum: {}, _stableByDirectUrl: {} }
    );
    const $container = { data: () => deferred };
    return { galleryThumbSrcAttr, galleryTileFallbackAttr, $container };
}

describe('thumbnail files', () => {
    test('a stored file loads right away while the gallery waits', () => {
        const { galleryThumbSrcAttr, $container } = setup(true);

        expect(galleryThumbSrcAttr($container, FILE)).toBe(' src="' + FILE + '"');
        expect(galleryThumbSrcAttr($container, STABLE)).toBe(' data-jzsa-src="' + STABLE + '"');
    });

    test('a stored file keeps its iCloud thumbnail as fallback', () => {
        const { galleryTileFallbackAttr } = setup(false);

        expect(galleryTileFallbackAttr({ tile: FILE, tile_fallback: STABLE })).toBe(' data-jzsa-tile-fallback="' + STABLE + '"');
        expect(galleryTileFallbackAttr({ tile: STABLE })).toBe('');
        expect(galleryTileFallbackAttr(null)).toBe('');
    });
});
