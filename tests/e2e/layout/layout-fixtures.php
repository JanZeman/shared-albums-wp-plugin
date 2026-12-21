<?php
/**
 * Pages for the layout tests (tests/e2e/layout).
 *
 * Included by tests/e2e/setup-fixtures.php after WordPress is loaded. Adds to
 * $pages:
 * - one page per layout situation, with every size of that situation for the
 *   Small Set (Classic) and the Large Set (Outline, Circular) of controls;
 * - the Guide samples, read from the Guide itself, on frontend pages.
 *
 * Each case is wrapped in <div class="jzsa-layout-case" data-case="...">, so
 * a test failure names the exact situation, style and size.
 *
 * @var string $album_link Google sample album, defined by setup-fixtures.php.
 * @var array  $pages      Pages to upsert, defined by setup-fixtures.php.
 */

declare( strict_types=1 );

/**
 * Build one shortcode from attributes.
 *
 * @param array<string, string|int> $attributes Shortcode attributes.
 */
function jzsa_layout_shortcode( array $attributes ): string {
	$parts = array();
	foreach ( $attributes as $name => $value ) {
		$parts[] = $name . '="' . str_replace( '"', '&quot;', (string) $value ) . '"';
	}
	return '[jzsa-album ' . implode( ' ', $parts ) . ']';
}

/**
 * Wrap a case so the tests can find and name it.
 */
function jzsa_layout_case( string $id, string $shortcode ): string {
	return '<div class="jzsa-layout-case" data-case="' . esc_attr( $id ) . '" style="display:inline-block;vertical-align:top;margin:8px">' .
		$shortcode . '</div>';
}

$jzsa_layout_long  = 'Ski slope at sunset with a really long description that does not fit on one line';
$jzsa_layout_short = 'Ski slope at sunset';

/*
 * Situations. Each one is a base set of attributes and a list of sizes
 * (width x height). Every size is rendered for each listed style.
 */
$jzsa_layout_situations = array(
	// Three boxes and two buttons compete for a medium slider.
	'collide'    => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 300, 220 ), array( 240, 180 ) ),
		'base'   => array(
			'info-top'           => 'Ski slope at sunset - a long description of this photo',
			'info-top-secondary' => '{date}',
			'info-bottom'        => '{date}',
			'download'           => 'this',
			'open'               => 'this',
		),
	),
	// Centered text that does not fit beside the buttons.
	'center'     => array(
		'styles' => array( 'classic', 'outline', 'circular' ),
		'sizes'  => array( array( 420, 280 ), array( 320, 300 ), array( 300, 110 ), array( 300, 85 ) ),
		'base'   => array(
			'info-top'    => $jzsa_layout_long,
			'info-bottom' => '{item} / {items}',
			'download'    => 'this',
			'open'        => 'this',
			'viewer'      => 'both',
		),
	),
	// Wrapped text is shown whole.
	'wrap'       => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 420, 280 ), array( 380, 280 ), array( 260, 200 ) ),
		'base'   => array(
			'info-top'  => $jzsa_layout_long,
			'info-wrap' => 'true',
			'download'  => 'this',
			'open'      => 'this',
		),
	),
	// Corner text, left and right.
	'left'       => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 400, 300 ), array( 220, 160 ) ),
		'base'   => array(
			'info-top'        => 'Ski slope at sunset and some longer text to fill',
			'info-text-align' => 'left',
			'info-bottom'     => '{date}',
			'viewer'          => 'both',
		),
	),
	'right'      => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 400, 300 ), array( 220, 160 ) ),
		'base'   => array(
			'info-top'        => $jzsa_layout_short,
			'info-text-align' => 'right',
			'info-bottom'     => '{date}',
			'download'        => 'this',
			'viewer'          => 'both',
		),
	),
	// From a normal slider down to a tile too small for anything.
	'profiles'   => array(
		'styles' => array( 'classic', 'outline', 'circular' ),
		'sizes'  => array( array( 320, 230 ), array( 180, 150 ), array( 110, 100 ), array( 70, 70 ), array( 48, 48 ), array( 36, 36 ) ),
		'base'   => array(
			'info-top'    => $jzsa_layout_short,
			'info-bottom' => '{item} / {items}',
			'download'    => 'this',
			'open'        => 'this',
			'viewer'      => 'both',
		),
	),
	// The height shrinks until the boxes have to go.
	'degrade'    => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 300, 300 ), array( 300, 200 ), array( 300, 150 ), array( 300, 110 ), array( 300, 85 ) ),
		'base'   => array(
			'info-top'           => $jzsa_layout_short,
			'info-top-secondary' => '{date}',
			'info-bottom'        => '{date}',
			'download'           => 'this',
			'open'               => 'this',
		),
	),
	// A running slideshow in a small lightbox with a mosaic below.
	'slideshow'  => array(
		'styles' => array( 'classic', 'outline', 'circular' ),
		'sizes'  => array( array( 400, 300 ), array( 220, 180 ) ),
		'base'   => array(
			'info-top'               => $jzsa_layout_short,
			'info-bottom'            => '{item} / {items}',
			'slideshow'              => 'auto',
			'slideshow-delay'        => 60,
			'viewer-slideshow'       => 'auto',
			'viewer-slideshow-delay' => 60,
			'viewer'                 => 'both',
			'viewer-trigger'         => 'button',
			'viewer-mosaic'          => 'true',
			'viewer-mosaic-position' => 'bottom',
			'viewer-mosaic-layout'   => 'overlay',
			'download'               => 'this',
			'open'                   => 'this',
		),
		'viewer-size' => true,
	),
	// A mosaic in a viewer that is too small for it.
	'mosaic'     => array(
		'styles' => array( 'classic', 'circular' ),
		'sizes'  => array( array( 400, 300 ), array( 220, 100 ) ),
		'base'   => array(
			'viewer'                 => 'both',
			'viewer-trigger'         => 'button',
			'viewer-mosaic'          => 'true',
			'viewer-mosaic-position' => 'bottom',
			'mosaic'                 => 'true',
			'mosaic-position'        => 'bottom',
		),
		'viewer-size' => true,
	),
	// Carousel slides and gallery tiles.
	'carousel'   => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 760, 220 ), array( 360, 160 ) ),
		'base'   => array(
			'mode'     => 'carousel',
			'info-top' => '{date}',
			'download' => 'this',
			'open'     => 'this',
		),
	),
	'gallery'    => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 760, 0 ), array( 360, 0 ) ),
		'base'   => array(
			'mode'                => 'gallery',
			'gallery-columns'     => 6,
			'gallery-info-bottom' => '{date}',
			'download'            => 'this',
			'open'                => 'this',
			'limit'               => 12,
		),
	),
	// The viewer of a gallery, with a mosaic, opened on a phone or a desktop.
	'viewer'     => array(
		'styles' => array( 'classic', 'outline' ),
		'sizes'  => array( array( 600, 0 ) ),
		'base'   => array(
			'mode'               => 'gallery',
			'gallery-columns'    => 4,
			'limit'              => 8,
			'lightbox-trigger'   => 'click',
			'download'           => 'this',
			'open'               => 'this',
			'viewer-info-top'    => '{date} and a fairly long description line for the viewer',
			'viewer-info-bottom' => '{date}',
			'viewer-mosaic'      => 'true',
			'viewer-download'    => 'this',
			'viewer-open'        => 'this',
		),
	),
);

/*
 * Exact cases that once showed a real bug (from the earlier stress runs and
 * the review rounds). Each keeps its original attributes.
 */
$jzsa_layout_regressions = array(
	// Long wrapped top text ran under the lightbox button (stress db9101891239baeac8b8).
	'classic-320x300-wrapped-text-and-viewer-buttons' => array(
		'controls-style' => 'classic', 'width' => 320, 'height' => 300, 'show-navigation' => 'true',
		'download' => 'this', 'viewer' => 'both', 'viewer-trigger' => 'button', 'lightbox-fullscreen' => 'button',
		'info-top' => 'A long caption with several words and enough detail to wrap across multiple lines',
		'info-wrap' => 'true', 'info-font-size' => 12, 'info-text-align' => 'center', 'info-background-color' => '#333333',
		'viewer-max-width' => 320, 'viewer-max-height' => 300,
	),
	// Arrows were clipped by a mosaic in a tiny viewer (stress 0223bb578f08b3ac9d6e).
	'circular-220x100-mosaic-in-tiny-viewer' => array(
		'controls-style' => 'circular', 'width' => 220, 'height' => 100, 'show-navigation' => 'true',
		'download' => 'this', 'viewer' => 'both', 'viewer-trigger' => 'button', 'lightbox-fullscreen' => 'button',
		'info-top-secondary' => 'Secondary Photo', 'info-font-size' => 48, 'info-font-family' => 'monospace',
		'info-text-align' => 'left', 'info-background-color' => 'transparent',
		'viewer-max-width' => 220, 'viewer-max-height' => 100, 'mosaic' => 'true', 'viewer-mosaic' => 'true',
		'viewer-mosaic-layout' => 'overlay', 'mosaic-position' => 'bottom', 'viewer-mosaic-position' => 'bottom',
		'lightbox-info-top' => '', 'lightbox-info-top-secondary' => '', 'fullscreen-info-top' => 'Photo',
	),
	// The slideshow progress bar ran under the close button (stress 64c21732bfc433772352).
	'circular-220x180-slideshow-progress-and-close' => array(
		'controls-style' => 'circular', 'width' => 220, 'height' => 180, 'show-navigation' => 'false',
		'open' => 'this', 'download' => 'this', 'viewer' => 'both', 'viewer-trigger' => 'button', 'lightbox-fullscreen' => 'button',
		'info-font-size' => 24, 'slideshow' => 'auto', 'slideshow-delay' => 60, 'viewer-slideshow' => 'auto',
		'viewer-slideshow-delay' => 60, 'viewer-max-width' => 220, 'viewer-max-height' => 180, 'mosaic' => 'true',
		'viewer-mosaic' => 'true', 'viewer-mosaic-layout' => 'overlay', 'mosaic-position' => 'bottom', 'viewer-mosaic-position' => 'bottom',
	),
	// A short pagination text was measured as two lines ("1 / 44").
	'outline-300x110-counter' => array(
		'controls-style' => 'outline', 'width' => 300, 'height' => 110, 'info-top' => 'Ski slope at sunset',
		'info-bottom' => '{item} / {items}', 'download' => 'this', 'open' => 'this',
	),
);
$jzsa_layout_regression_cases = array();
foreach ( $jzsa_layout_regressions as $jzsa_layout_id => $jzsa_layout_attributes ) {
	$jzsa_layout_regression_cases[] = jzsa_layout_case(
		$jzsa_layout_id,
		jzsa_layout_shortcode( array_merge( array( 'link' => $album_link, 'mode' => 'slider' ), $jzsa_layout_attributes ) )
	);
}
$pages['layout-situation-regressions'] = array(
	'title'   => 'Layout situation: regressions',
	'content' => implode( "\n", $jzsa_layout_regression_cases ),
);

/*
 * Video situation: a slider whose slides are videos, in every style and in
 * small sizes. The test serves a small local video for Google's video URLs.
 */
$jzsa_layout_video_link  = 'https://photos.google.com/share/AF1QipM-v19vtjd5NEiD6w40U7XqZoqwMUX4FyPr6p9U-9Ixjw2jy7oYFs7m7vgvvpm3PA?key=ZjhXZDNkc1ZrNmFvZ2tIOW16QXlGal94Y2g2cGJB';
$jzsa_layout_video_cases = array();
foreach ( array( 'classic', 'outline', 'circular' ) as $jzsa_layout_style ) {
	foreach ( array( array( 240, 510 ), array( 360, 300 ), array( 220, 180 ), array( 400, 300 ), array( 150, 200 ) ) as $jzsa_layout_size ) {
		$jzsa_layout_video_cases[] = jzsa_layout_case(
			$jzsa_layout_style . '-' . $jzsa_layout_size[0] . 'x' . $jzsa_layout_size[1],
			jzsa_layout_shortcode(
				array(
					'link'                 => $jzsa_layout_video_link,
					'mode'                 => 'slider',
					'controls-style'       => $jzsa_layout_style,
					'width'                => $jzsa_layout_size[0],
					'height'               => $jzsa_layout_size[1],
					'limit'                => 8,
					'viewer'               => 'both',
					'viewer-trigger'       => 'button',
					'lightbox-fullscreen'  => 'button',
					'video-controls-color' => '#00B2FF',
					'info-top'             => 'Video title',
					'info-bottom'          => '{item} / {items}',
					'download'             => 'this',
					'open'                 => 'this',
					'viewer-max-width'     => $jzsa_layout_size[0],
					'viewer-max-height'    => $jzsa_layout_size[1],
				)
			)
		);
	}
}
$pages['layout-situation-video'] = array(
	'title'   => 'Layout situation: video',
	'content' => implode( "\n", $jzsa_layout_video_cases ),
);

// Videos inside a gallery and a carousel: tiles that play in place.
$jzsa_layout_video_tiles = array();
foreach ( array( 'classic', 'outline', 'circular' ) as $jzsa_layout_style ) {
	foreach ( array( 360, 760 ) as $jzsa_layout_width ) {
		$jzsa_layout_video_tiles[] = jzsa_layout_case(
			'gallery-' . $jzsa_layout_style . '-' . $jzsa_layout_width,
			jzsa_layout_shortcode(
				array(
					'link' => $jzsa_layout_video_link, 'mode' => 'gallery', 'controls-style' => $jzsa_layout_style,
					'width' => $jzsa_layout_width, 'gallery-columns' => 3, 'limit' => 9, 'gallery-video-inline' => 'true',
					'gallery-info-bottom' => '{date}', 'download' => 'this', 'open' => 'this', 'video-controls-color' => '#00B2FF',
				)
			)
		);
	}
	foreach ( array( array( 360, 160 ), array( 760, 220 ), array( 740, 580 ) ) as $jzsa_layout_size ) {
		$jzsa_layout_video_tiles[] = jzsa_layout_case(
			'carousel-' . $jzsa_layout_style . '-' . $jzsa_layout_size[0] . 'x' . $jzsa_layout_size[1],
			jzsa_layout_shortcode(
				array(
					'link' => $jzsa_layout_video_link, 'mode' => 'carousel', 'controls-style' => $jzsa_layout_style,
					'width' => $jzsa_layout_size[0], 'height' => $jzsa_layout_size[1], 'limit' => 9, 'show-navigation' => 'true',
					'info-bottom' => '{item} / {items}', 'video-controls-color' => '#00B2FF',
				)
			)
		);
	}
}
$pages['layout-situation-video-tiles'] = array(
	'title'   => 'Layout situation: video tiles',
	'content' => implode( "\n", $jzsa_layout_video_tiles ),
);

foreach ( $jzsa_layout_situations as $jzsa_layout_name => $jzsa_layout_situation ) {
	$jzsa_layout_cases = array();
	foreach ( $jzsa_layout_situation['styles'] as $jzsa_layout_style ) {
		foreach ( $jzsa_layout_situation['sizes'] as $jzsa_layout_size ) {
			$jzsa_layout_attributes = array_merge(
				array(
					'link'           => $album_link,
					'mode'           => 'slider',
					'controls-style' => $jzsa_layout_style,
				),
				$jzsa_layout_situation['base']
			);
			$jzsa_layout_attributes['controls-style'] = $jzsa_layout_style;
			$jzsa_layout_attributes['width']          = $jzsa_layout_size[0];
			if ( $jzsa_layout_size[1] > 0 ) {
				$jzsa_layout_attributes['height'] = $jzsa_layout_size[1];
			}
			if ( ! empty( $jzsa_layout_situation['viewer-size'] ) ) {
				$jzsa_layout_attributes['viewer-max-width']  = $jzsa_layout_size[0];
				$jzsa_layout_attributes['viewer-max-height'] = $jzsa_layout_size[1];
			}
			$jzsa_layout_cases[] = jzsa_layout_case(
				$jzsa_layout_style . '-' . $jzsa_layout_size[0] . 'x' . $jzsa_layout_size[1],
				jzsa_layout_shortcode( $jzsa_layout_attributes )
			);
		}
	}
	$pages[ 'layout-situation-' . $jzsa_layout_name ] = array(
		'title'   => 'Layout situation: ' . $jzsa_layout_name,
		'content' => implode( "\n", $jzsa_layout_cases ),
	);
}

/*
 * Guide samples. Render the Guide as an administrator sees it and copy each
 * sample's title and shortcode, so the tests follow the Guide automatically.
 */
$jzsa_layout_samples = array();
if ( class_exists( 'JZSA_Admin_Pages' ) ) {
	$jzsa_layout_admins = get_users( array( 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ) );
	if ( $jzsa_layout_admins ) {
		wp_set_current_user( (int) $jzsa_layout_admins[0] );
	}
	ob_start();
	( new JZSA_Admin_Pages() )->render_guide_page();
	$jzsa_layout_guide = (string) ob_get_clean();
	wp_set_current_user( 0 );

	preg_match_all(
		'#<h3 data-jzsa-anchor="([^"]+)">(Sample \d+):.*?</h3>.*?<code>(\[jzsa-album[^<]*)</code>#s',
		$jzsa_layout_guide,
		$jzsa_layout_matches,
		PREG_SET_ORDER
	);
	foreach ( $jzsa_layout_matches as $jzsa_layout_match ) {
		$jzsa_layout_samples[] = array(
			'id'        => str_replace( ' ', '-', strtolower( $jzsa_layout_match[2] ) ) . '-' . $jzsa_layout_match[1],
			'shortcode' => html_entity_decode( $jzsa_layout_match[3], ENT_QUOTES ),
		);
	}
}

// Ten samples per page keeps each page quick to load.
foreach ( array_chunk( $jzsa_layout_samples, 10 ) as $jzsa_layout_index => $jzsa_layout_chunk ) {
	$pages[ 'layout-guide-samples-' . ( $jzsa_layout_index + 1 ) ] = array(
		'title'   => 'Layout Guide samples ' . ( $jzsa_layout_index + 1 ),
		'content' => implode(
			"\n",
			array_map(
				static function ( array $sample ): string {
					return '<div class="jzsa-layout-case" data-case="' . esc_attr( $sample['id'] ) . '" style="margin:16px 8px">' .
						$sample['shortcode'] . '</div>';
				},
				$jzsa_layout_chunk
			)
		),
	);
}
update_option( 'jzsa_layout_guide_sample_pages', (int) ceil( count( $jzsa_layout_samples ) / 10 ), false );
