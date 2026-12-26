<?php
/**
 * Admin Pages Class
 *
 * Provides the plugin admin guide and reference pages.
 *
 * @package JZSA_Shared_Albums
 */

// Exit if accessed directly
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Admin Pages Class
 */
class JZSA_Admin_Pages {

	const MENU_SLUG                 = 'janzeman-shared-albums-for-google-photos';
	const TROUBLESHOOTING_SLUG      = 'janzeman-shared-albums-for-google-photos-troubleshooting';
	const SHORTCODE_PARAMETERS_SLUG = 'janzeman-shared-albums-for-google-photos-shortcode-parameters';
	const PLACEHOLDERS_SLUG         = 'janzeman-shared-albums-for-google-photos-placeholders';
	const COMMUNITY_SLUG            = 'janzeman-shared-albums-for-google-photos-community';
	const SETTINGS_SLUG             = 'janzeman-shared-albums-for-google-photos-settings';
	const GOOGLE_SOURCE_SLUG        = 'janzeman-shared-albums-for-google-photos-source-google';
	const ICLOUD_SOURCE_SLUG        = 'janzeman-shared-albums-for-google-photos-source-icloud';
	const ANNOUNCEMENT_VERSION      = 'controls-styles-3-1-0';
	const DASHBOARD_ANNOUNCEMENT_META = 'jzsa_viewer_migration_dashboard_dismissed';

	/**
	 * Whether Guide-page sample shortcodes should emit lazy placeholders instead
	 * of rendering full previews immediately.
	 *
	 * @var bool
	 */
	private $lazy_sample_previews = false;

	/**
	 * Constructor
	 */
	public function __construct() {
		add_action( 'admin_menu', array( $this, 'add_admin_pages' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_menu_icon_style' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_styles' ) );
		add_action( 'admin_init', array( $this, 'redirect_from_settings_alias' ) );
		add_filter( 'pre_do_shortcode_tag', array( $this, 'maybe_render_lazy_sample_placeholder' ), 10, 4 );
		add_action( 'admin_notices', array( $this, 'render_dashboard_announcement' ) );
		add_action( 'wp_ajax_jzsa_dismiss_announcement', array( $this, 'handle_dismiss_announcement' ) );
		add_action( 'wp_ajax_jzsa_validate_shortcode', array( $this, 'handle_validate_shortcode' ) );
		add_action( 'wp_ajax_jzsa_migrate_shortcode', array( $this, 'handle_migrate_shortcode' ) );
		add_action( 'wp_ajax_jzsa_set_default_viewer', array( $this, 'handle_set_default_viewer' ) );
		add_action( 'wp_ajax_jzsa_set_controls_style', array( $this, 'handle_set_controls_style' ) );
		add_action( 'wp_ajax_jzsa_set_primary_source', array( $this, 'handle_set_primary_source' ) );
		add_action( 'wp_ajax_jzsa_set_admin_access', array( $this, 'handle_set_admin_access' ) );
		add_action( 'wp_ajax_jzsa_set_thumbnail_files', array( $this, 'handle_set_thumbnail_files' ) );
		add_action( 'wp_ajax_jzsa_save_sample_links', array( $this, 'handle_save_sample_links' ) );
	}

	/**
	 * Replace Guide-page sample shortcode output with a lightweight placeholder.
	 *
	 * This keeps the Guide markup unchanged while avoiding eager sample renders.
	 *
	 * @param mixed  $return Short-circuit return value.
	 * @param string $tag    Shortcode tag.
	 * @param array  $attr   Parsed shortcode attributes.
	 * @param array  $match  Regex match data from do_shortcode_tag().
	 * @return mixed
	 */
	public function maybe_render_lazy_sample_placeholder( $return, $tag, $attr, $match ) {
		unset( $attr );

		if ( ! $this->lazy_sample_previews || 'jzsa-album' !== $tag ) {
			return $return;
		}

		$shortcode = isset( $match[0] ) ? trim( $match[0] ) : '';
		if ( '' === $shortcode ) {
			return $return;
		}

		return sprintf(
			'<div class="jzsa-lazy-preview" data-initial-shortcode="%1$s" data-lazy-state="pending"><div class="jzsa-loader jzsa-loader-text-visible" role="status" aria-live="polite" aria-atomic="true" aria-label="%2$s"><div class="jzsa-loader-inner"><div class="jzsa-loader-spinner"></div><div class="jzsa-loader-text" aria-hidden="true">%2$s</div></div></div></div>',
			esc_attr( $shortcode ),
			esc_html__( 'Preview loads as you scroll.', 'janzeman-shared-albums-for-google-photos' )
		);
	}

	/**
	 * Default sample albums per source: photos, videos, and photos with captions and EXIF.
	 *
	 * The iCloud albums hold the same photos as the Google ones, so every
	 * sample built on these links works with either source.
	 */
	const SAMPLE_ALBUM_DEFAULTS = array(
		'google' => array(
			'photo' => 'https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R',
			'video' => 'https://photos.google.com/share/AF1QipM-v19vtjd5NEiD6w40U7XqZoqwMUX4FyPr6p9U-9Ixjw2jy7oYFs7m7vgvvpm3PA?key=ZjhXZDNkc1ZrNmFvZ2tIOW16QXlGal94Y2g2cGJB',
			'info'  => 'https://photos.google.com/share/AF1QipP01V2WM2fQU0yULcm5tnV4zi-9XEO2Qg7idoHWvD2_bU8aKnrDignNSucfRaMy_w?key=LUlWRm9YdEhnSEtMUGI2MnFIcDRyVElweTJkS0FR',
		),
		'icloud' => array(
			'photo' => 'https://photos.icloud.com/shared/album/0c63FLTi0WVdod42GljS2Mmgg',
			'video' => 'https://photos.icloud.com/shared/album/0e7wlLKC7IuNKrCWXiTJgCAyQ',
			'info'  => 'https://photos.icloud.com/shared/album/0c7OcXdjceb4X2lbpETJkDVrw',
		),
	);

	/**
	 * Guard the jzsa_admin_capability filter against locking everyone out.
	 *
	 * A filtered capability that no role has and the current user does not
	 * have either (for example a new custom capability that was never granted)
	 * would hide the plugin admin pages from everybody, Administrators too.
	 * In that case Administrators (manage_options) keep access.
	 *
	 * @param mixed  $filtered   Capability returned by the filter.
	 * @param string $default    Capability from the Access setting.
	 * @param array  $roles      Role data as in wp_roles()->roles.
	 * @param bool   $user_has   Whether the current user has $filtered.
	 * @return string
	 */
	public static function resolve_admin_capability( $filtered, $default, $roles, $user_has ) {
		if ( ! is_string( $filtered ) || '' === $filtered ) {
			return $default;
		}
		if ( $filtered === $default || $user_has ) {
			return $filtered;
		}
		foreach ( (array) $roles as $role ) {
			if ( ! empty( $role['capabilities'][ $filtered ] ) ) {
				return $filtered;
			}
		}

		return 'manage_options';
	}

	/**
	 * Sample albums for a source: the admin's own links where set, defaults otherwise.
	 *
	 * @param string $source "google" or "icloud".
	 * @return array{photo:string,video:string,info:string}
	 */
	public static function get_sample_links( $source ) {
		$source   = isset( self::SAMPLE_ALBUM_DEFAULTS[ $source ] ) ? $source : 'google';
		$links    = self::SAMPLE_ALBUM_DEFAULTS[ $source ];
		$custom   = get_option( JZSA_SAMPLE_LINKS_OPTION, array() );
		$custom   = is_array( $custom ) && isset( $custom[ $source ] ) && is_array( $custom[ $source ] ) ? $custom[ $source ] : array();
		foreach ( $links as $kind => $default ) {
			if ( ! empty( $custom[ $kind ] ) && is_string( $custom[ $kind ] ) ) {
				$links[ $kind ] = $custom[ $kind ];
			}
		}

		return $links;
	}

	/**
	 * Whether a link belongs to a source, so a Google field cannot hold an iCloud album.
	 *
	 * @param string $source "google" or "icloud".
	 * @param string $link   Album link.
	 * @return bool
	 */
	private static function is_sample_link_for_source( $source, $link ) {
		if ( 'icloud' === $source ) {
			return JZSA_ICloud_Provider::is_icloud_url( $link );
		}

		return (bool) preg_match( '#^https://(?:photos\.google\.com/share/|photos\.app\.goo\.gl/)#i', $link );
	}

	/**
	 * Point the Guide's sample albums at the primary source's sample albums.
	 *
	 * Samples are written with the default Google links and are swapped for the
	 * configured albums. Samples that exist only for Google (short
	 * links, the error sample) use other links and stay.
	 *
	 * @param string $html Rendered Guide markup.
	 * @return string
	 */
	public static function use_primary_source_samples( $html ) {
		$map    = array();
		$target = self::get_sample_links( jzsa_get_primary_source() );
		foreach ( self::SAMPLE_ALBUM_DEFAULTS['google'] as $kind => $default ) {
			if ( $default !== $target[ $kind ] ) {
				$map[ $default ] = $target[ $kind ];
			}
		}
		if ( empty( $map ) ) {
			return $html;
		}

		// The source comparison and the per-source activity samples show both sources on purpose, so they are left as written.
		$parts = preg_split( '/(<!-- jzsa-source-compare -->.*?<!-- \/jzsa-source-compare -->)/s', $html, -1, PREG_SPLIT_DELIM_CAPTURE );
		foreach ( $parts as $index => $part ) {
			if ( 0 !== strpos( $part, '<!-- jzsa-source-compare -->' ) ) {
				$parts[ $index ] = strtr( $part, $map );
			}
		}

		return implode( '', $parts );
	}

	private function render_primary_source_setting_section() {
		$primary_source = jzsa_get_primary_source();
		$sources        = array(
			'google' => __( 'Google Photos', 'janzeman-shared-albums-for-google-photos' ),
			'icloud' => __( 'Apple iCloud', 'janzeman-shared-albums-for-google-photos' ),
		);
		$kinds          = array(
			'photo' => __( 'Photo album', 'janzeman-shared-albums-for-google-photos' ),
			'video' => __( 'Video album', 'janzeman-shared-albums-for-google-photos' ),
			'info'  => __( 'EXIF album (photos with descriptions and camera info)', 'janzeman-shared-albums-for-google-photos' ),
		);
		?>
		<div class="jzsa-section">
			<h2><?php esc_html_e( 'Primary Source for Samples', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<div class="jzsa-primary-source-setting">
				<h3><?php esc_html_e( 'Albums Used by the Samples on the Guide Page', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
				<p><strong><?php esc_html_e( 'This setting only changes how the samples in these admin pages are shown. It does not change your website, your shortcodes, or your photos in Google Photos or iCloud.', 'janzeman-shared-albums-for-google-photos' ); ?></strong></p>
				<?php foreach ( $sources as $source => $label ) : ?>
					<label><input type="radio" name="jzsa-primary-source" value="<?php echo esc_attr( $source ); ?>" <?php checked( $source, $primary_source ); ?>> <?php echo esc_html( $label ); ?></label>
				<?php endforeach; ?>
				<p><span id="jzsa-primary-source-status" aria-live="polite"></span></p>
				<p><?php esc_html_e( 'Choose the source you use, and the Guide samples show albums from it. Your own shortcodes are not affected: each one always shows the album its link points to, from Google Photos or iCloud.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
				<p><?php echo wp_kses_post( __( 'By default, the samples use albums made especially for this plugin. <strong>You can replace them with your own albums below and see every Guide sample with your own photos.</strong> Restore default albums brings the original sample albums back at any time.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
				<?php foreach ( $sources as $source => $label ) : ?>
					<?php $links = self::get_sample_links( $source ); ?>
					<fieldset class="jzsa-sample-links" data-source="<?php echo esc_attr( $source ); ?>"<?php echo $source === $primary_source ? '' : ' hidden'; ?>>
						<legend>
							<?php
							/* translators: %s: photo source name. */
							echo esc_html( sprintf( __( 'Sample albums from %s', 'janzeman-shared-albums-for-google-photos' ), $label ) );
							?>
						</legend>
						<?php foreach ( $kinds as $kind => $kind_label ) : ?>
							<label class="jzsa-sample-link-field">
								<span><?php echo esc_html( $kind_label ); ?></span>
								<input type="url" class="large-text" data-kind="<?php echo esc_attr( $kind ); ?>" data-default="<?php echo esc_attr( self::SAMPLE_ALBUM_DEFAULTS[ $source ][ $kind ] ); ?>" value="<?php echo esc_attr( $links[ $kind ] ); ?>">
							</label>
						<?php endforeach; ?>
						<p class="jzsa-sample-links-actions">
							<button type="button" class="button button-primary jzsa-sample-links-save"><?php esc_html_e( 'Save sample albums', 'janzeman-shared-albums-for-google-photos' ); ?></button>
							<button type="button" class="button jzsa-sample-links-restore"><?php esc_html_e( 'Restore default albums', 'janzeman-shared-albums-for-google-photos' ); ?></button>
							<span class="jzsa-sample-links-status" aria-live="polite"></span>
						</p>
					</fieldset>
				<?php endforeach; ?>
			</div>
		</div>
		<?php
	}

	private function render_default_viewer_setting_section() {
		$default_viewer = jzsa_get_default_viewer();
		?>
		<div class="jzsa-section">
			<h2><?php esc_html_e( 'Default Viewer', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<div class="jzsa-default-viewer-setting">
				<p><?php echo wp_kses_post( __( 'Choose the default viewer for galleries. A <code>viewer</code> value in a shortcode overrides this setting.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
				<label><input type="radio" name="jzsa-default-viewer" value="lightbox" <?php checked( 'lightbox', $default_viewer ); ?>> <?php esc_html_e( 'Lightbox, recommended', 'janzeman-shared-albums-for-google-photos' ); ?></label>
				<label><input type="radio" name="jzsa-default-viewer" value="fullscreen" <?php checked( 'fullscreen', $default_viewer ); ?>> <?php esc_html_e( 'Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></label>
				<p><span id="jzsa-default-viewer-status" aria-live="polite"></span></p>
				<?php $this->render_settings_gallery_preview(); ?>
			</div>
			<?php $this->render_shortcode_migration_tool(); ?>
		</div>
		<?php
	}

	/**
	 * The Plugin Cache section: what is stored, how much, and the buttons to clear it.
	 *
	 * Shown on the Settings page only. The Guide links here on sites upgraded
	 * from a version that had it on the Guide (see render_cache_moved_notice()).
	 */
	private function render_cache_section() {
		?>
		<div class="jzsa-section jzsa-cache-section" id="jzsa-plugin-cache">
			<h2><?php esc_html_e( 'Plugin Cache', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<p class="jzsa-cache-info"><?php esc_html_e( 'The plugin keeps what it loads from Google Photos and iCloud, so pages load quickly and the photo services are asked as rarely as possible. Clear it only when you need fresh album data or want to free space.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

			<div id="jzsa-cache-usage" class="jzsa-cache-usage" aria-live="polite">
				<?php
				// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Built from escaped parts.
				echo self::get_cache_usage_html();
				?>
			</div>

			<div class="jzsa-cache-actions-row">
				<button type="button" id="jzsa-clear-cache-btn" class="button button-secondary" data-jzsa-clear-cache-scope="all" data-jzsa-idle-label="<?php echo esc_attr__( 'Clear All Cache', 'janzeman-shared-albums-for-google-photos' ); ?>"><?php esc_html_e( 'Clear All Cache', 'janzeman-shared-albums-for-google-photos' ); ?></button>
				<button type="button" class="button-link" data-jzsa-clear-cache-scope="album" data-jzsa-idle-label="<?php echo esc_attr__( 'Clear Album Data', 'janzeman-shared-albums-for-google-photos' ); ?>"><?php esc_html_e( 'Clear Album Data', 'janzeman-shared-albums-for-google-photos' ); ?></button>
				<button type="button" class="button-link" data-jzsa-clear-cache-scope="thumbnails" data-jzsa-idle-label="<?php echo esc_attr__( 'Clear Thumbnail Files', 'janzeman-shared-albums-for-google-photos' ); ?>"><?php esc_html_e( 'Clear Thumbnail Files', 'janzeman-shared-albums-for-google-photos' ); ?></button>
				<span id="jzsa-clear-cache-result" class="jzsa-cache-result" aria-live="polite"></span>
			</div>

			<?php $this->render_thumbnail_files_setting(); ?>

			<details class="jzsa-cache-explainer">
				<summary><?php esc_html_e( 'How the Cache Works', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
				<div class="jzsa-cache-explainer__body">
					<p>
						<strong><?php esc_html_e( 'Album data (database)', 'janzeman-shared-albums-for-google-photos' ); ?></strong> - <?php esc_html_e( 'Each album\'s photo list and title, kept for the time set by album-cache-refresh (default: 7 days), and each photo\'s details (description, camera info), kept for 30 days. Updating a page or post clears the album data of its albums, so newly added photos show up right away.', 'janzeman-shared-albums-for-google-photos' ); ?><br>
						<strong><?php esc_html_e( 'If cleared:', 'janzeman-shared-albums-for-google-photos' ); ?></strong> <?php esc_html_e( 'Albums are loaded again from Google Photos or iCloud on their next view, with any added or removed photos. Photo details are loaded again as photos are viewed.', 'janzeman-shared-albums-for-google-photos' ); ?>
					</p>
					<p>
						<strong><?php esc_html_e( 'Thumbnail files (disk, iCloud only)', 'janzeman-shared-albums-for-google-photos' ); ?></strong> - <?php esc_html_e( 'Copies of the small thumbnails of iCloud photos, stored in wp-content/uploads when the Thumbnail files setting is on. On by default.', 'janzeman-shared-albums-for-google-photos' ); ?><br>
						<strong><?php esc_html_e( 'If cleared:', 'janzeman-shared-albums-for-google-photos' ); ?></strong> <?php esc_html_e( 'Galleries load their thumbnails from iCloud again until the files are stored anew in the background.', 'janzeman-shared-albums-for-google-photos' ); ?>
					</p>
					<p><?php esc_html_e( 'This is the plugin\'s own cache. Caching plugins (such as WP Rocket or WP Super Cache) and the browser cache are separate; clear those through their own settings when needed.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
				</div>
			</details>
		</div>
		<?php
	}

	/**
	 * One-line pointer on the Guide to the Plugin Cache section, which moved to
	 * Settings in 3.0.23. Shown only on sites upgraded from an older version.
	 */
	private function render_cache_moved_notice() {
		if ( '1' !== get_option( JZSA_CACHE_MOVED_NOTICE_OPTION, '' ) ) {
			return;
		}
		?>
		<p class="jzsa-help-text jzsa-cache-moved-notice"><?php echo wp_kses_post( sprintf( /* translators: %s: URL of the Plugin Cache section on the Settings page */ __( 'Looking for the cache buttons? Plugin Cache has moved to <a href="%s" target="_blank" rel="noopener">Settings</a> (opens in a new tab).', 'janzeman-shared-albums-for-google-photos' ), esc_url( self::get_settings_page_url() . '#jzsa-plugin-cache' ) ) ); ?></p>
		<?php
	}

	/**
	 * The Thumbnail files setting (Settings page only).
	 */
	private function render_thumbnail_files_setting() {
		$enabled  = JZSA_Thumbnail_Files::is_enabled();
		$limit    = JZSA_Thumbnail_Files::get_limit_mb();
		$can_edit = current_user_can( 'manage_options' );
		?>
		<div class="jzsa-thumbnail-files-setting">
			<h3><?php esc_html_e( 'Thumbnail Files for iCloud Albums', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
			<p><?php esc_html_e( 'Apple\'s photo links expire after about 15 minutes. When nobody has opened an iCloud album for that long, the first visitor waits until WordPress gets new links from Apple, which can take 5 to 10 seconds on slower hosting. With this setting on, the plugin also stores the small thumbnail of every iCloud photo on this site (about 100 KB each), so galleries show their thumbnails right away. Sharper versions for high-resolution screens and the viewer still come from iCloud. Google Photos albums do not need this.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
			<label><input type="checkbox" id="jzsa-thumbnail-files-enabled" <?php checked( $enabled ); ?> <?php disabled( ! $can_edit ); ?>> <?php esc_html_e( 'Store thumbnails of iCloud albums on this site', 'janzeman-shared-albums-for-google-photos' ); ?></label>
			<p>
				<label for="jzsa-thumbnail-files-limit"><?php esc_html_e( 'Size limit', 'janzeman-shared-albums-for-google-photos' ); ?></label>
				<input type="number" id="jzsa-thumbnail-files-limit" class="small-text" min="<?php echo esc_attr( JZSA_Thumbnail_Files::MIN_LIMIT_MB ); ?>" max="<?php echo esc_attr( JZSA_Thumbnail_Files::MAX_LIMIT_MB ); ?>" step="10" value="<?php echo esc_attr( $limit ); ?>" <?php disabled( ! $can_edit ); ?>> MB
				<button type="button" class="button" id="jzsa-thumbnail-files-save" <?php disabled( ! $can_edit ); ?>><?php esc_html_e( 'Save', 'janzeman-shared-albums-for-google-photos' ); ?></button>
				<span id="jzsa-thumbnail-files-status" aria-live="polite"></span>
			</p>
			<?php if ( ! $can_edit ) : ?>
				<p><em><?php esc_html_e( 'Only Administrators can change this setting.', 'janzeman-shared-albums-for-google-photos' ); ?></em></p>
			<?php endif; ?>
			<?php if ( ! JZSA_Thumbnail_Files::can_store() ) : ?>
				<p class="jzsa-thumbnail-files-warning"><strong><?php esc_html_e( 'This site cannot store the files:', 'janzeman-shared-albums-for-google-photos' ); ?></strong> <?php esc_html_e( 'WordPress cannot write directly to the uploads folder (wp-content/uploads), so thumbnails keep coming from iCloud even with this setting on. Your hosting provider can enable direct file access.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
			<?php endif; ?>
			<p class="jzsa-help-text"><?php esc_html_e( 'When the limit is reached, the thumbnails of the album shown longest ago are deleted first; that album then loads its thumbnails from iCloud until it is shown again. Thumbnails are stored in the background after an album is shown. Turning the setting off deletes the stored thumbnails.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
			<p class="jzsa-help-text">
				<?php
				$page_cache = JZSA_Thumbnail_Files::detected_page_cache();
				if ( '' !== $page_cache ) {
					/* translators: %s: name of a caching plugin, such as WP Rocket */
					echo esc_html( sprintf( __( '%s is active: the plugin clears its cached copy of the pages showing an album whenever that album\'s thumbnails are stored or deleted, so visitors get the new thumbnails right away.', 'janzeman-shared-albums-for-google-photos' ), $page_cache ) );
				} else {
					esc_html_e( 'If your site uses a page cache, clear it once after turning this on (or after updating the plugin) and visiting your albums, so cached pages use the stored thumbnails. WP Rocket, LiteSpeed Cache, W3 Total Cache, WP Super Cache, WP Fastest Cache and SiteGround Speed Optimizer are cleared automatically.', 'janzeman-shared-albums-for-google-photos' );
				}
				?>
			</p>
		</div>
		<?php
	}

	/**
	 * Usage bars of the Plugin Cache section.
	 *
	 * @return string HTML.
	 */
	public static function get_cache_usage_html() {
		global $wpdb;

		// Read-only size of the plugin's own transients; not worth caching.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$db = ! is_object( $wpdb ) ? null : $wpdb->get_row(
			"SELECT SUM(LENGTH(option_value)) AS bytes, SUM(CASE WHEN option_name LIKE '_transient_jzsa_album_%' THEN 1 ELSE 0 END) AS albums FROM {$wpdb->options} WHERE option_name LIKE '_transient_jzsa_%'"
		);
		$db_bytes  = $db ? (int) $db->bytes : 0;
		$db_albums = $db ? (int) $db->albums : 0;

		$files   = JZSA_Thumbnail_Files::get_usage();
		$enabled = JZSA_Thumbnail_Files::is_enabled();
		$percent = $files['limit'] > 0 ? min( 100, (int) round( 100 * $files['bytes'] / $files['limit'] ) ) : 0;
		if ( $files['bytes'] > 0 && 0 === $percent ) {
			$percent = 1;
		}

		$db_text = sprintf(
			/* translators: 1: size such as "0.4 MB", 2: number of albums */
			_n( '%1$s, %2$d album', '%1$s, %2$d albums', $db_albums, 'janzeman-shared-albums-for-google-photos' ),
			size_format( $db_bytes, 1 ) ? size_format( $db_bytes, 1 ) : '0 B',
			$db_albums
		);
		if ( $enabled || $files['files'] > 0 ) {
			$files_text = sprintf(
				/* translators: 1: used size, 2: size limit, 3: percent, 4: number of albums, 5: number of files */
				__( '%1$s of %2$s (%3$d%%), %4$d albums, %5$d files', 'janzeman-shared-albums-for-google-photos' ),
				size_format( $files['bytes'], 1 ) ? size_format( $files['bytes'], 1 ) : '0 B',
				size_format( $files['limit'] ),
				$percent,
				$files['albums'],
				$files['files']
			);
		} else {
			$files_text = __( 'Off (see the Thumbnail Files setting)', 'janzeman-shared-albums-for-google-photos' );
		}

		return '<div class="jzsa-cache-usage__row">'
			. '<span class="jzsa-cache-usage__label">' . esc_html__( 'Album data (database)', 'janzeman-shared-albums-for-google-photos' ) . '</span>'
			. '<span class="jzsa-cache-usage__value">' . esc_html( $db_text ) . '</span>'
			. '</div>'
			. '<div class="jzsa-cache-usage__row">'
			. '<span class="jzsa-cache-usage__label">' . esc_html__( 'Thumbnail files (disk, iCloud)', 'janzeman-shared-albums-for-google-photos' ) . '</span>'
			. '<span class="jzsa-cache-usage__value">' . esc_html( $files_text ) . '</span>'
			. ( $enabled || $files['files'] > 0
				? '<span class="jzsa-cache-usage__bar" role="img" aria-label="' . esc_attr( $percent . '%' ) . '"><span style="width:' . (int) $percent . '%"></span></span>'
				: '' )
			. '</div>';
	}

	/**
	 * Save the Thumbnail files setting; turning it off deletes the stored files.
	 */
	public function handle_set_thumbnail_files() {
		$this->verify_shortcode_tool_request( 'jzsa_set_thumbnail_files' );
		// Disk space on the server is the site administrator's call, as with Access.
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( __( 'Insufficient permissions', 'janzeman-shared-albums-for-google-photos' ), 403 );
		}
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$enabled = isset( $_POST['enabled'] ) && '1' === sanitize_text_field( wp_unslash( $_POST['enabled'] ) );
		$limit   = isset( $_POST['limit'] ) ? JZSA_Thumbnail_Files::sanitize_limit_mb( sanitize_text_field( wp_unslash( $_POST['limit'] ) ) ) : JZSA_Thumbnail_Files::get_limit_mb();
		// phpcs:enable WordPress.Security.NonceVerification.Missing

		update_option( JZSA_Thumbnail_Files::ENABLED_OPTION, $enabled ? '1' : '0', true );
		update_option( JZSA_Thumbnail_Files::LIMIT_OPTION, $limit, false );
		if ( ! $enabled ) {
			JZSA_Thumbnail_Files::clear_all();
		}

		wp_send_json_success(
			array(
				'enabled'   => $enabled,
				'limit'     => $limit,
				'usageHtml' => self::get_cache_usage_html(),
			)
		);
	}

	private function render_admin_access_setting_section() {
		$access   = 'administrators' === get_option( JZSA_ADMIN_ACCESS_OPTION, 'editors' ) ? 'administrators' : 'editors';
		$can_edit = current_user_can( 'manage_options' );
		?>
		<div class="jzsa-section">
			<h2><?php esc_html_e( 'Access', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<div class="jzsa-admin-access-setting">
				<h3><?php esc_html_e( 'Who Can Open the Shared Albums Pages in the Admin', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
				<label><input type="radio" name="jzsa-admin-access" value="editors" <?php checked( 'editors', $access ); ?> <?php disabled( ! $can_edit ); ?>> <?php esc_html_e( 'Editors and Administrators, default', 'janzeman-shared-albums-for-google-photos' ); ?></label>
				<label><input type="radio" name="jzsa-admin-access" value="administrators" <?php checked( 'administrators', $access ); ?> <?php disabled( ! $can_edit ); ?>> <?php esc_html_e( 'Administrators only', 'janzeman-shared-albums-for-google-photos' ); ?></label>
				<p><span id="jzsa-admin-access-status" aria-live="polite"></span></p>
				<p><?php echo wp_kses_post( __( 'Administrators only hides the Shared Albums menu (Guide, Settings, Community and the cache buttons) from everyone without the <code>manage_options</code> capability. Editors can still add albums to pages, and updating a page or post clears the cache of its albums, so newly added photos show up right away. A role manager plugin can grant <code>manage_options</code> or <code>edit_pages</code> to other roles as needed.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
				<?php if ( ! $can_edit ) : ?>
					<p><em><?php esc_html_e( 'Only Administrators can change this setting.', 'janzeman-shared-albums-for-google-photos' ); ?></em></p>
				<?php endif; ?>
			</div>
		</div>
		<?php
	}

	private function render_shortcode_migration_tool() {
		if ( '1' !== get_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION, '' ) ) {
			return;
		}

		?>
		<div id="jzsa-shortcode-migration" class="jzsa-section jzsa-viewer-migration-guide">
			<p><small><?php esc_html_e( 'For shortcodes created before August 2026, including those from older installations.', 'janzeman-shared-albums-for-google-photos' ); ?></small></p>
			<details>
			<summary><?php esc_html_e( 'Shortcode Migration Tool: Lightbox Viewer', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
			<p><?php esc_html_e( 'Starting with version 2.4.0 (July 2026), Lightbox is the recommended viewer. If you created shortcodes before then, this tool updates their syntax while preserving your chosen behavior.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
				<div class="jzsa-shortcode-migrator">
					<p><?php esc_html_e( 'Paste one existing shortcode. The tool will analyze it, preserve its behavior by default, and generate a validated modern shortcode without editing your content.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<p><?php echo wp_kses_post( __( '<strong>Why migrate if nothing looks broken?</strong> Nothing is broken. Older shortcodes keep working through a compatibility layer that translates them at runtime, but that layer is temporary and will be removed in a future major version. A shortcode written in the current syntax is the one that keeps working without translation.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p>
					<textarea id="jzsa-migration-shortcode" rows="5" maxlength="65536" placeholder="[jzsa-album link=&quot;...&quot;]"></textarea>
					<div id="jzsa-migration-source-validation" class="jzsa-code-validation" aria-live="polite"></div>
					<fieldset class="jzsa-migration-goals">
						<legend><?php esc_html_e( 'Migration goal', 'janzeman-shared-albums-for-google-photos' ); ?></legend>
						<label><input type="radio" name="jzsa-migration-goal" value="preserve" checked> <?php esc_html_e( 'Keep this gallery working exactly as it does now', 'janzeman-shared-albums-for-google-photos' ); ?> <small class="jzsa-migration-goal-note"><?php esc_html_e( '(update shortcode syntax only)', 'janzeman-shared-albums-for-google-photos' ); ?></small></label>
						<label><input type="radio" name="jzsa-migration-goal" value="lightbox"> <?php esc_html_e( 'Use Lightbox', 'janzeman-shared-albums-for-google-photos' ); ?></label>
						<label><input type="radio" name="jzsa-migration-goal" value="fullscreen"> <?php esc_html_e( 'Use Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></label>
						<label><input type="radio" name="jzsa-migration-goal" value="both"> <?php esc_html_e( 'Offer both Lightbox and Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?> <small class="jzsa-migration-goal-note"><?php esc_html_e( '(Will visitors understand both options? Investigate samples 32 & 33.)', 'janzeman-shared-albums-for-google-photos' ); ?></small></label>
					</fieldset>
					<p><button type="button" class="button button-primary" id="jzsa-migrate-shortcode"><?php esc_html_e( 'Migrate', 'janzeman-shared-albums-for-google-photos' ); ?></button></p>
					<div id="jzsa-migration-result" aria-live="polite"></div>
				</div>
			</details>
		</div>
		<?php
	}

	/**
	 * Add the plugin admin pages to the WordPress admin menu.
	 */
	public function add_admin_pages() {
		add_menu_page(
			'Shared Albums for Google Photos & Apple iCloud',
			'Shared Albums',
			jzsa_get_admin_capability(),
			self::MENU_SLUG,
			array( $this, 'render_guide_page' ),
			'none'
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums for Google Photos & Apple iCloud',
			'Guide',
			jzsa_get_admin_capability(),
			self::MENU_SLUG,
			array( $this, 'render_guide_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums: Google Photos',
			'Google Photos',
			jzsa_get_admin_capability(),
			self::GOOGLE_SOURCE_SLUG,
			array( $this, 'render_google_source_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums: Apple iCloud',
			'Apple iCloud',
			jzsa_get_admin_capability(),
			self::ICLOUD_SOURCE_SLUG,
			array( $this, 'render_icloud_source_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums Shortcode Parameters',
			'Parameters',
			jzsa_get_admin_capability(),
			self::SHORTCODE_PARAMETERS_SLUG,
			array( $this, 'render_shortcode_parameters_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums Placeholders',
			'Placeholders',
			jzsa_get_admin_capability(),
			self::PLACEHOLDERS_SLUG,
			array( $this, 'render_placeholders_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums Troubleshooting',
			'Troubleshooting',
			jzsa_get_admin_capability(),
			self::TROUBLESHOOTING_SLUG,
			array( $this, 'render_troubleshooting_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums Community',
			'Community',
			jzsa_get_admin_capability(),
			self::COMMUNITY_SLUG,
			array( $this, 'render_community_page' )
		);

		add_submenu_page(
			self::MENU_SLUG,
			'Shared Albums Settings',
			'Settings',
			jzsa_get_admin_capability(),
			self::SETTINGS_SLUG,
			array( $this, 'render_settings_page' )
		);

	}

	/**
	 * Enqueue the custom admin menu icon stylesheet on all admin pages.
	 */
	public function enqueue_admin_menu_icon_style() {
		wp_enqueue_style(
			'jzsa-admin-menu-icon',
			plugins_url( 'assets/css/admin-menu-icon.css', dirname( __FILE__ ) ),
			array(),
			JZSA_VERSION
		);
	}

	/**
	 * Get the canonical Guide page URL.
	 *
	 * @return string
	 */
	public static function get_guide_page_url() {
		return admin_url( 'admin.php?page=' . self::MENU_SLUG );
	}

	/**
	 * Get the Shortcode Parameters page URL.
	 *
	 * @return string
	 */
	public static function get_shortcode_parameters_page_url() {
		return admin_url( 'admin.php?page=' . self::SHORTCODE_PARAMETERS_SLUG );
	}

	/**
	 * Get the Placeholders page URL.
	 *
	 * @return string
	 */
	public static function get_placeholders_page_url() {
		return admin_url( 'admin.php?page=' . self::PLACEHOLDERS_SLUG );
	}

	/**
	 * Get the Community page URL.
	 *
	 * @return string
	 */
	public static function get_community_page_url() {
		return admin_url( 'admin.php?page=' . self::COMMUNITY_SLUG );
	}

	/**
	 * Get the Settings page URL.
	 *
	 * @return string
	 */
	public static function get_settings_page_url() {
		return admin_url( 'admin.php?page=' . self::SETTINGS_SLUG );
	}

	/**
	 * Add the most useful admin destinations to the Plugins list.
	 *
	 * @param array $links Existing plugin action links.
	 * @return array Modified plugin action links.
	 */
	public static function add_plugin_action_links( $links ) {
		$guide_link = sprintf(
			'<a href="%s">%s</a>',
			self::get_guide_page_url(),
			esc_html__( 'Guide', 'janzeman-shared-albums-for-google-photos' )
		);
		$settings_link = sprintf(
			'<a href="%s">%s</a>',
			self::get_settings_page_url(),
			esc_html__( 'Settings', 'janzeman-shared-albums-for-google-photos' )
		);
		$community_link = sprintf(
			'<a href="%s">%s</a>',
			self::get_community_page_url(),
			esc_html__( 'Community', 'janzeman-shared-albums-for-google-photos' )
		);

		array_unshift( $links, $guide_link, $settings_link, $community_link );
		return $links;
	}

	/**
	 * Cache-busting version for an admin asset: the plugin version plus the file's
	 * modification time, so a rebuilt file is never served from a stale browser cache.
	 * The front end does the same.
	 *
	 * @param string $relative_path Path inside the plugin folder.
	 * @return string
	 */
	private function admin_asset_version( $relative_path ) {
		$full_path = dirname( __DIR__ ) . '/' . $relative_path;
		$mtime     = file_exists( $full_path ) ? filemtime( $full_path ) : false;
		return false !== $mtime ? JZSA_VERSION . '.' . intval( $mtime ) : JZSA_VERSION;
	}

	/**
	 * Enqueue admin styles and scripts
	 *
	 * @param string $hook Current admin page hook
	 */
	public function enqueue_admin_styles( $hook ) {
		if ( ! $this->is_plugin_admin_page_request() ) {
			return;
		}

		wp_enqueue_style(
			'jzsa-admin-styles',
			plugins_url( 'assets/css/admin-settings.css', dirname( __FILE__ ) ),
			array(),
			$this->admin_asset_version( 'assets/css/admin-settings.css' )
		);

		wp_enqueue_script(
			'jzsa-admin-settings',
			plugins_url( 'assets/js/admin-settings.js', dirname( __FILE__ ) ),
			array(),
			$this->admin_asset_version( 'assets/js/admin-settings.js' ),
			true
		);

		wp_localize_script(
			'jzsa-admin-settings',
			'jzsaAdminAjax',
			array(
				'ajaxUrl'         => admin_url( 'admin-ajax.php' ),
				'clearCacheNonce' => wp_create_nonce( 'jzsa_clear_cache' ),
				'previewNonce'    => wp_create_nonce( 'jzsa_shortcode_preview' ),
				'validateNonce'   => wp_create_nonce( 'jzsa_validate_shortcode' ),
				'migrateNonce'    => wp_create_nonce( 'jzsa_migrate_shortcode' ),
				'defaultViewerNonce' => wp_create_nonce( 'jzsa_set_default_viewer' ),
				'controlsStyleNonce' => wp_create_nonce( 'jzsa_set_controls_style' ),
				'controlsStyleSaved' => __( 'Controls style saved.', 'janzeman-shared-albums-for-google-photos' ),
				'controlsStyleError' => __( 'Could not save the controls style. Please try again.', 'janzeman-shared-albums-for-google-photos' ),
				'controlsStyleSaving' => __( 'Saving controls style...', 'janzeman-shared-albums-for-google-photos' ),
				'primarySourceNonce' => wp_create_nonce( 'jzsa_set_primary_source' ),
				'adminAccessNonce'   => wp_create_nonce( 'jzsa_set_admin_access' ),
				'thumbnailFilesNonce' => wp_create_nonce( 'jzsa_set_thumbnail_files' ),
				'sampleLinksNonce'   => wp_create_nonce( 'jzsa_save_sample_links' ),
			)
		);
	}

	/**
	 * Check whether the current admin request belongs to this plugin.
	 *
	 * @return bool
	 */
	private function is_plugin_admin_page_request() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only admin page routing check.
		$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';

		return in_array(
			$page,
			array(
				self::MENU_SLUG,
				self::TROUBLESHOOTING_SLUG,
				self::GOOGLE_SOURCE_SLUG,
				self::ICLOUD_SOURCE_SLUG,
				self::SHORTCODE_PARAMETERS_SLUG,
				self::PLACEHOLDERS_SLUG,
				self::COMMUNITY_SLUG,
				self::SETTINGS_SLUG,
			),
			true
		);
	}

	/**
	 * Redirect the legacy Settings URL to the canonical top-level page.
	 */
	public function redirect_from_settings_alias() {
		global $pagenow;

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only admin page routing check.
		$page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : '';

		if ( 'options-general.php' !== $pagenow || self::MENU_SLUG !== $page ) {
			return;
		}

		wp_safe_redirect( self::get_guide_page_url() );
		exit;
	}

	/**
	 * Render the shared page shell start.
	 */
	private function render_page_shell_start() {
		?>
		<div class="wrap jzsa-settings-wrap">
			<?php $this->render_admin_page_header(); ?>
			<div class="jzsa-settings-container">
		<?php
	}

	/**
	 * Render the shared product title treatment used on plugin admin pages.
	 */
	private function render_admin_page_header() {
		?>
		<h1 class="jzsa-admin-page-header">
			<img class="jzsa-admin-page-logo" src="<?php echo esc_url( JZSA_PLUGIN_URL . 'assets/icon-256x256-gray.gif' ); ?>" alt="" aria-hidden="true" width="48" height="48">
			<span class="jzsa-admin-page-title"><?php echo esc_html( get_admin_page_title() ); ?></span>
			<span class="jzsa-version">v<?php echo esc_html( JZSA_VERSION ); ?></span>
		</h1>
		<?php
	}

	/**
	 * Render the shared page shell end.
	 */
	private function render_page_shell_end() {
		?>
			</div>
		</div>
		<?php
	}

	/**
	 * Render the Shortcode Parameters reference block (Parameters page).
	 */
	private function render_shortcode_parameters_section() {
		?>
		<div class="jzsa-section">
			<h2><?php esc_html_e( 'Shortcode Parameters', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<?php require JZSA_PLUGIN_DIR . 'includes/admin/reference-parameters.php'; ?>
		</div>
		<?php
	}

	/**
	 * Render the Placeholders reference block (Placeholders page).
	 */
	private function render_placeholders_reference() {
		?>
		<h3 style="margin-top: 28px;"><?php esc_html_e( 'What Goes in the Boxes: Placeholders', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
		<?php require JZSA_PLUGIN_DIR . 'includes/admin/reference-placeholders.php'; ?>
		<?php
	}

	/**
	 * Marketing banner at the top of the Guide.
	 *
	 * Text is real, translatable HTML; the five photographs are optimized local
	 * files. The banner is only shown when all five image files are present, so the
	 * Guide never renders a broken or text-only banner.
	 *
	 * @return void
	 */
	private function render_guide_banner() {
		$base_dir = JZSA_PLUGIN_DIR . 'assets/images/guide-banner/';
		$base_url = JZSA_PLUGIN_URL . 'assets/images/guide-banner/';
		// Paint order: cabin/aurora is last, on top of every other photograph.
		$photos = array(
			'horse'  => __( 'Horse riding in open countryside', 'janzeman-shared-albums-for-google-photos' ),
			'girl'   => __( 'Portrait of a girl among greenery', 'janzeman-shared-albums-for-google-photos' ),
			'lake'   => __( 'Turquoise alpine lake among mountains', 'janzeman-shared-albums-for-google-photos' ),
			'dog'    => __( 'Dog by the sea', 'janzeman-shared-albums-for-google-photos' ),
			'cabin'  => __( 'Northern lights over a cabin', 'janzeman-shared-albums-for-google-photos' ),
		);
		foreach ( array_keys( $photos ) as $name ) {
			if ( ! is_readable( $base_dir . $name . '.jpg' ) ) {
				return;
			}
		}
		?>
		<div class="jzsa-guide-banner">
			<section class="jzsa-guide-banner__frame" aria-label="<?php esc_attr_e( 'Shared Albums', 'janzeman-shared-albums-for-google-photos' ); ?>">
				<div class="jzsa-guide-banner__words">
					<p class="jzsa-guide-banner__intro"><?php esc_html_e( 'Beautiful galleries.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<p class="jzsa-guide-banner__headline"><?php esc_html_e( 'Straight from your cloud.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<p class="jzsa-guide-banner__provider"><?php esc_html_e( 'Google Photos & Apple iCloud', 'janzeman-shared-albums-for-google-photos' ); ?></p>
				</div>
				<div class="jzsa-guide-banner__photos">
					<?php foreach ( $photos as $name => $alt ) : ?>
						<figure class="jzsa-guide-banner__print jzsa-guide-banner__print--<?php echo esc_attr( $name ); ?>">
							<img src="<?php echo esc_url( $base_url . $name . '.jpg' ); ?>" alt="<?php echo esc_attr( $alt ); ?>" decoding="async">
						</figure>
					<?php endforeach; ?>
					<button type="button" class="jzsa-guide-video-launch" aria-haspopup="dialog" aria-controls="jzsa-guide-video-dialog">
						<span class="jzsa-guide-video-launch__art jzsa-guide-banner__print--cabin">
							<span class="jzsa-guide-video-launch__play" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></span>
							<span class="jzsa-guide-video-launch__label"><?php esc_html_e( 'Watch how it works · 1:30', 'janzeman-shared-albums-for-google-photos' ); ?><span class="jzsa-guide-video-launch__privacy"><?php esc_html_e( 'Playing loads content from YouTube.', 'janzeman-shared-albums-for-google-photos' ); ?></span></span>
						</span>
					</button>
				</div>
				<p class="jzsa-guide-banner__benefits"><?php esc_html_e( 'No extra uploads · Effortless updates · All features free', 'janzeman-shared-albums-for-google-photos' ); ?></p>
			</section>
		</div>
		<div id="jzsa-guide-video-dialog" class="jzsa-guide-video" hidden>
			<div class="jzsa-guide-video__panel" role="dialog" aria-modal="true" aria-labelledby="jzsa-guide-video-title">
				<button type="button" class="jzsa-guide-video__close" aria-label="<?php esc_attr_e( 'Close video', 'janzeman-shared-albums-for-google-photos' ); ?>">&times;</button>
				<h2 id="jzsa-guide-video-title"><?php esc_html_e( 'Watch how Shared Albums works', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
				<div class="jzsa-guide-video__content">
					<div class="jzsa-guide-video__player"></div>
				</div>
				<p class="jzsa-guide-video__fallback"><?php esc_html_e( 'Video not playing?', 'janzeman-shared-albums-for-google-photos' ); ?> <a href="https://youtu.be/8ec0tEAm3AU" target="_blank" rel="noopener noreferrer"><?php esc_html_e( 'Watch on YouTube', 'janzeman-shared-albums-for-google-photos' ); ?></a></p>
			</div>
		</div>
		<?php
	}

	/**
	 * Render the "This Plugin Has Potential" feedback / bug-report section.
	 */
	public function render_unhappy_section() {
		?>
		<div class="jzsa-section jzsa-help-section">
			<h2><?php esc_html_e( 'This Plugin Has Potential, But...', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<p style="margin: 4px 0 6px; display: flex; align-items: center; gap: 8px;">
				<?php $this->render_feedback_icon( 'bug' ); ?>
				<span><?php esc_html_e( 'Found a bug or something not working right?', 'janzeman-shared-albums-for-google-photos' ); ?> <strong><a href="https://github.com/JanZeman/shared-albums-wp-plugin/issues/new" target="_blank" rel="noopener"><?php esc_html_e( 'Report it on GitHub', 'janzeman-shared-albums-for-google-photos' ); ?></a></strong>.</span>
			</p>
			<p style="margin: 6px 0 0; display: flex; align-items: center; gap: 8px;">
				<?php $this->render_feedback_icon( 'lightbulb' ); ?>
				<span><?php esc_html_e( 'Missing a feature or have an idea for improvement?', 'janzeman-shared-albums-for-google-photos' ); ?> <strong><a href="https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/" target="_blank" rel="noopener"><?php esc_html_e( 'Request it on the support forum', 'janzeman-shared-albums-for-google-photos' ); ?></a></strong>.</span>
			</p>
		</div>
		<?php
	}

	/**
	 * Render the "Enjoying This Plugin" review / coffee section.
	 */
	public function render_happy_section() {
		?>
		<div class="jzsa-section jzsa-happy-section">
			<h2><?php esc_html_e( 'Enjoying This Plugin?', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<p style="margin: 4px 0 6px; display: flex; align-items: center; gap: 8px;">
				<?php $this->render_feedback_icon( 'star' ); ?>
				<span><?php esc_html_e( 'If this plugin saved you time or made your site better, please help others find it too!', 'janzeman-shared-albums-for-google-photos' ); ?> <strong><a href="https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/reviews/#new-post" target="_blank" rel="noopener"><?php esc_html_e( 'Leave a review', 'janzeman-shared-albums-for-google-photos' ); ?></a></strong>.</span>
			</p>
			<p style="margin: 6px 0 0; display: flex; align-items: center; gap: 8px;">
				<?php $this->render_feedback_icon( 'share' ); ?>
				<span><?php esc_html_e( 'Spread the word and share on', 'janzeman-shared-albums-for-google-photos' ); ?> <strong><a href="https://twitter.com/intent/tweet?text=My%20website%20now%20shares%20beautiful%20Google%20Photos%20and%20iCloud%20galleries%20thanks%20to%20the%20Shared%20Albums%20plugin%20for%20WordPress!%20%F0%9F%93%B8&url=https%3A%2F%2Fwordpress.org%2Fplugins%2Fjanzeman-shared-albums-for-google-photos%2F" target="_blank" rel="noopener"><?php esc_html_e( 'Twitter/X', 'janzeman-shared-albums-for-google-photos' ); ?></a></strong> <?php esc_html_e( 'or', 'janzeman-shared-albums-for-google-photos' ); ?> <strong><a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fwordpress.org%2Fplugins%2Fjanzeman-shared-albums-for-google-photos%2F" target="_blank" rel="noopener"><?php esc_html_e( 'Facebook', 'janzeman-shared-albums-for-google-photos' ); ?></a></strong>.</span>
			</p>
			<p style="margin: 6px 0 0; display: flex; align-items: center; gap: 8px;">
				<?php $this->render_feedback_icon( 'coffee' ); ?>
				<span><?php esc_html_e( "I’ll take my family to a local café and somehow justify all the late-night coding ;) ", 'janzeman-shared-albums-for-google-photos' ); ?> <strong><a href="https://www.buymeacoffee.com/janzeman" target="_blank" rel="noopener"><?php esc_html_e( 'Buy me a coffee', 'janzeman-shared-albums-for-google-photos' ); ?></a></strong>.</span>
			</p>
			<p style="margin: 6px 0 0; display: flex; align-items: center; gap: 8px;">
				<?php $this->render_feedback_icon( 'camera' ); ?>
				<span><?php esc_html_e( 'Made by a hobbyist WordPress developer and occasional photographer. Thank you for using this plugin!', 'janzeman-shared-albums-for-google-photos' ); ?></span>
			</p>
		</div>
		<?php
	}

	/**
	 * Render a decorative monochrome outline icon for the Guide feedback sections.
	 *
	 * @param string $name Icon name from the local allowlist.
	 * @return void
	 */
	private function render_feedback_icon( $name ) {
		$paths = array(
			'bug' => '<path d="M8 8h8a3 3 0 0 1 3 3v4a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5v-4a3 3 0 0 1 3-3Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2M12 11v2m-5-1H4m16 0h-3M6 17H4m16 0h-3M7 5 5 3m12 2 2-2"/>',
			'lightbulb' => '<path d="M9 18h6m-5 3h4m-5-6a7 7 0 1 1 6 0c-.8.5-1 1.2-1 3h-4c0-1.8-.2-2.5-1-3Z"/>',
			'star' => '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
			'share' => '<path d="m8.6 12.9 6.8 3.7m0-9.2-6.8 3.7"/><circle cx="6" cy="12" r="2.5"/><circle cx="17.5" cy="6" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/>',
			'coffee' => '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm13 2h2a2 2 0 1 1 0 4h-2M7 3v2m4-2v2m4-2v2M3 21h15"/>',
			'camera' => '<path d="M4 7h3l1.5-2h7L17 7h3v12H4V7Z"/><circle cx="12" cy="13" r="3.5"/>',
		);

		if ( ! isset( $paths[ $name ] ) ) {
			return;
		}

		$allowed_html = array(
			'span' => array( 'class' => true, 'aria-hidden' => true ),
			'svg'  => array(
				'class'        => true,
				'viewBox'      => true,
				'width'        => true,
				'height'       => true,
				'aria-hidden'  => true,
				'focusable'    => true,
				'fill'         => true,
				'stroke'       => true,
				'stroke-width' => true,
				'stroke-linecap' => true,
				'stroke-linejoin' => true,
			),
			'path'   => array( 'd' => true ),
			'circle' => array( 'cx' => true, 'cy' => true, 'r' => true ),
		);

		$svg = '<span class="jzsa-feedback-icon" aria-hidden="true"><svg class="jzsa-feedback-icon__svg" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' . $paths[ $name ] . '</svg></span>';
		echo wp_kses( $svg, $allowed_html ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Restricted to hard-coded allowlisted SVG paths and tags.
	}

	/**
	 * Render the Community page.
	 */
	public function render_community_page() {
		$this->render_page_shell_start();
		JZSA_Community::render_content();
		$this->render_page_shell_end();
	}

	/**
	 * Render the Settings page.
	 */
	public function render_settings_page() {
		$this->render_page_shell_start();
		// Most used first: the cache is the section admins come back to.
		$this->render_cache_section();
		$this->render_default_viewer_setting_section();
		$this->render_controls_style_setting_section();
		$this->render_primary_source_setting_section();
		$this->render_admin_access_setting_section();
		$this->render_page_shell_end();
	}

	/**
	 * Render the Google Photos source page.
	 */
	public function render_google_source_page() {
		$this->render_source_page( $this->get_source_profile( 'google' ) );
	}

	/**
	 * Render the Apple iCloud source page.
	 */
	public function render_icloud_source_page() {
		$this->render_source_page( $this->get_source_profile( 'icloud' ) );
	}

	/**
	 * Everything a source page shows, per source.
	 *
	 * Source pages share one template; a new source only needs a new profile.
	 *
	 * @param string $source Source key.
	 * @return array
	 */
	private function get_source_profile( $source ) {
		$links = array_values( self::get_sample_links( $source ) );

		$samples = array(
			array(
				'title'     => __( 'Photos in a Gallery', 'janzeman-shared-albums-for-google-photos' ),
				'shortcode' => '[jzsa-album link="' . $links[0] . '" viewer="lightbox" limit="9" width="800" gallery-gap="8" corner-radius="16"]',
				'preview'   => 'jzsa-preview-container-gallery-grid',
			),
			array(
				'title'     => __( 'Videos', 'janzeman-shared-albums-for-google-photos' ),
				'shortcode' => '[jzsa-album link="' . $links[1] . '" mode="slider" viewer="lightbox" width="800" corner-radius="16"]',
				'preview'   => '',
			),
			array(
				'title'     => __( 'Description and Camera Info', 'janzeman-shared-albums-for-google-photos' ),
				'shortcode' => '[jzsa-album link="' . $links[2] . '" mode="slider" viewer="lightbox" width="800" corner-radius="16" info-top="{description}" info-top-secondary="{camera}" info-bottom="{aperture} · {shutter} · {focal} · {iso}"]',
				'preview'   => '',
			),
		);

		if ( 'icloud' === $source ) {
			return array(
				'title'    => __( 'Apple iCloud', 'janzeman-shared-albums-for-google-photos' ),
				'intro'    => __( 'Show iCloud shared albums that have Public Website turned on. Visitors do not need an Apple Account, and the photos stay in iCloud.', 'janzeman-shared-albums-for-google-photos' ),
				'steps'    => array(
					__( 'Open the Photos app on your iPhone, iPad or Mac, or go to icloud.com/photos, and open the album under Shared Albums.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Open the album\'s sharing settings (the People button on iPhone, iPad and Mac).', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Turn on Public Website. Only the owner of the shared album can do this.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Copy the link (Share Link on iPhone, iPad and Mac, Copy on icloud.com) and use it in the shortcode.', 'janzeman-shared-albums-for-google-photos' ),
				),
				'links'    => array( 'https://photos.icloud.com/shared/album/...', 'https://www.icloud.com/sharedalbum/#B0...' ),
				'features' => array(
					__( 'Photos', 'janzeman-shared-albums-for-google-photos' )            => __( 'Yes, in sizes chosen by Apple; the plugin picks the closest one.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Videos', 'janzeman-shared-albums-for-google-photos' )            => __( 'Yes, up to 15 minutes, played at up to 720p.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Descriptions', 'janzeman-shared-albums-for-google-photos' )      => __( 'Yes, one per shared post. See Descriptions on iCloud below.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Camera info (EXIF)', 'janzeman-shared-albums-for-google-photos' ) => __( 'Yes, delivered with the album, without extra requests.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Original file names', 'janzeman-shared-albums-for-google-photos' ) => __( 'Yes.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Downloads', 'janzeman-shared-albums-for-google-photos' )         => __( 'Yes, with the original file name.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Album size', 'janzeman-shared-albums-for-google-photos' )        => __( 'iCloud holds up to 5,000 photos and videos per shared album; the plugin shows up to 1,000, and larger albums get a link to the whole album.', 'janzeman-shared-albums-for-google-photos' ),
					__( 'Order', 'janzeman-shared-albums-for-google-photos' )             => __( 'The album\'s own order, as iCloud shows it: the most recently added photo first. This cannot be changed in the shared album; use order="newest" or order="oldest" in the shortcode to sort by the date taken.', 'janzeman-shared-albums-for-google-photos' ),
				),
				'notes'    => array(
					array(
						'title'      => __( 'Descriptions on iCloud', 'janzeman-shared-albums-for-google-photos' ),
						'paragraphs' => array(
							__( 'Apple stores descriptions per shared post, not per photo. A post is created every time you add photos to a shared album, and the comment you type in the Add dialog becomes its caption. Every photo in that post shows the same caption as {description}.', 'janzeman-shared-albums-for-google-photos' ),
							__( 'To give each photo its own description, add the photos to the album one at a time and type a comment each time. You can change a caption later in the album\'s Activity view (on icloud.com, open the shared album and choose Activity), where each post has Edit Caption in its menu. The plugin shows the new text after the album cache refreshes.', 'janzeman-shared-albums-for-google-photos' ),
							__( 'The same photo can have a different description in each shared album. Titles and captions from your Photos library are not shared by Apple.', 'janzeman-shared-albums-for-google-photos' ),
						),
					),
				),
				'samples'  => $samples,
			);
		}

		return array(
			'title'    => __( 'Google Photos', 'janzeman-shared-albums-for-google-photos' ),
			'intro'    => __( 'Show Google Photos albums that are shared by link. Visitors do not need a Google account, and the photos stay in Google Photos.', 'janzeman-shared-albums-for-google-photos' ),
			'steps'    => array(
				__( 'Go to photos.google.com and open the album you want to show.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Click Share, then Create link, and confirm.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Copy the full album link from the browser address bar and use it in the shortcode.', 'janzeman-shared-albums-for-google-photos' ),
			),
			// phpcs:ignore PluginCheck.CodeAnalysis.ShortURL.Found -- not a link: documents the short album link format users may paste.
			'links'    => array( 'https://photos.google.com/share/AF1QipN...?key=...', 'https://photos.app.goo.gl/... (works, full link recommended)' ),
			'features' => array(
				__( 'Photos', 'janzeman-shared-albums-for-google-photos' )            => __( 'Yes, resized by Google to the requested size.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Videos', 'janzeman-shared-albums-for-google-photos' )            => __( 'Yes.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Descriptions', 'janzeman-shared-albums-for-google-photos' )      => __( 'Yes, per photo. Add it in the photo\'s Info panel in Google Photos (up to 100 characters).', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Camera info (EXIF)', 'janzeman-shared-albums-for-google-photos' ) => __( 'Yes, loaded per photo in the background and then cached.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Original file names', 'janzeman-shared-albums-for-google-photos' ) => __( 'Yes, loaded per photo in the background.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Downloads', 'janzeman-shared-albums-for-google-photos' )         => __( 'Yes.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Album size', 'janzeman-shared-albums-for-google-photos' )        => __( 'The plugin shows up to 1,000 entries per album, and larger albums get a link to the whole album.', 'janzeman-shared-albums-for-google-photos' ),
				__( 'Order', 'janzeman-shared-albums-for-google-photos' )             => __( 'The album\'s own order, often oldest photo first. The album owner can change it in the album\'s sort setting (Edit album, then Sort photos), or use order="oldest" or order="newest" in the shortcode.', 'janzeman-shared-albums-for-google-photos' ),
			),
			'notes'    => array(),
			'samples'  => $samples,
		);
	}

	/**
	 * Render a source page from its profile.
	 *
	 * @param array $profile Source profile from get_source_profile().
	 */
	private function render_source_page( $profile ) {
		$s_copy                     = __( 'Copy', 'janzeman-shared-albums-for-google-photos' );
		$this->lazy_sample_previews = true;
		$this->render_page_shell_start();
		?>
		<div class="jzsa-section jzsa-source-section">
			<h2><?php echo esc_html( $profile['title'] ); ?></h2>
			<p class="jzsa-intro"><?php echo esc_html( $profile['intro'] ); ?></p>

			<h3><?php esc_html_e( 'Get the Album Link', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
			<ol class="jzsa-substeps">
				<?php foreach ( $profile['steps'] as $step ) : ?>
					<li><?php echo esc_html( $step ); ?></li>
				<?php endforeach; ?>
			</ol>
			<p><?php esc_html_e( 'Supported link formats:', 'janzeman-shared-albums-for-google-photos' ); ?></p>
			<?php foreach ( $profile['links'] as $link_format ) : ?>
				<code class="jzsa-code-good"><?php echo esc_html( $link_format ); ?></code><br>
			<?php endforeach; ?>

			<h3><?php esc_html_e( 'What It Supports', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
			<table class="widefat striped jzsa-source-features">
				<tbody>
					<?php foreach ( $profile['features'] as $feature => $support ) : ?>
						<tr><th scope="row"><?php echo esc_html( $feature ); ?></th><td><?php echo esc_html( $support ); ?></td></tr>
					<?php endforeach; ?>
				</tbody>
			</table>

			<?php foreach ( $profile['notes'] as $note ) : ?>
				<h3><?php echo esc_html( $note['title'] ); ?></h3>
				<?php foreach ( $note['paragraphs'] as $paragraph ) : ?>
					<p><?php echo esc_html( $paragraph ); ?></p>
				<?php endforeach; ?>
			<?php endforeach; ?>
		</div>

		<div class="jzsa-section jzsa-samples-section">
			<h2><?php esc_html_e( 'Samples', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
			<?php foreach ( $profile['samples'] as $sample ) : ?>
				<div class="jzsa-sample-card">
					<h3><?php echo esc_html( $sample['title'] ); ?></h3>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample['shortcode'] ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container <?php echo esc_attr( $sample['preview'] ); ?>" style="height:auto;">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample['shortcode'] );
						?>
					</div>
				</div>
			<?php endforeach; ?>
		</div>

		<div class="jzsa-section">
			<div class="jzsa-warning-box">
				<strong><?php esc_html_e( 'No Guarantee', 'janzeman-shared-albums-for-google-photos' ); ?></strong>
				<p>
					<?php
					printf(
						/* translators: %s: source name, for example Google Photos or Apple iCloud. */
						esc_html__( 'The plugin reads shared albums the same way a web browser does. %s does not offer an official interface for this and can change the format of its shared albums at any time, which may stop the plugin from working until it is updated. The plugin author cannot guarantee that it will keep working forever.', 'janzeman-shared-albums-for-google-photos' ),
						esc_html( $profile['title'] )
					);
					?>
				</p>
			</div>
		</div>
		<?php
		$this->render_page_shell_end();
		$this->lazy_sample_previews = false;
	}

	/**
	 * Render the dedicated Shortcode Parameters page.
	 */
	public function render_shortcode_parameters_page() {
		$this->render_page_shell_start();
		$this->render_shortcode_parameters_section();
		$this->render_page_shell_end();
	}

	/**
	 * Render the dedicated Placeholders page.
	 */
	public function render_placeholders_page() {
		$this->render_page_shell_start();
		?>
		<div class="jzsa-section jzsa-photo-info-section">
			<?php $this->render_placeholders_reference(); ?>
		</div>
		<?php
		$this->render_page_shell_end();
	}

	/**
	 * Render the Troubleshooting page.
	 */
	public function render_troubleshooting_page() {
		$this->render_page_shell_start();
		$this->render_troubleshooting_section();
		$this->render_page_shell_end();
	}

	/**
	 * Render troubleshooting guidance and examples.
	 */
	private function render_troubleshooting_section() {
		$s_copy = __( 'Copy', 'janzeman-shared-albums-for-google-photos' );
		?>
		<!-- Troubleshooting -->
		<div class="jzsa-section">
			<h2><?php esc_html_e( 'Troubleshooting', 'janzeman-shared-albums-for-google-photos' ); ?></h2>

			<div class="jzsa-faq">
				<h3><?php esc_html_e( 'Plugin Shows "Unable to Load Album"', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
				<ul>
					<li><?php esc_html_e( 'Use straight quotes in shortcode attributes: [jzsa-album link="..."] - not [jzsa-album link="…"]. The block editor (Gutenberg) may auto-convert quotes, which breaks shortcode parsing.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
					<li><?php esc_html_e( 'Make sure the album is shared publicly: via link in Google Photos, or with Public Website turned on in iCloud Photos.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
					<li><?php esc_html_e( 'Verify you are using the full link format (starts with https://photos.google.com/share/).', 'janzeman-shared-albums-for-google-photos' ); ?></li>
					<li><?php esc_html_e( 'Check that the album contains at least one photo.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
				</ul>

		</div>

		<div class="jzsa-faq">
			<h3><?php esc_html_e( 'I See a Yellow Warning Banner', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
			<ul>
				<li><?php esc_html_e( 'You are using a short link (photos.app.goo.gl). It works, but the full link is recommended.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
				<li><?php esc_html_e( 'A short link only redirects to the full album link, so it adds one more step that could break if Google changes it.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
				<li><?php esc_html_e( 'Only logged-in administrators see this warning. For best reliability, update the shortcode to use the full https://photos.google.com/share/... link from your browser\'s address bar.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
			</ul>
		</div>

		<details class="jzsa-sample-group jzsa-collapsible-section" open>
			<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Troubleshooting Examples (Samples 94-95)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
			<p class="jzsa-sample-group__description"><?php esc_html_e( 'These examples show the two warning states mentioned above. Open them only when you want to see the exact admin-facing messages.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

			<div class="jzsa-sample-card">
				<h3 data-jzsa-anchor="sample-unable-to-load-album-error"><?php echo 'Sample 94: ' . esc_html__( 'Sample "Unable to Load Album" Error', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
				<p><?php esc_html_e( 'This example intentionally uses an invalid link to demonstrate the red error message visitors will see when the album cannot be loaded.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
				<?php
					$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/INVALID-EXAMPLE-LINK" viewer="lightbox"]';
				?>
				<div class="jzsa-code-block">
					<code><?php echo esc_html( $sample_shortcode ); ?></code>
					<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
				</div>
				<div class="jzsa-preview-container jzsa-preview-container-error-sample">
					<?php
						// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						echo do_shortcode( $sample_shortcode );
					?>
				</div>
			</div>

			<div class="jzsa-sample-card">
				<h3 data-jzsa-anchor="basic-album-with-short-link-format-admin-only-warning"><?php echo 'Sample 95: ' . esc_html__( 'Basic Album with Short Link Format (Admin-Only Warning)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
				<p><?php esc_html_e( 'Same as above, but using a short link. Visitors will NOT see this warning; as an administrator, consider replacing the link with the full one.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
				<?php
					// phpcs:ignore PluginCheck.CodeAnalysis.ShortURL.Found -- Intentional short-link example used by the Guide.
					$sample_shortcode = '[jzsa-album link="https://photos.app.goo.gl/6qmxgmqdouBFKH3i8" viewer="lightbox" limit="6" width="600"]';
				?>
				<div class="jzsa-code-block">
					<code><?php echo esc_html( $sample_shortcode ); ?></code>
					<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
				</div>
				<div class="jzsa-preview-container jzsa-preview-container-basic-short-link">
					<?php
						// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
						echo do_shortcode( $sample_shortcode );
					?>
				</div>
			</div>
		</details>

			<div class="jzsa-faq">
				<h3><?php esc_html_e( 'Changes Not Showing Up?', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
				<ul>
					<li><?php esc_html_e( 'Save or update your post - the cache clears automatically.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
					<li><?php echo wp_kses_post( sprintf( /* translators: %s: URL of the Plugin Cache section on the Settings page */ __( 'Still the old photos? Clear the album data in <a href="%s" target="_blank" rel="noopener">Settings, Plugin Cache</a> (opens in a new tab).', 'janzeman-shared-albums-for-google-photos' ), esc_url( self::get_settings_page_url() . '#jzsa-plugin-cache' ) ) ); ?></li>
					<li><?php esc_html_e( 'If issues persist, try clearing your browser cache.', 'janzeman-shared-albums-for-google-photos' ); ?></li>
				</ul>
			</div>
		</div>
		<?php
	}

	/**
	 * Render the Guide page.
	 */
	public function render_guide_page() {
		ob_start();
		$this->render_guide_page_content();
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Markup escaped while rendering; only sample links are swapped.
		echo self::use_primary_source_samples( (string) ob_get_clean() );
	}

	/**
	 * Render the Guide page content with the Google sample links.
	 */
	private function render_guide_page_content() {
		$album_sample_link = 'https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R';
		$video_sample_link = 'https://photos.google.com/share/AF1QipM-v19vtjd5NEiD6w40U7XqZoqwMUX4FyPr6p9U-9Ixjw2jy7oYFs7m7vgvvpm3PA?key=ZjhXZDNkc1ZrNmFvZ2tIOW16QXlGal94Y2g2cGJB';
		$info_sample_link  = 'https://photos.google.com/share/AF1QipP01V2WM2fQU0yULcm5tnV4zi-9XEO2Qg7idoHWvD2_bU8aKnrDignNSucfRaMy_w?key=LUlWRm9YdEhnSEtMUGI2MnFIcDRyVElweTJkS0FR';
		$icloud_info_sample_link = 'https://photos.icloud.com/shared/album/0c7OcXdjceb4X2lbpETJkDVrw';
		$this->lazy_sample_previews = true;

		// Reusable UI strings - define once, echo everywhere below.
		$s_copy            = __( 'Copy', 'janzeman-shared-albums-for-google-photos' );
		$s_apply           = __( 'Apply', 'janzeman-shared-albums-for-google-photos' );
		$s_revert          = __( 'Revert', 'janzeman-shared-albums-for-google-photos' );
		$s_fullscreen_hint = __( 'Open fullscreen to see the effect', 'janzeman-shared-albums-for-google-photos' );
		$s_lightbox_hint   = __( 'Click a photo to open the lightbox', 'janzeman-shared-albums-for-google-photos' );
		?>
		<div class="wrap jzsa-settings-wrap">
			<?php $this->render_admin_page_header(); ?>

			<?php $this->render_guide_banner(); ?>

			<div class="jzsa-settings-container">

				<!-- Quick Onboarding Section -->
				<div class="jzsa-section jzsa-start-here-section">
					<h2><?php esc_html_e( 'Quick Onboarding', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
					<p class="jzsa-intro">
						<?php esc_html_e( 'Your first gallery in 3 steps:', 'janzeman-shared-albums-for-google-photos' ); ?>
					</p>

					<div class="jzsa-step">
						<div class="jzsa-step-number">1</div>
						<div class="jzsa-step-content">
							<h3><?php esc_html_e( 'Copy the share link of your album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses_post( sprintf( /* translators: 1: URL of the Google Photos page, 2: URL of the Apple iCloud page */ __( 'Exact steps: <a href="%1$s" target="_blank" rel="noopener">Google Photos</a>, <a href="%2$s" target="_blank" rel="noopener">Apple iCloud</a> (both open in a new tab).', 'janzeman-shared-albums-for-google-photos' ), esc_url( admin_url( 'admin.php?page=' . self::GOOGLE_SOURCE_SLUG ) ), esc_url( admin_url( 'admin.php?page=' . self::ICLOUD_SOURCE_SLUG ) ) ) ); ?></p>
						</div>
					</div>

					<div class="jzsa-step">
						<div class="jzsa-step-number">2</div>
						<div class="jzsa-step-content">
							<h3><?php esc_html_e( 'Paste it into a shortcode', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Add the shortcode to any page or post (Shortcode block):', 'janzeman-shared-albums-for-google-photos' ); ?> <code>[jzsa-album link="YOUR-LINK"]</code></p>
						</div>
					</div>

					<div class="jzsa-step">
						<div class="jzsa-step-number">3</div>
						<div class="jzsa-step-content">
							<h3><?php esc_html_e( 'Want a different look?', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses_post( sprintf( /* translators: 1: URL of the Playground section on this page, 2: URL of the Community page */ __( 'Try the options in the <a href="%1$s">Playground</a>, or pick one of the dozens of samples further down and adapt it, then copy the result. The <a href="%2$s" target="_blank" rel="noopener">Community</a> page (opens in a new tab) may bring more inspiration.', 'janzeman-shared-albums-for-google-photos' ), esc_url( '#jzsa-playground' ), esc_url( self::get_community_page_url() ) ) ); ?></p>
						</div>
					</div>

					<p class="jzsa-start-here-note"><strong><?php esc_html_e( 'Anything missing?', 'janzeman-shared-albums-for-google-photos' ); ?></strong> <?php echo wp_kses_post( sprintf( /* translators: %s: URL of the plugin support forum */ __( 'The samples cover a lot of features, so look through them once more. If you still can\'t find what you need, tell us on the <a href="%s" target="_blank" rel="noopener">support forum</a> (opens in a new tab).', 'janzeman-shared-albums-for-google-photos' ), esc_url( 'https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/' ) ) ); ?></p>
				</div>

				<!-- Purpose / Scope Section -->
				<div class="jzsa-section jzsa-section-purpose">
					<h2 class="jzsa-purpose-heading"><?php esc_html_e( 'What This Plugin Does - and What It Doesn\'t', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
					<p><?php esc_html_e( 'Each [jzsa-album] shortcode shows exactly one album. To show several albums on one page, add one shortcode per album, for example in columns, a Query Loop block or your page builder.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<div class="jzsa-purpose-grid">
						<div class="jzsa-purpose-item">
							<svg viewBox="0 0 96 66" aria-hidden="true" focusable="false">
								<rect x="10" y="8" width="76" height="50" rx="3" fill="#fff" stroke="#181a1d" stroke-width="1.5" />
								<rect x="14" y="12" width="37" height="42" rx="1.5" fill="#aeb5bd" />
								<rect x="53" y="12" width="29" height="20" rx="1.5" fill="#d3d7dc" />
								<rect x="53" y="34" width="29" height="20" rx="1.5" fill="#c1c7ce" />
							</svg>
							<div>
								<h3><?php esc_html_e( 'One Shortcode. One Album.', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<p><?php esc_html_e( 'We render the album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
							</div>
						</div>
						<div class="jzsa-purpose-item">
							<svg viewBox="0 0 96 66" aria-hidden="true" focusable="false">
								<g fill="#fff" stroke="#181a1d" stroke-width="1.5">
									<rect x="5" y="4" width="40" height="26" rx="3" /><rect x="51" y="4" width="40" height="26" rx="3" />
									<rect x="5" y="36" width="40" height="26" rx="3" /><rect x="51" y="36" width="40" height="26" rx="3" />
								</g>
								<g>
									<rect x="9" y="8" width="17" height="18" rx="1.5" fill="#aeb5bd" /><rect x="28" y="8" width="13" height="8" rx="1.5" fill="#d3d7dc" /><rect x="28" y="18" width="13" height="8" rx="1.5" fill="#c1c7ce" />
									<rect x="55" y="8" width="17" height="18" rx="1.5" fill="#aeb5bd" /><rect x="74" y="8" width="13" height="8" rx="1.5" fill="#d3d7dc" /><rect x="74" y="18" width="13" height="8" rx="1.5" fill="#c1c7ce" />
									<rect x="9" y="40" width="17" height="18" rx="1.5" fill="#aeb5bd" /><rect x="28" y="40" width="13" height="8" rx="1.5" fill="#d3d7dc" /><rect x="28" y="50" width="13" height="8" rx="1.5" fill="#c1c7ce" />
									<rect x="55" y="40" width="17" height="18" rx="1.5" fill="#aeb5bd" /><rect x="74" y="40" width="13" height="8" rx="1.5" fill="#d3d7dc" /><rect x="74" y="50" width="13" height="8" rx="1.5" fill="#c1c7ce" />
								</g>
							</svg>
							<div>
								<h3><?php esc_html_e( 'Multiple Albums. Your Layout.', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<p><?php esc_html_e( 'You decide how to arrange them.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
							</div>
						</div>
					</div>
				</div>

				<?php $this->render_unhappy_section(); ?>
				<?php $this->render_happy_section(); ?>

				<!-- Playground Section -->
				<div id="jzsa-playground" class="jzsa-section jzsa-playground-section">
					<h2><?php esc_html_e( 'Playground', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
					<p class="jzsa-intro">
						<?php esc_html_e( 'Use this area to experiment with the [jzsa-album] shortcode. You can paste your own shortcode here and adjust it before using it on a page or post.', 'janzeman-shared-albums-for-google-photos' ); ?>
					</p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" limit="12" mosaic="true" mosaic-count="10" corner-radius="16"]';
					?>

					<div class="jzsa-code-block jzsa-playground-code-block">
						<code
							id="jzsa-playground-shortcode"
							class="jzsa-editable-code"
							contenteditable="true"
							spellcheck="false"
							role="textbox"
							aria-multiline="true"
							aria-label="<?php esc_attr_e( 'Shortcode to test', 'janzeman-shared-albums-for-google-photos' ); ?>"
						><?php echo esc_html( $sample_shortcode ); ?></code>
						<div class="jzsa-code-block-btns">
							<button type="button" class="jzsa-action-btn" data-jzsa-action="copy"><?php echo esc_html( $s_copy ); ?></button>
							<button type="button" class="jzsa-action-btn" data-jzsa-action="apply"><?php echo esc_html( $s_apply ); ?></button>
							<button type="button" class="jzsa-action-btn" data-jzsa-action="revert"><?php echo esc_html( $s_revert ); ?></button>
						</div>
					</div>

					<div
						class="jzsa-preview-container jzsa-playground-preview"
						aria-live="polite"
					>
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
				</div>

				<?php $this->render_cache_moved_notice(); ?>

				<!-- jzsa-source-compare -->
				<div class="jzsa-section jzsa-source-compare-section">
					<h2><?php esc_html_e( 'Same Shortcode, Different Source', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
					<p class="jzsa-intro"><?php esc_html_e( 'The plugin keeps loading your photos separate from displaying them, so every layout and option works the same way wherever your album lives. These two shortcodes are identical except for the link: the left one shows a Google Photos album, the right one an iCloud shared album. Every parameter and sample below works the same way for both.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<div class="jzsa-source-compare">
					<?php
					$compare_google  = self::get_sample_links( 'google' );
					$compare_icloud  = self::get_sample_links( 'icloud' );
					$compare_sources = array(
						__( 'Google Photos', 'janzeman-shared-albums-for-google-photos' ) => $compare_google['info'],
						__( 'Apple iCloud', 'janzeman-shared-albums-for-google-photos' )  => $compare_icloud['info'],
					);
					foreach ( $compare_sources as $compare_label => $compare_link ) :
						$sample_shortcode = '[jzsa-album link="' . $compare_link . '" viewer="lightbox" limit="6" width="560" gallery-gap="8" corner-radius="16" info-top="{description}"]';
						?>
						<div class="jzsa-source-compare__column">
							<h3><?php echo esc_html( $compare_label ); ?></h3>
							<div class="jzsa-code-block">
								<code><?php echo esc_html( $sample_shortcode ); ?></code>
								<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
							</div>
							<div class="jzsa-preview-container jzsa-preview-container-gallery-grid" style="height:auto;">
								<?php
									// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
									echo do_shortcode( $sample_shortcode );
								?>
							</div>
						</div>
					<?php endforeach; ?>
					</div>
				</div>
				<!-- /jzsa-source-compare -->

				<!-- Photo Info Overlay -->
				<div class="jzsa-section jzsa-photo-info-section">
					<h2><?php esc_html_e( 'Photo Info Overlay', 'janzeman-shared-albums-for-google-photos' ); ?></h2>

					<h3><?php esc_html_e( 'Info Boxes', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<p><?php esc_html_e( 'Each photo slide (or gallery thumbnail) can display up to three inline info boxes at fixed positions. Each of those inline boxes also has a fullscreen variant. You control what goes in each box by assigning a text string - either plain text or a format string with placeholders like {date} and {item} that resolve to per-photo metadata. Boxes with empty strings are hidden.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<p><?php esc_html_e( 'The live preview below shows all three inline info boxes with descriptive labels so you can see where each box appears:', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<?php
					$info_boxes_demo_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" limit="7" start-at="1" width="400" height="300" slideshow="auto" slideshow-delay="10" open="album" download="this" corner-radius="16" info-top="Top" info-top-secondary="Top secondary" info-bottom="Bottom"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $info_boxes_demo_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container" style="max-width: 400px; margin-left: auto; margin-right: auto;">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $info_boxes_demo_shortcode );
						?>
					</div>

					<p style="margin-top: 16px;"><?php esc_html_e( 'Each box has an inline variant and a fullscreen variant. When the fullscreen variant is omitted, it inherits the inline value. You can show different content in fullscreen - for example, a short date inline and a full EXIF line in fullscreen.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<h3 style="margin-top: 28px;"><?php esc_html_e( 'What Goes in the Boxes: Placeholders', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<p><?php echo wp_kses_post( sprintf( /* translators: %s: URL of the Placeholders page */ __( 'All placeholders, such as {date} or {camera}, are listed on the <a href="%s" target="_blank" rel="noopener">Placeholders</a> page (opens in a new tab).', 'janzeman-shared-albums-for-google-photos' ), esc_url( self::get_placeholders_page_url() ) ) ); ?></p>

				</div>

				<div class="jzsa-section">
					<h2><?php esc_html_e( 'Shortcode Parameters', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
					<p><?php echo wp_kses_post( sprintf( /* translators: %s: URL of the Parameters page */ __( 'Every parameter, with its values and default, is listed on the <a href="%s" target="_blank" rel="noopener">Parameters</a> page (opens in a new tab).', 'janzeman-shared-albums-for-google-photos' ), esc_url( self::get_shortcode_parameters_page_url() ) ) ); ?></p>
				</div>

				<!-- Samples Section -->
				<div class="jzsa-section jzsa-samples-section">
					<h2><?php esc_html_e( 'Samples', 'janzeman-shared-albums-for-google-photos' ); ?></h2>
					<p class="jzsa-intro"><?php esc_html_e( 'The samples below are grouped by topic. Each subgroup is open by default, and you can collapse or expand them all with the button below.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<p style="margin: 0 0 28px 0;">
						<button type="button" class="jzsa-action-btn" id="jzsa-toggle-sample-groups" data-collapse-label="<?php echo esc_attr__( 'Collapse sample groups', 'janzeman-shared-albums-for-google-photos' ); ?>" data-expand-label="<?php echo esc_attr__( 'Expand sample groups', 'janzeman-shared-albums-for-google-photos' ); ?>"><?php echo esc_html__( 'Collapse sample groups', 'janzeman-shared-albums-for-google-photos' ); ?></button>
					</p>
					<script>
					(function () {
						var toggle = document.getElementById( 'jzsa-toggle-sample-groups' );
						var groups = document.querySelectorAll( '.jzsa-sample-group.jzsa-collapsible-section' );
						if ( ! toggle || ! groups.length ) {
							return;
						}
						var setLabel = function () {
							var allOpen = true;
							groups.forEach( function ( group ) {
								if ( ! group.open ) {
									allOpen = false;
								}
							} );
							toggle.textContent = allOpen ? toggle.getAttribute( 'data-collapse-label' ) : toggle.getAttribute( 'data-expand-label' );
						};
						toggle.addEventListener( 'click', function () {
							var allOpen = true;
							groups.forEach( function ( group ) {
								if ( ! group.open ) {
									allOpen = false;
								}
							} );
							groups.forEach( function ( group ) {
								group.open = ! allOpen;
							} );
							setLabel();
						} );
						groups.forEach( function ( group ) {
							group.addEventListener( 'toggle', setLabel );
						} );
						setLabel();
					}() );
					</script>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Gallery Samples (1-6)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Start here for the core gallery layouts, pagination, and the first slider examples.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="gallery-limited-count-no-pagination"><?php echo 'Sample 1: ' . esc_html__( 'Gallery - Limited Count, No Pagination', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Uses the default "gallery" mode to display album entries as a thumbnail gallery. Every cell has the same size. Tiles stay clean by default, and opening a thumbnail in Lightbox still shows the current item counter. Pagination is not required - all thumbnails are shown at once, limited only by limit.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" viewer="lightbox" limit="6" width="800" gallery-gap="8" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-gallery-grid" style="height:auto;">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

							<div class="jzsa-sample-card">
									<h3 data-jzsa-anchor="gallery-paged-default-page-counter"><?php echo 'Sample 2: ' . esc_html__( 'Gallery - Paged (Default Page Counter)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
									<p><?php esc_html_e( 'Use gallery-rows to split the gallery into pages. By default, paginated galleries keep the tiles clean and show the page counter in the navigation bar. Use gallery-sizing="ratio" (default) to keep fixed tile aspect ratio, or gallery-sizing="fill" to stretch row heights and fill explicit control height.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
							<?php
								$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" viewer="lightbox" limit="18" width="800" gallery-rows="2" gallery-gap="8" corner-radius="16" info-font-size="18"]';
							?>
							<div class="jzsa-code-block">
								<code><?php echo esc_html( $sample_shortcode ); ?></code>
								<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-gallery-paged" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
									echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
								<h3 data-jzsa-anchor="gallery-paged-custom-page-counter"><?php echo 'Sample 3: ' . esc_html__( 'Gallery - Paged (Custom Page Counter)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
									<p><?php esc_html_e( 'Same as above but with a custom page counter format in the navigation bar. Use this when you want to include album context such as the album title together with the page count.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
								<?php
									$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" viewer="lightbox" limit="18" width="800" gallery-rows="2" gallery-gap="8" corner-radius="16" gallery-info-bottom="{album-title}: {page} / {pages}" info-font-size="18"]';
								?>
								<div class="jzsa-code-block">
										<code><?php echo esc_html( $sample_shortcode ); ?></code>
									<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
								</div>
								<div class="jzsa-preview-container jzsa-preview-container-gallery-paged-page-pagination" style="height:auto;">
									<?php
										// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
											echo do_shortcode( $sample_shortcode );
									?>
							</div>
						</div>

							<div class="jzsa-sample-card">
									<h3 data-jzsa-anchor="gallery-paged-tile-counter-override"><?php echo 'Sample 4: ' . esc_html__( 'Gallery - Paged (Tile Counter Override)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
									<p><?php esc_html_e( 'Same paged gallery layout, but with per-tile item numbers instead of the page counter in the navigation bar. Use this when you want to keep pagination while labeling each tile with its item position in the album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
								<?php
									$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" viewer="lightbox" limit="18" width="800" gallery-rows="2" gallery-gap="8" corner-radius="16" info-bottom="{item} / {items}" gallery-info-bottom=""]';
								?>
								<div class="jzsa-code-block">
									<code><?php echo esc_html( $sample_shortcode ); ?></code>
									<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
								</div>
								<div class="jzsa-preview-container jzsa-preview-container-gallery-paged-page-pagination" style="height:auto;">
									<?php
										// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
										echo do_shortcode( $sample_shortcode );
									?>
								</div>
							</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="gallery-scrollable-instead-of-paged"><?php echo 'Sample 5: ' . esc_html__( 'Gallery - Scrollable Instead Of Paged', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Use gallery-scrollable="true" with gallery-rows to show a fixed-height, vertically scrollable gallery instead of page controls.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
							<div class="jzsa-warning-box">
								<strong><?php esc_html_e( 'Mobile note: nested scrolling', 'janzeman-shared-albums-for-google-photos' ); ?></strong>
								<p><?php esc_html_e( 'This mode creates two nested scroll areas (the gallery and the page). On touch screens, visitors may accidentally scroll the page instead of the gallery, making it appear as if all photos are shown at once.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
								<p><?php esc_html_e( 'If that is a concern, consider Sample 4 (paged gallery) instead. If you do use this mode on mobile, place the gallery in a two-column WordPress layout with the second column left empty and "Stack on mobile" turned off. The visible gap beside the gallery signals to visitors that the gallery is a self-contained scroll area.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
							</div>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" viewer="lightbox" limit="18" width="800" gallery-rows="2" gallery-scrollable="true" gallery-gap="8" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-gallery-scrollable" style="height:auto;">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-justified-layout"><?php echo 'Sample 6: ' . esc_html__( 'Gallery - Justified Layout', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Uses gallery-layout="justified" so photos keep their natural aspect ratios and fill each row edge-to-edge, similar to Google Photos. Use the viewer button on any thumbnail to open it in Lightbox.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" viewer="lightbox" limit="7" width="800" gallery-layout="justified" gallery-row-height="180" gallery-gap="8" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-gallery-justified" style="height:auto;">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Slider Basics and Playback (Samples 7-23)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Use these samples to understand the slider, playback, cropping, source size, and slideshow behavior before you reach the viewer block.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="slider-basic-album"><?php echo 'Sample 7: ' . esc_html__( 'Slider - Basic Album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'A basic slider example using mode="slider" with rounded corners.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-basic">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="custom-size-album"><?php echo 'Sample 8: ' . esc_html__( 'Custom Size Album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Set the preview width and height so they fit your page layout.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" width="800" height="600" image-fit="contain"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-custom-size">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="hide-navigation-arrows"><?php echo 'Sample 9: ' . esc_html__( 'Hide Navigation Arrows', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Hides previous/next arrows. Useful for headless slideshows such as digital signage. Swipe and keyboard navigation still work.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="disabled" slideshow="auto" show-navigation="false" corner-radius="16" info-bottom=""]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
						<div class="jzsa-preview-container jzsa-preview-container-hide-navigation">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="interaction-lock-controls-and-navigation-disabled"><?php echo 'Sample 10: ' . esc_html__( 'Interaction Lock (Controls and Navigation Disabled)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses( __( 'Uses interaction-lock="true" as a <strong>hard override</strong> for interactions: swipe/drag, keyboard navigation, click/tap navigation, and viewer entry are disabled. Notice that all navigation buttons are hidden despite the shortcode explicitly enabling them (open, download, viewer). Counter and slideshow countdown stay visible.', 'janzeman-shared-albums-for-google-photos' ), array( 'strong' => array() ) ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" viewer-trigger="double-click" slideshow="auto" slideshow-delay="2" open="album" download="this" interaction-lock="true" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-interaction-lock">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

							<div class="jzsa-sample-card">
								<h3 data-jzsa-anchor="limit-number-of-entries-per-album"><?php echo 'Sample 11: ' . esc_html__( 'Limit Number of Entries Per Album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<p><?php esc_html_e( 'Load only a limited number of album entries from a large mixed album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" limit="5" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-limit-photos">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="custom-slideshow-speed"><?php echo 'Sample 12: ' . esc_html__( 'Custom Slideshow Speed', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Slideshow here is set to one second. You can easily see the difference in speed compared to the sample above :)', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" slideshow="auto" slideshow-delay="1" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-slower-autoplay">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="random-start-without-slideshow"><?php echo 'Sample 13: ' . esc_html__( 'Random Start without Slideshow', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Starts at a random photo with slideshow disabled. Each page load shows a different photo, but the viewer stays on it until the user navigates manually.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" start-at="random" slideshow="disabled" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-no-autoplay">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="shuffled-order"><?php echo 'Sample 14: ' . esc_html__( 'Shuffled Order', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Shows the photos in a new random order on every page load, while each photo still appears exactly once per round. Unlike start-at="random", the whole order changes, not only the first photo.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" order="shuffle" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="oldest-photos-first"><?php echo 'Sample 15: ' . esc_html__( 'Oldest Photos First', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Sorts the photos by the date they were taken, oldest first, the same way for Google Photos and iCloud albums. Photos without a date come last.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" order="oldest" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="newest-photos-first"><?php echo 'Sample 16: ' . esc_html__( 'Newest Photos First', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Sorts the photos by the date they were taken, newest first. Combined with limit, it shows only the most recent photos of the album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" limit="10" order="newest" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="disable-cropping-and-set-custom-background"><?php echo 'Sample 17: ' . esc_html__( 'Disable Cropping and Set Custom Background', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Shows photos fully without cropping by using image-fit="contain". This exposes the background color. Here we set it to yellow to make it very visible.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" image-fit="contain" background-color="#FFE50D" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-no-crop">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<div class="jzsa-sample-card-header">
							<h3 data-jzsa-anchor="custom-background-color-for-fullscreen"><?php echo 'Sample 18: ' . esc_html__( 'Custom Background Color for Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_fullscreen_hint ); ?></span>
						</div>
						<p><?php esc_html_e( 'Same as above but with fullscreen-background-color="#0000FF" to override the fullscreen background to blue, while the inline background is transparent.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" image-fit="contain" background-color="transparent" corner-radius="16" fullscreen-background-color="#0000FF"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-fs-bg-color">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="high-resolution-inline-photos"><?php echo 'Sample 19: ' . esc_html__( 'High-Resolution Inline Photos', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Compare default resolution (left) with high-resolution source (right). Both use the same container size and image-fit="cover".', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$low_res_shortcode  = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" width="400" height="480" source-width="400" source-height="300" image-fit="cover" slideshow="auto" slideshow-delay="5" corner-radius="16"]';
						$high_res_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" width="400" height="480" source-width="1920" source-height="1440" image-fit="cover" slideshow="auto" slideshow-delay="5" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $low_res_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $high_res_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-hires-inline" style="display: flex; gap: 20px; justify-content: center;">
						<div>
							<p><strong><?php esc_html_e( 'Low (400×300)', 'janzeman-shared-albums-for-google-photos' ); ?></strong></p>
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $low_res_shortcode );
							?>
						</div>
						<div>
							<p><strong><?php esc_html_e( 'High-Res (1920×1440)', 'janzeman-shared-albums-for-google-photos' ); ?></strong></p>
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $high_res_shortcode );
							?>
						</div>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<div class="jzsa-sample-card-header">
							<h3 data-jzsa-anchor="high-resolution-fullscreen-photos"><?php echo 'Sample 20: ' . esc_html__( 'High-Resolution Fullscreen Photos', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_fullscreen_hint ); ?></span>
						</div>
						<p><?php esc_html_e( 'Request extra-high-resolution photos for fullscreen mode. The default fullscreen resolution is 1920x1440. Increase for 4K displays.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" width="400" height="300" corner-radius="16" fullscreen-source-width="2560" fullscreen-source-height="1700"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-hires-fullscreen">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<div class="jzsa-sample-card-header">
							<h3 data-jzsa-anchor="low-resolution-fullscreen-photos-with-limited-display-size"><?php echo 'Sample 21: ' . esc_html__( 'Low-Resolution Fullscreen Photos with Limited Display Size', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_fullscreen_hint ); ?></span>
						</div>
						<p><?php esc_html_e( 'Combine a smaller fullscreen source image with a smaller centered fullscreen display box. Useful when you want fullscreen mode, but do not want the photo to expand wall-to-wall across the screen.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" width="400" height="300" corner-radius="16" fullscreen-max-width="640" fullscreen-max-height="425" fullscreen-source-width="512" fullscreen-source-height="340"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-lowres-fullscreen-limited">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="manual-slideshow"><?php echo 'Sample 22: ' . esc_html__( 'Manual Slideshow', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'The play/pause button is shown inline and in the lightbox, but the slideshow does not start automatically. The user must press play to begin auto-advancing.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" slideshow="manual" slideshow-delay="10" corner-radius="16" viewer-slideshow="manual" viewer-slideshow-delay="10"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-manual-slideshow">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slideshow-with-autostart-and-autoresume"><?php echo 'Sample 23: ' . esc_html__( 'Slideshow with Autostart and Autoresume', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'When the slideshow is running and you swipe or click to navigate manually, the slideshow is interrupted and pauses. After 20 seconds of inactivity it resumes automatically. Try it: let the slideshow advance, then swipe manually and wait. Note: if you stop the slideshow via the pause button, it stays stopped - autoresume only applies to interruptions by manual navigation.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" slideshow="auto" slideshow-autoresume="20" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-autoplay-timeout">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Viewer Samples (24-41)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'These samples are grouped by Viewer navigation, Viewer styling, and Viewer slideshow behavior.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Viewer Navigation Samples (24-33)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-recommended-lightbox-default"><?php echo 'Sample 24: ' . esc_html__( 'Viewer - Recommended Lightbox Default', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							</div>
							<p><?php esc_html_e( 'Viewer is not opened from the photo. The user must tap the dedicated button to enter it. This sample selects Lightbox explicitly so it behaves the same on new and upgraded sites. Inside Lightbox, one button returns to the inline view and another button enters fullscreen.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-gallery-grid" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="viewer-disabled"><?php echo 'Sample 25: ' . esc_html__( 'Viewer - Disabled', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Use viewer="disabled" when the inline slider should stay inline only. No Viewer button appears and clicking the photo does not open Lightbox or Fullscreen.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="disabled" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-disabled">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-lightbox-from-photo-click"><?php echo 'Sample 26: ' . esc_html__( 'Viewer - Lightbox from Photo Click', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_lightbox_hint ); ?></span>
							</div>
							<p><?php esc_html_e( 'Use viewer="lightbox" viewer-trigger="click" when the photo itself should open Lightbox. This is direct and easy to understand, but click is now used for opening the overlay.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" viewer-trigger="click" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-gallery-grid" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="viewer-lightbox-from-double-click"><?php echo 'Sample 27: ' . esc_html__( 'Viewer - Lightbox from Double-Click', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses( __( 'Use viewer="lightbox" viewer-trigger="double-click" when <strong>mouse gestures should have a clear split</strong>: single click stays available for previous and next navigation, while double-click is dedicated to opening or closing the Viewer. <strong>This avoids accidental opening and keeps browsing natural.</strong> To improve discoverability, the plugin shows a short first-time Lightbox hint after the visitor opens it this way.', 'janzeman-shared-albums-for-google-photos' ), array( 'strong' => array() ) ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" viewer-trigger="double-click" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-switch-double">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="viewer-fullscreen"><?php echo 'Sample 28: ' . esc_html__( 'Viewer - Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Use viewer="fullscreen" when you want native browser fullscreen instead of Lightbox. Lightbox is disabled, and Fullscreen opens only through the dedicated button. This keeps normal clicks available for browsing.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-switch-button">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="viewer-fullscreen-from-photo-click"><?php echo 'Sample 29: ' . esc_html__( 'Viewer - Fullscreen from Photo Click', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Use viewer="fullscreen" viewer-trigger="click" when clicking the photo should enter native fullscreen immediately. This is the most direct fullscreen entry, but it changes what a normal click does.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" viewer-trigger="click" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-switch-single">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-fullscreen-from-double-click"><?php echo 'Sample 30: ' . esc_html__( 'Viewer - Fullscreen from Double-Click', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_fullscreen_hint ); ?></span>
							</div>
							<p><?php esc_html_e( 'Use viewer="fullscreen" viewer-trigger="double-click" when you want a gesture shortcut but do not want single click to enter fullscreen. This is usually safer than click. After the visitor enters fullscreen, the plugin also shows a short first-time hint with fullscreen navigation and exit guidance.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" viewer-trigger="double-click" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-switch-double">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-lightbox-and-fullscreen-side-by-side"><?php echo 'Sample 31: ' . esc_html__( 'Viewer - Lightbox and Fullscreen Side-by-Side', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Left button opens lightbox, right button enters fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'This is the simplest Lightbox and Fullscreen combination: both modes are exposed as explicit buttons, and mouse gestures are disabled. This is powerful, but it asks visitors to understand the difference between Lightbox and Fullscreen.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-independent-lightbox-and-fullscreen"><?php echo 'Sample 32: ' . esc_html__( 'Viewer - Independent Lightbox and Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Visitors choose Lightbox or Fullscreen directly from the inline gallery', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'Both Lightbox and Fullscreen are available as separate buttons in the inline gallery. This can suit sites where visitors understand the difference and may deliberately choose between a contained page view and immersive browser Fullscreen. The parameter lightbox-fullscreen="disabled" keeps those paths independent, so entering Lightbox does not introduce another Fullscreen choice. Sometimes less is more.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" lightbox-fullscreen="disabled"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-lightbox-first-fullscreen-later"><?php echo 'Sample 33: ' . esc_html__( 'Viewer - Lightbox First, Fullscreen Later', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'One Lightbox button inline; Fullscreen becomes available inside Lightbox', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'The inline gallery offers one clear choice: open Lightbox with its dedicated button. Inside Lightbox, visitors can continue to browser Fullscreen when they want a more immersive view. Exiting Fullscreen returns to Lightbox, and closing Lightbox returns to the inline gallery. This gradual path avoids asking visitors to choose between two viewer modes at the start.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" viewer-trigger="button" width="600" corner-radius="16" lightbox-fullscreen="button"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-switch-double">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Viewer Shared Settings and Overrides Samples (34-39)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'These samples show the three-tier viewer model: viewer-* sets the shared baseline, while lightbox-* and fullscreen-* override one mode only.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-size-control-display-width-and-height"><?php echo 'Sample 34: ' . esc_html__( 'Viewer Size - Control Display Width and Height', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Compare Lightbox and Fullscreen with buttons', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'After choosing how Viewer opens, you can size it. The shared viewer-max-width and viewer-max-height settings apply to both Lightbox and Fullscreen, so the photo size in both modes is effectively identical. Enter both modes and check for yourself.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" viewer-max-width="600" viewer-max-height="400"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-size-fullscreen-override"><?php echo 'Sample 35: ' . esc_html__( 'Viewer Size - Fullscreen Override', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Lightbox stays small, Fullscreen gets a larger limit', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'The shared viewer-max-width and viewer-max-height values set the baseline. The fullscreen-max-width and fullscreen-max-height values override that baseline for Fullscreen only, so Lightbox keeps the smaller shared size.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" viewer-max-width="600" viewer-max-height="400" fullscreen-max-width="1200" fullscreen-max-height="800"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-fit-make-photos-fill-their-frame"><?php echo 'Sample 36: ' . esc_html__( 'Viewer Fit - Make Photos Fill Their Frame', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Both modes use the same cover fit', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'The shared viewer-image-fit setting applies to both Lightbox and Fullscreen. Its default value is contain, but in this sample we set it to cover. Cover fit fills the available box more aggressively, which may crop photo edges in both modes. What matters here is that Lightbox and Fullscreen behave the same way for this setting.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" viewer-image-fit="cover"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-fit-fullscreen-override"><?php echo 'Sample 37: ' . esc_html__( 'Viewer Fit - Fullscreen Override', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Lightbox contains, Fullscreen covers', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'The shared/default fit stays contain for Lightbox. The parameter fullscreen-image-fit changes Fullscreen only, so Fullscreen uses cover while Lightbox remains contained.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" fullscreen-image-fit="cover"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-colors-background-and-backdrop"><?php echo 'Sample 38: ' . esc_html__( 'Viewer Colors - Background and Backdrop', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Compare viewer background with Lightbox backdrop', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'Viewer colors split into two surfaces. The shared viewer-background-color setting controls the box behind the photo in both Lightbox and Fullscreen. Open both modes to compare it, then open Lightbox to see the separate lightbox-backdrop-color behind the box.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" image-fit="contain" background-color="rgba(128,0,64,0.7)" corner-radius="16" viewer-max-width="600" viewer-max-height="400" viewer-background-color="rgba(128,0,64,0.7)" lightbox-backdrop-color="rgba(0,128,64,0.7)" lightbox-corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fs-switch-button">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<div class="jzsa-sample-card-header">
								<h3 data-jzsa-anchor="viewer-controls-lightbox-override"><?php echo 'Sample 39: ' . esc_html__( 'Viewer Controls - Lightbox Override', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
								<span class="jzsa-sample-card-hint"><?php esc_html_e( 'Lightbox controls use a different color', 'janzeman-shared-albums-for-google-photos' ); ?></span>
							</div>
							<p><?php esc_html_e( 'The shared viewer-controls-color value sets the baseline for both modes. The lightbox-controls-color value overrides that baseline for Lightbox only, so Fullscreen keeps the shared color.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" viewer-controls-color="#E63946" lightbox-controls-color="#00A878"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Viewer Slideshow and Start Behavior Samples (40-41)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="fullscreen-slideshow-only"><?php echo 'Sample 40: ' . esc_html__( 'Fullscreen Slideshow Only', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'The inline slider stays static. When Fullscreen opens, the Fullscreen slideshow starts automatically.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" width="600" corner-radius="16" fullscreen-slideshow="auto"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fullscreen-only">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="viewer-slideshow-different-delays-per-mode"><?php echo 'Sample 41: ' . esc_html__( 'Viewer Slideshow - Different Delays Per Mode', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'The shared viewer-slideshow value starts slideshows automatically in both viewer modes. Lightbox advances every 1 second, while Fullscreen waits a random 7 to 9 seconds between photos.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="both" width="600" corner-radius="16" viewer-slideshow="auto" lightbox-slideshow-delay="1" fullscreen-slideshow-delay="7-9"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-dual-expand">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						</details>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Open and Download Buttons (Samples 42-47)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Buttons are small icons in the corners of a photo. open takes none, album or this (the shown photo or video), and download takes none or this. Settings can also be written as tokens such as {this}{always}, followed by your own tooltip text. Both have viewer-, lightbox- and fullscreen- variants. For a clickable text, use a link tag in an info box instead (see Info Box Links below).', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="open-button-album"><?php echo 'Sample 42: ' . esc_html__( 'Open Button - Album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'open="album" adds an icon in the top-left corner that opens the whole album in Google Photos or iCloud in a new tab. open="true" does the same.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" open="album" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="open-button-item"><?php echo 'Sample 43: ' . esc_html__( 'Open Button - Item', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'open="this" opens the photo or video that is currently shown, so visitors can see it, comment on it or like it in Google Photos or iCloud.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" open="this" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="open-button-custom-tooltip"><?php echo 'Sample 44: ' . esc_html__( 'Open Button - Custom Tooltip', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Text after the {this} token replaces the default tooltip shown when hovering over the icon. It can use placeholders such as {source}. The same works for download.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" open="{this}View comments and likes in {source}" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="download-button-item"><?php echo 'Sample 45: ' . esc_html__( 'Download Button', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'download="this" adds an icon that downloads the photo or video that is currently shown. download="true" does the same.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" download="this" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-open-and-download-on-every-tile"><?php echo 'Sample 46: ' . esc_html__( 'Gallery - Open and Download on Every Tile', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'In gallery mode, "this" means the item of each tile. Hover over a tile to see both icons in its top-left corner, next to the viewer button.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" open="this" download="this" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-open-button-always-visible"><?php echo 'Sample 47: ' . esc_html__( 'Gallery - Open Button Always Visible', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'The {always} token keeps the button visible all the time, not only on hover or tap. Visitors see right away that each photo can be opened in Google Photos or iCloud to view its comments and likes.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" open="{this}{always}View comments and likes in {source}" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<!-- jzsa-source-compare -->
						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Comments and Reactions (Samples 48-51)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Show the comment and reaction counts on tiles and slides, for Google Photos and iCloud.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-activity-comments-and-reactions-google"><?php echo 'Sample 48: ' . esc_html__( 'Gallery - Comments and Reactions (Google Photos)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'activity="true" marks every photo with its number of comments and reactions in the shared album. Clicking the icon opens the photo in Google Photos or iCloud Photos in a new tab, where visitors can read and add comments.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="gallery" viewer="lightbox" width="800" activity="true" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slider-activity-comments-and-reactions-icloud"><?php echo 'Sample 49: ' . esc_html__( 'Slider - Comments and Reactions (iCloud)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'In a slider, the icons sit on the row of the counter, at the bottom left ({bottom-right} for the other side). The lightbox shows them too.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $icloud_info_sample_link . '" mode="slider" viewer="lightbox" activity="true" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-activity-next-to-caption-google"><?php echo 'Sample 50: ' . esc_html__( 'Gallery - Activity Next to the Caption (Google Photos)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( '{caption-start} places the icons before the caption text ({caption-end} after it), and {active} shows them only on photos that have comments or reactions.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="gallery" viewer="lightbox" width="800" gallery-caption="{description}" activity="{caption-start}{active}" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="carousel-activity-comments-and-reactions-icloud"><?php echo 'Sample 51: ' . esc_html__( 'Carousel - Comments and Reactions (iCloud)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Every carousel tile shows its own icons next to its counter. When a tile is too narrow, the numbers are left out, and if even the icons do not fit, they move above the counter.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $icloud_info_sample_link . '" mode="carousel" viewer="lightbox" activity="true" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<!-- /jzsa-source-compare -->

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Viewer Buttons (Samples 52-53)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Give the lightbox or fullscreen viewer different buttons than the inline album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="viewer-buttons-different-from-inline"><?php echo 'Sample 52: ' . esc_html__( 'Viewer - Different Buttons than Inline', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'viewer-open and viewer-download set the buttons inside the lightbox and fullscreen viewer. Here the tiles stay clean (open="none"), while the viewer links to the shown item and offers a download.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" open="none" corner-radius="16" viewer-open="this" viewer-download="this"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="download-button-in-fullscreen-only"><?php echo 'Sample 53: ' . esc_html__( 'Fullscreen - Download Button Only in Fullscreen', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'open="album" shows on the tiles and in fullscreen. download="none" keeps the tiles without a download icon, and fullscreen-download="this" adds it in fullscreen only. lightbox-open and lightbox-download work the same way for the lightbox.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="gallery" viewer="fullscreen" limit="6" width="800" open="album" download="none" corner-radius="16" fullscreen-download="this"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Colors and Info Background (Samples 54-58)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Change the accent colors and the background behind the info text.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="custom-colors"><?php echo 'Sample 54: ' . esc_html__( 'Custom Colors', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Example with a bright yellow controls-color, a separate yellow info-font-color and a dark blue info-background-color, plus top info text to make the difference clearly visible.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" slideshow="auto" open="album" download="this" controls-color="#FFD400" corner-radius="16" info-top="Info box font with a color..." info-top-secondary="... that is different from the controls" info-font-color="#FFFF00" info-background-color="rgba(0, 30, 90, 0.75)"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-controls-color-custom">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-background-darker"><?php echo 'Sample 55: ' . esc_html__( 'Info Background - Darker', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'info-background-color sets the background of the info boxes, the counter and the album title. The default is 50% black; rgba(0, 0, 0, 0.8) makes it darker for very light photos.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" start-at="5" corner-radius="16" info-top="{album-title}" info-top-secondary="Text on a light sky" info-background-color="rgba(0, 0, 0, 0.8)"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-background-light-with-dark-text"><?php echo 'Sample 56: ' . esc_html__( 'Info Background - Light with Dark Text', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'A light, see-through background with dark text, set together with info-font-color.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" start-at="5" corner-radius="16" info-top="{album-title}" info-top-secondary="Text on a light sky" info-font-color="#222222" info-background-color="rgba(255, 255, 255, 0.8)"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-background-none"><?php echo 'Sample 57: ' . esc_html__( 'Info Background - None', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'info-background-color="transparent" removes the background. Only the text remains, kept readable by the dark halo around the letters, which switches on by itself when there is no background.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" start-at="5" corner-radius="16" info-top="{album-title}" info-top-secondary="Text on a light sky" info-background-color="transparent"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-background-different-in-the-viewer"><?php echo 'Sample 58: ' . esc_html__( 'Info Background - Different in the Viewer', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'No background on the page, and a dark one in the lightbox and fullscreen viewer, set with viewer-info-background-color. Open the lightbox to compare.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" start-at="5" corner-radius="16" info-top="{album-title}" info-top-secondary="Text on a light sky" info-background-color="transparent" viewer-info-background-color="rgba(0, 0, 0, 0.8)"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Carousel (Sample 59)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Show several photos at once.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="carousel-mode"><?php echo 'Sample 59: ' . esc_html__( 'Carousel Mode', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Uses mode="carousel" to show multiple photos side by side. On mobile and tablets it shows 2 photos at a time, and on desktop it shows 3 photos. Use the viewer button on a photo to open it in Lightbox.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="carousel" viewer="lightbox" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container jzsa-preview-container-carousel">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
						</div>
						</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Video Albums (Samples 60-68)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'These samples cover video playback, video controls, and the gallery behavior around mixed media.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="video-blue-accent"><?php echo 'Sample 60: ' . esc_html__( 'Video (Blue Accent)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Baseline video sample in slider mode with videos enabled and blue accent color.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="slider" viewer="lightbox" limit="8" corner-radius="16" video-controls-color="#00B2FF"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-slider">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-in-carousel-auto-hide-controls"><?php echo 'Sample 61: ' . esc_html__( 'Video in Carousel (Auto-Hide Controls)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Demonstrates carousel mode with video controls auto-hiding after inactivity.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="carousel" viewer="lightbox" limit="8" corner-radius="16" video-controls-color="#FF6B35" video-controls-autohide="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-carousel">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-in-gallery-button-only-to-fullscreen"><?php echo 'Sample 62: ' . esc_html__( 'Video in Gallery (Button-only to Fullscreen)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Gallery mode with videos included. Fullscreen opens via the fullscreen button only. Once in fullscreen, click left or right to navigate between items.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="gallery" viewer="fullscreen" limit="6" width="800" gallery-layout="grid" gallery-gap="8" corner-radius="16" video-controls-color="#00A878"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-gallery">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-in-gallery-single-click-to-fullscreen"><?php echo 'Sample 63: ' . esc_html__( 'Video in Gallery (Single-click to Fullscreen)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses( __( 'Single-click on any thumbnail opens fullscreen. Trade-off: click can no longer navigate between items in fullscreen - use the arrow buttons instead. <strong>Consider double-click instead</strong> to keep click navigation available.', 'janzeman-shared-albums-for-google-photos' ), array( 'strong' => array() ) ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="gallery" viewer="fullscreen" viewer-trigger="click" limit="6" width="800" gallery-layout="grid" gallery-gap="8" corner-radius="16" video-controls-color="#E0527E"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-gallery-click">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-in-gallery-double-click-to-fullscreen"><?php echo 'Sample 64: ' . esc_html__( 'Video in Gallery (Double-click to Fullscreen)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php echo wp_kses( __( 'Double-click (or double-tap) on any thumbnail opens fullscreen; double-click again to exit. <strong>Recommended over single-click</strong>: click still navigates between items in fullscreen, and the gesture is less likely to be triggered accidentally.', 'janzeman-shared-albums-for-google-photos' ), array( 'strong' => array() ) ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="gallery" viewer="fullscreen" viewer-trigger="double-click" limit="6" width="800" gallery-layout="grid" gallery-gap="8" video-controls-color="#7A5CFF"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-gallery-dblclick">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="photos-only-sample-videos-disabled"><?php echo 'Sample 65: ' . esc_html__( 'Photos-Only Sample (Videos Disabled)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Uses show-videos="false" to filter out videos from the same mixed album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" viewer="lightbox" limit="6" show-videos="false" width="800" gallery-gap="8" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-disabled">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-thumbnails-in-gallery"><?php echo 'Sample 66: ' . esc_html__( 'Video Thumbnails in Gallery', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Uses gallery-video-inline="false": videos do not play right in the gallery. Each video shows as a plain thumbnail with its length in the bottom-right corner and opens in the viewer like a photo. Press play there to start it.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="gallery" viewer="lightbox" viewer-trigger="click" limit="6" width="800" gallery-layout="grid" gallery-gap="8" gallery-video-inline="false" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-gallery-thumbnails">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-thumbnails-with-autoplay-in-gallery"><?php echo 'Sample 67: ' . esc_html__( 'Video Thumbnails with Autoplay in Gallery', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Adds viewer-video-autoplay="true" to the previous sample: a click on a video thumbnail opens the viewer and the video starts playing right away, like in iCloud Photos.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="gallery" viewer="lightbox" viewer-trigger="click" limit="6" width="800" gallery-layout="grid" gallery-gap="8" gallery-video-inline="false" corner-radius="16" viewer-video-autoplay="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-gallery-autoplay">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						<div class="jzsa-sample-card">
							<h3 data-jzsa-anchor="video-autoplay-in-slider-viewer"><?php echo 'Sample 68: ' . esc_html__( 'Video Autoplay in Slider Viewer', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'With viewer-video-autoplay="true", videos start playing by themselves in the viewer: the one it opens on, and each one you browse to. It works the same in slider, carousel and gallery albums. A video already playing on the page always carries on in the viewer from the same moment, and back after closing.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $video_sample_link . '" mode="slider" viewer="lightbox" limit="8" corner-radius="16" viewer-video-autoplay="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-video-slider-autoplay">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Mosaic Layouts (Samples 69-75)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'This block focuses on the mosaic strip in slider, carousel, and fullscreen modes.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slider-mosaic-strip-at-the-bottom"><?php echo 'Sample 69: ' . esc_html__( 'Slider - Mosaic Strip at the Bottom', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Slider with a horizontal thumbnail strip below the main photo. Click any thumbnail to jump to that photo. By default, the thumbnails apply the same corner radius as the main photo.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" width="800" height="600" mosaic="true" mosaic-position="bottom" mosaic-count="12" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-mosaic-bottom">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slider-mosaic-strip-with-explicit-rounded-corners"><?php echo 'Sample 70: ' . esc_html__( 'Slider - Mosaic Strip With Explicit Rounded Corners', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Same as above, but with square slider corners via corner-radius="0" and rounded corners only on the thumbnail strip via mosaic-corner-radius="16".', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" width="800" height="600" mosaic="true" mosaic-position="bottom" mosaic-count="12" mosaic-corner-radius="16" corner-radius="0"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-mosaic-rounded">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slider-mosaic-strip-on-the-right"><?php echo 'Sample 71: ' . esc_html__( 'Slider - Mosaic Strip on the Right', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Slider with a vertical thumbnail strip on the right side. Great for landscape photos where the strip can use the full height.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" width="800" height="600" mosaic="true" mosaic-position="right" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-mosaic-right">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="mosaic-strip-with-carousel"><?php echo 'Sample 72: ' . esc_html__( 'Mosaic Strip with Carousel', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Carousel mode with a thumbnail strip at the bottom. The carousel shows multiple photos at once; the mosaic strip provides an overview of the full album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="carousel" viewer="lightbox" width="800" height="600" mosaic="true" mosaic-position="bottom" mosaic-count="18" corner-radius="24"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-mosaic-carousel" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slider-mosaic-strip-with-custom-gap-and-opacity"><?php echo 'Sample 73: ' . esc_html__( 'Slider - Mosaic Strip with Custom Gap and Opacity', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Demonstrates mosaic-gap and mosaic-opacity together. A tighter gap between thumbnails and a lower inactive opacity create a stronger visual contrast between the active and inactive thumbnails.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" width="800" height="600" mosaic="true" mosaic-position="bottom" mosaic-count="12" mosaic-gap="16" mosaic-opacity="0.7" corner-radius="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-mosaic-gap-opacity" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<div class="jzsa-sample-card-header">
							<h3 data-jzsa-anchor="fullscreen-mosaic-mode"><?php echo 'Sample 74: ' . esc_html__( 'Fullscreen Mosaic Mode', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_fullscreen_hint ); ?></span>
						</div>
						<p><?php esc_html_e( 'Combines the inline mosaic strip with fullscreen-mosaic="true". In fullscreen, the default layout now reserves a dedicated rail for the thumbnail strip so it no longer sits on top of the photo.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" limit="24" mosaic="true" mosaic-count="8" corner-radius="16" fullscreen-slideshow="auto" fullscreen-mosaic="true" fullscreen-mosaic-count="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fullscreen-mosaic">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<div class="jzsa-sample-card-header">
							<h3 data-jzsa-anchor="fullscreen-mosaic-overlay-layout"><?php echo 'Sample 75: ' . esc_html__( 'Fullscreen Mosaic - Overlay Layout', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<span class="jzsa-sample-card-hint"><?php echo esc_html( $s_fullscreen_hint ); ?></span>
						</div>
						<p><?php esc_html_e( 'Adds fullscreen-mosaic-layout="overlay" and fullscreen-image-fit="cover". The thumbnail strip floats on top of the photo in fullscreen instead of occupying a separate rail, and the photo fills the full screen behind it for a cinema-style experience.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="fullscreen" limit="24" mosaic="true" mosaic-count="8" corner-radius="16" fullscreen-image-fit="cover" fullscreen-slideshow="auto" fullscreen-mosaic="true" fullscreen-mosaic-layout="overlay" fullscreen-mosaic-count="16"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-fullscreen-mosaic-overlay" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
						</div>

					</details>


						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Photo Info and Text Formatting (Samples 76-87)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'Use these samples to compare info overlays, EXIF values, wrapping, and per-box alignment.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="slider-with-photo-info"><?php echo 'Sample 76: ' . esc_html__( 'Slider with Photo Info', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Shows per-photo info overlays in slider mode.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="slider" viewer="lightbox" corner-radius="16" info-top="{album-title}" info-top-secondary="{filename} ({dimensions})" info-bottom="{item} / {items}"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-info-slider">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="carousel-with-photo-info"><?php echo 'Sample 77: ' . esc_html__( 'Carousel with Photo Info', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Shows per-photo info overlays in carousel mode.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="carousel" viewer="lightbox" corner-radius="16" info-top="{filename}" info-top-secondary="{dimensions}" info-bottom="{item} / {items}"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-info-carousel">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-with-photo-info"><?php echo 'Sample 78: ' . esc_html__( 'Gallery with Photo Info', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Shows per-photo info overlays on gallery thumbnails.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="https://photos.google.com/share/AF1QipOg3EA51ATc_YWHyfcffDCzNZFsVTU_uBqSEKFix7LY80DIgH3lMkLwt4QDTHd8EQ?key=RGwySFNhbmhqMFBDbnZNUUtwY0stNy1XV1JRbE9R" mode="gallery" viewer="lightbox" limit="6" width="800" corner-radius="16" info-top="{filename}" info-top-secondary="{dimensions}" info-font-size="10"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-info-gallery" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="description-exif-info"><?php echo 'Sample 79: ' . esc_html__( 'Description & EXIF Info', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
							<p><?php esc_html_e( 'Demonstrates a Google Photos description together with EXIF-derived photo information in slider mode with a larger custom monospace font. These values may appear with a brief delay the first time and then load immediately from cache.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<p style="margin: 8px 0 0 0; display: flex; align-items: flex-start; gap: 8px;">
							<span class="dashicons dashicons-warning" style="font-size: 20px; width: 20px; height: 20px; line-height: 20px; color: #dba617; flex-shrink: 0;"></span>
							<span><?php esc_html_e( 'EXIF output depends heavily on how complete and clean the metadata is across the photos in your shared album.', 'janzeman-shared-albums-for-google-photos' ); ?></span>
						</p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="1" width="512" open="album" download="this" corner-radius="16" info-top="{description}" info-top-secondary="{camera}" info-bottom="{aperture} ⸱ {shutter} ⸱ {focal} ⸱ {iso}" info-font-size="18" info-font-family="ui-monospace, SFMono-Regular, Consolas, monospace"]';
						?>
						<div class="jzsa-code-block">
								<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-info-exif">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="exif-camera-info"><?php echo 'Sample 80: ' . esc_html__( 'EXIF Camera Info', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Shows the raw EXIF camera make and model separately, with {camera} underneath as the plugin\'s best-guess combined display value. Use the raw placeholders when you need exact source values and {camera} only when the combined output looks right for your album.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="2" width="512" open="album" download="this" corner-radius="16" info-top="{camera-make}" info-top-secondary="{camera-model}" info-bottom="{camera}" info-font-size="18" info-font-family="ui-monospace, SFMono-Regular, Consolas, monospace"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container jzsa-preview-container-info-exif">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="long-text-truncated-default"><?php echo 'Sample 81: ' . esc_html__( 'Long Text: Truncated (Default)', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'When text is too long it is cut off with "..." by default. Notice that info-top is intentionally narrower than info-top-secondary: it shares the top corners with action buttons (such as the viewer button), so space is reserved on both sides to avoid overlap. info-top-secondary and info-bottom have no such constraint and can use the full width.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="3" width="384" corner-radius="16" info-top="This is a sample of a very long text placed at the top of the photo" info-top-secondary="This is the secondary top text which is also very long and gets cut off with dots" info-bottom="And this is a sample of a very long text placed at the bottom" info-font-size="14"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="long-text-wrapped-info-wrap-true"><?php echo 'Sample 82: ' . esc_html__( 'Long Text: Wrapped (info-wrap="true")', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'The same shortcode with info-wrap="true" added. Long text breaks to a new line instead of being cut off; the pill expands vertically to fit all content. Consider reducing info-font-size slightly if the result feels too large. Note that {description} is capped at 100 characters by Google - see the placeholder reference.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="3" width="384" corner-radius="16" info-top="This is a sample of a very long text placed at the top of the photo" info-top-secondary="This is the secondary top text which is also very long and gets cut off with dots" info-bottom="And this is a sample of a very long text placed at the bottom" info-font-size="14" info-wrap="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="long-text-wrapped-with-open-and-download-buttons"><?php echo 'Sample 83: ' . esc_html__( 'Long Text: Wrapped with Open and Download Buttons', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'The same wrapped shortcode, but with open="this" and download="this" added. Both buttons appear in the top-left corner, so the plugin now reserves two slots on each side, making info-top noticeably shorter than in the previous example. This is intentional: without the extra reservation, info-top would overlap the buttons. Note that {description} is capped at 100 characters by Google - see the placeholder reference.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="3" width="384" open="this" download="this" corner-radius="16" info-top="This is a sample of a very long text placed at the top of the photo" info-top-secondary="This is the secondary top text which is also very long and gets cut off with dots" info-bottom="And this is a sample of a very long text placed at the bottom" info-font-size="14" info-wrap="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="text-halo-effect-per-box-override"><?php echo 'Sample 84: ' . esc_html__( 'Text Halo Effect Per-Box Override', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'This sample keeps the global halo enabled, then disables it only for info-top-secondary by writing the {no-halo} token into its text. That lets you compare both treatments on the same photo while the bottom counter stays at its normal halo-enabled default.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="4" width="384" corner-radius="16" info-top="This is a text with the halo effect. It usually delivers better readability." info-top-secondary="{no-halo}And this is the text without that effect. Compare the differences." info-font-size="14" info-wrap="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

				  <div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="per-box-text-alignment"><?php echo 'Sample 85: ' . esc_html__( 'Per-Box Text Alignment', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Each info box can have its own alignment: write {left}, {center} or {right} into its text. This overrides the global info-text-align for that box only. Here info-top is left-aligned, info-top-secondary is centered, and info-bottom is right-aligned.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" start-at="5" width="384" corner-radius="16" info-top="{left}This text is left-aligned. This text is left-aligned." info-top-secondary="{center}This text is centered. This text is centered." info-bottom="{right}This text is right-aligned. This text is right-aligned." info-font-size="14" info-wrap="true"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="per-box-settings-in-the-viewer"><?php echo 'Sample 86: ' . esc_html__( 'Per-Box Settings in the Viewer', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Tokens belong to the text they are written in, so the viewer can differ from the page. Here the counter stays centered on the page, while in the lightbox the box shows the description, left-aligned and wrapped to as many lines as needed.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" width="384" corner-radius="16" info-bottom="{item} / {items}" viewer-info-bottom="{left}{wrap}{description} · {date}"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-with-album-heading-and-captions-below-photos"><?php echo 'Sample 87: ' . esc_html__( 'Gallery with Album Heading and Captions Below Photos', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'Uses gallery-caption to show each photo\'s description under the tile instead of on top of the image, and the {gap-8} token in it sets the space between them. album-heading adds the album title above the gallery, and album-link adds a link to the album. With the {top} and {right} tokens in album-link the link shares the row with the heading, on the right. The caption uses your theme\'s font and color and wraps to as many lines as needed. Photos without a description show no caption.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
						<?php
							$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" gallery-gap="16" gallery-caption="{gap-8}{description}" corner-radius="16" album-heading="{album-title}" album-link="{top}{right}Open album in {source}"]';
						?>
						<div class="jzsa-code-block">
							<code><?php echo esc_html( $sample_shortcode ); ?></code>
							<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
						</div>
						<div class="jzsa-preview-container" style="height:auto;">
							<?php
								// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
								echo do_shortcode( $sample_shortcode );
							?>
						</div>
					</div>

					</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Info Box Links (Samples 88-93)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'An info box becomes a link when its text contains {open-item}, {open-album} or {download-item}. The whole box is clickable, and the first link tag wins. Clicking it never moves the slide or closes the viewer. With interaction-lock="true" the box shows plain text.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-box-links-to-the-item"><?php echo 'Sample 88: ' . esc_html__( 'Info Box Links to the Item', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'With {open-item} anywhere in its text, the whole box opens the shown item in Google Photos or iCloud. The tag itself shows nothing; {open-icon} adds the open icon.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" corner-radius="16" info-bottom="{open-item}{open-icon} View in {source}"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="viewer-link-to-comments-and-likes"><?php echo 'Sample 89: ' . esc_html__( 'Viewer Link to Comments and Likes', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'The gallery stays clean, and the lightbox shows a link to the shown item, where visitors can read comments and add their own or like the photo in Google Photos or iCloud.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" corner-radius="16" viewer-info-bottom="{open-item}{open-icon} View comments and likes in {source}"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-box-links-to-the-album"><?php echo 'Sample 90: ' . esc_html__( 'Info Box Links to the Album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( '{open-album} makes the box open the whole album instead.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" corner-radius="16" info-top="{open-album}{album-title} {open-icon}"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="info-box-downloads-the-item"><?php echo 'Sample 91: ' . esc_html__( 'Info Box Downloads the Item', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( '{download-item} makes the box download the shown item, and {download-icon} adds the download icon.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="slider" viewer="lightbox" width="512" corner-radius="16" info-bottom="{download-item}{download-icon} Download {filename}"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="gallery-captions-link-to-their-items"><?php echo 'Sample 92: ' . esc_html__( 'Gallery Captions Link to Their Items', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'In a gallery, each caption links to the item of its own tile.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $info_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" gallery-caption="{open-item}{description} {open-icon}" corner-radius="16"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

					<div class="jzsa-sample-card">
						<h3 data-jzsa-anchor="album-heading-links-to-the-album"><?php echo 'Sample 93: ' . esc_html__( 'Album Heading Links to the Album', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
						<p><?php esc_html_e( 'In album-heading only {open-album} works, because the heading belongs to no single item. Item tags are ignored there, and album-link ignores all link tags because it is a link already.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<?php
						$sample_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="gallery" viewer="lightbox" limit="6" width="800" corner-radius="16" album-heading="{open-album}{album-title} {open-icon}"]';
					?>
					<div class="jzsa-code-block">
						<code><?php echo esc_html( $sample_shortcode ); ?></code>
						<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
					</div>
					<div class="jzsa-preview-container">
						<?php
							// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
							echo do_shortcode( $sample_shortcode );
						?>
					</div>
					</div>

						</details>

						<details class="jzsa-sample-group jzsa-collapsible-section" open>
							<summary class="jzsa-collapsible-summary"><?php esc_html_e( 'Controls Styles (Samples 96-98)', 'janzeman-shared-albums-for-google-photos' ); ?></summary>
							<p class="jzsa-sample-group__description"><?php esc_html_e( 'These samples use the same album settings and choose one modern control style each. The Classic style remains available as the original appearance.', 'janzeman-shared-albums-for-google-photos' ); ?></p>

							<?php
							$controls_style_settings_url = self::get_settings_page_url() . '#jzsa-controls-style-settings';
							$controls_style_samples = array(
								96 => array( 'soft', __( 'Soft Controls', 'janzeman-shared-albums-for-google-photos' ), __( 'Rounded controls with a subtle background.', 'janzeman-shared-albums-for-google-photos' ) ),
								97 => array( 'circular', __( 'Circular Controls', 'janzeman-shared-albums-for-google-photos' ), __( 'Round controls with a subtle background.', 'janzeman-shared-albums-for-google-photos' ) ),
								98 => array( 'outline', __( 'Outline Controls', 'janzeman-shared-albums-for-google-photos' ), __( 'Lightweight controls with a defined outline.', 'janzeman-shared-albums-for-google-photos' ) ),
							);
							foreach ( $controls_style_samples as $sample_number => $controls_style_sample ) :
								list( $controls_style, $controls_style_title, $controls_style_description ) = $controls_style_sample;
								$controls_style_shortcode = '[jzsa-album link="' . $album_sample_link . '" mode="slider" viewer="lightbox" controls-style="' . $controls_style . '" limit="6" width="360"]';
							?>
								<div class="jzsa-sample-card">
									<h3 data-jzsa-anchor="controls-style-<?php echo esc_attr( $controls_style ); ?>"><span><?php echo 'Sample ' . esc_html( (string) $sample_number ) . ': ' . esc_html( $controls_style_title ); ?></span><span class="jzsa-controls-style-preview jzsa-controls-style-preview--<?php echo esc_attr( $controls_style ); ?>" aria-hidden="true"><i></i></span></h3>
									<p class="jzsa-controls-style-sample-description">
										<span>
											<?php echo esc_html( $controls_style_description ); ?>
											<?php echo wp_kses_post( sprintf( /* translators: %s: link to the Controls Style setting */ __( 'Set this as the default in <a href="%s">Settings</a>. This shortcode still sets the style for this gallery only.', 'janzeman-shared-albums-for-google-photos' ), esc_url( $controls_style_settings_url ) ) ); ?>
										</span>
									</p>
									<div class="jzsa-code-block">
										<code><?php echo esc_html( $controls_style_shortcode ); ?></code>
										<button class="jzsa-copy-btn" type="button"><?php echo esc_html( $s_copy ); ?></button>
									</div>
									<div class="jzsa-preview-container">
										<?php // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Shortcode output is built by the plugin renderer.
										echo do_shortcode( $controls_style_shortcode ); ?>
									</div>
								</div>
							<?php endforeach; ?>
						</details>

				</div>


				<?php $this->render_unhappy_section(); ?>
				<?php $this->render_happy_section(); ?>
			</div>
		</div>
		<?php
		$this->lazy_sample_previews = false;
	}

	public function render_dashboard_announcement() {
		$screen = get_current_screen();
		if ( ! $screen || 'dashboard' !== $screen->id ) {
			return;
		}
		// Not gated on the viewer-migration option: the announcement is for every site,
		// including fresh installs. A new ANNOUNCEMENT_VERSION shows it again to users who
		// dismissed an earlier one.
		if ( self::ANNOUNCEMENT_VERSION === get_user_meta( get_current_user_id(), self::DASHBOARD_ANNOUNCEMENT_META, true ) ) {
			return;
		}
		$dismiss_nonce  = wp_create_nonce( 'jzsa_dismiss_announcement' );
		$settings_url   = self::get_settings_page_url() . '#jzsa-controls-style-settings';
		$logo_url       = JZSA_PLUGIN_URL . 'assets/icon-256x256.gif';
		?>
		<style>
		#jzsa-announcement {
			background: #eef9f4;
			border: 1px solid #b2dfca;
			border-left: 4px solid #46b450;
			border-radius: 4px;
			margin: 5px 0 20px;
			padding: 0;
			position: relative;
			box-shadow: 0 1px 3px rgba( 0, 0, 0, 0.06 );
		}
		.jzsa-dash-promo-inner {
			display: flex;
			align-items: flex-start;
			gap: 20px;
			padding: 20px 56px 20px 20px;
		}
		.jzsa-dash-promo-logo {
			flex-shrink: 0;
			width: 56px;
			height: 56px;
			border-radius: 8px;
			overflow: hidden;
			box-shadow: 0 1px 4px rgba( 0, 0, 0, 0.12 );
		}
		.jzsa-dash-promo-logo img {
			width: 100%;
			height: 100%;
			display: block;
		}
		.jzsa-dash-promo-body {
			flex: 1;
			min-width: 0;
			padding-top: 2px;
		}
		.jzsa-dash-promo-body h3 {
			color: #1d2327;
			font-size: 16px;
			font-weight: 700;
			margin: 0 0 4px;
			padding: 0;
			line-height: 1.3;
		}
		.jzsa-dash-promo-body p {
			color: #50575e;
			font-size: 14px;
			margin: 0 0 12px;
			line-height: 1.6;
		}
		.jzsa-dash-promo-dismiss {
			position: absolute;
			top: 6px;
			right: 8px;
			background: none;
			border: none;
			color: #8c8f94;
			font-size: 20px;
			line-height: 1;
			cursor: pointer;
			padding: 2px 6px;
		}
		.jzsa-dash-promo-dismiss:hover {
			color: #1d2327;
		}
		@media (max-width: 782px) {
			.jzsa-dash-promo-inner {
				flex-direction: column;
				padding-right: 20px;
			}
			.jzsa-dash-promo-dismiss {
				top: 4px;
				right: 4px;
			}
		}
		</style>

		<div id="jzsa-announcement">
			<div class="jzsa-dash-promo-inner">
				<div class="jzsa-dash-promo-logo" aria-hidden="true">
					<img src="<?php echo esc_url( $logo_url ); ?>" alt="" width="56" height="56">
				</div>
				<div class="jzsa-dash-promo-body">
					<h3><?php esc_html_e( 'New in 3.1.0: Refreshed Design and Controls Styles', 'janzeman-shared-albums-for-google-photos' ); ?></h3>
					<p><?php esc_html_e( 'Choose Classic, Soft, Circular, or Outline as your site default for gallery controls in Settings.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<p><?php esc_html_e( 'Comments and likes remain available with activity="true" on photos from Google Photos and Apple iCloud.', 'janzeman-shared-albums-for-google-photos' ); ?></p>
					<a href="<?php echo esc_url( $settings_url ); ?>" class="button button-primary"><?php esc_html_e( 'See Settings', 'janzeman-shared-albums-for-google-photos' ); ?></a>
				</div>
			</div>
			<button type="button" class="jzsa-dash-promo-dismiss" aria-label="<?php esc_attr_e( 'Dismiss this notice', 'janzeman-shared-albums-for-google-photos' ); ?>">&times;</button>
		</div>

		<script>
		( function() {
			var notice = document.getElementById( 'jzsa-announcement' );
			var btn    = notice ? notice.querySelector( '.jzsa-dash-promo-dismiss' ) : null;
			if ( ! btn ) { return; }
			btn.addEventListener( 'click', function() {
				notice.style.transition = 'opacity 0.3s';
				notice.style.opacity    = '0';
				setTimeout( function() { notice.style.display = 'none'; }, 320 );
				var data = new FormData();
				data.append( 'action', 'jzsa_dismiss_announcement' );
				data.append( 'nonce',  '<?php echo esc_js( $dismiss_nonce ); ?>' );
				fetch( window.ajaxurl || '/wp-admin/admin-ajax.php', { method: 'POST', body: data } );
			} );
		} )();
		</script>
		<?php
	}

	public function handle_dismiss_announcement() {
		check_ajax_referer( 'jzsa_dismiss_announcement', 'nonce' );
		if ( ! current_user_can( jzsa_get_admin_capability() ) ) {
			wp_send_json_error( 'Unauthorized', 403 );
		}
		update_user_meta( get_current_user_id(), self::DASHBOARD_ANNOUNCEMENT_META, self::ANNOUNCEMENT_VERSION );
		wp_send_json_success();
	}

	public function handle_validate_shortcode() {
		$this->verify_shortcode_tool_request( 'jzsa_validate_shortcode' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$shortcode = isset( $_POST['shortcode'] ) ? sanitize_textarea_field( wp_unslash( $_POST['shortcode'] ) ) : '';
		$parsed    = JZSA_Shortcode_Tools::parse( $shortcode );
		$issues    = array_merge( $parsed['errors'], $parsed['warnings'] );
		$migration = null;
		$format    = null;
		if ( empty( $parsed['errors'] ) ) {
			$issues = array_merge( $issues, JZSA_Shortcode_Tools::validate_semantics( $parsed['attributes'] ) );
			$format_candidate = JZSA_Shortcode_Tools::format( $shortcode );
			if ( ! empty( $format_candidate['ok'] ) ) {
				$format = array(
					'shortcode' => $format_candidate['shortcode'],
					'changed'   => $format_candidate['changed'],
				);
			}
			$candidate = JZSA_Shortcode_Tools::migrate( $shortcode, 'preserve', jzsa_get_default_viewer() );
			if ( ! empty( $candidate['ok'] ) && in_array( $candidate['sourceModel'], array( 'legacy', 'implicit' ), true ) ) {
				$migration = array(
					'shortcode'   => $candidate['shortcode'],
					'sourceModel' => $candidate['sourceModel'],
				);
			}
		}
		wp_send_json_success(
			array(
				'issues'    => $issues,
				'migration' => $migration,
				'format'    => $format,
			)
		);
	}

	public function handle_migrate_shortcode() {
		$this->verify_shortcode_tool_request( 'jzsa_migrate_shortcode' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$shortcode = isset( $_POST['shortcode'] ) ? sanitize_textarea_field( wp_unslash( $_POST['shortcode'] ) ) : '';
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$goal      = isset( $_POST['goal'] ) ? sanitize_key( wp_unslash( $_POST['goal'] ) ) : '';
		$result    = JZSA_Shortcode_Tools::migrate( $shortcode, $goal, jzsa_get_default_viewer() );
		wp_send_json_success( $result );
	}

	public function handle_set_primary_source() {
		$this->verify_shortcode_tool_request( 'jzsa_set_primary_source' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$source = isset( $_POST['source'] ) ? sanitize_key( wp_unslash( $_POST['source'] ) ) : '';
		if ( ! in_array( $source, array( 'google', 'icloud' ), true ) ) {
			wp_send_json_error( __( 'Invalid primary source.', 'janzeman-shared-albums-for-google-photos' ), 400 );
		}
		update_option( JZSA_PRIMARY_SOURCE_OPTION, $source, false );
		wp_send_json_success( array( 'source' => $source ) );
	}

	/**
	 * Save one source's sample albums; empty fields fall back to the defaults.
	 */
	public function handle_save_sample_links() {
		$this->verify_shortcode_tool_request( 'jzsa_save_sample_links' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$source = isset( $_POST['source'] ) ? sanitize_key( wp_unslash( $_POST['source'] ) ) : '';
		if ( ! isset( self::SAMPLE_ALBUM_DEFAULTS[ $source ] ) ) {
			wp_send_json_error( __( 'Invalid source.', 'janzeman-shared-albums-for-google-photos' ), 400 );
		}

		$links = array();
		foreach ( array_keys( self::SAMPLE_ALBUM_DEFAULTS[ $source ] ) as $kind ) {
			// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
			$link = isset( $_POST[ $kind ] ) ? trim( esc_url_raw( wp_unslash( $_POST[ $kind ] ) ) ) : '';
			if ( '' === $link || self::SAMPLE_ALBUM_DEFAULTS[ $source ][ $kind ] === $link ) {
				continue;
			}
			if ( ! self::is_sample_link_for_source( $source, $link ) ) {
				wp_send_json_error(
					'icloud' === $source
						? __( 'Use an iCloud shared album link (https://photos.icloud.com/shared/album/...).', 'janzeman-shared-albums-for-google-photos' )
						: __( 'Use a Google Photos album link (https://photos.google.com/share/...).', 'janzeman-shared-albums-for-google-photos' ),
					400
				);
			}
			$links[ $kind ] = $link;
		}

		$saved = get_option( JZSA_SAMPLE_LINKS_OPTION, array() );
		$saved = is_array( $saved ) ? $saved : array();
		if ( empty( $links ) ) {
			unset( $saved[ $source ] );
		} else {
			$saved[ $source ] = $links;
		}
		update_option( JZSA_SAMPLE_LINKS_OPTION, $saved, false );

		wp_send_json_success( array( 'links' => self::get_sample_links( $source ) ) );
	}

	public function handle_set_default_viewer() {
		$this->verify_shortcode_tool_request( 'jzsa_set_default_viewer' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by verify_shortcode_tool_request() above.
		$viewer = isset( $_POST['viewer'] ) ? sanitize_key( wp_unslash( $_POST['viewer'] ) ) : '';
		if ( ! in_array( $viewer, array( 'lightbox', 'fullscreen' ), true ) ) {
			wp_send_json_error( __( 'Invalid default viewer.', 'janzeman-shared-albums-for-google-photos' ), 400 );
		}
		update_option( JZSA_DEFAULT_VIEWER_OPTION, $viewer, false );
		wp_send_json_success( array( 'viewer' => $viewer ) );
	}

	private function render_controls_style_setting_section() {
		$styles = array( 'classic' => __( 'Original controls.', 'janzeman-shared-albums-for-google-photos' ), 'soft' => __( 'Rounded controls with a subtle background.', 'janzeman-shared-albums-for-google-photos' ), 'circular' => __( 'Round controls with a subtle background.', 'janzeman-shared-albums-for-google-photos' ), 'outline' => __( 'Lightweight controls with a defined outline.', 'janzeman-shared-albums-for-google-photos' ) );
		$selected = jzsa_get_default_controls_style();
		?>
		<div id="jzsa-controls-style-settings" class="jzsa-section jzsa-controls-style-settings"><h2><?php esc_html_e( 'Default Controls Style', 'janzeman-shared-albums-for-google-photos' ); ?></h2><div class="jzsa-default-viewer-setting"><p><?php echo wp_kses_post( __( 'Choose the default style for gallery controls. A <code>controls-style</code> value in a shortcode overrides this setting.', 'janzeman-shared-albums-for-google-photos' ) ); ?></p><fieldset class="jzsa-controls-style-options"><legend class="screen-reader-text"><?php esc_html_e( 'Default Controls Style', 'janzeman-shared-albums-for-google-photos' ); ?></legend>
		<?php foreach ( $styles as $style => $description ) : ?>
			<label class="jzsa-controls-style-card"><input type="radio" name="jzsa-controls-style" value="<?php echo esc_attr( $style ); ?>" <?php checked( $style, $selected ); ?>><span class="jzsa-controls-style-preview jzsa-controls-style-preview--<?php echo esc_attr( $style ); ?>" aria-hidden="true"><i></i></span><strong><?php echo esc_html( ucfirst( $style ) ); ?></strong><span><?php echo esc_html( $description ); ?></span></label>
		<?php endforeach; ?>
		</fieldset><p><?php esc_html_e( 'Existing installations, including those from before December 2026, keep Classic unless you change this setting. New installations start with Outline. If a cached page keeps showing the previous appearance, clear that page or CDN cache.', 'janzeman-shared-albums-for-google-photos' ); ?></p><p><span id="jzsa-controls-style-status" aria-live="polite"></span></p><?php $this->render_settings_gallery_preview(); ?></div></div>
		<?php
	}

	private function render_settings_gallery_preview() {
		$links = self::get_sample_links( jzsa_get_primary_source() );
		$link = reset( $links );
		$shortcode = '[jzsa-album link="' . $link . '" mode="slider" width="360" height="240" limit="6" corner-radius="12" info-top="Sample photo"]';
		?>
		<div class="jzsa-settings-gallery-preview" data-shortcode="<?php echo esc_attr( $shortcode ); ?>">
			<?php // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Rendered by the plugin shortcode. ?>
			<?php echo do_shortcode( $shortcode ); ?>
		</div>
		<?php
	}

	public function handle_set_controls_style() {
		$this->verify_shortcode_tool_request( 'jzsa_set_controls_style' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified above.
		$style = isset( $_POST['style'] ) && is_string( $_POST['style'] ) ? sanitize_key( wp_unslash( $_POST['style'] ) ) : '';
		if ( ! in_array( $style, array( 'classic', 'soft', 'circular', 'outline' ), true ) ) {
			wp_send_json_error( __( 'Invalid controls style.', 'janzeman-shared-albums-for-google-photos' ), 400 );
		}
		update_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, $style, false );
		wp_send_json_success( array( 'style' => $style ) );
	}

	public function handle_set_admin_access() {
		// Only site administrators may change who can open the plugin pages, so an
		// Editor cannot lock others out or reopen access an Administrator closed.
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( __( 'Insufficient permissions', 'janzeman-shared-albums-for-google-photos' ), 403 );
		}
		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		if ( ! wp_verify_nonce( $nonce, 'jzsa_set_admin_access' ) ) {
			wp_send_json_error( __( 'Invalid nonce', 'janzeman-shared-albums-for-google-photos' ), 403 );
		}
		$access = isset( $_POST['access'] ) ? sanitize_key( wp_unslash( $_POST['access'] ) ) : '';
		if ( ! in_array( $access, array( 'editors', 'administrators' ), true ) ) {
			wp_send_json_error( __( 'Invalid access setting.', 'janzeman-shared-albums-for-google-photos' ), 400 );
		}
		update_option( JZSA_ADMIN_ACCESS_OPTION, $access, false );
		wp_send_json_success( array( 'access' => $access ) );
	}

	private function verify_shortcode_tool_request( $action ) {
		if ( ! current_user_can( jzsa_get_admin_capability() ) ) {
			wp_send_json_error( __( 'Insufficient permissions', 'janzeman-shared-albums-for-google-photos' ), 403 );
		}
		$nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
		if ( ! wp_verify_nonce( $nonce, $action ) ) {
			wp_send_json_error( __( 'Invalid nonce', 'janzeman-shared-albums-for-google-photos' ), 403 );
		}
	}
}
