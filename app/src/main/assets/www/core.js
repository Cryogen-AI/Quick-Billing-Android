// Quick Billing: talking to the phone (Android bridge) and the server, state, helpers.
"use strict";

const QB = {
	calls: {}, seq: 0,
	// Called by the Android side with the answer of an earlier call.
	done(id, result) { const c = this.calls[id]; delete this.calls[id]; c && c(result); },
	native(fn, ...args) {
		return new Promise((resolve) => { const id = String(++this.seq); this.calls[id] = resolve; window.Android[fn](id, ...args); });
	},
};
window.QB = QB;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (v) => { const n = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const plain = (html) => { const d = new DOMParser().parseFromString(String(html ?? ""), "text/html"); return (d.body.textContent || "").trim(); };
const clean = (n) => Math.round(num(n) * 1000) / 1000;

const store = {
	get(key, fallback = null) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } },
	set(key, value) { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* full */ } },
};

// The site the app signs in to, unless another one is typed under "Change site".
const LIVE_SITE = "https://cryogenai.frappe.cloud";

const BILL = "Billing", RECEIPT = "Stock Receipt";

const S = {
	server: "", user: "", full_name: "", manager: 0, companies: [], company: null, setup: {},
	tab: "home", period: "today", kind: BILL, stack: [],
};

/* ---- errors and calls ---- */

class ApiError extends Error {
	constructor(message, status) { super(message); this.status = status; }
	// The server may or may not have done the work.
	get unsure() { return !this.status || this.status >= 500 || this.status === 408; }
}

function error_text(body, status) {
	if (!status) return "No connection to the server. Check your internet and try again.";
	try {
		const list = JSON.parse(body._server_messages || "[]").map((m) => { try { return plain(JSON.parse(m).message); } catch (e) { return plain(m); } });
		if (list.length) return list.filter(Boolean).join("\n");
	} catch (e) { /* not JSON */ }
	if (body && typeof body.message === "string" && body.message) return plain(body.message);
	if (body && body.exception) return plain(String(body.exception).replace(/^[\w.]+(Error|Exception):\s*/, ""));
	if (status === 429) return "Too many tries. Wait a few minutes.";
	if (status === 403) return "You are not permitted to do this.";
	if (status === 404) return "Quick Billing was not found on this site. Update the quick_billing app on the server.";
	return `The server could not do this (error ${status}).`;
}

function unwrap(res) {
	let body = {};
	try { body = JSON.parse(res.body || "{}"); } catch (e) { /* HTML error page */ }
	if (res.status >= 200 && res.status < 300) return body.message;
	throw new ApiError(res.error || error_text(body, res.status), res.status);
}

async function api(method, args = {}) {
	try {
		return unwrap(await QB.native("call", method, JSON.stringify(args)));
	} catch (e) {
		if (e.status === 401) { signed_out("You were signed out. Please sign in again."); e.handled = true; }
		throw e;
	}
}
const capi = (method, args = {}) => api(method, { company: S.company, ...args });

/* ---- formats ---- */

function money(value, short) {
	const code = S.setup.currency || "INR";
	const v = num(value);
	const symbol = S.setup.currency_symbol || (code === "INR" ? "₹" : code + " ");
	const locale = code === "INR" ? "en-IN" : "en-US";
	const abs = Math.abs(v);
	const text = short && abs >= 100000
		? new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(abs)
		: new Intl.NumberFormat(locale, { minimumFractionDigits: Number.isInteger(clean(abs)) ? 0 : 2, maximumFractionDigits: 2 }).format(abs);
	return (v < 0 ? "−" : "") + symbol + text;
}
const qty = (v) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(num(v));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const days_ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const parse_date = (s) => new Date(String(s).replace(" ", "T").slice(0, 19) + (String(s).length <= 10 ? "T00:00:00" : ""));
const day_text = (s) => { const d = parse_date(s), t = iso(d); return t === days_ago(0) ? "Today" : t === days_ago(1) ? "Yesterday" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }); };
const time_text = (s) => parse_date(s).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---- icons ---- */

const ICONS = {
	home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z",
	bill: "M6 2.5h12V21l-3-1.8-3 1.8-3-1.8L6 21ZM9 8h6M9 12h6",
	box: "m12 2.5 9 4.700v9.600l-9 4.7-9-4.700V7.200ZM3 7.200l9 4.8 9-4.800M12 12v9.5",
	grid: "M4 4h6.5v6.5H4ZM13.5 4H20v6.5h-6.5ZM4 13.5h6.5V20H4ZM13.5 13.5H20V20h-6.5Z",
	list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
	more: "M5 12h.01M12 12h.01M19 12h.01",
	scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8.5v7M12 8.5v7M16 8.5v7",
	search: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20.5 20.5l-5-5",
	plus: "M12 5v14M5 12h14", minus: "M5 12h14", x: "M6 6l12 12M18 6 6 18", check: "m5 12.5 4.5 4.5L19 7.5",
	back: "M19 12H5M11 6l-6 6 6 6", next: "m9 6 6 6-6 6", down: "m6 9 6 6 6-6",
	whatsapp: "M4.5 19.5 5.7 16a7.5 7.5 0 1 1 2.6 2.5ZM9.5 9.500c0 3 2 5 5 5",
	user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5a7.5 7.5 0 0 1 15 0",
	truck: "M2.5 6h11v10h-11ZM13.5 10h4l3.5 3.5V16h-7.5M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
	print: "M7 8V3h10v5M7 17H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-3M7 14h10v7H7Z",
	share: "M12 15V3M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
	edit: "M4 20h4L19 9l-4-4L4 16ZM13 7l4 4", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
	mail: "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5ZM3.8 7.5l8.2 6 8.2-6",
	lock: "M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM8 10V7a4 4 0 0 1 8 0v3",
	globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18",
	chart: "M4 20V10M10 20V4M16 20v-8M21 20H3", shop: "M4 10v10h16V10M3 5h18l1 5H2ZM10 20v-5h4v5",
	sun: "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.400M17.6 17.6 19 19M5 19l1.4-1.400M17.6 6.4 19 5",
	out: "M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9", alert: "M12 3 2 20h20ZM12 10v4M12 17h.01",
	calendar: "M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4", torch: "M8 3h8v4l-2 3v11h-4V10L8 7ZM12 13v2", keyboard: "M3 6h18v12H3ZM7 10h.01M11 10h.01M15 10h.01M8 14h8",
};
const icon = (name, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/* ---- layers: toast, sheet, busy ---- */

/* ---- the subscription of the company (Billing Hub) ---- */

// An address of the site's payment page opens in the browser.
const open_plans = (url) => { if (!window.Android.openSite(String(url).replace(/^https?:\/\/[^/]+/, ""))) toast("No browser found on this phone.", "bad"); };
function sub_note() {
	const n = S.setup.subscription;
	if (!n || S.note_closed === n.message) return "";
	return `<div class="sub-note ${n.level === "stop" ? "stop" : ""}" role="status"><span class="grow">${esc(n.message)}</span><button class="btn small" data-act="plans">See plans</button><button class="round" data-act="close-note" aria-label="Close">${icon("x")}</button></div>`;
}

let toast_timer;
function toast(message, kind = "") {
	const pay = /\s*(https?:\/\/\S+\/billing-plan\S*)/.exec(message);
	if (pay) {
		sheet("Subscription", `<p class="lead">${esc(message.replace(pay[0], ""))}</p><div class="btn-row"><button class="btn ghost" data-act="sheet-close">Close</button><button class="btn" data-act="plans" data-url="${esc(pay[1])}">See plans</button></div>`);
		return;
	}
	const el = $("#toast");
	el.textContent = message;
	el.className = "show " + kind;
	clearTimeout(toast_timer);
	toast_timer = setTimeout(() => (el.className = ""), Math.max(2600, message.length * 55));
}
const fail = (e) => { if (!e || e.handled) return; if (!(e instanceof ApiError)) console.error(e); toast(e.message || "Something went wrong.", "bad"); };

// A panel from the bottom. Resolves with what close_sheet() is given (undefined = dismissed).
let sheet_state = null;
function sheet(title, html, ready) {
	close_sheet();
	return new Promise((resolve) => {
		const opener = document.activeElement;
		$("#layer").innerHTML = `<div class="shade" data-act="sheet-close"></div>
			<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
				<div class="sheet-head"><h2>${esc(title)}</h2><button class="round" data-act="sheet-close" aria-label="Close">${icon("x")}</button></div>
				<div class="sheet-body">${html}</div></div>`;
		$("#app").inert = true;
		sheet_state = { resolve, opener };
		ready && ready($("#layer .sheet"));
	});
}
function close_sheet(value) {
	if (!sheet_state) return false;
	const { resolve, opener } = sheet_state;
	sheet_state = null;
	$("#layer").innerHTML = "";
	$("#app").inert = false;
	opener && opener.isConnected && opener.focus({ preventScroll: true });
	resolve(value);
	return true;
}
function ask(title, message, yes, danger) {
	return sheet(title, `<p class="lead">${esc(message)}</p><div class="btn-row"><button class="btn ghost" data-act="sheet-close">Cancel</button>
		<button class="btn ${danger ? "danger" : ""}" data-act="sheet-yes">${esc(yes)}</button></div>`);
}

// A searchable list in a sheet; resolves with the chosen row.
function pick(title, load, { extra = "", empty = "Nothing found.", note } = {}) {
	let rows = [];
	return sheet(title, `<label class="search">${icon("search")}<input type="search" placeholder="Search" aria-label="Search" autocomplete="off"></label>${extra}<div class="pick"></div>`, (el) => {
		const input = $("input", el), list = $(".pick", el);
		let run = 0;
		const refresh = async () => {
			const mine = ++run;
			if (!rows.length) list.innerHTML = loading(3);
			try {
				const found = await load(input.value.trim());
				if (mine !== run || !list.isConnected) return;
				rows = found;
				list.innerHTML = rows.length ? rows.map((r, i) => `<button class="row" data-pick="${i}"><span class="grow"><b>${esc(r.label)}</b>${note && note(r) ? `<small>${esc(note(r))}</small>` : ""}</span></button>`).join("") : `<p class="empty">${esc(empty)}</p>`;
			} catch (e) { if (mine === run && list.isConnected) list.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
		};
		input.addEventListener("input", debounce(refresh, 250));
		list.addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) close_sheet(rows[b.dataset.pick]); });
		refresh();
	});
}

const loading = (n = 4) => `<div class="loading" aria-label="Loading">${'<div class="bone"></div>'.repeat(n)}</div>`;

// Runs work behind a button: spinner on it, and no second tap.
async function busy(button, work) {
	if (button.disabled) return;
	button.disabled = true;
	button.classList.add("busy");
	try { return await work(); } catch (e) { fail(e); } finally { button.disabled = false; button.classList.remove("busy"); }
}
