import './style.css';
import { TacticalAudio } from './audio/synth';
import { HoloPreviewRenderer } from './render/holoPreview';
import { SkirmishViewportRenderer } from './render/skirmishCanvas';
import { TacticalCanvasRenderer } from './render/tacticalCanvas';
import {
  getCurrentProfile,
  onAuthStateChanged,
  signOutUplink,
  submitLeaderboardScore,
  type AuthProfile,
} from './services/supabase';
import { MISSIONS } from './sim/config';
import {
  beginTargetingPower,
  cancelBuilding,
  cancelTargetingPower,
  cancelUnit,
  createInitialState,
  createSkirmishState,
  deploySquads,
  draftPerkAndAdvanceMission,
  drainTransmissions,
  drainVisualEvents,
  queueBuilding,
  queueUnit,
  resetMatch,
  retryCurrentMission,
  selectSector,
  setActiveTab,
  setDifficulty,
  setHoveredBlueprint,
  setSectorStance,
  setSpeed,
  setSquadStance,
  tick,
  togglePause,
  triggerSupportPower,
} from './sim/engine';
import type { Difficulty, GameState, MissionIndex, SquadStance } from './sim/types';
import { AuthModalController } from './ui/authModal';
import { BriefingController } from './ui/briefing';
import { CampaignModalController, type ScorePostState } from './ui/campaignModal';
import { CutscenePlayer } from './ui/cutscenePlayer';
import { BunkerHud } from './ui/hud';
import { recordMissionVictory } from './ui/storage';
import { TitleScreenController } from './ui/titleScreen';

const STANCE_CYCLE: SquadStance[] = ['ENGAGE', 'HOLD', 'RETREAT'];

function bootstrap(): void {
  let state: GameState = createInitialState();
  let hasActiveSession = false;
  let victoryCutscenePlayed = false;
  let victoryRecorded = false;
  let authProfile: AuthProfile | null = null;
  let scorePostState: ScorePostState = { status: 'IDLE' };
  const audio = new TacticalAudio();

  const unlockAudioOnce = () => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockAudioOnce, { once: true });
  window.addEventListener('keydown', unlockAudioOnce, { once: true });

  const canvasEl = document.getElementById('tactical-canvas') as HTMLCanvasElement | null;
  const skirmishEl = document.getElementById('skirmish-canvas') as HTMLCanvasElement | null;
  const holoEl = document.getElementById('holo-container');
  const briefingEl = document.getElementById('briefing-box');
  const modalEl = document.getElementById('outcome-modal');
  const cutsceneEl = document.getElementById('cutscene-overlay');
  const titleEl = document.getElementById('title-screen');
  const authEl = document.getElementById('auth-modal');
  if (!canvasEl || !skirmishEl || !holoEl || !briefingEl || !modalEl || !cutsceneEl || !titleEl || !authEl) {
    throw new Error('Required application mount containers not found.');
  }

  const holo = new HoloPreviewRenderer(holoEl);
  const skirmish = new SkirmishViewportRenderer(skirmishEl);
  const briefing = new BriefingController(briefingEl, {
    onOpen: () => audio.playRadioSquelch(true),
    onClose: () => audio.playRadioSquelch(false),
  });

  let hudDirty = true;
  const markDirty = () => {
    hudDirty = true;
  };

  const applyAuthProfile = (profile: AuthProfile | null) => {
    authProfile = profile;
    titleScreen.setAuthProfile(profile);
    markDirty();
  };

  const authModal = new AuthModalController(authEl, {
    onAuthenticated: (profile) => {
      applyAuthProfile(profile);
    },
    onUiClick: (freq) => {
      audio.unlock();
      audio.playUiClick(freq ?? 640);
    },
  });

  const cutscene = new CutscenePlayer(cutsceneEl, {
    isMuted: () => audio.isMuted(),
    onRadioSquelch: (opening) => audio.playRadioSquelch(opening),
    onComplete: () => {
      markDirty();
    },
  });

  const processEvents = () => {
    const events = drainVisualEvents(state);
    for (const ev of events) {
      tactical.pushEvent(ev, state);
      skirmish.pushEvent(ev, state);
      audio.handleVisualEvent(ev);
    }
    const transmissions = drainTransmissions(state);
    for (const tx of transmissions) {
      briefing.enqueue(tx);
    }
  };

  const launchFreshCampaign = () => {
    state = resetMatch(state.difficulty);
    hasActiveSession = true;
    victoryCutscenePlayed = false;
    victoryRecorded = false;
    scorePostState = { status: 'IDLE' };
    briefing.reset();
    campaignModal.reset();
    holo.setBlueprint(state.hoveredBlueprint);
    processEvents();
    markDirty();
    void cutscene.play('mission1');
  };

  const launchQuickSkirmish = (missionIndex: MissionIndex, difficulty: Difficulty) => {
    state = createSkirmishState(missionIndex, difficulty);
    hasActiveSession = true;
    victoryCutscenePlayed = false;
    victoryRecorded = false;
    scorePostState = { status: 'IDLE' };
    cutscene.cancel();
    briefing.reset();
    campaignModal.reset();
    holo.setBlueprint(state.hoveredBlueprint);
    processEvents();
    markDirty();
  };

  const openMainMenu = () => {
    if (state.speed > 0) {
      setSpeed(state, 0);
    }
    cutscene.cancel();
    campaignModal.reset();
    titleScreen.show({
      canResume: hasActiveSession && state.outcome === 'ONGOING',
      difficulty: state.difficulty,
    });
    markDirty();
  };

  const handlePostCurrentScore = async () => {
    if (!authProfile) {
      authModal.show('SIGN_IN');
      return;
    }
    if (scorePostState.status === 'SUBMITTING' || scorePostState.status === 'POSTED') return;

    const isCampaign = state.mode === 'CAMPAIGN';
    const clearTimeSeconds = isCampaign ? state.campaign.totalTime : state.tickCount;
    const hostilesDestroyed = isCampaign
      ? state.campaign.totalHostilesDestroyed
      : state.stats.enemyUnitsDestroyed;
    const mapName = isCampaign ? 'THEATER CAMPAIGN (3 OPS)' : state.campaign.missionName;

    scorePostState = { status: 'SUBMITTING' };
    markDirty();

    const res = await submitLeaderboardScore({
      mode: state.mode,
      mapName,
      difficulty: state.difficulty,
      clearTimeSeconds,
      hostilesDestroyed,
      callsign: authProfile.callsign,
    });

    if (res.ok) {
      audio.playBuildComplete();
      scorePostState = { status: 'POSTED' };
    } else {
      audio.playCancelClick();
      scorePostState = {
        status: 'ERROR',
        message: res.error ?? 'Failed to post score.',
      };
    }
    markDirty();
  };

  const titleScreen = new TitleScreenController(titleEl, {
    onStartCampaign: () => {
      audio.unlock();
      launchFreshCampaign();
    },
    onStartSkirmish: (missionIndex, difficulty) => {
      audio.unlock();
      launchQuickSkirmish(missionIndex, difficulty);
    },
    onOpenAuth: () => {
      audio.unlock();
      authModal.show('SIGN_IN');
    },
    onSignOut: () => {
      audio.unlock();
      void signOutUplink().then(() => {
        applyAuthProfile(null);
      });
    },
    onResumeOperation: () => {
      audio.unlock();
      markDirty();
    },
    onUiClick: (freq) => {
      audio.unlock();
      audio.playUiClick(freq ?? 640);
    },
  });

  const campaignModal = new CampaignModalController(modalEl, {
    onSelectPerk: (perkId) => {
      audio.unlock();
      audio.playBuildComplete();
      state = draftPerkAndAdvanceMission(state, perkId);
      victoryCutscenePlayed = false;
      victoryRecorded = false;
      scorePostState = { status: 'IDLE' };
      briefing.reset();
      campaignModal.reset();
      holo.setBlueprint(state.hoveredBlueprint);
      processEvents();
      markDirty();
      void cutscene.play(MISSIONS[state.campaign.missionIndex].cutsceneId);
    },
    onRetryMission: () => {
      audio.unlock();
      audio.playUiClick(700);
      state = retryCurrentMission(state);
      victoryCutscenePlayed = false;
      victoryRecorded = false;
      scorePostState = { status: 'IDLE' };
      briefing.reset();
      campaignModal.reset();
      holo.setBlueprint(state.hoveredBlueprint);
      processEvents();
      markDirty();
    },
    onRestartCampaign: () => {
      audio.unlock();
      audio.playUiClick(700);
      launchFreshCampaign();
    },
    onReturnToMenu: () => {
      audio.unlock();
      audio.playUiClick(580);
      openMainMenu();
    },
    onPostScore: () => {
      audio.unlock();
      audio.playUiClick(720);
      void handlePostCurrentScore();
    },
    onOpenSignIn: () => {
      audio.unlock();
      audio.playUiClick(680);
      authModal.show('SIGN_IN');
    },
  });

  const tactical = new TacticalCanvasRenderer(canvasEl, {
    onSelectSector: (sectorId) => {
      audio.unlock();
      audio.playUiClick(640);
      selectSector(state, sectorId);
      markDirty();
    },
    onDeployToSector: (targetSectorId) => {
      audio.unlock();
      const count = deploySquads(state, state.selectedSectorId, targetSectorId);
      if (count > 0) {
        processEvents();
      } else {
        audio.playCancelClick();
      }
      markDirty();
    },
    onTriggerTargeting: (sectorId) => {
      audio.unlock();
      if (state.targetingPower) {
        const ok = triggerSupportPower(state, state.targetingPower, sectorId);
        if (ok) processEvents();
        else audio.playCancelClick();
        markDirty();
      }
    },
    onCancelTargeting: () => {
      audio.playCancelClick();
      cancelTargetingPower(state);
      markDirty();
    },
    onRadarSweep: () => {
      if (!titleScreen.isActive() && !cutscene.isActive() && !authModal.isOpen()) {
        audio.playSonarPing();
      }
    },
  });

  const hud = new BunkerHud({
    onSetSpeed: (speed) => {
      audio.unlock();
      audio.playUiClick(speed === 2 ? 780 : 620);
      setSpeed(state, speed);
      markDirty();
    },
    onTogglePause: () => {
      audio.unlock();
      audio.playUiClick(500);
      togglePause(state);
      markDirty();
    },
    onSetDifficulty: (difficulty) => {
      audio.unlock();
      audio.playUiClick(660);
      setDifficulty(state, difficulty);
      markDirty();
    },
    onToggleMute: () => {
      audio.toggleMuted();
      cutscene.syncMute();
      markDirty();
    },
    onRestart: () => {
      audio.unlock();
      audio.playUiClick(700);
      if (state.mode === 'SKIRMISH') {
        launchQuickSkirmish(state.campaign.missionIndex, state.difficulty);
      } else {
        launchFreshCampaign();
      }
    },
    onOpenMenu: () => {
      audio.unlock();
      audio.playUiClick(580);
      openMainMenu();
    },
    onMobileTabChange: () => {
      audio.unlock();
      audio.playUiClick(620);
      requestAnimationFrame(() => {
        tactical.resize();
        skirmish.resize();
        holo.resize();
      });
    },
    onSelectSector: (sectorId) => {
      audio.unlock();
      audio.playUiClick(640);
      selectSector(state, sectorId);
      markDirty();
    },
    onSetSectorStance: (sectorId, stance) => {
      audio.unlock();
      audio.playUiClick(580);
      setSectorStance(state, sectorId, stance);
      markDirty();
    },
    onCycleSquadStance: (squadId) => {
      audio.unlock();
      const sq = state.squads.find((s) => s.id === squadId && s.owner === 'PLAYER');
      if (!sq) return;
      const next = STANCE_CYCLE[(STANCE_CYCLE.indexOf(sq.stance) + 1) % STANCE_CYCLE.length];
      audio.playUiClick(600);
      setSquadStance(state, squadId, next);
      markDirty();
    },
    onDeploySector: (from, to) => {
      audio.unlock();
      const count = deploySquads(state, from, to);
      if (count > 0) processEvents();
      else audio.playCancelClick();
      markDirty();
    },
    onSwitchTab: (tab) => {
      audio.unlock();
      audio.playUiClick(680);
      setActiveTab(state, tab);
      if (tab === 'BUILD') setHoveredBlueprint(state, 'POWER_PLANT');
      else if (tab === 'TRAIN') setHoveredBlueprint(state, 'INFANTRY');
      else setHoveredBlueprint(state, 'AIRSTRIKE');
      holo.setBlueprint(state.hoveredBlueprint);
      markDirty();
    },
    onHoverBlueprint: (bp) => {
      if (state.hoveredBlueprint !== bp) {
        setHoveredBlueprint(state, bp);
        holo.setBlueprint(bp);
        markDirty();
      }
    },
    onQueueBuilding: (type) => {
      audio.unlock();
      if (queueBuilding(state, type)) audio.playUiClick(720);
      else audio.playCancelClick();
      markDirty();
    },
    onCancelBuilding: (type) => {
      audio.unlock();
      cancelBuilding(state, type);
      audio.playCancelClick();
      markDirty();
    },
    onQueueUnit: (type) => {
      audio.unlock();
      if (queueUnit(state, type)) audio.playUiClick(740);
      else audio.playCancelClick();
      markDirty();
    },
    onCancelUnit: (type) => {
      audio.unlock();
      cancelUnit(state, type);
      audio.playCancelClick();
      markDirty();
    },
    onArmPower: (power) => {
      audio.unlock();
      if (state.targetingPower === power) {
        cancelTargetingPower(state);
        audio.playCancelClick();
      } else if (beginTargetingPower(state, power)) {
        audio.playUiClick(840);
        if (window.innerWidth <= 900 && hud.getMobileTab() !== 'RADAR') {
          hud.setMobileTab('RADAR', true);
        }
      } else {
        audio.playCancelClick();
      }
      markDirty();
    },
    onCancelPower: () => {
      audio.unlock();
      cancelTargetingPower(state);
      audio.playCancelClick();
      markDirty();
    },
  });

  const syncAllViewports = () => {
    requestAnimationFrame(() => {
      tactical.resize();
      skirmish.resize();
      holo.resize();
    });
  };
  window.addEventListener('resize', syncAllViewports);
  window.addEventListener('orientationchange', syncAllViewports);

  // Restore any existing Supabase auth session & listen for changes
  void getCurrentProfile().then((profile) => {
    applyAuthProfile(profile);
  });
  onAuthStateChanged((profile) => {
    applyAuthProfile(profile);
  });

  // Keyboard hotkeys: Esc (Auth / Menu / Cutscene / Target), Space (Pause), 1-9 (Sector), Q/W/E (EVA tabs)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (authModal.handleEscape()) {
        e.preventDefault();
        return;
      }
      if (titleScreen.handleEscape()) {
        e.preventDefault();
        return;
      }
      if (cutscene.skipIfActive()) {
        e.preventDefault();
        return;
      }
      if (state.targetingPower) {
        e.preventDefault();
        audio.playCancelClick();
        cancelTargetingPower(state);
        markDirty();
        return;
      }
    }

    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (authModal.isOpen() || titleScreen.isActive() || cutscene.isActive()) return;

    if (e.code === 'Space') {
      e.preventDefault();
      audio.playUiClick(500);
      togglePause(state);
      markDirty();
      return;
    }

    if (e.key >= '1' && e.key <= '9') {
      const idx = Number(e.key) - 1;
      const secId = state.sectorOrder[idx];
      if (secId) {
        e.preventDefault();
        audio.playUiClick(640);
        selectSector(state, secId);
        markDirty();
      }
      return;
    }

    const lower = e.key.toLowerCase();
    if (lower === 'q') {
      audio.playUiClick(680);
      setActiveTab(state, 'BUILD');
      setHoveredBlueprint(state, 'POWER_PLANT');
      holo.setBlueprint('POWER_PLANT');
      markDirty();
    } else if (lower === 'w') {
      audio.playUiClick(680);
      setActiveTab(state, 'TRAIN');
      setHoveredBlueprint(state, 'INFANTRY');
      holo.setBlueprint('INFANTRY');
      markDirty();
    } else if (lower === 'e') {
      audio.playUiClick(680);
      setActiveTab(state, 'OPS');
      setHoveredBlueprint(state, 'AIRSTRIKE');
      holo.setBlueprint('AIRSTRIKE');
      markDirty();
    }
  });

  let lastTime = performance.now();
  let simAccumulator = 0;

  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    const overlayBlocking = authModal.isOpen() || titleScreen.isActive() || cutscene.isActive();

    if (!overlayBlocking && state.speed > 0 && state.outcome === 'ONGOING') {
      simAccumulator += dt * state.speed;
      while (simAccumulator >= 1.0) {
        simAccumulator -= 1.0;
        tick(state);
        processEvents();
        hudDirty = true;
        if (state.outcome !== 'ONGOING') {
          simAccumulator = 0;
          if (state.outcome === 'VICTORY' && !victoryRecorded) {
            victoryRecorded = true;
            scorePostState = { status: 'IDLE' };
            recordMissionVictory(state);
          }
          if (
            state.mode === 'CAMPAIGN' &&
            state.outcome === 'VICTORY' &&
            state.campaign.campaignComplete &&
            !victoryCutscenePlayed
          ) {
            victoryCutscenePlayed = true;
            void cutscene.play('victory');
          }
          break;
        }
      }
    }

    if (titleScreen.isActive()) {
      titleScreen.update(dt);
    } else {
      const subTickRatio = !overlayBlocking && state.speed > 0 ? Math.min(1, simAccumulator) : 0;
      tactical.render(state, dt, subTickRatio);
      skirmish.render(state, dt);
      holo.render(dt, state.lowPower);
      briefing.update(dt);
      cutscene.update(dt);
    }

    if (hudDirty) {
      hud.render(state, audio.isMuted(), authProfile?.callsign ?? null);
      campaignModal.render(
        state,
        titleScreen.isActive() || cutscene.isActive(),
        authProfile,
        scorePostState
      );
      hudDirty = false;
    }

    requestAnimationFrame(frame);
  };

  hud.render(state, audio.isMuted(), null);
  campaignModal.render(state, true, null, scorePostState);
  titleScreen.show({ canResume: false, difficulty: state.difficulty });
  requestAnimationFrame(frame);
}

bootstrap();
