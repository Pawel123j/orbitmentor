const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: { getItem: (...args: unknown[]) => mockGetItem(...args), setItem: (...args: unknown[]) => mockSetItem(...args) }
}));

import { roadmaps } from "../src/data/roadmaps";
import type { GoalId } from "../src/types";
import { getCompletedTaskCount, getModuleProgress, getNextIncompleteTask, getRoadmapProgress } from "../src/utils/progress";
import { getDailyQuests } from "../src/utils/questGenerator";
import { describeDroppedFields } from "../src/utils/recovery";

const empty = {
  onboardingCompleted: false, profile: null, xp: 0, streak: 0,
  lastQuestCompletionDate: null, completedTasks: [], rewardedTaskIds: [],
  completedQuests: [], quizResults: [], exploredPortfolioIdeas: []
};
const profile = { goalId: "python", level: "beginner", dailyTime: 30, createdAt: "2026-01-01T00:00:00.000Z" };
const quiz = { id: "python-1", goalId: "python", score: 4, total: 5, xpEarned: 120, completedAt: "2026-01-02T00:00:00.000Z" };
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

async function load(raw: string | null | Error) {
  jest.resetModules();
  mockGetItem.mockReset(); mockSetItem.mockReset();
  mockSetItem.mockResolvedValue(undefined);
  if (raw instanceof Error) mockGetItem.mockRejectedValue(raw);
  else mockGetItem.mockResolvedValue(raw);
  const api = await import("../src/store/useAppStore");
  await settle();
  return api;
}
const savedMain = () => mockSetItem.mock.calls.filter(([key]) => key === "orbitmentor-store");
const savedDamaged = () => mockSetItem.mock.calls.filter(([key]) => String(key).startsWith("orbitmentor-store.damaged-"));

describe("empty local data", () => {
  test.each([null, ""])("%p starts a clean onboarding that is saved normally", async (raw) => {
    const api = await load(raw);
    const store = api.useAppStore;
    expect(store.getState()).toMatchObject({ ...empty, hasHydrated: true, storageError: null, storageIssue: null });
    store.getState().completeOnboarding({ goalId: "data", level: "intermediate", dailyTime: 60 });
    await settle();
    expect(JSON.parse(savedMain().at(-1)![1]).state).toMatchObject({ onboardingCompleted: true, profile: { goalId: "data" } });
  });

  test("an empty roadmap state never breaks progress, quests or the next task", () => {
    for (const goalId of Object.keys(roadmaps) as GoalId[]) {
      expect(getRoadmapProgress(goalId, [])).toBe(0);
      expect(getCompletedTaskCount(goalId, [])).toBe(0);
      expect(getNextIncompleteTask(goalId, [])).toBeDefined();
      expect(getDailyQuests(goalId, 15, [], "2026-01-01", []).length).toBeGreaterThan(0);
    }
  });
});

describe("damaged local data", () => {
  test.each(["null", "[]", "42", "\"text\"", "{\"app\":\"orbitmentor\"}", "{invalid"])(
    "%s is reported as damaged and never overwritten by normal use", async (raw) => {
      const api = await load(raw);
      const store = api.useAppStore;
      expect(store.getState()).toMatchObject({ hasHydrated: true, storageIssue: "damaged" });
      expect(store.getState().storageError).toMatch(/stored copy is unchanged/);
      expect(api.getDamagedCopy()).toBe(raw);
      store.getState().completeOnboarding({ goalId: "python", level: "beginner", dailyTime: 15 });
      store.getState().toggleTaskCompletion("task");
      await settle();
      expect(mockSetItem).not.toHaveBeenCalled();
    }
  );

  test("unreadable storage is not offered as damaged data to repair", async () => {
    const api = await load(new Error("storage unavailable"));
    expect(api.useAppStore.getState().storageIssue).toBe("unreadable");
    expect(api.getDamagedCopy()).toBeNull();
    await expect(api.recoverDamagedProgress("salvage")).rejects.toThrow(/not damaged/);
    expect(mockSetItem).not.toHaveBeenCalled();
  });

  test("salvage keeps valid fields, drops bad ones, keeps the damaged copy first and saves again", async () => {
    const raw = JSON.stringify({ app: "orbitmentor", version: 1, state: {
      ...empty, onboardingCompleted: true, profile, xp: -10, streak: 3,
      lastQuestCompletionDate: "2026-01-02",
      completedTasks: ["python-functions", 7, "python-functions"], rewardedTaskIds: ["python-functions"],
      completedQuests: "broken", quizResults: [quiz, { ...quiz, total: 0 }], exploredPortfolioIdeas: ["idea"]
    } });
    const api = await load(raw);
    const dropped = await api.recoverDamagedProgress("salvage");
    expect(dropped.sort()).toEqual(["completedQuests", "completedTasks", "quizResults", "xp"]);
    const store = api.useAppStore;
    expect(store.getState()).toMatchObject({
      onboardingCompleted: true, profile, xp: 0, streak: 3, lastQuestCompletionDate: "2026-01-02",
      completedTasks: ["python-functions"], completedQuests: [], quizResults: [quiz],
      exploredPortfolioIdeas: ["idea"], storageIssue: null, storageError: null
    });
    // Damaged text is written before the main key is replaced.
    expect(mockSetItem.mock.calls[0][0]).toMatch(/^orbitmentor-store\.damaged-/);
    expect(mockSetItem.mock.calls[0][1]).toBe(raw);
    expect(mockSetItem.mock.calls[1][0]).toBe("orbitmentor-store");
    expect(api.getDamagedCopy()).toBeNull();

    store.getState().toggleTaskCompletion("python-data-types", 20);
    await settle();
    const saved = savedMain().at(-1)![1];
    expect(JSON.parse(saved).state).toMatchObject({ xp: 20, completedTasks: ["python-functions", "python-data-types"] });

    const restarted = await load(saved);
    expect(restarted.useAppStore.getState()).toMatchObject({ storageIssue: null, xp: 20, profile });
  });

  test("a finished onboarding without a valid profile goes back to onboarding", async () => {
    const api = await load(JSON.stringify({ ...empty, onboardingCompleted: true, profile: { ...profile, goalId: "cobol" }, xp: 40 }));
    const dropped = await api.recoverDamagedProgress("salvage");
    expect(dropped.sort()).toEqual(["onboardingCompleted", "profile"]);
    expect(api.useAppStore.getState()).toMatchObject({ onboardingCompleted: false, profile: null, xp: 40 });
  });

  test("text that is not progress at all recovers to a clean start", async () => {
    const api = await load("{invalid");
    expect(await api.recoverDamagedProgress("salvage")).toEqual(["all"]);
    expect(api.useAppStore.getState()).toMatchObject({ ...empty, storageIssue: null });
    expect(savedDamaged().map(([, value]) => value)).toEqual(["{invalid"]);
    expect(JSON.parse(savedMain().at(-1)![1]).state).toEqual(empty);
  });

  test("start fresh keeps this session's onboarding and the damaged copy", async () => {
    const api = await load(JSON.stringify({ ...empty, xp: "a lot" }));
    const store = api.useAppStore;
    store.getState().completeOnboarding({ goalId: "backend", level: "beginner", dailyTime: 15 });
    expect(await api.recoverDamagedProgress("fresh")).toEqual([]);
    expect(savedDamaged()).toHaveLength(1);
    expect(JSON.parse(savedMain().at(-1)![1]).state).toMatchObject({ onboardingCompleted: true, profile: { goalId: "backend" }, xp: 0 });
  });

  test("a failed repair changes nothing and can be retried", async () => {
    const api = await load("{invalid");
    mockSetItem.mockRejectedValueOnce(new Error("disk full"));
    await expect(api.recoverDamagedProgress("fresh")).rejects.toThrow("disk full");
    expect(api.useAppStore.getState()).toMatchObject({ storageIssue: "damaged", isRestoring: false });
    expect(savedMain()).toHaveLength(0);
    expect(api.getDamagedCopy()).toBe("{invalid");
    await api.recoverDamagedProgress("fresh");
    expect(api.useAppStore.getState().storageIssue).toBeNull();
  });

  test("restoring a backup over damaged data keeps the damaged copy", async () => {
    const api = await load("{invalid");
    await api.importProgress(JSON.stringify({ ...empty, xp: 55 }));
    expect(savedDamaged().map(([, value]) => value)).toEqual(["{invalid"]);
    expect(api.useAppStore.getState()).toMatchObject({ xp: 55, storageIssue: null, storageError: null });
    await expect(api.recoverDamagedProgress("fresh")).rejects.toThrow(/not damaged/);
  });

  test("valid data never reports damage and cannot be 'repaired'", async () => {
    const api = await load(JSON.stringify({ ...empty, xp: 5 }));
    await expect(api.recoverDamagedProgress("salvage")).rejects.toThrow(/not damaged/);
    expect(mockSetItem).not.toHaveBeenCalled();
  });
});

describe("salvageProgress", () => {
  test("rejects other apps and unsupported versions", async () => {
    const { salvageProgress } = await load(null);
    expect(salvageProgress(JSON.stringify({ app: "other", version: 1, state: empty }))).toBeNull();
    expect(salvageProgress(JSON.stringify({ app: "orbitmentor", version: 2, state: empty }))).toBeNull();
    expect(salvageProgress(JSON.stringify({ app: "orbitmentor", version: 1, state: [] }))).toBeNull();
    expect(salvageProgress("x".repeat(2_000_001))).toBeNull();
  });

  test("an unusable quest date is cleared and a valid copy is kept as is", async () => {
    const { salvageProgress } = await load(null);
    expect(salvageProgress(JSON.stringify({ ...empty, streak: 2, lastQuestCompletionDate: "yesterday" })))
      .toEqual({ state: { ...empty, streak: 2 }, dropped: ["lastQuestCompletionDate"] });
    expect(salvageProgress(JSON.stringify({ ...empty, xp: 9 }))).toEqual({ state: { ...empty, xp: 9 }, dropped: [] });
  });
});

describe("leftover ids from other paths or old versions", () => {
  test("unknown task ids are ignored and progress never exceeds 100%", () => {
    const all = roadmaps.python.flatMap((module) => module.tasks.map((task) => task.id));
    const noisy = [...all, "removed-task", "frontend-html", "removed-task"];
    expect(getRoadmapProgress("python", noisy)).toBe(100);
    expect(getCompletedTaskCount("python", noisy)).toBe(all.length);
    expect(getNextIncompleteTask("python", noisy)).toBeUndefined();
    expect(getDailyQuests("python", 30, noisy, "2026-01-01", [])).toEqual([]);
    for (const module of roadmaps.python) expect(getModuleProgress(module, noisy)).toBe(100);
  });
});

test("recovery messages name what was reset", () => {
  expect(describeDroppedFields([])).toMatch(/All saved progress was recovered/);
  expect(describeDroppedFields(["all"])).toMatch(/started fresh/);
  expect(describeDroppedFields(["xp", "quizResults"])).toMatch(/XP, quiz results/);
});
