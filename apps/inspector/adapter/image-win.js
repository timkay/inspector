import { outputPointer } from '../../../js/nicotine/text.js';
import { comDispatch, comGuid, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, RPC_E_CHANGED_MODE } from '../../../js/nicotine/com-windows.js';

const RELEASE = 2;
const GET_SIZE = 3;
const CREATE_DECODER_FROM_STREAM = 4;
const COPY_PIXELS = 7;
const GET_FRAME = 13;

export function decodeImage(bytes) {
  const ole = Native.library('ole32.dll'), automation = Native.library('oleaut32.dll');
  function check(status) {
    if (status < 0) throw Error(`Windows image decoder failed (0x${(status >>> 0).toString(16)}); this format may need an installed image codec`);
  }
  function call(instance, slot, ...args) {
    const invoked = comDispatch(automation, instance, slot, ...args);
    check(invoked.call);
    check(invoked.result);
  }
  const initialized = ole.CoInitializeEx(null, COINIT_APARTMENTTHREADED);
  if (initialized < 0 && (initialized >>> 0) !== RPC_E_CHANGED_MODE) check(initialized); // existing different apartment is usable
  const owned = [];
  const keep = pointer => {
    if (Native.isNull(pointer)) throw Error('Windows image decoder returned no object');
    owned.push(pointer); return pointer;
  };
  try {
    const out = new ArrayBuffer(8);
    check(ole.CoCreateInstance(comGuid('{cacaf262-9370-4615-a13b-9f5539da4c0a}'), null, CLSCTX_INPROC_SERVER,
      comGuid('{ec5ec8a9-c395-4314-9c77-54d7a935ff70}'), out));
    const factory = keep(outputPointer(out));
    const stream = keep(Native.library('shlwapi.dll').ptr.SHCreateMemStream(bytes, bytes.byteLength));
    call(factory, CREATE_DECODER_FROM_STREAM, stream, null, 0, out);
    const decoder = keep(outputPointer(out));
    call(decoder, GET_FRAME, 0, out);
    const frame = keep(outputPointer(out));
    const w = new Uint32Array(1), h = new Uint32Array(1);
    call(frame, GET_SIZE, w.buffer, h.buffer);
    const width = w[0], height = h[0];
    if (!width || !height || width * height > 8 * 1048576)
      throw Error('Image exceeds the 8-megapixel native preview limit');
    check(Native.library('windowscodecs.dll').WICConvertBitmapSource(
      comGuid('{f5c7ad2d-6a8d-43dd-a7a8-a29935261ae9}'), frame, out)); // 32bpp RGBA
    const converted = keep(outputPointer(out)), pixels = new ArrayBuffer(width * height * 4);
    call(converted, COPY_PIXELS, null, width * 4, pixels.byteLength, pixels);
    return {width, height, pixels};
  } finally {
    try { for (const pointer of owned.reverse()) call(pointer, RELEASE); }
    finally { if (initialized >= 0) ole.void.CoUninitialize(); }
  }
}
