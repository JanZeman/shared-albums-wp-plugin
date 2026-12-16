<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

use PHPUnit\Framework\TestCase;
use ReflectionClass;
use JZSA_Shared_Albums;

class OrchestratorMediaAjaxFakeProvider {
    public int $fetch_calls = 0;
    public array $album_result;
    public $fetch_callback;

    public function __construct() {
        $this->album_result = array(
            'success'       => true,
            'is_deprecated' => false,
            'data'          => array(
                'title'  => 'Fresh Album',
                'photos' => array(
                    array( 'url' => 'https://lh3.googleusercontent.com/one', 'id' => 'ONE' ),
                    array( 'url' => 'https://lh3.googleusercontent.com/two', 'id' => 'TWO' ),
                ),
            ),
        );
    }

    public function fetch_album( string $url ): array {
        $this->fetch_calls++;
        if ( is_callable( $this->fetch_callback ) ) {
            return call_user_func( $this->fetch_callback, $url );
        }
        return $this->album_result;
    }

    public function extract_individual_photo_meta( string $html ): array {
        return array(
            'camera_make' => 'Canon',
            'camera_model' => 'R5',
            'aperture' => 'f/2.8',
        );
    }

    public function extract_individual_photo_media_urls( string $html ): array {
        return array( 'image' => 'https://lh3.googleusercontent.com/from-html=s0' );
    }

    public function format_camera_display_name( string $make, string $model ): string {
        return trim( $make . ' ' . $model );
    }
}

/**
 * Tests media-related helper and AJAX guardrail behavior.
 */
class OrchestratorMediaAjaxTest extends TestCase {

    private JZSA_Shared_Albums $orchestrator;
    private ReflectionClass $reflection;
    private OrchestratorMediaAjaxFakeProvider $provider;

    protected function setUp(): void {
        $this->orchestrator = new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
        $this->reflection   = new ReflectionClass( $this->orchestrator );
        $this->provider     = new OrchestratorMediaAjaxFakeProvider();
        $this->reflection->getProperty( 'provider' )->setValue( $this->orchestrator, $this->provider );

        $_POST = array();
        $GLOBALS['jzsa_test_nonce_valid']    = true;
		unset( $GLOBALS['jzsa_test_nonce_actions'] );
	        $GLOBALS['jzsa_test_transients']     = array();
	        $GLOBALS['jzsa_test_options']        = array();
	        $GLOBALS['jzsa_test_filters']        = array();
	        $GLOBALS['jzsa_test_http_responses'] = array();
	        $GLOBALS['jzsa_test_http_requests']  = array();
    }

    protected function tearDown(): void {
        $_POST = array();
        $GLOBALS['jzsa_test_nonce_valid'] = true;
		unset( $GLOBALS['jzsa_test_nonce_actions'] );
    }

    private function invoke( string $method, mixed ...$args ): mixed {
        return $this->reflection->getMethod( $method )->invoke( $this->orchestrator, ...$args );
    }

    private function callAjax( string $method ): \JZSA_Test_JSON_Response {
        try {
            $this->orchestrator->$method();
        } catch ( \JZSA_Test_JSON_Response $response ) {
            return $response;
        }

        $this->fail( 'Expected ' . $method . ' to send a JSON response.' );
    }

    private function response( int $code, string $body = '', array $headers = array() ): array {
        return array(
            'response' => array( 'code' => $code ),
            'body'     => $body,
            'headers'  => $headers,
        );
    }

    /**
     * Mark an album as rendered by this site: its long-lived backup is cached.
     */
    private function rememberAlbum( string $album_url ): void {
        $GLOBALS['jzsa_test_transients'][ $this->invoke( 'get_backup_cache_key', $album_url ) ] = array( 'photos' => array() );
    }

    private function renderAlbumAndGetAccessToken( string $album_url ): string {
        $html = $this->orchestrator->handle_shortcode( array(
            'link' => $album_url,
            'mode' => 'slider',
        ) );

        $this->assertIsString( $html );
        $this->assertSame( 1, preg_match( '/data-album-access-token="([^"]+)"/', $html, $matches ) );

        // Simulate transient expiration or eviction after the cached page was rendered.
        $GLOBALS['jzsa_test_transients'] = array();
        return $matches[1];
    }

    /**
     * Use a test orchestrator whose lock wait yields to another Fiber.
     */
    private function useFiberAwareOrchestrator(): void {
        if ( ! class_exists( \Fiber::class ) ) {
            $this->markTestSkipped( 'Concurrent refresh behavior requires PHP 8.1 Fibers in the test runtime.' );
        }

        $this->orchestrator = new class( JZSA_PLUGIN_FILE ) extends JZSA_Shared_Albums {
            protected function pause_for_album_refresh_wait() {
                \Fiber::suspend();
            }
        };
        $this->reflection = new ReflectionClass( JZSA_Shared_Albums::class );
        $this->reflection->getProperty( 'provider' )->setValue( $this->orchestrator, $this->provider );
    }

    /**
     * Build the same valid refresh request for an album.
     */
    private function setRefreshRequest( string $album_url ): void {
        $_POST = array(
            'nonce'     => 'ok',
            'album_url' => $album_url,
        );
    }

    /**
     * Reproduce the pre-token frontend request contract from 3.0.32.
     *
     * @param string $method    AJAX handler method.
     * @param string $album_url Album URL.
     * @param string $nonce     Action-specific nonce.
     */
    private function setLegacyAjaxRequest( string $method, string $album_url, string $nonce = 'legacy-valid-nonce' ): void {
        if ( 'handle_fetch_album_chunk' === $method ) {
            $_POST = array(
                'action'                   => 'jzsa_fetch_album_chunk',
                'nonce'                    => $nonce,
                'album_url'                => $album_url,
                'offset'                   => '0',
                'count'                    => '1',
                'limit'                    => '10',
                'show_videos'              => 'true',
                'source_width'             => '800',
                'source_height'            => '600',
                'fullscreen_source_width'  => '1920',
                'fullscreen_source_height' => '1440',
                'shuffle_seed'             => '0',
                'order'                    => '',
            );
            return;
        }

        $_POST = array(
            'action'        => 'jzsa_refresh_urls',
            'nonce'         => $nonce,
            'album_url'     => $album_url,
            'force_refresh' => '0',
        );
    }

    /**
     * Run two overlapping refresh requests against one fake provider call.
     *
     * @return array{0: JZSA_Test_JSON_Response, 1: JZSA_Test_JSON_Response}
     */
    private function runConcurrentRefreshRequests( string $album_url ): array {
        $owner_response  = null;
        $waiter_response = null;
        $owner = new \Fiber( function () use ( &$owner_response ) {
            $owner_response = $this->callAjax( 'handle_refresh_urls' );
        } );
        $waiter = new \Fiber( function () use ( &$waiter_response ) {
            $waiter_response = $this->callAjax( 'handle_refresh_urls' );
        } );

        $this->setRefreshRequest( $album_url );
        $owner->start();
        $waiter->start();
        $this->assertTrue( $waiter->isSuspended(), 'The second request should wait only for the in-flight provider call.' );

        $owner->resume();
        $waiter->resume();

        $this->assertTrue( $owner->isTerminated() );
        $this->assertTrue( $waiter->isTerminated() );
        return array( $owner_response, $waiter_response );
    }

    public function test_build_photo_page_url_requires_share_key_and_encodes_media_id(): void {
        $url = $this->invoke(
            'build_photo_page_url',
            'https://photos.google.com/share/AF1QipAlbum?key=abc123',
            'photo id/with spaces'
        );

        $this->assertSame( 'https://photos.google.com/share/AF1QipAlbum/photo/photo%20id%2Fwith%20spaces?key=abc123', $url );
        $this->assertSame( '', $this->invoke( 'build_photo_page_url', 'https://photos.google.com/share/AF1QipAlbum', 'PHOTO' ) );
    }

    public function test_parse_content_disposition_filename_supports_utf8_and_strips_controls(): void {
        $filename = $this->invoke( 'parse_content_disposition_filename', "attachment; filename*=UTF-8''Summer%20%C3%B8%20Album.jpg" );
        $plain    = $this->invoke( 'parse_content_disposition_filename', "attachment; filename=\"bad\x01name.jpg\"" );

        $this->assertSame( 'Summer ø Album.jpg', $filename );
        $this->assertSame( 'badname.jpg', $plain );
    }

    public function test_normalize_media_url_for_filename_decodes_google_escapes(): void {
        $photo = $this->invoke( 'normalize_media_url_for_filename', 'https:\/\/lh3.googleusercontent.com\/abc\\u003dw800-h600\\u0026x=1', 'photo' );
        $video = $this->invoke( 'normalize_media_url_for_filename', 'https:\/\/lh3.googleusercontent.com\/video\\u003ddv', 'video' );

        $this->assertSame( 'https://lh3.googleusercontent.com/abc=d', $photo );
        $this->assertSame( 'https://lh3.googleusercontent.com/video=dv', $video );
    }

    public function test_filter_public_photo_meta_returns_empty_array_for_non_array_input(): void {
        $this->assertSame( array(), $this->invoke( 'filter_public_photo_meta', false ) );
        $this->assertSame( array(), $this->invoke( 'filter_public_photo_meta', null ) );
        $this->assertSame( array(), $this->invoke( 'filter_public_photo_meta', 'not-an-array' ) );
    }

    public function test_filter_public_photo_meta_removes_internal_flags_and_rebuilds_camera_name(): void {
        $meta = $this->invoke(
            'filter_public_photo_meta',
            array(
                '_fetched_exif' => true,
                '_fetched_filename' => true,
                'camera_make' => 'Nikon',
                'camera_model' => 'Z8',
                'filename' => 'photo.jpg',
            )
        );

        $this->assertArrayNotHasKey( '_fetched_exif', $meta );
        $this->assertArrayNotHasKey( '_fetched_filename', $meta );
        $this->assertSame( 'Nikon Z8', $meta['camera'] );
        $this->assertSame( 'photo.jpg', $meta['filename'] );
    }

    public function test_fetch_photo_meta_rejects_invalid_nonce_before_http_request(): void {
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $_POST = array( 'nonce' => 'bad' );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Invalid nonce', $response->data );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
    }

    public function test_fetch_photo_meta_cache_hit_returns_public_meta_without_http_request(): void {
        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
	        $cache_key = $this->invoke( 'get_photo_meta_cache_key', $photo_url );
	        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
	            '_fetched_exif' => true,
	            '_fetched_filename' => true,
	            'camera_make' => 'Sony',
	            'camera_model' => 'A7',
	            'aperture' => 'f/2',
	            'shutter' => '1/100',
	            'focal' => '35 mm',
	            'iso' => '100',
	            'filename' => 'sony.jpg',
	        );
        $_POST = array(
            'nonce' => 'ok',
            'photo_url' => $photo_url,
            'need_exif' => 'true',
            'need_filename' => 'true',
        );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertTrue( $response->success );
        $this->assertSame( 'Sony A7', $response->data['camera'] );
        $this->assertSame( 'sony.jpg', $response->data['filename'] );
	        $this->assertArrayNotHasKey( '_fetched_exif', $response->data );
	        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
	    }

	    public function test_fetch_photo_meta_rejects_missing_and_invalid_photo_url_before_http_request(): void {
	        $_POST = array( 'nonce' => 'ok' );
	        $missing = $this->callAjax( 'handle_fetch_photo_meta' );

	        $_POST = array(
	            'nonce' => 'ok',
	            'photo_url' => 'https://example.com/share/not-google/photo/PHOTO1',
	        );
	        $invalid = $this->callAjax( 'handle_fetch_photo_meta' );

	        $this->assertFalse( $missing->success );
	        $this->assertSame( 'Missing photo URL', $missing->data );
	        $this->assertFalse( $invalid->success );
	        $this->assertSame( 'Invalid photo URL', $invalid->data );
	        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
	    }

	    public function test_fetch_photo_meta_rejects_non_google_hosts_before_http_request(): void {
	        $urls = array(
	            'http://127.0.0.1:8901/photos.google.com/share/test',
	            'https://127.0.0.1/photos.google.com/share/test',
	            'https://evil.example/?photos.google.com/share/test',
	            'https://photos.google.com.evil.example/share/test',
	            'https://photos.google.com@127.0.0.1/share/test',
	            'https://user:pass@photos.google.com/share/test',
	            'https://photos.google.com:8443/share/test',
	            'http://photos.google.com/share/test',
	            'https://photos.google.com/u/0/photos.google.com/share/test',
	        );

	        foreach ( $urls as $url ) {
	            $_POST = array(
	                'nonce'     => 'ok',
	                'photo_url' => $url,
	            );
	            $response = $this->callAjax( 'handle_fetch_photo_meta' );

	            $this->assertFalse( $response->success, $url );
	            $this->assertSame( 'Invalid photo URL', $response->data, $url );
	        }
	        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
	    }

	    public function test_fetch_photo_meta_uses_safe_http_request(): void {
	        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
	        $GLOBALS['jzsa_test_http_responses'][ $photo_url ] = $this->response( 200, '<html>photo page</html>' );
	        $_POST = array(
	            'nonce'         => 'ok',
	            'photo_url'     => $photo_url,
	            'need_filename' => 'false',
	        );

	        $response = $this->callAjax( 'handle_fetch_photo_meta' );

	        $this->assertTrue( $response->success );
	        $this->assertCount( 1, $GLOBALS['jzsa_test_http_requests'] );
	        $this->assertSame( $photo_url, $GLOBALS['jzsa_test_http_requests'][0]['url'] );
	        $this->assertTrue( $GLOBALS['jzsa_test_http_requests'][0]['args']['reject_unsafe_urls'] );
	    }

	    public function test_fetch_photo_meta_fetches_exif_description_and_caches_result(): void {
	        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
	        $GLOBALS['jzsa_test_http_responses'][ $photo_url ] = $this->response( 200, '<html>photo page</html>' );
	        $_POST = array(
	            'nonce' => 'ok',
	            'photo_url' => $photo_url,
	            'need_exif' => 'true',
	            'need_description' => 'true',
	            'need_filename' => 'false',
	        );

	        $response = $this->callAjax( 'handle_fetch_photo_meta' );
	        $cached = $GLOBALS['jzsa_test_transients'][ $this->invoke( 'get_photo_meta_cache_key', $photo_url ) ];

	        $this->assertTrue( $response->success );
	        $this->assertSame( 'Canon R5', $response->data['camera'] );
	        $this->assertSame( 'f/2.8', $response->data['aperture'] );
	        $this->assertArrayNotHasKey( '_fetched_exif', $response->data );
	        $this->assertTrue( $cached['_fetched_exif'] );
	        $this->assertTrue( $cached['_fetched_description'] );
	        $this->assertCount( 1, $GLOBALS['jzsa_test_http_requests'] );
	    }

	    public function test_fetch_photo_meta_empty_response_returns_error_without_caching(): void {
	        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
	        $GLOBALS['jzsa_test_http_responses'][ $photo_url ] = $this->response( 200, '' );
	        $_POST = array(
	            'nonce' => 'ok',
	            'photo_url' => $photo_url,
	            'need_exif' => 'true',
	            'need_filename' => 'false',
	        );

	        $response = $this->callAjax( 'handle_fetch_photo_meta' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 'Empty response', $response->data );
	        $this->assertArrayNotHasKey( $this->invoke( 'get_photo_meta_cache_key', $photo_url ), $GLOBALS['jzsa_test_transients'] );
	    }

    public function test_fetch_photo_meta_wp_error_returns_fetch_failed_without_caching(): void {
        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
        $GLOBALS['jzsa_test_http_responses'][ $photo_url ] = new \WP_Error( 'timeout', 'Connection timed out' );
        $_POST = array(
            'nonce' => 'ok',
            'photo_url' => $photo_url,
            'need_exif' => 'true',
            'need_filename' => 'false',
        );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Fetch failed', $response->data );
        $this->assertArrayNotHasKey( $this->invoke( 'get_photo_meta_cache_key', $photo_url ), $GLOBALS['jzsa_test_transients'] );
    }

	    public function test_fetch_photo_meta_refetches_partial_exif_cache_entries(): void {
	        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
	        $cache_key = $this->invoke( 'get_photo_meta_cache_key', $photo_url );
	        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
	            '_fetched_exif' => true,
	            'camera_make' => 'Old',
	            'camera_model' => 'Camera',
	        );
	        $GLOBALS['jzsa_test_http_responses'][ $photo_url ] = $this->response( 200, '<html>fresh photo page</html>' );
	        $_POST = array(
	            'nonce' => 'ok',
	            'photo_url' => $photo_url,
	            'need_exif' => 'true',
	            'need_filename' => 'false',
	        );

	        $response = $this->callAjax( 'handle_fetch_photo_meta' );

	        $this->assertTrue( $response->success );
	        $this->assertSame( 'Canon R5', $response->data['camera'] );
	        $this->assertSame( 'Canon', $GLOBALS['jzsa_test_transients'][ $cache_key ]['camera_make'] );
	        $this->assertCount( 1, $GLOBALS['jzsa_test_http_requests'] );
	    }

    public function test_fetch_photo_meta_refetches_camera_string_only_entry_without_make_model(): void {
        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
        $cache_key = $this->invoke( 'get_photo_meta_cache_key', $photo_url );
        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
            '_fetched_exif' => true,
            'camera'        => 'Old Canon',
            // Intentionally missing camera_make and camera_model keys
        );
        $GLOBALS['jzsa_test_http_responses'][ $photo_url ] = $this->response( 200, '<html>fresh photo page</html>' );
        $_POST = array(
            'nonce'         => 'ok',
            'photo_url'     => $photo_url,
            'need_exif'     => 'true',
            'need_filename' => 'false',
        );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertTrue( $response->success );
        $this->assertSame( 'Canon R5', $response->data['camera'] );
        $this->assertCount( 1, $GLOBALS['jzsa_test_http_requests'] );
    }

    public function test_fetch_photo_meta_uses_legacy_exif_data_without_state_flags(): void {
        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
        $cache_key = $this->invoke( 'get_photo_meta_cache_key', $photo_url );
        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
            'camera'   => 'Legacy Camera',
            'aperture' => 'f/4',
            'shutter'  => '1/100',
            'focal'    => '35mm',
            'iso'      => 'ISO800',
            // Intentionally no _fetched_exif key
        );
        $_POST = array(
            'nonce'         => 'ok',
            'photo_url'     => $photo_url,
            'need_exif'     => 'true',
            'need_filename' => 'false',
        );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertTrue( $response->success );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
        $this->assertSame( 'f/4', $response->data['aperture'] );
    }

    public function test_fetch_photo_meta_uses_legacy_description_without_state_flag(): void {
        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
        $cache_key = $this->invoke( 'get_photo_meta_cache_key', $photo_url );
        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
            'description' => 'A caption for this photo',
            // Intentionally no _fetched_description key
        );
        $_POST = array(
            'nonce'            => 'ok',
            'photo_url'        => $photo_url,
            'need_exif'        => 'false',
            'need_description' => 'true',
            'need_filename'    => 'false',
        );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertTrue( $response->success );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
        $this->assertSame( 'A caption for this photo', $response->data['description'] );
    }

    public function test_fetch_photo_meta_uses_legacy_filename_without_state_flag(): void {
        $photo_url = 'https://photos.google.com/share/AF1QipAlbum/photo/PHOTO1?key=abc';
        $cache_key = $this->invoke( 'get_photo_meta_cache_key', $photo_url );
        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
            'filename' => 'portrait.jpg',
            // Intentionally no _fetched_filename key
        );
        $_POST = array(
            'nonce'         => 'ok',
            'photo_url'     => $photo_url,
            'need_exif'     => 'false',
            'need_filename' => 'true',
        );

        $response = $this->callAjax( 'handle_fetch_photo_meta' );

        $this->assertTrue( $response->success );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
        $this->assertSame( 'portrait.jpg', $response->data['filename'] );
    }

    public function test_fetch_album_chunk_rejects_invalid_nonce(): void {
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $_POST = array( 'nonce' => 'bad', 'album_url' => 'https://photos.google.com/share/x' );

        $response = $this->callAjax( 'handle_fetch_album_chunk' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Invalid nonce', $response->data );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
    }

    public function test_fetch_album_chunk_rejects_missing_album_url(): void {
        $_POST = array( 'nonce' => 'ok' );

        $response = $this->callAjax( 'handle_fetch_album_chunk' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Missing album URL', $response->data );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
    }

    public function test_fetch_album_chunk_uses_cached_album_and_returns_offset_payload(): void {
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $cache_key = $this->invoke( 'get_cache_key', $album_url );
        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
            'title' => 'Cached',
            'is_deprecated' => false,
            'photos' => array(
                array( 'url' => 'https://lh3.googleusercontent.com/one', 'id' => 'ONE' ),
                array( 'url' => 'https://lh3.googleusercontent.com/two', 'id' => 'TWO' ),
                array( 'url' => 'https://lh3.googleusercontent.com/three', 'id' => 'THREE' ),
            ),
        );
        $_POST = array(
            'nonce' => 'ok',
            'album_url' => $album_url,
            'offset' => '1',
            'count' => '1',
            'limit' => '3',
            'show_videos' => 'true',
            'source_width' => '800',
            'source_height' => '600',
            'fullscreen_source_width' => '1920',
            'fullscreen_source_height' => '1440',
        );

        $response = $this->callAjax( 'handle_fetch_album_chunk' );

        $this->assertTrue( $response->success );
        $this->assertSame( 1, $response->data['offset'] );
        $this->assertSame( 3, $response->data['total_count'] );
        $this->assertCount( 1, $response->data['photos'] );
	        $this->assertSame( 'TWO', $response->data['photos'][0]['id'] );
	        $this->assertSame( 1, $response->data['photos'][0]['globalIndex'] );
	        $this->assertSame( 0, $this->provider->fetch_calls );
	    }

	    public function test_fetch_album_chunk_with_shuffle_seed_continues_one_order_across_chunks(): void {
	        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
	        $cache_key = $this->invoke( 'get_cache_key', $album_url );
	        $photos    = array();
	        for ( $i = 0; $i < 30; $i++ ) {
	            $photos[] = array( 'url' => 'https://lh3.googleusercontent.com/p' . $i, 'id' => 'ID' . $i );
	        }
	        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
	            'title'         => 'Cached',
	            'is_deprecated' => false,
	            'photos'        => $photos,
	        );

	        $ids = array();
	        foreach ( array( 0, 10, 20 ) as $offset ) {
	            $_POST = array(
	                'nonce'        => 'ok',
	                'album_url'    => $album_url,
	                'offset'       => (string) $offset,
	                'count'        => '10',
	                'limit'        => '30',
	                'show_videos'  => 'true',
	                'shuffle_seed' => '424242',
	            );
	            $response = $this->callAjax( 'handle_fetch_album_chunk' );
	            $this->assertTrue( $response->success );
	            foreach ( $response->data['photos'] as $index => $photo ) {
	                $this->assertSame( $offset + $index, $photo['globalIndex'] );
	                $ids[] = $photo['id'];
	            }
	        }

	        $expected = array_column( \JZSA_Shared_Albums::seeded_shuffle( $photos, 424242 ), 'id' );
	        $this->assertSame( $expected, $ids );
	        $this->assertCount( 30, array_unique( $ids ) );
	        $this->assertNotSame( array_column( $photos, 'id' ), $ids );
	    }

	    public function test_fetch_album_chunk_with_date_order_continues_one_order_across_chunks(): void {
	        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
	        $cache_key = $this->invoke( 'get_cache_key', $album_url );
	        // Album order is newest first; three photos have no date.
	        $photos = array();
	        for ( $i = 0; $i < 12; $i++ ) {
	            $photo = array( 'url' => 'https://lh3.googleusercontent.com/p' . $i, 'id' => 'ID' . $i );
	            if ( $i < 9 ) {
	                $photo['timestamp'] = 1700000000000 - $i * 1000;
	            }
	            $photos[] = $photo;
	        }
	        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
	            'title'         => 'Cached',
	            'is_deprecated' => false,
	            'photos'        => $photos,
	        );

	        foreach ( array( 'oldest', 'newest' ) as $order ) {
	            $ids = array();
	            foreach ( array( 0, 5, 10 ) as $offset ) {
	                $_POST = array(
	                    'nonce'       => 'ok',
	                    'album_url'   => $album_url,
	                    'offset'      => (string) $offset,
	                    'count'       => '5',
	                    'limit'       => '12',
	                    'show_videos' => 'true',
	                    'order'       => $order,
	                );
	                $response = $this->callAjax( 'handle_fetch_album_chunk' );
	                $this->assertTrue( $response->success );
	                foreach ( $response->data['photos'] as $index => $photo ) {
	                    $this->assertSame( $offset + $index, $photo['globalIndex'] );
	                    $ids[] = $photo['id'];
	                }
	            }
	            $expected = array_column( \JZSA_Shared_Albums::sort_by_date( $photos, $order ), 'id' );
	            $this->assertSame( $expected, $ids, $order );
	            $this->assertSame( 'oldest' === $order ? 'ID8' : 'ID0', $ids[0], $order );
	            $this->assertSame( array( 'ID9', 'ID10', 'ID11' ), array_slice( $ids, -3 ), 'Photos without a date come last' );
	        }
	    }

	    public function test_fetch_album_chunk_fetches_cache_miss_and_clamps_negative_offset(): void {
	        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
	        $_POST = array(
	            'nonce' => 'ok',
	            'album_url' => $album_url,
	            'offset' => '-10',
	            'count' => '1',
	            'limit' => '2',
	            'show_videos' => 'true',
	        );

	        $response = $this->callAjax( 'handle_fetch_album_chunk' );

	        $this->assertTrue( $response->success );
	        $this->assertSame( 0, $response->data['offset'] );
	        $this->assertSame( 2, $response->data['total_count'] );
	        $this->assertSame( 'ONE', $response->data['photos'][0]['id'] );
	        $this->assertSame( 1, $this->provider->fetch_calls );
	        $this->assertArrayHasKey( $this->invoke( 'get_cache_key', $album_url ), $GLOBALS['jzsa_test_transients'] );
	    }

	    public function test_fetch_album_chunk_returns_unable_to_load_when_success_but_empty_photos(): void {
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
        $this->provider->album_result = array(
            'success'       => true,
            'is_deprecated' => false,
            'data'          => array(
                'title'  => 'Empty Album',
                'photos' => array(),
            ),
        );
        $_POST = array(
            'nonce'     => 'ok',
            'album_url' => $album_url,
        );

        $response = $this->callAjax( 'handle_fetch_album_chunk' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Unable to load album', $response->data );
    }

    public function test_fetch_album_chunk_returns_provider_error_without_cache(): void {
	        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
	        $this->provider->album_result = array(
	            'success' => false,
	            'error' => 'Album unavailable',
	        );
	        $_POST = array(
	            'nonce' => 'ok',
	            'album_url' => $album_url,
	        );

	        $response = $this->callAjax( 'handle_fetch_album_chunk' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 'Album unavailable', $response->data );
	        $this->assertSame( 1, $this->provider->fetch_calls );
	        $this->assertArrayNotHasKey( $this->invoke( 'get_cache_key', $album_url ), $GLOBALS['jzsa_test_transients'] );
	    }

    public function test_legacy_frontend_requests_recover_after_upgrade_and_album_cache_eviction(): void {
        $album_url = 'https://photos.google.com/share/AF1QipLegacy?key=abc';

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            $GLOBALS['jzsa_test_transients'] = array();
            $GLOBALS['jzsa_test_options']    = array();
            $this->provider->fetch_calls     = 0;
            $this->setLegacyAjaxRequest( $method, $album_url );
            $this->assertArrayNotHasKey( 'album_access_token', $_POST, '3.0.32 did not send an album access token.' );

            $response = $this->callAjax( $method );

            $this->assertTrue( $response->success, $method . ' should accept a valid legacy nonce without album cache data.' );
            $this->assertSame( 1, $this->provider->fetch_calls );
        }
    }

    public function test_fetch_album_chunk_accepts_a_valid_nonce_with_only_backup_cache_present(): void {
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
        $this->assertArrayNotHasKey( $this->invoke( 'get_cache_key', $album_url ), $GLOBALS['jzsa_test_transients'] );
        $_POST = array(
            'nonce'     => 'ok',
            'album_url' => $album_url,
        );

        $response = $this->callAjax( 'handle_fetch_album_chunk' );

        $this->assertTrue( $response->success );
        $this->assertSame( 1, $this->provider->fetch_calls );
    }

    public function test_fetch_album_chunk_recovers_after_album_transients_are_evicted(): void {
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $access_token = $this->renderAlbumAndGetAccessToken( $album_url );
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $_POST = array(
            'nonce'              => 'expired-page-cache-nonce',
            'album_url'          => $album_url,
            'album_access_token' => $access_token,
            'offset'             => '0',
            'count'              => '1',
        );

        $response = $this->callAjax( 'handle_fetch_album_chunk' );

        $this->assertTrue( $response->success );
        $this->assertSame( 'ONE', $response->data['photos'][0]['id'] );
        $this->assertSame( 2, $this->provider->fetch_calls );
    }

    public function test_refresh_urls_recovers_after_album_transients_are_evicted(): void {
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $access_token = $this->renderAlbumAndGetAccessToken( $album_url );
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $_POST = array(
            'nonce'              => 'expired-page-cache-nonce',
            'album_url'          => $album_url,
            'album_access_token' => $access_token,
        );

        $response = $this->callAjax( 'handle_refresh_urls' );

        $this->assertTrue( $response->success );
        $this->assertCount( 2, $response->data['photos'] );
        $this->assertSame( 2, $this->provider->fetch_calls );
    }

    public function test_token_for_another_album_does_not_authorize_either_ajax_endpoint(): void {
        $rendered_album = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $access_token = $this->renderAlbumAndGetAccessToken( $rendered_album );
        $other_album = 'https://photos.google.com/share/AF1QipStranger?key=xyz';
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $this->provider->fetch_calls = 0;

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            $GLOBALS['jzsa_test_transients'] = array();
            $this->provider->fetch_calls     = 0;
            $this->setLegacyAjaxRequest( $method, $other_album, 'expired' );
            $_POST['album_access_token'] = $access_token;

            $response = $this->callAjax( $method );

            $this->assertFalse( $response->success );
            $this->assertSame( 'Invalid nonce', $response->data );
            $this->assertSame( 0, $this->provider->fetch_calls );
        }
    }

    public function test_album_access_after_eviction_for_both_providers(): void {
        $this->reflection->getProperty( 'icloud_provider' )->setValue( $this->orchestrator, $this->provider );
        foreach ( array( 'https://photos.google.com/share/album?key=abc', 'https://photos.icloud.com/shared/album/0example' ) as $url ) {
            foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
                $GLOBALS['jzsa_test_transients'] = array();
                $GLOBALS['jzsa_test_nonce_valid'] = false;
                $_POST = array( 'album_url' => $url, 'album_access_token' => 'invalid' );
                $this->assertFalse( $this->callAjax( $method )->success );
                $_POST['album_access_token'] = $this->invoke( 'create_album_access_token', $url );
                $this->assertTrue( $this->callAjax( $method )->success );
            }
        }
    }

    public function test_old_cached_page_without_token_still_requires_a_valid_nonce(): void {
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $album_url = 'https://photos.google.com/share/album?key=abc';

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            $this->setLegacyAjaxRequest( $method, $album_url, 'expired' );
            $response = $this->callAjax( $method );
            $this->assertFalse( $response->success );
            $this->assertSame( 'Invalid nonce', $response->data );
        }
        $this->assertSame( 0, $this->provider->fetch_calls );
    }

    public function test_missing_or_invalid_nonce_without_a_valid_token_is_rejected_by_both_endpoints(): void {
        $album_url = 'https://photos.google.com/share/AF1QipNoAuthorization?key=abc';
        $GLOBALS['jzsa_test_nonce_valid'] = false;

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            foreach ( array( 'missing', 'invalid' ) as $nonce_state ) {
                $this->setLegacyAjaxRequest( $method, $album_url, 'invalid' );
                if ( 'missing' === $nonce_state ) {
                    unset( $_POST['nonce'] );
                }
                $response = $this->callAjax( $method );

                $this->assertFalse( $response->success );
                $this->assertSame( 'Invalid nonce', $response->data );
            }
        }
        $this->assertSame( 0, $this->provider->fetch_calls );
    }

    public function test_album_cache_presence_does_not_authorize_either_ajax_endpoint(): void {
        $album_url = 'https://photos.google.com/share/AF1QipCached?key=abc';
        $GLOBALS['jzsa_test_nonce_valid'] = false;

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            $this->rememberAlbum( $album_url );
            $this->setLegacyAjaxRequest( $method, $album_url, 'expired' );
            $response = $this->callAjax( $method );

            $this->assertFalse( $response->success );
            $this->assertSame( 'Invalid nonce', $response->data );
            $this->assertSame( 0, $this->provider->fetch_calls );
        }
    }

    public function test_valid_nonce_authorizes_both_endpoints_even_with_an_invalid_token(): void {
        $album_url = 'https://photos.google.com/share/AF1QipNonce?key=abc';

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            $GLOBALS['jzsa_test_transients'] = array();
            $GLOBALS['jzsa_test_options']    = array();
            $this->provider->fetch_calls     = 0;
            $this->setLegacyAjaxRequest( $method, $album_url );
            $_POST['album_access_token'] = 'tampered-token';

            $response = $this->callAjax( $method );

            $this->assertTrue( $response->success );
            $this->assertSame( 1, $this->provider->fetch_calls );
        }
    }

    public function test_unrelated_action_nonce_does_not_authorize_album_requests(): void {
        $album_url = 'https://photos.google.com/share/AF1QipWrongNonce?key=abc';
        $GLOBALS['jzsa_test_nonce_actions'] = array( 'legacy-valid-nonce' => 'jzsa_download_nonce' );

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            $this->setLegacyAjaxRequest( $method, $album_url );
            $response = $this->callAjax( $method );

            $this->assertFalse( $response->success );
            $this->assertSame( 'Invalid nonce', $response->data );
            $this->assertSame( 0, $this->provider->fetch_calls );
        }
    }

    public function test_invalid_provider_urls_are_rejected_without_upstream_requests(): void {
        $this->reflection->getProperty( 'provider' )->setValue( $this->orchestrator, new \JZSA_Data_Provider() );
        $invalid_urls = array(
            'https://example.com/share/album',
            'http://127.0.0.1/private',
            'https://photos.google.com.evil.example/share/album',
        );

        foreach ( array( 'handle_fetch_album_chunk', 'handle_refresh_urls' ) as $method ) {
            foreach ( $invalid_urls as $album_url ) {
                $GLOBALS['jzsa_test_http_requests'] = array();
                $this->setLegacyAjaxRequest( $method, $album_url );

                $response = $this->callAjax( $method );

                $this->assertFalse( $response->success );
                $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'], $album_url );
            }
        }
    }

    public function test_refresh_urls_rejects_invalid_nonce(): void {
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $_POST = array( 'nonce' => 'bad', 'album_url' => 'https://photos.google.com/share/x' );

        $response = $this->callAjax( 'handle_refresh_urls' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Invalid nonce', $response->data );
        $this->assertSame( 0, $this->provider->fetch_calls );
    }

    public function test_refresh_urls_rejects_missing_album_url(): void {
        $_POST = array( 'nonce' => 'ok' );

        $response = $this->callAjax( 'handle_refresh_urls' );

        $this->assertFalse( $response->success );
        $this->assertSame( 'Missing album URL', $response->data );
        $this->assertSame( 0, $this->provider->fetch_calls );
    }

    public function test_refresh_urls_updates_primary_and_backup_caches(): void {
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
        $expiry_key = $this->invoke( 'get_expiration_key', $album_url );
        $GLOBALS['jzsa_test_options'][ $expiry_key ] = 3600;
        $_POST = array(
            'nonce' => 'ok',
            'album_url' => $album_url,
        );

        $response = $this->callAjax( 'handle_refresh_urls' );

        $this->assertTrue( $response->success );
        $this->assertCount( 2, $response->data['photos'] );
        $this->assertSame( 1, $this->provider->fetch_calls );
        $primary = $GLOBALS['jzsa_test_transients'][ $this->invoke( 'get_cache_key', $album_url ) ];
        $backup  = $GLOBALS['jzsa_test_transients'][ $this->invoke( 'get_backup_cache_key', $album_url ) ];
	        $this->assertSame( 'Fresh Album', $primary['title'] );
	        $this->assertSame( $primary, $backup );
	    }

	    public function test_refresh_urls_returns_provider_error_without_mutating_cache(): void {
	        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
	        $cache_key = $this->invoke( 'get_cache_key', $album_url );
	        $GLOBALS['jzsa_test_transients'][ $cache_key ] = array(
	            'title' => 'Existing',
	            'photos' => array( array( 'url' => 'https://lh3.googleusercontent.com/old', 'id' => 'OLD' ) ),
	            'is_deprecated' => false,
	        );
	        $this->provider->album_result = array(
	            'success' => false,
	            'error' => 'Refresh failed',
	        );
	        $_POST = array(
	            'nonce' => 'ok',
	            'album_url' => $album_url,
	        );

	        $response = $this->callAjax( 'handle_refresh_urls' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 'Refresh failed', $response->data );
	        $this->assertSame( 'Existing', $GLOBALS['jzsa_test_transients'][ $cache_key ]['title'] );
	        $this->assertArrayNotHasKey( $this->invoke( 'get_backup_cache_key', $album_url ), $GLOBALS['jzsa_test_transients'] );
	    }

    public function test_refresh_urls_returns_fresh_cached_result_immediately_during_cooldown(): void {
        $this->useFiberAwareOrchestrator();
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
        $this->setRefreshRequest( $album_url );

        $first = $this->callAjax( 'handle_refresh_urls' );
        $this->setRefreshRequest( $album_url );
        $second = $this->callAjax( 'handle_refresh_urls' );

        $this->assertTrue( $first->success );
        $this->assertTrue( $second->success );
        $this->assertSame( $first->data, $second->data );
        $this->assertSame( 1, $this->provider->fetch_calls );
    }

    public function test_refresh_urls_coalesces_concurrent_requests_for_the_same_album(): void {
        $this->useFiberAwareOrchestrator();
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
        $provider = $this->provider;
        $this->provider->fetch_callback = function ( $url ) use ( $provider ) {
            \Fiber::suspend();
            return $provider->album_result;
        };

        list( $owner, $waiter ) = $this->runConcurrentRefreshRequests( $album_url );

        $this->assertTrue( $owner->success );
        $this->assertTrue( $waiter->success );
        $this->assertSame( $owner->data, $waiter->data );
        $this->assertSame( 1, $this->provider->fetch_calls );
    }

    public function test_failed_concurrent_refresh_is_shared_but_does_not_block_a_retry(): void {
        $this->useFiberAwareOrchestrator();
        $album_url = 'https://photos.google.com/share/AF1QipAlbum?key=abc';
        $this->rememberAlbum( $album_url );
        $failed_result = array(
            'success' => false,
            'error'   => 'Refresh failed',
        );
        $this->provider->fetch_callback = function () use ( $failed_result ) {
            \Fiber::suspend();
            return $failed_result;
        };

        list( $owner, $waiter ) = $this->runConcurrentRefreshRequests( $album_url );

        $this->assertFalse( $owner->success );
        $this->assertFalse( $waiter->success );
        $this->assertSame( 'Refresh failed', $owner->data );
        $this->assertSame( $owner->data, $waiter->data );
        $this->assertSame( 1, $this->provider->fetch_calls );

        $this->provider->fetch_callback = null;
        $this->setRefreshRequest( $album_url );
        $retry = $this->callAjax( 'handle_refresh_urls' );

        $this->assertTrue( $retry->success );
        $this->assertSame( 2, $this->provider->fetch_calls );
    }

    public function test_refresh_cooldown_is_isolated_per_album(): void {
        $first_album  = 'https://photos.google.com/share/AF1QipFirst?key=abc';
        $second_album = 'https://photos.google.com/share/AF1QipSecond?key=xyz';
        $this->rememberAlbum( $first_album );
        $this->rememberAlbum( $second_album );

        $this->setRefreshRequest( $first_album );
        $first = $this->callAjax( 'handle_refresh_urls' );
        $this->setRefreshRequest( $second_album );
        $second = $this->callAjax( 'handle_refresh_urls' );

        $this->assertTrue( $first->success );
        $this->assertTrue( $second->success );
        $this->assertSame( 2, $this->provider->fetch_calls );
        $this->assertNotSame(
            $this->invoke( 'get_album_refresh_result_key', $first_album ),
            $this->invoke( 'get_album_refresh_result_key', $second_album )
        );
    }

    public function test_download_rejects_invalid_nonce_before_http_request(): void {
        $GLOBALS['jzsa_test_nonce_valid'] = false;
        $_POST = array( 'nonce' => 'bad', 'media_url' => 'https://lh3.googleusercontent.com/photo' );

        $response = $this->callAjax( 'handle_download_image' );

        $this->assertFalse( $response->success );
        $this->assertSame( 403, $response->status_code );
        $this->assertSame( 'Invalid nonce', $response->data['message'] );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
    }

    public function test_download_rejects_missing_and_non_google_media_urls_before_http_request(): void {
        $_POST = array( 'nonce' => 'ok' );
        $missing = $this->callAjax( 'handle_download_image' );

        $_POST = array(
            'nonce' => 'ok',
            'media_url' => 'https://example.com/not-google.jpg',
        );
        $invalid_host = $this->callAjax( 'handle_download_image' );

        $this->assertFalse( $missing->success );
        $this->assertSame( 400, $missing->status_code );
        $this->assertSame( 'Missing media URL', $missing->data['message'] );
        $this->assertFalse( $invalid_host->success );
        $this->assertSame( 400, $invalid_host->status_code );
        $this->assertSame( array(), $GLOBALS['jzsa_test_http_requests'] );
    }

	    public function test_download_requires_large_download_confirmation_from_content_length(): void {
	        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
	        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = $this->response(
            200,
            'abc',
            array(
                'content-length' => '5000',
                'content-type' => 'image/jpeg',
            )
        );
        $_POST = array(
            'nonce' => 'ok',
            'media_url' => $media_url,
            'filename' => 'photo.jpg',
            'warning_size_bytes' => '100',
        );

        $response = $this->callAjax( 'handle_download_image' );

        $this->assertFalse( $response->success );
	        $this->assertSame( 413, $response->status_code );
	        $this->assertTrue( $response->data['requires_large_download_confirmation'] );
	        $this->assertSame( 5000, $response->data['actual_size_bytes'] );
	    }

	    public function test_download_rejects_content_length_above_hard_limit(): void {
	        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
	        $GLOBALS['jzsa_test_filters']['jzsa_max_download_hard_limit'] = 100;
	        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = $this->response(
	            200,
	            'abc',
	            array(
	                'content-length' => '5000',
	                'content-type' => 'image/jpeg',
	            )
	        );
	        $_POST = array(
	            'nonce' => 'ok',
	            'media_url' => $media_url,
	            'filename' => 'photo.jpg',
	            'warning_size_bytes' => '0',
	        );

	        $response = $this->callAjax( 'handle_download_image' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 413, $response->status_code );
	        $this->assertTrue( $response->data['exceeds_hard_download_limit'] );
	        $this->assertSame( 100, $response->data['hard_limit_bytes'] );
	        $this->assertSame( 5000, $response->data['actual_size_bytes'] );
	    }

	    public function test_download_reports_http_fetch_failure(): void {
	        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
	        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = new \WP_Error( 'timeout', 'Connection timed out' );
	        $_POST = array(
	            'nonce' => 'ok',
	            'media_url' => $media_url,
	        );

	        $response = $this->callAjax( 'handle_download_image' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 502, $response->status_code );
	        $this->assertStringContainsString( 'Connection timed out', $response->data['message'] );
	    }

	    public function test_download_requires_large_download_confirmation_from_body_size(): void {
	        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
	        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = $this->response(
	            200,
	            str_repeat( 'a', 120 ),
	            array( 'content-type' => 'image/jpeg' )
	        );
	        $_POST = array(
	            'nonce' => 'ok',
	            'media_url' => $media_url,
	            'filename' => 'photo.jpg',
	            'warning_size_bytes' => '100',
	        );

	        $response = $this->callAjax( 'handle_download_image' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 413, $response->status_code );
	        $this->assertTrue( $response->data['requires_large_download_confirmation'] );
	        $this->assertSame( 120, $response->data['actual_size_bytes'] );
	    }

	    public function test_download_rejects_body_size_above_hard_limit(): void {
	        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
	        $GLOBALS['jzsa_test_filters']['jzsa_max_download_hard_limit'] = 100;
	        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = $this->response(
	            200,
	            str_repeat( 'a', 120 ),
	            array( 'content-type' => 'image/jpeg' )
	        );
	        $_POST = array(
	            'nonce' => 'ok',
	            'media_url' => $media_url,
	            'filename' => 'photo.jpg',
	            'warning_size_bytes' => '0',
	        );

	        $response = $this->callAjax( 'handle_download_image' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 413, $response->status_code );
	        $this->assertTrue( $response->data['exceeds_hard_download_limit'] );
	        $this->assertSame( 100, $response->data['hard_limit_bytes'] );
	        $this->assertSame( 120, $response->data['actual_size_bytes'] );
	    }

	    public function test_download_allow_large_download_bypasses_content_length_warning(): void {
        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = $this->response(
            200,
            '',
            array(
                'content-length' => '5000',
                'content-type'   => 'image/jpeg',
            )
        );
        $_POST = array(
            'nonce'               => 'ok',
            'media_url'           => $media_url,
            'warning_size_bytes'  => '100',
            'allow_large_download' => 'true',
        );

        $response = $this->callAjax( 'handle_download_image' );

        $this->assertFalse( $response->success );
        $this->assertSame( 502, $response->status_code );
        $this->assertSame( 'Empty media data', $response->data['message'] );
    }

    public function test_download_accepts_legacy_image_url_parameter_for_validation_and_fetch(): void {
	        $media_url = 'https://lh3.googleusercontent.com/photo=w800-h600';
	        $GLOBALS['jzsa_test_http_responses'][ $media_url ] = $this->response(
	            200,
	            '',
	            array( 'content-type' => 'image/jpeg' )
	        );
	        $_POST = array(
	            'nonce' => 'ok',
	            'image_url' => $media_url,
	            'filename' => 'photo.jpg',
	        );

	        $response = $this->callAjax( 'handle_download_image' );

	        $this->assertFalse( $response->success );
	        $this->assertSame( 502, $response->status_code );
	        $this->assertSame( 'Empty media data', $response->data['message'] );
	        $this->assertSame( $media_url, $GLOBALS['jzsa_test_http_requests'][0]['url'] );
	        // Fetched through wp_safe_remote_get(), which refuses local and private addresses.
	        $this->assertTrue( $GLOBALS['jzsa_test_http_requests'][0]['args']['reject_unsafe_urls'] );
	    }

    private const META_ALBUM = 'https://photos.google.com/share/AF1QipAlbum?key=k1';

    private function photoMetaKey( string $id ): string {
        return $this->invoke( 'get_photo_meta_cache_key', $this->invoke( 'build_photo_page_url', self::META_ALBUM, $id ) );
    }

    public function test_loading_the_album_again_forgets_its_cached_photo_details(): void {
        foreach ( array( 'ONE', 'OTHER' ) as $id ) {
            $GLOBALS['jzsa_test_transients'][ $this->photoMetaKey( $id ) ] = array( 'description' => 'Old caption', '_fetched_description' => true );
        }

        $result = $this->invoke( 'get_cached_or_fresh_album_data', self::META_ALBUM );

        $this->assertTrue( $result['success'] );
        $this->assertSame( 1, $this->provider->fetch_calls );
        // An edited caption is never older than the album list.
        $this->assertArrayNotHasKey( $this->photoMetaKey( 'ONE' ), $GLOBALS['jzsa_test_transients'] );
        // Photos of other albums keep theirs.
        $this->assertArrayHasKey( $this->photoMetaKey( 'OTHER' ), $GLOBALS['jzsa_test_transients'] );
    }

    public function test_a_cached_album_keeps_its_cached_photo_details(): void {
        $GLOBALS['jzsa_test_transients'][ $this->invoke( 'get_cache_key', self::META_ALBUM ) ] = $this->provider->album_result['data'];
        $GLOBALS['jzsa_test_transients'][ $this->photoMetaKey( 'ONE' ) ]                       = array( 'description' => 'Caption' );

        $this->invoke( 'get_cached_or_fresh_album_data', self::META_ALBUM );

        $this->assertSame( 0, $this->provider->fetch_calls );
        $this->assertArrayHasKey( $this->photoMetaKey( 'ONE' ), $GLOBALS['jzsa_test_transients'] );
    }
}
