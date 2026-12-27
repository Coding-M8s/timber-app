import { type FileManagerName, fileManagerName } from "./folder-actions-format";

/** Whether the window runs on macOS, where Cmd takes the place of Ctrl in the app's keys. */
export function isMac(): boolean {
	return typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
}

/** Whether the window runs on Windows, where paths are written as Windows writes them. */
export function isWindows(): boolean {
	return typeof navigator !== "undefined" && /Win/.test(navigator.platform);
}

/** What the window's system calls its file manager, for "Show in Files", "Show in Finder", or "Show in Explorer". */
export function windowFileManager(): FileManagerName {
	return fileManagerName(typeof navigator !== "undefined" ? navigator.platform : "");
}
