// Turn a record-demo.mjs folder into a captioned GIF, using only macOS frameworks.
// usage: swift scripts/make-gif.swift <framesDir> <out.gif> [width=320] [cropTop=0..1] [cropBottom=0..1]
import AppKit
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: swift make-gif.swift <framesDir> <out.gif> [width] [cropTop] [cropBottom]"); exit(2) }
let dir = URL(fileURLWithPath: args[1])
let out = URL(fileURLWithPath: args[2])
let width = CGFloat(Double(args.count > 3 ? args[3] : "320")!)
let cropTop = CGFloat(Double(args.count > 4 ? args[4] : "0")!)       // share of the screenshot to cut from the top
let cropBottom = CGFloat(Double(args.count > 5 ? args[5] : "0")!)    // ... and from the bottom

struct Frame: Decodable { let file: String; let label: String; let said: String }
struct Demo: Decodable { let title: String; let frames: [Frame] }
let demo = try JSONDecoder().decode(Demo.self, from: Data(contentsOf: dir.appendingPathComponent("frames.json")))

let captionHeight: CGFloat = 116
let titleHeight: CGFloat = 26
let gif = CGImageDestinationCreateWithURL(out as CFURL, UTType.gif.identifier as CFString, demo.frames.count, nil)!
CGImageDestinationSetProperties(gif, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)

func draw(_ text: String, in rect: CGRect, size: CGFloat, weight: NSFont.Weight, color: NSColor) {
    let style = NSMutableParagraphStyle(); style.alignment = .center; style.lineBreakMode = .byWordWrapping
    (text as NSString).draw(with: rect, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: [
        .font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .paragraphStyle: style,
    ])
}

for frame in demo.frames {
    guard let shot = NSImage(contentsOf: dir.appendingPathComponent(frame.file)),
          let cg = shot.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    let srcH = CGFloat(cg.height), srcW = CGFloat(cg.width)
    let crop = CGRect(x: 0, y: srcH * cropTop, width: srcW, height: srcH * (1 - cropTop - cropBottom))
    let cropped = cg.cropping(to: crop)!
    let shotHeight = width * crop.height / crop.width
    let size = NSSize(width: width, height: titleHeight + shotHeight + captionHeight)

    let image = NSImage(size: size, flipped: true) { _ in
        NSColor(calibratedWhite: 0.12, alpha: 1).setFill(); NSRect(origin: .zero, size: size).fill()
        draw(demo.title, in: CGRect(x: 6, y: 5, width: width - 12, height: titleHeight), size: 12, weight: .semibold, color: .white)
        NSGraphicsContext.current!.cgContext.saveGState()
        // flipped context: draw the screenshot upright
        let ctx = NSGraphicsContext.current!.cgContext
        ctx.translateBy(x: 0, y: titleHeight + shotHeight); ctx.scaleBy(x: 1, y: -1)
        ctx.draw(cropped, in: CGRect(x: 0, y: 0, width: width, height: shotHeight))
        ctx.restoreGState()
        let y = titleHeight + shotHeight
        draw("👆 \(frame.label)", in: CGRect(x: 6, y: y + 6, width: width - 12, height: 18), size: 11, weight: .regular, color: NSColor(calibratedWhite: 0.7, alpha: 1))
        draw("🔊 “\(frame.said)”", in: CGRect(x: 8, y: y + 26, width: width - 16, height: captionHeight - 30), size: 13, weight: .semibold, color: NSColor(calibratedRed: 1, green: 0.85, blue: 0.35, alpha: 1))
        return true
    }
    let rendered = image.cgImage(forProposedRect: nil, context: nil, hints: nil)!
    CGImageDestinationAddImage(gif, rendered, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: 1.6]] as CFDictionary)
}
guard CGImageDestinationFinalize(gif) else { print("could not write \(out.path)"); exit(1) }
print("wrote \(out.path)")
