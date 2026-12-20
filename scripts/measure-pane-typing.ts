// Measures how long typing in the focused pane takes to show while the other panes stream output (issue 842), in a
// real browser over the mock engine, and prints the numbers. It asserts nothing: speed depends on the machine, so it
// is run by hand and its numbers are recorded in docs/verification/842-unfocused-panes-redraw-less-often.md.
//   bun scripts/measure-pane-typing.ts [pane counts...]          (default: 1 4 8)
//   TIMBER_APP_TEST_BROWSER=webkit xvfb-run -a bun scripts/measure-pane-typing.ts
// One worktree is split into that many panes, each with its own session. Every pane but the focused one gets 40
// colored lines of about 100 characters, each followed by a spinner line drawn over, every 16 ms, as a busy agent
// prints. Then 60 presses are typed in the focused pane, 120 ms apart. A press's delay runs from its key event to
// the second frame after its echo reached the window, by when xterm has drawn it. The mock engine echoes at once,
// so the delay is the window's own work: no pseudo terminal or main process is in it. It is a browser, not the
// desktop app. Needs Chrome, or WebKitWebDriver for WebKit (see tests/support/browser.ts).
import { type BrowserPage, browserPath, openSidebarPage, testBrowser } from "../tests/support/browser";

if (browserPath === null) {
	console.error("No browser was found, so nothing was measured.");
	process.exit(1);
}

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PRESSES = 60;

/** Opens the sidebar page with one worktree split into `panes` panes, the last one focused. */
async function openPanes(panes: number): Promise<BrowserPage> {
	const page = await openSidebarPage();
	await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
	await page.evaluate(`(async () => {
		const store = ${STORE};
		const { repository, worktree } = store.getState().selection;
		const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
		await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
	})()`);
	await page.until(`document.querySelector(".terminal-screen .xterm-helper-textarea") === document.activeElement`, "the first terminal has the keyboard");
	for (let pane = 1; pane < panes; pane++) {
		await page.press("D", "ctrlShift");
		await page.until(`document.querySelectorAll(".terminal-screen .xterm-screen").length === ${pane + 1}`, `pane ${pane + 1} showed`);
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea")`, "the new pane has the keyboard");
	}
	return page;
}

/** Streams into every pane but the focused one, and notes each press's delay in `window.measure.delays`. */
const START = `(() => {
	const store = ${STORE};
	const engine = ${ENGINE};
	const worktree = store.getState().selection.worktree;
	const focused = store.getState().shownSessions[worktree];
	const others = store.getState().terminals.filter(session => session.worktree === worktree && session.id !== focused).map(session => session.id);
	let line = 0;
	const chunk = () => {
		let text = "";
		for (let i = 0; i < 40; i++) {
			line += 1;
			text += "\\x1b[32m+\\x1b[0m \\x1b[1mline " + line + "\\x1b[0m streaming output from a busy agent, with some \\x1b[36mcolor\\x1b[0m and more text here\\r\\n";
			text += "\\x1b[2K\\x1b[33m" + "|/-\\\\"[line % 4] + "\\x1b[0m working " + line + "\\r\\x1b[1A\\x1b[1B";
		}
		return text;
	};
	window.measure = { delays: [], flood: setInterval(() => { for (const id of others) engine.printInto(id, chunk()); }, 16) };
	let pressed = 0;
	for (const type of ["keydown", "input"]) document.addEventListener(type, event => { if (pressed === 0) pressed = event.timeStamp; }, { capture: true });
	engine.onTerminalOutput(part => {
		if (part.id !== focused || !part.data.includes("x") || pressed === 0) return;
		const at = pressed;
		pressed = 0;
		requestAnimationFrame(() => requestAnimationFrame(() => window.measure.delays.push(performance.now() - at)));
	});
})()`;

async function measure(panes: number): Promise<string> {
	const page = await openPanes(panes);
	try {
		await page.evaluate(START);
		await Bun.sleep(1000);
		for (let press = 0; press < PRESSES; press++) {
			await page.type("x");
			await Bun.sleep(120);
		}
		await Bun.sleep(500);
		const delays = await page.evaluate<number[]>(`(() => { clearInterval(window.measure.flood); return window.measure.delays; })()`);
		const sorted = [...delays].sort((a, b) => a - b);
		const at = (fraction: number) => (sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? Number.NaN).toFixed(1);
		return `${testBrowser}, ${panes} panes (${panes - 1} streaming): ${sorted.length} presses, median ${at(0.5)} ms, p90 ${at(0.9)} ms, max ${at(1)} ms`;
	} finally {
		await page.close();
	}
}

const counts = process.argv.slice(2).map(Number);
for (const panes of counts.length > 0 ? counts : [1, 4, 8]) console.log(await measure(panes));
process.exit(0);
