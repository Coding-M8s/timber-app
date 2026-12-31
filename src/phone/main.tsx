import { createRoot } from "react-dom/client";
import { App, showAppearance } from "./App";
import { readAppearance } from "./appearance";
import { browserPlatform } from "./platform";
import { takeHosted } from "./hosted";
import { type ReportRecorder, browserReportPage, createReportRecorder } from "./report-watch";
import { parseSavedDesktop } from "../shared/phone/saved-desktop";
import { watchFingers } from "./fingers";
import { hasTextFocus } from "./keyboard";
import { pageSize, watchTurns } from "./turn-repair";
import "./styles.css";
import "../mainview/status-colors.css";
import "../mainview/review-chip.css";
import "../mainview/components/worktree-modes/model-field.css";
import "../mainview/components/card-addons/FollowUp.css";
import "../mainview/components/Picture.css";
import "../mainview/components/DiffImages.css";

// Timber Light or Timber Dark, through the desktop's own theme variables, as the saved choice says, before the first draw.
const platform = browserPlatform();
// Welcome, with no header, shows until a token is saved, the address brings one, or the demo starts.
showAppearance(readAppearance(platform.appearance.get()), __PHONE_DEMO__ || platform.secret.get() !== null || location.hash.length > 1);

// Safari reads a page's manifest once. A paired tab on an iPhone waits for the one with its app's code (use-home-screen.ts).
if (!platform.homeScreen.separateApp() || parseSavedDesktop(platform.secret.get()) === null) platform.homeScreen.linkPlain();

// The last minute of the page, held for a problem report (issue 1188).
// A browser that lacks something it asks for goes without reports, never without the page.
const recorder = startRecorder();
const tag = document.querySelector<HTMLMetaElement>("meta[name=viewport]");
if (tag !== null && platform.homeScreen.ownApp()) {
	watchTurns({
		window, document, tag,
		rewrote: () => recorder?.note("viewport tag written again"),
		size: () => pageSize(window),
		typing: () => hasTextFocus(window),
		touched: watchFingers(document.documentElement, () => undefined).down,
		after(ms, act) {
			const timer = setTimeout(act, ms);
			return () => clearTimeout(timer);
		},
	});
}

const root = createRoot(document.getElementById("root")!);
// The key draws the page anew when another computer's app hands over its pairing (issue 1649), so nothing of Welcome stays.
const show = (shown: typeof platform, key: string) => root.render(<App key={key} platform={shown} build={__PHONE_BUILD__} startInDemo={__PHONE_DEMO__} {...(recorder === undefined ? {} : { recorder })} />);
show(platform, "own");
takeHosted(window, platform, hosted => show(hosted, "hosted"));

function startRecorder(): ReportRecorder | undefined {
	try {
		return createReportRecorder(browserReportPage(window));
	} catch (error) {
		console.warn("Timber cannot record this page for problem reports.", error);
		return undefined;
	}
}
