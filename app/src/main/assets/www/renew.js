// Renewing the plan inside the app. Razorpay's own checkout opens over this screen and from
// there the phone's UPI app (Pay.java). Whether it is paid, only the server says: it asks Razorpay.
"use strict";

const PER = { Monthly: "month", Quarterly: "3 months", "Half-Yearly": "6 months", Yearly: "year" };
const full_date = (s) => parse_date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

ACT.plans = () => { close_sheet(); if ((S.stack[S.stack.length - 1] || [])[0] !== "renew") go("renew"); };

VIEWS.renew = async (v, _args, live) => {
	v.innerHTML = sub_head("Renew") + `<div class="pad">${loading(3)}</div>`;
	let d;
	try {
		const kept = store.get("paying"); // the app was closed while the UPI app was open
		if (kept && kept.company === S.company && Date.now() - kept.at < 86400000) {
			const r = await capi("renewal_paid", { payment: kept.payment });
			if (r.paid) { if (live()) renewed(v, r); return; }
		}
		d = await capi("renewal");
	} catch (e) { if (live() && !e.handled) $(".pad", v).innerHTML = error_box(e); return; }
	if (!live()) return;
	const p = d.plan;
	$(".pad", v).innerHTML = `${d.message ? `<div class="notice renew-note">${icon("alert")}<span>${esc(d.message)}</span></div>` : ""}
		${p ? `<section class="card pad-in renew-card"><div><small>Your plan</small><h2>${esc(p.name)}</h2></div>
			<p class="renew-price"><b>${esc(plain(p.price_text))}</b> / ${esc(PER[p.billing_period] || p.billing_period)}</p>
			<div class="totals"><p><span>From</span><b>${esc(full_date(p.from_date))}</b></p><p><span>Until</span><b>${esc(full_date(p.to_date))}</b></p></div></section>` : ""}
		${d.can_pay ? `<button class="btn big" data-act="renew-pay">Pay ${esc(plain(p.price_text))}${p.currency === "INR" ? " with UPI" : ""}</button><p class="foot-note">Opens your payment app. Paid safely through Razorpay.</p>`
		: `<p class="empty">${esc(p ? "Online payment is not open for this plan." : "No plan is set for your shop yet.")} ${esc(d.contact || "Please contact us.")}</p>`}`;
};

ACT["renew-pay"] = (b) => busy(b, async () => {
	const v = view(), no = screen_no, live = () => no === screen_no && b.isConnected;
	const pay = await capi("renewal_pay");
	if (pay.paid) { const r = await capi("renewal_paid", { payment: pay.name }); return live() && renewed(v, r); }
	store.set("paying", { company: S.company, payment: pay.name, at: Date.now() });
	const out = await QB.native("pay", JSON.stringify(pay.options));
	if (out.error) return toast(out.error, "bad");
	if (!live()) return;
	// UPI can take a little time to confirm. Closed without paying: one look is enough.
	const tries = out.body === "closed" ? 2 : 12;
	if (tries > 2) { const t = $(".foot-note", v); if (t) t.textContent = "Checking the payment…"; }
	for (let i = 0; i < tries; i++) {
		if (i) await wait(2500);
		if (!live()) return;
		let r;
		try { r = await capi("renewal_paid", { payment: pay.name }); } catch (e) { if (e.handled) return; if (i === tries - 1) throw e; continue; }
		if (r.paid) { if (live()) renewed(v, r); return; }
	}
	if (live() && tries > 2) $(".foot-note", v).textContent = "The payment is not confirmed yet. If the money has left your bank, don't pay again: the plan renews by itself within an hour.";
	else if (live()) toast("Not paid yet.");
});

function renewed(v, r) {
	store.set("paying", null);
	S.note_closed = null;
	if (S.setup.subscription) S.setup.subscription = null;
	v.innerHTML = `${sub_head("Renew")}<div class="pad renew-done">${icon("check", "big")}<h1>Plan renewed</h1><p class="lead">${r.end_date ? `You can bill until ${esc(full_date(r.end_date))}.` : "Thank you."}</p><button class="btn big" data-act="renew-done">Done</button></div>`;
	load_company().catch(() => {}); // takes the reminder away
}
ACT["renew-done"] = () => back();
