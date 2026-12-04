<?php
/**
 * Tests for the {token} syntax of open, download and activity values:
 * settings are written as tokens anywhere in the value, other braces such
 * as {source} stay in the tooltip text, and a bare single word still works.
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

	public function test_bare_open_words_keep_working(): void {
		$this->assertSame( array( 'target' => 'album', 'visibility' => '', 'tooltip' => '' ), $this->open( 'album' ) );
		$this->assertSame( 'item', $this->open( 'item' )['target'] );
		$this->assertSame( 'item', $this->open( 'photo' )['target'] );
		$this->assertSame( 'item', $this->open( ' Item ' )['target'] );
		$this->assertSame( 'album', $this->open( 'true' )['target'] );
		$this->assertSame( 'none', $this->open( 'false' )['target'] );
		$this->assertSame( 'none', $this->open( 'none' )['target'] );
	}

	public function test_bare_download_words_keep_working(): void {
		$this->assertSame( 'item', $this->download( 'item' )['target'] );
		$this->assertSame( 'item', $this->download( 'true' )['target'] );
		$this->assertSame( 'item', $this->download( 'photo' )['target'] );
		$this->assertSame( 'none', $this->download( 'false' )['target'] );
		$this->assertNull( $this->download( 'album' ) );
	}

	public function test_open_tokens_with_tooltip(): void {
		$this->assertSame(
			array( 'target' => 'item', 'visibility' => 'always', 'tooltip' => 'View comments in {source}' ),
			$this->open( '{item}{always}View comments in {source}' )
		);
		$this->assertSame(
			array( 'target' => 'album', 'visibility' => 'hover', 'tooltip' => 'Whole album' ),
			$this->open( 'Whole album {hover}{album}' )
		);
		$this->assertSame( 'item', $this->open( '{ ITEM }' )['target'] );
		$this->assertSame( '', $this->open( '{item}' )['tooltip'] );
		$this->assertSame( 'Open {open-icon} here', $this->open( '{item}Open {open-icon} here' )['tooltip'] );
	}

	public function test_download_tokens_with_tooltip(): void {
		$this->assertSame(
			array( 'target' => 'item', 'visibility' => 'always', 'tooltip' => 'Save in full size' ),
			$this->download( '{item}{always}Save in full size' )
		);
		$this->assertNull( $this->download( '{album}' ) );
	}

	public function test_invalid_open_values(): void {
		$this->assertNull( $this->open( '' ) );
		$this->assertNull( $this->open( 'item always' ) );
		$this->assertNull( $this->open( 'item: View comments' ) );
		$this->assertNull( $this->open( 'View comments' ) );
		$this->assertNull( $this->open( '{always}View comments' ) );
		$this->assertNull( $this->open( '{item}{album}' ) );
		$this->assertNull( $this->open( '{item}{always}{hover}' ) );
		$this->assertNull( $this->open( '{source}' ) );
	}

	public function test_tooltip_is_sanitized(): void {
		$this->assertSame( 'Hi there', $this->open( '{item}<b>Hi</b> there' )['tooltip'] );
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
		$this->assertNull( $this->activity( 'caption-start' ) );
		$this->assertNull( $this->activity( 'caption-start active' ) );
		$this->assertNull( $this->activity( 'top: tooltip' ) );
		$this->assertNull( $this->activity( '{top}{bottom}' ) );
		$this->assertNull( $this->activity( '{icon}{counts}' ) );
		$this->assertNull( $this->activity( '{none}' ) );
		$this->assertNull( $this->activity( '{top}{none}' ) );
		$this->assertNull( $this->activity( 'Just text' ) );
	}

	public function test_unknown_braces_stay_text(): void {
		$split = JZSA_Shared_Albums::split_setting_tokens( '{item} {date} at {source}', array( 'item' ), array() );
		$this->assertSame( array( 'item' ), $split['words'] );
		$this->assertSame( '{date} at {source}', $split['text'] );
	}
}
