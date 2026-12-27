import * as THREE from 'three';

export type PersonPose =
  | 'asleep'
  | 'sitting_up'
  | 'standing'
  | 'walking'
  | 'listening'
  | 'rail_walk'
  | 'window_wait'
  | 'dancing'
  | 'running'
  | 'waving';

export interface PersonOptions {
  role: 'blind' | 'deaf' | 'staff';
  shirtColor?: number;
  pantsColor?: number;
  skinColor?: number;
  hairColor?: number;
  longHair?: boolean;
  castShadow?: boolean;
}

export interface PersonPoseState {
  pose: PersonPose;
  /** World-space position (feet at y = 0 when standing/walking; mattress center when asleep). */
  x: number;
  y?: number;
  z: number;
  /** Yaw in radians (0 faces +Z, +PI/2 faces +X, PI faces -Z, -PI/2 faces -X). */
  yaw: number;
  /** Which hand touches the corridor handrail during 'rail_walk' ('left' | 'right'). */
  railSide?: 'left' | 'right';
  /** Cumulative meters walked so walk phase never slides feet. */
  walkDistance?: number;
  /** World-space animation time in seconds (for idle breathing / cane / listening subtle motion). */
  time?: number;
  /** Optional world-space origin of exit sound wave (e.g. stairs X/Z) to animate traveling green rings. */
  soundOrigin?: { x: number; z: number } | null;
  /** Halo ring color hex override (defaults to brand green). */
  haloColor?: number;
  /** Show halo ring on floor. */
  showHalo?: boolean;
  /** Respect prefers-reduced-motion. */
  reducedMotion?: boolean;
}

export interface PersonRig {
  root: THREE.Group;
  actor: THREE.Group;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  waveGroup: THREE.Group;
  torchLight: THREE.SpotLight | null;
  applyPose: (state: PersonPoseState) => void;
  dispose: () => void;
}

interface LimbPair {
  hip: THREE.Group;
  knee: THREE.Group;
  shoulder: THREE.Group;
  elbow: THREE.Group;
}

const DEFAULT_CLOTHES = {
  blind: { shirt: 0x4b6a7a, pants: 0x2c3c47, skin: 0xd9a984, hair: 0x241c17 },
  deaf: { shirt: 0x7b5e54, pants: 0x353b42, skin: 0xc99672, hair: 0x1e1916 },
  staff: { shirt: 0x24313c, pants: 0x1b2229, skin: 0xd4a27c, hair: 0x1c1815 },
} as const;

/**
 * Builds an articulated adult human (~1.68 m tall) from smooth rounded shapes:
 * head, sculpted hair, neck, torso, pelvis, upper/lower arms, hands, thighs, shins, and shoes.
 * Supports night clothes, blind dark glasses + sweeping white cane, staff uniform vest + torch + breathing mask,
 * floor halo ring, and traveling exit sound waves.
 */
export function createPerson(opts: PersonOptions): PersonRig {
  const palette = DEFAULT_CLOTHES[opts.role];
  const shirtColor = opts.shirtColor ?? palette.shirt;
  const pantsColor = opts.pantsColor ?? palette.pants;
  const skinColor = opts.skinColor ?? palette.skin;
  const hairColor = opts.hairColor ?? palette.hair;
  const shadow = opts.castShadow ?? false;

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.68, metalness: 0.02 }));
  const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.82, metalness: 0.04 }));
  const shirtMat = trackMat(new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.85, metalness: 0.02 }));
  const pantsMat = trackMat(new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.88, metalness: 0.02 }));
  const shoeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x202326, roughness: 0.65, metalness: 0.08 }));

  const root = new THREE.Group();
  const actor = new THREE.Group();
  root.add(actor);

  // Pelvis pivot sits at hip height (~0.88 m standing)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  actor.add(pelvis);

  const pelvisMesh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.115, 0.07, 6, 12)), pantsMat);
  pelvisMesh.rotation.z = Math.PI / 2;
  pelvisMesh.scale.set(1, 1, 0.82);
  pelvisMesh.castShadow = shadow;
  pelvis.add(pelvisMesh);

  // Torso (upper body) pivots at waist above pelvis
  const spine = new THREE.Group();
  spine.position.set(0, 0.07, 0);
  pelvis.add(spine);

  const chestMesh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.135, 0.24, 6, 14)), shirtMat);
  chestMesh.position.set(0, 0.21, 0);
  chestMesh.scale.set(1.06, 1, 0.74);
  chestMesh.castShadow = shadow;
  spine.add(chestMesh);

  // Collar / sleepwear trim or staff high-vis uniform vest
  if (opts.role === 'staff') {
    const vestMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd96b1f,
        roughness: 0.65,
        metalness: 0.05,
        emissive: 0x3b1804,
        emissiveIntensity: 0.35,
      }),
    );
    const stripeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeaf2c4,
        roughness: 0.35,
        metalness: 0.2,
        emissive: 0x99a855,
        emissiveIntensity: 0.45,
      }),
    );
    const vest = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.146, 0.22, 6, 14)), vestMat);
    vest.position.set(0, 0.21, 0);
    vest.scale.set(1.07, 1, 0.78);
    vest.castShadow = shadow;
    spine.add(vest);

    const stripe1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.305, 0.036, 0.225)), stripeMat);
    stripe1.position.set(0, 0.14, 0);
    const stripe2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.305, 0.036, 0.225)), stripeMat);
    stripe2.position.set(0, 0.24, 0);
    spine.add(stripe1, stripe2);
  } else {
    const collarMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.8 }));
    const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.085, 0.016, 6, 14)), collarMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.39, 0.01);
    spine.add(collar);
  }

  // Neck + Head
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.41, 0);
  spine.add(neckGroup);

  const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.056, 0.09, 10)), skinMat);
  neckMesh.position.set(0, 0.045, 0);
  neckMesh.castShadow = shadow;
  neckGroup.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.17, 0.01);
  neckGroup.add(headGroup);

  const headMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.115, 16, 14)), skinMat);
  headMesh.scale.set(0.92, 1.06, 0.96);
  headMesh.castShadow = shadow;
  headGroup.add(headMesh);

  // Sculpted hair cap + back bun/volume
  const hairCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.121, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)), hairMat);
  hairCap.position.set(0, 0.012, -0.012);
  hairCap.rotation.x = -0.22;
  hairCap.scale.set(0.95, 1.04, 1.0);
  hairCap.castShadow = shadow;
  headGroup.add(hairCap);

  if (opts.longHair) {
    // Flowing shoulder-length hair behind the head and framing both sides of the neck
    const backHair = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.092, 0.24, 6, 12)), hairMat);
    backHair.position.set(0, -0.11, -0.075);
    backHair.scale.set(1.18, 1.0, 0.56);
    backHair.castShadow = shadow;
    const lockGeo = trackGeo(new THREE.CapsuleGeometry(0.036, 0.22, 5, 10));
    const lockL = new THREE.Mesh(lockGeo, hairMat);
    lockL.position.set(0.095, -0.10, -0.015);
    lockL.rotation.z = 0.08;
    lockL.castShadow = shadow;
    const lockR = new THREE.Mesh(lockGeo, hairMat);
    lockR.position.set(-0.095, -0.10, -0.015);
    lockR.rotation.z = -0.08;
    lockR.castShadow = shadow;
    headGroup.add(backHair, lockL, lockR);
  }

  if (opts.role === 'blind') {
    if (!opts.longHair) {
      // Low hair bun at back of head
      const bun = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.056, 10, 10)), hairMat);
      bun.position.set(0, -0.01, -0.115);
      headGroup.add(bun);
    }

    const glassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0b0e11, roughness: 0.16, metalness: 0.65 }));
    const frame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.155, 0.042, 0.025)), glassMat);
    frame.position.set(0, 0.012, 0.104);
    const armL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.014, 0.10)), glassMat);
    armL.position.set(-0.075, 0.014, 0.055);
    const armR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.014, 0.10)), glassMat);
    armR.position.set(0.075, 0.014, 0.055);
    headGroup.add(frame, armL, armR);
  }

  if (opts.role === 'staff') {
    // Safety cap + breathing mask with respirator canister
    const maskMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2c343a, roughness: 0.45, metalness: 0.25 }));
    const filterMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7a858d, roughness: 0.35, metalness: 0.5 }));
    const maskBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.046, 0.054, 0.075, 10)), maskMat);
    maskBody.rotation.x = Math.PI / 2;
    maskBody.position.set(0, -0.036, 0.11);
    const filter = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.034, 0.034, 0.032, 10)), filterMat);
    filter.rotation.x = Math.PI / 2;
    filter.position.set(0, -0.044, 0.155);
    const visorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x9fc8e2, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.72 }));
    const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.15, 0.055, 0.025)), visorMat);
    visor.position.set(0, 0.022, 0.105);
    headGroup.add(maskBody, filter, visor);
  }

  // Helper to build symmetrical left/right legs and arms
  const buildSide = (sideSign: -1 | 1): LimbPair => {
    // Leg (hip at y = 0 inside pelvis -> knee at -0.41 -> ankle at -0.82 -> shoe bottom at -0.88)
    const hip = new THREE.Group();
    hip.position.set(sideSign * 0.095, -0.02, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.062, 0.30, 5, 10)), pantsMat);
    thigh.position.set(0, -0.205, 0);
    thigh.castShadow = shadow;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.41, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.048, 0.30, 5, 10)), pantsMat);
    shin.position.set(0, -0.20, 0);
    shin.castShadow = shadow;
    knee.add(shin);

    const shoe = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.044, 0.11, 5, 10)), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.406, 0.042);
    shoe.scale.set(1.0, 1.0, 0.78);
    shoe.castShadow = shadow;
    knee.add(shoe);

    // Arm (shoulder at top of spine -> elbow -> hand)
    const shoulder = new THREE.Group();
    shoulder.position.set(sideSign * 0.185, 0.34, 0);
    spine.add(shoulder);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.043, 0.21, 5, 10)), shirtMat);
    upperArm.position.set(0, -0.145, 0);
    upperArm.castShadow = shadow;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    shoulder.add(elbow);

    const foreArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.19, 5, 10)), skinMat);
    foreArm.position.set(0, -0.135, 0);
    foreArm.castShadow = shadow;
    elbow.add(foreArm);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.039, 10, 8)), skinMat);
    hand.position.set(0, -0.26, 0.01);
    elbow.add(hand);

    return { hip, knee, shoulder, elbow };
  };

  // In Three.js character-local space (facing +Z):
  // character's RIGHT is -X, character's LEFT is +X!
  const rightSide = buildSide(-1);
  const leftSide = buildSide(1);

  // Blind guest's white cane with red safety tip (held in right hand; pivots cleanly for sweeping)
  let caneGroup: THREE.Group | null = null;
  if (opts.role === 'blind') {
    caneGroup = new THREE.Group();
    caneGroup.position.set(0, -0.26, 0.02);
    rightSide.elbow.add(caneGroup);

    const caneWhite = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f6f2, roughness: 0.32, metalness: 0.12, emissive: 0x343a36, emissiveIntensity: 0.35 }));
    const caneRed = trackMat(new THREE.MeshStandardMaterial({ color: 0xd93529, roughness: 0.35, metalness: 0.1, emissive: 0x450d08, emissiveIntensity: 0.4 }));
    const handleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1d1f, roughness: 0.7 }));

    const handle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8)), handleMat);
    handle.position.set(0, -0.05, 0);
    const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.88, 8)), caneWhite);
    shaft.position.set(0, -0.54, 0);
    const redTip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.01, 0.012, 0.18, 8)), caneRed);
    redTip.position.set(0, -1.05, 0);
    const ballTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.018, 8, 8)), caneWhite);
    ballTip.position.set(0, -1.15, 0);
    caneGroup.add(handle, shaft, redTip, ballTip);
  }

  // Staff member's hand torch with beam cone (held in right hand)
  let torchGroup: THREE.Group | null = null;
  let torchLight: THREE.SpotLight | null = null;
  if (opts.role === 'staff') {
    torchGroup = new THREE.Group();
    torchGroup.position.set(0, -0.25, 0.04);
    rightSide.elbow.add(torchGroup);

    const torchBodyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2428, roughness: 0.35, metalness: 0.65 }));
    const lensMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff5d6 }));
    const beamMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff0c4,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    const torchBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.018, 0.20, 10)), torchBodyMat);
    torchBody.rotation.x = Math.PI / 2;
    torchBody.position.set(0, 0, 0.06);
    const lens = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.021, 10)), lensMat);
    lens.position.set(0, 0, 0.162);
    const beam = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.36, 1.85, 14, 1, true)), beamMat);
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(0, 0, 1.08);
    torchGroup.add(torchBody, lens, beam);
  }

  // Soft green halo ring on the floor following the person
  const haloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x5ed64f,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const halo = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.34, 0.45, 32)), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.032;
  root.add(halo);

  // Traveling green sound wave arcs from exit toward the person
  const waveGroup = new THREE.Group();
  waveGroup.visible = false;
  root.add(waveGroup);
  const waveArcGeo = trackGeo(new THREE.RingGeometry(0.42, 0.50, 24, 1, -Math.PI * 0.36, Math.PI * 0.72));
  const waveArcs: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7ef26b,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.Mesh(waveArcGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.065;
    waveGroup.add(mesh);
    waveArcs.push({ mesh, mat });
  }

  const resetLimbs = () => {
    actor.position.set(0, 0, 0);
    actor.rotation.set(0, 0, 0);
    pelvis.position.set(0, 0.88, 0);
    pelvis.rotation.set(0, 0, 0);
    spine.rotation.set(0, 0, 0);
    neckGroup.rotation.set(0, 0, 0);
    headGroup.rotation.set(0, 0, 0);
    for (const side of [leftSide, rightSide]) {
      side.hip.rotation.set(0, 0, 0);
      side.knee.rotation.set(0, 0, 0);
      side.shoulder.rotation.set(0, 0, 0);
      side.elbow.rotation.set(0, 0, 0);
    }
    if (caneGroup) {
      caneGroup.visible = true;
      caneGroup.rotation.set(0.68, 0, 0);
    }
  };

  const applyPose = (s: PersonPoseState) => {
    const t = s.time ?? 0;
    const rm = s.reducedMotion ?? false;
    const dist = s.walkDistance ?? 0;

    root.position.set(s.x, s.y ?? 0, s.z);
    actor.rotation.y = s.yaw;
    resetLimbs();
    actor.rotation.y = s.yaw;

    // Halo styling & gentle pulse
    halo.visible = s.showHalo !== false;
    if (s.haloColor !== undefined) haloMat.color.setHex(s.haloColor);
    const pulse = rm ? 0.5 : (Math.sin(t * 2.8) + 1) * 0.5;
    const hScale = 0.92 + pulse * 0.22;
    halo.scale.set(hScale, hScale, 1);
    haloMat.opacity = 0.72 - pulse * 0.34;
    halo.position.y = s.pose === 'asleep' ? 0.032 : 0.035;

    // Traveling sound wave from exit to person
    if (s.soundOrigin && s.pose !== 'asleep') {
      const dx = s.soundOrigin.x - s.x;
      const dz = s.soundOrigin.z - s.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.6) {
        waveGroup.visible = true;
        const dirAngle = Math.atan2(dx, dz);
        waveGroup.rotation.y = dirAngle;
        const maxTravel = Math.min(len, 7.5);
        for (let i = 0; i < waveArcs.length; i++) {
          const u = rm ? (i + 1) / (waveArcs.length + 1) : ((t * 0.52 + i / waveArcs.length) % 1);
          // Moves from exit (maxTravel) toward the person (0.35 m)
          const dFromPerson = (1 - u) * (maxTravel - 0.35) + 0.35;
          waveArcs[i].mesh.position.set(0, 0.08, dFromPerson);
          const sc = 0.85 + (1 - u) * 0.8;
          waveArcs[i].mesh.scale.set(sc, sc, 1);
          const fade = Math.sin(u * Math.PI);
          waveArcs[i].mat.opacity = fade * 0.75;
        }
      } else {
        waveGroup.visible = false;
      }
    } else {
      waveGroup.visible = false;
    }

    const breath = rm ? 0 : Math.sin(t * 1.9) * 0.025;

    if (s.pose === 'asleep') {
      // Lying face-up on mattress (bed top = 0.44 m): -PI/2 around X puts +Z (face/chest) to +Y (up) and +Y (head) to -Z (pillow)
      actor.position.set(0, 0.525, 0);
      pelvis.position.set(0, 0, -0.04);
      pelvis.rotation.x = -Math.PI / 2;
      spine.rotation.x = 0.04 + breath;
      headGroup.rotation.z = 0.12;
      leftSide.hip.rotation.x = -0.04;
      leftSide.knee.rotation.x = 0.14;
      rightSide.hip.rotation.x = 0.05;
      rightSide.knee.rotation.x = 0.18;
      leftSide.shoulder.rotation.set(-0.1, 0, 0.22);
      leftSide.elbow.rotation.set(-0.28, 0, 0);
      rightSide.shoulder.rotation.set(-0.14, 0, -0.24);
      rightSide.elbow.rotation.set(-0.32, 0, 0);
      if (caneGroup) caneGroup.visible = false;
      return;
    }

    if (s.pose === 'sitting_up') {
      // Sitting on the edge of the bed (bed top = 0.44 m), feet resting on the floor
      pelvis.position.set(0, 0.47, 0);
      spine.rotation.x = 0.1 + breath;
      headGroup.rotation.x = 0.12;
      headGroup.rotation.y = rm ? 0.2 : Math.sin(t * 1.6) * 0.18 + 0.15;
      leftSide.hip.rotation.x = -1.45;
      leftSide.knee.rotation.x = 1.48;
      rightSide.hip.rotation.x = -1.45;
      rightSide.knee.rotation.x = 1.48;
      // Right hand steadies on mattress, left hand listens / reaches toward bedside phone
      rightSide.shoulder.rotation.set(0.2, 0, -0.28);
      rightSide.elbow.rotation.set(-0.35, 0, 0);
      leftSide.shoulder.rotation.set(-0.55, 0, 0.18);
      leftSide.elbow.rotation.set(-0.65, 0, 0);
      if (caneGroup) caneGroup.visible = false;
      return;
    }

    if (s.pose === 'window_wait') {
      // Seated on floor/low window ledge by the moonlight window, knees bent comfortably
      pelvis.position.set(0, 0.34, 0);
      spine.rotation.x = 0.08 + breath;
      headGroup.rotation.x = -0.08;
      leftSide.hip.rotation.set(-1.35, 0.15, 0);
      leftSide.knee.rotation.x = 1.62;
      rightSide.hip.rotation.set(-1.35, -0.15, 0);
      rightSide.knee.rotation.x = 1.62;
      leftSide.shoulder.rotation.set(-0.55, 0, 0.15);
      leftSide.elbow.rotation.set(-0.6, 0, 0);
      rightSide.shoulder.rotation.set(-0.5, 0, -0.15);
      rightSide.elbow.rotation.set(-0.55, 0, 0);
      if (caneGroup) {
        caneGroup.visible = true;
        caneGroup.rotation.set(0.18, 0, -0.25);
      }
      return;
    }

    if (s.pose === 'listening') {
      // Stopped upright, right/left hand raised to ear listening intently to changed direction
      pelvis.position.set(0, 0.88, 0);
      spine.rotation.x = 0.05 + breath;
      headGroup.rotation.y = rm ? 0.25 : Math.sin(t * 2.2) * 0.28;
      headGroup.rotation.z = -0.12;
      // Raise left hand to ear (keeps white cane steady in right hand!)
      leftSide.shoulder.rotation.set(-1.35, 0.15, 0.45);
      leftSide.elbow.rotation.set(-1.45, 0, -0.4);
      rightSide.shoulder.rotation.set(-0.38, 0, -0.12);
      rightSide.elbow.rotation.set(-0.42, 0, 0);
      if (caneGroup) {
        caneGroup.rotation.set(0.75, 0, 0.08);
      }
      return;
    }

    if (s.pose === 'dancing') {
      const b = rm ? 0 : t * 4.4;
      const v = (s.walkDistance ?? 0) % 3; // three simple dances so nobody moves in sync
      pelvis.position.set(Math.sin(b / 2) * 0.05, 0.84 + Math.abs(Math.sin(b)) * 0.05, 0);
      pelvis.rotation.y = Math.sin(b / 2) * 0.22;
      spine.rotation.set(0.05, -Math.sin(b / 2) * 0.2, Math.sin(b / 2) * 0.08);
      headGroup.rotation.set(Math.abs(Math.sin(b)) * 0.14, 0, Math.sin(b / 2) * 0.1);
      const kn = Math.sin(b);
      leftSide.hip.rotation.set(-0.16 - Math.max(0, kn) * 0.22, 0, 0.09);
      leftSide.knee.rotation.x = 0.3 + Math.max(0, kn) * 0.4;
      rightSide.hip.rotation.set(-0.16 - Math.max(0, -kn) * 0.22, 0, -0.09);
      rightSide.knee.rotation.x = 0.3 + Math.max(0, -kn) * 0.4;
      if (v < 1) {
        leftSide.shoulder.rotation.set(-2.5 + Math.sin(b) * 0.22, 0, 0.3);
        rightSide.shoulder.rotation.set(-2.5 - Math.sin(b) * 0.22, 0, -0.3);
        leftSide.elbow.rotation.x = rightSide.elbow.rotation.x = -0.6;
      } else if (v < 2) {
        leftSide.shoulder.rotation.set(-0.75 + kn * 0.3, 0, 0.28);
        rightSide.shoulder.rotation.set(-0.75 - kn * 0.3, 0, -0.28);
        leftSide.elbow.rotation.x = rightSide.elbow.rotation.x = -1.55;
      } else {
        leftSide.shoulder.rotation.set(-0.3 + kn * 0.25, 0, 0.35);
        leftSide.elbow.rotation.x = -1.1;
        rightSide.shoulder.rotation.set(-2.6 + kn * 0.2, 0, -0.15);
        rightSide.elbow.rotation.x = -0.35;
      }
      return;
    }

    if (s.pose === 'waving') {
      pelvis.position.set(0, 0.88, 0);
      spine.rotation.set(breath, 0, 0.03);
      headGroup.rotation.set(0, rm ? 0 : Math.sin(t * 1.3) * 0.12, 0.05);
      leftSide.shoulder.rotation.set(-0.25, 0, 0.22);
      leftSide.elbow.rotation.x = -0.75 + (rm ? 0 : Math.sin(t * 2.1) * 0.25);
      rightSide.shoulder.rotation.set(-2.3, 0, -0.5);
      rightSide.elbow.rotation.set(-0.5, 0, rm ? 0 : Math.sin(t * 7) * 0.35);
      return;
    }

    if (s.pose === 'running') {
      const ph = (dist / 1.9) * Math.PI * 2;
      const sw = Math.sin(ph);
      pelvis.position.set(0, 0.86 + Math.abs(Math.cos(ph)) * 0.07, 0);
      pelvis.rotation.y = sw * 0.12;
      spine.rotation.set(0.24, -sw * 0.16, 0);
      headGroup.rotation.x = -0.16;
      leftSide.hip.rotation.x = -0.12 - sw * 0.85;
      rightSide.hip.rotation.x = -0.12 + sw * 0.85;
      leftSide.knee.rotation.x = 0.25 + Math.max(0, Math.cos(ph)) * 1.25;
      rightSide.knee.rotation.x = 0.25 + Math.max(0, -Math.cos(ph)) * 1.25;
      leftSide.shoulder.rotation.set(sw * 0.8, 0, 0.1);
      rightSide.shoulder.rotation.set(-sw * 0.8, 0, -0.1);
      leftSide.elbow.rotation.x = rightSide.elbow.rotation.x = -1.45;
      return;
    }

    if (s.pose === 'standing') {
      pelvis.position.set(0, 0.88, 0);
      spine.rotation.x = breath;
      leftSide.shoulder.rotation.set(0.06, 0, 0.08);
      leftSide.elbow.rotation.set(-0.18, 0, 0);
      rightSide.shoulder.rotation.set(opts.role === 'blind' ? -0.35 : 0.06, 0, -0.08);
      rightSide.elbow.rotation.set(opts.role === 'blind' ? -0.45 : -0.18, 0, 0);
      if (opts.role === 'staff') {
        rightSide.shoulder.rotation.set(-0.82, 0, -0.05);
        rightSide.elbow.rotation.set(-0.32, 0, 0);
      }
      if (caneGroup) {
        caneGroup.rotation.set(0.74, 0, 0);
      }
      return;
    }

    // 'walking' or 'rail_walk' — natural stride phase locked to traveled distance (1 full 2-step cycle = 1.25 m)
    const strideLen = 1.25;
    const phase = rm ? 0.4 : (dist / strideLen) * Math.PI * 2;
    const swing = Math.sin(phase);
    const bounce = Math.abs(Math.cos(phase)) * 0.032;

    pelvis.position.set(0, 0.87 + bounce, 0);
    pelvis.rotation.y = Math.sin(phase) * 0.08;
    pelvis.rotation.z = Math.cos(phase) * 0.025;
    spine.rotation.x = 0.06 + breath;
    spine.rotation.y = -Math.sin(phase) * 0.09;

    // Legs: opposite hip swing, knee bends on trailing/lift phase so feet clear floor without sliding
    const leftHipX = swing * 0.52;
    const rightHipX = -swing * 0.52;
    leftSide.hip.rotation.x = leftHipX;
    rightSide.hip.rotation.x = rightHipX;
    leftSide.knee.rotation.x = Math.max(0.06, -Math.cos(phase) * 0.58 + 0.14);
    rightSide.knee.rotation.x = Math.max(0.06, Math.cos(phase) * 0.58 + 0.14);

    // Arms: opposite to legs
    leftSide.shoulder.rotation.set(-swing * 0.42, 0, 0.08);
    leftSide.elbow.rotation.set(-0.28 - Math.max(0, swing) * 0.25, 0, 0);
    rightSide.shoulder.rotation.set(swing * 0.42, 0, -0.08);
    rightSide.elbow.rotation.set(-0.28 - Math.max(0, -swing) * 0.25, 0, 0);

    // Blind guest sweeps white cane rhythmically in step (right hand forward)
    if (opts.role === 'blind' && caneGroup) {
      rightSide.shoulder.rotation.set(-0.48, 0, -0.06);
      rightSide.elbow.rotation.set(-0.36, 0, 0);
      // Sweep cane left-right in counter-phase with footstep
      caneGroup.rotation.set(0.76, 0, Math.sin(phase) * 0.38);
    }

    // Staff holds torch steady forward lighting the corridor
    if (opts.role === 'staff') {
      rightSide.shoulder.rotation.set(-0.92, 0, -0.05);
      rightSide.elbow.rotation.set(-0.26, 0, 0);
    }

    // One hand sliding smoothly along the corridor handrail
    if (s.pose === 'rail_walk') {
      const railSide = s.railSide ?? (opts.role === 'blind' ? 'left' : 'right');
      const railArm = railSide === 'left' ? leftSide : rightSide;
      const sideSign = railSide === 'left' ? 1 : -1;
      railArm.shoulder.rotation.set(-0.32, 0, sideSign * 0.46);
      railArm.elbow.rotation.set(-0.24, 0, -sideSign * 0.15);
    }
  };

  const dispose = () => {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  };

  return { root, actor, halo, haloMat, waveGroup, torchLight, applyPose, dispose };
}
