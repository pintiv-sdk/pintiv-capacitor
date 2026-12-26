// swift-tools-version:5.9
// The iOS half of @pintiv/capacitor, for Capacitor's Swift Package Manager projects (`npx cap add ios
// --packagemanager SPM`, the default from Capacitor 8). PintivCapacitor.podspec is the same half for
// CocoaPods projects.
import Foundation
import PackageDescription

// pintiv's iOS SDK: 0.9.1, up to the next minor version (0.9.0 was the first release with `holdsPrompts`; the
// wrappers' content hook came in 0.7.0).
// PINTIV_IOS_SDK_PATH (a local checkout of the SDK's package) is for pintiv's own sample and checks only.
let localSDK = Context.environment["PINTIV_IOS_SDK_PATH"].flatMap { $0.isEmpty ? nil : $0 }
let sdkPackage: Package.Dependency = localSDK.map { .package(path: $0) }
    ?? .package(url: "https://github.com/pintiv-sdk/pintiv-ios", .upToNextMinor(from: "0.9.1"))
let sdkIdentity = localSDK.map { URL(fileURLWithPath: $0).lastPathComponent.lowercased() } ?? "pintiv-ios"

// The plugin's own unit tests, in the monorepo only (the npm package ships ios/Sources alone).
let testsPath = "ios/Tests/PintivCapacitorPluginTests"
let hasTests = FileManager.default.fileExists(atPath: Context.packageDirectory + "/" + testsPath)

let package = Package(
    name: "PintivCapacitor",
    platforms: [
        .iOS("15.1"),
    ],
    products: [
        .library(name: "PintivCapacitor", targets: ["PintivCapacitorPlugin"]),
    ],
    dependencies: [
        // Capacitor 7, 8 and 9.
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", "7.0.0"..<"10.0.0"),
        sdkPackage,
    ],
    targets: [
        .target(
            name: "PintivCapacitorPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "Pintiv", package: sdkIdentity),
            ],
            path: "ios/Sources/PintivCapacitorPlugin"
        ),
    ] + (hasTests ? [
        .testTarget(
            name: "PintivCapacitorPluginTests",
            dependencies: ["PintivCapacitorPlugin"],
            path: testsPath
        ),
    ] : [])
)
