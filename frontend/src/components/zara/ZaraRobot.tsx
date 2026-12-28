import React, { useEffect, useImperativeHandle, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { useZaraAnimation } from './useZaraAnimation';
import type { PlayAnimationOptions, ZaraAnimationName } from './ZaraController';

export const ZARA_GLB_URL = '/assets/zara/zara.glb';

export interface ZaraRobotHandle {
  playAnimation: (name: ZaraAnimationName, options?: PlayAnimationOptions) => boolean;
  getAvailableAnimations: () => ZaraAnimationName[];
}

interface ZaraRobotProps {
  animation?: ZaraAnimationName;
  paused?: boolean;
  reducedMotion?: boolean;
  scale?: number;
  position?: [number, number, number];
}

export const ZaraRobot = React.forwardRef<ZaraRobotHandle, ZaraRobotProps>(
  ({ animation = 'idle', paused = false, reducedMotion = false, scale = 0.96, position = [0, -0.68, 0] }, ref) => {
    const gltf = useGLTF(ZARA_GLB_URL);

    // Clone scene with SkeletonUtils so SkinnedMesh skeletons rebind to cloned bones
    const clonedScene = useMemo(() => {
      const root = SkeletonUtils.clone(gltf.scene);
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.frustumCulled = false;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (mat && 'emissive' in mat) {
              const std = mat as THREE.MeshStandardMaterial;
              if (std.emissiveIntensity > 0) {
                // Keep vibrant cyan/green/red LED colors saturated rather than tone-mapped to white
                std.toneMapped = false;
                std.emissiveIntensity = Math.min(std.emissiveIntensity, 1.35);
              }
            }
          }
        }
      });
      return root;
    }, [gltf.scene]);

    const { playAnimation, updateMixer, getAvailableAnimations } = useZaraAnimation(
      clonedScene,
      gltf.animations,
      animation
    );

    useImperativeHandle(
      ref,
      () => ({
        playAnimation,
        getAvailableAnimations,
      }),
      [playAnimation, getAvailableAnimations]
    );

    useEffect(() => {
      playAnimation(animation);
    }, [animation, playAnimation]);

    useFrame((_state, delta) => {
      if (typeof window !== 'undefined') {
        const w = window as any;
        w.__zaraDiag = { anim: animation, paused, frames: (w.__zaraDiag?.frames || 0) + 1, clips: getAvailableAnimations().length };
      }
      if (paused) return;
      // Under reduced motion, dampen idle motion while allowing state/reaction transitions to complete
      const effectiveDelta = reducedMotion && animation === 'idle' ? delta * 0.25 : delta;
      updateMixer(effectiveDelta);
    });

    return (
      <group position={position} scale={scale} rotation={[0, -0.18, 0]}>
        <primitive object={clonedScene} />
      </group>
    );
  }
);

ZaraRobot.displayName = 'ZaraRobot';

// Preload helper so parent components can warm the GLB on idle
export function preloadZaraModel(): void {
  useGLTF.preload(ZARA_GLB_URL);
}
