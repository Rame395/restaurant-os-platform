/**
 * Converts a wall-clock YYYY-MM-DD + HH:mm in an IANA timezone (e.g. Europe/London)
 * into the exact UTC Date, correctly accounting for GMT/BST transitions.
 */
export function zonedDateTimeToUtc(dateYmd: string, timeHhmm: string, timeZone: string): Date {
  const [year, month, day] = dateYmd.split('-').map(Number);
  const [hour, minute] = timeHhmm.split(':').map(Number);
  if (!year || !month || !day || hour == null || minute == null) {
    throw new Error(`Invalid date/time "${dateYmd} ${timeHhmm}"`);
  }

  const targetWallUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guessMs = targetWallUtcMs;

  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  // Two iterations converge accurately even across DST spring-forward / fall-back
  for (let i = 0; i < 3; i++) {
    const parts = fmt.formatToParts(new Date(guessMs));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const renderedHour = get('hour') === 24 ? 0 : get('hour');
    const renderedMs = Date.UTC(
      get('year'),
      get('month') - 1,
      get('day'),
      renderedHour,
      get('minute'),
      0,
      0,
    );
    const diffMs = targetWallUtcMs - renderedMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

export function getNowInTimezone(timeZone: string): {
  date: string;
  time: string;
  weekday: number;
} {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const wdFmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
  });

  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    date: dateFmt.format(now),
    time: timeFmt.format(now),
    weekday: wdMap[wdFmt.format(now)] ?? now.getUTCDay(),
  };
}

export function getWeekdayForYmd(dateYmd: string): number {
  const [y, m, d] = dateYmd.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Generates slot strings ("12:00", "12:30", ...) from openTime up to closeTime - intervalMin.
 */
export function generateTimeSlots(
  openTime: string,
  closeTime: string,
  intervalMin: number,
): string[] {
  const openMin = timeToMinutes(openTime);
  const closeMin = timeToMinutes(closeTime);
  const step = Math.max(15, intervalMin);
  const slots: string[] = [];

  for (let m = openMin; m <= closeMin - step; m += step) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}
