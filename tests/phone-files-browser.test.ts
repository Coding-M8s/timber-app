import { describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MAX_PHONE_IMAGE_BYTES } from "../src/shared/phone/files-params";
import { fingerprint, git, realTimber } from "./support/timber";
import { browserPath } from "./support/browser";
import { onScreen, pairWith, phone, primary, realHandlers, repositories, root, setUpPhonePage, showIgnoredFiles, startBridge } from "./support/phone-page";

setUpPhonePage();

/*
 * The Goal of issue 822: the Files tab and the File screen, against the same chain as ./phone-page-browser.test.ts,
 * on a real worktree: a tree with ignored files as the desktop's setting says, a search by name, a preview with colors
 * and pictures, and nothing outside the worktree.
 */

/** A 1 by 1 PNG. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

describe.skipIf(browserPath === null || realTimber === null)("the phone page's Files tab", () => {
	let made = 0;

	/** A new worktree of `sample` holding committed files, with `extra` files left untracked. */
	async function makeWorktree(files: Record<string, string | Buffer>, extra: Record<string, string | Buffer> = {}): Promise<string> {
		made += 1;
		const path = join(root, "sample-worktrees", `files-${made}`);
		git(primary, "worktree", "add", "-q", "-b", `files/${made}`, path);
		const put = (all: Record<string, string | Buffer>) => {
			for (const [name, content] of Object.entries(all)) {
				mkdirSync(dirname(join(path, name)), { recursive: true });
				writeFileSync(join(path, name), content);
			}
		};
		put(files);
		git(path, "add", ".");
		git(path, "commit", "-q", "-m", "files");
		put(extra);
		await repositories.list();
		return path;
	}

	/** Opens the phone on the worktree's Files tab. */
	async function openFiles(worktree: string, options: Parameters<typeof startBridge>[0] = {}) {
		const { link } = startBridge(options);
		await pairWith(link());
		await onScreen("workspace");
		const row = `document.querySelector(${JSON.stringify(`button[data-path=${JSON.stringify(worktree)}]`)})`;
		const deadline = Date.now() + 20_000;
		while (!(await phone!.evaluate<boolean>(`Boolean(${row})`))) {
			if (Date.now() > deadline) throw new Error("Never happened: the worktree showed");
			await Bun.sleep(50);
		}
		await phone!.tap(`button[data-path=${JSON.stringify(worktree)}]`);
		await onScreen("worktree");
		await phone!.tap(".tabs .tab:nth-child(3)");
		await phone!.until(`document.querySelector("[data-panel=files] button[data-tree-path]")`, "the tree was read");
	}

	const treeRows = () => phone!.evaluate<{ path: string; kind: string; ignored: boolean; expanded: string | null; left: number; height: number }[]>(
		`[...document.querySelectorAll("[data-panel=files] button[data-tree-path]")].map(row => ({
			path: row.dataset.treePath, kind: row.dataset.kind, ignored: row.dataset.ignored === "true", expanded: row.getAttribute("aria-expanded"),
			left: parseFloat(getComputedStyle(row).paddingLeft), height: row.getBoundingClientRect().height,
		}))`,
	);
	const treePaths = async () => (await treeRows()).map(row => row.path);
	/** The page never scrolls: its document is the window's height, and the pane is what scrolls. */
	const pageHeights = () => phone!.evaluate<[number, number]>(`[document.scrollingElement.scrollHeight, window.innerHeight]`);

	test("shows the tree, opens folders, previews a colored file, and Back keeps what was open; the page never scrolls", async () => {
		const worktree = await makeWorktree({
			"README.md": "# Hello\n",
			"src/app.ts": "const answer = 42;\nexport function run(): string {\n\treturn \"done\";\n}\n// a comment\n",
			"src/util/deep.txt": "deep\n",
			"logo.png": PIXEL,
			"blob.bin": Buffer.from([0, 1, 2, 0, 255]),
			"huge.txt": Array.from({ length: 21_000 }, (_, index) => `l${index}`).join("\n") + "\n",
			"long.txt": Array.from({ length: 20_000 }, (_, index) => `line ${index + 1}`).join("\n") + "\n",
			".gitignore": "secret.env\nbuild/\n",
		}, { "secret.env": "KEY=value\n", "build/out.txt": "out\n" });
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openFiles(worktree);

		// The worktree's own folder: folders first, no ignored entry, rows at least 44px tall, the page not scrolling.
		const rows = await treeRows();
		expect(rows.map(row => row.path)).toEqual(["src", ".gitignore", "blob.bin", "huge.txt", "logo.png", "long.txt", "README.md", "tracked.txt"]);
		expect(rows.every(row => row.height >= 44)).toBe(true);
		expect(rows[0]).toMatchObject({ kind: "folder", expanded: "false" });
		expect(rows[1]).toMatchObject({ kind: "file", expanded: null });
		const [height, windowHeight] = await pageHeights();
		expect(height).toBe(windowHeight);

		// Open a folder, then one in it: read when opened, indented by level, the chevron turned.
		await phone!.tap(`button[data-tree-path="src"]`);
		await phone!.until(`document.querySelector("button[data-tree-path='src/util']")`, "src was read");
		await phone!.tap(`button[data-tree-path="src/util"]`);
		await phone!.until(`document.querySelector("button[data-tree-path='src/util/deep.txt']")`, "src/util was read");
		const nested = await treeRows();
		expect(nested.map(row => row.path)).toEqual(["src", "src/util", "src/util/deep.txt", "src/app.ts", ".gitignore", "blob.bin", "huge.txt", "logo.png", "long.txt", "README.md", "tracked.txt"]);
		const left = (path: string) => nested.find(row => row.path === path)!.left;
		expect(left("src/util")).toBeGreaterThan(left("src"));
		expect(left("src/util/deep.txt")).toBeGreaterThan(left("src/util"));
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector("button[data-tree-path=src] .chevron")).transform !== "none"`)).toBe(true);

		// The editor's packages are not part of the page's first load: the colors' module loads when a file opens.
		const loaded = () => phone!.evaluate<string[]>(`performance.getEntriesByType("resource").map(entry => entry.name).filter(name => /file-colors/.test(name))`);
		expect(await loaded()).toEqual([]);

		// A file shows plain at once, then colored: a keyword's computed color is not the text's, and is the theme's own.
		await phone!.tap(`button[data-tree-path="src/app.ts"]`);
		await onScreen("file");
		await phone!.until(`document.querySelector("[data-file=text][data-colored=true]")`, "the file was colored");
		expect(await phone!.evaluate(`[document.querySelector("[data-screen=file] h1").textContent, document.querySelector("[data-screen=file] .row-detail").textContent, document.querySelector("[aria-label='Back to Files']") !== null]`)).toEqual(["src/app.ts", "Read-only", true]);
		const colors = await phone!.evaluate<{ keyword: string; plain: string; theme: string; comment: string; lines: number; numbers: string[] }>(`(() => {
			const probe = name => { const element = document.createElement("i"); element.style.color = "var(" + name + ")"; document.body.append(element); const value = getComputedStyle(element).color; element.remove(); return value; };
			const spans = [...document.querySelectorAll(".file-code span")];
			const word = text => spans.find(span => span.textContent === text);
			return {
				keyword: getComputedStyle(word("const")).color,
				plain: getComputedStyle(document.querySelector(".file-code")).color,
				theme: probe("--terminal-magenta"),
				comment: getComputedStyle(spans.find(span => span.textContent.startsWith("// a comment"))).color,
				lines: document.querySelectorAll(".file-line").length,
				numbers: [...document.querySelectorAll(".file-no")].map(each => each.textContent),
			};
		})()`);
		expect((await loaded()).length).toBe(1);
		expect(colors.keyword).not.toBe(colors.plain);
		expect(colors.keyword).toBe(colors.theme);
		expect(colors.comment).not.toBe(colors.plain);
		expect(colors).toMatchObject({ lines: 5, numbers: ["1", "2", "3", "4", "5"] });
		expect((await pageHeights())[0]).toBe((await pageHeights())[1]);

		// Back keeps the open folders, and so does another tab.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await onScreen("worktree");
		expect((await treeRows()).map(row => row.path)).toEqual(nested.map(row => row.path));
		expect((await treeRows()).filter(row => row.expanded === "true").map(row => row.path)).toEqual(["src", "src/util"]);
		await phone!.tap(".tabs .tab:nth-child(2)");
		await phone!.tap(".tabs .tab:nth-child(3)");
		expect((await treeRows()).filter(row => row.expanded === "true").map(row => row.path)).toEqual(["src", "src/util"]);

		// Closing a folder closes the ones in it.
		await phone!.tap(`button[data-tree-path="src"]`);
		expect(await treePaths()).toEqual(["src", ".gitignore", "blob.bin", "huge.txt", "logo.png", "long.txt", "README.md", "tracked.txt"]);

		// A picture draws, with its size.
		await phone!.tap(`button[data-tree-path="logo.png"]`);
		await phone!.until(`document.querySelector("[data-file=image] img")?.complete && document.querySelector("[data-file=image] img").naturalWidth > 0`, "the picture drew");
		expect(await phone!.evaluate(`document.querySelector("[data-file=image] [data-label=picture]").textContent`)).toBe(`PNG · ${PIXEL.length} bytes`);
		await phone!.tap(`button[aria-label="Back to Files"]`);

		// A binary file and a file that is too large say why.
		const notice = async (path: string) => {
			await phone!.tap(`button[data-tree-path=${JSON.stringify(path)}]`);
			await phone!.until(`document.querySelector("[data-file=notice] p") && document.querySelector("[data-file=notice] p").textContent !== "Reading file…"`, "a line showed in place of the file");
			const text = await phone!.evaluate<string>(`document.querySelector("[data-file=notice] p").textContent`);
			await phone!.tap(`button[aria-label="Back to Files"]`);
			return text;
		};
		expect(await notice("blob.bin")).toBe("Binary file, not shown");
		expect(await notice("huge.txt")).toBe("Too large to show: this file is 21,000 lines. The phone shows files up to 1 MB and 20,000 lines.");

		// 20,000 lines: only some are drawn, the pane scrolls, the page does not, and the last line is reachable.
		await phone!.tap(`button[data-tree-path="long.txt"]`);
		await phone!.until(`document.querySelector("[data-file=text] .file-line")`, "the long file drew");
		const drawn = await phone!.evaluate<{ lines: number; all: number; scrollHeight: number; page: [number, number]; overflow: string[] }>(`(() => {
			const pane = document.querySelector(".file-pane");
			return { lines: document.querySelectorAll(".file-line").length, all: Number(document.querySelector(".file-lines").dataset.lines), scrollHeight: pane.scrollHeight,
				page: [document.scrollingElement.scrollHeight, window.innerHeight], overflow: [getComputedStyle(pane).overflowX, getComputedStyle(pane).overflowY] };
		})()`);
		expect(drawn.all).toBe(20_000);
		expect(drawn.lines).toBeGreaterThan(0);
		expect(drawn.lines).toBeLessThan(1000);
		expect(drawn.scrollHeight).toBeGreaterThanOrEqual(20_000 * 20);
		expect(drawn.page[0]).toBe(drawn.page[1]);
		expect(drawn.overflow).toEqual(["auto", "auto"]);
		await phone!.evaluate(`document.querySelector(".file-pane").scrollTop = document.querySelector(".file-pane").scrollHeight`);
		await phone!.until(`[...document.querySelectorAll(".file-line .file-code")].some(line => line.textContent === "line 20000")`, "the last line was drawn");
		expect(await phone!.evaluate<number>(`document.querySelectorAll(".file-line").length`)).toBeLessThan(1000);
		expect((await pageHeights())[0]).toBe((await pageHeights())[1]);

		// Reading changed no file, index, or ref.
		await phone!.tap(`button[aria-label="Back to Files"]`);
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("search finds a file by name, keeps its text through a file, and says when nothing matches", async () => {
		const worktree = await makeWorktree({ "src/alpha.ts": "export {};\n", "docs/alphabet.md": "# A\n", "other.txt": "x\n", ".gitignore": "ignored-alpha.txt\n" }, { "ignored-alpha.txt": "i\n" });
		showIgnoredFiles.value = true;
		await openFiles(worktree);
		await phone!.tap(`[data-panel=files] input`);
		await phone!.type("alpha");
		await phone!.until(`document.querySelector("[data-list=matches] button[data-file-path]")`, "matches showed");
		const matches = () => phone!.evaluate<{ path: string; ignored: boolean; mark: string | null }[]>(`[...document.querySelectorAll("[data-list=matches] button[data-file-path]")].map(row => ({ path: row.dataset.filePath, ignored: row.dataset.ignored === "true", mark: row.querySelector(".ignored-mark")?.textContent ?? null }))`);
		expect(await matches()).toEqual([
			{ path: "src/alpha.ts", ignored: false, mark: null },
			{ path: "docs/alphabet.md", ignored: false, mark: null },
			{ path: "ignored-alpha.txt", ignored: true, mark: "ignored" },
		]);
		// The field is 16px so a phone does not zoom in, and 44px tall.
		expect(await phone!.evaluate(`(() => { const input = document.querySelector("[data-panel=files] input"); const style = getComputedStyle(input); return [style.fontSize, input.getBoundingClientRect().height >= 44, input.autocapitalize, input.getAttribute("autocorrect"), input.spellcheck]; })()`)).toEqual(["16px", true, "none", "off", false]);

		await phone!.tap(`button[data-file-path="src/alpha.ts"]`);
		await onScreen("file");
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await onScreen("worktree");
		expect(await phone!.evaluate(`document.querySelector("[data-panel=files] input").value`)).toBe("alpha");
		expect((await matches()).length).toBe(3);

		await phone!.tap(`[data-panel=files] input`);
		await phone!.type("zzz");
		await phone!.until(`document.querySelector("[data-list=matches] .empty")`, "the no match line showed");
		expect(await phone!.evaluate(`document.querySelector("[data-list=matches] .empty").textContent`)).toBe('No files match "alphazzz".');
		await phone!.tap(`button[aria-label="Clear the search"]`);
		await phone!.until(`document.querySelector("[data-list=tree]")`, "the tree came back");
		showIgnoredFiles.value = false;
	});

	test("ignored entries follow the desktop's setting, read again on each refresh, and are in the dimmer color and marked", async () => {
		const worktree = await makeWorktree({ "a.txt": "a\n", ".gitignore": "secret.env\n" }, { "secret.env": "KEY=value\n" });
		showIgnoredFiles.value = false;
		await openFiles(worktree);
		expect(await treePaths()).toEqual([".gitignore", "a.txt", "tracked.txt"]);

		showIgnoredFiles.value = true;
		await phone!.pullDown("[data-panel=files] .scroller", 300);
		await phone!.until(`document.querySelector("button[data-tree-path='secret.env']")`, "the ignored file showed after a refresh");
		const row = (await treeRows()).find(each => each.path === "secret.env")!;
		expect(row.ignored).toBe(true);
		expect(await phone!.evaluate(`(() => {
			const row = document.querySelector("button[data-tree-path='secret.env']");
			return [getComputedStyle(row).color !== getComputedStyle(document.querySelector("button[data-tree-path='a.txt']")).color, row.querySelector(".visually-hidden").textContent.trim()];
		})()`)).toEqual([true, "ignored"]);
		showIgnoredFiles.value = false;
	});

	test("a link that leads out of the worktree says so, and nothing it leads to is in the page", async () => {
		const worktree = await makeWorktree({ "ok.txt": "ok\n" });
		writeFileSync(join(root, "outside-secret.txt"), "TOP SECRET CONTENTS\n");
		symlinkSync(join(root, "outside-secret.txt"), join(worktree, "leak.txt"));
		await openFiles(worktree);
		await phone!.tap(`button[data-tree-path="leak.txt"]`);
		await phone!.until(`document.querySelector("[data-file=notice] [role=alert]")`, "the refusal showed");
		expect(await phone!.evaluate(`document.querySelector("[data-file=notice] p").textContent`)).toBe("This path leads outside the worktree, so it is not shown.");
		expect(await phone!.evaluate(`document.documentElement.outerHTML.includes("TOP SECRET")`)).toBe(false);
	});

	test("a picture just under the phone's limit draws over the real bridge, one over it says why, and the phone stays connected", async () => {
		// Bytes after a PNG's end are not looked at, so these are whole pictures of their size.
		const sized = (bytes: number) => Buffer.concat([PIXEL, Buffer.alloc(bytes - PIXEL.length, 7)]);
		const worktree = await makeWorktree({ "ok.txt": "ok\n" }, { "near.png": sized(MAX_PHONE_IMAGE_BYTES - 1), "over.png": sized(MAX_PHONE_IMAGE_BYTES + 1) });
		await openFiles(worktree);
		await phone!.tap(`button[data-tree-path="near.png"]`);
		await phone!.until(`document.querySelector("[data-file=image] img")?.naturalWidth > 0`, "the large picture drew");
		await phone!.tap(`button[aria-label="Back to Files"]`);
		await phone!.tap(`button[data-tree-path="over.png"]`);
		await phone!.until(`document.querySelector("[data-file=notice] [role=status]")`, "the line showed in place of the picture");
		expect(await phone!.evaluate(`document.querySelector("[data-file=notice] [role=status]").textContent`)).toContain("The phone shows pictures up to 5 MB.");
		expect(await phone!.evaluate(`document.querySelector("[data-connection]").dataset.connection`)).toBe("connected");
	});

	test("a pull reads the open folders again, and a read that fails keeps what is on screen", async () => {
		const worktree = await makeWorktree({ "src/a.txt": "a\n" });
		const base = realHandlers();
		let failing = false;
		await openFiles(worktree, { handlers: { ...base, listWorktreeFolder: async request => { if (failing) throw new Error("Git went away."); return base.listWorktreeFolder(request); } } });
		await phone!.tap(`button[data-tree-path="src"]`);
		await phone!.until(`document.querySelector("button[data-tree-path='src/a.txt']")`, "src was read");
		writeFileSync(join(worktree, "src", "b.txt"), "b\n");
		await phone!.pullDown("[data-panel=files] .scroller", 300);
		await phone!.until(`document.querySelector("button[data-tree-path='src/b.txt']")`, "the new file showed after a pull");
		failing = true;
		await phone!.pullDown("[data-panel=files] .scroller", 300);
		await phone!.until(`document.querySelector("[data-panel=files] [role=alert]")`, "the problem showed");
		expect(await phone!.evaluate(`[document.querySelector("[data-panel=files] [role=alert]").textContent, document.querySelectorAll("button[data-tree-path^='src/']").length]`)).toEqual(["Git went away.", 2]);
	});
});
