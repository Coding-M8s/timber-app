/** Whether the window runs on macOS, where Cmd takes the place of Ctrl in the app's keys. */
export function isMac(): boolean {
	return typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
}
