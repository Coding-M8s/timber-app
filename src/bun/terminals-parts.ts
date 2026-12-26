/**
 * The pure decisions of opening a terminal session (see `open` in
 * ./terminals.ts) that only the main process makes: which text a prompt chop
 * is, and when a waiting prompt is looked at again. Which requests are turned
 * down and what gets launched the mock engine decides alike, so they are in
 * ../shared/session-start-rules.ts and ../shared/session-launch.ts. Nothing
 * here starts, reads, or waits for anything.
 */
import type { DeliveredText } from "../shared/agent-prompt";
import type { ChopInput } from "../shared/open-request";

/** Which text a prompt chop is, for the words when it is not sent. */
export function deliveredTextOf(chop: Extract<ChopInput, { kind: "prompt" }>): DeliveredText {
	if (chop.orchestrator === true) return "orchestrator";
	if (chop.brief === true) return "brief";
	return chop.review === true ? "review" : "prompt";
}

/**
 * How long until a waiting prompt is looked at again: at the deadline, or
 * sooner for an agent that never probed, once it may have gone quiet or been
 * on long enough.
 */
export function nextPromptWait(options: { left: number; waitsForReport: boolean; pasteOn: boolean; quietWait: number; busyWait: number }): number {
	const waits = options.waitsForReport || !options.pasteOn ? [] : [options.quietWait, options.busyWait].filter(wait => wait > 0);
	return Math.min(options.left, ...waits);
}
