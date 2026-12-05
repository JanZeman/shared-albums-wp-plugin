<?php
/**
 * Tests for the {token} syntax of open, download and activity values:
 * settings are written as tokens anywhere in the value, other braces such
 * as {source} or {item} stay in the tooltip text, and when the whole value
 * is a single setting word the braces may be left out.
 */

use PHPUnit\Framework\TestCase;

class SettingTokensTest extends TestCase {

	private function open( $value ) {
		return JZSA_Shared_Albums::parse_open_download_value( 'open', $value );
	}

	private function download( $value ) {
		return JZSA_Shared_Albums::parse_open_download_value( 'download', $value );
	}

	private function activity( $value ) {
		return JZSA_Shared_Albums::parse_activity_value( $value );
	}

	public function test_bare_open_words(): void {
		$this->assertSame( array( 'target' => 'album', 'visibility' => '', 'tooltip' => '' ), $this->open( 'album' ) );
		$this->assertSame( 'item', $this->open( 'this' )['target'] );
		$this->assertSame( 'item', $this->open( ' This ' )['target'] );
		$this->assertSame( 'album', $this->open( 'true' )['target'] );
		$this->assertSame( 'none', $this->open( 'false' )['target'] );
		$this->assertSame( 'none', $this->open( 'none' )['target'] );
	}

	public function test_bare_download_words(): void {
		$this->assertSame( 'item', $this->download( 'this' )['target'] );
		$this->assertSame( 'item', $this->download( 'true' )['target'] );
		$this->assertSame( 'none', $this->download( 'false' )['target'] );
		$this->assertNull( $this->download( 'album' ) );
	}

	public function test_item_and_photo_are_no_targets(): void {
		// {item} is the placeholder of the item number, so it is no setting.
		$this->assertNull( $this->open( 'item' ) );
		$this->assertNull( $this->open( '{item}' ) );
		$this->assertNull( $this->open( 'photo' ) );
		$this->assertNull( $this->download( 'item' ) );
		$this->assertNull( $this->download( 'photo' ) );
	}

	public function test_open_tokens_with_tooltip(): void {
		$this->assertSame(
			array( 'target' => 'item', 'visibility' => 'always', 'tooltip' => 'View comments in {source}' ),
			$this->open( '{this}{always}View comments in {source}' )
		);
		$this->assertSame(
			array( 'target' => 'album', 'visibility' => 'hover', 'tooltip' => 'Whole album' ),
			$this->open( 'Whole album {hover}{album}' )
		);
		$this->assertSame( 'item', $this->open( '{ THIS }' )['target'] );
		$this->assertSame( '', $this->open( '{this}' )['tooltip'] );
		$this->assertSame( 'Open {open-icon} here', $this->open( '{this}Open {open-icon} here' )['tooltip'] );
	}

	public function test_item_placeholder_stays_in_the_tooltip(): void {
		$this->assertSame(
			array( 'target' => 'item', 'visibility' => '', 'tooltip' => 'Photo {item} of {items} in {source}' ),
			$this->open( '{this}Photo {item} of {items} in {source}' )
		);
	}

	public function test_download_tokens_with_tooltip(): void {
		$this->assertSame(
			array( 'target' => 'item', 'visibility' => 'always', 'tooltip' => 'Save in full size' ),
			$this->download( '{this}{always}Save in full size' )
		);
		$this->assertNull( $this->download( '{album}' ) );
	}

	public function test_invalid_open_values(): void {
		$this->assertNull( $this->open( '' ) );
		$this->assertNull( $this->open( 'this always' ) );
		$this->assertNull( $this->open( 'this: View comments' ) );
		$this->assertNull( $this->open( 'View comments' ) );
		$this->assertNull( $this->open( 'always' ) );
		$this->assertNull( $this->open( '{always}View comments' ) );
		$this->assertNull( $this->open( '{this}{album}' ) );
		$this->assertNull( $this->open( '{this}{always}{hover}' ) );
		$this->assertNull( $this->open( '{source}' ) );
	}

	public function test_tooltip_is_sanitized(): void {
		$this->assertSame( 'Hi there', $this->open( '{this}<b>Hi</b> there' )['tooltip'] );
	}

	public function test_bare_activity_words(): void {
		$this->assertSame(
			array( 'place' => 'bottom-left', 'show' => 'counts', 'which' => 'all', 'visibility' => 'always', 'tooltip' => '' ),
			$this->activity( 'true' )
		);
		$this->assertNull( $this->activity( 'none' ) );
		$this->assertNull( $this->activity( 'false' ) );
		$this->assertNull( $this->activity( '' ) );
	}

	public function test_any_single_activity_word_works_without_braces(): void {
		foreach ( JZSA_Shared_Albums::ACTIVITY_WORDS as $group => $words ) {
			foreach ( $words as $word ) {
				$this->assertSame( $word, $this->activity( $word )[ $group ], $word );
				$this->assertSame( $word, $this->activity( ' ' . strtoupper( $word ) . ' ' )[ $group ], $word );
			}
		}
		$this->assertEquals( $this->activity( '{caption-start}' ), $this->activity( 'caption-start' ) );
	}

	public function test_activity_tokens_in_any_order(): void {
		$expected = array( 'place' => 'caption-start', 'show' => 'icon', 'which' => 'active', 'visibility' => 'hover', 'tooltip' => 'Join in' );
		$this->assertEquals( $expected, $this->activity( '{caption-start}{icon}{active}{hover}Join in' ) );
		$this->assertEquals( $expected, $this->activity( 'Join in{hover}{active}{icon}{caption-start}' ) );
		$this->assertSame( 'top-right', $this->activity( '{top-right}' )['place'] );
		$this->assertSame( 'bottom-left', $this->activity( '{true}' )['place'] );
		$this->assertSame( 'Talk in {source}', $this->activity( '{true}Talk in {source}' )['tooltip'] );
	}

	public function test_every_activity_word_is_accepted(): void {
		foreach ( JZSA_Shared_Albums::ACTIVITY_WORDS as $group => $words ) {
			foreach ( $words as $word ) {
				$this->assertSame( $word, $this->activity( '{' . $word . '}' )[ $group ], $word );
			}
		}
	}

	public function test_invalid_activity_values(): void {
		// Two words or a word with text need braces.
		$this->assertNull( $this->activity( 'caption-start active' ) );
		$this->assertNull( $this->activity( 'caption-start Join in' ) );
		$this->assertNull( $this->activity( 'top: tooltip' ) );
		$this->assertNull( $this->activity( '{top}{bottom}' ) );
		$this->assertNull( $this->activity( '{icon}{counts}' ) );
		$this->assertNull( $this->activity( '{none}' ) );
		$this->assertNull( $this->activity( '{top}{none}' ) );
		$this->assertNull( $this->activity( 'Just text' ) );
	}

	public function test_activity_validity_tells_off_from_invalid(): void {
		foreach ( array( '', 'none', 'false', '{none}', 'NONE', 'true', 'caption-start', '{top}{active}Join' ) as $valid ) {
			$this->assertTrue( JZSA_Shared_Albums::is_valid_activity_value( $valid ), $valid );
		}
		foreach ( array( 'caption-start active', '{top}{bottom}', '{top}{none}', 'Just text', 'item' ) as $invalid ) {
			$this->assertFalse( JZSA_Shared_Albums::is_valid_activity_value( $invalid ), $invalid );
		}
	}

	public function test_unknown_braces_stay_text(): void {
		$split = JZSA_Shared_Albums::split_setting_tokens( '{this} {date} at {source}', array( 'this' ) );
		$this->assertSame( array( 'this' ), $split['words'] );
		$this->assertSame( '{date} at {source}', $split['text'] );
	}
}
