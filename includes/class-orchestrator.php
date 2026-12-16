<?php
/**
 * Main Plugin Orchestrator
 *
 * Orchestrates interaction between data provider and renderer
 * Handles WordPress integration, caching, and shortcode processing
 *
 * Smart Caching Strategy:
 * - Cache key based on MD5(URL) for global album caching
 * - Stores only base photo URLs (without dimensions) in cache
 * - Tracks cache expiration separately in wp_options
 * - Allows same album to be reused across multiple posts
 * - Invalidates cache if album-cache-refresh interval changes
 *
 * @package JZSA_Shared_Albums
 */

// Exit if accessed directly
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Main Orchestrator Class
 */
class JZSA_Shared_Albums {

	/**
	 * Whether a Playground preview is being rendered (admin AJAX).
	 *
	 * @var bool
	 */
	private $rendering_admin_preview = false;

	/**
	 * Default cache refresh interval in hours (7 days).
	 * Can be overridden per shortcode via the album-cache-refresh attribute.
	 *
	 * @var int
	 */
	const DEFAULT_CACHE_REFRESH = 168;

	/**
	 * Per-photo metadata cache TTL in seconds.
	 *
	 * Individual photo metadata is effectively immutable, so keep it cached much
	 * longer than album HTML.
	 *
	 * @var int
	 */
	const PHOTO_META_CACHE_TTL = 30 * DAY_IN_SECONDS;

	/**
	 * TTL in seconds for the stale-backup album transient.
	 *
	 * The backup is served when a live Google Photos fetch fails so visitors
	 * never see an empty gallery due to a temporary outage. 7 days matches
	 * the default primary cache refresh interval (DEFAULT_CACHE_REFRESH).
	 *
	 * @var int
	 */
	const BACKUP_CACHE_TTL = 7 * DAY_IN_SECONDS;

	/**
	 * Seconds the comment and reaction counts of an album are kept: about as
	 * long as the iCloud media URLs are used (15 minutes minus the buffer below).
	 *
	 * @var int
	 */
	const ACTIVITY_CACHE_TTL = 12 * MINUTE_IN_SECONDS;

	/**
	 * Seconds a failed activity fetch is remembered (as "no counts"), so the
	 * next visitor after it tries again but a broken source is not asked on
	 * every page view.
	 */
	const ACTIVITY_FAILURE_TTL = MINUTE_IN_SECONDS;

	/**
	 * Seconds before an iCloud media URL's own expiry (its "e" parameter, about
	 * 15 minutes after the album was fetched) at which the plugin stops using it.
	 * Covers clock skew and slow page loads.
	 *
	 * @var int
	 */
	const MEDIA_URL_EXPIRY_BUFFER = 180;

	/**
	 * Lifetime in seconds of a media URL that carries no expiry.
	 *
	 * @var int
	 */
	const MEDIA_URL_FALLBACK_TTL = 480;

	/**
	 * Seconds a media redirect waits for another request that is already
	 * re-fetching the same album.
	 *
	 * @var int
	 */
	const MEDIA_FETCH_WAIT = 20;

	/**
	 * Seconds a successful album refresh can be reused without another provider fetch.
	 *
	 * @var int
	 */
	const ALBUM_REFRESH_COOLDOWN = 10;

	/**
	 * Keep the result of an in-flight refresh long enough for concurrent requests to share it.
	 *
	 * @var int
	 */
	const ALBUM_REFRESH_RESULT_TTL = 25;

	/**
	 * How the last resolve_media_url() call got its URL: hit, stale, refresh, wait or fetch.
	 *
	 * @var string
	 */
	private $media_status = '';

	/**
	 * Default gallery dimensions
	 *
	 * @var int
	 */
	const DEFAULT_WIDTH = 400;
	const DEFAULT_HEIGHT = 300;

	/**
	 * Default source dimensions for inline mode (fetched from Google Photos)
	 *
	 * @var int
	 */
	const DEFAULT_SOURCE_WIDTH = 800;
	const DEFAULT_SOURCE_HEIGHT = 600;

	/**
	 * Default source dimensions for expanded viewer modes (fullscreen and lightbox).
	 * Both modes render photos at high resolution, so they share this baseline.
	 *
	 * @var int
	 */
	const DEFAULT_FULLSCREEN_SOURCE_WIDTH = 1920;
	const DEFAULT_FULLSCREEN_SOURCE_HEIGHT = 1440;
	const DEFAULT_VIEWER_SOURCE_WIDTH = 1920;
	const DEFAULT_VIEWER_SOURCE_HEIGHT = 1440;

	/**
	 * Default thumbnail dimensions for mosaic (retina optimized)
	 *
	 * @var int
	 */
	const DEFAULT_THUMB_WIDTH = 400;
	const DEFAULT_THUMB_HEIGHT = 400;

	/**
	 * Maximum number of media entries to load from album (absolute upper bound).
	 *
	 * @var int
	 */
	const MAX_PHOTOS = 1000;

	/**
	 * Default maximum number of media entries per album when not overridden via shortcode.
	 *
	 * @var int
	 */
	const DEFAULT_MAX_PHOTOS_PER_ALBUM = self::MAX_PHOTOS;

	/**
	 * Use progressive chunk loading for large slider-only photo albums.
	 *
	 * Keeps initial HTML payload small and lets the browser fetch additional
	 * photos on demand instead of embedding the full album JSON up front.
	 *
	 * PROGRESSIVE_SLIDER_THRESHOLD is intentionally set to ~2.5× PROGRESSIVE_SLIDER_INITIAL_CHUNK.
	 * If the album fits in roughly two initial chunks the user would exhaust it in the first few
	 * swipes anyway, so the AJAX overhead, nonce dependency, and loss of infinite loop aren't
	 * worth it. Adjust THRESHOLD proportionally whenever INITIAL_CHUNK changes.
	 *
	 * @var int
	 */
	const PROGRESSIVE_SLIDER_INITIAL_CHUNK = 24;
	const PROGRESSIVE_SLIDER_CHUNK_SIZE    = 24;
	const PROGRESSIVE_SLIDER_THRESHOLD     = 60; // ~2.5 × PROGRESSIVE_SLIDER_INITIAL_CHUNK

	/**
	 * Hard maximum download size for proxied downloads (MB).
	 * Set to 0 to disable the hard limit (not recommended).
	 *
	 * @var int
	 */
	const MAX_DOWNLOAD_SIZE_MB = 512;

	/**
	 * Default large-download warning threshold for proxied downloads (MB).
	 * Set to 0 to disable the warning/confirmation dialog.
	 *
	 * @var int
	 */
	const DEFAULT_DOWNLOAD_WARNING_SIZE_MB = 128;

	/**
	 * Default slideshow delay range (in seconds) - for normal mode
	 *
	 * @var string
	 */
	const DEFAULT_SLIDESHOW_DELAY_RANGE = '5';

	/**
	 * Default fullscreen slideshow delay (in seconds) - can be single value or range
	 *
	 * @var string
	 */
	const DEFAULT_FULLSCREEN_SLIDESHOW_DELAY = '5';

	/**
	 * Default slideshow inactivity timeout (in seconds) - time after which slideshow resumes after user interaction
	 *
	 * @var string
	 */
	const DEFAULT_SLIDESHOW_INACTIVITY_TIMEOUT = '30';

	/**
	 * Data provider instance
	 *
	 * @var JZSA_Data_Provider
	 */
	private $provider;

	/**
	 * iCloud Shared Albums provider instance
	 *
	 * @var JZSA_ICloud_Provider
	 */
	private $icloud_provider;

	/**
	 * Renderer instance
	 *
	 * @var JZSA_Renderer
	 */
	private $renderer;

	/**
	 * Plugin base file path
	 *
	 * @var string
	 */
	private $plugin_file;

	/**
	 * Whether an album was rendered on this page.
	 *
	 * @var bool
	 */
	private $album_rendered = false;

	/**
	 * Whether this request is the block editor loading or saving a post.
	 *
	 * @var bool
	 */
	private $is_editor_rest_request = false;

	/**
	 * Constructor - Initialize plugin
	 *
	 * @param string $plugin_file Plugin base file path
	 */
	public function __construct( $plugin_file ) {
		$this->plugin_file = $plugin_file;
		$this->provider        = new JZSA_Data_Provider();
		$this->icloud_provider = new JZSA_ICloud_Provider();
		$this->renderer        = new JZSA_Renderer();

		add_shortcode( 'jzsa-album', array( $this, 'handle_shortcode' ) );
		add_action( 'wp_enqueue_scripts', array( $this, 'enqueue_assets' ) );
		// WP Rocket's Delay JavaScript execution must leave the album scripts alone,
		// or the lightbox can stop working.
		add_filter( 'rocket_delay_js_exclusions', array( $this, 'exclude_from_wp_rocket_delay_js' ) );
		add_action( 'save_post', array( $this, 'clear_cache' ) );
		add_filter( 'rest_request_before_callbacks', array( $this, 'detect_editor_rest_request' ), 10, 3 );
		add_action( 'wp_ajax_jzsa_download_image', array( $this, 'handle_download_image' ) );
		add_action( 'wp_ajax_nopriv_jzsa_download_image', array( $this, 'handle_download_image' ) );
		// The plugin itself is created on init, so the earliest hook still ahead is wp_loaded.
		add_action( 'wp_loaded', array( $this, 'handle_media_redirect' ) );
		add_action( 'wp_ajax_jzsa_refresh_urls', array( $this, 'handle_refresh_urls' ) );
		add_action( 'wp_ajax_jzsa_media_urls', array( $this, 'handle_media_urls' ) );
		add_action( 'wp_ajax_nopriv_jzsa_media_urls', array( $this, 'handle_media_urls' ) );
		add_action( 'wp_ajax_jzsa_activity', array( $this, 'handle_activity' ) );
		add_action( 'wp_ajax_nopriv_jzsa_activity', array( $this, 'handle_activity' ) );
		add_action( 'wp_ajax_nopriv_jzsa_refresh_urls', array( $this, 'handle_refresh_urls' ) );
		add_action( 'wp_ajax_jzsa_shortcode_preview', array( $this, 'handle_shortcode_preview' ) );
		add_action( 'wp_ajax_jzsa_clear_cache', array( $this, 'handle_clear_cache' ) );
		add_action( JZSA_Thumbnail_Files::CRON_HOOK, array( $this, 'store_thumbnail_files' ) );
		add_action( 'wp_ajax_jzsa_fetch_photo_meta', array( $this, 'handle_fetch_photo_meta' ) );
		add_action( 'wp_ajax_nopriv_jzsa_fetch_photo_meta', array( $this, 'handle_fetch_photo_meta' ) );
		add_action( 'wp_ajax_jzsa_fetch_album_chunk', array( $this, 'handle_fetch_album_chunk' ) );
		add_action( 'wp_ajax_nopriv_jzsa_fetch_album_chunk', array( $this, 'handle_fetch_album_chunk' ) );

		// Also load front-end gallery assets on our Guide page so the sample
		// shortcode preview works inside the admin.
		if ( is_admin() ) {
			add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_assets' ) );
		}
	}

	/**
	 * Enqueue front-end gallery assets on the plugin's Guide page in admin.
	 *
	 * @param string $hook Current admin page hook.
	 */
	public function enqueue_admin_assets( $hook ) {
		unset( $hook );

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only admin page routing check.
		$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';

		$preview_pages = array(
			JZSA_Admin_Pages::MENU_SLUG,
			JZSA_Admin_Pages::GOOGLE_SOURCE_SLUG,
			JZSA_Admin_Pages::ICLOUD_SOURCE_SLUG,
			JZSA_Admin_Pages::COMMUNITY_SLUG,
			JZSA_Admin_Pages::SETTINGS_SLUG,
		);
		if ( ! class_exists( 'JZSA_Admin_Pages' ) || ! in_array( $page, $preview_pages, true ) ) {
			return;
		}

		$this->enqueue_assets();
	}

	/**
	 * Keep the album scripts out of WP Rocket's "Delay JavaScript execution".
	 *
	 * WP Rocket matches each pattern as a regular expression against the whole
	 * script tag. Only pages that show an album are changed, so other pages keep
	 * the full delay.
	 *
	 * @param mixed $exclusions Exclusion patterns.
	 * @return mixed
	 */
	public function exclude_from_wp_rocket_delay_js( $exclusions ) {
		if ( ! $this->album_rendered || ! is_array( $exclusions ) ) {
			return $exclusions;
		}

		return array_merge(
			$exclusions,
			array(
				preg_quote( $this->get_plugin_dir_name(), '#' ),
				'jzsa-init-js',
				'jzsa-media-prefetch',
				'jquery-core-js',
				'jquery-migrate-js',
				'/jquery-?[0-9.]*(\.min|\.slim|\.slim\.min)?\.js',
			)
		);
	}

	/**
	 * Folder name of the plugin, as it appears in its asset URLs.
	 *
	 * @return string
	 */
	private function get_plugin_dir_name() {
		return basename( dirname( $this->plugin_file ) );
	}

	/**
	 * Enqueue CSS and JavaScript assets
	 *
	 */
	public function enqueue_assets() {
		// Swiper library (bundled locally)
		wp_enqueue_style(
			'swiper-css',
			plugins_url( 'assets/vendor/swiper/swiper-bundle.min.css', $this->plugin_file ),
			array(),
			'11.0.0'
		);

		wp_enqueue_script(
			'swiper-js',
			plugins_url( 'assets/vendor/swiper/swiper-bundle.min.js', $this->plugin_file ),
			array(),
			'11.0.0',
			true
		);

		// Plyr video player (bundled locally)
		wp_enqueue_style(
			'plyr-css',
			plugins_url( 'assets/vendor/plyr/plyr.css', $this->plugin_file ),
			array(),
			'3.7.8'
		);

		wp_enqueue_script(
			'plyr-js',
			plugins_url( 'assets/vendor/plyr/plyr.min.js', $this->plugin_file ),
			array(),
			'3.7.8',
			true
		);

		// Custom assets
		$style_version = $this->get_asset_version( 'assets/css/swiper-style.css' );
		$script_version = $this->get_asset_version( 'assets/js/swiper-init.js' );

		wp_enqueue_style(
			'jzsa-style',
			plugins_url( 'assets/css/swiper-style.css', $this->plugin_file ),
			array( 'swiper-css', 'plyr-css' ),
			$style_version
		);

		wp_enqueue_style(
			'jzsa-controls-tokens',
			plugins_url( 'assets/css/controls-tokens.css', $this->plugin_file ),
			array( 'jzsa-style' ),
			$this->get_asset_version( 'assets/css/controls-tokens.css' )
		);

		wp_enqueue_style(
			'jzsa-controls-styles',
			plugins_url( 'assets/css/controls-styles.css', $this->plugin_file ),
			array( 'jzsa-controls-tokens' ),
			$this->get_asset_version( 'assets/css/controls-styles.css' )
		);

		wp_enqueue_script(
			'jzsa-init',
			plugins_url( 'assets/js/swiper-init.js', $this->plugin_file ),
			array( 'jquery', 'swiper-js', 'plyr-js' ),
			$script_version,
			true
		);

		// Localize script for AJAX
		$download_nonce = wp_create_nonce( 'jzsa_download_nonce' );
		$preview_nonce  = wp_create_nonce( 'jzsa_shortcode_preview' );
		$refresh_nonce  = wp_create_nonce( 'jzsa_refresh_urls' );
		$chunk_nonce    = wp_create_nonce( 'jzsa_album_chunk' );

		$photo_meta_nonce = wp_create_nonce( 'jzsa_photo_meta' );

		wp_localize_script(
			'jzsa-init',
			'jzsaAjax',
			array(
				'ajaxUrl'           => admin_url( 'admin-ajax.php' ),
				'downloadNonce'     => $download_nonce,
				'previewNonce'      => $preview_nonce,
				'refreshNonce'      => $refresh_nonce,
				'chunkNonce'        => $chunk_nonce,
				'photoMetaNonce'    => $photo_meta_nonce,
				'plyrSvgUrl'        => plugins_url( 'assets/vendor/plyr/plyr.svg', $this->plugin_file ),
				// Speculatively warming the full-resolution cache only pays off if a viewer is
				// actually opened later. In the admin it never is: the Guide page alone renders
				// dozens of documentation samples nobody expands, and the Community page renders
				// browse-card previews, so the bet loses once per gallery. Visitor pages keep it.
				// is_admin() also covers the jzsa_shortcode_preview admin-ajax endpoint, so
				// Playground previews are included.
				'preloadFullImages' => ! is_admin(),
				'i18n'              => jzsa_get_frontend_i18n_strings(),
			)
		);
	}

	/**
	 * Build an asset version that busts caches when file content changes.
	 *
	 * @param string $relative_path Path relative to plugin root.
	 * @return string Version string.
	 */
	private function get_asset_version( $relative_path ) {
		$relative_path = ltrim( $relative_path, '/\\' );
		$full_path = plugin_dir_path( $this->plugin_file ) . $relative_path;

		if ( file_exists( $full_path ) ) {
			$mtime = filemtime( $full_path );
			if ( false !== $mtime ) {
				return JZSA_VERSION . '.' . intval( $mtime );
			}
		}

		return JZSA_VERSION;
	}

	/**
	 * Handle shortcode rendering
	 *
	 * @param array $atts Shortcode attributes
	 * @return string|null Rendered HTML or null
	 */
	public function handle_shortcode( $atts ) {
		if ( empty( $atts ) ) {
			return null;
		}

		// Extract album URL
		$album_url = isset( $atts['link'] ) ? $atts['link'] : ( isset( $atts[0] ) ? $atts[0] : null );

		if ( empty( $album_url ) ) {
			return null;
		}

		// The block editor never shows the rendered content it gets back when it
		// loads or saves a post, so the album is not fetched for it.
		if ( $this->is_editor_rest_request ) {
			return '';
		}

		$this->album_rendered = true;

		// Parse configuration from shortcode attributes
		$config = $this->parse_shortcode_config( $atts, $album_url );
		$config['album-access-token'] = $this->create_album_access_token( $config['album-url'] );

		// Smart caching: Check cache and expiration tracking
		$cache_key        = $this->get_cache_key( $album_url );
		$expiry_key       = $this->get_expiration_key( $album_url );
		$cached_data      = get_transient( $cache_key );
		$stored_expiry    = get_option( $expiry_key, 0 );
		$cache_duration   = $config['cache-refresh'] * 3600; // convert hours to seconds
		$should_refresh   = false;

		// Refresh if no cache OR if album-cache-refresh interval changed
		if ( false === $cached_data || (int) $stored_expiry !== $cache_duration ) {
			$should_refresh = true;
		}

		// Google caches from before paging (3.0.8 and older) hold at most one
		// 300-item page; refetch such a full page once to load the rest.
		if ( ! $should_refresh && $this->cache_lacks_total_count( $cached_data, $album_url ) ) {
			$should_refresh = true;
		}

		if ( ! $should_refresh && false !== $cached_data ) {
			// Use cached data - merge with current config
				$hydrated_cached_items = $this->hydrate_cached_photo_meta(
					$this->apply_photo_order( $cached_data['photos'], $config ),
					$album_url,
					$config['limit'],
					$config['show-videos']
				);
				$config['photos'] = $this->prepare_photo_urls(
					$hydrated_cached_items,
					$config['full-source-width'],
					$config['full-source-height'],
					$config['source-width'],
					$config['source-height'],
					$config['limit'],
					$config['show-videos']
				);
			$config['album-title']              = $cached_data['title'] ?? null;
			$config                             = $this->apply_album_total_count( $config, $cached_data );
			$config['show-deprecation-warning'] = $cached_data['is_deprecated'];
			$config['unplayable-videos']        = $this->unplayable_video_names( $cached_data['photos'] );
			$config                            = $this->apply_progressive_slider_loading_config( $config );

			return $this->renderer->render( $config );
		}

		// Fetch fresh data from provider (INPUT PHASE)
		$result = $this->get_provider_for_url( $album_url )->fetch_album( $album_url );

		if ( ! $result['success'] ) {
			// Before surfacing an error, try the long-lived stale backup so a
			// temporary Google Photos outage never empties the gallery for visitors.
			$backup_data = get_transient( $this->get_backup_cache_key( $album_url ) );
			if ( is_array( $backup_data ) && ! empty( $backup_data['photos'] ) ) {
				if ( defined( 'WP_DEBUG' ) && WP_DEBUG ) {
					// phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
					error_log( 'JZSA: Fresh fetch failed (' . $result['error'] . '), serving stale backup for: ' . $album_url );
				}
				// Restore the primary cache so subsequent requests use it directly.
				set_transient( $cache_key, $backup_data, $cache_duration );
				update_option( $expiry_key, $cache_duration, false );

				$hydrated_backup_items = $this->hydrate_cached_photo_meta(
					$this->apply_photo_order( $backup_data['photos'], $config ),
					$album_url,
					$config['limit'],
					$config['show-videos']
				);
				$config['photos'] = $this->prepare_photo_urls(
					$hydrated_backup_items,
					$config['full-source-width'],
					$config['full-source-height'],
					$config['source-width'],
					$config['source-height'],
					$config['limit'],
					$config['show-videos']
				);
				$config['album-title']              = $backup_data['title'] ?? null;
				$config                             = $this->apply_album_total_count( $config, $backup_data );
				$config['show-deprecation-warning'] = $backup_data['is_deprecated'];
				$config['unplayable-videos']        = $this->unplayable_video_names( $backup_data['photos'] );
				$config                            = $this->apply_progressive_slider_loading_config( $config );

				return $this->renderer->render( $config );
			}

			return $this->render_fetch_error( $result['error'], $album_url );
		}

		$fresh_cache_data = array(
			'title'         => $result['data']['title'] ?? null,
			'photos'        => $result['data']['photos'], // Base URLs without dimensions
			'is_deprecated' => $result['is_deprecated'],
			'total_count'   => $result['data']['total_count'] ?? null,
		);

		// Cache the fetched BASE photo URLs (without dimensions) and title.
		// This allows re-rendering with different sizes without re-fetching.
		list( $fresh_cache_data, $fresh_cache_ttl ) = $this->album_cache_entry( $album_url, $fresh_cache_data, $cache_duration );
		set_transient( $cache_key, $fresh_cache_data, $fresh_cache_ttl );
		$this->forget_photo_meta( $album_url, $fresh_cache_data['photos'] );

		// Keep a long-lived backup so a temporary future failure can still serve data.
		set_transient( $this->get_backup_cache_key( $album_url ), $fresh_cache_data, self::BACKUP_CACHE_TTL );
		$this->remember_media_map( $album_url, $result['data']['photos'] );

		// Store expiration duration for tracking
		update_option( $expiry_key, $cache_duration, false );

		// Prepare photos with dimensions and max count
			$hydrated_fresh_items = $this->hydrate_cached_photo_meta(
				$this->apply_photo_order( $result['data']['photos'], $config ),
				$album_url,
				$config['limit'],
				$config['show-videos']
			);
			$config['photos'] = $this->prepare_photo_urls(
				$hydrated_fresh_items,
				$config['full-source-width'],
				$config['full-source-height'],
				$config['source-width'],
				$config['source-height'],
				$config['limit'],
				$config['show-videos']
			);

		$config['album-title']              = $result['data']['title'] ?? null;
		$config                             = $this->apply_album_total_count( $config, $fresh_cache_data );
		$config['show-deprecation-warning'] = $result['is_deprecated'];
		$config['unplayable-videos']        = $this->unplayable_video_names( $result['data']['photos'] );
		$config                            = $this->apply_progressive_slider_loading_config( $config );

		// Render output (OUTPUT PHASE)
		return $this->renderer->render( $config );
	}

	/**
	 * Apply the mode-neutral viewer settings to missing concrete settings.
	 *
	 * Concrete lightbox-* and fullscreen-* parameters always win. When no
	 * viewer-* parameter is present this returns the original array unchanged.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return array Normalized shortcode attributes.
	 */
	private function apply_viewer_attribute_defaults( $atts, $viewer_model = 'modern' ) {
		if ( 'modern' === $viewer_model ) {
			$trigger_map = array( 'button' => 'button-only', 'click' => 'click', 'double-click' => 'double-click' );
			if ( isset( $atts['lightbox-trigger'] ) && ! isset( $atts['lightbox-toggle'] ) ) {
				$trigger = strtolower( trim( (string) $atts['lightbox-trigger'] ) );
				$atts['lightbox-toggle'] = isset( $trigger_map[ $trigger ] ) ? $trigger_map[ $trigger ] : 'button-only';
			}
			if ( isset( $atts['fullscreen-trigger'] ) && ! isset( $atts['fullscreen-toggle'] ) ) {
				$trigger = strtolower( trim( (string) $atts['fullscreen-trigger'] ) );
				$atts['fullscreen-toggle'] = isset( $trigger_map[ $trigger ] ) ? $trigger_map[ $trigger ] : 'button-only';
			}
		}
		if ( $this->has_non_empty_attribute( $atts, 'fullscreen-max-width' ) ) {
			$atts['fullscreen-display-max-width'] = $atts['fullscreen-max-width'];
		}
		if ( $this->has_non_empty_attribute( $atts, 'fullscreen-max-height' ) ) {
			$atts['fullscreen-display-max-height'] = $atts['fullscreen-max-height'];
		}

		// Obsolete alias: 'viewer-display-max-width'/'-height' predate the shorter
		// 'viewer-max-width'/'-height' names. The current name always wins when both are set.
		if ( ! $this->has_non_empty_attribute( $atts, 'viewer-max-width' ) && $this->has_non_empty_attribute( $atts, 'viewer-display-max-width' ) ) {
			$atts['viewer-max-width'] = $atts['viewer-display-max-width'];
		}
		if ( ! $this->has_non_empty_attribute( $atts, 'viewer-max-height' ) && $this->has_non_empty_attribute( $atts, 'viewer-display-max-height' ) ) {
			$atts['viewer-max-height'] = $atts['viewer-display-max-height'];
		}

		if ( 'modern' === $viewer_model && ( array_key_exists( 'viewer', $atts ) || array_key_exists( 'viewer-trigger', $atts ) || array_key_exists( 'viewer-toggle', $atts ) ) ) {
			$viewer_raw = strtolower( trim( (string) ( isset( $atts['viewer'] ) ? $atts['viewer'] : jzsa_get_default_viewer() ) ) );
			$toggle_raw = strtolower( trim( (string) ( isset( $atts['viewer-trigger'] ) ? $atts['viewer-trigger'] : ( isset( $atts['viewer-toggle'] ) ? $atts['viewer-toggle'] : 'button' ) ) ) );
			if ( 'both' === $viewer_raw ) {
				$viewer_raw = 'lightbox, fullscreen';
			}

			$toggle_map = array(
				'button'       => 'button-only',
				'click'        => 'click',
				'double-click' => 'double-click',
			);
			$concrete_toggle = isset( $toggle_map[ $toggle_raw ] ) ? $toggle_map[ $toggle_raw ] : 'button-only';

			$viewer_tokens = array_map( 'trim', explode( ',', $viewer_raw ) );
			$has_lightbox  = in_array( 'lightbox', $viewer_tokens, true );
			$has_fullscreen = in_array( 'fullscreen', $viewer_tokens, true );
			$is_disabled   = in_array( 'disabled', $viewer_tokens, true );

			if ( $is_disabled ) {
				$lb_mode = 'disabled';
				$fs_mode = 'disabled';
			} elseif ( $has_lightbox && $has_fullscreen ) {
				$lb_mode = 'button-only';
				$fs_mode = 'button-only';
				$lb_trigger = isset( $atts['lightbox-trigger'] ) ? strtolower( trim( (string) $atts['lightbox-trigger'] ) ) : 'button';
				$fs_trigger = isset( $atts['fullscreen-trigger'] ) ? strtolower( trim( (string) $atts['fullscreen-trigger'] ) ) : 'button';
				$gestures   = array( 'click', 'double-click' );
				if ( ! isset( $atts['viewer-trigger'] ) && ! isset( $atts['viewer-toggle'] ) ) {
					if ( in_array( $lb_trigger, $gestures, true ) && ! in_array( $fs_trigger, $gestures, true ) ) {
						$lb_mode = $lb_trigger;
					} elseif ( in_array( $fs_trigger, $gestures, true ) && ! in_array( $lb_trigger, $gestures, true ) ) {
						$fs_mode = $fs_trigger;
					}
				}
				$existing_lb = isset( $atts['lightbox-toggle'] ) ? strtolower( trim( (string) $atts['lightbox-toggle'] ) ) : $lb_mode;
				$existing_fs = isset( $atts['fullscreen-toggle'] ) ? strtolower( trim( (string) $atts['fullscreen-toggle'] ) ) : $fs_mode;
				if ( ! isset( $atts['viewer-trigger'] ) && ! isset( $atts['viewer-toggle'] ) && ! ( in_array( $existing_lb, $gestures, true ) && in_array( $existing_fs, $gestures, true ) ) ) {
					$lb_mode = in_array( $existing_lb, $gestures, true ) ? $existing_lb : 'button-only';
					$fs_mode = in_array( $existing_fs, $gestures, true ) ? $existing_fs : 'button-only';
				}
				$atts['lightbox-toggle']   = $lb_mode;
				$atts['fullscreen-toggle'] = $fs_mode;
			} elseif ( $has_fullscreen ) {
				$lb_mode = 'disabled';
				$fs_mode = $concrete_toggle;
			} else {
				$lb_mode = $concrete_toggle;
				$fs_mode = 'disabled';
			}

			if ( ! $this->has_non_empty_attribute( $atts, 'lightbox-toggle' ) ) {
				$atts['lightbox-toggle'] = $lb_mode;
			}
			if ( ! $this->has_non_empty_attribute( $atts, 'fullscreen-toggle' ) ) {
				$atts['fullscreen-toggle'] = $fs_mode;
			}
		}

		$viewer_pairs = array(
			'viewer-max-width'            => array( 'fullscreen-display-max-width', 'lightbox-max-width' ),
			'viewer-max-height'           => array( 'fullscreen-display-max-height', 'lightbox-max-height' ),
			'viewer-source-width'         => array( 'fullscreen-source-width', 'lightbox-source-width' ),
			'viewer-source-height'        => array( 'fullscreen-source-height', 'lightbox-source-height' ),
			'viewer-image-fit'            => array( 'fullscreen-image-fit', 'lightbox-image-fit' ),
			'viewer-background-color'     => array( 'fullscreen-background-color', 'lightbox-background-color' ),
			'viewer-corner-radius'        => array( 'fullscreen-corner-radius', 'lightbox-corner-radius' ),
			'viewer-controls-color'       => array( 'fullscreen-controls-color', 'lightbox-controls-color' ),
			'viewer-video-controls-color' => array( 'fullscreen-video-controls-color', 'lightbox-video-controls-color' ),
			'viewer-video-controls-autohide' => array( 'fullscreen-video-controls-autohide', 'lightbox-video-controls-autohide' ),
			'viewer-show-navigation'      => array( 'fullscreen-show-navigation', 'lightbox-show-navigation' ),
			'viewer-show-link-button'     => array( 'fullscreen-show-link-button', 'lightbox-show-link-button' ),
			'viewer-show-download-button' => array( 'fullscreen-show-download-button', 'lightbox-show-download-button' ),
			'viewer-open-target'          => array( 'fullscreen-open-target', 'lightbox-open-target' ),
			'viewer-open-tooltip'         => array( 'fullscreen-open-tooltip', 'lightbox-open-tooltip' ),
			'viewer-download-tooltip'     => array( 'fullscreen-download-tooltip', 'lightbox-download-tooltip' ),
			'viewer-activity'             => array( 'fullscreen-activity', 'lightbox-activity' ),
			'viewer-open-visibility'      => array( 'fullscreen-open-visibility', 'lightbox-open-visibility' ),
			'viewer-download-visibility'  => array( 'fullscreen-download-visibility', 'lightbox-download-visibility' ),
			'viewer-slideshow'            => array( 'fullscreen-slideshow', 'lightbox-slideshow' ),
			'viewer-slideshow-delay'      => array( 'fullscreen-slideshow-delay', 'lightbox-slideshow-delay' ),
			'viewer-slideshow-autoresume' => array( 'fullscreen-slideshow-autoresume', 'lightbox-slideshow-autoresume' ),
			'viewer-info-bottom'          => array( 'fullscreen-info-bottom', 'lightbox-info-bottom' ),
			'viewer-info-top'             => array( 'fullscreen-info-top', 'lightbox-info-top' ),
			'viewer-info-top-secondary'   => array( 'fullscreen-info-top-secondary', 'lightbox-info-top-secondary' ),
			'viewer-info-font-size'       => array( 'fullscreen-info-font-size', 'lightbox-info-font-size' ),
			'viewer-info-font-family'     => array( 'fullscreen-info-font-family', 'lightbox-info-font-family' ),
			'viewer-info-font-color'      => array( 'fullscreen-info-font-color', 'lightbox-info-font-color' ),
			'viewer-info-background-color'      => array( 'fullscreen-info-background-color', 'lightbox-info-background-color' ),
			'viewer-mosaic'               => array( 'fullscreen-mosaic', 'lightbox-mosaic' ),
			'viewer-mosaic-position'      => array( 'fullscreen-mosaic-position', 'lightbox-mosaic-position' ),
			'viewer-mosaic-layout'        => array( 'fullscreen-mosaic-layout', 'lightbox-mosaic-layout' ),
			'viewer-mosaic-count'         => array( 'fullscreen-mosaic-count', 'lightbox-mosaic-count' ),
			'viewer-mosaic-gap'           => array( 'fullscreen-mosaic-gap', 'lightbox-mosaic-gap' ),
			'viewer-mosaic-opacity'       => array( 'fullscreen-mosaic-opacity', 'lightbox-mosaic-opacity' ),
			'viewer-mosaic-background'    => array( 'fullscreen-mosaic-background', 'lightbox-mosaic-background' ),
			'viewer-mosaic-corner-radius' => array( 'fullscreen-mosaic-corner-radius', 'lightbox-mosaic-corner-radius' ),
		);

		foreach ( $viewer_pairs as $viewer_key => $concrete_keys ) {
			$allows_empty = in_array(
				$viewer_key,
				array( 'viewer-info-bottom', 'viewer-info-top', 'viewer-info-top-secondary' ),
				true
			);
			$viewer_is_set = $allows_empty
				? array_key_exists( $viewer_key, $atts )
				: $this->has_non_empty_attribute( $atts, $viewer_key );
			if ( ! $viewer_is_set ) {
				continue;
			}
			foreach ( $concrete_keys as $concrete_key ) {
				$concrete_is_set = $allows_empty
					? array_key_exists( $concrete_key, $atts )
					: $this->has_non_empty_attribute( $atts, $concrete_key );
				if ( ! $concrete_is_set ) {
					$atts[ $concrete_key ] = $atts[ $viewer_key ];
				}
			}
		}

		return $atts;
	}

	/**
	 * Classify raw shortcode attributes before aliases can obscure their origin.
	 *
	 * @param array $atts Raw shortcode attributes.
	 * @return string
	 */
	private function classify_viewer_attributes( $atts ) {
		foreach ( array_keys( $atts ) as $key ) {
			$key = strtolower( (string) $key );
			if ( 'viewer' === $key || 0 === strpos( $key, 'viewer-' ) ) {
				return 'modern';
			}
		}

		foreach ( array_keys( $atts ) as $key ) {
			$key = strtolower( (string) $key );
			if ( 0 === strpos( $key, 'lightbox-' ) || 0 === strpos( $key, 'fullscreen-' ) || 0 === strpos( $key, 'expanded-' ) ) {
				return 'legacy';
			}
		}

		return 'implicit';
	}

	/**
	 * Materialize the site default for a shortcode with no viewer selection.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return array
	 */
	private function apply_implicit_viewer_defaults( $atts ) {
		if ( 'fullscreen' === jzsa_get_default_viewer() ) {
			$atts['lightbox-toggle']   = 'disabled';
			$atts['fullscreen-toggle'] = 'button-only';
		} else {
			$atts['lightbox-toggle']   = 'button-only';
			$atts['fullscreen-toggle'] = 'disabled';
		}

		return $atts;
	}

	/**
	 * Preserve the effective 2.3.7 viewer behavior for raw legacy shortcodes.
	 *
	 * TODO(viewer-legacy-removal): Re-evaluate for a future major release only
	 * after the migration criteria in safe_upgrade.md are met.
	 *
	 * @param array $atts Normalized legacy attributes.
	 * @return array
	 */
	private function resolve_legacy_viewer_attributes( $atts ) {
		if ( ! isset( $atts['lightbox-toggle'] ) ) {
			$atts['lightbox-toggle'] = 'disabled';
		}
		if ( ! isset( $atts['fullscreen-toggle'] ) ) {
			$atts['fullscreen-toggle'] = 'disabled' === $this->parse_lightbox_toggle_mode( $atts ) ? 'button-only' : 'disabled';
		}

		// TODO(viewer-legacy-removal): Remove this fixed 2.3.7 pairing table with the resolver.
		$pairs = array(
			array( 'fullscreen-source-width', 'lightbox-source-width' ),
			array( 'fullscreen-source-height', 'lightbox-source-height' ),
			array( 'fullscreen-image-fit', 'lightbox-image-fit' ),
			array( 'fullscreen-controls-color', 'lightbox-controls-color' ),
			array( 'fullscreen-video-controls-color', 'lightbox-video-controls-color' ),
			array( 'fullscreen-video-controls-autohide', 'lightbox-video-controls-autohide' ),
			array( 'fullscreen-show-navigation', 'lightbox-show-navigation' ),
			array( 'fullscreen-show-link-button', 'lightbox-show-link-button' ),
			array( 'fullscreen-show-download-button', 'lightbox-show-download-button' ),
			array( 'fullscreen-open-target', 'lightbox-open-target' ),
			array( 'fullscreen-open-tooltip', 'lightbox-open-tooltip' ),
			array( 'fullscreen-download-tooltip', 'lightbox-download-tooltip' ),
			array( 'fullscreen-activity', 'lightbox-activity' ),
			array( 'fullscreen-open-visibility', 'lightbox-open-visibility' ),
			array( 'fullscreen-download-visibility', 'lightbox-download-visibility' ),
			array( 'fullscreen-slideshow', 'lightbox-slideshow' ),
			array( 'fullscreen-slideshow-delay', 'lightbox-slideshow-delay' ),
			array( 'fullscreen-slideshow-autoresume', 'lightbox-slideshow-autoresume' ),
		);

		foreach ( $pairs as $pair ) {
			$first_set  = $this->has_non_empty_attribute( $atts, $pair[0] );
			$second_set = $this->has_non_empty_attribute( $atts, $pair[1] );
			if ( $first_set && ! $second_set ) {
				$atts[ $pair[1] ] = $atts[ $pair[0] ];
			} elseif ( $second_set && ! $first_set ) {
				$atts[ $pair[0] ] = $atts[ $pair[1] ];
			}
		}

		return $atts;
	}


	/**
	 * Whether an attribute exists and contains a non-empty value.
	 *
	 * @param array  $atts Attributes.
	 * @param string $key  Attribute name.
	 * @return bool
	 */
	private function has_non_empty_attribute( $atts, $key ) {
		return isset( $atts[ $key ] ) && '' !== trim( (string) $atts[ $key ] );
	}

	/**
	 * Copy legacy viewer attributes into the current namespace when needed.
	 *
	 * This keeps old shortcodes working while the public API moves to viewer-*.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return array Shortcode attributes with legacy aliases normalized.
	 */
	private function normalize_legacy_viewer_attributes( $atts ) {
		$legacy_prefix = 'ex' . 'panded-';
		$current_pairs = array(
			'viewer-toggle'             => $legacy_prefix . 'toggle',
			'viewer-max-width'          => $legacy_prefix . 'max-width',
			'viewer-max-height'         => $legacy_prefix . 'max-height',
			'viewer-source-width'       => $legacy_prefix . 'source-width',
			'viewer-source-height'      => $legacy_prefix . 'source-height',
			'viewer-image-fit'          => $legacy_prefix . 'image-fit',
			'viewer-background-color'    => $legacy_prefix . 'background-color',
			'viewer-corner-radius'       => $legacy_prefix . 'corner-radius',
			'viewer-controls-color'      => $legacy_prefix . 'controls-color',
			'viewer-video-controls-color' => $legacy_prefix . 'video-controls-color',
			'viewer-video-controls-autohide' => $legacy_prefix . 'video-controls-autohide',
			'viewer-show-navigation'     => $legacy_prefix . 'show-navigation',
			'viewer-show-link-button'    => $legacy_prefix . 'show-link-button',
			'viewer-show-download-button' => $legacy_prefix . 'show-download-button',
			'viewer-slideshow'           => $legacy_prefix . 'slideshow',
			'viewer-slideshow-delay'     => $legacy_prefix . 'slideshow-delay',
			'viewer-slideshow-autoresume' => $legacy_prefix . 'slideshow-autoresume',
			'viewer-info-bottom'         => $legacy_prefix . 'info-bottom',
			'viewer-info-top'            => $legacy_prefix . 'info-top',
			'viewer-info-top-secondary'  => $legacy_prefix . 'info-top-secondary',
			'viewer-info-font-size'      => $legacy_prefix . 'info-font-size',
			'viewer-info-font-family'    => $legacy_prefix . 'info-font-family',
			'viewer-info-font-color'     => $legacy_prefix . 'info-font-color',
			'viewer-mosaic'              => $legacy_prefix . 'mosaic',
			'viewer-mosaic-position'     => $legacy_prefix . 'mosaic-position',
			'viewer-mosaic-layout'       => $legacy_prefix . 'mosaic-layout',
			'viewer-mosaic-count'        => $legacy_prefix . 'mosaic-count',
			'viewer-mosaic-gap'          => $legacy_prefix . 'mosaic-gap',
			'viewer-mosaic-opacity'      => $legacy_prefix . 'mosaic-opacity',
			'viewer-mosaic-background'   => $legacy_prefix . 'mosaic-background',
			'viewer-mosaic-corner-radius' => $legacy_prefix . 'mosaic-corner-radius',
		);

		foreach ( $current_pairs as $current_key => $legacy_key ) {
			if ( ! array_key_exists( $current_key, $atts ) && array_key_exists( $legacy_key, $atts ) ) {
				$atts[ $current_key ] = $atts[ $legacy_key ];
			}
		}

		return $atts;
	}

	/**
	 * Parse shortcode attributes into configuration array
	 *
	 * @param array  $atts Shortcode attributes
	 * @param string $url  Album URL
	 * @return array Configuration
	 */
	private function parse_shortcode_config( $atts, $url ) {
		// Collected before normalization, which adds resolved keys of its own.
		$unknown_attributes = $this->collect_unknown_attributes( $atts );
		$ignored_settings   = $this->collect_ignored_settings( $atts );

		$viewer_model = $this->classify_viewer_attributes( $atts );
		$atts = $this->map_open_download_attributes( $atts );
		$atts = $this->normalize_legacy_viewer_attributes( $atts );
		if ( 'implicit' === $viewer_model ) {
			$atts = $this->apply_implicit_viewer_defaults( $atts );
		} elseif ( 'legacy' === $viewer_model ) {
			// TODO(viewer-legacy-removal): Keep this as the only legacy sideways-inheritance call site.
			$atts = $this->resolve_legacy_viewer_attributes( $atts );
		}
		$atts = $this->apply_viewer_attribute_defaults( $atts, $viewer_model );
		$atts = $this->map_box_tokens( $atts );

		$mode                 = $this->parse_mode( $atts );
		$show_navigation      = $this->parse_bool( $atts, 'show-navigation', true );
		$show_link_button     = $this->parse_bool( $atts, 'show-link-button', false );
		$show_download_button = $this->parse_bool( $atts, 'show-download-button', false );
		$controls_color       = $this->parse_color( $atts, 'controls-color', '#ffffff' );
		$controls_style       = isset( $atts['controls-style'] ) && is_scalar( $atts['controls-style'] ) ? strtolower( trim( (string) $atts['controls-style'] ) ) : '';
		if ( ! in_array( $controls_style, array( 'classic', 'soft', 'circular', 'outline' ), true ) ) {
			$controls_style = jzsa_get_default_controls_style();
		}
		$video_controls_color = $this->parse_color( $atts, 'video-controls-color', '#00b2ff' );
		$video_controls_autohide = $this->parse_bool( $atts, 'video-controls-autohide', false );
		$info_font_size       = $this->parse_info_font_size( $atts, 'info-font-size', 12 );
		$info_font_family     = $this->parse_info_font_family( $atts, 'info-font-family', '' );
		$info_font_color      = $this->parse_color( $atts, 'info-font-color', '' );
		$info_background_color      = $this->parse_color( $atts, 'info-background-color', '' );
		// The dark halo around the letters is on by default only when the info
		// boxes have no background; with the default background it only blurs the text.
		$info_halo_effect     = $this->parse_bool( $atts, 'info-halo-effect', 'transparent' === strtolower( (string) $info_background_color ) );
		$info_top_halo_effect = $this->parse_optional_bool( $atts, 'info-top-halo-effect' );
		$info_top_secondary_halo_effect = $this->parse_optional_bool( $atts, 'info-top-secondary-halo-effect' );
		$info_bottom_halo_effect = $this->parse_optional_bool( $atts, 'info-bottom-halo-effect' );
		$gallery_info_bottom_halo_effect = $this->parse_optional_bool( $atts, 'gallery-info-bottom-halo-effect' );
		$album_title_halo_effect = $this->parse_optional_bool( $atts, 'album-title-halo-effect' );
		$info_wrap            = $this->parse_bool( $atts, 'info-wrap', false );
		$allowed_alignments   = array( 'left', 'center', 'right' );
		$info_text_align      = ( isset( $atts['info-text-align'] ) && in_array( $atts['info-text-align'], $allowed_alignments, true ) )
			? $atts['info-text-align']
			: 'center';
		$info_top_text_align           = ( isset( $atts['info-top-text-align'] ) && in_array( $atts['info-top-text-align'], $allowed_alignments, true ) )
			? $atts['info-top-text-align']
			: null;
		$info_top_secondary_text_align = ( isset( $atts['info-top-secondary-text-align'] ) && in_array( $atts['info-top-secondary-text-align'], $allowed_alignments, true ) )
			? $atts['info-top-secondary-text-align']
			: null;
		$info_bottom_text_align        = ( isset( $atts['info-bottom-text-align'] ) && in_array( $atts['info-bottom-text-align'], $allowed_alignments, true ) )
			? $atts['info-bottom-text-align']
			: null;
		$box_style_attributes = $this->collect_box_style_attributes( $atts );
		$slideshow_autoresume = $this->parse_slideshow_autoresume(
			$atts,
			array( 'slideshow-autoresume', 'slideshow-autoresume-timeout', 'slideshow-inactivity-timeout' )
		);

		// viewer-* sets the shared baseline for both Lightbox and Fullscreen.
		// apply_viewer_attribute_defaults (run above) already propagated each viewer-*
		// value to the matching lightbox-* and fullscreen-* key when that concrete key
		// was not explicitly set. Each mode therefore reads only its own key here and
		// falls back to the inline value (or its dedicated default for slideshow params).
		// There is no sideways inheritance between lightbox-* and fullscreen-*.

		$fullscreen_show_navigation = $this->has_non_empty_attribute( $atts, 'fullscreen-show-navigation' ) ? $this->parse_bool( $atts, 'fullscreen-show-navigation', false ) : $show_navigation;
		$lightbox_show_navigation   = $this->has_non_empty_attribute( $atts, 'lightbox-show-navigation' )   ? $this->parse_bool( $atts, 'lightbox-show-navigation', false )   : $show_navigation;

		$fullscreen_show_link_button = $this->has_non_empty_attribute( $atts, 'fullscreen-show-link-button' ) ? $this->parse_bool( $atts, 'fullscreen-show-link-button', false ) : $show_link_button;
		$lightbox_show_link_button   = $this->has_non_empty_attribute( $atts, 'lightbox-show-link-button' )   ? $this->parse_bool( $atts, 'lightbox-show-link-button', false )   : $show_link_button;

		$fullscreen_show_download_button = $this->has_non_empty_attribute( $atts, 'fullscreen-show-download-button' ) ? $this->parse_bool( $atts, 'fullscreen-show-download-button', false ) : $show_download_button;
		$lightbox_show_download_button   = $this->has_non_empty_attribute( $atts, 'lightbox-show-download-button' )   ? $this->parse_bool( $atts, 'lightbox-show-download-button', false )   : $show_download_button;

		// open="album|item" decides where the open button leads; the tooltips are
		// the optional text after the colon. Viewer modes fall back to the inline value.
		$open_target            = $this->parse_open_target( $atts, 'open-target', 'album' );
		$fullscreen_open_target = $this->parse_open_target( $atts, 'fullscreen-open-target', $open_target );
		$lightbox_open_target   = $this->parse_open_target( $atts, 'lightbox-open-target', $open_target );
		$open_tooltip            = isset( $atts['open-tooltip'] ) ? (string) $atts['open-tooltip'] : '';
		$fullscreen_open_tooltip = isset( $atts['fullscreen-open-tooltip'] ) ? (string) $atts['fullscreen-open-tooltip'] : $open_tooltip;
		$lightbox_open_tooltip   = isset( $atts['lightbox-open-tooltip'] ) ? (string) $atts['lightbox-open-tooltip'] : $open_tooltip;
		$download_tooltip            = isset( $atts['download-tooltip'] ) ? (string) $atts['download-tooltip'] : '';
		$fullscreen_download_tooltip = isset( $atts['fullscreen-download-tooltip'] ) ? (string) $atts['fullscreen-download-tooltip'] : $download_tooltip;
		$lightbox_download_tooltip   = isset( $atts['lightbox-download-tooltip'] ) ? (string) $atts['lightbox-download-tooltip'] : $download_tooltip;
		// activity="<words>: tooltip" (comments and reactions); viewer modes fall back to the inline value.
		$activity            = isset( $atts['activity'] ) ? self::parse_activity_value( (string) $atts['activity'] ) : null;
		$fullscreen_activity = isset( $atts['fullscreen-activity'] ) ? self::parse_activity_value( (string) $atts['fullscreen-activity'] ) : $activity;
		$lightbox_activity   = isset( $atts['lightbox-activity'] ) ? self::parse_activity_value( (string) $atts['lightbox-activity'] ) : $activity;

		// Visibility is the {always} or {hover} token: open="{this}{always}".
		$open_visibility                = isset( $atts['open-visibility'] ) ? (string) $atts['open-visibility'] : 'hover';
		$fullscreen_open_visibility     = isset( $atts['fullscreen-open-visibility'] ) ? (string) $atts['fullscreen-open-visibility'] : $open_visibility;
		$lightbox_open_visibility       = isset( $atts['lightbox-open-visibility'] ) ? (string) $atts['lightbox-open-visibility'] : $open_visibility;
		$download_visibility            = isset( $atts['download-visibility'] ) ? (string) $atts['download-visibility'] : 'hover';
		$fullscreen_download_visibility = isset( $atts['fullscreen-download-visibility'] ) ? (string) $atts['fullscreen-download-visibility'] : $download_visibility;
		$lightbox_download_visibility   = isset( $atts['lightbox-download-visibility'] ) ? (string) $atts['lightbox-download-visibility'] : $download_visibility;

		$fullscreen_controls_color = $this->has_non_empty_attribute( $atts, 'fullscreen-controls-color' ) ? $this->parse_color( $atts, 'fullscreen-controls-color', '' ) : $controls_color;
		$lightbox_controls_color   = $this->has_non_empty_attribute( $atts, 'lightbox-controls-color' )   ? $this->parse_color( $atts, 'lightbox-controls-color', '' )   : $controls_color;

		$fullscreen_video_controls_color = $this->has_non_empty_attribute( $atts, 'fullscreen-video-controls-color' ) ? $this->parse_color( $atts, 'fullscreen-video-controls-color', '' ) : $video_controls_color;
		$lightbox_video_controls_color   = $this->has_non_empty_attribute( $atts, 'lightbox-video-controls-color' )   ? $this->parse_color( $atts, 'lightbox-video-controls-color', '' )   : $video_controls_color;

		$fullscreen_video_controls_autohide = $this->has_non_empty_attribute( $atts, 'fullscreen-video-controls-autohide' ) ? $this->parse_bool( $atts, 'fullscreen-video-controls-autohide', false ) : $video_controls_autohide;
		$lightbox_video_controls_autohide   = $this->has_non_empty_attribute( $atts, 'lightbox-video-controls-autohide' )   ? $this->parse_bool( $atts, 'lightbox-video-controls-autohide', false )   : $video_controls_autohide;

		$fullscreen_info_font_size   = isset( $atts['fullscreen-info-font-size'] )   ? $this->parse_info_font_size( $atts, 'fullscreen-info-font-size', $info_font_size ) : $info_font_size;
		$fullscreen_info_font_family = isset( $atts['fullscreen-info-font-family'] ) ? $this->parse_info_font_family( $atts, 'fullscreen-info-font-family', $info_font_family ) : $info_font_family;
		$fullscreen_info_font_color  = isset( $atts['fullscreen-info-font-color'] )  ? $this->parse_color( $atts, 'fullscreen-info-font-color', '' ) : $info_font_color;
		$fullscreen_info_background_color  = isset( $atts['fullscreen-info-background-color'] )  ? $this->parse_color( $atts, 'fullscreen-info-background-color', '' ) : $info_background_color;
		$lightbox_info_font_size      = isset( $atts['lightbox-info-font-size'] )   ? $this->parse_info_font_size( $atts, 'lightbox-info-font-size', $info_font_size ) : $info_font_size;
		$lightbox_info_font_family    = isset( $atts['lightbox-info-font-family'] ) ? $this->parse_info_font_family( $atts, 'lightbox-info-font-family', $info_font_family ) : $info_font_family;
		$lightbox_info_font_color     = isset( $atts['lightbox-info-font-color'] )  ? $this->parse_color( $atts, 'lightbox-info-font-color', '' ) : $info_font_color;
		$lightbox_info_background_color     = isset( $atts['lightbox-info-background-color'] )  ? $this->parse_color( $atts, 'lightbox-info-background-color', '' ) : $info_background_color;

		$fullscreen_slideshow_autoresume = $this->has_non_empty_attribute( $atts, 'fullscreen-slideshow-autoresume' )
			? $this->parse_slideshow_autoresume( $atts, array( 'fullscreen-slideshow-autoresume' ) )
			: $slideshow_autoresume;
		$lightbox_slideshow_autoresume   = $this->has_non_empty_attribute( $atts, 'lightbox-slideshow-autoresume' )
			? $this->parse_slideshow_autoresume( $atts, array( 'lightbox-slideshow-autoresume' ) )
			: $slideshow_autoresume;

		// Slideshow params fall back to 'disabled', not the inline slideshow value.
		$lightbox_slideshow_mode  = $this->has_non_empty_attribute( $atts, 'lightbox-slideshow' ) ? $this->parse_slideshow_mode_val( $atts['lightbox-slideshow'] ) : 'disabled';
		$lightbox_slideshow_delay = $this->parse_delay_range( $this->has_non_empty_attribute( $atts, 'lightbox-slideshow-delay' ) ? $atts['lightbox-slideshow-delay'] : self::DEFAULT_SLIDESHOW_DELAY_RANGE );

		$lightbox_mode  = $this->parse_lightbox_toggle_mode( $atts );
		$fullscreen_mode = $this->parse_fullscreen_toggle_mode( $atts );

		$config = array(
			// URL
			'album-url' => $url,

			// Dimensions
			'width'           => $this->parse_dimension( $atts, 'width', self::DEFAULT_WIDTH ),
			'height'          => $this->parse_dimension( $atts, 'height', self::DEFAULT_HEIGHT ),
			// Track whether width/height were explicitly set in shortcode.
			'width-explicit'  => isset( $atts['width'] ),
			'height-explicit' => isset( $atts['height'] ),
			'source-width'              => $this->parse_source_dim( $atts, 'source-width', self::DEFAULT_SOURCE_WIDTH ),
			'source-height'             => $this->parse_source_dim( $atts, 'source-height', self::DEFAULT_SOURCE_HEIGHT ),
			'fullscreen-source-width'   => $this->parse_source_dim( $atts, 'fullscreen-source-width', self::DEFAULT_FULLSCREEN_SOURCE_WIDTH ),
			'fullscreen-source-height'  => $this->parse_source_dim( $atts, 'fullscreen-source-height', self::DEFAULT_FULLSCREEN_SOURCE_HEIGHT ),
			'lightbox-source-width'     => $this->parse_source_dim( $atts, 'lightbox-source-width', self::DEFAULT_VIEWER_SOURCE_WIDTH ),
			'lightbox-source-height'    => $this->parse_source_dim( $atts, 'lightbox-source-height', self::DEFAULT_VIEWER_SOURCE_HEIGHT ),
			'fullscreen-display-max-width'  => $this->parse_optional_positive_int( $atts, 'fullscreen-display-max-width' ),
			'fullscreen-display-max-height' => $this->parse_optional_positive_int( $atts, 'fullscreen-display-max-height' ),
			// Slideshow (normal mode)
			'slideshow'       => $this->parse_slideshow_mode( $atts, 'slideshow' ),
			'slideshow-delay' => $this->parse_delay_range( isset( $atts['slideshow-delay'] ) ? $atts['slideshow-delay'] : self::DEFAULT_SLIDESHOW_DELAY_RANGE ),
			'start-at'       => $this->parse_start_at( $atts ),
			'order'          => $this->parse_order( $atts ),

			'fullscreen-slideshow'       => $this->has_non_empty_attribute( $atts, 'fullscreen-slideshow' ) ? $this->parse_slideshow_mode_val( $atts['fullscreen-slideshow'] ) : 'disabled',
			'fullscreen-slideshow-delay' => $this->parse_delay_range( $this->has_non_empty_attribute( $atts, 'fullscreen-slideshow-delay' ) ? $atts['fullscreen-slideshow-delay'] : self::DEFAULT_FULLSCREEN_SLIDESHOW_DELAY ),
			'lightbox-slideshow'         => $lightbox_slideshow_mode,
			'lightbox-slideshow-delay'   => $lightbox_slideshow_delay,

			// Slideshow autoresume (backward compat: slideshow-autoresume-timeout, slideshow-inactivity-timeout)
			'slideshow-autoresume'            => $slideshow_autoresume,
			'fullscreen-slideshow-autoresume' => $fullscreen_slideshow_autoresume,
			'lightbox-slideshow-autoresume'   => $lightbox_slideshow_autoresume,

			// Cache refresh interval in hours (default: 168 = 7 days)
			'cache-refresh' => $this->parse_cache_refresh( $atts ),

				// Display
				'mode'                 => $mode,
				'background-color'     => $this->parse_color( $atts, 'background-color', 'transparent' ),
				'fullscreen-background-color' => $this->parse_color( $atts, 'fullscreen-background-color', '' ),
				'controls-color'       => $controls_color,
				'controls-style'       => $controls_style,
				'fullscreen-controls-color' => $fullscreen_controls_color,
				'video-controls-color' => $video_controls_color,
				'fullscreen-video-controls-color' => $fullscreen_video_controls_color,
				'image-fit'            => $this->parse_image_fit( $atts ),
				'fullscreen-image-fit' => $this->parse_fullscreen_image_fit( $atts ),
				'fullscreen-corner-radius' => $this->parse_optional_non_negative_int( $atts, 'fullscreen-corner-radius' ),
				'fullscreen-toggle'          => $fullscreen_mode,
				'interaction-lock'     => $this->parse_bool( $atts, 'interaction-lock', false ),
				'show-navigation'      => $show_navigation,
				'fullscreen-show-navigation' => $fullscreen_show_navigation,
				'show-link-button'     => $show_link_button,
				'show-download-button' => $show_download_button,
				'fullscreen-show-link-button'     => $fullscreen_show_link_button,
				'fullscreen-show-download-button' => $fullscreen_show_download_button,
				'open-target'                     => $open_target,
				'fullscreen-open-target'          => $fullscreen_open_target,
				'lightbox-open-target'            => $lightbox_open_target,
				'open-tooltip'                    => $open_tooltip,
				'fullscreen-open-tooltip'         => $fullscreen_open_tooltip,
				'lightbox-open-tooltip'           => $lightbox_open_tooltip,
				'download-tooltip'                => $download_tooltip,
				'fullscreen-download-tooltip'     => $fullscreen_download_tooltip,
				'lightbox-download-tooltip'       => $lightbox_download_tooltip,
				'activity'                        => $activity,
				'fullscreen-activity'             => $fullscreen_activity,
				'lightbox-activity'               => $lightbox_activity,
				'open-visibility'                 => $open_visibility,
				'fullscreen-open-visibility'      => $fullscreen_open_visibility,
				'lightbox-open-visibility'        => $lightbox_open_visibility,
				'download-visibility'             => $download_visibility,
				'fullscreen-download-visibility'  => $fullscreen_download_visibility,
				'lightbox-download-visibility'    => $lightbox_download_visibility,
				'download-size-warning' => $this->parse_download_warning_size_mb( $atts ),

				// Lightbox: an alternative to native fullscreen. Instead of the browser
				// taking over the screen, the album opens in a dimmed overlay on top of
				// the page, in a size-capped box. The lightbox-* params below let authors
				// tune the lightbox experience independently from the fullscreen experience.
				// viewer-* values serve as the shared baseline; lightbox-* and fullscreen-*
				// each override only their own mode. There is no sideways inheritance.
				'lightbox-toggle'           => $lightbox_mode,
				'lightbox-image-fit'        => $this->parse_lightbox_image_fit( $atts ),
				'lightbox-max-width'        => $this->parse_optional_positive_int( $atts, 'lightbox-max-width' ),
				'lightbox-max-height'       => $this->parse_optional_positive_int( $atts, 'lightbox-max-height' ),
				'lightbox-fullscreen'       => isset( $atts['lightbox-fullscreen'] )
					? ( 'button' === strtolower( trim( (string) $atts['lightbox-fullscreen'] ) ) ? 'button' : 'disabled' )
					: ( ( 'disabled' !== $lightbox_mode && 'disabled' !== $fullscreen_mode ) ? 'button' : 'disabled' ),
				'lightbox-background-color' => $this->parse_color( $atts, 'lightbox-background-color', '' ),
				'lightbox-backdrop-color'   => $this->parse_color( $atts, 'lightbox-backdrop-color', '' ),
				'lightbox-corner-radius'    => isset( $atts['lightbox-corner-radius'] ) ? max( 0, intval( $atts['lightbox-corner-radius'] ) ) : 0,
				'lightbox-controls-color'           => $lightbox_controls_color,
				'lightbox-video-controls-color'     => $lightbox_video_controls_color,
				'lightbox-video-controls-autohide'  => $lightbox_video_controls_autohide,
				'lightbox-show-navigation'          => $lightbox_show_navigation,
				'lightbox-show-link-button'         => $lightbox_show_link_button,
				'lightbox-show-download-button'     => $lightbox_show_download_button,

				// Entry count
				'limit'                => $this->parse_limit( $atts ),
				'limit-explicit'       => isset( $atts['limit'] ) && intval( $atts['limit'] ) > 0,

			// Video controls
			'video-controls-autohide' => $video_controls_autohide,
			'fullscreen-video-controls-autohide' => $fullscreen_video_controls_autohide,
			'lightbox-video-controls-autohide' => $lightbox_video_controls_autohide,

			// Video support
			'show-videos'            => $this->parse_bool( $atts, 'show-videos', true ),

			// Gallery mode (thumbnail layout)
			'gallery-layout'         => $this->parse_gallery_layout( $atts ),
			'gallery-sizing'         => $this->parse_gallery_sizing( $atts ),
			'gallery-video-inline'   => $this->parse_bool( $atts, 'gallery-video-inline', true ),
			'viewer-video-autoplay'  => $this->parse_bool( $atts, 'viewer-video-autoplay', false ),
			'gallery-columns'        => $this->parse_gallery_int( $atts, 'gallery-columns', 3 ),
			'gallery-columns-tablet' => $this->parse_gallery_int( $atts, 'gallery-columns-tablet', 2 ),
			'gallery-columns-mobile' => $this->parse_gallery_int( $atts, 'gallery-columns-mobile', 1 ),
			'gallery-row-height'     => $this->parse_gallery_row_height( $atts ),
			'gallery-rows'           => $this->parse_gallery_rows( $atts ),
			'gallery-scrollable'     => $this->parse_bool( $atts, 'gallery-scrollable', false ),
			'gallery-buttons-on-mobile' => $this->parse_gallery_buttons_on_mobile( $atts ),
			'gallery-gap'            => $this->parse_gallery_gap( $atts ),
			'gallery-caption-gap'    => $this->parse_gallery_caption_gap( $atts ),

			// Mosaic (thumbnail strip alongside the main gallery)
			'mosaic'          => $this->parse_bool( $atts, 'mosaic', false ),
			'mosaic-position' => $this->parse_mosaic_position( $atts ),
			'mosaic-count'    => $this->parse_mosaic_count( $atts ),
			'mosaic-gap'      => $this->parse_mosaic_gap( $atts ),
			'mosaic-opacity'  => $this->parse_mosaic_opacity( $atts ),
			'mosaic-background'  => $this->parse_color( $atts, 'mosaic-background', '' ),
			'fullscreen-mosaic'          => $this->parse_fullscreen_mosaic_enabled( $atts ),
			'fullscreen-mosaic-position' => $this->parse_mosaic_position( $atts, 'fullscreen-mosaic-position' ),
			'fullscreen-mosaic-layout'   => $this->parse_fullscreen_mosaic_layout( $atts ),
			'fullscreen-mosaic-count'    => $this->parse_mosaic_count( $atts, 'fullscreen-mosaic-count' ),
			'fullscreen-mosaic-gap'      => $this->parse_mosaic_gap( $atts, 'fullscreen-mosaic-gap' ),
			'fullscreen-mosaic-opacity'  => $this->parse_mosaic_opacity( $atts, 'fullscreen-mosaic-opacity' ),
			'fullscreen-mosaic-background' => $this->parse_color( $atts, 'fullscreen-mosaic-background', '' ),
			'lightbox-mosaic'            => $this->parse_bool( $atts, 'lightbox-mosaic', false ),
			'lightbox-mosaic-position'   => $this->parse_mosaic_position( $atts, 'lightbox-mosaic-position' ),
			'lightbox-mosaic-layout'     => $this->parse_fullscreen_mosaic_layout( $atts, 'lightbox-mosaic-layout' ),
			'lightbox-mosaic-count'      => $this->parse_mosaic_count( $atts, 'lightbox-mosaic-count' ),
			'lightbox-mosaic-gap'        => $this->parse_mosaic_gap( $atts, 'lightbox-mosaic-gap' ),
			'lightbox-mosaic-opacity'    => $this->parse_mosaic_opacity( $atts, 'lightbox-mosaic-opacity' ),
			'lightbox-mosaic-background' => $this->parse_color( $atts, 'lightbox-mosaic-background', '' ),

			// Visual style
			'corner-radius'        => $this->parse_corner_radius( $atts ),
			'mosaic-corner-radius' => $this->parse_mosaic_corner_radius( $atts ),
			'fullscreen-mosaic-corner-radius' => $this->parse_mosaic_corner_radius( $atts, 'fullscreen-mosaic-corner-radius' ),
			'lightbox-mosaic-corner-radius' => $this->parse_mosaic_corner_radius( $atts, 'lightbox-mosaic-corner-radius' ),
				'info-font-size'       => $info_font_size,
				'fullscreen-info-font-size' => $fullscreen_info_font_size,
				'lightbox-info-font-size' => $lightbox_info_font_size,
				'info-font-family'     => $info_font_family,
				'fullscreen-info-font-family' => $fullscreen_info_font_family,
				'lightbox-info-font-family' => $lightbox_info_font_family,
				'info-font-color'      => $info_font_color,
				'info-background-color'      => $info_background_color,
				'fullscreen-info-font-color' => $fullscreen_info_font_color,
				'fullscreen-info-background-color' => $fullscreen_info_background_color,
				'lightbox-info-font-color' => $lightbox_info_font_color,
				'lightbox-info-background-color' => $lightbox_info_background_color,
				'info-halo-effect'     => $info_halo_effect,
				'info-top-halo-effect' => $info_top_halo_effect,
				'info-top-secondary-halo-effect' => $info_top_secondary_halo_effect,
				'info-bottom-halo-effect' => $info_bottom_halo_effect,
				'gallery-info-bottom-halo-effect' => $gallery_info_bottom_halo_effect,
				'album-title-halo-effect' => $album_title_halo_effect,
				'info-wrap'            => $info_wrap,
				'box-style-attributes' => $box_style_attributes,
			'info-text-align'                => $info_text_align,
			'info-top-text-align'            => $info_top_text_align,
			'info-top-secondary-text-align'  => $info_top_secondary_text_align,
			'info-bottom-text-align'         => $info_bottom_text_align,

			// Info boxes - format strings with placeholders like {date} resolved per photo.
			// Backward compat: show-name="true" maps to ="{name}".
		) + $this->build_info_box_config( $atts, $mode );

		$config['unknown-attributes'] = $unknown_attributes;
		$config['ignored-settings']   = $ignored_settings;

		list( $config['full-source-width'], $config['full-source-height'] ) = $this->resolve_full_source_dimensions( $config );

		return $config;
	}

	/**
	 * Resolve the dimensions of the single "full" image variant.
	 *
	 * Every photo carries one preview URL and one full URL. The full one is what a viewer
	 * displays and what `data-full-src` warms, so its size must come from the viewer that is
	 * actually enabled. Reading `fullscreen-source-*` unconditionally, as this used to, let a
	 * fullscreen parameter decide what a lightbox-only gallery shows and left `lightbox-source-*`
	 * with no effect at all, which the viewer mode isolation invariant forbids.
	 *
	 * This is not sideways inheritance: each mode's own parameter drives its own display. With
	 * both modes enabled one URL has to serve both, and the larger of the two is the only choice
	 * that lets neither mode degrade the other. With neither enabled no viewer can ever open, so
	 * the preview size is used, the two URLs become identical, and the renderer stops emitting
	 * `data-full-src` for that gallery.
	 *
	 * @param array $config Parsed shortcode config with both toggles already resolved.
	 * @return array Width and height, in that order.
	 */
	private function resolve_full_source_dimensions( $config ) {
		$lightbox_on   = 'disabled' !== $config['lightbox-toggle'];
		$fullscreen_on = 'disabled' !== $config['fullscreen-toggle'];

		if ( $lightbox_on && $fullscreen_on ) {
			return array(
				max( $config['lightbox-source-width'], $config['fullscreen-source-width'] ),
				max( $config['lightbox-source-height'], $config['fullscreen-source-height'] ),
			);
		}

		if ( $lightbox_on ) {
			return array( $config['lightbox-source-width'], $config['lightbox-source-height'] );
		}

		if ( $fullscreen_on ) {
			return array( $config['fullscreen-source-width'], $config['fullscreen-source-height'] );
		}

		return array( $config['source-width'], $config['source-height'] );
	}

	/**
	 * Collect shortcode attribute names the plugin does not recognize.
	 *
	 * Unknown attributes are dropped silently while parsing, so a typo such as
	 * "viewer-display-max-widht" renders a gallery that simply ignores the
	 * setting, with nothing anywhere to explain why. The names collected here
	 * drive an administrator-only notice in the rendered output.
	 *
	 * The canonical order is the same set of names the Playground validator
	 * accepts, and a unit test keeps the two in sync, so this notice and the
	 * Playground always agree on what counts as a known parameter.
	 *
	 * @param array $atts Raw shortcode attributes, before any normalization.
	 * @return array Unknown attribute names, in the order they were written.
	 */
	private function collect_unknown_attributes( $atts ) {
		if ( ! is_array( $atts ) ) {
			return array();
		}

		$known   = JZSA_Shortcode_Tools::canonical_attribute_order();
		$unknown = array();

		foreach ( array_keys( $atts ) as $name ) {
			// Positional attributes arrive under integer keys and carry the album link.
			if ( ! is_string( $name ) ) {
				continue;
			}
			if ( in_array( $name, $known, true ) || in_array( $name, $unknown, true ) ) {
				continue;
			}
			$unknown[] = $name;
		}

		return $unknown;
	}

	/**
	 * Settings the shortcode asks for but that do nothing: an open, download
	 * or activity value that is not valid, and setting tokens written into a
	 * text that does not understand them (info-top="{gap-8}{date}").
	 *
	 * @param array $atts Raw shortcode attributes.
	 * @return string[] One readable entry per problem, such as 'info-top: {gap-8}'.
	 */
	private function collect_ignored_settings( $atts ) {
		if ( ! is_array( $atts ) ) {
			return array();
		}

		$ignored = array();
		$groups  = self::box_token_groups();
		foreach ( $atts as $name => $value ) {
			if ( ! is_string( $name ) || ! is_scalar( $value ) ) {
				continue;
			}
			$value = (string) $value;
			$base  = preg_replace( '/^(viewer|lightbox|fullscreen)-/', '', $name );

			if ( in_array( $base, array( 'open', 'download' ), true ) ) {
				if ( null === self::parse_open_download_value( $base, $value ) ) {
					$ignored[] = $name . '="' . $value . '"';
				}
				continue;
			}
			if ( 'activity' === $base ) {
				if ( ! self::is_valid_activity_value( $value ) ) {
					$ignored[] = $name . '="' . $value . '"';
				}
				continue;
			}

			$key = 0 === strpos( $name, 'viewer-' ) ? $base : $name;
			if ( isset( $groups[ $key ] ) && false !== strpos( $value, '{' ) ) {
				$parsed = self::parse_box_tokens( $value, $groups[ $key ] );
				foreach ( array_unique( $parsed['ignored'] ) as $token ) {
					$ignored[] = $name . ': ' . $token;
				}
			}
		}

		return $ignored;
	}

	/**
	 * Build the info box sub-array for the shortcode config.
	 * Extracted to keep the main config array readable.
	 *
	 * @param array $atts Raw shortcode attributes.
	 * @return array
	 */
	private function build_info_box_config( $atts, $mode ) {
		// Default for info-bottom: derive from legacy show-counter / show-title attributes when not set.
		$show_counter_compat = $this->parse_bool( $atts, 'show-counter', true );
		$show_title_compat   = $this->parse_bool( $atts, 'show-title', false );
		$is_gallery_mode     = 'gallery' === $mode;
		$b1_default          = $is_gallery_mode
			? ''
			: $this->build_legacy_info_bottom_default( $show_title_compat, $show_counter_compat );

		$b1  = $this->parse_info_box( $atts, 'info-bottom', $b1_default );
		$t1  = $this->parse_info_box( $atts, array( 'info-top', 'info-top-1' ), '' );
		$t2  = $this->parse_info_box( $atts, array( 'info-top-secondary', 'info-top-2' ), '' );
		$gpb = $this->parse_info_box( $atts, array( 'gallery-info-bottom', 'gallery-page-bottom' ), $is_gallery_mode ? '{page} / {pages}' : '' );
		$fullscreen_b1_default = $is_gallery_mode ? '{item} / {items}' : $b1;

		// Backward compat: accept fullscreen-show-title / fullscreen-show-counter
		// silently for legacy shortcodes. Modern info-bottom params still win when mixed.
		if (
			! isset( $atts['info-bottom'] ) &&
			! isset( $atts['fullscreen-info-bottom'] ) &&
			( isset( $atts['fullscreen-show-title'] ) || isset( $atts['fullscreen-show-counter'] ) )
		) {
			$fullscreen_show_title_compat = isset( $atts['fullscreen-show-title'] )
				? $this->parse_bool( $atts, 'fullscreen-show-title', false )
				: $show_title_compat;
			$fullscreen_show_counter_compat = isset( $atts['fullscreen-show-counter'] )
				? $this->parse_bool( $atts, 'fullscreen-show-counter', false )
				: $show_counter_compat;
			$fullscreen_b1_default = $this->build_legacy_info_bottom_default(
				$fullscreen_show_title_compat,
				$fullscreen_show_counter_compat
			);
		}

		// Backward compat: in gallery mode, legacy show-title / show-counter control
		// the page pill, not per-tile overlays.
		if (
			$is_gallery_mode &&
			! isset( $atts['gallery-info-bottom'] ) &&
			! isset( $atts['gallery-page-bottom'] ) &&
			( isset( $atts['show-title'] ) || isset( $atts['show-counter'] ) )
		) {
			$gpb = $this->build_legacy_gallery_info_bottom_default( $show_title_compat, $show_counter_compat );
		}

		$fullscreen_info_bottom = $this->parse_info_box( $atts, 'fullscreen-info-bottom', $fullscreen_b1_default );
		$fullscreen_info_top = $this->parse_info_box( $atts, array( 'fullscreen-info-top', 'fullscreen-info-top-1' ), $t1 );
		$fullscreen_info_top_secondary = $this->parse_info_box( $atts, array( 'fullscreen-info-top-secondary', 'fullscreen-info-top-2' ), $t2 );

		return array(
			'info-bottom'                     => $b1,
			'fullscreen-info-bottom'          => $fullscreen_info_bottom,
			'lightbox-info-bottom'            => $this->parse_info_box( $atts, 'lightbox-info-bottom', $b1 ),
			'info-top'                        => $t1,
			'fullscreen-info-top'             => $fullscreen_info_top,
			'lightbox-info-top'               => $this->parse_info_box( $atts, 'lightbox-info-top', $t1 ),
			'info-top-secondary'              => $t2,
			'fullscreen-info-top-secondary'  => $fullscreen_info_top_secondary,
			'lightbox-info-top-secondary'    => $this->parse_info_box( $atts, 'lightbox-info-top-secondary', $t2 ),
			'gallery-info-bottom'             => $gpb,
			'gallery-caption'                 => $this->parse_info_box( $atts, 'gallery-caption', '' ),
			'album-heading'                   => $this->parse_album_text( $atts, 'album-heading', '{album-title}' ),
			'album-heading-text-align'        => ( isset( $atts['album-heading-text-align'] ) && in_array( $atts['album-heading-text-align'], array( 'left', 'center', 'right' ), true ) )
				? $atts['album-heading-text-align']
				: 'left',
			'album-heading-indent'            => $this->parse_album_text_indent( $atts, 'album-heading-indent' ),
			'album-heading-position'          => $this->parse_album_text_position( $atts, 'album-heading-position', 'top' ),
			'album-heading-gap'               => $this->parse_album_text_gap( $atts, 'album-heading-gap' ),
			/* translators: {source} is a placeholder, keep it as it is. */
			'album-link'                      => $this->parse_album_text( $atts, 'album-link', __( 'Open album in {source}', 'janzeman-shared-albums-for-google-photos' ) ),
			'album-more-link'                 => $this->parse_album_more_link( $atts ),
			'album-more-link-position'        => ( isset( $atts['album-more-link-position'] ) && in_array( $atts['album-more-link-position'], array( 'top', 'bottom', 'both' ), true ) )
				? $atts['album-more-link-position']
				: 'both',
			'album-link-text-align'           => ( isset( $atts['album-link-text-align'] ) && in_array( $atts['album-link-text-align'], array( 'left', 'center', 'right' ), true ) )
				? $atts['album-link-text-align']
				: 'left',
			'album-link-indent'               => $this->parse_album_text_indent( $atts, 'album-link-indent' ),
			'album-link-position'             => $this->parse_album_text_position( $atts, 'album-link-position', 'bottom' ),
			'album-link-gap'                  => $this->parse_album_text_gap( $atts, 'album-link-gap' ),
		);
	}

	/**
	 * Derive the legacy bottom-center display string from old title/counter flags.
	 *
	 * @param bool $show_title   Whether to show album title.
	 * @param bool $show_counter Whether to show item counter.
	 * @return string
	 */
	private function build_legacy_info_bottom_default( $show_title, $show_counter ) {
		if ( $show_title && $show_counter ) {
			return '{album-title}: {item} / {items}';
		}

		if ( $show_title ) {
			return '{album-title}';
		}

		if ( $show_counter ) {
			return '{item} / {items}';
		}

		return '';
	}

	/**
	 * Derive the legacy gallery page-bar display string from old title/counter flags.
	 *
	 * @param bool $show_title   Whether to show album title.
	 * @param bool $show_counter Whether to show page counter.
	 * @return string
	 */
	private function build_legacy_gallery_info_bottom_default( $show_title, $show_counter ) {
		if ( $show_title && $show_counter ) {
			return '{album-title}: {page} / {pages}';
		}

		if ( $show_title ) {
			return '{album-title}';
		}

		if ( $show_counter ) {
			return '{page} / {pages}';
		}

		return '';
	}

	/**
	 * Parse dimension attribute
	 *
	 * @param array  $atts    Attributes
	 * @param string $key     Attribute key
	 * @param int    $default Default value
	 * @return int|string Dimension value or 'auto'
	 */
	private function parse_dimension( $atts, $key, $default ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		if ( 'auto' === strtolower( $atts[ $key ] ) ) {
			return 'auto';
		}

		$value = intval( $atts[ $key ] );
		return $value > 0 ? $value : $default;
	}

	/**
	 * Map open / download (and their viewer-, lightbox-, fullscreen- variants)
	 * onto the older show-link-button / show-download-button switches, plus the
	 * open target and the optional tooltips.
	 *
	 * Targets: {none}, {album} or {this} (the shown photo or video) for open;
	 * {none} or {this} for download, or the bare word alone (open="this").
	 * "true" means the default target and "false" means "none". {hover}
	 * (default, shown on hover or tap) or {always} sets the visibility. The
	 * remaining text is the tooltip: open="{this}{always}Comments in {source}".
	 * A new name wins over its older show-* counterpart when both are set.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return array
	 */
	private function map_open_download_attributes( $atts ) {
		foreach ( array( '', 'viewer-', 'lightbox-', 'fullscreen-' ) as $prefix ) {
			foreach ( array( 'open', 'download' ) as $name ) {
				$key = $prefix . $name;
				if ( ! isset( $atts[ $key ] ) || ! is_scalar( $atts[ $key ] ) ) {
					continue;
				}
				$parsed = self::parse_open_download_value( $name, (string) $atts[ $key ] );
				if ( null === $parsed ) {
					continue;
				}
				$atts[ $prefix . ( 'open' === $name ? 'show-link-button' : 'show-download-button' ) ] = 'none' === $parsed['target'] ? 'false' : 'true';
				if ( 'open' === $name && 'none' !== $parsed['target'] ) {
					$atts[ $prefix . 'open-target' ] = $parsed['target'];
				}
				if ( '' !== $parsed['visibility'] ) {
					$atts[ $prefix . $name . '-visibility' ] = $parsed['visibility'];
				}
				if ( '' !== $parsed['tooltip'] ) {
					$atts[ $prefix . $name . '-tooltip' ] = $parsed['tooltip'];
				}
			}
		}

		return $atts;
	}

	/**
	 * Setting tokens of the texts around and on the photos, by text.
	 *
	 * Each text names the token groups it understands. A group lists its
	 * tokens and the setting each one stores; "N" stands for a number.
	 *
	 * @return array Text key => group names.
	 */
	public static function box_token_groups() {
		$info = array( 'align', 'halo', 'wrap' );
		return array(
			'info-top'                       => $info,
			'info-top-secondary'             => $info,
			'info-bottom'                    => $info,
			'fullscreen-info-top'            => $info,
			'fullscreen-info-top-secondary'  => $info,
			'fullscreen-info-bottom'         => $info,
			'lightbox-info-top'              => $info,
			'lightbox-info-top-secondary'    => $info,
			'lightbox-info-bottom'           => $info,
			'gallery-info-bottom'            => $info,
			'gallery-caption'                => array( 'align', 'gap' ),
			'album-heading'                  => array( 'place', 'align', 'gap', 'indent' ),
			'album-link'                     => array( 'place', 'align', 'gap', 'indent' ),
			'album-more-link'                => array( 'more-place' ),
		);
	}

	/**
	 * Read the setting tokens of one text: {left}, {no-halo}, {gap-8} and so on.
	 *
	 * Other braces, such as {date}, are placeholders and stay in the text.
	 * Setting tokens of other texts, such as {gap-8} in an info box, are
	 * dropped and listed under 'ignored'.
	 *
	 * @param string $value  Raw text with tokens.
	 * @param array  $groups Group names the text understands (see box_token_groups()).
	 * @return array array( 'settings' => suffix => value, 'text' => string, 'tokens' => bool, 'errors' => string[], 'ignored' => string[] ).
	 */
	public static function parse_box_tokens( $value, $groups ) {
		$words = array(
			'align'      => array(
				'left'   => 'left',
				'center' => 'center',
				'right'  => 'right',
			),
			'halo'       => array(
				'halo'    => 'true',
				'no-halo' => 'false',
			),
			'wrap'       => array(
				'wrap'    => 'true',
				'no-wrap' => 'false',
			),
			'place'      => array(
				'top'    => 'top',
				'bottom' => 'bottom',
			),
			'more-place' => array(
				'top'    => 'top',
				'bottom' => 'bottom',
				'both'   => 'both',
			),
		);
		$suffixes = array(
			'align'      => 'text-align',
			'halo'       => 'halo-effect',
			'wrap'       => 'wrap',
			'place'      => 'position',
			'more-place' => 'position',
			'gap'        => 'gap',
			'indent'     => 'indent',
		);

		$settings = array();
		$errors   = array();
		$ignored  = array();
		$found    = false;
		$text     = preg_replace_callback(
			'/\{\s*([A-Za-z]+(?:-[A-Za-z]+)*)(?:-(\d+))?\s*\}/',
			static function ( $match ) use ( $groups, $words, $suffixes, &$settings, &$errors, &$ignored, &$found ) {
				$word   = strtolower( $match[1] );
				$number = isset( $match[2] ) ? $match[2] : '';
				foreach ( $groups as $group ) {
					$value = null;
					if ( ( 'gap' === $group || 'indent' === $group ) && $word === $group && '' !== $number ) {
						$value = (int) $number;
						if ( $value > 100 ) {
							$errors[] = $match[0];
							$value    = 100;
						}
					} elseif ( '' === $number && isset( $words[ $group ][ $word ] ) ) {
						$value = $words[ $group ][ $word ];
					}
					if ( null === $value ) {
						continue;
					}
					$suffix = $suffixes[ $group ];
					if ( isset( $settings[ $suffix ] ) ) {
						$errors[] = $match[0];
					}
					$settings[ $suffix ] = $value;
					$found               = true;
					return '';
				}
				// A setting token of another text, such as {gap-8} in an info box,
				// does nothing here: drop it so visitors never see it.
				$foreign = '' === $number
					? isset( $words['align'][ $word ] ) || isset( $words['halo'][ $word ] ) || isset( $words['wrap'][ $word ] ) || isset( $words['more-place'][ $word ] )
					: in_array( $word, array( 'gap', 'indent' ), true );
				if ( $foreign ) {
					$ignored[] = $match[0];
					$found     = true;
					return '';
				}
				return $match[0];
			},
			(string) $value
		);

		return array(
			'settings' => $settings,
			'text'     => trim( preg_replace( '/\s{2,}/', ' ', $text ) ),
			'tokens'   => $found,
			'errors'   => $errors,
			'ignored'  => $ignored,
		);
	}

	/**
	 * Turn the setting tokens in texts into the settings they stand for.
	 *
	 * info-bottom="{left}{no-halo}{date}" becomes info-bottom="{date}" with
	 * info-bottom-text-align="left" and info-bottom-halo-effect="false". A
	 * token wins over the matching older parameter. A text that holds only
	 * tokens keeps its default text. Runs after viewer-* values have been
	 * copied to their fullscreen-* and lightbox-* keys.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return array
	 */
	private function map_box_tokens( $atts ) {
		foreach ( self::box_token_groups() as $key => $groups ) {
			if ( ! isset( $atts[ $key ] ) || ! is_scalar( $atts[ $key ] ) || false === strpos( (string) $atts[ $key ], '{' ) ) {
				continue;
			}
			$parsed = self::parse_box_tokens( (string) $atts[ $key ], $groups );
			if ( ! $parsed['tokens'] ) {
				continue;
			}
			foreach ( $parsed['settings'] as $suffix => $value ) {
				$atts[ $key . '-' . $suffix ] = (string) $value;
			}
			if ( '' === $parsed['text'] && in_array( $key, array( 'album-heading', 'album-link' ), true ) ) {
				// Off by default, so only tokens means: on, with the default text.
				$atts[ $key ] = 'true';
			} elseif ( '' === $parsed['text'] ) {
				unset( $atts[ $key ] );
			} else {
				$atts[ $key ] = $parsed['text'];
			}
		}

		return $atts;
	}

	/**
	 * Per-text styles that only tokens set: viewer alignment, halo and wrapping,
	 * wrapping per info box, and the alignment of the gallery counter and captions.
	 * The older per-box parameters keep their own config keys.
	 *
	 * @param array $atts Shortcode attributes after map_box_tokens().
	 * @return array Data attribute name => value.
	 */
	private function collect_box_style_attributes( $atts ) {
		$keys = array();
		foreach ( array( 'info-top', 'info-top-secondary', 'info-bottom' ) as $box ) {
			foreach ( array( 'fullscreen-', 'lightbox-' ) as $prefix ) {
				$keys[] = $prefix . $box . '-text-align';
				$keys[] = $prefix . $box . '-halo-effect';
				$keys[] = $prefix . $box . '-wrap';
			}
			$keys[] = $box . '-wrap';
		}
		$keys[] = 'gallery-info-bottom-text-align';
		$keys[] = 'gallery-info-bottom-wrap';
		$keys[] = 'gallery-caption-text-align';

		$allowed    = array( 'left', 'center', 'right', 'true', 'false' );
		$attributes = array();
		foreach ( $keys as $key ) {
			if ( isset( $atts[ $key ] ) && in_array( (string) $atts[ $key ], $allowed, true ) ) {
				$attributes[ 'data-' . $key ] = (string) $atts[ $key ];
			}
		}

		return $attributes;
	}

	/**
	 * Words of an activity value, by group. The first word of each group is the default.
	 *
	 * @var array
	 */
	const ACTIVITY_WORDS = array(
		'place'      => array( 'bottom-left', 'bottom', 'bottom-right', 'top-left', 'top', 'top-right', 'caption-start', 'caption-end' ),
		'show'       => array( 'counts', 'icon' ),
		'which'      => array( 'all', 'active' ),
		'visibility' => array( 'always', 'hover' ),
	);

	/**
	 * Split a value into its setting tokens and its text.
	 *
	 * Settings are written as {word} tokens anywhere in the value, the way
	 * placeholders are; every other {…} (such as {source}) stays in the text.
	 * When the whole value is exactly one setting word, the braces may be
	 * left out: open="this", activity="caption-start".
	 *
	 * @param string $value Raw attribute value.
	 * @param array  $known Setting words, lowercase.
	 * @return array|null array( 'words' => string[], 'text' => string ), or null when invalid.
	 */
	public static function split_setting_tokens( $value, $known ) {
		$value = trim( (string) $value );
		$lower = strtolower( $value );
		if ( in_array( $lower, $known, true ) ) {
			return array(
				'words' => array( $lower ),
				'text'  => '',
			);
		}

		$words = array();
		$text  = preg_replace_callback(
			'/\{\s*([A-Za-z-]+)\s*\}/',
			static function ( $match ) use ( $known, &$words ) {
				$word = strtolower( $match[1] );
				if ( ! in_array( $word, $known, true ) ) {
					return $match[0];
				}
				$words[] = $word;
				return '';
			},
			$value
		);
		if ( empty( $words ) ) {
			return null;
		}

		return array(
			'words' => $words,
			'text'  => trim( sanitize_text_field( $text ) ),
		);
	}

	/**
	 * Parse an activity value ("{caption-start}{active}Join in") into its settings.
	 *
	 * Setting tokens may come in any order, at most one per group; {true}
	 * only switches the control on, which any other token does too. "none"
	 * and "false" switch it off. The remaining text is the tooltip.
	 *
	 * @param string $value Raw attribute value.
	 * @return array|null Settings ( place, show, which, visibility, tooltip ), or null when off or invalid.
	 */
	public static function parse_activity_value( $value ) {
		$known = array( 'true', 'none', 'false' );
		foreach ( self::ACTIVITY_WORDS as $allowed ) {
			$known = array_merge( $known, $allowed );
		}
		$split = self::split_setting_tokens( $value, $known );
		if ( null === $split ) {
			return null;
		}
		if ( array_intersect( $split['words'], array( 'none', 'false' ) ) ) {
			return null;
		}

		$settings = array();
		foreach ( $split['words'] as $word ) {
			if ( 'true' === $word ) {
				continue;
			}
			foreach ( self::ACTIVITY_WORDS as $name => $allowed ) {
				if ( in_array( $word, $allowed, true ) ) {
					if ( isset( $settings[ $name ] ) ) {
						return null;
					}
					$settings[ $name ] = $word;
					break;
				}
			}
		}

		foreach ( self::ACTIVITY_WORDS as $name => $allowed ) {
			if ( ! isset( $settings[ $name ] ) ) {
				$settings[ $name ] = $allowed[0];
			}
		}
		$settings['tooltip'] = $split['text'];

		return $settings;
	}

	/**
	 * Whether an activity value is valid: on with valid tokens, or off.
	 *
	 * @param string $value Raw attribute value.
	 * @return bool
	 */
	public static function is_valid_activity_value( $value ) {
		if ( '' === trim( (string) $value ) || null !== self::parse_activity_value( $value ) ) {
			return true;
		}
		$split = self::split_setting_tokens( $value, array( 'none', 'false' ) );
		return null !== $split && '' === $split['text'];
	}

	/**
	 * Parse one open / download value into its target and tooltip.
	 *
	 * @param string $name  'open' or 'download'.
	 * @param string $value Raw attribute value, e.g. "{this}{always}View comments in {source}".
	 * @return array|null array( 'target' => 'none'|'album'|'item', 'visibility' => ''|'hover'|'always', 'tooltip' => string ), or null when invalid.
	 */
	public static function parse_open_download_value( $name, $value ) {
		// {this} is the shown photo or video; it is stored as the "item" target.
		$aliases = array(
			'this'  => 'item',
			'false' => 'none',
			'true'  => 'open' === $name ? 'album' : 'item',
		);
		$targets = 'open' === $name ? array( 'none', 'album' ) : array( 'none' );
		$names   = array_merge( $targets, array_keys( $aliases ) );
		$split   = self::split_setting_tokens( $value, array_merge( $names, array( 'hover', 'always' ) ) );
		if ( null === $split ) {
			return null;
		}

		$target     = '';
		$visibility = '';
		foreach ( $split['words'] as $word ) {
			if ( in_array( $word, array( 'hover', 'always' ), true ) ) {
				if ( '' !== $visibility ) {
					return null;
				}
				$visibility = $word;
				continue;
			}
			if ( '' !== $target ) {
				return null;
			}
			$target = isset( $aliases[ $word ] ) ? $aliases[ $word ] : $word;
		}
		if ( '' === $target ) {
			return null;
		}

		return array(
			'target'     => $target,
			'visibility' => $visibility,
			'tooltip'    => $split['text'],
		);
	}

	/**
	 * Read a resolved open target ("album" or "item").
	 *
	 * @param array  $atts    Attributes.
	 * @param string $key     Attribute key.
	 * @param string $default Fallback.
	 * @return string
	 */
	private function parse_open_target( $atts, $key, $default ) {
		return ( isset( $atts[ $key ] ) && in_array( $atts[ $key ], array( 'album', 'item' ), true ) ) ? $atts[ $key ] : $default;
	}

	/**
	 * Parse info box placeholder format string attribute.
	 * Returns the sanitized format string, or $default if the attribute is absent.
	 *
	 * @param array        $atts    Attributes.
	 * @param string|array $key     Attribute key or fallback keys in priority order.
	 * @param string       $default Default format string (empty = box hidden).
	 * @return string
	 */
	private function parse_info_box( $atts, $key, $default ) {
		$keys = is_array( $key ) ? $key : array( $key );
		foreach ( $keys as $candidate ) {
			if ( isset( $atts[ $candidate ] ) ) {
				return sanitize_text_field( $atts[ $candidate ] );
			}
		}
		return $default;
	}

	/**
	 * Parse info-font-size attribute in pixels.
	 *
	 * @param array  $atts    Attributes.
	 * @param string $key     Attribute key.
	 * @param int    $default Default value.
	 * @return int
	 */
	private function parse_info_font_size( $atts, $key = 'info-font-size', $default = 12 ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		$value = intval( $atts[ $key ] );
		if ( $value < 8 ) {
			return 8;
		}
		if ( $value > 48 ) {
			return 48;
		}

		return $value;
	}

	/**
	 * Parse info-font-family attribute for info boxes.
	 *
	 * Accepts a CSS font-family stack and strips characters that could break
	 * out of the CSS value when echoed into an inline custom property.
	 *
	 * @param array  $atts    Attributes.
	 * @param string $key     Attribute key.
	 * @param string $default Default value.
	 * @return string
	 */
	private function parse_info_font_family( $atts, $key = 'info-font-family', $default = '' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		$value = sanitize_text_field( $atts[ $key ] );
		$value = preg_replace( "/[^A-Za-z0-9\\s,\\-_\"'().+&]/", '', $value );
		$value = preg_replace( '/\s+/', ' ', $value );
		$value = preg_replace( '/\s*,\s*/', ', ', $value );
		$value = trim( $value, " \t\n\r\0\x0B," );

		return '' !== $value ? $value : $default;
	}

	/**
	 * Parse boolean attribute
	 *
	 * @param array  $atts    Attributes
	 * @param string $key     Attribute key
	 * @param bool   $default Default value
	 * @return bool Boolean value
	 */
	private function parse_bool( $atts, $key, $default ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		return 'true' === strtolower( $atts[ $key ] );
	}

	/**
	 * Parse optional boolean attribute.
	 *
	 * Returns null when the attribute is omitted so callers can inherit
	 * the global/default behavior and only emit an override when explicitly set.
	 *
	 * @param array  $atts Attributes
	 * @param string $key  Attribute key
	 * @return bool|null Boolean value or null when omitted
	 */
	private function parse_optional_bool( $atts, $key ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return null;
		}

		return $this->parse_bool( $atts, $key, false );
	}

	/**
	 * Parse large-download warning threshold in MB for proxied downloads.
	 * 0 disables the warning/confirmation.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Non-negative size in MB.
	 */
	private function parse_download_warning_size_mb( $atts ) {
		if ( ! isset( $atts['download-size-warning'] ) ) {
			return self::DEFAULT_DOWNLOAD_WARNING_SIZE_MB;
		}

		$value = intval( $atts['download-size-warning'] );
		if ( $value < 0 ) {
			return self::DEFAULT_DOWNLOAD_WARNING_SIZE_MB;
		}

		if ( self::MAX_DOWNLOAD_SIZE_MB > 0 && $value > self::MAX_DOWNLOAD_SIZE_MB ) {
			return self::MAX_DOWNLOAD_SIZE_MB;
		}

		return $value;
	}

	/**
	 * Parse an optional positive integer attribute.
	 *
	 * Returns null when the attribute is omitted or invalid.
	 *
	 * @param array  $atts Shortcode attributes.
	 * @param string $key  Attribute key.
	 * @return int|null Positive integer or null.
	 */
	private function parse_optional_positive_int( $atts, $key ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return null;
		}

		$value = intval( $atts[ $key ] );
		if ( $value <= 0 ) {
			return null;
		}

		return $value;
	}

	/**
	 * Parse an optional non-negative integer attribute.
	 *
	 * @param array  $atts Shortcode attributes.
	 * @param string $key  Attribute key.
	 * @return int|null Non-negative integer or null when omitted.
	 */
	private function parse_optional_non_negative_int( $atts, $key ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return null;
		}

		return max( 0, intval( $atts[ $key ] ) );
	}

	/**
	 * Parse gallery-buttons-on-mobile mode.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string 'on-interaction' or 'always'.
	 */
	private function parse_gallery_buttons_on_mobile( $atts ) {
		if ( ! isset( $atts['gallery-buttons-on-mobile'] ) ) {
			return 'on-interaction';
		}
		$value = strtolower( trim( $atts['gallery-buttons-on-mobile'] ) );
		if ( in_array( $value, array( 'on-interaction', 'always' ), true ) ) {
			return $value;
		}
		return 'on-interaction';
	}

	private function parse_slideshow_mode( $atts, $key ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 'disabled';
		}
		$value = strtolower( trim( $atts[ $key ] ) );
		if ( 'true' === $value || 'auto' === $value ) {
			return 'auto';
		}
		if ( 'manual' === $value || 'enabled' === $value ) {
			return 'manual';
		}
		return 'disabled';
	}

	/**
	 * Parse slideshow autoresume: a number of seconds, or 'disabled'.
	 * Checks multiple attribute names for backward compatibility.
	 *
	 * @param array $atts Shortcode attributes.
	 * @param array $keys Attribute keys to check, in priority order.
	 * @return string Number as string, or 'disabled'.
	 */
	private function parse_slideshow_autoresume( $atts, $keys ) {
		$raw = null;
		foreach ( $keys as $key ) {
			if ( isset( $atts[ $key ] ) ) {
				$raw = $atts[ $key ];
				break;
			}
		}
		if ( null === $raw ) {
			return (string) self::DEFAULT_SLIDESHOW_INACTIVITY_TIMEOUT;
		}
		$value = strtolower( trim( $raw ) );
		if ( 'disabled' === $value ) {
			return 'disabled';
		}
		$num = intval( $value );
		return $num > 0 ? (string) $num : (string) self::DEFAULT_SLIDESHOW_INACTIVITY_TIMEOUT;
	}


	/**
	 * Parse starting slide position.
	 *
	 * Parameter: start-at="1" (default) or "random" or a 1-based slide number.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string "random" or a numeric string >= 1
	 */
	private function parse_start_at( $atts ) {
		// New parameter takes precedence.
		if ( isset( $atts['start-at'] ) ) {
			$value = strtolower( trim( (string) $atts['start-at'] ) );

			if ( 'random' === $value ) {
				return 'random';
			}

			if ( is_numeric( $value ) ) {
				$number = intval( $value );
				if ( $number >= 1 ) {
					return (string) $number;
				}
			}

			// Fallback to first slide on invalid input.
			return '1';
		}

		// Default.
		return '1';
	}

	/**
	 * Parse photo order.
	 *
	 * Parameter: order="album" (default, the album's own order), "shuffle",
	 * "oldest" or "newest" (by the date each photo was taken).
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string "album", "shuffle", "oldest" or "newest"
	 */
	private function parse_order( $atts ) {
		$order = isset( $atts['order'] ) ? strtolower( trim( (string) $atts['order'] ) ) : '';
		if ( in_array( $order, array( 'shuffle', 'shuffled' ), true ) ) {
			return 'shuffle';
		}
		if ( in_array( $order, array( 'oldest', 'newest' ), true ) ) {
			return $order;
		}

		return 'album';
	}

	/**
	 * Sort items by the date they were taken.
	 *
	 * Works the same for every source, since each provider sets "timestamp".
	 * Items without a date keep their album order after the dated ones, and
	 * items with the same date keep their album order too.
	 *
	 * @param array  $items     Album items.
	 * @param string $direction "oldest" or "newest".
	 * @return array
	 */
	public static function sort_by_date( $items, $direction ) {
		$items   = array_values( $items );
		$indexed = array();
		foreach ( $items as $index => $item ) {
			$indexed[] = array( $index, isset( $item['timestamp'] ) && is_numeric( $item['timestamp'] ) ? (float) $item['timestamp'] : null, $item );
		}

		usort(
			$indexed,
			static function ( $a, $b ) use ( $direction ) {
				if ( null === $a[1] || null === $b[1] ) {
					if ( null === $a[1] && null === $b[1] ) {
						return $a[0] - $b[0];
					}
					return null === $a[1] ? 1 : -1;
				}
				if ( $a[1] === $b[1] ) {
					return $a[0] - $b[0];
				}
				$cmp = $a[1] < $b[1] ? -1 : 1;
				return 'newest' === $direction ? -$cmp : $cmp;
			}
		);

		return array_column( $indexed, 2 );
	}

	/**
	 * Apply the configured photo order to cached base album items.
	 *
	 * Runs before the max-entries limit, so a shuffled album with a limit shows a
	 * random selection, not a shuffled copy of its first photos. The browser
	 * shuffles the rendered list again on every page load, so a cached page still
	 * gets a new order per visit.
	 *
	 * @param array $base_items Cached base album items.
	 * @param array $config     Shortcode render config.
	 * @return array
	 */
	private function apply_photo_order( $base_items, $config ) {
		if ( ! isset( $config['order'] ) || ! is_array( $base_items ) ) {
			return $base_items;
		}
		if ( in_array( $config['order'], array( 'oldest', 'newest' ), true ) ) {
			return self::sort_by_date( $base_items, $config['order'] );
		}
		if ( 'shuffle' !== $config['order'] ) {
			return $base_items;
		}

		return self::seeded_shuffle( $base_items, wp_rand( 1, 2147483647 ) );
	}

	/**
	 * Shuffle items deterministically for one seed.
	 *
	 * Progressive slider chunks are requested one by one, so every request of
	 * one page visit must see the same shuffled order. A xorshift32 generator
	 * keeps that independent of PHP's global random state and PHP version.
	 *
	 * @param array $items Items to shuffle.
	 * @param int   $seed  Positive seed chosen by the browser for one visit.
	 * @return array
	 */
	public static function seeded_shuffle( $items, $seed ) {
		$items = array_values( $items );
		$state = intval( $seed ) & 0xFFFFFFFF;
		if ( 0 === $state ) {
			$state = 0x9E3779B9;
		}

		for ( $i = count( $items ) - 1; $i > 0; $i-- ) {
			$state ^= ( $state << 13 ) & 0xFFFFFFFF;
			$state ^= $state >> 17;
			$state ^= ( $state << 5 ) & 0xFFFFFFFF;

			$j           = $state % ( $i + 1 );
			$swap        = $items[ $i ];
			$items[ $i ] = $items[ $j ];
			$items[ $j ] = $swap;
		}

		return $items;
	}

	/**
	 * Parse album-cache-refresh attribute.
	 * Returns the number of hours before the album data is re-fetched from Google Photos.
	 * Defaults to DEFAULT_CACHE_REFRESH (168 hours = 7 days).
	 *
	 * Accepts 'album-cache-refresh' (preferred) with 'cache-refresh' as a
	 * backward-compatible fallback for shortcodes written before v2.1.3.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Hours between cache refreshes.
	 */
	private function parse_cache_refresh( $atts ) {
		// Preferred name first, then legacy fallback.
		$raw = isset( $atts['album-cache-refresh'] )
			? $atts['album-cache-refresh']
			: ( isset( $atts['cache-refresh'] ) ? $atts['cache-refresh'] : null );

		if ( null !== $raw ) {
			$value = intval( $raw );
			if ( $value >= 1 ) {
				return $value;
			}
		}
		return self::DEFAULT_CACHE_REFRESH;
	}

	/**
	 * Parse image fit mode.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string One of 'cover' or 'contain'.
	 */
	private function parse_image_fit( $atts ) {
		if ( ! isset( $atts['image-fit'] ) ) {
			// Default: cover (fill container, may crop)
			return 'cover';
		}

		$value = strtolower( trim( (string) $atts['image-fit'] ) );

		if ( in_array( $value, array( 'cover', 'contain' ), true ) ) {
			return $value;
		}

		// Fallback to cover on invalid input.
		return 'cover';
	}

	/**
	 * Parse fullscreen-image-fit.
	 *
	 * viewer-image-fit propagation has already run; this reads only the concrete key.
	 * Defaults to 'contain'.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string One of 'contain' or 'cover'.
	 */
	private function parse_fullscreen_image_fit( $atts ) {
		if ( $this->has_non_empty_attribute( $atts, 'fullscreen-image-fit' ) ) {
			$value = strtolower( trim( (string) $atts['fullscreen-image-fit'] ) );
			if ( in_array( $value, array( 'contain', 'cover' ), true ) ) {
				return $value;
			}
		}
		return 'contain';
	}

	/**
	 * Parse delay range attribute (supports ranges like "4-12" or single values like "3")
	 *
	 * @param string|int $value Delay value (can be range like "4-12" or single value)
	 * @return int Delay in seconds (random value if range provided)
	 */
	private function parse_delay_range( $value ) {
		$delay = strval( $value );

		if ( strpos( $delay, '-' ) !== false ) {
			list( $min, $max ) = explode( '-', $delay, 2 );
			return wp_rand( intval( $min ), intval( $max ) );
		}

		return intval( $delay );
	}

	/**
	 * Parse background color attribute
	 *
	 * @param array $atts Attributes
	 * @return string|null Color value or null
	 */
	private function parse_color( $atts, $key = 'background-color', $default = 'transparent' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		$color = $atts[ $key ];

		if ( 'transparent' === strtolower( $color ) ) {
			return 'transparent';
		}

		if ( preg_match( '/^#[0-9a-f]{6}$/i', $color ) ) {
			return $color;
		}

		// rgb() / rgba() - e.g. rgba(0,0,0,0.7)
		if ( preg_match( '/^rgba?\(\s*(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\s*,\s*(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\s*,\s*(?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?:\s*,\s*(?:1|0|0?\.\d+))?\s*\)$/i', $color ) ) {
			return $color;
		}

		// hsl() / hsla() - e.g. hsla(0,0%,0%,0.7)
		if ( preg_match( '/^hsla?\(\s*(?:360|3[0-5]\d|[012]?\d\d?)\s*,\s*(?:100|[1-9]?\d)%\s*,\s*(?:100|[1-9]?\d)%(?:\s*,\s*(?:1|0|0?\.\d+))?\s*\)$/i', $color ) ) {
			return $color;
		}

		return $default;
	}


	/**
	 * Parse mode attribute
	 *
	 * @param array $atts Attributes
	 * @return string Mode: 'gallery', 'slider', or 'carousel'
	 */
	private function parse_mode( $atts ) {
		if ( ! isset( $atts['mode'] ) ) {
			// Default to 'gallery'
			return 'gallery';
		}

		$mode = strtolower( trim( $atts['mode'] ) );

		// Valid modes: 'gallery', 'slider', 'carousel'
		$valid_modes = array( 'gallery', 'slider', 'carousel' );

		if ( in_array( $mode, $valid_modes, true ) ) {
			return $mode;
		}

		// Default fallback
		return 'gallery';
	}

	/**
	 * Parse gallery-layout attribute.
	 *
	 * @param array $atts Attributes.
	 * @return string 'grid' or 'justified'
	 */
	private function parse_gallery_layout( $atts ) {
		if ( ! isset( $atts['gallery-layout'] ) ) {
			return 'grid';
		}

		$value = strtolower( trim( $atts['gallery-layout'] ) );

		if ( in_array( $value, array( 'grid', 'justified' ), true ) ) {
			return $value;
		}

		return 'grid';
	}

	/**
	 * Parse gallery-sizing attribute.
	 *
	 * @param array $atts Attributes.
	 * @return string 'ratio' or 'fill'
	 */
	private function parse_gallery_sizing( $atts ) {
		if ( ! isset( $atts['gallery-sizing'] ) ) {
			return 'ratio';
		}

		$value = strtolower( trim( $atts['gallery-sizing'] ) );

		if ( in_array( $value, array( 'ratio', 'fill' ), true ) ) {
			return $value;
		}

		return 'ratio';
	}

	/**
	 * Parse an integer gallery column/row count attribute.
	 *
	 * @param array  $atts    Attributes.
	 * @param string $key     Canonical key.
	 * @param int    $default Default value.
	 * @return int
	 */
	private function parse_gallery_int( $atts, $key, $default ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		$value = intval( $atts[ $key ] );

		return ( $value >= 1 && $value <= 12 ) ? $value : $default;
	}

	/**
	 * Parse gallery-row-height attribute (pixels, 50–800).
	 *
	 * @param array $atts Attributes.
	 * @return int
	 */
	private function parse_gallery_row_height( $atts ) {
		if ( ! isset( $atts['gallery-row-height'] ) ) {
			return 200;
		}

		$value = intval( $atts['gallery-row-height'] );

		return ( $value >= 50 && $value <= 800 ) ? $value : 200;
	}

	/**
	 * Parse gallery-rows attribute.
	 *
	 * Controls how many gallery rows are shown per page.
	 * Use 0 (or omit) to show all rows on one page.
	 *
	 * @param array $atts Attributes.
	 * @return int
	 */
	private function parse_gallery_rows( $atts ) {
		if ( ! isset( $atts['gallery-rows'] ) ) {
			return 0;
		}

		$value = intval( $atts['gallery-rows'] );

		if ( $value <= 0 ) {
			return 0;
		}

		if ( $value > self::MAX_PHOTOS ) {
			return self::MAX_PHOTOS;
		}

		return $value;
	}

	/**
	 * Parse mosaic position attribute.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string 'top', 'bottom', 'left', or 'right'.
	 */
	private function parse_mosaic_position( $atts, $key = 'mosaic-position' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 'bottom';
		}

		$value = strtolower( trim( (string) $atts[ $key ] ) );

		if ( in_array( $value, array( 'top', 'bottom', 'left', 'right' ), true ) ) {
			return $value;
		}

		return 'right';
	}

	/**
	 * Parse fullscreen mosaic layout attribute.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string 'outer' or 'overlay'.
	 */
	private function parse_fullscreen_mosaic_layout( $atts, $key = 'fullscreen-mosaic-layout' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 'outer';
		}

		$value = strtolower( trim( (string) $atts[ $key ] ) );

		if ( in_array( $value, array( 'overlay', 'outer' ), true ) ) {
			return $value;
		}

		return 'outer';
	}

	/**
	 * Parse mosaic-count attribute.
	 *
	 * Accepts a positive integer or "auto" (rendered as 0 for JS to calculate).
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Mosaic count (0 means auto).
	 */
	private function parse_mosaic_count( $atts, $key = 'mosaic-count' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 0; // Auto by default: JS will calculate from available space.
		}

		if ( 'auto' === strtolower( trim( (string) $atts[ $key ] ) ) ) {
			return 0;
		}

		$value = intval( $atts[ $key ] );

		return $value > 0 ? $value : 0;
	}

	/**
	 * Parse mosaic-gap attribute (pixels, 0–100).
	 *
	 * Gap between thumbnails in the mosaic strip.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Gap in pixels.
	 */
	private function parse_mosaic_gap( $atts, $key = 'mosaic-gap' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 8;
		}

		$value = intval( $atts[ $key ] );

		return ( $value >= 0 && $value <= 100 ) ? $value : 8;
	}

	/**
	 * Parse mosaic-opacity attribute (0.0–1.0).
	 *
	 * Opacity of inactive (non-active) mosaic thumbnails.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return float Opacity value.
	 */
	private function parse_mosaic_opacity( $atts, $key = 'mosaic-opacity' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 0.3;
		}

		$value = floatval( $atts[ $key ] );

		return max( 0.0, min( 1.0, $value ) );
	}

	/**
	 * Parse fullscreen mosaic enabled flag.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return bool Whether fullscreen mosaic is enabled.
	 */
	private function parse_fullscreen_mosaic_enabled( $atts ) {
		return $this->parse_bool( $atts, 'fullscreen-mosaic', false );
	}

	/**
	 * Parse corner-radius attribute.
	 *
	 * Accepts a non-negative integer (pixels). 0 = square corners.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Corner radius in pixels.
	 */
	private function parse_corner_radius( $atts ) {
		if ( ! isset( $atts['corner-radius'] ) ) {
			return 0;
		}

		$value = intval( $atts['corner-radius'] );

		return max( 0, $value );
	}

	/**
	 * Parse mosaic-corner-radius attribute.
	 *
	 * Falls back to corner-radius when not explicitly set.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int|null Corner radius in pixels, or null to inherit from corner-radius.
	 */
	private function parse_mosaic_corner_radius( $atts, $key = 'mosaic-corner-radius' ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return null;
		}

		$value = intval( $atts[ $key ] );

		return max( 0, $value );
	}

	/**
	 * Parse a slideshow mode value string.
	 *
	 * Accepts the same values as parse_slideshow_mode but works directly on a
	 * raw value string instead of an atts array + key.
	 *
	 * @param string $raw Raw attribute value.
	 * @return string 'auto', 'manual', or 'disabled'.
	 */
	private function parse_slideshow_mode_val( $raw ) {
		$value = strtolower( trim( (string) $raw ) );
		if ( 'true' === $value || 'auto' === $value ) {
			return 'auto';
		}
		if ( 'manual' === $value || 'enabled' === $value ) {
			return 'manual';
		}
		return 'disabled';
	}

	/**
	 * Parse a positive source-dimension attribute.
	 *
	 * @param array  $atts    Shortcode attributes.
	 * @param string $key     Attribute key.
	 * @param int    $default Default when key is omitted or invalid.
	 * @return int
	 */
	private function parse_source_dim( $atts, $key, $default ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return $default;
		}

		$value = intval( $atts[ $key ] );

		return $value > 0 ? $value : $default;
	}

	/**
	 * Parse gallery-gap attribute (pixels, 0–100).
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Gap in pixels.
	 */
	private function parse_gallery_gap( $atts ) {
		if ( ! isset( $atts['gallery-gap'] ) ) {
			return 4;
		}

		$value = intval( $atts['gallery-gap'] );

		return ( $value >= 0 && $value <= 100 ) ? $value : 4;
	}

	/**
	 * Parse album-heading or album-link: off unless set. "true", or a text
	 * of only tokens such as "{right}", gives the default text.
	 *
	 * @param array  $atts         Shortcode attributes.
	 * @param string $key          Parameter name.
	 * @param string $default_text Text used for "true".
	 * @return string
	 */
	private function parse_album_text( $atts, $key, $default_text ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return '';
		}

		$value = sanitize_text_field( $atts[ $key ] );
		$lower = strtolower( trim( $value ) );
		if ( 'true' === $lower ) {
			return $default_text;
		}
		if ( in_array( $lower, array( '', 'false', 'none' ), true ) ) {
			return '';
		}

		return $value;
	}

	/**
	 * Parse album-more-link: its text, the default notice, or '' when turned off.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string
	 */
	private function parse_album_more_link( $atts ) {
		if ( ! isset( $atts['album-more-link'] ) ) {
			/* translators: {items}, {total-items} and {source} are placeholders, keep them as they are. */
			return __( 'Showing {items} of {total-items} items. View the whole album in {source}', 'janzeman-shared-albums-for-google-photos' );
		}

		$value = sanitize_text_field( $atts['album-more-link'] );
		if ( in_array( strtolower( trim( $value ) ), array( '', 'false', 'off', 'no', '0' ), true ) ) {
			return '';
		}

		return $value;
	}

	/**
	 * Parse album-heading-gap or album-link-gap: space between the text and the album (pixels, 0-100).
	 *
	 * @param array  $atts Shortcode attributes.
	 * @param string $key  Parameter name.
	 * @return int|null Gap in pixels, or null when not set or invalid (the theme's margin applies).
	 */
	private function parse_album_text_gap( $atts, $key ) {
		if ( ! isset( $atts[ $key ] ) || '' === trim( (string) $atts[ $key ] ) || ! is_numeric( trim( (string) $atts[ $key ] ) ) ) {
			return null;
		}
		$value = intval( $atts[ $key ] );
		return ( $value >= 0 && $value <= 100 ) ? $value : null;
	}

	/**
	 * Parse album-heading-position or album-link-position: 'top' (above the album) or 'bottom' (below it).
	 *
	 * @param array  $atts    Shortcode attributes.
	 * @param string $key     Parameter name.
	 * @param string $default Default position.
	 * @return string
	 */
	private function parse_album_text_position( $atts, $key, $default ) {
		$value = isset( $atts[ $key ] ) ? strtolower( trim( (string) $atts[ $key ] ) ) : '';
		return in_array( $value, array( 'top', 'bottom' ), true ) ? $value : $default;
	}

	/**
	 * Parse album-heading-indent or album-link-indent: space between the text and the album edge it is aligned to (pixels, 0-100).
	 *
	 * @param array  $atts Shortcode attributes.
	 * @param string $key  Parameter name.
	 * @return int Indent in pixels.
	 */
	private function parse_album_text_indent( $atts, $key ) {
		if ( ! isset( $atts[ $key ] ) ) {
			return 0;
		}

		$value = intval( $atts[ $key ] );

		return ( $value >= 0 && $value <= 100 ) ? $value : 0;
	}

	/**
	 * Parse gallery-caption-gap attribute: space between a tile and its caption (pixels, 0-100).
	 *
	 * @param array $atts Shortcode attributes.
	 * @return int Gap in pixels.
	 */
	private function parse_gallery_caption_gap( $atts ) {
		if ( ! isset( $atts['gallery-caption-gap'] ) ) {
			return 6;
		}

		$value = intval( $atts['gallery-caption-gap'] );

		return ( $value >= 0 && $value <= 100 ) ? $value : 6;
	}

	/**
	 * Parse fullscreen trigger mode attribute.
	 *
	 * @param array $atts Attributes
	 * @return string Fullscreen trigger mode: 'click', 'double-click', 'button-only', or 'disabled'
	 */
	private function parse_fullscreen_toggle_mode( $atts ) {
		if ( ! isset( $atts['fullscreen-toggle'] ) ) {
			return 'disabled';
		}

		$mode = strtolower( trim( (string) $atts['fullscreen-toggle'] ) );

		$valid_modes = array( 'button-only', 'click', 'double-click', 'disabled' );

		if ( ! in_array( $mode, $valid_modes, true ) ) {
			return 'button-only';
		}

		return $mode;
	}

	/**
	 * Parse lightbox trigger mode attribute.
	 *
	 * The lightbox is an alternative to native fullscreen: instead of the browser
	 * taking over the screen, the album opens in a dimmed overlay on top of the
	 * page at a bounded size. Defaults to 'button-only'. The fullscreen-toggle
	 * attribute has no influence on this value.
	 *
	 * @param array $atts Attributes
	 * @return string Lightbox trigger mode: 'disabled', 'button-only', 'click', or 'double-click'
	 */
	private function parse_lightbox_toggle_mode( $atts ) {
		if ( ! isset( $atts['lightbox-toggle'] ) ) {
			return 'button-only';
		}

		$mode = strtolower( trim( (string) $atts['lightbox-toggle'] ) );

		// Accept "true"/"on" as a friendly alias for the default trigger.
		if ( in_array( $mode, array( 'true', 'on', 'yes', '1' ), true ) ) {
			return 'click';
		}
		if ( in_array( $mode, array( 'false', 'off', 'no', '0' ), true ) ) {
			return 'disabled';
		}

		$valid_modes = array( 'disabled', 'button-only', 'click', 'double-click' );

		if ( in_array( $mode, $valid_modes, true ) ) {
			return $mode;
		}

		return 'disabled';
	}

	/**
	 * Parse lightbox-image-fit.
	 *
	 * viewer-image-fit propagation has already run; this reads only the concrete key.
	 * Defaults to 'contain'.
	 *
	 * @param array $atts Shortcode attributes.
	 * @return string One of 'contain' or 'cover'.
	 */
	private function parse_lightbox_image_fit( $atts ) {
		if ( $this->has_non_empty_attribute( $atts, 'lightbox-image-fit' ) ) {
			$value = strtolower( trim( (string) $atts['lightbox-image-fit'] ) );
			if ( in_array( $value, array( 'contain', 'cover' ), true ) ) {
				return $value;
			}
		}
		return 'contain';
	}

	/**
	 * How long an album that loaded incompletely is cached before one more try.
	 *
	 * @var int
	 */
	const INCOMPLETE_ALBUM_RETRY_TTL = 3600;

	/**
	 * Cache entry and lifetime for freshly fetched album data.
	 *
	 * An album that loaded fewer items than it has (and fewer than MAX_PHOTOS),
	 * for example because a later Google page failed, is cached for an hour
	 * only, so the plugin tries once more soon. If that try is incomplete too,
	 * the normal cache time applies, so a lasting failure never refetches
	 * more than once per cache period. The marker survives in the long-lived
	 * backup copy, which is read before it is overwritten.
	 *
	 * @param string $album_url      Album URL.
	 * @param array  $data           Album data to cache (photos, total_count, ...).
	 * @param int    $cache_duration Normal cache time in seconds.
	 * @return array [ data with 'retry_incomplete' set, TTL in seconds ]
	 */
	private function album_cache_entry( $album_url, $data, $cache_duration ) {
		$listed     = isset( $data['photos'] ) && is_array( $data['photos'] ) ? count( $data['photos'] ) : 0;
		$total      = isset( $data['total_count'] ) && is_int( $data['total_count'] ) ? $data['total_count'] : null;
		$incomplete = null !== $total && $listed < min( $total, self::MAX_PHOTOS );

		$previous     = get_transient( $this->get_backup_cache_key( $album_url ) );
		$already_retried = is_array( $previous ) && ! empty( $previous['retry_incomplete'] );

		$data['retry_incomplete'] = $incomplete && ! $already_retried;
		$ttl                      = $data['retry_incomplete'] ? min( self::INCOMPLETE_ALBUM_RETRY_TTL, $cache_duration ) : $cache_duration;

		return array( $data, $ttl );
	}

	/**
	 * Whether a cached Google album predates paging and may hide more items.
	 *
	 * @param mixed  $cached_data Cached album data.
	 * @param string $album_url   Album URL.
	 * @return bool
	 */
	private function cache_lacks_total_count( $cached_data, $album_url ) {
		return is_array( $cached_data )
			&& ! array_key_exists( 'total_count', $cached_data )
			&& isset( $cached_data['photos'] ) && is_array( $cached_data['photos'] )
			&& count( $cached_data['photos'] ) >= 300 // One Google album page, all that 3.0.8 and older loaded.
			&& ! JZSA_ICloud_Provider::is_icloud_url( $album_url );
	}

	/**
	 * Pass the album's total item count to the renderer for the more-items notice.
	 *
	 * album-total-count is the number of items in the whole album; album-available-count
	 * is how many of them the plugin could load (what the source listed, at most MAX_PHOTOS).
	 *
	 * @param array $config     Gallery configuration.
	 * @param array $album_data Cached or fetched album data (photos, total_count).
	 * @return array
	 */
	private function apply_album_total_count( $config, $album_data ) {
		$listed = isset( $album_data['photos'] ) && is_array( $album_data['photos'] ) ? count( $album_data['photos'] ) : 0;
		$total  = isset( $album_data['total_count'] ) && is_int( $album_data['total_count'] ) ? $album_data['total_count'] : null;

		$config['album-total-count']     = null === $total ? null : max( $total, $listed );
		$config['album-available-count'] = min( $listed, self::MAX_PHOTOS );

		return $config;
	}

	/**
	 * Parse limit attribute.
	 *
	 * Clamps the value between 1 and self::MAX_PHOTOS.
	 *
	 * @param array $atts Attributes.
	 * @return int
	 */
	private function parse_limit( $atts ) {
		if ( ! isset( $atts['limit'] ) ) {
			return self::DEFAULT_MAX_PHOTOS_PER_ALBUM;
		}

		$value = intval( $atts['limit'] );

		if ( $value <= 0 ) {
			return self::DEFAULT_MAX_PHOTOS_PER_ALBUM;
		}

		if ( $value > self::MAX_PHOTOS ) {
			return self::MAX_PHOTOS;
		}

		return $value;
	}

	/**
	 * Pick the data provider that understands an album URL.
	 *
	 * @param string $album_url Album URL.
	 * @return JZSA_Data_Provider|JZSA_ICloud_Provider
	 */
	private function get_provider_for_url( $album_url ) {
		if ( $this->icloud_provider && JZSA_ICloud_Provider::is_icloud_url( $album_url ) ) {
			return $this->icloud_provider;
		}

		return $this->provider;
	}

	/**
	 * Pick the smallest fixed-size rendition that covers the requested box.
	 *
	 * Used for sources that cannot resize on the fly (iCloud). Falls back to
	 * the largest rendition when none is big enough.
	 *
	 * @param array $item   Media item with 'sources' sorted by width ascending: url, width, height, rendition.
	 * @param int   $width  Requested width.
	 * @param int   $height Requested height.
	 * @return string URL.
	 */
	private function pick_fixed_source( $item, $width, $height ) {
		$picked = end( $item['sources'] );
		foreach ( $item['sources'] as $source ) {
			if ( (int) $source['width'] >= (int) $width || (int) $source['height'] >= (int) $height ) {
				$picked = $source;
				break;
			}
		}

		return $this->stable_media_url( $item, isset( $picked['rendition'] ) ? $picked['rendition'] : '', $picked['url'] );
	}

	/**
	 * Stable redirect URL for an expiring media URL (iCloud).
	 *
	 * Items without an album reference or rendition name keep their own URL.
	 *
	 * @param array  $item      Media item.
	 * @param string $rendition Rendition name from the provider.
	 * @param string $fallback  Direct media URL.
	 * @return string
	 */
	private function stable_media_url( $item, $rendition, $fallback ) {
		if ( empty( $item['media_album'] ) || empty( $item['id'] ) || '' === (string) $rendition ) {
			return $fallback;
		}

		return home_url( '/' ) . '?' . http_build_query(
			array(
				'jzsa_media' => '1',
				'album'      => $item['media_album'],
				'id'         => $item['id'],
				'r'          => $rendition,
			),
			'',
			'&',
			PHP_QUERY_RFC3986
		);
	}

	/**
	 * Find the current direct URL for one rendition of one album item.
	 *
	 * Only albums the plugin has rendered (album cache or its backup present)
	 * are served, and only to iCloud media hosts, so the endpoint cannot be
	 * used as an open redirect. See refresh_media_map() for how long URLs are
	 * kept; when nothing usable is stored the album is fetched again, once for
	 * all waiting requests.
	 *
	 * @param string $album_url Album URL.
	 * @param string $id        Item ID.
	 * @param string $rendition Rendition name.
	 * @return string Direct URL, or '' when unknown.
	 */
	public function resolve_media_url( $album_url, $id, $rendition ) {
		if ( '' === $id || '' === $rendition ) {
			return '';
		}
		$map = $this->get_media_map( $album_url );
		if ( false === $map ) {
			return '';
		}

		$url = isset( $map[ $id ][ $rendition ] ) ? (string) $map[ $id ][ $rendition ] : '';

		return $this->is_icloud_media_url( $url ) ? $url : '';
	}

	/**
	 * Whether a URL points to iCloud media over HTTPS.
	 *
	 * @param string $url URL.
	 * @return bool
	 */
	private function is_icloud_media_url( $url ) {
		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );

		return 'https' === wp_parse_url( $url, PHP_URL_SCHEME ) && '.icloud-content.com' === substr( $host, -strlen( '.icloud-content.com' ) );
	}

	/**
	 * Current direct media URLs of an album the plugin has rendered.
	 *
	 * See resolve_media_url() for which albums are served and refresh_media_map()
	 * for how long URLs are kept.
	 *
	 * @param string $album_url Album URL.
	 * @return array|false Map of item ID => rendition => URL; false when unknown.
	 */
	private function get_media_map( $album_url ) {
		if ( '' === $album_url || ! JZSA_ICloud_Provider::is_icloud_url( $album_url ) ) {
			return false;
		}
		if ( false === get_transient( $this->get_cache_key( $album_url ) ) && false === get_transient( $this->get_backup_cache_key( $album_url ) ) ) {
			return false;
		}

		$map_key  = 'jzsa_media_' . md5( $album_url );
		$lock_key = $map_key . '_lock';
		$stored   = get_transient( $map_key );
		if ( ! is_array( $stored ) || ! isset( $stored['urls'], $stored['fresh_until'] ) ) {
			$stored = false;
		}

		if ( false !== $stored && time() < $stored['fresh_until'] ) {
			$this->media_status = 'hit';
		} elseif ( false !== $stored ) {
			// Past the safety buffer but Apple still serves these URLs: one request
			// refreshes the map while all others keep using the old URLs, so nobody waits.
			if ( $this->acquire_media_lock( $lock_key ) ) {
				$this->media_status = 'refresh';
				$fresh              = $this->refresh_media_map( $album_url, $map_key );
				delete_option( $lock_key );
				if ( false !== $fresh ) {
					$stored = $fresh;
				}
			} else {
				$this->media_status = 'stale';
			}
		} elseif ( $this->acquire_media_lock( $lock_key ) ) {
			// Nothing usable: this request fetches the album, the others wait for it.
			$this->media_status = 'fetch';
			$stored             = $this->refresh_media_map( $album_url, $map_key );
			delete_option( $lock_key );
		} else {
			$this->media_status = 'wait';
			$deadline           = microtime( true ) + self::MEDIA_FETCH_WAIT;
			while ( false === $stored && microtime( true ) < $deadline ) {
				usleep( 250000 );
				$this->forget_cached_option( '_transient_' . $map_key );
				$stored = get_transient( $map_key );
				if ( ! is_array( $stored ) || ! isset( $stored['urls'] ) ) {
					$stored = false;
				}
			}
		}

		if ( false === $stored ) {
			return false;
		}

		return $stored['urls'];
	}

	/**
	 * Drop WordPress's in-request copy of an option so the next read hits the
	 * database. Without a persistent object cache, WordPress remembers within
	 * one request that an option was missing, so a request polling for a value
	 * written by another request would never see it.
	 *
	 * @param string $option Option name (for a transient: "_transient_<name>").
	 * @return void
	 */
	private function forget_cached_option( $option ) {
		if ( wp_using_ext_object_cache() ) {
			return;
		}
		wp_cache_delete( $option, 'options' );
		if ( 0 === strpos( $option, '_transient_' ) ) {
			wp_cache_delete( '_transient_timeout_' . substr( $option, strlen( '_transient_' ) ), 'options' );
		}
		wp_cache_delete( 'notoptions', 'options' );
	}

	/**
	 * Take the album's media refresh lock; add_option() is atomic, so only one
	 * request gets it. A lock older than any fetch can take is left by a
	 * request that died mid-fetch and is cleared.
	 *
	 * @param string $lock_key Option name.
	 * @return bool
	 */
	private function acquire_media_lock( $lock_key ) {
		if ( add_option( $lock_key, time(), '', false ) ) {
			return true;
		}
		$this->forget_cached_option( $lock_key );
		if ( (int) get_option( $lock_key, 0 ) < time() - self::MEDIA_FETCH_WAIT - 5 ) {
			delete_option( $lock_key );
		}

		return false;
	}

	/**
	 * Fetch fresh media URLs for an album and store them.
	 *
	 * The map counts as fresh until its earliest URL comes within
	 * MEDIA_URL_EXPIRY_BUFFER of Apple's expiry, and is kept (as a stale
	 * fallback) until shortly before that expiry itself.
	 *
	 * @param string $album_url Album URL.
	 * @param string $map_key   Transient name.
	 * @return array|false Stored map: urls, fresh_until; false when the fetch failed.
	 */
	private function refresh_media_map( $album_url, $map_key ) {
		// With captions, so edited captions and album titles are noticed too.
		$result = $this->icloud_provider->fetch_album( $album_url, true );
		if ( empty( $result['success'] ) ) {
			return false;
		}

		$stored = $this->build_media_map( $result['data']['photos'] );
		if ( $this->drop_album_cache_if_changed( $album_url, $result['data'] ) && JZSA_Thumbnail_Files::is_enabled() ) {
			// Photos, captions or the title changed: bring the stored thumbnails in line too,
			// and clear the cached pages now, so a page cache does not keep showing
			// the old album (a new photo alone stores nothing until the page is shown).
			JZSA_Thumbnail_Files::schedule( $album_url );
			JZSA_Thumbnail_Files::purge_pages( array( JZSA_Thumbnail_Files::album_key( $album_url ) ) );
		}
		$this->store_media_map( $map_key, $stored );

		return $stored;
	}

	/**
	 * Media URL map of fetched album items: id => rendition => URL, with its freshness.
	 *
	 * @param array $photos Album items as the provider returns them.
	 * @return array urls, fresh_until, lifetime.
	 */
	private function build_media_map( $photos ) {
		$map      = array();
		$lifetime = PHP_INT_MAX;
		foreach ( $photos as $item ) {
			if ( empty( $item['id'] ) ) {
				continue;
			}
			foreach ( $item['sources'] ?? array() as $source ) {
				if ( isset( $source['rendition'] ) ) {
					$map[ $item['id'] ][ $source['rendition'] ] = $source['url'];
					$lifetime = min( $lifetime, $this->media_url_lifetime( $source['url'] ) );
				}
			}
			if ( ! empty( $item['video_rendition'] ) && ! empty( $item['video'] ) ) {
				$map[ $item['id'] ][ $item['video_rendition'] ] = $item['video'];
				$lifetime = min( $lifetime, $this->media_url_lifetime( $item['video'] ) );
			}
			if ( ! empty( $item['alt_video'] ) ) {
				$map[ $item['id'] ]['Original'] = $item['alt_video'];
				$lifetime                       = min( $lifetime, $this->media_url_lifetime( $item['alt_video'] ) );
			}
		}
		if ( PHP_INT_MAX === $lifetime ) {
			$lifetime = self::MEDIA_URL_FALLBACK_TTL;
		}

		return array(
			'urls'        => $map,
			'fresh_until' => time() + $lifetime,
			'lifetime'    => $lifetime,
		);
	}

	/**
	 * Store a media URL map; stale URLs are kept for most of the buffer, while Apple still accepts them.
	 *
	 * @param string $map_key Transient name.
	 * @param array  $stored  Map from build_media_map().
	 */
	private function store_media_map( $map_key, $stored ) {
		$lifetime = $stored['lifetime'];
		unset( $stored['lifetime'] );
		set_transient( $map_key, $stored, max( 60, $lifetime + self::MEDIA_URL_EXPIRY_BUFFER - 30 ) );
	}

	/**
	 * Keep the media URLs of an iCloud album fetched for the page, so the page's
	 * request for them does not fetch the album from Apple a second time.
	 *
	 * @param string $album_url Album URL.
	 * @param array  $photos    Album items just fetched.
	 */
	private function remember_media_map( $album_url, $photos ) {
		if ( ! is_array( $photos ) || ! JZSA_ICloud_Provider::is_icloud_url( $album_url ) ) {
			return;
		}
		$stored = $this->build_media_map( $photos );
		if ( ! empty( $stored['urls'] ) ) {
			$this->store_media_map( 'jzsa_media_' . md5( $album_url ), $stored );
		}
		if ( JZSA_Thumbnail_Files::is_enabled() ) {
			// The album was just loaded again and may have changed: remove the files of
			// photos that left it (new photos are noticed when the page is prepared).
			JZSA_Thumbnail_Files::schedule( $album_url );
		}
	}

	/**
	 * Drop the album cache when the album changed in iCloud.
	 *
	 * The media map is fetched fresh every few minutes, while the album cache
	 * lasts days. When items were deleted, added or replaced (for example a
	 * video converted to MP4 has a new ID), the cached gallery would keep
	 * pointing at items that no longer exist; when a caption or the album
	 * title was edited, it would keep showing the old text. The next page
	 * view then fetches the album again. The long-lived backup is kept for
	 * outages.
	 *
	 * @param string $album_url  Album URL.
	 * @param array  $fresh_data Album data iCloud returned just now (photos, title, has_captions).
	 * @return bool Whether the cache was dropped.
	 */
	private function drop_album_cache_if_changed( $album_url, $fresh_data ) {
		$cached = get_transient( $this->get_cache_key( $album_url ) );
		if ( ! is_array( $cached ) || empty( $cached['photos'] ) || ! is_array( $cached['photos'] ) ) {
			return false;
		}

		// Texts are compared only when Apple returned the captions this time,
		// so a failed caption request never empties the cache.
		$with_texts    = ! empty( $fresh_data['has_captions'] );
		$title_changed = $with_texts
			&& array_key_exists( 'title', $cached )
			&& (string) $cached['title'] !== (string) ( $fresh_data['title'] ?? '' );
		$items_changed = $this->album_item_signature( $cached['photos'], $with_texts )
			!== $this->album_item_signature( $fresh_data['photos'] ?? array(), $with_texts );
		if ( ! $title_changed && ! $items_changed ) {
			return false;
		}

		delete_transient( $this->get_cache_key( $album_url ) );
		return true;
	}

	/**
	 * Item IDs of an album, optionally with their captions, in a stable order.
	 *
	 * @param array $photos     Album items.
	 * @param bool  $with_texts Include each item's caption.
	 * @return array ID => caption ('' when texts are left out or the item has none).
	 */
	private function album_item_signature( $photos, $with_texts ) {
		$signature = array();
		foreach ( (array) $photos as $item ) {
			if ( is_array( $item ) && ! empty( $item['id'] ) ) {
				$signature[ (string) $item['id'] ] = $with_texts ? (string) ( $item['description'] ?? '' ) : '';
			}
		}
		ksort( $signature, SORT_STRING );

		return $signature;
	}

	/**
	 * Seconds an iCloud media URL may still be used, keeping the safety buffer.
	 *
	 * @param string $url Media URL; its "e" parameter is the Unix expiry time.
	 * @return int
	 */
	private function media_url_lifetime( $url ) {
		parse_str( (string) wp_parse_url( $url, PHP_URL_QUERY ), $args );
		if ( empty( $args['e'] ) || ! ctype_digit( (string) $args['e'] ) ) {
			return self::MEDIA_URL_FALLBACK_TTL;
		}

		return max( 0, (int) $args['e'] - time() - self::MEDIA_URL_EXPIRY_BUFFER );
	}

	/**
	 * Turn this site's stable media URL back into the current direct URL.
	 *
	 * Downloads are proxied server-side, so they need the iCloud URL itself,
	 * not the redirect. Any other URL is returned unchanged.
	 *
	 * @param string $url Media URL posted by the browser.
	 * @return string
	 */
	public function resolve_stable_media_url( $url ) {
		$query = (string) wp_parse_url( $url, PHP_URL_QUERY );
		if ( '' === $query || strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) ) !== strtolower( (string) wp_parse_url( home_url( '/' ), PHP_URL_HOST ) ) ) {
			return $url;
		}

		parse_str( $query, $args );
		if ( empty( $args['jzsa_media'] ) ) {
			return $url;
		}

		return $this->resolve_media_url(
			isset( $args['album'] ) ? (string) $args['album'] : '',
			isset( $args['id'] ) ? (string) $args['id'] : '',
			isset( $args['r'] ) ? preg_replace( '/[^A-Za-z0-9]/', '', (string) $args['r'] ) : ''
		);
	}

	/**
	 * Whether the download proxy may fetch from a host (Google Photos or iCloud media).
	 *
	 * @param string $host Lowercase host name.
	 * @return bool
	 */
	private function is_downloadable_media_host( $host ) {
		// phpcs:ignore PluginCheck.CodeAnalysis.Offloading.OffloadedContent -- not loading anything: allowlist of the album media hosts the download proxy may fetch from.
		foreach ( array( 'googleusercontent.com', 'icloud-content.com' ) as $domain ) {
			if ( $domain === $host || substr( $host, -strlen( '.' . $domain ) ) === '.' . $domain ) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Answer a stable media URL (?jzsa_media=1) with a redirect to the current
	 * direct URL. Runs on wp_loaded, before WordPress routes the request, to
	 * keep the per-image cost low.
	 *
	 * @return void
	 */
	public function handle_media_redirect() {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- public, read-only media redirect; cached by browsers.
		if ( ! isset( $_GET['jzsa_media'] ) ) {
			return;
		}

		$album_url = isset( $_GET['album'] ) ? esc_url_raw( wp_unslash( $_GET['album'] ) ) : '';
		$id        = isset( $_GET['id'] ) ? sanitize_text_field( wp_unslash( $_GET['id'] ) ) : '';
		$rendition = isset( $_GET['r'] ) ? preg_replace( '/[^A-Za-z0-9]/', '', sanitize_text_field( wp_unslash( $_GET['r'] ) ) ) : '';
		// phpcs:enable WordPress.Security.NonceVerification.Recommended

		$started = microtime( true );
		$url     = $this->resolve_media_url( $album_url, $id, $rendition );
		// Visible in the browser's DevTools (Network > Timing): hit, stale, refresh, wait or fetch, and the time spent.
		header( sprintf( 'Server-Timing: jzsa;desc="%s";dur=%.1f', $this->media_status, ( microtime( true ) - $started ) * 1000 ) );
		if ( '' === $url ) {
			status_header( 404 );
			nocache_headers();
			exit;
		}

		// The browser may reuse the redirect only as long as the target stays valid.
		header( 'Cache-Control: public, max-age=' . $this->media_url_lifetime( $url ) );
		// phpcs:ignore WordPress.Security.SafeRedirect.wp_redirect_wp_redirect -- host checked in resolve_media_url().
		wp_redirect( $url, 302, 'Shared Albums' );
		exit;
	}

	/**
	 * AJAX: comment and reaction counts of an album's items, for activity="…".
	 *
	 * Only for albums this site already shows (in the album cache), so the
	 * endpoint cannot be used to fetch arbitrary pages. Counts are kept for
	 * ACTIVITY_CACHE_TTL; they change more often than the album itself.
	 *
	 * Answer: { counts: { <item id>: [ comments, reactions ] } }, reactions
	 * true when some exist but their number is unknown (Google), null when unknown.
	 */
	public function handle_activity() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- public, read-only. Pages may be cached for longer than a nonce lives.
		$album_url = isset( $_GET['album'] ) ? esc_url_raw( wp_unslash( $_GET['album'] ) ) : '';
		nocache_headers();

		$counts = $this->get_activity_counts( $album_url );
		if ( false === $counts ) {
			wp_send_json_error( null, 404 );
		}

		wp_send_json_success( array( 'counts' => (object) $counts ) );
	}

	/**
	 * Comment and reaction counts of an album the plugin has rendered.
	 *
	 * @param string $album_url   Album URL.
	 * @param bool   $cached_only Only counts that are already cached; false when they would need a fetch.
	 * @return array|false Item ID => array( comments, reactions ), or false for an unknown album.
	 */
	private function get_activity_counts( $album_url, $cached_only = false ) {
		$cached = '' === $album_url ? false : get_transient( $this->get_cache_key( $album_url ) );
		if ( ! is_array( $cached ) && '' !== $album_url ) {
			$cached = get_transient( $this->get_backup_cache_key( $album_url ) );
		}
		if ( ! is_array( $cached ) || empty( $cached['photos'] ) ) {
			return false;
		}

		$key    = 'jzsa_activity_' . md5( $album_url );
		$counts = get_transient( $key );
		if ( ! is_array( $counts ) && $cached_only ) {
			return false;
		}
		if ( ! is_array( $counts ) ) {
			if ( JZSA_ICloud_Provider::is_icloud_url( $album_url ) ) {
				$ids = array();
				foreach ( $cached['photos'] as $item ) {
					if ( is_array( $item ) && ! empty( $item['id'] ) ) {
						$ids[] = (string) $item['id'];
					}
				}
				$counts = $this->icloud_provider->fetch_activity( $album_url, $ids );
			} else {
				$counts = $this->provider->fetch_activity( $album_url );
			}
			if ( is_array( $counts ) ) {
				set_transient( $key, $counts, self::ACTIVITY_CACHE_TTL );
			} else {
				// The photos then show plain activity icons (still links), as if
				// nobody had commented, but only for a short while.
				set_transient( $key, array(), self::ACTIVITY_FAILURE_TTL );
			}
		}

		return is_array( $counts ) ? $counts : array();
	}

	/**
	 * Answer the current direct media URLs of one album in a single request.
	 *
	 * The browser uses them in place of the stable URLs (?jzsa_media=1) for the
	 * images it shows first, so it does not need one redirect per image. Public
	 * and read-only like the redirect itself, and limited the same way: only
	 * albums the plugin has rendered, only iCloud media hosts.
	 *
	 * Response: urls (item ID => rendition => URL) and ttl, the seconds the
	 * URLs may still be used; with a=1 also activity (see handle_activity()).
	 *
	 * @return void
	 */
	public function handle_media_urls() {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- public, read-only; same data as the media redirect. Pages may be cached for longer than a nonce lives.
		$album_url  = isset( $_GET['album'] ) ? esc_url_raw( wp_unslash( $_GET['album'] ) ) : '';
		$renditions = isset( $_GET['r'] ) ? explode( ',', sanitize_text_field( wp_unslash( $_GET['r'] ) ) ) : array();
		$activity   = isset( $_GET['a'] ) && '1' === $_GET['a'];
		// phpcs:enable WordPress.Security.NonceVerification.Recommended

		$wanted = array();
		foreach ( $renditions as $rendition ) {
			$rendition = preg_replace( '/[^A-Za-z0-9]/', '', $rendition );
			if ( '' !== $rendition ) {
				$wanted[ $rendition ] = true;
			}
		}

		$map = empty( $wanted ) ? false : $this->get_media_map( $album_url );
		nocache_headers();
		if ( false === $map ) {
			wp_send_json_error( null, 404 );
		}

		$urls = array();
		$ttl  = PHP_INT_MAX;
		foreach ( $map as $id => $item_renditions ) {
			foreach ( (array) $item_renditions as $rendition => $url ) {
				if ( isset( $wanted[ $rendition ] ) && $this->is_icloud_media_url( (string) $url ) ) {
					$urls[ $id ][ $rendition ] = (string) $url;
					$ttl                       = min( $ttl, $this->media_url_lifetime( (string) $url ) );
				}
			}
		}

		$data = array(
			'urls' => (object) $urls,
			'ttl'  => empty( $urls ) ? 0 : $ttl,
		);
		// a=1: the album shows activity, so its counts come along and the page
		// needs one request to the site instead of two (each one boots WordPress).
		// Only cached counts: fetching them would hold back the photos; without
		// them the page asks for the counts separately (jzsa_activity).
		if ( $activity ) {
			$counts = $this->get_activity_counts( $album_url, true );
			if ( false !== $counts ) {
				$data['activity'] = (object) $counts;
			}
		}

		wp_send_json_success( $data );
	}

	/**
	 * Prepare photo URLs with dimensions (including preview and full sizes).
	 *
	 * Accepts media items as either plain URL strings (images) or associative
	 * arrays with 'url' and 'type' keys (for videos). This provides backward
	 * compatibility with cached data that stores plain strings.
	 *
	 * @param array $base_items     Base media items (strings or arrays).
	 * @param int   $full_width     Full image width.
	 * @param int   $full_height    Full image height.
	 * @param int   $preview_width  Preview image width (optional).
	 * @param int   $preview_height Preview image height (optional).
	 * @param int   $max_entries    Maximum number of media entries to include from the album.
	 * @return array Photo objects with preview and full URLs.
	 */
	private function prepare_photo_urls( $base_items, $full_width, $full_height, $preview_width = null, $preview_height = null, $max_entries = self::DEFAULT_MAX_PHOTOS_PER_ALBUM, $show_videos = true ) {
		// Determine effective limit: requested per-album limit clamped to global MAX_PHOTOS.
		$limit = intval( $max_entries );

		if ( $limit <= 0 ) {
			$limit = self::DEFAULT_MAX_PHOTOS_PER_ALBUM;
		}

		if ( $limit > self::MAX_PHOTOS ) {
			$limit = self::MAX_PHOTOS;
		}

		$photos           = array();
		$thumbnail_albums = array();
		foreach ( $base_items as $item ) {
			// Support both plain URL strings (backward compat) and object format.
			if ( is_array( $item ) ) {
				$base = $item['url'];
				$type = isset( $item['type'] ) ? $item['type'] : 'image';
			} else {
				$base = $item;
				$type = 'image';
			}

			// Filter out videos when show-videos is disabled.
			if ( ! $show_videos && 'video' === $type ) {
				continue;
			}

			if ( is_array( $item ) && ! empty( $item['sources'] ) && is_array( $item['sources'] ) ) {
				// Fixed renditions (iCloud): choose sizes instead of building Google suffixes.
				$photo = array(
					'full'  => $this->pick_fixed_source( $item, $full_width, $full_height ),
					'thumb' => $this->pick_fixed_source( $item, self::DEFAULT_THUMB_WIDTH, self::DEFAULT_THUMB_HEIGHT ),
				);
				if ( $preview_width && $preview_height ) {
					$photo['preview'] = $this->pick_fixed_source( $item, $preview_width, $preview_height );
					// Gallery tiles start with the smallest rendition, as iCloud's own album
					// page does; the page switches to the preview only for tiles bigger than
					// it. Explicit source-width/source-height keep the preview from the start.
					if ( 'video' !== $type && self::DEFAULT_SOURCE_WIDTH === (int) $preview_width && self::DEFAULT_SOURCE_HEIGHT === (int) $preview_height ) {
						$smallest = reset( $item['sources'] );
						$tile     = $this->stable_media_url( $item, isset( $smallest['rendition'] ) ? $smallest['rendition'] : '', $smallest['url'] );
						if ( $tile !== $photo['preview'] ) {
							$photo['tile'] = $tile;
							$photo         = $this->use_thumbnail_file( $photo, $item, $thumbnail_albums );
						}
					}
				}
				if ( 'video' === $type && ! empty( $item['video'] ) ) {
					$photo['type']  = 'video';
					$photo['video'] = $this->stable_media_url( $item, $item['video_rendition'] ?? '', $item['video'] );
				}
				if ( $show_videos && 'video' !== $type && ! empty( $item['alt_video'] ) && ! empty( $item['alt_video_type'] ) ) {
					// A movie most browsers cannot play (AVI, ...): the page turns it into a video
					// only where the browser says it can play this type.
					$photo['alt_video']      = $this->stable_media_url( $item, 'Original', $item['alt_video'] );
					$photo['alt_video_type'] = $item['alt_video_type'];
				}
			} else {
				$photo = array(
					'full'  => sprintf( '%s=w%d-h%d', $base, $full_width, $full_height ),
					'thumb' => sprintf( '%s=w%d-h%d-c', $base, self::DEFAULT_THUMB_WIDTH, self::DEFAULT_THUMB_HEIGHT ),
				);

				// Add preview URL if dimensions provided.
				if ( $preview_width && $preview_height ) {
					$photo['preview'] = sprintf( '%s=w%d-h%d', $base, $preview_width, $preview_height );
				}
			}

			// Add video-specific fields.
			if ( 'video' === $type && ! isset( $photo['video'] ) && empty( $item['sources'] ) ) {
				$photo['type']  = 'video';
				$photo['video'] = $base . '=dv';
				// Append -no to preview/full URLs for videos to suppress
				// Google's baked-in play button overlay on the thumbnail.
				if ( isset( $photo['preview'] ) ) {
					$photo['preview'] .= '-no';
				}
				$photo['full'] .= '-no';
			}

			// Pass through metadata fields extracted from album HTML.
			if ( is_array( $item ) ) {
				foreach ( array( 'id', 'filename', 'timestamp', 'width', 'height', 'filesize', 'duration', 'description', 'camera', 'camera_make', 'camera_model', 'exif', 'aperture', 'shutter', 'focal', 'iso' ) as $meta_key ) {
					// Note: 'id' is the AF1Qip… media ID, needed by Wave 2 JS for individual photo page fetching.
						if ( isset( $item[ $meta_key ] ) ) {
							$photo[ $meta_key ] = $item[ $meta_key ];
						}
					}
			}

			$photos[] = $photo;

			// Stop once we have enough visible entries.
			if ( count( $photos ) >= $limit ) {
				break;
			}
		}

		foreach ( $thumbnail_albums as $album_url => $missing ) {
			JZSA_Thumbnail_Files::album_shown( $album_url, $missing );
		}

		return $photos;
	}

	/**
	 * Point a gallery tile at its stored thumbnail file when the site keeps them.
	 *
	 * The stable URL stays as tile_fallback, for a file deleted after the page
	 * was cached. Albums with missing files are noted, so a background run
	 * stores them (see store_thumbnail_files()).
	 *
	 * @param array $photo            Prepared photo with a tile.
	 * @param array $item             Album item.
	 * @param array $thumbnail_albums Album URL => whether files are missing; updated.
	 * @return array Photo.
	 */
	private function use_thumbnail_file( $photo, $item, &$thumbnail_albums ) {
		// Admin pages and Playground previews (Guide samples) never fill the site's disk with sample albums.
		if ( empty( $item['media_album'] ) || empty( $item['id'] ) || ! JZSA_Thumbnail_Files::is_enabled() || ( is_admin() && ! wp_doing_ajax() ) || $this->rendering_admin_preview ) {
			return $photo;
		}
		$album_url = (string) $item['media_album'];
		$local     = JZSA_Thumbnail_Files::local_url( $album_url, $item['id'] );
		if ( ! isset( $thumbnail_albums[ $album_url ] ) ) {
			$thumbnail_albums[ $album_url ] = false;
		}
		if ( '' === $local ) {
			$thumbnail_albums[ $album_url ] = true;
			return $photo;
		}
		$photo['tile_fallback'] = $photo['tile'];
		$photo['tile']          = $local;
		return $photo;
	}

	/**
	 * Background run (WP-Cron): store the thumbnails of an iCloud album as files.
	 *
	 * Uses the album's current direct URLs, fetching them from Apple when they
	 * expired, so it does not depend on a visitor's page.
	 *
	 * @param string $album_url Album URL.
	 * @return void
	 */
	public function store_thumbnail_files( $album_url ) {
		$album_url = (string) $album_url;
		if ( ! JZSA_Thumbnail_Files::is_enabled() || ! JZSA_ICloud_Provider::is_icloud_url( $album_url ) ) {
			return;
		}
		$cached = get_transient( $this->get_cache_key( $album_url ) );
		if ( ! is_array( $cached ) || empty( $cached['photos'] ) || ! is_array( $cached['photos'] ) ) {
			$cached = get_transient( $this->get_backup_cache_key( $album_url ) );
		}
		if ( ! is_array( $cached ) || empty( $cached['photos'] ) || ! is_array( $cached['photos'] ) ) {
			return;
		}
		$map = $this->get_media_map( $album_url );
		if ( false === $map ) {
			return;
		}

		$wanted = array();
		foreach ( $cached['photos'] as $item ) {
			if ( ! is_array( $item ) || empty( $item['id'] ) || empty( $item['sources'] ) || ( isset( $item['type'] ) && 'video' === $item['type'] ) ) {
				continue;
			}
			$smallest  = reset( $item['sources'] );
			$rendition = isset( $smallest['rendition'] ) ? (string) $smallest['rendition'] : '';
			$url       = isset( $map[ $item['id'] ][ $rendition ] ) ? (string) $map[ $item['id'] ][ $rendition ] : '';
			if ( '' !== $url && $this->is_icloud_media_url( $url ) ) {
				$wanted[ (string) $item['id'] ] = $url;
			}
			if ( count( $wanted ) >= self::MAX_PHOTOS ) {
				break;
			}
		}
		if ( empty( $wanted ) ) {
			return;
		}

		$result = JZSA_Thumbnail_Files::sync_album( $album_url, $wanted );
		if ( $result['missing'] > 0 && $result['stored'] > 0 ) {
			// Out of time for this run: carry on in the next one.
			JZSA_Thumbnail_Files::schedule( $album_url );
		}
	}

	/**
	 * Switch large plain photo sliders to progressive chunk loading.
	 *
	 * @param array $config Shortcode render config.
	 * @return array
	 */
	private function apply_progressive_slider_loading_config( $config ) {
		if ( ! $this->should_use_progressive_slider_loading( $config ) ) {
			return $config;
		}

		$config['progressive-loading']           = true;
		$config['progressive-total-count']       = count( $config['photos'] );
		$config['progressive-initial-chunk-size'] = self::PROGRESSIVE_SLIDER_INITIAL_CHUNK;
		$config['progressive-chunk-size']        = self::PROGRESSIVE_SLIDER_CHUNK_SIZE;
		$config['photos']                        = array();

		return $config;
	}

	/**
	 * Decide whether a render should use progressive slider chunk loading.
	 *
	 * Scope is intentionally narrow: slider mode only, no mosaic, no videos.
	 *
	 * @param array $config Shortcode render config.
	 * @return bool
	 */
	private function should_use_progressive_slider_loading( $config ) {
		if ( empty( $config['mode'] ) || 'slider' !== $config['mode'] ) {
			return false;
		}

		if ( ! empty( $config['mosaic'] ) || empty( $config['photos'] ) || ! is_array( $config['photos'] ) ) {
			return false;
		}

		if ( count( $config['photos'] ) <= self::PROGRESSIVE_SLIDER_THRESHOLD ) {
			return false;
		}

		foreach ( $config['photos'] as $photo ) {
			if ( is_array( $photo ) && isset( $photo['type'] ) && 'video' === $photo['type'] ) {
				return false;
			}
		}

		return true;
	}

	/**
	 * Create a stable, album-specific capability for pages that may outlive their cache.
	 *
	 * The token is signed with WordPress's site secret, so it remains verifiable when
	 * transients are evicted and when cached page HTML is served by an external cache.
	 *
	 * @param string $album_url Album URL.
	 * @return string
	 */
	private function create_album_access_token( $album_url ) {
		$album_url = html_entity_decode( esc_url_raw( $album_url ), ENT_QUOTES, 'UTF-8' );
		return wp_hash( 'jzsa_album_access:' . $album_url, 'auth' );
	}

	/**
	 * Validate the album-specific capability emitted with a rendered gallery.
	 *
	 * @param string $album_url   Album URL.
	 * @param string $access_token Album access token.
	 * @return bool
	 */
	private function has_valid_album_access_token( $album_url, $access_token ) {
		return '' !== $album_url
			&& '' !== $access_token
			&& hash_equals( $this->create_album_access_token( $album_url ), $access_token );
	}

	/**
	 * Fetch cached album base items or prime the cache on demand.
	 *
	 * @param string $album_url Album URL.
	 * @return array Result array with success/data/error keys.
	 */
	private function get_cached_or_fresh_album_data( $album_url ) {
		$cache_key    = $this->get_cache_key( $album_url );
		$expiry_key   = $this->get_expiration_key( $album_url );
		$cached_data  = get_transient( $cache_key );

		if ( is_array( $cached_data ) && ! empty( $cached_data['photos'] ) && is_array( $cached_data['photos'] ) ) {
			return array(
				'success' => true,
				'data'    => $cached_data,
				'error'   => null,
			);
		}

		$result = $this->get_provider_for_url( $album_url )->fetch_album( $album_url );
		if ( ! $result['success'] ) {
			return $result;
		}

		$cache_duration = (int) get_option( $expiry_key, self::DEFAULT_CACHE_REFRESH * 3600 );
		if ( $cache_duration <= 0 ) {
			$cache_duration = self::DEFAULT_CACHE_REFRESH * 3600;
			update_option( $expiry_key, $cache_duration, false );
		}

		$cached_data = array(
			'title'         => $result['data']['title'] ?? null,
			'photos'        => $result['data']['photos'],
			'is_deprecated' => $result['is_deprecated'],
			'total_count'   => $result['data']['total_count'] ?? null,
		);

		list( $cached_data, $cache_ttl ) = $this->album_cache_entry( $album_url, $cached_data, $cache_duration );
		set_transient( $cache_key, $cached_data, $cache_ttl );
		$this->forget_photo_meta( $album_url, $cached_data['photos'] );
		set_transient( $this->get_backup_cache_key( $album_url ), $cached_data, self::BACKUP_CACHE_TTL );
		$this->remember_media_map( $album_url, $result['data']['photos'] );

		return array(
			'success' => true,
			'data'    => $cached_data,
			'error'   => null,
		);
	}

	/**
	 * Prepare a filtered chunk of visible photos for progressive loading.
	 *
	 * @param array  $base_items      Cached base album items.
	 * @param string $album_url       Album URL.
	 * @param int    $offset          Zero-based visible-item offset.
	 * @param int    $chunk_size      Number of visible items to return.
	 * @param int    $full_width      Full image width.
	 * @param int    $full_height     Full image height.
	 * @param int    $preview_width   Preview image width.
	 * @param int    $preview_height  Preview image height.
	 * @param int    $max_entries     Visible album limit.
	 * @param bool   $show_videos     Whether videos are included.
	 * @return array
	 */
	private function prepare_photo_chunk( $base_items, $album_url, $offset, $chunk_size, $full_width, $full_height, $preview_width, $preview_height, $max_entries, $show_videos ) {
		$limit = intval( $max_entries );
		if ( $limit <= 0 ) {
			$limit = self::DEFAULT_MAX_PHOTOS_PER_ALBUM;
		}
		if ( $limit > self::MAX_PHOTOS ) {
			$limit = self::MAX_PHOTOS;
		}

		$offset = max( 0, intval( $offset ) );
		$chunk_size = max( 1, min( self::MAX_PHOTOS, intval( $chunk_size ) ) );

		$selected_items   = array();
		$selected_indexes = array();
		$visible_total    = 0;

		foreach ( $base_items as $item ) {
			$type = is_array( $item ) && isset( $item['type'] ) ? $item['type'] : 'image';
			if ( ! $show_videos && 'video' === $type ) {
				continue;
			}

			if ( $visible_total >= $limit ) {
				break;
			}

			if ( $visible_total >= $offset && count( $selected_items ) < $chunk_size ) {
				$selected_items[]   = $item;
				$selected_indexes[] = $visible_total;
			}

			$visible_total++;
		}

		$selected_count = count( $selected_items );
		if ( 0 === $selected_count ) {
			return array(
				'photos'      => array(),
				'total_count' => $visible_total,
			);
		}

		$hydrated_items = $this->hydrate_cached_photo_meta(
			$selected_items,
			$album_url,
			$selected_count,
			$show_videos
		);
		$photos = $this->prepare_photo_urls(
			$hydrated_items,
			$full_width,
			$full_height,
			$preview_width,
			$preview_height,
			$selected_count,
			$show_videos
		);

		foreach ( $photos as $index => &$photo ) {
			$photo['globalIndex'] = $selected_indexes[ $index ];
		}
		unset( $photo );

		return array(
			'photos'      => $photos,
			'total_count' => $visible_total,
		);
	}

	/**
	 * Render error message for fetch failures
	 *
	 * @param string $error     Error message
	 * @param string $album_url Album URL, used to word the message for its source
	 * @return string HTML
	 */
	private function render_fetch_error( $error, $album_url = '' ) {
		// Signal to page-caching plugins that they must not store this transient
		// failure response. The next visitor should always get a fresh attempt.
		if ( ! headers_sent() && ! wp_doing_ajax() ) {
			nocache_headers();
			if ( ! defined( 'DONOTCACHEPAGE' ) ) {
				// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedConstantFound -- Standard cache-plugin interoperability constant.
				define( 'DONOTCACHEPAGE', true );
			}
		}

		if ( JZSA_ICloud_Provider::is_icloud_url( $album_url ) ) {
			return $this->render_icloud_fetch_error( $error );
		}

		if ( strpos( $error, 'Invalid' ) !== false ) {
			return $this->renderer->render_error(
				__( 'Invalid Album URL', 'janzeman-shared-albums-for-google-photos' ),
				__( 'The URL provided is not a valid Google Photos or iCloud shared album link.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Please use a full share link, for example https://photos.google.com/share/... or https://photos.icloud.com/shared/album/... ', 'janzeman-shared-albums-for-google-photos' ) .
					' <a href="https://support.google.com/photos/answer/6131416" target="_blank" rel="noopener">' .
					esc_html__( 'How to share a Google Photos album', 'janzeman-shared-albums-for-google-photos' ) . '</a>'
			);
		}

		if ( strpos( $error, 'No photos' ) !== false ) {
			return $this->renderer->render_error(
				__( 'No Photos Found', 'janzeman-shared-albums-for-google-photos' ),
				__( 'No photos were found in this album.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'The album might be empty or the sharing link might have expired. Please check the album and try again.', 'janzeman-shared-albums-for-google-photos' )
			);
		}

		return $this->renderer->render_error(
			__( 'Unable to Load Album', 'janzeman-shared-albums-for-google-photos' ),
			__( 'Could not fetch the Google Photos album.', 'janzeman-shared-albums-for-google-photos' ),
			__( 'The album might be private or the link might be incorrect. Make sure the album is publicly shared. ', 'janzeman-shared-albums-for-google-photos' ) .
				' <a href="https://support.google.com/photos/answer/6131416" target="_blank" rel="noopener">' .
					esc_html__( 'Check album sharing settings', 'janzeman-shared-albums-for-google-photos' ) . '</a>'
		);
	}

	/**
	 * Render error message for iCloud fetch failures.
	 *
	 * @param string $error Error message from JZSA_ICloud_Provider.
	 * @return string HTML
	 */
	private function render_icloud_fetch_error( $error ) {
		if ( strpos( $error, 'Invalid' ) !== false ) {
			return $this->renderer->render_error(
				__( 'Invalid iCloud Album URL', 'janzeman-shared-albums-for-google-photos' ),
				__( 'The URL provided is not a valid iCloud shared album link.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'In the Photos app, open the shared album, turn on sharing for anyone with the link, and copy the album link: https://photos.icloud.com/shared/album/...', 'janzeman-shared-albums-for-google-photos' )
			);
		}

		if ( strpos( $error, 'No photos' ) !== false ) {
			return $this->renderer->render_error(
				__( 'No Photos Found', 'janzeman-shared-albums-for-google-photos' ),
				__( 'No photos were found in this album.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'The album might be empty or the sharing link might have been turned off. Please check the album and try again.', 'janzeman-shared-albums-for-google-photos' )
			);
		}

		return $this->renderer->render_error(
			__( 'Unable to Load Album', 'janzeman-shared-albums-for-google-photos' ),
			__( 'Could not fetch the iCloud shared album.', 'janzeman-shared-albums-for-google-photos' ),
			__( 'Make sure the shared album can be viewed by anyone with the link, and that the link is correct.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Get cache key for album URL
	 * Uses MD5 hash of URL for global caching (independent of post)
	 *
	 * @param string $url Album URL
	 * @return string Cache key
	 */
	private function get_cache_key( $url ) {
		return 'jzsa_album_' . md5( $url );
	}

	/**
	 * Get cache expiration option key
	 *
	 * @param string $url Album URL
	 * @return string Option key
	 */
	private function get_expiration_key( $url ) {
		return 'jzsa_expiry_' . md5( $url );
	}

	/**
	 * Get long-lived stale-backup cache key for an album URL.
	 *
	 * A backup copy is stored with a 30-day TTL alongside the primary transient.
	 * When a fresh fetch fails, the backup is served instead so a temporary Google
	 * Photos outage never empties the gallery for visitors.
	 *
	 * @param string $url Album URL.
	 * @return string Cache key.
	 */
	private function get_backup_cache_key( $url ) {
		return 'jzsa_backup_album_' . md5( $url );
	}

	/**
	 * Whether a URL is a Google Photos shared photo page that may be fetched.
	 *
	 * Requires https, the exact host photos.google.com, no credentials or port,
	 * and a /share/ path, so that a host name hidden in the path or query is refused.
	 *
	 * @param string $url URL to check.
	 * @return bool
	 */
	private function is_google_photo_page_url( $url ) {
		$parts = wp_parse_url( $url );
		if ( ! is_array( $parts ) || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return false;
		}

		if ( 'https' !== strtolower( $parts['scheme'] ) || 'photos.google.com' !== strtolower( $parts['host'] ) ) {
			return false;
		}

		if ( isset( $parts['user'] ) || isset( $parts['pass'] ) || isset( $parts['port'] ) ) {
			return false;
		}

		return isset( $parts['path'] ) && 0 === strpos( $parts['path'], '/share/' );
	}

	/**
	 * Get cache key for per-photo metadata.
	 *
	 * @param string $photo_url Individual Google Photos page URL.
	 * @return string
	 */
	private function get_photo_meta_cache_key( $photo_url ) {
		if ( preg_match( '#/photo/([^?&/]+)#', $photo_url, $matches ) ) {
			return 'jzsa_photo_meta_' . md5( $matches[1] );
		}

		return 'jzsa_photo_meta_' . md5( $photo_url );
	}

	/**
	 * Collect known media IDs for an album so related per-photo caches can be cleared.
	 *
	 * Uses the cached album payload, or its long-lived backup. Without either,
	 * no IDs are known and the per-photo caches simply expire on their own.
	 *
	 * @param string $album_url Album share URL.
	 * @return string[]
	 */
	private function get_album_media_ids( $album_url ) {
		if ( empty( $album_url ) ) {
			return array();
		}

		// Only the cached album is read, never Google Photos or iCloud: this runs
		// while a post is saved, and a fetch there can take long enough to stall
		// the editor's save request (GitHub issue #14).
		$photos = array();
		foreach ( array( $this->get_cache_key( $album_url ), $this->get_backup_cache_key( $album_url ) ) as $key ) {
			$cached = get_transient( $key );
			if ( is_array( $cached ) && ! empty( $cached['photos'] ) && is_array( $cached['photos'] ) ) {
				$photos = $cached['photos'];
				break;
			}
		}

		$ids = array();
		foreach ( $photos as $photo ) {
			if ( is_array( $photo ) && ! empty( $photo['id'] ) ) {
				$ids[ $photo['id'] ] = true;
			}
		}

		return array_keys( $ids );
	}

	/**
	 * Clear all cache entries related to a single album.
	 *
	 * @param string $album_url Album share URL.
	 * @return void
	 */
	private function clear_album_related_caches( $album_url ) {
		if ( empty( $album_url ) ) {
			return;
		}

		$media_ids = $this->get_album_media_ids( $album_url );

		delete_transient( $this->get_cache_key( $album_url ) );
		delete_transient( $this->get_backup_cache_key( $album_url ) );
		delete_transient( 'jzsa_media_' . md5( $album_url ) );
		delete_transient( 'jzsa_activity_' . md5( $album_url ) );
		delete_option( $this->get_expiration_key( $album_url ) );

		foreach ( $media_ids as $media_id ) {
			$photo_url = $this->build_photo_page_url( $album_url, $media_id );
			if ( '' !== $photo_url ) {
				delete_transient( $this->get_photo_meta_cache_key( $photo_url ) );
			}
		}
	}

	/**
	 * Forget the cached details (description, EXIF, filename) of an album's photos.
	 *
	 * Called when the album itself is loaded again, so a caption edited in
	 * Google Photos is never older than album-cache-refresh (the details are
	 * otherwise kept for PHOTO_META_CACHE_TTL). They load again when a photo
	 * is shown. iCloud albums keep no such details.
	 *
	 * @param string $album_url Album URL.
	 * @param array  $photos    Album items.
	 */
	private function forget_photo_meta( $album_url, $photos ) {
		foreach ( (array) $photos as $photo ) {
			$photo_url = is_array( $photo ) && ! empty( $photo['id'] ) ? $this->build_photo_page_url( $album_url, $photo['id'] ) : '';
			if ( '' !== $photo_url ) {
				delete_transient( $this->get_photo_meta_cache_key( $photo_url ) );
			}
		}
	}

	/**
	 * Build an individual photo page URL from album URL and media ID.
	 *
	 * @param string $album_url Album share URL.
	 * @param string $media_id  Google Photos media ID.
	 * @return string
	 */
	private function build_photo_page_url( $album_url, $media_id ) {
		if ( empty( $album_url ) || empty( $media_id ) ) {
			return '';
		}

		if ( ! preg_match( '#/share/([^?]+)\?key=([^&]+)#', $album_url, $matches ) ) {
			return '';
		}

		return 'https://photos.google.com/share/' . $matches[1] . '/photo/' . rawurlencode( $media_id ) . '?key=' . rawurlencode( $matches[2] );
	}

	/**
	 * Parse a filename from a Content-Disposition header.
	 *
	 * @param string $content_disposition Header value.
	 * @return string
	 */
	private function parse_content_disposition_filename( $content_disposition ) {
		if ( empty( $content_disposition ) || ! is_string( $content_disposition ) ) {
			return '';
		}

		// sanitize_file_name() is intentionally NOT used here: it converts
		// non-ASCII characters (ø→o, æ→a, etc.) and replaces spaces with hyphens,
		// which corrupts display-only filenames. We just strip control characters.
		if ( preg_match( "/filename\*\s*=\s*(?:UTF-8''|utf-8'')?([^;]+)/i", $content_disposition, $matches ) ) {
			$fn = rawurldecode( trim( $matches[1], " \t\n\r\0\x0B\"'" ) );
			return preg_replace( '/[\x00-\x1F\x7F]/', '', $fn );
		}

		if ( preg_match( '/filename\s*=\s*"([^"]+)"/i', $content_disposition, $matches ) ) {
			return preg_replace( '/[\x00-\x1F\x7F]/', '', $matches[1] );
		}

		if ( preg_match( '/filename\s*=\s*([^;]+)/i', $content_disposition, $matches ) ) {
			$fn = trim( $matches[1], " \t\n\r\0\x0B\"'" );
			return preg_replace( '/[\x00-\x1F\x7F]/', '', $fn );
		}

		return '';
	}

	/**
	 * Normalize a Google media URL so it returns download headers with filename.
	 *
	 * @param string $media_url  Raw media URL.
	 * @param string $media_type Media type: photo or video.
	 * @return string
	 */
	private function normalize_media_url_for_filename( $media_url, $media_type ) {
		$media_url = html_entity_decode( (string) $media_url, ENT_QUOTES );
		$media_url = str_replace(
			array( '\u003d', '\u0026', '\/' ),
			array( '=', '&', '/' ),
			$media_url
		);

		if ( 'video' === $media_type ) {
			return $media_url;
		}

		$base = preg_replace( '/=.+$/', '', $media_url );
		return $base . '=d';
	}

	/**
	 * Fetch original filename from a Google media response header.
	 *
	 * @param string $media_url  Media URL.
	 * @param string $media_type Media type: photo or video.
	 * @return string
	 */
	private function fetch_remote_filename( $media_url, $media_type ) {
		if ( empty( $media_url ) ) {
			return '';
		}

		$request_url = $this->normalize_media_url_for_filename( $media_url, $media_type );
		$parsed_url  = wp_parse_url( $request_url );
		if ( empty( $parsed_url['scheme'] ) || 'https' !== $parsed_url['scheme'] || empty( $parsed_url['host'] ) ) {
			return '';
		}

		$host = strtolower( $parsed_url['host'] );
		// phpcs:ignore PluginCheck.CodeAnalysis.Offloading.OffloadedContent -- not loading anything: the download proxy only fetches from Google Photos media hosts (allowlist).
		if ( 'googleusercontent.com' !== $host && substr( $host, -strlen( '.googleusercontent.com' ) ) !== '.googleusercontent.com' ) {
			return '';
		}

		$context = stream_context_create(
			array(
				'http' => array(
					'method'        => 'GET',
					'timeout'       => 20,
					'ignore_errors' => true,
					'header'        => "Range: bytes=0-0\r\nUser-Agent: WordPress/" . get_bloginfo( 'version' ) . '; ' . get_bloginfo( 'url' ) . "\r\n",
				),
			)
		);

		$headers = @get_headers( $request_url, true, $context );
		if ( false === $headers || ! is_array( $headers ) ) {
			return '';
		}

		$content_disposition = '';
		foreach ( $headers as $key => $value ) {
			if ( 0 === strcasecmp( (string) $key, 'Content-Disposition' ) ) {
				$content_disposition = is_array( $value ) ? end( $value ) : $value;
				break;
			}
		}

		return $this->parse_content_disposition_filename( $content_disposition );
	}

	/**
	 * Strip internal cache bookkeeping keys from a photo meta payload.
	 *
	 * @param array $meta Cached meta array.
	 * @return array
	 */
	private function filter_public_photo_meta( $meta ) {
		if ( ! is_array( $meta ) ) {
			return array();
		}

		unset( $meta['_fetched_exif'], $meta['_fetched_description'], $meta['_fetched_filename'] );

		if (
			( isset( $meta['camera_make'] ) || isset( $meta['camera_model'] ) ) &&
			isset( $this->provider ) &&
			is_object( $this->provider ) &&
			method_exists( $this->provider, 'format_camera_display_name' )
		) {
			$meta['camera'] = $this->provider->format_camera_display_name(
				$meta['camera_make'] ?? '',
				$meta['camera_model'] ?? ''
			);
		}

		return $meta;
	}

	/**
	 * Filenames of album items flagged as videos that browsers cannot play
	 * (for example AVI from older cameras), for the admin-only notice.
	 *
	 * @param array $items Base album items.
	 * @return array Original filenames.
	 */
	private function unplayable_video_names( $items ) {
		$names = array();
		if ( ! is_array( $items ) ) {
			return $names;
		}
		foreach ( $items as $item ) {
			if ( is_array( $item ) && ! empty( $item['unplayable_video'] ) ) {
				$names[] = is_string( $item['unplayable_video'] ) ? $item['unplayable_video'] : (string) ( $item['id'] ?? '' );
			}
		}
		return $names;
	}

	/**
	 * Merge cached per-photo metadata into album items before initial render.
	 *
	 * This lets filename/EXIF placeholders render immediately on page load when we
	 * already have them cached from previous visits, instead of waiting for the
	 * background Wave 2 AJAX path again.
	 *
	 * @param array  $base_items   Album items as returned by the provider/cache.
	 * @param string $album_url    Album share URL.
	 * @param int    $max_entries  Maximum visible entries to hydrate.
	 * @param bool   $show_videos  Whether videos are included in the visible list.
	 * @return array
	 */
	private function hydrate_cached_photo_meta( $base_items, $album_url, $max_entries = self::DEFAULT_MAX_PHOTOS_PER_ALBUM, $show_videos = true ) {
		if ( empty( $album_url ) || empty( $base_items ) || ! is_array( $base_items ) ) {
			return $base_items;
		}

		$limit = intval( $max_entries );
		if ( $limit <= 0 ) {
			$limit = self::DEFAULT_MAX_PHOTOS_PER_ALBUM;
		}
		if ( $limit > self::MAX_PHOTOS ) {
			$limit = self::MAX_PHOTOS;
		}

		$visible_count = 0;
		foreach ( $base_items as $index => $item ) {
			if ( ! is_array( $item ) ) {
				$visible_count++;
				if ( $visible_count >= $limit ) {
					break;
				}
				continue;
			}

			$type = isset( $item['type'] ) ? $item['type'] : 'image';
			if ( ! $show_videos && 'video' === $type ) {
				continue;
			}

			if ( empty( $item['id'] ) ) {
				$visible_count++;
				if ( $visible_count >= $limit ) {
					break;
				}
				continue;
			}

			$photo_url = $this->build_photo_page_url( $album_url, $item['id'] );
			if ( $photo_url ) {
				$cached_meta = get_transient( $this->get_photo_meta_cache_key( $photo_url ) );
				$cached_meta = $this->filter_public_photo_meta( $cached_meta );
				if ( ! empty( $cached_meta ) ) {
					foreach ( array( 'filename', 'description', 'camera', 'camera_make', 'camera_model', 'exif', 'aperture', 'shutter', 'focal', 'iso' ) as $meta_key ) {
						if ( isset( $cached_meta[ $meta_key ] ) && '' !== $cached_meta[ $meta_key ] ) {
							$base_items[ $index ][ $meta_key ] = $cached_meta[ $meta_key ];
						}
					}
				}
			}

			$visible_count++;
			if ( $visible_count >= $limit ) {
				break;
			}
		}

		return $base_items;
	}

	/**
	 * Note when a REST request is the block editor loading or saving a post.
	 *
	 * WordPress renders the post content into every post response, also for the
	 * editor, which only uses the raw content. Rendering an album there fetches
	 * it from Google Photos or iCloud right after saving cleared its cache, and
	 * that can stall the save (GitHub issue #14). Public reads (GET, view
	 * context) still render albums.
	 *
	 * @param mixed           $response Response so far, returned unchanged.
	 * @param array           $handler  Route handler.
	 * @param WP_REST_Request $request  Request.
	 * @return mixed
	 */
	public function detect_editor_rest_request( $response, $handler, $request ) {
		$controller = isset( $handler['callback'] ) && is_array( $handler['callback'] ) ? $handler['callback'][0] : null;
		$is_post_route = $controller instanceof WP_REST_Posts_Controller || $controller instanceof WP_REST_Revisions_Controller;

		if ( $is_post_route && ( 'GET' !== $request->get_method() || 'edit' === $request->get_param( 'context' ) ) ) {
			$this->is_editor_rest_request = true;
		}

		return $response;
	}

	/**
	 * Clear all cached galleries for a post
	 * Also clears global album caches for albums used in this post
	 *
	 * @param int $post_id Post ID
	 */
	public function clear_cache( $post_id ) {
		// Get post content to find album URLs
		$post = get_post( $post_id );
		if ( ! $post ) {
			return;
		}

		// Revisions and autosaves are saved as posts of their own, right after the
		// post itself or while editing. The post's own save clears its albums.
		if ( isset( $post->post_type ) && 'revision' === $post->post_type ) {
			return;
		}

		$album_urls = array();

		// Find all jzsa-album shortcodes in post content
		if ( preg_match_all( '/\[jzsa-album[^\]]*link=["\']([^"\']+)["\'][^\]]*\]/i', $post->post_content, $matches ) ) {
			$album_urls = $matches[1];
		}

		// Album links kept in custom fields (for example an ACF field that a
		// theme template turns into the shortcode) are not in the content.
		$album_urls = array_merge( $album_urls, $this->find_album_urls_in_post_meta( $post_id ) );

		foreach ( array_unique( $album_urls ) as $url ) {
			$this->clear_album_related_caches( $url );
		}
	}

	/**
	 * Find Google Photos and iCloud album links in a post's custom fields.
	 *
	 * @param int $post_id Post ID.
	 * @return string[] Album URLs, as stored and with HTML entities decoded.
	 */
	private function find_album_urls_in_post_meta( $post_id ) {
		$meta = get_post_meta( $post_id );
		if ( ! is_array( $meta ) ) {
			return array();
		}

		$pattern = '#https?://(?:photos\.google\.com/share/[^\s"\'<>\]\[]+|photos\.app\.goo\.gl/[A-Za-z0-9_-]+|(?:www\.|photos\.)?icloud\.com/(?:sharedalbum|shared/album)/[^\s"\'<>\]\[]+)#i';
		$urls    = array();

		foreach ( $meta as $values ) {
			foreach ( (array) $values as $value ) {
				if ( ! is_string( $value ) || false === stripos( $value, 'http' ) ) {
					continue;
				}
				// JSON (page builders) escapes slashes.
				$value = str_replace( '\\/', '/', $value );
				if ( preg_match_all( $pattern, $value, $matches ) ) {
					foreach ( $matches[0] as $url ) {
						$urls[] = $url;
						$urls[] = html_entity_decode( $url, ENT_QUOTES );
					}
				}
			}
		}

		return array_values( array_unique( $urls ) );
	}

/**
	 * Handle AJAX shortcode preview for the admin Shortcode Playground.
	 *
	 * This is intentionally simple: it only renders the shortcode and returns
	 * the HTML. The JavaScript side is responsible for deciding whether to
	 * initialize Swiper on the result or keep it as a static preview.
	 */
	public function handle_shortcode_preview() {
		// Only allow users with access to the plugin admin UI.
		if ( ! current_user_can( jzsa_get_admin_capability() ) ) {
			wp_send_json_error( __( 'Insufficient permissions', 'janzeman-shared-albums-for-google-photos' ) );
		}

		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		if ( empty( $nonce ) || ! wp_verify_nonce( $nonce, 'jzsa_shortcode_preview' ) ) {
			wp_send_json_error( __( 'Invalid nonce', 'janzeman-shared-albums-for-google-photos' ) );
		}

		$shortcode = isset( $_POST['shortcode'] ) ? sanitize_textarea_field( wp_unslash( $_POST['shortcode'] ) ) : '';

		if ( empty( $shortcode ) ) {
			wp_send_json_error( __( 'Empty shortcode', 'janzeman-shared-albums-for-google-photos' ) );
		}

		$parsed = JZSA_Shortcode_Tools::parse( $shortcode );
		if ( ! empty( $parsed['errors'] ) ) {
			wp_send_json_error( $parsed['errors'][0]['message'] );
		}
		$semantic_issues = JZSA_Shortcode_Tools::validate_semantics( $parsed['attributes'], 'playground' );
		foreach ( $semantic_issues as $issue ) {
			if ( 'error' === $issue['severity'] ) {
				wp_send_json_error( $issue['message'] );
			}
		}

		// Playground previews (often the Guide's sample albums) never store thumbnail files.
		$this->rendering_admin_preview = true;
		$html                          = do_shortcode( $shortcode );
		$this->rendering_admin_preview = false;

		if ( '' === $html ) {
			wp_send_json_error( __( 'Shortcode did not produce any output.', 'janzeman-shared-albums-for-google-photos' ) );
		}

		wp_send_json_success(
			array(
				'html' => $html,
			)
		);
	}

	/**
	 * Handle AJAX request to clear all plugin-managed cache data.
	 *
	 * Deletes all album caches, per-photo metadata caches, and stored album
	 * expiry options so the next page load fetches fresh data from Google Photos.
	 */
	public function handle_clear_cache() {
		if ( ! current_user_can( jzsa_get_admin_capability() ) ) {
			wp_send_json_error( __( 'Insufficient permissions', 'janzeman-shared-albums-for-google-photos' ) );
		}

		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		if ( empty( $nonce ) || ! wp_verify_nonce( $nonce, 'jzsa_clear_cache' ) ) {
			wp_send_json_error( __( 'Invalid nonce', 'janzeman-shared-albums-for-google-photos' ) );
		}

		$scope = isset( $_POST['scope'] ) ? sanitize_key( wp_unslash( $_POST['scope'] ) ) : 'all';
		if ( 'photo_meta' === $scope ) {
			// Older admin pages had a separate metadata button; it is part of the album data now.
			$scope = 'album';
		}
		if ( ! in_array( $scope, array( 'all', 'album', 'thumbnails' ), true ) ) {
			$scope = 'all';
		}

		$album_count = 0;
		$photo_count = 0;
		$files       = array(
			'files' => 0,
			'bytes' => 0,
		);
		if ( 'thumbnails' !== $scope ) {
			$result      = jzsa_clear_album_data();
			$album_count = (int) floor( max( 0, (int) $result['album_transient_rows'] ) / 2 );
			$photo_count = (int) floor( max( 0, (int) $result['photo_meta_transient_rows'] ) / 2 );
		}
		if ( 'album' !== $scope ) {
			$files = JZSA_Thumbnail_Files::clear_all();
		}

		$parts = array();
		if ( 'thumbnails' !== $scope ) {
			$parts[] = ( $album_count > 0 || $photo_count > 0 )
				? sprintf(
					/* translators: 1: number of albums, 2: number of photo details entries */
					__( 'Cleared album data of %1$d albums and %2$d photo details.', 'janzeman-shared-albums-for-google-photos' ),
					$album_count,
					$photo_count
				)
				: __( 'Album data was already empty.', 'janzeman-shared-albums-for-google-photos' );
		}
		if ( 'album' !== $scope ) {
			$parts[] = $files['files'] > 0
				? sprintf(
					/* translators: 1: number of files, 2: size such as "5 MB" */
					_n( 'Deleted %1$d thumbnail file (%2$s).', 'Deleted %1$d thumbnail files (%2$s).', $files['files'], 'janzeman-shared-albums-for-google-photos' ),
					$files['files'],
					size_format( $files['bytes'], 1 )
				)
				: __( 'There were no thumbnail files.', 'janzeman-shared-albums-for-google-photos' );
		}
		$message = implode( ' ', $parts );

		wp_send_json_success(
			array(
				'message'   => $message,
				'usageHtml' => class_exists( 'JZSA_Admin_Pages' ) ? JZSA_Admin_Pages::get_cache_usage_html() : '',
			)
		);
	}

	/**
	 * Handle AJAX request to fetch per-photo metadata for an individual photo.
	 *
	 * Wave 2: JS calls this endpoint in the background for each photo that
	 * needs EXIF and/or filename data. The PHP side fetches the individual
	 * photo page from Google Photos (bypassing CORS), extracts camera/EXIF
	 * fields, and resolves the original filename from media response headers.
	 */
	public function handle_fetch_photo_meta() {
		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		if ( empty( $nonce ) || ! wp_verify_nonce( $nonce, 'jzsa_photo_meta' ) ) {
			wp_send_json_error( 'Invalid nonce' );
			return;
		}

		$photo_url = isset( $_POST['photo_url'] ) ? esc_url_raw( wp_unslash( $_POST['photo_url'] ) ) : '';
		$media_url = isset( $_POST['media_url'] ) ? esc_url_raw( wp_unslash( $_POST['media_url'] ) ) : '';
		$media_type = isset( $_POST['media_type'] ) ? sanitize_key( wp_unslash( $_POST['media_type'] ) ) : 'photo';
		$need_exif = isset( $_POST['need_exif'] ) ? filter_var( wp_unslash( $_POST['need_exif'] ), FILTER_VALIDATE_BOOLEAN ) : true;
		$need_description = isset( $_POST['need_description'] ) ? filter_var( wp_unslash( $_POST['need_description'] ), FILTER_VALIDATE_BOOLEAN ) : false;
		$need_filename = isset( $_POST['need_filename'] ) ? filter_var( wp_unslash( $_POST['need_filename'] ), FILTER_VALIDATE_BOOLEAN ) : true;
		if ( empty( $photo_url ) ) {
			wp_send_json_error( 'Missing photo URL' );
			return;
		}

		// Only Google Photos share pages may be fetched (this endpoint is public).
		if ( ! $this->is_google_photo_page_url( $photo_url ) ) {
			wp_send_json_error( 'Invalid photo URL' );
			return;
		}

		$cache_key   = $this->get_photo_meta_cache_key( $photo_url );
		$cached_meta = get_transient( $cache_key );
		if ( ! is_array( $cached_meta ) ) {
			$cached_meta = array();
		}

		$has_cached_exif_state = array_key_exists( '_fetched_exif', $cached_meta );
		$has_cached_description_state = array_key_exists( '_fetched_description', $cached_meta );
		$has_cached_filename_state = array_key_exists( '_fetched_filename', $cached_meta );
		$need_exif_fetch = $need_exif && ! $has_cached_exif_state;
		$need_description_fetch = $need_description && ! $has_cached_description_state;
		$need_filename_fetch = $need_filename && ! $has_cached_filename_state;

		// Backward compatibility with older cache entries that stored fields but no state flags.
		if ( $need_exif && ! $need_exif_fetch && empty( $cached_meta['_fetched_exif'] ) ) {
			$need_exif_fetch = false;
		} elseif (
			$need_exif &&
			$has_cached_exif_state &&
			! empty( $cached_meta['camera'] ) &&
			! array_key_exists( 'camera_make', $cached_meta ) &&
			! array_key_exists( 'camera_model', $cached_meta )
		) {
			// Compatibility: older EXIF cache entries stored only the combined
			// camera string, so refetch once to populate raw make/model fields.
			$need_exif_fetch = true;
		} elseif (
			$need_exif &&
			$has_cached_exif_state &&
			(
				(
					( ! empty( $cached_meta['camera_make'] ) || ! empty( $cached_meta['camera_model'] ) ) &&
					(
						! array_key_exists( 'aperture', $cached_meta ) ||
						! array_key_exists( 'shutter', $cached_meta ) ||
						! array_key_exists( 'focal', $cached_meta ) ||
						! array_key_exists( 'iso', $cached_meta )
					)
				) ||
				(
					! empty( $cached_meta['camera'] ) &&
					(
						! array_key_exists( 'aperture', $cached_meta ) ||
						! array_key_exists( 'shutter', $cached_meta ) ||
						! array_key_exists( 'focal', $cached_meta ) ||
						! array_key_exists( 'iso', $cached_meta )
					)
				)
			)
		) {
			// Compatibility: refetch partial EXIF cache entries so the full
			// EXIF bundle (camera/aperture/shutter/focal/iso) is restored.
			$need_exif_fetch = true;
		} elseif ( $need_exif && ! $has_cached_exif_state && (
			! empty( $cached_meta['description'] ) ||
			! empty( $cached_meta['camera'] ) ||
			! empty( $cached_meta['camera_make'] ) ||
			! empty( $cached_meta['camera_model'] ) ||
			! empty( $cached_meta['aperture'] ) ||
			! empty( $cached_meta['shutter'] ) ||
			! empty( $cached_meta['focal'] ) ||
			! empty( $cached_meta['iso'] )
		) ) {
			$need_exif_fetch = false;
		}
		if ( $need_description && ! $has_cached_description_state && ! empty( $cached_meta['description'] ) ) {
			$need_description_fetch = false;
		}
		if ( $need_filename && ! $has_cached_filename_state && ! empty( $cached_meta['filename'] ) ) {
			$need_filename_fetch = false;
		}

		if ( ! $need_exif_fetch && ! $need_description_fetch && ! $need_filename_fetch ) {
			wp_send_json_success( $this->filter_public_photo_meta( $cached_meta ) );
			return;
		}

		$meta = $cached_meta;
		$html = '';

		if ( $need_exif_fetch || $need_description_fetch || ( $need_filename_fetch && ( 'video' === $media_type || empty( $media_url ) ) ) ) {
			// wp_safe_remote_get() also refuses redirects to local or private addresses.
			$response = wp_safe_remote_get(
				$photo_url,
				array(
					'timeout'    => 15,
					'user-agent' => 'WordPress/' . get_bloginfo( 'version' ) . '; ' . get_bloginfo( 'url' ),
				)
			);

			if ( is_wp_error( $response ) ) {
				wp_send_json_error( 'Fetch failed' );
				return;
			}

			$html = wp_remote_retrieve_body( $response );
			if ( empty( $html ) ) {
				wp_send_json_error( 'Empty response' );
				return;
			}
		}

		if ( $need_exif_fetch || $need_description_fetch ) {
			$meta['_fetched_exif'] = true;
			$meta['_fetched_description'] = true;
			$exif_meta = ! empty( $html ) ? $this->provider->extract_individual_photo_meta( $html ) : array();
			if ( ! empty( $exif_meta ) ) {
				$meta = array_merge( $meta, $exif_meta );
			}
		}

		if ( $need_filename_fetch ) {
			$meta['_fetched_filename'] = true;
			$filename_source_url = $media_url;
			if ( ! empty( $html ) ) {
				$media_urls = $this->provider->extract_individual_photo_media_urls( $html );
				if ( 'video' === $media_type && ! empty( $media_urls['video'] ) ) {
					$filename_source_url = $media_urls['video'];
				} elseif ( empty( $filename_source_url ) && ! empty( $media_urls['image'] ) ) {
					$filename_source_url = $media_urls['image'];
				}
			}

			$filename = $this->fetch_remote_filename( $filename_source_url, $media_type );
			if ( '' !== $filename ) {
				$meta['filename'] = $filename;
			}
		}

		set_transient( $cache_key, $meta, self::PHOTO_META_CACHE_TTL );

		wp_send_json_success( $this->filter_public_photo_meta( $meta ) );
	}

	/**
	 * Handle AJAX request to fetch one visible chunk of a large slider album.
	 *
	 * Uses cached album data whenever possible so large pages can load a small
	 * initial window and append more photos later without embedding all photos
	 * into the page HTML.
	 */
	public function handle_fetch_album_chunk() {
		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		$nonce_valid = ! empty( $nonce ) && wp_verify_nonce( $nonce, 'jzsa_album_chunk' );

		$album_url = isset( $_POST['album_url'] ) ? esc_url_raw( wp_unslash( $_POST['album_url'] ) ) : '';
		if ( empty( $album_url ) ) {
			wp_send_json_error( 'Missing album URL' );
			return;
		}

		$access_token        = isset( $_POST['album_access_token'] ) ? sanitize_text_field( wp_unslash( $_POST['album_access_token'] ) ) : '';
		$has_access_token    = $this->has_valid_album_access_token( $album_url, $access_token );
		if ( ! $nonce_valid && ! $has_access_token ) {
			wp_send_json_error( 'Invalid nonce' );
			return;
		}

		$offset                     = isset( $_POST['offset'] ) ? intval( wp_unslash( $_POST['offset'] ) ) : 0;
		$count                      = isset( $_POST['count'] ) ? intval( wp_unslash( $_POST['count'] ) ) : self::PROGRESSIVE_SLIDER_CHUNK_SIZE;
		$limit                      = isset( $_POST['limit'] ) ? intval( wp_unslash( $_POST['limit'] ) ) : self::DEFAULT_MAX_PHOTOS_PER_ALBUM;
		$show_videos                = isset( $_POST['show_videos'] ) ? filter_var( wp_unslash( $_POST['show_videos'] ), FILTER_VALIDATE_BOOLEAN ) : true;
		$preview_width              = isset( $_POST['source_width'] ) ? intval( wp_unslash( $_POST['source_width'] ) ) : self::DEFAULT_SOURCE_WIDTH;
		$preview_height             = isset( $_POST['source_height'] ) ? intval( wp_unslash( $_POST['source_height'] ) ) : self::DEFAULT_SOURCE_HEIGHT;
		$fullscreen_width           = isset( $_POST['fullscreen_source_width'] ) ? intval( wp_unslash( $_POST['fullscreen_source_width'] ) ) : self::DEFAULT_FULLSCREEN_SOURCE_WIDTH;
		$fullscreen_height          = isset( $_POST['fullscreen_source_height'] ) ? intval( wp_unslash( $_POST['fullscreen_source_height'] ) ) : self::DEFAULT_FULLSCREEN_SOURCE_HEIGHT;
		$shuffle_seed               = isset( $_POST['shuffle_seed'] ) ? intval( wp_unslash( $_POST['shuffle_seed'] ) ) : 0;
		$order                      = isset( $_POST['order'] ) ? sanitize_key( wp_unslash( $_POST['order'] ) ) : '';

		$album_result = $this->get_cached_or_fresh_album_data( $album_url );
		if ( ! $album_result['success'] || empty( $album_result['data']['photos'] ) ) {
			wp_send_json_error( $album_result['error'] ?? 'Unable to load album' );
			return;
		}

		$base_items = $album_result['data']['photos'];
		if ( in_array( $order, array( 'oldest', 'newest' ), true ) ) {
			// Chunks continue the date order the first render used.
			$base_items = self::sort_by_date( $base_items, $order );
		} elseif ( $shuffle_seed > 0 ) {
			// Same seed for every chunk of one visit, so chunks continue one shuffled order.
			$base_items = self::seeded_shuffle( $base_items, $shuffle_seed );
		}

		$chunk = $this->prepare_photo_chunk(
			$base_items,
			$album_url,
			$offset,
			$count,
			$fullscreen_width,
			$fullscreen_height,
			$preview_width,
			$preview_height,
			$limit,
			$show_videos
		);

		wp_send_json_success(
			array(
				'photos'      => $chunk['photos'],
				'offset'      => max( 0, $offset ),
				'total_count' => $chunk['total_count'],
			)
		);
	}

	/**
	 * Option lock shared by PHP requests refreshing the same album.
	 *
	 * @param string $album_url Album URL.
	 * @return string
	 */
	private function get_album_refresh_lock_key( $album_url ) {
		return 'jzsa_album_refresh_lock_' . md5( $album_url );
	}

	/**
	 * Short-lived result shared with requests that overlapped one album refresh.
	 *
	 * @param string $album_url Album URL.
	 * @return string
	 */
	private function get_album_refresh_result_key( $album_url ) {
		return 'jzsa_album_refresh_result_' . md5( $album_url );
	}

	/**
	 * Read a recently refreshed album while its refresh cooldown is active.
	 *
	 * The cooldown never delays a visitor: a cached success is returned directly.
	 * If the data has been evicted, the caller is free to fetch it again.
	 *
	 * @param string $album_url Album URL.
	 * @return array|false
	 */
	private function get_recently_refreshed_album( $album_url ) {
		$outcome = get_transient( $this->get_album_refresh_result_key( $album_url ) );
		if ( ! is_array( $outcome ) || empty( $outcome['success'] ) || empty( $outcome['completed_at'] ) ) {
			return false;
		}

		$age = microtime( true ) - (float) $outcome['completed_at'];
		if ( $age < 0 || $age >= self::ALBUM_REFRESH_COOLDOWN ) {
			return false;
		}

		return $this->get_cached_album_for_refresh( $album_url );
	}

	/**
	 * Read the data written by a successful refresh, without starting another fetch.
	 *
	 * @param string $album_url Album URL.
	 * @return array|false
	 */
	private function get_cached_album_for_refresh( $album_url ) {
		$keys = array(
			$this->get_cache_key( $album_url ),
			$this->get_backup_cache_key( $album_url ),
		);

		foreach ( $keys as $key ) {
			$this->forget_cached_option( '_transient_' . $key );
			$data = get_transient( $key );
			if ( is_array( $data ) && isset( $data['photos'] ) && is_array( $data['photos'] ) ) {
				return $data;
			}
		}

		return false;
	}

	/**
	 * Acquire an atomic per-album lock, clearing only locks older than a full fetch window.
	 *
	 * @param string $album_url        Album URL.
	 * @param float  $request_started_at Request start time.
	 * @return bool
	 */
	private function acquire_album_refresh_lock( $album_url, $request_started_at ) {
		$lock_key = $this->get_album_refresh_lock_key( $album_url );
		if ( add_option( $lock_key, $request_started_at, '', false ) ) {
			return true;
		}

		$this->forget_cached_option( $lock_key );
		$lock_started_at = (float) get_option( $lock_key, 0 );
		if ( $lock_started_at > 0 && $lock_started_at < microtime( true ) - self::MEDIA_FETCH_WAIT - 5 ) {
			delete_option( $lock_key );
			$this->forget_cached_option( $lock_key );
			return add_option( $lock_key, $request_started_at, '', false );
		}

		return false;
	}

	/**
	 * Return the completion of a refresh that started after this request began.
	 *
	 * @param string $album_url         Album URL.
	 * @param float  $request_started_at Request start time.
	 * @return array|null
	 */
	private function wait_for_album_refresh_result( $album_url, $request_started_at ) {
		$deadline = microtime( true ) + self::MEDIA_FETCH_WAIT;
		$result_key = $this->get_album_refresh_result_key( $album_url );
		$lock_key   = $this->get_album_refresh_lock_key( $album_url );

		while ( microtime( true ) < $deadline ) {
			$this->forget_cached_option( '_transient_' . $result_key );
			$outcome = get_transient( $result_key );
			if ( is_array( $outcome ) && isset( $outcome['completed_at'] ) && (float) $outcome['completed_at'] >= $request_started_at ) {
				if ( empty( $outcome['success'] ) ) {
					return array(
						'success' => false,
						'error'   => isset( $outcome['error'] ) ? $outcome['error'] : 'Unable to refresh album',
					);
				}

				$data = $this->get_cached_album_for_refresh( $album_url );
				if ( is_array( $data ) ) {
					return array(
						'success' => true,
						'data'    => $data,
					);
				}
			}

			$this->forget_cached_option( $lock_key );
			if ( false === get_option( $lock_key, false ) ) {
				return null;
			}

			$this->pause_for_album_refresh_wait();
		}

		return null;
	}

	/**
	 * Pause briefly while another request completes the same album refresh.
	 *
	 * @return void
	 */
	protected function pause_for_album_refresh_wait() {
		usleep( 250000 );
	}

	/**
	 * Build the standard AJAX photo payload from refreshed album data.
	 *
	 * @param string $album_url Album URL.
	 * @param array  $album_data Cached or freshly fetched album data.
	 * @return array
	 */
	private function prepare_album_refresh_photos( $album_url, $album_data ) {
		$hydrated_items = $this->hydrate_cached_photo_meta(
			$album_data['photos'],
			$album_url,
			self::DEFAULT_MAX_PHOTOS_PER_ALBUM,
			true
		);

		return $this->prepare_photo_urls(
			$hydrated_items,
			self::DEFAULT_FULLSCREEN_SOURCE_WIDTH,
			self::DEFAULT_FULLSCREEN_SOURCE_HEIGHT,
			self::DEFAULT_SOURCE_WIDTH,
			self::DEFAULT_SOURCE_HEIGHT
		);
	}

	/**
	 * Handle AJAX request to refresh expired media URLs.
	 *
	 * Re-fetches the album page from Google Photos and returns fresh URLs
	 * so the frontend can update stale video/image sources.
	 */
	public function handle_refresh_urls() {
		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		$nonce_valid = ! empty( $nonce ) && wp_verify_nonce( $nonce, 'jzsa_refresh_urls' );

		$album_url = isset( $_POST['album_url'] ) ? esc_url_raw( wp_unslash( $_POST['album_url'] ) ) : '';
		if ( empty( $album_url ) ) {
			wp_send_json_error( 'Missing album URL' );
			return;
		}

		$access_token     = isset( $_POST['album_access_token'] ) ? sanitize_text_field( wp_unslash( $_POST['album_access_token'] ) ) : '';
		$has_access_token = $this->has_valid_album_access_token( $album_url, $access_token );
		if ( ! $nonce_valid && ! $has_access_token ) {
			wp_send_json_error( 'Invalid nonce' );
			return;
		}

		$request_started_at = microtime( true );
		$recent_album       = $this->get_recently_refreshed_album( $album_url );
		if ( is_array( $recent_album ) ) {
			wp_send_json_success( array( 'photos' => $this->prepare_album_refresh_photos( $album_url, $recent_album ) ) );
			return;
		}

		if ( ! $this->acquire_album_refresh_lock( $album_url, $request_started_at ) ) {
			$shared_result = $this->wait_for_album_refresh_result( $album_url, $request_started_at );
			if ( is_array( $shared_result ) ) {
				if ( empty( $shared_result['success'] ) ) {
					wp_send_json_error( $shared_result['error'] );
					return;
				}

				wp_send_json_success( array( 'photos' => $this->prepare_album_refresh_photos( $album_url, $shared_result['data'] ) ) );
				return;
			}

			$recent_album = $this->get_recently_refreshed_album( $album_url );
			if ( is_array( $recent_album ) ) {
				wp_send_json_success( array( 'photos' => $this->prepare_album_refresh_photos( $album_url, $recent_album ) ) );
				return;
			}

			if ( ! $this->acquire_album_refresh_lock( $album_url, microtime( true ) ) ) {
				wp_send_json_error( 'Album refresh is already in progress' );
				return;
			}
		}

		$lock_key = $this->get_album_refresh_lock_key( $album_url );
		try {
			$result = $this->get_provider_for_url( $album_url )->fetch_album( $album_url );
			if ( empty( $result['success'] ) ) {
				$error = isset( $result['error'] ) ? $result['error'] : 'Unable to refresh album';
				set_transient(
					$this->get_album_refresh_result_key( $album_url ),
					array(
						'success'      => false,
						'error'        => $error,
						'completed_at' => microtime( true ),
					),
					self::ALBUM_REFRESH_RESULT_TTL
				);
			} else {
				// Use the stored expiration duration so the existing album cache policy stays intact.
				$cache_key      = $this->get_cache_key( $album_url );
				$expiry_key     = $this->get_expiration_key( $album_url );
				$cache_duration = (int) get_option( $expiry_key, self::DEFAULT_CACHE_REFRESH * 3600 );
				list( $refreshed_data, $refreshed_ttl ) = $this->album_cache_entry(
					$album_url,
					array(
						'title'         => $result['data']['title'] ?? null,
						'photos'        => $result['data']['photos'],
						'is_deprecated' => $result['is_deprecated'],
						'total_count'   => $result['data']['total_count'] ?? null,
					),
					$cache_duration
				);
				set_transient( $cache_key, $refreshed_data, $refreshed_ttl );
				$this->forget_photo_meta( $album_url, $refreshed_data['photos'] );
				set_transient( $this->get_backup_cache_key( $album_url ), $refreshed_data, self::BACKUP_CACHE_TTL );
				$this->remember_media_map( $album_url, $result['data']['photos'] );

				$photos = $this->prepare_album_refresh_photos( $album_url, $refreshed_data );
				set_transient(
					$this->get_album_refresh_result_key( $album_url ),
					array(
						'success'      => true,
						'completed_at' => microtime( true ),
					),
					self::ALBUM_REFRESH_RESULT_TTL
				);
			}
		} finally {
			delete_option( $lock_key );
			$this->forget_cached_option( $lock_key );
		}

		if ( empty( $result['success'] ) ) {
			wp_send_json_error( $error );
			return;
		}

		wp_send_json_success( array( 'photos' => $photos ) );
	}

	/**
	 * Handle AJAX request to download media.
	 *
	 * Proxies the media download to bypass CORS restrictions.
	 * Backward compatibility: still accepts `image_url`.
	 */
	public function handle_download_image() {
		// Verify nonce.
		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		if ( empty( $nonce ) || ! wp_verify_nonce( $nonce, 'jzsa_download_nonce' ) ) {
			wp_send_json_error(
				array(
					'message' => __( 'Invalid nonce', 'janzeman-shared-albums-for-google-photos' ),
				),
				403
			);
			return;
		}

		// Get media URL (new param) with image_url fallback for backward compatibility.
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Sanitized after fallback selection, then restricted to an approved HTTPS host.
		$posted_media_url = isset( $_POST['media_url'] ) ? wp_unslash( $_POST['media_url'] ) : '';
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Sanitized after fallback selection, then restricted to an approved HTTPS host.
		$posted_image_url = isset( $_POST['image_url'] ) ? wp_unslash( $_POST['image_url'] ) : '';
		$raw_media_url    = ! empty( $posted_media_url ) ? $posted_media_url : $posted_image_url;
		if ( empty( $raw_media_url ) ) {
			wp_send_json_error(
				array(
					'message' => __( 'Missing media URL', 'janzeman-shared-albums-for-google-photos' ),
				),
				400
			);
			return;
		}

		$media_url = $this->resolve_stable_media_url( esc_url_raw( $raw_media_url ) );
		$filename  = isset( $_POST['filename'] ) ? sanitize_file_name( wp_unslash( $_POST['filename'] ) ) : 'media.bin';

		// Verify it's a Google Photos or iCloud media URL.
		$parsed_url = wp_parse_url( $media_url );
		if ( empty( $parsed_url['scheme'] ) || 'https' !== $parsed_url['scheme'] || empty( $parsed_url['host'] ) ) {
			wp_send_json_error(
				array(
					'message' => __( 'Invalid media URL', 'janzeman-shared-albums-for-google-photos' ),
				),
				400
			);
			return;
		}

		$host = strtolower( $parsed_url['host'] );
		if ( ! $this->is_downloadable_media_host( $host ) ) {
			wp_send_json_error(
				array(
					'message' => __( 'Invalid media URL', 'janzeman-shared-albums-for-google-photos' ),
				),
				400
			);
			return;
		}

		// Fetch the media file. wp_safe_remote_get() also refuses redirects to local or private addresses.
		$response = wp_safe_remote_get(
			$media_url,
			array(
				'timeout' => 30,
				'headers' => array(
					'User-Agent' => 'WordPress/' . get_bloginfo( 'version' ) . '; ' . get_bloginfo( 'url' ),
				),
			)
		);

		if ( is_wp_error( $response ) ) {
			wp_send_json_error(
				array(
					'message' => sprintf(
						/* translators: %s: error message returned from WordPress HTTP API. */
						__( 'Failed to fetch media: %s', 'janzeman-shared-albums-for-google-photos' ),
						$response->get_error_message()
					),
				),
				502
			);
			return;
		}

		// Hard maximum size guard (server-side).
		// Keeps backward compatibility with the existing filter name and adds a dedicated hard-limit filter.
		$hard_max_size_bytes = (int) apply_filters(
			'jzsa_max_download_hard_limit',
			(int) apply_filters(
				'jzsa_max_download_size',
				self::MAX_DOWNLOAD_SIZE_MB * 1024 * 1024
			)
		);

		// Per-gallery warning threshold (frontend confirmation), 0 = disabled.
		$warning_size_bytes = self::DEFAULT_DOWNLOAD_WARNING_SIZE_MB * 1024 * 1024;
		if ( isset( $_POST['warning_size_bytes'] ) ) {
			$requested_warning_size = intval( wp_unslash( $_POST['warning_size_bytes'] ) );
			if ( $requested_warning_size >= 0 ) {
				$warning_size_bytes = $requested_warning_size;
			}
		}

		// Warning threshold cannot exceed hard maximum when hard maximum is enabled.
		if ( $hard_max_size_bytes > 0 && $warning_size_bytes > $hard_max_size_bytes ) {
			$warning_size_bytes = $hard_max_size_bytes;
		}

		$allow_large_download = false;
		if ( isset( $_POST['allow_large_download'] ) ) {
			$allow_raw            = strtolower( sanitize_text_field( wp_unslash( $_POST['allow_large_download'] ) ) );
			$allow_large_download = in_array( $allow_raw, array( '1', 'true', 'yes' ), true );
		}

		$content_length = wp_remote_retrieve_header( $response, 'content-length' );
		$content_length = $content_length ? intval( $content_length ) : 0;
		$i18n           = jzsa_get_frontend_i18n_strings();

		if ( $hard_max_size_bytes > 0 && $content_length > $hard_max_size_bytes ) {
			wp_send_json_error(
				array(
					'message' => __( 'This file exceeds the maximum allowed download size.', 'janzeman-shared-albums-for-google-photos' ),
					'actual_size_bytes' => $content_length,
					'hard_limit_bytes'  => $hard_max_size_bytes,
					'exceeds_hard_download_limit' => true,
				),
				413
			);
			return;
		}

		if ( $warning_size_bytes > 0 && $content_length > $warning_size_bytes && ! $allow_large_download ) {
			wp_send_json_error(
				array(
					'message' => $i18n['largeDownloadWarning'],
					'requires_large_download_confirmation' => true,
					'actual_size_bytes' => $content_length,
					'warning_size_bytes' => $warning_size_bytes,
				),
				413
			);
			return;
		}

		// Get media data.
		$media_data   = wp_remote_retrieve_body( $response );
		$content_type = wp_remote_retrieve_header( $response, 'content-type' );

		$actual_size_bytes = strlen( $media_data );
		if ( $hard_max_size_bytes > 0 && $actual_size_bytes > $hard_max_size_bytes ) {
			wp_send_json_error(
				array(
					'message' => __( 'This file exceeds the maximum allowed download size.', 'janzeman-shared-albums-for-google-photos' ),
					'actual_size_bytes' => $actual_size_bytes,
					'hard_limit_bytes'  => $hard_max_size_bytes,
					'exceeds_hard_download_limit' => true,
				),
				413
			);
			return;
		}

		if ( $warning_size_bytes > 0 && $actual_size_bytes > $warning_size_bytes && ! $allow_large_download ) {
			wp_send_json_error(
				array(
					'message' => $i18n['largeDownloadWarning'],
					'requires_large_download_confirmation' => true,
					'actual_size_bytes' => $actual_size_bytes,
					'warning_size_bytes' => $warning_size_bytes,
				),
				413
			);
			return;
		}

		if ( empty( $media_data ) ) {
			wp_send_json_error(
				array(
					'message' => __( 'Empty media data', 'janzeman-shared-albums-for-google-photos' ),
				),
				502
			);
			return;
		}

		// Send media to browser with download headers.
		header( 'Content-Type: ' . ( $content_type ? $content_type : 'application/octet-stream' ) );
		header( 'Content-Disposition: attachment; filename="' . $filename . '"' );
		header( 'Content-Length: ' . strlen( $media_data ) );
		header( 'Cache-Control: no-cache, must-revalidate' );
		header( 'Pragma: no-cache' );

		// Binary media data must be sent unescaped.
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		echo $media_data;
		exit;
	}
}
