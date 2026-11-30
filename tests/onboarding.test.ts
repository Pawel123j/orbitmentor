const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: { getItem: (...args: unknown[]) => mockGetItem(...args), setItem: (...args: unknown[]) => mockSetItem(...args) }
}));

import { defaultOnboardingChoices, getOnboardingDefaults } from "../src/utils/onboarding";

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const empty = {
  onboardingCompleted: false, profile: null, xp: 0, streak: 0,
  lastQuestCompletionDate: null, completedTasks: [], rewardedTaskIds: [],
  completedQuests: [], quizResults: [], exploredPortfolioIdeas: []
};

async function hydrate(raw: string | null) {
  jest.resetModules();
  mockGetItem.mockReset(); mockSetItem.mockReset();
  mockGetItem.mockResolvedValue(raw); mockSetItem.mockResolvedValue(undefined);
  const { useAppStore } = await import("../src/store/useAppStore");
  await settle();
  return useAppStore;
}

test("fresh start offers the existing defaults; unsaved choices are not kept", async () => {
  const store = await hydrate(null);
  expect(store.getState().onboardingCompleted).toBe(false);
  expect(getOnboardingDefaults(store.getState().profile)).toEqual({ goalId: "frontend", level: "beginner", dailyTime: 30 });
  expect(defaultOnboardingChoices).toEqual({ goalId: "frontend", level: "beginner", dailyTime: 30 });
});

test("resuming unfinished onboarding starts from the saved profile choices", async () => {
  const profile = { goalId: "python", level: "intermediate", dailyTime: 60, createdAt: "2026-01-01T00:00:00.000Z" };
  const store = await hydrate(JSON.stringify({ app: "orbitmentor", version: 1, state: { ...empty, profile } }));
  expect(store.getState().onboardingCompleted).toBe(false);
  const choices = getOnboardingDefaults(store.getState().profile);
  expect(choices).toEqual({ goalId: "python", level: "intermediate", dailyTime: 60 });

  // Submitting the resumed form unchanged keeps the saved choices.
  store.getState().completeOnboarding(choices);
  expect(store.getState().profile).toMatchObject({ goalId: "python", level: "intermediate", dailyTime: 60 });
  expect(store.getState().onboardingCompleted).toBe(true);
});
