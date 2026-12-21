import { describe, expect, test } from "bun:test";
import { EVENT_READERS } from "../src/phone/socket-engine";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { PHONE_EVENT_SAMPLES, PHONE_SAMPLES } from "./support/phone-samples";

/*
 * The samples the phone's table tests run on (issue 1083), checked as pure tables: each request passes its method's
 * reader, and each event's reader takes its good payloads and drops its malformed ones.
 */

/** The methods whose reader gives another shape than the wire's: a part's base64 `data` is read as bytes. */
const READ_AS_BYTES = ["fileSavePart", "uploadPart", "clipPart"];

describe("the sample requests", () => {
	test("cover every method a phone may ask but hello, which is never a request", () => {
		expect(Object.keys(PHONE_SAMPLES).sort()).toEqual(Object.keys(PHONE_METHODS).filter(method => method !== "hello").sort());
	});

	test("each passes its entry's params reader, and reads as itself but for the parts' bytes", () => {
		for (const [method, sample] of Object.entries(PHONE_SAMPLES)) {
			const read = PHONE_METHODS[method as keyof typeof PHONE_SAMPLES].params(sample);
			expect({ method, ok: read.ok }).toEqual({ method, ok: true });
			if (read.ok && !READ_AS_BYTES.includes(method)) expect({ method, value: read.value as unknown }).toEqual({ method, value: sample });
		}
	});
});

describe("the events the page hears", () => {
	test("every event has samples, and every sample is an event", () => {
		expect(Object.keys(PHONE_EVENT_SAMPLES).sort()).toEqual(Object.keys(EVENT_READERS).sort());
	});

	test("each reader reads a good payload as it should, and drops a malformed one", () => {
		for (const [event, { reads, bad }] of Object.entries(PHONE_EVENT_SAMPLES)) {
			const reader = EVENT_READERS[event as keyof typeof EVENT_READERS] as (data: unknown) => unknown;
			for (const [wire, read] of reads) expect({ event, wire, read: reader(wire) }).toEqual({ event, wire, read });
			for (const wire of bad) expect({ event, wire, read: reader(wire) }).toEqual({ event, wire, read: null });
		}
	});
});
