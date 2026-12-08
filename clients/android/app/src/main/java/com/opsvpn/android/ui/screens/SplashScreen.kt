package com.opsvpn.android.ui.screens

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.ui.components.OpsLockLogo
import com.opsvpn.android.ui.theme.*
import com.opsvpn.android.R
import androidx.compose.ui.res.stringResource

/**
 * Animated loading screen: the lock drops in with its shackle open, snaps shut,
 * the pink dot pops, then soft rings pulse out while the session/servers load.
 */
@Composable
fun SplashScreen() {
    val c = Ops.colors
    val enter = remember { Animatable(0f) }
    val shackle = remember { Animatable(1f) }
    val dot = remember { Animatable(0f) }
    val text = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        enter.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = 260f))
        shackle.animateTo(0f, tween(320, easing = FastOutSlowInEasing))
        dot.animateTo(1f, spring(dampingRatio = 0.4f, stiffness = 500f))
        text.animateTo(1f, tween(450))
    }
    val inf = rememberInfiniteTransition(label = "splash")
    val ring by inf.animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = LinearOutSlowInEasing)), label = "ring")
    val ring2 by inf.animateFloat(0f, 1f, infiniteRepeatable(tween(1800, delayMillis = 0, easing = LinearOutSlowInEasing), initialStartOffset = StartOffset(900)), label = "ring2")
    val dots by inf.animateFloat(0f, 3f, infiniteRepeatable(tween(1200, easing = LinearEasing)), label = "dots")

    Box(
        Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(c.canvas, if (c.isDark) c.canvas else PlumSoft))),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(320.dp)) {
            val center = Offset(size.width / 2, size.height / 2 - 30.dp.toPx())
            for (p in listOf(ring, ring2)) {
                if (shackle.value > 0.01f) continue
                drawCircle(Plum.copy(alpha = (1f - p) * 0.28f), radius = 70.dp.toPx() + p * 90.dp.toPx(), center = center, style = Stroke(2.dp.toPx()))
            }
            drawCircle(Brush.radialGradient(listOf(Pink.copy(alpha = 0.18f), Pink.copy(alpha = 0f)), center = center, radius = 150.dp.toPx()), radius = 150.dp.toPx(), center = center)
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            OpsLockLogo(
                size = 120.dp,
                ringColor = if (c.isDark) c.canvas else PlumSoft,
                shackleColor = if (c.isDark) Cream else Charcoal,
                shackleLift = shackle.value,
                dotScale = dot.value,
                modifier = Modifier.graphicsLayer {
                    scaleX = 0.6f + 0.4f * enter.value
                    scaleY = 0.6f + 0.4f * enter.value
                    translationY = (1f - enter.value) * -80f
                    alpha = enter.value.coerceIn(0f, 1f)
                },
            )
            Spacer(Modifier.height(28.dp))
            Text(
                buildString { append("OpsVPN") },
                fontSize = 32.sp,
                fontWeight = FontWeight.ExtraBold,
                color = c.ink,
                letterSpacing = (-0.5).sp,
                modifier = Modifier.alpha(text.value).graphicsLayer { translationY = (1f - text.value) * 24f },
            )
            Text(
                stringResource(R.string.splash_tagline),
                fontSize = 15.sp,
                color = c.muted,
                modifier = Modifier.alpha(text.value).padding(top = 6.dp),
            )
        }
        Row(
            Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 56.dp).alpha(text.value),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            for (i in 0..2) {
                val active = dots.toInt() == i
                Box(Modifier.size(8.dp).scale(if (active) 1.35f else 1f).clip(CircleShape).background(if (active) Plum else Plum.copy(alpha = 0.25f)))
            }
        }
    }
}
