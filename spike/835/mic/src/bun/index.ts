// Spike for issue 835, throwaway: open the probe page, and keep what it sends.
import { BrowserWindow } from "electrobun/main";

const OUT = process.env.PROBE_OUT!;

Bun.serve({
	hostname: "127.0.0.1",
	port: 48835,
	async fetch(request) {
		const path = new URL(request.url).pathname.slice(1);
		if (path === "log") console.log("PROBE", await request.text());
		if (path === "play" && process.platform === "linux") Bun.spawn(["pw-cat", "--playback", "--target", "spike_sink", process.env.PROBE_CLIP!]);
		if (path === "play" && process.platform === "win32") Bun.spawn(["powershell", "-Command", "(New-Object Media.SoundPlayer (Get-ChildItem C:/Windows/Media/*.wav | Sort-Object Length | Select-Object -Last 1).FullName).PlaySync()"]);
		if (path === "pcm") await Bun.write(`${OUT}/worklet.pcm`, await request.arrayBuffer());
		if (path === "blob") await Bun.write(`${OUT}/recorder.bin`, await request.arrayBuffer());
		if (path === "done") {
			console.log("PROBE done");
			setTimeout(() => process.exit(0), 200);
		}
		return new Response("", { headers: { "access-control-allow-origin": "*" } });
	},
});

new BrowserWindow({ title: "Microphone probe", url: "views://mainview/index.html", frame: { width: 700, height: 500, x: 50, y: 50 } });
