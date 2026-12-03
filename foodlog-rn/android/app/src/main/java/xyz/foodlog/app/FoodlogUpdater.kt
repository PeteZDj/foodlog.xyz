package xyz.foodlog.app

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import java.io.File
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

class UpdateFileProvider : FileProvider()

/** Only website builds expose the installer. Android owns the final confirmation. */
class FoodlogUpdater(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "FoodlogUpdater"
    override fun getConstants(): Map<String, Any> = mapOf("website" to (BuildConfig.FLAVOR == "website"))
    private val busy = AtomicBoolean(false)
    private val permissionRequest = 18410
    private var afterSettings: (() -> Unit)? = null

    init {
        context.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
                if (requestCode == permissionRequest) {
                    val resume = afterSettings
                    afterSettings = null
                    resume?.invoke()
                }
            }
        })
    }

    private fun digest(file: File): String {
        val sha = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered().use { input ->
            val buffer = ByteArray(65536)
            while (true) {
                val count = input.read(buffer)
                if (count == -1) break
                sha.update(buffer, 0, count)
            }
        }
        return sha.digest().joinToString("") { "%02x".format(it) }
    }

    @Suppress("DEPRECATION")
    private fun verify(file: File, code: Int, hash: String) {
        check(digest(file) == hash) { "The downloaded file did not match the published checksum." }
        val pm = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val installed = pm.getPackageInfo(context.packageName, flags)
        val next = pm.getPackageArchiveInfo(file.path, flags) ?: error("Android could not read the update.")
        fun signers(info: PackageInfo) = (if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures)
            ?.map { it.toCharsString() }?.toSet().orEmpty()
        val trusted = signers(installed)
        check(next.packageName == context.packageName && next.versionCode == code && code > installed.versionCode &&
            trusted.isNotEmpty() && trusted == signers(next)) { "This release does not match the installed FoodLog app." }
    }

    private fun download(url: URL, part: File) {
        val connection = url.openConnection() as HttpsURLConnection
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 20000
        connection.readTimeout = 30000
        try {
            check(connection.responseCode == 200) { "Download unavailable. Please try again." }
            val limit = 160L * 1024 * 1024
            check(connection.contentLengthLong <= limit) { "The update exceeds the download limit." }
            connection.inputStream.buffered().use { input ->
                part.outputStream().buffered().use { output ->
                    val buf = ByteArray(65536)
                    var size = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n == -1) break
                        size += n
                        check(size <= limit) { "The update exceeds the download limit." }
                        output.write(buf, 0, n)
                    }
                }
            }
        } finally { connection.disconnect() }
    }

    @ReactMethod fun install(address: String, code: Int, hash: String, promise: Promise) {
        if (BuildConfig.FLAVOR != "website" || !busy.compareAndSet(false,true)) {
            promise.reject("update","Another update is active or this build uses Google Play."); return
        }
        fun fail(e: Exception) { busy.set(false); promise.reject("update", e.message, e) }
        Thread {
            try {
                val url = URL(address)
                require(url.protocol == "https" && url.host == "foodlog.xyz" && url.port == -1 && url.userInfo == null &&
                    url.file.matches(Regex("/downloads/foodlog-[0-9]+(?:[.][0-9]+){2}[.]apk")) &&
                    hash.matches(Regex("[0-9a-f]{64}"))) { "Invalid release details. Check for updates again." }
                val dir = File(context.cacheDir,"verified-updates").apply { mkdirs() }
                val file = File(dir,"foodlog-$code.apk")
                dir.listFiles()?.filter { it != file }?.forEach { it.delete() }
                if (!file.exists() || digest(file) != hash) {
                    val part = File(dir,"download.part")
                    try {
                        download(url,part)
                        verify(part,code,hash)
                        check(part.renameTo(file)) { "Could not save the update." }
                    } finally { part.delete() }
                } else verify(file,code,hash)
                val activity = context.currentActivity ?: error("Return to FoodLog and tap Update again.")
                activity.runOnUiThread {
                    fun openInstaller() {
                        try {
                            check(Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()) {
                                "Allow updates from FoodLog in Android settings, then retry."
                            }
                            val uri = FileProvider.getUriForFile(context,context.packageName+".updates",file)
                            val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            (context.currentActivity ?: activity).startActivity(intent)
                            busy.set(false); promise.resolve(null)
                        } catch(e: Exception) { fail(e) }
                    }
                    try {
                        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
                            afterSettings = ::openInstaller
                            activity.startActivityForResult(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:"+context.packageName)),permissionRequest)
                        } else openInstaller()
                    } catch(e: Exception) { afterSettings = null; fail(e) }
                }
            } catch(e: Exception) { fail(e) }
        }.start()
    }
}
