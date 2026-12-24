'use client';

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { PanoramaSpotLink, TableStatus } from '@shabankyo/shared';

export interface Floor360PinNode {
  id: string;
  tableNumber: number;
  label: string | null;
  minSeats: number;
  seats: number;
  zoneName?: string;
  status: TableStatus;
  reservedTime?: string | null;
  panoYaw: number | null;
  panoPitch: number | null;
  panoSpotId?: string | null;
  viewPhotoUrl?: string | null;
}

export interface Floor360CanvasProps {
  panorama360Url: string;
  pins: Floor360PinNode[];
  links?: PanoramaSpotLink[];
  mode: 'public' | 'calibrate';
  fov: number;
  resetSignal: number;
  focusTarget: { yaw: number; pitch: number; seq: number } | null;
  partySize?: number;
  selectedTableNumber?: number | null;
  pinningTableId?: string | null;
  pinningLinkActive?: boolean;
  reducedMotion?: boolean;
  pinButtonRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
  linkButtonRefs?: MutableRefObject<Map<string, HTMLButtonElement>>;
  onPinPoint?: (tableId: string, yaw: number, pitch: number) => void;
  onPinLinkPoint?: (yaw: number, pitch: number) => void;
  onCameraChange?: (yaw: number, pitch: number) => void;
}

export function sphericalToCartesian(yawDeg: number, pitchDeg: number, radius = 44): THREE.Vector3 {
  const yaw = THREE.MathUtils.degToRad(yawDeg);
  const pitch = THREE.MathUtils.degToRad(pitchDeg);
  const cosP = Math.cos(pitch);
  return new THREE.Vector3(
    radius * cosP * Math.sin(yaw),
    radius * Math.sin(pitch),
    -radius * cosP * Math.cos(yaw),
  );
}

export function cartesianToSpherical(point: THREE.Vector3): { yaw: number; pitch: number } {
  const len = Math.max(0.0001, point.length());
  const ratio = Math.max(-1, Math.min(1, point.y / len));
  const pitch = THREE.MathUtils.radToDeg(Math.asin(ratio));
  const yaw = THREE.MathUtils.radToDeg(Math.atan2(point.x, -point.z));
  return {
    yaw: Math.round(yaw * 10) / 10,
    pitch: Math.round(Math.max(-80, Math.min(80, pitch)) * 10) / 10,
  };
}

function buildFallbackPanoramaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#2B2724';
    ctx.fillRect(0, 0, 1024, 240);
    ctx.fillStyle = '#4A4139';
    ctx.fillRect(0, 240, 1024, 272);
    ctx.fillStyle = '#9E1B1B';
    ctx.fillRect(0, 232, 1024, 16);
    ctx.fillStyle = '#DDD6C9';
    for (let x = 64; x < 1024; x += 128) {
      ctx.fillRect(x, 120, 4, 120);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface SceneProps {
  panorama360Url: string;
  pins: Floor360PinNode[];
  links: PanoramaSpotLink[];
  fov: number;
  resetSignal: number;
  focusTarget: { yaw: number; pitch: number; seq: number } | null;
  mode: 'public' | 'calibrate';
  pinningTableId?: string | null;
  pinningLinkActive?: boolean;
  reducedMotion?: boolean;
  pinButtonRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
  linkButtonRefs?: MutableRefObject<Map<string, HTMLButtonElement>>;
  onPinPoint?: (tableId: string, yaw: number, pitch: number) => void;
  onPinLinkPoint?: (yaw: number, pitch: number) => void;
  onCameraChange?: (yaw: number, pitch: number) => void;
  camAnglesRef: MutableRefObject<{ yaw: number; pitch: number; targetYaw: number; targetPitch: number }>;
}

function PanoramaScene({
  panorama360Url,
  pins,
  links,
  fov,
  resetSignal,
  focusTarget,
  mode,
  pinningTableId,
  pinningLinkActive,
  reducedMotion,
  pinButtonRefs,
  linkButtonRefs,
  onPinPoint,
  onPinLinkPoint,
  onCameraChange,
  camAnglesRef,
}: SceneProps) {
  const { camera, size } = useThree();
  const [texture, setTexture] = useState<THREE.Texture>(() => buildFallbackPanoramaTexture());

  useEffect(() => {
    let active = true;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      panorama360Url,
      (loaded) => {
        if (!active) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.ClampToEdgeWrapping;
        setTexture(loaded);
      },
      undefined,
      () => {
        // Keep architectural fallback texture if remote/local image fails
      },
    );
    return () => {
      active = false;
    };
  }, [panorama360Url]);

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }, [camera, fov]);

  useEffect(() => {
    if (resetSignal > 0) {
      camAnglesRef.current.targetYaw = 0;
      camAnglesRef.current.targetPitch = -12;
      if (reducedMotion) {
        camAnglesRef.current.yaw = 0;
        camAnglesRef.current.pitch = -12;
      }
    }
  }, [resetSignal, camAnglesRef, reducedMotion]);

  useEffect(() => {
    if (!focusTarget) return;
    camAnglesRef.current.targetYaw = focusTarget.yaw;
    camAnglesRef.current.targetPitch = Math.max(-65, Math.min(65, focusTarget.pitch));
    if (reducedMotion) {
      camAnglesRef.current.yaw = focusTarget.yaw;
      camAnglesRef.current.pitch = camAnglesRef.current.targetPitch;
    }
  }, [focusTarget, camAnglesRef, reducedMotion]);

  const pinVectors = useMemo(
    () =>
      pins
        .filter((p) => p.panoYaw != null && p.panoPitch != null)
        .map((p) => ({
          id: p.id,
          vec: sphericalToCartesian(p.panoYaw!, p.panoPitch!, 44),
        })),
    [pins],
  );

  const linkVectors = useMemo(
    () =>
      links.map((l, idx) => ({
        key: `${l.targetSpotId}:${idx}`,
        vec: sphericalToCartesian(l.yaw, l.pitch, 43),
      })),
    [links],
  );

  const lookVec = useMemo(() => new THREE.Vector3(), []);
  const projVec = useMemo(() => new THREE.Vector3(), []);
  const camDir = useMemo(() => new THREE.Vector3(), []);
  const pinDir = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const st = camAnglesRef.current;
    const ease = reducedMotion ? 1 : 0.16;

    let diffYaw = st.targetYaw - st.yaw;
    while (diffYaw > 180) diffYaw -= 360;
    while (diffYaw < -180) diffYaw += 360;

    st.yaw += diffYaw * ease;
    st.pitch += (st.targetPitch - st.pitch) * ease;

    const target = sphericalToCartesian(st.yaw, st.pitch, 10);
    lookVec.copy(target);
    camera.position.set(0, 0, 0);
    camera.lookAt(lookVec);
    camera.updateMatrixWorld();
    onCameraChange?.(Math.round(st.yaw), Math.round(st.pitch));

    camera.getWorldDirection(camDir);
    for (const item of pinVectors) {
      const btn = pinButtonRefs.current.get(item.id);
      if (!btn) continue;

      pinDir.copy(item.vec).normalize();
      if (pinDir.dot(camDir) <= 0.15) {
        btn.style.display = 'none';
        continue;
      }

      projVec.copy(item.vec).project(camera);
      const px = ((projVec.x + 1) / 2) * size.width;
      const py = ((-projVec.y + 1) / 2) * size.height;

      if (px < -60 || px > size.width + 60 || py < -40 || py > size.height + 60) {
        btn.style.display = 'none';
        continue;
      }

      btn.style.display = 'inline-flex';
      btn.style.left = `${px}px`;
      btn.style.top = `${py}px`;
    }

    if (linkButtonRefs) {
      for (const l of linkVectors) {
        const lbtn = linkButtonRefs.current.get(l.key);
        if (!lbtn) continue;
        pinDir.copy(l.vec).normalize();
        if (pinDir.dot(camDir) <= 0.15) {
          lbtn.style.display = 'none';
          continue;
        }
        projVec.copy(l.vec).project(camera);
        const px = ((projVec.x + 1) / 2) * size.width;
        const py = ((-projVec.y + 1) / 2) * size.height;
        if (px < -80 || px > size.width + 80 || py < -40 || py > size.height + 60) {
          lbtn.style.display = 'none';
          continue;
        }
        lbtn.style.display = 'inline-flex';
        lbtn.style.left = `${px}px`;
        lbtn.style.top = `${py}px`;
      }
    }
  });

  const handleSphereClick = (e: ThreeEvent<MouseEvent>) => {
    if (mode !== 'calibrate' || e.delta > 6) return;
    if (pinningLinkActive) {
      e.stopPropagation();
      const { yaw, pitch } = cartesianToSpherical(e.point);
      onPinLinkPoint?.(yaw, pitch);
      return;
    }
    if (!pinningTableId) return;
    e.stopPropagation();
    const { yaw, pitch } = cartesianToSpherical(e.point);
    onPinPoint?.(pinningTableId, yaw, pitch);
  };

  return (
    <mesh scale={[-1, 1, 1]} onClick={handleSphereClick}>
      <sphereGeometry args={[50, 60, 40]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} />
    </mesh>
  );
}

export default function Floor360Canvas({
  panorama360Url,
  pins,
  links = [],
  mode,
  fov,
  resetSignal,
  focusTarget,
  pinningTableId,
  pinningLinkActive,
  reducedMotion,
  pinButtonRefs,
  linkButtonRefs,
  onPinPoint,
  onPinLinkPoint,
  onCameraChange,
}: Floor360CanvasProps) {
  const camAnglesRef = useRef({ yaw: 0, pitch: -12, targetYaw: 0, targetPitch: -12 });
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  return (
    <div
      className="w-full h-full"
      onPointerDown={(e) => {
        dragRef.current = {
          x: e.clientX,
          y: e.clientY,
          yaw: camAnglesRef.current.targetYaw,
          pitch: camAnglesRef.current.targetPitch,
        };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return;
        const dx = e.clientX - dragRef.current.x;
        const dy = e.clientY - dragRef.current.y;
        const sensitivity = (fov / 68) * 0.22;
        camAnglesRef.current.targetYaw = dragRef.current.yaw - dx * sensitivity;
        camAnglesRef.current.targetPitch = Math.max(
          -65,
          Math.min(65, dragRef.current.pitch + dy * sensitivity),
        );
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') camAnglesRef.current.targetYaw -= 15;
        else if (e.key === 'ArrowRight') camAnglesRef.current.targetYaw += 15;
        else if (e.key === 'ArrowUp')
          camAnglesRef.current.targetPitch = Math.min(65, camAnglesRef.current.targetPitch + 10);
        else if (e.key === 'ArrowDown')
          camAnglesRef.current.targetPitch = Math.max(-65, camAnglesRef.current.targetPitch - 10);
      }}
      tabIndex={0}
      aria-label="Interactive 360 degree dining room view. Use arrow keys or drag to look around."
    >
      <Canvas dpr={[1, 1.5]} camera={{ fov, near: 0.1, far: 100, position: [0, 0, 0] }}>
        <PanoramaScene
          panorama360Url={panorama360Url}
          pins={pins}
          links={links}
          fov={fov}
          resetSignal={resetSignal}
          focusTarget={focusTarget}
          mode={mode}
          pinningTableId={pinningTableId}
          pinningLinkActive={pinningLinkActive}
          reducedMotion={reducedMotion}
          pinButtonRefs={pinButtonRefs}
          linkButtonRefs={linkButtonRefs}
          onPinPoint={onPinPoint}
          onPinLinkPoint={onPinLinkPoint}
          onCameraChange={onCameraChange}
          camAnglesRef={camAnglesRef}
        />
      </Canvas>
    </div>
  );
}
