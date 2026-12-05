import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TrackingDraft, TIMBER_EDITOR_DESCRIPTION, TIMBER_SCOPE_TEXT, jiraValue, machineDefault, scriptsDraft, scriptsValue, trackingDraft } from "../src/mainview/timber-settings-format";

const tracking = (change: Partial<TrackingDraft> = {}): TrackingDraft => ({ ...trackingDraft({}), ...change });

describe("scriptsDraft", () => {
	test("an absent table inherits and a false one is off, with nothing listed", () => {
		expect(scriptsDraft(undefined)).toEqual({ mode: "inherit", setup: [], preDone: [], preDoneSet: false });
		expect(scriptsDraft(false)).toEqual({ mode: "off", setup: [], preDone: [], preDoneSet: false });
	});

	test("a set table lists its scripts, and says whether it set pre_delete", () => {
		expect(scriptsDraft({ post_create: ["a"] } as never)).toEqual({ mode: "set", setup: ["a"], preDone: [], preDoneSet: false });
		expect(scriptsDraft({ post_create: [], pre_delete: [] } as never)).toEqual({ mode: "set", setup: [], preDone: [], preDoneSet: true });
		expect(scriptsDraft({ post_create: [], pre_delete: ["b"] } as never).preDone).toEqual(["b"]);
	});
});

describe("trackingDraft", () => {
	test("with nothing read, Jira inherits and every field is blank", () => {
		const draft = trackingDraft({});
		expect(draft.jiraMode).toBe("inherit");
		expect([draft.tracker, draft.githubProject, draft.githubMilestone, draft.linearTeam, draft.jiraEmail, draft.linearKey]).toEqual(["", "", "", "", "", ""]);
	});

	test("reads Jira off or set, and the GitHub and Linear scopes", () => {
		expect(trackingDraft({ jira: false }).jiraMode).toBe("off");
		expect(trackingDraft({ jira: { site_url: "https://x" } as never }).jiraMode).toBe("set");
		const draft = trackingDraft({ default_tracker: "github", github: { project: "P", milestone: "M" }, linear: { team: "T" } } as never);
		expect([draft.tracker, draft.githubProject, draft.githubMilestone, draft.linearTeam]).toEqual(["github", "P", "M", "T"]);
		expect(trackingDraft({ github: {}, linear: {} } as never).githubProject).toBe("");
	});
});

describe("scriptsValue", () => {
	test("draws pre_delete only when a script is listed or the file set it", () => {
		expect(scriptsValue({ mode: "set", setup: ["a"], preDone: [], preDoneSet: false }, undefined)).toEqual({ post_create: ["a"] });
		expect(scriptsValue({ mode: "set", setup: [], preDone: [], preDoneSet: true }, undefined)).toEqual({ post_create: [], pre_delete: [] });
		expect(scriptsValue({ mode: "set", setup: [], preDone: ["b"], preDoneSet: false }, undefined)).toEqual({ post_create: [], pre_delete: ["b"] });
	});

	test("inherits or turns off as the mode says", () => {
		expect(scriptsValue({ mode: "inherit", setup: ["a"], preDone: [], preDoneSet: false }, { post_create: [] })).toBeUndefined();
		expect(scriptsValue({ mode: "off", setup: [], preDone: [], preDoneSet: false }, undefined)).toBe(false);
	});
});

describe("jiraValue", () => {
	test("draws only the chosen sprint source, and leaves blank fields out", () => {
		expect(jiraValue(tracking({ jiraMode: "set", siteUrl: "https://x", sprintSource: "board", board: " 12 ", sprintJql: "sprint" }), undefined)).toEqual({ site_url: "https://x", board: 12 });
		expect(jiraValue(tracking({ jiraMode: "set", siteUrl: "https://x", sprintSource: "jql", board: "12", sprintJql: " sprint ", cloudId: "c", jiraProject: "P" }), undefined))
			.toEqual({ site_url: "https://x", cloud_id: "c", sprint_jql: "sprint", project: "P" });
	});

	test("keeps keys it does not draw, and inherits or turns off as the mode says", () => {
		expect(jiraValue(tracking({ jiraMode: "set", siteUrl: "s" }), { other: 1, board: 3 })).toEqual({ other: 1, site_url: "s" });
		expect(jiraValue(tracking({ jiraMode: "inherit" }), { site_url: "s" })).toBeUndefined();
		expect(jiraValue(tracking({ jiraMode: "off" }), undefined)).toBe(false);
	});
});

describe("machineDefault", () => {
	test("the machine's editor and agent, off, or nothing set", () => {
		expect(machineDefault("editor", { editor: { command: "code", args: ["--new"], enabled: true } })).toBe("code --new (opens by itself)");
		expect(machineDefault("agent", { agent: { command: "claude", args: [], enabled: false } })).toBe("claude (not started by itself)");
		expect(machineDefault("editor", { editor: false })).toBe("Off");
		expect(machineDefault("agent", {})).toBeNull();
	});

	test("the machine's scripts, counted, or off, or nothing set", () => {
		expect(machineDefault("scripts", { hooks: { post_create: ["a"], pre_delete: ["b", "c"] } })).toBe("1 setup script, 2 pre-done scripts");
		expect(machineDefault("scripts", { hooks: { post_create: [] } })).toBe("0 setup scripts, 0 pre-done scripts");
		expect(machineDefault("scripts", { hooks: false })).toBe("Off");
		expect(machineDefault("scripts", {})).toBeNull();
	});

	test("git and tracking have no machine default", () => {
		expect(machineDefault("git", {})).toBeNull();
		expect(machineDefault("tracking", {})).toBeNull();
	});
});

describe("the words of Settings, Machine and Repository (issue 603)", () => {
	test("each group saving on its own is said once, as the File group's line, not in either page's description", () => {
		expect(TIMBER_SCOPE_TEXT.file).toContain("Each group below saves on its own.");
		for (const description of [TIMBER_SCOPE_TEXT.machine, TIMBER_SCOPE_TEXT.repository]) expect(description).not.toContain("saves on its own");
		expect(TIMBER_SCOPE_TEXT.repository).toContain(".timber.toml");
	});

	test("Editor keeps its description; Coding assistant has no line; every line is one or two sentences", () => {
		expect(TIMBER_SCOPE_TEXT.groups.editor).toBe(TIMBER_EDITOR_DESCRIPTION);
		expect(Object.keys(TIMBER_SCOPE_TEXT.groups)).not.toContain("agent");
		for (const line of Object.values(TIMBER_SCOPE_TEXT.groups)) expect(line.split(/\. /).length).toBeLessThanOrEqual(2);
	});

	test("the stylesheet no longer has the old Timber group headings, head, or workflow rows", () => {
		const styles = readFileSync(join(import.meta.dir, "..", "src/mainview/styles.css"), "utf8");
		for (const gone of [".timber-block-title", ".timber-subtitle", ".timber-head", ".workflow-row", ".workflow-list", ".timber-group .dialog-fields"]) expect(styles).not.toContain(gone);
	});
});
