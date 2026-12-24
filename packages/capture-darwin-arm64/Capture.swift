import AppKit
import AVFoundation
import CoreImage
import Metal
import ScreenCaptureKit

struct Failure: LocalizedError {
    var message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

func emit(_ value: [String: Any]) throws {
    let data = try JSONSerialization.data(withJSONObject: value)
    FileHandle.standardOutput.write(data + Data([10]))
}

func pixels() throws -> CIContext {
    guard let gpu = MTLCreateSystemDefaultDevice() else { throw Failure("Metal unavailable") }
    return CIContext(mtlDevice: gpu, options: [.cacheIntermediates: false])
}

// Private window selected by an unpredictable temporary title, never by z-order.
// The calibration slate is removed before the stream starts.
func calibrate(_ filter: SCContentFilter, width: Int, height: Int) async throws -> (CGRect, Int, Int) {
    let config = SCStreamConfiguration()
    let scale = CGFloat(filter.pointPixelScale)
    config.width = Int((filter.contentRect.width * scale).rounded())
    config.height = Int((filter.contentRect.height * scale).rounded())
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    let shot = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    let w = shot.width, h = shot.height
    var buf = [UInt8](repeating: 0, count: w*h*4)
    guard let ctx = CGContext(data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 4*w,
                              space: CGColorSpace(name: CGColorSpace.sRGB)!,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        throw Failure("No calibration bitmap")
    }
    ctx.draw(shot, in: CGRect(x: 0, y: 0, width: w, height: h))
    var x0=w, y0=h, x1=0, y1=0, count=0
    for i in 0..<(w*h) {
        let b = 4*i
        if buf[b] > 210 && buf[b+1] < 45 && buf[b+2] > 210 {
            x0=min(x0,i%w); x1=max(x1,i%w); y0=min(y0,i/w); y1=max(y1,i/w); count+=1
        }
    }
    let cw = x1-x0+1, ch = y1-y0+1
    guard count > 0, Double(count) > Double(cw*ch)*0.986,
          abs(CGFloat(cw) - CGFloat(width)*scale) <= 2,
          abs(CGFloat(ch) - CGFloat(height)*scale) <= 2 else {
        throw Failure("Viewport calibration failed. Window \(w)x\(h), viewport origin \(x0),\(y0) span \(cw)x\(ch), pixels \(count), expected \(width)x\(height) @\(scale).")
    }
    let center = ((y0+ch/2)*w+x0+cw/2)*4
    guard buf[center+1] > 180 && buf[center] < 80 else { throw Failure("Missing center calibration mark") }
    return (CGRect(x: CGFloat(x0)/scale, y: CGFloat(y0)/scale, width: CGFloat(cw)/scale, height: CGFloat(ch)/scale),
            cw-cw%2, ch-ch%2)
}

final class Sink: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let writer: AVAssetWriter
    let input: AVAssetWriterInput
    let queue = DispatchQueue(label: "walkthrough.capture", qos: .userInitiated)
    var first: CMTime?
    var frames = [Double]()
    var error: String?
    var idle = 0
    let expectedSize: CGSize
    init(url: URL, width: Int, height: Int) throws {
        expectedSize = CGSize(width: width, height: height)
        writer = try AVAssetWriter(url: url, fileType: .mov)
        input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.proRes4444,
            AVVideoWidthKey: width, AVVideoHeightKey: height,
            AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
              AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
              AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]])
        input.expectsMediaDataInRealTime = true
        guard writer.canAdd(input) else { throw Failure("ProRes writer unavailable") }
        writer.add(input)
        guard writer.startWriting() else { throw writer.error ?? Failure("Cannot write master") }
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async { self.fail(String(describing:error as NSError)) }
    }
    func fail(_ message: String) {
        guard error == nil else { return }
        error = message
        try? emit(["error":message])
    }
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard error == nil, type == .screen, sample.isValid,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let info = attachments.first, let value = info[.status] as? Int,
              let status = SCFrameStatus(rawValue: value) else { return }
        if status == .idle { idle+=1; return }
        if status == .started || status == .stopped { return }
        guard status == .complete, let buffer = sample.imageBuffer else { fail("Window unavailable"); return }
        guard CVPixelBufferGetWidth(buffer) == Int(expectedSize.width),
              CVPixelBufferGetHeight(buffer) == Int(expectedSize.height) else { fail("Window geometry changed"); return }
        let pts = sample.presentationTimeStamp
        if first == nil { first = pts; writer.startSession(atSourceTime: pts) }
        guard input.isReadyForMoreMediaData && input.append(sample) else {
            fail(writer.error?.localizedDescription ?? "ProRes queue full"); return
        }
        frames.append(CMTimeSubtract(pts,first!).seconds)
        if frames.count == 1 {
            let host = CMClockGetTime(CMClockGetHostTimeClock()).seconds
            try? emit(["start":Date().timeIntervalSince1970*1000 + (pts.seconds-host)*1000])
        }
    }
}

// Chromium publishes the temporary title and WindowServer refreshes its
// shareable window list asynchronously. Only a missing match may be retried.
func isolatedWindow(_ token: String) async throws -> (SCWindow, Int) {
    guard token.hasPrefix("WV-"), UUID(uuidString: String(token.dropFirst(3))) != nil else {
        throw Failure("Invalid calibration token")
    }
    let deadline = ContinuousClock.now + .seconds(3)
    var attempts = 0
    repeat {
        try Task.checkCancellation()
        attempts += 1
        let desktop = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        guard !desktop.displays.isEmpty else { throw Failure("Wake the screen to record a window.") }
        let matches = desktop.windows.filter { ($0.title ?? "").hasPrefix(token) }
        guard matches.count <= 1 else {
            throw Failure("Several windows match the demo title. Refusing ambiguous capture.")
        }
        if let window = matches.first { return (window, attempts) }
        if ContinuousClock.now >= deadline { break }
        try await Task.sleep(for: .milliseconds(125))
    } while ContinuousClock.now < deadline
    throw Failure("No visible demo window matched the temporary title after \(attempts) checks. Keep the isolated browser visible on an active display.")
}

func capture(_ a: [String]) async throws {
    guard a.count == 6, let width=Int(a[3]), let height=Int(a[4]), CGPreflightScreenCaptureAccess() else {
        throw Failure("Screen Recording permission required")
    }
    let (window, attempts) = try await isolatedWindow(a[2])
    let filter = SCContentFilter(desktopIndependentWindow: window)
    let (rect,w,h) = try await calibrate(filter, width: width, height: height)
    let cfg = SCStreamConfiguration()
    cfg.sourceRect = rect
    cfg.width = w; cfg.height = h
    cfg.minimumFrameInterval = .zero  // Let WindowServer deliver at its natural cadence.
    cfg.queueDepth=5; cfg.showsCursor=false; cfg.capturesAudio=false
    cfg.ignoreShadowsSingleWindow=true; cfg.pixelFormat=kCVPixelFormatType_32BGRA
    cfg.colorSpaceName = CGColorSpace.sRGB
    let root = URL(fileURLWithPath:a[5])
    let sink = try Sink(url:root.appending(path:"master.mov"),width:w,height:h)
    let stream = SCStream(filter:filter,configuration:cfg,delegate:sink)
    try stream.addStreamOutput(sink,type:.screen,sampleHandlerQueue:sink.queue)
    try emit(["ready":true,"width":w,"height":h,"window":window.windowID,"windowChecks":attempts,
              "left":rect.minX,"top":rect.minY])
    guard readLine() == "start" else { throw Failure("Cancelled before capture") }
    try await stream.startCapture()
    let finish = await Task.detached { readLine() }.value
    try await stream.stopCapture()
    sink.queue.sync { sink.input.markAsFinished() }
    await sink.writer.finishWriting()
    guard finish == "finish", sink.writer.status == .completed, !sink.frames.isEmpty, sink.error == nil else {
        throw Failure(sink.error ?? sink.writer.error?.localizedDescription ?? "Capture incomplete")
    }
    try JSONEncoder().encode(sink.frames).write(to:root.appending(path:"pts.json"), options:.atomic)
    try emit(["frames":sink.frames.count,"idle":sink.idle])
}

// A fixed number of in-flight buffers keeps PNG compression off the decoder thread.
// All writes must finish before the index is made available to TypeScript.
final class FrameWriter: @unchecked Sendable {
    let ctx: CIContext
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let queue = DispatchQueue(label: "walkthrough.frames", qos: .userInitiated, attributes: .concurrent)
    let slots = DispatchSemaphore(value: 4)
    let group = DispatchGroup()
    let lock = NSLock()
    var failure: Error?
    init() throws { ctx = try pixels() }
    func append(_ buffer: CVPixelBuffer, to url: URL) throws {
        slots.wait()
        if let error = lock.withLock({ failure }) { slots.signal(); throw error }
        let image = CIImage(cvPixelBuffer: buffer)
        queue.async(group: group) { [self] in
            defer { slots.signal() }
            do {
                try autoreleasepool {
                    try ctx.writePNGRepresentation(of:image,to:url,format:.RGBA8,colorSpace:space)
                }
            } catch { lock.withLock { failure = error } }
        }
    }
    func finish() throws {
        group.wait()
        if let error = lock.withLock({ failure }) { throw error }
    }
}

// Each decoded frame has a unique source ID. No time-based seeking or re-encoding to 4:2:0.
func decode(_ dir: URL) async throws {
    let asset = AVURLAsset(url:dir.appending(path:"master.mov"))
    guard let track = try await asset.loadTracks(withMediaType:.video).first else { throw Failure("Missing master track") }
    let reader = try AVAssetReader(asset:asset)
    let output = AVAssetReaderTrackOutput(track:track, outputSettings:[
        kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA])
    output.alwaysCopiesSampleData=false
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? Failure("Decode failed") }
    let writer = try FrameWriter()
    var n=0, lastIndex=0
    var previous: CVPixelBuffer?
    var ids=[Int]()
    func identical(_ prev: CVPixelBuffer?, _ curr: CVPixelBuffer) -> Bool {
        guard let prev else { return false }
        let rows=CVPixelBufferGetHeight(curr), rowSize=CVPixelBufferGetBytesPerRow(curr)
        guard rows == CVPixelBufferGetHeight(prev), rowSize == CVPixelBufferGetBytesPerRow(prev) else { return false }
        guard CVPixelBufferLockBaseAddress(prev,.readOnly) == kCVReturnSuccess else { return false }
        defer { CVPixelBufferUnlockBaseAddress(prev,.readOnly) }
        guard CVPixelBufferLockBaseAddress(curr,.readOnly) == kCVReturnSuccess else { return false }
        defer { CVPixelBufferUnlockBaseAddress(curr,.readOnly) }
        guard let a=CVPixelBufferGetBaseAddress(prev), let b=CVPixelBufferGetBaseAddress(curr) else { return false }
        return memcmp(a,b,rows*rowSize) == 0
    }
    let times = try JSONDecoder().decode([Double].self,from:Data(contentsOf:dir.appending(path:"pts.json")))
    while let sample = output.copyNextSampleBuffer() {
        try autoreleasepool {
            guard n < times.count, abs(times[n]-sample.presentationTimeStamp.seconds) < 0.004,
                  let pix=sample.imageBuffer else { throw Failure("Frame time mismatch at \(n)") }
            if !identical(previous,pix) {
                lastIndex=n
                try writer.append(pix, to:dir.appending(path:"private/\(n).png"))
            }
            previous=pix
            ids.append(lastIndex)
        }
        n+=1
    }
    try writer.finish()
    guard reader.status == .completed && times.count == n else { throw Failure("Incomplete source frame index") }
    try JSONEncoder().encode(ids).write(to:dir.appending(path:"frame-files.json"),options:.atomic)
    try emit(["decoded":n,"unique":Set(ids).count])
}

@main struct Main {
    static func main() async {
        let a=CommandLine.arguments
        do {
            switch a.dropFirst().first {
            case "status":
                let permission = CGPreflightScreenCaptureAccess()
                var displays=0
                if permission, let shareable = try? await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true) {
                    displays=shareable.displays.count
                }
                try emit(["permission":permission,"metal":MTLCreateSystemDefaultDevice() != nil,"displays":displays])
            case "authorize": try emit(["permission":CGRequestScreenCaptureAccess()])
            case "record":
                NSApplication.shared.setActivationPolicy(.prohibited)
                try await capture(a)
            case "decode" where a.count == 3: try await decode(URL(fileURLWithPath:a[2]))
            default: throw Failure("Expected status, authorize, record or decode")
            }
        } catch {
            try? emit(["error":String(describing:error as NSError)])
            exit(1)
        }
    }
}
