import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Dialogs take the height of what they show, up to the window's (issue 1485):
 * a tall window shows a long list whole, a short one scrolls what is between
 * the header and the buttons, and neither is ever out of view. New worktree
 * and Start work have their own tests (./worktree-dialog-height-browser.test.ts).
 * Layout needs a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const DIALOG = `document.querySelector("dialog[open]")`;

interface Layout {
	/** The classes of what scrolls in the dialog, itself included. */
	scrolls: string[];
	headerInside: boolean;
	buttonsInside: boolean;
	page: number;
	height: number;
}

const LAYOUT = `(() => {
	const dialog = ${DIALOG};
	const box = dialog.getBoundingClientRect();
	const inside = element => {
		const seen = element.getBoundingClientRect();
		return seen.top >= Math.max(0, box.top) - 0.5 && seen.bottom <= Math.min(innerHeight, box.bottom) + 0.5;
	};
	return {
		scrolls: [dialog, ...dialog.querySelectorAll("*")]
			.filter(element => /auto|scroll/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight + 1)
			.map(element => element.classList[0]),
		headerInside: inside(dialog.querySelector(".dialog-title")),
		buttonsInside: [...dialog.querySelectorAll(".dialog-buttons button")].every(inside),
		page: document.scrollingElement.scrollHeight,
		height: box.height,
	};
})()`;

/** Open Discard for `count` files of the first repository's second worktree. */
const discard = (count: number) => `(async () => {
	const store = ${STORE};
	const repository = store.getState().repositories[0];
	const worktree = repository.worktrees[1];
	const files = Array.from({ length: ${count} }, (_, index) => ({ change: { area: "unstaged", kind: "modified", path: "src/file" + index + ".ts", previousPath: null }, patch: "" }));
	${ENGINE}.setFileChanges(worktree.path, files);
	store.select(worktree.id);
	store.showSidePanel("changes");
	await store.readChanges(repository.path, worktree.id);
	await store.compareChanges("uncommitted");
	store.openDialog({ kind: "discard-files", repository: repository.path, worktree: worktree.id, files: files.map(file => ({ area: "unstaged", path: file.change.path, previousPath: null })) });
})()`;

const open = (request: string) => `(() => {
	const repository = ${STORE}.getState().repositories[0];
	const worktree = repository.worktrees[1];
	${STORE}.openDialog(${request});
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("dialogs fit their content up to the window", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1280, 1200);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 30_000);

	afterEach(async () => {
		await page.evaluate(`${STORE}.closeDialog()`);
	});

	const layout = () => page.evaluate<Layout>(LAYOUT);
	const shown = (selector: string) => page.until(`${DIALOG}?.querySelector(${JSON.stringify(selector)}) != null`, `${selector} showed`);
	const fits = { scrolls: [], headerInside: true, buttonsInside: true, page: 1200 };

	test("a tall window shows a list of 20 files whole, and a short one scrolls it between the header and the buttons", async () => {
		await page.evaluate(discard(20));
		await shown(".discard-files");
		expect(await layout()).toMatchObject(fits);
		await page.resize(1280, 600);
		expect(await layout()).toMatchObject({ scrolls: ["dialog-body"], headerInside: true, buttonsInside: true, page: 600 });
	}, 30_000);

	test("hundreds of files scroll, their command too, and never push the buttons out of view", async () => {
		await page.evaluate(discard(400));
		await shown(".discard-files");
		for (const height of [1200, 600]) {
			await page.resize(1280, height);
			expect({ window: height, ...await layout() }).toMatchObject({ scrolls: ["dialog-body", "dialog-foot-text"], headerInside: true, buttonsInside: true, page: height });
		}
	}, 30_000);

	test("a long command takes the room its fields leave", async () => {
		const chop = { name: "long", kind: "command", text: "echo one\n".repeat(40), description: "", agent: null, repository: null, sound: null };
		await page.evaluate(open(`{ kind: "approve-chop", repository: repository.path, worktree: worktree.id, path: ".timber/chops.toml", chop: ${JSON.stringify(chop)} }`));
		await shown(".dialog-command");
		expect(await layout()).toMatchObject(fits);
	}, 30_000);

	test("a preview that fits the window shows whole", async () => {
		await page.evaluate(open(`{ kind: "send-prompt", repository: repository.path, worktree: worktree.id, chop: "none", text: "line\\n".repeat(40) }`));
		await shown(".review-preview");
		expect(await layout()).toMatchObject(fits);
		await page.resize(1280, 600);
		expect(await layout()).toMatchObject({ scrolls: ["dialog-body"], headerInside: true, buttonsInside: true, page: 600 });
	}, 30_000);

	test("Dispatch and Plan are as tall as what they show, and scroll only their body in a short window", async () => {
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: true })`);
		for (const kind of ["dispatch-issues", "plan-orchestrator"]) {
			await page.resize(1280, 1200);
			await page.evaluate(`${STORE}.openDialog({ kind: ${JSON.stringify(kind)}, repository: ${TIMBER} })`);
			await shown(".dialog-foot");
			await page.until(`!${DIALOG}.querySelector(".dialog-body [role=status]")?.textContent.startsWith("Reading")`, "it read");
			expect({ kind, ...await layout() }).toMatchObject({ kind, ...fits });
			await page.resize(1280, 560);
			const short = await layout();
			expect({ kind, ...short }).toMatchObject({ kind, headerInside: true, buttonsInside: true, page: 560 });
			expect(short.scrolls.filter(name => name !== "dialog-body")).toEqual([]);
			await page.evaluate(`${STORE}.closeDialog()`);
		}
	}, 60_000);

	test("a height the person set is kept, also below the worktree dialog's least", async () => {
		await page.evaluate(discard(20));
		await shown(".discard-files");
		const edge = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${DIALOG}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.bottom - 1 }; })()`);
		await page.dragTo(edge, { x: edge.x, y: edge.y - 600 });
		await page.release();
		const sized = await layout();
		expect(sized.height).toBe(272);
		expect(sized).toMatchObject({ headerInside: true, buttonsInside: true });
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`${DIALOG} === null`, "it closed");
		await page.evaluate(discard(20));
		await page.until(`${DIALOG}?.getBoundingClientRect().height === 272`, "it opened at the height it was left");
	}, 30_000);

	test("notes and commands to start next share the footer's room with the buttons, at the least height too", async () => {
		await page.evaluate(discard(20));
		await shown(".discard-files");
		// As the worktree dialogs' follow-ups add them, two after the command.
		await page.evaluate(`(() => {
			const text = ${DIALOG}.querySelector(".dialog-foot-text");
			for (let index = 0; index < 2; index++) text.insertAdjacentHTML("beforeend", '<p class="dialog-note">Starts once the worktree exists.</p><pre class="dialog-command">' + "timber start an-agent\\n".repeat(20) + "</pre>");
		})()`);
		for (const height of [1200, 600]) {
			await page.resize(1280, height);
			expect({ window: height, ...await layout() }).toMatchObject({ headerInside: true, buttonsInside: true, page: height });
		}
		const edge = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${DIALOG}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.bottom - 1 }; })()`);
		await page.dragTo(edge, { x: edge.x, y: edge.y - 500 });
		await page.release();
		expect(await layout()).toMatchObject({ height: 272, headerInside: true, buttonsInside: true });
	}, 30_000);

	test("a dialog made small still shows its command, also with a failure and a long title", async () => {
		await page.evaluate(discard(20));
		await shown(".discard-files");
		await page.evaluate(`(() => { ${ENGINE}.discardFiles = async () => ({ outcome: "failed", command: "git restore", message: "Stopped for the test. ".repeat(100) }); })()`);
		const edge = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${DIALOG}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.bottom - 1 }; })()`);
		await page.dragTo(edge, { x: edge.x, y: edge.y - 600 });
		await page.release();
		await page.evaluate(`${DIALOG}.querySelector(".dialog-buttons button:last-child").click()`);
		await shown(".dialog-status");
		/** How much of the command shows, and whether the fields start under the title. */
		const seen = () => page.evaluate<{ command: number; apart: boolean }>(`(() => {
			const dialog = ${DIALOG};
			const text = dialog.querySelector(".dialog-foot-text").getBoundingClientRect();
			const command = dialog.querySelector(".dialog-foot-text .dialog-command").getBoundingClientRect();
			const title = dialog.querySelector(".dialog-title").getBoundingClientRect();
			const body = dialog.querySelector(".dialog-body").getBoundingClientRect();
			return { command: Math.min(text.bottom, command.bottom) - Math.max(text.top, command.top), apart: body.top >= title.bottom - 0.5 };
		})()`);
		expect((await seen()).command).toBeGreaterThanOrEqual(14);
		await page.evaluate(`${DIALOG}.querySelector(".dialog-title").textContent = "a-very-long-branch-name ".repeat(5)`);
		const long = await seen();
		expect(long.command).toBeGreaterThanOrEqual(14);
		expect(long.apart).toBe(true);
		expect(await layout()).toMatchObject({ height: 272, buttonsInside: true });
	}, 30_000);

	test("the Slack callers' filter stays over its people", async () => {
		await page.resize(1280, 600);
		await page.evaluate(open(`{ kind: "slack-callers", repository: repository.path, bot: "slack-fixer" }`));
		await shown(".slack-callers-list");
		await page.evaluate(`(() => {
			const list = ${DIALOG}.querySelector(".slack-callers-list");
			for (let index = 0; index < 100; index++) list.insertAdjacentHTML("beforeend", '<label class="review-agent">Person ' + index + "</label>");
			${DIALOG}.querySelector(".dialog-body").scrollTop = 10000;
		})()`);
		expect(await page.evaluate<boolean>(`(() => {
			const field = ${DIALOG}.querySelector(".slack-callers-filter input").getBoundingClientRect();
			return ${DIALOG}.querySelector(".slack-callers-filter").contains(document.elementFromPoint(field.x + 5, field.y + 5)) && field.top >= ${DIALOG}.querySelector(".dialog-body").getBoundingClientRect().top - 0.5;
		})()`)).toBe(true);
		expect(await layout()).toMatchObject({ scrolls: ["dialog-body"], headerInside: true, buttonsInside: true, page: 600 });
	}, 30_000);

	test("a dialog that scrolls as a whole keeps its title over it", async () => {
		await page.resize(1280, 420);
		await page.evaluate(`${STORE}.openDialog({ kind: "connect-phone" })`);
		await shown(".dialog-foot");
		expect((await layout()).scrolls).toEqual(["dialog"]);
		await page.evaluate(`${DIALOG}.scrollTop = ${DIALOG}.scrollHeight`);
		expect(await layout()).toMatchObject({ headerInside: true, buttonsInside: true, page: 420 });
	}, 30_000);

	test("Connect a computer, too tall for a short window, keeps its title over it (issue 1647)", async () => {
		await page.resize(1280, 405);
		await page.evaluate(`${STORE}.openDialog({ kind: "connect-phone", device: "computer" })`);
		await shown(".connect-computer");
		expect((await layout()).scrolls).toEqual(["dialog"]);
		await page.evaluate(`${DIALOG}.scrollTop = ${DIALOG}.scrollHeight`);
		expect(await layout()).toMatchObject({ headerInside: true, buttonsInside: true, page: 405 });
	}, 30_000);

	test("a paused rebase's many files scroll by themselves, in what the ways on leave", async () => {
		await page.evaluate(`(() => {
			const store = ${STORE};
			const repository = store.getState().repositories.find(candidate => candidate.path === ${TIMBER});
			const worktree = repository.worktrees.find(candidate => candidate.path === "/work/timber-worktrees/fix-macos-portability");
			${ENGINE}.endRebaseResults("conflicts");
			store.openDialog({ kind: "rebase-worktree", repository: repository.path, worktree: worktree.id });
		})()`);
		await page.until(`${DIALOG}?.querySelector("button[type=submit]:not([disabled])") != null`, "Rebase can run");
		await page.evaluate(`${DIALOG}.querySelector("button[type=submit]").click()`);
		await shown(".rebase-conflicts");
		await page.evaluate(`(() => {
			const list = ${DIALOG}.querySelector(".rebase-conflicts");
			for (let index = 0; index < 300; index++) list.insertAdjacentHTML("beforeend", "<li>src/file" + index + ".ts</li>");
		})()`);
		expect(await layout()).toMatchObject({ scrolls: ["rebase-conflicts"], headerInside: true, buttonsInside: true, page: 1200 });
		await page.resize(1280, 600);
		expect(await layout()).toMatchObject({ scrolls: ["dialog-body", "rebase-conflicts"], headerInside: true, buttonsInside: true, page: 600 });
	}, 30_000);
});
