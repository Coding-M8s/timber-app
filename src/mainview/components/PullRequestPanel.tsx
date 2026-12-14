import { type ReactNode, type SubmitEvent, useEffect, useId } from "react";
import type { Repository, Worktree } from "../../shared/model";
import { type PullRequestHost, type PullRequestList, pullRequestOf } from "../../shared/pull-requests";
import type { GeneratorChoice } from "../../shared/generate-text";
import type { IssueDescription } from "../issue-format";
import { BASE_HINT, CREATE_HEADING, CREATE_RUNNING, CREATE_SUBMIT, type PullRequestFields, createNote, issueMentionHint, type ReportedPullRequestView, type ReviewerFailuresView, type ReviewerSuggestion, pullRequestCommandFor, reviewerFieldOf } from "../pull-request-create-format";
import { CHECKS_HEADING, DESCRIPTION_HEADING, NO_DESCRIPTION, OPEN_IN_BROWSER, type PullRequestTabView, REVIEW_HEADING, RUN_STATUS_LABELS, describeOpenCheck, describePullRequestTab } from "../pull-request-tab-format";
import { pullRequestHostName } from "../pull-request-format";
import { useAppState, useStore } from "../store/react";
import type { AppState, GenerationRun, PullRequestForm } from "../store/state";
import type { AppStore } from "../store/store";
import { GENERATE_AND_CREATE_BUTTON, describeGenerated, describeGenerating, generateTitle, generatorOf, pullRequestBlockerOf } from "../generate-format";
import { GenerateButton, GeneratedNotices, GenerationOutcome, SparkIcon } from "./GenerateText";
import { IssueSection, issueOf } from "./IssueSummary";
import { ReviewersField } from "./ReviewersField";
import { TimberFailureDetails } from "./TimberFailureDetails";
import { foundPullRequestNotes } from "./pull-request-panel-parts";

/**
 * The Pull request tab: the selected worktree's pull request as Timber last
 * read it. It follows the store, so it changes whenever the pull requests
 * are read again. The worktree's linked issue, when it has one, shows above
 * the pull request in every state.
 *
 * A worktree on a branch with no pull request yet gets a form that runs
 * `timber pr`, which publishes the branch and opens one. The form and its
 * run live in the store (`pullRequestForms`), so leaving the tab while
 * Timber runs loses nothing and cannot start a second run. Every other
 * control opens a link in the browser, through the engine.
 */
export function PullRequestPanel({ repository, worktree }: { repository: Repository; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const list = state.pullRequests[repository.path];
	const view = describePullRequestTab(list, pullRequestOf(list, worktree.path), worktree.branch);
	const issue = issueOf(state, worktree);
	const form = state.pullRequestForms[worktree.id];
	const offersForm = view.kind === "none" && worktree.branch !== null;

	const generator = generatorOf(state);
	const generateBlocker = pullRequestBlockerOf(generator, worktree, list, form);
	// Looked for once, so Generate knows which agents are there. Nothing starts.
	const unknown = offersForm && state.agentLocations === null;
	useEffect(() => {
		if (unknown) void store.locateAgents();
	}, [unknown, store]);

	useEffect(() => {
		if (offersForm) store.startPullRequestForm(repository.path, worktree);
	}, [offersForm, store, repository.path, worktree]);

	if (view.kind === "found") return foundPullRequest({ view, issue, form, store, worktree });
	// Reviewers the last run could not request show whatever the tab shows now: the host may not list the
	// pull request yet, or the pull requests may not be readable, and the toast alone does not name them.
	const failures = form?.reviewerFailures
		? <ReviewerFailures failures={form.reviewerFailures} onDismiss={() => store.dismissReviewerFailures(worktree.id)} />
		: null;
	if (offersForm && form) {
		const generation = formGeneration({ store, state, repository, worktree, generator, generateBlocker });
		return pullRequestFormPanel({ store, worktree, form, issue, list, failures, generation });
	}
	return pullRequestNote(view, issue, failures);
}

interface FormPanelProps {
	store: AppStore;
	worktree: Worktree;
	form: PullRequestForm;
	issue: IssueDescription | null;
	list: PullRequestList | undefined;
	failures: ReactNode;
	generation: PullRequestGeneration;
}

/** The tab for a branch with no pull request yet: what Timber reported, or the form that runs `timber pr`. */
function pullRequestFormPanel({ store, worktree, form, issue, list, failures, generation }: FormPanelProps) {
	const host = list?.ok ? list.host : undefined;
	const reviewers = reviewerFieldOf(list, form.suggested.lookup);
	return (
		<div className="pull-tab">
			{issue && <IssueSection issue={issue} />}
			{form.reported && <ReportedNote reported={form.reported} host={host} onOpen={() => void store.openLink(form.reported!.url)} />}
			{failures}
			{!form.reported && (
				<PullRequestFormView
					form={form}
					afterIssue={issue !== null}
					mentionHint={issueMentionHint(worktree.issue)}
					suggestions={reviewers.suggestions}
					host={host}
					reviewersHost={reviewers.host}
					reviewerNotes={reviewers.notes}
					reviewersReading={reviewers.reading}
					onChange={change => store.editPullRequestForm(worktree.id, change)}
					onSubmit={() => void store.createPullRequest(worktree.id)}
					generation={generation}
				/>
			)}
		</div>
	);
}

interface FormGenerationProps {
	store: AppStore;
	state: AppState;
	repository: Repository;
	worktree: Worktree;
	generator: GeneratorChoice;
	generateBlocker: string | null;
}

/** Having an agent write the form's title and description, or open the pull request in one click. */
function formGeneration({ store, state, repository, worktree, generator, generateBlocker }: FormGenerationProps): PullRequestGeneration {
	return {
		worktree: worktree.id,
		run: state.generations[worktree.id]?.["pull-request"],
		blocked: generateBlocker !== null,
		title: generateTitle(generator, "pull-request", generateBlocker),
		oneClickTitle: generateTitle(generator, "pull-request", generateBlocker, true),
		onGenerate: () => void store.generatePullRequestText(worktree.id),
		onStop: () => store.stopGenerating(worktree.id, "pull-request"),
		onOneClick: () => store.openDialog({ kind: "generate-pull-request", repository: repository.path, worktree: worktree.id }),
	};
}

/** The tab while there is no pull request to show: why, with the linked issue and any reviewers not requested. */
function pullRequestNote(view: Exclude<PullRequestTabView, { kind: "found" }>, issue: IssueDescription | null, failures: ReactNode) {
	const note = (
		<div className={`empty pull-tab-note ${view.kind}`}>
			<p className="empty-title">{view.title}</p>
			<p className="empty-text">{view.text}</p>
		</div>
	);
	return issue === null && failures === null ? note : (
		<div className="pull-tab">
			{issue && <IssueSection issue={issue} />}
			{failures}
			{note}
		</div>
	);
}

type FoundView = Extract<PullRequestTabView, { kind: "found" }>;

interface FoundProps {
	view: FoundView;
	issue: IssueDescription | null;
	form: PullRequestForm | undefined;
	store: AppStore;
	worktree: Worktree;
}

/** The tab for the worktree's pull request: its review, checks, and description. */
function foundPullRequest({ view, issue, form, store, worktree }: FoundProps) {
	const pull = view.pullRequest;
	const { existed, reviewerFailures } = foundPullRequestNotes(form, pull.number);
	return (
		<div className="pull-tab">
			{issue && <IssueSection issue={issue} />}
			{existed && <p className="pull-tab-line pull-tab-existed" role="status">{existed}</p>}
			{reviewerFailures && <ReviewerFailures failures={reviewerFailures} onDismiss={() => store.dismissReviewerFailures(worktree.id)} />}
			{pullRequestHeader(view, issue !== null, store)}

			{reviewSection(view, store)}

			{checksSection(view, store)}

			<section className="pull-tab-section" aria-labelledby="pull-description">
				<h3 className="pull-tab-section-title" id="pull-description">{DESCRIPTION_HEADING}</h3>
				{/* Text from the host, shown as text: never rendered as markup. */}
				{pull.description === "" ? <p className="pull-tab-line quiet">{NO_DESCRIPTION}</p> : <div className="pull-description">{pull.description}</div>}
			</section>
		</div>
	);
}

function pullRequestHeader(view: FoundView, afterIssue: boolean, store: AppStore) {
	const pull = view.pullRequest;
	return (
		<header className={afterIssue ? "pull-tab-header after-issue" : "pull-tab-header"}>
			<div className="pull-tab-heading">
				<h2 className="pull-tab-title">{view.heading}</h2>
				<p className="pull-tab-meta">
					<span className={`pull-state ${pull.state}`}>{view.state}</span>
					<span>#{pull.number}</span>
					<span>{view.base}</span>
				</p>
			</div>
			<button type="button" className="button" title={view.openTitle} onClick={() => void store.openLink(pull.url)}>
				{OPEN_IN_BROWSER}
			</button>
		</header>
	);
}

function reviewSection(view: FoundView, store: AppStore) {
	return (
		<section className="pull-tab-section" aria-labelledby="pull-review">
			<h3 className="pull-tab-section-title" id="pull-review">{REVIEW_HEADING}</h3>
			<p className={view.review.warning ? "pull-tab-line failing" : "pull-tab-line"}>
				<span className="pull-tab-strong">{view.review.label}.</span> {view.review.sentence}
			</p>
			{view.reviewers.length > 0 && (
				<ul className="pull-reviewers">
					{view.reviewers.map((reviewer, index) => (
						<li key={`${index}\0${reviewer.name}`} className="pull-reviewer">
							<span className={reviewer.warning ? "pull-reviewer-state failing" : "pull-reviewer-state"}>{reviewer.state}</span>
							<span className="pull-reviewer-name" title={reviewer.name}>
								{reviewer.name}
								{reviewer.kind !== null && <span className="pull-reviewer-kind">{reviewer.kind}</span>}
							</span>
							{reviewer.url !== null && (
								<button type="button" className="text-button" title={reviewer.openTitle} onClick={() => void store.openLink(reviewer.url!)}>
									Open
								</button>
							)}
						</li>
					))}
				</ul>
			)}
			{view.reviewersNote !== null && <p className="pull-tab-line quiet">{view.reviewersNote}</p>}
		</section>
	);
}

function checksSection(view: FoundView, store: AppStore) {
	const pull = view.pullRequest;
	return (
		<section className="pull-tab-section" aria-labelledby="pull-checks">
			<h3 className="pull-tab-section-title" id="pull-checks">{CHECKS_HEADING}</h3>
			<p className={view.checks.warning ? "pull-tab-line failing" : "pull-tab-line"}>{view.checks.text}</p>
			{pull.checks.runs.length > 0 && (
				<ul className="pull-checks">
					{pull.checks.runs.map((run, index) => (
						<li key={`${index}\0${run.name}`} className="pull-check">
							<span className={`pull-check-status ${run.status}`}>{RUN_STATUS_LABELS[run.status]}</span>
							<span className="pull-check-name" title={run.name}>{run.name}</span>
							{run.url !== null && (
								<button type="button" className="text-button" title={describeOpenCheck(run)} onClick={() => void store.openLink(run.url!)}>
									Open
								</button>
							)}
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

/**
 * What Timber reported, until the pull requests read again list it: the host
 * can take a moment to list a pull request it just opened.
 */
function ReportedNote({ reported, host, onOpen }: { reported: ReportedPullRequestView; host: PullRequestHost | undefined; onOpen: () => void }) {
	const hostName = pullRequestHostName(host);
	const title = reported.outcome === "created" ? `Pull request #${reported.number} opened` : `Pull request #${reported.number} was already open`;
	return (
		<div className="pull-tab-reported" role="status">
			<p className="pull-tab-line"><span className="pull-tab-strong">{title}.</span> {reported.note ?? `It shows here once ${hostName} lists it, after the next read.`}</p>
			<button type="button" className="button" title={`Open pull request #${reported.number} on ${hostName} in the browser`} onClick={onOpen}>{OPEN_IN_BROWSER}</button>
		</div>
	);
}

/**
 * The reviewers Timber could not request on the pull request it created or
 * found, each with Timber's reason. It shows with that pull request, below
 * what says it was opened or already open, so it never hides that, and
 * stays until put away or the next run.
 */
function ReviewerFailures({ failures, onDismiss }: { failures: ReviewerFailuresView; onDismiss: () => void }) {
	return (
		<div className="pull-tab-reviewer-failures" role="status">
			<ul className="pull-tab-failure-lines">
				{failures.lines.map((line, index) => <li key={`${index}\0${line}`} className="pull-tab-line failing">{line}</li>)}
			</ul>
			<button type="button" className="text-button" onClick={onDismiss}>Dismiss</button>
		</div>
	);
}

/** Having an agent write a pull request's title and description. */
export interface PullRequestGeneration {
	worktree: string;
	run: GenerationRun | undefined;
	blocked: boolean;
	/** The tooltips: the reason, or the exact command. */
	title: string;
	oneClickTitle: string;
	onGenerate: () => void;
	onStop: () => void;
	onOneClick: () => void;
}

export interface PullRequestFormViewProps {
	form: PullRequestForm;
	/** The Issue section shows above, so the form starts with a hairline. */
	afterIssue: boolean;
	/** Which issue Timber mentions in the body (`issueMentionHint` of the saved link), shown under Description. Null for none. */
	mentionHint: string | null;
	/** The people and teams to offer in the Reviewers field. */
	suggestions: readonly ReviewerSuggestion[];
	/** Where the repository's pull requests were read from, which the note under the heading names. */
	host?: PullRequestHost | undefined;
	/** Where Timber says the pull request opens (`reviewersHostOf`), which decides how the Reviewers field shows. `host` when left out. */
	reviewersHost?: PullRequestHost | undefined;
	/** Quiet lines under the Reviewers field about who is offered (`reviewerNotes`). */
	reviewerNotes?: readonly string[];
	/** True until Timber first answers who can review, so the Reviewers list says it is reading. */
	reviewersReading?: boolean;
	onChange: (change: Partial<PullRequestFields>) => void;
	onSubmit: () => void;
	/** Having an agent write the title and description. No buttons for it when left out. */
	generation?: PullRequestGeneration;
}

/**
 * The form that opens a pull request with `timber pr`: title, description,
 * base, reviewers, and a draft switch, then the exact command, which follows what is
 * typed. It holds no state of its own. While Timber runs, everything is
 * disabled and a progress bar shows. A failure stays above the command, with
 * what Timber printed in a details area that starts closed, until a field
 * changes or the next run.
 */
export function PullRequestFormView({ form, afterIssue, mentionHint, suggestions, host, reviewersHost = host, reviewerNotes: notes = [], reviewersReading = false, onChange, onSubmit, generation }: PullRequestFormViewProps) {
	const headingId = useId();
	const bodyId = useId();
	const { running, failure } = form;
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!running) onSubmit();
	};
	return (
		<form className={afterIssue ? "pull-create after-issue" : "pull-create"} aria-labelledby={headingId} aria-busy={running} onSubmit={submit}>
			<h2 id={headingId} className="pull-tab-title">{CREATE_HEADING}</h2>
			<p className="pull-tab-line quiet">{createNote(host)}</p>
			<fieldset className="pull-create-fields" disabled={running}>
				<label className="field">
					<span className="field-label">Title</span>
					<input className="field-input" name="title" value={form.title} onChange={event => onChange({ title: event.target.value })} />
				</label>
				{descriptionField({ form, bodyId, mentionHint, onChange, generation })}
				<label className="field">
					<span className="field-label">Base</span>
					<input className="field-input mono" name="base" value={form.base} placeholder="Saved base" spellCheck={false} onChange={event => onChange({ base: event.target.value })} />
					<span className="field-hint">{BASE_HINT}</span>
				</label>
				<ReviewersField value={form.reviewers} suggestions={suggestions} host={reviewersHost} notes={notes} reading={reviewersReading} disabled={running} onChange={reviewers => onChange({ reviewers })} />
				<label className="check">
					<input type="checkbox" role="switch" name="draft" checked={form.draft} onChange={event => onChange({ draft: event.target.checked })} />
					<span>Open as a draft</span>
				</label>
			</fieldset>
			{failure && <TimberFailureDetails title={failure.title} failure={failure.failure} />}
			{failure?.note && <p className="dialog-note">{failure.note}</p>}
			{running && (
				<div className="dialog-progress">
					<div className="progress" role="progressbar" aria-label={CREATE_RUNNING} />
					<p className="dialog-progress-text" role="status">{CREATE_RUNNING}</p>
				</div>
			)}
			<footer className="pull-create-foot">
				<pre className="dialog-command" aria-label="Command that will run">{pullRequestCommandFor(form.worktree, form)}</pre>
				<div className="dialog-buttons">
					{generation && oneClickButton(generation)}
					<button type="submit" className="button primary" disabled={running}>{running ? CREATE_RUNNING : CREATE_SUBMIT}</button>
				</div>
			</footer>
		</form>
	);
}

interface DescriptionFieldProps {
	form: PullRequestForm;
	bodyId: string;
	mentionHint: string | null;
	onChange: (change: Partial<PullRequestFields>) => void;
	generation: PullRequestGeneration | undefined;
}

/** The Description field, with Generate and what an agent writing it is doing or did. */
function descriptionField({ form, bodyId, mentionHint, onChange, generation }: DescriptionFieldProps) {
	return (
		<div className="field">
			<label className="field-label" htmlFor={bodyId}>Description</label>
			<div className="generate-box">
				<textarea id={bodyId} className="field-input pull-create-body" name="body" rows={6} value={form.body} onChange={event => onChange({ body: event.target.value })} />
				{generation && <GenerateButton run={generation.run} title={generation.title} blocked={generation.blocked} onGenerate={generation.onGenerate} onStop={generation.onStop} />}
			</div>
			{generationProgress(generation?.run)}
			{generation && <GenerationOutcome worktree={generation.worktree} kind="pull-request" run={generation.run} what="form" />}
			{generationFilled(generation?.run, form)}
			{mentionHint && <span className="field-hint">{mentionHint}</span>}
		</div>
	);
}

function generationProgress(run: GenerationRun | undefined) {
	return run?.running && (
		<>
			<div className="progress" role="progressbar" aria-label={describeGenerating(run.by, "pull-request")} />
			<span className="field-hint" role="status">{describeGenerating(run.by, "pull-request")}</span>
		</>
	);
}

function generationFilled(run: GenerationRun | undefined, form: PullRequestForm) {
	return run?.filled && (
		<>
			<span className="field-hint" role="status">{describeGenerated(run)}</span>
			<GeneratedNotices text={`${form.title}\n${form.body}`} />
		</>
	);
}

/** Generate and create: has an agent write the text, then opens the pull request, from a dialog. */
function oneClickButton(generation: PullRequestGeneration) {
	return (
		<button type="button" className="button spark-button" title={generation.oneClickTitle} aria-haspopup="dialog" aria-disabled={generation.blocked || generation.run?.running === true} onClick={() => !generation.blocked && !generation.run?.running && generation.onOneClick()}>
			<SparkIcon />{GENERATE_AND_CREATE_BUTTON}
		</button>
	);
}
