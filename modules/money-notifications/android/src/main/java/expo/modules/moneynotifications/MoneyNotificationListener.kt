package expo.modules.moneynotifications

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class MoneyNotificationListener : NotificationListenerService() {

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    val notification = sbn?.notification ?: return
    val pkg = sbn.packageName ?: return
    // Only look at payment apps and SMS apps. Every other app's notifications are ignored entirely.
    if (pkg !in WATCHED_PACKAGES) return
    if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

    val extras = notification.extras
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
      ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
    val combined = "$title $text"

    // Cheap pre-filter: needs a money amount AND a payment word. The precise parsing happens in the app.
    if (!AMOUNT.containsMatchIn(combined) || !PAYMENT_WORD.containsMatchIn(combined)) return

    QueueStore.add(this, pkg, title, text, sbn.postTime)
    notifyUser()
  }

  private fun notifyUser() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL_ID, "Detected payments", NotificationManager.IMPORTANCE_DEFAULT)
    )
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("moneymanager://detected")).setPackage(packageName)
    val pending = PendingIntent.getActivity(
      this, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
    val built = Notification.Builder(this, CHANNEL_ID)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle("Payment detected")
      .setContentText("Tap to review and add it to Money Manager")
      .setContentIntent(pending)
      .setAutoCancel(true)
      .build()
    // Posting needs the notification permission; if it was not granted this is simply a no-op.
    manager.notify(NOTIFICATION_ID, built)
  }

  companion object {
    private const val CHANNEL_ID = "detected_payments"
    private const val NOTIFICATION_ID = 4242

    private val AMOUNT = Regex("(?i)(₹|rs\\.?|inr)\\s*[\\d,]+(\\.\\d{1,2})?")
    private val PAYMENT_WORD = Regex("(?i)\\b(paid|sent|debited|credited|received|spent|withdrawn)\\b")

    val WATCHED_PACKAGES = setOf(
      "com.google.android.apps.nbu.paisa.user", // Google Pay
      "com.phonepe.app",                        // PhonePe
      "net.one97.paytm",                        // Paytm
      "in.org.npci.upiapp",                     // BHIM
      "com.google.android.apps.messaging",      // Google Messages (bank debit/credit SMS)
      "com.android.mms",                        // stock Messages
      "com.samsung.android.messaging",          // Samsung Messages
      "com.coloros.mms"                         // realme / Oppo Messages
    )
  }
}
