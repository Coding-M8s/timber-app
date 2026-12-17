import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { showAppearance } from "../../src/phone/App";
import { readAppearance } from "../../src/phone/appearance";
import { createDemoEngine } from "../../src/phone/demo-engine";
import { createFileDrafts, memoryDrafts } from "../../src/phone/file-drafts";
import { ArenaScreen } from "../../src/phone/screens/ArenaScreen";
import type { Status } from "../../src/phone/screens/parts";
import type { ArenaInspection, PickArenaRequest } from "../../src/shared/arenas";
import type { PhoneEngine } from "../../src/shared/phone/methods";
import "../../src/phone/styles.css";
import "../../src/mainview/status-colors.css";

/**
 * The phone's Arena screen alone, over the demo's sample arena, for the tests
 * of when its Keep may run (issue 920, see ../phone-keep-browser.test.ts).
 * The test holds what the screen waits for, in `window.keepTest`: each read of
 * the comparison waits for its answer, the connection and the engine change
 * when the test says so, and the page's clock stands still until it is moved.
 */
const demo = await createDemoEngine();
const repository = (await demo.listRepositories()).find(each => each.name === "timber")!;
const arenas = await demo.listArenas(repository.path);
const sessions = await demo.listTerminals();
const arena = arenas.state === "listed" ? arenas.arenas[0]! : null;
if (arena?.outcome !== "read") throw new Error("The demo has no arena.");
const pathOf = (label: string) => arena.attempts.find(attempt => attempt.label === label)!.path;

let now = 10_000;
performance.now = () => now;

const reads: ((answer: ArenaInspection) => void)[] = [];
const picks: PickArenaRequest[] = [];
const drafts = createFileDrafts(memoryDrafts());
/** A draft of a file no worktree has: it was deleted since. */
const keepDraft = (worktree: string) => void drafts.keep({ repository: repository.path, worktree, path: "gone.ts" }, { text: "x", base: "", crlf: false, at: 1 });

/** An engine whose comparison and pick wait for the test. */
const heldEngine = (): PhoneEngine => ({
	...demo,
	inspectArena: () => new Promise<ArenaInspection>(answer => void reads.push(answer)),
	pickArena: request => {
		picks.push(request);
		return new Promise(() => undefined);
	},
});

/** The comparison of the sample arena, with what a test changes: the attempts that are gone, the one that was kept, and whether the kept one takes the name. */
const compared = ({ gone = [], winner = null, takesName = true }: { gone?: string[]; winner?: string | null; takesName?: boolean }): ArenaInspection => ({
	state: "inspected", arena: arena.name, base: null, winner, takesName,
	attempts: arena.attempts.map(attempt => ({ ...attempt, removed: gone.includes(attempt.label), archiveRef: null, comparison: null, reason: null })),
});

interface Shown {
	engine: PhoneEngine;
	status: Status;
}
let show: (change: Partial<Shown>) => void = () => undefined;

const ignore = () => undefined;

function Page() {
	const [shown, setShown] = useState<Shown>(() => ({ engine: heldEngine(), status: "connected" }));
	show = change => flushSync(() => setShown(before => ({ ...before, ...change })));
	const asleep = repository.worktrees.filter(worktree => worktree.path === pathOf("manual-1")).map(worktree => worktree.id);
	return <ArenaScreen engine={shown.engine} status={shown.status} repository={repository} arena={arena!.name} arenas={arenas} sessions={sessions} sleeping={asleep} drafts={drafts} onBack={ignore} onOpen={ignore} onCompare={ignore} onReadAgain={async () => undefined} onLeft={ignore} />;
}

Object.assign(window, {
	keepTest: {
		/** How many reads of the comparison were asked for, answered or not. */
		reads: () => reads.length,
		/** Answer the read asked for at this place, counted from 0. */
		answer: (index: number, change: Parameters<typeof compared>[0] = {}) => reads[index]!(compared(change)),
		connect: (connected: boolean) => show({ status: connected ? "connected" : "not-connected" }),
		replaceEngine: () => show({ engine: heldEngine() }),
		pass: (milliseconds: number) => void (now += milliseconds),
		/** The attempts where this phone keeps an edit that is not saved, of a file that is gone, from now on. Nothing is drawn again for it. */
		keepDraftsIn: (...labels: string[]) => {
			drafts.clear();
			labels.map(pathOf).forEach(keepDraft);
		},
		/** Keeps one more in the primary checkout, which no pick takes away. */
		keepDraftElsewhere: () => keepDraft(repository.path),
		draftsIn: () => drafts.worktreesIn(repository.path),
		picks: () => picks,
	},
});
showAppearance(readAppearance(null), true);
createRoot(document.getElementById("root")!).render(<Page />);
