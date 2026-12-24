export class Chunks {
  parts = new Map();
  duplicates = 0;
  bytes = 0;

  add(sequence, bytes) {
    if (
      !Number.isSafeInteger(sequence) ||
      sequence < 0 ||
      sequence >= 10000 ||
      !Buffer.isBuffer(bytes) ||
      !bytes.length
    ) {
      throw new Error("Invalid audio chunk");
    }
    if (this.parts.has(sequence)) {
      this.duplicates++;
      if (!this.parts.get(sequence).equals(bytes))
        throw new Error("Conflicting duplicate");
      return;
    }
    if (this.bytes + bytes.length > 64 * 1024 * 1024)
      throw new Error("Recording limit reached");
    this.bytes += bytes.length;
    this.parts.set(sequence, bytes);
  }

  finish(count) {
    if (!Number.isSafeInteger(count) || count < 1 || count !== this.parts.size)
      throw new Error("Incomplete recording");
    const ordered = [];
    for (let i = 0; i < count; i++) {
      if (!this.parts.has(i)) throw new Error("Missing audio chunk");
      ordered.push(this.parts.get(i));
    }
    return Buffer.concat(ordered);
  }
}
