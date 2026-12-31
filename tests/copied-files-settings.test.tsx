import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { describeBotApproval } from "../src/mainview/bots-format";
import { CopiedFields, outcomeAfterRemoval } from "../src/mainview/components/settings/TimberSections";
import { createMockTimberConfig } from "../src/mainview/engine/mock-timber-config";
import { describeChoices, firstStepOf, stepOfField } from "../src/mainview/setup-wizard-format";
import {
	type CopiedDraft, COPIED_FILES_HINT, COPIED_HINT, COPIED_UNSET_LABEL, IDLE_OUTCOME, copiedDraft, copiedValue, draftsOf, groupChanged, machineDefault,
	messagesAfterRemoval, noCopiedFilesMessage, outcomeOfSave, valuesWith, valuesWithAll, withCopiedMode,
} from "../src/mainview/timber-settings-format";
import type { ListedBot } from "../src/shared/bots";
import type { TimberConfigScope, TimberValues } from "../src/shared/timber-config";

const REPOSITORY = "/work/timber";
const LIST = { enabled: true, files: [".env", "apps/*/.env.local"] };

describe("the Copy ignored files group's values", () => {
	test("reads as inherited, off, or on, keeping the list while off", () => {
		expect(copiedDraft(undefined)).toEqual({ mode: "inherit", files: [] });
		expect(copiedDraft(false)).toEqual({ mode: "off", files: [] });
		expect(copiedDraft(LIST)).toEqual({ mode: "set", files: LIST.files });
		expect(copiedDraft({ ...LIST, enabled: false })).toEqual({ mode: "off", files: LIST.files });
	});

	test("switching off and on again keeps the files", () => {
		const off = copiedValue({ ...copiedDraft(LIST), mode: "off" }, LIST);
		expect(off).toEqual({ enabled: false, files: LIST.files });
		expect(copiedValue({ ...copiedDraft(off), mode: "set" }, off)).toEqual(LIST);
	});

	test("off with nothing listed and no table is false, and an emptied table stays a table", () => {
		expect(copiedValue({ mode: "off", files: [] }, undefined)).toBe(false);
		expect(copiedValue({ mode: "off", files: [] }, false)).toBe(false);
		expect(copiedValue({ mode: "off", files: [] }, LIST)).toEqual({ enabled: false, files: [] });
	});

	test("inheriting removes the key with null, and leaves it out when the scope never had it", () => {
		expect(copiedValue({ mode: "inherit", files: [] }, LIST)).toBeNull();
		expect(copiedValue({ mode: "inherit", files: [] }, false)).toBeNull();
		expect("copy_ignored" in valuesWith("copied", copiedDraft(undefined), {})).toBe(false);
		expect("copy_ignored" in valuesWithAll(draftsOf({}), {})).toBe(false);
		expect(groupChanged("copied", copiedDraft(undefined), {})).toBe(false);
		expect(groupChanged("copied", { mode: "inherit", files: [] }, { copy_ignored: LIST })).toBe(true);
	});

	test("another group's save carries the table as read", () => {
		const values: TimberValues = { copy_ignored: LIST };
		expect(valuesWith("git", { base_branch: "main", remote: "", worktree_dir: "" }, values).copy_ignored).toEqual(LIST);
	});

	test("a repository turning copying on starts from the machine's list, which its own replaces whole", () => {
		const machine: TimberValues = { copy_ignored: LIST };
		const inherited: CopiedDraft = { mode: "inherit", files: [] };
		expect(withCopiedMode(inherited, "set", "repository", machine)).toEqual({ mode: "set", files: LIST.files });
		expect(withCopiedMode(inherited, "off", "repository", machine)).toEqual({ mode: "off", files: [] });
		expect(withCopiedMode({ mode: "off", files: ["own"] }, "set", "repository", machine)).toEqual({ mode: "set", files: ["own"] });
		expect(withCopiedMode(inherited, "set", "repository", null)).toEqual({ mode: "set", files: [] });
		expect(withCopiedMode(inherited, "set", "machine", null)).toEqual({ mode: "set", files: [] });
	});

	test("what a repository inherits says whether copying is on", () => {
		expect(machineDefault("copied", {})).toBe("Off");
		expect(machineDefault("copied", { copy_ignored: false })).toBe("Off");
		expect(machineDefault("copied", { copy_ignored: LIST })).toBe("On, 2 files");
		expect(machineDefault("copied", { copy_ignored: { enabled: false, files: [".env"] } })).toBe("Off, 1 file");
	});

	test("the wizard says the choice, and goes to the group's step for a refused row", () => {
		const text = (draft: CopiedDraft) => describeChoices({ ...draftsOf({}), copied: draft }, "repository").find(choice => choice.group === "copied")?.text;
		expect(text({ mode: "inherit", files: [] })).toBe("Machine default");
		expect(text({ mode: "set", files: [".env"] })).toBe("On, 1 file");
		expect(text({ mode: "off", files: [".env"] })).toBe("Off, 1 file kept");
		expect(text({ mode: "off", files: [] })).toBe("Off");
		expect(stepOfField("copy_ignored.files.0 is invalid")).toBe("copied");
		expect(firstStepOf([noCopiedFilesMessage("repository")])).toBe("review");
	});
});

describe("Timber's messages about copied files", () => {
	const failure = { command: "timber config apply", diagnostic: "No.", output: null };

	test("an older Timber's refusal says both ways on, in the scope's words", () => {
		const answer = { outcome: "invalid", invalidFields: ["copy_ignored is not supported"] as string[], failure } as const;
		expect(outcomeOfSave(answer, "machine")).toEqual({ state: "invalid", fields: [noCopiedFilesMessage("machine")], failure });
		expect(noCopiedFilesMessage("machine")).toBe(`This Timber cannot copy ignored files. Update Timber, or set Copy ignored files back to "${COPIED_UNSET_LABEL}", then save again.`);
		expect(noCopiedFilesMessage("repository")).toContain("\"Use the machine default\"");
	});

	test("removing a row drops its message and moves the later ones down", () => {
		const messages = ["copy_ignored.files.0 is invalid", "copy_ignored.files.2 is invalid", "base_branch is invalid"];
		expect(messagesAfterRemoval(messages, "copy_ignored.files", 1)).toEqual(["copy_ignored.files.0 is invalid", "copy_ignored.files.1 is invalid", "base_branch is invalid"]);
		expect(messagesAfterRemoval(messages, "copy_ignored.files", 2)).toEqual(["copy_ignored.files.0 is invalid", "base_branch is invalid"]);
		expect(messagesAfterRemoval(["hooks.post_create.1 is invalid"], "hooks.pre_delete", 0)).toEqual(["hooks.post_create.1 is invalid"]);
	});

	test("a refusal with no message left is put away, and other outcomes stay", () => {
		const refused = { state: "invalid", fields: ["copy_ignored.files.0 is invalid"], failure } as const;
		expect(outcomeAfterRemoval({ ...refused, fields: [...refused.fields] }, "copy_ignored.files", 0)).toEqual(IDLE_OUTCOME);
		expect(outcomeAfterRemoval({ state: "conflict", failure }, "copy_ignored.files", 0)).toEqual({ state: "conflict", failure });
	});
});

describe("the Copy ignored files fields", () => {
	const view = (draft: CopiedDraft, scope: TimberConfigScope, machine: TimberValues | null, messages: string[] = [], grouped = false) =>
		renderToStaticMarkup(<CopiedFields draft={draft} onChange={() => {}} scope={scope} machine={machine} messages={messages} grouped={grouped} />);

	test("say that only names are saved, about secrets, and about setup scripts, in every state", () => {
		expect(view({ mode: "inherit", files: [] }, "machine", null)).toContain(COPIED_HINT);
		expect(view({ mode: "inherit", files: [] }, "machine", null, [], true)).not.toContain(COPIED_HINT);
		expect(COPIED_HINT).toContain("Only file names are saved");
		expect(COPIED_HINT).toContain("use one or the other");
		expect(COPIED_HINT).toContain("its own copy of any secrets");
		expect(COPIED_HINT).toContain("setup script may already copy the same file");
	});

	test("say off where nothing is set, and keep the list on screen while off", () => {
		expect(view({ mode: "inherit", files: [] }, "machine", null)).toContain(COPIED_UNSET_LABEL);
		expect(view({ mode: "inherit", files: [] }, "repository", {})).toContain("Use the machine default: Off");
		expect(view({ mode: "inherit", files: [] }, "repository", null)).not.toContain("File or pattern");
		const off = view({ mode: "off", files: [".env"] }, "repository", null);
		expect(off).toContain("value=\".env\"");
		expect(off).toContain(COPIED_FILES_HINT);
	});

	test("show Timber's error on its row", () => {
		const markup = view({ mode: "set", files: [".env", "../key"] }, "machine", null, ["copy_ignored.files.1 is invalid"]);
		expect(markup.indexOf("Timber does not accept this value.")).toBeGreaterThan(markup.indexOf("value=\"../key\""));
		expect(markup.match(/aria-invalid="true"/g)).toHaveLength(1);
	});
});

describe("the mock Timber's copied files", () => {
	const engine = () => createMockTimberConfig(() => true);
	const read = async (mock: ReturnType<typeof engine>, scope: TimberConfigScope) => {
		const result = await mock.readTimberSettings({ scope, repository: scope === "machine" ? null : REPOSITORY });
		if (result.outcome !== "read") throw new Error("not read");
		return result.settings;
	};
	const save = async (mock: ReturnType<typeof engine>, scope: TimberConfigScope, copied: TimberValues["copy_ignored"] | "omitted") => {
		const settings = await read(mock, scope);
		const { copy_ignored: _read, ...values } = settings.values;
		return mock.saveTimberSettings({ scope, repository: scope === "machine" ? null : REPOSITORY, revision: settings.revision, values: copied === "omitted" ? values : { ...values, copy_ignored: copied }, editTracked: true });
	};

	test("a repository uses the machine defaults, replaces them, turns copying off, and goes back", async () => {
		const mock = engine();
		expect((await save(mock, "machine", LIST)).outcome).toBe("saved");
		expect((await read(mock, "repository")).effective.copy_ignored).toEqual(LIST);
		await save(mock, "repository", { enabled: true, files: ["own"] });
		expect((await read(mock, "repository")).effective.copy_ignored).toEqual({ enabled: true, files: ["own"] });
		await save(mock, "repository", false);
		expect((await read(mock, "repository")).effective.copy_ignored).toBeUndefined();
		expect((await save(mock, "repository", null)).outcome).toBe("saved");
		const back = await read(mock, "repository");
		expect("copy_ignored" in back.values).toBe(false);
		expect(back.effective.copy_ignored).toEqual(LIST);
	});

	test("a draft that leaves the key out keeps the saved table", async () => {
		const mock = engine();
		await save(mock, "repository", LIST);
		expect((await save(mock, "repository", "omitted")).outcome).toBe("saved");
		expect((await read(mock, "repository")).values.copy_ignored).toEqual(LIST);
	});

	test("refuses the entries Timber refuses, by row", async () => {
		const files = ["apps/*/.env.local", "dir/", " ", "/etc/passwd", "a\\b", "C:key", "a//b", "../x", "./x", ".GIT/config"];
		const answer = await save(engine(), "repository", { enabled: true, files });
		expect(answer.outcome === "invalid" && answer.invalidFields).toEqual([2, 3, 4, 5, 6, 7, 8, 9].map(index => `copy_ignored.files.${index} is invalid`));
	});

	test("an older Timber refuses a table and a removal, and saves nothing", async () => {
		const mock = engine();
		await save(mock, "repository", LIST);
		mock.setCopiedFilesUnsupported(true);
		for (const copied of [{ enabled: true, files: ["own"] }, false, null] satisfies TimberValues["copy_ignored"][]) {
			const answer = await save(mock, "repository", copied);
			expect(answer.outcome === "invalid" && answer.invalidFields).toEqual(["copy_ignored is not supported"]);
		}
		expect((await read(mock, "repository")).values.copy_ignored).toEqual(LIST);
		expect((await save(mock, "repository", "omitted")).outcome).toBe("saved");
	});
});

describe("a bot's approval", () => {
	test("says it covers the copied files, which Timber's digest includes", () => {
		expect(describeBotApproval({ name: "triage", settings: null } as ListedBot).covers).toContain("the list of copied ignored files while copying is on");
	});
});
