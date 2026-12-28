import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { ZARA_ANIMATIONS, ZaraController } from '../src/components/zara/ZaraController';

describe('ZARA 3D animation controller & integration', () => {
  it('defines all 14 required animation clips and supports programmatic playback', () => {
    assert.equal(ZARA_ANIMATIONS.length, 14);
    const expected = [
      'idle',
      'greeting',
      'thinking',
      'speaking',
      'listening',
      'pointing',
      'explaining',
      'thumbs_up',
      'celebration',
      'success',
      'error',
      'sleeping',
      'working',
      'calm',
    ];
    assert.deepEqual([...ZARA_ANIMATIONS], expected);

    const root = new THREE.Group();
    const clips = expected.map((name) => {
      const track = new THREE.VectorKeyframeTrack('.position', [0, 1], [0, 0, 0, 0, 0.05, 0]);
      return new THREE.AnimationClip(name, 1, [track]);
    });

    const controller = new ZaraController(root, clips);
    assert.deepEqual(controller.getAvailableAnimations(), expected);

    assert.equal(controller.playAnimation('idle'), true);
    assert.equal(controller.getCurrentAnimation(), 'idle');

    assert.equal(controller.playAnimation('thinking'), true);
    assert.equal(controller.getCurrentAnimation(), 'thinking');

    assert.equal(controller.playAnimation('speaking'), true);
    assert.equal(controller.getCurrentAnimation(), 'speaking');

    assert.equal(controller.playAnimation('success'), true);
    assert.equal(controller.getCurrentAnimation(), 'success');

    assert.equal(controller.playAnimation('error'), true);
    assert.equal(controller.getCurrentAnimation(), 'error');

    controller.update(0.016);
    controller.dispose();
  });

  it('integrates ZARA into AiAssistant lazily while preserving existing chatbot API & storage', () => {
    const aiAssistantPath = path.resolve(process.cwd(), 'src/components/ai/AiAssistant.tsx');
    const zaraScenePath = path.resolve(process.cwd(), 'src/components/zara/ZaraScene.tsx');
    const cssPath = path.resolve(process.cwd(), 'src/styles/index.css');

    const aiSrc = fs.readFileSync(aiAssistantPath, 'utf8');
    const sceneSrc = fs.readFileSync(zaraScenePath, 'utf8');
    const cssSrc = fs.readFileSync(cssPath, 'utf8');

    // Lazy-loaded R3F integration & ZARA identity
    assert.match(aiSrc, /React\.lazy\(\(\)\s*=>\s*import\(['"]\.\.\/zara\/ZaraScene['"]\)/);
    assert.match(aiSrc, /ZARA — AI Assistant/);
    assert.match(aiSrc, /Hi! I'm ZARA, your AI assistant/);
    assert.match(aiSrc, /triggerZaraAnimation\(['"]greeting['"]\)/);
    assert.match(aiSrc, /triggerZaraAnimation\(['"]thinking['"]\)/);
    assert.match(aiSrc, /triggerZaraAnimation\(['"]speaking['"]\)/);
    assert.match(aiSrc, /triggerZaraAnimation\(['"]error['"]\)/);

    // Existing chatbot backend APIs & conversation storage preserved
    assert.match(aiSrc, /api\.ai\.listConversations\(\)/);
    assert.match(aiSrc, /api\.ai\.chat\(/);
    assert.match(aiSrc, /aiAssistant_lastConversationId/);

    // Performance & accessibility controls in ZaraScene
    assert.match(sceneSrc, /IntersectionObserver/);
    assert.match(sceneSrc, /visibilitychange/);
    assert.match(sceneSrc, /prefers-reduced-motion/);
    assert.match(sceneSrc, /frameloop=\{isRenderingActive \? 'always' : 'never'\}/);

    // Responsive launcher sizing (150-170px desktop, responsive mobile)
    assert.match(cssSrc, /--ai-launcher-size:\s*96px;/);
    assert.match(cssSrc, /--ai-launcher-size:\s*160px;/);
    assert.match(cssSrc, /\.ai-assistant-button\.zara-launcher/);
    assert.match(aiSrc, /handleLauncherMouseEnter/);
    assert.match(aiSrc, /handleLauncherMouseLeave/);
    assert.match(aiSrc, /hoveredRef/);
  });
});
