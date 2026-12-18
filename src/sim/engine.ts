import {
  BUILDINGS,
  CAPTURE_RATE_BASE,
  CAPTURE_RATE_PER_EXTRA_SQUAD,
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  ENEMY_HQ_SECTOR,
  INITIAL_SECTORS,
  MAX_LOG_ENTRIES,
  PLAYER_HQ_SECTOR,
  SECTOR_ORDER,
  STANCE_MODIFIERS,
  START_OPERATION_PROMPT,
  STARTING_CREDITS,
  SUPPORT_POWERS,
  UNITS,
} from './config';
import type {
  BlueprintId,
  BuildingType,
  CombatFaction,
  Difficulty,
  EvaTab,
  GameSpeed,
  GameState,
  LogCategory,
  LogSeverity,
  QueueItem,
  SectorId,
  SectorNode,
  Squad,
  SquadStance,
  SupportPowerType,
  TransmissionEvent,
  TransmissionSpeaker,
  UnitType,
  VisualEvent,
  VisualEventType,
} from './types';

function allocId(state: GameState, prefix: string): string {
  state.nextId += 1;
  return `${prefix}-${state.nextId}`;
}

function nextRand(state: GameState): number {
  state.enemyAi.rngState = (Math.imul(state.enemyAi.rngState, 1664525) + 1013904223) >>> 0;
  return state.enemyAi.rngState / 0x100000000;
}

export function formatTickTime(tick: number): string {
  const mins = Math.floor(tick / 60);
  const secs = tick % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function pushLog(
  state: GameState,
  category: LogCategory,
  severity: LogSeverity,
  message: string,
  sectorId?: SectorId
): void {
  state.log.unshift({
    id: allocId(state, 'log'),
    tick: state.tickCount,
    category,
    severity,
    message,
    sectorId,
  });
  if (state.log.length > MAX_LOG_ENTRIES) {
    state.log.length = MAX_LOG_ENTRIES;
  }
}

export function emitVisualEvent(
  state: GameState,
  type: VisualEventType,
  sectorId: SectorId,
  extras?: Omit<VisualEvent, 'id' | 'type' | 'tick' | 'sectorId'>
): void {
  state.visualEvents.push({
    id: allocId(state, 'vfx'),
    type,
    tick: state.tickCount,
    sectorId,
    ...extras,
  });
}

export function drainVisualEvents(state: GameState): VisualEvent[] {
  if (state.visualEvents.length === 0) return [];
  const drained = state.visualEvents.slice();
  state.visualEvents.length = 0;
  return drained;
}

export function emitTransmission(
  state: GameState,
  speaker: TransmissionSpeaker,
  callsign: string,
  title: string,
  message: string,
  opts?: { urgent?: boolean; sticky?: boolean }
): void {
  state.transmissions.push({
    id: allocId(state, 'tx'),
    tick: state.tickCount,
    speaker,
    callsign,
    title,
    message,
    urgent: opts?.urgent,
    sticky: opts?.sticky,
  });
}

export function drainTransmissions(state: GameState): TransmissionEvent[] {
  if (state.transmissions.length === 0) return [];
  const drained = state.transmissions.slice();
  state.transmissions.length = 0;
  return drained;
}

function createSquad(
  state: GameState,
  type: UnitType,
  owner: CombatFaction,
  sectorId: SectorId
): Squad {
  const cfg = UNITS[type];
  const numericTag = String(state.nextId + 1).padStart(2, '0');
  const prefix = owner === 'PLAYER' ? cfg.callsignPrefix : `H-${cfg.callsignPrefix.slice(0, 2)}`;
  const id = allocId(state, 'sqd');
  return {
    id,
    callsign: `${prefix}-${numericTag}`,
    type,
    owner,
    sectorId,
    targetSectorId: null,
    transitProgress: 0,
    transitDuration: cfg.hopTime,
    hp: cfg.maxHp,
    maxHp: cfg.maxHp,
    stance: 'ENGAGE',
    kills: 0,
  };
}

export function recalculatePowerAndEconomy(state: GameState): void {
  let capacity = 0;
  let used = 0;
  for (const key of Object.keys(BUILDINGS) as BuildingType[]) {
    const count = state.buildings[key];
    const delta = BUILDINGS[key].powerDelta;
    if (delta >= 0) {
      capacity += count * delta;
    } else {
      used += count * Math.abs(delta);
    }
  }
  state.powerCapacity = capacity;
  state.powerUsed = used;
  const wasLowPower = state.lowPower;
  state.lowPower = used > capacity;

  if (state.lowPower && !wasLowPower) {
    state.lowPowerWarned = true;
    emitVisualEvent(state, 'LOW_POWER_ALERT', PLAYER_HQ_SECTOR, { faction: 'PLAYER' });
    pushLog(
      state,
      'EVA',
      'CRITICAL',
      `LOW POWER (${used}/${capacity} MW) — PRODUCTION SPEED HALVED & RADAR INTEL DEGRADED.`,
      PLAYER_HQ_SECTOR
    );
    state.criticalAlert = {
      message: `LOW POWER (${used}/${capacity} MW) — BUILD POWER PLANT IMMEDIATELY`,
      sectorId: PLAYER_HQ_SECTOR,
      tick: state.tickCount,
      severity: 'CRITICAL',
    };
    emitTransmission(
      state,
      'EVA',
      'EVA-SYS',
      'GRID OVERLOAD ALERT',
      'Power capacity exceeded. Construction speed halved and satellite radar degraded. Build a Power Plant immediately.',
      { urgent: true }
    );
  } else if (!state.lowPower && wasLowPower) {
    state.lowPowerWarned = false;
    pushLog(
      state,
      'EVA',
      'SUCCESS',
      `POWER GRID STABILIZED (${used}/${capacity} MW) — FULL RADAR & PRODUCTION RESTORED.`,
      PLAYER_HQ_SECTOR
    );
    if (state.criticalAlert?.message.startsWith('LOW POWER')) {
      state.criticalAlert = null;
    }
  }

  let income = 0;
  for (const id of state.sectorOrder) {
    if (state.sectors[id].owner === 'PLAYER') {
      income += state.sectors[id].incomePerTick;
    }
  }
  state.incomePerTick = income;
}

export function updateScouting(state: GameState): void {
  if (!state.lowPower) {
    for (const id of state.sectorOrder) {
      state.sectors[id].scouted = true;
    }
    return;
  }

  // Under LOW_POWER, radar satellite uplink degrades: only player-owned sectors
  // or sectors with active stationed player squads report full telemetry.
  const playerPresence = new Set<SectorId>();
  for (const sq of state.squads) {
    if (sq.owner === 'PLAYER' && sq.targetSectorId === null) {
      playerPresence.add(sq.sectorId);
    }
  }

  for (const id of state.sectorOrder) {
    const sec = state.sectors[id];
    sec.scouted = sec.owner === 'PLAYER' || playerPresence.has(id);
  }
}

export function createInitialState(difficulty: Difficulty = DEFAULT_DIFFICULTY): GameState {
  const diffCfg = DIFFICULTIES[difficulty];
  const sectors = {} as Record<SectorId, SectorNode>;
  for (const id of SECTOR_ORDER) {
    const base = INITIAL_SECTORS[id];
    sectors[id] = {
      ...base,
      connections: [...base.connections],
      captureProgress: 0,
      capturingFaction: null,
      scouted: true,
      inCombat: false,
      lastCombatTick: -99,
    };
  }

  const state: GameState = {
    tickCount: 0,
    speed: 0,
    previousSpeed: 1,
    difficulty,
    outcome: 'ONGOING',
    credits: STARTING_CREDITS,
    incomePerTick: 65,
    powerUsed: 0,
    powerCapacity: 50,
    lowPower: false,
    buildings: {
      POWER_PLANT: 1,
      BARRACKS: 0,
      WAR_FACTORY: 0,
    },
    buildingQueue: [],
    unitQueue: [],
    supportCooldowns: {
      AIRSTRIKE: 0,
    },
    targetingPower: null,
    sectors,
    sectorOrder: [...SECTOR_ORDER],
    squads: [],
    selectedSectorId: PLAYER_HQ_SECTOR,
    hoveredBlueprint: 'POWER_PLANT',
    activeTab: 'BUILD',
    visualEvents: [],
    transmissions: [],
    log: [],
    criticalAlert: {
      message: START_OPERATION_PROMPT,
      tick: 0,
      severity: 'WARNING',
    },
    activeBattles: {},
    enemyAi: {
      credits: diffCfg.startingAiCredits,
      nextWaveTick: diffCfg.pushGraceTick,
      waveCount: 0,
      nextExpandTick: diffCfg.expandGraceTick,
      buildCooldown: Math.max(12, diffCfg.buildCooldownBonus + 4),
      rngState: 0x5f3759df,
    },
    stats: {
      playerUnitsBuilt: 0,
      playerUnitsLost: 0,
      enemyUnitsDestroyed: 0,
      airstrikesCalled: 0,
      sectorsCaptured: 0,
    },
    nextId: 0,
    insufficientFundsWarnedTick: -99,
    lowPowerWarned: false,
    firstContactTriggered: false,
  };

  // Starting forces: Player 2 Infantry at SEC-01; Enemy 1 Infantry + 1 Rocket Squad at SEC-05
  state.squads.push(createSquad(state, 'INFANTRY', 'PLAYER', PLAYER_HQ_SECTOR));
  state.squads.push(createSquad(state, 'INFANTRY', 'PLAYER', PLAYER_HQ_SECTOR));
  state.squads.push(createSquad(state, 'INFANTRY', 'ENEMY', ENEMY_HQ_SECTOR));
  state.squads.push(createSquad(state, 'ROCKET_SQUAD', 'ENEMY', ENEMY_HQ_SECTOR));

  recalculatePowerAndEconomy(state);
  updateScouting(state);

  pushLog(
    state,
    'EVA',
    'INFO',
    `EVA TACTICAL UPLINK STANDBY [${difficulty}]. QUEUE YOUR FIRST STRUCTURE, THEN PRESS [SPACE] OR 1x TO BEGIN.`,
    PLAYER_HQ_SECTOR
  );
  pushLog(
    state,
    'TAC',
    'INFO',
    'OBJECTIVE: CAPTURE HOSTILE HQ AT SEC-05. SECURE ORE FIELDS (SEC-02 / SEC-04) TO EXPAND CREDIT INCOME.',
    'SEC-02'
  );

  emitTransmission(
    state,
    'FRIENDLY',
    'CMD-ACTUAL',
    'MISSION BRIEFING',
    'Commander, secure the Ore Fields at SEC-02 and SEC-04 before hostile armor locks down the Central Bridge.'
  );

  return state;
}

export function resetMatch(difficulty: Difficulty = DEFAULT_DIFFICULTY): GameState {
  return createInitialState(difficulty);
}

export function setDifficulty(state: GameState, difficulty: Difficulty): void {
  if (state.difficulty === difficulty) return;
  state.difficulty = difficulty;
  const diffCfg = DIFFICULTIES[difficulty];

  if (state.tickCount === 0) {
    state.enemyAi.credits = diffCfg.startingAiCredits;
    state.enemyAi.nextExpandTick = diffCfg.expandGraceTick;
    state.enemyAi.nextWaveTick = diffCfg.pushGraceTick;
    state.enemyAi.buildCooldown = Math.max(12, diffCfg.buildCooldownBonus + 4);
  } else {
    state.enemyAi.nextExpandTick = Math.max(
      diffCfg.expandGraceTick,
      Math.min(state.enemyAi.nextExpandTick, state.tickCount + diffCfg.expandInterval)
    );
    state.enemyAi.nextWaveTick = Math.max(
      diffCfg.pushGraceTick,
      Math.min(state.enemyAi.nextWaveTick, state.tickCount + diffCfg.waveIntervalMax)
    );
  }

  pushLog(state, 'EVA', 'INFO', `THREAT PROFILE SET TO ${difficulty}.`);
}

function clearStartPromptIfRunning(state: GameState): void {
  if (state.speed > 0 && state.criticalAlert?.message === START_OPERATION_PROMPT) {
    state.criticalAlert = null;
    if (state.tickCount === 0) {
      pushLog(state, 'EVA', 'SUCCESS', 'OPERATION COMMENCED — SIMULATION CLOCK ACTIVE.');
    }
  }
}

export function setSpeed(state: GameState, speed: GameSpeed): void {
  if (state.outcome !== 'ONGOING') {
    state.speed = 0;
    return;
  }
  state.speed = speed;
  if (speed === 1 || speed === 2) {
    state.previousSpeed = speed;
    clearStartPromptIfRunning(state);
  }
}

export function togglePause(state: GameState): void {
  if (state.outcome !== 'ONGOING') return;
  if (state.speed === 0) {
    state.speed = state.previousSpeed;
    clearStartPromptIfRunning(state);
  } else {
    state.speed = 0;
  }
}

export function selectSector(state: GameState, sectorId: SectorId): void {
  state.selectedSectorId = sectorId;
}

export function setHoveredBlueprint(state: GameState, blueprint: BlueprintId | null): void {
  state.hoveredBlueprint = blueprint;
}

export function setActiveTab(state: GameState, tab: EvaTab): void {
  state.activeTab = tab;
  state.targetingPower = null;
}

export function getStationedSquads(
  state: GameState,
  sectorId: SectorId,
  owner?: CombatFaction
): Squad[] {
  return state.squads.filter(
    (s) =>
      s.sectorId === sectorId &&
      s.targetSectorId === null &&
      (owner === undefined || s.owner === owner)
  );
}

export function getShortestNextHop(
  state: GameState,
  from: SectorId,
  destination: SectorId
): SectorId | null {
  if (from === destination) return null;
  const visited = new Set<SectorId>([from]);
  const queue: Array<{ node: SectorId; firstStep: SectorId }> = [];

  for (const neighbor of state.sectors[from].connections) {
    if (neighbor === destination) return neighbor;
    visited.add(neighbor);
    queue.push({ node: neighbor, firstStep: neighbor });
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of state.sectors[current.node].connections) {
      if (neighbor === destination) return current.firstStep;
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push({ node: neighbor, firstStep: current.firstStep });
      }
    }
  }
  return null;
}

export function queueBuilding(state: GameState, type: BuildingType): boolean {
  if (state.outcome !== 'ONGOING') return false;
  const cfg = BUILDINGS[type];
  const item: QueueItem = {
    id: allocId(state, 'bq'),
    category: 'BUILDING',
    itemType: type,
    totalCost: cfg.cost,
    paidCost: 0,
    totalTicks: cfg.buildTime,
    progressTicks: 0,
  };
  state.buildingQueue.push(item);
  pushLog(state, 'EVA', 'INFO', `QUEUED CONSTRUCTION: ${cfg.name.toUpperCase()} ($${cfg.cost}, ${cfg.buildTime}s).`, PLAYER_HQ_SECTOR);
  return true;
}

export function cancelBuilding(state: GameState, type: BuildingType): number {
  for (let i = state.buildingQueue.length - 1; i >= 0; i -= 1) {
    const item = state.buildingQueue[i];
    if (item.itemType === type) {
      state.buildingQueue.splice(i, 1);
      const refund = Math.round(item.paidCost);
      state.credits += refund;
      pushLog(
        state,
        'EVA',
        'WARNING',
        `CANCELED ${BUILDINGS[type].name.toUpperCase()} — REFUNDED $${refund}.`,
        PLAYER_HQ_SECTOR
      );
      return refund;
    }
  }
  return 0;
}

export function isUnitUnlocked(state: GameState, type: UnitType): boolean {
  const req = UNITS[type].requiresBuilding;
  return state.buildings[req] > 0;
}

export function queueUnit(state: GameState, type: UnitType): boolean {
  if (state.outcome !== 'ONGOING') return false;
  if (!isUnitUnlocked(state, type)) {
    const reqName = BUILDINGS[UNITS[type].requiresBuilding].name.toUpperCase();
    pushLog(state, 'EVA', 'WARNING', `CANNOT TRAIN ${UNITS[type].name.toUpperCase()} — REQUIRES ${reqName}.`);
    return false;
  }
  const cfg = UNITS[type];
  const item: QueueItem = {
    id: allocId(state, 'uq'),
    category: 'UNIT',
    itemType: type,
    totalCost: cfg.cost,
    paidCost: 0,
    totalTicks: cfg.buildTime,
    progressTicks: 0,
  };
  state.unitQueue.push(item);
  pushLog(state, 'EVA', 'INFO', `QUEUED TRAINING: ${cfg.name.toUpperCase()} ($${cfg.cost}, ${cfg.buildTime}s).`, PLAYER_HQ_SECTOR);
  return true;
}

export function cancelUnit(state: GameState, type: UnitType): number {
  for (let i = state.unitQueue.length - 1; i >= 0; i -= 1) {
    const item = state.unitQueue[i];
    if (item.itemType === type) {
      state.unitQueue.splice(i, 1);
      const refund = Math.round(item.paidCost);
      state.credits += refund;
      pushLog(
        state,
        'EVA',
        'WARNING',
        `CANCELED ${UNITS[type].name.toUpperCase()} — REFUNDED $${refund}.`,
        PLAYER_HQ_SECTOR
      );
      return refund;
    }
  }
  return 0;
}

export function setSquadStance(state: GameState, squadId: string, stance: SquadStance): void {
  const squad = state.squads.find((s) => s.id === squadId && s.owner === 'PLAYER');
  if (!squad) return;
  squad.stance = stance;
  pushLog(state, 'COMMS', 'INFO', `${squad.callsign} STANCE SET TO ${stance}.`, squad.sectorId);
}

export function setSectorStance(state: GameState, sectorId: SectorId, stance: SquadStance): void {
  const stationed = getStationedSquads(state, sectorId, 'PLAYER');
  if (stationed.length === 0) return;
  for (const squad of stationed) {
    squad.stance = stance;
  }
  pushLog(
    state,
    'COMMS',
    'INFO',
    `${stationed.length} SQUAD(S) AT ${sectorId} ORDERED TO ${stance}.`,
    sectorId
  );
}

export function deploySquads(
  state: GameState,
  fromSectorId: SectorId,
  toSectorId: SectorId,
  squadIds?: string[]
): number {
  if (state.outcome !== 'ONGOING' || fromSectorId === toSectorId) return 0;
  const fromSector = state.sectors[fromSectorId];
  if (!fromSector.connections.includes(toSectorId)) {
    pushLog(
      state,
      'TAC',
      'WARNING',
      `NO DIRECT TRANSIT CORRIDOR FROM ${fromSectorId} TO ${toSectorId}.`,
      fromSectorId
    );
    return 0;
  }

  const eligible = getStationedSquads(state, fromSectorId, 'PLAYER').filter(
    (sq) => !squadIds || squadIds.includes(sq.id)
  );
  if (eligible.length === 0) return 0;

  for (const sq of eligible) {
    sq.targetSectorId = toSectorId;
    sq.transitProgress = 0;
    sq.transitDuration = Math.max(1, UNITS[sq.type].hopTime);
    if (sq.stance === 'RETREAT') {
      sq.stance = 'ENGAGE';
    }
  }

  emitVisualEvent(state, 'DEPLOY', toSectorId, {
    fromSectorId,
    faction: 'PLAYER',
  });
  pushLog(
    state,
    'COMMS',
    'INFO',
    `DEPLOYING ${eligible.length} SQUAD(S): ${fromSectorId} -> ${toSectorId} (${state.sectors[toSectorId].shortLabel}).`,
    toSectorId
  );
  return eligible.length;
}

export function beginTargetingPower(state: GameState, power: SupportPowerType): boolean {
  if (state.outcome !== 'ONGOING') return false;
  const cfg = SUPPORT_POWERS[power];
  if (state.supportCooldowns[power] > 0) {
    state.targetingPower = null;
    pushLog(
      state,
      'OPS',
      'WARNING',
      `${cfg.shortName} ON COOLDOWN (${state.supportCooldowns[power]}s REMAINING).`
    );
    return false;
  }
  if (state.credits < cfg.cost) {
    state.targetingPower = null;
    pushLog(
      state,
      'OPS',
      'WARNING',
      `INSUFFICIENT CREDITS FOR ${cfg.shortName} (REQUIRES $${cfg.cost}).`
    );
    return false;
  }
  state.targetingPower = power;
  pushLog(state, 'OPS', 'INFO', `${cfg.shortName} ARMED — SELECT TARGET SECTOR ON TACTICAL MAP.`);
  return true;
}

export function cancelTargetingPower(state: GameState): void {
  state.targetingPower = null;
}

export function triggerSupportPower(
  state: GameState,
  power: SupportPowerType,
  targetSectorId: SectorId
): boolean {
  // Always exit armed targeting mode on any target click (even if aborted)
  state.targetingPower = null;

  if (state.outcome !== 'ONGOING') return false;
  const cfg = SUPPORT_POWERS[power];
  if (state.supportCooldowns[power] > 0) {
    pushLog(state, 'OPS', 'WARNING', `${cfg.shortName} RECHARGING (${state.supportCooldowns[power]}s).`);
    return false;
  }
  if (state.credits < cfg.cost) {
    pushLog(state, 'OPS', 'WARNING', `INSUFFICIENT FUNDS FOR ${cfg.shortName} ($${cfg.cost}).`);
    return false;
  }

  state.credits -= cfg.cost;
  state.supportCooldowns[power] = cfg.cooldown;
  state.stats.airstrikesCalled += 1;

  emitVisualEvent(state, 'AIRSTRIKE', targetSectorId, {
    faction: 'PLAYER',
    intensity: 1.4,
    label: 'AIRSTRIKE',
  });
  emitVisualEvent(state, 'EXPLOSION', targetSectorId, {
    faction: 'PLAYER',
    intensity: 1.6,
  });
  emitTransmission(
    state,
    'PILOT',
    'VALKYRIE-1',
    'AIR SUPPORT INBOUND',
    `Valkyrie-1 on approach to ${targetSectorId}. Clearing target grid.`,
    { urgent: true }
  );

  const hostiles = state.squads.filter(
    (s) => s.owner === 'ENEMY' && s.sectorId === targetSectorId && s.targetSectorId === null
  );

  let destroyed = 0;
  let totalDamage = 0;
  const survivors: Squad[] = [];

  for (const sq of state.squads) {
    if (hostiles.includes(sq)) {
      const dmg = Math.min(sq.hp, cfg.damage);
      sq.hp -= cfg.damage;
      totalDamage += Math.round(dmg);
      if (sq.hp <= 0) {
        destroyed += 1;
        state.stats.enemyUnitsDestroyed += 1;
        emitVisualEvent(state, 'EXPLOSION', targetSectorId, {
          faction: 'ENEMY',
          intensity: 1.0,
        });
      } else {
        survivors.push(sq);
      }
    } else {
      survivors.push(sq);
    }
  }
  state.squads = survivors;

  const secName = `${targetSectorId} (${state.sectors[targetSectorId].shortLabel})`;
  if (hostiles.length === 0) {
    pushLog(
      state,
      'OPS',
      'WARNING',
      `AIRSTRIKE IMPACT AT ${secName}: ORDNANCE EXPENDED — NO STATIONED HOSTILES DETECTED.`,
      targetSectorId
    );
  } else {
    pushLog(
      state,
      'OPS',
      'SUCCESS',
      `AIRSTRIKE ON ${secName}: ${totalDamage} DMG ACROSS ${hostiles.length} HOSTILE(S) — ${destroyed} DESTROYED.`,
      targetSectorId
    );
  }

  // Update active battle tracker if a battle is ongoing in this sector
  const activeBattle = state.activeBattles[targetSectorId];
  if (activeBattle) {
    activeBattle.playerDamageDealt += totalDamage;
    activeBattle.enemyLosses += destroyed;
  }

  return true;
}

function advanceQueue(state: GameState, queue: QueueItem[]): void {
  if (queue.length === 0) return;
  const item = queue[0];
  const speedMult = state.lowPower ? 0.5 : 1.0;
  const remainingTicks = Math.max(0, item.totalTicks - item.progressTicks);
  const desiredStep = Math.min(speedMult, remainingTicks);
  const remainingCost = Math.max(0, item.totalCost - item.paidCost);
  const desiredCost =
    desiredStep >= remainingTicks - 1e-6
      ? remainingCost
      : Math.min(remainingCost, (desiredStep / item.totalTicks) * item.totalCost);

  if (desiredCost > 0 && state.credits <= 0.001) {
    if (state.tickCount - state.insufficientFundsWarnedTick >= 10) {
      state.insufficientFundsWarnedTick = state.tickCount;
      pushLog(state, 'EVA', 'WARNING', 'INSUFFICIENT FUNDS — PRODUCTION PAUSED.');
    }
    return;
  }

  if (desiredCost > state.credits && desiredCost > 0) {
    const ratio = state.credits / desiredCost;
    item.paidCost += state.credits;
    item.progressTicks += desiredStep * ratio;
    state.credits = 0;
    return;
  }

  state.credits = Math.max(0, state.credits - desiredCost);
  item.paidCost += desiredCost;
  item.progressTicks += desiredStep;

  if (item.progressTicks >= item.totalTicks - 1e-5) {
    queue.shift();
    if (item.category === 'BUILDING') {
      const bType = item.itemType as BuildingType;
      state.buildings[bType] += 1;
      recalculatePowerAndEconomy(state);
      emitVisualEvent(state, 'BUILD_COMPLETE', PLAYER_HQ_SECTOR, {
        faction: 'PLAYER',
        label: BUILDINGS[bType].shortName,
      });
      pushLog(
        state,
        'EVA',
        'SUCCESS',
        `CONSTRUCTION COMPLETE: ${BUILDINGS[bType].name.toUpperCase()} ONLINE.`,
        PLAYER_HQ_SECTOR
      );
    } else {
      const uType = item.itemType as UnitType;
      const newSquad = createSquad(state, uType, 'PLAYER', PLAYER_HQ_SECTOR);
      state.squads.push(newSquad);
      state.stats.playerUnitsBuilt += 1;
      emitVisualEvent(state, 'UNIT_READY', PLAYER_HQ_SECTOR, {
        faction: 'PLAYER',
        label: newSquad.callsign,
      });
      pushLog(
        state,
        'EVA',
        'SUCCESS',
        `UNIT READY: ${newSquad.callsign} (${UNITS[uType].shortName}) STATIONED AT SEC-01.`,
        PLAYER_HQ_SECTOR
      );
    }
  }
}

function advanceMovement(state: GameState): void {
  // Initiate automatic fallback for stationed squads in RETREAT stance
  for (const sq of state.squads) {
    if (sq.targetSectorId !== null) continue;
    if (sq.stance === 'RETREAT') {
      const home = sq.owner === 'PLAYER' ? PLAYER_HQ_SECTOR : ENEMY_HQ_SECTOR;
      if (sq.sectorId !== home) {
        const nextHop = getShortestNextHop(state, sq.sectorId, home);
        if (nextHop) {
          sq.targetSectorId = nextHop;
          sq.transitProgress = 0;
          sq.transitDuration = UNITS[sq.type].hopTime;
          if (sq.owner === 'PLAYER') {
            pushLog(
              state,
              'COMMS',
              'WARNING',
              `${sq.callsign} FALLING BACK: ${sq.sectorId} -> ${nextHop}.`,
              nextHop
            );
          }
        }
      }
    }
  }

  // Advance transit ticks
  for (const sq of state.squads) {
    if (sq.targetSectorId === null) continue;
    sq.transitProgress += 1;
    if (sq.transitProgress >= sq.transitDuration) {
      const arrivedAt = sq.targetSectorId;
      sq.sectorId = arrivedAt;
      sq.targetSectorId = null;
      sq.transitProgress = 0;

      if (sq.owner === 'ENEMY' && state.sectors[arrivedAt].owner === 'PLAYER') {
        state.criticalAlert = {
          message: `HOSTILE INCURSION AT ${arrivedAt} (${state.sectors[arrivedAt].shortLabel})`,
          sectorId: arrivedAt,
          tick: state.tickCount,
          severity: 'CRITICAL',
        };
        pushLog(
          state,
          'TAC',
          'CRITICAL',
          `WARNING: HOSTILE ${UNITS[sq.type].shortName} ENTERED ${arrivedAt} (${state.sectors[arrivedAt].shortLabel})!`,
          arrivedAt
        );
      }
    }
  }
}

function chooseCombatTarget(attacker: Squad, defenders: Squad[]): Squad {
  const mults = UNITS[attacker.type].multipliers;
  let best = defenders[0];
  let bestScore = -Infinity;
  for (const def of defenders) {
    const mult = mults[def.type];
    const lowHpBonus = (1 - def.hp / def.maxHp) * 0.35;
    const score = mult + lowHpBonus;
    if (score > bestScore) {
      bestScore = score;
      best = def;
    }
  }
  return best;
}

function resolveCombat(state: GameState): void {
  const deadIds = new Set<string>();

  for (const sectorId of state.sectorOrder) {
    const sector = state.sectors[sectorId];
    const playerSquads = getStationedSquads(state, sectorId, 'PLAYER');
    const enemySquads = getStationedSquads(state, sectorId, 'ENEMY');

    if (playerSquads.length > 0 && enemySquads.length > 0) {
      sector.inCombat = true;
      sector.lastCombatTick = state.tickCount;

      let battle = state.activeBattles[sectorId];
      if (!battle) {
        battle = {
          sectorId,
          startTick: state.tickCount,
          playerDamageDealt: 0,
          enemyDamageDealt: 0,
          playerLosses: 0,
          enemyLosses: 0,
          ticksActive: 0,
        };
        state.activeBattles[sectorId] = battle;
        pushLog(
          state,
          'TAC',
          'COMBAT',
          `ENGAGEMENT INITIATED AT ${sectorId} (${sector.shortLabel}): ${playerSquads.length} FRIENDLY VS ${enemySquads.length} HOSTILE.`,
          sectorId
        );
        if (!state.firstContactTriggered) {
          state.firstContactTriggered = true;
          emitTransmission(
            state,
            'HOSTILE',
            'OVERLORD-6',
            'INTERCEPTED CHANNEL',
            `Your bunker sensors won't save you at ${sectorId}. Forward elements, crush their perimeter!`,
            { urgent: true }
          );
        }
        if (sector.owner === 'PLAYER') {
          state.criticalAlert = {
            message: `SECTOR UNDER ATTACK: ${sectorId} (${sector.shortLabel})`,
            sectorId,
            tick: state.tickCount,
            severity: 'CRITICAL',
          };
        }
      }
      battle.ticksActive += 1;

      const damageMap = new Map<string, { dmg: number; lastAttacker: Squad }>();

      const queueAttack = (attacker: Squad, defenders: Squad[]) => {
        const target = chooseCombatTarget(attacker, defenders);
        const atkCfg = UNITS[attacker.type];
        const rpsMult = atkCfg.multipliers[target.type];
        const atkStance = STANCE_MODIFIERS[attacker.stance].attackMult;
        const defStance = STANCE_MODIFIERS[target.stance].damageTakenMult;
        const rawDamage = atkCfg.baseDamage * rpsMult * atkStance * defStance;
        const prev = damageMap.get(target.id);
        damageMap.set(target.id, {
          dmg: (prev ? prev.dmg : 0) + rawDamage,
          lastAttacker: attacker,
        });
        emitVisualEvent(state, 'COMBAT_HIT', sectorId, {
          faction: attacker.owner,
          unitType: attacker.type,
          intensity: Math.max(0.7, rpsMult),
        });
      };

      for (const p of playerSquads) queueAttack(p, enemySquads);
      for (const e of enemySquads) queueAttack(e, playerSquads);

      emitVisualEvent(state, 'LASER', sectorId, {
        intensity: Math.min(2, (playerSquads.length + enemySquads.length) * 0.4),
      });

      for (const sq of [...playerSquads, ...enemySquads]) {
        const hit = damageMap.get(sq.id);
        if (!hit) continue;
        const applied = Math.min(sq.hp, hit.dmg);
        sq.hp -= hit.dmg;
        if (sq.owner === 'ENEMY') {
          battle.playerDamageDealt += Math.round(applied);
        } else {
          battle.enemyDamageDealt += Math.round(applied);
        }
        if (sq.hp <= 0) {
          deadIds.add(sq.id);
          hit.lastAttacker.kills += 1;
          emitVisualEvent(state, 'EXPLOSION', sectorId, {
            faction: sq.owner,
            unitType: sq.type,
            intensity: sq.type === 'LIGHT_TANK' ? 1.4 : 0.9,
          });
          if (sq.owner === 'ENEMY') {
            battle.enemyLosses += 1;
            state.stats.enemyUnitsDestroyed += 1;
          } else {
            battle.playerLosses += 1;
            state.stats.playerUnitsLost += 1;
          }
        }
      }
    } else {
      sector.inCombat = false;
      const finishedBattle = state.activeBattles[sectorId];
      if (finishedBattle) {
        const remainingPlayer = playerSquads.length;
        const remainingEnemy = enemySquads.length;
        let outcomeText: string;
        let sev: LogSeverity;
        if (remainingPlayer > 0 && remainingEnemy === 0) {
          outcomeText = 'HOSTILES ELIMINATED';
          sev = 'SUCCESS';
        } else if (remainingEnemy > 0 && remainingPlayer === 0) {
          outcomeText = 'FRIENDLY FORCES LOST/WITHDRAWN';
          sev = 'CRITICAL';
        } else {
          outcomeText = 'ENGAGEMENT DISENGAGED';
          sev = 'INFO';
        }
        pushLog(
          state,
          'TAC',
          sev,
          `AAR ${sectorId} (${sector.shortLabel}): ${outcomeText} | DEALT ${finishedBattle.playerDamageDealt} DMG, DESTROYED ${finishedBattle.enemyLosses}, LOST ${finishedBattle.playerLosses} (${finishedBattle.ticksActive}s).`,
          sectorId
        );
        delete state.activeBattles[sectorId];
      }
    }
  }

  if (deadIds.size > 0) {
    state.squads = state.squads.filter((s) => !deadIds.has(s.id));
  }

  // Guarantee surviving stationed squads never retain stale transit state after combat
  sanitizeSquadStates(state);
}

function sanitizeSquadStates(state: GameState): void {
  for (const sq of state.squads) {
    if (sq.transitDuration <= 0) {
      sq.transitDuration = Math.max(1, UNITS[sq.type].hopTime);
    }
    if (sq.targetSectorId === sq.sectorId) {
      sq.targetSectorId = null;
      sq.transitProgress = 0;
      continue;
    }
    if (sq.targetSectorId === null) {
      sq.transitProgress = 0;
    } else if (sq.transitProgress >= sq.transitDuration) {
      sq.sectorId = sq.targetSectorId;
      sq.targetSectorId = null;
      sq.transitProgress = 0;
    }
  }
}

function resolveCaptures(state: GameState): void {
  for (const sectorId of state.sectorOrder) {
    const sector = state.sectors[sectorId];
    if (sector.inCombat) continue;

    const pCount = getStationedSquads(state, sectorId, 'PLAYER').length;
    const eCount = getStationedSquads(state, sectorId, 'ENEMY').length;

    let controller: CombatFaction | null = null;
    let count = 0;
    if (pCount > 0 && eCount === 0) {
      controller = 'PLAYER';
      count = pCount;
    } else if (eCount > 0 && pCount === 0) {
      controller = 'ENEMY';
      count = eCount;
    }

    if (controller && sector.owner !== controller) {
      if (sector.capturingFaction !== controller) {
        sector.capturingFaction = controller;
        sector.captureProgress = 0;
      }
      sector.captureProgress = Math.min(
        100,
        sector.captureProgress + CAPTURE_RATE_BASE + (count - 1) * CAPTURE_RATE_PER_EXTRA_SQUAD
      );

      if (sector.captureProgress >= 100) {
        const previousOwner = sector.owner;
        sector.owner = controller;
        sector.captureProgress = 0;
        sector.capturingFaction = null;
        emitVisualEvent(state, 'SECTOR_CAPTURED', sectorId, {
          faction: controller,
          label: sectorId,
        });

        if (controller === 'PLAYER') {
          state.stats.sectorsCaptured += 1;
          pushLog(
            state,
            'EVA',
            'SUCCESS',
            `SECTOR CAPTURED: ${sectorId} (${sector.name.toUpperCase()}) — +$${sector.incomePerTick}/s SECURED.`,
            sectorId
          );
        } else {
          pushLog(
            state,
            'TAC',
            previousOwner === 'PLAYER' ? 'CRITICAL' : 'WARNING',
            `HOSTILE OCCUPATION: ENEMY FORCES CAPTURED ${sectorId} (${sector.name.toUpperCase()}).`,
            sectorId
          );
          if (previousOwner === 'PLAYER') {
            state.criticalAlert = {
              message: `SECTOR LOST: ${sectorId} (${sector.shortLabel}) CAPTURED BY HOSTILES`,
              sectorId,
              tick: state.tickCount,
              severity: 'CRITICAL',
            };
            if (sectorId !== PLAYER_HQ_SECTOR) {
              emitTransmission(
                state,
                'FRIENDLY',
                'CMD-ACTUAL',
                'SECTOR COMPROMISED',
                `We lost ${sectorId} (${sector.shortLabel})! Regroup and retake that corridor before they starve our economy.`,
                { urgent: true }
              );
            }
          }
        }
        recalculatePowerAndEconomy(state);
      }
    } else if (sector.captureProgress > 0) {
      sector.captureProgress = Math.max(0, sector.captureProgress - 25);
      if (sector.captureProgress === 0) {
        sector.capturingFaction = null;
      }
    }
  }
}

function runEnemyAi(state: GameState): void {
  const ai = state.enemyAi;
  const diff = DIFFICULTIES[state.difficulty];

  // Enemy economy: scaled sector income + gentle per-wave escalation
  let sectorIncome = 0;
  for (const id of state.sectorOrder) {
    if (state.sectors[id].owner === 'ENEMY') {
      sectorIncome += state.sectors[id].incomePerTick;
    }
  }
  const enemyIncome =
    diff.aiIncomeBase +
    Math.min(20, ai.waveCount * diff.aiIncomePerWave) +
    Math.round(sectorIncome * diff.aiIncomeScale);
  ai.credits += enemyIncome;

  // Production at SEC-05 (if enemy still owns SEC-05)
  if (ai.buildCooldown > 0) {
    ai.buildCooldown -= 1;
  }

  const enemySquads = state.squads.filter((s) => s.owner === 'ENEMY');
  const maxEnemySquads = Math.min(
    diff.maxSquadsCap,
    diff.maxSquadsBase + Math.floor(ai.waveCount * 0.75)
  );

  if (
    state.sectors[ENEMY_HQ_SECTOR].owner === 'ENEMY' &&
    ai.buildCooldown <= 0 &&
    enemySquads.length < maxEnemySquads
  ) {
    const roll = nextRand(state);
    let desired: UnitType = 'INFANTRY';
    if (
      state.tickCount >= diff.tankUnlockTick &&
      roll > 0.65 &&
      ai.credits >= UNITS.LIGHT_TANK.cost
    ) {
      desired = 'LIGHT_TANK';
    } else if (roll > 0.4 && ai.credits >= UNITS.ROCKET_SQUAD.cost) {
      desired = 'ROCKET_SQUAD';
    } else {
      desired = 'INFANTRY';
    }

    const cfg = UNITS[desired];
    if (ai.credits >= cfg.cost) {
      ai.credits -= cfg.cost;
      const sq = createSquad(state, desired, 'ENEMY', ENEMY_HQ_SECTOR);
      state.squads.push(sq);
      ai.buildCooldown = cfg.buildTime + diff.buildCooldownBonus;
    }
  }

  // Defense reflex: if player squads threaten SEC-05, pull adjacent idle enemy squads back
  const playerAtEnemyHq = getStationedSquads(state, ENEMY_HQ_SECTOR, 'PLAYER');
  if (playerAtEnemyHq.length > 0) {
    for (const adj of state.sectors[ENEMY_HQ_SECTOR].connections) {
      if (state.sectors[adj].inCombat) continue;
      const defenders = getStationedSquads(state, adj, 'ENEMY');
      for (const sq of defenders) {
        sq.targetSectorId = ENEMY_HQ_SECTOR;
        sq.transitProgress = 0;
        sq.transitDuration = UNITS[sq.type].hopTime;
      }
    }
    return;
  }

  // Opening grace period: do not expand to SEC-04 until expandGraceTick (35 on COMMANDER)
  if (state.tickCount >= diff.expandGraceTick && state.tickCount >= ai.nextExpandTick) {
    ai.nextExpandTick = state.tickCount + diff.expandInterval;
    const hqSquads = getStationedSquads(state, ENEMY_HQ_SECTOR, 'ENEMY');
    if (hqSquads.length >= 2) {
      // Expand to Ore Fields first; never push SEC-03 before pushGraceTick
      const expandTargets: SectorId[] =
        state.tickCount >= diff.pushGraceTick ? ['SEC-04', 'SEC-02', 'SEC-03'] : ['SEC-04', 'SEC-02'];
      const target = expandTargets.find((id) => state.sectors[id].owner !== 'ENEMY');
      if (target && state.sectors[ENEMY_HQ_SECTOR].connections.includes(target)) {
        const scout = hqSquads[0];
        scout.targetSectorId = target;
        scout.transitProgress = 0;
        scout.transitDuration = UNITS[scout.type].hopTime;
      }
    }
  }

  // Opening grace period: do not push toward SEC-03 / SEC-01 until pushGraceTick (75 on COMMANDER)
  if (state.tickCount >= diff.pushGraceTick && state.tickCount >= ai.nextWaveTick) {
    ai.waveCount += 1;
    const span = Math.max(1, diff.waveIntervalMax - diff.waveIntervalMin + 1);
    const nextInterval = diff.waveIntervalMin + Math.floor(nextRand(state) * span);
    ai.nextWaveTick = state.tickCount + nextInterval;

    // Choose attack lane toward SEC-01
    const lanes: SectorId[] = ['SEC-02', 'SEC-03', 'SEC-04'];
    const preferredLane = lanes[Math.floor(nextRand(state) * lanes.length)];

    let mobilized = 0;

    // Push staged forces from SEC-05 while maintaining garrison on early waves
    const hqGarrison = getStationedSquads(state, ENEMY_HQ_SECTOR, 'ENEMY');
    const keepAtHq = ai.waveCount < 5 ? 1 : 0;
    const availableFromHq = Math.max(0, hqGarrison.length - keepAtHq);
    const waveBudget = Math.min(availableFromHq, 2 + Math.floor(ai.waveCount / 2));
    for (let i = 0; i < waveBudget; i += 1) {
      const sq = hqGarrison[i];
      sq.targetSectorId = preferredLane;
      sq.transitProgress = 0;
      sq.transitDuration = UNITS[sq.type].hopTime;
      mobilized += 1;
    }

    // Advance forward-staged enemy squads one hop toward SEC-01
    for (const forwardId of lanes) {
      if (state.sectors[forwardId].inCombat) continue;
      const forwardSquads = getStationedSquads(state, forwardId, 'ENEMY');
      if (forwardSquads.length === 0) continue;
      const nextHop = getShortestNextHop(state, forwardId, PLAYER_HQ_SECTOR);
      if (!nextHop) continue;
      for (const sq of forwardSquads) {
        sq.targetSectorId = nextHop;
        sq.transitProgress = 0;
        sq.transitDuration = UNITS[sq.type].hopTime;
        mobilized += 1;
      }
    }

    if (mobilized > 0) {
      pushLog(
        state,
        'TAC',
        'WARNING',
        `RADAR INTERCEPT: HOSTILE WAVE #${ai.waveCount} (${mobilized} SQUAD${mobilized > 1 ? 'S' : ''}) ADVANCING TOWARD ${preferredLane}!`,
        preferredLane
      );
      if (!state.lowPower) {
        state.criticalAlert = {
          message: `INCOMING HOSTILE WAVE #${ai.waveCount} — VECTOR ${preferredLane}`,
          sectorId: preferredLane,
          tick: state.tickCount,
          severity: 'WARNING',
        };
      }
    }
  }
}

function checkWinLoss(state: GameState): void {
  if (state.sectors[ENEMY_HQ_SECTOR].owner === 'PLAYER') {
    state.outcome = 'VICTORY';
    state.speed = 0;
    state.targetingPower = null;
    pushLog(
      state,
      'EVA',
      'SUCCESS',
      'MISSION ACCOMPLISHED — HOSTILE HQ SEC-05 SECURED. ALL SECTORS PACIFIED.',
      ENEMY_HQ_SECTOR
    );
    state.criticalAlert = {
      message: 'VICTORY — HOSTILE HQ SEC-05 CAPTURED',
      sectorId: ENEMY_HQ_SECTOR,
      tick: state.tickCount,
      severity: 'SUCCESS',
    };
    emitTransmission(
      state,
      'FRIENDLY',
      'CMD-ACTUAL',
      'OPERATION COMPLETE',
      'Hostile HQ SEC-05 has fallen. Outstanding command work — theatre is ours. Signing off.',
      { urgent: true, sticky: true }
    );
  } else if (state.sectors[PLAYER_HQ_SECTOR].owner === 'ENEMY') {
    state.outcome = 'DEFEAT';
    state.speed = 0;
    state.targetingPower = null;
    pushLog(
      state,
      'EVA',
      'CRITICAL',
      'MISSION FAILED — COMMAND HQ SEC-01 OVERRUN BY HOSTILE FORCES.',
      PLAYER_HQ_SECTOR
    );
    state.criticalAlert = {
      message: 'DEFEAT — COMMAND HQ SEC-01 LOST',
      sectorId: PLAYER_HQ_SECTOR,
      tick: state.tickCount,
      severity: 'CRITICAL',
    };
    emitTransmission(
      state,
      'HOSTILE',
      'OVERLORD-6',
      'SIGNAL HIJACKED',
      'Your Command HQ at SEC-01 is ash. Terminating your bunker uplink now.',
      { urgent: true, sticky: true }
    );
  }
}

/**
 * Pure 1-second discrete simulation tick.
 */
export function tick(state: GameState): void {
  if (state.outcome !== 'ONGOING') return;

  state.tickCount += 1;

  // 1. Economy income
  recalculatePowerAndEconomy(state);
  state.credits += state.incomePerTick;

  // 2. Support power cooldowns
  for (const key of Object.keys(SUPPORT_POWERS) as SupportPowerType[]) {
    if (state.supportCooldowns[key] > 0) {
      state.supportCooldowns[key] -= 1;
      if (state.supportCooldowns[key] === 0) {
        pushLog(state, 'OPS', 'SUCCESS', `${SUPPORT_POWERS[key].name.toUpperCase()} READY FOR DEPLOYMENT.`);
        emitTransmission(
          state,
          'PILOT',
          'VALKYRIE-1',
          'AIR SUPPORT READY',
          'Valkyrie-1 rearmed and on station. Designate target grid when ready.'
        );
      }
    }
  }

  // 3. Smooth C&C production queues
  advanceQueue(state, state.buildingQueue);
  advanceQueue(state, state.unitQueue);

  // Auto-disarm targeting if funds drained below support power cost
  if (state.targetingPower) {
    const pCfg = SUPPORT_POWERS[state.targetingPower];
    if (state.credits < pCfg.cost || state.supportCooldowns[state.targetingPower] > 0) {
      state.targetingPower = null;
    }
  }

  // 4. Squad movement & retreat fallback
  advanceMovement(state);
  sanitizeSquadStates(state);

  // 5. Tick-based RPS combat resolution & AAR summary logs
  resolveCombat(state);

  // 6. Uncontested sector capture progression
  resolveCaptures(state);

  // 7. Enemy AI commander
  runEnemyAi(state);

  // 8. Refresh radar/scouting telemetry
  updateScouting(state);

  // 9. Expire stale non-critical alerts after 12 ticks
  if (
    state.criticalAlert &&
    !state.lowPower &&
    state.outcome === 'ONGOING' &&
    state.tickCount - state.criticalAlert.tick >= 12
  ) {
    state.criticalAlert = null;
  }

  // 10. Win / Loss check
  checkWinLoss(state);
}
