import XCTest
@testable import ScriptForgeMac

final class PipelineFixtureTests: XCTestCase {
    private func fixture(_ name: String) throws -> Data {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
        return try Data(contentsOf: root.appendingPathComponent("fixtures/pipeline/\(name)"))
    }

    func testDecodesSharedPipelineFixtures() throws {
        let bible = try PipelineFixtureDecoder.storyBible(from: fixture("story-bible.json"))
        XCTAssertEqual(bible.canonicalCharacters.first?.id, "character-lin")
        XCTAssertEqual(bible.canonicalCharacters.first?.scriptName, "林昭")
        let contract = try PipelineFixtureDecoder.contract(from: fixture("episode-contract.json"))
        XCTAssertTrue(contract.dominantConflict.contains("旧印"))
        let episode = try PipelineFixtureDecoder.episode(from: fixture("episode-draft.json"))
        XCTAssertEqual(episode.scenes.first?.dialogue.count, 2)
        let gate = try PipelineFixtureDecoder.gate(from: fixture("quality-gate.json"))
        XCTAssertEqual(gate.status, "needs_review")
        XCTAssertEqual(gate.issues.first?.status, "open")
        let storyboard = try PipelineFixtureDecoder.storyboard(from: fixture("storyboard.json"))
        let duration = storyboard.episodes[0].shots.reduce(0) { $0 + $1.durationSeconds }
        XCTAssertEqual(duration, 60, accuracy: 0.01)
    }

    func testEnvVarNamesRejectSecretsAndVideoWithoutNameSendsNothing() {
        XCTAssertNil(EnvCredentials.validate(name: "sk-secret"))
        XCTAssertNil(EnvCredentials.validate(name: "MY KEY"))
        XCTAssertEqual(EnvCredentials.validate(name: "SCRIPTFORGE_TEXT_API_KEY"), "SCRIPTFORGE_TEXT_API_KEY")
        XCTAssertFalse(EnvCredentials.shippingLicenseBypass)
        let resolved = EnvCredentials.resolve(
            modality: .image,
            envName: "",
            fallbackEnvName: "SCRIPTFORGE_TEXT_API_KEY",
            environment: ["SCRIPTFORGE_TEXT_API_KEY": "secret"],
            legacy: "legacy"
        )
        XCTAssertEqual(resolved, "secret")
        XCTAssertNil(EnvCredentials.resolve(
            modality: .video,
            envName: "",
            environment: ["SCRIPTFORGE_TEXT_API_KEY": "secret"],
            legacy: "legacy"
        ))
        XCTAssertNil(EnvCredentials.resolve(
            modality: .text,
            envName: "SCRIPTFORGE_TEXT_API_KEY",
            environment: [:],
            legacy: "legacy"
        ))
    }

    func testLegacySettingsWithoutEnvNamesStillDecode() throws {
        let data = Data(#"{"baseURL":"https://example.test/v1","primaryModel":"writer","flashModel":"fast"}"#.utf8)
        let settings = try JSONDecoder.scriptForge.decode(ModelSettings.self, from: data)
        XCTAssertEqual(settings.textEnvName, "")
        XCTAssertEqual(settings.videoEnvName, "")
        XCTAssertEqual(settings.primaryModel, "writer")
    }
}
