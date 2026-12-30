import { describe, expect, test } from "bun:test";
import { PHONE_METHODS, isPhoneMethod } from "../src/shared/phone/methods";
import { parseRequest, parseServerMessage } from "../src/shared/phone/protocol";

const token = "A".repeat(43);

describe("the messages between the phone and the desktop", () => {
	test("a request is an id, a method, and its params", () => {
		expect(parseRequest(JSON.stringify({ id: 1, method: "listRepositories" }))).toEqual({ id: 1, method: "listRepositories", params: undefined });
		expect(parseRequest(JSON.stringify({ id: 7, method: "hello", params: { token, build: "b" } }))).toEqual({ id: 7, method: "hello", params: { token, build: "b" } });
	});

	test("anything else is not a request", () => {
		for (const text of ["", "not json", "[]", "null", JSON.stringify({ method: "hello" }), JSON.stringify({ id: "1", method: "hello" }), JSON.stringify({ id: 1 }), JSON.stringify({ id: 1, method: 3 })]) {
			expect(parseRequest(text)).toBeNull();
		}
	});

	test("the desktop answers with a result or an error, and sends events", () => {
		expect(parseServerMessage(JSON.stringify({ id: 1, result: [] }))).toEqual({ id: 1, result: [] });
		expect(parseServerMessage(JSON.stringify({ id: 2, error: "no" }))).toEqual({ id: 2, error: "no" });
		expect(parseServerMessage(JSON.stringify({ event: "changed", data: { a: 1 } }))).toEqual({ event: "changed", data: { a: 1 } });
		expect(parseServerMessage("{")).toBeNull();
		expect(parseServerMessage(JSON.stringify({ id: 2, error: 5 }))).toBeNull();
		expect(parseServerMessage(JSON.stringify({ id: 2 }))).toBeNull();
	});
});

describe("the allowlist", () => {
	test("holds hello, the reads, following and typing in a terminal (issue 450), the writes of issue 454, the new work of issue 455, the issue and branch reads and open of issue 821, the reads and Fetch now of issue 464, the pull request comments of issue 819, the file browser's reads (issue 822), the start sheet's read (issue 950), the folder list, add, and remove of issue 914, the chops of issue 916, where issues can move and moving one (issue 919), the sleeping sessions and waking one (issue 1164), and this phone's push (issue 460), whether a session hides what is typed (issue 1165), saying whether it shows a session (issue 826), seeing a session (issue 827), the files of issue 866, the code for its home-screen app (issue 860), the moves of issue 913, the arenas of issue 920, the bots and their switch (issue 917), dictation through the desktop (issue 829), and Dispatch and its queue (issue 1094), the orchestrator, its plan, and Pause (issue 1243), and the waiting messages (issue 1529), and only typing, those writes, a plan and its decisions, a clip's four calls, running a chop, moving an issue, waking a session, Fetch now, seeing a session, a bot's switch, Dispatch, Start now and Remove, setPush, newAppCode, the four upload calls, the moves, and keeping an arena's attempt write, as using a limit reset does (issue 1357)", () => {
		expect(Object.keys(PHONE_METHODS).sort()).toEqual([
			"addRepositoryFolder",
			"answerCrewQuestion",
			"answerShown",
			"answerTerminal",
			"applyDone",
			"changeDispatchQueue",
			"changeFollowUp",
			"clipPart",
			"closeTerminal",
			"commitStaged",
			"createIssue",
			"createPullRequest",
			"decideCrewPlan",
			"decideCrewTask",
			"decideReview",
			"discardFiles",
			"dismissRemovals",
			"dispatchIssues",
			"dropClip",
			"dropUpload",
			"fetchNow",
			"fetchStatuses",
			"fileSavePart",
			"finishClip",
			"finishFileSave",
			"finishOperation",
			"hello",
			"inspectArena",
			"listArenaModels",
			"listArenaTools",
			"listArenas",
			"listBranches",
			"listChops",
			"listHostFolders",
			"listIssuePeople",
			"listIssues",
			"listRepositories",
			"listRepositoryGroups",
			"listSessionStarts",
			"listSidebarTags",
			"listSleepingAgents",
			"listSleepingSessions",
			"listSleepingWorktrees",
			"listStartableAgents",
			"listTags",
			"listTerminals",
			"listWorkflows",
			"listWorktreeFiles",
			"listWorktreeFolder",
			"loadRepository",
			"moveRepositoryGroup",
			"newAppCode",
			"newWorktree",
			"openTerminal",
			"openWorktree",
			"pauseCrew",
			"pickArena",
			"placeRepository",
			"planWithOrchestrator",
			"previewDone",
			"readBotOverview",
			"readChangedFile",
			"readChopOptions",
			"readCommitFileDiff",
			"readCommitFiles",
			"readCommitHistory",
			"readCrewPlan",
			"readCrewQuestions",
			"readDispatchAgents",
			"readDispatches",
			"readFileChanges",
			"readFileDiff",
			"readFileStamp",
			"readFollowUps",
			"readHeadSubject",
			"readHiddenInput",
			"readImageFile",
			"readIssue",
			"readIssueAttempt",
			"readIssueDetails",
			"readIssueStatuses",
			"readIssueTrackers",
			"readMergedName",
			"readMoveSupport",
			"readOrchestrator",
			"readPermissions",
			"readPlanLimits",
			"readPullRequestComments",
			"readPullRequests",
			"readPullSetting",
			"readPush",
			"readRemovals",
			"readReview",
			"readReviewRound",
			"readReviewSend",
			"readReviewShot",
			"readSetupWait",
			"readShowIgnoredFiles",
			"readShowOrchestration",
			"readTerminal",
			"readWorktreeFile",
			"rebaseWorktree",
			"refreshPlanLimits",
			"removeRepository",
			"renameTerminal",
			"reorderRepositories",
			"reorderWorktrees",
			"resolveConflict",
			"reviewSeen",
			"runChop",
			"runSyncAction",
			"searchIssues",
			"searchWorktreeText",
			"seeTerminal", "sendProblemReport",
			"sendReviewDecisions",
			"sendUploads",
			"setBotEnabled",
			"setHeaderColor",
			"setPush",
			"setWorktreeTag",
			"speechStatus",
			"stageFiles",
			"startClip",
			"startFileSave",
			"startRemovals",
			"startUpload",
			"subscribeTerminal",
			"syncReview",
			"unstageFiles",
			"unsubscribeTerminal",
			"updateIssue",
			"uploadPart",
			"useUsageReset",
			"wakeSession",
			"watchWorktree",
			"writeTerminal",
		]);
		const writes = Object.entries(PHONE_METHODS).filter(([, method]) => method.writes).map(([name]) => name).sort();
		expect(writes).toEqual([
			"addRepositoryFolder",
			"answerCrewQuestion",
			"answerTerminal",
			"applyDone",
			"changeDispatchQueue",
			"changeFollowUp",
			"clipPart",
			"closeTerminal",
			"commitStaged",
			"createIssue",
			"createPullRequest",
			"decideCrewPlan",
			"decideCrewTask",
			"decideReview",
			"discardFiles",
			"dismissRemovals",
			"dispatchIssues",
			"dropClip",
			"dropUpload",
			"fetchNow",
			"fileSavePart",
			"finishClip",
			"finishFileSave",
			"finishOperation",
			"moveRepositoryGroup",
			"newAppCode",
			"newWorktree",
			"openTerminal",
			"openWorktree",
			"pauseCrew",
			"pickArena",
			"placeRepository",
			"planWithOrchestrator",
			"previewDone",
			"rebaseWorktree",
			"refreshPlanLimits",
			"removeRepository",
			"renameTerminal",
			"reorderRepositories",
			"reorderWorktrees",
			"resolveConflict",
			"reviewSeen",
			"runChop",
			"runSyncAction",
			"seeTerminal",
			"sendProblemReport",
			"sendReviewDecisions",
			"sendUploads",
			"setBotEnabled",
			"setHeaderColor",
			"setPush",
			"setWorktreeTag",
			"stageFiles",
			"startClip",
			"startFileSave",
			"startRemovals",
			"startUpload",
			"syncReview",
			"unstageFiles",
			"updateIssue",
			"uploadPart",
			"useUsageReset",
			"wakeSession",
			"writeTerminal",
		]);
	});

	test("Done, Discard, and a queue of removals, and only they, need the removal permission, and all write (issues 458 and 1346)", () => {
		const needing = Object.entries(PHONE_METHODS).filter(([, method]) => "permission" in method && method.permission === "removal");
		expect(needing.map(([name, method]) => [name, method.writes]).sort()).toEqual([["applyDone", true], ["discardFiles", true], ["previewDone", true], ["startRemovals", true]]);
	});

	test("nothing else is a phone method, not even what Object has", () => {
		expect(isPhoneMethod("listTerminals")).toBe(true);
		expect(isPhoneMethod("addRepository")).toBe(false);
		expect(isPhoneMethod("toString")).toBe(false);
		expect(isPhoneMethod("__proto__")).toBe(false);
	});
});
