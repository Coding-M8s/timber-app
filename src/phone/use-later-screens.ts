import { useEffect, useState } from "react";

/** The screens of ./later-screens.ts: here, still coming, or not to be had until the page loads again. */
export type LaterScreens = typeof import("./later-screens") | "loading" | "failed";

/**
 * Loads them as soon as the page has drawn once, whichever screen it opened
 * on, so that they are there before they are tapped, and stay when the desktop
 * goes. It is not tried again after a failure: a browser may keep the failed
 * load until the page is loaded again.
 */
export function useLaterScreens(): LaterScreens {
	const [screens, setScreens] = useState<LaterScreens>("loading");
	useEffect(() => {
		import("./later-screens").then(setScreens, () => setScreens("failed"));
	}, []);
	return screens;
}
