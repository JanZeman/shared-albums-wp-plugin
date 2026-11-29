<?php
// Loaded only by tests that run in their own process, so the real fallback stays in use elsewhere.

namespace WpOrg\Requests {
	if ( ! class_exists( Requests::class ) ) {
		/** Stand-in that records parallel downloads. */
		class Requests {
			public static $calls = 0;
			public static function request_multiple( $requests, $options = array() ) {
				++self::$calls;
				$responses = array();
				foreach ( $requests as $name => $request ) {
					$responses[ $name ] = (object) array(
						'success'     => true,
						'status_code' => 200,
						'body'        => "\xFF\xD8\xFFparallel",
					);
				}
				return $responses;
			}
		}
	}
}
