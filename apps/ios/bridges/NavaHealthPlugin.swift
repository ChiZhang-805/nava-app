import Foundation
import Capacitor
import HealthKit
import UIKit

@objc(NavaHealthPlugin)
public class NavaHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NavaHealthPlugin"
    public let jsName = "NavaHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "openHealthApp", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getAuthorizationStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getTodaySummary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getRecentSummaries", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startBackgroundDelivery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readPendingBackgroundUpdate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "acknowledgePendingBackgroundUpdate", returnType: CAPPluginReturnPromise)
    ]

    private let healthStore = HKHealthStore()
    private let isoFormatter = ISO8601DateFormatter()
    private var healthChangeObserver: NSObjectProtocol?

    public override func load() {
        super.load()
        healthChangeObserver = NotificationCenter.default.addObserver(
            forName: .navaHealthDataDidChange,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            let occurredAt = notification.userInfo?["occurredAt"] as? String ?? ISO8601DateFormatter().string(from: Date())
            let types = notification.userInfo?["types"] as? [String] ?? []
            self?.notifyListeners(
                "healthDataChanged",
                data: ["occurredAt": occurredAt, "types": types],
                retainUntilConsumed: true
            )
        }
    }

    deinit {
        if let healthChangeObserver {
            NotificationCenter.default.removeObserver(healthChangeObserver)
        }
    }

    private var readTypes: Set<HKObjectType> {
        var types = Set<HKObjectType>()
        [
            HKObjectType.quantityType(forIdentifier: .stepCount),
            HKObjectType.quantityType(forIdentifier: .activeEnergyBurned),
            HKObjectType.quantityType(forIdentifier: .appleExerciseTime),
            HKObjectType.quantityType(forIdentifier: .heartRate),
            HKObjectType.quantityType(forIdentifier: .restingHeartRate),
            HKObjectType.quantityType(forIdentifier: .heartRateVariabilitySDNN),
            HKObjectType.quantityType(forIdentifier: .oxygenSaturation),
            HKObjectType.categoryType(forIdentifier: .sleepAnalysis)
        ].compactMap { $0 }.forEach { types.insert($0) }
        return types
    }

    @objc func openHealthApp(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // Open Health itself, never the unrelated per-app Settings page.
            // This is only a convenience launch; the UI also supplies the manual path.
            guard let url = URL(string: "x-apple-health://") else { call.resolve(["opened": false]); return }
            UIApplication.shared.open(url, options: [:]) { opened in call.resolve(["opened": opened]) }
        }
    }

    @objc func requestAuthorization(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("HealthKit is not available on this device")
            return
        }

        healthStore.requestAuthorization(toShare: [], read: readTypes) { success, error in
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }
            if success {
                NavaHealthBackgroundObserver.shared.start()
            }
            // Success means the request completed, not that read access was granted.
            call.resolve(["completed": success])
        }
    }

    @objc func startBackgroundDelivery(_ call: CAPPluginCall) {
        NavaHealthBackgroundObserver.shared.start { enabled, errors in
            call.resolve(["enabled": enabled, "errors": errors])
        }
    }

    @objc func readPendingBackgroundUpdate(_ call: CAPPluginCall) {
        call.resolve(NavaHealthBackgroundObserver.shared.readPendingChange())
    }

    @objc func acknowledgePendingBackgroundUpdate(_ call: CAPPluginCall) {
        let through = call.getString("through").flatMap { value -> Date? in
            let fractional = ISO8601DateFormatter()
            fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return fractional.date(from: value) ?? ISO8601DateFormatter().date(from: value)
        }
        guard let through else {
            call.reject("Missing or invalid background acknowledgement timestamp")
            return
        }
        NavaHealthBackgroundObserver.shared.acknowledgePendingChange(through: through)
        call.resolve()
    }

    @objc func getAuthorizationStatus(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.resolve(["available": false, "requested": false, "status": "unavailable"])
            return
        }

        healthStore.getRequestStatusForAuthorization(toShare: [], read: readTypes) { status, error in
            if let error = error {
                call.reject(error.localizedDescription)
                return
            }

            switch status {
            case .unnecessary:
                call.resolve(["available": true, "requested": true, "status": "requested"])
            case .shouldRequest:
                call.resolve(["available": true, "requested": false, "status": "needs_request"])
            case .unknown:
                call.resolve(["available": true, "requested": false, "status": "unknown"])
            @unknown default:
                call.resolve(["available": true, "requested": false, "status": "unknown"])
            }
        }
    }

    @objc func getTodaySummary(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("HealthKit is not available on this device")
            return
        }
        let calendar = Calendar.current
        let dayStart = calendar.startOfDay(for: Date())
        queryDailySummary(dayStart: dayStart, activityEnd: Date()) { summary in
            DispatchQueue.main.async { call.resolve(summary) }
        }
    }

    @objc func getRecentSummaries(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("HealthKit is not available on this device")
            return
        }
        let requestedDays = call.getInt("days") ?? 14
        let days = min(31, max(1, requestedDays))
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        let requests = stride(from: days - 1, through: 0, by: -1).compactMap { offset -> (Date, Date)? in
            guard let dayStart = calendar.date(byAdding: .day, value: -offset, to: today),
                  let nextDay = calendar.date(byAdding: .day, value: 1, to: dayStart) else { return nil }
            return (dayStart, offset == 0 ? Date() : nextDay)
        }
        guard !requests.isEmpty else {
            call.resolve(["summaries": []])
            return
        }

        let stateQueue = DispatchQueue(label: "app.nava.health.recent-state")
        var nextIndex = 0
        var completed = 0
        var summaries = Array<[String: Any]?>(repeating: nil, count: requests.count)

        func launchNext() {
            stateQueue.async {
                guard nextIndex < requests.count else { return }
                let index = nextIndex
                nextIndex += 1
                let request = requests[index]
                self.queryDailySummary(dayStart: request.0, activityEnd: request.1) { summary in
                    stateQueue.async {
                        summaries[index] = summary
                        completed += 1
                        if completed == requests.count {
                            let ordered = summaries.compactMap { $0 }
                            DispatchQueue.main.async { call.resolve(["summaries": ordered]) }
                        } else {
                            launchNext()
                        }
                    }
                }
            }
        }

        for _ in 0..<min(3, requests.count) { launchNext() }
    }

    private func queryDailySummary(dayStart: Date, activityEnd: Date, completion: @escaping ([String: Any]) -> Void) {
        let calendar = Calendar.current
        let sleepWindowStart = calendar.date(byAdding: .hour, value: -12, to: dayStart) ?? dayStart
        let nominalSleepEnd = calendar.date(byAdding: .hour, value: 12, to: dayStart) ?? activityEnd
        let sleepWindowEnd = min(Date(), nominalSleepEnd)
        let resultQueue = DispatchQueue(label: "app.nava.health.daily-result")
        let group = DispatchGroup()
        var sampleMetadata: [String: Any] = [:]
        var result: [String: Any] = [
            "date": localDateString(dayStart),
            "source": "apple_health",
            "timezoneOffsetMinutes": TimeZone.current.secondsFromGMT(for: dayStart) / 60
        ]

        queryCumulativeField(.stepCount, unit: .count(), start: dayStart, end: activityEnd, group: group) { value in if let value = value { resultQueue.sync { result["steps"] = value } } }
        queryCumulativeField(.activeEnergyBurned, unit: .kilocalorie(), start: dayStart, end: activityEnd, group: group) { value in if let value = value { resultQueue.sync { result["activeEnergyKcal"] = value } } }
        queryCumulativeField(.appleExerciseTime, unit: .minute(), start: dayStart, end: activityEnd, group: group) { value in if let value = value { resultQueue.sync { result["exerciseMinutes"] = value } } }
        queryLatestField(.heartRate, unit: HKUnit.count().unitDivided(by: .minute()), start: dayStart, end: activityEnd, group: group) { value, evidence in if let value = value { resultQueue.sync { result["latestHeartRate"] = value; sampleMetadata["latestHeartRate"] = evidence } } }
        queryLatestField(.restingHeartRate, unit: HKUnit.count().unitDivided(by: .minute()), start: dayStart, end: activityEnd, group: group) { value, evidence in if let value = value { resultQueue.sync { result["restingHeartRate"] = value; sampleMetadata["restingHeartRate"] = evidence } } }
        queryLatestField(.heartRateVariabilitySDNN, unit: HKUnit.secondUnit(with: .milli), start: dayStart, end: activityEnd, group: group) { value, evidence in if let value = value { resultQueue.sync { result["heartRateVariabilitySDNN"] = value; sampleMetadata["heartRateVariabilitySDNN"] = evidence } } }
        queryLatestField(.oxygenSaturation, unit: .percent(), start: dayStart, end: activityEnd, group: group) { value, evidence in if let value = value { resultQueue.sync { result["latestBloodOxygen"] = value; sampleMetadata["latestBloodOxygen"] = evidence } } }

        if let sleepType = HKObjectType.categoryType(forIdentifier: .sleepAnalysis) {
            group.enter()
            querySleep(type: sleepType, start: sleepWindowStart, end: sleepWindowEnd) { sleep in
                resultQueue.sync {
                    if sleep.sampleCount > 0, sleep.totalMinutes > 0 {
                        result["sleepMinutes"] = sleep.totalMinutes
                        result["sleepStageMinutes"] = sleep.stages
                        result["sleepEfficiency"] = sleep.efficiency
                        if let start = sleep.start {
                            result["sleepStart"] = self.isoFormatter.string(from: start)
                            result["sleepStartLocal"] = self.localClockString(start)
                        }
                        if let end = sleep.end {
                            result["sleepEnd"] = self.isoFormatter.string(from: end)
                            result["sleepEndLocal"] = self.localClockString(end)
                        }
                        result["sourceMetadata"] = [
                            "sleepSourceBundle": sleep.sourceBundle ?? "unknown",
                            "sleepSampleCount": sleep.sampleCount
                        ]
                    }
                }
                group.leave()
            }
        }

        group.enter()
        queryHourlyActivity(start: dayStart, end: activityEnd) { bins in
            resultQueue.sync {
                if !bins.isEmpty {
                    result["activityBins"] = bins
                    result["activityCoverageHours"] = bins.count
                }
            }
            group.leave()
        }

        group.notify(queue: .global(qos: .userInitiated)) {
            resultQueue.sync {
                let metricKeys = [
                    "steps", "activeEnergyKcal", "exerciseMinutes", "latestHeartRate",
                    "restingHeartRate", "heartRateVariabilitySDNN", "latestBloodOxygen",
                    "sleepMinutes", "sleepStageMinutes", "activityBins"
                ]
                var metadata = result["sourceMetadata"] as? [String: Any] ?? [:]
                metadata["availableMetrics"] = metricKeys.filter { result[$0] != nil }
                metadata["collector"] = "nava-healthkit-ios"
                metadata["schemaVersion"] = 3
                metadata["samples"] = sampleMetadata
                metadata["collectedAt"] = self.isoFormatter.string(from: Date())
                metadata["activityWindowEndAt"] = self.isoFormatter.string(from: activityEnd)
                metadata["sleepWindowEndAt"] = self.isoFormatter.string(from: sleepWindowEnd)
                // A daily aggregate is not a morning measurement. Preserve the
                // real query cutoff above, but hold full-day research inputs
                // until this local calendar day has ended (including DST).
                if let dayEnd = calendar.date(byAdding: .day, value: 1, to: dayStart) {
                    metadata["observation"] = [
                        "observedAt": NSNull(),
                        "periodStartAt": self.isoFormatter.string(from: sleepWindowStart),
                        "periodEndAt": self.isoFormatter.string(from: dayEnd),
                        "timeZone": calendar.timeZone.identifier,
                        "coverage": "day", "provenance": "device", "timeStepMin": NSNull()
                    ] as [String: Any]
                }
                result["sourceMetadata"] = metadata
                completion(result)
            }
        }
    }

    private func queryCumulativeField(
        _ identifier: HKQuantityTypeIdentifier,
        unit: HKUnit,
        start: Date,
        end: Date,
        group: DispatchGroup,
        completion: @escaping (Double?) -> Void
    ) {
        guard let type = HKObjectType.quantityType(forIdentifier: identifier) else { return }
        group.enter()
        queryCumulative(type: type, unit: unit, start: start, end: end) { value in
            completion(value)
            group.leave()
        }
    }

    private func queryLatestField(
        _ identifier: HKQuantityTypeIdentifier,
        unit: HKUnit,
        start: Date,
        end: Date,
        group: DispatchGroup,
        completion: @escaping (Double?, [String: Any]?) -> Void
    ) {
        guard let type = HKObjectType.quantityType(forIdentifier: identifier) else { return }
        group.enter()
        queryLatest(type: type, unit: unit, start: start, end: end) { value, evidence in
            completion(value, evidence)
            group.leave()
        }
    }

    private func queryCumulative(type: HKQuantityType, unit: HKUnit, start: Date, end: Date, completion: @escaping (Double?) -> Void) {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [.strictStartDate, .strictEndDate])
        let query = HKStatisticsQuery(quantityType: type, quantitySamplePredicate: predicate, options: .cumulativeSum) { _, statistics, _ in
            completion(statistics?.sumQuantity()?.doubleValue(for: unit))
        }
        healthStore.execute(query)
    }

    private func queryLatest(type: HKQuantityType, unit: HKUnit, start: Date, end: Date, completion: @escaping (Double?, [String: Any]?) -> Void) {
        let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [.strictStartDate, .strictEndDate])
        let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: 1, sortDescriptors: [sort]) { _, samples, _ in
            guard let sample = samples?.first as? HKQuantitySample else {
                completion(nil, nil)
                return
            }
            completion(sample.quantity.doubleValue(for: unit), [
                "startAt": self.isoFormatter.string(from: sample.startDate),
                "endAt": self.isoFormatter.string(from: sample.endDate),
                "sourceBundle": sample.sourceRevision.source.bundleIdentifier,
                "quantityType": type.identifier, "unit": unit.unitString
            ])
        }
        healthStore.execute(query)
    }

    private struct SleepSummary {
        let totalMinutes: Double
        let stages: [String: Double]
        let start: Date?
        let end: Date?
        let efficiency: Double?
        let sourceBundle: String?
        let sampleCount: Int
    }

    private func querySleep(type: HKCategoryType, start: Date, end: Date, completion: @escaping (SleepSummary) -> Void) {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [])
        let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, _ in
            let categorySamples = (samples ?? []).compactMap { $0 as? HKCategorySample }
            let grouped = Dictionary(grouping: categorySamples) { $0.sourceRevision.source.bundleIdentifier }
            let candidates = grouped.map { bundle, sourceSamples -> SleepSummary in
                let asleep = sourceSamples.filter { self.sleepStageName($0) != nil && self.sleepStageName($0) != "awake" }
                let awake = sourceSamples.filter { self.sleepStageName($0) == "awake" }
                let total = self.mergedMinutes(asleep)
                var stages: [String: Double] = [:]
                for stage in ["deep", "rem", "core", "asleep", "awake"] {
                    stages[stage] = self.mergedMinutes(sourceSamples.filter { self.sleepStageName($0) == stage })
                }
                let sleepStart = asleep.map(\.startDate).min()
                let sleepEnd = asleep.map(\.endDate).max()
                let elapsed = sleepStart.flatMap { first in sleepEnd.map { $0.timeIntervalSince(first) / 60 } }
                let efficiency = elapsed.flatMap { $0 > 0 ? min(1, total / $0) : nil }
                return SleepSummary(
                    totalMinutes: total,
                    stages: stages,
                    start: sleepStart,
                    end: sleepEnd,
                    efficiency: efficiency,
                    sourceBundle: bundle,
                    sampleCount: sourceSamples.count
                )
            }
            let best = candidates.max {
                let leftDetailed = ($0.stages["deep"] ?? 0) + ($0.stages["rem"] ?? 0) + ($0.stages["core"] ?? 0)
                let rightDetailed = ($1.stages["deep"] ?? 0) + ($1.stages["rem"] ?? 0) + ($1.stages["core"] ?? 0)
                return ($0.totalMinutes + leftDetailed * 0.1) < ($1.totalMinutes + rightDetailed * 0.1)
            }
            completion(best ?? SleepSummary(totalMinutes: 0, stages: [:], start: nil, end: nil, efficiency: nil, sourceBundle: nil, sampleCount: 0))
        }
        healthStore.execute(query)
    }

    private func sleepStageName(_ sample: HKCategorySample) -> String? {
        if sample.value == HKCategoryValueSleepAnalysis.awake.rawValue { return "awake" }
        if sample.value == HKCategoryValueSleepAnalysis.inBed.rawValue { return nil }
        if #available(iOS 16.0, *) {
            if sample.value == HKCategoryValueSleepAnalysis.asleepREM.rawValue { return "rem" }
            if sample.value == HKCategoryValueSleepAnalysis.asleepCore.rawValue { return "core" }
            if sample.value == HKCategoryValueSleepAnalysis.asleepDeep.rawValue { return "deep" }
            if sample.value == HKCategoryValueSleepAnalysis.asleepUnspecified.rawValue { return "asleep" }
        }
        return "asleep"
    }

    private func mergedMinutes(_ samples: [HKCategorySample]) -> Double {
        let intervals = samples.map { ($0.startDate, $0.endDate) }.sorted { $0.0 < $1.0 }
        guard var current = intervals.first else { return 0 }
        var total: TimeInterval = 0
        for interval in intervals.dropFirst() {
            if interval.0 <= current.1 {
                current.1 = max(current.1, interval.1)
            } else {
                total += current.1.timeIntervalSince(current.0)
                current = interval
            }
        }
        total += current.1.timeIntervalSince(current.0)
        return total / 60
    }

    private func queryHourlyActivity(start: Date, end: Date, completion: @escaping ([[String: Any]]) -> Void) {
        let group = DispatchGroup()
        let writeQueue = DispatchQueue(label: "app.nava.health.hourly")
        var steps: [Date: Double] = [:]
        var energy: [Date: Double] = [:]
        var exercise: [Date: Double] = [:]

        queryHourlyField(.stepCount, unit: .count(), start: start, end: end, group: group) { values in writeQueue.sync { steps = values } }
        queryHourlyField(.activeEnergyBurned, unit: .kilocalorie(), start: start, end: end, group: group) { values in writeQueue.sync { energy = values } }
        queryHourlyField(.appleExerciseTime, unit: .minute(), start: start, end: end, group: group) { values in writeQueue.sync { exercise = values } }

        group.notify(queue: .global(qos: .userInitiated)) {
            let calendar = Calendar.current
            let elapsedHours = min(24, max(1, Int(ceil(end.timeIntervalSince(start) / 3600))))
            let bins = (0..<elapsedHours).compactMap { hour -> [String: Any]? in
                let binStart = calendar.date(byAdding: .hour, value: hour, to: start) ?? start
                let binEnd = min(end, calendar.date(byAdding: .hour, value: 1, to: binStart) ?? end)
                guard steps[binStart] != nil || energy[binStart] != nil || exercise[binStart] != nil else {
                    return nil
                }
                var bin: [String: Any] = [
                    "hour": hour,
                    "start": self.isoFormatter.string(from: binStart),
                    "end": self.isoFormatter.string(from: binEnd)
                ]
                if let value = steps[binStart] { bin["steps"] = value }
                if let value = energy[binStart] { bin["activeEnergyKcal"] = value }
                if let value = exercise[binStart] { bin["exerciseMinutes"] = value }
                return bin
            }
            completion(bins)
        }
    }

    private func queryHourlyField(
        _ identifier: HKQuantityTypeIdentifier,
        unit: HKUnit,
        start: Date,
        end: Date,
        group: DispatchGroup,
        completion: @escaping ([Date: Double]) -> Void
    ) {
        guard let type = HKObjectType.quantityType(forIdentifier: identifier) else { return }
        group.enter()
        queryHourlyCumulative(type: type, unit: unit, start: start, end: end) { values in
            completion(values)
            group.leave()
        }
    }

    private func queryHourlyCumulative(type: HKQuantityType, unit: HKUnit, start: Date, end: Date, completion: @escaping ([Date: Double]) -> Void) {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end, options: [.strictStartDate, .strictEndDate])
        let query = HKStatisticsCollectionQuery(
            quantityType: type,
            quantitySamplePredicate: predicate,
            options: .cumulativeSum,
            anchorDate: start,
            intervalComponents: DateComponents(hour: 1)
        )
        query.initialResultsHandler = { _, collection, _ in
            var values: [Date: Double] = [:]
            collection?.enumerateStatistics(from: start, to: end) { statistics, _ in
                if let quantity = statistics.sumQuantity() {
                    values[statistics.startDate] = quantity.doubleValue(for: unit)
                }
            }
            completion(values)
        }
        healthStore.execute(query)
    }

    private func localDateString(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar.current
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone.current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    private func localClockString(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar.current
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone.current
        formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }
}
