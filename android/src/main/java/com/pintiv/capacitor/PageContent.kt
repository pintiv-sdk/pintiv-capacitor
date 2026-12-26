@file:OptIn(PintivWrapperApi::class)

package com.pintiv.capacitor

import android.os.Handler
import android.os.Looper
import android.view.View
import dev.pintiv.feedback.PintivEventProperties
import dev.pintiv.feedback.PintivTheme
import dev.pintiv.feedback.core.PintivContentAnchor
import dev.pintiv.feedback.core.PintivContentAnswer
import dev.pintiv.feedback.core.PintivContentBox
import dev.pintiv.feedback.core.PintivContentMask
import dev.pintiv.feedback.core.PintivContentMaskKind
import dev.pintiv.feedback.core.PintivContentProvider
import dev.pintiv.feedback.core.PintivContentReason
import dev.pintiv.feedback.core.PintivContentReply
import dev.pintiv.feedback.core.PintivWrapperApi
import org.json.JSONArray
import org.json.JSONObject

/**
 * The page's side of the content hook: the Android SDK asks ([pintivContent]), the plugin sends the page
 * `pintivLayoutRequest`, and the page answers with `layoutAnswer` ([receive]). Main thread only.
 *
 * [send] passes a question to the page (the plugin's `notifyListeners`); [scheduler] runs the pending questions'
 * expiry (the main thread's handler; a test's own).
 */
internal class PageContent(
    private val scheduler: (Long, Runnable) -> Unit = { delay, task -> mainHandler.postDelayed(task, delay) },
    private val send: (requestId: Int, reason: String) -> Unit,
) : PintivContentProvider {
    private class Pending(val id: Int, view: View, val reply: PintivContentReply) {
        val view = java.lang.ref.WeakReference(view)
    }

    /**
     * True once the page said it answers (`setLayoutAnswers`). Until then nothing is asked: the web view is covered
     * whole by the Android SDK's own rule.
     */
    var answers: Boolean = false

    /** The screen the page set, sent with each answer the page sends without one. */
    var screen: String? = null

    private var nextId = 1
    private val pending = ArrayList<Pending>()

    /** The questions waiting for the page now (tests). */
    val pendingCount: Int get() = pending.size

    override fun pintivContent(view: View, reason: PintivContentReason, reply: PintivContentReply) {
        if (!answers) return reply.reply(null)
        val id = nextId
        nextId = if (nextId >= 1_000_000_000) 1 else nextId + 1
        pending.add(Pending(id, view, reply))
        if (pending.size > MAX_PENDING) pending.removeAt(0).reply.reply(null)
        scheduler(PENDING_LIFETIME_MILLIS, Runnable { guarded { expire(id) } })
        send(id, reason.wire)
    }

    /** The page's answer to question [requestId] (null: none, the web view covered whole). Main thread. */
    fun receive(requestId: Int, answer: JSONObject?) {
        val index = pending.indexOfFirst { it.id == requestId }
        if (index < 0) return
        val entry = pending.removeAt(index)
        val view = entry.view.get()
        if (view == null || answer == null) return entry.reply.reply(null)
        entry.reply.reply(PageAnswer.parse(answer, screen))
    }

    private fun expire(id: Int) {
        val index = pending.indexOfFirst { it.id == id }
        if (index >= 0) pending.removeAt(index).reply.reply(null)
    }

    companion object {
        /** At most this many questions wait for the page; the oldest is dropped first (answered with none). */
        const val MAX_PENDING = 8

        /** A question unanswered after this long is dropped (the SDK stopped waiting long before). */
        const val PENDING_LIFETIME_MILLIS = 1_000L

        private val mainHandler: Handler by lazy { Handler(Looper.getMainLooper()) }
    }
}

/** The page's numbers and boxes, as the bridge's JSON gives them. Pure, for the JVM tests. */
internal object PageGeometry {
    private const val MAX_COORDINATE = 100_000.0

    /** A finite number (not a boolean, not a string), or null. */
    fun number(value: Any?): Double? {
        if (value !is Number) return null
        val d = value.toDouble()
        return if (d.isFinite()) d else null
    }

    /** The box `{ left, top, width, height }` as [left, top, width, height] when its numbers are finite, its sides not negative and its size sane. */
    fun rect(box: JSONObject): DoubleArray? {
        val left = number(box.opt("left")) ?: return null
        val top = number(box.opt("top")) ?: return null
        val width = number(box.opt("width")) ?: return null
        val height = number(box.opt("height")) ?: return null
        if (width < 0 || height < 0 || width > MAX_COORDINATE || height > MAX_COORDINATE) return null
        if (Math.abs(left) > MAX_COORDINATE || Math.abs(top) > MAX_COORDINATE) return null
        return doubleArrayOf(left, top, width, height)
    }

    /** A viewport box (CSS pixels) as [x, y, width, height] in the web view's pixels (at least 1 × 1), or null. */
    fun webViewPixels(rect: DoubleArray, density: Double): IntArray? {
        if (!density.isFinite() || density <= 0) return null
        val x = Math.round(rect[0] * density).toInt()
        val y = Math.round(rect[1] * density).toInt()
        val w = Math.max(1, Math.round(rect[2] * density).toInt())
        val h = Math.max(1, Math.round(rect[3] * density).toInt())
        return intArrayOf(x, y, w, h)
    }
}

/** The page's `LayoutAnswer` (BRIDGE.md), read from the bridge's JSON. Pure, for the JVM tests. */
internal object PageAnswer {
    const val MAX_MASKS = 500
    const val MAX_ANCHORS = 200
    const val MAX_ID_LENGTH = 1024
    const val MAX_ROUTE_LENGTH = 100
    const val MAX_SCREEN_LENGTH = 100

    /** The spec's largest scroll offset (`PinAnchor.scroll`). */
    const val MAX_SCROLL_OFFSET = 10_000_000.0

    /**
     * The answer, or null when it can't be read, a mask in it can't be read, or it holds more masks than the SDK takes
     * (each null covers the web view whole). An anchor that can't be read is left out. The SDK checks the rest (the
     * version, complete and settled, the viewport's size and ratio) before it uses the answer.
     */
    fun parse(json: JSONObject, screen: String?): PintivContentAnswer? {
        val version = json.opt("protocolVersion")
        if (version !is Int && version !is Long) return null
        val complete = json.opt("complete") as? Boolean ?: return null
        val settled = json.opt("settled") as? Boolean ?: return null
        val width = PageGeometry.number(json.opt("viewWidth")) ?: return null
        val height = PageGeometry.number(json.opt("viewHeight")) ?: return null
        val ratio = PageGeometry.number(json.opt("devicePixelRatio")) ?: return null
        val maskItems = json.opt("masks") as? JSONArray ?: return null
        val anchorItems = json.opt("anchors") as? JSONArray ?: return null
        if (maskItems.length() > MAX_MASKS) return null
        val masks = ArrayList<PintivContentMask>(maskItems.length())
        for (i in 0 until maskItems.length()) {
            // A mask that can't be read can't be covered: the whole answer goes.
            val mask = maskItems.opt(i) as? JSONObject ?: return null
            val box = (mask.opt("rect") as? JSONObject)?.let { PageGeometry.rect(it) } ?: return null
            val kind = when (mask.opt("kind")) {
                "app" -> PintivContentMaskKind.APP
                "card" -> PintivContentMaskKind.CARD
                else -> PintivContentMaskKind.SECURE
            }
            masks.add(PintivContentMask(box(box), kind))
        }
        val anchors = ArrayList<PintivContentAnchor>()
        for (i in 0 until minOf(anchorItems.length(), MAX_ANCHORS)) {
            val anchor = anchorItems.opt(i) as? JSONObject ?: continue
            val id = anchor.opt("id") as? String ?: continue
            if (id.isEmpty() || id.length > MAX_ID_LENGTH) continue
            val box = (anchor.opt("rect") as? JSONObject)?.let { PageGeometry.rect(it) } ?: continue
            val route = (anchor.opt("route") as? String)?.takeIf { it.length <= MAX_ROUTE_LENGTH }
            // The nearest scroller's offset and axis, when the page sends them: both, or neither.
            val axis = (anchor.opt("scrollAxis") as? String)?.takeIf { it == "vertical" || it == "horizontal" }
            val offset = PageGeometry.number(anchor.opt("scrollOffset"))?.takeIf { it >= 0 && it <= MAX_SCROLL_OFFSET }
            val scrolls = axis != null && offset != null
            anchors.add(
                PintivContentAnchor(
                    id, route, box(box), anchor.opt("visible") as? Boolean ?: false,
                    scrollOffset = if (scrolls) offset else null,
                    scrollAxis = if (scrolls) axis else null,
                ),
            )
        }
        val pageScreen = (json.opt("screen") as? String)?.takeIf { it.length <= MAX_SCREEN_LENGTH }
        val v = (version as Number).toLong()
        if (v < 0 || v > Int.MAX_VALUE) return null
        return PintivContentAnswer(
            v.toInt(),
            complete, settled, width, height, ratio, masks, anchors, pageScreen ?: screen,
        )
    }

    private fun box(r: DoubleArray) = PintivContentBox(r[0], r[1], r[2], r[3])
}

/** The bridge's other values, checked. Pure, for the JVM tests. */
internal object BridgeValues {
    /** A string value, or null (missing, null or another type). */
    fun string(data: JSONObject?, key: String): String? = data?.opt(key) as? String

    /** A boolean value, or null (missing, null or another type: never a number read as one). */
    fun bool(data: JSONObject?, key: String): Boolean? = data?.opt(key) as? Boolean

    /** A whole number within Int, or null. */
    fun integer(data: JSONObject?, key: String): Int? {
        val n = PageGeometry.number(data?.opt(key)) ?: return null
        if (n != Math.floor(n) || n < Int.MIN_VALUE || n > Int.MAX_VALUE) return null
        return n.toInt()
    }

    /** `excludeScreens`' names: at most 100, each a string of at most 100 characters. */
    fun screenNames(names: JSONArray): List<String> {
        val out = ArrayList<String>()
        for (i in 0 until minOf(names.length(), 100)) {
            val name = names.opt(i) as? String ?: continue
            if (name.length <= 100) out.add(name)
        }
        return out
    }

    /** `setContext`'s pairs: at most 100 read, each key and value a string of at most 100 characters. */
    fun context(values: JSONObject?): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        if (values == null) return out
        val keys = values.keys()
        var read = 0
        while (keys.hasNext() && read < 100) {
            val key = keys.next()
            read++
            val value = values.opt(key) as? String ?: continue
            if (key.length <= 100 && value.length <= 100) out[key] = value
        }
        return out
    }
}

/** `setTheme`'s values: ARGB integers (0 to 0xFFFFFFFF) to the SDK's theme. Pure, for the JVM tests. */
internal object ThemeValues {
    fun color(values: JSONObject, key: String): Int? {
        val n = PageGeometry.number(values.opt(key)) ?: return null
        if (n < 0 || n > 0xFFFFFFFFL.toDouble() || n != Math.floor(n)) return null
        return n.toLong().toInt()
    }

    fun theme(values: JSONObject): PintivTheme {
        val d = PintivTheme()
        val dim = PageGeometry.number(values.opt("screenshotDim"))?.coerceIn(0.0, 1.0)?.toFloat()
        return PintivTheme(
            primary = color(values, "primary") ?: d.primary,
            onPrimary = color(values, "onPrimary") ?: d.onPrimary,
            surface = color(values, "surface") ?: d.surface,
            onSurface = color(values, "onSurface") ?: d.onSurface,
            onSurfaceVariant = color(values, "onSurfaceVariant") ?: d.onSurfaceVariant,
            screenshotDim = dim ?: d.screenshotDim,
            scrimDim = d.scrimDim,
            primaryContainer = color(values, "primaryContainer") ?: d.primaryContainer,
            onPrimaryContainer = color(values, "onPrimaryContainer") ?: d.onPrimaryContainer,
            inverseSurface = color(values, "inverseSurface") ?: d.inverseSurface,
            inverseOnSurface = color(values, "onInverseSurface") ?: d.inverseOnSurface,
            outline = color(values, "outline") ?: d.outline,
            outlineVariant = color(values, "outlineVariant") ?: d.outlineVariant,
            surfaceContainer = color(values, "surfaceContainer") ?: d.surfaceContainer,
            errorContainer = color(values, "errorContainer") ?: d.errorContainer,
            onErrorContainer = color(values, "onErrorContainer") ?: d.onErrorContainer,
            pinPlacedDim = d.pinPlacedDim,
        )
    }
}

/**
 * An event's properties as the page gets them (BRIDGE.md's `pintivEvent`, the React Native package's names): counts
 * and short labels only, a property the event doesn't have left out.
 */
internal object EventValues {
    /** The properties the page reads (the React Native package's names), in this order. */
    val KEYS: List<String> = listOf(
        "count", "scope", "sent", "tool", "entry", "haptics", "side", "tip", "waitSeconds", "reason", "charsBucket",
        "screenshot", "imagesCount", "drew", "updates", "source", "via", "placementNamed", "emoji", "from", "target",
        "axis", "sample", "size", "answer", "on", "filters",
    )

    fun map(p: PintivEventProperties): Map<String, Any> = collect { key -> value(p, key) }

    private fun value(p: PintivEventProperties, key: String): Any? = when (key) {
        "count" -> p.count
        "scope" -> p.scope
        "sent" -> p.sent
        "tool" -> p.tool
        "entry" -> p.entry
        "haptics" -> p.haptics
        "side" -> p.side
        "tip" -> p.tip
        "waitSeconds" -> p.waitSeconds
        "reason" -> p.reason
        "charsBucket" -> p.charsBucket
        "screenshot" -> p.screenshot
        "imagesCount" -> p.imagesCount
        "drew" -> p.drew
        "updates" -> p.updates
        "source" -> p.source
        "via" -> p.via
        "placementNamed" -> p.placementNamed
        "emoji" -> p.emoji
        "from" -> p.from
        "target" -> p.target
        "axis" -> p.axis
        "sample" -> p.sample
        "size" -> p.size
        "answer" -> p.answer
        "on" -> p.on
        "filters" -> p.filters
        else -> null
    }

    /** The values [get] gives for [KEYS], in order, a missing one left out. */
    fun collect(get: (String) -> Any?): Map<String, Any> {
        val out = LinkedHashMap<String, Any>()
        for (key in KEYS) get(key)?.let { out[key] = it }
        return out
    }

    fun json(p: PintivEventProperties): JSONObject = json(map(p))

    /** [values] as the page's JSON: a list (the filters' names) as an array. */
    fun json(values: Map<String, Any>): JSONObject {
        val o = JSONObject()
        for ((k, v) in values) o.put(k, if (v is List<*>) org.json.JSONArray(v) else v)
        return o
    }
}
