import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  DEFAULT_LAYOUT,
  isRoom,
  layoutColumns,
  type GuestStatus,
  type Layout,
  type Route,
  type Zone,
} from '../shared/building';
import { FloorMap2D, type TwinGuest, type TwinProps, type TwinWalker } from './FloorMap2D';
import { buildFireSystem, type FireSystem } from './fireFx';
import {
  CELL_W,
  CORR_D,
  HALF_CORR,
  PLINTH_H,
  ROOM_D,
  STAIR_W,
  TABLE_COLOR,
  WALL_H,
  columnToX,
  roomAnchors,
  xToZone,
  zoneToX,
} from './geometry';
import { buildHotelModel, type BuiltHotel } from './hotelModel';
import { createPerson, type PersonPose, type PersonRig } from './person';
import { STORY_DURATION, storyStateAt } from './story';
import { createHotelTextures, createRouteFlowTexture } from './textures';

export type { TwinGuest, TwinProps, TwinWalker };

const _vec2 = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
_raycaster.layers.set(1);
const _camPos = new THREE.Vector3();
const _camTarget = new THREE.Vector3();

const STATUS_COLORS: Record<GuestStatus, number> = {
  ready: 0xeaf0e6,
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

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.max(0, Math.min(1, t));
}

interface RouteVisual {
  mesh: THREE.Mesh;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshBasicMaterial;
  indexCount: number;
  progress: number;
  fading: boolean;
  opacity: number;
}

function buildRouteRibbonGeometry(points: THREE.Vector3[], width = 0.28): { geo: THREE.BufferGeometry; totalLen: number; indexCount: number } {
  const sampled: THREE.Vector3[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = a.distanceTo(b);
    const subs = Math.max(2, Math.ceil(segLen / 0.25));
    for (let s = 0; s < subs; s++) {
      if (i > 0 && s === 0) continue;
      sampled.push(new THREE.Vector3().lerpVectors(a, b, s / subs));
    }
  }
  sampled.push(points[points.length - 1].clone());

  const n = sampled.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];
  let acc = 0;
  const hw = width / 2;
  const dir = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    if (i > 0) acc += sampled[i].distanceTo(sampled[i - 1]);
    if (i === 0) dir.subVectors(sampled[1], sampled[0]).normalize();
    else if (i === n - 1) dir.subVectors(sampled[n - 1], sampled[n - 2]).normalize();
    else dir.subVectors(sampled[i + 1], sampled[i - 1]).normalize();

    const hLen = Math.hypot(dir.x, dir.z);
    const perpX = hLen > 0.001 ? (-dir.z / hLen) * hw : 0;
    const perpZ = hLen > 0.001 ? (dir.x / hLen) * hw : hw;
    const p = sampled[i];
    const vIdx = i * 2;
    positions[vIdx * 3] = p.x + perpX;
    positions[vIdx * 3 + 1] = p.y;
    positions[vIdx * 3 + 2] = p.z + perpZ;
    positions[(vIdx + 1) * 3] = p.x - perpX;
    positions[(vIdx + 1) * 3 + 1] = p.y;
    positions[(vIdx + 1) * 3 + 2] = p.z - perpZ;

    uvs[vIdx * 2] = acc * 0.48;
    uvs[vIdx * 2 + 1] = 0;
    uvs[(vIdx + 1) * 2] = acc * 0.48;
    uvs[(vIdx + 1) * 2 + 1] = 1;

    if (i < n - 1) {
      indices.push(vIdx, vIdx + 1, vIdx + 2, vIdx + 1, vIdx + 3, vIdx + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return { geo, totalLen: acc, indexCount: indices.length };
}

interface LiveGuestSim {
  id: string;
  room: string;
  mode: 'see' | 'hear' | 'feel';
  rig: PersonRig;
  x: number;
  z: number;
  yaw: number;
  pose: PersonPose;
  railSide?: 'left' | 'right';
  walkDistance: number;
  lastRouteKey: string;
  listenTimer: number;
  safeExit: 'A' | 'B' | null;
  safeFade: number; // 1 visible -> 0 vanished down stairs
}

interface LiveStaffSim {
  guestId: string;
  rig: PersonRig;
  x: number;
  z: number;
  yaw: number;
  walkDistance: number;
}

export default function Twin(props: TwinProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const [webglOk, setWebglOk] = useState(() => (typeof document === 'undefined' ? false : detectWebGL().supported));
  const prevBuildSeedRef = useRef(props.buildSeed ?? 0);

  const sceneSyncRef = useRef<{
    rebuildLayout: (layout: Layout, animateWalls: boolean) => void;
    syncRouteAndStatic: () => void;
    fitCamera: () => void;
  } | null>(null);

  const layoutKey = `${props.layout.floor}|${props.layout.top.join(',')}|${props.layout.bottom.join(',')}`;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !webglOk) return;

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
    renderer.toneMappingExposure = 1.18;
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
    scene.fog = new THREE.FogExp2(TABLE_COLOR, 0.011);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.34;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, 1.6, 0.2, 120);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = 1.24;
    controls.minAzimuthAngle = -1.25;
    controls.maxAzimuthAngle = 1.25;

    let userInteracting = false;
    const onControlStart = () => { userInteracting = true; };
    const onControlEnd = () => { userInteracting = false; };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);

    // Lighting rig: strictly 2 shadow lights (<= 3!) pairing warm hotel light against cool moonlight
    const hemi = new THREE.HemisphereLight(0x88acd4, 0x242b26, 0.72);
    scene.add(hemi);

    // Shadow Light #1: Cool silver-blue moonlight streaming from outer window side
    const moonLight = new THREE.DirectionalLight(0x90bcf0, 0.95);
    moonLight.position.set(-7, 11, 12);
    moonLight.castShadow = !isSoftwareGl;
    moonLight.shadow.mapSize.set(1024, 1024);
    moonLight.shadow.camera.near = 2;
    moonLight.shadow.camera.far = 42;
    moonLight.shadow.bias = -0.0005;
    moonLight.shadow.normalBias = 0.025;
    scene.add(moonLight);

    // Shadow Light #2: Warm interior architectural fill light
    const warmKey = new THREE.DirectionalLight(0xffe1b0, 1.05);
    warmKey.position.set(8, 15, -7);
    warmKey.castShadow = !isSoftwareGl;
    warmKey.shadow.mapSize.set(1024, 1024);
    warmKey.shadow.camera.near = 2;
    warmKey.shadow.camera.far = 42;
    warmKey.shadow.bias = -0.0005;
    warmKey.shadow.normalBias = 0.025;
    scene.add(warmKey);

    // Non-shadow warm bedside focus PointLight (moves to active room so it glows warmly at night)
    const focusRoomLight = new THREE.PointLight(0xffc370, 0, 6.0, 1.8);
    focusRoomLight.position.set(0, 1.15, 0);
    scene.add(focusRoomLight);

    // Dark green-black night studio table
    const tableGeo = new THREE.PlaneGeometry(160, 160);
    const tableMat = new THREE.MeshStandardMaterial({ color: TABLE_COLOR, roughness: 0.94, metalness: 0.03 });
    const table = new THREE.Mesh(tableGeo, tableMat);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -PLINTH_H - 0.01;
    table.receiveShadow = true;
    scene.add(table);

    const textures = createHotelTextures(maxAniso);

    // Dynamic layer groups inside shakeGroup so earthquake shakes building, route, and people together
    const shakeGroup = new THREE.Group();
    const hotelRoot = new THREE.Group();
    const routeGroup = new THREE.Group();
    const actorsGroup = new THREE.Group();
    shakeGroup.add(hotelRoot, routeGroup, actorsGroup);
    scene.add(shakeGroup);

    // Tsunami water plane rising slowly below the floor edge (hidden unless tsunami is active)
    const waterGeo = new THREE.PlaneGeometry(76, 52, 24, 16);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0d77ad,
      emissive: 0x052c45,
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.22,
      transparent: true,
      opacity: 0.82,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = -1.6;
    waterMesh.visible = false;
    scene.add(waterMesh);
    let waterRise = 0;

    // Story & Sound-Walk articulated characters (created once and reused!)
    const storyGuest = createPerson({ role: 'blind', longHair: true, castShadow: !isSoftwareGl });
    const storyStaff = createPerson({ role: 'staff', castShadow: !isSoftwareGl });
    const walkerPerson = createPerson({ role: 'blind', longHair: true, castShadow: !isSoftwareGl });
    storyGuest.root.visible = false;
    storyStaff.root.visible = false;
    walkerPerson.root.visible = false;
    actorsGroup.add(storyGuest.root, storyStaff.root, walkerPerson.root);

    // Live drill articulated guests & assigned staff rescuers
    const liveGuests = new Map<string, LiveGuestSim>();
    const liveStaff = new Map<string, LiveStaffSim>();

    let builtHotel: BuiltHotel | null = null;
    let fireSystem: FireSystem | null = null;
    let currentCols = 6;
    let wallBuildElapsed = 99;
    let activeRoutes: RouteVisual[] = [];
    let lastRouteKey = '';

    // Smooth Sound-Walk interpolation
    let walkerCurX = 0;
    let walkerCurZ = 0;
    let walkerCurYaw = 0;
    let walkerDist = 0;
    let walkerInit = false;

    const overviewPos = new THREE.Vector3(0, 14, 12);
    const overviewTarget = new THREE.Vector3(0, 0, 0);

    const computeOverviewPose = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const aspect = w / h;
      const modelW = currentCols * CELL_W + 2 * STAIR_W + 1.4;
      const modelD = CORR_D + 2 * ROOM_D + 1.2;
      const vFov = THREE.MathUtils.degToRad(camera.fov);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
      const elev = w < 640 ? 0.98 : 0.80;
      const frontShift = (modelD / 2) * Math.cos(elev);
      const distW = (modelW / 2) / Math.tan(hFov / 2) + frontShift;
      const distH = ((modelD / 2) * Math.sin(elev) + WALL_H) / Math.tan(vFov / 2) + frontShift;
      const baseDist = Math.max(distW, distH) * 1.07;
      overviewPos.set(0, baseDist * Math.sin(elev), baseDist * Math.cos(elev));
      overviewTarget.set(0, 0, 0);
      controls.minDistance = Math.max(4.0, baseDist * 0.28);
      controls.maxDistance = baseDist * 1.9;
    };

    const fitCamera = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      computeOverviewPose();
      // Snap only when in overview mode (never fight cinema story or follow camera)
      const p = propsRef.current;
      const inCinema = p.storyTime != null && (p.storyCamera ?? 'cinema') === 'cinema';
      const inFollow = p.cameraMode === 'follow' && !p.autoplay && p.storyTime == null;
      if (!inCinema && !inFollow) {
        camera.position.copy(overviewPos);
        controls.target.copy(overviewTarget);
        controls.update();
      }
      renderer.render(scene, camera);
    };

    const clearRoutes = () => {
      for (const r of activeRoutes) {
        routeGroup.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.tex.dispose();
        r.mat.dispose();
      }
      activeRoutes = [];
      lastRouteKey = '';
    };

    const setRouteVisual = (
      route: Route | null,
      selectedRoom: string | null,
      layout: Layout,
      blueUpstairs = false,
    ) => {
      const key = route
        ? `${route.kind}:${selectedRoom ?? ''}:${route.kind === 'go' ? route.exit + ':' + route.path.join('-') : 'stay'}:${layout.top.length}:${blueUpstairs ? 'up' : 'flat'}`
        : 'none';
      if (key === lastRouteKey) return;
      lastRouteKey = key;

      for (const r of activeRoutes) r.fading = true;
      if (!route || route.kind !== 'go') return;

      const pts: THREE.Vector3[] = [];
      if (selectedRoom && isRoom(selectedRoom, layout)) {
        const anc = roomAnchors(selectedRoom, layout);
        pts.push(new THREE.Vector3(anc.doorX, 0.048, anc.sign * (HALF_CORR + 0.35)));
        pts.push(new THREE.Vector3(anc.doorX, 0.048, 0));
      }
      for (const z of route.path) {
        const zx = zoneToX(z, layout);
        const last = pts[pts.length - 1];
        if (!last || Math.abs(last.x - zx) > 0.08 || Math.abs(last.z) > 0.08) {
          pts.push(new THREE.Vector3(zx, 0.048, 0));
        }
      }
      // For tsunami: show the blue route climbing UP the stairs
      if (blueUpstairs) {
        const sx = zoneToX(route.exit, layout);
        const outDir = route.exit === 'A' ? -1 : 1;
        pts.push(new THREE.Vector3(sx + outDir * 0.45, 0.55, -0.35));
        pts.push(new THREE.Vector3(sx + outDir * 0.72, WALL_H * 0.78, -0.95));
        pts.push(new THREE.Vector3(sx + outDir * 0.35, WALL_H + 0.48, -1.25));
      }
      if (pts.length < 2) return;

      const { geo, indexCount } = buildRouteRibbonGeometry(pts, 0.28);
      const tex = createRouteFlowTexture(blueUpstairs ? 'blue' : 'green');
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      geo.setDrawRange(0, reducedMotion ? indexCount : 0);
      routeGroup.add(mesh);
      activeRoutes.push({
        mesh,
        tex,
        mat,
        indexCount,
        progress: reducedMotion ? 1 : 0,
        fading: false,
        opacity: 0.94,
      });
    };

    const disposeLiveActors = () => {
      for (const g of liveGuests.values()) {
        actorsGroup.remove(g.rig.root);
        g.rig.dispose();
      }
      liveGuests.clear();
      for (const s of liveStaff.values()) {
        actorsGroup.remove(s.rig.root);
        s.rig.dispose();
      }
      liveStaff.clear();
    };

    const rebuildLayout = (layout: Layout, animateWalls: boolean) => {
      if (builtHotel) {
        hotelRoot.remove(builtHotel.group);
        builtHotel.dispose();
        builtHotel = null;
      }
      if (fireSystem) {
        hotelRoot.remove(fireSystem.group);
        fireSystem.dispose();
        fireSystem = null;
      }
      clearRoutes();
      disposeLiveActors();

      const cols = layoutColumns(layout);
      currentCols = cols;
      const totalW = cols * CELL_W + 2 * STAIR_W;
      const totalD = CORR_D + 2 * ROOM_D;

      const hw = totalW / 2 + 3.5;
      const hd = totalD / 2 + 4.5;
      for (const dl of [moonLight, warmKey]) {
        dl.shadow.camera.left = -hw;
        dl.shadow.camera.right = hw;
        dl.shadow.camera.top = hd;
        dl.shadow.camera.bottom = -hd;
        dl.shadow.camera.updateProjectionMatrix();
      }

      builtHotel = buildHotelModel(layout, textures, maxAniso, isSoftwareGl, animateWalls && !reducedMotion);
      fireSystem = buildFireSystem(layout, textures);
      hotelRoot.add(builtHotel.group, fireSystem.group);
      wallBuildElapsed = animateWalls && !reducedMotion ? 0 : 99;
      fitCamera();
    };

    const syncRouteAndStatic = () => {
      const p = propsRef.current;
      if (p.autoplay || p.storyTime != null) return;
      const blueUp = p.hazard === 'tsunami' && Boolean(p.hazardActive);
      setRouteVisual(p.route, p.selectedRoom ?? null, p.layout, blueUp);
    };

    sceneSyncRef.current = { rebuildLayout, syncRouteAndStatic, fitCamera };
    rebuildLayout(propsRef.current.layout, (propsRef.current.buildSeed ?? 0) > 0);
    syncRouteAndStatic();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Click raycasting on layer 1 (distinguishes tap from orbit drag)
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => { downX = e.clientX; downY = e.clientY; };
    const onPointerUp = (e: PointerEvent) => {
      const cb = propsRef.current.onZone;
      if (!cb || !builtHotel) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 6) return;
      const rect = canvas.getBoundingClientRect();
      _vec2.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _vec2.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_vec2, camera);
      const hits = _raycaster.intersectObjects(builtHotel.hitMeshes, false);
      if (hits.length > 0) {
        const z = hits[0].object.userData.zone as Zone | undefined;
        if (z) cb(z);
      }
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    const ro = new ResizeObserver(() => fitCamera());
    ro.observe(container);

    let inViewport = true;
    let tabVisible = !document.hidden;
    let disposed = false;
    let frameId = 0;
    let lastTs = performance.now();
    let autoplayElapsed = 0;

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

    const occupiedSet = new Set<string>();
    const litPhoneSet = new Set<string>();
    const doorTargets = new Map<string, number>();

    const updateLiveGuests = (dt: number, tSec: number, layout: Layout, smoke: Zone[], guests: TwinGuest[]) => {
      const smokeSet = new Set(smoke);
      const activeIds = new Set(guests.map((g) => g.id));

      // Remove stale guests
      for (const [id, sim] of liveGuests.entries()) {
        if (!activeIds.has(id) || !isRoom(sim.room, layout)) {
          actorsGroup.remove(sim.rig.root);
          sim.rig.dispose();
          liveGuests.delete(id);
        }
      }

      let safeTickA = false;
      let safeTickB = false;
      let followActor: { x: number; z: number; yaw: number; pose: PersonPose } | null = null;
      const selectedRoom = propsRef.current.selectedRoom ?? null;
      const activeStaffGuestIds = new Set<string>();

      for (const g of guests) {
        if (!isRoom(g.room, layout)) continue;
        occupiedSet.add(g.room);
        const anc = roomAnchors(g.room, layout);

        let sim = liveGuests.get(g.id);
        if (!sim || sim.room !== g.room) {
          if (sim) {
            actorsGroup.remove(sim.rig.root);
            sim.rig.dispose();
          }
          const rig = createPerson({
            role: g.mode === 'hear' || g.mode === 'feel' ? 'blind' : 'deaf',
            longHair: g.mode === 'hear',
            castShadow: !isSoftwareGl,
          });
          actorsGroup.add(rig.root);
          sim = {
            id: g.id,
            room: g.room,
            mode: g.mode,
            rig,
            x: anc.bedX,
            z: anc.bedZ,
            yaw: anc.sign > 0 ? Math.PI : 0,
            pose: 'asleep',
            walkDistance: 0,
            lastRouteKey: '',
            listenTimer: 0,
            safeExit: null,
            safeFade: 1,
          };
          liveGuests.set(g.id, sim);
        }

        const rKey = g.route
          ? `${g.route.kind}:${g.route.kind === 'go' ? g.route.exit + ':' + g.route.path.join('-') : 'stay'}`
          : 'none';
        if (sim.lastRouteKey && sim.lastRouteKey !== rKey && g.status !== 'ready' && g.status !== 'safe') {
          // Route changed mid-evacuation: pause briefly in 'listening' pose with hand to ear!
          sim.listenTimer = 1.15;
        }
        sim.lastRouteKey = rKey;

        let soundOrigin: { x: number; z: number } | null = null;

        if (g.status === 'ready') {
          // Quiet night: guest asleep in bed
          sim.x = anc.bedX;
          sim.z = anc.bedZ;
          sim.yaw = anc.sign > 0 ? Math.PI : 0;
          sim.pose = 'asleep';
          sim.safeExit = null;
          sim.safeFade = 1;
          sim.rig.root.visible = true;
        } else if (g.status === 'safe') {
          // Walk cleanly into nearest clear stairs, then disappear down the stairs with a green tick!
          const exit: 'A' | 'B' = sim.safeExit ?? (g.route?.kind === 'go' ? g.route.exit : smokeSet.has('A') ? 'B' : 'A');
          sim.safeExit = exit;
          const exitX = zoneToX(exit, layout);
          const corrZ = anc.sign * 0.42;
          const distToExit = Math.hypot(exitX - sim.x, corrZ - sim.z);
          if (distToExit > 0.35 && sim.safeFade > 0.5) {
            const speed = 2.4;
            const step = Math.min(distToExit, speed * dt);
            const dx = (exitX - sim.x) / distToExit;
            const dz = (corrZ - sim.z) / distToExit;
            sim.x += dx * step;
            sim.z += dz * step;
            sim.yaw = lerpAngle(sim.yaw, Math.atan2(dx, dz), Math.min(1, dt * 10));
            sim.walkDistance += step;
            sim.pose = 'walking';
            sim.rig.root.visible = true;
          } else {
            sim.safeFade = Math.max(0, sim.safeFade - dt * 1.8);
            sim.rig.root.visible = sim.safeFade > 0.05;
            if (exit === 'A') safeTickA = true;
            else safeTickB = true;
          }
        } else {
          // Alerted or no_answer
          litPhoneSet.add(g.room);
          sim.rig.root.visible = true;
          sim.safeFade = 1;

          if (sim.listenTimer > 0 && !reducedMotion) {
            sim.listenTimer = Math.max(0, sim.listenTimer - dt);
            sim.pose = 'listening';
          } else if (g.route?.kind === 'go') {
            const exitX = zoneToX(g.route.exit, layout);
            soundOrigin = { x: exitX, z: 0 };
            const corrZ = anc.sign * 0.42;
            const inRoom = Math.abs(sim.z) > HALF_CORR + 0.05;
            const speed = 1.35;

            if (inRoom) {
              // Step from bed/window to doorway, swing door open, step out into corridor
              doorTargets.set(g.room, 1);
              const tx = anc.doorX;
              const tz = Math.abs(sim.x - anc.doorX) > 0.2 ? anc.standZ : corrZ;
              const dx = tx - sim.x;
              const dz = tz - sim.z;
              const d = Math.hypot(dx, dz);
              if (d > 0.08) {
                const step = Math.min(d, speed * dt);
                sim.x += (dx / d) * step;
                sim.z += (dz / d) * step;
                sim.yaw = lerpAngle(sim.yaw, Math.atan2(dx, dz), Math.min(1, dt * 8));
                sim.walkDistance += step;
                sim.pose = 'walking';
              } else {
                sim.z = corrZ;
                sim.pose = 'standing';
              }
            } else {
              // In corridor: walk toward clear exit, never entering a smoky zone
              const dir = exitX >= sim.x ? 1 : -1;
              const nextX = sim.x + dir * speed * dt;
              const nextZone = xToZone(nextX, layout);
              const stopX = exitX - dir * 0.35;
              if (Math.abs(sim.x - anc.doorX) < 1.1) doorTargets.set(g.room, 0.7);
              if (smokeSet.has(nextZone)) {
                sim.pose = 'listening';
              } else if (Math.abs(stopX - sim.x) > 0.14) {
                const step = Math.min(Math.abs(stopX - sim.x), speed * dt);
                sim.x += dir * step;
                sim.z = THREE.MathUtils.damp(sim.z, corrZ, 8, dt);
                sim.yaw = lerpAngle(sim.yaw, dir > 0 ? Math.PI / 2 : -Math.PI / 2, Math.min(1, dt * 8));
                sim.walkDistance += step;
                sim.pose = 'rail_walk';
                sim.railSide = (dir > 0) === (anc.sign > 0) ? 'right' : 'left';
              } else {
                sim.pose = 'standing';
              }
            }
          } else {
            // Stay inside: walk back into room (if in corridor), close door, wait by window!
            const inCorridor = Math.abs(sim.z) <= HALF_CORR + 0.05;
            const speed = 1.45;
            if (inCorridor) {
              doorTargets.set(g.room, 1);
              const dx = anc.doorX - sim.x;
              if (Math.abs(dx) > 0.14) {
                const dir = dx > 0 ? 1 : -1;
                const nextX = sim.x + dir * speed * dt;
                if (!smokeSet.has(xToZone(nextX, layout))) {
                  const step = Math.min(Math.abs(dx), speed * dt);
                  sim.x += dir * step;
                  sim.yaw = lerpAngle(sim.yaw, dir > 0 ? Math.PI / 2 : -Math.PI / 2, Math.min(1, dt * 8));
                  sim.walkDistance += step;
                  sim.pose = 'rail_walk';
                  sim.railSide = (dir > 0) === (anc.sign > 0) ? 'right' : 'left';
                } else {
                  sim.pose = 'listening';
                }
              } else {
                const dz = anc.standZ - sim.z;
                const step = Math.min(Math.abs(dz), speed * dt);
                sim.z += Math.sign(dz) * step;
                sim.yaw = lerpAngle(sim.yaw, anc.sign > 0 ? 0 : Math.PI, Math.min(1, dt * 8));
                sim.walkDistance += step;
                sim.pose = 'walking';
              }
            } else {
              const dx = anc.windowX - sim.x;
              const dz = anc.windowZ - sim.z;
              const d = Math.hypot(dx, dz);
              if (d > 0.14) {
                const step = Math.min(d, speed * dt);
                sim.x += (dx / d) * step;
                sim.z += (dz / d) * step;
                sim.yaw = lerpAngle(sim.yaw, Math.atan2(dx, dz), Math.min(1, dt * 8));
                sim.walkDistance += step;
                sim.pose = 'walking';
              } else {
                sim.x = anc.windowX;
                sim.z = anc.windowZ;
                sim.yaw = lerpAngle(sim.yaw, (anc.sign > 0 ? Math.PI : 0) + 0.35, Math.min(1, dt * 6));
                sim.pose = 'window_wait';
              }
            }
          }
        }

        sim.rig.applyPose({
          pose: sim.pose,
          x: sim.x,
          z: sim.z,
          yaw: sim.yaw,
          railSide: sim.railSide,
          walkDistance: sim.walkDistance,
          time: tSec,
          soundOrigin,
          haloColor: STATUS_COLORS[g.status],
          showHalo: sim.rig.root.visible,
          reducedMotion,
        });

        if (sim.rig.root.visible && (!followActor || g.room === selectedRoom || g.mode === 'hear')) {
          followActor = { x: sim.x, z: sim.z, yaw: sim.yaw, pose: sim.pose };
        }

        // If a staff member (g.helper) is assigned to this guest, walk a uniform-vest rescuer along clear corridor!
        if (g.helper && g.status !== 'safe') {
          activeStaffGuestIds.add(g.id);
          let st = liveStaff.get(g.id);
          const startExit: 'A' | 'B' = smokeSet.has('A') ? 'B' : 'A';
          const startX = zoneToX(startExit, layout);
          const staffZ = -anc.sign * 0.28;
          if (!st) {
            const rig = createPerson({ role: 'staff', castShadow: !isSoftwareGl });
            actorsGroup.add(rig.root);
            st = {
              guestId: g.id,
              rig,
              x: startX,
              z: staffZ,
              yaw: startExit === 'B' ? -Math.PI / 2 : Math.PI / 2,
              walkDistance: 0,
            };
            liveStaff.set(g.id, st);
          }
          const targetX = anc.doorX + (startExit === 'B' ? 0.55 : -0.55);
          const dx = targetX - st.x;
          const speed = 1.65;
          let pose: PersonPose = 'standing';
          if (Math.abs(dx) > 0.18) {
            const dir = dx > 0 ? 1 : -1;
            const nextX = st.x + dir * speed * dt;
            if (!smokeSet.has(xToZone(nextX, layout))) {
              const step = Math.min(Math.abs(dx), speed * dt);
              st.x += dir * step;
              st.yaw = lerpAngle(st.yaw, dir > 0 ? Math.PI / 2 : -Math.PI / 2, Math.min(1, dt * 8));
              st.walkDistance += step;
              pose = 'walking';
            }
          } else {
            st.yaw = lerpAngle(st.yaw, anc.sign > 0 ? 0 : Math.PI, Math.min(1, dt * 8));
          }
          st.rig.root.visible = true;
          st.rig.applyPose({
            pose,
            x: st.x,
            z: st.z,
            yaw: st.yaw,
            walkDistance: st.walkDistance,
            time: tSec,
            haloColor: 0xffa63a,
            showHalo: true,
            reducedMotion,
          });
        }
      }

      // Clean up staff rescuers no longer assigned
      for (const [gid, st] of liveStaff.entries()) {
        if (!activeStaffGuestIds.has(gid)) {
          actorsGroup.remove(st.rig.root);
          st.rig.dispose();
          liveStaff.delete(gid);
        }
      }

      return { safeTickA, safeTickB, followActor };
    };

    const tick = () => {
      if (!isRunning()) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const tSec = now * 0.001;
      const p = propsRef.current;

      occupiedSet.clear();
      litPhoneSet.clear();
      doorTargets.clear();

      // Wall-by-wall build reveal animation (floor plan import)
      if (wallBuildElapsed < 2.2 && builtHotel) {
        wallBuildElapsed += dt;
        builtHotel.setWallBuildProgress(wallBuildElapsed);
      }

      const inStoryMode = p.autoplay || p.storyTime != null;
      let activeSmoke: Zone[] = p.smoke;
      let safeTickA = false;
      let safeTickB = false;
      let focusRoom: string | null = p.selectedRoom ?? null;
      let wantCamLerp = false;

      if (inStoryMode) {
        // Hide live-drill guests & sound-walker during story playback
        walkerPerson.root.visible = false;
        for (const sim of liveGuests.values()) sim.rig.root.visible = false;
        for (const st of liveStaff.values()) st.rig.root.visible = false;

        if (p.autoplay && p.storyTime == null && !reducedMotion) {
          autoplayElapsed = (autoplayElapsed + dt) % STORY_DURATION;
        }
        const stTime = p.storyTime != null ? p.storyTime : reducedMotion ? 14 : autoplayElapsed;
        const sf = storyStateAt(stTime, p.layout);

        activeSmoke = sf.smoke;
        focusRoom = sf.room;
        occupiedSet.add(sf.room);
        if (sf.phoneLit) litPhoneSet.add(sf.room);
        doorTargets.set(sf.room, sf.doorOpen);
        safeTickB = sf.safeTick;
        setRouteVisual(sf.route, sf.room, p.layout);

        storyGuest.root.visible = sf.guest.visible;
        storyGuest.applyPose({
          pose: sf.guest.pose,
          x: sf.guest.x,
          z: sf.guest.z,
          yaw: sf.guest.yaw,
          railSide: sf.guest.railSide,
          walkDistance: sf.guest.walkDistance,
          time: stTime,
          soundOrigin: sf.soundOrigin,
          haloColor: sf.safeTick ? 0x52c443 : 0x5ed64f,
          showHalo: true,
          reducedMotion,
        });

        storyStaff.root.visible = sf.staff.visible;
        if (sf.staff.visible) {
          storyStaff.applyPose({
            pose: sf.staff.pose,
            x: sf.staff.x,
            z: sf.staff.z,
            yaw: sf.staff.yaw,
            walkDistance: sf.staff.walkDistance,
            time: stTime,
            haloColor: 0xffa63a,
            showHalo: true,
            reducedMotion,
          });
        }

        // Story camera choreography ('cinema' on /?story vs 'high' overview on Home hero)
        const camMode = p.storyCamera ?? (p.storyTime != null ? 'cinema' : 'high');
        if (camMode === 'cinema' && !userInteracting) {
          wantCamLerp = true;
          const anc = roomAnchors(sf.room, p.layout);
          if (sf.cameraBeat === 'high') {
            _camPos.copy(overviewPos);
            _camTarget.copy(overviewTarget);
          } else if (sf.cameraBeat === 'bed') {
            _camPos.set(anc.cx + 1.4, 3.8, anc.bedZ + anc.sign * 2.8);
            _camTarget.set(anc.bedX + 0.35, 0.72, anc.bedZ);
          } else if (sf.cameraBeat === 'shoulder') {
            const backX = -Math.sin(sf.guest.yaw);
            const backZ = -Math.cos(sf.guest.yaw);
            _camPos.set(sf.guest.x + backX * 2.7, 2.95, sf.guest.z + backZ * 2.2 + anc.sign * 1.4);
            _camTarget.set(sf.guest.x + Math.sin(sf.guest.yaw) * 1.4, 1.05, sf.guest.z + Math.cos(sf.guest.yaw) * 0.6);
          } else if (sf.cameraBeat === 'window') {
            _camPos.set(anc.windowX + 1.5, 3.2, anc.windowZ + anc.sign * 2.5);
            _camTarget.set(anc.windowX - 0.15, 0.65, anc.windowZ - anc.sign * 0.2);
          } else {
            // 'stairs' beat
            const bx = zoneToX('B', p.layout);
            _camPos.set(sf.guest.x - 2.4, 4.4, 4.8);
            _camTarget.set((sf.guest.x + bx) * 0.5, 0.9, 0);
          }
        }
      } else {
        // Normal / Live Drill / Sound Walk mode
        storyGuest.root.visible = false;
        storyStaff.root.visible = false;

        if (p.walker) {
          // Sound Walk articulated blind guest
          for (const sim of liveGuests.values()) sim.rig.root.visible = false;
          for (const st of liveStaff.values()) st.rig.root.visible = false;

          const cols = layoutColumns(p.layout);
          const tx = columnToX(p.walker.x, cols);
          const tz = p.walker.z * HALF_CORR;
          if (!walkerInit || reducedMotion) {
            walkerCurX = tx;
            walkerCurZ = tz;
            walkerCurYaw = p.walker.facing;
            walkerInit = true;
          } else {
            const nx = THREE.MathUtils.damp(walkerCurX, tx, 9, dt);
            const nz = THREE.MathUtils.damp(walkerCurZ, tz, 9, dt);
            walkerDist += Math.hypot(nx - walkerCurX, nz - walkerCurZ);
            walkerCurX = nx;
            walkerCurZ = nz;
            walkerCurYaw = lerpAngle(walkerCurYaw, p.walker.facing, 1 - Math.exp(-10 * dt));
          }
          const moving = Math.hypot(tx - walkerCurX, tz - walkerCurZ) > 0.04;
          if (p.selectedRoom && isRoom(p.selectedRoom, p.layout)) {
            occupiedSet.add(p.selectedRoom);
            doorTargets.set(p.selectedRoom, 1);
          }
          const walkExitOrigin = p.route?.kind === 'go' ? { x: zoneToX(p.route.exit, p.layout), z: 0 } : null;
          walkerPerson.root.visible = true;
          walkerPerson.applyPose({
            pose: moving ? 'walking' : 'standing',
            x: walkerCurX,
            z: walkerCurZ,
            yaw: walkerCurYaw,
            walkDistance: walkerDist,
            time: tSec,
            soundOrigin: walkExitOrigin,
            haloColor: 0x5ed64f,
            showHalo: true,
            reducedMotion,
          });
        } else {
          walkerPerson.root.visible = false;
          walkerInit = false;
          const res = updateLiveGuests(dt, tSec, p.layout, p.smoke, p.guests ?? []);
          safeTickA = res.safeTickA;
          safeTickB = res.safeTickB;

          if (p.cameraMode === 'follow' && res.followActor && !userInteracting) {
            wantCamLerp = true;
            const fa = res.followActor;
            if (fa.pose === 'asleep' || fa.pose === 'window_wait') {
              _camPos.set(fa.x + 1.8, 4.0, fa.z + 3.2);
              _camTarget.set(fa.x, 0.7, fa.z);
            } else {
              const bx = -Math.sin(fa.yaw);
              const bz = -Math.cos(fa.yaw);
              _camPos.set(fa.x + bx * 2.8, 3.2, fa.z + bz * 2.2 + 1.8);
              _camTarget.set(fa.x + Math.sin(fa.yaw) * 1.1, 1.0, fa.z);
            }
          } else if (p.cameraMode === 'floor' && !userInteracting) {
            wantCamLerp = true;
            _camPos.copy(overviewPos);
            _camTarget.copy(overviewTarget);
          }
        }
      }

      // Position pooled non-shadow bedside warm room light on active room
      if (focusRoom && isRoom(focusRoom, p.layout)) {
        const anc = roomAnchors(focusRoom, p.layout);
        const alarmOn = activeSmoke.length > 0;
        focusRoomLight.position.set(anc.tableX, 1.15, anc.tableZ);
        focusRoomLight.color.setHex(alarmOn ? 0xff6b38 : 0xffc675);
        focusRoomLight.intensity = alarmOn ? 2.1 : 2.6;
      } else {
        focusRoomLight.intensity = 0;
      }

      // Smoothly move camera when in cinema or follow mode
      if (wantCamLerp) {
        const k = reducedMotion ? 1 : 1 - Math.exp(-3.4 * dt);
        camera.position.lerp(_camPos, k);
        controls.target.lerp(_camTarget, k);
      }

      controls.update();

      const hazard = p.hazard ?? 'fire';
      const anyAlarm = activeSmoke.length > 0 || Boolean(p.hazardActive);
      const tsunamiOn = hazard === 'tsunami' && Boolean(p.hazardActive);
      const quakeOn = hazard === 'earthquake' && Boolean(p.hazardActive);

      // Tsunami rising water slowly below the floor edge
      const targetWater = tsunamiOn ? 1 : 0;
      waterRise = reducedMotion
        ? targetWater
        : THREE.MathUtils.damp(waterRise, targetWater, tsunamiOn ? 0.35 : 1.4, dt);
      if (waterRise > 0.01) {
        waterMesh.visible = true;
        const swell = reducedMotion ? 0 : Math.sin(tSec * 1.4) * 0.045;
        // Rises slowly from -1.55 m up to -0.05 m (just below the hotel floor edge)
        waterMesh.position.y = THREE.MathUtils.lerp(-1.55, -0.05, waterRise) + swell;
        waterMat.opacity = 0.82 * Math.min(1, waterRise * 1.6);
      } else {
        waterMesh.visible = false;
      }

      // Earthquake gentle tremor (disabled completely with prefers-reduced-motion)
      if (quakeOn && !reducedMotion) {
        const sx = (Math.sin(tSec * 23.0) * 0.65 + Math.sin(tSec * 37.0) * 0.35) * 0.11;
        const sz = (Math.cos(tSec * 19.0) * 0.6 + Math.sin(tSec * 31.0) * 0.4) * 0.08;
        shakeGroup.position.set(sx, 0, sz);
      } else {
        shakeGroup.position.set(0, 0, 0);
      }

      // Update fire, rising embers, smoke ceiling layers, and hotel visual states
      if (fireSystem) {
        fireSystem.update(dt, tSec, activeSmoke, camera.quaternion, reducedMotion);
      }
      if (builtHotel && fireSystem) {
        builtHotel.updateVisuals({
          dt,
          time: tSec,
          alarm: anyAlarm,
          smokeIntensity: fireSystem.smokeIntensity,
          occupiedRooms: occupiedSet,
          litPhoneRooms: litPhoneSet,
          doorTargets,
          safeTickA,
          safeTickB,
          reducedMotion,
        });
      }

      // Route ribbon directional light flow, drawing & old-route fade
      for (let i = activeRoutes.length - 1; i >= 0; i--) {
        const r = activeRoutes[i];
        if (!reducedMotion) r.tex.offset.x -= dt * 0.9;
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
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      clearRoutes();
      disposeLiveActors();
      storyGuest.dispose();
      storyStaff.dispose();
      walkerPerson.dispose();
      builtHotel?.dispose();
      fireSystem?.dispose();
      textures.dispose();
      tableGeo.dispose();
      tableMat.dispose();
      waterGeo.dispose();
      waterMat.dispose();
      envTex.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [webglOk]);

  // Rebuild hotel when layout or floor-plan import buildSeed changes
  useEffect(() => {
    const sync = sceneSyncRef.current;
    if (!sync) return;
    const animate = (props.buildSeed ?? 0) !== prevBuildSeedRef.current;
    prevBuildSeedRef.current = props.buildSeed ?? 0;
    sync.rebuildLayout(props.layout, animate);
    sync.syncRouteAndStatic();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, props.buildSeed]);

  // Update route visual immediately when route, selectedRoom, or hazard changes
  const routeKey = props.route
    ? `${props.route.kind}:${props.route.kind === 'go' ? props.route.exit + props.route.path.join('-') : 'stay'}`
    : 'none';
  useEffect(() => {
    sceneSyncRef.current?.syncRouteAndStatic();
  }, [routeKey, props.selectedRoom, props.autoplay, props.storyTime, props.hazard, props.hazardActive]);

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
      className={`relative w-full overflow-hidden rounded-xl bg-[#0d1210] ${props.onZone ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} ${props.className ?? 'h-64 sm:h-80'}`}
    />
  );
}
