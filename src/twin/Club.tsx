import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  DEFAULT_HALL,
  HALL_CELL_METERS,
  type Hall,
} from '../shared/hall';
import {
  cellToWorld,
  clubDemoSmokeAt,
  createSeededPopulation,
  exitDoorPoint,
  type CrowdAgent,
} from '../shared/crowd';
import { createPerson, type PersonRig } from './person';
import { createHotelTextures } from './textures';
import { HallMap2D } from './HallMap2D';

export interface ClubTwinProps {
  hall?: Hall;
  smoke: number[];
  closedExits?: string[];
  /** Live agents from crowd.ts (if omitted, club renders calm dancing/seated night guests). */
  agents?: CrowdAgent[];
  /** 'whole' shows the whole club; 'blind' follows the blind guest closely. */
  cameraMode?: 'whole' | 'blind';
  /** Autoplay ambient club + brief exit demo loop (used on Home hero). */
  autoplay?: boolean;
  /** Optional click callback when a floor cell is tapped (used on ClubDesk). */
  onCellClick?: (cell: number) => void;
  className?: string;
}

const FLAME_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uBurn;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    pos.x += sin(uTime * 6.8 + pos.y * 4.5 + pos.x * 2.8) * 0.14 * uv.y;
    pos.y *= mix(0.2, 1.0, uBurn);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uBurn;
  uniform float uSeed;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 uv = vUv;
    float n = noise(vec2(uv.x * 5.0 + uSeed, uv.y * 4.2 - uTime * 3.8)) * 0.65
            + noise(vec2(uv.x * 9.5 - uSeed, uv.y * 7.5 - uTime * 5.6)) * 0.35;
    float dx = abs(uv.x - 0.5) * 2.0;
    float taper = mix(0.95, 0.18, pow(uv.y, 0.85));
    float flame = (1.0 - smoothstep(taper * 0.25, taper, dx)) * (0.55 + n) - uv.y * 0.5;
    float alpha = smoothstep(0.14, 0.45, flame) * (1.0 - smoothstep(0.84, 1.0, uv.y)) * uBurn;
    if (alpha < 0.02) discard;
    vec3 col = mix(vec3(0.78, 0.1, 0.02), vec3(1.0, 0.45, 0.06), clamp(flame * 1.4, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.92, 0.45), smoothstep(0.55, 0.92, flame));
    gl_FragColor = vec4(col, alpha * 0.94);
  }
`;

function createDanceFloorTexture(aniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#14171c';
  ctx.fillRect(0, 0, 512, 512);

  const tiles = 8;
  const sz = 512 / tiles;
  const palette = [
    'rgba(78, 130, 196, 0.16)',
    'rgba(168, 86, 178, 0.15)',
    'rgba(220, 146, 72, 0.14)',
    'rgba(58, 166, 144, 0.15)',
  ];
  for (let r = 0; r < tiles; r++) {
    for (let col = 0; col < tiles; col++) {
      const x = col * sz;
      const y = r * sz;
      ctx.fillStyle = '#191d24';
      ctx.fillRect(x + 3, y + 3, sz - 6, sz - 6);
      const tint = palette[(r * 3 + col * 5) % palette.length];
      const g = ctx.createRadialGradient(x + sz / 2, y + sz / 2, 4, x + sz / 2, y + sz / 2, sz * 0.52);
      g.addColorStop(0, tint);
      g.addColorStop(1, 'rgba(20,23,28,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + 3, y + 3, sz - 6, sz - 6);

      ctx.strokeStyle = 'rgba(130, 172, 210, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 4, y + 4, sz - 8, sz - 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1);
  return tex;
}

function createClubSignTexture(label: string, bg: string, border: string, fg: string, aniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = border;
  ctx.lineWidth = 5;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = fg;
  ctx.font = '800 32px "Red Hat Display", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}

function createPalmThatchTexture(aniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  // Stylized warm woven palm-frond strips with open light gaps
  for (let i = 0; i < 22; i++) {
    const y = (i / 22) * 128;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(92, 74, 48, 0.85)' : 'rgba(68, 86, 52, 0.78)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(64, y + (i % 2 === 0 ? 12 : -10), 128, y + 3);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

function hasWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

const CROWD_SHIRTS = [
  0x5c7ea6, 0xa8566a, 0x4f8c78, 0xc48a46,
  0x7c63a6, 0xc26952, 0x568aa8, 0x9aa05a,
];
const CROWD_SKINS = [0xd8a882, 0xc48f68, 0xe2ba98, 0x9f6c4c, 0xb8825e];

const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();

export function Club({
  hall = DEFAULT_HALL,
  smoke,
  closedExits = [],
  agents,
  cameraMode = 'whole',
  autoplay = false,
  onCellClick,
  className = '',
}: ClubTwinProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglOk, setWebglOk] = useState(true);

  const propsRef = useRef({ hall, smoke, closedExits, agents, cameraMode, autoplay, onCellClick });
  propsRef.current = { hall, smoke, closedExits, agents, cameraMode, autoplay, onCellClick };

  useEffect(() => {
    if (!hasWebGLSupport()) {
      setWebglOk(false);
      return;
    }
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglOk(false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth || 640, host.clientHeight || 400);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    // Detect slower / software WebGL renderers to tune instanced crowd density smoothly
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftware = /swiftshader|llvmpipe|software/i.test(gpuStr);
    const maxInstancedCrowd = isSoftware ? 48 : 80;
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1311);
    scene.fog = new THREE.FogExp2(0x0f1311, 0.011);

    const camera = new THREE.PerspectiveCamera(
      36,
      (host.clientWidth || 640) / Math.max(1, host.clientHeight || 400),
      0.2,
      120,
    );

    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];
    const texs: THREE.Texture[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
    const trackMat = <T extends THREE.Material>(m: T): T => { mats.push(m); return m; };
    const trackTex = <T extends THREE.Texture>(t: T): T => { texs.push(t); return t; };

    const sharedTex = createHotelTextures(maxAniso);
    const danceTex = trackTex(createDanceFloorTexture(maxAniso));
    const palmTex = trackTex(createPalmThatchTexture(maxAniso));
    const exitGreenTex = trackTex(createClubSignTexture('EXIT', '#127335', '#9ff2ab', '#f4fff6', maxAniso));
    const exitRedTex = trackTex(createClubSignTexture('CLOSED', '#7f1d1d', '#fca5a5', '#fef2f2', maxAniso));
    const noWayTex = trackTex(createClubSignTexture('NO WAY OUT', '#6b1414', '#f87171', '#fee2e2', maxAniso));

    const hallW = hall.cols * HALL_CELL_METERS;
    const hallD = hall.rows * HALL_CELL_METERS;
    const halfW = hallW / 2;
    const halfD = hallD / 2;
    const WALL_H = 2.15;
    const WALL_T = 0.22;

    // --- Lighting (only 1 shadow caster to keep phone GPU snappy) ---
    const hemi = new THREE.HemisphereLight(0x88a8c8, 0x26201c, 0.92);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffead2, 1.15);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.001;
    scene.add(keyLight);

    const barWarmLight = new THREE.PointLight(0xffb463, 2.2, 12, 1.5);
    barWarmLight.position.set(-1.0, 2.2, halfD - 1.4);
    scene.add(barWarmLight);

    const stageLight = new THREE.PointLight(0x8b76ff, 2.4, 13, 1.4);
    stageLight.position.set(0, 2.5, -halfD + 1.8);
    scene.add(stageLight);

    // --- Ground & Club Floor ---
    const tablePlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(70, 70)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x0e1210, roughness: 0.96 })),
    );
    tablePlane.rotation.x = -Math.PI / 2;
    tablePlane.position.y = -0.06;
    scene.add(tablePlane);

    const baseFloor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(hallW + 0.6, 0.12, hallD + 0.6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x1b1f1d, roughness: 0.85, metalness: 0.08 })),
    );
    baseFloor.position.set(0, -0.06, 0);
    baseFloor.receiveShadow = true;
    scene.add(baseFloor);

    // Invisible click plane for Desk smoke clicking
    const pickFloor = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(hallW, hallD)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false })),
    );
    pickFloor.rotation.x = -Math.PI / 2;
    pickFloor.position.y = 0.02;
    scene.add(pickFloor);

    // Softly glowing dance floor (cols 2..7, rows 1..4 => 12 m x 8 m)
    const danceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: danceTex,
        emissiveMap: danceTex,
        emissive: new THREE.Color(0x6e88b8),
        emissiveIntensity: 0.55,
        roughness: 0.35,
        metalness: 0.18,
      }),
    );
    const danceFloor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(12, 8)), danceMat);
    danceFloor.rotation.x = -Math.PI / 2;
    danceFloor.position.set(0, 0.015, -1.0);
    danceFloor.receiveShadow = true;
    scene.add(danceFloor);

    // --- Architectural Perimeter Walls with Real Cut Doorways ---
    const wallMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.plaster, color: 0x6f685f, roughness: 0.88 }));
    const wallTopMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x262421, roughness: 0.78 }));
    const woodMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0x7a5136, roughness: 0.62 }));
    const darkMetalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.45, metalness: 0.65 }));

    const addWallSeg = (cx: number, cz: number, sx: number, sz: number, h = WALL_H) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sx, h, sz)), wallMat);
      m.position.set(cx, h / 2, cz);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sx + 0.02, 0.05, sz + 0.02)), wallTopMat);
      cap.position.set(cx, h + 0.025, cz);
      scene.add(cap);
    };

    // North wall (full length behind stage)
    addWallSeg(0, -halfD - WALL_T / 2, hallW + WALL_T * 2, WALL_T);

    // South wall (gap at Terrace door col 8 => x = 7.0)
    addWallSeg(-2.0, halfD + WALL_T / 2, 16.0, WALL_T); // x from -10 to +6
    addWallSeg(9.0, halfD + WALL_T / 2, 2.2, WALL_T); // x from +7.9 to +10.1

    // West wall (gaps at Garden door row 3 z=0 and Kitchen door row 6 z=6)
    addWallSeg(-halfW - WALL_T / 2, -4.0, WALL_T, 6.0); // z from -7 to -1
    addWallSeg(-halfW - WALL_T / 2, 3.0, WALL_T, 4.2); // z from +0.9 to +5.1

    // East wall (gap at Main door row 3 z=0)
    addWallSeg(halfW + WALL_T / 2, -4.0, WALL_T, 6.0); // z from -7 to -1
    addWallSeg(halfW + WALL_T / 2, 4.0, WALL_T, 6.2); // z from +0.9 to +7.1

    // North-west DJ booth & North-east Store room enclosed blocks
    const boothPos = cellToWorld(0, hall);
    addWallSeg(boothPos.x, boothPos.z, HALL_CELL_METERS - 0.08, HALL_CELL_METERS - 0.08, 1.9);

    const storePos = cellToWorld(hall.blockedDoor.wallCell, hall);
    addWallSeg(storePos.x, storePos.z, HALL_CELL_METERS - 0.08, HALL_CELL_METERS - 0.08, 1.9);

    // Store room locked door facing south toward hall + bold red NO WAY OUT sign
    const storeDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 1.75, 0.08)), woodMat);
    storeDoor.position.set(storePos.x, 0.88, storePos.z + HALL_CELL_METERS * 0.48);
    scene.add(storeDoor);
    const noWaySign = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(1.32, 0.48)),
      trackMat(new THREE.MeshBasicMaterial({ map: noWayTex })),
    );
    noWaySign.position.set(storePos.x, 1.62, storePos.z + HALL_CELL_METERS * 0.54);
    scene.add(noWaySign);

    // --- Stage (North, cols 2..7, row 0 => 12 m x 2 m) ---
    const stageMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(12.0, 0.55, 2.0)),
      trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0x3b2c38, roughness: 0.72 })),
    );
    stageMesh.position.set(0, 0.275, -halfD + 1.0);
    stageMesh.receiveShadow = true;
    stageMesh.castShadow = true;
    scene.add(stageMesh);

    // DJ booth table + decks + speakers
    const djDesk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.95, 0.85)), darkMetalMat);
    djDesk.position.set(0, 0.55 + 0.475, -halfD + 1.05);
    scene.add(djDesk);
    const djGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x7c5cff }));
    const djFront = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.5, 0.25)), djGlowMat);
    djFront.position.set(0, 1.06, -halfD + 1.49);
    scene.add(djFront);

    // Speakers on both sides of the stage
    const spkGeo = trackGeo(new THREE.BoxGeometry(0.95, 1.45, 0.75));
    const coneGeo = trackGeo(new THREE.CircleGeometry(0.26, 16));
    const coneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111316, roughness: 0.5, metalness: 0.3 }));
    for (const sx of [-4.6, 4.6]) {
      const spk = new THREE.Mesh(spkGeo, darkMetalMat);
      spk.position.set(sx, 0.55 + 0.725, -halfD + 1.05);
      spk.castShadow = true;
      scene.add(spk);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(sx, 0.55 + 0.95, -halfD + 1.44);
      scene.add(cone);
    }

    // Sweeping DJ light beams (turn OFF during alarm)
    const beamGroup = new THREE.Group();
    scene.add(beamGroup);
    const beamCones: { pivot: THREE.Group; mat: THREE.MeshBasicMaterial; phase: number }[] = [];
    const beamColors = [0x8b5cf6, 0x38bdf8, 0xf472b6];
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(-3.2 + i * 3.2, 2.75, -halfD + 1.3);
      const bMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: beamColors[i],
          transparent: true,
          opacity: 0.12,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.65, 6.2, 16, 1, true)), bMat);
      cone.position.set(0, -3.1, 0);
      pivot.add(cone);
      pivot.rotation.x = 0.62;
      beamGroup.add(pivot);
      beamCones.push({ pivot, mat: bMat, phase: i * 2.1 });
    }

    // --- Long Bar (South, cols 2..6, row 6 => 10 m x 2 m) ---
    const barCenterX = -1.0;
    const barCenterZ = halfD - 1.0;
    const barCounter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.6, 1.05, 1.45)), woodMat);
    barCounter.position.set(barCenterX, 0.525, barCenterZ);
    barCounter.castShadow = true;
    barCounter.receiveShadow = true;
    scene.add(barCounter);
    const barTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(9.8, 0.08, 1.62)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x2d1e15, roughness: 0.25, metalness: 0.15 })),
    );
    barTop.position.set(barCenterX, 1.08, barCenterZ);
    scene.add(barTop);

    // Warm under-bar LED strip
    const barLedMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffb347 }));
    const barLed = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(9.2, 0.12)), barLedMat);
    barLed.position.set(barCenterX, 0.96, barCenterZ - 0.74);
    barLed.rotation.y = Math.PI;
    scene.add(barLed);

    // Instanced colorful bottles on the bar (1 draw call!)
    const bottleGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 0.28, 8));
    const bottleMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0.15 }));
    const bottleCount = 26;
    const bottles = new THREE.InstancedMesh(bottleGeo, bottleMat, bottleCount);
    const bottleCols = [0x34d399, 0xfbbf24, 0x60a5fa, 0xf87171, 0xe879f9];
    for (let i = 0; i < bottleCount; i++) {
      const bx = barCenterX - 4.3 + (i / (bottleCount - 1)) * 8.6;
      const bz = barCenterZ + 0.32 + (i % 2) * 0.16;
      _m4.makeTranslation(bx, 1.25, bz);
      bottles.setMatrixAt(i, _m4);
      _col.setHex(bottleCols[i % bottleCols.length]);
      bottles.setColorAt(i, _col);
    }
    bottles.instanceMatrix.needsUpdate = true;
    if (bottles.instanceColor) bottles.instanceColor.needsUpdate = true;
    scene.add(bottles);

    // Bar stools along the north side of the bar (instanced: 1 draw call)
    const stoolGeo = trackGeo(new THREE.CylinderGeometry(0.19, 0.15, 0.68, 10));
    const stoolMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2a22, roughness: 0.7 }));
    const barStools = new THREE.InstancedMesh(stoolGeo, stoolMat, 8);
    for (let i = 0; i < 8; i++) {
      _m4.makeTranslation(barCenterX - 3.85 + i * 1.1, 0.34, barCenterZ - 1.08);
      barStools.setMatrixAt(i, _m4);
    }
    barStools.instanceMatrix.needsUpdate = true;
    scene.add(barStools);

    // --- Lounge Tables with Small Warm Table Lamps (instanced where possible) ---
    const tableCount = hall.safePlaces.length;
    const tTopGeo = trackGeo(new THREE.CylinderGeometry(0.52, 0.52, 0.06, 16));
    const tLegGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.14, 0.72, 10));
    const lampShadeGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.13, 0.18, 10));
    const lampMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd08a }));
    const tableTops = new THREE.InstancedMesh(tTopGeo, woodMat, tableCount);
    const tableLegs = new THREE.InstancedMesh(tLegGeo, darkMetalMat, tableCount);
    const tableLamps = new THREE.InstancedMesh(lampShadeGeo, lampMat, tableCount);
    const glowPlaneGeo = trackGeo(new THREE.PlaneGeometry(1.9, 1.9));
    const tableGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: sharedTex.warmGlow,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    hall.safePlaces.forEach((p, idx) => {
      const wp = cellToWorld(p.cell, hall);
      // Offset table slightly toward the outer aisle so walking lanes stay clear
      const offsetX = wp.x < 0 ? -0.22 : 0.22;
      const tx = wp.x + offsetX;
      const tz = wp.z;
      _m4.makeTranslation(tx, 0.74, tz);
      tableTops.setMatrixAt(idx, _m4);
      _m4.makeTranslation(tx, 0.36, tz);
      tableLegs.setMatrixAt(idx, _m4);
      _m4.makeTranslation(tx, 0.87, tz);
      tableLamps.setMatrixAt(idx, _m4);

      const gMesh = new THREE.Mesh(glowPlaneGeo, tableGlowMat);
      gMesh.rotation.x = -Math.PI / 2;
      gMesh.position.set(tx, 0.025, tz);
      scene.add(gMesh);
    });
    tableTops.instanceMatrix.needsUpdate = true;
    tableLegs.instanceMatrix.needsUpdate = true;
    tableLamps.instanceMatrix.needsUpdate = true;
    scene.add(tableTops, tableLegs, tableLamps);

    // --- Wooden Columns & Open-Frame Palm-Leaf Ceiling Rafters ---
    const colGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 2.95, 12));
    const colCoords = [
      [-6.0, -4.8], [6.0, -4.8],
      [-6.0, 2.8], [6.0, 2.8],
    ];
    for (const [cx, cz] of colCoords) {
      const col = new THREE.Mesh(colGeo, woodMat);
      col.position.set(cx, 1.48, cz);
      col.castShadow = true;
      scene.add(col);
    }

    // Open-frame rafters spanning perimeter eaves (center stays open so camera sees clearly inside!)
    const beamMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0x5c3c27, roughness: 0.75 }));
    for (const rz of [-halfD + 0.8, halfD - 0.8]) {
      const rafter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(hallW, 0.14, 0.16)), beamMat);
      rafter.position.set(0, 2.92, rz);
      scene.add(rafter);
    }
    const thatchMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: palmTex,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    // Subtle translucent palm-frond border strips along north & south eaves only
    for (const rz of [-halfD + 0.55, halfD - 0.55]) {
      const strip = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(hallW - 0.6, 1.25)), thatchMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 2.98, rz);
      scene.add(strip);
    }

    // --- 4 Real Exit Doors + Glowing EXIT Signs + Sound-Wave Beacons ---
    interface ExitVisual {
      id: string;
      cell: number;
      point: { x: number; z: number };
      signMat: THREE.MeshBasicMaterial;
      glowMat: THREE.MeshBasicMaterial;
      waveMeshes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[];
    }
    const exitVisuals: ExitVisual[] = [];
    const waveRingGeo = trackGeo(new THREE.RingGeometry(0.45, 0.58, 28));
    waveRingGeo.rotateX(-Math.PI / 2);

    for (const exit of hall.exits) {
      const dp = exitDoorPoint(exit, hall);
      const signMat = trackMat(new THREE.MeshBasicMaterial({ map: exitGreenTex, side: THREE.DoubleSide }));
      const sign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.45, 0.52)), signMat);

      // Doorway frame posts & overhead sign
      const frameGroup = new THREE.Group();
      frameGroup.position.set(dp.x, 0, dp.z);
      if (exit.side === 'east') frameGroup.rotation.y = -Math.PI / 2;
      else if (exit.side === 'west') frameGroup.rotation.y = Math.PI / 2;
      else if (exit.side === 'south') frameGroup.rotation.y = Math.PI;

      const postGeo = trackGeo(new THREE.BoxGeometry(0.1, 2.2, 0.28));
      const postL = new THREE.Mesh(postGeo, darkMetalMat);
      postL.position.set(-exit.width / 2, 1.1, 0);
      const postR = new THREE.Mesh(postGeo, darkMetalMat);
      postR.position.set(exit.width / 2, 1.1, 0);
      const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(exit.width + 0.24, 0.16, 0.3)), darkMetalMat);
      lintel.position.set(0, 2.24, 0);
      sign.position.set(0, 2.58, 0.08);
      frameGroup.add(postL, postR, lintel, sign);
      scene.add(frameGroup);

      // Floor beacon glow at the threshold
      const glowMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x3be057,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const glow = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.85, 24)), glowMat);
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(dp.x, 0.032, dp.z);
      scene.add(glow);

      // Concentric expanding locating sound rings during an alarm
      const waveMeshes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
      for (let w = 0; w < 2; w++) {
        const wMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x6bf278,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        const wMesh = new THREE.Mesh(waveRingGeo, wMat);
        wMesh.position.set(dp.x, 0.055, dp.z);
        wMesh.visible = false;
        scene.add(wMesh);
        waveMeshes.push({ mesh: wMesh, mat: wMat });
      }

      exitVisuals.push({ id: exit.id, cell: exit.cell, point: dp, signMat, glowMat, waveMeshes });
    }

    // --- Fire & Smoke Pool (flames + embers + 1 InstancedMesh smoke cloud) ---
    const MAX_FIRE_CELLS = 16;
    const flameGeo = trackGeo(new THREE.PlaneGeometry(1.5, 1.5, 4, 6));
    flameGeo.translate(0, 0.72, 0);
    const fireUnits: { group: THREE.Group; mat: THREE.ShaderMaterial; glow: THREE.Mesh; glowMat: THREE.MeshBasicMaterial }[] = [];
    for (let i = 0; i < MAX_FIRE_CELLS; i++) {
      const fMat = trackMat(
        new THREE.ShaderMaterial({
          uniforms: { uTime: { value: 0 }, uBurn: { value: 1 }, uSeed: { value: i * 2.7 + 1 } },
          vertexShader: FLAME_VERT,
          fragmentShader: FLAME_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      const g = new THREE.Group();
      g.visible = false;
      for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
        const card = new THREE.Mesh(flameGeo, fMat);
        card.rotation.y = a;
        g.add(card);
      }
      scene.add(g);

      const glowMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: sharedTex.fireGlow,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const glow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.6, 2.6)), glowMat);
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.04;
      glow.visible = false;
      scene.add(glow);

      fireUnits.push({ group: g, mat: fMat, glow, glowMat });
    }

    const fireLight = new THREE.PointLight(0xff6b1a, 0, 11, 1.6);
    fireLight.position.set(0, 1.4, 0);
    scene.add(fireLight);

    // Instanced billboard smoke puffs (1 draw call!)
    const PUFFS_PER_CELL = 5;
    const MAX_PUFFS = MAX_FIRE_CELLS * PUFFS_PER_CELL;
    const puffMesh = new THREE.InstancedMesh(
      trackGeo(new THREE.PlaneGeometry(1, 1)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: sharedTex.smokeCloud,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
        }),
      ),
      MAX_PUFFS,
    );
    puffMesh.frustumCulled = false;
    puffMesh.visible = false;
    scene.add(puffMesh);

    // --- Detailed Blind Guest + Detailed Staff + Instanced Crowd (~80 figures in 3 draw calls!) ---
    const blindRig: PersonRig = createPerson({ role: 'blind', castShadow: false });
    const staffRig: PersonRig = createPerson({ role: 'staff', castShadow: false });
    scene.add(blindRig.root, staffRig.root);

    const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.15, 0.34, 4, 8));
    const legsGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.1, 0.68, 8));
    const headGeo = trackGeo(new THREE.SphereGeometry(0.125, 10, 8));
    const instTorsoMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.04 }));
    const instLegsMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x252c33, roughness: 0.88 }));
    const instHeadMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.72 }));

    const crowdTorsos = new THREE.InstancedMesh(torsoGeo, instTorsoMat, maxInstancedCrowd);
    const crowdLegs = new THREE.InstancedMesh(legsGeo, instLegsMat, maxInstancedCrowd);
    const crowdHeads = new THREE.InstancedMesh(headGeo, instHeadMat, maxInstancedCrowd);
    crowdTorsos.frustumCulled = false;
    crowdLegs.frustumCulled = false;
    crowdHeads.frustumCulled = false;
    scene.add(crowdTorsos, crowdLegs, crowdHeads);

    // Ambient calm population for Home hero / Desk when live agents are not passed
    const ambientPop = createSeededPopulation(maxInstancedCrowd, 202604, hall);

    // Pre-assign per-instance colors
    for (let i = 0; i < maxInstancedCrowd; i++) {
      _col.setHex(CROWD_SHIRTS[i % CROWD_SHIRTS.length]);
      crowdTorsos.setColorAt(i, _col);
      _col.setHex(CROWD_SKINS[i % CROWD_SKINS.length]);
      crowdHeads.setColorAt(i, _col);
    }
    if (crowdTorsos.instanceColor) crowdTorsos.instanceColor.needsUpdate = true;
    if (crowdHeads.instanceColor) crowdHeads.instanceColor.needsUpdate = true;

    // --- Orbit & Zoom Controls (Whole-club view) ---
    let yaw = 0.0;
    let pitch = 0.86;
    let zoom = 1.0;
    let dragging = false;
    let pointerDownPos = { x: 0, y: 0 };
    let lastPos = { x: 0, y: 0 };
    let movedDrag = false;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      movedDrag = false;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      lastPos = { x: e.clientX, y: e.clientY };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastPos.x;
      const dy = e.clientY - lastPos.y;
      lastPos = { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
        movedDrag = true;
      }
      yaw = Math.max(-1.1, Math.min(1.1, yaw - dx * 0.0055));
      pitch = Math.max(0.45, Math.min(1.25, pitch + dy * 0.0045));
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      if (!movedDrag && propsRef.current.onCellClick) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObject(pickFloor, false);
        if (hits.length > 0) {
          const pt = hits[0].point;
          const col = Math.floor((pt.x + halfW) / HALL_CELL_METERS);
          const row = Math.floor((pt.z + halfD) / HALL_CELL_METERS);
          if (col >= 0 && col < hall.cols && row >= 0 && row < hall.rows) {
            const idx = row * hall.cols + col;
            if (hall.cells[idx] !== 'wall') {
              propsRef.current.onCellClick(idx);
            }
          }
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom = Math.max(0.68, Math.min(1.5, zoom + e.deltaY * 0.0008));
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', () => { dragging = false; });
    dom.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    let inView = true;
    const io = new IntersectionObserver(
      (entries) => { inView = entries[0]?.isIntersecting ?? true; },
      { threshold: 0.02 },
    );
    io.observe(host);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let prevMs = performance.now();
    let elapsed = 0;
    const camPos = new THREE.Vector3(0, 17, 17);
    const camLook = new THREE.Vector3(0, 0.3, 0);
    const wantPos = new THREE.Vector3();
    const wantLook = new THREE.Vector3();

    const renderFrame = (nowMs: number) => {
      rafId = requestAnimationFrame(renderFrame);
      if (document.hidden || !inView) {
        prevMs = nowMs;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;
      elapsed += dt;

      const cur = propsRef.current;

      // Autoplay cycles calm club (0..8s) -> alarm with glowing green exit waves (8..15s)
      const autoPhase = cur.autoplay ? elapsed % 15 : 0;
      const activeSmoke = cur.autoplay
        ? autoPhase >= 7.5
          ? clubDemoSmokeAt(autoPhase >= 11 ? 13 : 2, cur.hall)
          : []
        : cur.smoke;
      const closedSet = new Set(cur.closedExits ?? []);
      const smokeSet = new Set(activeSmoke);
      const alarm = activeSmoke.length > 0;

      // Club DJ beams & dance floor dim when alarm sounds ("Music off. Fire.")
      danceMat.emissiveIntensity = alarm ? 0.14 : reducedMotion ? 0.5 : 0.45 + 0.18 * Math.sin(elapsed * 3.1);
      stageLight.intensity = alarm ? 0.4 : 2.3;
      barWarmLight.intensity = alarm ? 0.85 : 2.2;
      for (const b of beamCones) {
        b.pivot.visible = !alarm;
        if (!alarm && !reducedMotion) {
          b.pivot.rotation.z = Math.sin(elapsed * 0.9 + b.phase) * 0.52;
          b.pivot.rotation.x = 0.58 + Math.cos(elapsed * 0.7 + b.phase) * 0.18;
        }
      }

      // Update Exit signs & green locating sound waves
      for (const ev of exitVisuals) {
        const blocked = closedSet.has(ev.id) || smokeSet.has(ev.cell);
        ev.signMat.map = blocked ? exitRedTex : exitGreenTex;
        ev.signMat.needsUpdate = true;
        ev.glowMat.color.setHex(blocked ? 0xef4444 : 0x32e054);
        ev.glowMat.opacity = alarm ? (blocked ? 0.55 : 0.7) : 0.28;

        for (let w = 0; w < ev.waveMeshes.length; w++) {
          const wm = ev.waveMeshes[w];
          const showWave = alarm && !blocked;
          wm.mesh.visible = showWave;
          if (showWave) {
            const u = reducedMotion ? (w + 1) / 3 : ((elapsed * 0.65 + w * 0.5) % 1);
            const sc = 0.8 + u * 4.2;
            wm.mesh.scale.set(sc, 1, sc);
            wm.mat.opacity = (1 - u) * 0.72;
          }
        }
      }

      // Update Fire & Smoke cells
      const smokeList = activeSmoke.slice(0, MAX_FIRE_CELLS);
      for (let i = 0; i < MAX_FIRE_CELLS; i++) {
        const fu = fireUnits[i];
        if (i < smokeList.length) {
          const wp = cellToWorld(smokeList[i], cur.hall);
          fu.group.visible = true;
          fu.group.position.set(wp.x, 0.04, wp.z);
          fu.mat.uniforms.uTime.value = reducedMotion ? 1.0 : elapsed;
          fu.glow.visible = true;
          fu.glow.position.set(wp.x, 0.04, wp.z);
          fu.glowMat.opacity = reducedMotion ? 0.7 : 0.62 + 0.2 * Math.sin(elapsed * 11 + i * 1.9);
        } else {
          fu.group.visible = false;
          fu.glow.visible = false;
        }
      }

      if (smokeList.length > 0) {
        const firstWp = cellToWorld(smokeList[0], cur.hall);
        fireLight.position.set(firstWp.x, 1.5, firstWp.z);
        fireLight.intensity = reducedMotion ? 4.8 : 4.2 + 1.6 * Math.sin(elapsed * 14);
        puffMesh.visible = true;
        let pIdx = 0;
        for (let s = 0; s < smokeList.length; s++) {
          const wp = cellToWorld(smokeList[s], cur.hall);
          for (let k = 0; k < PUFFS_PER_CELL; k++) {
            const phase = s * 1.7 + k * 1.25;
            const driftX = reducedMotion ? 0 : Math.sin(elapsed * 0.6 + phase) * 0.4;
            const driftZ = reducedMotion ? 0 : Math.cos(elapsed * 0.5 + phase) * 0.35;
            const rise = reducedMotion ? 0.3 : ((elapsed * 0.28 + phase) % 1) * 1.1;
            const sc = 1.65 + (k % 3) * 0.45;
            _pos.set(wp.x + driftX, 0.9 + k * 0.26 + rise, wp.z + driftZ);
            _scale.set(sc, sc * 0.8, 1);
            _m4.compose(_pos, camera.quaternion, _scale);
            puffMesh.setMatrixAt(pIdx++, _m4);
          }
        }
        while (pIdx < MAX_PUFFS) {
          _m4.makeScale(0, 0, 0);
          puffMesh.setMatrixAt(pIdx++, _m4);
        }
        puffMesh.instanceMatrix.needsUpdate = true;
      } else {
        fireLight.intensity = 0;
        puffMesh.visible = false;
      }

      // Update People (live agents or ambient club guests)
      const list = cur.agents ?? ambientPop;
      const blindAgent = list[0];
      const staffAgent = list[1];

      if (blindAgent && blindAgent.exitedAt === null) {
        blindRig.root.visible = true;
        const targetEv = exitVisuals.find((e) => e.id === blindAgent.targetExitId);
        const moving = Math.hypot(blindAgent.vx, blindAgent.vz) > 0.08;
        blindRig.applyPose({
          pose: moving ? 'walking' : alarm ? 'listening' : 'standing',
          x: blindAgent.x,
          z: blindAgent.z,
          yaw: blindAgent.yaw,
          walkDistance: blindAgent.walkDistance,
          time: elapsed,
          soundOrigin: alarm && targetEv ? targetEv.point : null,
          haloColor: 0x5be050,
          showHalo: true,
          reducedMotion,
        });
      } else {
        blindRig.root.visible = false;
      }

      if (staffAgent && staffAgent.exitedAt === null) {
        staffRig.root.visible = true;
        const moving = Math.hypot(staffAgent.vx, staffAgent.vz) > 0.08;
        staffRig.applyPose({
          pose: moving ? 'walking' : 'standing',
          x: staffAgent.x,
          z: staffAgent.z,
          yaw: staffAgent.yaw,
          walkDistance: staffAgent.walkDistance,
          time: elapsed,
          haloColor: 0xf59e0b,
          showHalo: true,
          reducedMotion,
        });
      } else {
        staffRig.root.visible = false;
      }

      // Update instanced crowd figures (skip agents 0 & 1 which use detailed PersonRig)
      let instIdx = 0;
      for (let i = 2; i < list.length && instIdx < maxInstancedCrowd; i++) {
        const a = list[i];
        if (a.exitedAt !== null) {
          _m4.makeScale(0, 0, 0);
          crowdTorsos.setMatrixAt(instIdx, _m4);
          crowdLegs.setMatrixAt(instIdx, _m4);
          crowdHeads.setMatrixAt(instIdx, _m4);
          instIdx++;
          continue;
        }
        const hs = a.heightScale;
        const moving = Math.hypot(a.vx, a.vz) > 0.08;
        const bob = reducedMotion
          ? 0
          : moving
            ? Math.abs(Math.sin(a.walkDistance * 5.0)) * 0.055
            : !alarm
              ? Math.abs(Math.sin(elapsed * 3.8 + a.phase)) * 0.07
              : 0;
        const sway = !reducedMotion && !moving && !alarm ? Math.sin(elapsed * 2.2 + a.phase) * 0.14 : 0;

        _euler.set(0, a.yaw + sway, 0);
        _quat.setFromEuler(_euler);

        // Legs
        _pos.set(a.x, 0.34 * hs, a.z);
        _scale.set(1, hs, 1);
        _m4.compose(_pos, _quat, _scale);
        crowdLegs.setMatrixAt(instIdx, _m4);

        // Torso
        _pos.set(a.x, (0.98 + bob) * hs, a.z);
        _scale.set(1.05, hs, 0.78);
        _m4.compose(_pos, _quat, _scale);
        crowdTorsos.setMatrixAt(instIdx, _m4);

        // Head
        _pos.set(a.x, (1.42 + bob) * hs, a.z);
        _scale.set(0.95, 1.04, 0.96);
        _m4.compose(_pos, _quat, _scale);
        crowdHeads.setMatrixAt(instIdx, _m4);
        instIdx++;
      }
      while (instIdx < maxInstancedCrowd) {
        _m4.makeScale(0, 0, 0);
        crowdTorsos.setMatrixAt(instIdx, _m4);
        crowdLegs.setMatrixAt(instIdx, _m4);
        crowdHeads.setMatrixAt(instIdx, _m4);
        instIdx++;
      }
      crowdTorsos.instanceMatrix.needsUpdate = true;
      crowdLegs.instanceMatrix.needsUpdate = true;
      crowdHeads.instanceMatrix.needsUpdate = true;

      // Camera framing: fits entire 20x14 m club cleanly at 390px and 1400px, or follows blind guest
      if (cur.cameraMode === 'blind' && blindAgent && blindAgent.exitedAt === null) {
        wantLook.set(blindAgent.x, 0.95, blindAgent.z);
        wantPos.set(blindAgent.x + 2.6, 5.2, blindAgent.z + 5.6);
      } else {
        const aspect = Math.max(0.55, camera.aspect);
        const vFovRad = (camera.fov * Math.PI) / 180;
        const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
        const needForW = (hallW * 0.62) / Math.tan(hFovRad / 2);
        const needForD = (hallD * 0.68) / Math.tan(vFovRad / 2);
        const dist = Math.max(needForW, needForD, 17) * zoom;
        const autoYaw = cur.autoplay && !reducedMotion && !dragging ? Math.sin(elapsed * 0.16) * 0.24 : 0;
        const effYaw = yaw + autoYaw;
        wantLook.set(0, 0.2, 0.3);
        wantPos.set(
          Math.sin(effYaw) * Math.cos(pitch) * dist,
          Math.sin(pitch) * dist,
          Math.cos(effYaw) * Math.cos(pitch) * dist,
        );
      }

      const lerpAlpha = Math.min(1, dt * 6);
      camPos.lerp(wantPos, lerpAlpha);
      camLook.lerp(wantLook, lerpAlpha);
      camera.position.copy(camPos);
      camera.lookAt(camLook);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
      resizeObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      blindRig.dispose();
      staffRig.dispose();
      sharedTex.dispose();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      renderer.dispose();
      if (dom.parentNode === host) host.removeChild(dom);
    };
  }, [hall]);

  if (!webglOk) {
    return <HallMap2D hall={hall} smoke={smoke} closedExits={closedExits} onCellToggle={onCellClick} className={className} />;
  }

  return (
    <div
      ref={hostRef}
      className={`relative overflow-hidden rounded-xl bg-[#0f1311] touch-none select-none ${className}`}
    />
  );
}

export default Club;
