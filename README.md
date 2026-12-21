# Shared Albums for Google Photos & Apple iCloud

[![WordPress Plugin Version](https://img.shields.io/badge/version-3.1.0-blue.svg)](https://wordpress.org/plugins/janzeman-shared-albums-for-google-photos/)
[![WordPress Compatibility](https://img.shields.io/badge/wordpress-5.5%2B-blue.svg)](https://wordpress.org/plugins/janzeman-shared-albums-for-google-photos/)
[![PHP Version](https://img.shields.io/badge/php-7.0%2B-blue.svg)](https://wordpress.org/plugins/janzeman-shared-albums-for-google-photos/)
[![License](https://img.shields.io/badge/license-GPL--2.0%2B-blue.svg)](LICENSE)

![Shared Albums banner](screenshots/wp-org-banner-1544x500.jpg)

Embed shared Google Photos and Apple iCloud albums in WordPress. Update your album, not your website.

## Why Shared Albums?

- **Save hosting space.** Keep your photos where they already are, without uploading another copy to WordPress.
- Update the original album, not your website. There is no repeated uploading or gallery rebuilding.
- Let anyone who can add photos to a shared album contribute to your site without a WordPress account.
- Use one shortcode, layouts, and options for both Google Photos and Apple iCloud.
- Show albums of up to 1,000 photos and videos.

## See It in Action

| Justified Gallery | Carousel with Photos and Videos |
| --- | --- |
| ![Justified Gallery](screenshots/screenshot-1.jpg) | ![Carousel with Photos and Videos](screenshots/screenshot-4.jpg) |
| Mobile Galleries | Interactive Shortcode Playground |
| ![Mobile Galleries](screenshots/screenshot-5.jpg) | ![Interactive Shortcode Playground](screenshots/screenshot-7.jpg) |

## Key Features

- Display Google Photos and Apple iCloud albums in responsive galleries, sliders, carousels, and mosaics.
- Show photos and videos with Lightbox or Fullscreen viewing, slideshows, touch gestures, zoom, and keyboard navigation.
- Add captions and photo details such as descriptions, dates, and camera information.
- Customize layout, spacing, colors, controls, and text with shortcode options or CSS.
- Choose Classic, Soft, Circular, or Outline controls for each album or set a site-wide default.
- Start with Quick Onboarding, then try the interactive Shortcode Playground and ready-to-use examples in the Guide.
- Browse and share examples with the optional Community Directory.
- Keep pages responsive with caching, lazy loading, and progressive image loading.

## Full Documentation

**See [readme.txt](readme.txt) for the WordPress.org plugin description, installation instructions, and FAQs. The complete shortcode parameter and placeholder reference is in the plugin's built-in Guide.**

## Quick Start

### Installation

**From WordPress.org (Recommended):**

1. Go to **Plugins** > **Add New** in WordPress admin
2. Search for "Shared Albums for Google Photos & Apple iCloud"
3. Click **Install Now** and then **Activate**

**Manual Installation:**

1. Download the latest release
2. Upload to `/wp-content/plugins/janzeman-shared-albums-for-google-photos/`
3. Activate through WordPress admin

**From GitHub (Development):**

```bash
cd wp-content/plugins/
git clone https://github.com/JanZeman/shared-albums-wp-plugin.git
```

### Basic Usage

```shortcode
[jzsa-album link="https://photos.google.com/share/YOUR_ALBUM_ID"]
[jzsa-album link="https://photos.icloud.com/shared/album/YOUR_ALBUM_ID"]
```

For all shortcode parameters and advanced usage, open Shared Albums > Guide in WordPress admin.

---

## Development

For local test and release setup, including the WordPress.org SVN checkout used
for production releases, see [DEVELOPMENT.md](DEVELOPMENT.md).

### Viewer parity rule

Lightbox and Fullscreen are two implementations of the same Viewer concept.
When a behavior makes sense in both modes, mirror it between them unless there
is a concrete technical or UX reason not to. This includes discoverability
helpers such as first-time gesture hints.

### File Structure

``` txt
janzeman-shared-albums-for-google-photos/
├── assets/
│   ├── css/              # Stylesheets
│   └── js/               # JavaScript (Swiper initialization)
├── includes/
│   ├── class-data-provider.php    # Fetches Google Photos data
│   ├── class-icloud-provider.php  # Fetches iCloud shared album data
│   ├── class-orchestrator.php     # Main plugin orchestrator
│   ├── class-renderer.php         # HTML rendering
│   ├── class-admin-pages.php      # Admin guide and reference pages
│   └── class-community.php        # Community directory feature
├── LICENSE
├── README.md             # This file (GitHub overview)
├── readme.txt            # WordPress.org official documentation ⭐
└── janzeman-shared-albums-for-google-photos.php       # Main plugin file
```

### Requirements

- WordPress 5.5 or higher
- PHP 7.0 or higher
- A Google Photos shared album, or an Apple iCloud Shared Album with Public Website turned on

### Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Submit a pull request

For bug reports and feature requests, use [GitHub Issues](https://github.com/JanZeman/shared-albums-wp-plugin/issues).

---

## Support

- **Documentation**: [readme.txt](readme.txt)
- **WordPress.org Forum**: <https://wordpress.org/support/plugin/janzeman-shared-albums-for-google-photos/>
- **GitHub Issues**: <https://github.com/JanZeman/shared-albums-wp-plugin/issues>

---

## License

GPL v2 or later - see [LICENSE](LICENSE) file.

This plugin reads shared albums the same way a web browser does. Google Photos and Apple iCloud do not offer an official interface for this and can change the format of their shared albums at any time, which may stop the plugin from working until it is updated. The plugin is provided "as is", without warranty of any kind; there is no guarantee that it will keep working forever.

This plugin is not affiliated with, endorsed by, or in any way officially connected with Google LLC, Google Photos, Apple Inc. or iCloud. Google Photos™ is a trademark of Google LLC. Apple® and iCloud® are trademarks of Apple Inc.

---

## Credits

- Uses [Swiper](https://swiperjs.com/) - MIT License
- Uses [Plyr](https://plyr.io/) - MIT License
- Developed by [Jan Zeman](https://github.com/JanZeman)
