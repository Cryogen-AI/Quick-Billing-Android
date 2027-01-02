package ai.cryogen.quickbilling;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * Razorpay's checkout over the app's screen, with the phone's UPI apps opened from it
 * (Razorpay: "UPI Intent in WebView"). A WebView of its own, without the app's bridge. It
 * answers only how it was closed: whether the plan is paid, the server asks Razorpay.
 */
public class Pay extends Activity {
	static final String OPTIONS = "options", SITE = "site", HOW = "how";
	private WebView web;

	@Override
	protected void onCreate(Bundle state) {
		super.onCreate(state);
		LinearLayout root = new LinearLayout(this);
		root.setOrientation(LinearLayout.VERTICAL);
		root.setBackgroundColor(Color.WHITE);
		root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
			@Override
			public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
				v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
						in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
				return in.consumeSystemWindowInsets();
			}
		});
		getWindow().setStatusBarColor(Color.WHITE);
		getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

		float dp = getResources().getDisplayMetrics().density;
		LinearLayout bar = new LinearLayout(this);
		bar.setGravity(Gravity.CENTER_VERTICAL);
		bar.setPadding((int) (18 * dp), 0, (int) (6 * dp), 0);
		TextView title = new TextView(this);
		title.setText("Pay for your plan");
		title.setTextSize(18);
		title.setTextColor(Color.parseColor("#171a3a"));
		bar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
		Button close = new Button(this, null, android.R.attr.borderlessButtonStyle);
		close.setText("Close");
		close.setAllCaps(false);
		close.setTextSize(16);
		close.setOnClickListener(new View.OnClickListener() {
			@Override
			public void onClick(View v) {
				end("closed");
			}
		});
		bar.addView(close, new LinearLayout.LayoutParams(-2, -2));
		root.addView(bar, new LinearLayout.LayoutParams(-1, (int) (54 * dp)));

		web = new WebView(this);
		WebSettings s = web.getSettings();
		s.setJavaScriptEnabled(true);
		s.setDomStorageEnabled(true);
		s.setJavaScriptCanOpenWindowsAutomatically(true);
		s.setAllowFileAccess(false);
		s.setAllowContentAccess(false);
		web.setWebViewClient(new Client());
		root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
		setContentView(root);
		try {
			// In a script "<" could end it; U+2028 / U+2029 end a line on older WebViews.
			String options = getIntent().getStringExtra(OPTIONS).replace("<", "\\u003c")
					.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
			String page = read("www/pay.html").replace("/*OPTIONS*/ {}", options);
			// With the site's address: Razorpay knows the shop by it.
			web.loadDataWithBaseURL(getIntent().getStringExtra(SITE) + "/", page, "text/html", "utf-8", null);
		} catch (IOException e) {
			end("offline");
		}
	}

	private String read(String name) throws IOException {
		InputStream in = getAssets().open(name);
		try {
			ByteArrayOutputStream out = new ByteArrayOutputStream();
			byte[] buffer = new byte[8192];
			for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
			return out.toString("UTF-8");
		} finally {
			in.close();
		}
	}

	private void end(String how) {
		setResult(RESULT_OK, new Intent().putExtra(HOW, how));
		finish();
	}

	@Override
	public void onBackPressed() {
		end("closed");
	}

	@Override
	protected void onDestroy() {
		((LinearLayout) web.getParent()).removeView(web);
		web.destroy();
		super.onDestroy();
	}

	private class Client extends WebViewClient {
		@Override
		public boolean shouldOverrideUrlLoading(WebView view, String url) {
			Uri uri = Uri.parse(url);
			String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(java.util.Locale.ROOT);
			if (scheme.equals("https") || scheme.equals("about")) return false; // Razorpay's and a bank's own pages
			if (scheme.equals("cryogenpay")) {
				String how = uri.getHost();
				end("done".equals(how) || "offline".equals(how) ? how : "closed");
			} else if (!scheme.matches("|http|file|content|data|javascript|blob")) {
				open(url, scheme);
			}
			return true;
		}

		/** A UPI app, as a browser opens it: never one of an app's private screens. */
		private void open(String url, String scheme) {
			try {
				Intent app = scheme.equals("intent") ? Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
						: new Intent(Intent.ACTION_VIEW, Uri.parse(url));
				app.addCategory(Intent.CATEGORY_BROWSABLE);
				app.setComponent(null);
				app.setSelector(null);
				app.setFlags(0);
				startActivityForResult(app, 1); // the app's answer is not used: the checkout asks Razorpay
			} catch (ActivityNotFoundException e) {
				Toast.makeText(Pay.this, "This app is not on your phone. Pick another one.", Toast.LENGTH_LONG).show();
			} catch (java.net.URISyntaxException | SecurityException e) {
				Toast.makeText(Pay.this, "This payment app could not be opened.", Toast.LENGTH_LONG).show();
			}
		}
	}
}
