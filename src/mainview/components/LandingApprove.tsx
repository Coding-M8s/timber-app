import { useId } from "react";
import { type Landing, landingPullRequestBase, landingPullRequestCommand, landingPullRequestText } from "../../shared/landing";
import type { LandingView } from "../../shared/preferences";
import { FINISH_LABEL, FINISH_MERGED_NOTE, describeMerged } from "../landing-finish";
import { LANDING_TEXT, describeApproveButton, describeBranches, describePullRequestOpen } from "../landing-format";
import { describeEnded, endedStates } from "../landing-states";
import { LandingColumn, type Selection } from "./LandingBits";
import { LandingGrid } from "./LandingCards";
import { LandedList, SetAsideGroup } from "./LandingLists";
import { LandingSteps } from "./LandingRun";

export interface PullRequestText {
	title: string;
	body: string;
}

interface FormProps {
	landing: Landing;
	/** As typed, else as the landing words it. */
	text: PullRequestText;
	onType: (change: Partial<PullRequestText>) => void;
	onApprove: () => void;
}

/** The pull request before it opens: its title, its description, the command, and the one button. */
function Form({ landing, text, onType, onApprove }: FormProps) {
	const id = useId();
	const opening = landing.phase === "opening";
	const untested = landing.check === "";
	return (
		<section className="orchestration-group crew-plan" aria-label={LANDING_TEXT.pullRequest}>
			<h3 className="orchestration-group-title">{LANDING_TEXT.pullRequest}</h3>
			<div className="field">
				<label className="field-label" htmlFor={`${id}-title`}>{LANDING_TEXT.title}</label>
				<input id={`${id}-title`} className="field-input" value={text.title} disabled={opening} onChange={event => onType({ title: event.target.value })} />
			</div>
			<div className="field">
				<label className="field-label" htmlFor={`${id}-body`}>{LANDING_TEXT.description}</label>
				<textarea id={`${id}-body`} className="field-input landing-body" rows={13} value={text.body} disabled={opening} onChange={event => onType({ body: event.target.value })} />
			</div>
			<span className="field-label">{LANDING_TEXT.commandLabel}</span>
			<pre className="dialog-command landing-command" tabIndex={0} aria-label={LANDING_TEXT.commandLabel}>{landingPullRequestCommand(landing, text.title, text.body)}</pre>
			{opening && <LandingSteps short steps={landing.steps.slice(-3)} />}
			{untested && <p className="crew-plan-problem">{LANDING_TEXT.notApprovable}</p>}
			<div className="dialog-buttons">
				<button type="button" className="button primary" disabled={opening || untested || text.title.trim() === ""} onClick={onApprove}>
					{opening ? LANDING_TEXT.opening : describeApproveButton(landing.landed.length)}
				</button>
			</div>
		</section>
	);
}

/** The pull request once open, and once merged the way to finish the branches it landed (issue 1552). `onFinish` is null until then. */
function Opened({ landing, title, onOpenLink, onFinish }: { landing: Landing; title: string; onOpenLink: (url: string) => void; onFinish: (() => void) | null }) {
	const { number, url } = landing.pullRequest!;
	return (
		<section className="orchestration-group crew-plan" aria-label={LANDING_TEXT.pullRequest}>
			<h3 className="orchestration-group-title">{onFinish ? describeMerged(number) : describePullRequestOpen(number)}</h3>
			<div className="crew-plan-row">
				<div className="crew-plan-row-head">
					<span className="crew-plan-title">{title}</span>
					<button type="button" className="text-button" onClick={() => onOpenLink(url)}>{LANDING_TEXT.openPullRequest}</button>
				</div>
				<p className="crew-plan-note">#{number} {"\u00b7"} {landing.branch} into {landingPullRequestBase(landing.main.ref).replace(/^origin\//, "")} {"\u00b7"} {describeBranches(landing.landed.length)}, one commit each</p>
			</div>
			<p className="crew-plan-note">{onFinish ? FINISH_MERGED_NOTE : LANDING_TEXT.mainUnchanged}</p>
			<LandingSteps short steps={landing.steps.slice(-3)} />
			{onFinish && (
				<div className="dialog-buttons">
					<button type="button" className="button primary" aria-haspopup="dialog" onClick={onFinish}>{FINISH_LABEL}{"\u2026"}</button>
				</div>
			)}
		</section>
	);
}

/** The words the pull request starts with, under what the person has typed. */
export function pullRequestText(landing: Landing, typed: Partial<PullRequestText>): PullRequestText {
	const written = landingPullRequestText(landing);
	return { title: typed.title ?? written.title, body: typed.body ?? written.body };
}

/** Approve (issue 1538): the tested stack and what was set aside, and the one approval. */
export function LandingApprove({ view, selection, onOpen, onOpenLink, onFinish, ...form }: FormProps & {
	view: LandingView;
	selection: Selection;
	onOpen: (branch: string) => void;
	onOpenLink: (url: string) => void;
	/** Opens Finish merged branches; null while the pull request is not merged. */
	onFinish: (() => void) | null;
}) {
	const { landing, text } = form;
	return (
		<div className="landing-columns">
			<LandingColumn label={LANDING_TEXT.stack}>
				{view === "cards"
					? <LandingGrid label={LANDING_TEXT.stack} summary={`${describeEnded(landing)}.`} squares={endedStates(landing)} selection={selection} />
					: <LandedList landing={landing} title={LANDING_TEXT.stack} selection={selection} />}
				<SetAsideGroup landing={landing} selection={selection} onOpen={onOpen} />
			</LandingColumn>
			<LandingColumn label={LANDING_TEXT.pullRequest}>
				{landing.phase === "opened" && landing.pullRequest !== null
					? <Opened landing={landing} title={text.title} onOpenLink={onOpenLink} onFinish={onFinish} />
					: <Form {...form} />}
			</LandingColumn>
		</div>
	);
}
