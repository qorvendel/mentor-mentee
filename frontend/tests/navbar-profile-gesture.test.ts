import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readSource = (relativePath: string): string =>
  fs.readFileSync(path.join(frontendRoot, relativePath), 'utf8');

const navbar = readSource('src/components/common/Navbar.tsx');
const app = readSource('src/App.tsx');

describe('Navbar wiring for the hidden Profile gesture', () => {
  it('uses one shared Navbar for every role, with one existing /about route', () => {
    assert.ok((app.match(/<Navbar\b/g) || []).length >= 3, 'dashboard, direct and wizard shells');
    assert.ok(!/(Admin|Principal|Hod|Faculty|Mentor|Student)Navbar/.test(app));
    assert.equal((app.match(/path="\/about"/g) || []).length, 1);
  });

  it('routes only the Profile icon trigger through the gesture handler', () => {
    assert.match(
      navbar,
      /className="topbar-user"[\s\S]{0,160}onClick=\{handleProfileClick\}/
    );
    assert.equal(
      (navbar.match(/className="topbar-user"/g) || []).length,
      1,
      'only one Profile icon trigger exists'
    );
  });

  it('preserves the normal menu toggle and navigates to /about on completion', () => {
    const start = navbar.indexOf('const handleProfileClick = () => {');
    assert.notEqual(start, -1);
    const end = navbar.indexOf('\n  };', start);
    const handler = navbar.slice(start, end);

    assert.match(handler, /setShowProfile\(\(v\) => !v\)/, 'menu still opens/closes normally');
    assert.match(handler, /aboutGestureRef\.current\.click\(\)/);
    assert.match(handler, /navigate\('\/about'\)/);
    assert.match(handler, /location\.pathname === '\/about'/, 'no redundant re-navigation');
    assert.doesNotMatch(handler, /user\?\.role|role ===/, 'gesture is role-agnostic');
  });

  it('resets partial streaks on unrelated pointer/keyboard interactions', () => {
    assert.match(navbar, /createClickStreakTracker\(\)/);
    assert.match(navbar, /document\.addEventListener\('pointerdown', resetOnUnrelatedInteraction, true\)/);
    assert.match(navbar, /document\.addEventListener\('keydown', resetOnUnrelatedInteraction, true\)/);
    assert.match(navbar, /triggerBtnRef\.current\?\.contains\(target\)/, 'Profile clicks stay counted');
    assert.match(navbar, /aboutGestureRef\.current\.reset\(\)/);
    assert.match(navbar, /\}, \[location\.pathname\]\)/, 'route changes reset the streak');
  });

  it('leaves existing profile menu navigation intact', () => {
    assert.match(navbar, /navigate\(`\/profile-settings\?tab=\$\{tab\}`\)/);
    assert.match(
      navbar,
      /onClick=\{async \(\) => \{\s*await logout\(\);\s*navigate\('\/login', \{ replace: true \}\);\s*\}\}/
    );
  });
});
