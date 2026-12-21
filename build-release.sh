#!/usr/bin/env bash
# Build the distributable ZIP from this public plugin source tree.
# Release orchestration, version changes, tests, SVN, and publishing live
# in the private venture repository.

set -euo pipefail

PLUGIN_SLUG="janzeman-shared-albums-for-google-photos"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ $# -ne 2 ]]; then
    printf 'Usage: %s VERSION OUTPUT_DIRECTORY\n' "$(basename "$0")" >&2
    exit 2
fi

VERSION="$1"
OUTPUT_DIR="$2"

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+(\.[0-9]+)?$ ]]; then
    printf 'Invalid plugin version: %s\n' "$VERSION" >&2
    exit 2
fi

MAIN_FILE="${SCRIPT_DIR}/${PLUGIN_SLUG}.php"
README_TXT="${SCRIPT_DIR}/readme.txt"
README_MD="${SCRIPT_DIR}/README.md"

if ! grep -q "^ \* Version: ${VERSION}$" "$MAIN_FILE" || \
   ! grep -q "define( 'JZSA_VERSION', '${VERSION}' );" "$MAIN_FILE" || \
   ! grep -q "^Stable tag: ${VERSION}$" "$README_TXT" || \
   ! grep -q "version-${VERSION}-blue" "$README_MD" || \
   ! grep -q "^= ${VERSION} =$" "$README_TXT"; then
    echo "Version references or changelog do not all match ${VERSION}." >&2
    exit 1
fi

if [[ ! -d "$OUTPUT_DIR" ]]; then
    printf 'Output directory must already exist: %s\n' "$OUTPUT_DIR" >&2
    exit 1
fi
OUTPUT_DIR="$(cd "$OUTPUT_DIR" && pwd)"
PACKAGE_DIR="${OUTPUT_DIR}/${PLUGIN_SLUG}"
# The ZIP file name is free; WordPress installs by the folder inside, which must stay the slug.
ZIP_PATH="${OUTPUT_DIR}/shared-albums-${VERSION}.zip"

# Keep the listing artwork in the source repository and validate its presence.
# These files are marketing assets only and are not copied into the runtime plugin ZIP.
required_marketing_files=(
    "screenshots/wp-org-banner-772x250.jpg"
    "screenshots/wp-org-banner-1544x500.jpg"
    "screenshots/wp-org-banner-light-772x250.png"
    "screenshots/wp-org-banner-light-1544x500.png"
)
for relative_path in "${required_marketing_files[@]}"; do
    if [[ ! -f "${SCRIPT_DIR}/${relative_path}" ]]; then
        printf 'Required marketing asset is missing: %s\n' "$relative_path" >&2
        exit 1
    fi
done

if [[ -e "$PACKAGE_DIR" || -e "$ZIP_PATH" ]]; then
    printf 'Refusing to overwrite an existing build artifact in %s.\n' "$OUTPUT_DIR" >&2
    exit 1
fi

mkdir "$PACKAGE_DIR"
cp "$MAIN_FILE" "$PACKAGE_DIR/"
cp "$README_TXT" "$PACKAGE_DIR/"
cp "${SCRIPT_DIR}/LICENSE" "$PACKAGE_DIR/"
cp -R "${SCRIPT_DIR}/includes" "$PACKAGE_DIR/"
cp -R "${SCRIPT_DIR}/assets" "$PACKAGE_DIR/"
if [[ -d "${SCRIPT_DIR}/languages" ]]; then
    cp -R "${SCRIPT_DIR}/languages" "$PACKAGE_DIR/"
fi

find "$PACKAGE_DIR" -type f \( -name '.DS_Store' -o -name 'Thumbs.db' -o -name '*.bak' \
    -o -name '*.tmp' -o -name '*~' -o -name '._*' \) -delete

required_files=(
    "${PLUGIN_SLUG}.php"
    "readme.txt"
    "LICENSE"
    "languages/index.php"
    "includes/class-data-provider.php"
    "includes/class-icloud-provider.php"
    "includes/class-thumbnail-files.php"
    "includes/class-shortcode-tools.php"
    "includes/class-community.php"
    "includes/plugin-lifecycle.php"
    "includes/class-orchestrator.php"
    "includes/class-renderer.php"
    "includes/class-admin-pages.php"
    "includes/admin/reference-parameters.php"
    "includes/admin/reference-placeholders.php"
    "assets/css/admin-menu-icon.css"
    "assets/css/admin-settings.css"
    "assets/css/community.css"
    "assets/css/swiper-style.css"
    "assets/css/controls-tokens.css"
    "assets/css/controls-styles.css"
    "assets/images/controls/next.svg"
    "assets/images/controls/prev.svg"
    "assets/images/controls/play.svg"
    "assets/images/controls/pause.svg"
    "assets/images/controls/fullscreen.svg"
    "assets/images/controls/exit.svg"
    "assets/images/controls/lightbox.svg"
    "assets/images/controls/close.svg"
    "assets/images/controls/open.svg"
    "assets/images/controls/download.svg"
    "assets/images/controls/up.svg"
    "assets/images/controls/down.svg"
    "assets/images/controls/restart.svg"
    "assets/images/controls/volume.svg"
    "assets/images/controls/mute.svg"
    "assets/images/controls/comment.svg"
    "assets/images/controls/comment-filled.svg"
    "assets/images/controls/heart-filled.svg"
    "assets/icon-admin.svg"
    "assets/icon-256x256-gray.gif"
    "assets/images/guide-banner/cabin.jpg"
    "assets/images/guide-banner/dog.jpg"
    "assets/images/guide-banner/horse.jpg"
    "assets/images/guide-banner/lake.jpg"
    "assets/images/guide-banner/girl.jpg"
    "assets/fonts/lato/lato-latin-400-normal.woff2"
    "assets/fonts/lato/lato-latin-700-normal.woff2"
    "assets/fonts/lato/lato-latin-ext-400-normal.woff2"
    "assets/fonts/lato/lato-latin-ext-700-normal.woff2"
    "assets/fonts/lato/LICENSE.txt"
    "assets/js/admin-settings.js"
    "assets/js/community.js"
    "assets/js/swiper-init.js"
    "assets/js/layout/geometry.js"
    "assets/js/layout/layout-engine.js"
    "assets/js/layout/inline-adapter.js"
    "assets/vendor/swiper/swiper-bundle.min.css"
    "assets/vendor/swiper/swiper-bundle.min.js"
    "assets/vendor/plyr/plyr.css"
    "assets/vendor/plyr/plyr.min.js"
    "assets/vendor/plyr/plyr.svg"
    "assets/icon-256x256.gif"
)
for relative_path in "${required_files[@]}"; do
    if [[ ! -f "${PACKAGE_DIR}/${relative_path}" ]]; then
        printf 'Required plugin file is missing: %s\n' "$relative_path" >&2
        exit 1
    fi
done

if find "$PACKAGE_DIR" -type l -print -quit | grep -q .; then
    echo 'Refusing to package symlinks.' >&2
    exit 1
fi

if find "$PACKAGE_DIR" -type f \( -name '.DS_Store' -o -name 'Thumbs.db' -o -name '*.bak' \
    -o -name '*.tmp' -o -name '*~' -o -name '._*' \) -print -quit | grep -q .; then
    echo 'Refusing to package unwanted files.' >&2
    exit 1
fi

for entry in "$PACKAGE_DIR"/*; do
    case "$(basename "$entry")" in
        "${PLUGIN_SLUG}.php"|readme.txt|LICENSE|includes|assets|languages) ;;
        *) printf 'Unexpected top-level package file: %s\n' "$(basename "$entry")" >&2; exit 1 ;;
    esac
done

(cd "$OUTPUT_DIR" && zip -r -q "$(basename "$ZIP_PATH")" "$PLUGIN_SLUG")
printf 'Built %s\n' "$ZIP_PATH"
