<?php
/**
 * Plugin activation and version migration lifecycle.
 *
 * @package JZSA_Shared_Albums
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Initialize versioned options and clear stale caches once per upgrade.
 */
function jzsa_maybe_run_version_migration() {
	$stored_version = get_option( JZSA_VERSION_OPTION, '' );
	$default_viewer = get_option( JZSA_DEFAULT_VIEWER_OPTION, '' );
	jzsa_initialize_controls_style( false, $stored_version, $default_viewer );
	$is_upgrade     = JZSA_Shortcode_Tools::is_legacy_upgrade( $stored_version, JZSA_VIEWER_MIGRATION_CUTOFF_VERSION );

	if ( ! in_array( $default_viewer, array( 'lightbox', 'fullscreen' ), true ) ) {
		$initial_default = JZSA_Shortcode_Tools::resolve_initial_default_viewer(
			$stored_version,
			$default_viewer,
			JZSA_VIEWER_MIGRATION_CUTOFF_VERSION
		);
		update_option( JZSA_DEFAULT_VIEWER_OPTION, $initial_default, false );
	}

	if ( JZSA_VERSION === $stored_version ) {
		return;
	}

	// Album data may have changed shape between versions; stored thumbnail files
	// have not, so they stay (deleting them would slow every gallery after each update).
	jzsa_clear_album_data();

	if ( $is_upgrade ) {
		update_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION, '1', false );
	}
	jzsa_maybe_flag_cache_moved_notice( $stored_version, false );

	if ( '' === $stored_version ) {
		add_option( JZSA_VERSION_OPTION, JZSA_VERSION, '', false );
		return;
	}

	update_option( JZSA_VERSION_OPTION, JZSA_VERSION, false );
}
add_action( 'plugins_loaded', 'jzsa_maybe_run_version_migration' );

/**
 * Remember that the Guide should point to the Plugin Cache section, which
 * moved from the Guide to Settings in 3.0.23. Only sites upgraded from an
 * older version see that pointer; new installs never do.
 *
 * @param string $stored_version   Previously stored plugin version.
 * @param bool   $fresh_activation Whether this runs from the activation hook.
 */
function jzsa_maybe_flag_cache_moved_notice( $stored_version, $fresh_activation ) {
	if ( JZSA_Shortcode_Tools::is_legacy_upgrade( $stored_version, JZSA_CACHE_MOVED_CUTOFF_VERSION, $fresh_activation ) ) {
		update_option( JZSA_CACHE_MOVED_NOTICE_OPTION, '1', false );
	}
}

/**
 * Initialize activation state without overwriting an existing viewer choice.
 */
function jzsa_activate( $network_wide = false ) {
	jzsa_clear_album_data();
	$stored_version = get_option( JZSA_VERSION_OPTION, '' );
	$default_viewer = get_option( JZSA_DEFAULT_VIEWER_OPTION, '' );
	if ( $network_wide && is_multisite() && function_exists( 'get_sites' ) && function_exists( 'switch_to_blog' ) ) {
		$original_blog_id = get_current_blog_id();
		$site_ids         = get_sites( array( 'fields' => 'ids', 'number' => 0 ) );
		foreach ( $site_ids as $site_id ) {
			switch_to_blog( (int) $site_id );
			jzsa_initialize_controls_style( true, get_option( JZSA_VERSION_OPTION, '' ), get_option( JZSA_DEFAULT_VIEWER_OPTION, '' ) );
			restore_current_blog();
		}
		if ( $original_blog_id !== get_current_blog_id() ) {
			switch_to_blog( $original_blog_id );
		}
	} else {
		jzsa_initialize_controls_style( true, $stored_version, $default_viewer );
	}

	// The existing migration below remains site-scoped, matching its historical behavior.
	$is_upgrade     = JZSA_Shortcode_Tools::is_legacy_upgrade( $stored_version, JZSA_VIEWER_MIGRATION_CUTOFF_VERSION, true );

	if ( ! in_array( $default_viewer, array( 'lightbox', 'fullscreen' ), true ) ) {
		update_option(
			JZSA_DEFAULT_VIEWER_OPTION,
			JZSA_Shortcode_Tools::resolve_initial_default_viewer( $stored_version, $default_viewer, JZSA_VIEWER_MIGRATION_CUTOFF_VERSION, true ),
			false
		);
	}
	if ( $is_upgrade ) {
		update_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION, '1', false );
	}
	jzsa_maybe_flag_cache_moved_notice( $stored_version, true );
	update_option( JZSA_VERSION_OPTION, JZSA_VERSION, false );

	if ( class_exists( 'JZSA_Community' ) ) {
		JZSA_Community::ensure_install_secret();
	}

	set_transient( 'jzsa_activation_redirect', true, 30 );
}

function jzsa_initialize_controls_style( $fresh_activation, $stored_version, $stored_viewer ) {
	$missing = '__jzsa_controls_style_missing__';
	$current = get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, $missing );
	if ( in_array( $current, array( 'classic', 'soft', 'circular', 'outline' ), true ) ) {
		return;
	}
	$has_history = '' !== (string) $stored_version
		|| in_array( $stored_viewer, array( 'lightbox', 'fullscreen' ), true )
		|| get_option( JZSA_DEFAULT_VIEWER_OPTION, $missing ) !== $missing
		|| get_option( JZSA_PRIMARY_SOURCE_OPTION, $missing ) !== $missing
		|| get_option( JZSA_SAMPLE_LINKS_OPTION, $missing ) !== $missing
		|| get_option( JZSA_ADMIN_ACCESS_OPTION, $missing ) !== $missing
		|| get_option( 'jzsa_thumbnail_files', $missing ) !== $missing
		|| get_option( 'jzsa_thumbnail_files_limit_mb', $missing ) !== $missing;
	$style = $fresh_activation && ! $has_history ? 'outline' : 'classic';
	if ( $missing === $current ) {
		add_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, $style, '', false );
	} else {
		// Recheck before repairing an invalid value so a concurrently saved choice wins.
		$latest = get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, $missing );
		if ( ! in_array( $latest, array( 'classic', 'soft', 'circular', 'outline' ), true ) ) {
			update_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, 'classic', false );
		}
	}
}

/** Initialize a network-active plugin's style default only for a newly created site. */
function jzsa_initialize_controls_style_for_new_site( $new_site ) {
	if ( ! is_multisite() || ! function_exists( 'switch_to_blog' ) || ! function_exists( 'restore_current_blog' ) ) {
		return;
	}
	$site_id = is_object( $new_site ) && isset( $new_site->blog_id ) ? (int) $new_site->blog_id : 0;
	if ( $site_id < 1 ) {
		return;
	}
	// The plugin may be active only on the site that runs this request; the new site
	// then gets its options when someone activates the plugin there.
	if ( ! function_exists( 'is_plugin_active_for_network' ) ) {
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
	}
	if ( ! is_plugin_active_for_network( plugin_basename( JZSA_PLUGIN_FILE ) ) ) {
		return;
	}
	switch_to_blog( $site_id );
	jzsa_initialize_controls_style( true, get_option( JZSA_VERSION_OPTION, '' ), get_option( JZSA_DEFAULT_VIEWER_OPTION, '' ) );
	restore_current_blog();
}
add_action( 'wp_initialize_site', 'jzsa_initialize_controls_style_for_new_site', 20, 1 );
register_activation_hook( JZSA_PLUGIN_FILE, 'jzsa_activate' );
