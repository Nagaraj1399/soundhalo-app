import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { HaloPlan } from '../shared/halo';
import { createPerson, type PersonRig } from './person';

const GREEN = 0x39ff88;
const MEN = 4;

/** Halo as a 3D figure filling one real screen: he dances in the show, runs to the clear side in a fire, waits when no door is clear. */
export default function HaloStage({ plan, onReady }: { plan: HaloPlan; onReady: (ok: boolean) => void }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const planRef = useRef(plan);
  planRef.current = plan;
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    const host = hostRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      ready.current(false); // old TV box: the flat drawing underneath stays
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const gpu = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
    const gpuName = gpu ? String(renderer.getContext().getParameter(gpu.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpuName)) renderer.setPixelRatio(0.7);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.style.display = 'block';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bg = new THREE.Color(0x140a24);
    scene.background = bg;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    const hemi = new THREE.HemisphereLight(0xbfffd9, 0x06351a, 0.9);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(3, 5, 6);
    const rim = new THREE.DirectionalLight(GREEN, 3);
    rim.position.set(-4, 3, -5);
    scene.add(hemi, key, rim);

    const floorMat = new THREE.MeshBasicMaterial({ color: 0x150b2a });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 14), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = -3;
    scene.add(floor);

    // Beams fade out towards the floor
    const fade = document.createElement('canvas');
    fade.width = 4;
    fade.height = 128;
    const fc = fade.getContext('2d')!;
    const grad = fc.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#fff');
    grad.addColorStop(1, '#000');
    fc.fillStyle = grad;
    fc.fillRect(0, 0, 4, 128);
    const fadeTex = new THREE.CanvasTexture(fade);
    const grid = new THREE.GridHelper(60, 60, 0xffffff, 0xffffff);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.09;
    grid.position.y = 0.004;
    scene.add(grid);

    const beamGeo = new THREE.ConeGeometry(1.1, 7, 32, 1, true).translate(0, -3.5, 0);
    const beams = [0xff4fa3, 0x7a5cff, 0x2bb8ff, 0xffb13d, 0xff4fa3].map((color, i) => {
      const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color, alphaMap: fadeTex, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set((i - 2) * 2.1, 5.2, -2.6);
      scene.add(m);
      return m;
    });

    const suit = new THREE.MeshStandardMaterial({ color: 0x0b8f45, emissive: 0x0fd062, emissiveIntensity: 0.42, roughness: 0.32 });
    const crownGeo = new THREE.TorusGeometry(0.2, 0.024, 10, 48);
    const crownMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const men: PersonRig[] = [];
    for (let i = 0; i < MEN; i++) {
      const rig = createPerson({ role: 'deaf', castShadow: false });
      rig.actor.traverse((o) => { if (o instanceof THREE.Mesh) o.material = suit; });
      const crown = new THREE.Mesh(crownGeo, crownMat);
      crown.rotation.x = Math.PI / 2 - 0.22;
      crown.position.y = 1.88;
      rig.actor.add(crown);
      scene.add(rig.root);
      men.push(rig);
    }

    let half = 3;
    const fit = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      // Tall phone screens need a wider view so two figures still fit
      camera.fov = w > h ? 30 : 44;
      camera.position.set(0, 1.25, 5.6);
      camera.lookAt(0, 0.98, 0);
      camera.updateProjectionMatrix();
      half = Math.tan((camera.fov * Math.PI) / 360) * 5.6 * camera.aspect;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    fit();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw);
      const t = ms / 1000;
      const p = planRef.current;
      const show = p.mode === 'show';
      bg.setHex(show ? 0x140a24 : p.mode === 'run' ? 0x02170c : p.mode === 'wait' ? 0x1a1204 : 0x000000);
      floorMat.color.setHex(show ? 0x150b2a : p.mode === 'run' ? 0x021a0c : 0x140d03);
      floor.visible = grid.visible = p.mode !== 'off';
      beams.forEach((b, i) => {
        b.visible = show;
        b.rotation.z = reducedMotion ? 0 : Math.sin(t * 1.2 + i * 1.7) * 0.5;
      });
      for (const m of men) m.root.visible = false;
      if (p.mode === 'show') {
        men[0].applyPose({ pose: 'dancing', x: 0, z: 0, yaw: Math.sin(t * 0.7) * 0.5, time: t, showHalo: false, reducedMotion });
        men[0].root.visible = true;
      } else if (p.mode === 'wait') {
        men[0].applyPose({ pose: 'waving', x: 0, z: 0, yaw: 0, time: t, showHalo: false, reducedMotion });
        men[0].root.visible = true;
      } else if (p.mode === 'run') {
        const both = p.directions.length === 2;
        const edge = half + 0.9;
        men.forEach((m, k) => {
          const dir = p.directions[both ? k % 2 : 0] === 'right' ? 1 : -1;
          const lane = both ? edge : edge * 2;
          const count = both ? MEN / 2 : Math.max(1, Math.min(MEN, Math.round(lane / 1.9)));
          const place = both ? k >> 1 : k;
          if (place >= count) return;
          const d = t * 2.7 + (place * lane) / count;
          const x = (both ? 0 : -dir * edge) + dir * (d % lane);
          m.applyPose({ pose: 'running', x, z: 0, yaw: dir * (Math.PI / 2 - 0.28), walkDistance: d, time: t, showHalo: false, reducedMotion });
          m.root.visible = true;
        });
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(draw);
    ready.current(true);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      for (const m of men) m.dispose();
      for (const b of beams) (b.material as THREE.Material).dispose();
      grid.dispose();
      for (const x of [fadeTex, floor.geometry, floorMat, beamGeo, suit, crownGeo, crownMat]) x.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={hostRef} className="absolute inset-0" aria-hidden="true" />;
}
