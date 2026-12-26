package ai.cryogen.quickbilling;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/** Lends one downloaded bill PDF, read only, to the app the user shares it with. */
public class Share extends ContentProvider {
	static final String AUTHORITY = "ai.cryogen.quickbilling.share";

	private static File folder(Context context) {
		File folder = new File(context.getCacheDir(), "bills");
		folder.mkdirs();
		return folder;
	}

	static File file(Context context, String name) {
		return new File(folder(context), name);
	}

	static Uri uri(File file) {
		return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(file.getName()).build();
	}

	/** On sign out. */
	static void empty(Context context) {
		File[] files = folder(context).listFiles();
		if (files != null) for (File f : files) f.delete();
	}

	private File find(Uri uri) throws FileNotFoundException {
		String name = uri.getLastPathSegment();
		if (name == null || !name.matches("[A-Za-z0-9_-]+\\.pdf")) throw new FileNotFoundException();
		return file(getContext(), name);
	}

	@Override
	public boolean onCreate() {
		return true;
	}

	@Override
	public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
		if (!"r".equals(mode)) throw new SecurityException("read only");
		return ParcelFileDescriptor.open(find(uri), ParcelFileDescriptor.MODE_READ_ONLY);
	}

	@Override
	public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
		if (columns == null) columns = new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
		MatrixCursor cursor = new MatrixCursor(columns, 1);
		try {
			File file = find(uri);
			Object[] row = new Object[columns.length];
			for (int i = 0; i < columns.length; i++) {
				if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) row[i] = file.getName();
				else if (OpenableColumns.SIZE.equals(columns[i])) row[i] = file.length();
			}
			cursor.addRow(row);
		} catch (FileNotFoundException e) {
			// empty answer
		}
		return cursor;
	}

	@Override
	public String getType(Uri uri) {
		return "application/pdf";
	}

	@Override
	public Uri insert(Uri uri, ContentValues values) {
		throw new UnsupportedOperationException();
	}

	@Override
	public int delete(Uri uri, String where, String[] args) {
		throw new UnsupportedOperationException();
	}

	@Override
	public int update(Uri uri, ContentValues values, String where, String[] args) {
		throw new UnsupportedOperationException();
	}
}
