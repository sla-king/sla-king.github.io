import {
    registerWindow,
    unregisterWindow,
    openWindow,
    closeWindow,
    centerWindow,
    setWindowTitle
} from './windowManager.js';

const instanceCounters = new Map();
const COMPACT_VIEWPORT_PX = 500;

export function isShortScreen() {
    return (document.body?.clientHeight || window.innerHeight) <= COMPACT_VIEWPORT_PX;
}

export function isNarrowScreen() {
    return (document.documentElement?.clientWidth || window.innerWidth) <= COMPACT_VIEWPORT_PX;
}

// Base class for XP windows (handles opening, closing, titles, and templates)
export class XPWindow {
    constructor({
        id,
        prefix = "win",
        templateId = null,
        winEl = null,
        insertBeforeEl = null,
        classNames = [],
        resizable = true,
        maximizable = true,
        minWidth = null,
        minHeight = null,
        hardMinWidth = false,
        showInTaskbar = true,
        statusBar = null,
        statusBarFields = null,
        statusBarMessage = "Ready",
        statusBarInfo = "",
        ownerId = null,
        modal = true
    } = {}) {
        let element = winEl;

        if (!element && templateId) {
            const template = document.getElementById(templateId);
            if (!template) {
                throw new Error(`Window template "${templateId}" was not found.`);
            }
            element = template.content.firstElementChild.cloneNode(true);
            for (const cls of classNames) {
                if (cls) element.classList.add(cls);
            }
            const anchor = insertBeforeEl || document.getElementById("start-menu") || null;
            document.body.insertBefore(element, anchor);
        }

        if (!element) {
            throw new Error(`XPWindow requires an element or templateId (id=${id || prefix}).`);
        }

        if (id) {
            this.id = id;
        } else {
            const count = (instanceCounters.get(prefix) || 0) + 1;
            instanceCounters.set(prefix, count);
            this.id = `${prefix}-${count}`;
        }

        this.winEl = element;
        this.statusBarOverridden = false;

        // Regular taskbar windows get a status bar unless opted out
        const shouldCreateStatusBar = statusBar === true ||
            (statusBar !== false && showInTaskbar !== false);
        if (shouldCreateStatusBar) {
            const fields = statusBarFields || [
                { key: "message", className: "xp-status-message", text: statusBarMessage },
                { key: "info", className: "xp-status-info", text: statusBarInfo }
            ];
            this.initStatusBar(fields);
        }

        registerWindow({
            id: this.id,
            winEl: this.winEl,
            ownerId,
            modal,
            resizable,
            maximizable,
            minWidth,
            minHeight,
            hardMinWidth,
            showInTaskbar,
            onClose: (closedOwnerId) => this.handleClose(closedOwnerId),
            onBlur: () => this.onBlur(),
            onResize: () => this.onResize(),
            onBlockedFocus: () => this.onBlockedFocus()
        });
    }

    initStatusBar(fields = []) {
        const barEl = document.createElement("div");
        barEl.className = "xp-window-status-bar";
        barEl.setAttribute("role", "status");
        barEl.setAttribute("aria-live", "polite");

        this.statusFields = fields.map((spec = {}) => {
            const fieldEl = document.createElement("span");
            fieldEl.className = ["xp-status-field", spec.className].filter(Boolean).join(" ");

            let iconEl = null;
            if (spec.icon) {
                iconEl = document.createElement("img");
                iconEl.className = "xp-status-field-icon";
                iconEl.src = spec.icon;
                iconEl.alt = "";
                iconEl.draggable = false;
                fieldEl.appendChild(iconEl);
            }

            const textEl = document.createElement("span");
            textEl.className = "xp-status-field-text";
            textEl.textContent = spec.text == null ? "" : String(spec.text);
            fieldEl.appendChild(textEl);

            fieldEl.hidden = !spec.keepEmpty && !textEl.textContent.trim() && !iconEl;
            barEl.appendChild(fieldEl);
            return {
                key: spec.key || null,
                group: spec.group || null,
                fieldEl,
                iconEl,
                textEl,
                keepEmpty: Boolean(spec.keepEmpty)
            };
        });

        const bodyEl = this.winEl.querySelector(".window-body");
        if (bodyEl) {
            bodyEl.insertAdjacentElement("afterend", barEl);
        } else {
            this.winEl.appendChild(barEl);
        }

        barEl.hidden = isShortScreen();
        this.statusBarEl = barEl;
    }

    setStatusField(key, text, icon) {
        const field = this.statusFields?.find((entry) => entry.key === key);
        if (!field) return;

        if (text !== undefined) {
            field.textEl.textContent = text == null ? "" : String(text);
        }
        if (icon !== undefined) {
            if (icon) {
                if (!field.iconEl) {
                    const iconEl = document.createElement("img");
                    iconEl.className = "xp-status-field-icon";
                    iconEl.alt = "";
                    iconEl.draggable = false;
                    field.fieldEl.insertBefore(iconEl, field.textEl);
                    field.iconEl = iconEl;
                }
                field.iconEl.src = icon;
                field.iconEl.hidden = false;
            } else if (field.iconEl) {
                field.iconEl.hidden = true;
            }
        }

        if (!field.keepEmpty) {
            const hasText = Boolean(field.textEl.textContent.trim());
            const hasIcon = Boolean(field.iconEl && !field.iconEl.hidden);
            field.fieldEl.hidden = !hasText && !hasIcon;
        }
    }

    setStatusText(text, icon) {
        this.setStatusField("message", text, icon);
    }

    setStatusGroupVisible(group, visible) {
        for (const field of this.statusFields || []) {
            if (field.group === group) {
                field.fieldEl.hidden = !visible;
            }
        }
    }

    setStatusInfo(text, icon) {
        this.setStatusField("info", text, icon);
    }

    isStatusBarVisible() {
        return Boolean(this.statusBarEl && !this.statusBarEl.hidden);
    }

    setStatusBarVisible(visible) {
        if (this.statusBarEl) {
            this.statusBarEl.hidden = !visible;
        }
    }

    toggleStatusBar() {
        this.statusBarOverridden = true;
        const visible = !this.isStatusBarVisible();
        this.setStatusBarVisible(visible);
        return visible;
    }

    onOpen() {}

    onClose() {}

    onBlur() {}

    onResize() {
        if (this.statusBarEl && !this.statusBarOverridden) {
            this.statusBarEl.hidden = isShortScreen();
        }
    }

    onBlockedFocus() {}

    handleClose(ownerId) {
        this.onClose(ownerId);
        this.onClosed?.(ownerId);
    }

    destroy() {
        unregisterWindow(this.id);
    }

    open(options = {}) {
        openWindow(this.id, options);
        this.onResize();
        this.onOpen();
    }

    close() {
        closeWindow(this.id);
    }

    center() {
        centerWindow(this.id);
    }

    setTitle(title, icon) {
        setWindowTitle(this.id, title, icon);
    }

    setMaximizedAppearance(maximized) {
        this.winEl.classList.toggle("maximized", maximized);
        const btnMax = this.winEl.querySelector('[aria-label="Maximize"], [aria-label="Restore"]');
        btnMax?.setAttribute("aria-label", maximized ? "Restore" : "Maximize");
    }

    isMaximized() {
        return this.winEl.classList.contains("maximized");
    }

    isVisible() {
        return this.winEl.style.display !== "none";
    }
}
