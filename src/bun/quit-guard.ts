/**
 * Asking before quitting while terminals run, or while files have unsaved
 * edits in the window.
 *
 * Electrobun asks the main process, without waiting, whether the app may quit
 * (`before-quit`) and whether the window may close (`will-close`). While a
 * terminal session runs and the person has not agreed, the answer is no, and
 * the window is asked to show the question. When the person agrees, which
 * sessions run is saved first, so they open again on the next launch (see
 * ./session-layout.ts), then every session is ended and the app quits for
 * real. The save is synchronous and bounded, so no timer guards it.
 *
 * Sessions kept in the session host (issue 171) run on whichever way the
 * person answers, so they never make the question ask: when only they run,
 * the app quits at once and lets them go. The question tells how many keep
 * running, and "Stop all and quit" ends them too.
 *
 * A window that does not say in time that it shows the question cannot ask
 * anyone, so the app quits then too. That is also what happens when
 * Electrobun's native side has already stopped drawing the window, as it
 * does on SIGTERM: holding the app back then would leave it running with a
 * window that no longer draws or closes. A native dialog is no way out
 * there, because it needs the same stopped event loop.
 */
/** How the person agreed to quit. */
export interface QuitOptions {
	/** End the kept sessions too, which otherwise run on. */
	stopKept?: boolean;
}

export interface QuitGuardDependencies {
	/** How many terminal sessions still run that would end with the app: the ones it runs itself, not the kept ones. */
	liveCount: () => number;
	/** How many kept sessions run in the session host and would go on running. None when left out. */
	keptCount?: () => number;
	/** How many files the window holds unsaved edits of, with the Review tab's text and decisions not saved yet. Quitting asks while there are any, too. */
	unsavedCount?: () => number;
	/** Ask in the window. Answers whether the window shows the question; may throw or time out. */
	ask: (live: number, kept: number) => Promise<boolean>;
	/** End every session the app runs, and let the kept ones go; with `stopKept`, end the kept ones too. */
	endAll: (options?: QuitOptions) => Promise<void>;
	/** Start quitting. It asks `mayQuit` again, which then says yes. Answers whether quitting started. */
	quit: () => boolean;
	/** Save which sessions are open, before they end. Quick and synchronous. */
	save?: () => void;
	/** Quitting did not start after all. */
	resume?: () => void;
}

export interface QuitGuard {
	/**
	 * Whether quitting, or closing the window, may go ahead now. When it may
	 * not, the person is asked, unless a question is already on its way.
	 */
	mayQuit(): boolean;
	/** The person agreed: save which sessions are open, end every session the app runs, then quit. Answers whether quitting started. */
	confirm(options?: QuitOptions): Promise<boolean>;
	/**
	 * The same, with another way to quit, such as restarting into an update.
	 * While `quit` runs, quitting may go ahead. Answers what `quit` answered.
	 */
	confirmWith(quit: () => Promise<boolean>, options?: QuitOptions): Promise<boolean>;
}

export function createQuitGuard(dependencies: QuitGuardDependencies): QuitGuard {
	let agreed = false;
	let asking = false;

	async function confirmWith(quit: () => Promise<boolean>, options?: QuitOptions): Promise<boolean> {
		agreed = true;
		// Saved while every session still runs. A save that fails must not keep the app open.
		try {
			dependencies.save?.();
		} catch {
			// The save says why itself.
		}
		await (options === undefined ? dependencies.endAll() : dependencies.endAll(options));
		// Something else can still keep the app open. Then the next try asks again, and the next quit saves again.
		let started = false;
		try {
			started = await quit();
		} finally {
			if (!started) {
				agreed = false;
				dependencies.resume?.();
			}
		}
		return started;
	}

	const confirm = (options?: QuitOptions) => confirmWith(async () => dependencies.quit(), options);

	async function ask(live: number): Promise<void> {
		let shown: boolean;
		try {
			shown = await dependencies.ask(live, dependencies.keptCount?.() ?? 0);
		} catch {
			shown = false;
		}
		// Nobody can be asked, so nobody can agree: do not keep the app from quitting.
		if (!shown) await confirm();
	}

	return {
		mayQuit() {
			const live = dependencies.liveCount();
			if (agreed || (live === 0 && (dependencies.unsavedCount?.() ?? 0) === 0)) return true;
			if (!asking) {
				asking = true;
				void ask(live).finally(() => {
					asking = false;
				});
			}
			return false;
		},
		confirm,
		confirmWith,
	};
}

/**
 * Whether the app quits by itself once another window took its kept sessions
 * (issue 171): only when quitting would lose nothing, that is, no session the
 * app runs itself and no file with unsaved edits, review text or review
 * decision not saved yet (counted with them, issue 951). Otherwise the note is shown
 * and the person's own quit goes through the usual question.
 */
export function quitsAfterTakeover(counts: { inApp: number; unsaved: number }): boolean {
	return counts.inApp === 0 && counts.unsaved === 0;
}

export interface TakeoverQuitDependencies {
	/** How long the note shows before the app quits, in milliseconds. */
	delay: number;
	/** What quitting would lose, read when the delay is over: sessions the app runs itself, and files with unsaved edits. */
	counts: () => { inApp: number; unsaved: number };
	/** Quit through the usual path, which lets the kept sessions go without ending them. */
	confirm: () => unknown;
	/** Run a callback after a delay. `setTimeout` when left out. */
	schedule?: (callback: () => void, milliseconds: number) => unknown;
}

/**
 * What the app does once another window took its kept sessions: after the
 * note had time to show, it quits when that loses nothing
 * (`quitsAfterTakeover`). What would be lost is read then, not when the
 * sessions were taken, so a session or an edit made meanwhile keeps it open.
 */
export function createTakeoverQuit(dependencies: TakeoverQuitDependencies): () => void {
	const schedule = dependencies.schedule ?? ((callback: () => void, milliseconds: number) => setTimeout(callback, milliseconds));
	return () => {
		schedule(() => {
			if (quitsAfterTakeover(dependencies.counts())) void dependencies.confirm();
		}, dependencies.delay);
	};
}
