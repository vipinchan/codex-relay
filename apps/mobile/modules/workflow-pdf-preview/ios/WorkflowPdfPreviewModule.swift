import ExpoModulesCore
import PDFKit
import UIKit

public final class WorkflowPdfPreviewModule: Module {
  #if targetEnvironment(macCatalyst)
  private var exportDelegate: VerifiedFileExportDelegate?
  #endif
  public func definition() -> ModuleDefinition {
    Name("WorkflowPdfPreview")
    #if targetEnvironment(macCatalyst)
    AsyncFunction("exportVerifiedFile") { (uri: String, promise: Promise) in
      guard self.exportDelegate == nil else {
        promise.reject("ERR_FILE_EXPORT", "A save dialog is already open.")
        return
      }
      guard let url = URL(string: uri), url.isFileURL,
            let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
        promise.reject("ERR_FILE_EXPORT", "Invalid verified file URL.")
        return
      }
      let root = cache.appendingPathComponent("message-files", isDirectory: true)
        .resolvingSymlinksInPath().standardizedFileURL.path
      let file = url.resolvingSymlinksInPath().standardizedFileURL
      var isDirectory: ObjCBool = false
      guard file.path.hasPrefix(root + "/"), FileManager.default.fileExists(atPath: file.path, isDirectory: &isDirectory),
            !isDirectory.boolValue, let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("ERR_FILE_EXPORT", "Verified file or save window unavailable.")
        return
      }
      let delegate = VerifiedFileExportDelegate(promise: promise) { [weak self] in
        self?.exportDelegate = nil
      }
      self.exportDelegate = delegate
      let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
      picker.delegate = delegate
      picker.presentationController?.delegate = delegate
      picker.shouldShowFileExtensions = true
      presenter.present(picker, animated: true)
    }.runOnQueue(.main)
    #endif
    View(WorkflowPdfPreviewView.self) {
      Events("onLoad", "onError")
      Prop("uri") { (view: WorkflowPdfPreviewView, uri: String) in
        view.loadSnapshot(uri)
      }
    }
  }
}

public final class WorkflowPdfPreviewView: ExpoView {
  private let pdfView = PDFView()
  private var loadedUri: String?
  let onLoad = EventDispatcher()
  let onError = EventDispatcher()

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    pdfView.autoScales = true
    pdfView.displayMode = .singlePageContinuous
    pdfView.displayDirection = .vertical
    pdfView.backgroundColor = .secondarySystemBackground
    addSubview(pdfView)
    pdfView.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      pdfView.leadingAnchor.constraint(equalTo: leadingAnchor),
      pdfView.trailingAnchor.constraint(equalTo: trailingAnchor),
      pdfView.topAnchor.constraint(equalTo: topAnchor),
      pdfView.bottomAnchor.constraint(equalTo: bottomAnchor)
    ])
  }

  func loadSnapshot(_ uri: String) {
    guard loadedUri != uri else { return }
    loadedUri = uri
    pdfView.document = nil
    guard let url = URL(string: uri), url.isFileURL,
          let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
      onError(["message": "Invalid snapshot URL"])
      return
    }
    let verifiedRoot = cache.appendingPathComponent("message-files", isDirectory: true)
      .resolvingSymlinksInPath().standardizedFileURL.path
    let file = url.resolvingSymlinksInPath().standardizedFileURL
    guard file.path.hasPrefix(verifiedRoot + "/"),
          file.pathExtension.lowercased() == "pdf",
          let document = PDFDocument(url: file), document.pageCount > 0, !document.isLocked else {
      onError(["message": "PDF unavailable or locked"])
      return
    }
    pdfView.document = document
    pdfView.autoScales = true
    onLoad(["pageCount": document.pageCount])
  }
}

#if targetEnvironment(macCatalyst)
private final class VerifiedFileExportDelegate: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private let promise: Promise
  private let onFinish: () -> Void
  private var finished = false

  init(promise: Promise, onFinish: @escaping () -> Void) {
    self.promise = promise
    self.onFinish = onFinish
  }

  private func complete(_ saved: Bool) {
    guard !finished else { return }
    finished = true
    promise.resolve(saved)
    onFinish()
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    complete(!urls.isEmpty)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    complete(false)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    complete(false)
  }
}
#endif
