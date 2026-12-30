import { createHash } from "node:crypto";

/** The id a pretend container has: whole, as Docker prints one, and the same for the same name. */
export const containerId = (name: string) => createHash("sha256").update(name).digest("hex");

/**
 * A stand-in `docker`, for `bunStandIn`, over the records of `inspect.txt` in
 * its folder, one JSON object a line in the shape `DOCKER_INSPECT_FORMAT` asks
 * for. It notes each call in `calls.log`, a line each. `ps` prints the ids and
 * `inspect` the records. `start`, `stop`, `restart`, and `rm` change them as
 * Docker 29 does: each container by itself, the ids that worked on standard
 * output, and why another did not on standard error with exit code 1. A record
 * with `stuck` refuses every action, saying that. With `fail.txt` there, every
 * call prints it on standard error and exits with 1.
 */
export const DOCKER_SCRIPT = `
const fs = require("node:fs");
const path = require("node:path");
const file = name => path.join(folder, name);
const [command, ...ids] = process.argv.slice(2);
fs.appendFileSync(file("calls.log"), process.argv.slice(2).join(" ") + "\\n");
if (fs.existsSync(file("fail.txt"))) { process.stderr.write(fs.readFileSync(file("fail.txt"), "utf8")); process.exit(1); }
let records = fs.readFileSync(file("inspect.txt"), "utf8").split("\\n").filter(Boolean).map(line => JSON.parse(line));
const changes = {
	start: record => ({ ...record, state: "running", ports: record.bindings }),
	restart: record => ({ ...record, state: "running", ports: record.bindings }),
	stop: record => ({ ...record, state: "exited", ports: {} }),
	rm: () => null,
};
if (command === "ps") process.stdout.write(records.map(record => record.id + "\\n").join(""));
else if (command === "inspect") process.stdout.write(records.map(record => JSON.stringify(record)).join("\\n"));
else {
	const failed = [];
	for (const id of ids) {
		const record = records.find(each => each.id === id);
		const why = !record ? "No such container: " + id : record.stuck ? record.stuck
			: command === "rm" && record.state === "running" ? 'cannot remove container "' + id + '": container is running: stop the container before removing or force remove' : null;
		if (why !== null) { failed.push("Error response from daemon: " + why + "\\n"); continue; }
		records = records.flatMap(each => each === record ? changes[command](record) ?? [] : each);
		process.stdout.write(id + "\\n");
	}
	fs.writeFileSync(file("inspect.txt"), records.map(record => JSON.stringify(record)).join("\\n"));
	process.stderr.write(failed.join(""));
	process.exitCode = failed.length === 0 ? 0 : 1;
}
`;
