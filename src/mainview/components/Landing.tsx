import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Landing, type LandingAnswer, type LandingChangeRequest, landingPullRequestCommand } from "../../shared/landing";
import type { Repository } from "../../shared/model";
import { LANDING_VIEWS, type LandingView } from "../../shared/preferences";
import { LANDING_LABEL, LANDING_TEXT, describeBase, describePickSummary } from "../landing-format";
import { type Action, landingActions, landingPage } from "../landing-pages";
import { describeLimit, describeSummary } from "../landing-states";
import { useAppState, useStore } from "../store/react";
import { LandingApprove, type PullRequestText, pullRequestText } from "./LandingApprove";
import { LandingPick } from "./LandingPick";
import { LandingReview } from "./LandingReview";
import { LandingRun } from "./LandingRun";
import { Phases } from "./LandingBits";
import { type LandingPick as LandingPickState, useLandingPick } from "./use-landing-pick";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";

const VIEW_LABELS: Record<LandingView, string> = { list: LANDING_TEXT.list, cards: LANDING_TEXT.cards };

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
function headerWords(landing: Landing | null | undefined, page: ReturnType<typeof landingPage>, pick: LandingPickState, actions: readonly Action[], view: LandingView): { summary: string; line: ReactNode } {
	if (page === "pick") {
		return { summary: describePickSummary(pick.ticked.length, pick.choices), line: pick.plan && <p className="orchestration-limit">{describeBase(pick.plan.main)}</p> };
	}
	if (!landing || page === "reading") return { summary: LANDING_TEXT.reading, line: null };
	const keeps = landing.worktree !== null && actions.some(action => action.label === LANDING_TEXT.forget);
	return {
		summary: describeSummary(landing, page),
		line: (
			<>
				{page === "run" ? (view === "list" && <Phases landing={landing} />) : <p className="orchestration-limit">{describeLimit(landing, page)}</p>}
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

	const { summary, line } = headerWords(landing, page, pick, actions, view);

	const body = () => {
		if (page === "pick") {
			return <LandingPick pick={pick} view={view} unread={state.pullRequests[path]?.ok !== true} selection={selection} onOpen={open} onProblem={setProblem} />;
		}
		if (!landing || page === "reading") return null;
		if (page === "run") return <LandingRun landing={landing} view={view} started={store.landingDraft(path).started} selection={selection} />;
		if (page === "review") return <LandingReview landing={landing} view={view} selection={selection} onOpen={open} />;
		const text = pullRequestText(landing, typed);
		const approve = () => hear(store.approveLanding({ repository: path, id: landing.id, commit: landing.commit ?? "", ...text, command: landingPullRequestCommand(landing, text.title, text.body) }));
		return <LandingApprove landing={landing} view={view} text={text} onType={type} onApprove={approve} selection={selection} onOpen={open} onOpenLink={url => void store.openLink(url)} />;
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
