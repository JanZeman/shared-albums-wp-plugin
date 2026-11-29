<?php
/**
 * Tests for the guard that keeps the jzsa_admin_capability filter from
 * locking everyone out of the plugin admin pages.
 */

use PHPUnit\Framework\TestCase;

class AdminCapabilityGuardTest extends TestCase {

	private function roles(): array {
		return array(
			'administrator' => array( 'capabilities' => array( 'manage_options' => true, 'edit_pages' => true ) ),
			'editor'        => array( 'capabilities' => array( 'edit_pages' => true ) ),
			'photographer'  => array( 'capabilities' => array( 'manage_shared_albums' => true ) ),
		);
	}

	public function test_capability_nobody_has_falls_back_to_administrators(): void {
		$roles = $this->roles();
		unset( $roles['photographer'] );

		$this->assertSame(
			'manage_options',
			JZSA_Admin_Pages::resolve_admin_capability( 'manage_shared_albums', 'edit_pages', $roles, false )
		);
	}

	public function test_capability_granted_to_a_role_is_kept(): void {
		$this->assertSame(
			'manage_shared_albums',
			JZSA_Admin_Pages::resolve_admin_capability( 'manage_shared_albums', 'edit_pages', $this->roles(), false )
		);
	}

	public function test_capability_granted_to_the_current_user_only_is_kept(): void {
		$this->assertSame(
			'manage_shared_albums',
			JZSA_Admin_Pages::resolve_admin_capability( 'manage_shared_albums', 'edit_pages', array(), true )
		);
	}

	public function test_role_with_capability_set_to_false_does_not_count(): void {
		$roles = array( 'photographer' => array( 'capabilities' => array( 'manage_shared_albums' => false ) ) );

		$this->assertSame(
			'manage_options',
			JZSA_Admin_Pages::resolve_admin_capability( 'manage_shared_albums', 'edit_pages', $roles, false )
		);
	}

	public function test_empty_or_invalid_filter_result_uses_the_access_setting(): void {
		$this->assertSame( 'edit_pages', JZSA_Admin_Pages::resolve_admin_capability( '', 'edit_pages', $this->roles(), false ) );
		$this->assertSame( 'manage_options', JZSA_Admin_Pages::resolve_admin_capability( null, 'manage_options', $this->roles(), false ) );
	}
}
