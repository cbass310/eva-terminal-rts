import * as THREE from 'three';
import type { BlueprintId } from '../sim/types';

export class HoloPreviewRenderer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pivot: THREE.Group;
  private currentModel: THREE.Group | null = null;
  private currentBlueprint: BlueprintId | 'DEFAULT' | null = null;
  private lineMaterial: THREE.LineBasicMaterial;
  private fillMaterial: THREE.MeshBasicMaterial;
  private gridRing: THREE.LineLoop;
  private elapsed = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    const w = Math.max(120, container.clientWidth || 260);
    const h = Math.max(100, container.clientHeight || 160);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    this.camera.position.set(0, 1.55, 3.85);
    this.camera.lookAt(0, 0.15, 0);

    this.lineMaterial = new THREE.LineBasicMaterial({
      color: 0x33ff66,
      transparent: true,
      opacity: 0.92,
    });

    this.fillMaterial = new THREE.MeshBasicMaterial({
      color: 0x33ff66,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    });

    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);

    // Subtle holographic base ring
    const ringPoints: THREE.Vector3[] = [];
    const segs = 40;
    for (let i = 0; i < segs; i += 1) {
      const a = (i / segs) * Math.PI * 2;
      ringPoints.push(new THREE.Vector3(Math.cos(a) * 1.35, -0.78, Math.sin(a) * 1.35));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPoints);
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x33ff66,
      transparent: true,
      opacity: 0.28,
    });
    this.gridRing = new THREE.LineLoop(ringGeo, ringMat);
    this.scene.add(this.gridRing);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.container.appendChild(this.renderer.domElement);
    } catch {
      this.renderer = null;
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    this.setBlueprint('POWER_PLANT');
  }

  public destroy(): void {
    this.resizeObserver?.disconnect();
    this.clearModel();
    this.lineMaterial.dispose();
    this.fillMaterial.dispose();
    this.renderer?.dispose();
  }

  public resize(): void {
    if (!this.renderer) return;
    const rect = this.container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(96, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
  }

  private addWirePart(
    group: THREE.Group,
    geometry: THREE.BufferGeometry,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0]
  ): void {
    const holder = new THREE.Group();
    holder.position.set(pos[0], pos[1], pos[2]);
    holder.rotation.set(rot[0], rot[1], rot[2]);

    const edges = new THREE.EdgesGeometry(geometry, 20);
    const lines = new THREE.LineSegments(edges, this.lineMaterial);
    const mesh = new THREE.Mesh(geometry, this.fillMaterial);
    holder.add(mesh);
    holder.add(lines);
    group.add(holder);
  }

  private clearModel(): void {
    if (!this.currentModel) return;
    this.pivot.remove(this.currentModel);
    this.currentModel.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
      }
    });
    this.currentModel = null;
  }

  private buildModel(key: BlueprintId | 'DEFAULT'): THREE.Group {
    const g = new THREE.Group();

    switch (key) {
      case 'POWER_PLANT': {
        // Base pad
        this.addWirePart(g, new THREE.BoxGeometry(2.0, 0.24, 1.35), [0, -0.58, 0]);
        // Twin cooling towers
        this.addWirePart(g, new THREE.CylinderGeometry(0.28, 0.44, 1.25, 10), [-0.5, 0.14, -0.08]);
        this.addWirePart(g, new THREE.CylinderGeometry(0.22, 0.36, 1.0, 10), [0.35, 0.02, -0.18]);
        // Reactor turbine hall
        this.addWirePart(g, new THREE.BoxGeometry(0.8, 0.48, 0.65), [0.32, -0.22, 0.32]);
        // High-voltage pylon
        this.addWirePart(g, new THREE.OctahedronGeometry(0.2, 0), [-0.5, 0.85, -0.08]);
        break;
      }
      case 'BARRACKS': {
        // Main armored bunker
        this.addWirePart(g, new THREE.BoxGeometry(1.9, 0.72, 1.25), [0, -0.24, 0]);
        // Sloped roof / upper command deck
        this.addWirePart(g, new THREE.CylinderGeometry(0.55, 0.88, 0.42, 4), [-0.25, 0.32, 0], [0, Math.PI / 4, 0]);
        // Entrance blast door bay
        this.addWirePart(g, new THREE.BoxGeometry(0.65, 0.48, 0.4), [0.55, -0.36, 0.68]);
        // Radar spire
        this.addWirePart(g, new THREE.CylinderGeometry(0.03, 0.06, 0.72, 6), [0.55, 0.45, -0.25]);
        this.addWirePart(g, new THREE.ConeGeometry(0.25, 0.18, 8), [0.55, 0.82, -0.25], [0.5, 0, 0]);
        break;
      }
      case 'WAR_FACTORY': {
        // Heavy assembly bay
        this.addWirePart(g, new THREE.BoxGeometry(2.1, 0.86, 1.45), [0, -0.18, 0]);
        // Angled hangar roof ridge
        this.addWirePart(g, new THREE.CylinderGeometry(0.45, 0.45, 2.0, 6), [0, 0.36, -0.05], [0, 0, Math.PI / 2]);
        // Vehicle exit ramp
        this.addWirePart(g, new THREE.BoxGeometry(0.95, 0.14, 0.65), [0, -0.58, 0.92], [0.22, 0, 0]);
        // Twin exhaust stacks
        this.addWirePart(g, new THREE.CylinderGeometry(0.1, 0.12, 0.65, 8), [-0.75, 0.56, -0.45]);
        this.addWirePart(g, new THREE.CylinderGeometry(0.1, 0.12, 0.65, 8), [0.75, 0.56, -0.45]);
        break;
      }
      case 'INFANTRY': {
        // Tactical chevron emblem + armored trooper silhouette
        this.addWirePart(g, new THREE.BoxGeometry(0.72, 0.88, 0.42), [0, -0.1, 0]);
        // Helmet / visor
        this.addWirePart(g, new THREE.DodecahedronGeometry(0.32, 0), [0, 0.62, 0]);
        // Pulse rifle diagonal
        this.addWirePart(g, new THREE.BoxGeometry(1.25, 0.14, 0.14), [0.25, 0.05, 0.36], [0, -0.18, 0.3]);
        // Base chevron rank bars
        this.addWirePart(g, new THREE.ConeGeometry(0.65, 0.25, 3), [0, -0.66, 0]);
        break;
      }
      case 'ROCKET_SQUAD': {
        // Twin AT missile launcher tube
        this.addWirePart(g, new THREE.CylinderGeometry(0.24, 0.24, 1.95, 8), [0, 0.15, 0], [0, 0, Math.PI / 2 - 0.18]);
        // Secondary pod
        this.addWirePart(g, new THREE.CylinderGeometry(0.16, 0.16, 1.55, 8), [0, -0.22, 0.22], [0, 0, Math.PI / 2 - 0.18]);
        // Warhead cone protruding front
        this.addWirePart(g, new THREE.ConeGeometry(0.22, 0.42, 8), [1.1, 0.35, 0], [0, 0, -Math.PI / 2 + 0.18]);
        // Targeting optic
        this.addWirePart(g, new THREE.BoxGeometry(0.35, 0.26, 0.28), [0.1, 0.52, 0.18]);
        break;
      }
      case 'LIGHT_TANK': {
        // Main armored chassis hull
        this.addWirePart(g, new THREE.BoxGeometry(1.75, 0.46, 1.1), [0, -0.32, 0]);
        // Left & right armored treads
        this.addWirePart(g, new THREE.BoxGeometry(1.9, 0.34, 0.32), [0, -0.44, 0.65]);
        this.addWirePart(g, new THREE.BoxGeometry(1.9, 0.34, 0.32), [0, -0.44, -0.65]);
        // Hexagonal turret
        this.addWirePart(g, new THREE.CylinderGeometry(0.46, 0.58, 0.38, 6), [-0.08, 0.1, 0]);
        // Main cannon barrel
        this.addWirePart(g, new THREE.CylinderGeometry(0.065, 0.085, 1.38, 8), [0.82, 0.14, 0], [0, 0, Math.PI / 2]);
        break;
      }
      case 'GUN_TURRET': {
        // Reinforced octagonal pillbox base
        this.addWirePart(g, new THREE.CylinderGeometry(0.82, 0.96, 0.56, 8), [0, -0.36, 0]);
        // Armored rotating turret cupola
        this.addWirePart(g, new THREE.CylinderGeometry(0.42, 0.54, 0.34, 8), [0, 0.1, 0]);
        // Twin parallel autocannon barrels
        this.addWirePart(g, new THREE.CylinderGeometry(0.055, 0.065, 1.15, 6), [0.68, 0.14, 0.16], [0, 0, Math.PI / 2]);
        this.addWirePart(g, new THREE.CylinderGeometry(0.055, 0.065, 1.15, 6), [0.68, 0.14, -0.16], [0, 0, Math.PI / 2]);
        // Rear ammo hopper & rangefinder
        this.addWirePart(g, new THREE.BoxGeometry(0.38, 0.28, 0.54), [-0.52, 0.14, 0]);
        break;
      }
      case 'LASER_OBELISK': {
        // Heavy trapezoidal base pedestal
        this.addWirePart(g, new THREE.CylinderGeometry(0.68, 0.96, 0.36, 4), [0, -0.56, 0], [0, Math.PI / 4, 0]);
        // Tall tapered obelisk spire
        this.addWirePart(g, new THREE.CylinderGeometry(0.14, 0.52, 1.42, 4), [0, 0.28, 0], [0, Math.PI / 4, 0]);
        // Glowing crystalline focus tip
        this.addWirePart(g, new THREE.OctahedronGeometry(0.24, 0), [0, 1.08, 0]);
        // Capacitor energy collar rings
        this.addWirePart(g, new THREE.TorusGeometry(0.42, 0.03, 6, 12), [0, 0.12, 0], [Math.PI / 2, 0, 0]);
        this.addWirePart(g, new THREE.TorusGeometry(0.28, 0.025, 6, 12), [0, 0.62, 0], [Math.PI / 2, 0, 0]);
        break;
      }
      case 'ION_UPLINK': {
        // Orbital control base deck
        this.addWirePart(g, new THREE.BoxGeometry(1.75, 0.36, 1.55), [0, -0.52, 0]);
        // Support gantry pedestal
        this.addWirePart(g, new THREE.CylinderGeometry(0.24, 0.36, 0.68, 8), [0, -0.04, -0.1]);
        // Wide parabolic orbital dish array
        this.addWirePart(g, new THREE.ConeGeometry(1.05, 0.45, 14, 1, true), [0, 0.54, 0.08], [Math.PI + 0.42, 0, 0]);
        this.addWirePart(g, new THREE.TorusGeometry(1.02, 0.03, 6, 20), [0, 0.68, 0.15], [Math.PI / 2 + 0.42, 0, 0]);
        // Central focal receiver needle
        this.addWirePart(g, new THREE.CylinderGeometry(0.035, 0.055, 0.72, 6), [0, 0.78, 0.22], [0.42, 0, 0]);
        this.addWirePart(g, new THREE.OctahedronGeometry(0.14, 0), [0, 1.08, 0.36]);
        break;
      }
      case 'AIRSTRIKE': {
        // Sleek delta-wing bomber silhouette
        this.addWirePart(g, new THREE.ConeGeometry(0.95, 1.85, 3), [0, 0.15, 0], [Math.PI / 2, 0, 0]);
        // Fuselage spine
        this.addWirePart(g, new THREE.BoxGeometry(0.32, 0.24, 1.5), [0, 0.22, -0.05]);
        // Twin tail fins
        this.addWirePart(g, new THREE.BoxGeometry(0.06, 0.42, 0.42), [-0.36, 0.35, -0.68], [0, 0, 0.35]);
        this.addWirePart(g, new THREE.BoxGeometry(0.06, 0.42, 0.42), [0.36, 0.35, -0.68], [0, 0, -0.35]);
        // Target lock ring below
        this.addWirePart(g, new THREE.TorusGeometry(0.55, 0.03, 6, 16), [0, -0.52, 0], [Math.PI / 2, 0, 0]);
        break;
      }
      case 'ION_CANNON': {
        // Orbital satellite emitter array + descending beam + ground target rings
        this.addWirePart(g, new THREE.OctahedronGeometry(0.36, 0), [0, 0.78, 0]);
        this.addWirePart(g, new THREE.BoxGeometry(1.9, 0.08, 0.44), [0, 0.78, 0]);
        this.addWirePart(g, new THREE.CylinderGeometry(0.09, 0.16, 1.45, 8), [0, 0.0, 0]);
        this.addWirePart(g, new THREE.TorusGeometry(0.52, 0.03, 6, 18), [0, -0.62, 0], [Math.PI / 2, 0, 0]);
        this.addWirePart(g, new THREE.TorusGeometry(0.92, 0.025, 6, 20), [0, -0.62, 0], [Math.PI / 2, 0, 0]);
        break;
      }
      default: {
        this.addWirePart(g, new THREE.IcosahedronGeometry(0.85, 1), [0, 0.05, 0]);
        break;
      }
    }

    return g;
  }

  public setBlueprint(blueprint: BlueprintId | null): void {
    const key: BlueprintId | 'DEFAULT' = blueprint ?? 'DEFAULT';
    if (this.currentBlueprint === key) return;
    this.currentBlueprint = key;
    this.clearModel();
    this.currentModel = this.buildModel(key);
    this.pivot.add(this.currentModel);

    // Accent color: cyan-white for Ion Cannon/Uplink, amber for Airstrike, phosphor green otherwise
    const col =
      key === 'ION_CANNON' || key === 'ION_UPLINK'
        ? 0x66f0ff
        : key === 'AIRSTRIKE'
          ? 0xffb000
          : 0x33ff66;
    this.lineMaterial.color.setHex(col);
    this.fillMaterial.color.setHex(col);
  }

  public render(dt: number, lowPower: boolean): void {
    if (!this.renderer) return;
    const rect = this.container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const curW = Math.max(120, Math.floor(rect.width));
    const curH = Math.max(96, Math.floor(rect.height));
    const domW = parseInt(this.renderer.domElement.style.width || '0', 10);
    const domH = parseInt(this.renderer.domElement.style.height || '0', 10);
    if (domW !== curW || domH !== curH) {
      this.resize();
    }
    this.elapsed += dt;
    this.pivot.rotation.y += dt * 0.68;
    this.pivot.position.y = Math.sin(this.elapsed * 2.4) * 0.06;
    this.gridRing.rotation.y -= dt * 0.25;

    // Subtle CRT phosphor scan flicker
    const flicker =
      0.86 +
      0.08 * Math.sin(this.elapsed * 23) +
      (lowPower && Math.sin(this.elapsed * 41) > 0.72 ? -0.38 : 0);
    this.lineMaterial.opacity = Math.max(0.25, Math.min(1, flicker));

    this.renderer.render(this.scene, this.camera);
  }
}
