import { describe, expect, test } from "bun:test";
import { createEngineEventHub } from "../src/shared/engine-events";

describe("the engine's event hub", () => {
	test("tells an event's listeners in the order they subscribed, and only that event's", () => {
		const { emit, subscriptions } = createEngineEventHub();
		const heard: string[] = [];
		subscriptions.onRepositoryChanged(path => void heard.push(`first ${path}`));
		subscriptions.onRepositoryChanged(path => void heard.push(`second ${path}`));
		subscriptions.onChopsChanged(repository => void heard.push(`chops ${repository}`));
		emit("repositoryChanged", "/work/a");
		expect(heard).toEqual(["first /work/a", "second /work/a"]);
	});

	test("a listener that stops or subscribes while an event is told changes only the next time", () => {
		const { emit, subscriptions } = createEngineEventHub();
		const heard: string[] = [];
		let stopSecond = () => {};
		subscriptions.onShowSession(id => {
			heard.push(`first ${id}`);
			stopSecond();
			subscriptions.onShowSession(later => void heard.push(`added ${later}`));
		});
		stopSecond = subscriptions.onShowSession(id => void heard.push(`second ${id}`));
		emit("showSession", "one");
		expect(heard).toEqual(["first one", "second one"]);
		heard.length = 0;
		emit("showSession", "two");
		expect(heard).toEqual(["first two", "added two"]);
	});

	test("an event that carries nothing is told with no value, and a stopped listener hears nothing", () => {
		const { emit, subscriptions } = createEngineEventHub();
		const heard: unknown[][] = [];
		const stop = subscriptions.onTimberChanged((...values: unknown[]) => void heard.push(values));
		emit("timberChanged");
		stop();
		emit("timberChanged");
		expect(heard).toEqual([[undefined]]);
	});
});
