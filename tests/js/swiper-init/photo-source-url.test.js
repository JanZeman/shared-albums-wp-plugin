import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const i18n = {
    openInGooglePhotos: 'Open in Google Photos',
    openAlbumGooglePhotos: 'Open album in Google Photos',
    openInICloudPhotos: 'Open in iCloud Photos',
    openAlbumICloudPhotos: 'Open album in iCloud Photos',
    openPhotoGooglePhotos: 'Open photo in Google Photos',
    openVideoGooglePhotos: 'Open video in Google Photos',
    openPhotoICloudPhotos: 'Open photo in iCloud Photos',
    openVideoICloudPhotos: 'Open video in iCloud Photos',
};

const { buildItemSourceUrl, resolveOpenLink } = loadHelpers(
    ['jzsaI18n', 'albumLinkLabel', 'itemLinkLabel', 'buildPhotoPageUrl', 'buildItemSourceUrl', 'resolveOpenLink'],
    { jzsaAjax: { i18n } }
);

const ICLOUD = 'https://photos.icloud.com/shared/album/044qE5qWPgfYvJqcJscgikmnw';
const GOOGLE = 'https://photos.google.com/share/AF1QipAlbum?key=KEY';

describe('buildItemSourceUrl', () => {
    test('opens an iCloud item in the public album viewer', () => {
        expect(buildItemSourceUrl(ICLOUD, 'b82fb9e5-6dd4-47da-b3dd-35353a56eb8f'))
            .toBe('https://photos.icloud.com/shared/album/044qE5qWPgfYvJqcJscgikmnw/#/i,b82fb9e5-6dd4-47da-b3dd-35353a56eb8f/');
    });

    test('opens a Google item on its shared album page', () => {
        expect(buildItemSourceUrl(GOOGLE, 'AF1QipPhoto'))
            .toBe('https://photos.google.com/share/AF1QipAlbum/photo/AF1QipPhoto?key=KEY');
    });

    test('falls back to the album for old iCloud links and missing ids', () => {
        expect(buildItemSourceUrl('https://www.icloud.com/sharedalbum/#B0abc', 'GUID')).toBe('https://www.icloud.com/sharedalbum/#B0abc');
        expect(buildItemSourceUrl(ICLOUD, '')).toBe(ICLOUD);
        expect(buildItemSourceUrl(GOOGLE, '')).toBe(GOOGLE);
        expect(buildItemSourceUrl('', 'X')).toBe('');
    });
});

describe('resolveOpenLink', () => {
    test('item target names the item and its source', () => {
        expect(resolveOpenLink(GOOGLE, 'item', { id: 'P', type: 'image' }))
            .toEqual({ href: 'https://photos.google.com/share/AF1QipAlbum/photo/P?key=KEY', label: 'Open photo in Google Photos' });
        expect(resolveOpenLink(ICLOUD, 'item', { id: 'V', type: 'video' }).label).toBe('Open video in iCloud Photos');
    });

    test('album target, and item on an old iCloud link, lead to the album', () => {
        expect(resolveOpenLink(GOOGLE, 'album', { id: 'P' })).toEqual({ href: GOOGLE, label: 'Open album in Google Photos' });
        const old = 'https://www.icloud.com/sharedalbum/#B0abc';
        expect(resolveOpenLink(old, 'item', { id: 'P' })).toEqual({ href: old, label: 'Open album in iCloud Photos' });
    });
});
