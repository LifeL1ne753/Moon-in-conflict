import type * as ThreeNS from 'three';
import {
  resolveOwnerColor,
  type OwnerColorMap,
  type TeamColorPreset
} from '../config/themes';
import { isBuildingVisibleTo, isUnitVisibleTo } from '../simulation/fogOfWar';
import type { ISimulationSession } from '../simulation/sessionInterface';
import { isEnemyTeamOwner } from '../simulation/teams';
import type { OwnerId, PlanetId } from '../types/game';
import { buildStarPositions, createEarthTexture, createMoonTexture } from './orbitTextures';

type ThreeModule = typeof ThreeNS;

export interface OrbitViewCallbacks {
  onZoomIntoPlanet: (planet: PlanetId) => void;
  onClose: () => void;
}

/**
 * On-Demand 3D-Orbit-Ansicht gemäß docs/01, docs/05 & docs/07:
 * - Lädt Three.js erst beim Öffnen dynamisch via `import('three')`.
 * - Zeigt Erde und Mond als drehbare 3D-Kugeln mit vereinfachten Basis-/Einheiten-Markierungen.
 * - Direkter Klick/Tipp auf Erde/Mond oder Hineinzoomen wechselt zurück in die 2D-Ansicht.
 */
export class OrbitView3D {
  private readonly overlayEl = document.getElementById('orbit-overlay') as HTMLDivElement;
  private readonly canvasHost = document.getElementById('orbit-canvas-host') as HTMLDivElement;
  private readonly statusEl = document.getElementById('orbit-status') as HTMLDivElement;
  private readonly btnEarth = document.getElementById('btn-orbit-earth') as HTMLButtonElement;
  private readonly btnMoon = document.getElementById('btn-orbit-moon') as HTMLButtonElement;
  private readonly btnClose = document.getElementById('btn-orbit-close') as HTMLButtonElement;

  private readonly callbacks: OrbitViewCallbacks;

  private THREE: ThreeModule | null = null;
  private renderer: ThreeNS.WebGLRenderer | null = null;
  private scene: ThreeNS.Scene | null = null;
  private camera: ThreeNS.PerspectiveCamera | null = null;
  private earthMesh: ThreeNS.Mesh | null = null;
  private moonMesh: ThreeNS.Mesh | null = null;
  private earthMarkers: ThreeNS.Group | null = null;
  private moonMarkers: ThreeNS.Group | null = null;
  private transitGroup: ThreeNS.Group | null = null;

  private isOpen = false;
  private rafId = 0;
  private yaw = 0.4;
  private pitch = 0.24;
  private distance = 8.4;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = 0;

  private sessionRef: ISimulationSession | null = null;
  private playerColorRef: TeamColorPreset | null = null;
  private opponentColorRef: TeamColorPreset | null = null;
  private ownerColorsRef: OwnerColorMap | undefined = undefined;

  constructor(callbacks: OrbitViewCallbacks) {
    this.callbacks = callbacks;
    this.btnEarth.addEventListener('click', () => this.selectAndZoom('earth'));
    this.btnMoon.addEventListener('click', () => this.selectAndZoom('moon'));
    this.btnClose.addEventListener('click', () => this.close());
  }

  get openState(): boolean {
    return this.isOpen;
  }

  async open(
    session: ISimulationSession,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    ownerColors?: OwnerColorMap
  ): Promise<void> {
    this.sessionRef = session;
    this.playerColorRef = playerColor;
    this.opponentColorRef = opponentColor;
    this.ownerColorsRef = ownerColors;

    this.overlayEl.classList.remove('hidden');
    this.isOpen = true;

    if (!this.THREE) {
      this.statusEl.textContent = 'Lade 3D-Orbit-Engine (Three.js On-Demand)...';
      this.THREE = await import('three');
      this.initScene(this.THREE);
    }

    this.handleResize();
    this.syncTacticalMarkers();
    this.statusEl.textContent =
      'Ziehen: Orbit drehen · Klick auf Erde/Mond oder Mausrad-Zoom: zurück ins 2D-Gefecht';
    this.startLoop();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlayEl.classList.add('hidden');
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.callbacks.onClose();
  }

  private selectAndZoom(planet: PlanetId): void {
    this.close();
    this.callbacks.onZoomIntoPlanet(planet);
  }

  private initScene(THREE: ThreeModule): void {
    const w = this.canvasHost.clientWidth || window.innerWidth;
    const h = this.canvasHost.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x050811, 1);
    this.canvasHost.innerHTML = '';
    this.canvasHost.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 120);

    scene.add(new THREE.AmbientLight(0x8fa6c9, 0.78));
    const sunLight = new THREE.DirectionalLight(0xffffff, 1.55);
    sunLight.position.set(10, 6, 8);
    scene.add(sunLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rimLight.position.set(-8, -4, -6);
    scene.add(rimLight);

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(buildStarPositions(700), 3));
    scene.add(
      new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.12, transparent: true, opacity: 0.85 })
      )
    );

    const earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.95, 42, 32),
      new THREE.MeshStandardMaterial({
        map: new THREE.CanvasTexture(createEarthTexture()),
        roughness: 0.78,
        metalness: 0.08
      })
    );
    earthMesh.position.set(-1.9, 0, 0);
    earthMesh.userData.planet = 'earth';
    scene.add(earthMesh);

    earthMesh.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(2.04, 32, 24),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.14,
          side: THREE.BackSide
        })
      )
    );

    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 36, 26),
      new THREE.MeshStandardMaterial({
        map: new THREE.CanvasTexture(createMoonTexture()),
        roughness: 0.92,
        metalness: 0.05
      })
    );
    moonMesh.position.set(2.45, 0.35, -0.3);
    moonMesh.userData.planet = 'moon';
    scene.add(moonMesh);

    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-1.9, 0, 0),
      new THREE.Vector3(0.3, 1.55, 0.4),
      new THREE.Vector3(2.45, 0.35, -0.3)
    );
    scene.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(36)),
        new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.35 })
      )
    );

    this.earthMarkers = new THREE.Group();
    earthMesh.add(this.earthMarkers);
    this.moonMarkers = new THREE.Group();
    moonMesh.add(this.moonMarkers);
    this.transitGroup = new THREE.Group();
    scene.add(this.transitGroup);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.earthMesh = earthMesh;
    this.moonMesh = moonMesh;

    this.bindCanvasEvents(renderer.domElement);
    window.addEventListener('resize', () => this.handleResize());
  }

  private bindCanvasEvents(dom: HTMLCanvasElement): void {
    dom.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragMoved = 0;
      dom.setPointerCapture(e.pointerId);
    });

    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      this.dragMoved += Math.hypot(dx, dy);
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.yaw -= dx * 0.007;
      this.pitch = Math.max(-1.05, Math.min(1.05, this.pitch + dy * 0.006));
    });

    dom.addEventListener('pointerup', (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.dragMoved < 10) this.pickPlanetAt(e.clientX, e.clientY);
    });

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.distance = Math.max(4.4, Math.min(13.5, this.distance + e.deltaY * 0.004));
        if (this.distance <= 4.5 && this.sessionRef) {
          this.selectAndZoom(this.sessionRef.activePlanet);
        }
      },
      { passive: false }
    );
  }

  private pickPlanetAt(clientX: number, clientY: number): void {
    if (!this.THREE || !this.camera || !this.renderer || !this.earthMesh || !this.moonMesh) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new this.THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new this.THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.camera);
    const hits = raycaster.intersectObjects([this.earthMesh, this.moonMesh], false);
    if (hits.length > 0) {
      const planet = hits[0].object.userData.planet as PlanetId | undefined;
      if (planet) this.selectAndZoom(planet);
    }
  }

  private syncTacticalMarkers(): void {
    if (
      !this.THREE ||
      !this.sessionRef ||
      !this.playerColorRef ||
      !this.opponentColorRef ||
      !this.earthMarkers ||
      !this.moonMarkers ||
      !this.transitGroup
    ) {
      return;
    }

    const THREE = this.THREE;
    const session = this.sessionRef;
    const colorFor = (owner: OwnerId) =>
      new THREE.Color(
        resolveOwnerColor(owner, this.ownerColorsRef, this.playerColorRef!, this.opponentColorRef!).highlight
      );

    const populateGlobe = (planet: PlanetId, group: ThreeNS.Group, radius: number) => {
      group.clear();
      const world = session.planets[planet];
      const fog = world.fog.player;
      const revealMoonHq = session.isEnemyMoonHqRevealedToPlayer();

      const placeDot = (nx: number, ny: number, color: ThreeNS.Color, size: number) => {
        const lon = (nx - 0.5) * Math.PI * 1.45;
        const lat = (0.5 - ny) * Math.PI * 0.72;
        const r = radius + 0.04;
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(size, 8, 8),
          new THREE.MeshBasicMaterial({ color })
        );
        mesh.position.set(
          r * Math.cos(lat) * Math.sin(lon),
          r * Math.sin(lat),
          r * Math.cos(lat) * Math.cos(lon)
        );
        group.add(mesh);
      };

      for (const b of world.buildings) {
        if (isEnemyTeamOwner(b.owner) && !isBuildingVisibleTo(b, fog, world.map, revealMoonHq)) continue;
        placeDot(
          (b.footprint.minX + b.widthTiles * 0.5) / world.map.cols,
          (b.footprint.minY + b.heightTiles * 0.5) / world.map.rows,
          colorFor(b.owner),
          b.type === 'hq' || b.type === 'moon_outpost' ? 0.095 : 0.052
        );
      }

      for (const u of world.units) {
        if (isEnemyTeamOwner(u.owner) && !isUnitVisibleTo(u, fog, world.map)) continue;
        placeDot(
          u.x / world.map.worldWidth,
          u.y / world.map.worldHeight,
          colorFor(u.owner),
          0.036
        );
      }
    };

    populateGlobe('earth', this.earthMarkers, 1.95);
    populateGlobe('moon', this.moonMarkers, 1.15);

    this.transitGroup.clear();
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-1.9, 0, 0),
      new THREE.Vector3(0.3, 1.55, 0.4),
      new THREE.Vector3(2.45, 0.35, -0.3)
    );
    for (const m of session.orbitalMissions) {
      const progress = 1 - m.remainingSec / Math.max(1, m.totalSec);
      const t = m.fromPlanet === 'earth' ? progress : 1 - progress;
      const ship = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.11, 0),
        new THREE.MeshBasicMaterial({ color: colorFor(m.unit.owner) })
      );
      ship.position.copy(curve.getPoint(Math.max(0, Math.min(1, t))));
      this.transitGroup.add(ship);
    }
  }

  private startLoop(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    let lastMarkerSync = 0;

    const tick = (nowMs: number) => {
      if (!this.isOpen || !this.renderer || !this.scene || !this.camera) return;
      if (nowMs - lastMarkerSync > 350) {
        lastMarkerSync = nowMs;
        this.syncTacticalMarkers();
      }
      if (this.earthMesh) this.earthMesh.rotation.y += 0.0022;
      if (this.moonMesh) this.moonMesh.rotation.y += 0.0032;

      this.camera.position.set(
        Math.sin(this.yaw) * Math.cos(this.pitch) * this.distance,
        Math.sin(this.pitch) * this.distance,
        Math.cos(this.yaw) * Math.cos(this.pitch) * this.distance
      );
      this.camera.lookAt(0.25, 0.1, 0);
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private handleResize(): void {
    if (!this.renderer || !this.camera) return;
    const w = this.canvasHost.clientWidth || window.innerWidth;
    const h = this.canvasHost.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }
}
