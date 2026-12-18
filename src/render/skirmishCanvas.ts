import { getSector, getSectorDefenses, getStationedSquads, isDefenseOffline } from '../sim/engine';
import type {
  CombatFaction,
  DefenseEmplacement,
  DefenseType,
  GameState,
  SectorId,
  Squad,
  UnitType,
  VisualEvent,
} from '../sim/types';

interface Tracer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  life: number;
  maxLife: number;
}

interface Missile {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  arcHeight: number;
  color: string;
  life: number;
  maxLife: number;
  trail: Array<{ x: number; y: number }>;
}

interface MuzzleFlash {
  x: number;
  y: number;
  dir: 1 | -1;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface ObeliskBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

interface IonColumn {
  x: number;
  targetY: number;
  life: number;
  maxLife: number;
}

interface SkirmishExplosion {
  x: number;
  y: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

interface SkirmishParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  smoke?: boolean;
}

interface JetFlyover {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  bombsDropped: number;
  totalBombs: number;
}

const SECTOR_COORDS: Record<SectorId, string> = {
  'SEC-01': '34.18N 118.42W',
  'SEC-02': '34.31N 118.29W',
  'SEC-03': '34.22N 118.21W',
  'SEC-04': '34.11N 118.19W',
  'SEC-05': '34.20N 117.96W',
  'SEC-06': '34.08N 117.88W',
  'SEC-07': '34.28N 117.74W',
  'SEC-08': '34.12N 117.72W',
  'SEC-09': '34.20N 117.55W',
};

export class SkirmishViewportRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 400;
  private height = 240;
  private dpr = 1;
  private elapsed = 0;
  private ambientFireTimer = 0;
  private lastSectorId: SectorId | null = null;

  private tracers: Tracer[] = [];
  private missiles: Missile[] = [];
  private flashes: MuzzleFlash[] = [];
  private beams: ObeliskBeam[] = [];
  private ionColumns: IonColumn[] = [];
  private explosions: SkirmishExplosion[] = [];
  private particles: SkirmishParticle[] = [];
  private jets: JetFlyover[] = [];

  private shakeTime = 0;
  private shakeMagnitude = 0;
  private whiteoutAlpha = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D context for skirmish canvas.');
    }
    this.ctx = ctx;
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    }
  }

  public destroy(): void {
    this.resizeObserver?.disconnect();
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    const rect = (parent ?? this.canvas).getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const nextW = Math.max(200, Math.floor(rect.width));
    const nextH = Math.max(150, Math.floor(rect.height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (nextW === this.width && nextH === this.height && nextDpr === this.dpr && this.canvas.width > 0) {
      return;
    }
    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private clearVfx(): void {
    this.tracers.length = 0;
    this.missiles.length = 0;
    this.flashes.length = 0;
    this.beams.length = 0;
    this.ionColumns.length = 0;
    this.explosions.length = 0;
    this.particles.length = 0;
    this.jets.length = 0;
    this.shakeTime = 0;
    this.shakeMagnitude = 0;
    this.whiteoutAlpha = 0;
  }

  private getDefenseSlot(index: number, total: number, owner: CombatFaction): { x: number; y: number } {
    const x = owner === 'PLAYER' ? this.width * 0.1 : this.width * 0.9;
    const y = total === 1 ? this.height * 0.54 : index === 0 ? this.height * 0.36 : this.height * 0.72;
    return { x, y };
  }

  private spawnDefenseFire(
    attackerOwner: CombatFaction,
    defType: DefenseType,
    state: GameState
  ): void {
    const secId = state.selectedSectorId;
    const defs = getSectorDefenses(state, secId, attackerOwner);
    const matchingIdx = defs.findIndex((d) => d.type === defType);
    const idx = matchingIdx >= 0 ? matchingIdx : 0;
    const from = this.getDefenseSlot(idx, Math.max(1, defs.length), attackerOwner);

    const targetOwner: CombatFaction = attackerOwner === 'PLAYER' ? 'ENEMY' : 'PLAYER';
    const targets = getStationedSquads(state, secId, targetOwner);
    const tIdx = Math.floor(Math.random() * Math.max(1, targets.length));
    const to =
      targets.length > 0
        ? this.getSquadSlot(tIdx, targets.length, targetOwner, true)
        : { x: targetOwner === 'PLAYER' ? this.width * 0.24 : this.width * 0.76, y: this.height * 0.54 };

    const dir: 1 | -1 = attackerOwner === 'PLAYER' ? 1 : -1;

    if (defType === 'GUN_TURRET') {
      // Rapid twin-barrel autocannon tracers
      for (let i = 0; i < 4; i += 1) {
        const barrelY = i % 2 === 0 ? -4 : 4;
        const tx = to.x + (Math.random() - 0.5) * 14;
        const ty = to.y + (Math.random() - 0.5) * 18;
        this.tracers.push({
          x1: from.x + dir * 14,
          y1: from.y + barrelY,
          x2: tx,
          y2: ty,
          color: attackerOwner === 'PLAYER' ? '#FFE66D' : '#FF5544',
          width: 1.9,
          life: -i * 0.04,
          maxLife: 0.2,
        });
      }
      this.flashes.push({
        x: from.x + dir * 14,
        y: from.y - 3,
        dir,
        color: '#FFE66D',
        size: 8,
        life: 0,
        maxLife: 0.12,
      });
      this.flashes.push({
        x: from.x + dir * 14,
        y: from.y + 3,
        dir,
        color: '#FFE66D',
        size: 8,
        life: 0,
        maxLife: 0.12,
      });
      return;
    }

    // LASER_OBELISK thick high-contrast charging beam
    const tipX = from.x;
    const tipY = from.y - 16;
    this.beams.push({
      x1: tipX,
      y1: tipY,
      x2: to.x,
      y2: to.y,
      color: attackerOwner === 'PLAYER' ? '#33FF99' : '#FF2244',
      life: 0,
      maxLife: 0.44,
    });
    this.spawnExplosionBurst(to.x, to.y, 22, attackerOwner === 'PLAYER' ? '#66FFAA' : '#FF3344', 12);
  }

  private getSquadSlot(
    index: number,
    total: number,
    owner: CombatFaction,
    contested: boolean
  ): { x: number; y: number } {
    const cols = total > 4 ? 2 : 1;
    const rows = Math.ceil(Math.max(1, total) / cols);
    const col = Math.floor(index / rows);
    const row = index % rows;

    const topPad = 56;
    const bottomPad = 34;
    const usableH = Math.max(60, this.height - topPad - bottomPad);
    const y = topPad + ((row + 0.5) / rows) * usableH;

    let x: number;
    if (owner === 'PLAYER') {
      const base = contested ? this.width * 0.2 : this.width * 0.38;
      x = base + (col === 0 ? -16 : 26) + ((row % 2) * 10 - 5);
    } else {
      const base = contested ? this.width * 0.8 : this.width * 0.65;
      x = base + (col === 0 ? 16 : -26) + ((row % 2) * 10 - 5);
    }
    return { x, y };
  }

  private spawnWeaponVolley(
    attackerOwner: CombatFaction,
    unitType: UnitType,
    state: GameState
  ): void {
    const secId = state.selectedSectorId;
    const pSquads = getStationedSquads(state, secId, 'PLAYER');
    const eSquads = getStationedSquads(state, secId, 'ENEMY');
    const contested = pSquads.length > 0 && eSquads.length > 0;

    const attackers = attackerOwner === 'PLAYER' ? pSquads : eSquads;
    const defenders = attackerOwner === 'PLAYER' ? eSquads : pSquads;

    const matchingIdx = attackers.findIndex((s) => s.type === unitType);
    const atkIdx = matchingIdx >= 0 ? matchingIdx : Math.floor(Math.random() * Math.max(1, attackers.length));
    const defIdx = Math.floor(Math.random() * Math.max(1, defenders.length));

    const from =
      attackers.length > 0
        ? this.getSquadSlot(atkIdx, attackers.length, attackerOwner, contested)
        : { x: attackerOwner === 'PLAYER' ? this.width * 0.2 : this.width * 0.8, y: this.height * 0.55 };

    const targetOwner: CombatFaction = attackerOwner === 'PLAYER' ? 'ENEMY' : 'PLAYER';
    const to =
      defenders.length > 0
        ? this.getSquadSlot(defIdx, defenders.length, targetOwner, contested)
        : { x: targetOwner === 'PLAYER' ? this.width * 0.22 : this.width * 0.78, y: this.height * 0.55 };

    const dir: 1 | -1 = attackerOwner === 'PLAYER' ? 1 : -1;

    if (unitType === 'INFANTRY') {
      const count = 3;
      for (let i = 0; i < count; i += 1) {
        const oy = (Math.random() - 0.5) * 14;
        const ty = to.y + (Math.random() - 0.5) * 22;
        const tx = to.x + (Math.random() - 0.5) * 18;
        this.tracers.push({
          x1: from.x + dir * 10,
          y1: from.y + oy,
          x2: tx,
          y2: ty,
          color: attackerOwner === 'PLAYER' ? (i % 2 === 0 ? '#FFE66D' : '#33FF66') : '#FF5544',
          width: 1.5,
          life: -i * 0.05,
          maxLife: 0.22,
        });
        this.particles.push({
          x: tx,
          y: ty,
          vx: -dir * (18 + Math.random() * 28),
          vy: (Math.random() - 0.5) * 35,
          color: '#FFB000',
          size: 1.6,
          life: 0,
          maxLife: 0.22,
        });
      }
      this.flashes.push({
        x: from.x + dir * 10,
        y: from.y,
        dir,
        color: '#FFE66D',
        size: 6,
        life: 0,
        maxLife: 0.1,
      });
      return;
    }

    if (unitType === 'ROCKET_SQUAD') {
      this.missiles.push({
        sx: from.x + dir * 10,
        sy: from.y - 2,
        tx: to.x + (Math.random() - 0.5) * 16,
        ty: to.y + (Math.random() - 0.5) * 16,
        arcHeight: 24 + Math.random() * 22,
        color: attackerOwner === 'PLAYER' ? '#FFB000' : '#FF4444',
        life: 0,
        maxLife: 0.52,
        trail: [],
      });
      this.flashes.push({
        x: from.x + dir * 8,
        y: from.y - 2,
        dir,
        color: '#FFB000',
        size: 9,
        life: 0,
        maxLife: 0.14,
      });
      return;
    }

    // LIGHT_TANK heavy cannon shell + muzzle flash
    this.flashes.push({
      x: from.x + dir * 20,
      y: from.y - 4,
      dir,
      color: '#FFF2A6',
      size: 14,
      life: 0,
      maxLife: 0.16,
    });
    const tx = to.x + (Math.random() - 0.5) * 12;
    const ty = to.y + (Math.random() - 0.5) * 12;
    this.tracers.push({
      x1: from.x + dir * 20,
      y1: from.y - 4,
      x2: tx,
      y2: ty,
      color: attackerOwner === 'PLAYER' ? '#FFB000' : '#FF3333',
      width: 3.2,
      life: 0,
      maxLife: 0.24,
    });
    this.spawnExplosionBurst(tx, ty, 18, '#FFB000', 10);
  }

  private spawnExplosionBurst(
    x: number,
    y: number,
    maxRadius: number,
    color: string,
    particleCount: number
  ): void {
    this.explosions.push({
      x,
      y,
      maxRadius,
      color,
      life: 0,
      maxLife: 0.52,
    });

    for (let i = 0; i < particleCount; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 22 + Math.random() * 78;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FFB000' : '#FF3333',
        size: 1.8 + Math.random() * 2.4,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
      });
    }

    // Lingering thermal smoke puffs
    for (let i = 0; i < 4; i += 1) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 12,
        y: y + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 14,
        vy: -8 - Math.random() * 14,
        color: 'rgba(130, 170, 140, 0.45)',
        size: 5 + Math.random() * 5,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.4,
        smoke: true,
      });
    }
  }

  public pushEvent(event: VisualEvent, state: GameState): void {
    if (event.sectorId !== state.selectedSectorId) return;

    if (event.type === 'COMBAT_HIT') {
      const owner: CombatFaction = event.faction === 'ENEMY' ? 'ENEMY' : 'PLAYER';
      const uType: UnitType = event.unitType ?? 'INFANTRY';
      this.spawnWeaponVolley(owner, uType, state);
      return;
    }

    if (event.type === 'EXPLOSION') {
      const sideX =
        event.faction === 'PLAYER'
          ? this.width * (0.18 + Math.random() * 0.14)
          : this.width * (0.68 + Math.random() * 0.16);
      const sideY = this.height * (0.34 + Math.random() * 0.42);
      const power = event.intensity ?? 1;
      this.spawnExplosionBurst(sideX, sideY, 26 * power, power > 1.2 ? '#FFB000' : '#FF3333', Math.round(14 * power));
      if (power >= 1.2) {
        this.shakeTime = Math.max(this.shakeTime, 0.25);
        this.shakeMagnitude = Math.max(this.shakeMagnitude, 4);
      }
      return;
    }

    if (event.type === 'DEFENSE_FIRE') {
      const owner: CombatFaction = event.faction === 'ENEMY' ? 'ENEMY' : 'PLAYER';
      const dType: DefenseType = event.defenseType ?? 'GUN_TURRET';
      this.spawnDefenseFire(owner, dType, state);
      return;
    }

    if (event.type === 'ION_CANNON') {
      const strikeX = this.width * 0.68;
      const strikeY = this.height * 0.56;
      this.ionColumns.push({
        x: strikeX,
        targetY: strikeY,
        life: 0,
        maxLife: 1.25,
      });
      this.whiteoutAlpha = 0.88;
      this.shakeTime = 0.95;
      this.shakeMagnitude = 12;
      this.spawnExplosionBurst(strikeX, strikeY, 64, '#55EEFF', 28);
      this.spawnExplosionBurst(strikeX, strikeY, 44, '#FFFFFF', 18);
      // Rising heat-distortion particles
      for (let i = 0; i < 24; i += 1) {
        this.particles.push({
          x: strikeX + (Math.random() - 0.5) * 70,
          y: strikeY + (Math.random() - 0.5) * 35,
          vx: (Math.random() - 0.5) * 28,
          vy: -35 - Math.random() * 65,
          color: i % 2 === 0 ? '#A8FFFF' : '#FFFFFF',
          size: 2 + Math.random() * 2.4,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.6,
        });
      }
      return;
    }

    if (event.type === 'AIRSTRIKE') {
      // Spawn two Valkyrie-1 jets streaking across the viewport in echelon formation
      this.jets.push(
        {
          x1: -40,
          y1: this.height * 0.26,
          x2: this.width + 50,
          y2: this.height * 0.54,
          life: 0,
          maxLife: 0.78,
          bombsDropped: 0,
          totalBombs: 4,
        },
        {
          x1: -75,
          y1: this.height * 0.44,
          x2: this.width + 40,
          y2: this.height * 0.72,
          life: -0.1,
          maxLife: 0.78,
          bombsDropped: 0,
          totalBombs: 4,
        }
      );
      this.shakeTime = 0.65;
      this.shakeMagnitude = 7.5;
    }
  }

  public render(state: GameState, dt: number): void {
    this.elapsed += dt;
    const parent = this.canvas.parentElement ?? this.canvas;
    const rect = parent.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    if (Math.floor(rect.width) !== this.width || Math.floor(rect.height) !== this.height) {
      this.resize();
    }
    const sec = getSector(state, state.selectedSectorId);

    if (this.lastSectorId !== sec.id) {
      this.lastSectorId = sec.id;
      this.clearVfx();
    }

    const pSquads = getStationedSquads(state, sec.id, 'PLAYER');
    const eSquads = sec.scouted ? getStationedSquads(state, sec.id, 'ENEMY') : [];
    const pDefenses = getSectorDefenses(state, sec.id, 'PLAYER');
    const eDefenses = sec.scouted ? getSectorDefenses(state, sec.id, 'ENEMY') : [];
    const contested =
      sec.inCombat ||
      ((pSquads.length + pDefenses.length) > 0 &&
        (eSquads.length + eDefenses.length) > 0 &&
        (pSquads.length + eSquads.length) > 0);

    // Ambient live fire between 1s ticks while contested and running
    if (contested && state.speed > 0) {
      this.ambientFireTimer += dt * state.speed;
      if (this.ambientFireTimer >= 0.34) {
        this.ambientFireTimer = 0;
        if (pSquads.length > 0) {
          const sq = pSquads[Math.floor(Math.random() * pSquads.length)];
          this.spawnWeaponVolley('PLAYER', sq.type, state);
        }
        if (eSquads.length > 0) {
          const sq = eSquads[Math.floor(Math.random() * eSquads.length)];
          this.spawnWeaponVolley('ENEMY', sq.type, state);
        }
      }
    }

    const ctx = this.ctx;
    ctx.save();

    // Screen shake transform
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay = Math.min(1, this.shakeTime / 0.65);
      const sx = (Math.random() - 0.5) * 2 * this.shakeMagnitude * decay;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMagnitude * decay;
      ctx.translate(sx, sy);
    }

    // 1. Night-vision thermal satellite backdrop
    this.drawBackdrop(ctx, sec.id, contested, !sec.scouted);

    // 2. Stationary/combat silhouettes & entrenched flank defenses
    if (sec.scouted) {
      pDefenses.forEach((def, idx) => {
        const pos = this.getDefenseSlot(idx, pDefenses.length, 'PLAYER');
        this.drawDefenseSilhouette(ctx, state, def, pos.x, pos.y);
      });
      eDefenses.forEach((def, idx) => {
        const pos = this.getDefenseSlot(idx, eDefenses.length, 'ENEMY');
        this.drawDefenseSilhouette(ctx, state, def, pos.x, pos.y);
      });
      pSquads.forEach((sq, idx) => {
        const pos = this.getSquadSlot(idx, pSquads.length, 'PLAYER', contested);
        this.drawUnitSilhouette(ctx, sq, pos.x, pos.y, contested);
      });
      eSquads.forEach((sq, idx) => {
        const pos = this.getSquadSlot(idx, eSquads.length, 'ENEMY', contested);
        this.drawUnitSilhouette(ctx, sq, pos.x, pos.y, contested);
      });
    } else {
      this.drawDegradedOverlay(ctx);
    }

    // 3. 60fps skirmish VFX (tracers, missiles, obelisk beams, ion columns, explosions, jets)
    this.updateAndDrawVfx(ctx, dt);

    // 4. Slow thermal scan sweep bar (peaceful or subtle overlay)
    this.drawScanSweep(ctx, contested);

    // 5. Ion Cannon white-out flash overlay
    if (this.whiteoutAlpha > 0) {
      this.whiteoutAlpha = Math.max(0, this.whiteoutAlpha - dt * 2.1);
      ctx.save();
      ctx.fillStyle = `rgba(215, 252, 255, ${this.whiteoutAlpha})`;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.restore();
    }

    // 6. Satellite telemetry HUD overlay
    this.drawHudOverlay(
      ctx,
      state,
      contested,
      pSquads.length,
      eSquads.length,
      pDefenses.length + eDefenses.length
    );

    ctx.restore();
  }

  private drawDefenseSilhouette(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    def: DefenseEmplacement,
    x: number,
    y: number
  ): void {
    const isPlayer = def.owner === 'PLAYER';
    const offline = isDefenseOffline(state, def);
    const dir = isPlayer ? 1 : -1;
    const color = offline ? '#FFB000' : isPlayer ? '#33FF66' : '#FF3333';

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = offline ? 3 : 8;
    ctx.globalAlpha = offline ? 0.55 + 0.25 * Math.sin(this.elapsed * 8) : 1;

    if (def.type === 'GUN_TURRET') {
      // Octagonal reinforced bunker pillbox + twin barrels
      ctx.lineWidth = 1.6;
      ctx.fillStyle = isPlayer ? 'rgba(51, 255, 102, 0.2)' : 'rgba(255, 51, 51, 0.22)';
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = Math.cos(a) * 11;
        const py = Math.sin(a) * 11;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner turret dome + twin barrels
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(dir * 3, -3);
      ctx.lineTo(dir * 16, -3);
      ctx.moveTo(dir * 3, 3);
      ctx.lineTo(dir * 16, 3);
      ctx.stroke();
    } else {
      // LASER_OBELISK tall tapered spire + glowing crystal tip
      ctx.lineWidth = 1.6;
      ctx.fillStyle = offline
        ? 'rgba(255, 176, 0, 0.16)'
        : isPlayer
          ? 'rgba(51, 255, 102, 0.22)'
          : 'rgba(255, 51, 51, 0.26)';
      ctx.beginPath();
      ctx.moveTo(-9, 12);
      ctx.lineTo(9, 12);
      ctx.lineTo(4, -12);
      ctx.lineTo(-4, -12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Glowing crystal emitter apex
      ctx.fillStyle = offline ? '#FFB000' : isPlayer ? '#88FFCC' : '#FF6677';
      ctx.beginPath();
      ctx.moveTo(0, -21);
      ctx.lineTo(4.5, -14);
      ctx.lineTo(0, -10);
      ctx.lineTo(-4.5, -14);
      ctx.closePath();
      ctx.fill();
    }

    // HP micro-bar & label
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    const hpRatio = Math.max(0, def.hp / def.maxHp);
    ctx.fillStyle = 'rgba(6, 10, 8, 0.85)';
    ctx.fillRect(-13, 15, 26, 3);
    ctx.fillStyle = color;
    ctx.fillRect(-13, 15, Math.round(26 * hpRatio), 3);

    ctx.fillStyle = offline ? '#FFB000' : 'rgba(215, 240, 222, 0.85)';
    ctx.font = '8px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      offline ? 'OFFLINE' : def.type === 'LASER_OBELISK' ? 'OBELISK' : 'TURRET',
      0,
      26
    );
    ctx.restore();
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    sectorId: SectorId,
    contested: boolean,
    degraded: boolean
  ): void {
    ctx.fillStyle = contested ? '#0A0D0A' : '#050C07';
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle night-vision radial glow
    const grad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.52,
      20,
      this.width * 0.5,
      this.height * 0.52,
      this.width * 0.65
    );
    grad.addColorStop(0, contested ? 'rgba(255, 80, 40, 0.08)' : 'rgba(51, 255, 102, 0.09)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Satellite grid
    const step = 24;
    ctx.strokeStyle = degraded
      ? 'rgba(255, 176, 0, 0.08)'
      : contested
        ? 'rgba(255, 120, 70, 0.07)'
        : 'rgba(51, 255, 102, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= this.width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, this.height);
    }
    for (let y = 0; y <= this.height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(this.width, y + 0.5);
    }
    ctx.stroke();

    // Subtle sector terrain silhouettes (top-down tactical cover)
    ctx.save();
    ctx.strokeStyle = 'rgba(51, 255, 102, 0.14)';
    ctx.fillStyle = 'rgba(51, 255, 102, 0.04)';
    ctx.lineWidth = 1;

    if (sectorId === 'SEC-03') {
      // Central Bridge deck lines
      const by1 = this.height * 0.34;
      const by2 = this.height * 0.74;
      ctx.beginPath();
      ctx.moveTo(0, by1);
      ctx.lineTo(this.width, by1);
      ctx.moveTo(0, by2);
      ctx.lineTo(this.width, by2);
      ctx.stroke();
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(0, (by1 + by2) * 0.5);
      ctx.lineTo(this.width, (by1 + by2) * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (sectorId === 'SEC-02' || sectorId === 'SEC-04') {
      // Ore crystal field deposits
      const cx = this.width * 0.5;
      const cy = this.height * 0.56;
      for (let i = -2; i <= 2; i += 1) {
        const ox = cx + i * 26;
        const oy = cy + (i % 2 === 0 ? -12 : 14);
        ctx.beginPath();
        ctx.moveTo(ox, oy - 8);
        ctx.lineTo(ox + 7, oy);
        ctx.lineTo(ox, oy + 8);
        ctx.lineTo(ox - 7, oy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // HQ bunker fortifications
      const bx = sectorId === 'SEC-01' ? this.width * 0.16 : this.width * 0.84;
      ctx.strokeRect(bx - 28, this.height * 0.36, 56, this.height * 0.36);
    }

    // Center engagement line when contested
    if (contested) {
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = 'rgba(255, 51, 51, 0.22)';
      ctx.beginPath();
      ctx.moveTo(this.width * 0.5, 30);
      ctx.lineTo(this.width * 0.5, this.height - 20);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawUnitSilhouette(
    ctx: CanvasRenderingContext2D,
    sq: Squad,
    x: number,
    y: number,
    contested: boolean
  ): void {
    const isPlayer = sq.owner === 'PLAYER';
    const color = isPlayer ? '#33FF66' : '#FF3333';
    const dir = isPlayer ? 1 : -1;
    const jitter = contested ? Math.sin(this.elapsed * 14 + y) * 1.2 : 0;

    ctx.save();
    ctx.translate(x + jitter, y);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;

    if (sq.type === 'INFANTRY') {
      // 3-trooper infantry chevron cluster
      const offsets = [
        [0, -7],
        [dir * 7, 0],
        [0, 7],
      ];
      for (const [ox, oy] of offsets) {
        ctx.beginPath();
        ctx.arc(ox, oy, 2.7, 0, Math.PI * 2);
        ctx.fill();
        // Directional rifle chevron
        ctx.beginPath();
        ctx.moveTo(ox + dir * 2, oy);
        ctx.lineTo(ox + dir * 7, oy);
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    } else if (sq.type === 'ROCKET_SQUAD') {
      // Rocket team + shoulder-mounted launcher tube
      ctx.beginPath();
      ctx.arc(-dir * 3, -4, 3, 0, Math.PI * 2);
      ctx.arc(-dir * 5, 5, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-dir * 6, -4);
      ctx.lineTo(dir * 11, -6);
      ctx.stroke();
      // Rocket tip diamond
      ctx.fillStyle = '#FFB000';
      ctx.fillRect(dir * 10 - 1.5, -7.5, 3, 3);
    } else {
      // LIGHT_TANK hull + treads + turret + barrel
      ctx.lineWidth = 1.4;
      ctx.fillStyle = isPlayer ? 'rgba(51, 255, 102, 0.25)' : 'rgba(255, 51, 51, 0.28)';
      ctx.fillRect(-13, -7, 26, 14);
      ctx.strokeRect(-13, -7, 26, 14);
      // Treads
      ctx.fillStyle = color;
      ctx.fillRect(-14, -9, 28, 3);
      ctx.fillRect(-14, 6, 28, 3);
      // Turret + cannon barrel
      ctx.beginPath();
      ctx.arc(-dir * 1, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dir * 20, 0);
      ctx.stroke();
    }

    // Micro HP bar & callsign under silhouette
    ctx.shadowBlur = 0;
    const hpRatio = Math.max(0, sq.hp / sq.maxHp);
    ctx.fillStyle = 'rgba(6, 10, 8, 0.85)';
    ctx.fillRect(-14, 12, 28, 3);
    ctx.fillStyle = color;
    ctx.fillRect(-14, 12, Math.round(28 * hpRatio), 3);

    ctx.fillStyle = 'rgba(215, 240, 222, 0.85)';
    ctx.font = '8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(sq.callsign, 0, 23);

    ctx.restore();
  }

  private updateAndDrawVfx(ctx: CanvasRenderingContext2D, dt: number): void {
    // Muzzle flashes
    for (let i = this.flashes.length - 1; i >= 0; i -= 1) {
      const f = this.flashes[i];
      f.life += dt;
      if (f.life >= f.maxLife) {
        this.flashes.splice(i, 1);
        continue;
      }
      const alpha = 1 - f.life / f.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = f.color;
      ctx.shadowColor = f.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.x + f.dir * f.size, f.y - f.size * 0.45);
      ctx.lineTo(f.x + f.dir * f.size * 1.25, f.y);
      ctx.lineTo(f.x + f.dir * f.size, f.y + f.size * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Gunfire tracers & heavy tank shells
    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const t = this.tracers[i];
      t.life += dt;
      if (t.life < 0) continue;
      if (t.life >= t.maxLife) {
        this.tracers.splice(i, 1);
        continue;
      }
      const p = t.life / t.maxLife;
      const head = Math.min(1, p * 1.35);
      const tail = Math.max(0, head - 0.38);
      const xA = t.x1 + (t.x2 - t.x1) * tail;
      const yA = t.y1 + (t.y2 - t.y1) * tail;
      const xB = t.x1 + (t.x2 - t.x1) * head;
      const yB = t.y1 + (t.y2 - t.y1) * head;

      ctx.save();
      ctx.globalAlpha = 1 - p * 0.6;
      ctx.strokeStyle = t.color;
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 8;
      ctx.lineWidth = t.width;
      ctx.beginPath();
      ctx.moveTo(xA, yA);
      ctx.lineTo(xB, yB);
      ctx.stroke();
      ctx.restore();
    }

    // Arcing smoke-trail missiles (Rocket Squads)
    for (let i = this.missiles.length - 1; i >= 0; i -= 1) {
      const m = this.missiles[i];
      m.life += dt;
      const t = Math.min(1, m.life / m.maxLife);
      const mx = m.sx + (m.tx - m.sx) * t;
      const my = m.sy + (m.ty - m.sy) * t - Math.sin(t * Math.PI) * m.arcHeight;
      m.trail.push({ x: mx, y: my });
      if (m.trail.length > 14) m.trail.shift();

      ctx.save();
      if (m.trail.length > 1) {
        ctx.strokeStyle = 'rgba(185, 220, 195, 0.48)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.trail[0].x, m.trail[0].y);
        for (let j = 1; j < m.trail.length; j += 1) {
          ctx.lineTo(m.trail[j].x, m.trail[j].y);
        }
        ctx.stroke();
      }
      ctx.fillStyle = m.color;
      ctx.shadowColor = m.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(mx, my, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (m.life >= m.maxLife) {
        this.spawnExplosionBurst(m.tx, m.ty, 20, '#FFB000', 10);
        this.missiles.splice(i, 1);
      }
    }

    // Airstrike fast jet silhouettes + carpet-bomb shockwaves
    for (let i = this.jets.length - 1; i >= 0; i -= 1) {
      const j = this.jets[i];
      j.life += dt;
      if (j.life < 0) continue;
      if (j.life >= j.maxLife) {
        this.jets.splice(i, 1);
        continue;
      }
      const t = j.life / j.maxLife;
      const jx = j.x1 + (j.x2 - j.x1) * t;
      const jy = j.y1 + (j.y2 - j.y1) * t;
      const ang = Math.atan2(j.y2 - j.y1, j.x2 - j.x1);

      const expectedBombs = Math.floor(t * (j.totalBombs + 1));
      while (j.bombsDropped < expectedBombs && j.bombsDropped < j.totalBombs) {
        j.bombsDropped += 1;
        const bx = Math.max(24, Math.min(this.width - 24, jx + (Math.random() - 0.5) * 26));
        const by = Math.max(36, Math.min(this.height - 24, jy + 18 + (Math.random() - 0.5) * 24));
        this.spawnExplosionBurst(bx, by, 34, j.bombsDropped % 2 === 0 ? '#FF3333' : '#FFB000', 14);
      }

      ctx.save();
      // Contrail streaks
      ctx.strokeStyle = 'rgba(255, 176, 0, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(j.x1, j.y1);
      ctx.lineTo(jx, jy);
      ctx.stroke();

      // Delta-wing jet silhouette
      ctx.translate(jx, jy);
      ctx.rotate(ang);
      ctx.fillStyle = '#33FF66';
      ctx.shadowColor = '#33FF66';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-10, -13);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 13);
      ctx.closePath();
      ctx.fill();

      // Afterburner glow
      ctx.fillStyle = '#FFB000';
      ctx.beginPath();
      ctx.moveTo(-6, -3);
      ctx.lineTo(-18, 0);
      ctx.lineTo(-6, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Laser Obelisk high-contrast charging beams
    for (let i = this.beams.length - 1; i >= 0; i -= 1) {
      const b = this.beams[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.beams.splice(i, 1);
        continue;
      }
      const t = b.life / b.maxLife;
      ctx.save();
      if (t < 0.28) {
        // Crystal tip charge flare
        const r = 4 + (t / 0.28) * 9;
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(b.x1, b.y1, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Searing outer glow + white-hot core beam
        const fade = Math.max(0, 1 - (t - 0.28) / 0.72);
        ctx.globalAlpha = fade;
        ctx.strokeStyle = b.color;
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 16;
        ctx.lineWidth = 6 * fade + 1.5;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.2 * fade + 0.5;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Orbital Ion Cannon descending vertical laser column
    for (let i = this.ionColumns.length - 1; i >= 0; i -= 1) {
      const col = this.ionColumns[i];
      col.life += dt;
      if (col.life >= col.maxLife) {
        this.ionColumns.splice(i, 1);
        continue;
      }
      const t = col.life / col.maxLife;
      const descend = Math.min(1, t / 0.16);
      const bottomY = col.targetY * descend;
      const fade = t < 0.4 ? 1 : Math.max(0, 1 - (t - 0.4) / 0.6);
      const beamW = (28 + Math.sin(this.elapsed * 45) * 4) * fade;

      ctx.save();
      // Outer cyan ionization aura
      const grad = ctx.createLinearGradient(col.x - beamW * 1.4, 0, col.x + beamW * 1.4, 0);
      grad.addColorStop(0, 'rgba(85, 238, 255, 0)');
      grad.addColorStop(0.35, `rgba(85, 238, 255, ${0.48 * fade})`);
      grad.addColorStop(0.5, `rgba(255, 255, 255, ${0.95 * fade})`);
      grad.addColorStop(0.65, `rgba(85, 238, 255, ${0.48 * fade})`);
      grad.addColorStop(1, 'rgba(85, 238, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(col.x - beamW * 1.4, 0, beamW * 2.8, bottomY);

      // Blinding white core shaft
      ctx.fillStyle = `rgba(255, 255, 255, ${0.95 * fade})`;
      ctx.fillRect(col.x - beamW * 0.28, 0, beamW * 0.56, bottomY);

      // Ground thermal crater glow
      if (descend >= 0.95) {
        ctx.fillStyle = `rgba(140, 250, 255, ${0.65 * fade})`;
        ctx.beginPath();
        ctx.ellipse(col.x, col.targetY, beamW * 1.6, beamW * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Expanding shockwaves
    for (let i = this.explosions.length - 1; i >= 0; i -= 1) {
      const ex = this.explosions[i];
      ex.life += dt;
      if (ex.life >= ex.maxLife) {
        this.explosions.splice(i, 1);
        continue;
      }
      const t = ex.life / ex.maxLife;
      const r = 4 + (ex.maxRadius - 4) * (1 - Math.pow(1 - t, 3));
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = ex.color;
      ctx.lineWidth = 2.4 * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(ex.x, ex.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = ex.color;
      ctx.globalAlpha = (1 - t) * 0.22;
      ctx.fill();
      ctx.restore();
    }

    // Debris & smoke particles
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= p.smoke ? 0.97 : 0.92;
      p.vy *= p.smoke ? 0.97 : 0.92;
      const alpha = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = p.smoke ? alpha * 0.45 : alpha;
      ctx.fillStyle = p.color;
      if (p.smoke) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + (1 - alpha) * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      }
      ctx.restore();
    }
  }

  private drawScanSweep(ctx: CanvasRenderingContext2D, contested: boolean): void {
    const period = contested ? 3.2 : 4.8;
    const y = ((this.elapsed % period) / period) * (this.height + 40) - 20;
    const grad = ctx.createLinearGradient(0, y - 26, 0, y + 4);
    grad.addColorStop(0, 'rgba(51, 255, 102, 0)');
    grad.addColorStop(0.85, contested ? 'rgba(255, 176, 0, 0.12)' : 'rgba(51, 255, 102, 0.16)');
    grad.addColorStop(1, contested ? 'rgba(255, 176, 0, 0.35)' : 'rgba(51, 255, 102, 0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y - 26, this.width, 30);
  }

  private drawDegradedOverlay(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (let i = 0; i < 42; i += 1) {
      const rx = Math.random() * this.width;
      const ry = Math.random() * this.height;
      ctx.fillStyle = 'rgba(255, 176, 0, 0.16)';
      ctx.fillRect(rx, ry, 10 + Math.random() * 28, 1.5);
    }
    ctx.fillStyle = '#FFB000';
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SATELLITE TELEMETRY DEGRADED // LOW POWER', this.width * 0.5, this.height * 0.52);
    ctx.restore();
  }

  private drawHudOverlay(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    contested: boolean,
    friendlyCount: number,
    hostileCount: number,
    defenseCount: number
  ): void {
    const sec = getSector(state, state.selectedSectorId);
    ctx.save();

    // Corner framing ticks
    ctx.strokeStyle = contested ? 'rgba(255, 51, 51, 0.65)' : 'rgba(51, 255, 102, 0.45)';
    ctx.lineWidth = 1.5;
    const m = 8;
    const len = 10;
    const corners: Array<[number, number, number, number]> = [
      [m, m, 1, 1],
      [this.width - m, m, -1, 1],
      [m, this.height - m, 1, -1],
      [this.width - m, this.height - m, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * len, cy);
      ctx.stroke();
    }

    // Top-left sector coordinates
    ctx.fillStyle = 'rgba(51, 255, 102, 0.9)';
    ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${sec.id} · ${sec.shortLabel} // ${SECTOR_COORDS[sec.id]}`, 14, 20);

    // Top-right feed status
    ctx.textAlign = 'right';
    if (!sec.scouted) {
      ctx.fillStyle = '#FFB000';
      ctx.fillText('SIG DEGRADED', this.width - 14, 20);
    } else if (contested) {
      const blink = Math.floor(this.elapsed * 3) % 2 === 0;
      ctx.fillStyle = blink ? '#FF3333' : '#FFB000';
      ctx.fillText('● LIVE ENGAGEMENT', this.width - 14, 20);
    } else {
      ctx.fillStyle = 'rgba(51, 255, 102, 0.72)';
      ctx.fillText('NVG SCAN // PEACEFUL', this.width - 14, 20);
    }

    // Bottom status bar
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(170, 205, 180, 0.75)';
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    const forceSummary = !sec.scouted
      ? `GARRISON: F:${friendlyCount} | H:???`
      : `GARRISON: F:${friendlyCount} | H:${hostileCount}${defenseCount > 0 ? ` | DEF:${defenseCount}` : ''}`;
    ctx.fillText(forceSummary, 14, this.height - 11);

    ctx.textAlign = 'right';
    ctx.fillText('OPTICAL SAT-04 · 60FPS', this.width - 14, this.height - 11);

    ctx.restore();
  }
}
