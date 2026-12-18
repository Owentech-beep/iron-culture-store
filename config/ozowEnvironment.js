export function assertOzowEnvironment({ mode, nodeEnv }) {
  const allowed =
    (mode === "live" && nodeEnv === "production") ||
    (mode === "staging" && ["development", "test"].includes(nodeEnv));

  if (!allowed) {
    throw new Error(
      "Ozow live configuration requires production; " +
      "Ozow staging configuration requires development or test.",
    );
  }
}