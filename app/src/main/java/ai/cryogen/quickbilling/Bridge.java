package ai.cryogen.quickbilling;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** What the page can ask of the phone (window.Android). Answers go to QB.done(id, result). */
class Bridge {
	private final MainActivity activity;
	private final WebView web;
	private final Session session;
	private final ExecutorService pool = Executors.newFixedThreadPool(4);
	private String link; // the address the browser opened this app with
	private WebView printing; // kept while Android's print window uses it

	Bridge(MainActivity activity, WebView web) {
		this.activity = activity;
		this.web = web;
		this.session = new Session(activity);
	}

	void close() {
		pool.shutdownNow();
	}

	private void answer(final String id, final JSONObject result) {
		activity.runOnUiThread(new Runnable() {
			@Override
			public void run() {
				if (activity.isDestroyed()) return;
				// U+2028 / U+2029 end a line inside a script on older WebViews.
				String json = result.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
				web.evaluateJavascript("QB.done(" + JSONObject.quote(id) + "," + json + ")", null);
			}
		});
	}

	@JavascriptInterface
	public String info() throws JSONException {
		return new JSONObject().put("server", session.server()).put("signed_in", session.token() != null)
				.put("version", BuildInfo.VERSION).toString();
	}

	/** A method of quick_billing.api.mobile on the signed-in server. */
	@JavascriptInterface
	public void call(final String id, final String method, final String body) {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				answer(id, Http.post(session.server(), method, body, session.token()).json());
			}
		});
	}

	/** Signs in. The token is kept here and taken out of the answer. */
	@JavascriptInterface
	public void login(final String id, final String address, final String body) {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				try {
					String server = Http.resolve(address);
					JSONObject data = new JSONObject(body);
					data.put("device_id", session.deviceId());
					data.put("device_name", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL);
					data.put("app_version", BuildInfo.VERSION);
					Http.Result r = Http.post(server, "login", data.toString(), null);
					if (r.status == 200) {
						JSONObject all = new JSONObject(r.body);
						JSONObject message = all.getJSONObject("message");
						String token = message.optString("token", "");
						if (!token.isEmpty()) {
							session.save(server, token);
							message.remove("token");
						}
						r.body = all.toString();
					}
					answer(id, r.json());
				} catch (Http.Refused e) {
					answer(id, Http.Result.error(e.getMessage()).json());
				} catch (Exception e) {
					answer(id, Http.Result.error("This site did not answer as expected. Check the address.").json());
				}
			}
		});
	}

	/** What a site offers before signing in: {"google", "signup"}. */
	@JavascriptInterface
	public void site(final String id, final String address) {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				try {
					answer(id, Http.post(Http.resolve(address), "ping", "{}", null).json());
				} catch (Http.Refused e) {
					answer(id, Http.Result.error(e.getMessage()).json());
				}
			}
		});
	}

	/** A step of making a new shop, before signing in. */
	@JavascriptInterface
	public void signUp(final String id, final String address, final String method, final String body) {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				try {
					if (!method.startsWith(Http.SIGN_UP)) throw new Http.Refused("This is not a sign-up step.");
					answer(id, Http.post(Http.resolve(address), method, body, null).json());
				} catch (Http.Refused e) {
					answer(id, Http.Result.error(e.getMessage()).json());
				}
			}
		});
	}

	/**
	 * Google's sign-in, which Google allows only in a browser. The extras ask the browser for a
	 * tab over this app (a Custom Tab); a browser without them opens the page as usual.
	 */
	@JavascriptInterface
	public void browse(final String id, final String address, final String path) {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				try {
					if (!path.startsWith("/start?")) throw new Http.Refused("This page can't be opened.");
					final Uri uri = Uri.parse(Http.resolve(address) + path);
					Bundle tab = new Bundle();
					tab.putBinder("android.support.customtabs.extra.SESSION", null);
					activity.startActivity(new Intent(Intent.ACTION_VIEW, uri).putExtras(tab)
							.putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1));
					answer(id, new Http.Result().json());
				} catch (Http.Refused e) {
					answer(id, Http.Result.error(e.getMessage()).json());
				} catch (ActivityNotFoundException e) {
					answer(id, Http.Result.error("No browser found on this phone.").json());
				}
			}
		});
	}

	private String paying; // the call that waits for the checkout to close

	/** Razorpay's checkout over the app. Answers how it was closed: done, closed, or left (by the app's icon). */
	@JavascriptInterface
	public void pay(final String id, final String options) {
		activity.runOnUiThread(new Runnable() {
			@Override
			public void run() {
				if (paying != null) return;
				paying = id;
				activity.startActivityForResult(new Intent(activity, Pay.class).putExtra(Pay.OPTIONS, options)
						.putExtra(Pay.SITE, session.server()), MainActivity.PAY);
			}
		});
	}

	void paid(String how) {
		if (paying == null) return;
		Http.Result r = "offline".equals(how) ? Http.Result.error("The payment page did not open. Check your internet and try again.") : new Http.Result();
		r.body = how == null ? "closed" : how;
		answer(paying, r.json());
		paying = null;
	}

	synchronized boolean keepLink(Intent intent) {
		Uri uri = intent == null ? null : intent.getData();
		if (uri == null || !"signin".equals(uri.getHost())) return false;
		link = uri.toString();
		return true;
	}

	/** The address this app was opened with, once. */
	@JavascriptInterface
	public synchronized String takeLink() {
		String taken = link == null ? "" : link;
		link = null;
		return taken;
	}

	@JavascriptInterface
	public void signOut() {
		session.clear();
		Share.empty(activity);
	}

	/** Downloads the PDF of a bill and opens Android's share window. */
	@JavascriptInterface
	public void sharePdf(final String id, final String name, final String document) {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				try {
					File file = Share.file(activity, document.replaceAll("[^A-Za-z0-9_-]", "-") + ".pdf");
					String body = new JSONObject().put("name", name).toString();
					final Http.Result r = Http.download(session.server(), "entry_pdf", body, session.token(), file);
					if (r.status == 200) {
						final Uri uri = Share.uri(file);
						activity.runOnUiThread(new Runnable() {
							@Override
							public void run() {
								Intent send = new Intent(Intent.ACTION_SEND).setType("application/pdf")
										.putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
								send.setClipData(ClipData.newRawUri(document, uri));
								activity.startActivity(Intent.createChooser(send, document));
							}
						});
					}
					answer(id, r.json());
				} catch (Exception e) {
					answer(id, Http.Result.error("The PDF could not be saved on this phone.").json());
				}
			}
		});
	}

	/** Receipt text to the RawBT app, which prints at once. false = RawBT is not installed. */
	@JavascriptInterface
	public boolean rawbt(String text) {
		try {
			Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("rawbt:" + Uri.encode(text)));
			intent.setPackage("ru.a402d.rawbtprinter");
			activity.startActivity(intent);
			return true;
		} catch (ActivityNotFoundException e) {
			return false;
		}
	}

	/** Android's own print window (also "Save as PDF"). */
	@JavascriptInterface
	public void print(final String html, final String name) {
		activity.runOnUiThread(new Runnable() {
			@Override
			public void run() {
				printing = new WebView(activity); // no scripts, no bridge
				printing.setWebViewClient(new WebViewClient() {
					private boolean sent;

					@Override
					public void onPageFinished(WebView view, String url) {
						if (sent) return;
						sent = true;
						PrintManager manager = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
						manager.print(name, view.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
					}
				});
				printing.loadDataWithBaseURL(session.server() + "/", html, "text/html", "utf-8", null);
			}
		});
	}

	/** A page of the signed-in site, in the phone's browser. */
	@JavascriptInterface
	public boolean openSite(String path) {
		if (!path.startsWith("/") || path.startsWith("//") || session.server().isEmpty()) return false;
		try {
			activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(session.server() + path)));
			return true;
		} catch (ActivityNotFoundException e) {
			return false;
		}
	}

	@JavascriptInterface
	public void bars(final boolean dark) {
		activity.runOnUiThread(new Runnable() {
			@Override
			public void run() {
				activity.setBars(dark);
			}
		});
	}

	@JavascriptInterface
	public void tick() {
		activity.runOnUiThread(new Runnable() {
			@Override
			public void run() {
				web.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
			}
		});
	}

	@JavascriptInterface
	public void beep() {
		pool.execute(new Runnable() {
			@Override
			public void run() {
				try {
					ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 80);
					tone.startTone(ToneGenerator.TONE_PROP_BEEP, 120);
					Thread.sleep(180);
					tone.release();
				} catch (RuntimeException e) {
					// no sound on this phone
				} catch (InterruptedException e) {
					Thread.currentThread().interrupt();
				}
			}
		});
	}
}
