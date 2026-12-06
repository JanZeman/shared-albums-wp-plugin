<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\TestCase;
use ReflectionClass;
use JZSA_ICloud_Provider;
use JZSA_Shared_Albums;
use JZSA_Thumbnail_Files;

/**
 * Thumbnail files when photos are added to or removed from an iCloud album.
 */
class ThumbnailFilesAlbumChangeTest extends TestCase {

	private const ALBUM     = 'https://photos.icloud.com/shared/album/00TestAlbumGuid/';
	private const RESOLVE   = 'https://ckdatabasews.icloud.com/database/1/com.apple.photos.cloud/production/public/records/resolve?remapEnums=true';
	private const JPEG      = "\xFF\xD8\xFFnew-thumbnail";
	private const PAGE_ID   = 42;

	private string $uploads;
	private string $dir;

	protected function setUp(): void {
		$this->uploads = sys_get_temp_dir() . '/jzsa-change-' . uniqid();
		$this->dir     = $this->uploads . '/jzsa-thumbnails/' . md5( self::ALBUM );

		$GLOBALS['jzsa_test_upload_dir']     = $this->uploads;
		$GLOBALS['jzsa_test_options']        = array(
			JZSA_Thumbnail_Files::ENABLED_OPTION => '1',
			JZSA_Thumbnail_Files::PAGES_OPTION   => array( md5( self::ALBUM ) => array( self::PAGE_ID ) ),
		);
		$GLOBALS['jzsa_test_scheduled']      = array();
		$GLOBALS['jzsa_test_actions']        = array();
		$GLOBALS['jzsa_test_transients']     = array();
		$GLOBALS['jzsa_test_http_requests']  = array();
		$GLOBALS['jzsa_test_http_responses'] = array();
		$GLOBALS['wp_filesystem']            = null;
	}

	protected function tearDown(): void {
		foreach ( array_merge( glob( $this->dir . '/*' ) ?: array(), glob( $this->uploads . '/jzsa-thumbnails/*.php' ) ?: array() ) as $file ) {
			unlink( $file );
		}
		foreach ( array( $this->dir, $this->uploads . '/jzsa-thumbnails', $this->uploads ) as $dir ) {
			if ( is_dir( $dir ) ) {
				rmdir( $dir );
			}
		}
		unset( $GLOBALS['jzsa_test_upload_dir'], $GLOBALS['jzsa_test_scheduled'], $GLOBALS['wp_filesystem'] );
		$GLOBALS['jzsa_test_options'] = array();
	}

	private function store( string $id ): void {
		if ( ! is_dir( $this->dir ) ) {
			mkdir( $this->dir, 0777, true );
		}
		file_put_contents( $this->dir . '/' . $id . '.jpg', "\xFF\xD8\xFFold" );
	}

	private function stored(): array {
		$files = array_map( 'basename', glob( $this->dir . '/*.jpg' ) ?: array() );
		sort( $files );
		return $files;
	}

	private function purged_pages(): array {
		$purged = array();
		foreach ( $GLOBALS['jzsa_test_actions'] as $action ) {
			if ( 'jzsa_thumbnail_files_changed' === $action[0] ) {
				$purged[] = $action[1][0];
			}
		}
		return $purged;
	}

	private function downloads(): array {
		return array_values(
			array_filter(
				array_column( $GLOBALS['jzsa_test_http_requests'], 'url' ),
				static function ( $url ) {
					return false !== strpos( $url, 'icloud-content.com' );
				}
			)
		);
	}

	/** iCloud currently has A1, A2 (photos) and A3 (video); thumbnails download as JPEG. */
	private function stub_icloud(): void {
		$dir = dirname( __DIR__ ) . '/fixtures/icloud';
		$GLOBALS['jzsa_test_http_responses'] = array(
			self::RESOLVE => array(
				'response' => array( 'code' => 200 ),
				'body'     => file_get_contents( $dir . '/cloudkit-resolve.json' ),
			),
			'https://p65-ckdatabasews.icloud.com:443/database/1/com.apple.photos.cloud/production/shared/records/query?remapEnums=true&publicAccessAuthToken=anon%2Btoken%2F1' => array(
				'response' => array( 'code' => 200 ),
				'body'     => file_get_contents( $dir . '/cloudkit-query.json' ),
			),
			'*'           => array(
				'response' => array( 'code' => 200 ),
				'body'     => self::JPEG,
			),
		);
	}

	private function icloud_items(): array {
		$this->stub_icloud();
		$items                               = ( new JZSA_ICloud_Provider() )->fetch_album( self::ALBUM )['data']['photos'];
		$GLOBALS['jzsa_test_http_requests'] = array();
		return $items;
	}

	private function cache_album( array $items ): void {
		$GLOBALS['jzsa_test_transients'][ 'jzsa_album_' . md5( self::ALBUM ) ]        = array( 'photos' => $items );
		$GLOBALS['jzsa_test_transients'][ 'jzsa_backup_album_' . md5( self::ALBUM ) ] = array( 'photos' => $items );
	}

	public function test_sync_removes_files_of_removed_photos_and_downloads_new_ones(): void {
		$this->store( 'KEEP' );
		$this->store( 'GONE' );
		$this->stub_icloud();

		$result = JZSA_Thumbnail_Files::sync_album(
			self::ALBUM,
			array(
				'KEEP' => 'https://cvws.icloud-content.com/B/keep.jpg',
				'NEW'  => 'https://cvws.icloud-content.com/B/new.jpg',
			)
		);

		$this->assertSame( array( 'stored' => 1, 'removed' => 1, 'missing' => 0 ), $result );
		$this->assertSame( array( 'KEEP.jpg', 'NEW.jpg' ), $this->stored() );
		$this->assertSame( self::JPEG, file_get_contents( $this->dir . '/NEW.jpg' ) );
		// Only the new photo is downloaded; stored ones are not fetched again.
		$this->assertSame( array( 'https://cvws.icloud-content.com/B/new.jpg' ), $this->downloads() );
		$this->assertSame( array( array( self::PAGE_ID ) ), $this->purged_pages() );
		$this->assertSame( 2, JZSA_Thumbnail_Files::get_usage()['files'] );
	}

	public function test_sync_of_an_unchanged_album_downloads_and_purges_nothing(): void {
		$this->store( 'A' );
		$this->stub_icloud();

		$result = JZSA_Thumbnail_Files::sync_album( self::ALBUM, array( 'A' => 'https://cvws.icloud-content.com/B/a.jpg' ) );

		$this->assertSame( array( 'stored' => 0, 'removed' => 0, 'missing' => 0 ), $result );
		$this->assertSame( array(), $this->downloads() );
		$this->assertSame( array(), $this->purged_pages() );
	}

	public function test_photo_removed_in_icloud_leaves_the_disk_and_the_page_cache(): void {
		$items      = $this->icloud_items();
		$old        = $items[0];
		$old['id']  = 'OLD';
		$this->cache_album( array_merge( $items, array( $old ) ) );
		foreach ( array( 'A1', 'A2', 'OLD' ) as $id ) {
			$this->store( $id );
		}

		// A visit after the Apple links expired renews them and notices the change.
		$orchestrator = new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
		$orchestrator->resolve_media_url( self::ALBUM, 'A1', 'JPEGThumb' );
		$this->assertArrayNotHasKey( 'jzsa_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
		$this->assertCount( 1, $GLOBALS['jzsa_test_scheduled'] );

		// The background run deletes the removed photo's thumbnail and clears the page.
		$orchestrator->store_thumbnail_files( self::ALBUM );
		$this->assertSame( array( 'A1.jpg', 'A2.jpg' ), $this->stored() );
		$this->assertSame( array(), $this->downloads() );
		$this->assertContains( array( self::PAGE_ID ), $this->purged_pages() );
	}

	public function test_photo_added_in_icloud_clears_the_page_cache_and_gets_its_thumbnail(): void {
		$items = $this->icloud_items();
		$this->cache_album( array( $items[0] ) );
		$this->store( 'A1' );

		// A visit after the Apple links expired renews them and notices the new photo.
		// The cached page must be cleared, or a page cache keeps showing the old album.
		$orchestrator = new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
		$orchestrator->resolve_media_url( self::ALBUM, 'A1', 'JPEGThumb' );
		$this->assertArrayNotHasKey( 'jzsa_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
		$this->assertSame( array( array( self::PAGE_ID ) ), $this->purged_pages() );

		// The next page view loads the album again with the new photo, and the
		// background run stores its thumbnail.
		$fetch = ( new ReflectionClass( $orchestrator ) )->getMethod( 'get_cached_or_fresh_album_data' );
		$this->assertCount( 3, $fetch->invoke( $orchestrator, self::ALBUM )['data']['photos'] );
		$GLOBALS['jzsa_test_actions']       = array();
		$GLOBALS['jzsa_test_http_requests'] = array();
		$orchestrator->store_thumbnail_files( self::ALBUM );

		$this->assertSame( array( 'A1.jpg', 'A2.jpg' ), $this->stored() );
		$this->assertCount( 1, $this->downloads() );
		$this->assertSame( array( array( self::PAGE_ID ) ), $this->purged_pages() );
	}

	public function test_playground_previews_do_not_store_thumbnail_files(): void {
		$items        = $this->icloud_items();
		$orchestrator = new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
		$reflection   = new ReflectionClass( $orchestrator );
		$reflection->getProperty( 'rendering_admin_preview' )->setValue( $orchestrator, true );
		$this->store( 'A1' );

		$photos = $reflection->getMethod( 'prepare_photo_urls' )->invoke( $orchestrator, $items, 1920, 1080, 800, 600 );

		$this->assertStringNotContainsString( 'jzsa-thumbnails', $photos[0]['tile'] );
		$this->assertSame( array(), $GLOBALS['jzsa_test_scheduled'] );
	}

	public function test_sites_that_cannot_write_files_directly_are_told_so(): void {
		$GLOBALS['jzsa_test_current_user_can'] = true;
		$admin                                 = new \JZSA_Admin_Pages();
		$render                                = ( new ReflectionClass( $admin ) )->getMethod( 'render_thumbnail_files_setting' );

		ob_start();
		$render->invoke( $admin );
		$this->assertStringNotContainsString( 'This site cannot store the files', ob_get_clean() );

		$GLOBALS['wp_filesystem']               = null;
		$GLOBALS['jzsa_test_filesystem_method'] = 'ftpext';
		ob_start();
		$render->invoke( $admin );
		$html = ob_get_clean();
		unset( $GLOBALS['jzsa_test_filesystem_method'], $GLOBALS['jzsa_test_current_user_can'] );

		$this->assertStringContainsString( 'This site cannot store the files', $html );
		$GLOBALS['jzsa_test_filesystem_method'] = 'ftpext';
		$this->assertFalse( JZSA_Thumbnail_Files::can_store() );
		unset( $GLOBALS['jzsa_test_filesystem_method'] );
	}

	public function test_deactivation_leaves_no_files_folder_or_scheduled_downloads(): void {
		$this->store( 'A1' );
		file_put_contents( $this->uploads . '/jzsa-thumbnails/index.php', "<?php\n" );
		$GLOBALS['jzsa_test_scheduled'] = array(
			array( 'time' => 1, 'hook' => JZSA_Thumbnail_Files::CRON_HOOK, 'args' => array( self::ALBUM ) ),
			array( 'time' => 1, 'hook' => 'other_plugin_hook', 'args' => array() ),
		);

		JZSA_Thumbnail_Files::deactivate();

		$this->assertDirectoryDoesNotExist( $this->uploads . '/jzsa-thumbnails' );
		$this->assertSame( array( 'other_plugin_hook' ), array_column( $GLOBALS['jzsa_test_scheduled'], 'hook' ) );
		$this->assertSame( '1', $GLOBALS['jzsa_test_options'][ JZSA_Thumbnail_Files::ENABLED_OPTION ] );
	}

	/** Cache the album as iCloud has it now, optionally changed first, and renew its Apple links. */
	private function renew_links_with_cached( ?callable $change = null ): void {
		$items  = $this->icloud_items();
		$cached = array(
			'title'  => ( new JZSA_ICloud_Provider() )->fetch_album( self::ALBUM )['data']['title'],
			'photos' => $items,
		);
		$GLOBALS['jzsa_test_http_requests'] = array();
		if ( $change ) {
			$cached = $change( $cached );
		}
		$GLOBALS['jzsa_test_transients'][ 'jzsa_album_' . md5( self::ALBUM ) ]        = $cached;
		$GLOBALS['jzsa_test_transients'][ 'jzsa_backup_album_' . md5( self::ALBUM ) ] = $cached;

		( new JZSA_Shared_Albums( JZSA_PLUGIN_FILE ) )->resolve_media_url( self::ALBUM, 'A1', 'JPEGThumb' );
	}

	public function test_fixture_album_has_captions(): void {
		$this->assertNotSame( '', (string) ( $this->icloud_items()[0]['description'] ?? '' ) );
	}

	public function test_unchanged_album_keeps_its_cache(): void {
		$this->renew_links_with_cached();

		$this->assertArrayHasKey( 'jzsa_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
		$this->assertSame( array(), $this->purged_pages() );
	}

	public function test_caption_edited_in_icloud_clears_the_album_and_page_cache(): void {
		$this->renew_links_with_cached(
			static function ( $cached ) {
				$cached['photos'][0]['description'] = 'Old caption';
				return $cached;
			}
		);

		$this->assertArrayNotHasKey( 'jzsa_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
		$this->assertArrayHasKey( 'jzsa_backup_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
		$this->assertSame( array( array( self::PAGE_ID ) ), $this->purged_pages() );
	}

	public function test_album_title_edited_in_icloud_clears_the_album_cache(): void {
		$this->renew_links_with_cached(
			static function ( $cached ) {
				$cached['title'] = 'Old title';
				return $cached;
			}
		);

		$this->assertArrayNotHasKey( 'jzsa_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
	}

	public function test_captions_are_not_compared_when_apple_did_not_return_them(): void {
		$items                         = $this->icloud_items();
		$cached                        = array( 'photos' => $items );
		$cached['photos'][0]['description'] = 'Old caption';
		$GLOBALS['jzsa_test_transients'][ 'jzsa_album_' . md5( self::ALBUM ) ] = $cached;

		$orchestrator = new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
		$drop         = ( new ReflectionClass( $orchestrator ) )->getMethod( 'drop_album_cache_if_changed' );
		$this->assertFalse( $drop->invoke( $orchestrator, self::ALBUM, array( 'photos' => $items, 'title' => 'Other', 'has_captions' => false ) ) );
		$this->assertArrayHasKey( 'jzsa_album_' . md5( self::ALBUM ), $GLOBALS['jzsa_test_transients'] );
	}
}
