'use client';

import { useEffect, useRef } from 'react';

type Particle = {
  x: number;
  y: number;
  z: number;
  size: number;
  speed: number;
  phase: number;
  color: string;
};

const PARTICLE_COLORS = ['#93df8c', '#d7ad52', '#f1f5ee'];

export function Particles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const pointer = { x: -10_000, y: -10_000 };
    const particles: Particle[] = [];
    let animationFrame = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;

    const resize = () => {
      pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * pixelRatio;
      canvas.height = height * pixelRatio;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      if (particles.length === 0) {
        for (let index = 0; index < 240; index += 1) {
          const z = Math.random();
          particles.push({
            x: Math.random() * width,
            y: Math.random() * height,
            z,
            size: 0.7 + z * 2.8,
            speed: 0.08 + z * 0.24,
            phase: Math.random() * Math.PI * 2,
            color: PARTICLE_COLORS[Math.random() < 0.4 ? (Math.random() < 0.55 ? 0 : 1) : 2],
          });
        }
      }
    };

    const updatePointer = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    const clearPointer = () => {
      pointer.x = -10_000;
      pointer.y = -10_000;
    };

    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      for (const particle of particles) {
        const drift = time * particle.speed * 0.001;
        particle.y -= particle.speed;
        particle.x += Math.sin(drift + particle.phase) * 0.08;
        if (particle.y < -10) particle.y = height + 10;

        const dx = particle.x - pointer.x;
        const dy = particle.y - pointer.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 180 && distance > 0) {
          const force = ((180 - distance) / 180) * (1.5 + particle.z * 7);
          particle.x += (dx / distance) * force;
          particle.y += (dy / distance) * force;
        }

        const alpha = 0.14 + particle.z * 0.58;
        const radius = particle.size * (0.8 + Math.sin(time * 0.0015 + particle.phase) * 0.12);
        context.beginPath();
        context.fillStyle = `${particle.color}${Math.round(alpha * 255)
          .toString(16)
          .padStart(2, '0')}`;
        context.shadowBlur = particle.z > 0.55 ? 10 : 4;
        context.shadowColor = particle.color;
        context.arc(particle.x, particle.y, radius, 0, Math.PI * 2);
        context.fill();
      }
      context.shadowBlur = 0;
      animationFrame = requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', updatePointer, { passive: true });
    window.addEventListener('pointerleave', clearPointer);
    animationFrame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(animationFrame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', updatePointer);
      window.removeEventListener('pointerleave', clearPointer);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[linear-gradient(135deg,#080a09_0%,#0c1510_48%,#080a09_100%)]"
      aria-hidden="true"
    />
  );
}
