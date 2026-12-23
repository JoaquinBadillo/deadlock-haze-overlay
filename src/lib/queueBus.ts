import type { AnimationName } from './animations.js';

export interface QueuedAnimationEvent {
  id: number;
  animation: AnimationName;
  timestamp: number;
}

type Subscriber = (event: QueuedAnimationEvent) => void;

class QueueBus {
  private subscribers = new Set<Subscriber>();
  private nextId = 1;

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  enqueue(animation: AnimationName): { event: QueuedAnimationEvent; clientCount: number } {
    const event: QueuedAnimationEvent = {
      id: this.nextId++,
      animation,
      timestamp: Date.now(),
    };

    for (const fn of this.subscribers) {
      fn(event);
    }

    return { event, clientCount: this.subscribers.size };
  }

  get clientCount(): number {
    return this.subscribers.size;
  }
}

// Keep a single instance across Vite/Astro SSR module reloads
const globalForBus = globalThis as unknown as { __hazeQueueBus?: QueueBus };
export const queueBus = globalForBus.__hazeQueueBus ?? (globalForBus.__hazeQueueBus = new QueueBus());
