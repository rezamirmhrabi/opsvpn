package com.opsvpn.android.ui.screens

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.core.network.AppConfig
import com.opsvpn.android.ui.components.OpsLockLogo
import com.opsvpn.android.ui.components.PrimaryButton
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.pluralStringResource

private enum class AuthMode { WELCOME, SIGN_UP, SIGN_IN }

@Composable
fun AuthScreen(
    config: AppConfig,
    busy: String?,
    error: String?,
    onClearError: () -> Unit,
    onGoogle: () -> Unit,
    onApple: () -> Unit,
    onSignIn: (String, String) -> Unit,
    onSignUp: (String, String) -> Unit,
) {
    val c = Ops.colors
    var mode by rememberSaveable { mutableStateOf(AuthMode.WELCOME) }
    androidx.activity.compose.BackHandler(enabled = mode != AuthMode.WELCOME) { mode = AuthMode.WELCOME; onClearError() }

    Box(Modifier.fillMaxSize().background(c.canvas)) {
        // soft brand blobs
        Canvas(Modifier.fillMaxWidth().height(360.dp)) {
            drawCircle(Pink.copy(alpha = 0.16f), radius = size.width * 0.55f, center = Offset(size.width * 0.95f, 0f))
            drawCircle(Plum.copy(alpha = 0.10f), radius = size.width * 0.45f, center = Offset(0f, size.height * 0.55f))
        }
        Column(
            Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp),
        ) {
            AnimatedContent(mode, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "auth") { m ->
                when (m) {
                    AuthMode.WELCOME -> Welcome(config, busy, error, onGoogle, onApple, { onClearError(); mode = AuthMode.SIGN_UP }, { onClearError(); mode = AuthMode.SIGN_IN })
                    AuthMode.SIGN_UP -> CredentialsForm(true, config, busy, error, { mode = AuthMode.WELCOME; onClearError() }, { mode = AuthMode.SIGN_IN; onClearError() }, onSignUp)
                    AuthMode.SIGN_IN -> CredentialsForm(false, config, busy, error, { mode = AuthMode.WELCOME; onClearError() }, { mode = AuthMode.SIGN_UP; onClearError() }, onSignIn)
                }
            }
        }
    }
}

@Composable
private fun Welcome(
    config: AppConfig,
    busy: String?,
    error: String?,
    onGoogle: () -> Unit,
    onApple: () -> Unit,
    onSignUp: () -> Unit,
    onSignIn: () -> Unit,
) {
    val c = Ops.colors
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Spacer(Modifier.height(72.dp))
        OpsLockLogo(size = 104.dp, ringColor = c.canvas, shackleColor = if (c.isDark) Cream else Charcoal)
        Spacer(Modifier.height(28.dp))
        Text(stringResource(R.string.auth_headline), style = MaterialTheme.typography.headlineLarge, color = c.ink, textAlign = TextAlign.Center)
        Spacer(Modifier.height(12.dp))
        Text(
            if (config.trialDays > 0 && config.signupEnabled) pluralStringResource(R.plurals.trial_offer, config.trialDays, config.trialDays)
            else stringResource(R.string.auth_tagline),
            color = c.muted, fontSize = 15.sp, lineHeight = 22.sp, textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(40.dp))

        SocialButton(stringResource(R.string.continue_google), GoogleMark, busy == "google", busy == null, onGoogle, dark = false)
        Spacer(Modifier.height(12.dp))
        SocialButton(stringResource(R.string.continue_apple), AppleMark, busy == "apple", busy == null, onApple, dark = true)
        Spacer(Modifier.height(12.dp))
        SocialButton(stringResource(R.string.signup_username), Icons.Rounded.Person, false, busy == null, onSignUp, dark = false, tint = Plum)

        ErrorText(error)
        Spacer(Modifier.height(28.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.have_account) + " ", color = c.muted, fontSize = 15.sp)
            Text(stringResource(R.string.sign_in), color = c.accent, fontWeight = FontWeight.Bold, fontSize = 15.sp, modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable(onClick = onSignIn).padding(4.dp))
        }
        Spacer(Modifier.height(24.dp))
        Text(stringResource(R.string.terms_notice), color = c.muted, fontSize = 12.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun CredentialsForm(
    signUp: Boolean,
    config: AppConfig,
    busy: String?,
    error: String?,
    onBack: () -> Unit,
    onSwitch: () -> Unit,
    onSubmit: (String, String) -> Unit,
) {
    val c = Ops.colors
    var user by rememberSaveable { mutableStateOf("") }
    var pass by rememberSaveable { mutableStateOf("") }
    var repeat by rememberSaveable { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    val userOk = if (signUp) Regex("^[A-Za-z0-9._-]{3,32}$").matches(user) else user.isNotBlank()
    val passOk = if (signUp) pass.length >= 8 && pass == repeat else pass.isNotEmpty()
    val loading = busy == (if (signUp) "signup" else "signin")
    val submit = { if (userOk && passOk && busy == null) onSubmit(user, pass) }

    Column(Modifier.fillMaxWidth()) {
        Spacer(Modifier.height(8.dp))
        IconButton(onClick = onBack, modifier = Modifier.offset(x = (-12).dp)) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.back), tint = c.ink) }
        Spacer(Modifier.height(16.dp))
        Text(if (signUp) stringResource(R.string.create_account_title) else stringResource(R.string.welcome_back), style = MaterialTheme.typography.headlineLarge, color = c.ink)
        Spacer(Modifier.height(8.dp))
        Text(
            if (signUp) stringResource(R.string.signup_desc)
            else stringResource(R.string.signin_desc),
            color = c.muted, fontSize = 15.sp, lineHeight = 22.sp,
        )
        if (signUp && !config.signupEnabled) {
            Spacer(Modifier.height(12.dp))
            Text(stringResource(R.string.signup_closed), color = Amber, fontSize = 13.sp)
        }
        Spacer(Modifier.height(28.dp))
        OpsField(user, { user = it.trim() }, stringResource(R.string.username), Icons.Rounded.Person, KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
            hint = if (signUp && user.isNotEmpty() && !userOk) stringResource(R.string.username_hint) else null)
        Spacer(Modifier.height(14.dp))
        OpsField(pass, { pass = it }, stringResource(R.string.password), Icons.Rounded.Lock,
            KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = if (signUp) ImeAction.Next else ImeAction.Done),
            visual = if (show) VisualTransformation.None else PasswordVisualTransformation(),
            trailing = { IconButton(onClick = { show = !show }) { Icon(if (show) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, null, tint = c.muted) } },
            onDone = submit,
            hint = if (signUp && pass.isNotEmpty() && pass.length < 8) stringResource(R.string.password_min) else null)
        if (signUp) {
            Spacer(Modifier.height(14.dp))
            OpsField(repeat, { repeat = it }, stringResource(R.string.repeat_password), Icons.Rounded.Lock,
                KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                visual = if (show) VisualTransformation.None else PasswordVisualTransformation(),
                onDone = submit,
                hint = if (repeat.isNotEmpty() && repeat != pass) stringResource(R.string.passwords_mismatch) else null)
        }
        ErrorText(error)
        Spacer(Modifier.height(24.dp))
        PrimaryButton(if (signUp) stringResource(R.string.create_account) else stringResource(R.string.sign_in), submit, loading = loading, enabled = userOk && passOk && busy == null)
        Spacer(Modifier.height(20.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            Text((if (signUp) stringResource(R.string.have_account) else stringResource(R.string.new_to_opsvpn)) + " ", color = c.muted, fontSize = 15.sp)
            Text(if (signUp) stringResource(R.string.sign_in) else stringResource(R.string.create_account), color = c.accent, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable(onClick = onSwitch).padding(4.dp))
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun ErrorText(error: String?) {
    if (error != null) {
        Spacer(Modifier.height(16.dp))
        Text(
            error, color = Red, fontSize = 14.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Red.copy(alpha = 0.08f)).padding(12.dp),
        )
    }
}

@Composable
private fun OpsField(
    value: String,
    onChange: (String) -> Unit,
    label: String,
    icon: ImageVector,
    keyboard: KeyboardOptions,
    visual: VisualTransformation = VisualTransformation.None,
    trailing: (@Composable () -> Unit)? = null,
    onDone: (() -> Unit)? = null,
    hint: String? = null,
) {
    val c = Ops.colors
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        leadingIcon = { Icon(icon, null, tint = c.muted) },
        trailingIcon = trailing,
        singleLine = true,
        visualTransformation = visual,
        keyboardOptions = keyboard,
        keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        isError = hint != null,
        supportingText = hint?.let { { Text(it) } },
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier.fillMaxWidth(),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = c.accent, unfocusedBorderColor = c.line, focusedLabelColor = c.accent,
            focusedContainerColor = c.card, unfocusedContainerColor = c.card, cursorColor = c.accent,
        ),
    )
}

private sealed interface Mark
private object GoogleMark : Mark
private object AppleMark : Mark

@Composable
private fun SocialButton(text: String, mark: Any, loading: Boolean, enabled: Boolean, onClick: () -> Unit, dark: Boolean, tint: Color = Color.Unspecified) {
    val c = Ops.colors
    val bg = if (dark) (if (c.isDark) Cream else Charcoal) else c.card
    val fg = if (dark) (if (c.isDark) Charcoal else Color.White) else c.ink
    Row(
        Modifier.fillMaxWidth().height(56.dp).clip(RoundedCornerShape(16.dp)).background(bg)
            .then(if (!dark) Modifier.border(1.dp, c.line, RoundedCornerShape(16.dp)) else Modifier)
            .clickable(enabled = enabled, onClick = onClick).padding(horizontal = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            when (mark) {
                GoogleMark -> GoogleLogo()
                AppleMark -> AppleLogo(fg)
                is ImageVector -> Icon(mark, null, tint = tint, modifier = Modifier.size(22.dp))
            }
        }
        Text(text, color = fg, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            if (loading) CircularProgressIndicator(Modifier.size(20.dp), color = fg, strokeWidth = 2.dp)
        }
    }
}

/** Google "G" drawn with arcs in the four brand colours. */
@Composable
private fun GoogleLogo() {
    Canvas(Modifier.size(20.dp)) {
        val s = size.width
        val stroke = androidx.compose.ui.graphics.drawscope.Stroke(width = s * 0.2f)
        val inset = s * 0.1f
        val arcSize = Size(s - inset * 2, s - inset * 2)
        val tl = Offset(inset, inset)
        drawArc(Color(0xFFEA4335), 200f, 110f, false, tl, arcSize, style = stroke)
        drawArc(Color(0xFFFBBC05), 140f, 60f, false, tl, arcSize, style = stroke)
        drawArc(Color(0xFF34A853), 50f, 90f, false, tl, arcSize, style = stroke)
        drawArc(Color(0xFF4285F4), -10f, 60f, false, tl, arcSize, style = stroke)
        drawRect(Color(0xFF4285F4), topLeft = Offset(s * 0.5f, s * 0.42f), size = Size(s * 0.42f, s * 0.18f))
    }
}

/** Simple apple silhouette (body + bite + leaf). */
@Composable
private fun AppleLogo(color: Color) {
    Canvas(Modifier.size(20.dp)) {
        val w = size.width
        val h = size.height
        val body = Path().apply {
            moveTo(w * 0.5f, h * 0.30f)
            cubicTo(w * 0.30f, h * 0.18f, w * 0.02f, h * 0.26f, w * 0.06f, h * 0.58f)
            cubicTo(w * 0.10f, h * 0.86f, w * 0.30f, h * 1.02f, w * 0.50f, h * 0.92f)
            cubicTo(w * 0.70f, h * 1.02f, w * 0.88f, h * 0.86f, w * 0.95f, h * 0.68f)
            cubicTo(w * 0.78f, h * 0.60f, w * 0.76f, h * 0.36f, w * 0.90f, h * 0.30f)
            cubicTo(w * 0.80f, h * 0.18f, w * 0.62f, h * 0.20f, w * 0.5f, h * 0.30f)
            close()
        }
        drawPath(body, color)
        val leaf = Path().apply {
            moveTo(w * 0.50f, h * 0.24f)
            cubicTo(w * 0.50f, h * 0.10f, w * 0.60f, h * 0.02f, w * 0.72f, h * 0.0f)
            cubicTo(w * 0.72f, h * 0.14f, w * 0.62f, h * 0.22f, w * 0.50f, h * 0.24f)
            close()
        }
        drawPath(leaf, color)
    }
}
