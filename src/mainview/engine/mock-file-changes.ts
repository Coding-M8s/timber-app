import {
	type BaseComparison, type ChangedFileTextResult, type Comparison, type FileChange, type FileChangesResult, type FileDiffResult, MAX_DIFF_BYTES, MAX_LISTED_FILES, type FileDiffRequest,
	addedLineNumbers, parseDiff, readDiffOutput, sameFileChange, savedBaseRef, unchangedReadable, unstagedOver,
} from "../../shared/file-changes";
import { baseName } from "../../shared/base-name";
import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitRequest, type CommitResult, type GitOperation, NOT_COMMITTED, commitBlocker } from "../../shared/commit-staged";
import type { DiscardRequest, DiscardResult } from "../../shared/discard-files";
import { type StashRequest, type StashResult, decideStash, stashLine } from "../../shared/stash-files";
import { NOTHING_CHANGED, type StashActionRequest, type StashActionResult, describeStashCommands, planStashAction, stashActionProblem } from "../../shared/stash-actions";
import { type IndexAction, type IndexWriteRequest, type IndexWriteResult, describeGitCommand, sameArguments, shownChangedMessage } from "../../shared/index-writes";
import { type ChangeListing, NOT_DISCARDED, NOT_WRITTEN, planDiscard, planIndexWrite, diffTargetProblem } from "../../shared/change-writes";
import { type FinishOperationRequest, type FinishOperationResult, type ResolveConflictRequest, type ResolveConflictResult, finishArguments, planFinish, planResolve } from "../../shared/conflicts";
import type { Worktree } from "../../shared/model";
import { type WorktreeFileResult, fileContentOf } from "../../shared/worktree-files";
import { type DiffImageResult, type FileImageRequest, diffImageOf, diffImageSides } from "../../shared/diff-images";
import { STRIPES_PNG, mockImage } from "./mock-images";
import { SAMPLE_AVATAR_PNG } from "./mock-sidebar-icons";
import { mockPatch, newSideOf, oldSide } from "./mock-patch";

/**
 * A changed file of the pretend disk, with the text `git diff` would print for
 * it. An entry of the "base" area was committed on the branch, so it shows
 * only when comparing with the base. Every other entry shows in both
 * comparisons, as the main process would list it.
 */
export interface MockFileChange {
	change: FileChange;
	/** Exactly what Git would print. Empty for a file that is no longer changed. */
	patch: string;
	/** The whole file on disk, when it holds more than the patch shows: the unchanged lines between its hunks. */
	text?: string;
	/**
	 * The pictures of a changed image, in base64: `before` as the last commit,
	 * the index, or the branch point has it, `after` as it is staged or on disk.
	 */
	images?: MockImages;
}

/** The two sides of a pretend changed picture. */
export interface MockImages {
	before?: string;
	after?: string;
}

/**
 * A file of `lines` lines, `const lineN = N;`, with the lines at `edits`
 * changed, as `git diff` prints it with three lines of context, and the
 * whole file on disk. Its hunks leave unchanged lines between them.
 */
export function sampleSpreadEdit(path: string, lines: number, edits: readonly number[]): MockFileChange {
	const old = Array.from({ length: lines }, (_, index) => `export const line${index + 1} = ${index + 1};`);
	const now = old.map((line, index) => (edits.includes(index + 1) ? line.replace(/= (\d+);/, "= $1 * 10;") : line));
	const ranges: [number, number][] = [];
	for (const edit of [...edits].sort((a, b) => a - b)) {
		const [from, to] = [Math.max(1, edit - 3), Math.min(lines, edit + 3)];
		const last = ranges.at(-1);
		if (last && from <= last[1] + 1) last[1] = to;
		else ranges.push([from, to]);
	}
	const hunks = ranges.flatMap(([from, to]) => {
		const body: string[] = [];
		for (let number = from; number <= to; number++) {
			if (edits.includes(number)) body.push(`-${old[number - 1]}`, `+${now[number - 1]}`);
			else body.push(` ${old[number - 1]}`);
		}
		const count = to - from + 1;
		return [`@@ -${from},${count} +${from},${count} @@`, ...body];
	});
	const patch = [`diff --git a/${path} b/${path}`, "index 2c3d4e5..6f7a8b9 100644", `--- a/${path}`, `+++ b/${path}`, ...hunks, ""].join("\n");
	return { change: { area: "unstaged", kind: "modified", path, previousPath: null, added: null, removed: null, version: "" }, patch, text: `${now.join("\n")}\n` };
}

const header = (path: string, previous = path) => `diff --git a/${previous} b/${path}\n`;

/** A small edit, as `git diff` prints it. */
export function samplePatch(path: string): string {
	return [
		`${header(path).trimEnd()}`,
		"index 3b18e51..a9c5f02 100644",
		`--- a/${path}`,
		`+++ b/${path}`,
		"@@ -1,6 +1,7 @@",
		' import { readConfig } from "./config";',
		" ",
		"-export const retries = 3;",
		"+export const retries = 5;",
		"+export const backoffMilliseconds = 250;",
		" ",
		" export function connect() {",
		" \treturn readConfig();",
		"",
	].join("\n");
}

/** A new file, as `git diff --no-index /dev/null <file>` prints it. */
export function sampleNewFilePatch(path: string, lines: readonly string[] = ["export const enabled = true;", "export const name = \"sample\";"]): string {
	return [
		header(path).trimEnd(),
		"new file mode 100644",
		"index 0000000..5fe505c",
		"--- /dev/null",
		`+++ b/${path}`,
		`@@ -0,0 +1,${lines.length} @@`,
		...lines.map(line => `+${line}`),
		"",
	].join("\n");
}

const tracked = (area: FileChange["area"], kind: FileChange["kind"], path: string, patch: string, previousPath: string | null = null): MockFileChange =>
	({ change: { area, kind, path, previousPath, added: null, removed: null, version: "", ...(kind === "conflicted" ? { conflict: { ours: true, theirs: true, submodule: false } } : {}) }, patch });

/** A new, empty file Git does not track yet, as the Files panel's New file makes. */
export const emptyUntracked = (path: string): MockFileChange =>
	({ ...tracked("untracked", "untracked", path, [`diff --git a/${path} b/${path}`, "new file mode 100644", "index 0000000..e69de29", ""].join("\n")), text: "" });

/** An untracked file of one line. */
export const untrackedSample = (path: string, line: string): MockFileChange =>
	tracked("untracked", "untracked", path, sampleNewFilePatch(path, [line]));

/** A file modified on disk and not staged, as a small edit. */
export const modifiedSample = (path: string): MockFileChange => tracked("unstaged", "modified", path, samplePatch(path));

/**
 * The counts Git would give for a pretend patch: its added and removed lines,
 * none for a binary file or a conflict, and as many for a patch too large to
 * show as for any other.
 */
export function mockLineCounts(change: Pick<FileChange, "kind">, patch: string): { added: number | null; removed: number | null } {
	const diff = parseDiff(patch);
	if (diff.kind !== "text" || change.kind === "conflicted") return { added: null, removed: null };
	const lines = diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines));
	return { added: lines.filter(line => line.kind === "added").length, removed: lines.filter(line => line.kind === "removed").length };
}

/** A short text that changes with the patch, as the main process's version changes with the file. */
function mockVersion(patch: string): string {
	let hash = 5381;
	for (let index = 0; index < patch.length; index++) hash = (hash * 33 + patch.charCodeAt(index)) >>> 0;
	return `${patch.length.toString(36)}-${hash.toString(36)}`;
}

/** A pretend change as the engine answers it: with its counts and version from its patch. */
const answered = (file: MockFileChange): FileChange => ({ ...structuredClone(file.change), ...mockLineCounts(file.change, file.patch), version: mockVersion(file.images === undefined ? file.patch : file.patch + JSON.stringify(file.images)) });

/** A changed picture, as Git's binary diff and its two sides. */
export function sampleImageChange(area: FileChange["area"], kind: FileChange["kind"], path: string, images: MockImages): MockFileChange {
	const mode = kind === "modified" ? [] : [`${kind === "deleted" ? "deleted" : "new"} file mode 100644`];
	const before = images.before === undefined ? "/dev/null" : `a/${path}`;
	const after = images.after === undefined ? "/dev/null" : `b/${path}`;
	const patch = [`diff --git a/${path} b/${path}`, ...mode, "index 1f2e3d4..5c6b7a8 100644", `Binary files ${before} and ${after} differ`, ""].join("\n");
	return { ...tracked(area, kind, path, patch), images };
}

/** One side of a pretend picture, by the main process's rules. `disk` reads the pretend disk as a picture. */
export function imageMockFileChange(all: readonly MockFileChange[], worktree: Worktree, request: FileImageRequest, disk: (path: string) => WorktreeFileResult): DiffImageResult {
	const listing = listedMockFile(all, worktree, request);
	if (!listing.ok) return { outcome: "failed", message: listing.message };
	const { found } = listing;
	const { path } = request.file;
	if (!found) return { outcome: "failed", message: `${path} is not changed now. No changes were read.` };
	if (!diffImageSides(found.change.kind).includes(request.side)) return { outcome: "absent" };
	if (request.side === "after" && found.change.area !== "staged") return diffImageOf(disk(found.change.path));
	return mockImage(path, found.images?.[request.side]);
}

/** A file both sides changed, as Git's combined diff of a conflict. */
export const conflictedSample = (path: string): MockFileChange => tracked("conflicted", "conflicted", path, [
	`diff --cc ${path}`,
	"index 223b783,f70f10e..0000000",
	`--- a/${path}`,
	`+++ b/${path}`,
	"@@@ -1,1 -1,1 +1,5 @@@",
	"++<<<<<<< HEAD",
	" +export const vat = 0.21;",
	"++=======",
	"+ export const vat = 0.23;",
	"++>>>>>>> origin/main",
	"",
].join("\n"));

/** The gallery's committed changes and its conflict. */
function galleryBaseAndConflict(): MockFileChange[] {
	return [
		tracked("base", "modified", "src/tax/report.ts", samplePatch("src/tax/report.ts")),
		tracked("base", "added", "docs/tax.md", sampleNewFilePatch("docs/tax.md", ["# Tax rules", "", "Rates come from the finance team."])),
		conflictedSample("src/tax/rates.ts"),
	];
}

/** The gallery's staged changes. */
function galleryStaged(): MockFileChange[] {
	return [
		tracked("staged", "modified", "src/tax/rules.ts", samplePatch("src/tax/rules.ts")),
		tracked("staged", "renamed", "src/tax/brackets.ts", [
			"diff --git a/src/tax/bands.ts b/src/tax/brackets.ts",
			"similarity index 92%",
			"rename from src/tax/bands.ts",
			"rename to src/tax/brackets.ts",
			"index 1a2b3c4..5d6e7f8 100644",
			"--- a/src/tax/bands.ts",
			"+++ b/src/tax/brackets.ts",
			"@@ -1,3 +1,3 @@",
			"-export const bands = [10, 20, 40];",
			"+export const brackets = [10, 20, 40];",
			" ",
			" export default brackets;",
			"",
		].join("\n"), "src/tax/bands.ts"),
		tracked("staged", "added", "src/tax/exemptions.ts", [
			"diff --git a/src/tax/exemptions.ts b/src/tax/exemptions.ts",
			"new file mode 100644",
			"index 0000000..9a8b7c6",
			"--- /dev/null",
			"+++ b/src/tax/exemptions.ts",
			"@@ -0,0 +1,2 @@",
			"+export const exempt = new Set([\"books\", \"food\"]);",
			"+export const isExempt = (kind: string) => exempt.has(kind);",
			"",
		].join("\n")),
		tracked("staged", "deleted", "src/tax/legacy.ts", [
			"diff --git a/src/tax/legacy.ts b/src/tax/legacy.ts",
			"deleted file mode 100644",
			"index 4d5e6f7..0000000",
			"--- a/src/tax/legacy.ts",
			"+++ /dev/null",
			"@@ -1,2 +0,0 @@",
			"-// Kept for the 2019 reports.",
			"-export const legacy = true;",
			"\\ No newline at end of file",
			"",
		].join("\n")),
	];
}

/** The gallery's unstaged changes, a binary one and one too large to show among them. */
function galleryUnstaged(): MockFileChange[] {
	const big = Array.from({ length: 6000 }, (_, index) => `export const row${index} = ${index};`);
	return [
		tracked("unstaged", "modified", "src/tax/rules.ts", samplePatch("src/tax/rules.ts").replace("retries = 5", "retries = 8")),
		tracked("unstaged", "modified", "src/invoice/total.ts", samplePatch("src/invoice/total.ts")),
		sampleSpreadEdit("src/invoice/lines.ts", 40, [6, 24]),
		sampleImageChange("unstaged", "modified", "assets/logo.png", { before: SAMPLE_AVATAR_PNG, after: STRIPES_PNG }),
		sampleImageChange("unstaged", "deleted", "assets/old-mark.png", { before: SAMPLE_AVATAR_PNG }),
		tracked("unstaged", "modified", "src/generated/rows.ts", [
			"diff --git a/src/generated/rows.ts b/src/generated/rows.ts",
			"index 0a0a0a0..1b1b1b1 100644",
			"--- a/src/generated/rows.ts",
			"+++ b/src/generated/rows.ts",
			`@@ -1,0 +1,${big.length} @@`,
			...big.map(line => `+${line}`),
			"",
		].join("\n")),
		tracked("unstaged", "deleted", "docs/old-notes.md", [
			"diff --git a/docs/old-notes.md b/docs/old-notes.md",
			"deleted file mode 100644",
			"index 7e8f9a0..0000000",
			"--- a/docs/old-notes.md",
			"+++ /dev/null",
			"@@ -1 +0,0 @@",
			"-Notes from the first sprint.",
			"",
		].join("\n")),
		tracked("unstaged", "type-changed", "config/current", [
			"diff --git a/config/current b/config/current",
			"deleted file mode 120000",
			"index 7ad106d..0000000",
			"--- a/config/current",
			"+++ /dev/null",
			"@@ -1 +0,0 @@",
			"-config/2024.json",
			"\\ No newline at end of file",
			"diff --git a/config/current b/config/current",
			"new file mode 100644",
			"index 0000000..b9bca01",
			"--- /dev/null",
			"+++ b/config/current",
			"@@ -0,0 +1 @@",
			"+{ \"year\": 2025 }",
			"",
		].join("\n")),
		tracked("unstaged", "modified", "src/invoice/format.ts", samplePatch("src/invoice/format.ts")),
	];
}

/** The gallery's untracked files. */
function galleryUntracked(): MockFileChange[] {
	return [
		tracked("untracked", "untracked", "src/tax/new rules.ts", sampleNewFilePatch("src/tax/new rules.ts")),
		tracked("untracked", "untracked", "src/tax/zażółć.ts", sampleNewFilePatch("src/tax/zażółć.ts")),
		tracked("untracked", "untracked", "notes/todo.md", sampleNewFilePatch("notes/todo.md", ["- check rounding", "- ask finance"])),
		emptyUntracked("notes/empty.txt"),
		sampleImageChange("untracked", "untracked", "assets/badge.png", { after: STRIPES_PNG }),
		tracked("untracked", "untracked", "assets/icon.ico", [
			"diff --git a/assets/icon.ico b/assets/icon.ico",
			"new file mode 100644",
			"index 0000000..88768ef",
			"Binary files /dev/null and b/assets/icon.ico differ",
			"",
		].join("\n")),
		// A clone left inside the worktree: Git lists the folder once, with a slash, and shows no diff of it (issue 1586).
		tracked("untracked", "untracked", "vendor/old-clone/", ""),
	];
}

/** Every kind of change the tab shows, for one worktree of the browser build. */
function gallery(): MockFileChange[] {
	return [...galleryBaseAndConflict(), ...galleryStaged(), ...galleryUnstaged(), ...galleryUntracked()];
}

/** The worktree of the browser build that shows every kind of change. */
export const GALLERY_WORKTREE = "/work/billing-worktrees/feat-tax-rules";

/**
 * What the pretend Git lists for a worktree: its modified and untracked files
 * as small edits and new files, and a worktree with a saved base has a
 * committed edit of README.md on its branch.
 */
export function derivedFileChanges(worktree: Worktree): MockFileChange[] {
	if (worktree.path === GALLERY_WORKTREE) return gallery();
	if (worktree.changes.kind !== "known") return [];
	return [
		...(worktree.base?.kind === "assigned" || worktree.base?.kind === "commit" ? [tracked("base", "modified", "README.md", samplePatch("README.md"))] : []),
		...worktree.changes.modified.map(modifiedSample),
		...worktree.changes.untracked.map(path => tracked("untracked", "untracked", path, sampleNewFilePatch(path))),
	];
}

/** The remotes of every pretend repository that has one, as `git remote` names them. */
export const MOCK_REMOTES: readonly string[] = ["origin"];

/** The pretend branch point of every worktree with a usable base. */
export const MOCK_BRANCH_POINT = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

/** Whether the pretend worktree can be compared with its base: any saved base the main process would take, at `MOCK_BRANCH_POINT`. */
export function mockBase(worktree: Worktree): BaseComparison {
	const saved = savedBaseRef(worktree.base);
	if (!saved.ok) return { usable: false, reason: saved.reason };
	return { usable: true, ref: saved.ref, name: baseName(saved.ref, MOCK_REMOTES), commit: MOCK_BRANCH_POINT };
}

/**
 * The pretend files as one comparison lists them. Uncommitted leaves out what
 * was committed. Base keeps conflicts, lists every other tracked change once
 * in the "base" area, and untracked files in their own.
 */
export function compareMockFiles(files: readonly MockFileChange[], compare: Comparison): MockFileChange[] {
	if (compare === "uncommitted") return files.filter(file => file.change.area !== "base");
	const listed: MockFileChange[] = files.filter(file => file.change.area === "conflicted" || file.change.area === "base");
	const seen = new Set(listed.map(file => file.change.path));
	for (const file of files) {
		if ((file.change.area !== "staged" && file.change.area !== "unstaged") || seen.has(file.change.path)) continue;
		seen.add(file.change.path);
		listed.push({ ...file, change: { ...file.change, area: "base" } });
	}
	return [...listed, ...files.filter(file => file.change.area === "untracked")];
}

/** The comparison the main process would answer with: "base" only when the base can be used. */
const comparedFor = (worktree: Worktree, compare: Comparison): { compared: Comparison; base: BaseComparison } => {
	const base = mockBase(worktree);
	return { compared: compare === "base" && base.usable ? "base" : "uncommitted", base };
};

/** Answer a listing from the pretend files, as the main process would. `operation` is the pretend merge or rebase in progress; `hasCommit` is false before the pretend first commit. */
export function listMockFileChanges(all: readonly MockFileChange[], worktree: Worktree, compare: Comparison, operation: GitOperation | null = null, hasCommit = true): FileChangesResult {
	const { compared, base } = comparedFor(worktree, compare);
	const files = compareMockFiles(all, compared);
	return {
		outcome: "read",
		files: files.slice(0, MAX_LISTED_FILES).map(answered),
		more: files.length > MAX_LISTED_FILES,
		compared,
		base,
		hasCommit,
		operation,
		detached: worktree.detached,
	};
}

/** The pretend file a diff request names, as its comparison lists it now, with that list, or why the request is refused. */
function listedMockFile(all: readonly MockFileChange[], worktree: Worktree, request: FileDiffRequest): { ok: true; files: MockFileChange[]; found: MockFileChange | undefined } | { ok: false; message: string } {
	const { file } = request;
	const problem = diffTargetProblem(file);
	if (problem !== null) return { ok: false, message: problem };
	const files = compareMockFiles(all, comparedFor(worktree, request.compare).compared);
	return { ok: true, files, found: files.find(candidate => candidate.change.area === file.area && candidate.change.path === file.path) };
}

/** Answer a diff from the pretend files, as the main process would, through the same parser. */
export function diffMockFileChange(all: readonly MockFileChange[], worktree: Worktree, request: FileDiffRequest): FileDiffResult {
	const listing = listedMockFile(all, worktree, request);
	if (!listing.ok) return { outcome: "failed", message: listing.message };
	const { found } = listing;
	if (!found) return { outcome: "read", file: null, diff: { kind: "unchanged" } };
	// As answered, with their counts, which tell a binary file (`unstagedOver`).
	const unstaged = request.withUnstaged === true ? unstagedOver(answered(found), listing.files.map(answered)) : null;
	if (unstaged !== null) return combinedMockDiff(found, listing.files.find(other => other.change.area === unstaged.area && other.change.path === unstaged.path)!);
	const tooLarge = new TextEncoder().encode(found.patch).byteLength > MAX_DIFF_BYTES;
	return { outcome: "read", file: answered(found), diff: readDiffOutput(tooLarge ? "" : found.patch, tooLarge) };
}

/** A staged file with its unstaged edits as one diff, from the pretend last commit to the pretend disk. */
function combinedMockDiff(staged: MockFileChange, unstaged: MockFileChange): FileDiffResult {
	const onDisk = newSideOf(unstaged) ?? "";
	const committed = oldSide(staged.patch, oldSide(unstaged.patch, onDisk));
	const patch = mockPatch(staged.change.path, staged.change.kind === "added" ? null : committed, onDisk);
	return { outcome: "read", file: answered(staged), diff: readDiffOutput(patch, false), notStaged: addedLineNumbers(parseDiff(unstaged.patch)) };
}

/**
 * The pretend files once `path` was saved as `text` over `before`: the entry
 * against the disk shows the edit, a new one beside a staged file, and none
 * when the text is what is staged or committed again.
 */
export function savedMockFile(all: readonly MockFileChange[], path: string, before: string, text: string): MockFileChange[] {
	const onDisk = all.find(file => file.change.path === path && (file.change.area === "unstaged" || file.change.area === "untracked" || file.change.area === "conflicted"));
	if (onDisk?.change.area === "conflicted") return [...all];
	const old = onDisk === undefined ? before : onDisk.change.area === "untracked" ? null : oldSide(onDisk.patch, before);
	const saved: MockFileChange = { change: onDisk?.change ?? { area: "unstaged", kind: "modified", path, previousPath: null, added: null, removed: null, version: "" }, patch: mockPatch(path, old, text), text };
	const others = all.filter(file => file !== onDisk);
	if (old === text) return others;
	return onDisk === undefined ? [...others, saved] : all.map(file => (file === onDisk ? saved : file));
}

/**
 * Answer the text of a changed file from the pretend files, by the main
 * process's rules: only a file listed now, in the comparison and area asked,
 * whose new side is the file on disk (`unchangedReadable`), and only one with
 * `text`, which is not binary or too large.
 */
export function textMockChangedFile(all: readonly MockFileChange[], worktree: Worktree, request: FileDiffRequest): ChangedFileTextResult {
	const { file } = request;
	const listing = listedMockFile(all, worktree, request);
	if (!listing.ok) return { outcome: "failed", message: listing.message };
	const { files, found } = listing;
	if (!found || !unchangedReadable(found.change, files.map(other => other.change))) return { outcome: "unavailable", message: `${file.path} is not a changed file whose text can be read. The file was not read.` };
	if (found.text === undefined) return { outcome: "unavailable", message: `${file.path} has no text here. The file was not read.` };
	const content = fileContentOf(new TextEncoder().encode(found.text), found.text.length);
	if (content.kind !== "text") return { outcome: "unavailable", message: `${file.path} is binary or too large to show in full. The file was not read.` };
	return { outcome: "read", text: content.text };
}

/** The patch of a file staged whole: a new file stays new, a conflict becomes the edit it was resolved to. */
function stagedPatch(file: MockFileChange): string {
	if (file.change.kind === "conflicted") return samplePatch(file.change.path);
	return file.patch;
}

/**
 * The pretend files after `git add` or `git restore --staged`, as Git would
 * list them. Staging moves a file to Staged, or into its staged entry when it
 * has one; a new file is staged as added, and a conflict as modified.
 * Unstaging moves a file to Unstaged, or leaves only its unstaged entry when
 * it has one; an added file becomes untracked, and a rename an unstaged
 * deletion of the old path and an untracked new one.
 */
export function writeMockIndex(all: readonly MockFileChange[], action: IndexAction, targets: readonly MockFileChange[]): MockFileChange[] {
	const moved = (file: MockFileChange) => targets.some(target => sameFileChange(target.change, file.change));
	const kept = all.filter(file => !moved(file));
	const added: MockFileChange[] = [];
	for (const file of targets) added.push(...(action === "stage" ? stagedEntries(file, kept) : unstagedEntries(file, kept)));
	return [...kept, ...added];
}

const hasEntry = (files: readonly MockFileChange[], area: FileChange["area"], path: string) => files.some(file => file.change.area === area && file.change.path === path);

/** What staging one file adds to the list: its staged entry, or nothing when it has one already in `kept`. */
export function stagedEntries(file: MockFileChange, kept: readonly MockFileChange[]): MockFileChange[] {
	if (hasEntry(kept, "staged", file.change.path)) return [];
	const kind = file.change.kind === "untracked" ? "added" : file.change.kind === "conflicted" ? "modified" : file.change.kind;
	return [{ ...file, change: { ...file.change, area: "staged", kind, previousPath: null }, patch: stagedPatch(file) }];
}

/**
 * What unstaging one file adds to the list, as `writeMockIndex` tells it.
 * An added file edited again also takes its unstaged entry out of `kept`.
 */
export function unstagedEntries(file: MockFileChange, kept: MockFileChange[]): MockFileChange[] {
	const { path } = file.change;
	if (file.change.kind === "renamed" && file.change.previousPath !== null) {
		const previous = file.change.previousPath;
		const deleted = tracked("unstaged", "deleted", previous, `diff --git a/${previous} b/${previous}\ndeleted file mode 100644\nindex 1a2b3c4..0000000\n`);
		return hasEntry(kept, "untracked", path) ? [deleted] : [deleted, tracked("untracked", "untracked", path, sampleNewFilePatch(path))];
	}
	if (file.change.kind === "added") {
		// A file edited again after it was staged: its new content is all of it now, untracked.
		const edited = kept.findIndex(other => other.change.area === "unstaged" && other.change.path === path);
		if (edited >= 0) kept.splice(edited, 1);
		return [{ ...file, change: { ...file.change, area: "untracked", kind: "untracked" }, patch: sampleNewFilePatch(path) }];
	}
	if (hasEntry(kept, "unstaged", path)) return [];
	return [{ ...file, change: { ...file.change, area: "unstaged" } }];
}

/** The pretend Uncommitted list as a write is decided against it (../../shared/change-writes.ts). */
const mockListing = (all: readonly MockFileChange[], hasCommit: boolean): { listed: MockFileChange[]; listing: ChangeListing } => {
	const listed = compareMockFiles(all, "uncommitted");
	return { listed, listing: { files: listed.map(file => file.change), truncated: false, hasCommit } };
};

/** The pretend files a plan names, in its order. */
const plannedFiles = (listed: readonly MockFileChange[], files: readonly FileChange[]): MockFileChange[] =>
	files.flatMap(change => listed.filter(file => sameFileChange(file.change, change)));

/**
 * Answer a stage or unstage from the pretend files with the main process's
 * decision (`planIndexWrite`), from the Uncommitted list now and whether the
 * pretend worktree has a commit, and the same refusal when `shown` is not
 * the command. Gives the files after the write, or null when nothing changed.
 */
export function answerMockIndexWrite(all: readonly MockFileChange[], action: IndexAction, request: IndexWriteRequest, hasCommit = true): { result: IndexWriteResult; files: MockFileChange[] | null } {
	const { listed, listing } = mockListing(all, hasCommit);
	const plan = planIndexWrite(action, request, listing);
	if (!plan.ok) return { result: { outcome: "refused", message: plan.message }, files: null };
	const line = describeGitCommand(plan.command);
	if (!sameArguments(plan.command.args, request.shown)) return { result: { outcome: "refused", message: shownChangedMessage(line, NOT_WRITTEN[action]) }, files: null };
	return { result: { outcome: "written", command: line }, files: writeMockIndex(all, action, plannedFiles(listed, plan.files)) };
}

/**
 * Answer a discard from the pretend files with the main process's decision
 * (`planDiscard`), as `answerMockIndexWrite` answers a stage. An unstaged
 * file leaves Unstaged and keeps what is staged; a staged one leaves Staged
 * and Unstaged both, as HEAD's version comes back on disk; an untracked one
 * is gone. Gives the files after the discard, or null when nothing changed.
 */
export function answerMockDiscard(all: readonly MockFileChange[], request: DiscardRequest, hasCommit = true): { result: DiscardResult; files: MockFileChange[] | null } {
	const { listed, listing } = mockListing(all, hasCommit);
	const plan = planDiscard(request, listing);
	if (!plan.ok) return { result: { outcome: "refused", message: plan.message }, files: null };
	const line = describeGitCommand(plan.command);
	if (!sameArguments(plan.command.args, request.shown)) return { result: { outcome: "refused", message: shownChangedMessage(line, NOT_DISCARDED) }, files: null };
	const found = plannedFiles(listed, plan.files);
	const staged = new Set(found.filter(file => file.change.area === "staged").map(file => file.change.path));
	const gone = (file: MockFileChange) => found.some(target => sameFileChange(target.change, file.change)) || (file.change.area === "unstaged" && staged.has(file.change.path));
	return { result: { outcome: "written", command: line }, files: all.filter(file => !gone(file)) };
}

/**
 * Answer a stash from the pretend files with the main process's decision
 * (`decideStash`): every entry that goes leaves the list. Gives the files
 * after it and the stash's line, or null for both when nothing changed.
 */
export function answerMockStash(all: readonly MockFileChange[], request: StashRequest, branch: string, hasCommit = true): { result: StashResult; files: MockFileChange[] | null; stashed: MockFileChange[]; line: string | null } {
	const { listed, listing } = mockListing(all, hasCommit);
	const decided = decideStash(request, listing, branch);
	if (!decided.ok) return { result: { outcome: "refused", message: decided.message }, files: null, stashed: [], line: null };
	const line = stashLine(request.message, branch, "1111111 A commit");
	const gone = plannedFiles(listed, decided.plan.files);
	const [store, ...then] = decided.plan.commands;
	const command = [{ args: [...store!.args.slice(0, 3), line, "2222222"], input: null }, ...then].map(describeGitCommand).join("\n");
	const goes = (file: MockFileChange) => gone.some(target => sameFileChange(target.change, file.change));
	return { result: { outcome: "written", command }, files: all.filter(file => !goes(file)), stashed: all.filter(goes), line };
}

/**
 * Answer a Pop, Apply, or Drop from the pretend files, refused as the main
 * process would refuse it (`stashActionProblem`). `held` is what the stash
 * holds. Gives the files after it, or null when they did not change, and
 * whether the stash is dropped.
 */
export function answerMockStashAction(all: readonly MockFileChange[], request: StashActionRequest, hashes: readonly string[], held: readonly MockFileChange[]): { result: StashActionResult; files: MockFileChange[] | null; drop: boolean } {
	const nothing = (result: StashActionResult) => ({ result, files: null, drop: false });
	const problem = stashActionProblem(request, { hashes, conflicted: all.some(file => file.change.area === "conflicted") });
	if (problem !== null) return nothing({ outcome: "refused", message: problem });
	const { action, stash } = request;
	const command = describeStashCommands(planStashAction(action, stash).commands);
	const done = { outcome: "done" as const, command, note: null };
	if (action === "drop") return { result: done, files: null, drop: true };
	const listed = new Set(all.map(file => file.change.path));
	const standing = held.find(file => file.change.area === "untracked" && listed.has(file.change.path))?.change.path;
	if (standing !== undefined) return nothing({ outcome: "refused", message: `Git would not restore ${standing}: ${standing} already exists. ${NOTHING_CHANGED}` });
	const blocked = held.find(file => listed.has(file.change.path))?.change.path;
	if (blocked !== undefined) return nothing({ outcome: "failed", command, message: `error: Your local changes to the following files would be overwritten by merge:\n\t${blocked}\n${NOTHING_CHANGED}` });
	return { result: done, files: [...all, ...held], drop: action === "pop" };
}

/**
 * Answer a commit from the pretend files, as the main process would: refused
 * for the reasons the window gives (`commitBlocker`) and when `shown` is not
 * `COMMIT_ARGUMENTS`. Committed, the staged files leave the list. Gives the
 * files after the commit, or null when nothing changed.
 */
export function answerMockCommit(all: readonly MockFileChange[], request: CommitRequest, worktree: Worktree, operation: GitOperation | null, hash: string): { result: CommitResult; files: MockFileChange[] | null } {
	const refuse = (message: string) => ({ result: { outcome: "refused" as const, message: `${message} ${NOT_COMMITTED}` }, files: null });
	const staged = compareMockFiles(all, "uncommitted").filter(file => file.change.area === "staged");
	const blocker = commitBlocker({ staged: staged.length, operation, detached: worktree.detached, message: request.message });
	if (blocker !== null) return refuse(blocker);
	if (!sameArguments(COMMIT_ARGUMENTS, request.shown)) return { result: { outcome: "refused", message: shownChangedMessage(COMMIT_COMMAND_LINE, NOT_COMMITTED) }, files: null };
	const files = all.filter(file => !staged.includes(file));
	return { result: { outcome: "committed", command: COMMIT_COMMAND_LINE, commit: hash, short: hash.slice(0, 7) }, files };
}

/**
 * Answer a conflict resolved with one side from the pretend files, with the
 * main process's decision (`planResolve`): the file moves to Staged, as a
 * deletion when that side deleted it. Gives the files after it, or null when
 * nothing changed.
 */
export function answerMockResolve(all: readonly MockFileChange[], request: ResolveConflictRequest): { result: ResolveConflictResult; files: MockFileChange[] | null } {
	const found = all.find(file => file.change.area === "conflicted" && file.change.path === request?.path);
	const plan = planResolve(request, found === undefined ? undefined : answered(found));
	if (!plan.ok || found === undefined) return { result: { outcome: "refused", message: plan.ok ? "" : plan.message }, files: null };
	const { conflict, ...change } = found.change;
	const kind = conflict?.[request.side] ? "modified" : "deleted";
	const resolved: MockFileChange = { change: { ...change, area: "staged", kind }, patch: samplePatch(change.path) };
	return { result: { outcome: "written", command: describeGitCommand(plan.commands.at(-1)!) }, files: [...all.filter(file => file !== found), resolved] };
}

/**
 * Answer Continue or Abort from the pretend files, with the main process's
 * decision (`planFinish`). Either ends the pretend operation: continued, what
 * was staged is committed, and aborted, it is gone with the conflicts.
 */
export function answerMockFinish(all: readonly MockFileChange[], request: FinishOperationRequest, operation: GitOperation | null): { result: FinishOperationResult; files: MockFileChange[] | null } {
	const conflicts = all.filter(file => file.change.area === "conflicted").length;
	const plan = planFinish(request, { operation, conflicts, truncated: false });
	if (!plan.ok) return { result: { outcome: "refused", message: plan.message }, files: null };
	const line = describeGitCommand(plan.command);
	if (!sameArguments(finishArguments(request.operation, request.action), request.shown)) return { result: { outcome: "refused", message: shownChangedMessage(line, "Nothing was run.") }, files: null };
	return { result: { outcome: "finished", command: line }, files: all.filter(file => file.change.area !== "staged" && file.change.area !== "conflicted") };
}
