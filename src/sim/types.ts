export type Faction = 'PLAYER' | 'ENEMY' | 'NEUTRAL';

export type CombatFaction = Exclude<Faction, 'NEUTRAL'>;

export type BuildingType =
  | 'POWER_PLANT'
  | 'BARRACKS'
  | 'WAR_FACTORY'
  | 'GUN_TURRET'
  | 'LASER_OBELISK'
  | 'ION_UPLINK';

export type DefenseType = 'GUN_TURRET' | 'LASER_OBELISK';

export type UnitType = 'INFANTRY' | 'ROCKET_SQUAD' | 'LIGHT_TANK';

export type SupportPowerType = 'AIRSTRIKE' | 'ION_CANNON';

export type BlueprintId = BuildingType | UnitType | SupportPowerType;

export type SquadStance = 'ENGAGE' | 'HOLD' | 'RETREAT';

export type GameSpeed = 0 | 1 | 2;

export type Difficulty = 'RECRUIT' | 'COMMANDER' | 'BRUTAL';

export type MissionIndex = 1 | 2 | 3;

export type CutsceneId = 'mission1' | 'mission2' | 'mission3' | 'victory';

export type CampaignPerkId =
  | 'REINFORCED_HULLS'
  | 'RAPID_MOBILIZATION'
  | 'OVERCLOCKED_GRID'
  | 'FORTIFIED_DOCTRINE'
  | 'ORBITAL_PRIORITY'
  | 'WAR_CHEST';

export type SectorId =
  | 'SEC-01'
  | 'SEC-02'
  | 'SEC-03'
  | 'SEC-04'
  | 'SEC-05'
  | 'SEC-06'
  | 'SEC-07'
  | 'SEC-08'
  | 'SEC-09';

export type EvaTab = 'BUILD' | 'TRAIN' | 'OPS';

export type MatchOutcome = 'ONGOING' | 'VICTORY' | 'DEFEAT';

export interface SectorNode {
  id: SectorId;
  name: string;
  shortLabel: string;
  owner: Faction;
  incomePerTick: number;
  connections: SectorId[];
  /** Normalized map position in [0, 1] */
  x: number;
  /** Normalized map position in [0, 1] */
  y: number;
  /** 0..100 capture progress when contested by a single non-owner faction */
  captureProgress: number;
  capturingFaction: CombatFaction | null;
  /** Whether player sensors currently have full intel on this sector */
  scouted: boolean;
  /** Whether active combat occurred here on the latest tick */
  inCombat: boolean;
  lastCombatTick: number;
}

export interface Squad {
  id: string;
  callsign: string;
  type: UnitType;
  owner: CombatFaction;
  /** Stationed sector, or origin sector while in transit */
  sectorId: SectorId;
  /** Non-null while moving between connected nodes */
  targetSectorId: SectorId | null;
  /** Ticks elapsed on current hop */
  transitProgress: number;
  /** Total ticks required for current hop */
  transitDuration: number;
  hp: number;
  maxHp: number;
  stance: SquadStance;
  kills: number;
}

export interface DefenseEmplacement {
  id: string;
  type: DefenseType;
  owner: CombatFaction;
  sectorId: SectorId;
  hp: number;
  maxHp: number;
  kills: number;
}

export interface QueueItem {
  id: string;
  category: 'BUILDING' | 'UNIT';
  itemType: BuildingType | UnitType;
  totalCost: number;
  paidCost: number;
  totalTicks: number;
  progressTicks: number;
  /** Target friendly sector for defensive emplacements */
  targetSectorId?: SectorId;
}

export type VisualEventType =
  | 'LASER'
  | 'COMBAT_HIT'
  | 'DEFENSE_FIRE'
  | 'EXPLOSION'
  | 'AIRSTRIKE'
  | 'ION_CANNON'
  | 'SECTOR_CAPTURED'
  | 'BUILD_COMPLETE'
  | 'UNIT_READY'
  | 'LOW_POWER_ALERT'
  | 'DEPLOY';

export interface VisualEvent {
  id: string;
  type: VisualEventType;
  tick: number;
  sectorId: SectorId;
  fromSectorId?: SectorId;
  faction?: Faction;
  unitType?: UnitType;
  defenseType?: DefenseType;
  intensity?: number;
  label?: string;
}

export type TransmissionSpeaker = 'FRIENDLY' | 'HOSTILE' | 'EVA' | 'PILOT';

export interface TransmissionEvent {
  id: string;
  tick: number;
  speaker: TransmissionSpeaker;
  callsign: string;
  title: string;
  message: string;
  urgent?: boolean;
  sticky?: boolean;
}

export type LogSeverity = 'INFO' | 'COMBAT' | 'WARNING' | 'CRITICAL' | 'SUCCESS';

export type LogCategory = 'EVA' | 'COMMS' | 'TAC' | 'OPS';

export interface LogEntry {
  id: string;
  tick: number;
  severity: LogSeverity;
  category: LogCategory;
  message: string;
  sectorId?: SectorId;
}

export interface CriticalAlert {
  message: string;
  sectorId?: SectorId;
  tick: number;
  severity: 'WARNING' | 'CRITICAL' | 'SUCCESS';
}

export interface ActiveBattleTracker {
  sectorId: SectorId;
  startTick: number;
  playerDamageDealt: number;
  enemyDamageDealt: number;
  playerLosses: number;
  enemyLosses: number;
  ticksActive: number;
}

export interface EnemyAiState {
  credits: number;
  nextWaveTick: number;
  waveCount: number;
  nextExpandTick: number;
  buildCooldown: number;
  obeliskBuilt: boolean;
  rngState: number;
}

export interface MatchStats {
  playerUnitsBuilt: number;
  playerUnitsLost: number;
  enemyUnitsDestroyed: number;
  airstrikesCalled: number;
  ionCannonsFired: number;
  sectorsCaptured: number;
}

export interface BuildingConfig {
  id: BuildingType;
  name: string;
  shortName: string;
  cost: number;
  buildTime: number;
  powerDelta: number;
  description: string;
  requiresBuilding?: BuildingType;
  maxCount?: number;
  isDefense?: boolean;
  maxHp?: number;
  baseDamage?: number;
  multipliers?: Record<UnitType, number>;
  requiresPowerOnline?: boolean;
}

export interface UnitConfig {
  id: UnitType;
  name: string;
  shortName: string;
  callsignPrefix: string;
  cost: number;
  buildTime: number;
  maxHp: number;
  hopTime: number;
  baseDamage: number;
  requiresBuilding: BuildingType;
  description: string;
  multipliers: Record<UnitType, number>;
}

export interface SupportPowerConfig {
  id: SupportPowerType;
  name: string;
  shortName: string;
  cost: number;
  cooldown: number;
  damage: number;
  description: string;
  requiresBuilding?: BuildingType;
  pausesOnLowPower?: boolean;
}

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  expandGraceTick: number;
  pushGraceTick: number;
  expandInterval: number;
  waveIntervalMin: number;
  waveIntervalMax: number;
  aiIncomeBase: number;
  aiIncomePerWave: number;
  aiIncomeScale: number;
  buildCooldownBonus: number;
  maxSquadsBase: number;
  maxSquadsCap: number;
  tankUnlockTick: number;
  startingAiCredits: number;
}

export interface CampaignPerkConfig {
  id: CampaignPerkId;
  name: string;
  shortTag: string;
  description: string;
  category: 'ARMOR' | 'PRODUCTION' | 'POWER' | 'DEFENSE' | 'ORBITAL' | 'LOGISTICS';
}

export type MissionSectorTemplate = Omit<
  SectorNode,
  'captureProgress' | 'capturingFaction' | 'scouted' | 'inCombat' | 'lastCombatTick'
>;

export interface MissionConfig {
  index: MissionIndex;
  codeName: string;
  subtitle: string;
  cutsceneId: CutsceneId;
  playerHqSectorId: SectorId;
  enemyHqSectorId: SectorId;
  sectorOrder: SectorId[];
  sectors: Partial<Record<SectorId, MissionSectorTemplate>>;
  startingEnemySquads: Array<{ type: UnitType; sectorId: SectorId }>;
  startingEnemyDefenses: Array<{
    type: DefenseType;
    sectorId: SectorId;
    minDifficulty?: Difficulty;
  }>;
  aiBuildCooldownDelta: number;
  aiTankUnlockDelta: number;
  aiWaveIntervalDelta: number;
  aiIncomeBonus: number;
  multiLaneWaves: boolean;
}

export interface CampaignState {
  missionIndex: MissionIndex;
  missionName: string;
  activePerks: CampaignPerkId[];
  pendingDraftPerks: CampaignPerkId[];
  totalSquadsTrained: number;
  totalHostilesDestroyed: number;
  totalTime: number;
  totalSectorsCaptured: number;
  totalAirstrikesCalled: number;
  totalIonCannonsFired: number;
  campaignComplete: boolean;
}

export type GameMode = 'CAMPAIGN' | 'SKIRMISH';

export interface GameState {
  mode: GameMode;
  tickCount: number;
  speed: GameSpeed;
  previousSpeed: 1 | 2;
  difficulty: Difficulty;
  outcome: MatchOutcome;
  playerHqSectorId: SectorId;
  enemyHqSectorId: SectorId;
  campaign: CampaignState;
  credits: number;
  incomePerTick: number;
  powerUsed: number;
  powerCapacity: number;
  lowPower: boolean;
  buildings: Record<BuildingType, number>;
  buildingQueue: QueueItem[];
  unitQueue: QueueItem[];
  supportCooldowns: Record<SupportPowerType, number>;
  targetingPower: SupportPowerType | null;
  sectors: Partial<Record<SectorId, SectorNode>>;
  sectorOrder: SectorId[];
  squads: Squad[];
  defenses: DefenseEmplacement[];
  selectedSectorId: SectorId;
  hoveredBlueprint: BlueprintId | null;
  activeTab: EvaTab;
  visualEvents: VisualEvent[];
  transmissions: TransmissionEvent[];
  log: LogEntry[];
  criticalAlert: CriticalAlert | null;
  activeBattles: Partial<Record<SectorId, ActiveBattleTracker>>;
  enemyAi: EnemyAiState;
  stats: MatchStats;
  nextId: number;
  insufficientFundsWarnedTick: number;
  lowPowerWarned: boolean;
  firstContactTriggered: boolean;
  firstDefenseBuilt: boolean;
}
