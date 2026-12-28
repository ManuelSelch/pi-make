import AppKit

@MainActor final class PluginSettingsSheet: NSObject {
    let panel = NSPanel(contentRect: .zero, styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
    let closeButton = NSButton()
    let saveButton = NSButton(title: "Save", target: nil, action: nil)
    let removeButton = NSButton(title: "Remove configuration", target: nil, action: nil)
    let confirmRemovalButton = NSButton(title: "Remove configuration", target: nil, action: nil)
    let feedback = NSTextField(wrappingLabelWithString: "")
    private(set) var edits: [(String, NSControl)] = []

    private let schema: PluginSettingsSchema
    private let store: PluginSettingsStore
    private let stack = NSStackView()
    private let fields = NSStackView()
    private let title = NSTextField(labelWithString: "")
    private let removalMessage = NSTextField(wrappingLabelWithString: "This removes the saved settings and API key. Reload the plugin to apply the change.")
    private let width: CGFloat = 340

    init(schema: PluginSettingsSchema, store: PluginSettingsStore, saved: PluginSettingsSchema.Values?) {
        self.schema = schema
        self.store = store
        super.init()
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isReleasedWhenClosed = false
        let content = NSView()
        panel.contentView = content
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 20),
            stack.topAnchor.constraint(equalTo: content.topAnchor, constant: 18),
            stack.widthAnchor.constraint(equalToConstant: width),
        ])

        title.font = .systemFont(ofSize: 16, weight: .semibold)
        closeButton.title = ""
        closeButton.image = NSImage(systemSymbolName: "xmark", accessibilityDescription: "Close")
        closeButton.imagePosition = .imageOnly
        closeButton.isBordered = false
        closeButton.contentTintColor = .secondaryLabelColor
        closeButton.keyEquivalent = "\u{1b}"
        closeButton.setAccessibilityLabel("Close")
        closeButton.widthAnchor.constraint(equalToConstant: 24).isActive = true
        closeButton.heightAnchor.constraint(equalToConstant: 24).isActive = true
        bind(closeButton, to: #selector(close))
        let header = NSStackView(views: [title, NSView(), closeButton])
        header.alignment = .centerY
        addFullWidth(header, to: stack)

        fields.orientation = .vertical
        fields.alignment = .leading
        fields.spacing = 12
        for field in schema.settings { addField(field, saved: saved) }
        addFullWidth(fields, to: stack)
        removalMessage.preferredMaxLayoutWidth = width
        addFullWidth(removalMessage, to: stack)
        feedback.textColor = .systemRed
        feedback.preferredMaxLayoutWidth = width
        addFullWidth(feedback, to: stack)
        feedback.isHidden = true

        removeButton.isBordered = false
        removeButton.contentTintColor = .systemRed
        bind(removeButton, to: #selector(confirmRemoval))
        removeButton.isHidden = saved == nil
        saveButton.bezelStyle = .rounded
        saveButton.keyEquivalent = "\r"
        bind(saveButton, to: #selector(save))
        confirmRemovalButton.bezelStyle = .rounded
        confirmRemovalButton.contentTintColor = .systemRed
        bind(confirmRemovalButton, to: #selector(remove))
        let actions = NSStackView(views: [removeButton, NSView(), saveButton, confirmRemovalButton])
        actions.spacing = 8
        addFullWidth(actions, to: stack)
        showConfirmation(false)
        panel.initialFirstResponder = edits.first?.1 ?? closeButton
    }

    func present(in window: NSWindow) async {
        await withCheckedContinuation { completed in
            window.beginSheet(panel) { _ in completed.resume() }
        }
        panel.orderOut(nil)
    }

    private func addField(_ field: PluginSettingsSchema.Field, saved: PluginSettingsSchema.Values?) {
        if field.type == .boolean {
            let checkbox = NSButton(checkboxWithTitle: field.label, target: nil, action: nil)
            checkbox.state = saved?[field.id]?.checked == true ? .on : .off
            fields.addArrangedSubview(checkbox)
            edits.append((field.id, checkbox))
            return
        }
        let label = NSTextField(labelWithString: field.label)
        label.font = .systemFont(ofSize: NSFont.systemFontSize, weight: .medium)
        let input: NSTextField = field.type == .secret ? NSSecureTextField() : NSTextField()
        input.isEditable = true
        input.isSelectable = true
        input.isBezeled = true
        input.bezelStyle = .roundedBezel
        input.setAccessibilityLabel(field.label)
        if field.type == .secret {
            if saved != nil { input.placeholderString = "Leave blank to keep saved value" }
        } else {
            input.stringValue = saved?[field.id]?.text ?? ""
        }
        fields.addArrangedSubview(label)
        fields.setCustomSpacing(4, after: label)
        addFullWidth(input, to: fields)
        edits.append((field.id, input))
    }

    private func addFullWidth(_ view: NSView, to parent: NSStackView) {
        parent.addArrangedSubview(view)
        view.widthAnchor.constraint(equalToConstant: width).isActive = true
    }

    private func bind(_ button: NSButton, to action: Selector) {
        button.target = self
        button.action = action
    }

    private func showConfirmation(_ visible: Bool) {
        panel.title = visible ? "Remove \(schema.name) configuration?" : "Configure \(schema.name)"
        title.stringValue = panel.title
        fields.isHidden = visible
        removalMessage.isHidden = !visible
        if visible { removeButton.isHidden = true }
        saveButton.isHidden = visible
        confirmRemovalButton.isHidden = !visible
        feedback.isHidden = true
        layout()
    }

    private func layout() {
        panel.setContentSize(NSSize(width: width + 40, height: stack.fittingSize.height + 36))
        panel.contentView?.layoutSubtreeIfNeeded()
    }

    private func apply(_ update: () throws -> Void) {
        do {
            try update()
            close()
        } catch {
            feedback.stringValue = (error as? PluginSettingsError)?.message ?? "Could not save plugin settings."
            feedback.isHidden = false
            layout()
        }
    }

    @objc private func close() { panel.sheetParent?.endSheet(panel) }
    @objc private func confirmRemoval() { showConfirmation(true); panel.makeFirstResponder(closeButton) }
    @objc private func remove() { apply { try store.remove(schema) } }
    @objc private func save() {
        let input = Dictionary(uniqueKeysWithValues: edits.compactMap { id, control -> (String, PluginSettingValue)? in
            if let text = control as? NSTextField { return (id, .text(text.stringValue)) }
            if let checkbox = control as? NSButton { return (id, .boolean(checkbox.state == .on)) }
            return nil
        })
        apply { try store.save(schema, input: input) }
    }
}
