import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type IssueCreateRequest, type IssueCreateResult, hasIssueBody, hasIssueParts, isIssueCreateRequest, issueCreateArguments, issueCreateCommand, readIssueCreate } from "../shared/issue-create";
import type { TimberStatus } from "../shared/model";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/**
 * Timber stops each step after 30 seconds, and with no part asked the create
 * is the only step. The app waits longer, so Timber ends by itself and prints
 * its record rather than being stopped once the issue may exist.
 */
export const ISSUE_CREATE_TIMEOUT_MS = 45_000;

/**
 * With a part asked, Timber may look up the milestone, create the issue,
 * and run one update, each stopped after 30 seconds. The app waits past all
 * three. The window waits longer still (REQUEST_TIME_LIMITS in src/mainview/engine/desktop-requests.ts).
 */
export const ISSUE_CREATE_WITH_PARTS_TIMEOUT_MS = 120_000;

/** How long the app waits for one create. */
export const issueCreateTimeout = (request: IssueCreateRequest) => hasIssueParts(request) ? ISSUE_CREATE_WITH_PARTS_TIMEOUT_MS : ISSUE_CREATE_TIMEOUT_MS;

/** A create record is small. */
const RECORD_LIMIT_BYTES = 1024 * 1024;

export interface IssueCreatorOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	/** How long to wait for Timber. `issueCreateTimeout` of the request by default. */
	timeoutMs?: number;
	/** Where the body's folder is made. The system's temporary folder by default. */
	temporaryRoot?: string;
}

export interface IssueCreator {
	/** `timber __app-issue-create` in the repository's primary checkout. Writes the tracker. */
	create(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult>;
}

/**
 * Write the body to a file in a new folder only this user can open (mkdtemp
 * makes it with mode 0700, and the file is 0600), run `work` with its path,
 * and remove the folder after, whatever happens. A command line has size
 * limits and can be read by other users; a file has neither.
 */
async function withBodyFile<Result>(root: string, body: string, work: (path: string) => Promise<Result>): Promise<Result> {
	const folder = await mkdtemp(join(root, "timber-app-issue-"));
	try {
		const path = join(folder, "body.md");
		await writeFile(path, body, { flag: "wx", mode: 0o600 });
		return await work(path);
	} finally {
		await rm(folder, { recursive: true, force: true }).catch(() => {});
	}
}

/**
 * Make tracker issues only for a repository in the app's list, and only
 * while Timber is ready. Each call runs Timber at most once and never again
 * by itself: a create that was stopped may have made the issue. The body is
 * never logged.
 */
export function createIssueCreator(options: IssueCreatorOptions): IssueCreator {
	const { timber, isListed, environment = process.env, timeoutMs, temporaryRoot = tmpdir() } = options;
	return {
		async create(repository, request) {
			const failed = (reason: "refused" | "failed" | "stopped", message: string): IssueCreateResult => ({ outcome: "failed", reason, message });
			if (typeof repository !== "string" || repository === "" || !isIssueCreateRequest(request)) return failed("refused", "The request to make an issue is not complete. No issue was made.");
			const command = issueCreateCommand(request);
			const run = async (executable: string, bodyFile: string | null): Promise<IssueCreateResult> => {
				const output = await runTimberRecord({
					executable, arguments: issueCreateArguments(request, bodyFile), folder: repository, environment, timeoutMs: timeoutMs ?? issueCreateTimeout(request), limitBytes: RECORD_LIMIT_BYTES,
					command, where: `in ${repository}`, tooLong: "an issue create record holds.", reportStopped: true,
				});
				if (!output.ok) return output.stopped ? failed("stopped", `${output.message} The issue may have been made; look in the tracker before trying again.`) : failed("failed", output.message);
				return readIssueCreate(output.record, output.diagnostic, output.exitCode, command);
			};
			return withReadyTimber<IssueCreateResult>({
				timber, isListed, repository, couldNot: `make an issue in ${repository}`, fail: message => failed("failed", `${message} No issue was made.`),
				run: executable => hasIssueBody(request) ? withBodyFile(temporaryRoot, request.body, path => run(executable, path)) : run(executable, null),
			});
		},
	};
}
