import { Fragment } from "react";
import logo from "../../mainview/assets/logo.png";
import { type Mark, pullHeight, pullLabel } from "../phone-format";
import { PULL_TO_REFRESH } from "../use-pull";

export { logo };

/** What the connection is: to the desktop, to none, or the sample data of the demo. */
export type Status = "connected" | "not-connected" | "demo";

const STATUS_WORDS: Record<Status, string> = { connected: "Live", "not-connected": "Not connected", demo: "Demo" };

/**
 * The connection, as an 8px dot and a word: Live while changes come in as they happen (issue 452), Demo on the
 * sample data. Workspace, Worktree, and the diff show it; Welcome has none.
 */
export function ConnectionStatus({ status }: { status: Status }) {
	return (
		<span className="status" data-connection={status}>
			<span className={status === "connected" ? "dot on" : status === "demo" ? "dot demo" : "dot"} aria-hidden="true" />
			{STATUS_WORDS[status]}
		</span>
	);
}

export function Chevron({ back = false, size = 16 }: { back?: boolean; size?: number }) {
	return (
		<svg className={back ? undefined : "chevron"} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d={back ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
		</svg>
	);
}

export function AgentIcon() {
	return (
		<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--ahead)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
		</svg>
	);
}

export function ShellIcon() {
	return (
		<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-2)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M4 17l6-5-6-5M12 19h8" />
		</svg>
	);
}

/** The strip above a pulled list: it grows with the pull and says what releasing does. */
export function PullStrip({ refreshing, pull }: { refreshing: boolean; pull: number }) {
	return (
		<div className="pull" style={{ height: pullHeight(refreshing, pull) }} aria-live="polite">
			{pullLabel(refreshing, pull, PULL_TO_REFRESH)}
		</div>
	);
}

/** Marks after a title: a dot, then each mark, one space apart. Nothing when there are none. */
export function Marks({ marks }: { marks: Mark[] }) {
	if (marks.length === 0) return null;
	return <>{marks.map((mark, index) => <Fragment key={mark.className}>{index === 0 ? " · " : " "}<span className={mark.className}>{mark.text}</span></Fragment>)}</>;
}
