import type { TimberFailure } from "./model";
import { type Fields, isFields, isTextOrNull } from "./timber-ls";
import { type TimberRun, failureOf } from "./timber-result";

/**
 * Reading the record of `timber rebase` and `timber merge`, which bring a
 * branch up to date with its base and report it the same way (docs/ide-contract.md
 * in the Timber repository): a `rebase` or `merge` object with the same fields
 * and results. Pure. The words of each command are in ./timber-rebase.ts and
 * ./timber-merge.ts.
 */

/** The commands whose record this reads. */
export type BaseUpdateCommand = "rebase" | "merge";

/**
 * How one of them ended. `Done` is the command's word for having done it.
 * `base` is the canonical ref Timber used, `refs/remotes/<remote>/<branch>` or
 * `refs/heads/<branch>`, or the full hash of a commit base.
 */
export type BaseUpdateResult<Done extends string> =
	/** The base was applied to the branch. */
	| { outcome: Done; base: string | null; baseCommit: string | null; originalTip: string | null; baseSaved: boolean }
	/** The branch already contained `base`, so nothing changed. */
	| { outcome: "up-to-date"; base: string | null; baseCommit: string | null; baseSaved: boolean }
	/** Git paused on these files, and Timber left it as Git left it. */
	| { outcome: "conflicts"; base: string | null; baseCommit: string | null; originalTip: string | null; baseSaved: boolean; conflicts: string[]; failure: TimberFailure }
	/** Timber refused to start, and changed nothing. */
	| { outcome: "refused"; failure: TimberFailure }
	/** It failed. `ran` is false only when the app refused before it ran anything. A failure that ran can have changed the branch. */
	| { outcome: "failed"; ran: boolean; failure: TimberFailure };

interface BaseUpdateFields {
	result: string;
	base: string | null;
	baseCommit: string | null;
	originalTip: string | null;
	conflicts: string[];
	baseSaved: boolean;
}

/** The `rebase` or `merge` object of a record, or why it cannot be used. */
function readFields(value: unknown, command: BaseUpdateCommand, done: string): BaseUpdateFields | string {
	if (!isFields(value)) return `it has no ${command} object`;
	const { result, base, baseCommit, originalTip, conflicts, baseSaved } = value as Fields;
	if (typeof result !== "string" || ![done, "up-to-date", "conflicts", "refused", "failed"].includes(result)) return `its ${command} result is not one this app knows`;
	if (!isTextOrNull(base) || !isTextOrNull(baseCommit) || !isTextOrNull(originalTip)) return "its base or commits are not text";
	if (!Array.isArray(conflicts) || !conflicts.every((path): path is string => typeof path === "string")) return "its conflicts are not a list of paths";
	if (typeof baseSaved !== "boolean") return "it does not say whether the base was saved";
	return { result, base, baseCommit, originalTip, conflicts, baseSaved };
}

/**
 * What one run of `timber <command> --result-file` came to. `worktreePath` is
 * the registered path it was asked for: a record about another worktree is not
 * used. A record counts only when its object is complete and goes with
 * Timber's outcome and exit code. Anything else is a failure that ran, because
 * what the command did is then unknown. What Timber printed is passed on for
 * the details area and never read here.
 */
export function readBaseUpdateResult<Done extends string>(run: TimberRun, worktreePath: string, command: BaseUpdateCommand, done: Done): BaseUpdateResult<Done> {
	const { result } = run;
	const asFailure = (diagnostic: string): BaseUpdateResult<Done> => ({ outcome: "failed", ran: true, failure: { command: run.command, diagnostic, output: run.output } });
	if (result.outcome === "failed" && result.record === null) {
		return { outcome: "failed", ran: true, failure: failureOf(run)! };
	}
	const { record } = result;
	// A checked record has an integer exit code, equal to the one the process really had.
	const unreadable = (detail: string) => {
		const exitCode = record?.fields.exitCode as number | undefined;
		const exited = exitCode === undefined ? "ended" : `exited with code ${exitCode}`;
		return asFailure(`timber ${command} ${exited} and left a result this app cannot read (${detail}), so what it did is unknown. The details below show what it printed.`);
	};
	if (record === null) return unreadable("there is no record");
	if (result.outcome === "cancelled") return unreadable(`it says it was cancelled, which a ${command} never is`);

	if (record.worktree !== null && record.worktree.path !== worktreePath) {
		return asFailure(`Timber answered with a result for ${record.worktree.path}, not for ${worktreePath}. It was not used, so what the ${command} did is unknown. Check the worktree before trying again.`);
	}
	const fields = readFields(record.fields[command], command, done);
	if (typeof fields === "string") return unreadable(fields);

	const { result: kind } = fields;
	const succeeded = result.outcome === "succeeded";
	if ((kind === done || kind === "up-to-date") !== succeeded) return unreadable(`its result "${kind}" does not go with its outcome "${result.outcome}"`);
	if ((kind === "conflicts") !== (fields.conflicts.length > 0)) {
		return unreadable(kind === "conflicts" ? "it reports conflicts but lists no file" : `it lists conflicted files for a result of "${kind}"`);
	}

	const failure = succeeded ? null : failureOf(run)!;
	const { base, baseCommit, originalTip, baseSaved, conflicts } = fields;
	switch (kind) {
		case "up-to-date":
			return { outcome: "up-to-date", base, baseCommit, baseSaved };
		case "conflicts":
			return { outcome: "conflicts", base, baseCommit, originalTip, baseSaved, conflicts, failure: failure! };
		case "refused":
			return { outcome: "refused", failure: failure! };
		case "failed":
			return { outcome: "failed", ran: true, failure: failure! };
		default:
			return { outcome: done, base, baseCommit, originalTip, baseSaved };
	}
}
