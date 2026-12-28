# ZARA 3D AI Robot — Architecture & Integration Guide

## Overview
**ZARA** is an original, rigged, 3D animated AI robot created with **Blender Python (`scripts/zara/build_zara.py`)** and integrated into the KSRCE Digital Mentor–Mentee React frontend using **Three.js**, **React Three Fiber v9**, and **@react-three/drei v10**.

## Asset Deliverables (`frontend/public/assets/zara/`)
- `zara.blend` — Original Blender source scene (meshes, PBR materials, textures, armature, lighting, NLA strips)
- `zara.glb` — Optimized combined GLB asset containing the full rig and all 13 named animation clips
- `animations/<clip>.glb` — 13 individual clip GLB exports (`idle`, `greeting`, `thinking`, `speaking`, `listening`, `pointing`, `explaining`, `thumbs_up`, `celebration`, `success`, `error`, `sleeping`, `working`)
- `textures/` — Generated PNG textures (`zara_holo_ui.png`, `zara_panel_detail.png`, `zara_emblem_badge.png`)

## Armature & Facial Rig (`Zara_Armature`)
- **Spine & Cape:** `Root` -> `Hips` -> `Torso` -> `Neck` -> `Head` + `Cape_Ctrl`
- **Facial Controls:** `EyeRound_L/R` (round cyan LED eyes), `EyeHappy_Ctrl` (`^ ^` happy crescent arcs), `EyeClosed_Ctrl` (`u u` resting/listening eyes), `MouthSmile_Ctrl`, `MouthSad_Ctrl`
- **Reaction Props:** `Prop_Sparkle`, `Prop_Question`, `Prop_WaveR`, `Prop_WaveL`, `Prop_Chart`, `Prop_Success`, `Prop_Error`, `Prop_Zzz`, `Prop_Confetti`, `Prop_Laptop`
- **Articulated Arms & Legs:** `Shoulder_L/R` -> `UpperArm_L/R` -> `Forearm_L/R` -> `Hand_L/R` -> `Thumb_L/R`, `Index_L/R`, `Fingers_L/R`; `LegHip_L/R` -> `Thigh_L/R` -> `Shin_L/R` -> `Foot_L/R`

## 13 Animation Clips
| Clip Name | Mode | Behavior |
|---|---|---|
| `idle` | Loop | Floating hover, chest breathing, subtle head look, natural blink |
| `greeting` | Once -> `idle` | Friendly right-arm wave & cheerful expression |
| `thinking` | Loop | Head tilt, right hand to chin, contemplative brows |
| `speaking` | Loop | Pulsing mouth LED, gentle nods, conversational hand gestures |
| `listening` | Loop | Forward attentive lean, widened cyan eyes |
| `pointing` | Once -> `idle` | Right arm & index finger extended |
| `explaining` | Once -> `idle` | Alternating open two-hand gestures |
| `thumbs_up` | Once -> `idle` | Raised right forearm, thumb extended, fingers curled |
| `celebration` | Once -> `idle` | Joyful hover hop and double-arm raise |
| `success` | Once -> `idle` | Emerald green LED eyes, positive nod |
| `error` | Once -> `idle` | Coral-red concerned LED eyes, worried brows, head shake |
| `sleeping` | Loop | Closed eyes, drooped head, slow breathing |
| `working` | Loop | Virtual holographic screen deployed, hands typing/tapping |

## React Three Fiber Integration (`frontend/src/components/zara/`)
- `ZaraController.ts` — Manages `THREE.AnimationMixer`, smooth `crossFadeTo` transitions, delta clamping, and one-shot return-to-idle.
- `useZaraAnimation.ts` — React hook wrapping `ZaraController` lifecycle and `playAnimation(name)`.
- `ZaraRobot.tsx` — Loads `/assets/zara/zara.glb` via `useGLTF` (`GLTFLoader`), binds `useZaraAnimation`, exposes `ZaraRobotHandle`.
- `ZaraScene.tsx` — Lazy-loaded R3F `<Canvas>` with `dpr={[1, 2]}`, `frameloop` visibility/viewport pausing (`IntersectionObserver` + `document.visibilityState`), `prefers-reduced-motion` support, and WebGL error boundary fallback.
- `AiAssistant.tsx` — Replaces the legacy floating PNG launcher with `<ZaraScene>` (`116px` desktop, `84px` mobile) and connects `greeting`, `thinking`, `speaking`, `listening`, and `error` directly to real chat state while preserving all backend APIs, chat history, and authentication.
