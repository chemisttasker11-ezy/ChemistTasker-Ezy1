import XCTest

// Run separately, after the original PDF assertion and saved-data verifier.
// Package B's installed iOS 26 XCTest hierarchy exposes this OS dismiss region.
// Never launch the app, kill SharingUIService, or replace the verified PDF sheet.
final class NativeShareDismissal: XCTestCase {
    private let application = XCUIApplication(bundleIdentifier: "com.chemisttasker.app")
    private let sharingService = XCUIApplication(bundleIdentifier: "com.apple.sharinguiservice")

    private func isRunning(_ app: XCUIApplication) -> Bool {
        app.state == .runningForeground || app.state == .runningBackground
    }

    private func document(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "INV-000001-revision-2"))
            .firstMatch
    }

    private func element(_ app: XCUIApplication, label: String) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    private var dismissRegion: XCUIElement {
        application.otherElements.matching(identifier: "PopoverDismissRegion")
            .matching(NSPredicate(format: "label == %@", "dismiss popup")).firstMatch
    }

    private func hasVerifiedSheet(_ app: XCUIApplication) -> Bool {
        isRunning(app) && document(app).exists
            && element(app, label: "Copy").isHittable
            && element(app, label: "Save to Files").isHittable
    }

    private func recordState(_ name: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
        for app in [application, sharingService] where isRunning(app) {
            let hierarchy = XCTAttachment(string: app.debugDescription)
            hierarchy.name = name + "-" + app.label + "-hierarchy"
            hierarchy.lifetime = .keepAlways
            add(hierarchy)
        }
    }

    override func tearDownWithError() throws {
        recordState("after-system-share-dismissal")
        try super.tearDownWithError()
    }

    func testDismissesPreviouslyVerifiedRevisionTwoShareSheet() {
        continueAfterFailure = false
        let ready = XCTNSPredicateExpectation(
            predicate: NSPredicate { [self] _, _ in
                (hasVerifiedSheet(application) || hasVerifiedSheet(sharingService))
                    && dismissRegion.isHittable
            },
            object: nil
        )
        XCTAssertEqual(
            XCTWaiter.wait(for: [ready], timeout: 30), .completed,
            "The already-verified revision-2 PDF sheet and its actual OS dismiss control must remain visible."
        )
        recordState("before-system-share-dismissal")
        dismissRegion.tap()
        let dismissed = XCTNSPredicateExpectation(
            predicate: NSPredicate { [self] _, _ in
                application.state == .runningForeground
                    && !dismissRegion.exists
                    && !document(application).exists
                    && (!isRunning(sharingService) || !document(sharingService).exists)
                    && application.buttons["Back to invoices"].isHittable
            },
            object: nil
        )
        XCTAssertEqual(
            XCTWaiter.wait(for: [dismissed], timeout: 30), .completed,
            "The PDF sheet must close and the existing invoice screen must be usable before the next journey."
        )
    }
}
