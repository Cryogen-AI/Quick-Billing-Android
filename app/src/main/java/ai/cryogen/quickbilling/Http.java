package ai.cryogen.quickbilling;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.regex.Pattern;

/** Calls to quick_billing.api.mobile. */
final class Http {
	static final String API = "/api/method/quick_billing.api.mobile.";
	/** The steps to make a new shop: billing_hub/signup.py. */
	static final String SIGN_UP = "app_";
	private static final Charset UTF8 = Charset.forName("UTF-8");
	private static final Pattern METHOD = Pattern.compile("[a-z_]{1,40}");
	/** Hosts of the local network: only these may be used without https. */
	private static final Pattern LOCAL = Pattern.compile(
			"localhost|127\\.\\d+\\.\\d+\\.\\d+|10\\.\\d+\\.\\d+\\.\\d+|192\\.168\\.\\d+\\.\\d+"
					+ "|172\\.(1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+|[a-z0-9-]+(\\.(local|lan|localhost|internal))?");

	private Http() {}

	/** An address the app will not use, with the reason for the user. */
	static class Refused extends Exception {
		Refused(String message) {
			super(message);
		}
	}

	static class Result {
		int status;
		String body = "";
		String error;

		static Result error(String message) {
			Result r = new Result();
			r.status = 400;
			r.error = message;
			return r;
		}

		JSONObject json() {
			try {
				return new JSONObject().put("status", status).put("body", body).put("error", error);
			} catch (JSONException e) {
				throw new IllegalStateException(e);
			}
		}
	}

	/** "yourshop.com/app" -> "https://yourshop.com", checked to be a Quick Billing site. */
	static String resolve(String address) throws Refused {
		String text = address.trim();
		if (!text.matches("(?i)https?://.*")) {
			String host = text.split("[:/]", 2)[0].toLowerCase(java.util.Locale.ROOT);
			text = (LOCAL.matcher(host).matches() ? "http://" : "https://") + text;
		}
		for (int hop = 0; hop < 4; hop++) {
			String origin = origin(text);
			Result r = send(origin, "ping", "GET", null, null, null);
			if (r.status == 200) {
				try {
					if ("quick_billing".equals(new JSONObject(r.body).getJSONObject("message").optString("app"))) {
						return origin;
					}
				} catch (JSONException e) {
					// not ours
				}
			}
			if (r.status >= 300 && r.status < 400 && r.body.matches("(?i)https?://.*")) {
				text = r.body; // e.g. http -> https, or shop.com -> www.shop.com
				continue;
			}
			if (r.status == 0) throw new Refused("Can't reach " + origin.replaceFirst("https?://", "") + ". Check the address and your internet.");
			throw new Refused("Quick Billing was not found on this site. Check the address, or update the quick_billing app on the server.");
		}
		throw new Refused("This site keeps redirecting. Check the address.");
	}

	private static String origin(String text) throws Refused {
		try {
			URL url = new URL(text);
			String host = url.getHost().toLowerCase(java.util.Locale.ROOT);
			if (host.isEmpty() || url.getUserInfo() != null) throw new Refused("Check the site address.");
			boolean https = "https".equals(url.getProtocol());
			if (!https && !LOCAL.matcher(host).matches()) {
				throw new Refused("This site does not use https, so your password would not be safe.");
			}
			return url.getProtocol() + "://" + host + (url.getPort() > 0 ? ":" + url.getPort() : "");
		} catch (java.net.MalformedURLException e) {
			throw new Refused("Check the site address.");
		}
	}

	static Result post(String server, String method, String body, String token) {
		return send(server, method, "POST", body, token, null);
	}

	static Result download(String server, String method, String body, String token, File file) {
		return send(server, method, "POST", body, token, file);
	}

	/** Status 0 = no answer. A redirect's body is its new address. */
	private static Result send(String server, String method, String verb, String body, String token, File file) {
		Result r = new Result();
		if (server.isEmpty() || !METHOD.matcher(method).matches()) return r;
		HttpURLConnection c = null;
		try {
			c = (HttpURLConnection) new URL(server + (method.startsWith(SIGN_UP) ? "/api/method/billing_hub.signup." : API) + method).openConnection();
			c.setConnectTimeout(15000);
			c.setReadTimeout(method.startsWith(SIGN_UP) ? 120000 : 60000); // making a shop takes longer
			c.setInstanceFollowRedirects(false); // never carry the token to another address
			c.setUseCaches(false);
			c.setRequestMethod(verb);
			c.setRequestProperty("Accept", "application/json");
			c.setRequestProperty("User-Agent", "QuickBilling/" + BuildInfo.VERSION + " Android");
			if (token != null) c.setRequestProperty("X-Quick-Billing-Token", token);
			if (body != null) {
				byte[] bytes = body.getBytes(UTF8);
				c.setDoOutput(true);
				c.setFixedLengthStreamingMode(bytes.length);
				c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
				OutputStream out = c.getOutputStream();
				out.write(bytes);
				out.close();
			}
			int status = c.getResponseCode();
			if (status >= 300 && status < 400) {
				String to = c.getHeaderField("Location");
				r.body = to == null ? "" : new URL(c.getURL(), to).toString();
			} else {
				InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
				if (in != null) {
					OutputStream out = file != null && status == 200 ? new FileOutputStream(file) : new ByteArrayOutputStream();
					try {
						byte[] buffer = new byte[16384];
						for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
					} finally {
						out.close();
						in.close();
					}
					if (out instanceof ByteArrayOutputStream) r.body = new String(((ByteArrayOutputStream) out).toByteArray(), UTF8);
				}
			}
			r.status = status;
		} catch (IOException e) {
			r.status = 0;
			r.body = "";
			if (e instanceof javax.net.ssl.SSLException) r.error = "The site's security certificate is not valid, or the connection was cut.";
		} finally {
			if (c != null) c.disconnect();
		}
		return r;
	}
}
