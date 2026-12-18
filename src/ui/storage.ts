import type { GameState } from '../sim/types';

export interface ServiceRecord {
  campaignsWon: number;
  bestCampaignTime: number | null;
  totalHostilesDestroyed: number;
  skirmishesWon: number;
  missionsWon: number;
  totalSquadsTrained: number;
  totalAirstrikesCalled: number;
  totalIonCannonsFired: number;
  lastUpdatedIso: string | null;
}

const STORAGE_KEY = 'eva_terminal_rts_service_record_v1';

function createDefaultRecord(): ServiceRecord {
  return {
    campaignsWon: 0,
    bestCampaignTime: null,
    totalHostilesDestroyed: 0,
    skirmishesWon: 0,
    missionsWon: 0,
    totalSquadsTrained: 0,
    totalAirstrikesCalled: 0,
    totalIonCannonsFired: 0,
    lastUpdatedIso: null,
  };
}

function asNonNegInt(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
}

export function loadServiceRecord(): ServiceRecord {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultRecord();
    const parsed = JSON.parse(raw) as Partial<ServiceRecord>;
    const bestRaw = parsed.bestCampaignTime;
    const bestCampaignTime =
      typeof bestRaw === 'number' && Number.isFinite(bestRaw) && bestRaw > 0
        ? Math.floor(bestRaw)
        : null;

    return {
      campaignsWon: asNonNegInt(parsed.campaignsWon),
      bestCampaignTime,
      totalHostilesDestroyed: asNonNegInt(parsed.totalHostilesDestroyed),
      skirmishesWon: asNonNegInt(parsed.skirmishesWon),
      missionsWon: asNonNegInt(parsed.missionsWon),
      totalSquadsTrained: asNonNegInt(parsed.totalSquadsTrained),
      totalAirstrikesCalled: asNonNegInt(parsed.totalAirstrikesCalled),
      totalIonCannonsFired: asNonNegInt(parsed.totalIonCannonsFired),
      lastUpdatedIso: typeof parsed.lastUpdatedIso === 'string' ? parsed.lastUpdatedIso : null,
    };
  } catch {
    return createDefaultRecord();
  }
}

export function saveServiceRecord(record: ServiceRecord): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function recordMissionVictory(state: GameState): ServiceRecord {
  const current = loadServiceRecord();
  const next: ServiceRecord = {
    ...current,
    totalHostilesDestroyed: current.totalHostilesDestroyed + state.stats.enemyUnitsDestroyed,
    totalSquadsTrained: current.totalSquadsTrained + state.stats.playerUnitsBuilt,
    totalAirstrikesCalled: current.totalAirstrikesCalled + state.stats.airstrikesCalled,
    totalIonCannonsFired: current.totalIonCannonsFired + state.stats.ionCannonsFired,
    missionsWon: current.missionsWon + 1,
    lastUpdatedIso: new Date().toISOString(),
  };

  if (state.mode === 'SKIRMISH') {
    next.skirmishesWon += 1;
  } else if (state.campaign.campaignComplete) {
    next.campaignsWon += 1;
    const runTime = Math.max(1, Math.floor(state.campaign.totalTime));
    next.bestCampaignTime =
      current.bestCampaignTime === null ? runTime : Math.min(current.bestCampaignTime, runTime);
  }

  saveServiceRecord(next);
  return next;
}
