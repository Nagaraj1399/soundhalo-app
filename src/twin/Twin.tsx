import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  DEFAULT_LAYOUT,
  findRoute,
  isRoom,
  layoutColumns,
  roomPlace,
  zones,
  type GuestStatus,
  type Layout,
  type Route,
  type Zone,
} from '../shared/building';
import { FloorMap2D, type TwinGuest, type TwinProps, type TwinWalker } from './FloorMap2D';

export type { TwinGuest, TwinProps, TwinWalker };

const CELL_W = 2.0;
const STAIR_W = 2.2;
const CORR_D = 1.9;
const ROOM_D = 2.35;
const WALL_H = 1.05;
const WALL_T = 0.12;
const DOOR_W = 0.72;
const PLINTH_H = 0.24;
const TABLE_COLOR = 0x111412;

const _vec2 = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
_raycaster.layers.set(1);

const STATUS_COLORS: Record<GuestStatus, number> = {
  ready: 0xf4f6f2,
  alerted: 0xf5b942,
  safe: 0x52c443,
  no_answer: 0xe34b42,
};

function detectWebGL(): { supported: boolean; software: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return { supported: false, software: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return {
      supported: true,
      software: /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu),
    };
  } catch {
    return { supported: false, software: true };
  }
}

/** Converts column index (0 = stairs A, 1..cols = corridor, cols+1 = stairs B) to centered world X. */
function columnToX(col: number, cols: number): number {
  const center = (cols + 1) / 2;
  if (col <= 0) return -((cols * CELL_W) / 2 + STAIR_W / 2);
  if (col >= cols + 1) return (cols * CELL_W) / 2 + STAIR_W / 2;
  return (col - center) * CELL_W;
}

function createLabelTexture(text: string, maxAniso: number, bold = true, bg = 'transparent', fg = '#d8dfd2'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  if (bg !== 'transparent') {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.fillStyle = fg;
  const fontSize = text.length > 5 ? 44 : text.length > 3 ? 56 : 72;
  ctx.font = `${bold ? '700' : '600'} ${fontSize}px "Red Hat Display", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createSmokeCloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  const puffs = [
    [64, 66, 48, 0.55],
    [46, 56, 36, 0.48],
    [82, 58, 34, 0.45],
    [62, 46, 32, 0.42],
  ];
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y, 4, x, y, r);
    g.addColorStop(0, `rgba(176, 182, 178, ${a})`);
    g.addColorStop(0.55, `rgba(128, 134, 130, ${a * 0.55})`);
    g.addColorStop(1, 'rgba(90, 96, 92, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.45, midRgba);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRouteFlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3d8f2c';
  ctx.fillRect(0, 0, 256, 32);
  // Soft directional light pulse repeating along U
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(134, 240, 108, 0.1)');
  g.addColorStop(0.35, 'rgba(134, 240, 108, 0.35)');
  g.addColorStop(0.62, 'rgba(196, 255, 178, 1)');
  g.addColorStop(0.76, 'rgba(134, 240, 108, 0.25)');
  g.addColorStop(1, 'rgba(134, 240, 108, 0.1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 4, 256, 24);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Builds a subdivided ribbon BufferGeometry following 2D XZ points so drawRange can reveal it progressively. */
function buildRouteRibbon(points: { x: number; z: number }[], width = 0.26): { geo: THREE.BufferGeometry; totalLen: number; indexCount: number } {
  const sampled: { x: number; z: number; dist: number }[] = [];
  let totalLen = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen < 1e-4) continue;
    const steps = Math.max(4, Math.ceil(segLen * 6));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      sampled.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dist: totalLen + segLen * t });
    }
    totalLen += segLen;
  }
  const last = points[points.length - 1];
  sampled.push({ x: last.x, z: last.z, dist: totalLen });

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const half = width / 2;

  for (let i = 0; i < sampled.length; i++) {
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(sampled.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    // Perpendicular on XZ
    const px = -dz * half;
    const pz = dx * half;
    const u = sampled[i].dist / 2.2;
    positions.push(sampled[i].x - px, 0.045, sampled[i].z - pz);
    positions.push(sampled[i].x + px, 0.045, sampled[i].z + pz);
    uvs.push(u, 0, u, 1);
    if (i < sampled.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { geo, totalLen, indexCount: indices.length };
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.Sprite;
    if ('geometry' in mesh && mesh.geometry) {
      mesh.geometry.dispose();
    }
    if ('material' in mesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.emissiveMap?.dispose();
        m.dispose();
      }
    }
  });
}

interface SmokeCloudUnit {
  group: THREE.Group;
  amberGlow: THREE.Mesh;
  puffs: { sprite: THREE.Sprite; baseX: number; baseY: number; baseZ: number; phase: number; speed: number; baseScale: number }[];
  growth: number;
  active: boolean;
}

interface GuestVisual {
  group: THREE.Group;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  phase: number;
}

interface RouteVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  tex: THREE.CanvasTexture;
  indexCount: number;
  progress: number;
  fading: boolean;
  opacity: number;
  key: string;
}

export default function Twin(props: TwinProps) {
  const [webglOk, setWebglOk] = useState(() => detectWebGL().supported);
  const mountRef = useRef<HTMLDivElement>(null);

  // Keep latest props in refs so the Three.js instance stays mounted and never recreates WebGL context on prop change.
  const propsRef = useRef(props);
  propsRef.current = props;

  const sceneSyncRef = useRef<{
    rebuildLayout: (layout: Layout, animateWalls: boolean) => void;
    syncDynamic: () => void;
    fitCamera: () => void;
  } | null>(null);

  const layoutKey = `${props.layout.floor}|${props.layout.top.join(',')}|${props.layout.bottom.join(',')}`;
  const prevBuildSeedRef = useRef(props.buildSeed ?? 0);

  useEffect(() => {
    if (!webglOk) return;
    const container = mountRef.current;
    if (!container) return;

    const { supported, software: isSoftwareGl } = detectWebGL();
    if (!supported) {
      setWebglOk(false);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglOk(false);
      return;
    }

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    const onMotionChange = (e: MediaQueryListEvent) => { reducedMotion = e.matches; };
    reducedMotionQuery.addEventListener('change', onMotionChange);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(TABLE_COLOR, 1);

    const canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'block h-full w-full touch-none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglOk(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(TABLE_COLOR);
    scene.fog = new THREE.FogExp2(TABLE_COLOR, 0.014);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.35;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, 1.6, 0.2, 120);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minPolarAngle = 0.24;
    controls.maxPolarAngle = 1.16;
    controls.minAzimuthAngle = -0.95;
    controls.maxAzimuthAngle = 0.95;

    // Night-lit studio lighting rig
    const hemi = new THREE.HemisphereLight(0x8fa9bc, 0x111412, 0.58);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffeed4, 1.45);
    keyLight.position.set(6, 13, 8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 40;
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6b8aa1, 0.48);
    rimLight.position.set(-10, 7, -9);
    scene.add(rimLight);

    // Dark green-black architectural model table
    const tableGeo = new THREE.PlaneGeometry(140, 140);
    const tableMat = new THREE.MeshStandardMaterial({ color: TABLE_COLOR, roughness: 0.94, metalness: 0.03 });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -PLINTH_H - 0.01;
    table.receiveShadow = true;
    scene.add(table);

    // Pooled warm interior room lamps (up to 4 real PointLights for guest rooms)
    const lampLights: THREE.PointLight[] = Array.from({ length: 4 }, () => {
      const l = new THREE.PointLight(0xffc370, 0, 4.6, 2);
      l.position.set(0, 0.82, 0);
      scene.add(l);
      return l;
    });

    // Shared procedural textures
    const smokeCloudTex = createSmokeCloudTexture();
    const amberGlowTex = createRadialGlowTexture('rgba(232, 128, 22, 0.72)', 'rgba(180, 82, 12, 0.28)');
    const warmLampGlowTex = createRadialGlowTexture('rgba(255, 210, 132, 0.42)', 'rgba(255, 178, 86, 0.14)');

    // Dynamic groups
    const buildingGroup = new THREE.Group();
    const smokeGroup = new THREE.Group();
    const routeGroup = new THREE.Group();
    const guestGroup = new THREE.Group();
    const lampAccentGroup = new THREE.Group();
    const hitGroup = new THREE.Group();
    scene.add(buildingGroup, lampAccentGroup, routeGroup, guestGroup, smokeGroup, hitGroup);

    // Walker figure (for Sound Walk)
    const walkerGroup = new THREE.Group();
    walkerGroup.visible = false;
    const walkerBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 0.08, 20),
      new THREE.MeshStandardMaterial({ color: 0xf4f6f2, roughness: 0.35, metalness: 0.1 }),
    );
    walkerBase.position.y = 0.04;
    const walkerBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.2, 0.56, 16),
      new THREE.MeshStandardMaterial({ color: 0x62d452, roughness: 0.4, metalness: 0.08, emissive: 0x1a4a12, emissiveIntensity: 0.4 }),
    );
    walkerBody.position.y = 0.36;
    walkerBody.castShadow = !isSoftwareGl;
    const walkerHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xf8faf6, roughness: 0.3, metalness: 0.05 }),
    );
    walkerHead.position.y = 0.75;
    walkerHead.castShadow = !isSoftwareGl;
    const walkerNose = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.24, 4),
      new THREE.MeshStandardMaterial({ color: 0xc2f8b4, roughness: 0.3, emissive: 0x52c443, emissiveIntensity: 0.6 }),
    );
    walkerNose.rotation.x = Math.PI / 2;
    walkerNose.position.set(0, 0.44, 0.24);
    const walkerHaloMat = new THREE.MeshBasicMaterial({ color: 0x7ef06c, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
    const walkerHalo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.44, 32), walkerHaloMat);
    walkerHalo.rotation.x = -Math.PI / 2;
    walkerHalo.position.y = 0.03;
    walkerGroup.add(walkerBase, walkerBody, walkerHead, walkerNose, walkerHalo);
    scene.add(walkerGroup);

    let currentCols = 6;
    let wallParts: { mesh: THREE.Mesh; order: number; targetY: number }[] = [];
    let wallBuildElapsed = 99;
    const smokeUnits = new Map<Zone, SmokeCloudUnit>();
    const hitMeshes: THREE.Mesh[] = [];
    let guestVisuals: GuestVisual[] = [];
    let activeRoutes: RouteVisual[] = [];
    let lastRouteKey = '';
    let lastGuestKey = '';
    let lastOccupiedKey = '';

    // Smooth walker state
    let walkerCurX = 0;
    let walkerCurZ = 0;
    let walkerCurYaw = 0;
    let walkerInitialized = false;

    const fitCamera = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);

      const modelW = currentCols * CELL_W + 2 * STAIR_W + 1.4;
      const modelD = CORR_D + 2 * ROOM_D + 1.2;
      const vFov = THREE.MathUtils.degToRad(camera.fov);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
      const elev = w < 640 ? 0.98 : 0.82;
      const frontShift = (modelD / 2) * Math.cos(elev);
      const distW = (modelW / 2) / Math.tan(hFov / 2) + frontShift;
      const distH = ((modelD / 2) * Math.sin(elev) + WALL_H) / Math.tan(vFov / 2) + frontShift;
      const baseDist = Math.max(distW, distH) * 1.08;
      const horiz = baseDist * Math.cos(elev);
      camera.position.set(0, baseDist * Math.sin(elev), horiz);
      controls.target.set(0, 0, 0);
      controls.minDistance = Math.max(5.5, baseDist * 0.45);
      controls.maxDistance = baseDist * 1.95;
      controls.update();
    };

    const rebuildLayout = (layout: Layout, animateWalls: boolean) => {
      disposeObject(buildingGroup);
      buildingGroup.clear();
      disposeObject(smokeGroup);
      smokeGroup.clear();
      smokeUnits.clear();
      disposeObject(hitGroup);
      hitGroup.clear();
      hitMeshes.length = 0;
      wallParts = [];

      const cols = layoutColumns(layout);
      currentCols = cols;
      const corrTotalW = cols * CELL_W;
      const totalW = corrTotalW + 2 * STAIR_W;
      const totalD = CORR_D + 2 * ROOM_D;

      // Update key light shadow bounds to tightly wrap the current floor width
      const halfShadowW = totalW / 2 + 3;
      keyLight.shadow.camera.left = -halfShadowW;
      keyLight.shadow.camera.right = halfShadowW;
      keyLight.shadow.camera.top = totalD / 2 + 4;
      keyLight.shadow.camera.bottom = -(totalD / 2 + 4);
      keyLight.shadow.camera.updateProjectionMatrix();

      // Base plinth & floors
      const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1b211d, roughness: 0.88, metalness: 0.05 });
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(totalW + 0.5, PLINTH_H, totalD + 0.5), plinthMat);
      plinth.position.y = -PLINTH_H / 2;
      plinth.receiveShadow = true;
      buildingGroup.add(plinth);

      // Subtle brass/slate table perimeter trim around plinth
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x323b35, roughness: 0.6, metalness: 0.15 });
      const trim = new THREE.Mesh(new THREE.BoxGeometry(totalW + 0.56, 0.03, totalD + 0.56), trimMat);
      trim.position.y = -PLINTH_H + 0.015;
      buildingGroup.add(trim);

      // Corridor stone surface
      const corrFloorMat = new THREE.MeshStandardMaterial({ color: 0x2c342e, roughness: 0.85, metalness: 0.03 });
      const corrFloor = new THREE.Mesh(new THREE.BoxGeometry(totalW, 0.02, CORR_D), corrFloorMat);
      corrFloor.position.y = 0.01;
      corrFloor.receiveShadow = true;
      buildingGroup.add(corrFloor);

      // Warm off-white architectural wall material + top edge cap
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0xeae5d9,
        roughness: 0.78,
        metalness: 0.02,
        emissive: 0x14120d,
        emissiveIntensity: 0.35,
      });
      const capMat = new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.55, metalness: 0.02 });
      const roomFloorMat = new THREE.MeshStandardMaterial({ color: 0x222823, roughness: 0.84, metalness: 0.04 });
      const emptyBayMat = new THREE.MeshStandardMaterial({ color: 0x181d19, roughness: 0.92, metalness: 0.02 });
      const thresholdMat = new THREE.MeshStandardMaterial({ color: 0x5c5346, roughness: 0.7 });

      const addWall = (w: number, d: number, x: number, z: number, order: number, h = WALL_H) => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
        body.castShadow = !isSoftwareGl;
        body.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.01, 0.035, d + 0.01), capMat);
        cap.position.y = h / 2 + 0.015;
        body.add(cap);
        body.position.set(x, h / 2, z);
        if (animateWalls && !reducedMotion) {
          body.scale.y = 0.001;
          body.position.y = 0.001;
        }
        g.add(body);
        buildingGroup.add(g);
        wallParts.push({ mesh: body, order, targetY: h / 2 });
      };

      const halfCorr = CORR_D / 2;
      const outerZTop = -(halfCorr + ROOM_D);
      const outerZBot = halfCorr + ROOM_D;

      // Build each column's rooms (top and bottom)
      for (let c = 1; c <= cols; c++) {
        const cx = columnToX(c, cols);
        const topRoom = layout.top[c - 1] ?? '';
        const botRoom = layout.bottom[c - 1] ?? '';

        const buildRoom = (room: string, isTop: boolean) => {
          const sign = isTop ? -1 : 1;
          const roomCenterZ = sign * (halfCorr + ROOM_D / 2);
          const corrWallZ = sign * halfCorr;
          const backWallZ = sign * (halfCorr + ROOM_D);

          const floorMesh = new THREE.Mesh(
            new THREE.BoxGeometry(CELL_W - 0.04, 0.02, ROOM_D - 0.04),
            room ? roomFloorMat : emptyBayMat,
          );
          floorMesh.position.set(cx, 0.012, roomCenterZ);
          floorMesh.receiveShadow = true;
          buildingGroup.add(floorMesh);

          const ord = c + (isTop ? 0 : 0.35);
          if (!room) {
            // Solid corridor wall with no doorway gap for empty slots
            addWall(CELL_W, WALL_T, cx, corrWallZ, ord);
            return;
          }

          // Back exterior wall
          addWall(CELL_W + WALL_T * 0.5, WALL_T, cx, backWallZ, ord);
          // Left and right partition walls
          addWall(WALL_T, ROOM_D, cx - CELL_W / 2, roomCenterZ, ord);
          addWall(WALL_T, ROOM_D, cx + CELL_W / 2, roomCenterZ, ord);

          // Corridor-facing wall with centered doorway gap
          const sideSeg = (CELL_W - DOOR_W) / 2;
          addWall(sideSeg, WALL_T, cx - (DOOR_W / 2 + sideSeg / 2), corrWallZ, ord + 0.15);
          addWall(sideSeg, WALL_T, cx + (DOOR_W / 2 + sideSeg / 2), corrWallZ, ord + 0.15);

          // Threshold bar on floor in doorway gap
          const thresh = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, 0.025, 0.16), thresholdMat);
          thresh.position.set(cx, 0.018, corrWallZ);
          buildingGroup.add(thresh);

          // Room number decal on floor
          const labelTex = createLabelTexture(room, maxAniso);
          const labelMat = new THREE.MeshBasicMaterial({
            map: labelTex,
            transparent: true,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          });
          const label = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.68), labelMat);
          label.rotation.x = -Math.PI / 2;
          label.position.set(cx, 0.032, roomCenterZ + sign * 0.25);
          buildingGroup.add(label);
        };

        buildRoom(topRoom, true);
        buildRoom(botRoom, false);
      }

      // Build Stairs A (left) and Stairs B (right) blocks
      const stairMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.72, metalness: 0.04 });
      const stairDarkMat = new THREE.MeshStandardMaterial({ color: 0x252d28, roughness: 0.85 });
      const exitStripMat = new THREE.MeshStandardMaterial({
        color: 0x4fb83a,
        emissive: 0x3b9e29,
        emissiveIntensity: 0.75,
        roughness: 0.4,
      });

      const buildStairs = (exit: 'A' | 'B') => {
        const isA = exit === 'A';
        const sx = columnToX(isA ? 0 : cols + 1, cols);
        const ord = isA ? 0 : cols + 1;

        // Landing slab
        const landing = new THREE.Mesh(new THREE.BoxGeometry(STAIR_W - 0.08, 0.03, totalD - 0.2), stairDarkMat);
        landing.position.set(sx, 0.015, 0);
        landing.receiveShadow = true;
        buildingGroup.add(landing);

        // Outer stairwell enclosure walls (open toward corridor)
        const outerX = sx + (isA ? -STAIR_W / 2 : STAIR_W / 2);
        addWall(WALL_T, totalD, outerX, 0, ord);
        addWall(STAIR_W, WALL_T, sx, outerZTop, ord);
        addWall(STAIR_W, WALL_T, sx, outerZBot, ord);

        // Architectural stepped staircase block inside stairwell
        const stepsCount = 6;
        const flightW = STAIR_W - 0.55;
        const stepDepth = 0.34;
        const stepRise = 0.13;
        for (let s = 0; s < stepsCount; s++) {
          const h = (s + 1) * stepRise;
          const tread = new THREE.Mesh(new THREE.BoxGeometry(flightW, h, stepDepth - 0.02), stairMat);
          tread.position.set(sx + (isA ? -0.1 : 0.1), h / 2 + 0.02, -1.05 - s * stepDepth);
          tread.castShadow = !isSoftwareGl;
          tread.receiveShadow = true;
          buildingGroup.add(tread);
        }

        // Subtle green exit threshold strip facing corridor
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, CORR_D - 0.3), exitStripMat);
        strip.position.set(sx + (isA ? STAIR_W / 2 - 0.16 : -STAIR_W / 2 + 0.16), 0.026, 0);
        buildingGroup.add(strip);

        // Crisp A / B floor plaque
        const plaqueTex = createLabelTexture(exit, maxAniso, true, 'transparent', '#86d46c');
        const plaqueMat = new THREE.MeshBasicMaterial({
          map: plaqueTex,
          transparent: true,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.85), plaqueMat);
        plaque.rotation.x = -Math.PI / 2;
        plaque.position.set(sx, 0.04, 1.55);
        buildingGroup.add(plaque);
      };

      buildStairs('A');
      buildStairs('B');

      // Create smoke emitters + clickable proxy boxes for every zone
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const floorZones = zones(layout);
      floorZones.forEach((z, idx) => {
        const zx = columnToX(idx, cols);
        const zw = z === 'A' || z === 'B' ? STAIR_W : CELL_W;
        const zd = z === 'A' || z === 'B' ? totalD : CORR_D + 0.4;

        // Clickable raycast proxy on layer 1
        const hit = new THREE.Mesh(new THREE.BoxGeometry(zw, 1.4, zd), hitMat);
        hit.position.set(zx, 0.7, 0);
        hit.layers.set(1);
        hit.userData.zone = z;
        hitGroup.add(hit);
        hitMeshes.push(hit);

        // Smoke unit
        const sg = new THREE.Group();
        sg.position.set(zx, 0, 0);
        sg.visible = false;

        const glowMat = new THREE.MeshBasicMaterial({
          map: amberGlowTex,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const amberGlow = new THREE.Mesh(new THREE.PlaneGeometry(zw * 1.15, Math.min(zd, 3.2)), glowMat);
        amberGlow.rotation.x = -Math.PI / 2;
        amberGlow.position.y = 0.055;
        sg.add(amberGlow);

        const puffs: SmokeCloudUnit['puffs'] = [];
        const puffCount = 8;
        for (let p = 0; p < puffCount; p++) {
          const mat = new THREE.SpriteMaterial({
            map: smokeCloudTex,
            color: p % 2 === 0 ? 0x8e9490 : 0x676d69,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          });
          const sprite = new THREE.Sprite(mat);
          const angle = (p / puffCount) * Math.PI * 2;
          const rad = (p % 3) * 0.24;
          const baseX = Math.cos(angle) * rad * (zw / 2);
          const baseZ = Math.sin(angle) * rad * 0.85;
          const baseY = 0.35 + (p / puffCount) * 0.95;
          const baseScale = 1.25 + (p % 3) * 0.38;
          sprite.position.set(baseX, baseY, baseZ);
          sprite.scale.set(baseScale, baseScale * 0.85, 1);
          sg.add(sprite);
          puffs.push({ sprite, baseX, baseY, baseZ, phase: p * 1.17 + idx * 0.7, speed: 0.45 + (p % 3) * 0.14, baseScale });
        }

        smokeGroup.add(sg);
        smokeUnits.set(z, { group: sg, amberGlow, puffs, growth: 0, active: false });
      });

      wallBuildElapsed = animateWalls && !reducedMotion ? 0 : 99;
      lastRouteKey = '';
      lastGuestKey = '';
      lastOccupiedKey = '';
      fitCamera();
    };

    const setRouteVisual = (route: Route | null, room: string | null, layout: Layout) => {
      const key =
        route && route.kind === 'go' && room && isRoom(room, layout)
          ? `${room}:${route.exit}:${route.path.join('-')}:${layout.top.length}`
          : 'none';
      if (key === lastRouteKey) return;
      lastRouteKey = key;

      // Mark existing active routes as fading
      for (const r of activeRoutes) {
        r.fading = true;
      }

      if (!route || route.kind !== 'go' || !room || !isRoom(room, layout)) return;

      const cols = layoutColumns(layout);
      const { column, top } = roomPlace(room, layout);
      const startX = columnToX(column, cols);
      const doorZ = (top ? -1 : 1) * (CORR_D / 2 + 0.38);
      const exitX = columnToX(route.exit === 'A' ? 0 : cols + 1, cols);

      const pts = [
        { x: startX, z: doorZ },
        { x: startX, z: 0 },
        { x: exitX, z: 0 },
      ];
      const { geo, indexCount } = buildRouteRibbon(pts, 0.28);
      const tex = createRouteFlowTexture();
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 3;
      const startProgress = reducedMotion ? 1 : 0.02;
      geo.setDrawRange(0, Math.floor(indexCount * startProgress));
      routeGroup.add(mesh);
      activeRoutes.push({ mesh, mat, tex, indexCount, progress: startProgress, fading: false, opacity: 0.96, key });
    };

    const syncGuestsAndLamps = (guests: TwinGuest[], selectedRoom: string | null, layout: Layout) => {
      const cols = layoutColumns(layout);
      const gKey = guests.map((g) => `${g.id}:${g.room}:${g.status}`).join('|') + `|${cols}`;
      if (gKey !== lastGuestKey) {
        lastGuestKey = gKey;
        disposeObject(guestGroup);
        guestGroup.clear();
        guestVisuals = [];

        const perRoom = new Map<string, TwinGuest[]>();
        for (const g of guests) {
          if (!isRoom(g.room, layout)) continue;
          const arr = perRoom.get(g.room) ?? [];
          arr.push(g);
          perRoom.set(g.room, arr);
        }

        let phaseIdx = 0;
        for (const [room, list] of perRoom.entries()) {
          const { column, top } = roomPlace(room, layout);
          const rx = columnToX(column, cols);
          const rz = (top ? -1 : 1) * (CORR_D / 2 + ROOM_D * 0.42);
          list.forEach((g, idx) => {
            const offset = list.length > 1 ? (idx - (list.length - 1) / 2) * 0.52 : 0;
            const colHex = STATUS_COLORS[g.status];
            const gg = new THREE.Group();
            gg.position.set(rx + offset, 0, rz);

            const dot = new THREE.Mesh(
              new THREE.SphereGeometry(0.16, 16, 12),
              new THREE.MeshStandardMaterial({
                color: colHex,
                emissive: colHex,
                emissiveIntensity: 0.55,
                roughness: 0.25,
              }),
            );
            dot.position.y = 0.24;
            const stem = new THREE.Mesh(
              new THREE.CylinderGeometry(0.05, 0.12, 0.22, 12),
              new THREE.MeshStandardMaterial({ color: 0xe6eae2, roughness: 0.5 }),
            );
            stem.position.y = 0.11;
            const haloMat = new THREE.MeshBasicMaterial({
              color: colHex,
              transparent: true,
              opacity: 0.72,
              side: THREE.DoubleSide,
              depthWrite: false,
            });
            const halo = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.34, 28), haloMat);
            halo.rotation.x = -Math.PI / 2;
            halo.position.y = 0.04;
            gg.add(stem, dot, halo);
            guestGroup.add(gg);
            guestVisuals.push({ group: gg, halo, haloMat, phase: phaseIdx++ * 0.9 });
          });
        }
      }

      // Warm lamps inside occupied rooms (and selectedRoom)
      const occupiedRooms = [...new Set([
        ...guests.map((g) => g.room),
        ...(selectedRoom ? [selectedRoom] : []),
      ])].filter((r) => isRoom(r, layout));
      const occKey = occupiedRooms.join(',') + `|${cols}`;
      if (occKey !== lastOccupiedKey) {
        lastOccupiedKey = occKey;
        disposeObject(lampAccentGroup);
        lampAccentGroup.clear();

        occupiedRooms.forEach((room, i) => {
          const { column, top } = roomPlace(room, layout);
          const rx = columnToX(column, cols);
          const rz = (top ? -1 : 1) * (CORR_D / 2 + ROOM_D * 0.56);

          // Warm floor light pool
          const pool = new THREE.Mesh(
            new THREE.PlaneGeometry(CELL_W * 0.92, ROOM_D * 0.92),
            new THREE.MeshBasicMaterial({
              map: warmLampGlowTex,
              transparent: true,
              opacity: 0.95,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          pool.rotation.x = -Math.PI / 2;
          pool.position.set(rx, 0.025, (top ? -1 : 1) * (CORR_D / 2 + ROOM_D / 2));
          lampAccentGroup.add(pool);

          // Tiny glowing bedside lamp accent
          const lamp = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.1, 0.18, 10),
            new THREE.MeshBasicMaterial({ color: 0xffd796 }),
          );
          lamp.position.set(rx + 0.56, 0.11, rz);
          lampAccentGroup.add(lamp);

          if (i < lampLights.length) {
            lampLights[i].position.set(rx, 0.85, rz);
            lampLights[i].intensity = 1.9;
          }
        });
        for (let i = occupiedRooms.length; i < lampLights.length; i++) {
          lampLights[i].intensity = 0;
        }
      }
    };

    const getEffectiveState = (autoplayElapsed: number) => {
      const p = propsRef.current;
      if (!p.autoplay) {
        return {
          layout: p.layout,
          smoke: p.smoke,
          route: p.route,
          guests: p.guests ?? [],
          selectedRoom: p.selectedRoom ?? null,
          walker: p.walker ?? null,
        };
      }
      // 14-second choreography: 0-4s calm hotel (route to A), 4-14s smoke at A (route turns to B)
      const cycle = reducedMotion ? 7 : autoplayElapsed % 14;
      const smoky = cycle >= 4;
      const layout = p.layout ?? DEFAULT_LAYOUT;
      const smoke: Zone[] = smoky ? ['A'] : [];
      const room = isRoom('209', layout) ? '209' : (layout.bottom.find(Boolean) ?? layout.top.find(Boolean) ?? null);
      const otherRoom = isRoom('203', layout) ? '203' : (layout.top.find(Boolean) ?? null);
      const route = room ? findRoute(room, smoke, layout) : null;
      const guests: TwinGuest[] = [
        ...(room ? [{ id: 'auto-1', room, mode: 'hear' as const, status: smoky ? ('alerted' as const) : ('ready' as const), route }] : []),
        ...(otherRoom && otherRoom !== room
          ? [{ id: 'auto-2', room: otherRoom, mode: 'see' as const, status: cycle >= 10.5 ? ('safe' as const) : smoky ? ('alerted' as const) : ('ready' as const) }]
          : []),
      ];
      return { layout, smoke, route, guests, selectedRoom: room, walker: null };
    };

    let autoplayTime = 0;
    const syncDynamic = () => {
      const eff = getEffectiveState(autoplayTime);
      for (const [z, unit] of smokeUnits.entries()) {
        unit.active = eff.smoke.includes(z);
      }
      setRouteVisual(eff.route, eff.selectedRoom, eff.layout);
      syncGuestsAndLamps(eff.guests, eff.selectedRoom, eff.layout);
    };

    sceneSyncRef.current = { rebuildLayout, syncDynamic, fitCamera };
    rebuildLayout(propsRef.current.layout, (propsRef.current.buildSeed ?? 0) > 0);
    syncDynamic();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer click raycasting (distinguishes tap from orbit drag)
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      const cb = propsRef.current.onZone;
      if (!cb) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 6) return;
      const rect = canvas.getBoundingClientRect();
      _vec2.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _vec2.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_vec2, camera);
      const hits = _raycaster.intersectObjects(hitMeshes, false);
      if (hits.length > 0) {
        const z = hits[0].object.userData.zone as Zone | undefined;
        if (z) cb(z);
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    // Resize handling
    const ro = new ResizeObserver(() => fitCamera());
    ro.observe(container);

    // Visibility & IntersectionObserver pause so off-screen / hidden tabs do zero rendering
    let inViewport = true;
    let tabVisible = !document.hidden;
    let disposed = false;
    let frameId = 0;
    let lastTs = performance.now();

    const isRunning = () => !disposed && inViewport && tabVisible;

    const scheduleNext = (cb: () => void) => {
      if (!isRunning()) return;
      if (isSoftwareGl) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (!isRunning()) {
              gl.deleteSync(sync);
              return;
            }
            const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (st === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 8);
            } else {
              gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 8);
          return;
        }
        frameId = window.setTimeout(cb, 90);
      } else {
        frameId = window.requestAnimationFrame(cb);
      }
    };

    const tick = () => {
      if (!isRunning()) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (propsRef.current.autoplay && !reducedMotion) {
        autoplayTime += dt;
        syncDynamic();
      }

      // Wall-by-wall build reveal animation
      if (wallBuildElapsed < 2.2) {
        wallBuildElapsed += dt;
        for (const w of wallParts) {
          const delay = w.order * 0.08;
          const t = THREE.MathUtils.clamp((wallBuildElapsed - delay) / 0.36, 0, 1);
          const eased = 1 - Math.pow(1 - t, 3);
          const sy = Math.max(0.001, eased);
          w.mesh.scale.y = sy;
          w.mesh.position.y = w.targetY * sy;
        }
      }

      // Smoke cloud growth (over ~2 seconds) & slow drift
      const tSec = now * 0.001;
      for (const unit of smokeUnits.values()) {
        if (unit.active) {
          unit.growth = reducedMotion ? 1 : Math.min(1, unit.growth + dt / 2.0);
        } else {
          unit.growth = reducedMotion ? 0 : Math.max(0, unit.growth - dt / 0.8);
        }
        unit.group.visible = unit.growth > 0.005;
        if (unit.group.visible) {
          const g = unit.growth;
          const glowMat = unit.amberGlow.material as THREE.MeshBasicMaterial;
          const flicker = reducedMotion ? 1 : 0.88 + 0.12 * Math.sin(tSec * 3.1);
          glowMat.opacity = g * 0.85 * flicker;
          for (const puff of unit.puffs) {
            const driftX = reducedMotion ? 0 : Math.sin(tSec * puff.speed + puff.phase) * 0.22;
            const driftZ = reducedMotion ? 0 : Math.cos(tSec * puff.speed * 0.8 + puff.phase) * 0.18;
            const rise = reducedMotion ? 0 : ((tSec * 0.18 + puff.phase) % 1) * 0.35;
            puff.sprite.position.set(puff.baseX + driftX, puff.baseY * (0.35 + 0.65 * g) + rise, puff.baseZ + driftZ);
            const sc = puff.baseScale * (0.3 + 0.7 * g);
            puff.sprite.scale.set(sc, sc * 0.84, 1);
            puff.sprite.material.opacity = g * 0.44;
          }
        }
      }

      // Route drawing, light flow, and old-route fade
      for (let i = activeRoutes.length - 1; i >= 0; i--) {
        const r = activeRoutes[i];
        if (!reducedMotion) {
          r.tex.offset.x -= dt * 0.9;
        }
        if (r.fading) {
          r.opacity = reducedMotion ? 0 : Math.max(0, r.opacity - dt / 0.55);
          r.mat.opacity = r.opacity;
          if (r.opacity <= 0.01) {
            routeGroup.remove(r.mesh);
            r.mesh.geometry.dispose();
            r.tex.dispose();
            r.mat.dispose();
            activeRoutes.splice(i, 1);
            continue;
          }
        } else if (r.progress < 1) {
          r.progress = reducedMotion ? 1 : Math.min(1, r.progress + dt / 0.72);
          r.mesh.geometry.setDrawRange(0, Math.floor(r.indexCount * r.progress));
        }
      }

      // Guest pulsing halos
      for (const gv of guestVisuals) {
        const pulse = reducedMotion ? 0.5 : (Math.sin(tSec * 2.6 + gv.phase) + 1) * 0.5;
        const sc = 0.88 + pulse * 0.38;
        gv.halo.scale.set(sc, sc, 1);
        gv.haloMat.opacity = 0.78 - pulse * 0.4;
      }

      // Live walker figure (for Sound Walk)
      const wProp = propsRef.current.walker;
      if (wProp) {
        const cols = layoutColumns(propsRef.current.layout);
        const targetX = columnToX(wProp.x, cols);
        const targetZ = wProp.z * (CORR_D / 2);
        if (!walkerInitialized || reducedMotion) {
          walkerCurX = targetX;
          walkerCurZ = targetZ;
          walkerCurYaw = wProp.facing;
          walkerInitialized = true;
        } else {
          walkerCurX = THREE.MathUtils.damp(walkerCurX, targetX, 9, dt);
          walkerCurZ = THREE.MathUtils.damp(walkerCurZ, targetZ, 9, dt);
          // Shortest angular delta
          let diff = wProp.facing - walkerCurYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          walkerCurYaw += diff * (1 - Math.exp(-10 * dt));
        }
        walkerGroup.visible = true;
        walkerGroup.position.set(walkerCurX, 0, walkerCurZ);
        walkerGroup.rotation.y = walkerCurYaw;
        const wp = reducedMotion ? 0.5 : (Math.sin(tSec * 3.0) + 1) * 0.5;
        walkerHalo.scale.set(0.9 + wp * 0.35, 0.9 + wp * 0.35, 1);
        walkerHaloMat.opacity = 0.8 - wp * 0.4;
      } else {
        walkerGroup.visible = false;
        walkerInitialized = false;
      }

      controls.update();
      renderer.render(scene, camera);
      scheduleNext(tick);
    };

    const resumeLoop = () => {
      if (!isRunning()) return;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      lastTs = performance.now();
      tick();
    };

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        if (visible !== inViewport) {
          inViewport = visible;
          if (inViewport) resumeLoop();
        }
      },
      { threshold: 0.02 },
    );
    io.observe(container);

    const onVisibility = () => {
      tabVisible = !document.hidden;
      if (tabVisible) resumeLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);

    resumeLoop();

    return () => {
      disposed = true;
      sceneSyncRef.current = null;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMotionQuery.removeEventListener('change', onMotionChange);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      disposeObject(buildingGroup);
      disposeObject(smokeGroup);
      disposeObject(routeGroup);
      disposeObject(guestGroup);
      disposeObject(lampAccentGroup);
      disposeObject(hitGroup);
      disposeObject(walkerGroup);
      tableGeo.dispose();
      tableMat.dispose();
      smokeCloudTex.dispose();
      amberGlowTex.dispose();
      warmLampGlowTex.dispose();
      envTex.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [webglOk]);

  // Rebuild architecture when layout changes or buildSeed increments
  useEffect(() => {
    const sync = sceneSyncRef.current;
    if (!sync) return;
    const animate = (props.buildSeed ?? 0) !== prevBuildSeedRef.current;
    prevBuildSeedRef.current = props.buildSeed ?? 0;
    sync.rebuildLayout(props.layout, animate);
    sync.syncDynamic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, props.buildSeed]);

  // Update dynamic smoke, route, guests without rebuilding geometry
  const smokeKey = props.smoke.join(',');
  const routeKey = props.route ? `${props.route.kind}:${props.route.kind === 'go' ? props.route.exit + props.route.path.join('-') : 'stay'}` : 'none';
  const guestsKey = (props.guests ?? []).map((g) => `${g.id}:${g.room}:${g.status}`).join('|');

  useEffect(() => {
    sceneSyncRef.current?.syncDynamic();
  }, [smokeKey, routeKey, guestsKey, props.selectedRoom, props.autoplay]);

  if (!webglOk) {
    return (
      <div className={`flex flex-col justify-center rounded-xl bg-[#111412] p-3 ${props.className ?? 'h-64 sm:h-80'}`}>
        <FloorMap2D
          layout={props.layout ?? DEFAULT_LAYOUT}
          smoke={props.smoke}
          route={props.route}
          guests={props.guests}
          selectedRoom={props.selectedRoom}
          onZone={props.onZone}
        />
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className={`relative w-full overflow-hidden rounded-xl bg-[#111412] ${props.onZone ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} ${props.className ?? 'h-64 sm:h-80'}`}
    />
  );
}
