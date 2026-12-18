import {
  fetchGlobalLeaderboard,
  isSupabaseConfigured,
  type AuthProfile,
  type LeaderboardEntry,
} from '../services/supabase';
import { DIFFICULTY_ORDER, MISSIONS } from '../sim/config';
import { formatTickTime } from '../sim/engine';
import type { Difficulty, GameMode, MissionIndex } from '../sim/types';
import { loadServiceRecord } from './storage';

export interface TitleScreenCallbacks {
  onStartCampaign: () => void;
  onStartSkirmish: (missionIndex: MissionIndex, difficulty: Difficulty) => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onResumeOperation?: () => void;
  onUiClick?: (freq?: number) => void;
}

type MenuView = 'MAIN' | 'SKIRMISH' | 'MANUAL' | 'RECORD';
type RecordTab = 'LOCAL' | 'GLOBAL';

interface RadarBlip {
  angle: number;
  radiusFrac: number;
  hostile: boolean;
  label: string;
}

const RADAR_BLIPS: RadarBlip[] = [
  { angle: 0.45, radiusFrac: 0.34, hostile: false, label: 'SEC-01' },
  { angle: 1.55, radiusFrac: 0.56, hostile: false, label: 'SEC-02' },
  { angle: 2.35, radiusFrac: 0.28, hostile: false, label: 'SEC-03' },
  { angle: 3.45, radiusFrac: 0.68, hostile: true, label: 'SEC-05' },
  { angle: 4.55, radiusFrac: 0.48, hostile: true, label: 'H-ARMOR' },
  { angle: 5.45, radiusFrac: 0.76, hostile: true, label: 'CITADEL' },
];

const SKIRMISH_MAPS: Array<{
  missionIndex: MissionIndex;
  title: string;
  nodesLabel: string;
  brief: string;
}> = [
  {
    missionIndex: 1,
    title: 'BORDER BREACH',
    nodesLabel: '5-NODE',
    brief: 'Classic 5-sector front line. Contest twin Ore Fields & Central Bridge to breach SEC-05.',
  },
  {
    missionIndex: 2,
    title: 'IRON CORRIDOR',
    nodesLabel: '7-NODE',
    brief: 'Dual parallel supply lanes feeding a turret-fortified Forward Depot and Enemy Command.',
  },
  {
    missionIndex: 3,
    title: 'CITADEL CORE',
    nodesLabel: '9-NODE',
    brief: 'Wide tactical diamond culminating in an Obelisk-guarded Citadel with multi-lane counterattacks.',
  },
];

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export class TitleScreenController {
  private root: HTMLElement;
  private callbacks: TitleScreenCallbacks;
  private active = false;
  private canResume = false;
  private view: MenuView = 'MAIN';
  private recordTab: RecordTab = 'LOCAL';
  private selectedMap: MissionIndex = 1;
  private selectedDifficulty: Difficulty = 'COMMANDER';

  private authProfile: AuthProfile | null = null;
  private lbMode: GameMode = 'CAMPAIGN';
  private lbDifficulty: Difficulty = 'COMMANDER';
  private lbEntries: LeaderboardEntry[] = [];
  private lbLoading = false;
  private lbError = '';
  private lbRequestToken = 0;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private contentEl: HTMLElement | null = null;
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private radarAngle = -Math.PI / 2;
  private elapsed = 0;

  private boundResize: () => void;

  constructor(root: HTMLElement, callbacks: TitleScreenCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.boundResize = () => this.resizeCanvas();
    window.addEventListener('resize', this.boundResize);

    this.mountShell();
    this.bindEvents();
  }

  public isActive(): boolean {
    return this.active;
  }

  public setAuthProfile(profile: AuthProfile | null): void {
    this.authProfile = profile;
    if (this.active) {
      this.renderView();
    }
  }

  public show(opts?: { canResume?: boolean; difficulty?: Difficulty }): void {
    this.active = true;
    this.canResume = Boolean(opts?.canResume);
    if (opts?.difficulty) {
      this.selectedDifficulty = opts.difficulty;
    }
    this.view = 'MAIN';
    this.root.classList.remove('hidden');
    this.resizeCanvas();
    this.renderView();
  }

  public hide(): void {
    this.active = false;
    this.root.classList.add('hidden');
  }

  public handleEscape(): boolean {
    if (!this.active) return false;
    if (this.view !== 'MAIN') {
      this.callbacks.onUiClick?.(520);
      this.view = 'MAIN';
      this.renderView();
      return true;
    }
    if (this.canResume && this.callbacks.onResumeOperation) {
      this.callbacks.onUiClick?.(620);
      this.hide();
      this.callbacks.onResumeOperation();
      return true;
    }
    return false;
  }

  private async loadGlobalLeaderboard(): Promise<void> {
    this.lbRequestToken += 1;
    const token = this.lbRequestToken;
    this.lbLoading = true;
    this.lbError = '';
    if (this.active && this.view === 'RECORD' && this.recordTab === 'GLOBAL') {
      this.renderView();
    }

    const res = await fetchGlobalLeaderboard(this.lbMode, this.lbDifficulty, 25);
    if (token !== this.lbRequestToken) return;

    this.lbLoading = false;
    if (res.ok) {
      this.lbEntries = res.entries;
      this.lbError = '';
    } else {
      this.lbEntries = [];
      this.lbError = res.error ?? 'Failed to reach Global Leaderboard uplink.';
    }
    if (this.active && this.view === 'RECORD' && this.recordTab === 'GLOBAL') {
      this.renderView();
    }
  }

  private mountShell(): void {
    this.root.innerHTML = `
      <canvas class="title-radar-canvas" aria-hidden="true"></canvas>
      <div class="title-vignette" aria-hidden="true"></div>
      <div class="title-content" data-role="title-content"></div>
    `;
    this.canvas = this.root.querySelector<HTMLCanvasElement>('.title-radar-canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;
    this.contentEl = this.root.querySelector<HTMLElement>('[data-role="title-content"]');
    this.resizeCanvas();
  }

  private resizeCanvas(): void {
    if (!this.canvas || !this.ctx) return;
    this.width = Math.max(320, window.innerWidth);
    this.height = Math.max(320, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private bindEvents(): void {
    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-title-action]');
      if (!btn) return;
      const act = btn.dataset.titleAction;

      if (act === 'start-campaign') {
        this.callbacks.onUiClick?.(760);
        this.hide();
        this.callbacks.onStartCampaign();
      } else if (act === 'resume') {
        this.callbacks.onUiClick?.(660);
        this.hide();
        this.callbacks.onResumeOperation?.();
      } else if (act === 'open-auth') {
        this.callbacks.onUiClick?.(680);
        this.callbacks.onOpenAuth();
      } else if (act === 'sign-out') {
        this.callbacks.onUiClick?.(520);
        this.callbacks.onSignOut();
      } else if (act === 'open-skirmish') {
        this.callbacks.onUiClick?.(640);
        this.view = 'SKIRMISH';
        this.renderView();
      } else if (act === 'open-manual') {
        this.callbacks.onUiClick?.(640);
        this.view = 'MANUAL';
        this.renderView();
      } else if (act === 'open-record') {
        this.callbacks.onUiClick?.(640);
        this.view = 'RECORD';
        this.renderView();
        if (this.recordTab === 'GLOBAL') {
          void this.loadGlobalLeaderboard();
        }
      } else if (act === 'record-tab' && btn.dataset.tab) {
        const nextTab = btn.dataset.tab as RecordTab;
        if (nextTab !== this.recordTab) {
          this.callbacks.onUiClick?.(640);
          this.recordTab = nextTab;
          this.renderView();
          if (nextTab === 'GLOBAL') {
            void this.loadGlobalLeaderboard();
          }
        }
      } else if (act === 'lb-mode' && btn.dataset.mode) {
        const nextMode = btn.dataset.mode as GameMode;
        if (nextMode !== this.lbMode) {
          this.callbacks.onUiClick?.(620);
          this.lbMode = nextMode;
          void this.loadGlobalLeaderboard();
        }
      } else if (act === 'lb-diff' && btn.dataset.diff) {
        const nextDiff = btn.dataset.diff as Difficulty;
        if (nextDiff !== this.lbDifficulty) {
          this.callbacks.onUiClick?.(640);
          this.lbDifficulty = nextDiff;
          void this.loadGlobalLeaderboard();
        }
      } else if (act === 'lb-refresh') {
        this.callbacks.onUiClick?.(680);
        void this.loadGlobalLeaderboard();
      } else if (act === 'back-main') {
        this.callbacks.onUiClick?.(520);
        this.view = 'MAIN';
        this.renderView();
      } else if (act === 'pick-map' && btn.dataset.map) {
        const idx = Number(btn.dataset.map) as MissionIndex;
        if (MISSIONS[idx]) {
          this.callbacks.onUiClick?.(620);
          this.selectedMap = idx;
          this.renderView();
        }
      } else if (act === 'pick-diff' && btn.dataset.diff) {
        this.callbacks.onUiClick?.(660);
        this.selectedDifficulty = btn.dataset.diff as Difficulty;
        this.renderView();
      } else if (act === 'launch-skirmish') {
        this.callbacks.onUiClick?.(780);
        this.hide();
        this.callbacks.onStartSkirmish(this.selectedMap, this.selectedDifficulty);
      }
    });
  }

  private renderView(): void {
    if (!this.contentEl) return;

    if (this.view === 'MAIN') {
      const rec = loadServiceRecord();
      const resumeBtn = this.canResume
        ? `
          <button class="title-menu-btn resume" data-title-action="resume">
            <span class="menu-btn-label">[ RESUME ACTIVE OPERATION ]</span>
            <span class="menu-btn-meta">RETURN TO BUNKER CONSOLE</span>
          </button>
        `
        : '';

      const uplinkBar = this.authProfile
        ? `
          <div class="uplink-bar authenticated">
            <div class="uplink-identity">
              <span class="uplink-status-dot online"></span>
              <span class="uplink-kicker">CALLSIGN:</span>
              <span class="uplink-callsign">${escapeHtml(this.authProfile.callsign)}</span>
            </div>
            <button class="uplink-action-btn danger" data-title-action="sign-out">[ SIGN OUT ]</button>
          </div>
        `
        : `
          <div class="uplink-bar guest">
            <div class="uplink-identity">
              <span class="uplink-status-dot"></span>
              <span class="uplink-kicker">GUEST MODE &middot; OPTIONAL GLOBAL RANKING</span>
            </div>
            <button class="uplink-action-btn" data-title-action="open-auth">
              [ TERMINAL UPLINK // SIGN IN ]
            </button>
          </div>
        `;

      this.contentEl.innerHTML = `
        <div class="title-card">
          <div class="title-status-bar">
            <span class="title-live-dot"></span>
            <span>EVA COMMAND UPLINK // ENCRYPTED CHANNEL 01</span>
            <span class="title-ver-tag">BUILD v1.0</span>
          </div>

          <div class="title-hero">
            <div class="title-kicker">STRATEGIC DEFENSE NETWORK // REAL-TIME WITH PAUSE</div>
            <h1 class="title-heading">EVA TERMINAL RTS</h1>
            <div class="title-subtitle">TACTICAL BUNKER COMMAND // v1.0</div>
          </div>

          ${uplinkBar}

          <div class="title-menu-stack">
            ${resumeBtn}
            <button class="title-menu-btn primary" data-title-action="start-campaign">
              <span class="menu-btn-label">[ START THEATER CAMPAIGN ]</span>
              <span class="menu-btn-meta">3-MISSION ROGUELIKE RUN &middot; COMMAND UPGRADES</span>
            </button>
            <button class="title-menu-btn" data-title-action="open-skirmish">
              <span class="menu-btn-label">[ QUICK SKIRMISH ]</span>
              <span class="menu-btn-meta">SELECT 5 / 7 / 9-NODE MAP &amp; THREAT LEVEL</span>
            </button>
            <div class="title-menu-pair">
              <button class="title-menu-btn secondary" data-title-action="open-manual">
                <span class="menu-btn-label">[ FIELD MANUAL ]</span>
                <span class="menu-btn-meta">CONTROLS &amp; RPS DOCTRINE</span>
              </button>
              <button class="title-menu-btn secondary" data-title-action="open-record">
                <span class="menu-btn-label">[ SERVICE RECORD ]</span>
                <span class="menu-btn-meta">${rec.campaignsWon} CAMPAIGNS &middot; GLOBAL LEADERBOARD</span>
              </button>
            </div>
          </div>

          <div class="title-footer-strip">
            <span>GRID: OPERATIONAL</span>
            <span>UPLINK: ${isSupabaseConfigured ? 'SUPABASE CONNECTED' : 'LOCAL ONLY'}</span>
            <span>AUDIO: PROCEDURAL WEB SYNTH</span>
          </div>
        </div>
      `;
      return;
    }

    if (this.view === 'SKIRMISH') {
      const mapCards = SKIRMISH_MAPS.map((m) => {
        const active = this.selectedMap === m.missionIndex;
        return `
          <button
            class="skirmish-map-card ${active ? 'selected' : ''}"
            data-title-action="pick-map"
            data-map="${m.missionIndex}"
          >
            <div class="skirmish-map-head">
              <span class="skirmish-map-name">${m.title}</span>
              <span class="skirmish-map-nodes">${m.nodesLabel}</span>
            </div>
            <div class="skirmish-map-desc">${m.brief}</div>
          </button>
        `;
      }).join('');

      const diffBtns = DIFFICULTY_ORDER.map((diff) => {
        const active = this.selectedDifficulty === diff;
        const note =
          diff === 'RECRUIT'
            ? 'Slower enemy waves & no starting HQ turrets'
            : diff === 'COMMANDER'
              ? 'Balanced tactical tug-of-war (Recommended)'
              : 'Aggressive multi-front armor & Laser Obelisks';
        return `
          <button
            class="skirmish-diff-btn ${active ? `active-${diff}` : ''}"
            data-title-action="pick-diff"
            data-diff="${diff}"
          >
            <span class="skirmish-diff-name">${diff}</span>
            <span class="skirmish-diff-note">${note}</span>
          </button>
        `;
      }).join('');

      this.contentEl.innerHTML = `
        <div class="title-modal-card">
          <div class="title-modal-header">
            <div>
              <div class="title-kicker">TACTICAL SIMULATION CONFIGURATOR</div>
              <h2 class="title-modal-heading">QUICK SKIRMISH</h2>
            </div>
            <button class="title-back-btn" data-title-action="back-main">[ &lt; BACK ]</button>
          </div>

          <div class="skirmish-section">
            <div class="skirmish-section-label">1. SELECT THEATER MAP</div>
            <div class="skirmish-map-grid">${mapCards}</div>
          </div>

          <div class="skirmish-section">
            <div class="skirmish-section-label">2. SELECT HOSTILE THREAT PROFILE</div>
            <div class="skirmish-diff-grid">${diffBtns}</div>
          </div>

          <div class="title-modal-actions">
            <button class="outcome-secondary-btn" data-title-action="back-main">CANCEL</button>
            <button class="outcome-restart-btn" data-title-action="launch-skirmish">
              [ DEPLOY TO ${SKIRMISH_MAPS[this.selectedMap - 1].title} ]
            </button>
          </div>
        </div>
      `;
      return;
    }

    if (this.view === 'MANUAL') {
      this.contentEl.innerHTML = `
        <div class="title-modal-card manual-card">
          <div class="title-modal-header">
            <div>
              <div class="title-kicker">EVA TACTICAL HANDBOOK // CLASSIFIED</div>
              <h2 class="title-modal-heading">FIELD MANUAL</h2>
            </div>
            <button class="title-back-btn" data-title-action="back-main">[ &lt; BACK ]</button>
          </div>

          <div class="manual-grid">
            <div class="manual-block">
              <div class="manual-block-title">BUNKER CONTROLS &amp; HOTKEYS</div>
              <ul class="manual-list">
                <li><strong>Left-Click Sector</strong> &mdash; Select sector &amp; inspect garrison</li>
                <li><strong>Right-Click Adjacent Sector</strong> (or <code>Shift+Click</code>) &mdash; Deploy stationed squads</li>
                <li><strong><code>SPACE</code></strong> &mdash; Pause / Resume Tactical Clock (RTwP)</li>
                <li><strong><code>1</code>&ndash;<code>9</code></strong> &mdash; Jump directly to Sector <code>SEC-01</code>&ndash;<code>SEC-09</code></li>
                <li><strong><code>Q</code> / <code>W</code> / <code>E</code></strong> &mdash; Switch EVA Deck tabs (Build / Train / Ops)</li>
                <li><strong>Left / Right-Click EVA Card</strong> &mdash; Queue / Cancel with prorated refund</li>
                <li><strong><code>ESC</code></strong> &mdash; Cancel targeting mode or skip briefing</li>
              </ul>
            </div>

            <div class="manual-block">
              <div class="manual-block-title">RPS COMBAT MATRIX &amp; DEFENSES</div>
              <ul class="manual-list">
                <li><strong>INFANTRY ($100)</strong> &mdash; <span class="m-good">1.5x</span> vs Rocket Squad &middot; <span class="m-bad">0.5x</span> vs Light Tank</li>
                <li><strong>ROCKET SQUAD ($250)</strong> &mdash; <span class="m-good">1.8x</span> vs Light Tank &middot; <span class="m-bad">0.6x</span> vs Infantry</li>
                <li><strong>LIGHT TANK ($600)</strong> &mdash; <span class="m-good">1.6x</span> vs Infantry &middot; <span class="m-bad">0.7x</span> vs Rocket Squad</li>
                <li><strong>GUN TURRET ($350)</strong> &mdash; Fortifies selected friendly sector (<span class="m-good">1.8x</span> vs Infantry)</li>
                <li><strong>LASER OBELISK ($750)</strong> &mdash; Heavy anti-armor beam (<span class="m-good">2.2x</span> vs Light Tank)</li>
                <li><strong>STANCES</strong> &mdash; <code>HOLD</code> boosts defense; <code>RETREAT</code> falls back toward HQ</li>
              </ul>
            </div>

            <div class="manual-block full-span">
              <div class="manual-block-title">POWER GRID &amp; ORBITAL OPS RULES</div>
              <ul class="manual-list two-col">
                <li><strong>LOW POWER PENALTY:</strong> If Power Used exceeds Capacity, construction &amp; training speed is <strong>halved</strong> and radar intel on unscouted sectors degrades.</li>
                <li><strong>OBELISK &amp; ION LOCKOUT:</strong> During <code>LOW POWER</code>, all <strong>Laser Obelisks go OFFLINE</strong> and Orbital <strong>Ion Cannon</strong> charging pauses until Power Plants restore surplus MW.</li>
              </ul>
            </div>
          </div>

          <div class="title-modal-actions">
            <button class="outcome-restart-btn" data-title-action="back-main">[ ACKNOWLEDGED ]</button>
          </div>
        </div>
      `;
      return;
    }

    // SERVICE RECORD (LOCAL ARCHIVE + GLOBAL LEADERBOARD)
    this.renderServiceRecordView();
  }

  private renderServiceRecordView(): void {
    if (!this.contentEl) return;
    const rec = loadServiceRecord();
    const bestTimeStr = rec.bestCampaignTime !== null ? formatTickTime(rec.bestCampaignTime) : '--:--';
    const updatedStr = rec.lastUpdatedIso
      ? new Date(rec.lastUpdatedIso).toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        })
      : 'NO OPERATIONS LOGGED';

    const localBody = `
      <div class="record-stat-grid">
        <div class="record-stat-tile highlight">
          <span class="record-stat-label">CAMPAIGNS WON</span>
          <span class="record-stat-value">${rec.campaignsWon}</span>
          <span class="record-stat-sub">FULL 3-MISSION RUNS</span>
        </div>
        <div class="record-stat-tile highlight">
          <span class="record-stat-label">BEST CAMPAIGN TIME</span>
          <span class="record-stat-value">${bestTimeStr}</span>
          <span class="record-stat-sub">FASTEST CITADEL CLEAR</span>
        </div>
        <div class="record-stat-tile">
          <span class="record-stat-label">HOSTILES DESTROYED</span>
          <span class="record-stat-value">${rec.totalHostilesDestroyed.toLocaleString()}</span>
          <span class="record-stat-sub">CONFIRMED KILLS</span>
        </div>
        <div class="record-stat-tile">
          <span class="record-stat-label">SKIRMISHES WON</span>
          <span class="record-stat-value">${rec.skirmishesWon}</span>
          <span class="record-stat-sub">SINGLE-THEATER WINS</span>
        </div>
        <div class="record-stat-tile">
          <span class="record-stat-label">OPERATIONS CLEARED</span>
          <span class="record-stat-value">${rec.missionsWon}</span>
          <span class="record-stat-sub">TOTAL VICTORIES</span>
        </div>
        <div class="record-stat-tile">
          <span class="record-stat-label">SQUADS TRAINED</span>
          <span class="record-stat-value">${rec.totalSquadsTrained.toLocaleString()}</span>
          <span class="record-stat-sub">AIRSTRIKES: ${rec.totalAirstrikesCalled} &middot; ION: ${rec.totalIonCannonsFired}</span>
        </div>
      </div>
    `;

    let globalTableHtml = '';
    if (this.lbLoading) {
      globalTableHtml = `<div class="lb-state-box">QUERYING GLOBAL COMMAND LEDGER...</div>`;
    } else if (this.lbError) {
      globalTableHtml = `<div class="lb-state-box error">${escapeHtml(this.lbError)}</div>`;
    } else if (this.lbEntries.length === 0) {
      globalTableHtml = `
        <div class="lb-state-box">
          NO SCORES LOGGED YET FOR <strong>${this.lbMode}</strong> // <strong>${this.lbDifficulty}</strong>.
          <br />WIN AN OPERATION AND POST THE FIRST RECORD!
        </div>
      `;
    } else {
      const rows = this.lbEntries
        .map((row, idx) => {
          const isMe = this.authProfile?.userId === row.user_id;
          const mapShort = row.map_name.replace(/^OPERATION:\s*/i, '');
          return `
            <tr class="${isMe ? 'lb-own-row' : ''}">
              <td class="lb-rank">#${idx + 1}</td>
              <td class="lb-callsign">${escapeHtml(row.callsign)}${isMe ? ' <span class="lb-you">YOU</span>' : ''}</td>
              <td class="lb-map">${escapeHtml(mapShort)}</td>
              <td class="lb-time">${formatTickTime(row.clear_time_seconds)}</td>
              <td class="lb-kills">${row.hostiles_destroyed.toLocaleString()}</td>
            </tr>
          `;
        })
        .join('');

      globalTableHtml = `
        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead>
              <tr>
                <th>RANK</th>
                <th>CALLSIGN</th>
                <th>THEATER</th>
                <th>CLEAR TIME</th>
                <th>HOSTILES</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
    }

    const globalBody = `
      <div class="lb-filters">
        <div class="lb-filter-group">
          <span class="lb-filter-label">MODE:</span>
          <button class="lb-filter-btn ${this.lbMode === 'CAMPAIGN' ? 'active' : ''}" data-title-action="lb-mode" data-mode="CAMPAIGN">CAMPAIGN</button>
          <button class="lb-filter-btn ${this.lbMode === 'SKIRMISH' ? 'active' : ''}" data-title-action="lb-mode" data-mode="SKIRMISH">SKIRMISH</button>
        </div>
        <div class="lb-filter-group">
          <span class="lb-filter-label">THREAT:</span>
          ${DIFFICULTY_ORDER.map(
            (d) =>
              `<button class="lb-filter-btn ${this.lbDifficulty === d ? `active-${d}` : ''}" data-title-action="lb-diff" data-diff="${d}">${d}</button>`
          ).join('')}
        </div>
        <button class="lb-refresh-btn" data-title-action="lb-refresh" title="Refresh global scores">[ REFRESH ]</button>
      </div>
      ${globalTableHtml}
    `;

    this.contentEl.innerHTML = `
      <div class="title-modal-card record-card">
        <div class="title-modal-header">
          <div>
            <div class="title-kicker">COMMANDER ARCHIVE // LOCAL &amp; GLOBAL TELEMETRY</div>
            <h2 class="title-modal-heading">SERVICE RECORD</h2>
          </div>
          <button class="title-back-btn" data-title-action="back-main">[ &lt; BACK ]</button>
        </div>

        <div class="record-tabs" role="tablist">
          <button
            class="record-tab-btn ${this.recordTab === 'LOCAL' ? 'active' : ''}"
            data-title-action="record-tab"
            data-tab="LOCAL"
          >LOCAL ARCHIVE</button>
          <button
            class="record-tab-btn ${this.recordTab === 'GLOBAL' ? 'active' : ''}"
            data-title-action="record-tab"
            data-tab="GLOBAL"
          >GLOBAL LEADERBOARD</button>
        </div>

        ${this.recordTab === 'LOCAL' ? localBody : globalBody}

        <div class="record-footer">
          <span>${
            this.recordTab === 'LOCAL'
              ? `LAST ENTRY: ${updatedStr}`
              : this.authProfile
                ? `SIGNED IN AS ${escapeHtml(this.authProfile.callsign)}`
                : 'GUEST MODE — SIGN IN TO POST SCORES'
          }</span>
          <div class="record-footer-btns">
            ${
              this.recordTab === 'GLOBAL' && !this.authProfile
                ? '<button class="outcome-secondary-btn" data-title-action="open-auth">[ SIGN IN ]</button>'
                : ''
            }
            <button class="outcome-restart-btn" data-title-action="back-main">[ RETURN TO MENU ]</button>
          </div>
        </div>
      </div>
    `;
  }

  public update(dt: number): void {
    if (!this.active || !this.ctx) return;
    this.elapsed += dt;
    this.radarAngle = (this.radarAngle + dt * 0.58) % (Math.PI * 2);
    this.drawRadarBackground();
  }

  private drawRadarBackground(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(w, h) * 0.46;

    ctx.fillStyle = '#070A08';
    ctx.fillRect(0, 0, w, h);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(51, 255, 102, 0.045)';
    ctx.lineWidth = 1;
    const step = 44;
    ctx.beginPath();
    for (let x = cx % step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = cy % step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Concentric range rings
    for (let i = 1; i <= 5; i += 1) {
      const r = (maxR / 5) * i;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = i === 3 ? 'rgba(51, 255, 102, 0.14)' : 'rgba(51, 255, 102, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Polar axes
    ctx.strokeStyle = 'rgba(51, 255, 102, 0.075)';
    ctx.beginPath();
    for (let i = 0; i < 12; i += 1) {
      const a = (i * Math.PI) / 6;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
    }
    ctx.stroke();

    // Rotating phosphor radar sweep wedge
    const sweepSpan = 0.62;
    const steps = 16;
    for (let i = 0; i < steps; i += 1) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const a0 = this.radarAngle - sweepSpan * (1 - t0);
      const a1 = this.radarAngle - sweepSpan * (1 - t1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, a0, a1);
      ctx.closePath();
      ctx.fillStyle = `rgba(51, 255, 102, ${0.012 + t1 * 0.12})`;
      ctx.fill();
    }

    // Leading radar beam edge
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.radarAngle) * maxR, cy + Math.sin(this.radarAngle) * maxR);
    ctx.strokeStyle = 'rgba(51, 255, 102, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Radar contact blips
    ctx.font = '10px monospace';
    for (const blip of RADAR_BLIPS) {
      let diff = (this.radarAngle - blip.angle) % (Math.PI * 2);
      if (diff < 0) diff += Math.PI * 2;
      const glow = Math.max(0.16, 1 - diff / (Math.PI * 1.4));
      const r = maxR * 0.62 * blip.radiusFrac;
      const bx = cx + Math.cos(blip.angle) * r;
      const by = cy + Math.sin(blip.angle) * r;
      const rgb = blip.hostile ? '255, 51, 51' : '51, 255, 102';

      ctx.beginPath();
      ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, ${glow * 0.9})`;
      ctx.fill();

      if (glow > 0.35) {
        ctx.beginPath();
        ctx.arc(bx, by, 5 + (1 - glow) * 14, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb}, ${glow * 0.45})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      ctx.fillStyle = `rgba(${rgb}, ${glow * 0.65})`;
      ctx.fillText(blip.label, bx + 7, by + 3);
    }

    // Corner telemetry readouts
    ctx.fillStyle = 'rgba(51, 255, 102, 0.32)';
    ctx.font = '10px monospace';
    const deg = String(Math.round(((this.radarAngle * 180) / Math.PI + 360) % 360)).padStart(3, '0');
    ctx.fillText(`AZIMUTH ${deg}° // SCAN ACTIVE`, 18, 22);
    ctx.fillText(`ORBITAL SAT-LINK: NOMINAL`, 18, h - 16);
    const pulse = Math.sin(this.elapsed * 2.4) > 0 ? 'LOCKED' : 'SYNC  ';
    const rightTxt = `EVA CORE v1.0 // ${pulse}`;
    ctx.fillText(rightTxt, w - ctx.measureText(rightTxt).width - 18, 22);
  }
}
