import AppKit

@MainActor final class WorktreeFrontendBar: NSObject {
    let view = NSStackView()
    var onRetry: (() -> Void)?
    private let warning = NSImageView()
    private let label = NSTextField(labelWithString: "Worktree frontend disconnected")
    private let branch = NSTextField(labelWithString: "")
    private let retryButton = NSButton(title: "Retry", target: nil, action: nil)

    override init() {
        super.init()
        view.orientation = .horizontal
        view.alignment = .centerY
        view.spacing = 8
        view.edgeInsets = NSEdgeInsets(top: 5, left: 12, bottom: 5, right: 12)
        warning.image = NSImage(systemSymbolName: "exclamationmark.circle", accessibilityDescription: nil)
        warning.contentTintColor = .systemOrange
        label.font = .systemFont(ofSize: 12, weight: .semibold)
        branch.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
        branch.lineBreakMode = .byTruncatingMiddle
        retryButton.bezelStyle = .rounded
        retryButton.controlSize = .small
        retryButton.target = self
        retryButton.action = #selector(retry)
        [warning, label, branch, NSView(), retryButton].forEach(view.addArrangedSubview)
        update(nil, disconnected: false)
    }

    func update(_ frontend: WorktreeFrontend?, disconnected: Bool) {
        view.isHidden = frontend == nil || (!disconnected && frontend?.branch == nil)
        view.wantsLayer = true
        view.layer?.backgroundColor = (disconnected ? NSColor.systemOrange : NSColor.systemBlue).withAlphaComponent(0.13).cgColor
        warning.isHidden = !disconnected
        label.isHidden = !disconnected
        branch.stringValue = frontend?.branch ?? ""
        branch.isHidden = frontend?.branch == nil
        retryButton.isHidden = !disconnected
    }

    @objc private func retry() { onRetry?() }
}
