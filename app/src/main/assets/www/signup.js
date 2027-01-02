// A new shop, inside the app: account, code from the mail, shop, plan. The steps are
// billing_hub/signup.py's app_* methods. Only Google's own sign-in opens outside, in a
// browser tab over the app, because Google allows none inside an app.
"use strict";

const APP = "quick_billing";

// What is done so far. Kept on the phone: reading the mail can make Android close the app.
const Join = {
	get: () => { const j = store.get("join"); return j && Date.now() - j.at < (j.step === "code" ? 15 : 60) * 60000 ? j : null; },
	set(j) { store.set("join", j); return j; },
	update(more) { return Join.set({ ...store.get("join", {}), ...more }); },
};
let join_offer; // plans and countries of the site

async function join_call(method, args) {
	return unwrap(await QB.native("signUp", store.get("join").server, method, JSON.stringify({ app: APP, ...args })));
}
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
// Only this phone knows the verifier; the site gets its fingerprint (PKCE).
async function pkce() {
	const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
	return { verifier, device: b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))) };
}

/* ---- on the login screen ---- */

// Shows only what the site has turned on.
async function offer_google(site) {
	try {
		const on = unwrap(await QB.native("site", site)), box = $("#google");
		const email = on.email && on.in_app;
		if (!box || !(on.google || email)) return;
		box.innerHTML = `<p class="or"><span>or</span></p>${on.google ? '<button class="btn ghost big" data-act="google"><img src="google.svg" alt="">Continue with Google</button>' : ""}${email ? `<button class="btn ghost big" data-act="join">${icon("user")}Create account with email</button>` : ""}${on.signup ? '<p class="new-here">New here? Make your shop in two minutes, with a free trial.</p>' : ""}`;
	} catch (e) { /* no answer: the password form says so when it is used */ }
}
ACT.google = (b) => busy(b, async () => {
	const server = $("#f-server").value.trim(), { verifier, device } = await pkce();
	store.set("google", { server, verifier, at: Date.now() });
	const r = await QB.native("browse", server, `/start?app=${APP}&device=${device}&in_app=1&go=google`);
	if (r.error) { store.set("google", null); toast(r.error, "bad"); }
});
// Google is done and opened the app again.
QB.link = async () => {
	const code = /[?&]code=([\w-]+)/.exec(window.Android.takeLink() || ""), kept = store.get("google");
	if (!code || !kept || JSON.parse(window.Android.info()).signed_in) return;
	store.set("google", null);
	app.innerHTML = `<main class="page center"><p class="lead">Signing in…</p>${loading(3)}</main>`;
	await code_login(kept.server, code[1], kept.verifier);
};
async function code_login(server, code, verifier) {
	try {
		const res = unwrap(await QB.native("login", server, JSON.stringify({ google_code: code, verifier, can_sign_up: 1 })));
		if (res.signup_required) return join_from(server, res);
		store.set("join", null);
		await signed_in(res);
	} catch (e) {
		if (!e.handled) login_screen(e.status === 401 ? "This sign-in has expired. Log in with your password, or try again." : e.message);
	}
}
// Signed in, by Google or password, but without a shop yet.
function join_from(server, res) {
	Join.set({ server, step: "shop", at: Date.now(), ticket: res.ticket, email: res.email, full_name: res.full_name, shop: { company_name: res.company } });
	join_screen();
}

/* ---- the screens ---- */

const join_page = (now, title, lead, body) => {
	app.innerHTML = `<main class="login join"><section>
		<div class="join-top"><button class="round" data-act="join-back" aria-label="Back">${icon("back")}</button><img src="cryogen-mark.webp" alt=""><b>Cryogen.AI</b></div>
		<ol class="join-steps" aria-label="Steps">${["Account", "Shop", "Plan"].map((t, i) => `<li class="${i <= now ? "on" : ""}" ${i === now ? 'aria-current="step"' : ""}>${t}</li>`).join("")}</ol>
		<h1>${esc(title)}</h1><p class="lead">${lead}</p>${body}</section></main>`;
};
const join_banner = (text) => `<p class="banner ${text ? "" : "hidden"}" role="alert">${esc(text)}</p>`;
function join_say(form, text, name) {
	const b = $(".banner", form);
	b.textContent = text || "";
	b.classList.toggle("hidden", !text);
	$$(".wrong", form).forEach((e) => e.classList.remove("wrong"));
	if (text && name) { const i = $(`#f-${name}`, form); i.closest(".input").classList.add("wrong"); i.focus(); }
	else if (text) b.scrollIntoView({ block: "nearest" });
}
function join_failed(form, e) {
	if (e.status === 410) { // the code or the hour is over
		const j = store.get("join", {});
		if (j.step === "code") { Join.update({ step: "email", at: Date.now() }); return join_screen(e.message); }
		store.set("join", null);
		return login_screen("This took too long. Log in with your email and password to go on.");
	}
	if (!(e instanceof ApiError)) console.error(e);
	join_say(form, e.status === 429 ? "Too many tries. Wait an hour, or contact us." : e.message);
}

function join_screen(message) {
	const j = Join.get();
	if (!j) { store.set("join", null); return login_screen(message); }
	({ email: join_email, code: join_code, shop: join_shop, plan: join_plan })[j.step](j, message);
}
ACT.join = () => { Join.set({ server: $("#f-server").value.trim(), step: "email", at: Date.now() }); join_screen(); };
function join_back() {
	const main = $(".join");
	if (!main) return false;
	if (main.classList.contains("making")) return true; // the shop is being made
	const step = (store.get("join") || {}).step;
	if (step === "code") Join.update({ step: "email", at: Date.now() });
	else if (step === "plan") Join.update({ step: "shop" });
	else { store.set("join", null); login_screen(step === "shop" ? "Log in any time to go on with your shop." : ""); return true; }
	join_screen();
	return true;
}
ACT["join-back"] = () => join_back();

function join_email(j, message) {
	join_page(0, "Create your account", "We mail you a code to check that the address is yours.", `<form class="card" data-submit="join-email" novalidate>${join_banner(message)}
		${field("full_name", "Your name", { value: j.full_name || "", ico: "user", attrs: 'maxlength="100" autocomplete="name"' })}
		${field("email", "Email", { value: j.email || "", ico: "mail", type: "email", attrs: 'maxlength="140" autocomplete="email" autocapitalize="none" spellcheck="false"' })}
		<button class="btn big" type="submit">Send code ${icon("next")}</button></form>`);
}
const send_code = async (d) => Join.update({ ...(await join_call("app_code", { full_name: d.full_name, email: d.email })), full_name: d.full_name, email: d.email, step: "code", at: Date.now() });
SUBMIT["join-email"] = async (form) => {
	const d = form_data(form);
	join_say(form, "");
	if (d.full_name.length < 2) return join_say(form, "Enter your name.", "full_name");
	if (!/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(d.email)) return join_say(form, "Enter your email address.", "email");
	try { await send_code(d); join_screen(); } catch (e) { join_failed(form, e); }
};

function join_code(j) {
	join_page(0, "Check your email", `We sent a code to <b>${esc(j.email)}</b>`, `<form class="card" data-submit="join-code" novalidate>${join_banner()}
		${field("code", "6-digit code", { attrs: 'class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••"' })}
		${field("pwd", "Choose a password", { ico: "lock", type: "password", attrs: 'autocomplete="new-password"', hint: "8 letters or more. You log in with it next time.", after: '<button type="button" class="text-btn" data-act="show-password">Show</button>' })}
		<button class="btn big" type="submit">Continue ${icon("next")}</button></form>
		<p class="join-foot">No mail? Look in the spam folder.<button class="text-btn" data-act="join-again">Send again</button></p>`);
	$("#f-code").focus();
}
ACT["join-again"] = (b) => busy(b, async () => {
	const form = $("form"), j = store.get("join");
	if (Date.now() - j.at < 30000) return toast("A mail can take a minute. Wait a little before you send again.");
	try { await send_code(j); join_screen(); toast("A new code is on its way.", "good"); } catch (e) { join_failed(form, e); }
});
SUBMIT["join-code"] = async (form) => {
	const code = form.code.value.replace(/\D/g, ""), password = form.pwd.value;
	join_say(form, "");
	if (code.length !== 6) return join_say(form, "Enter the 6 digits from the mail.", "code");
	if (password.length < 8) return join_say(form, "Use 8 letters or more for the password.", "pwd");
	const j = store.get("join");
	try {
		const res = await join_call("app_account", { ticket: j.ticket, code, password });
		store.set("last_user", j.email);
		join_from(j.server, res);
	} catch (e) { join_failed(form, e); }
};

async function load_offer() { return (join_offer = join_offer || (await join_call("app_plans", {}))); }
async function join_shop(j, message) {
	join_page(1, `Hello ${j.full_name || ""}`.trim(), "Tell us about your shop. It is printed on your bills.", loading(4));
	const page = $(".join");
	try { await load_offer(); } catch (e) {
		if (page.isConnected) $(".loading", page).outerHTML = error_box(e, "join-retry");
		return;
	}
	if (!page.isConnected) return;
	const s = j.shop || {}, country = s.country || join_offer.country;
	$(".loading", page).outerHTML = `<form class="card" data-submit="join-shop" novalidate>${join_banner(message)}
		${field("company_name", "Shop name", { value: s.company_name || "", ico: "shop", attrs: 'maxlength="100" autocomplete="organization"' })}
		${field("phone", "Phone", { value: s.phone || "", type: "tel", attrs: 'maxlength="20" autocomplete="tel"' })}
		<div class="field"><label for="f-country">Country</label><div class="input"><select id="f-country" name="country">${join_offer.countries.map((c) => `<option ${c === country ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>${icon("down")}</div></div>
		${field("tax_id", "Tax ID (GSTIN)", { value: s.tax_id || "", hint: "Leave empty if you have none.", attrs: 'maxlength="20" autocapitalize="characters" autocomplete="off" spellcheck="false"' })}
		<button class="btn big" type="submit">Next: pick a plan ${icon("next")}</button></form>`;
}
ACT["join-retry"] = () => join_screen();
SUBMIT["join-shop"] = (form) => {
	const shop = form_data(form);
	if (shop.company_name.length < 3) return join_say(form, "Enter the name of your shop.", "company_name");
	if (!/^\+?[0-9][0-9 ()-]{6,18}$/.test(shop.phone)) return join_say(form, "Enter your phone number.", "phone");
	Join.update({ shop, step: "plan" });
	join_screen();
};

const PERIOD = { Monthly: "month", Quarterly: "3 months", "Half-Yearly": "6 months", Yearly: "year" };
async function join_plan(j, message) {
	if (!join_offer) {
		join_page(2, "Pick your plan", "", loading(3));
		const page = $(".join");
		try { await load_offer(); } catch (e) { if (page.isConnected) $(".loading", page).outerHTML = error_box(e, "join-retry"); return; }
		if (!page.isConnected) return;
	}
	const { plans, trial_days } = join_offer, now = plans.some((p) => p.name === j.plan) ? j.plan : (plans[0] || {}).name;
	if (!plans.length) return join_page(2, "Pick your plan", "There is no plan to pick yet. Please contact us.", "");
	join_page(2, "Pick your plan", `Nothing to pay now. The first ${esc(trial_days)} days are free.`, `<form data-submit="join-plan" class="join-plans" novalidate>${join_banner(message)}
		${plans.map((p) => `<label class="join-plan"><input type="radio" name="plan" value="${esc(p.name)}" ${p.name === now ? "checked" : ""}><span><b>${esc(p.name)}</b><strong>${esc(plain(p.price_text))} <small>/ ${esc(PERIOD[p.billing_period] || p.billing_period)}</small></strong>
			${p.description ? `<small>${esc(p.description)}</small>` : ""}<small>${p.user_limit ? `${qty(p.user_limit)} users` : "Any number of users"} · ${p.bill_limit ? `${qty(p.bill_limit)} bills a month` : "any number of bills"}</small></span></label>`).join("")}
		<button class="btn big" type="submit">Start free trial</button></form>`);
}
SUBMIT["join-plan"] = async (form) => {
	const plan = form_data(form).plan, j = Join.update({ plan }), { verifier, device } = await pkce();
	app.innerHTML = `<main class="login join making"><section class="join-wait"><div class="spinner"></div><h1>Making your shop…</h1>
		<p class="lead" role="status">Accounts, payment modes and your counter. This takes up to a minute. Please keep the app open.</p></section></main>`;
	try {
		const { code } = await join_call("app_create", { ...j.shop, plan, ticket: j.ticket, device });
		await code_login(j.server, code, verifier);
	} catch (e) {
		if (e.status === 410) return join_failed(null, e);
		const name = /in use here/.test(e.message);
		if (name) Join.update({ step: "shop" });
		join_screen(e.status === 429 ? "Too many tries. Wait an hour, or contact us." : e.status ? e.message : "The answer did not arrive. Check your internet and press the button again: it goes on with the same shop.");
	}
};
