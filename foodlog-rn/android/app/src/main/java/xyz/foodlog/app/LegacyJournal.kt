package xyz.foodlog.app

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import org.json.JSONObject

// Copy old photo-heavy rows inside SQLite. Reading one giant value through
// AsyncStorage can exceed Android's CursorWindow before JS has a chance to split it.
internal fun migrateLegacyJournal(context: Context) {
  val file = context.getDatabasePath("RKStorage")
  if (!file.exists()) return
  try {
    SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
      db.beginTransaction()
      try {
        fun value(key: String) = db.rawQuery("SELECT value FROM catalystLocalStorage WHERE key=?", arrayOf(key)).use {
          if (it.moveToFirst()) it.getString(0) else null
        }
        val legacy = "foodlog_state_v2"
        val length = db.rawQuery("SELECT length(value) FROM catalystLocalStorage WHERE key=?", arrayOf(legacy)).use {
          if (it.moveToFirst()) it.getInt(0) else 0
        }
        if (length == 0) return
        val user = value("foodlog_auth_v1")?.let { JSONObject(it).optJSONObject("user") } ?: return
        val owner = user.optString("id").ifBlank { user.optString("email") }
        if (owner.isBlank()) return
        val legacyOwner = value("foodlog_legacy_owner")
        if (legacyOwner != null && legacyOwner != owner) return
        val base = "foodlog_journal_v3:" + owner
        if (value(base) != null) return
        db.maximumSize = maxOf(db.maximumSize, 128L * 1024 * 1024)
        val chunk = 200000
        val count = (length + chunk - 1) / chunk
        for (i in 0 until count) {
          db.execSQL("INSERT OR REPLACE INTO catalystLocalStorage(key,value) SELECT ?,substr(value,?,?) FROM catalystLocalStorage WHERE key=?",
            arrayOf<Any>(base + ":0:" + i, i * chunk + 1, chunk, legacy))
        }
        db.execSQL("INSERT INTO catalystLocalStorage(key,value) VALUES(?,?)",
          arrayOf(base, JSONObject().put("slot", 0).put("count", count).toString()))
        db.execSQL("DELETE FROM catalystLocalStorage WHERE key=?", arrayOf(legacy))
        db.setTransactionSuccessful()
      } finally { db.endTransaction() }
    }
  } catch (error: Exception) {
    Log.w("FoodlogJournal", "Local journal migration deferred", error)
  }
}
