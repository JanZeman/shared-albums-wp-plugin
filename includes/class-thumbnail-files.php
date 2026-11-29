<?php
/**
 * Thumbnail files: copies of iCloud gallery thumbnails stored on this server.
 *
 * Apple's photo URLs expire after about 15 minutes. When nobody has opened an
 * album for that long, the first visitor's gallery waits for WordPress to fetch
 * new URLs from Apple before a single tile can load, which takes 5-10 s on a
 * slow host. With this option on, the small thumbnail of every iCloud photo is
 * also kept in wp-content/uploads, so the gallery tiles load as plain files
 * right away. Larger sizes (high-density screens, the viewer) still come from
 * Apple, as before.
 *
 * On by default (a site owner can turn it off). Files are downloaded in the background (WP-Cron) after an
 * album is shown, only from Apple's media hosts, and only up to the size limit;
 * when the limit is reached, the albums shown longest ago make room first.
 *
 * @package JZSA_Shared_Albums
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Stores, serves and cleans up local thumbnail files.
 */
class JZSA_Thumbnail_Files {

	const ENABLED_OPTION = 'jzsa_thumbnail_files';
	const LIMIT_OPTION   = 'jzsa_thumbnail_files_limit_mb';
	const INDEX_OPTION   = 'jzsa_thumbnail_files_index';
	const PAGES_OPTION   = 'jzsa_thumbnail_files_pages';
	const CRON_HOOK      = 'jzsa_store_thumbnail_files';
	const DIR_NAME       = 'jzsa-thumbnails';

	const DEFAULT_LIMIT_MB = 500;
	const MIN_LIMIT_MB     = 10;
	const MAX_LIMIT_MB     = 100000;

	/** Largest thumbnail accepted; Apple's are about 100 KB. */
	const MAX_FILE_BYTES = 2097152;

	/** Thumbnails downloaded at the same time; each Apple request has a start-up delay of about a second. */
	const PARALLEL_DOWNLOADS = 8;

	/** Seconds one background run may spend downloading before it continues in a new run. */
	const RUN_TIME_BUDGET = 20;

	/** Pages remembered per album, for clearing their page cache. */
	const MAX_PAGES_PER_ALBUM = 20;

	/** How often the "last shown" time of an album is written (seconds). */
	const USED_WRITE_INTERVAL = 3600;

	/**
	 * Whether the option is on. On unless the site owner turned it off.
	 *
	 * @return bool
	 */
	public static function is_enabled() {
		return '1' === (string) get_option( self::ENABLED_OPTION, '1' );
	}

	/**
	 * Size limit in megabytes.
	 *
	 * @return int
	 */
	public static function get_limit_mb() {
		$limit = (int) get_option( self::LIMIT_OPTION, self::DEFAULT_LIMIT_MB );
		if ( $limit < self::MIN_LIMIT_MB || $limit > self::MAX_LIMIT_MB ) {
			return self::DEFAULT_LIMIT_MB;
		}
		return $limit;
	}

	/**
	 * Clamp a limit typed by the admin.
	 *
	 * @param mixed $value Megabytes.
	 * @return int
	 */
	public static function sanitize_limit_mb( $value ) {
		$value = (int) $value;
		return max( self::MIN_LIMIT_MB, min( self::MAX_LIMIT_MB, $value ) );
	}

	/**
	 * Folder name of one album.
	 *
	 * @param string $album_url Album URL.
	 * @return string
	 */
	public static function album_key( $album_url ) {
		return md5( (string) $album_url );
	}

	/**
	 * File name of one item's thumbnail; item IDs are Apple GUIDs.
	 *
	 * @param string $id Item ID.
	 * @return string '' when the ID cannot be a file name.
	 */
	public static function file_name( $id ) {
		$id = preg_replace( '/[^A-Za-z0-9_-]/', '', (string) $id );
		return '' === $id ? '' : $id . '.jpg';
	}

	/**
	 * Base folder and URL of all thumbnail files.
	 *
	 * @return array{dir:string,url:string}|null
	 */
	public static function base() {
		$uploads = wp_upload_dir( null, false );
		if ( ! empty( $uploads['error'] ) || empty( $uploads['basedir'] ) ) {
			return null;
		}
		return array(
			'dir' => trailingslashit( $uploads['basedir'] ) . self::DIR_NAME,
			'url' => trailingslashit( $uploads['baseurl'] ) . self::DIR_NAME,
		);
	}

	/**
	 * URL of a stored thumbnail, or '' when there is none.
	 *
	 * @param string $album_url Album URL.
	 * @param string $id        Item ID.
	 * @return string
	 */
	public static function local_url( $album_url, $id ) {
		$name = self::file_name( $id );
		$base = self::base();
		if ( '' === $name || null === $base ) {
			return '';
		}
		$key = self::album_key( $album_url );
		if ( ! file_exists( $base['dir'] . '/' . $key . '/' . $name ) ) {
			return '';
		}
		return $base['url'] . '/' . $key . '/' . $name;
	}

	/**
	 * Whether this site can store files: an uploads folder WordPress may write to directly.
	 *
	 * @return bool
	 */
	public static function can_store() {
		return null !== self::base() && null !== self::filesystem();
	}

	/**
	 * Note that an album was shown; ask for a background download when files are missing.
	 *
	 * @param string $album_url Album URL.
	 * @param bool   $missing   Whether some of its thumbnails are not stored yet.
	 * @return void
	 */
	public static function album_shown( $album_url, $missing ) {
		$key   = self::album_key( $album_url );
		$index = self::get_index();
		$entry = isset( $index[ $key ] ) ? $index[ $key ] : null;

		if ( null !== $entry && time() - (int) $entry['used'] >= self::USED_WRITE_INTERVAL ) {
			$index[ $key ]['used'] = time();
			self::save_index( $index );
		}

		self::remember_page( $key );

		if ( $missing ) {
			self::schedule( $album_url );
		}
	}

	/**
	 * Remember the page (post ID) that shows an album, for clearing its page cache later.
	 *
	 * @param string $key Album key.
	 * @return void
	 */
	private static function remember_page( $key ) {
		$post_id = function_exists( 'is_singular' ) && is_singular() ? (int) get_queried_object_id() : 0;
		if ( $post_id <= 0 ) {
			return;
		}
		$pages = get_option( self::PAGES_OPTION, array() );
		$pages = is_array( $pages ) ? $pages : array();
		$ids   = isset( $pages[ $key ] ) && is_array( $pages[ $key ] ) ? array_map( 'intval', $pages[ $key ] ) : array();
		if ( in_array( $post_id, $ids, true ) ) {
			return;
		}
		$ids[]         = $post_id;
		$pages[ $key ] = array_slice( $ids, -self::MAX_PAGES_PER_ALBUM );
		update_option( self::PAGES_OPTION, $pages, false );
	}

	/**
	 * Clear the page cache of the pages that show these albums.
	 *
	 * Cached pages keep the tile addresses they were made with: after files were
	 * stored they would not use them until the page cache renews, and after files
	 * were deleted their tiles take the slower way through iCloud. The common
	 * caching plugins are asked to drop just those pages; others can listen to
	 * the jzsa_thumbnail_files_changed action.
	 *
	 * @param string[]|null $keys Album keys; null for every album.
	 * @return int[] Post IDs whose cache was cleared.
	 */
	public static function purge_pages( $keys = null ) {
		$pages = get_option( self::PAGES_OPTION, array() );
		$pages = is_array( $pages ) ? $pages : array();
		$ids   = array();
		foreach ( $pages as $key => $album_ids ) {
			if ( ( null === $keys || in_array( (string) $key, $keys, true ) ) && is_array( $album_ids ) ) {
				$ids = array_merge( $ids, array_map( 'intval', $album_ids ) );
			}
		}
		$ids = array_values( array_unique( array_filter( $ids ) ) );

		foreach ( $ids as $post_id ) {
			if ( function_exists( 'rocket_clean_post' ) ) {
				rocket_clean_post( $post_id ); // WP Rocket.
			}
			if ( function_exists( 'w3tc_flush_post' ) ) {
				w3tc_flush_post( $post_id ); // W3 Total Cache.
			}
			if ( function_exists( 'wp_cache_post_change' ) ) {
				wp_cache_post_change( $post_id ); // WP Super Cache.
			}
			if ( function_exists( 'sg_cachepress_purge_cache' ) ) {
				sg_cachepress_purge_cache( get_permalink( $post_id ) ); // SiteGround Speed Optimizer.
			}
			// phpcs:disable WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Other plugins' hooks.
			do_action( 'litespeed_purge_post', $post_id ); // LiteSpeed Cache.
			do_action( 'wpfc_clear_post_cache_by_id', false, $post_id ); // WP Fastest Cache.
			// phpcs:enable WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound
		}

		if ( ! empty( $ids ) ) {
			/**
			 * Fires after the stored thumbnails of albums changed, with the posts that show them.
			 *
			 * @param int[] $ids Post IDs.
			 */
			do_action( 'jzsa_thumbnail_files_changed', $ids );
		}
		return $ids;
	}

	/**
	 * Name of a page cache plugin whose pages are cleared automatically, if one is active.
	 *
	 * @return string '' when none is recognized.
	 */
	public static function detected_page_cache() {
		$known = array(
			'WP Rocket'                  => function_exists( 'rocket_clean_post' ),
			'LiteSpeed Cache'            => defined( 'LSCWP_V' ),
			'W3 Total Cache'             => function_exists( 'w3tc_flush_post' ),
			'WP Super Cache'             => function_exists( 'wp_cache_post_change' ),
			'WP Fastest Cache'           => class_exists( 'WpFastestCache' ),
			'SiteGround Speed Optimizer' => function_exists( 'sg_cachepress_purge_cache' ),
		);
		foreach ( $known as $name => $active ) {
			if ( $active ) {
				return $name;
			}
		}
		return '';
	}

	/**
	 * Ask WP-Cron to download an album's thumbnails soon (once).
	 *
	 * @param string $album_url Album URL.
	 * @return void
	 */
	public static function schedule( $album_url ) {
		$args = array( (string) $album_url );
		if ( false === wp_next_scheduled( self::CRON_HOOK, $args ) ) {
			wp_schedule_single_event( time(), self::CRON_HOOK, $args );
		}
	}

	/**
	 * Bring an album's stored thumbnails in line with the album.
	 *
	 * Removes files of items no longer in the album and downloads missing ones,
	 * within the time budget and the size limit.
	 *
	 * @param string $album_url Album URL.
	 * @param array  $wanted    Item ID => current direct thumbnail URL (Apple media host only).
	 * @return array{stored:int,removed:int,missing:int} What happened.
	 */
	public static function sync_album( $album_url, $wanted ) {
		$result = array(
			'stored'  => 0,
			'removed' => 0,
			'missing' => 0,
		);
		$base   = self::base();
		$fs     = self::filesystem();
		if ( null === $base || null === $fs ) {
			return $result;
		}

		$key = self::album_key( $album_url );
		$dir = $base['dir'] . '/' . $key;
		if ( ! wp_mkdir_p( $dir ) ) {
			return $result;
		}
		self::protect_folder( $base['dir'], $fs );

		$names = array();
		foreach ( $wanted as $id => $url ) {
			$name = self::file_name( $id );
			if ( '' !== $name ) {
				$names[ $name ] = $url;
			}
		}

		// Photos removed from the album leave the disk too.
		foreach ( self::list_files( $dir ) as $existing ) {
			if ( ! isset( $names[ $existing ] ) ) {
				wp_delete_file( $dir . '/' . $existing );
				++$result['removed'];
			}
		}

		$missing = array();
		foreach ( $names as $name => $url ) {
			if ( ! file_exists( $dir . '/' . $name ) ) {
				$missing[ $name ] = $url;
			}
		}

		$limit   = self::get_limit_mb() * 1048576;
		$started = microtime( true );
		foreach ( array_chunk( $missing, self::PARALLEL_DOWNLOADS, true ) as $batch ) {
			if ( microtime( true ) - $started > self::RUN_TIME_BUDGET ) {
				$result['missing'] += count( $batch );
				continue;
			}
			foreach ( self::download_batch( $batch ) as $name => $body ) {
				if ( null === $body ) {
					continue;
				}
				if ( ! self::make_room( strlen( $body ), $key, $limit ) ) {
					// Even with every other album gone this one does not fit: stop here.
					++$result['missing'];
					break 2;
				}
				if ( $fs->put_contents( $dir . '/' . $name, $body, FS_CHMOD_FILE ) ) {
					++$result['stored'];
					self::add_to_index( $key, $album_url, strlen( $body ) );
				}
			}
		}

		self::record_album( $key, $album_url, $dir );
		if ( $result['stored'] > 0 || $result['removed'] > 0 ) {
			self::purge_pages( array( $key ) );
		}
		return $result;
	}

	/**
	 * Delete every stored thumbnail.
	 *
	 * @return array{files:int,bytes:int} What was removed.
	 */
	public static function clear_all() {
		$usage = self::get_usage();
		$base  = self::base();
		if ( null !== $base && is_dir( $base['dir'] ) ) {
			foreach ( self::list_dirs( $base['dir'] ) as $album_dir ) {
				self::delete_album_dir( $base['dir'] . '/' . $album_dir );
			}
		}
		delete_option( self::INDEX_OPTION );
		if ( $usage['files'] > 0 ) {
			self::purge_pages();
		}
		return array(
			'files' => $usage['files'],
			'bytes' => $usage['bytes'],
		);
	}

	/**
	 * Clean up when the plugin is deactivated: no stored files, no empty
	 * folder, no scheduled downloads. Settings stay.
	 */
	public static function deactivate() {
		self::clear_all();
		$base = self::base();
		$fs   = self::filesystem();
		if ( null !== $base && null !== $fs && is_dir( $base['dir'] ) && ! self::list_dirs( $base['dir'] ) ) {
			wp_delete_file( $base['dir'] . '/index.php' );
			$fs->rmdir( $base['dir'] );
		}
		wp_unschedule_hook( self::CRON_HOOK );
	}

	/**
	 * Disk use of the stored thumbnails, from the index.
	 *
	 * @return array{bytes:int,files:int,albums:int,limit:int}
	 */
	public static function get_usage() {
		$bytes = 0;
		$files = 0;
		$index = self::get_index();
		foreach ( $index as $entry ) {
			$bytes += (int) $entry['bytes'];
			$files += (int) $entry['files'];
		}
		return array(
			'bytes'  => $bytes,
			'files'  => $files,
			'albums' => count( $index ),
			'limit'  => self::get_limit_mb() * 1048576,
		);
	}

	/**
	 * Free space for a new file by removing the albums shown longest ago.
	 *
	 * @param int    $needed  Bytes about to be added.
	 * @param string $keep    Album key that must stay.
	 * @param int    $limit   Limit in bytes.
	 * @return bool Whether the file fits now.
	 */
	private static function make_room( $needed, $keep, $limit ) {
		$index = self::get_index();
		$total = 0;
		foreach ( $index as $entry ) {
			$total += (int) $entry['bytes'];
		}
		if ( $total + $needed <= $limit ) {
			return true;
		}

		uasort(
			$index,
			function ( $a, $b ) {
				return (int) $a['used'] - (int) $b['used'];
			}
		);
		$base    = self::base();
		$evicted = array();
		foreach ( $index as $key => $entry ) {
			if ( $total + $needed <= $limit ) {
				break;
			}
			if ( $key === $keep || null === $base ) {
				continue;
			}
			self::delete_album_dir( $base['dir'] . '/' . $key );
			$total    -= (int) $entry['bytes'];
			$evicted[] = (string) $key;
			unset( $index[ $key ] );
		}
		self::save_index( $index );
		if ( ! empty( $evicted ) ) {
			self::purge_pages( $evicted );
		}

		return $total + $needed <= $limit;
	}

	/**
	 * Count one new file in the index.
	 *
	 * @param string $key       Album key.
	 * @param string $album_url Album URL.
	 * @param int    $bytes     File size.
	 * @return void
	 */
	private static function add_to_index( $key, $album_url, $bytes ) {
		$index = self::get_index();
		if ( ! isset( $index[ $key ] ) ) {
			$index[ $key ] = array(
				'album' => (string) $album_url,
				'used'  => time(),
				'bytes' => 0,
				'files' => 0,
			);
		}
		$index[ $key ]['bytes'] += (int) $bytes;
		++$index[ $key ]['files'];
		self::save_index( $index );
	}

	/**
	 * Store an album's current size in the index.
	 *
	 * @param string $key       Album key.
	 * @param string $album_url Album URL.
	 * @param string $dir       Album folder.
	 * @return void
	 */
	private static function record_album( $key, $album_url, $dir ) {
		$bytes = 0;
		$files = 0;
		foreach ( self::list_files( $dir ) as $name ) {
			$bytes += (int) filesize( $dir . '/' . $name );
			++$files;
		}
		$index = self::get_index();
		if ( 0 === $files ) {
			unset( $index[ $key ] );
		} else {
			$index[ $key ] = array(
				'album' => (string) $album_url,
				'used'  => isset( $index[ $key ]['used'] ) ? (int) $index[ $key ]['used'] : time(),
				'bytes' => $bytes,
				'files' => $files,
			);
		}
		self::save_index( $index );
	}

	/**
	 * Download several thumbnails from Apple at once.
	 *
	 * @param array $batch File name => direct thumbnail URL.
	 * @return array File name => JPEG bytes, or null where the download failed.
	 */
	private static function download_batch( $batch ) {
		$results  = array();
		$requests = array();
		foreach ( $batch as $name => $url ) {
			$results[ $name ] = null;
			if ( self::is_apple_media_url( $url ) ) {
				$requests[ $name ] = array(
					'url'  => $url,
					'type' => 'GET',
				);
			}
		}
		if ( empty( $requests ) ) {
			return $results;
		}

		$options = array(
			'timeout'          => 10,
			'connect_timeout'  => 10,
			'follow_redirects' => false,
		);
		// Parallel downloads go around the WordPress HTTP API, so a site that must use
		// a proxy (WP_PROXY_HOST) downloads one by one through it instead.
		$use_proxy = defined( 'WP_PROXY_HOST' ) && '' !== (string) WP_PROXY_HOST;
		if ( ! $use_proxy && class_exists( '\WpOrg\Requests\Requests' ) ) {
			$responses = \WpOrg\Requests\Requests::request_multiple( $requests, $options );
		} elseif ( ! $use_proxy && class_exists( 'Requests' ) ) {
			$responses = \Requests::request_multiple( $requests, $options );
		} else {
			$responses = array();
			foreach ( $requests as $name => $request ) {
				$responses[ $name ] = self::download( $request['url'] );
			}
			foreach ( $responses as $name => $body ) {
				$results[ $name ] = $body;
			}
			return $results;
		}

		foreach ( $responses as $name => $response ) {
			if ( ! is_object( $response ) || empty( $response->success ) || 200 !== (int) $response->status_code ) {
				continue;
			}
			$results[ $name ] = self::accept_body( (string) $response->body );
		}
		return $results;
	}

	/**
	 * Download one thumbnail from Apple.
	 *
	 * @param string $url Direct thumbnail URL.
	 * @return string|null JPEG bytes, or null.
	 */
	private static function download( $url ) {
		if ( ! self::is_apple_media_url( $url ) ) {
			return null;
		}
		$response = wp_safe_remote_get(
			$url,
			array(
				'timeout'             => 10,
				'redirection'         => 0,
				'limit_response_size' => self::MAX_FILE_BYTES + 1,
			)
		);
		if ( is_wp_error( $response ) || 200 !== (int) wp_remote_retrieve_response_code( $response ) ) {
			return null;
		}
		return self::accept_body( (string) wp_remote_retrieve_body( $response ) );
	}

	/**
	 * Whether a URL points to Apple's media host over HTTPS.
	 *
	 * @param string $url URL.
	 * @return bool
	 */
	public static function is_apple_media_url( $url ) {
		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		return 'https' === wp_parse_url( $url, PHP_URL_SCHEME )
			&& '.icloud-content.com' === substr( $host, -strlen( '.icloud-content.com' ) )
			&& null === wp_parse_url( $url, PHP_URL_PORT )
			&& null === wp_parse_url( $url, PHP_URL_USER );
	}

	/**
	 * Keep a downloaded body only when it is a JPEG of sensible size.
	 *
	 * @param string $body Response body.
	 * @return string|null
	 */
	private static function accept_body( $body ) {
		if ( '' === $body || strlen( $body ) > self::MAX_FILE_BYTES || "\xFF\xD8\xFF" !== substr( $body, 0, 3 ) ) {
			return null;
		}
		return $body;
	}

	/**
	 * Keep folder listings and scripts out of the thumbnail folder.
	 *
	 * @param string             $dir Base folder.
	 * @param WP_Filesystem_Base $fs  Filesystem.
	 * @return void
	 */
	private static function protect_folder( $dir, $fs ) {
		if ( ! file_exists( $dir . '/index.php' ) ) {
			$fs->put_contents( $dir . '/index.php', "<?php\n// Silence is golden.\n", FS_CHMOD_FILE );
		}
	}

	/**
	 * Delete one album folder and its files.
	 *
	 * @param string $dir Album folder.
	 * @return void
	 */
	private static function delete_album_dir( $dir ) {
		if ( ! is_dir( $dir ) ) {
			return;
		}
		foreach ( self::list_files( $dir ) as $name ) {
			wp_delete_file( $dir . '/' . $name );
		}
		$fs = self::filesystem();
		if ( null !== $fs ) {
			$fs->rmdir( $dir );
		}
	}

	/**
	 * Thumbnail files of one album folder.
	 *
	 * @param string $dir Album folder.
	 * @return string[]
	 */
	private static function list_files( $dir ) {
		$files = is_dir( $dir ) ? glob( $dir . '/*.jpg' ) : array();
		return is_array( $files ) ? array_map( 'basename', $files ) : array();
	}

	/**
	 * Album folders.
	 *
	 * @param string $dir Base folder.
	 * @return string[]
	 */
	private static function list_dirs( $dir ) {
		$dirs = glob( $dir . '/*', GLOB_ONLYDIR );
		$dirs = is_array( $dirs ) ? array_map( 'basename', $dirs ) : array();
		return array_values(
			array_filter(
				$dirs,
				function ( $name ) {
					return (bool) preg_match( '/^[a-f0-9]{32}$/', $name );
				}
			)
		);
	}

	/**
	 * Stored album entries: key => album, used, bytes, files.
	 *
	 * @return array
	 */
	private static function get_index() {
		$index = get_option( self::INDEX_OPTION, array() );
		if ( ! is_array( $index ) ) {
			return array();
		}
		return array_filter(
			$index,
			function ( $entry ) {
				return is_array( $entry ) && isset( $entry['used'], $entry['bytes'], $entry['files'] );
			}
		);
	}

	/**
	 * Save the index (not autoloaded: only the plugin's own requests need it).
	 *
	 * @param array $index Index.
	 * @return void
	 */
	private static function save_index( $index ) {
		update_option( self::INDEX_OPTION, $index, false );
	}

	/**
	 * WordPress filesystem, when it can write directly.
	 *
	 * @return WP_Filesystem_Base|null
	 */
	private static function filesystem() {
		global $wp_filesystem;
		if ( ! function_exists( 'WP_Filesystem' ) ) {
			require_once ABSPATH . 'wp-admin/includes/file.php';
		}
		if ( ! $wp_filesystem && 'direct' === get_filesystem_method() ) {
			WP_Filesystem();
		}
		return $wp_filesystem && 'direct' === $wp_filesystem->method ? $wp_filesystem : null;
	}
}
