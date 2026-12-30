import { createRoot } from "react-dom/client";
import { showAppearance } from "../../src/phone/App";
import { readAppearance } from "../../src/phone/appearance";
import { createDemoEngine } from "../../src/phone/demo-engine";
import { SendReview } from "../../src/phone/screens/SendReview";
import type { ReviewTab } from "../../src/mainview/store/state";
import type { PhoneEngine } from "../../src/shared/phone/methods";
import type { ReviewSendOffer } from "../../src/shared/review-send";
import "../../src/phone/styles.css";
import "../../src/mainview/status-colors.css";

/**
 * The end of the phone's Review tab alone, over the demo's sample review, for
 * the test of a message that changed under an open sheet (issue 1521, see
 * ../phone-review-browser.test.ts). The test answers each read of what would
 * be sent, in `window.sendTest`, and the page's clock stands still until it is
 * moved.
 */
const demo = await createDemoEngine();
const repository = (await demo.listRepositories()).find(each => each.name === "timber")!;
const worktree = repository.worktrees.find(each => each.branch === "feat/github-issue-lookup")!;
const request = { repository: repository.path, worktree: worktree.path };
const before = await demo.readReview(request);
if (!before.ok || !before.record.review) throw new Error("The demo has no review.");
await demo.decideReview({ ...request, decision: { kind: "finding", slug: before.record.review.findings[0]!.slug, pick: "fix", note: null } });
const after = await demo.readReview(request);
if (!after.ok) throw new Error(after.message);
const tab: ReviewTab = { repository: repository.path, path: worktree.path, branch: worktree.branch!, record: after.record, problem: null, syncing: false, syncFailure: null, syncedAt: null, round: null, pending: {} };

let now = 10_000;
performance.now = () => now;

const reads: ((offer: ReviewSendOffer) => void)[] = [];
let sends = 0;
/** An engine whose reads wait for the test, and whose sends all find the message changed. */
const engine: PhoneEngine = {
	...demo,
	readReviewSend: () => new Promise<ReviewSendOffer>(answer => void reads.push(answer)),
	sendReviewDecisions: async () => {
		sends++;
		return { outcome: "changed", message: "The decisions changed." };
	},
};

Object.assign(window, {
	sendTest: {
		reads: () => reads.length,
		sends: () => sends,
		answer: (index: number, message: string) => reads[index]!({ ok: true, message, digest: message, newAgent: { name: "Claude Code", command: "claude", why: null } }),
		pass: (milliseconds: number) => void (now += milliseconds),
	},
});
showAppearance(readAppearance(null), true);
createRoot(document.getElementById("root")!).render(
	<SendReview engine={engine} repository={repository.path} worktree={{ id: worktree.id, path: worktree.path }} sessions={[]} clipboard={undefined} tab={tab} login={after.record.me?.login ?? null} connected onSent={() => {}} review={{ tabs: { changed: () => {} } as never }} />,
);
