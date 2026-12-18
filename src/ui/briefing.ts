import type { TransmissionEvent, TransmissionSpeaker } from '../sim/types';

export interface BriefingAudioCallbacks {
  onOpen?: () => void;
  onClose?: () => void;
}

const SPEAKER_COLOR: Record<TransmissionSpeaker, string> = {
  FRIENDLY: '#33FF66',
  HOSTILE: '#FF3333',
  EVA: '#33FF66',
  PILOT: '#FFB000',
};

export class BriefingController {
  private root: HTMLElement;
  private portraitCanvas: HTMLCanvasElement;
  private portraitCtx: CanvasRenderingContext2D;
  private callsignEl: HTMLElement;
  private titleEl: HTMLElement;
  private textEl: HTMLElement;
  private waveBars: HTMLElement[];
  private audio: BriefingAudioCallbacks;

  private queue: TransmissionEvent[] = [];
  private active: TransmissionEvent | null = null;
  private elapsed = 0;
  private visibleChars = 0;
  private finishTimer = 0;
  private staticBurstTimer = 0;

  constructor(root: HTMLElement, audio: BriefingAudioCallbacks = {}) {
    this.root = root;
    this.audio = audio;

    this.root.innerHTML = `
      <div class="briefing-frame">
        <div class="briefing-portrait-wrap">
          <canvas class="briefing-portrait" width="76" height="76"></canvas>
          <div class="briefing-sig">
            <span>SIG</span>
            <span class="sig-bars"><i></i><i></i><i></i><i></i></span>
          </div>
        </div>
        <div class="briefing-content">
          <div class="briefing-head">
            <div class="briefing-id">
              <span class="briefing-dot"></span>
              <span data-role="callsign">CMD-ACTUAL</span>
              <span class="briefing-sep">//</span>
              <span data-role="title">INCOMING TRANSMISSION</span>
            </div>
            <div class="briefing-wave" aria-hidden="true">
              ${Array.from({ length: 12 }, () => '<span class="wave-bar"></span>').join('')}
            </div>
          </div>
          <div class="briefing-text" data-role="text"></div>
          <div class="briefing-foot">CLICK TO DISMISS &middot; ENCRYPTED UPLINK</div>
        </div>
      </div>
    `;

    const canvas = this.root.querySelector<HTMLCanvasElement>('.briefing-portrait');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      throw new Error('Failed to initialize CRT briefing portrait canvas.');
    }
    this.portraitCanvas = canvas;
    this.portraitCtx = ctx;
    this.callsignEl = this.root.querySelector<HTMLElement>('[data-role="callsign"]')!;
    this.titleEl = this.root.querySelector<HTMLElement>('[data-role="title"]')!;
    this.textEl = this.root.querySelector<HTMLElement>('[data-role="text"]')!;
    this.waveBars = Array.from(this.root.querySelectorAll<HTMLElement>('.wave-bar'));

    this.root.addEventListener('click', () => {
      this.dismiss();
    });
  }

  public enqueue(tx: TransmissionEvent): void {
    if (tx.urgent && this.active && !this.active.sticky) {
      this.startTransmission(tx);
      return;
    }
    if (!this.active) {
      this.startTransmission(tx);
    } else {
      // Keep queue concise so old dispatches don't pile up
      if (this.queue.length >= 2) this.queue.shift();
      this.queue.push(tx);
    }
  }

  public reset(): void {
    this.queue.length = 0;
    this.active = null;
    this.root.classList.remove('open', 'speaker-FRIENDLY', 'speaker-HOSTILE', 'speaker-EVA', 'speaker-PILOT');
  }

  public dismiss(): void {
    if (!this.active) return;
    this.audio.onClose?.();
    const next = this.queue.shift() ?? null;
    if (next) {
      this.startTransmission(next);
    } else {
      this.active = null;
      this.root.classList.remove('open');
    }
  }

  private startTransmission(tx: TransmissionEvent): void {
    this.active = tx;
    this.elapsed = 0;
    this.visibleChars = 0;
    this.finishTimer = 0;
    this.staticBurstTimer = 0.28;

    this.root.classList.remove('speaker-FRIENDLY', 'speaker-HOSTILE', 'speaker-EVA', 'speaker-PILOT');
    this.root.classList.add('open', `speaker-${tx.speaker}`);
    this.callsignEl.textContent = tx.callsign;
    this.titleEl.textContent = tx.title;
    this.textEl.innerHTML = '<span class="tw-cursor">█</span>';
    this.audio.onOpen?.();
  }

  public update(dt: number): void {
    if (!this.active) return;

    this.elapsed += dt;
    if (this.staticBurstTimer > 0) {
      this.staticBurstTimer = Math.max(0, this.staticBurstTimer - dt);
    }

    const fullMsg = this.active.message;
    const isTyping = this.visibleChars < fullMsg.length;

    if (isTyping) {
      const targetChars = Math.min(fullMsg.length, Math.floor(this.elapsed * 44));
      if (targetChars !== this.visibleChars) {
        this.visibleChars = targetChars;
        const shown = fullMsg.slice(0, this.visibleChars);
        this.textEl.textContent = shown;
        const cursor = document.createElement('span');
        cursor.className = 'tw-cursor';
        cursor.textContent = '█';
        this.textEl.appendChild(cursor);
      }
    } else {
      this.finishTimer += dt;
      const holdDuration = this.active.tick === 0 ? 5.8 : 4.2;
      if (!this.active.sticky && this.finishTimer >= holdDuration) {
        this.dismiss();
        return;
      }
    }

    // Animate audio waveform bars while typing
    for (let i = 0; i < this.waveBars.length; i += 1) {
      const bar = this.waveBars[i];
      if (isTyping) {
        const amp =
          0.22 +
          0.78 * Math.abs(Math.sin(this.elapsed * (11 + i * 1.7) + i * 0.9) * Math.cos(this.elapsed * 7 + i));
        bar.style.height = `${Math.max(2, Math.round(amp * 12))}px`;
      } else {
        bar.style.height = '2px';
      }
    }

    this.renderPortrait(this.active.speaker, isTyping);
  }

  private renderPortrait(speaker: TransmissionSpeaker, isTalking: boolean): void {
    const ctx = this.portraitCtx;
    const w = this.portraitCanvas.width;
    const h = this.portraitCanvas.height;
    const color = SPEAKER_COLOR[speaker];

    ctx.clearRect(0, 0, w, h);

    // Dark phosphor CRT background
    ctx.fillStyle = speaker === 'HOSTILE' ? '#130707' : '#061109';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar grid behind portrait
    ctx.strokeStyle = speaker === 'HOSTILE' ? 'rgba(255, 51, 51, 0.14)' : 'rgba(51, 255, 102, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 12; x < w; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 12; y < h; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    ctx.save();
    const jitterX = this.staticBurstTimer > 0 ? (Math.random() - 0.5) * 6 : 0;
    ctx.translate(w * 0.5 + jitterX, h * 0.52);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.lineWidth = 1.6;

    const mouthTalk = isTalking ? Math.abs(Math.sin(this.elapsed * 18)) * 2.5 : 0;

    if (speaker === 'FRIENDLY') {
      // Allied Commander silhouette: peaked cap, shoulders, visor, boom mic
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(-26, 36);
      ctx.lineTo(-22, 16);
      ctx.lineTo(-9, 10);
      ctx.lineTo(9, 10);
      ctx.lineTo(22, 16);
      ctx.lineTo(26, 36);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.stroke();

      // Head & jawline
      ctx.beginPath();
      ctx.moveTo(-11, -10);
      ctx.lineTo(-10, 4);
      ctx.lineTo(-4, 11);
      ctx.lineTo(4, 11);
      ctx.lineTo(10, 4);
      ctx.lineTo(11, -10);
      ctx.closePath();
      ctx.stroke();

      // Officer cap
      ctx.beginPath();
      ctx.moveTo(-15, -10);
      ctx.lineTo(-12, -23);
      ctx.lineTo(12, -23);
      ctx.lineTo(15, -10);
      ctx.closePath();
      ctx.fillStyle = 'rgba(51, 255, 102, 0.3)';
      ctx.fill();
      ctx.stroke();

      // Eyes / tactical brow
      ctx.fillStyle = color;
      ctx.fillRect(-7, -5, 5, 2);
      ctx.fillRect(2, -5, 5, 2);

      // Boom microphone & talking mouth line
      ctx.beginPath();
      ctx.moveTo(-12, -2);
      ctx.lineTo(-7, 5);
      ctx.lineTo(-2, 5);
      ctx.stroke();
      ctx.fillRect(-3, 4, 6, 1.5 + mouthTalk);
    } else if (speaker === 'HOSTILE') {
      // Hostile Commander silhouette: high collar, angular helmet/cap, crimson visor slit
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.moveTo(-28, 36);
      ctx.lineTo(-24, 14);
      ctx.lineTo(-13, 8);
      ctx.lineTo(13, 8);
      ctx.lineTo(24, 14);
      ctx.lineTo(28, 36);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.stroke();

      // Angular armored helmet/head
      ctx.beginPath();
      ctx.moveTo(-13, -12);
      ctx.lineTo(-10, 7);
      ctx.lineTo(0, 12);
      ctx.lineTo(10, 7);
      ctx.lineTo(13, -12);
      ctx.lineTo(8, -24);
      ctx.lineTo(-8, -24);
      ctx.closePath();
      ctx.stroke();

      // Glowing visor slit
      ctx.fillStyle = '#FF5555';
      ctx.beginPath();
      ctx.moveTo(-9, -7);
      ctx.lineTo(9, -7);
      ctx.lineTo(7, -3);
      ctx.lineTo(-7, -3);
      ctx.closePath();
      ctx.fill();

      // Vocoder grille pulsing when speaking
      for (let i = -2; i <= 2; i += 1) {
        const gh = 2 + (isTalking ? Math.abs(Math.sin(this.elapsed * 20 + i)) * 3 : 0);
        ctx.fillRect(i * 3 - 0.8, 3, 1.6, gh);
      }
    } else if (speaker === 'PILOT') {
      // Valkyrie-1 Fighter Pilot: flight helmet, wide tinted visor, oxygen mask
      ctx.beginPath();
      ctx.arc(0, -5, 16, Math.PI, 0, false);
      ctx.lineTo(14, 10);
      ctx.lineTo(0, 15);
      ctx.lineTo(-14, 10);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 176, 0, 0.2)';
      ctx.fill();
      ctx.stroke();

      // Visor glass
      ctx.fillStyle = '#FFB000';
      ctx.beginPath();
      ctx.moveTo(-12, -8);
      ctx.lineTo(12, -8);
      ctx.lineTo(10, 1);
      ctx.lineTo(0, -1);
      ctx.lineTo(-10, 1);
      ctx.closePath();
      ctx.fill();

      // Oxygen mask & hose
      ctx.beginPath();
      ctx.moveTo(-6, 4);
      ctx.lineTo(6, 4);
      ctx.lineTo(4, 13);
      ctx.lineTo(-4, 13);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 13);
      ctx.quadraticCurveTo(4, 24, 12, 34);
      ctx.stroke();
      if (isTalking) {
        ctx.fillStyle = '#33FF66';
        ctx.fillRect(-2, 7, 4, 2 + mouthTalk * 0.6);
      }
    } else {
      // EVA AI core emblem: concentric pulsing polygon rings
      const r1 = 18 + Math.sin(this.elapsed * 4) * 1.5;
      ctx.beginPath();
      ctx.arc(0, -2, r1, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = this.elapsed * 1.4 + (i * Math.PI) / 3;
        const px = Math.cos(a) * 11;
        const py = -2 + Math.sin(a) * 11;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, -2, 3.5 + mouthTalk, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Static snow burst on open
    if (this.staticBurstTimer > 0) {
      const intensity = this.staticBurstTimer / 0.28;
      ctx.fillStyle = speaker === 'HOSTILE' ? `rgba(255, 80, 80, ${intensity * 0.55})` : `rgba(120, 255, 160, ${intensity * 0.55})`;
      for (let i = 0; i < 36; i += 1) {
        ctx.fillRect(Math.random() * w, Math.random() * h, 4 + Math.random() * 14, 1.5);
      }
    }

    // CRT horizontal scanlines over portrait
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }
  }
}
