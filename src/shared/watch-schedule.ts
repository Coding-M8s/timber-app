/**
 * When a watch bot's job runs (issue 1553). Timber reads the cron text into
 * the minutes, hours, days, months, and weekdays it names, so nothing here
 * parses cron. As Timber's contract says it: a time matches a job, in the
 * bot's time zone, when its minute, hour, day, month, and weekday are each in
 * the job's lists. So a local time the clocks skip never runs, and one they
 * repeat matches twice. Pure.
 */

export interface CronTimes {
	minutes: readonly number[];
	hours: readonly number[];
	days: readonly number[];
	months: readonly number[];
	/** 0 to 6, Sunday 0. */
	weekdays: readonly number[];
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/**
 * How far ahead a match is looked for. Timber refuses a job that narrows both
 * days and weekdays, so the longest wait is for 29 February, at most 8 years:
 * a job with none by then never runs.
 */
const SEARCH_DAYS = 9 * 366;

const formats = new Map<string, Intl.DateTimeFormat>();

/** What the clocks of a time zone show at an instant, to the minute, as the instant at which UTC clocks show the same. */
function wallTime(instant: number, timezone: string): number {
	let format = formats.get(timezone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
		formats.set(timezone, format);
	}
	const parts = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, Number(part.value)]));
	return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!);
}

/**
 * The instants at which a time zone's clocks show a wall time, earliest
 * first: none for a time the clocks skip, two for one they repeat. The
 * offsets a day before and a day after are the two a change that day is
 * between.
 */
function instantsOf(wall: number, timezone: string): number[] {
	const offsets = new Set([wall - DAY, wall + DAY].map(near => wallTime(near, timezone) - near));
	return [...offsets].map(offset => wall - offset).filter(instant => wallTime(instant, timezone) === wall).sort((one, other) => one - other);
}

const isMatchingDay = (times: CronTimes, day: Date) => times.months.includes(day.getUTCMonth() + 1) && times.days.includes(day.getUTCDate()) && times.weekdays.includes(day.getUTCDay());

/** The first instant on a date after `after` at which the job matches, or null. */
function nextOnDay(times: CronTimes, date: number, timezone: string, after: number): number | null {
	let best: number | null = null;
	for (const hour of times.hours) {
		for (const minute of times.minutes) {
			// A repeated hour's second round is later than a following wall time's first, so every candidate is compared.
			for (const instant of instantsOf(date + (hour * 60 + minute) * MINUTE, timezone)) {
				if (instant > after && (best === null || instant < best)) best = instant;
			}
		}
		// Past the hour after the first match, no later wall time can be an earlier instant.
		if (best !== null && wallTime(best, timezone) < date + (hour - 1) * 60 * MINUTE) break;
	}
	return best;
}

/**
 * The first instant after `after` (milliseconds since the epoch) at which the
 * job matches in `timezone`, or null for a job that never does. Throws for a
 * time zone this machine does not know.
 */
export function nextRun(times: CronTimes, timezone: string, after: number): number | null {
	// From the day before the local date: a zone that moved back over midnight shows an earlier date again.
	const first = Math.floor(wallTime(after, timezone) / DAY) * DAY - DAY;
	for (let offset = 0; offset < SEARCH_DAYS; offset += 1) {
		const date = first + offset * DAY;
		if (!isMatchingDay(times, new Date(date))) continue;
		const found = nextOnDay(times, date, timezone, after);
		if (found !== null) return found;
	}
	return null;
}
