import { useEffect, useSyncExternalStore } from "react";
import { type Landing, landingPullRequestCommand } from "../../shared/landing";
import { landingPalette } from "../../shared/landing-colors";
import type { Repository } from "../../shared/model";
import { whyTooLongToApprove } from "../../shared/phone/landing-params";
import type { PhoneEngine } from "../../shared/phone/methods";
import { PERMISSION_REFUSED, type PhonePermissions } from "../../shared/phone/settings";
import { LANDING_VIEWS, type LandingView } from "../../shared/preferences";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import type { Theme } from "../../shared/theme";
import { pullRequestText } from "../../mainview/components/LandingApprove";
import { Phases, type Selection } from "../../mainview/components/LandingBits";
import { LandingPaletteContext } from "../../mainview/components/use-landing-palette";
import { LANDING_LABEL, LANDING_TEXT, describeApproveButton, describeLandButton, pickChoices, tickedBranches } from "../../mainview/landing-format";
import { type Action, landingActions, landingPage } from "../../mainview/landing-pages";
import { headerWords, movesOnly } from "../landing";
import { type PhoneLanding, type Planned, planKey } from "../landing-reads";
import { sessionsIn } from "../phone-format";
import { usePermissions } from "../use-permissions";
import { LandingPickBody } from "./LandingPickBody";
import { LandingApproveBody, LandingOpenedBody, LandingReviewBody } from "./LandingReviewBody";
import { LandingRunBody } from "./LandingRunBody";
import { ScreenHeader, type Status } from "./parts";

export interface LandingScreenProps {
	/** Null while there is no engine, or no connection. */
	engine: PhoneEngine | null;
	store: PhoneLanding;
	repository: Repository;
	sessions: readonly TerminalSession[];
	pullRequests: PullRequestList | undefined;
	status: Status;
	view: LandingView;
	onView: (view: LandingView) => void;
	onBack: () => void;
	onOpen: (worktree: string) => void;
	onConflict: (id: string, branch: string, path: string) => void;
}

const VIEW_LABELS: Record<LandingView, string> = { list: LANDING_TEXT.list, cards: LANDING_TEXT.cards };

export interface LandingPageProps extends LandingScreenProps {
	/** What the desktop lets phones do; null until it is known. */
	permissions: PhonePermissions | null;
}

/** The plan as Pick shows it: the answer for exactly these ticks, its problem, or that it is worked out. */
function planShown(planned: Planned | undefined, key: string, asked: boolean) {
	const answer = asked && planned?.of === key ? planned.answer : null;
	return {
		plan: answer?.outcome === "planned" ? answer.plan : null,
		problem: answer?.outcome === "failed" ? answer.message : null,
		working: asked && answer === null,
	};
}

/** What this repository's Landing holds, and what Pick is made of. */
function useLandingScreen({ engine, store, repository, sessions, pullRequests, permissions }: LandingPageProps) {
	const { path } = repository;
	const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
	const kept = state.repositories[path] ?? store.of(path);
	const allowed = permissions?.landings === true;
	const refused = permissions?.landings === false;
	const landing = kept.landing;
	const page = landingPage(landing, kept.place);
	const picking = page === "pick";
	const choices = pickChoices(repository, { pullRequests, sessionsOf: worktree => sessionsIn(sessions, worktree) });
	const ticked = picking ? tickedBranches(choices.finished, kept.ticked) : [];
	const heads = choices.finished.filter(row => ticked.includes(row.branch)).map(row => row.worktree.head);
	const key = planKey(ticked, heads);
	const dropped = kept.planned === undefined;
	useEffect(() => {
		if (engine !== null && allowed && picking) store.want(path, ticked, heads);
	}, [store, state.connection, engine, allowed, picking, path, key, dropped]);
	useEffect(() => {
		if (engine !== null && allowed && picking) void store.suggest(path);
	}, [store, state.connection, engine, allowed, picking, path]);
	const answered = planShown(kept.planned, key, allowed && ticked.length > 0);
	const toggle = (branch: string) => {
		const row = choices.finished.find(each => each.branch === branch);
		if (row !== undefined) store.keep(path, { ticked: { ...kept.ticked, [branch]: !(kept.ticked[branch] ?? row.ready) } });
	};
	const selection: Selection = { selected: kept.selected, select: branch => store.keep(path, { selected: branch }) };
	const check = kept.check ?? kept.suggested ?? "";
	/** Land is not offered before the check's suggestion is here, so that none is left out by being quick. */
	const checkKnown = kept.check !== undefined || kept.suggested !== undefined;
	return { kept, allowed, refused, landing, page, choices, ticked, ...answered, check, checkKnown, toggle, selection };
}

/** A button of the foot. */
function FootButton({ action, off }: { action: Action; off: boolean }) {
	return <button type="button" className={action.primary ? "button-main" : "button-second"} data-action={action.name} disabled={off || action.disabled} onClick={action.run}>{action.label}</button>;
}

/** A repository's Landing on the phone (issue 1549): the window's landing, live, in a layout made for a phone. */
export function LandingScreen({ theme, ...props }: LandingScreenProps & { theme: Theme }) {
	const permissions = usePermissions(props.engine, props.status !== "not-connected");
	const { colors } = useSyncExternalStore(props.store.subscribe, props.store.getState, props.store.getState);
	return (
		<LandingPaletteContext value={landingPalette(theme, colors)}>
			<LandingPage {...props} permissions={permissions} />
		</LandingPaletteContext>
	);
}

type Screen = ReturnType<typeof useLandingScreen>;

/** The approval, where the page offers one. */
function approvalShown({ page, refused, landing, kept }: Screen) {
	return page === "approve" && !refused && landing && landing.phase !== "opened" ? approvalOf(landing, kept) : null;
}

/** The buttons at the bottom: the window's own, then Mass-merge or Approve. */
function Foot({ screen, actions, store, path }: { screen: Screen; actions: readonly Action[]; store: PhoneLanding; path: string }) {
	const { kept, refused, landing, page, choices, ticked, plan } = screen;
	// A button that only shows another page sends nothing, so a write that waits does not turn it off.
	const foot = (refused ? movesOnly(actions) : actions).map(action => ({ action, off: kept.busy && action.name !== "review" }));
	const land = page === "pick" && !refused && choices.finished.length + choices.cannot.length > 0;
	const approval = approvalShown(screen);
	const why = refused && page !== "reading";
	if (foot.length === 0 && !land && approval === null && !why) return null;
	return (
		<footer className="form-foot landing-foot">
			{refused && <p className="landing-refused" role="status">{PERMISSION_REFUSED.landings}</p>}
			{foot.map(each => <FootButton key={each.action.name} {...each} />)}
			{land && (
				<button
					type="button"
					className="button-main"
					data-action="land"
					disabled={plan === null || plan.order.length === 0 || kept.busy || !screen.checkKnown}
					onClick={() => void store.start(path, plan!, ticked, screen.check)}
				>
					{describeLandButton(plan?.order.length ?? ticked.length)}
				</button>
			)}
			{approval !== null && (
				<button type="button" className="button-main" data-action="approve" disabled={approval.off || kept.busy} onClick={() => void store.approve(approval.request)}>
					{landing!.phase === "opening" ? LANDING_TEXT.opening : describeApproveButton(landing!.landed.length)}
				</button>
			)}
		</footer>
	);
}

/** Pick, while there is no landing. */
function Pick({ screen, store, repository, view, pullRequests, onBranch }: LandingPageProps & { screen: Screen; onBranch: (branch: string) => void }) {
	return (
		<LandingPickBody
			choices={screen.choices} ticked={screen.ticked} plan={screen.plan} working={screen.working} problem={screen.problem} view={view}
			unread={pullRequests?.ok !== true} check={screen.refused ? null : screen.check} onCheck={check => store.keep(repository.path, { check })}
			selection={screen.selection} onToggle={screen.toggle} onOpen={onBranch}
		/>
	);
}

/** The part of the page that scrolls. */
function Body(props: LandingPageProps & { screen: Screen; onBranch: (branch: string) => void }) {
	const { screen, store, repository, view, onConflict, onBranch } = props;
	const { kept, landing, page, selection } = screen;
	if (page === "pick") return <Pick {...props} />;
	if (!landing || page === "reading") return null;
	if (page === "run") return <LandingRunBody landing={landing} view={view} started={kept.started} selection={selection} />;
	const stack = { landing, view, selection, onOpen: onBranch };
	if (page === "review") return <LandingReviewBody {...stack} onConflict={(branch, file) => onConflict(landing.id, branch, file)} />;
	const text = pullRequestText(landing, kept);
	return landing.phase === "opened" && landing.pullRequest !== null
		? <LandingOpenedBody {...stack} title={text.title} />
		: <LandingApproveBody {...stack} text={text} onType={change => store.keep(repository.path, change)} />;
}

/** The page itself, given what the desktop lets phones do, so it is drawn in a test. */
export function LandingPage(props: LandingPageProps) {
	const { store, repository, status, view, onView, onBack, onOpen } = props;
	const { path, name } = repository;
	const screen = useLandingScreen(props);
	const { kept, landing, page, choices, ticked, plan } = screen;
	const open = (branch: string) => {
		const worktree = repository.worktrees.find(each => each.branch === branch);
		if (worktree !== undefined) onOpen(worktree.id);
	};
	const all = landingActions(landing, page, {
		change: action => void store.change(path, landing!.id, action),
		show: next => store.showPage(path, landing!.id, next),
		refused: kept.problem !== null,
	});
	const words = headerWords(landing, page, { ticked: ticked.length, choices, plan }, all);
	const tooLong = approvalShown(screen)?.tooLong ?? null;

	return (
		<main className="screen phone-landing" data-screen="landing" data-page={page} data-landing={landing?.id} data-phase={landing?.phase}>
			<ScreenHeader title={LANDING_LABEL} detail={name} status={status} back="Back to Workspace" onBack={onBack} />
			<div className="landing-head">
				<p className="landing-summary" role="status">{words.summary}</p>
				{words.phases && view === "list" && landing && <Phases landing={landing} />}
				{words.lines.map(line => <p key={line} className="landing-limit">{line}</p>)}
				<div className="compare-choices" role="group" aria-label={LANDING_TEXT.viewLabel}>
					{LANDING_VIEWS.map(choice => <button key={choice} type="button" className="compare-choice" data-view={choice} aria-pressed={view === choice} onClick={() => onView(choice)}>{VIEW_LABELS[choice]}</button>)}
				</div>
			</div>
			{kept.problem !== null && <p className="repository-problem landing-problem" role="alert">{kept.problem}</p>}
			{tooLong !== null && <p className="repository-problem landing-problem" role="alert">{tooLong}</p>}
			<div className="scroller landing-scroller"><Body {...props} screen={screen} onBranch={open} /></div>
			<Foot screen={screen} actions={all} store={store} path={path} />
		</main>
	);
}

/** The approval as the page shows it: the request, why it cannot be sent, and whether its button is off. */
function approvalOf(landing: Landing, kept: { title?: string; body?: string }) {
	const text = pullRequestText(landing, kept);
	const request = { repository: landing.repository, id: landing.id, commit: landing.commit ?? "", ...text, command: landingPullRequestCommand(landing, text.title, text.body) };
	const tooLong = whyTooLongToApprove(request);
	const off = landing.phase === "opening" || landing.check === "" || text.title.trim() === "" || tooLong !== null;
	return { request, tooLong, off };
}
