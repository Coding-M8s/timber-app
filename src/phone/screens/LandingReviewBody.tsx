import { type Landing, landingPullRequestBase, landingPullRequestCommand } from "../../shared/landing";
import type { LandingView } from "../../shared/preferences";
import { LandingGroup, type Selection } from "../../mainview/components/LandingBits";
import { PullRequestFields, type PullRequestText } from "../../mainview/components/LandingApprove";
import { LandedList, SetAsideGroup } from "../../mainview/components/LandingLists";
import { LandingSteps } from "../../mainview/components/LandingRun";
import { LANDING_TEXT, describeBranches } from "../../mainview/landing-format";
import { OPEN_IN_BROWSER } from "../../mainview/pull-request-tab-format";
import { LANDING_PHONE_TEXT } from "../landing";
import { resolvedFiles } from "../../mainview/landing-states";
import { EndedSquares } from "./LandingSquares";
import { Chevron } from "./parts";

interface Stack {
	landing: Landing;
	view: LandingView;
	selection: Selection;
	onOpen: (branch: string) => void;
}

/** The tested branches: the window's own list, or the one grid of Cards. */
function Branches({ landing, view, selection, title }: Omit<Stack, "onOpen"> & { title: string }) {
	return view === "cards"
		? <EndedSquares landing={landing} label={title} selection={selection} />
		: <LandedList landing={landing} title={title} selection={selection} />;
}

/** Review on the phone (issue 1549): what was set aside, what landed, and each file the merge decided. */
export function LandingReviewBody({ landing, view, selection, onOpen, onConflict }: Stack & { onConflict: (branch: string, path: string) => void }) {
	const files = resolvedFiles(landing);
	return (
		<>
			<SetAsideGroup landing={landing} selection={selection} onOpen={onOpen} />
			<Branches landing={landing} view={view} selection={selection} title={LANDING_TEXT.landed} />
			<LandingGroup title={LANDING_TEXT.resolved} count={files.length === 0 ? undefined : files.length}>
				{files.length === 0
					? <p className="crew-plan-note">{LANDING_TEXT.noneResolved}</p>
					: (
						<ul className="landing-resolved">
							{files.map(({ branch, file }) => (
								<li key={`${branch} ${file.path}`}>
									<button type="button" data-resolved={file.path} onClick={() => onConflict(branch, file.path)}>
										<span>
											<code>{file.path}</code>
											{file.rules.map(rule => <span key={rule}>{rule}</span>)}
										</span>
										<Chevron />
									</button>
								</li>
							))}
						</ul>
					)}
			</LandingGroup>
		</>
	);
}

/** Approve on the phone (issue 1549): the pull request as it will be made, the command, and the tested stack. */
export function LandingApproveBody({ landing, view, selection, onOpen, text, onType }: Stack & { text: PullRequestText; onType: (change: Partial<PullRequestText>) => void }) {
	const opening = landing.phase === "opening";
	return (
		<>
			<PullRequestFields text={text} disabled={opening} rows={8} onType={onType} />
			<div className="field">
				<span className="field-label">{LANDING_PHONE_TEXT.runsOnDesktop}</span>
				<pre className="landing-phone-command" tabIndex={0} aria-label={LANDING_PHONE_TEXT.runsOnDesktop}>{landingPullRequestCommand(landing, text.title, text.body)}</pre>
			</div>
			{opening && <LandingSteps short steps={landing.steps.slice(-3)} />}
			{landing.check === "" && <p className="crew-plan-problem">{LANDING_TEXT.notApprovable}</p>}
			<Branches landing={landing} view={view} selection={selection} title={LANDING_TEXT.stack} />
			<SetAsideGroup landing={landing} selection={selection} onOpen={onOpen} />
		</>
	);
}

/** The opened pull request. */
export function LandingOpenedBody({ landing, view, selection, onOpen, title }: Stack & { title: string }) {
	const { number, url } = landing.pullRequest!;
	const base = landingPullRequestBase(landing.main.ref).replace(/^origin\//, "");
	return (
		<>
			<section className="landing-opened" aria-label={LANDING_TEXT.pullRequest}>
				<h2>{title}</h2>
				<p><strong>{LANDING_TEXT.open}</strong> <span>#{number}</span> <span>into {base}</span></p>
				<a className="button-second" href={url} target="_blank" rel="noopener noreferrer">{OPEN_IN_BROWSER}</a>
				<p className="crew-plan-note">{landing.branch} into {base}, {describeBranches(landing.landed.length)}, one commit each. {LANDING_TEXT.mainUnchanged}</p>
			</section>
			<LandingSteps short steps={landing.steps.slice(-3)} />
			<Branches landing={landing} view={view} selection={selection} title={LANDING_TEXT.stack} />
			<SetAsideGroup landing={landing} selection={selection} onOpen={onOpen} />
		</>
	);
}
