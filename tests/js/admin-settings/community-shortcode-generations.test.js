import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(__dirname, '../../..');
const adminSettings = readFileSync(resolve(pluginRoot, 'assets/js/admin-settings.js'), 'utf8');
const registry = JSON.parse(readFileSync(resolve(pluginRoot, 'tests/fixtures/community-shortcode-generations.json'), 'utf8'));
const pure = adminSettings.slice(0, adminSettings.lastIndexOf("if ( 'loading' === document.readyState )"));
const shortcodeTools = new Function(
    pure + '\nreturn { validateShortcode: jzsaValidateShortcode, parameterSet: JZSA_PARAM_SET };'
)();

function sorted(values) {
    return [...new Set(values)].sort();
}

function currentValidatorWarningInventory() {
    const obsolete = [];
    const deprecated = [];

    for (const name of Object.keys(shortcodeTools.parameterSet)) {
        const result = shortcodeTools.validateShortcode(
            `[jzsa-album link="hidden-album-link" ${name}="x"]`,
        );

        for (const warning of result.warnings) {
            const match = /^Parameter "([^"]+)" is (obsolete|deprecated)\./.exec(warning);
            if (!match) {
                continue;
            }
            if (match[2] === 'obsolete') {
                obsolete.push(match[1]);
            } else {
                deprecated.push(match[1]);
            }
        }
    }

    return { obsolete: sorted(obsolete), deprecated: sorted(deprecated) };
}

function assertValidatorWarningInventoryMatchesRegistry(actual) {
    const expected = {
        obsolete: sorted(registry.validator_warnings.obsolete),
        deprecated: sorted(registry.validator_warnings.deprecated),
    };

    if (JSON.stringify(actual) === JSON.stringify(expected)) {
        return;
    }

    const added = {
        obsolete: actual.obsolete.filter((name) => !expected.obsolete.includes(name)),
        deprecated: actual.deprecated.filter((name) => !expected.deprecated.includes(name)),
    };
    const removed = {
        obsolete: expected.obsolete.filter((name) => !actual.obsolete.includes(name)),
        deprecated: expected.deprecated.filter((name) => !actual.deprecated.includes(name)),
    };
    throw new Error(
        'Shortcode syntax warning rules changed. Review every registered Community shortcode generation and published example, update affected Community shortcodes if needed, then deliberately update tests/fixtures/community-shortcode-generations.json. ' +
        `Added: ${JSON.stringify(added)}. Removed: ${JSON.stringify(removed)}.`,
    );
}

describe('Community shortcode syntax generations', () => {
    test('obsolete or deprecated syntax changes require a Community review', () => {
        expect(() => assertValidatorWarningInventoryMatchesRegistry(currentValidatorWarningInventory())).not.toThrow();
    });

    test('a new obsolete rule fails with an actionable Community review message', () => {
        const actual = currentValidatorWarningInventory();
        actual.obsolete = sorted([...actual.obsolete, 'new-sample-setting']);

        expect(() => assertValidatorWarningInventoryMatchesRegistry(actual)).toThrow(
            /Review every registered Community shortcode generation and published example/,
        );
    });

    test('the current generation examples validate without warnings', () => {
        expect(registry.generations.at(-1).version).toBe(registry.current_generation);

        for (const example of registry.examples) {
            const result = shortcodeTools.validateShortcode(example.current);
            const syntaxWarnings = result.warnings.filter((warning) => / is (?:obsolete|deprecated)\./.test(warning));

            expect(result.errors, example.name).toEqual([]);
            expect(syntaxWarnings, example.name).toEqual([]);
        }
    });
});
