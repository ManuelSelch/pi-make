import Foundation

@main struct WorktreeFrontendsCheck {
    static func main() async throws {
        let backend = URL(string: "http://127.0.0.1:8788")!
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }

        let ready = try record(port: 5174, branch: "fix/composer-spacing")
        let stale = try record(port: 5175, branch: "fix/stale")
        let wrongPort = try record(port: 5176, branch: "feat/other-server", backendPort: 8790)
        for (port, data) in [(5174, ready), (5175, stale), (5176, wrongPort)] {
            try data.write(to: directory.appending(path: "\(port).json"))
        }
        let instance = Data(#"{"id":"active-instance","pid":23,"protocol":2}"#.utf8)
        let client = WorktreeFrontends(backendOrigin: backend, directory: directory) { url in
            if url.path == "/__pi-make/desktop-frontend", url.port == 5174 { return ready }
            if url.path == "/api/pi-chat/instance", [8788, 5174].contains(url.port) { return instance }
            throw URLError(.cannotConnectToHost)
        }
        let discovered = await client.discover()
        precondition(discovered.map(\.branch) == ["fix/composer-spacing"], "Stale and wrong-server registrations must not show up")
        let verified = try await client.verify("http://localhost:5174/", selected: discovered[0], managedID: "active-instance")
        precondition(verified == discovered[0], "Discovery and manual input must resolve to the same loopback frontend")
        await refuses { try await client.verify(verified.origin.absoluteString, selected: nil, managedID: "different-instance") }
        await refuses { try await client.verify("http://127.0.0.1:8788", selected: nil, managedID: "active-instance") }
        for url in ["http://127.0.0.1:5174/path", "http://example.test:5174", "http://127.0.0.1:5174/?x=1",
                    "http://user@localhost:5174", "http://localhost", "http://[::1]:5174"] {
            await refuses { try WorktreeFrontends.origin(url) }
        }

        let replacement = try record(port: 5174, branch: "fix/composer-spacing")
        let moved = WorktreeFrontends(backendOrigin: backend, directory: directory) { url in
            url.path == "/__pi-make/desktop-frontend" ? replacement : instance
        }
        let current = await moved.isCurrent(verified)
        precondition(!current, "A restarted frontend needs a new check before reconnecting")
        await refuses { try await moved.verify(verified.origin.absoluteString, selected: verified, managedID: "active-instance") }

        let incompatible = try record(port: 5174, branch: "fix/composer-spacing", protocolVersion: 3)
        let newer = WorktreeFrontends(backendOrigin: backend) { url in
            url.path == "/__pi-make/desktop-frontend" ? incompatible : instance
        }
        await refuses { try await newer.verify(verified.origin.absoluteString, selected: nil, managedID: "active-instance") }
        let differentBackend = Data(#"{"id":"different-instance","pid":53,"protocol":2}"#.utf8)
        let misrouted = WorktreeFrontends(backendOrigin: backend) { url in
            if url.path == "/__pi-make/desktop-frontend" { return ready }
            return url.port == 8788 ? instance : differentBackend
        }
        await refuses { try await misrouted.verify(verified.origin.absoluteString, selected: nil, managedID: "active-instance") }
    }

    private static func record(port: Int, branch: String, backendPort: Int = 8788, protocolVersion: Int = 2) throws -> Data {
        try JSONSerialization.data(withJSONObject: ["origin": "http://127.0.0.1:\(port)", "checkout": "/worktrees/\(branch)",
            "branch": branch, "backendPort": backendPort, "bridge": 1, "protocol": protocolVersion, "generation": UUID().uuidString])
    }

    private static func refuses<T: Sendable>(_ action: @Sendable () async throws -> T) async {
        do { _ = try await action(); preconditionFailure("Unexpectedly accepted a frontend") }
        catch { precondition(error is WorktreeFrontends.Failure) }
    }
}
