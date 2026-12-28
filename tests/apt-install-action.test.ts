import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

// The shell of the action that installs CI's apt packages from a cache of
// their .deb files (issue 1483), run against stand-ins for sudo and apt-get.
// The action runs on Ubuntu only.
const onLinux = test.skipIf(process.platform !== "linux");

interface Step { id?: string; uses?: string; run?: string; if?: string; with?: Record<string, string> }

const file = fileURLToPath(new URL("../.github/actions/apt-install/action.yml", import.meta.url));
const steps = (Bun.YAML.parse(readFileSync(file, "utf8").replaceAll("\r\n", "\n")) as { runs: { steps: Step[] } }).runs.steps;
const [list, restore, install, save] = steps;

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });

/** A runner whose mirror holds these .deb files for the packages asked for. */
function runner(...names: string[]) {
	const folder = mkdtempSync(join(tmpdir(), "apt-install-"));
	folders.push(folder);
	const bin = join(folder, "bin");
	const debs = join(folder, "debs");
	mkdirSync(bin);
	const offered = join(folder, "offered");
	const offer = (...offeredNames: string[]) => writeFileSync(offered,
		offeredNames.map(name => `'mirror+file:/etc/apt/apt-mirrors.txt/pool/${name}' ${name} 100 SHA256:00\n`).join(""));
	offer(...names);
	const stub = (name: string, script: string) => {
		writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	stub("sudo", 'exec "$@"');
	stub("apt-get", 'case " $* " in *" --print-uris "*) [ -z "$APT_FAILS" ] || exit 100; cat "$OFFERED" ;; esac');
	const output = join(folder, "output");
	const run = (step: Step, env: Record<string, string> = {}) => {
		writeFileSync(output, "");
		const result = Bun.spawnSync(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", step.run!], {
			env: { PATH: `${bin}${delimiter}${process.env.PATH}`, RUNNER_TEMP: folder, GITHUB_OUTPUT: output, DEBS: debs, PACKAGES: "one two", OFFERED: offered, ...env },
			stdout: "pipe",
			stderr: "pipe",
		});
		return { exitCode: result.exitCode, output: readFileSync(output, "utf8") };
	};
	return { debs, offer, run };
}

test("the debs are restored before the install and saved after it, under a key of what the install needs", () => {
	expect(list!.id).toBe("list");
	expect(restore!.uses).toStartWith("actions/cache/restore@");
	expect(install!.run).toContain("apt-get install");
	expect(save!.uses).toStartWith("actions/cache/save@");
	const key = "apt-${{ runner.os }}-${{ steps.list.outputs.hash }}";
	expect(restore!.with).toEqual({ path: "/tmp/apt-debs/*.deb", key, "restore-keys": "apt-${{ runner.os }}-" });
	expect(save!.with).toEqual({ path: "/tmp/apt-debs/*.deb", key });
	// A miss leaves cache-hit empty and a partial restore makes it false: both save.
	expect(save!.if).toBe(`steps.${restore!.id}.outputs.cache-hit != 'true'`);
});

onLinux("a newer version of a package changes the cache key, and the same packages do not", () => {
	const { offer, run } = runner("libone_1.0_amd64.deb", "libtwo_1%3a2.0_all.deb");
	const first = run(list!);
	expect(first.exitCode).toBe(0);
	expect(first.output).toMatch(/^hash=[0-9a-f]{64}\n$/);
	offer("libtwo_1%3a2.0_all.deb", "libone_1.0_amd64.deb");
	expect(run(list!).output).toBe(first.output);
	offer("libone_1.1_amd64.deb", "libtwo_1%3a2.0_all.deb");
	expect(run(list!).output).not.toBe(first.output);
});

onLinux("after the install, only the debs it needs are left to be saved", () => {
	const { debs, run } = runner("libone_1.1_amd64.deb", "libtwo_2.0_all.deb");
	expect(run(list!).exitCode).toBe(0);
	// What a partial restore and apt leave: an older version and another job's package among the needed ones.
	for (const name of ["libone_1.0_amd64.deb", "libone_1.1_amd64.deb", "libother_1.0_amd64.deb", "libtwo_2.0_all.deb"]) writeFileSync(join(debs, name), "");
	expect(run(install!).exitCode).toBe(0);
	expect(readdirSync(debs).filter(name => name.endsWith(".deb")).sort()).toEqual(["libone_1.1_amd64.deb", "libtwo_2.0_all.deb"]);
});

onLinux("an install that left no debs passes", () => {
	const { debs, run } = runner();
	expect(run(list!).exitCode).toBe(0);
	expect(run(install!).exitCode).toBe(0);
	expect(existsSync(debs)).toBe(true);
});

onLinux("a failed listing fails the step, and writes no key", () => {
	const { run } = runner("libone_1.0_amd64.deb");
	const failed = run(list!, { APT_FAILS: "1" });
	expect(failed.exitCode).not.toBe(0);
	expect(failed.output).toBe("");
});
