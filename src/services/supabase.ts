import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { Difficulty, GameMode } from '../sim/types';

export interface AuthProfile {
  userId: string;
  email: string;
  callsign: string;
}

export interface LeaderboardEntry {
  id: string;
  user_id: string;
  callsign: string;
  mode: GameMode;
  map_name: string;
  difficulty: Difficulty;
  clear_time_seconds: number;
  hostiles_destroyed: number;
  created_at: string;
}

export interface SubmitScorePayload {
  mode: GameMode;
  mapName: string;
  difficulty: Difficulty;
  clearTimeSeconds: number;
  hostilesDestroyed: number;
  callsign?: string;
}

const CALLSIGN_STORAGE_KEY = 'eva_terminal_rts_callsign_v1';
const LEADERBOARD_TABLE = 'eva_leaderboard_scores';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function sanitizeCallsign(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_\-\s]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 20);
  return cleaned;
}

export function getSavedCallsign(): string {
  try {
    return window.localStorage.getItem(CALLSIGN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCallsignLocally(callsign: string): void {
  const clean = sanitizeCallsign(callsign);
  if (clean.length < 2) return;
  try {
    window.localStorage.setItem(CALLSIGN_STORAGE_KEY, clean);
  } catch {
    // Ignore private-mode storage restrictions
  }
}

function deriveCallsignFromUser(user: User): string {
  const metaRaw =
    typeof user.user_metadata?.callsign === 'string' ? user.user_metadata.callsign : '';
  const fromMeta = sanitizeCallsign(metaRaw);
  if (fromMeta.length >= 2) {
    saveCallsignLocally(fromMeta);
    return fromMeta;
  }

  const saved = sanitizeCallsign(getSavedCallsign());
  if (saved.length >= 2) return saved;

  const emailPrefix = sanitizeCallsign((user.email ?? 'CMD').split('@')[0] ?? 'CMD');
  if (emailPrefix.length >= 2) return emailPrefix;
  return 'CMD-01';
}

function userToProfile(user: User | null): AuthProfile | null {
  if (!user) return null;
  return {
    userId: user.id,
    email: user.email ?? '',
    callsign: deriveCallsignFromUser(user),
  };
}

export async function getCurrentProfile(): Promise<AuthProfile | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) return null;
    return userToProfile(data.session.user);
  } catch {
    return null;
  }
}

export function onAuthStateChanged(callback: (profile: AuthProfile | null) => void): () => void {
  if (!supabase) return () => undefined;
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(userToProfile(session?.user ?? null));
  });
  return () => data.subscription.unsubscribe();
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ ok: boolean; profile?: AuthProfile; error?: string }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase uplink is not configured in this build.' };
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  const profile = userToProfile(data.user);
  if (!profile) {
    return { ok: false, error: 'Authentication succeeded but session was not established.' };
  }
  return { ok: true, profile };
}

export async function signUpWithEmail(
  email: string,
  password: string,
  rawCallsign: string
): Promise<{
  ok: boolean;
  profile?: AuthProfile;
  needsEmailConfirmation?: boolean;
  error?: string;
}> {
  if (!supabase) {
    return { ok: false, error: 'Supabase uplink is not configured in this build.' };
  }
  const callsign = sanitizeCallsign(rawCallsign);
  if (callsign.length < 2 || callsign.length > 20) {
    return {
      ok: false,
      error: 'Callsign must be 2–20 characters (letters, numbers, hyphen, underscore).',
    };
  }

  saveCallsignLocally(callsign);

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { callsign },
    },
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  if (data.session?.user) {
    const profile = userToProfile(data.session.user);
    return { ok: true, profile: profile ?? undefined };
  }

  return {
    ok: true,
    needsEmailConfirmation: true,
  };
}

export async function signOutUplink(): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.auth.signOut();
  } catch {
    // Ignore network failures on sign-out
  }
}

export async function fetchGlobalLeaderboard(
  mode: GameMode,
  difficulty: Difficulty,
  limit = 25
): Promise<{ ok: boolean; entries: LeaderboardEntry[]; error?: string }> {
  if (!supabase) {
    return {
      ok: false,
      entries: [],
      error: 'Global leaderboard offline: Supabase environment variables not configured.',
    };
  }

  const { data, error } = await supabase
    .from(LEADERBOARD_TABLE)
    .select('id, user_id, callsign, mode, map_name, difficulty, clear_time_seconds, hostiles_destroyed, created_at')
    .eq('mode', mode)
    .eq('difficulty', difficulty)
    .order('clear_time_seconds', { ascending: true })
    .order('hostiles_destroyed', { ascending: false })
    .limit(limit);

  if (error) {
    return { ok: false, entries: [], error: error.message };
  }

  return {
    ok: true,
    entries: (data ?? []) as LeaderboardEntry[],
  };
}

export async function submitLeaderboardScore(
  payload: SubmitScorePayload
): Promise<{ ok: boolean; entry?: LeaderboardEntry; error?: string }> {
  if (!supabase) {
    return { ok: false, error: 'Global leaderboard offline: Supabase not configured.' };
  }

  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) {
    return { ok: false, error: 'Sign in required to post scores to the Global Leaderboard.' };
  }

  const profile = userToProfile(userData.user);
  const callsign = sanitizeCallsign(payload.callsign || profile?.callsign || 'CMD-01');
  if (callsign.length < 2 || callsign.length > 20) {
    return { ok: false, error: 'Invalid callsign (must be 2–20 characters).' };
  }

  const clearTimeSeconds = Math.max(1, Math.floor(payload.clearTimeSeconds));
  const hostilesDestroyed = Math.max(0, Math.floor(payload.hostilesDestroyed));
  const mapName = payload.mapName.trim().slice(0, 80) || 'UNKNOWN SECTOR';

  const { data, error } = await supabase
    .from(LEADERBOARD_TABLE)
    .insert({
      user_id: userData.user.id,
      callsign,
      mode: payload.mode,
      map_name: mapName,
      difficulty: payload.difficulty,
      clear_time_seconds: clearTimeSeconds,
      hostiles_destroyed: hostilesDestroyed,
    })
    .select('id, user_id, callsign, mode, map_name, difficulty, clear_time_seconds, hostiles_destroyed, created_at')
    .single();

  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    entry: data as LeaderboardEntry,
  };
}
