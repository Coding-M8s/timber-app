import { useState } from "react";
import { createRoot } from "react-dom/client";
import { createMockEngine, sampleMergedRepository } from "../../src/mainview/engine/mock";
import { showAppearance } from "../../src/phone/App";
import { readAppearance } from "../../src/phone/appearance";
import { createFileDrafts, memoryDrafts } from "../../src/phone/file-drafts";
import { ColorSheetHost } from "../../src/phone/screens/ColorSheet";
import { NO_DRAG } from "../../src/phone/move-held";
import type { PhoneEngine } from "../../src/shared/phone/methods";
import { emptyGroups } from "../../src/shared/repository-groups";
import { emptySidebarTags } from "../../src/shared/worktree-tags";
import "../../src/phone/styles.css";
import "../../src/mainview/status-colors.css";

/**
 * The sheet of a press and hold on a repository with merged pull requests, over the mock engine, for the tests of Clean
 * up merged (issue 1263, see ../phone-clean-up-browser.test.ts). Each removal waits until the test lets it go.
 */
const repository = sampleMergedRepository;
const mock = createMockEngine([repository]);
const pullRequests = await mock.readPullRequests(repository.path);

const waiting: (() => void)[] = [];
const applyDone = mock.applyDone;
const engine = Object.assign(mock, {
	readPermissions: async () => ({ conflicts: true, edit: true, edits: true, repositories: true, issues: true, sleeping: true, wake: true, removal: true }),
	onPermissionsChanged: () => () => {},
	applyDone: async (request: Parameters<typeof applyDone>[0]) => {
		await new Promise<void>(go => waiting.push(go));
		return applyDone(request);
	},
}) as unknown as PhoneEngine;

const ignore = () => undefined;
const drafts = createFileDrafts(memoryDrafts());
const list = { repositories: [repository], groups: emptyGroups(), arenas: {}, folded: [] };
const moves = { running: false, problem: null, said: "", run: async () => {}, step: async () => {}, note: ignore, dismiss: ignore };

function Page() {
	const [open, setOpen] = useState(true);
	return (
		<ColorSheetHost
			tags={[]} sidebarTags={emptySidebarTags()} engine={engine} connected sessions={[]} drafts={drafts} onReadAgain={ignore}
			pullRequests={{ [repository.path]: pullRequests }}
			press={{ list, look: NO_DRAG, moves, part: open ? { kind: "repository", repository } : null, open: ignore, close: () => setOpen(false) }}
		/>
	);
}

Object.assign(window, {
	cleanUpTest: {
		/** How many removals wait to be let go. */
		waiting: () => waiting.length,
		/** Let the next removal go. */
		release: () => waiting.shift()?.(),
	},
});
showAppearance(readAppearance(null), true);
createRoot(document.getElementById("root")!).render(<Page />);
