/**
 * On macOS, WebKit ends the window's page when its graphics process has
 * crashed more than twice in half a minute. The app keeps running, and the
 * window stays blank until the page is loaded again. Electrobun does not
 * reload it. This asks the page whether it is still there and loads it again
 * when it stops answering. Sessions live in the main process, so they are
 * still there after the reload (issue 1054).
 */

/** How often the page is asked whether it is still there. */
export const WINDOW_PING_MS = 3_000;

/** How long one ask may take before it counts as no answer. */
export const WINDOW_PING_LIMIT_MS = 3_000;

/** Asks with no answer, in a row, before the page is loaded again. */
export const MISSES_BEFORE_RELOAD = 2;

/** After a reload, asks are not counted until the page has had time to load. */
export const RELOAD_GRACE_MS = 8_000;

/** Reloads allowed inside `RELOAD_SPAN_MS`. A page that keeps dying is left alone after that. */
export const MAX_RELOADS = 4;

/** The span those reloads are counted in. */
export const RELOAD_SPAN_MS = 120_000;

/** The script the page runs. A page that is gone cannot answer it. */
export const WINDOW_PING_SCRIPT = "return true;";

export interface WindowRecovery {
	/** Start asking. A second call does nothing. */
	start(): void;
	/** Stop asking. A check already under way does not reload after this. */
	stop(): void;
	/** One ask. The timer calls this; tests call it too. */
	check(): Promise<void>;
}

export interface WindowRecoveryOptions {
	ping: () => Promise<boolean>;
	reload: () => void;
	now?: () => number;
	schedule?: (run: () => void, milliseconds: number) => () => void;
	log?: (text: string) => void;
}

export function createWindowRecovery(options: WindowRecoveryOptions): WindowRecovery {
	const now = options.now ?? Date.now;
	const schedule = options.schedule ?? ((run, milliseconds) => {
		const timer = setTimeout(run, milliseconds);
		return () => clearTimeout(timer);
	});
	const log = options.log ?? (text => console.warn(text));
	let started = false;
	let stopped = false;
	let asking = false;
	let misses = 0;
	let quietUntil = 0;
	let reloads: number[] = [];
	let cancel: (() => void) | null = null;

	const arm = () => {
		if (stopped) return;
		cancel = schedule(() => {
			cancel = null;
			void check().finally(arm);
		}, WINDOW_PING_MS);
	};

	const check = async () => {
		if (stopped || asking) return;
		asking = true;
		try {
			let answered = false;
			try {
				answered = await options.ping();
			} catch {
				answered = false;
			}
			if (stopped) return;
			if (answered) {
				misses = 0;
				return;
			}
			if (now() < quietUntil) return;
			misses += 1;
			if (misses < MISSES_BEFORE_RELOAD) return;
			misses = 0;
			const at = now();
			reloads = reloads.filter(when => at - when < RELOAD_SPAN_MS);
			if (reloads.length >= MAX_RELOADS) {
				log("The window's page stopped answering, and it was not loaded again: it has already been loaded again several times.");
				return;
			}
			reloads.push(at);
			quietUntil = at + RELOAD_GRACE_MS;
			log("The window's page stopped answering, so it was loaded again.");
			options.reload();
		} finally {
			asking = false;
		}
	};

	return {
		start() {
			if (started || stopped) return;
			started = true;
			arm();
		},
		stop() {
			stopped = true;
			cancel?.();
			cancel = null;
		},
		check,
	};
}
