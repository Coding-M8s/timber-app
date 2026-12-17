import sherpa from "sherpa-onnx-node";
console.log("loaded", sherpa.version, Object.keys(sherpa).filter(k => /Offline(Recog|Stream)/.test(k)));
