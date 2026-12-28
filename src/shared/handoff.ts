import { isFields } from "./timber-record";
import { isWorkflowName } from "./workflows";

/**
 * A worktree that `timber new` or `timber open`, typed in one of the app's
 * terminals, handed to the app (Timber's docs/ide-contract.md, "Handing off
 * from app terminals"). Timber writes one record to the folder named by
 * `HANDOFF_VARIABLE`, in place of starting its agent in that terminal, and
 * the app opens the worktree's session. With `HANDOFF_SETUP_VARIABLE` set
 * too, Timber also leaves the worktree's setup scripts to the app ("Leaving
 * setup to the app"), and the app runs them in a Setup session there. Each
 * session is given a folder of its own, so the app knows which one a record
 * came from. Pure: the main process reads the file and hands its text here.
 */

/** Set in the app's terminals only, never for the Timber commands the app runs itself. */
export const HANDOFF_VARIABLE = "TIMBER_APP_HANDOFF";

/** Set to `1` beside `HANDOFF_VARIABLE`, and only there: the app runs the setup Timber skipped, in a session of its own. */
export const HANDOFF_SETUP_VARIABLE = "TIMBER_APP_HANDOFF_SETUP";

/** Every variable that ties a process to the app's handoff. None is passed on from the app's own environment. */
export const HANDOFF_VARIABLES = [HANDOFF_VARIABLE, HANDOFF_SETUP_VARIABLE] as const;

/** The most a record may hold. One is well under a kilobyte. */
export const HANDOFF_SIZE_LIMIT = 16 * 1024;

export interface WorktreeHandoff {
	/** The repository's primary checkout, as Timber reports it. */
	repository: string;
	/** The worktree's folder, as Timber reports it. */
	worktree: string;
	/**
	 * Whether Timber would have started its agent. The app picks which agent:
	 * the named workflow's own agent when Timber lists one for it, else the
	 * default agent (the one the repository names or the first saved one
	 * found).
	 */
	agent: boolean;
	/**
	 * The `--workflow` name Timber was given, with or without setup left to
	 * the app (Timber issue 338). Left out when there was none, when an older
	 * Timber wrote the record, and when the name is one Timber would refuse.
	 * Only a name: the workflow's agent command is always read from Timber.
	 */
	workflow?: string;
	/**
	 * Present only when Timber skipped the worktree's setup scripts for the
	 * app to run: `workflow` is the `--workflow` name Timber was given, or
	 * null. Left out when there is nothing to run, and when the record's
	 * `setup` cannot be read.
	 */
	setup?: { workflow: string | null };
	/**
	 * The session whose folder held the record (issue 1475). The app adds it,
	 * never from what the record says. Left out for a session that was given
	 * no folder of its own, such as one a session host from before kept.
	 */
	session?: string;
}

/** Whether a file in the folder is a finished record: Timber writes a dot-file and renames it. */
export function isHandoffName(name: string): boolean {
	return !name.startsWith(".") && name.endsWith(".json");
}

function isAbsolutePath(value: unknown): value is string {
	if (typeof value !== "string" || value === "" || value.includes("\0")) return false;
	return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\");
}

/**
 * The setup a record leaves to the app, or null: none, or a field that
 * cannot be read. Timber always writes `workflow`, as a name or null, so a
 * missing one or a name Timber would refuse means the field is not Timber's.
 */
function skippedSetup(value: unknown): { workflow: string | null } | null {
	if (!isFields(value) || value.skipped !== true || !("workflow" in value)) return null;
	const { workflow } = value;
	return workflow === null || isWorkflowName(workflow) ? { workflow } : null;
}

/** The handoff a record's text describes, or null for anything else: another version, a missing field, a relative path. A `setup` or `workflow` field that cannot be read is left out, and the rest is kept. */
export function parseHandoff(text: string): WorktreeHandoff | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isFields(value) || value.schemaVersion !== 1) return null;
	if (value.command !== "new" && value.command !== "open") return null;
	const { repository, worktree, agent } = value;
	if (!isFields(repository) || !isFields(worktree) || typeof agent !== "boolean") return null;
	if (!isAbsolutePath(repository.primaryWorktreeRoot) || !isAbsolutePath(worktree.path)) return null;
	const setup = skippedSetup(value.setup);
	const { workflow } = value;
	return { repository: repository.primaryWorktreeRoot, worktree: worktree.path, agent, ...(isWorkflowName(workflow) ? { workflow } : {}), ...(setup === null ? {} : { setup }) };
}
