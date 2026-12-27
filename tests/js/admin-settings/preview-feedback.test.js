// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test, expect, vi, afterEach } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(__dirname, '../../../assets/js/admin-settings.js'), 'utf8');
const pure = source.slice(0, source.lastIndexOf("if ( 'loading' === document.readyState )"));
function load(fetch = vi.fn()) {
    return new Function('window', 'jzsaAjax', pure +
        '\nreturn { jzsaFlashButton, jzsaCopyToClipboard, jzsaApplyPreview, jzsaLoadLazyPreview };'
    )({ fetch }, { ajaxUrl: '/ajax', previewNonce: 'nonce' });
}
function response(data) { return { json: async () => data }; }
function deferred() {
    let resolve, reject;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});

describe('admin preview feedback', () => {
    test('repeated confirmation keeps the original label and restarts the timer', () => {
        vi.useFakeTimers();
        const { jzsaFlashButton } = load();
        const button = document.createElement('button');
        button.textContent = 'Copy';
        jzsaFlashButton(button, 'Copied!', 100);
        vi.advanceTimersByTime(60);
        jzsaFlashButton(button, 'Copied!', 100);
        vi.advanceTimersByTime(50);
        expect(button.textContent).toBe('Copied!');
        vi.advanceTimersByTime(50);
        expect(button.textContent).toBe('Copy');
        expect(button.classList.contains('jzsa-flash-success')).toBe(false);
    });

    test.each(['success', 'false', 'throw'])('clipboard reports the real outcome: %s', outcome => {
        vi.useFakeTimers();
        const { jzsaCopyToClipboard } = load();
        const button = document.createElement('button');
        button.textContent = 'Copy';
        const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
        Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => {
            if (outcome === 'throw') throw new Error('denied');
            return outcome === 'success';
        }) });
        try {
            expect(jzsaCopyToClipboard(button, 'test')).toBe(outcome === 'success');
            expect(button.textContent).toBe(outcome === 'success' ? 'Copied!' : 'Copy failed');
            expect(button.classList.contains('jzsa-flash-success')).toBe(outcome === 'success');
            expect(document.querySelector('textarea')).toBeNull();
            vi.advanceTimersByTime(1200);
            expect(button.textContent).toBe('Copy');
        } finally {
            if (original) Object.defineProperty(document, 'execCommand', original);
            else delete document.execCommand;
        }
    });

    test.each(['success', 'failure'])('stale preview %s cannot replace the latest preview', async outcome => {
        const first = deferred(), second = deferred();
        const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const { jzsaApplyPreview } = load(fetch);
        const preview = document.createElement('div');
        const a = jzsaApplyPreview(null, null, preview, null, '[old]');
        const b = jzsaApplyPreview(null, null, preview, null, '[new]');
        second.resolve(response({ success: true, data: { html: '<p>new</p>' } }));
        await b;
        if (outcome === 'success') first.resolve(response({ success: true, data: { html: '<p>old</p>' } }));
        else first.reject(new Error('old'));
        await a;
        expect(preview.textContent).toBe('new');
        expect(preview.style.opacity).toBe('');
    });

    test('reapplying while confirmation is displayed restores Apply, not Applied!', async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockResolvedValue(response({ success: true, data: { html: '<p>ok</p>' } }));
        const { jzsaApplyPreview } = load(fetch);
        const button = document.createElement('button'), preview = document.createElement('div');
        button.textContent = 'Apply';
        await jzsaApplyPreview(null, button, preview, null, '[first]');
        await jzsaApplyPreview(null, button, preview, null, '[second]');
        vi.advanceTimersByTime(1200);
        expect(button.textContent).toBe('Apply');
        expect(button.disabled).toBe(false);
        expect(button.classList.contains('jzsa-flash-success')).toBe(false);
    });

    test('a button that starts two previews is freed by the last one, with its own label', async () => {
        vi.useFakeTimers();
        const first = deferred(), second = deferred();
        const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const { jzsaApplyPreview } = load(fetch);
        const button = document.createElement('button'), preview = document.createElement('div');
        button.textContent = 'Apply';
        // A double click: the shortcode check runs first, so the button is not disabled yet.
        const a = jzsaApplyPreview(null, button, preview, null, '[first]');
        const b = jzsaApplyPreview(null, button, preview, null, '[second]');

        first.resolve(response({ success: true, data: { html: '<p>first</p>' } }));
        await a;
        expect(button.disabled).toBe(true);
        expect(preview.textContent).toBe('');

        second.resolve(response({ success: true, data: { html: '<p>second</p>' } }));
        await b;
        expect(button.disabled).toBe(false);
        expect(preview.textContent).toBe('second');
        vi.advanceTimersByTime(1200);
        expect(button.textContent).toBe('Apply');
    });

    test('both preview error paths display server messages as plain text', async () => {
        const message = '<img src=x onerror=alert(1)>';
        const fetch = vi.fn().mockResolvedValue(response({ success: false, data: message }));
        const { jzsaApplyPreview, jzsaLoadLazyPreview } = load(fetch);
        const preview = document.createElement('div');
        await jzsaApplyPreview(null, null, preview, null, '[test]');
        expect(preview.textContent).toBe(message);
        expect(preview.querySelector('img')).toBeNull();
        preview.setAttribute('data-initial-shortcode', '[test]');
        document.body.appendChild(preview);
        await jzsaLoadLazyPreview(preview);
        expect(preview.textContent).toBe(message);
        expect(preview.querySelector('img')).toBeNull();
    });
});
