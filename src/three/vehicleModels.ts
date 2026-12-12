import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { VehicleClass } from '../types';

export interface VehicleRig {
  group: THREE.Group;
  vClass: VehicleClass;
  tailLightMat: THREE.MeshStandardMaterial;
  beaconRed?: THREE.MeshStandardMaterial;
  beaconBlue?: THREE.MeshStandardMaterial;
  lidarRing?: THREE.Mesh;
  hitbox: THREE.Mesh;
}

interface SharedAssets {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  wheelGeoSmall: THREE.CylinderGeometry;
  wheelGeoMed: THREE.CylinderGeometry;
  wheelGeoHeavy: THREE.CylinderGeometry;
  hubGeoMed: THREE.CylinderGeometry;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  headLightMat: THREE.MeshStandardMaterial;
  darkTrimMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  shadowGeo: THREE.PlaneGeometry;
  shadowMat: THREE.MeshBasicMaterial;
  paintPalette: THREE.MeshPhysicalMaterial[];
  suvPalette: THREE.MeshPhysicalMaterial[];
  evMat: THREE.MeshPhysicalMaterial;
  avMat: THREE.MeshPhysicalMaterial;
  lidarDomeMat: THREE.MeshStandardMaterial;
  cityBusMat: THREE.MeshStandardMaterial;
  schoolBusMat: THREE.MeshStandardMaterial;
  truckTrailerMat: THREE.MeshStandardMaterial;
  truckCabMat: THREE.MeshStandardMaterial;
  ambulanceWhiteMat: THREE.MeshStandardMaterial;
  fireRedMat: THREE.MeshPhysicalMaterial;
  policeBlackMat: THREE.MeshPhysicalMaterial;
  policeWhiteMat: THREE.MeshPhysicalMaterial;
  motoRedMat: THREE.MeshStandardMaterial;
  cyclistFrameMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshStandardMaterial;
  riderJacketMat: THREE.MeshStandardMaterial;
}

function makeRadialShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VehicleModelFactory {
  private assets: SharedAssets;
  private shadowTex: THREE.CanvasTexture;

  constructor() {
    this.shadowTex = makeRadialShadowTexture();
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    const wheelGeoSmall = trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.14, 14));
    wheelGeoSmall.rotateX(Math.PI / 2);
    const wheelGeoMed = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 16));
    wheelGeoMed.rotateX(Math.PI / 2);
    const wheelGeoHeavy = trackGeo(new THREE.CylinderGeometry(0.52, 0.52, 0.32, 16));
    wheelGeoHeavy.rotateX(Math.PI / 2);
    const hubGeoMed = trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 12));
    hubGeoMed.rotateX(Math.PI / 2);

    const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.9, metalness: 0.05 }));
    const rimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 }));
    const glassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x1e293b,
        roughness: 0.08,
        metalness: 0.2,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      })
    );
    const headLightMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfef9c3,
        emissive: 0xfef08a,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      })
    );
    const darkTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8, metalness: 0.15 }));
    const chromeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.18, metalness: 0.92 }));

    const shadowGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );

    const sedanColors = [0xdbeafe, 0x94a3b8, 0x3b82f6, 0x64748b, 0x475569, 0xe2e8f0];
    const paintPalette = sedanColors.map((c) =>
      trackMat(
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.26,
          metalness: 0.45,
          clearcoat: 0.85,
          clearcoatRoughness: 0.12,
        })
      )
    );

    const suvColors = [0x1e293b, 0x334155, 0x475569, 0x0f766e, 0x7c2d12];
    const suvPalette = suvColors.map((c) =>
      trackMat(
        new THREE.MeshPhysicalMaterial({
          color: c,
          roughness: 0.3,
          metalness: 0.4,
          clearcoat: 0.75,
        })
      )
    );

    const evMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        roughness: 0.18,
        metalness: 0.35,
        clearcoat: 1.0,
      })
    );
    const avMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xcbd5e1,
        roughness: 0.22,
        metalness: 0.65,
        clearcoat: 0.9,
      })
    );
    const lidarDomeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x0891b2,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.5,
      })
    );
    const cityBusMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.42, metalness: 0.25 }));
    const schoolBusMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.38, metalness: 0.18 }));
    const truckTrailerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.55, metalness: 0.15 }));
    const truckCabMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.45 }));
    const ambulanceWhiteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.2 }));
    const fireRedMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0xdc2626, roughness: 0.24, metalness: 0.35, clearcoat: 0.9 })
    );
    const policeBlackMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.22, metalness: 0.5, clearcoat: 0.9 })
    );
    const policeWhiteMat = trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0xf1f5f9, roughness: 0.22, metalness: 0.3, clearcoat: 0.9 })
    );
    const motoRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.5 }));
    const cyclistFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.35, metalness: 0.6 }));
    const helmetMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32, metalness: 0.1 }));
    const riderJacketMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.05 }));

    this.assets = {
      geometries,
      materials,
      wheelGeoSmall,
      wheelGeoMed,
      wheelGeoHeavy,
      hubGeoMed,
      tireMat,
      rimMat,
      glassMat,
      headLightMat,
      darkTrimMat,
      chromeMat,
      shadowGeo,
      shadowMat,
      paintPalette,
      suvPalette,
      evMat,
      avMat,
      lidarDomeMat,
      cityBusMat,
      schoolBusMat,
      truckTrailerMat,
      truckCabMat,
      ambulanceWhiteMat,
      fireRedMat,
      policeBlackMat,
      policeWhiteMat,
      motoRedMat,
      cyclistFrameMat,
      helmetMat,
      riderJacketMat,
    };
  }

  private addBox(
    group: THREE.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    castShadow = true
  ): THREE.Mesh {
    const bevel = Math.max(0.018, Math.min(w, h, d) * 0.23);
    const geo = new RoundedBoxGeometry(w, h, d, 3, bevel);
    this.assets.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  private addWheels(group: THREE.Group, xPositions: number[], zHalf: number, heavy = false, small = false): void {
    const wGeo = small ? this.assets.wheelGeoSmall : heavy ? this.assets.wheelGeoHeavy : this.assets.wheelGeoMed;
    const radius = small ? 0.28 : heavy ? 0.52 : 0.36;
    for (const wx of xPositions) {
      for (const side of [-1, 1]) {
        const tire = new THREE.Mesh(wGeo, this.assets.tireMat);
        tire.position.set(wx, radius, side * zHalf);
        tire.castShadow = true;
        group.add(tire);
        if (!small) {
          const hub = new THREE.Mesh(this.assets.hubGeoMed, this.assets.rimMat);
          hub.position.set(wx, radius, side * zHalf);
          if (heavy) hub.scale.setScalar(1.35);
          group.add(hub);
        }
      }
    }
  }

  private addContactShadow(group: THREE.Group, length: number, width: number): void {
    const s = new THREE.Mesh(this.assets.shadowGeo, this.assets.shadowMat);
    s.scale.set(length * 1.15, 1, width * 1.25);
    s.position.y = 0.03;
    group.add(s);
  }

  private addLightsPair(
    group: THREE.Group,
    frontX: number,
    rearX: number,
    y: number,
    zSpan: number,
    tailMat: THREE.MeshStandardMaterial
  ): void {
    for (const side of [-1, 1]) {
      this.addBox(group, 0.14, 0.16, 0.26, frontX, y, side * zSpan, this.assets.headLightMat, false);
      this.addBox(group, 0.14, 0.16, 0.28, rearX, y, side * zSpan, tailMat, false);
    }
  }

  private addPassengerCarDetails(group: THREE.Group, length: number, width: number, bodyY: number): void {
    // Precision exterior trim shared by passenger sedans, SUVs and premium EVs.
    for (const side of [-1, 1]) {
      const z = side * (width * 0.5 + 0.025);
      this.addBox(group, length * 0.42, 0.055, 0.045, -0.05, bodyY - 0.17, z, this.assets.chromeMat, false);
      for (const x of [-0.58, 0.62]) {
        this.addBox(group, 0.34, 0.055, 0.045, x, bodyY + 0.11, z, this.assets.chromeMat, false);
      }
      this.addBox(group, 0.32, 0.15, 0.2, length * 0.24, bodyY + 0.55, side * (width * 0.56), this.assets.darkTrimMat, false);
      this.addBox(group, 0.16, 0.07, 0.12, length * 0.24, bodyY + 0.56, side * (width * 0.62), this.assets.chromeMat, false);
    }
    this.addBox(group, 0.12, 0.16, width * 0.78, length * 0.5, bodyY - 0.12, 0, this.assets.darkTrimMat, false);
    this.addBox(group, 0.12, 0.13, width * 0.78, -length * 0.5, bodyY - 0.12, 0, this.assets.darkTrimMat, false);
    this.addBox(group, 0.075, 0.2, width * 0.38, length * 0.505, bodyY + 0.02, 0, this.assets.chromeMat, false);
  }

  createVehicle(id: string, vClass: VehicleClass): VehicleRig {
    const group = new THREE.Group();
    const hash = id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const tailLightMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 0.7,
      roughness: 0.25,
    });
    this.assets.materials.push(tailLightMat);

    let beaconRed: THREE.MeshStandardMaterial | undefined;
    let beaconBlue: THREE.MeshStandardMaterial | undefined;
    let lidarRing: THREE.Mesh | undefined;
    let hitboxL = 4.5;
    let hitboxW = 2.0;
    let hitboxH = 1.8;

    if (vClass === 'MOTORCYCLE') {
      hitboxL = 2.4;
      hitboxW = 1.1;
      hitboxH = 1.6;
      this.addContactShadow(group, 2.2, 0.9);
      // Front and rear single wheels
      for (const wx of [-0.72, 0.72]) {
        const wheel = new THREE.Mesh(this.assets.wheelGeoSmall, this.assets.tireMat);
        wheel.position.set(wx, 0.28, 0);
        group.add(wheel);
      }
      this.addBox(group, 1.4, 0.34, 0.38, 0, 0.56, 0, this.assets.motoRedMat);
      this.addBox(group, 0.45, 0.55, 0.42, -0.1, 1.0, 0, this.assets.riderJacketMat);
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), this.assets.helmetMat);
      this.assets.geometries.push(helmet.geometry);
      helmet.position.set(-0.02, 1.42, 0);
      group.add(helmet);
      this.addBox(group, 0.14, 0.14, 0.16, 0.76, 0.68, 0, this.assets.headLightMat, false);
      this.addBox(group, 0.12, 0.12, 0.16, -0.76, 0.62, 0, tailLightMat, false);
    } else if (vClass === 'CYCLIST') {
      hitboxL = 2.1;
      hitboxW = 0.9;
      hitboxH = 1.7;
      this.addContactShadow(group, 1.9, 0.75);
      for (const wx of [-0.62, 0.62]) {
        const wheel = new THREE.Mesh(this.assets.wheelGeoSmall, this.assets.tireMat);
        wheel.scale.set(1, 1, 0.5);
        wheel.position.set(wx, 0.28, 0);
        group.add(wheel);
      }
      this.addBox(group, 1.25, 0.12, 0.14, 0, 0.58, 0, this.assets.cyclistFrameMat);
      this.addBox(group, 0.35, 0.6, 0.34, -0.05, 1.05, 0, this.assets.riderJacketMat);
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), this.assets.helmetMat);
      this.assets.geometries.push(helmet.geometry);
      helmet.position.set(0.06, 1.48, 0);
      group.add(helmet);
      this.addBox(group, 0.12, 0.1, 0.1, 0.62, 0.72, 0, this.assets.headLightMat, false);
      this.addBox(group, 0.1, 0.1, 0.1, -0.66, 0.68, 0, tailLightMat, false);
    } else if (vClass === 'SUV') {
      hitboxL = 4.9;
      hitboxW = 2.1;
      hitboxH = 1.9;
      const bodyMat = this.assets.suvPalette[hash % this.assets.suvPalette.length];
      this.addContactShadow(group, 4.9, 2.05);
      this.addWheels(group, [-1.45, 1.45], 0.92);
      this.addBox(group, 4.75, 0.68, 1.98, 0, 0.66, 0, bodyMat);
      this.addBox(group, 2.8, 0.62, 1.78, -0.42, 1.28, 0, this.assets.glassMat);
      this.addBox(group, 2.6, 0.08, 1.7, -0.45, 1.62, 0, bodyMat);
      // Roof rack rails
      for (const side of [-0.72, 0.72]) {
        this.addBox(group, 2.1, 0.07, 0.07, -0.5, 1.68, side, this.assets.chromeMat, false);
      }
      this.addBox(group, 4.86, 0.22, 2.02, 0, 0.36, 0, this.assets.darkTrimMat);
      this.addLightsPair(group, 2.38, -2.38, 0.72, 0.7, tailLightMat);
      this.addPassengerCarDetails(group, 4.75, 1.98, 0.66);
    } else if (vClass === 'ELECTRIC_VEHICLE') {
      hitboxL = 4.6;
      hitboxW = 1.95;
      hitboxH = 1.55;
      this.addContactShadow(group, 4.6, 1.92);
      this.addWheels(group, [-1.42, 1.42], 0.88);
      this.addBox(group, 4.5, 0.56, 1.88, 0, 0.56, 0, this.assets.evMat);
      this.addBox(group, 2.3, 0.48, 1.68, -0.2, 1.05, 0, this.assets.glassMat);
      // Aero teal EV accent strip
      this.addBox(group, 3.8, 0.08, 1.92, 0, 0.34, 0, this.assets.lidarDomeMat, false);
      this.addLightsPair(group, 2.24, -2.24, 0.62, 0.68, tailLightMat);
      this.addPassengerCarDetails(group, 4.5, 1.88, 0.56);
    } else if (vClass === 'AUTONOMOUS_VEHICLE') {
      hitboxL = 4.65;
      hitboxW = 1.95;
      hitboxH = 1.85;
      this.addContactShadow(group, 4.65, 1.94);
      this.addWheels(group, [-1.42, 1.42], 0.88);
      this.addBox(group, 4.55, 0.58, 1.9, 0, 0.58, 0, this.assets.avMat);
      this.addBox(group, 2.35, 0.5, 1.68, -0.15, 1.08, 0, this.assets.glassMat);
      this.addBox(group, 1.6, 0.06, 1.45, -0.15, 1.36, 0, this.assets.avMat);
      // Roof LiDAR turret + sensor ring
      const puckGeo = new THREE.CylinderGeometry(0.26, 0.32, 0.22, 16);
      this.assets.geometries.push(puckGeo);
      lidarRing = new THREE.Mesh(puckGeo, this.assets.lidarDomeMat);
      lidarRing.position.set(-0.1, 1.5, 0);
      group.add(lidarRing);
      // Side perception pods
      for (const side of [-0.94, 0.94]) {
        this.addBox(group, 0.25, 0.14, 0.12, 0.6, 0.92, side, this.assets.lidarDomeMat, false);
      }
      this.addLightsPair(group, 2.26, -2.26, 0.62, 0.68, tailLightMat);
      this.addPassengerCarDetails(group, 4.55, 1.9, 0.58);
    } else if (vClass === 'CITY_BUS' || vClass === 'BUS') {
      hitboxL = 11.2;
      hitboxW = 2.6;
      hitboxH = 3.2;
      this.addContactShadow(group, 11.0, 2.55);
      this.addWheels(group, [-3.6, 3.4], 1.16, true);
      this.addBox(group, 10.9, 1.25, 2.48, 0, 1.05, 0, this.assets.cityBusMat);
      // Continuous panoramic window band
      this.addBox(group, 10.5, 0.92, 2.51, 0, 2.1, 0, this.assets.glassMat);
      this.addBox(group, 10.8, 0.26, 2.48, 0, 2.7, 0, this.assets.ambulanceWhiteMat);
      // Dual roof HVAC pods
      this.addBox(group, 1.9, 0.24, 1.5, -1.8, 2.95, 0, this.assets.chromeMat, false);
      this.addBox(group, 1.9, 0.24, 1.5, 1.6, 2.95, 0, this.assets.chromeMat, false);
      this.addLightsPair(group, 5.46, -5.46, 0.8, 0.92, tailLightMat);
    } else if (vClass === 'SCHOOL_BUS') {
      hitboxL = 10.2;
      hitboxW = 2.5;
      hitboxH = 3.0;
      this.addContactShadow(group, 10.0, 2.45);
      this.addWheels(group, [-3.2, 2.9], 1.12, true);
      // Nose hood + passenger body
      this.addBox(group, 1.7, 0.92, 2.15, 4.1, 0.95, 0, this.assets.schoolBusMat);
      this.addBox(group, 8.2, 1.1, 2.42, -0.8, 1.05, 0, this.assets.schoolBusMat);
      this.addBox(group, 7.9, 0.72, 2.44, -0.8, 1.95, 0, this.assets.glassMat);
      this.addBox(group, 8.1, 0.45, 2.42, -0.8, 2.5, 0, this.assets.schoolBusMat);
      // Black rub-rail & red stop-arm detail
      this.addBox(group, 8.22, 0.14, 2.46, -0.8, 1.25, 0, this.assets.darkTrimMat, false);
      this.addBox(group, 0.45, 0.45, 0.12, 2.4, 1.45, -1.28, this.assets.fireRedMat, false);
      this.addLightsPair(group, 4.96, -4.92, 0.78, 0.85, tailLightMat);
    } else if (vClass === 'TRUCK') {
      hitboxL = 12.0;
      hitboxW = 2.6;
      hitboxH = 3.6;
      this.addContactShadow(group, 11.8, 2.55);
      this.addWheels(group, [-4.3, -2.8, 3.6], 1.18, true);
      // Chassis rails
      this.addBox(group, 11.4, 0.34, 1.8, 0, 0.65, 0, this.assets.darkTrimMat);
      // Long cargo trailer
      this.addBox(group, 7.9, 2.45, 2.5, -1.8, 2.05, 0, this.assets.truckTrailerMat);
      // Tractor cab
      this.addBox(group, 2.7, 1.95, 2.38, 4.1, 1.75, 0, this.assets.truckCabMat);
      this.addBox(group, 1.1, 0.72, 2.25, 4.75, 2.15, 0, this.assets.glassMat);
      // Exhaust stack
      this.addBox(group, 0.18, 1.5, 0.18, 2.85, 2.55, 1.05, this.assets.chromeMat, false);
      this.addLightsPair(group, 5.46, -5.75, 0.78, 0.9, tailLightMat);
    } else if (vClass === 'AMBULANCE' || vClass === 'EMERGENCY') {
      hitboxL = 6.2;
      hitboxW = 2.35;
      hitboxH = 2.6;
      beaconRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 });
      beaconBlue = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.8 });
      this.assets.materials.push(beaconRed, beaconBlue);
      this.addContactShadow(group, 6.2, 2.3);
      this.addWheels(group, [-1.9, 1.9], 1.05, true);
      // EMS box + front cab
      this.addBox(group, 4.1, 1.72, 2.26, -0.95, 1.48, 0, this.assets.ambulanceWhiteMat);
      this.addBox(group, 1.85, 1.15, 2.1, 2.05, 1.15, 0, this.assets.ambulanceWhiteMat);
      this.addBox(group, 1.0, 0.56, 1.96, 2.2, 1.55, 0, this.assets.glassMat);
      // Red medical stripe
      this.addBox(group, 4.15, 0.24, 2.29, -0.95, 1.35, 0, this.assets.fireRedMat, false);
      // Roof lightbar
      this.addBox(group, 0.42, 0.22, 0.85, 1.65, 2.02, -0.45, beaconRed, false);
      this.addBox(group, 0.42, 0.22, 0.85, 1.65, 2.02, 0.45, beaconBlue, false);
      this.addLightsPair(group, 2.98, -3.02, 0.8, 0.82, tailLightMat);
    } else if (vClass === 'FIRE_ENGINE') {
      hitboxL = 9.6;
      hitboxW = 2.55;
      hitboxH = 3.1;
      beaconRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.0 });
      beaconBlue = new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xe2e8f0, emissiveIntensity: 1.6 });
      this.assets.materials.push(beaconRed, beaconBlue);
      this.addContactShadow(group, 9.5, 2.5);
      this.addWheels(group, [-3.0, 2.9], 1.16, true);
      this.addBox(group, 9.2, 1.65, 2.45, 0, 1.4, 0, this.assets.fireRedMat);
      this.addBox(group, 1.6, 0.72, 2.3, 3.6, 1.9, 0, this.assets.glassMat);
      // Silver roof ladder & equipment rack
      this.addBox(group, 6.4, 0.24, 0.85, -1.2, 2.4, 0, this.assets.chromeMat);
      this.addBox(group, 0.45, 0.24, 0.9, 3.5, 2.42, -0.45, beaconRed, false);
      this.addBox(group, 0.45, 0.24, 0.9, 3.5, 2.42, 0.45, beaconBlue, false);
      this.addLightsPair(group, 4.62, -4.62, 0.85, 0.9, tailLightMat);
    } else if (vClass === 'POLICE') {
      hitboxL = 4.9;
      hitboxW = 2.05;
      hitboxH = 1.65;
      beaconRed = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 });
      beaconBlue = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x2563eb, emissiveIntensity: 1.9 });
      this.assets.materials.push(beaconRed, beaconBlue);
      this.addContactShadow(group, 4.9, 2.0);
      this.addWheels(group, [-1.45, 1.45], 0.9);
      this.addBox(group, 4.75, 0.56, 1.92, 0, 0.56, 0, this.assets.policeBlackMat);
      // White doors contrast panel
      this.addBox(group, 1.85, 0.54, 1.95, -0.1, 0.58, 0, this.assets.policeWhiteMat);
      this.addBox(group, 2.3, 0.48, 1.68, -0.2, 1.06, 0, this.assets.glassMat);
      this.addBox(group, 1.2, 0.06, 1.5, -0.2, 1.32, 0, this.assets.policeWhiteMat);
      this.addBox(group, 0.28, 0.16, 0.65, -0.1, 1.44, -0.35, beaconRed, false);
      this.addBox(group, 0.28, 0.16, 0.65, -0.1, 1.44, 0.35, beaconBlue, false);
      // Push bumper
      this.addBox(group, 0.18, 0.42, 1.35, 2.44, 0.52, 0, this.assets.darkTrimMat, false);
      this.addLightsPair(group, 2.38, -2.38, 0.64, 0.7, tailLightMat);
      this.addPassengerCarDetails(group, 4.75, 1.92, 0.56);
    } else {
      // CAR (Default passenger sedan)
      hitboxL = 4.5;
      hitboxW = 1.95;
      hitboxH = 1.55;
      const bodyMat = this.assets.paintPalette[hash % this.assets.paintPalette.length];
      this.addContactShadow(group, 4.5, 1.9);
      this.addWheels(group, [-1.38, 1.38], 0.86);
      this.addBox(group, 4.38, 0.56, 1.84, 0, 0.56, 0, bodyMat);
      this.addBox(group, 2.25, 0.48, 1.62, -0.2, 1.04, 0, this.assets.glassMat);
      this.addBox(group, 1.45, 0.06, 1.48, -0.25, 1.3, 0, bodyMat);
      this.addBox(group, 4.44, 0.18, 1.86, 0, 0.32, 0, this.assets.darkTrimMat);
      this.addLightsPair(group, 2.2, -2.2, 0.62, 0.65, tailLightMat);
      this.addPassengerCarDetails(group, 4.38, 1.84, 0.56);
    }

    // Dedicated simplified invisible raycast hitbox on Layer 1
    const hitGeo = new THREE.BoxGeometry(hitboxL, hitboxH, hitboxW);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.assets.geometries.push(hitGeo);
    this.assets.materials.push(hitMat);
    const hitbox = new THREE.Mesh(hitGeo, hitMat);
    hitbox.position.y = hitboxH * 0.5;
    hitbox.layers.set(1);
    hitbox.userData.vehicleId = id;
    group.add(hitbox);

    return { group, vClass, tailLightMat, beaconRed, beaconBlue, lidarRing, hitbox };
  }

  createPedestrian(colorHex = 0x38bdf8): THREE.Group {
    const g = new THREE.Group();
    const jacketMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.78, metalness: 0.04 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x273449, roughness: 0.84 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xe2c4a8, roughness: 0.68 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.92 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.82 });
    this.assets.materials.push(jacketMat, pantsMat, headMat, hairMat, shoeMat);

    const capsule = (radius: number, length: number, material: THREE.Material, x: number, y: number, z: number, rotationZ = 0) => {
      const geo = new THREE.CapsuleGeometry(radius, length, 4, 9);
      this.assets.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, y, z);
      mesh.rotation.z = rotationZ;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };

    // Anatomical silhouette: torso, separate limbs, neck, head, hair and footwear.
    capsule(0.22, 0.48, jacketMat, 0, 1.08, 0);
    capsule(0.085, 0.52, pantsMat, -0.13, 0.43, 0.015, -0.035);
    capsule(0.085, 0.52, pantsMat, 0.13, 0.43, -0.015, 0.035);
    capsule(0.072, 0.48, jacketMat, -0.28, 1.12, 0, -0.28);
    capsule(0.072, 0.48, jacketMat, 0.28, 1.12, 0, 0.28);
    capsule(0.075, 0.12, headMat, 0, 1.47, 0);
    const headGeo = new THREE.SphereGeometry(0.18, 16, 12);
    this.assets.geometries.push(headGeo);
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, 1.66, 0);
    head.castShadow = true;
    g.add(head);

    const hairGeo = new THREE.SphereGeometry(0.184, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.48);
    this.assets.geometries.push(hairGeo);
    const hair = new THREE.Mesh(hairGeo, hairMat);
    hair.position.set(0, 1.69, 0);
    g.add(hair);

    const shoeGeo = new RoundedBoxGeometry(0.3, 0.14, 0.38, 2, 0.045);
    this.assets.geometries.push(shoeGeo);
    for (const side of [-1, 1]) {
      const shoe = new THREE.Mesh(shoeGeo, shoeMat);
      shoe.position.set(side * 0.14, 0.1, 0.07);
      shoe.castShadow = true;
      g.add(shoe);
    }

    // A compact shoulder bag gives the pedestrian silhouette more visual character.
    const bagGeo = new RoundedBoxGeometry(0.22, 0.28, 0.12, 2, 0.035);
    this.assets.geometries.push(bagGeo);
    const bag = new THREE.Mesh(bagGeo, shoeMat);
    bag.position.set(-0.2, 1.02, -0.2);
    bag.castShadow = true;
    g.add(bag);
    return g;
  }

  dispose(): void {
    for (const g of this.assets.geometries) g.dispose();
    for (const m of this.assets.materials) m.dispose();
    this.shadowTex.dispose();
  }
}
