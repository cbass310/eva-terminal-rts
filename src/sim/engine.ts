import {
  BUILDINGS,
  CAMPAIGN_PERK_ORDER,
  CAMPAIGN_PERKS,
  CAPTURE_RATE_BASE,
  CAPTURE_RATE_PER_EXTRA_SQUAD,
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  MAX_DEFENSES_PER_SECTOR,
  MAX_LOG_ENTRIES,
  MISSIONS,
  PLAYER_HQ_SECTOR,
  STANCE_MODIFIERS,
  START_OPERATION_PROMPT,
  STARTING_CREDITS,
  SUPPORT_POWERS,
  UNITS,
} from './config';
import type {
  BlueprintId,
  BuildingType,
  CampaignPerkId,
  CampaignState,
  CombatFaction,
  DefenseEmplacement,
  DefenseType,
  Difficulty,
  EvaTab,
  GameMode,
  GameSpeed,
  GameState,
  LogCategory,
  LogSeverity,
  MissionIndex,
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

const DIFFICULTY_RANK: Record<Difficulty, number> = {
  RECRUIT: 0,
  COMMANDER: 1,
  BRUTAL: 2,
};

function allocId(state: GameState, prefix: string): string {
  state.nextId += 1;
  return `${prefix}-${state.nextId}`;
}

function nextRand(state: GameState): number {
  state.enemyAi.rngState = (Math.imul(state.enemyAi.rngState, 1664525) + 1013904223) >>> 0;
  return state.enemyAi.rngState / 0x100000000;
}

export function getSector(state: GameState, sectorId: SectorId): SectorNode {
  const sec = state.sectors[sectorId];
  if (!sec) {
    throw new Error(`Sector ${sectorId} does not exist in Mission ${state.campaign.missionIndex}.`);
  }
  return sec;
}

export function hasPerk(state: GameState, perk: CampaignPerkId): boolean {
  return state.campaign.activePerks.includes(perk);
}

export function getEffectiveBuildingCost(state: GameState, type: BuildingType): number {
  const cfg = BUILDINGS[type];
  if (cfg.isDefense && hasPerk(state, 'FORTIFIED_DOCTRINE')) {
    return Math.round(cfg.cost * 0.75);
  }
  return cfg.cost;
}

export function getEffectiveUnitBuildTime(state: GameState, type: UnitType): number {
  const base = UNITS[type].buildTime;
  if (hasPerk(state, 'RAPID_MOBILIZATION')) {
    return Math.max(1, Math.round(base * 0.8 * 10) / 10);
  }
  return base;
}

export function getEffectiveSupportCooldown(state: GameState, power: SupportPowerType): number {
  const base = SUPPORT_POWERS[power].cooldown;
  if (hasPerk(state, 'ORBITAL_PRIORITY')) {
    return Math.max(5, Math.round(base * 0.8));
  }
  return base;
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
  const maxHp =
    owner === 'PLAYER' && type === 'LIGHT_TANK' && hasPerk(state, 'REINFORCED_HULLS')
      ? Math.round(cfg.maxHp * 1.25)
      : cfg.maxHp;

  return {
    id,
    callsign: `${prefix}-${numericTag}`,
    type,
    owner,
    sectorId,
    targetSectorId: null,
    transitProgress: 0,
    transitDuration: cfg.hopTime,
    hp: maxHp,
    maxHp,
    stance: 'ENGAGE',
    kills: 0,
  };
}

function createDefense(
  state: GameState,
  type: DefenseType,
  owner: CombatFaction,
  sectorId: SectorId
): DefenseEmplacement {
  const cfg = BUILDINGS[type];
  const maxHp = cfg.maxHp ?? 220;
  return {
    id: allocId(state, 'def'),
    type,
    owner,
    sectorId,
    hp: maxHp,
    maxHp,
    kills: 0,
  };
}

export function getSectorDefenses(
  state: GameState,
  sectorId: SectorId,
  owner?: CombatFaction
): DefenseEmplacement[] {
  return state.defenses.filter(
    (d) => d.sectorId === sectorId && (owner === undefined || d.owner === owner)
  );
}

export function isDefenseOffline(state: GameState, def: DefenseEmplacement): boolean {
  const cfg = BUILDINGS[def.type];
  return def.owner === 'PLAYER' && Boolean(cfg.requiresPowerOnline) && state.lowPower;
}

export function getQueuedDefenseCount(state: GameState, sectorId: SectorId): number {
  return state.buildingQueue.filter(
    (q) =>
      q.category === 'BUILDING' &&
      BUILDINGS[q.itemType as BuildingType].isDefense &&
      q.targetSectorId === sectorId
  ).length;
}

export function isSupportPowerUnlocked(state: GameState, power: SupportPowerType): boolean {
  const req = SUPPORT_POWERS[power].requiresBuilding;
  return !req || state.buildings[req] > 0;
}

export function canQueueBuilding(
  state: GameState,
  type: BuildingType
): { ok: boolean; reason?: string } {
  const cfg = BUILDINGS[type];
  if (cfg.requiresBuilding && state.buildings[cfg.requiresBuilding] <= 0) {
    return { ok: false, reason: `BUILD ${BUILDINGS[cfg.requiresBuilding].shortName}` };
  }
  if (cfg.maxCount !== undefined) {
    const queued = state.buildingQueue.filter((q) => q.itemType === type).length;
    if (state.buildings[type] + queued >= cfg.maxCount) {
      return { ok: false, reason: `MAX ${cfg.maxCount} ONLINE` };
    }
  }
  if (cfg.isDefense) {
    const sec = getSector(state, state.selectedSectorId);
    if (sec.owner !== 'PLAYER') {
      return { ok: false, reason: 'SELECT FRIENDLY SECTOR' };
    }
    const existing = getSectorDefenses(state, sec.id, 'PLAYER').length;
    const queuedHere = getQueuedDefenseCount(state, sec.id);
    if (existing + queuedHere >= MAX_DEFENSES_PER_SECTOR) {
      return {
        ok: false,
        reason: `${sec.id} FULL (${MAX_DEFENSES_PER_SECTOR}/${MAX_DEFENSES_PER_SECTOR})`,
      };
    }
  }
  return { ok: true };
}

export function recalculatePowerAndEconomy(state: GameState): void {
  state.buildings.GUN_TURRET = state.defenses.filter(
    (d) => d.owner === 'PLAYER' && d.type === 'GUN_TURRET'
  ).length;
  state.buildings.LASER_OBELISK = state.defenses.filter(
    (d) => d.owner === 'PLAYER' && d.type === 'LASER_OBELISK'
  ).length;

  let capacity = hasPerk(state, 'OVERCLOCKED_GRID') ? 40 : 0;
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

  const hasObelisk = state.buildings.LASER_OBELISK > 0;

  if (state.lowPower && !wasLowPower) {
    state.lowPowerWarned = true;
    emitVisualEvent(state, 'LOW_POWER_ALERT', state.playerHqSectorId, { faction: 'PLAYER' });
    pushLog(
      state,
      'EVA',
      'CRITICAL',
      `LOW POWER (${used}/${capacity} MW) — PRODUCTION HALVED, RADAR DEGRADED${hasObelisk ? ', LASER OBELISKS OFFLINE' : ''}.`,
      state.playerHqSectorId
    );
    state.criticalAlert = {
      message: `LOW POWER (${used}/${capacity} MW)${hasObelisk ? ' — OBELISKS OFFLINE' : ''} — BUILD POWER PLANT`,
      sectorId: state.playerHqSectorId,
      tick: state.tickCount,
      severity: 'CRITICAL',
    };
    emitTransmission(
      state,
      'EVA',
      'EVA-SYS',
      hasObelisk ? 'OBELISK POWER LOSS' : 'GRID OVERLOAD ALERT',
      hasObelisk
        ? 'Grid overload! All Laser Obelisks are OFFLINE and orbital charging is paused. Build a Power Plant immediately.'
        : 'Power capacity exceeded. Construction speed halved and satellite radar degraded. Build a Power Plant immediately.',
      { urgent: true }
    );
  } else if (!state.lowPower && wasLowPower) {
    state.lowPowerWarned = false;
    pushLog(
      state,
      'EVA',
      'SUCCESS',
      `POWER GRID STABILIZED (${used}/${capacity} MW) — FULL RADAR${hasObelisk ? ', OBELISKS' : ''} & PRODUCTION RESTORED.`,
      state.playerHqSectorId
    );
    if (state.criticalAlert?.message.startsWith('LOW POWER')) {
      state.criticalAlert = null;
    }
  }

  let income = 0;
  for (const id of state.sectorOrder) {
    const sec = getSector(state, id);
    if (sec.owner === 'PLAYER') {
      income += sec.incomePerTick;
    }
  }
  state.incomePerTick = income;
}

export function updateScouting(state: GameState): void {
  if (!state.lowPower) {
    for (const id of state.sectorOrder) {
      getSector(state, id).scouted = true;
    }
    return;
  }

  const playerPresence = new Set<SectorId>();
  for (const sq of state.squads) {
    if (sq.owner === 'PLAYER' && sq.targetSectorId === null) {
      playerPresence.add(sq.sectorId);
    }
  }

  for (const id of state.sectorOrder) {
    const sec = getSector(state, id);
    sec.scouted = sec.owner === 'PLAYER' || playerPresence.has(id);
  }
}

export function rollDraftPerks(
  activePerks: CampaignPerkId[],
  seed: number
): CampaignPerkId[] {
  const pool = CAMPAIGN_PERK_ORDER.filter((p) => !activePerks.includes(p));
  let rng = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = pool.length - 1; i > 0; i -= 1) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    const j = rng % (i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, 3);
}

interface CampaignCarryover {
  totalSquadsTrained: number;
  totalHostilesDestroyed: number;
  totalTime: number;
  totalSectorsCaptured: number;
  totalAirstrikesCalled: number;
  totalIonCannonsFired: number;
}

function syncStartingEnemyDefenses(state: GameState): void {
  const mission = MISSIONS[state.campaign.missionIndex];
  const currentRank = DIFFICULTY_RANK[state.difficulty];
  state.defenses = state.defenses.filter((d) => d.owner !== 'ENEMY');
  for (const defSpec of mission.startingEnemyDefenses) {
    const minRank = defSpec.minDifficulty ? DIFFICULTY_RANK[defSpec.minDifficulty] : 0;
    if (currentRank >= minRank) {
      state.defenses.push(createDefense(state, defSpec.type, 'ENEMY', defSpec.sectorId));
    }
  }
}

export function createInitialState(
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
  missionIndex: MissionIndex = 1,
  activePerks: CampaignPerkId[] = [],
  carryover?: CampaignCarryover,
  mode: GameMode = 'CAMPAIGN'
): GameState {
  const mission = MISSIONS[missionIndex];
  const diffCfg = DIFFICULTIES[difficulty];

  const sectors: Partial<Record<SectorId, SectorNode>> = {};
  for (const id of mission.sectorOrder) {
    const base = mission.sectors[id];
    if (!base) continue;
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

  const campaign: CampaignState = {
    missionIndex,
    missionName: mission.codeName,
    activePerks: [...activePerks],
    pendingDraftPerks: [],
    totalSquadsTrained: carryover?.totalSquadsTrained ?? 0,
    totalHostilesDestroyed: carryover?.totalHostilesDestroyed ?? 0,
    totalTime: carryover?.totalTime ?? 0,
    totalSectorsCaptured: carryover?.totalSectorsCaptured ?? 0,
    totalAirstrikesCalled: carryover?.totalAirstrikesCalled ?? 0,
    totalIonCannonsFired: carryover?.totalIonCannonsFired ?? 0,
    campaignComplete: false,
  };

  const bonusCredits = activePerks.includes('WAR_CHEST') ? 600 : 0;
  const hqIncome = sectors[mission.playerHqSectorId]?.incomePerTick ?? 65;

  const state: GameState = {
    mode,
    tickCount: 0,
    speed: 0,
    previousSpeed: 1,
    difficulty,
    outcome: 'ONGOING',
    playerHqSectorId: mission.playerHqSectorId,
    enemyHqSectorId: mission.enemyHqSectorId,
    campaign,
    credits: STARTING_CREDITS + bonusCredits,
    incomePerTick: hqIncome,
    powerUsed: 0,
    powerCapacity: 50,
    lowPower: false,
    buildings: {
      POWER_PLANT: 1,
      BARRACKS: 0,
      WAR_FACTORY: 0,
      GUN_TURRET: 0,
      LASER_OBELISK: 0,
      ION_UPLINK: 0,
    },
    buildingQueue: [],
    unitQueue: [],
    supportCooldowns: {
      AIRSTRIKE: 0,
      ION_CANNON: 0,
    },
    targetingPower: null,
    sectors,
    sectorOrder: [...mission.sectorOrder],
    squads: [],
    defenses: [],
    selectedSectorId: mission.playerHqSectorId,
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
      credits: diffCfg.startingAiCredits + (missionIndex - 1) * 140,
      nextWaveTick: Math.max(45, diffCfg.pushGraceTick + mission.aiWaveIntervalDelta),
      waveCount: 0,
      nextExpandTick: diffCfg.expandGraceTick,
      buildCooldown: Math.max(8, diffCfg.buildCooldownBonus + 4 + mission.aiBuildCooldownDelta),
      obeliskBuilt: mission.startingEnemyDefenses.some((d) => d.type === 'LASER_OBELISK'),
      rngState: (0x5f3759df ^ (missionIndex * 0x45d9f3b)) >>> 0,
    },
    stats: {
      playerUnitsBuilt: 0,
      playerUnitsLost: 0,
      enemyUnitsDestroyed: 0,
      airstrikesCalled: 0,
      ionCannonsFired: 0,
      sectorsCaptured: 0,
    },
    nextId: 0,
    insufficientFundsWarnedTick: -99,
    lowPowerWarned: false,
    firstContactTriggered: false,
    firstDefenseBuilt: false,
  };

  // Starting player forces: 2 Infantry (+ 1 Rocket Squad if WAR_CHEST perk active)
  state.squads.push(createSquad(state, 'INFANTRY', 'PLAYER', mission.playerHqSectorId));
  state.squads.push(createSquad(state, 'INFANTRY', 'PLAYER', mission.playerHqSectorId));
  if (hasPerk(state, 'WAR_CHEST')) {
    state.squads.push(createSquad(state, 'ROCKET_SQUAD', 'PLAYER', mission.playerHqSectorId));
  }

  // Mission starting enemy forces & fortifications
  for (const sqSpec of mission.startingEnemySquads) {
    state.squads.push(createSquad(state, sqSpec.type, 'ENEMY', sqSpec.sectorId));
  }
  syncStartingEnemyDefenses(state);

  recalculatePowerAndEconomy(state);
  updateScouting(state);

  pushLog(
    state,
    'EVA',
    'INFO',
    mode === 'SKIRMISH'
      ? `QUICK SKIRMISH — ${mission.codeName} [${difficulty}]. QUEUE STRUCTURES, THEN PRESS [SPACE] OR 1x TO BEGIN.`
      : `MISSION ${missionIndex}/3 — ${mission.codeName} [${difficulty}]. QUEUE STRUCTURES, THEN PRESS [SPACE] OR 1x TO BEGIN.`,
    mission.playerHqSectorId
  );
  pushLog(
    state,
    'TAC',
    'INFO',
    `OBJECTIVE: CAPTURE HOSTILE HQ AT ${mission.enemyHqSectorId} (${getSector(state, mission.enemyHqSectorId).name.toUpperCase()}).`,
    mission.enemyHqSectorId
  );
  if (activePerks.length > 0) {
    const names = activePerks.map((p) => CAMPAIGN_PERKS[p].name.toUpperCase()).join(', ');
    pushLog(state, 'EVA', 'SUCCESS', `ACTIVE COMMAND UPGRADES: ${names}.`);
  }

  return state;
}

export function resetMatch(difficulty: Difficulty = DEFAULT_DIFFICULTY): GameState {
  return createInitialState(difficulty, 1, [], undefined, 'CAMPAIGN');
}

export function createSkirmishState(
  missionIndex: MissionIndex,
  difficulty: Difficulty = DEFAULT_DIFFICULTY
): GameState {
  return createInitialState(difficulty, missionIndex, [], undefined, 'SKIRMISH');
}

export function retryCurrentMission(state: GameState): GameState {
  if (state.mode === 'SKIRMISH') {
    return createSkirmishState(state.campaign.missionIndex, state.difficulty);
  }
  return createInitialState(
    state.difficulty,
    state.campaign.missionIndex,
    state.campaign.activePerks,
    {
      totalSquadsTrained: state.campaign.totalSquadsTrained,
      totalHostilesDestroyed: state.campaign.totalHostilesDestroyed,
      totalTime: state.campaign.totalTime,
      totalSectorsCaptured: state.campaign.totalSectorsCaptured,
      totalAirstrikesCalled: state.campaign.totalAirstrikesCalled,
      totalIonCannonsFired: state.campaign.totalIonCannonsFired,
    },
    'CAMPAIGN'
  );
}

export function draftPerkAndAdvanceMission(
  state: GameState,
  chosenPerk: CampaignPerkId
): GameState {
  const nextIndex = Math.min(3, state.campaign.missionIndex + 1) as MissionIndex;
  const nextPerks = state.campaign.activePerks.includes(chosenPerk)
    ? [...state.campaign.activePerks]
    : [...state.campaign.activePerks, chosenPerk];

  return createInitialState(state.difficulty, nextIndex, nextPerks, {
    totalSquadsTrained: state.campaign.totalSquadsTrained,
    totalHostilesDestroyed: state.campaign.totalHostilesDestroyed,
    totalTime: state.campaign.totalTime,
    totalSectorsCaptured: state.campaign.totalSectorsCaptured,
    totalAirstrikesCalled: state.campaign.totalAirstrikesCalled,
    totalIonCannonsFired: state.campaign.totalIonCannonsFired,
  });
}

export function setDifficulty(state: GameState, difficulty: Difficulty): void {
  if (state.difficulty === difficulty) return;
  state.difficulty = difficulty;
  const diffCfg = DIFFICULTIES[difficulty];
  const mission = MISSIONS[state.campaign.missionIndex];

  if (state.tickCount === 0) {
    state.enemyAi.credits = diffCfg.startingAiCredits + (mission.index - 1) * 140;
    state.enemyAi.nextExpandTick = diffCfg.expandGraceTick;
    state.enemyAi.nextWaveTick = Math.max(45, diffCfg.pushGraceTick + mission.aiWaveIntervalDelta);
    state.enemyAi.buildCooldown = Math.max(
      8,
      diffCfg.buildCooldownBonus + 4 + mission.aiBuildCooldownDelta
    );
    syncStartingEnemyDefenses(state);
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
  if (!state.sectors[sectorId]) return;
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
  const startNode = state.sectors[from];
  if (!startNode) return null;

  const visited = new Set<SectorId>([from]);
  const queue: Array<{ node: SectorId; firstStep: SectorId }> = [];

  for (const neighbor of startNode.connections) {
    if (neighbor === destination) return neighbor;
    visited.add(neighbor);
    queue.push({ node: neighbor, firstStep: neighbor });
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currNode = state.sectors[current.node];
    if (!currNode) continue;
    for (const neighbor of currNode.connections) {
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
  const check = canQueueBuilding(state, type);
  if (!check.ok) {
    pushLog(
      state,
      'EVA',
      'WARNING',
      `CANNOT BUILD ${BUILDINGS[type].name.toUpperCase()} — ${check.reason ?? 'UNAVAILABLE'}.`
    );
    return false;
  }

  const cfg = BUILDINGS[type];
  const cost = getEffectiveBuildingCost(state, type);
  const targetSectorId = cfg.isDefense ? state.selectedSectorId : undefined;
  const item: QueueItem = {
    id: allocId(state, 'bq'),
    category: 'BUILDING',
    itemType: type,
    totalCost: cost,
    paidCost: 0,
    totalTicks: cfg.buildTime,
    progressTicks: 0,
    targetSectorId,
  };
  state.buildingQueue.push(item);
  pushLog(
    state,
    'EVA',
    'INFO',
    `QUEUED CONSTRUCTION: ${cfg.name.toUpperCase()}${targetSectorId ? ` AT ${targetSectorId}` : ''} ($${cost}, ${cfg.buildTime}s).`,
    targetSectorId ?? state.playerHqSectorId
  );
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
        item.targetSectorId ?? state.playerHqSectorId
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
    pushLog(
      state,
      'EVA',
      'WARNING',
      `CANNOT TRAIN ${UNITS[type].name.toUpperCase()} — REQUIRES ${reqName}.`
    );
    return false;
  }
  const cfg = UNITS[type];
  const buildTime = getEffectiveUnitBuildTime(state, type);
  const item: QueueItem = {
    id: allocId(state, 'uq'),
    category: 'UNIT',
    itemType: type,
    totalCost: cfg.cost,
    paidCost: 0,
    totalTicks: buildTime,
    progressTicks: 0,
  };
  state.unitQueue.push(item);
  pushLog(
    state,
    'EVA',
    'INFO',
    `QUEUED TRAINING: ${cfg.name.toUpperCase()} ($${cfg.cost}, ${buildTime}s).`,
    state.playerHqSectorId
  );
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
        state.playerHqSectorId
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
  const toSector = state.sectors[toSectorId];
  if (!fromSector || !toSector) return 0;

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
    `DEPLOYING ${eligible.length} SQUAD(S): ${fromSectorId} -> ${toSectorId} (${toSector.shortLabel}).`,
    toSectorId
  );
  return eligible.length;
}

export function beginTargetingPower(state: GameState, power: SupportPowerType): boolean {
  if (state.outcome !== 'ONGOING') return false;
  const cfg = SUPPORT_POWERS[power];
  if (!isSupportPowerUnlocked(state, power)) {
    state.targetingPower = null;
    const reqName = cfg.requiresBuilding ? BUILDINGS[cfg.requiresBuilding].name.toUpperCase() : 'TECH';
    pushLog(state, 'OPS', 'WARNING', `${cfg.shortName} LOCKED — REQUIRES ${reqName}.`);
    return false;
  }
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
  state.targetingPower = null;

  if (state.outcome !== 'ONGOING') return false;
  const targetSector = state.sectors[targetSectorId];
  if (!targetSector) return false;

  const cfg = SUPPORT_POWERS[power];
  if (!isSupportPowerUnlocked(state, power)) {
    pushLog(state, 'OPS', 'WARNING', `${cfg.shortName} LOCKED.`);
    return false;
  }
  if (state.supportCooldowns[power] > 0) {
    pushLog(state, 'OPS', 'WARNING', `${cfg.shortName} RECHARGING (${state.supportCooldowns[power]}s).`);
    return false;
  }
  if (state.credits < cfg.cost) {
    pushLog(state, 'OPS', 'WARNING', `INSUFFICIENT FUNDS FOR ${cfg.shortName} ($${cfg.cost}).`);
    return false;
  }

  state.credits -= cfg.cost;
  state.supportCooldowns[power] = getEffectiveSupportCooldown(state, power);

  const isIon = power === 'ION_CANNON';
  if (isIon) {
    state.stats.ionCannonsFired += 1;
    emitVisualEvent(state, 'ION_CANNON', targetSectorId, {
      faction: 'PLAYER',
      intensity: 2.0,
      label: 'ION CANNON',
    });
    emitVisualEvent(state, 'EXPLOSION', targetSectorId, {
      faction: 'PLAYER',
      intensity: 2.0,
    });
    emitTransmission(
      state,
      'EVA',
      'EVA-SYS',
      'ORBITAL STRIKE CONFIRMED',
      `Ion Cannon firing on ${targetSectorId}. Massive thermal signature detected across target grid.`,
      { urgent: true }
    );
  } else {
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
  }

  const hostiles = state.squads.filter(
    (s) => s.owner === 'ENEMY' && s.sectorId === targetSectorId && s.targetSectorId === null
  );

  let destroyed = 0;
  let defensesDestroyed = 0;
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
          unitType: sq.type,
          intensity: isIon ? 1.5 : 1.0,
        });
      } else {
        survivors.push(sq);
      }
    } else {
      survivors.push(sq);
    }
  }
  state.squads = survivors;

  if (isIon) {
    const survivingDefs: DefenseEmplacement[] = [];
    for (const def of state.defenses) {
      if (def.owner === 'ENEMY' && def.sectorId === targetSectorId) {
        const dmg = Math.min(def.hp, cfg.damage);
        def.hp -= cfg.damage;
        totalDamage += Math.round(dmg);
        if (def.hp <= 0) {
          defensesDestroyed += 1;
          emitVisualEvent(state, 'EXPLOSION', targetSectorId, {
            faction: 'ENEMY',
            intensity: 1.5,
          });
        } else {
          survivingDefs.push(def);
        }
      } else {
        survivingDefs.push(def);
      }
    }
    state.defenses = survivingDefs;
  }

  const secName = `${targetSectorId} (${targetSector.shortLabel})`;
  const hitCount = hostiles.length + defensesDestroyed;
  if (hitCount === 0) {
    pushLog(
      state,
      'OPS',
      'WARNING',
      `${cfg.shortName} IMPACT AT ${secName}: ORDNANCE EXPENDED — NO STATIONED HOSTILES DETECTED.`,
      targetSectorId
    );
  } else {
    const defNote = defensesDestroyed > 0 ? `, ${defensesDestroyed} DEFENSE(S) VAPORIZED` : '';
    pushLog(
      state,
      'OPS',
      'SUCCESS',
      `${cfg.shortName} ON ${secName}: ${totalDamage} DMG — ${destroyed} SQUAD(S) DESTROYED${defNote}.`,
      targetSectorId
    );
  }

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
      const cfg = BUILDINGS[bType];

      if (cfg.isDefense) {
        const destId = item.targetSectorId ?? state.playerHqSectorId;
        const destSec = state.sectors[destId];
        const existingHere = getSectorDefenses(state, destId, 'PLAYER').length;
        if (!destSec || destSec.owner !== 'PLAYER' || existingHere >= MAX_DEFENSES_PER_SECTOR) {
          const refund = Math.round(item.paidCost);
          state.credits += refund;
          pushLog(
            state,
            'EVA',
            'WARNING',
            `DEPLOYMENT ABORTED: ${cfg.name.toUpperCase()} AT ${destId} UNAVAILABLE — REFUNDED $${refund}.`,
            destId
          );
          return;
        }

        state.defenses.push(createDefense(state, bType as DefenseType, 'PLAYER', destId));
        recalculatePowerAndEconomy(state);
        emitVisualEvent(state, 'BUILD_COMPLETE', destId, {
          faction: 'PLAYER',
          label: cfg.shortName,
        });
        pushLog(
          state,
          'EVA',
          'SUCCESS',
          `DEFENSE ONLINE: ${cfg.name.toUpperCase()} DEPLOYED AT ${destId} (${destSec.shortLabel}).`,
          destId
        );
        if (!state.firstDefenseBuilt) {
          state.firstDefenseBuilt = true;
          emitTransmission(
            state,
            'FRIENDLY',
            'CMD-ACTUAL',
            'FORTIFICATION ONLINE',
            `Perimeter ${cfg.name} online at ${destId}. Hostile advances through that corridor will meet heavy fire.`
          );
        }
      } else {
        state.buildings[bType] += 1;
        if (bType === 'ION_UPLINK') {
          state.supportCooldowns.ION_CANNON = getEffectiveSupportCooldown(state, 'ION_CANNON');
        }
        recalculatePowerAndEconomy(state);
        emitVisualEvent(state, 'BUILD_COMPLETE', state.playerHqSectorId, {
          faction: 'PLAYER',
          label: cfg.shortName,
        });
        pushLog(
          state,
          'EVA',
          'SUCCESS',
          bType === 'ION_UPLINK'
            ? `ION UPLINK ONLINE — ORBITAL ION CANNON CHARGING (${state.supportCooldowns.ION_CANNON}s).`
            : `CONSTRUCTION COMPLETE: ${cfg.name.toUpperCase()} ONLINE.`,
          state.playerHqSectorId
        );
      }
    } else {
      const uType = item.itemType as UnitType;
      const newSquad = createSquad(state, uType, 'PLAYER', state.playerHqSectorId);
      state.squads.push(newSquad);
      state.stats.playerUnitsBuilt += 1;
      emitVisualEvent(state, 'UNIT_READY', state.playerHqSectorId, {
        faction: 'PLAYER',
        label: newSquad.callsign,
      });
      pushLog(
        state,
        'EVA',
        'SUCCESS',
        `UNIT READY: ${newSquad.callsign} (${UNITS[uType].shortName}) STATIONED AT ${state.playerHqSectorId}.`,
        state.playerHqSectorId
      );
    }
  }
}

function advanceMovement(state: GameState): void {
  for (const sq of state.squads) {
    if (sq.targetSectorId !== null) continue;
    if (sq.stance === 'RETREAT') {
      const home = sq.owner === 'PLAYER' ? state.playerHqSectorId : state.enemyHqSectorId;
      if (sq.sectorId !== home) {
        const nextHop = getShortestNextHop(state, sq.sectorId, home);
        if (nextHop) {
          sq.targetSectorId = nextHop;
          sq.transitProgress = 0;
          sq.transitDuration = Math.max(1, UNITS[sq.type].hopTime);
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

  for (const sq of state.squads) {
    if (sq.targetSectorId === null) continue;
    sq.transitProgress += 1;
    if (sq.transitProgress >= sq.transitDuration) {
      const arrivedAt = sq.targetSectorId;
      sq.sectorId = arrivedAt;
      sq.targetSectorId = null;
      sq.transitProgress = 0;

      const arrivedSec = state.sectors[arrivedAt];
      if (sq.owner === 'ENEMY' && arrivedSec && arrivedSec.owner === 'PLAYER') {
        state.criticalAlert = {
          message: `HOSTILE INCURSION AT ${arrivedAt} (${arrivedSec.shortLabel})`,
          sectorId: arrivedAt,
          tick: state.tickCount,
          severity: 'CRITICAL',
        };
        pushLog(
          state,
          'TAC',
          'CRITICAL',
          `WARNING: HOSTILE ${UNITS[sq.type].shortName} ENTERED ${arrivedAt} (${arrivedSec.shortLabel})!`,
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

function chooseDefenseTarget(def: DefenseEmplacement, enemies: Squad[]): Squad {
  const mults = BUILDINGS[def.type].multipliers;
  let best = enemies[0];
  let bestScore = -Infinity;
  for (const enemy of enemies) {
    const mult = mults ? mults[enemy.type] : 1.0;
    const lowHpBonus = (1 - enemy.hp / enemy.maxHp) * 0.35;
    const score = mult + lowHpBonus;
    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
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

function resolveCombat(state: GameState): void {
  const deadSquadIds = new Set<string>();
  const deadDefenseIds = new Set<string>();

  for (const sectorId of state.sectorOrder) {
    const sector = getSector(state, sectorId);
    const playerSquads = getStationedSquads(state, sectorId, 'PLAYER');
    const enemySquads = getStationedSquads(state, sectorId, 'ENEMY');
    const playerDefenses = getSectorDefenses(state, sectorId, 'PLAYER');
    const enemyDefenses = getSectorDefenses(state, sectorId, 'ENEMY');

    const playerPresent = playerSquads.length > 0 || playerDefenses.length > 0;
    const enemyPresent = enemySquads.length > 0 || enemyDefenses.length > 0;
    const hasActiveSquads = playerSquads.length > 0 || enemySquads.length > 0;

    if (playerPresent && enemyPresent && hasActiveSquads) {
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
          `ENGAGEMENT INITIATED AT ${sectorId} (${sector.shortLabel}): ${playerSquads.length}F/${playerDefenses.length}D VS ${enemySquads.length}H/${enemyDefenses.length}D.`,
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

      const squadDamageMap = new Map<
        string,
        { dmg: number; lastAttacker?: Squad; lastDefense?: DefenseEmplacement }
      >();
      const defenseDamageMap = new Map<string, { dmg: number; lastAttacker: Squad }>();

      const queueSquadAttack = (
        attacker: Squad,
        enemySq: Squad[],
        enemyDef: DefenseEmplacement[]
      ) => {
        const atkCfg = UNITS[attacker.type];
        const atkStance = STANCE_MODIFIERS[attacker.stance].attackMult;

        if (enemySq.length > 0) {
          const target = chooseCombatTarget(attacker, enemySq);
          const rpsMult = atkCfg.multipliers[target.type];
          const defStance = STANCE_MODIFIERS[target.stance].damageTakenMult;
          const rawDamage = atkCfg.baseDamage * rpsMult * atkStance * defStance;
          const prev = squadDamageMap.get(target.id);
          squadDamageMap.set(target.id, {
            dmg: (prev ? prev.dmg : 0) + rawDamage,
            lastAttacker: attacker,
          });
          emitVisualEvent(state, 'COMBAT_HIT', sectorId, {
            faction: attacker.owner,
            unitType: attacker.type,
            intensity: Math.max(0.7, rpsMult),
          });
        } else if (enemyDef.length > 0) {
          const targetDef = enemyDef.reduce((a, b) => (a.hp <= b.hp ? a : b));
          const siegeMult =
            attacker.type === 'LIGHT_TANK' ? 1.3 : attacker.type === 'ROCKET_SQUAD' ? 1.15 : 0.7;
          const rawDamage = atkCfg.baseDamage * siegeMult * atkStance;
          const prev = defenseDamageMap.get(targetDef.id);
          defenseDamageMap.set(targetDef.id, {
            dmg: (prev ? prev.dmg : 0) + rawDamage,
            lastAttacker: attacker,
          });
          emitVisualEvent(state, 'COMBAT_HIT', sectorId, {
            faction: attacker.owner,
            unitType: attacker.type,
            intensity: siegeMult,
          });
        }
      };

      const queueDefenseAttack = (def: DefenseEmplacement, enemySq: Squad[]) => {
        if (enemySq.length === 0) return;
        if (isDefenseOffline(state, def)) return;
        const cfg = BUILDINGS[def.type];
        const target = chooseDefenseTarget(def, enemySq);
        const rpsMult = cfg.multipliers ? cfg.multipliers[target.type] : 1.0;
        const defStance = STANCE_MODIFIERS[target.stance].damageTakenMult;
        const rawDamage = (cfg.baseDamage ?? 28) * rpsMult * defStance;
        const prev = squadDamageMap.get(target.id);
        squadDamageMap.set(target.id, {
          dmg: (prev ? prev.dmg : 0) + rawDamage,
          lastDefense: def,
          lastAttacker: prev?.lastAttacker,
        });
        emitVisualEvent(state, 'DEFENSE_FIRE', sectorId, {
          faction: def.owner,
          defenseType: def.type,
          intensity: def.type === 'LASER_OBELISK' ? 1.5 : 1.0,
        });
      };

      for (const p of playerSquads) queueSquadAttack(p, enemySquads, enemyDefenses);
      for (const e of enemySquads) queueSquadAttack(e, playerSquads, playerDefenses);
      for (const pd of playerDefenses) queueDefenseAttack(pd, enemySquads);
      for (const ed of enemyDefenses) queueDefenseAttack(ed, playerSquads);

      emitVisualEvent(state, 'LASER', sectorId, {
        intensity: Math.min(
          2,
          (playerSquads.length + enemySquads.length + playerDefenses.length + enemyDefenses.length) *
            0.35
        ),
      });

      for (const sq of [...playerSquads, ...enemySquads]) {
        const hit = squadDamageMap.get(sq.id);
        if (!hit) continue;
        const applied = Math.min(sq.hp, hit.dmg);
        sq.hp -= hit.dmg;
        if (sq.owner === 'ENEMY') {
          battle.playerDamageDealt += Math.round(applied);
        } else {
          battle.enemyDamageDealt += Math.round(applied);
        }
        if (sq.hp <= 0) {
          deadSquadIds.add(sq.id);
          if (hit.lastAttacker) hit.lastAttacker.kills += 1;
          else if (hit.lastDefense) hit.lastDefense.kills += 1;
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

      for (const def of [...playerDefenses, ...enemyDefenses]) {
        const hit = defenseDamageMap.get(def.id);
        if (!hit) continue;
        const applied = Math.min(def.hp, hit.dmg);
        def.hp -= hit.dmg;
        if (def.owner === 'ENEMY') {
          battle.playerDamageDealt += Math.round(applied);
        } else {
          battle.enemyDamageDealt += Math.round(applied);
        }
        if (def.hp <= 0) {
          deadDefenseIds.add(def.id);
          hit.lastAttacker.kills += 1;
          emitVisualEvent(state, 'EXPLOSION', sectorId, {
            faction: def.owner,
            intensity: def.type === 'LASER_OBELISK' ? 1.6 : 1.25,
          });
          pushLog(
            state,
            'TAC',
            def.owner === 'PLAYER' ? 'CRITICAL' : 'SUCCESS',
            `${def.owner === 'PLAYER' ? 'FRIENDLY' : 'HOSTILE'} ${BUILDINGS[def.type].name.toUpperCase()} DESTROYED AT ${sectorId}.`,
            sectorId
          );
        }
      }
    } else {
      sector.inCombat = false;
      const finishedBattle = state.activeBattles[sectorId];
      if (finishedBattle) {
        const remainingPlayer = playerSquads.length + playerDefenses.length;
        const remainingEnemy = enemySquads.length + enemyDefenses.length;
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

  if (deadSquadIds.size > 0) {
    state.squads = state.squads.filter((s) => !deadSquadIds.has(s.id));
  }
  if (deadDefenseIds.size > 0) {
    state.defenses = state.defenses.filter((d) => !deadDefenseIds.has(d.id));
    recalculatePowerAndEconomy(state);
  }

  sanitizeSquadStates(state);
}

function resolveCaptures(state: GameState): void {
  for (const sectorId of state.sectorOrder) {
    const sector = getSector(state, sectorId);
    if (sector.inCombat) continue;

    const pCount = getStationedSquads(state, sectorId, 'PLAYER').length;
    const eCount = getStationedSquads(state, sectorId, 'ENEMY').length;
    const pDef = getSectorDefenses(state, sectorId, 'PLAYER').length;
    const eDef = getSectorDefenses(state, sectorId, 'ENEMY').length;

    let controller: CombatFaction | null = null;
    let count = 0;
    if (pCount > 0 && eCount === 0 && eDef === 0) {
      controller = 'PLAYER';
      count = pCount;
    } else if (eCount > 0 && pCount === 0 && pDef === 0) {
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

        const prevDefCount = state.defenses.length;
        state.defenses = state.defenses.filter(
          (d) => !(d.sectorId === sectorId && d.owner !== controller)
        );
        if (state.defenses.length !== prevDefCount) {
          emitVisualEvent(state, 'EXPLOSION', sectorId, { intensity: 1.2 });
        }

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
            if (sectorId !== state.playerHqSectorId) {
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
  const mission = MISSIONS[state.campaign.missionIndex];
  const enemyHqId = state.enemyHqSectorId;
  const playerHqId = state.playerHqSectorId;
  const enemyHq = getSector(state, enemyHqId);

  let sectorIncome = 0;
  for (const id of state.sectorOrder) {
    const sec = getSector(state, id);
    if (sec.owner === 'ENEMY') {
      sectorIncome += sec.incomePerTick;
    }
  }
  const enemyIncome =
    diff.aiIncomeBase +
    mission.aiIncomeBonus +
    Math.min(20, ai.waveCount * diff.aiIncomePerWave) +
    Math.round(sectorIncome * diff.aiIncomeScale);
  ai.credits += enemyIncome;

  // On BRUTAL, construct 1 Laser Obelisk at Enemy HQ mid-game if not already present
  if (
    state.difficulty === 'BRUTAL' &&
    !ai.obeliskBuilt &&
    state.tickCount >= 110 &&
    enemyHq.owner === 'ENEMY' &&
    getSectorDefenses(state, enemyHqId, 'ENEMY').length < MAX_DEFENSES_PER_SECTOR &&
    ai.credits >= BUILDINGS.LASER_OBELISK.cost
  ) {
    ai.credits -= BUILDINGS.LASER_OBELISK.cost;
    ai.obeliskBuilt = true;
    state.defenses.push(createDefense(state, 'LASER_OBELISK', 'ENEMY', enemyHqId));
    emitVisualEvent(state, 'BUILD_COMPLETE', enemyHqId, {
      faction: 'ENEMY',
      label: 'OBELISK',
    });
    pushLog(
      state,
      'TAC',
      'CRITICAL',
      `RADAR ALERT: HOSTILE LASER OBELISK CONSTRUCTED AT ${enemyHqId}!`,
      enemyHqId
    );
  }

  // Production at Enemy HQ
  if (ai.buildCooldown > 0) {
    ai.buildCooldown -= 1;
  }

  const enemySquads = state.squads.filter((s) => s.owner === 'ENEMY');
  const maxEnemySquads = Math.min(
    diff.maxSquadsCap + (mission.index - 1) * 2,
    diff.maxSquadsBase + (mission.index - 1) + Math.floor(ai.waveCount * 0.75)
  );
  const effectiveTankTick = Math.max(25, diff.tankUnlockTick + mission.aiTankUnlockDelta);

  if (
    enemyHq.owner === 'ENEMY' &&
    ai.buildCooldown <= 0 &&
    enemySquads.length < maxEnemySquads
  ) {
    const roll = nextRand(state);
    const tankChance = mission.index >= 2 ? 0.52 : 0.65;
    let desired: UnitType = 'INFANTRY';
    if (
      state.tickCount >= effectiveTankTick &&
      roll > tankChance &&
      ai.credits >= UNITS.LIGHT_TANK.cost
    ) {
      desired = 'LIGHT_TANK';
    } else if (roll > 0.38 && ai.credits >= UNITS.ROCKET_SQUAD.cost) {
      desired = 'ROCKET_SQUAD';
    } else {
      desired = 'INFANTRY';
    }

    const cfg = UNITS[desired];
    if (ai.credits >= cfg.cost) {
      ai.credits -= cfg.cost;
      const sq = createSquad(state, desired, 'ENEMY', enemyHqId);
      state.squads.push(sq);
      ai.buildCooldown = Math.max(
        5,
        cfg.buildTime + diff.buildCooldownBonus + mission.aiBuildCooldownDelta
      );
    }
  }

  // Defense reflex: if player squads threaten Enemy HQ, pull adjacent idle enemy squads back
  const playerAtEnemyHq = getStationedSquads(state, enemyHqId, 'PLAYER');
  if (playerAtEnemyHq.length > 0) {
    for (const adj of enemyHq.connections) {
      const adjSec = state.sectors[adj];
      if (!adjSec || adjSec.inCombat) continue;
      const defenders = getStationedSquads(state, adj, 'ENEMY');
      for (const sq of defenders) {
        sq.targetSectorId = enemyHqId;
        sq.transitProgress = 0;
        sq.transitDuration = UNITS[sq.type].hopTime;
      }
    }
    return;
  }

  // Opening grace period expansion: capture nearby neutral/non-enemy sectors (prioritizing high-income nodes)
  if (state.tickCount >= diff.expandGraceTick && state.tickCount >= ai.nextExpandTick) {
    ai.nextExpandTick = state.tickCount + diff.expandInterval;
    // Try expanding from any enemy-owned sector that has >= 2 stationed squads
    const enemySectors = state.sectorOrder.filter(
      (id) => getSector(state, id).owner === 'ENEMY' && !getSector(state, id).inCombat
    );
    for (const srcId of enemySectors) {
      const stationed = getStationedSquads(state, srcId, 'ENEMY');
      if (stationed.length < 2) continue;
      const candidates = getSector(state, srcId)
        .connections.filter((nid) => {
          const sec = state.sectors[nid];
          if (!sec || sec.owner === 'ENEMY' || nid === playerHqId) return false;
          // Before pushGraceTick on Mission 1, avoid pushing Central Bridge (SEC-03)
          if (mission.index === 1 && state.tickCount < diff.pushGraceTick && nid === 'SEC-03') {
            return false;
          }
          return true;
        })
        .sort((a, b) => getSector(state, b).incomePerTick - getSector(state, a).incomePerTick);

      if (candidates.length > 0) {
        const target = candidates[0];
        const scout = stationed[0];
        scout.targetSectorId = target;
        scout.transitProgress = 0;
        scout.transitDuration = UNITS[scout.type].hopTime;
        break;
      }
    }
  }

  // Escalating attack waves after pushGraceTick
  if (state.tickCount >= diff.pushGraceTick && state.tickCount >= ai.nextWaveTick) {
    ai.waveCount += 1;
    const minInt = Math.max(28, diff.waveIntervalMin + mission.aiWaveIntervalDelta);
    const maxInt = Math.max(minInt + 8, diff.waveIntervalMax + mission.aiWaveIntervalDelta);
    const nextInterval = minInt + Math.floor(nextRand(state) * (maxInt - minInt + 1));
    ai.nextWaveTick = state.tickCount + nextInterval;

    const hqLanes = enemyHq.connections;
    const primaryLane = hqLanes[Math.floor(nextRand(state) * hqLanes.length)];
    const secondaryLane =
      mission.multiLaneWaves && hqLanes.length > 1
        ? hqLanes[(hqLanes.indexOf(primaryLane) + 1) % hqLanes.length]
        : primaryLane;

    let mobilized = 0;

    // Dispatch staged forces from Enemy HQ
    const hqGarrison = getStationedSquads(state, enemyHqId, 'ENEMY');
    const keepAtHq = ai.waveCount < 5 ? 1 : 0;
    const availableFromHq = Math.max(0, hqGarrison.length - keepAtHq);
    const waveBudget = Math.min(
      availableFromHq,
      2 + (mission.index - 1) + Math.floor(ai.waveCount / 2)
    );
    for (let i = 0; i < waveBudget; i += 1) {
      const sq = hqGarrison[i];
      const lane = mission.multiLaneWaves && i % 2 === 1 ? secondaryLane : primaryLane;
      sq.targetSectorId = lane;
      sq.transitProgress = 0;
      sq.transitDuration = UNITS[sq.type].hopTime;
      mobilized += 1;
    }

    // Advance forward-staged enemy squads 1 hop toward Player HQ
    for (const secId of state.sectorOrder) {
      if (secId === enemyHqId || secId === playerHqId) continue;
      const sec = getSector(state, secId);
      if (sec.inCombat) continue;
      const forwardSquads = getStationedSquads(state, secId, 'ENEMY');
      if (forwardSquads.length === 0) continue;
      const nextHop = getShortestNextHop(state, secId, playerHqId);
      if (!nextHop) continue;
      for (const sq of forwardSquads) {
        sq.targetSectorId = nextHop;
        sq.transitProgress = 0;
        sq.transitDuration = UNITS[sq.type].hopTime;
        mobilized += 1;
      }
    }

    if (mobilized > 0) {
      const vectorText =
        mission.multiLaneWaves && secondaryLane !== primaryLane
          ? `${primaryLane} & ${secondaryLane}`
          : primaryLane;
      pushLog(
        state,
        'TAC',
        'WARNING',
        `RADAR INTERCEPT: HOSTILE WAVE #${ai.waveCount} (${mobilized} SQUAD${mobilized > 1 ? 'S' : ''}) ADVANCING ON ${vectorText}!`,
        primaryLane
      );
      if (!state.lowPower) {
        state.criticalAlert = {
          message: `INCOMING HOSTILE WAVE #${ai.waveCount} — VECTOR ${vectorText}`,
          sectorId: primaryLane,
          tick: state.tickCount,
          severity: 'WARNING',
        };
      }
    }
  }
}

function checkWinLoss(state: GameState): void {
  const enemyHq = getSector(state, state.enemyHqSectorId);
  const playerHq = getSector(state, state.playerHqSectorId);

  if (enemyHq.owner === 'PLAYER') {
    state.outcome = 'VICTORY';
    state.speed = 0;
    state.targetingPower = null;

    // Accumulate run stats into campaign tracker
    state.campaign.totalSquadsTrained += state.stats.playerUnitsBuilt;
    state.campaign.totalHostilesDestroyed += state.stats.enemyUnitsDestroyed;
    state.campaign.totalTime += state.tickCount;
    state.campaign.totalSectorsCaptured += state.stats.sectorsCaptured;
    state.campaign.totalAirstrikesCalled += state.stats.airstrikesCalled;
    state.campaign.totalIonCannonsFired += state.stats.ionCannonsFired;

    if (state.mode === 'SKIRMISH') {
      pushLog(
        state,
        'EVA',
        'SUCCESS',
        `SKIRMISH VICTORY — HOSTILE HQ ${state.enemyHqSectorId} SECURED.`,
        state.enemyHqSectorId
      );
      state.criticalAlert = {
        message: `SKIRMISH VICTORY — ${state.enemyHqSectorId} CAPTURED`,
        sectorId: state.enemyHqSectorId,
        tick: state.tickCount,
        severity: 'SUCCESS',
      };
      emitTransmission(
        state,
        'FRIENDLY',
        'CMD-ACTUAL',
        'SKIRMISH COMPLETE',
        `${state.enemyHqSectorId} neutralized and hostile command grid silenced. Clean execution, Commander.`,
        { urgent: true, sticky: true }
      );
    } else if (state.campaign.missionIndex < 3) {
      state.campaign.pendingDraftPerks = rollDraftPerks(
        state.campaign.activePerks,
        state.enemyAi.rngState ^ (state.tickCount * 2654435761)
      );
      pushLog(
        state,
        'EVA',
        'SUCCESS',
        `MISSION ${state.campaign.missionIndex}/3 COMPLETE — ${state.enemyHqSectorId} SECURED. SELECT A COMMAND UPGRADE FOR NEXT DEPLOYMENT.`,
        state.enemyHqSectorId
      );
      state.criticalAlert = {
        message: `MISSION ${state.campaign.missionIndex}/3 COMPLETE — COMMAND UPGRADE READY`,
        sectorId: state.enemyHqSectorId,
        tick: state.tickCount,
        severity: 'SUCCESS',
      };
      emitTransmission(
        state,
        'FRIENDLY',
        'CMD-ACTUAL',
        'SECTOR LINE BREACHED',
        `${state.enemyHqSectorId} neutralized! Requisition a Command Upgrade before we push deeper into hostile territory.`,
        { urgent: true }
      );
    } else {
      state.campaign.campaignComplete = true;
      pushLog(
        state,
        'EVA',
        'SUCCESS',
        `THEATER VICTORY — ENEMY CITADEL ${state.enemyHqSectorId} PACIFIED. ALL 3 OPERATIONS COMPLETE.`,
        state.enemyHqSectorId
      );
      state.criticalAlert = {
        message: `THEATER VICTORY — CITADEL ${state.enemyHqSectorId} CAPTURED`,
        sectorId: state.enemyHqSectorId,
        tick: state.tickCount,
        severity: 'SUCCESS',
      };
      emitTransmission(
        state,
        'FRIENDLY',
        'CMD-ACTUAL',
        'THEATER PACIFIED',
        'Enemy Citadel SEC-09 has fallen. All hostile command uplinks are dark. Outstanding work, Commander.',
        { urgent: true, sticky: true }
      );
    }
  } else if (playerHq.owner === 'ENEMY') {
    state.outcome = 'DEFEAT';
    state.speed = 0;
    state.targetingPower = null;
    pushLog(
      state,
      'EVA',
      'CRITICAL',
      `MISSION FAILED — COMMAND HQ ${state.playerHqSectorId} OVERRUN BY HOSTILE FORCES.`,
      state.playerHqSectorId
    );
    state.criticalAlert = {
      message: `DEFEAT — COMMAND HQ ${state.playerHqSectorId} LOST`,
      sectorId: state.playerHqSectorId,
      tick: state.tickCount,
      severity: 'CRITICAL',
    };
    emitTransmission(
      state,
      'HOSTILE',
      'OVERLORD-6',
      'SIGNAL HIJACKED',
      `Your Command HQ at ${state.playerHqSectorId} is ash. Terminating your bunker uplink now.`,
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
    const cfg = SUPPORT_POWERS[key];
    if (!isSupportPowerUnlocked(state, key)) continue;
    if (cfg.pausesOnLowPower && state.lowPower) continue;
    if (state.supportCooldowns[key] > 0) {
      state.supportCooldowns[key] -= 1;
      if (state.supportCooldowns[key] === 0) {
        pushLog(state, 'OPS', 'SUCCESS', `${cfg.name.toUpperCase()} READY FOR DEPLOYMENT.`);
        if (key === 'ION_CANNON') {
          emitTransmission(
            state,
            'EVA',
            'EVA-SYS',
            'ION CANNON CHARGED',
            'Orbital Ion Cannon charged and awaiting target coordinates.',
            { urgent: true }
          );
        } else {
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
  }

  // 3. Smooth C&C production queues
  advanceQueue(state, state.buildingQueue);
  advanceQueue(state, state.unitQueue);

  // Auto-disarm targeting if funds drained or power locked
  if (state.targetingPower) {
    const pCfg = SUPPORT_POWERS[state.targetingPower];
    if (
      !isSupportPowerUnlocked(state, state.targetingPower) ||
      state.credits < pCfg.cost ||
      state.supportCooldowns[state.targetingPower] > 0
    ) {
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

export { PLAYER_HQ_SECTOR };
