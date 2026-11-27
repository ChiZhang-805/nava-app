package health.nava.android

data class NavGeometry(val item: Float, val orb: Float, val gap: Float)
/** Available bar width excludes the 14dp outer inset on each side. */
fun navGeometry(availableWidth: Float): NavGeometry {
    val orb = if (availableWidth < 340f) 76f else 80f
    val item = ((availableWidth - orb - 16f) / 4f).coerceIn(44f, 54f)
    return NavGeometry(item, orb, (availableWidth - orb - item * 4f) / 4f)
}
