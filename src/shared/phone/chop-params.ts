import type { ChopsRequest, RunChopRequest } from "../chops";
import { CHOP_KINDS, CHOP_TEXT_LIMIT, type ChopKind } from "../chops";
import { MAX_NAME_LENGTH, PHONE_COLS, PHONE_ROWS, asRecord, limited, only, path } from "./action-params";
import { isRecord, text } from "./changes-params";

/**
 * Reads what a phone sent for the calls of issue 916: a repository's chops,
 * and running one. Each must be exactly the request below; a key that is not
 * named is refused. Pure; a bad shape throws an Error, which the bridge
 * answers as an error without calling the handler.
 */

/** A repository's chops. Throws when it is not exactly that. */
export function readChopsParams(params: unknown): ChopsRequest {
	const record = asRecord(params, "chops");
	only(record, ["repository"], "chops");
	return { repository: path(record, "repository") };
}

function readShown(value: unknown): NonNullable<RunChopRequest["shown"]> {
	if (!isRecord(value)) throw new Error("A phone runs a chop only as it showed it (shown).");
	only(value, ["kind", "text", "agent", "newAgent"], "a shown chop");
	const { kind, agent } = value;
	if (typeof kind !== "string" || !(CHOP_KINDS as readonly string[]).includes(kind)) throw new Error("The request needs kind as command or prompt.");
	const shown = text(value, "text");
	if (shown.trim() === "" || shown.length > CHOP_TEXT_LIMIT) throw new Error(`The request needs text of 1 to ${CHOP_TEXT_LIMIT} characters.`);
	if (agent !== null && typeof agent !== "string") throw new Error("The request needs agent as text, or null.");
	return {
		kind: kind as ChopKind, text: shown, agent: agent === null ? null : limited(value, "agent", MAX_NAME_LENGTH),
		...(Object.hasOwn(value, "newAgent") ? { newAgent: limited(value, "newAgent", MAX_NAME_LENGTH) } : {}),
	};
}

/**
 * Running a chop as the phone showed it: always with `shown`, never with an
 * edited text or a bare approval, at the size a phone starts a terminal, and
 * for a prompt perhaps the running session it goes to.
 */
export function readRunChopParams(params: unknown): RunChopRequest {
	const record = asRecord(params, "a chop");
	only(record, ["repository", "worktree", "chop", "cols", "rows", "shown", "session"], "a chop");
	if (record.cols !== PHONE_COLS || record.rows !== PHONE_ROWS) throw new Error(`A phone starts a terminal at ${PHONE_COLS} by ${PHONE_ROWS}.`);
	const request: RunChopRequest = {
		repository: path(record, "repository"), worktree: path(record, "worktree"), chop: limited(record, "chop", MAX_NAME_LENGTH),
		cols: PHONE_COLS, rows: PHONE_ROWS, shown: readShown(record.shown),
	};
	if (Object.hasOwn(record, "session")) request.session = limited(record, "session", MAX_NAME_LENGTH);
	return request;
}
