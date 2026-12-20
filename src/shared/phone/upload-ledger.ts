/**
 * The rules of the files a phone attaches (issue 866, see docs/phone.md), kept
 * once for the desktop (src/bun/phone-uploads.ts) and the demo
 * (src/phone/demo-engine.ts), issue 1080: what was started, what came, whether
 * a file is whole, and using files up when they are sent. A part must start
 * where the last ended and stay inside the size. The ledger only counts: where
 * the bytes go is its user's own, the desktop's to a folder and the demo's
 * nowhere. Browser-safe and synchronous, so parts keep their order.
 */

/** What the ledger reads of a file. Its user may keep more beside it. */
export interface LedgerFile {
	readonly id: string;
	readonly size: number;
	received: number;
}

/** Whether a file may be used by who asks: the desktop's own phone. Every file when left out. */
export type Mine<File> = (file: File) => boolean;

export interface UploadLedger<File extends LedgerFile> {
	/** Begin a file. */
	add(file: File): void;
	/** The file of this id, or throws when it is not known, or not `mine`. */
	own(id: string, mine?: Mine<File>): File;
	/** Count the next part's length. Throws, counting nothing, when it does not follow the last one. Answers the file and whether it is whole now. */
	part(id: string, offset: number, length: number): { file: File; whole: boolean };
	/** The whole files of these ids, in the order asked, or why they cannot be sent. */
	whole(ids: readonly string[], mine?: Mine<File>): File[] | string;
	/** Forget sent files: they are never sent again. */
	usedUp(files: readonly File[]): void;
	/** Forget a file, whole or not. Answers it, or undefined when it was not known. */
	drop(id: string): File | undefined;
	/** Every file not sent, oldest first. */
	files(): File[];
}

/** Whether every byte of a file came. */
export const isWhole = (file: LedgerFile): boolean => file.received === file.size;

export const NOT_ATTACHED = "This file is not being attached. Attach it again.";

export function createUploadLedger<File extends LedgerFile>(): UploadLedger<File> {
	const files = new Map<string, File>();

	function own(id: string, mine: Mine<File> = () => true): File {
		const file = files.get(id);
		if (file === undefined || !mine(file)) throw new Error(NOT_ATTACHED);
		return file;
	}

	return {
		add: file => void files.set(file.id, file),
		own,
		part(id, offset, length) {
			const file = own(id);
			if (isWhole(file)) throw new Error("This file is already whole.");
			if (offset !== file.received) throw new Error(`This part starts at ${offset}, but ${file.received} bytes came. Attach the file again.`);
			if (offset + length > file.size) throw new Error("This part goes past the end of the file.");
			file.received += length;
			return { file, whole: isWhole(file) };
		},
		whole(asked, mine = () => true) {
			const batch: File[] = [];
			for (const id of asked) {
				const file = files.get(id);
				if (file === undefined || !mine(file)) return "A file is no longer on the desktop. Remove it and attach it again.";
				if (!isWhole(file)) return "A file has not finished coming. Wait for it, or remove it.";
				batch.push(file);
			}
			return batch;
		},
		usedUp(sent) {
			for (const file of sent) files.delete(file.id);
		},
		drop(id) {
			const file = files.get(id);
			files.delete(id);
			return file;
		},
		files: () => [...files.values()],
	};
}
