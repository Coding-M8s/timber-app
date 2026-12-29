/**
 * What the app does as it quits, in order (issue 474).
 *
 * Electrobun asks the main process whether the app may quit (`before-quit`)
 * and reads the answer right after, so everything here is synchronous; a step
 * that returns a promise is started and not waited for. While the quit guard
 * says no (see ./quit-guard.ts), the quit is vetoed and nothing stops. When it
 * says yes, which sessions run is saved first, then every terminal is killed,
 * then everything else that would outlive the app or loses work at exit stops. The save also
 * ends the held-back saves while running (see ./session-layout.ts), so the
 * sessions killed next never overwrite it.
 *
 * A quit that was allowed can still fail to happen, as when restarting into an
 * update cannot start its helper. Then the next quit runs every step again: the
 * save writes what runs then, and the kill ends sessions started since. Every
 * step can run twice.
 *
 * The handoff and status folders are made after the app starts, so one can be
 * ready only after quitting began. `adopt` takes each folder as it is ready:
 * it is closed with the others at quit, or at once when quitting already began.
 */

/** A folder made at start that must not outlive the app. Closing it twice does nothing. */
export interface Closable {
	close(): void;
}

/** Electrobun's `before-quit` event: setting `response` to `{ allow: false }` keeps the app open. */
export interface QuitEvent {
	response?: { allow: boolean };
}

export interface ShutdownDependencies {
	/** Whether quitting may go ahead now. When not, it starts asking the person (see ./quit-guard.ts). */
	mayQuit: () => boolean;
	/** Save which sessions run, before any ends. With nothing running it writes the empty layout. */
	save: () => void;
	/** Kill every terminal session now: the app goes away in a moment, with no time to wait. */
	killAll: () => void;
	/** Generating text: its agent is in a process group of its own, so it would outlive the app. */
	stopTextGeneration: () => void;
	/** The speech engine's process, and the download of its model (../shared/speech-service.ts). */
	stopSpeech: () => void;
	/** The agents' status commands, in process groups of their own too. */
	stopSignIns: () => void;
	stopUsage: () => void;
	/** A landing's check or setup runs in a process group of its own (./landing.ts). Not waited for. */
	stopLandings: () => unknown;
	stopAlerts: () => void;
	/** Reading which agent is typed into a Terminal chip. */
	stopTypedWatch: () => void;
	/** Desktop notices on screen. Not waited for. */
	stopNotices: () => unknown;
	stopSounds: () => void;
	stopRefreshPolicy: () => void;
	stopPace: () => void;
	stopWatcher: () => void;
	stopChopsWatcher: () => void;
	closeWorktreeFolders: () => void;
	/** The watches of the folders of the files the file tabs show (./shown-files.ts). */
	closeShownFiles: () => void;
	/** The watches of the worktrees the window and the phones show (./worktree-edits.ts). */
	closeWorktreeEdits: () => void;
	/** Asks a running Git to stop, so it can remove its lock files before the app goes. */
	stopFetcher: () => void;
	/** A resize from just before quitting is still waiting to be saved. Not waited for. */
	flushWindowMemory: () => unknown;
	stopPhoneBridge: () => void;
	/** The Slack bots' sockets (./slack-bots.ts). */
	stopSlack: () => void;
}

export interface Shutdown {
	/** Keep a folder made at start, to close at quit. One ready after quitting began is closed at once. */
	adopt<T extends Closable>(folder: T): T;
	/** Electrobun's `before-quit`: veto while the quit guard says no, otherwise run every step in order. */
	beforeQuit(event: QuitEvent): void;
}

export function createShutdown(dependencies: ShutdownDependencies): Shutdown {
	const folders: Closable[] = [];
	let quitting = false;

	function closeFolders(): void {
		quitting = true;
		for (const folder of folders) folder.close();
	}

	return {
		adopt(folder) {
			folders.push(folder);
			// Made while the app was quitting: nothing will use it.
			if (quitting) folder.close();
			return folder;
		},
		beforeQuit(event) {
			if (!dependencies.mayQuit()) {
				event.response = { allow: false };
				return;
			}
			// After an agreed quit the guard saved already and this does nothing more.
			dependencies.save();
			dependencies.killAll();
			dependencies.stopTextGeneration();
			dependencies.stopSpeech();
			dependencies.stopSignIns();
			dependencies.stopUsage();
			void dependencies.stopLandings();
			dependencies.stopAlerts();
			dependencies.stopTypedWatch();
			void dependencies.stopNotices();
			dependencies.stopSounds();
			dependencies.stopRefreshPolicy();
			dependencies.stopPace();
			dependencies.stopWatcher();
			dependencies.stopChopsWatcher();
			dependencies.closeWorktreeFolders();
			dependencies.closeShownFiles();
			dependencies.closeWorktreeEdits();
			closeFolders();
			dependencies.stopFetcher();
			void dependencies.flushWindowMemory();
			dependencies.stopPhoneBridge();
			dependencies.stopSlack();
		},
	};
}
