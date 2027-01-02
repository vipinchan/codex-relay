import { expect, it } from "vitest";
import { formatRateLimitRemaining } from "./rate-limits";

it("shows the local calendar date and time of a weekly quota reset", () => {
  const reset = new Date(2027, 0, 7, 9, 11);
  const formatted = formatRateLimitRemaining({
    usedPercent: 36,
    remainingPercent: 64,
    windowDurationMins: 10080,
    resetsAt: reset.getTime() / 1000,
  });
  expect(formatted).toBe(
    "64% until " +
      reset.toLocaleString([], {
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
  );
});
