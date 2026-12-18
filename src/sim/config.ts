import type {
  BuildingConfig,
  BuildingType,
  Difficulty,
  DifficultyConfig,
  SectorId,
  SectorNode,
  SupportPowerConfig,
  SupportPowerType,
  UnitConfig,
  UnitType,
} from './types';

export const STARTING_CREDITS = 1200;
export const PLAYER_HQ_SECTOR: SectorId = 'SEC-01';
export const ENEMY_HQ_SECTOR: SectorId = 'SEC-05';
export const MAX_LOG_ENTRIES = 120;
export const CAPTURE_RATE_BASE = 34; // ~3 ticks for single squad to capture
export const CAPTURE_RATE_PER_EXTRA_SQUAD = 12;
export const START_OPERATION_PROMPT = 'PRESS [SPACE] OR 1x TO BEGIN OPERATION';

export const DEFAULT_DIFFICULTY: Difficulty = 'COMMANDER';
export const DIFFICULTY_ORDER: Difficulty[] = ['RECRUIT', 'COMMANDER', 'BRUTAL'];

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  RECRUIT: {
    id: 'RECRUIT',
    label: 'RECRUIT',
    expandGraceTick: 50,
    pushGraceTick: 100,
    expandInterval: 55,
    waveIntervalMin: 72,
    waveIntervalMax: 96,
    aiIncomeBase: 4,
    aiIncomePerWave: 2,
    aiIncomeScale: 0.55,
    buildCooldownBonus: 18,
    maxSquadsBase: 2,
    maxSquadsCap: 6,
    tankUnlockTick: 180,
    startingAiCredits: 120,
  },
  COMMANDER: {
    id: 'COMMANDER',
    label: 'COMMANDER',
    expandGraceTick: 35,
    pushGraceTick: 75,
    expandInterval: 42,
    waveIntervalMin: 55,
    waveIntervalMax: 75,
    aiIncomeBase: 10,
    aiIncomePerWave: 3,
    aiIncomeScale: 0.75,
    buildCooldownBonus: 12,
    maxSquadsBase: 3,
    maxSquadsCap: 8,
    tankUnlockTick: 120,
    startingAiCredits: 200,
  },
  BRUTAL: {
    id: 'BRUTAL',
    label: 'BRUTAL',
    expandGraceTick: 35,
    pushGraceTick: 75,
    expandInterval: 28,
    waveIntervalMin: 40,
    waveIntervalMax: 55,
    aiIncomeBase: 18,
    aiIncomePerWave: 5,
    aiIncomeScale: 1.0,
    buildCooldownBonus: 6,
    maxSquadsBase: 4,
    maxSquadsCap: 10,
    tankUnlockTick: 85,
    startingAiCredits: 380,
  },
};

export const SECTOR_ORDER: SectorId[] = ['SEC-01', 'SEC-02', 'SEC-03', 'SEC-04', 'SEC-05'];

export const INITIAL_SECTORS: Record<SectorId, Omit<SectorNode, 'captureProgress' | 'capturingFaction' | 'scouted' | 'inCombat' | 'lastCombatTick'>> = {
  'SEC-01': {
    id: 'SEC-01',
    name: 'Player HQ',
    shortLabel: 'HQ ALPHA',
    owner: 'PLAYER',
    incomePerTick: 65,
    connections: ['SEC-02', 'SEC-03'],
    x: 0.14,
    y: 0.50,
  },
  'SEC-02': {
    id: 'SEC-02',
    name: 'Ore Field North',
    shortLabel: 'ORE NORTH',
    owner: 'NEUTRAL',
    incomePerTick: 55,
    connections: ['SEC-01', 'SEC-03', 'SEC-05'],
    x: 0.47,
    y: 0.20,
  },
  'SEC-03': {
    id: 'SEC-03',
    name: 'Central Bridge',
    shortLabel: 'BRIDGE',
    owner: 'NEUTRAL',
    incomePerTick: 20,
    connections: ['SEC-01', 'SEC-02', 'SEC-04', 'SEC-05'],
    x: 0.50,
    y: 0.50,
  },
  'SEC-04': {
    id: 'SEC-04',
    name: 'Ore Field South',
    shortLabel: 'ORE SOUTH',
    owner: 'NEUTRAL',
    incomePerTick: 55,
    connections: ['SEC-03', 'SEC-05'],
    x: 0.53,
    y: 0.80,
  },
  'SEC-05': {
    id: 'SEC-05',
    name: 'Enemy HQ',
    shortLabel: 'HOSTILE HQ',
    owner: 'ENEMY',
    incomePerTick: 35,
    connections: ['SEC-02', 'SEC-03', 'SEC-04'],
    x: 0.86,
    y: 0.50,
  },
};

export const BUILDINGS: Record<BuildingType, BuildingConfig> = {
  POWER_PLANT: {
    id: 'POWER_PLANT',
    name: 'Power Plant',
    shortName: 'PWR PLANT',
    cost: 300,
    buildTime: 6,
    powerDelta: 50,
    description: 'Generates +50 MW grid capacity. Prevents LOW POWER penalties.',
  },
  BARRACKS: {
    id: 'BARRACKS',
    name: 'Barracks',
    shortName: 'BARRACKS',
    cost: 400,
    buildTime: 6,
    powerDelta: -20,
    description: 'Unlocks Infantry & Rocket Squad training. Draws 20 MW.',
  },
  WAR_FACTORY: {
    id: 'WAR_FACTORY',
    name: 'War Factory',
    shortName: 'WAR FAC',
    cost: 800,
    buildTime: 10,
    powerDelta: -30,
    description: 'Unlocks Light Tank production. Draws 30 MW.',
  },
  GUN_TURRET: {
    id: 'GUN_TURRET',
    name: 'Gun Turret',
    shortName: 'TURRET',
    cost: 350,
    buildTime: 6,
    powerDelta: -10,
    isDefense: true,
    maxHp: 220,
    baseDamage: 28,
    multipliers: {
      INFANTRY: 1.8,
      ROCKET_SQUAD: 1.2,
      LIGHT_TANK: 0.5,
    },
    description: 'Anti-infantry bunker deployed to selected friendly sector (1.8x Inf, 0.5x Tank).',
  },
  LASER_OBELISK: {
    id: 'LASER_OBELISK',
    name: 'Laser Obelisk',
    shortName: 'OBELISK',
    cost: 750,
    buildTime: 10,
    powerDelta: -35,
    requiresBuilding: 'WAR_FACTORY',
    isDefense: true,
    requiresPowerOnline: true,
    maxHp: 320,
    baseDamage: 46,
    multipliers: {
      INFANTRY: 0.8,
      ROCKET_SQUAD: 1.2,
      LIGHT_TANK: 2.2,
    },
    description: 'Heavy anti-armor spire on selected friendly sector (2.2x Tank). OFFLINE in LOW POWER.',
  },
  ION_UPLINK: {
    id: 'ION_UPLINK',
    name: 'Ion Uplink',
    shortName: 'ION UPLINK',
    cost: 1200,
    buildTime: 14,
    powerDelta: -40,
    requiresBuilding: 'WAR_FACTORY',
    maxCount: 1,
    description: 'Orbital command array (Max 1). Unlocks Orbital Ion Cannon in [E] OPS. Draws 40 MW.',
  },
};

export const MAX_DEFENSES_PER_SECTOR = 2;

export const BUILDING_ORDER: BuildingType[] = [
  'POWER_PLANT',
  'BARRACKS',
  'WAR_FACTORY',
  'GUN_TURRET',
  'LASER_OBELISK',
  'ION_UPLINK',
];

export const UNITS: Record<UnitType, UnitConfig> = {
  INFANTRY: {
    id: 'INFANTRY',
    name: 'Infantry Squad',
    shortName: 'INFANTRY',
    callsignPrefix: 'INF',
    cost: 100,
    buildTime: 4,
    maxHp: 100,
    hopTime: 4,
    baseDamage: 22,
    requiresBuilding: 'BARRACKS',
    description: 'Anti-personnel rifle team. 1.5x vs Rocket Squad, 0.5x vs Light Tank.',
    multipliers: {
      INFANTRY: 1.0,
      ROCKET_SQUAD: 1.5,
      LIGHT_TANK: 0.5,
    },
  },
  ROCKET_SQUAD: {
    id: 'ROCKET_SQUAD',
    name: 'Rocket Squad',
    shortName: 'ROCKETS',
    callsignPrefix: 'RKT',
    cost: 250,
    buildTime: 6,
    maxHp: 110,
    hopTime: 5,
    baseDamage: 26,
    requiresBuilding: 'BARRACKS',
    description: 'Anti-armor missile troopers. 1.8x vs Light Tank, 0.6x vs Infantry.',
    multipliers: {
      INFANTRY: 0.6,
      ROCKET_SQUAD: 1.0,
      LIGHT_TANK: 1.8,
    },
  },
  LIGHT_TANK: {
    id: 'LIGHT_TANK',
    name: 'Light Tank',
    shortName: 'LT TANK',
    callsignPrefix: 'TNK',
    cost: 600,
    buildTime: 9,
    maxHp: 260,
    hopTime: 3,
    baseDamage: 40,
    requiresBuilding: 'WAR_FACTORY',
    description: 'Fast armored cavalry. 1.6x vs Infantry, 0.7x vs Rocket Squad.',
    multipliers: {
      INFANTRY: 1.6,
      ROCKET_SQUAD: 0.7,
      LIGHT_TANK: 1.0,
    },
  },
};

export const UNIT_ORDER: UnitType[] = ['INFANTRY', 'ROCKET_SQUAD', 'LIGHT_TANK'];

export const SUPPORT_POWERS: Record<SupportPowerType, SupportPowerConfig> = {
  AIRSTRIKE: {
    id: 'AIRSTRIKE',
    name: 'Tactical Airstrike',
    shortName: 'AIRSTRIKE',
    cost: 400,
    cooldown: 45,
    damage: 165,
    description: 'Precision bomber run dealing heavy burst damage to all hostiles in target sector.',
  },
  ION_CANNON: {
    id: 'ION_CANNON',
    name: 'Orbital Ion Cannon',
    shortName: 'ION CANNON',
    cost: 0,
    cooldown: 75,
    damage: 450,
    requiresBuilding: 'ION_UPLINK',
    pausesOnLowPower: true,
    description: 'Free orbital strike (450 DMG to all hostile squads & defenses). Charge pauses in LOW POWER.',
  },
};

export const SUPPORT_POWER_ORDER: SupportPowerType[] = ['AIRSTRIKE', 'ION_CANNON'];

export const STANCE_MODIFIERS = {
  ENGAGE: { attackMult: 1.0, damageTakenMult: 1.0, label: 'ENGAGE' },
  HOLD: { attackMult: 0.85, damageTakenMult: 0.7, label: 'HOLD' },
  RETREAT: { attackMult: 0.45, damageTakenMult: 0.85, label: 'RETREAT' },
} as const;
