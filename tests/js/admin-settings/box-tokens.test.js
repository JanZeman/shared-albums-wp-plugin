import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(__dirname, '../../../assets/js/admin-settings.js'), 'utf8');
// Only the pure helpers are needed: the page setup at the end of the file is cut off.
const pure = source.slice(0, source.lastIndexOf("if ( 'loading' === document.readyState )"));
const { checkTokens, validateShortcode } = new Function(
    pure + '\nreturn { checkTokens: jzsaValidateBoxTokens, validateShortcode: jzsaValidateShortcode };'
)();

const LINK = 'https://photos.google.com/share/AF1QipTest?key=abc';
const warningsFor = (attrs) => validateShortcode(`[jzsa-album link="${LINK}" ${attrs}]`).warnings;

describe('box tokens in info texts', () => {
    test('valid tokens pass', () => {
        expect(checkTokens('info-top', '{left}{no-halo}{wrap}{date}')).toBeNull();
        expect(checkTokens('viewer-info-bottom', '{right}{description}')).toBeNull();
        expect(checkTokens('fullscreen-info-top-secondary', '{halo}{camera}')).toBeNull();
        expect(checkTokens('gallery-info-bottom', '{center}{page} / {pages}')).toBeNull();
        expect(checkTokens('gallery-caption', '{gap-0}{left}{description}')).toBeNull();
        expect(checkTokens('album-heading', '{bottom}{center}{gap-100}{indent-8}{album-title}')).toBeNull();
        expect(checkTokens('album-more-link', '{both}')).toBeNull();
    });

    test('placeholders and texts without tokens pass', () => {
        expect(checkTokens('info-top', '{item} / {items} · {date}')).toBeNull();
        expect(checkTokens('info-top', 'Plain text')).toBeNull();
        expect(checkTokens('info-top', '')).toBeNull();
        expect(checkTokens('open', '{this}{always}')).toBeNull();
    });

    test('conflicting tokens are reported', () => {
        expect(checkTokens('info-top', '{left}{right}{date}')).toMatch(/same thing/);
        expect(checkTokens('info-bottom', '{halo}{no-halo}')).toMatch(/same thing/);
        expect(checkTokens('album-link', '{top}{bottom}x')).toMatch(/same thing/);
        expect(checkTokens('gallery-caption', '{gap-4}{gap-8}x')).toMatch(/same thing/);
    });

    test('tokens of another text are reported as ignored, with the tokens that work there', () => {
        expect(checkTokens('info-top', '{gap-8}{date}')).toMatch(/\{gap-8\} does not work and is ignored.*\{left\}.*\{no-wrap\}/);
        expect(checkTokens('viewer-info-top', '{top}{date}')).toMatch(/\{top\} does not work/);
        expect(checkTokens('gallery-caption', '{indent-4}{description}')).toMatch(/\{indent-4\} does not work.*\{gap-N\}/);
        expect(checkTokens('album-more-link', '{left}')).toMatch(/\{left\} does not work.*\{both\}/);
        expect(checkTokens('info-bottom', '{both}{item}')).toMatch(/\{both\} does not work/);
        // Words of other settings and placeholders are plain text here.
        expect(checkTokens('info-top', '{caption-start}{this}{always}{date}')).toBeNull();
    });

    test('numbers above 100 are reported', () => {
        expect(checkTokens('album-heading', '{gap-150}{album-title}')).toMatch(/too large/);
        expect(checkTokens('album-link', '{indent-101}x')).toMatch(/too large/);
    });

    test('the shortcode check warns about per-box parameters and names their tokens', () => {
        const warnings = warningsFor('info-top="{date}" info-top-text-align="left" album-link-position="top"');
        expect(warnings.some((w) => /info-top-text-align" is obsolete.*\{left\}.*"info-top"/.test(w))).toBe(true);
        expect(warnings.some((w) => /album-link-position" is obsolete.*\{top\}.*"album-link"/.test(w))).toBe(true);
    });

    test('the shortcode check accepts tokens without warnings', () => {
        expect(warningsFor('mode="slider" info-top="{left}{no-halo}{date}" album-heading="{bottom}{right}{album-title}"')).toEqual([]);
    });

    test('the shortcode check reports conflicting tokens', () => {
        expect(warningsFor('info-top="{left}{center}{date}"').some((w) => /same thing/.test(w))).toBe(true);
    });
});
