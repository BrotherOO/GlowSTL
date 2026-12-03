import * as THREE from 'three';

export const STANDARD_BED_SIZE = 256; // Standard 256 x 256 x 256 mm 3D print bed

function createBuildPlateTexture(): THREE.CanvasTexture {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Textured PEI dark slate base
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#181d24');
  grad.addColorStop(0.5, '#1d232b');
  grad.addColorStop(1, '#151a20');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine powder-coat micro-grain speckles
  for (let i = 0; i < 24000; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 29431.1234) % 1;
    const px = Math.abs(x) * size;
    const py = Math.abs(y) * size;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(212, 175, 55, 0.04)' : 'rgba(255, 255, 255, 0.025)';
    ctx.fillRect(px, py, 2, 2);
  }

  const mmToPx = (mm: number) => (mm / STANDARD_BED_SIZE) * size;

  // 10 mm minor grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
  ctx.lineWidth = 1.5;
  for (let mm = 0; mm <= STANDARD_BED_SIZE; mm += 10) {
    const p = mmToPx(mm);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // 50 mm major grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2.5;
  for (let mm = 0; mm <= STANDARD_BED_SIZE; mm += 50) {
    const p = mmToPx(mm);
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Center origin crosshair
  const mid = size * 0.5;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(mid - 28, mid);
  ctx.lineTo(mid + 28, mid);
  ctx.moveTo(mid, mid - 28);
  ctx.lineTo(mid, mid + 28);
  ctx.stroke();

  // Outer printable boundary border
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, size - 6, size - 6);

  // Ruler millimeter labels along bottom & left edges
  ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
  ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  for (let mm = 50; mm <= 250; mm += 50) {
    ctx.fillText(`${mm}`, mmToPx(mm), size - 20);
  }
  ctx.textAlign = 'left';
  for (let mm = 50; mm <= 250; mm += 50) {
    ctx.fillText(`${mm}`, 14, size - mmToPx(mm) + 7);
  }

  // Neutral build plate specification label at front-center
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(mid - 230, size - 95, 10, 44);
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.font = '700 30px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('3D PRINT BED · 256 × 256 mm', mid - 208, size - 68);

  ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
  ctx.font = '600 19px Inter, system-ui, sans-serif';
  ctx.fillText('STANDARD PEI BUILD VOLUME  •  Z = 0 FLAT', mid - 208, size - 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a brand-neutral 256 x 256 x 256 mm 3D printer build plate & volume preview group.
 */
export function createPrintBed3D(): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const half = STANDARD_BED_SIZE / 2;

  const plateTex = createBuildPlateTexture();
  disposables.push(plateTex);

  const plateGeo = new THREE.PlaneGeometry(STANDARD_BED_SIZE, STANDARD_BED_SIZE);
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.72,
    metalness: 0.25,
  });
  disposables.push(plateGeo, plateMat);

  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.rotation.x = -Math.PI / 2;
  plateMesh.position.y = -0.15;
  plateMesh.receiveShadow = true;
  group.add(plateMesh);

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#28313e',
    roughness: 0.48,
    metalness: 0.65,
  });
  disposables.push(steelMat);

  const baseBackingGeo = new THREE.BoxGeometry(STANDARD_BED_SIZE + 8, 1.2, STANDARD_BED_SIZE + 8);
  disposables.push(baseBackingGeo);
  const baseBacking = new THREE.Mesh(baseBackingGeo, steelMat);
  baseBacking.position.y = -0.82;
  baseBacking.receiveShadow = true;
  group.add(baseBacking);

  const borderGeo = new THREE.EdgesGeometry(
    new THREE.BoxGeometry(STANDARD_BED_SIZE + 8, 1.2, STANDARD_BED_SIZE + 8)
  );
  const borderMat = new THREE.LineBasicMaterial({
    color: '#64748b',
    transparent: true,
    opacity: 0.55,
  });
  disposables.push(borderGeo, borderMat);
  const borderLines = new THREE.LineSegments(borderGeo, borderMat);
  borderLines.position.y = -0.82;
  group.add(borderLines);

  // Neutral front alignment handle tabs
  const tabGeo = new THREE.BoxGeometry(36, 1.2, 12);
  disposables.push(tabGeo);
  for (const xPos of [-72, 72]) {
    const tab = new THREE.Mesh(tabGeo, steelMat);
    tab.position.set(xPos, -0.82, half + 9);
    group.add(tab);
  }

  // Neutral heated carrier frame underneath
  const carrierGeo = new THREE.BoxGeometry(STANDARD_BED_SIZE + 16, 4, STANDARD_BED_SIZE + 16);
  const carrierMat = new THREE.MeshStandardMaterial({
    color: '#0f141c',
    roughness: 0.75,
    metalness: 0.4,
  });
  disposables.push(carrierGeo, carrierMat);
  const carrier = new THREE.Mesh(carrierGeo, carrierMat);
  carrier.position.y = -3.6;
  group.add(carrier);

  // Subtle 256 x 256 x 256 mm build volume wireframe
  const volGeo = new THREE.EdgesGeometry(
    new THREE.BoxGeometry(STANDARD_BED_SIZE, STANDARD_BED_SIZE, STANDARD_BED_SIZE)
  );
  const volMat = new THREE.LineBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.14,
  });
  disposables.push(volGeo, volMat);
  const volBox = new THREE.LineSegments(volGeo, volMat);
  volBox.position.y = STANDARD_BED_SIZE / 2 - 0.15;
  group.add(volBox);

  return {
    group,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
