import ExpoModulesCore
import PDFKit
import UIKit

public final class WorkflowPdfPreviewModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WorkflowPdfPreview")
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
