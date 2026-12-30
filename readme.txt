=== Shared Albums for Google Photos & Apple iCloud ===
Contributors: janzeman
Tags: google-photos, icloud, gallery, album, embed
Requires at least: 5.5
Tested up to: 7.2
Requires PHP: 7.0
Stable tag: 3.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Embed shared Google Photos and Apple iCloud albums in WordPress. No extra uploads. Update your album, not your website.

== Description ==

**Your existing albums. No extra uploads.**  
**More sharing. Less clutter.**  
**Beautiful galleries.**

Turn your existing Google Photos and Apple iCloud albums into beautiful WordPress galleries, sliders, and carousels - without importing photos or videos into the WordPress Media Library.

= Why Shared Albums? =

* **Save hosting space** - Keep your photos where they already are, without storing another full copy of your collection on your website.
* **Less work, less clutter** - Update the original album, not your website. No repeated uploads or gallery rebuilding.
* **Easy collaboration** - Anyone who can add photos to the shared album can contribute to your website gallery without a WordPress account.
* **Small or large albums** - From a handful of family photos to collections of up to 1,000 photos and videos per album.
* **Two sources, one shortcode** - Google Photos and Apple iCloud share the same shortcode, layouts, and options.

= Beautiful Galleries, Your Way =

* Responsive galleries, sliders, and carousels with lightbox and fullscreen viewing.
* Photos and videos, slideshows, and mosaic thumbnails.
* Mobile-friendly touch gestures, zoom, and navigation.
* Customizable captions, descriptions, dates, counters, buttons, and camera details.
* Flexible layouts, colors, spacing, and controls, with support for custom CSS.
* Choose Classic, Soft, Circular, or Outline controls per shortcode or set a site-wide default.
* Keep the album's order, shuffle it, or sort by date taken, oldest or newest first.
* Caching, lazy loading, and progressive image loading.

= Get Started in Three Simple Steps =

1. Share an album by link in Google Photos or Apple iCloud.
2. Copy the public share link into a shortcode.
3. Add the shortcode to your WordPress page or post.

The built-in Guide, live Shortcode Playground, ready-to-use examples, and parameter reference help you find the right look for your website.

= Built for Users. Shaped by Users. =

Shared Albums began with a real need: sharing a large photo collection on a community website without paying for storage for a second copy. Today, it is free and open source, shaped by the people who use it - photographers, bloggers, families, clubs, schools, and communities.

Missing a feature? Just ask on the [support forum](https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/).

= Community Inspiration =

Browse, copy, and adapt real shortcode examples from other users. Rate useful examples, share your own, and optionally link to your website. The Community Directory is entirely optional; no membership is needed to use the gallery features.

== Installation ==

1. Install and activate the plugin.
2. Open the new `Shared Albums` menu in WordPress admin.
3. Start with the Guide page and its live examples.

== Screenshots ==

1. Beautiful responsive photo galleries with justified layout
2. Photo slider with mosaic thumbnails, comments and reactions
3. Immersive lightbox experience
4. Carousel with photos and videos
5. Responsive mobile galleries with customizable photo information
6. Quick Onboarding - create your first gallery in minutes
7. Interactive shortcode playground with live preview
8. Fullscreen slideshow with mosaic thumbnails

== Frequently Asked Questions ==

= Do I need to upload my photos to WordPress? =

No. Photos and videos come from your publicly shared Google Photos or Apple iCloud album, without importing them into the WordPress Media Library.

= Does the plugin use storage on my web hosting? =

No full copy of your album is needed. Album data and image URLs are cached in the WordPress database. Small iCloud gallery thumbnails are also cached locally by default (500 MB limit); you can disable or clear this thumbnail cache under Settings > Plugin Cache.

= What happens when I update my shared album? =

No new uploads or shortcode edits are needed. How soon a change appears depends on the source:

* **Apple iCloud:** while the page is visited, the plugin checks the album about every 12 minutes, because iCloud photo links expire after about 15 minutes. It picks up added, removed and replaced photos, edited captions and a changed album title. The first visit after a quiet period may still show the old version, the next one shows the new.
* **Google Photos:** the album is read again when its cache expires. The default is 7 days (album-cache-refresh="168"). Use a shorter time in hours, for example album-cache-refresh="24", if the album changes often.

To see a change right away, update the page or post that contains the shortcode (this clears its album cache), or clear it under Settings > Plugin Cache (Clear Album Data). If you use a page cache plugin, clear that cache too.

= Can other people contribute photos without access to WordPress? =

Yes. Anyone with permission to add photos to the original shared album can contribute without a WordPress account. The album must be publicly shared by link.

= Is Shared Albums free? =

Yes. Shared Albums is free and open source, licensed under the GPL. The Community Directory is optional.

= Does this work with private albums? =

No. The album must be shared by link: in Google Photos with Create link, in iCloud with Public Website turned on. The source pages in the plugin's admin menu show the exact steps.

= How many photos can I embed? =

The plugin shows up to 1,000 photos and videos per album, from Google Photos and iCloud alike. Use limit to show fewer, and order="newest", order="oldest" or order="shuffle" to choose which ones are shown.
When an album has more items than are shown, a notice with a link to the whole album appears above and below it (see album-more-link).

= Will this slow down my site? =

It is designed to be light in normal use.
Album data is cached, images load progressively, and visitors do not download the whole album at once.

= Can I customize the appearance? =

Yes. The plugin includes ready-made examples and many presentation options.
You can also add your own CSS when you want full visual control.

= Does it work on mobile? =

Yes. The gallery is responsive and supports touch gestures, fullscreen viewing, and mobile-friendly navigation.

= Can I show long photo descriptions? =

Google Photos shared albums provide up to 100 characters of each photo description, so longer text is truncated before the plugin receives it. `info-wrap="true"` can wrap the available text but cannot restore text Google Photos omits. iCloud uses the caption from the shared post where each photo was added.

= Is this an official Google or Apple plugin? =

No. This plugin is not affiliated with or endorsed by Google LLC or Apple Inc. Google Photos™ is a trademark of Google LLC. Apple® and iCloud® are trademarks of Apple Inc.

= Will it keep working forever? =

There is no guarantee. Google Photos and Apple iCloud do not offer an official interface for embedding shared albums, so the plugin reads them the same way a web browser does. Either service can change the format of its shared albums at any time, which may stop the plugin from working until it is updated. The plugin is provided "as is", without warranty of any kind, as stated in the GPL license.

= Where can I find the source code? =

The plugin source code and generic ZIP build tool are maintained on [GitHub](https://github.com/JanZeman/shared-albums-wp-plugin).

== External services ==

This plugin connects to the following external services. Visitors' browsers load photos directly from their providers; the optional Guide video is loaded separately as described below.

= Google Photos =

Used to show publicly shared Google Photos albums. When a page with a Google Photos album is rendered, the WordPress server requests the public album page from photos.google.com, and visitors' browsers load the images and videos from *.googleusercontent.com. Only the shared album link is sent.
Google plays its web video versions only when the browser does not name the page it comes from (the Referer header). So these videos play in a small empty frame of their own that sends no Referer. The referrer policy of your page is never changed.
Terms of Service: https://policies.google.com/terms
Privacy Policy: https://policies.google.com/privacy

= Apple iCloud =

Used to show publicly shared iCloud albums. When a page with an iCloud album is rendered, the WordPress server requests the public album data from icloud.com, and visitors' browsers load the images and videos from *.icloud-content.com. Only the shared album link is sent.
Terms of Service: https://www.apple.com/legal/internet-services/icloud/
Privacy Policy: https://www.apple.com/legal/privacy/

= YouTube =

Optional. When an administrator chooses to play the Guide video, their browser connects to YouTube using its privacy-enhanced embed. YouTube may receive the administrator's IP address and information about the browser and may use cookies or similar technologies. No YouTube video resources are requested until the administrator chooses to play it. YouTube refuses to play without knowing the embedding site, so for this one video the browser sends the site's address (such as https://example.com/, never the page), even when the site otherwise has a stricter referrer policy.
Service: https://www.youtube.com/
Terms of Service: https://www.youtube.com/t/terms
Privacy Policy: https://policies.google.com/privacy

= Shared Albums Community =

Optional. Used only when a WordPress administrator opens the Community page or connects to the community. Browsing sends read-only requests to sa.janzeman.com; connecting, publishing and rating send the data described in the plugin's privacy policy text (Settings > Privacy > Policy Guide in wp-admin).
Contact: support@janzeman.com

== Changelog ==

= 3.1.0 =
* New: `video-quality` for Google Photos videos. "auto" (default) picks 360p, 720p or 1080p for the size the video is shown at and for the connection: a first video starts in 720p at most, a video lowers its quality while it plays when the connection cannot keep up, and the next video may start higher once the connection has proved fast enough. "720p" and "1080p" prefer the selected rendition without an adaptive upgrade, but may fall back to another rendition on failure; "original" uses the uploaded file.
* New: Choose from four control styles - Classic, Soft, Circular, and Outline. Set a site-wide default in Settings or override it per gallery with `controls-style`. New installations start with Outline; existing installations keep Classic unless changed.
* Changed: Video controls are no longer blue by default. In every style the video controls, including the big play button, its triangle, length and loading ring, follow video-controls-color, which is controls-color unless set (white unless changed); set video-controls-color="#00b2ff" for blue.
* Changed: Controls and photo information no longer overlap. When space is short they move, get smaller, or long text ends with "..."; on very small photos or tiles some are hidden, and administrators see a notice. Photo information now uses the free space beside the buttons (for example the title in the row of the top buttons), also with Classic controls, so existing galleries may look slightly different.
* Changed: Redesigned admin pages, Guide, and Community Directory with a cleaner, more consistent appearance.
* Changed: Improved visibility of loading indicators, errors, and warnings on light, dark, and photo backgrounds.
* Changed: The lightbox backdrop is darker (95% black instead of 85%), and on phones the lightbox keeps a narrow black margin instead of a grey frame. Set lightbox-backdrop-color="rgba(0,0,0,0.85)" for the old color.
* Changed: With a photo strip (mosaic) in the lightbox or fullscreen, the photo now sits in the middle of the screen when there is room, and in small viewers and on phones the strip uses smaller thumbnails (scaled to the viewer) so the photo gets more space.
* Changed: In the lightbox and fullscreen, the counter, the play button and the bottom photo information now sit right under the photo when it leaves free space below, instead of at the bottom of the screen. A viewer mosaic is hidden when the viewer is less than 140 px across the strip.
* Changed: The browsing hint in the lightbox and fullscreen now disappears after about 5 seconds, or about 1 second after a swipe, click, or arrow key.
* Changed: Once a video is clicked, its play button shows a pause sign in a thin spinning ring until the video plays (no triangle and no length); a click on it cancels the start. The same ring shows while a playing video waits for data. On a long wait the ring fills with how much of what the video needs has arrived after 3 s (it never goes back, and a glint runs round it while no data comes), and the first time on a page it says "Low connectivity" for a few seconds, with the first glint. A video that cannot be loaded shows a retry arrow and "Tap to try again" instead of a red triangle.
* Changed: A video paused part way keeps its control bar, so pause and play stay on the same button. The big play button only starts a video, and comes back when the video is at its start again. It also stays paused at its moment when the lightbox or fullscreen opens or closes, and between a gallery tile and its viewer, instead of going back to its start; viewer-video-autoplay no longer starts it.
* Changed: A click on a playing or paused video in a slider, lightbox or fullscreen does nothing: it no longer pauses the video, moves to another photo or closes the viewer. The video's control bar plays and pauses it.
* Changed: Text at the bottom of a video, such as the counter, is hidden while the video's control bar shows, instead of moving up over the picture.
* Changed: A Google video that Google offers only as its original file plays only with video-quality="original"; otherwise it shows "Tap to try again".
* Fixed: Google Photos videos start on the first click: they play from Google's web versions instead of the original file, which can be hundreds of MB, and the next video starts loading once the playing one has loaded in full. Downloads still give the original.
* Fixed: When a video cannot be loaded, the plugin more reliably tries another version or a new address and continues where the video stopped. A video left behind while it was still loading no longer starts later. On small screens a video no longer stops by itself right after the lightbox closes.
* Fixed: A large video no longer starts its download over every few seconds while it is still loading.
* Fixed: Large galleries scroll more smoothly.
* Fixed: Community examples now use shortcode syntax compatible with the installed plugin version.
* Fixed: The lightbox and fullscreen show the already loaded smaller photo at once instead of a black loading screen, and keep it if the full photo fails to load.
* Changed: Full-size photos load only in the lightbox and fullscreen: the current photo first, then the next, the previous and the one after next. Photos left behind stop loading. Albums on the page no longer download full-size photos ahead, so videos start sooner.
* Fixed: After clicking through photos in the lightbox or fullscreen, the slideshow countdown ring no longer stays on screen while the slideshow is running.
* Fixed: On right-to-left sites the previous and next arrows no longer lie on top of each other.
* Fixed: Galleries can continue loading photos and refreshing expired media URLs after cache eviction.
* Fixed: On iPhone and iPad, the lightbox or fullscreen of a large album no longer closes the page (or Safari) at the first swipe.
* Changed: Album chunk and refresh requests support signed, album-specific access tokens as an alternative to valid action-specific nonces, so cached pages can recover after album cache eviction. Legacy nonce-based requests remain supported.

= 3.0.32 =
* Fixed: with a transparent info background, the comment and reaction icons and the video length now get the same dark halo as the info boxes, so they stay readable on light photos.

= 3.0.31 =
* Fixed: gallery tile info boxes no longer widen and jump when the mouse moves over a tile.

= 3.0.30 =
* New: activity="true" shows the number of comments and reactions on each photo, linking to the photo in Google Photos or iCloud. Thanks to [@plauritz](https://profiles.wordpress.org/plauritz/).
* New: open and download buttons can link to the shown photo (open="this"), and info boxes can become links ({open-item}).
* New: settings of a text can be written into the text, for example info-bottom="{left}{date}". The old per-box parameters keep working.
* New: info-background-color. iCloud videos can now be moved forward and back on the progress bar.
* Changed: info boxes, the counter and the video length on gallery tiles now share one look with a darker background (50% black); the text halo is off by default. Set info-background-color="rgba(0, 0, 0, 0.35)" and info-halo-effect="true" for the old look.
* Fixed: edited captions and album titles now show up much sooner (iCloud within about 15 minutes, Google with the album refresh).
* Fixed: iCloud galleries with videos load faster: the lightbox no longer loads video previews before it is opened.

= 3.0.26 =
* Changed: iCloud galleries now show photos in the same order as the iCloud album, most recently added first (was: newest taken first). Use order="newest" or order="oldest" to sort by the date taken. Thanks to [@plauritz](https://profiles.wordpress.org/plauritz/).
* Fixed: keyboard Tab in the lightbox skipped the hidden buttons and left the lightbox when the mouse was not over the photo.

= 3.0.25 =
* Fixed: in Google albums, a short video without a file size took the date of the next photo, and that photo lost its date and was sorted last. Thanks to [@rickfitz](https://github.com/rickfitz).

= 3.0.24 =
* Faster first load of iCloud galleries on slower hosting when the album was not viewed for a while. Thanks to [@plauritz](https://profiles.wordpress.org/plauritz/).
* New setting (Settings, Plugin Cache), ON by default: thumbnails of iCloud albums are stored on your site (wp-content/uploads, limit 500 MB), so galleries show them right away. After storing them, the plugin clears the page cache of pages showing the album. Sites with only Google albums are not affected.
* Plugin Cache moved from the Guide to Settings, where it comes first. Album lists and photo details are now cleared together as Album data, and the section shows how much space the cache takes.
* Fixed: on iPhone, fullscreen from the lightbox kept the lightbox photo size on sites where another plugin loads an older Swiper. Thanks to [@peterpolow](https://profiles.wordpress.org/peterpolow/).
* Fixed: a jzsa_admin_capability filter with a capability no role has no longer locks Administrators out of the plugin pages.

= 3.0.20 =
* Security: stricter URL check for photo metadata requests.

= 3.0.19 =
* Faster albums: photos load as needed, not the whole album at once. iCloud gallery tiles show small previews first, then sharpen the ones on screen. Thanks to [@plauritz](https://profiles.wordpress.org/plauritz/).
* Fixed: the lightbox of a carousel or slider with width and height cut off the photo.
* Clearer Shared Albums icon in the admin menu.
* Fixed: Google albums no longer fail on hosts without the PHP mbstring extension.

= 3.0.12 =
* Fixed: saving or publishing a page with albums could take very long or leave the block editor loading, especially with large Google Photos albums. Saving downloaded the albums again from Google Photos or iCloud, up to twice per album, although the block editor does not show them. Saving now only clears the album cache and takes about a second however large the albums are. Visitors see the albums as before, loaded fresh after the save. Reported in [GitHub issue #14](https://github.com/JanZeman/shared-albums-wp-plugin/issues/14).

= 3.0.10 =
* On iPhone, the fullscreen button in the lightbox now opens fullscreen right away. Before, fullscreen stayed hidden behind the lightbox until the lightbox was closed, and then showed photos on a see-through background. Tapping the button again goes back to the lightbox. Reported by [@peterpolow](https://profiles.wordpress.org/peterpolow/).
* Updating a post or page now also clears the cache of albums whose link is kept in a custom field (for example an ACF field that the theme turns into the shortcode), not only of albums in the post text, so photos added to the album later show up right away. Prompted by [@peterpolow](https://profiles.wordpress.org/peterpolow/).
* New Access setting (Settings > Access): Administrators can limit the Shared Albums admin pages (Guide, Settings, Community and the cache buttons) to Administrators only. The default stays as before, Editors and Administrators, so nothing changes after updating. Requested by [@peterpolow](https://profiles.wordpress.org/peterpolow/).

= 3.0.9 =
* Google Photos albums are no longer cut off at 300 items: the plugin now loads the rest of the album the way Google Photos does when you scroll, and shows up to 1,000 photos and videos per album, for Google Photos and iCloud alike. The default limit is now 1,000 instead of 300, so after updating, albums with more than 300 items show more photos on the page (and the page gets bigger). Set limit="300" to keep the old behavior. Prompted by [@peterpolow](https://profiles.wordpress.org/peterpolow/)'s albums with more than 300 photos.
* New, on by default: albums with more items than the plugin can show (more than 1,000, or when Google Photos could not send the whole album) now show a notice above and below the album with a link to the whole album, for example "Showing 1000 of 1450 items. View the whole album in Google Photos". After updating, it appears on such albums without any change to your shortcodes. Turn it off with album-more-link="false", use your own text (for example in your language) with album-more-link="Only the first {items} of {total-items} photos are shown here. See them all in {source}", and show it only below the album with album-more-link-position="bottom" (top, bottom or both). It is not shown when you set limit yourself. Requested by [@peterpolow](https://profiles.wordpress.org/peterpolow/).
* gallery-layout="justified" now uses each photo's real shape for Google Photos albums, so portrait and landscape photos get tiles of their own width instead of every tile looking the same as in the grid layout, and rows are cropped less. Reported by [@peterpolow](https://profiles.wordpress.org/peterpolow/).
* Gallery tiles now show the hand cursor when a click opens the lightbox, not only when it opens fullscreen. Requested by [@peterpolow](https://profiles.wordpress.org/peterpolow/).

= 3.0.8 =
* Added gallery-video-inline="false": gallery videos no longer play right in the gallery. Their thumbnails show the video length in the bottom-right corner, like iCloud Photos, and open in the viewer like a photo to play there.
* Video lengths now show right away for both Google Photos and iCloud, read from the album data instead of probing every video.
* iCloud albums now notice within minutes when items were deleted, added or replaced in iCloud (for example a video converted to MP4), and load the album again instead of showing broken thumbnails until the album cache expires.
* Added viewer-video-autoplay="true": videos start playing by themselves in the lightbox or fullscreen, both the one it opens on and each one you browse to, in gallery, slider and carousel albums. Off by default.
* A video playing on the page (gallery, slider or carousel) now carries on in the lightbox or fullscreen from the same moment, and back on the page after closing, instead of stopping and starting over.
* The pause bars in the loading play button are now centered.
* Gallery tiles now show a soft grey area in their final size while thumbnails load, and the images fade in, instead of an empty page or a spinner. iCloud galleries show their tiles right away too, like Google Photos ones.
* iCloud video thumbnails (gallery-video-inline="false") and justified iCloud galleries now load their images straight from iCloud instead of through the site, which is much faster on slow hosting.
* Video buttons keep their own look when the theme or page builder restyles every button on the site (for example Elementor's global button style), which made the round play button a rectangle.

= 3.0.7 =
* iCloud videos in older formats such as AVI, which iCloud keeps without an MP4 version, now play in browsers that support them (Safari, for example), like on iCloud web. Other browsers show them as photos.
* The administrator warning about such videos now says which browsers can play them.

= 3.0.6 =
* Added an administrator-only warning when an iCloud album contains videos that most browsers cannot play (for example AVI from older cameras). It names the videos and explains how to convert them to MP4 or MOV.

= 3.0.5 =
* Fixed: iCloud photos edited in Photos (rotated, cropped or adjusted) were shown unedited in the lightbox and fullscreen, for example upside down. The plugin now shows the edited version, as iCloud does.

= 3.0.4 =
* Added album-heading-gap and album-link-gap to set the space in pixels between the album and its heading or link.
* Fixed: on some sites (for example with Elementor), an empty area the height of the screen appeared below a gallery, and album-link below the gallery could end up in the wrong place. The hidden slideshow behind the gallery's viewer now always stays out of the page layout.

= 3.0.3 =
* Added album-link to show a text link below the album that opens it on Google Photos or iCloud, for example album-link="Open album in {source}", where {source} becomes "iCloud Photos" or "Google Photos", with album-link-text-align and album-link-indent. It opens in a new tab and shows the usual "new window" icon.
* Added album-heading-position and album-link-position ("top" or "bottom") to show the heading and the link above or below the album. On the same side they share one row, placed left, center or right by their text-align.
* Fixed: in the Settings Playground, album-heading appeared beside the preview instead of above it.

= 3.0.2 =
* The lightbox close button is now a clear X instead of the "exit" arrows, so visitors on phones recognize it right away.

= 3.0.1 =
* Faster iCloud albums: the first photos now load straight from Apple, with one request to WordPress for the whole album instead of one per photo. This matters most on busy or slower hosts.
* Loading spinners now appear only when loading takes more than a second, and fade in gently, so fast loads show no spinner at all.
* Fixed: the lightbox could stop working with WP Rocket's "Delay JavaScript execution". On pages that show an album, the plugin now keeps its scripts and jQuery out of the delay, so no manual exclusions are needed. Thanks to [@plauritz](https://profiles.wordpress.org/plauritz/) for reporting it.

= 3.0.0 =
* Added Apple iCloud shared albums after [@plauritz](https://profiles.wordpress.org/plauritz/) requested support for Apple iCloud. The same shortcode, layouts and options work for Google Photos and iCloud albums, including videos, descriptions, camera info and downloads.
* Renamed the plugin to Shared Albums for Google Photos & Apple iCloud. The slug and existing shortcodes are unchanged.
* Changed: videos are now shown by default (show-videos="true"). Add show-videos="false" to keep showing photos only.
* Added gallery-caption to show a caption, such as the photo description, below each gallery tile instead of on top of the image, with gallery-caption-gap for the space above it.
* Added album-heading to show the album title as a heading above the album, in every mode, with album-heading-text-align and album-heading-indent.
* Added order="oldest" and order="newest" to sort photos by the date they were taken.
* Added Google Photos and Apple iCloud pages with setup steps, supported features and samples.
* Added a Primary Source setting and editable sample albums per source in Settings.
* Added a Values column to the shortcode parameter reference.


= 2.5.3 =
* Added shuffled photo order with order="shuffle".
* Improved Guide examples and kept sample links stable when examples are renumbered.
* Thanks to [@berbux](https://github.com/berbux) for requesting the shuffled photo order.

= 2.5.2 =
* Fixed slider controls visibility for mouse users in touch-reported browsers.
* Shortcode validation now warns when a shortcode sets options for the viewer that is not active.

= 2.5.1 =
* Moved the Shortcode Migration Tool to Settings with an integrated live preview. Improved its output.
* Fixed gallery information not appearing in scrollable galleries.

= 2.5.0 =
* Fixed the Guide page becoming slow.
* Default Viewer setting now saves instantly; no more Save button.
* Simplified the Guide page: migration tool tucked away.

= 2.4.6 =
* Better guard of shortcode typos.
* Fixed a scrollable gallery trapping the page scroll on touch devices.

= 2.4.5 =
* Bug fixes
* Confirmed compatibility with WordPress 7.1.
* Raised the minimum supported WordPress version from 5.0 to 5.5.
* Thanks to [@littauer](https://profiles.wordpress.org/littauer/) for reporting arrow keys moving several galleries at once, and to [@markstravels](https://github.com/markstravels) for reporting missing captions caused by negative time zones.

= 2.4.4 =
* Minor changes

= 2.4.3 =
* Lightbox is now recommended and is the default for new installations; existing installations retain Fullscreen for shortcodes without an explicit viewer.
* The redesigned viewer syntax adds explicit selection and triggers, shared settings, isolated mode overrides, and broader feature parity between Lightbox and Fullscreen.
* The Guide adds comparison samples, semantic validation, one-click legacy conversion, and a Migration Tool that explains every change.
* Editable shortcodes now include Prettify, which standardizes quotes, spacing, and parameter order before applying the result.
* The Community Directory stores version-compatible shortcode forms, and a new Community Acknowledgements section recognizes major contributors.
* Fixed mosaic navigation arrows, viewer background stacking, Fullscreen autoplay, button routing, and whitespace inside migrated album links.

= 2.3.7 =
* Improved plugin intro
* Improve warning about "gallery-columns" in the "justified" mode

= 2.3.4 =
* Email-based login for the Community feature
* Extensive unit and end-to-end testing

= 2.3.1 =
* Tested with WordPress 7.0
* New: Lightbox - an alternative to native fullscreen
* Basic shortcode real-time validation
* Preparation of the Community feature for the release
* Thanks to [@valterbruno](https://profiles.wordpress.org/valterbruno/) for the original Lightbox request and continued real-world testing.

= 2.2.0 =
* New: Community Directory - browse, copy, and publish shortcode configurations and inspire others :-)
* Privacy by design: your email is never sent; account identity uses one-way hashes, and publishing data is sent only when you choose to share
* Passwordless authentication: Connect from your WordPress admin, with no email or external account required
* Interaction points and shortcode ratings are community fun, not a competition
* Delete your account and all published entries at any time

= 2.1.8 =
* Fullscreen support of mosaic
* Warning added: Google truncates descriptions to 100 chars
* Thanks to [@luisbenitez777](https://profiles.wordpress.org/luisbenitez777/) for requesting mosaic thumbnails in Fullscreen.

= 2.1.7 =
* Fixed info-wrap bug

= 2.1.6 =
* Fixed slider mode getting stuck on loading spinner (regression from 2.1.5)

= 2.1.5 =
* Reworked Guide page loading to reduce blocking and improve responsiveness
* Improved cache/help guidance on the settings page

= 2.1.4 =
* Screenshots added

= 2.1.3 =
* Add "How the cache works" section
* Improve Guide page loading experience

= 2.1.2 =
* Make caching description more clear and prominent

= 2.1.0 =
* Settings page moved to top-level admin menu with subpages for easier navigation and reference
* Google Photo description can be supported after all :-)
* Introduce a halo effect to improve text readability

= 2.0.11 =
* Swiper loop navigation

= 2.0.10 =
* Lighter loading for large sliders

= 2.0.9 =
* New `fullscreen-max-width` and `fullscreen-max-height`
* New `info-wrap` and info text alignment parameters
* New `gallery-buttons-on-mobile` behavior for touch devices
* Responsive layout improvements

= 2.0.8 =
* File name bug fix

= 2.0.7 =
* New dynamic photo info overlays
* EXIF placeholders with background loading
* Slider, carousel, gallery and fullscreen photo info
* All Settings page samples are editable by now, not only the Playground

= 2.0.6 =
* Touch devices: Controls appear on tap and fade out on inactivity

= 2.0.5 =
* Fullscreen vs inline controls
* Video download support
* Download UX & settings improvements
* Thanks to [@peterpolow](https://profiles.wordpress.org/peterpolow/) for requesting separate inline and Fullscreen controls and video downloads.

= 2.0.4 =
* New: Mosaic thumbnail strip (`mosaic="true"`) for slider and carousel modes
* Added `fullscreen-background-color` (default `#000`) to control fullscreen background separately
* Fixed gallery mode where `show-download-button="true"` did not render the download button
* Fixed slideshow option logic: use `disabled`, `manual`, or `auto` for `slideshow` and `fullscreen-slideshow`
* Fixed `fullscreen-toggle="click"` for video slides in gallery mode
* Improved iPhone pseudo-fullscreen behavior, including fullscreen arrow navigation
* Added restore-to-last-viewed position when closing fullscreen
* Thanks to [@matiaspl](https://github.com/matiaspl) for a public fork that inspired the mosaic feature.

= 2.0.3 =
* New parameter: "cache-refresh"
* Clear Cache button added

= 2.0.1 =
* Fixed album titles being truncated (dates and special characters are now preserved)

= 2.0.0 =
* Gallery mode support
* Experimental video support
* Shortcode parameters and their default values changed (Breaking. Apologies!)
* Thanks to [@peterpolow](https://profiles.wordpress.org/peterpolow/) for the detailed requests and testing behind Gallery mode and video support, and to [@toonwolf](https://profiles.wordpress.org/toonwolf/) for the digital signage requests behind show-navigation and source-width/source-height.

= 1.0.6 =
* New animated logo

= 1.0.3 =
* Improved Settings page with more intuitive onboarding and richer, example-driven documentation
* Added Shortcode Playground on the Settings page to test and preview `[jzsa-album]` shortcodes without leaving admin
* Thanks to [@gmrobbins](https://profiles.wordpress.org/gmrobbins/) for an early usability review that led to clearer onboarding and helped inspire Gallery mode.

= 1.0.2 =
* Initial Settings page and onboarding content

= 1.0.1 =
* Release related improvements

= 1.0.0 =
* Initial release
* Modern Swiper 11 library integration
* Fullscreen mode with dedicated button
* Play/pause button in fullscreen with spacebar keyboard shortcut
* Download button with server-side proxy (optional, disabled by default)
* Zoom support (pinch on touch devices)
* Keyboard navigation (arrows to navigate, spacebar to play/pause in fullscreen)
* Lazy loading for optimal performance
* Progressive image loading with error recovery and placeholders
* Click-to-fullscreen option
* Random start position for galleries
* SSRF protection and proper escaping
* WordPress coding standards compliance
* 24-hour caching mechanism
* User-friendly error messages for invalid album URLs
* Responsive design with touch gestures

== Upgrade Notice ==

= 3.1.0 =
Set the controls style in Settings: Classic, Soft, Circular, or Outline. Existing sites keep Classic; new installations use Outline. Photo information is placed beside the buttons when there is room, so existing galleries may look slightly different. Video controls are no longer blue by default; set video-controls-color to keep a color. Google Photos videos start faster. A click on a playing video no longer pauses it: use its control bar.

= 3.0.32 =
Comment and reaction icons stay readable on light photos with a transparent info background.

= 3.0.31 =
Gallery tile info boxes no longer jump when the mouse moves over a tile.

= 3.0.30 =
Photos can show their comments and reactions, buttons and info boxes can link to the shown photo. Info boxes and the video length on tiles get a darker background.

= 3.0.26 =
iCloud galleries now follow the order of the iCloud album (most recently added first), plus a keyboard fix for the lightbox.

= 3.0.25 =
Fixes a missing photo date in some Google albums with videos.

= 3.0.24 =
Faster iCloud galleries. Thumbnails of iCloud albums are now stored on your site by default; you can turn this off in Settings, Plugin Cache.

= 3.0.20 =
Security fix. Update recommended.

= 3.0.19 =
Faster albums, especially iCloud.

= 3.0.12 =
Saving a page with albums no longer waits for the albums to download, so the block editor saves in about a second.

= 3.0.10 =
On iPhone, fullscreen from the lightbox opens right away. Updating a post also clears albums linked from custom fields, and a new Access setting can limit the admin pages to Administrators.

= 3.0.9 =
Shows up to 1,000 items per album instead of 300 (set limit="300" to keep the old behavior). Larger albums get a notice with a link to the whole album, on by default; album-more-link="false" turns it off. Justified galleries follow each photo's real shape.

= 3.0.8 =
Adds gallery-video-inline and viewer-video-autoplay for iCloud-style video thumbnails, and iCloud albums pick up deleted, added or replaced items within minutes.

= 3.0.7 =
Plays older iCloud videos such as AVI in browsers that support them, like iCloud web does.

= 3.0.6 =
Warns administrators when an iCloud album contains videos most browsers cannot play, with advice on how to fix them.

= 3.0.5 =
Shows iCloud photos edited in Photos (rotated, cropped or adjusted) as edited, also in the lightbox.

= 3.0.4 =
Adds album-heading-gap and album-link-gap, and fixes an empty area below galleries on some sites, for example with Elementor.

= 3.0.3 =
Adds album-link, a text link to the album on Google Photos or iCloud, and lets you place the album heading and link above or below the album.

= 3.0.2 =
The lightbox close button is now a clear X.

= 3.0.1 =
Loads iCloud albums faster and fixes the lightbox on sites that use WP Rocket's "Delay JavaScript execution".

= 3.0.0 =
Adds Apple iCloud shared albums, captions below gallery photos and an optional album heading. Videos are now shown by default; add show-videos="false" to your shortcodes to keep showing photos only.

== Community Acknowledgements ==

This plugin has been shaped not only by code, but also by people willing to test early versions, question design decisions, and explain their real-world needs. Their ideas and thoughtful feedback continue to make it more useful and easier to use.

= Special Recognition =

* **[Naveen Bachwani](https://profiles.wordpress.org/naveenbachwani/) (`@naveenbachwani`)** - An early adopter with a sharp eye and analytical mind. His feedback often improved usability while new features were still being designed, before they reached a public release. His many feature ideas, extensive testing, UX feedback, and detailed design discussions have helped shape photo information and descriptions, mobile and Fullscreen behavior, the Community Directory, and the current Lightbox and Fullscreen experience.

* **[Peter Lauritzen](https://profiles.wordpress.org/plauritz/) (`@plauritz`)** - His request for Apple iCloud support turned a Google Photos plugin into one for both Google Photos and iCloud. Since then he has tested every step on real sites with real visitors, and his ideas and precise reports brought photo comments and reactions, the iCloud album order, much faster iCloud galleries, and compatibility with caching plugins.

* **[Peter Berger](https://profiles.wordpress.org/peterpolow/) (`@peterpolow`)** - His detailed requests and testing are behind Gallery mode, video support and video downloads, separate inline and Fullscreen controls, the notice for very large albums, and the Access setting. His careful reports from a site with well over a hundred albums also fixed the justified layout and several iPhone issues.

Personal note: It has been a genuine pleasure working with all of you. Thank you, Naveen, Peter and Peter!

Everyone else who helped shape a feature is thanked in the Changelog, next to the version they contributed to.

== Credits ==

* Uses [Swiper](https://swiperjs.com/) - MIT License
* Uses [Plyr](https://plyr.io/) - MIT License

== Privacy Policy ==

This plugin does not collect or store any user data for its core gallery functionality.

= Use of external services =

* Google Photos: the plugin fetches public album pages from `https://photos.google.com`, and visitors' browsers load the images and videos from `*.googleusercontent.com`.
* Apple iCloud: the plugin fetches public album data from `icloud.com`, and visitors' browsers load the images and videos from `*.icloud-content.com`.
* YouTube: only when an administrator chooses to play the optional Guide video, their browser loads YouTube's privacy-enhanced player. YouTube may receive the administrator's IP address and browser information and may use cookies or similar technologies. See https://policies.google.com/privacy.
* Only publicly shared album links are supported; the plugin has no access to private albums or any content that is not already available via a public share link.
* The plugin does not collect, store, or transmit user credentials or personal data. It caches album data and image URLs in WordPress transients in your WordPress database.
* For iCloud albums, the small thumbnails shown in galleries are also stored as image files in `wp-content/uploads/jzsa-thumbnails` (on by default, Settings > Plugin Cache). They are deleted when a photo leaves the album, when the cache is cleared, when the setting is turned off, or when the plugin is deactivated.

= Community Directory (optional, opt-in) =

The Community Directory is optional. Browsing samples loads public examples from sa.janzeman.com.
Sign-in, ratings, and publishing are used only when you choose to connect to the community.

If you publish an entry, the community service stores the information you submit,
such as title, shortcode, description, tags, optional sample page URL, and optional display name.
You can delete your community account from the plugin admin page.

The community backend does not use cookies, analytics, advertising, or newsletters.

== Support ==

* **Bug reports:** [Open an issue on GitHub](https://github.com/JanZeman/shared-albums-wp-plugin/issues/new)
* **Feature requests:** [Post on the support forum](https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/)
* **Privacy, account, or sensitive questions:** email [support@janzeman.com](mailto:support@janzeman.com)
* **Leave a rating:** [Review on WordPress.org](https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/reviews/#new-post)
* **Buy Me a Coffee:** [buymeacoffee.com/janzeman](https://www.buymeacoffee.com/janzeman)
