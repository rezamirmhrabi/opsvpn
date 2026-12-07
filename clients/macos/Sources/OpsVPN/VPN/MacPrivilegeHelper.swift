import Foundation

enum MacPrivilegeError: LocalizedError {
    case binaryNotFound(String, String)
    case commandFailed(String)

    var errorDescription: String? {
        switch self {
        case .binaryNotFound(let tool, let hint):
            return "\(tool) is not installed on this Mac. Install it with: \(hint)"
        case .commandFailed(let msg):
            return msg
        }
    }
}

enum MacPrivilegeHelper {
    static var searchPaths: [String] {
        var dirs: [String] = []
        if let resPath = Bundle.main.resourcePath {
            dirs.append("\(resPath)/Drivers")
        }
        dirs.append(contentsOf: [
            "/Library/Application Support/OpsVPN/bin",
            "/opt/homebrew/bin",
            "/opt/homebrew/sbin",
            "/usr/local/bin",
            "/usr/local/sbin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin"
        ])
        return dirs
    }

    static func resolveBinary(_ name: String) -> String? {
        let fm = FileManager.default
        for dir in searchPaths {
            let full = "\(dir)/\(name)"
            if fm.isExecutableFile(atPath: full) {
                return full
            }
        }
        return nil
    }

    static func shellQuote(_ value: String) -> String {
        "'" + value.replacingOccurrences(of: "'", with: "'\"'\"'") + "'"
    }

    /// Runs an unprivileged command synchronously and returns stdout.
    @discardableResult
    static func runLocal(_ launchPath: String, args: [String]) throws -> String {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: launchPath)
        proc.arguments = args
        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe
        try proc.run()
        proc.waitUntilExit()
        let out = String(data: outPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        let err = String(data: errPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        if proc.terminationStatus != 0 {
            throw MacPrivilegeError.commandFailed(err.isEmpty ? out : err)
        }
        return out
    }

    /// Runs a privileged root script on macOS (tries passwordless sudo first, then macOS Admin TouchID/password prompt).
    @discardableResult
    static func runElevated(_ bashScript: String) throws -> String {
        let bundled = Bundle.main.resourcePath.map { "\($0)/Drivers:" } ?? ""
        let pathPrefix = "export PATH=\"\(bundled)/Library/Application Support/OpsVPN/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/local/sbin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH\"; "
        let fullScript = pathPrefix + bashScript

        // Try passwordless sudo if user installed optional helper rule
        let sudoProc = Process()
        sudoProc.executableURL = URL(fileURLWithPath: "/usr/bin/sudo")
        sudoProc.arguments = ["-n", "/bin/bash", "-c", fullScript]
        let sudoOut = Pipe()
        let sudoErr = Pipe()
        sudoProc.standardOutput = sudoOut
        sudoProc.standardError = sudoErr
        if (try? sudoProc.run()) != nil {
            sudoProc.waitUntilExit()
            if sudoProc.terminationStatus == 0 {
                return String(data: sudoOut.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            }
        }

        // Fall back to macOS native Authorization dialog (supports Touch ID on Mac)
        let escapedForAppleScript = fullScript
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
        let appleScript = "do shell script \"\(escapedForAppleScript)\" with administrator privileges"

        let osa = Process()
        osa.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        osa.arguments = ["-e", appleScript]
        let outPipe = Pipe()
        let errPipe = Pipe()
        osa.standardOutput = outPipe
        osa.standardError = errPipe
        try osa.run()
        osa.waitUntilExit()
        let out = String(data: outPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        let err = String(data: errPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        if osa.terminationStatus != 0 {
            throw MacPrivilegeError.commandFailed(err.isEmpty ? "Authorization failed" : err)
        }
        return out
    }

    // ------------------------------------------------------------------
    // Privileged helper: installed by the pkg with a passwordless sudo rule,
    // so connecting does not ask for the admin password every time.
    static let helperPath = "/Library/PrivilegedHelperTools/com.opsvpn.helper"
    static let helperBinDir = "/Library/Application Support/OpsVPN/bin"

    private static var helperChecked: Bool?

    /// true when the helper is installed and sudo lets us run it without a password.
    static var helperAvailable: Bool {
        if let cached = helperChecked { return cached }
        guard FileManager.default.isExecutableFile(atPath: helperPath) else {
            helperChecked = false
            return false
        }
        let ok = (try? runHelper(["status"]))?.contains("ok") ?? false
        helperChecked = ok
        return ok
    }

    /// The helper can run this tool (it only uses the root-owned bin folder).
    static func helperHasTool(_ name: String) -> Bool {
        helperAvailable && FileManager.default.isExecutableFile(atPath: "\(helperBinDir)/\(name)")
    }

    /// Runs `sudo -n helper <args>` and feeds `stdin`; throws with the helper's error text.
    @discardableResult
    static func runHelper(_ args: [String], stdin: String? = nil) throws -> String {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/sudo")
        proc.arguments = ["-n", helperPath] + args
        let outPipe = Pipe()
        let errPipe = Pipe()
        let inPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe
        proc.standardInput = inPipe
        try proc.run()
        if let stdin {
            inPipe.fileHandleForWriting.write(stdin.data(using: .utf8) ?? Data())
        }
        try? inPipe.fileHandleForWriting.close()
        let outData = outPipe.fileHandleForReading.readDataToEndOfFile()
        let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()
        let out = String(data: outData, encoding: .utf8) ?? ""
        let err = String(data: errData, encoding: .utf8) ?? ""
        if proc.terminationStatus != 0 {
            let msg = err.trimmingCharacters(in: .whitespacesAndNewlines)
            throw MacPrivilegeError.commandFailed(msg.isEmpty ? "OpsVPN helper failed" : msg)
        }
        return out
    }

    static func toolStatusSummary() -> [(name: String, available: Bool, hint: String)] {
        func ready(_ tool: String) -> Bool { helperHasTool(tool) || resolveBinary(tool) != nil }
        let reinstall = "Reinstall OpsVPN (the installer includes it)"
        return [
            ("Passwordless connect (helper)", helperAvailable, reinstall),
            ("WireGuard", ready("wg-quick"), reinstall),
            ("IKEv2 (macOS Native)", true, "Built into macOS"),
            ("OpenVPN", ready("openvpn"), reinstall),
            ("Cisco AnyConnect (openconnect)", ready("openconnect"), reinstall)
        ]
    }
}

enum PfKillSwitch {
    private static let anchorPath = "/etc/pf.anchors/com.opsvpn"

    static func enableScript(vpnServerHost: String) -> String {
        """
        SERVER_IP=$(dig +short \(MacPrivilegeHelper.shellQuote(vpnServerHost)) | head -n 1 || echo "")
        cat > \(anchorPath) <<'PFEOF'
        set skip on lo0
        pass out quick on lo0 all
        pass out quick proto udp from any to any port { 500, 4500, 51820, 1194, 443 }
        pass out quick proto tcp from any to any port { 443, 8443, 9444 }
        pass out quick from any to { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 }
        pass out quick on utun0 all
        pass out quick on utun1 all
        pass out quick on utun2 all
        pass out quick on utun3 all
        pass out quick on utun4 all
        pass out quick on utun5 all
        pass out quick on utun6 all
        pass out quick on ipsec0 all
        block drop out all
        PFEOF
        pfctl -a com.opsvpn -f \(anchorPath) >/dev/null 2>&1 || true
        pfctl -e >/dev/null 2>&1 || true
        """
    }

    static func disableScript() -> String {
        """
        pfctl -a com.opsvpn -F all >/dev/null 2>&1 || true
        rm -f \(anchorPath)
        """
    }
}
