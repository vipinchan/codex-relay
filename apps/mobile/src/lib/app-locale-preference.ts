/** Prefer the platform's chosen app language to the JS engine's locale fallback. */
export function resolvePreferredLocale(
  preferred: unknown,
  nativeLocale: unknown,
  intlLocale: unknown,
): string {
  const candidates = [...(Array.isArray(preferred) ? preferred : []), nativeLocale, intlLocale];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const tag = candidate.trim().replace(/_/g, "-");
    if (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(tag)) return tag;
  }
  return "zh-CN";
}
