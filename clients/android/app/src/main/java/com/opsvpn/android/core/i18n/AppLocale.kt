package com.opsvpn.android.core.i18n

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import java.util.Locale

/**
 * In-app language choice. "system" follows the phone's language; any other tag
 * overrides it for the whole app (activity, notifications, quick tile, errors).
 */
object AppLocale {
    data class Language(val tag: String, val nativeName: String)

    const val SYSTEM = "system"

    val languages = listOf(
        Language("en", "English"),
        Language("fa", "فارسی"),
        Language("fr", "Français"),
        Language("de", "Deutsch"),
        Language("es", "Español"),
        Language("pt", "Português"),
        Language("ru", "Русский"),
        Language("tr", "Türkçe"),
        Language("it", "Italiano"),
        Language("id", "Bahasa Indonesia"),
        Language("hi", "हिन्दी"),
        Language("zh-CN", "简体中文"),
        Language("ko", "한국어"),
        Language("ar", "العربية"),
        Language("ary", "الدارجة"),
        Language("ja", "日本語"),
        Language("uk", "Українська"),
    )

    private const val PREFS = "opsvpn_locale"
    private const val KEY = "tag"

    @Volatile private var cache: Pair<String, Context>? = null

    fun tag(context: Context): String =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, SYSTEM) ?: SYSTEM

    fun setTag(context: Context, tag: String) {
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, tag).apply()
        cache = null
    }

    fun nativeName(tag: String): String? = languages.firstOrNull { it.tag == tag }?.nativeName

    /** The locale the app shows. */
    fun locale(context: Context): Locale {
        val t = tag(context)
        return if (t == SYSTEM) Resources.getSystem().configuration.locales[0] else Locale.forLanguageTag(t)
    }

    /** [base] with the chosen language applied (use in attachBaseContext). */
    fun wrap(base: Context): Context {
        val t = tag(base)
        if (t == SYSTEM) return base
        val l = Locale.forLanguageTag(t)
        Locale.setDefault(l)
        val cfg = Configuration(base.resources.configuration)
        cfg.setLocale(l)
        cfg.setLayoutDirection(l)
        return base.createConfigurationContext(cfg)
    }

    /** A localized context for code without an activity (services, engines, view models). */
    fun localized(context: Context): Context {
        val t = tag(context)
        cache?.let { (ct, c) -> if (ct == t) return c }
        return wrap(context.applicationContext).also { cache = t to it }
    }
}

/** A string in the app's chosen language. */
fun Context.tr(@StringRes id: Int, vararg args: Any): String =
    AppLocale.localized(this).getString(id, *args)

fun Context.trPlural(@PluralsRes id: Int, count: Int, vararg args: Any): String =
    AppLocale.localized(this).resources.getQuantityString(id, count, *args)
