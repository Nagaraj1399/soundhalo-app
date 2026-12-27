import { DEAD_END, GUARD, GUIDES, RIG, lightPools, lightRoutes, type LightRoute } from '../shared/lightPath';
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
  /** True during the pre-fire party phase (moving colored party lights, dancing/drinking). */
  partyPhase?: boolean;
  /** True for SoundHalo talking exits (green sound rings). False for plain exit signs only. */
  talkingExits?: boolean;
  /** Autoplay ambient club + brief exit demo loop (used on Home hero). */
  autoplay?: boolean;
  /** Optional click callback when a floor cell is tapped (used on ClubDesk). */
  onCellClick?: (cell: number) => void;
  className?: string;
  /** Colour per exit id: doors, sound rings and each phone share it, so one look explains who was sent where. */
  exitColors?: Record<string, number>;
  /** Exit id spoken by this person's phone right now, or null when the person has no SoundHalo phone. */
  phoneExit?: (a: CrowdAgent) => string | null;
  /** Halo Man: `lead` runs him along the club's own screens to clear doors; `host` stands him on the floor as presenter. */
  haloScreens?: boolean;
  haloLead?: boolean;
  haloHost?: { x: number; y?: number; z: number; yaw: number; pose: 'waving' | 'running' | 'standing'; walked?: number } | null;
  /** The club's own moving lights: party beams first, then pools of light that walk along the floor to every clear door. */
  lightGuide?: boolean;
  /** Between songs the same lamps leave the show and rest on every door, so guests learn the ways out. */
  showDoors?: boolean;
  /** The mains power has failed: every lamp and screen is dead, only the battery boxes at the doors glow. */
  blackout?: boolean;
  /** Draws the club's own cameras in the four corners, looking in. They go dead with the power. */
  cameras?: boolean;
  /** Exit id with crates piled in front of it. */
  blockedDoor?: string | null;
  /** Motor angles of every lamp, for the light desk panel. */
  onRig?: (rows: { id: number; x: number; z: number; on: boolean }[]) => void;
  /** Fixed film camera [x, y, z, lookX, lookY, lookZ, fov]. Overrides orbit. */
  shot?: number[];
  /** Screen positions (0..1) of these agents' heads, reported after each frame. */
  track?: number[];
  onTrack?: (pts: Record<number, { x: number; y: number; foot: number; out: boolean }>) => void;
  /** Draw every guest even on a software renderer (used when filming). */
  fullCrowd?: boolean;
  /** Jointed people on a computer with a graphics chip. Falls back to the light crowd when frames get slow. */
  niceCrowd?: boolean;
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
  ctx.fillStyle = '#252b34';
  ctx.fillRect(0, 0, 512, 512);

  const tiles = 8;
  const sz = 512 / tiles;
  const palette = [
    'rgba(96, 168, 245, 0.34)',
    'rgba(214, 108, 224, 0.32)',
    'rgba(248, 174, 84, 0.30)',
    'rgba(74, 212, 182, 0.32)',
  ];
  for (let r = 0; r < tiles; r++) {
    for (let col = 0; col < tiles; col++) {
      const x = col * sz;
      const y = r * sz;
      ctx.fillStyle = '#2c3340';
      ctx.fillRect(x + 3, y + 3, sz - 6, sz - 6);
      const tint = palette[(r * 3 + col * 5) % palette.length];
      const g = ctx.createRadialGradient(x + sz / 2, y + sz / 2, 4, x + sz / 2, y + sz / 2, sz * 0.56);
      g.addColorStop(0, tint);
      g.addColorStop(1, 'rgba(36,42,54,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + 3, y + 3, sz - 6, sz - 6);

      ctx.strokeStyle = 'rgba(176, 208, 242, 0.38)';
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
  for (let i = 0; i < 22; i++) {
    const y = (i / 22) * 128;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(116, 94, 62, 0.85)' : 'rgba(84, 108, 66, 0.78)';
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
  0x5b9bd5, 0xd96b83, 0x4db894, 0xe5a44b,
  0x9b7be0, 0xe07b5c, 0x52b6d8, 0xb8c45e,
];
const CROWD_PANTS = [
  0x2d3748, 0x3a3245, 0x2a3b38, 0x45382e, 0x263140,
];
const CROWD_SKINS = [0xe4b892, 0xd19c74, 0xedc8a8, 0xa87250, 0xc38b66];
const CROWD_HAIR = [0x1c1714, 0x3b2618, 0x6b4423, 0xc79b52, 0x8a3b22, 0x555961];

const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _col = new THREE.Color();
const _offset = new THREE.Vector3();
const _baseQuat = new THREE.Quaternion();
const _localQuat = new THREE.Quaternion();

export function Club({
  hall = DEFAULT_HALL,
  smoke,
  closedExits = [],
  agents,
  cameraMode = 'whole',
  partyPhase,
  talkingExits = true,
  autoplay = false,
  onCellClick,
  className = '',
  exitColors,
  phoneExit,
  haloScreens = false,
  haloLead = false,
  haloHost = null,
  lightGuide = false,
  showDoors = false,
  blackout = false,
  cameras = false,
  blockedDoor = null,
  onRig,
  shot,
  track,
  onTrack,
  fullCrowd = false,
  niceCrowd = false,
}: ClubTwinProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglOk, setWebglOk] = useState(true);

  const propsRef = useRef({ hall, smoke, closedExits, agents, cameraMode, partyPhase, talkingExits, autoplay, onCellClick, exitColors, phoneExit, haloLead, haloHost, shot, track, onTrack, showDoors, onRig, blackout, cameras, blockedDoor });
  propsRef.current = { hall, smoke, closedExits, agents, cameraMode, partyPhase, talkingExits, autoplay, onCellClick, exitColors, phoneExit, haloLead, haloHost, shot, track, onTrack, showDoors, onRig, blackout, cameras, blockedDoor };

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
    renderer.toneMappingExposure = 1.28;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftware = /swiftshader|llvmpipe|software|basic render/i.test(gpuStr);
    // No graphics chip: draw fewer pixels and no shadows, so the show still moves
    if (isSoftware && !fullCrowd) {
      renderer.setPixelRatio(0.6);
      renderer.shadowMap.enabled = false;
    }
    const maxInstancedCrowd = 140;
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x131816);
    scene.fog = new THREE.FogExp2(0x131816, 0.0075);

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
    const exitGreenTex = trackTex(createClubSignTexture('EXIT', '#15803d', '#bbf7d0', '#ffffff', maxAniso));
    const exitRedTex = trackTex(createClubSignTexture('CLOSED', '#991b1b', '#fca5a5', '#fef2f2', maxAniso));
    const noWayTex = trackTex(createClubSignTexture('NO WAY OUT', '#7f1d1d', '#f87171', '#fee2e2', maxAniso));

    const hallW = hall.cols * HALL_CELL_METERS;
    const hallD = hall.rows * HALL_CELL_METERS;
    const halfW = hallW / 2;
    const halfD = hallD / 2;
    const WALL_H = 2.05;
    const FRONT_WALL_H = 0.28; // Low cutaway south wall so bar and people are never hidden
    const WALL_T = 0.22;

    // --- Bright, crisp club lighting (1 shadow caster to stay fast on phones) ---
    const hemi = new THREE.HemisphereLight(0xb8d0ea, 0x3b332c, 1.45);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.5);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.001;
    scene.add(keyLight);

    const barWarmLight = new THREE.PointLight(0xffbf6b, 4.2, 16, 1.3);
    barWarmLight.position.set(-1.0, 2.5, halfD - 1.4);
    scene.add(barWarmLight);

    const partyLightA = new THREE.PointLight(0xd946ef, 4.6, 15, 1.35);
    partyLightA.position.set(-2.5, 2.6, -1.5);
    scene.add(partyLightA);

    const partyLightB = new THREE.PointLight(0x38bdf8, 4.6, 15, 1.35);
    partyLightB.position.set(2.5, 2.6, -0.5);
    scene.add(partyLightB);

    // Bright overhead room emergency fill light (turns ON when fire starts!)
    const roomEmergencyLight = new THREE.PointLight(0xfff7e6, 0, 24, 1.15);
    roomEmergencyLight.position.set(0, 4.2, 0.2);
    scene.add(roomEmergencyLight);

    // --- Ground & Club Floor ---
    const tablePlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(70, 70)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x131916, roughness: 0.94 })),
    );
    tablePlane.rotation.x = -Math.PI / 2;
    tablePlane.position.y = -0.06;
    scene.add(tablePlane);

    const baseFloor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(hallW + 0.6, 0.12, hallD + 0.6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x353d3a, roughness: 0.78, metalness: 0.08 })),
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

    // Glowing patterned dance floor (cols 2..7, rows 1..4 => 12 m x 8 m)
    const danceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: danceTex,
        emissiveMap: danceTex,
        emissive: new THREE.Color(0x90b4e8),
        emissiveIntensity: 0.72,
        roughness: 0.34,
        metalness: 0.15,
      }),
    );
    const danceFloor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(12, 8)), danceMat);
    danceFloor.rotation.x = -Math.PI / 2;
    danceFloor.position.set(0, 0.015, -1.0);
    danceFloor.receiveShadow = true;
    scene.add(danceFloor);

    // Moving colored floor spotlight pools during the party
    const partyPools: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }[] = [];
    const poolColors = [0xf472b6, 0x38bdf8, 0xfbbf24];
    for (let i = 0; i < 3; i++) {
      const pMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: sharedTex.warmGlow,
          color: poolColors[i],
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const pMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.4, 4.4)), pMat);
      pMesh.rotation.x = -Math.PI / 2;
      pMesh.position.set(-2.5 + i * 2.5, 0.028, -1.0);
      scene.add(pMesh);
      partyPools.push({ mesh: pMesh, mat: pMat, phase: i * 2.1 });
    }

    // --- Architectural Perimeter Walls with Cutaway South Front Wall ---
    const wallMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.plaster, color: 0xa3988b, roughness: 0.84 }));
    const wallTopMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x383430, roughness: 0.74 }));
    const woodMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0x9c6844, roughness: 0.58 }));
    const darkMetalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2d333a, roughness: 0.42, metalness: 0.58 }));

    const addWallSeg = (cx: number, cz: number, sx: number, sz: number, h = WALL_H) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sx, h, sz)), wallMat);
      m.position.set(cx, h / 2, cz);
      m.castShadow = h > 0.6;
      m.receiveShadow = true;
      scene.add(m);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sx + 0.02, 0.05, sz + 0.02)), wallTopMat);
      cap.position.set(cx, h + 0.025, cz);
      scene.add(cap);
    };

    // North wall (full height behind stage)
    addWallSeg(0, -halfD - WALL_T / 2, hallW + WALL_T * 2, WALL_T, WALL_H);

    // South wall (LOW cutaway plinth so bar, stools, bottles, and guests stay completely visible!)
    addWallSeg(-2.0, halfD + WALL_T / 2, 16.0, WALL_T, FRONT_WALL_H);
    addWallSeg(9.0, halfD + WALL_T / 2, 2.2, WALL_T, FRONT_WALL_H);

    // West wall (gaps at Garden door row 3 z=0 and Kitchen door row 6 z=6)
    addWallSeg(-halfW - WALL_T / 2, -4.0, WALL_T, 6.0, WALL_H);
    addWallSeg(-halfW - WALL_T / 2, 3.0, WALL_T, 4.2, 1.35);

    // East wall (gap at Main door row 3 z=0)
    addWallSeg(halfW + WALL_T / 2, -4.0, WALL_T, 6.0, WALL_H);
    addWallSeg(halfW + WALL_T / 2, 4.0, WALL_T, 6.2, 1.35);

    // North-west DJ booth & North-east Store room enclosed blocks
    const boothPos = cellToWorld(0, hall);
    addWallSeg(boothPos.x, boothPos.z, HALL_CELL_METERS - 0.08, HALL_CELL_METERS - 0.08, 1.85);

    const storePos = cellToWorld(hall.blockedDoor.wallCell, hall);
    addWallSeg(storePos.x, storePos.z, HALL_CELL_METERS - 0.08, HALL_CELL_METERS - 0.08, 1.85);

    // Store room locked door facing south toward hall + bold red NO WAY OUT sign
    const storeDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 1.72, 0.08)), woodMat);
    storeDoor.position.set(storePos.x, 0.86, storePos.z + HALL_CELL_METERS * 0.48);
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
      trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0x523c4e, roughness: 0.68 })),
    );
    stageMesh.position.set(0, 0.275, -halfD + 1.0);
    stageMesh.receiveShadow = true;
    stageMesh.castShadow = true;
    scene.add(stageMesh);

    const djDesk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.95, 0.85)), darkMetalMat);
    djDesk.position.set(0, 0.55 + 0.475, -halfD + 1.05);
    scene.add(djDesk);
    const djGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xa78bfa }));
    const djFront = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.5, 0.25)), djGlowMat);
    djFront.position.set(0, 1.06, -halfD + 1.49);
    scene.add(djFront);

    // Speakers on both sides of the stage
    const spkGeo = trackGeo(new THREE.BoxGeometry(0.95, 1.45, 0.75));
    const coneGeo = trackGeo(new THREE.CircleGeometry(0.26, 16));
    const coneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.48, metalness: 0.3 }));
    for (const sx of [-4.6, 4.6]) {
      const spk = new THREE.Mesh(spkGeo, darkMetalMat);
      spk.position.set(sx, 0.55 + 0.725, -halfD + 1.05);
      spk.castShadow = true;
      scene.add(spk);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(sx, 0.55 + 0.95, -halfD + 1.44);
      scene.add(cone);
    }

    // Sweeping colored DJ party light beams (turn OFF immediately when fire starts)
    const beamGroup = new THREE.Group();
    scene.add(beamGroup);
    const beamCones: { pivot: THREE.Group; mat: THREE.MeshBasicMaterial; phase: number }[] = [];
    const beamColors = [0xc084fc, 0x38bdf8, 0xf472b6, 0xfbbf24];
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(-4.2 + i * 2.8, 2.75, -halfD + 1.3);
      const bMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: beamColors[i],
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.75, 6.8, 16, 1, true)), bMat);
      cone.position.set(0, -3.4, 0);
      pivot.add(cone);
      pivot.rotation.x = 0.62;
      beamGroup.add(pivot);
      beamCones.push({ pivot, mat: bMat, phase: i * 1.65 });
    }

    // The moving-light rig: every lamp throws one beam and one pool, in the show and in a fire
    const rig: { body: THREE.Group; beam: THREE.Mesh; beamMat: THREE.MeshBasicMaterial; pool: THREE.Mesh; poolMat: THREE.MeshBasicMaterial; ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial }[] = [];
    if (lightGuide) {
      const trussGeo = trackGeo(new THREE.BoxGeometry(17.5, 0.1, 0.1));
      for (const z of [...new Set(RIG.map((f) => f.z))]) {
        if (z > 3) continue; // the front truss would hide the room from the camera
        const truss = new THREE.Mesh(trussGeo, darkMetalMat);
        truss.position.set(0, RIG[0].y + 0.2, z);
        scene.add(truss);
      }
      // Beam: 1 m long cone, stretched to the floor every frame, fading downwards
      const coneGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.62, 1, 20, 1, true));
      coneGeo.translate(0, -0.5, 0);
      const count = coneGeo.attributes.position.count;
      const shade = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) shade.fill(coneGeo.attributes.position.getY(i) > -0.5 ? 1 : 0.12, i * 3, i * 3 + 3);
      coneGeo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
      const pcv = document.createElement('canvas');
      pcv.width = pcv.height = 128;
      const pc = pcv.getContext('2d')!;
      const pg = pc.createRadialGradient(64, 64, 0, 64, 64, 64);
      pg.addColorStop(0, 'rgba(255,255,255,1)');
      pg.addColorStop(0.55, 'rgba(255,255,255,0.78)');
      pg.addColorStop(1, 'rgba(255,255,255,0)');
      pc.fillStyle = pg;
      pc.fillRect(0, 0, 128, 128);
      const poolTex = trackTex(new THREE.CanvasTexture(pcv));
      const poolGeo = trackGeo(new THREE.PlaneGeometry(2.7, 2.7));
      poolGeo.rotateX(-Math.PI / 2);
      const ringGeo = trackGeo(new THREE.RingGeometry(0.78, 0.9, 40));
      ringGeo.rotateX(-Math.PI / 2);
      const lampGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 0.3, 12));
      const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;
      for (const f of RIG) {
        const body = new THREE.Group();
        body.position.set(f.x, f.y, f.z);
        const lamp = new THREE.Mesh(lampGeo, darkMetalMat);
        lamp.visible = f.z < 3;
        const beamMat2 = trackMat(new THREE.MeshBasicMaterial({ ...add, vertexColors: true, side: THREE.DoubleSide }));
        const beam = new THREE.Mesh(coneGeo, beamMat2);
        body.add(lamp, beam);
        const poolMat = trackMat(new THREE.MeshBasicMaterial({ ...add, map: poolTex, toneMapped: false }));
        const pool = new THREE.Mesh(poolGeo, poolMat);
        pool.position.y = 0.06;
        const ringMat2 = trackMat(new THREE.MeshBasicMaterial({ ...add, toneMapped: false }));
        const ring = new THREE.Mesh(ringGeo, ringMat2);
        ring.position.y = 0.07;
        scene.add(body, pool, ring);
        rig.push({ body, beam, beamMat: beamMat2, pool, poolMat, ring, ringMat: ringMat2 });
      }
    }
    const DOWN = new THREE.Vector3(0, -1, 0);
    const shine = (i: number, x: number, z: number, color: number, level: number, guide: boolean) => {
      const r = rig[i];
      const f = RIG[i];
      _offset.set(x - f.x, -f.y, z - f.z);
      const len = _offset.length();
      r.body.quaternion.setFromUnitVectors(DOWN, _offset.normalize());
      r.beam.scale.set(1.25, len, 1.25);
      r.beam.visible = r.pool.visible = level > 0.01;
      r.ring.visible = guide && level > 0.01;
      r.beamMat.color.setHex(color);
      r.beamMat.opacity = (guide ? 0.3 : 0.26) * level * (f.z > 3 ? 0.35 : 1);
      r.poolMat.color.setHex(color);
      r.poolMat.opacity = (guide ? 0.95 : 0.5) * level;
      r.ringMat.color.setHex(color === 0xff2a1f ? 0xffc9c2 : 0xd9ffe6);
      r.ringMat.opacity = 0.85 * level;
      r.pool.position.x = r.ring.position.x = x;
      r.pool.position.z = r.ring.position.z = z;
      spots[i] = { id: f.id, x, z, on: level > 0.01 };
    };
    const spots: { id: number; x: number; z: number; on: boolean }[] = [];
    let spotsAt = 0;
    let routeKey = '';
    let routes: LightRoute[] = [];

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
      trackMat(new THREE.MeshStandardMaterial({ color: 0x452d1f, roughness: 0.25, metalness: 0.15 })),
    );
    barTop.position.set(barCenterX, 1.08, barCenterZ);
    scene.add(barTop);

    // Warm under-bar LED strip
    const barLedMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffc864 }));
    const barLed = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(9.2, 0.14)), barLedMat);
    barLed.position.set(barCenterX, 0.96, barCenterZ - 0.74);
    barLed.rotation.y = Math.PI;
    scene.add(barLed);

    // Instanced colorful bottles on the bar (1 draw call)
    const bottleGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.3, 8));
    const bottleMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.12 }));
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

    // Bar stools along the north side of the bar
    const stoolGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.16, 0.68, 10));
    const stoolMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4234, roughness: 0.65 }));
    const barStools = new THREE.InstancedMesh(stoolGeo, stoolMat, 8);
    for (let i = 0; i < 8; i++) {
      _m4.makeTranslation(barCenterX - 3.85 + i * 1.1, 0.34, barCenterZ - 1.08);
      barStools.setMatrixAt(i, _m4);
    }
    barStools.instanceMatrix.needsUpdate = true;
    scene.add(barStools);

    // --- Lounge Tables with Bright Warm Table Lamps ---
    const tableCount = hall.safePlaces.length;
    const tTopGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.06, 16));
    const tLegGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.14, 0.72, 10));
    const lampShadeGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 0.2, 10));
    const lampMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffe2a8 }));
    const tableTops = new THREE.InstancedMesh(tTopGeo, woodMat, tableCount);
    const tableLegs = new THREE.InstancedMesh(tLegGeo, darkMetalMat, tableCount);
    const tableLamps = new THREE.InstancedMesh(lampShadeGeo, lampMat, tableCount);
    const glowPlaneGeo = trackGeo(new THREE.PlaneGeometry(2.4, 2.4));
    const tableGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: sharedTex.warmGlow,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    hall.safePlaces.forEach((p, idx) => {
      const wp = cellToWorld(p.cell, hall);
      const offsetX = wp.x < 0 ? -0.22 : 0.22;
      const tx = wp.x + offsetX;
      const tz = wp.z;
      _m4.makeTranslation(tx, 0.74, tz);
      tableTops.setMatrixAt(idx, _m4);
      _m4.makeTranslation(tx, 0.36, tz);
      tableLegs.setMatrixAt(idx, _m4);
      _m4.makeTranslation(tx, 0.88, tz);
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

    // --- Back-Edge Wooden Columns & North-Only Palm Eave (never blocks bar or people!) ---
    const colGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.17, 2.75, 12));
    for (const [cx, cz] of [[-6.0, -4.8], [6.0, -4.8]]) {
      const col = new THREE.Mesh(colGeo, woodMat);
      col.position.set(cx, 1.38, cz);
      col.castShadow = true;
      scene.add(col);
    }

    const beamMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0x6e4a32, roughness: 0.72 }));
    const northRafter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(hallW, 0.12, 0.14)), beamMat);
    northRafter.position.set(0, 2.72, -halfD + 0.55);
    scene.add(northRafter);
    const thatchMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: palmTex,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const northStrip = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(hallW - 0.8, 0.95)), thatchMat);
    northStrip.rotation.x = -Math.PI / 2;
    northStrip.position.set(0, 2.78, -halfD + 0.48);
    scene.add(northStrip);

    // --- 4 Real Exit Doors + Overhead EXIT Signs + Optional Talking-Exit Sound Waves ---
    interface ExitVisual {
      id: string;
      cell: number;
      point: { x: number; z: number };
      signMat: THREE.MeshBasicMaterial;
      glowMesh: THREE.Mesh;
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

      const frameGroup = new THREE.Group();
      frameGroup.position.set(dp.x, 0, dp.z);
      if (exit.side === 'east') frameGroup.rotation.y = -Math.PI / 2;
      else if (exit.side === 'west') frameGroup.rotation.y = Math.PI / 2;
      else if (exit.side === 'south') frameGroup.rotation.y = Math.PI;

      const postH = exit.side === 'south' ? 1.55 : 2.15;
      const postGeo = trackGeo(new THREE.BoxGeometry(0.1, postH, 0.24));
      const postL = new THREE.Mesh(postGeo, darkMetalMat);
      postL.position.set(-exit.width / 2, postH / 2, 0);
      const postR = new THREE.Mesh(postGeo, darkMetalMat);
      postR.position.set(exit.width / 2, postH / 2, 0);
      const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(exit.width + 0.24, 0.14, 0.26)), darkMetalMat);
      lintel.position.set(0, postH + 0.04, 0);
      sign.position.set(0, postH + 0.36, 0.08);
      frameGroup.add(postL, postR, lintel, sign);
      scene.add(frameGroup);

      // Floor beacon glow (ONLY shown when talkingExits is true)
      const glowMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x3be057,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const glowMesh = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.85, 24)), glowMat);
      glowMesh.rotation.x = -Math.PI / 2;
      glowMesh.position.set(dp.x, 0.032, dp.z);
      scene.add(glowMesh);

      // Concentric expanding sound rings (ONLY shown when talkingExits is true and alarm is active)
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

      exitVisuals.push({ id: exit.id, cell: exit.cell, point: dp, signMat, glowMesh, glowMat, waveMeshes });
    }

    // The club's own cameras: small domes in the corners with a faint cone of view
    const camParts: { cone: THREE.Mesh; coneMat: THREE.MeshBasicMaterial; led: THREE.MeshBasicMaterial; group: THREE.Group }[] = [];
    if (cameras) {
      const bodyGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.26, 0.6));
      const ledGeo = trackGeo(new THREE.SphereGeometry(0.075, 10, 8));
      const coneGeo = trackGeo(new THREE.ConeGeometry(3.4, 9, 4, 1, true));
      coneGeo.rotateY(Math.PI / 4); coneGeo.translate(0, -4.5, 0); coneGeo.rotateX(-Math.PI / 2);
      for (const [cx, cz] of [[-9.6, -6.4], [9.6, -6.4], [-9.6, 6.2], [9.6, 6.2]]) {
        const group = new THREE.Group();
        group.position.set(cx, 3.5, cz);
        group.lookAt(cx * 0.12, 0.4, cz * 0.12);
        const led = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }));
        const dot = new THREE.Mesh(ledGeo, led); dot.position.set(0, 0.08, 0.34);
        const coneMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        const cone = new THREE.Mesh(coneGeo, coneMat);
        group.add(new THREE.Mesh(bodyGeo, darkMetalMat), dot, cone);
        scene.add(group);
        camParts.push({ cone, coneMat, led, group });
      }
    }
    // Crates that somebody left in front of a door
    const crateMat = trackMat(new THREE.MeshStandardMaterial({ map: sharedTex.wood, color: 0xffd09a, roughness: 0.8, emissive: 0x3a2410 }));
    const crateGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.72, 0.72));
    const blockRingGeo = trackGeo(new THREE.RingGeometry(1.25, 1.5, 48));
    const blockRingMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false, toneMapped: false }));
    const crates = new Map(exitVisuals.map((ev) => {
      const g = new THREE.Group(); const len = Math.hypot(ev.point.x, ev.point.z);
      const side = hall.exits.find((e) => e.id === ev.id)!.side;
      const along = side === 'east' || side === 'west';
      for (const [a, h, turn] of [[-0.55, 0.36, 0.1], [0.3, 0.36, -0.2], [-0.12, 1.08, 0.35]]) {
        const b = new THREE.Mesh(crateGeo, crateMat); b.position.set(along ? 0 : a, h, along ? a : 0); b.rotation.y = turn; b.castShadow = true; g.add(b);
      }
      const ring = new THREE.Mesh(blockRingGeo, blockRingMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; g.add(ring);
      g.position.set(ev.point.x * (1 - 0.75 / len), 0, ev.point.z * (1 - 0.75 / len));
      g.visible = false; scene.add(g);
      return [ev.id, g] as const;
    }));

    // Battery box at every exit: its own light, so it shines when everything else is dead
    const boxLights = exitVisuals.map((ev) => {
      const len = Math.hypot(ev.point.x, ev.point.z);
      const l = new THREE.PointLight(0x39ff88, 0, 8.5, 1.25);
      l.position.set(ev.point.x * (1 - 0.9 / len), 1.7, ev.point.z * (1 - 0.9 / len));
      scene.add(l);
      return l;
    });

    // --- Fire & Smoke Pool (flames + glow + 1 InstancedMesh smoke cloud) ---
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

    const fireLight = new THREE.PointLight(0xff6b1a, 0, 12, 1.5);
    fireLight.position.set(0, 1.4, 0);
    scene.add(fireLight);

    const PUFFS_PER_CELL = 5;
    const MAX_PUFFS = MAX_FIRE_CELLS * PUFFS_PER_CELL;
    const puffMesh = new THREE.InstancedMesh(
      trackGeo(new THREE.PlaneGeometry(1, 1)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: sharedTex.smokeCloud,
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
        }),
      ),
      MAX_PUFFS,
    );
    puffMesh.frustumCulled = false;
    puffMesh.visible = false;
    scene.add(puffMesh);

    // --- Unmistakable Blind Guest + Detailed Staff + 7-Part Articulated Instanced Crowd ---
    const blindRig: PersonRig = createPerson({
      role: 'blind',
      shirtColor: 0xe6f7ed,
      pantsColor: 0x1e2c3a,
      longHair: true,
      castShadow: false,
    });
    const staffRig: PersonRig = createPerson({ role: 'staff', castShadow: false });
    scene.add(blindRig.root, staffRig.root);

    // Extra crisp bright floor halo around the blind guest so she is effortless to spot on both sides
    const blindOuterHaloMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x5ef278,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const blindOuterHalo = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.56, 0.72, 32)), blindOuterHaloMat);
    blindOuterHalo.rotation.x = -Math.PI / 2;
    blindOuterHalo.position.y = 0.048;
    blindRig.root.add(blindOuterHalo);

    // 7-part instanced crowd (head, hair cap, torso, left arm, right arm, left leg, right leg)
    const headGeo = trackGeo(new THREE.SphereGeometry(0.118, 10, 8));
    const hairGeo = trackGeo(new THREE.SphereGeometry(0.125, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65));
    const torsoGeo = trackGeo(new THREE.CapsuleGeometry(0.135, 0.28, 4, 8));
    const armGeo = trackGeo(new THREE.CapsuleGeometry(0.038, 0.36, 4, 6));
    armGeo.translate(0, -0.18, 0); // pivot at shoulder
    const legGeo = trackGeo(new THREE.CapsuleGeometry(0.052, 0.56, 4, 6));
    legGeo.translate(0, -0.32, 0); // pivot at hip

    const instHeadMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.68 }));
    const instHairMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.85 }));
    const instTorsoMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.04 }));
    const instArmMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.74 }));
    const instLegMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.86 }));

    const crowdHeads = new THREE.InstancedMesh(headGeo, instHeadMat, maxInstancedCrowd);
    const crowdHair = new THREE.InstancedMesh(hairGeo, instHairMat, maxInstancedCrowd);
    const crowdTorsos = new THREE.InstancedMesh(torsoGeo, instTorsoMat, maxInstancedCrowd);
    const crowdLeftArms = new THREE.InstancedMesh(armGeo, instArmMat, maxInstancedCrowd);
    const crowdRightArms = new THREE.InstancedMesh(armGeo, instArmMat, maxInstancedCrowd);
    const crowdLeftLegs = new THREE.InstancedMesh(legGeo, instLegMat, maxInstancedCrowd);
    const crowdRightLegs = new THREE.InstancedMesh(legGeo, instLegMat, maxInstancedCrowd);

    const handGeo = trackGeo(new THREE.SphereGeometry(0.046, 8, 6));
    handGeo.translate(0, -0.41, 0);
    const shoeGeo = trackGeo(new THREE.CapsuleGeometry(0.05, 0.13, 3, 6));
    shoeGeo.rotateX(Math.PI / 2);
    shoeGeo.translate(0, -0.67, 0.05);
    const instShoeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.6 }));
    const crowdHandsL = new THREE.InstancedMesh(handGeo, instHeadMat, maxInstancedCrowd);
    const crowdHandsR = new THREE.InstancedMesh(handGeo, instHeadMat, maxInstancedCrowd);
    const crowdShoesL = new THREE.InstancedMesh(shoeGeo, instShoeMat, maxInstancedCrowd);
    const crowdShoesR = new THREE.InstancedMesh(shoeGeo, instShoeMat, maxInstancedCrowd);

    // One glowing phone in each pocket plus a floor ring, in the colour of the door it names
    const MAXP = 90;
    const phoneMat = trackMat(new THREE.MeshBasicMaterial({ toneMapped: false }));
    const phones = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(0.1, 0.19, 0.03)), phoneMat, MAXP);
    const auraMat = trackMat(new THREE.MeshBasicMaterial({ map: sharedTex.warmGlow, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const auras = new THREE.InstancedMesh(trackGeo(new THREE.PlaneGeometry(1.1, 1.1)), auraMat, MAXP);
    const ringMat = trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
    const ringG = trackGeo(new THREE.RingGeometry(0.27, 0.37, 24));
    ringG.rotateX(-Math.PI / 2);
    const phoneRings = new THREE.InstancedMesh(ringG, ringMat, MAXP);
    for (const m of [phones, auras, phoneRings]) { m.frustumCulled = false; m.visible = false; scene.add(m); }

    const allCrowdMeshes = [
      crowdHandsL,
      crowdHandsR,
      crowdShoesL,
      crowdShoesR,
      crowdHeads,
      crowdHair,
      crowdTorsos,
      crowdLeftArms,
      crowdRightArms,
      crowdLeftLegs,
      crowdRightLegs,
    ];
    for (const m of allCrowdMeshes) {
      m.frustumCulled = false;
      m.castShadow = true;
      scene.add(m);
    }

    const ambientPop = createSeededPopulation(maxInstancedCrowd, 202604, hall);

    // Pre-assign per-instance colors for varied skin, hair, shirts, and pants
    for (let i = 0; i < maxInstancedCrowd; i++) {
      const shirtHex = CROWD_SHIRTS[i % CROWD_SHIRTS.length];
      const skinHex = CROWD_SKINS[i % CROWD_SKINS.length];
      const hairHex = CROWD_HAIR[(i * 3 + 1) % CROWD_HAIR.length];
      const pantsHex = CROWD_PANTS[i % CROWD_PANTS.length];
      _col.setHex(shirtHex);
      crowdTorsos.setColorAt(i, _col);
      crowdLeftArms.setColorAt(i, _col);
      crowdRightArms.setColorAt(i, _col);
      _col.setHex(skinHex);
      crowdHeads.setColorAt(i, _col);
      crowdHandsL.setColorAt(i, _col);
      crowdHandsR.setColorAt(i, _col);
      _col.setHex(hairHex);
      crowdHair.setColorAt(i, _col);
      _col.setHex(pantsHex);
      crowdLeftLegs.setColorAt(i, _col);
      crowdRightLegs.setColorAt(i, _col);
    }
    for (const m of allCrowdMeshes) {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }

    // --- Halo Man on the club's own screens ---
    const HALO = 0x39ff88;
    const makeHalo = (solid: boolean) => {
      const rig = createPerson({ role: 'deaf', castShadow: false });
      const flat = trackMat(solid
        ? new THREE.MeshStandardMaterial({ color: 0x0c5a32, emissive: HALO, emissiveIntensity: 0.62, roughness: 0.35 })
        : new THREE.MeshBasicMaterial({ color: HALO, toneMapped: false }));
      rig.actor.traverse((o) => { if (o instanceof THREE.Mesh) o.material = flat; });
      const crown = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.2, 0.022, 8, 40)),
        trackMat(new THREE.MeshBasicMaterial({ color: 0xeafff2, toneMapped: false })),
      );
      crown.rotation.x = Math.PI / 2 - 0.22;
      crown.position.y = 1.86;
      rig.actor.add(crown);
      rig.root.visible = false;
      scene.add(rig.root);
      return rig;
    };
    const host3d = makeHalo(true);
    const hostGlow = new THREE.PointLight(HALO, 0, 5, 1.6);
    scene.add(hostGlow);

    // Screens: stage LED wall, then a strip on the wall beside each door. [x0,z0 -> x1,z1], base height, figure size
    interface Lane { exit: string; from: [number, number]; to: [number, number]; y: number; size: number; men: PersonRig[] }
    const zS = -halfD + 0.16;
    const xW = -halfW + 0.1;
    const xE = halfW - 0.1;
    const lanes: Lane[] = [
      { exit: 'garden', from: [-0.6, zS], to: [-5.8, zS], y: 0.95, size: 1.12, men: [] },
      { exit: 'main', from: [0.6, zS], to: [5.8, zS], y: 0.95, size: 1.12, men: [] },
      { exit: 'garden', from: [xW, -4.7], to: [xW, -1.2], y: 0.32, size: 0.92, men: [] },
      { exit: 'kitchen', from: [xW, 1.3], to: [xW, 4.9], y: 0.32, size: 0.92, men: [] },
      { exit: 'main', from: [xE, -4.7], to: [xE, -1.2], y: 0.32, size: 0.92, men: [] },
      { exit: 'terrace', from: [xE, 1.3], to: [xE, 6.5], y: 0.32, size: 0.92, men: [] },
    ];
    const ledMats: { mat: THREE.MeshBasicMaterial; lane: Lane | null }[] = [];
    const addLed = (x: number, y: number, z: number, w: number, h: number, ry: number, lane: Lane | null) => {
      const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.12, h + 0.12, 0.06)), darkMetalMat);
      frame.position.set(x, y, z);
      frame.rotation.y = ry;
      const mat = trackMat(new THREE.MeshBasicMaterial({ color: 0x1b1030, toneMapped: false }));
      const face = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, h)), mat);
      face.position.set(0, 0, 0.034);
      frame.add(face);
      scene.add(frame);
      ledMats.push({ mat, lane });
    };
    if (haloScreens) {
      addLed(-3.05, 1.95, -halfD + 0.05, 6.0, 2.35, 0, lanes[0]);
      addLed(3.05, 1.95, -halfD + 0.05, 6.0, 2.35, 0, lanes[1]);
      addLed(-halfW + 0.02, 1.2, -2.95, 4.0, 1.9, Math.PI / 2, lanes[2]);
      addLed(-halfW + 0.02, 1.2, 3.05, 4.1, 1.9, Math.PI / 2, lanes[3]);
      addLed(halfW - 0.02, 1.2, -2.95, 4.0, 1.9, -Math.PI / 2, lanes[4]);
      addLed(halfW - 0.02, 1.2, 3.9, 5.5, 1.9, -Math.PI / 2, lanes[5]);
      if (!lightGuide) for (const l of lanes) for (let k = 0; k < 2; k++) l.men.push(makeHalo(false));
    }

    // The same jointed people as the main characters, instead of the light instanced crowd
    const filmRigs: PersonRig[] = [];
    let rigsOn = fullCrowd || (niceCrowd && !isSoftware && window.matchMedia('(pointer: fine)').matches);
    let slowMs = 16;
    let eased = false;
    if (rigsOn) {
      const shirts = [0x31485f, 0x7d3040, 0xd9d2c4, 0x2f5d50, 0xb9853a, 0x23252b, 0x5a4a78, 0xa3543c, 0x8fa7b8, 0x6b2f55];
      const pants = [0x1d2430, 0x2b2b30, 0x3b3f4a, 0x4a3b30, 0x15171b];
      for (let i = 2; i < 80; i++) {
        const rig = createPerson({
          role: 'deaf', shirtColor: shirts[(i * 7) % shirts.length], pantsColor: pants[(i * 3) % pants.length],
          skinColor: CROWD_SKINS[(i * 5) % CROWD_SKINS.length], hairColor: [0x17120f, 0x241a14, 0x3a261a][i % 3],
          longHair: i % 5 < 2, castShadow: i % 2 === 0,
        });
        scene.add(rig.root);
        filmRigs.push(rig);
      }
    }

    // --- Orbit & Zoom Controls (Closer whole-club framing) ---
    let yaw = 0.0;
    let pitch = 0.78;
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
      zoom = Math.max(0.68, Math.min(1.45, zoom + e.deltaY * 0.0008));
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
      renderer.render(scene, camera);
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
    const camPos = new THREE.Vector3(0, 14, 15);
    const camLook = new THREE.Vector3(0, 0.3, 0);
    camera.position.copy(camPos); // the first resize draws before the first frame
    camera.lookAt(camLook);
    const wantPos = new THREE.Vector3();
    const wantLook = new THREE.Vector3();

    const setZeroAll = (idx: number) => {
      _m4.makeScale(0, 0, 0);
      crowdHandsL.setMatrixAt(idx, _m4);
      crowdHandsR.setMatrixAt(idx, _m4);
      crowdShoesL.setMatrixAt(idx, _m4);
      crowdShoesR.setMatrixAt(idx, _m4);
      crowdHeads.setMatrixAt(idx, _m4);
      crowdHair.setMatrixAt(idx, _m4);
      crowdTorsos.setMatrixAt(idx, _m4);
      crowdLeftArms.setMatrixAt(idx, _m4);
      crowdRightArms.setMatrixAt(idx, _m4);
      crowdLeftLegs.setMatrixAt(idx, _m4);
      crowdRightLegs.setMatrixAt(idx, _m4);
    };

    const renderFrame = (nowMs: number) => {
      const filmT = (window as unknown as { __filmT?: number }).__filmT;
      if (filmT === undefined) rafId = requestAnimationFrame(renderFrame);
      if (filmT === undefined && (document.hidden || !inView)) {
        prevMs = nowMs;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.001, (nowMs - prevMs) / 1000));
      const gap = nowMs - prevMs;
      if (!fullCrowd && !eased && elapsed > 1.5 && gap < 400) { // longer gaps are a window in the background
        slowMs += (gap - slowMs) * 0.05;
        if (slowMs > 48) { // under about 20 frames a second: light crowd, fewer pixels, no shadows
          eased = true;
          rigsOn = false;
          for (const rig of filmRigs) rig.root.visible = false;
          for (const m of allCrowdMeshes) m.visible = true;
          renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), 0.75));
          keyLight.castShadow = false;
        }
      }
      prevMs = nowMs;
      elapsed = filmT ?? elapsed + dt;

      const cur = propsRef.current;

      // Autoplay cycles 4 s party -> alarm with glowing green exit waves (4..15 s)
      const autoPhase = cur.autoplay ? elapsed % 15 : 0;
      const activeSmoke = cur.autoplay
        ? autoPhase >= 4.0
          ? clubDemoSmokeAt(autoPhase >= 10.5 ? 13 : 2, cur.hall)
          : []
        : cur.smoke;
      const closedSet = new Set(cur.closedExits ?? []);
      const smokeSet = new Set(activeSmoke);
      const alarm = activeSmoke.length > 0;
      const isParty = cur.partyPhase !== undefined ? cur.partyPhase : !alarm;
      const showTalking = cur.talkingExits !== false;

      // Party lights move before fire; when fire starts, party lights stop and room lights come on!
      if (isParty) {
        hemi.intensity = 1.48;
        keyLight.intensity = 1.45;
        barWarmLight.intensity = 4.6;
        roomEmergencyLight.intensity = 0.4;
        danceMat.emissiveIntensity = reducedMotion ? 0.68 : 0.62 + 0.22 * Math.sin(elapsed * 3.4);

        const tP = reducedMotion ? 0.4 : elapsed;
        partyLightA.intensity = 5.2;
        partyLightA.position.set(Math.sin(tP * 1.35) * 4.5, 2.7, -1.2 + Math.cos(tP * 1.1) * 2.2);
        partyLightB.intensity = 5.2;
        partyLightB.position.set(Math.cos(tP * 1.15) * 4.5, 2.7, -0.6 + Math.sin(tP * 1.4) * 2.2);

        for (let i = 0; i < beamCones.length; i++) {
          const b = beamCones[i];
          b.pivot.visible = !lightGuide;
          if (!reducedMotion) {
            b.pivot.rotation.z = Math.sin(elapsed * 1.2 + b.phase) * 0.62;
            b.pivot.rotation.x = 0.56 + Math.cos(elapsed * 0.95 + b.phase) * 0.22;
          }
        }
        for (const p of partyPools) {
          p.mesh.visible = !lightGuide;
          if (!reducedMotion) {
            p.mesh.position.x = Math.sin(elapsed * 1.05 + p.phase) * 4.4;
            p.mesh.position.z = -1.0 + Math.cos(elapsed * 0.85 + p.phase) * 2.6;
          }
        }
      } else {
        // Fire active: party lights off, bright white/warm room lights ON!
        hemi.intensity = 2.05;
        keyLight.intensity = 2.1;
        barWarmLight.intensity = 3.2;
        roomEmergencyLight.intensity = 4.8;
        danceMat.emissiveIntensity = 0.16;
        partyLightA.intensity = 0;
        partyLightB.intensity = 0;
        for (const b of beamCones) b.pivot.visible = false;
        for (const p of partyPools) p.mesh.visible = false;
      }

      if (lightGuide) {
        const guiding = !isParty && Boolean(cur.haloLead);
        const key = guiding ? `${activeSmoke.join()}|${[...closedSet].join()}` : '';
        if (key !== routeKey) {
          routeKey = key;
          routes = guiding ? lightRoutes(activeSmoke, [...closedSet], cur.hall) : [];
        }
        if (cur.showDoors) {
          hemi.intensity = 0.8;
          keyLight.intensity = 0.7;
          partyLightA.intensity = partyLightB.intensity = 0;
          RIG.forEach((f, i) => {
            const near = [...exitVisuals].sort((a, b) => Math.hypot(a.point.x - f.x, a.point.z - f.z) - Math.hypot(b.point.x - f.x, b.point.z - f.z));
            const door = near[0];
            const nth = RIG.slice(0, i).filter((g) => [...exitVisuals].sort((a, b) => Math.hypot(a.point.x - g.x, a.point.z - g.z) - Math.hypot(b.point.x - g.x, b.point.z - g.z))[0] === door).length;
            const inward = 1 + nth * 1.7;
            const len = Math.hypot(door.point.x, door.point.z);
            const k = Math.max(0, 1 - inward / len);
            shine(i, door.point.x * k, door.point.z * k, 0xb99a62, 0.8, true);
          });
        } else if (isParty) {
          const colors = [0xc084fc, 0x38bdf8, 0xf472b6, 0xfbbf24];
          const t = reducedMotion ? 0.4 : elapsed;
          RIG.forEach((f, i) => shine(i, f.x * 0.62 + Math.sin(t * 1.3 + i * 1.9) * 2.6, f.z * 0.55 - 0.6 + Math.cos(t * 1.05 + i * 1.3) * 2.2, colors[(i + Math.floor(t * 0.5)) % 4], 1, false));
        } else {
          // Bright enough to walk, but the path is the brightest thing in the room
          hemi.intensity = 1.15;
          keyLight.intensity = 1.05;
          roomEmergencyLight.intensity = 2.2;
          danceMat.emissiveIntensity = 0.04;
          const pools = lightPools(routes, reducedMotion ? 1.5 : elapsed, GUIDES);
          RIG.forEach((f, i) => {
            const p = pools.find((q) => q.fixture.id === f.id);
            if (guiding && f.id === GUARD.id) shine(i, DEAD_END.x, DEAD_END.z, 0xff2a1f, 1, true);
            else if (p) shine(i, p.at.x, p.at.z, 0x2dff84, p.level, true);
            else shine(i, f.x, f.z, 0, 0, false);
          });
        }
        if (cur.onRig && elapsed - spotsAt > 0.1) {
          spotsAt = elapsed;
          cur.onRig([...spots]);
        }
      }

      if (cur.blackout && !isParty) {
        hemi.intensity = 0.42;
        keyLight.intensity = 0.3;
        barWarmLight.intensity = 0;
        roomEmergencyLight.intensity = 0;
        partyLightA.intensity = partyLightB.intensity = 0;
        danceMat.emissiveIntensity = 0;
      }
      for (const cam of camParts) {
        const live = !cur.blackout;
        cam.cone.visible = live;
        cam.coneMat.opacity = reducedMotion ? 0.05 : 0.04 + 0.018 * Math.sin(elapsed * 2);
        cam.led.color.setHex(live ? 0x38bdf8 : 0x1a1a1a);
      }
      for (const [id, g] of crates) g.visible = cur.blockedDoor === id;
      const lampsOn = !(cur.blackout && !isParty);
      tableGlowMat.visible = lampsOn;
      lampMat.color.setHex(lampsOn ? 0xffe2a8 : 0x14120f);
      barLedMat.color.setHex(lampsOn ? 0xffc864 : 0x0c0a08);
      djGlowMat.color.setHex(lampsOn ? 0xa78bfa : 0x08080a);
      boxLights.forEach((l, i) => {
        const ev = exitVisuals[i];
        const lost = closedSet.has(ev.id) || smokeSet.has(ev.cell) || cur.blockedDoor === ev.id;
        l.color.setHex(lost ? 0xff2a1f : 0x39ff88);
        l.intensity = cur.blackout && !isParty && showTalking ? (lost ? 5 : reducedMotion ? 15 : 13 + 4 * Math.sin(elapsed * 4)) : 0;
      });

      // Update Exit signs & optional SoundHalo talking-exit waves
      for (const ev of exitVisuals) {
        const blocked = closedSet.has(ev.id) || smokeSet.has(ev.cell) || (cur.blockedDoor === ev.id);
        ev.signMat.map = blocked ? exitRedTex : exitGreenTex;
        ev.signMat.needsUpdate = true;
        ev.signMat.color.setHex(cur.blackout && !isParty && !showTalking ? 0x16191a : 0xffffff);

        // Without SoundHalo: plain exit signs only, no floor beacon glow and no green sound rings
        ev.glowMesh.visible = showTalking;
        if (showTalking) {
          ev.glowMat.color.setHex(blocked ? 0xef4444 : cur.exitColors?.[ev.id] ?? 0x32e054);
          ev.glowMat.opacity = alarm ? (blocked ? 0.55 : 0.72) : 0.25;
        }

        for (let w = 0; w < ev.waveMeshes.length; w++) {
          const wm = ev.waveMeshes[w];
          const showWave = showTalking && alarm && !blocked;
          wm.mesh.visible = showWave;
          if (showWave) {
            const u = reducedMotion ? (w + 1) / 3 : ((elapsed * 0.65 + w * 0.5) % 1);
            const sc = 0.8 + u * 4.2;
            wm.mesh.scale.set(sc, 1, sc);
            wm.mat.opacity = (1 - u) * 0.72;
            wm.mat.color.setHex(cur.exitColors?.[ev.id] ?? 0x6bf278);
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
        const moving = !isParty && Math.hypot(blindAgent.vx, blindAgent.vz) > 0.08;
        blindRig.applyPose({
          pose: moving ? 'walking' : alarm ? 'listening' : 'standing',
          x: blindAgent.x,
          z: blindAgent.z,
          yaw: blindAgent.yaw,
          walkDistance: blindAgent.walkDistance,
          time: elapsed,
          soundOrigin: showTalking && alarm && targetEv ? targetEv.point : null,
          haloColor: 0x5ef278,
          showHalo: true,
          reducedMotion,
        });
        const pScale = reducedMotion ? 1 : 0.94 + 0.14 * Math.sin(elapsed * 3.4);
        blindOuterHalo.scale.set(pScale, pScale, 1);
      } else {
        blindRig.root.visible = false;
      }

      if (staffAgent && staffAgent.exitedAt === null) {
        staffRig.root.visible = true;
        const moving = !isParty && Math.hypot(staffAgent.vx, staffAgent.vz) > 0.08;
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

      // Update 7-part articulated crowd figures (distinct heads, hair, torsos, swinging arms & legs)
      let instIdx = 0;
      for (let i = 2; i < list.length && instIdx < maxInstancedCrowd; i++) {
        const a = list[i];
        if (a.exitedAt !== null) {
          setZeroAll(instIdx++);
          continue;
        }
        const hs = a.heightScale;
        const bw = a.bodyWidth ?? 1.0;
        const moving = !isParty && Math.hypot(a.vx, a.vz) > 0.08;
        const seatedParty = isParty && a.atTable;
        const stride = reducedMotion ? 0 : moving ? Math.sin(a.walkDistance * 5.6 + a.phase) : 0;

        const bob = reducedMotion
          ? 0
          : moving
            ? Math.abs(Math.cos(a.walkDistance * 5.6 + a.phase)) * 0.055
            : isParty && !seatedParty
              ? Math.abs(Math.sin(elapsed * 4.4 + a.phase)) * 0.08
              : 0;
        const sway =
          !reducedMotion && isParty && !seatedParty
            ? Math.sin(elapsed * 2.6 + a.phase) * 0.22
            : 0;

        const seatDrop = seatedParty ? 0.26 : 0;
        const yawEff = a.yaw + sway;
        _euler.set(0, yawEff, 0);
        _baseQuat.setFromEuler(_euler);

        const hipY = (0.76 - seatDrop + bob) * hs;
        const torsoY = (1.03 - seatDrop + bob) * hs;
        const shoulderY = (1.22 - seatDrop + bob) * hs;
        const headY = (1.45 - seatDrop + bob) * hs;

        // Torso (varied width for distinct body shapes)
        _pos.set(a.x, torsoY, a.z);
        _scale.set(bw * 1.04, hs, bw * 0.74);
        _m4.compose(_pos, _baseQuat, _scale);
        crowdTorsos.setMatrixAt(instIdx, _m4);

        // Head
        _pos.set(a.x, headY, a.z);
        _scale.set(0.95 * hs, 1.04 * hs, 0.96 * hs);
        _m4.compose(_pos, _baseQuat, _scale);
        crowdHeads.setMatrixAt(instIdx, _m4);

        // Hair cap (varied height/volume per hairIndex)
        const hairVol = 1.0 + ((a.hairIndex ?? 0) % 3) * 0.09;
        _euler.set(-0.18, yawEff, 0);
        _quat.setFromEuler(_euler);
        _pos.set(a.x, headY + 0.025 * hs, a.z);
        _scale.set(0.98 * hs, hairVol * hs, 1.04 * hs);
        _m4.compose(_pos, _quat, _scale);
        crowdHair.setMatrixAt(instIdx, _m4);

        // Left & Right Legs (swing opposite each other when running; bent forward when seated at table)
        const legSwingL = seatedParty ? -1.15 : moving ? stride * 0.65 : 0;
        const legSwingR = seatedParty ? -1.15 : moving ? -stride * 0.65 : 0;
        const hipOff = 0.095 * bw;

        _offset.set(hipOff, 0, 0).applyQuaternion(_baseQuat);
        _euler.set(legSwingL, 0, 0);
        _localQuat.setFromEuler(_euler);
        _quat.copy(_baseQuat).multiply(_localQuat);
        _pos.set(a.x + _offset.x, hipY, a.z + _offset.z);
        _scale.set(bw * 0.95, hs, bw * 0.95);
        _m4.compose(_pos, _quat, _scale);
        crowdLeftLegs.setMatrixAt(instIdx, _m4);
        crowdShoesL.setMatrixAt(instIdx, _m4);

        _offset.set(-hipOff, 0, 0).applyQuaternion(_baseQuat);
        _euler.set(legSwingR, 0, 0);
        _localQuat.setFromEuler(_euler);
        _quat.copy(_baseQuat).multiply(_localQuat);
        _pos.set(a.x + _offset.x, hipY, a.z + _offset.z);
        _m4.compose(_pos, _quat, _scale);
        crowdRightLegs.setMatrixAt(instIdx, _m4);
        crowdShoesR.setMatrixAt(instIdx, _m4);

        // Left & Right Arms (dance/raise drink in party, swing opposite legs when running)
        const shOff = 0.18 * bw;
        let armPitchL = 0.08;
        let armPitchR = 0.08;
        let armRollL = 0.12;
        let armRollR = -0.12;
        if (moving) {
          armPitchL = -stride * 0.72;
          armPitchR = stride * 0.72;
        } else if (isParty && !reducedMotion) {
          if (seatedParty) {
            // Raise drink gently on right hand
            armPitchR = -0.78 - 0.18 * Math.sin(elapsed * 2.2 + a.phase);
            armPitchL = -0.25;
          } else {
            // Dance with arms moving rhythmically
            const danceWave = Math.sin(elapsed * 4.4 + a.phase);
            armPitchL = -1.15 + danceWave * 0.55;
            armPitchR = -1.15 - danceWave * 0.55;
            armRollL = 0.35;
            armRollR = -0.35;
          }
        }

        _offset.set(shOff, 0, 0).applyQuaternion(_baseQuat);
        _euler.set(armPitchL, 0, armRollL);
        _localQuat.setFromEuler(_euler);
        _quat.copy(_baseQuat).multiply(_localQuat);
        _pos.set(a.x + _offset.x, shoulderY, a.z + _offset.z);
        _scale.set(bw * 0.92, hs, bw * 0.92);
        _m4.compose(_pos, _quat, _scale);
        crowdLeftArms.setMatrixAt(instIdx, _m4);
        crowdHandsL.setMatrixAt(instIdx, _m4);

        _offset.set(-shOff, 0, 0).applyQuaternion(_baseQuat);
        _euler.set(armPitchR, 0, armRollR);
        _localQuat.setFromEuler(_euler);
        _quat.copy(_baseQuat).multiply(_localQuat);
        _pos.set(a.x + _offset.x, shoulderY, a.z + _offset.z);
        _m4.compose(_pos, _quat, _scale);
        crowdRightArms.setMatrixAt(instIdx, _m4);
        crowdHandsR.setMatrixAt(instIdx, _m4);

        instIdx++;
      }
      while (instIdx < maxInstancedCrowd) {
        setZeroAll(instIdx++);
      }
      for (const m of allCrowdMeshes) {
        m.instanceMatrix.needsUpdate = true;
      }

      if (rigsOn) {
        for (const m of allCrowdMeshes) m.visible = false;
        filmRigs.forEach((rig, k) => {
          const a = list[k + 2];
          rig.root.visible = Boolean(a) && a.exitedAt === null;
          if (!rig.root.visible) return;
          const sp = Math.hypot(a.vx, a.vz);
          rig.applyPose({
            pose: isParty ? (a.atTable || cur.showDoors ? 'standing' : 'dancing') : sp > 0.75 ? 'running' : sp > 0.1 ? 'walking' : 'standing',
            x: a.x, z: a.z, yaw: a.yaw + (isParty ? Math.sin(a.phase * 5) * 0.9 : 0),
            walkDistance: isParty ? a.phase * 7 : a.walkDistance,
            time: elapsed + (isParty ? (a.id % 4) * 0.18 : 0), showHalo: false, reducedMotion,
          });
          rig.root.scale.setScalar(a.heightScale);
        });
      }

      // Halo Man
      const hh = cur.haloHost;
      host3d.root.visible = Boolean(hh);
      hostGlow.intensity = hh ? 5 : 0;
      if (hh) {
        host3d.applyPose({ pose: hh.pose, x: hh.x, y: hh.y ?? 0, z: hh.z, yaw: hh.yaw, walkDistance: hh.walked ?? 0, time: elapsed, haloColor: HALO, showHalo: true, reducedMotion });
        hostGlow.position.set(hh.x, 1.5 + (hh.y ?? 0), hh.z + 0.6);
      }
      if (haloScreens) {
        const leading = Boolean(cur.haloLead) && !isParty;
        const lost = (id: string) => {
          const e = exitVisuals.find((q) => q.id === id);
          return !e || closedSet.has(id) || smokeSet.has(e.cell);
        };
        // Stage wall has two halves: when the door ahead of one half is lost, Halo turns round to the other door
        const turns = (l: Lane) =>
          (l === lanes[0] && lost(l.exit) && !lost(lanes[1].exit)) || (l === lanes[1] && lost(l.exit) && !lost(lanes[0].exit));
        for (const { mat, lane } of ledMats) {
          if (isParty) mat.color.setHSL((0.78 + 0.12 * Math.sin(elapsed * 1.7 + (lane ? lanes.indexOf(lane) : 0))) % 1, 0.75, 0.2 + 0.1 * Math.abs(Math.sin(elapsed * 4.4)));
          else if (lane && lost(lane.exit) && !turns(lane) && !lightGuide) mat.color.setHex(0x3a0508);
          else if (cur.blackout) mat.color.setHex(0x020303);
          else mat.color.setHex(leading && !lightGuide ? 0x02190d : 0x08090b);
        }
        if (!lightGuide) for (const l of lanes) {
          const gone = lost(l.exit);
          const turned = turns(l);
          const A = turned ? l.to : l.from;
          const B = turned ? l.from : l.to;
          const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
          l.men.forEach((m, k) => {
            m.root.visible = leading && (!gone || turned);
            if (!m.root.visible) return;
            const d = elapsed * 2.5 + (k * len) / l.men.length;
            const u = (d % len) / len;
            m.applyPose({ pose: 'running', x: A[0] + (B[0] - A[0]) * u, y: l.y, z: A[1] + (B[1] - A[1]) * u, yaw: Math.atan2(B[0] - A[0], B[1] - A[1]), walkDistance: d, time: elapsed, showHalo: false, reducedMotion });
            m.root.scale.setScalar(l.size);
            // flat, like a picture on a screen
            if (Math.abs(A[0] - B[0]) < 0.01) m.root.scale.x = 0.08; else m.root.scale.z = 0.08;
          });
        }
      }

      // Phones: colour = the door that phone is naming
      const showPhones = Boolean(cur.phoneExit) && alarm;
      phones.visible = auras.visible = phoneRings.visible = showPhones;
      if (showPhones && cur.phoneExit) {
        const buzz = reducedMotion ? 0 : Math.sin(elapsed * 60) * 0.02;
        let n = 0;
        for (const a of list) {
          if (n >= MAXP) break;
          const ex = a.exitedAt === null ? cur.phoneExit(a) : null;
          if (!ex) continue;
          _col.setHex(cur.exitColors?.[ex] ?? 0x5ef278);
          _euler.set(0, a.yaw, 0);
          _quat.setFromEuler(_euler);
          _offset.set(0.2, 0, 0.05).applyQuaternion(_quat);
          _pos.set(a.x + _offset.x + buzz, 0.8, a.z + _offset.z);
          _scale.set(1, 1, 1);
          _m4.compose(_pos, _quat, _scale);
          phones.setMatrixAt(n, _m4);
          phones.setColorAt(n, _col);
          const pul = reducedMotion ? 1 : 1 + 0.25 * Math.sin(elapsed * 9 + a.phase);
          _scale.set(pul, pul, 1);
          _m4.compose(_pos, camera.quaternion, _scale);
          auras.setMatrixAt(n, _m4);
          auras.setColorAt(n, _col);
          _m4.makeTranslation(a.x, 0.05, a.z);
          phoneRings.setMatrixAt(n, _m4);
          phoneRings.setColorAt(n, _col);
          n++;
        }
        for (const m of [phones, auras, phoneRings]) {
          m.count = n;
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
      }

      // Closer camera framing: fills viewport cleanly at 390px and 1400px, or follows blind guest
      if (cur.cameraMode === 'blind' && blindAgent && blindAgent.exitedAt === null) {
        wantLook.set(blindAgent.x, 0.95, blindAgent.z);
        wantPos.set(blindAgent.x + 2.2, 4.4, blindAgent.z + 4.8);
      } else {
        const aspect = Math.max(0.42, camera.aspect);
        const vFovRad = (camera.fov * Math.PI) / 180;
        const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);
        const needForW = (hallW * 0.53) / Math.tan(hFovRad / 2);
        const needForD = (hallD * 0.56) / Math.tan(vFovRad / 2);
        const dist = Math.max(needForW, needForD, 14.0) * zoom;
        const autoYaw = cur.autoplay && !reducedMotion && !dragging ? Math.sin(elapsed * 0.16) * 0.22 : 0;
        const effYaw = yaw + autoYaw;
        wantLook.set(0, 0.2, 0.25);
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

      if (cur.shot) {
        const c = cur.shot;
        camera.position.set(c[0], c[1], c[2]);
        camPos.copy(camera.position);
        camLook.set(c[3], c[4], c[5]);
        camera.lookAt(camLook);
        if (c[6] && camera.fov !== c[6]) {
          camera.fov = c[6];
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
      }
      if (cur.track && cur.onTrack) {
        const pts: Record<number, { x: number; y: number; foot: number; out: boolean }> = {};
        for (const id of cur.track) {
          const a = list[id];
          if (!a) continue;
          _pos.set(a.x, 1.75 * a.heightScale, a.z).project(camera);
          const top = { x: _pos.x * 0.5 + 0.5, y: 0.5 - _pos.y * 0.5 };
          _pos.set(a.x, 0, a.z).project(camera);
          pts[id] = { ...top, foot: 0.5 - _pos.y * 0.5, out: a.exitedAt !== null };
        }
        cur.onTrack(pts);
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(renderFrame);
    (window as unknown as { __clubFrame?: () => void }).__clubFrame = () => renderFrame(performance.now());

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
      host3d.dispose();
      for (const l of lanes) for (const m of l.men) m.dispose();
      for (const r of filmRigs) r.dispose();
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
      className={`relative overflow-hidden rounded-xl bg-[#131816] touch-none select-none ${className}`}
    />
  );
}

export default Club;
