import SwiftUI
import Speech
import AVFoundation

@main
struct FlyHigh: App {
    var body: some Scene {
        WindowGroup { VoicePanel() }
    }
}

final class VoiceTurn: ObservableObject {
    @Published var text = ""
    @Published var language = "en"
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
        speaker.stopSpeaking(at: .immediate)
        #if os(iOS)
        if listening {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        #endif
        listening = false
        status = "Microphone off"
    }

    func apply(_ action: String) {
        cancel()
        switch action {
        case "stop", "clear": text = ""; paused = false
        case "pause", "resume": paused = action == "pause"
        case "mute", "unmute": muted = action == "mute"
        case "en", "te", "hi": language = action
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
            text = String(input.prefix(800))
        }
    }

    func read() {
        cancel()
        guard !muted, !paused, !text.isEmpty else { return }
        guard let voice = AVSpeechSynthesisVoice(language: language + "-IN") else {
            status = "Install a voice for this language."
            return
        }
        let message = AVSpeechUtterance(string: String(text.prefix(800)))
        message.voice = voice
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
    var body: some View {
        VStack(spacing: 16) {
            Text("Spici Fly High").font(.headline)
            Text("Feel the vibes").font(.largeTitle.bold())
            Text(turn.paused ? "Paused" : turn.status)
            Picker("Language", selection: $turn.language) {
                Text("English").tag("en")
                Text("తెలుగు").tag("te")
                Text("हिन्दी").tag("hi")
            }.pickerStyle(.segmented).disabled(turn.listening)
            TextField("Draft or command", text: $turn.text, axis: .vertical)
                .lineLimit(2...5).textFieldStyle(.roundedBorder).disabled(turn.listening)
            HStack {
                Button("Apply") { turn.submit(turn.text) }.disabled(turn.paused || turn.listening)
                Button("Read aloud") { turn.read() }.disabled(turn.paused || turn.muted || turn.listening)
            }
            Button(turn.listening ? "Cancel listening" : "Dictate one turn") {
                if turn.listening { turn.cancel() } else { turn.dictate() }
            }.buttonStyle(.borderedProminent).disabled(turn.paused)
            HStack {
                Button(turn.muted ? "Unmute" : "Mute") { turn.apply(turn.muted ? "unmute" : "mute") }
                Button(turn.paused ? "Resume" : "Pause") { turn.apply(turn.paused ? "resume" : "pause") }
            }
            Button("Stop and clear",role: .destructive) { turn.apply("stop") }
                .buttonStyle(.borderedProminent).tint(.red)
        }
        .padding()
        .onChange(of: scene) { phase in
            if phase == .background { turn.cancel() }
        }
        .onDisappear { turn.cancel() }
    }
}
