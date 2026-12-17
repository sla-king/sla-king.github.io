import {
    attachWindowPopup,
    onViewportResize,
    positionWindowPopup,
    registerDismissiblePopup
} from './windowManager.js';

let menuBarIdCounter = 0;

function stripMnemonic(label) {
    return String(label ?? "").replace(/&(.)/g, "$1");
}

function normalizeShortcutKey(key) {
    const normalized = String(key || "").trim().toLowerCase();
    const aliases = {
        del: "delete",
        esc: "escape",
        ins: "insert",
        pgdn: "pagedown",
        pgup: "pageup",
        spacebar: " ",
        space: " "
    };
    return aliases[normalized] || normalized;
}

function parseShortcut(shortcut) {
    const parts = String(shortcut || "").split("+").map((part) => part.trim().toLowerCase());
    const key = normalizeShortcutKey(parts.pop() || "");
    return {
        ctrl: parts.includes("ctrl") || parts.includes("control"),
        meta: parts.includes("meta") || parts.includes("cmd") || parts.includes("command") || parts.includes("win"),
        shift: parts.includes("shift"),
        alt: parts.includes("alt"),
        key
    };
}

function shortcutMatchesEvent(shortcut, event) {
    const parsed = parseShortcut(shortcut);
    if (!parsed.key) return false;
    return event.ctrlKey === parsed.ctrl
        && event.metaKey === parsed.meta
        && event.shiftKey === parsed.shift
        && event.altKey === parsed.alt
        && normalizeShortcutKey(event.key) === parsed.key;
}

function normalizeLegacyItems(rawItems = []) {
    return rawItems.map((item) => {
        if (typeof item === "string" || item?.type === "divider") {
            return { type: "divider" };
        }
        const disabled = typeof item.enabled === "function"
            ? () => !item.enabled()
            : item.enabled === false;

        const normalized = {
            label: stripMnemonic(item.label),
            shortcut: item.shortcutLabel || item.shortcut || "",
            disabled
        };

        if (Array.isArray(item.submenu)) {
            normalized.submenu = normalizeLegacyItems(item.submenu);
        } else if (item.checkbox) {
            normalized.checked = () => Boolean(item.checkbox.check?.());
            normalized.onClick = () => item.checkbox.toggle?.();
        } else if (typeof item.action === "function") {
            normalized.onClick = () => item.action();
            if (item.handleShortcut) {
                normalized.onShortcut = normalized.onClick;
            }
        }
        return normalized;
    });
}

function normalizeMenuOptions(options) {
    if (!options || typeof options !== "object") {
        return {
            containerEl: null,
            menus: [],
            insertBeforeEl: undefined,
            brandLogo: null
        };
    }
    if (Array.isArray(options.menus) || "containerEl" in options) {
        return options;
    }
    const menus = Object.entries(options).map(([label, items]) => ({
        label: stripMnemonic(label),
        items: Array.isArray(items) ? normalizeLegacyItems(items) : items
    }));
    return {
        containerEl: null,
        menus,
        insertBeforeEl: undefined,
        brandLogo: null
    };
}

// Shared Windows XP classic top menu bar for app windows
export class MenuBar {
    constructor(options = {}, config = {}) {
        const {
            containerEl,
            menus = [],
            insertBeforeEl,
            brandLogo = null,
            focusElement = config.focusElement || null,
            handleShortcuts = config.handleShortcuts || false,
            handleShortcutsInEditable = config.handleShortcutsInEditable || false
        } = normalizeMenuOptions(options);

        this.openIndex = -1;
        this.menuRecords = [];
        this.focusElement = focusElement;
        this.handleShortcutsInEditable = handleShortcutsInEditable;
        this.shortcutDocs = [];

        this.el = document.createElement("div");
        this.el.className = "xp-menubar";
        this.el.setAttribute("role", "menubar");
        this.el._xpMenuBar = this;
        this.element = this.el;

        menus.forEach((menuSpec, index) => {
            const btnEl = document.createElement("button");
            btnEl.type = "button";
            btnEl.className = "xp-reset-btn xp-menubar-btn";
            btnEl.textContent = menuSpec.label;
            btnEl.setAttribute("aria-haspopup", "true");
            btnEl.setAttribute("aria-expanded", "false");

            const menuEl = document.createElement("div");
            menuEl.id = `xp-menubar-popup-${++menuBarIdCounter}`;
            menuEl.className = "xp-popup-menu xp-menubar-menu";
            menuEl.setAttribute("role", "menu");
            menuEl.hidden = true;
            btnEl.setAttribute("aria-controls", menuEl.id);

            const record = {
                btnEl,
                menuEl,
                itemRecords: [],
                submenuEntries: [],
                cleanupSubmenus: [],
                cleanupMenu: attachWindowPopup(menuEl),
                getItems: typeof menuSpec.items === "function" ? menuSpec.items : null
            };
            if (!record.getItems) {
                record.itemRecords = this.buildMenuItems(menuEl, menuSpec.items || [], record);
            }

            menuEl.addEventListener("scroll", () => this.repositionOpenSubmenu(record));

            btnEl.addEventListener("click", (e) => {
                e.stopPropagation();
                if (this.openIndex === index) {
                    this.close();
                } else {
                    this.open(index);
                }
            });

            btnEl.addEventListener("pointerenter", () => {
                if (this.openIndex !== -1 && this.openIndex !== index) {
                    this.open(index);
                }
            });

            this.el.appendChild(btnEl);
            this.menuRecords.push(record);
        });

        if (brandLogo) {
            const brandEl = document.createElement("div");
            brandEl.className = "xp-menubar-brand";
            brandEl.setAttribute("aria-hidden", "true");

            const logoEl = document.createElement("img");
            logoEl.className = "xp-menubar-brand-logo";
            logoEl.src = brandLogo;
            logoEl.alt = "";
            logoEl.draggable = false;

            brandEl.appendChild(logoEl);
            this.el.appendChild(brandEl);
        }

        if (containerEl) {
            const anchor = insertBeforeEl !== undefined
                ? insertBeforeEl
                : (containerEl.firstElementChild || null);
            containerEl.insertBefore(this.el, anchor);
        }

        this.unregisterDismiss = registerDismissiblePopup({
            isOpen: () => this.openIndex !== -1,
            containsTarget: (target) => {
                if (this.el.contains(target)) return true;
                return this.menuRecords.some(({ menuEl, submenuEntries }) =>
                    menuEl.contains(target) || submenuEntries.some(({ subMenuEl }) => subMenuEl.contains(target))
                );
            },
            onClose: () => this.close(),
            capture: true
        });

        this.unregisterResize = onViewportResize(() => this.repositionOpenMenus());

        this.onWindowBlur = () => this.close();
        window.addEventListener("blur", this.onWindowBlur);

        if (handleShortcuts) {
            this.onShortcutKeydown = (event) => this.handleShortcutKeydown(event);
            const docs = [document];
            const frameDoc = this.focusElement?.contentDocument;
            if (frameDoc && !docs.includes(frameDoc)) {
                docs.push(frameDoc);
            }
            for (const doc of docs) {
                doc.addEventListener("keydown", this.onShortcutKeydown, true);
                this.shortcutDocs.push(doc);
            }
        }
    }

    buildMenuItems(menuEl, items, record, depth = 1) {
        const records = [];
        const submenuEntries = [];

        for (const itemSpec of items) {
            if (itemSpec.type === "divider") {
                const dividerEl = document.createElement("div");
                dividerEl.className = "xp-menubar-divider";
                dividerEl.setAttribute("role", "separator");
                menuEl.appendChild(dividerEl);
                records.push({ itemSpec, itemEl: null });
                continue;
            }

            const hasSubmenu = Array.isArray(itemSpec.submenu) || Boolean(itemSpec.hasSubmenu);
            const itemEl = document.createElement("button");
            itemEl.type = "button";
            itemEl.className = itemSpec.icon
                ? "xp-reset-btn xp-menubar-item has-icon"
                : "xp-reset-btn xp-menubar-item";
            itemEl.setAttribute("role", "menuitem");
            if (typeof itemSpec.disabled === "boolean") {
                itemEl.disabled = itemSpec.disabled;
            }

            if (itemSpec.checked !== undefined) {
                const checkEl = document.createElement("span");
                checkEl.className = "xp-menubar-item-check";
                checkEl.setAttribute("aria-hidden", "true");
                checkEl.textContent = "\u2713";
                itemEl.appendChild(checkEl);
            }

            if (itemSpec.icon) {
                const iconEl = document.createElement("img");
                iconEl.className = "xp-menubar-item-icon";
                iconEl.src = itemSpec.icon;
                iconEl.alt = "";
                iconEl.draggable = false;
                itemEl.appendChild(iconEl);
            }

            const labelEl = document.createElement("span");
            labelEl.className = "xp-menubar-item-label";
            labelEl.textContent = itemSpec.label;
            itemEl.appendChild(labelEl);

            if (hasSubmenu) {
                const arrowEl = document.createElement("span");
                arrowEl.className = "xp-menubar-item-arrow";
                arrowEl.setAttribute("aria-hidden", "true");
                itemEl.appendChild(arrowEl);
            } else if (itemSpec.shortcut) {
                const shortcutEl = document.createElement("span");
                shortcutEl.className = "xp-menubar-item-shortcut";
                shortcutEl.textContent = itemSpec.shortcut;
                itemEl.appendChild(shortcutEl);
            }

            if (Array.isArray(itemSpec.submenu)) {
                const subMenuEl = document.createElement("div");
                subMenuEl.id = `xp-menubar-popup-${++menuBarIdCounter}`;
                subMenuEl.className = "xp-popup-menu xp-menubar-menu xp-menubar-submenu";
                subMenuEl.setAttribute("role", "menu");
                subMenuEl.hidden = true;
                itemEl.setAttribute("aria-controls", subMenuEl.id);
                record.cleanupSubmenus.push(attachWindowPopup(subMenuEl));

                const zIndexOffset = depth + 1;
                const subRecords = this.buildMenuItems(subMenuEl, itemSpec.submenu, record, zIndexOffset);
                const subEntry = { itemEl, subMenuEl, parentMenuEl: menuEl, subRecords, zIndexOffset };
                submenuEntries.push(subEntry);
                record.submenuEntries.push(subEntry);

                itemEl.setAttribute("aria-haspopup", "true");
                itemEl.setAttribute("aria-expanded", "false");

                const openSubmenu = () => {
                    if (!subMenuEl.hidden) return;
                    this.closeSubmenus(submenuEntries);
                    if (itemEl.disabled) return;
                    this.syncItems(subRecords);
                    this.showPopup(subMenuEl, itemEl, "submenu", zIndexOffset);
                };

                itemEl.addEventListener("pointerenter", openSubmenu);
                itemEl.addEventListener("click", (e) => {
                    e.stopPropagation();
                    openSubmenu();
                });

                menuEl.appendChild(itemEl);
                records.push({ itemSpec, itemEl, subRecords });
            } else {
                itemEl.addEventListener("pointerenter", () => {
                    this.closeSubmenus(submenuEntries);
                });
                itemEl.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (itemEl.disabled) return;
                    this.close();
                    this.focusActionTarget();
                    itemSpec.onClick?.();
                });

                menuEl.appendChild(itemEl);
                records.push({ itemSpec, itemEl });
            }
        }

        return records;
    }

    isItemDisabled(itemSpec) {
        return typeof itemSpec.disabled === "function"
            ? Boolean(itemSpec.disabled())
            : Boolean(itemSpec.disabled);
    }

    isItemChecked(itemSpec) {
        return typeof itemSpec.checked === "function"
            ? Boolean(itemSpec.checked())
            : Boolean(itemSpec.checked);
    }

    closeSubmenus(entries) {
        for (const entry of entries) {
            entry.subMenuEl.hidden = true;
            entry.itemEl.setAttribute("aria-expanded", "false");
        }
    }

    syncItems(itemRecords) {
        for (const { itemSpec, itemEl, subRecords } of itemRecords) {
            if (!itemEl) continue;
            itemEl.disabled = this.isItemDisabled(itemSpec);
            if (itemSpec.checked !== undefined) {
                itemEl.classList.toggle("is-checked", this.isItemChecked(itemSpec));
            }
            if (subRecords) {
                this.syncItems(subRecords);
            }
        }
    }

    showPopup(popupEl, anchorEl, side = "below", zIndexOffset = 1) {
        popupEl.hidden = false;
        popupEl.scrollTop = 0;
        anchorEl.setAttribute("aria-expanded", "true");
        this.positionPopup(popupEl, anchorEl, side, zIndexOffset);
    }

    positionPopup(popupEl, anchorEl, side = "below", zIndexOffset = 1) {
        this.ownerWinEl ||= this.el.closest(".window");
        positionWindowPopup(popupEl, anchorEl, { ownerEl: this.ownerWinEl, side, zIndexOffset });
    }

    clearRecordSubmenus(record) {
        for (const cleanup of record.cleanupSubmenus) {
            cleanup();
        }
        record.cleanupSubmenus = [];
        record.submenuEntries = [];
    }

    repositionOpenSubmenu(record) {
        if (!record) return;
        for (const { itemEl, subMenuEl, parentMenuEl, zIndexOffset } of record.submenuEntries) {
            if (subMenuEl.hidden) continue;
            const parentRect = parentMenuEl.getBoundingClientRect();
            const itemRect = itemEl.getBoundingClientRect();
            if (itemRect.bottom <= parentRect.top || itemRect.top >= parentRect.bottom) {
                subMenuEl.hidden = true;
                itemEl.setAttribute("aria-expanded", "false");
                continue;
            }
            this.positionPopup(subMenuEl, itemEl, "submenu", zIndexOffset);
        }
    }

    repositionOpenMenus() {
        if (this.openIndex === -1) return;
        const record = this.menuRecords[this.openIndex];
        if (!record || record.menuEl.hidden) return;
        this.positionPopup(record.menuEl, record.btnEl, "below", 1);
        this.repositionOpenSubmenu(record);
    }

    open(index) {
        if (index < 0 || index >= this.menuRecords.length) return;
        this.close();
        const record = this.menuRecords[index];
        if (record.getItems) {
            this.clearRecordSubmenus(record);
            record.menuEl.innerHTML = "";
            record.itemRecords = this.buildMenuItems(record.menuEl, record.getItems() || [], record);
        }
        this.syncItems(record.itemRecords);
        this.openIndex = index;
        this.showPopup(record.menuEl, record.btnEl, "below", 1);
    }

    close() {
        if (this.openIndex === -1) return;
        for (const { btnEl, menuEl, submenuEntries } of this.menuRecords) {
            menuEl.hidden = true;
            btnEl.setAttribute("aria-expanded", "false");
            this.closeSubmenus(submenuEntries);
        }
        this.openIndex = -1;
    }

    getAllItemSpecs() {
        const specs = [];
        const walk = (records) => {
            for (const { itemSpec, subRecords } of records) {
                if (itemSpec.type !== "divider") specs.push(itemSpec);
                if (subRecords) walk(subRecords);
            }
        };
        for (const { itemRecords } of this.menuRecords) {
            walk(itemRecords);
        }
        return specs;
    }

    handleShortcutKeydown(event) {
        if (event.defaultPrevented || event.repeat) return;

        const ownerWindow = this.el.closest(".window");
        if (ownerWindow && (ownerWindow.style.display === "none" || ownerWindow.classList.contains("unfocused"))) {
            return;
        }

        const target = event.target;
        const isEditable = target instanceof HTMLElement &&
            (target.isContentEditable || /^(?:input|textarea|select)$/i.test(target.tagName));
        if (isEditable && !this.handleShortcutsInEditable) return;

        for (const itemSpec of this.getAllItemSpecs()) {
            if (typeof itemSpec.onShortcut !== "function") continue;
            const shortcut = itemSpec.shortcut;
            if (!shortcut || this.isItemDisabled(itemSpec)) continue;
            if (!shortcutMatchesEvent(shortcut, event)) continue;

            event.preventDefault();
            event.stopPropagation();
            this.focusActionTarget();
            itemSpec.onShortcut();
            return;
        }
    }

    // Return focus to the app before running actions (e.g. Clipboard API)
    focusActionTarget() {
        if (!this.focusElement) return;
        try { this.focusElement.contentWindow?.focus?.(); } catch { /* ignore */ }
        try { this.focusElement.focus?.(); } catch { /* ignore */ }
    }

    destroy() {
        this.close();
        this.unregisterDismiss?.();
        this.unregisterDismiss = null;
        this.unregisterResize?.();
        this.unregisterResize = null;
        for (const record of this.menuRecords) {
            this.clearRecordSubmenus(record);
            record.cleanupMenu?.();
        }
        this.menuRecords = [];
        if (this.onWindowBlur) {
            window.removeEventListener("blur", this.onWindowBlur);
            this.onWindowBlur = null;
        }
        if (this.onShortcutKeydown) {
            for (const doc of this.shortcutDocs) {
                doc.removeEventListener("keydown", this.onShortcutKeydown, true);
            }
            this.shortcutDocs = [];
            this.onShortcutKeydown = null;
        }
        if (this.el._xpMenuBar === this) {
            this.el._xpMenuBar = null;
        }
    }
}
