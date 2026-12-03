import { describe, test, expect } from 'vitest';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

// resolveInfoPlaceholders depends on formatPhotoDate and buildCameraDisplayName,
// which in turn depends on normalizeCameraMakeForDisplay.
const { resolveInfoPlaceholders } = loadHelpers([
    'normalizeCameraMakeForDisplay',
    'buildCameraDisplayName',
    'formatPhotoDate',
    'resolveInfoLinkTags',
    'resolveInfoPlaceholders',
], { INFO_LINK_START: '\uE000', INFO_LINK_END: '\uE001' });

describe('resolveInfoPlaceholders', () => {
    test('returns empty when format or photo is missing', () => {
        expect(resolveInfoPlaceholders('', { iso: '100' })).toBe('');
        expect(resolveInfoPlaceholders('{iso}', null)).toBe('');
    });

    test('resolves a placeholder to its value', () => {
        expect(resolveInfoPlaceholders('{iso}', { iso: 'ISO 100' })).toBe('ISO 100');
    });

    test('hides the box when every placeholder is empty and only separators remain', () => {
        // The screenshot bug: EXIF absent, U+2E31 (⸱) separators left orphaned.
        const format = '{aperture} ⸱ {shutter} ⸱ {focal} ⸱ {iso}';
        expect(resolveInfoPlaceholders(format, {})).toBe('');
    });

    test('hides the box for the classic middle-dot separator too', () => {
        expect(resolveInfoPlaceholders('{aperture} · {shutter}', {})).toBe('');
    });

    test('drops orphaned leading separators when only some values resolve', () => {
        const format = '{aperture} ⸱ {shutter} ⸱ {focal} ⸱ {iso}';
        expect(resolveInfoPlaceholders(format, { iso: 'ISO 100' })).toBe('ISO 100');
    });

    test('keeps separators between two resolved values', () => {
        const format = '{aperture} ⸱ {iso}';
        expect(resolveInfoPlaceholders(format, { aperture: 'f/2.8', iso: 'ISO 100' }))
            .toBe('f/2.8 ⸱ ISO 100');
    });

    test('preserves literal text the user typed even when placeholders are empty', () => {
        expect(resolveInfoPlaceholders('Camera: {camera}', {})).toBe('Camera:');
    });

    test('keeps a placeholder value that has no letters or digits (e.g. emoji description)', () => {
        expect(resolveInfoPlaceholders('{description}', { description: '\u{1F389}' }))
            .toBe('\u{1F389}');
    });
});

describe('link placeholders', () => {
    const S = '\uE000';
    const E = '\uE001';

    test('{open-item} becomes an item link marker with the item id', () => {
        expect(resolveInfoPlaceholders('{open-item}{open-icon} Comments', { id: 'AB-1' }))
            .toBe(S + 'oiAB-1' + E + S + 'io' + E + ' Comments');
    });

    test('photo is accepted for item', () => {
        expect(resolveInfoPlaceholders('{open-photo}See', { id: 'X' })).toBe(S + 'oiX' + E + 'See');
        expect(resolveInfoPlaceholders('{download-photo}Get', { id: 'X' })).toBe(S + 'diX' + E + 'Get');
    });

    test('only the first link placeholder counts', () => {
        expect(resolveInfoPlaceholders('{open-album}{open-item}Album', { id: 'X' })).toBe(S + 'oa' + E + 'Album');
    });

    test('item links need an item id', () => {
        expect(resolveInfoPlaceholders('{open-item}Page {page}', {}, { page: '2' })).toBe('Page 2');
    });

    test('an icon alone keeps the box visible', () => {
        expect(resolveInfoPlaceholders('{open-item}{open-icon}', { id: 'X' })).toBe(S + 'oiX' + E + S + 'io' + E);
    });

    test('a link without any text or icon hides the box', () => {
        expect(resolveInfoPlaceholders('{open-item}{date}', { id: 'X' })).toBe('');
    });
});
