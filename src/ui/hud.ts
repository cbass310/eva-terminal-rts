import {
  BUILDING_ORDER,
  BUILDINGS,
  DIFFICULTY_ORDER,
  MAX_DEFENSES_PER_SECTOR,
  SUPPORT_POWER_ORDER,
  SUPPORT_POWERS,
  UNIT_ORDER,
  UNITS,
} from '../sim/config';
import {
  canQueueBuilding,
  formatTickTime,
  getQueuedDefenseCount,
  getSectorDefenses,
  getStationedSquads,
  isDefenseOffline,
  isSupportPowerUnlocked,
  isUnitUnlocked,
} from '../sim/engine';
import type {
  BlueprintId,
  BuildingType,
  Difficulty,
  EvaTab,
  GameSpeed,
  GameState,
  SectorId,
  SquadStance,
  SupportPowerType,
  UnitType,
} from '../sim/types';

export interface HudActions {
  onSetSpeed: (speed: GameSpeed) => void;
  onTogglePause: () => void;
  onSetDifficulty: (difficulty: Difficulty) => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onSelectSector: (sectorId: SectorId) => void;
  onSetSectorStance: (sectorId: SectorId, stance: SquadStance) => void;
  onCycleSquadStance: (squadId: string) => void;
  onDeploySector: (from: SectorId, to: SectorId) => void;
  onSwitchTab: (tab: EvaTab) => void;
  onHoverBlueprint: (bp: BlueprintId | null) => void;
  onQueueBuilding: (type: BuildingType) => void;
  onCancelBuilding: (type: BuildingType) => void;
  onQueueUnit: (type: UnitType) => void;
  onCancelUnit: (type: UnitType) => void;
  onArmPower: (power: SupportPowerType) => void;
  onCancelPower: () => void;
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export class BunkerHud {
  private topBar: HTMLElement;
  private sectorControls: HTMLElement;
  private criticalAlert: HTMLElement;
  private commsFeed: HTMLElement;
  private holoMeta: HTMLElement;
  private evaTabs: HTMLElement;
  private evaCards: HTMLElement;
  private outcomeModal: HTMLElement;
  private actions: HudActions;

  private lastLogHeadId = '';
  private lastLogLength = -1;
  private lastOutcome: string = 'ONGOING';

  constructor(actions: HudActions) {
    this.actions = actions;
    this.topBar = this.mustGet('top-bar');
    this.sectorControls = this.mustGet('sector-controls');
    this.criticalAlert = this.mustGet('critical-alert');
    this.commsFeed = this.mustGet('comms-feed');
    this.holoMeta = this.mustGet('holo-meta');
    this.evaTabs = this.mustGet('eva-tabs');
    this.evaCards = this.mustGet('eva-cards');
    this.outcomeModal = this.mustGet('outcome-modal');

    this.bindDelegatedEvents();
  }

  private mustGet(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing HUD element #${id}`);
    return el;
  }

  private bindDelegatedEvents(): void {
    // Top bar actions
    this.topBar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === 'pause') this.actions.onTogglePause();
      else if (act === 'speed-1') this.actions.onSetSpeed(1);
      else if (act === 'speed-2') this.actions.onSetSpeed(2);
      else if (act === 'difficulty' && btn.dataset.difficulty) {
        this.actions.onSetDifficulty(btn.dataset.difficulty as Difficulty);
      } else if (act === 'mute') this.actions.onToggleMute();
      else if (act === 'restart') this.actions.onRestart();
    });

    // Sector controls (stance toggles & quick deploy)
    this.sectorControls.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === 'sector-stance' && btn.dataset.sector && btn.dataset.stance) {
        this.actions.onSetSectorStance(
          btn.dataset.sector as SectorId,
          btn.dataset.stance as SquadStance
        );
      } else if (act === 'deploy' && btn.dataset.from && btn.dataset.to) {
        this.actions.onDeploySector(btn.dataset.from as SectorId, btn.dataset.to as SectorId);
      } else if (act === 'squad-stance' && btn.dataset.squadId) {
        this.actions.onCycleSquadStance(btn.dataset.squadId);
      } else if (act === 'select-hq') {
        this.actions.onSelectSector('SEC-01');
      }
    });

    // Critical alert focus button
    this.criticalAlert.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-focus]');
      if (btn?.dataset.focus) {
        this.actions.onSelectSector(btn.dataset.focus as SectorId);
      }
    });

    // Comms log inline [FOCUS] buttons
    this.commsFeed.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-focus]');
      if (btn?.dataset.focus) {
        this.actions.onSelectSector(btn.dataset.focus as SectorId);
      }
    });

    // EVA tabs
    this.evaTabs.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (btn?.dataset.tab) {
        this.actions.onSwitchTab(btn.dataset.tab as EvaTab);
      }
    });

    // EVA blueprint cards (left-click queue/arm, right-click cancel, hover hologram)
    this.evaCards.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-bp]');
      if (!card || card.disabled || card.classList.contains('locked')) return;
      const kind = card.dataset.kind;
      const bp = card.dataset.bp;
      if (!bp) return;
      if (kind === 'BUILDING') this.actions.onQueueBuilding(bp as BuildingType);
      else if (kind === 'UNIT') this.actions.onQueueUnit(bp as UnitType);
      else if (kind === 'OPS') this.actions.onArmPower(bp as SupportPowerType);
    });

    this.evaCards.addEventListener('contextmenu', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-bp]');
      if (!card) return;
      e.preventDefault();
      const kind = card.dataset.kind;
      const bp = card.dataset.bp;
      if (!bp) return;
      if (kind === 'BUILDING') this.actions.onCancelBuilding(bp as BuildingType);
      else if (kind === 'UNIT') this.actions.onCancelUnit(bp as UnitType);
      else if (kind === 'OPS') this.actions.onCancelPower();
    });

    this.evaCards.addEventListener('mouseover', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-bp]');
      if (card?.dataset.bp) {
        this.actions.onHoverBlueprint(card.dataset.bp as BlueprintId);
      }
    });

    // Outcome modal restart
    this.outcomeModal.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action="restart"]');
      if (btn) this.actions.onRestart();
    });
  }

  public render(state: GameState, isMuted: boolean): void {
    this.renderTopBar(state, isMuted);
    this.renderSectorControls(state);
    this.renderCriticalAlert(state);
    this.renderCommsFeed(state);
    this.renderHoloMeta(state);
    this.renderEvaTabs(state);
    this.renderEvaCards(state);
    this.renderOutcomeModal(state);
  }

  private renderTopBar(state: GameState, isMuted: boolean): void {
    const powerPct =
      state.powerCapacity > 0
        ? Math.min(100, Math.round((state.powerUsed / state.powerCapacity) * 100))
        : 100;
    const barClass = state.lowPower ? 'crit' : powerPct >= 85 ? 'warn' : '';

    const diffButtons = DIFFICULTY_ORDER.map(
      (diff) => `
        <button
          class="diff-btn ${state.difficulty === diff ? `active-${diff}` : ''}"
          data-action="difficulty"
          data-difficulty="${diff}"
          title="Set AI threat profile to ${diff}"
        >${diff}</button>
      `
    ).join('');

    this.topBar.innerHTML = `
      <div class="top-group">
        <div class="brand-tag">
          <span class="brand-dot"></span>
          <span>EVA TERMINAL RTS</span>
        </div>
        <div class="telemetry-pill" title="Available credits and net income per tick">
          <span class="telemetry-label">CREDITS</span>
          <span class="telemetry-val">$${Math.floor(state.credits).toLocaleString()}</span>
          <span class="telemetry-sub">+$${state.incomePerTick}/s</span>
        </div>
        <div class="power-box ${state.lowPower ? 'low-power' : ''}" title="Power grid load (used / capacity MW)">
          <span class="telemetry-label">POWER</span>
          <div class="power-bar-track">
            <div class="power-bar-fill ${barClass}" style="width:${powerPct}%"></div>
          </div>
          <span class="telemetry-val" style="color:${state.lowPower ? 'var(--red)' : 'var(--green)'}">
            ${state.powerUsed}/${state.powerCapacity} MW
          </span>
          ${state.lowPower ? '<span class="low-power-badge">LOW POWER</span>' : ''}
        </div>
      </div>

      <div class="top-group">
        <div class="diff-group" role="group" aria-label="Difficulty">
          ${diffButtons}
        </div>
        <div class="telemetry-pill" title="Elapsed mission time">
          <span class="telemetry-label">T+</span>
          <span class="telemetry-val">${formatTickTime(state.tickCount)}</span>
        </div>
        <div class="btn-group">
          <button class="term-btn ${state.speed === 0 ? 'amber-active' : ''}" data-action="pause" title="Pause / Resume [SPACE]">
            ${state.speed === 0 ? 'PAUSED' : 'II PAUSE'}
          </button>
          <button class="term-btn ${state.speed === 1 ? 'active' : ''}" data-action="speed-1" title="Normal speed (1 tick/sec)">1x</button>
          <button class="term-btn ${state.speed === 2 ? 'active' : ''}" data-action="speed-2" title="Fast speed (2 ticks/sec)">2x</button>
        </div>
        <div class="btn-group">
          <button class="term-btn ${isMuted ? 'amber-active' : ''}" data-action="mute" title="Toggle procedural Web Audio SFX">
            ${isMuted ? 'SFX: MUTE' : 'SFX: ON'}
          </button>
          <button class="term-btn danger" data-action="restart" title="Restart match">RESTART</button>
        </div>
      </div>
    `;
  }

  private renderSectorControls(state: GameState): void {
    const sec = state.sectors[state.selectedSectorId];
    const playerSquads = getStationedSquads(state, sec.id, 'PLAYER');
    const enemySquads = getStationedSquads(state, sec.id, 'ENEMY');
    const inTransitOut = state.squads.filter(
      (s) => s.owner === 'PLAYER' && s.sectorId === sec.id && s.targetSectorId !== null
    ).length;

    const uniformStance: SquadStance | null =
      playerSquads.length > 0 && playerSquads.every((s) => s.stance === playerSquads[0].stance)
        ? playerSquads[0].stance
        : null;

    const stances: SquadStance[] = ['ENGAGE', 'HOLD', 'RETREAT'];
    const stanceButtons = stances
      .map(
        (st) => `
        <button
          class="mini-btn ${uniformStance === st ? `active-${st}` : ''}"
          data-action="sector-stance"
          data-sector="${sec.id}"
          data-stance="${st}"
          ${playerSquads.length === 0 ? 'disabled' : ''}
          title="${
            st === 'ENGAGE'
              ? 'Standard engagement (100% ATK / 100% DEF)'
              : st === 'HOLD'
                ? 'Dug-in defense (85% ATK / +30% Armor)'
                : 'Auto-fallback toward SEC-01 HQ'
          }"
        >${st}</button>
      `
      )
      .join('');

    const deployRowHtml =
      playerSquads.length > 0
        ? `
          <div class="deploy-row">
            <span class="row-label">DEPLOY:</span>
            ${sec.connections
              .map((targetId) => {
                const target = state.sectors[targetId];
                return `
                  <button
                    class="mini-btn"
                    data-action="deploy"
                    data-from="${sec.id}"
                    data-to="${targetId}"
                    title="Deploy stationed squads from ${sec.id} to ${targetId} (${target.name})"
                  >&rarr; ${targetId} ${target.shortLabel}</button>
                `;
              })
              .join('')}
          </div>
        `
        : `
          <div class="deploy-empty-hint">
            <span>NO FRIENDLY SQUADS HERE &mdash; SELECT SEC-01 TO DEPLOY</span>
            <button class="mini-btn select-hq-btn" data-action="select-hq" title="Jump selection to Player HQ (SEC-01)">[SELECT HQ]</button>
          </div>
        `;

    const playerDefenses = getSectorDefenses(state, sec.id, 'PLAYER');
    const enemyDefenses = sec.scouted ? getSectorDefenses(state, sec.id, 'ENEMY') : [];

    let squadRowsHtml = '';
    for (const def of playerDefenses) {
      const hpPct = Math.max(0, Math.round((def.hp / def.maxHp) * 100));
      const offline = isDefenseOffline(state, def);
      squadRowsHtml += `
        <div class="squad-row defense ${offline ? 'offline' : ''}" title="${offline ? 'OFFLINE — Build Power Plant to restore' : 'Active sector fortification'}">
          <span class="squad-callsign">${BUILDINGS[def.type].shortName}</span>
          <span class="squad-type">DEFENSE</span>
          <div class="hp-track"><div class="hp-fill ${offline ? 'offline' : ''}" style="width:${hpPct}%"></div></div>
          <span class="squad-stance-tag" style="color:${offline ? 'var(--amber)' : 'var(--green)'}">${offline ? 'OFFLINE' : 'ACTIVE'}</span>
        </div>
      `;
    }

    for (const sq of playerSquads) {
      const hpPct = Math.max(0, Math.round((sq.hp / sq.maxHp) * 100));
      squadRowsHtml += `
        <div class="squad-row" data-action="squad-stance" data-squad-id="${sq.id}" title="Click to cycle squad stance">
          <span class="squad-callsign">${sq.callsign}</span>
          <span class="squad-type">${UNITS[sq.type].shortName}</span>
          <div class="hp-track"><div class="hp-fill" style="width:${hpPct}%"></div></div>
          <span class="squad-stance-tag">${sq.stance}</span>
        </div>
      `;
    }

    if (!sec.scouted) {
      squadRowsHtml += `<div class="radar-degraded">LOW POWER — RADAR INTEL DEGRADED (HOSTILE TELEMETRY MASKED)</div>`;
    } else {
      for (const def of enemyDefenses) {
        const hpPct = Math.max(0, Math.round((def.hp / def.maxHp) * 100));
        squadRowsHtml += `
          <div class="squad-row hostile">
            <span class="squad-callsign">${BUILDINGS[def.type].shortName}</span>
            <span class="squad-type">FORTIF.</span>
            <div class="hp-track"><div class="hp-fill hostile" style="width:${hpPct}%"></div></div>
            <span class="squad-stance-tag" style="color:var(--red)">HOSTILE</span>
          </div>
        `;
      }
      for (const sq of enemySquads) {
        const hpPct = Math.max(0, Math.round((sq.hp / sq.maxHp) * 100));
        squadRowsHtml += `
          <div class="squad-row hostile">
            <span class="squad-callsign">${sq.callsign}</span>
            <span class="squad-type">${UNITS[sq.type].shortName}</span>
            <div class="hp-track"><div class="hp-fill hostile" style="width:${hpPct}%"></div></div>
            <span class="squad-stance-tag" style="color:var(--red)">HOSTILE</span>
          </div>
        `;
      }
    }

    if (squadRowsHtml === '') {
      squadRowsHtml = `<div class="empty-note">NO STATIONED FORCES${inTransitOut > 0 ? ` (${inTransitOut} DEPARTING)` : ''}.</div>`;
    }

    const captureNote =
      sec.captureProgress > 0 && sec.capturingFaction
        ? `<span style="color:${sec.capturingFaction === 'PLAYER' ? 'var(--green)' : 'var(--red)'};font-size:10px;font-weight:700">CAP ${Math.round(sec.captureProgress)}%</span>`
        : '';

    this.sectorControls.innerHTML = `
      <div class="sector-head">
        <div class="sector-name-wrap">
          <span class="sector-id-badge owner-${sec.owner}">${sec.id}</span>
          <span class="sector-title-text">${escapeHtml(sec.name.toUpperCase())}</span>
          ${captureNote}
        </div>
        <div class="sector-head-right">
          ${playerSquads.length > 0 && sec.id !== 'SEC-01' ? `<button class="mini-btn select-hq-btn" data-action="select-hq" title="Select Player HQ (SEC-01)">[SELECT HQ]</button>` : ''}
          <span class="sector-income">+$${sec.incomePerTick}/s</span>
        </div>
      </div>
      <div class="stance-row">
        <span class="row-label">STANCE:</span>
        ${stanceButtons}
      </div>
      ${deployRowHtml}
      <div class="squad-list">${squadRowsHtml}</div>
    `;
  }

  private renderCriticalAlert(state: GameState): void {
    const alert = state.criticalAlert;
    if (!alert) {
      this.criticalAlert.className = 'critical-alert nominal';
      this.criticalAlert.innerHTML = `
        <span>ALERT STATUS: NOMINAL // MONITORING 5 SECTORS</span>
        <span style="font-size:10px;color:var(--green-dim)">HOTKEYS: [1-5] [SPACE] [Q/W/E]</span>
      `;
      return;
    }

    this.criticalAlert.className = `critical-alert ${alert.severity}`;
    this.criticalAlert.innerHTML = `
      <span>! ${escapeHtml(alert.message)}</span>
      ${alert.sectorId ? `<button class="focus-btn" data-focus="${alert.sectorId}">[FOCUS ${alert.sectorId}]</button>` : ''}
    `;
  }

  private renderCommsFeed(state: GameState): void {
    const headId = state.log[0]?.id ?? '';
    if (headId === this.lastLogHeadId && state.log.length === this.lastLogLength) {
      return;
    }
    this.lastLogHeadId = headId;
    this.lastLogLength = state.log.length;

    const html = state.log
      .map(
        (entry) => `
        <div class="log-item sev-${entry.severity}">
          <div class="log-body">
            <span class="log-time">[${formatTickTime(entry.tick)}]</span>
            <span class="log-cat">[${entry.category}]</span>
            <span>${escapeHtml(entry.message)}</span>
          </div>
          ${entry.sectorId ? `<button class="focus-btn" data-focus="${entry.sectorId}">[FOCUS]</button>` : ''}
        </div>
      `
      )
      .join('');

    this.commsFeed.innerHTML = html;
  }

  private renderHoloMeta(state: GameState): void {
    const bp = state.hoveredBlueprint;
    let title = 'EVA HOLO-SCANNER';
    let badge = 'STANDBY';
    let detail = 'HOVER A BLUEPRINT TO INSPECT SCHEMATIC';

    if (bp && bp in BUILDINGS) {
      const cfg = BUILDINGS[bp as BuildingType];
      title = cfg.name.toUpperCase();
      badge = cfg.powerDelta >= 0 ? `+${cfg.powerDelta} MW` : `${cfg.powerDelta} MW`;
      detail = `$${cfg.cost} · ${cfg.buildTime}s · ${cfg.description}`;
    } else if (bp && bp in UNITS) {
      const cfg = UNITS[bp as UnitType];
      title = cfg.name.toUpperCase();
      badge = `${cfg.maxHp} HP · ${cfg.hopTime}s/HOP`;
      detail = cfg.description;
    } else if (bp && bp in SUPPORT_POWERS) {
      const cfg = SUPPORT_POWERS[bp as SupportPowerType];
      title = cfg.name.toUpperCase();
      badge = `${cfg.cost === 0 ? 'FREE' : `$${cfg.cost}`} · ${cfg.cooldown}s CHG`;
      detail = cfg.description;
    }

    this.holoMeta.innerHTML = `
      <div class="holo-top">
        <span>${escapeHtml(title)}</span>
        <span style="color:var(--amber)">${escapeHtml(badge)}</span>
      </div>
      <div class="holo-bottom">${escapeHtml(detail)}</div>
    `;
  }

  private renderEvaTabs(state: GameState): void {
    const tabs: Array<{ id: EvaTab; label: string; key: string }> = [
      { id: 'BUILD', label: 'BUILD', key: 'Q' },
      { id: 'TRAIN', label: 'TRAIN', key: 'W' },
      { id: 'OPS', label: 'OPS', key: 'E' },
    ];
    this.evaTabs.innerHTML = tabs
      .map(
        (t) => `
        <button class="eva-tab-btn ${state.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">
          [${t.key}] ${t.label}
        </button>
      `
      )
      .join('');
  }

  private renderEvaCards(state: GameState): void {
    if (state.activeTab === 'BUILD') {
      const activeItem = state.buildingQueue[0];
      const selectedSec = state.sectors[state.selectedSectorId];
      const secDefUsed =
        getSectorDefenses(state, selectedSec.id, 'PLAYER').length +
        getQueuedDefenseCount(state, selectedSec.id);

      this.evaCards.innerHTML = BUILDING_ORDER.map((id) => {
        const cfg = BUILDINGS[id];
        const owned = state.buildings[id];
        const queuedCount = state.buildingQueue.filter((q) => q.itemType === id).length;
        const isBuilding = activeItem?.itemType === id;
        const pct = isBuilding
          ? Math.min(100, Math.round((activeItem.progressTicks / activeItem.totalTicks) * 100))
          : 0;
        const check = canQueueBuilding(state, id);
        const isIon = id === 'ION_UPLINK';
        const deployNote = cfg.isDefense
          ? selectedSec.owner === 'PLAYER'
            ? `TARGET: ${selectedSec.id} (${secDefUsed}/${MAX_DEFENSES_PER_SECTOR} SLOTS)`
            : `SELECT FRIENDLY SECTOR TO DEPLOY`
          : '';

        return `
          <button
            class="blueprint-card ${isIon ? 'ion' : ''} ${check.ok ? '' : 'locked'}"
            data-kind="BUILDING"
            data-bp="${id}"
            title="${check.ok ? `Left-click to queue ${cfg.name}; Right-click to cancel & refund` : `${check.reason ?? 'Unavailable'} (Right-click to cancel queued)`}"
          >
            ${isBuilding ? `<div class="bp-progress-bg ${isIon ? 'ion' : ''}" style="width:${pct}%"></div>` : ''}
            <div class="bp-header">
              <span class="bp-name">${cfg.name.toUpperCase()}</span>
              <div class="bp-badges">
                <span class="bp-count">${cfg.maxCount === 1 ? (owned > 0 ? 'ONLINE' : 'MAX 1') : `OWN: ${owned}`}</span>
                ${queuedCount > 0 ? `<span class="bp-queue">Q:${queuedCount}</span>` : ''}
              </div>
            </div>
            <div class="bp-stats">
              <span>$${cfg.cost}</span>
              <span>${cfg.buildTime}s${state.lowPower ? ' (2x SLOW)' : ''}</span>
              <span style="color:${cfg.powerDelta >= 0 ? 'var(--green)' : 'var(--amber)'}">
                ${cfg.powerDelta >= 0 ? `+${cfg.powerDelta}` : cfg.powerDelta} MW
              </span>
              ${cfg.maxHp ? `<span>${cfg.maxHp} HP</span>` : ''}
            </div>
            <div class="bp-desc">${escapeHtml(cfg.description)}</div>
            ${deployNote && check.ok ? `<div class="bp-deploy-note">${deployNote}</div>` : ''}
            ${!check.ok && check.reason ? `<div class="bp-lock-note">LOCKED // ${escapeHtml(check.reason)}</div>` : ''}
            ${
              isBuilding
                ? `<div class="bp-progress-bar"><div class="bp-progress-fill ${isIon ? 'ion' : ''}" style="width:${pct}%"></div></div>`
                : ''
            }
          </button>
        `;
      }).join('');
      return;
    }

    if (state.activeTab === 'TRAIN') {
      const activeItem = state.unitQueue[0];
      this.evaCards.innerHTML = UNIT_ORDER.map((id) => {
        const cfg = UNITS[id];
        const unlocked = isUnitUnlocked(state, id);
        const queuedCount = state.unitQueue.filter((q) => q.itemType === id).length;
        const isTraining = activeItem?.itemType === id;
        const pct = isTraining
          ? Math.min(100, Math.round((activeItem.progressTicks / activeItem.totalTicks) * 100))
          : 0;
        const reqName = BUILDINGS[cfg.requiresBuilding].shortName;

        return `
          <button
            class="blueprint-card ${unlocked ? '' : 'locked'}"
            data-kind="UNIT"
            data-bp="${id}"
            title="${unlocked ? `Left-click to train ${cfg.name}; Right-click to cancel & refund` : `Requires ${reqName}`}"
          >
            ${isTraining ? `<div class="bp-progress-bg" style="width:${pct}%"></div>` : ''}
            <div class="bp-header">
              <span class="bp-name">${cfg.name.toUpperCase()}</span>
              <div class="bp-badges">
                ${queuedCount > 0 ? `<span class="bp-queue">Q:${queuedCount}</span>` : ''}
              </div>
            </div>
            <div class="bp-stats">
              <span>$${cfg.cost}</span>
              <span>${cfg.buildTime}s</span>
              <span>${cfg.maxHp} HP</span>
              <span>${cfg.hopTime}s/HOP</span>
            </div>
            <div class="bp-desc">${escapeHtml(cfg.description)}</div>
            ${!unlocked ? `<div class="bp-lock-note">LOCKED // BUILD ${reqName}</div>` : ''}
            ${
              isTraining
                ? `<div class="bp-progress-bar"><div class="bp-progress-fill" style="width:${pct}%"></div></div>`
                : ''
            }
          </button>
        `;
      }).join('');
      return;
    }

    // OPS tab (AIRSTRIKE + ION_CANNON)
    this.evaCards.innerHTML = SUPPORT_POWER_ORDER.map((id) => {
      const cfg = SUPPORT_POWERS[id];
      const isIon = id === 'ION_CANNON';
      const unlocked = isSupportPowerUnlocked(state, id);
      const cd = state.supportCooldowns[id];
      const isArmed = state.targetingPower === id;
      const canAfford = state.credits >= cfg.cost;
      const chargePaused = Boolean(cfg.pausesOnLowPower && state.lowPower && cd > 0);
      const ready = unlocked && cd === 0 && canAfford;
      const isDisabled = !ready && !isArmed;
      const cdPct = unlocked && cd > 0 ? Math.round(((cfg.cooldown - cd) / cfg.cooldown) * 100) : unlocked ? 100 : 0;

      const statusLabel = !unlocked
        ? 'LOCKED'
        : isArmed
          ? 'ARMED'
          : cd > 0
            ? chargePaused
              ? `PAUSED ${cd}s`
              : `${cd}s CHG`
            : canAfford
              ? 'READY'
              : `NEED $${cfg.cost}`;

      const statusColor = !unlocked
        ? 'var(--red)'
        : isArmed
          ? isIon
            ? '#66F0FF'
            : 'var(--amber)'
          : ready
            ? isIon
              ? '#66F0FF'
              : 'var(--green)'
            : chargePaused
              ? 'var(--amber)'
              : 'var(--red)';

      const reqLabel = cfg.requiresBuilding ? BUILDINGS[cfg.requiresBuilding].shortName : '';

      return `
        <button
          class="blueprint-card ops ${isIon ? 'ion' : ''} ${isArmed ? 'armed' : ''} ${isDisabled ? 'locked' : ''}"
          data-kind="OPS"
          data-bp="${id}"
          ${isDisabled ? 'disabled' : ''}
          title="${ready ? 'Click to arm, then click target sector on tactical map' : !unlocked ? `Build ${reqLabel} first` : chargePaused ? 'Charging paused during LOW POWER' : cd > 0 ? `Charging (${cd}s remaining)` : `Requires $${cfg.cost} credits`}"
        >
          ${unlocked && cd > 0 ? `<div class="bp-progress-bg ${isIon ? 'ion' : 'cooldown'}" style="width:${cdPct}%"></div>` : ''}
          <div class="bp-header">
            <span class="bp-name">${cfg.name.toUpperCase()}</span>
            <div class="bp-badges">
              <span class="bp-count" style="color:${statusColor}">
                ${statusLabel}
              </span>
            </div>
          </div>
          <div class="bp-stats">
            <span>${cfg.cost === 0 ? 'FREE' : `$${cfg.cost}`}</span>
            <span>${cfg.cooldown}s CHARGE</span>
            <span>${cfg.damage} DMG</span>
          </div>
          <div class="bp-desc">${escapeHtml(cfg.description)}</div>
          ${!unlocked ? `<div class="bp-lock-note">LOCKED // BUILD ${reqLabel}</div>` : ''}
          ${chargePaused ? `<div class="bp-lock-note" style="color:var(--amber)">CHARGE PAUSED // LOW POWER</div>` : ''}
          ${
            unlocked && cd > 0
              ? `<div class="bp-progress-bar"><div class="bp-progress-fill ${isIon ? 'ion' : 'amber'}" style="width:${cdPct}%"></div></div>`
              : ''
          }
        </button>
      `;
    }).join('');
  }

  private renderOutcomeModal(state: GameState): void {
    if (state.outcome === this.lastOutcome) return;
    this.lastOutcome = state.outcome;

    if (state.outcome === 'ONGOING') {
      this.outcomeModal.classList.add('hidden');
      this.outcomeModal.innerHTML = '';
      return;
    }

    const isVictory = state.outcome === 'VICTORY';
    this.outcomeModal.classList.remove('hidden');
    this.outcomeModal.innerHTML = `
      <div class="outcome-box ${isVictory ? '' : 'defeat'}">
        <div class="outcome-title">
          ${isVictory ? 'MISSION ACCOMPLISHED' : 'COMMAND HQ LOST // DEFEAT'}
        </div>
        <div style="font-size:12px;color:var(--text-main);line-height:1.45">
          ${
            isVictory
              ? 'Hostile Command HQ at SEC-05 has been captured and pacified. Theatre control confirmed.'
              : 'Hostile forces have overrun Player HQ at SEC-01. Tactical uplink terminated.'
          }
        </div>
        <div class="outcome-stats">
          <div class="stat-pair"><span class="stat-k">MISSION TIME</span><span class="stat-v">${formatTickTime(state.tickCount)}</span></div>
          <div class="stat-pair"><span class="stat-k">SECTORS CAPTURED</span><span class="stat-v">${state.stats.sectorsCaptured}</span></div>
          <div class="stat-pair"><span class="stat-k">SQUADS TRAINED</span><span class="stat-v">${state.stats.playerUnitsBuilt}</span></div>
          <div class="stat-pair"><span class="stat-k">SQUADS LOST</span><span class="stat-v">${state.stats.playerUnitsLost}</span></div>
          <div class="stat-pair"><span class="stat-k">HOSTILES DESTROYED</span><span class="stat-v">${state.stats.enemyUnitsDestroyed}</span></div>
          <div class="stat-pair"><span class="stat-k">AIRSTRIKES CALLED</span><span class="stat-v">${state.stats.airstrikesCalled}</span></div>
        </div>
        <button class="outcome-restart-btn" data-action="restart">
          LAUNCH NEW OPERATION
        </button>
      </div>
    `;
  }
}
