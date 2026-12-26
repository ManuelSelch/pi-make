import AppKit

@MainActor final class WorktreeFrontendPicker: NSObject {
    let panel = NSPanel(contentRect: .zero, styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
    private let fields = NSStackView()
    private let cancelButton = NSButton(title: "Cancel", target: nil, action: nil)
    private let trustButton = NSButton(title: "Trust and Use", target: nil, action: nil)
    private let address = NSTextField()
    private let feedback = NSTextField(wrappingLabelWithString: "")
    private let frontends: [WorktreeFrontend]
    private var choices: [NSButton] = []
    private var selection: Int
    private let width: CGFloat = 340

    init(frontends: [WorktreeFrontend], current: WorktreeFrontend?) {
        self.frontends = frontends
        selection = current.flatMap { active in frontends.firstIndex(where: { $0.origin == active.origin }) }
            ?? (current == nil && !frontends.isEmpty ? 0 : frontends.count)
        super.init()
        panel.title = "Use Worktree Frontend"
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isReleasedWhenClosed = false
        let content = NSView()
        panel.contentView = content
        fields.orientation = .vertical
        fields.alignment = .leading
        fields.spacing = 8
        fields.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(fields)
        NSLayoutConstraint.activate([
            fields.widthAnchor.constraint(equalToConstant: width),
            fields.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 20),
            fields.topAnchor.constraint(equalTo: content.topAnchor, constant: 18),
        ])
        let title = NSTextField(labelWithString: panel.title)
        title.font = .systemFont(ofSize: 16, weight: .semibold)
        fields.addArrangedSubview(title)
        fields.setCustomSpacing(14, after: title)

        if frontends.isEmpty {
            let empty = NSTextField(labelWithString: "No running worktree frontends found.")
            empty.textColor = .secondaryLabelColor
            fields.addArrangedSubview(empty)
        } else {
            let label = NSTextField(labelWithString: "Running frontends")
            label.font = .systemFont(ofSize: 11, weight: .medium)
            label.textColor = .secondaryLabelColor
            fields.addArrangedSubview(label)
            let list = NSStackView()
            list.orientation = .vertical
            list.alignment = .leading
            list.spacing = 5
            for (index, frontend) in frontends.enumerated() {
                let branch = frontend.branch ?? URL(fileURLWithPath: frontend.checkout).lastPathComponent
                let choice = radio(branch, index: index)
                let url = NSTextField(labelWithString: frontend.origin.absoluteString)
                url.font = .monospacedSystemFont(ofSize: 10, weight: .regular)
                url.textColor = .secondaryLabelColor
                let indent = NSView()
                indent.widthAnchor.constraint(equalToConstant: 19).isActive = true
                let details = NSStackView(views: [indent, url])
                details.spacing = 0
                let row = NSStackView(views: [choice, details])
                row.orientation = .vertical
                row.alignment = .leading
                row.spacing = 3
                list.addArrangedSubview(row)
            }
            if frontends.count > 5 {
                let scroll = NSScrollView()
                scroll.hasVerticalScroller = true
                scroll.drawsBackground = false
                list.setFrameSize(list.fittingSize)
                scroll.documentView = list
                scroll.widthAnchor.constraint(equalToConstant: width).isActive = true
                scroll.heightAnchor.constraint(equalToConstant: 170).isActive = true
                fields.addArrangedSubview(scroll)
            } else { fields.addArrangedSubview(list) }
            fields.addArrangedSubview(radio("Enter URL manually", index: frontends.count))
        }
        address.placeholderString = "http://127.0.0.1:5174"
        address.stringValue = current?.origin.absoluteString ?? ""
        address.setAccessibilityLabel("Local Vite URL")
        address.widthAnchor.constraint(equalToConstant: width).isActive = true
        fields.addArrangedSubview(address)
        feedback.textColor = .systemRed
        feedback.preferredMaxLayoutWidth = width
        feedback.widthAnchor.constraint(equalToConstant: width).isActive = true
        feedback.isHidden = true
        fields.addArrangedSubview(feedback)
        cancelButton.bezelStyle = .rounded
        cancelButton.keyEquivalent = "\u{1b}"
        cancelButton.target = self
        cancelButton.action = #selector(cancel)
        trustButton.bezelStyle = .rounded
        trustButton.keyEquivalent = "\r"
        trustButton.target = self
        trustButton.action = #selector(trust)
        let actions = NSStackView(views: [NSView(), cancelButton, trustButton])
        actions.spacing = 8
        actions.widthAnchor.constraint(equalToConstant: width).isActive = true
        let gap = NSView()
        gap.heightAnchor.constraint(equalToConstant: 4).isActive = true
        fields.addArrangedSubview(gap)
        fields.addArrangedSubview(actions)
        updateSelection()
        layout()
    }

    func choose(in window: NSWindow, verify: (String, WorktreeFrontend?) async throws -> WorktreeFrontend) async -> WorktreeFrontend? {
        while true {
            layout()
            let response = await withCheckedContinuation { completed in
                window.beginSheet(panel) { completed.resume(returning: $0) }
            }
            panel.orderOut(nil)
            guard response == .OK else { return nil }
            let item = frontends.indices.contains(selection) ? frontends[selection] : nil
            do { return try await verify(item?.origin.absoluteString ?? address.stringValue, item) }
            catch {
                feedback.stringValue = error.localizedDescription
                feedback.isHidden = false
            }
        }
    }

    private func radio(_ title: String, index: Int) -> NSButton {
        let button = NSButton(radioButtonWithTitle: title, target: self, action: #selector(select(_:)))
        button.tag = index
        choices.append(button)
        return button
    }

    @objc private func select(_ sender: NSButton) {
        selection = sender.tag
        feedback.isHidden = true
        updateSelection()
        layout()
        if !address.isHidden { panel.makeFirstResponder(address) }
    }

    private func updateSelection() {
        for choice in choices { choice.state = choice.tag == selection ? .on : .off }
        address.isHidden = selection < frontends.count
        panel.initialFirstResponder = address.isHidden ? choices.first(where: { $0.tag == selection }) : address
    }

    @objc private func cancel() { finish(.cancel) }
    @objc private func trust() { finish(.OK) }

    private func finish(_ response: NSApplication.ModalResponse) {
        guard let parent = panel.sheetParent else { return }
        parent.endSheet(panel, returnCode: response)
    }

    private func layout() {
        panel.setContentSize(NSSize(width: width + 40, height: fields.fittingSize.height + 36))
        panel.contentView?.layoutSubtreeIfNeeded()
    }
}
