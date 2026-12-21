/** sherpa-onnx's JavaScript, which loads the prebuilt files of its platform's package beside it. */
export const SPEECH_ENGINE_PACKAGE = "sherpa-onnx-node";

/** The npm package with sherpa-onnx's prebuilt files for a platform. Not every platform has one. */
export function speechEnginePackage(platform: string, arch: string): string {
	return `sherpa-onnx-${platform === "win32" ? "win" : platform}-${arch}`;
}
