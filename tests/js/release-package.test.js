import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test, expect } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const read = path => readFileSync(resolve(__dirname, '../../', path), 'utf8');

describe('release packaging contract', () => {
    test('the build guards every mandatory PHP include and local video/community asset', () => {
        const builder = read('build-release.sh');
        const manifest = builder.match(/required_files=\(([\s\S]*?)\n\)/)[1];
        const main = read('janzeman-shared-albums-for-google-photos.php');
        const required = [...main.matchAll(/require_once JZSA_PLUGIN_DIR \. '([^']+)'/g)].map(match => match[1]);
        expect(required.length).toBeGreaterThan(0);
        for (const path of [...required, 'assets/css/community.css', 'assets/js/community.js',
            'assets/vendor/plyr/plyr.css', 'assets/vendor/plyr/plyr.min.js', 'assets/vendor/plyr/plyr.svg']) {
            expect(manifest, path).toContain('"' + path + '"');
            expect(() => read(path), path).not.toThrow();
        }
    });

    test('development package metadata agrees with the plugin license', () => {
        const pkg = JSON.parse(read('package.json'));
        const lock = JSON.parse(read('package-lock.json'));
        expect(pkg.license).toBe('GPL-2.0-or-later');
        expect(lock.packages[''].license).toBe(pkg.license);
        expect(pkg.description).not.toContain('version-');
    });

    test('README points users to the built-in shortcode reference', () => {
        const readme = read('README.md');
        expect(readme).toContain('built-in Guide');
        expect(readme).toContain('Shared Albums > Guide');
    });
});
