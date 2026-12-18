import './style.css';
import { TacticalAudio } from './audio/synth';
import { HoloPreviewRenderer } from './render/holoPreview';
import { SkirmishViewportRenderer } from './render/skirmishCanvas';
import { TacticalCanvasRenderer } from './render/tacticalCanvas';
import {
  beginTargetingPower,
  cancelBuilding,
  cancelTargetingPower,
  cancelUnit,
  createInitialState,
  deploySquads,
  drainTransmissions,
  drainVisualEvents,
  queueBuilding,
  queueUnit,
  resetMatch,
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
import type { GameState, SectorId, SquadStance } from './sim/types';
import { BriefingController } from './ui/briefing';
import { BunkerHud } from './ui/hud';

const STANCE_CYCLE: SquadStance[] = ['ENGAGE', 'HOLD', 'RETREAT'];

function bootstrap(): void {
  let state: GameState = createInitialState();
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
  if (!canvasEl || !skirmishEl || !holoEl || !briefingEl) {
    throw new Error('Required canvas, skirmish, hologram, or briefing elements not found.');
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
      markDirty();
    },
    onRestart: () => {
      audio.unlock();
      audio.playUiClick(700);
      state = resetMatch(state.difficulty);
      briefing.reset();
      processEvents();
      holo.setBlueprint(state.hoveredBlueprint);
      markDirty();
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
      const refunded = cancelBuilding(state, type);
      if (refunded > 0 || state.buildingQueue.length >= 0) audio.playCancelClick();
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

  // Keyboard hotkeys: Space (Pause/Resume), 1-5 (Select Sectors), Q/W/E (EVA tabs), Esc (Cancel target)
  const sectorKeys: Record<string, SectorId> = {
    '1': 'SEC-01',
    '2': 'SEC-02',
    '3': 'SEC-03',
    '4': 'SEC-04',
    '5': 'SEC-05',
  };

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.code === 'Space') {
      e.preventDefault();
      audio.playUiClick(500);
      togglePause(state);
      markDirty();
      return;
    }

    if (e.key === 'Escape' && state.targetingPower) {
      e.preventDefault();
      audio.playCancelClick();
      cancelTargetingPower(state);
      markDirty();
      return;
    }

    if (sectorKeys[e.key]) {
      e.preventDefault();
      audio.playUiClick(640);
      selectSector(state, sectorKeys[e.key]);
      markDirty();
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

  // Fixed-timestep 1-second simulation accumulator + 60fps render loop
  let lastTime = performance.now();
  let simAccumulator = 0;

  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    if (state.speed > 0 && state.outcome === 'ONGOING') {
      simAccumulator += dt * state.speed;
      while (simAccumulator >= 1.0) {
        simAccumulator -= 1.0;
        tick(state);
        processEvents();
        hudDirty = true;
        if (state.outcome !== 'ONGOING') {
          simAccumulator = 0;
          break;
        }
      }
    }

    const subTickRatio = state.speed > 0 ? Math.min(1, simAccumulator) : 0;
    tactical.render(state, dt, subTickRatio);
    skirmish.render(state, dt);
    holo.render(dt, state.lowPower);
    briefing.update(dt);

    if (hudDirty) {
      hud.render(state, audio.isMuted());
      hudDirty = false;
    }

    requestAnimationFrame(frame);
  };

  hud.render(state, audio.isMuted());
  processEvents();
  requestAnimationFrame(frame);
}

bootstrap();
