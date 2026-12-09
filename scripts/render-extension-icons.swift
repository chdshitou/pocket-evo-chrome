import AppKit
import Foundation

let source = URL(fileURLWithPath: CommandLine.arguments[1])
let outputDirectory = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
let sizes = CommandLine.arguments.count > 3
  ? CommandLine.arguments.dropFirst(3).compactMap(Int.init)
  : [16, 32, 48, 128]
let icon = NSImage(contentsOf: source)
guard let icon else {
  fputs("Unable to load SVG icon: \(source.path)\n", stderr)
  exit(1)
}

for size in sizes {
  guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
  ) else {
    fputs("Unable to allocate \(size)x\(size) bitmap\n", stderr)
    exit(1)
  }

  NSGraphicsContext.saveGraphicsState()
  guard let context = NSGraphicsContext(bitmapImageRep: bitmap) else {
    fputs("Unable to create bitmap context\n", stderr)
    exit(1)
  }
  NSGraphicsContext.current = context
  context.imageInterpolation = .high
  icon.draw(in: NSRect(x: 0, y: 0, width: size, height: size), from: .zero, operation: .copy, fraction: 1)
  NSGraphicsContext.restoreGraphicsState()

  let output = outputDirectory.appendingPathComponent("icon-\(size).png")
  guard let png = bitmap.representation(using: .png, properties: [:]) else {
    fputs("Unable to encode \(size)x\(size) PNG\n", stderr)
    exit(1)
  }
  try png.write(to: output)
  print("Generated \(output.path)")
}
