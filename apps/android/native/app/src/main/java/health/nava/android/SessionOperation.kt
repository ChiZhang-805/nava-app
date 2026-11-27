package health.nava.android

import java.time.Instant

/** Retains a rotated session even when the following request fails. Owned by one serialized operation. */
class SessionOperation(initial: Session) {
    var session: Session = initial
        private set

    fun <T> run(
        nowEpochSeconds: Long = Instant.now().epochSecond,
        refresh: (Session) -> Session,
        work: (Session) -> T,
    ): T {
        var refreshed = false
        if (session.expiresAt <= nowEpochSeconds + 30) {
            session = refresh(session)
            refreshed = true
        }
        return try { work(session) } catch (error: ApiFailure) {
            if (error.status != 401 || refreshed) throw error
            session = refresh(session)
            work(session)
        }
    }
}
