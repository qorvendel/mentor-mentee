import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { getAuthToken, removeAuthToken, setAuthToken } from '../src/utils/authTokenStorage.ts';

const LOGIN_PAGE_PATH = path.resolve(import.meta.dirname, '..', 'src', 'pages', 'auth', 'LoginPage.tsx');
const LOGIN_CSS_PATH = path.resolve(import.meta.dirname, '..', 'src', 'pages', 'auth', 'LoginPage.css');
const AUTH_CTX_PATH = path.resolve(import.meta.dirname, '..', 'src', 'context', 'AuthContext.tsx');

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('LoginPage logo-click two-design switch', () => {
  const source = fs.readFileSync(LOGIN_PAGE_PATH, 'utf8');
  const css = fs.readFileSync(LOGIN_CSS_PATH, 'utf8');
  const authCtx = fs.readFileSync(AUTH_CTX_PATH, 'utf8');

  afterEach(() => {
    delete (globalThis as any).localStorage;
    delete (globalThis as any).sessionStorage;
  });

  it('always defaults to primary design in pure React state without persisting selection', () => {
    assert.match(source, /useState<LoginDesign>\('primary'\)/);
    assert.doesNotMatch(source, /ksrce_login_theme/);
    assert.doesNotMatch(source, /ksrce_theme_mode/);
    assert.doesNotMatch(source, /readLoginTheme|writeLoginTheme/);
    assert.doesNotMatch(source, /data-login-theme/);
  });

  it('removes timers, random switching, and dark/light theme toggle controls', () => {
    assert.doesNotMatch(source, /setInterval|setTimeout|Math\.random/);
    assert.doesNotMatch(source, /dml-theme-toggle|Switch login page to Light Mode|Switch login page to Dark Mode/);
  });

  it('uses keyboard-accessible KSRCE logo buttons with descriptive aria-labels in both cards', () => {
    assert.match(
      source,
      /<button[\s\S]*?className="lg-card-logo-badge lg-logo-switch-btn"[\s\S]*?onClick=\{toggleLoginDesign\}[\s\S]*?aria-label="[^"]*switch to alternate login design"/
    );
    assert.match(
      source,
      /<button[\s\S]*?className="dml-secondary-logo-btn"[\s\S]*?onClick=\{toggleLoginDesign\}[\s\S]*?aria-label="[^"]*switch back to primary login design"/
    );
    assert.match(css, /\.lg-logo-switch-btn:focus-visible/);
    assert.match(css, /\.dml-secondary-logo-btn:focus-visible/);
  });

  it('preserves one shared authentication flow across both designs', () => {
    const submitRefs = source.match(/onSubmit=\{handleSubmit\}/g) || [];
    const guestRefs = source.match(/onClick=\{handleGuestLogin\}/g) || [];
    const forgotRefs = source.match(/onClick=\{openForgotPassword\}/g) || [];
    const pwaRefs = source.match(/onClick=\{promptInstall\}/g) || [];
    const rememberRefs = source.match(/<RememberMeCheckbox/g) || [];
    assert.equal(submitRefs.length, 2);
    assert.equal(guestRefs.length, 2);
    assert.equal(forgotRefs.length, 2);
    assert.equal(pwaRefs.length, 2);
    assert.equal(rememberRefs.length, 2);
    assert.equal((source.match(/const handleSubmit =/g) || []).length, 1);
    assert.equal((source.match(/const handleGuestLogin =/g) || []).length, 1);
  });

  it('respects prefers-reduced-motion and removes dark-mode CSS branch', () => {
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.doesNotMatch(css, /data-login-theme='dark'/);
  });

  it('renders Remember Me alongside Forgot Password in both designs and displays only the card on <=1279px secondary viewports', () => {
    for (const label of [
      'Mentoring & Guidance',
      'Academic Tracking',
      'Counselling & Support',
      'Career Development',
      'Certificates & Achievements',
      'Extra Curricular',
    ]) {
      assert.ok(source.includes(label), `Missing feature card: ${label}`);
    }
    assert.match(source, /ksrce-campus-luxury-bg-v2\.png/);
    assert.match(source, /MentorMenteeIllustrationSvg/);
    assert.match(source, /login-remember-me/);
    assert.match(source, />Remember Me</);
    assert.match(source, /login\(\{\s*username,\s*password,\s*rememberMe\s*\}\)/);
    assert.doesNotMatch(authCtx, /localStorage\.setItem\([^)]*password/i);
    assert.match(css, /prefers-reduced-motion:\s*reduce[\s\S]*\.clx-root[\s\S]*animation:\s*none/);
    assert.match(css, /@media\s*\(max-width:\s*1279px\)[\s\S]*\.clx-bg-layer,\s*\.clx-left,\s*\.clx-center-stage\s*\{\s*display:\s*none;/);
    assert.match(css, /\.clx-title-accent\s*\{[\s\S]*font-weight:\s*800;[\s\S]*text-shadow:\s*none;/);
    assert.match(css, /\.clx-badge\s*\{[\s\S]*margin-bottom:\s*clamp\(1\.125rem/);
    assert.match(css, /\.lg-logo-switch-btn\s*\{[\s\S]*border-radius:\s*14px;/);
    assert.match(css, /\.dml-secondary-logo-btn\s*\{[\s\S]*border-radius:\s*16px;/);
    assert.match(css, /\.clx-logo-badge\s*\{[\s\S]*border-radius:\s*14px;/);
    assert.match(source, /clx-bottom-wave/);
    assert.match(source, /EMPOWERING FUTURE ENGINEERS/);
    assert.match(css, /\.clx-bottom-wave\s*\{/);
    assert.match(source, /aria-describedby="dml-secondary-logo-tooltip"/);
    assert.match(source, /id="dml-secondary-logo-tooltip"[\s\S]*?role="tooltip"/);
    assert.match(css, /\.dml-logo-tooltip\s*\{[\s\S]*?right:\s*calc\(100%\s*\+\s*12px\)/);
    assert.match(css, /@media\s*\(hover:\s*none\),\s*\(pointer:\s*coarse\)\s*\{\s*\.dml-logo-tooltip\s*\{\s*display:\s*none;/);
    assert.match(css, /\.clx-feature-card\s*\{[\s\S]*?justify-content:\s*flex-start;/);
  });

  it('persists JWT in localStorage only when Remember Me is true and isolates unchecked sessions to sessionStorage', () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    (globalThis as any).localStorage = local;
    (globalThis as any).sessionStorage = session;

    setAuthToken('jwt-remembered', true);
    assert.equal(local.getItem('ksrce_token'), 'jwt-remembered');
    assert.equal(session.getItem('ksrce_token'), null);
    assert.equal(getAuthToken(), 'jwt-remembered');

    // Token rotation without explicit persist preserves persistent storage
    setAuthToken('jwt-rotated-persistent');
    assert.equal(local.getItem('ksrce_token'), 'jwt-rotated-persistent');
    assert.equal(session.getItem('ksrce_token'), null);

    // Unchecked Remember Me uses sessionStorage and removes persistent token
    setAuthToken('jwt-session-only', false);
    assert.equal(local.getItem('ksrce_token'), null);
    assert.equal(session.getItem('ksrce_token'), 'jwt-session-only');
    assert.equal(getAuthToken(), 'jwt-session-only');

    // Token rotation preserves sessionStorage tier
    setAuthToken('jwt-rotated-session');
    assert.equal(local.getItem('ksrce_token'), null);
    assert.equal(session.getItem('ksrce_token'), 'jwt-rotated-session');

    // Logout clears both storage tiers
    removeAuthToken();
    assert.equal(local.getItem('ksrce_token'), null);
    assert.equal(session.getItem('ksrce_token'), null);
    assert.equal(getAuthToken(), null);
  });
});
