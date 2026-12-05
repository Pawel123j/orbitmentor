import type { DailyTime, GoalId, Level, UserProfile } from "../types";

export type OnboardingChoices = { goalId: GoalId; level: Level; dailyTime: DailyTime };

export const defaultOnboardingChoices: OnboardingChoices = { goalId: "frontend", level: "beginner", dailyTime: 30 };

/**
 * Initial onboarding form values. A saved profile (for example from a restored
 * backup that has not finished onboarding) is offered again instead of being
 * replaced by defaults. Choices that were never submitted are not stored.
 */
export const getOnboardingDefaults = (profile: UserProfile | null): OnboardingChoices =>
  profile
    ? { goalId: profile.goalId, level: profile.level, dailyTime: profile.dailyTime }
    : defaultOnboardingChoices;
