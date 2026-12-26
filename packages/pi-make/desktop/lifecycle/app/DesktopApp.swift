import AppKit

@main @MainActor final class DesktopApp: NSObject, NSApplicationDelegate {
    private let runtime: Runtime
    private let workspace: WorkspaceWindow
    private let frontends: WorktreeFrontends
    private var frontendMonitor: Task<Void, Never>?
    private var runningOperation = false
    private var server: ServerConnection = .stopped
    private var serverStatus: NSMenuItem!
    private var powerItem: NSMenuItem!
    private var restartItem: NSMenuItem!
    private var reloadUIItem: NSMenuItem!
    private var useFrontendItem: NSMenuItem!
    private var restoreFrontendItem: NSMenuItem!
    private var rebuildItem: NSMenuItem!
    private var settingsItem: NSMenuItem!

    init(config: DesktopConfig) {
        let runtime = Runtime(config: config)
        self.runtime = runtime
        frontends = WorktreeFrontends(backendOrigin: config.origin)
        workspace = WorkspaceWindow(origin: config.origin, runtime: runtime)
    }

    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        guard let config = DesktopConfig() else {
            let alert = NSAlert()
            alert.messageText = "Pi Make installation is incomplete"
            alert.informativeText = "Run the desktop installer again."
            alert.runModal()
            return
        }
        let delegate = DesktopApp(config: config)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        settingsItem = NSMenuItem(title: "Settings…", action: #selector(openSettings), keyEquivalent: ",")
        settingsItem.target = self

        for submenu in [makeApplicationMenu(settingsItem: settingsItem), makeFileMenu(), makeEditMenu()] {
            let item = NSMenuItem()
            bar.addItem(item)
            bar.setSubmenu(submenu, for: item)
        }

        let piMenu = addMenu("Pi", to: bar)
        serverStatus = piMenu.addItem(withTitle: "Local server stopped", action: nil, keyEquivalent: "")
        serverStatus.isEnabled = false
        powerItem = piMenu.addItem(withTitle: "Start Server", action: #selector(toggleServer), keyEquivalent: "")
        powerItem.target = self
        restartItem = piMenu.addItem(withTitle: "Restart Server", action: #selector(restartServer), keyEquivalent: "")
        restartItem.target = self
        piMenu.addItem(.separator())
        useFrontendItem = piMenu.addItem(withTitle: "Use Worktree Frontend…", action: #selector(useWorktreeFrontend), keyEquivalent: "")
        useFrontendItem.target = self
        restoreFrontendItem = piMenu.addItem(withTitle: "Restore Bundled Frontend", action: #selector(restoreBundledFrontend), keyEquivalent: "")
        restoreFrontendItem.target = self
        piMenu.addItem(.separator())
        reloadUIItem = piMenu.addItem(withTitle: "Reload UI", action: #selector(reloadUI), keyEquivalent: "")
        reloadUIItem.target = self
        rebuildItem = piMenu.addItem(withTitle: "Rebuild & Restart", action: #selector(rebuild), keyEquivalent: "")
        rebuildItem.target = self

        workspace.retryFrontend = { [weak self] in self?.retryWorktreeFrontend() }
        NSApp.mainMenu = bar
        workspace.show()
        launch()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        workspace.show()
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        // Finish a desktop operation before quitting, but do not stop the detached server.
        runningOperation ? .terminateCancel : .terminateNow
    }

    private func addMenu(_ title: String, to bar: NSMenu) -> NSMenu {
        let root = NSMenuItem()
        let menu = NSMenu(title: title)
        menu.autoenablesItems = false
        bar.addItem(root)
        bar.setSubmenu(menu, for: root)
        return menu
    }

    private func setBusy(_ busy: Bool) {
        runningOperation = busy
        runtime.lifecycleBusy = busy
        serverStatus.title = switch server {
        case .stopped: "Local server stopped"
        case .managed: "Local server running"
        case .external: "External server"
        }
        powerItem.title = server == .managed ? "Stop Server" : "Start Server"
        powerItem.isHidden = server == .external
        powerItem.isEnabled = !busy && server != .external
        restartItem.isEnabled = !busy && server == .managed
        restartItem.isHidden = server == .external
        reloadUIItem.isEnabled = !busy && server == .managed
        reloadUIItem.isHidden = server == .external
        rebuildItem.isEnabled = !busy && server == .managed
        rebuildItem.isHidden = server == .external
        useFrontendItem.isEnabled = !busy && server == .managed
        useFrontendItem.isHidden = server != .managed
        restoreFrontendItem.isEnabled = !busy && workspace.frontend != nil
        restoreFrontendItem.isHidden = workspace.frontend == nil
        settingsItem.isEnabled = server != .stopped
    }

    @objc private func openSettings() { workspace.show(); workspace.openSettings() }

    @objc private func toggleServer() {
        guard !runningOperation else { return }
        if server == .stopped { launch(userRequested: true) }
        else if server == .managed { changeServer(stop: true) }
    }

    @objc private func restartServer() { changeServer(stop: false) }

    private func launch(userRequested: Bool = false) {
        guard !runningOperation else { return }
        workspace.show()
        setBusy(true)
        Task {
            defer { setBusy(false) }
            while true {
                workspace.status("Starting Pi Make…")
                do {
                    server = try await runtime.connection()
                    if server == .stopped {
                        if runtime.explicitlyStopped && !userRequested { showStopped(); return }
                        try await runtime.start()
                        server = try await runtime.connection()
                        guard server == .managed else { throw DesktopFailure("The managed server is unavailable.") }
                    }
                    workspace.open()
                    workspace.status(nil)
                    return
                } catch {
                    workspace.status(error.localizedDescription)
                    if await !workspace.startupFailure(error, log: startupLog) { return }
                }
            }
        }
    }

    private func changeServer(stop: Bool) {
        guard !runningOperation, !workspace.hasSheet, server == .managed else { return }
        workspace.show()
        setBusy(true)
        Task {
            defer { setBusy(false) }
            let session = await workspace.session()
            let action = stop ? "Stop Server" : "Restart Server"
            if session.busy {
                guard await workspace.ask("\(action)?", "This may interrupt active runs. Saved conversations are kept.",
                                          accept: action, cancel: "Cancel") else { return }
            }
            do {
                workspace.status(stop ? "Stopping server…" : "Restarting server…")
                if stop {
                    try await runtime.stop()
                    server = .stopped
                    showStopped()
                } else {
                    try await runtime.replace(with: runtime.config.savedVersion())
                    server = try await runtime.connection()
                    workspace.open(resuming: session.path)
                    workspace.status(nil)
                }
            } catch { await lifecycleError(error) }
        }
    }

    @objc private func useWorktreeFrontend() {
        guard !runningOperation, !workspace.hasSheet, server == .managed else { return }
        workspace.show()
        setBusy(true)
        workspace.frontendPickerOpen = true
        Task {
            defer {
                workspace.frontendPickerOpen = false
                setBusy(false)
            }
            let choices = await frontends.discover()
            let picker = WorktreeFrontendPicker(frontends: choices, current: workspace.frontend)
            let verified = await picker.choose(in: workspace.window) { [self] origin, selected in
                try await verifiedFrontend(origin, selected: selected)
            }
            guard let verified else { return }
            await showWorktreeFrontend(verified)
        }
    }

    @objc private func restoreBundledFrontend() {
        guard !runningOperation, !workspace.hasSheet, workspace.frontend != nil else { return }
        frontendMonitor?.cancel()
        workspace.open(resuming: workspace.lastFrontendSession)
        workspace.status(nil)
        setBusy(false)
    }

    private func retryWorktreeFrontend() {
        guard !runningOperation, !workspace.hasSheet, workspace.frontendDisconnected,
              let previous = workspace.frontend else { return }
        setBusy(true)
        Task {
            defer { setBusy(false) }
            do {
                let latest = try await verifiedFrontend(previous.origin.absoluteString)
                guard latest.checkout == previous.checkout, latest.branch == previous.branch else {
                    throw DesktopFailure("A different worktree frontend is using this URL. Choose it again from the Pi menu.")
                }
                await showWorktreeFrontend(latest)
            } catch { workspace.status(error.localizedDescription) }
        }
    }

    private func verifiedFrontend(_ origin: String, selected: WorktreeFrontend? = nil) async throws -> WorktreeFrontend {
        guard let id = await runtime.managedServerID() else { throw DesktopFailure("The desktop-managed server is unavailable.") }
        let frontend = try await frontends.verify(origin, selected: selected, managedID: id)
        guard await runtime.managedServerID() == id else {
            throw DesktopFailure("The desktop server changed while checking this frontend. Try again.")
        }
        return frontend
    }

    private func showWorktreeFrontend(_ frontend: WorktreeFrontend) async {
        frontendMonitor?.cancel()
        workspace.open(resuming: await workspace.frontendResumePath(), frontend: frontend)
        workspace.status(nil)
        frontendMonitor = Task { [weak self, frontends] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(2))
                guard !Task.isCancelled, self?.workspace.frontend == frontend,
                      self?.workspace.frontendDisconnected == false else { return }
                let current = await frontends.isCurrent(frontend)
                guard !Task.isCancelled, let self, workspace.frontend == frontend else { return }
                if !current { workspace.disconnectFrontend(frontend); return }
                _ = await workspace.frontendResumePath()
            }
        }
    }

    @objc private func reloadUI() {
        guard !runningOperation, !workspace.hasSheet, server == .managed else { return }
        workspace.show()
        setBusy(true)
        workspace.status("Building frontend…")
        Task {
            defer { setBusy(false) }
            do {
                try await runtime.rebuildFrontend()
                let path = await workspace.frontendResumePath()
                workspace.open(resuming: path)
                workspace.status(nil)
            } catch {
                workspace.status(error.localizedDescription) { NSWorkspace.shared.open(self.runtime.config.webBuildLog) }
            }
        }
    }

    @objc private func rebuild() {
        guard !runningOperation, !workspace.hasSheet, server == .managed else { return }
        workspace.show()
        setBusy(true)
        workspace.status("Building Pi Make…")
        Task {
            let candidate = UUID()
            do { try await runtime.build(candidate) }
            catch {
                runtime.discard(candidate)
                workspace.status(error.localizedDescription) { NSWorkspace.shared.open(self.runtime.config.buildLog) }
                setBusy(false)
                return
            }
            defer { setBusy(false) }
            let session = await workspace.session()
            if session.busy {
                guard await workspace.ask("Restart Pi Make?",
                    "Restarting may interrupt active runs. Saved conversations are kept.", accept: "Restart", cancel: "Not Now") else {
                    runtime.discard(candidate)
                    workspace.status(nil)
                    return
                }
            }
            do {
                let previous = try runtime.config.savedVersion()
                let path = await workspace.frontendResumePath()
                workspace.status("Restarting Pi Make…")
                do {
                    try await runtime.replace(with: candidate)
                    try Data(candidate.uuidString.utf8).write(to: runtime.config.currentFile, options: .atomic)
                    workspace.open(resuming: path)
                    workspace.status(nil)
                    runtime.discard(previous)
                } catch {
                    // Restore through the same verified controller; never delete a build unless its process was replaced.
                    do {
                        try await runtime.replace(with: previous)
                        runtime.discard(candidate)
                        workspace.open(resuming: path)
                        workspace.status("New build couldn’t start. Restored the previous build.")
                    } catch { await lifecycleError(error) }
                }
            } catch { await lifecycleError(error) }
        }
    }

    private func showStopped() { workspace.showStopped { [weak self] in self?.launch(userRequested: true) } }

    private func lifecycleError(_ error: Error) async {
        if let status = try? await runtime.connection() {
            server = status
            if status == .stopped { showStopped() }
        }
        workspace.status(error.localizedDescription)
    }

    private var startupLog: URL {
        let log = runtime.config.serverLog
        return FileManager.default.fileExists(atPath: log.path) ? log : runtime.config.controlLog
    }
}
