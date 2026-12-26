#!/bin/bash
# Builds dist/quick-billing.apk without Android Studio, with Ubuntu's own packages:
#   sudo apt install openjdk-21-jdk-headless aapt apksigner zipalign dalvik-exchange libandroid-23-java
# Signs with KEYSTORE (KEY_ALIAS, KEY_PASS) or, when not set, with a test key it makes.
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
SRC=app/src/main
OUT=build/apk
VERSION=$(sed -n 's/.*versionName "\([^"]*\)".*/\1/p' app/build.gradle)
CODE=$(sed -n 's/.*versionCode \([0-9]*\).*/\1/p' app/build.gradle)
grep -q "VERSION = \"$VERSION\"" $SRC/java/ai/cryogen/quickbilling/BuildInfo.java || { echo "BuildInfo.java and build.gradle have different versions"; exit 1; }
rm -rf $OUT; mkdir -p $OUT/classes dist

# This APK targets Android 15 (Ubuntu's SDK is old); the Play Store bundle from Android Studio targets 16.
# Gradle takes the package name from build.gradle; aapt wants it in the manifest.
sed 's/<manifest /<manifest package="ai.cryogen.quickbilling" /; /android:enableOnBackInvokedCallback=/d' $SRC/AndroidManifest.xml > $OUT/AndroidManifest.xml
aapt package -f -m -J $OUT -M $OUT/AndroidManifest.xml -S $SRC/res -A $SRC/assets -I "$SDK" \
	--custom-package ai.cryogen.quickbilling --min-sdk-version 24 --target-sdk-version 35 \
	--version-code "$CODE" --version-name "$VERSION" -0 wasm -0 webp -F $OUT/app.unaligned.apk
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$SDK" -classpath "$SDK" -d $OUT/classes \
	$(find $SRC/java -name '*.java')
dalvik-exchange --dex --min-sdk-version=24 --output=$OUT/classes.dex $OUT/classes
(cd $OUT && aapt add app.unaligned.apk classes.dex > /dev/null)
zipalign -f 4 $OUT/app.unaligned.apk $OUT/app.apk

if [ -z "${KEYSTORE:-}" ]; then
	KEYSTORE=test.keystore; KEY_ALIAS=test; export KEY_PASS=android
	[ -f $KEYSTORE ] || keytool -genkeypair -keystore $KEYSTORE -alias test -storepass android -keypass android \
		-keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Quick Billing Test"
fi
export KEY_PASS
apksigner sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:KEY_PASS --out dist/quick-billing.apk $OUT/app.apk
rm -f dist/*.idsig
echo "dist/quick-billing.apk  $VERSION ($CODE)"
