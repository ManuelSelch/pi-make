import AppKit

@MainActor final class WorktreeFrontendPicker: NSObject {
    private let alert = NSAlert()
    private let fields = NSStackView()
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
        alert.messageText = "Use Worktree Frontend"
        alert.addButton(withTitle: "Trust and Use")
        alert.addButton(withTitle: "Cancel")
        fields.orientation = .vertical
        fields.alignment = .leading
        fields.spacing = 8
        fields.widthAnchor.constraint(equalToConstant: width).isActive = true
        alert.accessoryView = fields

        if frontends.isEmpty {
            let empty = NSTextField(labelWithString: "No running worktree frontends found.")
            empty.textColor = .secondaryLabelColor
            fields.addArrangedSubview(empty)
        } else {
            fields.addArrangedSubview(NSTextField(labelWithString: "Running frontends"))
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
                url.setAccessibilityLabel(frontend.origin.absoluteString)
                let row = NSStackView(views: [choice, url])
                row.orientation = .vertical
                row.alignment = .leading
                row.spacing = 2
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
        updateSelection()
    }

    func choose(in window: NSWindow, verify: (String, WorktreeFrontend?) async throws -> WorktreeFrontend) async -> WorktreeFrontend? {
        while true {
            layout()
            let response = await withCheckedContinuation { completed in
                alert.beginSheetModal(for: window) { response in completed.resume(returning: response) }
            }
            guard response == .alertFirstButtonReturn else { return nil }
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
        if !address.isHidden { alert.window.makeFirstResponder(address) }
    }

    private func updateSelection() {
        for choice in choices { choice.state = choice.tag == selection ? .on : .off }
        address.isHidden = selection < frontends.count
        alert.window.initialFirstResponder = address.isHidden ? choices.first(where: { $0.tag == selection }) : address
    }

    private func layout() {
        fields.setFrameSize(fields.fittingSize)
        alert.layout()
    }
}
