#if os(iOS) && canImport(ActivityKit) && FLY_HIGH_LIVE_ACTIVITY
import ActivityKit
import Foundation

// Enable only after adding a Widget Extension target, NSSupportsLiveActivities=YES,
// and the FLY_HIGH_LIVE_ACTIVITY Swift compilation flag in Xcode.
// Stores non-sensitive status metadata only — never drafts, transcripts, or account data.
struct FlyHighActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var state: String
        var language: String
    }
    var sessionLabel: String
}

@available(iOS 16.2, *)
enum FlyHighLiveActivityBridge {
    private static var active: Activity<FlyHighActivityAttributes>?

    static func start(state: String, language: String) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        endAll()
        let attrs = FlyHighActivityAttributes(sessionLabel: "Spici Fly High")
        let content = ActivityContent(
            state: .init(state: sanitize(state), language: sanitizeLanguage(language)),
            staleDate: Date().addingTimeInterval(35)
        )
        active = try? Activity<FlyHighActivityAttributes>.request(attributes: attrs, content: content, pushType: nil)
    }

    static func update(state: String, language: String) {
        guard let current = active else { return }
        let content = ActivityContent(
            state: .init(state: sanitize(state), language: sanitizeLanguage(language)),
            staleDate: Date().addingTimeInterval(35)
        )
        Task { await current.update(content) }
    }

    static func endAll() {
        let final = ActivityContent(state: .init(state: "Stopped", language: "en"), staleDate: nil)
        active = nil
        Task {
            for activity in Activity<FlyHighActivityAttributes>.activities {
                await activity.end(final, dismissalPolicy: .immediate)
            }
        }
    }

    private static func sanitize(_ value: String) -> String {
        ["Listening", "Speaking", "Paused", "Ready", "Stopped"].contains(value) ? value : "Ready"
    }

    private static func sanitizeLanguage(_ code: String) -> String {
        ["en", "te", "hi"].contains(code) ? code : "en"
    }
}
#endif
