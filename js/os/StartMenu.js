import { SOUNDS, playSound } from './AudioMixer.js';
import { blurAllWindows, nextZIndex, registerDismissiblePopup } from './windowManager.js';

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
        this.recentMenuItem = document.querySelector('.menu-item[data-action="recent-documents"]');
        this.recentDocumentsMenu = document.getElementById("recent-documents-menu");
        this.allProgramsMenuItem = document.querySelector('.menu-item[data-action="all-programs"]');
        this.allProgramsMenu = document.getElementById("all-programs-menu");
        this.submenuTimers = new Map();
        this.pinnedSubmenu = null;
    }

    init() {
        if (!this.startButton || !this.startMenu) return;

        this.startButton.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            blurAllWindows();
            const willShow = !this.startMenu.classList.contains("show");
            if (willShow) {
                this.renderRecentDocumentsMenu();
                this.startMenu.classList.add("show");
                this.startMenu.style.zIndex = nextZIndex();
            } else {
                this.close();
            }
        });

        this.startMenu.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            this.startMenu.style.zIndex = nextZIndex();
        });

        this.startMenu.addEventListener("pointerover", (e) => {
            const item = e.target.closest(".menu-item");
            if (item && !this.pinnedSubmenu) {
                this.closeOtherSubmenus(item);
            }
        });

        this.renderAllProgramsMenu();
        this.setupSubmenu(this.recentMenuItem, this.recentDocumentsMenu);
        this.setupSubmenu(this.allProgramsMenuItem, this.allProgramsMenu);

        for (const action of Object.keys(this.actions)) {
            this.startMenu
                .querySelector(`.menu-item[data-action="${action}"]`)
                ?.addEventListener("click", () => {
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
        return Boolean(this.startMenu?.contains(target) || this.startButton?.contains(target));
    }

    closeOtherSubmenus(exceptEl = null) {
        if (this.pinnedSubmenu && this.pinnedSubmenu !== exceptEl) {
            this.pinnedSubmenu = null;
        }
        for (const el of [this.recentMenuItem, this.allProgramsMenuItem]) {
            if (!el || el === exceptEl) continue;
            clearTimeout(this.submenuTimers.get(el));
            this.submenuTimers.delete(el);
            el.classList.remove("submenu-open");
        }
    }

    close() {
        this.closeOtherSubmenus(null);
        this.startMenu?.classList.remove("show");
    }

    createSubmenuEntry(labelText, iconSrc, tooltip, onClick) {
        const item = document.createElement("div");
        item.className = "start-submenu-item";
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
                const tooltip = this.startMenu
                    ?.querySelector(`.menu-item[data-action="${action}"]`)
                    ?.title || app.tooltip || "";
                this.allProgramsMenu.appendChild(
                    this.createSubmenuEntry(app.name, app.icon, tooltip, () => this.onLaunchAction?.(action))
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
                this.createSubmenuEntry(doc.displayName, "assets/file_text_doc_16.png", doc.filePath, () => {
                    this.onOpenRecentDocument?.(doc);
                })
            );
        }
    }

    setupSubmenu(menuItemEl, submenuEl) {
        if (!menuItemEl) return;

        menuItemEl.addEventListener("pointerenter", (e) => {
            clearTimeout(this.submenuTimers.get(menuItemEl));
            this.submenuTimers.delete(menuItemEl);
            if (!this.pinnedSubmenu) {
                this.closeOtherSubmenus(menuItemEl);
            }
            if (e.pointerType !== "touch" && !menuItemEl.classList.contains("submenu-open")) {
                const timer = setTimeout(() => {
                    this.closeOtherSubmenus(menuItemEl);
                    menuItemEl.classList.add("submenu-open");
                }, SUBMENU_DELAY_MS);
                this.submenuTimers.set(menuItemEl, timer);
            }
        });

        menuItemEl.addEventListener("pointerleave", () => {
            clearTimeout(this.submenuTimers.get(menuItemEl));
            this.submenuTimers.delete(menuItemEl);
            if (this.pinnedSubmenu === menuItemEl) return;
            const timer = setTimeout(() => {
                menuItemEl.classList.remove("submenu-open");
            }, 250);
            this.submenuTimers.set(menuItemEl, timer);
        });

        menuItemEl.addEventListener("click", (e) => {
            if (submenuEl?.contains(e.target)) return;
            e.stopPropagation();
            clearTimeout(this.submenuTimers.get(menuItemEl));
            this.submenuTimers.delete(menuItemEl);
            this.closeOtherSubmenus(menuItemEl);
            if (this.pinnedSubmenu === menuItemEl) {
                this.pinnedSubmenu = null;
                menuItemEl.classList.remove("submenu-open");
            } else {
                this.pinnedSubmenu = menuItemEl;
                menuItemEl.classList.add("submenu-open");
            }
        });
    }
}
