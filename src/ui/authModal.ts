import {
  getSavedCallsign,
  isSupabaseConfigured,
  signInWithEmail,
  signUpWithEmail,
  type AuthProfile,
} from '../services/supabase';

export interface AuthModalCallbacks {
  onAuthenticated: (profile: AuthProfile) => void;
  onUiClick?: (freq?: number) => void;
}

type AuthMode = 'SIGN_IN' | 'SIGN_UP';

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export class AuthModalController {
  private root: HTMLElement;
  private callbacks: AuthModalCallbacks;
  private open = false;
  private mode: AuthMode = 'SIGN_IN';
  private busy = false;
  private statusMsg = '';
  private statusKind: 'INFO' | 'ERROR' | 'SUCCESS' = 'INFO';
  private emailDraft = '';
  private callsignDraft = '';

  constructor(root: HTMLElement, callbacks: AuthModalCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.callsignDraft = getSavedCallsign();

    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) {
        this.close();
        return;
      }
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-auth-action]');
      if (!btn) return;
      const act = btn.dataset.authAction;
      if (act === 'close') {
        this.callbacks.onUiClick?.(520);
        this.close();
      } else if (act === 'tab-signin') {
        this.callbacks.onUiClick?.(640);
        this.mode = 'SIGN_IN';
        this.statusMsg = '';
        this.render();
      } else if (act === 'tab-signup') {
        this.callbacks.onUiClick?.(640);
        this.mode = 'SIGN_UP';
        this.statusMsg = '';
        this.render();
      }
    });

    this.root.addEventListener('submit', (e) => {
      const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-auth-form]');
      if (!form) return;
      e.preventDefault();
      void this.handleSubmit(form);
    });
  }

  public isOpen(): boolean {
    return this.open;
  }

  public show(initialMode: AuthMode = 'SIGN_IN'): void {
    this.open = true;
    this.mode = initialMode;
    this.busy = false;
    this.statusMsg = '';
    this.statusKind = 'INFO';
    if (!this.callsignDraft) {
      this.callsignDraft = getSavedCallsign();
    }
    this.root.classList.remove('hidden');
    this.render();
  }

  public close(): void {
    this.open = false;
    this.busy = false;
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
  }

  public handleEscape(): boolean {
    if (!this.open) return false;
    this.close();
    return true;
  }

  private async handleSubmit(form: HTMLFormElement): Promise<void> {
    if (this.busy) return;
    const fd = new FormData(form);
    const email = String(fd.get('email') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    const callsign = String(fd.get('callsign') ?? '').trim();

    this.emailDraft = email;
    if (callsign) this.callsignDraft = callsign;

    if (!email || !password) {
      this.statusKind = 'ERROR';
      this.statusMsg = 'EMAIL AND PASSPHRASE ARE REQUIRED.';
      this.render();
      return;
    }

    this.busy = true;
    this.statusKind = 'INFO';
    this.statusMsg =
      this.mode === 'SIGN_IN' ? 'AUTHENTICATING TERMINAL UPLINK...' : 'REGISTERING COMMAND CALLSIGN...';
    this.render();

    if (this.mode === 'SIGN_IN') {
      const res = await signInWithEmail(email, password);
      this.busy = false;
      if (res.ok && res.profile) {
        this.callbacks.onUiClick?.(780);
        this.close();
        this.callbacks.onAuthenticated(res.profile);
        return;
      }
      this.statusKind = 'ERROR';
      this.statusMsg = res.error ?? 'AUTHENTICATION FAILED.';
      this.render();
      return;
    }

    const res = await signUpWithEmail(email, password, callsign);
    this.busy = false;
    if (res.ok && res.profile) {
      this.callbacks.onUiClick?.(780);
      this.close();
      this.callbacks.onAuthenticated(res.profile);
      return;
    }
    if (res.ok && res.needsEmailConfirmation) {
      this.callbacks.onUiClick?.(720);
      this.statusKind = 'SUCCESS';
      this.statusMsg =
        'CALLSIGN REGISTERED — CHECK YOUR EMAIL TO CONFIRM UPLINK, THEN SIGN IN.';
      this.mode = 'SIGN_IN';
      this.render();
      return;
    }

    this.statusKind = 'ERROR';
    this.statusMsg = res.error ?? 'REGISTRATION FAILED.';
    this.render();
  }

  private render(): void {
    const offlineBanner = !isSupabaseConfigured
      ? `<div class="auth-status error">SUPABASE CREDENTIALS NOT CONFIGURED — GUEST PLAY ONLY.</div>`
      : '';

    const statusHtml = this.statusMsg
      ? `<div class="auth-status ${this.statusKind.toLowerCase()}">${escapeHtml(this.statusMsg)}</div>`
      : '';

    const callsignField =
      this.mode === 'SIGN_UP'
        ? `
          <label class="auth-field">
            <span class="auth-label">COMMANDER CALLSIGN (2&ndash;20 CHARS)</span>
            <input
              class="auth-input"
              type="text"
              name="callsign"
              maxlength="20"
              minlength="2"
              required
              autocomplete="nickname"
              placeholder="VIPER-01"
              value="${escapeHtml(this.callsignDraft)}"
              ${this.busy ? 'disabled' : ''}
            />
          </label>
        `
        : '';

    this.root.innerHTML = `
      <div class="auth-card" role="dialog" aria-modal="true" aria-label="Terminal Uplink Authentication">
        <div class="auth-header">
          <div>
            <div class="title-kicker">OPTIONAL CLOUD UPLINK // ZERO LOGIN WALL</div>
            <h2 class="title-modal-heading">TERMINAL UPLINK AUTH</h2>
          </div>
          <button class="title-back-btn" type="button" data-auth-action="close">[ &times; CLOSE ]</button>
        </div>

        <div class="auth-tabs" role="tablist">
          <button
            type="button"
            class="auth-tab ${this.mode === 'SIGN_IN' ? 'active' : ''}"
            data-auth-action="tab-signin"
          >SIGN IN</button>
          <button
            type="button"
            class="auth-tab ${this.mode === 'SIGN_UP' ? 'active' : ''}"
            data-auth-action="tab-signup"
          >REGISTER CALLSIGN</button>
        </div>

        ${offlineBanner}
        ${statusHtml}

        <form class="auth-form" data-auth-form>
          ${callsignField}
          <label class="auth-field">
            <span class="auth-label">EMAIL ADDRESS</span>
            <input
              class="auth-input"
              type="email"
              name="email"
              required
              autocomplete="email"
              placeholder="commander@bunker.mil"
              value="${escapeHtml(this.emailDraft)}"
              ${this.busy ? 'disabled' : ''}
            />
          </label>
          <label class="auth-field">
            <span class="auth-label">PASSPHRASE</span>
            <input
              class="auth-input"
              type="password"
              name="password"
              minlength="6"
              required
              autocomplete="${this.mode === 'SIGN_IN' ? 'current-password' : 'new-password'}"
              placeholder="••••••••"
              ${this.busy ? 'disabled' : ''}
            />
          </label>

          <div class="auth-actions">
            <button type="button" class="outcome-secondary-btn" data-auth-action="close">
              CONTINUE AS GUEST
            </button>
            <button
              type="submit"
              class="outcome-restart-btn"
              ${this.busy || !isSupabaseConfigured ? 'disabled' : ''}
            >
              ${
                this.busy
                  ? 'TRANSMITTING...'
                  : this.mode === 'SIGN_IN'
                    ? '[ AUTHENTICATE UPLINK ]'
                    : '[ CREATE CALLSIGN ]'
              }
            </button>
          </div>
        </form>
      </div>
    `;
  }
}
