import { getSector, getSectorDefenses, isDefenseOffline } from '../sim/engine';
import type { Faction, GameState, SectorId, VisualEvent } from '../sim/types';

interface LaserEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
}

interface ShockwaveEffect {
  x: number;
  y: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

interface ParticleEffect {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

interface BomberEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  targetX: number;
  targetY: number;
  life: number;
  maxLife: number;
}

export interface TacticalCanvasCallbacks {
  onSelectSector: (sectorId: SectorId) => void;
  onDeployToSector: (targetSectorId: SectorId) => void;
  onTriggerTargeting: (sectorId: SectorId) => void;
  onCancelTargeting: () => void;
  onRadarSweep?: () => void;
}

const FACTION_COLORS: Record<Faction, string> = {
  PLAYER: '#33FF66',
  ENEMY: '#FF3333',
  NEUTRAL: '#FFB000',
};

export class TacticalCanvasRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: TacticalCanvasCallbacks;
  private width = 400;
  private height = 360;
  private dpr = 1;
  private radarAngle = 0;
  private elapsed = 0;
  private hoveredSectorId: SectorId | null = null;
  private lastState: GameState | null = null;

  private lasers: LaserEffect[] = [];
  private shockwaves: ShockwaveEffect[] = [];
  private particles: ParticleEffect[] = [];
  private bombers: BomberEffect[] = [];
  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: TacticalCanvasCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D context for tactical canvas.');
    }
    this.ctx = ctx;
    this.callbacks = callbacks;

    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    }

    this.bindInputEvents();
  }

  public destroy(): void {
    this.resizeObserver?.disconnect();
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    const rect = (parent ?? this.canvas).getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const nextW = Math.max(200, Math.floor(rect.width));
    const nextH = Math.max(160, Math.floor(rect.height));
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

  private getNodePos(state: GameState, sectorId: SectorId): { x: number; y: number } {
    const node = getSector(state, sectorId);
    const count = state.sectorOrder.length;
    const padX = count >= 9 ? 34 : count >= 7 ? 38 : 46;
    const padY = count >= 9 ? 36 : count >= 7 ? 40 : 44;
    return {
      x: padX + node.x * (this.width - padX * 2),
      y: padY + node.y * (this.height - padY * 2),
    };
  }

  private hitTestSector(clientX: number, clientY: number): SectorId | null {
    if (!this.lastState) return null;
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const baseRadius = this.lastState.sectorOrder.length >= 9 ? 25 : 32;
    const hitRadius = this.width <= 540 ? Math.max(baseRadius, 32) : baseRadius;

    let bestId: SectorId | null = null;
    let bestDistSq = hitRadius * hitRadius;
    for (const id of this.lastState.sectorOrder) {
      const pos = this.getNodePos(this.lastState, id);
      const dx = mx - pos.x;
      const dy = my - pos.y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        bestId = id;
      }
    }
    return bestId;
  }

  private bindInputEvents(): void {
    this.canvas.addEventListener('mousemove', (e) => {
      const hit = this.hitTestSector(e.clientX, e.clientY);
      this.hoveredSectorId = hit;
      if (this.lastState?.targetingPower) {
        this.canvas.style.cursor = 'crosshair';
      } else {
        this.canvas.style.cursor = hit ? 'pointer' : 'default';
      }
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.hoveredSectorId = null;
      this.canvas.style.cursor = 'default';
    });

    this.canvas.addEventListener('click', (e) => {
      if (!this.lastState) return;
      const hit = this.hitTestSector(e.clientX, e.clientY);
      if (this.lastState.targetingPower) {
        if (hit) {
          this.callbacks.onTriggerTargeting(hit);
        } else {
          this.callbacks.onCancelTargeting();
        }
        return;
      }
      if (!hit) return;
      if (e.shiftKey && hit !== this.lastState.selectedSectorId) {
        this.callbacks.onDeployToSector(hit);
        return;
      }
      this.callbacks.onSelectSector(hit);
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!this.lastState) return;
      if (this.lastState.targetingPower) {
        this.callbacks.onCancelTargeting();
        return;
      }
      const hit = this.hitTestSector(e.clientX, e.clientY);
      if (hit && hit !== this.lastState.selectedSectorId) {
        this.callbacks.onDeployToSector(hit);
      }
    });
  }

  public pushEvent(event: VisualEvent, state: GameState): void {
    const pos = this.getNodePos(state, event.sectorId);

    switch (event.type) {
      case 'LASER': {
        const count = Math.min(8, Math.max(3, Math.round((event.intensity ?? 1) * 4)));
        for (let i = 0; i < count; i += 1) {
          const angle = Math.random() * Math.PI * 2;
          const dist = 16 + Math.random() * 18;
          const x1 = pos.x + Math.cos(angle) * dist;
          const y1 = pos.y + Math.sin(angle) * dist;
          const x2 = pos.x - Math.cos(angle) * (dist * 0.65) + (Math.random() - 0.5) * 14;
          const y2 = pos.y - Math.sin(angle) * (dist * 0.65) + (Math.random() - 0.5) * 14;
          const isPlayerShot = i % 2 === 0;
          this.lasers.push({
            x1,
            y1,
            x2,
            y2,
            color: isPlayerShot ? '#33FF66' : '#FF3333',
            life: 0,
            maxLife: 0.28 + Math.random() * 0.16,
          });
          this.particles.push({
            x: x2,
            y: y2,
            vx: (Math.random() - 0.5) * 55,
            vy: (Math.random() - 0.5) * 55,
            color: '#FFB000',
            size: 1.8,
            life: 0,
            maxLife: 0.25 + Math.random() * 0.2,
          });
        }
        break;
      }
      case 'EXPLOSION': {
        const power = event.intensity ?? 1;
        this.shockwaves.push({
          x: pos.x,
          y: pos.y,
          maxRadius: 34 * power,
          color: power > 1.2 ? '#FFB000' : '#FF3333',
          life: 0,
          maxLife: 0.65,
        });
        const pCount = Math.round(14 * power);
        for (let i = 0; i < pCount; i += 1) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (25 + Math.random() * 85) * power;
          this.particles.push({
            x: pos.x + (Math.random() - 0.5) * 10,
            y: pos.y + (Math.random() - 0.5) * 10,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FFB000' : '#FF3333',
            size: 1.5 + Math.random() * 2.2,
            life: 0,
            maxLife: 0.45 + Math.random() * 0.4,
          });
        }
        break;
      }
      case 'AIRSTRIKE': {
        this.bombers.push({
          x1: Math.max(-30, pos.x - this.width * 0.55),
          y1: Math.max(-30, pos.y - this.height * 0.45),
          x2: Math.min(this.width + 30, pos.x + this.width * 0.55),
          y2: Math.min(this.height + 30, pos.y + this.height * 0.45),
          targetX: pos.x,
          targetY: pos.y,
          life: 0,
          maxLife: 0.85,
        });
        this.shockwaves.push({
          x: pos.x,
          y: pos.y,
          maxRadius: 68,
          color: '#FFB000',
          life: 0,
          maxLife: 0.9,
        });
        break;
      }
      case 'ION_CANNON': {
        this.shockwaves.push(
          {
            x: pos.x,
            y: pos.y,
            maxRadius: 112,
            color: '#55EEFF',
            life: 0,
            maxLife: 1.15,
          },
          {
            x: pos.x,
            y: pos.y,
            maxRadius: 78,
            color: '#FFFFFF',
            life: 0,
            maxLife: 0.72,
          },
          {
            x: pos.x,
            y: pos.y,
            maxRadius: 48,
            color: '#A8FFFF',
            life: 0,
            maxLife: 0.45,
          }
        );
        for (let i = 0; i < 28; i += 1) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 45 + Math.random() * 130;
          this.particles.push({
            x: pos.x,
            y: pos.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: i % 2 === 0 ? '#FFFFFF' : '#55EEFF',
            size: 2 + Math.random() * 2.5,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.45,
          });
        }
        break;
      }
      case 'SECTOR_CAPTURED': {
        const col = event.faction ? FACTION_COLORS[event.faction] : '#33FF66';
        this.shockwaves.push(
          {
            x: pos.x,
            y: pos.y,
            maxRadius: 68,
            color: col,
            life: 0,
            maxLife: 0.9,
          },
          {
            x: pos.x,
            y: pos.y,
            maxRadius: 46,
            color: '#FFFFFF',
            life: 0,
            maxLife: 0.52,
          }
        );
        break;
      }
      case 'BUILD_COMPLETE':
      case 'UNIT_READY': {
        this.shockwaves.push({
          x: pos.x,
          y: pos.y,
          maxRadius: 42,
          color: '#33FF66',
          life: 0,
          maxLife: 0.55,
        });
        break;
      }
      case 'LOW_POWER_ALERT': {
        this.shockwaves.push({
          x: pos.x,
          y: pos.y,
          maxRadius: 64,
          color: '#FF3333',
          life: 0,
          maxLife: 0.75,
        });
        break;
      }
      case 'DEPLOY': {
        if (event.fromSectorId) {
          const fromPos = this.getNodePos(state, event.fromSectorId);
          this.lasers.push({
            x1: fromPos.x,
            y1: fromPos.y,
            x2: pos.x,
            y2: pos.y,
            color: '#33FF66',
            life: 0,
            maxLife: 0.35,
          });
        }
        break;
      }
    }
  }

  public render(state: GameState, dt: number, subTickRatio: number): void {
    this.lastState = state;
    this.elapsed += dt;

    const parent = this.canvas.parentElement ?? this.canvas;
    const rect = parent.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    if (Math.floor(rect.width) !== this.width || Math.floor(rect.height) !== this.height) {
      this.resize();
    }

    // Advance radar sweep even slowly when paused for alive CRT feel, full speed when active
    const sweepRate = state.speed === 0 ? 0.25 : 0.95 * state.speed;
    const prevAngle = this.radarAngle;
    this.radarAngle = (this.radarAngle + dt * sweepRate) % (Math.PI * 2);
    if (state.speed > 0 && this.radarAngle < prevAngle) {
      this.callbacks.onRadarSweep?.();
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Background & CRT grid
    this.drawBackgroundGrid(ctx, state);

    // 2. Radar sweep cone
    this.drawRadarSweep(ctx, state);

    // 3. Transit corridors
    this.drawCorridors(ctx, state);

    // 4. Transiting unit pips
    this.drawTransitingSquads(ctx, state, subTickRatio);

    // 5. Sector nodes
    this.drawSectors(ctx, state);

    // 6. Active 60fps VFX
    this.updateAndDrawEffects(ctx, dt);

    // 7. Airstrike targeting overlay
    if (state.targetingPower) {
      this.drawTargetingOverlay(ctx, state);
    }

    // 8. Low power CRT interference bars
    if (state.lowPower) {
      this.drawLowPowerStatic(ctx);
    }
  }

  private drawBackgroundGrid(ctx: CanvasRenderingContext2D, state: GameState): void {
    ctx.fillStyle = '#080B09';
    ctx.fillRect(0, 0, this.width, this.height);

    const gridStep = 28;
    ctx.strokeStyle = state.lowPower ? 'rgba(255, 51, 51, 0.06)' : 'rgba(51, 255, 102, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= this.width; x += gridStep) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, this.height);
    }
    for (let y = 0; y <= this.height; y += gridStep) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(this.width, y + 0.5);
    }
    ctx.stroke();

    // Concentric range rings
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const maxR = Math.hypot(cx, cy) * 0.85;
    ctx.strokeStyle = state.lowPower ? 'rgba(255, 176, 0, 0.08)' : 'rgba(51, 255, 102, 0.09)';
    ctx.setLineDash([4, 6]);
    for (let i = 1; i <= 3; i += 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, (maxR / 3) * i, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private drawRadarSweep(ctx: CanvasRenderingContext2D, state: GameState): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const radius = Math.hypot(cx, cy);
    const sweepColor = state.lowPower ? '255, 176, 0' : '51, 255, 102';

    const trailArc = 0.55;
    const steps = 14;
    for (let i = 0; i < steps; i += 1) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const a0 = this.radarAngle - trailArc * (1 - t0);
      const a1 = this.radarAngle - trailArc * (1 - t1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, a0, a1);
      ctx.closePath();
      ctx.fillStyle = `rgba(${sweepColor}, ${0.09 * t1 * t1})`;
      ctx.fill();
    }

    // Leading radar beam line
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.radarAngle) * radius, cy + Math.sin(this.radarAngle) * radius);
    ctx.strokeStyle = `rgba(${sweepColor}, 0.35)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  private drawCorridors(ctx: CanvasRenderingContext2D, state: GameState): void {
    const drawn = new Set<string>();
    const selected = getSector(state, state.selectedSectorId);

    for (const id of state.sectorOrder) {
      const sec = getSector(state, id);
      const p1 = this.getNodePos(state, id);

      for (const targetId of sec.connections) {
        const key = id < targetId ? `${id}:${targetId}` : `${targetId}:${id}`;
        if (drawn.has(key)) continue;
        drawn.add(key);

        const p2 = this.getNodePos(state, targetId);
        const isAdjacentToSelected =
          (id === selected.id && selected.connections.includes(targetId)) ||
          (targetId === selected.id && selected.connections.includes(id));

        const isHoveredRoute =
          isAdjacentToSelected &&
          this.hoveredSectorId !== null &&
          (id === this.hoveredSectorId || targetId === this.hoveredSectorId);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.strokeStyle = isHoveredRoute
          ? 'rgba(51, 255, 102, 0.72)'
          : isAdjacentToSelected
            ? 'rgba(51, 255, 102, 0.34)'
            : 'rgba(51, 255, 102, 0.16)';
        ctx.lineWidth = isHoveredRoute ? 3 : isAdjacentToSelected ? 2 : 1.4;
        ctx.stroke();

        if (isAdjacentToSelected) {
          ctx.setLineDash([6, 10]);
          ctx.lineDashOffset = -this.elapsed * 26;
          ctx.strokeStyle = isHoveredRoute ? '#33FF66' : 'rgba(51, 255, 102, 0.45)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }
  }

  private drawTransitingSquads(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    subTickRatio: number
  ): void {
    const effectiveSub = state.speed === 0 ? 0 : subTickRatio;

    for (const sq of state.squads) {
      if (!sq.targetSectorId) continue;
      const originSec = state.sectors[sq.sectorId];
      const destSec = state.sectors[sq.targetSectorId];
      if (!originSec || !destSec) continue;

      if (sq.owner === 'ENEMY' && state.lowPower && !originSec.scouted && !destSec.scouted) {
        continue;
      }

      const from = this.getNodePos(state, sq.sectorId);
      const to = this.getNodePos(state, sq.targetSectorId);
      const frac = Math.min(1, (sq.transitProgress + effectiveSub) / Math.max(1, sq.transitDuration));
      const x = from.x + (to.x - from.x) * frac;
      const y = from.y + (to.y - from.y) * frac;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);

      const color = sq.owner === 'PLAYER' ? '#33FF66' : '#FF3333';
      const trailFrac = Math.max(0, frac - 0.14);
      const tx = from.x + (to.x - from.x) * trailFrac;
      const ty = from.y + (to.y - from.y) * trailFrac;

      ctx.save();
      const trailGrad = ctx.createLinearGradient(tx, ty, x, y);
      trailGrad.addColorStop(0, `${color}00`);
      trailGrad.addColorStop(1, `${color}CC`);
      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = sq.type === 'LIGHT_TANK' ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      const scale = sq.type === 'LIGHT_TANK' ? 1.25 : sq.type === 'ROCKET_SQUAD' ? 1.05 : 0.92;

      ctx.beginPath();
      ctx.moveTo(7 * scale, 0);
      ctx.lineTo(-2 * scale, -5 * scale);
      ctx.lineTo(1 * scale, 0);
      ctx.lineTo(-2 * scale, 5 * scale);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-3 * scale, -4.5 * scale);
      ctx.lineTo(1.5 * scale, 0);
      ctx.lineTo(-3 * scale, 4.5 * scale);
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawSectors(ctx: CanvasRenderingContext2D, state: GameState): void {
    const nodeCount = state.sectorOrder.length;
    const isDense = nodeCount >= 9;
    const isMedium = nodeCount >= 7;

    for (const id of state.sectorOrder) {
      const sec = getSector(state, id);
      const pos = this.getNodePos(state, id);
      const color = FACTION_COLORS[sec.owner];
      const isSelected = state.selectedSectorId === id;
      const isHovered = this.hoveredSectorId === id;
      const isHq = id === state.playerHqSectorId || id === state.enemyHqSectorId;
      const baseR = isDense ? (isHq ? 20 : 17) : isMedium ? (isHq ? 23 : 19) : isHq ? 26 : 22;

      ctx.save();

      // Faction control halo
      const haloGrad = ctx.createRadialGradient(pos.x, pos.y, baseR * 0.4, pos.x, pos.y, baseR * 1.9);
      haloGrad.addColorStop(0, `${color}30`);
      haloGrad.addColorStop(1, `${color}00`);
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, baseR * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // Contested crimson pulse ring + rotating warning arcs
      if (sec.inCombat) {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 9);
        const waveR = baseR + 5 + ((this.elapsed * 24) % 15);
        const waveAlpha = Math.max(0, 1 - (waveR - baseR - 5) / 15);

        ctx.strokeStyle = `rgba(255, 51, 51, ${0.5 + pulse * 0.48})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, baseR + 5 + pulse * 3.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 51, 51, ${waveAlpha * 0.65})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, waveR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.rotate(this.elapsed * 1.6);
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(255, 176, 0, 0.7)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(0, 0, baseR + 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Selection bracket corners
      if (isSelected || isHovered) {
        const br = baseR + (isSelected ? 8 : 6);
        const corner = isDense ? 5.5 : 7;
        ctx.strokeStyle = isSelected ? '#33FF66' : 'rgba(255, 176, 0, 0.85)';
        ctx.lineWidth = isSelected ? 2 : 1.5;
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ];
        for (const [sx, sy] of corners) {
          ctx.beginPath();
          ctx.moveTo(pos.x + sx * br, pos.y + sy * (br - corner));
          ctx.lineTo(pos.x + sx * br, pos.y + sy * br);
          ctx.lineTo(pos.x + sx * (br - corner), pos.y + sy * br);
          ctx.stroke();
        }
      }

      // Capture progress arc
      if (sec.captureProgress > 0 && sec.capturingFaction) {
        ctx.strokeStyle = FACTION_COLORS[sec.capturingFaction];
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(
          pos.x,
          pos.y,
          baseR + 3.5,
          -Math.PI / 2,
          -Math.PI / 2 + (Math.PI * 2 * sec.captureProgress) / 100
        );
        ctx.stroke();
      }

      // Main bunker node body
      ctx.fillStyle = '#0D120F';
      ctx.strokeStyle = color;
      ctx.lineWidth = isSelected ? 2.4 : 1.7;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, baseR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner sector ID
      ctx.fillStyle = color;
      ctx.font = `bold ${isDense ? 8.5 : 9.5}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sec.id, pos.x, pos.y - (isDense ? 4 : 5));

      // Income rate inside node
      ctx.fillStyle = 'rgba(220, 240, 224, 0.82)';
      ctx.font = `${isDense ? 8 : 8.5}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(`+$${sec.incomePerTick}`, pos.x, pos.y + (isDense ? 5.5 : 6.5));

      // Name label below node
      ctx.fillStyle = 'rgba(205, 225, 210, 0.9)';
      ctx.font = `bold ${isDense ? 8 : 9}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillText(sec.shortLabel, pos.x, pos.y + baseR + (isDense ? 10 : 12));

      // Stationed squad pips above node
      const pCount = state.squads.filter(
        (s) => s.sectorId === id && s.targetSectorId === null && s.owner === 'PLAYER'
      ).length;
      const eCount = state.squads.filter(
        (s) => s.sectorId === id && s.targetSectorId === null && s.owner === 'ENEMY'
      ).length;

      const badgeY = pos.y - baseR - (isDense ? 9 : 11);
      if (!sec.scouted) {
        ctx.fillStyle = '#FFB000';
        ctx.font = `bold ${isDense ? 8 : 9}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.fillText('? SIG LOST', pos.x, badgeY);
      } else {
        const parts: Array<{ text: string; col: string }> = [];
        if (pCount > 0) parts.push({ text: `F:${pCount}`, col: '#33FF66' });
        if (eCount > 0) parts.push({ text: `H:${eCount}`, col: '#FF3333' });

        ctx.font = `bold ${isDense ? 8.5 : 9.5}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        if (parts.length === 1) {
          ctx.fillStyle = parts[0].col;
          ctx.fillText(parts[0].text, pos.x, badgeY);
        } else if (parts.length === 2) {
          const offset = isDense ? 13 : 16;
          ctx.fillStyle = parts[0].col;
          ctx.fillText(parts[0].text, pos.x - offset, badgeY);
          ctx.fillStyle = parts[1].col;
          ctx.fillText(parts[1].text, pos.x + offset, badgeY);
        }
      }

      // Fortification pips (shield / diamond) on outer rim of sector node
      const sectorDefenses = sec.scouted
        ? getSectorDefenses(state, id)
        : getSectorDefenses(state, id, 'PLAYER');
      if (sectorDefenses.length > 0) {
        sectorDefenses.forEach((def, idx) => {
          const pipAngle = Math.PI * 0.14 + idx * 0.48;
          const px = pos.x + Math.cos(pipAngle) * (baseR + 5);
          const py = pos.y + Math.sin(pipAngle) * (baseR + 5);
          const offline = isDefenseOffline(state, def);
          const blink = Math.floor(this.elapsed * 4) % 2 === 0;
          const pipColor = offline
            ? blink
              ? '#FFB000'
              : 'rgba(255, 176, 0, 0.32)'
            : def.owner === 'PLAYER'
              ? '#33FF66'
              : '#FF3333';

          ctx.save();
          ctx.translate(px, py);
          ctx.fillStyle = '#090D0A';
          ctx.strokeStyle = pipColor;
          ctx.shadowColor = pipColor;
          ctx.shadowBlur = offline ? 2 : 6;
          ctx.lineWidth = 1.5;

          if (def.type === 'LASER_OBELISK') {
            ctx.beginPath();
            ctx.moveTo(0, -5.5);
            ctx.lineTo(4.2, 0);
            ctx.lineTo(0, 5.5);
            ctx.lineTo(-4.2, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.moveTo(-4, -4);
            ctx.lineTo(4, -4);
            ctx.lineTo(4, 0.5);
            ctx.lineTo(0, 5);
            ctx.lineTo(-4, 0.5);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        });
      }

      ctx.restore();
    }
  }

  private updateAndDrawEffects(ctx: CanvasRenderingContext2D, dt: number): void {
    // Lasers
    for (let i = this.lasers.length - 1; i >= 0; i -= 1) {
      const l = this.lasers[i];
      l.life += dt;
      if (l.life >= l.maxLife) {
        this.lasers.splice(i, 1);
        continue;
      }
      const alpha = 1 - l.life / l.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = l.color;
      ctx.shadowColor = l.color;
      ctx.shadowBlur = 8;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Bomber flyovers
    for (let i = this.bombers.length - 1; i >= 0; i -= 1) {
      const b = this.bombers[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.bombers.splice(i, 1);
        continue;
      }
      const t = b.life / b.maxLife;
      const bx = b.x1 + (b.x2 - b.x1) * t;
      const by = b.y1 + (b.y2 - b.y1) * t;
      const ang = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);

      ctx.save();
      // Flight vector line
      ctx.strokeStyle = `rgba(255, 176, 0, ${(1 - t) * 0.65})`;
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);

      // Target diamond
      ctx.strokeStyle = `rgba(255, 51, 51, ${1 - t})`;
      ctx.lineWidth = 2;
      const d = 14 + t * 18;
      ctx.beginPath();
      ctx.moveTo(b.targetX, b.targetY - d);
      ctx.lineTo(b.targetX + d, b.targetY);
      ctx.lineTo(b.targetX, b.targetY + d);
      ctx.lineTo(b.targetX - d, b.targetY);
      ctx.closePath();
      ctx.stroke();

      // Stealth bomber delta icon
      ctx.translate(bx, by);
      ctx.rotate(ang);
      ctx.fillStyle = '#FFB000';
      ctx.shadowColor = '#FFB000';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-8, -9);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const s = this.shockwaves[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = s.life / s.maxLife;
      const r = 8 + (s.maxRadius - 8) * (1 - Math.pow(1 - t, 3));
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5 * (1 - t * 0.6);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      const alpha = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      ctx.restore();
    }
  }

  private drawTargetingOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    const isIon = state.targetingPower === 'ION_CANNON';
    const accent = isIon ? '#66F0FF' : '#FFB000';
    const reticleColor = isIon ? '#66F0FF' : '#FF3333';

    ctx.save();
    ctx.fillStyle = isIon ? 'rgba(102, 240, 255, 0.14)' : 'rgba(255, 176, 0, 0.14)';
    ctx.fillRect(0, 0, this.width, 24);
    ctx.fillStyle = accent;
    ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isIon
        ? 'ORBITAL ION CANNON ARMED — LEFT-CLICK TARGET SECTOR (ESC / R-CLICK CANCEL)'
        : 'AIRSTRIKE ARMED — LEFT-CLICK TARGET SECTOR (ESC / R-CLICK CANCEL)',
      this.width * 0.5,
      12
    );

    if (this.hoveredSectorId) {
      const pos = this.getNodePos(state, this.hoveredSectorId);
      const pulse = 36 + Math.sin(this.elapsed * 12) * 4;
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pos.x - pulse - 8, pos.y);
      ctx.lineTo(pos.x - 10, pos.y);
      ctx.moveTo(pos.x + 10, pos.y);
      ctx.lineTo(pos.x + pulse + 8, pos.y);
      ctx.moveTo(pos.x, pos.y - pulse - 8);
      ctx.lineTo(pos.x, pos.y - 10);
      ctx.moveTo(pos.x, pos.y + 10);
      ctx.lineTo(pos.x, pos.y + pulse + 8);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLowPowerStatic(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const bandY = ((this.elapsed * 90) % (this.height + 40)) - 20;
    ctx.fillStyle = 'rgba(255, 51, 51, 0.07)';
    ctx.fillRect(0, bandY, this.width, 16);
    ctx.restore();
  }
}
