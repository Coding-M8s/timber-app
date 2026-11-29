import { type Attention, assumedAttention, watchedAttention } from "../shared/attention";

/**
 * Who watches the workspace, for the background refresh and fetching (issue
 * 452): the window, by what it reports, and a paired phone. Each report of
 * either attends the refresh policy and sets the fetcher's visibility with
 * `watchedAttention`. Desktop notifications and the save at quit do not go
 * through here: they keep the window's own attention.
 */
export interface Watching {
	/** The window said how it is. */
	window(attention: Attention): void;
	/** A phone paired, or the paired phone went. */
	phone(connected: boolean): void;
}

export interface WatchingOptions {
	/** The refresh policy's `attend`. */
	attend(attention: Attention): void;
	/** The fetcher's `setVisible`. */
	setVisible(visible: boolean): void;
}

export function createWatching(options: WatchingOptions): Watching {
	let window = assumedAttention;
	let phone = false;
	const apply = () => {
		const watched = watchedAttention(window, phone);
		options.attend(watched);
		options.setVisible(watched.visible);
	};
	return {
		window(attention) {
			window = attention;
			apply();
		},
		phone(connected) {
			phone = connected;
			apply();
		},
	};
}
