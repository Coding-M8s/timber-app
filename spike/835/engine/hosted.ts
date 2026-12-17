// Throwaway: does the addon load and transcribe under this Bun on this platform? Not a speed measurement.
import { cpus } from "node:os";
const [model, clip] = process.argv.slice(2) as [string, string];
const config = { transducer: { encoder: `${model}/encoder.int8.onnx`, decoder: `${model}/decoder.int8.onnx`, joiner: `${model}/joiner.int8.onnx` }, tokens: `${model}/tokens.txt`, modelType: "nemo_transducer" };
console.log(process.platform, process.arch, "Bun", Bun.version, cpus()[0]?.model, cpus().length);
const child = Bun.spawn([process.execPath, `${import.meta.dir}/resident.ts`, JSON.stringify(config), "4"], { stdin: "pipe", stdout: "inherit", stderr: "inherit" });
for (let i = 0; i < 3; i++) child.stdin.write(`${clip}\n`);
child.stdin.end();
console.log("exit", await child.exited);
