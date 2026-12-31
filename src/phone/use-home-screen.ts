import { useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { type HomeHint, appAddress, appManifest, wantsAppCode } from "./home-screen";
import type { PhonePlatform } from "./platform";
import { parseSavedDesktop } from "../shared/phone/saved-desktop";
import type { HomeView } from "./screens/WorkspaceScreen";

/**
 * In a paired tab on an iPhone (issue 860): once connected, ask the desktop for the home-screen app's code and give the
 * page the manifest that carries it, once, since Safari reads a page's manifest once. When the code runs out the hint
 * asks to load the page again. Answers the hint for Workspace, or null where there is none.
 */
export function useHomeScreen(platform: PhonePlatform, engine: () => PhoneEngine | null, connected: boolean): HomeView | null {
	const { homeScreen } = platform;
	/** When the app's code runs out, by this phone's clock. Null before there is one. */
	const [until, setUntil] = useState<number | null>(null);
	const [hint, setHint] = useState<HomeHint | null>(null);
	const [closed, setClosed] = useState(() => homeScreen.hintClosed());
	const asked = useRef(false);

	useEffect(() => {
		const current = engine();
		const saved = parseSavedDesktop(platform.secret.get());
		const wanted = wantsAppCode({ connected, asked: asked.current, separateApp: homeScreen.separateApp(), linked: homeScreen.linked() });
		if (current === null || saved === null || !wanted) return;
		asked.current = true;
		void (async () => {
			try {
				const asking = Date.now();
				const code = await current.newAppCode();
				await homeScreen.linkMade((plain, base) => appManifest(plain, base, appAddress(saved, code)));
				setUntil(asking + code.expiresIn);
			} catch (error) {
				// The app then asks to be allowed, as one added from an unpaired page does.
				console.warn(`No code for a home-screen app: ${messageOf(error)}`);
				homeScreen.linkPlain();
			}
		})();
	}, [connected, homeScreen, platform]);

	useEffect(() => {
		if (until === null) return;
		const look = () => setHint(Date.now() < until ? "ready" : "expired");
		look();
		const timer = setTimeout(look, Math.max(0, until - Date.now()) + 100);
		// A phone stops a page's timers while it sleeps, so the page looks again when it comes back.
		document.addEventListener("visibilitychange", look);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", look);
		};
	}, [until]);

	if (hint === null || closed || !connected) return null;
	return {
		hint,
		onClose: () => {
			homeScreen.closeHint();
			setClosed(true);
		},
		onReload: () => location.reload(),
	};
}
