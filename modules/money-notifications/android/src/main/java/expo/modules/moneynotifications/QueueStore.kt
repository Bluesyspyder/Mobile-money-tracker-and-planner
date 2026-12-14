package expo.modules.moneynotifications

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * A tiny on-device queue between the notification listener (which can run while the app is closed)
 * and the JavaScript side (which parses the text and saves it). Nothing here leaves the phone.
 */
object QueueStore {
  private const val PREFS = "money_notification_queue"
  private const val KEY = "items"
  private const val MAX_ITEMS = 300

  @Synchronized
  fun add(context: Context, pkg: String, title: String, text: String, postTime: Long) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val items = JSONArray(prefs.getString(KEY, "[]"))
    items.put(
      JSONObject()
        .put("package", pkg)
        .put("title", title)
        .put("text", text)
        .put("postTime", postTime)
    )
    // Keep only the newest MAX_ITEMS so a long gap without opening the app cannot grow this forever.
    val trimmed = JSONArray()
    for (i in maxOf(0, items.length() - MAX_ITEMS) until items.length()) trimmed.put(items.get(i))
    prefs.edit().putString(KEY, trimmed.toString()).apply()
  }

  /** Returns everything queued as a JSON array string and empties the queue. */
  @Synchronized
  fun drain(context: Context): String {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val json = prefs.getString(KEY, "[]") ?: "[]"
    prefs.edit().putString(KEY, "[]").apply()
    return json
  }
}
