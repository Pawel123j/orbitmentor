const fieldNames: Record<string, string> = {
  onboardingCompleted: "onboarding status",
  profile: "learning path",
  xp: "XP",
  streak: "streak",
  lastQuestCompletionDate: "last quest date",
  completedTasks: "completed tasks",
  rewardedTaskIds: "rewarded tasks",
  completedQuests: "daily quests",
  quizResults: "quiz results",
  exploredPortfolioIdeas: "explored project ideas"
};

/** User-facing summary of what a salvage could not keep. */
export const describeDroppedFields = (dropped: string[]) => {
  if (dropped.includes("all")) {
    return "The damaged copy was unreadable, so progress started fresh. The damaged copy was kept on this device.";
  }
  if (dropped.length === 0) {
    return "All saved progress was recovered and is saved again.";
  }
  const names = dropped.map((key) => fieldNames[key] ?? key).join(", ");
  return `Readable progress was recovered and is saved again. Reset because damaged: ${names}. The damaged copy was kept on this device.`;
};
