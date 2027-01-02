<?php
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}
?>
					<h3><?php esc_html_e( 'Required', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Description', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>link</code></td>
								<td><?php esc_html_e( 'Shared album URL from Google Photos (full or short link format) or Apple iCloud', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><?php echo wp_kses_post( __( 'Google Photos or iCloud album link', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
								<td><em><?php esc_html_e( 'Required', 'janzeman-shared-albums-for-google-photos' ); ?></em></td>
							</tr>
						</tbody>
					</table>

					<h3><?php esc_html_e( 'Core Parameters', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th>Parameter</th>
								<th>Description</th>
								<th>Values</th>
								<th>Default</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>mode</code></td>
								<td>Gallery mode:<br>
									• "gallery": Thumbnail gallery with optional paging or scrolling via <code>gallery-rows</code> and <code>gallery-scrollable</code>; each thumbnail includes a button for the active viewer by default<br>
									• "slider": Single-photo inline display with zoom support (pinch on touch devices)<br>
									• "carousel": Multiple photos visible at once (2 on mobile/tablet, 3 on desktop). Each photo includes a button for the active viewer by default</td>
								<td><code>gallery</code>, <code>slider</code>, <code>carousel</code></td>
								<td>gallery</td>
							</tr>
							<tr>
								<td><code>limit</code></td>
								<td>Maximum number of album entries to display (photos and videos that remain after filters such as show-videos) from the album (1-1000). The plugin loads up to 1,000 items of an album, from Google Photos and iCloud alike. Note: infinite looping (swiping from the last photo back to the first) requires at least 4 entries.</td>
								<td>&ge; 1</td>
								<td>1000</td>
							</tr>
							<tr>
								<td><code>order</code></td>
								<td>Photo order: "album" keeps the album's own order, "shuffle" shows the photos in a new random order on every page load, "oldest" and "newest" sort by the date each photo was taken, the same way for Google Photos and iCloud. Photos without a date come last. With <code>limit</code>, "shuffle" also picks which photos are shown at random, and "oldest" or "newest" pick the oldest or newest photos.<br>
									The album's own order differs by source. Google Photos albums often start with the oldest photo, but the album owner can change that in the album's sort setting. Apple iCloud shared albums show the most recently added photo first, as iCloud does, and the order cannot be changed in the album. Use "oldest" or "newest" to get the same order from both sources.</td>
								<td><code>album</code>, <code>shuffle</code>, <code>oldest</code>, <code>newest</code></td>
								<td>album</td>
							</tr>
							<tr>
								<td><code>source-width</code></td>
								<td>Photo width to request for inline mode. Directly affects photo quality: higher values load sharper images. Google Photos resizes to this size; iCloud albums use the closest available size.</td>
								<td>&ge; 1</td>
								<td>800</td>
							</tr>
							<tr>
								<td><code>source-height</code></td>
								<td>Photo height to request for inline mode. Directly affects photo quality: higher values load sharper images. Google Photos resizes to this size; iCloud albums use the closest available size.</td>
								<td>&ge; 1</td>
								<td>600</td>
							</tr>
						</tbody>
					</table>

					<h3><?php esc_html_e( 'Gallery Mode Options (Those Apply Only for the Default "gallery" Mode)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Description', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>gallery-layout</code></td>
								<td><?php esc_html_e( 'Gallery layout algorithm: "grid" uses fixed columns with equal-size cells; "justified" ignores gallery-columns and packs photos into full-width rows using gallery-row-height, gallery-gap, container width, and each photo\'s aspect ratio, similar to Google Photos.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>grid</code>, <code>justified</code></td>
								<td>grid</td>
							</tr>
							<tr>
								<td><code>gallery-sizing</code></td>
								<td><?php esc_html_e( 'Grid layout only. "ratio" keeps a fixed tile ratio (default), while "fill" stretches row heights to fill an explicit control height when width/height and gallery-rows are used. Ignored when gallery-layout="justified".', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>ratio</code>, <code>fill</code></td>
								<td>ratio</td>
							</tr>
							<tr>
								<td><code>gallery-columns</code></td>
								<td><?php esc_html_e( 'Number of columns on desktop. Applies only when gallery-layout="grid"; ignored when gallery-layout="justified".', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>1-12</td>
								<td>3</td>
							</tr>
							<tr>
								<td><code>gallery-columns-tablet</code></td>
								<td><?php esc_html_e( 'Number of columns on tablet screens <= 768 px. Applies only when gallery-layout="grid"; ignored when gallery-layout="justified".', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>1-12</td>
								<td>2</td>
							</tr>
							<tr>
								<td><code>gallery-columns-mobile</code></td>
								<td><?php esc_html_e( 'Number of columns on mobile screens <= 480 px. Applies only when gallery-layout="grid"; ignored when gallery-layout="justified".', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>1-12</td>
								<td>1</td>
							</tr>
							<tr>
								<td><code>gallery-row-height</code></td>
								<td><?php esc_html_e( 'Target row height in pixels for gallery-layout="justified" (50-800). This controls justified density instead of gallery-columns.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>50-800</td>
								<td>200</td>
							</tr>
							<tr>
								<td><code>gallery-rows</code></td>
								<td><?php esc_html_e( 'Number of visible gallery rows when row limiting is enabled. If more rows are available, gallery uses paging by default or scrolling when gallery-scrollable="true". Use 0 to show all rows.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>&ge; 0</td>
								<td>0 (all rows)</td>
							</tr>
							<tr>
								<td><code>gallery-scrollable</code></td>
								<td><?php esc_html_e( 'When set to "true" (and gallery-rows > 0), uses a single vertically scrollable gallery instead of page controls.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>true</code>, <code>false</code></td>
								<td>false</td>
							</tr>
							<tr>
								<td><code>gallery-buttons-on-mobile</code></td>
								<td><?php esc_html_e( 'Controls when the action buttons (viewer, link, download) are visible on touch devices. Desktop always uses hover. "on-interaction" (default): interacting with a thumbnail activates that item, keeps its buttons visible until another item becomes active or the item leaves the viewport, and restores the same item after returning from the viewer. "always": buttons are permanently visible on touch devices.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>on-interaction</code>, <code>always</code></td>
								<td>on-interaction</td>
							</tr>
							<tr>
								<td><code>gallery-gap</code></td>
								<td><?php esc_html_e( 'Spacing between gallery thumbnails in pixels. Applies to both grid and justified layouts.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>0-100</td>
								<td>4</td>
							</tr>
							<tr>
								<td><code>gallery-video-inline</code></td>
								<td><?php esc_html_e( 'Whether videos play right in the gallery. "true" makes each video thumbnail a small player with a large play button. "false" shows a plain thumbnail with the video length in the bottom-right corner, like iCloud Photos; it opens in the viewer like a photo (see viewer and viewer-trigger) and the video plays there. Needs a viewer; with viewer="disabled" videos still play in the gallery.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>true</code>, <code>false</code></td>
								<td>true</td>
							</tr>
						</tbody>
					</table>

					<h3><?php esc_html_e( 'Appearance', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th>Parameter</th>
								<th>Description</th>
								<th>Values</th>
								<th>Default</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>background-color</code></td>
								<td>Background color hex code or "transparent"</td>
								<td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td>
								<td>transparent</td>
							</tr>
							<tr>
								<td><code>controls-color</code></td>
									<td>Color for inline album controls (previous/next, viewer, link, download, play/pause). Any valid 6-digit hex color. Use <code>viewer-controls-color</code> for controls inside Lightbox and Fullscreen.</td>
								<td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td>
								<td>#ffffff</td>
							</tr>
							<tr>
								<td><code>controls-style</code></td>
								<td><?php esc_html_e( 'Visual style for existing gallery and viewer controls. An explicit value overrides the site Controls Style setting; omit it to inherit that setting.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>classic</code>, <code>soft</code>, <code>circular</code>, <code>outline</code></td>
								<td><?php esc_html_e( 'site preference', 'janzeman-shared-albums-for-google-photos' ); ?></td>
							</tr>
							<tr>
								<td><code>corner-radius</code></td>
								<td><?php echo wp_kses_post( __( 'Rounded corner radius in pixels for the inline slider, carousel, gallery thumbnails, and mosaic strips. Use <code>0</code> for square corners. Use <code>mosaic-corner-radius</code> to override the inline mosaic, and <code>viewer-corner-radius</code> to control viewer frames.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
								<td>&ge; 0</td>
								<td>0</td>
							</tr>
							<tr>
								<td><code>image-fit</code></td>
								<td>How photos fit the frame: "cover" (fill and crop edges) or "contain" (show whole image, no cropping, may letterbox).</td>
								<td><code>cover</code>, <code>contain</code></td>
								<td>cover</td>
							</tr>
							<tr>
								<td><code>width</code></td>
								<td>Width in pixels or "auto". In <code>mode="gallery"</code>, prefer <code>gallery-columns</code>/<code>gallery-rows</code>.</td>
								<td><code>auto</code>, &ge; 1</td>
								<td>400</td>
							</tr>
							<tr>
								<td><code>height</code></td>
								<td>Height in pixels or "auto". In <code>mode="gallery"</code>, prefer <code>gallery-columns</code>/<code>gallery-rows</code>.</td>
								<td><code>auto</code>, &ge; 1</td>
								<td>300</td>
							</tr>
						</tbody>
					</table>

					<h3><?php esc_html_e( 'Slideshow Settings', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th>Parameter</th>
								<th>Description</th>
								<th>Values</th>
								<th>Default</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>slideshow</code></td>
								<td>Slideshow mode: "auto" - slides advance automatically and the play/pause button is shown. "manual" - the play/pause button is shown but slides do not advance until the user presses play. "disabled" - no slideshow, no button. In <code>mode="gallery"</code> with pagination, this advances gallery pages automatically.</td>
								<td><code>auto</code>, <code>manual</code>, <code>disabled</code></td>
								<td>disabled</td>
							</tr>
							<tr>
								<td><code>slideshow-delay</code></td>
								<td>Slideshow delay in normal mode, in seconds. Supports single values like "5" or ranges like "4-12". In paginated gallery mode this is the delay between page changes.</td>
								<td><?php echo wp_kses_post( __( 'Seconds, or a range such as <code>4-12</code>', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
								<td>5</td>
							</tr>
							<tr>
								<td><code>slideshow-autoresume</code></td>
									<td>When a user swipes or clicks to navigate forward or backward manually, the inline slideshow is interrupted. This is the number of seconds of inactivity after which it resumes and advances automatically. Set to "disabled" to keep it interrupted until the user presses play. A pause made with the pause button always remains paused until manually resumed. Use <code>viewer-slideshow-autoresume</code> for Lightbox and Fullscreen.</td>
								<td>&ge; 1, <code>disabled</code></td>
								<td>30</td>
							</tr>
							<tr>
								<td><code>start-at</code></td>
								<td>Starting photo: a 1-based photo index like "1" or "12", or "random" for a random starting point. Values out of range fall back to 1.</td>
								<td>&ge; 1, <code>random</code></td>
								<td>1</td>
							</tr>
						</tbody>
					</table>

					<h3><?php esc_html_e( 'Display Options', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th>Parameter</th>
								<th>Description</th>
								<th>Values</th>
								<th>Default</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>show-navigation</code></td>
								<td>Show previous/next navigation arrows: "true" or "false"</td>
								<td><code>true</code>, <code>false</code></td>
								<td>true</td>
							</tr>
							<tr>
								<td><code>open</code></td>
								<td><?php echo wp_kses_post( __( 'Button that opens the album or the shown item in Google Photos or iCloud Photos in a new tab: <code>album</code> opens the whole album, <code>this</code> the photo or video that is shown (in a gallery, the item of each tile), <code>none</code> shows no button. <code>true</code> means <code>album</code> and <code>false</code> means <code>none</code>. To add more, write the settings as tokens: <code>{always}</code> keeps the button visible all the time instead of only on hover or tap, and any text next to the tokens replaces the tooltip, for example <code>open="{this}{always}View comments in {source}"</code>.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
								<td><code>none</code>, <code>album</code>, <code>this</code></td>
								<td>none</td>
							</tr>
							<tr>
								<td><code>download</code></td>
								<td><?php echo wp_kses_post( __( 'Button that downloads the shown item (in a gallery, the item of each tile): <code>this</code> or <code>none</code>. <code>true</code> means <code>this</code>, <code>false</code> means <code>none</code>. As tokens, <code>{always}</code> keeps the button visible all the time and any other text replaces the tooltip, for example <code>download="{this}{always}Save in full resolution"</code>.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
								<td><code>none</code>, <code>this</code></td>
								<td>none</td>
							</tr>
							<tr>
								<td><code>activity</code></td>
								<td><?php echo wp_kses_post( __( 'Shows which photos have comments or reactions in the shared album, with their counts, as a small icon that opens the photo in Google Photos or iCloud Photos in a new tab. <code>true</code> switches it on with the defaults, <code>none</code> switches it off. To change it, write tokens in any order, one of each kind: the place in the photo <code>{bottom-left}</code> (default), <code>{bottom}</code>, <code>{bottom-right}</code>, <code>{top-left}</code>, <code>{top}</code> or <code>{top-right}</code> (in a slider, carousel or viewer, <code>{bottom-left}</code> and <code>{bottom-right}</code> sit on the row of the counter), or next to the gallery caption text <code>{caption-start}</code> or <code>{caption-end}</code> (gallery only); <code>{counts}</code> (default) or <code>{icon}</code> without numbers; <code>{all}</code> (default) or <code>{active}</code> for only the photos that have some activity; <code>{always}</code> (default) or <code>{hover}</code>. Any other text replaces the tooltip, for example <code>activity="{caption-start}{active}Join the discussion"</code>. A single setting needs no braces: <code>activity="caption-start"</code>. Google Photos shares the number of comments; a reaction is visible only on a photo without comments. Counts are refreshed every 12 minutes.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
								<td><code>none</code>, <code>true</code>, <?php esc_html_e( 'tokens', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>none</td>
							</tr>
						</tbody>
					</table>
					<p><?php echo wp_kses_post( __( '<strong>Obsolete:</strong> <code>show-link-button</code> and <code>show-download-button</code>, and their <code>viewer-</code>, <code>lightbox-</code> and <code>fullscreen-</code> variants, still work: <code>true</code> means <code>open="album"</code> and <code>download="this"</code>. Use <code>open</code> and <code>download</code> instead.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>

					<h3><?php esc_html_e( 'Info Boxes', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<p><?php echo wp_kses_post( __( 'Per-photo metadata overlays. Each zone accepts a format string with placeholders like <code>{date}</code>. Defaults are mode-aware: slider and carousel use <code>info-bottom</code> as the current-item counter by default, gallery tiles stay clean by default, paginated galleries use <code>gallery-info-bottom</code> for the page counter, and gallery fullscreen still shows the current-item counter. Leave a zone empty to hide it. A box with <code>{open-item}</code>, <code>{open-album}</code> or <code>{download-item}</code> in its text becomes a link that opens the item, opens the album or downloads the item. See the Photo Info Overlay section below for available placeholders and examples.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Position', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr><td><code>album-heading</code></td><td><?php esc_html_e( 'Heading shown above the album, outside the photos, in every mode, for example "{album-title}". "true", or only tokens such as "{center}", shows the album title. Supports {album-title}, {items} and {source}. With {open-album} (and optionally {open-icon}) the heading links to the album. It uses your theme\'s heading style and lines up with the album. Shown above the album and left-aligned unless tokens say otherwise, for example "{bottom}{center}{gap-12}{album-title}". When album-heading and album-link are on the same side, they share one row, each at the left, center or right place its alignment gives. Useful when a page shows several albums. For other changes, such as size, color or margins, style the jzsa-album-heading class in your theme, for example .jzsa-album-heading { font-size: 1.5em; }.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'empty (off)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>album-link</code></td><td><?php esc_html_e( 'Text link below the album, in every mode, that opens the album on Google Photos or iCloud in a new tab, for example "Open album in {source}", where {source} becomes "iCloud Photos" or "Google Photos" depending on the album. "true", or only tokens such as "{right}", shows "Open album in {source}". Supports {source}, {album-title} and {items}. It uses your theme\'s link style and lines up with the album. Shown below the album and left-aligned unless tokens say otherwise, for example "{top}{right}Open album in {source}". For other changes, style the jzsa-album-link class in your theme.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'empty (off)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>album-more-link</code></td><td><?php esc_html_e( 'Notice with a link to the album, shown only when the album has more items than the plugin can display (the plugin shows at most 1,000 items, and a Google Photos album that could not be loaded completely shows only part). Not shown when you set limit yourself. Supports {items} (items shown), {total-items} (items in the whole album), {source} and {album-title}. Style it with the jzsa-album-more-link class. Shown above and below the album; {top} or {bottom} in the text shows it on one side only. Set it to "false" to turn it off.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders, or <code>false</code>', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>Showing {items} of {total-items} items. View the whole album in {source}</code></td></tr>
							<tr><td><code>info-bottom</code></td><td><?php esc_html_e( 'Bottom center info box. In slider and carousel, the default is "{item} / {items}". In gallery mode it appears on each tile only when you set it explicitly. Supports {item}, {items}, {album-title} placeholders and all per-photo placeholders.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><?php echo wp_kses_post( __( '<code>{item} / {items}</code> in slider/carousel; <em>empty (off)</em> on gallery tiles', 'janzeman-shared-albums-for-google-photos' ) ); ?></td></tr>
							<tr><td><code>info-top</code></td><td><?php esc_html_e( 'Top center (first line)', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'empty (off)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>info-top-secondary</code></td><td><?php esc_html_e( 'Top center (second line, below info-top)', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'empty (off)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>gallery-info-bottom</code></td><td><?php esc_html_e( 'Gallery mode only - text shown in the page navigation bar when paginated gallery rows are enabled. Supports {page}, {pages}, and {album-title}. Uses the same info typography settings as the other info boxes, including info-font-size, info-font-family, and info-font-color. The default is "{page} / {pages}" for paginated galleries. Set it empty to hide or replace it with your own format string.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><?php echo wp_kses_post( __( '<code>{page} / {pages}</code> in paginated galleries', 'janzeman-shared-albums-for-google-photos' ) ); ?></td></tr>
							<tr><td><code>gallery-caption</code></td><td><?php esc_html_e( 'Gallery mode only - caption shown below each tile, outside the image, for example "{description}". Supports the same placeholders as the info boxes. The text uses your theme\'s font and color, wraps to as many lines as needed, and follows info-text-align (centered by default) unless its text holds {left}, {center} or {right}. Tiles without text show no caption.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'empty (off)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>info-font-size</code></td><td><?php esc_html_e( 'Font size for all info boxes, including info-bottom (pixels)', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>8-48</td><td>12</td></tr>
							<tr><td><code>info-font-family</code></td><td><?php echo wp_kses_post( __( '<strong>Recommended: use a font family stack, not a single font.</strong> Applies to all info boxes, including info-bottom. Use normal CSS <code>font-family</code> syntax with comma-separated fallbacks, for example <code>system-ui, sans-serif</code>, <code>Georgia, serif</code>, or <code>ui-monospace, SFMono-Regular, Consolas, monospace</code>. The font must already exist on the visitor device or be loaded by the theme/site. The plugin does not load web fonts; the browser falls back to the next family in the stack.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><?php echo wp_kses_post( __( 'CSS font family list', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>system-ui, sans-serif</code></td></tr>
							<tr><td><code>info-font-color</code></td><td><?php echo wp_kses_post( __( 'Text color for all info boxes, including info-bottom and gallery-info-bottom. Any valid 6-digit hex color such as <code>#FFFFFF</code> or <code>#9FE8FF</code>. <strong>If you set it, it overrides the info-box text color only.</strong> If you leave it empty, info boxes continue using <code>controls-color</code> for backward compatibility; if neither is set, they fall back to white.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><?php esc_html_e( 'inherits controls-color', 'janzeman-shared-albums-for-google-photos' ); ?></td></tr>
							<tr><td><code>info-background-color</code></td><td><?php echo wp_kses_post( __( 'Background of the info boxes, the item counter and the album title. Use <code>rgba()</code> for a see-through background, for example <code>rgba(0, 0, 0, 0.8)</code> for darker or <code>transparent</code> for none. Without a background, the activity counts, the video length on tiles and the counter move close to the photo edges.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td>rgba(0, 0, 0, 0.5)</td></tr>
								<tr><td><code>info-halo-effect</code></td><td><?php echo wp_kses_post( __( 'Enable the dark readability halo behind overlay text globally. Applies to <code>info-top</code>, <code>info-top-secondary</code>, <code>info-bottom</code>, <code>gallery-info-bottom</code>, and the album title in inline and viewer modes unless the {halo} or {no-halo} token in a box changes it for that box. On by default only when <code>info-background-color</code> is <code>transparent</code>; with a background it is not needed.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>true</code>, <code>false</code></td><td><em><?php esc_html_e( 'false (true without a background)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>album-title-halo-effect</code></td><td><?php esc_html_e( 'Per-box halo override for the album title pill.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>true</code>, <code>false</code></td><td><em><?php esc_html_e( 'inherits info-halo-effect', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>info-wrap</code></td><td><?php echo wp_kses_post( __( 'Allow info box text to wrap to multiple lines instead of being cut off with "...". Useful when displaying long values such as descriptions ({description}) or combined EXIF strings. Set to "true" to enable wrapping; by default text is kept to a single line.<br><br><strong style="color: #d32f2f;">⚠️ IMPORTANT LIMITATION: Google Photos limits photo descriptions to 100 characters. Longer descriptions are truncated by Google, not by this plugin. Use info-wrap="true" to allow wrapping of text, but be aware of this Google-imposed limit.</strong>', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>true</code>, <code>false</code></td><td><em><?php esc_html_e( 'false (single line)', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>info-text-align</code></td><td><?php esc_html_e( 'Text alignment for all info boxes at once. Accepted values: "left", "center", "right". To align one box differently, write {left}, {center} or {right} into its text.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>left</code>, <code>center</code>, <code>right</code></td><td><em><?php esc_html_e( 'center', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
						</tbody>
					</table>
					<p id="box-tokens"><?php echo wp_kses_post( __( '<strong>Box settings as tokens.</strong> Write the settings of a text into the text itself, like placeholders: <code>info-bottom="{left}{no-halo}{date}"</code>. Tokens show nothing and may stand anywhere in the text. A text with only tokens keeps its default text, so <code>info-bottom="{left}"</code> keeps the counter and moves it to the left. Tokens in <code>viewer-</code>, <code>lightbox-</code> and <code>fullscreen-</code> texts apply only in that viewer. A token that does not belong to the text, such as <code>{gap-8}</code> in an info box, is ignored and never shown; administrators see a notice about it.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Token', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'What it does', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Works in', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Replaces', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr><td><code>{left}</code> <code>{center}</code> <code>{right}</code></td><td><?php esc_html_e( 'Aligns the text. For album-heading and album-link it also picks their place in a shared row.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php esc_html_e( 'info boxes, gallery-info-bottom, gallery-caption, album-heading, album-link', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>*-text-align</code></td></tr>
							<tr><td><code>{halo}</code> <code>{no-halo}</code></td><td><?php esc_html_e( 'Turns the dark halo around the letters on or off for this box.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php esc_html_e( 'info boxes, gallery-info-bottom', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>*-halo-effect</code></td></tr>
							<tr><td><code>{wrap}</code> <code>{no-wrap}</code></td><td><?php esc_html_e( 'Lets this box wrap to more lines, or keeps it on one line, whatever info-wrap says.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php esc_html_e( 'info boxes, gallery-info-bottom', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><em><?php esc_html_e( 'new', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>{top}</code> <code>{bottom}</code></td><td><?php esc_html_e( 'Places the text above or below the album. album-more-link also takes {both}.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php esc_html_e( 'album-heading, album-link, album-more-link', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>*-position</code></td></tr>
							<tr><td><code>{gap-N}</code></td><td><?php esc_html_e( 'Space in pixels (0-100) between the text and the album or the tile, for example {gap-8}.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php esc_html_e( 'gallery-caption, album-heading, album-link', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>*-gap</code></td></tr>
							<tr><td><code>{indent-N}</code></td><td><?php esc_html_e( 'Space in pixels (0-100) between the text and the album edge it is aligned to. Not used when centered.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php esc_html_e( 'album-heading, album-link', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>*-indent</code></td></tr>
						</tbody>
					</table>
					<p><?php echo wp_kses_post( __( '<strong>Obsolete:</strong> the per-box parameters <code>info-top-text-align</code>, <code>info-top-secondary-text-align</code>, <code>info-bottom-text-align</code>, <code>info-top-halo-effect</code>, <code>info-top-secondary-halo-effect</code>, <code>info-bottom-halo-effect</code>, <code>gallery-info-bottom-halo-effect</code>, <code>gallery-caption-gap</code>, <code>album-heading-position</code>, <code>album-heading-text-align</code>, <code>album-heading-gap</code>, <code>album-heading-indent</code>, the same four for <code>album-link</code>, and <code>album-more-link-position</code> still work. A token in the text wins over them. Use the tokens above instead.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>

						<h3><?php esc_html_e( 'Viewer Settings', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses_post( __( '<strong>Viewer</strong> means either Lightbox or Fullscreen, the two ways a visitor can open a larger photo view from the inline album. Use <code>viewer</code> to choose the active mode and <code>viewer-trigger</code> to choose how one active mode opens. Shared settings use <code>viewer-*</code> parameters; mode-specific overrides use <code>lightbox-*</code> or <code>fullscreen-*</code>. There is no sideways inheritance between modes. If <code>viewer</code> is not set, the site default from <strong>Settings</strong> decides which viewer is used.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
						<h4><?php esc_html_e( 'Viewer Examples', 'janzeman-shared-albums-for-google-photos' ); ?></h4>
						<p><code><?php echo esc_html( 'viewer="lightbox" viewer-trigger="double-click"' ); ?></code></p>
						<p><code><?php echo esc_html( 'viewer="both" lightbox-trigger="double-click" fullscreen-trigger="button"' ); ?></code></p>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Description', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr><td><code>viewer</code></td><td><?php echo wp_kses_post( __( 'Selects which viewer mode is active. Accepted values: <code>lightbox</code>, <code>fullscreen</code>, <code>both</code>, and <code>disabled</code>. The older value <code>lightbox, fullscreen</code> remains accepted as an alias for <code>both</code>.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>lightbox</code>, <code>fullscreen</code>, <code>both</code>, <code>disabled</code></td><td><em><?php esc_html_e( 'site default', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-trigger</code></td><td><?php echo wp_kses_post( __( 'How one active viewer opens. Accepted values: <code>button</code> (dedicated button only), <code>click</code> (button and single click), and <code>double-click</code> (button and double-click). Do not use this shared trigger with <code>viewer="both"</code>.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>button</code>, <code>click</code>, <code>double-click</code></td><td><em>button</em></td></tr>
							<tr><td><code>lightbox-trigger</code></td><td><?php echo wp_kses_post( __( 'Lightbox-specific trigger for <code>viewer="both"</code>: <code>button</code>, <code>click</code>, or <code>double-click</code>. A click or double-click gesture can belong to only one viewer mode.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>button</code>, <code>click</code>, <code>double-click</code></td><td><em>button</em></td></tr>
							<tr><td><code>fullscreen-trigger</code></td><td><?php echo wp_kses_post( __( 'Fullscreen-specific trigger for <code>viewer="both"</code>: <code>button</code>, <code>click</code>, or <code>double-click</code>. A click or double-click gesture can belong to only one viewer mode.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><code>button</code>, <code>click</code>, <code>double-click</code></td><td><em>button</em></td></tr>
							<tr><td><code>viewer-max-width</code></td><td><?php esc_html_e( 'Maximum displayed width for either viewer mode, in pixels.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 1</td><td><em><?php esc_html_e( 'not applied', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-max-height</code></td><td><?php esc_html_e( 'Maximum displayed height for either viewer mode, in pixels.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 1</td><td><em><?php esc_html_e( 'not applied', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-source-width</code></td><td><?php esc_html_e( 'Photo width requested for either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 1</td><td>1920</td></tr>
							<tr><td><code>viewer-source-height</code></td><td><?php esc_html_e( 'Photo height requested for either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 1</td><td>1440</td></tr>
							<tr><td><code>viewer-image-fit</code></td><td><?php esc_html_e( 'Photo fitting for either viewer mode: "contain" or "cover".', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>cover</code>, <code>contain</code></td><td>contain</td></tr>
							<tr><td><code>viewer-background-color</code></td><td><?php esc_html_e( 'Background or backdrop color for either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><em><?php esc_html_e( 'mode default', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-corner-radius</code></td><td><?php esc_html_e( 'Corner radius of the displayed viewer frame, in pixels.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 0</td><td>0</td></tr>
							<tr><td><code>viewer-controls-color</code></td><td><?php esc_html_e( 'Navigation and action control color for either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><em><?php esc_html_e( 'inherits controls-color', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-video-controls-color</code></td><td><?php esc_html_e( 'Video control color for either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><em><?php esc_html_e( 'inherits video-controls-color', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-video-controls-autohide</code></td><td><?php esc_html_e( 'Whether video controls auto-hide in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>true</code>, <code>false</code></td><td><em><?php esc_html_e( 'inherits video-controls-autohide', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-video-autoplay</code></td><td><?php esc_html_e( 'Whether videos start playing by themselves in either viewer mode: when the viewer opens on a video (from a gallery thumbnail, or a slider or carousel video slide) and when browsing to the next video. Videos on the page itself never start by themselves. A video already playing on the page always carries on in the viewer, and back.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>true</code>, <code>false</code></td><td>false</td></tr>
							<tr><td><code>viewer-show-navigation</code></td><td><?php esc_html_e( 'Whether previous and next controls are shown in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>true</code>, <code>false</code></td><td><em><?php esc_html_e( 'inherits show-navigation', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-open</code></td><td><?php esc_html_e( 'Open button in either viewer mode: "none", "album" or "this", or tokens such as {this}{always} with a tooltip. See open.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>none</code>, <code>album</code>, <code>this</code></td><td><em><?php esc_html_e( 'inherits open', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-download</code></td><td><?php esc_html_e( 'Download button in either viewer mode: "none" or "this", or tokens such as {this}{always} with a tooltip. See download.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>none</code>, <code>this</code></td><td><em><?php esc_html_e( 'inherits download', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-activity</code></td><td><?php esc_html_e( 'Activity icon in either viewer mode: "none", "true" or tokens such as {top-left}{icon} with a tooltip. Caption places fall back to bottom-left. See activity.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>none</code>, <code>true</code>, <?php esc_html_e( 'tokens', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><em><?php esc_html_e( 'inherits activity', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-slideshow</code></td><td><?php esc_html_e( 'Slideshow behavior for either viewer mode: "auto", "manual", or "disabled".', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>auto</code>, <code>manual</code>, <code>disabled</code></td><td>disabled</td></tr>
							<tr><td><code>viewer-slideshow-delay</code></td><td><?php esc_html_e( 'Slideshow delay for either viewer mode, in seconds.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Seconds, or a range such as <code>4-12</code>', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td>5</td></tr>
							<tr><td><code>viewer-slideshow-autoresume</code></td><td><?php esc_html_e( 'Inactivity delay before a viewer slideshow resumes, or "disabled".', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 1, <code>disabled</code></td><td><em><?php esc_html_e( 'inherits slideshow-autoresume', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-bottom</code></td><td><?php esc_html_e( 'Bottom info format in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'mode-aware info-bottom default', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-top</code></td><td><?php esc_html_e( 'First top info format in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'inherits info-top', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-top-secondary</code></td><td><?php esc_html_e( 'Second top info format in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'Text with placeholders', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'inherits info-top-secondary', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-font-size</code></td><td><?php esc_html_e( 'Info font size in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>8-48</td><td><em><?php esc_html_e( 'inherits info-font-size', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-font-family</code></td><td><?php esc_html_e( 'Info font family in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><?php echo wp_kses_post( __( 'CSS font family list', 'janzeman-shared-albums-for-google-photos' ) ); ?></td><td><em><?php esc_html_e( 'inherits info-font-family', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-font-color</code></td><td><?php esc_html_e( 'Info text color in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><em><?php esc_html_e( 'inherits info-font-color', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-info-background-color</code></td><td><?php esc_html_e( 'Info box background in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><em><?php esc_html_e( 'inherits info-background-color', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-mosaic</code></td><td><?php esc_html_e( 'Enable the thumbnail mosaic in either viewer mode.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>true</code>, <code>false</code></td><td>false</td></tr>
							<tr><td><code>viewer-mosaic-position</code></td><td><?php esc_html_e( 'Viewer mosaic position: "top", "bottom", "left", or "right".', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>top</code>, <code>bottom</code>, <code>left</code>, <code>right</code></td><td>bottom</td></tr>
							<tr><td><code>viewer-mosaic-layout</code></td><td><?php esc_html_e( 'Viewer mosaic layout: "outer" or "overlay".', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>outer</code>, <code>overlay</code></td><td>outer</td></tr>
							<tr><td><code>viewer-mosaic-count</code></td><td><?php esc_html_e( 'Viewer mosaic thumbnail count, or "auto".', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>auto</code>, &ge; 1</td><td>auto</td></tr>
							<tr><td><code>viewer-mosaic-gap</code></td><td><?php esc_html_e( 'Gap between viewer mosaic thumbnails, in pixels.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>0-100</td><td>8</td></tr>
							<tr><td><code>viewer-mosaic-opacity</code></td><td><?php esc_html_e( 'Opacity of inactive viewer mosaic thumbnails, from 0 to 1.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>0-1</td><td>0.3</td></tr>
							<tr><td><code>viewer-mosaic-background</code></td><td><?php esc_html_e( 'Background color of the viewer mosaic strip.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td><td><em><?php esc_html_e( 'transparent', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
							<tr><td><code>viewer-mosaic-corner-radius</code></td><td><?php esc_html_e( 'Corner radius of viewer mosaic thumbnails, in pixels.', 'janzeman-shared-albums-for-google-photos' ); ?></td><td>&ge; 0</td><td><em><?php esc_html_e( 'inherits mosaic corner radius', 'janzeman-shared-albums-for-google-photos' ); ?></em></td></tr>
						</tbody>
						</table>

						<h3><?php esc_html_e( 'Mode-Specific Overrides', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php echo wp_kses_post( __( 'Use the shared <code>viewer-*</code> parameters first. Every shared parameter listed above supports corresponding <code>lightbox-*</code> and <code>fullscreen-*</code> overrides with the same accepted values. For example, start with <code>viewer-image-fit="contain"</code>, then add <code>fullscreen-image-fit="cover"</code> only if Fullscreen needs different behavior. The two Lightbox settings below are unique and have no shared or Fullscreen equivalent.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
							<table class="jzsa-settings-table jzsa-settings-table--params">
								<thead>
									<tr>
										<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
										<th><?php esc_html_e( 'Description', 'janzeman-shared-albums-for-google-photos' ); ?></th>
										<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
										<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
									</tr>
								</thead>
								<tbody>
									<tr>
										<td><code>lightbox-fullscreen</code></td>
											<td><?php echo wp_kses_post( __( 'Controls whether the Fullscreen button appears inside the Lightbox view, enabling the three-step path Inline &rarr; Lightbox &rarr; Fullscreen. Accepted values: <code>button</code> and <code>disabled</code>. The default is <code>disabled</code>, except when <code>viewer="both"</code>, where it becomes <code>button</code>. Set an explicit value to override this in either direction. Unique to Lightbox; no Fullscreen counterpart.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
										<td><code>button</code>, <code>disabled</code></td>
										<td>disabled *</td>
									</tr>
									<tr>
										<td><code>lightbox-backdrop-color</code></td>
											<td><?php echo wp_kses_post( __( 'Color of the dimmed overlay behind the lightbox box. Accepts a hex code, <code>transparent</code>, or an <code>rgba()</code>/<code>hsla()</code> value. Semi-transparent values are typical because the page can show through. Unique to Lightbox; no Fullscreen counterpart.', 'janzeman-shared-albums-for-google-photos' ) ); ?></td>
										<td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td>
										<td>rgba(0,0,0,0.95)</td>
									</tr>
							</tbody>
						</table>

					<h3><?php esc_html_e( 'Mosaic Thumbnail Strip', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<p><?php esc_html_e( 'Display a strip of thumbnail previews alongside the inline slider or carousel. Works with mode="slider" and mode="carousel". The strip is synchronized with the inline display - clicking a thumbnail jumps to that photo.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Description', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>mosaic</code></td>
								<td><?php esc_html_e( 'Enable the mosaic thumbnail strip: "true" or "false".', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>true</code>, <code>false</code></td>
								<td>false</td>
							</tr>
							<tr>
								<td><code>mosaic-position</code></td>
								<td><?php esc_html_e( 'Position of the thumbnail strip relative to the inline display: "top", "bottom", "left", or "right".', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>top</code>, <code>bottom</code>, <code>left</code>, <code>right</code></td>
								<td>bottom</td>
							</tr>
							<tr>
								<td><code>mosaic-count</code></td>
								<td><?php esc_html_e( 'Number of thumbnails visible at once in the strip. Use an integer (e.g. "5") or "auto" to let the plugin calculate the best fit based on the available space.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>auto</code>, &ge; 1</td>
								<td>auto</td>
							</tr>
							<tr>
								<td><code>mosaic-gap</code></td>
								<td><?php esc_html_e( 'Gap in pixels between thumbnails in the mosaic strip.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>0-100</td>
								<td>8</td>
							</tr>
							<tr>
								<td><code>mosaic-opacity</code></td>
								<td><?php esc_html_e( 'Opacity of inactive (non-active) thumbnails in the mosaic strip. Accepts a value between 0 (invisible) and 1 (fully opaque). The active thumbnail is always fully opaque.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>0-1</td>
								<td>0.3</td>
							</tr>
							<tr>
								<td><code>mosaic-background</code></td>
								<td><?php esc_html_e( 'Background color of the inline mosaic strip container. Accepts "transparent" or a 6-digit hex color (e.g. "#000000"). Useful to keep thumbnails visible on bright images.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td>
								<td>transparent</td>
							</tr>
							<tr>
								<td><code>mosaic-corner-radius</code></td>
								<td><?php esc_html_e( 'Rounded corner radius in pixels for the mosaic strip and its thumbnails. When not set, inherits from corner-radius.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td>&ge; 0</td>
								<td><?php esc_html_e( 'corner-radius', 'janzeman-shared-albums-for-google-photos' ); ?></td>
							</tr>
							</tbody>
						</table>

						<h3><?php esc_html_e( 'Video Support (Experimental)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<p><?php echo wp_kses( __( 'Albums containing videos will attempt to detect and play them using the built-in HTML5 video element with Plyr-based controls. Please notice: <strong>This is an experimental feature. The video playback experience might not be perfect under all conditions.</strong>', 'janzeman-shared-albums-for-google-photos' ), array( 'strong' => array() ) ); ?></p>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th><?php esc_html_e( 'Parameter', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Description', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Values', 'janzeman-shared-albums-for-google-photos' ); ?></th>
								<th><?php esc_html_e( 'Default', 'janzeman-shared-albums-for-google-photos' ); ?></th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>show-videos</code></td>
								<td><?php esc_html_e( 'Include videos from mixed albums: "true" or "false". Videos are shown by default; set to "false" to display only photos and filter out all video items.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>true</code>, <code>false</code></td>
								<td>true</td>
							</tr>
							<tr>
								<td><code>video-quality</code></td>
								<td><?php esc_html_e( 'Quality Google Photos videos play in. "auto" picks 360p, 720p or 1080p for the player size and the connection: it starts in 720p at most, lowers the quality while playing when the connection cannot keep up, and lets the next video start higher once the connection has proved fast enough. "720p" and "1080p" prefer the selected rendition without adapting, but may fall back to another rendition on failure. "original" plays the uploaded file, which can be very large and may need to load completely before it starts; some browsers cannot play every original (8K or HEVC, for example). Downloads always give the original. iCloud videos are not affected.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>auto</code>, <code>720p</code>, <code>1080p</code>, <code>original</code></td>
								<td>auto</td>
							</tr>
							<tr>
								<td><code>video-controls-autohide</code></td>
									<td><?php esc_html_e( 'Auto-hide the video control bar after a few seconds of inactivity in inline mode: "true" or "false". When enabled, controls reappear on hover or tap. Use viewer-video-controls-autohide for Lightbox and Fullscreen, then use mode-specific overrides only when one viewer mode needs different behavior.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>true</code>, <code>false</code></td>
								<td>false</td>
							</tr>
							<tr>
								<td><code>video-controls-color</code></td>
									<td><?php esc_html_e( 'Accent color for the video buttons, the length under the big play button and the progress and volume sliders in inline mode. The times in the control bar stay white. Any valid CSS hex color (e.g. "#00b2ff", "#FF69B4"). Use viewer-video-controls-color for Lightbox and Fullscreen, then use mode-specific overrides only when one viewer mode needs a different color.', 'janzeman-shared-albums-for-google-photos' ); ?></td>
								<td><code>#RRGGBB</code>, <code>rgb()</code>, <code>rgba()</code>, <code>hsl()</code>, <code>hsla()</code>, <code>transparent</code></td>
								<td><?php esc_html_e( 'controls-color', 'janzeman-shared-albums-for-google-photos' ); ?></td>
							</tr>
						</tbody>
					</table>

					<h3><?php esc_html_e( 'Other Settings', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<table class="jzsa-settings-table jzsa-settings-table--params">
						<thead>
							<tr>
								<th>Parameter</th>
								<th>Description</th>
								<th>Values</th>
								<th>Default</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td><code>album-cache-refresh</code></td>
								<td>How often the album's photo list is re-fetched from Google Photos or iCloud, in hours. Only the album listing is affected; per-photo metadata (EXIF, description, etc.) is cached separately and is not cleared by this setting. Useful for albums that are updated frequently (e.g. live event albums). Example: album-cache-refresh="1" to refresh every hour. The old name <code>cache-refresh</code> still works for backward compatibility.</td>
								<td>&ge; 1</td>
								<td>168 (7 days)</td>
							</tr>
							<tr>
								<td><code>interaction-lock</code></td>
								<td>Master interaction lock: when "true", disables swipe/drag, keyboard navigation, click/tap photo navigation, and viewer entry through gallery thumbnails, gestures, or buttons. Interactive controls are hidden; passive indicators such as counters and progress indicators can remain visible.</td>
								<td><code>true</code>, <code>false</code></td>
								<td>false</td>
							</tr>
							<tr>
								<td><code>download-size-warning</code></td>
								<td>Large-download warning threshold (in MB) for proxied downloads (photo or video). If exceeded, the visitor gets a yes/no confirmation dialog before continuing. Set <code>0</code> to disable the warning. Hard server limit: 512 MB.</td>
								<td>&ge; 0</td>
								<td>128</td>
							</tr>
						</tbody>
					</table>
