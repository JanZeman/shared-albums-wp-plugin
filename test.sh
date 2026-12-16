#!/usr/bin/env bash
set -euo pipefail
PLUGIN_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PLUGIN_ROOT"

configure_e2e_environment() {
    local local_compose="$PLUGIN_ROOT/../../_docker/docker-compose.yml"
    local local_stack="false"
    local compose_services=""

    if [[ -f "$local_compose" ]]; then
        local_compose="$(cd "$(dirname "$local_compose")" && pwd)/docker-compose.yml"
        if [[ -z "${COMPOSE_FILE:-}" ]]; then
            export COMPOSE_FILE="$local_compose"
            local_stack="true"
        elif [[ "$COMPOSE_FILE" == "$local_compose" ]]; then
            local_stack="true"
        fi
    fi

    if [[ -z "${JZSA_E2E_WP_SERVICE:-}" ]]; then
        compose_services="$(docker compose config --services 2>/dev/null || true)"
        if grep -qx 'wp' <<< "$compose_services"; then
            export JZSA_E2E_WP_SERVICE='wp'
        elif grep -qx 'wordpress' <<< "$compose_services"; then
            export JZSA_E2E_WP_SERVICE='wordpress'
        fi
    fi

    if [[ "$local_stack" == 'true' ]]; then
        export JZSA_E2E_WP_SERVICE="${JZSA_E2E_WP_SERVICE:-wp}"
        export PLAYWRIGHT_BASE_URL="${PLAYWRIGHT_BASE_URL:-http://127.0.0.1:8082}"
        export WP_ROOT="${WP_ROOT:-/var/www/html}"
        echo "Using local WordPress service '$JZSA_E2E_WP_SERVICE' at $PLAYWRIGHT_BASE_URL."
    fi
}

ensure_phpunit() {
    if [[ ! -x vendor/bin/phpunit ]]; then
        if [[ ! -t 0 ]]; then
            echo "ERROR: PHPUnit is missing. Run this script interactively to install dependencies." >&2
            return 1
        fi
        local answer installer_dir expected actual
        while true; do
            read -r -p "PHPUnit is missing. Install it and any required Composer dependencies? [y/n] " answer || return 1
            case "$answer" in
                y|Y|yes|YES|Yes) break ;;
                n|N|no|NO|No) echo "PHP dependencies were not installed." >&2; return 1 ;;
                *) echo "Please answer y or n." ;;
            esac
        done
        if ! command -v php >/dev/null 2>&1; then
            echo "ERROR: PHP is required to install PHPUnit. Install PHP and retry." >&2
            return 1
        fi
        if command -v composer >/dev/null 2>&1; then
            composer install || return 1
        else
            installer_dir="$(mktemp -d)" || return 1
            expected="$(php -r 'echo trim(file_get_contents("https://composer.github.io/installer.sig"));')" || { rm -rf "$installer_dir"; return 1; }
            php -r 'if (!copy("https://getcomposer.org/installer", $argv[1])) exit(1);' "$installer_dir/setup.php" || { rm -rf "$installer_dir"; return 1; }
            actual="$(php -r 'echo hash_file("sha384", $argv[1]);' "$installer_dir/setup.php")"
            if [[ -z "$expected" || "$expected" != "$actual" ]]; then
                echo "ERROR: Composer installer checksum verification failed." >&2
                rm -rf "$installer_dir"
                return 1
            fi
            php "$installer_dir/setup.php" --quiet --install-dir="$installer_dir" || { rm -rf "$installer_dir"; return 1; }
            php "$installer_dir/composer.phar" install || { rm -rf "$installer_dir"; return 1; }
            rm -rf "$installer_dir"
        fi
        if [[ ! -x vendor/bin/phpunit ]]; then
            echo "ERROR: Composer finished, but vendor/bin/phpunit is still missing." >&2
            return 1
        fi
    fi
}

run_unit() {
    echo ""
    echo "=== Unit tests (PHPUnit) ==="
    vendor/bin/phpunit
}
run_js() {
    echo ""
    echo "=== JS unit tests (Vitest) ==="
    npx vitest run
}

require_docker_stack() {
    local wp_service="${JZSA_E2E_WP_SERVICE:-wordpress}"
    if [ "${JZSA_E2E_SKIP_SETUP:-}" = "1" ] || [ "${JZSA_E2E_SKIP_SETUP:-}" = "true" ]; then
        return 0
    fi
    if ! docker info >/dev/null 2>&1; then
        echo "ERROR: Docker is not running. E2E tests need the WordPress stack." >&2
        echo "Start Docker Desktop, then run docker-start.sh at the backend repo root." >&2
        exit 1
    fi
    if ! docker compose ps --status running --services 2>/dev/null | grep -qx "$wp_service"; then
        echo "ERROR: The '$wp_service' service is not running. E2E tests need the WordPress stack." >&2
        echo "Run docker-start.sh at the backend repo root, wait until it is up, then retry." >&2
        exit 1
    fi
}

run_e2e() {
    configure_e2e_environment
    require_docker_stack
    echo ""
    echo "=== E2E tests (Playwright) ==="
    npx playwright test
}

run_layout_stress() {
    local level="${1:-}"
    local container="${JZSA_E2E_WP_CONTAINER:-}"
    local base_url="${PLAYWRIGHT_BASE_URL:-}"
    local manifest="${JZSA_LAYOUT_STRESS_MANIFEST:-/tmp/sa-layout-manifest.json}"
    local output="${JZSA_LAYOUT_STRESS_OUTPUT:-}"
    local db_host mount_source published_port url_port

    case "$level" in
        smoke|focused|broad|full) ;;
        *) echo "ERROR: Choose one layout stress level: smoke, focused, broad or full." >&2; return 1 ;;
    esac
    if [[ "${JZSA_LAYOUT_STRESS_DISPOSABLE:-}" != "1" ]]; then
        echo "ERROR: This suite writes published fixtures and cache entries. Confirm a disposable database with JZSA_LAYOUT_STRESS_DISPOSABLE=1." >&2
        return 1
    fi
    if [[ -z "$container" || -z "$base_url" ]]; then
        echo "ERROR: Set JZSA_E2E_WP_CONTAINER and PLAYWRIGHT_BASE_URL for the dedicated disposable WordPress stack." >&2
        return 1
    fi
    if [[ ! "$container" =~ ^sa-layout-stress-wordpress-[0-9]+$ ]]; then
        echo "ERROR: The stress suite only accepts the dedicated sa-layout-stress-wordpress container." >&2
        return 1
    fi
    if ! docker info >/dev/null 2>&1; then
        echo "ERROR: Docker is not running. Start the dedicated layout-stress stack first." >&2
        return 1
    fi
    if [[ "$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null || true)" != "true" ]]; then
        echo "ERROR: Disposable WordPress container '$container' is not running." >&2
        return 1
    fi

    db_host="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" | sed -n 's/^WORDPRESS_DB_HOST=//p' | head -n 1)"
    db_host="${db_host%%:*}"
    if [[ "$db_host" != "mariadb" ]]; then
        echo "ERROR: The stress WordPress container must use its isolated 'mariadb' service." >&2
        return 1
    fi
    mount_source="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/www/html/wp-content/plugins/janzeman-shared-albums-for-google-photos"}}{{.Source}}{{end}}{{end}}' "$container")"
    mount_source="${mount_source#/host_mnt}"
    if [[ "$mount_source" != "$PLUGIN_ROOT" ]]; then
        echo "ERROR: The stress container must mount this plugin checkout at its WordPress plugin path." >&2
        return 1
    fi
    if ! url_port="$(node - "$base_url" <<'NODE'
try {
    const url = new URL(process.argv[2]);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !url.port || url.port === '8082') process.exit(1);
    process.stdout.write(url.port);
} catch {
    process.exit(1);
}
NODE
    )"; then
        echo "ERROR: PLAYWRIGHT_BASE_URL must use a loopback host and an explicit port other than the normal local WordPress port 8082." >&2
        return 1
    fi
    published_port="$(docker port "$container" 80/tcp 2>/dev/null | awk -F: '$1 == "127.0.0.1" || $1 == "0.0.0.0" {print $NF; exit}')"
    if [[ -z "$published_port" || "$published_port" != "$url_port" ]]; then
        echo "ERROR: PLAYWRIGHT_BASE_URL port does not match the stress container's published HTTP port." >&2
        return 1
    fi
    if ! curl --fail --silent --show-error --max-time 5 "$base_url/" >/dev/null; then
        echo "ERROR: The dedicated stress WordPress URL is not responding: $base_url" >&2
        return 1
    fi

    if [[ ! -s "$manifest" ]]; then
        echo "Generating deterministic layout-stress manifest at $manifest."
        node tests/layout-stress/run.mjs generate --profile quick --random 1000 --seed 20261216 --out "$manifest"
    fi
    if [[ -z "$output" ]]; then
        output="/tmp/sa-layout-stress-$level-$(date -u +%Y%m%d-%H%M%S)-$$.jsonl"
    fi

    export JZSA_LAYOUT_STRESS_ALLOW_FIXTURES=1
    echo "Running layout stress level '$level' on $base_url using manifest $manifest."
    echo "Results: $output"
    node tests/layout-stress/run.mjs run \
        --manifest "$manifest" \
        --level "$level" \
        --shard "${JZSA_LAYOUT_STRESS_SHARD:-1/1}" \
        --max-screenshots "${JZSA_LAYOUT_STRESS_MAX_SCREENSHOTS:-30}" \
        --out "$output"
}

if [[ "${1:-}" == "--layout-stress" ]]; then
    if [[ $# -ne 2 ]]; then
        echo "Usage: $0 --layout-stress <smoke|focused|broad|full>" >&2
        exit 1
    fi
    run_layout_stress "$2"
    exit $?
fi

ensure_phpunit

case "${1:-}" in
    --prepare-deps)
        ;;
    "")
        run_unit
        run_js
        run_e2e
        ;;
    --unit)
        run_unit
        ;;
    --js)
        run_js
        ;;
    --e2e)
        run_e2e
        ;;
    *)
        echo "Usage: $0 [--unit | --js | --e2e | --layout-stress <smoke|focused|broad|full>]" >&2
        exit 1
        ;;
esac
