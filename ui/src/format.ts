/** Numbers, sizes and times for people. */
const whole = new Intl.NumberFormat();
const short = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const plural = new Intl.PluralRules("en");
const ago = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });

export const number = (n: number) => whole.format(n);

/** `1 line`, `1,200 lines`. */
export function count(n: number, one: string, other = `${one}s`) {
  return `${whole.format(n)} ${plural.select(n) === "one" ? one : other}`;
}

export function size(bytes: number) {
  const units = ["bytes", "KB", "MB", "GB"];
  let at = 0;
  for (; bytes >= 1024 && at < units.length - 1; at++) bytes /= 1024;
  return at === 0 ? count(bytes, "byte") : `${short.format(bytes)} ${units[at]}`;
}

/** How long before `now` something was, both in seconds. */
export function since(time: number, now: number) {
  const seconds = Math.max(0, now - time);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return ago.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86_400) return ago.format(-Math.floor(seconds / 3600), "hour");
  if (seconds < 604_800) return ago.format(-Math.floor(seconds / 86_400), "day");
  return ago.format(-Math.floor(seconds / 604_800), "week");
}
