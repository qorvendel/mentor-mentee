import * as THREE from 'three';

export const ZARA_ANIMATIONS = [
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
] as const;

export type ZaraAnimationName = (typeof ZARA_ANIMATIONS)[number];

export const ZARA_LOOPING_CLIPS = new Set<ZaraAnimationName>([
  'idle',
  'thinking',
  'speaking',
  'listening',
  'sleeping',
  'working',
  'calm',
]);

export interface PlayAnimationOptions {
  fadeDuration?: number;
  loop?: boolean;
  returnTo?: ZaraAnimationName;
  forceRestart?: boolean;
}

/**
 * Programmatic Three.js AnimationMixer controller for the 3D ZARA robot.
 * Manages all 13 exported GLB animation clips with smooth cross-fades and
 * automatic return-to-idle for one-shot expressions.
 */
export class ZaraController {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<ZaraAnimationName, THREE.AnimationAction>();
  private currentClip: ZaraAnimationName | null = null;
  private returnClip: ZaraAnimationName = 'idle';
  private activeFadeDuration = 0.35;
  private disposed = false;

  private readonly onFinished = (event: { action: THREE.AnimationAction }) => {
    if (this.disposed) return;
    const finishedName = event.action.getClip().name as ZaraAnimationName;
    if (finishedName === this.currentClip && !ZARA_LOOPING_CLIPS.has(finishedName)) {
      this.playAnimation(this.returnClip, { fadeDuration: 0.3 });
    }
  };

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    this.mixer.addEventListener('finished', this.onFinished as any);

    for (const clip of clips) {
      const name = clip.name as ZaraAnimationName;
      if (ZARA_ANIMATIONS.includes(name)) {
        const action = this.mixer.clipAction(clip);
        this.actions.set(name, action);
      }
    }
  }

  public getAvailableAnimations(): ZaraAnimationName[] {
    return Array.from(this.actions.keys());
  }

  public getCurrentAnimation(): ZaraAnimationName | null {
    return this.currentClip;
  }

  public playAnimation(
    name: ZaraAnimationName,
    options: PlayAnimationOptions = {}
  ): boolean {
    if (this.disposed) return false;
    const nextAction = this.actions.get(name) ?? this.actions.get('idle');
    if (!nextAction) return false;

    const resolvedName = (this.actions.has(name) ? name : 'idle') as ZaraAnimationName;
    const fadeDuration = options.fadeDuration ?? this.activeFadeDuration;
    const shouldLoop = options.loop ?? ZARA_LOOPING_CLIPS.has(resolvedName);
    this.returnClip = options.returnTo ?? 'idle';

    if (this.currentClip === resolvedName && !options.forceRestart) {
      return true;
    }

    for (const [clipName, action] of this.actions.entries()) {
      if (clipName !== resolvedName && action.isRunning()) {
        action.fadeOut(fadeDuration);
      }
    }

    nextAction.stopFading();
    nextAction.stopWarping();
    nextAction.reset();
    nextAction.setLoop(shouldLoop ? THREE.LoopRepeat : THREE.LoopOnce, shouldLoop ? Infinity : 1);
    nextAction.clampWhenFinished = !shouldLoop;
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(1);
    nextAction.setEffectiveWeight(1);
    nextAction.fadeIn(fadeDuration).play();

    this.currentClip = resolvedName;
    return true;
  }

  public update(deltaSeconds: number): void {
    if (this.disposed) return;
    // Clamp large frame gaps (e.g. after tab switch) to avoid animation jumps
    const safeDelta = Math.min(Math.max(deltaSeconds, 0), 0.1);
    this.mixer.update(safeDelta);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.removeEventListener('finished', this.onFinished as any);
    this.mixer.stopAllAction();
    this.actions.clear();
  }
}
