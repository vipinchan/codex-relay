Pod::Spec.new do |s|
  s.name = 'WorkflowPdfPreview'
  s.version = '1.0.0'
  s.summary = 'Read-only PDFKit workflow artifact viewer'
  s.description = 'Native PDF rendering for verified local snapshots'
  s.license = { :type => 'Apache-2.0' }
  s.author = 'Codex Relay'
  s.homepage = 'https://github.com/vipinchan/codex-relay'
  s.source = { :git => 'https://github.com/vipinchan/codex-relay.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'PDFKit'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
