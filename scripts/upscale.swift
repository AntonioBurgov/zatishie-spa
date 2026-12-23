// up <w> <h> : nv12 frames in on stdin, 2x nv12 frames out on stdout
import VideoToolbox
import Foundation
let w=Int(CommandLine.arguments[1])!,h=Int(CommandLine.arguments[2])!
let conf=VTLowLatencySuperResolutionScalerConfiguration(frameWidth:w,frameHeight:h,scaleFactor:2)
func pool(_ a:[String:Any])->CVPixelBufferPool{var p:CVPixelBufferPool?;var d=a;let f=(a[kCVPixelBufferPixelFormatTypeKey as String]);let list=(f as? [NSNumber]) ?? [];FileHandle.standardError.write("formats \(list)\n".data(using:.utf8)!)
 d[kCVPixelBufferPixelFormatTypeKey as String]=NSNumber(value:kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange);CVPixelBufferPoolCreate(nil,nil,d as CFDictionary,&p);return p!}
let sp=pool(conf.sourcePixelBufferAttributes),dp=pool(conf.destinationPixelBufferAttributes)
let proc=VTFrameProcessor();try proc.startSession(configuration:conf)
let size=w*h*3/2;var n=0;let inp=FileHandle.standardInput,out=FileHandle.standardOutput
while true{var data=Data();while data.count<size{let c=inp.readData(ofLength:size-data.count);if c.isEmpty{break};data.append(c)};if data.count<size{break}
 var s:CVPixelBuffer?,d:CVPixelBuffer?;CVPixelBufferPoolCreatePixelBuffer(nil,sp,&s);CVPixelBufferPoolCreatePixelBuffer(nil,dp,&d)
 CVPixelBufferLockBaseAddress(s!,[]);data.withUnsafeBytes{b in var o=0;for p in 0..<2{let base=CVPixelBufferGetBaseAddressOfPlane(s!,p)!,r=CVPixelBufferGetBytesPerRowOfPlane(s!,p);for y in 0..<(p==0 ? h:h/2){memcpy(base+y*r,b.baseAddress!+o,w);o+=w}}};CVPixelBufferUnlockBaseAddress(s!,[])
 let t=CMTime(value:CMTimeValue(n),timescale:24)
 let sem=DispatchSemaphore(value:0)
 proc.process(parameters:VTLowLatencySuperResolutionScalerParameters(sourceFrame:VTFrameProcessorFrame(buffer:s!,presentationTimeStamp:t)!,destinationFrame:VTFrameProcessorFrame(buffer:d!,presentationTimeStamp:t)!)){_,e in if let e{FileHandle.standardError.write("\(e)\n".data(using:.utf8)!);exit(2)};sem.signal()}
 sem.wait()
 CVPixelBufferLockBaseAddress(d!,.readOnly);var od=Data(capacity:size*4);for p in 0..<2{let base=CVPixelBufferGetBaseAddressOfPlane(d!,p)!,r=CVPixelBufferGetBytesPerRowOfPlane(d!,p);for y in 0..<(p==0 ? h*2:h){od.append(Data(bytes:base+y*r,count:w*2))}};CVPixelBufferUnlockBaseAddress(d!,.readOnly);out.write(od);n+=1}
proc.endSession();FileHandle.standardError.write("frames \(n)\n".data(using:.utf8)!)
