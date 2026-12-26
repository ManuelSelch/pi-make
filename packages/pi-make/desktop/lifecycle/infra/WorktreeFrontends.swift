import Foundation

struct WorktreeFrontend: Decodable, Equatable, Sendable {
    let origin: URL
    let checkout: String
    let branch: String?
    let generation: UUID
    let backendPort: Int
    let protocolVersion: Int
    let bridge: Int

    enum CodingKeys: String, CodingKey {
        case origin, checkout, branch, generation, backendPort, bridge
        case protocolVersion = "protocol"
    }
}

struct WorktreeFrontends: Sendable {
    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ message: String) { errorDescription = message }
    }

    private struct Backend: Decodable, Equatable { let id: String?; let pid: Int; let `protocol`: Int? }
    private static let endpoint = "__pi-make/desktop-frontend"
    private static let bridgeVersion = 1
    let backendOrigin: URL
    let directory: URL
    let load: @Sendable (URL) async throws -> Data

    init(backendOrigin: URL, directory: URL = FileManager.default.homeDirectoryForCurrentUser
        .appending(path: "Library/Application Support/Pi Chat Desktop/worktree-frontends"),
        load: (@Sendable (URL) async throws -> Data)? = nil) {
        self.backendOrigin = backendOrigin
        self.directory = directory
        if let load { self.load = load; return }
        let options = URLSessionConfiguration.ephemeral
        options.timeoutIntervalForRequest = 0.8
        options.timeoutIntervalForResource = 1.5
        options.connectionProxyDictionary = [:]
        let session = URLSession(configuration: options, delegate: WorktreeNoRedirect(), delegateQueue: nil)
        self.load = { url in
            let (bytes, response) = try await session.bytes(from: url)
            guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                  http.mimeType == "application/json" else { throw Failure("The frontend did not return Pi Make metadata.") }
            var data = Data()
            for try await byte in bytes {
                guard data.count < 8192 else { throw Failure("The frontend returned invalid metadata.") }
                data.append(byte)
            }
            return data
        }
    }

    static func origin(_ input: String) throws -> URL {
        guard let parts = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              parts.scheme == "http", parts.host == "127.0.0.1" || parts.host == "localhost",
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.percentEncodedPath.isEmpty || parts.percentEncodedPath == "/",
              let port = parts.port, (1...65535).contains(port),
              let result = URL(string: "http://127.0.0.1:\(port)") else {
            throw Failure("Enter the local HTTP URL printed by Vite, without a path.")
        }
        return result
    }

    func discover() async -> [WorktreeFrontend] {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory,
            includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey], options: .skipsHiddenFiles)) ?? []
        let records = files.sorted { $0.lastPathComponent < $1.lastPathComponent }.compactMap { file -> WorktreeFrontend? in
            guard file.pathExtension == "json",
                  let properties = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
                  properties.isRegularFile == true, let size = properties.fileSize, size <= 8192,
                  let data = try? Data(contentsOf: file), let record = try? JSONDecoder().decode(WorktreeFrontend.self, from: data),
                  let port = record.origin.port, file.lastPathComponent == "\(port).json",
                  record.backendPort == backendOrigin.port else { return nil }
            return record
        }
        return await withTaskGroup(of: WorktreeFrontend?.self) { group in
            for record in records.prefix(32) {
                group.addTask { await isCurrent(record) ? record : nil }
            }
            var ready: [WorktreeFrontend] = []
            for await record in group { if let record { ready.append(record) } }
            return ready.sorted { (($0.branch ?? $0.checkout), $0.origin.absoluteString) < (($1.branch ?? $1.checkout), $1.origin.absoluteString) }
        }
    }

    func verify(_ input: String, selected: WorktreeFrontend?, managedID: String) async throws -> WorktreeFrontend {
        let origin = try Self.origin(input)
        let frontend = try await metadata(at: origin)
        if let selected, frontend != selected { throw Failure("The worktree frontend changed. Reopen the picker to select it again.") }
        async let local = backend(at: backendOrigin)
        async let proxied = backend(at: origin)
        let (actual, forwarded) = try await (local, proxied)
        guard actual.id == managedID, actual.pid > 0, actual == forwarded else {
            throw Failure("This frontend does not connect to the running desktop server.")
        }
        guard actual.protocol == frontend.protocolVersion else {
            throw Failure("This frontend is incompatible with the running Pi Make server. Rebuild & Restart if the server is out of date.")
        }
        return frontend
    }

    func isCurrent(_ frontend: WorktreeFrontend) async -> Bool {
        (try? await metadata(at: frontend.origin)) == frontend
    }

    private func metadata(at origin: URL) async throws -> WorktreeFrontend {
        guard (try? Self.origin(origin.absoluteString)) == origin, origin.port != backendOrigin.port else {
            throw Failure("Choose a worktree Vite frontend, not the desktop server.")
        }
        guard let data = try? await load(origin.appending(path: Self.endpoint)),
              let frontend = try? JSONDecoder().decode(WorktreeFrontend.self, from: data), frontend.origin == origin,
              frontend.checkout.hasPrefix("/"), !frontend.checkout.utf8.contains(0) else {
            throw Failure("Could not find a Pi Make worktree frontend at this URL.")
        }
        guard frontend.bridge == Self.bridgeVersion else { throw Failure("This frontend is incompatible with this desktop app.") }
        guard frontend.backendPort == backendOrigin.port else { throw Failure("This frontend targets a different desktop server port.") }
        return frontend
    }

    private func backend(at origin: URL) async throws -> Backend {
        do { return try JSONDecoder().decode(Backend.self, from: await load(origin.appending(path: "api/pi-chat/instance"))) }
        catch { throw Failure("Could not verify the connection to the running desktop server.") }
    }
}

private final class WorktreeNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? { nil }
}
