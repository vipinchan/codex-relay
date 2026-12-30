package expo.modules.workflowpdfpreview

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.widget.ImageView
import android.widget.LinearLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.roundToInt

class WorkflowPdfPreviewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WorkflowPdfPreview")
    View(WorkflowPdfPreviewView::class) {
      Events("onLoad", "onError")
      Prop("uri") { view: WorkflowPdfPreviewView, uri: String -> view.setSnapshotUri(uri) }
      Prop("pageIndex") { view: WorkflowPdfPreviewView, index: Int -> view.setSnapshotPage(index) }
    }
  }
}

@SuppressLint("ViewConstructor")
class WorkflowPdfPreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val image = ImageView(context)
  private val onLoad by EventDispatcher<Map<String, Any>>()
  private val onError by EventDispatcher<Map<String, Any>>()
  private val request = AtomicInteger(0)
  private var snapshotUri = ""
  private var pageIndex = 0
  private var bitmap: Bitmap? = null

  init {
    orientation = VERTICAL
    image.scaleType = ImageView.ScaleType.FIT_CENTER
    image.setBackgroundColor(Color.WHITE)
    addView(image, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  fun setSnapshotUri(value: String) {
    if (snapshotUri == value) return
    snapshotUri = value
    scheduleRender()
  }

  fun setSnapshotPage(value: Int) {
    if (pageIndex == value) return
    pageIndex = value
    scheduleRender()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    scheduleRender()
  }

  override fun onDetachedFromWindow() {
    request.incrementAndGet()
    image.setImageDrawable(null)
    bitmap?.recycle()
    bitmap = null
    super.onDetachedFromWindow()
  }

  private fun scheduleRender() {
    val generation = request.incrementAndGet()
    val uri = snapshotUri
    val pageNumber = pageIndex
    if (!isAttachedToWindow || uri.isEmpty()) return
    // Each job renders only the selected page, capped to a reasonable bitmap size.
    rendererExecutor.execute {
      if (request.get() != generation) return@execute
      var rendered: Bitmap? = null
      try {
        val parsed = Uri.parse(uri)
        require(parsed.scheme == "file")
        val root = File(context.cacheDir, "message-files").canonicalFile
        val file = File(requireNotNull(parsed.path)).canonicalFile
        require(file.path.startsWith(root.path + File.separator) && file.extension.equals("pdf", true))
        require(file.isFile && file.length() <= 32L * 1024L * 1024L)
        val fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = try { PdfRenderer(fd) } catch (error: Exception) { fd.close(); throw error }
        renderer.use { pdf ->
          val count = pdf.pageCount
          require(pageNumber in 0 until count)
          pdf.openPage(pageNumber).use { page ->
            val scale = minOf(2f, 1600f / max(page.width, page.height).toFloat())
            val output = Bitmap.createBitmap(max(1, (page.width * scale).roundToInt()), max(1, (page.height * scale).roundToInt()), Bitmap.Config.ARGB_8888)
            rendered = output
            output.eraseColor(Color.WHITE)
            page.render(output, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          }
          val result = requireNotNull(rendered)
          rendered = null
          post {
            if (request.get() != generation || !isAttachedToWindow) {
              result.recycle()
              return@post
            }
            image.setImageBitmap(result)
            bitmap?.recycle()
            bitmap = result
            image.contentDescription = "PDF page ${pageNumber + 1} of $count"
            onLoad(mapOf("pageCount" to count))
          }
        }
      } catch (_: Exception) {
        rendered?.recycle()
        post { if (request.get() == generation && isAttachedToWindow) onError(mapOf("message" to "PDF unavailable or locked")) }
      }
    }
  }

  companion object {
    private val rendererExecutor = Executors.newFixedThreadPool(2)
  }
}
