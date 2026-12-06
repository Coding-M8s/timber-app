import { describe, expect, test } from "bun:test";
import { SlackError, type SlackFetch, createSlackApi } from "../src/bun/slack-api";

interface Asked {
	url: string;
	method: string;
	authorization: string | null;
	body: string | null;
}

/** A pretend Slack that answers each method with the given JSON and keeps what it was asked. */
function pretendSlack(answers: Record<string, unknown | ((asked: Asked) => Response)>) {
	const asked: Asked[] = [];
	const fetch: SlackFetch = async (url, init) => {
		const headers = init.headers as Record<string, string>;
		const entry: Asked = { url, method: init.method ?? "GET", authorization: headers.authorization ?? null, body: typeof init.body === "string" ? init.body : null };
		asked.push(entry);
		expect(init.redirect).toBe("error");
		expect(init.signal).toBeInstanceOf(AbortSignal);
		const name = new URL(url).pathname.replace("/api/", "");
		const answer = answers[name];
		if (typeof answer === "function") return answer(entry);
		return new Response(JSON.stringify(answer ?? { ok: false, error: "unknown_method" }));
	};
	return { asked, api: createSlackApi({ fetch }) };
}

describe("the Slack Web API", () => {
	test("each method sends its token in the header only, and reads its answer", async () => {
		const { asked, api } = pretendSlack({
			"tooling.tokens.rotate": { ok: true, token: "new-access", refresh_token: "new-refresh", team_id: "T0123ABCDE", user_id: "U0123ABCDE", iat: 1, exp: 100 },
			"apps.manifest.create": { ok: true, app_id: "A0123ABCDE" },
			"auth.test": { ok: true, team_id: "T0123ABCDE", team: "Example", user_id: "U0BOTUSER1", bot_id: "B0123ABCDE" },
			"bots.info": { ok: true, bot: { id: "B0123ABCDE", app_id: "A0123ABCDE" } },
			"chat.postMessage": { ok: true, ts: "1.2" },
			"chat.postEphemeral": { ok: true },
			"reactions.add": { ok: true },
			"chat.getPermalink": { ok: true, channel: "C0123ABCDE", permalink: "https://example.slack.com/archives/C0123ABCDE/p12" },
			"conversations.replies": { ok: true, messages: [{ ts: "1.2", user: "U0123ABCDE", text: "hi" }, { ts: "1.3", bot_id: "B0123ABCDE", text: "on it" }], response_metadata: { next_cursor: "next" } },
			"users.list": { ok: true, members: [{ id: "U0123ABCDE", name: "sam", real_name: "Sam Example", profile: { display_name: "sam" } }, { id: "U0BOTUSER1", name: "bot", is_bot: true, deleted: false }], response_metadata: { next_cursor: "" } },
			"users.info": { ok: true, user: { id: "U0123ABCDE", name: "sam", profile: { display_name: "Sam" } } },
			"apps.connections.open": { ok: true, url: "wss://wss.example.slack.com/link" },
		});
		expect(await api.rotate("old-refresh")).toEqual({ configToken: "new-access", refreshToken: "new-refresh", team: "T0123ABCDE", user: "U0123ABCDE", expiresAt: 100_000 });
		expect(await api.createApp("config-access", { display_information: { name: "x" } })).toEqual({ app: "A0123ABCDE" });
		expect(await api.authTest("bot-token")).toEqual({ team: "T0123ABCDE", teamName: "Example", user: "U0BOTUSER1", botId: "B0123ABCDE" });
		expect(await api.botInfo("bot-token", "B0123ABCDE")).toEqual({ app: "A0123ABCDE" });
		expect(await api.post("bot-token", { channel: "C0123ABCDE", text: "hello", threadTs: "1.2" })).toEqual({ ts: "1.2" });
		await api.postEphemeral("bot-token", { channel: "C0123ABCDE", user: "U0123ABCDE", text: "only you" });
		await api.react("bot-token", { channel: "C0123ABCDE", ts: "1.2", name: "eyes" });
		expect(await api.permalink("bot-token", { channel: "C0123ABCDE", ts: "1.2" })).toBe("https://example.slack.com/archives/C0123ABCDE/p12");
		expect(asked.find(entry => entry.url.includes("chat.getPermalink"))).toMatchObject({ method: "GET", authorization: "Bearer bot-token" });
		expect(await api.replies("bot-token", { channel: "C0123ABCDE", ts: "1.2" })).toEqual({
			messages: [{ ts: "1.2", user: "U0123ABCDE", botId: null, text: "hi" }, { ts: "1.3", user: null, botId: "B0123ABCDE", text: "on it" }], next: "next",
		});
		expect(await api.users("bot-token")).toEqual({
			members: [
				{ id: "U0123ABCDE", name: "sam", realName: "Sam Example", displayName: "sam", deleted: false, isBot: false },
				{ id: "U0BOTUSER1", name: "bot", realName: null, displayName: null, deleted: false, isBot: true },
			],
			next: null,
		});
		expect((await api.user("bot-token", "U0123ABCDE")).displayName).toBe("Sam");
		expect(await api.openConnection("app-token")).toEqual({ url: "wss://wss.example.slack.com/link" });

		for (const entry of asked) {
			expect(entry.url).not.toMatch(/bot-token|app-token|config-access/u);
			expect(entry.body ?? "").not.toMatch(/(^|&)token=/u);
		}
		expect(asked[0]).toMatchObject({ method: "POST", authorization: null, body: "refresh_token=old-refresh" });
		expect(asked[1]?.authorization).toBe("Bearer config-access");
		expect(asked[1]?.body).toContain("manifest=");
		expect(asked.find(entry => entry.url.includes("users.list"))).toMatchObject({ method: "GET", authorization: "Bearer bot-token", body: null });
		expect(asked.at(-1)?.authorization).toBe("Bearer app-token");
	});

	test("a refusal carries the method and Slack's error, and never the token", async () => {
		const { api } = pretendSlack({
			"apps.manifest.create": { ok: false, error: "invalid_manifest", errors: [{ message: "socket mode needs events", pointer: "/settings" }] },
			"auth.test": { ok: false, error: "invalid_auth" },
		});
		const refused = await api.createApp(["xoxe.xoxp", "secret"].join("-"), {}).catch(error => error);
		expect(refused).toBeInstanceOf(SlackError);
		expect(refused).toMatchObject({ method: "apps.manifest.create", code: "invalid_manifest" });
		expect(refused.message).toBe("Slack refused apps.manifest.create: invalid_manifest. socket mode needs events");
		const auth = await api.authTest(["xoxb", "secret"].join("-")).catch(error => error);
		expect(auth).toMatchObject({ method: "auth.test", code: "invalid_auth" });
		for (const error of [refused, auth]) expect(`${error.message} ${error.stack}`).not.toMatch(/xox|xapp|secret/u);
	});

	test("no answer, a rate limit, and a page that is not Slack's each have their own code", async () => {
		const offline = createSlackApi({ fetch: async () => { throw new TypeError(`fetch failed for https://slack.com/api/auth.test with ${["xoxb", "secret"].join("-")}`); } });
		const error = await offline.authTest(["xoxb", "secret"].join("-")).catch(caught => caught);
		expect(error).toMatchObject({ code: "offline" });
		expect(error.message).not.toContain("xox");
		const { api } = pretendSlack({
			"auth.test": () => new Response("slow down", { status: 429 }),
			"users.info": () => new Response("<html>down</html>", { status: 503 }),
		});
		expect(await api.authTest("t").catch(caught => caught)).toMatchObject({ code: "ratelimited" });
		expect(await api.user("t", "U0123ABCDE").catch(caught => caught)).toMatchObject({ code: "http_503" });
	});
});
