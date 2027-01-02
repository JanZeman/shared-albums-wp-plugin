/** Measure an inline slider without changing its layout. */
(function (root, factory) {
    'use strict';
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.JZSALayoutInlineAdapter = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var documents = new WeakMap();
    var degradedSurfaces = new WeakMap();
    // The same rounding tolerance as in geometry.js: browser zoom never changes the layout.
    var EPSILON = 0.01;
    var CONTROL_SELECTOR = ':scope > .swiper-button-prev, :scope > .swiper-button-next, ' +
        ':scope > .swiper-button-fullscreen, :scope > .swiper-button-lightbox, :scope > .swiper-button-external-link, ' +
        ':scope > .swiper-button-download, :scope > .swiper-button-play-pause, ' +
        ':scope > .swiper-pagination, :scope > .jzsa-activity-container, ' +
        ':scope > .jzsa-lightbox-close, :scope > .swiper-slideshow-progress, ' +
        '.plyr__control--overlaid, .plyr__controls';
    var SLIDER_ACTION_SELECTOR = ':scope > .swiper-button-prev, :scope > .swiper-button-next, ' +
        ':scope > .swiper-button-fullscreen, :scope > .swiper-button-lightbox, :scope > .swiper-button-external-link, ' +
        ':scope > .swiper-button-download, :scope > .swiper-button-play-pause, :scope > .jzsa-lightbox-close';
    var TILE_CONTROL_SELECTOR = ':scope > .jzsa-gallery-thumb-fs-btn, :scope > .jzsa-gallery-thumb-link-btn, ' +
        ':scope > .jzsa-gallery-thumb-download-btn, :scope > .jzsa-carousel-slide-overlay-btn, ' +
        ':scope > .jzsa-activity-tile, .plyr__control--overlaid, .plyr__controls';
    var TILE_ACTION_SELECTOR = ':scope > .jzsa-gallery-thumb-fs-btn, :scope > .jzsa-gallery-thumb-link-btn, ' +
        ':scope > .jzsa-gallery-thumb-download-btn, :scope > .jzsa-carousel-slide-overlay-btn';

    // English texts of the admin-only warning. The notice itself carries the translated
    // ones (data-jzsa-texts, see render_progressive_layout_notice() in PHP).
    var WARNING_TEXTS = {
        affected: 'Affected: %s.', hidden: 'Hidden: %s', reduced: 'Reduced: %s',
        photo: 'photo %d', tile: 'tile %d', viewer: 'viewer', counter: 'counter', text: 'text', mosaic: 'mosaic thumbnails',
        previous: 'previous arrow', next: 'next arrow', fullscreen: 'fullscreen button', openViewer: 'viewer button',
        open: 'open button', download: 'download button', playPause: 'play/pause button', close: 'close button',
        spacing: 'spacing', fontSize: 'text size', information: 'information spacing',
        oneLine: 'text shortened to one line', imageOnly: 'everything except the photo is hidden'
    };

    /** The admin-only warning that belongs to an album; null for visitors. */
    function noticeOf(album) {
        var doc = album.ownerDocument;
        return doc.getElementById('jzsa-layout-warning-' + album.id) ||
            doc.getElementById('jzsa-layout-warning-' + album.id.replace(/-slideshow$/, ''));
    }

    function warningTexts(host) {
        var album = host && (host.classList.contains('jzsa-album') ? host : host.closest('.jzsa-album'));
        var notice = album ? noticeOf(album) : null;
        try {
            return Object.assign({}, WARNING_TEXTS, JSON.parse((notice && notice.getAttribute('data-jzsa-texts')) || '{}'));
        } catch (error) {
            return WARNING_TEXTS;
        }
    }

    /** Put a value into a text. A function, so "$&" in a photo title stays as it is. */
    function fill(text, value) {
        return text.replace(/%[sd]/, function () { return String(value); });
    }

    /** Keep one admin-only warning in sync with all currently degraded surfaces. */
    function setDegradationState(host, hidden, surface, labels) {
        if (!host) return;
        var album = host.classList.contains('jzsa-album') ? host : host.closest('.jzsa-album');
        if (!album || !album.id) return;
        // A gallery's viewer is a separate album element ("<id>-slideshow") that
        // shares the gallery's notice. Track surfaces per notice so the viewer
        // and the tiles cannot clear each other's warning.
        var notice = noticeOf(album);
        if (!notice) return;

        var surfaces = degradedSurfaces.get(notice);
        if (!surfaces) {
            surfaces = new Map();
            degradedSurfaces.set(notice, surfaces);
        }
        var key = surface || host;
        if (hidden && hidden.length) surfaces.set(key, { where: surfaceName(key, warningTexts(album)), labels: labels || [] });
        else surfaces.delete(key);

        notice.hidden = surfaces.size === 0;
        writeDegradationDetails(notice, surfaces, warningTexts(album));
    }

    /** Where a surface is: its photo number, the viewer, or nowhere in particular. */
    function surfaceName(element, texts) {
        if (!element || !element.closest) return '';
        var slide = element.closest('.swiper-slide');
        if (slide && slide.parentElement) {
            var attribute = slide.getAttribute('data-swiper-slide-index');
            var index = attribute !== null ? parseInt(attribute, 10) : Array.prototype.indexOf.call(slide.parentElement.children, slide);
            return Number.isFinite(index) && index >= 0 ? fill(texts.photo, index + 1) : '';
        }
        var tile = element.closest('.jzsa-gallery-item');
        if (tile && tile.parentElement) return fill(texts.tile, Array.prototype.indexOf.call(tile.parentElement.children, tile) + 1);
        if (element.classList && (element.classList.contains('jzsa-lightbox-active') || /-slideshow$/.test(element.id || ''))) return texts.viewer;
        return '';
    }

    /** Say exactly what is hidden or reduced, and where, in the admin warning. */
    function writeDegradationDetails(notice, surfaces, texts) {
        var paragraph = notice.querySelector('p');
        if (!paragraph) return;
        var details = notice.querySelector('.jzsa-layout-warning-details');
        if (!details) {
            details = notice.ownerDocument.createElement('span');
            details.className = 'jzsa-layout-warning-details';
            details.style.display = 'block';
            details.style.marginTop = '6px';
            paragraph.appendChild(details);
        }
        var byLabel = {};
        var order = [];
        surfaces.forEach(function (entry) {
            entry.labels.forEach(function (label) {
                if (!byLabel[label]) { byLabel[label] = []; order.push(label); }
                if (entry.where && byLabel[label].indexOf(entry.where) < 0) byLabel[label].push(entry.where);
            });
        });
        var lines = order.map(function (label) {
            var places = byLabel[label];
            var shown = places.slice(0, 3).join(', ') + (places.length > 3 ? ', +' + (places.length - 3) : '');
            return label + (places.length ? ' (' + shown + ')' : '');
        });
        details.textContent = lines.length ? fill(texts.affected, lines.join('; ')) : '';
    }

    // Keys of WARNING_TEXTS.
    var ACTION_NAMES = {
        'swiper-button-prev': 'previous', 'swiper-button-next': 'next', 'swiper-button-fullscreen': 'fullscreen',
        'swiper-button-lightbox': 'openViewer', 'swiper-button-external-link': 'open',
        'swiper-button-download': 'download', 'swiper-button-play-pause': 'playPause',
        'jzsa-lightbox-close': 'close', 'jzsa-gallery-thumb-fs-btn': 'openViewer',
        'jzsa-gallery-thumb-link-btn': 'open', 'jzsa-gallery-thumb-download-btn': 'download',
        'jzsa-carousel-slide-overlay-btn': 'openViewer'
    };
    var STEP_NAMES = {
        'reduce-spacing': 'spacing', 'reduce-font-size': 'fontSize',
        'compact-information': 'information', 'single-line-information': 'oneLine',
        'image-only': 'imageOnly'
    };

    /** Name a hidden control or text box for the warning. */
    function describeElement(element, texts) {
        if (!element) return null;
        for (var name in ACTION_NAMES) {
            if (element.classList.contains(name)) return fill(texts.hidden, texts[ACTION_NAMES[name]]);
        }
        if (element.classList.contains('swiper-pagination')) return fill(texts.hidden, texts.counter);
        var text = (element.textContent || '').replace(/\s+/g, ' ').trim();
        if (text.length > 28) text = text.slice(0, 27) + '...';
        return fill(texts.hidden, texts.text + (text ? ' "' + text + '"' : ''));
    }

    /** Warning labels for a plan: hidden items by name, reductions in words. */
    function describeDegradation(hiddenElements, steps, texts) {
        var labels = [];
        hiddenElements.forEach(function (element) {
            var label = describeElement(element, texts);
            if (label && labels.indexOf(label) < 0) labels.push(label);
        });
        (steps || []).forEach(function (step) {
            var name = STEP_NAMES[String(step).replace(/-\d+$/, '')];
            var label = name ? fill(texts.reduced, texts[name]) : '';
            if (label && labels.indexOf(label) < 0) labels.push(label);
        });
        return labels;
    }

    /** Track a non-control layout degradation (for example, a mosaic hidden to preserve the album). */
    function setExternalDegradation(album, surface, active) {
        if (!album || !surface) return;
        var texts = warningTexts(album);
        setDegradationState(album, active ? ['layout'] : [], surface, active ? [fill(texts.hidden, texts.mosaic)] : []);
    }

    /**
     * The zoom of an element: what is painted against what is laid out. The browser
     * rounds the laid-out size to whole pixels, so a difference under a pixel is not
     * zoom; taking it for one cuts a text that fits by a fraction of a pixel.
     */
    function zoomOf(painted, laidOut) {
        return Math.abs(painted - laidOut) <= 0.5 ? 1 : painted / laidOut;
    }

    function rect(element) {
        var r = element.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
    }

    function isSliderControlHost(host) {
        return host.getAttribute('data-mode') === 'slider' ||
            (host.classList.contains('jzsa-album') && host.getAttribute('data-mode') === 'carousel');
    }

    function measurable(element) {
        var style = element.ownerDocument.defaultView.getComputedStyle(element);
        var r = rect(element);
        // Opacity does not exclude a control: hover and keyboard can reveal it.
        // Controls are also only hidden while the album loads; reserving their
        // space then keeps the text from jumping when loading finishes.
        var hidden = style.visibility === 'hidden' && !element.closest('.jzsa-loader-pending');
        return style.display !== 'none' && !hidden && r.width > 0 && r.height > 0;
    }

    /**
     * Map a computed align-self value to an anchor. Browsers serialize the same
     * authored value differently (Chromium 158 reports flex-start as flow-start).
     */
    function alignmentAnchor(alignSelf) {
        var value = String(alignSelf || '').replace(/^(safe|unsafe)\s+/, '');
        if (['flex-start', 'flow-start', 'start', 'self-start', 'left'].indexOf(value) >= 0) return 'left';
        if (['flex-end', 'flow-end', 'end', 'self-end', 'right'].indexOf(value) >= 0) return 'right';
        return 'center';
    }

    function boxId(box, index) {
        return box.getAttribute('data-jzsa-layout-role') || (box.classList.contains('swiper-pagination') ? 'info.pagination' : 'info-' + index);
    }

    /**
     * A video's control bar takes the bottom of the surface. Text there is hidden
     * while the bar is shown, never moved up over the picture.
     */
    function videoBarHiddenIds(host) {
        var bars = Array.prototype.filter.call(host.querySelectorAll('.plyr__controls'), measurable).map(rect);
        if (!bars.length) return [];
        var ids = [];
        Array.prototype.forEach.call(host.querySelectorAll(infoBoxSelector(host)), function (box, index) {
            if (!measurable(box) || box.parentElement.classList.contains('jzsa-info-stack-top')) return;
            var r = rect(box);
            var covered = bars.some(function (bar) {
                return r.x < bar.x + bar.width && bar.x < r.x + r.width && r.y + r.height > bar.y - 6;
            });
            if (covered) ids.push(boxId(box, index));
        });
        return ids;
    }

    function actionPriority(action) {
        if (action.classList.contains('jzsa-lightbox-close')) return 110;
        if (action.classList.contains('swiper-button-lightbox') || action.classList.contains('swiper-button-fullscreen') ||
                action.classList.contains('jzsa-gallery-thumb-fs-btn')) return 100;
        if (action.classList.contains('swiper-button-prev') || action.classList.contains('swiper-button-next')) return 90;
        if (action.classList.contains('swiper-button-external-link') || action.classList.contains('jzsa-gallery-thumb-link-btn')) return 80;
        if (action.classList.contains('swiper-button-play-pause')) return 70;
        if (action.classList.contains('swiper-button-download') || action.classList.contains('jzsa-gallery-thumb-download-btn')) return 60;
        return 50;
    }

    function infoPriority(id) {
        if (/title|filename/.test(id)) return 60;
        if (/description|caption/.test(id)) return 50;
        if (/date/.test(id)) return 40;
        if (/dimension|metadata|exif/.test(id)) return 30;
        if (/pagination|bottom/.test(id)) return 20;
        if (/primary/.test(id)) return 60;
        if (/secondary/.test(id)) return 50;
        return 10;
    }

    function findBox(boxes, id) {
        for (var i = 0; i < boxes.length; i++) {
            if (boxes[i].getAttribute('data-jzsa-layout-role') === id) return boxes[i];
        }
        var fallback = /^info-(\d+)$/.exec(id);
        if (fallback) return boxes[Number(fallback[1])] || null;
        if (id === 'info.pagination') {
            for (var index = 0; index < boxes.length; index++) {
                if (boxes[index].classList.contains('swiper-pagination')) return boxes[index];
            }
        }
        return null;
    }

    function findAction(actions, id) {
        var fallback = /^action-(\d+)$/.exec(id);
        return fallback ? actions[Number(fallback[1])] || null : null;
    }

    function infoBoxSelector(host) {
        var selector = ':scope > .jzsa-info-stack-top > .jzsa-info-box, :scope > .jzsa-info-stack-bottom > .jzsa-info-box';
        if (host.classList.contains('swiper-slide')) return selector + ', :scope > .jzsa-carousel-tile-info-box.jzsa-info-bottom';
        return host.classList.contains('jzsa-album') ? selector + ', :scope > .swiper-pagination' : selector;
    }

    /**
     * Measure a box in other dimensions. It is measured in place and gets its own
     * styles back before anything is painted: adding a copy to the page instead makes
     * the browser match the styles of the whole gallery again, which froze large ones.
     */
    function measureInPlace(box, styles, read) {
        var css = box.style;
        var authored = box.hasAttribute('style') ? css.cssText : null;
        function set(property, value) { css.setProperty(property, value, 'important'); }
        // Transitions only: naming no animation would start the fade-in of the counter
        // pill again once its styles are back, a blink on every layout pass.
        set('transition-property', 'none');
        set('position', 'absolute');
        ['right', 'bottom', 'height'].forEach(function (property) { set(property, 'auto'); });
        ['top', 'left'].forEach(function (property) { set(property, '0'); });
        set('box-sizing', 'border-box');
        set('max-width', 'none');
        Object.keys(styles).forEach(function (property) { set(property, styles[property]); });
        try {
            return read(set);
        } finally {
            css.cssText = authored || '';
            if (authored === null) box.removeAttribute('style');
        }
    }

    /** Measure natural text width and a safe-height estimate. */
    function measureWrappedText(box, maxWidth, whiteSpace) {
        if (!box || !box.parentElement || !box.offsetWidth) return null;
        var current = rect(box);
        var scale = zoomOf(current.width, box.offsetWidth);
        if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(maxWidth) || maxWidth <= 0) return null;
        return measureInPlace(box, { width: 'max-content', 'min-width': '0', 'white-space': 'nowrap' }, function (set) {
            var natural = rect(box);
            var width = natural.width;
            if (!Number.isFinite(width) || width <= 0) return null;
            var measuredAtWidth = Math.min(width, maxWidth);
            // Text that fits on one line keeps its one-line height: setting the
            // fractional natural width back can wrap its last word.
            if (width <= maxWidth && natural.height > 0) {
                return { width: width, height: natural.height, measuredAtWidth: measuredAtWidth };
            }
            set('white-space', whiteSpace);
            set('width', measuredAtWidth / scale + 'px');
            var wrapped = rect(box);
            return wrapped.width > 0 && wrapped.height > 0 ? {
                width: width,
                height: wrapped.height,
                measuredAtWidth: measuredAtWidth
            } : null;
        });
    }

    /** Measure wrapped text at a requested visual width. */
    function measureAtWidth(box, width, preferredWidth, whiteSpace, fontSize) {
        if (!box || !box.parentElement || !Number.isFinite(width) || width <= 0 || !box.offsetWidth) return null;
        var current = rect(box);
        var scale = zoomOf(current.width, box.offsetWidth);
        if (!Number.isFinite(scale) || scale <= 0) return null;
        var styles = { width: width / scale + 'px' };
        if (Number.isFinite(fontSize)) styles['font-size'] = fontSize + 'px';
        if (whiteSpace) styles['white-space'] = whiteSpace;
        var measured = measureInPlace(box, styles, function () { return rect(box); });
        return measured.width > 0 && measured.height > 0 ?
            { state: 'known', width: Number.isFinite(preferredWidth) && preferredWidth > 0 ? preferredWidth : current.width,
                height: measured.height, measuredAtWidth: width } : null;
    }

    /** Measure intrinsic text dimensions at a smaller font. */
    function measureAtFontSize(box, fontSize) {
        if (!box || !box.parentElement || !Number.isFinite(fontSize) || fontSize <= 0) return null;
        var measured = measureInPlace(box, { width: 'max-content', 'min-width': '0', 'white-space': 'nowrap',
            'font-size': fontSize + 'px' }, function () { return rect(box); });
        if (measured.width > 0 && measured.height > 0) {
            return { state: 'known', width: measured.width, height: measured.height };
        }
        // Some embedded DOMs do not lay out such a box. Preserve the box model
        // while scaling only its text area as a conservative fallback.
        var original = rect(box);
        var originalFontSize = parseFloat(box.ownerDocument.defaultView.getComputedStyle(box).fontSize) || 16;
        var ratio = Math.min(1, fontSize / originalFontSize);
        var style = box.ownerDocument.defaultView.getComputedStyle(box);
        function edge(property) { return parseFloat(style.getPropertyValue(property)) || 0; }
        var horizontal = edge('padding-left') + edge('padding-right') + edge('border-left-width') + edge('border-right-width');
        var vertical = edge('padding-top') + edge('padding-bottom') + edge('border-top-width') + edge('border-bottom-width');
        return original.width > 0 && original.height > 0 ? {
            state: 'known',
            width: Math.max(horizontal, (original.width - horizontal) * ratio + horizontal),
            height: Math.max(vertical, (original.height - vertical) * ratio + vertical)
        } : null;
    }

    /** Keep enough room for one ellipsis glyph and compact pill padding. */
    function minimumEllipsisWidth(box) {
        var view = box.ownerDocument.defaultView;
        var style = view.getComputedStyle(box);
        var fontSize = parseFloat(style.fontSize) || 16;
        // About four characters and the ellipsis; fewer tells the visitor nothing.
        var textWidth = fontSize * 3;
        function edge(property) { return parseFloat(style.getPropertyValue(property)) || 0; }
        var horizontal = Math.min(4, edge('padding-left')) + Math.min(4, edge('padding-right')) +
            edge('border-left-width') + edge('border-right-width');
        return Math.max(24, Math.ceil(textWidth + horizontal + 2));
    }

    // Looking through all tiles of a large gallery once per tile made scrolling slow.
    // The answer is kept while one refresh plans its tiles (see createTileController).
    var sharedControls = null;
    function querySharedControls(scope, selector) {
        if (!sharedControls) return scope.querySelectorAll(selector);
        if (sharedControls.scope !== scope || sharedControls.selector !== selector) {
            sharedControls = { scope: scope, selector: selector, elements: scope.querySelectorAll(selector) };
        }
        return sharedControls.elements;
    }

    function snapshot(host, allowViewer) {
        if (!host) return null;
        var slider = isSliderControlHost(host);
        var carouselRoot = host.classList.contains('jzsa-album') && host.getAttribute('data-mode') === 'carousel';
        var galleryTile = host.classList.contains('jzsa-gallery-item');
        var carouselTile = host.classList.contains('swiper-slide');
        var album = host.classList.contains('jzsa-album') ? host : host.closest('.jzsa-album');
        var viewer = album && (album.classList.contains('jzsa-is-fullscreen') || album.classList.contains('jzsa-pseudo-fullscreen') ||
            album.classList.contains('jzsa-lightbox-active') || album.ownerDocument.fullscreenElement === album ||
            album.ownerDocument.webkitFullscreenElement === album);
        if (host === album && carouselRoot) slider = true;
        if (viewer && allowViewer && host === album && album.getAttribute('data-mode') === 'carousel') slider = true;
        if (!album || (!slider && !galleryTile && !carouselTile) ||
                (galleryTile && album.getAttribute('data-mode') !== 'gallery') ||
                (carouselTile && album.getAttribute('data-mode') !== 'carousel') ||
                (viewer && (!allowViewer || !slider))) {
            return null;
        }
        var stage = rect(host);
        if (!(stage.width > 0 && stage.height > 0)) return null;
        var actionSelector = slider ? SLIDER_ACTION_SELECTOR : TILE_ACTION_SELECTOR;
        var actions = Array.prototype.filter.call(host.querySelectorAll(actionSelector), measurable);
        var boxes = host.querySelectorAll(infoBoxSelector(host));
        var movable = new Set(actions);
        Array.prototype.forEach.call(boxes, function (box) { if (measurable(box)) movable.add(box); });
        var obstacles = Array.prototype.filter.call(host.querySelectorAll(slider ? CONTROL_SELECTOR : TILE_CONTROL_SELECTOR), function (element) {
            return measurable(element) && !movable.has(element);
        }).map(function (element) {
            var r = rect(element);
            // The thin progress bar sits closer under the play button than the layout's
            // gap. Text keeps clear of it; the button does not move aside for it.
            if (element.classList.contains('swiper-slideshow-progress')) r.textOnly = true;
            return r;
        });
        if (galleryTile || carouselTile) {
            // Some galleries place their shared controls beside the album under
            // the shell. They still occupy pixels on every tile's surface.
            var sharedControlsScope = album.closest('.jzsa-gallery-wrapper, .jzsa-gallery-shell') || album;
            var sharedControlSelector = carouselTile ? CONTROL_SELECTOR : '.swiper-button-prev, .swiper-button-next';
            obstacles = obstacles.concat(Array.prototype.filter.call(
                querySharedControls(sharedControlsScope, sharedControlSelector), function (element) {
                    return !host.contains(element) && measurable(element);
                }
            ).map(rect));
        }
        if (viewer) {
            var wrapper = album.closest('.jzsa-gallery-wrapper');
            var mosaicScope = wrapper || album;
            obstacles = obstacles.concat(Array.prototype.filter.call(mosaicScope.querySelectorAll('.jzsa-mosaic'), measurable).map(rect));
        }
        var items = [];
        // The ways out of the viewer always stay: the lightbox close button, and in
        // fullscreen the same button that opened it (an iPhone has no Escape key).
        var inFullscreen = !!album && (album.classList.contains('jzsa-pseudo-fullscreen') ||
            album.ownerDocument.fullscreenElement === album || album.ownerDocument.webkitFullscreenElement === album);
        var playRect = null;
        actions.forEach(function (action, index) {
            var r = rect(action);
            if (action.classList.contains('swiper-button-play-pause')) playRect = r;
            var center = r.x + r.width / 2;
            // A control larger than a tiny photo overflows on the side away
            // from its authored corner; it still belongs to that corner.
            var leftInset = r.x - stage.x, rightInset = stage.x + stage.width - (r.x + r.width);
            var side = leftInset < 0 && rightInset >= 0 ? 'right' : rightInset < 0 && leftInset >= 0 ? 'left' :
                center < stage.x + stage.width / 2 ? 'left' : 'right';
            var arrow = action.classList.contains('swiper-button-prev') || action.classList.contains('swiper-button-next');
            items.push({ id: 'action-' + index, kind: 'control', priority: actionPriority(action), role: arrow ? 'arrow' : 'button',
                // Play/pause is the only bottom button; every other button belongs to a top corner.
                bottomRow: action.classList.contains('swiper-button-play-pause'),
                pinned: action === host.ownerDocument.activeElement || action.classList.contains('jzsa-lightbox-close') ||
                    (inFullscreen && action.classList.contains('swiper-button-fullscreen')),
                anchor: side,
                preferredX: r.x, y: r.y, order: index, minWidth: r.width, wrap: false, allowVerticalShift: true,
                measurement: { state: 'known', width: r.width, height: r.height } });
        });
        var previousTop;
        // The stylesheet puts a slider's counter pill at the bottom, under the play
        // button, closer to it and to the progress bar than the layout's gap. It stays
        // there while it fits whole and nothing covers it; moved, it would float above
        // a button that is hidden until the visitor points at the photo.
        function staysUnderPlayButton(r, naturalWidth, align) {
            return align === 'center' && !!playRect && stage.height >= 150 &&
                naturalWidth <= r.width + 0.5 && r.x >= stage.x && r.x + r.width <= stage.x + stage.width &&
                r.y + r.height <= stage.y + stage.height && r.y + r.height / 2 > playRect.y + playRect.height / 2 &&
                !obstacles.some(function (other) {
                    return other.x < r.x + r.width && r.x < other.x + other.width &&
                        other.y < r.y + r.height && r.y < other.y + other.height;
                });
        }
        var videoHidden = videoBarHiddenIds(host);
        Array.prototype.forEach.call(boxes, function (box, index) {
            if (!measurable(box) || videoHidden.indexOf(boxId(box, index)) >= 0) return;
            var r = rect(box);
            var style = box.ownerDocument.defaultView.getComputedStyle(box);
            var align = alignmentAnchor(style.alignSelf);
            var naturalWidth = r.width;
            var measurement = { state: 'known', width: naturalWidth, height: r.height };
            var ellipsisMeasurement = measureWrappedText(box, Math.max(1, stage.width - 12), 'nowrap');
            if (style.whiteSpace === 'nowrap' && box.offsetWidth > 0) {
                // scrollWidth includes clipped text and padding but not borders.
                var scale = zoomOf(r.width, box.offsetWidth);
                naturalWidth = Math.max(r.width, (box.scrollWidth + box.offsetWidth - box.clientWidth) * scale);
                // Those sizes are whole pixels: a fraction short already ends in "...".
                if (ellipsisMeasurement) naturalWidth = Math.max(naturalWidth, ellipsisMeasurement.width);
                measurement.width = naturalWidth;
            } else {
                // Seed the allocator with a height measured at a useful width. If
                // the current CSS width is so narrow that its text is taller than
                // the stage, the allocator still needs a feasible row to compare.
                var wrapped = measureWrappedText(box, Math.max(1, stage.width - 12), style.whiteSpace);
                if (wrapped) {
                    naturalWidth = Math.max(r.width, wrapped.width);
                    measurement = { state: 'known', width: naturalWidth,
                        height: wrapped.height, measuredAtWidth: wrapped.measuredAtWidth };
                }
            }
            // Corner-aligned text keeps its authored maximum width, which already
            // leaves room for the controls on that side. Wrapped text keeps its
            // authored lines; single-line text is ellipsized at that width.
            var cornerMaxWidth = null;
            if (align !== 'center' && naturalWidth > r.width + EPSILON && r.width > 0) {
                if (style.whiteSpace === 'nowrap') {
                    // Single-line corner text may use the whole free rest of its
                    // row, like centered text; only the free space limits it.
                } else if (r.height <= stage.height + EPSILON) {
                    naturalWidth = r.width;
                    measurement = { state: 'known', width: r.width, height: r.height, measuredAtWidth: r.width };
                }
            }
            var id = boxId(box, index);
            if (id === 'info.pagination' && staysUnderPlayButton(r, naturalWidth, align)) {
                // Other text keeps clear of it; the buttons do not move for it.
                obstacles.push({ x: r.x, y: r.y, width: r.width, height: r.height, textOnly: true });
                return;
            }
            var item = { id: id, kind: 'info', priority: infoPriority(id), anchor: align, y: r.y, order: actions.length + index,
                minWidth: Math.min(naturalWidth, minimumEllipsisWidth(box)), wrap: style.whiteSpace !== 'nowrap',
                // Text the author lets wrap is shown whole; other text ends with "...".
                ellipsisFirst: style.whiteSpace === 'nowrap', ellipsisHeight: ellipsisMeasurement ? ellipsisMeasurement.height : r.height,
                verticalPadding: (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0),
                allowVerticalShift: true,
                measurement: measurement };
            if (cornerMaxWidth !== null) item.maxWidth = cornerMaxWidth;
            if (ellipsisMeasurement) item.ellipsisWidth = ellipsisMeasurement.width;
            // Corner-aligned text keeps its authored inset from the surface edge.
            if (align === 'left') item.preferredX = r.x;
            else if (align === 'right') item.preferredRight = r.x + r.width;
            if (box.parentElement.classList.contains('jzsa-info-stack-top')) {
                if (previousTop) item.after = previousTop;
                previousTop = item.id;
                item.alternativeY = obstacles.map(function (obstacle) { return obstacle.y + obstacle.height + 6; })
                    .filter(function (y) { return y > r.y + EPSILON && y + r.height <= stage.y + stage.height + EPSILON; })
                    .sort(function (a, b) { return a - b; }).slice(0, 8);
            } else {
                // Bottom text may move up above an obstacle, such as the control bar of a playing video.
                item.shiftUp = true;
                item.authoredBottom = r.y + r.height;
            }
            items.push(item);
        });
        var input = { stage: stage, obstacles: obstacles, items: items, gap: 6 };
        // A carousel tile remains a full layout surface while it enters or leaves
        // the viewport. Constrain placements to the tile itself; the carousel's
        // overflow clipping handles the off-screen portion. Intersecting the
        // stage with the viewport first can leave only a few pixels of usable
        // width and falsely make otherwise valid tile layouts unfit.
        if (viewer) input.visibleRect = { x: 0, y: 0, width: host.ownerDocument.defaultView.innerWidth, height: host.ownerDocument.defaultView.innerHeight };
        return input;
    }

    function safeImageOnlyPlan(host, engine, allowViewer, profile) {
        var input = snapshot(host, allowViewer);
        if (!input) return null;
        return { status: 'ok', placements: [], hidden: input.items.filter(function (item) {
            return !item.pinned;
        }).map(function (item) { return item.id; }), trace: [], reason: 'safe-image-only-fallback',
            profile: profile || (engine && engine.classifySurface ? engine.classifySurface(input.stage) : null),
            degraded: ['safe-image-only-fallback'], unresolvedMeasurements: [] };
    }

    /** Resolve at most eight text remeasurements before falling back to CSS. */
    function plan(host, engine, allowViewer) {
        var result = planAroundVideoBar(host, engine, allowViewer);
        var videoHidden = result ? videoBarHiddenIds(host) : [];
        return videoHidden.length ? Object.assign({}, result, { videoHidden: videoHidden }) : result;
    }

    function planAroundVideoBar(host, engine, allowViewer) {
        var input = snapshot(host, allowViewer);
        if (!input || !engine || typeof engine.computeLayout !== 'function') return null;
        var slider = isSliderControlHost(host);
        var actionSelector = slider ? SLIDER_ACTION_SELECTOR : TILE_ACTION_SELECTOR;
        var actions = Array.prototype.filter.call(host.querySelectorAll(actionSelector), measurable);
        var boxes = host.querySelectorAll(infoBoxSelector(host));
        var album = host.classList.contains('jzsa-album') ? host : host.closest('.jzsa-album');
        var controlsStyle = host.getAttribute('data-jzsa-controls-style') ||
            (album && album.getAttribute('data-jzsa-controls-style')) || 'classic';
        var profile = typeof engine.classifySurface === 'function' ? engine.classifySurface(input.stage, controlsStyle) : null;
        var sizePolicy = controlsStyle !== 'classic' && profile && Number.isFinite(profile.controlSize) ? {
            controlSize: profile.controlSize,
            glyphSize: profile.glyphSize,
            fontSize: profile.fontSize,
            active: true
        } : null;
        var actionItems = input.items.filter(function (item) { return item.id.indexOf('action-') === 0; });
        var boxItems = input.items.filter(function (item) { return item.id.indexOf('action-') !== 0; });
        var controlsResized = false;
        if (sizePolicy) {
            actionItems.forEach(function (item) {
                var size = Math.min(sizePolicy.controlSize, item.measurement.width, item.measurement.height,
                    profile.minSide);
                var action = findAction(actions, item.id);
                if (!action || size >= item.measurement.width && size >= item.measurement.height) return;
                controlsResized = true;
                // A smaller control keeps its corner: its inset from the photo
                // edges shrinks with the photo so it never drifts to the middle.
                var maxInset = Math.floor((Math.min(input.stage.width, input.stage.height) - size) / 4);
                var stageRight = input.stage.x + input.stage.width;
                var stageBottom = input.stage.y + input.stage.height;
                var leftInset = item.preferredX - input.stage.x;
                var rightInset = stageRight - (item.preferredX + item.measurement.width);
                var topInset = item.y - input.stage.y;
                var bottomInset = stageBottom - (item.y + item.measurement.height);
                if (item.anchor === 'right') {
                    item.preferredX = stageRight - size - Math.max(0, Math.min(rightInset, maxInset));
                } else if (item.anchor === 'left') {
                    item.preferredX = input.stage.x + Math.max(0, Math.min(leftInset, maxInset));
                }
                if (item.role !== 'arrow') {
                    item.y = !item.bottomRow ? input.stage.y + Math.max(0, Math.min(topInset, maxInset)) :
                        stageBottom - size - Math.max(0, Math.min(bottomInset, maxInset));
                }
                item.y = Math.min(item.y, stageBottom - size);
                item.minWidth = Math.min(item.minWidth, size);
                item.measurement = { state: 'known', width: size, height: size };
            });
        }
        // Frameless Classic buttons are hit areas around a small glyph, and their
        // authored areas overlap. Narrow them around the glyph so neighbours keep
        // their authored spacing instead of being pushed apart.
        if (controlsStyle === 'classic') {
            actionItems.forEach(function (item) {
                if (item.role === 'arrow') return;
                var action = findAction(actions, item.id);
                var glyph = NaN;
                if (action && typeof window !== 'undefined' && window.getComputedStyle) {
                    try { glyph = parseFloat(window.getComputedStyle(action, '::after').width); } catch (error) { glyph = NaN; }
                }
                var width = Number.isFinite(glyph) && glyph > 0 ? Math.ceil(glyph + 12) : NaN;
                if (!Number.isFinite(width) || width >= item.measurement.width) return;
                item.preferredX += (item.measurement.width - width) / 2;
                item.minWidth = Math.min(item.minWidth, width);
                item.measurement = { state: 'known', width: width, height: item.measurement.height };
            });
        }
        // The authored CSS may let a button stick out of the photo by a few pixels
        // (Classic in fullscreen does). It still belongs there: crop the hit area of a
        // frameless Classic button evenly, so its glyph stays put, and move others inside.
        actionItems.forEach(function (item) {
            var height = item.measurement.height;
            var out = Math.max(input.stage.y - item.y, item.y + height - input.stage.y - input.stage.height);
            if (item.role === 'arrow' || !(out > EPSILON) || height > input.stage.height + EPSILON) return;
            if (controlsStyle === 'classic' && out <= height / 4) {
                item.y += out;
                item.measurement = { state: 'known', width: item.measurement.width, height: height - 2 * out };
            } else {
                item.y = Math.max(input.stage.y, Math.min(item.y, input.stage.y + input.stage.height - height));
            }
        });
        // Buttons never leave their authored row (a top button stays on top);
        // within it they only slide apart from their corner. The two arrows
        // keep their side and one shared height and may only move down together.
        actionItems.forEach(function (item) {
            if (item.role === 'arrow') {
                item.lockX = true;
                item.group = 'arrows';
                // Place the arrows after the buttons so they can step down below them.
                item.order = actionItems.length - 0.5 + item.order * 0.001;
            } else {
                item.fixed = true;
            }
        });
        var topButtons = actionItems.filter(function (item) {
            return item.role !== 'arrow' && item.y < input.stage.y + input.stage.height / 2;
        });
        var topStack = boxItems.filter(function (item) {
            var box = findBox(boxes, item.id);
            return box && box.parentElement.classList.contains('jzsa-info-stack-top');
        });
        if (topButtons.length && topStack.length) {
            // Frameless Classic buttons show only their glyph, so the row is
            // as tall as the glyphs; framed buttons count with their frame.
            var visual = topButtons.map(function (item) {
                var top = item.y, height = item.measurement.height;
                var action = controlsStyle === 'classic' ? findAction(actions, item.id) : null;
                var glyph = NaN;
                if (action && typeof window !== 'undefined' && window.getComputedStyle) {
                    try { glyph = parseFloat(window.getComputedStyle(action, '::after').height); } catch (error) { glyph = NaN; }
                    if (Number.isFinite(glyph) && glyph > 0 && glyph < height) {
                        top += (height - glyph) / 2;
                        height = glyph;
                    }
                }
                return { top: top, bottom: top + height };
            });
            var bandTop = Math.min.apply(null, visual.map(function (row) { return row.top; }));
            var bandBottom = Math.max.apply(null, visual.map(function (row) { return row.bottom; }));
            // The first top line belongs in the row of the top buttons, even
            // where the authored CSS pushed the whole stack below them.
            topStack[0].rowBand = { y: bandTop, height: bandBottom - bandTop };
            topStack.slice(1).forEach(function (item) { item.followAfter = true; });
        }
        // Text keeps the same distance from the photo border as the buttons
        // (10px when there are none), never flush against the edge.
        var edgeInset = actionItems.length ? Math.min.apply(null, actionItems.map(function (item) {
            var x = Number.isFinite(item.preferredX) ? item.preferredX : input.stage.x;
            return Math.max(0, Math.min(x - input.stage.x, input.stage.x + input.stage.width - (x + item.measurement.width)));
        })) : 10;
        edgeInset = Math.min(Math.max(edgeInset, 4), 10);
        // Corner text keeps the authored inset only where a button on its side
        // shares its row; with no button there it starts at the edge inset.
        var stageRightEdge = input.stage.x + input.stage.width;
        boxItems.forEach(function (item) {
            if (item.anchor !== 'left' && item.anchor !== 'right') return;
            var rowTop = item.rowBand ? Math.min(item.rowBand.y, item.y) : item.y;
            var rowBottom = Math.max(item.rowBand ? item.rowBand.y + item.rowBand.height : 0, item.y + item.measurement.height);
            var sideButton = actionItems.some(function (action) {
                return action.role !== 'arrow' && action.anchor === item.anchor &&
                    action.y < rowBottom - EPSILON && action.y + action.measurement.height > rowTop + EPSILON;
            });
            if (sideButton) return;
            if (item.anchor === 'left' && Number.isFinite(item.preferredX)) {
                item.preferredX = Math.min(item.preferredX, input.stage.x + edgeInset);
            } else if (item.anchor === 'right' && Number.isFinite(item.preferredRight)) {
                item.preferredRight = Math.max(item.preferredRight, stageRightEdge - edgeInset);
            }
        });
        boxItems.forEach(function (item) {
            item.edgeInset = Number.isFinite(item.preferredX) ? Math.min(edgeInset, Math.max(0, item.preferredX - input.stage.x)) :
                Number.isFinite(item.preferredRight) ? Math.min(edgeInset, Math.max(0, input.stage.x + input.stage.width - item.preferredRight)) :
                edgeInset;
            if (item.after !== undefined && Number.isFinite(item.ellipsisHeight)) item.fullWidthShift = item.ellipsisHeight;
        });
        var gap = input.gap;
        // Degradation steps measure text clones, which forces layout. Build
        // them only when the authored sizes do not fit (most surfaces fit).
        function buildDegradationSteps(textItems) {
            var degradationSteps = [];
            degradationSteps.push({ id: 'reduce-spacing-1', gap: 4, changes: [] });
            degradationSteps.push({ id: 'reduce-spacing-2', gap: 2, changes: [] });
            if (sizePolicy && Number.isFinite(sizePolicy.fontSize)) {
                var fontChanges = textItems.map(function (item) {
                    var box = findBox(boxes, item.id);
                    if (!box) return null;
                    var currentFontSize = parseFloat(box.ownerDocument.defaultView.getComputedStyle(box).fontSize) || 16;
                    if (currentFontSize <= sizePolicy.fontSize) return null;
                    var measured = measureAtFontSize(box, sizePolicy.fontSize);
                    return measured ? { kind: 'resize', item: item.id,
                        minWidth: Math.min(item.measurement.width, Math.max(24, measured.width * 0.4)),
                        measurement: measured, wrap: item.wrap } : null;
                }).filter(Boolean);
                if (fontChanges.length) degradationSteps.push({ id: 'reduce-font-size', changes: fontChanges });
            }
            [0.8, 0.6].forEach(function (ratio) {
                var changes = textItems.map(function (item) {
                    var box = findBox(boxes, item.id);
                    var width = item.measurement.width * ratio;
                    if (!box || width < 24 || width >= item.measurement.width) return null;
                    var measured = measureAtWidth(box, width, item.measurement.width, 'normal', item.fontSize);
                    return measured ? { kind: 'resize', item: item.id, minWidth: Math.min(item.measurement.width, 80), measurement: measured, wrap: true } : null;
                }).filter(Boolean);
                if (changes.length) degradationSteps.push({ id: 'compact-information-' + Math.round(ratio * 100), changes: changes });
            });
            // Text that may wrap but cannot be shown whole keeps one line with
            // "..." before any information is hidden.
            var singleLine = textItems.filter(function (item) {
                return item.wrap && Number.isFinite(item.ellipsisWidth) && Number.isFinite(item.ellipsisHeight);
            }).map(function (item) {
                return { kind: 'resize', item: item.id, minWidth: item.minWidth, wrap: false,
                    measurement: { state: 'known', width: item.ellipsisWidth, height: item.ellipsisHeight } };
            });
            if (singleLine.length) degradationSteps.push({ id: 'single-line-information', changes: singleLine });
            textItems.slice().sort(function (a, b) { return a.priority - b.priority || (a.id < b.id ? -1 : 1); })
                .forEach(function (item) { degradationSteps.push({ id: 'hide-' + item.id, changes: [{ kind: 'hide', item: item.id }] }); });
            // Arrows and fullscreen/lightbox never give way to anything else here.
            actionItems.slice().sort(function (a, b) { return a.priority - b.priority || (a.id < b.id ? -1 : 1); })
                .slice(0, Math.max(0, actionItems.length - 1))
                .forEach(function (item) {
                    var element = findAction(actions, item.id);
                    if (!element || item.pinned || item.role === 'arrow' || item.priority >= 100) return;
                    degradationSteps.push({ id: 'hide-' + item.id, changes: [{ kind: 'hide', item: item.id }] });
                });
            degradationSteps.push({ id: 'image-only', changes: textItems.map(function (item) {
                return { kind: 'hide', item: item.id };
            }) });
            return degradationSteps;
        }

        function fitItems(items, obstacles) {
            if (!items.length) return { status: 'ok', placements: [], trace: [], reason: 'no-items' };
            var measuredRequests = new Set();
            var layoutInput = { stage: input.stage, visibleRect: input.visibleRect, obstacles: obstacles, items: items, gap: gap };
            for (var pass = 0; pass < 8; pass++) {
                var result = engine.computeLayout(layoutInput);
                if (result.status !== 'needs-measurement' || !result.unresolvedMeasurements.length) return result;
                for (var i = 0; i < result.unresolvedMeasurements.length; i++) {
                    var request = result.unresolvedMeasurements[i];
                    var key = request.id + ':' + request.width;
                    if (measuredRequests.has(key)) return { status: 'unfit', placements: [], reason: 'measurement-cycle', unresolvedMeasurements: [] };
                    measuredRequests.add(key);
                    var item = items.find(function (entry) { return entry.id === request.id; });
                    var box = item && findBox(boxes, request.id);
                    if (!item || !box) return result;
                    var measured = measureAtWidth(box, request.width, item.measurement.width, undefined, item.fontSize);
                    if (!measured) return result;
                    item.measurement = measured;
                }
            }
            return { status: 'unfit', placements: [], reason: 'measurement-limit', unresolvedMeasurements: [] };
        }

        function fitProgressively(items, steps) {
            if (typeof engine.computeProgressiveLayout !== 'function') return null;
            var measuredRequests = new Set();
            var layoutInput = { stage: input.stage, visibleRect: input.visibleRect, obstacles: input.obstacles,
                items: items, gap: gap, controlsStyle: controlsStyle, degradationSteps: steps };
            var result = null;
            for (var pass = 0; pass < 8; pass++) {
                result = engine.computeProgressiveLayout(layoutInput);
                if (result.status !== 'needs-measurement' || !result.unresolvedMeasurements.length) return result;
                var updated = 0;
                for (var i = 0; i < result.unresolvedMeasurements.length; i++) {
                    var request = result.unresolvedMeasurements[i];
                    var key = request.id + ':' + request.width;
                    if (measuredRequests.has(key)) return result;
                    measuredRequests.add(key);
                    var item = items.find(function (entry) { return entry.id === request.id; });
                    var box = item && findBox(boxes, request.id);
                    if (!item || !box) return result;
                    var measured = measureAtWidth(box, request.width, item.measurement.width, undefined, item.fontSize);
                    if (!measured) return result;
                    item.measurement = measured;
                    steps.forEach(function (step) {
                        step.changes.forEach(function (change) {
                            if (change.kind === 'resize' && change.item === request.id) change.measurement = measured;
                        });
                    });
                    updated++;
                }
                if (!updated) return result;
            }
            return result || { status: 'unfit', placements: [], reason: 'measurement-limit', unresolvedMeasurements: [] };
        }

        // Search controls and information together. If a preferred control row
        // blocks text, bounded backtracking can try another control placement
        // before declaring the complete layout unfit.
        function fitWithTexts(textItems) {
            var items = actionItems.concat(textItems);
            var fitted = fitProgressively(items, []);
            if (fitted && fitted.status !== 'ok') fitted = fitProgressively(items, buildDegradationSteps(textItems));
            return fitted;
        }
        var progressive = fitWithTexts(boxItems);
        if (progressive && progressive.status !== 'ok') {
            // Wrapped heights could not be settled: one line with "..." needs none.
            var oneLine = fitWithTexts(boxItems.map(function (item) {
                if (!item.wrap || !Number.isFinite(item.ellipsisWidth) || !Number.isFinite(item.ellipsisHeight)) return item;
                var single = Object.assign({}, item, { wrap: false, ellipsisFirst: true,
                    measurement: { state: 'known', width: item.ellipsisWidth, height: item.ellipsisHeight } });
                // A bottom line stays at the bottom although it is now lower.
                if (Number.isFinite(item.authoredBottom)) single.y = item.authoredBottom - item.ellipsisHeight;
                return single;
            }));
            if (oneLine.status === 'ok') {
                progressive = oneLine;
                progressive.degraded = (progressive.degraded || []).concat(['single-line-fallback']);
            } else {
                var buttonsOnly = fitWithTexts([]);
                if (buttonsOnly.status === 'ok') {
                    progressive = buttonsOnly;
                    progressive.hidden = (progressive.hidden || []).concat(boxItems.map(function (item) { return item.id; }));
                }
            }
        }
        if (progressive) {
            if (progressive.status === 'ok') {
                if (sizePolicy && (controlsResized || progressive.degraded.indexOf('reduce-font-size') >= 0)) {
                    progressive.sizePolicy = sizePolicy;
                    progressive.applyFontSize = progressive.degraded.indexOf('reduce-font-size') >= 0;
                    progressive.degraded = (progressive.degraded || []).concat(['size-zone-adjustment']);
                }
                return progressive;
            }
            // Even the buttons could not be placed: hide the texts, leave the
            // buttons where the stylesheet puts them, and warn administrators.
            var failed = safeImageOnlyPlan(host, engine, allowViewer, progressive.profile);
            if (failed && (!failed.profile || failed.profile.maxControls !== 0)) {
                failed.hidden = failed.hidden.filter(function (id) { return id.indexOf('action-') !== 0; });
            }
            return failed;
        }

        var combinedResult = fitItems(actionItems.concat(boxItems), input.obstacles);
        if (combinedResult.status === 'ok') return combinedResult;

        // Text may be physically too large for this surface. Keep its authored
        // CSS fallback and move controls only when their new positions avoid it.
        if (actionItems.length) {
            var currentBoxRects = boxItems.map(function (item) { return findBox(boxes, item.id); })
                .filter(measurable).map(rect);
            var safeActionResult = fitItems(actionItems, input.obstacles.concat(currentBoxRects));
            if (safeActionResult.status === 'ok') return { status: 'ok', placements: safeActionResult.placements,
                trace: safeActionResult.trace || [], reason: 'actions-placed-text-unfit', unresolvedMeasurements: [] };
        }

        // If controls cannot all move safely, retain their authored positions as
        // obstacles and still allow an independent text layout when it can fit.
        var actionBounds = actions.map(rect);
        var textResult = fitItems(boxItems, input.obstacles.concat(actionBounds));
        if (textResult.status === 'ok') return textResult;

        // Never fall back to an overlapping authored layout after every bounded
        // placement strategy has failed. Keep a focused control, suppress the
        // rest, and let the existing admin-only notice explain the degradation.
        return safeImageOnlyPlan(host, engine, allowViewer);
    }

    /** True when a plan keeps every element exactly where the authored CSS put it. */
    function planKeepsAuthoredLayout(host, result) {
        if (!result || result.status !== 'ok' || !Array.isArray(result.placements) ||
                (Array.isArray(result.hidden) && result.hidden.length) ||
                (Array.isArray(result.videoHidden) && result.videoHidden.length) || result.sizePolicy) return false;
        var slider = isSliderControlHost(host);
        var actions = Array.prototype.filter.call(host.querySelectorAll(slider ? SLIDER_ACTION_SELECTOR : TILE_ACTION_SELECTOR), measurable);
        var boxes = host.querySelectorAll(infoBoxSelector(host));
        return result.placements.every(function (placement) {
            if (placement.overflow === 'ellipsis' || placement.wrap) return false;
            var element = placement.id.indexOf('action-') === 0 ? findAction(actions, placement.id) : findBox(boxes, placement.id);
            if (!element) return false;
            var current = rect(element);
            return Math.abs(current.x - placement.rect.x) <= 0.5 && Math.abs(current.y - placement.rect.y) <= 0.5 &&
                Math.abs(current.width - placement.rect.width) <= 0.5 && Math.abs(current.height - placement.rect.height) <= 0.5;
        });
    }

    /** How much the authored CSS enlarges an element of the viewer; 1 for any other transform. */
    function authoredScale(element) {
        if (!element.closest('.jzsa-is-fullscreen, .jzsa-pseudo-fullscreen, .jzsa-lightbox-active')) return 1;
        var matrix = /^matrix\(([^,]+), 0, 0, ([^,]+),/.exec(element.ownerDocument.defaultView.getComputedStyle(element).transform || '');
        var scale = matrix ? parseFloat(matrix[1]) : 1;
        return matrix && scale > 1 && Math.abs(scale - parseFloat(matrix[2])) < 0.001 ? scale : 1;
    }

    var STEADY_TRANSITIONS = 'color, background-color, border-color, box-shadow';
    var MOVING_TRANSITION = /(^|[\s,])(all|inset|top|right|bottom|left|width|height|min-|max-|margin|padding|font)/;

    /**
     * Many themes animate every link and button ("a { transition: all 0.3s }"). A
     * control that glides to its place reports the old one, both when it is measured
     * and when the applied plan is checked, and one that fades in is not measured at
     * all. Such elements keep only the transitions of their colors.
     */
    function steadyTransitions(host) {
        var view = host.ownerDocument.defaultView;
        var selector = (isSliderControlHost(host) ? SLIDER_ACTION_SELECTOR : TILE_ACTION_SELECTOR) + ', ' + infoBoxSelector(host) +
            ', :scope > .jzsa-info-stack-top, :scope > .jzsa-info-stack-bottom';
        Array.prototype.forEach.call(host.querySelectorAll(selector), function (element) {
            var style = view.getComputedStyle(element);
            if (!MOVING_TRANSITION.test(style.transitionProperty || '') || !/[1-9]/.test(style.transitionDuration + style.transitionDelay)) return;
            element.style.setProperty('transition-property', STEADY_TRANSITIONS, 'important');
        });
    }

    /** Apply a complete plan atomically; return a function restoring authored styles. */
    function apply(host, result) {
        if (!host || !result || result.status !== 'ok' || !Array.isArray(result.placements)) return null;
        var slider = isSliderControlHost(host);
        var actionSelector = slider ? SLIDER_ACTION_SELECTOR : TILE_ACTION_SELECTOR;
        var actions = Array.prototype.filter.call(host.querySelectorAll(actionSelector), measurable);
        var boxes = host.querySelectorAll(infoBoxSelector(host));
        var entries = [];
        for (var i = 0; i < result.placements.length; i++) {
            var placement = result.placements[i];
            var action = placement.id.indexOf('action-') === 0;
            var box = action ? findAction(actions, placement.id) : findBox(boxes, placement.id);
            if (!box || !placement.rect || ![placement.rect.x, placement.rect.y, placement.rect.width, placement.rect.height].every(Number.isFinite) ||
                    placement.rect.width <= 0 || placement.rect.height <= 0) return null;
            entries.push({ box: box, rect: placement.rect, action: action, overflow: placement.overflow, wrap: placement.wrap, fill: placement.fill,
                standalone: !action && box.parentElement === host });
        }
        (Array.isArray(result.hidden) ? result.hidden : []).forEach(function (id) {
            var action = id.indexOf('action-') === 0;
            var element = action ? findAction(actions, id) : findBox(boxes, id);
            if (element && !entries.some(function (entry) { return entry.box === element; })) {
                entries.push({ box: element, hidden: true, action: action, standalone: false });
            }
        });
        // Hidden under a video's control bar: room is not missing, so no warning.
        (Array.isArray(result.videoHidden) ? result.videoHidden : []).forEach(function (id) {
            var element = findBox(boxes, id);
            if (element && !entries.some(function (entry) { return entry.box === element; })) {
                entries.push({ box: element, hidden: true, videoBar: true, action: false, standalone: false });
            }
        });
        var saved = [];
        var attributes = [];
        var originalStyleAttributes = new Map();
        function setAttribute(element, name, value) {
            attributes.push({ element: element, name: name, value: element.hasAttribute(name) ? element.getAttribute(name) : null });
            if (value === null) element.removeAttribute(name);
            else element.setAttribute(name, value);
        }
        function set(element, property, value) {
            if (!originalStyleAttributes.has(element)) {
                originalStyleAttributes.set(element, element.hasAttribute('style') ? element.getAttribute('style') : null);
            }
            saved.push({ element: element, property: property, value: element.style.getPropertyValue(property),
                priority: element.style.getPropertyPriority(property) });
            element.style.setProperty(property, value, 'important');
        }
        function restore() {
            saved.reverse().forEach(function (item) {
                if (item.value) item.element.style.setProperty(item.property, item.value, item.priority);
                else item.element.style.removeProperty(item.property);
            });
            saved.length = 0;
            originalStyleAttributes.forEach(function (value, element) {
                if (value === null && !(element.getAttribute('style') || '').trim()) element.removeAttribute('style');
            });
            originalStyleAttributes.clear();
            attributes.forEach(function (item) {
                if (item.value === null) item.element.removeAttribute(item.name);
                else item.element.setAttribute(item.name, item.value);
            });
            attributes.length = 0;
        }
        var stacks = [];
        entries.forEach(function (entry) {
            if (entry.hidden || entry.action || entry.standalone) return;
            var stack = entry.box.parentElement;
            if (stacks.indexOf(stack) >= 0) return;
            stacks.push(stack);
            var computed = stack.ownerDocument.defaultView.getComputedStyle(stack);
            var visual = { transform: computed.transform, origin: computed.transformOrigin,
                pointerEvents: computed.pointerEvents, zIndex: computed.zIndex };
            setAttribute(stack, 'data-jzsa-layout-active', 'v1');
            set(stack, 'transform', visual.transform);
            set(stack, 'transform-origin', visual.origin);
            set(stack, 'pointer-events', visual.pointerEvents);
            set(stack, 'z-index', visual.zIndex);
            ['top', 'right', 'bottom', 'left'].forEach(function (property) { set(stack, property, '0px'); });
            set(stack, 'position', 'absolute');
            set(stack, 'display', 'block');
        });
        if (result.sizePolicy && result.sizePolicy.active) {
            entries.forEach(function (entry) {
                if (entry.hidden) return;
                if (entry.action) {
                    set(entry.box, '--jzsa-layout-control-glyph', result.sizePolicy.glyphSize + 'px');
                    set(entry.box, '--jzsa-layout-control-mask-size', result.sizePolicy.glyphSize + 'px ' + result.sizePolicy.glyphSize + 'px');
                } else if (result.applyFontSize && Number.isFinite(result.sizePolicy.fontSize)) {
                    var currentFontSize = parseFloat(entry.box.ownerDocument.defaultView.getComputedStyle(entry.box).fontSize);
                    var fontSize = Number.isFinite(currentFontSize) ? Math.min(currentFontSize, result.sizePolicy.fontSize) : result.sizePolicy.fontSize;
                    set(entry.box, 'font-size', fontSize + 'px');
                }
            });
        }
        // A narrowed line ends with "..."; a wrapped one may use more lines.
        function fitLines(box, entry) {
            if (entry.overflow === 'ellipsis') {
                set(box, 'white-space', 'nowrap');
                set(box, 'overflow', 'hidden');
                set(box, 'text-overflow', 'ellipsis');
                var boxStyle = box.ownerDocument.defaultView.getComputedStyle(box);
                ['left', 'right'].forEach(function (side) {
                    var padding = parseFloat(boxStyle.getPropertyValue('padding-' + side));
                    set(box, 'padding-' + side, (Number.isFinite(padding) ? Math.min(4, padding) : 4) + 'px');
                });
            } else if (entry.wrap) {
                set(box, 'white-space', 'normal');
            }
        }
        var metrics = new Map();
        var invalidStack = stacks.some(function (stack) {
            var bounds = rect(stack);
            var xScale = zoomOf(bounds.width, stack.offsetWidth);
            var yScale = zoomOf(bounds.height, stack.offsetHeight);
            if (!Number.isFinite(xScale) || xScale <= 0 || !Number.isFinite(yScale) || yScale <= 0) return true;
            metrics.set(stack, { bounds: bounds, xScale: xScale, yScale: yScale });
            return false;
        });
        if (invalidStack) { restore(); return null; }
        entries.forEach(function (entry) {
            var box = entry.box;
            if (entry.hidden || entry.action || entry.standalone) return;
            var stack = box.parentElement;
            var m = metrics.get(stack);
            set(box, 'position', 'absolute');
            set(box, 'box-sizing', 'border-box');
            set(box, 'left', ((entry.rect.x - m.bounds.x) / m.xScale - stack.clientLeft) + 'px');
            set(box, 'top', ((entry.rect.y - m.bounds.y) / m.yScale - stack.clientTop) + 'px');
            set(box, 'right', 'auto');
            set(box, 'bottom', 'auto');
            set(box, 'width', entry.rect.width / m.xScale + 'px');
            set(box, 'height', entry.rect.height / m.yScale + 'px');
            set(box, 'max-width', 'none');
            set(box, 'min-width', '0');
            fitLines(box, entry);
            if (entry.fill) {
                // Two lines fill the height of the controls beside them.
                set(box, 'display', 'flex');
                set(box, 'flex-direction', 'column');
                set(box, 'justify-content', 'center');
                // The padding gives way, so the box is no taller than the button.
                set(box, 'padding-top', '0px');
                set(box, 'padding-bottom', '0px');
            }
            ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'].forEach(function (property) {
                set(box, property, '0px');
            });
            set(box, 'transform', 'none');
        });
        var hostBounds = rect(host);
        var hostXScale = zoomOf(hostBounds.width, host.offsetWidth);
        var hostYScale = zoomOf(hostBounds.height, host.offsetHeight);
        if (!Number.isFinite(hostXScale) || hostXScale <= 0 || !Number.isFinite(hostYScale) || hostYScale <= 0) {
            restore(); return null;
        }
        entries.forEach(function (entry) {
            if (entry.hidden) {
                set(entry.box, 'display', 'none');
                setAttribute(entry.box, 'aria-hidden', 'true');
                if (entry.action) setAttribute(entry.box, 'tabindex', '-1');
                if (entry.videoBar) setAttribute(entry.box, 'data-jzsa-under-video-bar', 'true');
                return;
            }
            if (!entry.action && !entry.standalone) return;
            var button = entry.box;
            set(button, 'position', 'absolute');
            set(button, 'box-sizing', 'border-box');
            set(button, 'left', ((entry.rect.x - hostBounds.x) / hostXScale - host.clientLeft) + 'px');
            set(button, 'top', ((entry.rect.y - hostBounds.y) / hostYScale - host.clientTop) + 'px');
            set(button, 'right', 'auto');
            set(button, 'bottom', 'auto');
            // The viewer enlarges its controls with a scale. Keep it, or their icons and
            // text shrink back to the inline size inside the larger box.
            var enlarged = authoredScale(button);
            set(button, 'width', entry.rect.width / hostXScale / enlarged + 'px');
            set(button, 'height', entry.rect.height / hostYScale / enlarged + 'px');
            // Themes often give every button a minimum size, a maximum size or padding.
            set(button, 'max-width', 'none');
            if (entry.standalone) fitLines(button, entry);
            if (entry.action) {
                ['min-width', 'min-height'].forEach(function (property) { set(button, property, '0px'); });
                set(button, 'max-height', 'none');
                var buttonStyle = button.ownerDocument.defaultView.getComputedStyle(button);
                [['left', 'right', button.offsetWidth], ['top', 'bottom', button.offsetHeight]].forEach(function (axis) {
                    var padding = (parseFloat(buttonStyle.getPropertyValue('padding-' + axis[0])) || 0) +
                        (parseFloat(buttonStyle.getPropertyValue('padding-' + axis[1])) || 0);
                    if (padding && padding >= axis[2]) {
                        set(button, 'padding-' + axis[0], '0px');
                        set(button, 'padding-' + axis[1], '0px');
                    }
                });
            }
            ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'].forEach(function (property) {
                set(button, property, '0px');
            });
            set(button, 'transform', enlarged === 1 ? 'none' : 'scale(' + enlarged + ')');
            set(button, 'transform-origin', '0 0');
            set(button, 'translate', 'none');
        });
        // A theme's transforms or unsupported geometry must never yield a partial plan.
        var mismatch = entries.some(function (entry) {
            if (entry.hidden) return false;
            var actual = rect(entry.box);
            return Math.abs(actual.x - entry.rect.x) > 1 || Math.abs(actual.y - entry.rect.y) > 1 ||
                Math.abs(actual.width - entry.rect.width) > 1 || Math.abs(actual.height - entry.rect.height) > 1;
        });
        if (mismatch) { restore(); return null; }
        var warningReasons = Array.isArray(result.hidden) ? result.hidden.slice() : [];
        if (Array.isArray(result.degraded)) warningReasons = warningReasons.concat(result.degraded);
        var hiddenElements = entries.filter(function (entry) { return entry.hidden && !entry.videoBar; }).map(function (entry) { return entry.box; });
        setDegradationState(host, warningReasons, undefined, describeDegradation(hiddenElements, result.degraded, warningTexts(host)));
        return function (preserveWarningState) {
            restore();
            if (false !== preserveWarningState) setDegradationState(host, []);
        };
    }

    // Swipers can be removed by page builders without receiving destroy().
    // Share one observer per document rather than one per gallery. An album that is
    // only moved, or put back soon, keeps its layout, just as it keeps its video players.
    var REMOVED_HOST_GRACE_MS = 1000;

    function trackAttachment(host, dispose) {
        var doc = host.ownerDocument;
        var view = doc.defaultView;
        if (typeof view.MutationObserver !== 'function') return function () {};
        var registry = documents.get(doc);
        if (!registry) {
            registry = { controllers: new Map(), removals: new Map(), observer: null };
            registry.observer = new view.MutationObserver(function (records) {
                registry.controllers.forEach(function (stops, element) {
                    if (element.isConnected) {
                        view.clearTimeout(registry.removals.get(element));
                        registry.removals.delete(element);
                    } else if (!registry.removals.has(element) && records.some(function (record) {
                        return Array.prototype.some.call(record.removedNodes, function (node) {
                            return node === element || (typeof node.contains === 'function' && node.contains(element));
                        });
                    })) {
                        registry.removals.set(element, view.setTimeout(function () {
                            registry.removals.delete(element);
                            if (!element.isConnected) Array.from(stops).forEach(function (stop) { stop(); });
                        }, REMOVED_HOST_GRACE_MS));
                    }
                });
            });
            registry.observer.observe(doc.documentElement, { childList: true, subtree: true });
            documents.set(doc, registry);
        }
        var stops = registry.controllers.get(host);
        if (!stops) { stops = new Set(); registry.controllers.set(host, stops); }
        stops.add(dispose);
        return function () {
            stops.delete(dispose);
            if (stops.size) return;
            registry.controllers.delete(host);
            view.clearTimeout(registry.removals.get(host));
            registry.removals.delete(host);
            if (!registry.controllers.size) {
                registry.observer.disconnect();
                documents.delete(doc);
            }
        };
    }

    /** One controller per host; callers invalidate it when text or mode changes. */
    /**
     * The slideshow progress bar is a small extra under the counter. Where a
     * small surface pushes it into a button (for example the lightbox close
     * button), hide it; the play button still shows the slideshow state.
     * Returns a function restoring it, or null when nothing was hidden.
     */
    function hideCollidingProgress(host) {
        var progress = host.querySelector(':scope > .swiper-slideshow-progress');
        if (!progress || !measurable(progress)) return null;
        var bar = rect(progress);
        var collides = Array.prototype.some.call(host.querySelectorAll(SLIDER_ACTION_SELECTOR), function (control) {
            if (!measurable(control)) return false;
            var other = rect(control);
            return bar.x < other.x + other.width - EPSILON && other.x < bar.x + bar.width - EPSILON &&
                bar.y < other.y + other.height - EPSILON && other.y < bar.y + bar.height - EPSILON;
        });
        if (!collides) return null;
        var value = progress.style.getPropertyValue('visibility');
        var priority = progress.style.getPropertyPriority('visibility');
        progress.style.setProperty('visibility', 'hidden', 'important');
        return function () {
            if (value) progress.style.setProperty('visibility', value, priority);
            else progress.style.removeProperty('visibility');
        };
    }

    function createController(host, engine, allowViewer) {
        var view = host.ownerDocument.defaultView;
        var restore = null;
        var frame = null;
        var disposed = false;
        var observedTargets = new Set();
        var layoutTargetSelector = '.jzsa-info-box, .swiper-pagination, .swiper-button-prev, .swiper-button-next, ' +
            '.swiper-button-fullscreen, .swiper-button-lightbox, .swiper-button-external-link, .swiper-button-download, ' +
            '.swiper-button-play-pause, .jzsa-lightbox-close, .swiper-slideshow-progress, .jzsa-activity-container, ' +
            '.plyr__control--overlaid, .plyr__controls';
        var observer = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(schedule) : null;
        function observeLayoutTargets() {
            if (!observer) return;
            observedTargets.forEach(function (element) {
                if (host.contains(element)) return;
                observer.unobserve(element);
                observedTargets.delete(element);
            });
            Array.prototype.forEach.call(host.querySelectorAll(layoutTargetSelector), function (element) {
                if (observedTargets.has(element)) return;
                // Carousel tile text belongs to the tile controller. Observing it
                // here makes the two controllers wake each other up.
                if (element.classList.contains('jzsa-info-box') && element.closest('.swiper-slide')) return;
                observedTargets.add(element);
                observer.observe(element);
            });
        }
        function refresh() {
            frame = null;
            if (disposed) return;
            if (restore) { restore(false); restore = null; }
            if (!host.isConnected) return;
            observeLayoutTargets();
            steadyTransitions(host);
            var result = plan(host, engine, allowViewer);
            if (result && result.status === 'ok') {
                // CSS of the site can keep a plan from being applied. That says nothing
                // about room, so the controls stay where the plugin's CSS puts them.
                restore = apply(host, result);
                if (!restore) setDegradationState(host, []);
            } else {
                setDegradationState(host, []);
            }
            var restoreProgress = hideCollidingProgress(host);
            if (restoreProgress) {
                var restorePlan = restore;
                restore = function (preserveWarningState) {
                    restoreProgress();
                    if (restorePlan) restorePlan(preserveWarningState);
                };
            }
        }
        function schedule() {
            if (!disposed && frame === null) frame = view.requestAnimationFrame(refresh);
        }
        if (observer) observer.observe(host);
        var stateObserver = typeof view.MutationObserver === 'function' ? new view.MutationObserver(schedule) : null;
        if (stateObserver) stateObserver.observe(host, { attributes: true, attributeFilter: ['class', 'data-jzsa-controls-style'] });
        host.addEventListener('pointerenter', schedule);
        host.addEventListener('pointerleave', schedule);
        host.addEventListener('pointerup', schedule);
        host.addEventListener('touchend', schedule);
        host.addEventListener('focusin', schedule);
        host.addEventListener('focusout', schedule);
        view.addEventListener('resize', schedule);
        if (host.ownerDocument.fonts && host.ownerDocument.fonts.ready) host.ownerDocument.fonts.ready.then(schedule);
        schedule();
        var untrack = function () {};
        function dispose() {
            if (disposed) return;
            disposed = true;
            if (frame !== null) view.cancelAnimationFrame(frame);
            if (observer) observer.disconnect();
            observedTargets.clear();
            if (stateObserver) stateObserver.disconnect();
            host.removeEventListener('pointerenter', schedule);
            host.removeEventListener('pointerleave', schedule);
            host.removeEventListener('pointerup', schedule);
            host.removeEventListener('touchend', schedule);
            host.removeEventListener('focusin', schedule);
            host.removeEventListener('focusout', schedule);
            view.removeEventListener('resize', schedule);
            if (restore) restore();
            restore = null;
            setDegradationState(host, []);
            untrack();
        }
        untrack = trackAttachment(host, dispose);
        return Object.freeze({ schedule: schedule, dispose: dispose });
    }

    var TILE_FRAME_BUDGET_MS = 6;

    /** One scheduler per album, even when it contains many thumbnail tiles. */
    function createTileController(album, engine, selector) {
        var view = album.ownerDocument.defaultView;
        var restores = new Map();
        var known = new Set();
        var visible = new Set();
        var observedRootObstacles = new Set();
        var frame = null;
        var disposed = false;
        // Interaction and visibility changes only affect their own tiles. A full
        // refresh replans every visible tile, which is too slow to run on every
        // pointerover in a dense gallery.
        var fullRefresh = false;
        var dirtyTiles = new Set();
        var lastInteractedTile = null;
        var obstructedTiles = new Set();
        var rootObstacleSelector = ':scope > .swiper-button-prev, :scope > .swiper-button-next, ' +
            ':scope > .swiper-button-fullscreen, :scope > .swiper-button-lightbox, :scope > .swiper-button-external-link, ' +
            ':scope > .swiper-button-download, :scope > .swiper-button-play-pause, :scope > .swiper-pagination, ' +
            ':scope > .jzsa-activity-container, :scope > .jzsa-lightbox-close, :scope > .swiper-slideshow-progress';
        var intersection = typeof view.IntersectionObserver === 'function' ? new view.IntersectionObserver(function (entries) {
            if (disposed) return;
            entries.forEach(function (entry) {
                if (entry.isIntersecting) visible.add(entry.target);
                else visible.delete(entry.target);
                scheduleTile(entry.target);
            });
        }) : null;
        function syncTiles() {
            var current = new Set(album.querySelectorAll(selector));
            known.forEach(function (tile) {
                if (current.has(tile)) return;
                if (intersection) intersection.unobserve(tile);
                restoreTile(tile);
                obstructedTiles.delete(tile);
                known.delete(tile);
                visible.delete(tile);
                dirtyTiles.delete(tile);
                if (lastInteractedTile === tile) lastInteractedTile = null;
            });
            current.forEach(function (tile) {
                if (known.has(tile)) return;
                known.add(tile);
                if (intersection) intersection.observe(tile);
                else visible.add(tile);
            });
            if (observeRootObstacles()) schedule();
        }
        function markInteractedTile(event) {
            var target = event.target;
            if (!target || typeof target.closest !== 'function') return;
            var tile = target.closest('.jzsa-gallery-item, .swiper-slide');
            if (tile && known.has(tile)) {
                visible.add(tile);
                if (lastInteractedTile && lastInteractedTile !== tile && known.has(lastInteractedTile)) {
                    scheduleTile(lastInteractedTile);
                }
                lastInteractedTile = tile;
                scheduleTile(tile);
            }
        }
        /** A tap or click changes only the tile it happened on (or, outside tiles, anything). */
        function scheduleEventTile(event) {
            var target = event && event.target;
            var tile = target && typeof target.closest === 'function' ? target.closest('.jzsa-gallery-item, .swiper-slide') : null;
            if (!tile || !known.has(tile)) { schedule(); return; }
            if (lastInteractedTile && lastInteractedTile !== tile && known.has(lastInteractedTile)) scheduleTile(lastInteractedTile);
            lastInteractedTile = tile;
            scheduleTile(tile);
        }
        function clear() {
            restores.forEach(function (restore) { restore(false); });
            restores.clear();
            known.forEach(function (tile) { setDegradationState(tile, []); });
        }
        function restoreTile(tile) {
            var restore = restores.get(tile);
            if (restore) restore(false);
            restores.delete(tile);
            setDegradationState(tile, []);
        }
        function refresh() {
            frame = null;
            if (disposed) return;
            var full = fullRefresh;
            var tiles = full ? visible : new Set(dirtyTiles);
            fullRefresh = false;
            dirtyTiles.clear();
            if (full) clear();
            if (!album.isConnected) return;
            var viewport = { x: 0, y: 0, right: view.innerWidth, bottom: view.innerHeight };
            var started = view.performance.now();
            sharedControls = {};
            try {
                tiles.forEach(function (tile) {
                    // Scrolling brings in a whole row at once: the rest of it waits for the next frame.
                    if (!full && view.performance.now() - started > TILE_FRAME_BUDGET_MS) { scheduleTile(tile); return; }
                    if (!full) restoreTile(tile);
                    if (!visible.has(tile) || !known.has(tile)) return;
                    var r = rect(tile);
                    if (r.x >= viewport.right || r.y >= viewport.bottom || r.x + r.width <= viewport.x ||
                            r.y + r.height <= viewport.y) return;
                    steadyTransitions(tile);
                    var result = plan(tile, engine);
                    // Most tiles already fit. Writing their unchanged geometry would
                    // force a layout per tile while scrolling a large gallery.
                    if (!result || result.status !== 'ok' || planKeepsAuthoredLayout(tile, result)) {
                        setDegradationState(tile, []);
                        return;
                    }
                    var restore = apply(tile, result);
                    if (restore) restores.set(tile, restore);
                    else setDegradationState(tile, []);
                });
            } finally {
                sharedControls = null;
            }
        }
        function schedule() {
            fullRefresh = true;
            if (!disposed && frame === null) frame = view.requestAnimationFrame(refresh);
        }
        function scheduleTile(tile) {
            dirtyTiles.add(tile);
            if (!disposed && frame === null) frame = view.requestAnimationFrame(refresh);
        }
        /**
         * Tiles moved (for example during a carousel swipe). A moving tile keeps
         * its own plan; only tiles that meet or leave a shared album control
         * need a new one, so a swipe does not replan every slide in each frame.
         */
        function scheduleMoved() {
            if (disposed || fullRefresh) return;
            var scope = album.closest('.jzsa-gallery-wrapper, .jzsa-gallery-shell') || album;
            var shared = Array.prototype.filter.call(scope.querySelectorAll(CONTROL_SELECTOR), function (element) {
                return !element.closest('.jzsa-gallery-item, .swiper-slide') && measurable(element);
            }).map(rect);
            visible.forEach(function (tile) {
                var r = rect(tile);
                var near = { x: r.x - 6, y: r.y - 6, width: r.width + 12, height: r.height + 12 };
                var hit = shared.some(function (obstacle) {
                    return near.x < obstacle.x + obstacle.width - EPSILON && obstacle.x < near.x + near.width - EPSILON &&
                        near.y < obstacle.y + obstacle.height - EPSILON && obstacle.y < near.y + near.height - EPSILON;
                });
                if (hit || obstructedTiles.has(tile)) scheduleTile(tile);
                if (hit) obstructedTiles.add(tile);
                else obstructedTiles.delete(tile);
            });
        }
        var observer = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(function () { schedule(); }) : null;
        if (observer) observer.observe(album);
        // The album's own controller restores and reapplies these controls on each
        // refresh. Only a net change to an attribute should replan the tiles.
        var rootObstacleObserver = typeof view.MutationObserver === 'function' ? new view.MutationObserver(function (records) {
            var first = new Map();
            records.forEach(function (record) {
                var key = record.target;
                if (!first.has(key)) first.set(key, new Map());
                if (!first.get(key).has(record.attributeName)) first.get(key).set(record.attributeName, record.oldValue);
            });
            var changed = false;
            first.forEach(function (attributes, element) {
                attributes.forEach(function (oldValue, name) {
                    if (element.getAttribute(name) !== oldValue) changed = true;
                });
            });
            if (changed) schedule();
        }) : null;
        function observeRootObstacles() {
            var changed = false;
            // A MutationObserver cannot stop watching one element, but it does not keep a
            // removed one alive.
            observedRootObstacles.forEach(function (element) {
                if (album.contains(element)) return;
                if (observer) observer.unobserve(element);
                observedRootObstacles.delete(element);
            });
            Array.prototype.forEach.call(album.querySelectorAll(rootObstacleSelector), function (element) {
                if (observedRootObstacles.has(element)) return;
                observedRootObstacles.add(element);
                if (observer) observer.observe(element);
                if (rootObstacleObserver) rootObstacleObserver.observe(element, {
                    attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style', 'aria-hidden', 'hidden']
                });
                changed = true;
            });
            return changed;
        }
        var stateObserver = typeof view.MutationObserver === 'function' ? new view.MutationObserver(schedule) : null;
        if (stateObserver) stateObserver.observe(album, { attributes: true, attributeFilter: ['class', 'data-jzsa-controls-style'] });
        var mutation = typeof view.MutationObserver === 'function' ? new view.MutationObserver(function (records) {
            var changed = records.some(function (record) {
                return Array.prototype.some.call(record.addedNodes, hasTile) || Array.prototype.some.call(record.removedNodes, hasTile);
            });
            if (changed) { syncTiles(); schedule(); }
            else if (observeRootObstacles()) schedule();
        }) : null;
        function hasTile(node) {
            return node.nodeType === 1 && (node.matches('.jzsa-gallery-item, .swiper-slide') ||
                !!node.querySelector('.jzsa-gallery-item, .swiper-slide'));
        }
        if (mutation) mutation.observe(album, { childList: true, subtree: true });
        album.addEventListener('pointerover', markInteractedTile, true);
        album.addEventListener('pointerup', scheduleEventTile, true);
        album.addEventListener('focusin', markInteractedTile, true);
        album.addEventListener('touchstart', markInteractedTile, { capture: true, passive: true });
        album.addEventListener('touchend', scheduleEventTile, { capture: true, passive: true });
        view.addEventListener('resize', schedule);
        if (!intersection) view.addEventListener('scroll', schedule, true);
        if (album.ownerDocument.fonts && album.ownerDocument.fonts.ready) album.ownerDocument.fonts.ready.then(schedule);
        syncTiles();
        schedule();
        var untrack = function () {};
        function dispose() {
            if (disposed) return;
            disposed = true;
            if (frame !== null) view.cancelAnimationFrame(frame);
            if (observer) observer.disconnect();
            if (rootObstacleObserver) rootObstacleObserver.disconnect();
            if (stateObserver) stateObserver.disconnect();
            if (intersection) intersection.disconnect();
            if (mutation) mutation.disconnect();
            view.removeEventListener('resize', schedule);
            if (!intersection) view.removeEventListener('scroll', schedule, true);
            album.removeEventListener('pointerover', markInteractedTile, true);
            album.removeEventListener('pointerup', scheduleEventTile, true);
            album.removeEventListener('focusin', markInteractedTile, true);
            album.removeEventListener('touchstart', markInteractedTile, true);
            album.removeEventListener('touchend', scheduleEventTile, true);
            clear();
            known.clear();
            visible.clear();
            observedRootObstacles.clear();
            untrack();
        }
        untrack = trackAttachment(album, dispose);
        return Object.freeze({ schedule: schedule, scheduleMoved: scheduleMoved, dispose: dispose });
    }

    return Object.freeze({ snapshot: snapshot, measureAtWidth: measureAtWidth, plan: plan, apply: apply,
        setExternalDegradation: setExternalDegradation, hideCollidingProgress: hideCollidingProgress,
        createController: createController, createTileController: createTileController });
}));
