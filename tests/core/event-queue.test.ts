import { describe, expect, it } from "vitest";
import { MinHeapEventQueue } from "../../src/core/event-queue.js";

describe("MinHeapEventQueue", () => {
  it("orders same-time events as completion, start, arrival, then insertion sequence", () => {
    const queue = new MinHeapEventQueue();
    queue.push({ timeMs: 5, type: "arrival", task: {} as never, sequence: 0 });
    queue.push({ timeMs: 5, type: "start", taskId: "a", vmId: "v", sequence: 1 });
    queue.push({ timeMs: 5, type: "completion", taskId: "a", vmId: "v", sequence: 2 });
    queue.push({ timeMs: 5, type: "completion", taskId: "b", vmId: "v", sequence: 3 });

    expect([queue.pop()?.type, queue.pop()?.type, queue.pop()?.type, queue.pop()?.type]).toEqual([
      "completion",
      "completion",
      "start",
      "arrival",
    ]);
  });
});
