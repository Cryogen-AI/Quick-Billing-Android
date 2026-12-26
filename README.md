# Quick Billing for Android

Billing, stock receipts, stock and reports of the `quick_billing` ERPNext app, on a phone.
Android 7 or later. The site needs the `quick_billing` version that has `quick_billing/api/mobile.py`.

## Build

**Android Studio:** open this folder and press Run. For the Play Store: *Build > Generate Signed
App Bundle*, with your own key (Google Play needs target API 36, set in `app/build.gradle`).

**Ubuntu, without Android Studio:** `./build-apk.sh` makes `dist/quick-billing.apk` (the needed
packages are listed at the top of the script). Sign with your own key:

    KEYSTORE=my.jks KEY_ALIAS=mykey KEY_PASS=... ./build-apk.sh

Android only updates an installed app when the new APK has the same key. Keep your key safe, and
use it from the first APK you give to customers.

The app signs in to `LIVE_SITE` (`assets/www/core.js`), https://cryogenai.frappe.cloud. Another site can be
typed under *Change site* on the login screen.

New version: raise `versionCode` and `versionName` in `app/build.gradle` and `VERSION` in `BuildInfo.java`.

## How it is made

| | |
|---|---|
| `assets/www/` | the screens: `core.js` (server calls, helpers), `screens.js`, `scan.js` (camera barcodes, zxing-wasm), `app.css` |
| `Bridge.java` | what the screens can ask of the phone: server calls, print, share, beep |
| `Http.java` | calls to `quick_billing.api.mobile`; https only, except on the local network |
| `Session.java` | the phone's token, encrypted with the Android Keystore; the screens never see it |
| `Share.java` | lends a bill's PDF to the app it is shared with |

A bill is kept on the phone until the server confirms it, and carries an id, so sending it again
after a lost connection can't make it twice.

Printing: bills go to the free **RawBT** app when it is installed (receipt printers), else to
Android's print window. Change it under More > Printing.
