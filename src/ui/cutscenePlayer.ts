import { MISSIONS } from '../sim/config';
import type { CutsceneId, MissionIndex } from '../sim/types';

export interface CutsceneCallbacks {
  isMuted: () => boolean;
  onRadioSquelch: (opening: boolean) => void;
  onComplete: (sceneId: CutsceneId) => void;
}

interface CutsceneBeat {
  speaker: 'FRIENDLY' | 'HOSTILE' | 'EVA';
  callsign: string;
  role: string;
  lines: string[];
}

interface CutsceneScript {
  id: CutsceneId;
  header: string;
  operationTitle: string;
  missionIndex?: MissionIndex;
  ctaLabel: string;
  beats: CutsceneBeat[];
}

const CUTSCENE_SCRIPTS: Record<CutsceneId, CutsceneScript> = {
  mission1: {
    id: 'mission1',
    header: 'MISSION 1/3 // ENCRYPTED BRIEFING',
    operationTitle: 'OPERATION: BORDER BREACH',
    missionIndex: 1,
    ctaLabel: 'LAUNCH OPERATION',
    beats: [
      {
        speaker: 'FRIENDLY',
        callsign: 'CMD-ACTUAL',
        role: 'THEATER COMMANDER',
        lines: [
          'Welcome to the bunker, Commander. Satellite recon confirms hostile forward elements holding SEC-05.',
          'Secure the Ore Fields at SEC-02 and SEC-04 early, hold the Central Bridge, and crush their perimeter before their armor rolls.',
        ],
      },
      {
        speaker: 'HOSTILE',
        callsign: 'OVERLORD-6',
        role: 'INTERCEPTED HOSTILE SIGNAL',
        lines: [
          'Another desk commander hiding behind an antique EVA console? Our perimeter turrets at SEC-05 are already live.',
          'Advance across that bridge and we will bury your squads in the river.',
        ],
      },
    ],
  },
  mission2: {
    id: 'mission2',
    header: 'MISSION 2/3 // ENCRYPTED BRIEFING',
    operationTitle: 'OPERATION: IRON CORRIDOR',
    missionIndex: 2,
    ctaLabel: 'LAUNCH OPERATION',
    beats: [
      {
        speaker: 'FRIENDLY',
        callsign: 'CMD-ACTUAL',
        role: 'THEATER COMMANDER',
        lines: [
          'Good work breaching the border. Ahead lies the Iron Corridor — twin supply lanes feeding a fortified Forward Depot at SEC-06.',
          'Hostile War Factories are already active. Fortify your flanks, deploy Rocket Squads against their Light Tanks, and sever SEC-07.',
        ],
      },
      {
        speaker: 'HOSTILE',
        callsign: 'OVERLORD-6',
        role: 'INTERCEPTED HOSTILE SIGNAL',
        lines: [
          'You slipped past a border outpost. Do not mistake luck for capability.',
          'Armored columns are mobilizing at SEC-07 and our Gun Turrets cover every choke point. Come and die in the corridor.',
        ],
      },
    ],
  },
  mission3: {
    id: 'mission3',
    header: 'MISSION 3/3 // FINAL ASSAULT BRIEFING',
    operationTitle: 'OPERATION: CITADEL CORE',
    missionIndex: 3,
    ctaLabel: 'LAUNCH FINAL ASSAULT',
    beats: [
      {
        speaker: 'FRIENDLY',
        callsign: 'CMD-ACTUAL',
        role: 'THEATER COMMANDER',
        lines: [
          'This is it, Commander — the 9-sector Citadel Core. Enemy Bastions at SEC-07 and SEC-08 shield their central stronghold at SEC-09.',
          'Expect Laser Obelisks and multi-lane counterattacks. Bring heavy armor, build your Ion Uplink, and burn the Citadel to the ground.',
        ],
      },
      {
        speaker: 'HOSTILE',
        callsign: 'OVERLORD-6',
        role: 'INTERCEPTED HOSTILE SIGNAL',
        lines: [
          'Our Citadel Obelisks are charged to maximum voltage and armored divisions are pushing every lane simultaneously.',
          'Your bunker terminal will go dark before you ever cross the Central Nexus!',
        ],
      },
    ],
  },
  victory: {
    id: 'victory',
    header: 'THEATER CAMPAIGN COMPLETE // ALL CLEAR',
    operationTitle: 'CITADEL CORE PACIFIED',
    ctaLabel: 'VIEW CAMPAIGN DEBRIEF',
    beats: [
      {
        speaker: 'FRIENDLY',
        callsign: 'CMD-ACTUAL',
        role: 'THEATER COMMANDER',
        lines: [
          'Confirmed — Enemy Citadel SEC-09 is offline and Overlord-6’s command carrier wave has flatlined across all sectors.',
          'From Border Breach to Citadel Core, that was textbook bunker warfare. Outstanding leadership, Commander.',
        ],
      },
      {
        speaker: 'EVA',
        callsign: 'EVA-SYS',
        role: 'TACTICAL AI ARCHIVE',
        lines: [
          'All three theater operations logged as decisive victories. Orbital Ion Uplink returning to standby.',
          'Ready to compile final campaign telemetry on your command.',
        ],
      },
    ],
  },
};

const ASSET_BASE = './assets/briefings';

async function probeAsset(url: string, expectedKind: 'video' | 'image' | 'audio'): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    // Guard against SPA HTML fallback returning 200 text/html for missing files
    if (ct.includes('text/html') || ct.includes('application/xhtml')) return false;
    if (expectedKind === 'video') return ct === '' || ct.startsWith('video/') || ct.includes('octet-stream');
    if (expectedKind === 'image') return ct === '' || ct.startsWith('image/') || ct.includes('octet-stream');
    return ct === '' || ct.startsWith('audio/') || ct.includes('octet-stream');
  } catch {
    return false;
  }
}

export class CutscenePlayer {
  private root: HTMLElement;
  private callbacks: CutsceneCallbacks;
  private activeScript: CutsceneScript | null = null;
  private beatIndex = 0;
  private elapsed = 0;
  private beatElapsed = 0;
  private visibleChars = 0;
  private activeAudio: HTMLAudioElement | null = null;
  private mediaMode: 'PROCEDURAL' | 'VIDEO' | 'IMAGE' = 'PROCEDURAL';
  private portraitUrls: Partial<Record<'FRIENDLY' | 'HOSTILE', string>> = {};
  private portraitsChecked = false;
  private playToken = 0;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private portraitCanvas: HTMLCanvasElement | null = null;
  private portraitCtx: CanvasRenderingContext2D | null = null;
  private textEl: HTMLElement | null = null;
  private waveBars: HTMLElement[] = [];
  private nextBtn: HTMLButtonElement | null = null;

  constructor(root: HTMLElement, callbacks: CutsceneCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-cutscene-action]');
      if (!btn) return;
      const act = btn.dataset.cutsceneAction;
      if (act === 'skip') {
        this.finish();
      } else if (act === 'next') {
        this.handleNext();
      }
    });
  }

  public isActive(): boolean {
    return this.activeScript !== null;
  }

  public skipIfActive(): boolean {
    if (!this.activeScript) return false;
    this.finish();
    return true;
  }

  public cancel(): void {
    this.playToken += 1;
    this.stopAudio();
    this.activeScript = null;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
  }

  public async play(sceneId: CutsceneId): Promise<void> {
    this.stopAudio();
    this.playToken += 1;
    const token = this.playToken;

    const script = CUTSCENE_SCRIPTS[sceneId];
    this.activeScript = script;
    this.beatIndex = 0;
    this.elapsed = 0;
    this.beatElapsed = 0;
    this.visibleChars = 0;
    this.mediaMode = 'PROCEDURAL';

    this.mountShell(script);
    this.root.classList.remove('hidden');
    this.callbacks.onRadioSquelch(true);

    // Probe optional drop-in AI media in parallel without blocking immediate CRT display
    const [hasMp4, hasJpg, hasPng, hasMp3] = await Promise.all([
      probeAsset(`${ASSET_BASE}/${sceneId}.mp4`, 'video'),
      probeAsset(`${ASSET_BASE}/${sceneId}.jpg`, 'image'),
      probeAsset(`${ASSET_BASE}/${sceneId}.png`, 'image'),
      probeAsset(`${ASSET_BASE}/${sceneId}.mp3`, 'audio'),
    ]);

    if (!this.portraitsChecked) {
      this.portraitsChecked = true;
      const [hasFriendly, hasHostile] = await Promise.all([
        probeAsset(`${ASSET_BASE}/cmd_friendly.png`, 'image'),
        probeAsset(`${ASSET_BASE}/cmd_hostile.png`, 'image'),
      ]);
      if (hasFriendly) this.portraitUrls.FRIENDLY = `${ASSET_BASE}/cmd_friendly.png`;
      if (hasHostile) this.portraitUrls.HOSTILE = `${ASSET_BASE}/cmd_hostile.png`;
    }

    if (token !== this.playToken || !this.activeScript) return;

    const stage = this.root.querySelector<HTMLElement>('[data-role="media-stage"]');
    if (stage) {
      if (hasMp4) {
        this.mediaMode = 'VIDEO';
        stage.innerHTML = `
          <video class="cutscene-media-video" src="${ASSET_BASE}/${sceneId}.mp4" autoplay muted loop playsinline></video>
          <div class="cutscene-media-tint"></div>
        `;
      } else if (hasJpg || hasPng) {
        this.mediaMode = 'IMAGE';
        const imgUrl = hasJpg ? `${ASSET_BASE}/${sceneId}.jpg` : `${ASSET_BASE}/${sceneId}.png`;
        stage.innerHTML = `
          <img class="cutscene-media-img" src="${imgUrl}" alt="${script.operationTitle}" />
          <div class="cutscene-media-tint"></div>
        `;
      }
    }

    this.applyBeatUI();

    if (hasMp3 && !this.callbacks.isMuted()) {
      try {
        const audio = new Audio(`${ASSET_BASE}/${sceneId}.mp3`);
        audio.volume = 0.8;
        this.activeAudio = audio;
        void audio.play().catch(() => {
          // Ignore autoplay restrictions before first gesture
        });
      } catch {
        this.activeAudio = null;
      }
    }
  }

  public syncMute(): void {
    if (this.activeAudio) {
      this.activeAudio.muted = this.callbacks.isMuted();
    }
  }

  private stopAudio(): void {
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio = null;
    }
  }

  private mountShell(script: CutsceneScript): void {
    this.root.innerHTML = `
      <div class="cutscene-frame">
        <div class="cutscene-topbar">
          <div class="cutscene-header-left">
            <span class="cutscene-live-dot"></span>
            <span>${script.header}</span>
          </div>
          <div class="cutscene-header-right">
            <span>EVA UPLINK // CRT-01</span>
            <button class="cutscene-skip-btn" data-cutscene-action="skip">[SKIP BRIEFING]</button>
          </div>
        </div>

        <div class="cutscene-stage-wrap">
          <div class="cutscene-media-stage" data-role="media-stage">
            <canvas class="cutscene-canvas" width="760" height="320"></canvas>
          </div>
          <div class="cutscene-title-overlay">
            <div class="cutscene-op-label">${script.operationTitle}</div>
            <div class="cutscene-beat-dots" data-role="beat-dots"></div>
          </div>
        </div>

        <div class="cutscene-dispatch">
          <div class="cutscene-portrait-box" data-role="portrait-box">
            <canvas class="cutscene-portrait-canvas" width="92" height="92"></canvas>
          </div>
          <div class="cutscene-script-col">
            <div class="cutscene-speaker-bar">
              <div class="cutscene-speaker-id">
                <span data-role="callsign"></span>
                <span class="briefing-sep">//</span>
                <span data-role="role"></span>
              </div>
              <div class="briefing-wave" aria-hidden="true">
                ${Array.from({ length: 16 }, () => '<span class="wave-bar"></span>').join('')}
              </div>
            </div>
            <div class="cutscene-text" data-role="text"></div>
            <div class="cutscene-actions">
              <span class="cutscene-hint">PRESS [ESC] TO SKIP BRIEFING</span>
              <button class="outcome-restart-btn cutscene-cta" data-cutscene-action="next"></button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.canvas = this.root.querySelector<HTMLCanvasElement>('.cutscene-canvas');
    this.ctx = this.canvas?.getContext('2d') ?? null;
    this.portraitCanvas = this.root.querySelector<HTMLCanvasElement>('.cutscene-portrait-canvas');
    this.portraitCtx = this.portraitCanvas?.getContext('2d') ?? null;
    this.textEl = this.root.querySelector<HTMLElement>('[data-role="text"]');
    this.waveBars = Array.from(this.root.querySelectorAll<HTMLElement>('.wave-bar'));
    this.nextBtn = this.root.querySelector<HTMLButtonElement>('[data-cutscene-action="next"]');

    this.applyBeatUI();
  }

  private applyBeatUI(): void {
    if (!this.activeScript) return;
    const beat = this.activeScript.beats[this.beatIndex];
    const isLast = this.beatIndex >= this.activeScript.beats.length - 1;

    this.root.classList.remove('cs-FRIENDLY', 'cs-HOSTILE', 'cs-EVA');
    this.root.classList.add(`cs-${beat.speaker}`);

    const callsignEl = this.root.querySelector<HTMLElement>('[data-role="callsign"]');
    const roleEl = this.root.querySelector<HTMLElement>('[data-role="role"]');
    const dotsEl = this.root.querySelector<HTMLElement>('[data-role="beat-dots"]');
    const portraitBox = this.root.querySelector<HTMLElement>('[data-role="portrait-box"]');

    if (callsignEl) callsignEl.textContent = beat.callsign;
    if (roleEl) roleEl.textContent = beat.role;
    if (this.nextBtn) {
      this.nextBtn.textContent = isLast ? `[ ${this.activeScript.ctaLabel} ]` : '[ NEXT TRANSMISSION >> ]';
    }
    if (dotsEl) {
      dotsEl.innerHTML = this.activeScript.beats
        .map((_, idx) => `<span class="beat-dot ${idx === this.beatIndex ? 'active' : ''}"></span>`)
        .join('');
    }

    // Use drop-in portrait image if present, otherwise procedural CRT canvas
    if (portraitBox) {
      const dropInUrl =
        beat.speaker === 'FRIENDLY'
          ? this.portraitUrls.FRIENDLY
          : beat.speaker === 'HOSTILE'
            ? this.portraitUrls.HOSTILE
            : undefined;
      if (dropInUrl) {
        portraitBox.innerHTML = `<img class="cutscene-portrait-img" src="${dropInUrl}" alt="${beat.callsign}" />`;
        this.portraitCanvas = null;
        this.portraitCtx = null;
      } else if (!this.portraitCanvas) {
        portraitBox.innerHTML = `<canvas class="cutscene-portrait-canvas" width="92" height="92"></canvas>`;
        this.portraitCanvas = portraitBox.querySelector<HTMLCanvasElement>('.cutscene-portrait-canvas');
        this.portraitCtx = this.portraitCanvas?.getContext('2d') ?? null;
      }
    }

    this.beatElapsed = 0;
    this.visibleChars = 0;
    if (this.textEl) {
      this.textEl.innerHTML = '<span class="tw-cursor">█</span>';
    }
  }

  private handleNext(): void {
    if (!this.activeScript) return;
    const beat = this.activeScript.beats[this.beatIndex];
    const fullText = beat.lines.join(' ');
    if (this.visibleChars < fullText.length) {
      this.visibleChars = fullText.length;
      if (this.textEl) this.textEl.textContent = fullText;
      return;
    }

    if (this.beatIndex < this.activeScript.beats.length - 1) {
      this.beatIndex += 1;
      this.callbacks.onRadioSquelch(true);
      this.applyBeatUI();
    } else {
      this.finish();
    }
  }

  private finish(): void {
    if (!this.activeScript) return;
    const finishedId = this.activeScript.id;
    this.stopAudio();
    this.activeScript = null;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    this.callbacks.onRadioSquelch(false);
    this.callbacks.onComplete(finishedId);
  }

  public update(dt: number): void {
    if (!this.activeScript) return;
    this.elapsed += dt;
    this.beatElapsed += dt;

    const beat = this.activeScript.beats[this.beatIndex];
    const fullText = beat.lines.join(' ');
    const isTyping = this.visibleChars < fullText.length;

    if (isTyping && this.textEl) {
      const target = Math.min(fullText.length, Math.floor(this.beatElapsed * 52));
      if (target !== this.visibleChars) {
        this.visibleChars = target;
        this.textEl.textContent = fullText.slice(0, this.visibleChars);
        const cur = document.createElement('span');
        cur.className = 'tw-cursor';
        cur.textContent = '█';
        this.textEl.appendChild(cur);
      }
    }

    for (let i = 0; i < this.waveBars.length; i += 1) {
      const bar = this.waveBars[i];
      if (isTyping) {
        const amp =
          0.2 +
          0.8 * Math.abs(Math.sin(this.elapsed * (10 + i * 1.4) + i) * Math.cos(this.elapsed * 6.5 + i));
        bar.style.height = `${Math.max(2, Math.round(amp * 13))}px`;
      } else {
        bar.style.height = '2px';
      }
    }

    if (this.mediaMode === 'PROCEDURAL' && this.ctx && this.canvas) {
      this.renderProceduralStage(this.ctx, this.canvas.width, this.canvas.height, this.activeScript, beat);
    }

    if (this.portraitCtx && this.portraitCanvas) {
      this.renderProceduralPortrait(
        this.portraitCtx,
        this.portraitCanvas.width,
        this.portraitCanvas.height,
        beat.speaker,
        isTyping
      );
    }
  }

  private renderProceduralStage(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    script: CutsceneScript,
    beat: CutsceneBeat
  ): void {
    const isHostile = beat.speaker === 'HOSTILE';
    const primary = isHostile ? '#FF3333' : '#33FF66';
    const rgb = isHostile ? '255, 51, 51' : '51, 255, 102';

    ctx.fillStyle = isHostile ? '#0D0606' : '#050C07';
    ctx.fillRect(0, 0, w, h);

    // Tactical grid
    ctx.strokeStyle = `rgba(${rgb}, 0.08)`;
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }

    // Rotating orbital wireframe radar sphere on left/center
    const cx = w * 0.5;
    const cy = h * 0.5;
    const rad = Math.min(w, h) * 0.38;

    ctx.save();
    ctx.strokeStyle = `rgba(${rgb}, 0.2)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 0.65, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating longitude wireframe rings
    for (let i = 0; i < 3; i += 1) {
      const phase = this.elapsed * 0.45 + (i * Math.PI) / 3;
      const rx = Math.max(8, Math.abs(Math.cos(phase)) * rad);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, rad, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Radar sweep beam
    const ang = (this.elapsed * 1.1) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, rad * 1.15, ang - 0.42, ang);
    ctx.closePath();
    ctx.fillStyle = `rgba(${rgb}, 0.14)`;
    ctx.fill();
    ctx.restore();

    // Render live mission sector topology schematic inside stage
    if (script.missionIndex) {
      const m = MISSIONS[script.missionIndex];
      const padX = 110;
      const padY = 58;
      const mapW = w - padX * 2;
      const mapH = h - padY * 2;

      ctx.save();
      // Corridors
      ctx.strokeStyle = `rgba(${rgb}, 0.34)`;
      ctx.lineWidth = 1.6;
      const seen = new Set<string>();
      for (const id of m.sectorOrder) {
        const s = m.sectors[id];
        if (!s) continue;
        for (const nbId of s.connections) {
          const key = id < nbId ? `${id}:${nbId}` : `${nbId}:${id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const nb = m.sectors[nbId];
          if (!nb) continue;
          ctx.beginPath();
          ctx.moveTo(padX + s.x * mapW, padY + s.y * mapH);
          ctx.lineTo(padX + nb.x * mapW, padY + nb.y * mapH);
          ctx.stroke();
        }
      }

      // Nodes
      for (const id of m.sectorOrder) {
        const s = m.sectors[id];
        if (!s) continue;
        const nx = padX + s.x * mapW;
        const ny = padY + s.y * mapH;
        const nodeCol =
          s.owner === 'PLAYER' ? '#33FF66' : s.owner === 'ENEMY' ? '#FF3333' : '#FFB000';
        ctx.fillStyle = '#070C08';
        ctx.strokeStyle = nodeCol;
        ctx.shadowColor = nodeCol;
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(nx, ny, id === m.enemyHqSectorId || id === m.playerHqSectorId ? 15 : 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.fillStyle = nodeCol;
        ctx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(id, nx, ny + 24);
      }
      ctx.restore();
    } else {
      // Victory orbital all-clear rings
      ctx.save();
      ctx.fillStyle = '#33FF66';
      ctx.shadowColor = '#33FF66';
      ctx.shadowBlur = 14;
      ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('THEATER SECURED // ALL SECTORS GREEN', cx, cy + 5);
      ctx.restore();
    }

    // Horizontal scan sweep line
    const scanY = ((this.elapsed * 75) % (h + 30)) - 15;
    ctx.fillStyle = `rgba(${rgb}, 0.22)`;
    ctx.fillRect(0, scanY, w, 3);

    // Subtle telemetry metadata
    ctx.fillStyle = primary;
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`ORBITAL SAT-01 // ${script.operationTitle}`, 16, 22);
    ctx.textAlign = 'right';
    ctx.fillText('PROCEDURAL CRT FEED', w - 16, 22);
  }

  private renderProceduralPortrait(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    speaker: 'FRIENDLY' | 'HOSTILE' | 'EVA',
    isTalking: boolean
  ): void {
    const color = speaker === 'HOSTILE' ? '#FF3333' : '#33FF66';
    ctx.fillStyle = speaker === 'HOSTILE' ? '#140707' : '#061109';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.54);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;
    ctx.lineWidth = 1.8;

    const talk = isTalking ? Math.abs(Math.sin(this.elapsed * 18)) * 3 : 0;

    if (speaker === 'FRIENDLY') {
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.moveTo(-30, 40);
      ctx.lineTo(-24, 16);
      ctx.lineTo(-10, 10);
      ctx.lineTo(10, 10);
      ctx.lineTo(24, 16);
      ctx.lineTo(30, 40);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-12, -12);
      ctx.lineTo(-11, 5);
      ctx.lineTo(-4, 12);
      ctx.lineTo(4, 12);
      ctx.lineTo(11, 5);
      ctx.lineTo(12, -12);
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-17, -12);
      ctx.lineTo(-14, -27);
      ctx.lineTo(14, -27);
      ctx.lineTo(17, -12);
      ctx.closePath();
      ctx.fillStyle = 'rgba(51, 255, 102, 0.28)';
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.fillRect(-8, -6, 5, 2.2);
      ctx.fillRect(3, -6, 5, 2.2);
      ctx.fillRect(-4, 4, 8, 1.8 + talk);
    } else if (speaker === 'HOSTILE') {
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.moveTo(-32, 40);
      ctx.lineTo(-26, 15);
      ctx.lineTo(-14, 9);
      ctx.lineTo(14, 9);
      ctx.lineTo(26, 15);
      ctx.lineTo(32, 40);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-15, -14);
      ctx.lineTo(-11, 8);
      ctx.lineTo(0, 14);
      ctx.lineTo(11, 8);
      ctx.lineTo(15, -14);
      ctx.lineTo(9, -28);
      ctx.lineTo(-9, -28);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#FF5555';
      ctx.fillRect(-10, -8, 20, 4);
      for (let i = -2; i <= 2; i += 1) {
        ctx.fillRect(i * 3.5 - 1, 3, 2, 2 + (isTalking ? Math.abs(Math.sin(this.elapsed * 20 + i)) * 3.5 : 0));
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, -3, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = this.elapsed * 1.3 + (i * Math.PI) / 3;
        const px = Math.cos(a) * 13;
        const py = -3 + Math.sin(a) * 13;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -3, 4 + talk, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }
  }
}
