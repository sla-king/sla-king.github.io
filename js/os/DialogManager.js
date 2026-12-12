import { XPWindow } from './XPWindow.js';
import { getWindowIdForElement, registerDismissiblePopup } from './windowManager.js';
import { SOUNDS, playSound } from './AudioMixer.js';

const SHELL_ABOUT_DEFAULTS = {
    title: "About Windows",
    product: "Microsoft \u00ae Windows",
    version: "Version 5.1 (Build 2600.xpsp.080413-2111 : Service Pack 3)",
    copyright: "Copyright \u00a9 2007 Microsoft Corporation",
    icon: null,
    credits: "",
    repoLabel: "",
    repoUrl: "",
    licenseLabel: "End-User License Agreement",
    licenseUrl: ""
};

const SHELL_ABOUT_APPS = {
    windows: {},
    notepad: {
        title: "About Notepad",
        product: "Microsoft \u00ae Notepad",
        icon: "assets/apps/notepad.png"
    },
    minesweeper: {
        title: "About Minesweeper",
        product: "Microsoft \u00ae Minesweeper",
        version: "Version 1.0+",
        copyright: "Minesweeper clone by Jon Ziebell",
        icon: "assets/apps/minesweeper.png",
        credits: "GitHub: ",
        repoLabel: "github.com/ziebelje/minesweeper",
        repoUrl: "https://github.com/ziebelje/minesweeper"
    },
    solitaire: {
        title: "About Solitaire",
        product: "Microsoft \u00ae Solitaire",
        version: "Version 1.0+",
        copyright: "Solitaire clone by Radovan Janjic",
        icon: "assets/apps/solitaire.png",
        credits: "GitHub: ",
        repoLabel: "github.com/rjanjic/js-solitaire",
        repoUrl: "https://github.com/rjanjic/js-solitaire/tree/master",
        licenseLabel: "MIT License",
        licenseUrl: "https://github.com/rjanjic/js-solitaire/blob/master/LICENSE"
    },
    paint: {
        title: "About Paint",
        product: "Microsoft \u00ae Paint",
        version: "Version 1.0+",
        copyright: "MS Paint clone by Isaiah Odhner",
        icon: "assets/apps/paint.png",
        credits: "GitHub: ",
        repoLabel: "github.com/1j01/jspaint",
        repoUrl: "https://github.com/1j01/jspaint",
        licenseLabel: "MIT License",
        licenseUrl: "https://github.com/1j01/jspaint/blob/master/LICENSE.txt"
    }
};

// Handles modal dialogs and external link confirmation popups
class DialogManager {
    constructor() {
        this.errorWin = null;
        this.linkWin = null;
        this.aboutIeWin = null;
        this.aboutWin = null;
        this.errorIcon = null;
        this.errorMessage = null;
        this.errorOkBtn = null;
        this.errorCloseHandler = null;

        this.linkIcon = null;
        this.linkMessage = null;
        this.linkVisitBtn = null;
        this.aboutIeOkBtn = null;
        this.aboutWinIcon = null;
        this.aboutWinProduct = null;
        this.aboutWinVersion = null;
        this.aboutWinCopyright = null;
        this.aboutWinCredits = null;
        this.aboutWinLicenseLink = null;
        this.aboutWinOkBtn = null;
        this.aboutWinLicenseUrl = "";
        this.pendingLinkUrl = "";
        this.linkFocusTarget = null;
        this.linkOwnerId = null;
        this.linkFrames = new Set();
        this.externalLinks = {};
        this.initialized = false;
    }

    init({ externalLinks } = {}) {
        if (externalLinks) {
            this.externalLinks = externalLinks;
        }
        if (this.initialized) return;
        this.initialized = true;

        this.initErrorDialog();
        this.initLinkDialog();
        this.initAboutIeDialog();
        this.initShellAboutDialog();
        this.initFrameLinkListener();
    }

    initModalDialog({ winId, windowElId, okBtnId, onClose = null }) {
        const windowEl = document.getElementById(windowElId);
        if (!windowEl) return { win: null, okBtn: null };

        const okBtn = document.getElementById(okBtnId);
        const win = new XPWindow({
            id: winId,
            winEl: windowEl,
            resizable: false,
            maximizable: false,
            showInTaskbar: false
        });
        win.onBlockedFocus = () => okBtn?.focus();
        if (onClose) win.onClose = onClose;

        okBtn?.addEventListener("click", () => win.close());
        windowEl.addEventListener("keydown", (e) => {
            if (e.key === "Escape" || e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                win.close();
            }
        });
        return { win, okBtn };
    }

    initErrorDialog() {
        this.errorIcon = document.querySelector("#xp-error-window .xp-error-icon");
        this.errorMessage = document.getElementById("xp-error-message");
        const { win, okBtn } = this.initModalDialog({
            winId: "xp-error",
            windowElId: "xp-error-window",
            okBtnId: "xp-error-ok",
            onClose: (ownerId) => {
                const cb = this.errorCloseHandler;
                this.errorCloseHandler = null;
                cb?.(ownerId);
            }
        });
        this.errorWin = win;
        this.errorOkBtn = okBtn;
    }

    initLinkDialog() {
        const linkWindowEl = document.getElementById("xp-link-window");
        if (!linkWindowEl) return;

        this.linkIcon = document.getElementById("xp-link-icon");
        this.linkMessage = document.getElementById("xp-link-message");
        this.linkVisitBtn = document.getElementById("xp-link-visit");
        const linkCancelBtn = document.getElementById("xp-link-cancel");

        this.linkWin = new XPWindow({
            id: "xp-link",
            winEl: linkWindowEl,
            resizable: false,
            maximizable: false,
            showInTaskbar: false
        });
        this.linkWin.onBlockedFocus = () => this.linkVisitBtn?.focus();
        this.linkWin.onClose = () => {
            this.linkOwnerId = null;
            this.restoreLinkFocus();
        };

        linkCancelBtn?.addEventListener("click", () => this.linkWin.close());
        this.linkVisitBtn?.addEventListener("click", () => {
            const url = this.pendingLinkUrl;
            this.linkWin.close();
            if (!url) return;
            if (url.startsWith("mailto:")) {
                window.location.href = url;
            } else {
                window.open(url, "_blank", "noopener,noreferrer");
            }
        });

        linkWindowEl.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                this.linkWin.close();
            }
        });

        registerDismissiblePopup({
            isOpen: () => this.linkWin.isVisible() && !this.linkOwnerId,
            containsTarget: (target) => linkWindowEl.contains(target),
            onClose: () => this.linkWin.close(),
            capture: true
        });
    }

    captureLinkFocusTarget(focusTarget, ownerId) {
        if (focusTarget) return focusTarget;

        const active = document.activeElement;
        if (!active || active === document.body) return null;
        if (ownerId && getWindowIdForElement(active) !== ownerId) return null;
        return active;
    }

    restoreLinkFocus() {
        const target = this.linkFocusTarget;
        this.linkFocusTarget = null;
        if (!target) return;

        requestAnimationFrame(() => {
            let element = null;
            let contentWindow = null;

            if (target instanceof Element) {
                if (target.isConnected) element = target;
                if (target.tagName === "IFRAME") contentWindow = target.contentWindow;
            } else if (target?.document?.defaultView) {
                contentWindow = target.document.defaultView;
            } else if (typeof target?.focus === "function") {
                contentWindow = target;
            }

            if (element) {
                try { element.focus?.({ preventScroll: true }); } catch { element.focus?.(); }
            }
            if (contentWindow) {
                try { contentWindow.focus?.(); } catch { /* ignore */ }
            }
        });
    }

    initAboutIeDialog() {
        const { win, okBtn } = this.initModalDialog({
            winId: "xp-about-ie",
            windowElId: "xp-about-ie-window",
            okBtnId: "xp-about-ie-ok"
        });
        this.aboutIeWin = win;
        this.aboutIeOkBtn = okBtn;
    }

    initShellAboutDialog() {
        this.aboutWinIcon = document.getElementById("xp-about-win-icon");
        this.aboutWinProduct = document.getElementById("xp-about-win-product");
        this.aboutWinVersion = document.getElementById("xp-about-win-version");
        this.aboutWinCopyright = document.getElementById("xp-about-win-copyright");
        this.aboutWinCredits = document.getElementById("xp-about-win-credits");
        this.aboutWinLicenseLink = document.getElementById("xp-about-win-license-link");
        const { win, okBtn } = this.initModalDialog({
            winId: "xp-about-win",
            windowElId: "xp-about-win-window",
            okBtnId: "xp-about-win-ok"
        });
        this.aboutWin = win;
        this.aboutWinOkBtn = okBtn;

        this.aboutWinLicenseLink?.addEventListener("click", (e) => {
            e.preventDefault();
            if (!this.aboutWinLicenseUrl) return;
            openExternalUrl(this.aboutWinLicenseUrl, this.aboutWinLicenseLink.textContent || "", "xp-about-win");
        });
    }

    registerLinkFrame(frameEl) {
        if (!frameEl) return () => {};
        this.linkFrames.add(frameEl);
        return () => this.linkFrames.delete(frameEl);
    }

    initFrameLinkListener() {
        window.addEventListener("message", (e) => {
            if (e.data?.type !== "xp-open-link") return;
            let sourceFrame = null;
            for (const frame of this.linkFrames) {
                if (frame.contentWindow === e.source) {
                    sourceFrame = frame;
                    break;
                }
            }
            if (!sourceFrame) return;

            openExternalUrl(
                e.data.href,
                typeof e.data.text === "string" ? e.data.text : "",
                {
                    ownerId: getWindowIdForElement(sourceFrame),
                    focusTarget: sourceFrame
                }
            );
        });
    }

    resolveLinkTarget(href, label) {
        const lower = href.toLowerCase();
        for (const entry of Object.values(this.externalLinks)) {
            if ((entry.matchPrefix && lower.startsWith(entry.matchPrefix)) ||
                (entry.matchHost && lower.includes(entry.matchHost))) {
                return { ...entry, url: href };
            }
        }
        return {
            name: label || href,
            buttonText: "Visit Link",
            icon: "assets/apps/internet_explorer.png",
            url: href
        };
    }

    showError({
        title = "Address Bar",
        message,
        ownerId,
        onAfterClose = null,
        icon = "assets/system/dialog_error.png",
        sound = SOUNDS.CRITICAL_STOP
    }) {
        this.init();
        if (!this.errorWin || !this.errorMessage) return;

        this.errorCloseHandler = onAfterClose;
        this.errorWin.setTitle(title);
        if (this.errorIcon) {
            this.errorIcon.hidden = !icon;
            if (icon) this.errorIcon.src = icon;
        }
        this.errorMessage.textContent = message;
        this.errorWin.open({ ownerId });
        this.errorWin.center();
        if (sound) playSound(sound);
        requestAnimationFrame(() => this.errorOkBtn?.focus());
    }

    showAddressError(target, ownerId, onAfterClose = null) {
        this.showError({
            title: "Address Bar",
            message: `Windows cannot find '${target}'. Check the spelling and try again, or try searching for the item by clicking the Start button and then clicking Search.`,
            ownerId,
            onAfterClose
        });
    }

    openLink(targetOrKey, ownerId = null, focusTarget = null) {
        this.init();
        const target = typeof targetOrKey === "string" ? this.externalLinks[targetOrKey] : targetOrKey;
        if (!target || !this.linkWin) return;

        this.linkFocusTarget = this.captureLinkFocusTarget(focusTarget, ownerId);
        this.linkOwnerId = ownerId || null;
        this.pendingLinkUrl = target.url;
        if (this.linkIcon) this.linkIcon.src = target.icon;
        if (this.linkMessage) this.linkMessage.textContent = `Are you sure you want to open "${target.url}"?`;
        if (this.linkVisitBtn) this.linkVisitBtn.textContent = target.buttonText;

        this.linkWin.open(ownerId ? { ownerId } : {});
        this.linkWin.center();
        playSound(SOUNDS.EXCLAMATION);
        requestAnimationFrame(() => this.linkVisitBtn?.focus());
    }

    showAboutIe(ownerId) {
        this.init();
        if (!this.aboutIeWin) return;

        this.aboutIeWin.open({ ownerId });
        this.aboutIeWin.center();
        requestAnimationFrame(() => this.aboutIeOkBtn?.focus());
    }

    showShellAbout(appKey, ownerId) {
        this.init();
        const appCfg = SHELL_ABOUT_APPS[appKey];
        if (!appCfg || !this.aboutWin) return;
        const cfg = { ...SHELL_ABOUT_DEFAULTS, ...appCfg };

        const setText = (el, value) => {
            if (!el) return;
            el.textContent = value || "";
            el.hidden = !value;
        };

        this.aboutWin.setTitle(cfg.title || "");
        setText(this.aboutWinProduct, cfg.product);
        setText(this.aboutWinVersion, cfg.version);
        setText(this.aboutWinCopyright, cfg.copyright);

        if (this.aboutWinIcon) {
            this.aboutWinIcon.hidden = !cfg.icon;
            this.aboutWinIcon.src = cfg.icon || "";
        }

        if (this.aboutWinCredits) {
            this.aboutWinCredits.textContent = "";
            const hasCredits = Boolean(cfg.credits || cfg.repoUrl);
            this.aboutWinCredits.hidden = !hasCredits;

            if (cfg.credits) {
                this.aboutWinCredits.append(cfg.credits);
            }
            if (cfg.repoUrl) {
                const repoLink = document.createElement("a");
                repoLink.className = "xp-about-win-link";
                repoLink.href = cfg.repoUrl;
                repoLink.dataset.url = cfg.repoUrl;
                repoLink.textContent = cfg.repoLabel || cfg.repoUrl;
                repoLink.addEventListener("click", (e) => {
                    e.preventDefault();
                    openExternalUrl(cfg.repoUrl, cfg.repoLabel || "", "xp-about-win");
                });
                this.aboutWinCredits.appendChild(repoLink);
            }
        }
        
        this.aboutWinLicenseUrl = cfg.licenseUrl || "";
        if (this.aboutWinLicenseLink) {
            setText(this.aboutWinLicenseLink, cfg.licenseLabel);
            if (cfg.licenseUrl) {
                this.aboutWinLicenseLink.href = cfg.licenseUrl;
                this.aboutWinLicenseLink.dataset.url = cfg.licenseUrl;
            } else {
                this.aboutWinLicenseLink.removeAttribute("href");
                delete this.aboutWinLicenseLink.dataset.url;
            }
        }

        this.aboutWin.open({ ownerId });
        this.aboutWin.center();
        requestAnimationFrame(() => this.aboutWinOkBtn?.focus());
    }
}

const dialogManager = new DialogManager();

function normalizeLinkOptions(ownerIdOrOptions) {
    if (ownerIdOrOptions && typeof ownerIdOrOptions === "object") {
        return ownerIdOrOptions;
    }
    return { ownerId: ownerIdOrOptions ?? null };
}

export function initDialogs(options) {
    dialogManager.init(options);
}

export function registerLinkFrame(frameEl) {
    return dialogManager.registerLinkFrame(frameEl);
}

export function showAddressError(target, ownerId, onAfterClose) {
    dialogManager.showAddressError(target, ownerId, onAfterClose);
}

export function showErrorDialog(options) {
    dialogManager.showError(options);
}

export function showInfoDialog({
    title = "Information",
    icon = "assets/system/dialog_info.png",
    sound = SOUNDS.ERROR,
    ...rest
}) {
    dialogManager.showError({ title, icon, sound, ...rest });
}

export function showMessageDialog({
    title = "Notepad",
    sound = SOUNDS.DING,
    ...rest
}) {
    dialogManager.showError({ title, icon: null, sound, ...rest });
}

export function showAboutInternetExplorer(ownerId) {
    dialogManager.showAboutIe(ownerId);
}

export function showShellAbout(appKey, ownerId) {
    dialogManager.showShellAbout(appKey, ownerId);
}

export function openLinkDialog(targetOrKey, ownerId = null, focusTarget = null) {
    dialogManager.openLink(targetOrKey, ownerId, focusTarget);
}

export function openExternalUrl(href, label = "", ownerIdOrOptions = null) {
    if (typeof href !== "string") return false;
    const cleanHref = href.trim();
    if (!/^(?:https?:\/\/|mailto:)/i.test(cleanHref)) return false;
    const options = normalizeLinkOptions(ownerIdOrOptions);
    const resolvedOwner = options.ownerId ?? (dialogManager.aboutWin?.isVisible() ? "xp-about-win" : null);
    dialogManager.openLink(
        dialogManager.resolveLinkTarget(cleanHref, label.trim()),
        resolvedOwner,
        options.focusTarget || null
    );
    return true;
}
