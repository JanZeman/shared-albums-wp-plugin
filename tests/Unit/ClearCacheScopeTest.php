<?php
/**
 * The cache buttons clear every per-album cache, including the activity counts.
 *
 * The plugin's main file is not loaded in unit tests (its functions are stubbed
 * in the bootstrap), so this reads the DELETE query of jzsa_clear_album_caches().
 */

use PHPUnit\Framework\TestCase;

class ClearCacheScopeTest extends TestCase {

	private function clear_album_caches_source(): string {
		$source = file_get_contents( dirname( __DIR__, 2 ) . '/janzeman-shared-albums-for-google-photos.php' );
		$start  = strpos( $source, 'function jzsa_clear_album_caches()' );
		$this->assertNotFalse( $start );
		return substr( $source, $start, strpos( $source, "\n}\n", $start ) - $start );
	}

	public function test_album_data_clear_deletes_every_per_album_transient(): void {
		$body = $this->clear_album_caches_source();
		foreach ( array( 'album', 'backup_album', 'media', 'activity' ) as $prefix ) {
			$this->assertStringContainsString( "'_transient_jzsa_{$prefix}_%'", $body, $prefix );
			$this->assertStringContainsString( "'_transient_timeout_jzsa_{$prefix}_%'", $body, $prefix );
		}
	}

	public function test_activity_transient_key_matches_the_cleared_prefix(): void {
		$orchestrator = file_get_contents( dirname( __DIR__, 2 ) . '/includes/class-orchestrator.php' );
		$this->assertStringContainsString( "'jzsa_activity_' . md5( \$album_url )", $orchestrator );
	}
}
