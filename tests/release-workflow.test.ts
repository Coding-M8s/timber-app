import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { releaseTagProblem } from "../scripts/check-release-tag";

const root = fileURLToPath(new URL("..", import.meta.url));
const checker = join(root, "scripts/check-release-tag.ts");

interface Step { uses?: string; run?: string; name?: string; shell?: string; if?: string; with?: Record<string, unknown>; env?: Record<string, string> }
interface Job { "runs-on": string; needs?: string | string[]; if?: string; permissions?: Record<string, string>; strategy?: { "fail-fast"?: boolean; matrix?: Record<string, unknown> }; steps: Step[] }
interface Workflow { on: Record<string, unknown>; permissions?: Record<string, string>; jobs: Record<string, Job> }

function workflow(name: string): Workflow {
	// A Windows checkout may have CRLF line endings.
	const text = readFileSync(join(root, ".github/workflows", name), "utf8").replaceAll("\r\n", "\n");
	return Bun.YAML.parse(text) as Workflow;
}

const release = workflow("release.yml");
const builds = ["build-linux", "build-windows"] as const;

/** The steps of an action of this repository, named as a workflow names it: "./.github/actions/<name>". */
function localAction(uses: string): Step[] {
	const text = readFileSync(join(root, uses, "action.yml"), "utf8").replaceAll("\r\n", "\n");
	return (Bun.YAML.parse(text) as { runs: { steps: Step[] } }).runs.steps;
}

/** The one step of a job that installs apt packages, through the action that caches them (issue 1483). */
function aptPackages(job: Job): string[] {
	const steps = job.steps.filter(step => step.uses === "./.github/actions/apt-install");
	expect(steps).toHaveLength(1);
	// A local action is read from the checkout.
	expect(job.steps.findIndex(step => step.uses?.startsWith("actions/checkout@"))).toBeLessThan(job.steps.indexOf(steps[0]!));
	expect(runs(job).join("\n")).not.toContain("apt-get");
	return String(steps[0]!.with?.packages).split(/\s+/);
}

function runs(job: Job): string[] {
	return job.steps.flatMap(step => step.run === undefined ? [] : [step.run.trim()]);
}

test("the release tag must be v and the version in package.json", () => {
	expect(releaseTagProblem("v0.2.0", "0.2.0")).toBeNull();
	expect(releaseTagProblem("v1.0.0-beta.1", "1.0.0-beta.1")).toBeNull();
	expect(releaseTagProblem("v0.2.1", "0.2.0")).toContain("0.2.0");
	expect(releaseTagProblem("0.2.0", "0.2.0")).toContain("v0.2.0");
	expect(releaseTagProblem("", "0.2.0")).toContain("no tag");
	expect(releaseTagProblem("v0.2", "0.2")).toContain("version");
});

test("the tag check exits with 1 and names the mismatch, and 0 on a match", () => {
	const version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;
	const check = (tag: string) => Bun.spawnSync([process.execPath, checker, tag], { cwd: root, stdout: "pipe", stderr: "pipe" });
	const good = check(`v${version}`);
	expect(good.exitCode).toBe(0);
	const bad = check("v999.0.0");
	expect(bad.exitCode).toBe(1);
	expect(bad.stderr.toString()).toContain(version);
});

test("a version tag starts the release, and changes to the workflow, version, or dependencies build without releasing", () => {
	expect(release.on.push).toEqual({ tags: ["v*"] });
	expect(release.on.pull_request).toEqual({
		paths: [".github/workflows/release.yml", "scripts/check-release-tag.ts", "scripts/fetch-timber.ts", "scripts/pin-timber.ts", "scripts/install.sh", "scripts/bundled-timber-copy.ts", "scripts/post-build.ts", "scripts/linux-launcher.sh", "electrobun.config.ts", "timber-pin.json", "package.json", "bun.lock"],
	});
	expect(release.jobs.release!.if).toBe("startsWith(github.ref, 'refs/tags/v')");
});

test("each platform builds on its own runner, after the checks", () => {
	expect(release.jobs["build-linux"]!["runs-on"]).toStartWith("ubuntu-");
	expect(release.jobs["build-windows"]!["runs-on"]).toStartWith("windows-");
	for (const name of builds) {
		const steps = runs(release.jobs[name]!);
		const at = (command: string) => steps.findIndex(run => run.startsWith(command));
		expect(at("bun install --frozen-lockfile")).toBe(0);
		expect(at("bun scripts/check-release-tag.ts")).toBeGreaterThan(at("bun install"));
		expect(at("bun run typecheck")).toBeGreaterThan(at("bun install"));
		expect(at("bun run typecheck")).toBeLessThan(at("bun run build"));
	}
});

/** The checks each build runs before it builds a release. CI runs them on every pull request (issue 973). */
const tagOnlyChecks = {
	"build-linux": ["bun run typecheck", "bun run typecheck:desktop"],
	"build-windows": ["bun run typecheck"],
} as const;

test("a tag runs the tests in shards beside the builds, as CI does, and a pull request skips them", () => {
	const ci = workflow("ci.yml");
	for (const [name, runner, count] of [["test-linux", "ubuntu-24.04", 8], ["test-windows", "windows-2025", 2]] as const) {
		const job = release.jobs[name]!;
		expect(job["runs-on"]).toBe(runner);
		expect(job.if).toBe("startsWith(github.ref, 'refs/tags/')");
		expect(job.needs).toBeUndefined();
		// Every shard from 1 to the count: one left out would leave its files untested.
		expect(job.strategy).toEqual({ "fail-fast": false, matrix: { shard: Array.from({ length: count }, (_, index) => index + 1) } });
		expect(runs(job).at(-1)).toBe(`bun run test --shard=\${{ matrix.shard }}/${count}`);
		for (const step of job.steps) expect(step.if).toBeUndefined();
	}
	// The Linux shards are set up as CI's are.
	expect(runs(release.jobs["test-linux"]!).slice(0, -1)).toEqual(runs(ci.jobs.test!).slice(0, -1));
	expect(release.jobs["test-linux"]!.strategy).toEqual(ci.jobs.test!.strategy);
});

test("on a pull request the builds skip the typechecks, and a tag runs them after install and before the build (issue 973)", () => {
	const onTag = "startsWith(github.ref, 'refs/tags/')";
	for (const name of builds) {
		const steps = release.jobs[name]!.steps;
		const index = (run: string) => {
			const found = steps.filter(step => step.run?.trim() === run);
			expect(found).toHaveLength(1);
			return steps.indexOf(found[0]!);
		};
		const checks = steps.filter(step => step.run !== undefined && /^bun run (typecheck|test)\b/.test(step.run.trim()));
		expect(checks.map(step => step.run!.trim())).toEqual([...tagOnlyChecks[name]]);
		for (const run of tagOnlyChecks[name]) {
			expect(steps[index(run)]!.if).toBe(onTag);
			expect(index(run)).toBeGreaterThan(index("bun install --frozen-lockfile"));
			expect(index(run)).toBeLessThan(index("bun run build"));
		}
		// What a pull request is there to catch still runs on it: install, the build with its Timber, and its files.
		const always = [
			steps[index("bun install --frozen-lockfile")]!,
			steps[index("bun run build")]!,
			steps.find(step => step.name === "Check the update files")!,
			steps.find(step => step.uses?.startsWith("actions/upload-artifact@"))!,
		];
		for (const step of always) expect(step.if).toBeUndefined();
	}
});

test("the tag check reads the tag from the environment through bash on every platform", () => {
	// On Windows a run step is PowerShell by default, where "$TAG" is an empty
	// PowerShell variable, not the environment variable.
	for (const name of builds) {
		const check = release.jobs[name]!.steps.find(step => step.run?.startsWith("bun scripts/check-release-tag.ts"));
		expect(check?.run?.trim()).toBe('bun scripts/check-release-tag.ts "$TAG"');
		expect(check?.shell).toBe("bash");
		expect(check?.env).toEqual({ TAG: "${{ github.ref_name }}" });
	}
});

test("the release waits for every test shard and both builds, and only it may write", () => {
	expect(release.permissions).toEqual({ contents: "read" });
	expect(release.jobs.release!.needs).toEqual(["test-linux", "test-windows", ...builds]);
	expect(release.jobs.release!.permissions).toEqual({ contents: "write" });
	for (const [name, job] of Object.entries(release.jobs)) if (name !== "release") expect(job.permissions).toBeUndefined();
});

/** What each platform's build makes for a release: its installer, and what installed apps update from. */
const releaseFiles = {
	"build-linux": ["linux-x64-Timber-Setup.tar.gz", "stable-linux-x64-Timber.tar.zst", "stable-linux-x64-update.json", "stable-linux-x64-checksum.json"],
	"build-windows": ["win-x64-Timber-Setup.zip", "stable-win-x64-Timber.tar.zst", "stable-win-x64-update.json", "stable-win-x64-checksum.json"],
} as const;

test("each build checks for and uploads its installer and update files, and fails when one is missing", () => {
	for (const name of builds) {
		const steps = release.jobs[name]!.steps;
		const upload = steps.find(step => step.uses?.startsWith("actions/upload-artifact@"));
		expect(upload?.with?.["if-no-files-found"]).toBe("error");
		expect(String(upload?.with?.path).trim().split("\n")).toEqual(releaseFiles[name].map(file => `artifacts/${file}`));
		// The upload fails only when none is there, so each update file is looked for first.
		const check = steps.find(step => step.name === "Check the update files");
		expect(check?.run?.trim()).toBe(`ls -l ${releaseFiles[name].slice(1).map(file => `artifacts/${file}`).join(" ")}`);
		expect(steps.indexOf(check!)).toBeLessThan(steps.indexOf(upload!));
	}
});

test("the release is a draft with the installers, the update files, and their checksums", () => {
	const job = release.jobs.release!;
	const files = ["install.sh", releaseFiles["build-linux"][0], releaseFiles["build-windows"][0], ...releaseFiles["build-linux"].slice(1), ...releaseFiles["build-windows"].slice(1)];
	const sums = job.steps.find(step => step.name === "Write the checksums")!;
	expect(sums.run?.trim()).toBe("cp ../scripts/install.sh .\nsha256sum $FILES > SHA256SUMS.txt");
	expect(sums.env?.FILES?.trim().split(/\s+/)).toEqual(files);
	const create = job.steps.find(step => step.name === "Create the draft release")!;
	expect(create.env?.FILES?.trim().split(/\s+/)).toEqual(files);
	expect(create.run).toContain("gh release create \"$TAG\" --draft --verify-tag");
	expect(create.run).toContain("$FILES SHA256SUMS.txt");
	// The list of pull requests only once there is a release to count from.
	expect(create.run).toContain('if gh release view --json tagName; then changes="--generate-notes"; fi');
	// The tag reaches the script through the environment, never pasted into it.
	expect(runs(job).join("\n")).not.toContain("${{");
});

test("installed apps look for updates in the newest published release, and download whole bundles", () => {
	// Read as text: the configuration imports Electrobun's types, which only the desktop typecheck has.
	const config = readFileSync(join(root, "electrobun.config.ts"), "utf8");
	expect(config).toContain('baseUrl: "https://github.com/Coding-M8s/timber-app/releases/latest/download",');
	expect(config).toContain("generatePatch: false,");
});

test("every action in every workflow is pinned to a commit", () => {
	const pinned = (step: Step) => {
		if (step.uses === undefined) return;
		// An action of this repository is at the checked out commit; what it uses must be pinned too.
		if (step.uses.startsWith("./")) localAction(step.uses).forEach(pinned);
		else expect(step.uses).toMatch(/^[\w.-]+\/[\w.-]+(\/[\w.-]+)?@[0-9a-f]{40}$/);
	};
	for (const name of ["ci.yml", "record.yml", "record-nightly.yml", "release.yml", "timings.yml"]) {
		for (const job of Object.values(workflow(name).jobs)) job.steps.forEach(pinned);
	}
});

test("CI and the release test with the Timber the app bundles", () => {
	const installs = (name: string) => Object.values(workflow(name).jobs)
		.flatMap(job => job.steps)
		.filter(step => step.name === "Install Timber");
	// In CI, the test shards and the WebKit browser tests.
	for (const [name, count] of [["ci.yml", 2], ["release.yml", 1]] as const) {
		const steps = installs(name);
		expect(steps).toHaveLength(count);
		for (const step of steps) {
			expect(step.run?.trim()).toBe("bun scripts/fetch-timber.ts --add-to-path");
			expect(step.env?.TIMBER_VERSION).toBeUndefined();
		}
	}
});

test("CI and the release fetch the pinned Chrome before the screenshot tests run", () => {
	for (const [name, job] of [["ci.yml", "test"], ["release.yml", "test-linux"]] as const) {
		const steps = workflow(name).jobs[job]!.steps;
		const fetched = steps.findIndex(step => step.name === "Fetch the pinned Chrome");
		const tests = steps.findIndex(step => step.run?.trim().startsWith("bun run test") === true);
		expect(steps[fetched]?.run?.trim()).toBe("bun scripts/fetch-chrome.ts");
		expect(fetched).toBeLessThan(tests);
		// Skipped only when the tests are.
		expect(steps[fetched]!.if).toBe(steps[tests]!.if);
	}
});

test("CI and the release start Chrome once, alone, before the tests start several at a time", () => {
	const warmUp = "timeout 120 google-chrome --headless=new --no-sandbox --no-first-run --disable-extensions --dump-dom about:blank";
	for (const [name, job] of [["ci.yml", "test"], ["release.yml", "test-linux"]] as const) {
		const steps = workflow(name).jobs[job]!.steps;
		const chrome = steps.findIndex(step => step.name === "Start Chrome once");
		const tests = steps.findIndex(step => step.run?.trim().startsWith("bun run test") === true);
		expect(steps[chrome]?.run?.trim()).toBe(warmUp);
		expect(chrome).toBeLessThan(tests);
		// Skipped only when the tests are.
		expect(steps[chrome]!.if).toBe(steps[tests]!.if);
	}
});

test("CI runs the tests in eight parallel shards with Timber installed, and check passes only when every shard, the build, Fallow, the desktop test, and the WebKit browser tests did", () => {
	const ci = workflow("ci.yml");
	const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
	expect(scripts.test).toBe("bun scripts/test.ts --parallel=4 --timeout=30000 --timings tests/timings.json");
	expect(scripts["test:serial"]).toBe("bun scripts/test.ts --isolate --timeout=30000");

	const shards = ci.jobs.test!;
	expect(shards.strategy).toEqual({ "fail-fast": false, matrix: { shard: [1, 2, 3, 4, 5, 6, 7, 8] } });
	const steps = runs(shards);
	const at = (command: string) => steps.findIndex(run => run.startsWith(command));
	expect(at("bun run test --shard=${{ matrix.shard }}/8")).toBe(steps.length - 1);
	// The shard's line coverage goes to the fallow job, and a shard with none
	// fails. Its files' measured durations are kept for refreshing tests/timings.json.
	expect(steps.at(-1)).toBe("bun run test --shard=${{ matrix.shard }}/8 --update-timings --coverage --coverage-reporter=lcov --coverage-dir=coverage");
	expect(shards.steps.at(-4)!.run?.trim()).toBe(steps.at(-1));
	const [lcov, timings, screens] = shards.steps.slice(-3);
	for (const upload of [lcov!, timings!, screens!]) expect(upload.uses).toStartWith("actions/upload-artifact@");
	expect(lcov!.with).toMatchObject({ name: "lcov-${{ matrix.shard }}", path: "coverage/lcov.info", "if-no-files-found": "error" });
	// After a failed test too, so that Fallow reports in the same run (issue 1268). The durations of such a run are not kept.
	expect(lcov!.if).toBe("${{ !cancelled() }}");
	expect(timings!.if).toBeUndefined();
	expect(timings!.with).toMatchObject({ name: "timings-${{ matrix.shard }}", path: "tests/timings.json", "if-no-files-found": "error", "retention-days": 14 });
	// A failed screenshot test's kept, current, and difference images (issue 928), from the shard that ran it.
	expect(screens!.if).toBe("failure()");
	expect(screens!.with).toMatchObject({ name: "screen-diffs-${{ matrix.shard }}", path: "artifacts/screen-diffs", "if-no-files-found": "ignore" });
	for (const uses of shards.steps.flatMap(candidate => candidate.uses === undefined ? [] : [candidate.uses])) expect(uses).toMatch(/@[0-9a-f]{40}$/);
	expect(at("bun scripts/fetch-timber.ts --add-to-path")).toBeGreaterThan(at("bun install"));
	expect(at("bun scripts/fetch-timber.ts --add-to-path")).toBeLessThan(at("bun run test"));
	expect(runs(ci.jobs.build!)).toEqual(["bun install --frozen-lockfile", "bun run typecheck", "bun run check:build"]);

	// The main ruleset requires "check" and "typecheck-desktop" by name.
	expect(ci.jobs["typecheck-desktop"]).toBeDefined();
	const check = ci.jobs.check!;
	expect(check.needs).toEqual(["test", "build", "fallow", "desktop", "webkit"]);
	expect(check.if).toBe("always()");
	expect(check.steps[0]!.env).toEqual({ RESULTS: "${{ join(needs.*.result, ' ') }}" });
	expect(check.steps[0]!.run).toContain('test "$result" = success || { echo "A required CI job finished with: $result" >&2; exit 1; }');
	expect(runs(ci.jobs["test-windows"]!)).toContain("bun run test");
});

test("CI's desktop job builds the app and starts it under xvfb on ubuntu-24.04, with WebKitGTK installed (issue 926)", () => {
	const job = workflow("ci.yml").jobs.desktop!;
	expect(job["runs-on"]).toBe("ubuntu-24.04");
	const steps = runs(job);
	expect(steps.at(-1)).toBe("bun run test:desktop");
	expect(aptPackages(job)).toEqual(["libwebkit2gtk-4.1-0", "libayatana-appindicator3-1", "libgl1-mesa-dri", "libxtst6", "xvfb"]);
	const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
	expect(scripts["test:desktop"]).toBe("bun scripts/test-desktop.ts");
});

test("CI's webkit job runs the listed browser tests, split across three runners, on WebKitGTK through WebKitWebDriver under xvfb on ubuntu-24.04, with Timber (issue 930)", () => {
	const job = workflow("ci.yml").jobs.webkit!;
	expect(job["runs-on"]).toBe("ubuntu-24.04");
	const steps = runs(job);
	expect(job.strategy).toEqual({ "fail-fast": false, matrix: { shard: [1, 2, 3] } });
	expect(steps.at(-1)).toBe("bun run test:webkit --shard=${{ matrix.shard }}/3");
	expect(steps).toContain("bun scripts/fetch-timber.ts --add-to-path");
	expect(aptPackages(job)).toEqual(["libwebkit2gtk-4.1-0", "webkit2gtk-driver", "libgl1-mesa-dri", "xvfb"]);
	const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
	expect(scripts["test:webkit"]).toBe("bun scripts/test-webkit.ts");
});

test("CI's fallow job audits a pull request against main and checks the whole repository, health included, on a pull request and on a push, with the pinned Fallow", () => {
	const ci = workflow("ci.yml");
	const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string>; devDependencies: Record<string, string> };
	expect(manifest.scripts["check:fallow"]).toBe("fallow --skip dupes --fail-on-issues");
	expect(manifest.scripts["check:fallow:quick"]).toBe("fallow --skip health,dupes --fail-on-issues");
	expect(manifest.devDependencies.fallow).toMatch(/^\d+\.\d+\.\d+$/);

	const job = ci.jobs.fallow!;
	// The audit compares with origin/main, so the checkout needs the history.
	expect(job.steps[0]!.uses).toStartWith("actions/checkout@");
	expect(job.steps[0]!.with).toEqual({ "fetch-depth": 0 });
	const step = (run: string) => job.steps.find(candidate => candidate.run?.trim() === run);
	expect(runs(job)[0]).toBe("bun install --frozen-lockfile");
	// Both score CRAP from the coverage of all eight shards, merged before either runs.
	expect(job.needs).toBe("test");
	const download = job.steps.findIndex(candidate => candidate.uses?.startsWith("actions/download-artifact@"));
	expect(job.steps[download]!.with).toEqual({ pattern: "lcov-*", path: "lcov" });
	const merge = job.steps.findIndex(candidate => candidate.run?.trim() === "bun scripts/lcov-to-istanbul.ts lcov/lcov-1/lcov.info lcov/lcov-2/lcov.info lcov/lcov-3/lcov.info lcov/lcov-4/lcov.info lcov/lcov-5/lcov.info lcov/lcov-6/lcov.info lcov/lcov-7/lcov.info lcov/lcov-8/lcov.info");
	expect(merge).toBeGreaterThan(download);
	// It runs after a failed shard too, unless the run is cancelled, and says then that the scores may be short. Said
	// before the merge, which fails the job when a shard left no coverage (issue 1268).
	expect(job.if).toBe("${{ !cancelled() }}");
	const warning = job.steps.findIndex(candidate => candidate.run?.startsWith("echo \"::warning::"));
	expect(job.steps[warning]!.if).toBe("needs.test.result != 'success'");
	expect(job.steps[warning]!.run).toContain("too low");
	expect(warning).toBeLessThan(merge);
	expect(step("bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json")?.if).toBe("github.event_name == 'pull_request'");
	// The full check runs on every event: a change can lower the coverage of a function in a file it does not touch.
	expect(step("bun run check:fallow --coverage coverage/coverage-final.json")).toBeDefined();
	expect(step("bun run check:fallow --coverage coverage/coverage-final.json")?.if).toBeUndefined();
	for (const run of ["bunx --no-install fallow audit", "bun run check:fallow"])
		expect(job.steps.findIndex(candidate => candidate.run?.startsWith(run))).toBeGreaterThan(merge);
	// Every action is pinned by its commit, as in the other jobs.
	for (const uses of job.steps.flatMap(candidate => candidate.uses === undefined ? [] : [candidate.uses])) expect(uses).toMatch(/@[0-9a-f]{40}$/);
});

test("every shard of a CI run reads the committed timings: none restores or downloads another (issue 1262)", () => {
	const ci = workflow("ci.yml");
	for (const name of ["test", "webkit"]) {
		const uses = ci.jobs[name]!.steps.flatMap(step => step.uses === undefined ? [] : [step.uses.split("@")[0]!]);
		expect(uses).not.toContain("actions/cache");
		expect(uses).not.toContain("actions/cache/restore");
		expect(uses).not.toContain("actions/download-artifact");
	}
	// The one local action those jobs use restores and saves only downloaded packages (issue 1483).
	const caches = localAction("./.github/actions/apt-install").filter(step => step.uses !== undefined);
	expect(caches.map(step => step.uses!.split("@")[0])).toEqual(["actions/cache/restore", "actions/cache/save"]);
	for (const step of caches) expect(step.with?.path).toBe("/tmp/apt-debs/*.deb");
});

test("a weekly run opens a pull request with the timings of the last green runs on main (issue 1262)", () => {
	const timings = workflow("timings.yml");
	expect(timings.on.schedule).toEqual([{ cron: "23 5 * * 1" }]);
	expect(Object.keys(timings.on)).toEqual(["schedule", "workflow_dispatch"]);
	expect(timings.permissions).toEqual({ actions: "read", contents: "write", "pull-requests": "write" });
	const job = timings.jobs.refresh!;
	expect(job.steps[0]!.with).toEqual({ ref: "main" });
	const [download, script, open] = runs(job);
	expect(download).toContain("gh run list --workflow ci.yml --branch main --event push --status success");
	expect(download).toContain("gh run download \"$id\" --pattern 'timings-*'");
	expect(script).toBe('bun scripts/refresh-timings.ts "$RUNNER_TEMP/runs"');
	expect(job.steps.find(step => step.run?.trim() === open)!.if).toBe("steps.refresh.outputs.changed == 'true'");
	expect(open).toContain("gh pr create");
});

test("every desktop build fetches and checks the pinned Timber before it builds", () => {
	const scripts = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
	for (const name of ["build", "build:canary"]) {
		const steps = scripts[name]!.split(" && ");
		expect(steps).toContain("bun scripts/fetch-timber.ts");
		// First: `electrobun prepare` already reads electrobun.config.ts, which looks for the fetched Timber.
		expect(steps[0]).toBe("bun scripts/fetch-timber.ts");
	}
	expect(release.on.pull_request).toMatchObject({ paths: expect.arrayContaining(["timber-pin.json", "scripts/fetch-timber.ts", "scripts/bundled-timber-copy.ts"]) });
});

test("a tag whose bundled Timber is not the newest release stops before the build", () => {
	const steps = release.jobs["build-linux"]!.steps;
	const checks = steps.filter(step => step.run?.trim() === "bun scripts/pin-timber.ts --check");
	expect(checks).toHaveLength(1);
	expect(checks[0]!.if).toBe("startsWith(github.ref, 'refs/tags/')");
	const at = (run: string) => steps.findIndex(step => step.run?.trim() === run);
	expect(steps.indexOf(checks[0]!)).toBeGreaterThan(at("bun install --frozen-lockfile"));
	expect(steps.indexOf(checks[0]!)).toBeLessThan(at("bun run build"));
});

test("a release build fails rather than ship without its Timber", () => {
	for (const name of builds) {
		const build = release.jobs[name]!.steps.filter(step => step.run?.trim() === "bun run build");
		expect(build).toHaveLength(1);
		expect(build[0]!.env?.TIMBER_APP_REQUIRE_BUNDLED_TIMBER).toBe("1");
	}
});
