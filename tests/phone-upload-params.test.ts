import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { MAX_ATTACHMENTS, MAX_UPLOAD_BYTES, UPLOAD_PART_BYTES, readUploadPartParams, readUploadSendParams, readUploadStartParams, uploadProblem } from "../src/shared/phone/uploads";
import { MAX_MESSAGE_BYTES } from "../src/shared/phone/protocol";
import { b64, createChannel } from "../src/shared/phone/secure-channel";
import { shellQuote } from "../src/shared/shell-quote";

describe("a file's name and size", () => {
	test("a usable one has no problem", () => {
		expect(uploadProblem({ name: "IMG_0001.HEIC", size: 1 })).toBeNull();
		expect(uploadProblem({ name: "照片 with spaces.jpg", size: MAX_UPLOAD_BYTES })).toBeNull();
		expect(uploadProblem({ name: "n".repeat(255), size: 1 })).toBeNull();
	});

	test("unsafe names, empty files, and oversize files have one", () => {
		for (const name of ["../x", "a/b", "a\\b", "a\u0000b", "a\tb", "a\nb", "a\u007fb", "a\u0085b", ".", "..", "", "n".repeat(256)]) {
			expect(uploadProblem({ name, size: 1 })).toContain("name cannot be used");
		}
		expect(uploadProblem({ name: "a.jpg", size: 0 })).toBe("This file is empty.");
		expect(uploadProblem({ name: "a.jpg", size: MAX_UPLOAD_BYTES + 1 })).toBe("This file is larger than 25 MB.");
	});
});

describe("the start request", () => {
	test("takes a name and a size", () => {
		expect(readUploadStartParams({ name: "a.jpg", size: 10 })).toEqual({ name: "a.jpg", size: 10 });
	});

	test("refuses anything else, with the reason", () => {
		for (const wrong of [null, "a", [], {}, { name: "a" }, { size: 1 }, { name: 1, size: 1 }, { name: "a", size: "1" }, { name: "a", size: 1.5 }, { name: "a", size: -1 }, { name: "a", size: Number.NaN }]) {
			expect(() => readUploadStartParams(wrong)).toThrow("The request needs a file's name and size.");
		}
		expect(() => readUploadStartParams({ name: "../x", size: 1 })).toThrow("name cannot be used");
		expect(() => readUploadStartParams({ name: "a", size: 0 })).toThrow("empty");
	});
});

describe("the part request", () => {
	test("decodes the bytes", () => {
		expect(readUploadPartParams({ id: "u", offset: 4, data: b64(Uint8Array.of(1, 2, 3)) })).toEqual({ id: "u", offset: 4, bytes: Uint8Array.of(1, 2, 3) });
	});

	test("takes a whole part and no more", () => {
		expect(readUploadPartParams({ id: "u", offset: 0, data: b64(new Uint8Array(UPLOAD_PART_BYTES)) }).bytes.length).toBe(UPLOAD_PART_BYTES);
		for (const data of ["", b64(new Uint8Array(UPLOAD_PART_BYTES + 1)), "not base64!", 5]) {
			expect(() => readUploadPartParams({ id: "u", offset: 0, data })).toThrow();
		}
		for (const wrong of [null, {}, { id: "u", offset: -1, data: "AA==" }, { id: "u", offset: 1.5, data: "AA==" }, { id: 1, offset: 0, data: "AA==" }]) {
			expect(() => readUploadPartParams(wrong)).toThrow();
		}
	});

	test("a full part, sealed in the JSON request a phone sends, is under the message limit", () => {
		const mine = nacl.box.keyPair();
		const theirs = nacl.box.keyPair();
		const channel = createChannel(mine, theirs.publicKey, "phone");
		const full = new Uint8Array(UPLOAD_PART_BYTES).map((_, index) => (index * 31) % 256);
		const sealed = channel.seal({ id: 4294967295, method: "uploadPart", params: { id: crypto.randomUUID(), offset: 25 * 1024 * 1024, data: b64(full) } });
		expect(sealed.length).toBeLessThan(MAX_MESSAGE_BYTES);
	});
});

describe("the send request", () => {
	test("takes a session, its text, and the ids", () => {
		expect(readUploadSendParams({ session: "s1", text: "", ids: ["a", "b"] })).toEqual({ session: "s1", text: "", ids: ["a", "b"] });
		// Without Enter (issue 949): only false is said, and anything else is refused.
		expect(readUploadSendParams({ session: "s1", text: "", ids: ["a"], enter: false })).toEqual({ session: "s1", text: "", ids: ["a"], enter: false });
		for (const enter of [true, 0, null, "false"]) expect(() => readUploadSendParams({ session: "s1", text: "", ids: ["a"], enter })).toThrow("enter");
	});

	test("refuses no ids, too many, repeats, and other shapes", () => {
		const base = { session: "s1", text: "hi" };
		const many = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, index) => `id${index}`);
		for (const ids of [[], many, ["a", "a"], [""], [1], "a"]) expect(() => readUploadSendParams({ ...base, ids })).toThrow();
		expect(readUploadSendParams({ ...base, ids: many.slice(0, MAX_ATTACHMENTS) }).ids.length).toBe(MAX_ATTACHMENTS);
		for (const wrong of [null, {}, { session: "s", text: 1, ids: ["a"] }, { session: "s", text: "x".repeat(8193), ids: ["a"] }]) {
			expect(() => readUploadSendParams(wrong)).toThrow();
		}
	});
});

describe("the allowlist's entries", () => {
	test("are answered by the bridge, write, and take what the readers take", () => {
		for (const name of ["startUpload", "uploadPart", "dropUpload", "sendUploads"] as const) {
			expect(PHONE_METHODS[name].kind).toBe("socket");
			expect(PHONE_METHODS[name].writes).toBe(true);
		}
		expect(PHONE_METHODS.startUpload.params({ name: "../x", size: 1 }).ok).toBe(false);
		expect(PHONE_METHODS.startUpload.params({ name: "a", size: 1 }).ok).toBe(true);
		expect(PHONE_METHODS.dropUpload.params("id").ok).toBe(true);
		expect(PHONE_METHODS.dropUpload.params("").ok).toBe(false);
		expect(PHONE_METHODS.sendUploads.params({ session: "s", text: "", ids: [] }).ok).toBe(false);
	});
});

describe("shellQuote, where the phone's paths and the window's drops share it", () => {
	test("leaves a plain path and quotes a path with a space", () => {
		expect(shellQuote("/home/me/a.jpg")).toBe("/home/me/a.jpg");
		expect(shellQuote("/home/me/a b.jpg")).toBe("'/home/me/a b.jpg'");
	});
});
