import { XPWindow } from '../os/XPWindow.js';
import { define } from '../os/AppHost.js';
import { openExternalUrl, showErrorDialog, showShellAbout } from '../os/DialogManager.js';
import { SOUNDS, playSound } from '../os/AudioMixer.js';

// Shared XP window wrapper for local iframe programs
export class IframeAppWindow extends XPWindow {
    constructor({ id, winEl, frameId, url, aboutKey = null, resizable = true, maximizable = true }) {
        // Embedded programs render their own status bars
        super({ id, winEl, resizable, maximizable, statusBar: false });
        this.frameEl = document.getElementById(frameId);
        this.appUrl = url;
        this.aboutKey = aboutKey;

        // Forward iframe clicks so parent popups and menus dismiss
        this.onFramePointerDown = (event) => {
            const frameEl = this.frameEl;
            if (!frameEl) return;
            try { frameEl.contentWindow?.focus?.(); } catch { /* ignore */ }
            const rect = frameEl.getBoundingClientRect();
            const EventCtor = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
            frameEl.dispatchEvent(new EventCtor("pointerdown", {
                bubbles: true,
                cancelable: true,
                button: event.button,
                buttons: event.buttons,
                clientX: rect.left + event.clientX,
                clientY: rect.top + event.clientY
            }));
        };

        this.frameEl?.addEventListener("load", () => this.handleFrameLoad());
    }

    handleFrameLoad() {
        const cw = this.frameEl?.contentWindow;
        if (!cw || !this.frameEl?.getAttribute("src")) return;
        try {
            cw.close = () => this.close();
            cw.open = (href) => {
                openExternalUrl(href, "", { ownerId: this.id, focusTarget: cw });
                return null;
            };
            cw.showErrorDialog = ({ title = "Error", message } = {}) => {
                showErrorDialog({ title, message, ownerId: this.id });
            };
            cw.playErrorSound = () => playSound(SOUNDS.CRITICAL_STOP);
            cw.playExclamationSound = () => playSound(SOUNDS.EXCLAMATION);
            if (this.aboutKey) {
                cw.showAboutDialog = () => showShellAbout(this.aboutKey, this.id);
            }
            cw.removeEventListener("pointerdown", this.onFramePointerDown, true);
            cw.addEventListener("pointerdown", this.onFramePointerDown, true);
            cw.focus();
        } catch {
            // Ignore cross-origin frame access
        }
        this.onFrameLoad(cw);
    }

    onFrameLoad() {}

    clearMenuBar() {
        for (const menuBarEl of this.winEl.querySelectorAll(".xp-menubar")) {
            menuBarEl._xpMenuBar?.destroy();
            menuBarEl.remove();
        }
    }

    onBlur() {
        this.winEl.querySelector(".xp-menubar")?._xpMenuBar?.close();
    }

    onClose() {
        this.clearMenuBar();
        try {
            this.frameEl?.contentWindow?.removeEventListener("pointerdown", this.onFramePointerDown, true);
        } catch {
            // Ignore cross-origin frame access
        }
        this.frameEl?.removeAttribute("src");
    }

    prepareFrame() {
        if (this.frameEl && this.frameEl.getAttribute("src") !== this.appUrl) {
            this.clearMenuBar();
            this.frameEl.setAttribute("src", this.appUrl);
        }
    }
}

export function defineIframeApp(id, create) {
    define({
        id,
        create,
        activate: (instance) => instance.prepareFrame(),
        closeBehavior: "hide"
    });
}
