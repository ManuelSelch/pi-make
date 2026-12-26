import AppKit

@main @MainActor struct WorktreeFrontendPickerCheck {
    static func main() throws {
        _ = NSApplication.shared
        let frontend = try JSONDecoder().decode(WorktreeFrontend.self, from: Data("""
            {"origin":"http://127.0.0.1:5186","checkout":"/worktrees/feature","branch":"feat/feature",
             "generation":"12345678-1234-1234-1234-123456789012","backendPort":8788,"protocol":2,"bridge":1}
            """.utf8))
        let picker = WorktreeFrontendPicker(frontends: [frontend], current: nil)
        guard let content = picker.panel.contentView else { preconditionFailure("Missing sheet content") }
        content.layoutSubtreeIfNeeded()
        let controls = descendants(content)
        func button(_ title: String) -> NSButton {
            guard let match = controls.compactMap({ $0 as? NSButton }).first(where: { $0.title == title }) else {
                preconditionFailure("Missing \(title) button")
            }
            return match
        }
        func frame(_ view: NSView) -> NSRect { content.convert(view.bounds, from: view) }
        let cancel = button("Cancel"), trust = button("Trust and Use")
        precondition(abs(frame(cancel).midY - frame(trust).midY) < 1, "Actions must share a row")
        precondition(frame(cancel).maxX < frame(trust).minX, "Cancel must precede Trust and Use")
        precondition(content.bounds.width - frame(trust).maxX < 24, "Actions must align to the trailing edge")
        precondition(cancel.keyEquivalent == "\u{1b}" && trust.keyEquivalent == "\r", "Keep Escape and Return shortcuts")
        guard let title = controls.compactMap({ $0 as? NSTextField }).first(where: { $0.stringValue == "Use Worktree Frontend" }),
              let address = controls.compactMap({ $0 as? NSTextField }).first(where: \.isEditable) else {
            preconditionFailure("Missing title or manual address")
        }
        precondition(frame(title).minX < 24, "Title must align to the leading edge")
        precondition(address.isHidden && button("feat/feature").state == .on)
        button("Enter URL manually").performClick(nil)
        precondition(!address.isHidden && button("feat/feature").state == .off)
        button("feat/feature").performClick(nil)
        precondition(address.isHidden && button("feat/feature").state == .on)
    }

    private static func descendants(_ view: NSView) -> [NSView] {
        view.subviews.flatMap { [$0] + descendants($0) }
    }
}
