package xyz.foodlog.app

import android.content.ContentValues
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager

class MealPicturesPackage : ReactPackage {
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(MealPictures(context), FoodlogUpdater(context))
}
class MealPictures(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "MealPictures"
    @ReactMethod fun metadata(uri: String, promise: Promise) {
        val info = Arguments.createMap()
        try {
            context.contentResolver.openInputStream(android.net.Uri.parse(uri))?.use { stream ->
                val exif = android.media.ExifInterface(stream)
                exif.getAttribute("DateTimeOriginal")?.let { info.putString("DateTimeOriginal", it) }
                exif.getAttribute("OffsetTimeOriginal")?.let { info.putString("OffsetTimeOriginal", it) }
                val point = FloatArray(2)
                if (exif.getLatLong(point)) {
                    info.putDouble("latitude", point[0].toDouble())
                    info.putDouble("longitude", point[1].toDouble())
                }
            }
        } catch (_: java.io.IOException) { /* A selectable image may have no readable EXIF. */ }
        catch (e: Exception) { promise.reject("metadata", e); return }
        promise.resolve(info)
    }
    @ReactMethod fun save(image: String, promise: Promise) {
        if (Build.VERSION.SDK_INT < 29) { promise.reject("storage","Gallery saving requires Android 10 or newer."); return }
        val resolver=context.contentResolver
        try {
            val values=ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME,"FoodLog-"+java.util.UUID.randomUUID()+".jpg")
                put(MediaStore.Images.Media.MIME_TYPE,"image/jpeg")
                put(MediaStore.Images.Media.RELATIVE_PATH,"Pictures/FoodLog")
                put(MediaStore.Images.Media.IS_PENDING,1)
            }
            val uri=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values) ?: error("Gallery unavailable")
            try {
                resolver.openOutputStream(uri)?.use { it.write(Base64.decode(image.substringAfter(","),Base64.DEFAULT)) } ?: error("Cannot write gallery photo")
                values.clear();values.put(MediaStore.Images.Media.IS_PENDING,0)
                check(resolver.update(uri,values,null,null)==1)
                promise.resolve(uri.toString())
            } catch(e:Exception){resolver.delete(uri,null,null);throw e}
        } catch(e:Exception){promise.reject("storage",e)}
    }
}
