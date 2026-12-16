import { describe, expect, test } from "bun:test";
import { sampleRepositories, sampleTimberStatuses } from "../src/mainview/engine/mock";
import { type RepositoryReadsState, repositoryReads, spacedAsks } from "../src/mainview/store/repository-reads";
import type { Repository } from "../src/shared/model";
import { manualClock } from "./support/clock";

/*
 * The reads every listed repository has, such as its backups or arenas, on
 * plain state: which repositories are read, what is kept, and how asks that
 * come often are spaced out.
 */

const listed = (path: string, available = true): Repository => ({ ...sampleRepositories[0]!, path, available, failure: null });

function setup() {
	const state: RepositoryReadsState = { timber: { known: true, status: sampleTimberStatuses.ready }, repositories: [listed("/a"), listed("/b", false)] };
	const answers: { record: Readonly<Record<string, string>> } = { record: {} };
	const reads = repositoryReads<string>(() => state, () => answers.record, kept => (answers.record = kept));
	const asked: string[] = [];
	const refresh = (path: string) => {
		asked.push(path);
		return reads.read(path, async () => `answer of ${path}`, answer => (answers.record = { ...answers.record, [path]: answer }));
	};
	return { state, answers, reads, asked, refresh };
}

describe("repository reads", () => {
	test("read only a listed, available repository, and only while Timber is ready", async () => {
		const t = setup();
		await t.refresh("/a");
		await t.refresh("/b");
		await t.refresh("/elsewhere");
		expect(t.answers.record).toEqual({ "/a": "answer of /a" });
		t.answers.record = {};
		t.state.timber = { known: false, message: "No Timber." };
		await t.refresh("/a");
		expect(t.answers.record).toEqual({});
	});

	test("an answer for a repository that left the list meanwhile is dropped", async () => {
		const t = setup();
		let answered = false;
		await t.reads.read("/a", async () => {
			t.state.repositories = [];
			return "late";
		}, () => (answered = true));
		expect(answered).toBe(false);
	});

	test("catch-up forgets repositories no longer listed and reads each available one that has no answer yet, once", async () => {
		const t = setup();
		t.answers.record = { "/gone": "old" };
		t.reads.catchUp(t.refresh);
		// A second catch-up while the first read runs asks nothing more.
		t.reads.catchUp(t.refresh);
		await Bun.sleep(0);
		expect(t.asked).toEqual(["/a"]);
		expect(t.answers.record).toEqual({ "/a": "answer of /a" });
	});
});

describe("spaced asks", () => {
	test("the first runs at once, those meanwhile become one more when the time is up, and each is checked first", () => {
		const clock = manualClock();
		const asked: string[] = [];
		let allowed = true;
		const request = spacedAsks(clock.schedule, 1000, () => allowed, path => void asked.push(path));
		request("/a");
		request("/a");
		request("/a");
		request("/b");
		expect(asked).toEqual(["/a", "/b"]);
		clock.advance(1000);
		expect(asked).toEqual(["/a", "/b", "/a"]);
		clock.advance(1000);
		expect(asked).toEqual(["/a", "/b", "/a"]);
		allowed = false;
		request("/a");
		clock.advance(5000);
		expect(asked).toEqual(["/a", "/b", "/a"]);
	});
});
