# The iOS half of @pintiv/capacitor for CocoaPods projects (Capacitor 7's default). pintiv's iOS SDK is a
# Swift package, which a pod can't depend on, so this pod builds the SDK from its sources, shipped in the
# npm package (ios/PintivSDK: the pintiv-ios release Package.swift names, its version in ios/PintivSDK/VERSION), together with the plugin, as one
# module: nothing comes from CocoaPods trunk. Package.swift beside this file is the same half for Swift
# Package Manager projects.
require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "PintivCapacitor"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = "pintiv"
  # pintiv's iOS SDK's own minimum. CocoaPods takes 15.1 as it is: the app's Podfile says
  # `platform :ios, '15.1'` (or later), and so does the App target's iOS Deployment Target.
  s.platforms    = { :ios => "15.1" }
  s.source       = { :git => "https://github.com/pintiv-sdk/pintiv-capacitor.git", :tag => s.version.to_s }
  s.source_files = "ios/Sources/**/*.swift", "ios/PintivSDK/**/*.{swift,h,m}"
  s.public_header_files = "ios/PintivSDK/FeedbackCoreObjC/include/*.h"
  # The SDK's privacy manifest, as its Swift package declares it.
  s.resource_bundles = { "PintivCapacitorPrivacy" => ["ios/PintivSDK/FeedbackNetwork/PrivacyInfo.xcprivacy"] }
  s.swift_version = "5.9"
  # The SDK's `package` declarations need a package name; one module holds them all here.
  s.pod_target_xcconfig = { "OTHER_SWIFT_FLAGS" => "$(inherited) -package-name PintivCapacitor" }
  s.frameworks   = "UIKit"
  s.dependency "Capacitor"

  unless File.directory?(File.join(__dir__, "ios", "PintivSDK"))
    raise "@pintiv/capacitor: ios/PintivSDK (pintiv's iOS SDK sources) is missing from the package. " \
          "Reinstall the package (npm ci) and run npx cap sync ios again."
  end
end
