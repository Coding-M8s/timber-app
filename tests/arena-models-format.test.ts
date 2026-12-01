import { describe, expect, test } from "bun:test";
import { readArenaModels } from "../src/shared/arenas";
import { type ModelFieldState, SHOWN_MODELS, matchModels, modelKeyAction, modelListView, modelNote, modelsNote } from "../src/mainview/arena-models-format";
import { sampleArenaModels } from "../src/mainview/engine/mock-arenas";
import { recordedArena } from "./support/timber";

const codex = readArenaModels(recordedArena.modelsCodex, "", 0, "codex");
if (codex.state !== "listed") throw new Error("the recorded Codex models cannot be read");
const values = (text: string) => matchModels(codex.models, text).map(model => model.value);

describe("matchModels", () => {
	test("every model, in Timber's order, when nothing is typed", () => {
		expect(values("")).toEqual(codex.models.map(model => model.value));
		expect(values("   ")).toHaveLength(codex.models.length);
	});

	test("finds the letters typed in order, whatever their case, best match first", () => {
		expect(values("62sol")).toEqual(["gpt-6.2-sol"]);
		expect(values("LUNA")).toEqual(["gpt-6-luna", "gpt-5.6-luna"]);
		// A shorter model beats a longer one that matches as well.
		expect(values("6.1")).toEqual(["gpt-6.1-sol", "gpt-6.1-terra"]);
		expect(values("sol")).toEqual(["gpt-6-sol", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-5.6-sol"]);
		expect(values("team")).toEqual(["my-team-model"]);
	});

	test("matches Timber's label too, and nothing for letters in no model", () => {
		const claude = sampleArenaModels.claude!;
		if (claude.state !== "listed") throw new Error("the sample Claude models are not listed");
		expect(matchModels(claude.models, "native alias").map(model => model.value).sort()).toEqual(["haiku", "opus", "sonnet"]);
		expect(values("zzz")).toEqual([]);
	});
});

describe("modelNote", () => {
	test("Timber's label without the value it repeats, or null when it adds nothing", () => {
		expect(modelNote({ value: "gpt-6.2-sol", label: "GPT-6.2-Sol (gpt-6.2-sol)" })).toBe("GPT-6.2-Sol");
		expect(modelNote({ value: "my-team-model", label: "my-team-model (saved preset)" })).toBe("my-team-model (saved preset)");
		expect(modelNote({ value: "auto", label: "auto" })).toBeNull();
		expect(modelNote({ value: "auto", label: " (auto)" })).toBeNull();
	});
});

describe("modelsNote", () => {
	test("says what is going on, and that a model can be typed when none is suggested", () => {
		expect(modelsNote(undefined, "Codex", 0)).toBe("Reading Codex models");
		expect(modelsNote({ state: "reading" }, "Codex", 0)).toBe("Reading Codex models");
		expect(modelsNote({ state: "none" }, "Codex", 0)).toBe("The Timber found suggests no Codex models. Type one.");
		expect(modelsNote({ state: "failed", message: "It broke." }, "Codex", 0)).toBe("The Codex models could not be read: It broke. Type one.");
		expect(modelsNote({ state: "listed", models: [], warning: null }, "Grok Build", 0)).toBe("Timber knows no Grok Build models to suggest. Type one.");
		expect(modelsNote(codex, "Codex", 0)).toBe("No Codex model Timber knows matches. Timber checks what is typed.");
		expect(modelsNote(codex, "Codex", 3)).toBeNull();
		expect(modelsNote({ state: "listed", models: codex.models, warning: "Advice." }, "Codex", 3)).toBe("Advice.");
	});
});

describe("modelListView and modelKeyAction", () => {
	const field = (change: Partial<ModelFieldState> = {}): ModelFieldState => ({ suggestions: codex, toolName: "Codex", value: "", focused: true, closed: false, disabled: false, marked: -1, ...change });

	test("the list shows only while the field has the keyboard, is not disabled, and was not closed", () => {
		expect(modelListView(field()).open).toBe(true);
		expect(modelListView(field()).shown).toHaveLength(codex.models.length);
		for (const change of [{ focused: false }, { closed: true }, { disabled: true }]) expect(modelListView(field(change)).open).toBe(false);
		// While the models are read, the list says so.
		expect(modelListView(field({ suggestions: { state: "reading" } }))).toMatchObject({ open: true, shown: [], note: "Reading Codex models" });
	});

	test("shows at most SHOWN_MODELS rows of Cursor's hundreds, and keeps a mark only inside them", () => {
		const many = { state: "listed" as const, models: Array.from({ length: 274 }, (_, index) => ({ value: `model-${index}`, label: `Model ${index} (model-${index})` })), warning: null };
		const view = modelListView(field({ suggestions: many, marked: 3 }));
		expect(view.matches).toHaveLength(274);
		expect(view.shown).toHaveLength(SHOWN_MODELS);
		expect(view.active).toBe(3);
		expect(modelListView(field({ suggestions: many, marked: SHOWN_MODELS })).active).toBe(-1);
		expect(modelListView(field({ marked: 2, focused: false })).active).toBe(-1);
	});

	test("arrows mark, Enter takes the marked model, and Escape closes an open list; other keys are the dialog's", () => {
		const view = modelListView(field({ marked: 1 }));
		expect(modelKeyAction("ArrowDown", view)).toEqual({ kind: "mark", step: 1 });
		expect(modelKeyAction("ArrowUp", view)).toEqual({ kind: "mark", step: -1 });
		expect(modelKeyAction("Enter", view)).toEqual({ kind: "pick", model: codex.models[1]! });
		expect(modelKeyAction("Escape", view)).toEqual({ kind: "close" });
		expect(modelKeyAction("a", view)).toBeNull();
		// With none marked Enter submits, and with no list Escape closes the dialog.
		expect(modelKeyAction("Enter", modelListView(field()))).toBeNull();
		expect(modelKeyAction("Escape", modelListView(field({ closed: true })))).toBeNull();
		expect(modelKeyAction("ArrowDown", modelListView(field({ value: "zzz" })))).toBeNull();
	});
});
