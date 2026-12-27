import { pickLanguage } from "../../src/mainview/editor-language";
import { createMockEngine } from "../../src/mainview/engine/mock";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine with no acted-out delays, for the tests that
 * drive a real browser (see ./browser.ts), started by ./mount-test-app.tsx.
 */
const engine = createMockEngine();
/**
 * For a test of what happens as a parser arrives: from this call on, a load
 * of the language of `path` is answered only once `release` is called. The
 * parser itself still loads, as `loaded` tells.
 */
Object.assign(window, {
	timberTestHoldParser(path: string) {
		const picked = pickLanguage(path, { lines: 1, length: 1 });
		if (picked.kind !== "colored") throw new Error(`${path} is not colored`);
		const { description } = picked;
		const load = description.load.bind(description);
		const released = Promise.withResolvers<void>();
		description.load = () => {
			const parser = load();
			return released.promise.then(() => parser);
		};
		return { loaded: () => description.support !== undefined, release: () => released.resolve() };
	},
});
await mountTestApp(engine);
