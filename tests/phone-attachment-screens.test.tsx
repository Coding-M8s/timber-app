import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Attachment, newAttachment } from "../src/phone/attachments";
import { AttachButton, AttachmentPicker, AttachmentRow, AttachmentTray } from "../src/phone/screens/Attachments";
import type { Attachments } from "../src/phone/use-attachments";

/**
 * The Terminal screen's attachments as they first draw, in Bun, so the functions the browser tests run in Chrome are
 * measured too (see docs/architecture.md, "Test coverage for Fallow").
 */

const ignore = () => {};
const item = (change: Partial<Attachment> = {}): Attachment => ({ ...newAttachment(1, { name: "shot.png", size: 1000 }, null), ...change });
const files = (change: Partial<Attachments> = {}): Attachments => ({ items: [], note: null, choosing: false, sending: false, live: true, add: ignore, remove: ignore, retry: ignore, insert: async () => ({ sent: true }), choose: ignore, ask: ignore, anyFile: { current: null }, picking: false, pick: ignore, now: () => ({ items: [], note: null, sending: false, live: true, picking: false }), ...change });

describe("the attach button", () => {
	test("has a name, and is off with the keys or while a message goes", () => {
		const on = renderToStaticMarkup(<AttachButton open={ignore} files={files()} disabled={false} />);
		expect(on).toContain('data-action="attach"');
		expect(on).toContain('aria-label="Attach files or a photo"');
		expect(on).not.toContain("disabled");
		expect(renderToStaticMarkup(<AttachButton open={ignore} files={files()} disabled />)).toContain("disabled");
		expect(renderToStaticMarkup(<AttachButton open={ignore} files={files({ sending: true })} disabled={false} />)).toContain("disabled");
	});
});

describe("the picker", () => {
	test("always has its three inputs, never disabled, each with its own accept and capture", () => {
		const markup = renderToStaticMarkup(<AttachmentPicker files={files()} />);
		expect(markup).not.toContain("disabled");
		expect(markup).not.toContain("data-sheet");
		expect(markup).toMatch(/<input[^>]*accept="image\/\*"[^>]*capture="environment"[^>]*data-attach-input="camera"/);
		expect(markup).toMatch(/<input[^>]*accept="image\/\*"[^>]*multiple=""[^>]*data-attach-input="library"/);
		expect(markup).toMatch(/<input type="file" hidden=""[^>]*multiple=""[^>]*data-attach-input="files"/);
		expect(markup.match(/capture=/g)).toHaveLength(1);
		expect(markup.match(/ accept=/g)).toHaveLength(2);
	});

	test("the sheet offers Take photo, Photo library, Files, and Cancel while it is open", () => {
		const markup = renderToStaticMarkup(<AttachmentPicker files={files({ choosing: true })} />);
		expect(markup).toContain('data-sheet="attach"');
		for (const [name, label] of [["camera", "Take photo"], ["library", "Photo library"], ["files", "Files"]]) expect(markup).toContain(`data-attach-choice="${name}">${label}</button>`);
		expect(markup).toContain('data-action="cancel">Cancel</button>');
	});
});

describe("the tray", () => {
	test("draws nothing without files or a note", () => {
		expect(renderToStaticMarkup(<AttachmentTray files={files()} />)).toBe("");
	});

	test("a row has a thumbnail or an icon, its name, its words, and Remove named after the file", () => {
		const plain = renderToStaticMarkup(<AttachmentRow item={item({ state: "uploading", sent: 500 })} live locked={false} onRemove={ignore} onRetry={ignore} />);
		expect(plain).toContain('data-attachment="1"');
		expect(plain).toContain('data-attachment-name="shot.png"');
		expect(plain).toContain('data-state="uploading"');
		expect(plain).toContain(">Uploading 50%<");
		expect(plain).toContain('aria-label="Remove shot.png"');
		expect(plain).not.toContain("<img");
		expect(plain).not.toContain("retry-attachment");
		expect(renderToStaticMarkup(<AttachmentRow item={item({ preview: "blob:thumb" })} live locked={false} onRemove={ignore} onRetry={ignore} />)).toContain('<img src="blob:thumb" alt=""/>');
	});

	test("a failed file shows its reason in the error color and Retry; a refused one only Remove", () => {
		const failed = renderToStaticMarkup(<AttachmentRow item={item({ state: "failed", problem: "disk full" })} live locked={false} onRemove={ignore} onRetry={ignore} />);
		expect(failed).toContain("attach-problem");
		expect(failed).toContain(">disk full<");
		expect(failed).toContain('data-action="retry-attachment" aria-label="Retry shot.png"');
		const refused = renderToStaticMarkup(<AttachmentRow item={item({ state: "refused", problem: "This file is empty." })} live locked={false} onRemove={ignore} onRetry={ignore} />);
		expect(refused).toContain("This file is empty.");
		expect(refused).not.toContain("retry-attachment");
	});

	test("the buttons are off while a message is going", () => {
		const markup = renderToStaticMarkup(<AttachmentRow item={item({ state: "failed", problem: "x" })} live locked onRemove={ignore} onRetry={ignore} />);
		expect(markup.match(/disabled=""/g)).toHaveLength(2);
	});

	test("lists every file and the note, which is a status", () => {
		const markup = renderToStaticMarkup(<AttachmentTray files={files({ items: [item(), item({ key: 2, name: "b.pdf" })], note: "Wait for the files to upload, or remove them to send now." })} />);
		expect(markup).toContain('data-attachments="tray"');
		expect(markup.match(/data-attachment="\d"/g)).toHaveLength(2);
		expect(markup).toContain('data-attachments="note" role="status">Wait for the files');
		expect(renderToStaticMarkup(<AttachmentTray files={files({ note: "Only 10." })} />)).not.toContain('data-attachments="tray"');
	});
});
