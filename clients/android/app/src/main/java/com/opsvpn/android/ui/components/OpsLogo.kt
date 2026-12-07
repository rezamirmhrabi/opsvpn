package com.opsvpn.android.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.opsvpn.android.ui.theme.Charcoal
import com.opsvpn.android.ui.theme.Cream
import com.opsvpn.android.ui.theme.Pink
import com.opsvpn.android.ui.theme.Plum

/**
 * Vector OpsVPN padlock: charcoal shackle, plum body, "ops" in cream and a
 * pink dot with a ring cut-out. [shackleLift] (0..1) raises the shackle (open
 * lock), used by the animated splash.
 */
@Composable
fun OpsLockLogo(
    size: Dp = 64.dp,
    modifier: Modifier = Modifier,
    ringColor: Color = Color(0xFFFAF7F5),
    shackleColor: Color = Charcoal,
    shackleLift: Float = 0f,
    dotScale: Float = 1f,
) {
    Box(modifier = modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(modifier = Modifier.matchParentSize()) {
            val w = this.size.width
            val h = this.size.height
            val lift = h * 0.12f * shackleLift
            val stroke = w * 0.11f
            drawArc(
                color = shackleColor,
                startAngle = 180f,
                sweepAngle = 180f,
                useCenter = false,
                topLeft = Offset(w * 0.28f, h * 0.08f - lift),
                size = Size(w * 0.44f, h * 0.44f),
                style = Stroke(width = stroke, cap = StrokeCap.Butt),
            )
            drawLine(shackleColor, Offset(w * 0.28f, h * 0.30f - lift), Offset(w * 0.28f, h * 0.42f), stroke)
            drawLine(shackleColor, Offset(w * 0.72f, h * 0.30f - lift), Offset(w * 0.72f, h * 0.42f - lift * 1.2f), stroke)
            drawRoundRect(
                color = Plum,
                topLeft = Offset(w * 0.14f, h * 0.36f),
                size = Size(w * 0.72f, h * 0.56f),
                cornerRadius = CornerRadius(w * 0.20f, w * 0.20f),
            )
            val dot = Offset(w * 0.80f, h * 0.38f)
            drawCircle(ringColor, radius = w * 0.14f * dotScale.coerceAtLeast(0.01f), center = dot)
            drawCircle(Pink, radius = w * 0.095f * dotScale.coerceAtLeast(0.01f), center = dot)
        }
        Text(
            text = "ops",
            color = Cream,
            fontSize = (size.value * 0.27f).sp,
            fontWeight = FontWeight.ExtraBold,
            modifier = Modifier.offset(y = size * 0.13f),
        )
    }
}
