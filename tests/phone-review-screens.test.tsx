import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { type PhoneReview, createPhoneReview } from "../src/phone/review-state";
import { memoryDrafts } from "../src/phone/file-drafts";
import { ReviewPanel } from "../src/phone/screens/ReviewPanel";
import { ActionSheet } from "../src/phone/screens/ActionSheet";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { LOST_DECISION } from "../src/mainview/review-artifact-format";
import { type ReviewRecord, UNSUPPORTED_REVIEW_MESSAGE, readReviewRecord } from "../src/shared/review-artifact";
import type { Status } from "../src/phone/screens/parts";
import { writeUnknown } from "../src/phone/socket-engine";

/**
 * What the phone's Review tab draws in each of its states (issue 1520), as
 * markup. What a tap does is tests/phone-review-browser.test.ts's.
 */

const repository = sampleRepositories[0]!;
const worktree = repository.worktrees.find(each => each.branch === "feat/github-issue-lookup")!;
const fixture = (): ReviewRecord => {
	const answer = readReviewRecord(readFileSync(join(import.meta.dir, "fixtures", "timber-app-review", "app-review-read.json"), "utf8"), "", 0, "/home/me/code/machine a", "read");
	if (!answer.ok) throw new Error(answer.message);
	return { ...answer.record, me: { login: "bob", name: null }, rounds: [1, 2], round: 2 };
};

/** A Review tab's state over an engine that reads `record`, fails every decision with `refusal`, and reads an older round. */
async function read(record: ReviewRecord | "unsupported" = fixture(), refusal: Error = new Error("The connection closed.")): Promise<PhoneReview> {
	const engine = {
		readReview: async () => record === "unsupported" ? { ok: false, reason: null, message: UNSUPPORTED_REVIEW_MESSAGE, unsupported: true } : { ok: true, record },
		decideReview: async () => { throw refusal; },
		readReviewRound: async () => ({ ok: true, review: fixture().review, shots: [] }),
	};
	const review = createPhoneReview({ engine: () => engine as never, drafts: memoryDrafts() });
	await review.tabs.look(repository.path, worktree.id, worktree.path, worktree.branch, false);
	return review;
}

const draw = (review: PhoneReview, status: Status = "connected") => renderToStaticMarkup(
	<ReviewPanel review={review} repository={repository} worktree={worktree} status={status} reloadTick={0} onSeen={() => {}} onOpenLine={async () => null} spot={{ get: () => null, set: () => {} }} send={{ engine: {} as never, sessions: [], clipboard: undefined, onSent: () => {} }} />,
);
const settle = () => Bun.sleep(0);

describe("the phone's Review tab", () => {
	test("says it is reading, or that it cannot, before there is a report", async () => {
		const none = createPhoneReview({ engine: () => null, drafts: memoryDrafts() });
		expect(draw(none)).toContain("Reading the review");
		expect(draw(none, "not-connected")).toContain("Not connected to Timber.");
		expect(draw(await read("unsupported"))).toContain("pull-title");
		expect(draw(await read({ ...fixture(), round: null, rounds: [], review: null }))).toContain("pull-title");
		expect(draw(await read({ ...fixture(), review: null, problem: "Round 2 is not a review this app can read." }))).toContain("Round 2 is not a review this app can read.");
	});

	test("draws the report with the questions open, each decision's command, and other people's picks", async () => {
		const drawn = draw(await read());
		for (const part of ["78 / 100", "2 of 2", "Findings (3)", "Failed push moves the local ref", "src/sync.ts:88", "Keep the order and retry the push three times", "Should an offline sync keep the local copy", "alice"]) expect(drawn).toContain(part);
		expect(drawn).toContain("Runs timber __app-review decide --finding=long-name --pick=…");
		expect(drawn).toContain("Runs timber __app-review sync");
		// Folded until asked for, so nothing of them is drawn.
		expect(drawn).not.toContain("Clean up review refs");
		expect(drawn).not.toContain("Output of a sync");
	});

	test("draws every folded part once opened, and no markup from the review's words", async () => {
		const record = fixture();
		record.review!.findings[0]!.problem = "<img src=x onerror=alert(1)>";
		const review = await read(record);
		for (const fold of ["details", "score", "requirements", "verification", "evidence", "followUps", "dismissed"] as const) review.toggle(worktree.id, fold);
		const drawn = draw(review);
		for (const part of ["feature/login", "A failed push leaves the local ref moved.", "A rejected push changes nothing.", "bun test tests/sync.test.ts", "Output of a sync after a rejected push", "Clean up review refs", "The change does not touch paths."]) expect(drawn).toContain(part);
		expect(drawn).toContain("&lt;img src=x onerror=alert(1)&gt;");
		expect(drawn).not.toContain("<img src=x");
	});

	test("offline, the report stays and nothing can be decided", async () => {
		const drawn = draw(await read(), "not-connected");
		expect(drawn).toContain("decide once it is back");
		expect(drawn).toContain("Failed push moves the local ref");
		expect(drawn.match(/data-pick="[^"]*"[^>]*disabled=""/g)!.length).toBe(drawn.match(/data-pick=/g)!.length);
	});

	test("a decision that failed has Retry, and one whose answer was lost says it may have been saved", async () => {
		const failed = await read();
		failed.decide(worktree.id, { kind: "finding", slug: "long-name", pick: "leave", note: null });
		await settle();
		expect(draw(failed)).toContain("The connection closed.");
		expect(draw(failed)).toContain("Retry");
		const lost = await read(fixture(), new Error(writeUnknown("the connection closed")));
		lost.decide(worktree.id, { kind: "question", slug: "offline-mode", answer: "Keep it." });
		await settle();
		expect(draw(lost)).toContain(LOST_DECISION);
	});

	test("ends with Copy and Send to agent, off with nothing decided, with no connection, and while a decision saves", async () => {
		const button = (drawn: string, action: string) => drawn.match(new RegExp(`<button[^>]*data-action="${action}"[^>]*>`))![0];
		const off = (drawn: string) => ["copy-decisions", "send-decisions"].map(action => button(drawn, action).includes("disabled"));
		const decided = await read();
		expect(draw(decided)).toContain("to act on, from your decisions.");
		expect(off(draw(decided))).toEqual([false, false]);
		// Copy needs no connection.
		expect(off(draw(decided, "not-connected"))).toEqual([false, true]);
		expect(off(draw(await read({ ...fixture(), decisions: [] })))).toEqual([true, true]);
		decided.decide(worktree.id, { kind: "finding", slug: "long-name", pick: "fix", note: null });
		expect(off(draw(decided))).toEqual([false, true]);
		expect(draw(decided)).toContain("A decision is still saving.");
		await settle();
	});

	test("a sheet whose answer was lost has no button to send again, and says why as an alert", () => {
		const drawn = renderToStaticMarkup(<ActionSheet name="send-decisions" title="Send decisions" notes={[]} command={[]} blocker={null} running={false} runLabel="Send" onRun={() => {}} onCancel={() => {}}
			outcome={{ tone: "failed", title: null, text: "It may have been sent.", files: [], link: null, shell: false, unsure: true }} />);
		expect(drawn).not.toContain('data-action="run"');
		expect(drawn).toContain('role="alert"');
		expect(drawn).toContain(">Close</button>");
	});

	test("a saved note with spaces around it is not kept as one still to save", async () => {
		const record = fixture();
		const review = await read(record);
		review.drafts.keep({ repository: repository.path, worktree: worktree.path, branch: worktree.branch!, slug: "push-moves-ref" }, "Cheaper for now. \n");
		record.decisions = record.decisions.map(file => file.login === "bob" ? { ...file, picks: { "push-moves-ref": "other" } } : file);
		await review.tabs.look(repository.path, worktree.id, worktree.path, worktree.branch, false);
		expect(draw(review, "not-connected")).not.toContain("Kept on this phone");
	});

	test("decisions not pushed offer Push, also once a push failed, and a failed fetch offers Retry", async () => {
		const button = /data-action="push-review"[^>]*>([^<]*)</;
		for (const [shared, label] of [[false, "Push"], [true, "Retry"]] as const) {
			const review = await read({ ...fixture(), shared });
			// This engine has no sync, so it fails.
			await review.tabs.sync(worktree.id);
			expect(button.exec(draw(review))?.[1]).toBe(label);
		}
	});

	test("decisions not pushed offer Push, and an older round takes none", async () => {
		expect(draw(await read({ ...fixture(), shared: false }))).toContain('data-action="push-review"');
		const older = await read({ ...fixture(), commit: "a".repeat(40) });
		await older.tabs.showRound(worktree.id, 1);
		const drawn = draw(older);
		expect(drawn).toContain("older rounds are read-only");
		expect(drawn).not.toContain("data-pick=");
		expect(drawn).not.toContain("<textarea");
		expect(drawn).not.toContain('data-place="sync"');
	});
});
