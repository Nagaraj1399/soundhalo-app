import * as THREE from 'three';
import { layoutColumns, zones, type Layout, type Zone } from '../shared/building';
import {
  CELL_W,
  CORR_D,
  DOOR_H,
  DOOR_W,
  HALF_CORR,
  PLINTH_H,
  RAIL_Y,
  ROOM_D,
  STAIR_W,
  WALL_H,
  WALL_T,
  columnToX,
  roomAnchors,
} from './geometry';
import { createFloorBadgeTexture, type HotelTextures } from './textures';

export interface DoorController {
  room: string;
  pivot: THREE.Group;
  sign: -1 | 1;
  current: number;
  target: number;
}

export interface AlarmBeaconController {
  rotor: THREE.Group;
  lensMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial;
}

export interface WallAnimEntry {
  mesh: THREE.InstancedMesh;
  index: number;
  baseMatrix: THREE.Matrix4;
  order: number;
}

export interface BuiltHotel {
  group: THREE.Group;
  hitMeshes: THREE.Mesh[];
  doors: Map<string, DoorController>;
  beacons: AlarmBeaconController[];
  safeTicks: { A: THREE.Mesh; B: THREE.Mesh };
  setWallBuildProgress: (elapsed: number) => void;
  updateVisuals: (opts: {
    dt: number;
    time: number;
    alarm: boolean;
    smokeIntensity: Map<Zone, number>;
    occupiedRooms: Set<string>;
    litPhoneRooms: Set<string>;
    doorTargets: Map<string, number>;
    safeTickA: boolean;
    safeTickB: boolean;
    reducedMotion: boolean;
  }) => void;
  dispose: () => void;
}

const RUNNER_COLORS = [0x8b3a3a, 0x355c57, 0x7a5c38, 0x45536b, 0x6b4752, 0x496142];
const _dummy = new THREE.Object3D();
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

interface BoxInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry?: number;
  color?: number;
  order?: number;
}

function buildInstancedBoxes(
  items: BoxInstance[],
  material: THREE.Material,
  castShadow: boolean,
  receiveShadow: boolean,
  forceInstanceColor = false,
): THREE.InstancedMesh | null {
  if (items.length === 0) return null;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  let hasColors = forceInstanceColor;
  items.forEach((it, i) => {
    _dummy.position.set(it.x, it.y, it.z);
    _dummy.rotation.set(0, it.ry ?? 0, 0);
    _dummy.scale.set(it.sx, it.sy, it.sz);
    _dummy.updateMatrix();
    mesh.setMatrixAt(i, _dummy.matrix);
    if (it.color !== undefined) {
      hasColors = true;
      _color.setHex(it.color);
      mesh.setColorAt(i, _color);
    } else if (forceInstanceColor) {
      _color.setHex(0xffffff);
      mesh.setColorAt(i, _color);
    }
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (hasColors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Creates a custom wood door texture with carved recessed panel and brass lever handle (1 draw call per door). */
function createDoorTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#63412b';
  ctx.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 128; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(130,88,56,0.16)' : 'rgba(28,16,8,0.14)';
    ctx.fillRect(x, 0, 3, 256);
  }
  // Recessed upper & lower wood molding panels
  ctx.strokeStyle = '#3b2416';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 20, 92, 98);
  ctx.strokeRect(18, 134, 92, 98);
  ctx.strokeStyle = '#8b6142';
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 24, 84, 90);
  ctx.strokeRect(22, 138, 84, 90);
  // Brass handle plate on left latch edge
  ctx.fillStyle = '#cfa963';
  ctx.fillRect(10, 118, 18, 10);
  ctx.fillStyle = '#e5c683';
  ctx.fillRect(12, 120, 22, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

interface LabelPlacement {
  text: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  rx: number;
  ry: number;
}

/** Packs all room plates or floor badges into ONE canvas atlas + ONE merged BufferGeometry (1 draw call total!). */
function buildMergedLabelAtlas(
  items: LabelPlacement[],
  style: 'plate' | 'floor',
  maxAniso: number,
): { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial; tex: THREE.CanvasTexture } | null {
  if (items.length === 0) return null;
  const cols = 4;
  const rows = Math.ceil(items.length / cols);
  const cellW = 128;
  const cellH = 64;
  const c = document.createElement('canvas');
  c.width = cols * cellW;
  c.height = rows * cellH;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  items.forEach((it, i) => {
    const gx = (i % cols) * cellW;
    const gy = Math.floor(i / cols) * cellH;
    if (style === 'plate') {
      ctx.fillStyle = '#1d1a17';
      ctx.fillRect(gx + 2, gy + 2, cellW - 4, cellH - 4);
      ctx.strokeStyle = '#c5a468';
      ctx.lineWidth = 4;
      ctx.strokeRect(gx + 5, gy + 5, cellW - 10, cellH - 10);
      ctx.fillStyle = '#f2e4c2';
    } else {
      ctx.fillStyle = 'rgba(232, 224, 206, 0.80)';
    }
    const fs = it.text.length > 5 ? 24 : it.text.length > 3 ? 30 : 38;
    ctx.font = `700 ${fs}px "Red Hat Display", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(it.text, gx + cellW / 2, gy + cellH / 2 + 2);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const v = new THREE.Vector3();
  const euler = new THREE.Euler();

  items.forEach((it, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const u0 = col / cols;
    const u1 = (col + 1) / cols;
    // Canvas top is V = 1 in Three.js Texture flipY = true
    const v1 = 1 - row / rows;
    const v0 = 1 - (row + 1) / rows;

    const hw = it.w / 2;
    const hh = it.h / 2;
    const corners: [number, number, number][] = [
      [-hw, -hh, 0],
      [hw, -hh, 0],
      [hw, hh, 0],
      [-hw, hh, 0],
    ];
    euler.set(it.rx, it.ry, 0);
    const base = i * 4;
    for (const [cx, cy, cz] of corners) {
      v.set(cx, cy, cz).applyEuler(euler);
      positions.push(v.x + it.x, v.y + it.y, v.z + it.z);
    }
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: style === 'floor',
    depthWrite: style !== 'floor',
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, geo, mat, tex };
}

/**
 * Builds the detailed furnished 3D hotel floor from a Layout using shared geometry,
 * InstancedMesh, and merged label atlases so total scene draw calls stay well under 150.
 */
export function buildHotelModel(
  layout: Layout,
  textures: HotelTextures,
  maxAniso: number,
  isSoftwareGl: boolean,
  animateWalls: boolean,
): BuiltHotel {
  const group = new THREE.Group();
  const hitMeshes: THREE.Mesh[] = [];
  const doors = new Map<string, DoorController>();
  const beacons: AlarmBeaconController[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { ownedGeos.push(g); return g; };
  const trackMat = <T extends THREE.Material>(m: T): T => { ownedMats.push(m); return m; };
  const trackTex = <T extends THREE.Texture>(t: T): T => { ownedTexs.push(t); return t; };

  const cols = layoutColumns(layout);
  const corrTotalW = cols * CELL_W;
  const totalW = corrTotalW + 2 * STAIR_W;
  const totalD = CORR_D + 2 * ROOM_D;
  const outerZTop = -(HALF_CORR + ROOM_D);
  const outerZBot = HALF_CORR + ROOM_D;

  // Shared PBR materials
  const plinthMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x171b18, roughness: 0.9, metalness: 0.04 }));
  const corrWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.72, metalness: 0.05 }));
  const corrCarpetMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.corridorCarpet, roughness: 0.92, metalness: 0.02 }));
  const roomCarpetMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.roomCarpet, roughness: 0.94, metalness: 0.01 }));
  const emptyFloorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161a17, roughness: 0.95 }));
  const plasterMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.plaster, color: 0xe6dccb, roughness: 0.82, metalness: 0.02 }));
  const cutCapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x26231f, roughness: 0.65, metalness: 0.08 }));
  const woodMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x724d34, roughness: 0.56, metalness: 0.06 }));
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x452d1e, roughness: 0.6, metalness: 0.06 }));
  const doorTex = trackTex(createDoorTexture(maxAniso));
  const doorMat = trackMat(new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.52, metalness: 0.08 }));
  const brassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc8a463, roughness: 0.28, metalness: 0.82 }));
  const sheetMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.86, metalness: 0.01 }));
  const pillowMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfcfaf5, roughness: 0.9, metalness: 0.01 }));
  const runnerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 }));
  const windowGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8bb4e8,
      emissive: 0x2c4b75,
      emissiveIntensity: 0.65,
      roughness: 0.14,
      metalness: 0.12,
      transparent: true,
      opacity: 0.78,
    }),
  );
  const stairStepMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b403c, roughness: 0.82, metalness: 0.04 }));
  const alarmBoxMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb8221a, roughness: 0.35, metalness: 0.2, emissive: 0x3a0704, emissiveIntensity: 0.4 }));

  // Base plinth + corridor hardwood + patterned carpet runner
  const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(totalW + 0.6, PLINTH_H, totalD + 0.6)), plinthMat);
  plinth.position.y = -PLINTH_H / 2;
  plinth.receiveShadow = true;
  group.add(plinth);

  const corrFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(totalW, 0.024, CORR_D)), corrWoodMat);
  corrFloor.position.y = 0.012;
  corrFloor.receiveShadow = true;
  group.add(corrFloor);

  textures.corridorCarpet.repeat.set(Math.max(2, cols), 1);
  const runner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(corrTotalW + 0.4, 0.014, CORR_D - 0.54)), corrCarpetMat);
  runner.position.y = 0.026;
  runner.receiveShadow = true;
  group.add(runner);

  // Instanced geometry collectors
  const walls: BoxInstance[] = [];
  const wallCaps: BoxInstance[] = [];
  const trims: BoxInstance[] = [];
  const roomCarpets: BoxInstance[] = [];
  const emptyBays: BoxInstance[] = [];
  const bedFrames: BoxInstance[] = [];
  const mattresses: BoxInstance[] = [];
  const pillows: BoxInstance[] = [];
  const bedRunners: BoxInstance[] = [];
  const sideTables: BoxInstance[] = [];
  const wardrobes: BoxInstance[] = [];
  const lampStems: BoxInstance[] = [];
  const windowFrames: BoxInstance[] = [];
  const windowPanes: BoxInstance[] = [];
  const handrails: BoxInstance[] = [];
  const railBrackets: BoxInstance[] = [];
  const sconceBases: BoxInstance[] = [];
  const stairTreads: BoxInstance[] = [];
  const contactShadows: { x: number; z: number; sx: number; sz: number }[] = [];
  const moonSpills: { x: number; z: number; sx: number; sz: number }[] = [];

  const roomMeta: { room: string; idx: number; shadeX: number; shadeZ: number; glowX: number; glowZ: number; phoneX: number; phoneZ: number }[] = [];
  const sconceMeta: { zone: Zone; idx: number; bx: number; bz: number; gx: number; gz: number }[] = [];
  const doorPlates: LabelPlacement[] = [];
  const floorBadges: LabelPlacement[] = [];

  const pushWall = (w: number, d: number, x: number, z: number, order: number, h = WALL_H) => {
    walls.push({ x, y: h / 2, z, sx: w, sy: h, sz: d, order });
    wallCaps.push({ x, y: h + 0.02, z, sx: w + 0.015, sy: 0.04, sz: d + 0.015, order });
    trims.push({ x, y: 0.065, z, sx: w + 0.024, sy: 0.11, sz: d + 0.024, order });
  };

  const doorLeafGeo = trackGeo(new THREE.BoxGeometry(DOOR_W - 0.04, DOOR_H, 0.052));

  const buildRoom = (room: string, colIdx: number, isTop: boolean) => {
    const cx = columnToX(colIdx, cols);
    const sign: -1 | 1 = isTop ? -1 : 1;
    const toZ = (lz: number) => sign * (HALF_CORR + lz);
    const roomCenterZ = toZ(ROOM_D / 2);

    const FRONT_CUT_H = 0.28;

    if (!room) {
      emptyBays.push({ x: cx, y: 0.012, z: roomCenterZ, sx: CELL_W - 0.04, sy: 0.024, sz: ROOM_D - 0.04 });
      pushWall(CELL_W, WALL_T, cx, sign * HALF_CORR, colIdx);
      pushWall(CELL_W, WALL_T, cx, isTop ? outerZTop : outerZBot, colIdx, isTop ? WALL_H : FRONT_CUT_H);
      return;
    }

    const anc = roomAnchors(room, layout);
    const runnerColor = RUNNER_COLORS[(colIdx + (isTop ? 0 : 3)) % RUNNER_COLORS.length];

    roomCarpets.push({ x: cx, y: 0.018, z: roomCenterZ, sx: CELL_W - 0.08, sy: 0.024, sz: ROOM_D - 0.08 });

    // Outer wall: full height with moonlight window on north (top) row; low cutaway plinth on south (bottom) row so rooms 207-212 and guests are never hidden
    const outerZ = isTop ? outerZTop : outerZBot;
    if (isTop) {
      pushWall(1.26, WALL_T, cx - 0.57, outerZ, colIdx);
      pushWall(0.14, WALL_T, cx + 1.13, outerZ, colIdx);
      pushWall(1.04, WALL_T, cx + 0.58, outerZ, colIdx, 0.56);
      windowFrames.push(
        { x: cx + 0.58, y: 0.58, z: outerZ, sx: 1.06, sy: 0.045, sz: WALL_T + 0.03 },
        { x: cx + 0.58, y: 1.44, z: outerZ, sx: 1.06, sy: 0.055, sz: WALL_T + 0.03 },
        { x: cx + 0.07, y: 1.01, z: outerZ, sx: 0.045, sy: 0.86, sz: WALL_T + 0.02 },
        { x: cx + 1.09, y: 1.01, z: outerZ, sx: 0.045, sy: 0.86, sz: WALL_T + 0.02 },
        { x: cx + 0.58, y: 1.01, z: outerZ, sx: 0.03, sy: 0.86, sz: WALL_T + 0.01 },
      );
      windowPanes.push({ x: cx + 0.58, y: 1.01, z: outerZ, sx: 1.0, sy: 0.82, sz: 0.025 });
    } else {
      pushWall(CELL_W, WALL_T, cx, outerZ, colIdx, FRONT_CUT_H);
      // Subtle low window sill glass strip marking the outer window without hiding the room
      windowFrames.push({ x: cx + 0.58, y: FRONT_CUT_H + 0.045, z: outerZ, sx: 1.06, sy: 0.04, sz: WALL_T + 0.03 });
      windowPanes.push({ x: cx + 0.58, y: FRONT_CUT_H + 0.095, z: outerZ, sx: 1.0, sy: 0.06, sz: 0.025 });
    }
    moonSpills.push({ x: cx + 0.58, z: toZ(2.26), sx: 1.18, sz: 1.26 });

    // Partition walls
    pushWall(WALL_T, ROOM_D, cx - CELL_W / 2, roomCenterZ, colIdx);
    if (colIdx === cols) pushWall(WALL_T, ROOM_D, cx + CELL_W / 2, roomCenterZ, colIdx);

    // Corridor wall with hinged door opening
    const corrWallZ = sign * HALF_CORR;
    pushWall(1.24, WALL_T, cx - 0.58, corrWallZ, colIdx);
    pushWall(0.32, WALL_T, cx + 1.04, corrWallZ, colIdx);

    // Handrail + brackets on corridor wall
    const railZ = sign * (HALF_CORR - 0.11);
    handrails.push({ x: cx - 0.58, y: RAIL_Y, z: railZ, sx: 1.16, sy: 0.045, sz: 0.045 });
    railBrackets.push(
      { x: cx - 0.98, y: RAIL_Y, z: sign * (HALF_CORR - 0.075), sx: 0.03, sy: 0.03, sz: 0.07 },
      { x: cx - 0.18, y: RAIL_Y, z: sign * (HALF_CORR - 0.075), sx: 0.03, sy: 0.03, sz: 0.07 },
    );

    // Hinged wooden door (1 mesh = 1 draw call!)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(anc.hingeX, 0, corrWallZ);
    const doorLeaf = new THREE.Mesh(doorLeafGeo, doorMat);
    doorLeaf.position.set(-DOOR_W / 2, DOOR_H / 2 + 0.02, 0);
    doorLeaf.castShadow = !isSoftwareGl;
    doorLeaf.receiveShadow = true;
    doorPivot.add(doorLeaf);
    group.add(doorPivot);
    doors.set(room, { room, pivot: doorPivot, sign, current: 0, target: 0 });

    // Door number plate + floor room number (packed into 2 merged atlases)
    doorPlates.push({
      text: room,
      x: cx - 0.16,
      y: 1.18,
      z: sign * (HALF_CORR - WALL_T / 2 - 0.008),
      w: 0.30,
      h: 0.15,
      rx: 0,
      ry: isTop ? 0 : Math.PI,
    });
    floorBadges.push({
      text: room,
      x: cx + 0.44,
      y: 0.036,
      z: toZ(0.46),
      w: 0.76,
      h: 0.38,
      rx: -Math.PI / 2,
      ry: 0,
    });

    // Room furniture: full-length bed with white sheets, pillow, and coloured runner
    bedFrames.push(
      { x: anc.bedX, y: 0.14, z: toZ(1.78), sx: 1.02, sy: 0.24, sz: 1.96 },
      { x: anc.bedX, y: isTop ? 0.56 : 0.36, z: toZ(2.74), sx: 1.04, sy: isTop ? 0.74 : 0.36, sz: 0.08 },
    );
    mattresses.push({ x: anc.bedX, y: 0.34, z: toZ(1.78), sx: 0.96, sy: 0.20, sz: 1.88 });
    pillows.push({ x: anc.bedX, y: 0.49, z: toZ(2.48), sx: 0.74, sy: 0.12, sz: 0.36 });
    bedRunners.push({ x: anc.bedX, y: 0.452, z: toZ(1.16), sx: 0.98, sy: 0.026, sz: 0.50, color: runnerColor });
    contactShadows.push({ x: anc.bedX, z: toZ(1.78), sx: 1.22, sz: 2.16 });

    sideTables.push({ x: anc.tableX, y: 0.24, z: anc.tableZ, sx: 0.40, sy: 0.46, sz: 0.40 });
    lampStems.push({ x: anc.tableX - 0.06, y: 0.56, z: anc.tableZ + sign * 0.06, sx: 0.04, sy: 0.18, sz: 0.04 });
    contactShadows.push({ x: anc.tableX, z: anc.tableZ, sx: 0.54, sz: 0.54 });

    roomMeta.push({
      room,
      idx: roomMeta.length,
      shadeX: anc.tableX - 0.06,
      shadeZ: anc.tableZ + sign * 0.06,
      glowX: cx - 0.12,
      glowZ: toZ(1.92),
      phoneX: anc.tableX + 0.08,
      phoneZ: anc.tableZ - sign * 0.06,
    });

    wardrobes.push({ x: cx - 0.82, y: 0.69, z: toZ(0.35), sx: 0.56, sy: 1.36, sz: 0.44 });
    contactShadows.push({ x: cx - 0.82, z: toZ(0.35), sx: 0.70, sz: 0.58 });
  };

  for (let c = 1; c <= cols; c++) {
    buildRoom(layout.top[c - 1] ?? '', c, true);
    buildRoom(layout.bottom[c - 1] ?? '', c, false);

    const cx = columnToX(c, cols);
    const sideSign: -1 | 1 = c % 2 === 1 ? -1 : 1;
    const sz = sideSign * (HALF_CORR - WALL_T / 2 - 0.04);
    sconceBases.push({ x: cx - 0.58, y: 1.24, z: sz, sx: 0.08, sy: 0.14, sz: 0.06 });
    sconceMeta.push({
      zone: `C${c}` as Zone,
      idx: sconceMeta.length,
      bx: cx - 0.58,
      bz: sz - sideSign * 0.05,
      gx: cx - 0.58,
      gz: sideSign * 0.32,
    });
  }

  // Instanced room lamp shades, lamp floor glows, and bedside phones (3 draw calls total!)
  const shadeGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.105, 0.14, 12));
  const shadeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const shadeMesh = roomMeta.length > 0 ? new THREE.InstancedMesh(shadeGeo, shadeMat, roomMeta.length) : null;

  const roomGlowGeo = trackGeo(new THREE.PlaneGeometry(2.1, 2.5));
  roomGlowGeo.rotateX(-Math.PI / 2);
  const roomGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.warmGlow,
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const roomGlowMesh = roomMeta.length > 0 ? new THREE.InstancedMesh(roomGlowGeo, roomGlowMat, roomMeta.length) : null;

  const phoneGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.012, 0.13));
  const phoneMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const phoneMesh = roomMeta.length > 0 ? new THREE.InstancedMesh(phoneGeo, phoneMat, roomMeta.length) : null;

  if (shadeMesh && roomGlowMesh && phoneMesh) {
    roomMeta.forEach((rm, i) => {
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);

      _dummy.position.set(rm.shadeX, 0.70, rm.shadeZ);
      _dummy.updateMatrix();
      shadeMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0xffd28c);
      shadeMesh.setColorAt(i, _color);

      _dummy.position.set(rm.glowX, 0.033, rm.glowZ);
      _dummy.updateMatrix();
      roomGlowMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0x88683a);
      roomGlowMesh.setColorAt(i, _color);

      _dummy.position.set(rm.phoneX, 0.48, rm.phoneZ);
      _dummy.updateMatrix();
      phoneMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0x1c2228);
      phoneMesh.setColorAt(i, _color);
    });
    for (const m of [shadeMesh, roomGlowMesh, phoneMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    }
  }

  // Single animated phone sound-wave ring positioned over the first lit bedside phone (1 draw call)
  const phoneWaveMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x7ef26b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const phoneWave = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.09, 0.13, 24)), phoneWaveMat);
  phoneWave.rotation.x = -Math.PI / 2;
  phoneWave.visible = false;
  group.add(phoneWave);

  // Instanced corridor sconce bulbs + floor glows (2 draw calls total!)
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.052, 10, 8));
  const bulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const bulbMesh = sconceMeta.length > 0 ? new THREE.InstancedMesh(bulbGeo, bulbMat, sconceMeta.length) : null;

  const sconceGlowGeo = trackGeo(new THREE.PlaneGeometry(1.6, 1.35));
  sconceGlowGeo.rotateX(-Math.PI / 2);
  const sconceGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.warmGlow,
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const sconceGlowMesh = sconceMeta.length > 0 ? new THREE.InstancedMesh(sconceGlowGeo, sconceGlowMat, sconceMeta.length) : null;

  if (bulbMesh && sconceGlowMesh) {
    sconceMeta.forEach((sc, i) => {
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);

      _dummy.position.set(sc.bx, 1.24, sc.bz);
      _dummy.updateMatrix();
      bulbMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0xffdfa8);
      bulbMesh.setColorAt(i, _color);

      _dummy.position.set(sc.gx, 0.036, sc.gz);
      _dummy.updateMatrix();
      sconceGlowMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0xc49c62);
      sconceGlowMesh.setColorAt(i, _color);
    });
    for (const m of [bulbMesh, sconceGlowMesh]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    }
  }

  // Merged door number plates & room floor badges (2 draw calls total!)
  const plateAtlas = buildMergedLabelAtlas(doorPlates, 'plate', maxAniso);
  if (plateAtlas) {
    ownedGeos.push(plateAtlas.geo);
    ownedMats.push(plateAtlas.mat);
    ownedTexs.push(plateAtlas.tex);
    group.add(plateAtlas.mesh);
  }
  const badgeAtlas = buildMergedLabelAtlas(floorBadges, 'floor', maxAniso);
  if (badgeAtlas) {
    ownedGeos.push(badgeAtlas.geo);
    ownedMats.push(badgeAtlas.mat);
    ownedTexs.push(badgeAtlas.tex);
    group.add(badgeAtlas.mesh);
  }

  // Round red fire alarm boxes & rotating corridor red alarm beacons
  const bellGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 16));
  const beaconDomeGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 0.09, 12));
  const beaconBeamGeo = trackGeo(new THREE.ConeGeometry(0.45, 2.2, 12, 1, true));

  const beaconCols = cols <= 3 ? [1, cols] : [1, Math.ceil(cols / 2), cols];
  for (const bc of beaconCols) {
    const bx = columnToX(bc, cols) - 0.55;
    const bz = -(HALF_CORR - WALL_T / 2 - 0.03);
    const lensMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x4a1210 }));
    const dome = new THREE.Mesh(beaconDomeGeo, lensMat);
    dome.position.set(bx, 1.44, bz);
    group.add(dome);

    const rotor = new THREE.Group();
    rotor.position.set(bx, 1.42, bz);
    const beamMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff2b20,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const b1 = new THREE.Mesh(beaconBeamGeo, beamMat);
    b1.rotation.z = Math.PI / 2;
    b1.position.x = 1.1;
    const b2 = new THREE.Mesh(beaconBeamGeo, beamMat);
    b2.rotation.z = -Math.PI / 2;
    b2.position.x = -1.1;
    rotor.add(b1, b2);
    group.add(rotor);
    beacons.push({ rotor, lensMat, beamMat });
  }

  for (const bx of [-(corrTotalW / 2) + 0.35, corrTotalW / 2 - 0.35]) {
    const bell = new THREE.Mesh(bellGeo, alarmBoxMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(bx, 1.06, -(HALF_CORR - WALL_T / 2 - 0.025));
    group.add(bell);
  }

  // Stairs A & Stairs B (stepped flights, green running-man EXIT signs, A/B floor plaques, safe checkmarks)
  const buildStairs = (exit: 'A' | 'B'): THREE.Mesh => {
    const isA = exit === 'A';
    const sx = columnToX(isA ? 0 : cols + 1, cols);
    const ord = isA ? 0 : cols + 1;

    const outerX = sx + (isA ? -STAIR_W / 2 : STAIR_W / 2);
    pushWall(WALL_T, totalD, outerX, 0, ord);
    pushWall(STAIR_W, WALL_T, sx, outerZTop, ord);
    pushWall(STAIR_W, WALL_T, sx, outerZBot, ord, 0.28);
    const portalX = sx + (isA ? STAIR_W / 2 : -STAIR_W / 2);
    pushWall(WALL_T, ROOM_D, portalX, -(HALF_CORR + ROOM_D / 2), ord);
    pushWall(WALL_T, ROOM_D, portalX, HALF_CORR + ROOM_D / 2, ord);

    const landing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(STAIR_W - 0.1, 0.03, totalD - 0.2)), plinthMat);
    landing.position.set(sx, 0.015, 0);
    landing.receiveShadow = true;
    group.add(landing);

    for (let s = 0; s < 7; s++) {
      const h = (s + 1) * 0.16;
      stairTreads.push({
        x: sx + (isA ? -0.15 : 0.15),
        y: h / 2 + 0.02,
        z: -1.15 - s * 0.34,
        sx: STAIR_W - 0.62,
        sy: h,
        sz: 0.32,
      });
    }

    // Green running-man EXIT sign over stairwell doorway
    const exitTex = isA ? textures.exitA : textures.exitB;
    const signBoxMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x102817, roughness: 0.4 }));
    const signFaceMat = trackMat(new THREE.MeshBasicMaterial({ map: exitTex }));
    const signGroup = new THREE.Group();
    signGroup.position.set(portalX + (isA ? 0.12 : -0.12), 1.48, 0);
    const housing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.10, 0.34, 0.88)), signBoxMat);
    const faceIn = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.84, 0.30)), signFaceMat);
    faceIn.rotation.y = isA ? Math.PI / 2 : -Math.PI / 2;
    faceIn.position.x = isA ? 0.055 : -0.055;
    const faceTop = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.84, 0.30)), signFaceMat);
    faceTop.rotation.x = -Math.PI / 2;
    faceTop.position.set(0, 0.175, 0);
    signGroup.add(housing, faceIn, faceTop);
    group.add(signGroup);

    const threshMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x3dc446 }));
    const thresh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.032, CORR_D - 0.32)), threshMat);
    thresh.position.set(portalX + (isA ? -0.14 : 0.14), 0.026, 0);
    group.add(thresh);

    const plaqueTex = trackTex(createFloorBadgeTexture(exit, maxAniso, '#8ce678'));
    const plaqueMat = trackMat(new THREE.MeshBasicMaterial({ map: plaqueTex, transparent: true, depthWrite: false }));
    const plaque = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.3, 0.82)), plaqueMat);
    plaque.rotation.x = -Math.PI / 2;
    plaque.position.set(sx, 0.04, 1.95);
    group.add(plaque);

    const tickMat = trackMat(new THREE.MeshBasicMaterial({ map: textures.safeTick, transparent: true, depthWrite: false }));
    const tick = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.15, 1.15)), tickMat);
    tick.rotation.x = -Math.PI / 2;
    tick.position.set(sx, 0.12, 0);
    tick.visible = false;
    group.add(tick);
    return tick;
  };

  const safeTickA = buildStairs('A');
  const safeTickB = buildStairs('B');

  // Instanced architectural batches
  const addInst = (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return;
    ownedGeos.push(mesh.geometry);
    group.add(mesh);
  };

  const wallMesh = buildInstancedBoxes(walls, plasterMat, !isSoftwareGl, true);
  const capMesh = buildInstancedBoxes(wallCaps, cutCapMat, false, true);
  const trimMesh = buildInstancedBoxes(trims, darkWoodMat, false, true);
  addInst(wallMesh);
  addInst(capMesh);
  addInst(trimMesh);

  addInst(buildInstancedBoxes(roomCarpets, roomCarpetMat, false, true));
  addInst(buildInstancedBoxes(emptyBays, emptyFloorMat, false, true));
  addInst(buildInstancedBoxes(bedFrames, darkWoodMat, !isSoftwareGl, true));
  addInst(buildInstancedBoxes(mattresses, sheetMat, !isSoftwareGl, true));
  addInst(buildInstancedBoxes(pillows, pillowMat, false, true));
  addInst(buildInstancedBoxes(bedRunners, runnerMat, false, true));
  addInst(buildInstancedBoxes(sideTables, woodMat, !isSoftwareGl, true));
  addInst(buildInstancedBoxes(wardrobes, darkWoodMat, !isSoftwareGl, true));
  addInst(buildInstancedBoxes(lampStems, brassMat, false, false));
  addInst(buildInstancedBoxes(windowFrames, darkWoodMat, false, true));
  addInst(buildInstancedBoxes(windowPanes, windowGlassMat, false, false));
  addInst(buildInstancedBoxes(handrails, woodMat, false, true));
  addInst(buildInstancedBoxes(railBrackets, brassMat, false, false));
  addInst(buildInstancedBoxes(sconceBases, brassMat, false, false));
  addInst(buildInstancedBoxes(stairTreads, stairStepMat, !isSoftwareGl, true));

  if (contactShadows.length > 0) {
    const csGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    csGeo.rotateX(-Math.PI / 2);
    const csMat = trackMat(new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, opacity: 0.52, depthWrite: false }));
    const csMesh = new THREE.InstancedMesh(csGeo, csMat, contactShadows.length);
    contactShadows.forEach((s, i) => {
      _dummy.position.set(s.x, 0.032, s.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(s.sx, 1, s.sz);
      _dummy.updateMatrix();
      csMesh.setMatrixAt(i, _dummy.matrix);
    });
    csMesh.instanceMatrix.needsUpdate = true;
    csMesh.computeBoundingSphere();
    group.add(csMesh);
  }

  if (moonSpills.length > 0) {
    const msGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    msGeo.rotateX(-Math.PI / 2);
    const msMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.moonGlow,
        color: 0xa4c8f0,
        transparent: true,
        opacity: 0.68,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const msMesh = new THREE.InstancedMesh(msGeo, msMat, moonSpills.length);
    moonSpills.forEach((s, i) => {
      _dummy.position.set(s.x, 0.035, s.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(s.sx, 1, s.sz);
      _dummy.updateMatrix();
      msMesh.setMatrixAt(i, _dummy.matrix);
    });
    msMesh.instanceMatrix.needsUpdate = true;
    msMesh.computeBoundingSphere();
    group.add(msMesh);
  }

  // Clickable zone proxies on raycast layer 1
  const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  zones(layout).forEach((z, idx) => {
    const zx = columnToX(idx, cols);
    const zw = z === 'A' || z === 'B' ? STAIR_W : CELL_W;
    const zd = z === 'A' || z === 'B' ? totalD : CORR_D + 0.45;
    const hit = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(zw, 1.6, zd)), hitMat);
    hit.position.set(zx, 0.8, 0);
    hit.layers.set(1);
    hit.userData.zone = z;
    group.add(hit);
    hitMeshes.push(hit);
  });

  // Wall-by-wall build reveal helper
  const wallAnims: WallAnimEntry[] = [];
  const captureWallAnims = (mesh: THREE.InstancedMesh | null, list: BoxInstance[]) => {
    if (!mesh) return;
    list.forEach((it, idx) => {
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(idx, m);
      wallAnims.push({ mesh, index: idx, baseMatrix: m, order: it.order ?? 0 });
    });
  };
  captureWallAnims(wallMesh, walls);
  captureWallAnims(capMesh, wallCaps);
  captureWallAnims(trimMesh, trims);

  const setWallBuildProgress = (elapsed: number) => {
    if (wallAnims.length === 0) return;
    const dirty = new Set<THREE.InstancedMesh>();
    for (const a of wallAnims) {
      const delay = a.order * 0.08;
      const t = THREE.MathUtils.clamp((elapsed - delay) / 0.36, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      a.baseMatrix.decompose(_pos, _quat, _scale);
      const sy = Math.max(0.001, eased);
      _pos.y *= sy;
      _scale.y *= sy;
      _mat4.compose(_pos, _quat, _scale);
      a.mesh.setMatrixAt(a.index, _mat4);
      dirty.add(a.mesh);
    }
    for (const m of dirty) m.instanceMatrix.needsUpdate = true;
  };
  if (animateWalls) setWallBuildProgress(0);

  const updateVisuals: BuiltHotel['updateVisuals'] = ({
    dt,
    time,
    alarm,
    smokeIntensity,
    occupiedRooms,
    litPhoneRooms,
    doorTargets,
    safeTickA: showTickA,
    safeTickB: showTickB,
    reducedMotion,
  }) => {
    for (const d of doors.values()) {
      d.target = doorTargets.get(d.room) ?? 0;
      d.current = reducedMotion ? d.target : THREE.MathUtils.damp(d.current, d.target, 7.5, dt);
      d.pivot.rotation.y = -d.sign * d.current * 1.48;
    }

    // Update instanced room lamps & emergency lighting + lit bedside phone
    let waveHost: { x: number; z: number } | null = null;
    if (shadeMesh && roomGlowMesh && phoneMesh) {
      for (const rm of roomMeta) {
        const occ = occupiedRooms.has(rm.room);
        if (alarm) {
          _color.setHex(occ ? 0xff7b42 : 0x7c311b);
          shadeMesh.setColorAt(rm.idx, _color);
          _color.setHex(occ ? 0xc44824 : 0x451a0c);
          roomGlowMesh.setColorAt(rm.idx, _color);
        } else {
          _color.setHex(occ ? 0xffe4ad : 0x8b7552);
          shadeMesh.setColorAt(rm.idx, _color);
          _color.setHex(occ ? 0xd9a85f : 0x4a3a24);
          roomGlowMesh.setColorAt(rm.idx, _color);
        }

        const lit = litPhoneRooms.has(rm.room);
        _color.setHex(lit ? 0x7ef26b : 0x1c2228);
        phoneMesh.setColorAt(rm.idx, _color);
        if (lit && !waveHost) waveHost = { x: rm.phoneX, z: rm.phoneZ };
      }
      if (shadeMesh.instanceColor) shadeMesh.instanceColor.needsUpdate = true;
      if (roomGlowMesh.instanceColor) roomGlowMesh.instanceColor.needsUpdate = true;
      if (phoneMesh.instanceColor) phoneMesh.instanceColor.needsUpdate = true;
    }

    if (waveHost) {
      phoneWave.visible = true;
      phoneWave.position.set(waveHost.x, 0.52, waveHost.z);
      const w = reducedMotion ? 0.45 : (time * 1.4) % 1;
      const sc = 0.7 + w * 2.8;
      phoneWave.scale.set(sc, sc, 1);
      phoneWaveMat.opacity = (1 - w) * 0.85;
    } else {
      phoneWave.visible = false;
    }

    // Update instanced corridor sconces (dim sharply in smoky zones!)
    if (bulbMesh && sconceGlowMesh) {
      for (const sc of sconceMeta) {
        const smoke = smokeIntensity.get(sc.zone) ?? 0;
        const dim = Math.max(0.12, 1 - smoke * 0.86);
        if (alarm) {
          _color.setRGB(1.0 * dim, 0.52 * dim, 0.28 * dim);
          bulbMesh.setColorAt(sc.idx, _color);
          _color.setRGB(0.8 * dim, 0.30 * dim, 0.14 * dim);
          sconceGlowMesh.setColorAt(sc.idx, _color);
        } else {
          _color.setRGB(1.0 * dim, 0.87 * dim, 0.66 * dim);
          bulbMesh.setColorAt(sc.idx, _color);
          _color.setRGB(0.85 * dim, 0.66 * dim, 0.42 * dim);
          sconceGlowMesh.setColorAt(sc.idx, _color);
        }
      }
      if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
      if (sconceGlowMesh.instanceColor) sconceGlowMesh.instanceColor.needsUpdate = true;
    }

    // Rotating red alarm beacons
    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      if (alarm) {
        const pulse = reducedMotion ? 0.8 : 0.55 + 0.45 * Math.sin(time * 4.5 + i * 1.7);
        b.lensMat.color.setRGB(1.0, 0.16 * pulse, 0.12 * pulse);
        b.beamMat.opacity = 0.24 * pulse;
        if (!reducedMotion) b.rotor.rotation.y = time * 2.2 + i * 2.1;
      } else {
        b.lensMat.color.setHex(0x4a1210);
        b.beamMat.opacity = 0;
      }
    }

    safeTickA.visible = showTickA;
    safeTickB.visible = showTickB;
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const t of ownedTexs) t.dispose();
  };

  return {
    group,
    hitMeshes,
    doors,
    beacons,
    safeTicks: { A: safeTickA, B: safeTickB },
    setWallBuildProgress,
    updateVisuals,
    dispose,
  };
}
