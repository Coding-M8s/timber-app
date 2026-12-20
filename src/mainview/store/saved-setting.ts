/**
 * A saved setting the window reads from the engine and also changes, such as
 * the sidebar's icons, the port addresses, the tags, or the repositories'
 * default agents. A change's answer carries the setting as saved, so a read
 * that began before a change answered may be older than what is shown, and is
 * dropped. A read that answers while a change is still on its way is dropped
 * too: the change's answer shows the newer setting.
 *
 * The answer may also arrive another way, as the tags do in `sidebarChanged`:
 * `answered()` counts it. Pure, so it is tested without a window.
 */
export function savedSetting() {
	// Changes asked for that have not answered yet, and how many have answered.
	let changes = 0;
	let answers = 0;

	return {
		/**
		 * Ask for a change, counted as on its way until it answers or fails. `show` takes the answer in the same step as
		 * it is counted, so no read can answer in between. The result, or the error, is the caller's.
		 */
		async change<Result>(ask: () => Promise<Result>, show: (result: Result) => void): Promise<Result> {
			changes++;
			let result: Result;
			try {
				result = await ask();
			} finally {
				changes--;
				answers++;
			}
			show(result);
			return result;
		},
		/** An answer that carries the setting as saved arrived another way. */
		answered(): void {
			answers++;
		},
		/** Begin a read. Its answer may be shown only while `current()` says so. */
		beginRead(): { current(): boolean } {
			const before = answers;
			return { current: () => changes === 0 && answers === before };
		},
	};
}
