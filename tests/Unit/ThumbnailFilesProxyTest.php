<?php

declare( strict_types=1 );

namespace JZSA\Tests\Unit;

	use PHPUnit\Framework\Attributes\RunInSeparateProcess;
	use PHPUnit\Framework\Attributes\PreserveGlobalState;
	use PHPUnit\Framework\TestCase;
	use JZSA_Thumbnail_Files;
	use WpOrg\Requests\Requests;

	/**
	 * Thumbnail downloads use the WordPress HTTP API (and so its proxy) when the site needs a proxy.
	 */
	class ThumbnailFilesProxyTest extends TestCase {

		private function sync(): string {
			require_once __DIR__ . '/../Support/requests-multiple-stub.php';
			$uploads                             = sys_get_temp_dir() . '/jzsa-proxy-' . uniqid();
			$GLOBALS['jzsa_test_upload_dir']     = $uploads;
			$GLOBALS['jzsa_test_options']        = array();
			$GLOBALS['jzsa_test_http_requests']  = array();
			$GLOBALS['jzsa_test_http_responses'] = array(
				'*' => array(
					'response' => array( 'code' => 200 ),
					'body'     => "\xFF\xD8\xFFwp-http",
				),
			);
			JZSA_Thumbnail_Files::sync_album( 'https://photos.icloud.com/shared/album/X/', array( 'P1' => 'https://cvws.icloud-content.com/B/p1.jpg' ) );
			$file = $uploads . '/jzsa-thumbnails/' . md5( 'https://photos.icloud.com/shared/album/X/' ) . '/P1.jpg';
			return is_file( $file ) ? (string) file_get_contents( $file ) : '';
		}

		#[RunInSeparateProcess]
		#[PreserveGlobalState( false )]
		public function test_downloads_in_parallel_without_a_proxy(): void {
			$this->assertSame( "\xFF\xD8\xFFparallel", $this->sync() );
			$this->assertSame( 1, Requests::$calls );
		}

		#[RunInSeparateProcess]
		#[PreserveGlobalState( false )]
		public function test_downloads_through_the_wordpress_http_api_with_a_proxy(): void {
			define( 'WP_PROXY_HOST', 'proxy.example' );
			$this->assertSame( "\xFF\xD8\xFFwp-http", $this->sync() );
			$this->assertSame( 0, Requests::$calls );
			$this->assertCount( 1, $GLOBALS['jzsa_test_http_requests'] );
		}
	}
