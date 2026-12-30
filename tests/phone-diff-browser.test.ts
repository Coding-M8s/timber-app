import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_DIFF_LINES } from "../src/shared/file-changes";
import { MAX_FILE_BYTES } from "../src/shared/worktree-files";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { parseColor } from "../src/shared/color";
import { listedOrder } from "../src/mainview/changes-format";
import { OPEN_AT_A_TIME } from "../src/phone/diff-fold";
import { MAX_PHONE_IMAGE_BYTES } from "../src/shared/phone/files-params";
import { browserPath } from "./support/browser";
import { png } from "./support/images";
import { fingerprint, git, realTimber } from "./support/timber";
import { fileChanges, onScreen, pairWith, phone, primary, realHandlers, repositories, root, setUpPhonePage, startBridge } from "./support/phone-page";

setUpPhonePage();

/*
 * Issue 816: better diffs on the phone, against the same chain as ./phone-changes-browser.test.ts, in real temporary
 * repositories: syntax colors in the theme's colors, rows for the unchanged lines that open with a tap and read the
 * file's text only then, Previous file and Next file, and the Base comparison.
 */

const rgb = (color: string) => {
	const { r, g, b } = parseColor(color)!;
	return `rgb(${r}, ${g}, ${b})`;
};

const numbered = (count: number, text = (number: number) => `line ${number}`) => Array.from({ length: count }, (_, at) => text(at + 1));

describe.skipIf(browserPath === null || realTimber === null)("the phone page's better diffs", () => {
	let made = 0;

	/** A new worktree of `sample` holding committed files, listed again so the reads find it. */
	async function makeWorktree(files: Record<string, string>): Promise<string> {
		made += 1;
		const path = join(root, "sample-worktrees", `better-${made}`);
		git(primary, "worktree", "add", "-q", "-b", `better/${made}`, path);
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(join(path, name, ".."), { recursive: true });
			writeFileSync(join(path, name), text);
		}
		git(path, "add", ".");
		git(path, "commit", "-q", "-m", "files");
		await repositories.list();
		return path;
	}

	/** Opens the phone on the worktree's Changes tab, with the handlers `change` makes from the real ones. */
	async function openChanges(worktree: string, change: (handlers: ReturnType<typeof realHandlers>) => ReturnType<typeof realHandlers> = handlers => handlers) {
		const { link, bridge } = startBridge({ handlers: change(realHandlers()) });
		await pairWith(link());
		await onScreen("workspace");
		const row = `button[data-path=${JSON.stringify(worktree)}]`;
		const deadline = Date.now() + 20_000;
		while (!(await phone!.evaluate<boolean>(`Boolean(document.querySelector(${JSON.stringify(row)}))`))) {
			if (Date.now() > deadline) throw new Error("Never happened: the worktree showed");
			await Bun.sleep(50);
		}
		await phone!.tap(row);
		await onScreen("worktree");
		await phone!.tap(".tabs .tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-panel=changes]") && !document.querySelector("[data-loading]")`, "the changes were read");
		return bridge;
	}

	const openFile = async (path: string, area = "unstaged") => {
		await phone!.tap(`button[data-file-area=${area}][data-file-path=${JSON.stringify(path)}]`);
		await onScreen("diff");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, `the diff of ${path} showed`);
	};

	const back = async () => {
		await phone!.tap(`button[aria-label="Back to Changes"]`);
		await phone!.until(`document.querySelector("[data-panel=changes] button[data-file-path]")`, "the list was back");
	};

	const diffTexts = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-screen=diff] .diff-inner .diff-line")].map(line => line.querySelector(".diff-text").textContent)`);

	interface Counted { calls: number; base: number; diffs: string[]; answered: string[] }
	const counts = (): Counted => ({ calls: 0, base: 0, diffs: [], answered: [] });

	/** The real handlers with the text and diff reads counted, and the diff reads of the paths in `gates` held until theirs resolves. */
	const counting = (counted: Counted, gates: Record<string, Promise<void>> = {}) => (handlers: ReturnType<typeof realHandlers>) => ({
		...handlers,
		readChangedFile: async (request: Parameters<typeof handlers.readChangedFile>[0]) => {
			counted.calls += 1;
			return handlers.readChangedFile(request);
		},
		readFileChanges: async (request: Parameters<typeof handlers.readFileChanges>[0]) => {
			if (request.compare === "base") counted.base += 1;
			return handlers.readFileChanges(request);
		},
		readFileDiff: async (request: Parameters<typeof handlers.readFileDiff>[0]) => {
			counted.diffs.push(request.file.path);
			await gates[request.file.path];
			const answer = await handlers.readFileDiff(request);
			counted.answered.push(request.file.path);
			return answer;
		},
	});

	const gaps = () => phone!.evaluate<number>(`document.querySelectorAll(".diff-gap").length`);
	/** Whether every line of the diff that is drawn has its syntax colors. */
	const ALL_COLORED = `[...document.querySelectorAll("[data-screen=diff] .diff-line")].every(line => [...line.querySelectorAll(".diff-text span")].some(span => span.className && !span.classList.contains("diff-word")))`;

	test("colors code in the theme's colors in both themes, after drawing it plain, and colors the unchanged lines it opens, and keeps colors out of the first bundle", async () => {
		const worktree = await makeWorktree({ "src/code.ts": "const first = 1;\nconst second = compute(first, 2);\nconst third = 42;\n" });
		writeFileSync(join(worktree, "src", "code.ts"), "const first = 1;\nconst second = compute(first, 3);\nconst third = 42;\n");
		const many = numbered(40, number => `const value${number} = ${number};`);
		writeFileSync(join(worktree, "src", "many.ts"), `${many.join("\n")}\n`);
		git(worktree, "add", "src/many.ts");
		git(worktree, "commit", "-q", "-m", "many");
		many[19] = "const value20 = 2000;";
		writeFileSync(join(worktree, "src", "many.ts"), `${many.join("\n")}\n`);
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		// The first bundle is the page's scripts at load: none of them is the colors' chunk, which comes with the first diff.
		expect(await phone!.evaluate<string[]>(`performance.getEntriesByType("resource").map(entry => entry.name).filter(name => /diff-color-chunk/.test(name))`)).toEqual([]);
		for (const [scheme, theme] of [["light", DEFAULT_LIGHT_THEME], ["dark", DEFAULT_DARK_THEME]] as const) {
			await phone!.colorScheme(scheme);
			await openFile("src/code.ts");
			const keyword = `(() => { const word = [...document.querySelectorAll(".diff-text span")].find(span => span.textContent === "const"); return word ? getComputedStyle(word).color : "none"; })()`;
			await phone!.until(`${keyword} === ${JSON.stringify(rgb(theme.terminal.magenta))}`, `keywords were drawn in ${theme.name}'s magenta`);
			// The same color as the variable the stylesheet gives the terminal, so a theme change recolors both.
			expect(await phone!.evaluate(`(() => { const probe = document.createElement("i"); probe.style.color = "var(--terminal-magenta)"; document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; })()`)).toBe(rgb(theme.terminal.magenta));
			// A number outside the changed words is in the theme's yellow.
			expect(await phone!.evaluate(`(() => { const word = [...document.querySelectorAll(".diff-line .diff-text span")].find(span => span.textContent === "42"); return word ? getComputedStyle(word).color : "none"; })()`))
				.toBe(rgb(theme.terminal.yellow));
			// The changed word keeps its tint in both forms.
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".diff-line.added .diff-word")).backgroundColor`)).toBe(theme.ui.diffAddedWord);
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".diff-line.removed .diff-word")).backgroundColor`)).toBe(theme.ui.diffRemovedWord);
			await back();
		}
		// The unchanged lines it opens are colored too, without coloring the hunks again.
		await openFile("src/many.ts");
		const keywords = `[...document.querySelectorAll(".diff-line.context .diff-text span")].filter(span => span.textContent === "const").map(span => getComputedStyle(span).color)`;
		await phone!.until(`${keywords}.length === 6`, "the hunk's context was colored");
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelectorAll(".diff-line.context").length === 22`, "the lines opened");
		const magenta = rgb(DEFAULT_LIGHT_THEME.terminal.magenta);
		await phone!.colorScheme("light");
		await phone!.until(`${keywords}.length === 22 && ${keywords}.every(color => color === ${JSON.stringify(magenta)})`, "the opened lines were colored too");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("opens the unchanged lines with a tap, reads the file's text only then, leaves the view where it is, and says why when the file changed", async () => {
		const original = numbered(60);
		const worktree = await makeWorktree({ "long.txt": `${original.join("\n")}\n` });
		const edited = [...original];
		edited[29] = "line 30 changed";
		writeFileSync(join(worktree, "long.txt"), `${edited.join("\n")}\n`);
		const counted = counts();
		await openChanges(worktree, counting(counted));
		await openFile("long.txt");
		// Before any tap: two rows, 44px or more and as wide as the pane, and no text read.
		expect(await phone!.evaluate(`[...document.querySelectorAll(".diff-gap")].map(row => [row.textContent, Math.round(row.getBoundingClientRect().height) >= 44, row.getBoundingClientRect().width >= document.querySelector(".diff-pane").clientWidth])`))
			.toEqual([["Show 26 unchanged lines", true, true], ["Show the rest of the file", true, true]]);
		expect(counted.calls).toBe(0);
		expect(await diffTexts()).toHaveLength(8);

		// The file is edited between the diff's read and the tap, on the line the diff shows.
		edited[29] = "line 30 changed again";
		writeFileSync(join(worktree, "long.txt"), `${edited.join("\n")}\n`);
		const before = [fingerprint(primary), fingerprint(worktree)];
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelector("[data-problem=unchanged]")`, "the line saying why showed");
		expect(await phone!.evaluate(`[document.querySelector("[data-problem=unchanged]").textContent, document.querySelector("[data-problem=unchanged]").getAttribute("role")]`)).toEqual(["The file on disk does not match this diff. The diff was read again.", "alert"]);
		// The diff was read again, and shows the file as it is now, with no unchanged lines opened.
		await phone!.until(`[...document.querySelectorAll(".diff-line.added")].some(line => line.textContent.includes("line 30 changed again"))`, "the diff was read again");
		expect(await phone!.evaluate(`document.querySelectorAll(".diff-line.context").length`)).toBe(6);
		// A tap after that opens the lines of the new diff.
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelectorAll(".diff-line.context").length === 6 + 26`, "the lines opened");
		expect(await phone!.evaluate(`document.querySelector("[data-problem=unchanged]")`)).toBeNull();
		expect(counted.calls).toBe(2);

		// Opened afresh, with no note above the pane: the lines open where the row was.
		await back();
		await openFile("long.txt");
		const place = await phone!.evaluate<{ top: number; scroll: number }>(`(() => ({ top: document.querySelector(".diff-gap").getBoundingClientRect().top, scroll: document.querySelector(".diff-pane").scrollTop }))()`);
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelectorAll(".diff-line").length === 34`, "the lines before the hunk opened");
		expect(counted.calls).toBe(3);
		expect((await diffTexts()).slice(0, 26)).toEqual(original.slice(0, 26));
		// Nothing above moved, and the pane did not scroll.
		expect(await phone!.evaluate(`(() => ({ top: document.querySelector(".diff-line").getBoundingClientRect().top, scroll: document.querySelector(".diff-pane").scrollTop }))()`)).toEqual(place);

		// The rest of the file opens from the text already read: no further read.
		await phone!.tap(`.diff-gap[data-gap="1"]`);
		await phone!.until(`document.querySelectorAll(".diff-line").length === ${26 + 8 + 27}`, "the rest of the file opened");
		expect(counted.calls).toBe(3);
		expect((await diffTexts()).slice(-27)).toEqual(original.slice(33));
		expect(await gaps()).toBe(0);
		// The context lines keep the old and the new numbers by their order: the diff's own lines are where they were.
		expect((await diffTexts()).slice(26, 34)).toEqual(["line 27", "line 28", "line 29", "line 30", "line 30 changed again", "line 31", "line 32", "line 33"]);
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("scrolls sideways by the widest line whichever blocks are drawn, and fits 320px, 375px, and sideways in one 53px header, without the page scrolling sideways", async () => {
		const rows = numbered(1500, number => number === 1400 ? `\t${"w".repeat(300)}` : `row ${number}`);
		const worktree = await makeWorktree({ "a/very/long/folder/name/that/goes/on/and/on/file.txt": "x\n", "b.txt": "b\n" });
		writeFileSync(join(worktree, "a/very/long/folder/name/that/goes/on/and/on/file.txt"), "y\n");
		writeFileSync(join(worktree, "b.txt"), "c\n");
		writeFileSync(join(worktree, "wide-late.txt"), `${rows.join("\n")}\n`);
		await openChanges(worktree);
		await openFile("wide-late.txt", "untracked");
		const widest = () => phone!.evaluate<{ scroll: number; line: number; widest: number; ch: number; sidewaysPage: boolean }>(`(() => {
			const pane = document.querySelector(".diff-pane");
			const probe = document.createElement("span");
			probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
			probe.textContent = "0".repeat(100);
			pane.append(probe);
			const ch = probe.getBoundingClientRect().width / 100;
			probe.remove();
			const lines = [...pane.querySelectorAll(".diff-line")];
			return { scroll: pane.scrollWidth, line: Math.max(...lines.map(line => line.getBoundingClientRect().width)), widest: (8 + 300 + 2) * ch, ch, sidewaysPage: document.documentElement.scrollWidth > innerWidth };
		})()`);
		const top = await widest();
		// The tab counts as its rendered width, and the marker and padding are in: the pane scrolls at least that far, before the line is drawn.
		expect(top.scroll).toBeGreaterThanOrEqual(Math.floor(top.widest + 24));
		await phone!.evaluate(`document.querySelector(".diff-pane").scrollTop = document.querySelector(".diff-pane").scrollHeight`);
		await phone!.until(`document.querySelector(".diff-pane").scrollTop > 20000`, "the pane scrolled to the end");
		const bottom = await widest();
		expect(Math.abs(bottom.scroll - top.scroll)).toBeLessThanOrEqual(2);
		// Every line is as wide as the scroll width, so a tint runs edge to edge, and the page itself does not scroll sideways.
		expect(Math.round(bottom.line)).toBe(bottom.scroll);
		expect(bottom.sidewaysPage).toBe(false);

		await back();
		await openFile("b.txt");
		const measure = () => phone!.evaluate<{ sideways: boolean; page: boolean; header: number; steps: number[]; inside: boolean }>(`(() => {
			const header = document.querySelector(".diff-header").getBoundingClientRect();
			const nav = document.querySelector(".diff-nav").getBoundingClientRect();
			return {
				sideways: innerWidth > innerHeight,
				page: document.documentElement.scrollWidth <= innerWidth,
				header: Math.round(header.height),
				steps: [...document.querySelectorAll(".diff-step")].map(button => Math.round(button.getBoundingClientRect().width)),
				inside: nav.left >= 0 && nav.right <= innerWidth,
			};
		})()`);
		await phone!.turn("upright", true);
		expect(await measure()).toMatchObject({ page: true, steps: [44, 44], inside: true });
		await phone!.turn("upright");
		expect(await measure()).toMatchObject({ page: true, steps: [44, 44], inside: true });
		await phone!.evaluate(`window.dispatchEvent(new Event("resize"))`);
		await phone!.turn("sideways");
		const sideways = await measure();
		expect(sideways).toMatchObject({ sideways: true, page: true, steps: [44, 44], inside: true });
		expect(sideways.header).toBeLessThanOrEqual(53);
		// A gap row and the nav stay clear of the notch.
		expect(await phone!.evaluate(`document.querySelector(".diff-nav").getBoundingClientRect().right <= innerWidth - 47`)).toBe(true);
	});

	test("steps through the list with Previous file and Next file, keeps the list's place, never shows an older file's diff, and reads an open diff again once", async () => {
		const files: Record<string, string> = {};
		for (let at = 1; at <= 14; at += 1) files[`file-${String(at).padStart(2, "0")}.txt`] = `original ${at}\n`;
		const original = numbered(30);
		files["twice.txt"] = `${original.join("\n")}\n`;
		const worktree = await makeWorktree(files);
		for (let at = 1; at <= 14; at += 1) writeFileSync(join(worktree, `file-${String(at).padStart(2, "0")}.txt`), `edited ${at}\n`);
		const edited = [...original];
		edited[9] = "staged edit";
		writeFileSync(join(worktree, "twice.txt"), `${edited.join("\n")}\n`);
		git(worktree, "add", "twice.txt");
		edited[24] = "unstaged edit";
		writeFileSync(join(worktree, "twice.txt"), `${edited.join("\n")}\n`);
		const before = [fingerprint(primary), fingerprint(worktree)];
		const listed = await fileChanges.read({ repository: primary, worktree, compare: "uncommitted" });
		if (listed.outcome !== "read") throw new Error("the desktop did not read");
		const order = listedOrder(listed.files);
		expect(order.map(file => `${file.area} ${file.path}`).slice(0, 2)).toEqual(["staged twice.txt", "unstaged file-01.txt"]);
		let release = () => {};
		const held = new Promise<void>(done => void (release = done));
		const counted = counts();
		const bridge = await openChanges(worktree, counting(counted, { "file-03.txt": held, "file-04.txt": held }));
		// Scroll the list, then open the third file in the list.
		await phone!.evaluate(`document.querySelector("[data-panel=changes]").scrollTop = 300`);
		await phone!.until(`document.querySelector("[data-panel=changes]").scrollTop > 100`, "the list scrolled");
		const scrolled = await phone!.evaluate<number>(`document.querySelector("[data-panel=changes]").scrollTop`);
		await openFile(order[2]!.path, order[2]!.area);
		const header = () => phone!.evaluate<{ title: string; position: string; previous: boolean; next: boolean; tall: number[] }>(`(() => ({
			title: document.querySelector("[data-screen=diff] h1").textContent,
			position: document.querySelector("[data-position]").textContent,
			previous: document.querySelector("[data-step=previous]").disabled,
			next: document.querySelector("[data-step=next]").disabled,
			tall: [...document.querySelectorAll(".diff-step")].map(button => Math.round(button.getBoundingClientRect().height)),
		}))()`);
		expect(await header()).toEqual({ title: order[2]!.path, position: `3 of ${order.length}`, previous: false, next: false, tall: [44, 44] });
		// Previous twice reaches the first file, which is the staged one of the path that is also unstaged.
		await phone!.tap(`[data-step=previous]`);
		await phone!.until(`document.querySelector("[data-position]").textContent === "2 of ${order.length}"`, "the second file showed");
		await phone!.tap(`[data-step=previous]`);
		await phone!.until(`document.querySelector("[data-position]").textContent === "1 of ${order.length}" && document.querySelector("[data-screen=diff] .diff-line")`, "the first file showed");
		expect(await header()).toMatchObject({ title: "twice.txt", previous: true, next: false });
		expect(await diffTexts()).toEqual(["line 7", "line 8", "line 9", "line 10", "staged edit", "line 11", "line 12", "line 13"]);
		// Staged and edited again, so the file on disk is not this diff's new side: no rows for its unchanged lines.
		expect(await gaps()).toBe(0);
		await phone!.tap(`[data-step=next]`);
		await phone!.until(`document.querySelector("[data-position]").textContent === "2 of ${order.length}" && document.querySelector("[data-screen=diff] h1").textContent === ${JSON.stringify(order[1]!.path)}`, "the next file showed");
		// Back returns to the list where it was scrolled, with no reading of the list in between.
		await phone!.tap(`button[aria-label="Back to Changes"]`);
		await phone!.until(`document.querySelector("[data-panel=changes] button[data-file-path]")`, "the list was back");
		expect(Math.abs(await phone!.evaluate<number>(`document.querySelector("[data-panel=changes]").scrollTop`) - scrolled)).toBeLessThanOrEqual(2);
		// The unstaged entry of that path can be unfolded.
		await openFile("twice.txt", "unstaged");
		expect(await gaps()).toBe(2);
		await back();
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);

		// Two quick taps on Next: the first two diffs are held until the third's shows, and are then not shown.
		await phone!.tap(`button[data-file-area=unstaged][data-file-path="file-03.txt"]`);
		await onScreen("diff");
		await phone!.tap(`[data-step=next]`);
		await phone!.tap(`[data-step=next]`);
		await phone!.until(`document.querySelector("[data-screen=diff] h1").textContent === "file-05.txt" && document.querySelector("[data-screen=diff] .diff-line")`, "the last file's diff showed");
		// Every text the screen draws from here is kept, so a late diff that showed even for a moment is seen.
		await phone!.evaluate(`(() => {
			window.timberShown = [];
			new MutationObserver(() => window.timberShown.push(document.querySelector("[data-screen=diff]").textContent)).observe(document.querySelector("[data-screen=diff]"), { childList: true, characterData: true, subtree: true });
		})()`);
		release();
		while (!["file-03.txt", "file-04.txt"].every(path => counted.answered.includes(path))) await Bun.sleep(10);
		// A change of the repository reads the open diff again once, though the list is read again too. Its answer comes
		// after the late ones on the same socket, so the page has had those when it shows.
		const reads = () => counted.diffs.filter(path => path === "file-05.txt").length;
		expect(reads()).toBe(1);
		writeFileSync(join(worktree, "file-05.txt"), "second edit\n");
		bridge.send("repositoryChanged", { path: primary });
		await phone!.until(`[...document.querySelectorAll("[data-screen=diff] .diff-line.added .diff-text")].some(line => line.textContent === "second edit")`, "the diff was read again");
		await Bun.sleep(500);
		expect(reads()).toBe(2);
		expect(await phone!.evaluate<string[]>(`window.timberShown.filter(text => /edited [34](?!\\d)/.test(text))`)).toEqual([]);
		expect(await diffTexts()).toEqual(["original 5", "second edit"]);
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] h1").textContent`)).toBe("file-05.txt");
	});

	test("shows a changed picture before and after, one above the other, reads it again once written over, and does the same for a commit's", async () => {
		const worktree = await makeWorktree({ "keep.txt": "kept\n" });
		writeFileSync(join(worktree, "logo.png"), png(16, 16));
		writeFileSync(join(worktree, "vast.png"), png(1, 1));
		git(worktree, "add", ".");
		git(worktree, "commit", "-q", "-m", "pictures");
		writeFileSync(join(worktree, "logo.png"), png(40, 20));
		// Over what one answer to a phone holds, and under what the window shows.
		writeFileSync(join(worktree, "vast.png"), Buffer.concat([png(1, 1), Buffer.alloc(MAX_PHONE_IMAGE_BYTES)]));
		const before = fingerprint(primary);
		// The first two reads of a picture fail, so there is something to try again by hand and by itself.
		let failures = 2;
		const bridge = await openChanges(worktree, handlers => ({
			...handlers,
			readFileImage: async (request: Parameters<typeof handlers.readFileImage>[0]) => {
				if (request.side === "after" && failures-- > 0) return { outcome: "failed" as const, message: "Git was busy." };
				return handlers.readFileImage(request);
			},
		}));
		const open = async (path: string) => {
			await phone!.tap(`button[data-file-area=unstaged][data-file-path=${JSON.stringify(path)}]`);
			await onScreen("diff");
		};
		const shown = () => phone!.evaluate<{ label: string | null; natural: number | null; notice: string | null; top: number; bottom: number }[]>(`[...document.querySelectorAll("[data-screen=diff] .diff-picture")].map(figure => ({
			label: figure.querySelector(".diff-picture-label")?.textContent ?? null,
			natural: figure.querySelector("img")?.naturalWidth ?? null,
			notice: figure.querySelector(".diff-picture-notice")?.textContent ?? null,
			top: figure.getBoundingClientRect().top,
			bottom: figure.getBoundingClientRect().bottom,
		}))`);
		const widths = (expected: string) => phone!.until(`[...document.querySelectorAll("[data-screen=diff] .diff-picture img")].map(image => image.naturalWidth).join() === "${expected}"`, `the pictures ${expected} wide showed`);

		await open("logo.png");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-picture-notice")?.textContent.includes("Git was busy.")`, "the failure showed");
		expect((await shown()).map(side => side.natural)).toEqual([16, null]);
		expect(await phone!.evaluate<number>(`document.querySelector("[data-screen=diff] .diff-picture-again").getBoundingClientRect().height`)).toBeGreaterThanOrEqual(44);
		await phone!.tap("[data-screen=diff] .diff-picture-again");
		const deadline = Date.now() + 10_000;
		while (failures > 0) {
			if (Date.now() > deadline) throw new Error("Never happened: Try again read the picture");
			await Bun.sleep(25);
		}
		// A change of the repository reads the failed side once more.
		bridge.send("repositoryChanged", { path: primary });
		await widths("16,40");
		const [old, now] = await shown();
		expect([old!.label, now!.label]).toEqual(["Before", "After"]);
		expect(now!.top).toBeGreaterThanOrEqual(old!.bottom);
		expect(await phone!.evaluate(`document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight`)).toBe(true);
		writeFileSync(join(worktree, "logo.png"), png(24, 12));
		bridge.send("repositoryChanged", { path: primary });
		await widths("16,24");
		await back();

		await open("vast.png");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-picture-notice")?.textContent.includes("The phone shows pictures up to")`, "the phone's limit showed");
		expect((await shown()).map(side => side.natural)).toEqual([1, null]);
		await back();
		expect(fingerprint(primary)).toBe(before);

		git(worktree, "add", "logo.png");
		git(worktree, "commit", "-q", "-m", "a new logo");
		const commit = git(worktree, "rev-parse", "HEAD").trim();
		await phone!.tap(`[data-action="open-history"]`);
		await onScreen("commits");
		await phone!.until(`document.querySelector("[data-commit='${commit}']")`, "the commit showed");
		await phone!.tap(`[data-commit="${commit}"]`);
		await onScreen("commit-files");
		await phone!.until(`document.querySelector("[data-screen=commit-files] button[data-file-path]")`, "the commit's files showed");
		await phone!.tap(`[data-screen=commit-files] button[data-file-path="logo.png"]`);
		await onScreen("diff");
		await widths("16,24");
	});

	test("the largest file a fold may read opens 500 lines at a time, without a long freeze", async () => {
		const original = numbered(19_990, number => `const value${number} = "${"x".repeat(28)}";`);
		const text = `${original.join("\n")}\n`;
		expect(text.length).toBeGreaterThan(0.9 * MAX_FILE_BYTES);
		expect(text.length).toBeLessThan(MAX_FILE_BYTES);
		const worktree = await makeWorktree({ "src/wide.ts": text });
		const edited = [...original];
		edited[9_999] = "const changed = true;";
		writeFileSync(join(worktree, "src", "wide.ts"), `${edited.join("\n")}\n`);
		await openChanges(worktree);
		await openFile("src/wide.ts");
		// Measured from a quiet page: the first coloring is over.
		await phone!.until(ALL_COLORED, "the diff was colored");
		await phone!.evaluate(`(() => {
			window.timberTasks = [];
			new PerformanceObserver(list => { for (const entry of list.getEntries()) window.timberTasks.push(Math.round(entry.duration)); }).observe({ type: "longtask" });
		})()`);
		const started = await phone!.evaluate<number>(`performance.now()`);
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelectorAll("[data-screen=diff] .diff-line").length > 500`, "the first 500 lines opened");
		const opened = await phone!.evaluate<number>(`performance.now()`) - started;
		// A long task is told of only once it is over, so the opened lines' coloring is waited for first.
		await phone!.until(ALL_COLORED, "the opened lines were colored");
		await phone!.evaluate(`new Promise(done => setTimeout(done, 200))`);
		const longest = Math.max(0, ...await phone!.evaluate<number[]>(`window.timberTasks`));
		console.log(`phone diff: a fold of a ${Math.round(text.length / 1024)} KiB file opened ${Math.round(opened)} ms after the tap; the longest task ${longest} ms`);
		expect(longest).toBeLessThan(1200);
		// A second tap adds to what is open.
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelectorAll("[data-screen=diff] .diff-line").length === ${8 + 2 * OPEN_AT_A_TIME}`, "500 more lines opened");
	});

	/** Saves `base` (`main`, or a commit's full hash) as the base of the worktree's branch, as `timber base --set` does, and lists the repository again. */
	async function saveBase(branch: string, base = "refs/heads/main"): Promise<void> {
		const home = join(root, "home");
		const run = Bun.spawnSync([realTimber!, "base", "--set", base, branch], {
			cwd: primary, stdout: "pipe", stderr: "pipe",
			env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(home, ".local", "state"), GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1" },
		});
		if (run.exitCode !== 0) throw new Error(`timber base failed: ${run.stderr.toString()}`);
		await repositories.reload(primary);
	}

	test("compares with the saved base: says why while there is none, then its list and its diffs, and Commit only for Uncommitted", async () => {
		const worktree = await makeWorktree({ "kept.txt": `${numbered(30).join("\n")}\n` });
		const branch = `better/${made}`;
		const first = git(worktree, "rev-parse", "HEAD").trim();
		const edited = numbered(30);
		edited[14] = "committed on the branch";
		writeFileSync(join(worktree, "kept.txt"), `${edited.join("\n")}\n`);
		git(worktree, "commit", "-q", "-am", "On the branch");
		writeFileSync(join(worktree, "loose.txt"), "not committed\n");
		let before = [fingerprint(primary), fingerprint(worktree)];
		const counted = counts();
		await openChanges(worktree, counting(counted));
		// Uncommitted is the default: its list, and Commit.
		expect(await phone!.evaluate(`[document.querySelector("[data-compare-choice=uncommitted]").getAttribute("aria-pressed"), document.querySelector("[data-compare-choice=base]").getAttribute("aria-pressed"), document.querySelector("[role=group]") !== null]`)).toEqual(["true", "false", true]);
		expect(await phone!.evaluate(`[...document.querySelectorAll("button[data-file-path]")].map(row => row.dataset.filePath)`)).toEqual(["loose.txt"]);
		expect(await phone!.evaluate(`document.querySelector("[data-action=open-commit]") !== null`)).toBe(true);
		expect(await phone!.evaluate(`[...document.querySelectorAll(".compare-choice")].map(button => Math.round(button.getBoundingClientRect().height) >= 44)`)).toEqual([true, true]);

		// With no base saved: the reason, over the Uncommitted list drawn as Uncommitted.
		await phone!.tap(`[data-compare-choice=base]`);
		await phone!.until(`document.querySelector("[data-compare-note=unavailable]")`, "the reason showed");
		expect(await phone!.evaluate(`[document.querySelector("[data-compare-note]").textContent, document.querySelector("[data-compare-note]").getAttribute("role"), document.querySelector("[data-compare-choice=uncommitted]").getAttribute("aria-pressed"), document.querySelector("[data-compare-choice=base]").getAttribute("aria-pressed")]`))
			.toEqual([expect.stringMatching(/^Base is not available: /), "status", "true", "false"]);
		await phone!.until(`document.querySelector("button[data-file-area=untracked][data-file-path='loose.txt']")`, "the uncommitted list showed");
		expect(await phone!.evaluate(`[document.querySelector("[data-compared]")?.dataset.compared, document.querySelector("[data-action=open-commit]") !== null]`)).toEqual(["uncommitted", true]);
		// Asking again reads Base again and says the same, never showing a list as Base.
		await phone!.tap(`[data-compare-choice=base]`);
		await phone!.until(`document.querySelector("[data-compare-note=unavailable]")`, "the reason showed again");
		expect(await phone!.evaluate(`document.querySelectorAll("button[data-file-area=base]").length`)).toBe(0);

		// A base saved since is found by going to Uncommitted and back, not only by asking twice.
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
		await saveBase(branch, first);
		before = [fingerprint(primary), fingerprint(worktree)];
		await phone!.tap(`[data-compare-choice=uncommitted]`);
		await phone!.until(`!document.querySelector("[data-compare-note=unavailable]")`, "the reason went");
		const asked = counted.base;
		await phone!.tap(`[data-compare-choice=base]`);
		await phone!.until(`document.querySelector("[data-compared=base]") && document.querySelector("button[data-file-area=base]")`, "the base list showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll("button[data-file-path]")].map(row => [row.dataset.fileArea, row.dataset.filePath])`)).toEqual([["base", "kept.txt"], ["untracked", "loose.txt"]]);
		// One tap on Base asks for the base list once.
		await Bun.sleep(500);
		expect(counted.base).toBe(asked + 1);
		expect(await phone!.evaluate(`document.querySelector("section[data-area=base] .group-name").textContent`)).toBe("Since the base · 1");
		expect(await phone!.evaluate(`document.querySelector("[data-compared=base]").textContent`)).toMatch(/^[0-9a-f]{7,40}$/);
		expect(await phone!.evaluate(`document.querySelector("[data-action=open-commit]")`)).toBeNull();
		// The base's diff, opened with the answer's comparison, and its unchanged lines can be opened.
		await openFile("kept.txt", "base");
		const answer = await fileChanges.diff({ repository: primary, worktree, compare: "base", file: { area: "base", path: "kept.txt", previousPath: null } });
		if (answer.outcome !== "read" || answer.diff.kind !== "text") throw new Error("the desktop did not read the base diff");
		expect(await diffTexts()).toEqual(answer.diff.sections[0]!.hunks.flatMap(hunk => hunk.lines.map(line => line.text)));
		expect(await phone!.evaluate(`document.querySelectorAll(".diff-gap").length`)).toBe(2);
		await phone!.tap(`.diff-gap[data-gap="0"]`);
		await phone!.until(`document.querySelectorAll(".diff-line").length > ${answer.diff.sections[0]!.hunks[0]!.lines.length}`, "the lines before the hunk opened");
		expect((await diffTexts()).slice(0, 11)).toEqual(numbered(11));
		await back();
		// Back to Uncommitted: its list again, and Commit.
		await phone!.tap(`[data-compare-choice=uncommitted]`);
		await phone!.until(`document.querySelector("[data-action=open-commit]")`, "Commit showed again");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test("a diff just under the limits draws plain first, answers a tap on Back while it colors, and colors in short tasks", async () => {
		const pairs = 2_490;
		const code = (word: string) => numbered(pairs, number => `const value${number} = compute(${number}, "${word} line of a big diff");`);
		const worktree = await makeWorktree({ "src/huge.ts": `${code("a").join("\n")}\n` });
		writeFileSync(join(worktree, "src", "huge.ts"), `${code("another").join("\n")}\n`);
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		await phone!.evaluate(`(() => {
			window.timberTasks = [];
			new PerformanceObserver(list => { for (const entry of list.getEntries()) window.timberTasks.push([Math.round(entry.startTime), Math.round(entry.duration)]); }).observe({ type: "longtask" });
		})()`);
		const lines = 2 * pairs;
		expect(lines).toBeLessThan(MAX_DIFF_LINES);

		// First: tap Back as soon as the plain lines are there, while the colors are being worked out.
		await phone!.tap(`button[data-file-path="src/huge.ts"]`);
		await phone!.until(`document.querySelectorAll("[data-screen=diff] .diff-line").length === ${lines}`, "the plain lines showed");
		const plain = await phone!.evaluate<number>(`performance.now()`);
		const colored = await phone!.evaluate<boolean>(`[...document.querySelectorAll(".diff-line:last-child .diff-text span")].some(span => span.className && !span.classList.contains("diff-word"))`);
		await phone!.tap(`button[aria-label="Back to Changes"]`);
		await phone!.until(`document.querySelector("[data-panel=changes] button[data-file-path]")`, "the list was back");
		const answered = await phone!.evaluate<number>(`performance.now()`) - plain;
		console.log(`phone diff: the page answered a tap on Back ${Math.round(answered)} ms after the plain lines showed (the last line ${colored ? "was" : "was not yet"} colored)`);
		expect(answered).toBeLessThan(3000);

		// Then: let it color completely and record the longest task.
		await phone!.evaluate(`window.timberTasks = []`);
		const started = await phone!.evaluate<number>(`performance.now()`);
		await phone!.tap(`button[data-file-path="src/huge.ts"]`);
		await phone!.until(`document.querySelectorAll("[data-screen=diff] .diff-line").length === ${lines}`, "the plain lines showed again");
		await phone!.until(`(() => { const last = [...document.querySelectorAll("[data-screen=diff] .diff-line")].at(-1); return last && [...last.querySelectorAll(".diff-text span")].some(span => span.className && !span.classList.contains("diff-word")); })()`, "the last line was colored");
		const done = await phone!.evaluate<number>(`performance.now()`) - started;
		const tasks = await phone!.evaluate<[number, number][]>(`window.timberTasks`);
		// The longest is the plain draw of all the rows at once, which the page did before colors; the rest are the coloring's.
		const durations = tasks.map(([, duration]) => duration).sort((one, other) => other - one);
		const [plainDraw = 0, longest = 0] = durations;
		console.log(`phone diff: ${lines} lines in one hunk colored ${Math.round(done)} ms after the tap; ${tasks.length} long tasks: the plain draw ${plainDraw} ms, the longest of the coloring ${longest} ms`);
		// Measured at 0.1 to 0.25 s on a quiet machine and up to 0.8 s on a busy one; the bound catches a return to one task for the whole hunk (about 2.4 s).
		expect(longest).toBeLessThan(1200);
		expect(await phone!.evaluate(`document.querySelectorAll("[data-screen=diff] .diff-line").length`)).toBe(lines);
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});
});
