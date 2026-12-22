'use client';

import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float } from '@react-three/drei';
import * as THREE from 'three';
import type { ThemeTokens } from '@shabankyo/shared';

interface Props {
  tokens: ThemeTokens;
}

function RamenBowlSculpture({ tokens }: Props) {
  const groupRef = useRef<THREE.Group | null>(null);
  const bowlProfile = useMemo(
    () =>
      [
        [0.01, -0.55],
        [0.65, -0.55],
        [0.72, -0.4],
        [1.22, 0.0],
        [1.36, 0.45],
        [1.26, 0.45],
        [1.12, 0.04],
        [0.62, -0.35],
        [0.01, -0.35],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
    [],
  );

  useFrame((_, delta) => {
    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.28;
    }
  });

  return (
    <Float speed={1.4} rotationIntensity={0.2} floatIntensity={0.35}>
      <group ref={groupRef} position={[1.45, 0.1, 0]} rotation={[0.25, -0.4, 0]}>
        {/* Outer lacquer bowl */}
        <mesh position={[0, -0.25, 0]}>
          <latheGeometry args={[bowlProfile, 40]} />
          <meshStandardMaterial color={tokens.crimson} roughness={0.55} metalness={0.05} />
        </mesh>

        {/* Bowl base ring */}
        <mesh position={[0, -0.58, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.62, 0.65, 0.1, 32]} />
          <meshStandardMaterial color={tokens.canvas} roughness={0.7} />
        </mesh>

        {/* Broth disc */}
        <mesh position={[0, 0.18, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.14, 36]} />
          <meshStandardMaterial color={tokens.linen} roughness={0.85} />
        </mesh>

        {/* Pair of chopsticks resting across the rim */}
        <mesh position={[0.15, 0.56, 0.12]} rotation={[0.08, 0.42, Math.PI / 2 - 0.1]}>
          <cylinderGeometry args={[0.022, 0.036, 2.75, 16]} />
          <meshStandardMaterial color={tokens.canvas} roughness={0.6} />
        </mesh>
        <mesh position={[0.18, 0.58, -0.06]} rotation={[-0.06, 0.3, Math.PI / 2 - 0.1]}>
          <cylinderGeometry args={[0.022, 0.036, 2.75, 16]} />
          <meshStandardMaterial color={tokens.canvas} roughness={0.6} />
        </mesh>

        {/* Minimalist three-cities geometric accents */}
        <mesh position={[-1.4, 0.75, -0.5]}>
          <torusGeometry args={[0.24, 0.045, 14, 36]} />
          <meshStandardMaterial color={tokens.reserved} roughness={0.7} />
        </mesh>
        <mesh position={[1.35, -0.55, 0.4]}>
          <octahedronGeometry args={[0.2, 0]} />
          <meshStandardMaterial color={tokens.ok} roughness={0.7} />
        </mesh>
      </group>
    </Float>
  );
}

export default function HeroThreeCanvas({ tokens }: Props) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 0.8, 4.6], fov: 36 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
    >
      <ambientLight intensity={0.95} />
      <directionalLight position={[4, 6, 5]} intensity={1.1} />
      <directionalLight position={[-4, -2, -3]} intensity={0.35} />
      <RamenBowlSculpture tokens={tokens} />
    </Canvas>
  );
}
