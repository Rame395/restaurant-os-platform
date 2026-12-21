import { describe, expect, it } from 'vitest';
import { generateTimeSlots, getWeekdayForYmd, zonedDateTimeToUtc } from './timezone.js';

describe('timezone helpers', () => {
  it('converts Europe/London winter (GMT) and summer (BST) times accurately', () => {
    // December -> GMT (UTC+0)
    const winter = zonedDateTimeToUtc('2026-12-21', '19:00', 'Europe/London');
    expect(winter.toISOString()).toBe('2026-12-21T19:00:00.000Z');

    // July -> BST (UTC+1)
    const summer = zonedDateTimeToUtc('2026-07-15', '19:00', 'Europe/London');
    expect(summer.toISOString()).toBe('2026-07-15T18:00:00.000Z');
  });

  it('computes weekday and generates 30-min booking slots', () => {
    expect(getWeekdayForYmd('2026-12-21')).toBe(1); // Monday
    const slots = generateTimeSlots('12:00', '22:00', 30);
    expect(slots[0]).toBe('12:00');
    expect(slots[slots.length - 1]).toBe('21:30');
    expect(slots).toHaveLength(20);
  });
});
