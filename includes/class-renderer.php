<?php
/**
 * Gallery Renderer: Generates HTML output for gallery display
 *
 * Output Phase - Responsible for rendering data to display format
 *
 * @package JZSA_Shared_Albums
 */

// Exit if accessed directly
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Swiper Renderer Class
 */
class JZSA_Renderer {

	/**
	 * Render gallery HTML
	 *
	 * @param array $config Gallery configuration
	 * @return string HTML output
	 */
	public function render( $config ) {
		$config     = $this->resolve_source_in_info_formats( $config );
		$gallery_id = $this->generate_gallery_id();

		$html = '';

		// Add deprecation warning for users who can access the plugin admin UI.
		if ( ! empty( $config['show-deprecation-warning'] ) && is_user_logged_in() && current_user_can( jzsa_get_admin_capability() ) ) {
			$html .= $this->render_deprecation_notice();
		}

		// Warn privileged users if mosaic is used with an incompatible mode.
		if ( ! empty( $config['mosaic'] ) && isset( $config['mode'] ) && 'gallery' === $config['mode'] && is_user_logged_in() && current_user_can( jzsa_get_admin_capability() ) ) {
			$html .= $this->render_mosaic_mode_notice();
		}

		// Warn privileged users about parameters that were silently ignored.
		if ( ! empty( $config['unknown-attributes'] ) && is_user_logged_in() && current_user_can( jzsa_get_admin_capability() ) ) {
			$html .= $this->render_unknown_attribute_notice( $config['unknown-attributes'] );
		}

		// Warn privileged users about values and tokens that do nothing.
		if ( ! empty( $config['ignored-settings'] ) && is_user_logged_in() && current_user_can( jzsa_get_admin_capability() ) ) {
			$html .= $this->render_ignored_settings_notice( $config['ignored-settings'] );
		}

		if ( isset( $config['mode'] ) && 'gallery' === $config['mode'] && isset( $config['gallery-video-inline'] ) && false === $config['gallery-video-inline'] && $this->effective_gallery_video_inline( $config ) && is_user_logged_in() && current_user_can( jzsa_get_admin_capability() ) ) {
			$html .= $this->render_video_inline_fallback_notice();
		}

		if ( ! empty( $config['unplayable-videos'] ) && is_user_logged_in() && current_user_can( jzsa_get_admin_capability() ) ) {
			$html .= $this->render_unplayable_video_notice( $config['unplayable-videos'] );
		}

		$html .= $this->render_album_texts( $config, 'top' ) . $this->render_album_more_link( $config, 'top' );
		$html .= $this->render_media_prefetch_script( $config );
		$html .= $this->render_thumbnail_file_preloads( $config );

		// Gallery mode: plain thumbnail gallery, no Swiper structure
		if ( isset( $config['mode'] ) && 'gallery' === $config['mode'] ) {
			$html .= $this->build_thumbnail_gallery_container( $gallery_id, $config );
			$html .= $this->render_progressive_layout_notice( $gallery_id, $config );
			return $html . $this->render_album_more_link( $config, 'bottom' ) . $this->render_album_texts( $config, 'bottom' );
		}

		// Build Swiper gallery container
		$html .= $this->build_gallery_container( $gallery_id, $config );
		$html .= $this->render_progressive_layout_notice( $gallery_id, $config );

		return $html . $this->render_album_more_link( $config, 'bottom' ) . $this->render_album_texts( $config, 'bottom' );
	}

	/**
	 * Ask for an iCloud album's direct photo URLs while the page is still loading.
	 *
	 * The album script asks for them only once it runs, which on a slow site with
	 * deferred scripts is several seconds after the HTML arrived; when the album's
	 * URL map has expired, that request itself takes several more. This small
	 * script starts the same request right away and the album script picks up its
	 * answer (see loadDirectMediaUrls() in swiper-init.js). It asks for exactly
	 * what getDirectMediaRequest() there would, so both share one request.
	 *
	 * @param array $config Gallery configuration.
	 * @return string Inline script, or '' when the album has no stable media URLs.
	 */
	private function render_media_prefetch_script( $config ) {
		$request = $this->direct_media_request( $config );
		if ( null === $request ) {
			return '';
		}

		$key = $request['album'] . '|' . implode( ',', $request['renditions'] );
		$url = admin_url( 'admin-ajax.php' ) . '?action=jzsa_media_urls&album=' . rawurlencode( $request['album'] ) . '&r=' . rawurlencode( implode( ',', $request['renditions'] ) );
		// The activity counts come with the same answer (one request to the site instead of two).
		$activity = ! empty( $config['activity'] ) || ! empty( $config['lightbox-activity'] ) || ! empty( $config['fullscreen-activity'] );
		if ( $activity ) {
			$url .= '&a=1';
		}
		$flags = JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES;

		return sprintf(
			'<script id="jzsa-media-prefetch-%1$s">(function(w){var s=w.jzsaMediaPrefetch=w.jzsaMediaPrefetch||{},k=%2$s;if(s[k]||!w.fetch){return;}s[k]={at:Date.now(),a:%4$s,p:w.fetch(%3$s,{credentials:"same-origin"}).then(function(r){return r.json();})};})(window);</script>',
			esc_attr( substr( md5( $key ), 0, 8 ) ),
			wp_json_encode( $key, $flags ),
			wp_json_encode( $url, $flags ),
			$activity ? '1' : '0'
		);
	}

	/** Gallery tiles from stored thumbnail files that start loading with the page. */
	const THUMBNAIL_FILE_PRELOADS = 12;

	/**
	 * Start loading the first gallery tiles that are stored thumbnail files.
	 *
	 * The tiles themselves are built by the album script, which on a slow site
	 * runs seconds after the HTML arrived. Files stored on the site need nothing
	 * from the script, so the browser can fetch the first screen right away.
	 * Not for shuffled albums, whose first tiles are only known in the browser.
	 *
	 * @param array $config Gallery configuration.
	 * @return string Preload links, or ''.
	 */
	private function render_thumbnail_file_preloads( $config ) {
		if ( ! isset( $config['mode'] ) || 'gallery' !== $config['mode'] || empty( $config['photos'] ) || ! is_array( $config['photos'] )
			|| ( isset( $config['order'] ) && 'shuffle' === $config['order'] ) ) {
			return '';
		}

		$html = '';
		foreach ( array_slice( $config['photos'], 0, self::THUMBNAIL_FILE_PRELOADS ) as $photo ) {
			if ( is_array( $photo ) && ! empty( $photo['tile'] ) && ! empty( $photo['tile_fallback'] ) ) {
				$html .= sprintf( '<link rel="preload" as="image" href="%s" fetchpriority="high">', esc_url( $photo['tile'] ) );
			}
		}
		return $html;
	}

	/**
	 * Album and renditions the album script will ask direct URLs for.
	 *
	 * Mirrors getDirectMediaRequest() in swiper-init.js: the preview (or full),
	 * thumb and tile of every item, videos only when they show as plain thumbnails.
	 *
	 * @param array $config Gallery configuration.
	 * @return array|null album, renditions (sorted); null when there is nothing to ask for.
	 */
	private function direct_media_request( $config ) {
		if ( empty( $config['photos'] ) || ! is_array( $config['photos'] ) ) {
			return null;
		}

		$video_thumbs_are_images = isset( $config['mode'] ) && 'gallery' === $config['mode'] && ! $this->effective_gallery_video_inline( $config );
		$album                   = '';
		$renditions              = array();
		foreach ( $config['photos'] as $photo ) {
			if ( ! is_array( $photo ) || ( isset( $photo['type'] ) && 'video' === $photo['type'] && ! $video_thumbs_are_images ) ) {
				continue;
			}
			$main = ! empty( $photo['preview'] ) ? $photo['preview'] : ( $photo['full'] ?? '' );
			foreach ( array( $main, $photo['thumb'] ?? '', $photo['tile'] ?? '' ) as $url ) {
				$parsed = $this->parse_stable_media_url( $url );
				if ( null !== $parsed && ( '' === $album || $parsed['album'] === $album ) ) {
					$album                            = $parsed['album'];
					$renditions[ $parsed['rendition'] ] = true;
				}
			}
		}
		if ( '' === $album || empty( $renditions ) ) {
			return null;
		}

		$renditions = array_keys( $renditions );
		sort( $renditions, SORT_STRING );

		return array(
			'album'      => $album,
			'renditions' => $renditions,
		);
	}

	/**
	 * Album and rendition of a stable media URL (?jzsa_media=1), like parseStableMediaUrl() in swiper-init.js.
	 *
	 * @param mixed $url URL.
	 * @return array|null album, rendition.
	 */
	private function parse_stable_media_url( $url ) {
		if ( ! is_string( $url ) || false === strpos( $url, 'jzsa_media=1' ) ) {
			return null;
		}
		$query = wp_parse_url( $url, PHP_URL_QUERY );
		if ( ! is_string( $query ) ) {
			return null;
		}
		parse_str( $query, $params );
		if ( ! isset( $params['jzsa_media'] ) || '1' !== $params['jzsa_media'] || empty( $params['album'] ) || empty( $params['id'] ) || empty( $params['r'] ) || ! is_string( $params['album'] ) || ! is_string( $params['r'] ) ) {
			return null;
		}

		return array(
			'album'     => $params['album'],
			'rendition' => $params['r'],
		);
	}

	/**
	 * Render the album-heading and album-link placed above or below the album.
	 *
	 * album-heading defaults to the top and album-link to the bottom. A text
	 * alone keeps its plain markup. When both share a position they go into
	 * one row (.jzsa-album-bar) with left, center and right places, chosen by
	 * each text's -text-align.
	 *
	 * @param array  $config   Gallery configuration.
	 * @param string $position 'top' or 'bottom'.
	 * @return string HTML.
	 */
	private function render_album_texts( $config, $position ) {
		$keys = array();
		foreach ( array( 'album-heading', 'album-link' ) as $key ) {
			if ( $this->album_text_position( $config, $key ) === $position ) {
				$keys[] = $key;
			}
		}

		// Only texts that will actually show count, so a lone text keeps its plain markup.
		$keys = array_values(
			array_filter(
				$keys,
				function ( $key ) use ( $config ) {
					return '' !== $this->render_album_text( $config, $key, false );
				}
			)
		);
		if ( empty( $keys ) ) {
			return '';
		}
		if ( 1 === count( $keys ) ) {
			return $this->render_album_text( $config, $keys[0], false );
		}

		$parts = array();
		foreach ( $keys as $key ) {
			$parts[] = $this->render_album_text( $config, $key, true );
		}

		$bar_styles = $this->album_width_styles( $config );
		$bar_gap    = $this->album_bar_gap( $config, $position );
		if ( null !== $bar_gap ) {
			$bar_styles[] = sprintf( '%s: %dpx', $this->album_gap_property( $position ), $bar_gap );
		}

		return sprintf(
			'<div class="jzsa-album-bar jzsa-album-bar-%s"%s>%s</div>',
			esc_attr( $position ),
			$this->style_attribute( $bar_styles ),
			implode( '', $parts )
		);
	}

	/**
	 * Render album-heading or album-link.
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    'album-heading' or 'album-link'.
	 * @param bool   $in_bar Whether it shares a row.
	 * @return string HTML, or '' when it is not shown.
	 */
	private function render_album_text( $config, $key, $in_bar ) {
		return 'album-heading' === $key ? $this->render_album_heading( $config, $in_bar ) : $this->render_album_link( $config, $in_bar );
	}

	/**
	 * CSS class of an album-level text; in a shared row it also names its place.
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    Parameter name.
	 * @param bool   $in_bar Whether it shares a row.
	 * @return string
	 */
	private function album_text_class( $config, $key, $in_bar ) {
		$class = 'jzsa-' . $key;
		if ( $in_bar ) {
			$class .= ' jzsa-album-bar-' . $this->album_text_align( $config, $key );
		}
		return $class;
	}

	/**
	 * Width styles that make an album-level text or row as wide as the album.
	 *
	 * @param array $config Gallery configuration.
	 * @return string[] CSS declarations.
	 */
	private function album_width_styles( $config ) {
		// Same width rule as the album itself: galleries only take an explicit width.
		$is_gallery = isset( $config['mode'] ) && 'gallery' === $config['mode'];
		$has_width  = isset( $config['width'] ) && 'auto' !== $config['width'] && ( ! $is_gallery || ! empty( $config['width-explicit'] ) );
		if ( ! $has_width ) {
			return array();
		}
		return array( sprintf( 'width: %dpx', intval( $config['width'] ) ), 'max-width: 100%' );
	}

	/**
	 * Render the optional album-heading shown above the album, in any mode.
	 *
	 * Supports {album-title} and {items}. The heading gets the album's width so
	 * it lines up with the album's left edge.
	 *
	 * @param array $config Gallery configuration.
	 * @param bool  $in_bar Whether it shares a row with album-link.
	 * @return string HTML, or '' when album-heading is not set.
	 */
	private function render_album_heading( $config, $in_bar = false ) {
		$text = $this->resolve_album_text( $config, 'album-heading' );
		if ( '' === $text ) {
			return '';
		}

		$html = $this->album_text_html( $text );
		$url  = isset( $config['album-url'] ) ? esc_url( $config['album-url'] ) : '';
		if ( '' !== $url && false !== strpos( (string) $config['album-heading'], '{open-album}' ) ) {
			$html = sprintf( '<a class="jzsa-info-link" href="%s" target="_blank" rel="noopener noreferrer">%s</a>', $url, $html );
		}

		return sprintf( '<h3 class="%s"%s>%s</h3>', $this->album_text_class( $config, 'album-heading', $in_bar ), $this->style_attribute( $this->album_text_styles( $config, 'album-heading', $in_bar ) ), $html );
	}

	/**
	 * Render the optional album-link shown below the album, in any mode.
	 *
	 * A text link to the album on its source (Google Photos or iCloud), so
	 * visitors can open it there. Supports {album-title}, {items} and {source}.
	 *
	 * @param array $config Gallery configuration.
	 * @param bool  $in_bar Whether it shares a row with album-heading.
	 * @return string HTML, or '' when album-link is not set or the album has no URL.
	 */
	private function render_album_link( $config, $in_bar = false ) {
		$text = $this->resolve_album_text( $config, 'album-link' );
		$url  = isset( $config['album-url'] ) ? esc_url( $config['album-url'] ) : '';
		if ( '' === $text || '' === $url ) {
			return '';
		}

		return sprintf(
			'<p class="%s"%s><a href="%s" target="_blank" rel="noopener noreferrer">%s</a></p>',
			$this->album_text_class( $config, 'album-link', $in_bar ),
			$this->style_attribute( $this->album_text_styles( $config, 'album-link', $in_bar ) ),
			$url,
			$this->album_text_html( $text )
		);
	}

	/**
	 * Render the album-more-link notice when the album has more items than are shown.
	 *
	 * Shown only when the album's total is known, the source or the plugin's cap
	 * left items out, and the site did not choose a smaller limit itself.
	 *
	 * @param array  $config   Gallery configuration.
	 * @param string $position 'top' or 'bottom'.
	 * @return string HTML, or '' when not shown.
	 */
	private function render_album_more_link( $config, $position ) {
		$placement = isset( $config['album-more-link-position'] ) ? $config['album-more-link-position'] : 'both';
		if ( 'both' !== $placement && $placement !== $position ) {
			return '';
		}
		if ( ! $this->album_has_more_items( $config ) ) {
			return '';
		}

		$text = $this->resolve_album_text( $config, 'album-more-link' );
		$url  = isset( $config['album-url'] ) ? esc_url( $config['album-url'] ) : '';
		if ( '' === $text || '' === $url ) {
			return '';
		}

		$styles = $this->album_width_styles( $config );

		return sprintf(
			'<p class="jzsa-album-more-link jzsa-album-more-link-%s"%s><a href="%s" target="_blank" rel="noopener noreferrer">%s</a></p>',
			esc_attr( $position ),
			$this->style_attribute( $styles ),
			$url,
			$this->album_text_html( $text )
		);
	}

	/**
	 * Whether the album holds more items than the plugin could load.
	 *
	 * @param array $config Gallery configuration.
	 * @return bool
	 */
	private function album_has_more_items( $config ) {
		if ( ! empty( $config['limit-explicit'] ) || ! isset( $config['album-total-count'] ) || null === $config['album-total-count'] ) {
			return false;
		}
		$available = isset( $config['album-available-count'] ) ? intval( $config['album-available-count'] ) : 0;
		return $available > 0 && intval( $config['album-total-count'] ) > $available;
	}

	/**
	 * Resolve {album-title}, {items} and {source} in an album-level text parameter.
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    Parameter name.
	 * @return string Resolved, trimmed text ('' when not set).
	 */
	private function resolve_album_text( $config, $key ) {
		$format = isset( $config[ $key ] ) ? (string) $config[ $key ] : '';
		if ( '' === $format ) {
			return '';
		}

		if ( isset( $config['progressive-total-count'] ) ) {
			$items = intval( $config['progressive-total-count'] );
		} else {
			$items = isset( $config['photos'] ) && is_array( $config['photos'] ) ? count( $config['photos'] ) : 0;
		}

		// Link placeholders belong to the photos: here only the icons stay (as tokens
		// that album_text_html turns into icons); {open-album} is handled by the caller.
		$format = preg_replace( '/\{(open-item|open-photo|open-album|download-item|download-photo)\}/', '', $format );

		return trim(
			strtr(
				$format,
				array(
					'{album-title}' => isset( $config['album-title'] ) ? (string) $config['album-title'] : '',
					'{items}'       => (string) $items,
					'{total-items}' => isset( $config['album-total-count'] ) ? (string) intval( $config['album-total-count'] ) : (string) $items,
					'{source}'      => $this->album_source_name( $config ),
				)
			)
		);
	}

	/**
	 * Escape resolved album text and turn {open-icon} / {download-icon} into icons.
	 *
	 * @param string $text Resolved text.
	 * @return string HTML.
	 */
	private function album_text_html( $text ) {
		return strtr(
			esc_html( $text ),
			array(
				'{open-icon}'     => '<span class="jzsa-info-icon jzsa-info-icon-open" aria-hidden="true"></span>',
				'{download-icon}' => '<span class="jzsa-info-icon jzsa-info-icon-download" aria-hidden="true"></span>',
			)
		);
	}

	/**
	 * Resolve {source} in info box and caption formats, the same way as in
	 * the album-level texts, so a link such as "View in {source}" names the service.
	 *
	 * @param array $config Gallery configuration.
	 * @return array
	 */
	private function resolve_source_in_info_formats( $config ) {
		foreach ( $config as $key => $value ) {
			if ( is_string( $value ) && false !== strpos( $value, '{source}' ) && preg_match( '/(^|-)info-(top|top-secondary|bottom)$|(^|-)caption$/', (string) $key ) ) {
				$config[ $key ] = str_replace( '{source}', $this->album_source_name( $config ), $value );
			}
		}
		return $config;
	}

	/**
	 * Name of the service the album comes from, for {source}: "iCloud Photos" or "Google Photos".
	 *
	 * @param array $config Gallery configuration.
	 * @return string
	 */
	private function album_source_name( $config ) {
		$url = isset( $config['album-url'] ) ? (string) $config['album-url'] : '';
		return ( '' !== $url && JZSA_ICloud_Provider::is_icloud_url( $url ) ) ? 'iCloud Photos' : 'Google Photos';
	}

	/**
	 * Alignment of an album-level text: 'left', 'center' or 'right'.
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    Parameter name, for example 'album-heading'.
	 * @return string
	 */
	private function album_text_align( $config, $key ) {
		$align_key = $key . '-text-align';
		return isset( $config[ $align_key ] ) && in_array( $config[ $align_key ], array( 'center', 'right' ), true )
			? $config[ $align_key ]
			: 'left';
	}

	/**
	 * Width, alignment, indent and gap styles that line an album-level text up with the album.
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    Parameter name, for example 'album-heading'.
	 * @param bool   $in_bar Whether the text shares a row, which then carries the width.
	 * @return string[] CSS declarations.
	 */
	private function album_text_styles( $config, $key, $in_bar = false ) {
		$styles = $in_bar ? array() : $this->album_width_styles( $config );

		$align = $this->album_text_align( $config, $key );
		if ( 'left' !== $align ) {
			$styles[] = 'text-align: ' . $align;
		}

		// The indent moves the text away from the edge it is aligned to.
		$indent = isset( $config[ $key . '-indent' ] ) ? intval( $config[ $key . '-indent' ] ) : 0;
		if ( $indent > 0 && 'center' !== $align ) {
			$styles[] = sprintf( 'padding-%s: %dpx', $align, $indent );
		}

		// The gap is the space between the text and the album. In a shared row the
		// row carries it, so the texts drop their own margin on that side.
		$position = $this->album_text_position( $config, $key );
		$gap      = $in_bar ? $this->album_bar_gap( $config, $position ) : $this->album_text_gap( $config, $key );
		if ( null !== $gap ) {
			$styles[] = sprintf( '%s: %dpx', $this->album_gap_property( $position ), $in_bar ? 0 : $gap );
		}

		return $styles;
	}

	/**
	 * Side of the album an album-level text is on: 'top' or 'bottom'.
	 * album-heading defaults to the top, album-link to the bottom.
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    'album-heading' or 'album-link'.
	 * @return string
	 */
	private function album_text_position( $config, $key ) {
		$position_key = $key . '-position';
		if ( isset( $config[ $position_key ] ) && in_array( $config[ $position_key ], array( 'top', 'bottom' ), true ) ) {
			return $config[ $position_key ];
		}
		return 'album-link' === $key ? 'bottom' : 'top';
	}

	/**
	 * album-heading-gap or album-link-gap in pixels, or null when not set (the theme's margin applies).
	 *
	 * @param array  $config Gallery configuration.
	 * @param string $key    'album-heading' or 'album-link'.
	 * @return int|null
	 */
	private function album_text_gap( $config, $key ) {
		return isset( $config[ $key . '-gap' ] ) && null !== $config[ $key . '-gap' ] ? intval( $config[ $key . '-gap' ] ) : null;
	}

	/**
	 * Gap of a shared row: the larger gap of the texts on that side, or null when neither sets one.
	 *
	 * @param array  $config   Gallery configuration.
	 * @param string $position 'top' or 'bottom'.
	 * @return int|null
	 */
	private function album_bar_gap( $config, $position ) {
		$gap = null;
		foreach ( array( 'album-heading', 'album-link' ) as $key ) {
			$key_gap = $this->album_text_gap( $config, $key );
			if ( null !== $key_gap && $this->album_text_position( $config, $key ) === $position ) {
				$gap = null === $gap ? $key_gap : max( $gap, $key_gap );
			}
		}
		return $gap;
	}

	/**
	 * CSS margin that faces the album: below a text on top, above a text at the bottom.
	 *
	 * @param string $position 'top' or 'bottom'.
	 * @return string
	 */
	private function album_gap_property( $position ) {
		return 'top' === $position ? 'margin-bottom' : 'margin-top';
	}

	/**
	 * Build a style attribute from CSS declarations.
	 *
	 * @param string[] $styles CSS declarations.
	 * @return string ' style="..."' or ''.
	 */
	private function style_attribute( $styles ) {
		return ! empty( $styles ) ? sprintf( ' style="%s;"', esc_attr( implode( '; ', $styles ) ) ) : '';
	}

	/**
	 * Render error message
	 *
	 * @param string $title   Error title
	 * @param string $message Error message
	 * @param string $help    Help text or link
	 * @return string HTML
	 */
	public function render_error( $title, $message, $help = '' ) {
		$full_message = $message;
		if ( ! empty( $help ) ) {
			$full_message .= ' ' . $help;
		}

		return sprintf(
			'<div class="jzsa-error" style="border: 1px solid #d6a4a4; border-left: 4px solid #a93b3b; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fff7f7; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 6px 0; color: #632d2d; font-size: 13px; font-weight: 600;">%s %s</p>' .
			'<p style="margin: 0; color: #632d2d; font-size: 12px;">%s</p>' .
			'</div>',
			esc_html__( 'Error:', 'janzeman-shared-albums-for-google-photos' ),
			esc_html( $title ),
			wp_kses(
				$full_message,
				array(
					'a'      => array(
						'href'   => array(),
						'target' => array(),
						'rel'    => array(),
					),
					'strong' => array(),
				)
			)
		);
	}

	/**
	 * Render deprecation warning
	 *
	 * @return string HTML
	 */
	private function render_deprecation_notice() {
		return sprintf(
			'<div class="jzsa-warning" style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 13px; font-weight: 600;">%s %s</p>' .
			'<p style="margin: 0; color: #6b4e12; font-size: 12px;">%s</p>' .
			'</div>',
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Short Link Detected: The short link works, but the full link is recommended.', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'This warning is only shown to logged-in administrators. Consider updating the shortcode to the full link (https://photos.google.com/share/...), which does not depend on a redirect.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Render mosaic mode compatibility warning (admins only)
	 *
	 * @return string HTML
	 */
	private function render_mosaic_mode_notice() {
		return sprintf(
			'<div class="jzsa-warning" style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 13px; font-weight: 600;">%s %s</p>' .
			'<p style="margin: 0; color: #6b4e12; font-size: 12px;">%s</p>' .
			'</div>',
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Mosaic Requires Slider or Carousel Mode', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'The mosaic="true" parameter only works with mode="slider" or mode="carousel". It is ignored in the default gallery mode. Please add mode="slider" or mode="carousel" to your shortcode.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Whether gallery videos really play inline.
	 *
	 * With gallery-video-inline="false" a video thumbnail only opens the viewer, so
	 * without lightbox and fullscreen the video could not be played at all; it then
	 * stays inline.
	 *
	 * @param array $config Configuration.
	 * @return bool
	 */
	private function effective_gallery_video_inline( $config ) {
		if ( ! isset( $config['gallery-video-inline'] ) || false !== $config['gallery-video-inline'] ) {
			return true;
		}
		$lightbox   = isset( $config['lightbox-toggle'] ) ? $config['lightbox-toggle'] : 'disabled';
		$fullscreen = isset( $config['fullscreen-toggle'] ) ? $config['fullscreen-toggle'] : 'disabled';
		if ( 'disabled' === $lightbox && 'disabled' === $fullscreen ) {
			return true;
		}
		if ( ! empty( $config['interaction-lock'] ) ) {
			return true;
		}

		return false;
	}

	/**
	 * Data attribute for viewer-video-autoplay, only when switched on so existing
	 * albums keep their exact markup.
	 *
	 * @param array $config Configuration.
	 * @return array
	 */
	private function build_viewer_video_autoplay_attribute( $config ) {
		return empty( $config['viewer-video-autoplay'] ) ? array() : array( 'data-viewer-video-autoplay="true"' );
	}

	/**
	 * Whether an info box or caption format uses {download-item}, which needs the
	 * album's download control even when the download button itself is off.
	 *
	 * @param array $config Configuration.
	 * @return bool
	 */
	private function info_formats_use_download( $config ) {
		foreach ( $config as $key => $value ) {
			if ( is_string( $value ) && preg_match( '/(info|caption)/', (string) $key ) && preg_match( '/\{download-(item|photo)\}/', $value ) ) {
				return true;
			}
			if ( is_array( $value ) && $this->info_formats_use_download( $value ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Data attributes for open="item", the custom open / download tooltips and
	 * the "always" visibility,
	 * only when set, so existing albums keep their exact markup. Tooltips get
	 * {source}, {album-title} and {items} resolved here.
	 *
	 * @param array $config Configuration.
	 * @return array
	 */
	private function build_open_download_attributes( $config ) {
		$attrs = array();
		foreach ( array( '', 'lightbox-', 'fullscreen-' ) as $prefix ) {
			if ( isset( $config[ $prefix . 'open-target' ] ) && 'item' === $config[ $prefix . 'open-target' ] ) {
				$attrs[] = sprintf( 'data-%sopen-target="item"', $prefix );
			}
			foreach ( array( 'open', 'download' ) as $name ) {
				$text = trim( str_replace( array( '{open-icon}', '{download-icon}' ), '', $this->resolve_album_text( $config, $prefix . $name . '-tooltip' ) ) );
				if ( '' !== $text ) {
					$attrs[] = sprintf( 'data-%s%s-tooltip="%s"', $prefix, $name, esc_attr( $text ) );
				}
				if ( isset( $config[ $prefix . $name . '-visibility' ] ) && 'always' === $config[ $prefix . $name . '-visibility' ] ) {
					$attrs[] = sprintf( 'data-%s%s-visibility="always"', $prefix, $name );
				}
			}
			// activity="…": settings as words, so the JS reads them the way they are written.
			$activity = isset( $config[ $prefix . 'activity' ] ) && is_array( $config[ $prefix . 'activity' ] ) ? $config[ $prefix . 'activity' ] : null;
			if ( null !== $activity ) {
				$attrs[] = sprintf(
					'data-%sactivity="%s"',
					$prefix,
					esc_attr( implode( ' ', array( $activity['place'], $activity['show'], $activity['which'], $activity['visibility'] ) ) )
				);
				$tooltip = $this->resolve_album_text( array_merge( $config, array( 'jzsa-activity-tooltip' => $activity['tooltip'] ) ), 'jzsa-activity-tooltip' );
				if ( '' !== $tooltip ) {
					$attrs[] = sprintf( 'data-%sactivity-tooltip="%s"', $prefix, esc_attr( $tooltip ) );
				}
			}
		}
		return $attrs;
	}

	/**
	 * Render the notice that gallery-video-inline="false" was ignored (admins only).
	 *
	 * @return string HTML
	 */
	private function render_video_inline_fallback_notice() {
		return sprintf(
			'<div class="jzsa-warning" style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 13px; font-weight: 600;">%s %s</p>' .
			'<p style="margin: 0; color: #6b4e12; font-size: 12px; line-height: 1.5;">%s</p>' .
			'</div>',
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Videos Still Play in the Gallery', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'gallery-video-inline="false" needs a viewer to play the videos in. The viewer is disabled here (or the gallery is locked), so the videos still play right in the gallery. Set viewer="lightbox" or viewer="fullscreen" to use it.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Render unplayable video warning (admins only)
	 *
	 * iCloud keeps some camera videos (AVI and similar) without any MP4 or MOV
	 * rendition. Only some browsers can play them; the others get their still,
	 * where iCloud web shows a warning icon. The notice tells the admin
	 * how to fix the album without having to ask for support.
	 *
	 * @param array $names Original filenames of the affected videos.
	 * @return string HTML
	 */
	private function render_unplayable_video_notice( $names ) {
		$total  = count( $names );
		$shown  = array_slice( $names, 0, 3 );
		$quoted = array();
		foreach ( $shown as $name ) {
			$quoted[] = '<code>' . esc_html( $name ) . '</code>';
		}
		$list = implode( ', ', $quoted );
		if ( $total > count( $shown ) ) {
			$list = sprintf(
				/* translators: 1: comma-separated filenames, 2: number of further videos. */
				esc_html__( '%1$s and %2$d more', 'janzeman-shared-albums-for-google-photos' ),
				$list,
				$total - count( $shown )
			);
		}

		$cache_url = JZSA_Admin_Pages::get_settings_page_url() . '#jzsa-plugin-cache';
		$text      = 'margin: 0 0 10px 0; color: #6b4e12; font-size: 13px; line-height: 1.5;';

		return sprintf(
			'<div class="jzsa-warning" style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 15px 16px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 10px 0; color: #6b4e12; font-size: 14px; font-weight: 600; line-height: 1.4;">%1$s %2$s</p>' .
			'<p style="' . $text . '">%3$s</p>' .
			'<p style="' . $text . '">%4$s</p>' .
			'<p style="' . $text . ' margin-bottom: 4px; font-weight: 600;">%5$s</p>' .
			'<ol style="' . $text . ' padding-left: 22px;">' .
			'<li>%6$s</li><li>%7$s</li><li><a href="%8$s" target="_blank" rel="noopener" style="color: #6b4e12;">%9$s</a></li>' .
			'</ol>' .
			'<p style="' . $text . ' margin-bottom: 0;">%10$s</p>' .
			'</div>',
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			sprintf(
				/* translators: %d: number of videos browsers cannot play. */
				esc_html( _n( '%d Video Does Not Play in Every Browser', '%d Videos Do Not Play in Every Browser', $total, 'janzeman-shared-albums-for-google-photos' ) ),
				$total
			),
			esc_html__( 'This album contains videos in an old format, such as AVI from older cameras. Some browsers can play it, Safari for example. Others, like Chrome and Edge, cannot. Like iCloud web, the gallery plays these videos where the browser can and shows them as photos elsewhere.', 'janzeman-shared-albums-for-google-photos' ),
			sprintf(
				/* translators: %s: list of video filenames. */
				esc_html__( 'Affected videos: %s.', 'janzeman-shared-albums-for-google-photos' ),
				$list
			),
			esc_html__( 'To make them play everywhere:', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Convert the videos to MP4 or MOV, for example with QuickTime Player (File > Export As) or the free HandBrake.', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Replace the old videos in the album with the converted ones.', 'janzeman-shared-albums-for-google-photos' ),
			esc_url( $cache_url ),
			esc_html__( 'Clear the album cache in Settings, Plugin Cache.', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Converting pays off twice. The videos play in every browser, and they become many times smaller, so they load much faster.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Render an initially hidden notice for Progressive Layout Degradation.
	 *
	 * @param string $gallery_id Gallery ID used to associate the notice with its album.
	 * @param array  $config     Gallery configuration.
	 * @return string HTML or an empty string when the notice is not applicable.
	 */
	private function render_progressive_layout_notice( $gallery_id, $config ) {
		$mode  = isset( $config['mode'] ) ? $config['mode'] : '';
		$style = isset( $config['controls-style'] ) ? $config['controls-style'] : 'classic';

		if ( ! in_array( $mode, array( 'slider', 'carousel', 'gallery' ), true )
			|| ! in_array( $style, array( 'classic', 'soft', 'circular', 'outline' ), true )
			|| ! is_user_logged_in()
			|| ! current_user_can( jzsa_get_admin_capability() ) ) {
			return '';
		}

		// inline-adapter.js lists what is hidden or reduced, and where, with these texts.
		$texts = array(
			/* translators: %s: list of hidden or smaller items, e.g. "Hidden: counter (photo 1)". */
			'affected'    => __( 'Affected: %s.', 'janzeman-shared-albums-for-google-photos' ),
			/* translators: %s: a hidden item, e.g. "counter". */
			'hidden'      => __( 'Hidden: %s', 'janzeman-shared-albums-for-google-photos' ),
			/* translators: %s: something that was made smaller, e.g. "text size". */
			'reduced'     => __( 'Reduced: %s', 'janzeman-shared-albums-for-google-photos' ),
			/* translators: %d: number of the photo in the album. */
			'photo'       => __( 'photo %d', 'janzeman-shared-albums-for-google-photos' ),
			/* translators: %d: number of the gallery tile. */
			'tile'        => __( 'tile %d', 'janzeman-shared-albums-for-google-photos' ),
			'viewer'      => __( 'viewer', 'janzeman-shared-albums-for-google-photos' ),
			'counter'     => __( 'counter', 'janzeman-shared-albums-for-google-photos' ),
			'text'        => __( 'text', 'janzeman-shared-albums-for-google-photos' ),
			'mosaic'      => __( 'mosaic thumbnails', 'janzeman-shared-albums-for-google-photos' ),
			'previous'    => __( 'previous arrow', 'janzeman-shared-albums-for-google-photos' ),
			'next'        => __( 'next arrow', 'janzeman-shared-albums-for-google-photos' ),
			'fullscreen'  => __( 'fullscreen button', 'janzeman-shared-albums-for-google-photos' ),
			'openViewer'  => __( 'viewer button', 'janzeman-shared-albums-for-google-photos' ),
			'open'        => __( 'open button', 'janzeman-shared-albums-for-google-photos' ),
			'download'    => __( 'download button', 'janzeman-shared-albums-for-google-photos' ),
			'playPause'   => __( 'play/pause button', 'janzeman-shared-albums-for-google-photos' ),
			'close'       => __( 'close button', 'janzeman-shared-albums-for-google-photos' ),
			'spacing'     => __( 'spacing', 'janzeman-shared-albums-for-google-photos' ),
			'fontSize'    => __( 'text size', 'janzeman-shared-albums-for-google-photos' ),
			'information' => __( 'information spacing', 'janzeman-shared-albums-for-google-photos' ),
			'oneLine'     => __( 'text shortened to one line', 'janzeman-shared-albums-for-google-photos' ),
			'imageOnly'   => __( 'everything except the photo is hidden', 'janzeman-shared-albums-for-google-photos' ),
		);

		return sprintf(
			'<div id="jzsa-layout-warning-%1$s" class="jzsa-warning jzsa-layout-degradation-warning" data-jzsa-texts="%4$s" role="status" aria-live="polite" hidden style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0; color: #6b4e12; font-size: 13px; line-height: 1.5;"><strong>%2$s</strong> %3$s</p>' .
			'</div>',
			esc_attr( $gallery_id ),
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'Some controls, photo information, or mosaic thumbnails are smaller or hidden because the available space is too small. Increase the gallery or tile size, or show fewer columns, to make more room.', 'janzeman-shared-albums-for-google-photos' ),
			esc_attr( wp_json_encode( $texts ) )
		);
	}

	/**
	 * Admin-only notice listing settings that did nothing: an invalid open,
	 * download or activity value, or a setting token written into a text that
	 * does not understand it. Points to the Playground like the notice about
	 * unknown parameters.
	 *
	 * @param string[] $entries Readable entries, such as 'info-top: {gap-8}'.
	 * @return string HTML
	 */
	private function render_ignored_settings_notice( $entries ) {
		$quoted = array();
		foreach ( $entries as $entry ) {
			$quoted[] = '<code>' . esc_html( $entry ) . '</code>';
		}

		$playground_url = JZSA_Admin_Pages::get_guide_page_url() . '#jzsa-playground-shortcode';

		return sprintf(
			'<div class="jzsa-warning" style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 13px; font-weight: 600;">%1$s %2$s</p>' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 12px;">%3$s</p>' .
			'<p style="margin: 0; color: #6b4e12; font-size: 12px;"><a href="%4$s" target="_blank" rel="noopener" style="color: #6b4e12;">%5$s</a> %6$s</p>' .
			'</div>',
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			sprintf(
				/* translators: %d: number of ignored settings. */
				esc_html( _n( '%d Setting Was Ignored', '%d Settings Were Ignored', count( $entries ), 'janzeman-shared-albums-for-google-photos' ) ),
				count( $entries )
			),
			sprintf(
				/* translators: %s: comma-separated list of ignored values and tokens. */
				wp_kses_post( __( 'The gallery works, but these values or tokens are not valid where they are written and did nothing: %s.', 'janzeman-shared-albums-for-google-photos' ) ),
				implode( ', ', $quoted )
			),
			esc_url( $playground_url ),
			esc_html__( 'Fix the shortcode in the Playground on the Guide page.', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'It explains every problem while you type.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Render unknown shortcode parameter warning (admins only)
	 *
	 * Unknown parameters are dropped without any error, so this notice is the
	 * only place a typo becomes visible on the page itself. It always points to
	 * the Playground, which validates every parameter while the shortcode is
	 * still being written and is the recommended place to fix one.
	 *
	 * @param array $names Unrecognized attribute names.
	 * @return string HTML
	 */
	private function render_unknown_attribute_notice( $names ) {
		$quoted = array();
		foreach ( $names as $name ) {
			$quoted[] = '<code>' . esc_html( $name ) . '</code>';
		}

		$playground_url = JZSA_Admin_Pages::get_guide_page_url() . '#jzsa-playground-shortcode';

		return sprintf(
			'<div class="jzsa-warning" style="border: 1px solid #e3c58a; border-left: 4px solid #b7791f; border-radius: 8px; padding: 13px 12px; margin: 8px; background: #fffaf0; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif;">' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 13px; font-weight: 600;">%1$s %2$s</p>' .
			'<p style="margin: 0 0 6px 0; color: #6b4e12; font-size: 12px;">%3$s %4$s</p>' .
			'<p style="margin: 0; color: #6b4e12; font-size: 12px;"><a href="%5$s" target="_blank" rel="noopener" style="color: #6b4e12;">%6$s</a> %7$s</p>' .
			'</div>',
			esc_html__( 'Warning (visible to administrators only):', 'janzeman-shared-albums-for-google-photos' ),
			sprintf(
				/* translators: %d: number of unrecognized parameters. */
				esc_html( _n( '%d Parameter Was Ignored', '%d Parameters Were Ignored', count( $names ), 'janzeman-shared-albums-for-google-photos' ) ),
				count( $names )
			),
			sprintf(
				/* translators: %s: comma-separated list of unrecognized parameter names. */
				wp_kses_post( __( 'The gallery works, but these parameters do not exist and did nothing: %s.', 'janzeman-shared-albums-for-google-photos' ) ),
				implode( ', ', $quoted )
			),
			esc_html__( 'Most likely a typo.', 'janzeman-shared-albums-for-google-photos' ),
			esc_url( $playground_url ),
			esc_html__( 'Fix the shortcode in the Playground on the Guide page.', 'janzeman-shared-albums-for-google-photos' ),
			esc_html__( 'It checks every parameter while you type. We recommend always building shortcodes there first.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Build gallery container HTML
	 *
	 * @param string $gallery_id Gallery ID
	 * @param array  $config     Configuration
	 * @return string HTML
	 */
	private function build_gallery_container( $gallery_id, $config ) {
		$styles = $this->build_container_styles( $config );
		$attrs  = $this->build_data_attributes( $config );
		$controls_style = isset( $config['controls-style'] ) && in_array( $config['controls-style'], array( 'classic', 'soft', 'circular', 'outline' ), true ) ? $config['controls-style'] : 'classic';
		$i18n   = jzsa_get_frontend_i18n_strings();

		$mosaic_enabled    = ! empty( $config['mosaic'] );
		$mosaic_pos        = ! empty( $config['mosaic-position'] ) ? $config['mosaic-position'] : 'right';
		$has_responsive_ar = $this->has_explicit_responsive_aspect_ratio( $config );

		$html = '';

		// Mosaic wrapper: wraps both the main gallery and the thumbnail strip.
		if ( $mosaic_enabled ) {
			$html .= sprintf(
				'<div class="jzsa-gallery-wrapper jzsa-mosaic-%s" data-jzsa-controls-style="%s"%s style="%s">',
				esc_attr( $mosaic_pos ),
				esc_attr( $controls_style ),
				$has_responsive_ar ? ' data-responsive-ar="true"' : '',
				esc_attr( $styles )
			);
		}

		$lightbox_on       = $this->lightbox_enabled( $config );
		$fullscreen_enabled = ! empty( $config['fullscreen-toggle'] ) && 'disabled' !== $config['fullscreen-toggle'];
		$show_fullscreen    = $fullscreen_enabled || $lightbox_on;
		$has_dual_expand    = $lightbox_on && $fullscreen_enabled;
		$is_carousel      = isset( $config['mode'] ) && 'carousel' === $config['mode'];
		$album_classes    = 'jzsa-album swiper jzsa-loader-pending';
		if ( $has_dual_expand ) {
			$album_classes .= ' jzsa-has-dual-expand';
		}

		$html .= sprintf(
			'<div id="%s" class="%s" data-jzsa-component="album" %s style="%s">',
			esc_attr( $gallery_id ),
			esc_attr( $album_classes ),
			$attrs,
			$mosaic_enabled ? '' : esc_attr( $styles )
		);

		$html .= '<div class="swiper-wrapper"></div>';
		$html .= '<div class="swiper-button-prev"></div>';
		$html .= '<div class="swiper-button-next"></div>';
		$html .= '<div class="swiper-pagination"></div>';
		$html .= sprintf(
			'<button class="swiper-button-play-pause" title="%s"></button>',
			esc_attr( $i18n['playPauseSpace'] )
		);
		$html .= '<div class="swiper-slideshow-progress"><div class="swiper-slideshow-progress-bar"></div></div>';

		$show_inline_link_button         = ! empty( $config['show-link-button'] );
		$show_inline_download_button     = ! empty( $config['show-download-button'] );
		$show_fullscreen_link_button     = ! empty( $config['fullscreen-show-link-button'] );
		$show_fullscreen_download_button = ! empty( $config['fullscreen-show-download-button'] );
		$show_lightbox_link_button       = ! empty( $config['lightbox-show-link-button'] );
		$show_lightbox_download_button   = ! empty( $config['lightbox-show-download-button'] );

		// External link button (if enabled in any mode)
		if ( ( $show_inline_link_button || $show_fullscreen_link_button || $show_lightbox_link_button ) && ! empty( $config['album-url'] ) ) {
			$html .= sprintf(
				'<a href="%s" target="_blank" rel="noopener noreferrer" class="swiper-button-external-link" title="%s"></a>',
				esc_url( $config['album-url'] ),
				esc_attr( JZSA_ICloud_Provider::is_icloud_url( $config['album-url'] ) ? $i18n['openInICloudPhotos'] : $i18n['openInGooglePhotos'] )
			);
		}

		// Download button (if enabled in any mode, or hidden behind {download-item} in an info box)
		if ( $show_inline_download_button || $show_fullscreen_download_button || $show_lightbox_download_button || $this->info_formats_use_download( $config ) ) {
			$html .= sprintf(
				'<button class="swiper-button-download" title="%s"></button>',
				esc_attr( $i18n['downloadCurrentMedia'] )
			);
		}

		// Dedicated lightbox and fullscreen buttons - each independently rendered.
		// Both appear when the author explicitly sets both (jzsa-has-dual-expand
		// class added above shifts the lightbox button left of the fullscreen one).
		// Carousel omits the global lightbox button: per-tile buttons (jzsa-carousel-tile-fs-enabled)
		// already handle lightbox triggering on each slide.
		if ( $lightbox_on && ! $is_carousel ) {
			$html .= '<div class="swiper-button-lightbox"></div>';
		}
		if ( $show_fullscreen ) {
			$html .= '<div class="swiper-button-fullscreen"></div>';
		}
		$html .= '</div>'; // Close .jzsa-album

		// Mosaic thumbnail strip (Swiper-powered, synced via thumbs module).
		if ( $mosaic_enabled ) {
			$html .= sprintf(
				'<div class="jzsa-mosaic swiper" id="%s-mosaic" data-jzsa-controls-style="%s">',
				esc_attr( $gallery_id ),
				esc_attr( $controls_style )
			);
			$html .= '<div class="swiper-wrapper"></div>';
			$html .= '</div>';
			$html .= '</div>'; // Close .jzsa-gallery-wrapper
		}

		return $html;
	}

	/**
	 * Build container inline styles
	 *
	 * @param array $config Configuration
	 * @return string CSS styles
	 */
	private function build_container_styles( $config ) {
		$styles = array();

		$has_width       = isset( $config['width'] ) && $config['width'] !== 'auto';
		$has_height      = isset( $config['height'] ) && $config['height'] !== 'auto';
		$has_responsive_ar = $this->has_explicit_responsive_aspect_ratio( $config );

		if ( $has_width ) {
			$styles[] = 'width: ' . intval( $config['width'] ) . 'px';
			$styles[] = 'max-width: 100%';
		}

		if ( $has_height ) {
			// Always emit the fixed height so old browsers (no aspect-ratio support) keep a defined box.
			$styles[] = 'height: ' . intval( $config['height'] ) . 'px';
			// When the user explicitly set both dimensions, also store the ratio as a CSS custom
			// property. The @supports rule in swiper-style.css then uses it to override height with
			// auto + aspect-ratio on modern browsers, giving proportional scaling on narrow screens.
			if ( $has_responsive_ar ) {
				$styles[] = '--jzsa-ar: ' . intval( $config['width'] ) . ' / ' . intval( $config['height'] );
			}
		}

		if ( ! empty( $config['background-color'] ) ) {
			$styles[] = '--gallery-bg-color: ' . esc_attr( $config['background-color'] );
		}
		if ( ! empty( $config['controls-color'] ) ) {
			$styles[] = '--jzsa-controls-color: ' . esc_attr( $config['controls-color'] );
		}
		if ( ! empty( $config['video-controls-color'] ) ) {
			$styles[] = '--jzsa-video-controls-color: ' . esc_attr( $config['video-controls-color'] );
		}
		if ( isset( $config['corner-radius'] ) ) {
			$styles[] = '--jzsa-corner-radius: ' . intval( $config['corner-radius'] ) . 'px';
		}
		if ( isset( $config['mosaic-corner-radius'] ) ) {
			$styles[] = '--jzsa-mosaic-corner-radius: ' . intval( $config['mosaic-corner-radius'] ) . 'px';
		}
		if ( isset( $config['fullscreen-mosaic-corner-radius'] ) ) {
			$styles[] = '--jzsa-fullscreen-mosaic-corner-radius: ' . intval( $config['fullscreen-mosaic-corner-radius'] ) . 'px';
		}
		if ( isset( $config['info-font-size'] ) ) {
			$styles[] = '--jzsa-info-font-size: ' . intval( $config['info-font-size'] ) . 'px';
		}
		if ( ! empty( $config['info-font-family'] ) ) {
			$styles[] = '--jzsa-info-font-family: ' . $config['info-font-family'];
		}
		if ( ! empty( $config['info-font-color'] ) ) {
			$styles[] = '--jzsa-info-font-color: ' . esc_attr( $config['info-font-color'] );
		}
		if ( ! empty( $config['info-background-color'] ) ) {
			$styles[] = '--jzsa-info-background-color: ' . esc_attr( $config['info-background-color'] );
		}

		return implode( '; ', $styles );
	}

	/**
	 * Build the data-lightbox-* attribute strings.
	 *
	 * The lightbox is an alternative to native fullscreen: when enabled (any
	 * value other than 'disabled') the album opens in a dimmed overlay on top of
	 * the page at a bounded size, and native fullscreen is suppressed for it.
	 * The overlay markup is built entirely in JavaScript, which reads these
	 * attributes from the source album container.
	 *
	 * @param array $config Configuration.
	 * @return string[] Array of `name="value"` attribute strings.
	 */
	private function build_lightbox_data_attributes( $config ) {
		$attrs = array();

		$mode = isset( $config['lightbox-toggle'] ) ? $config['lightbox-toggle'] : 'disabled';
		// interaction-lock is a hard override for all interactions (same as fullscreen).
		if ( ! empty( $config['interaction-lock'] ) ) {
			$mode = 'disabled';
		}
		// Always emit data-lightbox-toggle so JS can branch deterministically.
		$attrs[] = sprintf( 'data-lightbox-toggle="%s"', esc_attr( $mode ) );

		if ( 'disabled' === $mode ) {
			return $attrs;
		}

		if ( ! empty( $config['lightbox-image-fit'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-image-fit="%s"', esc_attr( $config['lightbox-image-fit'] ) );
		}
		if ( isset( $config['lightbox-max-width'] ) && null !== $config['lightbox-max-width'] ) {
			$attrs[] = sprintf( 'data-lightbox-max-width="%d"', intval( $config['lightbox-max-width'] ) );
		}
		if ( isset( $config['lightbox-max-height'] ) && null !== $config['lightbox-max-height'] ) {
			$attrs[] = sprintf( 'data-lightbox-max-height="%d"', intval( $config['lightbox-max-height'] ) );
		}
		if ( isset( $config['lightbox-fullscreen'] ) && 'button' === $config['lightbox-fullscreen'] ) {
			$attrs[] = 'data-lightbox-fullscreen="button"';
		}
		if ( ! empty( $config['lightbox-background-color'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-background-color="%s"', esc_attr( $config['lightbox-background-color'] ) );
		}
		if ( ! empty( $config['lightbox-backdrop-color'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-backdrop-color="%s"', esc_attr( $config['lightbox-backdrop-color'] ) );
		}
		if ( ! empty( $config['lightbox-corner-radius'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-corner-radius="%d"', intval( $config['lightbox-corner-radius'] ) );
		}
		foreach ( array( 'info-bottom', 'info-top', 'info-top-secondary' ) as $info_key ) {
			$config_key = 'lightbox-' . $info_key;
			if ( ! empty( $config[ $config_key ] ) ) {
				$attrs[] = sprintf( 'data-%s="%s"', $config_key, esc_attr( $config[ $config_key ] ) );
			}
		}
		if ( isset( $config['lightbox-info-font-size'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-info-font-size="%d"', intval( $config['lightbox-info-font-size'] ) );
		}
		if ( ! empty( $config['lightbox-info-font-family'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-info-font-family="%s"', esc_attr( $config['lightbox-info-font-family'] ) );
		}
		if ( ! empty( $config['lightbox-info-font-color'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-info-font-color="%s"', esc_attr( $config['lightbox-info-font-color'] ) );
		}
		if ( ! empty( $config['lightbox-info-background-color'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-info-background-color="%s"', esc_attr( $config['lightbox-info-background-color'] ) );
		}

		// Display settings that JS applies when the lightbox opens.
		// These are resolved by PHP from the three-tier viewer-* / lightbox-* / fullscreen-* hierarchy.
		if ( ! empty( $config['lightbox-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-controls-color="%s"', esc_attr( $config['lightbox-controls-color'] ) );
		}
		if ( ! empty( $config['lightbox-video-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-video-controls-color="%s"', esc_attr( $config['lightbox-video-controls-color'] ) );
		}
		if ( isset( $config['lightbox-video-controls-autohide'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-video-controls-autohide="%s"', $config['lightbox-video-controls-autohide'] ? 'true' : 'false' );
		}
		if ( isset( $config['lightbox-show-navigation'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-show-navigation="%s"', $config['lightbox-show-navigation'] ? 'true' : 'false' );
		}
		if ( isset( $config['lightbox-show-link-button'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-show-link-button="%s"', $config['lightbox-show-link-button'] ? 'true' : 'false' );
		}
		if ( isset( $config['lightbox-show-download-button'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-show-download-button="%s"', $config['lightbox-show-download-button'] ? 'true' : 'false' );
		}
		if ( isset( $config['lightbox-slideshow'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-slideshow="%s"', esc_attr( $config['lightbox-slideshow'] ) );
		}
		if ( isset( $config['lightbox-slideshow-delay'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-slideshow-delay="%s"', esc_attr( $config['lightbox-slideshow-delay'] ) );
		}
		if ( isset( $config['lightbox-slideshow-autoresume'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-slideshow-autoresume="%s"', esc_attr( $config['lightbox-slideshow-autoresume'] ) );
		}
		if ( isset( $config['lightbox-mosaic'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic="%s"', $config['lightbox-mosaic'] ? 'true' : 'false' );
		}
		if ( ! empty( $config['lightbox-mosaic-position'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-position="%s"', esc_attr( $config['lightbox-mosaic-position'] ) );
		}
		if ( ! empty( $config['lightbox-mosaic-layout'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-layout="%s"', esc_attr( $config['lightbox-mosaic-layout'] ) );
		}
		if ( isset( $config['lightbox-mosaic-count'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-count="%d"', intval( $config['lightbox-mosaic-count'] ) );
		}
		if ( isset( $config['lightbox-mosaic-gap'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-gap="%d"', intval( $config['lightbox-mosaic-gap'] ) );
		}
		if ( isset( $config['lightbox-mosaic-opacity'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-opacity="%s"', esc_attr( $config['lightbox-mosaic-opacity'] ) );
		}
		if ( ! empty( $config['lightbox-mosaic-background'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-background="%s"', esc_attr( $config['lightbox-mosaic-background'] ) );
		}
		if ( isset( $config['lightbox-mosaic-corner-radius'] ) ) {
			$attrs[] = sprintf( 'data-lightbox-mosaic-corner-radius="%d"', intval( $config['lightbox-mosaic-corner-radius'] ) );
		}

		return $attrs;
	}

	/**
	 * Whether the album expands into the JS lightbox overlay (vs native fullscreen / nothing).
	 *
	 * @param array $config Configuration.
	 * @return bool
	 */
	private function lightbox_enabled( $config ) {
		return ! empty( $config['lightbox-toggle'] ) && 'disabled' !== $config['lightbox-toggle'] && empty( $config['interaction-lock'] );
	}

	/**
	 * Build data attributes for gallery
	 *
	 * @param array $config Configuration
	 * @return string HTML attributes
	 */
	private function build_data_attributes( $config ) {
		$attrs = array();
		$style = isset( $config['controls-style'] ) && in_array( $config['controls-style'], array( 'classic', 'soft', 'circular', 'outline' ), true ) ? $config['controls-style'] : 'classic';
		$attrs[] = sprintf( 'data-jzsa-controls-style="%s"', esc_attr( $style ) );

		// Photo URLs as JSON
		if ( ! empty( $config['photos'] ) ) {
			$attrs[] = sprintf( 'data-all-photos=\'%s\'', esc_attr( wp_json_encode( $config['photos'] ) ) );
		}
		if ( isset( $config['progressive-total-count'] ) ) {
			$attrs[] = sprintf( 'data-total-count="%d"', intval( $config['progressive-total-count'] ) );
		} elseif ( ! empty( $config['photos'] ) ) {
			$attrs[] = sprintf( 'data-total-count="%d"', count( $config['photos'] ) );
		}

		// Slideshow mode (string: auto / manual / disabled)
		if ( isset( $config['slideshow'] ) ) {
			$attrs[] = sprintf( 'data-slideshow="%s"', esc_attr( $config['slideshow'] ) );
		}
		if ( isset( $config['fullscreen-slideshow'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-slideshow="%s"', esc_attr( $config['fullscreen-slideshow'] ) );
		}

		// Gallery settings
		$boolean_attrs = array(
			'interaction-lock'        => 'data-interaction-lock',
			'show-navigation'         => 'data-show-navigation',
			'fullscreen-show-navigation' => 'data-fullscreen-show-navigation',
			'show-link-button'        => 'data-show-link-button',
			'show-download-button'    => 'data-show-download-button',
			'fullscreen-show-link-button'     => 'data-fullscreen-show-link-button',
			'fullscreen-show-download-button' => 'data-fullscreen-show-download-button',
			'video-controls-autohide' => 'data-video-controls-autohide',
			'fullscreen-video-controls-autohide' => 'data-fullscreen-video-controls-autohide',
			'info-halo-effect'       => 'data-info-halo-effect',
			'info-top-halo-effect'   => 'data-info-top-halo-effect',
			'info-top-secondary-halo-effect' => 'data-info-top-secondary-halo-effect',
			'info-bottom-halo-effect' => 'data-info-bottom-halo-effect',
			'gallery-info-bottom-halo-effect' => 'data-gallery-info-bottom-halo-effect',
			'album-title-halo-effect' => 'data-album-title-halo-effect',
			'mosaic'                  => 'data-mosaic',
			'fullscreen-mosaic'       => 'data-fullscreen-mosaic',
		);

		foreach ( $boolean_attrs as $key => $attr_name ) {
			if ( isset( $config[ $key ] ) ) {
				$attrs[] = sprintf( '%s="%s"', $attr_name, $config[ $key ] ? 'true' : 'false' );
			}
		}

		// PHP-emits data-has-active-bottom-center so CSS can position the play button
		// correctly before JavaScript runs (JS will update it on fullscreen toggle).
		$attrs[] = sprintf( 'data-has-active-bottom-center="%s"', ! empty( $config['info-bottom'] ) ? 'true' : 'false' );

		// Info box format strings (only emit non-empty).
		$info_boxes = array(
			'info-bottom',  'fullscreen-info-bottom',
			'info-top',     'fullscreen-info-top',
			'info-top-secondary',     'fullscreen-info-top-secondary',
		);
		foreach ( $info_boxes as $box_key ) {
			if ( ! empty( $config[ $box_key ] ) ) {
				$attrs[] = sprintf( 'data-%s="%s"', $box_key, esc_attr( $config[ $box_key ] ) );
			}
		}

		// Mosaic attributes
		if ( ! empty( $config['mosaic-position'] ) ) {
			$attrs[] = sprintf( 'data-mosaic-position="%s"', esc_attr( $config['mosaic-position'] ) );
		}

		if ( isset( $config['mosaic-count'] ) ) {
			$attrs[] = sprintf( 'data-mosaic-count="%d"', intval( $config['mosaic-count'] ) );
		}

		if ( isset( $config['mosaic-gap'] ) ) {
			$attrs[] = sprintf( 'data-mosaic-gap="%d"', intval( $config['mosaic-gap'] ) );
		}

		if ( isset( $config['mosaic-opacity'] ) ) {
			$attrs[] = sprintf( 'data-mosaic-opacity="%s"', esc_attr( $config['mosaic-opacity'] ) );
		}

		if ( ! empty( $config['mosaic-background'] ) ) {
			$attrs[] = sprintf( 'data-mosaic-background="%s"', esc_attr( $config['mosaic-background'] ) );
		}

		if ( ! empty( $config['fullscreen-mosaic-position'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-position="%s"', esc_attr( $config['fullscreen-mosaic-position'] ) );
		}

		if ( ! empty( $config['fullscreen-mosaic-layout'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-layout="%s"', esc_attr( $config['fullscreen-mosaic-layout'] ) );
		}

		if ( isset( $config['fullscreen-mosaic-count'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-count="%d"', intval( $config['fullscreen-mosaic-count'] ) );
		}

		if ( isset( $config['fullscreen-mosaic-gap'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-gap="%d"', intval( $config['fullscreen-mosaic-gap'] ) );
		}

		if ( isset( $config['fullscreen-mosaic-opacity'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-opacity="%s"', esc_attr( $config['fullscreen-mosaic-opacity'] ) );
		}

		if ( ! empty( $config['fullscreen-mosaic-background'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-background="%s"', esc_attr( $config['fullscreen-mosaic-background'] ) );
		}

		if ( isset( $config['fullscreen-mosaic-corner-radius'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-corner-radius="%d"', intval( $config['fullscreen-mosaic-corner-radius'] ) );
		}

		// Numeric/string attributes
		if ( isset( $config['slideshow-delay'] ) ) {
			$attrs[] = sprintf( 'data-slideshow-delay="%s"', esc_attr( $config['slideshow-delay'] ) );
		}

		if ( isset( $config['download-size-warning'] ) ) {
			$warning_size = intval( $config['download-size-warning'] );
			$attrs[]      = sprintf( 'data-download-size-warning="%d"', $warning_size );
		}

		if ( ! empty( $config['image-fit'] ) ) {
			$attrs[] = sprintf( 'data-image-fit="%s"', esc_attr( $config['image-fit'] ) );
		}

		if ( ! empty( $config['fullscreen-image-fit'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-image-fit="%s"', esc_attr( $config['fullscreen-image-fit'] ) );
		}
		if ( isset( $config['fullscreen-display-max-width'] ) && null !== $config['fullscreen-display-max-width'] ) {
			$attrs[] = sprintf( 'data-fullscreen-display-max-width="%d"', intval( $config['fullscreen-display-max-width'] ) );
		}
		if ( isset( $config['fullscreen-display-max-height'] ) && null !== $config['fullscreen-display-max-height'] ) {
			$attrs[] = sprintf( 'data-fullscreen-display-max-height="%d"', intval( $config['fullscreen-display-max-height'] ) );
		}
		if ( isset( $config['fullscreen-corner-radius'] ) && null !== $config['fullscreen-corner-radius'] ) {
			$attrs[] = sprintf( 'data-fullscreen-corner-radius="%d"', intval( $config['fullscreen-corner-radius'] ) );
		}

		if ( isset( $config['start-at'] ) && '' !== $config['start-at'] ) {
			$attrs[] = sprintf( 'data-start-at="%s"', esc_attr( $config['start-at'] ) );
		}

		if ( isset( $config['order'] ) && in_array( $config['order'], array( 'shuffle', 'oldest', 'newest' ), true ) ) {
			$attrs[] = sprintf( 'data-order="%s"', esc_attr( $config['order'] ) );
		}

		if ( isset( $config['video-quality'] ) && in_array( $config['video-quality'], array( '720p', '1080p', 'original' ), true ) ) {
			$attrs[] = sprintf( 'data-video-quality="%s"', esc_attr( $config['video-quality'] ) );
		}

		if ( isset( $config['fullscreen-slideshow-delay'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-slideshow-delay="%s"', esc_attr( $config['fullscreen-slideshow-delay'] ) );
		}

		if ( isset( $config['slideshow-autoresume'] ) ) {
			$attrs[] = sprintf( 'data-slideshow-autoresume="%s"', esc_attr( $config['slideshow-autoresume'] ) );
		}
		if ( isset( $config['fullscreen-slideshow-autoresume'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-slideshow-autoresume="%s"', esc_attr( $config['fullscreen-slideshow-autoresume'] ) );
		}

		if ( ! empty( $config['mode'] ) ) {
			$attrs[] = sprintf( 'data-mode="%s"', esc_attr( $config['mode'] ) );
		}

		if ( ! empty( $config['background-color'] ) ) {
			$attrs[] = sprintf( 'data-background-color="%s"', esc_attr( $config['background-color'] ) );
		}
		if ( ! empty( $config['fullscreen-background-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-background-color="%s"', esc_attr( $config['fullscreen-background-color'] ) );
		}
		if ( ! empty( $config['controls-color'] ) ) {
			$attrs[] = sprintf( 'data-controls-color="%s"', esc_attr( $config['controls-color'] ) );
		}
		if ( ! empty( $config['fullscreen-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-controls-color="%s"', esc_attr( $config['fullscreen-controls-color'] ) );
		}
		if ( ! empty( $config['video-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-video-controls-color="%s"', esc_attr( $config['video-controls-color'] ) );
		}
		if ( ! empty( $config['fullscreen-video-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-video-controls-color="%s"', esc_attr( $config['fullscreen-video-controls-color'] ) );
		}

		if ( ! empty( $config['album-title'] ) ) {
			$attrs[] = sprintf( 'data-album-title="%s"', esc_attr( $config['album-title'] ) );
		}

		if ( ! empty( $config['fullscreen-toggle'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-toggle="%s"', esc_attr( $config['fullscreen-toggle'] ) );
		}


		if ( ! empty( $config['album-url'] ) ) {
			$attrs[] = sprintf( 'data-album-url="%s"', esc_url( $config['album-url'] ) );
		}
		if ( ! empty( $config['album-access-token'] ) ) {
			$attrs[] = sprintf( 'data-album-access-token="%s"', esc_attr( $config['album-access-token'] ) );
		}
		if ( ! empty( $config['progressive-loading'] ) ) {
			$attrs[] = 'data-progressive-loading="true"';
			$attrs[] = sprintf( 'data-progressive-initial-chunk-size="%d"', intval( $config['progressive-initial-chunk-size'] ) );
			$attrs[] = sprintf( 'data-progressive-chunk-size="%d"', intval( $config['progressive-chunk-size'] ) );
			$attrs[] = sprintf( 'data-progressive-limit="%d"', intval( $config['limit'] ) );
			$attrs[] = sprintf( 'data-progressive-show-videos="%s"', ! empty( $config['show-videos'] ) ? 'true' : 'false' );
			$attrs[] = sprintf( 'data-progressive-source-width="%d"', intval( $config['source-width'] ) );
			$attrs[] = sprintf( 'data-progressive-source-height="%d"', intval( $config['source-height'] ) );
			// Chunks fetched later must size their full variant exactly like the first render
			// did, so this carries the resolved full-variant size rather than the raw
			// fullscreen parameter. The attribute keeps its historical name because the chunk
			// endpoint and swiper-init.js still address it by that name.
			$attrs[] = sprintf( 'data-progressive-fullscreen-source-width="%d"', intval( $config['full-source-width'] ) );
			$attrs[] = sprintf( 'data-progressive-fullscreen-source-height="%d"', intval( $config['full-source-height'] ) );
		}
		if ( isset( $config['info-font-size'] ) ) {
			$attrs[] = sprintf( 'data-info-font-size="%d"', intval( $config['info-font-size'] ) );
		}
		if ( ! empty( $config['info-wrap'] ) ) {
			$attrs[] = 'data-info-wrap="true"';
		}
		if ( ! empty( $config['info-text-align'] ) && 'center' !== $config['info-text-align'] ) {
			$attrs[] = sprintf( 'data-info-text-align="%s"', esc_attr( $config['info-text-align'] ) );
		}
		foreach ( array( 'info-top-text-align', 'info-top-secondary-text-align', 'info-bottom-text-align' ) as $align_key ) {
			if ( ! empty( $config[ $align_key ] ) ) {
				$attrs[] = sprintf( 'data-%s="%s"', $align_key, esc_attr( $config[ $align_key ] ) );
			}
		}
		if ( ! empty( $config['box-style-attributes'] ) && is_array( $config['box-style-attributes'] ) ) {
			foreach ( $config['box-style-attributes'] as $attr_name => $attr_value ) {
				$attrs[] = sprintf( '%s="%s"', esc_attr( $attr_name ), esc_attr( $attr_value ) );
			}
		}
		if ( isset( $config['fullscreen-info-font-size'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-info-font-size="%d"', intval( $config['fullscreen-info-font-size'] ) );
		}
		if ( ! empty( $config['info-font-family'] ) ) {
			$attrs[] = sprintf( 'data-info-font-family="%s"', esc_attr( $config['info-font-family'] ) );
		}
		if ( ! empty( $config['fullscreen-info-font-family'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-info-font-family="%s"', esc_attr( $config['fullscreen-info-font-family'] ) );
		}
		if ( ! empty( $config['info-font-color'] ) ) {
			$attrs[] = sprintf( 'data-info-font-color="%s"', esc_attr( $config['info-font-color'] ) );
		}
		if ( ! empty( $config['fullscreen-info-font-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-info-font-color="%s"', esc_attr( $config['fullscreen-info-font-color'] ) );
		}
		if ( ! empty( $config['info-background-color'] ) ) {
			$attrs[] = sprintf( 'data-info-background-color="%s"', esc_attr( $config['info-background-color'] ) );
		}
		if ( ! empty( $config['fullscreen-info-background-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-info-background-color="%s"', esc_attr( $config['fullscreen-info-background-color'] ) );
		}

		// Flag for CSS @supports aspect-ratio rule: both dimensions were explicitly set in the shortcode.
		if ( $this->has_explicit_responsive_aspect_ratio( $config ) ) {
			$attrs[] = 'data-responsive-ar="true"';
		}

		// Lightbox (alternative to native fullscreen).
		$attrs = array_merge( $attrs, $this->build_lightbox_data_attributes( $config ) );
		$attrs = array_merge( $attrs, $this->build_viewer_video_autoplay_attribute( $config ) );
		$attrs = array_merge( $attrs, $this->build_open_download_attributes( $config ) );

		return implode( ' ', $attrs );
	}

	/**
	 * Check whether width and height were both explicitly set in the shortcode.
	 *
	 * This enables responsive aspect-ratio scaling on narrow screens without
	 * changing gallery mode or non-explicit default sizing semantics.
	 *
	 * @param array $config Gallery configuration.
	 * @return bool
	 */
	private function has_explicit_responsive_aspect_ratio( $config ) {
		return ! empty( $config['width-explicit'] )
			&& ! empty( $config['height-explicit'] )
			&& isset( $config['width'] ) && $config['width'] !== 'auto'
			&& isset( $config['height'] ) && $config['height'] !== 'auto';
	}

	/**
	 * Build gallery-mode container HTML (no Swiper - plain thumbnail gallery).
	 * Thumbnails and layout are rendered by JS after page load.
	 *
	 * @param string $gallery_id Gallery ID.
	 * @param array  $config     Configuration.
	 * @return string HTML.
	 */
	private function build_thumbnail_gallery_container( $gallery_id, $config ) {
		$attrs = array();
		$style = isset( $config['controls-style'] ) && in_array( $config['controls-style'], array( 'classic', 'soft', 'circular', 'outline' ), true ) ? $config['controls-style'] : 'classic';
		$attrs[] = sprintf( 'data-jzsa-controls-style="%s"', esc_attr( $style ) );

		if ( ! empty( $config['photos'] ) ) {
			$attrs[] = sprintf( 'data-all-photos=\'%s\'', esc_attr( wp_json_encode( $config['photos'] ) ) );
			$attrs[] = sprintf( 'data-total-count="%d"', count( $config['photos'] ) );
		}

		$gallery_layout       = isset( $config['gallery-layout'] ) ? $config['gallery-layout'] : 'grid';
		$gallery_sizing       = isset( $config['gallery-sizing'] ) ? $config['gallery-sizing'] : 'ratio';
		$gallery_columns      = isset( $config['gallery-columns'] ) ? intval( $config['gallery-columns'] ) : 3;
		$gallery_columns_t    = isset( $config['gallery-columns-tablet'] ) ? intval( $config['gallery-columns-tablet'] ) : 2;
		$gallery_columns_m    = isset( $config['gallery-columns-mobile'] ) ? intval( $config['gallery-columns-mobile'] ) : 1;
		$gallery_row_height   = isset( $config['gallery-row-height'] ) ? intval( $config['gallery-row-height'] ) : 200;
		$gallery_rows         = isset( $config['gallery-rows'] ) ? intval( $config['gallery-rows'] ) : 0;
		$gallery_scrollable   = ! empty( $config['gallery-scrollable'] );
		$buttons_on_mobile    = isset( $config['gallery-buttons-on-mobile'] ) ? $config['gallery-buttons-on-mobile'] : 'on-interaction';

		$attrs[] = 'data-mode="gallery"';

		// Canonical gallery-* attributes.
		$attrs[] = sprintf( 'data-gallery-layout="%s"', esc_attr( $gallery_layout ) );
		$attrs[] = sprintf( 'data-gallery-sizing="%s"', esc_attr( $gallery_sizing ) );
		if ( ! $this->effective_gallery_video_inline( $config ) ) {
			// Only when switched off, so existing galleries keep their exact markup.
			$attrs[] = 'data-gallery-video-inline="false"';
		}
		$attrs = array_merge( $attrs, $this->build_viewer_video_autoplay_attribute( $config ) );
		$attrs = array_merge( $attrs, $this->build_open_download_attributes( $config ) );
		$attrs[] = sprintf( 'data-gallery-columns="%d"', $gallery_columns );
		$attrs[] = sprintf( 'data-gallery-columns-tablet="%d"', $gallery_columns_t );
		$attrs[] = sprintf( 'data-gallery-columns-mobile="%d"', $gallery_columns_m );
		$attrs[] = sprintf( 'data-gallery-row-height="%d"', $gallery_row_height );
		$attrs[] = sprintf( 'data-gallery-rows="%d"', $gallery_rows );
		$attrs[] = sprintf( 'data-gallery-scrollable="%s"', $gallery_scrollable ? 'true' : 'false' );
		$attrs[] = sprintf( 'data-gallery-buttons-on-mobile="%s"', esc_attr( $buttons_on_mobile ) );
		if ( isset( $config['gallery-gap'] ) ) {
			$attrs[] = sprintf( 'data-gallery-gap="%d"', intval( $config['gallery-gap'] ) );
		}

		if ( ! empty( $config['width-explicit'] ) && isset( $config['width'] ) && $config['width'] !== 'auto' ) {
			$attrs[] = sprintf( 'data-gallery-explicit-width="%d"', intval( $config['width'] ) );
		}
		if ( ! empty( $config['height-explicit'] ) && isset( $config['height'] ) && $config['height'] !== 'auto' ) {
			$attrs[] = sprintf( 'data-gallery-explicit-height="%d"', intval( $config['height'] ) );
		}

		if ( isset( $config['slideshow'] ) ) {
			$attrs[] = sprintf( 'data-slideshow="%s"', esc_attr( $config['slideshow'] ) );
		}

		if ( isset( $config['slideshow-delay'] ) ) {
			$attrs[] = sprintf( 'data-slideshow-delay="%s"', esc_attr( $config['slideshow-delay'] ) );
		}

		if ( isset( $config['download-size-warning'] ) ) {
			$warning_size = intval( $config['download-size-warning'] );
			$attrs[]      = sprintf( 'data-download-size-warning="%d"', $warning_size );
		}

		if ( isset( $config['start-at'] ) && '' !== $config['start-at'] ) {
			$attrs[] = sprintf( 'data-start-at="%s"', esc_attr( $config['start-at'] ) );
		}

		if ( isset( $config['order'] ) && in_array( $config['order'], array( 'shuffle', 'oldest', 'newest' ), true ) ) {
			$attrs[] = sprintf( 'data-order="%s"', esc_attr( $config['order'] ) );
		}

		if ( isset( $config['video-quality'] ) && in_array( $config['video-quality'], array( '720p', '1080p', 'original' ), true ) ) {
			$attrs[] = sprintf( 'data-video-quality="%s"', esc_attr( $config['video-quality'] ) );
		}

		if ( ! empty( $config['album-url'] ) ) {
			$attrs[] = sprintf( 'data-album-url="%s"', esc_url( $config['album-url'] ) );
		}
		if ( ! empty( $config['album-access-token'] ) ) {
			$attrs[] = sprintf( 'data-album-access-token="%s"', esc_attr( $config['album-access-token'] ) );
		}

		if ( ! empty( $config['album-title'] ) ) {
			$attrs[] = sprintf( 'data-album-title="%s"', esc_attr( $config['album-title'] ) );
		}

		// Fullscreen slideshow mode (string: auto / manual / disabled)
		if ( isset( $config['fullscreen-slideshow'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-slideshow="%s"', esc_attr( $config['fullscreen-slideshow'] ) );
		}

		// Fullscreen slideshow settings (gallery click opens fullscreen slideshow)
		$slideshow_booleans = array(
			'interaction-lock'        => 'data-interaction-lock',
			'show-navigation'         => 'data-show-navigation',
			'fullscreen-show-navigation' => 'data-fullscreen-show-navigation',
			'show-link-button'        => 'data-show-link-button',
			'show-download-button'    => 'data-show-download-button',
			'fullscreen-show-link-button'     => 'data-fullscreen-show-link-button',
			'fullscreen-show-download-button' => 'data-fullscreen-show-download-button',
			'video-controls-autohide' => 'data-video-controls-autohide',
			'fullscreen-video-controls-autohide' => 'data-fullscreen-video-controls-autohide',
			'info-halo-effect'       => 'data-info-halo-effect',
			'info-top-halo-effect'   => 'data-info-top-halo-effect',
			'info-top-secondary-halo-effect' => 'data-info-top-secondary-halo-effect',
			'info-bottom-halo-effect' => 'data-info-bottom-halo-effect',
			'gallery-info-bottom-halo-effect' => 'data-gallery-info-bottom-halo-effect',
			'album-title-halo-effect' => 'data-album-title-halo-effect',
			'fullscreen-mosaic'       => 'data-fullscreen-mosaic',
		);
		foreach ( $slideshow_booleans as $key => $attr_name ) {
			if ( isset( $config[ $key ] ) ) {
				$attrs[] = sprintf( '%s="%s"', $attr_name, $config[ $key ] ? 'true' : 'false' );
			}
		}

		// PHP-emits data-has-active-bottom-center so CSS can position the play button
		// correctly before JavaScript runs (JS will update it on fullscreen toggle).
		$attrs[] = sprintf( 'data-has-active-bottom-center="%s"', ! empty( $config['info-bottom'] ) ? 'true' : 'false' );

			// Info box format strings (only emit non-empty).
			$gallery_info_boxes = array(
				'info-bottom',  'fullscreen-info-bottom',
				'info-top',     'fullscreen-info-top',
				'info-top-secondary',     'fullscreen-info-top-secondary',
			);
			foreach ( $gallery_info_boxes as $box_key ) {
				if ( ! empty( $config[ $box_key ] ) ) {
					$attrs[] = sprintf( 'data-%s="%s"', $box_key, esc_attr( $config[ $box_key ] ) );
			}
			}
			if ( array_key_exists( 'gallery-info-bottom', $config ) ) {
					$attrs[] = sprintf( 'data-gallery-info-bottom="%s"', esc_attr( $config['gallery-info-bottom'] ) );
				}
			if ( ! empty( $config['gallery-caption'] ) ) {
				$attrs[] = sprintf( 'data-gallery-caption="%s"', esc_attr( $config['gallery-caption'] ) );
				if ( isset( $config['gallery-caption-gap'] ) ) {
					$attrs[] = sprintf( 'data-gallery-caption-gap="%d"', intval( $config['gallery-caption-gap'] ) );
				}
			}

		if ( isset( $config['fullscreen-slideshow-delay'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-slideshow-delay="%s"', esc_attr( $config['fullscreen-slideshow-delay'] ) );
		}

		if ( isset( $config['slideshow-autoresume'] ) ) {
			$attrs[] = sprintf( 'data-slideshow-autoresume="%s"', esc_attr( $config['slideshow-autoresume'] ) );
		}
		if ( isset( $config['fullscreen-slideshow-autoresume'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-slideshow-autoresume="%s"', esc_attr( $config['fullscreen-slideshow-autoresume'] ) );
		}

		if ( ! empty( $config['fullscreen-toggle'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-toggle="%s"', esc_attr( $config['fullscreen-toggle'] ) );
		}


		if ( ! empty( $config['image-fit'] ) ) {
			$attrs[] = sprintf( 'data-image-fit="%s"', esc_attr( $config['image-fit'] ) );
		}

		if ( ! empty( $config['fullscreen-image-fit'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-image-fit="%s"', esc_attr( $config['fullscreen-image-fit'] ) );
		}
		if ( ! empty( $config['mosaic-background'] ) ) {
			$attrs[] = sprintf( 'data-mosaic-background="%s"', esc_attr( $config['mosaic-background'] ) );
		}

		if ( ! empty( $config['fullscreen-mosaic-position'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-position="%s"', esc_attr( $config['fullscreen-mosaic-position'] ) );
		}
		if ( ! empty( $config['fullscreen-mosaic-layout'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-layout="%s"', esc_attr( $config['fullscreen-mosaic-layout'] ) );
		}
		if ( isset( $config['fullscreen-mosaic-count'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-count="%d"', intval( $config['fullscreen-mosaic-count'] ) );
		}
		if ( isset( $config['fullscreen-mosaic-gap'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-gap="%d"', intval( $config['fullscreen-mosaic-gap'] ) );
		}
		if ( isset( $config['fullscreen-mosaic-opacity'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-opacity="%s"', esc_attr( $config['fullscreen-mosaic-opacity'] ) );
		}
		if ( ! empty( $config['fullscreen-mosaic-background'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-background="%s"', esc_attr( $config['fullscreen-mosaic-background'] ) );
		}

		if ( isset( $config['fullscreen-mosaic-corner-radius'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-mosaic-corner-radius="%d"', intval( $config['fullscreen-mosaic-corner-radius'] ) );
		}
		if ( isset( $config['fullscreen-display-max-width'] ) && null !== $config['fullscreen-display-max-width'] ) {
			$attrs[] = sprintf( 'data-fullscreen-display-max-width="%d"', intval( $config['fullscreen-display-max-width'] ) );
		}
		if ( isset( $config['fullscreen-display-max-height'] ) && null !== $config['fullscreen-display-max-height'] ) {
			$attrs[] = sprintf( 'data-fullscreen-display-max-height="%d"', intval( $config['fullscreen-display-max-height'] ) );
		}
		if ( isset( $config['fullscreen-corner-radius'] ) && null !== $config['fullscreen-corner-radius'] ) {
			$attrs[] = sprintf( 'data-fullscreen-corner-radius="%d"', intval( $config['fullscreen-corner-radius'] ) );
		}

		if ( ! empty( $config['background-color'] ) ) {
			$attrs[] = sprintf( 'data-background-color="%s"', esc_attr( $config['background-color'] ) );
		}
		if ( ! empty( $config['fullscreen-background-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-background-color="%s"', esc_attr( $config['fullscreen-background-color'] ) );
		}
		if ( ! empty( $config['controls-color'] ) ) {
			$attrs[] = sprintf( 'data-controls-color="%s"', esc_attr( $config['controls-color'] ) );
		}
		if ( ! empty( $config['fullscreen-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-controls-color="%s"', esc_attr( $config['fullscreen-controls-color'] ) );
		}
		if ( ! empty( $config['video-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-video-controls-color="%s"', esc_attr( $config['video-controls-color'] ) );
		}
		if ( ! empty( $config['fullscreen-video-controls-color'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-video-controls-color="%s"', esc_attr( $config['fullscreen-video-controls-color'] ) );
		}
		if ( isset( $config['info-font-size'] ) ) {
			$attrs[] = sprintf( 'data-info-font-size="%d"', intval( $config['info-font-size'] ) );
		}
		if ( ! empty( $config['info-wrap'] ) ) {
			$attrs[] = 'data-info-wrap="true"';
		}
		if ( ! empty( $config['info-text-align'] ) && 'center' !== $config['info-text-align'] ) {
			$attrs[] = sprintf( 'data-info-text-align="%s"', esc_attr( $config['info-text-align'] ) );
		}
		foreach ( array( 'info-top-text-align', 'info-top-secondary-text-align', 'info-bottom-text-align' ) as $align_key ) {
			if ( ! empty( $config[ $align_key ] ) ) {
				$attrs[] = sprintf( 'data-%s="%s"', $align_key, esc_attr( $config[ $align_key ] ) );
			}
		}
		if ( ! empty( $config['box-style-attributes'] ) && is_array( $config['box-style-attributes'] ) ) {
			foreach ( $config['box-style-attributes'] as $attr_name => $attr_value ) {
				$attrs[] = sprintf( '%s="%s"', esc_attr( $attr_name ), esc_attr( $attr_value ) );
			}
		}
		if ( isset( $config['fullscreen-info-font-size'] ) ) {
			$attrs[] = sprintf( 'data-fullscreen-info-font-size="%d"', intval( $config['fullscreen-info-font-size'] ) );
		}
			if ( ! empty( $config['info-font-family'] ) ) {
				$attrs[] = sprintf( 'data-info-font-family="%s"', esc_attr( $config['info-font-family'] ) );
			}
			if ( ! empty( $config['fullscreen-info-font-family'] ) ) {
				$attrs[] = sprintf( 'data-fullscreen-info-font-family="%s"', esc_attr( $config['fullscreen-info-font-family'] ) );
			}
			if ( ! empty( $config['info-font-color'] ) ) {
				$attrs[] = sprintf( 'data-info-font-color="%s"', esc_attr( $config['info-font-color'] ) );
			}
			if ( ! empty( $config['fullscreen-info-font-color'] ) ) {
				$attrs[] = sprintf( 'data-fullscreen-info-font-color="%s"', esc_attr( $config['fullscreen-info-font-color'] ) );
			}
			if ( ! empty( $config['info-background-color'] ) ) {
				$attrs[] = sprintf( 'data-info-background-color="%s"', esc_attr( $config['info-background-color'] ) );
			}
			if ( ! empty( $config['fullscreen-info-background-color'] ) ) {
				$attrs[] = sprintf( 'data-fullscreen-info-background-color="%s"', esc_attr( $config['fullscreen-info-background-color'] ) );
			}

			// Lightbox (alternative to native fullscreen).
			$attrs = array_merge( $attrs, $this->build_lightbox_data_attributes( $config ) );

			// Gallery mode should keep responsive sizing unless width/height
		// were explicitly provided in shortcode.
		$styles = array();
		if ( ! empty( $config['background-color'] ) ) {
			$styles[] = '--gallery-bg-color: ' . esc_attr( $config['background-color'] );
		}
		if ( ! empty( $config['controls-color'] ) ) {
			$styles[] = '--jzsa-controls-color: ' . esc_attr( $config['controls-color'] );
		}
		if ( ! empty( $config['video-controls-color'] ) ) {
			$styles[] = '--jzsa-video-controls-color: ' . esc_attr( $config['video-controls-color'] );
		}
		if ( isset( $config['corner-radius'] ) ) {
			$styles[] = '--jzsa-corner-radius: ' . intval( $config['corner-radius'] ) . 'px';
		}
		if ( isset( $config['mosaic-corner-radius'] ) ) {
			$styles[] = '--jzsa-mosaic-corner-radius: ' . intval( $config['mosaic-corner-radius'] ) . 'px';
		}
		if ( isset( $config['fullscreen-mosaic-corner-radius'] ) ) {
			$styles[] = '--jzsa-fullscreen-mosaic-corner-radius: ' . intval( $config['fullscreen-mosaic-corner-radius'] ) . 'px';
		}
		if ( isset( $config['info-font-size'] ) ) {
			$styles[] = '--jzsa-info-font-size: ' . intval( $config['info-font-size'] ) . 'px';
		}
		if ( ! empty( $config['info-font-family'] ) ) {
			$styles[] = '--jzsa-info-font-family: ' . $config['info-font-family'];
		}
		if ( ! empty( $config['info-font-color'] ) ) {
			$styles[] = '--jzsa-info-font-color: ' . esc_attr( $config['info-font-color'] );
		}
		if ( ! empty( $config['info-background-color'] ) ) {
			$styles[] = '--jzsa-info-background-color: ' . esc_attr( $config['info-background-color'] );
		}
		if ( ! empty( $config['width-explicit'] ) && isset( $config['width'] ) && $config['width'] !== 'auto' ) {
			$styles[] = 'width: ' . intval( $config['width'] ) . 'px';
			$styles[] = 'max-width: 100%';
		}
		if ( ! empty( $config['height-explicit'] ) && isset( $config['height'] ) && $config['height'] !== 'auto' ) {
			$styles[] = 'height: ' . intval( $config['height'] ) . 'px';
		}
		$style_attr = ! empty( $styles ) ? sprintf( ' style="%s"', esc_attr( implode( '; ', $styles ) ) ) : '';

		return sprintf(
			'<div id="%s" class="jzsa-album jzsa-gallery-album jzsa-loader-pending jzsa-gallery-loading" data-jzsa-component="album" %s%s></div>',
			esc_attr( $gallery_id ),
			implode( ' ', $attrs ),
			$style_attr
		);
	}

	/**
	 * Generate unique gallery ID
	 *
	 * @return string Gallery ID
	 */
	private function generate_gallery_id() {
		if ( function_exists( 'wp_unique_id' ) ) {
			return wp_unique_id( 'jzsa-gallery-' );
		}

		return 'jzsa-gallery-' . uniqid();
	}
}
