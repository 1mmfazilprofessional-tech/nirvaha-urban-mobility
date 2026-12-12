import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Eye, Layers, Video } from 'lucide-react';
import { VehicleModelFactory, type VehicleRig } from '../three/vehicleModels';
import type { SimulationSnapshot, WeatherCondition } from '../types';

export type CameraPreset = 'elevated' | 'topdown' | 'intersection' | 'follow' | 'corridor';

interface City3DViewportProps {
  snapshot: SimulationSnapshot;
  selectedIntersectionId: string;
  onSelectIntersection: (id: string) => void;
  showHeatmap: boolean;
  onSwitchTo2D?: () => void;
}

interface VehAnimState {
  rig: VehicleRig;
  x: number;
  z: number;
  heading: number;
  targetX: number;
  targetZ: number;
  targetHeading: number;
  speed: number;
  stopped: boolean;
  label: string;
}

interface SignalHeadRig {
  throughMat: THREE.MeshStandardMaterial;
  leftMat: THREE.MeshStandardMaterial;
  pedPlateMat: THREE.MeshBasicMaterial;
}

interface PedWalkerRig {
  group: THREE.Group;
  x0: number;
  z0: number;
  dx: number;
  dz: number;
  phaseOffset: number;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function isSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b2230';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle deterministic mineral aggregate speckle
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 24 + Math.floor(rand() * 26);
    ctx.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function wrapAngleDiff(current: number, target: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function signalLampHex(color: 'RED' | 'YELLOW' | 'GREEN'): number {
  if (color === 'GREEN') return 0x22c55e;
  if (color === 'YELLOW') return 0xf59e0b;
  return 0xef4444;
}

export const City3DViewport: React.FC<City3DViewportProps> = ({
  snapshot,
  selectedIntersectionId,
  onSelectIntersection,
  showHeatmap,
  onSwitchTo2D,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const snapshotRef = useRef<SimulationSnapshot>(snapshot);
  const selectedIdRef = useRef<string>(selectedIntersectionId);
  const showHeatmapRef = useRef<boolean>(showHeatmap);
  const presetRef = useRef<CameraPreset>('elevated');
  const transitionActiveRef = useRef<boolean>(true);
  const onSelectRef = useRef(onSelectIntersection);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('elevated');
  const [dockOpen, setDockOpen] = useState<boolean>(true);
  const [inspectedVehicle, setInspectedVehicle] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState<boolean>(false);

  snapshotRef.current = snapshot;
  selectedIdRef.current = selectedIntersectionId;
  showHeatmapRef.current = showHeatmap;
  onSelectRef.current = onSelectIntersection;

  const selectPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    presetRef.current = preset;
    transitionActiveRef.current = true;
  };

  // Structural key so the road geometry rebuilds only when topology/lanes/traffic_side/cycle_lanes change
  const networkKey = `${snapshot.geography.topology}|${snapshot.geography.traffic_side}|${snapshot.geography.lanes_per_direction}|${snapshot.geography.has_cycle_lanes}|${snapshot.intersections.map((i) => `${i.id}:${i.x},${i.y}`).join(';')}`;
  const rebuildRoadRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (rebuildRoadRef.current) {
      rebuildRoadRef.current();
    }
  }, [networkKey]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftGl = isSoftwareWebGL();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(420, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const domEl = renderer.domElement;
    domEl.style.display = 'block';
    domEl.style.width = '100%';
    domEl.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(domEl);

    const handleLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleRestored = () => {
      setContextLost(false);
    };
    domEl.addEventListener('webglcontextlost', handleLost);
    domEl.addEventListener('webglcontextrestored', handleRestored);

    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x0b1220);
    scene.background = skyColor;
    const fog = new THREE.FogExp2(0x0b1220, 0.0011);
    scene.fog = fog;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(46, width / height, 1.0, 2200);
    camera.position.set(0, 230, 310);

    const controls = new OrbitControls(camera, domEl);
    controls.enableDamping = !isSoftGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.465;
    controls.minDistance = 24;
    controls.maxDistance = 780;
    controls.target.set(0, 0, 15);
    controls.addEventListener('start', () => {
      if (presetRef.current !== 'follow') {
        transitionActiveRef.current = false;
      }
    });

    // Studio warm-key / cool-hemisphere lighting rig
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.75);
    sunLight.position.set(220, 340, 190);
    sunLight.castShadow = !isSoftGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    const d = 390;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 950;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.55);
    rimLight.position.set(-260, 140, -240);
    scene.add(rimLight);

    // Extended natural horizon ground plane
    const groundGeo = new THREE.PlaneGeometry(2400, 2400);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x0f1726,
      roughness: 0.94,
      metalness: 0.04,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.y = -0.04;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const asphaltTex = createAsphaltTexture(renderer.capabilities.getMaxAnisotropy());
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.85,
      metalness: 0.08,
    });
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.88,
      metalness: 0.06,
    });
    const cycleLaneMat = new THREE.MeshStandardMaterial({
      color: 0x0f5132,
      roughness: 0.78,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const yellowLineMat = new THREE.MeshBasicMaterial({
      color: 0xeab308,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const whiteLineMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.35, metalness: 0.82 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.4 });
    const buildingBodyMat = new THREE.MeshPhysicalMaterial({ color: 0x9fc8dc, roughness: 0.24, metalness: 0.52, clearcoat: 0.95, clearcoatRoughness: 0.08, envMapIntensity: 1.35 });
    const buildingGlassMat = new THREE.MeshStandardMaterial({ color: 0x28465c, roughness: 0.2, metalness: 0.48, emissive: 0x0b1723, emissiveIntensity: 0.18 });
    const buildingFrameMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.48, metalness: 0.58 });
    const buildingPodiumMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82, metalness: 0.12 });
    const buildingRoofMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86, metalness: 0.18 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.92 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.02 });

    const staticCityGroup = new THREE.Group();
    scene.add(staticCityGroup);

    const dynamicOverlayGroup = new THREE.Group();
    scene.add(dynamicOverlayGroup);

    const vehicleFactory = new VehicleModelFactory();
    const vehicleRigs = new Map<string, VehAnimState>();
    const intersectionSignals = new Map<string, Record<'N' | 'E' | 'S' | 'W', SignalHeadRig>>();
    const intersectionRings = new Map<string, THREE.Mesh>();
    const intersectionHitboxes: THREE.Mesh[] = [];
    const pedWalkersByInstDir = new Map<string, PedWalkerRig[]>();
    const heatmapMeshes = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();
    const incidentMarkers = new Map<string, THREE.Group>();
    const corridorMeshes: THREE.Mesh[] = [];

    const disposableStaticGeos: THREE.BufferGeometry[] = [];
    const disposableStaticMats: THREE.Material[] = [];

    const buildCityEnvironment = () => {
      // Clear previous static city children
      while (staticCityGroup.children.length > 0) {
        staticCityGroup.remove(staticCityGroup.children[0]);
      }
      while (dynamicOverlayGroup.children.length > 0) {
        dynamicOverlayGroup.remove(dynamicOverlayGroup.children[0]);
      }
      for (const g of disposableStaticGeos) g.dispose();
      for (const m of disposableStaticMats) m.dispose();
      disposableStaticGeos.length = 0;
      disposableStaticMats.length = 0;
      intersectionSignals.clear();
      intersectionRings.clear();
      intersectionHitboxes.length = 0;
      pedWalkersByInstDir.clear();
      heatmapMeshes.clear();
      incidentMarkers.clear();
      corridorMeshes.length = 0;

      const snap = snapshotRef.current;
      const lanes = snap.geography.lanes_per_direction;
      const side = snap.geography.traffic_side;
      const hasCycle = snap.geography.has_cycle_lanes;
      const roadHalf = lanes * 3.6 + 1.4;
      const roadFull = roadHalf * 2;
      const sidewalkSpan = roadFull + 7.0;

      const uniqueXs = Array.from(new Set(snap.intersections.map((i) => i.x)));
      const uniqueYs = Array.from(new Set(snap.intersections.map((i) => i.y)));

      // Horizontal & vertical sidewalk aprons + asphalt corridors
      for (const ry of uniqueYs) {
        const z = ry - 350;
        const swGeo = new THREE.BoxGeometry(720, 0.08, sidewalkSpan);
        disposableStaticGeos.push(swGeo);
        const sw = new THREE.Mesh(swGeo, sidewalkMat);
        sw.position.set(0, 0.02, z);
        sw.receiveShadow = true;
        staticCityGroup.add(sw);

        const rdGeo = new THREE.BoxGeometry(720, 0.12, roadFull);
        disposableStaticGeos.push(rdGeo);
        const rd = new THREE.Mesh(rdGeo, roadMat);
        rd.position.set(0, 0.04, z);
        rd.receiveShadow = true;
        staticCityGroup.add(rd);

        // Median yellow line
        const medGeo = new THREE.PlaneGeometry(720, 0.36);
        medGeo.rotateX(-Math.PI / 2);
        disposableStaticGeos.push(medGeo);
        const med = new THREE.Mesh(medGeo, yellowLineMat);
        med.position.set(0, 0.11, z);
        staticCityGroup.add(med);

        // Dashed lane dividers
        for (let l = 1; l < lanes; l++) {
          const offset = l * 3.6;
          for (const sgn of [-1, 1]) {
            for (let mx = -340; mx <= 340; mx += 12) {
              const dGeo = new THREE.PlaneGeometry(5.5, 0.2);
              dGeo.rotateX(-Math.PI / 2);
              disposableStaticGeos.push(dGeo);
              const dMesh = new THREE.Mesh(dGeo, whiteLineMat);
              dMesh.position.set(mx, 0.11, z + sgn * offset);
              staticCityGroup.add(dMesh);
            }
          }
        }

        if (hasCycle) {
          for (const sgn of [-1, 1]) {
            const cGeo = new THREE.PlaneGeometry(720, 1.3);
            cGeo.rotateX(-Math.PI / 2);
            disposableStaticGeos.push(cGeo);
            const cMesh = new THREE.Mesh(cGeo, cycleLaneMat);
            cMesh.position.set(0, 0.105, z + sgn * (roadHalf - 0.75));
            staticCityGroup.add(cMesh);
          }
        }
      }

      for (const rx of uniqueXs) {
        const x = rx - 350;
        const swGeo = new THREE.BoxGeometry(sidewalkSpan, 0.08, 720);
        disposableStaticGeos.push(swGeo);
        const sw = new THREE.Mesh(swGeo, sidewalkMat);
        sw.position.set(x, 0.02, 0);
        sw.receiveShadow = true;
        staticCityGroup.add(sw);

        const rdGeo = new THREE.BoxGeometry(roadFull, 0.125, 720);
        disposableStaticGeos.push(rdGeo);
        const rd = new THREE.Mesh(rdGeo, roadMat);
        rd.position.set(x, 0.042, 0);
        rd.receiveShadow = true;
        staticCityGroup.add(rd);

        const medGeo = new THREE.PlaneGeometry(0.36, 720);
        medGeo.rotateX(-Math.PI / 2);
        disposableStaticGeos.push(medGeo);
        const med = new THREE.Mesh(medGeo, yellowLineMat);
        med.position.set(x, 0.112, 0);
        staticCityGroup.add(med);

        for (let l = 1; l < lanes; l++) {
          const offset = l * 3.6;
          for (const sgn of [-1, 1]) {
            for (let mz = -340; mz <= 340; mz += 12) {
              const dGeo = new THREE.PlaneGeometry(0.2, 5.5);
              dGeo.rotateX(-Math.PI / 2);
              disposableStaticGeos.push(dGeo);
              const dMesh = new THREE.Mesh(dGeo, whiteLineMat);
              dMesh.position.set(x + sgn * offset, 0.112, mz);
              staticCityGroup.add(dMesh);
            }
          }
        }
      }

      // Intersections: boxes, zebra crosswalks, cantilevered signal masts, raycast proxies & walkers
      for (const inst of snap.intersections) {
        const ix = inst.x - 350;
        const iz = inst.y - 350;
        const bh = inst.box_half_size || 18;

        const boxGeo = new THREE.BoxGeometry(bh * 2, 0.13, bh * 2);
        disposableStaticGeos.push(boxGeo);
        const boxMesh = new THREE.Mesh(boxGeo, roadMat);
        boxMesh.position.set(ix, 0.045, iz);
        boxMesh.receiveShadow = true;
        staticCityGroup.add(boxMesh);

        // Selection / Emergency highlight ring
        const ringGeo = new THREE.RingGeometry(bh + 1.5, bh + 3.2, 4);
        ringGeo.rotateZ(Math.PI / 4);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.75,
          side: THREE.DoubleSide,
        });
        disposableStaticGeos.push(ringGeo);
        disposableStaticMats.push(ringMat);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(ix, 0.16, iz);
        staticCityGroup.add(ring);
        intersectionRings.set(inst.id, ring);

        // Layer-1 clickable proxy cylinder
        const hitGeo = new THREE.CylinderGeometry(bh + 5, bh + 5, 12, 12);
        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        disposableStaticGeos.push(hitGeo);
        disposableStaticMats.push(hitMat);
        const hitMesh = new THREE.Mesh(hitGeo, hitMat);
        hitMesh.position.set(ix, 4, iz);
        hitMesh.layers.set(1);
        hitMesh.userData.intersectionId = inst.id;
        staticCityGroup.add(hitMesh);
        intersectionHitboxes.push(hitMesh);

        const sigMap = {} as Record<'N' | 'E' | 'S' | 'W', SignalHeadRig>;
        const dirs: Array<'N' | 'E' | 'S' | 'W'> = ['N', 'E', 'S', 'W'];

        for (const d of dirs) {
          // Crosswalk plate & zebra stripes
          const pedPlateMat = new THREE.MeshBasicMaterial({
            color: 0x94a3b8,
            transparent: true,
            opacity: 0.35,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          disposableStaticMats.push(pedPlateMat);

          const stripeGeo = new THREE.PlaneGeometry(1.1, 3.0);
          stripeGeo.rotateX(-Math.PI / 2);
          disposableStaticGeos.push(stripeGeo);

          for (let s = -2; s <= 2; s++) {
            const stripe = new THREE.Mesh(stripeGeo, pedPlateMat);
            const off = s * 2.7;
            if (d === 'N') {
              stripe.position.set(ix + off, 0.125, iz - (bh + 2.0));
            } else if (d === 'S') {
              stripe.position.set(ix + off, 0.125, iz + (bh + 2.0));
            } else if (d === 'W') {
              stripe.rotation.y = Math.PI / 2;
              stripe.position.set(ix - (bh + 2.0), 0.125, iz + off);
            } else {
              stripe.rotation.y = Math.PI / 2;
              stripe.position.set(ix + (bh + 2.0), 0.125, iz + off);
            }
            staticCityGroup.add(stripe);
          }

          // Two animated pedestrians per crosswalk
          const walkers: PedWalkerRig[] = [];
          for (let w = 0; w < 2; w++) {
            const pGroup = vehicleFactory.createPedestrian(w === 0 ? 0x38bdf8 : 0xf59e0b);
            pGroup.visible = false;
            dynamicOverlayGroup.add(pGroup);
            const span = roadFull + 3;
            let x0 = ix;
            let z0 = iz;
            let dx = 0;
            let dz = 0;
            if (d === 'N') {
              x0 = ix - span * 0.5;
              z0 = iz - (bh + 2.0);
              dx = span;
            } else if (d === 'S') {
              x0 = ix + span * 0.5;
              z0 = iz + (bh + 2.0);
              dx = -span;
            } else if (d === 'W') {
              x0 = ix - (bh + 2.0);
              z0 = iz - span * 0.5;
              dz = span;
            } else {
              x0 = ix + (bh + 2.0);
              z0 = iz + span * 0.5;
              dz = -span;
            }
            walkers.push({ group: pGroup, x0, z0, dx, dz, phaseOffset: w * 0.5 });
          }
          pedWalkersByInstDir.set(`${inst.id}:${d}`, walkers);

          // Cantilevered Traffic Signal Mast on approaching curb
          const sideSign = side === 'RHT' ? 1 : -1;
          let poleX = ix;
          let poleZ = iz;
          let armRotY = 0;
          const curbOffset = roadHalf + 2.2;
          const stopDist = bh + 3.2;

          if (d === 'N') {
            poleX = ix - sideSign * curbOffset;
            poleZ = iz - stopDist;
            armRotY = side === 'RHT' ? 0 : Math.PI;
          } else if (d === 'S') {
            poleX = ix + sideSign * curbOffset;
            poleZ = iz + stopDist;
            armRotY = side === 'RHT' ? Math.PI : 0;
          } else if (d === 'W') {
            poleX = ix - stopDist;
            poleZ = iz + sideSign * curbOffset;
            armRotY = side === 'RHT' ? Math.PI / 2 : -Math.PI / 2;
          } else {
            poleX = ix + stopDist;
            poleZ = iz - sideSign * curbOffset;
            armRotY = side === 'RHT' ? -Math.PI / 2 : Math.PI / 2;
          }

          const mast = new THREE.Group();
          mast.position.set(poleX, 0, poleZ);
          mast.rotation.y = armRotY;

          const postGeo = new THREE.CylinderGeometry(0.18, 0.24, 7.2, 8);
          disposableStaticGeos.push(postGeo);
          const post = new THREE.Mesh(postGeo, poleMat);
          post.position.y = 3.6;
          post.castShadow = !isSoftGl;
          mast.add(post);

          const armLen = roadHalf * 0.72 + 2.2;
          const armGeo = new THREE.CylinderGeometry(0.11, 0.14, armLen, 8);
          armGeo.rotateZ(Math.PI / 2);
          disposableStaticGeos.push(armGeo);
          const arm = new THREE.Mesh(armGeo, poleMat);
          arm.position.set(armLen * 0.5, 6.9, 0);
          mast.add(arm);

          const hGeo = new THREE.BoxGeometry(2.8, 1.15, 0.75);
          disposableStaticGeos.push(hGeo);
          const housing = new THREE.Mesh(hGeo, housingMat);
          housing.position.set(armLen * 0.78, 6.45, 0);
          mast.add(housing);

          const throughMat = new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xef4444,
            emissiveIntensity: 2.0,
            roughness: 0.2,
          });
          const leftMat = new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xef4444,
            emissiveIntensity: 2.0,
            roughness: 0.2,
          });
          disposableStaticMats.push(throughMat, leftMat);

          const lampGeo = new THREE.SphereGeometry(0.36, 10, 10);
          disposableStaticGeos.push(lampGeo);

          for (const zDir of [-0.38, 0.38]) {
            const tLamp = new THREE.Mesh(lampGeo, throughMat);
            tLamp.position.set(armLen * 0.78 + 0.55, 6.45, zDir);
            mast.add(tLamp);

            const lLamp = new THREE.Mesh(lampGeo, leftMat);
            lLamp.position.set(armLen * 0.78 - 0.55, 6.45, zDir);
            mast.add(lLamp);
          }

          staticCityGroup.add(mast);
          sigMap[d] = { throughMat, leftMat, pedPlateMat };
        }

        intersectionSignals.set(inst.id, sigMap);
      }

      // Prebuild Heatmap Strips + Incident Hazard Markers for each Link
      for (const link of snap.links) {
        const [sx, sy] = link.start_pos;
        const [ex, ey] = link.end_pos;
        const dx = ex - sx;
        const dy = ey - sy;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const nx = side === 'LHT' ? uy : -uy;
        const ny = side === 'LHT' ? -ux : ux;
        const midOff = (lanes * 3.6) * 0.5;
        const cx = (sx + ex) * 0.5 + nx * midOff - 350;
        const cz = (sy + ey) * 0.5 + ny * midOff - 350;

        const hGeo = new THREE.PlaneGeometry(len, Math.max(2.6, lanes * 3.1));
        hGeo.rotateX(-Math.PI / 2);
        const hMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
        });
        disposableStaticGeos.push(hGeo);
        disposableStaticMats.push(hMat);
        const hMesh = new THREE.Mesh(hGeo, hMat);
        hMesh.position.set(cx, 0.145, cz);
        hMesh.rotation.y = -Math.atan2(uy, ux);
        hMesh.visible = false;
        dynamicOverlayGroup.add(hMesh);
        heatmapMeshes.set(link.id, { mesh: hMesh, mat: hMat });
      }

      // Procedural contemporary city architecture: varied towers, podiums, glazing, fins and roof plant.
      const buildingPositions: Array<{ x: number; z: number; w: number; h: number; d: number; tone: number; style: number }> = [];
      const treePositions: Array<{ x: number; z: number; scale: number }> = [];

      const nearRoad = (wx: number, wz: number, margin: number) => {
        const px = wx + 350;
        const pz = wz + 350;
        for (const rx of uniqueXs) {
          if (Math.abs(px - rx) < roadHalf + margin) return true;
        }
        for (const ry of uniqueYs) {
          if (Math.abs(pz - ry) < roadHalf + margin) return true;
        }
        return false;
      };

      let bSeed = 9001;
      const bRand = () => {
        bSeed = (bSeed * 48271) % 2147483647;
        return (bSeed - 1) / 2147483646;
      };

      for (let gx = -325; gx <= 325; gx += 46) {
        for (let gz = -325; gz <= 325; gz += 46) {
          if (nearRoad(gx, gz, 22)) {
            if (!nearRoad(gx, gz, 8) && bRand() > 0.35) {
              treePositions.push({ x: gx + (bRand() - 0.5) * 6, z: gz + (bRand() - 0.5) * 6, scale: 0.85 + bRand() * 0.3 });
            }
            continue;
          }
          const w = 23 + bRand() * 13;
          const d = 23 + bRand() * 13;
          const style = Math.floor(bRand() * 4);
          const h = style === 0 ? 30 + bRand() * 34 : style === 1 ? 18 + bRand() * 22 : style === 2 ? 14 + bRand() * 16 : 24 + bRand() * 30;
          buildingPositions.push({ x: gx, z: gz, w, h, d, tone: bRand(), style });
        }
      }

      if (buildingPositions.length > 0) {
        const bodyGeo = new RoundedBoxGeometry(1, 1, 1, 3, 0.035);
        const podiumGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.025);
        const roofGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.025);
        const windowGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.025);
        const finGeo = new THREE.BoxGeometry(1, 1, 1);
        const ledgeGeo = new THREE.BoxGeometry(1, 1, 1);
        const roofUnitGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.04);
        disposableStaticGeos.push(bodyGeo, podiumGeo, roofGeo, windowGeo, finGeo, ledgeGeo, roofUnitGeo);

        const bodies = new THREE.InstancedMesh(bodyGeo, buildingBodyMat, buildingPositions.length);
        const podiums = new THREE.InstancedMesh(podiumGeo, buildingPodiumMat, buildingPositions.length);
        const roofCaps = new THREE.InstancedMesh(roofGeo, buildingFrameMat, buildingPositions.length);
        const windowTransforms: THREE.Matrix4[] = [];
        const finTransforms: THREE.Matrix4[] = [];
        const ledgeTransforms: THREE.Matrix4[] = [];
        const roofUnitTransforms: THREE.Matrix4[] = [];

        buildingPositions.forEach((b, i) => {
          const { x, z, w, h, d, tone, style } = b;
          const floors = Math.max(3, Math.floor(h / (style === 1 ? 3.15 : 3.45)));
          const hue = style === 1 ? 0.09 : style === 2 ? 0.035 : style === 3 ? 0.56 : 0.58;
          const saturation = style === 3 ? 0.22 : 0.12 + tone * 0.12;
          _color.setHSL(hue, saturation, 0.38 + tone * 0.12);
          _dummy.position.set(x, h * 0.5, z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(w, h, d);
          _dummy.updateMatrix();
          bodies.setMatrixAt(i, _dummy.matrix);
          bodies.setColorAt(i, _color);

          _dummy.position.set(x, 0.9, z);
          _dummy.scale.set(w * 1.055, 1.8, d * 1.055);
          _dummy.updateMatrix();
          podiums.setMatrixAt(i, _dummy.matrix);

          _dummy.position.set(x, h + 0.34, z);
          _dummy.scale.set(w * 0.94, 0.68, d * 0.94);
          _dummy.updateMatrix();
          roofCaps.setMatrixAt(i, _dummy.matrix);

          const colsFront = Math.max(3, Math.floor(w / 4.1));
          const colsSide = Math.max(3, Math.floor(d / 4.1));
          for (let floor = 0; floor < floors; floor++) {
            const wy = 2.45 + floor * (h / floors);
            if (wy > h - 1.7) continue;
            for (let col = 0; col < colsFront; col++) {
              const px = x - w * 0.5 + (col + 0.5) * (w / colsFront);
              for (const face of [-1, 1]) {
                _dummy.position.set(px, wy, z + face * (d * 0.5 + 0.055));
                _dummy.rotation.set(0, 0, 0);
                _dummy.scale.set(Math.min(2.25, w / colsFront * 0.7), 1.55, 0.12);
                _dummy.updateMatrix();
                windowTransforms.push(_dummy.matrix.clone());
              }
            }
            for (let col = 0; col < colsSide; col++) {
              const pz = z - d * 0.5 + (col + 0.5) * (d / colsSide);
              for (const face of [-1, 1]) {
                _dummy.position.set(x + face * (w * 0.5 + 0.055), wy, pz);
                _dummy.rotation.set(0, Math.PI / 2, 0);
                _dummy.scale.set(Math.min(2.25, d / colsSide * 0.7), 1.55, 0.12);
                _dummy.updateMatrix();
                windowTransforms.push(_dummy.matrix.clone());
              }
            }
          }

          // Architectural vertical fins and balcony / slab lines break up flat facades.
          const finCount = style === 3 ? 0 : Math.max(2, Math.floor(w / 8));
          for (let f = 0; f < finCount; f++) {
            const fx = x - w * 0.42 + f * (w * 0.84 / Math.max(1, finCount - 1));
            for (const face of [-1, 1]) {
              _dummy.position.set(fx, h * 0.51, z + face * (d * 0.5 + 0.13));
              _dummy.rotation.set(0, 0, 0);
              _dummy.scale.set(0.22, h * 0.94, 0.2);
              _dummy.updateMatrix();
              finTransforms.push(_dummy.matrix.clone());
            }
          }
          if (style === 1 || style === 2) {
            for (let floor = 1; floor < floors; floor++) {
              const fy = 1.9 + floor * (h / floors);
              for (const face of [-1, 1]) {
                _dummy.position.set(x, fy, z + face * (d * 0.5 + 0.16));
                _dummy.rotation.set(0, 0, 0);
                _dummy.scale.set(w * 0.98, 0.14, 0.42);
                _dummy.updateMatrix();
                ledgeTransforms.push(_dummy.matrix.clone());
              }
            }
          }

          // Low-profile rooftop HVAC / lift overrun structures.
          const units = style === 0 ? 2 : 1;
          for (let u = 0; u < units; u++) {
            _dummy.position.set(x + (u - (units - 1) * 0.5) * 4.2, h + 0.95, z);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.set(2.8, 1.1, 2.2);
            _dummy.updateMatrix();
            roofUnitTransforms.push(_dummy.matrix.clone());
          }
        });

        const windows = new THREE.InstancedMesh(windowGeo, buildingGlassMat, windowTransforms.length);
        const fins = new THREE.InstancedMesh(finGeo, buildingFrameMat, finTransforms.length);
        const ledges = new THREE.InstancedMesh(ledgeGeo, buildingFrameMat, ledgeTransforms.length);
        const roofUnits = new THREE.InstancedMesh(roofUnitGeo, buildingRoofMat, roofUnitTransforms.length);
        windowTransforms.forEach((m, i) => windows.setMatrixAt(i, m));
        finTransforms.forEach((m, i) => fins.setMatrixAt(i, m));
        ledgeTransforms.forEach((m, i) => ledges.setMatrixAt(i, m));
        roofUnitTransforms.forEach((m, i) => roofUnits.setMatrixAt(i, m));

        for (const mesh of [bodies, podiums, roofCaps, windows, fins, ledges, roofUnits]) {
          mesh.castShadow = !isSoftGl;
          mesh.receiveShadow = true;
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
        }
        if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
        staticCityGroup.add(bodies, podiums, roofCaps, windows, fins, ledges, roofUnits);
      }

      // Signature skyline: glass spires layered above existing towers; road and simulation geometry remain untouched.
      const landmarkCandidates = [...buildingPositions]
        .sort((a, b) => b.h - a.h || b.w - a.w)
        .filter((b, index, list) => list.slice(0, index).every((p) => Math.hypot(p.x - b.x, p.z - b.z) > 105))
        .slice(0, 3);
      const landmarkGlass = new THREE.MeshPhysicalMaterial({
        color: 0x72c9e8, roughness: 0.12, metalness: 0.62, transparent: true,
        opacity: 0.9, clearcoat: 1, clearcoatRoughness: 0.035,
        emissive: 0x082b42, emissiveIntensity: 0.28,
      });
      const landmarkSteel = new THREE.MeshStandardMaterial({ color: 0xc4d8e6, metalness: 0.88, roughness: 0.2 });
      const landmarkCyan = new THREE.MeshBasicMaterial({ color: 0x38d9ff });
      const landmarkGold = new THREE.MeshBasicMaterial({ color: 0xd9b879 });
      disposableStaticMats.push(landmarkGlass, landmarkSteel, landmarkCyan, landmarkGold);

      landmarkCandidates.forEach((b, index) => {
        const tower = new THREE.Group();
        tower.position.set(b.x, b.h, b.z);
        const height = 42 + index * 7;
        const shellGeo = new THREE.CylinderGeometry(3.8, 10.5, height, 10, 5, false);
        const shell = new THREE.Mesh(shellGeo, landmarkGlass);
        shell.position.y = height * 0.5;
        shell.castShadow = !isSoftGl;
        shell.receiveShadow = true;
        tower.add(shell);
        disposableStaticGeos.push(shellGeo);

        const crownGeo = new THREE.CylinderGeometry(2.8, 4.1, 2.4, 10);
        const crown = new THREE.Mesh(crownGeo, landmarkSteel);
        crown.position.y = height + 0.8;
        tower.add(crown);
        disposableStaticGeos.push(crownGeo);
        const spireGeo = new THREE.CylinderGeometry(0.12, 0.72, 15, 8);
        const spire = new THREE.Mesh(spireGeo, landmarkSteel);
        spire.position.y = height + 9.3;
        tower.add(spire);
        disposableStaticGeos.push(spireGeo);

        for (let rib = 0; rib < 4; rib++) {
          const angle = (rib / 4) * Math.PI * 2;
          const ribGeo = new THREE.CylinderGeometry(0.12, 0.2, height + 2, 6);
          const ribMesh = new THREE.Mesh(ribGeo, landmarkSteel);
          ribMesh.position.set(Math.cos(angle) * 6.1, (height + 2) * 0.5, Math.sin(angle) * 6.1);
          tower.add(ribMesh);
          disposableStaticGeos.push(ribGeo);
        }

        for (const [y, radius, material] of [
          [height * 0.28, 8.9, landmarkGold],
          [height * 0.72, 5.8, landmarkCyan],
          [height + 2.1, 4.3, landmarkGold],
        ] as Array<[number, number, THREE.Material]>) {
          const ringGeo = new THREE.TorusGeometry(radius, 0.22, 8, 40);
          const ring = new THREE.Mesh(ringGeo, material);
          ring.position.y = y;
          tower.add(ring);
          disposableStaticGeos.push(ringGeo);
        }
        tower.traverse((object) => {
          if (object instanceof THREE.Mesh) object.castShadow = !isSoftGl;
        });
        staticCityGroup.add(tower);
      });

      if (treePositions.length > 0) {
        const tGeo = new THREE.CylinderGeometry(0.28, 0.4, 2.6, 6);
        const cGeo = new THREE.ConeGeometry(2.1, 4.8, 7);
        disposableStaticGeos.push(tGeo, cGeo);
        const tInst = new THREE.InstancedMesh(tGeo, trunkMat, treePositions.length);
        const cInst = new THREE.InstancedMesh(cGeo, crownMat, treePositions.length);
        treePositions.forEach((tr, i) => {
          _dummy.position.set(tr.x, 1.3 * tr.scale, tr.z);
          _dummy.scale.setScalar(tr.scale);
          _dummy.updateMatrix();
          tInst.setMatrixAt(i, _dummy.matrix);

          _dummy.position.set(tr.x, 4.4 * tr.scale, tr.z);
          _dummy.updateMatrix();
          cInst.setMatrixAt(i, _dummy.matrix);
          _color.setHSL(0.38, 0.42, 0.2 + (i % 5) * 0.03);
          cInst.setColorAt(i, _color);
        });
        tInst.instanceMatrix.needsUpdate = true;
        cInst.instanceMatrix.needsUpdate = true;
        if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
        tInst.computeBoundingSphere();
        cInst.computeBoundingSphere();
        staticCityGroup.add(tInst, cInst);
      }
    };

    buildCityEnvironment();
    rebuildRoadRef.current = buildCityEnvironment;

    // Weather Rain Particles
    const rainCount = 900;
    const rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPositions[i * 3] = (Math.random() - 0.5) * 720;
      rainPositions[i * 3 + 1] = Math.random() * 140;
      rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 720;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x93c5fd,
      size: 0.85,
      transparent: true,
      opacity: 0.55,
    });
    const rainPoints = new THREE.Points(rainGeo, rainMat);
    rainPoints.visible = false;
    scene.add(rainPoints);

    // Pre-warm shaders on hardware GPUs
    if (!isSoftGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting on Layer 1 (simplified proxy hitboxes)
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let pointerDownXY = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownXY = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownXY.x, e.clientY - pointerDownXY.y) > 6) return;
      const rect = domEl.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(scene.children, true);
      if (hits.length > 0) {
        const hitData = hits[0].object.userData;
        if (hitData.vehicleId) {
          setInspectedVehicle(String(hitData.vehicleId));
          return;
        }
        if (hitData.intersectionId) {
          setInspectedVehicle(null);
          onSelectRef.current(String(hitData.intersectionId));
        }
      }
    };
    domEl.addEventListener('pointerdown', onPointerDown);
    domEl.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for crisp layout transitions
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, entry.contentRect.width);
        const h = Math.max(360, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    const syncVehiclesFromSnapshot = (snap: SimulationSnapshot) => {
      const seen = new Set<string>();
      for (const v of snap.vehicles) {
        seen.add(v.id);
        const wx = v.x - 350;
        const wz = v.y - 350;
        let state = vehicleRigs.get(v.id);
        if (!state || state.rig.vClass !== v.v_class) {
          if (state) scene.remove(state.rig.group);
          const rig = vehicleFactory.createVehicle(v.id, v.v_class);
          rig.group.position.set(wx, 0, wz);
          rig.group.rotation.y = -v.heading;
          scene.add(rig.group);
          state = {
            rig,
            x: wx,
            z: wz,
            heading: v.heading,
            targetX: wx,
            targetZ: wz,
            targetHeading: v.heading,
            speed: v.speed,
            stopped: v.stopped,
            label: `${v.id} (${v.v_class}) · ${(v.speed * 3.6).toFixed(0)} km/h`,
          };
          vehicleRigs.set(v.id, state);
        } else {
          state.targetX = wx;
          state.targetZ = wz;
          state.targetHeading = v.heading;
          state.speed = v.speed;
          state.stopped = v.stopped;
          state.label = `${v.id} (${v.v_class}) · ${(v.speed * 3.6).toFixed(0)} km/h`;
        }
      }
      for (const [vid, st] of vehicleRigs.entries()) {
        if (!seen.has(vid)) {
          scene.remove(st.rig.group);
          vehicleRigs.delete(vid);
        }
      }
    };

    const applyWeatherAtmosphere = (cond: WeatherCondition, dt: number) => {
      if (cond === 'DENSE_FOG') {
        skyColor.setHex(0x1e293b);
        fog.color.setHex(0x1e293b);
        fog.density = 0.0056;
        roadMat.roughness = 0.72;
        sunLight.intensity = 1.1;
        rainPoints.visible = false;
      } else if (cond === 'HEAVY_RAIN') {
        skyColor.setHex(0x09111f);
        fog.color.setHex(0x09111f);
        fog.density = 0.0023;
        roadMat.roughness = 0.24;
        sunLight.intensity = 1.25;
        rainPoints.visible = true;
      } else if (cond === 'FLOODED_ROAD') {
        skyColor.setHex(0x070d18);
        fog.color.setHex(0x070d18);
        fog.density = 0.0026;
        roadMat.roughness = 0.14;
        sunLight.intensity = 1.15;
        rainPoints.visible = true;
      } else {
        skyColor.setHex(0x0b1220);
        fog.color.setHex(0x0b1220);
        fog.density = 0.001;
        roadMat.roughness = 0.85;
        sunLight.intensity = 1.75;
        rainPoints.visible = false;
      }
      scene.background = skyColor;

      if (rainPoints.visible) {
        const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const fall = dt * 65;
        for (let i = 0; i < rainCount; i++) {
          arr[i * 3 + 1] -= fall;
          if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = 140;
        }
        posAttr.needsUpdate = true;
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(0.1, clock.getDelta() || 0.016);
      const elapsed = clock.elapsedTime;
      const snap = snapshotRef.current;

      syncVehiclesFromSnapshot(snap);
      applyWeatherAtmosphere(snap.weather.condition, dt);

      // Smoothly damp vehicle positions & orientations + animate emergency beacons / LiDAR
      const strobeA = Math.sin(elapsed * 16) > 0;
      for (const st of vehicleRigs.values()) {
        st.x = THREE.MathUtils.damp(st.x, st.targetX, 11, dt);
        st.z = THREE.MathUtils.damp(st.z, st.targetZ, 11, dt);
        const hDiff = wrapAngleDiff(st.heading, st.targetHeading);
        st.heading += hDiff * (1 - Math.exp(-12 * dt));

        st.rig.group.position.set(st.x, 0, st.z);
        st.rig.group.rotation.y = -st.heading;
        st.rig.tailLightMat.emissiveIntensity = st.stopped ? 2.6 : 0.65;

        if (st.rig.lidarRing) {
          st.rig.lidarRing.rotation.y += dt * 4.5;
        }
        if (st.rig.beaconRed && st.rig.beaconBlue) {
          st.rig.beaconRed.emissiveIntensity = strobeA ? 2.8 : 0.25;
          st.rig.beaconBlue.emissiveIntensity = strobeA ? 0.25 : 2.8;
        }
      }

      // Update traffic signals, selection rings, fault amber flash & pedestrians
      const flashAmberOn = Math.sin(elapsed * 5.2) > 0;
      for (const inst of snap.intersections) {
        const sigRigs = intersectionSignals.get(inst.id);
        if (sigRigs) {
          for (const d of ['N', 'E', 'S', 'W'] as const) {
            const rig = sigRigs[d];
            const s = inst.signals[d];
            if (inst.signal_fault_flash) {
              const c = flashAmberOn ? 0xf59e0b : 0x332200;
              rig.throughMat.color.setHex(c);
              rig.throughMat.emissive.setHex(c);
              rig.leftMat.color.setHex(c);
              rig.leftMat.emissive.setHex(c);
            } else {
              const tc = signalLampHex(s.through);
              const lc = signalLampHex(s.left);
              rig.throughMat.color.setHex(tc);
              rig.throughMat.emissive.setHex(tc);
              rig.leftMat.color.setHex(lc);
              rig.leftMat.emissive.setHex(lc);
            }
            rig.pedPlateMat.color.setHex(s.ped_walk ? 0x38bdf8 : 0xcbd5e1);
            rig.pedPlateMat.opacity = s.ped_walk ? 0.85 : 0.3;

            const walkers = pedWalkersByInstDir.get(`${inst.id}:${d}`);
            if (walkers) {
              for (const wk of walkers) {
                wk.group.visible = s.ped_walk;
                if (s.ped_walk) {
                  const t = ((elapsed * 0.16 + wk.phaseOffset) % 1.0);
                  wk.group.position.set(wk.x0 + wk.dx * t, 0, wk.z0 + wk.dz * t);
                  wk.group.rotation.y = -Math.atan2(wk.dz, wk.dx);
                }
              }
            }
          }
        }

        const ring = intersectionRings.get(inst.id);
        if (ring) {
          const isSel = inst.id === selectedIdRef.current;
          ring.visible = isSel || inst.emergency_preempt || inst.signal_fault_flash;
          const mat = ring.material as THREE.MeshBasicMaterial;
          if (inst.emergency_preempt) mat.color.setHex(0xef4444);
          else if (inst.signal_fault_flash) mat.color.setHex(0xf59e0b);
          else mat.color.setHex(0x38bdf8);
        }
      }

      // Update Heatmap & Active Incidents
      const corridorSet = new Set(snap.emergency_corridor.links);
      for (const link of snap.links) {
        const hm = heatmapMeshes.get(link.id);
        if (hm) {
          const show = showHeatmapRef.current || (snap.emergency_corridor.active && corridorSet.has(link.id));
          hm.mesh.visible = show;
          if (show) {
            if (snap.emergency_corridor.active && corridorSet.has(link.id)) {
              hm.mat.color.setHex(0x38bdf8);
              hm.mat.opacity = 0.42;
            } else {
              const d = link.density;
              hm.mat.color.setHex(d < 0.25 ? 0x38bdf8 : d < 0.55 ? 0xf59e0b : 0xef4444);
              hm.mat.opacity = d < 0.25 ? 0.18 : d < 0.55 ? 0.36 : 0.55;
            }
          }
        }

        const existingInc = incidentMarkers.get(link.id);
        if (link.incident_active && !existingInc) {
          const [sx, sy] = link.start_pos;
          const [ex, ey] = link.end_pos;
          const dx = ex - sx;
          const dy = ey - sy;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const nx = snap.geography.traffic_side === 'LHT' ? uy : -uy;
          const ny = snap.geography.traffic_side === 'LHT' ? -ux : ux;
          const laneIdx = link.incident_lane ?? 0;
          const lat = (link.lanes - laneIdx - 0.5) * 3.6;
          const ix = sx + ux * link.incident_pos + nx * lat - 350;
          const iz = sy + uy * link.incident_pos + ny * lat - 350;

          const incGrp = new THREE.Group();
          incGrp.position.set(ix, 0, iz);
          incGrp.rotation.y = -Math.atan2(uy, ux);

          const coneGeo = new THREE.ConeGeometry(0.65, 1.8, 8);
          const coneMat = new THREE.MeshStandardMaterial({
            color: 0xf97316,
            emissive: 0xea580c,
            emissiveIntensity: 0.7,
          });
          for (const cx of [-2.4, 0, 2.4]) {
            const cone = new THREE.Mesh(coneGeo, coneMat);
            cone.position.set(cx, 0.9, 0);
            incGrp.add(cone);
          }
          const barGeo = new THREE.BoxGeometry(5.6, 0.9, 1.8);
          const barMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 });
          const bar = new THREE.Mesh(barGeo, barMat);
          bar.position.y = 0.55;
          incGrp.add(bar);

          dynamicOverlayGroup.add(incGrp);
          incidentMarkers.set(link.id, incGrp);
        } else if (!link.incident_active && existingInc) {
          dynamicOverlayGroup.remove(existingInc);
          incidentMarkers.delete(link.id);
        }
      }

      // Smooth Damped Camera Presets
      const activePreset = presetRef.current;
      if (transitionActiveRef.current || activePreset === 'follow') {
        if (activePreset === 'elevated') {
          _vec3A.set(0, 220, 300);
          _vec3B.set(0, 0, 15);
        } else if (activePreset === 'topdown') {
          _vec3A.set(0, 540, 14);
          _vec3B.set(0, 0, 0);
        } else if (activePreset === 'intersection') {
          const inst = snap.intersections.find((i) => i.id === selectedIdRef.current) || snap.intersections[0];
          const tx = (inst?.x ?? 350) - 350;
          const tz = (inst?.y ?? 350) - 350;
          _vec3A.set(tx + 58, 46, tz + 68);
          _vec3B.set(tx, 1.5, tz);
        } else if (activePreset === 'follow') {
          const emId = snap.emergency_corridor.vehicle_id;
          const focusVeh =
            (emId ? vehicleRigs.get(emId) : undefined) ||
            vehicleRigs.values().next().value;
          if (focusVeh) {
            const fx = Math.cos(focusVeh.heading);
            const fz = Math.sin(focusVeh.heading);
            _vec3A.set(focusVeh.x - fx * 26, 13, focusVeh.z - fz * 26);
            _vec3B.set(focusVeh.x + fx * 14, 1.5, focusVeh.z + fz * 14);
          } else {
            _vec3A.set(-140, 80, 180);
            _vec3B.set(0, 0, 0);
          }
        } else {
          // corridor view
          const firstNode = snap.intersections.find((i) => snap.emergency_corridor.nodes.includes(i.id)) || snap.intersections[0];
          const tx = (firstNode?.x ?? 350) - 350;
          const tz = (firstNode?.y ?? 350) - 350;
          _vec3A.set(tx - 95, 72, tz + 145);
          _vec3B.set(tx + 60, 1, tz);
        }

        const dampRate = activePreset === 'follow' ? 4.2 : 5.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _vec3A.x, dampRate, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _vec3A.y, dampRate, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _vec3A.z, dampRate, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _vec3B.x, dampRate, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _vec3B.y, dampRate, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _vec3B.z, dampRate, dt);

        if (activePreset !== 'follow' && camera.position.distanceTo(_vec3A) < 1.2 && controls.target.distanceTo(_vec3B) < 0.8) {
          transitionActiveRef.current = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      domEl.removeEventListener('pointerdown', onPointerDown);
      domEl.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('webglcontextlost', handleLost);
      domEl.removeEventListener('webglcontextrestored', handleRestored);
      controls.dispose();
      vehicleFactory.dispose();
      for (const g of disposableStaticGeos) g.dispose();
      for (const m of disposableStaticMats) m.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      asphaltTex.dispose();
      roadMat.dispose();
      sidewalkMat.dispose();
      cycleLaneMat.dispose();
      yellowLineMat.dispose();
      whiteLineMat.dispose();
      poleMat.dispose();
      housingMat.dispose();
      buildingBodyMat.dispose();
      buildingGlassMat.dispose();
      buildingFrameMat.dispose();
      buildingPodiumMat.dispose();
      buildingRoofMat.dispose();
      trunkMat.dispose();
      crownMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative w-full h-[560px] bg-[#0B1220] border border-slate-800/90 rounded-lg overflow-hidden">
      {/* Dedicated empty Three.js WebGL container */}
      <div ref={mountRef} className="w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0B0F17] text-xs text-slate-300 font-mono">
          WebGL rendering context paused — restoring GPU resources...
        </div>
      )}

      {/* Minimal Top-Left Specification Line (Zero Pills, Zero Pulsating Dots) */}
      <div className="absolute top-3.5 left-4 pointer-events-none select-none text-xs text-slate-200 bg-[#0D131F]/90 border border-slate-800 rounded px-3 py-1.5">
        <span className="font-display font-semibold">{snapshot.geography.region_name}</span>
        <span className="text-slate-500 mx-2">·</span>
        <span className="font-mono text-[11px] text-slate-300">
          {snapshot.geography.traffic_side} · {snapshot.geography.lanes_per_direction}L · {snapshot.weather.label}
        </span>
        {inspectedVehicle && (
          <>
            <span className="text-slate-500 mx-2">·</span>
            <span className="font-mono text-[11px] text-sky-400">
              {snapshot.vehicles.find((v) => v.id === inspectedVehicle)
                ? `${inspectedVehicle} (${snapshot.vehicles.find((v) => v.id === inspectedVehicle)!.v_class}) ${(snapshot.vehicles.find((v) => v.id === inspectedVehicle)!.speed * 3.6).toFixed(0)} km/h`
                : `${inspectedVehicle} exited`}
            </span>
          </>
        )}
      </div>

      {/* Collapsible Bottom Center Control Dock (No backdrop-filter over WebGL) */}
      <div
        className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center z-10"
        style={{ maxWidth: 'min(900px, 94%)' }}
      >
        <button
          onClick={() => setDockOpen((o) => !o)}
          className="mb-1.5 px-3 py-1 text-[11px] font-medium text-slate-300 bg-[#0D131F]/95 border border-slate-700/80 rounded-t-md flex items-center gap-1.5 hover:text-white whitespace-nowrap shrink-0"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? 'Hide Viewport Controls' : 'Show Viewport Controls'}
        </button>

        {dockOpen && (
          <div className="bg-[#0D131F]/95 border border-slate-700/80 rounded-lg px-3 py-2 flex flex-wrap items-center justify-center gap-2 shadow-xl">
            <div className="flex items-center gap-1 pr-2 border-r border-slate-800 text-[11px] text-slate-400 whitespace-nowrap">
              <Video className="w-3.5 h-3.5 text-sky-400" />
              <span>Camera</span>
            </div>

            {(
              [
                ['elevated', 'Elevated 3D'],
                ['topdown', 'Top-Down'],
                ['intersection', `Focus ${selectedIntersectionId}`],
                ['follow', 'Follow Vehicle'],
                ['corridor', 'Corridor'],
              ] as const
            ).map(([presetId, label]) => (
              <button
                key={presetId}
                onClick={() => selectPreset(presetId)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  cameraPreset === presetId
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}

            {onSwitchTo2D && (
              <button
                onClick={onSwitchTo2D}
                className="ml-1 pl-2.5 pr-2.5 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 hover:text-white rounded flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" />
                2D Plan
              </button>
            )}

            <div className="hidden xl:flex items-center gap-1.5 pl-2 border-l border-slate-800 text-[11px] text-slate-400 whitespace-nowrap">
              <Eye className="w-3.5 h-3.5" />
              <span>Drag orbit · Click node or vehicle</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
