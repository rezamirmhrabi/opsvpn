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
import com.opsvpn.android.ui.theme.OpsBg
import com.opsvpn.android.ui.theme.OpsPurple
import com.opsvpn.android.ui.theme.OpsPurpleGlow
import com.opsvpn.android.ui.theme.OpsSurfaceElevated
import com.opsvpn.android.ui.theme.OpsTextPrimary

/**
 * Vector recreation of the official OpsVPN padlock logo:
 * - Charcoal-plum shackle (#2B1F2B)
 * - Rounded plum body (#7B4A6A)
 * - Bold lowercase "ops" (#F5F0ED)
 * - Coral-pink dot (#E27A9F) with ring cutout on top-right
 */
@Composable
fun OpsLockLogo(
    size: Dp = 64.dp,
    cutoutRingColor: Color = OpsBg,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier.size(size),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.matchParentSize()) {
            val w = this.size.width
            val h = this.size.height

            // Shackle
            drawArc(
                color = OpsSurfaceElevated,
                startAngle = 180f,
                sweepAngle = 180f,
                useCenter = false,
                topLeft = Offset(w * 0.28f, h * 0.08f),
                size = Size(w * 0.44f, h * 0.44f),
                style = Stroke(width = w * 0.11f, cap = StrokeCap.Butt)
            )
            // Vertical shackle legs connecting to body
            drawLine(
                color = OpsSurfaceElevated,
                start = Offset(w * 0.28f, h * 0.29f),
                end = Offset(w * 0.28f, h * 0.40f),
                strokeWidth = w * 0.11f
            )
            drawLine(
                color = OpsSurfaceElevated,
                start = Offset(w * 0.72f, h * 0.29f),
                end = Offset(w * 0.72f, h * 0.40f),
                strokeWidth = w * 0.11f
            )

            // Rounded padlock body
            drawRoundRect(
                color = OpsPurple,
                topLeft = Offset(w * 0.14f, h * 0.36f),
                size = Size(w * 0.72f, h * 0.56f),
                cornerRadius = CornerRadius(w * 0.20f, w * 0.20f)
            )

            // Cutout ring + coral-pink notification dot
            val dotCenter = Offset(w * 0.80f, h * 0.38f)
            drawCircle(
                color = cutoutRingColor,
                radius = w * 0.14f,
                center = dotCenter
            )
            drawCircle(
                color = OpsPurpleGlow,
                radius = w * 0.095f,
                center = dotCenter
            )
        }

        Text(
            text = "ops",
            color = OpsTextPrimary,
            fontSize = (size.value * 0.29f).sp,
            fontWeight = FontWeight.ExtraBold,
            modifier = Modifier.offset(y = size * 0.13f)
        )
    }
}
