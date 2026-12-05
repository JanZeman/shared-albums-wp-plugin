import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(__dirname, '../../../assets/js/admin-settings.js'), 'utf8');
// eslint-disable-next-line no-new-func
// Only the pure validator is needed: the page setup at the end of the file is cut off.
const pure = source.slice(0, source.lastIndexOf("if ( 'loading' === document.readyState )"));
const validate = new Function(pure + '\nreturn jzsaValidateValue;')();
const validateShortcode = new Function(pure + '\nreturn jzsaValidateShortcode;')();

const ok = (name, value) => expect(validate(name, value), `${name}="${value}"`).toBeNull();
const bad = (name, value) => expect(validate(name, value), `${name}="${value}"`).toBeTruthy();

describe('open / download / activity token validation', () => {
    test('bare words stay valid', () => {
        ['none', 'album', 'this', 'true', 'false', ' This '].forEach((v) => ok('open', v));
        ['none', 'this', 'true', 'false'].forEach((v) => ok('download', v));
        ['true', 'none', 'false'].forEach((v) => ok('activity', v));
        ok('viewer-open', 'this');
        ok('fullscreen-activity', 'none');
    });

    test('any single activity word works without braces', () => {
        ['caption-start', 'caption-end', 'top-right', 'bottom', 'icon', 'counts', 'active', 'all', 'hover', 'always', ' Caption-Start ']
            .forEach((v) => ok('activity', v));
        ok('viewer-activity', 'top-left');
    });

    test('item and photo are no targets any more', () => {
        bad('open', 'item');
        bad('open', '{item}');
        bad('open', 'photo');
        bad('download', 'item');
        bad('download', 'photo');
    });

    test('tokens with tooltip text are valid', () => {
        ok('open', '{this}{always}View comments in {source}');
        ok('open', '{this}Photo {item} of {items} in {source}');
        ok('open', 'Whole album {album}');
        ok('lightbox-download', '{this}{hover}Save');
        ok('activity', '{caption-start}{active}Join the discussion');
        ok('activity', '{hover}');
        ok('viewer-activity', '{top-left}{icon}');
    });

    test('old words-before-colon syntax and several bare words are reported', () => {
        bad('open', 'this always');
        bad('open', 'this: View comments');
        bad('download', 'this always: Save');
        bad('activity', 'caption-start active');
        bad('activity', 'caption-start Join in');
        bad('activity', 'top: Join in');
    });

    test('missing target, duplicates and unknown values are reported', () => {
        bad('open', '{always}View');
        bad('open', 'always');
        bad('open', '{this}{album}');
        bad('open', '{this}{always}{hover}');
        bad('download', '{album}');
        bad('open', 'View comments');
        bad('activity', '{top}{bottom}');
        bad('activity', '{icon}{counts}');
        bad('activity', '{none}{top}');
        bad('activity', 'Just text');
    });
});

describe('tooltip placeholders', () => {
    const LINK = 'https://photos.google.com/share/AF1QipTest?key=abc';
    const warnings = (attrs) => validateShortcode(`[jzsa-album link="${LINK}" ${attrs}]`).warnings;

    test('photo placeholders in a tooltip are reported', () => {
        expect(warnings('open="{this}Photo {item} of {items}"').some((w) => /"open" tooltip, \{item\} will show as written/.test(w))).toBe(true);
        expect(warnings('viewer-activity="{top}{date}"').some((w) => /\{date\} will show as written/.test(w))).toBe(true);
        expect(warnings('download="{this}{description}"').some((w) => /\{description\}/.test(w))).toBe(true);
    });

    test('album placeholders and setting tokens pass', () => {
        expect(warnings('open="{this}{always}View in {source}" activity="{caption-start}{active}Talk about {album-title}" download="{this}{download-icon} {items}"')).toEqual([]);
    });
});
