import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Landing, type LandingAnswer, type LandingChangeRequest, landingPullRequestCommand } from "../../shared/landing";
import type { Repository } from "../../shared/model";
import { LANDING_VIEWS, type LandingView } from "../../shared/preferences";
import { FINISH_MERGED_LINE, describeMerged, landingMerged } from "../landing-finish";
import { LANDING_LABEL, LANDING_TEXT, describeApproveButton, describeBase, describePickSummary } from "../landing-format";
import { describeLimit, describeSummary, isRunning, phaseMarks } from "../landing-states";
import type { LandingPage as Page } from "../store/landing-reads";
import { useAppState, useStore } from "../store/react";
import { LandingApprove, type PullRequestText, pullRequestText } from "./LandingApprove";
import { LandingPick } from "./LandingPick";
import { LandingReview } from "./LandingReview";
import { LandingRun } from "./LandingRun";
import { StatusGlyph } from "./StatusGlyph";
import { type LandingPick as LandingPickState, useLandingPick } from "./use-landing-pick";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";

const VIEW_LABELS: Record<LandingView, string> = { list: LANDING_TEXT.list, cards: LANDING_TEXT.cards };

/** What the screen shows: Pick with no landing, else Run, and past the check where the person is. */
export function landingPage(landing: Landing | null | undefined, place: { id: string; view: Page } | undefined): Page | "reading" | "pick" {
	if (landing === undefined) return "reading";
	if (landing === null) return "pick";
	if (landing.phase === "opening" || landing.phase === "opened") return "approve";
	return landing.phase === "ready" && place?.id === landing.id ? place.view : "run";
}

interface Action {
	name: string;
	label: string;
	run: () => void;
	primary?: boolean;
	disabled?: boolean;
}

/** The header's buttons, of the landing as the page shows it. */
export function landingActions(landing: Landing | null | undefined, page: ReturnType<typeof landingPage>, on: {
	change: (action: LandingChangeRequest["action"]) => void;
	show: (view: Page) => void;
	/** A request was refused, as when main moved: a way to land anew stays beside the reason. */
	refused?: boolean;
}): Action[] {
	if (!landing) return [];
	const change = (action: LandingChangeRequest["action"], label: string): Action => ({ name: action, label, run: () => on.change(action) });
	const forget = change("forget", LANDING_TEXT.forget);
	const again = change("again", LANDING_TEXT.again);
	if (page === "approve") {
		if (landing.phase === "opened") return [{ ...forget, label: LANDING_TEXT.newLanding }];
		return [...(on.refused && landing.phase === "ready" ? [again] : []), { name: "back", label: LANDING_TEXT.back, run: () => on.show("review"), disabled: landing.phase === "opening" }];
	}
	if (page === "review") {
		return [again, forget, { name: "approve", label: `${describeApproveButton(landing.landed.length)}\u2026`, run: () => on.show("approve"), primary: true, disabled: landing.check === "" }];
	}
	if (isRunning(landing)) return [change("stop", LANDING_TEXT.stop)];
	if (landing.phase === "ready") return [again, forget, { name: "review", label: LANDING_TEXT.review, run: () => on.show("review"), primary: true }];
	return landing.phase === "stopped" ? [change("continue", LANDING_TEXT.continue), again, forget] : [again, forget];
}

/** A button that goes away with the focus on it hands it to the one that takes its place. */
function useKeptFocus() {
	const actions = useRef<HTMLSpanElement>(null);
	const held = useRef(false);
	useLayoutEffect(() => {
		if (!held.current || document.activeElement !== document.body) return;
		actions.current?.querySelector<HTMLButtonElement>("button:last-of-type:not(:disabled)")?.focus();
	});
	return { actions, held };
}

/** The header: the name, List or Cards, the buttons, the summary, and the line under it. */
function Header({ name, view, actions, summary, line, onView }: {
	name: string;
	view: LandingView;
	actions: readonly Action[];
	summary: string;
	line: ReactNode;
	onView: (view: LandingView) => void;
}) {
	const focus = useKeptFocus();
	return (
		<header className="orchestration-header">
			<div className="orchestration-heading">
				<h2>{LANDING_LABEL}</h2>
				<span className="orchestration-repository">{name}</span>
				<span className="landing-view">
					<ModeSwitch label={LANDING_TEXT.viewLabel} labels={LANDING_VIEWS.map(choice => VIEW_LABELS[choice])} selected={LANDING_VIEWS.indexOf(view)} disabled={false} onSelect={index => onView(LANDING_VIEWS[index]!)} />
				</span>
				<span
					ref={focus.actions}
					className="landing-actions"
					onFocus={() => {
						focus.held.current = true;
					}}
					onBlur={event => {
						if (event.relatedTarget !== null) focus.held.current = false;
					}}
				>
					{actions.map(action => (
						<button key={action.name} type="button" className={action.primary ? "button primary" : "button"} disabled={action.disabled} onClick={action.run}>{action.label}</button>
					))}
				</span>
			</div>
			<p className="orchestration-summary" role="status">{summary}</p>
			{line}
		</header>
	);
}

/** The phases line, which Cards leaves out: its rail says it. */
function Phases({ landing, view }: { landing: Landing; view: LandingView }) {
	if (view === "cards") return null;
	return (
		<ol className="landing-phases">
			{phaseMarks(landing).map(mark => (
				<li key={mark.phase} aria-current={mark.current ? "step" : undefined}>
					<span className={`status-${mark.glyph}`}>
						<StatusGlyph status={mark.glyph === "working" ? { kind: "working", progress: null } : { kind: mark.glyph }} />
					</span>
					{mark.label}
					{mark.glyph === "done" && <span className="visually-hidden"> done</span>}
				</li>
			))}
		</ol>
	);
}

/** Why a request was refused, shown until another is made. */
function useProblem() {
	const [problem, setProblem] = useState<string | null>(null);
	const hear = (asked: Promise<LandingAnswer>, done?: () => void) => {
		setProblem(null);
		void asked.then(answer => {
			if (answer.outcome === "done") done?.();
			else setProblem(answer.message);
		});
	};
	return { problem, setProblem, hear };
}

/** The title and description as typed, kept while the person looks elsewhere. */
function useTyped(repository: string) {
	const store = useStore();
	const [typed, setTyped] = useState<Partial<PullRequestText>>(() => {
		const { title, body } = store.landingDraft(repository);
		return { ...(title === undefined ? {} : { title }), ...(body === undefined ? {} : { body }) };
	});
	return {
		typed,
		forget: () => setTyped({}),
		type(change: Partial<PullRequestText>) {
			setTyped(before => ({ ...before, ...change }));
			store.keepLandingDraft(repository, change);
		},
	};
}

/** The header's sentence, and the line under it. */
function headerWords(landing: Landing | null | undefined, page: ReturnType<typeof landingPage>, pick: LandingPickState, actions: readonly Action[], view: LandingView, merged: boolean): { summary: string; line: ReactNode } {
	if (page === "pick") {
		return { summary: describePickSummary(pick.ticked.length, pick.choices), line: pick.plan && <p className="orchestration-limit">{describeBase(pick.plan.main)}</p> };
	}
	if (!landing || page === "reading") return { summary: LANDING_TEXT.reading, line: null };
	if (merged) return { summary: describeMerged(landing.pullRequest!.number), line: <p className="orchestration-limit">{FINISH_MERGED_LINE}</p> };
	const keeps = landing.worktree !== null && actions.some(action => action.label === LANDING_TEXT.forget);
	return {
		summary: describeSummary(landing, page),
		line: (
			<>
				{page === "run" ? <Phases landing={landing} view={view} /> : <p className="orchestration-limit">{describeLimit(landing, page)}</p>}
				{page === "review" && landing.check === "" && <p className="orchestration-limit">{LANDING_TEXT.notApprovable}</p>}
				{keeps && <p className="orchestration-limit">{LANDING_TEXT.keeps}</p>}
			</>
		),
	};
}

function Screen({ repository }: { repository: Repository }) {
	const store = useStore();
	const state = useAppState();
	const { path, name } = repository;
	const landing = state.landings[path];
	const page = landingPage(landing, state.landingPlaces[path]);
	const view = state.preferences.landingView;
	const pick = useLandingPick(repository, page === "pick");
	const [selected, setSelected] = useState<string | null>(null);
	const selection = { selected, select: setSelected };
	const { problem, setProblem, hear } = useProblem();
	const { typed, type, forget } = useTyped(path);
	useEffect(() => {
		if (landing === undefined) void store.readLanding(path);
	}, [store, path, landing === undefined]);

	const open = (branch: string) => {
		const worktree = repository.worktrees.find(candidate => candidate.branch === branch);
		if (worktree === undefined) return;
		store.select(worktree.id);
		store.showTab("workspace");
	};
	const change = (action: LandingChangeRequest["action"]) => hear(store.changeLanding({ repository: path, id: landing!.id, action }), () => {
		if (action === "forget" || action === "again") forget();
	});
	const actions = landingActions(landing, page, { change, show: next => store.showLandingView(path, landing!.id, next), refused: problem !== null });

	const merged = landingMerged(landing, state.pullRequests[path]);
	const { summary, line } = headerWords(landing, page, pick, actions, view, merged);

	const body = () => {
		if (page === "pick") {
			return <LandingPick pick={pick} view={view} unread={state.pullRequests[path]?.ok !== true} selection={selection} onOpen={open} onProblem={setProblem} />;
		}
		if (!landing || page === "reading") return null;
		if (page === "run") return <LandingRun landing={landing} view={view} started={store.landingDraft(path).started} selection={selection} />;
		if (page === "review") return <LandingReview landing={landing} view={view} selection={selection} onOpen={open} />;
		const text = pullRequestText(landing, typed);
		const approve = () => hear(store.approveLanding({ repository: path, id: landing.id, commit: landing.commit ?? "", ...text, command: landingPullRequestCommand(landing, text.title, text.body) }));
		const finish = merged ? () => store.openDialog({ kind: "finish-landing", repository: path, id: landing.id }) : null;
		return <LandingApprove onFinish={finish} landing={landing} view={view} text={text} onType={type} onApprove={approve} selection={selection} onOpen={open} onOpenLink={url => void store.openLink(url)} />;
	};

	return (
		<main className="workspace orchestration-board landing" aria-label={`${LANDING_LABEL} of ${name}`}>
			<Header name={name} view={view} actions={actions} summary={summary} line={line} onView={next => void store.savePreferences({ landingView: next })} />
			{problem !== null && <p className="landing-problem" role="alert">{problem}</p>}
			{body()}
		</main>
	);
}

/**
 * A repository's Landing screen (issue 1538), in place of the selected
 * worktree: Pick, Run, Review and Approve. Only its columns scroll.
 */
export function LandingScreen({ repository }: { repository: string }) {
	const listed = useAppState().repositories.find(candidate => candidate.path === repository);
	return listed === undefined ? null : <Screen repository={listed} />;
}
