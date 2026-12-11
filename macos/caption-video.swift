// Burn a title and timed captions into a screen recording, using only macOS frameworks.
// usage: swift macos/caption-video.swift <in.raw.mp4> <captions.json> <out.mp4> [width=540]
// Prints "caption shift <seconds>": how far the captions were moved to match the video (make-gif.swift needs it).
// captions.json: { "title": "...", "captions": [{ "start": 1.2, "end": 2.9, "text": "..." }] }
import AVFoundation
import AppKit
import QuartzCore

struct Caption: Decodable { let start: Double; let end: Double; let text: String }
struct Captions: Decodable { let title: String; let captions: [Caption] }

let args = CommandLine.arguments
guard args.count >= 4 else { print("usage: swift caption-video.swift <in.mp4> <captions.json> <out.mp4> [width]"); exit(2) }
let input = URL(fileURLWithPath: args[1])
let spec = try JSONDecoder().decode(Captions.self, from: Data(contentsOf: URL(fileURLWithPath: args[2])))
let output = URL(fileURLWithPath: args[3])
let width = CGFloat(Double(args.count > 4 ? args[4] : "540")!)
try? FileManager.default.removeItem(at: output)

let asset = AVURLAsset(url: input)
let track = asset.tracks(withMediaType: .video)[0]
let natural = track.naturalSize.applying(track.preferredTransform)
let source = CGSize(width: abs(natural.width), height: abs(natural.height))
let scale = width / source.width
let size = CGSize(width: width, height: (source.height * scale).rounded())
let duration = asset.duration

// The video plus a caption band below it, so captions never cover the page.
let band: CGFloat = 150
let canvas = CGSize(width: size.width, height: size.height + band)

let composition = AVMutableVideoComposition()
composition.renderSize = canvas
composition.frameDuration = CMTime(value: 1, timescale: 30)
let instruction = AVMutableVideoCompositionInstruction()
instruction.timeRange = CMTimeRange(start: .zero, duration: duration)
let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: track)
layer.setTransform(track.preferredTransform.concatenating(CGAffineTransform(scaleX: scale, y: scale)), at: .zero)
instruction.layerInstructions = [layer]
composition.instructions = [instruction]

// Core Animation layers: origin is bottom-left.
let parent = CALayer(); parent.frame = CGRect(origin: .zero, size: canvas)
parent.backgroundColor = NSColor.black.cgColor
let video = CALayer(); video.frame = CGRect(x: 0, y: band, width: size.width, height: size.height)
parent.addSublayer(video)

// CATextLayer does not render in an offline export, so draw the text into a bitmap and use it as layer contents.
func textLayer(_ text: String, frame: CGRect, size: CGFloat, weight: NSFont.Weight, color: NSColor) -> CALayer {
  let scale: CGFloat = 2
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(frame.width * scale), pixelsHigh: Int(frame.height * scale),
                             bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                             colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  rep.size = frame.size
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  let style = NSMutableParagraphStyle(); style.alignment = .center; style.lineBreakMode = .byWordWrapping
  let s = NSAttributedString(string: text, attributes: [
    .font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .paragraphStyle: style,
  ])
  let h = min(frame.height, s.boundingRect(with: frame.size, options: [.usesLineFragmentOrigin]).height)
  s.draw(with: CGRect(x: 0, y: (frame.height - h) / 2, width: frame.width, height: h), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine])
  NSGraphicsContext.restoreGraphicsState()
  let t = CALayer()
  t.frame = frame
  t.contents = rep.cgImage
  return t
}

// Line captions up with the screen. Recorders write a frame only when the screen changes, and the recording does not
// start exactly when the caption clock does. Each "next" moves the focus box, which starts a burst of frames after a
// still moment. The delay from a caption's start to the next burst is nearly constant, so use its median.
func frameTimes() throws -> [Double] {
  let reader = try AVAssetReader(asset: asset)
  let out = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
  reader.add(out); reader.startReading()
  var times: [Double] = []
  while let b = out.copyNextSampleBuffer() { if CMSampleBufferGetNumSamples(b) > 0 { times.append(CMSampleBufferGetPresentationTimeStamp(b).seconds) } }
  return times.sorted()
}
let frames = try frameTimes()
let bursts = zip(frames.dropFirst(), frames).filter { $0 - $1 > 0.3 }.map(\.0)
let delays = spec.captions.dropFirst().compactMap { c in bursts.first { $0 >= c.start }.map { $0 - c.start } }.sorted()
// Some recorders (iOS simctl) write frames continuously: no still moments, and the video clock is the real clock.
let measurable = delays.count * 10 >= (spec.captions.count - 1) * 6
let shift = measurable ? -delays[delays.count / 2] : 0
print(String(format: "caption shift %.2f s (from %d of %d steps)", shift, delays.count, spec.captions.count - 1))

let pad: CGFloat = 14
parent.addSublayer(textLayer(spec.title, frame: CGRect(x: pad, y: band - 40, width: canvas.width - 2 * pad, height: 30),
                             size: 17, weight: .bold, color: .systemYellow))
for c in spec.captions {
  let t = textLayer("Says: " + c.text, frame: CGRect(x: pad, y: 8, width: canvas.width - 2 * pad, height: band - 52),
                    size: 16, weight: .regular, color: .white)
  t.opacity = 0
  let show = CABasicAnimation(keyPath: "opacity")
  show.fromValue = 1; show.toValue = 1
  let start = max(0, c.start - shift), end = c.end - shift
  if end <= 0 { continue }
  show.beginTime = AVCoreAnimationBeginTimeAtZero + start
  show.duration = max(0.1, end - start)
  show.isRemovedOnCompletion = false
  t.add(show, forKey: "show")
  parent.addSublayer(t)
}
composition.animationTool = AVVideoCompositionCoreAnimationTool(postProcessingAsVideoLayer: video, in: parent)

guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else { fatalError("no export session") }
export.videoComposition = composition
export.outputURL = output
export.outputFileType = .mp4
let done = DispatchSemaphore(value: 0)
export.exportAsynchronously { done.signal() }
done.wait()
if export.status != .completed { print("export failed: \(String(describing: export.error))"); exit(1) }
let bytes = (try FileManager.default.attributesOfItem(atPath: output.path)[.size] as? Int) ?? 0
print("wrote \(output.path) (\(Int(canvas.width))x\(Int(canvas.height)), \(bytes / 1024) KB)")
