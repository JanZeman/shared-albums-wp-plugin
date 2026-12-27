<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\TestCase;
use JZSA_Renderer;

/**
 * Tests for admin-only renderer warnings:
 * the deprecation notice and the mosaic-in-gallery-mode notice.
 *
 * Both notices require the current user to be logged in AND have admin
 * capability, so each test sets/clears jzsa_test_is_user_logged_in
 * and jzsa_test_current_user_can around the assertion.
 */
class RendererWarningsTest extends TestCase {

	private JZSA_Renderer $renderer;

	protected function setUp(): void {
		$this->renderer = new JZSA_Renderer();
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;
		$GLOBALS['jzsa_test_current_user_can']  = false;
	}

	protected function tearDown(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;
		$GLOBALS['jzsa_test_current_user_can']  = false;
	}

	private function render( array $config ): string {
		return $this->renderer->render( $config );
	}

	// -------------------------------------------------------------------------
	// Deprecation notice
	// -------------------------------------------------------------------------

	public function test_deprecation_notice_shown_to_logged_in_admin(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'show-deprecation-warning' => true ) );

		$this->assertStringContainsString( 'jzsa-warning', $html );
		$this->assertStringContainsString( 'Short Link Detected', $html );
	}

	public function test_deprecation_notice_not_shown_when_not_logged_in(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;

		$html = $this->render( array( 'show-deprecation-warning' => true ) );

		$this->assertStringNotContainsString( 'Short Link Detected', $html );
	}

	public function test_deprecation_notice_not_shown_when_flag_is_false(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'show-deprecation-warning' => false ) );

		$this->assertStringNotContainsString( 'Short Link Detected', $html );
	}

	// -------------------------------------------------------------------------
	// Mosaic-in-gallery-mode notice
	// -------------------------------------------------------------------------

	public function test_mosaic_mode_notice_shown_when_mosaic_in_gallery_mode_for_admin(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'mode' => 'gallery', 'mosaic' => true ) );

		$this->assertStringContainsString( 'jzsa-warning', $html );
		$this->assertStringContainsString( 'Mosaic Requires Slider or Carousel Mode', $html );
	}

	public function test_mosaic_mode_notice_not_shown_when_not_logged_in(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;

		$html = $this->render( array( 'mode' => 'gallery', 'mosaic' => true ) );

		$this->assertStringNotContainsString( 'Mosaic Requires Slider or Carousel Mode', $html );
	}

	public function test_mosaic_mode_notice_not_shown_in_slider_mode(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'mode' => 'slider', 'mosaic' => true ) );

		$this->assertStringNotContainsString( 'Mosaic Requires Slider or Carousel Mode', $html );
	}

	// -------------------------------------------------------------------------
	// Progressive layout degradation notice
	// -------------------------------------------------------------------------

	public function test_progressive_layout_notice_placeholder_is_rendered_for_privileged_users(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'mode' => 'slider', 'controls-style' => 'outline' ) );

		$this->assertStringContainsString( 'jzsa-layout-degradation-warning', $html );
		$this->assertStringContainsString( 'id="jzsa-layout-warning-', $html );
		$this->assertStringContainsString( 'aria-live="polite"', $html );
		$this->assertStringContainsString( 'Some controls, photo information, or mosaic thumbnails are smaller or hidden', $html );
		$this->assertStringContainsString( ' hidden ', $html );
	}

	public function test_progressive_layout_notice_carries_every_text_its_script_needs(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'mode' => 'slider' ) );

		$this->assertSame( 1, preg_match( '/data-jzsa-texts="([^"]+)"/', $html, $match ) );
		$texts  = json_decode( html_entity_decode( $match[1], ENT_QUOTES ), true );
		$script = file_get_contents( dirname( __DIR__, 2 ) . '/assets/js/layout/inline-adapter.js' );
		preg_match( '/var WARNING_TEXTS = \{(.*?)\};/s', $script, $block );
		preg_match_all( "/(\\w+): '([^']*)'/", $block[1], $entries );

		$this->assertNotEmpty( $entries[1] );
		$this->assertSame( array_combine( $entries[1], $entries[2] ), $texts );
	}

	public function test_progressive_layout_notice_markup_is_not_sent_to_visitors(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'mode' => 'slider', 'controls-style' => 'outline' ) );

		$this->assertStringNotContainsString( 'jzsa-layout-degradation-warning', $html );
	}

	public function test_progressive_layout_notice_is_not_rendered_without_the_configured_capability(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = false;

		$html = $this->render( array( 'mode' => 'slider', 'controls-style' => 'outline' ) );

		$this->assertStringNotContainsString( 'jzsa-layout-degradation-warning', $html );
	}

	public function test_progressive_layout_notice_is_rendered_for_classic_controls(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'mode' => 'slider', 'controls-style' => 'classic' ) );

		$this->assertStringContainsString( 'jzsa-layout-degradation-warning', $html );
	}

	// -------------------------------------------------------------------------
	// Unknown parameter notice
	// -------------------------------------------------------------------------

	public function test_unknown_attribute_notice_lists_every_name(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'unknown-attributes' => array( 'viewer-max-widht', 'gallry-rows' ) ) );

		$this->assertStringContainsString( 'jzsa-warning', $html );
		$this->assertStringContainsString( '<code>viewer-max-widht</code>', $html );
		$this->assertStringContainsString( '<code>gallry-rows</code>', $html );
	}

	public function test_unknown_attribute_notice_always_recommends_the_playground(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'unknown-attributes' => array( 'viewer-max-widht' ) ) );

		$this->assertStringContainsString( 'Playground', $html );
		$this->assertStringContainsString( '#jzsa-playground-shortcode', $html );
	}

	public function test_unknown_attribute_notice_counts_singular_and_plural(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$one  = $this->render( array( 'unknown-attributes' => array( 'a-typo' ) ) );
		$more = $this->render( array( 'unknown-attributes' => array( 'a-typo', 'b-typo' ) ) );

		$this->assertStringContainsString( '1 Parameter Was Ignored', $one );
		$this->assertStringContainsString( '2 Parameters Were Ignored', $more );
	}

	public function test_unknown_attribute_notice_escapes_the_reported_name(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'unknown-attributes' => array( '<script>alert(1)</script>' ) ) );

		$this->assertStringNotContainsString( '<script>', $html );
		$this->assertStringContainsString( '&lt;script&gt;', $html );
	}

	public function test_unknown_attribute_notice_not_shown_to_visitors(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;

		$html = $this->render( array( 'unknown-attributes' => array( 'viewer-max-widht' ) ) );

		$this->assertStringNotContainsString( 'viewer-max-widht', $html );
	}

	public function test_unknown_attribute_notice_not_shown_when_nothing_is_unknown(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'unknown-attributes' => array() ) );

		$this->assertStringNotContainsString( 'Were Ignored', $html );
	}

	// -------------------------------------------------------------------------
	// Ignored settings notice (invalid values, tokens in the wrong text)
	// -------------------------------------------------------------------------

	public function test_ignored_settings_notice_lists_every_entry_for_admins(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'ignored-settings' => array( 'open="item"', 'info-top: {gap-8}' ) ) );

		$this->assertStringContainsString( '2 Settings Were Ignored', $html );
		$this->assertStringContainsString( '<code>open=&quot;item&quot;</code>', $html );
		$this->assertStringContainsString( '<code>info-top: {gap-8}</code>', $html );
		$this->assertStringContainsString( '#jzsa-playground-shortcode', $html );
		$this->assertStringContainsString( '1 Setting Was Ignored', $this->render( array( 'ignored-settings' => array( 'activity="x"' ) ) ) );
	}

	public function test_ignored_settings_notice_escapes_and_hides_from_visitors(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;
		$html = $this->render( array( 'ignored-settings' => array( 'open="<script>"' ) ) );
		$this->assertStringNotContainsString( '<script>', $html );

		$GLOBALS['jzsa_test_is_user_logged_in'] = false;
		$this->assertStringNotContainsString( 'Ignored', $this->render( array( 'ignored-settings' => array( 'open="item"' ) ) ) );

		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = false;
		$this->assertStringNotContainsString( 'Ignored', $this->render( array( 'ignored-settings' => array( 'open="item"' ) ) ) );
	}

	// -------------------------------------------------------------------------
	// Unplayable video notice
	// -------------------------------------------------------------------------

	public function test_unplayable_video_notice_names_the_videos_and_the_fix(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'unplayable-videos' => array( 'MVI_6384.AVI', 'MVI_6385.AVI' ) ) );

		$this->assertStringContainsString( '2 Videos Do Not Play in Every Browser', $html );
		$this->assertStringContainsString( '<code>MVI_6384.AVI</code>', $html );
		$this->assertStringContainsString( 'MP4 or MOV', $html );
		$this->assertStringContainsString( '#jzsa-plugin-cache', $html );
	}

	public function test_unplayable_video_notice_lists_at_most_three_names(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = true;
		$GLOBALS['jzsa_test_current_user_can']  = true;

		$html = $this->render( array( 'unplayable-videos' => array( 'a.avi', 'b.avi', 'c.avi', 'd.avi' ) ) );

		$this->assertStringContainsString( '4 Videos Do Not Play in Every Browser', $html );
		$this->assertStringContainsString( '<code>c.avi</code> and 1 more', $html );
		$this->assertStringNotContainsString( 'd.avi', $html );
	}

	public function test_unplayable_video_notice_not_shown_to_visitors(): void {
		$GLOBALS['jzsa_test_is_user_logged_in'] = false;

		$html = $this->render( array( 'unplayable-videos' => array( 'MVI_6384.AVI' ) ) );

		$this->assertStringNotContainsString( 'MVI_6384.AVI', $html );
	}
}
