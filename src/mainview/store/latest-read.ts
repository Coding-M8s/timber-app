/**
 * Latest read: the store's one rule that an older answer never replaces a
 * newer one (see GLOSSARY.md, "Latest read").
 *
 * Each read takes a ticket when it asks. Two rules say when its answer is
 * out of date, and which one a read uses is a rule of thumb:
 *
 * - Newer read started (the default): keyed reads, such as a folder's
 *   listing or a worktree's ports, drop an answer as soon as a newer read of
 *   the same thing has begun. A write whose answer says what is there takes
 *   a ticket too, so a read begun before it is dropped.
 * - Newer answer shown (`{ until: "shown" }`): app-wide lookups and saves,
 *   such as the agents' locations or a save of the preferences, drop an
 *   answer only once a newer one has been shown. A newer read that fails
 *   leaves the older answer free to show.
 *
 * A rule of thumb, not a law: each site keeps the rule it had. The reloads
 * of repositories are keyed but wait for a newer answer shown, since a full
 * list reads every repository at once, and a save that only asks whether a
 * newer one began, such as a shown-first preference's, needs no more than "started".
 *
 * `replaced()` makes every read in progress out of date when another Timber
 * is found, whichever rule it uses. An out-of-date result still carries its
 * answer or error, so a save can return its own outcome to its caller, but
 * the caller writes state only from a current one.
 */

/** What a read got: its answer, or the error it threw. */
export type Outcome<Answer> = { ok: true; answer: Answer } | { ok: false; error: unknown };

/** False while the answer may show; true once a newer read made it old; "replaced" when Timber was replaced since it asked. */
type Staleness = boolean | "replaced";

type ReadResult<Answer> = { stale: Staleness; outcome: Outcome<Answer> };

/** One read's place in line. */
export interface Ticket {
	/** Whether this read's answer is out of date, and why. */
	stale(): Staleness;
	/** True while no newer read of the same thing has begun, whichever rule the reads use. */
	latest(): boolean;
	/** Take this read's answer as shown when it is current, so older answers go out of date under "shown", and say whether it was current. */
	show(): boolean;
}

/** A ticket for a read of every key at once, such as the full list of repositories. */
interface EveryTicket {
	/** Whether this read's answer for `key` is out of date, and why. */
	stale(key: unknown): Staleness;
	/** Take this read's answer as shown for every key, unless Timber was replaced since it asked. */
	show(): boolean;
}

interface Options {
	/** "started" (the default): out of date once a newer read began. "shown": once a newer answer was shown. */
	until?: "started" | "shown";
}

/** Reads of several things, one line per key (see the module comment). */
export function latestReads<Key>(options: Options = {}) {
	const untilShown = options.until === "shown";
	let tickets = 0;
	let era = 0;
	let begunEvery = 0;
	let shownEvery = 0;
	const begun = new Map<Key, number>();
	const shown = new Map<Key, number>();

	const newestBegun = (key: Key) => Math.max(begun.get(key) ?? 0, begunEvery);
	const newestShown = (key: Key) => Math.max(shown.get(key) ?? 0, shownEvery);

	function staleness(key: Key, ticket: number, asked: number): Staleness {
		if (asked !== era) return "replaced";
		return (untilShown ? newestShown(key) : newestBegun(key)) > ticket;
	}

	function begin(key: Key): Ticket {
		const ticket = ++tickets;
		const asked = era;
		begun.set(key, ticket);
		return {
			stale: () => staleness(key, ticket, asked),
			latest: () => newestBegun(key) === ticket,
			show() {
				if (staleness(key, ticket, asked) !== false) return false;
				if (untilShown) shown.set(key, ticket);
				return true;
			},
		};
	}

	return {
		begin,
		/** Ask, and say whether the answer or error is still current. Under "shown", a current answer is shown at once; an error never is. */
		async read<Answer>(key: Key, ask: () => Promise<Answer>): Promise<ReadResult<Answer>> {
			const ticket = begin(key);
			let outcome: Outcome<Answer>;
			try {
				outcome = { ok: true, answer: await ask() };
			} catch (error) {
				outcome = { ok: false, error };
			}
			if (outcome.ok && ticket.show()) return { stale: false, outcome };
			return { stale: ticket.stale(), outcome };
		},
		/** Begin a read of every key at once: it is a newer read of each, and a newer answer for each once shown. */
		beginEvery(): EveryTicket {
			const ticket = ++tickets;
			const asked = era;
			begunEvery = ticket;
			return {
				stale: key => staleness(key as Key, ticket, asked),
				show() {
					if (asked !== era) return false;
					if (untilShown) shownEvery = Math.max(shownEvery, ticket);
					return true;
				},
			};
		},
		/** Timber was replaced: every read in progress is out of date. */
		replaced(): void {
			era++;
		},
	};
}

/** Reads of one thing (see the module comment). */
export function latestRead(options: Options = {}) {
	const reads = latestReads<null>(options);
	return {
		begin: () => reads.begin(null),
		read: <Answer>(ask: () => Promise<Answer>) => reads.read(null, ask),
		replaced: reads.replaced,
	};
}
