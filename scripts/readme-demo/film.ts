import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSidebarPage } from "../../tests/support/browser";
import { CAPTION, type Frame, HEIGHT, RATE, SCALE, WIDTH, eased } from "./recorder";

/** The README's demo as files: a scene under its caption, the change from one scene to the next, and the whole film. */

/** Keeps every pixel, for the parts the film is made of. */
const EXACT = ["-c:v", "libx264rgb", "-preset", "ultrafast", "-qp", "0"];

async function ffmpeg(...given: string[]): Promise<void> {
	const run = Bun.spawn(["ffmpeg", "-v", "error", "-y", ...given], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
	const said = await new Response(run.stderr).text();
	if (await run.exited !== 0) throw new Error(`ffmpeg failed: ${said.trim()}`);
}

/** Use a new temporary folder, and remove it after. */
async function inFolder<Result>(use: (folder: string) => Promise<Result>): Promise<Result> {
	const folder = await mkdtemp(join(tmpdir(), "timber-readme-demo-"));
	try {
		return await use(folder);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}

/** Write the pictures to `folder` as one numbered file a frame, and give ffmpeg's input for them. */
async function sequence(frames: readonly Frame[], folder: string): Promise<string[]> {
	let at = 0;
	for (const [index, { png, count }] of frames.entries()) {
		const picture = join(folder, `picture-${index}.png`);
		await Bun.write(picture, png);
		for (let frame = 0; frame < count; frame++) await symlink(picture, join(folder, `frame-${String(at++).padStart(5, "0")}.png`));
	}
	return ["-framerate", String(RATE), "-i", join(folder, "frame-%05d.png")];
}

/** Write a scene's frames under its caption, a picture of the page with the caption at its top. */
export async function writeScene(frames: readonly Frame[], captioned: Uint8Array, file: string): Promise<void> {
	await inFolder(async folder => {
		await Bun.write(join(folder, "caption.png"), captioned);
		const top = CAPTION * SCALE;
		await ffmpeg(
			...await sequence(frames, folder), "-i", join(folder, "caption.png"),
			"-filter_complex", `[0]pad=iw:ih+${top}:0:${top}[window];[1]crop=iw:${top}:0:0[words];[window][words]overlay=0:0:format=gbrp,format=bgr0`,
			...EXACT, file,
		);
	});
}

/** How long the next scene takes to sweep over the one before. */
const SWEEP = Math.round(RATE * 0.6);

/** Write the change from each scene to the next, and from the last to the first, for the loop. */
async function writeSweeps(scenes: readonly string[], folder: string): Promise<string[]> {
	const still = async (file: string, which: "first" | "last") => {
		const to = join(folder, `${which}-${scenes.indexOf(file)}.png`);
		await ffmpeg(...which === "last" ? ["-sseof", "-0.5"] : [], "-i", file, ...which === "last" ? ["-update", "1"] : ["-frames:v", "1"], to);
		return `data:image/png;base64,${Buffer.from(await Bun.file(to).arrayBuffer()).toString("base64")}`;
	};
	const [firsts, lasts] = await Promise.all([Promise.all(scenes.map(file => still(file, "first"))), Promise.all(scenes.map(file => still(file, "last")))]);
	const page = await openSidebarPage("readme-demo-page.tsx");
	try {
		await page.resize(WIDTH, HEIGHT + CAPTION, SCALE);
		await page.evaluate(`document.body.innerHTML = '<div style="position:fixed;inset:0;background:#000"><img id="from" style="position:absolute;inset:0;width:100%;height:100%"><img id="to" style="position:absolute;inset:0;width:100%;height:100%"><div id="edge" style="position:absolute;top:0;bottom:0;width:3px;background:#4ade80"></div></div>'`);
		const files: string[] = [];
		for (const index of scenes.keys()) {
			for (const [id, source] of [["from", lasts[index]], ["to", firsts[(index + 1) % scenes.length]]]) await page.evaluate(`(async () => { const image = document.getElementById("${id}"); image.src = "${source}"; await image.decode(); })()`);
			const frames: Frame[] = [];
			for (let step = 1; step <= SWEEP; step++) {
				const x = WIDTH * (1 - eased(step / SWEEP));
				await page.evaluate(`document.getElementById("to").style.clipPath = "inset(0 0 0 ${x}px)"; document.getElementById("edge").style.left = "${x - 3}px"`);
				frames.push({ png: await page.screenshot(), count: 1 });
			}
			const file = join(folder, `sweep-${index}.mkv`);
			await inFolder(async pictures => ffmpeg(...await sequence(frames, pictures), "-vf", "format=bgr0", ...EXACT, file));
			files.push(file);
		}
		return files;
	} finally {
		await page.close();
	}
}

/**
 * Write the film of these scenes, in order. It is lossless: lossy WebP leaves
 * the colors of earlier frames behind, and is larger for a window of flat colors.
 */
export async function writeFilm(scenes: readonly string[], output: string): Promise<void> {
	await inFolder(async folder => {
		const sweeps = await writeSweeps(scenes, folder);
		const parts = scenes.flatMap((scene, index) => [scene, sweeps[index]]);
		await Bun.write(join(folder, "parts.txt"), ["ffconcat version 1.0", ...parts.map(part => `file '${part}'`), ""].join("\n"));
		await ffmpeg(
			"-f", "concat", "-safe", "0", "-i", join(folder, "parts.txt"),
			// A frame like the one before it is dropped, and that one shows for longer.
			"-vf", "mpdecimate=hi=1:lo=1:frac=1", "-fps_mode", "vfr",
			"-c:v", "libwebp_anim", "-lossless", "1", "-quality", "60", "-compression_level", "4", "-loop", "0", output,
		);
	});
}
