import { memoryReader, outputPointer, utf8 } from '../../../js/nicotine/text.js';

// WebKitGTK may lack AVIF even when the desktop has libheif. Use its public
// decoder directly; the original bytes stay in memory and no process is spawned.
export function decodeImage(bytes) {
  const heif = Native.library('libheif.so.1');
  const libc = Native.library('libc.so.6'), read = memoryReader(libc);
  const errorType = ['i32', 'i32', 'ptr']; // struct heif_error, returned by value.
  function check(result) {
    const fields = new DataView(result);
    if (!fields.getInt32(0, true)) return;
    const message = Native.pointer(fields.getBigUint64(8, true));
    const length = Number(libc.u64.strnlen(message, 4096n));
    throw Error(utf8(read(message, length)));
  }
  const context = heif.ptr.heif_context_alloc();
  if (Native.isNull(context)) throw Error('Cannot allocate image decoder');
  const handleOutput = new ArrayBuffer(8), imageOutput = new ArrayBuffer(8);
  let handle = null, image = null;
  try {
    check(heif.heif_context_read_from_memory_without_copy.returns(errorType)(context, bytes, BigInt(bytes.byteLength), null));
    check(heif.heif_context_get_primary_image_handle.returns(errorType)(context, handleOutput));
    handle = outputPointer(handleOutput);
    const inputWidth = heif.heif_image_handle_get_width(handle), inputHeight = heif.heif_image_handle_get_height(handle);
    if (inputWidth <= 0 || inputHeight <= 0 || inputWidth * inputHeight > 8 * 1048576)
      throw Error('Image exceeds the 8-megapixel native preview limit');
    // heif_colorspace_RGB = 1; heif_chroma_interleaved_RGBA = 11.
    check(heif.heif_decode_image.returns(errorType)(handle, imageOutput, 1, 11, null));
    image = outputPointer(imageOutput);
    const width = heif.heif_image_get_width(image, 10), height = heif.heif_image_get_height(image, 10);
    if (width <= 0 || height <= 0 || width * height > 8 * 1048576)
      throw Error('Decoded image exceeds the native preview limit');
    const row = new Int32Array(1);
    const plane = heif.ptr.heif_image_get_plane_readonly(image, 10, row.buffer); // interleaved channel
    const stride = row[0], length = (height - 1) * stride + width * 4;
    if (Native.isNull(plane) || stride < width * 4 || length > 64 * 1048576)
      throw Error('Invalid decoded image layout');
    const source = new Uint8Array(read(plane, length));
    const pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) pixels.set(source.subarray(y * stride, y * stride + width * 4), y * width * 4);
    return {width, height, pixels: pixels.buffer};
  } finally {
    if (image && !Native.isNull(image)) heif.void.heif_image_release(image);
    if (handle && !Native.isNull(handle)) heif.void.heif_image_handle_release(handle);
    heif.void.heif_context_free(context);
  }
}
