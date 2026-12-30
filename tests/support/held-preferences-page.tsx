import { createMockEngine } from "../../src/mainview/engine/mock";
import type { PersonalChop } from "../../src/shared/chops";
import type { Preferences } from "../../src/shared/preferences";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with saved chops, and the store's read of the
 * saved settings held open until the test lets it answer (see ./browser.ts).
 * What the interface asks to save is recorded, and `timberTestSaved` reads
 * what is saved past the hold.
 */
const engine = createMockEngine();
const hello: PersonalChop = { name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null };
await engine.savePreferences({ chops: [hello], fileChopSounds: { "/work/timber": [{ name: "Dev server", sound: { kind: "bundled", name: "ping" } }] } });

const load = engine.loadPreferences.bind(engine);
const save = engine.savePreferences.bind(engine);
const held = Promise.withResolvers<void>();
const written: Partial<Preferences>[] = [];
let reads = 0;
// The first read is `mountTestApp`'s, for the theme. The store's own comes after it.
engine.loadPreferences = () => ++reads === 1 ? load() : held.promise.then(load);
engine.savePreferences = (change, agents) => {
	written.push(change);
	return save(change, agents);
};
Object.assign(window, { timberTestRelease: () => held.resolve(), timberTestWritten: written, timberTestSaved: load });
await mountTestApp(engine);
