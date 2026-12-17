import { EventEmitter } from 'node:events';

export class NightWatchEventBus extends EventEmitter {
  constructor({ maxHistory = 250 } = {}) {
    super();
    this.maxHistory = Math.max(10, Number(maxHistory) || 250);
    this.history = [];
  }

  emitStage(stage, payload = {}) {
    const event = {
      id: `${Date.now()}-${this.history.length + 1}`,
      stage,
      timestamp: new Date().toISOString(),
      payload
    };
    this.history.push(event);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    this.emit(stage, event);
    this.emit('*', event);
    return event;
  }

  getHistory(stage = null) {
    if (!stage) return [...this.history];
    return this.history.filter((ev) => ev.stage === stage);
  }
}

export const nightwatchBus = new NightWatchEventBus();
