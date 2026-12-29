package org.nicotine.inspector;

import android.app.Activity;
import android.app.Fragment;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import org.nicotine.runtime.Bridge;

/** App-owned SAF picker; the unchanged host Activity forwards fragment results. */
public final class Picker extends Fragment {
    private static volatile long callback;
    private boolean launched;

    public static void begin(Activity activity, long token) {
        if (activity.getFragmentManager().findFragmentByTag("inspector-picker") != null)
            throw new IllegalStateException("A file picker is already open");
        callback = token;
        activity.getFragmentManager().beginTransaction()
            .add(new Picker(), "inspector-picker").commit();
    }

    public static void cancel() { callback = 0; }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setRetainInstance(true);
    }

    @Override public void onResume() {
        super.onResume();
        if (launched) return;
        launched = true;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        try { startActivityForResult(intent, 1); }
        catch (Exception failure) { finish(null, failure.toString()); }
    }

    @Override public void onActivityResult(int request, int code, Intent data) {
        if (request != 1) return;
        if (code != Activity.RESULT_OK || data == null || data.getData() == null) {
            finish(null, null);
            return;
        }
        final Activity activity = getActivity();
        final Uri uri = data.getData();
        new Thread(() -> {
            File temporary = null;
            try {
                String name = "selected-file";
                try (Cursor cursor = activity.getContentResolver().query(uri,
                        new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
                }
                if (name == null || name.isEmpty()) name = "selected-file";
                name = name.replaceAll("[\\\\/\\x00-\\x1f]", "_");
                if (name.equals(".") || name.equals("..")) name = "selected-file";
                File directory = new File(activity.getFilesDir(), "nicotine/inspector/imported");
                if (!directory.isDirectory() && !directory.mkdirs())
                    throw new IllegalStateException("Cannot create private import directory");
                temporary = File.createTempFile("import-", ".part", directory);
                long size = 0;
                try (InputStream input = activity.getContentResolver().openInputStream(uri);
                     FileOutputStream output = new FileOutputStream(temporary)) {
                    if (input == null) throw new IllegalStateException("Cannot read selected document");
                    byte[] buffer = new byte[65536];
                    int count;
                    while ((count = input.read(buffer)) >= 0) {
                        size += count;
                        if (size > 128L * 1024 * 1024)
                            throw new IllegalStateException("Android import exceeds 128 MiB");
                        output.write(buffer, 0, count);
                    }
                }
                File destination = new File(directory, name);
                if (!temporary.renameTo(destination)) throw new IllegalStateException("Cannot save imported document");
                for (File old : directory.listFiles())
                    if (!old.equals(destination)) old.delete();
                finish(destination.getAbsolutePath(), null);
            } catch (Exception failure) {
                if (temporary != null) temporary.delete();
                finish(null, failure.toString());
            }
        }, "Nicotine-Inspector-Import").start();
    }

    private void finish(String path, String error) {
        Activity activity = getActivity();
        if (activity != null) activity.runOnUiThread(() -> {
            long token = callback;
            if (token != 0) {
                callback = 0;
                Bridge.dispatch(token, "document", new Object[]{path, error});
                Bridge.pump();
            }
            if (isAdded()) getFragmentManager().beginTransaction().remove(this).commitAllowingStateLoss();
        });
    }
}
