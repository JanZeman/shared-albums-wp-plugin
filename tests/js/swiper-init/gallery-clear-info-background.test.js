// @vitest-environment jsdom
import { test, expect } from 'vitest';
import $ from 'jquery';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

test('modern gallery pagination follows transparent and opaque backgrounds', () => {
    document.body.innerHTML = '<div id="shell"><div id="gallery" data-jzsa-controls-style="outline" data-gallery-info-bottom="{page}"></div></div>';
    const gallery = $('#gallery');
    const helpers = loadHelpers([
        'isClearColor', 'syncInfoBackgroundClear', 'getInfoFontColor', 'setupGalleryPaginationControls',
    ], {
        $, _clearColorCache: {}, ensureGalleryShell: () => $('#shell'),
        readBooleanDataAttr: (_el, _name, fallback) => fallback,
        getInfoFontSizePx: () => 12, getInfoFontFamily: () => '',
        jzsaEscapeAttr: String, jzsaI18n: String, resolveInfoPlaceholders: () => '1',
    });
    const update = () => helpers.setupGalleryPaginationControls(gallery, { currentPage: 0, totalPages: 2 }, () => {});
    gallery.attr('data-info-background-color', 'transparent');
    update();
    const controls = $('#gallery-gallery-controls');
    expect(controls.hasClass('jzsa-info-bg-clear')).toBe(true);
    gallery.attr('data-info-background-color', 'rgba(0,0,0,0)');
    update();
    expect(controls.hasClass('jzsa-info-bg-clear')).toBe(true);
    gallery.attr('data-info-background-color', '#333333');
    update();
    expect(controls.hasClass('jzsa-info-bg-clear')).toBe(false);
    gallery.attr({ 'data-info-background-color': 'transparent', 'data-jzsa-controls-style': 'classic' });
    update();
    expect(controls.hasClass('jzsa-info-bg-clear')).toBe(false);
    document.body.innerHTML = '';
});
