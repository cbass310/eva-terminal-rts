import type { AuthProfile } from '../services/supabase';
import { CAMPAIGN_PERKS, MISSIONS } from '../sim/config';
import { formatTickTime } from '../sim/engine';
import type { CampaignPerkId, GameState, MissionIndex } from '../sim/types';

export type ScorePostStatus = 'IDLE' | 'SUBMITTING' | 'POSTED' | 'ERROR';

export interface ScorePostState {
  status: ScorePostStatus;
  message?: string;
}

export interface CampaignModalActions {
  onSelectPerk: (perkId: CampaignPerkId) => void;
  onRetryMission: () => void;
  onRestartCampaign: () => void;
  onReturnToMenu: () => void;
  onPostScore: () => void;
  onOpenSignIn: () => void;
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export class CampaignModalController {
  private root: HTMLElement;
  private actions: CampaignModalActions;
  private renderedKey = '';

  constructor(root: HTMLElement, actions: CampaignModalActions) {
    this.root = root;
    this.actions = actions;

    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-modal-action]');
      if (!el) return;
      const act = el.dataset.modalAction;
      if (act === 'pick-perk' && el.dataset.perk) {
        this.actions.onSelectPerk(el.dataset.perk as CampaignPerkId);
      } else if (act === 'retry') {
        this.actions.onRetryMission();
      } else if (act === 'restart-campaign') {
        this.actions.onRestartCampaign();
      } else if (act === 'menu') {
        this.actions.onReturnToMenu();
      } else if (act === 'post-score') {
        this.actions.onPostScore();
      } else if (act === 'open-signin') {
        this.actions.onOpenSignIn();
      }
    });
  }

  public reset(): void {
    this.renderedKey = '';
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
  }

  private renderLeaderboardCta(
    authProfile: AuthProfile | null,
    postState: ScorePostState
  ): string {
    if (!authProfile) {
      return `
        <div class="leaderboard-post-bar guest">
          <div class="lb-post-info">
            <span class="lb-post-kicker">GLOBAL LEADERBOARD</span>
            <span class="lb-post-sub">Sign in with your Callsign to post this victory time.</span>
          </div>
          <button class="lb-post-btn" data-modal-action="open-signin">
            [ SIGN IN TO POST SCORE ]
          </button>
        </div>
      `;
    }

    if (postState.status === 'POSTED') {
      return `
        <div class="leaderboard-post-bar posted">
          <div class="lb-post-info">
            <span class="lb-post-kicker">GLOBAL LEADERBOARD // LOGGED</span>
            <span class="lb-post-sub">Score posted under callsign <strong>${escapeHtml(authProfile.callsign)}</strong>.</span>
          </div>
          <span class="lb-posted-badge">&#10003; POSTED</span>
        </div>
      `;
    }

    const isSubmitting = postState.status === 'SUBMITTING';
    const errLine =
      postState.status === 'ERROR' && postState.message
        ? `<div class="lb-post-err">${escapeHtml(postState.message)}</div>`
        : '';

    return `
      <div class="leaderboard-post-bar ready">
        <div class="lb-post-info">
          <span class="lb-post-kicker">GLOBAL LEADERBOARD // ${escapeHtml(authProfile.callsign)}</span>
          <span class="lb-post-sub">Transmit verified clear time to the global bunker ledger.</span>
          ${errLine}
        </div>
        <button class="lb-post-btn primary" data-modal-action="post-score" ${isSubmitting ? 'disabled' : ''}>
          ${isSubmitting ? 'TRANSMITTING...' : '[ POST SCORE TO GLOBAL LEADERBOARD ]'}
        </button>
      </div>
    `;
  }

  public render(
    state: GameState,
    overlayActive: boolean,
    authProfile: AuthProfile | null,
    postState: ScorePostState
  ): void {
    // Keep modal hidden while a fullscreen cutscene or title screen is active
    if (state.outcome === 'ONGOING' || overlayActive) {
      if (this.renderedKey !== 'HIDDEN') {
        this.renderedKey = 'HIDDEN';
        this.root.classList.add('hidden');
        this.root.innerHTML = '';
      }
      return;
    }

    const authKey = authProfile ? `${authProfile.userId}:${authProfile.callsign}` : 'GUEST';
    const postKey = `${postState.status}:${postState.message ?? ''}`;
    const key = `${state.mode}:${state.outcome}:${state.campaign.missionIndex}:${state.campaign.campaignComplete}:${state.campaign.pendingDraftPerks.join(',')}:${authKey}:${postKey}`;
    if (key === this.renderedKey) return;
    this.renderedKey = key;

    this.root.classList.remove('hidden');

    // 0. Quick Skirmish Victory
    if (state.mode === 'SKIRMISH' && state.outcome === 'VICTORY') {
      this.root.innerHTML = `
        <div class="outcome-box">
          <div class="outcome-kicker">QUICK SKIRMISH ACCOMPLISHED &mdash; ${state.difficulty}</div>
          <div class="outcome-title">SKIRMISH VICTORY</div>
          <div class="outcome-sub">
            Hostile Command HQ at ${state.enemyHqSectorId} secured on
            <span style="color:var(--amber)">${escapeHtml(state.campaign.missionName)}</span>.
            Local Service Record updated.
          </div>
          <div class="outcome-stats">
            <div class="stat-pair"><span class="stat-k">MISSION TIME</span><span class="stat-v">${formatTickTime(state.tickCount)}</span></div>
            <div class="stat-pair"><span class="stat-k">HOSTILES DESTROYED</span><span class="stat-v">${state.stats.enemyUnitsDestroyed}</span></div>
            <div class="stat-pair"><span class="stat-k">SQUADS TRAINED</span><span class="stat-v">${state.stats.playerUnitsBuilt}</span></div>
            <div class="stat-pair"><span class="stat-k">SECTORS CAPTURED</span><span class="stat-v">${state.stats.sectorsCaptured}</span></div>
            <div class="stat-pair"><span class="stat-k">AIRSTRIKES CALLED</span><span class="stat-v">${state.stats.airstrikesCalled}</span></div>
            <div class="stat-pair"><span class="stat-k">ION CANNONS FIRED</span><span class="stat-v">${state.stats.ionCannonsFired}</span></div>
          </div>
          ${this.renderLeaderboardCta(authProfile, postState)}
          <div class="outcome-actions-row">
            <button class="outcome-restart-btn" data-modal-action="retry">
              PLAY SKIRMISH AGAIN
            </button>
            <button class="outcome-secondary-btn" data-modal-action="menu">
              MAIN MENU
            </button>
          </div>
        </div>
      `;
      return;
    }

    // 1. Campaign Victory on Mission 1 or 2 -> Command Upgrade Draft Modal
    if (state.outcome === 'VICTORY' && !state.campaign.campaignComplete) {
      const nextIndex = Math.min(3, state.campaign.missionIndex + 1) as MissionIndex;
      const nextMission = MISSIONS[nextIndex];
      const perksHtml = state.campaign.pendingDraftPerks
        .map((perkId) => {
          const perk = CAMPAIGN_PERKS[perkId];
          return `
            <button class="perk-draft-card" data-modal-action="pick-perk" data-perk="${perk.id}">
              <div class="perk-draft-head">
                <span class="perk-cat">${perk.category}</span>
                <span class="perk-tag">${perk.shortTag}</span>
              </div>
              <div class="perk-name">${escapeHtml(perk.name.toUpperCase())}</div>
              <div class="perk-desc">${escapeHtml(perk.description)}</div>
              <div class="perk-pick-cta">[ REQUISITION UPGRADE ]</div>
            </button>
          `;
        })
        .join('');

      this.root.innerHTML = `
        <div class="outcome-box draft-box">
          <div class="outcome-kicker">MISSION ${state.campaign.missionIndex}/3 ACCOMPLISHED &mdash; ${escapeHtml(state.campaign.missionName)}</div>
          <div class="outcome-title">COMMAND UPGRADE DRAFT</div>
          <div class="outcome-sub">
            Select <strong>1 persistent Command Upgrade</strong> for the remainder of the Theater Campaign before deploying to
            <span style="color:var(--amber)">MISSION ${nextIndex}/3: ${escapeHtml(nextMission.codeName)}</span>.
          </div>
          <div class="outcome-stats compact">
            <div class="stat-pair"><span class="stat-k">MISSION TIME</span><span class="stat-v">${formatTickTime(state.tickCount)}</span></div>
            <div class="stat-pair"><span class="stat-k">HOSTILES DESTROYED</span><span class="stat-v">${state.stats.enemyUnitsDestroyed}</span></div>
            <div class="stat-pair"><span class="stat-k">SQUADS TRAINED</span><span class="stat-v">${state.stats.playerUnitsBuilt}</span></div>
            <div class="stat-pair"><span class="stat-k">SECTORS CAPTURED</span><span class="stat-v">${state.stats.sectorsCaptured}</span></div>
          </div>
          <div class="perk-draft-grid">${perksHtml}</div>
        </div>
      `;
      return;
    }

    // 2. Final Campaign Victory (Mission 3 complete)
    if (state.outcome === 'VICTORY' && state.campaign.campaignComplete) {
      const perkChips =
        state.campaign.activePerks.length > 0
          ? state.campaign.activePerks
              .map((p) => `<span class="perk-chip">${escapeHtml(CAMPAIGN_PERKS[p].name.toUpperCase())}</span>`)
              .join('')
          : '<span class="stat-k">NONE</span>';

      this.root.innerHTML = `
        <div class="outcome-box">
          <div class="outcome-kicker">ALL 3 OPERATIONS COMPLETE &mdash; ${state.difficulty}</div>
          <div class="outcome-title">THEATER CAMPAIGN VICTORY</div>
          <div class="outcome-sub">
            Enemy Citadel SEC-09 has fallen. All hostile command networks across the theater are permanently offline.
          </div>
          <div class="outcome-stats">
            <div class="stat-pair"><span class="stat-k">TOTAL RUN TIME</span><span class="stat-v">${formatTickTime(state.campaign.totalTime)}</span></div>
            <div class="stat-pair"><span class="stat-k">TOTAL HOSTILES DESTROYED</span><span class="stat-v">${state.campaign.totalHostilesDestroyed}</span></div>
            <div class="stat-pair"><span class="stat-k">TOTAL SQUADS TRAINED</span><span class="stat-v">${state.campaign.totalSquadsTrained}</span></div>
            <div class="stat-pair"><span class="stat-k">SECTORS CAPTURED</span><span class="stat-v">${state.campaign.totalSectorsCaptured}</span></div>
            <div class="stat-pair"><span class="stat-k">AIRSTRIKES CALLED</span><span class="stat-v">${state.campaign.totalAirstrikesCalled}</span></div>
            <div class="stat-pair"><span class="stat-k">ION CANNONS FIRED</span><span class="stat-v">${state.campaign.totalIonCannonsFired}</span></div>
          </div>
          <div class="campaign-perks-recap">
            <span class="stat-k">COMMAND UPGRADES:</span>
            <div class="perk-chip-row">${perkChips}</div>
          </div>
          ${this.renderLeaderboardCta(authProfile, postState)}
          <div class="outcome-actions-row">
            <button class="outcome-restart-btn" data-modal-action="restart-campaign">
              LAUNCH NEW CAMPAIGN
            </button>
            <button class="outcome-secondary-btn" data-modal-action="menu">
              MAIN MENU
            </button>
          </div>
        </div>
      `;
      return;
    }

    // 3. Defeat Modal (Skirmish or Campaign)
    const isSkirmish = state.mode === 'SKIRMISH';
    this.root.innerHTML = `
      <div class="outcome-box defeat">
        <div class="outcome-kicker">${
          isSkirmish
            ? `SKIRMISH FAILED &mdash; ${escapeHtml(state.campaign.missionName)}`
            : `MISSION ${state.campaign.missionIndex}/3 FAILED &mdash; ${escapeHtml(state.campaign.missionName)}`
        }</div>
        <div class="outcome-title">COMMAND HQ LOST // DEFEAT</div>
        <div class="outcome-sub">
          ${
            isSkirmish
              ? `Hostile forces have overrun ${state.playerHqSectorId}. Redeploy to try again or return to the main command menu.`
              : `Hostile forces have overrun ${state.playerHqSectorId}. Re-establish uplink to retry this operation with your active Command Upgrades, or return to menu.`
          }
        </div>
        <div class="outcome-stats">
          <div class="stat-pair"><span class="stat-k">MISSION TIME</span><span class="stat-v">${formatTickTime(state.tickCount)}</span></div>
          <div class="stat-pair"><span class="stat-k">SECTORS CAPTURED</span><span class="stat-v">${state.stats.sectorsCaptured}</span></div>
          <div class="stat-pair"><span class="stat-k">SQUADS TRAINED</span><span class="stat-v">${state.stats.playerUnitsBuilt}</span></div>
          <div class="stat-pair"><span class="stat-k">HOSTILES DESTROYED</span><span class="stat-v">${state.stats.enemyUnitsDestroyed}</span></div>
        </div>
        <div class="outcome-actions-row">
          <button class="outcome-restart-btn" data-modal-action="retry">
            ${isSkirmish ? 'RETRY SKIRMISH' : `RETRY MISSION ${state.campaign.missionIndex}/3`}
          </button>
          ${
            isSkirmish
              ? ''
              : '<button class="outcome-secondary-btn" data-modal-action="restart-campaign">RESTART (M1)</button>'
          }
          <button class="outcome-secondary-btn" data-modal-action="menu">
            MAIN MENU
          </button>
        </div>
      </div>
    `;
  }
}
