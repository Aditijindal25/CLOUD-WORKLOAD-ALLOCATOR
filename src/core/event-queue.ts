import type { EventQueue, SimEvent } from "./types.js";

const EVENT_PRIORITY: Record<SimEvent["type"], number> = {
  completion: 0,
  start: 1,
  arrival: 2,
  "scale-up": 3,
  "scale-down": 4,
};

function comesBefore(left: SimEvent, right: SimEvent): boolean {
  if (left.timeMs !== right.timeMs) return left.timeMs < right.timeMs;
  const priorityDifference = EVENT_PRIORITY[left.type] - EVENT_PRIORITY[right.type];
  return priorityDifference !== 0 ? priorityDifference < 0 : left.sequence < right.sequence;
}

export class MinHeapEventQueue implements EventQueue {
  private readonly heap: SimEvent[] = [];

  get size(): number {
    return this.heap.length;
  }

  peek(): SimEvent | undefined {
    return this.heap[0];
  }

  push(event: SimEvent): void {
    this.heap.push(event);
    let index = this.heap.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      const parentEvent = this.heap[parent];
      const currentEvent = this.heap[index];
      if (!parentEvent || !currentEvent || !comesBefore(currentEvent, parentEvent)) break;
      this.heap[parent] = currentEvent;
      this.heap[index] = parentEvent;
      index = parent;
    }
  }

  pop(): SimEvent | undefined {
    const first = this.heap[0];
    const last = this.heap.pop();
    if (!first || this.heap.length === 0 || !last) return first;

    this.heap[0] = last;
    let index = 0;
    while (true) {
      const leftIndex = index * 2 + 1;
      const rightIndex = leftIndex + 1;
      let smallestIndex = index;
      const smallest = this.heap[smallestIndex];
      const left = this.heap[leftIndex];
      const right = this.heap[rightIndex];
      if (smallest && left && comesBefore(left, smallest)) smallestIndex = leftIndex;
      const updatedSmallest = this.heap[smallestIndex];
      if (updatedSmallest && right && comesBefore(right, updatedSmallest)) {
        smallestIndex = rightIndex;
      }
      if (smallestIndex === index) break;
      const current = this.heap[index];
      const child = this.heap[smallestIndex];
      if (!current || !child) break;
      this.heap[index] = child;
      this.heap[smallestIndex] = current;
      index = smallestIndex;
    }
    return first;
  }
}
