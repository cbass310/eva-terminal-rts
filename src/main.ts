import './style.css';
import { TacticalAudio } from './audio/synth';
import { HoloPreviewRenderer } from './render/holoPreview';
import { SkirmishViewportRenderer } from './render/skirmishCanvas';
import { TacticalCanvasRenderer } from './render/tacticalCanvas';
import { MISSIONS } from './sim/config';
import {
  beginTargetingPower,
  cancelBuilding,
  cancelTargetingPower,
  cancelUnit,
  createInitialState,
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
import type { GameState, SquadStance } from './sim/types';
import { BriefingController } from './ui/briefing';
import { CampaignModalController } from './ui/campaignModal';
import { CutscenePlayer } from './ui/cutscenePlayer';
import { BunkerHud } from './ui/hud';

const STANCE_CYCLE: SquadStance[] = ['ENGAGE', 'HOLD', 'RETREAT'];

function bootstrap(): void {
  let state: GameState = createInitialState();
  let victoryCutscenePlayed = false;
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
  if (!canvasEl || !skirmishEl || !holoEl || !briefingEl || !modalEl || !cutsceneEl) {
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
    victoryCutscenePlayed = false;
    briefing.reset();
    campaignModal.reset();
    holo.setBlueprint(state.hoveredBlueprint);
    processEvents();
    markDirty();
    void cutscene.play('mission1');
  };

  const campaignModal = new CampaignModalController(modalEl, {
    onSelectPerk: (perkId) => {
      audio.unlock();
      audio.playBuildComplete();
      state = draftPerkAndAdvanceMission(state, perkId);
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
      audio.playSonarPing();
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
      launchFreshCampaign();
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

  // Keyboard hotkeys: Esc (Skip cutscene / cancel target), Space (Pause), 1-9 (Select Sector), Q/W/E (EVA tabs)
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.key === 'Escape') {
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

    if (cutscene.isActive()) return;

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

    if (!cutscene.isActive() && state.speed > 0 && state.outcome === 'ONGOING') {
      simAccumulator += dt * state.speed;
      while (simAccumulator >= 1.0) {
        simAccumulator -= 1.0;
        tick(state);
        processEvents();
        hudDirty = true;
        if (state.outcome !== 'ONGOING') {
          simAccumulator = 0;
          if (state.outcome === 'VICTORY' && state.campaign.campaignComplete && !victoryCutscenePlayed) {
            victoryCutscenePlayed = true;
            void cutscene.play('victory');
          }
          break;
        }
      }
    }

    const subTickRatio = !cutscene.isActive() && state.speed > 0 ? Math.min(1, simAccumulator) : 0;
    tactical.render(state, dt, subTickRatio);
    skirmish.render(state, dt);
    holo.render(dt, state.lowPower);
    briefing.update(dt);
    cutscene.update(dt);

    if (hudDirty) {
      hud.render(state, audio.isMuted());
      campaignModal.render(state, cutscene.isActive());
      hudDirty = false;
    }

    requestAnimationFrame(frame);
  };

  hud.render(state, audio.isMuted());
  campaignModal.render(state, true);
  processEvents();
  void cutscene.play('mission1');
  requestAnimationFrame(frame);
}

bootstrap();
