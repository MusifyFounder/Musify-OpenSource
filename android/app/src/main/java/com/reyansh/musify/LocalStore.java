package com.reyansh.musify;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

final class LocalStore extends SQLiteOpenHelper {
    private static LocalStore instance;

    static synchronized LocalStore get(Context context) {
        if (instance == null) instance = new LocalStore(context.getApplicationContext());
        return instance;
    }

    private LocalStore(Context context) {
        super(context, "musify-local.db", null, 1);
        setWriteAheadLoggingEnabled(true);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE entries (owner TEXT NOT NULL, bucket TEXT NOT NULL, key TEXT NOT NULL," +
            " value TEXT NOT NULL, expires INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(owner,bucket,key))");
        db.execSQL("CREATE INDEX entries_age ON entries(bucket, updated)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        throw new IllegalStateException("Missing Musify database migration");
    }

    void verify() {
        try (Cursor cursor = getWritableDatabase().rawQuery("SELECT count(*) FROM (SELECT 1 FROM entries LIMIT 1)", null)) {
            if (!cursor.moveToFirst()) throw new IllegalStateException("Local library schema unavailable");
        }
    }

    String get(String owner, String bucket, String key) {
        try (Cursor cursor = getReadableDatabase().query("entries", new String[]{"value"},
            "owner=? AND bucket=? AND key=? AND expires>?",
            new String[]{owner, bucket, key, Long.toString(System.currentTimeMillis())}, null, null, null)) {
            return cursor.moveToFirst() ? cursor.getString(0) : null;
        }
    }

    void put(String owner, String bucket, String key, String value, long ttl) {
        SQLiteDatabase db = getWritableDatabase();
        String[] where = {owner, bucket, key};
        if (value == null) {
            db.delete("entries", "owner=? AND bucket=? AND key=?", where);
            return;
        }
        long now = System.currentTimeMillis();
        ContentValues row = new ContentValues();
        row.put("owner", owner);
        row.put("bucket", bucket);
        row.put("key", key);
        row.put("value", value);
        row.put("updated", now);
        row.put("expires", ttl == 0 ? Long.MAX_VALUE : now + ttl);
        db.beginTransaction();
        try {
            db.insertWithOnConflict("entries", null, row, SQLiteDatabase.CONFLICT_REPLACE);
            if (ttl > 0) {
                db.delete("entries", "expires<=?", new String[]{Long.toString(now)});
                db.execSQL("DELETE FROM entries WHERE bucket=? AND rowid NOT IN " +
                    "(SELECT rowid FROM entries WHERE bucket=? ORDER BY updated DESC,rowid DESC LIMIT 96)",
                    new Object[]{bucket, bucket});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }
}
