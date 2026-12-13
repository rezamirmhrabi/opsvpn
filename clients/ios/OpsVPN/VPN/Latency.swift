import Foundation
import Network

/// TCP connect time to each node's API port: a cheap, permission-free latency estimate.
enum Latency {
    static func measure(_ servers: [ServerNode]) async -> [String: Int] {
        await withTaskGroup(of: (String, Int).self) { group in
            for s in servers {
                group.addTask { (s.id, await probe(host: s.host)) }
            }
            var out: [String: Int] = [:]
            for await (id, ms) in group { out[id] = ms }
            return out
        }
    }

    /// Milliseconds, or -1 when the node did not answer within 2.5 s.
    static func probe(host: String) async -> Int {
        guard !host.isEmpty, let port = NWEndpoint.Port(rawValue: Config.nodePort) else { return -1 }
        let conn = NWConnection(host: NWEndpoint.Host(host), port: port, using: .tcp)
        let start = DispatchTime.now()
        return await withCheckedContinuation { cont in
            let done = OnceFlag()
            let finish: (Int) -> Void = { ms in
                guard done.set() else { return }
                conn.cancel()
                cont.resume(returning: ms)
            }
            conn.stateUpdateHandler = { state in
                switch state {
                case .ready: finish(Int((DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds) / 1_000_000))
                case .failed, .cancelled: finish(-1)
                case .waiting: finish(-1)
                default: break
                }
            }
            conn.start(queue: .global(qos: .utility))
            DispatchQueue.global().asyncAfter(deadline: .now() + 2.5) { finish(-1) }
        }
    }
}

/// A thread-safe "only the first caller wins" flag.
private final class OnceFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false
    func set() -> Bool {
        lock.lock(); defer { lock.unlock() }
        if done { return false }
        done = true
        return true
    }
}
