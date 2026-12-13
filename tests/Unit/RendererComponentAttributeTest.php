<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\TestCase;
use JZSA_Renderer;

/**
 * Every rendered album carries one fixed, stable marker, whatever its mode.
 */
class RendererComponentAttributeTest extends TestCase {

	private const MARKER = 'data-jzsa-component="album"';

	public function test_every_mode_has_exactly_one_fixed_marker(): void {
		$renderer = new JZSA_Renderer();
		foreach ( array( 'slider', 'carousel', 'gallery' ) as $mode ) {
			foreach ( array( array(), array( 'mosaic' => true ) ) as $extra ) {
				$html = $renderer->render( array_merge( array( 'mode' => $mode ), $extra ) );
				$this->assertSame( 1, substr_count( $html, 'data-jzsa-component=' ), $mode );
				$this->assertSame( 1, substr_count( $html, self::MARKER ), $mode );
			}
		}
	}

	public function test_marker_is_identical_between_renders(): void {
		$renderer = new JZSA_Renderer();
		preg_match_all( '/data-jzsa-component="[^"]*"/', $renderer->render( array( 'mode' => 'gallery' ) ) . $renderer->render( array( 'mode' => 'gallery' ) ), $m );
		$this->assertCount( 2, $m[0] );
		$this->assertSame( $m[0][0], $m[0][1] );
	}

	public function test_error_box_has_no_marker(): void {
		$html = ( new JZSA_Renderer() )->render_error( 'Title', 'Message' );
		$this->assertStringNotContainsString( 'data-jzsa-component', $html );
	}
}
