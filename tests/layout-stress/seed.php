<?php
/** Test-only CLI fixture installer. Never run on a production WordPress DB. */
if ( PHP_SAPI !== 'cli' ) { http_response_code(404); exit; }
if ( getenv( 'JZSA_LAYOUT_STRESS_ALLOW_FIXTURES' ) !== '1' ) {
    fwrite( STDERR, "Use only a disposable local WP database; explicit opt-in required.\n" ); exit( 1 );
}
$input = json_decode( stream_get_contents( STDIN ), true );
if ( ! is_array( $input ) || empty( $input['run_token'] ) || ! preg_match( '/^[a-f0-9]{32}$/D', $input['run_token'] ) ) { throw new RuntimeException( 'Invalid stress run token' ); }
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['HTTP_HOST'] = 'localhost';
$_SERVER['REQUEST_URI'] = '/';
require rtrim( getenv('WP_ROOT') ?: '/var/www/html', '/' ) . '/wp-load.php';
$lock_option = 'jzsa_layout_stress_active_run';
$lock        = get_option( $lock_option, false );

if ( isset( $input['action'] ) && 'release' === $input['action'] ) {
    if ( ! is_array( $lock ) || ! isset( $lock['token'] ) || ! hash_equals( (string) $lock['token'], $input['run_token'] ) ) {
        throw new RuntimeException( 'Stress run lock is missing or belongs to another run' );
    }
    delete_option( $lock_option );
    echo wp_json_encode( array( 'released' => true ) );
    exit;
}
if ( isset( $input['action'] ) && 'heartbeat' === $input['action'] ) {
    if ( ! is_array( $lock ) || ! isset( $lock['token'] ) || ! hash_equals( (string) $lock['token'], $input['run_token'] ) ) {
        throw new RuntimeException( 'Stress run lock is missing or belongs to another run' );
    }
    $lock['last_seen_at'] = time();
    update_option( $lock_option, $lock, false );
    echo wp_json_encode( array( 'heartbeat' => true ) );
    exit;
}
if ( ! shortcode_exists('jzsa-album') ) { throw new RuntimeException('Shared Albums must be active'); }

if ( ! isset( $input['pages'], $input['album'] ) || ! is_array( $input['pages'] ) || empty( $input['pages'] ) ) {
    throw new RuntimeException( 'Invalid fixture manifest' );
}
if ( is_array( $lock ) && isset( $lock['started_at'] ) && (int) ( $lock['last_seen_at'] ?? $lock['started_at'] ) > time() - 6 * HOUR_IN_SECONDS ) {
    throw new RuntimeException( 'Another layout stress run is active for this WordPress database' );
}
if ( false !== $lock ) {
    delete_option( $lock_option );
}
if ( ! add_option( $lock_option, array( 'token' => $input['run_token'], 'started_at' => time(), 'last_seen_at' => time() ), '', false ) ) {
    throw new RuntimeException( 'Another layout stress run acquired the WordPress database lock' );
}

$marker = '_jzsa_layout_stress_fixture';
$environment = null;
try {
    foreach ( $input['pages'] as $page ) {
        if ( ! preg_match( '/^jzsa-layout-stress-[a-f0-9]{16}$/D', $page['slug'] ) ) { throw new RuntimeException('Invalid fixture slug'); }
        $existing = get_page_by_path( $page['slug'], OBJECT, 'page' );
        if ( $existing && get_post_meta( $existing->ID, $marker, true ) !== '1' ) { throw new RuntimeException('Refusing to overwrite an unrelated page'); }
        $args = array('post_type'=>'page','post_status'=>'publish','post_name'=>$page['slug'],'post_title'=>'Layout Stress Fixture','post_content'=>$page['content']);
        if ( $existing ) { $args['ID'] = $existing->ID; }
        $id = wp_insert_post( wp_slash($args), true );
        if ( is_wp_error($id) || ! $id ) { throw new RuntimeException('Fixture creation failed'); }
        update_post_meta( $id, $marker, '1' );
    }
    // Seed after writing posts because post updates may clear album data. Only a
    // dedicated synthetic Google album is touched. Actual renderer and JS run normally.
    $photos = array();
    for ( $i=0; $i<8; $i++ ) {
        $size = array(array(1200,800),array(800,1200),array(1000,1000),array(1600,900))[$i%4];
        $photos[] = array('url'=>'https://lh3.googleusercontent.com/jzsa-layout-stress-'.$i,'type'=>'image','width'=>$size[0],'height'=>$size[1], 'filename'=>'fixture-'.$i.'.jpg','description'=>'Deterministic photo '.$i);
    }
    $key = md5($input['album']);
    $data = array('title'=>'Layout stress album','photos'=>$photos,'is_deprecated'=>false,'total_count'=>count($photos));
    set_transient('jzsa_album_'.$key,$data,DAY_IN_SECONDS);
    set_transient('jzsa_backup_album_'.$key,$data,DAY_IN_SECONDS);
    update_option('jzsa_expiry_'.$key,168*HOUR_IN_SECONDS,false);
    if ( get_transient('jzsa_album_'.$key) !== $data ) { throw new RuntimeException('Could not seed album cache'); }
    $theme = wp_get_theme();
    $environment = array(
        'wordpress'             => get_bloginfo( 'version' ),
        'php'                   => PHP_VERSION,
        'plugin'                => defined( 'JZSA_VERSION' ) ? JZSA_VERSION : 'unknown',
        'theme_stylesheet'      => $theme->get_stylesheet(),
        'theme_template'        => $theme->get_template(),
        'theme_version'         => $theme->get( 'Version' ),
        'locale'                => determine_locale(),
        'default_viewer'        => get_option( 'jzsa_default_viewer', '' ),
        'default_controls'      => get_option( defined( 'JZSA_DEFAULT_CONTROLS_STYLE_OPTION' ) ? JZSA_DEFAULT_CONTROLS_STYLE_OPTION : 'jzsa_default_controls_style', '' ),
        'external_object_cache' => wp_using_ext_object_cache(),
    );
} catch ( Throwable $error ) {
    delete_option( $lock_option );
    throw $error;
}
echo wp_json_encode( array(
    'seeded_pages' => count( $input['pages'] ),
    'environment'  => $environment,
) );
