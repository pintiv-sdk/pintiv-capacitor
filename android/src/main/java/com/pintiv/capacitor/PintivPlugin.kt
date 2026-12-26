@file:OptIn(dev.pintiv.feedback.core.PintivWrapperApi::class, dev.pintiv.feedback.PintivWrapperApi::class)

package com.pintiv.capacitor

import android.content.pm.ApplicationInfo
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.webkit.WebView
import android.widget.AbsoluteLayout
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import dev.pintiv.feedback.PintivApiHost
import dev.pintiv.feedback.PintivEventPropertiesListener
import dev.pintiv.feedback.core.PintivContentHook
import org.json.JSONObject
import java.lang.ref.WeakReference
import dev.pintiv.feedback.Pintiv as PintivSdk

/**
 * The Android half of `@pintiv/capacitor`: the page's calls, passed to pintiv's Android SDK, and the SDK's
 * capture-time question about the Capacitor web view (the content hook), passed to the page. The contract is
 * sdk-capacitor/BRIDGE.md; the iOS half (ios/Sources/PintivCapacitorPlugin/PintivPlugin.swift) does the same.
 *
 * Every method resolves at once with nothing and never rejects: values are checked here, the Android SDK's calls are
 * safe from any thread and never throw, and UI work goes to the main thread's next turn. Every failure is dropped
 * (debug builds log a fixed message at most, never a value). Nothing runs at load but registering the web view with
 * the content hook.
 */
@CapacitorPlugin(name = "Pintiv")
public class PintivPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())

    /** Answers the SDK's question about the web view with the page's answer. Held here (the SDK holds it weakly). Main thread. */
    private var content: PageContent? = null

    override fun load() {
        guarded { PluginLog.debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0 }
        onMain { plugin ->
            val webView = plugin.bridge?.webView ?: return@onMain
            val provider = PageContent { requestId, reason -> plugin.ask(requestId, reason) }
            plugin.content = provider
            PintivContentHook.register(provider, webView)
        }
    }

    override fun handleOnDestroy() {
        guarded {
            content?.let { PintivContentHook.unregister(it) }
            content = null
        }
        guarded {
            // The events listener this plugin added goes with it (the app's own listeners are never touched), and
            // none is added after this: an enable still queued on the plugin thread finds the plugin destroyed.
            synchronized(eventsLock) {
                destroyed = true
                eventListener?.let { PintivSdk.removeEventListener(it) }
                eventListener = null
            }
        }
    }

    /** The events listener this plugin gave the SDK, while the page wants events. Under [eventsLock]. */
    private var eventListener: PintivEventPropertiesListener? = null

    /** Set by handleOnDestroy: no listener is added after it. Under [eventsLock]. */
    private var destroyed = false

    /** The events listener's state, from the plugin thread (the page's calls) and the main thread (destroy). */
    private val eventsLock = Any()

    // The page's calls (Capacitor runs them on its plugin thread).

    @PluginMethod
    public fun configure(call: PluginCall) {
        call.resolve()
        guarded {
            val key = call.getString("projectKey")?.takeIf { it.isNotEmpty() && it.length <= 256 } ?: return@guarded
            val apiHost = if (call.getString("apiHost") == "staging") PintivApiHost.STAGING else PintivApiHost.PRODUCTION
            val wrapperVersion = call.getString("wrapperVersion")?.takeIf { it.length <= 32 } ?: VERSION
            // Named before configure, so the config request already carries the wrapper; a version the SDK refuses
            // (not a release version) falls back to this package's own.
            if (!PintivSdk.identifyWrapper(PLATFORM, wrapperVersion)) PintivSdk.identifyWrapper(PLATFORM, VERSION)
            val context = context ?: return@guarded
            PintivSdk.configure(context, key, apiHost, optionalBool(call, "haptics"), optionalBool(call, "usageAnalytics"))
        }
    }

    @PluginMethod
    public fun feedback(call: PluginCall) {
        call.resolve()
        guarded {
            val box = call.getObject("from")
            val placement = call.getString("placement")?.takeIf { it.length <= 40 }
            onMain { plugin -> PintivSdk.feedback(plugin.originView(box), placement) }
        }
    }

    @PluginMethod
    public fun open(call: PluginCall) {
        call.resolve()
        guarded { PintivSdk.open() }
    }

    @PluginMethod
    public fun pinHere(call: PluginCall) {
        call.resolve()
        guarded {
            val box = call.getObject("from")
            onMain { plugin -> PintivSdk.pinHere(plugin.originView(box)) }
        }
    }

    @PluginMethod
    public fun pointOut(call: PluginCall) {
        call.resolve()
        guarded {
            val box = call.getObject("from")
            onMain { plugin -> PintivSdk.pointOut(plugin.originView(box)) }
        }
    }

    @PluginMethod
    public fun setFloatingButtonEnabled(call: PluginCall) {
        call.resolve()
        guarded {
            val enabled = bool(call, "enabled") ?: return@guarded
            PintivSdk.isFloatingButtonEnabled = enabled
        }
    }

    @PluginMethod
    public fun setEnabled(call: PluginCall) {
        call.resolve()
        guarded {
            val enabled = bool(call, "enabled") ?: return@guarded
            PintivSdk.isEnabled = enabled
        }
    }

    /** `holdsPrompts`: memory only, false at each launch; it can be set before `configure`. */
    @PluginMethod
    public fun setHoldsPrompts(call: PluginCall) {
        call.resolve()
        guarded { HoldsPrompts.apply(call.data) }
    }

    @PluginMethod
    public fun setTheme(call: PluginCall) {
        call.resolve()
        guarded {
            val values = call.getObject("theme") ?: return@guarded
            PintivSdk.setTheme(ThemeValues.theme(values))
        }
    }

    @PluginMethod
    public fun excludeScreens(call: PluginCall) {
        call.resolve()
        guarded {
            val names = call.getArray("names") ?: return@guarded
            PintivSdk.excludeScreens(BridgeValues.screenNames(names))
        }
    }

    @PluginMethod
    public fun setScreen(call: PluginCall) {
        call.resolve()
        guarded {
            val name = BridgeValues.string(call.data, "name")?.takeIf { it.isNotEmpty() && it.length <= 100 }
            PintivSdk.setScreen(name)
            onMain { plugin -> plugin.content?.screen = name }
        }
    }

    @PluginMethod
    public fun identify(call: PluginCall) {
        call.resolve()
        guarded {
            val token = BridgeValues.string(call.data, "token")?.takeIf { it.isNotEmpty() && it.length <= 16_384 }
            PintivSdk.identify(token)
        }
    }

    @PluginMethod
    public fun setContext(call: PluginCall) {
        call.resolve()
        guarded { PintivSdk.setContext(BridgeValues.context(call.getObject("context"))) }
    }

    @PluginMethod
    public fun reset(call: PluginCall) {
        call.resolve()
        guarded { PintivSdk.reset() }
    }

    @PluginMethod
    public fun setEventsEnabled(call: PluginCall) {
        call.resolve()
        guarded {
            val enabled = bool(call, "enabled") ?: return@guarded
            if (enabled) {
                // Added beside the app's own listeners (addEventListener never replaces them). The SDK keeps it in its
                // process-wide state: it holds the plugin (and through it the bridge, the web view and the activity)
                // weakly, and handleOnDestroy removes it. One at a time: a second enable keeps the first.
                val plugin = WeakReference(this)
                val listener = PintivEventPropertiesListener { event, properties ->
                    guarded {
                        val target = plugin.get() ?: return@guarded
                        val data = JSObject()
                        data.put("name", event.eventName)
                        data.put("properties", EventValues.json(properties))
                        target.notifyListeners(EVENT, data)
                    }
                }
                synchronized(eventsLock) {
                    if (destroyed || eventListener != null) return@guarded
                    // Kept only when the SDK took it, so a refused add (its cap) can be tried again by a later enable.
                    if (PintivSdk.addEventListener(listener)) eventListener = listener else debugLog(IllegalStateException("events listener refused"))
                }
            } else {
                synchronized(eventsLock) {
                    eventListener?.let { PintivSdk.removeEventListener(it) }
                    eventListener = null
                }
            }
        }
    }

    @PluginMethod
    public fun setLayoutAnswers(call: PluginCall) {
        call.resolve()
        guarded {
            val enabled = bool(call, "enabled") ?: return@guarded
            onMain { plugin -> plugin.content?.answers = enabled }
        }
    }

    @PluginMethod
    public fun layoutAnswer(call: PluginCall) {
        call.resolve()
        guarded {
            val data = call.data ?: return@guarded
            val requestId = BridgeValues.integer(data, "requestId") ?: return@guarded
            val answer = data.optJSONObject("answer")
            onMain { plugin -> plugin.content?.receive(requestId, answer) }
        }
    }

    // Helpers.

    /** Runs [body] on the main thread's next turn, with the plugin; anything it throws is dropped. */
    private fun onMain(body: (PintivPlugin) -> Unit) {
        try {
            main.post { guarded { body(this) } }
        } catch (t: Throwable) {
            debugLog(t)
        }
    }

    /** Sends the SDK's question to the page. Main thread. */
    private fun ask(requestId: Int, reason: String) {
        val data = JSObject()
        data.put("requestId", requestId)
        data.put("reason", reason)
        notifyListeners(LAYOUT_REQUEST, data)
    }

    /**
     * A view over the page's box (CSS pixels of the viewport), for the SDK to read its place on screen: pin mode
     * spreads from it, the pin flies from it. It draws nothing, takes no touch and is removed four seconds later. Null for
     * no box or a bad one. Main thread.
     */
    private fun originView(box: JSONObject?): View? {
        if (box == null) return null
        val webView: WebView = bridge?.webView ?: return null
        val rect = PageGeometry.rect(box) ?: return null
        val density = webView.resources.displayMetrics.density.toDouble()
        val px = PageGeometry.webViewPixels(rect, density) ?: return null
        val view = View(webView.context)
        view.isClickable = false
        view.isFocusable = false
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        // A WebView lays its children out in its content's coordinates: the page's viewport starts at its scroll.
        val left = px[0] + webView.scrollX
        val top = px[1] + webView.scrollY
        @Suppress("DEPRECATION")
        val params = AbsoluteLayout.LayoutParams(px[2], px[3], left, top)
        webView.addView(view, params)
        // Laid out now, so the SDK can read its place on screen in this turn (before the next layout pass).
        view.measure(
            View.MeasureSpec.makeMeasureSpec(px[2], View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(px[3], View.MeasureSpec.EXACTLY),
        )
        view.layout(left, top, left + px[2], top + px[3])
        // Kept longer than the SDK's longest wait for its settings (3 s on the first open).
        main.postDelayed({ guarded { webView.removeView(view) } }, ORIGIN_VIEW_MILLIS)
        return view
    }

    private fun optionalBool(call: PluginCall, key: String): Boolean? = bool(call, key)

    private fun bool(call: PluginCall, key: String): Boolean? = BridgeValues.bool(call.data, key)

    public companion object {
        /** This package's version, named in every request's `User-Agent` when the page doesn't say. */
        public const val VERSION: String = "0.2.0"

        /** The spec's wrapper key for this package. */
        internal const val PLATFORM = "capacitor"
        internal const val EVENT = "pintivEvent"
        internal const val LAYOUT_REQUEST = "pintivLayoutRequest"
        private const val ORIGIN_VIEW_MILLIS = 4_000L
    }
}

/**
 * `setHoldsPrompts`' value (`{ held: boolean }`), given to [set]: the Android SDK's `holdsPrompts` (tests pass their
 * own, as the SDK's object needs Android to load). Anything but a boolean sets nothing.
 */
internal object HoldsPrompts {
    fun apply(data: JSONObject?, set: (Boolean) -> Unit = { PintivSdk.holdsPrompts = it }) {
        val held = BridgeValues.bool(data, "held") ?: return
        set(held)
    }
}

/** Runs [body]; anything it throws is dropped (logged in debug builds, as a fixed message with the error's class). */
internal inline fun guarded(body: () -> Unit) {
    try {
        body()
    } catch (t: Throwable) {
        debugLog(t)
    }
}

internal fun debugLog(t: Throwable) {
    try {
        if (PluginLog.debuggable) Log.d("pintiv", "capacitor plugin call failed: ${t.javaClass.simpleName}")
    } catch (_: Throwable) {
    }
}

/** Whether the host app is a debuggable build: only then does the plugin log, and never a value. */
internal object PluginLog {
    @Volatile
    var debuggable: Boolean = false
}
