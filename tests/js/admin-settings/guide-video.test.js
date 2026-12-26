// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const source = readFileSync(resolve(root, 'assets/js/admin-settings.js'), 'utf8');
const code = source.slice(0, source.lastIndexOf("if ( 'loading' === document.readyState )"));

function setup() {
    document.body.innerHTML = `<button class="jzsa-guide-video-launch">Open</button>
      <div id="jzsa-guide-video-dialog" hidden><div class="jzsa-guide-video__panel">
      <button class="jzsa-guide-video__close">Close</button><h2 id="jzsa-guide-video-title">Video</h2>
      <div class="jzsa-guide-video__player"></div>
      <a href="https://youtu.be/8ec0tEAm3AU">YouTube</a></div></div>`;
    const bind = new Function(code + '\nreturn jzsaBindGuideVideo;')();
    bind();
    return {
        launch: document.querySelector('.jzsa-guide-video-launch'),
        overlay: document.querySelector('#jzsa-guide-video-dialog'),
        close: document.querySelector('.jzsa-guide-video__close'),
    };
}
afterEach(() => { document.body.innerHTML = ''; });

describe('Guide video consent', () => {
    test('creates an iframe only after the launch click and removes it on close', () => {
        const { launch, overlay, close } = setup();
        expect(document.querySelector('iframe')).toBeNull();
        launch.focus();
        launch.click();
        expect(overlay.hidden).toBe(false);
        expect(document.activeElement).toBe(close);
        expect(document.querySelector('iframe').src).toBe('https://www.youtube-nocookie.com/embed/8ec0tEAm3AU?autoplay=1');
        close.click();
        expect(overlay.hidden).toBe(true);
        expect(document.querySelector('iframe')).toBeNull();
        expect(document.activeElement).toBe(launch);
        launch.click();
        expect(document.querySelectorAll('iframe')).toHaveLength(1);
    });

    test('Escape and backdrop clicks close and remove the video', () => {
        const { launch, overlay } = setup();
        launch.click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(overlay.hidden).toBe(true);
        launch.click();
        overlay.click();
        expect(overlay.hidden).toBe(true);
        expect(document.querySelector('iframe')).toBeNull();
    });
});
