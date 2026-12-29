<?php
/**
 * Plugin Name: Shared Albums for Google Photos & Apple iCloud
 * Plugin URI: https://github.com/JanZeman/shared-albums-wp-plugin
 * Author URI: https://github.com/JanZeman
 * Description: Embed shared Google Photos and Apple iCloud albums in WordPress. No extra uploads. Update your album, not your website.
 * Version: 3.1.0
 * Requires at least: 5.5
 * Requires PHP: 7.0
 * Author: Jan Zeman
 * License: GPL v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: janzeman-shared-albums-for-google-photos
 * Domain Path: /languages
 *
 * @package JZSA_Shared_Albums
 */

/*
 * Compatibility: this main file must remain named
 * `janzeman-shared-albums-for-google-photos.php`. WordPress.org identifies the plugin by its
 * approved slug, which also determines its directory, directory page, SVN repository, and
 * text domain; WordPress.org expects the main file to match that slug. Renaming this file
 * would make the installed plugin filename diverge from its established directory identity.
 * This remains true if the plugin later supports photo sources beyond Google Photos: adding a
 * source does not change the approved WordPress.org slug or the filename required to match it.
 */

// Exit if accessed directly
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Define plugin constants
define( 'JZSA_VERSION', '3.1.0' );

// Community API URL. Local development can override this constant before the plugin loads:
// define( 'JZSA_COMMUNITY_API_URL', 'http://localhost:3000' );
if ( ! defined( 'JZSA_COMMUNITY_API_URL' ) ) {
	define( 'JZSA_COMMUNITY_API_URL', 'https://sa.janzeman.com' );
}

// Shared plugin-level read key. Sent by the WP admin proxy with every browse
// request so the community server can return preview_shortcode to all people
// browsing the Plugin page, regardless of whether they have
// personally connected to the community.
if ( ! defined( 'JZSA_COMMUNITY_PLUGIN_READ_KEY' ) ) {
	define( 'JZSA_COMMUNITY_PLUGIN_READ_KEY', 'bbeacfbe4c938d8216231bb5029ed18808eeecbc37d09a7b1503ba8bc7e7ead4' );
}

define( 'JZSA_PLUGIN_FILE', __FILE__ );
define( 'JZSA_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'JZSA_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'JZSA_VERSION_OPTION', 'jzsa_plugin_version' );
define( 'JZSA_DEFAULT_VIEWER_OPTION', 'jzsa_default_viewer' );
define( 'JZSA_DEFAULT_CONTROLS_STYLE_OPTION', 'jzsa_default_controls_style' );
define( 'JZSA_PRIMARY_SOURCE_OPTION', 'jzsa_primary_source' );
define( 'JZSA_SAMPLE_LINKS_OPTION', 'jzsa_sample_links' );
define( 'JZSA_VIEWER_MIGRATION_NOTICE_OPTION', 'jzsa_viewer_migration_notice' );
define( 'JZSA_ADMIN_ACCESS_OPTION', 'jzsa_admin_access' );
define( 'JZSA_VIEWER_MIGRATION_CUTOFF_VERSION', '2.4.0' );
define( 'JZSA_CACHE_MOVED_NOTICE_OPTION', 'jzsa_cache_moved_notice' );
define( 'JZSA_CACHE_MOVED_CUTOFF_VERSION', '3.0.23' );

/**
 * Get the capability required to access plugin admin pages and admin AJAX actions.
 *
 * Defaulting to edit_pages allows Administrators and Editors on standard
 * WordPress installs, while keeping Authors, Contributors, and Subscribers out.
 * The Access setting can limit it to manage_options (Administrators only).
 * The jzsa_admin_capability filter wins over both, unless it returns a
 * capability nobody has: then Administrators keep access (manage_options).
 *
 * @return string
 */
function jzsa_get_admin_capability() {
	$capability = 'administrators' === get_option( JZSA_ADMIN_ACCESS_OPTION, 'editors' ) ? 'manage_options' : 'edit_pages';

	$filtered = apply_filters( 'jzsa_admin_capability', $capability );
	if ( $filtered === $capability ) {
		return $capability;
	}

	return JZSA_Admin_Pages::resolve_admin_capability(
		$filtered,
		$capability,
		function_exists( 'wp_roles' ) ? wp_roles()->roles : array(),
		is_string( $filtered ) && '' !== $filtered && current_user_can( $filtered )
	);
}

/**
 * Return the site default used only by shortcodes without explicit viewer selection.
 *
 * @return string
 */
function jzsa_get_default_viewer() {
	$value = get_option( JZSA_DEFAULT_VIEWER_OPTION, 'lightbox' );

	return in_array( $value, array( 'lightbox', 'fullscreen' ), true ) ? $value : 'lightbox';
}

function jzsa_get_default_controls_style() {
	$value = get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, 'classic' );
	return in_array( $value, array( 'classic', 'soft', 'circular', 'outline' ), true ) ? $value : 'classic';
}

/**
 * Return the photo source the Guide samples use: "google" or "icloud".
 *
 * Shortcodes always use the album their own link points to; this only picks
 * which sample albums the admin pages show.
 *
 * @return string
 */
function jzsa_get_primary_source() {
	$value = get_option( JZSA_PRIMARY_SOURCE_OPTION, 'google' );

	return in_array( $value, array( 'google', 'icloud' ), true ) ? $value : 'google';
}

/**
 * Shared frontend UI strings used by PHP-rendered markup and JS-rendered markup.
 *
 * @return array<string,string>
 */
function jzsa_get_frontend_i18n_strings() {
	return array(
		'playPauseSpace'        => __( 'Play/Pause (Space)', 'janzeman-shared-albums-for-google-photos' ),
		'playPause'             => __( 'Play/Pause', 'janzeman-shared-albums-for-google-photos' ),
		'pauseSlideshow'        => __( 'Pause slideshow', 'janzeman-shared-albums-for-google-photos' ),
		'resumeSlideshow'       => __( 'Resume slideshow', 'janzeman-shared-albums-for-google-photos' ),
		'previousGalleryPage'   => __( 'Previous gallery page', 'janzeman-shared-albums-for-google-photos' ),
		'nextGalleryPage'       => __( 'Next gallery page', 'janzeman-shared-albums-for-google-photos' ),
		'openInGooglePhotos'    => __( 'Open in Google Photos', 'janzeman-shared-albums-for-google-photos' ),
		'openAlbumGooglePhotos' => __( 'Open album in Google Photos', 'janzeman-shared-albums-for-google-photos' ),
		'openInICloudPhotos'    => __( 'Open in iCloud Photos', 'janzeman-shared-albums-for-google-photos' ),
		'openAlbumICloudPhotos' => __( 'Open album in iCloud Photos', 'janzeman-shared-albums-for-google-photos' ),
		'openPhotoGooglePhotos' => __( 'Open photo in Google Photos', 'janzeman-shared-albums-for-google-photos' ),
		'openVideoGooglePhotos' => __( 'Open video in Google Photos', 'janzeman-shared-albums-for-google-photos' ),
		'videoLowConnectivity'    => __( 'Low connectivity', 'janzeman-shared-albums-for-google-photos' ),
		'videoTapToTryAgain'      => __( 'Tap to try again', 'janzeman-shared-albums-for-google-photos' ),
		'videoNoSeekGooglePhotos' => __( 'Seeking is not available for Google Photos videos', 'janzeman-shared-albums-for-google-photos' ),
		'openPhotoICloudPhotos' => __( 'Open photo in iCloud Photos', 'janzeman-shared-albums-for-google-photos' ),
		'openVideoICloudPhotos' => __( 'Open video in iCloud Photos', 'janzeman-shared-albums-for-google-photos' ),
		'activityGooglePhotos'  => __( 'View comments and reactions in Google Photos', 'janzeman-shared-albums-for-google-photos' ),
		'activityICloudPhotos'  => __( 'View comments and reactions in iCloud Photos', 'janzeman-shared-albums-for-google-photos' ),
		/* translators: %d: one-based media position. */
		'openMediaFullscreen'   => __( 'Open media %d in fullscreen', 'janzeman-shared-albums-for-google-photos' ),
		'downloadCurrentMedia'  => __( 'Download current media', 'janzeman-shared-albums-for-google-photos' ),
		/* translators: %d: one-based media position. */
		'downloadMedia'         => __( 'Download media %d', 'janzeman-shared-albums-for-google-photos' ),
		'largeDownloadWarning'  => __( 'This file is larger than the configured download warning threshold.', 'janzeman-shared-albums-for-google-photos' ),
		'openLightbox'          => __( 'Open in lightbox', 'janzeman-shared-albums-for-google-photos' ),
		/* translators: %d: one-based media position. */
		'openMediaLightbox'     => __( 'Open media %d in lightbox', 'janzeman-shared-albums-for-google-photos' ),
		'closeLightbox'         => __( 'Close', 'janzeman-shared-albums-for-google-photos' ),
		'lightboxDialogLabel'   => __( 'Photo viewer', 'janzeman-shared-albums-for-google-photos' ),
		'scrollForMore'         => __( 'Scroll for more', 'janzeman-shared-albums-for-google-photos' ),
	);
}

/**
 * Load plugin classes
 */
require_once JZSA_PLUGIN_DIR . 'includes/class-data-provider.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-icloud-provider.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-renderer.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-thumbnail-files.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-shortcode-tools.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-orchestrator.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-admin-pages.php';
require_once JZSA_PLUGIN_DIR . 'includes/class-community.php';
require_once JZSA_PLUGIN_DIR . 'includes/plugin-lifecycle.php';

/**
 * Clear album-level plugin-managed caches.
 *
 * This includes:
 * - album transients
 * - iCloud media URL maps
 * - comment and reaction counts (activity)
 * - stored album expiry options
 *
 * @return array<string,int>
 */
function jzsa_clear_album_caches() {
	global $wpdb;

	// Direct database queries are safe here as we are deleting only this plugin's own cache keys.
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
	$deleted_album_rows = (int) $wpdb->query(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE '_transient_jzsa_album_%' OR option_name LIKE '_transient_timeout_jzsa_album_%' OR option_name LIKE '_transient_jzsa_backup_album_%' OR option_name LIKE '_transient_timeout_jzsa_backup_album_%' OR option_name LIKE '_transient_jzsa_media_%' OR option_name LIKE '_transient_timeout_jzsa_media_%' OR option_name LIKE '_transient_jzsa_activity_%' OR option_name LIKE '_transient_timeout_jzsa_activity_%'"
	);

	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
	$deleted_expiry_rows = (int) $wpdb->query(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE 'jzsa_expiry_%'"
	);

	return array(
		'album_transient_rows'      => $deleted_album_rows,
		'photo_meta_transient_rows' => 0,
		'expiry_rows'               => $deleted_expiry_rows,
	);
}

/**
 * Clear per-photo metadata caches.
 *
 * @return array<string,int>
 */
function jzsa_clear_photo_meta_caches() {
	global $wpdb;

	// Direct database queries are safe here as we are deleting only this plugin's own cache keys.
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
	$deleted_photo_meta_rows = (int) $wpdb->query(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE '_transient_jzsa_photo_meta_%' OR option_name LIKE '_transient_timeout_jzsa_photo_meta_%'"
	);

	return array(
		'album_transient_rows'      => 0,
		'photo_meta_transient_rows' => $deleted_photo_meta_rows,
		'expiry_rows'               => 0,
	);
}

/**
 * Clear the album data kept in the database: album lists, iCloud URL maps,
 * expiry options and photo details (descriptions, camera info).
 *
 * @return array<string,int>
 */
function jzsa_clear_album_data() {
	$album_result = jzsa_clear_album_caches();
	$photo_result = jzsa_clear_photo_meta_caches();

	return array(
		'album_transient_rows'      => (int) $album_result['album_transient_rows'],
		'photo_meta_transient_rows' => (int) $photo_result['photo_meta_transient_rows'],
		'expiry_rows'               => (int) $album_result['expiry_rows'],
	);
}

/**
 * Clear all plugin-managed caches.
 *
 * This includes:
 * - album transients
 * - per-photo metadata transients
 * - stored album expiry options
 * - stored thumbnail files
 *
 * @return array<string,int>
 */
function jzsa_clear_all_plugin_caches() {
	JZSA_Thumbnail_Files::clear_all();

	return jzsa_clear_album_data();
}

/**
 * Contribute this plugin's data practices to the site's Privacy Policy draft
 * (Tools → Privacy → Policy in wp-admin). Site owners can then review and
 * incorporate the text when publishing their own privacy page.
 */
function jzsa_add_privacy_policy_content() {
	if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
		return;
	}

	$content  = '<h3>' . esc_html__( 'Core gallery feature', 'janzeman-shared-albums-for-google-photos' ) . '</h3>';
	// phpcs:ignore PluginCheck.CodeAnalysis.Offloading.OffloadedContent -- not loading anything: privacy policy text naming the hosts the plugin fetches album media from.
	$content .= '<p>' . esc_html__( 'The core gallery feature does not collect, store, or transmit any visitor data. It fetches publicly shared Google Photos albums from photos.google.com and image files from *.googleusercontent.com, or publicly shared iCloud albums from icloud.com and media files from *.icloud-content.com, and caches the result locally in WordPress transients. No personal information is involved.', 'janzeman-shared-albums-for-google-photos' ) . '</p>';
	$content .= '<p>' . esc_html__( 'While the Thumbnail files setting is on (the default), the small thumbnails of iCloud photos shown on the site are also stored as image files in wp-content/uploads/jzsa-thumbnails. They are deleted when the photo leaves the album, when the cache is cleared, when the setting is turned off, or when the plugin is deactivated.', 'janzeman-shared-albums-for-google-photos' ) . '</p>';

	$content .= '<h3>' . esc_html__( 'Community Directory (optional, opt-in)', 'janzeman-shared-albums-for-google-photos' ) . '</h3>';
	$content .= '<p>' . esc_html__( 'The Community Directory is entirely optional. Browsing community examples makes read-only requests to sa.janzeman.com. Account, publishing, and rating features are active only when an authorized WordPress user explicitly connects to the community.', 'janzeman-shared-albums-for-google-photos' ) . '</p>';

	$content .= '<ul>';
	$content .= '<li><strong>' . esc_html__( 'Email sign-in.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'When you sign in to the community, the email address you enter is sent to sa.janzeman.com so the community server can send a one-time confirmation link and identify your account. It is used only for sign-in and account-related messages, not newsletters or marketing.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Installation identity.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'The plugin also sends a one-way installation secret hash during account connection so the community server can authorize this WordPress site without storing the local secret itself.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Site verification.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'Your site home URL is transmitted during connection for verification purposes. The community server stores only a SHA-256 hash of the URL for abuse prevention (detecting multiple accounts from the same installation). The hash cannot be reversed.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Community profile.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'If you provide a community display name while connecting or later editing your community profile, it is stored by the community server and may be shown publicly with your shared entries. This field is optional and can be changed.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Published entry data.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'If you publish an entry, the following is stored on sa.janzeman.com: title, shortcode settings, the extracted Google Photos album link, optional description, optional tags, optional sample page URL, optional entry info, plugin version, and whether you submitted the page for future public site showcase consideration. You control all of this data.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Author display.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'Entries are shown under your community display name when one is set. Entry sample URLs are shown when provided. You can change or remove entry-specific values at any time.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Album-link masking.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'Public community responses replace the Google Photos URL in the shortcode with link="hidden-album-link". This shows that the album link is intentionally hidden. The real album link is retained by the community server so authenticated users can render a live preview. It is never shown in plain text on the public browse page.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Anonymous interaction signals.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'When a community entry is previewed, copied, or rated, an event may be recorded. The community server hashes the IP address it sees together with the current date (SHA-256) and never stores it in plain text. Because requests are proxied through WordPress, this is normally the WordPress server\'s IP, not a visitor\'s browser IP.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Star ratings.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'Ratings are stored linked to the user\'s identity hash, not to any directly personal data.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Account deletion.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'You can delete your community account at any time from the plugin admin page. Account deletion removes the stored identity hash, site hash, display name, and ratings you submitted. You can choose whether published entries are preserved as community examples or hidden at the same time.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'No tracking.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'The community server does not use cookies, analytics, or advertising.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '<li><strong>' . esc_html__( 'Questions or data requests.', 'janzeman-shared-albums-for-google-photos' ) . '</strong> ' . esc_html__( 'Email support@janzeman.com.', 'janzeman-shared-albums-for-google-photos' ) . '</li>';
	$content .= '</ul>';

	wp_add_privacy_policy_content(
		__( 'Shared Albums for Google Photos & Apple iCloud', 'janzeman-shared-albums-for-google-photos' ),
		wp_kses_post( $content )
	);
}
add_action( 'admin_init', 'jzsa_add_privacy_policy_content' );

/**
 * Initialize the plugin
 */
function jzsa_init_plugin() {
	// Initialize the main orchestrator with plugin file path
	new JZSA_Shared_Albums( JZSA_PLUGIN_FILE );
	new JZSA_Community();

	// Initialize admin pages (admin only).
	if ( is_admin() ) {
		new JZSA_Admin_Pages();
	}
}
add_action( 'init', 'jzsa_init_plugin' );

/**
 * Redirect to the Guide page after activation.
 */
function jzsa_activation_redirect() {
	// Only do this once after activation
	if ( get_transient( 'jzsa_activation_redirect' ) ) {
		delete_transient( 'jzsa_activation_redirect' );

		// Don't redirect if activating multiple plugins at once
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- WordPress core parameter, read-only check
		if ( isset( $_GET['activate-multi'] ) ) {
			return;
		}

		// Redirect to the canonical Guide page.
		wp_safe_redirect( JZSA_Admin_Pages::get_guide_page_url() );
		exit;
	}
}
add_action( 'admin_init', 'jzsa_activation_redirect' );

/**
 * Add plugin quick links to the plugin listing page.
 *
 * @param array $links Existing plugin action links
 * @return array Modified plugin action links
 */
function jzsa_add_plugin_action_links( $links ) {
	return JZSA_Admin_Pages::add_plugin_action_links( $links );
}
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), 'jzsa_add_plugin_action_links' );

/**
 * Deactivation hook
 */
function jzsa_deactivate() {
	// Clear all plugin transients on deactivation.
	jzsa_clear_all_plugin_caches();
	// Also remove the empty thumbnail folder and scheduled thumbnail downloads.
	JZSA_Thumbnail_Files::deactivate();
}
register_deactivation_hook( __FILE__, 'jzsa_deactivate' );
