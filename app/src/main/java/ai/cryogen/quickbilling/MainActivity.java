package ai.cryogen.quickbilling;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/**
 * Shows the app's own screens (assets/www) in a WebView. The web side never reaches
 * the network for data: every server call goes through {@link Bridge}, which adds the
 * phone's token, so the token is never visible to the page.
 */
public class MainActivity extends Activity {
	/** Reserved by Android for app assets; a secure origin, which the camera needs. */
	static final String ORIGIN = "https://appassets.androidplatform.net/";
	private static final int CAMERA = 7;

	private WebView web;
	private FrameLayout root;
	private Bridge bridge;
	private PermissionRequest camera;

	@Override
	protected void onCreate(Bundle state) {
		super.onCreate(state);
		requestWindowFeature(Window.FEATURE_NO_TITLE);
		root = new FrameLayout(this);
		web = new WebView(this);
		root.addView(web, new FrameLayout.LayoutParams(-1, -1));
		setContentView(root);

		// Keeps the page clear of the status bar, the navigation bar and the keyboard,
		// also where Android draws apps edge to edge (Android 15 and later).
		root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
			@Override
			public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
				v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
						in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
				return in.consumeSystemWindowInsets();
			}
		});

		WebSettings s = web.getSettings();
		s.setJavaScriptEnabled(true);
		s.setDomStorageEnabled(true);
		s.setAllowFileAccess(false);
		s.setAllowContentAccess(false);
		s.setMediaPlaybackRequiresUserGesture(false);
		s.setTextZoom(100);
		// Item pictures of a shop server on the local network (http).
		s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
		web.setOverScrollMode(View.OVER_SCROLL_NEVER);
		web.setBackgroundColor(Color.TRANSPARENT);
		web.setWebViewClient(new Assets());
		web.setWebChromeClient(new Chrome());
		bridge = new Bridge(this, web);
		if (state == null) bridge.keepLink(getIntent());
		web.addJavascriptInterface(bridge, "Android");
		boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
				== Configuration.UI_MODE_NIGHT_YES;
		setBars(dark);
		web.loadUrl(ORIGIN + "index.html");
	}

	/** Opened again by the browser, after Google. */
	@Override
	protected void onNewIntent(Intent intent) {
		super.onNewIntent(intent);
		if (bridge.keepLink(intent)) web.evaluateJavascript("window.QB && QB.link && QB.link()", null);
	}

	static final int PAY = 7;

	@Override
	protected void onActivityResult(int request, int result, Intent data) {
		super.onActivityResult(request, result, data);
		if (request == PAY) bridge.paid(data == null ? "left" : data.getStringExtra(Pay.HOW));
	}

	/** Colour of the system bars, following the look chosen in the app. */
	void setBars(boolean dark) {
		int color = Color.parseColor(dark ? "#070b1c" : "#f4f6fd");
		root.setBackgroundColor(color);
		Window w = getWindow();
		w.setStatusBarColor(color);
		// Dark buttons on a light navigation bar exist from Android 8.1's theme / 8.0's flag on.
		w.setNavigationBarColor(!dark && Build.VERSION.SDK_INT < 26 ? Color.BLACK : color);
		int flags = 0;
		if (!dark) {
			flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
			if (Build.VERSION.SDK_INT >= 26) flags |= 0x10; // SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
		}
		w.getDecorView().setSystemUiVisibility(flags);
	}

	@Override
	public void onBackPressed() {
		web.evaluateJavascript("!!(window.QB && QB.back && QB.back())", new ValueCallback<String>() {
			@Override
			public void onReceiveValue(String handled) {
				if (!"true".equals(handled)) moveTaskToBack(true);
			}
		});
	}

	@Override
	protected void onPause() {
		super.onPause();
		// Lets go of the camera when the app is left while scanning.
		web.evaluateJavascript("window.Scanner_close && Scanner_close()", null);
	}

	@Override
	protected void onDestroy() {
		bridge.close();
		root.removeView(web);
		web.destroy();
		super.onDestroy();
	}

	@Override
	public void onRequestPermissionsResult(int code, String[] names, int[] results) {
		if (code != CAMERA || camera == null) return;
		PermissionRequest asked = camera;
		camera = null;
		if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
			asked.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
		} else {
			asked.deny();
		}
	}

	private class Chrome extends WebChromeClient {
		@Override
		public void onPermissionRequest(final PermissionRequest request) {
			boolean ours = ORIGIN.startsWith(request.getOrigin().toString());
			boolean video = request.getResources().length == 1
					&& PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(request.getResources()[0]);
			if (!ours || !video) {
				request.deny();
			} else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
				request.grant(request.getResources());
			} else {
				camera = request;
				requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
			}
		}
	}

	private class Assets extends WebViewClient {
		private final Map<String, String> types = new HashMap<String, String>();

		Assets() {
			types.put("html", "text/html");
			types.put("js", "text/javascript");
			types.put("css", "text/css");
			types.put("svg", "image/svg+xml");
			types.put("webp", "image/webp");
			types.put("wasm", "application/wasm");
			types.put("woff2", "font/woff2");
		}

		@Override
		public WebResourceResponse shouldInterceptRequest(WebView view, android.webkit.WebResourceRequest request) {
			String url = request.getUrl().toString();
			if (!url.startsWith(ORIGIN)) return null; // item pictures
			String path = request.getUrl().getPath().substring(1);
			String type = types.get(path.substring(path.lastIndexOf('.') + 1));
			try {
				if (type == null || path.contains("..")) throw new IOException(path);
				boolean text = type.startsWith("text/") || type.endsWith("xml");
				return new WebResourceResponse(type, text ? "utf-8" : null, getAssets().open("www/" + path));
			} catch (IOException e) {
				return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
			}
		}

		/** The page never leaves the app; a web link opens in the browser. */
		@Override
		public boolean shouldOverrideUrlLoading(WebView view, String url) {
			if (url.startsWith(ORIGIN)) return false;
			if (url.startsWith("https://")) {
				try {
					startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
				} catch (RuntimeException e) {
					// no browser
				}
			}
			return true;
		}
	}
}
