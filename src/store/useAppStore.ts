import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { z } from "zod";
import type { DailyQuest, QuizResult, UserProfile } from "../types";
import { getLocalDateKey, getNextStreak } from "../utils/date";

const STORAGE_KEY = "orbitmentor-store";
/** Damaged copies are kept under their own key before anything replaces them. */
export const DAMAGED_KEY_PREFIX = "orbitmentor-store.damaged-";

/**
 * `unreadable`: storage itself failed (retry after restart may work).
 * `damaged`: the stored text was read but is not valid progress. Restarting
 * cannot fix it, so the backup screen offers explicit recovery.
 */
export type StorageIssue = "unreadable" | "damaged" | null;

type AppState = {
  hasHydrated: boolean;
  isRestoring: boolean;
  storageError: string | null;
  storageIssue: StorageIssue;
  onboardingCompleted: boolean;
  profile: UserProfile | null;
  xp: number;
  streak: number;
  lastQuestCompletionDate: string | null;
  completedTasks: string[];
  rewardedTaskIds: string[];
  completedQuests: string[];
  quizResults: QuizResult[];
  exploredPortfolioIdeas: string[];
  setHasHydrated: (hasHydrated: boolean) => void;
  completeOnboarding: (profile: Omit<UserProfile, "createdAt">) => void;
  toggleTaskCompletion: (taskId: string, xpReward?: number) => void;
  completeQuest: (quest: DailyQuest) => void;
  recordQuizResult: (result: Omit<QuizResult, "id" | "completedAt">) => void;
  markPortfolioExplored: (ideaId: string) => void;
  resetProgress: () => void;
  resetApp: () => void;
};

type PersistedAppState = Pick<
  AppState,
  | "onboardingCompleted"
  | "profile"
  | "xp"
  | "streak"
  | "lastQuestCompletionDate"
  | "completedTasks"
  | "rewardedTaskIds"
  | "completedQuests"
  | "quizResults"
  | "exploredPortfolioIdeas"
>;

const goalId = z.enum(["frontend", "backend", "mobile", "python", "cybersecurity", "data"]);
// These lists are sets in the store (addUnique). A repeated id in a stored or
// pasted copy is kept once, at its first position, so it cannot be counted twice.
const idSet = z.array(z.string()).transform((ids) => [...new Set(ids)]);
const profileSchema = z.object({
  goalId, level: z.enum(["beginner", "intermediate"]),
  dailyTime: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  createdAt: z.string()
});
const quizResultSchema = z.object({
  id: z.string(), goalId, score: z.number().int().nonnegative(),
  total: z.number().int().positive(), xpEarned: z.number().int().nonnegative(),
  completedAt: z.string()
});
export const persistedSchema = z.object({
  onboardingCompleted: z.boolean(),
  profile: profileSchema.nullable(),
  xp: z.number().int().nonnegative(),
  streak: z.number().int().nonnegative(),
  lastQuestCompletionDate: z.string().nullable(),
  completedTasks: idSet,
  rewardedTaskIds: idSet,
  completedQuests: idSet,
  quizResults: z.array(quizResultSchema),
  exploredPortfolioIdeas: idSet
}).refine((state) => !state.onboardingCompleted || state.profile !== null);

const addUnique = (items: string[], value: string) =>
  items.includes(value) ? items : [...items, value];

const removeItem = (items: string[], value: string) => items.filter((item) => item !== value);

const initialProgress = {
  xp: 0,
  streak: 0,
  lastQuestCompletionDate: null,
  completedTasks: [],
  rewardedTaskIds: [],
  completedQuests: [],
  quizResults: [],
  exploredPortfolioIdeas: []
};

const selectPersistedState = (state: AppState): PersistedAppState => ({
  onboardingCompleted: state.onboardingCompleted,
  profile: state.profile,
  xp: state.xp,
  streak: state.streak,
  lastQuestCompletionDate: state.lastQuestCompletionDate,
  completedTasks: state.completedTasks,
  rewardedTaskIds: state.rewardedTaskIds,
  completedQuests: state.completedQuests,
  quizResults: state.quizResults,
  exploredPortfolioIdeas: state.exploredPortfolioIdeas
});

export const useAppStore = create<AppState>((set, get) => {
  // Import commits to storage before exposing its snapshot. No progress action
  // may queue a snapshot of the old state while that transaction is in flight.
  const updateProgress = (
    update: Partial<PersistedAppState> | ((state: AppState) => Partial<PersistedAppState>)
  ) => {
    if (!get().hasHydrated || get().isRestoring) return;
    set(update);
  };
  return {
    hasHydrated: false,
    isRestoring: false,
    storageError: null,
    storageIssue: null,
    onboardingCompleted: false,
    profile: null,
    ...initialProgress,
    setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    completeOnboarding: (profile) =>
      updateProgress({
        profile: {
          ...profile,
          createdAt: new Date().toISOString()
        },
        onboardingCompleted: true
      }),
    toggleTaskCompletion: (taskId, xpReward = 15) => {
      const state = get();
      const isCompleted = state.completedTasks.includes(taskId);

      if (isCompleted) {
        updateProgress({
          completedTasks: removeItem(state.completedTasks, taskId)
        });
        return;
      }

      const alreadyRewarded = state.rewardedTaskIds.includes(taskId);

      updateProgress({
        completedTasks: addUnique(state.completedTasks, taskId),
        rewardedTaskIds: addUnique(state.rewardedTaskIds, taskId),
        xp: alreadyRewarded ? state.xp : state.xp + xpReward
      });
    },
    completeQuest: (quest) => {
      const state = get();

      if (state.completedQuests.includes(quest.id)) {
        return;
      }

      const todayKey = getLocalDateKey();

      updateProgress({
        completedQuests: addUnique(state.completedQuests, quest.id),
        completedTasks: addUnique(state.completedTasks, quest.taskId),
        rewardedTaskIds: addUnique(state.rewardedTaskIds, quest.taskId),
        xp: state.xp + quest.xp,
        streak: getNextStreak(state.lastQuestCompletionDate, todayKey, state.streak),
        lastQuestCompletionDate: todayKey
      });
    },
    recordQuizResult: (result) =>
      updateProgress((state) => ({
        quizResults: [
          ...state.quizResults,
          {
            ...result,
            id: `${result.goalId}-${Date.now()}`,
            completedAt: new Date().toISOString()
          }
        ],
        xp: state.xp + result.xpEarned
      })),
    markPortfolioExplored: (ideaId) =>
      updateProgress((state) => ({
        exploredPortfolioIdeas: addUnique(state.exploredPortfolioIdeas, ideaId)
      })),
    resetProgress: () => updateProgress({ ...initialProgress }),
    resetApp: () =>
      updateProgress({
        onboardingCompleted: false,
        profile: null,
        ...initialProgress
      })
  };
});

let persistenceEnabled = false;
let writes: Promise<void> = Promise.resolve();

useAppStore.subscribe((state, previous) => {
  if (!persistenceEnabled || !state.hasHydrated) {
    return;
  }
  const snapshot = encodeProgress(state);
  if (snapshot === encodeProgress(previous)) return;
  // Ordered writes prevent a slower old snapshot replacing newer progress.
  writes = writes.then(async () => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, snapshot);
      useAppStore.setState({ storageError: null });
    } catch {
      useAppStore.setState({ storageError: "Progress could not be saved. Keep this session open and try another action when storage is available." });
    }
  });
});

/** Raw text of a damaged stored copy, kept in memory until the user recovers. */
let damagedRaw: string | null = null;

export const DAMAGED_MESSAGE =
  "Saved progress is damaged and could not be loaded. The stored copy is unchanged. Changes in this session will not be saved until you repair it in Backup and restore.";
const UNREADABLE_MESSAGE =
  "Saved progress could not be loaded. The stored copy is unchanged. Changes in this session will not be saved; restart the app to retry.";

void (async () => {
  let storedState: string | null;
  try {
    storedState = await AsyncStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage failed, not the data: do not write anything, a restart may work.
    useAppStore.setState({ hasHydrated: true, storageIssue: "unreadable", storageError: UNREADABLE_MESSAGE });
    return;
  }
  try {
    // An empty stored value means "nothing saved yet", the same as no key.
    const restored = storedState ? decodeProgress(storedState) : {};
    // Zod strips unknown keys: stored data cannot replace store actions.
    useAppStore.setState({ ...restored, hasHydrated: true });
    persistenceEnabled = true;
  } catch {
    // Keep the original stored bytes. In particular, do not write default
    // progress over a corrupt payload. Only an explicit recovery replaces it.
    damagedRaw = storedState;
    useAppStore.setState({ hasHydrated: true, storageIssue: "damaged", storageError: DAMAGED_MESSAGE });
  }
})();


/** Version 1 wraps the original unversioned payload without changing progress. */
export function decodeProgress(raw: string): PersistedAppState {
  if (raw.length > 2_000_000) throw new Error("Backup is too large (maximum 2 MB).");
  const value: unknown = JSON.parse(raw);
  if (typeof value !== "object" || value === null) throw new Error("Invalid backup.");
  if ("version" in value || "app" in value) {
    const envelope = z.object({ app: z.literal("orbitmentor"), version: z.literal(1), state: persistedSchema }).parse(value);
    return envelope.state;
  }
  return persistedSchema.parse(value);
}

function encodeProgress(state: AppState): string {
  return JSON.stringify({ app: "orbitmentor", version: 1, state: selectPersistedState(state) });
}

export function exportProgress(): string {
  return encodeProgress(useAppStore.getState());
}

/** Parse before writing. Commit storage before replacing the visible progress. */
export async function importProgress(raw: string): Promise<void> {
  if (!useAppStore.getState().hasHydrated) throw new Error("Progress is still loading.");
  if (useAppStore.getState().isRestoring) throw new Error("A restore is already in progress.");
  const restored = decodeProgress(raw);
  await commitReplacement(restored);
}

/**
 * Write `next` as the saved progress and show it. If the current stored copy
 * is damaged, it is first saved under its own key, so no recovery path can
 * destroy the only copy of the user's data.
 */
async function commitReplacement(next: PersistedAppState): Promise<void> {
  const snapshot = JSON.stringify({ app: "orbitmentor", version: 1, state: next });
  // Acquire synchronously, including while previous ordinary writes finish.
  useAppStore.setState({ isRestoring: true });
  const operation = writes.then(async () => {
    try {
      if (damagedRaw !== null) {
        await AsyncStorage.setItem(`${DAMAGED_KEY_PREFIX}${new Date().toISOString()}`, damagedRaw);
      }
      await AsyncStorage.setItem(STORAGE_KEY, snapshot);
      damagedRaw = null;
      persistenceEnabled = false;
      useAppStore.setState({ ...next, hasHydrated: true, storageError: null, storageIssue: null });
      persistenceEnabled = true;
    } finally {
      useAppStore.setState({ isRestoring: false });
    }
  });
  writes = operation.catch(() => undefined);
  await operation;
}

/** The damaged stored text, so the user can copy it before recovering. */
export function getDamagedCopy(): string | null {
  return damagedRaw;
}

export type RecoveryMode = "salvage" | "fresh";

/**
 * Repair damaged saved progress. `salvage` keeps every field that is still
 * valid; `fresh` keeps only what was done in this session (for example a new
 * onboarding). In both cases the damaged text is kept under DAMAGED_KEY_PREFIX.
 * Returns the names of fields that could not be recovered.
 */
export async function recoverDamagedProgress(mode: RecoveryMode): Promise<string[]> {
  const state = useAppStore.getState();
  if (!state.hasHydrated) throw new Error("Progress is still loading.");
  if (state.isRestoring) throw new Error("A restore is already in progress.");
  if (state.storageIssue !== "damaged" || damagedRaw === null) throw new Error("Saved progress is not damaged.");
  if (mode === "fresh") {
    await commitReplacement(selectPersistedState(state));
    return [];
  }
  const salvaged = salvageProgress(damagedRaw);
  const next = salvaged?.state ?? persistedSchema.parse({ onboardingCompleted: false, profile: null, ...initialProgress });
  await commitReplacement(next);
  return salvaged?.dropped ?? ["all"];
}

const dateKey = /^\d{4}-\d{2}-\d{2}$/;
const nonNegativeInt = z.number().int().nonnegative();

/**
 * Best-effort read of a damaged copy: each field is checked on its own and an
 * invalid one falls back to its empty value; invalid list items are dropped.
 * Returns null when the text is not JSON or is not OrbitMentor progress.
 */
export function salvageProgress(raw: string): { state: PersistedAppState; dropped: string[] } | null {
  if (raw.length > 2_000_000) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  let source = value as Record<string, unknown>;
  if ("version" in source || "app" in source) {
    if (source.app !== "orbitmentor" || source.version !== 1) return null;
    if (typeof source.state !== "object" || source.state === null || Array.isArray(source.state)) return null;
    source = source.state as Record<string, unknown>;
  }
  const dropped: string[] = [];
  const pick = <T>(key: string, schema: z.ZodType<T>, fallback: T): T => {
    const result = schema.safeParse(source[key]);
    if (result.success) return result.data;
    dropped.push(key);
    return fallback;
  };
  const list = <T>(key: string, item: z.ZodType<T>): T[] => {
    const items = source[key];
    if (!Array.isArray(items)) { dropped.push(key); return []; }
    const kept = items.flatMap((entry) => { const r = item.safeParse(entry); return r.success ? [r.data] : []; });
    if (kept.length !== items.length) dropped.push(key);
    return kept;
  };
  const ids = (key: string) => [...new Set(list(key, z.string()))];
  const profile = pick("profile", profileSchema.nullable(), null);
  let onboardingCompleted = pick("onboardingCompleted", z.boolean(), false);
  if (onboardingCompleted && profile === null) {
    onboardingCompleted = false;
    if (!dropped.includes("onboardingCompleted")) dropped.push("onboardingCompleted");
  }
  const state = persistedSchema.parse({
    onboardingCompleted,
    profile,
    xp: pick("xp", nonNegativeInt, 0),
    streak: pick("streak", nonNegativeInt, 0),
    lastQuestCompletionDate: pick("lastQuestCompletionDate", z.string().regex(dateKey).nullable(), null),
    completedTasks: ids("completedTasks"),
    rewardedTaskIds: ids("rewardedTaskIds"),
    completedQuests: ids("completedQuests"),
    quizResults: list("quizResults", quizResultSchema),
    exploredPortfolioIdeas: ids("exploredPortfolioIdeas")
  });
  return { state, dropped };
}
