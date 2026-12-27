import * as THREE from 'three';

export interface HotelTextures {
  corridorCarpet: THREE.CanvasTexture;
  roomCarpet: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  plaster: THREE.CanvasTexture;
  exitA: THREE.CanvasTexture;
  exitB: THREE.CanvasTexture;
  smokeCloud: THREE.CanvasTexture;
  soot: THREE.CanvasTexture;
  warmGlow: THREE.CanvasTexture;
  moonGlow: THREE.CanvasTexture;
  fireGlow: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  safeTick: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeColorTex(c: HTMLCanvasElement, maxAniso: number, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  return tex;
}

/** Rich patterned hotel corridor carpet runner with subtle geometric border and woven texture. */
function createCorridorCarpetTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#332528';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle woven noise
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,235,210,0.03)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer gold-ochre runner border stripes (along U, top and bottom edges of V)
  ctx.fillStyle = '#5c3c36';
  ctx.fillRect(0, 10, 256, 16);
  ctx.fillRect(0, 230, 256, 16);
  ctx.fillStyle = '#a48758';
  ctx.fillRect(0, 28, 256, 4);
  ctx.fillRect(0, 224, 256, 4);
  ctx.fillRect(0, 36, 256, 2);
  ctx.fillRect(0, 218, 256, 2);

  // Repeating muted diamond lattice in center
  ctx.strokeStyle = 'rgba(176, 146, 98, 0.28)';
  ctx.lineWidth = 2.5;
  for (let x = -64; x <= 320; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 32, 74);
    ctx.lineTo(x + 64, 128);
    ctx.lineTo(x + 32, 182);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = 'rgba(182, 148, 96, 0.14)';
    ctx.beginPath();
    ctx.arc(x + 32, 128, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeColorTex(c, maxAniso, 6, 1);
}

/** Warm muted taupe-charcoal hotel bedroom carpet. */
function createRoomCarpetTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#383430';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const n = ((x * 37 + y * 91) ^ (x * 13)) & 15;
      ctx.fillStyle = n > 8 ? 'rgba(235, 222, 200, 0.045)' : 'rgba(15, 12, 10, 0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  return finalizeColorTex(c, maxAniso, 2, 2);
}

/** Warm walnut wood grain for doors, furniture, handrails, and baseboards. */
function createWoodTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 256);
  ctx.fillStyle = '#5a3b28';
  ctx.fillRect(0, 0, 128, 256);
  for (let x = 0; x < 128; x += 3) {
    const shade = Math.sin(x * 0.28) * 14 + Math.cos(x * 0.71) * 7;
    ctx.fillStyle = shade > 0 ? `rgba(130, 88, 56, ${0.12 + shade * 0.006})` : `rgba(32, 18, 10, ${0.15 - shade * 0.006})`;
    ctx.fillRect(x, 0, 3, 256);
  }
  // Recessed panel highlight feel
  ctx.strokeStyle = 'rgba(25, 14, 8, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 120, 248);
  return finalizeColorTex(c, maxAniso);
}

/** Subtle warm cream plaster wall finish. */
function createPlasterTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#e5dccb';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const x = (i * 53) % 128;
    const y = (i * 97) % 128;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,250,240,0.06)' : 'rgba(110,95,75,0.045)';
    ctx.fillRect(x, y, 4, 3);
  }
  return finalizeColorTex(c, maxAniso, 2, 1);
}

/** Green backlit running-man EXIT sign over each stairwell door. */
function createExitSignTexture(exit: 'A' | 'B', maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 96);
  // Dark housing border + glowing ISO green face
  ctx.fillStyle = '#0d2614';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#14833b';
  ctx.fillRect(6, 6, 244, 84);
  ctx.strokeStyle = '#9cf0a8';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 240, 80);

  // White doorway on exit side
  const isLeft = exit === 'A';
  ctx.fillStyle = '#f4fff6';
  const doorX = isLeft ? 22 : 196;
  ctx.fillRect(doorX, 18, 36, 60);

  // Simple crisp running-man figure inside green panel
  const dir = isLeft ? -1 : 1;
  const rx = isLeft ? 92 : 162;
  ctx.strokeStyle = '#f4fff6';
  ctx.fillStyle = '#f4fff6';
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Head
  ctx.beginPath();
  ctx.arc(rx + dir * 4, 28, 7.5, 0, Math.PI * 2);
  ctx.fill();
  // Torso leaning forward
  ctx.beginPath();
  ctx.moveTo(rx + dir * 2, 38);
  ctx.lineTo(rx - dir * 4, 57);
  ctx.stroke();
  // Front & back arms
  ctx.beginPath();
  ctx.moveTo(rx + dir * 16, 44);
  ctx.lineTo(rx + dir * 1, 41);
  ctx.lineTo(rx - dir * 13, 50);
  ctx.stroke();
  // Front & back legs in stride
  ctx.beginPath();
  ctx.moveTo(rx - dir * 4, 57);
  ctx.lineTo(rx + dir * 10, 67);
  ctx.lineTo(rx + dir * 15, 76);
  ctx.moveTo(rx - dir * 4, 57);
  ctx.lineTo(rx - dir * 14, 70);
  ctx.lineTo(rx - dir * 22, 69);
  ctx.stroke();

  // EXIT + stair letter label
  ctx.fillStyle = '#f4fff6';
  ctx.font = '800 28px "Red Hat Display", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labelX = isLeft ? 176 : 82;
  ctx.fillText(`EXIT ${exit}`, labelX, 50);

  return finalizeColorTex(c, maxAniso);
}

/** Crisp dark-brass door number plate texture. */
export function createDoorPlateTexture(room: string, maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 64);
  ctx.fillStyle = '#1e1b18';
  ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#c5a468';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 56);
  ctx.fillStyle = '#f2e4c2';
  const fs = room.length > 5 ? 24 : room.length > 3 ? 30 : 36;
  ctx.font = `700 ${fs}px "Red Hat Display", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(room, 64, 34);
  return finalizeColorTex(c, maxAniso);
}

/** Floor label plaque texture (for stair A/B & subtle room numbers). */
export function createFloorBadgeTexture(text: string, maxAniso: number, fg = '#90da7a'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = fg;
  const fs = text.length > 5 ? 42 : text.length > 3 ? 56 : 74;
  ctx.font = `700 ${fs}px "Red Hat Display", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 66);
  return finalizeColorTex(c, maxAniso);
}

/** Soft layered dark-grey smoke puff texture. */
function createSmokeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  const blobs = [
    [64, 66, 52, 0.62],
    [44, 56, 38, 0.52],
    [84, 58, 36, 0.48],
    [62, 44, 34, 0.44],
  ];
  for (const [x, y, r, a] of blobs) {
    const g = ctx.createRadialGradient(x, y, 4, x, y, r);
    g.addColorStop(0, `rgba(68, 72, 74, ${a})`);
    g.addColorStop(0.55, `rgba(42, 46, 48, ${a * 0.6})`);
    g.addColorStop(1, 'rgba(26, 28, 30, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Charred black soot wall smudge texture. */
function createSootTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 88, 6, 64, 66, 58);
  g.addColorStop(0, 'rgba(10, 9, 9, 0.92)');
  g.addColorStop(0.55, 'rgba(20, 18, 18, 0.58)');
  g.addColorStop(1, 'rgba(20, 18, 18, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialGlow(inner: string, mid: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Green circle + white checkmark shown at stairs when a guest reaches safety. */
function createSafeTickTexture(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#36a832';
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(38, 66);
  ctx.lineTo(57, 85);
  ctx.lineTo(92, 46);
  ctx.stroke();
  return finalizeColorTex(c, maxAniso);
}

/** Directional glowing floor route flow texture (green for fire/earthquake, blue for tsunami upward route). */
export function createRouteFlowTexture(tone: 'green' | 'blue' = 'green'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 32);
  ctx.fillStyle = tone === 'blue' ? '#1363a8' : '#338427';
  ctx.fillRect(0, 0, 256, 32);
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  if (tone === 'blue') {
    g.addColorStop(0.0, 'rgba(96, 200, 255, 0.0)');
    g.addColorStop(0.45, 'rgba(96, 200, 255, 0.22)');
    g.addColorStop(0.75, 'rgba(147, 224, 255, 0.94)');
    g.addColorStop(0.92, 'rgba(224, 246, 255, 1.0)');
    g.addColorStop(1.0, 'rgba(96, 200, 255, 0.0)');
  } else {
    g.addColorStop(0.0, 'rgba(130, 245, 108, 0.0)');
    g.addColorStop(0.45, 'rgba(130, 245, 108, 0.15)');
    g.addColorStop(0.75, 'rgba(170, 255, 145, 0.92)');
    g.addColorStop(0.92, 'rgba(230, 255, 218, 1.0)');
    g.addColorStop(1.0, 'rgba(130, 245, 108, 0.0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 3, 256, 26);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createHotelTextures(maxAniso: number): HotelTextures {
  const corridorCarpet = createCorridorCarpetTexture(maxAniso);
  const roomCarpet = createRoomCarpetTexture(maxAniso);
  const wood = createWoodTexture(maxAniso);
  const plaster = createPlasterTexture(maxAniso);
  const exitA = createExitSignTexture('A', maxAniso);
  const exitB = createExitSignTexture('B', maxAniso);
  const smokeCloud = createSmokeTexture();
  const soot = createSootTexture();
  const warmGlow = createRadialGlow('rgba(255, 198, 114, 0.44)', 'rgba(255, 162, 74, 0.16)');
  const moonGlow = createRadialGlow('rgba(148, 186, 232, 0.34)', 'rgba(98, 138, 196, 0.12)');
  const fireGlow = createRadialGlow('rgba(255, 146, 34, 0.85)', 'rgba(214, 72, 16, 0.36)');
  const contactShadow = createRadialGlow('rgba(0, 0, 0, 0.55)', 'rgba(0, 0, 0, 0.22)');
  const safeTick = createSafeTickTexture(maxAniso);

  const all = [
    corridorCarpet,
    roomCarpet,
    wood,
    plaster,
    exitA,
    exitB,
    smokeCloud,
    soot,
    warmGlow,
    moonGlow,
    fireGlow,
    contactShadow,
    safeTick,
  ];

  return {
    corridorCarpet,
    roomCarpet,
    wood,
    plaster,
    exitA,
    exitB,
    smokeCloud,
    soot,
    warmGlow,
    moonGlow,
    fireGlow,
    contactShadow,
    safeTick,
    dispose: () => {
      for (const t of all) t.dispose();
    },
  };
}
