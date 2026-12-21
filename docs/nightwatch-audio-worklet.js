/* NightWatch Autonomous — Glitch-Free Off-Thread AudioWorklet DSP Processor */
class NightwatchDspProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phaseA = 0;
    this.phaseB = 0;
    this.pluckPhase = 0;
    this.pluckFreq = 523.25;
    this.pluckEnv = 0;
    this.droneGain = 0;
    this.targetDroneGain = 0;
    this.alive = true;

    this.port.onmessage = (ev) => {
      const msg = ev.data || {};
      if (msg.type === 'dispose') {
        this.alive = false;
        return;
      }
      if (msg.type === 'drone') {
        this.targetDroneGain = msg.active ? 0.045 : 0;
      }
      if (msg.type === 'pluck') {
        this.pluckFreq = Math.max(110, Math.min(1760, Number(msg.freq || 523.25)));
        this.pluckEnv = Math.min(0.22, Math.max(0.02, Number(msg.gain || 0.12)));
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!this.alive || !out || out.length === 0) return this.alive;
    const left = out[0];
    const right = out[1] || left;
    const sr = sampleRate || 48000;
    const twoPi = Math.PI * 2;

    for (let i = 0; i < left.length; i += 1) {
      this.droneGain += (this.targetDroneGain - this.droneGain) * 0.0008;
      this.phaseA = (this.phaseA + (twoPi * 130.81) / sr) % twoPi;
      this.phaseB = (this.phaseB + (twoPi * 196.2) / sr) % twoPi;
      this.pluckPhase = (this.pluckPhase + (twoPi * this.pluckFreq) / sr) % twoPi;
      this.pluckEnv *= 0.9994;

      const drone = (Math.sin(this.phaseA) * 0.6 + Math.sin(this.phaseB) * 0.4) * this.droneGain;
      const pluck = Math.sin(this.pluckPhase) * this.pluckEnv;
      const sampleL = Math.max(-0.35, Math.min(0.35, drone + pluck));
      const sampleR = Math.max(-0.35, Math.min(0.35, drone * 0.96 + pluck * 1.04));

      left[i] = sampleL;
      if (right !== left) right[i] = sampleR;
    }
    return this.alive;
  }
}

registerProcessor('nightwatch-dsp-processor', NightwatchDspProcessor);