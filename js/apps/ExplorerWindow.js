import { XPWindow } from '../os/XPWindow.js';
import { MenuBar } from '../os/MenuBar.js';
import { Autocomplete } from '../os/Autocomplete.js';
import { define, open } from '../os/AppHost.js';
import { bridgeIframePointerDown, registerDismissiblePopup } from '../os/windowManager.js';
import { getExplorerMenus } from './explorerMenus.js';
import { DEFAULT_FOLDER_PATH, ExplorerSession } from './explorerSession.js';
import { HOME_PAGE_SRC, HOME_URL, resolveWebTarget } from '../webRoutes.js';
import {
    registerLinkFrame,
    showAboutInternetExplorer,
    showAddressError,
    showShellAbout
} from '../os/DialogManager.js';
import { SOUNDS, playSound } from '../os/AudioMixer.js';

const EXPLORER_STATUS_BAR_FIELDS = [
    {
        key: "message",
        className: "xp-status-message",
        icon: "assets/file_internet_doc_16.png",
        text: ""
    },
    {
        key: "bytes",
        className: "xp-status-pane xp-status-pane-bytes xp-status-extra",
        keepEmpty: true
    },
    ...Array.from({ length: 4 }, (_unused, index) => ({
        key: `web-pane-${index}`,
        group: "web-pane",
        className: "xp-status-pane",
        keepEmpty: true
    })),
    {
        key: "info",
        className: "xp-status-info xp-status-my-computer",
        icon: "assets/nav_internet_16.png",
        text: "Internet"
    }
];

function createExplorerItem(label, iconSrc, tooltip, onDoubleClick) {
    const item = document.createElement("div");
    item.className = "explorer-item";
    item.title = tooltip;

    const icon = document.createElement("img");
    icon.className = "explorer-icon";
    icon.src = iconSrc;
    icon.alt = "";
    icon.draggable = false;

    const text = document.createElement("div");
    text.textContent = label;

    item.append(icon, text);
    item.addEventListener("dblclick", onDoubleClick);
    return item;
}

// File Explorer and Internet Explorer window
class ExplorerWindow extends XPWindow {
    constructor({ onOpenFile = null } = {}) {
        super({
            prefix: "explorer",
            templateId: "explorer-window-template",
            insertBeforeEl: document.getElementById("xp-error-window") || null,
            statusBarFields: EXPLORER_STATUS_BAR_FIELDS
        });

        this.bodyEl = this.winEl.querySelector(".explorer-body");
        this.toolbarEl = this.winEl.querySelector(".explorer-toolbar");
        this.backBtn = this.winEl.querySelector(".explorer-back-btn");
        this.backMenuBtn = this.winEl.querySelector(".explorer-back-menu-btn");
        this.backMenu = this.winEl.querySelector(".explorer-back-menu");
        this.forwardBtn = this.winEl.querySelector(".explorer-forward-btn");
        this.forwardMenuBtn = this.winEl.querySelector(".explorer-forward-menu-btn");
        this.forwardMenu = this.winEl.querySelector(".explorer-forward-menu");
        this.stopBtn = this.winEl.querySelector(".explorer-stop-btn");
        this.refreshBtn = this.winEl.querySelector(".explorer-refresh-btn");
        this.homeBtn = this.winEl.querySelector(".explorer-home-btn");
        this.upBtn = this.winEl.querySelector(".explorer-up-btn");
        this.explItems = this.winEl.querySelector(".explorer-items");
        this.webErrorEl = this.winEl.querySelector(".explorer-web-error");
        this.explorerFrame = this.winEl.querySelector(".explorer-frame");
        this.addressCombo = this.winEl.querySelector(".explorer-address-combo");
        this.addressIcon = this.winEl.querySelector(".xp-address-icon");
        this.addressInput = this.winEl.querySelector(".explorer-address-field");
        this.addressMenu = this.winEl.querySelector(".explorer-address-menu");
        this.goBtn = this.winEl.querySelector(".explorer-go-btn");

        this.onOpenFile = onOpenFile;
        this.session = new ExplorerSession();
        this.justFocused = false;
        this.autocomplete = new Autocomplete();
        this.frameBridge = bridgeIframePointerDown(this.explorerFrame);
        this.unregisterLinkFrame = registerLinkFrame(this.explorerFrame);

        this.unregisterPopups = [
            registerDismissiblePopup({
                isOpen: () => Boolean(this.addressMenu && !this.addressMenu.hidden),
                containsTarget: (target) => Boolean(this.addressCombo?.contains(target)),
                onClose: () => this.closeAutoComplete()
            }),
            registerDismissiblePopup({
                isOpen: () => Boolean(
                    (this.backMenu && !this.backMenu.hidden) ||
                    (this.forwardMenu && !this.forwardMenu.hidden)
                ),
                containsTarget: (target) => Boolean(this.toolbarEl?.contains(target)),
                onClose: () => this.closeHistoryMenus()
            })
        ];

        this.menuBar = new MenuBar({
            containerEl: this.bodyEl,
            insertBeforeEl: this.toolbarEl,
            brandLogo: "assets/start_xp_logo.png",
            menus: getExplorerMenus({
                getSnapshot: () => this.session.getSnapshot(),
                getFavorites: () => this.session.getFavorites(),
                isStatusBarVisible: () => this.isStatusBarVisible(),
                onGoBack: () => this.applyResult(this.session.goBack()),
                onGoForward: () => this.applyResult(this.session.goForward()),
                onGoUp: () => this.applyResult(this.session.goUp()),
                onHome: () => this.applyResult(this.session.goHome()),
                onClose: () => this.close(),
                onToggleStatusBar: () => this.toggleStatusBar(),
                onStop: () => this.applyResult(this.session.stopWeb()),
                onRefresh: () => this.applyResult(this.session.refresh()),
                onOpenWebUrl: (url) => this.applyResult(this.session.openWebUrl(url)),
                onOpenFile: (path, node) => this.openFile(path, node, { autoplay: true }),
                onShowAboutIe: () => showAboutInternetExplorer(this.id),
                onShowWindowsAbout: () => showShellAbout("windows", this.id)
            })
        });

        this.explorerFrame?.addEventListener("load", () => this.frameBridge.attach());
        this.bindEvents();
    }

    onBlur() {
        this.menuBar?.close();
        this.closeAutoComplete();
        this.closeHistoryMenus();
    }

    onClose() {
        this.menuBar?.destroy();
        this.frameBridge.detach();
        this.unregisterLinkFrame();
        this.closeAutoComplete();
        this.closeHistoryMenus();
        for (const unreg of this.unregisterPopups) {
            unreg();
        }
    }

    openFile(targetPath, node, options = { autoplay: true }) {
        return this.onOpenFile?.(targetPath, node, options) ?? false;
    }

    focusAddressInput() {
        this.addressInput?.focus();
    }

    closeHistoryMenus() {
        if (this.backMenu) this.backMenu.hidden = true;
        if (this.forwardMenu) this.forwardMenu.hidden = true;
        this.backMenuBtn?.setAttribute("aria-expanded", "false");
        this.forwardMenuBtn?.setAttribute("aria-expanded", "false");
    }

    openHistoryMenu(direction) {
        const isBack = direction === "back";
        const menuEl = isBack ? this.backMenu : this.forwardMenu;
        const toggleBtn = isBack ? this.backMenuBtn : this.forwardMenuBtn;
        if (!menuEl || !toggleBtn) return;

        const items = this.session.getHistoryItems(direction);
        if (items.length === 0) return;

        this.closeAutoComplete();
        this.closeHistoryMenus();
        menuEl.innerHTML = "";

        for (const entry of items) {
            const item = document.createElement("div");
            item.className = "explorer-history-item";
            item.textContent = entry.label;
            item.title = entry.title;
            item.addEventListener("pointerdown", (e) => e.preventDefault());
            item.addEventListener("click", () => {
                this.closeHistoryMenus();
                this.applyResult(this.session.jumpToHistory(entry.index));
            });
            menuEl.appendChild(item);
        }

        menuEl.hidden = false;
        toggleBtn.setAttribute("aria-expanded", "true");
    }

    renderNavButtons(nav) {
        if (this.backBtn) {
            this.backBtn.disabled = !nav.canGoBack;
            this.backBtn.title = nav.backLabel;
        }
        if (this.backMenuBtn) {
            this.backMenuBtn.disabled = !nav.canGoBack;
        }
        if (this.forwardBtn) {
            this.forwardBtn.disabled = !nav.canGoForward;
            this.forwardBtn.title = nav.forwardLabel;
        }
        if (this.forwardMenuBtn) {
            this.forwardMenuBtn.disabled = !nav.canGoForward;
        }
        if (this.stopBtn) this.stopBtn.hidden = !nav.isWeb;
        if (this.refreshBtn) this.refreshBtn.hidden = !nav.isWeb;
        if (this.homeBtn) this.homeBtn.hidden = !nav.isWeb;
        if (this.upBtn) {
            this.upBtn.hidden = nav.isWeb;
            this.upBtn.disabled = !nav.canGoUp;
        }
    }

    renderStatusBar(status) {
        this.statusBarEl?.classList.toggle("xp-status-bar-web", status.isWeb);
        this.statusBarEl?.classList.toggle("xp-status-bar-folder", !status.isWeb);
        this.setStatusGroupVisible("web-pane", status.isWeb);
        this.setStatusText(status.text, status.icon);
        this.setStatusField("bytes", status.bytesText);
        this.setStatusInfo(status.infoText, status.infoIcon);
    }

    renderItemsSurface(isComputer) {
        this.explorerFrame.hidden = true;
        if (this.webErrorEl) this.webErrorEl.hidden = true;
        this.explItems.hidden = false;
        this.explItems.classList.toggle("explorer-computer-view", isComputer);
        this.explItems.innerHTML = "";
    }

    renderSnapshot(snapshot) {
        this.addressIcon?.setAttribute("src", snapshot.addressIcon);
        this.addressInput.value = snapshot.addressValue;
        this.setTitle(snapshot.title, snapshot.windowIcon);

        if (snapshot.mode === "web") {
            const { frameSrc, isError } = snapshot.web;
            this.explItems.hidden = true;
            this.explorerFrame.hidden = isError;
            if (this.webErrorEl) this.webErrorEl.hidden = !isError;
            if (!isError && this.explorerFrame.getAttribute("src") !== frameSrc) {
                this.explorerFrame.setAttribute("src", frameSrc);
            }
        } else if (snapshot.mode === "computer") {
            this.renderItemsSurface(true);
            for (const sectionCfg of snapshot.computerSections) {
                const section = document.createElement("div");
                section.className = "explorer-section";

                const header = document.createElement("div");
                header.className = "explorer-section-header";
                header.textContent = sectionCfg.heading;

                const grid = document.createElement("div");
                grid.className = "explorer-section-items";
                for (const item of sectionCfg.items) {
                    grid.appendChild(
                        createExplorerItem(item.label, item.icon, item.tooltip, () => {
                            this.applyResult(this.session.openFolder(item.path, { notify: true }));
                        })
                    );
                }

                section.append(header, grid);
                this.explItems.appendChild(section);
            }
        } else {
            this.renderItemsSurface(false);
            for (const item of snapshot.folderItems) {
                this.explItems.appendChild(
                    createExplorerItem(item.label, item.icon, item.tooltip, () => {
                        if (item.kind === "folder") {
                            this.applyResult(this.session.openFolder(item.path, { notify: true }));
                        } else {
                            this.openFile(item.path, item.node, { autoplay: true });
                        }
                    })
                );
            }
        }

        this.renderNavButtons(snapshot.nav);
        this.renderStatusBar(snapshot.statusBar);
    }

    reloadWebFrame() {
        try {
            if (this.explorerFrame.contentWindow?.location) {
                this.explorerFrame.contentWindow.location.reload();
                return;
            }
        } catch {
            // Reset the iframe src if reload is blocked
        }
        this.explorerFrame.src = this.session.webFrameSrc || HOME_PAGE_SRC;
    }

    applyResult(result) {
        if (!result) return;
        if (result.sound === "error") {
            playSound(SOUNDS.ERROR);
        } else if (result.sound === "navigate") {
            playSound(SOUNDS.START_NAVIGATION);
        }
        if (result.changed) {
            this.closeAutoComplete();
            this.closeHistoryMenus();
            this.renderSnapshot(result.snapshot);
        }
        const effect = result.effect;
        if (!effect) return;
        if (effect.type === "reload-frame") {
            this.addressInput.value = this.session.getAddressValue();
            this.reloadWebFrame();
        } else if (effect.type === "stop-web") {
            try {
                this.explorerFrame.contentWindow?.stop?.();
            } catch {
                // Ignore errors when stopping external pages
            }
        } else if (effect.type === "open-file") {
            this.openFile(effect.path, effect.node, { autoplay: true });
            this.addressInput.value = this.session.getAddressValue();
        } else if (effect.type === "address-error") {
            showAddressError(effect.target, this.id, () => requestAnimationFrame(() => this.focusAddressInput()));
        }
    }

    navigateFromAddressBar() {
        this.closeAutoComplete();
        this.applyResult(this.session.navigateFromAddress(this.addressInput.value));
    }

    updateAutoCompleteHighlight() {
        if (!this.addressMenu) return;
        const options = this.addressMenu.querySelectorAll(".explorer-address-option");
        options.forEach((opt, idx) => {
            const isActive = idx === this.autocomplete.index;
            opt.classList.toggle("active", isActive);
            if (isActive) {
                opt.scrollIntoView({ block: "nearest" });
            }
        });
    }

    closeAutoComplete() {
        if (this.addressMenu) {
            this.addressMenu.hidden = true;
        }
        this.autocomplete.reset();
    }

    renderAutoCompleteMenu(matches) {
        if (!this.addressMenu) return;
        if (matches.length === 0) {
            this.closeAutoComplete();
            return;
        }

        this.addressMenu.innerHTML = "";
        for (const match of matches) {
            const option = document.createElement("div");
            option.className = "explorer-address-option";
            option.textContent = match;

            option.addEventListener("pointerdown", (e) => e.preventDefault());
            option.addEventListener("click", () => {
                this.addressInput.value = match;
                this.closeAutoComplete();
                this.navigateFromAddressBar();
            });
            this.addressMenu.appendChild(option);
        }

        this.addressMenu.hidden = false;
    }

    applyCycleValue(val) {
        this.addressInput.value = val;
        this.addressInput.setSelectionRange(val.length, val.length);
        this.updateAutoCompleteHighlight();
    }

    stepCycle(step) {
        if (this.autocomplete.hasMatches() &&
            (this.autocomplete.hasInlineSuggestion ||
                this.autocomplete.index === -1 ||
                this.addressInput.value === this.autocomplete.current())) {
            const stepped = this.autocomplete.step(step);
            if (stepped) {
                this.applyCycleValue(stepped.match);
                return true;
            }
        }

        const matches = this.session.getAutoCompleteMatches(this.addressInput.value);
        if (matches.length === 0) return false;

        this.renderAutoCompleteMenu(matches);
        this.autocomplete.setMatches(matches, {
            prefix: this.addressInput.value,
            index: step > 0 ? 0 : matches.length - 1
        });
        this.applyCycleValue(this.autocomplete.current());
        return true;
    }

    bindEvents() {
        this.addressInput?.addEventListener("focus", () => {
            this.justFocused = true;
        });

        this.addressInput?.addEventListener("mouseup", () => {
            if (this.justFocused && this.addressInput.selectionStart === this.addressInput.selectionEnd) {
                this.addressInput.select();
            }
            this.justFocused = false;
        });

        this.addressInput?.addEventListener("input", (e) => {
            this.justFocused = false;
            this.closeAutoComplete();

            const rawValue = this.addressInput.value;
            const matches = this.session.getAutoCompleteMatches(rawValue);
            this.renderAutoCompleteMenu(matches);
            if (matches.length === 0) return;

            const isDelete = e.inputType?.startsWith("delete");
            const isAtEnd = this.addressInput.selectionStart === rawValue.length &&
                this.addressInput.selectionEnd === rawValue.length;
            const endsWithSeparator = rawValue.endsWith("\\") || rawValue.endsWith("/");
            const isDrivePrefix = rawValue.trim().toLowerCase() === "c:";

            let inlineSuggested = false;
            let index = -1;
            if (!isDelete && !e.isComposing && isAtEnd && !endsWithSeparator && !isDrivePrefix) {
                const firstMatch = matches[0];
                if (firstMatch.length > rawValue.length) {
                    this.addressInput.value = rawValue + firstMatch.slice(rawValue.length);
                    this.addressInput.setSelectionRange(rawValue.length, this.addressInput.value.length);
                    inlineSuggested = true;
                    index = 0;
                }
            }

            this.autocomplete.setMatches(matches, {
                prefix: rawValue,
                index,
                inlineSuggested
            });
            if (inlineSuggested) {
                this.updateAutoCompleteHighlight();
            }
        });

        this.addressInput?.addEventListener("keydown", (e) => {
            if (e.key === "Tab" && this.session.mode === "folder") {
                e.preventDefault();
                this.stepCycle(e.shiftKey ? -1 : 1);
                return;
            }

            if ((e.key === "ArrowDown" || e.key === "ArrowUp") &&
                this.addressMenu &&
                !this.addressMenu.hidden &&
                this.autocomplete.hasMatches()) {
                e.preventDefault();
                if (e.key === "ArrowUp" && this.autocomplete.index === 0 && !this.autocomplete.hasInlineSuggestion) {
                    this.autocomplete.index = -1;
                    this.applyCycleValue(this.autocomplete.prefix);
                } else {
                    this.stepCycle(e.key === "ArrowDown" ? 1 : -1);
                }
                return;
            }

            if (e.key === "Enter") {
                e.preventDefault();
                this.navigateFromAddressBar();
            } else if (e.key === "Escape") {
                if (this.addressMenu && !this.addressMenu.hidden) {
                    e.preventDefault();
                    const prefix = this.autocomplete.prefix;
                    if (prefix && this.addressInput.value !== prefix) {
                        this.addressInput.value = prefix;
                        this.addressInput.setSelectionRange(prefix.length, prefix.length);
                    }
                    this.closeAutoComplete();
                } else {
                    this.closeAutoComplete();
                    this.addressInput.value = this.session.getAddressValue();
                    this.addressInput.select();
                }
            }
        });

        this.backBtn?.addEventListener("click", () => this.applyResult(this.session.goBack()));

        this.backMenuBtn?.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.backMenu && !this.backMenu.hidden) {
                this.closeHistoryMenus();
            } else {
                this.openHistoryMenu("back");
            }
        });

        this.forwardBtn?.addEventListener("click", () => this.applyResult(this.session.goForward()));

        this.forwardMenuBtn?.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.forwardMenu && !this.forwardMenu.hidden) {
                this.closeHistoryMenus();
            } else {
                this.openHistoryMenu("forward");
            }
        });

        this.stopBtn?.addEventListener("click", () => this.applyResult(this.session.stopWeb()));
        this.refreshBtn?.addEventListener("click", () => this.applyResult(this.session.refresh()));
        this.homeBtn?.addEventListener("click", () => this.applyResult(this.session.goHome()));
        this.upBtn?.addEventListener("click", () => this.applyResult(this.session.goUp()));
        this.goBtn?.addEventListener("click", () => this.navigateFromAddressBar());
    }
}

function activateExplorer(instance, input = {}, { isNew = false } = {}) {
    if (isNew) {
        instance.winEl.classList.toggle("explorer-web-size", input.mode === "web");
        if (input.mode === "web" && input.maximized) {
            instance.setMaximizedAppearance(true);
        }
    }
    for (const result of instance.session.activate(input, { isNew })) {
        instance.applyResult(result);
    }
}

export function defineExplorer({ onOpenFile = null } = {}) {
    define({
        id: "explorer",
        create: () => new ExplorerWindow({ onOpenFile }),
        match: (input, instance) => instance.session.match(input),
        activate: activateExplorer,
        closeBehavior: "destroy"
    });
}

export function initExplorer() {
    openWebExplorer({ maximized: true });
}

export function openExplorer(targetPath = [...DEFAULT_FOLDER_PATH]) {
    return open("explorer", { mode: "folder", path: targetPath });
}

export function openMyComputer() {
    return open("explorer", { mode: "computer" });
}

export function openWebExplorer({ maximized = false, url = HOME_URL } = {}) {
    const target = resolveWebTarget(url);
    const resolvedUrl = target ? target.url : url;
    const resolvedSrc = target ? target.frameSrc : url;

    return open("explorer", {
        mode: "web",
        url: resolvedUrl,
        frameSrc: resolvedSrc,
        isError: !target,
        maximized
    });
}
