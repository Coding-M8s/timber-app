import { cleanSessionName } from "../terminal";
import { asRecord, only } from "./action-params";

/** A phone using one of an account's free resets: the request of `Engine.useUsageReset`. */
export interface UsageResetRequest {
	name: string;
	attempt: string;
}

/** The request of `Engine.refreshPlanLimits`: every account, or the one named. */
export interface UsageRefreshRequest {
	name?: string;
}

/** A name in the form a saved row's has. */
const isName = (name: unknown): name is string => typeof name === "string" && cleanSessionName(name) === name;

/** The id a page makes for one press, in the form Codex asks of an idempotency key. */
const ATTEMPT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Reads what a phone sent to use a reset (issue 1357): exactly the name of a saved agent, as the sheet shows it, and
 * the press's id. Never a command, a credit, or a key of the vendor's. Pure; a bad shape throws an Error, which the
 * bridge answers as an error.
 */
export function readUsageResetParams(params: unknown): UsageResetRequest {
	const record = asRecord(params, "a limit reset");
	only(record, ["name", "attempt"], "a limit reset");
	const { name, attempt } = record;
	if (!isName(name)) throw new Error("The request needs name as an agent's name.");
	if (typeof attempt !== "string" || !ATTEMPT.test(attempt)) throw new Error("The request needs attempt as the id of this press.");
	return { name, attempt };
}

/** Reads what a phone sent to read the limits anew (issue 1357): nothing, or the name of one account. Pure, as above. */
export function readUsageRefreshParams(params: unknown): UsageRefreshRequest {
	const record = asRecord(params, "a limits refresh");
	only(record, ["name"], "a limits refresh");
	const { name } = record;
	if (name === undefined) return {};
	if (!isName(name)) throw new Error("The request needs name as an agent's name.");
	return { name };
}
