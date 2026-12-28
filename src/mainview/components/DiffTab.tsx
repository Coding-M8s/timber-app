import { useEffect, useState } from "react";
import { type Comparison, type FileChange, type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import { NEXT_FILE, PREVIOUS_FILE, describeSteppedTo, filterFiles, listedOrder } from "../changes-format";
import { reviewButtonLabel, takesFileStepKey } from "../changes-panel-format";
import { changesSectionShown } from "../changes-sections-format";
import { onScreen } from "../on-screen";
import { useAppState, useStore } from "../store/react";
import { type AppState, type ChangesView, type DiffTab as DiffTabState, changesPanelShown, fileViewed } from "../store/state";
import type { AppStore } from "../store/store";
import { StepButtons } from "./StepButtons";
import { FOLDER_MISSING_CHANGES } from "./ChangesList";
import { DiffLayoutSwitch, DiffView } from "./DiffView";
import { holdsDraft } from "../diff-draft";
import { inTextField } from "../diff-search";
import { showSidePanel } from "./SidePanel";

/** What a screen reader is told once a step opened `opened`: where the keyboard went, among the files the list shows. */
export function describeOpened(store: AppStore, opened: FileChange | null): string {
	const state = store.getState();
	const view = state.changes;
	if (opened === null || !view?.files) return "";
	const order = filterFiles(listedOrder(view.files), state.changeFilters[view.worktree] ?? "");
	return describeSteppedTo(opened, order.findIndex(file => sameFileChange(file, opened)) + 1, order.length);
}

/** Open the previous or next file, and answer what a screen reader is told. */
async function step(store: AppStore, by: 1 | -1): Promise<string> {
	return describeOpened(store, await store.stepChangedFile(by));
}

/** Tick or untick Viewed, and answer what a screen reader is told: that, and the file it opened. */
async function toggle(store: AppStore, file: FileChange): Promise<string> {
	const opened = await store.toggleViewed(file);
	if (opened !== null) return `Viewed. ${describeOpened(store, opened)}`;
	const view = store.getState().changes;
	return view !== null && fileViewed(store.getState(), view.worktree, view.compared, file) ? "Viewed" : "Not viewed";
}

/** Alt+Up and Alt+Down open the previous and next file while a diff tab shows (see `takesFileStepKey`). It draws nothing. */
function FileStepShortcut({ onStep }: { onStep: (by: 1 | -1) => void }) {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const state = store.getState();
			const by = takesFileStepKey(event, state, onScreen(state), inTextField(event.target));
			if (by === null) return;
			event.preventDefault();
			onStep(by);
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [store, onStep]);
	return null;
}

/** A diff tab's Viewed box: ticking it marks the file and opens the next one. */
function ViewedBox({ worktree, file, compared, onToggle }: { worktree: string; file: FileChange; compared: Comparison | null; onToggle: () => void }) {
	const state = useAppState();
	const viewed = fileViewed(state, worktree, compared, file);
	return (
		<label className="diff-viewed" title={viewed ? "Viewed. Untick when you want to read it again." : "Mark this file viewed and open the next one"}>
			<input type="checkbox" checked={viewed} onChange={onToggle} />
			Viewed
		</label>
	);
}

/** A diff tab's body before a file's diff can show: the problem reading the changes, or that they are being read. */
function notReady(problem: string | null | undefined) {
	if (problem != null) {
		return (
			<div className="sidebar-error diff-problem" role="alert">
				<p className="sidebar-error-title">Could not read the changes</p>
				<p className="sidebar-error-text">{problem}</p>
			</div>
		);
	}
	return <p className="diff-reading" role="status">Reading the diff</p>;
}

/** Show the Changes view with its Review section, which a person may have hidden (issue 1110). */
function showReviewSection(store: AppStore) {
	showSidePanel(store, "changes");
	if (!changesSectionShown(store.getState(), "review")) void store.setChangesSectionShown("review", true);
}

/** The title line's Review button, while the worktree has review notes and their section is not on screen: the Changes view is not, or Review is hidden in it. */
function reviewButton(store: AppStore, notes: number, panelShown: boolean, sectionShown: boolean) {
	if (notes === 0 || (panelShown && sectionShown)) return null;
	return (
		<button type="button" className="button quiet review-toggle" aria-label={reviewButtonLabel(notes, panelShown)} title="Show the review in the Changes view" onClick={() => showReviewSection(store)}>
			Review
			<span className="change-group-count" aria-hidden="true">{notes}</span>
		</button>
	);
}

/** The previous and next file buttons, usable only while the list shows more than one file. */
function stepButtons(several: boolean, onStep: (by: 1 | -1) => void) {
	return <StepButtons previous={several} next={several} onStep={onStep} titles={[`${PREVIOUS_FILE} (Alt+Up)`, `${NEXT_FILE} (Alt+Down)`]} shortcuts={["Alt+ArrowUp", "Alt+ArrowDown"]} />;
}

/** The changed file a diff tab shows, when the Changes view still lists it. */
function shownFile(tab: { file: FileChangeTarget } | undefined, files: readonly FileChange[] | null | undefined): FileChange | undefined {
	if (!tab) return undefined;
	return files?.find(candidate => sameFileChange(candidate, tab.file));
}

/** A tab's file that left the list, as committed or put back meanwhile, while the tab holds unsaved edits of it, so they stay in reach. */
function heldFile(state: AppState, tab: DiffTabState, view: ChangesView | null): FileChange | undefined {
	if (!view?.files || !holdsDraft(state.files, tab)) return undefined;
	return { ...tab.file, kind: tab.file.area === "untracked" ? "untracked" : "modified", added: null, removed: null, version: "" };
}

function folderMissing() {
	return (
		<div className="empty">
			<p className="empty-title">No changes to show</p>
			<p className="empty-text">{FOLDER_MISSING_CHANGES}</p>
		</div>
	);
}

/** The file a tab shows, and whether it left the list. */
function tabFile(state: AppState, tab: DiffTabState, view: ChangesView | null): { file: FileChange | undefined; unlisted: boolean } {
	const listed = shownFile(tab, view?.files);
	return { file: listed ?? heldFile(state, tab, view), unlisted: listed === undefined };
}

/** Whether the diff that was read is this tab's. */
const readFor = (view: ChangesView, tab: DiffTabState) => view.selected !== null && sameFileChange(view.selected, tab.file);

/** A diff tab shown in another pane while another diff tab's diff is read: one diff is read at a time. */
function otherDiffShows(store: AppStore, tab: DiffTabState, shownDoc: string | undefined) {
	// The shown tab's own diff is on its way.
	if (shownDoc === tab.id) return notReady(null);
	return (
		<div className="empty">
			<p className="empty-title">{tab.file.path}</p>
			<p className="empty-text">Another diff tab of this worktree shows its diff now. One diff is read at a time.</p>
			<div className="empty-actions">
				<button type="button" className="button" onClick={() => store.showSession(tab.id)}>Show this diff</button>
			</div>
		</div>
	);
}

/**
 * A diff tab of a worktree's panes (issue 746): the diff of a changed file
 * chosen in the side panel's Changes view, as a file tab shows a file.
 * While the Changes view is not on screen, or its Review section is hidden,
 * and the worktree has review notes, its title line has a Review button with
 * their count, which shows both. Its title line also has the previous and next file
 * buttons, Alt+Up and Alt+Down, the Viewed box, and Unified | Split.
 */
export function DiffTab({ repository, worktree, tab }: { repository: Repository; worktree: Worktree; tab: DiffTabState }) {
	const store = useStore();
	const state = useAppState();
	const [stepped, setStepped] = useState("");
	const [onStep] = useState(() => (by: 1 | -1) => void step(store, by).then(setStepped));
	const view = state.changes?.worktree === worktree.id ? state.changes : null;

	if (!worktree.pathExists) return folderMissing();
	const { file, unlisted } = tabFile(state, tab, view);
	if (!view || !file) return notReady(view?.problem);
	// The diff read is another tab's: this one asks to be shown first.
	if (!unlisted && !readFor(view, tab)) return otherDiffShows(store, tab, state.shownDocs[worktree.id]);
	const review = reviewButton(store, state.reviews[worktree.id]?.length ?? 0, changesPanelShown(state), changesSectionShown(state, "review"));
	const several = filterFiles(view.files ?? [], state.changeFilters[worktree.id] ?? "").length > 1;
	const steps = stepButtons(several, onStep);
	return (
		<>
			<FileStepShortcut onStep={onStep} />
			<span className="visually-hidden" role="status">{stepped}</span>
			<DiffView
				repository={repository.path}
				worktree={worktree}
				view={view}
				file={file}
				tab={tab}
				unlisted={unlisted}
				layout={state.layout.diffLayout}
				steps={steps}
				review={review}
				viewed={(
					<>
						{!unlisted && <ViewedBox worktree={worktree.id} file={file} compared={view.compared} onToggle={() => void toggle(store, file).then(setStepped)} />}
						<DiffLayoutSwitch />
					</>
				)}
				onClose={() => store.closeDiff(tab.id)}
			/>
		</>
	);
}
