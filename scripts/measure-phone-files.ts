// Measures the phone's Files tab on a real worktree of 20,000 files in nested folders (issue 915), in headless Chrome
// over the real bridge, and prints the numbers. It asserts nothing: speed depends on the machine, so it is run by
// hand and its numbers are recorded in docs/phone.md, never checked by a test.
//   bun scripts/measure-phone-files.ts
// It builds the phone page into a temporary folder, makes a temporary git repository, and removes both when done.
// The browser is headless Chrome on this computer, not a phone. Needs Chrome (see tests/support/browser.ts).
import { cpus } from "node:os";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { createWorktreeFileList } from "../src/bun/worktree-file-list";
import { createWorktreeFolders } from "../src/bun/worktree-folders";
import { createWorktreeTextSearch } from "../src/bun/worktree-text-search";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { Repository } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "../tests/support/browser";
import { closeOpenBrowsers } from "../tests/support/open-browsers";
import { otherReads } from "../tests/support/phone";

if (browserPath === null) {
	console.error("No Chrome was found, so nothing was measured.");
	process.exit(1);
}

const projectRoot = resolve(import.meta.dirname, "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-measure-phone-files-")));
const repositoryPath = join(root, "big");

function git(...args: string[]): void {
	const run = Bun.spawnSync(["git", "-c", "user.name=measure", "-c", "user.email=measure@example.com", ...args], { cwd: repositoryPath, stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
}

/** 20 folders of 1,000 files, a unique line in one file for the text search. */
function makeFiles(): void {
	mkdirSync(repositoryPath);
	git("init", "-q", "--initial-branch=main");
	for (let folder = 0; folder < 20; folder += 1) {
		const name = join(repositoryPath, "packages", `p${String(folder).padStart(2, "0")}`);
		mkdirSync(name, { recursive: true });
		const count = 1000;
		for (let file = 0; file < count; file += 1) {
			const number = folder * 1000 + file;
			writeFileSync(join(name, `module${String(number).padStart(5, "0")}.ts`), number === 18_500 ? "export const marker = 'measure-needle-7q';\n" : `export const value${number} = ${number};\n`);
		}
	}
	git("add", ".");
	git("commit", "-q", "-m", "files");
}

const base = sampleRepositories[0]!;
const repository: Repository = { ...base, path: repositoryPath, available: true, failure: null, worktrees: [{ ...base.worktrees[0]!, path: repositoryPath }] };
const findRepository = async (path: string) => path === repositoryPath ? repository : null;

/** Runs a measurement in the page: `start` arms it, and the page answers `window.measured` once it ended. */
async function measure(phone: PhonePage, name: string, arm: string, act: () => Promise<void> = async () => undefined): Promise<number> {
	await phone.evaluate(`window.measured = null; ${arm}`);
	await act();
	await phone.until(`window.measured !== null`, `${name} ended`);
	return phone.evaluate<number>(`window.measured`);
}

/** The page's own clock, from `event` (captured before the page's own handlers) until `done` is true after two frames. */
const timedFrom = (event: string, target: string, done: string) => `
	(() => {
		const element = document.querySelector(${JSON.stringify(target)});
		element.addEventListener(${JSON.stringify(event)}, () => {
			const started = performance.now();
			const look = () => {
				if (${done}) requestAnimationFrame(() => requestAnimationFrame(() => { window.measured = performance.now() - started; }));
				else requestAnimationFrame(look);
			};
			look();
		}, { capture: true, once: true });
	})()`;

/** How long the desktop side took to list the folder it listed last: Git is asked which entries it ignores. */
let lastFolderRead = 0;

async function main(): Promise<void> {
	makeFiles();
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: join(root, "page"), emptyOutDir: true } });
	mkdirSync(join(root, "store"));
	const folders = createWorktreeFolders({ findRepository });
	const fileList = createWorktreeFileList({ findRepository });
	const textSearch = createWorktreeTextSearch({ findRepository });
	const bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder: join(root, "page"), log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Measure" }),
		handlers: {
			listRepositories: async () => [repository], listTerminals: async () => [], ...otherReads,
			readShowIgnoredFiles: async () => false,
			listWorktreeFolder: async request => {
				const started = performance.now();
				const answer = await folders.list(request);
				lastFolderRead = performance.now() - started;
				return answer;
			},
			listWorktreeFiles: request => fileList.list(request),
			searchWorktreeText: request => textSearch.search(request),
		},
	});
	const phone = await openPhonePage(bridge.newOffer().link);
	try {
		await phone.until(`document.querySelector("[data-screen=confirm]")`, "Confirm showed");
		await phone.tap(".button-main");
		await phone.until(`[...document.querySelectorAll("button[data-path]")].some(row => row.dataset.path === ${JSON.stringify(repositoryPath)})`, "the worktree showed");
		await phone.tap(`button[data-path=${JSON.stringify(repositoryPath)}]`);
		await phone.until(`document.querySelector("[data-screen=worktree]")`, "the worktree screen showed");
		await phone.tap(".tabs .tab:nth-child(3)");
		await phone.until(`document.querySelector("button[data-tree-path='packages']")`, "the tree was read");
		// The tree draws only the rows near the screen, so rows are counted by the tree's own count, not by looking for them.
		const rowsOf = () => phone.evaluate<number>(`Number(document.querySelector("[data-list=tree]").dataset.rows)`);
		const nodesOf = () => phone.evaluate<number>(`document.querySelectorAll("[data-list=tree] .tree-row").length`);
		const start = await rowsOf();
		await phone.tap(`button[data-tree-path="packages"]`);
		await phone.until(`Number(document.querySelector("[data-list=tree]").dataset.rows) === ${start + 20}`, "20 folders showed");

		// Five folders of 1,000 entries open, the last first so each is near the top where it is drawn: 5,000 more rows are in the tree when the sixth opens.
		for (let folder = 5; folder >= 1; folder -= 1) {
			const name = `packages/p${String(folder).padStart(2, "0")}`;
			await phone.tap(`button[data-tree-path="${name}"]`);
			await phone.until(`Number(document.querySelector("[data-list=tree]").dataset.rows) === ${start + 20 + 1000 * (6 - folder)}`, `${name} showed`);
		}
		const rows = await rowsOf();
		const nodes = await nodesOf();
		const opened = `packages/p00/module00000.ts`;
		const open = await measure(phone, "the sixth folder opening", timedFrom("click", "button[data-tree-path='packages/p00']", `Number(document.querySelector("[data-list=tree]").dataset.rows) === ${rows + 1000} && document.querySelector("button[data-tree-path='${opened}']")`), () => phone.tap(`button[data-tree-path="packages/p00"]`));
		const folderRead = lastFolderRead;
		const rowsAfter = await rowsOf();
		const nodesAfter = await nodesOf();

		// Scroll through the whole tree, a screenful and a half a frame, and keep the longest gap between frames.
		const scrolled = await phone.evaluate<{ longest: number; frames: number }>(`new Promise(done => {
			const pane = document.querySelector("[data-scroller=tree]"); pane.scrollTop = 0;
			let last = performance.now(); let longest = 0; let frames = 0;
			const step = () => {
				const now = performance.now(); longest = Math.max(longest, now - last); last = now; frames += 1;
				pane.scrollTop += 600;
				if (pane.scrollTop + pane.clientHeight < pane.scrollHeight - 1) requestAnimationFrame(step);
				else done({ longest, frames });
			};
			requestAnimationFrame(step);
		})`);
		const scroll = scrolled.longest;
		const { frames } = scrolled;

		// A letter typed in the search by name, to the matches being drawn.
		await phone.tap("[data-panel=files] input");
		await phone.until(`document.querySelector("[data-list=matches]")`, "the search opened");
		await phone.until(`document.querySelector("[data-list=matches] .empty, [data-list=matches] [data-file-path]")`, "the list was drawn");
		const typed = async (text: string): Promise<number> => {
			await phone.evaluate(`window.measured = null; ${timedFrom("input", "[data-panel=files] input", `document.querySelector("[data-list=matches] [data-file-path]") && document.querySelector("[data-list=matches] [data-file-path]").dataset.filePath.includes(${JSON.stringify(text)})`)}`);
			await phone.type(text.slice(-1));
			await phone.until(`window.measured !== null`, `matches for ${text} were drawn`);
			return phone.evaluate<number>(`window.measured`);
		};
		await phone.type("m");
		const first = await typed("mo");
		const second = await typed("mod");
		const third = await typed("modu");

		// The text search: the typing's pause (300 ms) is part of what the person waits, and is told apart.
		await phone.tap("[data-panel=files] [data-mode=text]");
		await phone.tap("[data-panel=files] input");
		await phone.evaluate(`(() => { const input = document.querySelector("[data-panel=files] input"); input.focus(); input.setSelectionRange(0, input.value.length); })()`);
		await phone.evaluate(`window.measured = null; ${timedFrom("input", "[data-panel=files] input", `document.querySelector("[data-label=count]")?.textContent === "1 match in 1 file"`)}`);
		await phone.type("measure-needle-7q");
		await phone.until(`window.measured !== null`, "the text was found");
		const text = await phone.evaluate<number>(`window.measured`);

		const machine = cpus()[0]?.model ?? "unknown";
		console.log(`Phone Files tab on a worktree of 20,000 files; ${rows} rows in the tree, ${rowsAfter} after the sixth folder opened (${nodes} and ${nodesAfter} row nodes in the page, as the tree draws only the rows near the screen).`);
		console.log(`Machine: ${machine}, ${cpus().length} threads; headless Chrome on a desktop computer, not a phone.`);
		console.log(`Open a folder of 1,000 entries with ${rows} rows already in the tree: ${open.toFixed(0)} ms from the tap, as the page's own click handler starts, to two frames after the folder's rows are listed and its first row is drawn; ${folderRead.toFixed(0)} ms of it the desktop side listing the folder (a read of it and Git's check of which entries it ignores), the rest the page.`);
		console.log(`Scroll through ${rowsAfter} rows (${frames} frames, 600 px a frame): longest gap between two frames ${scroll.toFixed(1)} ms.`);
		console.log(`A typed letter to the matches by name, over 20,000 files: ${first.toFixed(0)}, ${second.toFixed(0)}, ${third.toFixed(0)} ms (three letters).`);
		console.log(`A text search over 20,000 files: ${text.toFixed(0)} ms from the last letter typed to the result drawn, 300 ms of it the pause before the search is sent.`);
	} finally {
		await phone.close();
		// The Chrome the page was in stays until it is closed too.
		await closeOpenBrowsers();
		bridge.stop();
	}
}

try {
	await main();
} finally {
	rmSync(root, { recursive: true, force: true });
}
