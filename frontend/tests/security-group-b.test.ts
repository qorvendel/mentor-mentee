import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const FRONTEND_DIR = path.resolve(import.meta.dirname, '..');
const ROOT_DIR = path.resolve(FRONTEND_DIR, '..');

describe('Group B frontend security hardening (F-05 & F-06)', () => {
  it('externalizes all inline scripts from index.html to /bootstrap/* scripts', () => {
    const indexHtml = fs.readFileSync(path.join(FRONTEND_DIR, 'index.html'), 'utf8');
    // Match <script ...> WITHOUT src= attribute (inline scripts)
    const inlineScripts = indexHtml.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) || [];
    assert.equal(inlineScripts.length, 0, `Found inline <script> tags: ${inlineScripts.join(', ')}`);
    assert.match(indexHtml, /<script src="\/bootstrap\/theme-init\.js"><\/script>/);
    assert.match(indexHtml, /<script src="\/bootstrap\/pwa-init\.js"><\/script>/);

    const themeInit = fs.readFileSync(path.join(FRONTEND_DIR, 'public', 'bootstrap', 'theme-init.js'), 'utf8');
    const pwaInit = fs.readFileSync(path.join(FRONTEND_DIR, 'public', 'bootstrap', 'pwa-init.js'), 'utf8');
    assert.match(themeInit, /ksrce_theme_mode/);
    assert.match(pwaInit, /beforeinstallprompt[\s\S]*serviceWorker\.register\('\/sw\.js'\)/);
  });

  it('configures build-time strict CSP and Render static security headers without script-src unsafe-inline', () => {
    const viteConfig = fs.readFileSync(path.join(FRONTEND_DIR, 'vite.config.ts'), 'utf8');
    const renderYaml = fs.readFileSync(path.join(ROOT_DIR, 'render.yaml'), 'utf8');
    assert.match(viteConfig, /buildTimeCspPlugin/);
    assert.match(viteConfig, /"script-src 'self' 'wasm-unsafe-eval'"/);
    assert.doesNotMatch(viteConfig, /"script-src[^"]*'unsafe-inline'/);
    assert.doesNotMatch(viteConfig, /"script-src[^"]*'unsafe-eval'/);
    assert.match(renderYaml, /name:\s*Content-Security-Policy[\s\S]*script-src 'self'/);
    assert.doesNotMatch(renderYaml, /Content-Security-Policy[\s\S]*script-src[^;]*'unsafe-inline'/);
    assert.match(renderYaml, /name:\s*X-Frame-Options[\s\S]*value:\s*DENY/);
    assert.match(renderYaml, /name:\s*X-Content-Type-Options[\s\S]*value:\s*nosniff/);
  });

  it('keeps guest logins out of localStorage and rotates tokens on profile email change', () => {
    const authContext = fs.readFileSync(path.join(FRONTEND_DIR, 'src', 'context', 'AuthContext.tsx'), 'utf8');
    assert.match(authContext, /applyAuthResult\(res,\s*'Guest login failed\.',\s*false\)/);
    assert.match(authContext, /if\s*\(\(res\.data as any\)\.token\)/);
  });

  it('prevents Student ProfileSettingsPage from submitting or editing institutional fullName', () => {
    const profilePage = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src', 'pages', 'settings', 'ProfileSettingsPage.tsx'),
      'utf8'
    );
    assert.match(profilePage, /if\s*\(user\?\.role !== 'STUDENT'\)\s*\{\s*payload\.fullName\s*=/);
    assert.match(profilePage, /readOnly=\{user\?\.role === 'STUDENT'\}/);
  });
});
