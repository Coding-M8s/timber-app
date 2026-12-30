import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FileChanges } from "../src/bun/file-changes";
import { type ChangeArea, type DiffLineKind, MAX_DIFF_LINES, MAX_LISTED_FILES } from "../src/shared/file-changes";
import { AREA_TITLES, KIND_LETTERS, groupFileChanges } from "../src/mainview/changes-format";
import { MORE_CHANGED_NOTE, changeCounts, changedLabel, areaLabel } from "../src/phone/phone-format";
import { browserPath } from "./support/browser";
import { fingerprint, git, realTimber } from "./support/timber";
import { fileChanges, onScreen, pairWith, phone, primary, realHandlers, repositories, root, setUpPhonePage, startBridge } from "./support/phone-page";

setUpPhonePage();

/*
 * The Goal of issue 453: the Changes tab and the read-only diffs, against the same chain as
 * ./phone-page-browser.test.ts, in worktrees made for these tests (split from it for CI time, issue 584).
 */
describe.skipIf(browserPath === null)("the phone page's Changes tab", () => {
	let made = 0;

	/** A new worktree of `sample` holding committed files, listed again so the reads find it. */
	async function makeWorktree(files: Record<string, string> = {}): Promise<string> {
		made += 1;
		const path = join(root, "sample-worktrees", `changes-${made}`);
		git(primary, "worktree", "add", "-q", "-b", `changes/${made}`, path);
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(join(path, name, ".."), { recursive: true });
			writeFileSync(join(path, name), text);
		}
		if (Object.keys(files).length > 0) {
			git(path, "add", ".");
			git(path, "commit", "-q", "-m", "files");
		}
		await repositories.list();
		return path;
	}

	/** Opens the phone on the worktree's Changes tab. */
	async function openChanges(worktree: string, options: Parameters<typeof startBridge>[0] = {}) {
		const { link } = startBridge(options);
		await pairWith(link());
		await onScreen("workspace");
		// The list comes from the real Timber, which can take longer than until's few seconds on a busy machine.
		const row = `document.querySelector(${JSON.stringify(`button[data-path=${JSON.stringify(worktree)}]`)})`;
		const deadline = Date.now() + 20_000;
		while (!(await phone!.evaluate<boolean>(`Boolean(${row})`))) {
			if (Date.now() > deadline) throw new Error("Never happened: the worktree showed");
			await Bun.sleep(50);
		}
		await phone!.tap(`button[data-path=${JSON.stringify(worktree)}]`);
		await onScreen("worktree");
		await phone!.tap(".tabs .tab:nth-child(2)");
		await phone!.until(`document.querySelector("[data-panel=changes]") && !document.querySelector("[data-loading]")`, "the changes were read");
	}

	const shownGroups = () => phone!.evaluate<{ area: string; label: string; rows: { path: string; letter: string; added: string | null; removed: string | null; from: string | null }[] }[]>(
		`[...document.querySelectorAll("[data-panel=changes] section[data-area]")].map(section => ({
			area: section.dataset.area,
			label: section.querySelector(".group-name").textContent,
			rows: [...section.querySelectorAll("button[data-file-path]")].map(row => ({
				path: row.dataset.filePath,
				letter: row.querySelector(".file-letter").textContent,
				added: row.querySelector(".count-added")?.textContent ?? null,
				removed: row.querySelector(".count-removed")?.textContent ?? null,
				from: /from (.*)$/.exec(row.querySelector(".file-folder")?.textContent ?? "")?.[1] ?? null,
			})),
		}))`,
	);

	const shownDiff = () => phone!.evaluate<{ kind: string; text: string }[]>(
		`[...document.querySelectorAll("[data-screen=diff] .diff-inner .diff-hunk, [data-screen=diff] .diff-inner .diff-line")].map(line => line.classList.contains("diff-hunk")
			? { kind: "hunk", text: line.textContent }
			: { kind: line.dataset.line, text: line.querySelector(".diff-text").textContent })`,
	);

	/** What git status names, by its own machine-readable format and not by Timber's reader: path and area pairs. */
	function porcelainPairs(worktree: string): string[] {
		const out = Bun.spawnSync(["git", "-C", worktree, "status", "--porcelain=v2", "-z", "--untracked-files=all"], { env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }).stdout.toString();
		const tokens = out.split("\0").filter(token => token !== "");
		const pairs: string[] = [];
		for (let index = 0; index < tokens.length; index += 1) {
			const token = tokens[index]!;
			pairs.push(...recordPairs(token));
			// A renamed or copied record is followed by its original path.
			if (token.startsWith("2 ")) index += 1;
		}
		return pairs.sort();
	}

	/** The path and area pairs of one porcelain v2 record: an untracked one, or an ordinary or renamed change. */
	function recordPairs(token: string): string[] {
		if (token.startsWith("? ")) return [`untracked ${token.slice(2)}`];
		if (!token.startsWith("1 ") && !token.startsWith("2 ")) return [];
		const fields = token.split(" ");
		const [x, y] = [fields[1]![0]!, fields[1]![1]!];
		const path = fields.slice(token.startsWith("1 ") ? 8 : 9).join(" ");
		return [...(x !== "." ? [`staged ${path}`] : []), ...(y !== "." ? [`unstaged ${path}`] : [])];
	}

	const expectedLines = (diff: Extract<Awaited<ReturnType<FileChanges["diff"]>>, { outcome: "read" }>["diff"]) => {
		if (diff.kind !== "text") throw new Error("a text diff was expected");
		const lines: { kind: DiffLineKind | "hunk"; text: string }[] = [];
		for (const section of diff.sections) {
			for (const header of section.header) lines.push({ kind: "hunk", text: header });
			for (const hunk of section.hunks) {
				lines.push({ kind: "hunk", text: hunk.header });
				for (const line of hunk.lines) lines.push({ kind: line.kind, text: line.text });
			}
		}
		return lines;
	};

	test.skipIf(realTimber === null)("lists the changes as the desktop does, opens each diff as the desktop reads it, and writes nothing", async () => {
		const worktree = await makeWorktree({
			"a.txt": "one\ntwo\nthree\n", "b.txt": "const total = compute(alpha, beta);\n", "gone.txt": "bye\n", "old-name.txt": "keep me\nand me\nand me too\n", "src/keep.txt": "k\n",
		});
		writeFileSync(join(worktree, "a.txt"), "one\nTWO changed\nthree\n");
		git(worktree, "add", "a.txt");
		writeFileSync(join(worktree, "a.txt"), "one\nTWO changed\nthree\nfour\n");
		writeFileSync(join(worktree, "b.txt"), "const total = compute(alpha, gamma);\n");
		rmSync(join(worktree, "gone.txt"));
		mkdirSync(join(worktree, "src"), { recursive: true });
		git(worktree, "mv", "old-name.txt", "src/new-name.txt");
		mkdirSync(join(worktree, "notes"));
		writeFileSync(join(worktree, "notes", "new.txt"), "fresh\nlines\n");
		writeFileSync(join(worktree, "image.bin"), Buffer.from([0, 1, 2, 0, 255, 0, 3]));
		writeFileSync(join(worktree, "empty.txt"), "");
		writeFileSync(join(worktree, "wide.txt"), `${"w".repeat(400)}\n`);
		writeFileSync(join(worktree, "huge.txt"), `${Array.from({ length: MAX_DIFF_LINES + 10 }, (_, line) => `line ${line}`).join("\n")}\n`);

		const before = [fingerprint(primary), fingerprint(worktree)];
		const request = { repository: primary, worktree, compare: "uncommitted" as const };
		const desktop = await fileChanges.read(request);
		if (desktop.outcome !== "read") throw new Error("the desktop did not read");
		await openChanges(worktree);

		// The same groups, in the same order, with the same files, letters and counts as the desktop's list.
		const groups = groupFileChanges(desktop.files);
		expect(await shownGroups()).toEqual(groups.map(group => ({
			area: group.area,
			label: `${AREA_TITLES[group.area]} · ${group.files.length}`,
			rows: group.files.map(file => ({
				path: file.path,
				letter: KIND_LETTERS[file.kind],
				added: changeCounts(file).added,
				removed: changeCounts(file).removed,
				from: file.previousPath,
			})),
		})));
		expect(groups.map(group => group.area)).toEqual(["staged", "unstaged", "untracked"]);
		expect(await phone!.evaluate(`document.querySelector("[data-label=changed]").textContent`)).toBe(changedLabel(desktop.files.length, false));
		// And the same path and area pairs as git status names, which a reader of ours did not make.
		const shown = (await shownGroups()).flatMap(group => group.rows.map(row => `${group.area} ${row.path}`)).sort();
		expect(shown).toEqual(porcelainPairs(worktree));
		expect(shown).toContain("staged a.txt");
		expect(shown).toContain("unstaged a.txt");
		expect(shown).toContain("staged src/new-name.txt");
		expect(shown).toContain("unstaged gone.txt");
		const renamed = (await shownGroups()).flatMap(group => group.rows).find(row => row.path === "src/new-name.txt")!;
		expect(renamed).toMatchObject({ letter: "R", from: "old-name.txt" });
		// Letters in the desktop's colors: removed in error, modified in modified, untracked in untracked.
		expect(await phone!.evaluate(`(() => {
			const probe = name => { const element = document.createElement("i"); element.style.color = "var(" + name + ")"; document.body.append(element); const value = getComputedStyle(element).color; element.remove(); return value; };
			const letter = path => getComputedStyle(document.querySelector("button[data-file-path='" + path + "'] .file-letter")).color;
			return [letter("gone.txt") === probe("--error"), letter("b.txt") === probe("--modified"), letter("notes/new.txt") === probe("--untracked")];
		})()`)).toEqual([true, true, true]);
		// 52px rows.
		expect(await phone!.evaluate(`Math.round(document.querySelector("button[data-file-path='b.txt']").getBoundingClientRect().height)`)).toBeGreaterThanOrEqual(52);

		// Each text diff is the desktop's, line for line, and the header says Read-only with its counts.
		for (const target of [
			{ area: "staged", path: "a.txt", previousPath: null },
			{ area: "unstaged", path: "a.txt", previousPath: null },
			{ area: "unstaged", path: "b.txt", previousPath: null },
			{ area: "unstaged", path: "gone.txt", previousPath: null },
			{ area: "untracked", path: "notes/new.txt", previousPath: null },
			{ area: "staged", path: "src/new-name.txt", previousPath: "old-name.txt" },
		] as { area: ChangeArea; path: string; previousPath: string | null }[]) {
			await phone!.tap(`button[data-file-area=${target.area}][data-file-path=${JSON.stringify(target.path)}]`);
			await onScreen("diff");
			await phone!.until(`!document.querySelector("[data-screen=diff] .empty")`, "the diff was read");
			const answer = await fileChanges.diff({ ...request, file: target });
			if (answer.outcome !== "read") throw new Error("the desktop did not read the diff");
			expect(await shownDiff()).toEqual(expectedLines(answer.diff));
			const counts = changeCounts(answer.file);
			expect(await phone!.evaluate(`[document.querySelector("[data-screen=diff] h1").textContent, document.querySelector("[data-screen=diff] .row-detail").textContent]`)).toEqual([
				target.path,
				`Read-only${counts.added || counts.removed ? ` · ${[counts.added, counts.removed].filter(Boolean).join(" ")}` : ""}`,
			]);
			await phone!.tap(`button[aria-label="Back to Changes"]`);
			await onScreen("worktree");
			await phone!.until(`document.querySelector("[data-panel=changes] button[data-file-path]")`, "the list was back");
		}

		// Added, removed and context lines carry the tints and markers of the mock, and changed words are marked.
		await phone!.tap(`button[data-file-area=unstaged][data-file-path="b.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the diff showed");
		expect(await phone!.evaluate(`[...document.querySelectorAll(".diff-line")].map(line => [line.dataset.line, line.querySelector(".diff-marker").textContent, line.querySelector(".diff-word")?.textContent ?? null])`))
			.toEqual([["removed", "− ", "beta"], ["added", "+ ", "gamma"]]);
		expect(await phone!.evaluate(`(() => {
			const color = selector => getComputedStyle(document.querySelector(selector)).backgroundColor;
			const probe = name => { const element = document.createElement("i"); element.style.background = "var(" + name + ")"; document.body.append(element); const value = getComputedStyle(element).backgroundColor; element.remove(); return value; };
			return [color(".diff-line.added") === probe("--diff-added"), color(".diff-line.removed") === probe("--diff-removed"), color(".diff-pane") === probe("--bg-pane"), color(".diff-hunk") === probe("--bg-main")];
		})()`)).toEqual([true, true, true, true]);
		await phone!.tap(`button[aria-label="Back to Changes"]`);

		// Binary, empty, too large.
		const notice = async (area: string, path: string) => {
			await phone!.tap(`button[data-file-area=${area}][data-file-path=${JSON.stringify(path)}]`);
			await phone!.until(`document.querySelector("[data-screen=diff] .diff-pane p") && !["Reading diff…", "Reading the picture"].includes(document.querySelector("[data-screen=diff] .diff-pane p").textContent)`, "a line showed in place of the diff");
			const text = await phone!.evaluate<string>(`document.querySelector("[data-screen=diff] .diff-pane p").textContent`);
			await phone!.tap(`button[aria-label="Back to Changes"]`);
			await onScreen("worktree");
			return text;
		};
		expect(await notice("untracked", "image.bin")).toBe("Binary file, not shown");
		expect(await notice("untracked", "empty.txt")).toBe("Empty file");
		expect(await notice("untracked", "huge.txt")).toBe("Too large to show");

		// A long line scrolls sideways.
		await phone!.tap(`button[data-file-area=untracked][data-file-path="wide.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line")`, "the wide diff showed");
		expect(await phone!.evaluate(`(() => {
			const pane = document.querySelector(".diff-pane");
			pane.scrollLeft = 60;
			return [pane.scrollWidth > pane.clientWidth, getComputedStyle(pane).overflowX, pane.scrollLeft > 0, getComputedStyle(document.querySelector(".diff-line")).whiteSpace];
		})()`)).toEqual([true, "auto", true, "pre"]);

		// Reading the list and every diff changed no file, index, or ref.
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test.skipIf(realTimber === null)("a file that is no longer changed says so, goes back to the list, and a pull reads the list again", async () => {
		const worktree = await makeWorktree({ "x.txt": "x\n", "y.txt": "y\n" });
		writeFileSync(join(worktree, "x.txt"), "x edited\n");
		// The file is put back once its diff is asked for: after the tap on its row, which an update of the list would otherwise take away first.
		const base = realHandlers();
		await openChanges(worktree, {
			handlers: {
				...base,
				readFileDiff: async request => {
					git(worktree, "checkout", "--", "x.txt");
					return base.readFileDiff(request);
				},
			},
		});
		expect((await shownGroups()).flatMap(group => group.rows.map(row => row.path))).toEqual(["x.txt"]);

		const before = [fingerprint(primary), fingerprint(worktree)];
		// The line goes away by itself, so every line the page shows is kept, and it cannot be missed.
		await phone!.evaluate(`(() => {
			window.linesShown = [];
			new MutationObserver(() => {
				const line = document.querySelector("[data-screen=diff] [role=status]")?.textContent;
				if (line) window.linesShown.push(line);
			}).observe(document.body, { childList: true, subtree: true, characterData: true });
		})()`);
		await phone!.tap(`button[data-file-path="x.txt"]`);
		await phone!.until(`window.linesShown.includes("No longer changed")`, "the line showed");
		await phone!.until(`document.querySelector("[data-panel=changes]")`, "the list came back by itself");
		await phone!.until(`document.querySelector("[data-panel=changes] .empty")?.textContent === "No changes"`, "the list was read again without the file");
		expect(await phone!.evaluate(`document.querySelectorAll("button[data-file-path]").length`)).toBe(0);

		// A new change shows after a pull down.
		writeFileSync(join(worktree, "y.txt"), "y edited\n");
		const afterOwnChange = [fingerprint(primary), fingerprint(worktree)];
		await phone!.pullDown("[data-panel=changes]", 300);
		await phone!.until(`document.querySelector("button[data-file-path='y.txt']")`, "the new change showed after a pull");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(afterOwnChange);
		expect(before).not.toEqual(afterOwnChange);
	});

	test.skipIf(realTimber === null)("a clean worktree says No changes", async () => {
		const worktree = await makeWorktree({ "clean.txt": "c\n" });
		await openChanges(worktree);
		expect(await phone!.evaluate(`document.querySelector("[data-panel=changes] .empty").textContent`)).toBe("No changes");
		expect(await phone!.evaluate(`document.querySelector("[data-label=changed]")`)).toBeNull();
	});

	test.skipIf(realTimber === null)("a failed list, and a failed diff, show the message", async () => {
		const worktree = await makeWorktree({ "f.txt": "f\n" });
		writeFileSync(join(worktree, "f.txt"), "f edited\n");
		const base = realHandlers();
		await openChanges(worktree, { handlers: { ...base, readFileChanges: async () => ({ outcome: "failed", message: "Git could not read this worktree." }) } });
		expect(await phone!.evaluate(`[document.querySelector("[data-panel=changes] [role=alert]").textContent, document.querySelector("[data-panel=changes] .repository-problem") !== null]`))
			.toEqual(["Git could not read this worktree.", true]);
		await phone!.close();

		await openChanges(worktree, { handlers: { ...base, readFileDiff: async () => ({ outcome: "failed", message: "Git stopped answering." }) } });
		await phone!.tap(`button[data-file-path="f.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] [role=alert]")`, "the message showed");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] [role=alert]").textContent`)).toBe("Git stopped answering.");
	});

	test.skipIf(realTimber === null)("a merge conflict shows first, as Merge conflicts with !, and its diff opens", async () => {
		const worktree = await makeWorktree({ "clash.txt": "one\ntwo\nthree\n", "calm.txt": "calm\n" });
		git(worktree, "branch", "other");
		writeFileSync(join(worktree, "clash.txt"), "one\nours\nthree\n");
		git(worktree, "commit", "-q", "-am", "ours");
		git(worktree, "checkout", "-q", "other");
		writeFileSync(join(worktree, "clash.txt"), "one\ntheirs\nthree\n");
		git(worktree, "commit", "-q", "-am", "theirs");
		git(worktree, "checkout", "-q", `changes/${made}`);
		// The merge stops on the conflict, which is how git says it, so its failure is the point.
		expect(() => git(worktree, "merge", "other")).toThrow();
		writeFileSync(join(worktree, "calm.txt"), "calm edited\n");
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		const groups = await shownGroups();
		expect(groups[0]).toMatchObject({ area: "conflicted", label: areaLabel("Merge conflicts", 1) });
		expect(groups[0]!.rows.map(row => [row.path, row.letter])).toEqual([["clash.txt", "!"]]);
		expect(groups.map(group => group.area)).toEqual(["conflicted", "unstaged"]);

		await phone!.tap(`button[data-file-path="clash.txt"]`);
		await onScreen("diff");
		await phone!.until(`document.querySelector("[data-screen=diff] .diff-line, [data-screen=diff] [role=alert], [data-screen=diff] .diff-pane p:not(.empty)")`, "the conflict's diff showed");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] .diff-pane").textContent`)).toContain("ours");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});

	test.skipIf(realTimber === null)("a failed refresh keeps the list on screen and shows the problem above it", async () => {
		const worktree = await makeWorktree({ "k.txt": "k\n" });
		writeFileSync(join(worktree, "k.txt"), "k edited\n");
		const base = realHandlers();
		let reads = 0;
		await openChanges(worktree, {
			handlers: {
				...base,
				readFileChanges: async request => {
					reads += 1;
					if (reads > 1) throw new Error("Git went away.");
					return base.readFileChanges(request);
				},
			},
		});
		expect(await phone!.evaluate(`document.querySelectorAll("button[data-file-path]").length`)).toBe(1);
		await phone!.pullDown("[data-panel=changes]", 300);
		await phone!.until(`document.querySelector("[data-panel=changes] [role=alert]")`, "the problem showed");
		expect(await phone!.evaluate(`[document.querySelector("[data-panel=changes] [role=alert]").textContent, document.querySelectorAll("button[data-file-path='k.txt']").length]`))
			.toEqual(["Git went away.", 1]);
	});

	test.skipIf(realTimber === null)("a diff read that is rejected shows the error", async () => {
		const worktree = await makeWorktree({ "d.txt": "d\n" });
		writeFileSync(join(worktree, "d.txt"), "d edited\n");
		const base = realHandlers();
		await openChanges(worktree, { handlers: { ...base, readFileDiff: async () => { throw new Error("The diff could not be read."); } } });
		await phone!.tap(`button[data-file-path="d.txt"]`);
		await phone!.until(`document.querySelector("[data-screen=diff] [role=alert]")`, "the error showed");
		expect(await phone!.evaluate(`document.querySelector("[data-screen=diff] [role=alert]").textContent`)).toBe("The diff could not be read.");
	});

	test.skipIf(realTimber === null)("a list cut at the limit says how many are listed, and the note", async () => {
		const worktree = await makeWorktree({ "base.txt": "b\n" });
		for (let folder = 0; folder < 51; folder += 1) {
			mkdirSync(join(worktree, `many${folder}`));
			for (let file = 0; file < 100; file += 1) writeFileSync(join(worktree, `many${folder}`, `f${file}.txt`), "x\n");
		}
		const before = [fingerprint(primary), fingerprint(worktree)];
		await openChanges(worktree);
		expect(await phone!.evaluate(`[document.querySelector("[data-label=changed]").textContent, document.querySelectorAll("button[data-file-path]").length, document.querySelector("[data-panel=changes] .note").textContent]`))
			.toEqual([changedLabel(MAX_LISTED_FILES, true), MAX_LISTED_FILES, MORE_CHANGED_NOTE]);
		expect(changedLabel(MAX_LISTED_FILES, true)).toBe("Changed · 5,000+");
		expect([fingerprint(primary), fingerprint(worktree)]).toEqual(before);
	});
});
