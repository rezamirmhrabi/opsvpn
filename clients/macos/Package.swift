// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "OpsVPN",
    platforms: [
        .macOS(.v13)
    ],
    products: [
        .executable(name: "OpsVPN", targets: ["OpsVPN"])
    ],
    targets: [
        .executableTarget(
            name: "OpsVPN",
            path: "Sources/OpsVPN"
        )
    ]
)
