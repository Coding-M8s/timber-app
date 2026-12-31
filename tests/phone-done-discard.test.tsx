import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { FileChange } from "../src/shared/file-changes";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { MAX_ARGUMENT_CHARACTERS, describeGitCommand } from "../src/shared/index-writes";
import { discardCommand } from "../src/shared/discard-files";
import { type DonePreview, describeDoneApply, describeDonePreview } from "../src/shared/timber-done";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { DONE_REVIEW_KEEP_BRANCH_HINT, DONE_REVIEW_STAYS, DONE_REVIEW_SWITCH_HINT, DONE_REVIEW_SWITCH_LABEL } from "../src/mainview/done-format";
import { DISCARD_TOO_LARGE, armedLabel, discardNotes, discardSheet, discardOffer, discardTitle, discardableGroups, heldDraftsNote, runDiscard } from "../src/phone/discard-plan";
import { DONE_PREVIEW_COMMAND_LABEL, describeIgnoredEffect, describeUnpublishedCommits } from "../src/mainview/done-format";
import { NO_DONE_CHOICES, applyProblem, doneCautions, doneNote, doneNotice, doneOptionsOf, doneSessions, doneTitle, removalList, runApply, runPreview } from "../src/phone/done-format";
import { unsavedOnPhone } from "../src/shared/unsaved-text";
import { shownDiscard } from "../src/phone/use-discarding";
import { createFileDrafts, memoryDrafts } from "../src/phone/file-drafts";
import { describeDoneSessionsWarning } from "../src/mainview/terminal-format";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { DiscardSheet } from "../src/phone/screens/DiscardSheet";
import { DoneView } from "../src/phone/screens/DoneSheet";
import { ChangesPanel } from "../src/phone/screens/ChangesPanel";
import { type DoneState, createDoneController } from "../src/phone/use-done";

/** The Done and Discard sheets of issue 458: their pure plans, the runs, and how each state draws, in Bun. The taps are in tests/phone-actions-browser.test.ts. */

const repository = sampleRepositories[0]!;
const linked = repository.worktrees.find(worktree => !worktree.primary && worktree.changes.kind === "known" && worktree.changes.modified.length > 0)!;
const ignore = () => {};
const file = (area: FileChange["area"], path: string, kind: FileChange["kind"] = "modified", previousPath: string | null = null): FileChange => ({ area, kind, path, previousPath, added: 1, removed: 0, version: "v" });

async function previewOf(options = NO_DONE_CHOICES): Promise<{ id: string; preview: DonePreview }> {
	const answer = await createMockEngine(sampleRepositories).previewDone({ repository: repository.path, path: linked.path, options: { ...options, base: null, review: "keep" } });
	if (answer.outcome !== "previewed") throw new Error(`The mock gave no preview: ${JSON.stringify(answer)}`);
	return answer;
}

describe("the Done plan", () => {
	test("the removal list holds the folder, the branch, every changed and untracked file, and the ignored paths, and follows the keep choices", async () => {
		const { preview } = await previewOf();
		const list = removalList(preview);
		expect(list[0]).toEqual({ name: linked.path, kind: "folder" });
		expect(list[1]).toEqual({ name: preview.worktree.branch!, kind: "local branch" });
		const changes = preview.worktree.changes;
		if (changes.kind !== "known") throw new Error("known");
		expect(list.filter(item => item.kind === "modified").map(item => item.name)).toEqual(changes.modified);
		expect(list.filter(item => item.kind === "untracked").map(item => item.name)).toEqual(changes.untracked);
		expect(list.filter(item => item.kind === "ignored").map(item => item.name)).toEqual(preview.ignored);
		const keptBranch = removalList((await previewOf({ keepBranch: true, keepIgnored: false, deleteReview: false })).preview);
		expect(keptBranch.map(item => item.kind)).not.toContain("local branch");
		// Timber refuses a preview that keeps ignored files while there are some, so an ignored path is listed only when they go.
		const keptIgnored = removalList({ ...preview, options: { ...preview.options, discardIgnored: false } });
		expect(keptIgnored.map(item => item.kind)).not.toContain("ignored");
	});

	test("the title names the worktree, and the note says what goes and that the preview runs out, with the time only as a hint", async () => {
		expect(doneTitle(linked)).toMatch(/^Done with \S+/);
		const { preview } = await previewOf();
		expect(doneNote(preview)).toContain("local branch");
		expect(doneNote(preview)).toContain("10 minutes");
		expect(doneNote({ ...preview, expiresAt: Number.NaN })).not.toContain("about");
		expect(doneNote({ ...preview, options: { ...preview.options, keepBranch: true } })).not.toContain("local branch");
	});

	test("a preview is asked with the two choices only, and a failure or a rejection is its reason, never a preview to apply", async () => {
		const asked: unknown[] = [];
		const engine = { previewDone: async (request: unknown) => { asked.push(request); return { outcome: "failed", failure: { command: null, diagnostic: "Refused.", output: { text: "More.", truncated: false } } }; } } as unknown as PhoneEngine;
		expect(await runPreview(engine, "/r", "/r/w", { keepBranch: true, keepIgnored: false, deleteReview: false })).toEqual({ outcome: "failed", problem: "Refused.\nMore." });
		expect(asked).toEqual([{ repository: "/r", path: "/r/w", options: { keepBranch: true, keepIgnored: false, base: null, review: "keep" } }]);
		const rejecting = { previewDone: () => Promise.reject(new Error("Done and Discard from phones and computers are off.")) } as unknown as PhoneEngine;
		expect(await runPreview(rejecting, "/r", "/r/w", NO_DONE_CHOICES)).toEqual({ outcome: "failed", problem: "Done and Discard from phones and computers are off." });
	});

	test("an apply names the preview, and a failure, a refusal, or a rejection is a stop with its reason", async () => {
		const sent: unknown[] = [];
		const answer = (result: unknown) => ({ applyDone: async (request: unknown) => { sent.push(request); return result; } }) as unknown as PhoneEngine;
		expect(await runApply(answer({ outcome: "removed", review: null }), "/r", "/r/w", "p1")).toEqual({ outcome: "removed", review: null });
		expect(sent).toEqual([{ repository: "/r", path: "/r/w", preview: "p1" }]);
		const failed = { outcome: "failed", ran: false, failure: { command: null, diagnostic: "The app no longer holds that preview.", output: null } } as const;
		expect(await runApply(answer(failed), "/r", "/r/w", "p1")).toEqual({ outcome: "stopped", problem: "The app no longer holds that preview." });
		expect(applyProblem({ outcome: "removed", review: null })).toBeNull();
		const rejecting = { applyDone: () => Promise.reject(new Error("The desktop did not answer.")) } as unknown as PhoneEngine;
		expect(await runApply(rejecting, "/r", "/r/w", "p1")).toEqual({ outcome: "stopped", problem: "The desktop did not answer." });
	});
});

describe("the Done sheet draws", () => {
	const draw = (state: DoneState, choices = NO_DONE_CHOICES, more: { ending?: string; edits?: string } = {}) => renderToStaticMarkup(<DoneView worktree={linked} ending={more.ending ?? null} edits={more.edits ?? null} onDiscardEdits={ignore} done={{ choices, state, reviewOffered: false, keepBranch: ignore, keepIgnored: ignore, deleteReview: ignore, again: ignore, apply: ignore }} onCancel={ignore} />);

	test("a preview: the list, the review line, both boxes, the apply command, and Remove worktree in the error style", async () => {
		const { id, preview } = await previewOf();
		const markup = draw({ kind: "ready", id, preview });
		expect(markup).toContain('data-sheet="done"');
		expect(markup).toContain(`aria-label="${doneTitle(linked)}"`);
		expect(markup).toContain('data-removal="folder"');
		expect(markup).toContain('data-removal="local branch"');
		expect(markup).toContain(DONE_REVIEW_STAYS);
		expect(markup).toContain('data-switch="keep-branch"');
		expect(markup).toContain("Remove the folder only.");
		expect(markup).toContain('data-switch="keep-ignored"');
		expect(markup).toContain("Timber refuses while there are some, instead of deleting them.");
		expect(markup).toContain("Runs on the desktop");
		expect(markup).toContain(describeDoneApply(linked.path).replaceAll("<", "&lt;").replaceAll(">", "&gt;"));
		expect(markup).toMatch(/class="button-second button-danger" data-action="remove">Remove worktree</);
		expect(markup).not.toContain("data-action=\"preview-again\"");
	});

	test("the boxes show the choices, and a running removal turns everything off", async () => {
		const { id, preview } = await previewOf({ keepBranch: true, keepIgnored: false, deleteReview: false });
		const markup = draw({ kind: "ready", id, preview }, { keepBranch: true, keepIgnored: false, deleteReview: false });
		expect(markup).toMatch(/<input type="checkbox" checked=""/);
		const applying = draw({ kind: "applying", id, preview }, { keepBranch: true, keepIgnored: false, deleteReview: false });
		expect(applying).toContain("Removing…");
		expect(applying.match(/disabled/g)?.length).toBe(4);
	});

	test("while waiting it says so and offers only Cancel", () => {
		const markup = draw({ kind: "previewing" });
		expect(markup).toContain('data-loading="true"');
		expect(markup).not.toContain('data-action="remove"');
		expect(markup).toContain('data-action="cancel"');
	});

	test("a refused preview shows the reason, both keep boxes, the preview command, and Preview again, and no way to remove", () => {
		const choices = { keepBranch: false, keepIgnored: true, deleteReview: false };
		const markup = draw({ kind: "refused", problem: "Timber refused: there are ignored files." }, choices);
		expect(markup).toContain('role="alert"');
		expect(markup).toContain("there are ignored files");
		expect(markup).toContain('data-switch="keep-branch"');
		expect(markup).toContain('data-switch="keep-ignored"');
		expect(markup).toContain(DONE_PREVIEW_COMMAND_LABEL);
		expect(markup).toContain(describeDonePreview(linked.path, { ...choices, base: null, review: "keep" }));
		expect(markup).toContain('data-action="preview-again"');
		expect(markup).not.toContain('data-action="remove"');
		expect(markup).not.toContain("Runs on the desktop");
	});

	test("the preview command shows while waiting and with the preview, under its own label, apart from the apply command", async () => {
		const waiting = draw({ kind: "previewing" });
		expect(waiting).toContain(DONE_PREVIEW_COMMAND_LABEL);
		expect(waiting).toContain('data-commands="preview"');
		expect(waiting).toContain("timber __ide-done preview");
		const { id, preview } = await previewOf();
		for (const state of [{ kind: "ready", id, preview }, { kind: "applying", id, preview }] as const) {
			const markup = draw(state);
			expect(markup).toContain(DONE_PREVIEW_COMMAND_LABEL);
			expect(markup).toContain('data-commands="preview"');
			expect(markup).toContain("Runs on the desktop");
			expect(markup).toContain('data-commands="sheet"');
		}
	});

	test("it says what the desktop warns: commits only on the branch that goes, and why Timber could not list the changes", async () => {
		const { id, preview } = await previewOf();
		const sync = { kind: "unpublished" } as const;
		const lost = describeUnpublishedCommits(preview, sync)!;
		const branch = preview.worktree.branch;
		const said = [describeIgnoredEffect(preview)];
		expect(doneCautions(preview, { branch, sync })).toEqual([lost, ...said]);
		expect(doneCautions({ ...preview, options: { ...preview.options, keepBranch: true } }, { branch, sync })).toEqual(said);
		expect(doneCautions({ ...preview, options: { ...preview.options, discardIgnored: false } }, { branch, sync: null })).toEqual([]);
		// The list has another branch checked out by now: how it stands says nothing of the one the preview names.
		expect(doneCautions(preview, { branch: "another", sync })).toEqual(said);
		const unknown = { ...preview, worktree: { ...preview.worktree, changes: { kind: "unknown", reason: "git status failed." } } } as DonePreview;
		expect(doneCautions(unknown, { branch, sync: null })).toContain("Timber could not list the modified and untracked files: git status failed.");
		// On a detached HEAD the desktop's sentence says so, since the preview does not know of commits made there.
		const detached = { ...preview, worktree: { ...preview.worktree, branch: null, head: "0123456789abcdef" } };
		const line = "No local branch is deleted: the worktree is on a detached HEAD at 0123456.";
		expect(doneCautions(detached, { branch: null, sync: null })).toEqual([line, ...said]);
		expect(draw({ kind: "ready", id, preview: detached })).toContain(line);
		const markup = renderToStaticMarkup(<DoneView worktree={{ ...linked, sync }} ending={null} edits={null} onDiscardEdits={ignore} done={{ choices: NO_DONE_CHOICES, state: { kind: "ready", id, preview }, reviewOffered: false, keepBranch: ignore, keepIgnored: ignore, deleteReview: ignore, again: ignore, apply: ignore }} onCancel={ignore} />);
		expect(markup).toContain('data-note="caution"');
		expect(markup).toContain("Commits that are only on this branch are deleted with it.");
		const plain = draw({ kind: "ready", id, preview: unknown });
		expect(plain).toContain("git status failed.");
	});

	test("it warns of the sessions that end with the worktree, and this phone's edits that are not saved turn Remove off, with a way to discard them", async () => {
		const running = (worktree: string, kind: "running" | "exited") => ({ worktree, state: { kind } }) as never;
		expect(doneSessions([running(linked.id, "running"), running(linked.id, "exited"), running("other", "running"), running(linked.id, "running")], linked.id)).toBe(describeDoneSessionsWarning(2));
		expect(doneSessions([running(linked.id, "exited"), running("other", "running")], linked.id)).toBeNull();
		const drafts = createFileDrafts(memoryDrafts());
		const at = { repository: repository.path, worktree: linked.path };
		expect(unsavedOnPhone(drafts.filesIn(at))).toBeNull();
		const draft = { text: "x", base: "b", crlf: false, at: Date.now() } as never;
		drafts.keep({ ...at, path: "src/b.ts" }, draft);
		drafts.keep({ ...at, path: "src/a.ts" }, draft);
		drafts.keep({ ...at, worktree: "/elsewhere", path: "src/c.ts" }, draft);
		expect(drafts.filesIn(at)).toEqual(["src/a.ts", "src/b.ts"]);
		const unsaved = unsavedOnPhone(drafts.filesIn(at))!;
		expect(unsaved).toBe("This phone has edits in src/a.ts, src/b.ts that are not saved. Save or discard them first.");
		const { id, preview } = await previewOf();
		const markup = draw({ kind: "ready", id, preview }, NO_DONE_CHOICES, { ending: describeDoneSessionsWarning(2), edits: unsaved });
		expect(markup).toContain('data-warning="sessions"');
		expect(markup).toContain(unsaved);
		expect(markup).toContain('class="button-second button-danger" data-action="discard-edits">Discard these edits');
		expect(markup).toMatch(/data-action="remove" disabled=""/);
		expect(draw({ kind: "ready", id, preview })).not.toContain("discard-edits");
	});

	test("a removal that did not end shows why and offers a new preview, not the same one again", async () => {
		const { preview } = await previewOf();
		const markup = draw({ kind: "stopped", problem: "The worktree no longer holds what the preview described.", preview });
		expect(markup).toContain('role="alert"');
		expect(markup).toContain("no longer holds");
		expect(markup).toContain('data-action="preview-again"');
		expect(markup).not.toContain('data-action="remove"');
	});
});

describe("the Discard plan", () => {
	const listed = [file("staged", "a.ts"), file("staged", "b.ts"), file("unstaged", "a.ts"), file("unstaged", "c.ts"), file("untracked", "n.txt", "added"), file("conflicted", "m.ts"), file("staged", "dir/", "added")];
	const place = { repository: "/r", worktree: "/r/w" };

	test("the groups with a Discard button are the discardable ones that have a file, never Conflicted, and Staged needs a commit", () => {
		expect(discardableGroups(listed, true)).toEqual(["staged", "unstaged", "untracked"]);
		expect(discardableGroups(listed, false)).toEqual(["unstaged", "untracked"]);
		expect(discardableGroups([file("base", "x.ts")], true)).toEqual([]);
	});

	test("the Changes tab offers Discard only once it is known to be allowed, and says why not only when it is not and something could go", () => {
		const read = { files: listed, hasCommit: true };
		expect(discardOffer(read, true)).toEqual({ groups: ["staged", "unstaged", "untracked"], off: null });
		expect(discardOffer(read, null)).toEqual({ groups: [], off: null });
		expect(discardOffer(read, false)).toEqual({ groups: [], off: PERMISSION_REFUSED.removal });
		expect(discardOffer({ files: [file("conflicted", "m.ts")], hasCommit: true }, false)).toEqual({ groups: [], off: null });
		expect(discardOffer(null, true)).toEqual({ groups: [], off: null });
	});

	test("a file this phone has edits of that are not saved is named, and an edit elsewhere is not", () => {
		const read = { files: listed, hasCommit: true };
		const sheet = discardSheet(place, "unstaged", read, ["c.ts", "other.ts"]);
		expect(sheet.warning).toBe("This phone has edits that are not saved in c.ts. They were made on the text that is discarded here.");
		expect(sheet.blocker).toBeNull();
		expect(sheet.key).not.toBe(discardSheet(place, "unstaged", read).key);
		expect(renderToStaticMarkup(<DiscardSheet engine={{ discardFiles: async () => ({ outcome: "refused", message: "none" }) }} plan={sheet} onRunning={ignore} onDiscarded={ignore} onCancel={ignore} />)).toContain(sheet.warning!);
		expect(discardSheet(place, "unstaged", read, ["other.ts"]).warning).toBeNull();
		expect(heldDraftsNote([], ["c.ts"])).toBeNull();
	});

	test("the sheet's key changes with any file and with the contents of one, though the command names no file and stays the same", () => {
		const many = Array.from({ length: 40 }, (_, index) => file("unstaged", `${"g".repeat(1000)}${index}`));
		const before = discardSheet(place, "unstaged", { files: many, hasCommit: true });
		const another = discardSheet(place, "unstaged", { files: [...many.slice(1), file("unstaged", "z.ts")], hasCommit: true });
		const edited = discardSheet(place, "unstaged", { files: many.map((each, index) => (index === 3 ? { ...each, version: "v2" } : each)), hasCommit: true });
		expect([another.command, edited.command]).toEqual([before.command, before.command]);
		expect(before.command).toContain("--pathspec-from-file");
		expect(new Set([before.key, another.key, edited.key]).size).toBe(3);
		expect(discardSheet(place, "unstaged", { files: [...many], hasCommit: true }).key).toBe(before.key);
	});

	test("the sheet that runs stays as it was when the list loses its files, and one that does not run goes with them", () => {
		const open = discardSheet(place, "unstaged", { files: listed, hasCommit: true });
		const empty = discardSheet(place, "unstaged", { files: [], hasCommit: true });
		expect(shownDiscard(null, open, false)).toBe(open);
		expect(shownDiscard(null, empty, false)).toBeNull();
		expect(shownDiscard(null, null, false)).toBeNull();
		expect(shownDiscard(open, empty, true)).toBe(open);
	});

	test("a refused discard keeps its sheet, with the reason, when the list has lost its files, and follows the list once it has some", () => {
		const refused = discardSheet(place, "unstaged", { files: listed, hasCommit: true });
		const empty = discardSheet(place, "unstaged", { files: [], hasCommit: true });
		const back = discardSheet(place, "unstaged", { files: listed, hasCommit: true });
		expect(shownDiscard(refused, empty, false)).toBe(refused);
		expect(shownDiscard(refused, back, false)).toBe(back);
	});

	test("the sheet's command and shown are the desktop's, for each group", () => {
		for (const area of ["staged", "unstaged", "untracked"] as const) {
			const sheet = discardSheet(place, area, { files: listed, hasCommit: true });
			const targets = listed.filter(each => each.area === area && !each.path.endsWith("/")).map(each => ({ area: each.area, path: each.path, previousPath: each.previousPath }));
			const plan = discardCommand(targets, true);
			if (!plan.ok) throw new Error("plan");
			expect(sheet.command).toBe(describeGitCommand(plan.command));
			expect(sheet.request).toEqual({ ...place, files: targets, shown: plan.command.args });
			expect(sheet.blocker).toBeNull();
		}
		expect(discardSheet(place, "unstaged", { files: listed, hasCommit: true }).command).toBe("git restore --worktree -- a.ts c.ts");
		expect(discardSheet(place, "untracked", { files: listed, hasCommit: true }).command).toBe("git clean -f -- n.txt");
	});

	test("titles count the files, in the singular for one, and the button reads the same", () => {
		expect(discardTitle("unstaged", 2)).toBe("Discard 2 unstaged files");
		expect(discardTitle("untracked", 1)).toBe("Discard 1 untracked file");
		expect(armedLabel(2)).toBe("Discard 2 files");
		expect(armedLabel(1)).toBe("Discard 1 file");
	});

	test("the notes say what each group does, and a staged file with unstaged changes loses those too", () => {
		expect(discardNotes("unstaged", [], listed)[0]).toBe("Each file goes back as it is staged, or as the last commit has it. This cannot be undone.");
		expect(discardNotes("untracked", [], listed)[0]).toContain("deleted");
		const staged = discardNotes("staged", listed.filter(each => each.area === "staged"), listed);
		expect(staged[0]).toContain("as the last commit has it, in the index and on disk");
		expect(staged[1]).toBe("This file also has unstaged changes, which are lost too: a.ts.");
		expect(discardNotes("staged", [file("staged", "b.ts")], listed)).toHaveLength(1);
	});

	test("with no command that fits it shows the desktop's message, and a request too big for one message is off with a reason", () => {
		const first = discardSheet(place, "staged", { files: [file("staged", "a.ts")], hasCommit: false });
		expect(first).toMatchObject({ command: null, request: null, count: 0 });
		const many = Array.from({ length: 5 }, (_, index) => file("unstaged", `${"d".repeat(MAX_ARGUMENT_CHARACTERS)}${index}`));
		const big = discardSheet(place, "unstaged", { files: [...many, ...Array.from({ length: 600 }, (_, index) => file("unstaged", `${"e".repeat(1000)}${index}`))], hasCommit: true });
		expect(big.blocker).toBe(DISCARD_TOO_LARGE);
		const tooManyToDelete = discardSheet(place, "untracked", { files: Array.from({ length: 40 }, (_, index) => file("untracked", `${"f".repeat(1000)}${index}`, "added")), hasCommit: true });
		expect(tooManyToDelete.command).toBeNull();
		expect(tooManyToDelete.blocker).toContain("too many");
	});

	test("a discard sends the request as planned, and a refusal, a failure, or a rejection is the reason", async () => {
		const request = discardSheet(place, "unstaged", { files: listed, hasCommit: true }).request!;
		const sent: unknown[] = [];
		const answer = (result: unknown) => ({ discardFiles: async (asked: unknown) => { sent.push(asked); return result; } }) as unknown as PhoneEngine;
		expect(await runDiscard(answer({ outcome: "written", command: "git restore" }), request)).toEqual({ outcome: "discarded" });
		expect(sent).toEqual([request]);
		expect(await runDiscard(answer({ outcome: "refused", message: "The command is now another." }), request)).toEqual({ outcome: "stopped", problem: "The command is now another." });
		expect(await runDiscard(answer({ outcome: "failed", command: "git restore", message: "Git said no." }), request)).toEqual({ outcome: "stopped", problem: "Git said no." });
		const rejecting = { discardFiles: () => Promise.reject(new Error("Done and Discard from phones and computers are off.")) } as unknown as PhoneEngine;
		expect(await runDiscard(rejecting, request)).toEqual({ outcome: "stopped", problem: "Done and Discard from phones and computers are off." });
	});
});

describe("the Discard sheet and the Discard buttons draw", () => {
	const listed = [file("staged", "s.ts"), file("unstaged", "a.ts"), file("unstaged", "b.ts"), file("untracked", "n.txt", "added"), file("conflicted", "m.ts")];
	const engine = { discardFiles: async () => ({ outcome: "written" as const, command: "git restore" }) };

	test("the sheet lists every file that will be lost, the command, and a first button that says Discard", () => {
		const plan = discardSheet({ repository: "/r", worktree: "/r/w" }, "unstaged", { files: listed, hasCommit: true });
		const markup = renderToStaticMarkup(<DiscardSheet engine={engine} plan={plan} onRunning={ignore} onDiscarded={ignore} onCancel={ignore} />);
		expect(markup).toContain('data-sheet="discard"');
		expect(markup).toContain("Discard 2 unstaged files");
		expect(markup).toContain("These changes will be lost");
		expect(markup).toContain('data-lost-file="a.ts"');
		expect(markup).toContain('data-lost-file="b.ts"');
		expect(markup).toContain("Runs on the desktop");
		expect(markup).toContain("git restore --worktree -- a.ts b.ts");
		expect(markup).toMatch(/class="button-second button-danger" data-action="discard" data-armed="false">Discard</);
		expect(markup).not.toContain("Tap again to discard.");
		expect(markup).toContain('data-action="cancel"');
	});

	test("with no command there is the desktop's message and no button", () => {
		const plan = discardSheet({ repository: "/r", worktree: "/r/w" }, "staged", { files: listed, hasCommit: false });
		const markup = renderToStaticMarkup(<DiscardSheet engine={engine} plan={plan} onRunning={ignore} onDiscarded={ignore} onCancel={ignore} />);
		expect(markup).not.toContain('data-action="discard"');
		expect(markup).not.toContain("Runs on the desktop");
	});

	test("the Changes list has a Discard button on each group that can be discarded, in Uncommitted only, never on Conflicted", () => {
		const read = { result: { outcome: "read" as const, files: listed, more: false, compared: "uncommitted" as const, base: { kind: "unknown" } as never, hasCommit: true, operation: null, detached: false }, problem: null, reading: false };
		const conflicts = { allowed: null, note: null, onSide: ignore, onFinish: ignore };
		const access = (allowed: boolean | null) => ({ engine, place: { repository: "/r", worktree: "/r/w" }, drafts: createFileDrafts(memoryDrafts()), allowed, onDiscarded: ignore });
		const draw = (allowed: boolean | null, shown: "uncommitted" | "base" = "uncommitted") => renderToStaticMarkup(
			<ChangesPanel read={read as never} onRefresh={ignore} onOpen={ignore} onCommit={ignore} onHistory={ignore} note={null} spot={{ get: () => null, set: () => undefined }} compare={{ shown, unavailable: null, onChoose: ignore }} conflicts={conflicts} discard={access(allowed)} />,
		);
		const allowed = draw(true);
		expect([...allowed.matchAll(/data-discard="(\w+)"/g)].map(match => match[1])).toEqual(["staged", "unstaged", "untracked"]);
		expect(allowed).toContain(">Discard</button>");
		expect(allowed).not.toContain('data-permission="removal"');
		// Not known yet: neither. Not allowed: the reason once, under the list, and no button.
		expect(draw(null)).not.toMatch(/data-discard|data-permission="removal"/);
		expect(draw(false)).not.toContain("data-discard");
		expect(draw(false).split(PERMISSION_REFUSED.removal)).toHaveLength(2);
		expect(draw(true, "base")).not.toContain("data-discard");
	});
});

describe("Done deleting your own review (issue 1531)", () => {
	const choices = { ...NO_DONE_CHOICES, deleteReview: true };
	const asked = async (options = doneOptionsOf(choices)) => {
		const answer = await createMockEngine(sampleRepositories).previewDone({ repository: repository.path, path: linked.path, options });
		if (answer.outcome !== "previewed") throw new Error("The mock gave no preview.");
		return answer;
	};
	const draw = (state: DoneState, chosen = choices, reviewOffered = true) => renderToStaticMarkup(<DoneView worktree={linked} ending={null} edits={null} onDiscardEdits={ignore} done={{ choices: chosen, state, reviewOffered, keepBranch: ignore, keepIgnored: ignore, deleteReview: ignore, again: ignore, apply: ignore }} onCancel={ignore} />);

	test("on asks for Timber's own rule, off and a kept branch keep the review, and --delete-review is never asked", () => {
		expect(doneOptionsOf(choices).review).toBe("default");
		expect(doneOptionsOf({ ...choices, keepBranch: true }).review).toBe("keep");
		expect(doneOptionsOf(NO_DONE_CHOICES).review).toBe("keep");
	});

	test("the switch starts on with the line of what goes, and a kept branch turns it off and says so", async () => {
		const { id, preview } = await asked();
		const on = draw({ kind: "ready", id, preview });
		expect(on).toContain(DONE_REVIEW_SWITCH_LABEL);
		expect(on).toContain(DONE_REVIEW_SWITCH_HINT.replaceAll("'", "&#x27;"));
		expect(on).toMatch(/data-switch="delete-review"><input type="checkbox" checked=""/);
		expect(on).toContain("is deleted for everyone");
		expect(on).not.toContain(DONE_REVIEW_STAYS);
		const kept = draw({ kind: "ready", ...await asked(doneOptionsOf({ ...choices, keepBranch: true })) }, { ...choices, keepBranch: true });
		expect(kept).toContain(DONE_REVIEW_KEEP_BRANCH_HINT);
		expect(kept).toMatch(/data-switch="delete-review"><input type="checkbox" disabled=""/);
		const none = draw({ kind: "ready", id, preview }, NO_DONE_CHOICES, false);
		expect(none).not.toContain('data-switch="delete-review"');
		expect(none).toContain(DONE_REVIEW_STAYS);
	});

	test("a change asks for a new preview with nothing to remove meanwhile, and the switch comes back as it was after the branch is no longer kept", async () => {
		const reviews: string[] = [];
		const applied: string[] = [];
		const engine = {
			previewDone: async (request: { options: { review: string } }) => (reviews.push(request.options.review), new Promise(() => {})),
			applyDone: async () => applied.push("applied"),
		} as unknown as PhoneEngine;
		const controller = createDoneController({ repository: "/r", path: "/r/w", label: "w", reviewOffered: true, latest: () => ({ engine, onRemoved: ignore }), changed: ignore });
		controller.start();
		controller.keepBranch(true);
		controller.keepBranch(false);
		controller.deleteReview(false);
		controller.apply();
		expect(reviews).toEqual(["default", "keep", "default", "keep"]);
		expect(applied).toEqual([]);
	});

	test("the sheet hands the notice to the page with the removal, and none for a plain one", async () => {
		const { id, preview } = await asked();
		const review = { kind: "failed", ref: "refs/timber/reviews/x", diagnostic: null } as const;
		for (const [result, said] of [[{ outcome: "removed", review }, "Review not deleted: feat-x."], [{ outcome: "removed", review: null }, null]] as const) {
			const told: (string | null)[] = [];
			const engine = { previewDone: async () => ({ outcome: "previewed", id, preview }), applyDone: async () => result } as unknown as PhoneEngine;
			const controller = createDoneController({ repository: "/r", path: "/r/w", label: "feat-x", reviewOffered: true, latest: () => ({ engine, onRemoved: notice => void told.push(notice) }), changed: ignore });
			controller.start();
			await new Promise(resolve => setTimeout(resolve, 0));
			controller.apply();
			await new Promise(resolve => setTimeout(resolve, 0));
			expect(told).toHaveLength(1);
			if (said === null) expect(told[0]).toBeNull();
			else expect(told[0]).toContain(said);
		}
	});

	test("a review that could not be deleted still ends the removal, and the notice names the worktree", async () => {
		const { preview } = await asked();
		const review = { kind: "failed", ref: "refs/timber/reviews/x", diagnostic: "The remote refused." } as const;
		const result = { outcome: "failed", ran: true, review, failure: { command: null, diagnostic: "Review cleanup failed.", output: null } } as const;
		const engine = { applyDone: async () => result } as unknown as PhoneEngine;
		expect(await runApply(engine, "/r", "/r/w", "p1")).toEqual({ outcome: "removed", review });
		const { review: _review, ...plain } = result;
		expect(applyProblem(plain)).toBe("Review cleanup failed.");
		const notice = doneNotice("feat-x", preview, review)!;
		expect(notice).toContain("Review not deleted: feat-x (The remote refused).");
		expect(notice).not.toContain("sidebar");
		expect(doneNotice("feat-x", preview, { kind: "deleted" })).toBeNull();
		expect(doneNotice("feat-x", preview, null)).toBeNull();
		expect(doneNotice("feat-x", preview, { kind: "kept", reason: "different-commit", diagnostic: null })).toContain("Review not deleted: feat-x");
		expect(doneNotice("feat-x", { ...preview, review: null }, { kind: "kept", reason: "setting", diagnostic: null })).toBeNull();
	});
});
