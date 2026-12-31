import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createMockEngine, sampleMergedRepository } from "../../src/mainview/engine/mock";
import { showAppearance } from "../../src/phone/App";
import { readAppearance } from "../../src/phone/appearance";
import { demoRemovals } from "../../src/phone/demo-engine";
import { createFileDrafts, memoryDrafts } from "../../src/phone/file-drafts";
import { DoneSheet } from "../../src/phone/screens/DoneSheet";
import { WorkspaceScreen } from "../../src/phone/screens/WorkspaceScreen";
import { useRemovals } from "../../src/phone/use-removals";
import { DEFAULT_ROW_ARRANGEMENT } from "../../src/shared/row-sort";
import type { PhoneEngine } from "../../src/shared/phone/methods";
import { emptyGroups } from "../../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../../src/shared/worktree-tags";
import "../../src/phone/styles.css";
import "../../src/mainview/status-colors.css";

/**
 * The phone's Workspace list with a repository that has merged pull requests and a long name, over the mock engine, for
 * the tests of Clean up merged (issues 1263 and 1346, see ../phone-clean-up-browser.test.ts). Each removal waits until
 * the test lets it go.
 */
const repository = { ...sampleMergedRepository, name: "a-very-long-repository-name-that-cannot-fit-on-any-phone" };
const mock = createMockEngine([repository]);
const pullRequests = await mock.readPullRequests(repository.path);

const waiting: (() => void)[] = [];
const desktop = demoRemovals({
	listRepositories: () => mock.listRepositories(),
	applyDone: async request => {
		await new Promise<void>(go => waiting.push(go));
		return mock.applyDone(request);
	},
});
let allowed = true;
const permissionListeners = new Set<(permissions: { removal: boolean }) => void>();
const permissions = () => ({ conflicts: true, edit: true, edits: true, repositories: true, issues: true, sleeping: true, removal: allowed });
const engine = Object.assign(mock, desktop, {
	readPermissions: async () => permissions(),
	onPermissionsChanged: (listener: (value: { removal: boolean }) => void) => {
		permissionListeners.add(listener);
		return () => void permissionListeners.delete(listener);
	},
}) as unknown as PhoneEngine;

const ignore = () => undefined;
const drafts = createFileDrafts(memoryDrafts());

/** Set by the page as it draws. */
let showDone: (branch: string) => void = () => {};
let sayNote: (text: string) => void = () => {};

function Page() {
	const [repositories, setRepositories] = useState([repository]);
	const read = () => void mock.listRepositories().then(setRepositories);
	const removals = useRemovals(engine, "desk", repositories, read);
	useEffect(read, []);
	const [done, setDone] = useState<string | null>(null);
	showDone = setDone;
	sayNote = removals.note;
	const finishing = repository.worktrees.find(worktree => worktree.branch === done);
	if (finishing !== undefined) return <DoneSheet engine={engine} repository={repository} worktree={finishing} sessions={[]} drafts={drafts} pullRequests={pullRequests} connected={true} onRemoved={ignore} onCancel={ignore} onRunning={ignore} />;
	return (
		<WorkspaceScreen
			repositories={repositories} sessions={[]} tags={DEFAULT_TAGS} sidebarTags={emptySidebarTags()} rowArrangement={DEFAULT_ROW_ARRANGEMENT} pullRequests={{ [repository.path]: pullRequests }} drafts={drafts} removals={removals}
			fetches={{}} arenas={{}} dispatches={{}} groups={emptyGroups()} engine={engine} waitingOrder={[]} problem={null} status="connected" notice={[]} refreshing={false} onRefresh={ignore}
			onOpen={ignore} onOpenArena={ignore} keepNotice={null} onDismissKeepNotice={ignore} onOpenPullRequest={ignore} onOpenReview={ignore} onFetch={async () => null} onNewWorktree={ignore} onIssues={ignore} folded={[]}
			onToggleFold={ignore} onReadAgain={ignore} vibrate={ignore} reveal={null} onRevealed={ignore} onSynced={read} onAddRepository={ignore} onSettings={ignore} appearance="light"
			onChangeAppearance={ignore} colors="full" mergedName="purple"
		/>
	);
}

Object.assign(window, {
	cleanUpTest: {
		/** How many removals wait to be let go. */
		waiting: () => waiting.length,
		/** Let the next removal go. */
		release: () => waiting.shift()?.(),
		/** Show the Done sheet of the worktree on this branch, in the list's place. */
		done: (branch: string) => showDone(branch),
		/** Say what a removal of Done left of a review. */
		note: (text: string) => sayNote(text),
		/** Turn "Allow Done, Discard, and removing containers from phones and computers" on or off. */
		allow(value: boolean) {
			allowed = value;
			for (const listener of permissionListeners) listener(permissions());
		},
	},
});
showAppearance(readAppearance(null), true);
createRoot(document.getElementById("root")!).render(<Page />);
