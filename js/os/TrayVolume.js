import { SOUNDS, audioMixer, playSound } from './AudioMixer.js';
import { blurAllWindows, getSafeViewportBounds, onViewportResize, registerDismissiblePopup } from './windowManager.js';

// Handles the taskbar volume icon and popup slider
export class TrayVolume {
    constructor() {
        this.trayBtn = document.getElementById("tray-volume-btn");
        this.trayIcon = this.trayBtn?.querySelector(".tray-icon");
        this.popup = document.getElementById("xp-volume-popup");
        this.slider = document.getElementById("xp-volume-slider");
        this.muteCheckbox = document.getElementById("xp-volume-mute");
    }

    init() {
        audioMixer.subscribe((state) => this.syncUI(state));

        this.trayBtn?.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.popup?.hidden) {
                blurAllWindows();
                this.open({ focusSlider: e.detail === 0 });
            } else {
                this.close();
            }
        });

        this.popup?.addEventListener("pointerdown", (e) => e.stopPropagation());
        this.bindThumbHover();

        this.slider?.addEventListener("input", () => {
            audioMixer.setState({ volume: Number(this.slider.value) || 0 });
        });

        this.slider?.addEventListener("change", () => {
            playSound(SOUNDS.DING);
        });

        this.muteCheckbox?.addEventListener("change", () => {
            audioMixer.setState({ muted: Boolean(this.muteCheckbox.checked) });
        });

        onViewportResize(() => {
            if (this.isOpen()) this.positionPopup();
        });

        registerDismissiblePopup({
            isOpen: () => this.isOpen(),
            containsTarget: (target) => this.containsTarget(target),
            onClose: () => this.close(),
            capture: true
        });
    }

    isOpen() {
        return Boolean(this.popup && !this.popup.hidden);
    }

    containsTarget(target) {
        return Boolean(this.popup?.contains(target) || this.trayBtn?.contains(target));
    }

    syncUI({ volume, muted, effectivelyMuted }) {
        if (this.slider) {
            this.slider.value = String(volume);
        }
        if (this.muteCheckbox) {
            this.muteCheckbox.checked = muted;
        }
        if (this.trayIcon) {
            this.trayIcon.src = effectivelyMuted
                ? "assets/system/tray_volume_muted.png"
                : "assets/system/tray_volume.png";
        }
        if (this.trayBtn) {
            this.trayBtn.title = effectivelyMuted ? "Volume (Muted)" : "Volume";
        }
    }

    bindThumbHover() {
        if (!this.slider) return;
        const thumbHeight = 11;
        const updateHover = (e) => {
            const rect = this.slider.getBoundingClientRect();
            const min = Number(this.slider.min) || 0;
            const max = Number(this.slider.max) || 0;
            const val = Number(this.slider.value) || 0;
            const ratio = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
            const thumbTop = rect.top + Math.max(0, rect.height - thumbHeight) * (1 - ratio);
            const isOverThumb = (
                e.clientX >= rect.left &&
                e.clientX <= rect.right &&
                e.clientY >= thumbTop &&
                e.clientY <= thumbTop + thumbHeight
            );
            this.slider.classList.toggle("is-thumb-hover", isOverThumb);
        };
        const clearHover = () => this.slider.classList.remove("is-thumb-hover");
        this.slider.addEventListener("pointermove", updateHover);
        this.slider.addEventListener("pointerup", updateHover);
        this.slider.addEventListener("pointerleave", clearHover);
        this.slider.addEventListener("pointercancel", clearHover);
    }

    positionPopup() {
        if (!this.popup || !this.trayBtn) return;
        const btnRect = this.trayBtn.getBoundingClientRect();
        const bounds = getSafeViewportBounds();
        const popupWidth = this.popup.offsetWidth || 81;
        const left = Math.max(
            bounds.left + 4,
            Math.min(btnRect.left + (btnRect.width - popupWidth) / 2, bounds.right - popupWidth - 4)
        );
        this.popup.style.left = `${Math.round(left)}px`;
        this.popup.style.right = "auto";
    }

    open({ focusSlider = false } = {}) {
        if (!this.popup || !this.trayBtn) return;
        this.popup.hidden = false;
        this.trayBtn.classList.add("active");
        this.trayBtn.setAttribute("aria-expanded", "true");
        this.positionPopup();
        if (focusSlider) {
            this.slider?.focus({ preventScroll: true });
        }
    }

    close() {
        if (!this.popup) return;
        this.slider?.classList.remove("is-thumb-hover");
        this.popup.hidden = true;
        this.trayBtn?.classList.remove("active");
        this.trayBtn?.setAttribute("aria-expanded", "false");
    }
}
