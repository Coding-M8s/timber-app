import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HandoffForm, HandoffMessage, HandoffSelect, RebaseConflictsGroups, REBASE_CONFLICTS_TEXT } from "../src/mainview/components/settings/RebaseConflictsGroup";
import { StoreProvider } from "../src/mainview/store/react";
import { createMockEngine, sampleMergedRepository, sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { handoffFieldOf, withResolveHandoff } from "../src/mainview/timber-settings-format";
import type { TimberSettingsSnapshot, TimberValues } from "../src/shared/timber-config";

/** Settings, Agents' Rebase conflicts (issue 779): Timber's [agent].resolve_handoff, for the machine and one repository. */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const STOREFRONT = "/work/storefront";

async function started() {
	const engine = createMockEngine([...structuredClone(sampleRepositories), structuredClone(sampleMergedRepository)], sampleTimberStatuses.ready);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

describe("the handoff field", () => {
	const agent = { command: "claude", args: ["--x"], enabled: true };

	test("a scope with its own [agent] can set it, offering Not set and each handoff Timber knows", () => {
		const field = handoffFieldOf("machine", { agent: { ...agent, resolve_handoff: "codex" } } as TimberValues, {});
		expect(field.off).toBeNull();
		expect(field.value).toBe("codex");
		expect(field.choices.map(choice => choice.label)).toEqual(["Not set", "Claude", "Codex", "Cursor", "Wrapper"]);
	});

	test("a handoff this app does not know is offered as saved, so saving never drops it unasked", () => {
		const field = handoffFieldOf("machine", { agent: { ...agent, resolve_handoff: "future" } } as TimberValues, {});
		expect(field.value).toBe("future");
		expect(field.choices.at(-1)).toEqual({ value: "future", label: "future (as saved)" });
	});

	test("with no [agent] of its own the field is off, with why", () => {
		expect(handoffFieldOf("machine", {}, {}).off).toContain("Settings, Machine, Coding assistant");
		expect(handoffFieldOf("machine", { agent: false }, {}).off).toContain("turned off on this machine");
		expect(handoffFieldOf("repository", { agent: false }, {}).off).toContain("turned off for this repository");
		const inherited = handoffFieldOf("repository", {}, { agent: { ...agent, resolve_handoff: "claude" } } as TimberValues);
		expect(inherited).toMatchObject({ value: "claude", off: expect.stringContaining("machine's coding assistant, with its handoff: Claude") });
	});

	test("saving changes only resolve_handoff, and Not set leaves it out", () => {
		const values = { base_branch: "main", agent: { ...agent, wait_for_setup: true, resolve_handoff: "codex" } } as TimberValues;
		expect(withResolveHandoff(values, "cursor")).toEqual({ base_branch: "main", agent: { ...agent, wait_for_setup: true, resolve_handoff: "cursor" } } as TimberValues);
		expect(withResolveHandoff(values, "")).toEqual({ base_branch: "main", agent: { ...agent, wait_for_setup: true } } as TimberValues);
		expect(values.agent).toMatchObject({ resolve_handoff: "codex" });
	});

	test("a handoff saved through Timber reads back, and every other key is kept", async () => {
		const { store } = await started();
		const read = await store.readTimberSettings({ scope: "repository", repository: STOREFRONT });
		if (read.outcome !== "read") throw new Error("expected a read");
		const saved = await store.saveTimberSettings({ scope: "repository", repository: STOREFRONT, revision: read.settings.revision, values: withResolveHandoff(read.settings.values, "claude"), editTracked: false });
		expect(saved.outcome).toBe("saved");
		const again = await store.readTimberSettings({ scope: "repository", repository: STOREFRONT });
		expect(again).toMatchObject({ settings: { values: { agent: { command: "claude", args: [], enabled: false, resolve_handoff: "claude" } } } });
	});
});

describe("the Rebase conflicts group, drawn", () => {
	const snapshot = (values: TimberValues, tracked = false): TimberSettingsSnapshot => ({
		scope: "repository", path: "/work/storefront/.timber.toml", exists: true, tracked, revision: "r1", values, effective: values, credentials: {} as never,
	});
	const drawn = async (props: Partial<Parameters<typeof HandoffForm>[0]> & { settings: TimberSettingsSnapshot }) => {
		const { store } = await started();
		return renderToStaticMarkup(
			<StoreProvider store={store}>
				<HandoffForm scope="repository" repository={STOREFRONT} name="storefront" title={REBASE_CONFLICTS_TEXT.repositoryTitle} focus={false} readAgain={async () => {}} {...props} />
			</StoreProvider>,
		);
	};

	test("a repository with its own [agent] shows its handoff, the save command, and, for a tracked file, that it reaches teammates", async () => {
		const markup = await drawn({ settings: snapshot({ agent: { command: "claude", args: [], enabled: false, resolve_handoff: "cursor" } }, true) });
		expect(markup).toContain(">Rebase conflicts in this repository</h");
		expect(markup).toContain("storefront. For a repository with its own coding assistant");
		expect(markup).toMatch(/<option value="cursor" selected="">Cursor<\/option>/);
		expect(markup).toContain("timber __app-config apply");
		expect(markup).toContain(REBASE_CONFLICTS_TEXT.shared.replaceAll("'", "&#x27;"));
	});

	test("a handoff that does not match the scope's own coding assistant says so at the field, tied to it (issue 1004)", async () => {
		const mismatch = "The handoff is Codex, but the coding assistant is Claude Code. Timber hands these over the same way today, so this works; pick Claude so they match if that changes.";
		const markup = await drawn({ settings: snapshot({ agent: { command: "claude", args: [], enabled: true, resolve_handoff: "codex" } }) });
		const id = /<p id="([^"]+)" class="field-hint" role="note">([^<]+)<\/p>/.exec(markup);
		expect(id?.[2]).toBe(mismatch);
		expect(markup).toMatch(new RegExp(`<select[^>]*aria-describedby="${id![1]}"`));
		// A match, or a command the app does not know by name, such as a script that starts Claude Code, says nothing.
		expect(await drawn({ settings: snapshot({ agent: { command: "claude", args: [], enabled: true, resolve_handoff: "claude" } }) })).not.toContain('role="note"');
		expect(await drawn({ settings: snapshot({ agent: { command: "claude-personal", args: [], enabled: true, resolve_handoff: "codex" } }) })).not.toContain('role="note"');
		// A repository that takes the machine's coding assistant has its field off, and the off hint says where to set it instead.
		const inherited = { scope: "repository" as const, path: "/work/storefront/.timber.toml", exists: false, tracked: false, revision: null, values: {}, effective: { agent: { command: "claude", args: [], enabled: true, resolve_handoff: "codex" } } as TimberValues, credentials: {} as never };
		expect(await drawn({ settings: inherited })).not.toContain('role="note"');
	});

	test("the machine with no coding assistant draws the field off, with why", async () => {
		const markup = await drawn({ scope: "machine", repository: null, name: null, title: "Rebase conflicts", settings: snapshot({}) });
		expect(markup).toContain(REBASE_CONFLICTS_TEXT.machine.replaceAll("'", "&#x27;"));
		expect(markup).toContain("disabled");
		expect(markup).toContain("Settings, Machine, Coding assistant");
	});

	test("the field shows Timber's words about it, marked invalid", () => {
		const field = handoffFieldOf("machine", { agent: { command: "claude", args: [], enabled: true } } as TimberValues, {});
		const markup = renderToStaticMarkup(<HandoffSelect field={field} value="" messages={["agent.resolve_handoff is invalid"]} onChange={() => {}} />);
		expect(markup).toContain('aria-invalid="true"');
		expect(markup).toContain("agent.resolve_handoff is invalid");
		const off = renderToStaticMarkup(<HandoffSelect field={{ ...field, off: "Why not." }} value="" messages={[]} onChange={() => {}} />);
		expect(off).toContain("Why not.");
	});

	test("a message in place of the choice keeps the group's heading and line, in a panel (issue 1182)", () => {
		const markup = renderToStaticMarkup(<HandoffMessage scope="repository" name="storefront" title="Rebase conflicts in this repository"><p>Reading</p></HandoffMessage>);
		expect(markup).toStartWith('<div role="group" class="settings-group"');
		expect(markup).toContain(">Rebase conflicts in this repository</h4>");
		expect(markup).toContain("storefront. For a repository with its own coding assistant");
		expect(markup).toContain('<div class="settings-rows"><p>Reading</p></div>');
	});

	test("while Timber reads, and with no repository, each group says so in a panel (issue 1182)", () => {
		const store = createAppStore(createMockEngine([], sampleTimberStatuses.ready), () => () => {});
		const markup = renderToStaticMarkup(<StoreProvider store={store}><RebaseConflictsGroups /></StoreProvider>);
		expect(markup).toContain('<div class="settings-rows"><p class="dialog-note" role="status">Reading</p></div>');
		expect(markup).toContain(`<div class="settings-rows"><p class="dialog-note">${REBASE_CONFLICTS_TEXT.noRepository}</p></div>`);
	});
});
