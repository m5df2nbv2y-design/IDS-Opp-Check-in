const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const longDate = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Date-times are shown in IDS's own time zone, with MST/MDT. Date-only values
 * (formatDate) stay in UTC: a plain date moved into Mountain Time reads as the day before.
 */
const shortDateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Denver",
  timeZoneName: "short",
});

export function formatAmount(amount: number): string {
  return currency.format(amount);
}

export function formatCompactAmount(amount: number): string {
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `$${Math.round(amount / 1_000)}K`;
  return currency.format(amount);
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  return longDate.format(new Date(date));
}

const longDateMountain = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Denver",
});

/** The Mountain Time calendar day of a moment (launched, completed, modified). Plain dates use formatDate. */
export function formatDay(date: Date | string | null | undefined): string {
  if (!date) return "—";
  return longDateMountain.format(new Date(date));
}

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  return shortDateTime.format(new Date(date));
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

/** "12 Feb 2027" — compact, unambiguous for a recipient on a phone. */
export function formatShortDate(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(`${value}T00:00:00.000Z`) : value;
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Executive reporting format: exact below a million ("$850,000"), abbreviated
 * above it ("$1.2M", "$8.7M"). Trailing ".0" is dropped — "$1M", not "$1.0M".
 */
export function formatReportAmount(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) {
    const millions = (amount / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return `$${millions}M`;
  }
  return currency.format(amount);
}

/** A length of time as a person would say it: "42 sec", "3 min", "2 h 10 min", "1.5 days". */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  const minutes = Math.round(ms / 60_000);
  if (ms < 60_000) return `${Math.round(ms / 1000)} sec`;
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.round((ms / 86_400_000) * 10) / 10;
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** A change in dollars with its sign: "+$1.2M", "−$300K", "$0". */
export function signedAmount(change: number): string {
  if (change === 0) return "$0";
  return `${change > 0 ? "+" : "−"}${formatCompactAmount(Math.abs(change))}`;
}

/** A percent change with its sign, one decimal under 10%: "+50%", "−4.2%". "—" when there was no base. */
export function signedPercent(change: number | null): string {
  if (change === null) return "—";
  const rounded = Math.abs(change) < 10 ? Math.round(Math.abs(change) * 10) / 10 : Math.round(Math.abs(change));
  if (rounded === 0) return "0%";
  return `${change > 0 ? "+" : "−"}${rounded}%`;
}
