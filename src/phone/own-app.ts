/** Which phone this page is on, kept apart from ./platform.ts so that a hook can ask without all that a browser offers. */

/** Whether this is an iPhone or iPad: there notifications need the home-screen app, and the paperclip opens Apple's own menu. */
export function isApple(): boolean {
	return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
	return (navigator as { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;
}

/** Whether this page is an iPhone's or iPad's home-screen app. */
export const isOwnApp = (): boolean => isApple() && isStandalone();
