import { describe, expect, test } from "bun:test";
import { browserPath, openKeptPhonePage } from "./support/browser";
import { EMPTY, onScreen, phone, setUpPhonePage, startBridge, usePhone } from "./support/phone-page";

/*
 * "Settings on every screen" (issue 1192) on the phone page as it ships, in headless Chrome at 320 pixels, on the
 * demo's sample data: the gear in each header, Settings over the screen it was opened from, and the Settings key.
 * With it the plan limits' button (issue 1193), which shares each header with the gear.
 */

setUpPhonePage();

/** The least a header's title keeps at 320 pixels with the gear and the plan limits' button in it, as docs/design.md says. */
const TITLE_MIN = 48;

/** The screen on top: never the one held under Settings, unless that is what is asked for. */
const ON_TOP = `[...document.querySelectorAll(document.querySelector(".settings-over") === null ? ".under main" : ".settings-over main")].filter(main => getComputedStyle(main).visibility !== "hidden").at(-1)`;

const evaluate = <Value>(expression: string) => phone!.evaluate<Value>(expression);
const until = (expression: string, what: string) => phone!.until(expression, what);
const tap = (selector: string) => phone!.tap(selector);
const gone = () => until(`document.querySelector(".settings-over") === null`, "Settings closed");

async function openDemo(everywhere: boolean, script = ""): Promise<void> {
	const { origin } = startBridge({ handlers: EMPTY });
	// Both switches are on with nothing kept (issue 1223), so `everywhere` false keeps the gear's off.
	const kept = everywhere ? `localStorage.setItem("timber-phone-settings-everywhere", "on"); localStorage.setItem("timber-phone-plan-limits", "on");` : `localStorage.setItem("timber-phone-settings-everywhere", "off");`;
	const before = `${kept}${script}`;
	usePhone(await openKeptPhonePage(`${origin}/`, { before }));
	await onScreen("welcome");
	await phone!.resize(320, 568);
	await tap(".button-second");
	await until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
}

interface Fit {
	cut: boolean;
	outside: string[];
	overlaps: string[];
	title: number;
	scroll: number;
}

/**
 * The header of the screen on top, with the widest the plan limits' button says, a bold "100%", and the widest
 * connection label: what reaches outside the screen, what lies over a neighbor or fell to another line, whether
 * "100%" is wider than its button, and what is left for the title.
 */
const fit = () => evaluate<Fit>(`(() => {
	const header = ${ON_TOP}.querySelector(":scope > .header");
	const limits = header.querySelector(".limits-open");
	const shownLimit = limits?.firstElementChild.textContent;
	const warned = limits?.classList.contains("limits-open-warn");
	if (limits) limits.firstElementChild.textContent = "100%";
	limits?.classList.add("limits-open-warn");
	const status = header.querySelector(".status");
	const word = status?.lastChild;
	const said = word?.textContent;
	if (word) word.textContent = "Not connected";
	// What takes a whole line of its own, as Previous and Next file do, is not on the first line by design.
	const parts = [...header.children].filter(child => getComputedStyle(child).flexBasis !== "100%" && child.getBoundingClientRect().width > 0);
	const boxes = parts.map(part => ({ name: part.className || part.tagName, box: part.getBoundingClientRect() }));
	const middle = box => box.top + box.height / 2;
	const first = middle(boxes[0].box);
	const title = header.querySelector(".worktree-title, h1");
	const answer = {
		cut: limits !== null && limits.firstElementChild.getBoundingClientRect().width > limits.getBoundingClientRect().width,
		outside: boxes.filter(({ box }) => box.left < -0.5 || box.right > innerWidth + 0.5).map(({ name }) => name),
		// A button's tap box may reach into a neighbor's by the 4px the styles take back from a clear button.
		overlaps: boxes.flatMap(({ name, box }, at) => at === 0 ? [] : [
			...(box.left < boxes[at - 1].box.right - 8.5 ? [boxes[at - 1].name + " over " + name] : []),
			...(Math.abs(middle(box) - first) > box.height / 2 + 4 ? [name + " on another line"] : []),
		]),
		title: title.getBoundingClientRect().width,
		scroll: header.scrollWidth - header.clientWidth,
	};
	if (limits) limits.firstElementChild.textContent = shownLimit;
	limits?.classList.toggle("limits-open-warn", warned);
	if (word) word.textContent = said;
	return answer;
})()`);

async function checkFit(screen: string): Promise<void> {
	const measured = await fit();
	expect([screen, measured.cut, measured.outside, measured.overlaps, measured.scroll]).toEqual([screen, false, [], [], 0]);
	expect([screen, measured.title >= TITLE_MIN, measured.title]).toEqual([screen, true, measured.title]);
}

/**
 * The screen shown has one gear and a header that fits upright, and the gear is there sideways too. Settings opens over
 * it and closes back to the very same element, which is how what was typed and the place are kept.
 */
async function check(screen: string): Promise<void> {
	await onScreen(screen);
	await until(`${ON_TOP}.dataset.screen === "${screen}"`, `the ${screen} screen was on top`);
	// Where the plan limits' switch is on, the header has their button beside the gear.
	const buttons = await evaluate<string[]>(`localStorage.getItem("timber-phone-plan-limits") === "on" ? [".settings-gear", ".limits-open"] : [".settings-gear"]`);
	expect([screen, await evaluate(`${JSON.stringify(buttons)}.map(name => ${ON_TOP}.querySelectorAll(":scope > .header > " + name).length)`)]).toEqual([screen, buttons.map(() => 1)]);
	await checkFit(screen);
	await phone!.turn("sideways", true);
	expect([screen, await evaluate(`${JSON.stringify(buttons)}.every(name => { const box = ${ON_TOP}.querySelector(name).getBoundingClientRect(); return box.width > 0 && box.right <= innerWidth; })`)]).toEqual([screen, true]);
	await phone!.turn("upright", true);
	await phone!.resize(320, 568);
	await evaluate(`void (window.under = ${ON_TOP})`);
	await tap(`.under [data-screen="${screen}"] > .header .settings-gear`);
	await onScreen("settings");
	// Under Settings nothing takes a tap or the focus.
	expect([screen, await evaluate(`(() => { const back = window.under.querySelector("button"); back.focus(); return document.activeElement === back; })()`)]).toEqual([screen, false]);
	await tap(".settings-over .back");
	await gone();
	expect([screen, await evaluate(`window.under === ${ON_TOP}`)]).toEqual([screen, true]);
}

const back = () => tap(`.under main:last-of-type > .header .back`);

/** Open the worktree of the list's first repository that is not its main one. */
async function openWorktree(): Promise<void> {
	const { sampleRepositories } = await import("../src/mainview/engine/mock");
	const linked = sampleRepositories[0]!.worktrees.find(worktree => !worktree.primary)!;
	await tap(`button[data-path="${linked.path}"]`);
	await onScreen("worktree");
}

const tab = (name: string) => evaluate(`void [...document.querySelectorAll(".under [role=tab]")].find(each => each.textContent === "${name}").click()`);

describe.skipIf(browserPath === null)("Settings on every screen", () => {
	test("is on with nothing kept: a worktree's header has the gear (issue 1223)", async () => {
		await openDemo(false, `localStorage.removeItem("timber-phone-settings-everywhere");`);
		await openWorktree();
		await until(`document.querySelector(".under .settings-gear")`, "the gear showed");
	});

	test("off, only Workspace has the gear, and the switch adds it to the others at once", async () => {
		await openDemo(false);
		await openWorktree();
		expect(await evaluate(`document.querySelectorAll(".settings-gear").length`)).toBe(0);
		await back();
		await tap("[data-open=settings]");
		await onScreen("settings");
		expect(await evaluate(`document.querySelector("[data-settings-everywhere]").dataset.settingsEverywhere`)).toBe("off");
		await tap("[data-settings-everywhere] [role=switch]");
		await tap("[data-screen=settings] .back");
		await openWorktree();
		await check("worktree");

		// Turned off over the screen: Settings stays, and the gear under it is gone.
		await tap(".under .settings-gear");
		await tap("[data-settings-everywhere] [role=switch]");
		await until(`document.querySelector(".under .settings-gear") === null`, "the gear went");
		await onScreen("settings");
		await tap(".settings-over .back");
		await gone();
		await onScreen("worktree");
	});

	test("the worktree's screens keep what was typed, and fit", async () => {
		await openDemo(true);
		// Workspace and Settings have no `.settings-gear`: their headers are measured on their own.
		await until(`document.querySelector(".under .limits-open")`, "the limits showed");
		await checkFit("workspace");
		await tap("[data-open=settings]");
		await onScreen("settings");
		await checkFit("settings");
		await tap("[data-screen=settings] .back");
		await openWorktree();
		await check("worktree");
		await tab("Changes");
		await until(`document.querySelector(".under [data-file-path]")`, "the changes showed");
		await tap(".under [data-file-path]");
		await check("diff");
		await back();
		await tap(`.under [data-action="open-history"]`);
		await check("commits");
		await until(`document.querySelector(".under .commit-list button.row")`, "the commits showed");
		await tap(".under .commit-list button.row");
		await check("commit-files");
		await back();
		await back();
		await tap(`.under [data-action="open-commit"]`);
		await onScreen("commit");
		await tap("#commit-message");
		await phone!.type("kept words");
		await check("commit");
		expect(await evaluate(`document.querySelector("#commit-message").value`)).toBe("kept words");
		await back();
		await tab("Files");
		await until(`document.querySelector(".under [data-tree-path][data-kind=file]")`, "the files showed");
		await tap(".under [data-tree-path][data-kind=file]");
		await check("file");
		await until(`document.querySelector(".under .file-edit:not(:disabled)")`, "Edit was on");
		await tap(".under .file-edit");
		await until(`document.querySelector(".under .cm-content")`, "the editor showed");
		await check("file-editor");
	});

	test("with the limits' button alone, the headers fit too (issue 1193)", async () => {
		await openDemo(false, `localStorage.setItem("timber-phone-plan-limits", "on");`);
		await until(`document.querySelector(".under .limits-open")`, "the limits showed");
		await checkFit("workspace");
		await openWorktree();
		await checkFit("worktree");
		await tab("Changes");
		await until(`document.querySelector(".under [data-file-path]")`, "the changes showed");
		await tap(".under [data-file-path]");
		await onScreen("diff");
		await checkFit("diff");
		await back();
		await tab("Sessions");
		await until(`document.querySelector(".under button[data-session]")`, "the sessions showed");
		await tap(".under button[data-session]");
		await onScreen("terminal");
		await checkFit("terminal");
	});

	test("the phone's back gesture closes Settings and leaves an open issue", async () => {
		await openDemo(true);
		const { sampleRepositories } = await import("../src/mainview/engine/mock");
		await tap(`[data-issues="${sampleRepositories[0]!.path}"]`);
		await check("issues");
		await until(`document.querySelector(".under button[data-issue]")`, "the issues showed");
		await tap(".under button[data-issue]");
		// `check` closes Settings by its Back button, and the issue has to stay.
		await check("issue");
		await tap(".under .issue-screen .settings-gear");
		await onScreen("settings");
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await gone();
		await onScreen("issue");
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await until(`document.querySelector(".issue-screen") === null`, "the issue closed");
		await onScreen("issues");
	});

	test("a problem report over Settings closes first, and Settings after it", async () => {
		await openDemo(true);
		await openWorktree();
		await tap(".under .settings-gear");
		await onScreen("settings");
		await tap(".settings-over [data-action=report-problem]");
		await until(`document.querySelector("[data-screen=report]") !== null`, "the report opened");
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await until(`document.querySelector("[data-screen=report]") === null`, "the report closed");
		await onScreen("settings");
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await gone();
		await onScreen("worktree");
	});

	test("the connection log over Settings closes alone, and Disconnect there leaves both", async () => {
		await openDemo(true);
		await openWorktree();
		await tap(".under .settings-gear");
		await onScreen("settings");
		await tap(".settings-over [data-connection]");
		await onScreen("connection-log");
		await Bun.sleep(100);
		await evaluate(`history.back()`);
		await until(`document.querySelector("[data-screen=connection-log]") === null`, "the log closed");
		await Bun.sleep(100);
		await onScreen("settings");
		await tap(".settings-over [data-action=disconnect]");
		await onScreen("welcome");
		await gone();
	});

	test("the back gesture still closes Settings after an address with a # came over it", async () => {
		await openDemo(true);
		await openWorktree();
		await tap(".under .settings-gear");
		await onScreen("settings");
		await Bun.sleep(100);
		// What a pairing link opened in the same tab does: an entry over ours, a popstate, and the page takes the # off.
		await evaluate(`(() => { history.pushState(null, "", "#elsewhere"); dispatchEvent(new PopStateEvent("popstate")); history.replaceState(null, "", location.pathname); })()`);
		await onScreen("settings");
		await evaluate(`history.back()`);
		await gone();
		await onScreen("worktree");
	});

	test("New worktree keeps its name, and Add repository and an arena fit", async () => {
		await openDemo(true);
		await tap("[data-new-worktree]");
		await onScreen("new-worktree");
		await until(`document.querySelector(".under input[type=text], .under input:not([type])")`, "a field showed");
		await tap(".under input:not([type=checkbox]):not([type=radio])");
		await phone!.type("kept-name");
		const typed = await evaluate<string>(`document.activeElement.value`);
		await check("new-worktree");
		expect(await evaluate(`[...document.querySelectorAll(".under input")].some(input => input.value === ${JSON.stringify(typed)})`)).toBe(true);
		await back();
		await tap(`[data-action="add-repository"]`);
		await check("add-repository");
		await back();
		await tap("[data-arena-open]");
		await check("arena");
		await tap(`.under [data-action="compare"]`);
		await check("arena-compare");
		await until(`document.querySelector(".under .compare-files button")`, "the changed files showed");
		await tap(".under .compare-files button");
		// A file both attempts changed opens on the Diff screen.
		await check("diff");
	});

	test("the Orchestration board and Dispatch fit", async () => {
		await openDemo(true);
		await tap("[data-open=settings]");
		await onScreen("settings");
		await tap("[data-orchestration-switch] [role=switch]");
		await tap("[data-screen=settings] .back");
		await tap("[data-repository-row=orchestration]");
		await check("orchestration");
		await tap(`.under [data-dispatch]`);
		await check("dispatch");
		await back();
		await onScreen("orchestration");
		await until(`document.querySelector(".under [data-orchestrator-plan]:not(:disabled)")`, "the orchestrator could plan");
		await tap(".under [data-orchestrator-plan]");
		await check("plan-start");
	});

	test("the Terminal keeps its text size, shows a key row and a switch changed in Settings at once, and has the Settings key", async () => {
		await openDemo(true, `localStorage.setItem("timber-phone-terminal-tap-cursor", "off"); localStorage.setItem("timber-phone-key-row", JSON.stringify({ on: false }));`);
		await openWorktree();
		await until(`document.querySelector(".under button[data-session]")`, "the sessions showed");
		await tap(".under button[data-session]");
		await until(`document.querySelector(".under .xterm-screen")`, "the terminal drew");
		await tap(".under .text-size-open");
		await tap(`.under [data-text-size=bigger]`);
		const size = await evaluate<string>(`localStorage.getItem("timber-phone-terminal-text-size")`);
		await check("terminal");
		expect(await evaluate(`localStorage.getItem("timber-phone-terminal-text-size")`)).toBe(size);
		expect(await evaluate(`document.querySelector(".under .text-size-open").getAttribute("aria-expanded")`)).toBe("true");
		// The default row has no Settings key.
		expect(await evaluate(`document.querySelector(".under [data-key=settings]")`)).toBeNull();
		expect(await evaluate(`document.querySelector(".under .cursor-ring")`)).toBeNull();

		await tap(".under .settings-gear");
		await onScreen("settings");
		await tap("[data-key-row-switch] [role=switch]");
		await tap(`[data-action="change-keys"]`);
		await tap(`[data-add="settings"]`);
		await tap("[data-tap-cursor] [role=switch]");
		await tap(".settings-over .back");
		await gone();
		await until(`document.querySelector(".under [data-key=settings]")`, "the key showed");
		// Tap to move the cursor, turned on there, has its ring on the terminal underneath.
		await until(`document.querySelector(".under .cursor-ring")`, "the cursor's ring showed");

		// The key is last, before the keyboard button, and opens Settings.
		await evaluate(`void (document.querySelector(".under .key-row").scrollLeft = 10000)`);
		await tap(".under [data-key=settings]");
		await onScreen("settings");
		await tap(".settings-over .back");
		await gone();
		await onScreen("terminal");
	});

	const openTerminal = async () => {
		await openWorktree();
		await until(`document.querySelector(".under button[data-session]")`, "the sessions showed");
		await tap(".under button[data-session]");
		await until(`document.querySelector(".under .xterm-rows")?.textContent.trim()`, "the terminal drew");
	};
	const changeSwitch = async (name: string) => {
		await tap(".under .settings-gear");
		await onScreen("settings");
		await tap(`[${name}] [role=switch]`);
		await tap(".settings-over .back");
		await gone();
		await until(`document.querySelector(".under .xterm-rows")?.textContent.trim()`, "the terminal drew again");
	};

	test("a switch changed over a terminal keeps its place in it, and selected text is let go", async () => {
		await openDemo(true);
		await openTerminal();
		await tap(".under .text-size-open");
		for (let step = 0; step < 6; step++) await tap(".under [data-text-size=bigger]");
		// On a phone this short the pane holds less than the program's screen has drawn. Of another width, or the page reads
		// the lost height as an open keyboard, and the header's gear goes (issue 1490).
		await phone!.resize(340, 380);
		const pane = `document.querySelector(".under .terminal-pane")`;
		await until(`${pane}.scrollHeight > ${pane}.clientHeight + 40`, "the pane could scroll");
		await Bun.sleep(300);
		await evaluate(`void (${pane}.scrollTop = 0)`);
		await Bun.sleep(300);
		await changeSwitch("data-tap-cursor");
		await Bun.sleep(500);
		expect(await evaluate(`${pane}.scrollTop`)).toBe(0);

		const point = await evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(".under .xterm-rows > div").getBoundingClientRect(); return { x: box.left + 20, y: box.top + box.height / 2 }; })()`);
		await phone!.finger.down(point);
		await until(`document.querySelector(".under .selection-bar")`, "the text was selected");
		await phone!.finger.up();
		await changeSwitch("data-tap-cursor");
		expect(await evaluate(`[document.querySelector(".under .selection-bar"), document.querySelector(".under .terminal-input").closest("[inert]")]`)).toEqual([null, null]);
	});

	test("where the browser refuses writes, the keys arranged over the terminal stay arranged (a private tab)", async () => {
		await openDemo(true, `localStorage.setItem("timber-phone-key-row", JSON.stringify({ on: true })); Storage.prototype.setItem = () => { throw new Error("full"); };`);
		await openTerminal();
		const point = await evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(".under [data-key=enter]").getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
		await phone!.finger.down(point);
		await until(`document.querySelector(".under [data-arranging]")`, "the keys could be moved");
		await phone!.finger.up();
		await tap(`.under [aria-label="Remove Enter key"]`);
		await tap(".under [data-action=done]");
		await until(`document.querySelector(".under [data-arranging]") === null`, "arranging ended");
		expect(await evaluate(`document.querySelector(".under [data-key=enter]")`)).toBeNull();
	});
});
