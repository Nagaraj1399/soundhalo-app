import * as THREE from 'three';
import { layoutColumns, zones, type Layout, type Zone } from '../shared/building';
import { CELL_W, CORR_D, HALF_CORR, ROOM_D, STAIR_W, WALL_H, columnToX } from './geometry';
import type { HotelTextures } from './textures';

export interface FireSystem {
  group: THREE.Group;
  smokeIntensity: Map<Zone, number>;
  update: (dt: number, time: number, activeSmoke: Zone[], cameraQuat: THREE.Quaternion, reducedMotion: boolean) => void;
  dispose: () => void;
}

interface PuffMeta {
  unitIndex: number;
  bx: number;
  by: number;
  bz: number;
  scale: number;
  phase: number;
  speed: number;
  dark: boolean;
}

interface ZoneFireUnit {
  zone: Zone;
  index: number;
  x: number;
  width: number;
  depth: number;
  burn: number;
  smokeLevel: number;
  flameGroup: THREE.Group;
  flameMat: THREE.ShaderMaterial;
  floorGlow: THREE.Mesh;
  floorGlowMat: THREE.MeshBasicMaterial;
  sootMeshes: THREE.Mesh[];
  sootMat: THREE.MeshBasicMaterial;
  ceilingLayer: THREE.Mesh;
  ceilingLayerMat: THREE.MeshBasicMaterial;
}

const FLAME_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uBurn;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float sway = sin(uTime * 6.5 + pos.y * 4.2 + pos.x * 3.1) * 0.14 * uv.y;
    float gust = cos(uTime * 9.2 + pos.y * 6.0) * 0.06 * uv.y;
    pos.x += sway + gust;
    pos.y *= mix(0.15, 1.0, uBurn);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FLAME_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uBurn;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = vUv;
    float n = fbm(vec2(uv.x * 4.2 + uSeed, uv.y * 3.8 - uTime * 3.4));
    float n2 = fbm(vec2(uv.x * 8.0 - uSeed, uv.y * 6.5 - uTime * 5.2));
    float dx = abs(uv.x - 0.5) * 2.0;
    float tongues = 0.65 + 0.35 * sin(uv.x * 15.0 + uSeed + n * 4.0);
    float taper = mix(0.95, 0.16, pow(uv.y, 0.85));
    float shape = (1.0 - smoothstep(taper * 0.25, taper, dx)) * tongues;
    float flame = shape * (0.55 + 0.75 * n + 0.35 * n2) - uv.y * 0.52;
    float alpha = smoothstep(0.14, 0.48, flame) * (1.0 - smoothstep(0.82, 1.0, uv.y)) * uBurn;
    if (alpha < 0.02) discard;

    vec3 deepRed = vec3(0.76, 0.09, 0.02);
    vec3 orange = vec3(1.0, 0.42, 0.04);
    vec3 brightYellow = vec3(1.0, 0.92, 0.42);
    float core = clamp((flame - 0.22) * 1.45 - uv.y * 0.42, 0.0, 1.0);
    vec3 col = mix(deepRed, orange, smoothstep(0.05, 0.48, core));
    col = mix(col, brightYellow, smoothstep(0.55, 0.95, core));
    gl_FragColor = vec4(col, alpha * 0.94);
  }
`;

const _puffPos = new THREE.Vector3();
const _puffScale = new THREE.Vector3();
const _puffMat = new THREE.Matrix4();
const _puffCol = new THREE.Color();

/**
 * Real fire, rising embers, flickering wall light, charred wall soot,
 * and thick dark-grey ceiling smoke layer that spreads and thins with distance.
 * All smoke puffs across the entire floor render in ONE InstancedMesh draw call!
 */
export function buildFireSystem(layout: Layout, textures: HotelTextures): FireSystem {
  const group = new THREE.Group();
  const cols = layoutColumns(layout);
  const allZones = zones(layout);
  const totalD = CORR_D + 2 * ROOM_D;
  const units: ZoneFireUnit[] = [];
  const smokeIntensity = new Map<Zone, number>();

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => { ownedGeos.push(g); return g; };
  const trackMat = <T extends THREE.Material>(m: T): T => { ownedMats.push(m); return m; };

  const flamePlaneGeo = trackGeo(new THREE.PlaneGeometry(1.45, 1.45, 6, 8));
  flamePlaneGeo.translate(0, 0.72, 0);
  const sootGeo = trackGeo(new THREE.PlaneGeometry(1.55, 1.25));
  const ceilingGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  ceilingGeo.rotateX(-Math.PI / 2);

  // Two pooled non-shadow flickering orange fire lights (never add shadow casters!)
  const fireLights: THREE.PointLight[] = [
    new THREE.PointLight(0xff6b1a, 0, 8.5, 1.7),
    new THREE.PointLight(0xff5a12, 0, 8.5, 1.7),
  ];
  for (const l of fireLights) {
    l.position.set(0, 1.0, 0);
    group.add(l);
  }

  // Single shared rising ember Points buffer (1 draw call)
  const EMBER_COUNT = 120;
  const emberPositions = new Float32Array(EMBER_COUNT * 3);
  const emberMeta = Array.from({ length: EMBER_COUNT }, (_, i) => ({
    offsetX: ((i * 37) % 100) / 100 - 0.5,
    offsetZ: ((i * 61) % 100) / 100 - 0.5,
    phase: (i * 0.173) % 1,
    speed: 0.42 + ((i * 29) % 100) * 0.0045,
  }));
  const emberGeo = trackGeo(new THREE.BufferGeometry());
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  const emberMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xffb347,
      size: 0.09,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  group.add(embers);

  // Collect all zone smoke puffs into ONE InstancedMesh billboard cloud (1 draw call!)
  const puffMetas: PuffMeta[] = [];

  allZones.forEach((z, idx) => {
    const zx = columnToX(idx, cols);
    const isStair = z === 'A' || z === 'B';
    const zw = isStair ? STAIR_W : CELL_W;
    const zd = isStair ? totalD * 0.65 : CORR_D;
    smokeIntensity.set(z, 0);

    const flameMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBurn: { value: 0 },
          uSeed: { value: idx * 3.7 + 1.1 },
        },
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );

    const flameGroup = new THREE.Group();
    flameGroup.position.set(zx, 0.04, 0);
    flameGroup.visible = false;
    for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const card = new THREE.Mesh(flamePlaneGeo, flameMat);
      card.rotation.y = a;
      flameGroup.add(card);
    }
    const subCard = new THREE.Mesh(flamePlaneGeo, flameMat);
    subCard.position.set(isStair ? (z === 'A' ? -0.36 : 0.36) : 0.42, 0, -0.25);
    subCard.scale.set(0.68, 0.78, 0.68);
    subCard.rotation.y = 0.5;
    flameGroup.add(subCard);
    group.add(flameGroup);

    const floorGlowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.fireGlow,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const floorGlow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(zw * 1.45, Math.min(zd * 1.4, 3.6))), floorGlowMat);
    floorGlow.rotation.x = -Math.PI / 2;
    floorGlow.position.set(zx, 0.052, 0);
    floorGlow.visible = false;
    group.add(floorGlow);

    const sootMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.soot,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const sootMeshes: THREE.Mesh[] = [];
    if (isStair) {
      const wallX = zx + (z === 'A' ? -STAIR_W / 2 + 0.075 : STAIR_W / 2 - 0.075);
      const s = new THREE.Mesh(sootGeo, sootMat);
      s.position.set(wallX, 0.82, 0);
      s.rotation.y = z === 'A' ? Math.PI / 2 : -Math.PI / 2;
      s.visible = false;
      group.add(s);
      sootMeshes.push(s);
    } else {
      for (const side of [-1, 1] as const) {
        const s = new THREE.Mesh(sootGeo, sootMat);
        s.position.set(zx - 0.35, 0.82, side * (HALF_CORR - 0.075));
        s.rotation.y = side === -1 ? 0 : Math.PI;
        s.visible = false;
        group.add(s);
        sootMeshes.push(s);
      }
    }

    const ceilingLayerMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.smokeCloud,
        color: 0x383c3e,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const ceilingLayer = new THREE.Mesh(ceilingGeo, ceilingLayerMat);
    ceilingLayer.position.set(zx, WALL_H + 0.04, 0);
    ceilingLayer.scale.set(zw * 1.5, 1, Math.min(zd * 1.25, CORR_D + 0.7));
    ceilingLayer.visible = false;
    group.add(ceilingLayer);

    for (let p = 0; p < 6; p++) {
      puffMetas.push({
        unitIndex: idx,
        bx: zx + (((p * 53 + idx * 17) % 100) / 100 - 0.5) * zw * 0.72,
        by: 0.76 + (p / 6) * 0.96,
        bz: (((p * 79 + idx * 31) % 100) / 100 - 0.5) * Math.min(zd, CORR_D) * 0.75,
        scale: 1.5 + (p % 3) * 0.45,
        phase: p * 1.15 + idx * 0.7,
        speed: 0.38 + (p % 3) * 0.14,
        dark: p % 2 === 1,
      });
    }

    units.push({
      zone: z,
      index: idx,
      x: zx,
      width: zw,
      depth: zd,
      burn: 0,
      smokeLevel: 0,
      flameGroup,
      flameMat,
      floorGlow,
      floorGlowMat,
      sootMeshes,
      sootMat,
      ceilingLayer,
      ceilingLayerMat,
    });
  });

  const puffGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  const puffMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.smokeCloud,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    }),
  );
  const puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, puffMetas.length);
  puffMesh.frustumCulled = false;
  puffMesh.visible = false;
  puffMetas.forEach((_, i) => {
    _puffMat.makeScale(0, 0, 0);
    puffMesh.setMatrixAt(i, _puffMat);
    _puffCol.setHex(0x454a4d);
    puffMesh.setColorAt(i, _puffCol);
  });
  puffMesh.instanceMatrix.needsUpdate = true;
  if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;
  group.add(puffMesh);

  const update: FireSystem['update'] = (dt, time, activeSmoke, cameraQuat, reducedMotion) => {
    const activeSet = new Set(activeSmoke);

    for (const u of units) {
      const burning = activeSet.has(u.zone);
      if (reducedMotion) {
        u.burn = burning ? 1 : 0;
      } else if (burning) {
        u.burn = Math.min(1, u.burn + dt / 1.4);
      } else {
        u.burn = Math.max(0, u.burn - dt / 3.0);
      }
    }

    const burningUnits: ZoneFireUnit[] = [];
    let anySmoke = false;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.burn > 0.02) burningUnits.push(u);

      let spread = u.burn;
      for (let j = 0; j < units.length; j++) {
        if (i === j) continue;
        const dist = Math.abs(i - j);
        if (dist === 1) spread = Math.max(spread, units[j].burn * 0.48);
        else if (dist === 2) spread = Math.max(spread, units[j].burn * 0.22);
      }
      u.smokeLevel = spread;
      smokeIntensity.set(u.zone, spread);
      if (spread > 0.02) anySmoke = true;

      const showFlame = u.burn > 0.015;
      u.flameGroup.visible = showFlame;
      u.floorGlow.visible = showFlame;
      if (showFlame) {
        u.flameMat.uniforms.uTime.value = reducedMotion ? 1.2 : time;
        u.flameMat.uniforms.uBurn.value = u.burn;
        const flick = reducedMotion ? 1 : 0.84 + 0.16 * Math.sin(time * 13.0 + u.index * 2.3) * Math.cos(time * 7.7);
        u.floorGlowMat.opacity = u.burn * 0.88 * flick;
      }

      const showSoot = u.burn > 0.04;
      u.sootMat.opacity = Math.min(0.82, u.burn * 0.85);
      for (const sm of u.sootMeshes) sm.visible = showSoot;

      u.ceilingLayer.visible = spread > 0.02;
      if (u.ceilingLayer.visible) {
        u.ceilingLayerMat.opacity = Math.min(0.76, spread * 0.72);
      }
    }

    // Update instanced billboard smoke puffs in one batch
    puffMesh.visible = anySmoke;
    if (anySmoke) {
      for (let i = 0; i < puffMetas.length; i++) {
        const pm = puffMetas[i];
        const u = units[pm.unitIndex];
        if (u.smokeLevel <= 0.02) {
          _puffMat.makeScale(0, 0, 0);
          puffMesh.setMatrixAt(i, _puffMat);
          continue;
        }
        const dx = reducedMotion ? 0 : Math.sin(time * pm.speed + pm.phase) * 0.28;
        const dz = reducedMotion ? 0 : Math.cos(time * pm.speed * 0.75 + pm.phase) * 0.18;
        const rise = reducedMotion ? 0.16 : ((time * 0.24 + pm.phase) % 1) * 0.55;
        const sc = pm.scale * (0.35 + 0.65 * u.smokeLevel);
        _puffPos.set(pm.bx + dx, pm.by * (0.55 + 0.45 * u.smokeLevel) + rise, pm.bz + dz);
        _puffScale.set(sc, sc * 0.74, 1);
        _puffMat.compose(_puffPos, cameraQuat, _puffScale);
        puffMesh.setMatrixAt(i, _puffMat);

        // Warm ember tint near active flame base, darker charcoal higher/further out
        const tint = pm.dark ? 0.28 : 0.44;
        const warm = u.burn * 0.14;
        _puffCol.setRGB(tint + warm, tint + warm * 0.45, tint);
        puffMesh.setColorAt(i, _puffCol);
      }
      puffMesh.instanceMatrix.needsUpdate = true;
      if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;
    }

    // Pooled flickering orange wall lights
    burningUnits.sort((a, b) => b.burn - a.burn);
    for (let i = 0; i < fireLights.length; i++) {
      const target = burningUnits[i];
      if (target) {
        const flick = reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(time * 15.0 + i * 3.1) + 0.1 * Math.cos(time * 23.0);
        fireLights[i].position.set(target.x, 1.05, 0);
        fireLights[i].intensity = target.burn * 6.8 * flick;
      } else {
        fireLights[i].intensity = 0;
      }
    }

    // Rising embers
    if (burningUnits.length === 0) {
      embers.visible = false;
      emberMat.opacity = 0;
    } else {
      embers.visible = true;
      emberMat.opacity = burningUnits[0].burn * 0.92;
      const posAttr = emberGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < EMBER_COUNT; i++) {
        const u = burningUnits[i % burningUnits.length];
        const m = emberMeta[i];
        const life = reducedMotion ? m.phase : (m.phase + time * m.speed) % 1;
        const ex = u.x + m.offsetX * u.width * 0.7 + (reducedMotion ? 0 : Math.sin(time * 3.5 + i) * 0.22);
        const ey = 0.22 + life * 2.2 * u.burn;
        const ez = m.offsetZ * Math.min(u.depth, CORR_D) * 0.75 + (reducedMotion ? 0 : Math.cos(time * 2.9 + i) * 0.16);
        posAttr.setXYZ(i, ex, ey, ez);
      }
      posAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
  };

  return { group, smokeIntensity, update, dispose };
}
