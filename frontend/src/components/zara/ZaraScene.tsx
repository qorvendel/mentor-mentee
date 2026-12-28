import React, { Component, Suspense, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { ZaraRobot, type ZaraRobotHandle } from './ZaraRobot';
import type { PlayAnimationOptions, ZaraAnimationName } from './ZaraController';

interface ErrorBoundaryState {
  hasError: boolean;
}

class ZaraWebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function isWebGLSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function ZaraFallbackBadge() {
  return (
    <span
      className="zara-webgl-fallback"
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
        borderRadius: '50%',
        background: 'linear-gradient(135deg, #0b2545 0%, #1d4ed8 100%)',
        color: '#67e8f9',
        fontWeight: 800,
        fontSize: '0.85rem',
        letterSpacing: '0.06em',
        border: '2px solid rgba(34, 211, 238, 0.6)',
      }}
    >
      ZARA
    </span>
  );
}

export interface ZaraSceneProps {
  animation?: ZaraAnimationName;
  size?: number;
  className?: string;
  interactive?: boolean;
}

/**
 * Lazy, performance-tuned React Three Fiber Canvas hosting the 3D ZARA robot.
 * Pauses rendering when the browser tab is hidden or the container is offscreen.
 */
export const ZaraScene = React.forwardRef<ZaraRobotHandle, ZaraSceneProps>(
  ({ animation = 'idle', size = 116, className = '' }, ref) => {
    const robotRef = useRef<ZaraRobotHandle>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [tabVisible, setTabVisible] = useState<boolean>(() =>
      typeof document === 'undefined' ? true : !document.hidden
    );
    const [inViewport, setInViewport] = useState<boolean>(true);
    const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false
    );
    const [webglAvailable] = useState<boolean>(() => isWebGLSupported());

    useImperativeHandle(
      ref,
      () => ({
        playAnimation: (name: ZaraAnimationName, options?: PlayAnimationOptions) =>
          robotRef.current?.playAnimation(name, options) ?? false,
        getAvailableAnimations: () => robotRef.current?.getAvailableAnimations() ?? [],
      }),
      []
    );

    useEffect(() => {
      if (typeof document === 'undefined') return;
      const onVis = () => setTabVisible(!document.hidden);
      document.addEventListener('visibilitychange', onVis);
      return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]) setInViewport(entries[0].isIntersecting);
        },
        { threshold: 0.05 }
      );
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    useEffect(() => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener?.('change', onChange);
      return () => mq.removeEventListener?.('change', onChange);
    }, []);

    const isRenderingActive = tabVisible && inViewport;

    if (!webglAvailable) {
      return (
        <div
          ref={containerRef}
          className={`zara-scene-container ${className}`.trim()}
          style={{ width: size, height: size }}
        >
          <ZaraFallbackBadge />
        </div>
      );
    }

    return (
      <div
        ref={containerRef}
        className={`zara-scene-container ${className}`.trim()}
        style={{
          width: size,
          height: size,
          position: 'relative',
          pointerEvents: 'none',
        }}
      >
        <ZaraWebGLErrorBoundary fallback={<ZaraFallbackBadge />}>
          <Canvas
            dpr={[1, 1.5]}
            frameloop={isRenderingActive ? 'always' : 'never'}
            camera={{ position: [0, 0.06, 2.55], fov: 36, near: 0.1, far: 25 }}
            gl={{
              alpha: true,
              antialias: true,
              powerPreference: 'low-power',
              preserveDrawingBuffer: true,
            }}
            style={{ width: '100%', height: '100%', background: 'transparent', pointerEvents: 'none' }}
          >
            {/* Rich 3-point + blue sky bounce & cyan rim lighting */}
            <ambientLight intensity={1.12} color="#f0f7ff" />
            <hemisphereLight args={['#e0f2fe', '#1e3a8a', 0.55]} />
            <directionalLight position={[2.2, 3.0, 2.8]} intensity={2.05} color="#ffffff" />
            <directionalLight position={[-2.4, 1.5, 1.8]} intensity={1.15} color="#60a5fa" />
            <pointLight position={[0, 1.8, -2.2]} intensity={1.85} distance={8} color="#00e5ff" />

            <Suspense fallback={null}>
              <ZaraRobot
                ref={robotRef}
                animation={animation}
                paused={!isRenderingActive}
                reducedMotion={reducedMotion}
              />
            </Suspense>
          </Canvas>
        </ZaraWebGLErrorBoundary>
      </div>
    );
  }
);

ZaraScene.displayName = 'ZaraScene';
