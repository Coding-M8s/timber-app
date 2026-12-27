import { describePlainCommand } from "./command-line";
import { isFields, openRecord } from "./timber-record";

/**
 * Reading the end of one failing check's log from `timber __app-pr log`,
 * version 1 of Timber's check log record (issue 1246; docs/ide-contract.md in
 * the Timber repository). Pure: see src/bun/check-log.ts.
 */
export const checkLogArguments = (url: string): string[] => ["__app-pr", "log", "--url", url, "--json"];
/** The command as the person reads it. */
export const checkLogCommand = (url: string): string => describePlainCommand(["timber", ...checkLogArguments(url)]);
const SUPPORTED_SCHEMA_VERSION = 1;

/**
 * The log in what one run printed, or null when there is none to send: Timber
 * found no log for the link, could not read it, is too old to have the
 * command, or answered about another link. The log is someone else's text,
 * and may hold secrets.
 */
export function readCheckLog(stdout: string, stderr: string, exitCode: number | null, url: string): string | null {
	const opened = openRecord(stdout, stderr, exitCode, checkLogCommand(url), SUPPORTED_SCHEMA_VERSION);
	if (!opened.ok || !isFields(opened.record)) return null;
	const { outcome, log, url: named } = opened.record;
	return exitCode === 0 && outcome === "found" && named === url && typeof log === "string" && log.trim() !== "" ? log : null;
}
