/**
 * A map from numbers to small whole numbers, kept in two columns. A city has hundreds of thousands of junctions
 * and points: a `Map` spends about 50 bytes on each, this 12 to 24 (ADR 0071).
 */
export class NumberTable {
  private keys: Float64Array;
  private values: Int32Array;
  private size = 0;

  constructor(expected = 0) {
    const capacity = 2 ** Math.ceil(Math.log2(Math.max(16, expected * 1.5)));
    this.keys = new Float64Array(capacity).fill(NaN);
    this.values = new Int32Array(capacity);
  }

  /** Undefined when the key was never set. */
  get(key: number): number | undefined {
    const slot = this.slotOf(key);
    return this.keys[slot] === key ? this.values[slot] : undefined;
  }

  set(key: number, value: number): void {
    let slot = this.slotOf(key);
    if (this.keys[slot] !== key) {
      if ((this.size + 1) * 4 > this.keys.length * 3) {
        this.grow();
        slot = this.slotOf(key);
      }
      this.size += 1;
      this.keys[slot] = key;
    }
    this.values[slot] = value;
  }

  /** Where the key is, or the empty slot where it would go. */
  private slotOf(key: number): number {
    const mask = this.keys.length - 1;
    // Keys differ in their high half (a grid column) as much as in the low one: both are mixed in.
    let hash = Math.imul(key | 0, 0x9e3779b1) ^ Math.imul(Math.floor(key / 2 ** 32) | 0, 0x85ebca6b);
    hash ^= hash >>> 15;
    let slot = hash & mask;
    // An empty slot holds NaN, the one number that is not itself.
    while (this.keys[slot] === this.keys[slot] && this.keys[slot] !== key) slot = (slot + 1) & mask;
    return slot;
  }

  private grow(): void {
    const { keys, values } = this;
    this.keys = new Float64Array(keys.length * 2).fill(NaN);
    this.values = new Int32Array(values.length * 2);
    for (let slot = 0; slot < keys.length; slot++) {
      const key = keys[slot]!;
      if (Number.isNaN(key)) continue;
      const next = this.slotOf(key);
      this.keys[next] = key;
      this.values[next] = values[slot]!;
    }
  }
}
