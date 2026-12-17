import { SOUNDS, playSound } from './AudioMixer.js';
import { blurAllWindows, getSafeViewportBounds, nextZIndex, onViewportResize, registerDismissiblePopup } from './windowManager.js';

const SUBMENU_DELAY_MS = 350;

// Handles the Start button, Start Menu, All Programs, and Recent Documents
export class StartMenu {
    constructor({
        actions = {},
        sections = [],
        onLaunchAction,
        getRecentDocuments,
        onOpenRecentDocument,
        onPowerAction
    } = {}) {
        this.actions = actions;
        this.sections = sections;
        this.onLaunchAction = onLaunchAction;
        this.getRecentDocuments = getRecentDocuments;
        this.onOpenRecentDocument = onOpenRecentDocument;
        this.onPowerAction = onPowerAction;

        this.startButton = document.getElementById("start-button");
        this.startMenu = document.getElementById("start-menu");
        this.startMenuBody = this.startMenu?.querySelector(".start-menu-body") || null;
        this.recentMenuItem = document.querySelector('.menu-item[data-action="recent-documents"]');
        this.recentDocumentsMenu = document.getElementById("recent-documents-menu");
        this.allProgramsMenuItem = document.querySelector('.menu-item[data-action="all-programs"]');
        this.allProgramsMenu = document.getElementById("all-programs-menu");
        this.submenuTimers = new Map();
        this.pinnedSubmenu = null;
        this.activeSubmenuDrag = null;
        this.submenuPairs = [
            [this.recentMenuItem, this.recentDocumentsMenu],
            [this.allProgramsMenuItem, this.allProgramsMenu]
        ];
    }

    init() {
        if (!this.startButton || !this.startMenu) return;

        this.startButton.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            this.toggle();
        });
        this.startButton.addEventListener("click", (e) => {
            if (e.detail !== 0) return;
            e.stopPropagation();
            this.toggle();
        });

        this.startMenuBody?.addEventListener("scroll", () => {
            if (this.activeSubmenuDrag) return;
            this.repositionOpenSubmenu();
        });
        this.startMenuBody?.addEventListener("touchmove", (e) => {
            if (this.activeSubmenuDrag) {
                e.preventDefault();
            }
        }, { passive: false });

        onViewportResize(() => this.repositionOpenSubmenu());

        const clearSubmenuDrag = () => {
            this.activeSubmenuDrag = null;
        };
        document.addEventListener("pointerup", clearSubmenuDrag);
        document.addEventListener("pointercancel", clearSubmenuDrag);
        document.addEventListener("touchend", clearSubmenuDrag);
        document.addEventListener("touchcancel", clearSubmenuDrag);

        this.startMenu.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            this.startMenu.style.zIndex = nextZIndex();
        });

        this.startMenu.addEventListener("pointerover", (e) => {
            if (this.activeSubmenuDrag) return;
            const item = e.target.closest(".menu-item");
            if (item && !this.pinnedSubmenu) {
                this.closeOtherSubmenus(item);
            }
        });

        this.renderAllProgramsMenu();
        this.setupSubmenu(this.recentMenuItem, this.recentDocumentsMenu);
        this.setupSubmenu(this.allProgramsMenuItem, this.allProgramsMenu);

        for (const [action, app] of Object.entries(this.actions)) {
            const itemEl = this.startMenu.querySelector(`.menu-item[data-action="${action}"]`);
            if (!itemEl) continue;
            if (app.tooltip) itemEl.title = app.tooltip;
            itemEl.addEventListener("click", () => {
                this.close();
                this.onLaunchAction?.(action);
            });
        }

        this.startMenu.querySelectorAll('.start-footer-btn[data-power-action]').forEach((btn) => {
            btn.addEventListener("click", () => {
                playSound(SOUNDS.MENU_COMMAND);
                this.onPowerAction?.(btn.dataset.powerAction);
            });
        });

        registerDismissiblePopup({
            isOpen: () => this.isOpen(),
            containsTarget: (target) => this.containsTarget(target),
            onClose: () => this.close(),
            capture: true
        });
    }

    isOpen() {
        return Boolean(this.startMenu?.classList.contains("show"));
    }

    containsTarget(target) {
        if (this.startMenu?.contains(target) || this.startButton?.contains(target)) {
            return true;
        }
        return this.submenuPairs.some(([, submenuEl]) => Boolean(submenuEl?.contains(target)));
    }

    closeOtherSubmenus(exceptEl = null) {
        if (this.pinnedSubmenu && this.pinnedSubmenu !== exceptEl) {
            this.pinnedSubmenu = null;
        }
        for (const [el, submenuEl] of this.submenuPairs) {
            if (!el || el === exceptEl) continue;
            clearTimeout(this.submenuTimers.get(el));
            this.submenuTimers.delete(el);
            el.classList.remove("submenu-open");
            submenuEl?.classList.remove("show");
        }
    }

    toggle() {
        if (!this.isOpen()) {
            this.open();
        } else {
            this.close();
        }
    }

    open() {
        if (!this.startMenu) return;
        blurAllWindows();
        this.renderRecentDocumentsMenu();
        this.startMenu.classList.add("show");
        this.startButton?.classList.add("active");
        this.startButton?.setAttribute("aria-expanded", "true");
        this.startMenu.style.zIndex = nextZIndex();
        if (this.startMenuBody) this.startMenuBody.scrollTop = 0;
    }

    close() {
        this.activeSubmenuDrag = null;
        this.closeOtherSubmenus(null);
        this.startMenu?.classList.remove("show");
        this.startButton?.classList.remove("active");
        this.startButton?.setAttribute("aria-expanded", "false");
    }

    createSubmenuEntry(labelText, iconSrc, tooltip, onClick) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "xp-reset-btn start-submenu-item";
        if (tooltip) item.title = tooltip;

        const icon = document.createElement("img");
        icon.src = iconSrc;
        icon.className = "start-submenu-icon";
        icon.alt = "";

        const label = document.createElement("span");
        label.textContent = labelText;

        item.append(icon, label);
        item.addEventListener("click", (e) => {
            e.stopPropagation();
            this.close();
            onClick();
        });
        return item;
    }

    renderAllProgramsMenu() {
        if (!this.allProgramsMenu) return;
        this.allProgramsMenu.innerHTML = "";
        const sections = this.sections.filter((section) => section.length > 0);
        sections.forEach((section, idx) => {
            if (idx > 0) {
                const divider = document.createElement("div");
                divider.className = "start-submenu-divider";
                divider.setAttribute("role", "separator");
                this.allProgramsMenu.appendChild(divider);
            }
            for (const action of section) {
                const app = this.actions[action];
                if (!app) continue;
                this.allProgramsMenu.appendChild(
                    this.createSubmenuEntry(app.name, app.icon, app.tooltip || "", () => this.onLaunchAction?.(action))
                );
            }
        });
    }

    renderRecentDocumentsMenu() {
        if (!this.recentDocumentsMenu) return;
        this.recentDocumentsMenu.innerHTML = "";
        const docs = this.getRecentDocuments?.() || [];

        if (docs.length === 0) {
            const emptyItem = document.createElement("div");
            emptyItem.className = "start-submenu-empty";
            emptyItem.textContent = "(Empty)";
            emptyItem.title = "";
            this.recentDocumentsMenu.appendChild(emptyItem);
            return;
        }

        for (const doc of docs) {
            this.recentDocumentsMenu.appendChild(
                this.createSubmenuEntry(
                    doc.displayName,
                    doc.icon || "assets/shell/file_text_16.png",
                    doc.filePath,
                    () => {
                        this.onOpenRecentDocument?.(doc);
                    }
                )
            );
        }
    }

    closeSubmenu(menuItemEl, submenuEl) {
        menuItemEl?.classList.remove("submenu-open");
        submenuEl?.classList.remove("show");
    }

    openSubmenu(menuItemEl, submenuEl) {
        this.closeOtherSubmenus(menuItemEl);
        menuItemEl.classList.add("submenu-open");
        if (submenuEl) {
            submenuEl.classList.add("show");
            submenuEl.style.zIndex = String(Math.max(1001, (Number(this.startMenu.style.zIndex) || 999) + 2));
        }
        this.positionSubmenu(menuItemEl, submenuEl);
    }

    positionSubmenu(menuItemEl, submenuEl) {
        if (!menuItemEl || !submenuEl) return;
        const bounds = getSafeViewportBounds();
        const itemRect = menuItemEl.getBoundingClientRect();
        const arrowEl = menuItemEl.querySelector(".start-all-programs-arrow");
        const anchorRight = arrowEl ? arrowEl.getBoundingClientRect().right + 4 : itemRect.right;
        const subW = submenuEl.offsetWidth || 140;
        const subH = submenuEl.offsetHeight || 0;
        const margin = 4;

        let left;
        if (anchorRight + subW <= bounds.right - margin) {
            left = anchorRight;
        } else if (menuItemEl.closest(".start-menu-right")) {
            left = Math.max(bounds.left + margin, itemRect.left - subW);
        } else {
            left = Math.max(bounds.left + margin, bounds.right - margin - subW);
        }

        const isBottom = submenuEl.classList.contains("start-submenu-bottom");
        const rawTop = isBottom ? itemRect.bottom - subH : itemRect.top - 1;
        const maxTop = Math.max(bounds.top + margin, bounds.bottom - margin - subH);
        const top = Math.max(bounds.top + margin, Math.min(rawTop, maxTop));

        submenuEl.style.left = `${Math.round(left)}px`;
        submenuEl.style.top = `${Math.round(top)}px`;
    }

    repositionOpenSubmenu() {
        if (!this.isOpen()) return;
        for (const [el, menu] of this.submenuPairs) {
            if (el?.classList.contains("submenu-open")) {
                this.positionSubmenu(el, menu);
            }
        }
    }

    setupSubmenu(menuItemEl, submenuEl) {
        if (!menuItemEl) return;

        const cancelSubmenuTimer = () => {
            clearTimeout(this.submenuTimers.get(menuItemEl));
            this.submenuTimers.delete(menuItemEl);
        };

        const scheduleClose = () => {
            cancelSubmenuTimer();
            if (this.pinnedSubmenu === menuItemEl || this.activeSubmenuDrag) return;
            const timer = setTimeout(() => {
                if (this.activeSubmenuDrag) return;
                this.closeSubmenu(menuItemEl, submenuEl);
            }, 250);
            this.submenuTimers.set(menuItemEl, timer);
        };

        menuItemEl.addEventListener("pointerenter", (e) => {
            if (this.activeSubmenuDrag) return;
            cancelSubmenuTimer();
            if (!this.pinnedSubmenu) {
                this.closeOtherSubmenus(menuItemEl);
            }
            if (e.pointerType !== "touch" && !menuItemEl.classList.contains("submenu-open")) {
                const timer = setTimeout(() => {
                    this.openSubmenu(menuItemEl, submenuEl);
                }, SUBMENU_DELAY_MS);
                this.submenuTimers.set(menuItemEl, timer);
            }
        });

        menuItemEl.addEventListener("pointerleave", (e) => {
            if (submenuEl?.contains(e.relatedTarget)) {
                cancelSubmenuTimer();
                return;
            }
            scheduleClose();
        });

        if (submenuEl) {
            submenuEl.addEventListener("pointerenter", cancelSubmenuTimer);
            submenuEl.addEventListener("pointerleave", (e) => {
                if (menuItemEl.contains(e.relatedTarget)) {
                    cancelSubmenuTimer();
                    return;
                }
                scheduleClose();
            });
            submenuEl.addEventListener("pointerdown", (e) => {
                e.stopPropagation();
                this.activeSubmenuDrag = submenuEl;
                cancelSubmenuTimer();
            });
            submenuEl.addEventListener("touchstart", (e) => {
                e.stopPropagation();
                this.activeSubmenuDrag = submenuEl;
                cancelSubmenuTimer();
            }, { passive: true });
            submenuEl.addEventListener("touchmove", (e) => {
                e.stopPropagation();
                if (submenuEl.scrollHeight <= submenuEl.clientHeight) {
                    e.preventDefault();
                }
            }, { passive: false });
        }

        menuItemEl.addEventListener("click", (e) => {
            if (submenuEl?.contains(e.target)) return;
            e.stopPropagation();
            cancelSubmenuTimer();
            this.closeOtherSubmenus(menuItemEl);
            if (this.pinnedSubmenu === menuItemEl) {
                this.pinnedSubmenu = null;
                this.closeSubmenu(menuItemEl, submenuEl);
            } else {
                this.pinnedSubmenu = menuItemEl;
                this.openSubmenu(menuItemEl, submenuEl);
            }
        });
    }
}
