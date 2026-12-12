import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  CameraFocusRequest,
  ModularLetterPart,
  PlacementMode,
  SignParams,
  TriangleMesh,
  ViewMode,
} from '../types';
import { createPrintBed3D, STANDARD_BED_SIZE } from './printBed3D';

export interface CustomMarker3D {
  x: number;
  y: number;
  z: number;
  color: string;
}

interface Preview3DProps {
  bodyMesh: TriangleMesh | null;
  coverMesh: TriangleMesh | null;
  modularParts?: ModularLetterPart[];
  focusedPartIndex?: number | null;
  params: SignParams;
  viewMode: ViewMode;
  bodyColor: string;
  coverColor: string;
  ledGlow: boolean;
  isDark: boolean;
  reframeKey?: number;
  cameraRequest?: CameraFocusRequest | null;
  onUserInteract?: (isTargetOffCenter: boolean) => void;
  placementMode?: PlacementMode;
  onSurfacePick?: (pt: { x: number; y: number; z: number }) => void;
  customMarkers?: CustomMarker3D[];
}

const INSPECT_PALETTE = [
  '#2563eb',
  '#0d9488',
  '#7c3aed',
  '#d97706',
  '#e11d48',
  '#0284c7',
];

function cadToWorld(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, z, -y);
}

function toBufferGeometry(mesh: TriangleMesh): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function disposeGroupChildren(group: THREE.Group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    if (child instanceof THREE.Group) {
      disposeGroupChildren(child);
    } else if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material.dispose();
      }
    }
  }
}

export const Preview3D: React.FC<Preview3DProps> = ({
  bodyMesh,
  coverMesh,
  modularParts,
  focusedPartIndex = null,
  params,
  viewMode,
  bodyColor,
  coverColor,
  ledGlow,
  isDark,
  reframeKey = 0,
  cameraRequest = null,
  onUserInteract,
  placementMode = null,
  onSurfacePick,
  customMarkers = [],
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastReframeKeyRef = useRef<number>(-1);
  const lastCameraReqIdRef = useRef<number>(-1);
  const onUserInteractRef = useRef(onUserInteract);
  onUserInteractRef.current = onUserInteract;
  const placementModeRef = useRef<PlacementMode>(placementMode);
  placementModeRef.current = placementMode;
  const onSurfacePickRef = useRef(onSurfacePick);
  onSurfacePickRef.current = onSurfacePick;

  const tweenRef = useRef<{
    active: boolean;
    startMs: number;
    durationMs: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
  }>({
    active: false,
    startMs: 0,
    durationMs: 650,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
  });

  const beaconStateRef = useRef<{
    startMs: number;
    durationMs: number;
    items: {
      holder: THREE.Group;
      outerMat: THREE.MeshBasicMaterial;
      innerMat: THREE.MeshBasicMaterial;
    }[];
  }>({
    startMs: 0,
    durationMs: 2400,
    items: [],
  });

  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    rootGroup: THREE.Group;
    beaconGroup: THREE.Group;
    markerGroup: THREE.Group;
    printBedGroup: THREE.Group;
    studioFloorGroup: THREE.Group;
    shadowMat: THREE.ShadowMaterial;
    ringMat: THREE.LineBasicMaterial;
    hemiLight: THREE.HemisphereLight;
    fillLight: THREE.DirectionalLight;
    underLight: THREE.DirectionalLight;
    ledLight: THREE.PointLight;
    hasFramed: boolean;
  } | null>(null);

  const startCameraGlide = (toTarget: THREE.Vector3, toPos: THREE.Vector3, durationMs = 650) => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    tweenRef.current = {
      active: true,
      startMs: performance.now(),
      durationMs,
      fromPos: ctx.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: ctx.controls.target.clone(),
      toTarget: toTarget.clone(),
    };
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(
      38,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.5,
      4500
    );
    camera.position.set(0, 210, 290);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.screenSpacePanning = true;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.maxPolarAngle = Math.PI * 0.96; // Allow smooth underside inspection of back holes & keyhole mounts
    controls.minDistance = 45;
    controls.maxDistance = 1600;

    const clearBeacons = (grp: THREE.Group) => {
      for (const it of beaconStateRef.current.items) {
        grp.remove(it.holder);
        it.holder.children.forEach((ch) => {
          if (ch instanceof THREE.Mesh) ch.geometry.dispose();
        });
        it.outerMat.dispose();
        it.innerMat.dispose();
      }
      beaconStateRef.current.items = [];
    };

    const onUserControlStart = () => {
      tweenRef.current.active = false;
      if (sceneRef.current) {
        clearBeacons(sceneRef.current.beaconGroup);
      }
      const offCenter = Math.hypot(controls.target.x, controls.target.z) > 5;
      onUserInteractRef.current?.(offCenter);
    };
    const onUserControlEnd = () => {
      onUserInteractRef.current?.(controls.target.length() > 5);
    };
    controls.addEventListener('start', onUserControlStart);
    controls.addEventListener('end', onUserControlEnd);

    // Calm Studio Lighting + underside fill light so back wall features are always well-lit
    const hemiLight = new THREE.HemisphereLight('#ffffff', '#cbd5e1', 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.25);
    keyLight.position.set(160, 310, 210);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 1200;
    keyLight.shadow.radius = 4;
    const d = 320;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#dbeafe', 0.6);
    fillLight.position.set(-190, 140, -160);
    scene.add(fillLight);

    const underLight = new THREE.DirectionalLight('#e2e8f0', 0.78);
    underLight.position.set(30, -260, 100);
    scene.add(underLight);

    const ledLight = new THREE.PointLight('#fef08a', 0, 320);
    ledLight.position.set(0, 24, 0);
    scene.add(ledLight);

    // 1. Minimalist Studio Floor
    const studioFloorGroup = new THREE.Group();
    const shadowGeo = new THREE.PlaneGeometry(1400, 1400);
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.13 });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = -0.08;
    shadowMesh.receiveShadow = true;
    studioFloorGroup.add(shadowMesh);

    const half = STANDARD_BED_SIZE / 2;
    const ringPts = [
      new THREE.Vector3(-half, 0, -half),
      new THREE.Vector3(half, 0, -half),
      new THREE.Vector3(half, 0, half),
      new THREE.Vector3(-half, 0, half),
    ];
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: '#94a3b8',
      transparent: true,
      opacity: 0.18,
    });
    const ringLoop = new THREE.LineLoop(ringGeo, ringMat);
    ringLoop.position.y = -0.05;
    studioFloorGroup.add(ringLoop);
    scene.add(studioFloorGroup);

    // 2. Neutral 256 x 256 mm Textured Build Plate
    const printBed = createPrintBed3D();
    printBed.group.visible = false;
    scene.add(printBed.group);

    // Root group converts CAD Z-up (X, Y, Z) -> Three.js Y-up (X, Z, -Y)
    const rootGroup = new THREE.Group();
    rootGroup.rotation.x = -Math.PI / 2;
    scene.add(rootGroup);

    // Billboarded 3D Focus Beacon group in world space
    const beaconGroup = new THREE.Group();
    scene.add(beaconGroup);

    // Persistent markers for custom cable exits & manual wall tunnels
    const markerGroup = new THREE.Group();
    scene.add(markerGroup);

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onCanvasPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onCanvasPointerUp = (e: PointerEvent) => {
      if (!placementModeRef.current || !onSurfacePickRef.current) return;
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(rootGroup.children, true);
      if (hits.length > 0) {
        const pt = hits[0].point;
        onSurfacePickRef.current({ x: pt.x, y: -pt.z, z: pt.y });
      }
    };

    const onCanvasMouseDown = (e: MouseEvent) => {
      // Suppress Windows browser autoscroll ring so middle-mouse drag pans smoothly
      if (e.button === 1) {
        e.preventDefault();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
    renderer.domElement.addEventListener('pointerup', onCanvasPointerUp);
    renderer.domElement.addEventListener('mousedown', onCanvasMouseDown);

    sceneRef.current = {
      renderer,
      scene,
      camera,
      controls,
      rootGroup,
      beaconGroup,
      markerGroup,
      printBedGroup: printBed.group,
      studioFloorGroup,
      shadowMat,
      ringMat,
      hemiLight,
      fillLight,
      underLight,
      ledLight,
      hasFramed: false,
    };

    const onResize = () => {
      if (!container || !sceneRef.current) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();

      // Smooth camera glide interpolation
      const tw = tweenRef.current;
      if (tw.active) {
        const rawT = Math.min(1, (now - tw.startMs) / tw.durationMs);
        const ease = 1 - Math.pow(1 - rawT, 4); // Smooth quartic ease-out
        camera.position.lerpVectors(tw.fromPos, tw.toPos, ease);
        controls.target.lerpVectors(tw.fromTarget, tw.toTarget, ease);
        if (rawT >= 1) {
          tw.active = false;
        }
      }

      // Animate 3D pulsing focus ring beacons
      const bState = beaconStateRef.current;
      if (bState.items.length > 0) {
        const elapsed = now - bState.startMs;
        if (elapsed >= bState.durationMs) {
          for (const it of bState.items) {
            beaconGroup.remove(it.holder);
            it.holder.children.forEach((ch) => {
              if (ch instanceof THREE.Mesh) ch.geometry.dispose();
            });
            it.outerMat.dispose();
            it.innerMat.dispose();
          }
          bState.items = [];
        } else {
          const lifeFrac = elapsed / bState.durationMs;
          const fadeOut = lifeFrac > 0.7 ? (1 - lifeFrac) / 0.3 : 1;
          const pulse = 0.5 + 0.5 * Math.sin((elapsed / 1000) * Math.PI * 3.4);
          const scale = 0.88 + 0.28 * pulse;
          for (const it of bState.items) {
            it.holder.quaternion.copy(camera.quaternion);
            it.holder.scale.setScalar(scale);
            it.outerMat.opacity = 0.88 * fadeOut;
            it.innerMat.opacity = (0.35 + 0.35 * pulse) * fadeOut;
          }
        }
      }

      for (const ch of markerGroup.children) {
        ch.quaternion.copy(camera.quaternion);
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
      renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp);
      renderer.domElement.removeEventListener('mousedown', onCanvasMouseDown);
      controls.removeEventListener('start', onUserControlStart);
      controls.removeEventListener('end', onUserControlEnd);
      ro.disconnect();
      disposeGroupChildren(rootGroup);
      disposeGroupChildren(beaconGroup);
      disposeGroupChildren(markerGroup);
      shadowGeo.dispose();
      shadowMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      printBed.dispose();
      controls.dispose();
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Sync studio lighting & floor subtle accents with browser Light / Dark mode
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    if (isDark) {
      ctx.hemiLight.color.set('#e2e8f0');
      ctx.hemiLight.groundColor.set('#1e293b');
      ctx.hemiLight.intensity = 0.95;
      ctx.fillLight.color.set('#93c5fd');
      ctx.underLight.intensity = 0.82;
      ctx.shadowMat.opacity = 0.34;
      ctx.ringMat.color.set('#64748b');
      ctx.ringMat.opacity = 0.22;
    } else {
      ctx.hemiLight.color.set('#ffffff');
      ctx.hemiLight.groundColor.set('#cbd5e1');
      ctx.hemiLight.intensity = 1.15;
      ctx.fillLight.color.set('#e0f2fe');
      ctx.underLight.intensity = 0.72;
      ctx.shadowMat.opacity = 0.11;
      ctx.ringMat.color.set('#64748b');
      ctx.ringMat.opacity = 0.14;
    }
  }, [isDark]);

  // Execute contextual camera glide & spawn pulsing 3D focus beacons when cameraRequest arrives
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx || !cameraRequest) return;
    if (lastCameraReqIdRef.current === cameraRequest.id) return;
    lastCameraReqIdRef.current = cameraRequest.id;

    const [tx, ty, tz] = cameraRequest.target;
    const [ox, oy, oz] = cameraRequest.worldOffset;
    const worldTarget = cadToWorld(tx, ty, tz);
    const worldPos = worldTarget.clone().add(new THREE.Vector3(ox, oy, oz));
    startCameraGlide(worldTarget, worldPos, 660);

    // Clear previous beacons
    for (const it of beaconStateRef.current.items) {
      ctx.beaconGroup.remove(it.holder);
      it.holder.children.forEach((ch) => {
        if (ch instanceof THREE.Mesh) ch.geometry.dispose();
      });
      it.outerMat.dispose();
      it.innerMat.dispose();
    }
    beaconStateRef.current.items = [];

    if (cameraRequest.highlightPoints && cameraRequest.highlightPoints.length > 0) {
      const items: typeof beaconStateRef.current.items = [];
      for (const [hx, hy, hz] of cameraRequest.highlightPoints) {
        const holder = new THREE.Group();
        holder.position.copy(cadToWorld(hx, hy, hz));

        const outerGeo = new THREE.RingGeometry(6.5, 8.6, 48);
        const outerMat = new THREE.MeshBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthTest: false,
        });
        const outerRing = new THREE.Mesh(outerGeo, outerMat);
        outerRing.renderOrder = 999;

        const innerGeo = new THREE.CircleGeometry(3.0, 32);
        const innerMat = new THREE.MeshBasicMaterial({
          color: '#fef08a',
          transparent: true,
          opacity: 0.5,
          side: THREE.DoubleSide,
          depthTest: false,
        });
        const innerDisc = new THREE.Mesh(innerGeo, innerMat);
        innerDisc.renderOrder = 998;

        holder.add(innerDisc);
        holder.add(outerRing);
        ctx.beaconGroup.add(holder);
        items.push({ holder, outerMat, innerMat });
      }
      beaconStateRef.current = {
        startMs: performance.now(),
        durationMs: 1850,
        items,
      };
    }
  }, [cameraRequest]);

  // Update geometries, materials, and overview framing whenever meshes/viewMode/colors change
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    const { rootGroup, ledLight, printBedGroup, studioFloorGroup } = ctx;
    disposeGroupChildren(rootGroup);

    const showDetailedBed = viewMode === 'printBed';
    printBedGroup.visible = showDetailedBed;
    studioFloorGroup.visible = !showDetailedBed;

    const focusedPart =
      modularParts && focusedPartIndex !== null
        ? modularParts.find((p) => p.index === focusedPartIndex) ?? null
        : null;

    if (viewMode === 'printBed' && focusedPart !== null) {
      const targetPart = focusedPart;
      const bMesh = targetPart.bodyMeshCentered;
      const cMesh = targetPart.coverMeshCentered;
      const bodyW = bMesh.bounds.maxX - bMesh.bounds.minX;
      const coverW = cMesh.bounds.maxX - cMesh.bounds.minX;

      if (bMesh.triangleCount > 0) {
        const bodyMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bodyColor),
          roughness: 0.46,
          metalness: 0.06,
        });
        const m = new THREE.Mesh(toBufferGeometry(bMesh), bodyMat);
        m.castShadow = true;
        m.receiveShadow = true;
        if (cMesh.triangleCount > 0 && bodyW + coverW + 14 <= 256) {
          m.position.x = -(coverW * 0.5 + 7);
        }
        rootGroup.add(m);
      }

      if (cMesh.triangleCount > 0) {
        const coverMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(coverColor),
          roughness: 0.32,
          metalness: 0.02,
        });
        const mc = new THREE.Mesh(toBufferGeometry(cMesh), coverMat);
        mc.castShadow = true;
        mc.receiveShadow = true;
        if (bMesh.triangleCount > 0 && bodyW + coverW + 14 <= 256) {
          mc.position.x = bodyW * 0.5 + 7;
        } else if (bMesh.triangleCount > 0) {
          mc.position.y = -(targetPart.partBoundsMm.h * 0.5 + 12);
        }
        rootGroup.add(mc);
      }
      ledLight.intensity = 0;
    } else if (
      modularParts &&
      modularParts.length > 0 &&
      (viewMode === 'inspect' || focusedPart !== null)
    ) {
      modularParts.forEach((part, idx) => {
        if (part.bodyMeshWorld.triangleCount === 0) return;
        const isDimmed = focusedPart !== null && part.index !== focusedPart.index;
        const partColor =
          viewMode === 'inspect'
            ? INSPECT_PALETTE[idx % INSPECT_PALETTE.length]
            : bodyColor;

        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(partColor),
          roughness: 0.44,
          metalness: 0.06,
          transparent: isDimmed,
          opacity: isDimmed ? 0.22 : 1.0,
        });
        const m = new THREE.Mesh(toBufferGeometry(part.bodyMeshWorld), mat);
        m.castShadow = !isDimmed;
        m.receiveShadow = true;
        rootGroup.add(m);

        if (viewMode !== 'inspect' && viewMode !== 'bodyOnly' && part.coverMeshWorld.triangleCount > 0) {
          const baseZ = part.coverMeshWorld.bounds.minZ;
          const cMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(coverColor),
            roughness: 0.32,
            metalness: 0.02,
            emissive: ledGlow ? new THREE.Color('#fef08a') : new THREE.Color('#000000'),
            emissiveIntensity: ledGlow ? (isDark ? 0.55 : 0.4) : 0,
            transparent: isDimmed,
            opacity: isDimmed ? 0.18 : 1.0,
          });
          const cm = new THREE.Mesh(toBufferGeometry(part.coverMeshWorld), cMat);
          cm.position.z =
            viewMode === 'exploded'
              ? params.totalHeightMm + 34 - baseZ
              : params.ledgeHeightMm - baseZ;
          rootGroup.add(cm);
        }
      });

      ledLight.intensity = viewMode === 'inspect' ? 0 : ledGlow ? (isDark ? 1.6 : 1.0) : 0;
    } else {
      const showCovers = viewMode !== 'bodyOnly' && viewMode !== 'inspect';
      const showBodies = viewMode !== 'coverOnly';

      ledLight.intensity = ledGlow && showCovers && showBodies ? (isDark ? 1.8 : 1.1) : 0;

      let bodyThree: THREE.Mesh | null = null;
      if (bodyMesh && bodyMesh.triangleCount > 0 && showBodies) {
        const bodyMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(bodyColor),
          roughness: 0.46,
          metalness: 0.06,
        });
        bodyThree = new THREE.Mesh(toBufferGeometry(bodyMesh), bodyMat);
        bodyThree.castShadow = true;
        bodyThree.receiveShadow = true;
        rootGroup.add(bodyThree);
      }

      if (coverMesh && coverMesh.triangleCount > 0 && showCovers) {
        const coverMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(coverColor),
          roughness: 0.32,
          metalness: 0.02,
          emissive: ledGlow ? new THREE.Color('#fef08a') : new THREE.Color('#000000'),
          emissiveIntensity: ledGlow ? (isDark ? 0.58 : 0.42) : 0,
        });
        const m = new THREE.Mesh(toBufferGeometry(coverMesh), coverMat);
        m.castShadow = true;
        m.receiveShadow = true;

        const baseZ = coverMesh.bounds.minZ;
        if (viewMode === 'assembled') {
          m.position.z = params.ledgeHeightMm - baseZ;
        } else if (viewMode === 'exploded') {
          m.position.z = params.totalHeightMm + 34 - baseZ;
        } else if (viewMode === 'printBed') {
          m.position.z = -baseZ;
          if (bodyMesh && bodyMesh.triangleCount > 0 && bodyThree) {
            const bodyW = bodyMesh.bounds.maxX - bodyMesh.bounds.minX;
            const coverW = coverMesh.bounds.maxX - coverMesh.bounds.minX;
            const bodyH = bodyMesh.bounds.maxY - bodyMesh.bounds.minY;
            const coverH = coverMesh.bounds.maxY - coverMesh.bounds.minY;
            if (bodyW + coverW + 12 <= 256 || bodyH + coverH + 12 > 256) {
              bodyThree.position.x = -(coverW * 0.5 + 6);
              m.position.x = bodyW * 0.5 + 6;
            } else {
              bodyThree.position.y = coverH * 0.5 + 6;
              m.position.y = -(bodyH * 0.5 + 6);
            }
          }
        } else if (viewMode === 'coverOnly') {
          m.position.z = -baseZ;
        }

        rootGroup.add(m);
      }
    }

    const forceReframe = lastReframeKeyRef.current !== reframeKey;
    if ((!ctx.hasFramed || forceReframe) && (bodyMesh || coverMesh)) {
      if (forceReframe) {
        for (const it of beaconStateRef.current.items) {
          ctx.beaconGroup.remove(it.holder);
          it.holder.children.forEach((ch) => {
            if (ch instanceof THREE.Mesh) ch.geometry.dispose();
          });
          it.outerMat.dispose();
          it.innerMat.dispose();
        }
        beaconStateRef.current.items = [];
      }
      const refMesh =
        viewMode === 'printBed' && focusedPart !== null
          ? focusedPart.bodyMeshCentered
          : bodyMesh && bodyMesh.triangleCount > 0
            ? bodyMesh
            : coverMesh;

      if (refMesh && refMesh.triangleCount > 0) {
        const w = refMesh.bounds.maxX - refMesh.bounds.minX;
        const h = refMesh.bounds.maxY - refMesh.bounds.minY;
        const extraSpan = viewMode === 'printBed' ? 1.55 : 0.95;
        const span = Math.max(w * extraSpan, h * extraSpan, 175);
        const targetY =
          viewMode === 'exploded' ? params.totalHeightMm * 0.72 : params.totalHeightMm * 0.32;
        const nextTarget = new THREE.Vector3(0, targetY, 0);
        const nextPos = new THREE.Vector3(0, span * 0.72, span * 1.12);

        if (!ctx.hasFramed) {
          ctx.camera.position.copy(nextPos);
          ctx.controls.target.copy(nextTarget);
          ctx.controls.update();
        } else {
          startCameraGlide(nextTarget, nextPos, 620);
        }

        ctx.hasFramed = true;
        lastReframeKeyRef.current = reframeKey;
      }
    }
  }, [
    bodyMesh,
    coverMesh,
    modularParts,
    focusedPartIndex,
    params,
    viewMode,
    bodyColor,
    coverColor,
    ledGlow,
    isDark,
    reframeKey,
  ]);

  // Render persistent 3D markers for custom placed exits & tunnels
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    disposeGroupChildren(ctx.markerGroup);
    for (const marker of customMarkers) {
      const holder = new THREE.Group();
      holder.position.copy(cadToWorld(marker.x, marker.y, marker.z));

      const ringGeo = new THREE.RingGeometry(4.2, 5.8, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: marker.color,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.renderOrder = 990;

      const dotGeo = new THREE.CircleGeometry(1.8, 24);
      const dotMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.renderOrder = 989;

      holder.add(dot);
      holder.add(ring);
      ctx.markerGroup.add(holder);
    }
  }, [customMarkers]);

  return (
    <div
      ref={containerRef}
      className={`preview-3d-canvas ${placementMode ? 'is-picking' : ''}`}
    />
  );
};
