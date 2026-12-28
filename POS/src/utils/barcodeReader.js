//// Neoffice — added file (no upstream equivalent). The camera's barcode reader of the shop scan (lot 2). The browser's own
//// reader (BarcodeDetector: Chrome on Android) where it exists; else zxing, loaded only by the page that asks for it (Safari
//// on an iPhone has no BarcodeDetector). A code read again within two seconds counts once: a phone held over a label reads
//// it many times a second. The till's own code (a QR code) is read by it too, by a page that aims at nothing else (`qr`, 28.12.2026).

export const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"];
export const REPEAT_MS = 2000;
// The back camera when there is one; the reader decodes about five frames a second
const CAMERA = { video: { facingMode: { ideal: "environment" } }, audio: false };
// The till's code is read off a screen, from an arm's length: more pixels than a label under the nose
const CAMERA_FOR_A_CODE = { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
const FRAME_MS = 200;

/** `onCode`, called once for a code read over and over: again only after `ms`, or for another code. */
export function onceEvery(onCode, ms = REPEAT_MS, now = () => Date.now()) {
	let last = { code: null, at: 0 };
	return (code) => {
		const at = now();
		if (!code || (code === last.code && at - last.at < ms)) return false;
		last = { code, at };
		onCode(code);
		return true;
	};
}

/** The browser's own reader, for the formats asked that it reads (the shop's labels by default); null where it has none. */
export async function nativeDetector(asked = FORMATS) {
	if (typeof window === "undefined" || !("BarcodeDetector" in window)) return null;
	try {
		const supported = await window.BarcodeDetector.getSupportedFormats();
		const formats = asked.filter((format) => supported.includes(format));
		return formats.length ? new window.BarcodeDetector({ formats }) : null;
	} catch {
		return null;
	}
}

/**
 * Open the camera into `video` and call `onCode(text)` for each label read: {stop()}. Rejects when the page may not use the
 * camera (refused, none, an insecure page): the page then offers to type the code. `qr`: the till's QR code, and nothing else.
 */
export async function startReader(video, onCode, { qr = false } = {}) {
	const emit = onceEvery(onCode);
	const camera = qr ? CAMERA_FOR_A_CODE : CAMERA;
	const detector = await nativeDetector(qr ? ["qr_code"] : FORMATS);
	if (detector) {
		const stream = await navigator.mediaDevices.getUserMedia(camera);
		video.srcObject = stream;
		await video.play();
		let running = true;
		const frame = async () => {
			if (!running) return;
			try {
				const found = await detector.detect(video);
				if (found && found.length) emit(found[0].rawValue);
			} catch {
				// A frame the reader could not read: the next one
			}
			if (running) setTimeout(frame, FRAME_MS);
		};
		frame();
		return {
			stop() {
				running = false;
				stream.getTracks().forEach((track) => track.stop());
				video.srcObject = null;
			},
		};
	}
	const { BrowserMultiFormatReader, BrowserQRCodeReader } = await import("@zxing/browser");
	const reader = qr ? new BrowserQRCodeReader() : new BrowserMultiFormatReader();
	const controls = await reader.decodeFromConstraints(camera, video, (result) => {
		if (result) emit(result.getText());
	});
	return {
		stop() {
			controls.stop();
		},
	};
}
