// Records the README's demo, docs/assets/demo.webp: a tour of the app's own
// interface over the sample of tests/support/readme-demo-page.tsx, in a
// headless Chrome. Needs Chrome and ffmpeg.
//   bun scripts/record-readme-demo.ts                 every scene, then the film
//   bun scripts/record-readme-demo.ts review arena    these scenes again, then the film
// The scenes are in ./readme-demo/scenes.ts. Each is recorded on its own, a few
// at once, and kept in artifacts/readme-demo, so one can be done again alone.
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openSidebarPage } from "../tests/support/browser";
import { writeFilm, writeScene } from "./readme-demo/film";
import { CAPTION, HEIGHT, RATE, SCALE, WIDTH, createRecorder } from "./readme-demo/recorder";
import { SCENES, type Scene } from "./readme-demo/scenes";

/** How many scenes are recorded at once, each with a browser of its own. */
const AT_ONCE = 3;
const root = join(import.meta.dirname, "..");
const kept = join(root, "artifacts/readme-demo");
const output = join(root, "docs/assets/demo.webp");
const filmOf = (scene: Scene) => join(kept, `${scene.name}.mkv`);

/** Draw the scene's caption over the top of the page, whatever the page shows. */
const caption = ({ title, detail }: Scene, index: number) => `(() => {
	const layer = document.getElementById("demo-layer");
	layer.innerHTML = '<div style="height:${CAPTION}px;box-sizing:border-box;padding:0 22px;display:flex;align-items:center;gap:14px;background:#0b0c0e;color:#f2f4f7;font:600 21px/1 Geist,Inter,system-ui,sans-serif"><span id="demo-title"></span><span id="demo-detail" style="font-weight:400;font-size:16px;color:#9aa3af"></span><span id="demo-dots" style="margin-left:auto;display:flex;gap:7px"></span></div>';
	layer.style.boxShadow = "none";
	document.getElementById("demo-title").textContent = ${JSON.stringify(title)};
	document.getElementById("demo-detail").textContent = ${JSON.stringify(detail)};
	for (let dot = 0; dot < ${SCENES.length}; dot++) {
		const mark = document.createElement("span");
		mark.style.cssText = "width:7px;height:7px;border-radius:50%;background:" + (dot === ${index} ? "#4ade80" : "#3a3f47");
		document.getElementById("demo-dots").append(mark);
	}
})()`;

async function record(scene: Scene): Promise<void> {
	const page = await openSidebarPage("readme-demo-page.tsx");
	try {
		await page.resize(WIDTH, HEIGHT, SCALE);
		await scene.before(page);
		const recorder = await createRecorder(page);
		await scene.act(recorder).catch(async (error: unknown) => {
			await Bun.write(join(kept, `${scene.name}-failed.png`), await page.screenshot());
			throw new Error(`The scene ${scene.name} stopped`, { cause: error });
		});
		await page.evaluate(caption(scene, SCENES.indexOf(scene)));
		await writeScene(recorder.frames, await page.screenshot(), filmOf(scene));
		const seconds = recorder.frames.reduce((sum, frame) => sum + frame.count, 0) / RATE;
		console.log(`${scene.name}: ${recorder.frames.length} pictures, ${seconds.toFixed(1)} seconds`);
	} finally {
		await page.close();
	}
}

if (Bun.which("ffmpeg") === null) throw new Error("Recording the demo needs ffmpeg. Install it and run this again.");
const asked = process.argv.slice(2);
const unknown = asked.find(name => !SCENES.some(scene => scene.name === name));
if (unknown !== undefined) throw new Error(`No scene is named ${unknown}. The scenes: ${SCENES.map(scene => scene.name).join(", ")}.`);
await mkdir(kept, { recursive: true });
const waiting = SCENES.filter(scene => asked.length === 0 || asked.includes(scene.name));
const ends = await Promise.allSettled(Array.from({ length: AT_ONCE }, async () => {
	for (let scene = waiting.shift(); scene !== undefined; scene = waiting.shift()) await record(scene);
}));
for (const end of ends) if (end.status === "rejected") throw end.reason;
const missing = SCENES.filter(scene => !existsSync(filmOf(scene)));
if (missing.length > 0) console.log(`No film yet: record ${missing.map(scene => scene.name).join(", ")} too.`);
else {
	await writeFilm(SCENES.map(filmOf), output);
	console.log(`${output}: ${(Bun.file(output).size / 1024 / 1024).toFixed(1)} MB`);
}
