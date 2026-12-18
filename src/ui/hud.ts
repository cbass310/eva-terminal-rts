import {
  BUILDING_ORDER,
  BUILDINGS,
  CAMPAIGN_PERKS,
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
  getEffectiveBuildingCost,
  getEffectiveSupportCooldown,
  getEffectiveUnitBuildTime,
  getQueuedDefenseCount,
  getSector,
  getSectorDefenses,
  getStationedSquads,
  hasPerk,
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

export type MobileTab = 'RADAR' | 'COMMS' | 'EVA';

export interface HudActions {
  onSetSpeed: (speed: GameSpeed) => void;
  onTogglePause: () => void;
  onSetDifficulty: (difficulty: Difficulty) => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onOpenMenu: () => void;
  onMobileTabChange?: (tab: MobileTab) => void;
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
  private bunkerGrid: HTMLElement;
  private mobileNav: HTMLElement;
  private sectorControls: HTMLElement;
  private criticalAlert: HTMLElement;
  private commsFeed: HTMLElement;
  private holoMeta: HTMLElement;
  private evaTabs: HTMLElement;
  private perkStrip: HTMLElement;
  private evaCards: HTMLElement;
  private actions: HudActions;

  private lastLogHeadId = '';
  private lastLogLength = -1;
  private mobileTab: MobileTab = 'RADAR';
  private commsUnreadAlert = false;
  private lastCriticalAlertSignature = '';
  private hadContestedSectors = false;

  constructor(actions: HudActions) {
    this.actions = actions;
    this.topBar = this.mustGet('top-bar');
    this.bunkerGrid = this.mustGet('bunker-grid');
    this.mobileNav = this.mustGet('mobile-nav');
    this.sectorControls = this.mustGet('sector-controls');
    this.criticalAlert = this.mustGet('critical-alert');
    this.commsFeed = this.mustGet('comms-feed');
    this.holoMeta = this.mustGet('holo-meta');
    this.evaTabs = this.mustGet('eva-tabs');
    this.perkStrip = this.mustGet('perk-strip');
    this.evaCards = this.mustGet('eva-cards');

    this.bunkerGrid.dataset.mobileTab = this.mobileTab;
    this.bindDelegatedEvents();
  }

  public getMobileTab(): MobileTab {
    return this.mobileTab;
  }

  public setMobileTab(tab: MobileTab, notify = true): void {
    const changed = this.mobileTab !== tab;
    this.mobileTab = tab;
    this.bunkerGrid.dataset.mobileTab = tab;
    if (tab === 'COMMS') {
      this.commsUnreadAlert = false;
    }
    this.renderMobileNav();
    if (changed && notify) {
      this.actions.onMobileTabChange?.(tab);
    }
  }

  private mustGet(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing HUD element #${id}`);
    return el;
  }

  private bindDelegatedEvents(): void {
    this.mobileNav.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-mobile-nav]');
      if (!btn?.dataset.mobileNav) return;
      this.setMobileTab(btn.dataset.mobileNav as MobileTab, true);
    });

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
      else if (act === 'menu') this.actions.onOpenMenu();
    });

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

    this.criticalAlert.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-focus]');
      if (btn?.dataset.focus) {
        this.actions.onSelectSector(btn.dataset.focus as SectorId);
        if (window.innerWidth <= 900) {
          this.setMobileTab('RADAR', true);
        }
      }
    });

    this.commsFeed.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-focus]');
      if (btn?.dataset.focus) {
        this.actions.onSelectSector(btn.dataset.focus as SectorId);
        if (window.innerWidth <= 900) {
          this.setMobileTab('RADAR', true);
        }
      }
    });

    this.evaTabs.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (btn?.dataset.tab) {
        this.actions.onSwitchTab(btn.dataset.tab as EvaTab);
      }
    });

    this.evaCards.addEventListener('click', (e) => {
      const cancelBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-cancel-bp]');
      if (cancelBtn?.dataset.cancelBp) {
        e.stopPropagation();
        const kind = cancelBtn.dataset.cancelKind;
        const bp = cancelBtn.dataset.cancelBp;
        if (kind === 'BUILDING') this.actions.onCancelBuilding(bp as BuildingType);
        else if (kind === 'UNIT') this.actions.onCancelUnit(bp as UnitType);
        return;
      }

      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-bp]');
      if (!card || card.getAttribute('aria-disabled') === 'true' || card.classList.contains('locked')) {
        return;
      }
      const kind = card.dataset.kind;
      const bp = card.dataset.bp;
      if (!bp) return;
      if (kind === 'BUILDING') this.actions.onQueueBuilding(bp as BuildingType);
      else if (kind === 'UNIT') this.actions.onQueueUnit(bp as UnitType);
      else if (kind === 'OPS') this.actions.onArmPower(bp as SupportPowerType);
    });

    this.evaCards.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if ((e.target as HTMLElement).closest('[data-cancel-bp]')) return;
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-bp]');
      if (!card || card.getAttribute('aria-disabled') === 'true' || card.classList.contains('locked')) {
        return;
      }
      e.preventDefault();
      card.click();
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
  }

  public render(state: GameState, isMuted: boolean, callsign?: string | null): void {
    this.updateCommsBadgeState(state);
    this.renderTopBar(state, isMuted, callsign ?? null);
    this.renderSectorControls(state);
    this.renderCriticalAlert(state);
    this.renderCommsFeed(state);
    this.renderHoloMeta(state);
    this.renderEvaTabs(state);
    this.renderPerkStrip(state);
    this.renderEvaCards(state);
    this.renderMobileNav(state);
  }

  private updateCommsBadgeState(state: GameState): void {
    const contestedNow = state.sectorOrder.some((id) => getSector(state, id).inCombat);
    const critSig =
      state.criticalAlert && state.criticalAlert.severity === 'CRITICAL'
        ? `${state.criticalAlert.tick}:${state.criticalAlert.message}`
        : '';

    const newCritical = critSig !== '' && critSig !== this.lastCriticalAlertSignature;
    const newBattle = contestedNow && !this.hadContestedSectors;

    this.lastCriticalAlertSignature = critSig;
    this.hadContestedSectors = contestedNow;

    if (this.mobileTab === 'COMMS') {
      this.commsUnreadAlert = false;
    } else if (newCritical || newBattle) {
      this.commsUnreadAlert = true;
    }
  }

  private renderMobileNav(state?: GameState): void {
    const hasActiveCombat = state
      ? state.sectorOrder.some((id) => getSector(state, id).inCombat)
      : false;
    const showCommsBadge =
      this.mobileTab !== 'COMMS' && (this.commsUnreadAlert || hasActiveCombat);
    const targetingActive = Boolean(state?.targetingPower);

    const tabs: Array<{ id: MobileTab; label: string; badge?: boolean; armed?: boolean }> = [
      { id: 'RADAR', label: 'RADAR', armed: targetingActive },
      { id: 'COMMS', label: 'COMMS', badge: showCommsBadge },
      { id: 'EVA', label: 'EVA' },
    ];

    this.mobileNav.innerHTML = tabs
      .map(
        (t) => `
        <button
          type="button"
          class="mobile-nav-btn ${this.mobileTab === t.id ? 'active' : ''} ${t.armed ? 'armed' : ''}"
          data-mobile-nav="${t.id}"
          aria-pressed="${this.mobileTab === t.id}"
        >
          <span>[ ${t.label} ]</span>
          ${t.badge ? '<span class="mobile-nav-badge" aria-label="Critical alert or active combat"></span>' : ''}
        </button>
      `
      )
      .join('');
  }

  private renderTopBar(state: GameState, isMuted: boolean, callsign: string | null): void {
    const powerPct =
      state.powerCapacity > 0
        ? Math.min(100, Math.round((state.powerUsed / state.powerCapacity) * 100))
        : 100;
    const barClass = state.lowPower ? 'crit' : powerPct >= 85 ? 'warn' : '';
    const opShort = state.campaign.missionName.replace(/^OPERATION:\s*/i, '');
    const modeTag = state.mode === 'SKIRMISH' ? 'SKIRMISH' : `MISSION ${state.campaign.missionIndex}/3`;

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

    const callsignBadge = callsign
      ? `<span class="hud-callsign-badge top-desktop-only" title="Signed in to Terminal Uplink as ${escapeHtml(callsign)}">${escapeHtml(callsign)}</span>`
      : '';

    this.topBar.innerHTML = `
      <div class="top-group top-group-left">
        <div class="brand-tag top-desktop-only">
          <span class="brand-dot"></span>
          <span>EVA RTS</span>
        </div>
        ${callsignBadge}
        <div class="mission-badge top-desktop-only" title="${escapeHtml(state.campaign.missionName)}">
          <span class="mission-num">${modeTag}</span>
          <span class="mission-op">${escapeHtml(opShort)}</span>
        </div>
        <div class="telemetry-pill top-credits-pill" title="Available credits and net income per tick">
          <span class="telemetry-label">CREDITS</span>
          <span class="telemetry-val">$${Math.floor(state.credits).toLocaleString()}</span>
          <span class="telemetry-sub">+$${state.incomePerTick}/s</span>
        </div>
        <div class="power-box top-power-box ${state.lowPower ? 'low-power' : ''}" title="Power grid load (used / capacity MW)">
          <span class="telemetry-label">PWR</span>
          <div class="power-bar-track">
            <div class="power-bar-fill ${barClass}" style="width:${powerPct}%"></div>
          </div>
          <span class="telemetry-val" style="color:${state.lowPower ? 'var(--red)' : 'var(--green)'}">
            ${state.powerUsed}/${state.powerCapacity}
          </span>
          ${state.lowPower ? '<span class="low-power-badge">LOW</span>' : ''}
        </div>
      </div>

      <div class="top-group top-group-right">
        <div class="diff-group top-desktop-only" role="group" aria-label="Difficulty">
          ${diffButtons}
        </div>
        <div class="telemetry-pill top-timer-pill" title="Elapsed mission time">
          <span class="telemetry-label">T+</span>
          <span class="telemetry-val">${formatTickTime(state.tickCount)}</span>
        </div>
        <div class="btn-group top-speed-group">
          <button class="term-btn ${state.speed === 0 ? 'amber-active' : ''}" data-action="pause" title="Pause / Resume [SPACE]">
            ${state.speed === 0 ? 'PAUSED' : 'II'}
          </button>
          <button class="term-btn ${state.speed === 1 ? 'active' : ''}" data-action="speed-1" title="Normal speed (1 tick/sec)">1x</button>
          <button class="term-btn ${state.speed === 2 ? 'active' : ''}" data-action="speed-2" title="Fast speed (2 ticks/sec)">2x</button>
        </div>
        <div class="btn-group top-util-group">
          <button class="term-btn ${isMuted ? 'amber-active' : ''}" data-action="mute" title="Toggle procedural Web Audio SFX">
            ${isMuted ? 'MUTE' : 'SFX'}
          </button>
          <button class="term-btn danger top-desktop-only" data-action="restart" title="${state.mode === 'SKIRMISH' ? 'Restart current skirmish' : 'Restart full 3-mission campaign'}">RESET</button>
          <button class="term-btn" data-action="menu" title="Return to Title Screen / Main Menu">MENU</button>
        </div>
      </div>
    `;
  }

  private renderPerkStrip(state: GameState): void {
    const perks = state.campaign.activePerks;
    if (perks.length === 0) {
      this.perkStrip.classList.add('hidden');
      this.perkStrip.innerHTML = '';
      return;
    }
    this.perkStrip.classList.remove('hidden');
    this.perkStrip.innerHTML = `
      <span class="perk-strip-label">PERKS:</span>
      ${perks
        .map((id) => {
          const p = CAMPAIGN_PERKS[id];
          return `<span class="perk-badge" title="${escapeHtml(p.name)}: ${escapeHtml(p.description)}">${escapeHtml(p.shortTag)}</span>`;
        })
        .join('')}
    `;
  }

  private renderSectorControls(state: GameState): void {
    const sec = getSector(state, state.selectedSectorId);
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
                const target = getSector(state, targetId);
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
        <span>ALERT STATUS: NOMINAL // MONITORING ${state.sectorOrder.length} SECTORS</span>
        <span style="font-size:10px;color:var(--green-dim)">HOTKEYS: [1-${state.sectorOrder.length}] [SPACE] [Q/W/E]</span>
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
      const bType = bp as BuildingType;
      const cfg = BUILDINGS[bType];
      const cost = getEffectiveBuildingCost(state, bType);
      title = cfg.name.toUpperCase();
      badge = cfg.powerDelta >= 0 ? `+${cfg.powerDelta} MW` : `${cfg.powerDelta} MW`;
      detail = `$${cost} · ${cfg.buildTime}s · ${cfg.description}`;
    } else if (bp && bp in UNITS) {
      const uType = bp as UnitType;
      const cfg = UNITS[uType];
      const hp =
        uType === 'LIGHT_TANK' && hasPerk(state, 'REINFORCED_HULLS')
          ? Math.round(cfg.maxHp * 1.25)
          : cfg.maxHp;
      title = cfg.name.toUpperCase();
      badge = `${hp} HP · ${cfg.hopTime}s/HOP`;
      detail = cfg.description;
    } else if (bp && bp in SUPPORT_POWERS) {
      const pType = bp as SupportPowerType;
      const cfg = SUPPORT_POWERS[pType];
      const cd = getEffectiveSupportCooldown(state, pType);
      title = cfg.name.toUpperCase();
      badge = `${cfg.cost === 0 ? 'FREE' : `$${cfg.cost}`} · ${cd}s CHG`;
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
      const selectedSec = getSector(state, state.selectedSectorId);
      const secDefUsed =
        getSectorDefenses(state, selectedSec.id, 'PLAYER').length +
        getQueuedDefenseCount(state, selectedSec.id);

      this.evaCards.innerHTML = BUILDING_ORDER.map((id) => {
        const cfg = BUILDINGS[id];
        const cost = getEffectiveBuildingCost(state, id);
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
          <div
            role="button"
            tabindex="0"
            aria-disabled="${check.ok ? 'false' : 'true'}"
            class="blueprint-card ${isIon ? 'ion' : ''} ${check.ok ? '' : 'locked'}"
            data-kind="BUILDING"
            data-bp="${id}"
            title="${check.ok ? `Tap/click to queue ${cfg.name}; tap [ X ] or right-click to cancel & refund` : `${check.reason ?? 'Unavailable'} (Tap [ X ] or right-click to cancel queued)`}"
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
              <span>$${cost}</span>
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
              isBuilding || queuedCount > 0
                ? `
                  <div class="bp-progress-row">
                    <div class="bp-progress-bar">
                      <div class="bp-progress-fill ${isIon ? 'ion' : ''}" style="width:${isBuilding ? pct : 0}%"></div>
                    </div>
                    <button
                      type="button"
                      class="bp-cancel-btn"
                      data-cancel-kind="BUILDING"
                      data-cancel-bp="${id}"
                      title="Cancel ${cfg.name} & refund"
                      aria-label="Cancel ${cfg.name}"
                    >[ X ]</button>
                  </div>
                `
                : ''
            }
          </div>
        `;
      }).join('');
      return;
    }

    if (state.activeTab === 'TRAIN') {
      const activeItem = state.unitQueue[0];
      this.evaCards.innerHTML = UNIT_ORDER.map((id) => {
        const cfg = UNITS[id];
        const buildTime = getEffectiveUnitBuildTime(state, id);
        const hp =
          id === 'LIGHT_TANK' && hasPerk(state, 'REINFORCED_HULLS')
            ? Math.round(cfg.maxHp * 1.25)
            : cfg.maxHp;
        const unlocked = isUnitUnlocked(state, id);
        const queuedCount = state.unitQueue.filter((q) => q.itemType === id).length;
        const isTraining = activeItem?.itemType === id;
        const pct = isTraining
          ? Math.min(100, Math.round((activeItem.progressTicks / activeItem.totalTicks) * 100))
          : 0;
        const reqName = BUILDINGS[cfg.requiresBuilding].shortName;

        return `
          <div
            role="button"
            tabindex="0"
            aria-disabled="${unlocked ? 'false' : 'true'}"
            class="blueprint-card ${unlocked ? '' : 'locked'}"
            data-kind="UNIT"
            data-bp="${id}"
            title="${unlocked ? `Tap/click to train ${cfg.name}; tap [ X ] or right-click to cancel & refund` : `Requires ${reqName}`}"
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
              <span>${buildTime}s</span>
              <span>${hp} HP</span>
              <span>${cfg.hopTime}s/HOP</span>
            </div>
            <div class="bp-desc">${escapeHtml(cfg.description)}</div>
            ${!unlocked ? `<div class="bp-lock-note">LOCKED // BUILD ${reqName}</div>` : ''}
            ${
              isTraining || queuedCount > 0
                ? `
                  <div class="bp-progress-row">
                    <div class="bp-progress-bar">
                      <div class="bp-progress-fill" style="width:${isTraining ? pct : 0}%"></div>
                    </div>
                    <button
                      type="button"
                      class="bp-cancel-btn"
                      data-cancel-kind="UNIT"
                      data-cancel-bp="${id}"
                      title="Cancel ${cfg.name} & refund"
                      aria-label="Cancel ${cfg.name}"
                    >[ X ]</button>
                  </div>
                `
                : ''
            }
          </div>
        `;
      }).join('');
      return;
    }

    // OPS tab (AIRSTRIKE + ION_CANNON)
    this.evaCards.innerHTML = SUPPORT_POWER_ORDER.map((id) => {
      const cfg = SUPPORT_POWERS[id];
      const maxCd = getEffectiveSupportCooldown(state, id);
      const isIon = id === 'ION_CANNON';
      const unlocked = isSupportPowerUnlocked(state, id);
      const cd = state.supportCooldowns[id];
      const isArmed = state.targetingPower === id;
      const canAfford = state.credits >= cfg.cost;
      const chargePaused = Boolean(cfg.pausesOnLowPower && state.lowPower && cd > 0);
      const ready = unlocked && cd === 0 && canAfford;
      const isDisabled = !ready && !isArmed;
      const cdPct = unlocked && cd > 0 ? Math.round(((maxCd - cd) / Math.max(1, maxCd)) * 100) : unlocked ? 100 : 0;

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
        <div
          role="button"
          tabindex="${isDisabled ? '-1' : '0'}"
          aria-disabled="${isDisabled ? 'true' : 'false'}"
          class="blueprint-card ops ${isIon ? 'ion' : ''} ${isArmed ? 'armed' : ''} ${isDisabled ? 'locked' : ''}"
          data-kind="OPS"
          data-bp="${id}"
          title="${ready ? 'Tap/click to arm, then tap target sector on tactical map' : !unlocked ? `Build ${reqLabel} first` : chargePaused ? 'Charging paused during LOW POWER' : cd > 0 ? `Charging (${cd}s remaining)` : `Requires $${cfg.cost} credits`}"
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
            <span>${maxCd}s CHARGE</span>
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
        </div>
      `;
    }).join('');
  }
}
