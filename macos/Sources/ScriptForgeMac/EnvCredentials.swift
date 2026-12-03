import Foundation

enum EnvModality {
    case text
    case image
    case speech
    case video
}

enum EnvCredentials {
    /// Shipping builds keep this false. Tests inject licensed true/false instead of enabling it.
    static let shippingLicenseBypass = false
    private static let pattern = try! NSRegularExpression(pattern: "^[A-Za-z_][A-Za-z0-9_]*$")

    static func validate(name: String) -> String? {
        if name.hasPrefix("sk-") || name.contains(where: \.isWhitespace) { return nil }
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return "" }
        let range = NSRange(trimmed.startIndex..., in: trimmed)
        guard pattern.firstMatch(in: trimmed, range: range) != nil else { return nil }
        return trimmed
    }

    static func resolve(
        modality: EnvModality,
        envName: String,
        fallbackEnvName: String = "",
        environment: [String: String] = ProcessInfo.processInfo.environment,
        legacy: String = ""
    ) -> String? {
        let specific = envName.trimmingCharacters(in: .whitespacesAndNewlines)
        let name: String
        switch modality {
        case .video:
            if specific.isEmpty { return nil }
            name = specific
        case .text:
            name = specific
        case .image, .speech:
            name = specific.isEmpty
                ? fallbackEnvName.trimmingCharacters(in: .whitespacesAndNewlines)
                : specific
        }
        if !name.isEmpty {
            guard let value = environment[name], !value.isEmpty else { return nil }
            return value
        }
        let stored = legacy.trimmingCharacters(in: .whitespacesAndNewlines)
        return stored.isEmpty ? nil : stored
    }
}

struct PipelineFixtureStoryBible: Decodable {
    struct Character: Decodable {
        let id: String
        let scriptName: String
    }
    let canonicalCharacters: [Character]
}

struct PipelineFixtureContract: Decodable {
    let dominantConflict: String
}

struct PipelineFixtureEpisode: Decodable {
    struct Line: Decodable { let speaker: String }
    struct Scene: Decodable { let dialogue: [Line] }
    let scenes: [Scene]
}

struct PipelineFixtureGate: Decodable {
    let status: String
    struct Issue: Decodable { let status: String }
    let issues: [Issue]
}

struct PipelineFixtureStoryboard: Decodable {
    struct Shot: Decodable { let durationSeconds: Double }
    struct Episode: Decodable { let shots: [Shot] }
    let episodes: [Episode]
}

enum PipelineFixtureDecoder {
    static func storyBible(from data: Data) throws -> PipelineFixtureStoryBible {
        try JSONDecoder().decode(PipelineFixtureStoryBible.self, from: data)
    }
    static func contract(from data: Data) throws -> PipelineFixtureContract {
        try JSONDecoder().decode(PipelineFixtureContract.self, from: data)
    }
    static func episode(from data: Data) throws -> PipelineFixtureEpisode {
        try JSONDecoder().decode(PipelineFixtureEpisode.self, from: data)
    }
    static func gate(from data: Data) throws -> PipelineFixtureGate {
        try JSONDecoder().decode(PipelineFixtureGate.self, from: data)
    }
    static func storyboard(from data: Data) throws -> PipelineFixtureStoryboard {
        try JSONDecoder().decode(PipelineFixtureStoryboard.self, from: data)
    }
}
