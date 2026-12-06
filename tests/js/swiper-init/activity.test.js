import { describe, test, expect, beforeEach } from 'vitest';
import jQuery from 'jquery';
import { loadHelpers } from '../helpers/loadFromSwiperInit.js';

const i18n = {
    activityGooglePhotos: 'View comments and reactions in Google Photos',
    activityICloudPhotos: 'View comments and reactions in iCloud Photos',
};

const ICLOUD = 'https://photos.icloud.com/shared/album/044qE5qWPgfYvJqcJscgikmnw';
const GOOGLE = 'https://photos.google.com/share/AF1QipAlbum?key=KEY';

function scope(extra = {}) {
    return {
        $: jQuery,
        jzsaAjax: { i18n, ajaxUrl: '/wp-admin/admin-ajax.php' },
        _activityRequests: {},
        ACTIVITY_COMMENT_SVG: '<svg data-icon="comment"></svg>',
        ACTIVITY_COMMENT_FILLED_SVG: '<svg data-icon="comment-filled"></svg>',
        ACTIVITY_HEART_SVG: '<svg data-icon="heart"></svg>',
        ...extra,
    };
}

const { activitySettingsFor, activityControlHtml } = loadHelpers(
    ['jzsaI18n', 'jzsaEscapeAttr', 'buildPhotoPageUrl', 'buildItemSourceUrl', 'activitySettingsFor', 'activityControlHtml'],
    scope()
);

function container(attrs) {
    const $el = jQuery('<div></div>');
    Object.keys(attrs).forEach((name) => $el.attr(name, attrs[name]));
    return $el;
}

function render(html) {
    document.body.innerHTML = html;
    return document.body.firstElementChild;
}

describe('activitySettingsFor', () => {
    test('reads the settings words written by the renderer, per context', () => {
        const $c = container({
            'data-activity': 'caption-start icon active hover',
            'data-activity-tooltip': 'Join in',
            'data-lightbox-activity': 'bottom-right counts all always',
        });
        expect(activitySettingsFor($c, '')).toEqual({
            place: 'caption-start', show: 'icon', which: 'active', visibility: 'hover', tooltip: 'Join in',
        });
        expect(activitySettingsFor($c, 'lightbox-').place).toBe('bottom-right');
        expect(activitySettingsFor($c, 'fullscreen-')).toBeNull();
    });
});

describe('activityControlHtml', () => {
    const settings = { place: 'bottom-left', show: 'counts', which: 'all', visibility: 'always', tooltip: '' };

    test('a photo with comments gets a filled bubble with the number, linking to the photo', () => {
        const pill = render(activityControlHtml(container({ 'data-album-url': ICLOUD }), settings, { id: 'A1' }, { A1: [2, 3] }, 'jzsa-activity-tile'));
        expect(pill.tagName).toBe('A');
        expect(pill.getAttribute('href')).toBe(ICLOUD + '/#/i,A1/');
        expect(pill.getAttribute('target')).toBe('_blank');
        expect(pill.className).toContain('jzsa-activity-at-bottom-left');
        expect(pill.className).toContain('jzsa-activity-active');
        expect(pill.querySelector('.jzsa-activity-comments [data-icon="comment-filled"]')).not.toBeNull();
        expect(pill.querySelector('.jzsa-activity-comments .jzsa-activity-count').textContent).toBe('2');
        expect(pill.querySelector('.jzsa-activity-reactions .jzsa-activity-count').textContent).toBe('3');
        expect(pill.getAttribute('title')).toBe(i18n.activityICloudPhotos);
    });

    test('Google reactions without a known number show the heart alone', () => {
        const pill = render(activityControlHtml(container({ 'data-album-url': GOOGLE }), settings, { id: 'P1' }, { P1: [0, true] }, 'jzsa-activity-tile'));
        expect(pill.getAttribute('href')).toBe('https://photos.google.com/share/AF1QipAlbum/photo/P1?key=KEY');
        expect(pill.querySelector('.jzsa-activity-comments')).toBeNull();
        expect(pill.querySelector('.jzsa-activity-reactions [data-icon="heart"]')).not.toBeNull();
        expect(pill.querySelector('.jzsa-activity-count')).toBeNull();
        expect(pill.getAttribute('title')).toBe(i18n.activityGooglePhotos);
    });

    test('a photo without activity shows an outlined bubble, or nothing with {active}', () => {
        const $c = container({ 'data-album-url': ICLOUD });
        const empty = render(activityControlHtml($c, settings, { id: 'A2' }, {}, 'x'));
        expect(empty.className).toContain('jzsa-activity-empty');
        expect(empty.querySelector('[data-icon="comment"]')).not.toBeNull();
        expect(empty.querySelector('.jzsa-activity-count')).toBeNull();

        expect(activityControlHtml($c, { ...settings, which: 'active' }, { id: 'A2' }, {}, 'x')).toBe('');
        expect(activityControlHtml($c, { ...settings, which: 'active' }, { id: 'A2' }, { A2: [0, 0] }, 'x')).toBe('');
    });

    test('{icon} drops the numbers, {hover} and a custom tooltip are applied', () => {
        const pill = render(activityControlHtml(
            container({ 'data-album-url': ICLOUD }),
            { ...settings, show: 'icon', visibility: 'hover', tooltip: 'Say "hi" <here>' },
            { id: 'A1' }, { A1: [4, 1] }, 'x'
        ));
        expect(pill.querySelector('.jzsa-activity-count')).toBeNull();
        expect(pill.className).toContain('jzsa-activity-hover');
        expect(pill.getAttribute('title')).toBe('Say "hi" <here>');
        expect(pill.getAttribute('aria-label')).toBe('Say "hi" <here>');
    });

    test('nothing without settings, an item id or an album link', () => {
        const $c = container({ 'data-album-url': ICLOUD });
        expect(activityControlHtml($c, null, { id: 'A1' }, {}, 'x')).toBe('');
        expect(activityControlHtml($c, settings, {}, {}, 'x')).toBe('');
        expect(activityControlHtml(container({}), settings, { id: 'A1' }, {}, 'x')).toBe('');
    });
});

describe('loadActivityCounts', () => {
    let ajaxCalls;

    function load(prefetch) {
        ajaxCalls = [];
        window.jzsaMediaPrefetch = prefetch;
        const $ = Object.assign((...args) => jQuery(...args), jQuery, {
            ajax(options) {
                ajaxCalls.push(options.data);
                const d = jQuery.Deferred();
                d.resolve({ success: true, data: { counts: { A1: [9, 9] } } });
                return d.promise();
            },
        });
        return loadHelpers(['loadActivityCounts'], scope({ $ })).loadActivityCounts;
    }

    beforeEach(() => {
        delete window.jzsaMediaPrefetch;
    });

    test('uses the counts that came with the early media URL request', async () => {
        const loadActivityCounts = load({
            [ICLOUD + '|Thumb']: { a: 1, p: Promise.resolve({ success: true, data: { activity: { A1: [1, 0] } } }) },
        });
        const counts = await new Promise((resolve) => loadActivityCounts(ICLOUD).done(resolve));
        expect(counts).toEqual({ A1: [1, 0] });
        expect(ajaxCalls).toEqual([]);
    });

    test('asks separately when the early request brought no counts', async () => {
        const loadActivityCounts = load({
            [ICLOUD + '|Thumb']: { a: 1, p: Promise.resolve({ success: true, data: { urls: {} } }) },
        });
        const counts = await new Promise((resolve) => loadActivityCounts(ICLOUD).done(resolve));
        expect(counts).toEqual({ A1: [9, 9] });
        expect(ajaxCalls).toEqual([{ action: 'jzsa_activity', album: ICLOUD }]);
    });

    test('ignores an early request made without activity, and asks once per album', async () => {
        const loadActivityCounts = load({
            [ICLOUD + '|Thumb']: { a: 0, p: Promise.resolve({ success: true, data: { activity: { A1: [1, 0] } } }) },
        });
        const first = loadActivityCounts(ICLOUD);
        expect(loadActivityCounts(ICLOUD)).toBe(first);
        const counts = await new Promise((resolve) => first.done(resolve));
        expect(counts).toEqual({ A1: [9, 9] });
        expect(ajaxCalls.length).toBe(1);
    });
});

describe('setVideoPosters', () => {
    test('moves a lazy poster onto the video, through directMediaUrl, or onto its player', () => {
        const { setVideoPosters } = loadHelpers(['setVideoPosters'], {
            directMediaUrl: (url) => url.replace('stable', 'direct'),
        });
        document.body.innerHTML =
            '<div class="swiper-slide">' +
            '<video id="a" data-jzsa-poster="https://site/stable-a"></video>' +
            '<video id="b" data-jzsa-poster="https://site/stable-b"></video>' +
            '<video id="c" poster="https://site/kept"></video>' +
            '</div>';
        const player = { poster: '' };
        document.getElementById('b')._jzsaPlyr = player;

        setVideoPosters(document.querySelector('.swiper-slide'));

        expect(document.getElementById('a').getAttribute('poster')).toBe('https://site/direct-a');
        expect(document.getElementById('a').hasAttribute('data-jzsa-poster')).toBe(false);
        expect(player.poster).toBe('https://site/direct-b');
        expect(document.getElementById('b').hasAttribute('data-jzsa-poster')).toBe(false);
        expect(document.getElementById('c').getAttribute('poster')).toBe('https://site/kept');
    });
});

describe('isClearColor', () => {
    const { isClearColor } = loadHelpers(['isClearColor'], { $: jQuery, _clearColorCache: {} });

    test('fully transparent colors are clear', () => {
        expect(isClearColor('transparent')).toBe(true);
        expect(isClearColor(' TRANSPARENT ')).toBe(true);
        expect(isClearColor('none')).toBe(true);
        expect(isClearColor('rgba(0, 0, 0, 0)')).toBe(true);
    });

    test('visible and empty colors are not', () => {
        expect(isClearColor('')).toBe(false);
        expect(isClearColor('rgba(0, 0, 0, 0.5)')).toBe(false);
        expect(isClearColor('#000')).toBe(false);
        expect(isClearColor('white')).toBe(false);
    });
});
