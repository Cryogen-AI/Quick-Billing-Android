// Quick Billing: the screens. Buttons carry data-act="name"; ACT[name] runs on tap.
"use strict";

const TABS = [["home", "Home", "home"], ["bill", "Billing", "bill"], ["stock", "Stock", "box"], ["entries", "History", "list"], ["more", "More", "more"]];
const PERIODS = [["today", "Today"], ["week", "7 days"], ["month", "Month"], ["year", "Year"]];
const ACT = {};
const app = $("#app");

/* ================= start, sign in ================= */

async function start() {
	const info = JSON.parse(window.Android.info());
	Object.assign(S, { server: info.server, version: info.version });
	apply_theme();
	if (!info.signed_in) { login_screen(); return QB.link(); }
	const saved = store.get("session");
	if (saved) { set_session(saved); } else app.innerHTML = `<main class="page">${loading(5)}</main>`;
	try {
		if (saved && S.company) await load_company(true);
		const fresh = await api("session");
		set_session(fresh);
		if (!saved || !S.setup.configured) await load_company();
		else load_company().catch(() => {});
	} catch (e) {
		if (e.handled) return;
		if (!saved || !S.setup.configured) return offline_screen(e.message);
		toast(e.message, "bad");
	}
	shell();
	resume_pending();
}

function set_session(data) {
	const { token, ...keep } = data; // the token itself stays in Android's key store
	Object.assign(S, { user: keep.user, full_name: keep.full_name, manager: keep.manager, companies: keep.companies });
	const last = store.get("company:" + keep.user);
	S.company = keep.companies.includes(last) ? last : keep.default_company;
	store.set("session", keep);
}

async function load_company(cached) {
	if (!S.company) { S.setup = {}; return; }
	const key = `setup:${S.server}:${S.user}:${S.company}`;
	if (cached) { S.setup = store.get(key, {}); return; }
	S.setup = await capi("company_setup");
	store.set(key, S.setup);
}

function offline_screen(message) {
	app.innerHTML = `<main class="page center">${icon("alert", "big")}<h1>Can't open Quick Billing</h1><p class="lead">${esc(message)}</p>
		<button class="btn" data-act="restart">Try again</button><button class="btn ghost" data-act="signout">Sign out</button></main>`;
}
ACT.restart = () => start();

function signed_out(message) {
	window.Android.signOut();
	store.set("session", null);
	Scanner.close(); close_sheet();
	$("#toast").className = "";
	S.stack = []; S.tab = "home";
	login_screen(message);
}

const field = (name, label, { value = "", type = "text", ico, hint, attrs = "", after = "" } = {}) => `<div class="field"><label for="f-${name}">${esc(label)}</label>
	<div class="input ${ico ? "has-icon" : ""}">${ico ? icon(ico) : ""}<input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${attrs}>${after}</div>${hint ? `<small>${esc(hint)}</small>` : ""}</div>`;
const form_data = (form) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()]));

function login_screen(message) {
	const site = S.server || store.get("last_server", "") || LIVE_SITE, live = site === LIVE_SITE;
	app.innerHTML = `<main class="login"><div class="login-art" aria-hidden="true"></div>
		<header><div class="logo"><img src="cryogen-tile.webp" alt=""><div><b>Cryogen.<span>AI</span></b><small>Intelligence. Automated.</small></div></div>
			<p class="headline">Your business,<br><span>one sign-in</span> away</p></header>
		<section><h1>Welcome back</h1><p class="lead">Sign in to your counter.</p>
		<form class="card" data-submit="login" novalidate>
			<p class="banner ${message ? "" : "hidden"}" role="alert">${esc(message)}</p>
			<div class="site-field ${live ? "hidden" : ""}">${field("server", "Site address", { value: site, ico: "globe", type: "url", attrs: 'placeholder="yourshop.example.com" autocapitalize="none" autocomplete="url" spellcheck="false" inputmode="url"' })}</div>
			${field("usr", "Email or Username", { value: store.get("last_user", ""), ico: "user", attrs: 'autocapitalize="none" autocomplete="username" spellcheck="false"' })}
			${field("pwd", "Password", { ico: "lock", type: "password", attrs: 'autocomplete="current-password"', after: '<button type="button" class="text-btn" data-act="show-password">Show</button>' })}
			<button class="btn big" type="submit">Login ${icon("next")}</button>
			${live ? `<p class="site-line">${icon("globe")}<span>${esc(site.replace("https://", ""))}</span><button type="button" class="text-btn" data-act="change-site">Change site</button></p>` : ""}
		</form><div id="google"></div><p class="powered"><span>Powered by <b>Cryogen.AI</b></span></p></section></main>`;
	offer_google(site);
	$("#f-server").addEventListener("change", (e) => { $("#google").innerHTML = ""; offer_google(e.target.value.trim()); });
}
/* ---- Continue with Google: signs in, or makes a new shop on the site's /start page ---- */

// The button shows only when the site has Google set up.
async function offer_google(site) {
	try {
		const on = unwrap(await QB.native("site", site)), box = $("#google");
		if (!box || !on.google) return;
		box.innerHTML = `<p class="or"><span>or</span></p><button class="btn ghost big" data-act="google"><img src="google.svg" alt="">Continue with Google</button>${on.signup ? '<p class="new-here">New here? This also makes your shop, with a free trial.</p>' : ""}`;
	} catch (e) { /* no answer: the password form says so when it is used */ }
}
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
ACT.google = (b) => busy(b, async () => {
	// Only this phone knows the secret; the site gets its fingerprint (PKCE).
	const server = $("#f-server").value.trim(), verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
	const device = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
	store.set("google", { server, verifier, at: Date.now() });
	const r = await QB.native("browse", server, `/start?app=quick_billing&device=${device}`);
	if (r.error) { store.set("google", null); toast(r.error, "bad"); }
});
// The browser opened the app again.
QB.link = async () => {
	const code = /[?&]code=([\w-]+)/.exec(window.Android.takeLink() || ""), kept = store.get("google");
	if (!code || !kept || JSON.parse(window.Android.info()).signed_in) return;
	store.set("google", null);
	app.innerHTML = `<main class="page center"><p class="lead">Signing in…</p>${loading(3)}</main>`;
	try {
		await signed_in(unwrap(await QB.native("login", kept.server, JSON.stringify({ google_code: code[1], verifier: kept.verifier }))));
	} catch (e) {
		if (!e.handled) login_screen(e.status === 401 ? "This sign-in has expired. Press Continue with Google again." : e.message);
	}
};

ACT["show-password"] = (b) => { const i = $("#f-pwd"); const show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? "Hide" : "Show"; };

ACT["change-site"] = (b) => { b.closest("p").remove(); $(".site-field").classList.remove("hidden"); $("#f-server").select(); };

async function signed_in(res) {
	S.server = JSON.parse(window.Android.info()).server;
	store.set("last_server", S.server);
	set_session(res);
	await load_company();
	S.stack = []; S.tab = "home"; S.period = "today";
	shell();
	resume_pending();
}

const SUBMIT = {};
SUBMIT.login = async (form, extra = {}) => {
	const data = form_data(form), banner = $(".banner", form);
	data.pwd = form.pwd.value; // spaces can be part of a password
	const say = (text) => { banner.textContent = text; banner.classList.toggle("hidden", !text); };
	say("");
	if (!data.server || !data.usr || !data.pwd) return say("Fill in the site address, your username and password.");
	try {
		const res = unwrap(await QB.native("login", data.server, JSON.stringify({ usr: data.usr, pwd: data.pwd, ...extra })));
		if (res.otp_required) {
			const code = await sheet("Verification code", `<form data-submit="otp"><p class="lead">${esc(res.prompt)}</p>${field("otp", "Code", { attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="8"' })}<button class="btn big">Verify</button></form>`, (el) => $("input", el).focus());
			return code ? SUBMIT.login(form, { otp: code, tmp_id: res.tmp_id }) : undefined;
		}
		store.set("last_user", data.usr);
		await signed_in(res);
	} catch (e) {
		if (e.handled) return;
		if (!(e instanceof ApiError)) console.error(e);
		say(e.status === 401 && /invalid login|incorrect password/i.test(e.message) ? "Wrong username or password." : e.message);
	}
};
SUBMIT.otp = (form) => close_sheet(form_data(form).otp);

/* ================= frame ================= */

function shell() {
	if (!S.companies.length || !S.setup.configured) {
		app.innerHTML = `<main class="page center">${icon("shop", "big")}<h1>No shop to bill for</h1>
			<p class="lead">Ask your administrator to fill in Quick Entry Settings for your company, or to give you access to it.</p>
			<button class="btn" data-act="restart">Try again</button><button class="btn ghost" data-act="signout">Sign out</button></main>`;
		return;
	}
	app.innerHTML = `<div class="frame"><div id="view"></div><nav aria-label="Main">${TABS.map(([id, label, ic]) => `<button data-act="tab" data-tab="${id}">${icon(ic)}<span>${label}</span></button>`).join("")}</nav></div>`;
	draw();
}
const view = () => $("#view");
const VIEWS = {};
// Every screen has its own number: an answer that arrives after the user left is dropped.
let screen_no = 0;
function draw() {
	const no = ++screen_no;
	const top = S.stack[S.stack.length - 1];
	const v = view();
	if (!v) return;
	v.scrollTop = 0;
	$(".frame").classList.toggle("sub", !!top);
	$$("nav button").forEach((b) => (b.dataset.tab === S.tab && !top ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
	const [name, args] = top || [S.tab, {}];
	VIEWS[name](v, args, () => no === screen_no);
}
const go = (name, args = {}) => { S.stack.push([name, args]); draw(); };
const back = () => { if (S.stack.length) { S.stack.pop(); draw(); return true; } return false; };
const open_tab = (tab) => { S.stack = []; S.tab = tab; draw(); };
ACT.tab = (b) => open_tab(b.dataset.tab);
ACT.back = () => back();

// Android's back button. false = leave the app.
QB.back = () => {
	if (Scanner.close() || close_sheet() || back()) return true;
	if (view() && S.tab !== "home") { open_tab("home"); return true; }
	return false;
};

const sub_head = (title, right = "") => `<header class="bar"><button class="round" data-act="back" aria-label="Back">${icon("back")}</button><h1>${esc(title)}</h1>${right}</header>`;
const picture = (row) => {
	const src = String(row.image || "");
	const name = row.item_name || row.item_code || "?";
	const color = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
	const url = /^https?:/.test(src) ? src : src.startsWith("/files/") || src.startsWith("/assets/") ? S.server + src : "";
	return `<span class="pic c${color}">${esc(name.trim()[0] || "?")}${url ? `<img src="${esc(encodeURI(decodeURI_safe(url)))}" alt="" loading="lazy">` : ""}</span>`;
};
const decodeURI_safe = (u) => { try { return decodeURI(u); } catch (e) { return u; } };
document.addEventListener("error", (e) => { if (e.target.matches && e.target.matches(".pic img")) e.target.remove(); }, true);
const stock_chip = (r, low) => {
	if (r.is_stock_item === 0) return "";
	const a = num(r.available_qty), cls = a <= 0 ? "red" : a <= num(low) ? "amber" : "green";
	return `<span class="chip ${cls}">${a <= 0 ? (a < 0 ? `${qty(a)} short` : "Out of stock") : `${qty(a)} in stock`}</span>`;
};
const error_box = (e, act = "redraw") => `<div class="empty">${icon("alert", "big")}<p>${esc(e.message)}</p><button class="btn small ghost" data-act="${act}">Try again</button></div>`;
ACT.redraw = () => draw();

/* ================= home ================= */

VIEWS.home = async (v, _args, live) => {
	const hour = new Date().getHours();
	const hello = hour >= 4 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
	v.innerHTML = `<header class="top"><img class="mark" src="cryogen-mark.webp" alt="Cryogen.AI"><div class="grow"><small>${hello}</small><h1>${esc(S.full_name)}</h1></div>
			<button class="company" data-act="company" ${S.companies.length < 2 ? "disabled" : ""}>${icon("shop")}<span>${esc(S.setup.company_name || S.company)}</span>${S.companies.length > 1 ? icon("down") : ""}</button></header>${sub_note()}
		<div class="pad"><div class="seg" role="group" aria-label="Period">${PERIODS.map(([id, l]) => `<button data-act="period" data-id="${id}" aria-pressed="${id === S.period}">${l}</button>`).join("")}</div>
		<div id="dash">${loading(4)}</div></div>`;
	try {
		const d = await capi("dashboard", { period: S.period });
		if (!live()) return;
		const t = d.totals, p = d.previous;
		const change = p.amount ? ((t.amount - p.amount) / p.amount) * 100 : null;
		const before = { today: "yesterday", week: "the 7 days before", month: "the same days last month", year: "the same part of last year" }[S.period];
		$("#dash").innerHTML = `
			<section class="hero"><small>${d.own_only ? "Your sales" : "Sales"}, before tax</small><strong>${money(t.amount)}</strong>
				<p>${change == null ? (t.amount ? `No sales ${esc(before)}` : "No sales yet") : `<b class="delta">${change >= 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(0)}%</b> against ${esc(before)}`}</p>${bars(d.series, d.by)}</section>
			<section class="stats"><div><small>Bills</small><b>${qty(t.bills)}</b></div><div><small>Items sold</small><b>${qty(t.qty)}</b></div>
				<div><small>${S.manager ? "Gross profit" : "Average bill"}</small><b>${money(S.manager ? t.profit : t.bills ? t.amount / t.bills : 0, true)}</b></div></section>
			<section class="quick"><button data-act="new" data-kind="${BILL}">${icon("bill")}New bill</button><button data-act="new" data-kind="${RECEIPT}">${icon("truck")}Receive stock</button><button data-act="item-new">${icon("plus")}Add item</button></section>
			${d.low_stock ? `<button class="notice" data-act="tab" data-tab="stock">${icon("alert")}<span class="grow">${d.low_stock} ${d.low_stock === 1 ? "item is" : "items are"} low or out of stock</span>${icon("next")}</button>` : ""}
			${d.top_items.length ? `<h2>Best sellers</h2><section class="card list">${d.top_items.map((r) => `<div class="row">${picture(r)}<span class="grow"><b>${esc(r.item_name)}</b><small>${qty(r.qty)} ${esc(r.uom)} sold</small></span><b>${money(r.amount)}</b></div>`).join("")}</section>` : ""}
			${d.payment_modes.length ? `<h2>Payments</h2><section class="card list">${d.payment_modes.map((r) => `<div class="row"><span class="grow"><b>${esc(r.mode)}</b><small>${r.bills} ${r.bills === 1 ? "bill" : "bills"}</small></span><b>${money(r.amount)}</b></div>`).join("")}</section>` : ""}
			<h2>Latest</h2>${d.activity.length ? `<section class="card list">${d.activity.map(entry_row).join("")}</section>` : '<p class="empty">Bills and receipts will show here.</p>'}`;
	} catch (e) { if (live()) $("#dash").innerHTML = error_box(e); }
};
ACT.period = (b) => { S.period = b.dataset.id; draw(); };
ACT.new = (b) => { S.group = ""; S.kind = b.dataset.kind; open_tab("bill"); };

function bars(series, by) {
	if (!series || series.length < 2) return "";
	const top = Math.max(...series.map((s) => num(s.amount)), 1);
	const label = (s) => { const d = parse_date(s.date); return by === "hour" ? d.toLocaleTimeString("en-US", { hour: "numeric" }) : by === "month" ? d.toLocaleDateString("en-GB", { month: "short" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
	return `<div class="bars" role="img" aria-label="Sales by ${esc(by)}, highest ${esc(money(top))}">${series.map((s) => `<i style="height:${Math.max(2, (num(s.amount) / top) * 100)}%"></i>`).join("")}</div>
		<div class="axis"><span>${esc(label(series[0]))}</span><span>${esc(label(series[series.length - 1]))}</span></div>`;
}

function entry_row(r) {
	const bill = r.entry_type === BILL, off = r.docstatus === 2;
	return `<button class="row ${off ? "off" : ""}" data-act="entry" data-name="${esc(r.name)}"><span class="pic ${bill ? "c0" : "c1"}">${icon(bill ? "bill" : "truck")}</span>
		<span class="grow"><b>${esc((bill ? r.customer_name : r.supplier_name) || (bill ? "Customer" : "Stock receipt"))}</b><small>${esc(day_text(r.creation))}, ${esc(time_text(r.creation))}${off ? " · Cancelled" : bill ? ` · ${esc(r.mode_of_payment || "Pay Later")}` : ` · ${qty(r.total_qty)} received`}</small></span>
		<b>${money(num(r.rounded_total) || num(r.grand_total) || r.total)}</b></button>`;
}

ACT.company = async () => {
	const r = await pick("Company", async (txt) => S.companies.filter((c) => c.toLowerCase().includes(txt.toLowerCase())).map((c) => ({ value: c, label: c })));
	if (!r || r.value === S.company) return;
	const old = [S.company, S.setup];
	S.company = r.value;
	try { await load_company(); store.set("company:" + S.user, S.company); draw(); } catch (e) { [S.company, S.setup] = old; fail(e); }
};

/* ================= bill / receive ================= */

const cart_key = (kind) => `cart:${S.server}:${S.user}:${S.company}:${kind}`;
const new_cart = (kind) => (kind === BILL
	? { items: [], customer: S.setup.customer || "", customer_name: S.setup.customer_name || S.setup.customer || "", mode: S.setup.default_mode_of_payment || "" }
	: { items: [], supplier: "", supplier_name: "", invoice: "", date: "" });
const cart = (kind = S.kind) => store.get(cart_key(kind)) || new_cart(kind);
const save_cart = (c, kind = S.kind) => store.set(cart_key(kind), c);
const before_tax = () => (S.setup.rates_include_tax ? "Tax included" : "Before tax");
const cart_total = (c) => c.items.reduce((sum, r) => sum + num(r.qty) * num(r.rate), 0);
const cart_line = (c, code) => c.items.find((r) => r.item_code === code);

/* The bill's customer: choose, add a new one, WhatsApp number. On the items and on the review screen. */
const party_html = (c) => `<div class="party"><button class="who" data-act="customer" aria-label="Customer: ${esc(c.customer_name || "none")}">${icon("user")}<span>${esc(c.customer_name || "Customer")}</span>${icon("next")}</button>
	<button class="plus" data-act="customer-add" aria-label="New customer">${icon("plus")}</button>
	<label class="wa">${icon("whatsapp")}<input id="f-phone" type="tel" inputmode="tel" maxlength="20" autocomplete="off" placeholder="WhatsApp" aria-label="WhatsApp number" value="${esc(c.phone || "")}"></label></div>`;
const bind_phone = () => { const el = $("#f-phone"); el && el.addEventListener("input", () => { const now = cart(BILL); now.phone = el.value.trim(); save_cart(now, BILL); }); };
function paint_party() {
	const el = $("#party");
	if (!el || document.activeElement === $("#f-phone")) return; // not while the number is typed
	el.innerHTML = party_html(cart(BILL));
	bind_phone();
}

function put(row, change, kind = S.kind) {
	const c = cart(kind);
	let line = cart_line(c, row.item_code);
	if (!line) c.items.push((line = { item_code: row.item_code, item_name: row.item_name, uom: row.uom || row.stock_uom, rate: num(row.rate), qty: 0, image: row.image, available_qty: num(row.available_qty), is_stock_item: row.is_stock_item ?? 1 }));
	line.qty = clean(num(line.qty) + change);
	if (line.qty <= 0) c.items = c.items.filter((r) => r !== line);
	save_cart(c, kind);
	return line;
}
// The customer's own price, when there is one (never over a rate typed by hand).
async function customer_rates(c, only) {
	if (S.kind !== BILL || !c.customer || (only && c.customer === S.setup.customer)) return;
	const kind = S.kind;
	await Promise.all(c.items.filter((r) => !r.typed && (!only || r.item_code === only)).map(async (r) => {
		try {
			const d = await capi("item_rate", { item_code: r.item_code, customer: c.customer });
			const now = cart(kind), line = cart_line(now, r.item_code);
			if (line && !line.typed && now.customer === c.customer && (d.customer_rate || !only) && num(d.rate)) { line.rate = d.rate; save_cart(now, kind); }
		} catch (e) { /* keeps the list price */ }
	}));
}

VIEWS.bill = (v, _args, live) => {
	const editing = cart().editing;
	v.innerHTML = `<header class="sticky"><div class="seg" role="group" aria-label="Type">${[[BILL, "Sell"], [RECEIPT, "Receive stock"]].map(([k, l]) => `<button data-act="kind" data-kind="${k}" aria-pressed="${k === S.kind}">${l}</button>`).join("")}</div>
			${S.kind === BILL ? '<div id="party"></div>' : ""}
			<div class="find"><label class="search">${icon("search")}<input id="find" type="search" placeholder="Search item or barcode" aria-label="Search item or barcode" autocomplete="off" enterkeyhint="search"></label>
			<button class="scan-btn" data-act="scan-add" aria-label="Scan barcode">${icon("scan")}</button>
			<button class="look-btn" data-act="look" aria-label="${look() === "grid" ? "Show as list" : "Show as grid"}">${icon(look() === "grid" ? "list" : "grid")}</button></div>
			<div class="chips" id="groups"></div></header>
		${editing ? `<p class="notice static">${icon("edit")}<span class="grow">Editing ${esc(editing)}</span><button class="text-btn" data-act="stop-edit">Stop</button></p>` : ""}
		<div class="pad" id="catalog">${loading(6)}</div><div id="cartbar"></div>`;
	let rows = [], more = false, run = 0;
	const list = $("#catalog"), input = $("#find");
	const tile = (r, i, line) => `<div class="tile ${line ? "on" : ""}"><button class="tile-main" data-act="add" data-i="${i}" aria-label="Add ${esc(r.item_name)}">${picture(r)}<b>${esc(r.item_name)}</b>${stock_chip(r, v.low) || "<small>No stock kept</small>"}</button>
		<div class="tile-foot">${line ? stepper(r.item_code, line.qty) : `<span>${money(r.rate)}</span><button class="add" data-act="add" data-i="${i}" aria-label="Add ${esc(r.item_name)}">${icon("plus")}</button>`}</div></div>`;
	const paint = () => {
		const c = cart(), grid = look() === "grid";
		list.innerHTML = rows.length ? `<section class="${grid ? "tiles" : "card list"}">${rows.map((r, i) => {
			const line = cart_line(c, r.item_code);
			if (grid) return tile(r, i, line);
			return `<div class="row item ${line ? "on" : ""}"><button class="tap" data-act="add" data-i="${i}" aria-label="Add ${esc(r.item_name)}">${picture(r)}<span class="grow"><b>${esc(r.item_name)}</b><small>${money(line ? line.rate : r.rate)} / ${esc(r.uom)}</small>${stock_chip(r, v.low)}</span></button>
				${line ? stepper(r.item_code, line.qty) : `<button class="add" data-act="add" data-i="${i}" aria-label="Add ${esc(r.item_name)}">${icon("plus")}</button>`}</div>`;
		}).join("")}</section>${more ? '<button class="btn ghost" data-act="more-items">Show more</button>' : ""}`
			: `<div class="empty">${icon("box", "big")}<p>${input.value ? `No item matches “${esc(input.value)}”.` : "No items yet."}</p><button class="btn small" data-act="item-new" data-name="${esc(input.value)}">Add item</button></div>`;
		cart_bar();
	};
	const load = async (extend) => {
		const mine = ++run;
		try {
			const res = await capi("catalog", { entry_type: S.kind, txt: input.value.trim(), start: extend ? rows.length : 0, item_group: S.group || null });
			if (mine !== run || !live()) return res;
			v.low = res.low_stock_qty; rows = extend ? rows.concat(res.rows) : res.rows; more = res.more;
			paint();
			return res;
		} catch (e) { if (mine === run && live() && !e.handled) list.innerHTML = error_box(e); }
	};
	v.paint = paint; v.rows = () => rows; v.more = () => load(true);
	input.addEventListener("input", debounce(() => live() && load(), 250));
	// A Bluetooth / USB barcode scanner types the code and presses Enter.
	input.addEventListener("keydown", async (e) => {
		if (e.key !== "Enter") return;
		e.preventDefault();
		const code = input.value.trim();
		if (!code) return;
		try {
			const res = await capi("catalog", { entry_type: S.kind, txt: code }); // in every group
			if (res.exact && live()) { added(res.rows[0]); input.value = ""; load(); }
		} catch (err) { fail(err); }
	});
	const shown = S.kind;
	v.groups = (all) => {
		const total = all.reduce((sum, g) => sum + g.items, 0);
		$("#groups").innerHTML = all.length > 1 ? [["", "All items", total], ...all.map((g) => [g.name, g.name, g.items])].map(([id, l, n]) => `<button data-act="group" data-id="${esc(id)}" aria-pressed="${id === (S.group || "")}">${esc(l)} <small>${n}</small></button>`).join("") : "";
	};
	capi("catalog_groups", { entry_type: shown }).then((all) => {
		if (!live()) return;
		if (S.group && !all.some((g) => g.name === S.group)) { S.group = ""; load(); }
		v.groups(all);
	}).catch(() => {});
	v.reload = () => load();
	cart_bar();
	load();
};
const stepper = (code, n) => `<span class="step"><button data-act="less" data-code="${esc(code)}" aria-label="One less">${icon("minus")}</button><button class="n" data-act="line" data-code="${esc(code)}" aria-label="Change quantity and rate">${qty(n)}</button><button data-act="plus" data-code="${esc(code)}" aria-label="One more">${icon("plus")}</button></span>`;

function cart_bar() {
	paint_party();
	const el = $("#cartbar");
	if (!el) return;
	const c = cart(), n = c.items.length;
	el.innerHTML = n ? `<button class="cartbar" data-act="review"><span class="count">${n}</span><span class="grow">${n === 1 ? "item" : "items"}<small>${S.kind === BILL ? before_tax() : "Cost"}</small></span><b>${money(cart_total(c))}</b>${icon("next")}</button>` : "";
}
function added(row) {
	const line = put(row, 1);
	window.Android.tick();
	customer_rates(cart(), row.item_code).then(() => repaint());
	repaint();
	return line;
}
const repaint = () => { const v = view(); const top = S.stack[S.stack.length - 1]; if (top && top[0] === "review") paint_review(); else if (!top && S.tab === "bill" && v.paint && v.rows().length) v.paint(); else cart_bar(); };

const look = () => store.get("look", "grid");
ACT.look = (b) => { store.set("look", look() === "grid" ? "list" : "grid"); b.innerHTML = icon(look() === "grid" ? "list" : "grid"); b.setAttribute("aria-label", look() === "grid" ? "Show as list" : "Show as grid"); view().paint(); };
ACT.group = (b) => { S.group = b.dataset.id; press(b, "group"); $("#find").value = ""; view().scrollTop = 0; view().reload(); };
ACT.kind = (b) => { S.kind = b.dataset.kind; draw(); };
ACT.add = (b) => added(view().rows()[b.dataset.i]);
ACT.plus = (b) => { put(cart_line(cart(), b.dataset.code), 1); window.Android.tick(); repaint(); };
ACT.less = (b) => { put(cart_line(cart(), b.dataset.code), -1); window.Android.tick(); repaint(); };
ACT["more-items"] = (b) => busy(b, () => view().more());
ACT.review = () => go("review");
ACT["stop-edit"] = () => { save_cart(null, RECEIPT); draw(); };
ACT["scan-add"] = async () => {
	await Scanner.open({
		title: S.kind === BILL ? "Scan to bill" : "Scan to receive",
		on_code: async (code) => {
			try {
				const res = await capi("catalog", { entry_type: S.kind, txt: code });
				if (!res.exact) return { text: `No item has barcode ${code}`, bad: true };
				const line = added(res.rows[0]);
				return { text: `${line.item_name} × ${qty(line.qty)}` };
			} catch (e) { return { text: e.message, bad: true }; }
		},
	});
	repaint();
};
ACT["scan-close"] = () => Scanner.close();
ACT["scan-torch"] = () => Scanner.torch();

// Quantity and rate of one line.
ACT.line = async (b) => {
	const kind = S.kind, line = cart_line(cart(kind), b.dataset.code);
	if (!line) return;
	const out = await sheet(line.item_name, `<form data-submit="line"><div class="two">${field("qty", `Quantity (${line.uom})`, { value: line.qty, attrs: 'inputmode="decimal"' })}${field("rate", kind === BILL ? "Rate" : "Cost", { value: line.rate, attrs: 'inputmode="decimal"' })}</div>
		<div class="btn-row"><button type="button" class="btn ghost" data-act="line-remove">Remove</button><button class="btn">Save</button></div></form>`, (el) => { const i = $("#f-qty", el); i.focus(); i.select(); });
	if (!out) return;
	const c = cart(kind), now = cart_line(c, line.item_code);
	if (out.remove || num(out.qty) <= 0) c.items = c.items.filter((r) => r !== now);
	else { now.qty = clean(num(out.qty)); if (num(out.rate) !== num(now.rate)) { now.rate = num(out.rate); now.typed = 1; } }
	save_cart(c, kind);
	repaint();
};
SUBMIT.line = (form) => close_sheet(form_data(form));
ACT["line-remove"] = () => close_sheet({ remove: 1 });

/* ---- review and submit ---- */

VIEWS.review = (v, _args, live) => {
	v.totals = null;
	paint_review();
	if (cart().editing) return;
	refresh_lines().then((changed) => {
		if (!live()) return;
		if (changed.length) toast(`Price updated: ${changed.join(", ")}`);
		paint_review();
	});
};
// A list kept since yesterday must not bill yesterday's price (typed rates stay).
async function refresh_lines() {
	const kind = S.kind, c = cart(kind), changed = [];
	await Promise.all(c.items.map(async (r) => {
		try {
			const d = await capi("item_rate", { item_code: r.item_code, entry_type: kind, customer: kind === BILL ? c.customer : null });
			const now = cart(kind), line = cart_line(now, r.item_code);
			if (!line) return;
			line.available_qty = num(d.available_qty);
			line.is_stock_item = d.is_stock_item;
			if (!line.typed && num(d.rate) && num(d.rate) !== num(line.rate)) {
				if (num(line.rate)) changed.push(line.item_name);
				line.rate = num(d.rate);
			}
			save_cart(now, kind);
		} catch (e) { /* offline: the server checks again */ }
	}));
	return changed;
}
let preview_no = 0;
function paint_review() {
	const v = view(), c = cart(), selling = S.kind === BILL;
	const modes = S.setup.payment_modes || [];
	if (selling && c.mode && !modes.includes(c.mode)) { c.mode = S.setup.default_mode_of_payment || ""; save_cart(c); }
	if (!c.items.length) { back(); return; }
	const y = v.scrollTop;
	v.innerHTML = `${sub_head(selling ? "Review bill" : c.editing ? "Edit receipt" : "Review receipt", `<button class="round" data-act="clear-cart" aria-label="Clear all">${icon("trash")}</button>`)}
		<div class="pad has-foot">
		${selling ? party_html(c) : `<section class="card list"><button class="row" data-act="supplier"><span class="pic c1">${icon("truck")}</span><span class="grow"><small>Supplier (optional)</small><b>${esc(c.supplier_name || "Choose a supplier")}</b></span>${icon("next")}</button></section>`}
		<h2>Items</h2><section class="card list">${c.items.map((r) => `<div class="row item"><button class="tap" data-act="line" data-code="${esc(r.item_code)}"><span class="grow"><b>${esc(r.item_name)}</b><small>${qty(r.qty)} × ${money(r.rate)} = <b>${money(r.qty * r.rate)}</b></small>${selling && r.is_stock_item && num(r.qty) > num(r.available_qty) ? `<span class="chip red">Only ${qty(Math.max(0, r.available_qty))} in stock</span>` : ""}</span></button>${stepper(r.item_code, r.qty)}</div>`).join("")}</section>
		<button class="text-btn wide" data-act="back">${icon("plus")} Add more items</button>
		${selling
			? `${(S.setup.payment_modes || []).length ? `<h2>Payment</h2><div class="chips" role="group" aria-label="Payment">${[...S.setup.payment_modes, ""].map((m) => `<button data-act="mode" data-mode="${esc(m)}" aria-pressed="${m === (c.mode || "")}">${esc(m || "Pay Later")}</button>`).join("")}</div>` : ""}
				${S.setup.can_send_bill ? `<label class="switch"><input type="checkbox" id="send" ${(c.send ?? S.setup.send_on_whatsapp) ? "checked" : ""}><span>Send the bill on WhatsApp</span></label>` : ""}
				<section class="card totals" id="totals">${totals_html(v.totals, c)}</section>`
			: `<h2>Details</h2><section class="card pad-in">${field("invoice", "Invoice number (optional)", { value: c.invoice })}${c.editing ? "" : field("date", "Received on", { value: c.date || days_ago(0), type: "date", attrs: `max="${days_ago(0)}"` })}</section>
				<section class="card totals"><p class="sum"><span>Total cost</span><b>${money(cart_total(c))}</b></p></section>`}
		</div><footer class="foot"><button class="btn big" data-act="submit">${selling ? `Submit bill` : c.editing ? "Save changes" : "Receive stock"}</button></footer>`;
	v.scrollTop = y;
	const bind = (id, key) => { const el = $("#" + id); el && el.addEventListener("input", () => { const now = cart(); now[key] = el.value.trim(); save_cart(now); }); };
	bind("f-invoice", "invoice"); bind("f-date", "date"); bind_phone();
	const send = $("#send");
	send && send.addEventListener("change", () => { const now = cart(); now.send = send.checked; save_cart(now); paint_review(); });
	if (selling) preview();
}
const bill_items = (c) => c.items.map((r) => ({ item_code: r.item_code, item_name: r.item_name, uom: r.uom, qty: r.qty, rate: r.rate }));
function totals_html(t, c) {
	if (!t) return `<p><span>${before_tax()}</span><b>${money(cart_total(c))}</b></p><p class="sum"><span>To pay</span><b class="wait">Working out tax…</b></p>`;
	if (t.error) return `<p><span>${before_tax()}</span><b>${money(cart_total(c))}</b></p><p class="warn">${esc(t.error)}</p>`;
	const pay = num(t.rounded_total) || num(t.grand_total);
	return `<p><span>Before tax</span><b>${money(t.net_total)}</b></p>${t.taxes.map((x) => `<p><span>${esc(x.description)}${x.included ? " (included)" : ""}</span><b>${money(x.tax_amount)}</b></p>`).join("")}
		${Math.abs(pay - num(t.grand_total)) > 0.004 ? `<p><span>Round off</span><b>${money(pay - num(t.grand_total))}</b></p>` : ""}<p class="sum"><span>To pay</span><b>${money(pay)}</b></p>`;
}
const preview = debounce(async () => {
	const mine = ++preview_no, c = cart(BILL);
	const el = $("#totals");
	if (!el || !c.items.length) return;
	let t;
	try { t = await api("preview_bill", { data: { company: S.company, customer: c.customer, items: bill_items(c) } }); } catch (e) { if (e.handled) return; t = { error: "Tax is added when the bill is saved." }; }
	if (mine !== preview_no || !$("#totals")) return;
	view().totals = t;
	$("#totals").innerHTML = totals_html(t, c);
}, 300);

ACT.mode = (b) => { const c = cart(); c.mode = b.dataset.mode; save_cart(c); $$(".chips [data-act=mode]").forEach((x) => x.setAttribute("aria-pressed", x === b)); };
ACT["clear-cart"] = async () => { if (await ask("Clear all items?", "Everything on this list is removed.", "Clear", true)) { save_cart(null); S.stack = []; draw(); } };

const lookup = (kind) => (txt) => capi("lookup", { kind, txt });
ACT.customer = () => choose_customer();
ACT["customer-add"] = () => choose_customer(true);
async function choose_customer(create) {
	let r = create ? { create } : await pick("Customer", lookup("customer"), { extra: `<button class="row new" data-act="customer-new"><span class="pic c0">${icon("plus")}</span><span class="grow"><b>New customer</b></span></button>`, empty: "No customer found." });
	if (r && r.create) {
		r = await sheet("New customer", `<form data-submit="customer">${field("customer_name", "Name", { attrs: 'autocapitalize="words" autocomplete="off"' })}${field("whatsapp_number", "WhatsApp number", { attrs: 'inputmode="tel" placeholder="919876543210" autocomplete="off"', hint: "Country code and number" })}<button class="btn big">Save customer</button></form>`, (el) => $("input", el).focus());
	}
	if (!r) return;
	const c = cart(BILL);
	Object.assign(c, { customer: r.value, customer_name: r.label, phone: r.phone || "" });
	save_cart(c, BILL);
	repaint();
	const tasks = [customer_rates(c)];
	if (!r.phone) tasks.push(capi("customer", { customer: r.value }).then((d) => { const now = cart(BILL); if (now.customer === r.value && d.whatsapp_number) { now.phone = d.whatsapp_number; save_cart(now, BILL); } }).catch(() => {}));
	await Promise.all(tasks);
	repaint();
}
ACT["customer-new"] = () => close_sheet({ create: 1 });
SUBMIT.customer = async (form) => {
	const d = form_data(form);
	const r = await api("create_customer", { data: { company: S.company, ...d } });
	if (r.existing) toast(`This number belongs to ${r.customer_name}.`);
	close_sheet({ value: r.customer, label: r.customer_name, phone: r.whatsapp_number });
};
ACT.supplier = async () => {
	const r = await pick("Supplier", lookup("supplier"), { extra: '<button class="text-btn wide" data-act="no-supplier">No supplier</button>', empty: "No supplier found." });
	if (!r) return;
	const c = cart(RECEIPT);
	Object.assign(c, { supplier: r.value, supplier_name: r.label });
	save_cart(c, RECEIPT);
	repaint();
};
ACT["no-supplier"] = () => close_sheet({ value: "", label: "" });

ACT.submit = async (b) => {
	const kind = S.kind, c = cart(kind), selling = kind === BILL;
	if (store.get(pending_key())) return resume_pending();
	if (selling && !c.customer) return ACT.customer();
	if (selling && !c.phone && S.setup.can_send_bill && (c.send ?? S.setup.send_on_whatsapp)) { $("#f-phone").focus(); return toast("Enter the WhatsApp number to send the bill to.", "bad"); }
	if (selling) {
		const short = c.items.filter((r) => r.is_stock_item && num(r.qty) > num(r.available_qty));
		if (short.length && !(await ask("Bill more than the stock?", short.map((r) => `${r.item_name}: ${qty(r.qty)} on the bill, ${qty(Math.max(0, r.available_qty))} in stock`).join("\n"), "Bill anyway"))) return;
	}
	const free = c.items.find((r) => !num(r.rate));
	if (free && !c.editing) return toast(`Enter the ${selling ? "rate" : "cost"} of ${free.item_name}: tap it.`, "bad");
	const data = selling
		? { company: S.company, customer: c.customer, mode_of_payment: c.mode || null, whatsapp_number: c.phone || null, send_on_whatsapp: S.setup.can_send_bill && (c.send ?? S.setup.send_on_whatsapp) ? 1 : 0, items: bill_items(c) }
		: { company: S.company, supplier: c.supplier || "", supplier_invoice_no: c.invoice || "", posting_date: c.date || null, items: bill_items(c) };
	await busy(b, async () => {
		data.request_id = uuid();
		store.set(pending_key(), { method: selling ? "create_bill" : c.editing ? "update_receipt" : "create_receipt", name: c.editing || undefined, kind, company: S.company, data, total: cart_total(c) });
		await send_pending();
	});
};

/* A bill leaves the phone once: it is kept, with its request id, until the server
   answers. Sending it again after a lost connection can't make a second bill. */
const pending_key = () => `pending:${S.server}:${S.user}`;
async function send_pending() {
	const p = store.get(pending_key());
	if (!p) return;
	try {
		const res = await api(p.method, { name: p.name, data: p.data });
		store.set(pending_key(), null);
		finished(res, p.kind, p.company);
	} catch (e) {
		if (e.handled) return;
		if (!e.unsure) { store.set(pending_key(), null); throw e; }
		await pending_sheet(e.message);
	}
}
async function pending_sheet(message) {
	const p = store.get(pending_key());
	if (!p) return;
	const what = p.kind === BILL ? "bill" : "receipt";
	const choice = await sheet(`This ${what} is not confirmed`, `<p class="lead">${esc(message)}</p><p class="lead">The ${what} of ${esc(money(p.total))} is kept on this phone. Sending it again is safe: it is never made twice.</p>
		<button class="btn big" data-act="pending-send">Send again</button><button class="btn ghost" data-act="pending-drop">Discard this copy</button>`);
	if (choice === "send") {
		toast("Sending…");
		return send_pending().catch(fail);
	}
	if (choice === "drop") {
		if (await ask("Discard it?", `Look in History first: the ${what} may already be there. The items stay in your list.`, "Discard", true)) store.set(pending_key(), null);
	}
}
ACT["pending-send"] = () => close_sheet("send");
ACT["pending-drop"] = () => close_sheet("drop");
const resume_pending = () => store.get(pending_key()) && pending_sheet("The last one was sent, but the answer didn't arrive.");

function finished(res, kind, company = S.company) {
	store.set(`cart:${S.server}:${S.user}:${company}:${kind}`, null);
	$("#toast").className = "";
	S.kind = kind;
	S.tab = "bill";
	S.stack = [["done", { res, kind }]];
	draw();
	if (kind === BILL && S.setup.auto_print) print_entry(res.name).catch(fail);
}
VIEWS.done = (v, { res, kind }) => {
	const selling = kind === BILL;
	v.innerHTML = `<div class="page center done">${`<span class="tick">${icon("check")}</span>`}<h1>${selling ? "Bill submitted" : "Stock received"}</h1>
		<strong class="amount">${money(num(res.rounded_total) || num(res.grand_total) || res.total)}</strong>
		<p class="lead">${esc(selling ? `${res.customer_name} · ${res.payment_entry ? `Paid by ${res.mode_of_payment}` : "Pay Later"}` : `${qty(res.total_qty)} added to stock`)}<br>${esc(res.sales_order || res.name)}</p>
		<div class="btn-row"><button class="btn ghost" data-act="print" data-name="${esc(res.name)}">${icon("print")}Print</button><button class="btn ghost" data-act="share" data-name="${esc(res.name)}" data-doc="${esc(res.sales_order || res.stock_entry || res.name)}">${icon("share")}Share</button></div>
		<button class="btn big" data-act="back">${selling ? "New bill" : "Receive more"}</button></div>`;
};

/* ---- print and share ---- */

async function print_entry(name) {
	const d = await api("entry_print", { name });
	const how = store.get("print", "auto");
	if (d.text && how !== "android") {
		if (window.Android.rawbt(d.text)) return;
		if (how === "rawbt") return toast("Install the RawBT app to print on a receipt printer.", "bad");
	}
	window.Android.print(d.html, name);
}
ACT.print = (b) => busy(b, () => print_entry(b.dataset.name));
ACT.share = (b) => busy(b, async () => { const r = await QB.native("sharePdf", b.dataset.name, b.dataset.doc); if (r.status !== 200) unwrap(r); });

/* ================= stock and items ================= */

VIEWS.stock = (v, _args, live) => {
	v.innerHTML = `<header class="sticky"><div class="title"><h1>Stock</h1><button class="btn small" data-act="item-new">${icon("plus")}Add item</button></div>
		<div class="find"><label class="search">${icon("search")}<input id="find" type="search" placeholder="Search items" aria-label="Search items" autocomplete="off"></label><button class="scan-btn" data-act="scan-find" aria-label="Scan barcode">${icon("scan")}</button></div>
		<div class="chips"><button data-act="in-stock" aria-pressed="${!!S.in_stock}">In stock only</button></div></header><div class="pad" id="rows">${loading(6)}</div>`;
	paged(v, live, (start, txt) => capi("stock", { txt, in_stock_only: S.in_stock ? 1 : 0, start }), (r, d) => `<button class="row" data-act="item" data-code="${esc(r.item_code)}">${picture(r)}<span class="grow"><b>${esc(r.item_name)}</b><small>${r.rate == null ? "No price" : `${money(r.rate)} / ${esc(r.stock_uom)}`}</small></span>${stock_chip(r, d.low_stock_qty)}</button>`, "No items found.");
};
// A searchable list with "Show more".
function paged(v, live, load, row, empty) {
	const list = $("#rows"), input = $("#find");
	let rows = [], run = 0;
	const fetch_page = async (extend) => {
		const mine = ++run;
		try {
			const d = await load(extend ? rows.length : 0, input ? input.value.trim() : "");
			if (mine !== run || !live()) return;
			rows = extend ? rows.concat(d.rows) : d.rows;
			list.innerHTML = rows.length ? `<section class="card list">${rows.map((r) => row(r, d)).join("")}</section>${d.more ? '<button class="btn ghost" data-act="more-items">Show more</button>' : ""}` : `<p class="empty">${esc(empty)}</p>`;
		} catch (e) { if (mine === run && live() && !e.handled) list.innerHTML = error_box(e); }
	};
	v.more = () => fetch_page(true); v.reload = () => fetch_page();
	input && input.addEventListener("input", debounce(() => live() && fetch_page(), 250));
	fetch_page();
}
ACT["in-stock"] = (b) => { S.in_stock = !S.in_stock; b.setAttribute("aria-pressed", S.in_stock); view().reload(); };
ACT["scan-find"] = async () => {
	const code = await Scanner.open({ once: true });
	if (!code) return;
	try {
		const res = await capi("catalog", { entry_type: RECEIPT, txt: code });
		if (res.exact) return item_sheet(res.rows[0].item_code);
		if (await ask("New barcode", `No item has barcode ${code}. Add one?`, "Add item")) go("item_form", { barcode: code });
	} catch (e) { fail(e); }
};
ACT.item = (b) => item_sheet(b.dataset.code).catch(fail);
async function item_sheet(code) {
	const [d, r] = await Promise.all([capi("item", { item_code: code }), capi("item_rate", { item_code: code })]);
	const row = { ...r, item_code: d.item_code, item_name: d.item_name, uom: d.uom, rate: num(d.rate) };
	const act = await sheet(d.item_name, `<dl><div><dt>Selling price</dt><dd>${d.rate == null ? "Not set" : `${money(d.rate)} / ${esc(d.uom)}`}</dd></div><div><dt>On hand</dt><dd>${qty(r.actual_qty)}</dd></div><div><dt>On bills, not delivered</dt><dd>${qty(r.reserved_qty)}</dd></div><div><dt>Free to sell</dt><dd>${qty(r.available_qty)}</dd></div><div><dt>Group</dt><dd>${esc(d.item_group)}</dd></div>${d.barcode ? `<div><dt>Barcode</dt><dd>${esc(d.barcode)}</dd></div>` : ""}</dl>
		<div class="btn-row"><button class="btn ghost" data-act="item-edit">${icon("edit")}Edit</button><button class="btn ghost" data-act="item-receive">${icon("truck")}Receive</button><button class="btn" data-act="item-bill">${icon("bill")}Bill</button></div>`);
	if (act === "edit") return go("item_form", { item: d });
	if (!act) return;
	S.kind = act;
	if (act === RECEIPT) row.rate = num((await capi("item_rate", { item_code: code, entry_type: RECEIPT })).rate);
	put(row, 1);
	open_tab("bill");
}
ACT["item-edit"] = () => close_sheet("edit");
ACT["item-bill"] = () => close_sheet(BILL);
ACT["item-receive"] = () => close_sheet(RECEIPT);
ACT["item-new"] = (b) => { const text = b.dataset.name || ""; go("item_form", /^\d{6,}$/.test(text) ? { barcode: text } : { name: text }); };

const picker = (name, label, value, kind) => `<div class="field"><label for="f-${name}">${esc(label)}</label><div class="input"><input type="hidden" name="${name}" value="${esc(value || "")}"><button type="button" class="pick-btn" id="f-${name}" data-act="pick-field" data-kind="${kind}" data-label="${esc(label)}"><span>${esc(value || "Choose")}</span>${icon("down")}</button></div></div>`;
VIEWS.item_form = (v, { item, name, barcode }) => {
	const d = item || { item_name: name, barcode, item_group: S.setup.item_group, uom: S.setup.stock_uom, item_tax_template: S.setup.item_tax_template };
	v.innerHTML = `${sub_head(item ? "Edit item" : "Add item")}<form class="pad has-foot" data-submit="item" data-code="${esc(item ? item.item_code : "")}">
		<section class="card pad-in">${field("item_name", "Item name", { value: d.item_name, attrs: "required autocomplete=off" })}${picker("item_group", "Item group", d.item_group, "item_group")}
			<div class="two">${field("rate", "Selling price", { value: d.rate ?? "", attrs: 'inputmode="decimal" autocomplete="off"' })}${picker("uom", "Unit", d.uom, "uom")}</div>
			${field("barcode", "Barcode (optional)", { value: d.barcode, attrs: 'autocomplete="off"', after: `<button type="button" class="round" data-act="scan-field" aria-label="Scan barcode">${icon("scan")}</button>` })}</section>
		<section class="card pad-in">${picker("item_tax_template", "Item tax (optional)", d.item_tax_template, "item_tax_template")}${S.setup.hsn_field ? picker("gst_hsn_code", `HSN / SAC${S.setup.hsn_required ? "" : " (optional)"}`, d.gst_hsn_code, "hsn") : ""}
			${item ? "" : `<div class="two">${field("opening_qty", "Opening stock", { attrs: 'inputmode="decimal" autocomplete="off"' })}${field("cost", "Cost of each", { attrs: 'inputmode="decimal" autocomplete="off"' })}</div>`}</section>
		<footer class="foot"><button class="btn big">${item ? "Save item" : "Add item"}</button></footer></form>`;
};
ACT["pick-field"] = async (b) => {
	const optional = ["item_tax_template", "hsn"].includes(b.dataset.kind);
	const r = await pick(b.dataset.label, lookup(b.dataset.kind), { extra: optional ? '<button class="text-btn wide" data-act="no-supplier">None</button>' : "", note: (x) => (x.label !== x.value ? x.value : "") });
	if (!r) return;
	b.parentElement.querySelector("input").value = r.value;
	$("span", b).textContent = r.value || "Choose";
};
ACT["scan-field"] = async (b) => { const code = await Scanner.open({ once: true }); if (code) b.closest(".input").querySelector("input").value = code; };
SUBMIT.item = async (form) => {
	const d = form_data(form), code = form.dataset.code;
	if (!d.item_name) return toast("Enter the item name.", "bad");
	if (!d.item_group) return toast("Choose the item group.", "bad");
	for (const k of ["rate", "opening_qty", "cost"]) if (k in d) d[k] = d[k] === "" ? (k === "rate" && code ? "" : 0) : num(d[k]);
	if (d.opening_qty > 0 && !d.cost) return toast("Enter the cost of each for the opening stock.", "bad");
	const res = await api(code ? "update_item" : "create_item", { data: { company: S.company, item_code: code || undefined, ...d } });
	toast(`${res.item_name} saved`, "good");
	back();
};

/* ================= bills ================= */

const RANGES = [["0", "Today"], ["6", "7 days"], ["29", "30 days"], ["364", "Year"]];
VIEWS.entries = (v, _args, live) => {
	S.range ??= "6"; S.type ??= "";
	v.innerHTML = `<header class="sticky"><div class="title"><h1>Bills and receipts</h1></div><label class="search">${icon("search")}<input id="find" type="search" placeholder="Bill number or customer" aria-label="Bill number or customer" autocomplete="off"></label>
		<div class="chips">${[["", "All"], [BILL, "Sales"], [RECEIPT, "Receipts"]].map(([k, l]) => `<button data-act="type" data-id="${k}" aria-pressed="${k === S.type}">${l}</button>`).join("")}<span class="gap"></span>${RANGES.map(([k, l]) => `<button data-act="range" data-id="${k}" aria-pressed="${k === S.range}">${l}</button>`).join("")}</div></header><div class="pad" id="rows">${loading(6)}</div>`;
	paged(v, live, (start, txt) => capi("entries", { txt, entry_type: S.type, from_date: days_ago(num(S.range)), to_date: days_ago(0), start }), entry_row, "Nothing in these days.");
};
ACT.type = (b) => { S.type = b.dataset.id; press(b, "type"); view().reload(); };
ACT.range = (b) => { S.range = b.dataset.id; press(b, "range"); view().reload(); };
const press = (b, act) => $$(`[data-act=${act}]`, b.parentElement).forEach((x) => x.setAttribute("aria-pressed", x === b));
ACT.entry = (b) => go("entry", { name: b.dataset.name });

VIEWS.entry = async (v, { name }, live) => {
	v.innerHTML = sub_head(name) + `<div class="pad">${loading(5)}</div>`;
	try {
		const d = await api("entry", { name });
		if (!live()) return;
		v.entry = d;
		const bill = d.entry_type === BILL, pay = num(d.rounded_total) || num(d.grand_total) || num(d.total);
		v.innerHTML = `${sub_head(bill ? "Bill" : "Stock receipt")}<div class="pad has-foot">
			<section class="card pad-in"><div class="split"><span><small>${esc(d.sales_order || d.stock_entry || d.name)}</small><b class="big-name">${esc((bill ? d.customer_name : d.supplier_name) || "No supplier")}</b></span>${d.docstatus === 2 ? '<span class="chip red">Cancelled</span>' : bill ? `<span class="chip ${d.payment_entry ? "green" : "amber"}">${esc(d.payment_entry ? `Paid · ${d.mode_of_payment}` : "Pay Later")}</span>` : ""}</div>
				<small>${esc(day_text(d.posting_date))} · by ${esc(d.by)}${d.supplier_invoice_no ? ` · Invoice ${esc(d.supplier_invoice_no)}` : ""}</small>${d.amended_to ? `<button class="text-btn" data-act="entry" data-name="${esc(d.amended_to)}">Replaced by ${esc(d.amended_to)}</button>` : ""}</section>
			<section class="card list">${d.items.map((r) => `<div class="row"><span class="grow"><b>${esc(r.item_name)}</b><small>${qty(r.qty)} ${esc(r.uom)} × ${money(r.rate)}</small></span><b>${money(r.amount)}</b></div>`).join("")}</section>
			<section class="card totals">${bill && d.net_total != null ? `<p><span>Before tax</span><b>${money(d.net_total)}</b></p>${d.taxes.map((t) => `<p><span>${esc(t.description)}</span><b>${money(t.tax_amount)}</b></p>`).join("")}${Math.abs(pay - num(d.grand_total)) > 0.004 ? `<p><span>Round off</span><b>${money(pay - num(d.grand_total))}</b></p>` : ""}` : ""}<p class="sum"><span>Total</span><b>${money(pay)}</b></p></section>
			${d.can_change ? `<div class="btn-row"><button class="btn ghost" data-act="receipt-edit">${icon("edit")}Edit</button><button class="btn ghost bad" data-act="receipt-cancel">${icon("trash")}Cancel receipt</button></div>` : ""}</div>
			${d.docstatus === 1 ? `<footer class="foot two-btn"><button class="btn ghost" data-act="print" data-name="${esc(d.name)}">${icon("print")}Print</button><button class="btn" data-act="share" data-name="${esc(d.name)}" data-doc="${esc(d.sales_order || d.stock_entry || d.name)}">${icon("share")}Share PDF</button></footer>` : ""}`;
	} catch (e) { if (live() && !e.handled) $(".pad", v).innerHTML = error_box(e); }
};
ACT["receipt-edit"] = async () => {
	const d = view().entry;
	if (cart(RECEIPT).items.length && !(await ask("Replace your receipt list?", "The items you were receiving are removed from the list.", "Replace"))) return;
	S.kind = RECEIPT;
	save_cart({ editing: d.name, supplier: d.supplier || "", supplier_name: d.supplier_name || "", invoice: d.supplier_invoice_no || "", items: d.items.map((r) => ({ ...r, typed: 1, is_stock_item: 1, available_qty: 0 })) }, RECEIPT);
	S.tab = "bill"; S.stack = [["review", {}]];
	draw();
};
ACT["receipt-cancel"] = async (b) => {
	const d = view().entry;
	if (!(await ask("Cancel this receipt?", "Its stock is taken out again. This can't be undone.", "Cancel receipt", true))) return;
	await busy(b, async () => { await api("cancel_receipt", { name: d.name }); toast("Receipt cancelled", "good"); draw(); });
};

/* ================= more ================= */

const THEMES = [["system", "Phone"], ["light", "Light"], ["dark", "Dark"]];
const PRINTS = [["auto", "Auto"], ["rawbt", "RawBT"], ["android", "Android"]];
VIEWS.more = (v) => {
	const seg = (act, options, now) => `<div class="seg">${options.map(([k, l]) => `<button data-act="${act}" data-id="${k}" aria-pressed="${k === now}">${l}</button>`).join("")}</div>`;
	v.innerHTML = `<header class="top"><span class="pic c0 round-pic">${esc((S.full_name || "?")[0])}</span><div class="grow"><h1>${esc(S.full_name)}</h1><small>${esc(S.user)}</small></div></header><div class="pad">
		<section class="card list"><button class="row" data-act="open" data-to="report">${icon("chart")}<span class="grow"><b>Sales report</b><small>By day, item${S.manager ? " and cashier" : ""}</small></span>${icon("next")}</button>
			${S.companies.length > 1 ? `<button class="row" data-act="company">${icon("shop")}<span class="grow"><b>Company</b><small>${esc(S.company)}</small></span>${icon("next")}</button>` : ""}</section>
		<section class="card pad-in"><h2>${icon("print")}Printing</h2>${seg("set-print", PRINTS, store.get("print", "auto"))}<small>Auto prints bills with the RawBT receipt app when it is installed, else with Android's print window.</small></section>
		<section class="card pad-in"><h2>${icon("sun")}Look</h2>${seg("set-theme", THEMES, store.get("theme", "system"))}</section>
		<button class="btn ghost bad" data-act="signout">${icon("out")}Sign out</button><p class="foot-note">${esc(S.server.replace(/^https?:\/\//, ""))}<br>Quick Billing ${esc(S.version)} · Powered by Cryogen.AI</p></div>`;
};
ACT.open = (b) => go(b.dataset.to);
ACT["set-print"] = (b) => { store.set("print", b.dataset.id); press(b, "set-print"); };
ACT["set-theme"] = (b) => { store.set("theme", b.dataset.id); press(b, "set-theme"); apply_theme(); };
const dark_phone = matchMedia("(prefers-color-scheme: dark)");
function apply_theme() {
	const t = store.get("theme", "system"), dark = t === "dark" || (t === "system" && dark_phone.matches);
	document.documentElement.dataset.theme = dark ? "dark" : "light";
	window.Android.bars(dark);
}
dark_phone.addEventListener("change", apply_theme);
ACT.signout = async () => {
	if (!(await ask("Sign out?", store.get(pending_key()) ? "One entry is not confirmed yet. It stays on this phone until you sign in again." : "You need your password to sign in again.", "Sign out"))) return;
	try { await api("logout"); } catch (e) { /* offline: the token is dropped here anyway */ }
	signed_out();
};

VIEWS.report = async (v, _args, live) => {
	S.report ??= "0";
	v.innerHTML = `${sub_head("Sales report")}<div class="pad"><div class="chips">${RANGES.map(([k, l]) => `<button data-act="report-range" data-id="${k}" aria-pressed="${k === S.report}">${l}</button>`).join("")}</div><div id="report">${loading(5)}</div></div>`;
	try {
		const d = await capi("sales_summary", { from_date: days_ago(num(S.report)), to_date: days_ago(0) });
		if (!live()) return;
		const rows = (list, name, note) => `<section class="card list">${list.map((r) => `<div class="row"><span class="grow"><b>${esc(name(r))}</b><small>${esc(note(r))}</small></span><b>${money(r.amount)}</b></div>`).join("")}</section>`;
		const bills = (r) => `${r.bills} ${r.bills === 1 ? "bill" : "bills"}`;
		$("#report").innerHTML = `<section class="stats"><div><small>Before tax</small><b>${money(d.totals.amount, true)}</b></div><div><small>With tax</small><b>${money(d.totals.grand_total, true)}</b></div><div><small>Bills</small><b>${qty(d.totals.bills)}</b></div></section>
			${d.by_item.length ? `<h2>By item</h2>${rows(d.by_item, (r) => r.item_name, (r) => `${qty(r.qty)} ${r.uom}`)}${d.by_user.length ? `<h2>By cashier</h2>${rows(d.by_user, (r) => r.full_name, bills)}` : ""}<h2>By day</h2>${rows(d.by_date, (r) => day_text(r.date), bills)}` : '<p class="empty">No sales in these days.</p>'}`;
	} catch (e) { if (live() && !e.handled) $("#report").innerHTML = error_box(e); }
};
ACT["report-range"] = (b) => { S.report = b.dataset.id; draw(); };

/* ================= taps and forms ================= */

ACT.plans = (b) => open_plans(b.dataset.url || S.setup.subscription.url);
ACT["close-note"] = (b) => { S.note_closed = S.setup.subscription.message; b.closest(".sub-note").remove(); };

ACT["sheet-close"] = () => close_sheet();
ACT["sheet-yes"] = () => close_sheet(true);
document.addEventListener("click", (e) => {
	const b = e.target.closest("[data-act]");
	if (!b || b.disabled) return;
	const run = ACT[b.dataset.act];
	if (run) Promise.resolve().then(() => run(b)).catch(fail);
});
document.addEventListener("submit", (e) => {
	e.preventDefault();
	const run = SUBMIT[e.target.dataset.submit];
	if (run) busy($("button.btn:not([type=button])", e.target), () => run(e.target));
});
