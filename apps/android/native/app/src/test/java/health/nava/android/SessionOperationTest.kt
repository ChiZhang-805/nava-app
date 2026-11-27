package health.nava.android

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class SessionOperationTest {
    private val original = Session("old-access", "old-refresh", "fixture-user", "fixture@example.test", 50)
    private val rotated = original.copy(accessToken = "new-access", refreshToken = "new-refresh", expiresAt = 4000)

    @Test fun `preemptive refresh survives network failure and next request uses rotated token`() {
        val operation = SessionOperation(original)
        var refreshCalls = 0
        assertThrows(IOException::class.java) {
            operation.run(100, refresh = { refreshCalls++; rotated }) { throw IOException("offline fixture") }
        }
        assertEquals(rotated, operation.session)
        val next = SessionOperation(operation.session)
        assertEquals("new-access", next.run(101, refresh = { refreshCalls++; error("must not refresh again") }) { it.accessToken })
        assertEquals(1, refreshCalls)
        assertEquals("new-refresh", next.session.refreshToken)
    }

    @Test fun `401 refresh survives a failed retry`() {
        val operation = SessionOperation(original.copy(expiresAt = 1000))
        var attempts = 0
        var refreshCalls = 0
        assertThrows(IOException::class.java) {
            operation.run(100, refresh = { refreshCalls++; rotated }) {
                if (++attempts == 1) throw ApiFailure(401, "expired", "fixture")
                assertEquals("new-access", it.accessToken)
                throw IOException("offline fixture")
            }
        }
        assertEquals(rotated, operation.session)
        assertEquals(2, attempts)
        assertEquals(1, refreshCalls)
    }

    @Test fun `401 after a refresh is not refreshed repeatedly`() {
        for (expiry in listOf(50L, 1000L)) {
            val operation = SessionOperation(original.copy(expiresAt = expiry))
            var refreshCalls = 0
            val error = assertThrows(ApiFailure::class.java) {
                operation.run(100, refresh = { refreshCalls++; rotated }) { throw ApiFailure(401, "rejected", "fixture") }
            }
            assertEquals(401, error.status)
            assertEquals(1, refreshCalls)
            assertEquals(rotated, operation.session)
        }
    }

    @Test fun `unsuccessful refresh keeps original session and never starts request`() {
        val operation = SessionOperation(original)
        var workStarted = false
        assertThrows(IOException::class.java) {
            operation.run(100, refresh = { throw IOException("offline fixture") }) { workStarted = true }
        }
        assertFalse(workStarted)
        assertEquals(original, operation.session)
    }
}
