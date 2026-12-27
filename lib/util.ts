export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371, rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Minutes after midnight in India (IST). Vercel servers run in UTC, so we convert on purpose. */
export function istMinutes(now: Date = new Date()): number {
  const override = process.env.FAKE_NOW_IST_MIN; // used by tests only
  if (override) return Number(override);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")!.value) % 24;
  const m = Number(parts.find((p) => p.type === "minute")!.value);
  return h * 60 + m;
}

/** If the dataset has an explicit is_open flag, that decides. Otherwise use opening hours (IST),
 *  which also work for hours that cross midnight (18:00-02:00). */
export function isOpenNow(r: { is_open: boolean | null; open_min: number | null; close_min: number | null }, now = new Date()): boolean {
  if (r.is_open != null) return r.is_open;
  if (r.open_min != null && r.close_min != null) {
    const t = istMinutes(now);
    if (r.open_min === r.close_min) return true;
    return r.open_min < r.close_min ? t >= r.open_min && t < r.close_min : t >= r.open_min || t < r.close_min;
  }
  return true; // the dataset says nothing, so assume open
}

export const MIN_PER_KM = Number(process.env.ETA_MIN_PER_KM ?? 4);
export function travelMin(km: number): number {
  return Math.max(3, Math.round(km * MIN_PER_KM));
}

export function money(n: number): string {
  return `₹${n}`;
}
