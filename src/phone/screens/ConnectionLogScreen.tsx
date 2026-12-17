import { useEffect, useRef, useState } from "react";
import type { BrowserClipboard } from "../clipboard";
import { type LogEvent, type LogLine, REASONS, logText, reasonText, routeText } from "../connection-log";
import { useBackCloses } from "../use-back-closes";
import { useConnectionLogView } from "../use-connection-log";
import { useKeepPlace } from "../use-keep-place";
import { Chevron } from "./parts";
import { CopyByHand } from "./SelectionBar";

const EVENT_WORDS: Record<LogEvent, string> = { connect: "Connected", lost: "Lost", refused: "Refused", revoked: "Revoked", retry: "Retry" };

/** How long Copy says "Copied". */
const COPIED_MS = 2000;

/** A line's time, in the phone's own way and zone. */
const shownTime = (at: number): string => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export interface ConnectionLogScreenProps {
	/** Oldest first. */
	lines: readonly LogLine[];
	/** The page's build, for the bug report. */
	build: string;
	/** The page's `location.protocol`, which says how it reaches the desktop. */
	protocol: string;
	clipboard: BrowserClipboard;
	onClose: () => void;
}

/** The connection log (issue 824), over the screen it was opened from: the newest line first, and Copy for a bug report. */
export function ConnectionLogScreen({ lines, build, protocol, clipboard, onClose }: ConnectionLogScreenProps) {
	const scroller = useRef<HTMLDivElement>(null);
	useKeepPlace(scroller);
	useBackCloses(true, () => {
		onClose();
		return true;
	});
	const [copied, setCopied] = useState(false);
	/** The text to copy by hand, when the browser does not let the page copy. */
	const [byHand, setByHand] = useState<string | null>(null);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);
	const copy = () => {
		const text = logText(lines, { build, protocol });
		// Called inside the tap, with nothing awaited before it.
		void clipboard.copy(text).then(done => (done ? setCopied(true) : setByHand(text)));
	};
	return (
		<div className="screen connection-log" data-screen="connection-log" role="dialog" aria-modal="true" aria-label="Connection log">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={onClose}>
					<Chevron back size={20} />
				</button>
				<h1>Connection log</h1>
				<button type="button" className="button-small log-copy" data-action="copy-log" disabled={lines.length === 0} onClick={copy}>
					<span role="status">{copied ? "Copied" : "Copy"}</span>
				</button>
			</header>
			<div ref={scroller} className="scroller log-lines">
				<p className="note">{routeText(protocol)}. Kept on this phone only, without keys or pairing codes.</p>
				{lines.length === 0 ? <p className="empty">Nothing has happened yet.</p> : (
					<ol className="log-list">
						{lines.toReversed().map(line => <Line key={`${line.at} ${line.reason}`} line={line} />)}
					</ol>
				)}
			</div>
			{byHand !== null && <CopyByHand text={byHand} label="Connection log" onClose={() => setByHand(null)} />}
		</div>
	);
}

function Line({ line }: { line: LogLine }) {
	const { event } = REASONS[line.reason];
	return (
		<li className="log-line" data-event={event} data-reason={line.reason}>
			<div className="log-line-head">
				<strong>{EVENT_WORDS[event]}</strong>
				<time dateTime={new Date(line.at).toISOString()}>{shownTime(line.at)}</time>
			</div>
			<p>{reasonText(line)}</p>
			{line.times > 1 && <p>{line.times} times, last {shownTime(line.until)}</p>}
		</li>
	);
}

/** Opens the log from Welcome and Confirm, which have no connection label and are where a refused or removed phone ends up. Nothing while the log is empty. */
export function ConnectionLogButton() {
	const view = useConnectionLogView();
	if (view === null || view.lines.length === 0) return null;
	return <button type="button" className="text-button log-open" data-open="connection-log" aria-haspopup="dialog" onClick={view.open}>Connection log</button>;
}
