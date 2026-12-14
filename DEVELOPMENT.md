# Development Environment

This repository is the WordPress plugin source.

## Local Plugin Work

Run tests from the plugin root:

```bash
./test.sh
```

For focused E2E runs against the local Docker WordPress instance:

```bash
JZSA_E2E_SKIP_SETUP=1 PLAYWRIGHT_BASE_URL=http://127.0.0.1:8082 npx playwright test
```

When this plugin is inside the private Shared Albums checkout, `./test.sh` detects the adjacent
`../../_docker/docker-compose.yml` and uses its `wp` service, port `8082`, and WordPress root
`/var/www/html`. Explicit environment variables take precedence. For another stack, set
`COMPOSE_FILE`, `COMPOSE_PROJECT_NAME`, `JZSA_E2E_WP_SERVICE`, `PLAYWRIGHT_BASE_URL`, and `WP_ROOT`
as needed. Fixture setup resets test passwords and data, preserves existing profile details,
enables the legacy migration UI, and suppresses WordPress notification emails. Use a disposable
test installation to preserve working-site accounts.

## Building the plugin ZIP

The public ZIP builder packages the plugin source without release orchestration:

```bash
./build-release.sh VERSION OUTPUT_DIRECTORY
```

The version must already match the plugin header, `JZSA_VERSION`, the readme stable tag,
and a changelog section. Release preparation, tests, WordPress.org SVN operations, and
publishing are managed by the private venture repository.
