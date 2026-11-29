<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\TestCase;
use JZSA_Thumbnail_Files;
use JZSA_Renderer;

/**
 * Thumbnail files (iCloud thumbnails stored on the site, opt-in).
 */
class ThumbnailFilesTest extends TestCase {

    private const ALBUM = 'https://photos.icloud.com/shared/album/ABC';

    private string $uploads;

    protected function setUp(): void {
        $this->uploads                        = sys_get_temp_dir() . '/jzsa-thumbs-' . uniqid();
        $GLOBALS['jzsa_test_upload_dir']      = $this->uploads;
        $GLOBALS['jzsa_test_options']         = array();
        $GLOBALS['jzsa_test_scheduled']       = array();
        $GLOBALS['jzsa_test_actions']         = array();
        unset( $GLOBALS['jzsa_test_queried_object_id'] );
    }

    protected function tearDown(): void {
        foreach ( glob( $this->uploads . '/*/*/*' ) ?: array() as $file ) {
            unlink( $file );
        }
        foreach ( glob( $this->uploads . '/*/*' ) ?: array() as $dir ) {
            is_dir( $dir ) ? rmdir( $dir ) : unlink( $dir );
        }
        foreach ( glob( $this->uploads . '/*' ) ?: array() as $dir ) {
            rmdir( $dir );
        }
        if ( is_dir( $this->uploads ) ) {
            rmdir( $this->uploads );
        }
        unset( $GLOBALS['jzsa_test_upload_dir'], $GLOBALS['jzsa_test_scheduled'] );
    }

    private function store_file( string $id ): void {
        $dir = $this->uploads . '/jzsa-thumbnails/' . md5( self::ALBUM );
        if ( ! is_dir( $dir ) ) {
            mkdir( $dir, 0777, true );
        }
        file_put_contents( $dir . '/' . $id . '.jpg', "\xFF\xD8\xFFdata" );
    }

    public function test_on_by_default_until_turned_off(): void {
        $this->assertTrue( JZSA_Thumbnail_Files::is_enabled() );
        $GLOBALS['jzsa_test_options'][ JZSA_Thumbnail_Files::ENABLED_OPTION ] = '0';
        $this->assertFalse( JZSA_Thumbnail_Files::is_enabled() );
        $GLOBALS['jzsa_test_options'][ JZSA_Thumbnail_Files::ENABLED_OPTION ] = '1';
        $this->assertTrue( JZSA_Thumbnail_Files::is_enabled() );
    }

    public function test_size_limit_defaults_and_is_clamped(): void {
        $this->assertSame( 500, JZSA_Thumbnail_Files::get_limit_mb() );
        $this->assertSame( 10, JZSA_Thumbnail_Files::sanitize_limit_mb( '3' ) );
        $this->assertSame( 2000, JZSA_Thumbnail_Files::sanitize_limit_mb( '2000' ) );
        $this->assertSame( 100000, JZSA_Thumbnail_Files::sanitize_limit_mb( '999999999' ) );
    }

    public function test_file_names_come_only_from_safe_characters(): void {
        $this->assertSame( 'b38db3b3-7029-46ca.jpg', JZSA_Thumbnail_Files::file_name( 'b38db3b3-7029-46ca' ) );
        $this->assertSame( 'etcpasswd.jpg', JZSA_Thumbnail_Files::file_name( '../../etc/passwd' ) );
        $this->assertSame( '', JZSA_Thumbnail_Files::file_name( '../' ) );
    }

    public function test_downloads_only_from_apple_media_hosts(): void {
        $this->assertTrue( JZSA_Thumbnail_Files::is_apple_media_url( 'https://cvws.icloud-content.com/B/abc/x.jpg?o=1' ) );
        $this->assertFalse( JZSA_Thumbnail_Files::is_apple_media_url( 'http://cvws.icloud-content.com/B/abc/x.jpg' ) );
        $this->assertFalse( JZSA_Thumbnail_Files::is_apple_media_url( 'https://icloud-content.com.evil.example/x.jpg' ) );
        $this->assertFalse( JZSA_Thumbnail_Files::is_apple_media_url( 'https://cvws.icloud-content.com:8443/x.jpg' ) );
        $this->assertFalse( JZSA_Thumbnail_Files::is_apple_media_url( 'https://user@cvws.icloud-content.com/x.jpg' ) );
    }

    public function test_local_url_only_for_stored_files(): void {
        $this->assertSame( '', JZSA_Thumbnail_Files::local_url( self::ALBUM, 'P1' ) );

        $this->store_file( 'P1' );

        $this->assertSame(
            'https://site.example/wp-content/uploads/jzsa-thumbnails/' . md5( self::ALBUM ) . '/P1.jpg',
            JZSA_Thumbnail_Files::local_url( self::ALBUM, 'P1' )
        );
    }

    public function test_album_with_missing_files_asks_for_one_background_run(): void {
        JZSA_Thumbnail_Files::album_shown( self::ALBUM, true );
        JZSA_Thumbnail_Files::album_shown( self::ALBUM, true );

        $this->assertCount( 1, $GLOBALS['jzsa_test_scheduled'] );
        $this->assertSame( JZSA_Thumbnail_Files::CRON_HOOK, $GLOBALS['jzsa_test_scheduled'][0]['hook'] );
        $this->assertSame( array( self::ALBUM ), $GLOBALS['jzsa_test_scheduled'][0]['args'] );
    }

    public function test_complete_album_needs_no_background_run(): void {
        JZSA_Thumbnail_Files::album_shown( self::ALBUM, false );

        $this->assertSame( array(), $GLOBALS['jzsa_test_scheduled'] );
    }

    public function test_usage_sums_the_albums(): void {
        $GLOBALS['jzsa_test_options'][ JZSA_Thumbnail_Files::INDEX_OPTION ] = array(
            md5( 'a' ) => array( 'album' => 'a', 'used' => 1, 'bytes' => 1000, 'files' => 2 ),
            md5( 'b' ) => array( 'album' => 'b', 'used' => 2, 'bytes' => 500, 'files' => 1 ),
            'broken'   => 'x',
        );

        $usage = JZSA_Thumbnail_Files::get_usage();

        $this->assertSame( 1500, $usage['bytes'] );
        $this->assertSame( 3, $usage['files'] );
        $this->assertSame( 2, $usage['albums'] );
        $this->assertSame( 500 * 1048576, $usage['limit'] );
    }

    public function test_gallery_preloads_its_first_stored_thumbnails(): void {
        $photos = array();
        for ( $i = 1; $i <= 14; $i++ ) {
            $photos[] = array( 'full' => 'f', 'preview' => 'p', 'tile' => 'https://site.example/t' . $i . '.jpg', 'tile_fallback' => 'stable' );
        }

        $html = ( new JZSA_Renderer() )->render( array( 'mode' => 'gallery', 'photos' => $photos ) );

        $this->assertSame( 12, substr_count( $html, '<link rel="preload" as="image"' ) );
        $this->assertStringContainsString( 'href="https://site.example/t1.jpg"', $html );
        $this->assertStringNotContainsString( 'href="https://site.example/t13.jpg"', $html );
    }

    public function test_shuffled_gallery_and_icloud_tiles_without_files_preload_nothing(): void {
        $stored = array( array( 'full' => 'f', 'tile' => 'https://site.example/t.jpg', 'tile_fallback' => 'stable' ) );
        $remote = array( array( 'full' => 'f', 'tile' => 'https://site.example/?jzsa_media=1' ) );

        $this->assertStringNotContainsString( 'rel="preload"', ( new JZSA_Renderer() )->render( array( 'mode' => 'gallery', 'order' => 'shuffle', 'photos' => $stored ) ) );
        $this->assertStringNotContainsString( 'rel="preload"', ( new JZSA_Renderer() )->render( array( 'mode' => 'gallery', 'photos' => $remote ) ) );
    }

    public function test_pages_showing_an_album_are_remembered_once(): void {
        $GLOBALS['jzsa_test_queried_object_id'] = 42;
        JZSA_Thumbnail_Files::album_shown( self::ALBUM, false );
        JZSA_Thumbnail_Files::album_shown( self::ALBUM, false );
        $GLOBALS['jzsa_test_queried_object_id'] = 7;
        JZSA_Thumbnail_Files::album_shown( self::ALBUM, false );

        $this->assertSame( array( md5( self::ALBUM ) => array( 42, 7 ) ), $GLOBALS['jzsa_test_options'][ JZSA_Thumbnail_Files::PAGES_OPTION ] );
    }

    public function test_purge_clears_only_the_pages_of_the_changed_albums(): void {
        $GLOBALS['jzsa_test_options'][ JZSA_Thumbnail_Files::PAGES_OPTION ] = array(
            md5( 'a' ) => array( 1, 2 ),
            md5( 'b' ) => array( 2, 3 ),
        );

        $this->assertSame( array( 1, 2 ), JZSA_Thumbnail_Files::purge_pages( array( md5( 'a' ) ) ) );
        $hooks = array_column( $GLOBALS['jzsa_test_actions'], 0 );
        $this->assertContains( 'litespeed_purge_post', $hooks );
        $this->assertContains( 'wpfc_clear_post_cache_by_id', $hooks );
        $this->assertSame( array( 'jzsa_thumbnail_files_changed', array( array( 1, 2 ) ) ), end( $GLOBALS['jzsa_test_actions'] ) );

        $this->assertSame( array( 1, 2, 3 ), JZSA_Thumbnail_Files::purge_pages() );
    }

    public function test_nothing_to_purge_fires_nothing(): void {
        $this->assertSame( array(), JZSA_Thumbnail_Files::purge_pages() );
        $this->assertSame( array(), $GLOBALS['jzsa_test_actions'] );
    }
}
