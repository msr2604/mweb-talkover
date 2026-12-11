// Make a small GIF from a captioned video: the page before the first move, then one frame per step,
// taken just before the next move. Good for READMEs and bug reports.
// usage: swift macos/make-gif.swift <captioned.mp4> <captions.json> <out.gif> [width=270] [fromStep=1] [toStep=last]
// captions.json: { "shift": -1.1, "captions": [{ "start": 1.2, "end": 2.9, ... }] }   (shift is written by "talkover record")
import AVFoundation
import AppKit
import ImageIO
import UniformTypeIdentifiers

struct Caption: Decodable { let start: Double; let end: Double }
struct Captions: Decodable { let shift: Double?; let captions: [Caption] }

let args = CommandLine.arguments
guard args.count >= 4 else { print("usage: swift make-gif.swift <captioned.mp4> <captions.json> <out.gif> [width] [fromStep] [toStep]"); exit(2) }
let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
let spec = try JSONDecoder().decode(Captions.self, from: Data(contentsOf: URL(fileURLWithPath: args[2])))
let output = URL(fileURLWithPath: args[3])
let width = CGFloat(Double(args.count > 4 ? args[4] : "270")!)
let from = max(1, Int(args.count > 5 ? args[5] : "1")!)
let to = min(spec.captions.count, Int(args.count > 6 ? args[6] : "\(spec.captions.count)")!)
guard from <= to else { print("no steps \(from)-\(to) (the video has \(spec.captions.count))"); exit(2) }

let duration = asset.duration.seconds
let size = asset.tracks(withMediaType: .video)[0].naturalSize
let shift = spec.shift ?? 0
// When each caption is on screen, in video time (the same rule as caption-video.swift).
let shown = spec.captions.map { (start: max(0, $0.start - shift), end: min(duration, $0.end - shift)) }

var stills: [(time: Double, hold: Double)] = []
// A whole walk starts with the page before the first move; a part starts with the step before it, as context.
if from == 1 { stills.append((min(0.2, duration / 2), 1.0)) }
for step in shown[(from - 1)..<to] where step.end > 0 {
  stills.append((max(step.start, step.end - 0.12), min(2.5, max(1.2, step.end - step.start))))
}
if from > 1 || to < shown.count { stills[stills.count - 1].hold = 2.5 } // pause before a part loops

let gen = AVAssetImageGenerator(asset: asset)
gen.requestedTimeToleranceBefore = .zero; gen.requestedTimeToleranceAfter = .zero
gen.maximumSize = CGSize(width: width, height: width * size.height / size.width)
guard let gif = CGImageDestinationCreateWithURL(output as CFURL, UTType.gif.identifier as CFString, stills.count, nil) else { print("cannot write \(output.path)"); exit(1) }
CGImageDestinationSetProperties(gif, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
for still in stills {
  let image = try gen.copyCGImage(at: CMTime(seconds: still.time, preferredTimescale: 600), actualTime: nil)
  CGImageDestinationAddImage(gif, image, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: still.hold]] as CFDictionary)
}
guard CGImageDestinationFinalize(gif) else { print("could not write \(output.path)"); exit(1) }
let bytes = (try FileManager.default.attributesOfItem(atPath: output.path)[.size] as? Int) ?? 0
print("wrote \(output.path) (\(stills.count) frames, \(bytes / 1024) KB)")
