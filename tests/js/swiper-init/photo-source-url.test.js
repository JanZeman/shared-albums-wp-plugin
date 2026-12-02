import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const { buildPhotoSourceUrl } = loadHelpers(['buildPhotoPageUrl', 'buildPhotoSourceUrl']);

describe('buildPhotoSourceUrl', () => {
    test('opens an iCloud photo in iCloud Photos', () => {
        expect(buildPhotoSourceUrl('https://photos.icloud.com/shared/album/044qE5qWPgfYvJqcJscgikmnw', 'b82fb9e5-6dd4-47da-b3dd-35353a56eb8f'))
            .toBe('https://www.icloud.com/photos/#/sc,044qE5qWPgfYvJqcJscgikmnw/i,b82fb9e5-6dd4-47da-b3dd-35353a56eb8f/');
    });

    test('opens a Google photo on its shared album photo page', () => {
        expect(buildPhotoSourceUrl('https://photos.google.com/share/AF1QipAlbum?key=KEY', 'AF1QipPhoto'))
            .toBe('https://photos.google.com/share/AF1QipAlbum/photo/AF1QipPhoto?key=KEY');
    });

    test('falls back to the album for old iCloud links and missing ids', () => {
        expect(buildPhotoSourceUrl('https://www.icloud.com/sharedalbum/#B0abc', 'GUID')).toBe('https://www.icloud.com/sharedalbum/#B0abc');
        expect(buildPhotoSourceUrl('https://photos.icloud.com/shared/album/00abc', '')).toBe('https://photos.icloud.com/shared/album/00abc');
        expect(buildPhotoSourceUrl('https://photos.google.com/share/AF1QipAlbum?key=KEY', '')).toBe('https://photos.google.com/share/AF1QipAlbum?key=KEY');
        expect(buildPhotoSourceUrl('', 'X')).toBe('');
    });
});
