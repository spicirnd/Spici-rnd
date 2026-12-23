import SwiftUI
import Speech
import AVFoundation

@main
struct FlyHigh: App {
    var body: some Scene {
        WindowGroup { VoicePanel() }
    }
}

final class VoiceTurn: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published var text = ""
    @Published var language = "en"
    @Published var mode = "dry"
    @Published var history: [String] = []
    @Published var status = "Ready"
    @Published var listening = false
    @Published var paused = false
    @Published var muted = false
    private var generation = 0
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private let speaker = AVSpeechSynthesizer()
    private var playback: AVSpeechUtterance?
    static let limit = 800
    var tooLong: Bool { text.count > Self.limit }

    override init() {
        super.init()
        speaker.delegate = self
    }

    func edit(_ value: String) {
        if playback != nil { cancel() }
        text = value
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        endPlayback(utterance, status: "Ready")
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        endPlayback(utterance, status: "Playback stopped")
    }

    private func endPlayback(_ utterance: AVSpeechUtterance, status: String) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.playback === utterance else { return }
            self.playback = nil
            self.status = status
        }
    }
    private let commands: [String:String] = {
        guard let url = Bundle.main.url(forResource: "commands", withExtension: "json"),
              let bytes = try? Data(contentsOf: url),
              let data = try? JSONDecoder().decode([String:String].self, from: bytes)
        else { return [:] }
        return data
    }()

    func cancel() {
        generation += 1
        if let current = engine {
            current.stop()
            current.inputNode.removeTap(onBus: 0)
        }
        engine = nil
        request?.endAudio()
        task?.cancel()
        task = nil
        request = nil
        recognizer = nil
        playback = nil
        speaker.stopSpeaking(at: .immediate)
        #if os(iOS)
        if listening {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        #endif
        listening = false
        status = "Microphone off"
    }

    private func record(_ label: String) {
        // Fixed operational labels only; never store drafts or transcripts.
        history.insert(label, at: 0)
        if history.count > 10 { history.removeLast(history.count - 10) }
    }

    func apply(_ action: String) {
        cancel()
        switch action {
        case "stop": text = ""; paused = false; mode = "dry"; history.removeAll()
        case "clear": text = ""; paused = false; history.removeAll()
        case "pause", "resume":
            paused = action == "pause"
            record(paused ? "Paused" : "Resumed")
        case "mute", "unmute":
            muted = action == "mute"
            record(muted ? "Muted" : "Unmuted")
        case "en", "te", "hi":
            language = action
            record("Language · \(action.uppercased())")
        case "dry", "guide":
            mode = action
            record("Mode · \(action)")
        default: break
        }
    }

    func submit(_ input: String) {
        let key = input.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: ".!?।")))
        if let action = commands[key] {
            apply(action)
            if text == input { text = "" }
        } else {
            cancel()
            guard !input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                status = "No text detected. Draft unchanged."
                return
            }
            guard input.count <= Self.limit else {
                status = "Over 800 characters. Draft unchanged."
                return
            }
            text = input
        }
    }

    func read() {
        cancel()
        guard !muted, !paused, !tooLong, !text.isEmpty else { return }
        guard let voice = AVSpeechSynthesisVoice(language: language + "-IN") else {
            status = "Install a voice for this language."
            return
        }
        let message = AVSpeechUtterance(string: text)
        message.voice = voice
        playback = message
        status = "Reading aloud"
        speaker.speak(message)
    }

    func dictate() {
        cancel()
        guard !paused, !commands.isEmpty else { return }
        let ticket = generation
        listening = true
        status = "Checking permissions"
        SFSpeechRecognizer.requestAuthorization { [weak self] permission in
            DispatchQueue.main.async {
                guard let self, ticket == self.generation else { return }
                guard permission == .authorized else { self.unavailable(); return }
                AVCaptureDevice.requestAccess(for: .audio) { allowed in
                    DispatchQueue.main.async {
                        guard ticket == self.generation else { return }
                        if allowed { self.begin(ticket) } else { self.unavailable() }
                    }
                }
            }
        }
    }

    private func unavailable() {
        cancel()
        status = "On-device dictation unavailable. Use text."
    }

    private func begin(_ ticket: Int) {
        guard let service = SFSpeechRecognizer(locale: Locale(identifier: language + "-IN")),
              service.isAvailable, service.supportsOnDeviceRecognition else { unavailable(); return }
        do {
            #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
            try session.setActive(true)
            #endif
            let audio = AVAudioEngine()
            let node = audio.inputNode
            let format = node.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { unavailable(); return }
            let turn = SFSpeechAudioBufferRecognitionRequest()
            turn.requiresOnDeviceRecognition = true
            turn.shouldReportPartialResults = false
            node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
                turn.append(buffer)
            }
            engine = audio
            request = turn
            recognizer = service
            task = service.recognitionTask(with: turn) { [weak self] result, error in
                DispatchQueue.main.async {
                    guard let self, self.generation == ticket else { return }
                    if let result, result.isFinal { self.submit(result.bestTranscription.formattedString) }
                    else if error != nil { self.unavailable() }
                }
            }
            try audio.start()
            status = "Listening on device"
            DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
                guard let self, ticket == self.generation else { return }
                self.cancel()
                self.status = "Voice turn timed out"
            }
        } catch { unavailable() }
    }
}

struct VoicePanel: View {
    @StateObject private var turn = VoiceTurn()
    @Environment(\.scenePhase) private var scene
    #if os(macOS)
    @State private var lastEscape: TimeInterval?
    #endif
    var body: some View {
        ScrollView {
            controls.padding()
        }
        .safeAreaInset(edge: .bottom) {
            HStack(spacing: 12) {
                Circle()
                    .fill(turn.listening ? Color.pink : (turn.paused ? Color.gray : Color.indigo))
                    .frame(width: 14, height: 14)
                    .scaleEffect(turn.listening ? 1.2 : 1.0)
                    .animation(turn.listening ? .easeInOut(duration: 0.6).repeatForever(autoreverses: true) : .default, value: turn.listening)
                    .accessibilityHidden(true)
                Button(turn.muted ? "Unmute" : "Mute") { turn.apply(turn.muted ? "unmute" : "mute") }
                Button(turn.paused ? "Resume" : "Pause") { turn.apply(turn.paused ? "resume" : "pause") }
                Spacer()
                Button("Stop and clear",role: .destructive) { turn.apply("stop") }
                    .buttonStyle(.borderedProminent).tint(.red)
            }
            .padding()
        }
        #if os(macOS)
        .onExitCommand {
            let now = ProcessInfo.processInfo.systemUptime
            if let previous = lastEscape, now - previous < 0.6 {
                lastEscape = nil
                turn.apply("stop")
            } else {
                lastEscape = now
            }
        }
        #endif
        .onChange(of: scene) { phase in
            if phase == .background { turn.cancel() }
        }
        .onDisappear { turn.cancel() }
    }

    private var controls: some View {
        VStack(spacing: 16) {
            Text("Spici Fly High").font(.headline)
            Text("Feel the vibes").font(.largeTitle.bold())
            Text(turn.paused ? "Paused" : turn.status)
            Picker("Mode", selection: Binding(get: { turn.mode }, set: { turn.apply($0) })) {
                Text("Dry-run").tag("dry")
                Text("Guide").tag("guide")
            }.pickerStyle(.segmented).disabled(turn.listening)
            Picker("Language", selection: Binding(get: { turn.language }, set: { turn.apply($0) })) {
                Text("English").tag("en")
                Text("తెలుగు").tag("te")
                Text("हिन्दी").tag("hi")
            }.pickerStyle(.segmented).disabled(turn.listening)
            TextField("Draft or command", text: Binding(get: { turn.text }, set: turn.edit), axis: .vertical)
                .lineLimit(2...5).textFieldStyle(.roundedBorder).disabled(turn.listening)
            if turn.tooLong {
                Text("Shorten the draft to 800 characters before applying or reading it.")
            }
            HStack {
                Button("Apply") { turn.submit(turn.text) }.disabled(turn.paused || turn.listening)
                Button("Read aloud") { turn.read() }.disabled(turn.paused || turn.muted || turn.listening)
            }.disabled(turn.tooLong)
            Button(turn.listening ? "Cancel listening" : "Dictate one turn") {
                if turn.listening { turn.cancel() } else { turn.dictate() }
            }.buttonStyle(.borderedProminent).disabled(turn.paused)
            HStack {
                Button(turn.muted ? "Unmute" : "Mute") { turn.apply(turn.muted ? "unmute" : "mute") }
                Button(turn.paused ? "Resume" : "Pause") { turn.apply(turn.paused ? "resume" : "pause") }
            }
            if !turn.history.isEmpty {
                DisclosureGroup("Recent actions (local, no drafts)") {
                    ForEach(Array(turn.history.enumerated()), id: \.offset) { _, entry in
                        Text(entry).font(.caption).frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
    }
}
