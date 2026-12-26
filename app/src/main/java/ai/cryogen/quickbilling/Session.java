package ai.cryogen.quickbilling;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.security.KeyStore;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The server and this phone's token, encrypted with a key that never leaves the Android Keystore. */
final class Session {
	private static final String KEY = "quick-billing-token";
	private static final String STORE = "AndroidKeyStore";
	private final SharedPreferences prefs;
	private String token;

	Session(Context context) {
		prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE);
		token = decrypt(prefs.getString("token", null));
	}

	synchronized String server() {
		return prefs.getString("server", "");
	}

	synchronized String token() {
		return token;
	}

	/** Random, made on first use: lets the server replace this phone's earlier token. */
	synchronized String deviceId() {
		String id = prefs.getString("device", null);
		if (id == null) {
			id = UUID.randomUUID().toString();
			prefs.edit().putString("device", id).apply();
		}
		return id;
	}

	synchronized void save(String server, String newToken) {
		token = newToken;
		// If this phone's key store fails, the user just signs in again next time.
		prefs.edit().putString("server", server).putString("token", encrypt(newToken)).apply();
	}

	synchronized void clear() {
		token = null;
		prefs.edit().remove("token").apply();
	}

	private static SecretKey key() throws Exception {
		KeyStore store = KeyStore.getInstance(STORE);
		store.load(null);
		if (store.containsAlias(KEY)) return (SecretKey) store.getKey(KEY, null);
		KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
		maker.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
				.setBlockModes(KeyProperties.BLOCK_MODE_GCM)
				.setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
		return maker.generateKey();
	}

	private static String encrypt(String text) {
		try {
			Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
			cipher.init(Cipher.ENCRYPT_MODE, key());
			return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":"
					+ Base64.encodeToString(cipher.doFinal(text.getBytes("UTF-8")), Base64.NO_WRAP);
		} catch (Exception e) {
			return null;
		}
	}

	private static String decrypt(String saved) {
		if (saved == null) return null;
		try {
			String[] parts = saved.split(":");
			Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
			cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
			return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), "UTF-8");
		} catch (Exception e) {
			return null;
		}
	}
}
