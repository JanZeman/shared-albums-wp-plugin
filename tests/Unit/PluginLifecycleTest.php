<?php

declare( strict_types=1 );

use PHPUnit\Framework\TestCase;

class PluginLifecycleTest extends TestCase {

	protected function setUp(): void {
		$GLOBALS['jzsa_test_options']           = array();
		$GLOBALS['jzsa_test_transients']        = array();
		$GLOBALS['jzsa_test_clear_cache_calls'] = array();
	}

	public function test_fresh_activation_initializes_lightbox_without_migration_notice(): void {
		jzsa_activate();

		$this->assertSame( 'lightbox', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
		$this->assertSame( 'outline', get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );
		$this->assertSame( JZSA_VERSION, get_option( JZSA_VERSION_OPTION ) );
		$this->assertFalse( get_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION, false ) );
		$this->assertTrue( get_transient( 'jzsa_activation_redirect' ) );
	}

	public function test_activation_from_legacy_version_initializes_fullscreen_and_notice(): void {
		update_option( JZSA_VERSION_OPTION, '2.3.7' );

		jzsa_activate();

		$this->assertSame( 'fullscreen', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
		$this->assertSame( JZSA_VERSION, get_option( JZSA_VERSION_OPTION ) );
		$this->assertSame( '1', get_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION ) );
	}

	public function test_active_pre_2_1_install_without_stored_version_is_treated_as_legacy(): void {
		jzsa_maybe_run_version_migration();

		$this->assertSame( 'fullscreen', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
		$this->assertSame( JZSA_VERSION, get_option( JZSA_VERSION_OPTION ) );
		$this->assertSame( '1', get_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION ) );
	}

	public function test_normal_upgrade_preserves_an_existing_viewer_choice(): void {
		update_option( JZSA_VERSION_OPTION, '2.3.7' );
		update_option( JZSA_DEFAULT_VIEWER_OPTION, 'lightbox' );

		jzsa_maybe_run_version_migration();

		$this->assertSame( 'lightbox', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
		$this->assertSame( '1', get_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION ) );
	}

	public function test_reactivation_preserves_an_existing_viewer_choice(): void {
		update_option( JZSA_VERSION_OPTION, JZSA_VERSION );
		update_option( JZSA_DEFAULT_VIEWER_OPTION, 'fullscreen' );

		jzsa_activate();

		$this->assertSame( 'fullscreen', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
		$this->assertFalse( get_option( JZSA_VIEWER_MIGRATION_NOTICE_OPTION, false ) );
	}

	public function test_version_migration_is_idempotent(): void {
		update_option( JZSA_VERSION_OPTION, '2.3.7' );

		jzsa_maybe_run_version_migration();
		$cache_calls = $GLOBALS['jzsa_test_clear_cache_calls'];
		jzsa_maybe_run_version_migration();

		$this->assertSame( $cache_calls, $GLOBALS['jzsa_test_clear_cache_calls'] );
		$this->assertSame( 'fullscreen', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
		$this->assertSame( JZSA_VERSION, get_option( JZSA_VERSION_OPTION ) );
	}

	#[PHPUnit\Framework\Attributes\RunInSeparateProcess]
	public function test_new_network_site_gets_a_style_only_from_a_network_active_plugin(): void {
		eval(
			'function is_multisite() { return true; }
			function switch_to_blog( $id ) { $GLOBALS["jzsa_test_switched"][] = $id; }
			function restore_current_blog() {}
			function plugin_basename( $file ) { return basename( $file ); }
			function is_plugin_active_for_network( $plugin ) { return $GLOBALS["jzsa_test_network_active"]; }'
		);
		$GLOBALS['jzsa_test_switched'] = array();

		$GLOBALS['jzsa_test_network_active'] = false;
		jzsa_initialize_controls_style_for_new_site( (object) array( 'blog_id' => '7' ) );
		$this->assertSame( array(), $GLOBALS['jzsa_test_switched'] );
		$this->assertFalse( get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, false ) );

		$GLOBALS['jzsa_test_network_active'] = true;
		jzsa_initialize_controls_style_for_new_site( (object) array( 'blog_id' => '7' ) );
		$this->assertSame( array( 7 ), $GLOBALS['jzsa_test_switched'] );
		$this->assertSame( 'outline', get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );
	}

	public function test_controls_style_keeps_classic_for_legacy_and_ambiguous_installs(): void {
		update_option( JZSA_VERSION_OPTION, '3.0.32' );
		jzsa_maybe_run_version_migration();
		$this->assertSame( 'classic', get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );

		$GLOBALS['jzsa_test_options'] = array( JZSA_PRIMARY_SOURCE_OPTION => 'icloud' );
		jzsa_activate();
		$this->assertSame( 'classic', get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );
	}

	public function test_controls_style_choices_survive_upgrade_and_reactivation(): void {
		foreach ( array( 'classic', 'soft', 'circular', 'outline' ) as $style ) {
			$GLOBALS['jzsa_test_options'] = array(
				JZSA_VERSION_OPTION               => '3.0.32',
				JZSA_DEFAULT_CONTROLS_STYLE_OPTION => $style,
			);
			jzsa_maybe_run_version_migration();
			jzsa_activate();
			$this->assertSame( $style, get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );
		}
	}

	public function test_missing_controls_style_during_same_version_startup_defaults_to_classic(): void {
		update_option( JZSA_VERSION_OPTION, JZSA_VERSION );
		jzsa_maybe_run_version_migration();
		$this->assertSame( 'classic', get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );
	}

	public function test_invalid_controls_style_repairs_to_classic(): void {
		update_option( JZSA_VERSION_OPTION, '3.0.32' );
		update_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION, 'neon' );
		jzsa_maybe_run_version_migration();
		$this->assertSame( 'classic', get_option( JZSA_DEFAULT_CONTROLS_STYLE_OPTION ) );
	}

	public function test_invalid_viewer_value_falls_back_according_to_installation_history(): void {
		update_option( JZSA_VERSION_OPTION, '2.3.7' );
		update_option( JZSA_DEFAULT_VIEWER_OPTION, 'invalid' );

		jzsa_maybe_run_version_migration();
		$this->assertSame( 'fullscreen', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );

		$GLOBALS['jzsa_test_options'] = array(
			JZSA_VERSION_OPTION        => JZSA_VERSION,
			JZSA_DEFAULT_VIEWER_OPTION => 'invalid',
		);
		jzsa_maybe_run_version_migration();

		$this->assertSame( 'lightbox', get_option( JZSA_DEFAULT_VIEWER_OPTION ) );
	}

	public function test_cache_moved_notice_is_flagged_only_for_sites_upgraded_from_before_3_0_23(): void {
		jzsa_activate();
		$this->assertFalse( get_option( JZSA_CACHE_MOVED_NOTICE_OPTION, false ), 'fresh install' );

		$GLOBALS['jzsa_test_options'] = array( JZSA_VERSION_OPTION => '3.0.20' );
		jzsa_maybe_run_version_migration();
		$this->assertSame( '1', get_option( JZSA_CACHE_MOVED_NOTICE_OPTION ), 'upgrade from 3.0.20' );

		$GLOBALS['jzsa_test_options'] = array( JZSA_VERSION_OPTION => '3.0.22' );
		jzsa_activate();
		$this->assertSame( '1', get_option( JZSA_CACHE_MOVED_NOTICE_OPTION ), 'reactivation after 3.0.22' );

		$GLOBALS['jzsa_test_options'] = array( JZSA_VERSION_OPTION => '3.0.23' );
		jzsa_maybe_run_version_migration();
		$this->assertFalse( get_option( JZSA_CACHE_MOVED_NOTICE_OPTION, false ), 'upgrade from 3.0.23' );

		$GLOBALS['jzsa_test_options'] = array( JZSA_VERSION_OPTION => '3.0.23' );
		jzsa_activate();
		$this->assertFalse( get_option( JZSA_CACHE_MOVED_NOTICE_OPTION, false ), 'reactivation on 3.0.23' );
	}

	public function test_updates_and_activation_keep_the_stored_thumbnail_files(): void {
		update_option( JZSA_VERSION_OPTION, '3.0.20' );
		jzsa_maybe_run_version_migration();
		jzsa_activate();

		$this->assertSame( array( 'album_data', 'album', 'photo_meta', 'album_data', 'album', 'photo_meta' ), $GLOBALS['jzsa_test_clear_cache_calls'] );
		$this->assertNotContains( 'all', $GLOBALS['jzsa_test_clear_cache_calls'] );
	}
}
