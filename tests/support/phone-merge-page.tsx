import { createRoot } from "react-dom/client";
import { createMockEngine, sampleRepositories } from "../../src/mainview/engine/mock";
import { showAppearance } from "../../src/phone/App";
import { readAppearance } from "../../src/phone/appearance";
import { createFileDrafts, memoryDrafts } from "../../src/phone/file-drafts";
import { BranchSheet, useBranchSheet } from "../../src/phone/screens/BranchSheet";
import type { PhoneEngine } from "../../src/shared/phone/methods";
import { MERGE_TIMBER_VERSION } from "../../src/shared/timber-merge";
import "../../src/phone/styles.css";
import "../../src/mainview/status-colors.css";

/**
 * The phone's Branch sheet over the mock engine, with a Timber that can merge and another worktree built on the branch,
 * for the tests of Merge in (issue 1629, see ../phone-merge-browser.test.ts). The test says when asking for Timber fails.
 */
const sample = sampleRepositories[0]!;
const feature = sample.worktrees.find(worktree => worktree.branch === "feat/github-issue-lookup")!;
const clean = { ...feature, changes: { kind: "known" as const, modified: [], untracked: [] } };
const child = { ...clean, id: "child", path: "/work/child", branch: "child", base: { kind: "assigned" as const, ref: `refs/heads/${clean.branch}` } };
const repository = { ...sample, worktrees: [...sample.worktrees.filter(worktree => worktree.id !== clean.id), clean, child] };
const mock = createMockEngine([repository], { state: "ready", source: "path", path: "/usr/local/bin/timber", version: MERGE_TIMBER_VERSION });
mock.endMergeResults("conflicts");

let unanswered = false;
const engine = Object.assign(mock, {
	timberStatus: ((ask: typeof mock.timberStatus) => async () => {
		if (unanswered) throw new Error("The desktop did not answer.");
		return ask();
	})(mock.timberStatus.bind(mock)),
}) as unknown as PhoneEngine;

const ignore = () => undefined;
const drafts = createFileDrafts(memoryDrafts());
let changesShown = 0;

function Page() {
	const branch = useBranchSheet();
	return (
		<>
			<button type="button" data-action="branch" onClick={branch.open}>Branch</button>
			<BranchSheet engine={engine} repository={repository} worktree={clean} branch={branch} sessions={[]} permissions={null} drafts={drafts} connected={true}
				pullRequests={undefined} onSession={ignore} onNewBranch={ignore} onReload={ignore} onRemoved={ignore} onChanges={() => { changesShown += 1; }} />
		</>
	);
}

Object.assign(window, {
	mergeTest: {
		/** Whether asking the desktop for its Timber fails from now on. */
		unanswered(value: boolean) {
			unanswered = value;
		},
		/** How often Changes was asked to show. */
		changesShown: () => changesShown,
	},
});
showAppearance(readAppearance(null), true);
createRoot(document.getElementById("root")!).render(<Page />);
