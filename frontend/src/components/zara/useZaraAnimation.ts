import { useCallback, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { ZaraController, type PlayAnimationOptions, type ZaraAnimationName } from './ZaraController';

export interface UseZaraAnimationResult {
  playAnimation: (name: ZaraAnimationName, options?: PlayAnimationOptions) => boolean;
  updateMixer: (delta: number) => void;
  getAvailableAnimations: () => ZaraAnimationName[];
}

/**
 * React hook binding a GLTF scene & animation clips to a ZaraController.
 * Handles clip transitions, automatic disposal, and initial animation playback.
 */
export function useZaraAnimation(
  scene: THREE.Object3D | null | undefined,
  animations: THREE.AnimationClip[],
  initialAnimation: ZaraAnimationName = 'idle'
): UseZaraAnimationResult {
  const controllerRef = useRef<ZaraController | null>(null);

  useEffect(() => {
    if (!scene || !animations || animations.length === 0) {
      return;
    }

    const controller = new ZaraController(scene, animations);
    controllerRef.current = controller;
    controller.playAnimation(initialAnimation, { fadeDuration: 0.15 });

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [scene, animations]);

  const playAnimation = useCallback(
    (name: ZaraAnimationName, options?: PlayAnimationOptions) => {
      if (!controllerRef.current) return false;
      return controllerRef.current.playAnimation(name, options);
    },
    []
  );

  const updateMixer = useCallback((delta: number) => {
    controllerRef.current?.update(delta);
  }, []);

  const getAvailableAnimations = useCallback((): ZaraAnimationName[] => {
    return controllerRef.current?.getAvailableAnimations() ?? [];
  }, []);

  return {
    playAnimation,
    updateMixer,
    getAvailableAnimations,
  };
}
