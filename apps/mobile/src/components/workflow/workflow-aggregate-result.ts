type AggregateTaskResult = {
  key: string;
  attemptId: string;
  resultDigest: string;
  result: string | null;
  artifacts: { path: string; size: number; sha256: string }[];
};
const validDigest = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
function isTask(value: unknown): value is AggregateTaskResult {
  return (
    record(value) &&
    typeof value.key === "string" &&
    !!value.key &&
    typeof value.attemptId === "string" &&
    !!value.attemptId &&
    validDigest(value.resultDigest) &&
    (value.result === null || typeof value.result === "string") &&
    Array.isArray(value.artifacts) &&
    value.artifacts.every(
      (a) =>
        record(a) &&
        typeof a.path === "string" &&
        !!a.path &&
        typeof a.size === "number" &&
        Number.isSafeInteger(a.size) &&
        a.size >= 0 &&
        validDigest(a.sha256),
    )
  );
}
// Presentation only; approval continues to use the original server-owned result digest.
export function parseWorkflowAggregateResult(text: string): AggregateTaskResult[] | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value) || !value.length || !value.every(isTask)) return null;
    if (new Set(value.map((x) => x.key.toLowerCase())).size !== value.length) return null;
    return value;
  } catch {
    return null;
  }
}
