<?php
/** Test-only CLI fixture installer. Never run on a production WordPress DB. */
if ( PHP_SAPI !== 'cli' ) { http_response_code(404); exit; }
if ( getenv( 'JZSA_LAYOUT_STRESS_ALLOW_FIXTURES' ) !== '1' ) {
    fwrite( STDERR, "Use only a disposable local WP database; explicit opt-in required.\n" ); exit( 1 );
}
$input = json_decode( stream_get_contents( STDIN ), true );
if ( ! is_array( $input ) || empty( $input['pages'] ) || empty( $input['album'] ) ) { throw new RuntimeException( 'Invalid fixture manifest' ); }
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['HTTP_HOST'] = 'localhost';
$_SERVER['REQUEST_URI'] = '/';
require rtrim( getenv('WP_ROOT') ?: '/var/www/html', '/' ) . '/wp-load.php';
if ( ! shortcode_exists('jzsa-album') ) { throw new RuntimeException('Shared Albums must be active'); }
$marker = '_jzsa_layout_stress_fixture';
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
echo "Seeded ".count($input['pages'])." layout stress fixture pages.\n";
