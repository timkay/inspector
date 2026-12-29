function storedZip(entries) {
  let offset=0; const local=[],central=[];
  for (const [name,data] of entries) {
    const filename=Buffer.from(name),bytes=Buffer.from(data),header=Buffer.alloc(30),record=Buffer.alloc(46);
    let crc=0xffffffff;
    for (const b of bytes) { crc^=b; for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0); }
    crc=(crc^0xffffffff)>>>0;
    header.writeUInt32LE(0x04034b50); header.writeUInt32LE(crc,14); header.writeUInt32LE(bytes.length,18); header.writeUInt32LE(bytes.length,22); header.writeUInt16LE(filename.length,26);
    record.writeUInt32LE(0x02014b50); record.writeUInt32LE(crc,16); record.writeUInt32LE(bytes.length,20); record.writeUInt32LE(bytes.length,24); record.writeUInt16LE(filename.length,28); record.writeUInt32LE(offset,42);
    local.push(header,filename,bytes); central.push(record,filename); offset+=header.length+filename.length+bytes.length;
  }
  const directory=Buffer.concat(central),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,directory,end]);
}
module.exports = storedZip;
