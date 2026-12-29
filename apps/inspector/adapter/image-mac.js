import { memoryReader } from '../../../js/nicotine/text.js';

export function decodeImage(bytes) {
  const cf = Native.library('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  const io = Native.library('/System/Library/Frameworks/ImageIO.framework/ImageIO');
  const cg = Native.library('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
  const read = memoryReader(Native.library('/usr/lib/libSystem.B.dylib'));
  const owned = [];
  const retain = pointer => {
    if (Native.isNull(pointer)) throw Error('ImageIO cannot decode this image with the installed codecs');
    owned.push(pointer); return pointer;
  };
  try {
    const data = retain(cf.ptr.CFDataCreate(null, bytes, BigInt(bytes.byteLength)));
    const source = retain(io.ptr.CGImageSourceCreateWithData(data, null));
    const image = retain(io.ptr.CGImageSourceCreateImageAtIndex(source, 0n, null));
    const width = Number(cg.u64.CGImageGetWidth(image)), height = Number(cg.u64.CGImageGetHeight(image));
    if (width <= 0 || height <= 0 || width * height > 8 * 1048576)
      throw Error('Image exceeds the 8-megapixel native preview limit');
    const output = retain(cf.ptr.CFDataCreateMutable(null, 0n));
    const png = retain(cf.ptr.CFStringCreateWithCString(null, 'public.png', 0x08000100));
    const destination = retain(io.ptr.CGImageDestinationCreateWithData(output, png, 1n, null));
    const properties = io.ptr.CGImageSourceCopyPropertiesAtIndex(source, 0n, null);
    if (!Native.isNull(properties)) owned.push(properties);
    io.void.CGImageDestinationAddImage(destination, image, properties);
    if (!io.u8.CGImageDestinationFinalize(destination)) throw Error('ImageIO could not encode the preview');
    const length = Number(cf.i64.CFDataGetLength(output));
    if (length < 1 || length > 32 * 1048576) throw Error('Encoded preview exceeds the size limit');
    return {width, height, png: read(cf.ptr.CFDataGetBytePtr(output), length)};
  } finally { for (const pointer of owned.reverse()) cf.void.CFRelease(pointer); }
}
