// SAF imports individual documents. Desktop application directories cannot be
// selected through this adapter and must never be followed as filesystem trees.
export class Adapter {
  constructor() { throw Error('macOS application folders cannot be inspected as directories on Android.'); }
}
