// Camera barcode scanner (zxing-cpp as WebAssembly, on the phone: no picture leaves it).
"use strict";

const Scanner = {
	stream: null, timer: null, on: null,
	load() {
		return (this.loading ||= new Promise((resolve, reject) => {
			const s = document.createElement("script");
			s.src = "vendor/zxing.js";
			s.onload = () => {
				ZXingWASM.prepareZXingModule({ overrides: { locateFile: (f) => (f.endsWith(".wasm") ? "vendor/zxing_reader.wasm" : f) } });
				resolve();
			};
			s.onerror = () => { this.loading = null; reject(new Error("The scanner could not start.")); };
			document.head.append(s);
		}));
	},

	// once: resolves with one code. Otherwise on_code(code) -> text shown under the picture, until closed.
	open({ title = "Scan barcode", once = false, on_code } = {}) {
		return new Promise((resolve) => {
			this.close();
			const el = document.createElement("div");
			el.className = "scanner";
			el.setAttribute("role", "dialog");
			el.setAttribute("aria-label", title);
			el.innerHTML = `<video playsinline muted></video><div class="scan-frame"><i></i></div>
				<div class="scan-top"><button class="round" data-act="scan-close" aria-label="Close">${icon("x")}</button><b>${esc(title)}</b><button class="round" data-act="scan-torch" aria-label="Light" hidden>${icon("torch")}</button></div>
				<div class="scan-foot"><p role="status">Point the camera at a barcode</p>${once ? "" : '<button class="btn" data-act="scan-close">Done</button>'}</div>`;
			document.body.append(el);
			this.el = el;
			this.finish = (value) => resolve(value);
			this.run(once, on_code).catch((e) => {
				const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
				this.say(denied ? "Camera permission is off. Allow it in Android Settings > Apps > Quick Billing." : "The camera could not start.", "bad");
			});
		});
	},

	say(text, kind = "") { const p = this.el && $(".scan-foot p", this.el); if (p) { p.textContent = text; p.className = kind; } },

	async run(once, on_code) {
		const el = this.el;
		const [stream] = await Promise.all([
			navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } }),
			this.load(),
		]);
		if (this.el !== el) return stream.getTracks().forEach((t) => t.stop());
		this.stream = stream;
		const video = $("video", el);
		video.srcObject = stream;
		await video.play();
		const track = stream.getVideoTracks()[0];
		if (track.getCapabilities && track.getCapabilities().torch) $("[data-act=scan-torch]", el).hidden = false;
		const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
		let last = "", last_at = 0;
		const look = async () => {
			if (this.el !== el) return;
			try {
				const w = video.videoWidth, h = video.videoHeight;
				if (w && h) {
					const scale = Math.min(1, 1000 / Math.max(w, h));
					canvas.width = w * scale; canvas.height = h * scale;
					ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
					const found = await ZXingWASM.readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
						formats: ["EAN-13", "EAN-8", "UPC-A", "UPC-E", "Code128", "Code39", "ITF", "QRCode", "DataMatrix"], tryHarder: true, maxNumberOfSymbols: 1,
					});
					const code = found[0] && found[0].text.trim(), now = Date.now();
					if (code && this.el === el && (code !== last || now - last_at > 2000)) {
						last = code; last_at = now;
						window.Android.beep();
						if (once) return this.close(code);
						this.say("…");
						const { text, bad } = await on_code(code);
						this.say(text, bad ? "bad" : "good");
						last_at = Date.now();
					} else if (code && code === last) last_at = now; // still in view: count it once
				}
			} catch (e) { console.error(e); }
			this.timer = setTimeout(look, 120);
		};
		look();
	},

	async torch() {
		const t = this.stream && this.stream.getVideoTracks()[0];
		if (t) { this.lit = !this.lit; try { await t.applyConstraints({ advanced: [{ torch: this.lit }] }); } catch (e) { /* no light */ } }
	},

	close(value) {
		if (!this.el) return false;
		clearTimeout(this.timer);
		this.stream && this.stream.getTracks().forEach((t) => t.stop());
		this.stream = null; this.lit = false;
		this.el.remove(); this.el = null;
		this.finish && this.finish(value);
		return true;
	},
};
window.addEventListener("load", () => start());
window.Scanner_close = () => Scanner.close(); // MainActivity.onPause
