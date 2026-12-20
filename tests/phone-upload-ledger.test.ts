import { describe, expect, test } from "bun:test";
import { NOT_ATTACHED, createUploadLedger, isWhole } from "../src/shared/phone/upload-ledger";

/*
 * The rules of a phone's attached files (issue 1080), tested once here for the desktop's store
 * (src/bun/phone-uploads.ts) and the demo (src/phone/demo-engine.ts), which both count by this ledger.
 */

interface File {
	id: string;
	size: number;
	received: number;
	owner: string;
}

function ledgerWith(...files: Array<[id: string, size: number, owner?: string]>) {
	const ledger = createUploadLedger<File>();
	for (const [id, size, owner = "me"] of files) ledger.add({ id, size, received: 0, owner });
	return ledger;
}

const mine = (file: File) => file.owner === "me";

describe("a part", () => {
	test("must start where the last ended and stay inside the size, and the file goes on after one that does not", () => {
		const ledger = ledgerWith(["a", 100]);
		expect(ledger.part("a", 0, 40)).toMatchObject({ whole: false, file: { received: 40 } });
		expect(() => ledger.part("a", 0, 40)).toThrow("This part starts at 0, but 40 bytes came. Attach the file again.");
		expect(() => ledger.part("a", 50, 40)).toThrow("This part starts at 50, but 40 bytes came. Attach the file again.");
		expect(() => ledger.part("a", 40, 61)).toThrow("This part goes past the end of the file.");
		expect(ledger.own("a").received).toBe(40);
		expect(ledger.part("a", 40, 60)).toMatchObject({ whole: true, file: { received: 100 } });
		expect(() => ledger.part("a", 100, 1)).toThrow("This file is already whole.");
	});

	test("of an unknown file is refused, and a file that is not mine is not mine to use, in the same words", () => {
		const ledger = ledgerWith(["theirs", 10, "them"]);
		expect(() => ledger.part("nope", 0, 1)).toThrow(NOT_ATTACHED);
		expect(() => ledger.own("theirs", mine)).toThrow(NOT_ATTACHED);
		expect(ledger.own("theirs").received).toBe(0);
	});
});

describe("sending", () => {
	test("takes whole files of mine in the order asked, and refuses a batch with one that is not whole, unknown, or another's", () => {
		const ledger = ledgerWith(["a", 2], ["b", 3], ["c", 4], ["d", 1, "them"]);
		ledger.part("a", 0, 2);
		ledger.part("b", 0, 3);
		ledger.part("c", 0, 1);
		ledger.part("d", 0, 1);
		expect((ledger.whole(["b", "a"], mine) as File[]).map(file => file.id)).toEqual(["b", "a"]);
		expect(ledger.whole(["a", "c"], mine)).toBe("A file has not finished coming. Wait for it, or remove it.");
		expect(ledger.whole(["a", "gone"], mine)).toBe("A file is no longer on the desktop. Remove it and attach it again.");
		expect(ledger.whole(["a", "d"], mine)).toBe("A file is no longer on the desktop. Remove it and attach it again.");
	});

	test("uses files up: one sent is never sent again, and the others stay", () => {
		const ledger = ledgerWith(["a", 1], ["b", 1]);
		ledger.part("a", 0, 1);
		ledger.part("b", 0, 1);
		ledger.usedUp(ledger.whole(["a"]) as File[]);
		expect(ledger.whole(["a"])).toBe("A file is no longer on the desktop. Remove it and attach it again.");
		expect(ledger.files().map(file => file.id)).toEqual(["b"]);
	});
});

test("a dropped file is gone, whole or not, and the rest stay oldest first", () => {
	const ledger = ledgerWith(["a", 1], ["b", 2], ["c", 3]);
	ledger.part("a", 0, 1);
	expect(ledger.drop("a")?.id).toBe("a");
	expect(ledger.drop("a")).toBeUndefined();
	expect(ledger.files().map(file => file.id)).toEqual(["b", "c"]);
	expect(() => ledger.part("a", 1, 1)).toThrow(NOT_ATTACHED);
	expect(ledger.files().map(isWhole)).toEqual([false, false]);
});
