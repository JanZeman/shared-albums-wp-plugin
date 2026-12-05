<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use ReflectionClass;
use JZSA_Shared_Albums;
use JZSA_Renderer;

/**
 * Settings written as tokens in the box texts, for example
 * info-bottom="{left}{no-halo}{date}", and their older per-box parameters,
 * which must keep working exactly as before.
 */
class BoxTokensTest extends TestCase {

	private JZSA_Shared_Albums $orchestrator;
	private ReflectionClass $reflection;

	protected function setUp(): void {
		$this->orchestrator = new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
		$this->reflection   = new ReflectionClass( $this->orchestrator );
	}

	private function config( array $atts ): array {
		return $this->reflection
			->getMethod( 'parse_shortcode_config' )
			->invoke( $this->orchestrator, $atts, 'https://photos.google.com/share/AF1QipTest' );
	}

	private function render( array $atts ): string {
		$config = $this->config( $atts );
		$config['album-url'] = 'https://photos.google.com/share/AF1QipTest';
		$config['photos']    = array();
		$html = ( new JZSA_Renderer() )->render( $config );
		// Every render numbers its album; the number is not part of the comparison.
		return (string) preg_replace( '/jzsa-gallery-\d+/', 'jzsa-gallery-N', $html );
	}

	private function parse( string $value, array $groups ): array {
		return JZSA_Shared_Albums::parse_box_tokens( $value, $groups );
	}

	// -------------------------------------------------------------------------
	// Token reading
	// -------------------------------------------------------------------------

	public function test_reads_alignment_halo_and_wrap(): void {
		$parsed = $this->parse( '{left}{no-halo}{wrap}{date}', array( 'align', 'halo', 'wrap' ) );
		$this->assertSame( array( 'text-align' => 'left', 'halo-effect' => 'false', 'wrap' => 'true' ), $parsed['settings'] );
		$this->assertSame( '{date}', $parsed['text'] );
		$this->assertTrue( $parsed['tokens'] );
		$this->assertSame( array(), $parsed['errors'] );
	}

	public function test_tokens_may_stand_anywhere_and_ignore_case_and_spaces(): void {
		$parsed = $this->parse( 'Taken {date} { RIGHT } with {camera}{Halo}', array( 'align', 'halo', 'wrap' ) );
		$this->assertSame( array( 'text-align' => 'right', 'halo-effect' => 'true' ), $parsed['settings'] );
		$this->assertSame( 'Taken {date} with {camera}', $parsed['text'] );
	}

	public function test_placeholders_and_link_tags_stay_in_the_text(): void {
		$parsed = $this->parse( '{open-item}{open-icon} {item} / {items} {total-items} {album-title}', array( 'align', 'halo', 'wrap' ) );
		$this->assertSame( array(), $parsed['settings'] );
		$this->assertFalse( $parsed['tokens'] );
		$this->assertSame( '{open-item}{open-icon} {item} / {items} {total-items} {album-title}', $parsed['text'] );
	}

	public function test_tokens_of_other_texts_are_dropped_and_listed(): void {
		$parsed = $this->parse( '{top}{gap-8}{date}', array( 'align', 'halo', 'wrap' ) );
		$this->assertSame( array(), $parsed['settings'] );
		$this->assertSame( '{date}', $parsed['text'] );
		$this->assertSame( array( '{top}', '{gap-8}' ), $parsed['ignored'] );

		$caption = $this->parse( '{left}{indent-4}{bottom}{description}', array( 'align', 'gap' ) );
		$this->assertSame( array( 'text-align' => 'left' ), $caption['settings'] );
		$this->assertSame( '{description}', $caption['text'] );
		$this->assertSame( array( '{indent-4}', '{bottom}' ), $caption['ignored'] );

		$more = $this->parse( '{left}{no-halo}Showing {items}', array( 'more-place' ) );
		$this->assertSame( 'Showing {items}', $more['text'] );
		$this->assertSame( array( '{left}', '{no-halo}' ), $more['ignored'] );
	}

	public function test_activity_and_open_words_are_no_box_tokens(): void {
		// Only box setting words are dropped; anything else stays text.
		$parsed = $this->parse( '{caption-start}{this}{always}{date}', array( 'align', 'halo', 'wrap' ) );
		$this->assertSame( array(), $parsed['ignored'] );
		$this->assertSame( '{caption-start}{this}{always}{date}', $parsed['text'] );
	}

	public function test_numbers_for_gap_and_indent(): void {
		$parsed = $this->parse( '{gap-0}{indent-24}{album-title}', array( 'place', 'align', 'gap', 'indent' ) );
		$this->assertSame( array( 'gap' => 0, 'indent' => 24 ), $parsed['settings'] );
		$this->assertSame( '{album-title}', $parsed['text'] );
	}

	public function test_too_large_numbers_are_capped_and_reported(): void {
		$parsed = $this->parse( '{gap-250}x', array( 'gap' ) );
		$this->assertSame( array( 'gap' => 100 ), $parsed['settings'] );
		$this->assertSame( array( '{gap-250}' ), $parsed['errors'] );
	}

	public function test_conflicting_tokens_are_reported_and_the_last_one_wins(): void {
		$parsed = $this->parse( '{left}{right}x', array( 'align' ) );
		$this->assertSame( array( 'text-align' => 'right' ), $parsed['settings'] );
		$this->assertSame( array( '{right}' ), $parsed['errors'] );
	}

	public function test_more_link_place_accepts_both(): void {
		$this->assertSame( array( 'position' => 'both' ), $this->parse( '{both}', array( 'more-place' ) )['settings'] );
		$this->assertSame( array(), $this->parse( '{both}', array( 'place' ) )['settings'] );
	}

	public function test_every_text_has_known_groups(): void {
		$known = array( 'align', 'halo', 'wrap', 'place', 'more-place', 'gap', 'indent' );
		foreach ( JZSA_Shared_Albums::box_token_groups() as $key => $groups ) {
			$this->assertNotEmpty( $groups, $key );
			$this->assertSame( array(), array_diff( $groups, $known ), $key );
		}
	}

	// -------------------------------------------------------------------------
	// Info boxes
	// -------------------------------------------------------------------------

	public function test_info_box_tokens_become_settings(): void {
		$config = $this->config( array( 'mode' => 'slider', 'info-top' => '{left}{no-halo}{date}', 'info-bottom' => '{right}{halo}{item} / {items}' ) );
		$this->assertSame( '{date}', $config['info-top'] );
		$this->assertSame( 'left', $config['info-top-text-align'] );
		$this->assertFalse( $config['info-top-halo-effect'] );
		$this->assertSame( '{item} / {items}', $config['info-bottom'] );
		$this->assertSame( 'right', $config['info-bottom-text-align'] );
		$this->assertTrue( $config['info-bottom-halo-effect'] );
	}

	public function test_tokens_alone_keep_the_default_text(): void {
		$plain  = $this->config( array( 'mode' => 'slider' ) );
		$tokens = $this->config( array( 'mode' => 'slider', 'info-bottom' => '{left}' ) );
		$this->assertNotSame( '', $plain['info-bottom'] );
		$this->assertSame( $plain['info-bottom'], $tokens['info-bottom'] );
		$this->assertSame( 'left', $tokens['info-bottom-text-align'] );
	}

	public function test_empty_text_still_hides_the_box(): void {
		$this->assertSame( '', $this->config( array( 'mode' => 'slider', 'info-bottom' => '' ) )['info-bottom'] );
	}

	public function test_token_wins_over_the_older_parameter(): void {
		$config = $this->config( array(
			'info-top'             => '{right}{date}',
			'info-top-text-align'  => 'left',
			'info-top-halo-effect' => 'true',
		) );
		$this->assertSame( 'right', $config['info-top-text-align'] );
		$this->assertTrue( $config['info-top-halo-effect'] );
	}

	public function test_wrap_token_per_box(): void {
		$config = $this->config( array( 'info-top' => '{wrap}{description}', 'info-top-secondary' => '{no-wrap}{date}', 'info-wrap' => 'true' ) );
		$this->assertTrue( $config['info-wrap'] );
		$this->assertSame( 'true', $config['box-style-attributes']['data-info-top-wrap'] );
		$this->assertSame( 'false', $config['box-style-attributes']['data-info-top-secondary-wrap'] );
	}

	public function test_viewer_tokens_apply_only_in_the_viewer(): void {
		$config = $this->config( array(
			'mode'               => 'slider',
			'viewer'             => 'both',
			'info-bottom'        => '{item} / {items}',
			'viewer-info-bottom' => '{left}{wrap}{no-halo}{description}',
		) );
		$this->assertNull( $config['info-bottom-text-align'] );
		$this->assertSame( '{description}', $config['fullscreen-info-bottom'] );
		$this->assertSame( '{description}', $config['lightbox-info-bottom'] );
		$attrs = $config['box-style-attributes'];
		foreach ( array( 'fullscreen', 'lightbox' ) as $viewer ) {
			$this->assertSame( 'left', $attrs[ 'data-' . $viewer . '-info-bottom-text-align' ] );
			$this->assertSame( 'true', $attrs[ 'data-' . $viewer . '-info-bottom-wrap' ] );
			$this->assertSame( 'false', $attrs[ 'data-' . $viewer . '-info-bottom-halo-effect' ] );
		}
	}

	public function test_lightbox_tokens_do_not_touch_fullscreen(): void {
		$config = $this->config( array( 'viewer' => 'both', 'info-top' => '{date}', 'lightbox-info-top' => '{right}{date}' ) );
		$this->assertSame( 'right', $config['box-style-attributes']['data-lightbox-info-top-text-align'] );
		$this->assertArrayNotHasKey( 'data-fullscreen-info-top-text-align', $config['box-style-attributes'] );
		$this->assertSame( '{date}', $config['lightbox-info-top'] );
	}

	public function test_viewer_text_of_only_tokens_falls_back_to_the_inline_text(): void {
		$config = $this->config( array( 'mode' => 'slider', 'viewer' => 'lightbox', 'info-top' => '{date}', 'lightbox-info-top' => '{left}' ) );
		$this->assertSame( 'left', $config['box-style-attributes']['data-lightbox-info-top-text-align'] );
		$this->assertNotSame( '{left}', $config['lightbox-info-top'] ?? '' );
	}

	public function test_gallery_counter_tokens(): void {
		$config = $this->config( array( 'gallery-info-bottom' => '{left}{no-halo}{no-wrap}{page} / {pages}' ) );
		$this->assertSame( '{page} / {pages}', $config['gallery-info-bottom'] );
		$this->assertFalse( $config['gallery-info-bottom-halo-effect'] );
		$this->assertSame( 'left', $config['box-style-attributes']['data-gallery-info-bottom-text-align'] );
		$this->assertSame( 'false', $config['box-style-attributes']['data-gallery-info-bottom-wrap'] );
	}

	// -------------------------------------------------------------------------
	// Gallery captions, album heading and links
	// -------------------------------------------------------------------------

	public function test_gallery_caption_tokens(): void {
		$config = $this->config( array( 'gallery-caption' => '{gap-12}{right}{description}' ) );
		$this->assertSame( '{description}', $config['gallery-caption'] );
		$this->assertSame( 12, $config['gallery-caption-gap'] );
		$this->assertSame( 'right', $config['box-style-attributes']['data-gallery-caption-text-align'] );
	}

	public function test_album_heading_and_link_tokens(): void {
		$config = $this->config( array(
			'album-heading' => '{bottom}{center}{gap-20}{indent-10}{album-title}',
			'album-link'    => '{top}{right}{indent-8}Open album in {source}',
		) );
		$this->assertSame( '{album-title}', $config['album-heading'] );
		$this->assertSame( 'bottom', $config['album-heading-position'] );
		$this->assertSame( 'center', $config['album-heading-text-align'] );
		$this->assertSame( 20, $config['album-heading-gap'] );
		$this->assertSame( 10, $config['album-heading-indent'] );
		$this->assertSame( 'Open album in {source}', $config['album-link'] );
		$this->assertSame( 'top', $config['album-link-position'] );
		$this->assertSame( 'right', $config['album-link-text-align'] );
		$this->assertSame( 8, $config['album-link-indent'] );
	}

	public function test_album_more_link_place_keeps_the_default_text(): void {
		$default = $this->config( array() );
		$config  = $this->config( array( 'album-more-link' => '{top}' ) );
		$this->assertSame( $default['album-more-link'], $config['album-more-link'] );
		$this->assertSame( 'top', $config['album-more-link-position'] );
		$custom = $this->config( array( 'album-more-link' => '{bottom}More in {source}' ) );
		$this->assertSame( 'More in {source}', $custom['album-more-link'] );
		$this->assertSame( 'bottom', $custom['album-more-link-position'] );
	}

	public function test_tokens_add_no_unknown_attribute_warnings(): void {
		$config = $this->config( array(
			'info-top'        => '{left}{wrap}{date}',
			'viewer-info-top' => '{right}{date}',
			'gallery-caption' => '{gap-4}{description}',
			'album-heading'   => '{bottom}{album-title}',
		) );
		$this->assertSame( array(), $config['unknown-attributes'] );
		$this->assertSame( array(), $config['ignored-settings'] );
	}

	public function test_album_heading_and_link_true_or_only_tokens_give_the_default_text(): void {
		$true = $this->config( array( 'album-heading' => 'true', 'album-link' => 'TRUE' ) );
		$this->assertSame( '{album-title}', $true['album-heading'] );
		$this->assertSame( 'Open album in {source}', $true['album-link'] );

		$tokens = $this->config( array( 'album-heading' => '{bottom}{center}', 'album-link' => '{top}{right}' ) );
		$this->assertSame( '{album-title}', $tokens['album-heading'] );
		$this->assertSame( 'bottom', $tokens['album-heading-position'] );
		$this->assertSame( 'center', $tokens['album-heading-text-align'] );
		$this->assertSame( 'Open album in {source}', $tokens['album-link'] );
		$this->assertSame( 'top', $tokens['album-link-position'] );
		$this->assertSame( 'right', $tokens['album-link-text-align'] );

		$off = $this->config( array( 'album-heading' => 'false', 'album-link' => 'none' ) );
		$this->assertSame( '', $off['album-heading'] );
		$this->assertSame( '', $off['album-link'] );

		$unset = $this->config( array() );
		$this->assertSame( '', $unset['album-heading'] );
		$this->assertSame( '', $unset['album-link'] );

		$custom = $this->config( array( 'album-link' => '{right}See all in {source}', 'album-heading' => 'Our trip' ) );
		$this->assertSame( 'See all in {source}', $custom['album-link'] );
		$this->assertSame( 'Our trip', $custom['album-heading'] );

		$html = $this->render( array( 'mode' => 'gallery', 'album-link' => 'true' ) );
		$this->assertStringContainsString( 'Open album in Google Photos', $html );
		$this->assertStringNotContainsString( '>true<', $html );
	}

	public function test_tokens_in_the_wrong_text_never_reach_visitors(): void {
		$config = $this->config( array(
			'info-top'        => '{gap-8}{date}',
			'viewer-info-top' => '{indent-3}{left}{camera}',
			'info-bottom'     => '{top}{item} / {items}',
			'album-more-link' => '{left}{bottom}',
		) );
		$this->assertSame( '{date}', $config['info-top'] );
		$this->assertSame( '{camera}', $config['lightbox-info-top'] );
		$this->assertSame( 'left', $config['box-style-attributes']['data-lightbox-info-top-text-align'] );
		$this->assertSame( '{item} / {items}', $config['info-bottom'] );
		$this->assertSame( 'bottom', $config['album-more-link-position'] );
		$this->assertSame(
			array( 'info-top: {gap-8}', 'viewer-info-top: {indent-3}', 'info-bottom: {top}', 'album-more-link: {left}' ),
			$config['ignored-settings']
		);
		$html = $this->render( array( 'mode' => 'slider', 'info-top' => '{gap-8}{date}' ) );
		$this->assertStringNotContainsString( '{gap-8}', $html );
	}

	// -------------------------------------------------------------------------
	// Backward compatibility: the older parameters give exactly the same result
	// -------------------------------------------------------------------------

	/**
	 * @return array<string, array{0: array, 1: array}>
	 */
	public static function equivalentShortcodes(): array {
		return array(
			'info-top alignment and halo' => array(
				array( 'mode' => 'slider', 'info-top' => '{date}', 'info-top-text-align' => 'left', 'info-top-halo-effect' => 'false' ),
				array( 'mode' => 'slider', 'info-top' => '{left}{no-halo}{date}' ),
			),
			'info-top-secondary and info-bottom' => array(
				array( 'mode' => 'carousel', 'info-top-secondary' => '{camera}', 'info-top-secondary-text-align' => 'right', 'info-bottom-text-align' => 'center', 'info-bottom-halo-effect' => 'true' ),
				array( 'mode' => 'carousel', 'info-top-secondary' => '{right}{camera}', 'info-bottom' => '{center}{halo}' ),
			),
			'gallery counter halo' => array(
				array( 'gallery-rows' => '2', 'gallery-info-bottom-halo-effect' => 'false' ),
				array( 'gallery-rows' => '2', 'gallery-info-bottom' => '{no-halo}' ),
			),
			'gallery caption gap' => array(
				array( 'gallery-caption' => '{description}', 'gallery-caption-gap' => '8' ),
				array( 'gallery-caption' => '{gap-8}{description}' ),
			),
			'album heading' => array(
				array( 'album-heading' => '{album-title}', 'album-heading-position' => 'bottom', 'album-heading-text-align' => 'right', 'album-heading-gap' => '12', 'album-heading-indent' => '6' ),
				array( 'album-heading' => '{bottom}{right}{gap-12}{indent-6}{album-title}' ),
			),
			'album link sharing the heading row' => array(
				array( 'album-heading' => '{album-title}', 'album-link' => 'Open album in {source}', 'album-link-position' => 'top', 'album-link-text-align' => 'right' ),
				array( 'album-heading' => '{album-title}', 'album-link' => '{top}{right}Open album in {source}' ),
			),
			'album more link' => array(
				array( 'album-more-link-position' => 'top' ),
				array( 'album-more-link' => '{top}' ),
			),
		);
	}

	#[DataProvider( 'equivalentShortcodes' )]
	public function test_older_parameters_and_tokens_give_the_same_config( array $older, array $tokens ): void {
		$this->assertEquals( $this->config( $older ), $this->config( $tokens ) );
	}

	#[DataProvider( 'equivalentShortcodes' )]
	public function test_older_parameters_and_tokens_render_the_same_html( array $older, array $tokens ): void {
		$this->assertSame( $this->render( $older ), $this->render( $tokens ) );
	}

	public function test_older_parameters_still_reach_the_page(): void {
		$html = $this->render( array( 'mode' => 'slider', 'info-top' => '{date}', 'info-top-text-align' => 'left', 'info-top-halo-effect' => 'false' ) );
		$this->assertStringContainsString( 'data-info-top-text-align="left"', $html );
		$this->assertStringContainsString( 'data-info-top-halo-effect="false"', $html );
		$this->assertStringContainsString( 'data-info-top="{date}"', $html );
	}

	public function test_token_settings_reach_the_page_without_the_tokens(): void {
		$html = $this->render( array(
			'mode'            => 'slider',
			'viewer'          => 'lightbox',
			'info-top'        => '{left}{wrap}{date}',
			'viewer-info-top' => '{right}{no-halo}{description}',
		) );
		$this->assertStringContainsString( 'data-info-top="{date}"', $html );
		$this->assertStringContainsString( 'data-info-top-text-align="left"', $html );
		$this->assertStringContainsString( 'data-info-top-wrap="true"', $html );
		$this->assertStringContainsString( 'data-lightbox-info-top="{description}"', $html );
		$this->assertStringContainsString( 'data-lightbox-info-top-text-align="right"', $html );
		$this->assertStringContainsString( 'data-lightbox-info-top-halo-effect="false"', $html );
		$this->assertStringNotContainsString( '{left}', $html );
		$this->assertStringNotContainsString( '{no-halo}', $html );
	}

	public function test_gallery_render_carries_caption_alignment(): void {
		$html = $this->render( array( 'gallery-caption' => '{left}{description}' ) );
		$this->assertStringContainsString( 'data-gallery-caption-text-align="left"', $html );
		$this->assertStringContainsString( 'data-gallery-caption="{description}"', $html );
	}
}
