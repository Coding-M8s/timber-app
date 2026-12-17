import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import nacl from "tweetnacl";
import { IN_FRONT_MS, LOG_LINES, type LogEvent, type LogFacts, type LogLine, REASONS, type ReasonId, createConnectionLog, followConnection, inFront, logReason, logText, readLog, reasonText, unopenedReason, withLine } from "../src/phone/connection-log";
import { newSavedDesktop } from "../src/phone/saved-desktop";
import type { Connection } from "../src/phone/socket-engine";
import { ConnectionLogButton, ConnectionLogScreen } from "../src/phone/screens/ConnectionLogScreen";
import { ConnectionStatus } from "../src/phone/screens/parts";
import { ConnectionLogContext } from "../src/phone/use-connection-log";
import { codeToken, formatCode, makeCode, offerLink } from "../src/shared/phone/offer";
import { b64, b64url } from "../src/shared/phone/secure-channel";

/* The phone's connection log (issue 824): what a line says, the cap, and that no key, code, or address gets into it. */

const facts: LogFacts = { pairing: false, online: true, visible: true };
const line = (reason: ReasonId, at = 1000): LogLine => ({ at, until: at, times: 1, reason });

/** A phone's storage for one value, which another tab may write to as well. */
function store(text: string | null = null) {
	const kept = { text };
	return { kept, get: () => kept.text, set: (value: string) => void (kept.text = value) };
}

describe("what the log says of a connection", () => {
	const said = (connection: Connection, more: Partial<LogFacts> = {}) => {
		const reason = logReason(connection, { ...facts, ...more });
		return reason === null ? null : [REASONS[reason.reason].event, reason.reason, reason.code];
	};

	test("every way a connection goes has its event and its own reason", () => {
		const cases: [Connection, [LogEvent, ReasonId, number | undefined]][] = [
			[{ state: "connected" }, ["connect", "connected", undefined]],
			[{ state: "lost", replaced: false, cause: "closed", code: 1006 }, ["lost", "closed", 1006]],
			[{ state: "lost", replaced: false, cause: "silent" }, ["lost", "silent", undefined]],
			[{ state: "lost", replaced: false, cause: "unreadable" }, ["lost", "garbled", undefined]],
			[{ state: "lost", replaced: true, cause: "closed", code: 4409 }, ["lost", "replaced", undefined]],
			[{ state: "refused", revoked: false }, ["refused", "unknown", undefined]],
			[{ state: "refused", revoked: true }, ["revoked", "removed", undefined]],
			[{ state: "revoked" }, ["revoked", "removed", undefined]],
			[{ state: "unreachable", cause: "unopened" }, ["retry", "noSocket", undefined]],
			[{ state: "unreachable", cause: "unanswered" }, ["retry", "noAnswer", undefined]],
			[{ state: "unreachable", cause: "unreadable" }, ["retry", "wrongKey", undefined]],
			[{ state: "unreachable", cause: "closed", code: 4401 }, ["retry", "closedEarly", 4401]],
			[{ state: "busy" }, ["retry", "busy", undefined]],
		];
		for (const [connection, expected] of cases) expect(said(connection)).toEqual(expected);
	});

	test("a try that starts has no line, so a desktop tried for an hour is one line and not hundreds", () => {
		expect(said({ state: "connecting" })).toBeNull();
	});

	test("a refusal while pairing is about the code, and a phone with no network says so only where that is the reason", () => {
		expect(said({ state: "refused", revoked: false }, { pairing: true })).toEqual(["refused", "badCode", undefined]);
		expect(said({ state: "unreachable", cause: "unopened" }, { online: false })).toEqual(["retry", "offline", undefined]);
		expect(said({ state: "unreachable", cause: "unreadable" }, { online: false })).toEqual(["retry", "wrongKey", undefined]);
		expect(said({ state: "lost", replaced: false, cause: "closed", code: 1006 }, { visible: false })).toEqual(["lost", "closedAway", 1006]);
	});

	test("a pairing offer nothing answered for is logged as a socket that never opened", () => {
		expect(unopenedReason(true)).toEqual({ reason: "noSocket", code: undefined });
		expect(unopenedReason(false)).toEqual({ reason: "offline" });
	});

	test("a refusal is of the pairing code only until the engine made by Pair has connected", () => {
		const follow = (pairing: boolean) => {
			const logged = followConnection(pairing);
			return (connection: Connection) => logged(connection, { online: true, visible: true })?.reason;
		};
		const paired = follow(true);
		expect(paired({ state: "refused", revoked: false })).toBe("badCode");
		expect(paired({ state: "connected" })).toBe("connected");
		expect(paired({ state: "refused", revoked: false })).toBe("unknown");
		expect(follow(false)({ state: "refused", revoked: false })).toBe("unknown");
	});

	test("a close just after the page came back is the lock's, since a locked phone hears it only then", () => {
		expect(inFront(true, 0, 10_000)).toBe(true);
		expect(inFront(true, 10_000, 10_000 + IN_FRONT_MS - 1)).toBe(false);
		expect(inFront(true, 10_000, 10_000 + IN_FRONT_MS)).toBe(true);
		expect(inFront(false, 0, 10_000)).toBe(false);
	});

	test("a desktop of another build names no build, which is the desktop's own text", () => {
		expect(logReason({ state: "stale", build: "SECRET" }, facts)).toEqual({ reason: "stale" });
	});
});

describe("the log's lines", () => {
	test("holds the newest LOG_LINES and no more, in memory and saved", () => {
		const phone = store();
		let now = 0;
		const log = createConnectionLog(phone, () => now += 1);
		// Two reasons in turn, so no line counts on the one before it.
		for (let round = 0; round < LOG_LINES + 25; round += 1) log.add({ reason: round % 2 === 0 ? "connected" : "closed" });
		expect(log.lines()).toHaveLength(LOG_LINES);
		expect(log.lines()[0]!.at).toBe(26);
		expect(log.lines().at(-1)!.at).toBe(LOG_LINES + 25);
		expect(readLog(phone.kept.text)).toEqual(log.lines());
		// A longer saved value is cut too.
		expect(readLog(JSON.stringify(Array.from({ length: 500 }, (_, at) => line("busy", at))))).toHaveLength(LOG_LINES);
	});

	test("the same again counts on the newest line, so the line that says how it was lost stays", () => {
		let lines = withLine([], { reason: "closed", code: 1006 }, 1);
		for (let now = 2; now < 1000; now += 1) lines = withLine(lines, { reason: "noSocket" }, now);
		expect(lines).toEqual([{ at: 1, until: 1, times: 1, reason: "closed", code: 1006 }, { at: 2, until: 999, times: 998, reason: "noSocket" }]);
		// Another close code is another line.
		expect(withLine(withLine([], { reason: "closed", code: 1006 }, 1), { reason: "closed", code: 1001 }, 2)).toHaveLength(2);
	});

	test("two tabs add to one log, and each hears its own", () => {
		const phone = store();
		const one = createConnectionLog(phone, () => 1);
		const two = createConnectionLog(phone, () => 2);
		let heard = 0;
		const stop = one.subscribe(() => heard += 1);
		one.add({ reason: "connected" });
		two.add({ reason: "replaced" });
		expect(one.lines()).toHaveLength(1);
		one.refresh();
		expect(one.lines().map(each => each.reason)).toEqual(["connected", "replaced"]);
		stop();
		one.add({ reason: "closed" });
		expect(heard).toBe(2);
	});

	test("with no storage it lasts for the visit", () => {
		const log = createConnectionLog({ get: () => null, set: () => undefined });
		log.add({ reason: "connected" });
		log.add({ reason: "closed" });
		log.refresh();
		expect(log.lines().map(each => each.reason)).toEqual(["connected", "closed"]);
	});

	test("a saved value that is cut short, or of another shape, is left out line by line", () => {
		for (const text of [null, "", "{", "{}", "null", "7"]) expect(readLog(text)).toEqual([]);
		const bad = [null, 3, "text", [], { ...line("busy"), at: "1" }, { ...line("busy"), at: 1e300 }, { ...line("busy"), times: 0 }, { ...line("busy"), reason: "toString" }];
		expect(readLog(JSON.stringify([...bad, line("busy")]))).toEqual([line("busy")]);
	});
});

describe("no key, code, or address in the log", () => {
	const desktop = nacl.box.keyPair();
	const token = b64url(nacl.randomBytes(32));
	const code = makeCode();
	const offer = { publicKey: desktop.publicKey, deviceId: b64url(nacl.randomBytes(12)), token, desktopName: "Sams desktop" };
	const link = offerLink("http", "192.168.1.20", 7420, offer);
	const saved = newSavedDesktop("http://192.168.1.20:7420", offer);
	const secrets = [token, code, formatCode(code), codeToken(code), link, offer.deviceId, b64(desktop.publicKey), saved.phoneSecretKey, "192.168.1.20", offer.desktopName];

	test("a secret given as a reason adds no line, and one beside a reason is not kept", () => {
		const phone = store();
		const log = createConnectionLog(phone, () => 1);
		for (const secret of secrets) {
			log.add({ reason: secret as ReasonId });
			log.add({ reason: "closed", code: secret as unknown as number, text: secret } as never);
		}
		expect(log.lines().every(each => each.reason === "closed" && each.code === undefined)).toBe(true);
		const everything = `${phone.kept.text}\n${logText(log.lines(), { build: "b1", protocol: "http:" })}`;
		for (const secret of secrets) expect(everything).not.toContain(secret);
	});

	test("a secret already in the saved value is neither shown, copied, nor saved again", () => {
		const phone = store(JSON.stringify(secrets.flatMap(secret => [{ ...line("busy"), reason: secret }, { ...line("busy"), reason: "busy", note: secret, code: secret }])));
		const log = createConnectionLog(phone, () => 1);
		log.add({ reason: "connected" });
		expect(log.lines()).toHaveLength(secrets.length + 1);
		const everything = `${phone.kept.text}\n${logText(log.lines(), { build: "b1", protocol: "http:" })}`;
		for (const secret of secrets) expect(everything).not.toContain(secret);
	});
});

describe("the log on the screen and copied", () => {
	const lines: LogLine[] = [{ ...line("connected", 0) }, { at: 60_000, until: 60_000, times: 1, reason: "closed", code: 1006 }, { at: 61_000, until: 121_000, times: 5, reason: "noSocket" }];

	test("copied: the build, the route, then each line with its time in UTC, its event, and its reason, newest first", () => {
		expect(logText(lines, { build: "abc123", protocol: "https:" }).split("\n")).toEqual([
			"Timber phone connection log",
			"Page build: abc123",
			"Address: Over https, through Tailscale",
			"",
			`1970-01-01T00:01:01.000Z retry: ${REASONS.noSocket.text} (5 times, last 1970-01-01T00:02:01.000Z)`,
			`1970-01-01T00:01:00.000Z lost: ${REASONS.closed.text} (Closed with 1006.)`,
			"1970-01-01T00:00:00.000Z connect: Connected to Timber.",
		]);
	});

	const screen = (shown: readonly LogLine[]) => renderToStaticMarkup(<ConnectionLogScreen lines={shown} build="abc" protocol="http:" clipboard={{ copy: async () => true }} onClose={() => undefined} />);

	test("shown: a line has a time, an event, and a reason, newest first; none says so and has nothing to copy", () => {
		const markup = screen(lines);
		expect([...markup.matchAll(/data-event="(\w+)"/g)].map(match => match[1])).toEqual(["retry", "lost", "connect"]);
		expect(markup.match(/<time/g)).toHaveLength(3);
		expect(markup).toContain("5 times, last ");
		expect(markup).toContain(reasonText(lines[1]!));
		expect(screen([])).toContain("Nothing has happened yet.");
		expect(screen([])).toMatch(/data-action="copy-log" disabled=""/);
	});

	test("the label opens it, and Welcome and Confirm offer it once there is a line", () => {
		const within = (shown: readonly LogLine[]) => renderToStaticMarkup(<ConnectionLogContext value={{ lines: shown, open: () => undefined }}><ConnectionStatus status="not-connected" /><ConnectionLogButton /></ConnectionLogContext>);
		expect(within([])).toMatch(/^<button[^>]*data-connection="not-connected" aria-label="Not connected, connection log"/);
		expect(within([])).not.toContain("data-open=");
		expect(within(lines)).toContain(`data-open="connection-log"`);
		expect(renderToStaticMarkup(<ConnectionStatus status="connected" />)).toMatch(/^<span/);
	});
});
