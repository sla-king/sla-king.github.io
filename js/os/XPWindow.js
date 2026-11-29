import {
    registerWindow,
    unregisterWindow,
    openWindow,
    closeWindow,
    centerWindow,
    setWindowTitle
} from './windowManager.js';

const instanceCounters = new Map();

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
        showInTaskbar = true,
        statusBar = null,
        statusBarFields = null,
        statusBarMessage = "Ready",
        statusBarInfo = "",
        ownerId = null
    } = {}) {
        let element = winEl;
        let isTemplated = false;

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
            isTemplated = true;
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
        this.isTemplated = isTemplated;

        // Modal dialogs opt out by default; regular app windows get a shared
        // XP-style status bar beneath the window body.
        const shouldCreateStatusBar = statusBar === true ||
            (statusBar !== false && showInTaskbar !== false);
        if (shouldCreateStatusBar) {
            const fields = statusBarFields || [
                { className: "xp-status-message", text: statusBarMessage },
                { className: "xp-status-info", text: statusBarInfo }
            ];
            this.initStatusBar(fields);
        }

        registerWindow({
            id: this.id,
            winEl: this.winEl,
            ownerId,
            resizable,
            maximizable,
            showInTaskbar,
            onClose: (closedOwnerId) => this.handleClose(closedOwnerId),
            onBlur: () => this.onBlur(),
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
            return { fieldEl, iconEl, textEl, keepEmpty: Boolean(spec.keepEmpty) };
        });

        const bodyEl = this.winEl.querySelector(".window-body");
        if (bodyEl) {
            bodyEl.insertAdjacentElement("afterend", barEl);
        } else {
            this.winEl.appendChild(barEl);
        }

        this.statusBarEl = barEl;
        this.statusMessageEl = this.statusFields[0]?.textEl || null;
        this.statusExtraEl = this.statusFields.length > 2
            ? this.statusFields[1].textEl
            : null;
        this.statusInfoEl = this.statusFields.length
            ? this.statusFields[this.statusFields.length - 1].textEl
            : null;
    }

    setStatusField(index, text, icon) {
        const field = this.statusFields?.[index];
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
        this.setStatusField(0, text, icon);
    }

    setStatusExtra(text, icon) {
        this.setStatusField(1, text, icon);
    }

    setStatusFieldVisible(index, visible) {
        const field = this.statusFields?.[index];
        if (field) {
            field.fieldEl.hidden = !visible;
        }
    }

    setStatusInfo(text, icon) {
        this.setStatusField((this.statusFields?.length || 0) - 1, text, icon);
    }

    getStatusText() {
        return this.statusMessageEl?.textContent || "";
    }

    getStatusInfo() {
        return this.statusInfoEl?.textContent || "";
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
        const visible = !this.isStatusBarVisible();
        this.setStatusBarVisible(visible);
        return visible;
    }

    onClose() {}

    onBlur() {}

    onBlockedFocus() {}

    handleClose(ownerId) {
        this.onClose(ownerId);
        if (this.isTemplated) {
            unregisterWindow(this.id);
        }
    }

    open(options = {}) {
        openWindow(this.id, options);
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

    isMaximized() {
        return this.winEl.classList.contains("maximized");
    }

    isVisible() {
        return this.winEl.style.display !== "none";
    }

    static getCascadeOffset(instances) {
        let nonMaximized = 0;
        for (const inst of instances) {
            if (!inst.isMaximized()) {
                nonMaximized++;
            }
        }
        return (nonMaximized % 5) * 24;
    }
}
