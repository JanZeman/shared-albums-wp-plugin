<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * The Guide labels each sample group with a number range. Keep the labels
 * in step with the samples they contain.
 */
class GuideSampleGroupsTest extends TestCase {

	public function test_sample_numbers_are_continuous_and_group_ranges_match(): void {
		$source = (string) file_get_contents( dirname( __DIR__, 2 ) . '/includes/class-admin-pages.php' );

		// Split into chunks at every group summary, keeping the Sample N headings after it.
		$parts = preg_split( '/<summary class="jzsa-collapsible-summary"><\?php esc_html_e\( \'([^\']+)\'/', $source, -1, PREG_SPLIT_DELIM_CAPTURE );
		$this->assertGreaterThan( 3, count( $parts ) );

		$all = array();
		for ( $i = 1; $i < count( $parts ); $i += 2 ) {
			$label = $parts[ $i ];
			preg_match_all( "/'Sample (\d+): '/", $parts[ $i + 1 ], $m );
			$numbers = array_map( 'intval', $m[1] );
			if ( array() === $numbers ) {
				// A group that only holds nested groups has no samples of its own.
				continue;
			}
			$this->assertSame( 1, preg_match( '/\((?:Samples? )?(\d+)(?:-(\d+))?\)/', $label, $r ), $label );
			$this->assertSame( (int) $r[1], min( $numbers ), $label );
			$this->assertSame( (int) ( $r[2] ?? $r[1] ), max( $numbers ), $label );
			$all = array_merge( $all, $numbers );
		}

		sort( $all );
		$this->assertSame( range( 1, max( $all ) ), $all, 'Sample numbers must be continuous and unique.' );
	}
}
