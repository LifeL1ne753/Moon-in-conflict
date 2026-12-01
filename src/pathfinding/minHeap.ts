/**
 * Allokationsfreier binärer Min-Heap auf Basis von TypedArrays für 30.000-Felder-A*
 * (vgl. docs/07 Abschnitt 3.1).
 */
export class TypedMinHeap {
  private readonly nodes: Int32Array;
  private readonly scores: Float32Array;
  private count = 0;

  constructor(capacity: number) {
    this.nodes = new Int32Array(capacity);
    this.scores = new Float32Array(capacity);
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
  }

  push(nodeIndex: number, fScore: number): void {
    let i = this.count++;
    const nodes = this.nodes;
    const scores = this.scores;

    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent] <= fScore) break;
      nodes[i] = nodes[parent];
      scores[i] = scores[parent];
      i = parent;
    }

    nodes[i] = nodeIndex;
    scores[i] = fScore;
  }

  pop(): number {
    const nodes = this.nodes;
    const scores = this.scores;
    const top = nodes[0];
    const lastIdx = --this.count;

    if (lastIdx > 0) {
      const lastNode = nodes[lastIdx];
      const lastScore = scores[lastIdx];
      let i = 0;
      const half = lastIdx >> 1;

      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < lastIdx && scores[right] < scores[child]) {
          child = right;
        }
        if (lastScore <= scores[child]) break;
        nodes[i] = nodes[child];
        scores[i] = scores[child];
        i = child;
      }

      nodes[i] = lastNode;
      scores[i] = lastScore;
    }

    return top;
  }
}
