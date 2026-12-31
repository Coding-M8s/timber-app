import { rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CHECK_LIMIT_MS, COMPUTER_PARTITION, HOSTED_MESSAGE, type Handshake, type KeptComputer } from "../shared/computers";
import { messageOf } from "../shared/error-message";
import type { SavedDesktop } from "../shared/phone/saved-desktop";

/**
 * The main process's side of the web views of my computers (issue 1649, decision 0006). Each view shows the page of
 * another computer, and that page is given the pairing with it here, so the window never sees a key and none is kept in
 * the view's files. It is given after the computer proved its key again, at the address the view was opened on, and
 * only to a page still at that address. It imports nothing of Electrobun.
 */

/** A web view, as far as this module uses one. */
export interface ComputerWebview {
	partition: string | null;
	/** The address it was opened on. */
	url: string | null;
	isRemoved?: boolean;
	on(name: "dom-ready", handler: () => void): void;
	executeJavascript(script: string): void;
	setPageZoom(zoom: number): void;
}

export interface ComputerViewParts {
	read(): { computers: KeptComputer[] };
	handshake(origin: string, pairing: SavedDesktop, stop: "welcome", timeoutMs: number): Promise<Handshake>;
	/** The interface zoom as it is now. */
	zoom(): number;
}

export interface ComputerViews {
	/** A web view was made. Only a computer's is touched. */
	created(view: ComputerWebview): void;
	/** The interface zoom changed. */
	zoomed(zoom: number): void;
}

export const UPDATE_OTHER_TIMBER = "Update Timber on that computer to open it here.";

/**
 * The script for a page at `origin`. It compares the page's address with a literal, calling nothing the page could have
 * changed to answer true. A page of an older Timber has no `timberHost`, and gets the words instead.
 */
export function handoverScript(origin: string, pairing: SavedDesktop): string {
	const record = JSON.stringify({ ...pairing, origin });
	return `(() => {
	if (location.origin !== ${JSON.stringify(origin)}) return;
	if (typeof window.timberHost === "function") window.timberHost(${record});
	else {
		document.body.textContent = ${JSON.stringify(UPDATE_OTHER_TIMBER)};
		document.body.style.cssText = "padding:24px;font:15px system-ui,sans-serif";
	}
	window.__electrobunSendToHost?.(${JSON.stringify(HOSTED_MESSAGE)});
})()`;
}

/**
 * Delete the folders of a removed computer's partition, as WebKitGTK lays them out. With it, Electrobun 2.0.8's
 * clearing of a session leaves the page's localStorage behind.
 */
export function removeStorageFolders(bases: readonly string[], id: string): void {
	// An id is a name of one folder, never a path out of it.
	if (!/^[\w-]+$/.test(id)) return;
	for (const base of bases) {
		try {
			rmSync(join(base, "WebKit", "Partitions", `computer-${id}`), { recursive: true, force: true });
		} catch (error) {
			console.warn(`The storage of a removed computer's view stays: ${messageOf(error)}`);
		}
	}
}

/**
 * The folders a partition may lie under: the app's data and cache folders, and, as Electrobun's native side does not
 * follow XDG_DATA_HOME and XDG_CACHE_HOME as its paths do, the same under their usual places in the home folder.
 */
export function storageBases({ home, userData, userCache }: { home: string; userData: string; userCache: string }): string[] {
	const app = join(basename(dirname(userData)), basename(userData));
	return [...new Set([userData, userCache, join(home, ".local", "share", app), join(home, ".cache", app)])];
}

function originOf(url: string | null): string | null {
	try {
		return new URL(url ?? "").origin;
	} catch {
		return null;
	}
}

export function createComputerViews(parts: ComputerViewParts): ComputerViews {
	const open = new Set<ComputerWebview>();
	/** Views whose computer is being asked, so one view is never asked twice at once. */
	const asking = new WeakSet<ComputerWebview>();

	/** The kept computer of a view, and which of its addresses the view is on. */
	function target(view: ComputerWebview): { origin: string; pairing: SavedDesktop } | null {
		const computer = parts.read().computers.find(each => `${COMPUTER_PARTITION}${each.id}` === view.partition);
		const at = originOf(view.url);
		const address = computer?.addresses.find(each => originOf(each) === at);
		const origin = originOf(address ?? null);
		return computer === undefined || origin === null ? null : { origin, pairing: computer.pairing };
	}

	async function handOver(view: ComputerWebview): Promise<void> {
		if (asking.has(view)) return;
		const found = target(view);
		if (found === null) return;
		asking.add(view);
		try {
			const answer = await parts.handshake(found.origin, found.pairing, "welcome", CHECK_LIMIT_MS);
			// The computer may have been removed, or the view closed, while it answered.
			if (answer !== "ok" || view.isRemoved || target(view) === null) return;
			view.executeJavascript(handoverScript(found.origin, found.pairing));
		} catch (error) {
			// The name of the error only: its text could hold the script, which holds the keys.
			console.warn(`A computer's page was not given its pairing: ${error instanceof Error ? error.name : "unknown error"}`);
		} finally {
			asking.delete(view);
		}
	}

	return {
		created(view) {
			if (!view.partition?.startsWith(COMPUTER_PARTITION)) return;
			for (const each of open) if (each.isRemoved) open.delete(each);
			open.add(view);
			view.setPageZoom(parts.zoom());
			view.on("dom-ready", () => void handOver(view));
		},
		zoomed(zoom) {
			for (const view of open) if (!view.isRemoved) view.setPageZoom(zoom);
		},
	};
}
