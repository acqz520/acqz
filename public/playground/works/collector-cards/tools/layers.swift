// 把一张插画拆成两层：前景主体（透明 PNG）+ 去掉主体后的背景（JPG）。
// 只用 macOS 自带的 Vision（macOS 14+），不用下载模型。
//
// 用法：swift tools/layers.swift art/my-card.jpg
// 产出：art/my-card-fg.png、art/my-card-bg.jpg
// 直接 swift 解释执行一张要 1 分钟左右；图多的话先编译：swiftc -O tools/layers.swift -o layers，再 ./layers art/a.jpg（每张不到 1 秒）
// 前景 PNG 比较大，装了 cwebp 可以再转：cwebp -q 82 -alpha_q 90 art/my-card-fg.png -o art/my-card-fg.webp
//
// 背景里主体原来的位置用周围颜色多尺度模糊补上。卡片倾斜时前景和背景只错开几个像素，
// 补出来的那片只在主体边缘露一点，看起来像景深虚化。
import Foundation
import Vision
import CoreImage
import CoreImage.CIFilterBuiltins
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count >= 2 else { print("用法：swift layers.swift <插画.jpg>"); exit(2) }
let inURL = URL(fileURLWithPath: args[1])
let stem = inURL.deletingPathExtension().path
guard let src = CGImageSourceCreateWithURL(inURL as CFURL, nil),
      let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("读不了图片"); exit(1) }

// 1. Vision 前景遮罩（所有实例合并：人物和坐骑、道具常被拆成几个实例）
let req = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(cgImage: cg, options: [:])
try handler.perform([req])
guard let obs = req.results?.first else { print("没找到主体"); exit(3) }
let maskBuf = try obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler)

let W = cg.width, H = cg.height, N = W * H
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

// 2. 读像素和遮罩
var rgba = [UInt8](repeating: 0, count: N * 4)
rgba.withUnsafeMutableBytes { p in
  let ctx = CGContext(data: p.baseAddress, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4,
                      space: srgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  ctx.draw(cg, in: CGRect(x: 0, y: 0, width: W, height: H))
}
var mask = [Float](repeating: 0, count: N)
CVPixelBufferLockBaseAddress(maskBuf, .readOnly)
let mrow = CVPixelBufferGetBytesPerRow(maskBuf) / 4
let mp = CVPixelBufferGetBaseAddress(maskBuf)!.assumingMemoryBound(to: Float32.self)
for y in 0..<H { for x in 0..<W { mask[y * W + x] = min(1, max(0, mp[y * mrow + x])) } }
CVPixelBufferUnlockBaseAddress(maskBuf, .readOnly)

// 3. 前景 PNG：原图 + 遮罩做 alpha
var fg = [UInt8](repeating: 0, count: N * 4)
for i in 0..<N {
  let a = mask[i]
  for c in 0..<3 { fg[i * 4 + c] = UInt8(Float(rgba[i * 4 + c]) * a) }   // 预乘
  fg[i * 4 + 3] = UInt8(a * 255)
}

// 4. 背景：遮罩外扩后挖掉，用多尺度归一化盒式模糊从外往里补
func boxBlur(_ v: [Float], _ r: Int) -> [Float] {          // 两遍可分离盒式模糊
  var a = v, b = [Float](repeating: 0, count: N)
  for _ in 0..<2 {
    for y in 0..<H { var s: Float = 0; let o = y * W
      for x in -r...r { s += a[o + min(W - 1, max(0, x))] }
      for x in 0..<W { b[o + x] = s / Float(2 * r + 1)
        s += a[o + min(W - 1, x + r + 1)] - a[o + max(0, x - r)] } }
    for x in 0..<W { var s: Float = 0
      for y in -r...r { s += b[min(H - 1, max(0, y)) * W + x] }
      for y in 0..<H { a[y * W + x] = s / Float(2 * r + 1)
        s += b[min(H - 1, y + r + 1) * W + x] - b[max(0, y - r) * W + x] } }
  }
  return a
}
// 外扩：遮罩模糊后大于阈值都算主体，把发丝和光晕一起挖掉
let grown = boxBlur(mask, 10).map { $0 > 0.04 ? Float(1) : Float(0) }
let known = grown.map { 1 - $0 }
var chan = (0..<3).map { c in (0..<N).map { Float(rgba[$0 * 4 + c]) * known[$0] } }
var fill = [[Float]](repeating: [Float](repeating: 0, count: N), count: 3)
var have = [Float](repeating: 0, count: N)                  // 已经补到的可信度
for (k, r) in [240, 64, 24, 8].enumerated() {               // 先大尺度铺底（整片铺满），再用小尺度补细节
  let den = boxBlur(known, r)
  let nums = chan.map { boxBlur($0, r) }
  for i in 0..<N where den[i] > 0.0005 {
    let w = k == 0 ? 1 : min(1, den[i] * 4)
    for c in 0..<3 { fill[c][i] = fill[c][i] * (1 - w) + nums[c][i] / den[i] * w }
    have[i] = max(have[i], w)
  }
}
// 补好的区域和原图羽化拼接
let feather = boxBlur(grown, 6)
var bg = [UInt8](repeating: 255, count: N * 4)
for i in 0..<N {
  let t = min(1, feather[i] * 1.6)
  for c in 0..<3 { bg[i * 4 + c] = UInt8(max(0, min(255, Float(rgba[i * 4 + c]) * (1 - t) + fill[c][i] * t))) }
}

func write(_ px: [UInt8], _ path: String, _ type: UTType, alpha: Bool) {
  var data = px
  let img = data.withUnsafeMutableBytes { p -> CGImage in
    let ctx = CGContext(data: p.baseAddress, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4, space: srgb,
                        bitmapInfo: (alpha ? CGImageAlphaInfo.premultipliedLast : CGImageAlphaInfo.noneSkipLast).rawValue)!
    return ctx.makeImage()!
  }
  let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, type.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.84] as CFDictionary)
  CGImageDestinationFinalize(dst)
  print("写出", path)
}
write(fg, stem + "-fg.png", .png, alpha: true)
write(bg, stem + "-bg.jpg", .jpeg, alpha: false)
